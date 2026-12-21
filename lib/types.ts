import type {
  AIServiceKey,
  AIServicePreference,
} from "@/lib/ai-catalog";

export type AIProvider = "GEMINI" | "OPENAI" | "CLAUDE";
export type ImageAIProvider = "GEMINI" | "OPENAI" | "OPENAI_MINI";
export type AspectRatio = "1:1" | "4:5" | "9:16";
export type PostFormat = "SINGLE" | "CAROUSEL";
export type ApprovalMode = "AUTO" | "DRAFT";

export interface PublishTargets {
  ig_feed: boolean;
  ig_stories: boolean;
  ig_reels?: boolean;
  fb_feed: boolean;
  fb_stories: boolean;
  fb_reels?: boolean;
  tiktok_feed: boolean;
}
export type AIPhotoMode =
  | "NONE"
  | "ENHANCE"
  | "ORIGINAL_FRAME"
  | "EDITORIAL_MOCKUP"
  | "AI_FULL_CREATIVE"
  | "AI_REAL_PHOTOS"
  | "RAW_ART"
  | "RAW_VIDEO";

export function isCreativeAiPhotoMode(mode?: AIPhotoMode | null): boolean {
  return mode === "AI_FULL_CREATIVE" || mode === "AI_REAL_PHOTOS";
}

export function isPlanAiPhotoRequired(mode?: AIPhotoMode | null): boolean {
  return (
    mode === "AI_FULL_CREATIVE" ||
    mode === "AI_REAL_PHOTOS" ||
    mode === "ENHANCE"
  );
}
export type CompanyStatus = "ACTIVE" | "TRIAL" | "PAST_DUE" | "BLOCKED";
export type UserRole = "SUPER_ADMIN" | "COMPANY_ADMIN";
export type PostStatus = "PENDING_APPROVAL" | "PUBLISHED" | "ERROR";

export interface Plan {
  id: string;
  name: string;
  price_brl: number;
  max_posts_month: number;
  max_topics: number;
  max_storage_mb?: number;
  extra_storage_price_per_gb_brl?: number;
  allow_carousel: boolean;
  allow_ai_photo: boolean;
  allow_multi_ai: boolean;
  allow_campaigns: boolean;
  allow_comment_dm?: boolean;
}

export interface Company {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  status: CompanyStatus;
  expires_at: string;
  posts_used_month: number;
  extra_storage_mb?: number;
  owner_name?: string;
  owner_whatsapp?: string;
  created_at: string;
}

export type StorageObjectCategory =
  | "TOPIC_PHOTOS"
  | "POSTS_CREATIVES"
  | "STORIES"
  | "REELS_VIDEOS"
  | "BRAND_LOGOS"
  | "OTHER";

export type StorageCreationMode = "NONE" | "RAW_ART" | "AI_FULL_CREATIVE" | "RAW_VIDEO";

export interface StorageObjectItem {
  key: string;
  url: string;
  sizeBytes: number;
  lastModified: string | null;
  category: StorageObjectCategory;
  inUse: boolean;
  inUseReason: string | null;
  isPublishedPostMedia: boolean;
  postCreatedAt: string | null;
  creationMode?: StorageCreationMode | null;
  inRepostPool?: boolean;
}

export interface CompanyStorageSummary {
  mode: "platform" | "custom";
  usedBytes: number;
  limitBytes: number;
  planStorageMb: number;
  extraStorageMb: number;
  totalLimitMb: number;
  extraPricePerGbBrl: number;
  percentUsed: number;
  overLimit: boolean;
  warning95: boolean;
  fileCount: number;
  byCategory: Record<StorageObjectCategory, { count: number; bytes: number }>;
}

export interface UserAccount {
  id: string;
  company_id: string | null;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  last_login_at?: string | null;
  created_at: string;
}

export type BrandCardLayout =
  | "classic_luminous"
  | "split_dual_photo"
  | "editorial_full_photo";

export interface BrandSettings {
  company_id: string;
  theme_preset: string;
  card_layout?: BrandCardLayout;
  footer_name: string;
  subtitle_default: string;
  cta_default: string;
  logo_url?: string | null;
  logo_dark_url?: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  bg_color: string;
  text_color: string;
}

