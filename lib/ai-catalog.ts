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
    id: "gemini-3.8-flash",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.8-flash (Padrão Custo-Benefício)",
    costSummary: "~US$ 0,75/1M in • US$ 3,75/1M out (~R$ 0,014/exec. ou nível grátis no AI Studio)",
    usageSummary: "Padrão recomendado: rápido, modelo Flash oficial ativo do Google, excelente custo-benefício para copy em PT-BR e JSON estrito.",
    isSystemDefault: true,
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "GEMINI",
    groupLabel: "Google Gemini",
    category: "text",
    label: "gemini-3.5-flash-lite (Ultra Econômico Gemini)",
    costSummary: "~US$ 0,30/1M in • US$ 2,50/1M out (~R$ 0,008/exec.)",
    usageSummary: "Mais leve e barato no Gemini; ideal para parser de prompts e alto volume com custo mínimo.",
  },

  // OpenAI (GPT)
  {
    id: "gpt-6-luna",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-6-luna (Melhor Custo-Benefício OpenAI)",
    costSummary: "US$ 0,10/1M in • US$ 0,50/1M out (~R$ 0,002/exec.)",
    usageSummary: "Modelo econômico atual da OpenAI (substituto do gpt-5.4-nano): ultra barato, rápido e confiável para copy, parser e JSON estrito.",
  },
  {
    id: "gpt-5.4-mini",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.4-mini (Intermediário OpenAI)",
    costSummary: "US$ 0,75/1M in • US$ 4,50/1M out (~R$ 0,016/exec.)",
    usageSummary: "Equilíbrio moderno da OpenAI para legendas criativas de alta conversão, carrosséis e análises de campanhas.",
  },
  {
    id: "gpt-5.5",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "text",
    label: "gpt-5.5 (Máxima Capacidade OpenAI)",
    costSummary: "US$ 5,00/1M in • US$ 30,00/1M out (~R$ 0,11/exec.)",
    usageSummary: "Topo de linha OpenAI para textos estratégicos e diagnósticos complexos (maior custo por execução).",
  },

  // Anthropic Claude
  {
    id: "claude-haiku-5-5",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-haiku-5-5 (Melhor Custo-Benefício Claude)",
    costSummary: "US$ 0,10/1M in • US$ 0,50/1M out (~R$ 0,002/exec.)",
    usageSummary: "Modelo Claude mais rápido e barato da linha oficial; excelente custo-benefício para copy ágil e alto volume.",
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
    id: "claude-opus-5-5",
    provider: "CLAUDE",
    groupLabel: "Anthropic Claude",
    category: "text",
    label: "claude-opus-5-5 (Máxima Inteligência Claude)",
    costSummary: "US$ 4,00/1M in • US$ 20,00/1M out (~R$ 0,08/exec.)",
    usageSummary: "Maior profundidade de raciocínio Anthropic para diagnósticos executivos complexos.",
  },
];

const DEPRECATED_TEXT_MODEL_MAP: Record<
  string,
  { provider: AIServiceProvider; model: string }
> = {
  "gemini-3.5-flash": { provider: "GEMINI", model: "gemini-3.8-flash" },
  "gemini-3.6-flash": { provider: "GEMINI", model: "gemini-3.8-flash" },
  "gemini-3.7-flash": { provider: "GEMINI", model: "gemini-3.8-flash" },
  "gpt-5.4-nano": { provider: "OPENAI", model: "gpt-6-luna" },
  "gpt-4.1-mini": { provider: "OPENAI", model: "gpt-6-luna" },
  "gpt-4o-mini": { provider: "OPENAI", model: "gpt-6-luna" },
  "gpt-4.1": { provider: "OPENAI", model: "gpt-5.4-mini" },
  "gpt-5.4": { provider: "OPENAI", model: "gpt-5.5" },
  "claude-haiku-4-5-20251001": {
    provider: "CLAUDE",
    model: "claude-haiku-5-5",
  },
  "claude-sonnet-4-5-20250929": {
    provider: "CLAUDE",
    model: "claude-sonnet-5-5",
  },
  "claude-sonnet-4-6": { provider: "CLAUDE", model: "claude-sonnet-5-5" },
};

