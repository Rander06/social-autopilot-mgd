import { GoogleGenAI, Type } from "@google/genai";
import {
  normalizeLegacyTextPreference,
  resolveCompanyAIServicePreferences,
  toLegacyTextProvider,
} from "./ai-catalog";
import {
  getMinimumDailyBudgetCents,
  isBrokenFacebookPermalink,
  MetaAdsApiError,
  MetaAdsService,
  MetaCreativeItemInput,
  MetaTargetingInput,
  normalizeAdAccountId,
  normalizeFbObjectStoryId,
} from "./meta-ads";
import {
  getDemoAccountBilling,
  getDemoShowcaseAdsState,
  isDemoCompany,
} from "./demo-mode";
import { formatMetaRejectionReasonPtBr } from "./ads-report-helpers";
import {
  canEditMetaAdSetStartTime,
  isStartTimeDifferent,
} from "./ads-schedule-rules";
import {
  appendAuditLog,
  createAdCampaignAdRecord,
  createAdCampaignRecord,
  deleteAdAccountConfig,
  deleteAdCampaignAdRecord,
  deleteAdCampaignRecord,
  getAdCampaignAdById,
  getAdCampaignById,
  getCompanyById,
  getCompanySecrets,
  getDefaultAdAccount,
  listActiveAdCampaignsForMonitoring,
  listAdAccountsByCompany,
  listAdCampaignAdsByCompany,
  listAdCampaignsByCompany,
  listPostsHistory,
  setDefaultAdAccount,
  updateAdCampaignAdRecord,
  updateAdCampaignRecord,
  updatePostRecord,
  upsertAdAccountConfig,
} from "./store";
import {
  AdAccountBillingInfo,
  AdAccountConfig,
  AdCampaignAdRecord,
  AdCampaignConversionType,
  AdCampaignRecord,
  AdCampaignStatus,
  AdChannel,
  AdDecisionVerdict,
  AdGeoLocationSelection,
  AdInsightsDailyPoint,
  AdInsightsSnapshot,
  AdInsightsWindow,
  AdInsightsWindowMetrics,
  AdsAIProviderPreference,
  AdsAdvisorReport,
  AdsMetricsAIDiagnosis,
  AdSetVerdictSummary,
  CreativePostInput,
  MetaAdObjective,
  ParsedCampaignPlan,
  PostChannelOrganicMetrics,
  PostOrganicMetrics,
} from "./types";
import { buildPostFullPrimaryText } from "./ads-report-helpers";

const ALLOWED_OBJECTIVES: MetaAdObjective[] = [
  "OUTCOME_TRAFFIC",
  "OUTCOME_LEADS",
  "OUTCOME_SALES",
  "OUTCOME_ENGAGEMENT",
];

const ALLOWED_GOALS = new Set([
  "LINK_CLICKS",
  "LANDING_PAGE_VIEWS",
  "LEAD_GENERATION",
  "CONVERSATIONS",
  "OFFSITE_CONVERSIONS",
  "POST_ENGAGEMENT",
  "IMPRESSIONS",
  "REACH",
]);

function normalizeObjective(raw?: string | null): MetaAdObjective {
  const upper = String(raw || "").trim().toUpperCase();
  if (ALLOWED_OBJECTIVES.includes(upper as MetaAdObjective)) {
    return upper as MetaAdObjective;
  }
  return "OUTCOME_TRAFFIC";
}

function resolveWelcomeAutofillForAd(
  template: string | null | undefined,
  adHeadline?: string | null
): string | null {
  const cleanTemplate = (template || "").trim();
  const fallback = "Olá! Vi seu anúncio e gostaria de mais informações.";
  if (!cleanTemplate) return fallback;

  if (/\{\{anuncio\}\}|\{anuncio\}/i.test(cleanTemplate)) {
    const cleanTitle = (adHeadline || "").trim().slice(0, 55);
    if (!cleanTitle) return fallback;
    return cleanTemplate.replace(/\{\{anuncio\}\}|\{anuncio\}/gi, cleanTitle);
  }

  return cleanTemplate;
}

function defaultGoalForObjective(
  objective: MetaAdObjective,
  destinationType?: string | null
): string {
  if (
    destinationType === "WHATSAPP" ||
    destinationType === "MESSENGER" ||
    destinationType === "INSTAGRAM_DIRECT"
  ) {
    return "CONVERSATIONS";
  }
  if (objective === "OUTCOME_LEADS") return "LEAD_GENERATION";
  if (objective === "OUTCOME_SALES") return "OFFSITE_CONVERSIONS";
  if (objective === "OUTCOME_ENGAGEMENT") return "POST_ENGAGEMENT";
  return "LINK_CLICKS";
}

function resolvePreferredAIOrder(
  preferred?: AdsAIProviderPreference | null
): Array<"GEMINI" | "OPENAI" | "CLAUDE"> {
  const base: Array<"GEMINI" | "OPENAI" | "CLAUDE"> = [
    "GEMINI",
    "OPENAI",
    "CLAUDE",
  ];
  if (
    preferred === "GEMINI" ||
    preferred === "OPENAI" ||
    preferred === "CLAUDE"
  ) {
    return [preferred, ...base.filter((p) => p !== preferred)];
  }
  return base;
}

function extractJsonObjectString(text: string): string {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

const AI_PROVIDER_DISPLAY_NAMES: Record<"GEMINI" | "OPENAI" | "CLAUDE", string> = {
  GEMINI: "Google Gemini",
  OPENAI: "OpenAI (GPT)",
  CLAUDE: "Anthropic Claude",
};

function formatAIProviderFailureReason(rawError?: string | null): string {
  const msg = (rawError || "").trim();
  if (!msg) return "falha na resposta da API";
  if (/missing_key/i.test(msg)) {
    return "chave não cadastrada em Integrações";
  }
  if (
    /credit balance is too low|insufficient_quota|exceeded your current quota|billing/i.test(
      msg
    )
  ) {
    return "falta de saldo/crédito na conta";
  }
  if (/not scoped to a workspace|anthropic-workspace-id/i.test(msg)) {
    return "chave Anthropic sem Workspace vinculado";
  }
  if (
    /invalid x-api-key|invalid_api_key|incorrect api key|api_key_invalid|HTTP 401|HTTP 403/i.test(
      msg
    )
  ) {
    return "chave de API inválida ou sem permissão";
  }
  if (/timeout|aborted|timed out/i.test(msg)) {
    return "tempo limite excedido";
  }
  return msg.length > 110 ? `${msg.slice(0, 110)}…` : msg;
}

async function runStructuredJsonWithCompanyAI<T>(params: {
  geminiKey?: string | null;
  openaiKey?: string | null;
  anthropicKey?: string | null;
  preferredProvider?: AdsAIProviderPreference | null;
  preferredModel?: string | null;
  systemPrompt: string;
  userPrompt: string;
  geminiSchema: Record<string, unknown>;
  openaiSchema: { name: string; schema: Record<string, unknown> };
}): Promise<{
  data: T | null;
  provider: string | null;
  fallbackNotice: string | null;
}> {
  const order = resolvePreferredAIOrder(params.preferredProvider);
  const preferred =
    params.preferredProvider && params.preferredProvider !== "AUTO"
      ? params.preferredProvider
      : null;
  const providerErrors: Partial<Record<"GEMINI" | "OPENAI" | "CLAUDE", string>> =
    {};

  const buildFallbackNotice = (
    succeededProvider: "GEMINI" | "OPENAI" | "CLAUDE" | null,
    label: string | null
  ) => {
    if (preferred && succeededProvider !== preferred) {
      const reason = formatAIProviderFailureReason(providerErrors[preferred]);
      if (label) {
        return `${AI_PROVIDER_DISPLAY_NAMES[preferred]} falhou por ${reason}.`;
      }
      return `${AI_PROVIDER_DISPLAY_NAMES[preferred]} falhou por ${reason}; exibindo resumo automático sem IA.`;
    }
    if (!succeededProvider) {
      const firstErr = order
        .map((p) =>
          providerErrors[p] && providerErrors[p] !== "missing_key"
            ? `${AI_PROVIDER_DISPLAY_NAMES[p]} falhou por ${formatAIProviderFailureReason(providerErrors[p])}`
            : null
        )
        .find(Boolean);
      return firstErr
        ? `${firstErr}; exibindo resumo automático sem IA.`
        : null;
    }
    return null;
  };

  for (const provider of order) {
    if (provider === "GEMINI") {
      if (!params.geminiKey?.trim()) {
        providerErrors.GEMINI = "missing_key";
        continue;
      }
      const ai = new GoogleGenAI({ apiKey: params.geminiKey.trim() });
      const migratedGemini = params.preferredModel
        ? normalizeLegacyTextPreference("GEMINI", params.preferredModel)
        : null;
      const explicitGemini =
        migratedGemini?.model && migratedGemini.model.startsWith("gemini-")
          ? migratedGemini.model.trim()
          : null;
      const geminiModels = Array.from(
        new Set([
          ...(explicitGemini ? [explicitGemini] : []),
          "gemini-3.8-flash",
          "gemini-3.5-flash-lite",
        ])
      );
      for (const model of geminiModels) {
        let includeThinkingZero = !/lite/i.test(model);
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const response = await Promise.race([
              ai.models.generateContent({
                model,
                contents: `${params.systemPrompt}\n\n${params.userPrompt}`,
                config: {
                  responseMimeType: "application/json",
                  responseSchema: params.geminiSchema as never,
                  ...(includeThinkingZero
                    ? { thinkingConfig: { thinkingBudget: 0 } }
                    : {}),
                  temperature: 0.2,
                },
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error("Timeout Gemini Ads")), 20_000)
              ),
            ]);
            if (response.text) {
              const label = `GEMINI (${model})`;
              return {
                data: JSON.parse(response.text) as T,
                provider: label,
                fallbackNotice: buildFallbackNotice("GEMINI", label),
              };
            }
            providerErrors.GEMINI = "resposta vazia do Gemini";
            break;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (includeThinkingZero && /INVALID_ARGUMENT|thinking/i.test(msg)) {
              includeThinkingZero = false;
              continue;
            }
            providerErrors.GEMINI = msg;
            break;
          }
        }
      }
    }

    if (provider === "OPENAI") {
      if (!params.openaiKey?.trim()) {
        providerErrors.OPENAI = "missing_key";
        continue;
      }
      const migratedOpenAi = params.preferredModel
        ? normalizeLegacyTextPreference("OPENAI", params.preferredModel)
        : null;
      const explicitOpenAi =
        migratedOpenAi?.model && /^(?:gpt-|o[1-9])/i.test(migratedOpenAi.model)
          ? migratedOpenAi.model.trim()
          : null;
      const openAiModels = Array.from(
        new Set([
          ...(explicitOpenAi ? [explicitOpenAi] : []),
          "gpt-6-luna",
          "gpt-5.4-mini",
        ])
      );
      for (const model of openAiModels) {
        let useTemp = !/^(?:gpt-5|gpt-6|o[1-9])/i.test(model);
        let authOrQuotaBreak = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const payload: Record<string, unknown> = {
              model,
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: params.openaiSchema.name,
                  strict: true,
                  schema: params.openaiSchema.schema,
                },
              },
              messages: [
                { role: "system", content: params.systemPrompt },
                { role: "user", content: params.userPrompt },
              ],
            };
            if (useTemp) {
              payload.temperature = 0.2;
            }
            const res = await fetch("https://api.openai.com/v1/chat/completions", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${params.openaiKey.trim()}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(20_000),
            });
            const data = (await res.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
              error?: { message?: string };
            };
            const text = data.choices?.[0]?.message?.content;
            if (res.ok && text) {
              const label = `OPENAI (${model})`;
              return {
                data: JSON.parse(text) as T,
                provider: label,
                fallbackNotice: buildFallbackNotice("OPENAI", label),
              };
            }
            const rawErr =
              data.error?.message || `HTTP ${res.status} na OpenAI`;
            if (useTemp && /temperature/i.test(rawErr)) {
              useTemp = false;
              continue;
            }
            providerErrors.OPENAI = rawErr;
            if (
              res.status === 401 ||
              res.status === 403 ||
              /quota|billing|insufficient_quota|invalid_api_key/i.test(rawErr)
            ) {
              authOrQuotaBreak = true;
            }
            break;
          } catch (err) {
            providerErrors.OPENAI =
              err instanceof Error ? err.message : String(err);
            break;
          }
        }
        if (authOrQuotaBreak) break;
      }
    }

    if (provider === "CLAUDE") {
      if (!params.anthropicKey?.trim()) {
        providerErrors.CLAUDE = "missing_key";
        continue;
      }
      const migratedClaude = params.preferredModel
        ? normalizeLegacyTextPreference("CLAUDE", params.preferredModel)
        : null;
      const explicitClaude =
        migratedClaude?.model && migratedClaude.model.startsWith("claude-")
          ? migratedClaude.model.trim()
          : null;
      const claudeModels = Array.from(
        new Set([
          ...(explicitClaude ? [explicitClaude] : []),
          "claude-haiku-5-5",
          "claude-sonnet-5-5",
        ])
      );
      for (const model of claudeModels) {
        let useTemp = true;
        let authOrQuotaBreak = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await fetch("https://api.anthropic.com/v1/messages", {
              method: "POST",
              headers: {
                "x-api-key": params.anthropicKey.trim(),
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model,
                max_tokens: 1500,
                ...(useTemp ? { temperature: 0.2 } : {}),
                messages: [
                  {
                    role: "user",
                    content: `${params.systemPrompt}\n\n${params.userPrompt}\n\nResponda EXCLUSIVAMENTE um JSON válido respeitando exatamente este JSON Schema:\n${JSON.stringify(params.openaiSchema.schema)}`,
                  },
                ],
              }),
              signal: AbortSignal.timeout(20_000),
            });
            const data = (await res.json()) as {
              content?: Array<{ type: string; text?: string }>;
              error?: { message?: string };
            };
            const text = data.content?.find((c) => c.type === "text")?.text;
            if (res.ok && text) {
              const label = `CLAUDE (${model})`;
              return {
                data: JSON.parse(extractJsonObjectString(text)) as T,
                provider: label,
                fallbackNotice: buildFallbackNotice("CLAUDE", label),
              };
            }
            const rawErr =
              data.error?.message || `HTTP ${res.status} na Anthropic`;
            if (useTemp && /temperature/i.test(rawErr)) {
              useTemp = false;
              continue;
            }
            providerErrors.CLAUDE = `HTTP ${res.status}: ${rawErr}`;
            if (
              res.status === 401 ||
              res.status === 403 ||
              /credit|balance|billing|authentication|invalid x-api-key|not scoped to a workspace/i.test(
                rawErr
              )
            ) {
              authOrQuotaBreak = true;
            }
            break;
          } catch (err) {
            providerErrors.CLAUDE =
              err instanceof Error ? err.message : String(err);
            break;
          }
        }
        if (authOrQuotaBreak) break;
      }
    }
  }

  return {
    data: null,
    provider: null,
    fallbackNotice: buildFallbackNotice(null, null),
  };
}

function deterministicFallbackParse(params: {
  userPrompt: string;
  postHeadline: string;
  adAccount: AdAccountConfig | null;
  currency: string;
}): ParsedCampaignPlan {
  const prompt = params.userPrompt.trim();
  const minCents = getMinimumDailyBudgetCents(params.currency);

  const moneyMatch = prompt.match(/(?:R\$|\$|BRL|USD)?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:\/?\s*dia|por\s+dia|di[áa]ri[oa])?/i);
  const parsedValue = moneyMatch
    ? Number(moneyMatch[1].replace(",", "."))
    : 25;
  const dailyBudgetCents = Math.max(
    minCents,
    Math.round((Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : 25) * 100)
  );

  const daysMatch = prompt.match(/(\d+)\s*dias?/i);
  const durationDays = daysMatch ? Math.min(90, Math.max(1, Number(daysMatch[1]))) : 7;

  const isWhatsapp = /whatsapp|zap|mensag|inbox|direct|dm|conversa/i.test(prompt);
  const isSales = /venda|compra|convers[ãa]o|cat[áa]logo|e-?commerce|checkout/i.test(prompt);
  const isLeads = /lead|cadastro|formul[áa]rio|or[çc]amento|contato/i.test(prompt);
  const isEngagement = /engaj|curtid|seguidor|alcance|visualiza/i.test(prompt);

  const objective: MetaAdObjective = isSales
    ? "OUTCOME_SALES"
    : isWhatsapp || isEngagement
      ? "OUTCOME_ENGAGEMENT"
      : isLeads
        ? "OUTCOME_LEADS"
        : "OUTCOME_TRAFFIC";

  const destinationType = isWhatsapp
    ? "WHATSAPP"
    : objective === "OUTCOME_ENGAGEMENT"
      ? null
      : params.adAccount?.link_destino_padrao
        ? "WEBSITE"
        : null;

  const optimizationGoal = defaultGoalForObjective(objective, destinationType);

  const cityMatch = prompt.match(/\b(?:em|para|na\s+cidade\s+de|regi[ãa]o\s+de)\s+([A-ZÀ-Úa-zà-ú][A-ZÀ-Úa-zà-ú\s-]{2,32})/i);
  const locationQuery =
    cityMatch?.[1]?.trim() || params.adAccount?.localizacao_base || "Brasil";

  const ageMatch = prompt.match(/(\d{2})\s*(?:a|-|at[ée])\s*(\d{2})\s*anos?/i);
  const ageMin = ageMatch
    ? Math.max(18, Math.min(65, Number(ageMatch[1])))
    : 22;
  const ageMax = ageMatch
    ? Math.max(ageMin, Math.min(65, Number(ageMatch[2])))
    : 55;
  const genders: Array<1 | 2> = /mulher|feminino/i.test(prompt)
    ? [2]
    : /homem|masculino/i.test(prompt)
      ? [1]
      : [];

  const shortTitle = (params.postHeadline || "Impulsionamento")
    .trim()
    .slice(0, 48);

  return {
    name: `[PilotFlow] ${shortTitle}`,
    objective,
    optimization_goal: optimizationGoal,
    destination_type: destinationType,
    buying_type: "AUCTION",
    budget_strategy: "ADSET_BUDGET",
    daily_budget_cents: dailyBudgetCents,
    duration_days: durationDays,
    location_query: locationQuery,
    age_min: ageMin,
    age_max: ageMax,
    genders,
    destination_url: params.adAccount?.link_destino_padrao || null,
    reasoning:
      "Plano estruturado automaticamente pelo parser determinístico com base no texto informado e metas da conta.",
    parser_provider: "DETERMINISTIC_FALLBACK",
  };
}

/**
 * Módulo 2 (equiv. meta-campaign-launcher): converte pedido em linguagem natural em JSON estruturado
 * e cria Campanha -> AdSet -> AdCreative (reaproveitando post orgânico) -> Ad sempre em PAUSED.
 */
async function searchNominatimPins(
  query: string
): Promise<AdGeoLocationSelection[]> {
  const clean = query.trim();
  if (!clean) return [];
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "json");
    url.searchParams.set("countrycodes", "br");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", "3");
    url.searchParams.set("q", clean);

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": "SocialPilotFlow/1.0 (https://social.pilotflow.com.br)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
    }>;
    return items
      .map((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const shortLabel = (item.display_name || clean)
          .split(",")
          .slice(0, 3)
          .join(", ")
          .trim();
        return {
          label: `📍 Pino Exato: ${shortLabel}`,
          type: "custom_pin" as const,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lon.toFixed(6)),
          radius_km: 5,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  } catch {
    return [];
  }
}

function buildPrelaunchAuditAlerts(params: {
  objective: MetaAdObjective;
  destinationType: string | null;
  dailyBudgetCents: number;
  currency: string;
  destinationUrl?: string | null;
  pixelId?: string | null;
  creativesCount: number;
  uniqueHeadlinesCount: number;
  cpaMaximo?: number | null;
  ticketMedio?: number | null;
  tipoConversao?: AdCampaignConversionType | null;
  amostraMinimaCliques?: number | null;
}): Array<{ severity: "error" | "warning" | "ok"; title: string; detail: string }> {
  const alerts: Array<{
    severity: "error" | "warning" | "ok";
    title: string;
    detail: string;
  }> = [];
  const budgetVal = params.dailyBudgetCents / 100;
  const cpa = Number(params.cpaMaximo || 0);
  const ticket = Number(params.ticketMedio || 0);
  const isWhatsappDest =
    params.destinationType === "WHATSAPP" ||
    params.tipoConversao === "whatsapp_lead";
  const isWebsiteOrSales =
    params.destinationType === "WEBSITE" ||
    params.objective === "OUTCOME_TRAFFIC" ||
    params.objective === "OUTCOME_SALES" ||
    params.tipoConversao === "pixel_purchase";

  // 1. CPA / Pausa Automática
  if (cpa > 0) {
    if (isWhatsappDest && cpa <= 3.5) {
      alerts.push({
        severity: "warning",
        title: `CPA Máximo muito baixo (${params.currency} ${cpa.toFixed(2)}) para WhatsApp`,
        detail: `O custo médio por conversa no WhatsApp costuma variar entre R$ 4,00 e R$ 15,00. Como o robô pausa após gastar 3× o CPA (${params.currency} ${(cpa * 3).toFixed(2)}), os anúncios correm o risco de serem pausados prematuramente antes da Meta otimizar. Avalie ajustar o Ticket/LTV ou definir um CPA máximo realista.`,
      });
    }
    if (budgetVal > 0 && budgetVal < cpa * 2) {
      alerts.push({
        severity: "warning",
        title: `Orçamento diário apertado em relação ao CPA (${params.currency} ${cpa.toFixed(2)})`,
        detail: `Com ${params.currency} ${budgetVal.toFixed(2)}/dia, o conjunto consegue gerar menos de 2 conversões no alvo por dia, o que pode deixar o aprendizado lento.`,
      });
    }
  } else if (ticket <= 0) {
    alerts.push({
      severity: "warning",
      title: "Nenhuma meta de CPA / Ticket definida",
      detail:
        "Sem Ticket Médio ou CPA Máximo configurado, o monitoramento automático da IA não terá teto de custo para pausar criativos ruins sozinho.",
    });
  }

  if (
    typeof params.amostraMinimaCliques === "number" &&
    params.amostraMinimaCliques > 0 &&
    params.amostraMinimaCliques < 15
  ) {
    alerts.push({
      severity: "warning",
      title: `Amostra mínima de ${params.amostraMinimaCliques} cliques muito baixa`,
      detail:
        "Recomendamos pelo menos 20 a 30 cliques por anúncio antes de avaliar pausa para evitar decisões baseadas em sorte ou azar inicial.",
    });
  }

  // 2. Link Destino e Meta Pixel
  if (
    (params.destinationType === "WEBSITE" || params.objective === "OUTCOME_TRAFFIC") &&
    !params.destinationUrl?.trim()
  ) {
    alerts.push({
      severity: "error",
      title: "Link Destino obrigatório não preenchido",
      detail:
        "Campanhas com objetivo de Tráfego ou destino Site precisam de uma URL válida (https://...) no campo Link Destino.",
    });
  }

  if (isWebsiteOrSales && !params.pixelId?.trim()) {
    alerts.push({
      severity: "warning",
      title: "Meta Pixel não selecionado para Site/Vendas",
      detail:
        "Para acompanhar compras, leads no site ou ROAS real, selecione o Meta Pixel da conta em 'Eventos do Site (Meta Pixel)'.",
    });
  }

  // 3. Orçamento vs. Quantidade de criativos e variação
  if (params.creativesCount >= 2) {
    const perAd = budgetVal / params.creativesCount;
    if (perAd < 8) {
      alerts.push({
        severity: "warning",
        title: `Orçamento diluído (${params.currency} ${perAd.toFixed(2)}/dia por criativo)`,
        detail: `Você colocou ${params.creativesCount} criativos para dividir ${params.currency} ${budgetVal.toFixed(2)}/dia. Para validar rápido sem fragmentar demais a entrega, mantenha pelo menos R$ 10–15/dia por criativo ou reduza para 2–3 anúncios.`,
      });
    }
    if (params.uniqueHeadlinesCount <= 1) {
      alerts.push({
        severity: "warning",
        title: "Criativos com títulos idênticos",
        detail:
          "Todos os anúncios selecionados usam o mesmo título. Recomendamos variar os títulos/ganchos para identificar com clareza qual abordagem atrai o menor CPA.",
      });
    }
  } else if (params.creativesCount === 1) {
    alerts.push({
      severity: "warning",
      title: "Apenas 1 criativo no conjunto",
      detail:
        "Incluir de 2 a 4 criativos diferentes ajuda o algoritmo da Meta a evitar fadiga de anúncio e reduzir o custo por mensagem.",
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      severity: "ok",
      title: "Configuração validada sem erros críticos",
      detail:
        "Orçamento, meta de CPA, destino e conjunto de criativos estão coerentes para subir pausada e testar na Meta Ads.",
    });
  }

  return alerts;
}

