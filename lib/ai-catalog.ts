import type { AIProvider, ImageAIProvider } from "@/lib/types";

export type AIServiceKey =
  | "post_copy"
  | "photo_enhance"
  | "creative_image"
  | "ads_parser"
  | "ads_advisor"
  | "ads_diagnosis"
  | "assistant_chat"
  | "reels_video";

export type AIServiceProvider =
  | "GEMINI"
  | "OPENAI"
  | "OPENAI_MINI"
  | "CLAUDE";

export interface AIServicePreference {
  provider: AIServiceProvider;
  model: string;
}

export interface AIModelCatalogOption {
  id: string;
  provider: AIServiceProvider;
  groupLabel: "Google Gemini" | "OpenAI (GPT)" | "Anthropic Claude";
  category: "text" | "image" | "video";
  label: string;
  costSummary: string;
  usageSummary: string;
  isSystemDefault?: boolean;
}

export interface AIServiceCatalogDefinition {
  key: AIServiceKey;
  title: string;
  subtitle: string;
  category: "text" | "image" | "video";
  defaultPreference: AIServicePreference;
  preservesApprovedRule?: boolean;
}

export const AI_TEXT_MODELS_CATALOG: AIModelCatalogOption[] = [
  // Google Gemini
  {
    id: "gemini-3.5-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.5-flash (Padrão Custo-Benefício)",
    costSummary: "~US$ 0,30–0,50/1M in • US$ 2,50–3,00/1M out (~R$ 0,009/exec. ou grátis no Free Tier)",
    usageSummary: "Padrão recomendado: rápido (~3s no modo econômico), excelente custo-benefício para copy e métricas em PT-BR.",
    isSystemDefault: true,
  },
  {
    id: "gemini-3.8-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.8-flash",
    costSummary: "~US$ 0,75/1M in • US$ 3,75/1M out (~R$ 0,014/exec.)",
    usageSummary: "Versão mais recente da linha Flash para geração de copywriting e JSON estrito.",
  },
  {
    id: "gemini-3.7-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.7-flash",
    costSummary: "~US$ 0,75/1M in • US$ 3,75/1M out (~R$ 0,014/exec.)",
    usageSummary: "Modelo Flash rápido intermediário para copywriting e análises de campanha.",
  },
  {
    id: "gemini-3.6-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.6-flash",
    costSummary: "~US$ 0,50–0,75/1M in • US$ 3,00–3,75/1M out (~R$ 0,012/exec.)",
    usageSummary: "Variante Flash equilibrada para geração contínua de conteúdo.",
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.5-flash-lite (Ultra Econômico)",
    costSummary: "~US$ 0,30/1M in • US$ 2,50/1M out (~R$ 0,008/exec.)",
    usageSummary: "Mais leve e veloz no Gemini; ideal para parser de prompts e alto volume com baixo custo.",
  },

  // OpenAI (GPT)
  {
    id: "gpt-4.1-mini",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-4.1-mini (Econômico OpenAI)",
    costSummary: "US$ 0,40/1M in • US$ 1,60/1M out (~R$ 0,006/exec.)",
    usageSummary: "Melhor custo-benefício pago da OpenAI, com JSON estrito confiável e português natural.",
  },
  {
    id: "gpt-5.4-nano",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.4-nano (Ultra Barato)",
    costSummary: "US$ 0,20/1M in • US$ 1,25/1M out (~R$ 0,004/exec.)",
    usageSummary: "Opção mais econômica da geração GPT-5 para estruturação de campanhas e copy ágil.",
  },
  {
    id: "gpt-5.4-mini",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.4-mini (Intermediário)",
    costSummary: "US$ 0,75/1M in • US$ 4,50/1M out (~R$ 0,016/exec.)",
    usageSummary: "Mais moderno e criativo para legendas de alta conversão, carrosséis e novos ganchos.",
  },
  {
    id: "gpt-4.1",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-4.1 (Avançado)",
    costSummary: "US$ 2,00/1M in • US$ 8,00/1M out (~R$ 0,03/exec.)",
    usageSummary: "Alta consistência analítica para relatórios executivos e briefings detalhados.",
  },
  {
    id: "gpt-5.4",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.4 (Avançado GPT-5)",
    costSummary: "US$ 2,50/1M in • US$ 15,00/1M out (~R$ 0,05/exec.)",
    usageSummary: "Raciocínio avançado de fronteira para análises complexas de tráfego pago.",
  },
  {
    id: "gpt-5.5",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.5 (Máxima Capacidade)",
    costSummary: "US$ 5,00/1M in • US$ 30,00/1M out (~R$ 0,11/exec.)",
    usageSummary: "Topo de linha OpenAI para textos estratégicos complexos (maior custo por execução).",
  },

  // Anthropic Claude
  {
    id: "claude-haiku-5-5",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-haiku-5-5 (Ultra Econômico Claude)",
    costSummary: "US$ 0,10/1M in • US$ 0,50/1M out (~R$ 0,002/exec.)",
    usageSummary: "Modelo Claude mais barato e rápido da lista oficial; ótimo custo para alto volume.",
  },
  {
    id: "claude-haiku-4-5-20251001",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-haiku-4-5 (Econômico 4.5)",
    costSummary: "US$ 1,00/1M in • US$ 5,00/1M out (~R$ 0,02/exec.)",
    usageSummary: "Geração 4.5 ágil para copywriting leve e resumos de métricas.",
  },
  {
    id: "claude-sonnet-5-5",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-sonnet-5-5 (Recomendado Claude)",
    costSummary: "US$ 2,00/1M in • US$ 10,00/1M out (~R$ 0,04/exec.)",
    usageSummary: "Redação humana muito natural em PT-BR e análises estratégicas equilibradas.",
  },
  {
    id: "claude-sonnet-4-5-20250929",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-sonnet-4-5",
    costSummary: "US$ 3,00/1M in • US$ 15,00/1M out (~R$ 0,06/exec.)",
    usageSummary: "Versão 4.5 clássica de alta precisão textual e leitura analítica.",
  },
  {
    id: "claude-sonnet-4-6",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-sonnet-4-6",
    costSummary: "US$ 3,00/1M in • US$ 15,00/1M out (~R$ 0,06/exec.)",
    usageSummary: "Evolução direta do Sonnet 4.5 para análises detalhadas de campanhas e copy.",
  },
  {
    id: "claude-opus-5-5",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-opus-5-5 (Máxima Inteligência)",
    costSummary: "US$ 4,00/1M in • US$ 20,00/1M out (~R$ 0,08/exec.)",
    usageSummary: "Maior profundidade de raciocínio Anthropic para diagnósticos executivos complexos.",
  },
];

