import { NextRequest, NextResponse } from "next/server";
import {
  decodeImageSelectionOverride,
  decodeTextSelectionOverride,
  getDefaultAIServicePreferences,
  sanitizeAIServicePreferencesInput,
  toLegacyTextProvider,
} from "@/lib/ai-catalog";
import { validateProviderApiKey } from "@/lib/ai-key-validator";
import {
  assembleAndCleanupR2Chunks,
  buildVertical916FromFeedUrl,
  createR2PresignedPutUrl,
  deleteMetaPublishedPosts,
  deleteR2AssetsByUrls,
  inspectMetaTokenValidity,
  MAX_ORIGINAL_PHOTO_UPLOAD_BYTES,
  MAX_TOPIC_VIDEO_UPLOAD_BYTES,
  optimizeOriginalPhotoForR2,
  publishToMetaChannels,
  publishToTikTok,
  type R2StorageConfig,
  testR2Connection,
  uploadBufferToR2,
  uploadPhotoChunkToR2,
} from "@/lib/ai-engine";
import { splitVideoForStoriesWithCloudRun } from "@/lib/reels-engine";
import {
  getSessionFromRequest,
  SESSION_COOKIE,
  SessionPayload,
  signSession,
} from "@/lib/crypto";
import {
  buildDemoTestConnectionReport,
  DEMO_MODE_READONLY_MESSAGE,
  isDemoVisitorSession,
} from "@/lib/demo-mode";
import { extractPublishedMetaChannelIds } from "@/lib/meta-published-ids";