export class CampaignLauncherService {
  static async parseCampaignPromptWithAI(params: {
    companyName: string;
    userPrompt: string;
    postHeadline: string;
    postCaption: string;
    creativesSummary?: string | null;
    creativesMeta?: {
      count: number;
      uniqueHeadlinesCount: number;
    };
    currentConfig?: Partial<ParsedCampaignPlan>;
    adAccount: AdAccountConfig | null;
    channel: AdChannel;
    aiProvider?: AdsAIProviderPreference;
    preferredModel?: string | null;
    keys: {
      gemini?: string | null;
      openai?: string | null;
      anthropic?: string | null;
    };
  }): Promise<ParsedCampaignPlan> {
    const effectiveAI: AdsAIProviderPreference =
      params.aiProvider && params.aiProvider !== "AUTO"
        ? params.aiProvider
        : params.adAccount?.preferred_ai_provider || "AUTO";
    const currency = (params.adAccount?.currency || "BRL").toUpperCase();
    const minCents = getMinimumDailyBudgetCents(currency);
    const defaultLocation = params.adAccount?.localizacao_base || "Brasil";
    const defaultLink = params.adAccount?.link_destino_padrao || "";
    const cfg = params.currentConfig;

    const systemPrompt = `Você é um gestor de tráfego pago sênior especialista na Meta Marketing API v26.0.
Analise os criativos selecionados e a configuração atual da campanha para estruturar e validar os parâmetros no ${params.channel}.
Regras obrigatórias:
- objective deve ser exatamente um de: OUTCOME_TRAFFIC, OUTCOME_LEADS, OUTCOME_SALES, OUTCOME_ENGAGEMENT.
- optimization_goal deve ser compatível com objective (ex: LINK_CLICKS, LANDING_PAGE_VIEWS, CONVERSATIONS, LEAD_GENERATION, OFFSITE_CONVERSIONS, POST_ENGAGEMENT).
- daily_budget_cents é em centavos inteiros na moeda ${currency} (mínimo ${minCents}). Ex: R$ 40/dia => 4000.
- Se mencionar WhatsApp ou mensagens/direct, use objective="OUTCOME_ENGAGEMENT", destination_type="WHATSAPP" e optimization_goal="CONVERSATIONS".
- Se mencionar engajamento, curtidas ou alcance sem WhatsApp, use objective="OUTCOME_ENGAGEMENT", destination_type="" e optimization_goal="POST_ENGAGEMENT".
- Se mencionar tráfego para site ou link https://wa.me, use objective="OUTCOME_TRAFFIC", destination_type="WEBSITE" e optimization_goal="LINK_CLICKS".
- Se não mencionar cidade/estado específico, use "${defaultLocation}" em location_query.
- Idade padrão segura se não informada: age_min=22, age_max=55.
- IMPORTANTE sobre o campo "name": nomeie a campanha com base no TEMA/OFERTA REAL dos criativos selecionados (ex.: "Chácara/Rancho — WhatsApp" se os anúncios forem sobre chácara/rancho), NÃO invente outro assunto e NÃO use apenas o nome genérico da empresa se os criativos tratarem de uma oferta específica.
- IMPORTANTE sobre o campo "reasoning": aja como um auditor sênior rigoroso! Analise TODOS os parâmetros (orçamento vs. quantidade de criativos, CPA máximo vs. custo médio de WhatsApp, Pixel/Link Destino, títulos repetidos e público) e APONTE CLARAMENTE erros, riscos (ex.: se o CPA estiver muito baixo como R$ 2,00 para WhatsApp, alerte que o robô pausará cedo demais!) e melhorias práticas antes de o usuário clicar em Criar Campanha. Nunca invente "7 dias" se a campanha for contínua nem ignore riscos informados.`;

    const cfgBudgetReais = cfg?.daily_budget_cents
      ? cfg.daily_budget_cents / 100
      : null;
    const cfgCpa = cfg?.cpa_maximo_custom ?? null;
    const configBlock = cfg
      ? `\nConfiguração atual preenchida na tela:
- Objetivo selecionado: ${cfg.objective || "(não definido)"}
- Destino / Otimização: ${cfg.destination_type || "ON_AD"} / ${cfg.optimization_goal || "(padrão)"}
- Link Destino: ${cfg.destination_url || "(vazio)"}
- Meta Pixel: ${cfg.pixel_id || "(não selecionado)"}
- Orçamento diário: ${cfgBudgetReais !== null ? `${cfgBudgetReais.toFixed(2)} ${currency}` : "(não definido)"}
- Localização: ${cfg.location_query || defaultLocation}
- Idade: ${cfg.age_min ?? 22} a ${cfg.age_max ?? 55} anos
- Duração: ${cfg.no_end_date ? "Contínua (sem data de término)" : `${cfg.duration_days || 7} dias`}
- Tipo de conversão (Meta IA): ${cfg.tipo_conversao || "(não informado)"}
- Ticket Médio: ${cfg.ticket_medio ? `${cfg.ticket_medio} ${currency}` : "(não informado)"}
- CPA Máximo configurado: ${cfgCpa ? `${cfgCpa.toFixed(2)} ${currency}` : "(não configurado)"}
- Amostra mínima p/ avaliação: ${cfg.amostra_minima_cliques_custom ?? "(padrão)"} cliques`
      : "";

    const userPrompt = `Empresa: ${params.companyName}
Headline do criativo principal: "${params.postHeadline}"
Resumo da legenda principal: "${params.postCaption.slice(0, 280)}"${
      params.creativesSummary
        ? `\nTodos os criativos atualmente selecionados no conjunto:\n${params.creativesSummary}`
        : ""
    }
Localização padrão da conta: "${defaultLocation}"
Link destino padrão: "${defaultLink}"${configBlock}
Instrução/contexto atual: "${params.userPrompt || "Analisar os criativos selecionados e a configuração atual da campanha."}"`;

    interface RawAiPlan {
      name: string;
      objective: string;
      optimization_goal: string;
      destination_type: string;
      daily_budget_cents: number;
      duration_days: number;
      location_query: string;
      age_min: number;
      age_max: number;
      reasoning: string;
    }

    const aiRes = await runStructuredJsonWithCompanyAI<RawAiPlan>({
      geminiKey: params.keys.gemini,
      openaiKey: params.keys.openai,
      anthropicKey: params.keys.anthropic,
      preferredProvider: effectiveAI,
      preferredModel: params.preferredModel,
      systemPrompt,
      userPrompt,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          objective: { type: Type.STRING },
          optimization_goal: { type: Type.STRING },
          destination_type: { type: Type.STRING },
          daily_budget_cents: { type: Type.INTEGER },
          duration_days: { type: Type.INTEGER },
          location_query: { type: Type.STRING },
          age_min: { type: Type.INTEGER },
          age_max: { type: Type.INTEGER },
          reasoning: { type: Type.STRING },
        },
        required: [
          "name",
          "objective",
          "optimization_goal",
          "destination_type",
          "daily_budget_cents",
          "duration_days",
          "location_query",
          "age_min",
          "age_max",
          "reasoning",
        ],
      },
      openaiSchema: {
        name: "meta_campaign_plan",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            objective: { type: "string" },
            optimization_goal: { type: "string" },
            destination_type: { type: "string" },
            daily_budget_cents: { type: "integer" },
            duration_days: { type: "integer" },
            location_query: { type: "string" },
            age_min: { type: "integer" },
            age_max: { type: "integer" },
            reasoning: { type: "string" },
          },
          required: [
            "name",
            "objective",
            "optimization_goal",
            "destination_type",
            "daily_budget_cents",
            "duration_days",
            "location_query",
            "age_min",
            "age_max",
            "reasoning",
          ],
        },
      },
    });

    if (!aiRes?.data || !aiRes.provider) {
      return {
        ...deterministicFallbackParse({
          userPrompt: params.userPrompt,
          postHeadline: params.postHeadline,
          adAccount: params.adAccount,
          currency,
        }),
        ai_provider_preference: effectiveAI,
      };
    }

    const raw = aiRes.data;
    const objective = normalizeObjective(raw.objective);
    const destTypeRaw = String(raw.destination_type || "").trim().toUpperCase();
    const destinationType =
      destTypeRaw && destTypeRaw !== "NONE" && destTypeRaw !== "NULL"
        ? destTypeRaw
        : null;
    const rawGoal = String(raw.optimization_goal || "").trim().toUpperCase();
    const optimizationGoal = ALLOWED_GOALS.has(rawGoal)
      ? rawGoal
      : defaultGoalForObjective(objective, destinationType);

    const ageMin = Math.max(18, Math.min(65, Math.round(Number(raw.age_min) || 22)));
    const ageMax = Math.max(ageMin, Math.min(65, Math.round(Number(raw.age_max) || 55)));
    const budgetCents = Math.max(
      minCents,
      Math.round(Number(raw.daily_budget_cents) || 2500)
    );
    const durationDays =
      Number(raw.duration_days) > 0
        ? Math.min(90, Math.round(Number(raw.duration_days)))
        : 7;

    const promptGenders: Array<1 | 2> = /\bmulher(?:es)?\b|\bfeminino\b/i.test(
      params.userPrompt
    )
      ? [2]
      : /\bhomem\b|\bhomens\b|\bmasculino\b/i.test(params.userPrompt)
        ? [1]
        : [];

    const mergedObjective = cfg?.objective
      ? normalizeObjective(cfg.objective)
      : objective;
    const mergedDestType =
      cfg?.destination_type !== undefined
        ? cfg.destination_type || null
        : destinationType;
    const mergedOptGoal =
      cfg?.optimization_goal && ALLOWED_GOALS.has(cfg.optimization_goal)
        ? cfg.optimization_goal
        : cfg?.objective
          ? defaultGoalForObjective(mergedObjective, mergedDestType)
          : optimizationGoal;
    const mergedBudgetCents =
      typeof cfg?.daily_budget_cents === "number" && cfg.daily_budget_cents >= minCents
        ? Math.round(cfg.daily_budget_cents)
        : budgetCents;
    const mergedAgeMin =
      typeof cfg?.age_min === "number"
        ? Math.max(18, Math.min(65, Math.round(cfg.age_min)))
        : ageMin;
    const mergedAgeMax =
      typeof cfg?.age_max === "number"
        ? Math.max(mergedAgeMin, Math.min(65, Math.round(cfg.age_max)))
        : ageMax;
    const mergedGenders = Array.isArray(cfg?.genders) ? cfg.genders : promptGenders;
    const mergedLocation =
      typeof cfg?.location_query === "string" && cfg.location_query.trim()
        ? cfg.location_query.trim()
        : String(raw.location_query || defaultLocation).trim() || "Brasil";
    const mergedDestUrl =
      cfg?.destination_url !== undefined
        ? cfg.destination_url
        : params.adAccount?.link_destino_padrao || null;

    const auditAlerts = buildPrelaunchAuditAlerts({
      objective: mergedObjective,
      destinationType: mergedDestType,
      dailyBudgetCents: mergedBudgetCents,
      currency,
      destinationUrl: mergedDestUrl,
      pixelId: cfg?.pixel_id ?? null,
      creativesCount: params.creativesMeta?.count ?? 1,
      uniqueHeadlinesCount: params.creativesMeta?.uniqueHeadlinesCount ?? 1,
      cpaMaximo: cfg?.cpa_maximo_custom ?? null,
      ticketMedio: cfg?.ticket_medio ?? null,
      tipoConversao: cfg?.tipo_conversao ?? null,
      amostraMinimaCliques: cfg?.amostra_minima_cliques_custom ?? null,
    });

    return {
      name:
        String(raw.name || "").trim() ||
        `[PilotFlow] ${params.postHeadline.slice(0, 48)}`,
      buying_type: "AUCTION",
      budget_strategy: "ADSET_BUDGET",
      objective: mergedObjective,
      optimization_goal: mergedOptGoal,
      destination_type: mergedDestType,
      daily_budget_cents: mergedBudgetCents,
      duration_days: durationDays,
      no_end_date: cfg?.no_end_date ?? undefined,
      location_query: mergedLocation,
      age_min: mergedAgeMin,
      age_max: mergedAgeMax,
      genders: mergedGenders,
      destination_url: mergedDestUrl,
      reasoning:
        String(raw.reasoning || "").trim() ||
        "Parâmetros estruturados automaticamente via IA.",
      audit_alerts: auditAlerts,
      parser_provider: aiRes.provider,
      ai_provider_preference: effectiveAI,
    };
  }

  static async resolveGeoTargeting(
    metaAds: MetaAdsService,
    plan: ParsedCampaignPlan
  ): Promise<MetaTargetingInput> {
    let geoLocations: MetaTargetingInput["geo_locations"] = {
      countries: ["BR"],
    };

    const sel = plan.selected_location;
    if (sel) {
      const customRadius = Number(plan.location_radius_km ?? sel.radius_km ?? 0);
      if (sel.type === "city" && sel.key) {
        geoLocations = {
          cities: [
            {
              key: sel.key,
              radius: Math.max(17, Math.min(80, Math.round(customRadius || 20))),
              distance_unit: "kilometer",
            },
          ],
        };
      } else if (sel.type === "region" && sel.key) {
        geoLocations = { regions: [{ key: sel.key }] };
      } else if (sel.type === "neighborhood" && sel.key) {
        geoLocations = { neighborhoods: [{ key: sel.key }] };
      } else if (sel.type === "subcity" && sel.key) {
        geoLocations = { subcities: [{ key: sel.key }] };
      } else if (sel.type === "zip" && sel.key) {
        geoLocations = { zips: [{ key: sel.key }] };
      } else if (
        sel.type === "custom_pin" &&
        typeof sel.latitude === "number" &&
        typeof sel.longitude === "number"
      ) {
        geoLocations = {
          custom_locations: [
            {
              latitude: sel.latitude,
              longitude: sel.longitude,
              radius: Math.max(1, Math.min(80, Math.round(customRadius || 5))),
              distance_unit: "kilometer",
              name: sel.label.replace(/^📍\s*Pino Exato:\s*/i, "").slice(0, 60),
            },
          ],
        };
      } else if (sel.type === "country") {
        geoLocations = { countries: [sel.country_code || "BR"] };
      }
    } else {
      const query = (plan.location_query || "").trim();
      const isCountryWide =
        !query || /^(?:brasil|brazil|todo\s+o\s+brasil|br)$/i.test(query);

      if (!isCountryWide) {
        try {
          const matches = await metaAds.searchGeoLocations(query, {
            locationTypes: [
              "city",
              "neighborhood",
              "subcity",
              "region",
              "zip",
            ],
            countryCode: "BR",
            limit: 6,
          });
          const neighborhoodMatch = matches.find(
            (m) => m.type === "neighborhood"
          );
          const subcityMatch = matches.find((m) => m.type === "subcity");
          const zipMatch = matches.find((m) => m.type === "zip");
          const cityMatch = matches.find((m) => m.type === "city");
          const regionMatch = matches.find((m) => m.type === "region");
          const radiusKm = Math.max(
            17,
            Math.min(80, Math.round(Number(plan.location_radius_km) || 20))
          );

          if (neighborhoodMatch?.key) {
            geoLocations = { neighborhoods: [{ key: neighborhoodMatch.key }] };
          } else if (subcityMatch?.key) {
            geoLocations = { subcities: [{ key: subcityMatch.key }] };
          } else if (zipMatch?.key) {
            geoLocations = { zips: [{ key: zipMatch.key }] };
          } else if (cityMatch?.key) {
            geoLocations = {
              cities: [
                {
                  key: cityMatch.key,
                  radius: radiusKm,
                  distance_unit: "kilometer",
                },
              ],
            };
          } else if (regionMatch?.key) {
            geoLocations = { regions: [{ key: regionMatch.key }] };
          } else {
            const pins = await searchNominatimPins(query);
            const pin = pins[0];
            if (
              pin &&
              typeof pin.latitude === "number" &&
              typeof pin.longitude === "number"
            ) {
              geoLocations = {
                custom_locations: [
                  {
                    latitude: pin.latitude,
                    longitude: pin.longitude,
                    radius: Math.max(
                      1,
                      Math.min(80, Math.round(Number(plan.location_radius_km) || 5))
                    ),
                    distance_unit: "kilometer",
                    name: query.slice(0, 60),
                  },
                ],
              };
            }
          }
        } catch {
          geoLocations = { countries: ["BR"] };
        }
      }
    }

    return {
      geo_locations: geoLocations,
      age_min: plan.age_min,
      age_max: plan.age_max,
      ...(plan.genders.length > 0 ? { genders: plan.genders } : {}),
      targeting_automation: { advantage_audience: 0 },
    };
  }

  static async launchFromExistingPost(params: {
    companyId: string;
    userId?: string | null;
    postId: string;
    creatives?: CreativePostInput[];
    channel: AdChannel;
    userPrompt: string;
    adAccountId?: string | null;
    aiProvider?: AdsAIProviderPreference;
    skipAiParser?: boolean;
    overridePlan?: Partial<ParsedCampaignPlan>;
  }): Promise<{
    campaign: AdCampaignRecord;
    plan: ParsedCampaignPlan;
    stepsLog: string[];
  }> {
    if (params.channel === "TIKTOK") {
      throw new Error(
        "TikTok Ads em breve — módulo bloqueado por feature flag até aprovação oficial da TikTok Marketing API."
      );
    }

    const [company, secrets, defaultAccount, allAccounts, posts] = await Promise.all([
      getCompanyById(params.companyId),
      getCompanySecrets(params.companyId),
      getDefaultAdAccount(params.companyId, "META"),
      listAdAccountsByCompany(params.companyId, "META"),
      listPostsHistory(params.companyId, 120),
    ]);

    if (!secrets.meta_access_token) {
      throw new Error(
        "Token da Meta não configurado nas Integrações desta empresa."
      );
    }

    const rawCreatives: CreativePostInput[] =
      params.creatives && params.creatives.length > 0
        ? params.creatives
        : [{ postId: params.postId }];

    const seenPostIds = new Set<string>();
    const selectedEntries: Array<{
      post: (typeof posts)[number];
      input: CreativePostInput;
    }> = [];

    for (const item of rawCreatives) {
      const pid = String(item.postId || "").trim();
      if (!pid || seenPostIds.has(pid)) continue;
      seenPostIds.add(pid);
      const found = posts.find((p) => p.id === pid);
      if (!found) {
        throw new Error(`Post orgânico (${pid}) não encontrado para esta empresa.`);
      }
      if (!found.fb_post_id && !found.ig_post_id && !found.image_urls_json?.[0]) {
        throw new Error(
          `O post "${found.headline}" não possui publicação no Facebook/Instagram nem imagem disponível para impulsionar na Meta.`
        );
      }
      selectedEntries.push({ post: found, input: item });
      if (selectedEntries.length >= 10) break;
    }

    if (selectedEntries.length === 0) {
      throw new Error("Selecione pelo menos 1 post publicado para impulsionar.");
    }

    const post = selectedEntries[0].post;

    const requestedAccId = params.adAccountId
      ? normalizeAdAccountId(params.adAccountId)
      : "";
    const selectedAccount =
      (requestedAccId
        ? allAccounts.find((a) => a.ad_account_id === requestedAccId)
        : null) || defaultAccount;

    const targetAdAccountId =
      requestedAccId || selectedAccount?.ad_account_id || "";
    if (!targetAdAccountId) {
      throw new Error(
        "Nenhuma Conta de Anúncios configurada. Selecione sua conta Meta Ads nas configurações antes de criar campanhas."
      );
    }

    const parserPref = resolveCompanyAIServicePreferences({
      preferred_text_ai: secrets.preferred_text_ai,
      preferred_image_ai: secrets.preferred_image_ai,
      ai_service_preferences: secrets.ai_service_preferences,
    }).ads_parser;

    const effectiveAI: AdsAIProviderPreference =
      params.aiProvider && params.aiProvider !== "AUTO"
        ? params.aiProvider
        : toLegacyTextProvider(parserPref.provider);

    const currency = (selectedAccount?.currency || "BRL").toUpperCase();
    const minCents = getMinimumDailyBudgetCents(currency);

    const parsed = params.skipAiParser
      ? deterministicFallbackParse({
          userPrompt: params.userPrompt,
          postHeadline: selectedEntries[0].input.headline?.trim() || post.headline,
          adAccount: selectedAccount,
          currency,
        })
      : await CampaignLauncherService.parseCampaignPromptWithAI({
          companyName: company?.name || "Empresa",
          userPrompt: params.userPrompt,
          postHeadline: selectedEntries[0].input.headline?.trim() || post.headline,
          postCaption:
            selectedEntries[0].input.primaryText?.trim() ||
            buildPostFullPrimaryText(post),
          adAccount: selectedAccount,
          channel: params.channel,
          aiProvider: effectiveAI,
          preferredModel:
            effectiveAI === toLegacyTextProvider(parserPref.provider)
              ? parserPref.model
              : null,
          keys: {
            gemini: secrets.gemini_api_key,
            openai: secrets.openai_api_key,
            anthropic: secrets.anthropic_api_key,
          },
        });

    const clampedAgeMin = Math.max(
      18,
      Math.min(65, Math.round(params.overridePlan?.age_min ?? parsed.age_min ?? 22))
    );
    const clampedAgeMax = Math.max(
      clampedAgeMin,
      Math.min(65, Math.round(params.overridePlan?.age_max ?? parsed.age_max ?? 55))
    );
    const plan: ParsedCampaignPlan = {
      ...parsed,
      ...params.overridePlan,
      buying_type:
        params.overridePlan?.buying_type === "RESERVED" ? "RESERVED" : "AUCTION",
      budget_strategy:
        params.overridePlan?.budget_strategy === "CAMPAIGN_BUDGET"
          ? "CAMPAIGN_BUDGET"
          : "ADSET_BUDGET",
      location_query:
        params.overridePlan?.location_query?.trim() || parsed.location_query,
      location_radius_km:
        params.overridePlan?.location_radius_km ?? parsed.location_radius_km ?? null,
      selected_location:
        params.overridePlan?.selected_location !== undefined
          ? params.overridePlan.selected_location
          : parsed.selected_location ?? null,
      start_time: params.overridePlan?.start_time ?? parsed.start_time ?? null,
      end_time: params.overridePlan?.end_time ?? parsed.end_time ?? null,
      no_end_date:
        params.overridePlan?.no_end_date ?? parsed.no_end_date ?? false,
      age_min: clampedAgeMin,
      age_max: clampedAgeMax,
      genders: params.overridePlan?.genders ?? parsed.genders ?? [],
      objective: normalizeObjective(
        params.overridePlan?.objective || parsed.objective
      ),
      daily_budget_cents: Math.max(
        minCents,
        Math.round(
          params.overridePlan?.daily_budget_cents ?? parsed.daily_budget_cents
        )
      ),
      destination_url:
        params.overridePlan?.destination_url?.trim() ||
        parsed.destination_url ||
        selectedAccount?.link_destino_padrao ||
        null,
    };

    const creativeItems: MetaCreativeItemInput[] = selectedEntries.map(
      ({ post: itemPost, input: itemInput }) => ({
        postId: itemPost.id,
        fbPostId: itemPost.fb_post_id,
        igMediaId: itemPost.ig_post_id,
        postImageUrl: itemPost.image_urls_json?.[0] || null,
        postStoryImageUrl:
          itemPost.story_image_urls_json?.[0] ||
          itemPost.content_json?.story_image_urls?.[0] ||
          null,
        postHeadline: itemInput.headline?.trim() || itemPost.headline,
        postCaption:
          itemInput.primaryText?.trim() || buildPostFullPrimaryText(itemPost),
        welcomeGreeting: params.overridePlan?.welcome_greeting ?? null,
        welcomeAutofill: resolveWelcomeAutofillForAd(
          params.overridePlan?.welcome_autofill,
          itemInput.headline?.trim() || itemPost.headline
        ),
      })
    );

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const targeting = await CampaignLauncherService.resolveGeoTargeting(
      metaAds,
      plan
    );

    const dbTargetingJson: Record<string, unknown> = {
      ...(targeting as Record<string, unknown>),
      _creative_defaults: {
        destination_url: plan.destination_url || null,
        pixel_id: params.overridePlan?.pixel_id ?? null,
        url_tags: params.overridePlan?.url_tags ?? null,
        welcome_greeting: params.overridePlan?.welcome_greeting ?? null,
        welcome_autofill: params.overridePlan?.welcome_autofill ?? null,
      },
    };

    try {
      const created = await metaAds.createCampaignFromExistingPost({
        adAccountId: targetAdAccountId,
        channel: params.channel,
        name: plan.name,
        buyingType: plan.buying_type,
        budgetStrategy: plan.budget_strategy,
        objective: plan.objective,
        optimizationGoal: plan.optimization_goal,
        destinationType: plan.destination_type,
        dailyBudgetCents: plan.daily_budget_cents,
        currency,
        durationDays: plan.no_end_date ? null : plan.duration_days,
        startTime: plan.start_time,
        endTime: plan.end_time,
        noEndDate: Boolean(plan.no_end_date),
        targeting,
        fbPageId: secrets.fb_page_id,
        fbPostId: post.fb_post_id,
        igUserId: secrets.ig_user_id,
        igMediaId: post.ig_post_id,
        destinationUrl: plan.destination_url,
        postImageUrl: post.image_urls_json?.[0] || null,
        postStoryImageUrl:
          post.story_image_urls_json?.[0] ||
          post.content_json?.story_image_urls?.[0] ||
          null,
        postHeadline: creativeItems[0].postHeadline,
        postCaption: creativeItems[0].postCaption,
        welcomeGreeting: params.overridePlan?.welcome_greeting ?? null,
        welcomeAutofill: resolveWelcomeAutofillForAd(
          params.overridePlan?.welcome_autofill,
          creativeItems[0].postHeadline
        ),
        pixelId: params.overridePlan?.pixel_id ?? null,
        urlTags: params.overridePlan?.url_tags ?? null,
        creatives: creativeItems,
      });

      const saved = await createAdCampaignRecord({
        company_id: params.companyId,
        post_id: post.id,
        provider: "META",
        channel: params.channel,
        ad_account_id: created.adAccountId,
        ai_provider_preference: effectiveAI,
        name: plan.name,
        user_prompt: params.userPrompt,
        buying_type: plan.buying_type,
        budget_strategy: plan.budget_strategy,
        objective: plan.objective,
        optimization_goal: plan.optimization_goal,
        destination_type: plan.destination_type,
        daily_budget_cents: plan.daily_budget_cents,
        currency,
        duration_days: plan.no_end_date ? null : plan.duration_days,
        targeting_json: dbTargetingJson,
        source_story_id: created.sourceStoryId,
        meta_campaign_id: created.campaignId,
        meta_adset_id: created.adsetId,
        meta_creative_id: created.creativeId,
        meta_ad_id: created.adId,
        status: "PAUSED",
        ticket_medio: params.overridePlan?.ticket_medio ?? null,
        tipo_conversao: params.overridePlan?.tipo_conversao ?? null,
        leads_por_venda: params.overridePlan?.leads_por_venda ?? null,
        margem_trafego_percent:
          params.overridePlan?.margem_trafego_percent ?? null,
        cpa_maximo_custom: params.overridePlan?.cpa_maximo_custom ?? null,
        roas_minimo_custom: params.overridePlan?.roas_minimo_custom ?? null,
        amostra_minima_cliques_custom:
          params.overridePlan?.amostra_minima_cliques_custom ?? null,
        created_by_user_id: params.userId || null,
      });

      const defaultAdsetName =
        typeof dbTargetingJson._adset_name === "string" &&
        dbTargetingJson._adset_name.trim()
          ? dbTargetingJson._adset_name.trim()
          : `${plan.name} — AdSet`;

      const savedAds = await Promise.all(
        created.createdAds.map((item) =>
          createAdCampaignAdRecord({
            campaign_id: saved.id,
            company_id: params.companyId,
            post_id: item.postId,
            ad_name: item.adName,
            headline: item.headline,
            primary_text: item.primaryText,
            image_url: item.imageUrl,
            story_image_url: item.storyImageUrl,
            source_story_id: item.sourceStoryId || null,
            meta_creative_id: item.creativeId,
            meta_ad_id: item.adId,
            meta_adset_id: created.adsetId || null,
            adset_name: defaultAdsetName,
            status: item.status === "ERROR" ? "ERROR" : "PAUSED",
            error_message: item.errorMessage || null,
          })
        )
      );

      return {
        campaign: { ...saved, ads: savedAds },
        plan,
        stepsLog: created.stepsLog,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const partial = err instanceof MetaAdsApiError ? err.partialIds : undefined;
      await createAdCampaignRecord({
        company_id: params.companyId,
        post_id: post.id,
        provider: "META",
        channel: params.channel,
        ad_account_id: targetAdAccountId,
        name: plan.name,
        user_prompt: params.userPrompt,
        objective: plan.objective,
        optimization_goal: plan.optimization_goal,
        destination_type: plan.destination_type,
        daily_budget_cents: plan.daily_budget_cents,
        currency,
        duration_days: plan.duration_days,
        targeting_json: dbTargetingJson,
        meta_campaign_id: partial?.campaignId || null,
        meta_adset_id: partial?.adsetId || null,
        meta_creative_id: partial?.creativeId || null,
        status: "ERROR",
        error_message: errMsg,
        created_by_user_id: params.userId || null,
      });
      throw err;
    }
  }
}