export const AI_IMAGE_MODELS_CATALOG: AIModelCatalogOption[] = [
  // Google Gemini Image
  {
    id: "gemini-3-pro-image",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "image",
    label: "gemini-3-pro-image (Google Gemini Pro — Máxima Fidelidade)",
    costSummary: "~US$ 0,134/img (~R$ 0,80)",
    usageSummary: "Modelo Pro do Google Gemini para artes 100% IA full-bleed e edição em alta fidelidade (1K). Requer faturamento ativo no Google AI Studio.",
  },
  {
    id: "gemini-3.1-flash-image",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "image",
    label: "gemini-3.1-flash-image (Google Gemini Flash — Econômico)",
    costSummary: "~US$ 0,067/img (~R$ 0,40)",
    usageSummary: "Cerca de metade do custo do Pro mantendo ótima qualidade full-bleed (1K) em imagem única, carrossel e ambientação. Requer faturamento ativo no Google AI Studio.",
  },
  {
    id: "gemini-2.5-flash-image",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "image",
    label: "gemini-2.5-flash-image (Alternativa Legada)",
    costSummary: "~US$ 0,039/img (~R$ 0,23)",
    usageSummary: "Modelo anterior do Gemini Image para artes simples com menor custo no Google AI Studio.",
  },

  // OpenAI Image
  {
    id: "chatgpt-image-latest",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "OpenAI Máxima Qualidade (chatgpt-image-latest)",
    costSummary: "~US$ 0,034–0,04/img (~R$ 0,20–0,25)",
    usageSummary: "Melhor nitidez para artes com muito texto em português, mockups de sistema/celular e carrosséis elaborados (qualidade padrão econômica).",
  },
  {
    id: "gpt-image-1-mini",
    provider: "OPENAI_MINI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "OpenAI Econômica (gpt-image-1-mini • ~3x mais barata) — Padrão",
    costSummary: "~US$ 0,011/img (~R$ 0,06–0,07)",
    usageSummary: "Cerca de 3x mais barata na qualidade média; ótima para fotos de ambientes, paisagens ou artes simples com pouco texto.",
    isSystemDefault: true,
  },
  {
    id: "gpt-image-1.5",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "gpt-image-1.5 (OpenAI Intermediária)",
    costSummary: "US$ 8,00/1M in • US$ 32,00/1M out (~R$ 0,20–0,28/img)",
    usageSummary: "Boa consistência de produto e fidelidade de instruções em artes comerciais.",
  },
  {
    id: "gpt-image-2",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "gpt-image-2 (OpenAI Avançada)",
    costSummary: "US$ 8,00/1M in • US$ 30,00/1M out (~R$ 0,25–0,45/img)",
    usageSummary: "Nova geração visual OpenAI para composições complexas e alta aderência ao briefing.",
  },
];

