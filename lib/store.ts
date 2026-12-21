import {
  decryptSecret,
  encryptSecret,
  generateId,
  hashPassword,
  maskSecret,
  verifyPassword,
} from "./crypto";
import {
  AIServiceKey,
  AIServicePreference,
  resolveCompanyAIServicePreferences,
  sanitizeAIServicePreferencesInput,
  toLegacyImageProvider,
  toLegacyTextProvider,
} from "./ai-catalog";
import {
  LUMINOUS_THEME_PRESETS,
  NICHE_TOPIC_TEMPLATES,
  normalizeBrandCardLayout,
} from "./presets";
import {
  buildDemoMirrorPostFromMgd,
  enrichDemoWorkspaceCategories,
  enrichDemoWorkspaceTopics,
  getDemoShowcasePosts,
  isDemoCompany,
  MGD_SOURCE_COMPANY_ID,
} from "./demo-mode";
import {
  listCompanyR2Objects,
  resolveEffectiveR2Config,
} from "./ai-engine";
import { calculateExtraStorageBilling } from "./storage-billing";
import {
  AdAccountConfig,
  AdCampaignAdRecord,
  AdCampaignRecord,
  AdCampaignStatus,
  AdChannel,
  AdDecisionVerdict,
  AdInsightsSnapshot,
  AdProvider,
  AdsAIProviderPreference,
  AuditLogItem,
  BrandCardLayout,
  BrandSettings,
  CommentAutomationLog,
  CommentAutomationPlatform,
  CommentAutomationRule,
  CommentAutomationStatus,
  Company,
  CompanyIntegrations,
  CompanyIntegrationsPublic,
  CompanyStatus,
  CompanyStorageSummary,
  ImprovementTip,
  ImprovementTipStatus,
  Plan,
  PostHistoryItem,
  PublishTargets,
  StorageCreationMode,
  StorageObjectCategory,
  StorageObjectItem,
  Topic,
  TopicCategory,
  TopicPhoto,
  TopicPhotoRole,
  TopicPhotoUsageMode,
  TopicRawArtQueueMode,
  TopicRepostCaptionMode,
  TopicRepostMode,
  UserAccount,
} from "./types";
import { extractPublishedMetaChannelIds } from "./meta-published-ids";
import {
  findSimilarTopicCategory,
  normalizeCategoryBasic,
} from "./ads-report-helpers";

interface InMemoryDatabase {
  plans: Plan[];
  companies: Company[];
  users: UserAccount[];
  brands: BrandSettings[];
  integrations: CompanyIntegrations[];
  topic_categories: TopicCategory[];
  topics: Topic[];
  photos: TopicPhoto[];
  posts: PostHistoryItem[];
  audits: AuditLogItem[];
  tips: ImprovementTip[];
  ad_accounts: AdAccountConfig[];
  ad_campaigns: AdCampaignRecord[];
  ad_campaign_ads: AdCampaignAdRecord[];
  comment_automations: CommentAutomationRule[];
  comment_automation_logs: CommentAutomationLog[];
  seededSupabase: boolean;
}

const DEFAULT_PLANS: Plan[] = [
  {
    id: "plan-starter",
    name: "Starter",
    price_brl: 147,
    max_posts_month: 12,
    max_topics: 3,
    max_storage_mb: 500,
    extra_storage_price_per_gb_brl: 9.9,
    allow_carousel: false,
    allow_ai_photo: false,
    allow_multi_ai: false,
    allow_campaigns: false,
    allow_comment_dm: false,
  },
  {
    id: "plan-pro",
    name: "Pro IA",
    price_brl: 297,
    max_posts_month: 30,
    max_topics: 15,
    max_storage_mb: 500,
    extra_storage_price_per_gb_brl: 9.9,
    allow_carousel: true,
    allow_ai_photo: true,
    allow_multi_ai: true,
    allow_campaigns: true,
    allow_comment_dm: true,
  },
  {
    id: "plan-agency",
    name: "Agência Ilimitado",
    price_brl: 597,
    max_posts_month: 999,
    max_topics: 999,
    max_storage_mb: 500,
    extra_storage_price_per_gb_brl: 9.9,
    allow_carousel: true,
    allow_ai_photo: true,
    allow_multi_ai: true,
    allow_campaigns: true,
    allow_comment_dm: true,
  },
];

function normalizePlanRow(p: Plan): Plan {
  const defaultTopics =
    p.id === "plan-starter" ? 3 : p.id === "plan-agency" ? 999 : 15;
  const rawStorageMb = Number(p.max_storage_mb);
  const rawExtraPrice = Number(p.extra_storage_price_per_gb_brl);
  return {
    ...p,
    max_topics:
      typeof p.max_topics === "number" && Number.isFinite(p.max_topics) && p.max_topics > 0
        ? Math.round(p.max_topics)
        : defaultTopics,
    max_storage_mb:
      Number.isFinite(rawStorageMb) && rawStorageMb > 0
        ? Math.round(rawStorageMb)
        : 500,
    extra_storage_price_per_gb_brl:
      Number.isFinite(rawExtraPrice) && rawExtraPrice >= 0
        ? Number(rawExtraPrice.toFixed(2))
        : 9.9,
    allow_carousel: Boolean(p.allow_carousel),
    allow_ai_photo: Boolean(p.allow_ai_photo),
    allow_multi_ai: Boolean(p.allow_multi_ai),
    allow_campaigns:
      typeof p.allow_campaigns === "boolean"
        ? p.allow_campaigns
        : p.id !== "plan-starter",
    allow_comment_dm:
      typeof p.allow_comment_dm === "boolean"
        ? p.allow_comment_dm
        : Number(p.price_brl || 0) >= 149.9,
  };
}

function createInitialSeedData(): InMemoryDatabase {
  const nowIso = new Date().toISOString();
  const nextYearIso = new Date(
    Date.now() + 365 * 24 * 60 * 60 * 1000
  ).toISOString();

  const adminPass = process.env.CRON_SECRET?.trim() || "mgd123456";
  const techPreset = LUMINOUS_THEME_PRESETS[0];
  const modaPreset = LUMINOUS_THEME_PRESETS[1];

  const tplChacara = NICHE_TOPIC_TEMPLATES[0];
  const tplSites = NICHE_TOPIC_TEMPLATES[1];
  const tplTrafego = NICHE_TOPIC_TEMPLATES[2];
  const tplRedes = NICHE_TOPIC_TEMPLATES[3];
  const tplCalcados = NICHE_TOPIC_TEMPLATES[4];
  const tplIntimas = NICHE_TOPIC_TEMPLATES[5];
  const tplJeans = NICHE_TOPIC_TEMPLATES[6];

  const companies: Company[] = [
    {
      id: "comp-mgd",
      name: "Meu Gestor Digital",
      slug: "meu-gestor-digital",
      plan_id: "plan-agency",
      status: "ACTIVE",
      expires_at: nextYearIso,
      posts_used_month: 1,
      owner_name: "Rander (Agência MGD)",
      owner_whatsapp: "",
      created_at: nowIso,
    },
    {
      id: "comp-fashion-demo",
      name: "Loja Vitrine Fashion (Exemplo)",
      slug: "loja-vitrine-fashion",
      plan_id: "plan-pro",
      status: "ACTIVE",
      expires_at: nextYearIso,
      posts_used_month: 0,
      owner_name: "Cliente Exemplo Moda",
      owner_whatsapp: "",
      created_at: nowIso,
    },
  ];

  const users: UserAccount[] = [
    {
      id: "usr-super-admin",
      company_id: "comp-mgd",
      name: "Rander (Super Admin)",
      email: "admin@meugestordigital.com.br",
      password_hash: hashPassword(adminPass),
      role: "SUPER_ADMIN",
      last_login_at: nowIso,
      created_at: nowIso,
    },
    {
      id: "usr-fashion-demo",
      company_id: "comp-fashion-demo",
      name: "Gestora Loja Fashion",
      email: "contato@lojafashion.exemplo",
      password_hash: hashPassword("fashion123"),
      role: "COMPANY_ADMIN",
      last_login_at: null,
      created_at: nowIso,
    },
  ];

  const brands: BrandSettings[] = [
    {
      company_id: "comp-mgd",
      theme_preset: techPreset.id,
      footer_name: "Meu Gestor Digital",
      subtitle_default: "Sites, Tráfego Pago & Automação com IA",
      cta_default: 'COMENTE "EU QUERO"',
      logo_url: null,
      primary_color: techPreset.primary_color,
      secondary_color: techPreset.secondary_color,
      accent_color: techPreset.accent_color,
      bg_color: techPreset.bg_color,
      text_color: techPreset.text_color,
    },
    {
      company_id: "comp-fashion-demo",
      theme_preset: modaPreset.id,
      footer_name: "Vitrine Fashion Store",
      subtitle_default: "Moda Feminina, Calçados & Jeans • Enviamos p/ todo Brasil",
      cta_default: "CHAME NO WHATSAPP",
      logo_url: null,
      primary_color: modaPreset.primary_color,
      secondary_color: modaPreset.secondary_color,
      accent_color: modaPreset.accent_color,
      bg_color: modaPreset.bg_color,
      text_color: modaPreset.text_color,
    },
  ];

  const integrations: CompanyIntegrations[] = [
    {
      company_id: "comp-mgd",
      preferred_text_ai: "GEMINI",
      preferred_image_ai: "OPENAI_MINI",
      gemini_key_enc: null,
      openai_key_enc: null,
      anthropic_key_enc: null,
      meta_token_enc: null,
      meta_token_expires_at: null,
      ig_user_id: null,
      fb_page_id: null,
      r2_account_id: null,
      r2_access_key_id_enc: null,
      r2_secret_access_key_enc: null,
      r2_bucket_name: null,
      r2_public_url: null,
      tiktok_token_enc: null,
      tiktok_open_id: null,
      tiktok_enabled: false,
    },
    {
      company_id: "comp-fashion-demo",
      preferred_text_ai: "OPENAI",
      preferred_image_ai: "OPENAI",
      gemini_key_enc: null,
      openai_key_enc: null,
      anthropic_key_enc: null,
      meta_token_enc: null,
      meta_token_expires_at: null,
      ig_user_id: null,
      fb_page_id: null,
      r2_account_id: null,
      r2_access_key_id_enc: null,
      r2_secret_access_key_enc: null,
      r2_bucket_name: null,
      r2_public_url: null,
      tiktok_token_enc: null,
      tiktok_open_id: null,
      tiktok_enabled: false,
    },
  ];

  const topics: Topic[] = [
    {
      id: "top-mgd-chacaras",
      company_id: "comp-mgd",
      title: tplChacara.title,
      niche_template: tplChacara.id,
      prompt_instructions: tplChacara.prompt_instructions,
      offer_price: tplChacara.offer_price,
      benefits_json: tplChacara.benefits,
      post_format: "CAROUSEL",
      slides_count: 3,
      aspect_ratio: "1:1",
      approval_mode: "AUTO",
      ai_photo_mode: "ORIGINAL_FRAME",
      ai_photo_prompt: tplChacara.ai_photo_prompt,
      schedule_days: [1, 3, 5],
      schedule_time: "10:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-mgd-sites",
      company_id: "comp-mgd",
      title: tplSites.title,
      niche_template: tplSites.id,
      prompt_instructions: tplSites.prompt_instructions,
      offer_price: tplSites.offer_price,
      benefits_json: tplSites.benefits,
      post_format: "SINGLE",
      slides_count: 1,
      aspect_ratio: "4:5",
      approval_mode: "AUTO",
      ai_photo_mode: "NONE",
      ai_photo_prompt: tplSites.ai_photo_prompt,
      schedule_days: [2],
      schedule_time: "14:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-mgd-trafego",
      company_id: "comp-mgd",
      title: tplTrafego.title,
      niche_template: tplTrafego.id,
      prompt_instructions: tplTrafego.prompt_instructions,
      offer_price: tplTrafego.offer_price,
      benefits_json: tplTrafego.benefits,
      post_format: "CAROUSEL",
      slides_count: 3,
      aspect_ratio: "1:1",
      approval_mode: "AUTO",
      ai_photo_mode: "NONE",
      ai_photo_prompt: tplTrafego.ai_photo_prompt,
      schedule_days: [4],
      schedule_time: "18:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-mgd-redes",
      company_id: "comp-mgd",
      title: tplRedes.title,
      niche_template: tplRedes.id,
      prompt_instructions: tplRedes.prompt_instructions,
      offer_price: tplRedes.offer_price,
      benefits_json: tplRedes.benefits,
      post_format: "SINGLE",
      slides_count: 1,
      aspect_ratio: "1:1",
      approval_mode: "DRAFT",
      ai_photo_mode: "NONE",
      ai_photo_prompt: tplRedes.ai_photo_prompt,
      schedule_days: [6],
      schedule_time: "10:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-demo-calcados",
      company_id: "comp-fashion-demo",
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
      ai_photo_prompt: tplCalcados.ai_photo_prompt,
      schedule_days: [1, 4],
      schedule_time: "18:30",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-demo-intimas",
      company_id: "comp-fashion-demo",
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
      ai_photo_prompt: tplIntimas.ai_photo_prompt,
      schedule_days: [3],
      schedule_time: "20:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
    {
      id: "top-demo-jeans",
      company_id: "comp-fashion-demo",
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
      ai_photo_prompt: tplJeans.ai_photo_prompt,
      schedule_days: [5],
      schedule_time: "12:00",
      is_active: true,
      last_posted_at: null,
      created_at: nowIso,
    },
  ];

  const audits: AuditLogItem[] = [
    {
      id: "aud-init-1",
      company_id: "comp-mgd",
      company_name: "Meu Gestor Digital",
      user_id: "usr-super-admin",
      user_email: "admin@meugestordigital.com.br",
      action: "SAAS_BOOTSTRAP",
      details_json: {
        message:
          "Sistema inicializado com Meu Gestor Digital e Loja Vitrine Fashion (Exemplo).",
      },
      created_at: nowIso,
    },
  ];

  return {
    plans: DEFAULT_PLANS,
    companies,
    users,
    brands,
    integrations,
    topic_categories: [],
    topics,
    photos: [],
    posts: [],
    audits,
    tips: [],
    ad_accounts: [],
    ad_campaigns: [],
    ad_campaign_ads: [],
    comment_automations: [],
    comment_automation_logs: [],
    seededSupabase: false,
  };
}

const globalForStore = globalThis as unknown as {
  __mgdSaasMemoryDb?: InMemoryDatabase;
};

function getMemDb(): InMemoryDatabase {
  if (!globalForStore.__mgdSaasMemoryDb) {
    globalForStore.__mgdSaasMemoryDb = createInitialSeedData();
  }
  return globalForStore.__mgdSaasMemoryDb;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getDatabaseMode(): "supabase" | "memory" {
  return isSupabaseConfigured() ? "supabase" : "memory";
}

function getSupabaseKeys() {
  const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() || serviceKey;
  return { baseUrl, serviceKey, anonKey };
}

async function sbAuthRequest<T>(
  pathWithQuery: string,
  options: {
    method?: string;
    body?: unknown;
    bearerToken?: string;
    useAnonKey?: boolean;
  } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const { baseUrl, serviceKey, anonKey } = getSupabaseKeys();
  const apiKey = options.useAnonKey ? anonKey : serviceKey;
  const bearer = options.bearerToken || apiKey;

  const res = await fetch(`${baseUrl}/auth/v1/${pathWithQuery}`, {
    method: options.method || "GET",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  const text = await res.text().catch(() => "");
  let data = {} as T;
  if (text) {
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = { message: text } as unknown as T;
    }
  }
  return { ok: res.ok, status: res.status, data };
}

export class EmailNotConfirmedError extends Error {
  readonly code = "EMAIL_NOT_CONFIRMED";
  readonly email: string;
  constructor(email: string) {
    super(
      "Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada (ou pasta de spam) e clique no link de confirmação."
    );
    this.name = "EmailNotConfirmedError";
    this.email = email;
  }
}

export async function findSupabaseAuthUserByEmail(email: string): Promise<{
  id: string;
  email?: string;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
} | null> {
  if (!isSupabaseConfigured()) return null;
  const cleanEmail = email.trim().toLowerCase();
  const res = await sbAuthRequest<{
    users?: Array<{
      id: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      user_metadata?: Record<string, unknown>;
    }>;
  }>(`admin/users?page=1&per_page=50&filter=${encodeURIComponent(cleanEmail)}`);

  if (!res.ok || !Array.isArray(res.data?.users)) return null;
  return (
    res.data.users.find((u) => u.email?.toLowerCase() === cleanEmail) || null
  );
}

export async function ensureSupabaseAuthUser(params: {
  email: string;
  password: string;
  name: string;
  role: string;
  company_id: string | null;
}) {
  if (!isSupabaseConfigured()) return null;
  const cleanEmail = params.email.trim().toLowerCase();
  const existing = await findSupabaseAuthUserByEmail(cleanEmail);
  if (existing) return existing;

  const created = await sbAuthRequest<{
    id: string;
    email?: string;
    msg?: string;
    message?: string;
  }>("admin/users", {
    method: "POST",
    body: {
      email: cleanEmail,
      password: params.password,
      email_confirm: true,
      user_metadata: {
        name: params.name,
        role: params.role,
        company_id: params.company_id,
      },
    },
  });

  if (!created.ok) {
    console.warn("[supabase-auth] Não foi possível criar usuário em auth.users:", created.data);
    return null;
  }
  return created.data;
}

async function signupSupabaseAuthUserWithEmailConfirmation(params: {
  email: string;
  password: string;
  name: string;
  role: string;
  redirectTo?: string;
}): Promise<{ id?: string; alreadyConfirmed: boolean }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const query = params.redirectTo
    ? `?redirect_to=${encodeURIComponent(params.redirectTo)}`
    : "";

  const res = await sbAuthRequest<{
    id?: string;
    access_token?: string;
    email_confirmed_at?: string | null;
    user?: {
      id?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
    };
    msg?: string;
    message?: string;
    error_description?: string;
  }>(`signup${query}`, {
    method: "POST",
    useAnonKey: true,
    body: {
      email: cleanEmail,
      password: params.password,
      data: {
        name: params.name,
        role: params.role,
      },
    },
  });

  if (!res.ok) {
    throw new Error(
      res.data?.msg ||
        res.data?.error_description ||
        res.data?.message ||
        `Erro ao cadastrar usuário no Social PilotFlow (HTTP ${res.status}).`
    );
  }

  const alreadyConfirmed = Boolean(
    res.data?.access_token ||
      res.data?.user?.email_confirmed_at ||
      res.data?.user?.confirmed_at ||
      res.data?.email_confirmed_at
  );

  return {
    id: res.data?.user?.id || res.data?.id,
    alreadyConfirmed,
  };
}

export async function resendSupabaseSignupConfirmation(
  email: string,
  redirectTo?: string
): Promise<{ sent: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error("Informe o e-mail para reenviar o link de confirmação.");
  }
  if (!isSupabaseConfigured()) {
    throw new Error("Serviço de autenticação não configurado neste ambiente.");
  }

  const query = redirectTo
    ? `?redirect_to=${encodeURIComponent(redirectTo)}`
    : "";
  const res = await sbAuthRequest<{
    msg?: string;
    message?: string;
    error_description?: string;
  }>(`resend${query}`, {
    method: "POST",
    useAnonKey: true,
    body: {
      type: "signup",
      email: cleanEmail,
    },
  });

  if (!res.ok) {
    throw new Error(
      res.data?.msg ||
        res.data?.error_description ||
        res.data?.message ||
        `Erro ao reenviar confirmação no sistema (HTTP ${res.status}).`
    );
  }

  await appendAuditLog({
    action: "EMAIL_CONFIRMATION_RESENT",
    details_json: { email: cleanEmail },
  });

  return {
    sent: true,
    message:
      "Reenviamos o link de confirmação para o seu e-mail. Verifique a caixa de entrada e a pasta de spam.",
  };
}

async function verifyPasswordWithSupabaseAuth(
  email: string,
  password: string
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const res = await sbAuthRequest<{ access_token?: string }>(
    "token?grant_type=password",
    {
      method: "POST",
      useAnonKey: true,
      body: { email: email.trim().toLowerCase(), password },
    }
  );
  return res.ok && Boolean(res.data?.access_token);
}

export async function sendSupabasePasswordRecoveryEmail(
  email: string,
  redirectTo?: string
): Promise<{ sent: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error("Informe o e-mail para enviar o link de recuperação.");
  }
  if (!isSupabaseConfigured()) {
    throw new Error(
      "Serviço de e-mail não configurado neste ambiente. Use a redefinição rápida com CRON_SECRET."
    );
  }

  const query = redirectTo
    ? `?redirect_to=${encodeURIComponent(redirectTo)}`
    : "";
  const res = await sbAuthRequest<{ msg?: string; message?: string; error_description?: string }>(
    `recover${query}`,
    {
      method: "POST",
      useAnonKey: true,
      body: { email: cleanEmail },
    }
  );

  if (!res.ok) {
    throw new Error(
      res.data?.msg ||
        res.data?.message ||
        res.data?.error_description ||
        `Erro ao solicitar recuperação de senha (HTTP ${res.status}).`
    );
  }

  await appendAuditLog({
    action: "PASSWORD_RECOVERY_REQUESTED",
    details_json: { email: cleanEmail },
  });

  return {
    sent: true,
    message:
      "Se o e-mail estiver cadastrado no Social PilotFlow, enviamos um link de redefinição de senha para sua caixa de entrada (e spam).",
  };
}

export async function resetPasswordWithRecoveryAccessToken(
  accessToken: string,
  newPassword: string
): Promise<{ email: string }> {
  if (!isSupabaseConfigured()) {
    throw new Error("Serviço de autenticação não está configurado.");
  }
  if (newPassword.trim().length < 6) {
    throw new Error("A nova senha deve ter pelo menos 6 caracteres.");
  }

  const userRes = await sbAuthRequest<{ id?: string; email?: string; message?: string }>(
    "user",
    {
      method: "GET",
      useAnonKey: true,
      bearerToken: accessToken.trim(),
    }
  );

  if (!userRes.ok || !userRes.data?.email) {
    throw new Error(
      "Link de recuperação inválido ou expirado. Solicite um novo link."
    );
  }

  const updateRes = await sbAuthRequest<{ email?: string; msg?: string; message?: string }>(
    "user",
    {
      method: "PUT",
      useAnonKey: true,
      bearerToken: accessToken.trim(),
      body: { password: newPassword.trim() },
    }
  );

  if (!updateRes.ok) {
    throw new Error(
      updateRes.data?.msg ||
        updateRes.data?.message ||
        "Não foi possível atualizar a senha pelo token de recuperação."
    );
  }

  const cleanEmail = userRes.data.email.toLowerCase();
  const newHash = hashPassword(newPassword.trim());
  await sbRequest(`users?email=eq.${encodeURIComponent(cleanEmail)}`, {
    method: "PATCH",
    body: JSON.stringify({ password_hash: newHash }),
  });

  await appendAuditLog({
    action: "PASSWORD_RESET_VIA_EMAIL_LINK",
    details_json: { email: cleanEmail },
  });

  return { email: cleanEmail };
}

export async function resetUserPasswordByAdminOrSecret(params: {
  email: string;
  newPassword: string;
}): Promise<{ email: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const pwd = params.newPassword.trim();
  if (!cleanEmail || pwd.length < 6) {
    throw new Error(
      "Informe um e-mail válido e uma nova senha com pelo menos 6 caracteres."
    );
  }

  const users = await listUsersInternal();
  const localUser = users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!localUser) {
    throw new Error(`Nenhuma conta encontrada com o e-mail "${cleanEmail}".`);
  }

  const newHash = hashPassword(pwd);

  if (isSupabaseConfigured()) {
    const authUser = await ensureSupabaseAuthUser({
      email: cleanEmail,
      password: pwd,
      name: localUser.name,
      role: localUser.role,
      company_id: localUser.company_id,
    });

    if (authUser?.id) {
      const upd = await sbAuthRequest<{ msg?: string; message?: string }>(
        `admin/users/${authUser.id}`,
        {
          method: "PUT",
          body: { password: pwd, email_confirm: true },
        }
      );
      if (!upd.ok) {
        throw new Error(
          upd.data?.msg ||
            upd.data?.message ||
            "Erro ao atualizar senha no sistema."
        );
      }
    }

    await sbRequest(`users?email=eq.${encodeURIComponent(cleanEmail)}`, {
      method: "PATCH",
      body: JSON.stringify({ password_hash: newHash }),
    });
  } else {
    localUser.password_hash = newHash;
  }

  await appendAuditLog({
    company_id: localUser.company_id,
    user_id: localUser.id,
    action: "PASSWORD_RESET_BY_CRON_SECRET",
    details_json: { email: cleanEmail },
  });

  return { email: cleanEmail };
}