/**
 * Módulo 4 (equiv. meta-performance-analyzer): aplica `decide()` com proteção de 48h,
 * amostra mínima e detecção de fadiga criativa (frequência alta + CTR em queda).
 */
export function resolveEffectiveCampaignGoals(
  campaign: Pick<
    AdCampaignRecord,
    "cpa_maximo_custom" | "roas_minimo_custom" | "amostra_minima_cliques_custom"
  >,
  account: Pick<
    AdAccountConfig,
    "cpa_maximo" | "roas_minimo" | "amostra_minima_cliques"
  >
) {
  return {
    cpa_maximo: Number(
      campaign.cpa_maximo_custom ?? account.cpa_maximo ?? 35
    ),
    roas_minimo: Number(
      campaign.roas_minimo_custom ?? account.roas_minimo ?? 2
    ),
    amostra_minima_cliques: Number(
      campaign.amostra_minima_cliques_custom ??
        account.amostra_minima_cliques ??
        50
    ),
  };
}

export class PerformanceAnalyzerService {
  static decide(params: {
    snapshot: AdInsightsSnapshot;
    account: Pick<
      AdAccountConfig,
      "cpa_maximo" | "roas_minimo" | "amostra_minima_cliques"
    >;
    campaignCreatedAt: string;
  }): {
    verdict: AdDecisionVerdict;
    reason: string;
    creativeFatigue: boolean;
  } {
    const hoursRunning =
      (Date.now() - new Date(params.campaignCreatedAt).getTime()) /
      (1000 * 60 * 60);
    const spend = Number(params.snapshot.spend || 0);
    const clicks = Number(params.snapshot.clicks || 0);
    const conversions = Number(params.snapshot.conversions || 0);
    const cpa = params.snapshot.cpa ?? null;
    const roas = params.snapshot.roas ?? null;
    const frequency = Number(params.snapshot.frequency || 0);
    const ctr = Number(params.snapshot.ctr || 0);
    const w4 = params.snapshot.windows?.["4d"];
    const w7 = params.snapshot.windows?.["7d"];
    const ctrDropped = Boolean(w4 && w7 && w7.ctr > 0 && w4.ctr < w7.ctr * 0.75);
    const creativeFatigue =
      Boolean(params.snapshot.creative_fatigue) ||
      (frequency >= 2.8 && (ctr < 0.8 || ctrDropped));

    const cpaMax = Number(params.account.cpa_maximo || 35);
    const roasMin = Number(params.account.roas_minimo || 2);
    const minClicks = Number(params.account.amostra_minima_cliques || 50);

    if (hoursRunning < 48) {
      return {
        verdict: "MANTER",
        reason: `Em fase inicial de aprendizado (${Math.max(
          1,
          Math.floor(hoursRunning)
        )}h de 48h mínimas). Aguardando estabilização antes de alterar.`,
        creativeFatigue,
      };
    }

    const hasGoodCpa = cpa !== null && cpa <= cpaMax;
    const hasGoodRoas = roas !== null && roas >= roasMin;

    if (spend >= cpaMax * 2 && conversions === 0) {
      return {
        verdict: "PAUSAR",
        reason: `Gasto acumulado (${spend.toFixed(
          2
        )}) atingiu 2× o CPA máximo (${cpaMax.toFixed(
          2
        )}) sem nenhuma conversão registrada.`,
        creativeFatigue,
      };
    }

    if (
      spend >= cpaMax * 3 &&
      cpa !== null &&
      cpa > cpaMax * 1.5 &&
      !hasGoodRoas
    ) {
      return {
        verdict: "PAUSAR",
        reason: `Gasto acumulado (${spend.toFixed(
          2
        )}) atingiu ≥ 3× o CPA máximo (${cpaMax.toFixed(
          2
        )}) com CPA atual (${cpa.toFixed(
          2
        )}) acima de 1,5× o teto definido (${(cpaMax * 1.5).toFixed(2)}).`,
        creativeFatigue,
      };
    }

    if (
      clicks >= minClicks &&
      cpa !== null &&
      cpa > cpaMax * 1.5 &&
      !hasGoodRoas
    ) {
      return {
        verdict: "PAUSAR",
        reason: `Após ${clicks} cliques, o CPA atual (${cpa.toFixed(
          2
        )}) superou em mais de 50% o teto definido (${cpaMax.toFixed(2)}).`,
        creativeFatigue,
      };
    }

    if (clicks >= minClicks && (hasGoodCpa || hasGoodRoas) && !creativeFatigue) {
      return {
        verdict: "ESCALAR",
        reason: `Desempenho validado com ${clicks} cliques e ${conversions} conversões (${
          hasGoodCpa ? `CPA ${cpa?.toFixed(2)} ≤ ${cpaMax.toFixed(2)}` : ""
        }${hasGoodCpa && hasGoodRoas ? " • " : ""}${
          hasGoodRoas ? `ROAS ${roas?.toFixed(2)} ≥ ${roasMin.toFixed(2)}` : ""
        }). Recomenda-se aumentar orçamento em +20%.`,
        creativeFatigue,
      };
    }

    if (creativeFatigue) {
      return {
        verdict: "MANTER",
        reason: `Fadiga criativa detectada (Frequência ${frequency.toFixed(
          2
        )} e CTR ${ctr.toFixed(
          2
        )}%). Prepare um novo criativo/gancho para substituir em breve.`,
        creativeFatigue: true,
      };
    }

    return {
      verdict: "MANTER",
      reason: `Amostra em coleta (${clicks}/${minClicks} cliques • gasto ${spend.toFixed(
        2
      )}). Continue monitorando antes de escalar ou pausar.`,
      creativeFatigue: false,
    };
  }
}

function aggregateAdSnapshots(
  snapshots: AdInsightsSnapshot[]
): AdInsightsSnapshot {
  if (snapshots.length === 0) return {};
  if (snapshots.length === 1) return snapshots[0];

  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  let revenue = 0;
  let frequency = 0;
  let creativeFatigue = false;

  const windowKeys: AdInsightsWindow[] = ["4d", "7d", "14d", "30d"];
  const windows: Partial<Record<AdInsightsWindow, AdInsightsWindowMetrics>> = {};
  const dailyMap = new Map<
    string,
    { spend: number; impressions: number; clicks: number; conversions: number; revenue: number }
  >();

  for (const snap of snapshots) {
    spend += Number(snap.spend || 0);
    impressions += Number(snap.impressions || 0);
    clicks += Number(snap.clicks || 0);
    conversions += Number(snap.conversions || 0);
    revenue += Number(snap.revenue || 0);
    frequency = Math.max(frequency, Number(snap.frequency || 0));
    if (snap.creative_fatigue) creativeFatigue = true;

    for (const pt of snap.daily || []) {
      const cur = dailyMap.get(pt.date) || {
        spend: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        revenue: 0,
      };
      cur.spend += Number(pt.spend || 0);
      cur.impressions += Number(pt.impressions || 0);
      cur.clicks += Number(pt.clicks || 0);
      cur.conversions += Number(pt.conversions || 0);
      cur.revenue += Number(pt.revenue || 0);
      dailyMap.set(pt.date, cur);
    }
  }

  for (const wKey of windowKeys) {
    const items = snapshots
      .map((s) => s.windows?.[wKey])
      .filter((w): w is AdInsightsWindowMetrics => Boolean(w));
    if (items.length === 0) continue;
    let wSpend = 0;
    let wImpr = 0;
    let wClicks = 0;
    let wConv = 0;
    let wRev = 0;
    let wFreq = 0;
    for (const w of items) {
      wSpend += Number(w.spend || 0);
      wImpr += Number(w.impressions || 0);
      wClicks += Number(w.clicks || 0);
      wConv += Number(w.conversions || 0);
      wRev += Number(w.revenue || 0);
      wFreq = Math.max(wFreq, Number(w.frequency || 0));
    }
    const wCpa = wConv > 0 ? Number((wSpend / wConv).toFixed(2)) : null;
    windows[wKey] = {
      spend: Number(wSpend.toFixed(2)),
      impressions: wImpr,
      clicks: wClicks,
      ctr: wImpr > 0 ? Number(((wClicks / wImpr) * 100).toFixed(2)) : 0,
      cpc: wClicks > 0 ? Number((wSpend / wClicks).toFixed(2)) : 0,
      cpm: wImpr > 0 ? Number(((wSpend / wImpr) * 1000).toFixed(2)) : 0,
      frequency: Number(wFreq.toFixed(2)),
      conversions: wConv,
      revenue: Number(wRev.toFixed(2)),
      cpl: wCpa,
      cpa: wCpa,
      roas: wSpend > 0 && wRev > 0 ? Number((wRev / wSpend).toFixed(2)) : null,
    };
  }

  const daily: AdInsightsDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({
      date,
      spend: Number(d.spend.toFixed(2)),
      impressions: d.impressions,
      clicks: d.clicks,
      conversions: d.conversions,
      revenue: Number(d.revenue.toFixed(2)),
      ctr: d.impressions > 0 ? Number(((d.clicks / d.impressions) * 100).toFixed(2)) : 0,
      cpc: d.clicks > 0 ? Number((d.spend / d.clicks).toFixed(2)) : 0,
    }));

  const cpa = conversions > 0 ? Number((spend / conversions).toFixed(2)) : null;
  return {
    spend: Number(spend.toFixed(2)),
    impressions,
    clicks,
    ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
    cpc: clicks > 0 ? Number((spend / clicks).toFixed(2)) : 0,
    cpm: impressions > 0 ? Number(((spend / impressions) * 1000).toFixed(2)) : 0,
    frequency: Number(frequency.toFixed(2)),
    conversions,
    revenue: Number(revenue.toFixed(2)),
    cpl: cpa,
    cpa,
    roas: spend > 0 && revenue > 0 ? Number((revenue / spend).toFixed(2)) : null,
    creative_fatigue: creativeFatigue,
    windows,
    daily,
  };
}

function mapMetaEntityStatus(
  status?: unknown,
  effectiveStatus?: unknown
): "ACTIVE" | "PAUSED" | "ARCHIVED" | null {
  const eff = String(effectiveStatus || "").trim().toUpperCase();
  if (eff === "DELETED" || eff === "ARCHIVED") {
    return "ARCHIVED";
  }
  const st = String(status || "").trim().toUpperCase();
  if (st === "ACTIVE") return "ACTIVE";
  if (st === "PAUSED") return "PAUSED";
  if (st === "ARCHIVED" || st === "DELETED") return "ARCHIVED";
  return null;
}

function normalizeMetaEffectiveStatus(effectiveStatus?: unknown): string {
  return String(effectiveStatus || "").trim().toUpperCase();
}

function isFlaggedMetaAdEffectiveStatus(eff: string): boolean {
  return eff === "DISAPPROVED" || eff === "WITH_ISSUES";
}

function collectFeedbackStrings(node: unknown, out: string[], depth = 0): void {
  if (!node || depth > 4) return;
  if (typeof node === "string") {
    const clean = node.trim();
    if (clean && !out.includes(clean)) out.push(clean);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const summary =
          typeof rec.error_summary === "string" ? rec.error_summary.trim() : "";
        const message =
          typeof rec.error_message === "string" ? rec.error_message.trim() : "";
        const combined =
          summary && message && summary !== message
            ? `${summary}: ${message}`
            : summary || message;
        if (combined && !out.includes(combined)) {
          out.push(combined);
        }
        continue;
      }
      collectFeedbackStrings(item, out, depth + 1);
    }
    return;
  }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (typeof v === "string") {
        const cleanV = v.trim();
        if (cleanV) {
          const line = k && !/^\d+$/.test(k) ? `${k}: ${cleanV}` : cleanV;
          if (!out.includes(line)) out.push(line);
        }
      } else {
        collectFeedbackStrings(v, out, depth + 1);
      }
    }
  }
}

function extractMetaAdIssueMessage(
  eff: string,
  feedbackMeta?: Record<string, unknown>
): string | null {
  if (!isFlaggedMetaAdEffectiveStatus(eff)) return null;
  const reasons: string[] = [];
  if (feedbackMeta) {
    collectFeedbackStrings(feedbackMeta.ad_review_feedback, reasons);
    collectFeedbackStrings(feedbackMeta.issues_info, reasons);
  }
  if (reasons.length > 0) {
    return formatMetaRejectionReasonPtBr(reasons.slice(0, 3).join(" | "));
  }
  return eff === "DISAPPROVED"
    ? "Anúncio rejeitado pela política da Meta Ads."
    : "Anúncio com alerta ou restrição na Meta Ads.";
}

function resolveRemoteAdStatusAndMeta(params: {
  status?: unknown;
  effectiveStatus?: unknown;
  feedbackMeta?: Record<string, unknown>;
}): {
  status: AdCampaignAdRecord["status"] | null;
  metaEffectiveStatus: string | null;
  errorMessage: string | null;
} {
  const eff = normalizeMetaEffectiveStatus(params.effectiveStatus);
  if (eff === "DISAPPROVED") {
    return {
      status: "ERROR",
      metaEffectiveStatus: "DISAPPROVED",
      errorMessage: extractMetaAdIssueMessage(eff, params.feedbackMeta),
    };
  }
  const baseStatus = mapMetaEntityStatus(params.status, params.effectiveStatus);
  if (eff === "WITH_ISSUES") {
    return {
      status: baseStatus,
      metaEffectiveStatus: "WITH_ISSUES",
      errorMessage: extractMetaAdIssueMessage(eff, params.feedbackMeta),
    };
  }
  return {
    status: baseStatus,
    metaEffectiveStatus:
      eff === "PENDING_REVIEW" || eff === "IN_PROCESS" ? eff : null,
    errorMessage: null,
  };
}