export const AI_VIDEO_MODELS_CATALOG: AIModelCatalogOption[] = [
  {
    id: "motion-gemini-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "video",
    label: "Motion Reels Econômico (Gemini + Cloud Run FFmpeg) — Padrão",
    costSummary: "~US$ 0,03–0,07/Reels (~R$ 0,18–0,40 via cenas 9:16 + FFmpeg)",
    usageSummary: "Anima imagens/fotos 9:16 com zoom suave, transições, áudio e português 100% nítido no Cloud Run.",
    isSystemDefault: true,
  },
  {
    id: "veo-3.1-generate-001",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "video",
    label: "Google Veo 3.1 (Vídeo IA Generativo + Overlay Cloud Run)",
    costSummary: "~US$ 0,40–1,20/clipe (alto custo — recomendado uso pontual)",
    usageSummary: "Gera clipe em movimento real 9:16 por IA e aplica logo, headline e CTA perfeitos no Cloud Run FFmpeg.",
  },
  {
    id: "veo-2.0-generate-001",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "video",
    label: "Google Veo 2 (Vídeo IA Generativo + Overlay Cloud Run)",
    costSummary: "~US$ 0,30–0,80/clipe (custo elevado)",
    usageSummary: "Modelo Veo anterior para fundo em movimento realista com sobreposição limpa no Cloud Run.",
  },
  {
    id: "motion-openai-gpt",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "video",
    label: "Motion Reels (OpenAI Image + Cloud Run FFmpeg)",
    costSummary: "~US$ 0,04–0,09/Reels",
    usageSummary: "Gera arte vertical com OpenAI (chatgpt-image-latest) e anima o vídeo final no worker Cloud Run.",
  },
];

export const AI_SERVICE_DEFINITIONS: AIServiceCatalogDefinition[] = [
  {
    key: "post_copy",
    title: "1. Texto & Copywriting de Posts",
    subtitle: "Título da arte, subtítulo, benefícios, slides de carrossel, legenda e hashtags (Estúdio e Cron).",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.5-flash" },
  },
  {
    key: "photo_enhance",
    title: "2. Ambientação / Edição de Foto Real do Produto",
    subtitle: "Recria cenário e iluminação preservando o produto quando o post usa foto real em modo ENHANCE. Padrão econômico: gpt-image-1-mini.",
    category: "image",
    defaultPreference: { provider: "OPENAI_MINI", model: "gpt-image-1-mini" },
  },
  {
    key: "creative_image",
    title: "3. Geração de Arte / Criativo Completo 100% IA",
    subtitle: "Define o modelo exato para geração de artes completas 100% IA (1K). Padrão econômico: OpenAI gpt-image-1-mini.",
    category: "image",
    defaultPreference: { provider: "OPENAI_MINI", model: "gpt-image-1-mini" },
  },
  {
    key: "ads_parser",
    title: "4. Parser de Prompt de Campanha",
    subtitle: "Interpreta texto livre ao impulsionar um post (verba, cidade, WhatsApp, objetivo) na Meta Ads.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.5-flash" },
  },
  {
    key: "ads_advisor",
    title: "5. Consultor IA de Verba & Novos Ganchos",
    subtitle: "Cria 3 novos ganchos de copy com base nos top 5 posts impulsionados na aba Campanhas.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.5-flash" },
  },
  {
    key: "ads_diagnosis",
    title: "6. Diagnóstico IA de Métricas",
    subtitle: "Analisa métricas reais da conta ou campanha e gera resumo executivo, alertas e próximas ações.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.5-flash" },
  },
  {
    key: "assistant_chat",
    title: "7. Ajuda IA (Assistente do Painel)",
    subtitle: "Guia passo a passo de integrações (Meta, R2, TikTok) e criação de Assuntos após o onboarding.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.5-flash" },
  },
  {
    key: "reels_video",
    title: "8. Vídeo & Reels (Renderização Cloud Run + IA)",
    subtitle: "Define se o Reels usa cenas animadas econômicas (Motion) ou clipe generativo Google Veo antes do FFmpeg no Cloud Run.",
    category: "video",
    defaultPreference: { provider: "GEMINI", model: "motion-gemini-flash" },
  },
];

