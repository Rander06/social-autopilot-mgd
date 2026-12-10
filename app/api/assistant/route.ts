import { GoogleGenAI } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import {
  defaultModelForTextProvider,
  normalizeLegacyTextPreference,
  toLegacyTextProvider,
} from "@/lib/ai-catalog";
import {
  AssistantMode,
  AssistantNavigationTarget,
  AssistantTopicDraft,
  buildAssistantSystemPrompt,
  ONBOARDING_DAILY_LIMIT,
} from "@/lib/assistant-knowledge";
import { getSessionFromRequest } from "@/lib/crypto";
import { buildDemoAssistantReply, isDemoCompany } from "@/lib/demo-mode";
import {
  appendAuditLog,
  countCompanyAuditActionsSince,
  getCompanyClientAiKeys,
  getCompanyWorkspace,
  listAdAccountsByCompany,
  listAdCampaignsByCompany,
} from "@/lib/store";
import { AIProvider } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VALID_TABS = new Set<AssistantNavigationTarget>([
  "dashboard",
  "topics",
  "studio",
  "brand",
  "integrations",
  "history",
  "campaigns",
  "support",
]);

function stripMarkdownJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

function parseAssistantOutput(rawText: string): {
  reply: string;
  suggestedTab: AssistantNavigationTarget | null;
  topicDraft: AssistantTopicDraft | null;
} {
  const cleaned = stripMarkdownJsonFences(rawText);
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : rawText.trim();
    const rawTab =
      typeof parsed.suggestedTab === "string"
        ? (parsed.suggestedTab.trim() as AssistantNavigationTarget)
        : null;
    const suggestedTab = rawTab && VALID_TABS.has(rawTab) ? rawTab : null;

    let topicDraft: AssistantTopicDraft | null = null;
    if (parsed.topicDraft && typeof parsed.topicDraft === "object") {
      const td = parsed.topicDraft as Record<string, unknown>;
      const title = typeof td.title === "string" ? td.title.trim() : "";
      const promptInstructions =
        typeof td.prompt_instructions === "string"
          ? td.prompt_instructions.trim()
          : "";
      const categoryName =
        typeof td.category_name === "string" && td.category_name.trim()
          ? td.category_name.trim()
          : "Geral";
      const offerPrice =
        typeof td.offer_price === "string" && td.offer_price.trim()
          ? td.offer_price.trim()
          : null;

      if (title && promptInstructions) {
        topicDraft = {
          category_name: categoryName,
          title,
          prompt_instructions: promptInstructions,
          offer_price: offerPrice,
        };
      }
    }

    return { reply, suggestedTab, topicDraft };
  } catch {
    return {
      reply: rawText.trim() || "Não consegui formatar a resposta agora. Tente novamente.",
      suggestedTab: null,
      topicDraft: null,
    };
  }
}

interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

interface EphemeralImageInput {
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  base64: string;
  dataUrl: string;
}

const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function parseEphemeralImage(raw: unknown): {
  image: EphemeralImageInput | null;
  error?: string;
} {
  if (!raw) return { image: null };
  if (typeof raw !== "object") {
    return { image: null, error: "Formato de imagem inválido." };
  }
  const dataUrl =
    typeof (raw as { dataUrl?: unknown }).dataUrl === "string"
      ? (raw as { dataUrl: string }).dataUrl.trim()
      : "";
  if (!dataUrl) return { image: null };

  const match = dataUrl.match(
    /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i
  );
  if (!match) {
    return {
      image: null,
      error: "Envie apenas imagem JPG, PNG, WebP ou GIF.",
    };
  }
  const mimeType = match[1].toLowerCase() as EphemeralImageInput["mimeType"];
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
    return {
      image: null,
      error: "Tipo de imagem não suportado.",
    };
  }
  const base64 = match[2];
  // Limite de ~4.5 MB base64 (~3.3 MB binário) para envio rápido e seguro
  if (base64.length > 4_800_000) {
    return {
      image: null,
      error: "Imagem muito grande. Reduza ou recorte o print (máx. 3 MB).",
    };
  }
  return { image: { mimeType, base64, dataUrl } };
}