export async function registerNewAccount(input: {
  companyName?: string;
  name: string;
  whatsapp?: string;
  email: string;
  password: string;
  adminSecret?: string;
  redirectTo?: string;
}): Promise<{
  user: Omit<UserAccount, "password_hash">;
  mode: "supabase" | "memory";
  requiresEmailConfirmation: boolean;
}> {
  await ensureSeededInSupabase();
  const cleanEmail = input.email.trim().toLowerCase();
  const pwd = input.password.trim();
  const fullName = input.name.trim();

  if (!fullName || !cleanEmail || pwd.length < 6) {
    throw new Error(
      "Preencha nome, e-mail válido e senha com no mínimo 6 caracteres."
    );
  }

  const users = await listUsersInternal();
  if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    throw new Error(
      "Este e-mail já está cadastrado. Faça login ou clique em Esqueci minha senha."
    );
  }

  const envCron = process.env.CRON_SECRET?.trim();
  const suppliedAdminSecret = input.adminSecret?.trim() || "";
  if (suppliedAdminSecret && suppliedAdminSecret !== envCron) {
    throw new Error(
      "Código Super Admin inválido. Deixe o campo vazio para criar conta de Empresa Cliente."
    );
  }

  const isSuperAdminSignup = Boolean(
    suppliedAdminSecret && envCron && suppliedAdminSecret === envCron
  );
  const role = isSuperAdminSignup ? "SUPER_ADMIN" : "COMPANY_ADMIN";

  let requiresEmailConfirmation = false;
  let signupUserId: string | undefined;

  if (isSupabaseConfigured() && !isSuperAdminSignup) {
    const signupRes = await signupSupabaseAuthUserWithEmailConfirmation({
      email: cleanEmail,
      password: pwd,
      name: fullName,
      role,
      redirectTo: input.redirectTo,
    });
    signupUserId = signupRes.id;
    requiresEmailConfirmation = !signupRes.alreadyConfirmed;
  }

  let targetCompanyId = "comp-mgd";
  if (!isSuperAdminSignup || input.companyName?.trim()) {
    const defaultExpires = isSuperAdminSignup
      ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
      : new Date().toISOString();
    const company = await createOrUpdateCompanyByAdmin({
      name: input.companyName?.trim() || `Empresa de ${fullName}`,
      plan_id: isSuperAdminSignup ? "plan-agency" : "plan-starter",
      status: isSuperAdminSignup ? "ACTIVE" : "BLOCKED",
      expires_at: defaultExpires,
      owner_name: fullName,
      owner_whatsapp: input.whatsapp?.trim() || "",
    });
    targetCompanyId = company.id;
  }

  const newUser: UserAccount = {
    id: generateId("usr"),
    company_id: targetCompanyId,
    name: fullName,
    email: cleanEmail,
    password_hash: hashPassword(pwd),
    role,
    last_login_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    if (isSuperAdminSignup) {
      await ensureSupabaseAuthUser({
        email: cleanEmail,
        password: pwd,
        name: fullName,
        role,
        company_id: targetCompanyId,
      });
    } else if (signupUserId) {
      await sbAuthRequest(`admin/users/${signupUserId}`, {
        method: "PUT",
        body: {
          user_metadata: {
            name: fullName,
            role,
            company_id: targetCompanyId,
          },
        },
      }).catch(() => {});
    }
    await sbRequest("users?on_conflict=email", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(newUser),
    });
  } else {
    getMemDb().users.push(newUser);
  }

  await appendAuditLog({
    company_id: targetCompanyId,
    user_id: newUser.id,
    action: "USER_REGISTERED",
    details_json: {
      email: cleanEmail,
      role,
      requires_email_confirmation: requiresEmailConfirmation,
    },
  });

  const { password_hash: _ignored, ...safeUser } = newUser;
  void _ignored;
  return {
    user: safeUser,
    mode: getDatabaseMode(),
    requiresEmailConfirmation,
  };
}