export function normalizeLegacyTextPreference(
  provider?: AIServiceProvider | null,
  model?: string | null
): AIServicePreference | null {
  const cleanModel = model?.trim();
  if (cleanModel && DEPRECATED_TEXT_MODEL_MAP[cleanModel]) {
    return DEPRECATED_TEXT_MODEL_MAP[cleanModel];
  }
  if (provider && cleanModel) {
    return { provider, model: cleanModel };
  }
  return null;
}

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

  // OpenAI Image (família oficial ativa 2.6 — qualidade padrão econômica)
  {
    id: "gpt-image-2.6-flare",
    provider: "OPENAI_MINI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "OpenAI Flare (gpt-image-2.6-flare • Mais Rápida e Econômica) — Padrão",
    costSummary: "~US$ 0,04/img (~R$ 0,24 na qualidade padrão)",
    usageSummary: "Melhor custo-benefício geral: geração rápida (~8s), ótima compatibilidade com textos em PT-BR e edição multi-imagem (qualidade padrão econômica).",
    isSystemDefault: true,
  },
  {
    id: "gpt-image-2.6-sunburst",
    provider: "OPENAI",
    groupLabel: "OpenAI (GPT)",
    category: "image",
    label: "OpenAI Sunburst (gpt-image-2.6-sunburst • Máxima Precisão)",
    costSummary: "~US$ 0,04–0,09/img (~R$ 0,24–0,55 por complexidade)",
    usageSummary: "Maior consistência visual para preservação detalhada de produtos, cenas complexas e múltiplos textos em português (qualidade padrão econômica).",
  },
];

const DEPRECATED_OPENAI_IMAGE_MODEL_MAP: Record<
  string,
  { provider: AIServiceProvider; model: string }
> = {
  "gpt-image-1-mini": { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" },
  "chatgpt-image-latest": {
    provider: "OPENAI",
    model: "gpt-image-2.6-sunburst",
  },
  "gpt-image-1.5": { provider: "OPENAI", model: "gpt-image-2.6-sunburst" },
  "gpt-image-1": { provider: "OPENAI", model: "gpt-image-2.6-sunburst" },
  "gpt-image-2": { provider: "OPENAI", model: "gpt-image-2.6-sunburst" },
};

export function normalizeLegacyImagePreference(
  provider?: AIServiceProvider | null,
  model?: string | null
): AIServicePreference | null {
  const cleanModel = model?.trim();
  if (cleanModel && DEPRECATED_OPENAI_IMAGE_MODEL_MAP[cleanModel]) {
    return DEPRECATED_OPENAI_IMAGE_MODEL_MAP[cleanModel];
  }
  if (cleanModel && cleanModel === "gpt-image-2.6-flare") {
    return { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" };
  }
  if (cleanModel && cleanModel === "gpt-image-2.6-sunburst") {
    return { provider: "OPENAI", model: "gpt-image-2.6-sunburst" };
  }
  if (provider && cleanModel) {
    return { provider, model: cleanModel };
  }
  return null;
}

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
    usageSummary: "Gera arte vertical com OpenAI (gpt-image-2.6-flare) e anima o vídeo final no worker Cloud Run.",
  },
];

