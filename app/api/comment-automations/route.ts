import { NextRequest, NextResponse } from "next/server";
import { parseKeywordsInput, isValidHttpUrl } from "@/lib/comment-automation-rules";
import { getSessionFromRequest, SessionPayload } from "@/lib/crypto";
import { DEMO_MODE_READONLY_MESSAGE, isDemoVisitorSession } from "@/lib/demo-mode";
import { subscribePageToMetaWebhook } from "@/lib/meta-comment-automation";
import {
  deleteCommentAutomation,
  getCompanySecrets,
  isCompanyCommentDmAllowed,
  listCommentAutomationLogsByCompany,
  listCommentAutomationsByCompany,
  listTopicsByCompany,
  updateCompanyCommentWebhookSettings,
  upsertCommentAutomation,
} from "@/lib/store";

function resolveCompanyScope(
  session: SessionPayload,
  requestedCompanyId?: string | null
): string | null {
  if (session.role === "SUPER_ADMIN") {
    return requestedCompanyId?.trim() || session.companyId || null;
  }
  return session.companyId;
}

function buildPublicWebhookUrl(request: NextRequest): string {
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "social.pilotflow.com.br";
  const proto =
    request.headers.get("x-forwarded-proto") ||
    (host.includes("localhost") ? "http" : "https");
  return `${proto}://${host}/api/meta/webhook`;
}

