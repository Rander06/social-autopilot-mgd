import {
  type AIServiceKey,
  type AIServicePreference,
  resolveCompanyAIServicePreferences,
} from "./ai-catalog";
import type { AssistantNavigationTarget } from "./assistant-knowledge";
import { NICHE_TOPIC_TEMPLATES } from "./presets";
import {
  AdAccountBillingInfo,
  AdAccountConfig,
  AdCampaignRecord,
  AdInsightsDailyPoint,
  AdInsightsWindow,
  AdInsightsWindowMetrics,
  AIProvider,
  BrandSettings,
  GeneratedContentPayload,
  ImageAIProvider,
  PostFormat,
  PostHistoryItem,
  PublishTargets,
  Topic,
  TopicCategory,
} from "./types";

export const DEMO_COMPANY_ID = "comp-fashion-demo";

export const DEMO_MODE_READONLY_MESSAGE =
  "Conta Demonstração protegida: crie sua própria conta para editar assuntos, salvar credenciais reais ou publicar em redes sociais.";

export function isDemoCompany(companyId?: string | null): boolean {
  return String(companyId || "").trim() === DEMO_COMPANY_ID;
}

export function isDemoVisitorSession(
  role?: string | null,
  companyId?: string | null
): boolean {
  return role !== "SUPER_ADMIN" && isDemoCompany(companyId);
}

function isoDaysAgo(days: number, hour = 14): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

function isoDateDaysAgo(days: number): string {
  return isoDaysAgo(days, 12).slice(0, 10);
}

export const MGD_SOURCE_COMPANY_ID = "comp-mgd";