export const maxDuration = 300;
import {
  addTopicPhoto,
  appendAuditLog,
  assertCompanyStorageQuota,
  authenticateLogin,
  checkCompanyQuotaAndStatus,
  createImprovementTip,
  createOrUpdateCompanyByAdmin,
  createTopicCategory,
  deletePostRecord,
  deleteTopic,
  deleteTopicCategory,
  deleteTopicPhoto,
  EmailNotConfirmedError,
  getBrandSettings,
  getCompanyById,
  getCompanySecrets,
  getCompanyWorkspace,
  getDatabaseMode,
  getPostRecordById,
  getSuperAdminSnapshot,
  incrementCompanyPostUsage,
  listAdCampaignAdsByCompany,
  listAdCampaignsByCompany,
  listPhotosByCompany,
  listPostsHistory,
  listTopicCategories,
  listTopicsByCompany,
  markCompanyCompletedTipsSeen,
  markTopicPhotoUsed,
  normalizePublishTargets,
  recordGeneratedPost,
  refreshTikTokTokenIfNeeded,
  registerNewAccount,
  renameTopicCategory,
  resendSupabaseSignupConfirmation,
  resetPasswordWithRecoveryAccessToken,
  resetTopicPhotosUsage,
  resetUserPasswordByAdminOrSecret,
  saveBrandSettings,
  saveCompanyIntegrations,
  sendSupabasePasswordRecoveryEmail,
  updateImprovementTipStatus,
  updatePlanByAdmin,
  updatePostRecord,
  updateTopicPhotoCoverUrl,
  updateTopicPhotoMetadata,
  upsertTopic,
} from "@/lib/store";
import {
  AIPhotoMode,
  AspectRatio,
  GeneratedContentPayload,
  isPlanAiPhotoRequired,
  PostFormat,
  PublishedMetaChannelIds,
  PublishTargets,
  TopicPhotoRole,
  TopicPhotoUsageMode,
  TopicRawArtQueueMode,
  TopicRepostCaptionMode,
  TopicRepostMode,
  UserAccount,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolveUploadedPhotoBuffer(params: {
  body: Record<string, unknown>;
  companyId: string;
  r2Config?: R2StorageConfig;
}): Promise<Buffer> {
  const { body, companyId, r2Config } = params;
  let rawBuffer: Buffer | null = null;
  if (typeof body.chunkUploadId === "string" && body.chunkUploadId.trim()) {
    rawBuffer = await assembleAndCleanupR2Chunks({
      companyId,
      uploadId: body.chunkUploadId.trim(),
      chunkCount: Number(body.chunkCount),
      r2Config,
    });
  } else if (typeof body.fileBase64 === "string") {
    const base64Clean = body.fileBase64.replace(/^data:[^;]+;base64,/, "");
    rawBuffer = Buffer.from(base64Clean, "base64");
  }
  if (!rawBuffer || rawBuffer.byteLength === 0) {
    throw new Error("Envie uma imagem válida.");
  }
  if (rawBuffer.byteLength > MAX_ORIGINAL_PHOTO_UPLOAD_BYTES) {
    throw new Error(
      "Imagem excede o limite máximo de 10 MB por foto. Reduza o tamanho ou envie outra imagem."
    );
  }
  return rawBuffer;
}

async function buildAuthenticatedResponse(
  user: Omit<UserAccount, "password_hash">
) {
  const activeCompanyId = user.company_id || "comp-mgd";
  const sessionPayload: SessionPayload = {
    userId: user.id,
    companyId: user.company_id,
    role: user.role,
    email: user.email,
    name: user.name,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };

  const workspace = await getCompanyWorkspace(activeCompanyId);
  const adminSnapshot =
    user.role === "SUPER_ADMIN" ? await getSuperAdminSnapshot() : null;

  const res = NextResponse.json({
    authenticated: true,
    database_mode: getDatabaseMode(),
    user,
    workspace,
    adminSnapshot,
  });

  res.cookies.set(SESSION_COOKIE, signSession(sessionPayload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });

  return res;
}

async function copyTopicPhotosBetweenTopics(params: {
  companyId: string;
  sourceTopicId: string;
  targetTopicId: string;
  userId?: string | null;
}): Promise<number> {
  const cleanSource = params.sourceTopicId.trim();
  const cleanTarget = params.targetTopicId.trim();
  if (!cleanSource || !cleanTarget || cleanSource === cleanTarget) return 0;

  const allPhotos = await listPhotosByCompany(params.companyId);
  const sourcePhotos = allPhotos
    .filter((p) => p.topic_id === cleanSource)
    .reverse();

  let copiedCount = 0;
  for (const photo of sourcePhotos) {
    await addTopicPhoto({
      company_id: params.companyId,
      topic_id: cleanTarget,
      original_url: photo.original_url,
      ai_prompt_used: photo.ai_prompt_used ?? null,
      role: photo.role,
      label: photo.label ?? null,
      include_in_ai: photo.include_in_ai !== false,
      user_id: params.userId || undefined,
    });
    copiedCount += 1;
  }
  return copiedCount;
}

export async function GET(request: NextRequest) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { authenticated: false, database_mode: getDatabaseMode() },
        { status: 200 }
      );
    }

    const requestedCompanyId =
      request.nextUrl.searchParams.get("companyId")?.trim() || null;

    const activeCompanyId =
      session.role === "SUPER_ADMIN" && requestedCompanyId
        ? requestedCompanyId
        : session.companyId || "comp-mgd";

    const workspace = await getCompanyWorkspace(activeCompanyId);
    const adminSnapshot =
      session.role === "SUPER_ADMIN" ? await getSuperAdminSnapshot() : null;

    return NextResponse.json({
      authenticated: true,
      database_mode: getDatabaseMode(),
      user: {
        id: session.userId,
        company_id: session.companyId,
        role: session.role,
        email: session.email,
        name: session.name,
      },
      workspace,
      adminSnapshot,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao carregar estado do servidor SaaS.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const action = String(body.action || "");

  if (action === "login") {
    try {
      const authResult = await authenticateLogin({
        email: typeof body.email === "string" ? body.email : undefined,
        password: typeof body.password === "string" ? body.password : undefined,
        cronSecret:
          typeof body.cronSecret === "string" ? body.cronSecret : undefined,
      });

      if (!authResult) {
        return NextResponse.json(
          { error: "E-mail, senha ou CRON_SECRET inválido." },
          { status: 401 }
        );
      }

      return buildAuthenticatedResponse(authResult.user);
    } catch (err) {
      if (err instanceof EmailNotConfirmedError) {
        return NextResponse.json(
          {
            error: err.message,
            code: err.code,
            email: err.email,
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: "Erro ao autenticar conta." },
        { status: 500 }
      );
    }
  }

  if (action === "register") {
    try {
      const reg = await registerNewAccount({
        companyName:
          typeof body.companyName === "string" ? body.companyName : undefined,
        name: String(body.name || ""),
        whatsapp:
          typeof body.whatsapp === "string" ? body.whatsapp : undefined,
        email: String(body.email || ""),
        password: String(body.password || ""),
        adminSecret:
          typeof body.adminSecret === "string" ? body.adminSecret : undefined,
        redirectTo:
          typeof body.redirectTo === "string" ? body.redirectTo : undefined,
      });

      if (reg.requiresEmailConfirmation) {
        return NextResponse.json({
          requiresEmailConfirmation: true,
          email: reg.user.email,
          message: `Conta criada! Enviamos um link de confirmação para ${reg.user.email}. Confirme seu e-mail (verifique também a caixa de spam) antes de entrar.`,
        });
      }

      return buildAuthenticatedResponse(reg.user);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Erro ao cadastrar conta.",
        },
        { status: 400 }
      );
    }
  }

  if (action === "resend_confirmation") {
    try {
      const result = await resendSupabaseSignupConfirmation(
        String(body.email || ""),
        typeof body.redirectTo === "string" ? body.redirectTo : undefined
      );
      return NextResponse.json(result);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Erro ao reenviar link de confirmação.",
        },
        { status: 400 }
      );
    }
  }

  if (action === "forgot_password") {
    try {
      const targetEmail = String(body.email || "").trim().toLowerCase();
      if (targetEmail === "contato@lojafashion.exemplo") {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const result = await sendSupabasePasswordRecoveryEmail(
        String(body.email || ""),
        typeof body.redirectTo === "string" ? body.redirectTo : undefined
      );
      return NextResponse.json(result);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Erro ao solicitar recuperação de senha.",
        },
        { status: 400 }
      );
    }
  }

  if (action === "reset_password") {
    try {
      const recoveryAccessToken =
        typeof body.recoveryAccessToken === "string"
          ? body.recoveryAccessToken.trim()
          : "";
      const newPassword = String(body.newPassword || "");

      if (recoveryAccessToken) {
        const res = await resetPasswordWithRecoveryAccessToken(
          recoveryAccessToken,
          newPassword
        );
        return NextResponse.json({
          ok: true,
          email: res.email,
          message:
            "Senha atualizada no Social PilotFlow! Já pode entrar.",
        });
      }

      const cronSecretInput =
        typeof body.cronSecret === "string" ? body.cronSecret.trim() : "";
      const envCronSecret = process.env.CRON_SECRET?.trim();
      if (!envCronSecret || cronSecretInput !== envCronSecret) {
        return NextResponse.json(
          {
            error:
              "Informe um link válido de recuperação do e-mail ou o CRON_SECRET correto.",
          },
          { status: 401 }
        );
      }

      const res = await resetUserPasswordByAdminOrSecret({
        email: String(body.email || ""),
        newPassword,
      });

      return NextResponse.json({
        ok: true,
        email: res.email,
        message: `Senha de ${res.email} atualizada no Social PilotFlow com sucesso!`,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Erro ao redefinir a senha.",
        },
        { status: 400 }
      );
    }
  }

  if (action === "logout") {
    const res = NextResponse.json({ authenticated: false });
    res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const requestedCompanyId =
    typeof body.companyId === "string" ? body.companyId.trim() : "";
  const targetCompanyId =
    session.role === "SUPER_ADMIN" && requestedCompanyId
      ? requestedCompanyId
      : session.companyId || "comp-mgd";

  try {
    if (isDemoVisitorSession(session.role, targetCompanyId)) {
      if (action === "test_integrations") {
        return NextResponse.json({
          ok: true,
          simulated: true,
          report: buildDemoTestConnectionReport(),
        });
      }
      if (action === "approve_draft_post") {
        return NextResponse.json({
          ok: true,
          simulated: true,
          demoSimulated: true,
          message:
            "Publicação simulada no Modo Demonstração! Em uma conta real, este rascunho seria publicado no Instagram e Facebook.",
        });
      }
      if (action !== "mark_tips_seen") {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
    }

    if (action === "switch_company") {
      if (session.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
      }
      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "ADMIN_IMPERSONATE_COMPANY",
        details_json: { targetCompanyId },
      });
      const workspace = await getCompanyWorkspace(targetCompanyId);
      return NextResponse.json({ workspace });
    }

    if (action === "save_brand") {
      const brand = await saveBrandSettings(
        targetCompanyId,
        (body.brand || {}) as Record<string, string>,
        session.userId
      );
      return NextResponse.json({ brand });
    }

    if (action === "upload_brand_logo") {
      if (typeof body.fileBase64 !== "string" || !body.fileBase64.trim()) {
        return NextResponse.json(
          { error: "Envie um arquivo de imagem válido para a logomarca." },
          { status: 400 }
        );
      }
      const base64Clean = body.fileBase64.replace(/^data:[^;]+;base64,/, "");
      const rawBuf = Buffer.from(base64Clean, "base64");
      const sharpMod = (await import("sharp")).default;

      let processedBuf: Buffer;
      try {
        // Preserva canal alfa (fundo transparente), remove bordas vazias e padroniza até 800x800 PNG
        let pipeline = sharpMod(rawBuf).rotate();
        try {
          pipeline = sharpMod(await pipeline.trim().png().toBuffer());
        } catch {
          pipeline = sharpMod(rawBuf).rotate();
        }
        processedBuf = await pipeline
          .resize({
            width: 800,
            height: 800,
            fit: "inside",
            withoutEnlargement: true,
          })
          .png({ compressionLevel: 9 })
          .toBuffer();
      } catch {
        processedBuf = rawBuf;
      }

      const variant = body.variant === "dark" ? "dark" : "light";
      try {
        await assertCompanyStorageQuota(targetCompanyId, processedBuf.byteLength);
      } catch (quotaErr) {
        return NextResponse.json(
          {
            error:
              quotaErr instanceof Error
                ? quotaErr.message
                : "Limite de armazenamento atingido.",
          },
          { status: 400 }
        );
      }
      const secrets = await getCompanySecrets(targetCompanyId);
      const logoUrl = await uploadBufferToR2(
        processedBuf,
        `companies/${targetCompanyId}/brand/logo-${variant}-${Date.now()}.png`,
        "image/png",
        secrets.r2_config
      );
      const brand = await saveBrandSettings(
        targetCompanyId,
        variant === "dark"
          ? { logo_dark_url: logoUrl }
          : { logo_url: logoUrl },
        session.userId
      );
      return NextResponse.json({ brand, logoUrl, variant });
    }

    if (action === "validate_and_save_ai_key") {
      const providerRaw = String(body.provider || "").toUpperCase();
      const provider =
        providerRaw === "OPENAI" || providerRaw === "CLAUDE"
          ? providerRaw
          : providerRaw === "GEMINI"
            ? "GEMINI"
            : null;
      const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      if (!provider || !apiKey) {
        return NextResponse.json(
          { error: "Selecione o provedor (Gemini, OpenAI ou Claude) e informe a chave API." },
          { status: 400 }
        );
      }

      const validation = await validateProviderApiKey(provider, apiKey);
      if (!validation.valid) {
        return NextResponse.json(
          { error: validation.message },
          { status: 400 }
        );
      }

      const defaultPrefs = getDefaultAIServicePreferences();
      const secretsBefore = await getCompanySecrets(targetCompanyId);
      const willHaveOpenAi =
        provider === "OPENAI" || Boolean(secretsBefore.openai_api_key?.trim());
      const textModel =
        provider === "GEMINI"
          ? "gemini-3.8-flash"
          : provider === "OPENAI"
            ? "gpt-6-luna"
            : "claude-haiku-5-5";

      const integrations = await saveCompanyIntegrations(
        targetCompanyId,
        {
          preferred_text_ai: provider,
          preferred_image_ai: willHaveOpenAi ? "OPENAI_MINI" : "GEMINI",
          ...(provider === "GEMINI"
            ? { gemini_api_key: apiKey }
            : provider === "OPENAI"
              ? { openai_api_key: apiKey }
              : { anthropic_api_key: apiKey }),
          ai_service_preferences: {
            ...defaultPrefs,
            ...(!willHaveOpenAi
              ? {
                  photo_enhance: {
                    provider: "GEMINI",
                    model: "gemini-3.1-flash-image",
                  },
                  creative_image: {
                    provider: "GEMINI",
                    model: "gemini-3-pro-image",
                  },
                }
              : {}),
            post_copy: { provider, model: textModel },
            ads_parser: { provider, model: textModel },
            ads_advisor: { provider, model: textModel },
            ads_diagnosis: { provider, model: textModel },
            assistant_chat: { provider, model: textModel },
          },
        },
        session.userId
      );

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "AI_KEY_ACTIVATED",
        details_json: { provider },
      });

      return NextResponse.json({
        ok: true,
        provider,
        message: validation.message,
        integrations,
      });
    }

    if (action === "validate_and_save_r2") {
      const secrets = await getCompanySecrets(targetCompanyId);
      const accountId =
        typeof body.r2_account_id === "string"
          ? body.r2_account_id.trim()
          : "";
      const bucketName =
        typeof body.r2_bucket_name === "string"
          ? body.r2_bucket_name.trim()
          : "";
      const publicUrl =
        typeof body.r2_public_url === "string"
          ? body.r2_public_url.trim().replace(/\/+$/, "")
          : "";
      const accessKeyIdInput =
        typeof body.r2_access_key_id === "string"
          ? body.r2_access_key_id.trim()
          : "";
      const secretAccessKeyInput =
        typeof body.r2_secret_access_key === "string"
          ? body.r2_secret_access_key.trim()
          : "";

      const accessKeyId =
        accessKeyIdInput || secrets.r2_config.accessKeyId || "";
      const secretAccessKey =
        secretAccessKeyInput || secrets.r2_config.secretAccessKey || "";

      if (
        !accountId ||
        !bucketName ||
        !publicUrl ||
        !accessKeyId ||
        !secretAccessKey
      ) {
        return NextResponse.json(
          {
            error:
              "Preencha todos os 5 campos obrigatórios do seu Cloudflare R2 (ID da Conta, Nome do Bucket, URL Pública, ID da Chave de Acesso e Chave de Acesso Secreta).",
          },
          { status: 400 }
        );
      }

      const r2Check = await testR2Connection({
        accountId,
        bucketName,
        publicUrl,
        accessKeyId,
        secretAccessKey,
      });

      if (!r2Check.valid) {
        return NextResponse.json(
          { error: r2Check.message },
          { status: 400 }
        );
      }

      const integrations = await saveCompanyIntegrations(
        targetCompanyId,
        {
          r2_account_id: accountId,
          r2_bucket_name: bucketName,
          r2_public_url: publicUrl,
          r2_access_key_id: accessKeyId,
          r2_secret_access_key: secretAccessKey,
        },
        session.userId
      );

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "R2_CONFIG_ACTIVATED",
        details_json: { bucketName },
      });

      return NextResponse.json({
        ok: true,
        message: r2Check.message,
        integrations,
      });
    }

    if (action === "save_integrations") {
      const integInput = (body.integrations || {}) as Record<string, unknown>;
      const aiKeysToValidate: Array<{
        provider: "GEMINI" | "OPENAI" | "CLAUDE";
        key: string;
      }> = [];
      if (
        typeof integInput.gemini_api_key === "string" &&
        integInput.gemini_api_key.trim()
      ) {
        aiKeysToValidate.push({
          provider: "GEMINI",
          key: integInput.gemini_api_key.trim(),
        });
      }
      if (
        typeof integInput.openai_api_key === "string" &&
        integInput.openai_api_key.trim()
      ) {
        aiKeysToValidate.push({
          provider: "OPENAI",
          key: integInput.openai_api_key.trim(),
        });
      }
      if (
        typeof integInput.anthropic_api_key === "string" &&
        integInput.anthropic_api_key.trim()
      ) {
        aiKeysToValidate.push({
          provider: "CLAUDE",
          key: integInput.anthropic_api_key.trim(),
        });
      }
      for (const item of aiKeysToValidate) {
        const check = await validateProviderApiKey(item.provider, item.key);
        if (!check.valid) {
          return NextResponse.json({ error: check.message }, { status: 400 });
        }
      }

      const workspaceForPlan = await getCompanyWorkspace(targetCompanyId);
      const companyPlan = workspaceForPlan?.plan;
      const allowMultiAiInPlan = companyPlan ? companyPlan.allow_multi_ai !== false : true;
      const sanitizedPrefs = (() => {
        const sanitized = sanitizeAIServicePreferencesInput(
          integInput.ai_service_preferences
        );
        if (sanitized && session.role !== "SUPER_ADMIN") {
          delete sanitized.reels_video;
        }
        return sanitized;
      })();

      if (!allowMultiAiInPlan && companyPlan) {
        const secretsBeforeSave = await getCompanySecrets(targetCompanyId);
        const nextGemini =
          typeof integInput.gemini_api_key === "string"
            ? Boolean(integInput.gemini_api_key.trim())
            : Boolean(secretsBeforeSave.gemini_api_key?.trim());
        const nextOpenai =
          typeof integInput.openai_api_key === "string"
            ? Boolean(integInput.openai_api_key.trim())
            : Boolean(secretsBeforeSave.openai_api_key?.trim());
        const nextClaude =
          typeof integInput.anthropic_api_key === "string"
            ? Boolean(integInput.anthropic_api_key.trim())
            : Boolean(secretsBeforeSave.anthropic_api_key?.trim());
        const addingNewProviderKey = aiKeysToValidate.length > 0;
        const activeKeyCount = [nextGemini, nextOpenai, nextClaude].filter(Boolean).length;
        if (addingNewProviderKey && activeKeyCount > 1) {
          return NextResponse.json(
            {
              error: `O plano "${companyPlan.name}" permite apenas 1 provedor de IA ativo (Multi-IA bloqueado). Remova a chave atual antes de conectar outra IA ou faça upgrade de plano.`,
            },
            { status: 403 }
          );
        }
        if (sanitizedPrefs) {
          const distinctServiceProviders = new Set(
            Object.entries(sanitizedPrefs)
              .filter(([k, v]) => k !== "reels_video" && Boolean(v?.provider))
              .map(([, v]) => toLegacyTextProvider(v!.provider))
          );
          if (distinctServiceProviders.size > 1) {
            return NextResponse.json(
              {
                error: `O plano "${companyPlan.name}" não libera Multi-IA (combinar Gemini, ChatGPT e Claude simultaneamente). Selecione o mesmo provedor nos serviços ou faça upgrade de plano.`,
              },
              { status: 403 }
            );
          }
        }
      }

      let metaExpiresAt: string | null | undefined = undefined;
      if (
        typeof integInput.meta_access_token === "string" &&
        integInput.meta_access_token.trim()
      ) {
        const inspection = await inspectMetaTokenValidity(
          integInput.meta_access_token.trim()
        );
        metaExpiresAt = inspection.expires_at;
      }

      const integrations = await saveCompanyIntegrations(
        targetCompanyId,
        {
          preferred_text_ai: integInput.preferred_text_ai as
            | "GEMINI"
            | "OPENAI"
            | "CLAUDE"
            | undefined,
          preferred_image_ai: integInput.preferred_image_ai as
            | "GEMINI"
            | "OPENAI"
            | "OPENAI_MINI"
            | undefined,
          gemini_api_key:
            typeof integInput.gemini_api_key === "string"
              ? integInput.gemini_api_key
              : undefined,
          openai_api_key:
            typeof integInput.openai_api_key === "string"
              ? integInput.openai_api_key
              : undefined,
          anthropic_api_key:
            typeof integInput.anthropic_api_key === "string"
              ? integInput.anthropic_api_key
              : undefined,
          meta_access_token:
            typeof integInput.meta_access_token === "string"
              ? integInput.meta_access_token
              : undefined,
          meta_token_expires_at: metaExpiresAt,
          ig_user_id:
            typeof integInput.ig_user_id === "string"
              ? integInput.ig_user_id
              : undefined,
          fb_page_id:
            typeof integInput.fb_page_id === "string"
              ? integInput.fb_page_id
              : undefined,
          r2_account_id:
            session.role === "SUPER_ADMIN" &&
            typeof integInput.r2_account_id === "string"
              ? integInput.r2_account_id
              : undefined,
          r2_access_key_id:
            session.role === "SUPER_ADMIN" &&
            typeof integInput.r2_access_key_id === "string"
              ? integInput.r2_access_key_id
              : undefined,
          r2_secret_access_key:
            session.role === "SUPER_ADMIN" &&
            typeof integInput.r2_secret_access_key === "string"
              ? integInput.r2_secret_access_key
              : undefined,
          r2_bucket_name:
            session.role === "SUPER_ADMIN" &&
            typeof integInput.r2_bucket_name === "string"
              ? integInput.r2_bucket_name
              : undefined,
          r2_public_url:
            session.role === "SUPER_ADMIN" &&
            typeof integInput.r2_public_url === "string"
              ? integInput.r2_public_url
              : undefined,
          tiktok_access_token:
            typeof integInput.tiktok_access_token === "string"
              ? integInput.tiktok_access_token
              : undefined,
          tiktok_open_id:
            typeof integInput.tiktok_open_id === "string"
              ? integInput.tiktok_open_id
              : undefined,
          tiktok_enabled:
            typeof integInput.tiktok_enabled === "boolean"
              ? integInput.tiktok_enabled
              : undefined,
          allow_image_ai_fallback:
            !allowMultiAiInPlan
              ? false
              : typeof integInput.allow_image_ai_fallback === "boolean"
                ? integInput.allow_image_ai_fallback
                : undefined,
          ai_service_preferences: sanitizedPrefs,
        },
        session.userId
      );

      return NextResponse.json({ integrations });
    }

    if (action === "test_integrations") {
      const storedSecrets = await getCompanySecrets(targetCompanyId);
      const draftInput =
        body.draftSecrets && typeof body.draftSecrets === "object"
          ? (body.draftSecrets as Record<string, unknown>)
          : {};
      const pickDraft = (key: string): string | null =>
        typeof draftInput[key] === "string" && draftInput[key].trim()
          ? draftInput[key].trim()
          : null;

      const secrets = {
        ...storedSecrets,
        meta_access_token:
          pickDraft("meta_access_token") ?? storedSecrets.meta_access_token,
        fb_page_id: pickDraft("fb_page_id") ?? storedSecrets.fb_page_id,
        ig_user_id: pickDraft("ig_user_id") ?? storedSecrets.ig_user_id,
        gemini_api_key:
          pickDraft("gemini_api_key") ?? storedSecrets.gemini_api_key,
        openai_api_key:
          pickDraft("openai_api_key") ?? storedSecrets.openai_api_key,
        anthropic_api_key:
          pickDraft("anthropic_api_key") ?? storedSecrets.anthropic_api_key,
      };
      const report: Record<string, unknown> = {};

      if (secrets.meta_access_token) {
        const metaInspection = await inspectMetaTokenValidity(
          secrets.meta_access_token,
          {
            fbPageId: secrets.fb_page_id,
            igUserId: secrets.ig_user_id,
          }
        );
        report.meta = metaInspection;
        if (metaInspection.facebook_page) {
          report.meta_facebook = metaInspection.facebook_page;
        }
        if (metaInspection.instagram_account) {
          report.meta_instagram = metaInspection.instagram_account;
        }
      } else {
        report.meta = {
          valid: false,
          configured: false,
          warning: "Token Meta não configurado.",
        };
        report.meta_facebook = {
          valid: false,
          configured: Boolean(secrets.fb_page_id),
          message: secrets.fb_page_id
            ? "Token Meta ausente para validar a Página do Facebook."
            : "Meta Token e FB_PAGE_ID não configurados.",
        };
        report.meta_instagram = {
          valid: false,
          configured: Boolean(secrets.ig_user_id),
          message: secrets.ig_user_id
            ? "Token Meta ausente para validar a conta Instagram."
            : "Meta Token e IG_USER_ID não configurados.",
        };
      }

      if (secrets.gemini_api_key) {
        const res = await validateProviderApiKey("GEMINI", secrets.gemini_api_key);
        report.gemini = { valid: res.valid, message: res.message };
      } else {
        report.gemini = {
          valid: false,
          configured: false,
          warning: "Chave Gemini não configurada.",
        };
      }

      if (secrets.openai_api_key) {
        const res = await validateProviderApiKey("OPENAI", secrets.openai_api_key);
        report.openai = { valid: res.valid, message: res.message };
      } else {
        report.openai = {
          valid: false,
          configured: false,
          warning: "Chave OpenAI não configurada.",
        };
      }

      if (secrets.anthropic_api_key) {
        const res = await validateProviderApiKey(
          "CLAUDE",
          secrets.anthropic_api_key
        );
        report.claude = { valid: res.valid, message: res.message };
      } else {
        report.claude = {
          valid: false,
          configured: false,
          warning: "Chave Anthropic Claude não configurada.",
        };
      }

      report.cloudflare_r2 = await testR2Connection(secrets.r2_config);

      if (secrets.tiktok_access_token) {
        try {
          const freshTk =
            (await refreshTikTokTokenIfNeeded(targetCompanyId)) ||
            secrets.tiktok_access_token;
          const tkRes = await fetch(
            "https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${freshTk}`,
                "Content-Type": "application/json; charset=UTF-8",
              },
              signal: AbortSignal.timeout(8000),
            }
          );
          const tkData = (await tkRes.json()) as {
            data?: {
              creator_username?: string;
              creator_nickname?: string;
              privacy_level_options?: string[];
            };
            error?: { code?: string; message?: string };
          };
          const tkValid = tkRes.ok && tkData.error?.code === "ok";
          const tkRawError = tkData.error?.message || "";
          const isInvalidTokenErr =
            tkData.error?.code === "access_token_invalid" ||
            /access token is invalid|not found in the request/i.test(tkRawError);
          report.tiktok = {
            valid: tkValid,
            username: tkData.data?.creator_username || null,
            nickname: tkData.data?.creator_nickname || null,
            privacy_level_options: tkData.data?.privacy_level_options || [],
            raw_error: tkRawError || null,
            message: tkValid
              ? `Conta TikTok @${tkData.data?.creator_username || "conectada"} ativa.`
              : isInvalidTokenErr
              ? "Token do TikTok inválido ou expirado. Reconecte sua conta do TikTok."
              : tkRawError || `Erro HTTP ${tkRes.status} no TikTok.`,
          };
        } catch (err) {
          report.tiktok = {
            valid: false,
            message:
              err instanceof Error ? err.message : "Erro ao validar TikTok.",
          };
        }
      } else {
        report.tiktok = {
          valid: false,
          configured: false,
          warning: "Conta TikTok não conectada.",
        };
      }

      return NextResponse.json({ report });
    }

    if (action === "create_topic_category") {
      const category = await createTopicCategory(
        targetCompanyId,
        String(body.name || ""),
        session.userId
      );
      const categories = await listTopicCategories(targetCompanyId);
      return NextResponse.json({ category, categories });
    }

    if (action === "rename_topic_category") {
      const category = await renameTopicCategory(
        targetCompanyId,
        String(body.categoryId || ""),
        String(body.name || ""),
        session.userId
      );
      const categories = await listTopicCategories(targetCompanyId);
      return NextResponse.json({ category, categories });
    }

    if (action === "delete_topic_category") {
      await deleteTopicCategory(
        targetCompanyId,
        String(body.categoryId || ""),
        session.userId
      );
      const categories = await listTopicCategories(targetCompanyId);
      return NextResponse.json({ ok: true, categories });
    }

    if (action === "upsert_topic") {
      const topicPayload = (body.topic || {}) as Record<string, unknown>;
      const categoryName =
        typeof topicPayload.category_name === "string"
          ? topicPayload.category_name.trim()
          : "";
      if (!categoryName) {
        return NextResponse.json(
          {
            error:
              "Informe a Categoria do assunto (obrigatória para organização).",
          },
          { status: 400 }
        );
      }

      const workspaceForTopic = await getCompanyWorkspace(targetCompanyId);
      const topicPlan = workspaceForTopic?.plan;
      const isNewTopic = !topicPayload.id;
      if (isNewTopic && topicPlan) {
        const existingTopics = workspaceForTopic?.topics || [];
        const maxTopics = Math.max(1, Number(topicPlan.max_topics || 15));
        if (existingTopics.length >= maxTopics) {
          return NextResponse.json(
            {
              error: `O plano "${topicPlan.name}" permite até ${maxTopics} assunto(s)/produto(s) cadastrado(s) (${existingTopics.length}/${maxTopics}). Exclua um assunto existente ou faça upgrade de plano.`,
            },
            { status: 403 }
          );
        }
      }
      const requestedPostFormat =
        topicPayload.post_format === "CAROUSEL" ? "CAROUSEL" : "SINGLE";
      const requestedPhotoMode =
        (topicPayload.ai_photo_mode as AIPhotoMode) || "NONE";

      if (topicPlan && topicPlan.allow_carousel === false && requestedPostFormat === "CAROUSEL") {
        return NextResponse.json(
          {
            error: `O plano "${topicPlan.name}" não habilita Carrosséis. Selecione Imagem Única ou faça upgrade de plano.`,
          },
          { status: 403 }
        );
      }
      if (
        topicPlan &&
        topicPlan.allow_ai_photo === false &&
        isPlanAiPhotoRequired(requestedPhotoMode)
      ) {
        return NextResponse.json(
          {
            error: `O plano "${topicPlan.name}" não habilita Imagem/Foto com IA. Use Padrão (Cards originais) ou Arte Pronta.`,
          },
          { status: 403 }
        );
      }
      const topic = await upsertTopic(
        targetCompanyId,
        {
          id:
            typeof topicPayload.id === "string" ? topicPayload.id : undefined,
          category_name: categoryName,
          title: String(topicPayload.title || "Novo Assunto"),
          niche_template: String(topicPayload.niche_template || "custom"),
          prompt_instructions: String(topicPayload.prompt_instructions || ""),
          offer_price:
            typeof topicPayload.offer_price === "string"
              ? topicPayload.offer_price
              : null,
          benefits_json: Array.isArray(topicPayload.benefits_json)
            ? (topicPayload.benefits_json as string[])
            : [],
          post_format:
            topicPayload.post_format === "CAROUSEL" ? "CAROUSEL" : "SINGLE",
          slides_count: Number(topicPayload.slides_count || 1),
          aspect_ratio: (topicPayload.aspect_ratio as "1:1" | "4:5" | "9:16") || "1:1",
          approval_mode:
            topicPayload.approval_mode === "DRAFT" ? "DRAFT" : "AUTO",
          ai_photo_mode:
            (topicPayload.ai_photo_mode as AIPhotoMode) || "NONE",
          ai_photo_prompt:
            typeof topicPayload.ai_photo_prompt === "string"
              ? topicPayload.ai_photo_prompt
              : null,
          photo_usage_mode:
            topicPayload.photo_usage_mode === "MULTI_REFERENCE" ||
            topicPayload.photo_usage_mode === "SINGLE_QUEUE" ||
            topicPayload.photo_usage_mode === "NO_PHOTO"
              ? (topicPayload.photo_usage_mode as TopicPhotoUsageMode)
              : topicPayload.photo_usage_mode === null
                ? null
                : undefined,
          preferred_text_ai: (() => {
            if (
              typeof topicPayload.preferred_text_model === "string" &&
              topicPayload.preferred_text_model.trim()
            ) {
              return decodeTextSelectionOverride(
                topicPayload.preferred_text_model
              ).preferredTextAI;
            }
            return topicPayload.preferred_text_ai === "GEMINI" ||
              topicPayload.preferred_text_ai === "OPENAI" ||
              topicPayload.preferred_text_ai === "CLAUDE"
              ? topicPayload.preferred_text_ai
              : null;
          })(),
          preferred_text_model:
            typeof topicPayload.preferred_text_model === "string" &&
            topicPayload.preferred_text_model.trim()
              ? decodeTextSelectionOverride(topicPayload.preferred_text_model)
                  .preferredTextModel
              : null,
          preferred_image_ai: (() => {
            if (typeof topicPayload.preferred_image_model === "string" && topicPayload.preferred_image_model.trim()) {
              return decodeImageSelectionOverride(topicPayload.preferred_image_model).preferredImageAI;
            }
            return topicPayload.preferred_image_ai === "GEMINI" ||
              topicPayload.preferred_image_ai === "OPENAI" ||
              topicPayload.preferred_image_ai === "OPENAI_MINI"
              ? topicPayload.preferred_image_ai
              : null;
          })(),
          preferred_image_model:
            typeof topicPayload.preferred_image_model === "string" &&
            topicPayload.preferred_image_model.trim()
              ? decodeImageSelectionOverride(topicPayload.preferred_image_model)
                  .preferredImageModel
              : null,
          publish_to_stories: Boolean(topicPayload.publish_to_stories),
          publish_targets:
            topicPayload.publish_targets &&
            typeof topicPayload.publish_targets === "object"
              ? (topicPayload.publish_targets as PublishTargets)
              : undefined,
          schedule_days: Array.isArray(topicPayload.schedule_days)
            ? (topicPayload.schedule_days as number[])
            : [1, 3, 5],
          schedule_times: Array.isArray(topicPayload.schedule_times)
            ? (topicPayload.schedule_times as string[])
            : undefined,
          schedule_time: String(topicPayload.schedule_time || "10:00"),
          repost_mode:
            topicPayload.repost_mode === "REPOST_ONLY" ||
            topicPayload.repost_mode === "AFTER_POOL" ||
            topicPayload.repost_mode === "OFF"
              ? (topicPayload.repost_mode as TopicRepostMode)
              : undefined,
          repost_target_pool:
            topicPayload.repost_target_pool !== undefined
              ? Number(topicPayload.repost_target_pool)
              : undefined,
          repost_caption_mode:
            topicPayload.repost_caption_mode === "NEW_AI" ||
            topicPayload.repost_caption_mode === "SAME"
              ? (topicPayload.repost_caption_mode as TopicRepostCaptionMode)
              : undefined,
          repost_min_days:
            topicPayload.repost_min_days !== undefined
              ? Number(topicPayload.repost_min_days)
              : undefined,
          repost_cycle_reposts:
            topicPayload.repost_cycle_reposts !== undefined
              ? Number(topicPayload.repost_cycle_reposts)
              : undefined,
          repost_cycle_new:
            topicPayload.repost_cycle_new !== undefined
              ? Number(topicPayload.repost_cycle_new)
              : undefined,
          raw_art_queue_mode:
            topicPayload.raw_art_queue_mode === "PAUSE_WHEN_DONE" ||
            topicPayload.raw_art_queue_mode === "LOOP"
              ? (topicPayload.raw_art_queue_mode as TopicRawArtQueueMode)
              : undefined,
          raw_art_vision_caption:
            typeof topicPayload.raw_art_vision_caption === "boolean"
              ? topicPayload.raw_art_vision_caption
              : undefined,
          is_active:
            typeof topicPayload.is_active === "boolean"
              ? topicPayload.is_active
              : true,
        },
        session.userId
      );

      const copyFromId =
        !topicPayload.id && typeof body.copyPhotosFromTopicId === "string"
          ? body.copyPhotosFromTopicId.trim()
          : "";
      const copiedPhotosCount = copyFromId
        ? await copyTopicPhotosBetweenTopics({
            companyId: targetCompanyId,
            sourceTopicId: copyFromId,
            targetTopicId: topic.id,
            userId: session.userId,
          })
        : 0;

      return NextResponse.json({ topic, copiedPhotosCount });
    }

    if (action === "delete_topic") {
      await deleteTopic(
        targetCompanyId,
        String(body.topicId || ""),
        session.userId
      );
      return NextResponse.json({ ok: true });
    }

    if (action === "duplicate_topic") {
      const sourceTopicId = String(body.topicId || "").trim();
      if (!sourceTopicId) {
        return NextResponse.json(
          { error: "Informe topicId do assunto a duplicar." },
          { status: 400 }
        );
      }

      const topics = await listTopicsByCompany(targetCompanyId);
      const source = topics.find((t) => t.id === sourceTopicId);
      if (!source) {
        return NextResponse.json(
          { error: "Assunto original não encontrado para esta empresa." },
          { status: 404 }
        );
      }

      const workspaceForDup = await getCompanyWorkspace(targetCompanyId);
      const dupPlan = workspaceForDup?.plan;
      if (dupPlan) {
        const maxTopics = Math.max(1, Number(dupPlan.max_topics || 15));
        if (topics.length >= maxTopics) {
          return NextResponse.json(
            {
              error: `O plano "${dupPlan.name}" permite até ${maxTopics} assunto(s)/produto(s) cadastrado(s) (${topics.length}/${maxTopics}). Exclua um assunto existente ou faça upgrade de plano.`,
            },
            { status: 403 }
          );
        }
      }
      const dupFormat =
        dupPlan && dupPlan.allow_carousel === false
          ? "SINGLE"
          : source.post_format === "CAROUSEL"
            ? "CAROUSEL"
            : "SINGLE";
      const dupPhotoMode: AIPhotoMode =
        dupPlan &&
        dupPlan.allow_ai_photo === false &&
        isPlanAiPhotoRequired(source.ai_photo_mode)
          ? "NONE"
          : source.ai_photo_mode || "NONE";

      const requestedTitle =
        typeof body.newTitle === "string" ? body.newTitle.trim() : "";
      const duplicateTitle = requestedTitle || `${source.title} (Cópia)`;
      const copyPhotos = body.copyPhotos !== false;

      const duplicatedTopic = await upsertTopic(
        targetCompanyId,
        {
          category_name: source.category_name?.trim() || "Geral",
          title: duplicateTitle,
          niche_template: source.niche_template || "custom",
          prompt_instructions: source.prompt_instructions || "",
          offer_price: source.offer_price ?? null,
          benefits_json: Array.isArray(source.benefits_json)
            ? [...source.benefits_json]
            : [],
          post_format: dupFormat,
          slides_count: dupFormat === "CAROUSEL" ? source.slides_count || 1 : 1,
          aspect_ratio: source.aspect_ratio || "1:1",
          approval_mode: source.approval_mode === "DRAFT" ? "DRAFT" : "AUTO",
          ai_photo_mode: dupPhotoMode,
          ai_photo_prompt: source.ai_photo_prompt ?? null,
          photo_usage_mode: source.photo_usage_mode ?? undefined,
          preferred_text_ai: source.preferred_text_ai ?? null,
          preferred_text_model: source.preferred_text_model ?? null,
          preferred_image_ai: source.preferred_image_ai ?? null,
          preferred_image_model: source.preferred_image_model ?? null,
          publish_to_stories: Boolean(source.publish_to_stories),
          publish_targets: source.publish_targets
            ? { ...source.publish_targets }
            : undefined,
          schedule_days: Array.isArray(source.schedule_days)
            ? [...source.schedule_days]
            : [1, 3, 5],
          schedule_times: Array.isArray(source.schedule_times)
            ? [...source.schedule_times]
            : undefined,
          schedule_time: source.schedule_time || "10:00",
          repost_mode: source.repost_mode ?? "OFF",
          repost_target_pool: source.repost_target_pool ?? 15,
          repost_caption_mode: source.repost_caption_mode ?? "SAME",
          repost_min_days: source.repost_min_days ?? 15,
          repost_cycle_reposts: source.repost_cycle_reposts ?? 3,
          repost_cycle_new: source.repost_cycle_new ?? 0,
          raw_art_queue_mode: source.raw_art_queue_mode ?? "LOOP",
          raw_art_vision_caption: source.raw_art_vision_caption !== false,
          is_active: source.is_active,
        },
        session.userId
      );

      const copiedPhotosCount = copyPhotos
        ? await copyTopicPhotosBetweenTopics({
            companyId: targetCompanyId,
            sourceTopicId: source.id,
            targetTopicId: duplicatedTopic.id,
            userId: session.userId,
          })
        : 0;

      return NextResponse.json({
        topic: duplicatedTopic,
        copiedPhotosCount,
      });
    }

    if (action === "toggle_topic_active") {
      const topicId = String(body.topicId || "").trim();
      if (!topicId) {
        return NextResponse.json(
          { error: "Informe topicId para alterar o status." },
          { status: 400 }
        );
      }
      const topics = await listTopicsByCompany(targetCompanyId);
      const source = topics.find((t) => t.id === topicId);
      if (!source) {
        return NextResponse.json(
          { error: "Assunto não encontrado." },
          { status: 404 }
        );
      }
      const nextActive =
        typeof body.isActive === "boolean" ? body.isActive : !source.is_active;
      const updatedTopic = await upsertTopic(
        targetCompanyId,
        {
          id: source.id,
          category_name: source.category_name?.trim() || "Geral",
          title: source.title,
          niche_template: source.niche_template || "custom",
          prompt_instructions: source.prompt_instructions || "",
          offer_price: source.offer_price ?? null,
          benefits_json: Array.isArray(source.benefits_json)
            ? source.benefits_json
            : [],
          post_format: source.post_format === "CAROUSEL" ? "CAROUSEL" : "SINGLE",
          slides_count: source.slides_count || 1,
          aspect_ratio: source.aspect_ratio || "1:1",
          approval_mode: source.approval_mode === "DRAFT" ? "DRAFT" : "AUTO",
          ai_photo_mode: source.ai_photo_mode || "NONE",
          ai_photo_prompt: source.ai_photo_prompt ?? null,
          photo_usage_mode: source.photo_usage_mode ?? undefined,
          preferred_text_ai: source.preferred_text_ai ?? null,
          preferred_text_model: source.preferred_text_model ?? null,
          preferred_image_ai: source.preferred_image_ai ?? null,
          preferred_image_model: source.preferred_image_model ?? null,
          publish_to_stories: Boolean(source.publish_to_stories),
          publish_targets: source.publish_targets,
          schedule_days: Array.isArray(source.schedule_days)
            ? source.schedule_days
            : [1, 3, 5],
          schedule_times: source.schedule_times,
          schedule_time: source.schedule_time || "10:00",
          is_active: nextActive,
        },
        session.userId
      );
      return NextResponse.json({ topic: updatedTopic });
    }

    if (action === "upload_photo_chunk") {
      const uploadId = String(body.uploadId || "").trim();
      const chunkIndex = Number(body.chunkIndex);
      const chunkBase64Raw =
        typeof body.chunkBase64 === "string" ? body.chunkBase64 : "";
      const chunkBase64Clean = chunkBase64Raw.replace(
        /^data:[^;]+;base64,/,
        ""
      );
      if (!uploadId || !chunkBase64Clean) {
        return NextResponse.json(
          { error: "Informe uploadId e os dados da parte do arquivo." },
          { status: 400 }
        );
      }
      const chunkBuffer = Buffer.from(chunkBase64Clean, "base64");
      if (chunkBuffer.byteLength === 0 || chunkBuffer.byteLength > 2_500_000) {
        return NextResponse.json(
          { error: "Tamanho inválido para parte de upload." },
          { status: 400 }
        );
      }
      try {
        const secrets = await getCompanySecrets(targetCompanyId);
        await uploadPhotoChunkToR2({
          companyId: targetCompanyId,
          uploadId,
          chunkIndex,
          buffer: chunkBuffer,
          r2Config: secrets.r2_config,
        });
        return NextResponse.json({ ok: true });
      } catch (chunkErr) {
        return NextResponse.json(
          {
            error:
              chunkErr instanceof Error
                ? chunkErr.message
                : "Falha ao gravar parte da foto no R2.",
          },
          { status: 400 }
        );
      }
    }

    if (action === "optimize_studio_photo") {
      const contentType =
        typeof body.contentType === "string"
          ? body.contentType
          : "image/jpeg";
      try {
        const secrets = await getCompanySecrets(targetCompanyId);
        const rawBuffer = await resolveUploadedPhotoBuffer({
          body,
          companyId: targetCompanyId,
          r2Config: secrets.r2_config,
        });
        const optimized = await optimizeOriginalPhotoForR2(
          rawBuffer,
          contentType
        );
        return NextResponse.json({
          dataUrl: `data:${optimized.contentType};base64,${optimized.buffer.toString("base64")}`,
          contentType: optimized.contentType,
        });
      } catch (optErr) {
        return NextResponse.json(
          {
            error:
              optErr instanceof Error
                ? optErr.message
                : "Imagem fora do padrão exigido.",
          },
          { status: 400 }
        );
      }
    }

    if (action === "upload_topic_photo") {
      const topicId = String(body.topicId || "");
      const aiPromptUsed =
        typeof body.aiPromptUsed === "string" ? body.aiPromptUsed : null;
      const role =
        typeof body.role === "string"
          ? (body.role as TopicPhotoRole)
          : undefined;
      const label =
        typeof body.label === "string" ? body.label.trim() || null : null;
      const includeInAi =
        typeof body.includeInAi === "boolean"
          ? body.includeInAi
          : typeof body.include_in_ai === "boolean"
            ? body.include_in_ai
            : true;
      let originalUrl =
        typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";

      const hasChunkedUpload =
        typeof body.chunkUploadId === "string" &&
        body.chunkUploadId.trim().length > 0;
      if (
        !originalUrl &&
        (hasChunkedUpload || typeof body.fileBase64 === "string")
      ) {
        const contentType =
          typeof body.contentType === "string"
            ? body.contentType
            : "image/jpeg";
        const secrets = await getCompanySecrets(targetCompanyId);
        let optimized: Awaited<ReturnType<typeof optimizeOriginalPhotoForR2>>;
        try {
          const rawBuffer = await resolveUploadedPhotoBuffer({
            body,
            companyId: targetCompanyId,
            r2Config: secrets.r2_config,
          });
          optimized = await optimizeOriginalPhotoForR2(rawBuffer, contentType);
          await assertCompanyStorageQuota(
            targetCompanyId,
            optimized.buffer.byteLength
          );
        } catch (optErr) {
          return NextResponse.json(
            {
              error:
                optErr instanceof Error
                  ? optErr.message
                  : "Imagem fora do padrão exigido.",
            },
            { status: 400 }
          );
        }
        const uniqueSuffix = `${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 7)}`;
        originalUrl = await uploadBufferToR2(
          optimized.buffer,
          `companies/${targetCompanyId}/originals/${uniqueSuffix}.${optimized.ext}`,
          optimized.contentType,
          secrets.r2_config
        );
      }

      if (!originalUrl || !topicId) {
        return NextResponse.json(
          { error: "Informe topicId e uma imagem válida." },
          { status: 400 }
        );
      }

      const photo = await addTopicPhoto({
        company_id: targetCompanyId,
        topic_id: topicId,
        original_url: originalUrl,
        ai_prompt_used: aiPromptUsed,
        role,
        label,
        include_in_ai: includeInAi,
        user_id: session.userId,
      });

      return NextResponse.json({ photo });
    }

    if (action === "update_topic_photo") {
      const photoId = String(body.photoId || "");
      if (!photoId) {
        return NextResponse.json(
          { error: "Informe photoId." },
          { status: 400 }
        );
      }
      const updated = await updateTopicPhotoMetadata({
        companyId: targetCompanyId,
        photoId,
        role:
          typeof body.role === "string"
            ? (body.role as TopicPhotoRole)
            : undefined,
        label:
          body.label !== undefined
            ? typeof body.label === "string"
              ? body.label.trim() || null
              : null
            : undefined,
        include_in_ai:
          typeof body.includeInAi === "boolean"
            ? body.includeInAi
            : typeof body.include_in_ai === "boolean"
              ? body.include_in_ai
              : undefined,
      });
      if (!updated) {
        return NextResponse.json(
          { error: "Foto não encontrada." },
          { status: 404 }
        );
      }
      return NextResponse.json({ photo: updated });
    }

    if (action === "prepare_topic_video_upload") {
      if (isDemoVisitorSession(session.role, targetCompanyId)) {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const topicId = String(body.topicId || "").trim();
      const fileSizeBytes = Number(body.fileSizeBytes || 0);
      const rawContentType = String(body.contentType || "video/mp4")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const allowedTypes: Record<string, string> = {
        "video/mp4": "mp4",
        "video/quicktime": "mov",
        "video/x-m4v": "m4v",
        "video/webm": "webm",
      };
      const ext = allowedTypes[rawContentType];
      if (!topicId || !ext) {
        return NextResponse.json(
          { error: "Envie um vídeo válido nos formatos MP4, MOV ou WebM." },
          { status: 400 }
        );
      }
      if (
        !Number.isFinite(fileSizeBytes) ||
        fileSizeBytes <= 0 ||
        fileSizeBytes > MAX_TOPIC_VIDEO_UPLOAD_BYTES
      ) {
        return NextResponse.json(
          {
            error:
              "O vídeo excede o limite máximo de 100 MB por arquivo. Exporte em 1080p MP4 (H.264) e tente novamente.",
          },
          { status: 400 }
        );
      }

      try {
        await assertCompanyStorageQuota(
          targetCompanyId,
          fileSizeBytes + 200_000
        );
      } catch (quotaErr) {
        return NextResponse.json(
          {
            error:
              quotaErr instanceof Error
                ? quotaErr.message
                : "Limite de armazenamento atingido.",
          },
          { status: 400 }
        );
      }

      const secrets = await getCompanySecrets(targetCompanyId);
      const uniqueSuffix = `${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;
      const videoKey = `companies/${targetCompanyId}/topic-videos/${topicId}/${uniqueSuffix}.${ext}`;
      const presigned = await createR2PresignedPutUrl({
        key: videoKey,
        contentType: rawContentType,
        expiresInSec: 900,
        r2Config: secrets.r2_config,
      });

      let thumbnailUrl: string | null = null;
      if (
        typeof body.thumbnailBase64 === "string" &&
        body.thumbnailBase64.trim()
      ) {
        try {
          const cleanB64 = body.thumbnailBase64.replace(
            /^data:[^;]+;base64,/,
            ""
          );
          const optimizedThumb = await optimizeOriginalPhotoForR2(
            Buffer.from(cleanB64, "base64"),
            "image/jpeg"
          );
          thumbnailUrl = await uploadBufferToR2(
            optimizedThumb.buffer,
            `companies/${targetCompanyId}/topic-videos/${topicId}/${uniqueSuffix}-thumb.${optimizedThumb.ext}`,
            optimizedThumb.contentType,
            secrets.r2_config
          );
        } catch {
          thumbnailUrl = null;
        }
      }

      return NextResponse.json({
        uploadUrl: presigned.uploadUrl,
        videoUrl: presigned.publicUrl,
        thumbnailUrl,
        videoKey: presigned.key,
      });
    }

    if (action === "register_topic_video") {
      if (isDemoVisitorSession(session.role, targetCompanyId)) {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const topicId = String(body.topicId || "").trim();
      const videoUrl = String(body.videoUrl || "").trim();
      const thumbnailUrl =
        typeof body.thumbnailUrl === "string" && body.thumbnailUrl.trim()
          ? body.thumbnailUrl.trim()
          : null;
      const label =
        typeof body.label === "string" ? body.label.trim() || null : null;
      const durationSec =
        typeof body.durationSec === "number" &&
        Number.isFinite(body.durationSec) &&
        body.durationSec > 0
          ? body.durationSec
          : null;
      const width =
        typeof body.width === "number" && Number.isFinite(body.width)
          ? body.width
          : null;
      const height =
        typeof body.height === "number" && Number.isFinite(body.height)
          ? body.height
          : null;
      const sizeBytes =
        typeof body.sizeBytes === "number" && Number.isFinite(body.sizeBytes)
          ? body.sizeBytes
          : null;

      if (!topicId || !videoUrl) {
        return NextResponse.json(
          { error: "Informe topicId e videoUrl válidos." },
          { status: 400 }
        );
      }

      const photo = await addTopicPhoto({
        company_id: targetCompanyId,
        topic_id: topicId,
        original_url: videoUrl,
        enhanced_url: thumbnailUrl,
        role: "REFERENCE",
        label,
        include_in_ai: true,
        media_type: "VIDEO",
        duration_sec: durationSec,
        width,
        height,
        size_bytes: sizeBytes,
        user_id: session.userId,
      });

      return NextResponse.json({ photo });
    }

    if (action === "upload_topic_video_cover") {
      if (isDemoVisitorSession(session.role, targetCompanyId)) {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const photoId = String(body.photoId || "").trim();
      if (!photoId) {
        return NextResponse.json(
          { error: "Informe photoId." },
          { status: 400 }
        );
      }
      const allItems = await listPhotosByCompany(targetCompanyId);
      const found = allItems.find((p) => p.id === photoId);
      if (!found || found.media_type !== "VIDEO") {
        return NextResponse.json(
          { error: "Vídeo não encontrado neste assunto." },
          { status: 404 }
        );
      }

      const contentType =
        typeof body.contentType === "string"
          ? body.contentType
          : "image/jpeg";
      const secrets = await getCompanySecrets(targetCompanyId);
      let optimized: Awaited<ReturnType<typeof optimizeOriginalPhotoForR2>>;
      try {
        const rawBuffer = await resolveUploadedPhotoBuffer({
          body,
          companyId: targetCompanyId,
          r2Config: secrets.r2_config,
        });
        optimized = await optimizeOriginalPhotoForR2(rawBuffer, contentType);
        await assertCompanyStorageQuota(
          targetCompanyId,
          optimized.buffer.byteLength
        );
      } catch (optErr) {
        return NextResponse.json(
          {
            error:
              optErr instanceof Error
                ? optErr.message
                : "Imagem de capa fora do padrão exigido.",
          },
          { status: 400 }
        );
      }

      const uniqueSuffix = `${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;
      const newCoverUrl = await uploadBufferToR2(
        optimized.buffer,
        `companies/${targetCompanyId}/topic-videos/${found.topic_id}/cover-${uniqueSuffix}.${optimized.ext}`,
        optimized.contentType,
        secrets.r2_config
      );

      const updated = await updateTopicPhotoCoverUrl({
        companyId: targetCompanyId,
        photoId,
        coverUrl: newCoverUrl,
      });

      if (
        found.enhanced_url &&
        found.enhanced_url.trim() &&
        found.enhanced_url.trim() !== newCoverUrl
      ) {
        await deleteR2AssetsByUrls({
          urls: [found.enhanced_url.trim()],
          r2Config: secrets.r2_config,
          companyId: targetCompanyId,
        }).catch(() => {});
      }

      return NextResponse.json({ photo: updated });
    }

    if (action === "delete_topic_photo") {
      const photoId = String(body.photoId || "");
      if (photoId) {
        const allItems = await listPhotosByCompany(targetCompanyId);
        const found = allItems.find((p) => p.id === photoId);
        if (found && found.media_type === "VIDEO") {
          const secrets = await getCompanySecrets(targetCompanyId);
          const urlsToDelete = [found.original_url, found.enhanced_url].filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          );
          if (urlsToDelete.length > 0) {
            await deleteR2AssetsByUrls({
              urls: urlsToDelete,
              r2Config: secrets.r2_config,
              companyId: targetCompanyId,
            }).catch(() => {});
          }
        }
      }
      await deleteTopicPhoto(targetCompanyId, photoId);
      return NextResponse.json({ ok: true });
    }

    if (action === "reset_topic_photos_usage") {
      if (isDemoVisitorSession(session.role, targetCompanyId)) {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const topicId = String(body.topicId || "").trim();
      const reactivate = Boolean(body.reactivate);
      if (!topicId) {
        return NextResponse.json(
          { error: "ID do assunto não informado." },
          { status: 400 }
        );
      }
      const resetCount = await resetTopicPhotosUsage(targetCompanyId, topicId);
      if (reactivate) {
        const topics = await listTopicsByCompany(targetCompanyId);
        const found = topics.find((t) => t.id === topicId);
        if (found) {
          await upsertTopic(
            targetCompanyId,
            { ...found, is_active: true },
            session.userId
          );
        }
      }
      const workspace = await getCompanyWorkspace(targetCompanyId);
      return NextResponse.json({ resetCount, workspace });
    }

    if (action === "approve_draft_post") {
      const postId = String(body.postId || "");
      const draft = await getPostRecordById(targetCompanyId, postId);
      if (!draft) {
        return NextResponse.json(
          { error: "Rascunho não encontrado." },
          { status: 404 }
        );
      }
      if (draft.status === "PUBLISHED") {
        return NextResponse.json(
          { error: "Este rascunho já foi publicado anteriormente." },
          { status: 400 }
        );
      }

      const quota = await checkCompanyQuotaAndStatus(targetCompanyId);
      if (!quota.allowed) {
        return NextResponse.json({ error: quota.reason }, { status: 403 });
      }

      const finalContent: GeneratedContentPayload =
        body.editedContent && typeof body.editedContent === "object"
          ? (body.editedContent as GeneratedContentPayload)
          : draft.content_json;

      const bodyImageUrls = Array.isArray(body.imageUrls)
        ? body.imageUrls.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          )
        : [];
      const finalImageUrls =
        bodyImageUrls.length > 0 ? bodyImageUrls : draft.image_urls_json;

      const secrets = await getCompanySecrets(targetCompanyId);
      const logs = [...(draft.logs_json || [])];
      const fullCaption = `${finalContent.legenda.trim()}\n\n${(finalContent.hashtags || "").trim()}`.trim();

      let matchedTopic = null;
      if (draft.topic_id) {
        const topics = await listTopicsByCompany(targetCompanyId);
        matchedTopic = topics.find((t) => t.id === draft.topic_id) || null;
      }
      const publishTargets = normalizePublishTargets(
        body.publishTargets && typeof body.publishTargets === "object"
          ? (body.publishTargets as Partial<PublishTargets>)
          : matchedTopic?.publish_targets,
        typeof body.publishToStories === "boolean"
          ? body.publishToStories
          : matchedTopic?.publish_to_stories
      );
      const needsVertical =
        publishTargets.ig_stories ||
        publishTargets.fb_stories ||
        publishTargets.tiktok_feed;

      const bodyStoryUrls = Array.isArray(body.storyImageUrls)
        ? body.storyImageUrls.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          )
        : [];
      let finalStoryUrls =
        bodyStoryUrls.length > 0
          ? bodyStoryUrls
          : draft.story_image_urls_json || [];
      if (finalStoryUrls.length === 0 && needsVertical) {
        if (draft.aspect_ratio === "9:16") {
          finalStoryUrls = [...finalImageUrls];
        } else {
          finalStoryUrls = await Promise.all(
            finalImageUrls.map((u) =>
              buildVertical916FromFeedUrl({
                companyId: targetCompanyId,
                feedImageUrl: u,
                r2Config: secrets.r2_config,
                logs,
              })
            )
          );
        }
      }

      const freshTikTokToken = await refreshTikTokTokenIfNeeded(targetCompanyId);
      const siteBaseUrl = (
        process.env.NEXT_PUBLIC_SITE_URL || "https://social.pilotflow.com.br"
      )
        .trim()
        .replace(/\/+$/, "");
      const verticalOrFeedForTikTok =
        finalStoryUrls.length > 0 ? finalStoryUrls : finalImageUrls;
      const tiktokImageUrls = verticalOrFeedForTikTok.map((u) =>
        u.includes("/api/media/proxy?")
          ? u
          : `${siteBaseUrl}/api/media/proxy?url=${encodeURIComponent(u)}`
      );

      const draftVideoUrl =
        finalContent.video_url?.trim() ||
        draft.content_json?.video_url?.trim() ||
        null;
      const isRawVideo = Boolean(
        finalContent.is_raw_video ||
          draft.content_json?.is_raw_video ||
          matchedTopic?.ai_photo_mode === "RAW_VIDEO"
      );

      const isVideoUrl = (u?: string | null): boolean =>
        Boolean(u && /\.(mp4|mov|m4v|webm)(\?|$)/i.test(u.trim()));

      let safeFinalImageUrls = finalImageUrls;
      let safeFinalStoryUrls = finalStoryUrls;
      let instagramPostId: string | null = null;
      let facebookPostId: string | null = null;
      let tiktokPostId: string | null = null;
      let publishedMetaIds: PublishedMetaChannelIds = {};
      let tempStoryVideoUrls: string[] = [];
      let matchedRawVideoItem: Awaited<
        ReturnType<typeof listPhotosByCompany>
      >[number] | null = null;

      if (isRawVideo) {
        const topicItems = await listPhotosByCompany(targetCompanyId);
        const matchedVideo = draftVideoUrl
          ? topicItems.find((p) => p.original_url.trim() === draftVideoUrl)
          : undefined;
        matchedRawVideoItem = matchedVideo || null;
        safeFinalImageUrls = finalImageUrls.filter((u) => !isVideoUrl(u));
        safeFinalStoryUrls = finalStoryUrls.filter((u) => !isVideoUrl(u));
        if (
          safeFinalImageUrls.length === 0 &&
          matchedVideo?.enhanced_url?.trim() &&
          !isVideoUrl(matchedVideo.enhanced_url)
        ) {
          safeFinalImageUrls = [matchedVideo.enhanced_url.trim()];
        }
        if (
          draftVideoUrl &&
          (publishTargets.ig_stories || publishTargets.fb_stories) &&
          (matchedVideo?.duration_sec || 0) > 60
        ) {
          try {
            const splitRes = await splitVideoForStoriesWithCloudRun({
              companyId: targetCompanyId,
              videoUrl: draftVideoUrl,
              durationSec: matchedVideo!.duration_sec!,
              segmentSec: 58,
              maxParts: 3,
              r2Config: secrets.r2_config,
              uploadToR2: async (buf, key, ct, r2) =>
                uploadBufferToR2(buf, key, ct, r2),
              logs,
            });
            tempStoryVideoUrls = splitRes.segmentUrls;
          } catch (splitErr) {
            logs.push(
              `[${new Date().toISOString()}] Aviso Stories > 60s: ${
                splitErr instanceof Error ? splitErr.message : String(splitErr)
              }`
            );
          }
        }
      }

      const tiktokVideoUrl =
        isRawVideo && draftVideoUrl
          ? `${siteBaseUrl}/api/media/proxy?format=video&url=${encodeURIComponent(
              draftVideoUrl
            )}`
          : null;

      try {
        const [metaSettled, tkSettled] = await Promise.allSettled([
          publishToMetaChannels({
            igUserId: secrets.ig_user_id,
            fbPageId: secrets.fb_page_id,
            metaAccessToken: secrets.meta_access_token,
            imageUrls: safeFinalImageUrls,
            storyImageUrls: safeFinalStoryUrls,
            videoUrl: draftVideoUrl,
            isRawVideo,
            storyVideoUrls: tempStoryVideoUrls,
            caption: fullCaption,
            publishTargets,
            publishToStories:
              publishTargets.ig_stories || publishTargets.fb_stories,
            logs,
            onPartialPublish: async (ids) => {
              if (ids.instagramPostId) instagramPostId = ids.instagramPostId;
              if (ids.facebookPostId) facebookPostId = ids.facebookPostId;
              if (ids.channelIds) {
                publishedMetaIds = { ...publishedMetaIds, ...ids.channelIds };
              }
              const patch: Parameters<typeof updatePostRecord>[1] = {
                logs_json: [...logs],
                content_json: {
                  ...finalContent,
                  published_meta_ids: publishedMetaIds,
                },
              };
              if (ids.instagramPostId) patch.ig_post_id = ids.instagramPostId;
              if (ids.facebookPostId) patch.fb_post_id = ids.facebookPostId;
              await updatePostRecord(draft.id, patch).catch(() => {});
            },
          }),
          publishToTikTok({
            tiktokAccessToken: freshTikTokToken,
            enabled: Boolean(
              secrets.tiktok_enabled && publishTargets.tiktok_feed
            ),
            imageUrls: tiktokImageUrls,
            videoUrl: tiktokVideoUrl,
            caption: fullCaption,
            logs,
            onPublished: async (tkId) => {
              tiktokPostId = tkId;
              await updatePostRecord(draft.id, {
                tiktok_post_id: tkId,
                logs_json: [...logs],
              }).catch(() => {});
            },
          }),
        ]);

        if (tkSettled.status === "fulfilled" && tkSettled.value) {
          tiktokPostId = tkSettled.value;
        }
        if (metaSettled.status === "fulfilled") {
          instagramPostId = metaSettled.value.instagramPostId;
          facebookPostId = metaSettled.value.facebookPostId;
          if (metaSettled.value.channelIds) {
            publishedMetaIds = {
              ...publishedMetaIds,
              ...metaSettled.value.channelIds,
            };
          }
        }

        if (metaSettled.status === "rejected") {
          throw metaSettled.reason;
        }
        if (tkSettled.status === "rejected") {
          throw tkSettled.reason;
        }
      } catch (pubErr) {
        logs.push(
          `ERRO_PUBLICACAO: ${
            pubErr instanceof Error ? pubErr.message : String(pubErr)
          }`
        );
        await updatePostRecord(draft.id, {
          status: "ERROR",
          content_json: {
            ...finalContent,
            published_meta_ids: publishedMetaIds,
          },
          ...(instagramPostId ? { ig_post_id: instagramPostId } : {}),
          ...(facebookPostId ? { fb_post_id: facebookPostId } : {}),
          ...(tiktokPostId ? { tiktok_post_id: tiktokPostId } : {}),
          logs_json: logs,
        }).catch(() => {});
        throw pubErr;
      } finally {
        if (tempStoryVideoUrls.length > 0) {
          await deleteR2AssetsByUrls({
            urls: tempStoryVideoUrls,
            r2Config: secrets.r2_config,
            companyId: targetCompanyId,
          }).catch(() => {});
        }
      }

      const publishedAtIso = new Date().toISOString();
      const updated = await updatePostRecord(draft.id, {
        status: "PUBLISHED",
        created_at: publishedAtIso,
        headline: finalContent.headline_arte || draft.headline,
        content_json: {
          ...finalContent,
          published_meta_ids: publishedMetaIds,
        },
        image_urls_json: finalImageUrls,
        ig_post_id: instagramPostId,
        fb_post_id: facebookPostId,
        tiktok_post_id: tiktokPostId,
        logs_json: logs,
      });

      await incrementCompanyPostUsage(targetCompanyId, draft.topic_id);
      if (isRawVideo && matchedRawVideoItem) {
        await markTopicPhotoUsed(
          matchedRawVideoItem,
          matchedRawVideoItem.enhanced_url || null
        ).catch(() => {});
      }

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "DRAFT_APPROVED_AND_PUBLISHED",
        details_json: { post_id: draft.id, ig_post_id: instagramPostId },
      });

      return NextResponse.json({ post: updated });
    }

    if (action === "update_draft_post") {
      const postId = String(body.postId || "").trim();
      const posts = await listPostsHistory(targetCompanyId, 50);
      const existingDraft = postId
        ? posts.find((p) => p.id === postId && p.status === "PENDING_APPROVAL")
        : undefined;

      const bodyImageUrls = Array.isArray(body.imageUrls)
        ? body.imageUrls.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          )
        : [];
      const bodyStoryUrls = Array.isArray(body.storyImageUrls)
        ? body.storyImageUrls.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          )
        : [];
      const bodyPublishTargets =
        body.publishTargets && typeof body.publishTargets === "object"
          ? normalizePublishTargets(
              body.publishTargets as Record<string, boolean>
            )
          : undefined;
      const bodyLogs = Array.isArray(body.logs)
        ? body.logs.filter((x): x is string => typeof x === "string")
        : [];

      if (existingDraft) {
        const rawEditedContent =
          body.editedContent && typeof body.editedContent === "object"
            ? (body.editedContent as GeneratedContentPayload)
            : existingDraft.content_json;
        const editedContent: GeneratedContentPayload =
          !rawEditedContent.image_provider_used &&
          existingDraft.content_json?.image_provider_used
            ? {
                ...rawEditedContent,
                image_provider_used:
                  existingDraft.content_json.image_provider_used,
              }
            : rawEditedContent;

        const finalImageUrls =
          bodyImageUrls.length > 0 ? bodyImageUrls : existingDraft.image_urls_json;
        const finalStoryUrls =
          bodyStoryUrls.length > 0
            ? bodyStoryUrls
            : existingDraft.story_image_urls_json || [];
        const finalTargets =
          bodyPublishTargets || existingDraft.publish_targets;

        const updated = await updatePostRecord(existingDraft.id, {
          headline: editedContent.headline_arte || existingDraft.headline,
          content_json: editedContent,
          image_urls_json: finalImageUrls,
          story_image_urls_json: finalStoryUrls,
          ...(finalTargets ? { publish_targets: finalTargets } : {}),
          ...(bodyLogs.length > 0 ? { logs_json: bodyLogs } : {}),
        });

        await appendAuditLog({
          company_id: targetCompanyId,
          user_id: session.userId,
          action: "DRAFT_UPDATED",
          details_json: {
            post_id: existingDraft.id,
            headline: editedContent.headline_arte,
          },
        });

        return NextResponse.json({ post: updated || existingDraft });
      }

      if (!body.editedContent || typeof body.editedContent !== "object") {
        return NextResponse.json(
          { error: "Conteúdo do rascunho não informado." },
          { status: 400 }
        );
      }

      const editedContent = body.editedContent as GeneratedContentPayload;
      const format: PostFormat =
        body.format === "CAROUSEL" ? "CAROUSEL" : "SINGLE";
      const aspectRatio: AspectRatio =
        body.aspectRatio === "4:5" || body.aspectRatio === "9:16"
          ? body.aspectRatio
          : "1:1";
      const slidesCount =
        typeof body.slidesCount === "number"
          ? body.slidesCount
          : Math.max(1, bodyImageUrls.length);

      const savedDraft = await recordGeneratedPost({
        company_id: targetCompanyId,
        topic_id:
          typeof body.topicId === "string" && body.topicId.trim()
            ? body.topicId.trim()
            : null,
        topic_title:
          typeof body.topicTitle === "string" ? body.topicTitle : undefined,
        ai_provider_used:
          typeof body.providerUsed === "string" ? body.providerUsed : "MANUAL_EDIT",
        format,
        aspect_ratio: aspectRatio,
        slides_count: slidesCount,
        headline: editedContent.headline_arte || "Rascunho Editado",
        content_json: editedContent,
        image_urls_json: bodyImageUrls,
        story_image_urls_json: bodyStoryUrls,
        ...(bodyPublishTargets ? { publish_targets: bodyPublishTargets } : {}),
        ig_post_id: null,
        fb_post_id: null,
        tiktok_post_id: null,
        status: "PENDING_APPROVAL",
        logs_json: bodyLogs,
      });

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "POST_DRAFT_CREATED",
        details_json: {
          post_id: savedDraft.id,
          headline: savedDraft.headline,
        },
      });

      return NextResponse.json({ post: savedDraft });
    }

    if (action === "toggle_post_repost_block") {
      if (isDemoVisitorSession(session.role, targetCompanyId)) {
        return NextResponse.json(
          { error: DEMO_MODE_READONLY_MESSAGE },
          { status: 403 }
        );
      }
      const postId = String(body.postId || "").trim();
      const exclude = Boolean(body.exclude);
      if (!postId) {
        return NextResponse.json(
          { error: "ID da publicação não informado." },
          { status: 400 }
        );
      }
      const posts = await listPostsHistory(targetCompanyId, 500);
      const targetPost = posts.find(
        (p) => p.id === postId && p.company_id === targetCompanyId
      );
      if (!targetPost) {
        return NextResponse.json(
          { error: "Publicação não encontrada." },
          { status: 404 }
        );
      }
      const canonicalKey = Array.isArray(targetPost.image_urls_json)
        ? targetPost.image_urls_json
            .map((u) => (typeof u === "string" ? u.trim() : ""))
            .filter(Boolean)
            .join("|")
        : "";
      const groupPosts = canonicalKey
        ? posts.filter((p) => {
            if (p.company_id !== targetCompanyId) return false;
            const k = Array.isArray(p.image_urls_json)
              ? p.image_urls_json
                  .map((u) => (typeof u === "string" ? u.trim() : ""))
                  .filter(Boolean)
                  .join("|")
              : "";
            return k === canonicalKey;
          })
        : [targetPost];

      await Promise.all(
        groupPosts.map((p) =>
          updatePostRecord(p.id, {
            content_json: {
              ...p.content_json,
              exclude_from_repost: exclude,
            },
          })
        )
      );

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: exclude ? "REPOST_POST_BLOCKED" : "REPOST_POST_ALLOWED",
        details_json: {
          post_id: targetPost.id,
          affected_count: groupPosts.length,
        },
      }).catch(() => {});

      const workspace = await getCompanyWorkspace(targetCompanyId);
      return NextResponse.json({ workspace });
    }

    if (action === "delete_draft_post" || action === "delete_post") {
      const postId = String(body.postId || "").trim();
      if (!postId) {
        return NextResponse.json(
          { error: "ID da publicação não informado." },
          { status: 400 }
        );
      }

      const deleteSocial = Boolean(body.deleteSocial);
      const deleteFacebook =
        typeof body.deleteFacebook === "boolean"
          ? body.deleteFacebook
          : deleteSocial;
      const deleteInstagram =
        typeof body.deleteInstagram === "boolean"
          ? body.deleteInstagram
          : deleteSocial;
      const deleteFacebookFeed =
        typeof body.deleteFacebookFeed === "boolean"
          ? body.deleteFacebookFeed
          : deleteFacebook;
      const deleteFacebookReels =
        typeof body.deleteFacebookReels === "boolean"
          ? body.deleteFacebookReels
          : deleteFacebook;
      const deleteFacebookStories = Boolean(body.deleteFacebookStories);
      const deleteInstagramFeed =
        typeof body.deleteInstagramFeed === "boolean"
          ? body.deleteInstagramFeed
          : deleteInstagram;
      const deleteInstagramReels =
        typeof body.deleteInstagramReels === "boolean"
          ? body.deleteInstagramReels
          : deleteInstagram;
      const deleteInstagramStories =
        typeof body.deleteInstagramStories === "boolean"
          ? body.deleteInstagramStories
          : deleteInstagram;
      const deleteR2 = Boolean(body.deleteR2);
      const deleteOwnUnusedMedia = Boolean(body.deleteOwnUnusedMedia);

      const post = await getPostRecordById(targetCompanyId, postId);
      if (!post) {
        await deletePostRecord(targetCompanyId, postId, session.userId);
        return NextResponse.json({ ok: true });
      }

      const channelIds = extractPublishedMetaChannelIds(post);
      const protectedExternalIds = new Set(
        [
          post.ig_post_id,
          post.fb_post_id,
          channelIds.ig_feed,
          channelIds.ig_reels,
          channelIds.fb_feed,
          channelIds.fb_reels,
        ]
          .map((id) => (typeof id === "string" ? id.trim() : ""))
          .filter(Boolean)
      );

      const [adCampaigns, adAds] = await Promise.all([
        listAdCampaignsByCompany(targetCompanyId),
        listAdCampaignAdsByCompany(targetCompanyId),
      ]);

      const postCandidateUrls = Array.from(
        new Set(
          [
            ...(post.image_urls_json || []),
            ...(post.story_image_urls_json || []),
            ...(post.content_json?.story_image_urls || []),
            post.content_json?.video_url,
            post.content_json?.enhanced_photo_url,
            post.content_json?.original_photo_url,
          ]
            .map((u) => (typeof u === "string" ? u.trim() : ""))
            .filter(Boolean)
        )
      );
      const postCandidateUrlSet = new Set(postCandidateUrls);

      // Bloqueio total se a publicação ou alguma de suas imagens estiver em veiculação ativa (Tráfego Pago)
      const activeAdCampaignIds = new Set(
        adCampaigns.filter((c) => c.status === "ACTIVE").map((c) => c.id)
      );
      for (const ad of adAds) {
        if (ad.status === "ACTIVE") activeAdCampaignIds.add(ad.campaign_id);
      }

      const blockingCampaignNames = new Set<string>();
      for (const camp of adCampaigns) {
        if (!activeAdCampaignIds.has(camp.id)) continue;
        const matchesPost =
          camp.post_id === post.id ||
          Boolean(
            camp.source_story_id &&
              protectedExternalIds.has(camp.source_story_id.trim())
          );
        if (matchesPost) {
          blockingCampaignNames.add(camp.name || "Campanha Ativa");
        }
      }
      for (const ad of adAds) {
        const adDelivering =
          ad.status === "ACTIVE" || activeAdCampaignIds.has(ad.campaign_id);
        if (!adDelivering) continue;
        const matchesAd =
          Boolean(
            ad.source_story_id &&
              protectedExternalIds.has(ad.source_story_id.trim())
          ) ||
          Boolean(ad.image_url && postCandidateUrlSet.has(ad.image_url.trim())) ||
          Boolean(
            ad.story_image_url &&
              postCandidateUrlSet.has(ad.story_image_url.trim())
          );
        if (matchesAd) {
          const parentCamp = adCampaigns.find((c) => c.id === ad.campaign_id);
          blockingCampaignNames.add(
            parentCamp?.name || ad.headline || "Anúncio em Veiculação"
          );
        }
      }

      if (blockingCampaignNames.size > 0) {
        const namesList = Array.from(blockingCampaignNames).join(", ");
        return NextResponse.json(
          {
            error: `Esta publicação (e suas imagens) está em veiculação ativa em campanha (${namesList}) e não pode ser excluída. Pause ou encerre a campanha antes de excluir.`,
          },
          { status: 409 }
        );
      }

      const warnings: string[] = [];
      let socialDeletedChannels: string[] = [];
      let r2DeletedCount = 0;
      let r2ProtectedActiveTopicCount = 0;
      let r2ProtectedDeliveringCount = 0;
      let removedTopicPhotosCount = 0;

      // 1. Exclusão nas redes sociais (Meta por canal: Feed, Reels, Stories; aviso TikTok)
      const wantsAnyMetaDelete =
        deleteSocial ||
        deleteFacebook ||
        deleteInstagram ||
        deleteFacebookFeed ||
        deleteFacebookReels ||
        deleteFacebookStories ||
        deleteInstagramFeed ||
        deleteInstagramReels ||
        deleteInstagramStories;
      if (wantsAnyMetaDelete) {
        const secrets = await getCompanySecrets(targetCompanyId);
        const socialRes = await deleteMetaPublishedPosts({
          metaAccessToken: secrets.meta_access_token,
          fbPageId: secrets.fb_page_id,
          fbFeedId: deleteFacebookFeed ? channelIds.fb_feed : null,
          fbReelId: deleteFacebookReels ? channelIds.fb_reels : null,
          fbStoryIds: deleteFacebookStories ? channelIds.fb_stories : [],
          igFeedId: deleteInstagramFeed ? channelIds.ig_feed : null,
          igReelId: deleteInstagramReels ? channelIds.ig_reels : null,
          igStoryIds: deleteInstagramStories ? channelIds.ig_stories : [],
        });
        socialDeletedChannels = socialRes.deletedChannels;
        warnings.push(...socialRes.warnings);

        if (
          deleteSocial &&
          post.tiktok_post_id?.trim() &&
          !/^(?:MANUAL_|FAKE_|LOCAL_|MOCK_)/i.test(post.tiktok_post_id.trim())
        ) {
          warnings.push(
            "TikTok: a API oficial pública não permite excluir publicações — apague manualmente no app/site do TikTok."
          );
        }
      }

      // 2. Exclusão de mídias no Cloudflare R2 (com proteção absoluta para assuntos ativos e veiculação)
      if (deleteR2 || deleteOwnUnusedMedia) {
        const [secrets, topics, topicPhotos, allPosts, brand] =
          await Promise.all([
            getCompanySecrets(targetCompanyId),
            listTopicsByCompany(targetCompanyId),
            listPhotosByCompany(targetCompanyId),
            listPostsHistory(targetCompanyId, 500),
            getBrandSettings(targetCompanyId),
          ]);

        if (postCandidateUrls.length > 0) {
          const brandLogoUrls = new Set(
            [brand.logo_url, brand.logo_dark_url]
              .map((u) => (typeof u === "string" ? u.trim() : ""))
              .filter(Boolean)
          );

          const otherPostUrls = new Set<string>();
          const otherPendingDraftUrls = new Set<string>();
          for (const other of allPosts) {
            if (other.id === post.id) continue;
            const otherMedia = [
              ...(other.image_urls_json || []),
              ...(other.story_image_urls_json || []),
              ...(other.content_json?.story_image_urls || []),
              other.content_json?.video_url,
              other.content_json?.enhanced_photo_url,
              other.content_json?.original_photo_url,
            ]
              .map((u) => (typeof u === "string" ? u.trim() : ""))
              .filter(Boolean);
            for (const u of otherMedia) {
              otherPostUrls.add(u);
              if (other.status === "PENDING_APPROVAL") {
                otherPendingDraftUrls.add(u);
              }
            }
          }

          const topicById = new Map(topics.map((t) => [t.id, t]));
          const photosByUrl = new Map<string, typeof topicPhotos>();
          for (const ph of topicPhotos) {
            const urlsOfPhoto = [ph.original_url, ph.enhanced_url]
              .map((u) => (typeof u === "string" ? u.trim() : ""))
              .filter(Boolean);
            for (const u of urlsOfPhoto) {
              const arr = photosByUrl.get(u) || [];
              arr.push(ph);
              photosByUrl.set(u, arr);
            }
          }

          const ownOriginalUrl =
            post.content_json?.original_photo_url?.trim() || "";
          const urlsToDelete: string[] = [];
          const photoIdsToRemove = new Set<string>();
          const protectedActiveTopicNames = new Set<string>();

          for (const url of postCandidateUrls) {
            if (brandLogoUrls.has(url)) {
              continue;
            }

            const linkedPhotos = photosByUrl.get(url) || [];
            const activeOwnerTopics = linkedPhotos
              .map((ph) => topicById.get(ph.topic_id))
              .filter(
                (ownerTopic): ownerTopic is NonNullable<typeof ownerTopic> =>
                  Boolean(ownerTopic && ownerTopic.is_active)
              );

            // REGRA CRÍTICA: se estiver vinculada a assunto ATIVO, NUNCA excluir (nem do assunto nem do R2)
            if (activeOwnerTopics.length > 0) {
              r2ProtectedActiveTopicCount += 1;
              for (const t of activeOwnerTopics) {
                protectedActiveTopicNames.add(t.title);
              }
              continue;
            }

            // Se estiver vinculada apenas a assunto(s) PAUSADO(s) / inativo(s), pode excluir do R2 e remover do assunto pausado
            if (linkedPhotos.length > 0) {
              if (otherPendingDraftUrls.has(url)) {
                r2ProtectedDeliveringCount += 1;
                continue;
              }
              urlsToDelete.push(url);
              for (const ph of linkedPhotos) {
                photoIdsToRemove.add(ph.id);
              }
              continue;
            }

            // Não vinculada a nenhum assunto
            const isOwnPhoto =
              url === ownOriginalUrl || url.includes("/originals/");
            if (isOwnPhoto && !deleteOwnUnusedMedia) {
              continue;
            }
            if (!isOwnPhoto && !deleteR2) {
              continue;
            }
            if (otherPostUrls.has(url) || otherPendingDraftUrls.has(url)) {
              continue;
            }
            urlsToDelete.push(url);
          }

          if (protectedActiveTopicNames.size > 0) {
            warnings.push(
              `A imagem vinculada ao(s) assunto(s) ativo(s) (${Array.from(
                protectedActiveTopicNames
              ).join(
                ", "
              )}) não foi excluída do R2 nem do Kit Visual para manter a vinculação ativa intacta.`
            );
          }

          if (urlsToDelete.length > 0) {
            try {
              const r2Res = await deleteR2AssetsByUrls({
                urls: urlsToDelete,
                r2Config: secrets.r2_config,
                companyId: targetCompanyId,
              });
              r2DeletedCount = r2Res.deletedUrls.length;
              if (r2Res.failed.length > 0) {
                warnings.push(
                  `${r2Res.failed.length} arquivo(s) não puderam ser removidos do Cloudflare R2.`
                );
              }

              const deletedSet = new Set(r2Res.deletedUrls);
              for (const phId of photoIdsToRemove) {
                const ph = topicPhotos.find((item) => item.id === phId);
                if (!ph) continue;
                if (deletedSet.has(ph.original_url?.trim() || "")) {
                  await deleteTopicPhoto(targetCompanyId, phId);
                  removedTopicPhotosCount += 1;
                }
              }
            } catch (err) {
              warnings.push(
                `Cloudflare R2: ${
                  err instanceof Error ? err.message : "falha ao excluir mídias"
                }`
              );
            }
          }
        }
      }

      await deletePostRecord(targetCompanyId, postId, session.userId);
      return NextResponse.json({
        ok: true,
        socialDeletedChannels,
        r2DeletedCount,
        r2ProtectedActiveTopicCount,
        r2ProtectedDeliveringCount,
        removedTopicPhotosCount,
        warnings,
      });
    }

    if (action === "admin_save_company") {
      if (session.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
      }
      const c = (body.company || {}) as Record<string, unknown>;
      const saved = await createOrUpdateCompanyByAdmin({
        id: typeof c.id === "string" ? c.id : undefined,
        name: String(c.name || "Nova Empresa"),
        plan_id: String(c.plan_id || "plan-pro"),
        status:
          (c.status as "ACTIVE" | "TRIAL" | "PAST_DUE" | "BLOCKED") ||
          "ACTIVE",
        expires_at:
          typeof c.expires_at === "string" && c.expires_at
            ? c.expires_at
            : new Date(Date.now() + 30 * 86400_000).toISOString(),
        owner_name: typeof c.owner_name === "string" ? c.owner_name : "",
        owner_whatsapp:
          typeof c.owner_whatsapp === "string" ? c.owner_whatsapp : "",
        admin_email: typeof c.admin_email === "string" ? c.admin_email : "",
        admin_password:
          typeof c.admin_password === "string" ? c.admin_password : "",
        reset_usage: Boolean(c.reset_usage),
        extra_storage_mb:
          c.extra_storage_mb !== undefined
            ? Math.max(0, Math.round(Number(c.extra_storage_mb) || 0))
            : undefined,
      });
      const adminSnapshot = await getSuperAdminSnapshot();
      return NextResponse.json({ company: saved, adminSnapshot });
    }

    if (action === "admin_save_plan") {
      if (session.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
      }
      const p = (body.plan || {}) as Record<string, unknown>;
      const rawName = String(p.name || "").trim();
      if (!rawName) {
        return NextResponse.json(
          { error: "Informe o nome do plano." },
          { status: 400 }
        );
      }
      const slug = rawName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const planId =
        typeof p.id === "string" && p.id.trim()
          ? p.id.trim()
          : `plan-${slug || Date.now()}`;
      const priceBrl = Math.max(0, Number(p.price_brl ?? 0) || 0);
      const maxPosts = Math.max(1, Math.round(Number(p.max_posts_month ?? 12) || 12));
      const maxTopics = Math.max(1, Math.round(Number(p.max_topics ?? 15) || 15));
      const maxStorageMb = Math.max(
        50,
        Math.round(Number(p.max_storage_mb ?? 500) || 500)
      );
      const extraStoragePricePerGbBrl = Math.max(
        0,
        Number(Number(p.extra_storage_price_per_gb_brl ?? 9.9).toFixed(2)) || 0
      );

      try {
        const plan = await updatePlanByAdmin({
          id: planId,
          name: rawName,
          price_brl: priceBrl,
          max_posts_month: maxPosts,
          max_topics: maxTopics,
          max_storage_mb: maxStorageMb,
          extra_storage_price_per_gb_brl: extraStoragePricePerGbBrl,
          allow_carousel: Boolean(p.allow_carousel),
          allow_ai_photo: Boolean(p.allow_ai_photo),
          allow_multi_ai: Boolean(p.allow_multi_ai),
          allow_campaigns: Boolean(p.allow_campaigns),
          allow_comment_dm:
            typeof p.allow_comment_dm === "boolean"
              ? p.allow_comment_dm
              : priceBrl >= 149.9,
        });
        const adminSnapshot = await getSuperAdminSnapshot();
        return NextResponse.json({ plan, adminSnapshot });
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error
                ? err.message
                : "Erro ao salvar alterações do plano.",
          },
          { status: 400 }
        );
      }
    }

    if (action === "admin_set_reels_engine") {
      if (session.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
      }
      const scope =
        typeof body.targetCompanyId === "string" && body.targetCompanyId.trim()
          ? body.targetCompanyId.trim()
          : "ALL";
      const sanitized = sanitizeAIServicePreferencesInput({
        reels_video: body.preference,
      });
      const reelsPref = sanitized?.reels_video;
      if (!reelsPref) {
        return NextResponse.json(
          { error: "Modelo de Reels inválido." },
          { status: 400 }
        );
      }

      const snapshotBefore = await getSuperAdminSnapshot();
      const targetIds =
        scope === "ALL"
          ? snapshotBefore.companies.map((c) => c.id)
          : snapshotBefore.companies
              .filter((c) => c.id === scope)
              .map((c) => c.id);

      if (targetIds.length === 0) {
        return NextResponse.json(
          { error: "Nenhuma empresa encontrada para atualizar." },
          { status: 404 }
        );
      }

      await Promise.all(
        targetIds.map((cid) =>
          saveCompanyIntegrations(
            cid,
            { ai_service_preferences: { reels_video: reelsPref } },
            session.userId
          )
        )
      );

      const adminSnapshot = await getSuperAdminSnapshot();
      return NextResponse.json({
        updatedCount: targetIds.length,
        reels_video: reelsPref,
        adminSnapshot,
      });
    }

    if (action === "submit_improvement_tip") {
      const message = String(body.message || "").trim();
      if (message.length < 5) {
        return NextResponse.json(
          { error: "Descreva sua sugestão com pelo menos 5 caracteres." },
          { status: 400 }
        );
      }
      if (message.length > 2000) {
        return NextResponse.json(
          { error: "A sugestão deve ter no máximo 2000 caracteres." },
          { status: 400 }
        );
      }
      const company = await getCompanyById(targetCompanyId);
      const tip = await createImprovementTip({
        company_id: targetCompanyId,
        company_name: company?.name || "Empresa Cliente",
        user_id: session.userId,
        user_name: session.name,
        user_email: session.email,
        message,
      });
      const workspace = await getCompanyWorkspace(targetCompanyId);
      const adminSnapshot =
        session.role === "SUPER_ADMIN" ? await getSuperAdminSnapshot() : null;
      return NextResponse.json({ tip, workspace, adminSnapshot });
    }

    if (action === "mark_tips_seen") {
      await markCompanyCompletedTipsSeen(targetCompanyId);
      const workspace = await getCompanyWorkspace(targetCompanyId);
      return NextResponse.json({ ok: true, workspace });
    }

    if (action === "admin_update_tip_status") {
      if (session.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: "Acesso negado." }, { status: 403 });
      }
      const tipId = String(body.tipId || "").trim();
      if (!tipId) {
        return NextResponse.json(
          { error: "ID da sugestão não informado." },
          { status: 400 }
        );
      }
      const status = body.status === "OPEN" ? "OPEN" : "COMPLETED";
      const adminReply =
        typeof body.adminReply === "string" ? body.adminReply : null;
      const tip = await updateImprovementTipStatus({
        tipId,
        status,
        adminReply,
        adminUserId: session.userId,
      });
      if (!tip) {
        return NextResponse.json(
          { error: "Sugestão não encontrada." },
          { status: 404 }
        );
      }
      const [adminSnapshot, workspace] = await Promise.all([
        getSuperAdminSnapshot(),
        getCompanyWorkspace(targetCompanyId),
      ]);
      return NextResponse.json({ tip, adminSnapshot, workspace });
    }

    return NextResponse.json({ error: "Ação desconhecida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro interno no servidor SaaS.",
      },
      { status: 500 }
    );
  }
}