async function sbRequest<T>(
  pathWithQuery: string,
  init: RequestInit = {}
): Promise<T> {
  const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();

  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };

  const res = await fetch(`${baseUrl}/rest/v1/${pathWithQuery}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(
      `Supabase REST falhou (${res.status} em ${pathWithQuery}): ${bodyText}`
    );
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function ensureSeededInSupabase(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const mem = getMemDb();
  if (mem.seededSupabase) return;

  try {
    const existing = await sbRequest<Array<{ id: string }>>(
      "companies?select=id&limit=1"
    );
    if (existing.length > 0) {
      mem.seededSupabase = true;
      return;
    }

    await sbRequest("plans?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.plans),
    });
    await sbRequest("companies?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.companies),
    });
    await sbRequest("users?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.users),
    });
    await sbRequest("brand_settings?on_conflict=company_id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.brands),
    });
    await sbRequest("integrations?on_conflict=company_id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.integrations),
    });
    await sbRequest("topics?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(mem.topics),
    });

    const adminPass = process.env.CRON_SECRET?.trim() || "mgd123456";
    await ensureSupabaseAuthUser({
      email: "admin@meugestordigital.com.br",
      password: adminPass,
      name: "Rander (Super Admin)",
      role: "SUPER_ADMIN",
      company_id: "comp-mgd",
    });
    await ensureSupabaseAuthUser({
      email: "contato@lojafashion.exemplo",
      password: "fashion123",
      name: "Gestora Loja Fashion",
      role: "COMPANY_ADMIN",
      company_id: "comp-fashion-demo",
    });

    mem.seededSupabase = true;
  } catch (err) {
    console.warn(
      "[store] Falha ao semear Supabase (verifique se schema.sql já foi executado):",
      err instanceof Error ? err.message : err
    );
  }
}

function unpackIntegrationsRow(raw: CompanyIntegrations): CompanyIntegrations {
  const result: CompanyIntegrations = { ...raw };
  const decryptedTk = decryptSecret(raw.tiktok_token_enc);
  if (decryptedTk && decryptedTk.startsWith('{"__packed":true')) {
    try {
      const packed = JSON.parse(decryptedTk) as {
        __packed?: boolean;
        tiktok_token?: string | null;
        tiktok_refresh_token?: string | null;
        tiktok_expires_at?: string | null;
        allow_image_ai_fallback?: boolean;
        ai_service_preferences?: Partial<
          Record<AIServiceKey, AIServicePreference>
        >;
        r2?: {
          account_id?: string | null;
          access_key_id?: string | null;
          secret_access_key?: string | null;
          bucket_name?: string | null;
          public_url?: string | null;
        };
      };
      result.tiktok_token_enc = packed.tiktok_token
        ? encryptSecret(packed.tiktok_token)
        : null;
      result.tiktok_refresh_token_enc = packed.tiktok_refresh_token
        ? encryptSecret(packed.tiktok_refresh_token)
        : null;
      result.tiktok_expires_at = packed.tiktok_expires_at || null;
      if (packed.r2) {
        result.r2_account_id = result.r2_account_id || packed.r2.account_id || null;
        result.r2_access_key_id_enc =
          result.r2_access_key_id_enc ||
          (packed.r2.access_key_id
            ? encryptSecret(packed.r2.access_key_id)
            : null);
        result.r2_secret_access_key_enc =
          result.r2_secret_access_key_enc ||
          (packed.r2.secret_access_key
            ? encryptSecret(packed.r2.secret_access_key)
            : null);
        result.r2_bucket_name =
          result.r2_bucket_name || packed.r2.bucket_name || null;
        result.r2_public_url =
          result.r2_public_url || packed.r2.public_url || null;
      }
      if (typeof packed.allow_image_ai_fallback === "boolean") {
        result.allow_image_ai_fallback = packed.allow_image_ai_fallback;
      }
      if (packed.ai_service_preferences) {
        result.ai_service_preferences = sanitizeAIServicePreferencesInput(
          packed.ai_service_preferences
        );
      }
    } catch {
      // Ignora JSON inválido
    }
  }
  return result;
}

export function toPublicIntegrations(
  rawInteg: CompanyIntegrations
): CompanyIntegrationsPublic {
  const integ = unpackIntegrationsRow(rawInteg);

  return {
    company_id: integ.company_id,
    preferred_text_ai: integ.preferred_text_ai,
    preferred_image_ai: integ.preferred_image_ai,
    has_gemini_key: Boolean(decryptSecret(integ.gemini_key_enc)),
    gemini_key_mask: maskSecret(integ.gemini_key_enc),
    has_openai_key: Boolean(decryptSecret(integ.openai_key_enc)),
    openai_key_mask: maskSecret(integ.openai_key_enc),
    has_anthropic_key: Boolean(decryptSecret(integ.anthropic_key_enc)),
    anthropic_key_mask: maskSecret(integ.anthropic_key_enc),
    has_meta_token: Boolean(decryptSecret(integ.meta_token_enc)),
    meta_token_mask: maskSecret(integ.meta_token_enc),
    meta_token_expires_at: integ.meta_token_expires_at || null,
    ig_user_id: integ.ig_user_id || "",
    fb_page_id: integ.fb_page_id || "",
    r2_account_id: integ.r2_account_id || "",
    has_r2_access_key: Boolean(decryptSecret(integ.r2_access_key_id_enc)),
    r2_access_key_mask: maskSecret(integ.r2_access_key_id_enc),
    has_r2_secret_key: Boolean(decryptSecret(integ.r2_secret_access_key_enc)),
    r2_secret_key_mask: maskSecret(integ.r2_secret_access_key_enc),
    r2_bucket_name: integ.r2_bucket_name || "",
    r2_public_url: integ.r2_public_url || "",
    using_global_r2_fallback: false,
    has_tiktok_token: Boolean(decryptSecret(integ.tiktok_token_enc)),
    tiktok_open_id: integ.tiktok_open_id || "",
    tiktok_enabled: Boolean(decryptSecret(integ.tiktok_token_enc)),
    meta_webhook_enabled: Boolean(integ.meta_webhook_enabled),
    has_meta_app_secret: Boolean(decryptSecret(integ.meta_app_secret_enc)),
    allow_image_ai_fallback: Boolean(integ.allow_image_ai_fallback),
    reels_renderer_ready: Boolean(process.env.REELS_RENDER_WORKER_URL?.trim()),
    ai_service_preferences: resolveCompanyAIServicePreferences(integ),
  };
}

export async function appendAuditLog(params: {
  company_id?: string | null;
  user_id?: string | null;
  action: string;
  details_json?: Record<string, unknown>;
}): Promise<void> {
  const item: AuditLogItem = {
    id: generateId("aud"),
    company_id: params.company_id ?? null,
    user_id: params.user_id ?? null,
    action: params.action,
    details_json: params.details_json ?? {},
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    try {
      await sbRequest("audit_logs", {
        method: "POST",
        body: JSON.stringify(item),
      });
      return;
    } catch {
      // Fallback para memória se falhar
    }
  }

  const mem = getMemDb();
  mem.audits.unshift(item);
  if (mem.audits.length > 200) mem.audits.length = 200;
}

export async function countCompanyAuditActionsSince(
  companyId: string,
  action: string,
  sinceIso: string
): Promise<number> {
  if (isSupabaseConfigured()) {
    try {
      const rows = (await sbRequest(
        `audit_logs?company_id=eq.${encodeURIComponent(
          companyId
        )}&action=eq.${encodeURIComponent(action)}&created_at=gte.${encodeURIComponent(
          sinceIso
        )}&select=id`
      )) as Array<{ id: string }>;
      return Array.isArray(rows) ? rows.length : 0;
    } catch {
      // Fallback para memória se falhar
    }
  }

  const mem = getMemDb();
  return mem.audits.filter(
    (a) =>
      a.company_id === companyId &&
      a.action === action &&
      a.created_at >= sinceIso
  ).length;
}

/**
 * Retorna exclusivamente as chaves de IA cadastradas pela própria empresa (sem fallback para variáveis de ambiente).
 */
export async function getCompanyClientAiKeys(companyId: string): Promise<{
  preferred_text_ai: "GEMINI" | "OPENAI" | "CLAUDE";
  gemini_api_key: string | null;
  openai_api_key: string | null;
  anthropic_api_key: string | null;
}> {
  const integ = await getCompanyIntegrations(companyId);
  return {
    preferred_text_ai: integ.preferred_text_ai,
    gemini_api_key: decryptSecret(integ.gemini_key_enc),
    openai_api_key: decryptSecret(integ.openai_key_enc),
    anthropic_api_key: decryptSecret(integ.anthropic_key_enc),
  };
}

export async function authenticateLogin(params: {
  email?: string;
  password?: string;
  cronSecret?: string;
}): Promise<{ user: Omit<UserAccount, "password_hash">; mode: "supabase" | "memory" } | null> {
  await ensureSeededInSupabase();
  const envCronSecret = process.env.CRON_SECRET?.trim();

  // Suporte direto ao CRON_SECRET ou campo senha com CRON_SECRET para Super Admin
  const rawSecret = params.cronSecret?.trim() || params.password?.trim() || "";
  if (
    envCronSecret &&
    rawSecret === envCronSecret &&
    (!params.email?.trim() ||
      params.email.trim().toLowerCase() === "admin@meugestordigital.com.br")
  ) {
    const users = await listUsersInternal();
    const superAdmin =
      users.find((u) => u.role === "SUPER_ADMIN") || getMemDb().users[0];
    const { password_hash: _ignored, ...safeUser } = superAdmin;
    void _ignored;
    await appendAuditLog({
      company_id: safeUser.company_id,
      user_id: safeUser.id,
      action: "USER_LOGIN_CRON_SECRET",
      details_json: { email: safeUser.email },
    });
    return { user: safeUser, mode: getDatabaseMode() };
  }

  const email = params.email?.trim().toLowerCase();
  const password = params.password?.trim() || "";
  if (!email || !password) return null;

  const users = await listUsersInternal();
  const found = users.find((u) => u.email.toLowerCase() === email);

  if (!found) return null;

  let authenticatedViaSupabaseAuth = false;
  if (isSupabaseConfigured()) {
    const sbUser = await findSupabaseAuthUserByEmail(email);
    if (sbUser && !sbUser.email_confirmed_at && !sbUser.confirmed_at) {
      throw new EmailNotConfirmedError(email);
    }
    authenticatedViaSupabaseAuth = await verifyPasswordWithSupabaseAuth(
      email,
      password
    );
  }

  const validLocalHash = verifyPassword(password, found.password_hash);
  if (!authenticatedViaSupabaseAuth && !validLocalHash) return null;

  if (authenticatedViaSupabaseAuth && !validLocalHash && isSupabaseConfigured()) {
    // Sincroniza hash local quando a senha foi alterada diretamente no Supabase Auth
    await sbRequest(`users?email=eq.${encodeURIComponent(email)}`, {
      method: "PATCH",
      body: JSON.stringify({ password_hash: hashPassword(password) }),
    }).catch(() => {});
  } else if (!authenticatedViaSupabaseAuth && validLocalHash && isSupabaseConfigured()) {
    // Garante que usuários antigos passem a existir no Authentication -> Users do Supabase
    await ensureSupabaseAuthUser({
      email: found.email,
      password,
      name: found.name,
      role: found.role,
      company_id: found.company_id,
    });
  }

  const { password_hash: _ignored, ...safeUser } = found;
  void _ignored;
  await appendAuditLog({
    company_id: safeUser.company_id,
    user_id: safeUser.id,
    action: "USER_LOGIN",
    details_json: { email: safeUser.email, role: safeUser.role },
  });
  return { user: safeUser, mode: getDatabaseMode() };
}

async function listUsersInternal(): Promise<UserAccount[]> {
  if (isSupabaseConfigured()) {
    try {
      return await sbRequest<UserAccount[]>("users?select=*&order=created_at.asc");
    } catch {
      return getMemDb().users;
    }
  }
  return getMemDb().users;
}

export async function listPlans(): Promise<Plan[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<Plan[]>("plans?select=*&order=price_brl.asc");
      return rows.map(normalizePlanRow);
    } catch {
      return getMemDb().plans.map(normalizePlanRow);
    }
  }
  return getMemDb().plans.map(normalizePlanRow);
}

export async function isCompanyCampaignsAllowed(
  companyId: string
): Promise<{ allowed: boolean; planName: string }> {
  const [company, plans] = await Promise.all([
    getCompanyById(companyId),
    listPlans(),
  ]);
  const plan = plans.find((p) => p.id === company?.plan_id) || plans[0];
  return {
    allowed: plan ? plan.allow_campaigns !== false : true,
    planName: plan?.name || "Atual",
  };
}

export async function isCompanyCommentDmAllowed(
  companyId: string
): Promise<{ allowed: boolean; planName: string }> {
  const [company, plans] = await Promise.all([
    getCompanyById(companyId),
    listPlans(),
  ]);
  const plan = plans.find((p) => p.id === company?.plan_id) || plans[0];
  return {
    allowed: plan ? Boolean(plan.allow_comment_dm) : false,
    planName: plan?.name || "Atual",
  };
}

export async function listCompanies(): Promise<Company[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      return await sbRequest<Company[]>(
        "companies?select=*&order=created_at.asc"
      );
    } catch {
      return getMemDb().companies;
    }
  }
  return getMemDb().companies;
}

export async function getCompanyById(companyId: string): Promise<Company | null> {
  const companies = await listCompanies();
  return companies.find((c) => c.id === companyId) || null;
}

export async function isConfiguredCompanyR2Hostname(
  hostname: string
): Promise<boolean> {
  const targetHost = hostname.trim().toLowerCase();
  if (!targetHost) return false;

  let urls: string[] = [];
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<Array<{ r2_public_url?: string | null }>>(
        "company_integrations?select=r2_public_url&r2_public_url=not.is.null"
      );
      urls = rows.map((r) => r.r2_public_url || "").filter(Boolean);
    } catch {
      urls = getMemDb().integrations.map((i) => i.r2_public_url || "").filter(Boolean);
    }
  } else {
    urls = getMemDb().integrations.map((i) => i.r2_public_url || "").filter(Boolean);
  }

  for (const raw of urls) {
    try {
      const parsed = new URL(raw.trim());
      if (
        parsed.protocol === "https:" &&
        parsed.hostname.toLowerCase() === targetHost
      ) {
        return true;
      }
    } catch {
      // Ignora URL inválida salva na integração
    }
  }
  return false;
}

const DARK_LOGO_MARKER = "||dark:";
const CARD_LAYOUT_MARKER = "||layout:";

function packBrandThemePreset(
  themePreset?: string | null,
  cardLayout?: BrandCardLayout | null
): string {
  const cleanPreset =
    String(themePreset || "")
      .split(CARD_LAYOUT_MARKER)[0]
      ?.trim() || "luminoso-tech";
  const normalizedLayout = normalizeBrandCardLayout(cardLayout);
  if (normalizedLayout !== "classic_luminous") {
    return `${cleanPreset}${CARD_LAYOUT_MARKER}${normalizedLayout}`;
  }
  return cleanPreset;
}

function unpackBrandRow(b: BrandSettings): BrandSettings {
  const rawTheme = String(b.theme_preset || "");
  const [presetPart, layoutPart] = rawTheme.includes(CARD_LAYOUT_MARKER)
    ? rawTheme.split(CARD_LAYOUT_MARKER)
    : [rawTheme, undefined];
  const cleanPreset = presetPart?.trim() || "luminoso-tech";
  const resolvedLayout = normalizeBrandCardLayout(layoutPart || b.card_layout);

  const raw = b.logo_url || "";
  if (raw.includes(DARK_LOGO_MARKER)) {
    const [lightPart, darkPart] = raw.split(DARK_LOGO_MARKER);
    return {
      ...b,
      theme_preset: cleanPreset,
      card_layout: resolvedLayout,
      logo_url: lightPart.trim() || null,
      logo_dark_url: darkPart?.trim() || null,
    };
  }
  return {
    ...b,
    theme_preset: cleanPreset,
    card_layout: resolvedLayout,
    logo_url: raw.trim() || null,
    logo_dark_url: b.logo_dark_url || null,
  };
}

function packBrandLogoField(
  lightUrl?: string | null,
  darkUrl?: string | null
): string | null {
  const l = (lightUrl || "").trim();
  const d = (darkUrl || "").trim();
  if (!l && !d) return null;
  if (d) return `${l}${DARK_LOGO_MARKER}${d}`;
  return l;
}

export async function getBrandSettings(
  companyId: string
): Promise<BrandSettings> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<BrandSettings[]>(
        `brand_settings?company_id=eq.${encodeURIComponent(companyId)}&limit=1`
      );
      if (rows[0]) return unpackBrandRow(rows[0]);
    } catch {
      // Fallback
    }
  }
  const found = getMemDb().brands.find((b) => b.company_id === companyId);
  if (found) return unpackBrandRow(found);

  const preset = LUMINOUS_THEME_PRESETS[0];
  return {
    company_id: companyId,
    theme_preset: preset.id,
    card_layout: "classic_luminous",
    footer_name: "Sua Empresa",
    subtitle_default: "",
    cta_default: 'COMENTE "EU QUERO"',
    logo_url: null,
    logo_dark_url: null,
    primary_color: preset.primary_color,
    secondary_color: preset.secondary_color,
    accent_color: preset.accent_color,
    bg_color: preset.bg_color,
    text_color: preset.text_color,
  };
}

export async function getCompanyIntegrations(
  companyId: string
): Promise<CompanyIntegrations> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<CompanyIntegrations[]>(
        `integrations?company_id=eq.${encodeURIComponent(companyId)}&limit=1`
      );
      if (rows[0]) return unpackIntegrationsRow(rows[0]);
    } catch {
      // Fallback
    }
  }
  const found = getMemDb().integrations.find((i) => i.company_id === companyId);
  if (found) return unpackIntegrationsRow(found);

  return {
    company_id: companyId,
    preferred_text_ai: "GEMINI",
    preferred_image_ai: "OPENAI_MINI",
    gemini_key_enc: null,
    openai_key_enc: null,
    anthropic_key_enc: null,
    meta_token_enc: null,
    meta_token_expires_at: null,
    ig_user_id: null,
    fb_page_id: null,
    r2_account_id: null,
    r2_access_key_id_enc: null,
    r2_secret_access_key_enc: null,
    r2_bucket_name: null,
    r2_public_url: null,
    tiktok_token_enc: null,
    tiktok_open_id: null,
    tiktok_enabled: false,
    meta_webhook_enabled: false,
    meta_app_secret_enc: null,
  };
}

export async function getCompanySecrets(companyId: string) {
  const integ = await getCompanyIntegrations(companyId);
  return {
    preferred_text_ai: integ.preferred_text_ai,
    preferred_image_ai: integ.preferred_image_ai,
    gemini_api_key: decryptSecret(integ.gemini_key_enc) || null,
    openai_api_key: decryptSecret(integ.openai_key_enc) || null,
    anthropic_api_key: decryptSecret(integ.anthropic_key_enc) || null,
    meta_access_token: decryptSecret(integ.meta_token_enc),
    meta_token_expires_at: integ.meta_token_expires_at || null,
    meta_webhook_enabled: Boolean(integ.meta_webhook_enabled),
    meta_app_secret: decryptSecret(integ.meta_app_secret_enc) || null,
    ig_user_id: integ.ig_user_id?.trim() || null,
    fb_page_id: integ.fb_page_id?.trim() || null,
    r2_config: {
      accountId: integ.r2_account_id?.trim() || null,
      accessKeyId: decryptSecret(integ.r2_access_key_id_enc),
      secretAccessKey: decryptSecret(integ.r2_secret_access_key_enc),
      bucketName: integ.r2_bucket_name?.trim() || null,
      publicUrl: integ.r2_public_url?.trim() || null,
    },
    tiktok_access_token: decryptSecret(integ.tiktok_token_enc),
    tiktok_refresh_token: decryptSecret(integ.tiktok_refresh_token_enc),
    tiktok_expires_at: integ.tiktok_expires_at || null,
    tiktok_open_id: integ.tiktok_open_id?.trim() || null,
    tiktok_enabled: Boolean(decryptSecret(integ.tiktok_token_enc)),
    allow_image_ai_fallback: Boolean(integ.allow_image_ai_fallback),
    reels_renderer_ready: Boolean(process.env.REELS_RENDER_WORKER_URL?.trim()),
    ai_service_preferences: resolveCompanyAIServicePreferences(integ),
  };
}

export async function refreshTikTokTokenIfNeeded(
  companyId: string
): Promise<string | null> {
  const secrets = await getCompanySecrets(companyId);
  if (!secrets.tiktok_enabled || !secrets.tiktok_access_token) {
    return null;
  }
  const expiresMs = secrets.tiktok_expires_at
    ? new Date(secrets.tiktok_expires_at).getTime()
    : 0;
  const needsRefresh =
    Boolean(secrets.tiktok_refresh_token) &&
    (!expiresMs || Date.now() >= expiresMs - 10 * 60_000);

  if (!needsRefresh) {
    return secrets.tiktok_access_token;
  }

  const clientKey = process.env.TIKTOK_CLIENT_KEY?.trim();
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET?.trim();
  if (!clientKey || !clientSecret || !secrets.tiktok_refresh_token) {
    return secrets.tiktok_access_token;
  }

  try {
    const body = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: secrets.tiktok_refresh_token,
    });
    const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
    };
    if (res.ok && data.access_token) {
      const expiresAt = new Date(
        Date.now() + Number(data.expires_in || 86400) * 1000
      ).toISOString();
      await saveCompanyIntegrations(companyId, {
        tiktok_access_token: data.access_token,
        tiktok_refresh_token:
          data.refresh_token || secrets.tiktok_refresh_token,
        tiktok_expires_at: expiresAt,
        tiktok_open_id: data.open_id || secrets.tiktok_open_id || undefined,
        tiktok_enabled: true,
      });
      return data.access_token;
    }
  } catch {
    // Mantém token atual se o refresh falhar momentaneamente
  }
  return secrets.tiktok_access_token;
}

export function parseScheduleTimes(
  scheduleTime?: string | null,
  scheduleTimes?: string[] | null
): string[] {
  const raw = Array.isArray(scheduleTimes) && scheduleTimes.length > 0
    ? scheduleTimes
    : String(scheduleTime || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  const valid = Array.from(
    new Set(
      raw
        .map((s) => s.trim())
        .filter((s) => /^\d{2}:\d{2}$/.test(s))
    )
  ).sort();
  return valid.length > 0 ? valid : ["10:00"];
}

export function normalizePublishTargets(
  raw?: Partial<PublishTargets> | null,
  legacyStories?: boolean
): PublishTargets {
  if (raw && typeof raw === "object") {
    const next: PublishTargets = {
      ig_feed: raw.ig_feed ?? true,
      ig_stories: raw.ig_stories ?? Boolean(legacyStories),
      ig_reels: Boolean(raw.ig_reels),
      fb_feed: raw.fb_feed ?? true,
      fb_stories: raw.fb_stories ?? Boolean(legacyStories),
      fb_reels: Boolean(raw.fb_reels),
      tiktok_feed: raw.tiktok_feed ?? true,
    };
    if (
      !next.ig_feed &&
      !next.ig_stories &&
      !next.ig_reels &&
      !next.fb_feed &&
      !next.fb_stories &&
      !next.fb_reels &&
      !next.tiktok_feed
    ) {
      next.ig_feed = true;
    }
    return next;
  }
  return {
    ig_feed: true,
    ig_stories: Boolean(legacyStories),
    ig_reels: false,
    fb_feed: true,
    fb_stories: Boolean(legacyStories),
    fb_reels: false,
    tiktok_feed: true,
  };
}

function serializePublishTargets(t: PublishTargets): string {
  const keys: Array<keyof PublishTargets> = [
    "ig_feed",
    "ig_stories",
    "ig_reels",
    "fb_feed",
    "fb_stories",
    "fb_reels",
    "tiktok_feed",
  ];
  return keys.filter((k) => Boolean(t[k])).join(",");
}

function parseSerializedTargets(raw: string): PublishTargets {
  const set = new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  return normalizePublishTargets({
    ig_feed: set.has("ig_feed"),
    ig_stories: set.has("ig_stories"),
    ig_reels: set.has("ig_reels"),
    fb_feed: set.has("fb_feed"),
    fb_stories: set.has("fb_stories"),
    fb_reels: set.has("fb_reels"),
    tiktok_feed: set.has("tiktok_feed"),
  });
}

function unpackTopicRow(t: Topic): Topic {
  let cleanNiche = t.niche_template || "custom";
  let mode = t.ai_photo_mode;
  let imgPref = t.preferred_image_ai ?? null;
  let imgModelPref = t.preferred_image_model?.trim() || null;
  let textPref = t.preferred_text_ai ?? null;
  let textModelPref = t.preferred_text_model?.trim() || null;
  let photoUsageMode: TopicPhotoUsageMode | null = t.photo_usage_mode ?? null;
  let categoryName = t.category_name?.trim() || null;
  let publishToStories = Boolean(t.publish_to_stories);
  let parsedTargets: PublishTargets | null = t.publish_targets
    ? normalizePublishTargets(t.publish_targets, publishToStories)
    : null;

  const catMarker = "__cat:";
  const catIdx = cleanNiche.indexOf(catMarker);
  if (catIdx >= 0) {
    const rawHex = cleanNiche.slice(catIdx + catMarker.length).split("__")[0];
    cleanNiche =
      (cleanNiche.slice(0, catIdx) +
        cleanNiche.slice(catIdx + catMarker.length + rawHex.length)) ||
      "custom";
    if (!categoryName && /^[0-9a-f]+$/i.test(rawHex)) {
      try {
        categoryName = Buffer.from(rawHex, "hex").toString("utf8").trim() || null;
      } catch {
        // ignora hex inválido
      }
    }
  }

  const targetsMarker = "__targets:";
  const tIdx = cleanNiche.indexOf(targetsMarker);
  if (tIdx >= 0) {
    const rawTargets = cleanNiche.slice(tIdx + targetsMarker.length).split("__")[0];
    cleanNiche =
      (cleanNiche.slice(0, tIdx) +
        cleanNiche.slice(tIdx + targetsMarker.length + rawTargets.length)) ||
      "custom";
    parsedTargets = parseSerializedTargets(rawTargets);
  }

  const extractMarkerValue = (marker: string): string | null => {
    const idx = cleanNiche.indexOf(marker);
    if (idx < 0) return null;
    const rawVal = cleanNiche.slice(idx + marker.length).split("__")[0];
    cleanNiche =
      (cleanNiche.slice(0, idx) +
        cleanNiche.slice(idx + marker.length + rawVal.length)) ||
      "custom";
    return rawVal || null;
  };

  const rawImgModel = extractMarkerValue("__imgm:");
  if (rawImgModel && !imgModelPref) {
    imgModelPref = rawImgModel;
  }

  const rawTextProv = extractMarkerValue("__txtp:");
  if (
    (rawTextProv === "GEMINI" ||
      rawTextProv === "OPENAI" ||
      rawTextProv === "CLAUDE") &&
    !textPref
  ) {
    textPref = rawTextProv;
  }

  const rawTextModel = extractMarkerValue("__txtm:");
  if (rawTextModel && !textModelPref) {
    textModelPref = rawTextModel;
  }

  const rawPhotoUsage = extractMarkerValue("__photousage:");
  if (rawPhotoUsage === "multi") {
    photoUsageMode = photoUsageMode || "MULTI_REFERENCE";
  } else if (rawPhotoUsage === "queue") {
    photoUsageMode = photoUsageMode || "SINGLE_QUEUE";
  } else if (rawPhotoUsage === "none") {
    photoUsageMode = photoUsageMode || "NO_PHOTO";
  }

  let repostMode: TopicRepostMode =
    t.repost_mode === "REPOST_ONLY" || t.repost_mode === "AFTER_POOL"
      ? t.repost_mode
      : "OFF";
  let repostTargetPool = Number(t.repost_target_pool ?? 15);
  let repostCaptionMode: TopicRepostCaptionMode =
    t.repost_caption_mode === "NEW_AI" ? "NEW_AI" : "SAME";
  let repostMinDays = Number(t.repost_min_days ?? 15);
  let repostCycleReposts = Number(t.repost_cycle_reposts ?? 3);
  let repostCycleNew = Number(t.repost_cycle_new ?? 0);

  const rawRepost = extractMarkerValue("__repost:");
  if (rawRepost) {
    const [m, poolStr, cap, daysStr, cycleRepStr, cycleNewStr] =
      rawRepost.split(":");
    if (m === "REPOST_ONLY" || m === "AFTER_POOL" || m === "OFF") {
      repostMode = m;
    }
    const parsedPool = Number(poolStr);
    if (Number.isFinite(parsedPool)) repostTargetPool = parsedPool;
    if (cap === "NEW_AI" || cap === "SAME") repostCaptionMode = cap;
    const parsedDays = Number(daysStr);
    if (Number.isFinite(parsedDays)) repostMinDays = parsedDays;
    if (cycleRepStr !== undefined) {
      const parsedRep = Number(cycleRepStr);
      if (Number.isFinite(parsedRep)) repostCycleReposts = parsedRep;
    }
    if (cycleNewStr !== undefined) {
      const parsedNew = Number(cycleNewStr);
      if (Number.isFinite(parsedNew)) repostCycleNew = parsedNew;
    }
  }
  repostTargetPool = Math.max(
    1,
    Math.min(200, Math.round(Number.isFinite(repostTargetPool) ? repostTargetPool : 15))
  );
  repostMinDays = Math.max(
    1,
    Math.min(365, Math.round(Number.isFinite(repostMinDays) ? repostMinDays : 15))
  );
  repostCycleReposts = Math.max(
    1,
    Math.min(
      200,
      Math.round(Number.isFinite(repostCycleReposts) ? repostCycleReposts : 3)
    )
  );
  repostCycleNew = Math.max(
    0,
    Math.min(50, Math.round(Number.isFinite(repostCycleNew) ? repostCycleNew : 0))
  );

  let rawArtQueueMode: TopicRawArtQueueMode =
    t.raw_art_queue_mode === "PAUSE_WHEN_DONE" ? "PAUSE_WHEN_DONE" : "LOOP";
  let rawArtVisionCaption =
    typeof t.raw_art_vision_caption === "boolean"
      ? t.raw_art_vision_caption
      : true;
  const rawQueue = extractMarkerValue("__rawq:");
  if (rawQueue) {
    const [qMode, vFlag] = rawQueue.split(":");
    if (qMode === "PAUSE_WHEN_DONE" || qMode === "LOOP") {
      rawArtQueueMode = qMode;
    }
    if (vFlag === "0") {
      rawArtVisionCaption = false;
    } else if (vFlag === "1") {
      rawArtVisionCaption = true;
    }
  }

  const storiesMarker = "__stories:1";
  if (cleanNiche.includes(storiesMarker)) {
    publishToStories = true;
    cleanNiche = cleanNiche.replace(storiesMarker, "") || "custom";
  }

  const imgMarker = "__img:";
  const imgIdx = cleanNiche.indexOf(imgMarker);
  if (imgIdx >= 0) {
    const rawImg = cleanNiche.slice(imgIdx + imgMarker.length).split("__")[0];
    cleanNiche = cleanNiche.slice(0, imgIdx) || "custom";
    if (rawImg === "GEMINI" || rawImg === "OPENAI" || rawImg === "OPENAI_MINI") {
      imgPref = imgPref || rawImg;
    }
  }

  const marker = "__mode:";
  const idx = cleanNiche.indexOf(marker);
  if (idx >= 0) {
    mode = (cleanNiche.slice(idx + marker.length) as Topic["ai_photo_mode"]) || mode;
    cleanNiche = cleanNiche.slice(0, idx) || "custom";
  }

  const finalTargets =
    parsedTargets || normalizePublishTargets(null, publishToStories);
  const hasStories = finalTargets.ig_stories || finalTargets.fb_stories;
  const hasFeed = finalTargets.ig_feed || finalTargets.fb_feed;
  const derivedRatio = !hasFeed && (hasStories || finalTargets.tiktok_feed)
    ? "9:16"
    : "1:1";

  const schedule_times = parseScheduleTimes(t.schedule_time, t.schedule_times);
  return {
    ...t,
    category_name: categoryName,
    niche_template: cleanNiche,
    ai_photo_mode: mode,
    photo_usage_mode: photoUsageMode,
    preferred_text_ai: textPref,
    preferred_text_model: textModelPref,
    preferred_image_ai: imgPref,
    preferred_image_model: imgModelPref,
    publish_to_stories: hasStories,
    publish_targets: finalTargets,
    aspect_ratio: derivedRatio,
    schedule_times,
    schedule_time: schedule_times[0],
    repost_mode: repostMode,
    repost_target_pool: repostTargetPool,
    repost_caption_mode: repostCaptionMode,
    repost_min_days: repostMinDays,
    repost_cycle_reposts: repostCycleReposts,
    repost_cycle_new: repostCycleNew,
    raw_art_queue_mode: rawArtQueueMode,
    raw_art_vision_caption: rawArtVisionCaption,
  };
}

export async function listTopicCategories(
  companyId: string
): Promise<TopicCategory[]> {
  await ensureSeededInSupabase();
  let rows: TopicCategory[] = [];
  if (isSupabaseConfigured()) {
    try {
      rows = await sbRequest<TopicCategory[]>(
        `topic_categories?company_id=eq.${encodeURIComponent(companyId)}&order=name.asc`
      );
    } catch {
      rows = getMemDb().topic_categories.filter(
        (c) => c.company_id === companyId
      );
    }
  } else {
    rows = getMemDb().topic_categories.filter(
      (c) => c.company_id === companyId
    );
  }

  // Garante que categorias já vinculadas a assuntos antigos também apareçam no cadastro
  const companyTopics = await listTopicsByCompany(companyId);
  const byNorm = new Map<string, TopicCategory>();
  for (const r of rows) {
    const clean = r.name?.trim();
    if (!clean) continue;
    byNorm.set(normalizeCategoryBasic(clean) || clean.toLowerCase(), {
      ...r,
      name: clean,
    });
  }
  for (const t of companyTopics) {
    const catName = t.category_name?.trim();
    if (!catName) continue;
    const key = normalizeCategoryBasic(catName) || catName.toLowerCase();
    if (!byNorm.has(key)) {
      byNorm.set(key, {
        id: `legacy_cat_${Buffer.from(key, "utf8").toString("hex").slice(0, 16)}`,
        company_id: companyId,
        name: catName,
        created_at: t.created_at,
      });
    }
  }

  return Array.from(byNorm.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "pt-BR")
  );
}

export async function createTopicCategory(
  companyId: string,
  rawName: string,
  userId?: string
): Promise<TopicCategory> {
  const cleanName = String(rawName || "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanName.length < 2) {
    throw new Error("O nome da categoria deve ter pelo menos 2 caracteres.");
  }
  if (cleanName.length > 60) {
    throw new Error("O nome da categoria deve ter no máximo 60 caracteres.");
  }

  const existing = await listTopicCategories(companyId);
  const conflict = findSimilarTopicCategory(cleanName, existing);
  if (conflict) {
    throw new Error(
      `Já existe uma categoria igual ou muito parecida: "${conflict.name}". Use a existente para evitar duplicidade.`
    );
  }

  const entry: TopicCategory = {
    id: generateId("cat"),
    company_id: companyId,
    name: cleanName,
    created_at: new Date().toISOString(),
  };

  let persistedInSupabase = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest("topic_categories", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(entry),
      });
      persistedInSupabase = true;
    } catch {
      // Fallback em memória caso a tabela topic_categories ainda não exista no Supabase
    }
  }

  if (!persistedInSupabase) {
    getMemDb().topic_categories.push(entry);
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "TOPIC_CATEGORY_CREATED",
    details_json: { category_id: entry.id, name: entry.name },
  });

  return entry;
}

export async function renameTopicCategory(
  companyId: string,
  categoryId: string,
  rawNewName: string,
  userId?: string
): Promise<TopicCategory> {
  const cleanName = String(rawNewName || "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanName.length < 2) {
    throw new Error("O nome da categoria deve ter pelo menos 2 caracteres.");
  }
  if (cleanName.length > 60) {
    throw new Error("O nome da categoria deve ter no máximo 60 caracteres.");
  }

  const existing = await listTopicCategories(companyId);
  const target = existing.find((c) => c.id === categoryId);
  if (!target) {
    throw new Error("Categoria não encontrada para esta empresa.");
  }

  const conflict = findSimilarTopicCategory(cleanName, existing, categoryId);
  if (conflict) {
    throw new Error(
      `Já existe outra categoria igual ou muito parecida: "${conflict.name}".`
    );
  }

  const oldName = target.name;
  let updatedRow: TopicCategory = { ...target, name: cleanName };

  if (isSupabaseConfigured() && !categoryId.startsWith("legacy_cat_")) {
    try {
      const rows = await sbRequest<TopicCategory[]>(
        `topic_categories?id=eq.${encodeURIComponent(categoryId)}&company_id=eq.${encodeURIComponent(companyId)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ name: cleanName }),
        }
      );
      if (rows?.[0]) updatedRow = rows[0];
    } catch {
      // fallback
    }
  } else if (isSupabaseConfigured() && categoryId.startsWith("legacy_cat_")) {
    const newRec: TopicCategory = {
      id: generateId("cat"),
      company_id: companyId,
      name: cleanName,
      created_at: new Date().toISOString(),
    };
    try {
      await sbRequest("topic_categories", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(newRec),
      });
      updatedRow = newRec;
    } catch {
      // fallback
    }
  }

  const mem = getMemDb();
  const memIdx = mem.topic_categories.findIndex(
    (c) => c.id === categoryId && c.company_id === companyId
  );
  if (memIdx >= 0) {
    mem.topic_categories[memIdx] = updatedRow;
  } else if (categoryId.startsWith("legacy_cat_")) {
    mem.topic_categories.push(updatedRow);
  }

  // Propaga a renomeação para todos os assuntos vinculados à categoria antiga
  const companyTopics = await listTopicsByCompany(companyId);
  const oldNorm = normalizeCategoryBasic(oldName) || oldName.toLowerCase();
  for (const t of companyTopics) {
    const tCat = t.category_name?.trim();
    if (!tCat) continue;
    const tNorm = normalizeCategoryBasic(tCat) || tCat.toLowerCase();
    if (tNorm === oldNorm && tCat !== cleanName) {
      await upsertTopic(
        companyId,
        {
          ...t,
          category_name: cleanName,
        },
        userId
      );
    }
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "TOPIC_CATEGORY_RENAMED",
    details_json: { category_id: updatedRow.id, from: oldName, to: cleanName },
  });

  return updatedRow;
}

export async function deleteTopicCategory(
  companyId: string,
  categoryId: string,
  userId?: string
): Promise<void> {
  const existing = await listTopicCategories(companyId);
  const target = existing.find((c) => c.id === categoryId);
  if (!target) {
    throw new Error("Categoria não encontrada para esta empresa.");
  }

  const targetNorm =
    normalizeCategoryBasic(target.name) || target.name.toLowerCase();
  const companyTopics = await listTopicsByCompany(companyId);
  const linkedCount = companyTopics.filter((t) => {
    const tCat = t.category_name?.trim();
    if (!tCat) return false;
    return (normalizeCategoryBasic(tCat) || tCat.toLowerCase()) === targetNorm;
  }).length;

  if (linkedCount > 0) {
    throw new Error(
      `A categoria "${target.name}" está vinculada a ${linkedCount} assunto(s). Edite ou mova os assuntos para outra categoria antes de excluir.`
    );
  }

  if (isSupabaseConfigured() && !categoryId.startsWith("legacy_cat_")) {
    try {
      await sbRequest(
        `topic_categories?id=eq.${encodeURIComponent(categoryId)}&company_id=eq.${encodeURIComponent(companyId)}`,
        { method: "DELETE" }
      );
    } catch {
      // fallback
    }
  }

  const mem = getMemDb();
  mem.topic_categories = mem.topic_categories.filter(
    (c) => !(c.id === categoryId && c.company_id === companyId)
  );

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "TOPIC_CATEGORY_DELETED",
    details_json: { category_id: categoryId, name: target.name },
  });
}

export async function listTopicsByCompany(companyId: string): Promise<Topic[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<Topic[]>(
        `topics?company_id=eq.${encodeURIComponent(companyId)}&order=created_at.asc`
      );
      return rows.map(unpackTopicRow);
    } catch {
      // Fallback
    }
  }
  return getMemDb().topics.filter((t) => t.company_id === companyId).map(unpackTopicRow);
}

const VALID_PHOTO_ROLES: TopicPhotoRole[] = [
  "PRODUCT",
  "BACKGROUND",
  "MODEL",
  "REFERENCE",
];

function normalizeTopicPhotoRole(raw?: unknown): TopicPhotoRole {
  return VALID_PHOTO_ROLES.includes(raw as TopicPhotoRole)
    ? (raw as TopicPhotoRole)
    : "REFERENCE";
}

function packTopicPhotoPromptField(params: {
  prompt?: string | null;
  role?: TopicPhotoRole | null;
  label?: string | null;
  include_in_ai?: boolean;
  media_type?: "IMAGE" | "VIDEO";
  duration_sec?: number | null;
  width?: number | null;
  height?: number | null;
  size_bytes?: number | null;
}): string | null {
  const cleanPrompt = params.prompt?.trim() || null;
  const role = normalizeTopicPhotoRole(params.role);
  const label = params.label?.trim() || null;
  const includeInAi = params.include_in_ai !== false;
  const mediaType: "IMAGE" | "VIDEO" =
    params.media_type === "VIDEO" ? "VIDEO" : "IMAGE";
  const durationSec =
    typeof params.duration_sec === "number" &&
    Number.isFinite(params.duration_sec) &&
    params.duration_sec > 0
      ? Math.round(params.duration_sec * 10) / 10
      : null;
  const width =
    typeof params.width === "number" && Number.isFinite(params.width) && params.width > 0
      ? Math.round(params.width)
      : null;
  const height =
    typeof params.height === "number" && Number.isFinite(params.height) && params.height > 0
      ? Math.round(params.height)
      : null;
  const sizeBytes =
    typeof params.size_bytes === "number" &&
    Number.isFinite(params.size_bytes) &&
    params.size_bytes > 0
      ? Math.round(params.size_bytes)
      : null;

  if (
    role === "REFERENCE" &&
    !label &&
    includeInAi &&
    mediaType === "IMAGE" &&
    durationSec === null &&
    width === null &&
    height === null &&
    sizeBytes === null
  ) {
    return cleanPrompt;
  }

  const metaObj: Record<string, unknown> = {
    role,
    label,
    include_in_ai: includeInAi,
  };
  if (mediaType === "VIDEO") metaObj.media_type = "VIDEO";
  if (durationSec !== null) metaObj.duration_sec = durationSec;
  if (width !== null) metaObj.width = width;
  if (height !== null) metaObj.height = height;
  if (sizeBytes !== null) metaObj.size_bytes = sizeBytes;

  const metaHex = Buffer.from(JSON.stringify(metaObj), "utf8").toString("hex");
  return `__pmeta:${metaHex}${cleanPrompt ? `__prompt:${cleanPrompt}` : ""}`;
}