export function getServiceDefinition(
  key: AIServiceKey
): AIServiceCatalogDefinition {
  return (
    AI_SERVICE_DEFINITIONS.find((d) => d.key === key) ||
    AI_SERVICE_DEFINITIONS[0]
  );
}

export function getCatalogForService(
  key: AIServiceKey
): AIModelCatalogOption[] {
  const def = getServiceDefinition(key);
  if (def.category === "video") return AI_VIDEO_MODELS_CATALOG;
  return def.category === "image"
    ? AI_IMAGE_MODELS_CATALOG
    : AI_TEXT_MODELS_CATALOG;
}

export function encodeAIServiceOptionValue(pref: AIServicePreference): string {
  return `${pref.provider}::${pref.model}`;
}

export function decodeAIServiceOptionValue(
  raw: string,
  fallback: AIServicePreference
): AIServicePreference {
  const idx = raw.indexOf("::");
  if (idx <= 0) return fallback;
  const providerRaw = raw.slice(0, idx).trim().toUpperCase();
  const model = raw.slice(idx + 2).trim();
  if (
    (providerRaw === "GEMINI" ||
      providerRaw === "OPENAI" ||
      providerRaw === "OPENAI_MINI" ||
      providerRaw === "CLAUDE") &&
    model
  ) {
    return { provider: providerRaw, model };
  }
  return fallback;
}

export function defaultModelForTextProvider(provider: AIProvider): string {
  if (provider === "OPENAI") return "gpt-4.1-mini";
  if (provider === "CLAUDE") return "claude-sonnet-5-5";
  return "gemini-3.5-flash";
}

export function defaultPrefForImageProvider(
  provider: ImageAIProvider,
  serviceKey: "photo_enhance" | "creative_image"
): AIServicePreference {
  if (provider === "OPENAI") {
    return { provider: "OPENAI", model: "chatgpt-image-latest" };
  }
  if (provider === "OPENAI_MINI") {
    return { provider: "OPENAI_MINI", model: "gpt-image-1-mini" };
  }
  return {
    provider: "GEMINI",
    model:
      serviceKey === "photo_enhance"
        ? "gemini-3.1-flash-image"
        : "gemini-3-pro-image",
  };
}

export function getDefaultAIServicePreferences(): Record<
  AIServiceKey,
  AIServicePreference
> {
  return {
    post_copy: { ...getServiceDefinition("post_copy").defaultPreference },
    photo_enhance: { ...getServiceDefinition("photo_enhance").defaultPreference },
    creative_image: {
      ...getServiceDefinition("creative_image").defaultPreference,
    },
    ads_parser: { ...getServiceDefinition("ads_parser").defaultPreference },
    ads_advisor: { ...getServiceDefinition("ads_advisor").defaultPreference },
    ads_diagnosis: { ...getServiceDefinition("ads_diagnosis").defaultPreference },
    assistant_chat: { ...getServiceDefinition("assistant_chat").defaultPreference },
    reels_video: { ...getServiceDefinition("reels_video").defaultPreference },
  };
}

export function resolveCompanyAIServicePreferences(source?: {
  preferred_text_ai?: AIProvider;
  preferred_image_ai?: ImageAIProvider;
  ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
}): Record<AIServiceKey, AIServicePreference> {
  const defaults = getDefaultAIServicePreferences();
  const saved = source?.ai_service_preferences;

  const textProvider = source?.preferred_text_ai;
  const imageProvider = source?.preferred_image_ai;

  const legacyPostCopy: AIServicePreference = textProvider
    ? {
        provider: textProvider,
        model: defaultModelForTextProvider(textProvider),
      }
    : defaults.post_copy;

  const legacyPhotoEnhance: AIServicePreference = imageProvider
    ? defaultPrefForImageProvider(imageProvider, "photo_enhance")
    : defaults.photo_enhance;

  const legacyCreativeImage: AIServicePreference = imageProvider
    ? defaultPrefForImageProvider(imageProvider, "creative_image")
    : defaults.creative_image;

  const normalizeEntry = (
    key: AIServiceKey,
    fallback: AIServicePreference
  ): AIServicePreference => {
    const candidate = saved?.[key];
    if (!candidate?.provider || !candidate?.model) return fallback;
    const catalog = getCatalogForService(key);
    const matched = catalog.find(
      (item) =>
        item.provider === candidate.provider && item.id === candidate.model
    );
    return matched
      ? { provider: matched.provider, model: matched.id }
      : { provider: candidate.provider, model: candidate.model };
  };

  return {
    post_copy: normalizeEntry("post_copy", legacyPostCopy),
    photo_enhance: normalizeEntry("photo_enhance", legacyPhotoEnhance),
    creative_image: normalizeEntry("creative_image", legacyCreativeImage),
    ads_parser: normalizeEntry("ads_parser", defaults.ads_parser),
    ads_advisor: normalizeEntry("ads_advisor", defaults.ads_advisor),
    ads_diagnosis: normalizeEntry("ads_diagnosis", defaults.ads_diagnosis),
    assistant_chat: normalizeEntry("assistant_chat", defaults.assistant_chat),
    reels_video: normalizeEntry("reels_video", defaults.reels_video),
  };
}