export const AI_SERVICE_DEFINITIONS: AIServiceCatalogDefinition[] = [
  {
    key: "post_copy",
    title: "1. Texto & Copywriting de Posts",
    subtitle: "Título da arte, subtítulo, benefícios, slides de carrossel, legenda e hashtags (Estúdio e Cron). Padrão custo-benefício: gemini-3.8-flash.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.8-flash" },
  },
  {
    key: "photo_enhance",
    title: "2. Ambientação / Edição de Foto Real do Produto",
    subtitle: "Recria cenário e iluminação preservando o produto quando o post usa foto real em modo ENHANCE. Padrão custo-benefício: OpenAI gpt-image-2.6-flare.",
    category: "image",
    defaultPreference: { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" },
  },
  {
    key: "creative_image",
    title: "3. Geração de Arte / Criativo Completo 100% IA",
    subtitle: "Define o modelo para geração livre 100% IA via prompt (1K/1024px). Padrão custo-benefício: OpenAI gpt-image-2.6-flare.",
    category: "image",
    defaultPreference: { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" },
  },
  {
    key: "ads_parser",
    title: "4. Parser de Prompt de Campanha",
    subtitle: "Interpreta texto livre ao impulsionar um post (verba, cidade, WhatsApp, objetivo) na Meta Ads. Padrão custo-benefício: gemini-3.8-flash.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.8-flash" },
  },
  {
    key: "ads_advisor",
    title: "5. Consultor IA de Verba & Novos Ganchos",
    subtitle: "Cria 3 novos ganchos de copy com base nos top 5 posts impulsionados na aba Campanhas. Padrão custo-benefício: gemini-3.8-flash.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.8-flash" },
  },
  {
    key: "ads_diagnosis",
    title: "6. Diagnóstico IA de Métricas",
    subtitle: "Analisa métricas reais da conta ou campanha e gera resumo executivo, alertas e próximas ações. Padrão custo-benefício: gemini-3.8-flash.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.8-flash" },
  },
  {
    key: "assistant_chat",
    title: "7. Ajuda IA (Assistente do Painel)",
    subtitle: "Guia passo a passo de integrações (Meta, R2, TikTok) e criação de Assuntos após o onboarding. Padrão custo-benefício: gemini-3.8-flash.",
    category: "text",
    defaultPreference: { provider: "GEMINI", model: "gemini-3.8-flash" },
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
  if (provider === "OPENAI") return "gpt-6-luna";
  if (provider === "CLAUDE") return "claude-haiku-5-5";
  return "gemini-3.8-flash";
}

export function defaultPrefForImageProvider(
  provider: ImageAIProvider,
  serviceKey: "photo_enhance" | "creative_image"
): AIServicePreference {
  if (provider === "OPENAI") {
    return { provider: "OPENAI", model: "gpt-image-2.6-sunburst" };
  }
  if (provider === "OPENAI_MINI") {
    return { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" };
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
    const migrated =
      key === "photo_enhance" || key === "creative_image"
        ? normalizeLegacyImagePreference(candidate.provider, candidate.model)
        : getServiceDefinition(key).category === "text"
          ? normalizeLegacyTextPreference(candidate.provider, candidate.model)
          : null;
    const effectiveCandidate = migrated || candidate;
    const catalog = getCatalogForService(key);
    const matched = catalog.find(
      (item) =>
        item.provider === effectiveCandidate.provider &&
        item.id === effectiveCandidate.model
    );
    return matched
      ? { provider: matched.provider, model: matched.id }
      : {
          provider: effectiveCandidate.provider,
          model: effectiveCandidate.model,
        };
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
  const migrated =
    serviceKey === "creative_image"
      ? normalizeLegacyImagePreference(legacyProvider, modelId)
      : normalizeLegacyTextPreference(legacyProvider, modelId);
  const cleanModel = (migrated?.model || modelId)?.trim();
  const effectiveProvider = migrated?.provider || legacyProvider;
  if (cleanModel) {
    const matched = catalog.find((item) => item.id === cleanModel);
    if (matched) {
      return { provider: matched.provider, model: matched.id };
    }
    if (effectiveProvider) {
      return { provider: effectiveProvider, model: cleanModel };
    }
  }
  if (effectiveProvider) {
    if (serviceKey === "post_copy") {
      const textProv = toLegacyTextProvider(effectiveProvider);
      return { provider: textProv, model: defaultModelForTextProvider(textProv) };
    }
    return defaultPrefForImageProvider(
      toLegacyImageProvider(effectiveProvider),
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
    const migrated =
      serviceKey === "creative_image"
        ? normalizeLegacyImagePreference(
            provRaw as AIServiceProvider,
            modelRaw
          )
        : normalizeLegacyTextPreference(
            provRaw as AIServiceProvider,
            modelRaw
          );
    const effProv = migrated?.provider || provRaw;
    const effModel = migrated?.model || modelRaw;
    const matched =
      catalog.find((item) => item.id === effModel && item.provider === effProv) ||
      catalog.find((item) => item.id === effModel);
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
  const byModel =
    catalog.find((item) => item.id === clean) ||
    (() => {
      const migrated =
        serviceKey === "creative_image"
          ? normalizeLegacyImagePreference(null, clean)
          : normalizeLegacyTextPreference(null, clean);
      return migrated
        ? catalog.find(
            (item) =>
              item.id === migrated.model && item.provider === migrated.provider
          )
        : undefined;
    })();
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