function unpackTopicPhotoRow(p: TopicPhoto): TopicPhoto {
  let role: TopicPhotoRole = normalizeTopicPhotoRole(p.role);
  let label: string | null = p.label?.trim() || null;
  let includeInAi = p.include_in_ai !== false;
  let mediaType: "IMAGE" | "VIDEO" =
    p.media_type === "VIDEO" ? "VIDEO" : "IMAGE";
  let durationSec: number | null =
    typeof p.duration_sec === "number" ? p.duration_sec : null;
  let width: number | null = typeof p.width === "number" ? p.width : null;
  let height: number | null = typeof p.height === "number" ? p.height : null;
  let sizeBytes: number | null =
    typeof p.size_bytes === "number" ? p.size_bytes : null;
  let cleanPrompt = p.ai_prompt_used ?? null;

  if (typeof cleanPrompt === "string" && cleanPrompt.startsWith("__pmeta:")) {
    const withoutPrefix = cleanPrompt.slice("__pmeta:".length);
    const sepIdx = withoutPrefix.indexOf("__prompt:");
    const rawHex = sepIdx >= 0 ? withoutPrefix.slice(0, sepIdx) : withoutPrefix;
    const extractedPrompt =
      sepIdx >= 0 ? withoutPrefix.slice(sepIdx + "__prompt:".length) : null;
    if (/^[0-9a-f]+$/i.test(rawHex)) {
      try {
        const parsed = JSON.parse(
          Buffer.from(rawHex, "hex").toString("utf8")
        ) as {
          role?: TopicPhotoRole;
          label?: string | null;
          include_in_ai?: boolean;
          media_type?: "IMAGE" | "VIDEO";
          duration_sec?: number | null;
          width?: number | null;
          height?: number | null;
          size_bytes?: number | null;
        };
        role = normalizeTopicPhotoRole(parsed.role);
        label = typeof parsed.label === "string" ? parsed.label.trim() || null : null;
        includeInAi = parsed.include_in_ai !== false;
        mediaType = parsed.media_type === "VIDEO" ? "VIDEO" : mediaType;
        if (typeof parsed.duration_sec === "number" && parsed.duration_sec > 0) {
          durationSec = parsed.duration_sec;
        }
        if (typeof parsed.width === "number" && parsed.width > 0) {
          width = parsed.width;
        }
        if (typeof parsed.height === "number" && parsed.height > 0) {
          height = parsed.height;
        }
        if (typeof parsed.size_bytes === "number" && parsed.size_bytes > 0) {
          sizeBytes = parsed.size_bytes;
        }
        cleanPrompt = extractedPrompt;
      } catch {
        // mantém ai_prompt_used original se hex inválido
      }
    }
  }

  return {
    ...p,
    ai_prompt_used: cleanPrompt,
    role,
    label,
    include_in_ai: includeInAi,
    media_type: mediaType,
    duration_sec: durationSec,
    width,
    height,
    size_bytes: sizeBytes,
  };
}

export async function listPhotosByCompany(
  companyId: string
): Promise<TopicPhoto[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<TopicPhoto[]>(
        `topic_photos?company_id=eq.${encodeURIComponent(companyId)}&order=created_at.desc`
      );
      return rows.map(unpackTopicPhotoRow);
    } catch {
      // Fallback
    }
  }
  return getMemDb()
    .photos.filter((p) => p.company_id === companyId)
    .map(unpackTopicPhotoRow);
}

function unpackPostHistoryRow(p: PostHistoryItem): PostHistoryItem {
  const storyUrls =
    Array.isArray(p.story_image_urls_json) && p.story_image_urls_json.length > 0
      ? p.story_image_urls_json
      : Array.isArray(p.content_json?.story_image_urls)
      ? p.content_json.story_image_urls
      : [];
  const targets = p.publish_targets || p.content_json?.publish_targets;
  const organicMetrics =
    p.organic_metrics || p.content_json?.organic_metrics || null;
  return {
    ...p,
    story_image_urls_json: storyUrls,
    ...(targets ? { publish_targets: targets } : {}),
    ...(organicMetrics ? { organic_metrics: organicMetrics } : {}),
  };
}

export async function listPostsHistory(
  companyId?: string,
  limit = 250
): Promise<PostHistoryItem[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const filter = companyId
        ? `company_id=eq.${encodeURIComponent(companyId)}&`
        : "";
      const rows = await sbRequest<PostHistoryItem[]>(
        `posts_history?${filter}order=created_at.desc&limit=${limit}`
      );
      return rows.map(unpackPostHistoryRow);
    } catch {
      // Fallback
    }
  }
  const all = getMemDb().posts;
  const filtered = companyId
    ? all.filter((p) => p.company_id === companyId)
    : all;
  return [...filtered]
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    .slice(0, limit)
    .map(unpackPostHistoryRow);
}

export async function listAuditLogs(
  companyId?: string,
  limit = 60
): Promise<AuditLogItem[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const filter = companyId
        ? `company_id=eq.${encodeURIComponent(companyId)}&`
        : "";
      return await sbRequest<AuditLogItem[]>(
        `audit_logs?${filter}order=created_at.desc&limit=${limit}`
      );
    } catch {
      // Fallback
    }
  }
  const all = getMemDb().audits;
  const filtered = companyId
    ? all.filter((a) => a.company_id === companyId)
    : all;
  return filtered.slice(0, limit);
}

export async function getCompanyWorkspace(companyId: string) {
  const [
    company,
    plans,
    brand,
    integrations,
    topic_categories,
    topics,
    photos,
    posts,
    audits,
    tips,
    mgdPostsForDemo,
  ] = await Promise.all([
    getCompanyById(companyId),
    listPlans(),
    getBrandSettings(companyId),
    getCompanyIntegrations(companyId),
    listTopicCategories(companyId),
    listTopicsByCompany(companyId),
    listPhotosByCompany(companyId),
    listPostsHistory(companyId, 250),
    listAuditLogs(companyId, 30),
    listImprovementTips(companyId, 100),
    isDemoCompany(companyId)
      ? listPostsHistory(MGD_SOURCE_COMPANY_ID, 20).catch(() => [])
      : Promise.resolve([]),
  ]);

  if (!company) return null;
  const plan = plans.find((p) => p.id === company.plan_id) || plans[0];
  const finalTopics = isDemoCompany(companyId)
    ? enrichDemoWorkspaceTopics(topics)
    : topics;
  const finalCategories = isDemoCompany(companyId)
    ? enrichDemoWorkspaceCategories(topic_categories, finalTopics)
    : topic_categories;
  const topicById = new Map(finalTopics.map((t) => [t.id, t]));
  const enrichedPosts = posts.map((p) => {
    const matchedTopic = p.topic_id ? topicById.get(p.topic_id) : undefined;
    return {
      ...p,
      category_name: matchedTopic?.category_name?.trim() || p.category_name || null,
      topic_title: p.topic_title?.trim() || matchedTopic?.title,
    };
  });

  const basePosts =
    enrichedPosts.length === 0 && isDemoCompany(companyId)
      ? getDemoShowcasePosts(finalTopics)
      : enrichedPosts;
  const mirroredMgdPost = isDemoCompany(companyId)
    ? buildDemoMirrorPostFromMgd(mgdPostsForDemo)
    : null;
  const finalPosts =
    mirroredMgdPost && !basePosts.some((p) => p.id === mirroredMgdPost.id)
      ? [mirroredMgdPost, ...basePosts]
      : basePosts;

  return {
    database_mode: getDatabaseMode(),
    company,
    plan,
    brand,
    integrations: toPublicIntegrations(integrations),
    topic_categories: finalCategories,
    topics: finalTopics,
    photos,
    posts: finalPosts,
    audits,
    tips,
  };
}

export async function getSuperAdminSnapshot() {
  const [plans, companies, users, posts, audits, tips] = await Promise.all([
    listPlans(),
    listCompanies(),
    listUsersInternal(),
    listPostsHistory(undefined, 50),
    listAuditLogs(undefined, 80),
    listImprovementTips(undefined, 200),
  ]);

  const enrichedCompanies = await Promise.all(
    companies.map(async (c) => {
      const integ = await getCompanyIntegrations(c.id);
      const topics = await listTopicsByCompany(c.id);
      const plan = plans.find((p) => p.id === c.plan_id) || plans[0];
      const planPrice = Number(plan?.price_brl || 0);
      const extraMb = Math.max(0, Math.round(Number(c.extra_storage_mb ?? 0) || 0));
      const extraPricePerGb = Math.max(
        0,
        Number(plan?.extra_storage_price_per_gb_brl ?? 9.9)
      );
      const billing = calculateExtraStorageBilling({
        extraStorageMb: extraMb,
        pricePerGbBrl: extraPricePerGb,
        expiresAt: c.expires_at,
      });
      const extraStorageCostBrl = billing.extraMonthlyBrl;
      const totalMonthlyBrl = Number((planPrice + extraStorageCostBrl).toFixed(2));
      const totalFirstMonthBrl = billing.isProrated
        ? Number((planPrice + billing.proratedFirstMonthBrl).toFixed(2))
        : totalMonthlyBrl;
      return {
        ...c,
        plan_name: plan?.name || c.plan_id,
        plan_price: planPrice,
        plan_limit: plan?.max_posts_month || 12,
        plan_max_topics: plan?.max_topics || 15,
        extra_storage_price_per_gb_brl: extraPricePerGb,
        extra_storage_cost_brl: extraStorageCostBrl,
        extra_storage_prorated_brl: billing.proratedFirstMonthBrl,
        extra_storage_is_prorated: billing.isProrated,
        days_until_due: billing.daysUntilDue,
        total_first_month_brl: totalFirstMonthBrl,
        total_monthly_brl: totalMonthlyBrl,
        topics_count: topics.length,
        integrations: toPublicIntegrations(integ),
      };
    })
  );

  const safeUsers = users.map(({ password_hash: _p, ...u }) => {
    void _p;
    return u;
  });

  const activeCompaniesList = enrichedCompanies.filter(
    (c) => c.status === "ACTIVE"
  );
  const mrrPlan = Number(
    activeCompaniesList
      .reduce((sum, c) => sum + Number(c.plan_price || 0), 0)
      .toFixed(2)
  );
  const mrrExtraStorage = Number(
    activeCompaniesList
      .reduce((sum, c) => sum + Number(c.extra_storage_cost_brl || 0), 0)
      .toFixed(2)
  );
  const activeMrr = Number((mrrPlan + mrrExtraStorage).toFixed(2));

  return {
    database_mode: getDatabaseMode(),
    reels_renderer_ready: Boolean(process.env.REELS_RENDER_WORKER_URL?.trim()),
    metrics: {
      total_companies: companies.length,
      active_companies: activeCompaniesList.length,
      trial_companies: companies.filter((c) => c.status === "TRIAL").length,
      blocked_or_due: companies.filter(
        (c) => c.status === "BLOCKED" || c.status === "PAST_DUE"
      ).length,
      mrr_plan_brl: mrrPlan,
      mrr_extra_storage_brl: mrrExtraStorage,
      mrr_brl: activeMrr,
      total_posts_month: companies.reduce(
        (sum, c) => sum + (c.posts_used_month || 0),
        0
      ),
    },
    plans,
    companies: enrichedCompanies,
    users: safeUsers,
    posts,
    audits,
    tips,
  };
}

export async function saveBrandSettings(
  companyId: string,
  payload: Partial<BrandSettings>,
  userId?: string
): Promise<BrandSettings> {
  const current = await getBrandSettings(companyId);
  const rawThemePreset = String(
    payload.theme_preset !== undefined
      ? payload.theme_preset
      : current.theme_preset || "luminoso-tech"
  );
  const cleanThemePreset =
    rawThemePreset.split(CARD_LAYOUT_MARKER)[0]?.trim() || "luminoso-tech";
  const resolvedCardLayout = normalizeBrandCardLayout(
    payload.card_layout !== undefined
      ? payload.card_layout
      : current.card_layout
  );
  const next: BrandSettings = {
    ...current,
    ...payload,
    company_id: companyId,
    theme_preset: cleanThemePreset,
    card_layout: resolvedCardLayout,
  };

  if (isSupabaseConfigured()) {
    const dbRow: Record<string, unknown> = {
      ...next,
      theme_preset: packBrandThemePreset(next.theme_preset, next.card_layout),
      logo_url: packBrandLogoField(next.logo_url, next.logo_dark_url),
      updated_at: new Date().toISOString(),
    };
    delete dbRow.logo_dark_url;
    delete dbRow.card_layout;
    await sbRequest("brand_settings?on_conflict=company_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(dbRow),
    });
  } else {
    const mem = getMemDb();
    const idx = mem.brands.findIndex((b) => b.company_id === companyId);
    if (idx >= 0) mem.brands[idx] = next;
    else mem.brands.push(next);
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "BRAND_UPDATED",
    details_json: {
      theme_preset: next.theme_preset,
      card_layout: next.card_layout,
      footer_name: next.footer_name,
    },
  });

  return next;
}

export async function saveCompanyIntegrations(
  companyId: string,
  input: {
    preferred_text_ai?: "GEMINI" | "OPENAI" | "CLAUDE";
    preferred_image_ai?: "GEMINI" | "OPENAI" | "OPENAI_MINI";
    gemini_api_key?: string;
    openai_api_key?: string;
    anthropic_api_key?: string;
    meta_access_token?: string;
    meta_token_expires_at?: string | null;
    ig_user_id?: string;
    fb_page_id?: string;
    r2_account_id?: string;
    r2_access_key_id?: string;
    r2_secret_access_key?: string;
    r2_bucket_name?: string;
    r2_public_url?: string;
    tiktok_access_token?: string;
    tiktok_refresh_token?: string;
    tiktok_expires_at?: string | null;
    tiktok_open_id?: string;
    tiktok_enabled?: boolean;
    allow_image_ai_fallback?: boolean;
    ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  },
  userId?: string
): Promise<CompanyIntegrationsPublic> {
  const current = await getCompanyIntegrations(companyId);
  const incomingServicePrefs = sanitizeAIServicePreferencesInput(
    input.ai_service_preferences
  );
  const mergedServicePrefs = incomingServicePrefs
    ? {
        ...(current.ai_service_preferences || {}),
        ...incomingServicePrefs,
      }
    : current.ai_service_preferences;

  const nextPreferredTextAi = incomingServicePrefs?.post_copy
    ? toLegacyTextProvider(incomingServicePrefs.post_copy.provider)
    : input.preferred_text_ai || current.preferred_text_ai;

  const nextPreferredImageAi = incomingServicePrefs?.creative_image
    ? toLegacyImageProvider(incomingServicePrefs.creative_image.provider)
    : input.preferred_image_ai || current.preferred_image_ai;

  const next: CompanyIntegrations = {
    ...current,
    company_id: companyId,
    preferred_text_ai: nextPreferredTextAi,
    preferred_image_ai: nextPreferredImageAi,
    ai_service_preferences: mergedServicePrefs,
    allow_image_ai_fallback:
      input.allow_image_ai_fallback !== undefined
        ? Boolean(input.allow_image_ai_fallback)
        : Boolean(current.allow_image_ai_fallback),
    gemini_key_enc:
      input.gemini_api_key !== undefined
        ? input.gemini_api_key.trim()
          ? encryptSecret(input.gemini_api_key.trim())
          : null
        : current.gemini_key_enc,
    openai_key_enc:
      input.openai_api_key !== undefined
        ? input.openai_api_key.trim()
          ? encryptSecret(input.openai_api_key.trim())
          : null
        : current.openai_key_enc,
    anthropic_key_enc:
      input.anthropic_api_key !== undefined
        ? input.anthropic_api_key.trim()
          ? encryptSecret(input.anthropic_api_key.trim())
          : null
        : current.anthropic_key_enc,
    meta_token_enc:
      input.meta_access_token !== undefined
        ? encryptSecret(input.meta_access_token)
        : current.meta_token_enc,
    meta_token_expires_at:
      input.meta_token_expires_at !== undefined
        ? input.meta_token_expires_at
        : current.meta_token_expires_at,
    ig_user_id:
      input.ig_user_id !== undefined
        ? input.ig_user_id.trim() || null
        : current.ig_user_id,
    fb_page_id:
      input.fb_page_id !== undefined
        ? input.fb_page_id.trim() || null
        : current.fb_page_id,
    r2_account_id:
      input.r2_account_id !== undefined
        ? input.r2_account_id.trim() || null
        : current.r2_account_id ?? null,
    r2_access_key_id_enc:
      input.r2_access_key_id !== undefined
        ? encryptSecret(input.r2_access_key_id)
        : current.r2_access_key_id_enc ?? null,
    r2_secret_access_key_enc:
      input.r2_secret_access_key !== undefined
        ? encryptSecret(input.r2_secret_access_key)
        : current.r2_secret_access_key_enc ?? null,
    r2_bucket_name:
      input.r2_bucket_name !== undefined
        ? input.r2_bucket_name.trim() || null
        : current.r2_bucket_name ?? null,
    r2_public_url:
      input.r2_public_url !== undefined
        ? input.r2_public_url.trim().replace(/\/+$/, "") || null
        : current.r2_public_url ?? null,
    tiktok_token_enc:
      input.tiktok_access_token !== undefined
        ? encryptSecret(input.tiktok_access_token)
        : current.tiktok_token_enc,
    tiktok_refresh_token_enc:
      input.tiktok_refresh_token !== undefined
        ? encryptSecret(input.tiktok_refresh_token)
        : current.tiktok_refresh_token_enc ?? null,
    tiktok_expires_at:
      input.tiktok_expires_at !== undefined
        ? input.tiktok_expires_at
        : current.tiktok_expires_at ?? null,
    tiktok_open_id:
      input.tiktok_open_id !== undefined
        ? input.tiktok_open_id.trim() || null
        : current.tiktok_open_id,
    tiktok_enabled:
      input.tiktok_enabled !== undefined
        ? input.tiktok_enabled
        : current.tiktok_enabled,
  };

  const rawTk = decryptSecret(next.tiktok_token_enc);
  next.tiktok_enabled = Boolean(rawTk);
  const rawRefresh = decryptSecret(next.tiktok_refresh_token_enc);
  const hasServicePrefs = Boolean(
    next.ai_service_preferences &&
      Object.keys(next.ai_service_preferences).length > 0
  );
  if (rawRefresh || next.tiktok_expires_at || hasServicePrefs) {
    next.tiktok_token_enc = encryptSecret(
      JSON.stringify({
        __packed: true,
        tiktok_token: rawTk,
        tiktok_refresh_token: rawRefresh,
        tiktok_expires_at: next.tiktok_expires_at || null,
        allow_image_ai_fallback: Boolean(next.allow_image_ai_fallback),
        ...(hasServicePrefs
          ? { ai_service_preferences: next.ai_service_preferences }
          : {}),
      })
    );
  }

  if (isSupabaseConfigured()) {
    const nowIso = new Date().toISOString();
    const dbRow: Record<string, unknown> = { ...next, updated_at: nowIso };
    delete dbRow.tiktok_refresh_token_enc;
    delete dbRow.tiktok_expires_at;
    delete dbRow.ai_service_preferences;
    delete dbRow.meta_webhook_enabled;
    delete dbRow.meta_app_secret_enc;
    try {
      await sbRequest("integrations?on_conflict=company_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(dbRow),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("PGRST204")) {
        // Fallback compatível quando a tabela integrations no Supabase ainda não recebeu ALTER TABLE com colunas r2_*
        const packedPayload = JSON.stringify({
          __packed: true,
          tiktok_token: rawTk,
          tiktok_refresh_token: rawRefresh,
          tiktok_expires_at: next.tiktok_expires_at || null,
          allow_image_ai_fallback: Boolean(next.allow_image_ai_fallback),
          ...(hasServicePrefs
            ? { ai_service_preferences: next.ai_service_preferences }
            : {}),
          r2: {
            account_id: next.r2_account_id,
            access_key_id: decryptSecret(next.r2_access_key_id_enc),
            secret_access_key: decryptSecret(next.r2_secret_access_key_enc),
            bucket_name: next.r2_bucket_name,
            public_url: next.r2_public_url,
          },
        });
        const legacyRow = {
          company_id: next.company_id,
          preferred_text_ai: next.preferred_text_ai,
          preferred_image_ai: next.preferred_image_ai,
          gemini_key_enc: next.gemini_key_enc,
          openai_key_enc: next.openai_key_enc,
          anthropic_key_enc: next.anthropic_key_enc,
          meta_token_enc: next.meta_token_enc,
          meta_token_expires_at: next.meta_token_expires_at,
          ig_user_id: next.ig_user_id,
          fb_page_id: next.fb_page_id,
          tiktok_token_enc: encryptSecret(packedPayload),
          tiktok_open_id: next.tiktok_open_id,
          tiktok_enabled: next.tiktok_enabled,
          updated_at: nowIso,
        };
        await sbRequest("integrations?on_conflict=company_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify(legacyRow),
        });
      } else {
        throw err;
      }
    }
  } else {
    const mem = getMemDb();
    const idx = mem.integrations.findIndex((i) => i.company_id === companyId);
    if (idx >= 0) mem.integrations[idx] = next;
    else mem.integrations.push(next);
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "INTEGRATIONS_UPDATED",
    details_json: {
      preferred_text_ai: next.preferred_text_ai,
      preferred_image_ai: next.preferred_image_ai,
      tiktok_enabled: next.tiktok_enabled,
    },
  });

  return toPublicIntegrations(next);
}