function buildNormalizedConversationTurns(
  history: unknown,
  currentMessage: string
): ConversationTurn[] {
  const rawTurns: ConversationTurn[] = [];
  if (Array.isArray(history)) {
    for (const item of history.slice(-12)) {
      if (!item || typeof item !== "object") continue;
      const obj = item as { role?: unknown; content?: unknown };
      const role =
        obj.role === "user" || obj.role === "assistant" ? obj.role : null;
      const content =
        typeof obj.content === "string" ? obj.content.trim().slice(0, 6000) : "";
      if (!role || !content) continue;
      rawTurns.push({ role, content });
    }
  }
  rawTurns.push({ role: "user", content: currentMessage });

  // Remove saudação inicial solta do assistente para iniciar sempre com turno "user"
  while (rawTurns.length > 1 && rawTurns[0].role === "assistant") {
    rawTurns.shift();
  }

  // Garante alternância limpa (user -> assistant -> user...) exigida por Gemini e Anthropic
  const normalized: ConversationTurn[] = [];
  for (const turn of rawTurns) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === turn.role) {
      prev.content = `${prev.content}\n\n${turn.content}`;
    } else {
      normalized.push({ ...turn });
    }
  }
  return normalized;
}

async function runGeminiAssistant(params: {
  apiKey: string;
  preferredModel?: string | null;
  systemPrompt: string;
  turns: ConversationTurn[];
  currentImage?: EphemeralImageInput | null;
}): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const explicit = params.preferredModel?.trim();
  const normalizedExplicit = explicit
    ? normalizeLegacyTextPreference("GEMINI", explicit)?.model || explicit
    : null;
  const models = Array.from(
    new Set([
      ...(normalizedExplicit && normalizedExplicit.startsWith("gemini-")
        ? [normalizedExplicit]
        : []),
      defaultModelForTextProvider("GEMINI"),
      "gemini-3.5-flash-lite",
    ])
  );
  const geminiContents = params.turns.map((t, idx) => {
    const isLastUser = idx === params.turns.length - 1 && t.role === "user";
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: t.content }];
    if (isLastUser && params.currentImage) {
      parts.push({
        inlineData: {
          mimeType: params.currentImage.mimeType,
          data: params.currentImage.base64,
        },
      });
    }
    return {
      role: t.role === "assistant" ? ("model" as const) : ("user" as const),
      parts,
    };
  });
  let lastErr: Error | null = null;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: geminiContents,
        config: {
          systemInstruction: params.systemPrompt,
          responseMimeType: "application/json",
          temperature: 0.45,
          thinkingConfig: { thinkingBudget: 0 },
        },
      });
      const text = response.text?.trim();
      if (text) {
        return { text, modelUsed: model };
      }
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (/API_KEY_INVALID|API key not valid|401|403/i.test(lastErr.message)) {
        throw lastErr;
      }
    }
  }

  throw lastErr || new Error("Falha ao consultar Gemini.");
}

async function runOpenAIAssistant(params: {
  apiKey: string;
  preferredModel?: string | null;
  systemPrompt: string;
  turns: ConversationTurn[];
  currentImage?: EphemeralImageInput | null;
}): Promise<{ text: string; modelUsed: string }> {
  const explicit = params.preferredModel?.trim();
  const normalizedExplicit = explicit
    ? normalizeLegacyTextPreference("OPENAI", explicit)?.model || explicit
    : null;
  const model =
    normalizedExplicit && normalizedExplicit.startsWith("gpt-")
      ? normalizedExplicit
      : defaultModelForTextProvider("OPENAI");
  const openAiMessages = params.turns.map((t, idx) => {
    const isLastUser = idx === params.turns.length - 1 && t.role === "user";
    if (isLastUser && params.currentImage) {
      return {
        role: t.role,
        content: [
          { type: "text", text: t.content },
          {
            type: "image_url",
            image_url: { url: params.currentImage.dataUrl, detail: "auto" },
          },
        ],
      };
    }
    return { role: t.role, content: t.content };
  });
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.45,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: params.systemPrompt },
        ...openAiMessages,
      ],
    }),
    signal: AbortSignal.timeout(25_000),
  });

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `OpenAI HTTP ${res.status}`);
  }
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Resposta vazia da OpenAI.");
  return { text, modelUsed: model };
}