export function sanitizeAIServicePreferencesInput(
  raw: unknown
): Partial<Record<AIServiceKey, AIServicePreference>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const out: Partial<Record<AIServiceKey, AIServicePreference>> = {};
  for (const def of AI_SERVICE_DEFINITIONS) {
    const item = record[def.key];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const provider = String(obj.provider || "")
      .trim()
      .toUpperCase();
    const model = String(obj.model || "").trim();
    if (!model) continue;
    const catalog = getCatalogForService(def.key);
    const validEntry = catalog.find(
      (opt) => opt.provider === provider && opt.id === model
    );
    if (validEntry) {
      out[def.key] = { provider: validEntry.provider, model: validEntry.id };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function findCatalogModelOption(
  key: AIServiceKey,
  pref: AIServicePreference
): AIModelCatalogOption | null {
  const catalog = getCatalogForService(key);
  return (
    catalog.find(
      (item) => item.provider === pref.provider && item.id === pref.model
    ) ||
    catalog.find((item) => item.id === pref.model) ||
    null
  );
}

export function toLegacyTextProvider(provider: AIServiceProvider): AIProvider {
  if (provider === "OPENAI" || provider === "OPENAI_MINI") return "OPENAI";
  if (provider === "CLAUDE") return "CLAUDE";
  return "GEMINI";
}

export function toLegacyImageProvider(
  provider: AIServiceProvider
): ImageAIProvider {
  if (provider === "OPENAI") return "OPENAI";
  if (provider === "OPENAI_MINI") return "OPENAI_MINI";
  return "GEMINI";
}

function resolveCatalogOverrideSelection(
  serviceKey: "post_copy" | "creative_image",
  legacyProvider?: AIServiceProvider | null,
  modelId?: string | null
): AIServicePreference | null {
  const catalog = getCatalogForService(serviceKey);
  const cleanModel = modelId?.trim();
  if (cleanModel) {
    const matched = catalog.find((item) => item.id === cleanModel);
    if (matched) {
      return { provider: matched.provider, model: matched.id };
    }
    if (legacyProvider) {
      return { provider: legacyProvider, model: cleanModel };
    }
  }
  if (legacyProvider) {
    if (serviceKey === "post_copy") {
      const textProv = toLegacyTextProvider(legacyProvider);
      return { provider: textProv, model: defaultModelForTextProvider(textProv) };
    }
    return defaultPrefForImageProvider(
      toLegacyImageProvider(legacyProvider),
      "creative_image"
    );
  }
  return null;
}

function decodeCatalogOverrideSelection(
  serviceKey: "post_copy" | "creative_image",
  raw?: string | null
): {
  provider: AIServiceProvider | null;
  model: string | null;
} {
  const catalog = getCatalogForService(serviceKey);
  const clean = String(raw || "").trim();
  if (!clean) {
    return { provider: null, model: null };
  }
  if (clean.includes("::")) {
    const idx = clean.indexOf("::");
    const provRaw = clean.slice(0, idx).trim().toUpperCase();
    const modelRaw = clean.slice(idx + 2).trim();
    const matched =
      catalog.find((item) => item.id === modelRaw && item.provider === provRaw) ||
      catalog.find((item) => item.id === modelRaw);
    if (matched) {
      return { provider: matched.provider, model: matched.id };
    }
  }
  const upper = clean.toUpperCase();
  if (
    serviceKey === "post_copy" &&
    (upper === "GEMINI" || upper === "OPENAI" || upper === "CLAUDE")
  ) {
    return {
      provider: upper,
      model: defaultModelForTextProvider(upper),
    };
  }
  if (
    serviceKey === "creative_image" &&
    (upper === "GEMINI" || upper === "OPENAI" || upper === "OPENAI_MINI")
  ) {
    const pref = defaultPrefForImageProvider(upper, "creative_image");
    return { provider: upper, model: pref.model };
  }
  const byModel = catalog.find((item) => item.id === clean);
  if (byModel) {
    return { provider: byModel.provider, model: byModel.id };
  }
  return { provider: null, model: null };
}

function resolveCatalogOverrideForSave(
  serviceKey: "post_copy" | "creative_image",
  rawSelection: string | null | undefined,
  companyIntegrations?: {
    preferred_text_ai?: AIProvider;
    preferred_image_ai?: ImageAIProvider;
    ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  }
): {
  provider: AIServiceProvider | null;
  model: string | null;
} {
  const defaultEncoded = encodeAIServiceOptionValue(
    resolveCompanyAIServicePreferences(companyIntegrations)[serviceKey]
  );
  const clean = String(rawSelection || "").trim();
  if (!clean || clean === defaultEncoded) {
    return { provider: null, model: null };
  }
  return decodeCatalogOverrideSelection(serviceKey, clean);
}

export function resolveTopicImageSelection(
  preferredImageAI?: ImageAIProvider | null,
  preferredImageModel?: string | null
): AIServicePreference | null {
  return resolveCatalogOverrideSelection(
    "creative_image",
    preferredImageAI,
    preferredImageModel
  );
}

export function encodeImageSelectionOverride(
  preferredImageAI?: ImageAIProvider | null,
  preferredImageModel?: string | null
): string {
  const pref = resolveTopicImageSelection(
    preferredImageAI,
    preferredImageModel
  );
  return pref ? encodeAIServiceOptionValue(pref) : "";
}

export function decodeImageSelectionOverride(raw?: string | null): {
  preferredImageAI: ImageAIProvider | null;
  preferredImageModel: string | null;
} {
  const res = decodeCatalogOverrideSelection("creative_image", raw);
  return {
    preferredImageAI: res.provider ? toLegacyImageProvider(res.provider) : null,
    preferredImageModel: res.model,
  };
}

export function resolveImageOverrideForSave(
  rawSelection: string | null | undefined,
  companyIntegrations?: {
    preferred_text_ai?: AIProvider;
    preferred_image_ai?: ImageAIProvider;
    ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  }
): {
  preferredImageAI: ImageAIProvider | null;
  preferredImageModel: string | null;
} {
  const res = resolveCatalogOverrideForSave(
    "creative_image",
    rawSelection,
    companyIntegrations
  );
  return {
    preferredImageAI: res.provider ? toLegacyImageProvider(res.provider) : null,
    preferredImageModel: res.model,
  };
}

export function resolveTopicTextSelection(
  preferredTextAI?: AIProvider | null,
  preferredTextModel?: string | null
): AIServicePreference | null {
  return resolveCatalogOverrideSelection(
    "post_copy",
    preferredTextAI,
    preferredTextModel
  );
}

export function encodeTextSelectionOverride(
  preferredTextAI?: AIProvider | null,
  preferredTextModel?: string | null
): string {
  const pref = resolveTopicTextSelection(preferredTextAI, preferredTextModel);
  return pref ? encodeAIServiceOptionValue(pref) : "";
}

export function decodeTextSelectionOverride(raw?: string | null): {
  preferredTextAI: AIProvider | null;
  preferredTextModel: string | null;
} {
  const res = decodeCatalogOverrideSelection("post_copy", raw);
  return {
    preferredTextAI: res.provider ? toLegacyTextProvider(res.provider) : null,
    preferredTextModel: res.model,
  };
}

export function resolveTextOverrideForSave(
  rawSelection: string | null | undefined,
  companyIntegrations?: {
    preferred_text_ai?: AIProvider;
    preferred_image_ai?: ImageAIProvider;
    ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  }
): {
  preferredTextAI: AIProvider | null;
  preferredTextModel: string | null;
} {
  const res = resolveCatalogOverrideForSave(
    "post_copy",
    rawSelection,
    companyIntegrations
  );
  return {
    preferredTextAI: res.provider ? toLegacyTextProvider(res.provider) : null,
    preferredTextModel: res.model,
  };
}