export function buildDemoMirrorPostFromMgd(
  mgdPosts: PostHistoryItem[]
): PostHistoryItem | null {
  const candidates = (mgdPosts || []).filter(
    (p) =>
      p.company_id === MGD_SOURCE_COMPANY_ID &&
      Array.isArray(p.image_urls_json) &&
      p.image_urls_json.some((u) => /^https?:\/\//i.test(String(u || "").trim()))
  );
  if (candidates.length === 0) return null;

  const isPureAi = (p: PostHistoryItem) =>
    !p.content_json?.original_photo_url && !p.content_json?.enhanced_photo_url;

  const picked =
    candidates.find((p) => p.status === "PUBLISHED" && isPureAi(p)) ||
    candidates.find((p) => isPureAi(p)) ||
    candidates.find((p) => p.status === "PUBLISHED") ||
    candidates[0];

  const cleanImages = picked.image_urls_json
    .map((u) => String(u || "").trim())
    .filter((u) => /^https?:\/\//i.test(u));
  if (cleanImages.length === 0) return null;

  const cleanStoryImages = Array.isArray(picked.story_image_urls_json)
    ? picked.story_image_urls_json
        .map((u) => String(u || "").trim())
        .filter((u) => /^https?:\/\//i.test(u))
    : undefined;

  return {
    id: `demo-mgd-showcase-${picked.id}`,
    company_id: DEMO_COMPANY_ID,
    topic_id: "top-demo-pilotflow",
    category_name: "Sistema PilotFlow (Exemplo)",
    topic_title: picked.topic_title?.trim()
      ? `${picked.topic_title.trim()} • Exemplo 100% IA`
      : "Sistema de Posts PilotFlow — Exemplo 100% IA",
    ai_provider_used: picked.ai_provider_used || "GEMINI",
    format: picked.format || "SINGLE",
    aspect_ratio: picked.aspect_ratio || "4:5",
    slides_count: cleanImages.length,
    headline: picked.headline || picked.content_json?.headline_arte || "POST GERADO 100% COM IA",
    content_json: {
      tema_visual: picked.content_json?.tema_visual || "Exemplo Real 100% IA",
      headline_arte:
        picked.content_json?.headline_arte || picked.headline || "POST GERADO 100% COM IA",
      subtitulo_arte: picked.content_json?.subtitulo_arte || "",
      dor_vs_solucao: picked.content_json?.dor_vs_solucao || "",
      destaque_selo: picked.content_json?.destaque_selo || "100% IA",
      beneficios: Array.isArray(picked.content_json?.beneficios)
        ? picked.content_json.beneficios
        : [],
      slides: Array.isArray(picked.content_json?.slides)
        ? picked.content_json.slides
        : [],
      legenda: picked.content_json?.legenda || "",
      hashtags: picked.content_json?.hashtags || "",
      image_provider_used: picked.content_json?.image_provider_used || picked.ai_provider_used || "GEMINI",
    },
    image_urls_json: cleanImages,
    story_image_urls_json:
      cleanStoryImages && cleanStoryImages.length > 0 ? cleanStoryImages : undefined,
    publish_targets: { ...DEMO_DEFAULT_TARGETS },
    ig_post_id: "demo_ig_mgd_real",
    fb_post_id: "demo_fb_mgd_real",
    tiktok_post_id: null,
    status: "PUBLISHED",
    logs_json: [
      "[Demo] Exemplo real de post gerado 100% com IA (Meu Gestor Digital) exibido na vitrine de demonstração.",
    ],
    created_at: new Date().toISOString(),
  };
}

const DEMO_DEFAULT_TARGETS: PublishTargets = {
  ig_feed: true,
  fb_feed: true,
  ig_stories: true,
  fb_stories: false,
  ig_reels: false,
  fb_reels: false,
  tiktok_feed: false,
};

export function getDemoShowcaseTopicCategories(): TopicCategory[] {
  const nowIso = isoDaysAgo(10);
  return [
    {
      id: "topcat-demo-moda",
      company_id: DEMO_COMPANY_ID,
      name: "Moda & Coleções",
      created_at: nowIso,
    },
    {
      id: "topcat-demo-pilotflow",
      company_id: DEMO_COMPANY_ID,
      name: "Sistema PilotFlow (Exemplo)",
      created_at: nowIso,
    },
  ];
}

export function getDemoShowcaseTopics(): Topic[] {
  const tplRedes =
    NICHE_TOPIC_TEMPLATES.find((t) => t.id === "redes-sociais-ia") ||
    NICHE_TOPIC_TEMPLATES[3] ||
    NICHE_TOPIC_TEMPLATES[0];
  const tplCalcados =
    NICHE_TOPIC_TEMPLATES.find((t) => t.id === "calcados") ||
    NICHE_TOPIC_TEMPLATES[4] ||
    NICHE_TOPIC_TEMPLATES[0];
  const tplIntimas =
    NICHE_TOPIC_TEMPLATES.find((t) => t.id === "roupas-intimas") ||
    NICHE_TOPIC_TEMPLATES[5] ||
    NICHE_TOPIC_TEMPLATES[0];
  const tplJeans =
    NICHE_TOPIC_TEMPLATES.find((t) => t.id === "calca-jeans") ||
    NICHE_TOPIC_TEMPLATES[6] ||
    NICHE_TOPIC_TEMPLATES[0];

  return [
    {
      id: "top-demo-pilotflow",
      company_id: DEMO_COMPANY_ID,
      category_name: "Sistema PilotFlow (Exemplo)",
      title: `Sistema de Posts PilotFlow — ${tplRedes.title}`,
      niche_template: tplRedes.id,
      prompt_instructions: tplRedes.prompt_instructions,
      offer_price: tplRedes.offer_price,
      benefits_json: tplRedes.benefits,
      post_format: "CAROUSEL",
      slides_count: 3,
      aspect_ratio: "4:5",
      approval_mode: "AUTO",
      ai_photo_mode: "NONE",
      ai_photo_prompt: tplRedes.ai_photo_prompt || null,
      publish_to_stories: true,
      publish_targets: { ...DEMO_DEFAULT_TARGETS },
      schedule_days: [0, 1, 3, 5],
      schedule_time: "10:00,15:00",
      schedule_times: ["10:00", "15:00"],
      is_active: true,
      last_posted_at: isoDaysAgo(3, 15),
      created_at: isoDaysAgo(10),
    },
    {
      id: "top-demo-calcados",
      company_id: DEMO_COMPANY_ID,
      category_name: "Moda & Coleções",
      title: tplCalcados.title,
      niche_template: tplCalcados.id,
      prompt_instructions: tplCalcados.prompt_instructions,
      offer_price: tplCalcados.offer_price,
      benefits_json: tplCalcados.benefits,
      post_format: "SINGLE",
      slides_count: 1,
      aspect_ratio: "4:5",
      approval_mode: "AUTO",
      ai_photo_mode: "ENHANCE",
      ai_photo_prompt: tplCalcados.ai_photo_prompt || null,
      publish_to_stories: true,
      publish_targets: { ...DEMO_DEFAULT_TARGETS },
      schedule_days: [1, 4],
      schedule_time: "09:30,18:30",
      schedule_times: ["09:30", "18:30"],
      is_active: true,
      last_posted_at: isoDaysAgo(1, 18),
      created_at: isoDaysAgo(10),
    },
    {
      id: "top-demo-intimas",
      company_id: DEMO_COMPANY_ID,
      category_name: "Moda & Coleções",
      title: tplIntimas.title,
      niche_template: tplIntimas.id,
      prompt_instructions: tplIntimas.prompt_instructions,
      offer_price: tplIntimas.offer_price,
      benefits_json: tplIntimas.benefits,
      post_format: "CAROUSEL",
      slides_count: 2,
      aspect_ratio: "4:5",
      approval_mode: "DRAFT",
      ai_photo_mode: "ENHANCE",
      ai_photo_prompt: tplIntimas.ai_photo_prompt || null,
      publish_to_stories: false,
      publish_targets: { ...DEMO_DEFAULT_TARGETS, ig_stories: false },
      schedule_days: [2, 6],
      schedule_time: "11:00,20:00",
      schedule_times: ["11:00", "20:00"],
      is_active: true,
      last_posted_at: isoDaysAgo(2, 20),
      created_at: isoDaysAgo(10),
    },
    {
      id: "top-demo-jeans",
      company_id: DEMO_COMPANY_ID,
      category_name: "Moda & Coleções",
      title: tplJeans.title,
      niche_template: tplJeans.id,
      prompt_instructions: tplJeans.prompt_instructions,
      offer_price: tplJeans.offer_price,
      benefits_json: tplJeans.benefits,
      post_format: "SINGLE",
      slides_count: 1,
      aspect_ratio: "1:1",
      approval_mode: "AUTO",
      ai_photo_mode: "ENHANCE",
      ai_photo_prompt: tplJeans.ai_photo_prompt || null,
      publish_to_stories: false,
      publish_targets: { ...DEMO_DEFAULT_TARGETS, ig_stories: false },
      schedule_days: [3, 5],
      schedule_time: "12:00,19:00",
      schedule_times: ["12:00", "19:00"],
      is_active: true,
      last_posted_at: isoDaysAgo(4, 12),
      created_at: isoDaysAgo(10),
    },
  ];
}

export function enrichDemoWorkspaceTopics(existingTopics: Topic[]): Topic[] {
  const showcaseTopics = getDemoShowcaseTopics();
  if (existingTopics.length === 0) {
    return showcaseTopics;
  }

  const byId = new Map(showcaseTopics.map((t) => [t.id, t]));
  const merged: Topic[] = existingTopics.map((t) => {
    const templateMatch = byId.get(t.id);
    if (!templateMatch) return t;
    const hasCustomDays = Array.isArray(t.schedule_days) && t.schedule_days.length > 0;
    const hasMultiTimes =
      Array.isArray(t.schedule_times) && t.schedule_times.length > 1;
    return {
      ...t,
      category_name: t.category_name?.trim() || templateMatch.category_name,
      schedule_days: hasCustomDays ? t.schedule_days : templateMatch.schedule_days,
      schedule_time: hasMultiTimes
        ? t.schedule_time
        : templateMatch.schedule_time,
      schedule_times: hasMultiTimes
        ? t.schedule_times
        : templateMatch.schedule_times,
      publish_targets: t.publish_targets || templateMatch.publish_targets,
      last_posted_at: t.last_posted_at || templateMatch.last_posted_at,
    };
  });

  const hasPilotFlowTopic = merged.some(
    (t) =>
      t.id === "top-demo-pilotflow" ||
      t.niche_template === "redes-sociais-ia" ||
      t.title.toLowerCase().includes("pilotflow")
  );
  if (!hasPilotFlowTopic) {
    const pf = showcaseTopics.find((t) => t.id === "top-demo-pilotflow");
    if (pf) merged.unshift(pf);
  }

  return merged;
}

export function enrichDemoWorkspaceCategories(
  existing: TopicCategory[],
  topics: Topic[]
): TopicCategory[] {
  const defaults = getDemoShowcaseTopicCategories();
  const seen = new Set(existing.map((c) => c.name.trim().toLowerCase()));
  const merged = [...existing];
  for (const d of defaults) {
    if (!seen.has(d.name.trim().toLowerCase())) {
      merged.push(d);
      seen.add(d.name.trim().toLowerCase());
    }
  }
  for (const t of topics) {
    const cat = t.category_name?.trim();
    if (cat && !seen.has(cat.toLowerCase())) {
      merged.push({
        id: `topcat-demo-${seen.size + 1}`,
        company_id: DEMO_COMPANY_ID,
        name: cat,
        created_at: t.created_at,
      });
      seen.add(cat.toLowerCase());
    }
  }
  return merged;
}

export function getDemoShowcasePosts(topics?: Topic[]): PostHistoryItem[] {
  const findTopicId = (fallbackId: string, keyword: string) =>
    topics?.find(
      (t) =>
        t.id === fallbackId ||
        t.title.toLowerCase().includes(keyword.toLowerCase())
    )?.id || fallbackId;

  return [
    {
      id: "demo-post-pilotflow",
      company_id: DEMO_COMPANY_ID,
      topic_id: findTopicId("top-demo-pilotflow", "pilotflow"),
      topic_title: "Sistema de Posts PilotFlow — Gestão & Automação IA",
      ai_provider_used: "GEMINI",
      format: "CAROUSEL",
      aspect_ratio: "4:5",
      slides_count: 3,
      headline: "POSTS AUTOMÁTICOS IA",
      content_json: {
        tema_visual: "Sistema PilotFlow — Exemplo Pronto",
        headline_arte: "POSTS AUTOMÁTICOS IA",
        subtitulo_arte:
          "Crie, agende na grade semanal e impulsione no piloto automático",
        dor_vs_solucao:
          "Pare de perder horas tentando pensar no que postar todo dia.",
        destaque_selo: "SISTEMA PILOTFLOW",
        beneficios: [
          "Agenda automática por dias e horários",
          "Artes e legendas prontas com IA",
          "Gestão e alertas de Meta Ads integrados",
        ],
        slides: [
          {
            badge: "SLIDE 1",
            title: "Agenda semanal no automático",
            body: "Defina seus assuntos, dias e horários e deixe a IA criar.",
          },
          {
            badge: "SLIDE 2",
            title: "Identidade visual da sua marca",
            body: "Logo, cores e CTA aplicados automaticamente em cada arte.",
          },
          {
            badge: "SLIDE 3",
            title: "Tráfego pago inteligente",
            body: "Acompanhe CPA, ROAS e vereditos ESCALAR/PAUSAR no mesmo painel.",
          },
        ],
        legenda:
          "Exemplo pronto do Sistema de Posts PilotFlow!\n\nOrganize seus assuntos por categoria, defina dias e horários na grade semanal e automatize publicações no Instagram e Facebook.\n\nTeste agora no Estúdio ou fale com nossa equipe no WhatsApp!",
        hashtags:
          "#PilotFlow #AutomacaoDeRedes #MarketingDigital #PostsAutomaticos",
      },
      image_urls_json: [
        "/demo/pilotflow-sistema.svg",
        "/demo/calcados-verao.svg",
        "/demo/jeans-modelador.svg",
      ],
      publish_targets: {
        ig_feed: true,
        fb_feed: true,
        ig_stories: true,
        fb_stories: false,
        ig_reels: false,
        fb_reels: false,
        tiktok_feed: false,
      },
      ig_post_id: "demo_ig_179000",
      fb_post_id: "demo_fb_179000",
      status: "PUBLISHED",
      logs_json: [
        "[Demo] Post modelo do sistema PilotFlow carregado na vitrine.",
      ],
      created_at: isoDaysAgo(0, 10),
    },
    {
      id: "demo-post-calcados",
      company_id: DEMO_COMPANY_ID,
      topic_id: findTopicId("top-demo-calcados", "calçado"),
      topic_title: "Calçados Femininos — Coleção Verão",
      ai_provider_used: "GEMINI",
      format: "SINGLE",
      aspect_ratio: "4:5",
      slides_count: 1,
      headline: "SANDÁLIA VERÃO CONFORTO",
      content_json: {
        tema_visual: "Vitrine Fashion Store — Verão",
        headline_arte: "SANDÁLIA VERÃO CONFORTO",
        subtitulo_arte: "Palmilha anatômica e tiras macias que acompanham seu ritmo",
        dor_vs_solucao:
          "Chega de sandálias que machucam no fim do dia: leveza do trabalho ao passeio.",
        destaque_selo: "ENVIO HOJE",
        beneficios: [
          "Palmilha soft com amortecimento",
          "Numeração do 34 ao 40",
          "Troca fácil garantida",
        ],
        legenda:
          "O modelo mais pedido da Vitrine Fashion Store voltou em todas as numerações!\n\nConforto real da manhã até a noite, com envio rápido para todo o Brasil.\n\nComente EU QUERO ou toque no link da bio para escolher sua cor no WhatsApp.",
        hashtags:
          "#ModaFeminina #CalcadosFemininos #SandaliaConfortavel #VitrineFashionStore",
        slides: [],
      },
      image_urls_json: ["/demo/calcados-verao.svg"],
      publish_targets: {
        ig_feed: true,
        fb_feed: true,
        ig_stories: true,
        fb_stories: false,
        ig_reels: false,
        fb_reels: false,
        tiktok_feed: false,
      },
      ig_post_id: "demo_ig_179001",
      fb_post_id: "demo_fb_179001",
      status: "PUBLISHED",
      logs_json: [
        "[Demo] Post publicado na vitrine de exemplo para demonstração.",
      ],
      created_at: isoDaysAgo(1, 18),
    },
    {
      id: "demo-post-intima",
      company_id: DEMO_COMPANY_ID,
      topic_id: findTopicId("top-demo-intimas", "íntima"),
      topic_title: "Moda Íntima — Renda & Conforto",
      ai_provider_used: "GEMINI",
      format: "CAROUSEL",
      aspect_ratio: "4:5",
      slides_count: 2,
      headline: "CONJUNTO RENDA SOFT",
      content_json: {
        tema_visual: "Vitrine Fashion Store — Delicado",
        headline_arte: "CONJUNTO RENDA SOFT",
        subtitulo_arte: "Modelagem que abraça o corpo sem marcar na roupa",
        dor_vs_solucao:
          "Renda antialérgica com toque macio para usar o dia inteiro com segurança.",
        destaque_selo: "P AO GG",
        beneficios: [
          "Renda antialérgica de alta elasticidade",
          "Alças reforçadas com regulagem",
          "Embalagem discreta para todo Brasil",
        ],
        slides: [
          {
            badge: "SLIDE 1",
            title: "Conforto sem abrir mão da elegância",
            body: "Tecido respirável com acabamento delicado que não aperta.",
          },
          {
            badge: "SLIDE 2",
            title: "Do P ao GG pronta entrega",
            body: "Consulte cores disponíveis direto no nosso atendimento.",
          },
        ],
        legenda:
          "Você merece se sentir linda e confortável todos os dias.\n\nNossa linha Renda Soft combina sustentação leve com toque acetinado e zero transparência.\n\nChame no WhatsApp para garantir o seu tamanho antes que acabe!",
        hashtags:
          "#ModaIntima #LingerieConfortavel #Autoestima #VitrineFashionStore",
      },
      image_urls_json: ["/demo/moda-intima.svg", "/demo/calcados-verao.svg"],
      publish_targets: {
        ig_feed: true,
        fb_feed: true,
        ig_stories: false,
        fb_stories: false,
        ig_reels: false,
        fb_reels: false,
        tiktok_feed: false,
      },
      status: "PENDING_APPROVAL",
      logs_json: [
        "[Demo] Rascunho de aprovação manual preparado na vitrine de demonstração.",
      ],
      created_at: isoDaysAgo(2, 20),
    },
    {
      id: "demo-post-jeans",
      company_id: DEMO_COMPANY_ID,
      topic_id: findTopicId("top-demo-jeans", "jeans"),
      topic_title: "Jeans Premium Modelador",
      ai_provider_used: "OPENAI",
      format: "SINGLE",
      aspect_ratio: "1:1",
      slides_count: 1,
      headline: "JEANS CINTURA ALTA",
      content_json: {
        tema_visual: "Vitrine Fashion Store — Denim",
        headline_arte: "JEANS CINTURA ALTA",
        subtitulo_arte: "Elastano premium que modela sem lacear ao longo do dia",
        dor_vs_solucao:
          "Cós anatômico que não dobra e veste perfeitamente em todos os biotipos.",
        destaque_selo: "36 AO 46",
        beneficios: [
          "2% de elastano de alta recuperação",
          "Lavagem versátil para dia e noite",
          "Envio em até 24h úteis",
        ],
        legenda:
          "Aquele jeans coringa que alonga a silhueta e combina com salto, tênis ou rasteira!\n\nModelagem cintura alta do 36 ao 46 com caimento impecável.\n\nToque no botão e fale com nossas consultoras no WhatsApp.",
        hashtags:
          "#JeansModelador #DenimFeminino #LookDoDia #VitrineFashionStore",
        slides: [],
      },
      image_urls_json: ["/demo/jeans-modelador.svg"],
      publish_targets: {
        ig_feed: true,
        fb_feed: true,
        ig_stories: false,
        fb_stories: false,
        ig_reels: false,
        fb_reels: false,
        tiktok_feed: false,
      },
      ig_post_id: "demo_ig_179003",
      fb_post_id: "demo_fb_179003",
      status: "PUBLISHED",
      logs_json: [
        "[Demo] Post publicado automaticamente na vitrine de exemplo.",
      ],
      created_at: isoDaysAgo(4, 12),
    },
  ];
}

function buildDemoWindowMetrics(
  spend: number,
  impressions: number,
  clicks: number,
  conversions: number,
  revenue: number
): AdInsightsWindowMetrics {
  const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
  const cpc = clicks > 0 ? Number((spend / clicks).toFixed(2)) : 0;
  const cpm = impressions > 0 ? Number(((spend / impressions) * 1000).toFixed(2)) : 0;
  const cpa = conversions > 0 ? Number((spend / conversions).toFixed(2)) : null;
  const roas = spend > 0 ? Number((revenue / spend).toFixed(2)) : null;
  return {
    spend,
    impressions,
    clicks,
    ctr,
    cpc,
    cpm,
    frequency: 1.42,
    conversions,
    revenue,
    cpl: cpa,
    cpa,
    roas,
  };
}

function buildDemoDailySeries(totalSpend: number, totalConversions: number): AdInsightsDailyPoint[] {
  const weights = [0.11, 0.13, 0.12, 0.15, 0.16, 0.18, 0.15];
  return weights.map((w, idx) => {
    const spend = Number((totalSpend * w).toFixed(2));
    const conversions = Math.max(0, Math.round(totalConversions * w));
    const clicks = Math.max(4, Math.round(spend * 2.4));
    const impressions = Math.round(clicks * 38);
    const revenue = Number((conversions * 139.9).toFixed(2));
    return {
      date: isoDateDaysAgo(6 - idx),
      spend,
      impressions,
      clicks,
      ctr: Number(((clicks / Math.max(impressions, 1)) * 100).toFixed(2)),
      cpc: Number((spend / Math.max(clicks, 1)).toFixed(2)),
      conversions,
      revenue,
    };
  });
}

function buildDemoWindows(
  spend: number,
  impressions: number,
  clicks: number,
  conversions: number,
  revenue: number
): Partial<Record<AdInsightsWindow, AdInsightsWindowMetrics>> {
  return {
    "4d": buildDemoWindowMetrics(
      Number((spend * 0.58).toFixed(2)),
      Math.round(impressions * 0.58),
      Math.round(clicks * 0.58),
      Math.max(0, Math.round(conversions * 0.58)),
      Number((revenue * 0.58).toFixed(2))
    ),
    "7d": buildDemoWindowMetrics(spend, impressions, clicks, conversions, revenue),
    "14d": buildDemoWindowMetrics(spend, impressions, clicks, conversions, revenue),
    "30d": buildDemoWindowMetrics(spend, impressions, clicks, conversions, revenue),
  };
}

export function getDemoShowcaseAdsState(
  companyId: string,
  integrations: {
    preferred_text_ai?: AIProvider;
    preferred_image_ai?: ImageAIProvider;
    ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  }
) {
  const nowIso = new Date().toISOString();
  const demoAccount: AdAccountConfig = {
    id: "adacc-demo-fashion-1",
    company_id: companyId,
    provider: "META",
    ad_account_id: "act_demo_fashion_01",
    account_name: "Vitrine Fashion Ads (Demonstração)",
    business_id: "bm_demo_01",
    business_name: "Vitrine Fashion Store BM (Demo)",
    currency: "BRL",
    account_status: 1,
    is_default: true,
    preferred_ai_provider: "AUTO",
    cpa_maximo: 28,
    roas_minimo: 2.5,
    amostra_minima_cliques: 40,
    link_destino_padrao: "https://wa.me/5511999999999",
    localizacao_base: "São Paulo, SP • Raio 40km",
    auto_pause_enabled: true,
    created_at: isoDaysAgo(10),
    updated_at: nowIso,
  };

  const ad1Windows = buildDemoWindows(142.5, 16800, 412, 11, 1538.9);
  const ad2Windows = buildDemoWindows(88.4, 9400, 198, 4, 559.6);
  const ad3Windows = buildDemoWindows(0, 0, 0, 0, 0);
  const cmp1Daily = buildDemoDailySeries(230.9, 15);
  const cmp1Windows = buildDemoWindows(230.9, 26200, 610, 15, 2098.5);

  const cmp2Windows = buildDemoWindows(76.2, 7100, 94, 1, 129.9);
  const cmp2Daily = buildDemoDailySeries(76.2, 1);

  const campaigns: AdCampaignRecord[] = [
    {
      id: "adcmp-demo-verao",
      company_id: companyId,
      ad_account_id: demoAccount.ad_account_id,
      post_id: "demo-post-calcados",
      provider: "META",
      channel: "INSTAGRAM",
      name: "Vendas • Coleção Verão Calçados & Moda Feminina (Demo)",
      objective: "OUTCOME_ENGAGEMENT",
      optimization_goal: "CONVERSATIONS",
      daily_budget_cents: 5000,
      currency: "BRL",
      targeting_json: {
        geo_label: "São Paulo, SP + Capitais",
        age_min: 22,
        age_max: 48,
        _adset_name: "Mulheres 22–48 • Moda & Calçados",
      },
      user_prompt:
        "Campanha WhatsApp focada em sandálias e conjuntos de verão com envio imediato.",
      meta_campaign_id: "demo_meta_cmp_01",
      meta_adset_id: "demo_meta_set_01",
      status: "ACTIVE",
      last_verdict: "ESCALAR",
      last_verdict_reason:
        "CPA médio de R$ 15,39 (abaixo da meta de R$ 28,00) e ROAS de 9.09x nos últimos 7 dias.",
      last_insights_json: {
        ...cmp1Windows["7d"],
        windows: cmp1Windows,
        daily: cmp1Daily,
        adsets: [
          {
            meta_adset_id: "demo_meta_set_01",
            name: "Mulheres 22–48 • Moda & Calçados",
            status: "ACTIVE",
            ad_count: 3,
            last_verdict: "ESCALAR",
            last_verdict_reason:
              "Conjunto saudável com 2 anúncios ativos e 1 anúncio isolado por rejeição da Meta.",
            windows: cmp1Windows,
            spend: 230.9,
            impressions: 26200,
            clicks: 610,
            conversions: 15,
          },
        ],
      },
      last_insights_at: nowIso,
      created_at: isoDaysAgo(7),
      updated_at: nowIso,
      ads: [
        {
          id: "adad-demo-1",
          campaign_id: "adcmp-demo-verao",
          company_id: companyId,
          post_id: "demo-post-calcados",
          ad_name: "Criativo 01 — Sandália Verão",
          headline: "SANDÁLIA VERÃO CONFORTO",
          primary_text:
            "O modelo mais pedido da Vitrine Fashion Store voltou! Conforto anatômico do 34 ao 40.",
          image_url: "/demo/calcados-verao.svg",
          meta_ad_id: "demo_meta_ad_01",
          meta_adset_id: "demo_meta_set_01",
          adset_name: "Mulheres 22–48 • Moda & Calçados",
          status: "ACTIVE",
          last_verdict: "ESCALAR",
          last_verdict_reason:
            "11 conversas no WhatsApp com CPA R$ 12,95 e CTR 2.45%. Recomendado escalar verba.",
          last_insights_json: {
            ...ad1Windows["7d"],
            windows: ad1Windows,
          },
          last_insights_at: nowIso,
          created_at: isoDaysAgo(7),
          updated_at: nowIso,
        },
        {
          id: "adad-demo-2",
          campaign_id: "adcmp-demo-verao",
          company_id: companyId,
          post_id: "demo-post-jeans",
          ad_name: "Criativo 02 — Jeans Modelador",
          headline: "JEANS CINTURA ALTA",
          primary_text:
            "Modelagem cintura alta com elastano premium que valoriza sem lacear.",
          image_url: "/demo/jeans-modelador.svg",
          meta_ad_id: "demo_meta_ad_02",
          meta_adset_id: "demo_meta_set_01",
          adset_name: "Mulheres 22–48 • Moda & Calçados",
          status: "ACTIVE",
          last_verdict: "MANTER",
          last_verdict_reason:
            "4 conversas com CPA R$ 22,10 dentro da meta de R$ 28,00.",
          last_insights_json: {
            ...ad2Windows["7d"],
            windows: ad2Windows,
          },
          last_insights_at: nowIso,
          created_at: isoDaysAgo(6),
          updated_at: nowIso,
        },
        {
          id: "adad-demo-3",
          campaign_id: "adcmp-demo-verao",
          company_id: companyId,
          post_id: "demo-post-intima",
          ad_name: "Criativo 03 — Oferta Relâmpago (Exemplo Rejeitado)",
          headline: "GARANTA SEU DESCONTO HOJE",
          primary_text:
            "Exemplo demonstrando como o PilotFlow identifica e exibe rejeição apenas neste anúncio sem marcar a campanha inteira.",
          image_url: "/demo/moda-intima.svg",
          meta_ad_id: "demo_meta_ad_03",
          meta_adset_id: "demo_meta_set_01",
          adset_name: "Mulheres 22–48 • Moda & Calçados",
          status: "ERROR",
          last_verdict: "MANTER",
          last_verdict_reason: "Sem veiculação devido à reprovação da política.",
          last_insights_json: {
            ...ad3Windows["7d"],
            meta_effective_status: "DISAPPROVED",
            windows: ad3Windows,
          },
          last_insights_at: nowIso,
          error_message:
            "Spam: Parece que seu anúncio contém conteúdo que não é permitido nas plataformas de anúncios da Meta. Isso viola nossos Padrões de Publicidade, Padrões da Comunidade ou Termos de Serviço.",
          created_at: isoDaysAgo(5),
          updated_at: nowIso,
        },
      ],
    },
    {
      id: "adcmp-demo-jeans",
      company_id: companyId,
      ad_account_id: demoAccount.ad_account_id,
      post_id: "demo-post-jeans",
      provider: "META",
      channel: "INSTAGRAM",
      name: "Tráfego • Lançamento Jeans Modelador (Demo)",
      objective: "OUTCOME_TRAFFIC",
      optimization_goal: "LINK_CLICKS",
      daily_budget_cents: 3000,
      currency: "BRL",
      targeting_json: {
        geo_label: "Brasil • Capitais",
        age_min: 24,
        age_max: 45,
        _adset_name: "Lookalike Compradoras 1%",
      },
      user_prompt: "Campanha de cliques para página de ofertas Jeans Premium.",
      meta_campaign_id: "demo_meta_cmp_02",
      meta_adset_id: "demo_meta_set_02",
      status: "PAUSED",
      last_verdict: "PAUSAR",
      last_verdict_reason:
        "CPA acima da meta (R$ 76,20 vs R$ 28,00) com CTR de 1.32% após 94 cliques.",
      last_insights_json: {
        ...cmp2Windows["7d"],
        windows: cmp2Windows,
        daily: cmp2Daily,
        adsets: [
          {
            meta_adset_id: "demo_meta_set_02",
            name: "Lookalike Compradoras 1%",
            status: "PAUSED",
            ad_count: 1,
            last_verdict: "PAUSAR",
            last_verdict_reason:
              "Pausado automaticamente pelo monitor para proteger o orçamento.",
            windows: cmp2Windows,
            spend: 76.2,
            impressions: 7100,
            clicks: 94,
            conversions: 1,
          },
        ],
      },
      last_insights_at: nowIso,
      created_at: isoDaysAgo(9),
      updated_at: nowIso,
      ads: [
        {
          id: "adad-demo-4",
          campaign_id: "adcmp-demo-jeans",
          company_id: companyId,
          post_id: "demo-post-jeans",
          ad_name: "Criativo Jeans — Lookalike",
          headline: "JEANS CINTURA ALTA",
          primary_text: "Elastano premium que valoriza do 36 ao 46.",
          image_url: "/demo/jeans-modelador.svg",
          meta_ad_id: "demo_meta_ad_04",
          meta_adset_id: "demo_meta_set_02",
          adset_name: "Lookalike Compradoras 1%",
          status: "PAUSED",
          last_verdict: "PAUSAR",
          last_verdict_reason: "CTR baixo e custo por conversão elevado.",
          last_insights_json: {
            ...cmp2Windows["7d"],
            windows: cmp2Windows,
          },
          last_insights_at: nowIso,
          created_at: isoDaysAgo(9),
          updated_at: nowIso,
        },
      ],
    },
  ];

  return {
    has_meta_token: true,
    has_ig_user_id: true,
    has_fb_page_id: true,
    fb_page_id: "demo_fb_page_fashion",
    available_ai_providers: {
      gemini: true,
      openai: true,
      claude: false,
    },
    ai_service_preferences: resolveCompanyAIServicePreferences({
      preferred_text_ai: integrations.preferred_text_ai,
      preferred_image_ai: integrations.preferred_image_ai,
      ai_service_preferences: integrations.ai_service_preferences,
    }),
    tiktok_ads_enabled: false,
    tiktok_ads_status_label: "Em breve (aguardando TikTok Marketing API)",
    ad_accounts: [demoAccount],
    default_ad_account: demoAccount,
    campaigns,
    demo_mode: true,
  };
}

export function buildDemoStudioPreviewResult(params: {
  companyId: string;
  brand: BrandSettings;
  topic?: Topic | null;
  customTitle?: string;
  customPrompt?: string;
  format?: PostFormat;
  aspectRatio?: "1:1" | "4:5" | "9:16";
  slidesCount?: number;
  editedContent?: GeneratedContentPayload | null;
  publishTargets?: Partial<PublishTargets> | null;
  previewOnly?: boolean;
}) {
  const topicTitle =
    params.customTitle?.trim() ||
    params.topic?.title ||
    "Coleção Vitrine Fashion Store";
  const lower = `${topicTitle} ${params.customPrompt || ""}`.toLowerCase();

  let imageUrl = "/demo/calcados-verao.svg";
  let fallbackHeadline = "SANDÁLIA VERÃO CONFORTO";
  let fallbackSub = "Leveza, estilo e envio imediato para todo o Brasil";
  let fallbackCaption =
    "Nova coleção Vitrine Fashion Store no ar! Peças selecionadas com conforto premium e atendimento direto no WhatsApp.";
  let fallbackHashtags = "#VitrineFashionStore #ModaFeminina #Novidades";

  if (
    lower.includes("pilotflow") ||
    lower.includes("automação") ||
    lower.includes("automacao") ||
    lower.includes("sistema") ||
    lower.includes("redes sociais")
  ) {
    imageUrl = "/demo/pilotflow-sistema.svg";
    fallbackHeadline = "POSTS AUTOMÁTICOS IA";
    fallbackSub =
      "Crie artes, legendas e agenda semanal no piloto automático";
    fallbackCaption =
      "Exemplo pronto do Sistema de Posts PilotFlow: conecte sua identidade visual, agende os dias e horários e deixe a IA trabalhar pelo seu negócio.";
    fallbackHashtags =
      "#PilotFlow #AutomacaoDeRedes #MarketingDigital #PresencaDigital";
  } else if (
    lower.includes("íntima") ||
    lower.includes("intima") ||
    lower.includes("lingerie") ||
    lower.includes("renda")
  ) {
    imageUrl = "/demo/moda-intima.svg";
    fallbackHeadline = "MODA ÍNTIMA SOFT";
    fallbackSub = "Renda macia e sustentação que acompanha seu dia";
    fallbackCaption =
      "Conforto que abraça e valoriza! Do P ao GG com acabamento delicado e embalagem discreta para todo o Brasil.";
    fallbackHashtags = "#ModaIntima #LingerieConfortavel #VitrineFashionStore";
  } else if (lower.includes("jeans") || lower.includes("calça") || lower.includes("denim")) {
    imageUrl = "/demo/jeans-modelador.svg";
    fallbackHeadline = "JEANS MODELADOR";
    fallbackSub = "Elastano premium que valoriza sem perder o shape";
    fallbackCaption =
      "Aquele jeans perfeito para qualquer ocasião! Do 36 ao 46 com cós anatômico e lavagem versátil.";
    fallbackHashtags = "#JeansModelador #Denim #ModaFeminina #VitrineFashionStore";
  }

  const format: PostFormat = params.format || params.topic?.post_format || "SINGLE";
  const slidesCount =
    format === "CAROUSEL"
      ? Math.max(2, Math.min(4, params.slidesCount || params.topic?.slides_count || 2))
      : 1;
  const imagePool = [
    imageUrl,
    "/demo/pilotflow-sistema.svg",
    "/demo/calcados-verao.svg",
    "/demo/moda-intima.svg",
    "/demo/jeans-modelador.svg",
  ];
  const imageUrls =
    format === "CAROUSEL"
      ? Array.from({ length: slidesCount }, (_, i) => imagePool[i % imagePool.length])
      : [imageUrl];

  const baseContent: GeneratedContentPayload = params.editedContent
    ? params.editedContent
    : {
        tema_visual: params.brand.footer_name || "Vitrine Fashion Store",
        headline_arte:
          params.customTitle?.trim().toUpperCase().slice(0, 36) || fallbackHeadline,
        subtitulo_arte:
          params.customPrompt?.trim().slice(0, 90) || fallbackSub,
        dor_vs_solucao:
          "Simulação demonstrando como a IA adapta dor, desejo e CTA automaticamente ao seu assunto.",
        destaque_selo: "MODO DEMO",
        beneficios:
          params.topic?.benefits_json?.length
            ? params.topic.benefits_json.slice(0, 3)
            : [
                "Texto e arte adaptados ao assunto escolhido",
                "Identidade visual aplicada automaticamente",
                "Zero consumo de tokens nesta conta demo",
              ],
        slides:
          format === "CAROUSEL"
            ? imageUrls.map((_, idx) => ({
                badge: `SLIDE ${idx + 1}`,
                title: idx === 0 ? fallbackHeadline : "Detalhes da Coleção",
                body:
                  idx === 0
                    ? fallbackSub
                    : "Chame nossa equipe no WhatsApp e consulte numeração disponível.",
              }))
            : [],
        legenda: `${fallbackCaption}\n\n${params.brand.cta_default || "CHAME NO WHATSAPP"}`,
        hashtags: fallbackHashtags,
      };

  const targets: PublishTargets = {
    ig_feed: params.publishTargets?.ig_feed ?? true,
    fb_feed: params.publishTargets?.fb_feed ?? true,
    ig_stories: params.publishTargets?.ig_stories ?? false,
    fb_stories: params.publishTargets?.fb_stories ?? false,
    ig_reels: false,
    fb_reels: false,
    tiktok_feed: false,
  };

  return {
    previewOnly: Boolean(params.previewOnly),
    demoSimulated: true,
    success: true,
    status: params.previewOnly ? "PREVIEW_DEMO" : "DEMO_SIMULATED",
    companyId: params.companyId,
    topicId: params.topic?.id || null,
    topicTitle,
    providerUsed: "DEMO",
    imageProviderUsed: "DEMO",
    format,
    aspectRatio: params.aspectRatio || params.topic?.aspect_ratio || "4:5",
    slidesCount: imageUrls.length,
    imageUrl: imageUrls[0],
    imageUrls,
    storyImageUrls: [],
    videoUrl: null,
    publishTargets: targets,
    post: baseContent,
    logs: [
      "[Modo Demonstração] Este post NÃO foi gerado realmente por IA (custo zero) — exibe apenas uma simulação ilustrativa de como o Estúdio funciona.",
      params.previewOnly
        ? "[Modo Demonstração] Para gerar um post verdadeiro para sua marca e redes sociais, crie a sua própria conta no PilotFlow."
        : "[Modo Demonstração] Publicação apenas simulada! Para gerar e publicar posts verdadeiros, crie a sua própria conta no PilotFlow.",
    ],
  };
}

export function buildDemoAssistantReply(message: string): {
  reply: string;
  suggestedTab: AssistantNavigationTarget | null;
} {
  const lower = message.toLowerCase();
  if (lower.includes("assunto") || lower.includes("prompt")) {
    return {
      reply:
        "Nesta Conta Demonstração já deixamos 3 Assuntos prontos (Calçados, Moda Íntima e Jeans) na aba **Assuntos & Prompts** para você ver como cada nicho define formato, horários e instruções para a IA.\n\nPara testar a geração de posts agora sem gastar nada, vá na aba **Estúdio**, escolha um desses assuntos e clique em **Gerar Prévia com IA**!",
      suggestedTab: "topics",
    };
  }
  if (lower.includes("campanha") || lower.includes("tráfego") || lower.includes("trafego") || lower.includes("anúncio") || lower.includes("anuncio")) {
    return {
      reply:
        "Na aba **Campanhas**, você pode explorar dados demonstrativos reais de tráfego pago: gráficos diários, vereditos automáticos (**ESCALAR**, **MANTER**, **PAUSAR**) e inclusive um exemplo de anúncio marcado como **REJEITADO** com o motivo traduzido em português sem afetar a campanha inteira.",
      suggestedTab: "campaigns",
    };
  }
  if (lower.includes("r2") || lower.includes("integra") || lower.includes("chave") || lower.includes("meta") || lower.includes("tiktok")) {
    return {
      reply:
        "No PilotFlow real, cada empresa conecta sua própria chave de IA (Gemini, OpenAI ou Claude), seu bucket gratuito Cloudflare R2 e suas contas Meta/TikTok — assim você tem autonomia e controle total de custos.\n\nAqui na **Loja Vitrine Fashion (Exemplo)**, você pode navegar livremente por todas as abas e simular posts no **Estúdio** sem precisar cadastrar nenhuma chave!",
      suggestedTab: "integrations",
    };
  }
  return {
    reply:
      "Bem-vindo(a) à **Vitrine Demonstração** do PilotFlow!\n\nEstou respondendo no **Modo Demonstração (custo zero de tokens)** para proteger esta conta modelo.\n\nO que você pode testar aqui agora:\n• **Visão Geral & Histórico:** veja posts já criados e rascunhos pendentes.\n• **Estúdio:** selecione um assunto da loja e clique em **Gerar Prévia** para simular arte e legenda.\n• **Assuntos & Prompts:** confira como os agendamentos automáticos são configurados.\n• **Campanhas:** analise gráficos, métricas por conjunto/anúncio e vereditos automáticos.",
    suggestedTab: "studio",
  };
}

export function buildDemoTestConnectionReport() {
  return {
    gemini: { valid: true, message: "Simulação Demo ativa (sem consumo de API)." },
    openai: { valid: false, configured: false, warning: "Desabilitado na conta demo." },
    claude: { valid: false, configured: false, warning: "Desabilitado na conta demo." },
    cloudflare_r2: {
      ok: true,
      message: "Armazenamento simulado na Vitrine Demonstração.",
    },
    tiktok: {
      configured: false,
      message: "Opcional — disponível na conta real.",
    },
  };
}

export function getDemoAccountBilling(): Record<string, AdAccountBillingInfo> {
  return {
    act_demo_fashion_01: {
      ad_account_id: "act_demo_fashion_01",
      currency: "BRL",
      is_prepay_account: true,
      balance_cents: 0,
      amount_spent_cents: 30710,
      spend_cap_cents: null,
      available_balance_cents: 18450,
      funding_display: "Pix / Pré-pago (Saldo disponível: R$ 184,50 BRL)",
      last_payment_at: isoDaysAgo(3, 14),
      last_payment_label: "Recarga Pix confirmada (R$ 200,00)",
      billing_error: null,
    },
  };
}