async function fetchFlaggedMetaAdFeedback(
  metaAds: MetaAdsService,
  adIds: string[]
): Promise<Record<string, Record<string, unknown>>> {
  const uniqueIds = Array.from(new Set(adIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return {};
  try {
    const primary = await metaAds.fetchEntitiesMetadata(
      uniqueIds,
      "id,ad_review_feedback,issues_info",
      { locale: "pt_BR" }
    );
    if (Object.keys(primary).length > 0) return primary;
  } catch {
    // tenta fallback somente com ad_review_feedback caso issues_info falhe
  }
  try {
    return await metaAds.fetchEntitiesMetadata(
      uniqueIds,
      "id,ad_review_feedback",
      { locale: "pt_BR" }
    );
  } catch {
    return {};
  }
}

/**
 * Módulo 3 (equiv. meta-metrics-fetcher): coleta insights nas janelas 4d, 7d, 14d e 30d,
 * sincroniza alterações feitas no Gerenciador da Meta, aplica decide() e executa auto-pause.
 */
export class MetricsFetcherWorker {
  static async syncCompanyCampaignMetrics(companyId: string): Promise<{
    campaignsUpdated: number;
    metadataSynced: number;
    autoPaused: number;
    errors: string[];
  }> {
    const [secrets, accounts, campaigns, allAds] = await Promise.all([
      getCompanySecrets(companyId),
      listAdAccountsByCompany(companyId, "META"),
      listAdCampaignsByCompany(companyId, 200),
      listAdCampaignAdsByCompany(companyId),
    ]);

    const errors: string[] = [];
    if (!secrets.meta_access_token) {
      return {
        campaignsUpdated: 0,
        metadataSynced: 0,
        autoPaused: 0,
        errors: ["Token da Meta ausente para esta empresa."],
      };
    }

    const adsByCampaign = new Map<string, AdCampaignAdRecord[]>();
    for (const ad of allAds) {
      const arr = adsByCampaign.get(ad.campaign_id) || [];
      arr.push(ad);
      adsByCampaign.set(ad.campaign_id, arr);
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    let metadataSynced = 0;
    const remoteAdsetStatusByCampId = new Map<
      string,
      Map<string, "ACTIVE" | "PAUSED" | "ARCHIVED">
    >();

    // 1) Sincronização Meta -> PilotFlow (nome, orçamento, status e novos anúncios do conjunto)
    const syncableCampaigns = campaigns.filter(
      (c) =>
        c.provider === "META" &&
        Boolean(c.meta_campaign_id) &&
        (c.status === "ACTIVE" || c.status === "PAUSED" || c.status === "DRAFT")
    );

    if (syncableCampaigns.length > 0) {
      try {
        const campaignIds = syncableCampaigns
          .map((c) => c.meta_campaign_id)
          .filter((id): id is string => Boolean(id));
        const adsetIds = syncableCampaigns
          .map((c) => c.meta_adset_id)
          .filter((id): id is string => Boolean(id));
        const existingAdIds = allAds
          .map((a) => a.meta_ad_id)
          .filter((id): id is string => Boolean(id));

        const [campaignMeta, adsetMeta, existingAdMeta] = await Promise.all([
          metaAds.fetchEntitiesMetadata(
            campaignIds,
            "id,name,status,effective_status"
          ),
          metaAds.fetchEntitiesMetadata(
            adsetIds,
            "id,name,daily_budget,status,effective_status"
          ),
          metaAds.fetchEntitiesMetadata(
            existingAdIds,
            "id,name,status,effective_status"
          ),
        ]);

        const flaggedExistingAdIds = existingAdIds.filter((id) => {
          const eff = normalizeMetaEffectiveStatus(
            existingAdMeta[id]?.effective_status
          );
          return isFlaggedMetaAdEffectiveStatus(eff);
        });
        const existingAdFeedback = await fetchFlaggedMetaAdFeedback(
          metaAds,
          flaggedExistingAdIds
        );

        for (const cmp of syncableCampaigns) {
          const rCamp = cmp.meta_campaign_id
            ? campaignMeta[cmp.meta_campaign_id]
            : undefined;
          const rAdSet = cmp.meta_adset_id
            ? adsetMeta[cmp.meta_adset_id]
            : undefined;

          const cmpPatch: Partial<{
            name: string;
            daily_budget_cents: number;
            status: "ACTIVE" | "PAUSED" | "ARCHIVED";
          }> = {};

          const remoteCampName =
            typeof rCamp?.name === "string" ? rCamp.name.trim() : "";
          if (remoteCampName && remoteCampName !== cmp.name) {
            cmpPatch.name = remoteCampName;
            cmp.name = remoteCampName;
          }

          const rawDailyBudget = rAdSet?.daily_budget;
          const parsedBudget = Number(rawDailyBudget);
          if (
            rawDailyBudget !== undefined &&
            Number.isFinite(parsedBudget) &&
            parsedBudget > 0 &&
            Math.round(parsedBudget) !== cmp.daily_budget_cents
          ) {
            cmpPatch.daily_budget_cents = Math.round(parsedBudget);
            cmp.daily_budget_cents = Math.round(parsedBudget);
          }

          const mappedStatus = mapMetaEntityStatus(
            rCamp?.status,
            rCamp?.effective_status
          );
          if (mappedStatus && mappedStatus !== cmp.status) {
            cmpPatch.status = mappedStatus;
            cmp.status = mappedStatus;
          }

          if (Object.keys(cmpPatch).length > 0) {
            await updateAdCampaignRecord(cmp.id, cmpPatch);
            metadataSynced += 1;
          }

          const children = adsByCampaign.get(cmp.id) || [];
          for (const ch of children) {
            if (!ch.meta_ad_id) continue;
            const rAd = existingAdMeta[ch.meta_ad_id];
            if (!rAd) continue;

            const adPatch: Partial<{
              ad_name: string;
              status: AdCampaignAdRecord["status"];
              error_message: string | null;
              last_insights_json: AdInsightsSnapshot;
            }> = {};
            const remoteAdName =
              typeof rAd.name === "string" ? rAd.name.trim() : "";
            if (remoteAdName && remoteAdName !== ch.ad_name) {
              adPatch.ad_name = remoteAdName;
              ch.ad_name = remoteAdName;
            }
            const resolvedAd = resolveRemoteAdStatusAndMeta({
              status: rAd.status,
              effectiveStatus: rAd.effective_status,
              feedbackMeta: existingAdFeedback[ch.meta_ad_id],
            });
            if (resolvedAd.status && resolvedAd.status !== ch.status) {
              adPatch.status = resolvedAd.status;
              ch.status = resolvedAd.status;
            }
            const currentMetaEff =
              ch.last_insights_json?.meta_effective_status ?? null;
            if (resolvedAd.metaEffectiveStatus !== currentMetaEff) {
              const nextInsightsJson: AdInsightsSnapshot = {
                ...(ch.last_insights_json || {}),
                meta_effective_status: resolvedAd.metaEffectiveStatus,
              };
              adPatch.last_insights_json = nextInsightsJson;
              ch.last_insights_json = nextInsightsJson;
            }
            if (resolvedAd.errorMessage !== null) {
              if (resolvedAd.errorMessage !== (ch.error_message || null)) {
                adPatch.error_message = resolvedAd.errorMessage;
                ch.error_message = resolvedAd.errorMessage;
              }
            } else if (
              ch.error_message &&
              ch.status !== "ERROR"
            ) {
              adPatch.error_message = null;
              ch.error_message = null;
            }
            if (Object.keys(adPatch).length > 0) {
              await updateAdCampaignAdRecord(ch.id, adPatch);
              metadataSynced += 1;
            }
          }

          if (cmp.status !== "ARCHIVED") {
            // Lista TODOS os conjuntos da campanha (suporte a múltiplos AdSets)
            let remoteAdSets: Array<{
              id: string;
              name: string;
              status?: string;
              effective_status?: string;
            }> = [];
            if (cmp.meta_campaign_id) {
              remoteAdSets = await metaAds
                .listAdSetsInCampaign(cmp.meta_campaign_id)
                .catch(() => []);
            }
            if (remoteAdSets.length === 0 && cmp.meta_adset_id) {
              remoteAdSets = [
                {
                  id: cmp.meta_adset_id,
                  name:
                    (typeof rAdSet?.name === "string" && rAdSet.name.trim()) ||
                    (typeof cmp.targeting_json?._adset_name === "string"
                      ? (cmp.targeting_json._adset_name as string)
                      : "Conjunto de Anúncios"),
                  status: rAdSet?.status as string | undefined,
                  effective_status: rAdSet?.effective_status as
                    | string
                    | undefined,
                },
              ];
            }

            const byMetaAdId = new Map<string, AdCampaignAdRecord>();
            for (const ch of children) {
              if (ch.meta_ad_id) byMetaAdId.set(ch.meta_ad_id, ch);
            }

            for (const rSet of remoteAdSets) {
              const setStatus = mapMetaEntityStatus(
                rSet.status,
                rSet.effective_status
              );
              if (rSet.id && setStatus) {
                const mapForCmp =
                  remoteAdsetStatusByCampId.get(cmp.id) ||
                  new Map<string, "ACTIVE" | "PAUSED" | "ARCHIVED">();
                mapForCmp.set(rSet.id, setStatus);
                remoteAdsetStatusByCampId.set(cmp.id, mapForCmp);
              }
              if (setStatus === "ARCHIVED") continue;

              const remoteAdsInSet = await metaAds
                .listAdsInAdSet(rSet.id)
                .catch(() => []);

              for (const rAd of remoteAdsInSet) {
                if (!rAd.id) continue;
                const known = byMetaAdId.get(rAd.id);
                if (known) {
                  if (
                    known.meta_adset_id !== rSet.id ||
                    known.adset_name !== rSet.name
                  ) {
                    known.meta_adset_id = rSet.id;
                    known.adset_name = rSet.name;
                    if (!known.id.startsWith("legacy_")) {
                      await updateAdCampaignAdRecord(known.id, {
                        meta_adset_id: rSet.id,
                        adset_name: rSet.name,
                      });
                      metadataSynced += 1;
                    }
                  }
                  continue;
                }

                const rEff = normalizeMetaEffectiveStatus(rAd.effective_status);
                const rFeedback = isFlaggedMetaAdEffectiveStatus(rEff)
                  ? await fetchFlaggedMetaAdFeedback(metaAds, [rAd.id])
                  : {};
                const resolvedImport = resolveRemoteAdStatusAndMeta({
                  status: rAd.status,
                  effectiveStatus: rAd.effective_status,
                  feedbackMeta: rFeedback[rAd.id],
                });
                if (resolvedImport.status === "ARCHIVED") continue;

                const imported = await createAdCampaignAdRecord({
                  campaign_id: cmp.id,
                  company_id: companyId,
                  post_id:
                    rAd.id === cmp.meta_ad_id ? cmp.post_id || null : null,
                  ad_name: rAd.name,
                  headline: rAd.creative?.title?.trim() || rAd.name,
                  primary_text: rAd.creative?.body?.trim() || "",
                  image_url:
                    rAd.creative?.image_url ||
                    rAd.creative?.thumbnail_url ||
                    null,
                  meta_creative_id: rAd.creative?.id || null,
                  meta_ad_id: rAd.id,
                  meta_adset_id: rSet.id,
                  adset_name: rSet.name,
                  status:
                    resolvedImport.status === "ERROR"
                      ? "ERROR"
                      : resolvedImport.status === "ACTIVE"
                        ? "ACTIVE"
                        : "PAUSED",
                  error_message: resolvedImport.errorMessage,
                });
                if (resolvedImport.metaEffectiveStatus) {
                  const importedSnap: AdInsightsSnapshot = {
                    meta_effective_status: resolvedImport.metaEffectiveStatus,
                  };
                  await updateAdCampaignAdRecord(imported.id, {
                    last_insights_json: importedSnap,
                  });
                  imported.last_insights_json = importedSnap;
                }
                children.push(imported);
                byMetaAdId.set(rAd.id, imported);
                adsByCampaign.set(cmp.id, children);
                metadataSynced += 1;
              }
            }
          }
        }
      } catch (metaErr) {
        errors.push(
          `Sincronização cadastral: ${
            metaErr instanceof Error ? metaErr.message : String(metaErr)
          }`
        );
      }
    }

    const trackable = campaigns.filter((c) => {
      if (c.provider !== "META") return false;
      if (c.status !== "ACTIVE" && c.status !== "PAUSED") return false;
      const children = adsByCampaign.get(c.id) || [];
      return Boolean(c.meta_ad_id) || children.some((a) => Boolean(a.meta_ad_id));
    });
    if (trackable.length === 0) {
      return { campaignsUpdated: 0, metadataSynced, autoPaused: 0, errors };
    }

    const byAccount = new Map<string, AdCampaignRecord[]>();
    for (const cmp of trackable) {
      const list = byAccount.get(cmp.ad_account_id) || [];
      list.push(cmp);
      byAccount.set(cmp.ad_account_id, list);
    }

    let campaignsUpdated = 0;
    let autoPaused = 0;

    for (const [accountId, accountCampaigns] of byAccount.entries()) {
      const accConfig =
        accounts.find((a) => a.ad_account_id === accountId) ||
        accounts.find((a) => a.is_default) || {
          cpa_maximo: 35,
          roas_minimo: 2,
          amostra_minima_cliques: 50,
          auto_pause_enabled: false,
        };

      try {
        const adIdSet = new Set<string>();
        for (const cmp of accountCampaigns) {
          const effectiveAccountGoals = resolveEffectiveCampaignGoals(
            cmp,
            accConfig
          );
          const children = adsByCampaign.get(cmp.id) || [];
          if (children.length > 0) {
            for (const ch of children) {
              if (
                ch.meta_ad_id &&
                (ch.status === "ACTIVE" || ch.status === "PAUSED")
              ) {
                adIdSet.add(ch.meta_ad_id);
              }
            }
          } else if (cmp.meta_ad_id) {
            adIdSet.add(cmp.meta_ad_id);
          }
        }

        const adIds = Array.from(adIdSet);
        const insightsMap =
          adIds.length > 0
            ? await metaAds.fetchMultiWindowAdInsights(accountId, adIds)
            : {};
        const nowIso = new Date().toISOString();

        const tryAutoPauseMetaEntity = async (params: {
          entityId: string;
          action:
            | "AD_CREATIVE_AUTO_PAUSED"
            | "AD_ADSET_AUTO_PAUSED"
            | "AD_CAMPAIGN_AUTO_PAUSED";
          details: Record<string, unknown>;
          errorLabel: string;
        }): Promise<boolean> => {
          try {
            await metaAds.toggleEntityStatus(params.entityId, "PAUSED");
            autoPaused += 1;
            await appendAuditLog({
              company_id: companyId,
              action: params.action,
              details_json: params.details,
            });
            return true;
          } catch (pauseErr) {
            errors.push(
              `Falha ao auto-pausar ${params.errorLabel}: ${
                pauseErr instanceof Error ? pauseErr.message : String(pauseErr)
              }`
            );
            return false;
          }
        };

        for (const cmp of accountCampaigns) {
          const effectiveAccountGoals = resolveEffectiveCampaignGoals(
            cmp,
            accConfig
          );
          const children = adsByCampaign.get(cmp.id) || [];
          let snapshot: AdInsightsSnapshot = {};
          let decision: {
            verdict: AdDecisionVerdict;
            reason: string;
            creativeFatigue: boolean;
          };
          let nextStatus = cmp.status;

          if (children.length > 0) {
            const childSnapshots: AdInsightsSnapshot[] = [];
            const remoteSetStatuses = remoteAdsetStatusByCampId.get(cmp.id);
            const adsetGroups = new Map<
              string,
              {
                name: string;
                items: Array<{
                  ad: AdCampaignAdRecord;
                  adSnap: AdInsightsSnapshot;
                  adDecision: {
                    verdict: AdDecisionVerdict;
                    reason: string;
                    creativeFatigue: boolean;
                  };
                  effectiveStatus: AdCampaignAdRecord["status"];
                }>;
              }
            >();
            const fallbackAdsetName =
              typeof cmp.targeting_json?._adset_name === "string" &&
              (cmp.targeting_json._adset_name as string).trim()
                ? (cmp.targeting_json._adset_name as string).trim()
                : "Conjunto de Anúncios";

            // Nível 1 (Bottom): avalia e pausa apenas os anúncios individuais ruins
            for (const ch of children) {
              if (!ch.meta_ad_id) continue;
              const adSnap = insightsMap[ch.meta_ad_id] || {};
              childSnapshots.push(adSnap);

              const adDecision = PerformanceAnalyzerService.decide({
                snapshot: adSnap,
                account: effectiveAccountGoals,
                campaignCreatedAt: ch.created_at || cmp.created_at,
              });

              let effectiveAdStatus = ch.status;
              if (
                adDecision.verdict === "PAUSAR" &&
                accConfig.auto_pause_enabled &&
                cmp.status === "ACTIVE" &&
                ch.status === "ACTIVE"
              ) {
                const pausedOk = await tryAutoPauseMetaEntity({
                  entityId: ch.meta_ad_id,
                  action: "AD_CREATIVE_AUTO_PAUSED",
                  details: {
                    ad_campaign_id: cmp.id,
                    ad_campaign_ad_id: ch.id,
                    meta_ad_id: ch.meta_ad_id,
                    reason: adDecision.reason,
                  },
                  errorLabel: `anúncio ${ch.id}`,
                });
                if (pausedOk) {
                  effectiveAdStatus = "PAUSED";
                  ch.status = "PAUSED";
                }
              }

              const mergedAdInsights: AdInsightsSnapshot = {
                ...adSnap,
                creative_fatigue: adDecision.creativeFatigue,
                ...(ch.last_insights_json?.meta_effective_status !== undefined
                  ? {
                      meta_effective_status:
                        ch.last_insights_json.meta_effective_status,
                    }
                  : {}),
              };
              await updateAdCampaignAdRecord(ch.id, {
                status: effectiveAdStatus,
                last_verdict: adDecision.verdict,
                last_verdict_reason: adDecision.reason,
                last_insights_json: mergedAdInsights,
                last_insights_at: nowIso,
              });

              const groupKey =
                ch.meta_adset_id || cmp.meta_adset_id || "__default__";
              const group = adsetGroups.get(groupKey) || {
                name: ch.adset_name?.trim() || fallbackAdsetName,
                items: [],
              };
              group.items.push({
                ad: ch,
                adSnap,
                adDecision,
                effectiveStatus: effectiveAdStatus,
              });
              adsetGroups.set(groupKey, group);
            }

            snapshot = aggregateAdSnapshots(childSnapshots);

            // Nível 2 (Meio): avalia Conjuntos pelos anúncios ativos sobreviventes
            const adsetSummaries: AdSetVerdictSummary[] = [];
            const activeSetSnapshots: AdInsightsSnapshot[] = [];

            for (const [setId, group] of adsetGroups.entries()) {
              const setSnap = aggregateAdSnapshots(
                group.items.map((x) => x.adSnap)
              );
              const activeItems = group.items.filter(
                (x) => x.effectiveStatus === "ACTIVE"
              );
              const healthyActiveItems = activeItems.filter(
                (x) => x.adDecision.verdict !== "PAUSAR"
              );
              const remoteSetStatus = remoteSetStatuses?.get(setId);
              let currentSetStatus: "ACTIVE" | "PAUSED" =
                remoteSetStatus === "PAUSED" || activeItems.length === 0
                  ? "PAUSED"
                  : "ACTIVE";

              let setDecision: {
                verdict: AdDecisionVerdict;
                reason: string;
                creativeFatigue: boolean;
              };

              if (activeItems.length === 0) {
                const anyAdPausedByPerf = group.items.some(
                  (x) => x.adDecision.verdict === "PAUSAR"
                );
                if (anyAdPausedByPerf) {
                  setDecision = {
                    verdict: "PAUSAR",
                    reason:
                      "Todos os anúncios ativos deste conjunto atingiram critério de pausa.",
                    creativeFatigue: false,
                  };
                  if (
                    accConfig.auto_pause_enabled &&
                    cmp.status === "ACTIVE" &&
                    setId !== "__default__" &&
                    remoteSetStatus !== "PAUSED"
                  ) {
                    const pausedSetOk = await tryAutoPauseMetaEntity({
                      entityId: setId,
                      action: "AD_ADSET_AUTO_PAUSED",
                      details: {
                        ad_campaign_id: cmp.id,
                        meta_adset_id: setId,
                        reason: setDecision.reason,
                      },
                      errorLabel: `conjunto ${setId}`,
                    });
                    if (pausedSetOk) {
                      currentSetStatus = "PAUSED";
                    }
                  }
                } else {
                  setDecision = {
                    verdict: "MANTER",
                    reason: "Conjunto sem anúncios ativos no momento.",
                    creativeFatigue: false,
                  };
                }
              } else {
                const activeSetSnap = aggregateAdSnapshots(
                  activeItems.map((x) => x.adSnap)
                );
                // Proteção de 48h baseada no anúncio ativo mais antigo do conjunto
                const oldestActiveTs = activeItems.reduce((minTs, x) => {
                  const ts = new Date(
                    x.ad.created_at || cmp.created_at
                  ).getTime();
                  return Number.isFinite(ts) ? Math.min(minTs, ts) : minTs;
                }, Number.POSITIVE_INFINITY);
                const refCreatedAt = Number.isFinite(oldestActiveTs)
                  ? new Date(oldestActiveTs).toISOString()
                  : cmp.created_at;

                setDecision = PerformanceAnalyzerService.decide({
                  snapshot: activeSetSnap,
                  account: effectiveAccountGoals,
                  campaignCreatedAt: refCreatedAt,
                });

                if (
                  setDecision.verdict === "PAUSAR" &&
                  healthyActiveItems.length > 0
                ) {
                  setDecision = {
                    verdict: "MANTER",
                    reason: `Conjunto protegido: ${healthyActiveItems.length} anúncio(s) ativo(s) mantendo operação após isolar criativos ruins.`,
                    creativeFatigue: setDecision.creativeFatigue,
                  };
                } else if (
                  setDecision.verdict === "PAUSAR" &&
                  healthyActiveItems.length === 0 &&
                  accConfig.auto_pause_enabled &&
                  cmp.status === "ACTIVE" &&
                  setId !== "__default__" &&
                  remoteSetStatus !== "PAUSED"
                ) {
                  const pausedSetOk = await tryAutoPauseMetaEntity({
                    entityId: setId,
                    action: "AD_ADSET_AUTO_PAUSED",
                    details: {
                      ad_campaign_id: cmp.id,
                      meta_adset_id: setId,
                      reason: setDecision.reason,
                    },
                    errorLabel: `conjunto ${setId}`,
                  });
                  if (pausedSetOk) {
                    currentSetStatus = "PAUSED";
                  }
                }

                if (currentSetStatus === "ACTIVE") {
                  activeSetSnapshots.push(activeSetSnap);
                }
              }

              adsetSummaries.push({
                meta_adset_id: setId,
                name: group.name,
                status: currentSetStatus,
                ad_count: group.items.length,
                last_verdict: setDecision.verdict,
                last_verdict_reason: setDecision.reason,
                windows: setSnap.windows,
                spend: setSnap.spend,
                impressions: setSnap.impressions,
                clicks: setSnap.clicks,
                conversions: setSnap.conversions,
              });
            }

            snapshot = { ...snapshot, adsets: adsetSummaries };

            // Nível 3 (Topo): só pausa a Campanha se NENHUM conjunto ativo bom restar
            const activeSets = adsetSummaries.filter(
              (s) => s.status === "ACTIVE"
            );
            const healthyActiveSets = activeSets.filter(
              (s) => s.last_verdict !== "PAUSAR"
            );

            if (activeSets.length === 0) {
              const anySetPausedByPerf = adsetSummaries.some(
                (s) => s.last_verdict === "PAUSAR"
              );
              if (anySetPausedByPerf) {
                decision = {
                  verdict: "PAUSAR",
                  reason:
                    "Todos os conjuntos e anúncios desta campanha atingiram critério de pausa.",
                  creativeFatigue: false,
                };
              } else {
                decision = {
                  verdict: "MANTER",
                  reason: "Campanha sem conjuntos ativos no momento.",
                  creativeFatigue: false,
                };
              }
            } else {
              const activeCampSnap = aggregateAdSnapshots(activeSetSnapshots);
              decision = PerformanceAnalyzerService.decide({
                snapshot: activeCampSnap,
                account: effectiveAccountGoals,
                campaignCreatedAt: cmp.created_at,
              });
              if (
                decision.verdict === "PAUSAR" &&
                healthyActiveSets.length > 0
              ) {
                decision = {
                  verdict: "MANTER",
                  reason: `Campanha protegida: ${healthyActiveSets.length} de ${adsetSummaries.length} conjunto(s) ativo(s) em operação.`,
                  creativeFatigue: decision.creativeFatigue,
                };
              }
            }
          } else {
            snapshot = cmp.meta_ad_id ? insightsMap[cmp.meta_ad_id] || {} : {};
            decision = PerformanceAnalyzerService.decide({
              snapshot,
              account: effectiveAccountGoals,
              campaignCreatedAt: cmp.created_at,
            });
          }

          if (
            decision.verdict === "PAUSAR" &&
            accConfig.auto_pause_enabled &&
            cmp.status === "ACTIVE" &&
            cmp.meta_campaign_id
          ) {
            const pausedCampOk = await tryAutoPauseMetaEntity({
              entityId: cmp.meta_campaign_id,
              action: "AD_CAMPAIGN_AUTO_PAUSED",
              details: {
                ad_campaign_id: cmp.id,
                meta_campaign_id: cmp.meta_campaign_id,
                reason: decision.reason,
              },
              errorLabel: `campanha ${cmp.id}`,
            });
            if (pausedCampOk) {
              nextStatus = "PAUSED";
            }
          }

          await updateAdCampaignRecord(cmp.id, {
            status: nextStatus,
            last_verdict: decision.verdict,
            last_verdict_reason: decision.reason,
            last_insights_json: {
              ...snapshot,
              creative_fatigue: decision.creativeFatigue,
            },
            last_insights_at: nowIso,
          });
          campaignsUpdated += 1;
        }
      } catch (err) {
        errors.push(
          `Conta ${accountId}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return { campaignsUpdated, metadataSynced, autoPaused, errors };
  }

  static async runGlobalMonitoringCycle(companyIdFilter?: string | null): Promise<{
    companiesChecked: number;
    campaignsUpdated: number;
    autoPaused: number;
    errors: string[];
  }> {
    let companyIds: string[] = [];
    if (companyIdFilter?.trim()) {
      companyIds = [companyIdFilter.trim()];
    } else {
      const activeCampaigns = await listActiveAdCampaignsForMonitoring("META");
      companyIds = Array.from(
        new Set(activeCampaigns.map((c) => c.company_id))
      );
    }

    let campaignsUpdated = 0;
    let autoPaused = 0;
    const errors: string[] = [];

    for (const cid of companyIds) {
      const res = await MetricsFetcherWorker.syncCompanyCampaignMetrics(cid);
      campaignsUpdated += res.campaignsUpdated;
      autoPaused += res.autoPaused;
      errors.push(...res.errors);
    }

    return {
      companiesChecked: companyIds.length,
      campaignsUpdated,
      autoPaused,
      errors,
    };
  }
}

/**
 * Módulo 5 (equiv. meta-budget-optimizer + meta-creative-brief): sugere realocação de verba
 * e novos ganchos de copy/roteiro orgânico baseados nos posts impulsionados que mais converteram.
 */
export class BudgetAndCreativeAdvisor {
  static async generateAdvisorRecommendations(
    companyId: string,
    options?: {
      aiProvider?: AdsAIProviderPreference;
      adAccountId?: string | null;
    }
  ): Promise<AdsAdvisorReport> {
    const [allCampaigns, posts, secrets, accounts] = await Promise.all([
      listAdCampaignsByCompany(companyId, 60),
      listPostsHistory(companyId, 60),
      getCompanySecrets(companyId),
      listAdAccountsByCompany(companyId, "META"),
    ]);

    const scopedAccId =
      options?.adAccountId && options.adAccountId !== "ALL"
        ? normalizeAdAccountId(options.adAccountId)
        : "";
    const campaigns = scopedAccId
      ? allCampaigns.filter((c) => c.ad_account_id === scopedAccId)
      : allCampaigns;
    const targetAccount =
      (scopedAccId
        ? accounts.find((a) => a.ad_account_id === scopedAccId)
        : null) ||
      accounts.find((a) => a.is_default) ||
      accounts[0] ||
      null;
    const advisorPref = resolveCompanyAIServicePreferences({
      preferred_text_ai: secrets.preferred_text_ai,
      preferred_image_ai: secrets.preferred_image_ai,
      ai_service_preferences: secrets.ai_service_preferences,
    }).ads_advisor;
    const preferredProvider: AdsAIProviderPreference =
      options?.aiProvider && options.aiProvider !== "AUTO"
        ? options.aiProvider
        : toLegacyTextProvider(advisorPref.provider);

    const budgetRecommendations: AdsAdvisorReport["budget_recommendations"] = [];

    const winners = campaigns.filter((c) => c.last_verdict === "ESCALAR");
    const losers = campaigns.filter((c) => c.last_verdict === "PAUSAR");

    for (const loser of losers.slice(0, 3)) {
      budgetRecommendations.push({
        campaign_id: loser.id,
        campaign_name: loser.name,
        action: "PAUSAR",
        title: `Pausar / reduzir verba de "${loser.name}"`,
        reason:
          loser.last_verdict_reason ||
          "Custo por conversão acima do limite definido nas metas da conta.",
      });
    }

    for (const winner of winners.slice(0, 3)) {
      const currentReais = (winner.daily_budget_cents / 100).toFixed(2);
      const nextReais = ((winner.daily_budget_cents * 1.2) / 100).toFixed(2);
      budgetRecommendations.push({
        campaign_id: winner.id,
        campaign_name: winner.name,
        action: "ESCALAR",
        title: `Escalar "${winner.name}" (+20% para ~${winner.currency} ${nextReais}/dia)`,
        reason:
          winner.last_verdict_reason ||
          `Atualmente em ${winner.currency} ${currentReais}/dia com CPA/ROAS dentro da meta.`,
      });
    }

    if (losers.length > 0 && winners.length > 0) {
      budgetRecommendations.unshift({
        action: "REALOCAR",
        title: `Mover verba de "${losers[0].name}" para "${winners[0].name}"`,
        reason:
          "Concentrar o orçamento nos criativos já validados evita desperdício e acelera o volume de conversões.",
      });
    }

    const topPosts = [...campaigns]
      .sort(
        (a, b) =>
          Number(b.last_insights_json?.conversions || 0) -
          Number(a.last_insights_json?.conversions || 0)
      )
      .slice(0, 5)
      .map((c) => {
        const post = posts.find((p) => p.id === c.post_id);
        return {
          postId: post?.id || c.post_id || null,
          headline: post?.headline || c.name,
          conversions: Number(c.last_insights_json?.conversions || 0),
          ctr: Number(c.last_insights_json?.ctr || 0),
          fatigue: Boolean(c.last_insights_json?.creative_fatigue),
        };
      });

    let creativeHooks: AdsAdvisorReport["creative_hooks"] = [];
    let providerUsed = "DETERMINISTIC_FALLBACK";
    let fallbackNotice: string | null = null;

    if (topPosts.length > 0) {
      const aiRes = await runStructuredJsonWithCompanyAI<{
        hooks: Array<{
          angle: string;
          headline_suggestion: string;
          hook_text: string;
          based_on_post_id: string;
        }>;
      }>({
        geminiKey: secrets.gemini_api_key,
        openaiKey: secrets.openai_api_key,
        anthropicKey: secrets.anthropic_api_key,
        preferredProvider,
        preferredModel:
          preferredProvider === toLegacyTextProvider(advisorPref.provider)
            ? advisorPref.model
            : null,
        systemPrompt:
          "Você é um diretor criativo e estrategista de Meta Ads. Com base nos posts impulsionados que mais converteram ou cansaram (fadiga), sugira 3 novos ganchos inéditos em português do Brasil para o cliente testar nos próximos posts orgânicos e impulsionamentos.",
        userPrompt: `Posts impulsionados recentes:\n${JSON.stringify(topPosts, null, 2)}`,
        geminiSchema: {
          type: Type.OBJECT,
          properties: {
            hooks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  angle: { type: Type.STRING },
                  headline_suggestion: { type: Type.STRING },
                  hook_text: { type: Type.STRING },
                  based_on_post_id: { type: Type.STRING },
                },
                required: [
                  "angle",
                  "headline_suggestion",
                  "hook_text",
                  "based_on_post_id",
                ],
              },
            },
          },
          required: ["hooks"],
        },
        openaiSchema: {
          name: "creative_hooks_advice",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              hooks: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    angle: { type: "string" },
                    headline_suggestion: { type: "string" },
                    hook_text: { type: "string" },
                    based_on_post_id: { type: "string" },
                  },
                  required: [
                    "angle",
                    "headline_suggestion",
                    "hook_text",
                    "based_on_post_id",
                  ],
                },
              },
            },
            required: ["hooks"],
          },
        },
      });

      fallbackNotice = aiRes.fallbackNotice;
      if (aiRes.data?.hooks?.length && aiRes.provider) {
        creativeHooks = aiRes.data.hooks.slice(0, 5);
        providerUsed = aiRes.provider;
      }
    } else {
      fallbackNotice =
        "Nenhuma campanha encontrada para análise por IA; exibindo sugestões padrão.";
    }

    if (creativeHooks.length === 0) {
      const refHeadline = topPosts[0]?.headline || "sua oferta principal";
      creativeHooks = [
        {
          angle: "Prova & Autoridade",
          headline_suggestion: `Por que clientes escolhem: ${refHeadline}`,
          hook_text:
            "Abra a arte com um resultado real ou depoimento curto e destaque o diferencial nº 1 logo no topo.",
          based_on_post_id: topPosts[0]?.postId || null,
        },
        {
          angle: "Quebra de Objeção Direta",
          headline_suggestion: "Sem complicação: veja como funciona na prática",
          hook_text:
            "Mostre em 3 passos simples como o cliente resolve o problema hoje mesmo com atendimento rápido.",
          based_on_post_id: topPosts[0]?.postId || null,
        },
        {
          angle: "Oferta / Urgência Leve",
          headline_suggestion: "Condição especial disponível esta semana",
          hook_text:
            "Use foto real nítida do produto/serviço com selo dourado de condição e chamada direta para o WhatsApp.",
          based_on_post_id: topPosts[0]?.postId || null,
        },
      ];
    }

    return {
      generated_at: new Date().toISOString(),
      budget_recommendations: budgetRecommendations,
      creative_hooks: creativeHooks,
      provider_used: providerUsed,
      requested_provider: preferredProvider,
      fallback_notice: fallbackNotice,
    };
  }
}

/**
 * Módulo 1: Orquestrador principal de Tráfego Pago consumido pelas rotas /api/ads.
 */
export class CampaignOrchestratorService {
  static async getAdsDashboardState(companyId: string) {
    const [secrets, adAccounts, rawCampaigns, rawAds] = await Promise.all([
      getCompanySecrets(companyId),
      listAdAccountsByCompany(companyId, "META"),
      listAdCampaignsByCompany(companyId, 100),
      listAdCampaignAdsByCompany(companyId),
    ]);

    if (
      isDemoCompany(companyId) &&
      adAccounts.length === 0 &&
      rawCampaigns.length === 0
    ) {
      return getDemoShowcaseAdsState(companyId, secrets);
    }

    const adsByCampaign = new Map<string, AdCampaignAdRecord[]>();
    for (const ad of rawAds) {
      const list = adsByCampaign.get(ad.campaign_id) || [];
      list.push(ad);
      adsByCampaign.set(ad.campaign_id, list);
    }

    const campaigns = rawCampaigns.map((cmp) => {
      const childAds = adsByCampaign.get(cmp.id);
      if (childAds && childAds.length > 0) {
        return { ...cmp, ads: childAds };
      }
      if (cmp.meta_ad_id) {
        const legacyAd: AdCampaignAdRecord = {
          id: `legacy_${cmp.id}`,
          campaign_id: cmp.id,
          company_id: cmp.company_id,
          post_id: cmp.post_id || null,
          ad_name: cmp.name,
          headline: cmp.name,
          primary_text: cmp.user_prompt || "",
          image_url: null,
          story_image_url: null,
          source_story_id: cmp.source_story_id || null,
          meta_creative_id: cmp.meta_creative_id || null,
          meta_ad_id: cmp.meta_ad_id,
          meta_adset_id: cmp.meta_adset_id || null,
          adset_name:
            typeof cmp.targeting_json?._adset_name === "string" &&
            (cmp.targeting_json._adset_name as string).trim()
              ? (cmp.targeting_json._adset_name as string).trim()
              : `${cmp.name} — Conjunto`,
          status: cmp.status,
          last_verdict: cmp.last_verdict || null,
          last_verdict_reason: cmp.last_verdict_reason || null,
          last_insights_json: cmp.last_insights_json || {},
          last_insights_at: cmp.last_insights_at || null,
          error_message: cmp.error_message || null,
          created_at: cmp.created_at,
          updated_at: cmp.updated_at,
        };
        return { ...cmp, ads: [legacyAd] };
      }
      return { ...cmp, ads: [] };
    });

    return {
      has_meta_token: Boolean(secrets.meta_access_token),
      has_ig_user_id: Boolean(secrets.ig_user_id),
      has_fb_page_id: Boolean(secrets.fb_page_id),
      fb_page_id: secrets.fb_page_id || null,
      available_ai_providers: {
        gemini: Boolean(secrets.gemini_api_key?.trim()),
        openai: Boolean(secrets.openai_api_key?.trim()),
        claude: Boolean(secrets.anthropic_api_key?.trim()),
      },
      ai_service_preferences: resolveCompanyAIServicePreferences({
        preferred_text_ai: secrets.preferred_text_ai,
        preferred_image_ai: secrets.preferred_image_ai,
        ai_service_preferences: secrets.ai_service_preferences,
      }),
      tiktok_ads_enabled: false,
      tiktok_ads_status_label: "Em breve (aguardando TikTok Marketing API)",
      ad_accounts: adAccounts,
      default_ad_account:
        adAccounts.find((a) => a.is_default) || adAccounts[0] || null,
      campaigns,
    };
  }

  private static async syncSavedAccountsBusinessMetadata(
    companyId: string,
    remoteAccounts: Array<{
      id: string;
      business_id: string | null;
      business_name: string | null;
      account_status: number;
    }>,
    savedAccounts: AdAccountConfig[]
  ): Promise<{ savedAccounts: AdAccountConfig[]; updatedCount: number }> {
    const remoteById = new Map(
      remoteAccounts.map((r) => [normalizeAdAccountId(r.id), r])
    );

    let updatedCount = 0;
    const nextSaved: AdAccountConfig[] = [];

    for (const saved of savedAccounts) {
      const normalizedId = normalizeAdAccountId(saved.ad_account_id);
      const remote = remoteById.get(normalizedId);
      if (!remote) {
        nextSaved.push(saved);
        continue;
      }

      const needsBusinessIdUpdate =
        Boolean(remote.business_id) &&
        remote.business_id !== (saved.business_id || null);
      const needsBusinessNameUpdate =
        Boolean(remote.business_name) &&
        remote.business_name !== (saved.business_name || null);
      const needsStatusUpdate =
        remote.account_status !== (saved.account_status ?? null);

      if (
        !needsBusinessIdUpdate &&
        !needsBusinessNameUpdate &&
        !needsStatusUpdate
      ) {
        nextSaved.push(saved);
        continue;
      }

      const updated = await upsertAdAccountConfig({
        company_id: companyId,
        provider: "META",
        ad_account_id: saved.ad_account_id,
        business_id: remote.business_id ?? saved.business_id ?? null,
        business_name: remote.business_name ?? saved.business_name ?? null,
        account_status: remote.account_status,
        is_default: saved.is_default,
      });
      updatedCount += 1;
      nextSaved.push(updated);
    }

    return { savedAccounts: nextSaved, updatedCount };
  }

  static async fetchAccountsBilling(
    companyId: string
  ): Promise<Record<string, AdAccountBillingInfo>> {
    if (isDemoCompany(companyId)) {
      return getDemoAccountBilling();
    }

    const [secrets, accounts] = await Promise.all([
      getCompanySecrets(companyId),
      listAdAccountsByCompany(companyId, "META"),
    ]);

    if (!secrets.meta_access_token || accounts.length === 0) {
      return {};
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const settled = await Promise.all(
      accounts.map(async (acc) => {
        const info = await metaAds.fetchAdAccountBilling(acc.ad_account_id);
        return [acc.ad_account_id, info] as const;
      })
    );

    const out: Record<string, AdAccountBillingInfo> = {};
    for (const [accId, info] of settled) {
      out[accId] = info;
      out[normalizeAdAccountId(accId)] = info;
    }
    return out;
  }

  static async syncRemoteAdAccounts(companyId: string) {
    const [secrets, savedAccounts] = await Promise.all([
      getCompanySecrets(companyId),
      listAdAccountsByCompany(companyId, "META"),
    ]);
    if (!secrets.meta_access_token) {
      throw new Error(
        "Token da Meta não configurado nas Integrações desta empresa."
      );
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const knownAccountIds = savedAccounts.map((a) => a.ad_account_id);
    const [permissions, bmData, pageSummary] = await Promise.all([
      metaAds.checkAdsPermissions(),
      metaAds.listBusinessesWithAdAccounts(secrets.fb_page_id, knownAccountIds),
      secrets.fb_page_id
        ? metaAds.getPageSummary(secrets.fb_page_id)
        : Promise.resolve(null),
    ]);

    const { savedAccounts: refreshedSaved, updatedCount } =
      await CampaignOrchestratorService.syncSavedAccountsBusinessMetadata(
        companyId,
        bmData.accounts,
        savedAccounts
      );

    return {
      permissions,
      company_fb_page_id: secrets.fb_page_id || null,
      company_fb_page_name: pageSummary?.name || null,
      businesses: bmData.businesses,
      remote_accounts: bmData.accounts,
      saved_accounts: refreshedSaved,
      updated_bm_count: updatedCount,
      warnings: bmData.warnings,
    };
  }

  private static formatAccountPageCompatibilityError(
    accountLabel: string,
    pageId: string,
    compatibility: {
      reason: string;
      page_business_id: string | null;
      account_business_id: string | null;
    }
  ): string {
    if (compatibility.reason === "different_bm") {
      return `A conta de anúncios ${accountLabel} pertence à BM ${compatibility.account_business_id || "(outra BM)"}, diferente da BM da Página desta empresa (${pageId}${compatibility.page_business_id ? ` / BM ${compatibility.page_business_id}` : ""}), e não está vinculada em promote_pages. Conecte conta e Página na mesma BM no Meta Business Manager.`;
    }
    return `A conta de anúncios ${accountLabel} não possui a Página única desta empresa (${pageId}) em promote_pages nem pertence à mesma BM que ela. Vincule a Página e a conta na mesma BM no Meta Business Manager primeiro.`;
  }

  static async saveAdAccountSettings(input: {
    companyId: string;
    userId?: string | null;
    ad_account_id: string;
    account_name?: string;
    business_id?: string | null;
    business_name?: string | null;
    currency?: string;
    account_status?: number | null;
    is_default?: boolean;
    preferred_ai_provider?: AdsAIProviderPreference;
    cpa_maximo?: number;
    roas_minimo?: number;
    amostra_minima_cliques?: number;
    link_destino_padrao?: string | null;
    localizacao_base?: string;
    auto_pause_enabled?: boolean;
  }) {
    const secrets = await getCompanySecrets(input.companyId);
    const cleanPageId = secrets.fb_page_id?.trim() || "";
    let resolvedBusinessId = input.business_id;
    if (secrets.meta_access_token && cleanPageId) {
      const metaAds = new MetaAdsService(secrets.meta_access_token);
      const compatibility = await metaAds.validateAdAccountForPage(
        input.ad_account_id,
        cleanPageId
      );
      if (!compatibility.allowed) {
        throw new Error(
          CampaignOrchestratorService.formatAccountPageCompatibilityError(
            `(${input.ad_account_id})`,
            cleanPageId,
            compatibility
          )
        );
      }
      if (!resolvedBusinessId) {
        resolvedBusinessId =
          compatibility.matched_bm_id ||
          compatibility.account_business_id ||
          resolvedBusinessId;
      }
    }

    return upsertAdAccountConfig({
      company_id: input.companyId,
      user_id: input.userId || null,
      provider: "META",
      ad_account_id: input.ad_account_id,
      account_name: input.account_name,
      business_id: resolvedBusinessId,
      business_name: input.business_name,
      currency: input.currency,
      account_status: input.account_status,
      is_default: input.is_default,
      preferred_ai_provider: input.preferred_ai_provider,
      cpa_maximo: input.cpa_maximo,
      roas_minimo: input.roas_minimo,
      amostra_minima_cliques: input.amostra_minima_cliques,
      link_destino_padrao: input.link_destino_padrao,
      localizacao_base: input.localizacao_base,
      auto_pause_enabled: input.auto_pause_enabled,
    });
  }

  static async importBusinessAdAccounts(params: {
    companyId: string;
    userId?: string | null;
    accounts: Array<{
      ad_account_id: string;
      account_name?: string;
      currency?: string;
      account_status?: number | null;
      business_id?: string | null;
      business_name?: string | null;
    }>;
  }): Promise<AdAccountConfig[]> {
    const [existingList, secrets] = await Promise.all([
      listAdAccountsByCompany(params.companyId, "META"),
      getCompanySecrets(params.companyId),
    ]);
    const cleanPageId = secrets.fb_page_id?.trim() || "";
    const metaAdsForValidation =
      secrets.meta_access_token && cleanPageId
        ? new MetaAdsService(secrets.meta_access_token)
        : null;
    const sharedPageSummary = metaAdsForValidation
      ? await metaAdsForValidation.getPageSummary(cleanPageId)
      : null;
    const bmOwnedPagesCache = new Map<string, Promise<Set<string> | null>>();
    const bmOwnedAccountsCache = new Map<string, Promise<Set<string> | null>>();
    let hasDefault = existingList.some((a) => a.is_default);

    const savedAccounts: AdAccountConfig[] = [];
    for (const item of params.accounts) {
      const cleanId = item.ad_account_id?.trim();
      if (!cleanId) continue;
      const normalizedId = normalizeAdAccountId(cleanId);
      let matchedBmId: string | null = null;
      if (metaAdsForValidation && cleanPageId) {
        const compatibility = await metaAdsForValidation.validateAdAccountForPage(
          normalizedId,
          cleanPageId,
          {
            pageSummary: sharedPageSummary,
            bmOwnedPagesCache,
            bmOwnedAccountsCache,
          }
        );
        if (!compatibility.allowed) {
          throw new Error(
            CampaignOrchestratorService.formatAccountPageCompatibilityError(
              `${item.account_name || normalizedId}`,
              cleanPageId,
              compatibility
            )
          );
        }
        matchedBmId =
          compatibility.matched_bm_id || compatibility.account_business_id;
      }
      const existing = existingList.find(
        (a) => a.ad_account_id === normalizedId
      );
      const makeDefault = existing
        ? existing.is_default
        : !hasDefault && (item.account_status === 1 || savedAccounts.length === 0);

      const saved = await upsertAdAccountConfig({
        company_id: params.companyId,
        user_id: params.userId || null,
        provider: "META",
        ad_account_id: normalizedId,
        account_name: item.account_name?.trim() || existing?.account_name || normalizedId,
        business_id:
          item.business_id !== undefined
            ? item.business_id || matchedBmId
            : existing?.business_id || matchedBmId,
        business_name:
          item.business_name !== undefined
            ? item.business_name
            : existing?.business_name,
        currency: item.currency || existing?.currency || "BRL",
        account_status:
          item.account_status !== undefined
            ? item.account_status
            : existing?.account_status,
        is_default: makeDefault,
      });

      if (saved.is_default) hasDefault = true;
      savedAccounts.push(saved);
    }
    return savedAccounts;
  }

  static async setDefaultAdAccount(
    companyId: string,
    accountRowId: string,
    userId?: string | null
  ) {
    return setDefaultAdAccount(companyId, accountRowId, userId);
  }

  static async deleteAdAccount(
    companyId: string,
    accountRowId: string,
    userId?: string | null
  ) {
    return deleteAdAccountConfig(companyId, accountRowId, userId);
  }

  static async previewCampaignPlan(params: {
    companyId: string;
    postId: string;
    creatives?: CreativePostInput[];
    channel: AdChannel;
    userPrompt: string;
    adAccountId?: string | null;
    aiProvider?: AdsAIProviderPreference;
    currentConfig?: Partial<ParsedCampaignPlan>;
  }) {
    if (params.channel === "TIKTOK") {
      throw new Error(
        "TikTok Ads em breve — bloqueado por feature flag até aprovação da TikTok Marketing API."
      );
    }

    const [company, secrets, allAccounts, defaultAccount, posts] =
      await Promise.all([
        getCompanyById(params.companyId),
        getCompanySecrets(params.companyId),
        listAdAccountsByCompany(params.companyId, "META"),
        getDefaultAdAccount(params.companyId, "META"),
        listPostsHistory(params.companyId, 120),
      ]);

    const creativeItems =
      Array.isArray(params.creatives) && params.creatives.length > 0
        ? params.creatives
        : [{ postId: params.postId }];
    const primaryPostId = creativeItems[0]?.postId || params.postId;
    const post = posts.find((p) => p.id === primaryPostId) || posts.find((p) => p.id === params.postId);
    if (!post) {
      throw new Error("Post orgânico não encontrado.");
    }

    const primaryHeadline =
      creativeItems[0]?.headline?.trim() || post.headline;
    const primaryCaption =
      creativeItems[0]?.primaryText?.trim() || buildPostFullPrimaryText(post);

    const uniqueHeadlines = new Set<string>();
    const creativesSummary = creativeItems
      .map((item, idx) => {
        const dbPost = posts.find((p) => p.id === item.postId);
        const h = item.headline?.trim() || dbPost?.headline || "(sem título)";
        uniqueHeadlines.add(h.toLowerCase());
        const cap = (
          item.primaryText?.trim() ||
          buildPostFullPrimaryText(dbPost)
        )
          .replace(/\s+/g, " ")
          .slice(0, 320);
        const tags = (dbPost?.content_json?.hashtags || "").trim();
        return `- Anúncio #${idx + 1}: Título "${h}" | Texto: "${cap}"${
          tags ? ` | Hashtags: ${tags}` : ""
        }`;
      })
      .join("\n");

    const requestedAccId = params.adAccountId
      ? normalizeAdAccountId(params.adAccountId)
      : "";
    const selectedAccount =
      (requestedAccId
        ? allAccounts.find((a) => a.ad_account_id === requestedAccId)
        : null) || defaultAccount;

    const parserPref = resolveCompanyAIServicePreferences({
      preferred_text_ai: secrets.preferred_text_ai,
      preferred_image_ai: secrets.preferred_image_ai,
      ai_service_preferences: secrets.ai_service_preferences,
    }).ads_parser;

    const effectiveAI: AdsAIProviderPreference =
      params.aiProvider && params.aiProvider !== "AUTO"
        ? params.aiProvider
        : toLegacyTextProvider(parserPref.provider);

    return CampaignLauncherService.parseCampaignPromptWithAI({
      companyName: company?.name || "Empresa",
      userPrompt: params.userPrompt,
      postHeadline: primaryHeadline,
      postCaption: primaryCaption,
      creativesSummary,
      creativesMeta: {
        count: creativeItems.length,
        uniqueHeadlinesCount: uniqueHeadlines.size,
      },
      currentConfig: params.currentConfig,
      adAccount: selectedAccount,
      channel: params.channel,
      aiProvider: effectiveAI,
      preferredModel:
        effectiveAI === toLegacyTextProvider(parserPref.provider)
          ? parserPref.model
          : null,
      keys: {
        gemini: secrets.gemini_api_key,
        openai: secrets.openai_api_key,
        anthropic: secrets.anthropic_api_key,
      },
    });
  }

  static async launchCampaign(
    params: Parameters<typeof CampaignLauncherService.launchFromExistingPost>[0]
  ) {
    return CampaignLauncherService.launchFromExistingPost(params);
  }

  static async toggleCampaignStatus(params: {
    companyId: string;
    campaignId: string;
    status: "ACTIVE" | "PAUSED" | "ARCHIVED";
    userId?: string | null;
  }) {
    const [secrets, campaign] = await Promise.all([
      getCompanySecrets(params.companyId),
      getAdCampaignById(params.campaignId, params.companyId),
    ]);

    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (!secrets.meta_access_token) {
      throw new Error("Token Meta não configurado.");
    }
    if (!campaign.meta_campaign_id) {
      throw new Error(
        "Campanha sem meta_campaign_id criado na Meta Ads (status atual: ERROR)."
      );
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    await metaAds.toggleEntityStatus(campaign.meta_campaign_id, params.status);

    if (campaign.meta_adset_id && params.status !== "ARCHIVED") {
      await metaAds
        .toggleEntityStatus(campaign.meta_adset_id, params.status)
        .catch(() => null);
    }

    const childAds = await listAdCampaignAdsByCompany(
      params.companyId,
      campaign.id
    );
    const adsetIdsToToggle = new Set<string>();
    if (campaign.meta_adset_id) adsetIdsToToggle.add(campaign.meta_adset_id);
    for (const ch of childAds) {
      if (ch.meta_adset_id) adsetIdsToToggle.add(ch.meta_adset_id);
    }
    if (params.status !== "ARCHIVED") {
      for (const setId of adsetIdsToToggle) {
        if (setId !== campaign.meta_adset_id) {
          await metaAds.toggleEntityStatus(setId, params.status).catch(() => null);
        }
      }
    }

    if (childAds.length > 0 && params.status !== "ARCHIVED") {
      for (const ch of childAds) {
        if (ch.meta_ad_id && ch.status !== "ARCHIVED" && ch.status !== "ERROR") {
          await metaAds
            .toggleEntityStatus(ch.meta_ad_id, params.status)
            .catch(() => null);
          await updateAdCampaignAdRecord(ch.id, { status: params.status });
        }
      }
    } else if (campaign.meta_ad_id && params.status !== "ARCHIVED") {
      await metaAds
        .toggleEntityStatus(campaign.meta_ad_id, params.status)
        .catch(() => null);
    }

    const currentInsights = campaign.last_insights_json || {};
    const syncedAdsets =
      params.status !== "ARCHIVED" &&
      Array.isArray(currentInsights.adsets) &&
      currentInsights.adsets.length > 0
        ? currentInsights.adsets.map((s) => ({
            ...s,
            status: params.status,
          }))
        : currentInsights.adsets;

    const updated = await updateAdCampaignRecord(campaign.id, {
      status: params.status,
      ...(syncedAdsets ? { last_insights_json: { ...currentInsights, adsets: syncedAdsets } } : {}),
    });

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: `AD_CAMPAIGN_STATUS_${params.status}`,
      details_json: {
        ad_campaign_id: campaign.id,
        meta_campaign_id: campaign.meta_campaign_id,
      },
    });

    return updated;
  }

  static async toggleAdStatus(params: {
    companyId: string;
    adId: string;
    status: "ACTIVE" | "PAUSED" | "ARCHIVED";
    userId?: string | null;
  }) {
    const secrets = await getCompanySecrets(params.companyId);
    if (!secrets.meta_access_token) {
      throw new Error("Token Meta não configurado.");
    }

    if (params.adId.startsWith("legacy_")) {
      const legacyCmpId = params.adId.slice("legacy_".length);
      const cmp = await getAdCampaignById(legacyCmpId, params.companyId);
      if (!cmp || !cmp.meta_ad_id) {
        throw new Error("Anúncio não encontrado para esta campanha.");
      }
      const metaAds = new MetaAdsService(secrets.meta_access_token);
      await metaAds.toggleEntityStatus(cmp.meta_ad_id, params.status);
      return { id: params.adId, status: params.status };
    }

    const adRecord = await getAdCampaignAdById(params.adId, params.companyId);
    if (!adRecord) {
      throw new Error("Anúncio não encontrado para esta empresa.");
    }
    if (!adRecord.meta_ad_id) {
      throw new Error("Este anúncio não possui meta_ad_id válido na Meta.");
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    await metaAds.toggleEntityStatus(adRecord.meta_ad_id, params.status);
    const updated = await updateAdCampaignAdRecord(adRecord.id, {
      status: params.status,
    });

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: `AD_CREATIVE_STATUS_${params.status}`,
      details_json: {
        ad_campaign_ad_id: adRecord.id,
        campaign_id: adRecord.campaign_id,
        meta_ad_id: adRecord.meta_ad_id,
      },
    });

    return updated;
  }

  static async addCreativesToCampaign(params: {
    companyId: string;
    campaignId: string;
    adsetId?: string | null;
    adsetName?: string | null;
    creatives: CreativePostInput[];
    userId?: string | null;
  }): Promise<{
    addedAds: AdCampaignAdRecord[];
    failedCount: number;
    stepsLog: string[];
  }> {
    const [secrets, campaign, existingAds, posts, accounts] =
      await Promise.all([
        getCompanySecrets(params.companyId),
        getAdCampaignById(params.campaignId, params.companyId),
        listAdCampaignAdsByCompany(params.companyId, params.campaignId),
        listPostsHistory(params.companyId, 150),
        listAdAccountsByCompany(params.companyId, "META"),
      ]);

    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (campaign.provider !== "META") {
      throw new Error("Adição de múltiplos criativos suportada apenas no Meta Ads.");
    }
    const requestedAdsetId = params.adsetId?.trim() || "";
    const targetAdsetId =
      (requestedAdsetId && requestedAdsetId !== "__default__"
        ? requestedAdsetId
        : "") ||
      campaign.meta_adset_id ||
      existingAds.find((a) => Boolean(a.meta_adset_id))?.meta_adset_id ||
      "";
    if (!targetAdsetId) {
      throw new Error(
        "Esta campanha não possui Conjunto de Anúncios (meta_adset_id) selecionado ou criado na Meta."
      );
    }
    if (campaign.status === "ARCHIVED") {
      throw new Error("Não é possível adicionar criativos a uma campanha arquivada.");
    }
    if (!secrets.meta_access_token || !secrets.fb_page_id) {
      throw new Error(
        "Token da Meta ou Página do Facebook (fb_page_id) não configurados."
      );
    }

    const seen = new Set<string>();
    const selectedEntries: Array<{
      post: (typeof posts)[number];
      input: CreativePostInput;
    }> = [];

    for (const item of params.creatives || []) {
      const pid = String(item.postId || "").trim();
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const found = posts.find((p) => p.id === pid);
      if (!found) {
        throw new Error(`Post (${pid}) não encontrado.`);
      }
      if (!found.fb_post_id && !found.ig_post_id && !found.image_urls_json?.[0]) {
        throw new Error(
          `Post "${found.headline}" não possui publicação nem imagem válida para Meta Ads.`
        );
      }
      selectedEntries.push({ post: found, input: item });
      if (selectedEntries.length >= 10) break;
    }

    if (selectedEntries.length === 0) {
      throw new Error("Selecione pelo menos 1 post publicado para adicionar.");
    }

    const defaultsRaw = (campaign.targeting_json?._creative_defaults || {}) as {
      destination_url?: string | null;
      pixel_id?: string | null;
      url_tags?: string | null;
      welcome_greeting?: string | null;
      welcome_autofill?: string | null;
    };
    const accountCfg = accounts.find(
      (a) => a.ad_account_id === campaign.ad_account_id
    );
    const destinationUrl =
      defaultsRaw.destination_url || accountCfg?.link_destino_padrao || null;

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const stepsLog: string[] = [];
    const addedAds: AdCampaignAdRecord[] = [];
    let failedCount = 0;

    for (let i = 0; i < selectedEntries.length; i += 1) {
      const { post, input } = selectedEntries[i];
      const adResult = await metaAds.createAdInAdSet({
        adAccountId: campaign.ad_account_id,
        adsetId: targetAdsetId,
        campaignName: campaign.name,
        objective: normalizeObjective(campaign.objective),
        destinationType: campaign.destination_type,
        fbPageId: secrets.fb_page_id,
        igUserId: secrets.ig_user_id,
        destinationUrl,
        pixelId: defaultsRaw.pixel_id ?? null,
        urlTags: defaultsRaw.url_tags ?? null,
        itemIndex: existingAds.length + 1 + i,
        item: {
          postId: post.id,
          fbPostId: post.fb_post_id,
          igMediaId: post.ig_post_id,
          postImageUrl: post.image_urls_json?.[0] || null,
          postStoryImageUrl:
            post.story_image_urls_json?.[0] ||
            post.content_json?.story_image_urls?.[0] ||
            null,
          postHeadline: input.headline?.trim() || post.headline,
          postCaption:
            input.primaryText?.trim() || buildPostFullPrimaryText(post),
          welcomeGreeting: defaultsRaw.welcome_greeting ?? null,
          welcomeAutofill: resolveWelcomeAutofillForAd(
            defaultsRaw.welcome_autofill,
            input.headline?.trim() || post.headline
          ),
        },
      });
      stepsLog.push(...adResult.stepsLog);
      if (adResult.status === "ERROR") failedCount += 1;

      const matchedAdsetSummary = (campaign.last_insights_json?.adsets || []).find(
        (s) => s.meta_adset_id === targetAdsetId
      );
      const matchedExistingAd = existingAds.find(
        (a) => a.meta_adset_id === targetAdsetId && Boolean(a.adset_name?.trim())
      );
      const targetAdsetName =
        params.adsetName?.trim() ||
        matchedAdsetSummary?.name?.trim() ||
        matchedExistingAd?.adset_name?.trim() ||
        (typeof (campaign.targeting_json as Record<string, unknown>)?._adset_name ===
          "string" &&
        (
          (campaign.targeting_json as Record<string, unknown>)
            ._adset_name as string
        ).trim()
          ? (
              (campaign.targeting_json as Record<string, unknown>)
                ._adset_name as string
            ).trim()
          : `${campaign.name} — AdSet`);

      const savedAd = await createAdCampaignAdRecord({
        campaign_id: campaign.id,
        company_id: params.companyId,
        post_id: adResult.postId,
        ad_name: adResult.adName,
        headline: adResult.headline,
        primary_text: adResult.primaryText,
        image_url: adResult.imageUrl,
        story_image_url: adResult.storyImageUrl,
        source_story_id: adResult.sourceStoryId || null,
        meta_creative_id: adResult.creativeId,
        meta_ad_id: adResult.adId,
        meta_adset_id: targetAdsetId,
        adset_name: targetAdsetName,
        status: adResult.status === "ERROR" ? "ERROR" : "PAUSED",
        error_message: adResult.errorMessage || null,
      });
      addedAds.push(savedAd);

      if (!campaign.meta_ad_id && adResult.adId) {
        await updateAdCampaignRecord(campaign.id, {
          meta_ad_id: adResult.adId,
          meta_creative_id: adResult.creativeId,
        });
      }
    }

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CAMPAIGN_CREATIVES_ADDED",
      details_json: {
        ad_campaign_id: campaign.id,
        added_count: addedAds.length,
        failed_count: failedCount,
      },
    });

    return { addedAds, failedCount, stepsLog };
  }

  static async getCampaignEditDetails(companyId: string, campaignId: string) {
    const [secrets, campaign] = await Promise.all([
      getCompanySecrets(companyId),
      getAdCampaignById(campaignId, companyId),
    ]);
    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }

    let adsetDetails: Awaited<
      ReturnType<MetaAdsService["fetchAdSetDetails"]>
    > | null = null;
    if (
      campaign.provider === "META" &&
      campaign.meta_adset_id &&
      secrets.meta_access_token
    ) {
      const metaAds = new MetaAdsService(secrets.meta_access_token);
      adsetDetails = await metaAds
        .fetchAdSetDetails(campaign.meta_adset_id)
        .catch(() => null);
    }

    const dbTargeting = (campaign.targeting_json || {}) as Record<
      string,
      unknown
    >;
    const liveTargeting = (adsetDetails?.targeting || dbTargeting) as Record<
      string,
      unknown
    >;
    const geo = (liveTargeting.geo_locations || {}) as {
      countries?: string[];
      cities?: Array<{ key?: string; radius?: number }>;
      regions?: Array<{ key?: string }>;
      neighborhoods?: Array<{ key?: string }>;
      subcities?: Array<{ key?: string }>;
      zips?: Array<{ key?: string }>;
      custom_locations?: Array<{
        latitude?: number;
        longitude?: number;
        radius?: number;
        name?: string;
      }>;
    };

    const storedLabel =
      typeof dbTargeting._location_label === "string"
        ? dbTargeting._location_label.trim()
        : "";
    let locationSummary = storedLabel;
    let locationRadiusKm = 20;

    if (geo.custom_locations?.length) {
      const pin = geo.custom_locations[0];
      locationRadiusKm = Number(pin.radius || 5);
      const isGenericStored =
        !locationSummary || /^bra[sz]il/i.test(locationSummary);
      if (isGenericStored) {
        let friendlyName = pin.name?.trim() || "";
        if (
          !friendlyName &&
          typeof pin.latitude === "number" &&
          typeof pin.longitude === "number"
        ) {
          try {
            const revRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${pin.latitude}&lon=${pin.longitude}&zoom=14&accept-language=pt-BR`,
              {
                headers: { "User-Agent": "SocialPilotFlow/1.0" },
                signal: AbortSignal.timeout(2500),
              }
            );
            if (revRes.ok) {
              const revData = (await revRes.json()) as {
                address?: {
                  suburb?: string;
                  neighbourhood?: string;
                  city?: string;
                  town?: string;
                  municipality?: string;
                  state?: string;
                };
              };
              const addr = revData.address;
              const neigh = addr?.suburb || addr?.neighbourhood || "";
              const city = addr?.city || addr?.town || addr?.municipality || "";
              friendlyName = [neigh, city, addr?.state]
                .filter(Boolean)
                .slice(0, 2)
                .join(", ");
            }
          } catch {
            // fallback para nome genérico abaixo
          }
        }
        locationSummary = friendlyName
          ? `${friendlyName} (Raio ${locationRadiusKm} km)`
          : `Pino no mapa (Raio ${locationRadiusKm} km)`;
      }
    } else if (geo.cities?.length) {
      locationRadiusKm = Number(geo.cities[0].radius || 20);
      if (!locationSummary || /^bra[sz]il/i.test(locationSummary)) {
        locationSummary = `Cidade selecionada (Raio ${locationRadiusKm} km)`;
      }
    } else if (geo.neighborhoods?.length && !locationSummary) {
      locationSummary = `Bairro (ID ${geo.neighborhoods[0].key || "—"})`;
    } else if (geo.subcities?.length && !locationSummary) {
      locationSummary = `Sub-região (ID ${geo.subcities[0].key || "—"})`;
    } else if (geo.zips?.length && !locationSummary) {
      locationSummary = `CEP (${geo.zips[0].key || "—"})`;
    } else if (geo.regions?.length && !locationSummary) {
      locationSummary = `Estado (ID ${geo.regions[0].key || "—"})`;
    } else if (geo.countries?.length) {
      locationSummary = geo.countries.includes("BR")
        ? "Brasil (Todo o país)"
        : `País: ${geo.countries.join(", ")}`;
    }

    const startTime =
      adsetDetails?.start_time ||
      (typeof dbTargeting._start_time === "string"
        ? dbTargeting._start_time
        : null);
    const endTime =
      adsetDetails?.end_time ||
      (typeof dbTargeting._end_time === "string" ? dbTargeting._end_time : null);
    const noEndDate = adsetDetails
      ? !adsetDetails.end_time
      : typeof dbTargeting._no_end_date === "boolean"
        ? dbTargeting._no_end_date
        : !endTime;

    const canEditStartTime = canEditMetaAdSetStartTime(startTime);

    return {
      campaign_name: campaign.name,
      adset_name:
        adsetDetails?.name ||
        (typeof dbTargeting._adset_name === "string"
          ? dbTargeting._adset_name
          : `${campaign.name} — AdSet`),
      daily_budget_cents:
        adsetDetails?.daily_budget_cents ?? campaign.daily_budget_cents,
      currency: campaign.currency,
      age_min: Number(liveTargeting.age_min ?? 22),
      age_max: Number(liveTargeting.age_max ?? 55),
      genders: Array.isArray(liveTargeting.genders)
        ? (liveTargeting.genders as Array<1 | 2>)
        : [],
      location_summary: locationSummary || "Brasil",
      location_radius_km: locationRadiusKm,
      start_time: startTime,
      can_edit_start_time: canEditStartTime,
      end_time: endTime,
      no_end_date: noEndDate,
    };
  }

  static async updateCampaignDetails(params: {
    companyId: string;
    campaignId: string;
    name?: string;
    adsetName?: string;
    dailyBudgetCents?: number;
    audienceChanged?: boolean;
    ageMin?: number;
    ageMax?: number;
    genders?: Array<1 | 2>;
    locationQuery?: string;
    locationRadiusKm?: number;
    selectedLocation?: AdGeoLocationSelection | null;
    scheduleChanged?: boolean;
    startTimeChanged?: boolean;
    startTime?: string | null;
    endTime?: string | null;
    noEndDate?: boolean;
    adNames?: Array<{ id: string; adName: string }>;
    userId?: string | null;
  }) {
    const [secrets, campaign, existingAds] = await Promise.all([
      getCompanySecrets(params.companyId),
      getAdCampaignById(params.campaignId, params.companyId),
      listAdCampaignAdsByCompany(params.companyId, params.campaignId),
    ]);

    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (campaign.provider !== "META") {
      throw new Error("Edição direta suportada apenas para campanhas Meta Ads.");
    }
    if (!campaign.meta_campaign_id) {
      throw new Error("Campanha sem meta_campaign_id criado na Meta Ads.");
    }
    if (campaign.status === "ARCHIVED" || campaign.status === "ERROR") {
      throw new Error(
        "Não é possível editar uma campanha com status ERROR ou ARCHIVED."
      );
    }
    if (!secrets.meta_access_token) {
      throw new Error("Token Meta não configurado.");
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const dbPatch: Partial<{
      name: string;
      daily_budget_cents: number;
      targeting_json: Record<string, unknown>;
    }> = {};
    const nextTargetingJson: Record<string, unknown> = {
      ...(campaign.targeting_json || {}),
    };

    const nextName = params.name?.trim();
    if (nextName && nextName !== campaign.name) {
      await metaAds.updateCampaignFields(campaign.meta_campaign_id, {
        name: nextName,
      });
      dbPatch.name = nextName;
    }

    const nextBudget =
      params.dailyBudgetCents !== undefined &&
      Number.isFinite(params.dailyBudgetCents)
        ? Math.round(params.dailyBudgetCents)
        : undefined;
    const nextAdsetName = params.adsetName?.trim();

    const adsetUpdate: {
      name?: string;
      dailyBudgetCents?: number;
      currency?: string;
      targeting?: Record<string, unknown>;
      startTime?: string | null;
      endTime?: string | null;
      noEndDate?: boolean;
    } = {};

    if (nextAdsetName) {
      const prevAdsetName =
        typeof nextTargetingJson._adset_name === "string"
          ? nextTargetingJson._adset_name
          : "";
      if (nextAdsetName !== prevAdsetName) {
        adsetUpdate.name = nextAdsetName;
        nextTargetingJson._adset_name = nextAdsetName;
      }
    }

    if (nextBudget !== undefined && nextBudget !== campaign.daily_budget_cents) {
      adsetUpdate.dailyBudgetCents = nextBudget;
      adsetUpdate.currency = campaign.currency;
      dbPatch.daily_budget_cents = nextBudget;
    }

    let liveAdsetDetails: Awaited<
      ReturnType<MetaAdsService["fetchAdSetDetails"]>
    > | undefined;

    if (params.audienceChanged) {
      liveAdsetDetails = campaign.meta_adset_id
        ? await metaAds.fetchAdSetDetails(campaign.meta_adset_id).catch(() => null)
        : null;
      const baseMetaTargeting: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(
        liveAdsetDetails?.targeting || campaign.targeting_json || {}
      )) {
        if (!k.startsWith("_")) {
          baseMetaTargeting[k] = v;
        }
      }

      const ageMin = Math.max(
        18,
        Math.min(
          65,
          Math.round(
            params.ageMin ?? Number(baseMetaTargeting.age_min ?? 22)
          )
        )
      );
      const ageMax = Math.max(
        ageMin,
        Math.min(
          65,
          Math.round(
            params.ageMax ?? Number(baseMetaTargeting.age_max ?? 55)
          )
        )
      );
      baseMetaTargeting.age_min = ageMin;
      baseMetaTargeting.age_max = ageMax;

      if (params.genders !== undefined) {
        if (params.genders.length > 0) {
          baseMetaTargeting.genders = params.genders;
        } else {
          delete baseMetaTargeting.genders;
        }
      }

      if (params.selectedLocation || params.locationQuery?.trim()) {
        const geoPlan: ParsedCampaignPlan = {
          name: campaign.name,
          objective: normalizeObjective(campaign.objective),
          optimization_goal: campaign.optimization_goal,
          destination_type: campaign.destination_type ?? null,
          daily_budget_cents: campaign.daily_budget_cents,
          duration_days: campaign.duration_days ?? null,
          location_query: params.locationQuery?.trim() || "Brasil",
          location_radius_km: params.locationRadiusKm ?? 20,
          selected_location: params.selectedLocation ?? null,
          age_min: ageMin,
          age_max: ageMax,
          genders: params.genders ?? [],
          destination_url: null,
          reasoning: "",
          parser_provider: "manual_edit",
        };
        const resolvedGeo = await CampaignLauncherService.resolveGeoTargeting(
          metaAds,
          geoPlan
        );
        if (resolvedGeo.geo_locations) {
          baseMetaTargeting.geo_locations = resolvedGeo.geo_locations;
        }
        nextTargetingJson._location_label =
          params.selectedLocation?.type === "country"
            ? "Brasil (Todo o país)"
            : params.selectedLocation?.label ||
              params.locationQuery?.trim() ||
              "Brasil (Todo o país)";
      }

      adsetUpdate.targeting = baseMetaTargeting;
      for (const [k, v] of Object.entries(baseMetaTargeting)) {
        nextTargetingJson[k] = v;
      }
      if (!baseMetaTargeting.genders) {
        delete nextTargetingJson.genders;
      }
    }

    if (params.scheduleChanged) {
      if (liveAdsetDetails === undefined && campaign.meta_adset_id) {
        liveAdsetDetails = await metaAds
          .fetchAdSetDetails(campaign.meta_adset_id)
          .catch(() => null);
      }
      const existingStartTime =
        liveAdsetDetails?.start_time ||
        (typeof campaign.targeting_json?._start_time === "string"
          ? campaign.targeting_json._start_time
          : null);
      const canEditStart = canEditMetaAdSetStartTime(existingStartTime);
      const wantsStartChange = Boolean(
        params.startTime &&
          (params.startTimeChanged === true ||
            (params.startTimeChanged === undefined &&
              isStartTimeDifferent(existingStartTime, params.startTime)))
      );

      let effectiveStartMs = existingStartTime
        ? new Date(existingStartTime).getTime()
        : NaN;

      if (wantsStartChange && params.startTime) {
        if (!canEditStart) {
          if (params.startTimeChanged === true) {
            throw new Error(
              "A Meta não permite alterar a data de início de um conjunto que já começou (mesmo pausado). Você pode alterar a data de término ou criar/duplicar o conjunto para agendar outro início."
            );
          }
        } else {
          const startDate = new Date(params.startTime);
          if (
            Number.isNaN(startDate.getTime()) ||
            startDate.getTime() <= Date.now() + 60_000
          ) {
            throw new Error(
              "A nova data/hora de início precisa estar no futuro."
            );
          }
          adsetUpdate.startTime = params.startTime;
          nextTargetingJson._start_time = params.startTime;
          effectiveStartMs = startDate.getTime();
        }
      }

      if (params.noEndDate) {
        adsetUpdate.noEndDate = true;
        nextTargetingJson._no_end_date = true;
        nextTargetingJson._end_time = null;
      } else {
        adsetUpdate.noEndDate = false;
        nextTargetingJson._no_end_date = false;
        if (params.endTime !== undefined) {
          if (params.endTime) {
            const endDate = new Date(params.endTime);
            if (Number.isNaN(endDate.getTime())) {
              throw new Error("Data/hora de término inválida.");
            }
            if (endDate.getTime() <= Date.now() + 60_000) {
              throw new Error(
                "A data/hora de término deve estar no futuro em relação ao horário atual."
              );
            }
            if (
              Number.isFinite(effectiveStartMs) &&
              endDate.getTime() <= effectiveStartMs + 60_000
            ) {
              throw new Error(
                "A data/hora de término deve ser posterior à data/hora de início."
              );
            }
          }
          adsetUpdate.endTime = params.endTime;
          nextTargetingJson._end_time = params.endTime;
        }
      }
    }

    if (Object.keys(adsetUpdate).length > 0) {
      if (!campaign.meta_adset_id) {
        throw new Error(
          "Campanha sem Conjunto de Anúncios (meta_adset_id) para editar."
        );
      }
      await metaAds.updateAdSetFields(campaign.meta_adset_id, adsetUpdate);
      dbPatch.targeting_json = nextTargetingJson;
    }

    let adsRenamed = 0;
    if (Array.isArray(params.adNames) && params.adNames.length > 0) {
      for (const entry of params.adNames) {
        const cleanAdName = entry.adName?.trim().slice(0, 120);
        if (!cleanAdName) continue;
        if (entry.id.startsWith("legacy_")) {
          if (campaign.meta_ad_id && cleanAdName !== campaign.name) {
            await metaAds.updateAdFields(campaign.meta_ad_id, {
              name: cleanAdName,
            });
            await createAdCampaignAdRecord({
              campaign_id: campaign.id,
              company_id: params.companyId,
              post_id: campaign.post_id || null,
              ad_name: cleanAdName,
              headline: campaign.name,
              primary_text: campaign.user_prompt || "",
              source_story_id: campaign.source_story_id || null,
              meta_creative_id: campaign.meta_creative_id || null,
              meta_ad_id: campaign.meta_ad_id,
              status:
                campaign.status === "ACTIVE" || campaign.status === "PAUSED"
                  ? campaign.status
                  : "PAUSED",
            });
            adsRenamed += 1;
          }
          continue;
        }

        const existing = existingAds.find((a) => a.id === entry.id);
        if (
          existing &&
          existing.meta_ad_id &&
          cleanAdName !== existing.ad_name
        ) {
          await metaAds.updateAdFields(existing.meta_ad_id, {
            name: cleanAdName,
          });
          await updateAdCampaignAdRecord(existing.id, { ad_name: cleanAdName });
          adsRenamed += 1;
        }
      }
    }

    if (Object.keys(dbPatch).length === 0 && adsRenamed === 0) {
      return campaign;
    }

    const updated =
      Object.keys(dbPatch).length > 0
        ? await updateAdCampaignRecord(campaign.id, dbPatch)
        : campaign;

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CAMPAIGN_UPDATED",
      details_json: {
        ad_campaign_id: campaign.id,
        meta_campaign_id: campaign.meta_campaign_id,
        updated_fields: Object.keys(dbPatch),
        audience_changed: Boolean(params.audienceChanged),
        schedule_changed: Boolean(params.scheduleChanged),
        ads_renamed: adsRenamed,
      },
    });

    return updated;
  }

  /**
   * Escala o orçamento diário em +percent% (padrão +20%) diretamente na Meta Ads API
   * (suportando tanto orçamento no Conjunto/ABO quanto orçamento na Campanha/CBO).
   */
  static async scaleBudgetByPercent(params: {
    companyId: string;
    campaignId: string;
    metaAdsetId?: string | null;
    focusAdId?: string | null;
    pauseSiblingAds?: boolean;
    percent?: number;
    userId?: string | null;
  }): Promise<{
    campaign: AdCampaignRecord;
    previousBudgetCents: number;
    newBudgetCents: number;
    scope: "ADSET" | "CAMPAIGN";
    pausedSiblingsCount: number;
  }> {
    const [secrets, campaign, existingAds] = await Promise.all([
      getCompanySecrets(params.companyId),
      getAdCampaignById(params.campaignId, params.companyId),
      listAdCampaignAdsByCompany(params.companyId, params.campaignId),
    ]);

    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (campaign.provider !== "META" || !campaign.meta_campaign_id) {
      throw new Error("Escala direta disponível apenas para campanhas Meta Ads ativas/pausadas.");
    }
    if (campaign.status === "ARCHIVED" || campaign.status === "ERROR") {
      throw new Error("Não é possível escalar uma campanha arquivada ou com erro.");
    }
    if (!secrets.meta_access_token) {
      throw new Error("Token Meta não configurado.");
    }

    const percent =
      params.percent !== undefined && Number.isFinite(params.percent)
        ? Math.max(1, Math.min(500, Math.round(params.percent)))
        : 20;

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const targetAdsetId =
      params.metaAdsetId && params.metaAdsetId !== "__default__"
        ? params.metaAdsetId.trim()
        : campaign.meta_adset_id?.trim() || null;

    let scope: "ADSET" | "CAMPAIGN" = "ADSET";
    let previousBudgetCents = 0;

    if (targetAdsetId) {
      const adsetLive = await metaAds.fetchAdSetDetails(targetAdsetId).catch(() => null);
      if (adsetLive?.daily_budget_cents && adsetLive.daily_budget_cents > 0) {
        previousBudgetCents = adsetLive.daily_budget_cents;
        scope = "ADSET";
      }
    }

    if (previousBudgetCents <= 0) {
      const campLive = await metaAds
        .fetchCampaignBudget(campaign.meta_campaign_id)
        .catch(() => null);
      if (campLive?.daily_budget_cents && campLive.daily_budget_cents > 0) {
        previousBudgetCents = campLive.daily_budget_cents;
        scope = "CAMPAIGN";
      }
    }

    if (previousBudgetCents <= 0 && campaign.daily_budget_cents > 0) {
      previousBudgetCents = campaign.daily_budget_cents;
      scope = targetAdsetId ? "ADSET" : "CAMPAIGN";
    }

    if (previousBudgetCents <= 0) {
      throw new Error(
        "Esta campanha pode estar usando Orçamento Vitalício (Lifetime Budget). Ajuste manualmente pelo Gerenciador de Anúncios da Meta."
      );
    }

    const newBudgetCents = Math.max(
      previousBudgetCents + 100,
      Math.round(previousBudgetCents * (1 + percent / 100))
    );

    if (scope === "ADSET" && targetAdsetId) {
      await metaAds.updateAdSetFields(targetAdsetId, {
        dailyBudgetCents: newBudgetCents,
        currency: campaign.currency,
      });
    } else {
      await metaAds.updateCampaignFields(campaign.meta_campaign_id, {
        dailyBudgetCents: newBudgetCents,
        currency: campaign.currency,
      });
    }

    const shouldUpdateCampaignBudget =
      scope === "CAMPAIGN" ||
      !targetAdsetId ||
      targetAdsetId === campaign.meta_adset_id;

    const updated = shouldUpdateCampaignBudget
      ? await updateAdCampaignRecord(campaign.id, {
          daily_budget_cents: newBudgetCents,
        })
      : campaign;

    let pausedSiblingsCount = 0;
    if (params.pauseSiblingAds && params.focusAdId) {
      const siblingAds = existingAds.filter((a) => {
        if (a.id === params.focusAdId) return false;
        if (a.status !== "ACTIVE" || !a.meta_ad_id) return false;
        if (targetAdsetId && a.meta_adset_id) {
          return a.meta_adset_id === targetAdsetId;
        }
        return true;
      });
      for (const sib of siblingAds) {
        if (!sib.meta_ad_id) continue;
        try {
          await metaAds.toggleEntityStatus(sib.meta_ad_id, "PAUSED");
          await updateAdCampaignAdRecord(sib.id, { status: "PAUSED" });
          pausedSiblingsCount += 1;
        } catch {
          // Segue tentando pausar os demais anúncios irmãos sem abortar a escala já aplicada
        }
      }
    }

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "ADS_BUDGET_SCALED",
      details_json: {
        ad_campaign_id: campaign.id,
        meta_campaign_id: campaign.meta_campaign_id,
        meta_adset_id: targetAdsetId,
        focus_ad_id: params.focusAdId || null,
        paused_siblings_count: pausedSiblingsCount,
        scope,
        percent,
        previous_budget_cents: previousBudgetCents,
        new_budget_cents: newBudgetCents,
      },
    });

    return {
      campaign: updated || campaign,
      previousBudgetCents,
      newBudgetCents,
      scope,
      pausedSiblingsCount,
    };
  }

  static async updateAdDetails(params: {
    companyId: string;
    adId: string;
    adName?: string;
    headline?: string;
    primaryText?: string;
    userId?: string | null;
  }) {
    const secrets = await getCompanySecrets(params.companyId);
    if (!secrets.meta_access_token || !secrets.fb_page_id) {
      throw new Error(
        "Token da Meta ou Página do Facebook (fb_page_id) não configurados."
      );
    }

    const isLegacy = params.adId.startsWith("legacy_");
    let adRecord = isLegacy
      ? null
      : await getAdCampaignAdById(params.adId, params.companyId);
    const campaignId = isLegacy
      ? params.adId.slice("legacy_".length)
      : adRecord?.campaign_id || "";

    const campaign = campaignId
      ? await getAdCampaignById(campaignId, params.companyId)
      : null;
    if (!campaign) {
      throw new Error("Campanha vinculada ao anúncio não encontrada.");
    }

    const targetMetaAdId = isLegacy
      ? campaign.meta_ad_id || ""
      : adRecord?.meta_ad_id || "";
    if (!targetMetaAdId) {
      throw new Error("Este anúncio não possui meta_ad_id válido na Meta.");
    }

    const posts = await listPostsHistory(params.companyId, 150);
    const linkedPost =
      posts.find((p) => p.id === (adRecord?.post_id || campaign.post_id)) ||
      null;

    const currentAdName = adRecord?.ad_name || campaign.name;
    const currentHeadline =
      adRecord?.headline || linkedPost?.headline || campaign.name;
    const currentPrimaryText =
      adRecord?.primary_text ||
      buildPostFullPrimaryText(linkedPost) ||
      campaign.user_prompt ||
      "";
    const imageUrl =
      adRecord?.image_url || linkedPost?.image_urls_json?.[0] || null;

    const nextAdName = params.adName?.trim() || currentAdName;
    const nextHeadline =
      params.headline !== undefined ? params.headline.trim() : currentHeadline;
    const nextPrimaryText =
      params.primaryText !== undefined
        ? params.primaryText.trim()
        : currentPrimaryText;

    const creativeChanged =
      nextHeadline !== currentHeadline || nextPrimaryText !== currentPrimaryText;
    const nameChanged = nextAdName !== currentAdName;

    if (!creativeChanged && !nameChanged) {
      return adRecord || { id: params.adId };
    }

    const defaultsRaw = (campaign.targeting_json?._creative_defaults || {}) as {
      destination_url?: string | null;
      url_tags?: string | null;
      welcome_greeting?: string | null;
      welcome_autofill?: string | null;
    };
    const accounts = await listAdAccountsByCompany(params.companyId, "META");
    const accCfg = accounts.find(
      (a) => a.ad_account_id === campaign.ad_account_id
    );

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const res = await metaAds.updateAdCreativeAndFields({
      adAccountId: campaign.ad_account_id,
      adId: targetMetaAdId,
      adName: nextAdName,
      headline: nextHeadline,
      primaryText: nextPrimaryText,
      imageUrl,
      objective: normalizeObjective(campaign.objective),
      destinationType: campaign.destination_type,
      fbPageId: secrets.fb_page_id,
      igUserId: secrets.ig_user_id,
      destinationUrl:
        defaultsRaw.destination_url || accCfg?.link_destino_padrao || null,
      urlTags: defaultsRaw.url_tags ?? null,
      welcomeGreeting: defaultsRaw.welcome_greeting ?? null,
      welcomeAutofill: resolveWelcomeAutofillForAd(
        defaultsRaw.welcome_autofill,
        nextHeadline || nextAdName
      ),
      creativeChanged,
    });

    if (isLegacy || !adRecord) {
      adRecord = await createAdCampaignAdRecord({
        campaign_id: campaign.id,
        company_id: params.companyId,
        post_id: linkedPost?.id || campaign.post_id || null,
        ad_name: nextAdName,
        headline: nextHeadline,
        primary_text: nextPrimaryText,
        image_url: imageUrl,
        source_story_id: campaign.source_story_id || null,
        meta_creative_id: res.creativeId || campaign.meta_creative_id || null,
        meta_ad_id: targetMetaAdId,
        status:
          campaign.status === "ACTIVE" || campaign.status === "PAUSED"
            ? campaign.status
            : "PAUSED",
      });
    } else {
      adRecord = await updateAdCampaignAdRecord(adRecord.id, {
        ad_name: nextAdName,
        headline: nextHeadline,
        primary_text: nextPrimaryText,
        ...(res.creativeId ? { meta_creative_id: res.creativeId } : {}),
      });
    }

    if (res.creativeId && campaign.meta_ad_id === targetMetaAdId) {
      await updateAdCampaignRecord(campaign.id, {
        meta_creative_id: res.creativeId,
      });
    }

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CREATIVE_UPDATED",
      details_json: {
        ad_campaign_id: campaign.id,
        ad_campaign_ad_id: adRecord?.id || params.adId,
        meta_ad_id: targetMetaAdId,
        creative_recreated: creativeChanged,
        new_creative_id: res.creativeId,
      },
    });

    return adRecord;
  }

  static async refreshMetricsNow(companyId: string) {
    try {
      const savedAccounts = await listAdAccountsByCompany(companyId, "META");
      if (savedAccounts.some((acc) => !acc.business_id)) {
        const secrets = await getCompanySecrets(companyId);
        if (secrets.meta_access_token) {
          const metaAds = new MetaAdsService(secrets.meta_access_token);
          const bmData = await metaAds.listBusinessesWithAdAccounts(
            secrets.fb_page_id,
            savedAccounts.map((acc) => acc.ad_account_id)
          );
          await CampaignOrchestratorService.syncSavedAccountsBusinessMetadata(
            companyId,
            bmData.accounts,
            savedAccounts
          );
        }
      }
    } catch {
      // Sincronização automática de BM é não-bloqueante
    }
    return MetricsFetcherWorker.syncCompanyCampaignMetrics(companyId);
  }

  static async getOptimizationAdvice(
    companyId: string,
    options?: {
      aiProvider?: AdsAIProviderPreference;
      adAccountId?: string | null;
    }
  ) {
    return BudgetAndCreativeAdvisor.generateAdvisorRecommendations(
      companyId,
      options
    );
  }

  static async analyzeMetricsWithAI(params: {
    companyId: string;
    campaignId?: string | null;
    adAccountId?: string | null;
    aiProvider?: AdsAIProviderPreference;
    window?: AdInsightsWindow;
  }): Promise<AdsMetricsAIDiagnosis> {
    const windowKey: AdInsightsWindow = params.window || "7d";
    const [state, secrets] = await Promise.all([
      CampaignOrchestratorService.getAdsDashboardState(params.companyId),
      getCompanySecrets(params.companyId),
    ]);

    const normalizedAccFilter =
      params.adAccountId && params.adAccountId !== "ALL"
        ? normalizeAdAccountId(params.adAccountId)
        : null;

    let targetCampaigns = state.campaigns.filter((c) => c.provider === "META");
    if (params.campaignId) {
      targetCampaigns = targetCampaigns.filter(
        (c) => c.id === params.campaignId
      );
      if (targetCampaigns.length === 0) {
        throw new Error(
          "Campanha não encontrada para análise de métricas nesta empresa."
        );
      }
    } else if (normalizedAccFilter) {
      targetCampaigns = targetCampaigns.filter(
        (c) => c.ad_account_id === normalizedAccFilter
      );
    }

    const singleCampaign =
      targetCampaigns.length === 1 ? targetCampaigns[0] : null;
    const effectiveAccountId =
      singleCampaign?.ad_account_id || normalizedAccFilter || null;
    const matchingAccount = effectiveAccountId
      ? state.ad_accounts.find(
          (a) => a.ad_account_id === effectiveAccountId
        ) || null
      : state.default_ad_account;

    const diagPref = resolveCompanyAIServicePreferences({
      preferred_text_ai: secrets.preferred_text_ai,
      preferred_image_ai: secrets.preferred_image_ai,
      ai_service_preferences: secrets.ai_service_preferences,
    }).ads_diagnosis;

    const preferredProvider: AdsAIProviderPreference =
      params.aiProvider && params.aiProvider !== "AUTO"
        ? params.aiProvider
        : toLegacyTextProvider(diagPref.provider);

    const scopeLabel = singleCampaign
      ? `Campanha "${singleCampaign.name}" (janela ${windowKey})`
      : normalizedAccFilter
        ? `Conta ${
            matchingAccount?.account_name || normalizedAccFilter
          } • ${targetCampaigns.length} campanha(s) (janela ${windowKey})`
        : `Todas as contas (${targetCampaigns.length} campanha(s) • janela ${windowKey})`;

    if (targetCampaigns.length === 0) {
      return {
        generated_at: new Date().toISOString(),
        scope_label: scopeLabel,
        campaign_id: params.campaignId || null,
        ad_account_id: effectiveAccountId,
        provider_used: "DETERMINISTIC_FALLBACK",
        summary:
          "Nenhuma campanha Meta encontrada neste filtro ainda. Crie e impulsione um post ou clique em 'Sincronizar Meta & Métricas' primeiro.",
        highlights: [],
        alerts: ["Sem campanhas disponíveis para analisar neste escopo."],
        next_actions: [
          "Impulsione um post publicado na aba Campanhas para iniciar os dados.",
        ],
      };
    }

    const metricsDigest = targetCampaigns.slice(0, 12).map((c) => {
      const wMetrics = c.last_insights_json?.windows?.[windowKey];
      const base = c.last_insights_json;
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        ad_account_id: c.ad_account_id,
        daily_budget_reais: Number((c.daily_budget_cents / 100).toFixed(2)),
        currency: c.currency,
        objective: c.objective,
        cpa_maximo_meta:
          c.cpa_maximo_custom ?? matchingAccount?.cpa_maximo ?? 35,
        roas_minimo_meta:
          c.roas_minimo_custom ?? matchingAccount?.roas_minimo ?? 2,
        amostra_minima_meta:
          c.amostra_minima_cliques_custom ??
          matchingAccount?.amostra_minima_cliques ??
          50,
        ticket_medio: c.ticket_medio ?? null,
        last_verdict: c.last_verdict,
        last_verdict_reason: c.last_verdict_reason,
        spend: Number(wMetrics?.spend ?? base?.spend ?? 0),
        impressions: Number(wMetrics?.impressions ?? base?.impressions ?? 0),
        clicks: Number(wMetrics?.clicks ?? base?.clicks ?? 0),
        ctr: Number(wMetrics?.ctr ?? base?.ctr ?? 0),
        cpc: Number(wMetrics?.cpc ?? base?.cpc ?? 0),
        conversions: Number(wMetrics?.conversions ?? base?.conversions ?? 0),
        cpa: wMetrics?.cpa ?? base?.cpa ?? null,
        roas: wMetrics?.roas ?? base?.roas ?? null,
        creative_fatigue: Boolean(base?.creative_fatigue),
      };
    });

    const aiRes = await runStructuredJsonWithCompanyAI<{
      summary: string;
      highlights: string[];
      alerts: string[];
      next_actions: string[];
    }>({
      geminiKey: secrets.gemini_api_key,
      openaiKey: secrets.openai_api_key,
      anthropicKey: secrets.anthropic_api_key,
      preferredProvider,
      preferredModel:
        preferredProvider === toLegacyTextProvider(diagPref.provider)
          ? diagPref.model
          : null,
      systemPrompt:
        "Você é um analista sênior de tráfego pago (Meta Ads) para um SaaS multiempresa brasileiro. Analise os números reais fornecidos (gasto, impressões, cliques, CTR, CPC, conversões, CPA, ROAS, fadiga criativa e metas CPA máximo/ROAS mínimo) em português do Brasil claro e prático. Não invente números fora do JSON enviado. Se uma campanha tiver 0 gasto ou pouca amostra, diga isso claramente.",
      userPrompt: `Escopo: ${scopeLabel}\nMetas da conta referência: CPA máximo = ${
        matchingAccount?.cpa_maximo ?? 35
      } ${matchingAccount?.currency || "BRL"}, ROAS mínimo = ${
        matchingAccount?.roas_minimo ?? 2
      }, Amostra mínima = ${
        matchingAccount?.amostra_minima_cliques ?? 50
      } cliques.\n\nDados das campanhas (${windowKey}):\n${JSON.stringify(
        metricsDigest,
        null,
        2
      )}`,
      geminiSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          alerts: { type: Type.ARRAY, items: { type: Type.STRING } },
          next_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["summary", "highlights", "alerts", "next_actions"],
      },
      openaiSchema: {
        name: "ads_metrics_diagnosis",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            summary: { type: "string" },
            highlights: { type: "array", items: { type: "string" } },
            alerts: { type: "array", items: { type: "string" } },
            next_actions: { type: "array", items: { type: "string" } },
          },
          required: ["summary", "highlights", "alerts", "next_actions"],
        },
      },
    });

    if (aiRes.data && aiRes.provider) {
      return {
        generated_at: new Date().toISOString(),
        scope_label: scopeLabel,
        campaign_id: params.campaignId || null,
        ad_account_id: effectiveAccountId,
        provider_used: aiRes.provider,
        requested_provider: preferredProvider,
        fallback_notice: aiRes.fallbackNotice,
        summary: aiRes.data.summary,
        highlights: aiRes.data.highlights || [],
        alerts: aiRes.data.alerts || [],
        next_actions: aiRes.data.next_actions || [],
      };
    }

    const totalSpend = metricsDigest.reduce((acc, item) => acc + item.spend, 0);
    const totalClicks = metricsDigest.reduce((acc, item) => acc + item.clicks, 0);
    const totalConv = metricsDigest.reduce(
      (acc, item) => acc + item.conversions,
      0
    );

    return {
      generated_at: new Date().toISOString(),
      scope_label: scopeLabel,
      campaign_id: params.campaignId || null,
      ad_account_id: effectiveAccountId,
      provider_used: "DETERMINISTIC_FALLBACK",
      requested_provider: preferredProvider,
      fallback_notice: aiRes.fallbackNotice,
      summary: `Resumo determinístico (${windowKey}): gasto acumulado de ${
        matchingAccount?.currency || "BRL"
      } ${totalSpend.toFixed(
        2
      )}, ${totalClicks} clique(s) e ${totalConv} conversão(ões). Configure uma chave Gemini, OpenAI ou Claude na aba Integrações para análise narrativa completa.`,
      highlights: [
        totalConv > 0
          ? `${totalConv} conversão(ões) registrada(s) no período.`
          : "Nenhuma conversão registrada ainda no período selecionado.",
      ],
      alerts: metricsDigest
        .filter((m) => m.creative_fatigue || m.last_verdict === "PAUSAR")
        .map(
          (m) =>
            `${m.name}: ${
              m.last_verdict_reason || "Fadiga criativa ou CPA acima do limite."
            }`
        ),
      next_actions: [
        "Clique em 'Sincronizar Meta & Métricas' após 24–48h de veiculação para atualizar a janela selecionada.",
      ],
    };
  }

  static async syncOrganicPostMetrics(companyId: string, limit = 25): Promise<{
    syncedCount: number;
    updatedPosts: Record<string, PostOrganicMetrics>;
    permissions: {
      has_instagram_manage_insights: boolean;
      has_read_insights: boolean;
      has_pages_read_engagement: boolean;
      missing_insights_scopes: string[];
    };
    errors: string[];
  }> {
    const [secrets, allPosts] = await Promise.all([
      getCompanySecrets(companyId),
      listPostsHistory(companyId, 120),
    ]);

    if (!secrets.meta_access_token) {
      throw new Error(
        "Token da Meta não configurado nas Integrações desta empresa."
      );
    }

    const safeLimit = Math.min(40, Math.max(1, Math.round(limit)));
    const targetPosts = allPosts
      .filter(
        (p) =>
          p.status === "PUBLISHED" &&
          (Boolean(p.ig_post_id) || Boolean(p.fb_post_id))
      )
      .slice(0, safeLimit);

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const permCheck = await metaAds.checkAdsPermissions().catch(() => null);

    const hasIgInsights = permCheck
      ? permCheck.has_instagram_manage_insights
      : true;
    const hasFbInsights = permCheck ? permCheck.has_read_insights : true;
    const hasPagesEngagement = permCheck
      ? permCheck.has_pages_read_engagement
      : true;

    const missingScopes: string[] = [];
    if (
      permCheck &&
      !permCheck.has_instagram_manage_insights &&
      targetPosts.some((p) => Boolean(p.ig_post_id))
    ) {
      missingScopes.push("instagram_manage_insights");
    }
    if (
      permCheck &&
      !permCheck.has_read_insights &&
      targetPosts.some((p) => Boolean(p.fb_post_id))
    ) {
      missingScopes.push("read_insights");
    }

    const hasAnyFb = targetPosts.some((p) => Boolean(p.fb_post_id));
    const fbPageToken =
      hasAnyFb && secrets.fb_page_id
        ? await metaAds.resolvePageAccessToken(secrets.fb_page_id)
        : null;

    const updatedPosts: Record<string, PostOrganicMetrics> = {};
    const errors: string[] = [];
    let syncedCount = 0;

    const sumNullable = (...vals: Array<number | null | undefined>): number | null => {
      const nums = vals.filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v)
      );
      if (nums.length === 0) return null;
      return nums.reduce((acc, cur) => acc + cur, 0);
    };

    const batchSize = 5;
    for (let i = 0; i < targetPosts.length; i += batchSize) {
      const chunk = targetPosts.slice(i, i + batchSize);
      await Promise.all(
        chunk.map(async (post) => {
          let ig: PostChannelOrganicMetrics | null = null;
          let fb: PostChannelOrganicMetrics | null = null;

          if (post.ig_post_id) {
            try {
              ig = await metaAds.fetchInstagramPostMetrics(
                post.ig_post_id,
                hasIgInsights
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              errors.push(`IG (${post.headline.slice(0, 24)}): ${msg}`);
              ig = post.organic_metrics?.ig || null;
            }
          }

          if (post.fb_post_id) {
            try {
              fb = await metaAds.fetchFacebookPostMetrics({
                fbPageId: secrets.fb_page_id,
                fbPostId: post.fb_post_id,
                pageAccessToken: fbPageToken,
                tryInsights: hasFbInsights,
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              errors.push(`FB (${post.headline.slice(0, 24)}): ${msg}`);
              fb = post.organic_metrics?.fb || null;
            }
          }

          if (!ig && !fb) return;

          const total_likes = (ig?.likes || 0) + (fb?.likes || 0);
          const total_comments = (ig?.comments || 0) + (fb?.comments || 0);
          const total_views = sumNullable(ig?.views, fb?.views);
          const total_reach = sumNullable(ig?.reach, fb?.reach);
          const total_saved = ig?.saved ?? null;
          const total_shares = sumNullable(ig?.shares, fb?.shares);
          const engagement_score =
            total_likes +
            total_comments * 2 +
            (total_saved || 0) * 3 +
            (total_shares || 0) * 3 +
            Math.round((total_views || total_reach || 0) / 100);

          const organicMetrics: PostOrganicMetrics = {
            ig,
            fb,
            total_likes,
            total_comments,
            total_views,
            total_reach,
            total_saved,
            total_shares,
            engagement_score,
            synced_at: new Date().toISOString(),
          };

          await updatePostRecord(post.id, {
            content_json: {
              ...post.content_json,
              organic_metrics: organicMetrics,
            },
            organic_metrics: organicMetrics,
          });

          updatedPosts[post.id] = organicMetrics;
          syncedCount += 1;
        })
      );
    }

    return {
      syncedCount,
      updatedPosts,
      permissions: {
        has_instagram_manage_insights: hasIgInsights,
        has_read_insights: hasFbInsights,
        has_pages_read_engagement: hasPagesEngagement,
        missing_insights_scopes: missingScopes,
      },
      errors: errors.slice(0, 6),
    };
  }

  static async resolvePostPermalink(params: {
    companyId: string;
    postId: string;
    channel: AdChannel;
  }): Promise<{
    url: string;
    cached: boolean;
    note?: string;
    organic_metrics?: PostOrganicMetrics | null;
  }> {
    const [secrets, posts] = await Promise.all([
      getCompanySecrets(params.companyId),
      listPostsHistory(params.companyId, 200),
    ]);

    const post = posts.find((p) => p.id === params.postId);
    if (!post) {
      throw new Error("Post orgânico não encontrado para esta empresa.");
    }

    const baseMetrics: PostOrganicMetrics = post.organic_metrics || {
      ig: null,
      fb: null,
      total_likes: 0,
      total_comments: 0,
      total_views: null,
      total_reach: null,
      total_saved: null,
      total_shares: null,
      engagement_score: 0,
      synced_at: new Date().toISOString(),
    };

    if (params.channel === "FACEBOOK") {
      const cachedUrl = post.organic_metrics?.fb?.permalink?.trim();
      if (cachedUrl && !isBrokenFacebookPermalink(cachedUrl)) {
        return { url: cachedUrl, cached: true, organic_metrics: post.organic_metrics };
      }
      if (!post.fb_post_id) {
        throw new Error("Este post não possui ID publicado no Facebook.");
      }

      const storyId = normalizeFbObjectStoryId(
        secrets.fb_page_id || "",
        post.fb_post_id
      );
      const underscoreIdx = storyId.indexOf("_");
      const pagePart =
        underscoreIdx > 0 ? storyId.slice(0, underscoreIdx) : "";
      let url = pagePart
        ? `https://www.facebook.com/${encodeURIComponent(pagePart)}`
        : `https://www.facebook.com/photo/?fbid=${encodeURIComponent(storyId)}`;
      if (secrets.meta_access_token) {
        const metaAds = new MetaAdsService(secrets.meta_access_token);
        const fbPageToken = secrets.fb_page_id
          ? await metaAds.resolvePageAccessToken(secrets.fb_page_id)
          : null;
        url = await metaAds.fetchFacebookPermalink({
          fbPageId: secrets.fb_page_id,
          fbPostId: post.fb_post_id,
          pageAccessToken: fbPageToken,
        });
      }

      const nextMetrics: PostOrganicMetrics = {
        ...baseMetrics,
        fb: {
          likes: baseMetrics.fb?.likes || 0,
          comments: baseMetrics.fb?.comments || 0,
          views: baseMetrics.fb?.views ?? null,
          reach: baseMetrics.fb?.reach ?? null,
          saved: baseMetrics.fb?.saved ?? null,
          shares: baseMetrics.fb?.shares ?? null,
          insights_available: baseMetrics.fb?.insights_available ?? false,
          error: baseMetrics.fb?.error ?? null,
          permalink: url,
        },
      };

      await updatePostRecord(post.id, {
        content_json: {
          ...post.content_json,
          organic_metrics: nextMetrics,
        },
        organic_metrics: nextMetrics,
      });

      return { url, cached: false, organic_metrics: nextMetrics };
    }

    if (params.channel === "INSTAGRAM") {
      const cachedUrl = post.organic_metrics?.ig?.permalink?.trim();
      if (cachedUrl) {
        return { url: cachedUrl, cached: true, organic_metrics: post.organic_metrics };
      }
      if (!post.ig_post_id) {
        throw new Error("Este post não possui ID publicado no Instagram.");
      }
      if (!secrets.meta_access_token) {
        throw new Error(
          "Token da Meta não configurado para consultar o link do Instagram."
        );
      }

      const metaAds = new MetaAdsService(secrets.meta_access_token);
      const url = await metaAds.fetchInstagramPermalink(post.ig_post_id);
      if (!url) {
        throw new Error(
          "Não foi possível obter o link público deste post no Instagram."
        );
      }

      const nextMetrics: PostOrganicMetrics = {
        ...baseMetrics,
        ig: {
          likes: baseMetrics.ig?.likes || 0,
          comments: baseMetrics.ig?.comments || 0,
          views: baseMetrics.ig?.views ?? null,
          reach: baseMetrics.ig?.reach ?? null,
          saved: baseMetrics.ig?.saved ?? null,
          shares: baseMetrics.ig?.shares ?? null,
          insights_available: baseMetrics.ig?.insights_available ?? false,
          error: baseMetrics.ig?.error ?? null,
          permalink: url,
        },
      };

      await updatePostRecord(post.id, {
        content_json: {
          ...post.content_json,
          organic_metrics: nextMetrics,
        },
        organic_metrics: nextMetrics,
      });

      return { url, cached: false, organic_metrics: nextMetrics };
    }

    // TIKTOK
    const rawTikTokId = post.tiktok_post_id?.trim() || "";
    if (!rawTikTokId) {
      throw new Error("Este post não possui ID publicado no TikTok.");
    }
    if (/^\d{15,}$/.test(rawTikTokId)) {
      return {
        url: `https://www.tiktok.com/@/video/${rawTikTokId}`,
        cached: true,
      };
    }

    if (secrets.tiktok_access_token) {
      try {
        const res = await fetch(
          "https://open.tiktokapis.com/v2/post/publish/status/fetch/",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${secrets.tiktok_access_token.trim()}`,
              "Content-Type": "application/json; charset=UTF-8",
            },
            body: JSON.stringify({ publish_id: rawTikTokId }),
            signal: AbortSignal.timeout(8000),
          }
        );
        const statusData = (await res.json()) as {
          data?: { publicaly_available_post_id?: string[] };
        };
        const publicId = statusData.data?.publicaly_available_post_id?.[0];
        if (publicId) {
          return {
            url: `https://www.tiktok.com/@/video/${publicId}`,
            cached: false,
          };
        }
      } catch {
        // segue para o fallback do TikTok Studio
      }
    }

    return {
      url: "https://www.tiktok.com/tiktokstudio/content",
      cached: false,
      note: "Post do TikTok em modo Sandbox/privado: abrindo o TikTok Studio para visualização.",
    };
  }

  static async listAccountPixels(
    companyId: string,
    adAccountId?: string | null
  ) {
    const [secrets, defaultAccount] = await Promise.all([
      getCompanySecrets(companyId),
      getDefaultAdAccount(companyId, "META"),
    ]);
    if (!secrets.meta_access_token) {
      return { ad_account_id: null, pixels: [] };
    }
    const targetAcc =
      (adAccountId ? normalizeAdAccountId(adAccountId) : "") ||
      defaultAccount?.ad_account_id ||
      "";
    if (!targetAcc) {
      return { ad_account_id: null, pixels: [] };
    }
    const metaAds = new MetaAdsService(secrets.meta_access_token);
    const pixels = await metaAds.listAdPixels(targetAcc).catch(() => []);
    return { ad_account_id: targetAcc, pixels };
  }

  private static async removeMetaEntitySafely(
    companyId: string,
    entityId?: string | null
  ) {
    const cleanId = entityId?.trim();
    if (!cleanId || cleanId === "__default__") return;
    const secrets = await getCompanySecrets(companyId);
    if (!secrets.meta_access_token) return;
    const metaAds = new MetaAdsService(secrets.meta_access_token);
    await metaAds.deleteEntityOrArchive(cleanId).catch(() => null);
  }

  static async deleteCampaignRecord(
    companyId: string,
    campaignId: string,
    userId?: string | null
  ) {
    const campaign = await getAdCampaignById(campaignId, companyId);
    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (campaign.meta_campaign_id && campaign.status !== "ARCHIVED") {
      await CampaignOrchestratorService.removeMetaEntitySafely(
        companyId,
        campaign.meta_campaign_id
      );
    }
    await deleteAdCampaignRecord(campaign.id, companyId);
    await appendAuditLog({
      company_id: companyId,
      user_id: userId || null,
      action: "AD_CAMPAIGN_DELETED",
      details_json: {
        ad_campaign_id: campaign.id,
        meta_campaign_id: campaign.meta_campaign_id || null,
        name: campaign.name,
      },
    });
    return { deleted: true, id: campaign.id };
  }

  static async deleteAdSetRecord(params: {
    companyId: string;
    campaignId: string;
    metaAdsetId: string;
    userId?: string | null;
  }) {
    const campaign = await getAdCampaignById(params.campaignId, params.companyId);
    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }

    const cleanAdsetId = params.metaAdsetId.trim();
    const targetMetaId =
      cleanAdsetId && cleanAdsetId !== "__default__"
        ? cleanAdsetId
        : campaign.meta_adset_id || null;

    if (targetMetaId) {
      await CampaignOrchestratorService.removeMetaEntitySafely(
        params.companyId,
        targetMetaId
      );
    }

    const childAds = await listAdCampaignAdsByCompany(
      params.companyId,
      campaign.id
    );
    const belongsToTargetAdSet = (ad: AdCampaignAdRecord) => {
      const adSetRef = ad.meta_adset_id?.trim() || "";
      if (targetMetaId && adSetRef === targetMetaId) return true;
      if (
        !adSetRef &&
        (cleanAdsetId === "__default__" ||
          (targetMetaId && targetMetaId === campaign.meta_adset_id))
      ) {
        return true;
      }
      return false;
    };

    for (const ad of childAds) {
      if (belongsToTargetAdSet(ad)) {
        await deleteAdCampaignAdRecord(ad.id, params.companyId);
      }
    }

    const remainingAds = childAds.filter((ad) => !belongsToTargetAdSet(ad));
    const currentAdsets = campaign.last_insights_json?.adsets || [];
    const remainingAdsets = currentAdsets.filter(
      (s) => s.meta_adset_id !== cleanAdsetId && s.meta_adset_id !== targetMetaId
    );

    const nextMetaAdsetId =
      campaign.meta_adset_id === targetMetaId || cleanAdsetId === "__default__"
        ? remainingAdsets[0]?.meta_adset_id ||
          remainingAds.find((a) => Boolean(a.meta_adset_id))?.meta_adset_id ||
          null
        : campaign.meta_adset_id || null;

    const removedLegacyAd =
      remainingAds.length === 0 ||
      childAds.some((a) => belongsToTargetAdSet(a) && a.meta_ad_id === campaign.meta_ad_id);

    const nextMetaAdId = removedLegacyAd
      ? remainingAds.find((a) => Boolean(a.meta_ad_id))?.meta_ad_id || null
      : campaign.meta_ad_id || null;

    const nextInsights = campaign.last_insights_json
      ? {
          ...campaign.last_insights_json,
          adsets: remainingAdsets,
        }
      : campaign.last_insights_json;

    await updateAdCampaignRecord(campaign.id, {
      meta_adset_id: nextMetaAdsetId,
      meta_ad_id: nextMetaAdId,
      last_insights_json: nextInsights,
    });

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_ADSET_DELETED",
      details_json: {
        ad_campaign_id: campaign.id,
        meta_adset_id: targetMetaId || cleanAdsetId,
      },
    });

    return { deleted: true, id: cleanAdsetId, campaignId: campaign.id };
  }

  static async deleteAdRecord(params: {
    companyId: string;
    adId: string;
    campaignId?: string | null;
    userId?: string | null;
  }) {
    const cleanAdId = params.adId.trim();
    if (!cleanAdId) {
      throw new Error("Informe o anúncio para excluir.");
    }

    if (cleanAdId.startsWith("legacy_")) {
      const legacyCmpId = cleanAdId.slice("legacy_".length);
      const cmp = await getAdCampaignById(legacyCmpId, params.companyId);
      if (!cmp) {
        throw new Error("Anúncio legado não encontrado para esta campanha.");
      }
      await CampaignOrchestratorService.removeMetaEntitySafely(
        params.companyId,
        cmp.meta_ad_id
      );
      await updateAdCampaignRecord(cmp.id, { meta_ad_id: null });
      await appendAuditLog({
        company_id: params.companyId,
        user_id: params.userId || null,
        action: "AD_CREATIVE_DELETED",
        details_json: {
          ad_campaign_id: cmp.id,
          meta_ad_id: cmp.meta_ad_id || null,
          ad_id: cleanAdId,
        },
      });
      return { deleted: true, id: cleanAdId };
    }

    const adRecord = await getAdCampaignAdById(cleanAdId, params.companyId);
    if (!adRecord) {
      throw new Error("Anúncio não encontrado para esta empresa.");
    }

    await CampaignOrchestratorService.removeMetaEntitySafely(
      params.companyId,
      adRecord.meta_ad_id
    );
    await deleteAdCampaignAdRecord(adRecord.id, params.companyId);

    const parentCampaign = await getAdCampaignById(
      params.campaignId || adRecord.campaign_id,
      params.companyId
    );
    if (parentCampaign && parentCampaign.meta_ad_id === adRecord.meta_ad_id) {
      const siblingAds = await listAdCampaignAdsByCompany(
        params.companyId,
        parentCampaign.id
      );
      const nextSiblingAdId =
        siblingAds.find((a) => a.id !== adRecord.id && Boolean(a.meta_ad_id))
          ?.meta_ad_id || null;
      await updateAdCampaignRecord(parentCampaign.id, {
        meta_ad_id: nextSiblingAdId,
      });
    }

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CREATIVE_DELETED",
      details_json: {
        ad_campaign_id: adRecord.campaign_id,
        ad_campaign_ad_id: adRecord.id,
        meta_ad_id: adRecord.meta_ad_id || null,
      },
    });

    return { deleted: true, id: adRecord.id };
  }

  static async searchPreciseLocations(
    companyId: string,
    query: string
  ): Promise<AdGeoLocationSelection[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];
    const isBrazilQuery = /^(?:bra[sz]il|todo\s+o\s+brasil|br)$/i.test(
      cleanQuery
    );
    const secrets = await getCompanySecrets(companyId);

    const metaPromise = secrets.meta_access_token
      ? new MetaAdsService(secrets.meta_access_token)
          .searchGeoLocations(cleanQuery, {
            locationTypes: [
              "city",
              "neighborhood",
              "subcity",
              "region",
              "zip",
            ],
            countryCode: "BR",
            limit: 8,
          })
          .catch(() => [])
      : Promise.resolve([]);

    const [metaResults, pinResults] = await Promise.all([
      metaPromise,
      searchNominatimPins(cleanQuery),
    ]);

    const typeLabels: Record<string, string> = {
      city: "Cidade",
      neighborhood: "Bairro",
      subcity: "Sub-região",
      region: "Estado",
      zip: "CEP",
      country: "País",
    };

    const mappedMeta: AdGeoLocationSelection[] = [];
    for (const item of metaResults) {
      const normalizedType = (item.type || "").toLowerCase();
      if (
        normalizedType !== "city" &&
        normalizedType !== "region" &&
        normalizedType !== "neighborhood" &&
        normalizedType !== "subcity" &&
        normalizedType !== "zip" &&
        normalizedType !== "country"
      ) {
        continue;
      }
      const badge = typeLabels[normalizedType] || item.type;
      const suffix = [item.region, item.country_code].filter(Boolean).join(", ");
      mappedMeta.push({
        label: `${badge}: ${item.name}${suffix ? ` (${suffix})` : ""}`,
        type: normalizedType,
        key: item.key,
        country_code: item.country_code,
        region: item.region,
        radius_km: normalizedType === "city" ? 20 : undefined,
      });
    }

    return [
      ...(isBrazilQuery
        ? [
            {
              label: "País: Brasil (Todo o Brasil)",
              type: "country" as const,
              country_code: "BR",
            },
          ]
        : []),
      ...mappedMeta,
      ...pinResults,
    ];
  }

  static async updateCampaignGoals(params: {
    companyId: string;
    campaignId: string;
    userId?: string | null;
    ticket_medio?: number | null;
    tipo_conversao?: "whatsapp_lead" | "pixel_purchase" | null;
    leads_por_venda?: number | null;
    margem_trafego_percent?: number | null;
    cpa_maximo_custom?: number | null;
    roas_minimo_custom?: number | null;
    amostra_minima_cliques_custom?: number | null;
  }): Promise<AdCampaignRecord | null> {
    const [campaign, accounts, childAds] = await Promise.all([
      getAdCampaignById(params.campaignId, params.companyId),
      listAdAccountsByCompany(params.companyId, "META"),
      listAdCampaignAdsByCompany(params.companyId, params.campaignId),
    ]);
    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }

    const goalsObj = {
      ticket_medio: params.ticket_medio ?? null,
      tipo_conversao: params.tipo_conversao ?? null,
      leads_por_venda: params.leads_por_venda ?? null,
      margem_trafego_percent: params.margem_trafego_percent ?? null,
      cpa_maximo_custom: params.cpa_maximo_custom ?? null,
      roas_minimo_custom: params.roas_minimo_custom ?? null,
      amostra_minima_cliques_custom: params.amostra_minima_cliques_custom ?? null,
    };

    const nextTargeting: Record<string, unknown> = {
      ...(campaign.targeting_json || {}),
      _campaign_goals: goalsObj,
    };

    const updated = await updateAdCampaignRecord(campaign.id, {
      ...goalsObj,
      targeting_json: nextTargeting,
    });
    if (!updated) return null;

    const acc =
      accounts.find((a) => a.ad_account_id === updated.ad_account_id) ||
      accounts[0] || {
        cpa_maximo: 35,
        roas_minimo: 2,
        amostra_minima_cliques: 50,
      };
    const effective = resolveEffectiveCampaignGoals(updated, acc);
    const currentInsights = updated.last_insights_json || {};
    let reEval: { verdict: AdDecisionVerdict; reason: string };
    let nextInsights = currentInsights;

    if (childAds.length > 0) {
      const adsetItems = new Map<
        string,
        Array<{
          ad: AdCampaignAdRecord;
          adSnap: AdInsightsSnapshot;
          adDecision: { verdict: AdDecisionVerdict; reason: string };
        }>
      >();

      for (const ch of childAds) {
        const adSnap = ch.last_insights_json || {};
        const adDec = PerformanceAnalyzerService.decide({
          snapshot: adSnap,
          account: effective,
          campaignCreatedAt: ch.created_at || updated.created_at,
        });
        await updateAdCampaignAdRecord(ch.id, {
          last_verdict: adDec.verdict,
          last_verdict_reason: adDec.reason,
        });
        const setKey =
          ch.meta_adset_id || updated.meta_adset_id || "__default__";
        const arr = adsetItems.get(setKey) || [];
        arr.push({ ad: ch, adSnap, adDecision: adDec });
        adsetItems.set(setKey, arr);
      }

      const prevAdsets = Array.isArray(currentInsights.adsets)
        ? currentInsights.adsets
        : [];
      const activeSetSnapshots: AdInsightsSnapshot[] = [];
      const updatedAdsets: AdSetVerdictSummary[] = [];

      for (const [setKey, items] of adsetItems.entries()) {
        const prevMeta = prevAdsets.find((s) => s.meta_adset_id === setKey);
        const setSnap = aggregateAdSnapshots(items.map((x) => x.adSnap));
        const activeItems = items.filter((x) => x.ad.status === "ACTIVE");
        const healthyActive = activeItems.filter(
          (x) => x.adDecision.verdict !== "PAUSAR"
        );
        const setStatus: AdCampaignStatus =
          updated.status === "PAUSED" || activeItems.length === 0
            ? "PAUSED"
            : prevMeta?.status === "PAUSED"
              ? "PAUSED"
              : "ACTIVE";

        let setDec: { verdict: AdDecisionVerdict; reason: string };
        if (activeItems.length === 0) {
          const anyPausedPerf = items.some(
            (x) => x.adDecision.verdict === "PAUSAR"
          );
          setDec = anyPausedPerf
            ? {
                verdict: "PAUSAR",
                reason:
                  "Todos os anúncios deste conjunto atingiram critério de pausa para a meta atual.",
              }
            : {
                verdict: "MANTER",
                reason: "Conjunto sem anúncios ativos no momento.",
              };
        } else {
          const activeSetSnap = aggregateAdSnapshots(
            activeItems.map((x) => x.adSnap)
          );
          const oldestTs = activeItems.reduce((minTs, x) => {
            const ts = new Date(
              x.ad.created_at || updated.created_at
            ).getTime();
            return Number.isFinite(ts) ? Math.min(minTs, ts) : minTs;
          }, Number.POSITIVE_INFINITY);
          const refCreatedAt = Number.isFinite(oldestTs)
            ? new Date(oldestTs).toISOString()
            : updated.created_at;
          setDec = PerformanceAnalyzerService.decide({
            snapshot: activeSetSnap,
            account: effective,
            campaignCreatedAt: refCreatedAt,
          });
          if (setDec.verdict === "PAUSAR" && healthyActive.length > 0) {
            setDec = {
              verdict: "MANTER",
              reason: `Conjunto protegido: ${healthyActive.length} anúncio(s) ativo(s) mantendo operação após isolar criativos ruins.`,
            };
          }
          if (setStatus === "ACTIVE") {
            activeSetSnapshots.push(activeSetSnap);
          }
        }

        updatedAdsets.push({
          meta_adset_id: setKey,
          name:
            prevMeta?.name ||
            items[0]?.ad.adset_name ||
            `${updated.name} — Conjunto`,
          status: setStatus,
          ad_count: items.length,
          last_verdict: setDec.verdict,
          last_verdict_reason: setDec.reason,
          windows: setSnap.windows,
          spend: setSnap.spend,
          impressions: setSnap.impressions,
          clicks: setSnap.clicks,
          conversions: setSnap.conversions,
        });
      }

      const activeSets = updatedAdsets.filter((s) => s.status === "ACTIVE");
      const healthySets = activeSets.filter((s) => s.last_verdict !== "PAUSAR");
      if (activeSets.length === 0) {
        reEval = updatedAdsets.some((s) => s.last_verdict === "PAUSAR")
          ? {
              verdict: "PAUSAR",
              reason:
                "Todos os conjuntos e anúncios desta campanha atingiram critério de pausa.",
            }
          : {
              verdict: "MANTER",
              reason: "Campanha sem conjuntos ativos no momento.",
            };
      } else {
        const activeCampSnap = aggregateAdSnapshots(activeSetSnapshots);
        reEval = PerformanceAnalyzerService.decide({
          snapshot: activeCampSnap,
          account: effective,
          campaignCreatedAt: updated.created_at,
        });
        if (reEval.verdict === "PAUSAR" && healthySets.length > 0) {
          reEval = {
            verdict: "MANTER",
            reason: `Campanha protegida: ${healthySets.length} de ${updatedAdsets.length} conjunto(s) ativo(s) em operação.`,
          };
        }
      }
      nextInsights = { ...currentInsights, adsets: updatedAdsets };
    } else {
      reEval = PerformanceAnalyzerService.decide({
        snapshot: currentInsights,
        account: effective,
        campaignCreatedAt: updated.created_at,
      });
    }

    const refreshed =
      (await updateAdCampaignRecord(updated.id, {
        last_verdict: reEval.verdict,
        last_verdict_reason: reEval.reason,
        last_insights_json: nextInsights,
      })) || updated;

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CAMPAIGN_GOALS_UPDATED",
      details_json: {
        ad_campaign_id: updated.id,
        ...goalsObj,
      },
    });

    return refreshed;
  }

  static async duplicateCampaignAdSet(params: {
    companyId: string;
    campaignId: string;
    sourceAdsetId: string;
    newAdsetName: string;
    dailyBudgetCents?: number | null;
    locationQuery?: string | null;
    selectedLocation?: AdGeoLocationSelection | null;
    ageMin?: number | null;
    ageMax?: number | null;
    genders?: Array<1 | 2>;
    userId?: string | null;
  }): Promise<{
    newAdsetId: string;
    newAdsetName: string;
    addedAds: AdCampaignAdRecord[];
  }> {
    const [secrets, campaign, existingAds] = await Promise.all([
      getCompanySecrets(params.companyId),
      getAdCampaignById(params.campaignId, params.companyId),
      listAdCampaignAdsByCompany(params.companyId, params.campaignId),
    ]);

    if (!campaign) {
      throw new Error("Campanha não encontrada para esta empresa.");
    }
    if (campaign.provider !== "META" || !campaign.meta_campaign_id) {
      throw new Error("Campanha sem vínculo ativo na Meta Ads.");
    }
    if (!secrets.meta_access_token) {
      throw new Error("Token da Meta não configurado nesta empresa.");
    }

    const sourceSetId =
      params.sourceAdsetId && params.sourceAdsetId !== "__default__"
        ? params.sourceAdsetId
        : campaign.meta_adset_id || "";
    if (!sourceSetId) {
      throw new Error("Conjunto de origem inválido ou ausente na Meta.");
    }

    const sourceAds = existingAds.filter(
      (a) =>
        (a.meta_adset_id || campaign.meta_adset_id || "__default__") ===
          sourceSetId && Boolean(a.meta_creative_id)
    );
    if (sourceAds.length === 0) {
      throw new Error(
        "Nenhum anúncio com criativo salvo foi encontrado neste conjunto para duplicar."
      );
    }

    const metaAds = new MetaAdsService(secrets.meta_access_token);

    let targetingOverride: MetaTargetingInput | null = null;
    if (
      params.selectedLocation ||
      (params.locationQuery && params.locationQuery.trim()) ||
      params.ageMin ||
      params.ageMax ||
      (params.genders && params.genders.length > 0)
    ) {
      const dummyPlan: ParsedCampaignPlan = {
        name: campaign.name,
        objective: normalizeObjective(campaign.objective),
        optimization_goal: campaign.optimization_goal,
        destination_type: campaign.destination_type ?? null,
        daily_budget_cents:
          params.dailyBudgetCents || campaign.daily_budget_cents,
        duration_days: campaign.duration_days ?? null,
        location_query: params.locationQuery?.trim() || "Brasil",
        selected_location: params.selectedLocation || null,
        location_radius_km: params.selectedLocation?.radius_km ?? 20,
        age_min: Math.max(18, Math.min(65, Math.round(params.ageMin || 22))),
        age_max: Math.max(18, Math.min(65, Math.round(params.ageMax || 55))),
        genders: params.genders || [],
        destination_url: null,
        reasoning: "",
        parser_provider: "DUPLICATE_ADSET",
      };
      targetingOverride = await CampaignLauncherService.resolveGeoTargeting(
        metaAds,
        dummyPlan
      );
    }

    const res = await metaAds.duplicateAdSet({
      adAccountId: campaign.ad_account_id,
      metaCampaignId: campaign.meta_campaign_id,
      sourceAdsetId: sourceSetId,
      newAdsetName:
        params.newAdsetName.trim() || `${campaign.name} — Cópia`,
      budgetStrategy: campaign.budget_strategy || "ADSET_BUDGET",
      dailyBudgetCents: params.dailyBudgetCents ?? null,
      targetingOverride,
      igUserId: secrets.ig_user_id,
      fbPageId: secrets.fb_page_id,
      adsToClone: sourceAds.map((a) => ({
        postId: a.post_id || null,
        adName: a.ad_name,
        headline: a.headline,
        primaryText: a.primary_text,
        imageUrl: a.image_url || null,
        storyImageUrl: a.story_image_url || null,
        sourceStoryId: a.source_story_id || null,
        metaCreativeId: a.meta_creative_id || null,
      })),
    });

    const savedClones = await Promise.all(
      res.clonedAds.map((c) =>
        createAdCampaignAdRecord({
          campaign_id: campaign.id,
          company_id: params.companyId,
          post_id: c.sourcePostId,
          ad_name: c.adName,
          headline: c.headline,
          primary_text: c.primaryText,
          image_url: c.imageUrl,
          story_image_url: c.storyImageUrl,
          source_story_id: c.sourceStoryId,
          meta_creative_id: c.metaCreativeId,
          meta_ad_id: c.metaAdId,
          meta_adset_id: res.newAdsetId,
          adset_name: res.newAdsetName,
          status: c.status === "ERROR" ? "ERROR" : "PAUSED",
          error_message: c.errorMessage || null,
        })
      )
    );

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_ADSET_DUPLICATED",
      details_json: {
        ad_campaign_id: campaign.id,
        source_adset_id: sourceSetId,
        new_adset_id: res.newAdsetId,
        cloned_ads: savedClones.length,
      },
    });

    return {
      newAdsetId: res.newAdsetId,
      newAdsetName: res.newAdsetName,
      addedAds: savedClones,
    };
  }

  static async duplicateCampaign(params: {
    companyId: string;
    campaignId: string;
    newName: string;
    adAccountId?: string | null;
    dailyBudgetCents?: number | null;
    locationQuery?: string | null;
    selectedLocation?: AdGeoLocationSelection | null;
    ageMin?: number | null;
    ageMax?: number | null;
    genders?: Array<1 | 2>;
    userId?: string | null;
  }): Promise<{
    campaign: AdCampaignRecord;
    stepsLog: string[];
  }> {
    const [secrets, sourceCampaign, existingAds, posts, accounts] =
      await Promise.all([
        getCompanySecrets(params.companyId),
        getAdCampaignById(params.campaignId, params.companyId),
        listAdCampaignAdsByCompany(params.companyId, params.campaignId),
        listPostsHistory(params.companyId, 200),
        listAdAccountsByCompany(params.companyId, "META"),
      ]);

    if (!sourceCampaign) {
      throw new Error("Campanha de origem não encontrada.");
    }
    if (sourceCampaign.provider !== "META") {
      throw new Error("Duplicação suportada apenas para campanhas Meta Ads.");
    }
    if (!secrets.meta_access_token || !secrets.fb_page_id) {
      throw new Error("Token Meta ou Página do Facebook não configurados.");
    }

    const targetAdAccountId = params.adAccountId
      ? normalizeAdAccountId(params.adAccountId)
      : sourceCampaign.ad_account_id;
    const accCfg =
      accounts.find((a) => a.ad_account_id === targetAdAccountId) || accounts[0];
    const currency = (accCfg?.currency || sourceCampaign.currency || "BRL").toUpperCase();
    const minCents = getMinimumDailyBudgetCents(currency);
    const budgetCents = Math.max(
      minCents,
      Math.round(params.dailyBudgetCents || sourceCampaign.daily_budget_cents)
    );

    const defaultsRaw = (sourceCampaign.targeting_json?._creative_defaults || {}) as {
      destination_url?: string | null;
      pixel_id?: string | null;
      url_tags?: string | null;
      welcome_greeting?: string | null;
      welcome_autofill?: string | null;
    };

    const metaAds = new MetaAdsService(secrets.meta_access_token);
    let targeting: MetaTargetingInput;
    if (
      params.selectedLocation ||
      (params.locationQuery && params.locationQuery.trim()) ||
      params.ageMin ||
      params.ageMax ||
      (params.genders && params.genders.length > 0)
    ) {
      const dummyPlan: ParsedCampaignPlan = {
        name: params.newName.trim() || `${sourceCampaign.name} (Cópia)`,
        objective: normalizeObjective(sourceCampaign.objective),
        optimization_goal: sourceCampaign.optimization_goal,
        destination_type: sourceCampaign.destination_type ?? null,
        daily_budget_cents: budgetCents,
        duration_days: sourceCampaign.duration_days ?? null,
        location_query: params.locationQuery?.trim() || "Brasil",
        selected_location: params.selectedLocation || null,
        location_radius_km: params.selectedLocation?.radius_km ?? 20,
        age_min: Math.max(18, Math.min(65, Math.round(params.ageMin || 22))),
        age_max: Math.max(18, Math.min(65, Math.round(params.ageMax || 55))),
        genders: params.genders || [],
        destination_url: defaultsRaw.destination_url ?? null,
        reasoning: "",
        parser_provider: "DUPLICATE_CAMPAIGN",
      };
      targeting = await CampaignLauncherService.resolveGeoTargeting(
        metaAds,
        dummyPlan
      );
    } else {
      const {
        _ai_provider_preference: _a,
        _campaign_config: _b,
        _campaign_goals: _c,
        _creative_defaults: _d,
        _adset_name: _e,
        ...cleanTargeting
      } = (sourceCampaign.targeting_json || {}) as Record<string, unknown>;
      void _a;
      void _b;
      void _c;
      void _d;
      void _e;
      targeting = cleanTargeting as MetaTargetingInput;
    }

    const uniqueCreatives: MetaCreativeItemInput[] = [];
    const seenPostIds = new Set<string>();
    for (const ad of existingAds) {
      const pid = ad.post_id || "";
      if (pid && seenPostIds.has(pid)) continue;
      if (pid) seenPostIds.add(pid);
      const matchedPost = pid ? posts.find((p) => p.id === pid) : undefined;
      uniqueCreatives.push({
        postId: pid || undefined,
        fbPostId: matchedPost?.fb_post_id || null,
        igMediaId: matchedPost?.ig_post_id || null,
        postImageUrl: ad.image_url || matchedPost?.image_urls_json?.[0] || null,
        postStoryImageUrl:
          ad.story_image_url ||
          matchedPost?.story_image_urls_json?.[0] ||
          matchedPost?.content_json?.story_image_urls?.[0] ||
          null,
        postHeadline: ad.headline || matchedPost?.headline || sourceCampaign.name,
        postCaption:
          ad.primary_text || buildPostFullPrimaryText(matchedPost),
        welcomeGreeting: defaultsRaw.welcome_greeting ?? null,
        welcomeAutofill: resolveWelcomeAutofillForAd(
          defaultsRaw.welcome_autofill,
          ad.headline || matchedPost?.headline || sourceCampaign.name
        ),
      });
    }

    if (uniqueCreatives.length === 0) {
      const fallbackPost = sourceCampaign.post_id
        ? posts.find((p) => p.id === sourceCampaign.post_id)
        : undefined;
      uniqueCreatives.push({
        postId: fallbackPost?.id || sourceCampaign.post_id || undefined,
        fbPostId: fallbackPost?.fb_post_id || null,
        igMediaId: fallbackPost?.ig_post_id || null,
        postImageUrl: fallbackPost?.image_urls_json?.[0] || null,
        postStoryImageUrl:
          fallbackPost?.story_image_urls_json?.[0] ||
          fallbackPost?.content_json?.story_image_urls?.[0] ||
          null,
        postHeadline: fallbackPost?.headline || sourceCampaign.name,
        postCaption: buildPostFullPrimaryText(fallbackPost),
        welcomeGreeting: defaultsRaw.welcome_greeting ?? null,
        welcomeAutofill: resolveWelcomeAutofillForAd(
          defaultsRaw.welcome_autofill,
          fallbackPost?.headline || sourceCampaign.name
        ),
      });
    }

    const newName =
      params.newName.trim() || `${sourceCampaign.name} (Cópia)`;
    const created = await metaAds.createCampaignFromExistingPost({
      adAccountId: targetAdAccountId,
      channel:
        sourceCampaign.channel === "INSTAGRAM" ? "INSTAGRAM" : "FACEBOOK",
      name: newName,
      buyingType: sourceCampaign.buying_type || "AUCTION",
      budgetStrategy: sourceCampaign.budget_strategy || "ADSET_BUDGET",
      objective: normalizeObjective(sourceCampaign.objective),
      optimizationGoal: sourceCampaign.optimization_goal,
      destinationType: sourceCampaign.destination_type ?? null,
      dailyBudgetCents: budgetCents,
      currency,
      durationDays: sourceCampaign.duration_days ?? null,
      noEndDate: !sourceCampaign.duration_days,
      targeting,
      fbPageId: secrets.fb_page_id,
      igUserId: secrets.ig_user_id,
      destinationUrl:
        defaultsRaw.destination_url || accCfg?.link_destino_padrao || null,
      pixelId: defaultsRaw.pixel_id ?? null,
      urlTags: defaultsRaw.url_tags ?? null,
      creatives: uniqueCreatives,
    });

    const saved = await createAdCampaignRecord({
      company_id: params.companyId,
      post_id: sourceCampaign.post_id || null,
      provider: "META",
      channel: sourceCampaign.channel,
      ad_account_id: created.adAccountId,
      ai_provider_preference: sourceCampaign.ai_provider_preference || "AUTO",
      name: newName,
      user_prompt: sourceCampaign.user_prompt || "",
      buying_type: sourceCampaign.buying_type || "AUCTION",
      budget_strategy: sourceCampaign.budget_strategy || "ADSET_BUDGET",
      objective: sourceCampaign.objective,
      optimization_goal: sourceCampaign.optimization_goal,
      destination_type: sourceCampaign.destination_type ?? null,
      daily_budget_cents: budgetCents,
      currency,
      duration_days: sourceCampaign.duration_days ?? null,
      targeting_json: {
        ...(targeting as Record<string, unknown>),
        _creative_defaults: defaultsRaw,
      },
      source_story_id: created.sourceStoryId,
      meta_campaign_id: created.campaignId,
      meta_adset_id: created.adsetId,
      meta_creative_id: created.creativeId,
      meta_ad_id: created.adId,
      status: "PAUSED",
      ticket_medio: sourceCampaign.ticket_medio ?? null,
      tipo_conversao: sourceCampaign.tipo_conversao ?? null,
      leads_por_venda: sourceCampaign.leads_por_venda ?? null,
      margem_trafego_percent: sourceCampaign.margem_trafego_percent ?? null,
      cpa_maximo_custom: sourceCampaign.cpa_maximo_custom ?? null,
      roas_minimo_custom: sourceCampaign.roas_minimo_custom ?? null,
      amostra_minima_cliques_custom:
        sourceCampaign.amostra_minima_cliques_custom ?? null,
      created_by_user_id: params.userId || null,
    });

    const savedAds = await Promise.all(
      created.createdAds.map((item) =>
        createAdCampaignAdRecord({
          campaign_id: saved.id,
          company_id: params.companyId,
          post_id: item.postId,
          ad_name: item.adName,
          headline: item.headline,
          primary_text: item.primaryText,
          image_url: item.imageUrl,
          story_image_url: item.storyImageUrl,
          source_story_id: item.sourceStoryId || null,
          meta_creative_id: item.creativeId,
          meta_ad_id: item.adId,
          meta_adset_id: created.adsetId || null,
          adset_name: `${newName} — AdSet`,
          status: item.status === "ERROR" ? "ERROR" : "PAUSED",
          error_message: item.errorMessage || null,
        })
      )
    );

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId || null,
      action: "AD_CAMPAIGN_DUPLICATED",
      details_json: {
        source_campaign_id: sourceCampaign.id,
        new_campaign_id: saved.id,
        meta_campaign_id: created.campaignId,
      },
    });

    return {
      campaign: { ...saved, ads: savedAds },
      stepsLog: created.stepsLog,
    };
  }
}