export interface CompanyIntegrations {
  company_id: string;
  preferred_text_ai: AIProvider;
  preferred_image_ai: ImageAIProvider;
  gemini_key_enc?: string | null;
  openai_key_enc?: string | null;
  anthropic_key_enc?: string | null;
  meta_token_enc?: string | null;
  meta_token_expires_at?: string | null;
  ig_user_id?: string | null;
  fb_page_id?: string | null;
  r2_account_id?: string | null;
  r2_access_key_id_enc?: string | null;
  r2_secret_access_key_enc?: string | null;
  r2_bucket_name?: string | null;
  r2_public_url?: string | null;
  tiktok_token_enc?: string | null;
  tiktok_refresh_token_enc?: string | null;
  tiktok_expires_at?: string | null;
  tiktok_open_id?: string | null;
  tiktok_enabled: boolean;
  meta_webhook_enabled?: boolean;
  meta_app_secret_enc?: string | null;
  allow_image_ai_fallback?: boolean;
  ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
}

export interface CompanyIntegrationsPublic {
  company_id: string;
  preferred_text_ai: AIProvider;
  preferred_image_ai: ImageAIProvider;
  has_gemini_key: boolean;
  gemini_key_mask: string;
  has_openai_key: boolean;
  openai_key_mask: string;
  has_anthropic_key: boolean;
  anthropic_key_mask: string;
  has_meta_token: boolean;
  meta_token_mask: string;
  meta_token_expires_at: string | null;
  ig_user_id: string;
  fb_page_id: string;
  r2_account_id: string;
  has_r2_access_key: boolean;
  r2_access_key_mask: string;
  has_r2_secret_key: boolean;
  r2_secret_key_mask: string;
  r2_bucket_name: string;
  r2_public_url: string;
  using_global_r2_fallback: boolean;
  has_tiktok_token: boolean;
  tiktok_open_id: string;
  tiktok_enabled: boolean;
  meta_webhook_enabled?: boolean;
  has_meta_app_secret?: boolean;
  allow_image_ai_fallback: boolean;
  reels_renderer_ready?: boolean;
  ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
}

export interface TopicCategory {
  id: string;
  company_id: string;
  name: string;
  created_at: string;
}

export type TopicPhotoUsageMode = "MULTI_REFERENCE" | "SINGLE_QUEUE" | "NO_PHOTO";
export type TopicPhotoRole = "PRODUCT" | "BACKGROUND" | "MODEL" | "REFERENCE";
export type TopicRepostMode = "OFF" | "REPOST_ONLY" | "AFTER_POOL";
export type TopicRepostCaptionMode = "SAME" | "NEW_AI";
export type TopicRawArtQueueMode = "LOOP" | "PAUSE_WHEN_DONE";

export interface Topic {
  id: string;
  company_id: string;
  category_name?: string | null;
  title: string;
  niche_template: string;
  prompt_instructions: string;
  offer_price?: string | null;
  benefits_json: string[];
  post_format: PostFormat;
  slides_count: number;
  aspect_ratio: AspectRatio;
  approval_mode: ApprovalMode;
  ai_photo_mode: AIPhotoMode;
  ai_photo_prompt?: string | null;
  photo_usage_mode?: TopicPhotoUsageMode | null;
  preferred_text_ai?: AIProvider | null;
  preferred_text_model?: string | null;
  preferred_image_ai?: ImageAIProvider | null;
  preferred_image_model?: string | null;
  publish_to_stories?: boolean;
  publish_targets?: PublishTargets;
  schedule_days: number[];
  schedule_time: string;
  schedule_times?: string[];
  repost_mode?: TopicRepostMode;
  repost_target_pool?: number;
  repost_caption_mode?: TopicRepostCaptionMode;
  repost_min_days?: number;
  repost_cycle_reposts?: number;
  repost_cycle_new?: number;
  raw_art_queue_mode?: TopicRawArtQueueMode;
  raw_art_vision_caption?: boolean;
  is_active: boolean;
  last_posted_at?: string | null;
  created_at: string;
}

export interface TopicPhoto {
  id: string;
  topic_id: string;
  company_id: string;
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
  times_used: number;
  last_used_at?: string | null;
  created_at: string;
}

export interface GeneratedSlideContent {
  badge: string;
  title: string;
  body: string;
  highlight?: string;
}

export interface PostChannelOrganicMetrics {
  likes: number;
  comments: number;
  views?: number | null;
  reach?: number | null;
  saved?: number | null;
  shares?: number | null;
  permalink?: string | null;
  insights_available: boolean;
  error?: string | null;
}