export async function upsertTopic(
  companyId: string,
  input: Partial<Topic> & { title: string; prompt_instructions: string },
  userId?: string
): Promise<Topic> {
  const existingTopics = await listTopicsByCompany(companyId);
  const existing = input.id
    ? existingTopics.find((t) => t.id === input.id)
    : undefined;

  let cleanCategoryName =
    input.category_name !== undefined
      ? String(input.category_name || "").replace(/\s+/g, " ").trim()
      : String(existing?.category_name || "").replace(/\s+/g, " ").trim();
  if (!cleanCategoryName) {
    throw new Error(
      "Informe a Categoria do assunto (obrigatória para organização)."
    );
  }

  // Vincula sempre ao cadastro oficial de Categorias (evita duplicatas ou variações parecidas)
  const registeredCategories = await listTopicCategories(companyId);
  const exactCat = registeredCategories.find(
    (c) =>
      normalizeCategoryBasic(c.name) ===
      normalizeCategoryBasic(cleanCategoryName)
  );
  if (exactCat) {
    cleanCategoryName = exactCat.name;
  } else {
    const similarCat = findSimilarTopicCategory(
      cleanCategoryName,
      registeredCategories
    );
    if (similarCat) {
      throw new Error(
        `A categoria "${cleanCategoryName}" é muito parecida com "${similarCat.name}". Selecione "${similarCat.name}" no cadastro.`
      );
    }
    const createdCat = await createTopicCategory(
      companyId,
      cleanCategoryName,
      userId
    );
    cleanCategoryName = createdCat.name;
  }

  const parsedTimes = parseScheduleTimes(
    input.schedule_time ?? existing?.schedule_time,
    input.schedule_times ?? existing?.schedule_times
  );
  const serializedTime = parsedTimes.join(",");
  const preferredTextAI =
    input.preferred_text_ai !== undefined
      ? input.preferred_text_ai
      : existing?.preferred_text_ai ?? null;
  const preferredTextModel =
    input.preferred_text_model !== undefined
      ? input.preferred_text_model?.trim() || null
      : input.preferred_text_ai === null ||
          (input.preferred_text_ai !== undefined &&
            input.preferred_text_ai !== existing?.preferred_text_ai)
        ? null
        : existing?.preferred_text_model ?? null;
  const preferredImageAI =
    input.preferred_image_ai !== undefined
      ? input.preferred_image_ai
      : existing?.preferred_image_ai ?? null;
  const preferredImageModel =
    input.preferred_image_model !== undefined
      ? input.preferred_image_model?.trim() || null
      : input.preferred_image_ai === null ||
          (input.preferred_image_ai !== undefined &&
            input.preferred_image_ai !== existing?.preferred_image_ai)
        ? null
        : existing?.preferred_image_model ?? null;
  const publishTargets = normalizePublishTargets(
    input.publish_targets ?? existing?.publish_targets,
    input.publish_to_stories ?? existing?.publish_to_stories
  );
  const publishToStories =
    publishTargets.ig_stories || publishTargets.fb_stories;
  const hasFeed = publishTargets.ig_feed || publishTargets.fb_feed;
  const derivedRatio =
    !hasFeed && (publishToStories || publishTargets.tiktok_feed)
      ? "9:16"
      : "1:1";

  const topic: Topic = {
    id: existing?.id || generateId("top"),
    company_id: companyId,
    category_name: cleanCategoryName,
    title: input.title.trim(),
    niche_template: input.niche_template || existing?.niche_template || "custom",
    prompt_instructions: input.prompt_instructions.trim(),
    offer_price:
      input.offer_price !== undefined
        ? input.offer_price
        : existing?.offer_price || null,
    benefits_json:
      input.benefits_json ?? existing?.benefits_json ?? [],
    post_format: input.post_format || existing?.post_format || "SINGLE",
    slides_count: Math.min(
      8,
      Math.max(1, Number(input.slides_count ?? existing?.slides_count ?? 1))
    ),
    aspect_ratio: derivedRatio,
    approval_mode: input.approval_mode || existing?.approval_mode || "AUTO",
    ai_photo_mode: input.ai_photo_mode || existing?.ai_photo_mode || "NONE",
    ai_photo_prompt:
      input.ai_photo_prompt !== undefined
        ? input.ai_photo_prompt
        : existing?.ai_photo_prompt || null,
    photo_usage_mode:
      input.photo_usage_mode !== undefined
        ? input.photo_usage_mode
        : existing?.photo_usage_mode ?? null,
    preferred_text_ai: preferredTextAI,
    preferred_text_model: preferredTextModel,
    preferred_image_ai: preferredImageAI,
    preferred_image_model: preferredImageModel,
    publish_to_stories: publishToStories,
    publish_targets: publishTargets,
    schedule_days:
      input.schedule_days ?? existing?.schedule_days ?? [1, 3, 5],
    schedule_time: serializedTime,
    schedule_times: parsedTimes,
    repost_mode:
      (input.ai_photo_mode || existing?.ai_photo_mode || "NONE") === "RAW_ART" ||
      (input.ai_photo_mode || existing?.ai_photo_mode || "NONE") === "RAW_VIDEO"
        ? "OFF"
        : input.repost_mode === "REPOST_ONLY" ||
            input.repost_mode === "AFTER_POOL" ||
            input.repost_mode === "OFF"
          ? input.repost_mode
          : existing?.repost_mode ?? "OFF",
    repost_target_pool: Math.max(
      1,
      Math.min(
        200,
        Math.round(
          Number(input.repost_target_pool ?? existing?.repost_target_pool ?? 15) || 15
        )
      )
    ),
    repost_caption_mode:
      input.repost_caption_mode === "NEW_AI" ||
      input.repost_caption_mode === "SAME"
        ? input.repost_caption_mode
        : existing?.repost_caption_mode ?? "SAME",
    repost_min_days: Math.max(
      1,
      Math.min(
        365,
        Math.round(
          Number(input.repost_min_days ?? existing?.repost_min_days ?? 15) || 15
        )
      )
    ),
    repost_cycle_reposts: Math.max(
      1,
      Math.min(
        200,
        Math.round(
          Number(
            input.repost_cycle_reposts ?? existing?.repost_cycle_reposts ?? 3
          ) || 3
        )
      )
    ),
    repost_cycle_new: Math.max(
      0,
      Math.min(
        50,
        Math.round(
          Number.isFinite(
            Number(input.repost_cycle_new ?? existing?.repost_cycle_new ?? 0)
          )
            ? Number(input.repost_cycle_new ?? existing?.repost_cycle_new ?? 0)
            : 0
        )
      )
    ),
    raw_art_queue_mode:
      input.raw_art_queue_mode === "PAUSE_WHEN_DONE" ||
      input.raw_art_queue_mode === "LOOP"
        ? input.raw_art_queue_mode
        : existing?.raw_art_queue_mode ?? "LOOP",
    raw_art_vision_caption:
      typeof input.raw_art_vision_caption === "boolean"
        ? input.raw_art_vision_caption
        : existing?.raw_art_vision_caption ?? true,
    is_active: input.is_active ?? existing?.is_active ?? true,
    last_posted_at: existing?.last_posted_at || null,
    created_at: existing?.created_at || new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    const packedOverrideMarkers = `${
      topic.preferred_image_model ? `__imgm:${topic.preferred_image_model}` : ""
    }${
      topic.preferred_text_ai ? `__txtp:${topic.preferred_text_ai}` : ""
    }${
      topic.preferred_text_model ? `__txtm:${topic.preferred_text_model}` : ""
    }${
      topic.photo_usage_mode === "MULTI_REFERENCE"
        ? "__photousage:multi"
        : topic.photo_usage_mode === "SINGLE_QUEUE"
          ? "__photousage:queue"
          : topic.photo_usage_mode === "NO_PHOTO"
            ? "__photousage:none"
            : ""
    }${
      topic.repost_mode && topic.repost_mode !== "OFF"
        ? `__repost:${topic.repost_mode}:${topic.repost_target_pool ?? 15}:${topic.repost_caption_mode ?? "SAME"}:${topic.repost_min_days ?? 15}:${topic.repost_cycle_reposts ?? 3}:${topic.repost_cycle_new ?? 0}`
        : ""
    }${
      topic.raw_art_queue_mode === "PAUSE_WHEN_DONE" ||
      topic.raw_art_vision_caption === false
        ? `__rawq:${topic.raw_art_queue_mode ?? "LOOP"}:${topic.raw_art_vision_caption === false ? "0" : "1"}`
        : ""
    }`;
    const packedNiche = `${topic.niche_template || "custom"}__targets:${serializePublishTargets(
      publishTargets
    )}${packedOverrideMarkers}`;
    const dbTopic: Record<string, unknown> = {
      ...topic,
      niche_template: packedNiche,
    };
    delete dbTopic.photo_usage_mode;
    delete dbTopic.schedule_times;
    delete dbTopic.publish_targets;
    delete dbTopic.publish_to_stories;
    delete dbTopic.preferred_image_model;
    delete dbTopic.preferred_text_ai;
    delete dbTopic.preferred_text_model;
    delete dbTopic.repost_mode;
    delete dbTopic.repost_target_pool;
    delete dbTopic.repost_caption_mode;
    delete dbTopic.repost_min_days;
    delete dbTopic.repost_cycle_reposts;
    delete dbTopic.repost_cycle_new;
    delete dbTopic.raw_art_queue_mode;
    delete dbTopic.raw_art_vision_caption;
    try {
      await sbRequest("topics?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(dbTopic),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes("23514") ||
        msg.includes("PGRST204") ||
        msg.includes("category_name") ||
        msg.includes("ai_photo_mode") ||
        msg.includes("preferred_image_ai") ||
        msg.includes("publish_to_stories")
      ) {
        const packedCat = `__cat:${Buffer.from(cleanCategoryName, "utf8").toString("hex")}`;
        const hasOtherLegacyCols =
          msg.includes("23514") ||
          msg.includes("ai_photo_mode") ||
          msg.includes("preferred_image_ai") ||
          msg.includes("publish_to_stories") ||
          (msg.includes("PGRST204") && !msg.includes("category_name"));
        const legacyNiche = `${topic.niche_template || "custom"}__targets:${serializePublishTargets(
          publishTargets
        )}${packedOverrideMarkers}${
          hasOtherLegacyCols
            ? `__mode:${topic.ai_photo_mode}${
                topic.preferred_image_ai ? `__img:${topic.preferred_image_ai}` : ""
              }`
            : ""
        }${packedCat}`;
        const legacyTopic: Record<string, unknown> = {
          ...dbTopic,
          niche_template: legacyNiche,
          ...(hasOtherLegacyCols
            ? { ai_photo_mode: "ORIGINAL_FRAME" as const }
            : {}),
        };
        delete legacyTopic.category_name;
        if (hasOtherLegacyCols) {
          delete legacyTopic.preferred_image_ai;
          delete legacyTopic.publish_to_stories;
        }
        await sbRequest("topics?on_conflict=id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify(legacyTopic),
        });
      } else {
        throw err;
      }
    }
  } else {
    const mem = getMemDb();
    const idx = mem.topics.findIndex((t) => t.id === topic.id);
    if (idx >= 0) mem.topics[idx] = topic;
    else mem.topics.push(topic);
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: existing ? "TOPIC_UPDATED" : "TOPIC_CREATED",
    details_json: {
      topic_id: topic.id,
      title: topic.title,
      schedule_days: topic.schedule_days,
      schedule_time: topic.schedule_time,
    },
  });

  return topic;
}

export async function deleteTopic(
  companyId: string,
  topicId: string,
  userId?: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    await sbRequest(
      `topics?id=eq.${encodeURIComponent(topicId)}&company_id=eq.${encodeURIComponent(companyId)}`,
      { method: "DELETE" }
    );
  } else {
    const mem = getMemDb();
    mem.topics = mem.topics.filter(
      (t) => !(t.id === topicId && t.company_id === companyId)
    );
    mem.photos = mem.photos.filter((p) => p.topic_id !== topicId);
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "TOPIC_DELETED",
    details_json: { topic_id: topicId },
  });
}

export async function addTopicPhoto(params: {
  company_id: string;
  topic_id: string;
  original_url: string;
  enhanced_url?: string | null;
  ai_prompt_used?: string | null;
  role?: TopicPhotoRole;
  label?: string | null;
  include_in_ai?: boolean;
  media_type?: "IMAGE" | "VIDEO";
  duration_sec?: number | null;
  width?: number | null;
  height?: number | null;
  size_bytes?: number | null;
  user_id?: string;
}): Promise<TopicPhoto> {
  const role = normalizeTopicPhotoRole(params.role);
  const label = params.label?.trim() || null;
  const include_in_ai = params.include_in_ai !== false;
  const media_type: "IMAGE" | "VIDEO" =
    params.media_type === "VIDEO" ? "VIDEO" : "IMAGE";
  const packedPrompt = packTopicPhotoPromptField({
    prompt: params.ai_prompt_used || null,
    role,
    label,
    include_in_ai,
    media_type,
    duration_sec: params.duration_sec,
    width: params.width,
    height: params.height,
    size_bytes: params.size_bytes,
  });

  const dbPhoto: TopicPhoto = {
    id: generateId("pho"),
    topic_id: params.topic_id,
    company_id: params.company_id,
    original_url: params.original_url,
    enhanced_url: params.enhanced_url?.trim() || null,
    ai_prompt_used: packedPrompt,
    times_used: 0,
    last_used_at: null,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    await sbRequest("topic_photos", {
      method: "POST",
      body: JSON.stringify(dbPhoto),
    });
  } else {
    getMemDb().photos.unshift(dbPhoto);
  }

  await appendAuditLog({
    company_id: params.company_id,
    user_id: params.user_id,
    action: "TOPIC_PHOTO_UPLOADED",
    details_json: {
      topic_id: params.topic_id,
      photo_id: dbPhoto.id,
      role,
      label,
    },
  });

  return unpackTopicPhotoRow(dbPhoto);
}

export async function updateTopicPhotoMetadata(params: {
  companyId: string;
  photoId: string;
  role?: TopicPhotoRole;
  label?: string | null;
  include_in_ai?: boolean;
  ai_prompt_used?: string | null;
}): Promise<TopicPhoto | null> {
  const all = await listPhotosByCompany(params.companyId);
  const existing = all.find((p) => p.id === params.photoId);
  if (!existing) return null;

  const nextRole =
    params.role !== undefined
      ? normalizeTopicPhotoRole(params.role)
      : normalizeTopicPhotoRole(existing.role);
  const nextLabel =
    params.label !== undefined ? params.label?.trim() || null : existing.label ?? null;
  const nextIncludeInAi =
    params.include_in_ai !== undefined
      ? params.include_in_ai
      : existing.include_in_ai !== false;
  const nextPrompt =
    params.ai_prompt_used !== undefined
      ? params.ai_prompt_used?.trim() || null
      : existing.ai_prompt_used ?? null;

  const packedPrompt = packTopicPhotoPromptField({
    prompt: nextPrompt,
    role: nextRole,
    label: nextLabel,
    include_in_ai: nextIncludeInAi,
    media_type: existing.media_type,
    duration_sec: existing.duration_sec,
    width: existing.width,
    height: existing.height,
    size_bytes: existing.size_bytes,
  });

  if (isSupabaseConfigured()) {
    await sbRequest(
      `topic_photos?id=eq.${encodeURIComponent(params.photoId)}&company_id=eq.${encodeURIComponent(params.companyId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ ai_prompt_used: packedPrompt }),
      }
    );
  } else {
    const found = getMemDb().photos.find(
      (p) => p.id === params.photoId && p.company_id === params.companyId
    );
    if (found) found.ai_prompt_used = packedPrompt;
  }

  return unpackTopicPhotoRow({
    ...existing,
    ai_prompt_used: packedPrompt,
  });
}

export async function updateTopicPhotoCoverUrl(params: {
  companyId: string;
  photoId: string;
  coverUrl: string | null;
}): Promise<TopicPhoto | null> {
  const all = await listPhotosByCompany(params.companyId);
  const existing = all.find((p) => p.id === params.photoId);
  if (!existing) return null;

  const cleanCoverUrl = params.coverUrl?.trim() || null;
  if (isSupabaseConfigured()) {
    await sbRequest(
      `topic_photos?id=eq.${encodeURIComponent(params.photoId)}&company_id=eq.${encodeURIComponent(params.companyId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ enhanced_url: cleanCoverUrl }),
      }
    );
  } else {
    const found = getMemDb().photos.find(
      (p) => p.id === params.photoId && p.company_id === params.companyId
    );
    if (found) found.enhanced_url = cleanCoverUrl;
  }

  return unpackTopicPhotoRow({
    ...existing,
    enhanced_url: cleanCoverUrl,
  });
}

export async function deleteTopicPhoto(
  companyId: string,
  photoId: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    await sbRequest(
      `topic_photos?id=eq.${encodeURIComponent(photoId)}&company_id=eq.${encodeURIComponent(companyId)}`,
      { method: "DELETE" }
    );
  } else {
    const mem = getMemDb();
    mem.photos = mem.photos.filter(
      (p) => !(p.id === photoId && p.company_id === companyId)
    );
  }
}

export async function pickNextTopicPhoto(
  companyId: string,
  topicId: string,
  options?: { onlyUnused?: boolean; mediaType?: "IMAGE" | "VIDEO" }
): Promise<TopicPhoto | null> {
  const all = await listPhotosByCompany(companyId);
  const candidates = all.filter(
    (p) =>
      p.topic_id === topicId &&
      p.include_in_ai !== false &&
      (!options?.onlyUnused || (p.times_used || 0) === 0) &&
      (!options?.mediaType || (p.media_type || "IMAGE") === options.mediaType)
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.times_used !== b.times_used) return a.times_used - b.times_used;
    const aTime = a.last_used_at ? new Date(a.last_used_at).getTime() : 0;
    const bTime = b.last_used_at ? new Date(b.last_used_at).getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return (
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  });

  return candidates[0];
}