export async function GET(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const companyId = resolveCompanyScope(
    session,
    request.nextUrl.searchParams.get("companyId")
  );
  if (!companyId) {
    return NextResponse.json(
      { error: "Empresa não identificada." },
      { status: 400 }
    );
  }

  if (session.role !== "SUPER_ADMIN") {
    const access = await isCompanyCommentDmAllowed(companyId);
    if (!access.allowed) {
      return NextResponse.json(
        {
          error: `A automação de Direct & Messenger por comentários está bloqueada no plano ${access.planName}. Faça upgrade para um plano com este recurso.`,
        },
        { status: 403 }
      );
    }
  }

  if (request.nextUrl.searchParams.get("summary") === "1") {
    const logsRes = await listCommentAutomationLogsByCompany(companyId, 50);
    return NextResponse.json({
      logs: logsRes.logs.map((l) => ({
        id: l.id,
        created_at: l.created_at,
      })),
    });
  }

  const [secrets, rulesRes, logsRes] = await Promise.all([
    getCompanySecrets(companyId),
    listCommentAutomationsByCompany(companyId),
    listCommentAutomationLogsByCompany(companyId, 120),
  ]);

  return NextResponse.json({
    enabled: Boolean(secrets.meta_webhook_enabled),
    hasAppSecret: Boolean(secrets.meta_app_secret),
    hasMetaToken: Boolean(secrets.meta_access_token),
    igUserId: secrets.ig_user_id || "",
    fbPageId: secrets.fb_page_id || "",
    webhookUrl: buildPublicWebhookUrl(request),
    verifyTokenConfigured: Boolean(
      process.env.META_WEBHOOK_VERIFY_TOKEN?.trim()
    ),
    rules: rulesRes.rules,
    logs: logsRes.logs,
    schemaPending: rulesRes.schemaPending || logsRes.schemaPending,
  });
}

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const companyId = resolveCompanyScope(
    session,
    typeof body.companyId === "string" ? body.companyId : null
  );
  if (!companyId) {
    return NextResponse.json(
      { error: "Empresa não identificada." },
      { status: 400 }
    );
  }

  if (session.role !== "SUPER_ADMIN") {
    const access = await isCompanyCommentDmAllowed(companyId);
    if (!access.allowed) {
      return NextResponse.json(
        {
          error: `Recurso disponível apenas para planos com Direct & Messenger liberado (plano atual: ${access.planName}).`,
        },
        { status: 403 }
      );
    }
  }

  if (isDemoVisitorSession(session.role, companyId)) {
    return NextResponse.json(
      { error: DEMO_MODE_READONLY_MESSAGE },
      { status: 403 }
    );
  }

  const action = String(body.action || "").trim();

  try {
    if (action === "toggle_enabled") {
      const enabled =
        typeof body.enabled === "boolean" ? body.enabled : undefined;
      const appSecret =
        body.appSecret === undefined
          ? undefined
          : typeof body.appSecret === "string"
            ? body.appSecret.trim() || null
            : null;
      const updated = await updateCompanyCommentWebhookSettings(
        companyId,
        {
          ...(enabled !== undefined ? { meta_webhook_enabled: enabled } : {}),
          ...(appSecret !== undefined ? { meta_app_secret: appSecret } : {}),
        },
        session.userId
      );
      return NextResponse.json({
        enabled: Boolean(updated.meta_webhook_enabled),
        hasAppSecret: Boolean(updated.has_meta_app_secret),
      });
    }

    if (action === "save_rule") {
      const topicId =
        typeof body.topicId === "string" && body.topicId.trim()
          ? body.topicId.trim()
          : null;
      if (topicId) {
        const companyTopics = await listTopicsByCompany(companyId);
        if (!companyTopics.some((t) => t.id === topicId)) {
          return NextResponse.json(
            { error: "Assunto selecionado não pertence a esta empresa." },
            { status: 400 }
          );
        }
      }

      const matchMode = body.matchMode === "ANY" ? "ANY" : "KEYWORDS";
      const keywords = parseKeywordsInput(
        Array.isArray(body.keywords)
          ? (body.keywords as string[])
          : String(body.keywordsText || "")
      );
      if (matchMode === "KEYWORDS" && keywords.length === 0) {
        return NextResponse.json(
          { error: "Informe pelo menos 1 palavra-chave (ou selecione Qualquer comentário)." },
          { status: 400 }
        );
      }

      const dmMessage = String(body.dmMessage || "").trim();
      if (!dmMessage) {
        return NextResponse.json(
          { error: "Informe a mensagem privada para enviar no Direct/Messenger." },
          { status: 400 }
        );
      }

      const ctaUrl =
        typeof body.ctaUrl === "string" ? body.ctaUrl.trim() || null : null;
      if (ctaUrl && !isValidHttpUrl(ctaUrl)) {
        return NextResponse.json(
          { error: "O link clicável deve começar com https:// ou http://." },
          { status: 400 }
        );
      }

      const applyInstagram = body.applyInstagram !== false;
      const applyFacebook = body.applyFacebook !== false;
      if (!applyInstagram && !applyFacebook) {
        return NextResponse.json(
          { error: "Selecione pelo menos um canal (Instagram ou Facebook)." },
          { status: 400 }
        );
      }

      const saved = await upsertCommentAutomation(
        {
          ...(typeof body.id === "string" && body.id.trim()
            ? { id: body.id.trim() }
            : {}),
          company_id: companyId,
          topic_id: topicId,
          is_active: body.isActive !== false,
          apply_instagram: applyInstagram,
          apply_facebook: applyFacebook,
          match_mode: matchMode,
          keywords_json: matchMode === "ANY" ? [] : keywords,
          dm_message: dmMessage,
          cta_url: ctaUrl,
          cta_button_label:
            String(body.ctaButtonLabel || "").trim() || "Acessar link",
          reply_public_enabled: body.replyPublicEnabled !== false,
          public_reply_ig:
            String(body.publicReplyIg || "").trim() ||
            "Te enviei o link no Direct!",
          public_reply_fb:
            String(body.publicReplyFb || "").trim() ||
            "Te enviei o link no Messenger!",
        },
        session.userId
      );
      return NextResponse.json({ rule: saved });
    }

    if (action === "delete_rule") {
      const id = String(body.id || "").trim();
      if (!id) {
        return NextResponse.json(
          { error: "ID da regra não informado." },
          { status: 400 }
        );
      }
      await deleteCommentAutomation(id, companyId, session.userId);
      return NextResponse.json({ deleted: true });
    }

    if (action === "subscribe_page") {
      const secrets = await getCompanySecrets(companyId);
      if (!secrets.meta_access_token || !secrets.fb_page_id) {
        return NextResponse.json(
          {
            error:
              "Conecte META_ACCESS_TOKEN e FB_PAGE_ID em Configurações → Integrações antes de inscrever a Página.",
          },
          { status: 400 }
        );
      }
      const sub = await subscribePageToMetaWebhook({
        metaAccessToken: secrets.meta_access_token,
        fbPageId: secrets.fb_page_id,
      });
      if (!sub.success) {
        return NextResponse.json({ error: sub.detail }, { status: 400 });
      }
      return NextResponse.json({ subscribed: true, detail: sub.detail });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao processar automação de comentários.",
      },
      { status: 500 }
    );
  }
}