export interface PostOrganicMetrics {
  ig?: PostChannelOrganicMetrics | null;
  fb?: PostChannelOrganicMetrics | null;
  total_likes: number;
  total_comments: number;
  total_views: number | null;
  total_reach: number | null;
  total_saved: number | null;
  total_shares: number | null;
  engagement_score: number;
  synced_at: string;
}

export interface PublishedMetaChannelIds {
  ig_feed?: string | null;
  ig_reels?: string | null;
  ig_stories?: string[];
  fb_feed?: string | null;
  fb_reels?: string | null;
  fb_stories?: string[];
}

export interface GeneratedContentPayload {
  tema_visual: string;
  headline_arte: string;
  subtitulo_arte: string;
  dor_vs_solucao: string;
  destaque_selo: string;
  beneficios: string[];
  slides: GeneratedSlideContent[];
  legenda: string;
  hashtags: string;
  original_photo_url?: string | null;
  enhanced_photo_url?: string | null;
  story_image_urls?: string[];
  publish_targets?: PublishTargets;
  image_provider_used?: string | null;
  video_url?: string | null;
  reels_audio_mood?: "none" | "energetic" | "calm" | "corporate" | null;
  organic_metrics?: PostOrganicMetrics | null;
  published_meta_ids?: PublishedMetaChannelIds;
  is_repost?: boolean;
  reposted_from_post_id?: string | null;
  exclude_from_repost?: boolean;
  is_raw_video?: boolean;
}

export interface PostHistoryItem {
  id: string;
  company_id: string;
  topic_id?: string | null;
  category_name?: string | null;
  topic_title?: string;
  ai_provider_used?: string | null;
  format: PostFormat;
  aspect_ratio: AspectRatio;
  slides_count: number;
  headline: string;
  content_json: GeneratedContentPayload;
  image_urls_json: string[];
  story_image_urls_json?: string[];
  publish_targets?: PublishTargets;
  organic_metrics?: PostOrganicMetrics | null;
  ig_post_id?: string | null;
  fb_post_id?: string | null;
  tiktok_post_id?: string | null;
  status: PostStatus;
  logs_json: string[];
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  company_id?: string | null;
  company_name?: string;
  user_id?: string | null;
  user_email?: string;
  action: string;
  details_json: Record<string, unknown>;
  created_at: string;
}

export type ImprovementTipStatus = "OPEN" | "COMPLETED";

export interface ImprovementTip {
  id: string;
  company_id: string;
  company_name: string;
  user_id?: string | null;
  user_name: string;
  user_email: string;
  message: string;
  status: ImprovementTipStatus;
  admin_reply?: string | null;
  completed_at?: string | null;
  client_seen_at?: string | null;
  created_at: string;
}

export type AdProvider = "META" | "TIKTOK";
export type AdChannel = "INSTAGRAM" | "FACEBOOK" | "TIKTOK";
export type MetaAdObjective =
  | "OUTCOME_TRAFFIC"
  | "OUTCOME_LEADS"
  | "OUTCOME_SALES"
  | "OUTCOME_ENGAGEMENT";
export type MetaAdBuyingType = "AUCTION" | "RESERVED";
export type MetaAdBudgetStrategy = "ADSET_BUDGET" | "CAMPAIGN_BUDGET";
export type MetaAdBidStrategy = "LOWEST_COST_WITHOUT_CAP" | "COST_CAP";
export type AdCampaignConversionType = "whatsapp_lead" | "pixel_purchase";
export type AdCampaignStatus =
  | "DRAFT"
  | "PAUSED"
  | "ACTIVE"
  | "ARCHIVED"
  | "ERROR";
export type AdDecisionVerdict = "ESCALAR" | "MANTER" | "PAUSAR";
export type AdInsightsWindow = "4d" | "7d" | "14d" | "30d";

export interface AdInsightsDailyPoint {
  date: string; // YYYY-MM-DD
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  ctr: number;
  cpc: number;
}

export interface AdInsightsWindowMetrics {
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  cpm: number;
  frequency: number;
  conversions: number;
  revenue?: number;
  cpl: number | null;
  cpa: number | null;
  roas: number | null;
}