export async function pickNextTopicPhotosBatch(
  companyId: string,
  topicId: string,
  count: number,
  options?: { onlyUnused?: boolean; mediaType?: "IMAGE" | "VIDEO" }
): Promise<TopicPhoto[]> {
  const all = await listPhotosByCompany(companyId);
  const rawCandidates = all.filter(
    (p) =>
      p.topic_id === topicId &&
      p.include_in_ai !== false &&
      (!options?.onlyUnused || (p.times_used || 0) === 0) &&
      (!options?.mediaType || (p.media_type || "IMAGE") === options.mediaType)
  );
  if (rawCandidates.length === 0 || count <= 0) return [];

  const seenUrls = new Set<string>();
  const candidates = rawCandidates.filter((p) => {
    const key = (p.enhanced_url || p.original_url || "").trim();
    if (!key || seenUrls.has(key)) return false;
    seenUrls.add(key);
    return true;
  });

  candidates.sort((a, b) => {
    if (a.times_used !== b.times_used) return a.times_used - b.times_used;
    const aTime = a.last_used_at ? new Date(a.last_used_at).getTime() : 0;
    const bTime = b.last_used_at ? new Date(b.last_used_at).getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return (
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  });

  return candidates.slice(0, count);
}

function sortAndShuffleByUsage(items: TopicPhoto[]): TopicPhoto[] {
  const tiers = new Map<number, TopicPhoto[]>();
  for (const photo of items) {
    const bucket = tiers.get(photo.times_used) || [];
    bucket.push(photo);
    tiers.set(photo.times_used, bucket);
  }
  const orderedTiers = Array.from(tiers.entries()).sort((a, b) => a[0] - b[0]);
  const out: TopicPhoto[] = [];
  for (const [, bucket] of orderedTiers) {
    for (let i = bucket.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = bucket[i];
      bucket[i] = bucket[j];
      bucket[j] = tmp;
    }
    out.push(...bucket);
  }
  return out;
}

export async function pickTopicReferencePhotos(
  companyId: string,
  topicId: string,
  limit = 6
): Promise<TopicPhoto[]> {
  const all = await listPhotosByCompany(companyId);
  const active = all.filter(
    (p) => p.topic_id === topicId && p.include_in_ai !== false
  );
  if (active.length === 0) return [];

  const targetCount = Math.max(1, limit);
  const groupsMap = new Map<string, TopicPhoto[]>();
  for (const photo of active) {
    const cleanLabel = photo.label?.trim().toLowerCase();
    const key = cleanLabel
      ? `label:${cleanLabel}`
      : `role:${photo.role || "REFERENCE"}`;
    const list = groupsMap.get(key) || [];
    list.push(photo);
    groupsMap.set(key, list);
  }

  // Ordena cada grupo por menor uso e faz rodízio entre papéis/etiquetas distintos
  const queues = Array.from(groupsMap.values())
    .map((group) => sortAndShuffleByUsage(group))
    .sort((a, b) => (a[0]?.times_used ?? 0) - (b[0]?.times_used ?? 0));

  const selected: TopicPhoto[] = [];
  let round = 0;
  while (selected.length < targetCount) {
    let addedInRound = false;
    for (const queue of queues) {
      if (round < queue.length) {
        selected.push(queue[round]);
        addedInRound = true;
        if (selected.length >= targetCount) break;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return selected;
}

export async function markTopicPhotoUsed(
  photo: TopicPhoto,
  enhancedUrl: string | null,
  aiPromptUsed?: string | null
): Promise<void> {
  const nowIso = new Date().toISOString();
  const packedPrompt = packTopicPhotoPromptField({
    prompt: aiPromptUsed !== undefined ? aiPromptUsed : photo.ai_prompt_used,
    role: photo.role,
    label: photo.label,
    include_in_ai: photo.include_in_ai,
  });
  const patch = {
    times_used: photo.times_used + 1,
    last_used_at: nowIso,
    enhanced_url: enhancedUrl || photo.enhanced_url || null,
    ai_prompt_used: packedPrompt,
  };

  if (isSupabaseConfigured()) {
    await sbRequest(`topic_photos?id=eq.${encodeURIComponent(photo.id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  } else {
    const found = getMemDb().photos.find((p) => p.id === photo.id);
    if (found) Object.assign(found, patch);
  }
}

export async function resetTopicPhotosUsage(
  companyId: string,
  topicId: string
): Promise<number> {
  const all = await listPhotosByCompany(companyId);
  const targets = all.filter((p) => p.topic_id === topicId);
  if (targets.length === 0) return 0;

  if (isSupabaseConfigured()) {
    await sbRequest(
      `topic_photos?company_id=eq.${encodeURIComponent(
        companyId
      )}&topic_id=eq.${encodeURIComponent(topicId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ times_used: 0, last_used_at: null }),
      }
    );
  } else {
    for (const p of getMemDb().photos) {
      if (p.company_id === companyId && p.topic_id === topicId) {
        p.times_used = 0;
        p.last_used_at = null;
      }
    }
  }
  return targets.length;
}

export async function getLastTopicHeadlines(
  companyId: string,
  topicId?: string | null,
  limit = 10
): Promise<string[]> {
  const cleanTopicId = topicId?.trim();
  if (!cleanTopicId) return [];
  const posts = await listPostsHistory(companyId, 60);
  return posts
    .filter((p) => p.topic_id === cleanTopicId && p.headline)
    .slice(0, limit)
    .map((p) => p.headline);
}

export async function recordGeneratedPost(
  item: Omit<PostHistoryItem, "id" | "created_at">
): Promise<PostHistoryItem> {
  const enrichedContent = {
    ...item.content_json,
    ...(item.story_image_urls_json && item.story_image_urls_json.length > 0
      ? { story_image_urls: item.story_image_urls_json }
      : {}),
    ...(item.publish_targets ? { publish_targets: item.publish_targets } : {}),
  };

  const entry: PostHistoryItem = {
    ...item,
    content_json: enrichedContent,
    id: generateId("pst"),
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    const dbRow = {
      id: entry.id,
      company_id: entry.company_id,
      topic_id: entry.topic_id ?? null,
      ai_provider_used: entry.ai_provider_used ?? null,
      format: entry.format,
      aspect_ratio: entry.aspect_ratio,
      slides_count: entry.slides_count,
      headline: entry.headline,
      content_json: enrichedContent,
      image_urls_json: entry.image_urls_json,
      ig_post_id: entry.ig_post_id ?? null,
      fb_post_id: entry.fb_post_id ?? null,
      tiktok_post_id: entry.tiktok_post_id ?? null,
      status: entry.status,
      logs_json: entry.logs_json,
      created_at: entry.created_at,
    };

    await sbRequest("posts_history", {
      method: "POST",
      body: JSON.stringify(dbRow),
    });
  } else {
    getMemDb().posts.unshift(entry);
  }

  if (entry.status === "PUBLISHED") {
    await incrementCompanyPostUsage(entry.company_id, entry.topic_id);
  }

  return unpackPostHistoryRow(entry);
}

export async function updatePostRecord(
  postId: string,
  patch: Partial<PostHistoryItem>
): Promise<PostHistoryItem | null> {
  if (isSupabaseConfigured()) {
    const {
      topic_title: _ignoredTitle,
      story_image_urls_json: storyUrls,
      publish_targets: publishTargets,
      organic_metrics: organicMetrics,
      ...restPatch
    } = patch;
    void _ignoredTitle;

    const dbPatch: Record<string, unknown> = { ...restPatch };
    if (patch.content_json) {
      dbPatch.content_json = {
        ...patch.content_json,
        ...(storyUrls && storyUrls.length > 0
          ? { story_image_urls: storyUrls }
          : {}),
        ...(publishTargets ? { publish_targets: publishTargets } : {}),
        ...(organicMetrics !== undefined
          ? { organic_metrics: organicMetrics }
          : {}),
      };
    }

    const updated = await sbRequest<PostHistoryItem[]>(
      `posts_history?id=eq.${encodeURIComponent(postId)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(dbPatch),
      }
    );
    return updated[0] ? unpackPostHistoryRow(updated[0]) : null;
  }

  const found = getMemDb().posts.find((p) => p.id === postId);
  if (!found) return null;
  Object.assign(found, patch);
  if (
    patch.content_json ||
    patch.story_image_urls_json ||
    patch.publish_targets ||
    patch.organic_metrics !== undefined
  ) {
    found.content_json = {
      ...found.content_json,
      ...(found.story_image_urls_json && found.story_image_urls_json.length > 0
        ? { story_image_urls: found.story_image_urls_json }
        : {}),
      ...(found.publish_targets
        ? { publish_targets: found.publish_targets }
        : {}),
      ...(patch.organic_metrics !== undefined
        ? { organic_metrics: patch.organic_metrics }
        : {}),
    };
  }
  return unpackPostHistoryRow(found);
}

export async function getPostRecordById(
  companyId: string,
  postId: string
): Promise<PostHistoryItem | null> {
  if (isSupabaseConfigured()) {
    const rows = await sbRequest<PostHistoryItem[]>(
      `posts_history?id=eq.${encodeURIComponent(postId)}&company_id=eq.${encodeURIComponent(companyId)}&limit=1`
    );
    return rows[0] ? unpackPostHistoryRow(rows[0]) : null;
  }
  const found = getMemDb().posts.find(
    (p) => p.id === postId && p.company_id === companyId
  );
  return found ? unpackPostHistoryRow(found) : null;
}

export async function deletePostRecord(
  companyId: string,
  postId: string,
  userId?: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    await sbRequest(
      `posts_history?id=eq.${encodeURIComponent(postId)}&company_id=eq.${encodeURIComponent(companyId)}`,
      { method: "DELETE" }
    );
  } else {
    const mem = getMemDb();
    mem.posts = mem.posts.filter(
      (p) => !(p.id === postId && p.company_id === companyId)
    );
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "POST_DELETED",
    details_json: { post_id: postId },
  });
}

export async function incrementCompanyPostUsage(
  companyId: string,
  topicId?: string | null
): Promise<void> {
  const nowIso = new Date().toISOString();
  const company = await getCompanyById(companyId);
  if (company) {
    const newCount = (company.posts_used_month || 0) + 1;
    if (isSupabaseConfigured()) {
      await sbRequest(`companies?id=eq.${encodeURIComponent(companyId)}`, {
        method: "PATCH",
        body: JSON.stringify({ posts_used_month: newCount }),
      });
    } else {
      company.posts_used_month = newCount;
    }
  }

  if (topicId) {
    if (isSupabaseConfigured()) {
      await sbRequest(`topics?id=eq.${encodeURIComponent(topicId)}`, {
        method: "PATCH",
        body: JSON.stringify({ last_posted_at: nowIso }),
      });
    } else {
      const topic = getMemDb().topics.find((t) => t.id === topicId);
      if (topic) topic.last_posted_at = nowIso;
    }
  }
}

export async function checkCompanyQuotaAndStatus(companyId: string): Promise<{
  allowed: boolean;
  reason?: string;
  company: Company;
  plan: Plan;
}> {
  const company = await getCompanyById(companyId);
  const plans = await listPlans();
  if (!company) {
    throw new Error(`Empresa não encontrada: ${companyId}`);
  }
  const plan = plans.find((p) => p.id === company.plan_id) || plans[0];

  if (company.status !== "ACTIVE") {
    const statusLabel =
      company.status === "PAST_DUE"
        ? "em atraso"
        : company.status === "TRIAL"
          ? "aguardando ativação (sem período de teste)"
          : "aguardando ativação/bloqueada";
    return {
      allowed: false,
      reason: `Assinatura da empresa "${company.name}" está ${statusLabel}. Ative um plano no Super Admin.`,
      company,
      plan,
    };
  }

  if (new Date(company.expires_at).getTime() < Date.now()) {
    return {
      allowed: false,
      reason: `Assinatura da empresa "${company.name}" expirou em ${new Date(
        company.expires_at
      ).toLocaleDateString("pt-BR")}.`,
      company,
      plan,
    };
  }

  if ((company.posts_used_month || 0) >= plan.max_posts_month) {
    return {
      allowed: false,
      reason: `Limite mensal do plano ${plan.name} atingido (${company.posts_used_month}/${plan.max_posts_month} posts).`,
      company,
      plan,
    };
  }

  return { allowed: true, company, plan };
}

export async function createOrUpdateCompanyByAdmin(input: {
  id?: string;
  name: string;
  plan_id: string;
  status: CompanyStatus;
  expires_at: string;
  owner_name?: string;
  owner_whatsapp?: string;
  admin_email?: string;
  admin_password?: string;
  reset_usage?: boolean;
  extra_storage_mb?: number;
}) {
  const existing = input.id ? await getCompanyById(input.id) : null;
  const nowIso = new Date().toISOString();
  const slug = input.name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const nextExtraStorageMb =
    input.extra_storage_mb !== undefined
      ? Math.max(0, Math.round(Number(input.extra_storage_mb) || 0))
      : Math.max(0, Math.round(Number(existing?.extra_storage_mb ?? 0)));

  const company: Company = {
    id: existing?.id || generateId("comp"),
    name: input.name.trim(),
    slug: existing?.slug || `${slug}-${Date.now().toString().slice(-4)}`,
    plan_id: input.plan_id,
    status: input.status,
    expires_at: input.expires_at,
    posts_used_month: input.reset_usage ? 0 : existing?.posts_used_month ?? 0,
    extra_storage_mb: nextExtraStorageMb,
    owner_name: input.owner_name ?? existing?.owner_name ?? "",
    owner_whatsapp: input.owner_whatsapp ?? existing?.owner_whatsapp ?? "",
    created_at: existing?.created_at || nowIso,
  };

  if (isSupabaseConfigured()) {
    try {
      await sbRequest("companies?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(company),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/extra_storage_mb/i.test(msg)) {
        if (nextExtraStorageMb > 0) {
          throw new Error(
            "Falta criar a coluna extra_storage_mb no Supabase. Rode no SQL Editor o arquivo supabase/migration_storage_quota.sql."
          );
        }
        const fallbackCompany = { ...company };
        delete fallbackCompany.extra_storage_mb;
        await sbRequest("companies?on_conflict=id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify(fallbackCompany),
        });
      } else {
        throw err;
      }
    }
  } else {
    const mem = getMemDb();
    const idx = mem.companies.findIndex((c) => c.id === company.id);
    if (idx >= 0) mem.companies[idx] = company;
    else mem.companies.push(company);
  }

  if (!existing) {
    const preset = LUMINOUS_THEME_PRESETS[0];
    await saveBrandSettings(company.id, {
      theme_preset: preset.id,
      footer_name: company.name,
      subtitle_default: "Atendimento e Qualidade Garantida",
      cta_default: 'COMENTE "EU QUERO"',
      primary_color: preset.primary_color,
      secondary_color: preset.secondary_color,
      accent_color: preset.accent_color,
      bg_color: preset.bg_color,
      text_color: preset.text_color,
    });
    await saveCompanyIntegrations(company.id, {
      preferred_text_ai: "GEMINI",
      preferred_image_ai: "OPENAI_MINI",
    });
  }

  if (input.admin_email?.trim() && input.admin_password?.trim()) {
    const cleanEmail = input.admin_email.trim().toLowerCase();
    const existingUsers = await listUsersInternal();
    const existingByEmail = existingUsers.find(
      (u) => u.email.trim().toLowerCase() === cleanEmail
    );
    if (existingByEmail?.role === "SUPER_ADMIN") {
      throw new Error(
        "Esse e-mail pertence ao Super Admin do SaaS e não pode ser vinculado como login de empresa cliente."
      );
    }
    const user: UserAccount = {
      id: existingByEmail?.id || generateId("usr"),
      company_id: company.id,
      name: input.owner_name?.trim() || company.name,
      email: cleanEmail,
      password_hash: hashPassword(input.admin_password.trim()),
      role: "COMPANY_ADMIN",
      last_login_at: existingByEmail?.last_login_at ?? null,
      created_at: existingByEmail?.created_at || nowIso,
    };
    if (isSupabaseConfigured()) {
      await ensureSupabaseAuthUser({
        email: user.email,
        password: input.admin_password.trim(),
        name: user.name,
        role: user.role,
        company_id: user.company_id,
      });
      await sbRequest("users?on_conflict=email", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(user),
      });
    } else {
      const memUsers = getMemDb().users;
      const idx = memUsers.findIndex((u) => u.email.toLowerCase() === cleanEmail);
      if (idx >= 0) memUsers[idx] = user;
      else memUsers.push(user);
    }
  }

  await appendAuditLog({
    company_id: company.id,
    action: existing ? "ADMIN_COMPANY_UPDATED" : "ADMIN_COMPANY_CREATED",
    details_json: {
      name: company.name,
      plan_id: company.plan_id,
      status: company.status,
      expires_at: company.expires_at,
    },
  });

  return company;
}

export async function updatePlanByAdmin(plan: Plan): Promise<Plan> {
  const normalized = normalizePlanRow(plan);
  if (isSupabaseConfigured()) {
    try {
      await sbRequest("plans?on_conflict=id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(normalized),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/allow_campaigns/i.test(msg)) {
        throw new Error(
          "Falta criar a coluna allow_campaigns no Supabase. Rode no SQL Editor: alter table public.plans add column if not exists allow_campaigns boolean not null default true;"
        );
      }
      if (/allow_comment_dm/i.test(msg)) {
        throw new Error(
          "Falta criar a coluna allow_comment_dm no Supabase. Rode no SQL Editor o arquivo supabase/migration_comment_automations.sql."
        );
      }
      if (/max_topics/i.test(msg)) {
        throw new Error(
          "Falta criar a coluna max_topics no Supabase. Rode no SQL Editor: alter table public.plans add column if not exists max_topics integer not null default 15;"
        );
      }
      if (/max_storage_mb|extra_storage_price_per_gb_brl/i.test(msg)) {
        throw new Error(
          "Faltam as colunas de armazenamento no Supabase. Rode no SQL Editor o arquivo supabase/migration_storage_quota.sql."
        );
      }
      throw err;
    }
  } else {
    const mem = getMemDb();
    const idx = mem.plans.findIndex((p) => p.id === normalized.id);
    if (idx >= 0) mem.plans[idx] = normalized;
    else mem.plans.push(normalized);
  }

  await appendAuditLog({
    action: "ADMIN_PLAN_UPDATED",
    details_json: {
      plan_id: normalized.id,
      name: normalized.name,
      price_brl: normalized.price_brl,
      max_posts_month: normalized.max_posts_month,
      max_topics: normalized.max_topics,
      max_storage_mb: normalized.max_storage_mb,
      extra_storage_price_per_gb_brl: normalized.extra_storage_price_per_gb_brl,
      allow_carousel: normalized.allow_carousel,
      allow_ai_photo: normalized.allow_ai_photo,
      allow_multi_ai: normalized.allow_multi_ai,
      allow_campaigns: normalized.allow_campaigns,
      allow_comment_dm: normalized.allow_comment_dm,
    },
  });

  return normalized;
}

function classifyStorageKey(key: string): StorageObjectCategory {
  const lower = key.toLowerCase();
  if (lower.includes("/brand/")) return "BRAND_LOGOS";
  if (lower.includes("/stories-916/")) return "STORIES";
  if (lower.includes("/topic-videos/")) {
    if (
      lower.endsWith(".mp4") ||
      lower.endsWith(".mov") ||
      lower.endsWith(".m4v") ||
      lower.endsWith(".webm")
    ) {
      return "REELS_VIDEOS";
    }
    return "TOPIC_PHOTOS";
  }
  if (lower.includes("/reels/") || lower.endsWith(".mp4") || lower.endsWith(".mov")) {
    return "REELS_VIDEOS";
  }
  if (lower.includes("/originals/") || lower.includes("/photos/")) {
    return "TOPIC_PHOTOS";
  }
  if (
    lower.includes("/posts/") ||
    lower.includes("/ai-creatives/") ||
    lower.includes("/enhanced/")
  ) {
    return "POSTS_CREATIVES";
  }
  return "OTHER";
}

function emptyStorageByCategory(): Record<
  StorageObjectCategory,
  { count: number; bytes: number }
> {
  return {
    TOPIC_PHOTOS: { count: 0, bytes: 0 },
    POSTS_CREATIVES: { count: 0, bytes: 0 },
    STORIES: { count: 0, bytes: 0 },
    REELS_VIDEOS: { count: 0, bytes: 0 },
    BRAND_LOGOS: { count: 0, bytes: 0 },
    OTHER: { count: 0, bytes: 0 },
  };
}

export async function getCompanyStorageSnapshot(
  companyId: string,
  includeFiles = false
): Promise<{
  summary: CompanyStorageSummary;
  files: StorageObjectItem[];
}> {
  const [company, plans, secrets] = await Promise.all([
    getCompanyById(companyId),
    listPlans(),
    getCompanySecrets(companyId),
  ]);
  if (!company) {
    throw new Error("Empresa não encontrada.");
  }
  const plan = plans.find((p) => p.id === company.plan_id) || plans[0];
  const planStorageMb = Math.max(
    1,
    Math.round(Number(plan?.max_storage_mb ?? 500) || 500)
  );
  const extraStorageMb = Math.max(
    0,
    Math.round(Number(company.extra_storage_mb ?? 0) || 0)
  );
  const extraPricePerGbBrl = Math.max(
    0,
    Number(
      Number(plan?.extra_storage_price_per_gb_brl ?? 9.9).toFixed(2)
    ) || 0
  );
  const totalLimitMb = planStorageMb + extraStorageMb;
  const limitBytes = totalLimitMb * 1_000_000;

  let mode: "platform" | "custom" = "platform";
  try {
    mode = resolveEffectiveR2Config(secrets.r2_config).mode;
  } catch {
    const emptySummary: CompanyStorageSummary = {
      mode: "platform",
      usedBytes: 0,
      limitBytes,
      planStorageMb,
      extraStorageMb,
      totalLimitMb,
      extraPricePerGbBrl,
      percentUsed: 0,
      overLimit: false,
      warning95: false,
      fileCount: 0,
      byCategory: emptyStorageByCategory(),
    };
    return { summary: emptySummary, files: [] };
  }

  const listed = await listCompanyR2Objects({
    companyId,
    r2Config: secrets.r2_config,
  });

  const byCategory = emptyStorageByCategory();
  let usedBytes = 0;
  for (const item of listed.items) {
    const cat = classifyStorageKey(item.key);
    byCategory[cat].count += 1;
    byCategory[cat].bytes += item.sizeBytes;
    usedBytes += item.sizeBytes;
  }

  const percentUsed =
    limitBytes > 0
      ? Math.min(999, Number(((usedBytes / limitBytes) * 100).toFixed(1)))
      : 0;
  const summary: CompanyStorageSummary = {
    mode: listed.mode || mode,
    usedBytes,
    limitBytes,
    planStorageMb,
    extraStorageMb,
    totalLimitMb,
    extraPricePerGbBrl,
    percentUsed,
    overLimit: listed.mode === "platform" && usedBytes >= limitBytes,
    warning95: listed.mode === "platform" && percentUsed >= 95,
    fileCount: listed.items.length,
    byCategory,
  };

  if (!includeFiles) {
    return { summary, files: [] };
  }

  const [photos, posts, brand, topics] = await Promise.all([
    listPhotosByCompany(companyId).catch(() => []),
    listPostsHistory(companyId, 500).catch(() => []),
    getBrandSettings(companyId).catch(() => null),
    listTopicsByCompany(companyId).catch(() => []),
  ]);

  const normalizeCreationMode = (
    raw?: string | null
  ): StorageCreationMode | null => {
    if (!raw) return null;
    if (raw === "RAW_VIDEO") return "RAW_VIDEO";
    if (raw === "RAW_ART") return "RAW_ART";
    if (raw === "NONE") return "NONE";
    if (
      raw === "AI_FULL_CREATIVE" ||
      raw === "FULL_AI" ||
      raw === "ENHANCE" ||
      raw === "AMBIENT"
    ) {
      return "AI_FULL_CREATIVE";
    }
    return null;
  };

  const topicModeById = new Map<string, StorageCreationMode>();
  for (const t of topics) {
    const mode = normalizeCreationMode(t.ai_photo_mode);
    if (mode) topicModeById.set(t.id, mode);
  }

  const logoUrls = new Set(
    [brand?.logo_url, brand?.logo_dark_url]
      .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
      .map((u) => u.trim())
  );
  const activePhotoUrls = new Set<string>();
  const urlCreationModeMap = new Map<string, StorageCreationMode>();
  for (const ph of photos) {
    const topicMode = ph.topic_id ? topicModeById.get(ph.topic_id) : undefined;
    if (ph.original_url) {
      const clean = ph.original_url.trim();
      activePhotoUrls.add(clean);
      if (topicMode) urlCreationModeMap.set(clean, topicMode);
    }
    if (ph.enhanced_url) {
      const clean = ph.enhanced_url.trim();
      activePhotoUrls.add(clean);
      if (topicMode) urlCreationModeMap.set(clean, topicMode);
    }
  }

  const detectPostCreationMode = (
    p: (typeof posts)[number]
  ): StorageCreationMode | null => {
    const logsText = Array.isArray(p.logs_json) ? p.logs_json.join("\n") : "";
    if (
      p.content_json?.is_raw_video ||
      /Modo 4\s*\(|V[ií]deo Pronto/i.test(logsText)
    ) {
      return "RAW_VIDEO";
    }
    if (
      /Modo 3\s*\(|Modo 100% IA|100% IA — Prompt Livre|Criativo 100% IA/i.test(
        logsText
      )
    ) {
      return "AI_FULL_CREATIVE";
    }
    if (/Modo 2\s*\(|Arte Pronta/i.test(logsText)) {
      return "RAW_ART";
    }
    if (/Modo 1\s*\(|Cards originais/i.test(logsText)) {
      return "NONE";
    }
    const firstImg = Array.isArray(p.image_urls_json)
      ? p.image_urls_json[0] || ""
      : "";
    if (/\/topic-videos\//i.test(firstImg) || /\/topic-videos\//i.test(p.content_json?.video_url || "")) {
      return "RAW_VIDEO";
    }
    if (/\/ai-creatives\//i.test(firstImg) || /\/enhanced\//i.test(firstImg)) {
      return "AI_FULL_CREATIVE";
    }
    if (/\/posts\//i.test(firstImg)) return "NONE";
    if (p.topic_id && topicModeById.has(p.topic_id)) {
      return topicModeById.get(p.topic_id) || null;
    }
    return null;
  };

  const repostTopicIds = new Set(
    topics
      .filter((t) => t.is_active && t.repost_mode && t.repost_mode !== "OFF")
      .map((t) => t.id)
  );
  const repostPoolUrls = new Set<string>();
  const draftMediaUrls = new Set<string>();
  const publishedMediaDateMap = new Map<string, string>();
  for (const p of posts) {
    const postMode = detectPostCreationMode(p);
    const mediaUrls = [
      ...(Array.isArray(p.image_urls_json) ? p.image_urls_json : []),
      ...(Array.isArray(p.story_image_urls_json) ? p.story_image_urls_json : []),
      ...(typeof p.content_json?.video_url === "string" &&
      p.content_json.video_url.trim()
        ? [p.content_json.video_url]
        : []),
    ].filter((u): u is string => typeof u === "string" && u.trim().length > 0);
    if (
      p.status === "PUBLISHED" &&
      !p.content_json?.exclude_from_repost &&
      p.topic_id &&
      repostTopicIds.has(p.topic_id)
    ) {
      for (const u of mediaUrls) {
        repostPoolUrls.add(u.trim());
      }
    }
    if (postMode) {
      for (const u of mediaUrls) {
        const clean = u.trim();
        if (!urlCreationModeMap.has(clean)) {
          urlCreationModeMap.set(clean, postMode);
        }
      }
    }
    if (p.status === "PUBLISHED") {
      for (const u of mediaUrls) {
        const clean = u.trim();
        const prev = publishedMediaDateMap.get(clean);
        if (!prev || (p.created_at && p.created_at > prev)) {
          publishedMediaDateMap.set(clean, p.created_at || "");
        }
      }
    } else if (p.status !== "ERROR") {
      for (const u of mediaUrls) {
        draftMediaUrls.add(u.trim());
      }
    }
  }

  const files: StorageObjectItem[] = listed.items
    .map((item) => {
      const category = classifyStorageKey(item.key);
      const cleanUrl = item.url.trim();
      let inUse = false;
      let inUseReason: string | null = null;
      if (category === "BRAND_LOGOS" || logoUrls.has(cleanUrl)) {
        inUse = true;
        inUseReason = "Logomarca";
      } else if (activePhotoUrls.has(cleanUrl)) {
        inUse = true;
        inUseReason = /\.(mp4|mov|m4v|webm)(\?|$)/i.test(cleanUrl)
          ? "Vídeo em Assunto"
          : "Foto em Assunto";
      } else if (draftMediaUrls.has(cleanUrl)) {
        inUse = true;
        inUseReason = "Rascunho pendente";
      }
      const postCreatedAt = publishedMediaDateMap.get(cleanUrl) || null;
      const isPublishedPostMedia = Boolean(postCreatedAt) && !inUse;
      const lowerKey = item.key.toLowerCase();
      const creationMode: StorageCreationMode | null =
        lowerKey.includes("/ai-creatives/") || lowerKey.includes("/enhanced/")
          ? "AI_FULL_CREATIVE"
          : lowerKey.includes("/posts/")
            ? "NONE"
            : urlCreationModeMap.get(cleanUrl) ?? null;

      return {
        key: item.key,
        url: item.url,
        sizeBytes: item.sizeBytes,
        lastModified: item.lastModified,
        category,
        inUse,
        inUseReason,
        isPublishedPostMedia,
        postCreatedAt,
        creationMode,
        inRepostPool: repostPoolUrls.has(cleanUrl),
      };
    })
    .sort((a, b) => {
      const ta = a.lastModified ? new Date(a.lastModified).getTime() : 0;
      const tb = b.lastModified ? new Date(b.lastModified).getTime() : 0;
      return tb - ta;
    });

  return { summary, files };
}

export async function assertCompanyStorageQuota(
  companyId: string,
  incomingBytes = 0
): Promise<void> {
  const { summary } = await getCompanyStorageSnapshot(companyId, false);
  if (summary.mode !== "platform") return;
  const projected = summary.usedBytes + Math.max(0, incomingBytes);
  if (projected > summary.limitBytes) {
    const usedMb = (summary.usedBytes / 1_000_000).toFixed(1);
    const priceLabel = summary.extraPricePerGbBrl
      .toFixed(2)
      .replace(".", ",");
    throw new Error(
      `Limite de armazenamento atingido (${usedMb} MB de ${summary.totalLimitMb} MB). Exclua imagens antigas em Configurações > Armazenamento ou contrate espaço extra (R$ ${priceLabel}/GB).`
    );
  }
}

export async function findDueScheduledTopics(
  slotHHmm: string,
  weekday: number
): Promise<Array<{ company: Company; topic: Topic }>> {
  const companies = await listCompanies();
  const due: Array<{ company: Company; topic: Topic }> = [];

  for (const company of companies) {
    if (company.status !== "ACTIVE") continue;
    if (new Date(company.expires_at).getTime() < Date.now()) continue;

    const topics = await listTopicsByCompany(company.id);
    for (const topic of topics) {
      if (!topic.is_active) continue;
      const times = parseScheduleTimes(topic.schedule_time, topic.schedule_times);
      if (
        topic.schedule_days.includes(weekday) &&
        times.includes(slotHHmm)
      ) {
        due.push({ company, topic });
      }
    }
  }
  return due;
}

export async function pickNextTopicForCompany(
  companyId: string
): Promise<Topic | null> {
  const topics = (await listTopicsByCompany(companyId)).filter(
    (t) => t.is_active
  );
  if (topics.length === 0) return null;

  topics.sort((a, b) => {
    const aTime = a.last_posted_at ? new Date(a.last_posted_at).getTime() : 0;
    const bTime = b.last_posted_at ? new Date(b.last_posted_at).getTime() : 0;
    return aTime - bTime;
  });

  return topics[0];
}

export async function listImprovementTips(
  companyId?: string,
  limit = 150
): Promise<ImprovementTip[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const filter = companyId
        ? `company_id=eq.${encodeURIComponent(companyId)}&`
        : "";
      return await sbRequest<ImprovementTip[]>(
        `improvement_tips?${filter}order=created_at.desc&limit=${limit}`
      );
    } catch {
      // Fallback para memória caso a tabela ainda não tenha sido criada no Supabase
    }
  }
  const all = [...getMemDb().tips].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  const filtered = companyId
    ? all.filter((t) => t.company_id === companyId)
    : all;
  return filtered.slice(0, limit);
}

export async function createImprovementTip(input: {
  company_id: string;
  company_name: string;
  user_id?: string | null;
  user_name: string;
  user_email: string;
  message: string;
}): Promise<ImprovementTip> {
  const tip: ImprovementTip = {
    id: generateId("tip"),
    company_id: input.company_id,
    company_name: input.company_name,
    user_id: input.user_id || null,
    user_name: input.user_name,
    user_email: input.user_email,
    message: input.message.trim(),
    status: "OPEN",
    admin_reply: null,
    completed_at: null,
    client_seen_at: null,
    created_at: new Date().toISOString(),
  };

  let persistedInSupabase = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest("improvement_tips", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(tip),
      });
      persistedInSupabase = true;
    } catch {
      // Fallback em memória caso a tabela ainda não exista no Supabase
    }
  }

  if (!persistedInSupabase) {
    getMemDb().tips.unshift(tip);
  }

  await appendAuditLog({
    company_id: tip.company_id,
    user_id: tip.user_id,
    action: "IMPROVEMENT_TIP_SUBMITTED",
    details_json: {
      tip_id: tip.id,
      company_name: tip.company_name,
      user_email: tip.user_email,
    },
  });

  return tip;
}

export async function updateImprovementTipStatus(input: {
  tipId: string;
  status: ImprovementTipStatus;
  adminReply?: string | null;
  adminUserId?: string;
}): Promise<ImprovementTip | null> {
  const nowIso = new Date().toISOString();
  const patchPayload =
    input.status === "COMPLETED"
      ? {
          status: "COMPLETED" as ImprovementTipStatus,
          completed_at: nowIso,
          client_seen_at: null,
          admin_reply: input.adminReply?.trim() || null,
        }
      : {
          status: "OPEN" as ImprovementTipStatus,
          completed_at: null,
          client_seen_at: null,
          admin_reply: null,
        };

  let updated: ImprovementTip | null = null;

  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<ImprovementTip[]>(
        `improvement_tips?id=eq.${encodeURIComponent(input.tipId)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(patchPayload),
        }
      );
      if (rows?.[0]) updated = rows[0];
    } catch {
      // Fallback para memória
    }
  }

  if (!updated) {
    const idx = getMemDb().tips.findIndex((t) => t.id === input.tipId);
    if (idx >= 0) {
      getMemDb().tips[idx] = { ...getMemDb().tips[idx], ...patchPayload };
      updated = getMemDb().tips[idx];
    }
  }

  if (updated) {
    await appendAuditLog({
      company_id: updated.company_id,
      user_id: input.adminUserId || null,
      action:
        input.status === "COMPLETED"
          ? "IMPROVEMENT_TIP_COMPLETED"
          : "IMPROVEMENT_TIP_REOPENED",
      details_json: {
        tip_id: updated.id,
        company_name: updated.company_name,
      },
    });
  }

  return updated;
}

export async function markCompanyCompletedTipsSeen(
  companyId: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  let updatedSupabase = false;

  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `improvement_tips?company_id=eq.${encodeURIComponent(
          companyId
        )}&status=eq.COMPLETED&client_seen_at=is.null`,
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ client_seen_at: nowIso }),
        }
      );
      updatedSupabase = true;
    } catch {
      // Fallback em memória
    }
  }

  if (!updatedSupabase) {
    for (const tip of getMemDb().tips) {
      if (
        tip.company_id === companyId &&
        tip.status === "COMPLETED" &&
        !tip.client_seen_at
      ) {
        tip.client_seen_at = nowIso;
      }
    }
  }
}