async function runClaudeAssistant(params: {
  apiKey: string;
  preferredModel?: string | null;
  systemPrompt: string;
  turns: ConversationTurn[];
  currentImage?: EphemeralImageInput | null;
}): Promise<{ text: string; modelUsed: string }> {
  const explicit = params.preferredModel?.trim();
  const normalizedExplicit = explicit
    ? normalizeLegacyTextPreference("CLAUDE", explicit)?.model || explicit
    : null;
  const model =
    normalizedExplicit && normalizedExplicit.startsWith("claude-")
      ? normalizedExplicit
      : defaultModelForTextProvider("CLAUDE");
  const claudeMessages = params.turns.map((t, idx) => {
    const isLastUser = idx === params.turns.length - 1 && t.role === "user";
    if (isLastUser && params.currentImage) {
      return {
        role: t.role,
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: params.currentImage.mimeType,
              data: params.currentImage.base64,
            },
          },
          { type: "text", text: t.content },
        ],
      };
    }
    return { role: t.role, content: t.content };
  });
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0.45,
      system: params.systemPrompt,
      messages: claudeMessages,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Anthropic HTTP ${res.status}`);
  }
  const text = data.content?.find((b) => b.type === "text")?.text?.trim();
  if (!text) throw new Error("Resposta vazia da Anthropic Claude.");
  return { text, modelUsed: model };
}

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  let body: {
    companyId?: string;
    message?: string;
    history?: Array<{ role?: string; content?: string }>;
    image?: { dataUrl?: string } | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const targetCompanyId =
    session.role === "SUPER_ADMIN" && body.companyId?.trim()
      ? body.companyId.trim()
      : session.companyId;

  if (!targetCompanyId) {
    return NextResponse.json(
      { error: "Empresa ativa não identificada." },
      { status: 400 }
    );
  }

  const { image: currentImage, error: imageErr } = parseEphemeralImage(
    body.image
  );
  if (imageErr) {
    return NextResponse.json({ error: imageErr }, { status: 400 });
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  const message =
    rawMessage ||
    (currentImage
      ? "Analise este print/imagem e me ajude a resolver o que aparece na tela."
      : "");
  if (!message) {
    return NextResponse.json(
      { error: "Digite sua dúvida, anexe um print ou informe o que deseja configurar." },
      { status: 400 }
    );
  }
  if (message.length > 12000) {
    return NextResponse.json(
      { error: "Mensagem muito longa. Resuma sua pergunta ou prompt em até 12.000 caracteres." },
      { status: 400 }
    );
  }

  const [workspace, clientKeys, adAccounts, recentCampaigns] = await Promise.all([
    getCompanyWorkspace(targetCompanyId),
    getCompanyClientAiKeys(targetCompanyId),
    listAdAccountsByCompany(targetCompanyId),
    listAdCampaignsByCompany(targetCompanyId, 8).catch(() => []),
  ]);

  if (!workspace) {
    return NextResponse.json(
      { error: "Empresa não encontrada." },
      { status: 404 }
    );
  }

  const hasClientGeminiKey = Boolean(clientKeys.gemini_api_key);
  const hasClientOpenAiKey = Boolean(clientKeys.openai_api_key);
  const hasClientClaudeKey = Boolean(clientKeys.anthropic_api_key);
  const hasAnyClientKey =
    hasClientGeminiKey || hasClientOpenAiKey || hasClientClaudeKey;

  if (isDemoCompany(targetCompanyId) && !hasAnyClientKey) {
    const demoReply = buildDemoAssistantReply(message);
    return NextResponse.json({
      mode: "CLIENT_OWN_KEY",
      providerLabel: "Modo Demonstração (Sem Custo)",
      reply: demoReply.reply,
      suggestedTab: demoReply.suggestedTab,
      topicDraft: null,
    });
  }

  const mode: AssistantMode = hasAnyClientKey
    ? "CLIENT_OWN_KEY"
    : "ONBOARDING_PILOTFLOW";

  const autoPauseAccountsSummary = adAccounts.map(
    (acc) =>
      `${acc.account_name} (${acc.ad_account_id}): Piloto Automático ${acc.auto_pause_enabled ? "ATIVO" : "DESATIVADO"}, CPA máx ${acc.currency} ${acc.cpa_maximo}, ROAS mín ${acc.roas_minimo}x, amostra mín ${acc.amostra_minima_cliques} cliques`
  );

  const recentCampaignsSummary = recentCampaigns.slice(0, 6).map((cmp) => {
    const verdict = cmp.last_verdict ? ` | Veredito: ${cmp.last_verdict}` : "";
    const reason = cmp.last_verdict_reason
      ? ` | Análise: ${cmp.last_verdict_reason.slice(0, 140)}`
      : "";
    return `${cmp.name} | Status: ${cmp.status} | Orçamento: ${cmp.currency} ${(cmp.daily_budget_cents / 100).toFixed(2)}/dia${verdict}${reason}`;
  });

  const recentCampaignAuditEvents = (workspace.audits || [])
    .filter((a) =>
      /^(AD_|CAMPAIGN_|ADSET_|CREATIVE_)/i.test(a.action) ||
      /PAUSED|REJECT|DISAPPROVED/i.test(a.action)
    )
    .slice(0, 10)
    .map((a) => {
      const when = new Date(a.created_at).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
      });
      const details = a.details_json || {};
      const reason =
        typeof details.reason === "string" && details.reason.trim()
          ? ` | Motivo: ${details.reason.slice(0, 120)}`
          : "";
      const cmpRef =
        typeof details.ad_campaign_id === "string"
          ? ` | CampanhaID: ${details.ad_campaign_id}`
          : typeof details.campaign_id === "string"
            ? ` | CampanhaID: ${details.campaign_id}`
            : "";
      const adRef =
        typeof details.ad_campaign_ad_id === "string"
          ? ` | AnúncioID: ${details.ad_campaign_ad_id}`
          : "";
      return `[${when}] ${a.action}${cmpRef}${adRef}${reason}`;
    });

  const snapshot = {
    companyName: workspace.company.name,
    userRole: session.role,
    hasClientGeminiKey,
    hasClientOpenAiKey,
    hasClientClaudeKey,
    hasMetaToken: Boolean(workspace.integrations.has_meta_token),
    hasIgUserId: Boolean(workspace.integrations.ig_user_id?.trim()),
    hasFbPageId: Boolean(workspace.integrations.fb_page_id?.trim()),
    hasR2Config: Boolean(
      workspace.integrations.r2_account_id?.trim() &&
        workspace.integrations.has_r2_access_key &&
        workspace.integrations.has_r2_secret_key &&
        workspace.integrations.r2_bucket_name?.trim() &&
        workspace.integrations.r2_public_url?.trim()
    ),
    hasTikTokConnected: Boolean(workspace.integrations.has_tiktok_token),
    topicsCount: workspace.topics.length,
    categories: (workspace.topic_categories || []).map((c) => c.name),
    adAccountsCount: adAccounts.length,
    allowCampaigns: workspace.plan?.allow_campaigns !== false,
    autoPauseAccountsSummary,
    recentCampaignsSummary,
    recentCampaignAuditEvents,
  };

  const systemPrompt = buildAssistantSystemPrompt({ mode, snapshot });
  const turns = buildNormalizedConversationTurns(body.history, message);

  // MODO ONBOARDING (usa chave da plataforma com trava de 30 mensagens/dia por empresa)
  if (mode === "ONBOARDING_PILOTFLOW") {
    const platformGeminiKey =
      process.env.PILOTFLOW_ONBOARDING_GEMINI_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim() ||
      "";
    if (!platformGeminiKey) {
      return NextResponse.json(
        {
          error:
            "Chave de onboarding do servidor não configurada. Cadastre sua própria chave Gemini/OpenAI/Claude ao lado para ativar o sistema.",
        },
        { status: 503 }
      );
    }

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const usedToday = await countCompanyAuditActionsSince(
      targetCompanyId,
      "ASSISTANT_ONBOARDING_MSG",
      todayStart.toISOString()
    );
    if (usedToday >= ONBOARDING_DAILY_LIMIT) {
      return NextResponse.json(
        {
          error: `Limite diário do Modo Onboarding (${ONBOARDING_DAILY_LIMIT} perguntas/dia) atingido para esta empresa. Cole sua própria chave gratuita do Google Gemini no painel ao lado para liberar sua Ajuda IA ilimitada.`,
          mode,
          remainingOnboardingToday: 0,
        },
        { status: 429 }
      );
    }

    try {
      const result = await runGeminiAssistant({
        apiKey: platformGeminiKey,
        systemPrompt,
        turns,
        currentImage,
      });

      await appendAuditLog({
        company_id: targetCompanyId,
        user_id: session.userId,
        action: "ASSISTANT_ONBOARDING_MSG",
        details_json: { model: result.modelUsed },
      });

      const parsed = parseAssistantOutput(result.text);
      return NextResponse.json({
        mode,
        providerLabel: `Modo Onboarding PilotFlow (${result.modelUsed})`,
        remainingOnboardingToday: Math.max(
          0,
          ONBOARDING_DAILY_LIMIT - (usedToday + 1)
        ),
        ...parsed,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Não foi possível responder no Modo Onboarding agora.",
        },
        { status: 502 }
      );
    }
  }

  // MODO CLIENTE (100% na chave da própria empresa, respeitando o Serviço 7 configurado em Integrações)
  const servicePref = workspace.integrations.ai_service_preferences?.assistant_chat;
  const candidates: Array<{
    provider: AIProvider;
    apiKey: string;
    model?: string | null;
  }> = [];
  const pushIfPresent = (provider: AIProvider, model?: string | null) => {
    const key =
      provider === "GEMINI"
        ? clientKeys.gemini_api_key
        : provider === "OPENAI"
          ? clientKeys.openai_api_key
          : clientKeys.anthropic_api_key;
    if (key && !candidates.some((c) => c.provider === provider)) {
      candidates.push({ provider, apiKey: key, model: model || null });
    }
  };

  if (servicePref?.provider) {
    pushIfPresent(
      toLegacyTextProvider(servicePref.provider),
      servicePref.model
    );
  }
  pushIfPresent(clientKeys.preferred_text_ai);
  pushIfPresent("GEMINI");
  pushIfPresent("OPENAI");
  pushIfPresent("CLAUDE");

  let lastClientError = "Nenhuma chave própria ativa funcionou.";
  for (const candidate of candidates) {
    try {
      const res =
        candidate.provider === "GEMINI"
          ? await runGeminiAssistant({
              apiKey: candidate.apiKey,
              preferredModel: candidate.model,
              systemPrompt,
              turns,
              currentImage,
            })
          : candidate.provider === "OPENAI"
            ? await runOpenAIAssistant({
                apiKey: candidate.apiKey,
                preferredModel: candidate.model,
                systemPrompt,
                turns,
                currentImage,
              })
            : await runClaudeAssistant({
                apiKey: candidate.apiKey,
                preferredModel: candidate.model,
                systemPrompt,
                turns,
                currentImage,
              });

      const parsed = parseAssistantOutput(res.text);
      return NextResponse.json({
        mode,
        providerLabel: `Sua Chave · ${candidate.provider} (${res.modelUsed})`,
        remainingOnboardingToday: null,
        ...parsed,
      });
    } catch (err) {
      lastClientError =
        err instanceof Error ? err.message : "Erro na chave de IA da empresa.";
    }
  }

  return NextResponse.json(
    {
      error: `A chave de IA desta empresa retornou erro (${lastClientError}). Confira créditos ou atualize sua chave em Configurações -> Integrações.`,
      mode,
      keyFailed: true,
    },
    { status: 400 }
  );
}