export interface AdInsightsSnapshot {
  spend?: number;
  impressions?: number;
  clicks?: number;
  ctr?: number;
  cpc?: number;
  cpm?: number;
  frequency?: number;
  conversions?: number;
  revenue?: number;
  cpl?: number | null;
  cpa?: number | null;
  roas?: number | null;
  creative_fatigue?: boolean;
  /** Status efetivo reportado pela Meta Ads no anúncio (ex.: DISAPPROVED, WITH_ISSUES) */
  meta_effective_status?: string | null;
  windows?: Partial<Record<AdInsightsWindow, AdInsightsWindowMetrics>>;
  daily?: AdInsightsDailyPoint[];
  raw_actions?: Array<{ action_type: string; value: string }>;
  /** Resumo por Conjunto de Anúncios (AdSet) — somente no snapshot da campanha */
  adsets?: AdSetVerdictSummary[];
}

export interface AdSetVerdictSummary {
  meta_adset_id: string;
  name: string;
  status: AdCampaignStatus;
  ad_count: number;
  last_verdict: AdDecisionVerdict | null;
  last_verdict_reason: string | null;
  windows?: Partial<Record<AdInsightsWindow, AdInsightsWindowMetrics>>;
  spend?: number;
  impressions?: number;
  clicks?: number;
  conversions?: number;
}

export type AdsAIProviderPreference = "AUTO" | "GEMINI" | "OPENAI" | "CLAUDE";

export interface MetaBusinessPortfolioSummary {
  id: string;
  name: string;
  ad_account_count: number;
}