function normalizeAdsAIProvider(raw?: unknown): AdsAIProviderPreference {
  const upper = String(raw || "").trim().toUpperCase();
  if (upper === "GEMINI" || upper === "OPENAI" || upper === "CLAUDE") {
    return upper;
  }
  return "AUTO";
}

function normalizeAdAccountRow(row: AdAccountConfig): AdAccountConfig {
  return {
    ...row,
    business_id:
      typeof row.business_id === "string" && row.business_id.trim()
        ? row.business_id.trim()
        : null,
    business_name:
      typeof row.business_name === "string" && row.business_name.trim()
        ? row.business_name.trim()
        : null,
    account_status:
      row.account_status !== null && row.account_status !== undefined
        ? Number(row.account_status)
        : null,
    preferred_ai_provider: normalizeAdsAIProvider(row.preferred_ai_provider),
    cpa_maximo: Number(row.cpa_maximo ?? 35),
    roas_minimo: Number(row.roas_minimo ?? 2),
    amostra_minima_cliques: Number(row.amostra_minima_cliques ?? 50),
    is_default: Boolean(row.is_default),
    auto_pause_enabled: Boolean(row.auto_pause_enabled),
  };
}

function toOptPositiveNum(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toOptPositiveInt(val: unknown): number | null {
  const n = toOptPositiveNum(val);
  return n !== null ? Math.max(1, Math.round(n)) : null;
}

function normalizeAdCampaignRow(row: AdCampaignRecord): AdCampaignRecord {
  const targetingObj =
    row.targeting_json && typeof row.targeting_json === "object"
      ? (row.targeting_json as Record<string, unknown>)
      : {};
  const goalsJson =
    targetingObj._campaign_goals && typeof targetingObj._campaign_goals === "object"
      ? (targetingObj._campaign_goals as Record<string, unknown>)
      : {};
  const cfgJson =
    targetingObj._campaign_config && typeof targetingObj._campaign_config === "object"
      ? (targetingObj._campaign_config as Record<string, unknown>)
      : {};

  const rawBuying = String(row.buying_type || cfgJson.buying_type || "").toUpperCase();
  const buyingType = rawBuying === "RESERVED" ? "RESERVED" : "AUCTION";
  const rawBudgetStrat = String(
    row.budget_strategy || cfgJson.budget_strategy || ""
  ).toUpperCase();
  const budgetStrategy =
    rawBudgetStrat === "CAMPAIGN_BUDGET" ? "CAMPAIGN_BUDGET" : "ADSET_BUDGET";
  const rawConvType = String(
    row.tipo_conversao ?? goalsJson.tipo_conversao ?? ""
  ).trim();
  const tipoConversao =
    rawConvType === "whatsapp_lead" || rawConvType === "pixel_purchase"
      ? rawConvType
      : null;

  return {
    ...row,
    ai_provider_preference: normalizeAdsAIProvider(
      row.ai_provider_preference ?? targetingObj._ai_provider_preference
    ),
    buying_type: buyingType,
    budget_strategy: budgetStrategy,
    ticket_medio: toOptPositiveNum(row.ticket_medio ?? goalsJson.ticket_medio),
    tipo_conversao: tipoConversao,
    leads_por_venda: toOptPositiveInt(
      row.leads_por_venda ?? goalsJson.leads_por_venda
    ),
    margem_trafego_percent: toOptPositiveNum(
      row.margem_trafego_percent ?? goalsJson.margem_trafego_percent
    ),
    cpa_maximo_custom: toOptPositiveNum(
      row.cpa_maximo_custom ?? goalsJson.cpa_maximo_custom
    ),
    roas_minimo_custom: toOptPositiveNum(
      row.roas_minimo_custom ?? goalsJson.roas_minimo_custom
    ),
    amostra_minima_cliques_custom: toOptPositiveInt(
      row.amostra_minima_cliques_custom ??
        goalsJson.amostra_minima_cliques_custom
    ),
    daily_budget_cents: Number(row.daily_budget_cents ?? 2000),
    duration_days:
      row.duration_days !== null && row.duration_days !== undefined
        ? Number(row.duration_days)
        : null,
    targeting_json: targetingObj,
    last_insights_json:
      row.last_insights_json && typeof row.last_insights_json === "object"
        ? row.last_insights_json
        : {},
  };
}

function normalizeMetaAdAccountId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return /^act_/i.test(trimmed) ? `act_${trimmed.slice(4)}` : trimmed;
}

export async function listAdAccountsByCompany(
  companyId: string,
  provider?: AdProvider
): Promise<AdAccountConfig[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const providerFilter = provider
        ? `&provider=eq.${encodeURIComponent(provider)}`
        : "";
      const rows = await sbRequest<AdAccountConfig[]>(
        `ad_accounts?company_id=eq.${encodeURIComponent(
          companyId
        )}${providerFilter}&order=is_default.desc,updated_at.desc`
      );
      return rows.map(normalizeAdAccountRow);
    } catch {
      // Fallback para memória caso a tabela ainda não tenha sido criada no Supabase
    }
  }
  return getMemDb()
    .ad_accounts.filter(
      (a) => a.company_id === companyId && (!provider || a.provider === provider)
    )
    .sort((a, b) => Number(b.is_default) - Number(a.is_default))
    .map(normalizeAdAccountRow);
}

export async function getDefaultAdAccount(
  companyId: string,
  provider: AdProvider = "META"
): Promise<AdAccountConfig | null> {
  const accounts = await listAdAccountsByCompany(companyId, provider);
  return accounts.find((a) => a.is_default) || accounts[0] || null;
}

export async function upsertAdAccountConfig(input: {
  company_id: string;
  provider?: AdProvider;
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
  user_id?: string | null;
}): Promise<AdAccountConfig> {
  const provider: AdProvider = input.provider || "META";
  const normalizedAdAccountId = normalizeMetaAdAccountId(input.ad_account_id);
  const nowIso = new Date().toISOString();

  const existingList = await listAdAccountsByCompany(input.company_id, provider);
  const existing = existingList.find(
    (a) => a.ad_account_id === normalizedAdAccountId
  );
  const isDefault =
    existingList.length === 0
      ? true
      : input.is_default !== undefined
        ? Boolean(input.is_default)
        : Boolean(existing?.is_default);

  const resolvedBusinessId =
    input.business_id !== undefined
      ? input.business_id?.trim() || null
      : (existing?.business_id ?? null);
  const resolvedBusinessName =
    input.business_name !== undefined
      ? input.business_name?.trim() || null
      : (existing?.business_name ?? null);

  const entry: AdAccountConfig = {
    id: existing?.id || generateId("adacc"),
    company_id: input.company_id,
    provider,
    ad_account_id: normalizedAdAccountId,
    account_name:
      input.account_name?.trim() || existing?.account_name || normalizedAdAccountId,
    business_id: resolvedBusinessId,
    business_name: resolvedBusinessName,
    currency: (input.currency || existing?.currency || "BRL").toUpperCase(),
    account_status:
      input.account_status !== undefined
        ? input.account_status
        : (existing?.account_status ?? null),
    is_default: isDefault,
    preferred_ai_provider:
      input.preferred_ai_provider !== undefined
        ? normalizeAdsAIProvider(input.preferred_ai_provider)
        : normalizeAdsAIProvider(existing?.preferred_ai_provider),
    cpa_maximo: Number(input.cpa_maximo ?? existing?.cpa_maximo ?? 35),
    roas_minimo: Number(input.roas_minimo ?? existing?.roas_minimo ?? 2),
    amostra_minima_cliques: Number(
      input.amostra_minima_cliques ?? existing?.amostra_minima_cliques ?? 50
    ),
    link_destino_padrao:
      input.link_destino_padrao !== undefined
        ? input.link_destino_padrao?.trim() || null
        : (existing?.link_destino_padrao ?? null),
    localizacao_base:
      input.localizacao_base?.trim() || existing?.localizacao_base || "Brasil",
    auto_pause_enabled:
      input.auto_pause_enabled !== undefined
        ? input.auto_pause_enabled
        : (existing?.auto_pause_enabled ?? false),
    created_at: existing?.created_at || nowIso,
    updated_at: nowIso,
  };

  let persistedInSupabase = false;
  if (isSupabaseConfigured()) {
    try {
      if (isDefault) {
        await sbRequest(
          `ad_accounts?company_id=eq.${encodeURIComponent(
            input.company_id
          )}&provider=eq.${encodeURIComponent(provider)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ is_default: false }),
          }
        );
      }

      const patchPayload = {
        account_name: entry.account_name,
        business_id: entry.business_id,
        business_name: entry.business_name,
        currency: entry.currency,
        account_status: entry.account_status,
        is_default: entry.is_default,
        preferred_ai_provider: entry.preferred_ai_provider,
        cpa_maximo: entry.cpa_maximo,
        roas_minimo: entry.roas_minimo,
        amostra_minima_cliques: entry.amostra_minima_cliques,
        link_destino_padrao: entry.link_destino_padrao,
        localizacao_base: entry.localizacao_base,
        auto_pause_enabled: entry.auto_pause_enabled,
        updated_at: entry.updated_at,
      };

      const persistPayload = async (
        pPatch: Record<string, unknown>,
        pEntry: Record<string, unknown>
      ) => {
        if (existing) {
          await sbRequest(`ad_accounts?id=eq.${encodeURIComponent(entry.id)}`, {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify(pPatch),
          });
        } else {
          await sbRequest("ad_accounts", {
            method: "POST",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify(pEntry),
          });
        }
      };

      try {
        await persistPayload(patchPayload, entry as unknown as Record<string, unknown>);
        persistedInSupabase = true;
      } catch {
        // Fallback 1: se business_id / business_name ainda não foram migrados, mantém preferred_ai_provider
        const {
          business_id: _bIdP,
          business_name: _bNameP,
          ...withoutBmPatch
        } = patchPayload;
        const {
          business_id: _bIdE,
          business_name: _bNameE,
          ...withoutBmEntry
        } = entry;
        void _bIdP;
        void _bNameP;
        void _bIdE;
        void _bNameE;
        try {
          await persistPayload(withoutBmPatch, withoutBmEntry);
          persistedInSupabase = true;
        } catch {
          // Fallback 2: schema totalmente legado sem business_* nem preferred_ai_provider
          const { preferred_ai_provider: _omitPatch, ...legacyPatch } =
            withoutBmPatch;
          const { preferred_ai_provider: _omitEntry, ...legacyEntry } =
            withoutBmEntry;
          void _omitPatch;
          void _omitEntry;
          await persistPayload(legacyPatch, legacyEntry);
          persistedInSupabase = true;
        }
      }
    } catch {
      // Fallback para memória caso a tabela ainda não exista no Supabase
    }
  }

  if (!persistedInSupabase) {
    const mem = getMemDb();
    if (isDefault) {
      for (const acc of mem.ad_accounts) {
        if (acc.company_id === input.company_id && acc.provider === provider) {
          acc.is_default = false;
        }
      }
    }
    const idx = mem.ad_accounts.findIndex(
      (a) =>
        a.company_id === input.company_id &&
        a.provider === provider &&
        a.ad_account_id === normalizedAdAccountId
    );
    if (idx >= 0) {
      mem.ad_accounts[idx] = entry;
    } else {
      mem.ad_accounts.unshift(entry);
    }
  }

  await appendAuditLog({
    company_id: input.company_id,
    user_id: input.user_id || null,
    action: "AD_ACCOUNT_CONFIG_SAVED",
    details_json: {
      provider,
      ad_account_id: normalizedAdAccountId,
      is_default: isDefault,
      preferred_ai_provider: entry.preferred_ai_provider,
      cpa_maximo: entry.cpa_maximo,
      roas_minimo: entry.roas_minimo,
    },
  });

  return normalizeAdAccountRow(entry);
}

export async function setDefaultAdAccount(
  companyId: string,
  accountRowId: string,
  userId?: string | null
): Promise<AdAccountConfig | null> {
  const accounts = await listAdAccountsByCompany(companyId);
  const target = accounts.find((a) => a.id === accountRowId);
  if (!target) return null;

  const nowIso = new Date().toISOString();
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `ad_accounts?company_id=eq.${encodeURIComponent(
          companyId
        )}&provider=eq.${encodeURIComponent(target.provider)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ is_default: false }),
        }
      );
      await sbRequest(
        `ad_accounts?id=eq.${encodeURIComponent(
          target.id
        )}&company_id=eq.${encodeURIComponent(companyId)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ is_default: true, updated_at: nowIso }),
        }
      );
    } catch {
      // fallback memória
    }
  }

  for (const acc of getMemDb().ad_accounts) {
    if (acc.company_id === companyId && acc.provider === target.provider) {
      acc.is_default = acc.id === target.id;
      if (acc.id === target.id) acc.updated_at = nowIso;
    }
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId || null,
    action: "AD_ACCOUNT_DEFAULT_CHANGED",
    details_json: {
      ad_account_row_id: target.id,
      ad_account_id: target.ad_account_id,
    },
  });

  return normalizeAdAccountRow({ ...target, is_default: true, updated_at: nowIso });
}

export async function deleteAdAccountConfig(
  companyId: string,
  accountRowId: string,
  userId?: string | null
): Promise<boolean> {
  const accounts = await listAdAccountsByCompany(companyId);
  const target = accounts.find((a) => a.id === accountRowId);
  if (!target) return false;

  let deleted = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `ad_accounts?id=eq.${encodeURIComponent(
          accountRowId
        )}&company_id=eq.${encodeURIComponent(companyId)}`,
        { method: "DELETE" }
      );
      deleted = true;
    } catch {
      // fallback memória
    }
  }

  const mem = getMemDb();
  const before = mem.ad_accounts.length;
  mem.ad_accounts = mem.ad_accounts.filter(
    (a) => !(a.id === accountRowId && a.company_id === companyId)
  );
  const removed = deleted || mem.ad_accounts.length < before;

  if (removed && target.is_default) {
    const remaining = await listAdAccountsByCompany(companyId, target.provider);
    if (remaining[0]) {
      await setDefaultAdAccount(companyId, remaining[0].id, userId);
    }
  }

  if (removed) {
    await appendAuditLog({
      company_id: companyId,
      user_id: userId || null,
      action: "AD_ACCOUNT_DELETED",
      details_json: {
        ad_account_row_id: target.id,
        ad_account_id: target.ad_account_id,
      },
    });
  }

  return removed;
}

export async function listAdCampaignsByCompany(
  companyId: string,
  limit = 100
): Promise<AdCampaignRecord[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<AdCampaignRecord[]>(
        `ad_campaigns?company_id=eq.${encodeURIComponent(
          companyId
        )}&order=created_at.desc&limit=${limit}`
      );
      return rows.map(normalizeAdCampaignRow);
    } catch {
      // Fallback para memória
    }
  }
  return getMemDb()
    .ad_campaigns.filter((c) => c.company_id === companyId)
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    .slice(0, limit)
    .map(normalizeAdCampaignRow);
}

export async function listActiveAdCampaignsForMonitoring(
  provider: AdProvider = "META"
): Promise<AdCampaignRecord[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<AdCampaignRecord[]>(
        `ad_campaigns?provider=eq.${encodeURIComponent(
          provider
        )}&status=eq.ACTIVE&order=updated_at.asc&limit=200`
      );
      return rows.map(normalizeAdCampaignRow);
    } catch {
      // Fallback para memória
    }
  }
  return getMemDb()
    .ad_campaigns.filter(
      (c) => c.provider === provider && c.status === "ACTIVE"
    )
    .map(normalizeAdCampaignRow);
}

export async function getAdCampaignById(
  campaignId: string,
  companyId?: string
): Promise<AdCampaignRecord | null> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const companyFilter = companyId
        ? `&company_id=eq.${encodeURIComponent(companyId)}`
        : "";
      const rows = await sbRequest<AdCampaignRecord[]>(
        `ad_campaigns?id=eq.${encodeURIComponent(campaignId)}${companyFilter}&limit=1`
      );
      return rows[0] ? normalizeAdCampaignRow(rows[0]) : null;
    } catch {
      // Fallback para memória
    }
  }
  const found = getMemDb().ad_campaigns.find(
    (c) => c.id === campaignId && (!companyId || c.company_id === companyId)
  );
  return found ? normalizeAdCampaignRow(found) : null;
}

export async function createAdCampaignRecord(input: {
  company_id: string;
  post_id?: string | null;
  provider?: AdProvider;
  channel: AdChannel;
  ad_account_id: string;
  ai_provider_preference?: AdsAIProviderPreference;
  name: string;
  user_prompt?: string;
  objective: string;
  optimization_goal: string;
  destination_type?: string | null;
  daily_budget_cents: number;
  currency?: string;
  duration_days?: number | null;
  targeting_json?: Record<string, unknown>;
  source_story_id?: string | null;
  meta_campaign_id?: string | null;
  meta_adset_id?: string | null;
  meta_creative_id?: string | null;
  meta_ad_id?: string | null;
  status?: AdCampaignStatus;
  buying_type?: "AUCTION" | "RESERVED";
  budget_strategy?: "ADSET_BUDGET" | "CAMPAIGN_BUDGET";
  ticket_medio?: number | null;
  tipo_conversao?: "whatsapp_lead" | "pixel_purchase" | null;
  leads_por_venda?: number | null;
  margem_trafego_percent?: number | null;
  cpa_maximo_custom?: number | null;
  roas_minimo_custom?: number | null;
  amostra_minima_cliques_custom?: number | null;
  error_message?: string | null;
  created_by_user_id?: string | null;
}): Promise<AdCampaignRecord> {
  const nowIso = new Date().toISOString();
  const aiPref = normalizeAdsAIProvider(input.ai_provider_preference);
  const buyingType = input.buying_type === "RESERVED" ? "RESERVED" : "AUCTION";
  const budgetStrategy =
    input.budget_strategy === "CAMPAIGN_BUDGET"
      ? "CAMPAIGN_BUDGET"
      : "ADSET_BUDGET";
  const goalPayload = {
    ticket_medio: toOptPositiveNum(input.ticket_medio),
    tipo_conversao:
      input.tipo_conversao === "whatsapp_lead" ||
      input.tipo_conversao === "pixel_purchase"
        ? input.tipo_conversao
        : null,
    leads_por_venda: toOptPositiveInt(input.leads_por_venda),
    margem_trafego_percent: toOptPositiveNum(input.margem_trafego_percent),
    cpa_maximo_custom: toOptPositiveNum(input.cpa_maximo_custom),
    roas_minimo_custom: toOptPositiveNum(input.roas_minimo_custom),
    amostra_minima_cliques_custom: toOptPositiveInt(
      input.amostra_minima_cliques_custom
    ),
  };

  const entry: AdCampaignRecord = {
    id: generateId("adcmp"),
    company_id: input.company_id,
    post_id: input.post_id || null,
    provider: input.provider || "META",
    channel: input.channel,
    ad_account_id: normalizeMetaAdAccountId(input.ad_account_id),
    ai_provider_preference: aiPref,
    name: input.name,
    user_prompt: input.user_prompt || "",
    objective: input.objective,
    optimization_goal: input.optimization_goal,
    destination_type: input.destination_type || null,
    daily_budget_cents: Number(input.daily_budget_cents),
    currency: (input.currency || "BRL").toUpperCase(),
    duration_days:
      input.duration_days !== undefined ? input.duration_days : null,
    targeting_json: {
      ...(input.targeting_json || {}),
      _ai_provider_preference: aiPref,
      _campaign_config: {
        buying_type: buyingType,
        budget_strategy: budgetStrategy,
      },
      _campaign_goals: goalPayload,
    },
    source_story_id: input.source_story_id || null,
    meta_campaign_id: input.meta_campaign_id || null,
    meta_adset_id: input.meta_adset_id || null,
    meta_creative_id: input.meta_creative_id || null,
    meta_ad_id: input.meta_ad_id || null,
    status: input.status || "PAUSED",
    ...goalPayload,
    last_verdict: null,
    last_verdict_reason: null,
    last_insights_json: {},
    last_insights_at: null,
    error_message: input.error_message || null,
    created_by_user_id: input.created_by_user_id || null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let persistedInSupabase = false;
  if (isSupabaseConfigured()) {
    try {
      try {
        await sbRequest("ad_campaigns", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify(entry),
        });
        persistedInSupabase = true;
      } catch {
        const {
          ai_provider_preference: _omitAi,
          ticket_medio: _omitTicket,
          tipo_conversao: _omitTipo,
          leads_por_venda: _omitLeads,
          margem_trafego_percent: _omitMargem,
          cpa_maximo_custom: _omitCpa,
          roas_minimo_custom: _omitRoas,
          amostra_minima_cliques_custom: _omitMinCliques,
          ...legacyEntry
        } = entry;
        void _omitAi;
        void _omitTicket;
        void _omitTipo;
        void _omitLeads;
        void _omitMargem;
        void _omitCpa;
        void _omitRoas;
        void _omitMinCliques;
        await sbRequest("ad_campaigns", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify(legacyEntry),
        });
        persistedInSupabase = true;
      }
    } catch {
      // Fallback para memória
    }
  }

  if (!persistedInSupabase) {
    getMemDb().ad_campaigns.unshift(entry);
  }

  await appendAuditLog({
    company_id: entry.company_id,
    user_id: entry.created_by_user_id || null,
    action: "AD_CAMPAIGN_CREATED",
    details_json: {
      ad_campaign_id: entry.id,
      post_id: entry.post_id,
      channel: entry.channel,
      objective: entry.objective,
      daily_budget_cents: entry.daily_budget_cents,
      status: entry.status,
      meta_campaign_id: entry.meta_campaign_id,
    },
  });

  return normalizeAdCampaignRow(entry);
}

export async function updateAdCampaignRecord(
  campaignId: string,
  patch: Partial<{
    name: string;
    daily_budget_cents: number;
    targeting_json: Record<string, unknown>;
    status: AdCampaignStatus;
    meta_campaign_id: string | null;
    meta_adset_id: string | null;
    meta_creative_id: string | null;
    meta_ad_id: string | null;
    ticket_medio: number | null;
    tipo_conversao: "whatsapp_lead" | "pixel_purchase" | null;
    leads_por_venda: number | null;
    margem_trafego_percent: number | null;
    cpa_maximo_custom: number | null;
    roas_minimo_custom: number | null;
    amostra_minima_cliques_custom: number | null;
    last_verdict: AdDecisionVerdict | null;
    last_verdict_reason: string | null;
    last_insights_json: AdInsightsSnapshot;
    last_insights_at: string | null;
    error_message: string | null;
  }>
): Promise<AdCampaignRecord | null> {
  const payload = {
    ...patch,
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    try {
      try {
        const rows = await sbRequest<AdCampaignRecord[]>(
          `ad_campaigns?id=eq.${encodeURIComponent(campaignId)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify(payload),
          }
        );
        if (rows?.[0]) return normalizeAdCampaignRow(rows[0]);
      } catch {
        const {
          ticket_medio: _omitTicket,
          tipo_conversao: _omitTipo,
          leads_por_venda: _omitLeads,
          margem_trafego_percent: _omitMargem,
          cpa_maximo_custom: _omitCpa,
          roas_minimo_custom: _omitRoas,
          amostra_minima_cliques_custom: _omitMinCliques,
          ...legacyPatch
        } = payload;
        void _omitTicket;
        void _omitTipo;
        void _omitLeads;
        void _omitMargem;
        void _omitCpa;
        void _omitRoas;
        void _omitMinCliques;
        const rows = await sbRequest<AdCampaignRecord[]>(
          `ad_campaigns?id=eq.${encodeURIComponent(campaignId)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify(legacyPatch),
          }
        );
        if (rows?.[0]) return normalizeAdCampaignRow(rows[0]);
      }
    } catch {
      // Fallback para memória
    }
  }

  const mem = getMemDb();
  const idx = mem.ad_campaigns.findIndex((c) => c.id === campaignId);
  if (idx >= 0) {
    mem.ad_campaigns[idx] = { ...mem.ad_campaigns[idx], ...payload };
    return normalizeAdCampaignRow(mem.ad_campaigns[idx]);
  }
  return null;
}

export async function deleteAdCampaignRecord(
  campaignId: string,
  companyId: string
): Promise<boolean> {
  let deleted = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `ad_campaigns?id=eq.${encodeURIComponent(
          campaignId
        )}&company_id=eq.${encodeURIComponent(companyId)}`,
        { method: "DELETE" }
      );
      deleted = true;
    } catch {
      // fallback para memória
    }
  }

  const mem = getMemDb();
  const before = mem.ad_campaigns.length;
  mem.ad_campaigns = mem.ad_campaigns.filter(
    (c) => !(c.id === campaignId && c.company_id === companyId)
  );
  mem.ad_campaign_ads = mem.ad_campaign_ads.filter(
    (a) => !(a.campaign_id === campaignId && a.company_id === companyId)
  );
  return deleted || mem.ad_campaigns.length < before;
}

function normalizeAdCampaignAdRow(row: AdCampaignAdRecord): AdCampaignAdRecord {
  return {
    ...row,
    headline: row.headline || "",
    primary_text: row.primary_text || "",
    meta_adset_id: row.meta_adset_id || null,
    adset_name: row.adset_name || null,
    last_insights_json:
      row.last_insights_json && typeof row.last_insights_json === "object"
        ? row.last_insights_json
        : {},
  };
}

export async function listAdCampaignAdsByCompany(
  companyId: string,
  campaignId?: string
): Promise<AdCampaignAdRecord[]> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const cmpFilter = campaignId
        ? `&campaign_id=eq.${encodeURIComponent(campaignId)}`
        : "";
      const rows = await sbRequest<AdCampaignAdRecord[]>(
        `ad_campaign_ads?company_id=eq.${encodeURIComponent(
          companyId
        )}${cmpFilter}&order=created_at.asc&limit=500`
      );
      return rows.map(normalizeAdCampaignAdRow);
    } catch {
      // Fallback para memória caso a tabela ad_campaign_ads ainda não exista no Supabase
    }
  }
  return getMemDb()
    .ad_campaign_ads.filter(
      (a) =>
        a.company_id === companyId &&
        (!campaignId || a.campaign_id === campaignId)
    )
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    .map(normalizeAdCampaignAdRow);
}

export async function getAdCampaignAdById(
  adId: string,
  companyId?: string
): Promise<AdCampaignAdRecord | null> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const companyFilter = companyId
        ? `&company_id=eq.${encodeURIComponent(companyId)}`
        : "";
      const rows = await sbRequest<AdCampaignAdRecord[]>(
        `ad_campaign_ads?id=eq.${encodeURIComponent(adId)}${companyFilter}&limit=1`
      );
      return rows[0] ? normalizeAdCampaignAdRow(rows[0]) : null;
    } catch {
      // Fallback para memória
    }
  }
  const found = getMemDb().ad_campaign_ads.find(
    (a) => a.id === adId && (!companyId || a.company_id === companyId)
  );
  return found ? normalizeAdCampaignAdRow(found) : null;
}

export async function createAdCampaignAdRecord(input: {
  campaign_id: string;
  company_id: string;
  post_id?: string | null;
  ad_name: string;
  headline?: string;
  primary_text?: string;
  image_url?: string | null;
  story_image_url?: string | null;
  source_story_id?: string | null;
  meta_creative_id?: string | null;
  meta_ad_id?: string | null;
  meta_adset_id?: string | null;
  adset_name?: string | null;
  status?: AdCampaignStatus;
  error_message?: string | null;
}): Promise<AdCampaignAdRecord> {
  const nowIso = new Date().toISOString();
  const entry: AdCampaignAdRecord = {
    id: generateId("adad"),
    campaign_id: input.campaign_id,
    company_id: input.company_id,
    post_id: input.post_id || null,
    ad_name: input.ad_name,
    headline: input.headline || "",
    primary_text: input.primary_text || "",
    image_url: input.image_url || null,
    story_image_url: input.story_image_url || null,
    source_story_id: input.source_story_id || null,
    meta_creative_id: input.meta_creative_id || null,
    meta_ad_id: input.meta_ad_id || null,
    meta_adset_id: input.meta_adset_id || null,
    adset_name: input.adset_name || null,
    status: input.status || "PAUSED",
    last_verdict: null,
    last_verdict_reason: null,
    last_insights_json: {},
    last_insights_at: null,
    error_message: input.error_message || null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let persistedInSupabase = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest("ad_campaign_ads", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(entry),
      });
      persistedInSupabase = true;
    } catch {
      // Fallback: colunas meta_adset_id / adset_name ainda não migradas no Supabase
      try {
        const legacyEntry: Record<string, unknown> = { ...entry };
        delete legacyEntry.meta_adset_id;
        delete legacyEntry.adset_name;
        await sbRequest("ad_campaign_ads", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify(legacyEntry),
        });
        persistedInSupabase = true;
      } catch {
        // Fallback para memória
      }
    }
  }

  if (!persistedInSupabase) {
    getMemDb().ad_campaign_ads.push(entry);
  }

  return normalizeAdCampaignAdRow(entry);
}

export async function updateAdCampaignAdRecord(
  adId: string,
  patch: Partial<{
    ad_name: string;
    headline: string;
    primary_text: string;
    status: AdCampaignStatus;
    meta_creative_id: string | null;
    meta_ad_id: string | null;
    meta_adset_id: string | null;
    adset_name: string | null;
    last_verdict: AdDecisionVerdict | null;
    last_verdict_reason: string | null;
    last_insights_json: AdInsightsSnapshot;
    last_insights_at: string | null;
    error_message: string | null;
  }>
): Promise<AdCampaignAdRecord | null> {
  const payload = {
    ...patch,
    updated_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<AdCampaignAdRecord[]>(
        `ad_campaign_ads?id=eq.${encodeURIComponent(adId)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(payload),
        }
      );
      if (rows?.[0]) return normalizeAdCampaignAdRow(rows[0]);
    } catch {
      // Fallback: colunas meta_adset_id / adset_name ainda não migradas no Supabase
      if ("meta_adset_id" in payload || "adset_name" in payload) {
        try {
          const legacyPayload: Record<string, unknown> = { ...payload };
          delete legacyPayload.meta_adset_id;
          delete legacyPayload.adset_name;
          const rows = await sbRequest<AdCampaignAdRecord[]>(
            `ad_campaign_ads?id=eq.${encodeURIComponent(adId)}`,
            {
              method: "PATCH",
              headers: { Prefer: "return=representation" },
              body: JSON.stringify(legacyPayload),
            }
          );
          if (rows?.[0]) {
            return normalizeAdCampaignAdRow({
              ...rows[0],
              meta_adset_id: patch.meta_adset_id ?? rows[0].meta_adset_id ?? null,
              adset_name: patch.adset_name ?? rows[0].adset_name ?? null,
            });
          }
        } catch {
          // Fallback para memória
        }
      }
    }
  }

  const mem = getMemDb();
  const idx = mem.ad_campaign_ads.findIndex((a) => a.id === adId);
  if (idx >= 0) {
    mem.ad_campaign_ads[idx] = { ...mem.ad_campaign_ads[idx], ...payload };
    return normalizeAdCampaignAdRow(mem.ad_campaign_ads[idx]);
  }
  return null;
}