export interface AdAccountConfig {
  id: string;
  company_id: string;
  provider: AdProvider;
  ad_account_id: string;
  account_name: string;
  business_id?: string | null;
  business_name?: string | null;
  currency: string;
  account_status?: number | null;
  is_default: boolean;
  preferred_ai_provider?: AdsAIProviderPreference;
  cpa_maximo: number;
  roas_minimo: number;
  amostra_minima_cliques: number;
  link_destino_padrao?: string | null;
  localizacao_base: string;
  auto_pause_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreativePostInput {
  postId: string;
  headline?: string | null;
  primaryText?: string | null;
}

export interface AdCampaignAdRecord {
  id: string;
  campaign_id: string;
  company_id: string;
  post_id?: string | null;
  ad_name: string;
  headline: string;
  primary_text: string;
  image_url?: string | null;
  story_image_url?: string | null;
  source_story_id?: string | null;
  meta_creative_id?: string | null;
  meta_ad_id?: string | null;
  meta_adset_id?: string | null;
  adset_name?: string | null;
  status: AdCampaignStatus;
  last_verdict?: AdDecisionVerdict | null;
  last_verdict_reason?: string | null;
  last_insights_json: AdInsightsSnapshot;
  last_insights_at?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdCampaignGoalsConfig {
  ticket_medio?: number | null;
  tipo_conversao?: AdCampaignConversionType | null;
  leads_por_venda?: number | null;
  margem_trafego_percent?: number | null;
  cpa_maximo_custom?: number | null;
  roas_minimo_custom?: number | null;
  amostra_minima_cliques_custom?: number | null;
}

export interface AdCampaignRecord {
  id: string;
  company_id: string;
  post_id?: string | null;
  provider: AdProvider;
  channel: AdChannel;
  ad_account_id: string;
  ai_provider_preference?: AdsAIProviderPreference;
  name: string;
  user_prompt: string;
  buying_type?: MetaAdBuyingType;
  budget_strategy?: MetaAdBudgetStrategy;
  bid_strategy?: MetaAdBidStrategy;
  cost_cap_cents?: number | null;
  objective: string;
  optimization_goal: string;
  destination_type?: string | null;
  daily_budget_cents: number;
  currency: string;
  duration_days?: number | null;
  targeting_json: Record<string, unknown>;
  source_story_id?: string | null;
  meta_campaign_id?: string | null;
  meta_adset_id?: string | null;
  meta_creative_id?: string | null;
  meta_ad_id?: string | null;
  status: AdCampaignStatus;
  ticket_medio?: number | null;
  tipo_conversao?: AdCampaignConversionType | null;
  leads_por_venda?: number | null;
  margem_trafego_percent?: number | null;
  cpa_maximo_custom?: number | null;
  roas_minimo_custom?: number | null;
  amostra_minima_cliques_custom?: number | null;
  last_verdict?: AdDecisionVerdict | null;
  last_verdict_reason?: string | null;
  last_insights_json: AdInsightsSnapshot;
  last_insights_at?: string | null;
  error_message?: string | null;
  created_by_user_id?: string | null;
  created_at: string;
  updated_at: string;
  ads?: AdCampaignAdRecord[];
}

export interface AdGeoLocationSelection {
  label: string;
  type:
    | "country"
    | "region"
    | "city"
    | "neighborhood"
    | "subcity"
    | "zip"
    | "custom_pin";
  key?: string;
  country_code?: string;
  region?: string;
  latitude?: number;
  longitude?: number;
  radius_km?: number;
}

export interface ParsedCampaignPlan {
  name: string;
  buying_type?: MetaAdBuyingType;
  budget_strategy?: MetaAdBudgetStrategy;
  bid_strategy?: MetaAdBidStrategy;
  cost_cap_cents?: number | null;
  objective: MetaAdObjective;
  optimization_goal: string;
  destination_type: string | null;
  daily_budget_cents: number;
  duration_days: number | null;
  location_query: string;
  location_radius_km?: number | null;
  selected_location?: AdGeoLocationSelection | null;
  start_time?: string | null;
  end_time?: string | null;
  no_end_date?: boolean;
  age_min: number;
  age_max: number;
  genders: Array<1 | 2>;
  destination_url: string | null;
  welcome_greeting?: string | null;
  welcome_autofill?: string | null;
  pixel_id?: string | null;
  url_tags?: string | null;
  ticket_medio?: number | null;
  tipo_conversao?: AdCampaignConversionType | null;
  leads_por_venda?: number | null;
  margem_trafego_percent?: number | null;
  cpa_maximo_custom?: number | null;
  roas_minimo_custom?: number | null;
  amostra_minima_cliques_custom?: number | null;
  reasoning: string;
  audit_alerts?: Array<{
    severity: "error" | "warning" | "ok";
    title: string;
    detail: string;
  }>;
  parser_provider: string;
  ai_provider_preference?: AdsAIProviderPreference;
}

export interface AdsMetricsAIDiagnosis {
  generated_at: string;
  scope_label: string;
  campaign_id?: string | null;
  ad_account_id?: string | null;
  provider_used: string;
  requested_provider?: AdsAIProviderPreference;
  fallback_notice?: string | null;
  summary: string;
  highlights: string[];
  alerts: string[];
  next_actions: string[];
}

export interface AdsAdvisorReport {
  generated_at: string;
  budget_recommendations: Array<{
    campaign_id?: string;
    campaign_name?: string;
    action: "ESCALAR" | "PAUSAR" | "MANTER" | "REALOCAR";
    title: string;
    reason: string;
  }>;
  creative_hooks: Array<{
    angle: string;
    headline_suggestion: string;
    hook_text: string;
    based_on_post_id?: string | null;
  }>;
  provider_used: string;
  requested_provider?: AdsAIProviderPreference;
  fallback_notice?: string | null;
}

export interface AdAccountBillingInfo {
  ad_account_id: string;
  currency: string;
  is_prepay_account: boolean;
  balance_cents: number;
  amount_spent_cents: number;
  spend_cap_cents: number | null;
  available_balance_cents: number | null;
  funding_display: string | null;
  last_payment_at: string | null;
  last_payment_label: string | null;
  billing_error?: string | null;
}

export type CommentAutomationPlatform = "INSTAGRAM" | "FACEBOOK";
export type CommentAutomationMatchMode = "KEYWORDS" | "ANY";
export type CommentAutomationStatus = "SENT" | "ERROR" | "SKIPPED";

export interface CommentAutomationRule {
  id: string;
  company_id: string;
  topic_id: string | null;
  is_active: boolean;
  apply_instagram: boolean;
  apply_facebook: boolean;
  match_mode: CommentAutomationMatchMode;
  keywords_json: string[];
  dm_message: string;
  cta_url: string | null;
  cta_button_label: string;
  reply_public_enabled: boolean;
  public_reply_ig: string;
  public_reply_fb: string;
  created_at: string;
  updated_at: string;
}

export interface CommentAutomationLog {
  id: string;
  company_id: string;
  automation_id: string | null;
  topic_id: string | null;
  platform: CommentAutomationPlatform;
  post_external_id: string | null;
  comment_id: string;
  commenter_id: string | null;
  commenter_name: string | null;
  comment_text: string | null;
  matched_keyword: string | null;
  dm_status: CommentAutomationStatus;
  public_reply_status: CommentAutomationStatus;
  error_message: string | null;
  created_at: string;
}