export async function deleteAdCampaignAdRecord(
  adId: string,
  companyId: string
): Promise<boolean> {
  let deleted = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `ad_campaign_ads?id=eq.${encodeURIComponent(
          adId
        )}&company_id=eq.${encodeURIComponent(companyId)}`,
        { method: "DELETE" }
      );
      deleted = true;
    } catch {
      // fallback memória
    }
  }

  const mem = getMemDb();
  const before = mem.ad_campaign_ads.length;
  mem.ad_campaign_ads = mem.ad_campaign_ads.filter(
    (a) => !(a.id === adId && a.company_id === companyId)
  );
  return deleted || mem.ad_campaign_ads.length < before;
}

// ============================================================================
// Automação de Comentários -> Direct (Instagram) & Messenger (Facebook)
// ============================================================================

function normalizeCommentAutomationRuleRow(
  row: CommentAutomationRule
): CommentAutomationRule {
  return {
    ...row,
    topic_id: row.topic_id || null,
    is_active: row.is_active !== false,
    apply_instagram: row.apply_instagram !== false,
    apply_facebook: row.apply_facebook !== false,
    match_mode: row.match_mode === "ANY" ? "ANY" : "KEYWORDS",
    keywords_json: Array.isArray(row.keywords_json)
      ? row.keywords_json.map((k) => String(k || "").trim()).filter(Boolean)
      : [],
    dm_message: String(row.dm_message || ""),
    cta_url: row.cta_url ? String(row.cta_url).trim() : null,
    cta_button_label:
      String(row.cta_button_label || "").trim() || "Acessar link",
    reply_public_enabled: row.reply_public_enabled !== false,
    public_reply_ig:
      String(row.public_reply_ig || "").trim() || "Te enviei o link no Direct!",
    public_reply_fb:
      String(row.public_reply_fb || "").trim() ||
      "Te enviei o link no Messenger!",
  };
}

function isMissingCommentAutomationSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /comment_automations|comment_automation_logs|meta_webhook_enabled|meta_app_secret_enc|PGRST205|PGRST204|does not exist/i.test(
    msg
  );
}

export async function findCompanyIdByMetaChannel(
  platform: CommentAutomationPlatform,
  externalAccountId: string
): Promise<string | null> {
  const cleanId = externalAccountId.trim();
  if (!cleanId) return null;

  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const col = platform === "INSTAGRAM" ? "ig_user_id" : "fb_page_id";
      const rows = await sbRequest<Array<{ company_id: string }>>(
        `integrations?${col}=eq.${encodeURIComponent(cleanId)}&select=company_id&limit=1`
      );
      if (rows?.[0]?.company_id) return rows[0].company_id;
    } catch {
      // Fallback memória
    }
  }

  const found = getMemDb().integrations.find((i) =>
    platform === "INSTAGRAM"
      ? i.ig_user_id?.trim() === cleanId
      : i.fb_page_id?.trim() === cleanId
  );
  return found?.company_id || null;
}

export async function findTopicIdByExternalPostId(
  companyId: string,
  platform: CommentAutomationPlatform,
  postExternalId: string | null | undefined
): Promise<string | null> {
  const rawId = postExternalId?.trim();
  if (!rawId) return null;
  const candidateIds = new Set<string>([rawId]);
  if (rawId.includes("_")) {
    const suffix = rawId.split("_").pop()?.trim();
    if (suffix) candidateIds.add(suffix);
  }

  const posts = await listPostsHistory(companyId, 250);
  for (const post of posts) {
    if (!post.topic_id) continue;
    const ids = extractPublishedMetaChannelIds(post);
    const pool =
      platform === "INSTAGRAM"
        ? [ids.ig_feed, ids.ig_reels, post.ig_post_id]
        : [ids.fb_feed, ids.fb_reels, post.fb_post_id];

    for (const storedId of pool) {
      if (!storedId) continue;
      const cleanStored = storedId.trim();
      if (candidateIds.has(cleanStored)) return post.topic_id;
      if (cleanStored.includes("_")) {
        const storedSuffix = cleanStored.split("_").pop()?.trim();
        if (storedSuffix && candidateIds.has(storedSuffix)) {
          return post.topic_id;
        }
      }
    }
  }
  return null;
}

export async function updateCompanyCommentWebhookSettings(
  companyId: string,
  patch: {
    meta_webhook_enabled?: boolean;
    meta_app_secret?: string | null;
  },
  userId?: string
): Promise<CompanyIntegrationsPublic> {
  const current = await getCompanyIntegrations(companyId);
  const nextEnabled =
    typeof patch.meta_webhook_enabled === "boolean"
      ? patch.meta_webhook_enabled
      : Boolean(current.meta_webhook_enabled);
  const nextSecretEnc =
    patch.meta_app_secret === undefined
      ? current.meta_app_secret_enc || null
      : patch.meta_app_secret && patch.meta_app_secret.trim()
        ? encryptSecret(patch.meta_app_secret.trim())
        : null;

  const nowIso = new Date().toISOString();
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `integrations?company_id=eq.${encodeURIComponent(companyId)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({
            meta_webhook_enabled: nextEnabled,
            meta_app_secret_enc: nextSecretEnc,
            updated_at: nowIso,
          }),
        }
      );
    } catch (err) {
      if (isMissingCommentAutomationSchemaError(err)) {
        throw new Error(
          "Execute o arquivo supabase/migration_comment_automations.sql no SQL Editor do Supabase antes de ativar a automação."
        );
      }
      throw err;
    }
  } else {
    const mem = getMemDb();
    const idx = mem.integrations.findIndex((i) => i.company_id === companyId);
    if (idx >= 0) {
      mem.integrations[idx] = {
        ...mem.integrations[idx],
        meta_webhook_enabled: nextEnabled,
        meta_app_secret_enc: nextSecretEnc,
      };
    } else {
      mem.integrations.push({
        ...current,
        meta_webhook_enabled: nextEnabled,
        meta_app_secret_enc: nextSecretEnc,
      });
    }
  }

  await appendAuditLog({
    company_id: companyId,
    user_id: userId,
    action: "COMMENT_AUTOMATION_SETTINGS_UPDATED",
    details_json: { meta_webhook_enabled: nextEnabled },
  });

  const updated = await getCompanyIntegrations(companyId);
  return toPublicIntegrations(updated);
}

export async function listCommentAutomationsByCompany(
  companyId: string
): Promise<{ rules: CommentAutomationRule[]; schemaPending: boolean }> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<CommentAutomationRule[]>(
        `comment_automations?company_id=eq.${encodeURIComponent(companyId)}&order=updated_at.desc`
      );
      return {
        rules: (rows || []).map(normalizeCommentAutomationRuleRow),
        schemaPending: false,
      };
    } catch (err) {
      if (isMissingCommentAutomationSchemaError(err)) {
        return { rules: [], schemaPending: true };
      }
      throw err;
    }
  }

  const memRules = getMemDb()
    .comment_automations.filter((r) => r.company_id === companyId)
    .sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    )
    .map(normalizeCommentAutomationRuleRow);
  return { rules: memRules, schemaPending: false };
}

export async function upsertCommentAutomation(
  input: Omit<CommentAutomationRule, "id" | "created_at" | "updated_at"> & {
    id?: string;
  },
  userId?: string
): Promise<CommentAutomationRule> {
  const nowIso = new Date().toISOString();
  const existingList = await listCommentAutomationsByCompany(input.company_id);
  const existing = input.id
    ? existingList.rules.find((r) => r.id === input.id)
    : undefined;

  const entry = normalizeCommentAutomationRuleRow({
    id: existing?.id || input.id || generateId("cma"),
    company_id: input.company_id,
    topic_id: input.topic_id || null,
    is_active: input.is_active !== false,
    apply_instagram: input.apply_instagram !== false,
    apply_facebook: input.apply_facebook !== false,
    match_mode: input.match_mode === "ANY" ? "ANY" : "KEYWORDS",
    keywords_json: Array.isArray(input.keywords_json)
      ? input.keywords_json
      : [],
    dm_message: input.dm_message.trim(),
    cta_url: input.cta_url?.trim() || null,
    cta_button_label: input.cta_button_label?.trim() || "Acessar link",
    reply_public_enabled: input.reply_public_enabled !== false,
    public_reply_ig:
      input.public_reply_ig?.trim() || "Te enviei o link no Direct!",
    public_reply_fb:
      input.public_reply_fb?.trim() || "Te enviei o link no Messenger!",
    created_at: existing?.created_at || nowIso,
    updated_at: nowIso,
  });

  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<CommentAutomationRule[]>(
        "comment_automations?on_conflict=id",
        {
          method: "POST",
          headers: {
            Prefer: "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify(entry),
        }
      );
      if (rows?.[0]) {
        await appendAuditLog({
          company_id: entry.company_id,
          user_id: userId,
          action: existing
            ? "COMMENT_AUTOMATION_UPDATED"
            : "COMMENT_AUTOMATION_CREATED",
          details_json: {
            automation_id: entry.id,
            topic_id: entry.topic_id,
            match_mode: entry.match_mode,
          },
        });
        return normalizeCommentAutomationRuleRow(rows[0]);
      }
    } catch (err) {
      if (isMissingCommentAutomationSchemaError(err)) {
        throw new Error(
          "Execute o arquivo supabase/migration_comment_automations.sql no SQL Editor do Supabase antes de salvar regras."
        );
      }
      throw err;
    }
  } else {
    const mem = getMemDb();
    const idx = mem.comment_automations.findIndex((r) => r.id === entry.id);
    if (idx >= 0) mem.comment_automations[idx] = entry;
    else mem.comment_automations.unshift(entry);
  }

  return entry;
}

export async function deleteCommentAutomation(
  id: string,
  companyId: string,
  userId?: string
): Promise<boolean> {
  let deleted = false;
  if (isSupabaseConfigured()) {
    try {
      await sbRequest(
        `comment_automations?id=eq.${encodeURIComponent(id)}&company_id=eq.${encodeURIComponent(companyId)}`,
        { method: "DELETE" }
      );
      deleted = true;
    } catch (err) {
      if (isMissingCommentAutomationSchemaError(err)) {
        throw new Error(
          "Execute o arquivo supabase/migration_comment_automations.sql no SQL Editor do Supabase."
        );
      }
      throw err;
    }
  } else {
    const mem = getMemDb();
    const before = mem.comment_automations.length;
    mem.comment_automations = mem.comment_automations.filter(
      (r) => !(r.id === id && r.company_id === companyId)
    );
    deleted = mem.comment_automations.length < before;
  }

  if (deleted) {
    await appendAuditLog({
      company_id: companyId,
      user_id: userId,
      action: "COMMENT_AUTOMATION_DELETED",
      details_json: { automation_id: id },
    });
  }
  return deleted;
}

export async function listCommentAutomationLogsByCompany(
  companyId: string,
  limit = 100
): Promise<{ logs: CommentAutomationLog[]; schemaPending: boolean }> {
  await ensureSeededInSupabase();
  if (isSupabaseConfigured()) {
    try {
      const rows = await sbRequest<CommentAutomationLog[]>(
        `comment_automation_logs?company_id=eq.${encodeURIComponent(companyId)}&order=created_at.desc&limit=${limit}`
      );
      return { logs: rows || [], schemaPending: false };
    } catch (err) {
      if (isMissingCommentAutomationSchemaError(err)) {
        return { logs: [], schemaPending: true };
      }
      throw err;
    }
  }

  const memLogs = getMemDb()
    .comment_automation_logs.filter((l) => l.company_id === companyId)
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    .slice(0, limit);
  return { logs: memLogs, schemaPending: false };
}

export async function reserveCommentAutomationLog(
  entry: Omit<CommentAutomationLog, "id" | "created_at">
): Promise<{ reserved: boolean; id: string }> {
  const id = generateId("cmlog");
  const full: CommentAutomationLog = {
    ...entry,
    id,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured()) {
    try {
      await sbRequest("comment_automation_logs", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(full),
      });
      return { reserved: true, id };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/23505|duplicate|unique|409/i.test(msg)) {
        return { reserved: false, id };
      }
      throw err;
    }
  }

  const mem = getMemDb();
  const exists = mem.comment_automation_logs.some(
    (l) =>
      l.company_id === entry.company_id &&
      l.platform === entry.platform &&
      l.comment_id === entry.comment_id
  );
  if (exists) {
    return { reserved: false, id };
  }
  mem.comment_automation_logs.unshift(full);
  return { reserved: true, id };
}

export async function updateCommentAutomationLogResult(
  id: string,
  companyId: string,
  patch: {
    dm_status: CommentAutomationStatus;
    public_reply_status: CommentAutomationStatus;
    error_message: string | null;
  }
): Promise<void> {
  if (isSupabaseConfigured()) {
    await sbRequest(
      `comment_automation_logs?id=eq.${encodeURIComponent(id)}&company_id=eq.${encodeURIComponent(companyId)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      }
    );
    return;
  }

  const mem = getMemDb();
  const idx = mem.comment_automation_logs.findIndex(
    (l) => l.id === id && l.company_id === companyId
  );
  if (idx >= 0) {
    mem.comment_automation_logs[idx] = {
      ...mem.comment_automation_logs[idx],
      ...patch,
    };
  }
}
