"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AdAccountBillingInfo,
  AdAccountConfig,
  AdCampaignAdRecord,
  AdCampaignRecord,
  AdChannel,
  AdGeoLocationSelection,
  AdInsightsWindow,
  AdProvider,
  AdsAIProviderPreference,
  AdsAdvisorReport,
  AdsMetricsAIDiagnosis,
  CreativePostInput,
  MetaAdBidStrategy,
  MetaAdBudgetStrategy,
  MetaAdBuyingType,
  MetaAdObjective,
  AdCampaignConversionType,
  ParsedCampaignPlan,
  PostHistoryItem,
  PostOrganicMetrics,
  Topic,
} from "@/lib/types";
import type { AIServiceKey, AIServicePreference } from "@/lib/ai-catalog";
import { canEditMetaAdSetStartTime } from "@/lib/ads-schedule-rules";
import { INTEGRATION_GUIDES } from "@/lib/integration-guides";
import { CampaignsReportCharts } from "./CampaignsReportCharts";
import { FloatingNoticeToast } from "./FloatingNoticeToast";
import { ImageLightboxModal } from "./ImageLightboxModal";
import { LocationPinMapModal } from "./LocationPinMapModal";
import { PdfGuideButton } from "./PdfGuideButton";
import { SearchableSelect } from "./SearchableSelect";
import {
  DoubleConfirmDeleteModal,
  DoubleConfirmRequest,
} from "./DoubleConfirmDeleteModal";
import {
  buildCampaignAdSetGroups,
  buildDateRangeList,
  buildPostCategoryOptions,
  buildPostFullPrimaryText,
  buildPostSpecificTopicOptions,
  buildTopicMetaMap,
  CampaignAdSetGroup,
  extractRangeMetrics,
  formatAdStatusBadgeLabel,
  formatMetaRejectionReasonPtBr,
  getEntityCardSurfaceClass,
  getEntityStatusBadgeClass,
  getLocalIsoDate,
  getPostCategoryKey,
  getPostSpecificTopicKey,
  getPostTopicDisplay,
  isAdRejected,
  resolveDateRangeMeta,
  verdictBadgeClass,
} from "@/lib/ads-report-helpers";

function TrashIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

function ZoomableCreativeThumb({
  images,
  title,
  onZoom,
  sizeClass = "h-12 w-12",
  roundedClass = "rounded-lg",
  badgeSizeClass = "h-4 w-4",
  iconSizeClass = "h-2.5 w-2.5",
}: {
  images: string[];
  title: string;
  onZoom: (payload: { images: string[]; title: string }) => void;
  sizeClass?: string;
  roundedClass?: string;
  badgeSizeClass?: string;
  iconSizeClass?: string;
}) {
  const firstImage = images[0];
  if (!firstImage) return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onZoom({ images, title });
      }}
      title="Ampliar foto"
      aria-label="Ampliar foto"
      className={`group relative ${sizeClass} shrink-0 cursor-zoom-in overflow-hidden ${roundedClass} border border-slate-200 bg-slate-100`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={firstImage}
        alt={title}
        className="h-full w-full object-cover transition group-hover:scale-105"
      />
      <span
        className={`pointer-events-none absolute bottom-0.5 right-0.5 flex ${badgeSizeClass} items-center justify-center rounded-full bg-slate-900/80 text-white shadow-sm transition group-hover:bg-indigo-600`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconSizeClass}
        >
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
          <line x1="11" y1="8" x2="11" y2="14" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      </span>
    </button>
  );
}

export function PostOrganicMetricsBar({
  metrics,
  isTopPerformer = false,
}: {
  metrics?: PostOrganicMetrics | null;
  isTopPerformer?: boolean;
}) {
  if (!metrics) {
    return (
      <p className="text-[10px] text-slate-400">
        Sem métricas orgânicas carregadas ainda.
      </p>
    );
  }

  const igBreakdown = metrics.ig
    ? `IG: ${metrics.ig.likes}❤️ ${metrics.ig.comments}💬${
        metrics.ig.views != null ? ` ${metrics.ig.views}👁️` : ""
      }`
    : "";
  const fbBreakdown = metrics.fb
    ? `FB: ${metrics.fb.likes}👍 ${metrics.fb.comments}💬${
        metrics.fb.views != null ? ` ${metrics.fb.views}👁️` : ""
      }`
    : "";
  const tooltip = [
    igBreakdown,
    fbBreakdown,
    `Sincronizado em ${new Date(metrics.synced_at).toLocaleString("pt-BR")}`,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      title={tooltip}
      className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold"
    >
      {isTopPerformer && metrics.engagement_score > 0 && (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
          🔥 Melhor Orgânico
        </span>
      )}
      {metrics.total_views !== null ? (
        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-indigo-800">
          👁️ {metrics.total_views.toLocaleString("pt-BR")}
        </span>
      ) : metrics.total_reach !== null ? (
        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-indigo-800">
          📣 {metrics.total_reach.toLocaleString("pt-BR")} alc.
        </span>
      ) : null}
      <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-rose-700">
        ❤️ {metrics.total_likes.toLocaleString("pt-BR")}
      </span>
      <span className="rounded-md bg-cyan-50 px-1.5 py-0.5 text-cyan-800">
        💬 {metrics.total_comments.toLocaleString("pt-BR")}
      </span>
      {metrics.total_saved !== null && metrics.total_saved > 0 && (
        <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-violet-800">
          🔖 {metrics.total_saved.toLocaleString("pt-BR")}
        </span>
      )}
      {metrics.total_shares !== null && metrics.total_shares > 0 && (
        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
          🔁 {metrics.total_shares.toLocaleString("pt-BR")}
        </span>
      )}
    </div>
  );
}

export function PostExternalLinks({
  companyId,
  post,
  onPermalinkResolved,
}: {
  companyId: string;
  post: PostHistoryItem;
  onPermalinkResolved?: (
    postId: string,
    organicMetrics?: PostOrganicMetrics | null
  ) => void;
}) {
  const [resolvingChannel, setResolvingChannel] = useState<
    "INSTAGRAM" | "FACEBOOK" | "TIKTOK" | null
  >(null);

  if (!post.ig_post_id && !post.fb_post_id && !post.tiktok_post_id) {
    return null;
  }

  const igPermalink = post.organic_metrics?.ig?.permalink?.trim() || null;
  const rawFbPermalink = post.organic_metrics?.fb?.permalink?.trim() || null;
  const isBrokenFb =
    !rawFbPermalink ||
    /\/\d+_\d+\/?$/.test(rawFbPermalink) ||
    /^https?:\/\/(?:www\.|m\.)?facebook\.com\/\d+\/posts\/\d+\/?$/i.test(
      rawFbPermalink
    ) ||
    /permalink\.php\?story_fbid=\d+&id=\d+/i.test(rawFbPermalink);
  const fbPermalink = isBrokenFb ? null : rawFbPermalink;
  const rawTikTok = post.tiktok_post_id?.trim() || "";
  const directTikTokHref = /^\d{15,}$/.test(rawTikTok)
    ? `https://www.tiktok.com/@/video/${rawTikTok}`
    : null;

  async function handleResolveAndOpen(
    channel: "INSTAGRAM" | "FACEBOOK" | "TIKTOK"
  ) {
    const popup =
      typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;
    setResolvingChannel(channel);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resolve_post_permalink",
          companyId,
          postId: post.id,
          channel,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Não foi possível abrir o post.");
      }
      if (data.organic_metrics) {
        onPermalinkResolved?.(
          post.id,
          data.organic_metrics as PostOrganicMetrics
        );
      }
      if (popup) {
        popup.location.href = data.url;
      } else if (typeof window !== "undefined") {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      if (popup) popup.close();
      if (typeof window !== "undefined") {
        window.alert(
          err instanceof Error
            ? err.message
            : "Erro ao abrir o post na rede social."
        );
      }
    } finally {
      setResolvingChannel(null);
    }
  }

  return (
    <>
      {post.ig_post_id &&
        (igPermalink ? (
          <a
            href={igPermalink}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir publicação no Instagram"
            className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1 text-[11px] font-bold text-pink-700 hover:bg-pink-100"
          >
            Instagram ↗
          </a>
        ) : (
          <button
            type="button"
            disabled={resolvingChannel !== null}
            onClick={() => void handleResolveAndOpen("INSTAGRAM")}
            title="Buscar link oficial e abrir publicação no Instagram"
            className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1 text-[11px] font-bold text-pink-700 hover:bg-pink-100 disabled:opacity-60"
          >
            {resolvingChannel === "INSTAGRAM" ? "Abrindo..." : "Instagram ↗"}
          </button>
        ))}

      {post.fb_post_id &&
        (fbPermalink ? (
          <a
            href={fbPermalink}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir publicação no Facebook"
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
          >
            Facebook ↗
          </a>
        ) : (
          <button
            type="button"
            disabled={resolvingChannel !== null}
            onClick={() => void handleResolveAndOpen("FACEBOOK")}
            title="Buscar link oficial e abrir publicação no Facebook"
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
          >
            {resolvingChannel === "FACEBOOK" ? "Abrindo..." : "Facebook ↗"}
          </button>
        ))}

      {post.tiktok_post_id &&
        (directTikTokHref ? (
          <a
            href={directTikTokHref}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir vídeo no TikTok"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-200"
          >
            TikTok ↗
          </a>
        ) : (
          <button
            type="button"
            disabled={resolvingChannel !== null}
            onClick={() => void handleResolveAndOpen("TIKTOK")}
            title="Abrir publicação no TikTok"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-200 disabled:opacity-60"
          >
            {resolvingChannel === "TIKTOK" ? "Abrindo..." : "TikTok ↗"}
          </button>
        ))}
    </>
  );
}

interface RemoteMetaBusiness {
  id: string;
  name: string;
  ad_account_count?: number;
}

interface RemoteMetaAdAccount {
  id: string;
  name: string;
  currency: string;
  account_status: number;
  business_id?: string | null;
  business_name: string | null;
  ownership_type?: "OWNED" | "CLIENT" | "PERSONAL";
  is_active: boolean;
  promotable_page_ids?: string[];
  matches_company_page?: boolean;
  page_match_reason?: string;
}

function formatAccountDisplayLabel(acc: {
  account_name?: string | null;
  ad_account_id: string;
  business_name?: string | null;
}): string {
  const baseName = acc.account_name?.trim() || acc.ad_account_id;
  if (acc.business_name?.trim()) {
    return `${acc.business_name.trim()} › ${baseName}`;
  }
  return baseName;
}

interface AdsPermissionsState {
  has_ads_management: boolean;
  has_ads_read: boolean;
  has_business_management: boolean;
  granted: string[];
}

interface AdsDashboardStateResponse {
  has_meta_token: boolean;
  has_ig_user_id: boolean;
  has_fb_page_id: boolean;
  fb_page_id?: string | null;
  available_ai_providers?: {
    gemini: boolean;
    openai: boolean;
    claude: boolean;
  };
  ai_service_preferences?: Partial<Record<AIServiceKey, AIServicePreference>>;
  tiktok_ads_enabled: boolean;
  tiktok_ads_status_label: string;
  ad_accounts: AdAccountConfig[];
  default_ad_account: AdAccountConfig | null;
  campaigns: AdCampaignRecord[];
}

function formatAIProviderLabel(pref?: AdsAIProviderPreference | null): string {
  switch (pref) {
    case "GEMINI":
      return "Google Gemini";
    case "OPENAI":
      return "OpenAI (GPT)";
    case "CLAUDE":
      return "Anthropic Claude";
    default:
      return "Padrão das Integrações (Automático)";
  }
}

function formatMoney(value: number | null | undefined, currency = "BRL"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const prefix = currency.toUpperCase() === "USD" ? "US$" : "R$";
  return `${prefix} ${Number(value).toFixed(2).replace(".", ",")}`;
}

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function stripAdAccountPrefix(accountId: string): string {
  return accountId.trim().replace(/^act_/i, "");
}

function shouldShowLocationRadius(
  locationInput: string,
  selectedLocation: AdGeoLocationSelection | null
): boolean {
  if (selectedLocation) {
    return (
      selectedLocation.type === "city" ||
      selectedLocation.type === "custom_pin"
    );
  }
  const clean = locationInput.trim();
  if (!clean) return false;
  return !/^(?:bra[sz]il(?:\s*\(todo o brasil\))?|todo\s+o\s+brasil|br)$/i.test(
    clean
  );
}

function buildCampaignAdLink(cmp: AdCampaignRecord): {
  label: string;
  url: string;
  className: string;
  title: string;
} | null {
  const cleanAct = stripAdAccountPrefix(cmp.ad_account_id || "");
  if (!cleanAct) return null;

  if (cmp.provider === "META") {
    const adCount = cmp.ads?.length || 0;
    const url =
      adCount > 1 && cmp.meta_campaign_id && cmp.meta_adset_id
        ? `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${encodeURIComponent(
            cleanAct
          )}&selected_campaign_ids=${encodeURIComponent(
            cmp.meta_campaign_id
          )}&selected_adset_ids=${encodeURIComponent(cmp.meta_adset_id)}`
        : cmp.meta_campaign_id && cmp.meta_ad_id
        ? `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${encodeURIComponent(
            cleanAct
          )}&selected_campaign_ids=${encodeURIComponent(
            cmp.meta_campaign_id
          )}&selected_ad_ids=${encodeURIComponent(cmp.meta_ad_id)}`
        : cmp.meta_campaign_id
        ? `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(
            cleanAct
          )}&selected_campaign_ids=${encodeURIComponent(cmp.meta_campaign_id)}`
        : `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(
            cleanAct
          )}`;

    return {
      label: adCount > 1 ? `Ver Anúncios (${adCount}) ↗` : "Ver Anúncio ↗",
      url,
      className:
        "inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100",
      title: `Abrir anúncio(s) na conta ${cmp.ad_account_id} do Gerenciador de Anúncios da Meta`,
    };
  }

  if (cmp.provider === "TIKTOK") {
    return {
      label: "Ver Anúncio ↗",
      url: `https://ads.tiktok.com/i18n/perf/campaign?aadvid=${encodeURIComponent(
        cleanAct
      )}`,
      className:
        "inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-200",
      title: `Abrir anúncio no TikTok Ads Manager (Conta ${cmp.ad_account_id})`,
    };
  }

  return null;
}

interface SelectedCreativeDraft {
  post: PostHistoryItem;
  headline: string;
  primaryText: string;
  editing: boolean;
}

const METRICS_CALCULATOR_XLSX_URL =
  "https://docs.google.com/spreadsheets/d/16bA1RjlGXmXijM6ljMMt6hq9Vt2majMa/export?format=xlsx";

const META_FIELD_DESCRIPTIONS = {
  buying_type:
    "Define como você paga e disputa espaço nos anúncios. Leilão (padrão recomendado) disputa entregas em tempo real com custo otimizado e liberdade para pausar ou alterar verba. Reserva permite comprar alcance e frequência previsíveis com antecedência (disponível apenas em contas elegíveis pela Meta).",
  objective:
    "Informa à inteligência da Meta qual resultado você espera. Engajamento (padrão) gera conversas no WhatsApp/Direct mais rápido sem depender de eventos avançados de CRM; Leads foca em cadastros/contatos qualificados; Tráfego leva cliques para o seu link; Vendas otimiza conversões no Pixel.",
  budget_strategy:
    "Define onde a verba é controlada. Com Orçamento do conjunto (ABO — padrão), você controla o valor diário direto neste público. Com Orçamento da campanha Advantage+ (CBO), o orçamento fica na campanha e a Meta distribui automaticamente entre conjuntos.",
  daily_budget:
    "Média que você aceita investir por dia na conta selecionada. A Meta pode gastar até 25% acima em dias de maior oportunidade, respeitando a média semanal (~7x esse valor) e o mínimo exigido pela moeda da conta.",
  destination_type:
    "Canal para onde o cliente vai ao clicar no anúncio. WhatsApp (padrão) abre conversa no WhatsApp Business conectado à Página; Direct e Messenger abrem o chat na rede; Site/Link direciona para sua URL; Na própria publicação foca em curtidas, comentários e engajamento.",
  bid_strategy:
    "Define como a Meta dá lances no leilão pelos seus resultados. Volume Máximo (padrão recomendado) deixa a Meta buscar o maior número de conversas/conversões dentro do orçamento diário sem travar a entrega, enquanto o Piloto Automático monitora e pausa anúncios fora da meta. Limite de Custo (Cost Cap) envia um teto de custo direto no leilão da Meta; use apenas se já conhece o CPA real do seu nicho, pois um valor muito baixo pode travar a entrega.",
  ticket_medio:
    "Valor médio que você fatura em 1 venda deste produto ou serviço. Para planos mensais ou assinaturas, prefira informar o valor acumulado dos primeiros meses (LTV, ex.: 6 meses de mensalidade). Este campo serve apenas para calcular automaticamente o Campo 5 (CPA Máximo); se ficar vazio, o sistema usa o padrão salvo na conta.",
  canal_fechamento:
    "Indica onde a venda é concluída para ajustar o cálculo do CPA Máximo. Em WhatsApp / Lead, o cliente conversa antes de comprar e o cálculo divide o teto pelo número de leads necessários para 1 venda. Em Site / Pixel Compra, a compra acontece direto no site rastreado pelo Meta Pixel.",
  leads_por_venda:
    "Quantas conversas ou leads no WhatsApp você precisa atender, em média, para fechar 1 venda (ex.: 6 significa 1 venda a cada 6 conversas). Usado apenas junto com o Ticket Médio para calcular automaticamente o CPA Máximo (Campo 5).",
  teto_gasto_percent:
    "Porcentagem máxima do valor da venda que você aceita investir em anúncios (ex.: 15% de R$ 900 = R$ 135 por venda). Usado apenas com o Ticket Médio na fórmula automática do CPA Máximo (Campo 5); em Site / Pixel também sugere o ROAS Mínimo.",
  cpa_maximo:
    "Valor máximo que você aceita pagar por conversa, lead ou compra. Você pode digitar direto aqui ignorando os campos 1 a 4. O Piloto Automático usa esse número como Stop-Loss mesmo antes das 48h (pausa ao atingir 2× sem conversão ou 3× com CPA acima de 1,5×). No modo Volume Máximo, a Meta não trava o leilão por este valor.",
  roas_minimo:
    "Retorno mínimo desejado sobre o valor investido em anúncios (ex.: 4x significa R$ 4 em vendas rastreadas no Pixel para cada R$ 1 gasto). Usado pelo Piloto Automático após 48h quando há valor de venda rastreado pelo Pixel.",
  amostra_minima_cliques:
    "Quantidade mínima de cliques que o anúncio precisa acumular após 48h antes de o Piloto Automático decidir escalar verba ou pausar por desempenho normal, evitando decisões precipitadas com poucos dados. O Stop-Loss de emergência continua valendo mesmo antes desse volume.",
};

function ExpandableMetaHint({ description }: { description: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:underline"
      >
        <span>{open ? "▾ Encolher descrição Meta" : "▸ Estender descrição Meta"}</span>
      </button>
      {open && (
        <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-600">
          {description}
        </p>
      )}
    </div>
  );
}

function resolveOptimizationGoalForForm(
  objective: MetaAdObjective,
  destinationType: string
): string {
  if (
    destinationType === "WHATSAPP" ||
    destinationType === "INSTAGRAM_DIRECT" ||
    destinationType === "MESSENGER"
  ) {
    return "CONVERSATIONS";
  }
  if (destinationType === "ON_AD") {
    return objective === "OUTCOME_LEADS" ? "LEAD_GENERATION" : "POST_ENGAGEMENT";
  }
  if (objective === "OUTCOME_SALES") return "OFFSITE_CONVERSIONS";
  if (objective === "OUTCOME_LEADS") return "LEAD_GENERATION";
  if (objective === "OUTCOME_ENGAGEMENT") return "POST_ENGAGEMENT";
  return "LINK_CLICKS";
}

function computeAutoCpaMax(params: {
  ticket: number;
  tipoConversao: AdCampaignConversionType;
  leadsPorVenda: number;
  margemPercent: number;
}): { cpa: number; roas: number | null } {
  const ticket = Number.isFinite(params.ticket) && params.ticket > 0 ? params.ticket : 0;
  const margem =
    Number.isFinite(params.margemPercent) && params.margemPercent > 0
      ? params.margemPercent
      : params.tipoConversao === "whatsapp_lead"
        ? 15
        : 25;
  const leads =
    Number.isFinite(params.leadsPorVenda) && params.leadsPorVenda >= 1
      ? Math.round(params.leadsPorVenda)
      : 8;
  if (ticket <= 0) return { cpa: 0, roas: null };
  if (params.tipoConversao === "whatsapp_lead") {
    const cpa = Number(Math.max(1.5, (ticket * (margem / 100)) / leads).toFixed(2));
    return { cpa, roas: null };
  }
  const cpa = Number((ticket * (margem / 100)).toFixed(2));
  const roas = Number((100 / Math.max(1, margem)).toFixed(1));
  return { cpa, roas };
}

function CampaignGoalFieldsPanel({
  ticketInput,
  setTicketInput,
  tipoConversao,
  onChangeTipoConversao,
  leadsPorVendaInput,
  setLeadsPorVendaInput,
  margemPercentInput,
  setMargemPercentInput,
  cpaMaxInput,
  setCpaMaxInput,
  roasMinInput,
  setRoasMinInput,
  minClicksInput,
  setMinClicksInput,
  currency = "BRL",
}: {
  ticketInput: string;
  setTicketInput: (v: string) => void;
  tipoConversao: AdCampaignConversionType;
  onChangeTipoConversao: (next: AdCampaignConversionType) => void;
  leadsPorVendaInput: string;
  setLeadsPorVendaInput: (v: string) => void;
  margemPercentInput: string;
  setMargemPercentInput: (v: string) => void;
  cpaMaxInput: string;
  setCpaMaxInput: (v: string) => void;
  roasMinInput: string;
  setRoasMinInput: (v: string) => void;
  minClicksInput: string;
  setMinClicksInput: (v: string) => void;
  currency?: string;
}) {
  const recalcFromInputs = (
    nextTicketStr: string,
    nextTipo: AdCampaignConversionType,
    nextLeadsStr: string,
    nextMargemStr: string
  ) => {
    const t = Number(nextTicketStr.replace(",", "."));
    const l = Math.max(1, Math.round(Number(nextLeadsStr) || 8));
    const m = Number(nextMargemStr.replace(",", ".")) || (nextTipo === "whatsapp_lead" ? 15 : 25);
    if (!Number.isFinite(t) || t <= 0) return;
    const calc = computeAutoCpaMax({
      ticket: t,
      tipoConversao: nextTipo,
      leadsPorVenda: l,
      margemPercent: m,
    });
    if (calc.cpa > 0) setCpaMaxInput(calc.cpa.toFixed(2));
    if (calc.roas !== null) setRoasMinInput(calc.roas.toFixed(1));
  };

  const parsedCpa = Number(cpaMaxInput.replace(",", "."));
  const validCpa = Number.isFinite(parsedCpa) && parsedCpa > 0 ? parsedCpa : 0;

  return (
    <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold text-slate-900">
            Metas e Proteção de Lucro desta Campanha
          </p>
          <p className="text-[10px] text-slate-600">
            Defina as metas individuais desta campanha (cada produto/ticket tem
            seu próprio CPA, ROAS e amostra).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={METRICS_CALCULATOR_XLSX_URL}
            target="_blank"
            rel="noopener noreferrer"
            download="Calculadora-de-Metricas-PilotFlow.xlsx"
            title="Baixar planilha Calculadora de Métricas (.xlsx)"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
          >
            Baixar Calculadora (.xlsx) ⬇
          </a>
          {validCpa > 0 && (
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
              CPA Máx: {formatMoney(validCpa, currency)}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            1. Ticket Médio do Produto ({currency})
          </label>
          <input
            type="number"
            step="0.01"
            min={0}
            value={ticketInput}
            onChange={(e) => {
              const v = e.target.value;
              setTicketInput(v);
              recalcFromInputs(v, tipoConversao, leadsPorVendaInput, margemPercentInput);
            }}
            placeholder="Ex: 1499.00 ou 69.90 (opcional)"
            className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
          />
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.ticket_medio} />
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            2. Canal de Fechamento
          </label>
          <select
            value={tipoConversao}
            onChange={(e) => {
              const nextTipo = e.target.value as AdCampaignConversionType;
              const nextMargem = nextTipo === "whatsapp_lead" ? "15" : "25";
              onChangeTipoConversao(nextTipo);
              setMargemPercentInput(nextMargem);
              recalcFromInputs(ticketInput, nextTipo, leadsPorVendaInput, nextMargem);
            }}
            className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
          >
            <option value="whatsapp_lead">WhatsApp / Lead</option>
            <option value="pixel_purchase">Site / Pixel Compra</option>
          </select>
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.canal_fechamento} />
        </div>

        {tipoConversao === "whatsapp_lead" && (
          <div>
            <label className="block text-[10px] font-bold text-slate-700">
              3. Leads para 1 Venda
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={leadsPorVendaInput}
              onChange={(e) => {
                const v = e.target.value;
                setLeadsPorVendaInput(v);
                recalcFromInputs(ticketInput, tipoConversao, v, margemPercentInput);
              }}
              className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
            />
            <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.leads_por_venda} />
          </div>
        )}

        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            {tipoConversao === "whatsapp_lead" ? "4." : "3."} Teto de Gasto com Anúncios (%)
          </label>
          <input
            type="number"
            step="0.5"
            min={1}
            max={100}
            value={margemPercentInput}
            onChange={(e) => {
              const v = e.target.value;
              setMargemPercentInput(v);
              recalcFromInputs(ticketInput, tipoConversao, leadsPorVendaInput, v);
            }}
            className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
          />
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.teto_gasto_percent} />
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            {tipoConversao === "whatsapp_lead" ? "5." : "4."} CPA Máximo Aceitável ({currency}) — editável
          </label>
          <input
            type="number"
            step="0.01"
            min={0}
            value={cpaMaxInput}
            onChange={(e) => setCpaMaxInput(e.target.value)}
            placeholder="Auto-calculado ou manual"
            className="mt-0.5 w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-extrabold text-indigo-900 outline-none focus:border-indigo-500"
          />
          <span className="mt-0.5 block text-[10px] leading-snug text-slate-600">
            Meta de Stop-Loss do Piloto Automático (atua antes e depois de
            48h). No padrão Volume Máximo, a Meta não trava o leilão por esse
            valor.
          </span>
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.cpa_maximo} />
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            {tipoConversao === "whatsapp_lead" ? "6." : "5."} ROAS Mínimo Desejado (x)
          </label>
          <input
            type="number"
            step="0.1"
            min={0}
            value={roasMinInput}
            onChange={(e) => setRoasMinInput(e.target.value)}
            placeholder="2"
            className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
          />
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.roas_minimo} />
        </div>

        <div>
          <label className="block text-[10px] font-bold text-slate-700">
            {tipoConversao === "whatsapp_lead" ? "7." : "6."} Amostra Mínima (Cliques)
          </label>
          <input
            type="number"
            min={5}
            max={5000}
            value={minClicksInput}
            onChange={(e) => setMinClicksInput(e.target.value)}
            className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
          />
          <ExpandableMetaHint description={META_FIELD_DESCRIPTIONS.amostra_minima_cliques} />
        </div>
      </div>

      {validCpa > 0 && (
        <div className="space-y-1.5">
          <p className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-950">
            Regra ativa (Stop-Loss mesmo antes das 48h): pausa automaticamente se
            gastar <strong>{formatMoney(validCpa * 2, currency)}</strong> sem
            conversão, <strong>{formatMoney(validCpa * 3, currency)}</strong>{" "}
            com CPA acima de{" "}
            <strong>{formatMoney(validCpa * 1.5, currency)}</strong>, ou se
            bater 100% do orçamento diário hoje com{" "}
            <strong>0 conversões hoje</strong>.
          </p>
          {tipoConversao === "whatsapp_lead" && validCpa <= 3 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-900">
              Atenção: CPA de {formatMoney(validCpa, currency)} é baixo para conversas no WhatsApp (custo médio costuma variar entre R$ 4 e R$ 15). Para ticket baixo, avalie usar o LTV/recorrência no Ticket ou canal Site/Pixel.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function BoostCampaignModal({
  companyId,
  post,
  availablePosts = [],
  adAccounts,
  defaultAccountId,
  fbPageId = null,
  onClose,
  onCreated,
  onOpenAccountSetup,
}: {
  companyId: string;
  post: PostHistoryItem;
  availablePosts?: PostHistoryItem[];
  adAccounts: AdAccountConfig[];
  defaultAccountId?: string | null;
  fbPageId?: string | null;
  onClose: () => void;
  onCreated: (campaign: AdCampaignRecord) => void;
  onOpenAccountSetup: () => void;
}) {
  const channel: AdChannel = "FACEBOOK";
  const [selectedCreatives, setSelectedCreatives] = useState<
    SelectedCreativeDraft[]
  >(() => [
    {
      post,
      headline: post.headline || "",
      primaryText: buildPostFullPrimaryText(post),
      editing: false,
    },
  ]);
  const [showPostPicker, setShowPostPicker] = useState(false);
  const [deleteConfirmRequest, setDeleteConfirmRequest] =
    useState<DoubleConfirmRequest | null>(null);
  const [accountBillingMap, setAccountBillingMap] = useState<
    Record<string, AdAccountBillingInfo>
  >({});
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    title?: string;
  } | null>(null);

  const hasAnyStoryImage = selectedCreatives.some((c) =>
    Boolean(
      c.post.story_image_urls_json?.[0] ||
        c.post.content_json?.story_image_urls?.[0]
    )
  );
  const candidatePosts = availablePosts.filter(
    (p) =>
      p.status === "PUBLISHED" &&
      (Boolean(p.fb_post_id) ||
        Boolean(p.ig_post_id) ||
        Boolean(p.image_urls_json?.[0]))
  );
  const initialAccId =
    defaultAccountId ||
    adAccounts.find((a) => a.is_default)?.ad_account_id ||
    adAccounts[0]?.ad_account_id ||
    "";
  const initialAccObj =
    adAccounts.find((a) => a.ad_account_id === initialAccId) || adAccounts[0];
  const [selectedBmId, setSelectedBmId] = useState<string>(
    initialAccObj?.business_id || "ALL"
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    initialAccId
  );
  const [buyingType, setBuyingType] = useState<MetaAdBuyingType>("AUCTION");
  const [objectiveInput, setObjectiveInput] =
    useState<MetaAdObjective>("OUTCOME_ENGAGEMENT");
  const [budgetStrategy, setBudgetStrategy] =
    useState<MetaAdBudgetStrategy>("ADSET_BUDGET");
  const [bidStrategy, setBidStrategy] = useState<MetaAdBidStrategy>(
    "LOWEST_COST_WITHOUT_CAP"
  );
  const [costCapReais, setCostCapReais] = useState("");
  const [destinationTypeInput, setDestinationTypeInput] =
    useState<string>("WHATSAPP");
  const [ticketInput, setTicketInput] = useState("");
  const [tipoConversao, setTipoConversao] =
    useState<AdCampaignConversionType>("whatsapp_lead");
  const [leadsPorVendaInput, setLeadsPorVendaInput] = useState("8");
  const [margemPercentInput, setMargemPercentInput] = useState("15");
  const [cpaMaxInput, setCpaMaxInput] = useState("");
  const [roasMinInput, setRoasMinInput] = useState("2");
  const [minClicksInput, setMinClicksInput] = useState("25");
  const [plan, setPlan] = useState<ParsedCampaignPlan | null>(null);
  const [campaignNameInput, setCampaignNameInput] = useState("");
  const [budgetReaisInput, setBudgetReaisInput] = useState("30.00");
  const [ageMinInput, setAgeMinInput] = useState("22");
  const [ageMaxInput, setAgeMaxInput] = useState("55");
  const [genderFilter, setGenderFilter] = useState<"ALL" | "WOMEN" | "MEN">(
    "ALL"
  );
  const ageTouchedRef = useRef(false);
  const genderTouchedRef = useRef(false);
  const [welcomeGreeting, setWelcomeGreeting] = useState("");
  const [welcomeAutofill, setWelcomeAutofill] = useState(
    'Olá! Vi o anúncio de "{{anuncio}}", tenho interesse e preciso de mais informações.'
  );
  const [availablePixels, setAvailablePixels] = useState<
    Array<{ id: string; name: string; is_unavailable: boolean }>
  >([]);
  const [selectedPixelId, setSelectedPixelId] = useState("");
  const [urlTags, setUrlTags] = useState(
    "utm_source=meta_ads&utm_medium=cpc&utm_campaign={{campaign.name}}&utm_content={{ad.name}}"
  );
  const [loadingStep, setLoadingStep] = useState<"idle" | "preview" | "create">(
    "idle"
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedAccount =
    adAccounts.find((a) => a.ad_account_id === selectedAccountId) || null;
  const currency = selectedAccount?.currency || "BRL";
  const [destinationUrlInput, setDestinationUrlInput] = useState("");
  const [locationInput, setLocationInput] = useState(
    selectedAccount?.localizacao_base || "Brasil"
  );
  const [locationRadiusKm, setLocationRadiusKm] = useState("20");
  const [selectedLocation, setSelectedLocation] =
    useState<AdGeoLocationSelection | null>(null);
  const [geoResults, setGeoResults] = useState<AdGeoLocationSelection[]>([]);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const locationTouchedRef = useRef(false);
  const [startDateTimeInput, setStartDateTimeInput] = useState("");
  const [noEndDate, setNoEndDate] = useState(true);
  const [endDateTimeInput, setEndDateTimeInput] = useState("");
  const scheduleTouchedRef = useRef(false);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedAccount?.localizacao_base && !locationTouchedRef.current) {
      setLocationInput(selectedAccount.localizacao_base);
    }
  }, [
    selectedAccount?.ad_account_id,
    selectedAccount?.localizacao_base,
  ]);

  useEffect(() => {
    if (!selectedAccountId) {
      setAvailablePixels([]);
      return;
    }
    let cancelled = false;
    fetch("/api/ads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "list_ad_pixels",
        companyId,
        adAccountId: selectedAccountId,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled || !Array.isArray(data.pixels)) return;
        const list = data.pixels as Array<{
          id: string;
          name: string;
          is_unavailable: boolean;
        }>;
        setAvailablePixels(list);
        const activeOnes = list.filter((px) => !px.is_unavailable);
        if (activeOnes.length === 1) {
          setSelectedPixelId((prev) => prev || activeOnes[0].id);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [companyId, selectedAccountId]);

  function buildDynamicBoostPrompt(): string {
    const budgetVal = Number(budgetReaisInput.replace(",", ".")) || 30;
    const destLabel =
      destinationTypeInput === "WHATSAPP"
        ? "WhatsApp / Conversas"
        : destinationTypeInput === "WEBSITE"
          ? "Site / Link"
          : "Engajamento na publicação";
    const genderLabel =
      genderFilter === "WOMEN"
        ? "somente mulheres"
        : genderFilter === "MEN"
          ? "somente homens"
          : "todos os gêneros";
    const locLabel = selectedLocation?.label || locationInput.trim() || "Brasil";
    const schedLabel = noEndDate
      ? "campanha contínua (sem data de término)"
      : endDateTimeInput.trim()
        ? `com término em ${new Date(endDateTimeInput).toLocaleDateString("pt-BR")}`
        : "com agendamento personalizado";
    const creativesNames = selectedCreatives
      .map((c, idx) => `#${idx + 1} "${(c.headline || c.post.headline).slice(0, 60)}"`)
      .join(", ");

    const parsedCpaNum = Number(cpaMaxInput.replace(",", "."));
    const parsedTicketNum = Number(ticketInput.replace(",", "."));
    const goalSummary =
      Number.isFinite(parsedCpaNum) && parsedCpaNum > 0
        ? `, meta de CPA máximo ${currency} ${parsedCpaNum.toFixed(2)}`
        : Number.isFinite(parsedTicketNum) && parsedTicketNum > 0
          ? `, ticket médio ${currency} ${parsedTicketNum.toFixed(2)}`
          : "";

    return `Campanha com ${selectedCreatives.length} criativo(s) (${creativesNames}), objetivo ${objectiveInput} (${destLabel}), orçamento de ${currency} ${budgetVal.toFixed(2)}/dia, ${schedLabel}, localização ${locLabel}, idade ${ageMinInput} a ${ageMaxInput} anos, público ${genderLabel}${goalSummary}.`;
  }

  async function handlePreviewPlan() {
    setLoadingStep("preview");
    setErrorMsg(null);
    try {
      const effectivePrompt = buildDynamicBoostPrompt();
      const creativesPayload: CreativePostInput[] = selectedCreatives.map(
        (item) => ({
          postId: item.post.id,
          headline: item.headline.trim() || null,
          primaryText: item.primaryText.trim() || null,
        })
      );
      const parsedBudget = Number(budgetReaisInput.replace(",", "."));
      const parsedTicket = Number(ticketInput.replace(",", "."));
      const parsedLeads = Math.max(1, Math.round(Number(leadsPorVendaInput) || 8));
      const parsedMargem = Number(margemPercentInput.replace(",", "."));
      const parsedCpaCustom = Number(cpaMaxInput.replace(",", "."));
      const parsedMinClicks = Math.max(
        5,
        Math.round(Number(minClicksInput) || 25)
      );
      const effectiveCpa =
        Number.isFinite(parsedCpaCustom) && parsedCpaCustom > 0
          ? parsedCpaCustom
          : Number.isFinite(parsedTicket) && parsedTicket > 0
            ? (() => {
                const maxPerSale =
                  parsedTicket *
                  ((Number.isFinite(parsedMargem) && parsedMargem > 0
                    ? parsedMargem
                    : 15) /
                    100);
                return Number(
                  (tipoConversao === "whatsapp_lead"
                    ? maxPerSale / parsedLeads
                    : maxPerSale
                  ).toFixed(2)
                );
              })()
            : null;
      const parsedMinAge = Math.max(
        18,
        Math.min(65, Math.round(Number(ageMinInput) || 22))
      );
      const parsedMaxAge = Math.max(
        parsedMinAge,
        Math.min(65, Math.round(Number(ageMaxInput) || 55))
      );
      const genders: Array<1 | 2> =
        genderFilter === "WOMEN" ? [2] : genderFilter === "MEN" ? [1] : [];
      const cleanDestType =
        destinationTypeInput === "ON_AD" ? null : destinationTypeInput || null;
      const computedOptGoal = resolveOptimizationGoalForForm(
        objectiveInput,
        destinationTypeInput
      );

      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview_campaign",
          companyId,
          postId: selectedCreatives[0]?.post.id || post.id,
          creatives: creativesPayload,
          channel,
          userPrompt: effectivePrompt,
          adAccountId: selectedAccountId || null,
          aiProvider: "AUTO",
          currentConfig: {
            objective: objectiveInput,
            destination_type: cleanDestType,
            optimization_goal: computedOptGoal,
            daily_budget_cents:
              Number.isFinite(parsedBudget) && parsedBudget > 0
                ? Math.round(parsedBudget * 100)
                : 3000,
            age_min: parsedMinAge,
            age_max: parsedMaxAge,
            genders,
            location_query:
              selectedLocation?.label || locationInput.trim() || "Brasil",
            no_end_date: noEndDate,
            destination_url: destinationUrlInput.trim() || null,
            pixel_id: selectedPixelId.trim() || null,
            tipo_conversao: tipoConversao,
            ticket_medio:
              Number.isFinite(parsedTicket) && parsedTicket > 0
                ? parsedTicket
                : null,
            cpa_maximo_custom: effectiveCpa,
            amostra_minima_cliques_custom: parsedMinClicks,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Falha ao analisar comando com IA.");
      }
      const nextPlan = data.plan as ParsedCampaignPlan;

      setPlan(nextPlan);
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          previewBoxRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao gerar prévia.");
    } finally {
      setLoadingStep("idle");
    }
  }

  async function handleSearchGeoLocations() {
    const q = locationInput.trim();
    if (!q) return;
    setSearchingGeo(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search_geo_locations",
          companyId,
          query: q,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao buscar localizações.");
      }
      setGeoResults((data.locations || []) as AdGeoLocationSelection[]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao buscar localizações."
      );
    } finally {
      setSearchingGeo(false);
    }
  }

  async function handleCreateCampaign() {
    setLoadingStep("create");
    setErrorMsg(null);
    try {
      const parsedBudget = Number(budgetReaisInput.replace(",", "."));
      const cleanDest = destinationUrlInput.trim() || null;
      if (destinationTypeInput === "WEBSITE") {
        if (!cleanDest) {
          throw new Error(
            "Informe a URL do site de destino (ex.: https://seusite.com.br) para campanhas de Site / Link Externo."
          );
        }
        if (/wa\.me|whatsapp\.com/i.test(cleanDest)) {
          throw new Error(
            "Você selecionou Site / Link Externo, mas informou um link de WhatsApp. Troque pela URL do site ou altere o Destino para WhatsApp."
          );
        }
      }
      const parsedMinAge = Math.max(
        18,
        Math.min(65, Math.round(Number(ageMinInput) || 22))
      );
      const parsedMaxAge = Math.max(
        parsedMinAge,
        Math.min(65, Math.round(Number(ageMaxInput) || 55))
      );
      const genders: Array<1 | 2> =
        genderFilter === "WOMEN" ? [2] : genderFilter === "MEN" ? [1] : [];

      const parsedRadius = Math.max(
        1,
        Math.min(80, Math.round(Number(locationRadiusKm) || 20))
      );
      const startIso = startDateTimeInput.trim()
        ? new Date(startDateTimeInput).toISOString()
        : null;
      const endIso =
        !noEndDate && endDateTimeInput.trim()
          ? new Date(endDateTimeInput).toISOString()
          : null;

      if (!noEndDate && endIso) {
        const startMs = startIso ? new Date(startIso).getTime() : Date.now();
        if (new Date(endIso).getTime() <= startMs + 60_000) {
          throw new Error(
            "A data/hora de término deve ser posterior à data/hora de início."
          );
        }
      }

      const parsedTicket = Number(ticketInput.replace(",", "."));
      const parsedLeads = Math.max(1, Math.round(Number(leadsPorVendaInput) || 8));
      const parsedMargem = Number(margemPercentInput.replace(",", "."));
      const parsedCpaCustom = Number(cpaMaxInput.replace(",", "."));
      const parsedRoasCustom = Number(roasMinInput.replace(",", "."));
      const parsedMinClicks = Math.max(
        5,
        Math.round(Number(minClicksInput) || 25)
      );
      const cleanDestType =
        destinationTypeInput === "ON_AD" ? null : destinationTypeInput || null;
      const computedOptGoal = resolveOptimizationGoalForForm(
        objectiveInput,
        destinationTypeInput
      );

      const parsedCostCap = Number(costCapReais.replace(",", "."));
      const effectiveCostCapCents =
        bidStrategy === "COST_CAP"
          ? Number.isFinite(parsedCostCap) && parsedCostCap > 0
            ? Math.round(parsedCostCap * 100)
            : Number.isFinite(parsedCpaCustom) && parsedCpaCustom > 0
              ? Math.round(parsedCpaCustom * 100)
              : null
          : null;

      if (bidStrategy === "COST_CAP" && !effectiveCostCapCents) {
        throw new Error(
          "Informe um valor válido para o Cost Cap na Meta (ou preencha o CPA Máximo)."
        );
      }

      const extraOverrides: Partial<ParsedCampaignPlan> = {
        buying_type: buyingType,
        budget_strategy: budgetStrategy,
        bid_strategy: bidStrategy,
        cost_cap_cents: effectiveCostCapCents,
        objective: objectiveInput,
        destination_type: cleanDestType,
        optimization_goal: computedOptGoal,
        age_min: parsedMinAge,
        age_max: parsedMaxAge,
        genders,
        location_query: locationInput.trim() || "Brasil",
        location_radius_km: parsedRadius,
        selected_location: selectedLocation
          ? { ...selectedLocation, radius_km: parsedRadius }
          : null,
        start_time: startIso,
        end_time: endIso,
        no_end_date: noEndDate,
        welcome_greeting: welcomeGreeting.trim() || null,
        welcome_autofill: welcomeAutofill.trim() || null,
        pixel_id: selectedPixelId.trim() || null,
        url_tags: urlTags.trim() || null,
        ticket_medio:
          Number.isFinite(parsedTicket) && parsedTicket > 0 ? parsedTicket : null,
        tipo_conversao:
          Number.isFinite(parsedTicket) && parsedTicket > 0
            ? tipoConversao
            : Number.isFinite(parsedCpaCustom) && parsedCpaCustom > 0
              ? tipoConversao
              : null,
        leads_por_venda:
          tipoConversao === "whatsapp_lead" ? parsedLeads : null,
        margem_trafego_percent:
          Number.isFinite(parsedMargem) && parsedMargem > 0 ? parsedMargem : null,
        cpa_maximo_custom:
          Number.isFinite(parsedCpaCustom) && parsedCpaCustom > 0
            ? parsedCpaCustom
            : null,
        roas_minimo_custom:
          Number.isFinite(parsedRoasCustom) && parsedRoasCustom > 0
            ? parsedRoasCustom
            : 2,
        amostra_minima_cliques_custom: parsedMinClicks,
      };
      const customCampaignName = campaignNameInput.trim();
      const overridePlan: Partial<ParsedCampaignPlan> = plan
        ? {
            ...plan,
            ...extraOverrides,
            ...(customCampaignName ? { name: customCampaignName } : {}),
            daily_budget_cents:
              Number.isFinite(parsedBudget) && parsedBudget > 0
                ? Math.round(parsedBudget * 100)
                : plan.daily_budget_cents,
            destination_url: cleanDest ?? plan.destination_url ?? null,
          }
        : {
            name:
              customCampaignName ||
              `[PilotFlow] ${(
                selectedCreatives[0]?.headline ||
                post.headline ||
                "Campanha"
              )
                .trim()
                .slice(0, 48)}`,
            ...extraOverrides,
            daily_budget_cents:
              Number.isFinite(parsedBudget) && parsedBudget > 0
                ? Math.round(parsedBudget * 100)
                : 3000,
            ...(cleanDest ? { destination_url: cleanDest } : {}),
          };

      const creativesPayload: CreativePostInput[] = selectedCreatives.map(
        (item) => ({
          postId: item.post.id,
          headline: item.headline.trim() || null,
          primaryText: item.primaryText.trim() || null,
        })
      );

      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_campaign",
          companyId,
          postId: selectedCreatives[0]?.post.id || post.id,
          creatives: creativesPayload,
          channel,
          userPrompt: buildDynamicBoostPrompt(),
          adAccountId: selectedAccountId || null,
          aiProvider: "AUTO",
          skipAiParser: !plan,
          overridePlan:
            Object.keys(overridePlan).length > 0 ? overridePlan : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Falha ao criar campanha na Meta Ads.");
      }
      onCreated(data.campaign as AdCampaignRecord);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao criar campanha.");
    } finally {
      setLoadingStep("idle");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 backdrop-blur-xs sm:p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Impulsionar / Criar Campanha (Zero Re-upload)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Reaproveita o post orgânico já publicado para manter curtidas e
              comentários. A campanha é criada <strong>PAUSADA</strong> por
              segurança.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Criativos / Anúncios no Conjunto (1-1-N) */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-800">
                  Criativos no Conjunto ({selectedCreatives.length}{" "}
                  {selectedCreatives.length === 1 ? "anúncio" : "anúncios"})
                </p>
                <p className="text-[10px] text-slate-500">
                  1 Campanha → 1 Conjunto → vários anúncios. Recomendado: 3 a 5
                  criativos para a Meta otimizar a entrega.
                </p>
              </div>
              {candidatePosts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowPostPicker((prev) => !prev)}
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
                >
                  {showPostPicker
                    ? "Fechar lista de posts"
                    : "+ Adicionar mais posts publicados"}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {selectedCreatives.map((item, idx) => (
                <div
                  key={item.post.id}
                  className="rounded-xl border border-slate-200 bg-white p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2.5 sm:flex-nowrap">
                    {item.post.image_urls_json[0] && (
                      <ZoomableCreativeThumb
                        images={item.post.image_urls_json}
                        title={item.headline || item.post.headline}
                        onZoom={setLightboxState}
                        sizeClass="h-12 w-12"
                        roundedClass="rounded-lg"
                        badgeSizeClass="h-5 w-5"
                        iconSizeClass="h-3 w-3"
                      />
                    )}
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700">
                          Anúncio #{idx + 1}
                        </span>
                        <p className="min-w-0 truncate font-extrabold text-slate-900">
                          {item.headline || item.post.headline}
                        </p>
                      </div>
                      <p className="mt-0.5 break-all font-mono text-[10px] text-slate-500">
                        IG: {item.post.ig_post_id || "—"} • FB:{" "}
                        {item.post.fb_post_id || "—"}
                      </p>
                    </div>
                    <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-1 sm:w-auto">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedCreatives((prev) =>
                            prev.map((c, cIdx) =>
                              cIdx === idx ? { ...c, editing: !c.editing } : c
                            )
                          )
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                      >
                        {item.editing ? "Ocultar texto" : "Editar Título/Texto"}
                      </button>
                      {selectedCreatives.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirmRequest({
                              title: "Remover criativo da campanha",
                              itemName:
                                item.headline || item.post.headline || "Criativo",
                              description:
                                "Este anúncio será removido da lista de criativos que serão criados nesta campanha.",
                              confirmCheckboxLabel:
                                "Sim, desejo remover este criativo da lista.",
                              confirmButtonLabel: "Remover Criativo",
                              onConfirm: () => {
                                setSelectedCreatives((prev) =>
                                  prev.filter((_, cIdx) => cIdx !== idx)
                                );
                              },
                            })
                          }
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>

                  {item.editing && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-slate-100 pt-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600">
                          Título (Headline — até 90 caracteres)
                        </label>
                        <input
                          maxLength={90}
                          value={item.headline}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedCreatives((prev) =>
                              prev.map((c, cIdx) =>
                                cIdx === idx ? { ...c, headline: val } : c
                              )
                            );
                          }}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600">
                          Texto principal (Legenda do anúncio)
                        </label>
                        <textarea
                          rows={2}
                          value={item.primaryText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedCreatives((prev) =>
                              prev.map((c, cIdx) =>
                                cIdx === idx ? { ...c, primaryText: val } : c
                              )
                            );
                          }}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {showPostPicker && (
              <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-indigo-200 bg-white p-2">
                {candidatePosts.map((cand) => {
                  const alreadyAdded = selectedCreatives.some(
                    (s) => s.post.id === cand.id
                  );
                  return (
                    <div
                      key={cand.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2 py-1.5 text-xs hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {cand.image_urls_json[0] && (
                          <ZoomableCreativeThumb
                            images={cand.image_urls_json}
                            title={cand.headline}
                            onZoom={setLightboxState}
                            sizeClass="h-10 w-10"
                            roundedClass="rounded"
                            badgeSizeClass="h-4 w-4"
                            iconSizeClass="h-2.5 w-2.5"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-800">
                            {cand.headline}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {new Date(cand.created_at).toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyAdded || selectedCreatives.length >= 10}
                        onClick={() => {
                          setSelectedCreatives((prev) => [
                            ...prev,
                            {
                              post: cand,
                              headline: cand.headline || "",
                              primaryText: buildPostFullPrimaryText(cand),
                              editing: false,
                            },
                          ]);
                        }}
                        className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-extrabold ${
                          alreadyAdded
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                        }`}
                      >
                        {alreadyAdded ? "Adicionado ✓" : "+ Incluir"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Canal */}
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Canal de Anúncios
            </label>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-indigo-500 bg-indigo-50 px-3 py-2 text-left text-indigo-900">
                <p className="text-xs font-extrabold">
                  Meta Ads (Facebook &amp; Instagram)
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-indigo-700">
                  Veiculação unificada em Feed, Stories e Reels
                </p>
              </div>

              <button
                type="button"
                disabled
                title="TikTok Spark Ads bloqueado até aprovação da TikTok Marketing API"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-500 opacity-80"
              >
                TikTok Ads
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                  Em breve
                </span>
              </button>
            </div>
            {hasAnyStoryImage && (
              <p className="mt-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                Arte 9:16 de Story detectada: quando compatível com o objetivo,
                será aplicada automaticamente via{" "}
                <strong>Personalização por Posicionamento</strong> (ou
                redimensionada automaticamente pela Meta em campanhas de
                WhatsApp).
              </p>
            )}
          </div>

          {/* Cascata: Página Fixa da Empresa -> BM -> Conta de Anúncios */}
          {(() => {
            const bmOptionsMap = new Map<string, string>();
            for (const acc of adAccounts) {
              if (acc.business_id?.trim()) {
                bmOptionsMap.set(
                  acc.business_id.trim(),
                  acc.business_name?.trim() || `BM ${acc.business_id.trim()}`
                );
              }
            }
            const bmList = Array.from(bmOptionsMap.entries());
            const hasPersonal = adAccounts.some((a) => !a.business_id?.trim());
            const filteredAccounts =
              selectedBmId === "ALL"
                ? adAccounts
                : selectedBmId === "__PERSONAL__"
                  ? adAccounts.filter((a) => !a.business_id?.trim())
                  : adAccounts.filter(
                      (a) => (a.business_id?.trim() || "") === selectedBmId
                    );

            return (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-slate-800">
                    Cascata da Conta (1 Página → BM → Conta de Anúncios)
                  </p>
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    Página fixa:{" "}
                    {fbPageId ? fbPageId : "Configurada nas Integrações"}
                  </span>
                </div>

                {adAccounts.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600">
                        Business Manager (BM)
                      </label>
                      <select
                        value={selectedBmId}
                        onChange={(e) => {
                          const nextBm = e.target.value;
                          setSelectedBmId(nextBm);
                          const nextPool =
                            nextBm === "ALL"
                              ? adAccounts
                              : nextBm === "__PERSONAL__"
                                ? adAccounts.filter((a) => !a.business_id?.trim())
                                : adAccounts.filter(
                                    (a) => (a.business_id?.trim() || "") === nextBm
                                  );
                          if (
                            nextPool.length > 0 &&
                            !nextPool.some((a) => a.ad_account_id === selectedAccountId)
                          ) {
                            setSelectedAccountId(
                              nextPool.find((a) => a.is_default)?.ad_account_id ||
                                nextPool[0].ad_account_id
                            );
                          }
                        }}
                        className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                      >
                        <option value="ALL">
                          Todas as BMs autorizadas ({adAccounts.length})
                        </option>
                        {bmList.map(([bId, bName]) => (
                          <option key={bId} value={bId}>
                            {bName}
                          </option>
                        ))}
                        {hasPersonal && (
                          <option value="__PERSONAL__">
                            Conta Pessoal (sem BM)
                          </option>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-600">
                        Conta de Anúncios Meta Ads
                      </label>
                      <select
                        value={selectedAccountId}
                        onChange={(e) => setSelectedAccountId(e.target.value)}
                        className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                      >
                        {filteredAccounts.map((acc) => (
                          <option key={acc.id} value={acc.ad_account_id}>
                            {formatAccountDisplayLabel(acc)} ({acc.ad_account_id} •{" "}
                            {acc.currency}){acc.is_default ? " — Padrão" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <span>
                      Nenhuma conta de anúncios salva ainda nesta empresa.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAccountSetup();
                      }}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                    >
                      Configurar na aba Campanhas
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Configuração Principal Simplificada da Campanha */}
          <div className="space-y-3 rounded-xl border border-indigo-200 bg-white p-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-900">
                Configuração da Campanha (Padrão Otimizado)
              </p>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                Pronto para publicar • Editável
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-700">
                  Nome da Campanha (opcional — para identificar fácil na lista e na Meta)
                </label>
                <input
                  value={campaignNameInput}
                  onChange={(e) => setCampaignNameInput(e.target.value)}
                  placeholder={`Ex: [PilotFlow] ${(
                    selectedCreatives[0]?.headline ||
                    post.headline ||
                    "Campanha"
                  )
                    .trim()
                    .slice(0, 48)}`}
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-700">
                  Tipo de Compra
                </label>
                <select
                  value={buyingType}
                  onChange={(e) =>
                    setBuyingType(e.target.value as MetaAdBuyingType)
                  }
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="AUCTION">Leilão (Padrão recomendado)</option>
                  <option value="RESERVED">Reserva (Alcance e Frequência)</option>
                </select>
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.buying_type}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700">
                  Objetivo da Campanha
                </label>
                <select
                  value={objectiveInput}
                  onChange={(e) => {
                    const nextObj = e.target.value as MetaAdObjective;
                    setObjectiveInput(nextObj);
                    if (nextObj === "OUTCOME_TRAFFIC") {
                      setDestinationTypeInput("WEBSITE");
                    } else if (nextObj === "OUTCOME_SALES") {
                      setDestinationTypeInput("WEBSITE");
                      setTipoConversao("pixel_purchase");
                      setMargemPercentInput("25");
                    } else if (
                      destinationTypeInput === "WEBSITE" ||
                      destinationTypeInput === "ON_AD"
                    ) {
                      setDestinationTypeInput("WHATSAPP");
                      setTipoConversao("whatsapp_lead");
                      setMargemPercentInput("15");
                    }
                  }}
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="OUTCOME_ENGAGEMENT">
                    Engajamento (Padrão WhatsApp / Mensagens)
                  </option>
                  <option value="OUTCOME_LEADS">Leads (Cadastros / Contatos)</option>
                  <option value="OUTCOME_TRAFFIC">Tráfego (Cliques no Link)</option>
                  <option value="OUTCOME_SALES">Vendas (Conversões Pixel)</option>
                </select>
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.objective}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700">
                  Estratégia da Campanha (Orçamento)
                </label>
                <select
                  value={budgetStrategy}
                  onChange={(e) =>
                    setBudgetStrategy(e.target.value as MetaAdBudgetStrategy)
                  }
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="ADSET_BUDGET">
                    Orçamento do conjunto (ABO — Padrão)
                  </option>
                  <option value="CAMPAIGN_BUDGET">
                    Orçamento da campanha Advantage+ (CBO)
                  </option>
                </select>
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.budget_strategy}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700">
                  {budgetStrategy === "CAMPAIGN_BUDGET"
                    ? `Valor Diário da Campanha CBO (${currency})`
                    : `Valor Diário do Conjunto (${currency})`}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  value={budgetReaisInput}
                  onChange={(e) => setBudgetReaisInput(e.target.value)}
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold text-slate-900 outline-none focus:border-indigo-500"
                />
                {Number.isFinite(Number(budgetReaisInput.replace(",", "."))) &&
                  Number(budgetReaisInput.replace(",", ".")) > 0 && (
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Média semanal estimada:{" "}
                      <strong>
                        {formatMoney(
                          Number(budgetReaisInput.replace(",", ".")) * 7,
                          currency
                        )}
                      </strong>
                    </p>
                  )}
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.daily_budget}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-700">
                  Estratégia de Lance na Meta (Leilão)
                </label>
                <div
                  className={
                    bidStrategy === "COST_CAP"
                      ? "mt-0.5 grid grid-cols-1 gap-2 sm:grid-cols-2"
                      : "mt-0.5"
                  }
                >
                  <select
                    value={bidStrategy}
                    onChange={(e) =>
                      setBidStrategy(e.target.value as MetaAdBidStrategy)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                  >
                    <option value="LOWEST_COST_WITHOUT_CAP">
                      Volume Máximo (Padrão recomendado — sem teto no leilão)
                    </option>
                    <option value="COST_CAP">
                      Limite de Custo na Meta (Cost Cap — Opcional)
                    </option>
                  </select>
                  {bidStrategy === "COST_CAP" && (
                    <input
                      type="number"
                      step="0.01"
                      min={1}
                      value={costCapReais}
                      onChange={(e) => setCostCapReais(e.target.value)}
                      placeholder={
                        cpaMaxInput.trim()
                          ? `Teto Cost Cap (padrão ${currency} ${cpaMaxInput})`
                          : `Teto Cost Cap em ${currency} (ex: 12.00)`
                      }
                      className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-extrabold text-slate-900 outline-none focus:border-amber-500"
                    />
                  )}
                </div>
                {bidStrategy === "COST_CAP" && (
                  <p className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-900">
                    Atenção: um Cost Cap muito baixo na Meta (ex.: {currency}{" "}
                    5,00) pode travar o leilão e fazer o anúncio não entregar ou
                    gastar quase nada. Use apenas se já conhece o custo real do
                    seu nicho.
                  </p>
                )}
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.bid_strategy}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-700">
                  Destino da Mensagem / Conversão
                </label>
                <select
                  value={destinationTypeInput}
                  onChange={(e) => {
                    const nextDest = e.target.value;
                    setDestinationTypeInput(nextDest);
                    if (
                      nextDest === "WHATSAPP" ||
                      nextDest === "INSTAGRAM_DIRECT" ||
                      nextDest === "MESSENGER"
                    ) {
                      setTipoConversao("whatsapp_lead");
                      setMargemPercentInput("15");
                      if (objectiveInput === "OUTCOME_TRAFFIC") {
                        setObjectiveInput("OUTCOME_ENGAGEMENT");
                      }
                    } else if (nextDest === "WEBSITE") {
                      setTipoConversao("pixel_purchase");
                      setMargemPercentInput("25");
                      if (/wa\.me|whatsapp\.com/i.test(destinationUrlInput)) {
                        setDestinationUrlInput("");
                      }
                    }
                  }}
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="WHATSAPP">WhatsApp (Padrão)</option>
                  <option value="INSTAGRAM_DIRECT">Direct do Instagram</option>
                  <option value="MESSENGER">Messenger</option>
                  <option value="WEBSITE">Site / Link Externo</option>
                  <option value="ON_AD">
                    Na própria publicação / Formulário
                  </option>
                </select>
                <ExpandableMetaHint
                  description={META_FIELD_DESCRIPTIONS.destination_type}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-slate-700">
                  {destinationTypeInput === "WEBSITE"
                    ? "URL do Site / Página de Destino desta Campanha (obrigatório)"
                    : destinationTypeInput === "WHATSAPP"
                      ? "Link do WhatsApp desta Campanha (opcional)"
                      : "Link Destino desta Campanha (opcional)"}
                </label>
                <input
                  value={destinationUrlInput}
                  onChange={(e) => setDestinationUrlInput(e.target.value)}
                  placeholder={
                    destinationTypeInput === "WEBSITE"
                      ? "https://seusite.com.br"
                      : destinationTypeInput === "WHATSAPP"
                        ? "https://wa.me/5534999999999"
                        : "https://seusite.com.br ou https://wa.me/55..."
                  }
                  className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  {destinationTypeInput === "WEBSITE"
                    ? "Endereço completo do site para onde o cliente vai ao clicar no anúncio (não use link wa.me aqui)."
                    : destinationTypeInput === "WHATSAPP"
                      ? "Opcional se a Página já tiver WhatsApp Business conectado. Preencha apenas se quiser direcionar para um link wa.me específico."
                      : "Opcional para Direct, Messenger ou engajamento na publicação."}
                </p>
              </div>
            </div>
          </div>

          {/* Metas e Proteção de Lucro desta Campanha (Multi-Ticket) */}
          <CampaignGoalFieldsPanel
            ticketInput={ticketInput}
            setTicketInput={setTicketInput}
            tipoConversao={tipoConversao}
            onChangeTipoConversao={setTipoConversao}
            leadsPorVendaInput={leadsPorVendaInput}
            setLeadsPorVendaInput={setLeadsPorVendaInput}
            margemPercentInput={margemPercentInput}
            setMargemPercentInput={setMargemPercentInput}
            cpaMaxInput={cpaMaxInput}
            setCpaMaxInput={setCpaMaxInput}
            roasMinInput={roasMinInput}
            setRoasMinInput={setRoasMinInput}
            minClicksInput={minClicksInput}
            setMinClicksInput={setMinClicksInput}
            currency={currency}
          />

          {/* Público: Idade e Gênero */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Idade Mínima (18–65)
              </label>
              <input
                type="number"
                min={18}
                max={65}
                value={ageMinInput}
                onChange={(e) => {
                  ageTouchedRef.current = true;
                  setAgeMinInput(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Idade Máxima (18–65)
              </label>
              <input
                type="number"
                min={18}
                max={65}
                value={ageMaxInput}
                onChange={(e) => {
                  ageTouchedRef.current = true;
                  setAgeMaxInput(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Gênero do Público
              </label>
              <select
                value={genderFilter}
                onChange={(e) => {
                  genderTouchedRef.current = true;
                  setGenderFilter(
                    e.target.value as "ALL" | "WOMEN" | "MEN"
                  );
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              >
                <option value="ALL">Todos</option>
                <option value="WOMEN">Mulheres</option>
                <option value="MEN">Homens</option>
              </select>
            </div>
          </div>

          {/* Localização Precisa (Cidade, Bairro ou Pino com Raio) */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-800">
                Localização Precisa (Cidade, Bairro, CEP ou Pino)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMapModalOpen(true)}
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                >
                  📍 Abrir mapa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    locationTouchedRef.current = true;
                    setLocationInput("Brasil");
                    setSelectedLocation({
                      label: "País: Brasil (Todo o Brasil)",
                      type: "country",
                      country_code: "BR",
                    });
                    setGeoResults([]);
                  }}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  Brasil inteiro
                </button>
                {selectedLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLocation(null);
                      setGeoResults([]);
                    }}
                    className="text-[10px] font-bold text-rose-600 hover:underline"
                  >
                    Limpar seleção
                  </button>
                )}
              </div>
            </div>
            {(() => {
              const showRadius = shouldShowLocationRadius(
                locationInput,
                selectedLocation
              );
              return (
                <div
                  className={`grid grid-cols-1 gap-2 ${
                    showRadius
                      ? "sm:grid-cols-[1fr_auto_110px]"
                      : "sm:grid-cols-[1fr_auto]"
                  }`}
                >
                  <input
                    value={locationInput}
                    onChange={(e) => {
                      locationTouchedRef.current = true;
                      setSelectedLocation(null);
                      setLocationInput(e.target.value);
                    }}
                    placeholder="Ex: Uberaba, Centro Uberaba, Copacabana RJ ou CEP"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={searchingGeo || !locationInput.trim()}
                    onClick={() => void handleSearchGeoLocations()}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    {searchingGeo ? "Buscando..." : "Buscar local"}
                  </button>
                  {showRadius && (
                    <div>
                      <input
                        type="number"
                        min={1}
                        max={80}
                        value={locationRadiusKm}
                        onChange={(e) => setLocationRadiusKm(e.target.value)}
                        title="Raio em km (Cidades: 17–80 km • Pino Exato: 1–80 km)"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold outline-none focus:border-indigo-500"
                      />
                      <span className="mt-0.5 block text-center text-[9px] text-slate-500">
                        Raio (km)
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            {selectedLocation && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-900">
                Local selecionado: {selectedLocation.label}
                {(selectedLocation.type === "city" ||
                  selectedLocation.type === "custom_pin") &&
                  ` • Raio ${locationRadiusKm} km`}
              </div>
            )}

            {geoResults.length > 0 && (
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                {geoResults.map((item, idx) => (
                  <button
                    key={`${item.type}-${item.key || item.latitude}-${idx}`}
                    type="button"
                    onClick={() => {
                      locationTouchedRef.current = true;
                      setSelectedLocation(item);
                      setLocationInput(
                        item.label
                          .replace(/^(?:País|Cidade|Bairro|Estado|CEP|Sub-região|📍\s*Pino Exato):\s*/i, "")
                      );
                      if (item.type === "custom_pin") {
                        setLocationRadiusKm(String(item.radius_km ?? 5));
                      } else if (item.type === "city") {
                        setLocationRadiusKm(String(item.radius_km ?? 20));
                      }
                      setGeoResults([]);
                    }}
                    className="block w-full rounded-md px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <p className="text-[10px] text-slate-500">
              Para anunciar em um bairro ou endereço exato com raio menor (1 a 16
              km), busque e escolha a opção{" "}
              <strong>📍 Pino Exato</strong>.
            </p>
          </div>

          {/* Agendamento: Início e Término */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-xs font-extrabold text-slate-800">
              Agendamento (Início e Término)
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Data e Hora de Início (opcional)
                </label>
                <input
                  type="datetime-local"
                  value={startDateTimeInput}
                  onChange={(e) => {
                    scheduleTouchedRef.current = true;
                    setStartDateTimeInput(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <span className="mt-0.5 block text-[9px] text-slate-500">
                  Vazio = começa imediatamente ao clicar em Ativar.
                </span>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Data e Hora de Término
                </label>
                {noEndDate ? (
                  <div className="mt-0.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600">
                    Contínua (sem data de término definida)
                  </div>
                ) : (
                  <input
                    type="datetime-local"
                    value={endDateTimeInput}
                    onChange={(e) => {
                      scheduleTouchedRef.current = true;
                      setEndDateTimeInput(e.target.value);
                    }}
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
              <input
                type="checkbox"
                checked={noEndDate}
                onChange={(e) => {
                  const checked = e.target.checked;
                  scheduleTouchedRef.current = true;
                  setNoEndDate(checked);
                  if (!checked && !endDateTimeInput.trim()) {
                    const base = startDateTimeInput.trim()
                      ? new Date(startDateTimeInput)
                      : new Date();
                    const plus7 = new Date(
                      base.getTime() + 7 * 24 * 60 * 60 * 1000
                    );
                    setEndDateTimeInput(toLocalDateTimeInputValue(plus7));
                  }
                }}
              />
              Sem data de término (campanha contínua — as regras de pausa
              automática continuam ativas)
            </label>
          </div>

          {/* Conversas (WhatsApp) & Rastreamento (Pixel / UTM) */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-xs font-extrabold text-slate-800">
              Conversas (WhatsApp) &amp; Rastreamento (Pixel / URL)
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Mensagem de Boas-vindas (opcional)
                </label>
                <input
                  value={welcomeGreeting}
                  onChange={(e) => setWelcomeGreeting(e.target.value)}
                  placeholder="Deixar vazio se usar CRM / IA"
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Mensagem Pronta do Cliente (preenchida ao clicar)
                </label>
                <input
                  value={welcomeAutofill}
                  onChange={(e) => setWelcomeAutofill(e.target.value)}
                  placeholder="Olá! Vi seu anúncio e gostaria de mais informações."
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <p className="mt-0.5 text-[10px] text-slate-400">
                  O trecho <code className="font-mono">{"{{anuncio}}"}</code> é
                  preenchido automaticamente com o título de cada anúncio (ou
                  padrão caso vazio).
                </p>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Eventos do Site (Meta Pixel)
                </label>
                <select
                  value={selectedPixelId}
                  onChange={(e) => setSelectedPixelId(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">Não rastrear eventos do site</option>
                  {availablePixels.map((px) => (
                    <option key={px.id} value={px.id}>
                      {px.name} ({px.id})
                      {px.is_unavailable ? " — Indisponível" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">
                  Parâmetros de URL (UTMs)
                </label>
                <input
                  value={urlTags}
                  onChange={(e) => setUrlTags(e.target.value)}
                  placeholder="utm_source=meta_ads&utm_medium=cpc"
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
              </div>
            </div>
          </div>

          {/* Prévia estruturada pela IA */}
          {plan && (
            <div
              ref={previewBoxRef}
              className="scroll-mt-4 space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-indigo-900">
                  Parâmetros Estruturados (Editáveis antes de criar)
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                  Parser: {plan.parser_provider}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Nome da Campanha
                  </label>
                  <input
                    value={plan.name}
                    onChange={(e) => setPlan({ ...plan, name: e.target.value })}
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Objetivo Meta Ads
                  </label>
                  <select
                    value={plan.objective}
                    onChange={(e) =>
                      setPlan({
                        ...plan,
                        objective: e.target.value as MetaAdObjective,
                      })
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="OUTCOME_ENGAGEMENT">
                      OUTCOME_ENGAGEMENT (Engajamento / WhatsApp)
                    </option>
                    <option value="OUTCOME_TRAFFIC">
                      OUTCOME_TRAFFIC (Tráfego)
                    </option>
                    <option value="OUTCOME_LEADS">
                      OUTCOME_LEADS (Leads / Cadastros)
                    </option>
                    <option value="OUTCOME_SALES">
                      OUTCOME_SALES (Vendas)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Orçamento Diário ({currency})
                  </label>
                  <input
                    value={budgetReaisInput}
                    onChange={(e) => setBudgetReaisInput(e.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    Otimização / Destino
                  </label>
                  <input
                    value={`${plan.optimization_goal}${
                      plan.destination_type ? ` (${plan.destination_type})` : ""
                    }`}
                    readOnly
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600"
                  />
                </div>
              </div>

              <p className="rounded-lg border border-indigo-200/70 bg-white/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                Público &amp; Agenda:{" "}
                <strong>
                  {selectedLocation?.label || locationInput || "Brasil"}
                </strong>{" "}
                • Idade{" "}
                <strong>
                  {ageMinInput}–{ageMaxInput} anos
                </strong>{" "}
                •{" "}
                <strong>
                  {genderFilter === "WOMEN"
                    ? "Mulheres"
                    : genderFilter === "MEN"
                      ? "Homens"
                      : "Todos os gêneros"}
                </strong>{" "}
                •{" "}
                <strong>
                  {noEndDate
                    ? "Contínua (sem data de término)"
                    : endDateTimeInput
                      ? `Até ${new Date(endDateTimeInput).toLocaleString("pt-BR")}`
                      : "Com data de término"}
                </strong>
              </p>

              <p className="text-[11px] text-indigo-900/80">{plan.reasoning}</p>

              {plan.audit_alerts && plan.audit_alerts.length > 0 && (
                <div className="space-y-1.5 border-t border-indigo-200/70 pt-2.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-900">
                    Diagnóstico de Riscos e Orientações Antes de Criar
                  </p>
                  {plan.audit_alerts.map((al, aIdx) => (
                    <div
                      key={`${al.severity}-${aIdx}`}
                      className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                        al.severity === "error"
                          ? "border-rose-300 bg-rose-50 text-rose-900"
                          : al.severity === "warning"
                            ? "border-amber-300 bg-amber-50 text-amber-950"
                            : "border-emerald-300 bg-emerald-50 text-emerald-900"
                      }`}
                    >
                      <p className="font-extrabold">
                        {al.severity === "error"
                          ? "⛔ "
                          : al.severity === "warning"
                            ? "⚠️ "
                            : "✅ "}
                        {al.title}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-relaxed opacity-90">
                        {al.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-900">
            <strong>Regra de segurança:</strong> Campanha, Conjunto e Anúncio são
            sempre criados na Meta Ads com status <strong>PAUSED</strong> (nenhum
            valor será gasto até você clicar em <em>Ativar</em> na aba Campanhas).
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={loadingStep !== "idle"}
              onClick={handlePreviewPlan}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-extrabold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
            >
              {loadingStep === "preview"
                ? "Analisando..."
                : "Analisar com IA"}
            </button>
            <button
              type="button"
              disabled={loadingStep !== "idle" || adAccounts.length === 0}
              onClick={handleCreateCampaign}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md hover:opacity-95 disabled:opacity-60"
            >
              {loadingStep === "create"
                ? "Criando na Meta Ads..."
                : "Criar Campanha (PAUSADA)"}
            </button>
          </div>
        </div>
      </div>

      <DoubleConfirmDeleteModal
        request={deleteConfirmRequest}
        onClose={() => setDeleteConfirmRequest(null)}
      />
      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          title={lightboxState.title}
          onClose={() => setLightboxState(null)}
        />
      )}
      <LocationPinMapModal
        open={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        companyId={companyId}
        initialQuery={locationInput}
        initialLocation={selectedLocation}
        initialRadiusKm={Number(locationRadiusKm) || 10}
        onConfirm={(pinLoc) => {
          locationTouchedRef.current = true;
          setSelectedLocation(pinLoc);
          setLocationInput(
            pinLoc.label.replace(/^📍\s*Pino Exato:\s*/i, "")
          );
          setLocationRadiusKm(String(pinLoc.radius_km ?? 10));
          setGeoResults([]);
        }}
      />
    </div>
  );
}

function EditCampaignGoalsModal({
  companyId,
  campaign,
  accountFallback,
  onClose,
  onSaved,
}: {
  companyId: string;
  campaign: AdCampaignRecord;
  accountFallback?: AdAccountConfig | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initialConv: AdCampaignConversionType =
    campaign.tipo_conversao ||
    (campaign.destination_type === "WEBSITE" ? "pixel_purchase" : "whatsapp_lead");
  const [ticketInput, setTicketInput] = useState(
    campaign.ticket_medio ? String(campaign.ticket_medio) : ""
  );
  const [tipoConversao, setTipoConversao] =
    useState<AdCampaignConversionType>(initialConv);
  const [leadsPorVendaInput, setLeadsPorVendaInput] = useState(
    String(campaign.leads_por_venda ?? 8)
  );
  const [margemPercentInput, setMargemPercentInput] = useState(
    String(
      campaign.margem_trafego_percent ??
        (initialConv === "whatsapp_lead" ? 15 : 25)
    )
  );
  const [cpaMaxInput, setCpaMaxInput] = useState(
    campaign.cpa_maximo_custom ? String(campaign.cpa_maximo_custom) : ""
  );
  const [roasMinInput, setRoasMinInput] = useState(
    String(campaign.roas_minimo_custom ?? 2)
  );
  const [minClicksInput, setMinClicksInput] = useState(
    String(
      campaign.amostra_minima_cliques_custom ??
        accountFallback?.amostra_minima_cliques ??
        25
    )
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSaveGoals() {
    setSaving(true);
    setErrorMsg(null);
    try {
      const toNum = (s: string) => {
        const n = Number(s.replace(",", "."));
        return Number.isFinite(n) && n > 0 ? n : null;
      };
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_campaign_goals",
          companyId,
          campaignId: campaign.id,
          ticket_medio: toNum(ticketInput),
          tipo_conversao: tipoConversao,
          leads_por_venda:
            tipoConversao === "whatsapp_lead"
              ? Math.max(1, Math.round(Number(leadsPorVendaInput) || 8))
              : null,
          margem_trafego_percent: toNum(margemPercentInput),
          cpa_maximo_custom: toNum(cpaMaxInput),
          roas_minimo_custom: toNum(roasMinInput) ?? 2,
          amostra_minima_cliques_custom: Math.max(
            5,
            Math.round(Number(minClicksInput) || 25)
          ),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao salvar meta.");
      onSaved();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao salvar meta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Ajustar Metas e Proteção de Lucro
            </h3>
            <p className="text-[11px] text-slate-500">{campaign.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <CampaignGoalFieldsPanel
            ticketInput={ticketInput}
            setTicketInput={setTicketInput}
            tipoConversao={tipoConversao}
            onChangeTipoConversao={setTipoConversao}
            leadsPorVendaInput={leadsPorVendaInput}
            setLeadsPorVendaInput={setLeadsPorVendaInput}
            margemPercentInput={margemPercentInput}
            setMargemPercentInput={setMargemPercentInput}
            cpaMaxInput={cpaMaxInput}
            setCpaMaxInput={setCpaMaxInput}
            roasMinInput={roasMinInput}
            setRoasMinInput={setRoasMinInput}
            minClicksInput={minClicksInput}
            setMinClicksInput={setMinClicksInput}
            currency={campaign.currency}
          />
          <p className="text-[10px] text-slate-500">
            Dica: se deixar o CPA Máximo vazio, o sistema usa um padrão interno
            de segurança até você definir o valor desta campanha.
          </p>
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveGoals()}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? "Salvando..." : "Salvar Metas da Campanha"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DuplicateAdSetModal({
  companyId,
  campaign,
  group,
  onClose,
  onDuplicated,
}: {
  companyId: string;
  campaign: AdCampaignRecord;
  group: CampaignAdSetGroup;
  onClose: () => void;
  onDuplicated: (res: { newAdsetName: string; clonedCount: number }) => void;
}) {
  const isCbo = campaign.budget_strategy === "CAMPAIGN_BUDGET";
  const [newName, setNewName] = useState(`${group.name} (Cópia)`);
  const [dailyBudgetReais, setDailyBudgetReais] = useState(
    (campaign.daily_budget_cents / 100).toFixed(2)
  );
  const [customAudienceOpen, setCustomAudienceOpen] = useState(false);
  const [locationQuery, setLocationQuery] = useState("");
  const [geoResults, setGeoResults] = useState<AdGeoLocationSelection[]>([]);
  const [selectedLocation, setSelectedLocation] =
    useState<AdGeoLocationSelection | null>(null);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [ageMin, setAgeMin] = useState("22");
  const [ageMax, setAgeMax] = useState("55");
  const [genderFilter, setGenderFilter] = useState<"ALL" | "WOMEN" | "MEN">("ALL");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSearchGeo() {
    if (!locationQuery.trim()) return;
    setSearchingGeo(true);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search_geo_locations",
          companyId,
          query: locationQuery.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.locations)) {
        setGeoResults(data.locations as AdGeoLocationSelection[]);
      }
    } finally {
      setSearchingGeo(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const genders: Array<1 | 2> =
        genderFilter === "WOMEN" ? [2] : genderFilter === "MEN" ? [1] : [];
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate_adset",
          companyId,
          campaignId: campaign.id,
          sourceAdsetId: group.id,
          newAdsetName: newName.trim() || `${group.name} (Cópia)`,
          ...(!isCbo ? { dailyBudgetReais: Number(dailyBudgetReais.replace(",", ".")) } : {}),
          ...(customAudienceOpen
            ? {
                locationQuery: locationQuery.trim() || null,
                selectedLocation,
                ageMin: Number(ageMin) || 22,
                ageMax: Number(ageMax) || 55,
                genders,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao duplicar conjunto.");
      onDuplicated({
        newAdsetName: String(data.newAdsetName || newName),
        clonedCount: Array.isArray(data.addedAds) ? data.addedAds.length : 0,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao duplicar conjunto."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Duplicar Conjunto de Anúncios
            </h3>
            <p className="text-[11px] text-slate-500">
              Clona o conjunto e seus {group.ads.length} anúncio(s) sem re-upload (criado em{" "}
              <strong>PAUSED</strong>).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-[10px] font-bold text-slate-700">
              Nome do Novo Conjunto
            </label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-0.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
            />
          </div>

          {!isCbo ? (
            <div>
              <label className="block text-[10px] font-bold text-slate-700">
                Orçamento Diário deste Novo Conjunto ({campaign.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min={1}
                value={dailyBudgetReais}
                onChange={(e) => setDailyBudgetReais(e.target.value)}
                className="mt-0.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
          ) : (
            <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-800">
              Campanha em modo CBO (Advantage+): o orçamento continua centralizado na campanha.
            </p>
          )}

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={customAudienceOpen}
              onChange={(e) => setCustomAudienceOpen(e.target.checked)}
            />
            Alterar cidade, idade ou gênero nesta cópia (para testar novo público)
          </label>

          {customAudienceOpen && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex gap-2">
                <input
                  value={locationQuery}
                  onChange={(e) => {
                    setSelectedLocation(null);
                    setLocationQuery(e.target.value);
                  }}
                  placeholder="Cidade ou região (ex: Ribeirão Preto)"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={searchingGeo || !locationQuery.trim()}
                  onClick={() => void handleSearchGeo()}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700"
                >
                  {searchingGeo ? "Buscando..." : "Buscar"}
                </button>
              </div>
              {selectedLocation && (
                <p className="text-[10px] font-bold text-emerald-700">
                  Local selecionado: {selectedLocation.label}
                </p>
              )}
              {geoResults.length > 0 && (
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5">
                  {geoResults.map((loc, i) => (
                    <button
                      key={`${loc.label}-${i}`}
                      type="button"
                      onClick={() => {
                        setSelectedLocation(loc);
                        setLocationQuery(loc.label);
                        setGeoResults([]);
                      }}
                      className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-indigo-50"
                    >
                      {loc.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  min={18}
                  max={65}
                  value={ageMin}
                  onChange={(e) => setAgeMin(e.target.value)}
                  placeholder="Idade mín"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                />
                <input
                  type="number"
                  min={18}
                  max={65}
                  value={ageMax}
                  onChange={(e) => setAgeMax(e.target.value)}
                  placeholder="Idade máx"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                />
                <select
                  value={genderFilter}
                  onChange={(e) =>
                    setGenderFilter(e.target.value as "ALL" | "WOMEN" | "MEN")
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                >
                  <option value="ALL">Todos</option>
                  <option value="WOMEN">Mulheres</option>
                  <option value="MEN">Homens</option>
                </select>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 sm:w-auto"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="w-full rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60 sm:w-auto"
            >
              {submitting ? "Duplicando..." : "Duplicar Conjunto (PAUSADO)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DuplicateCampaignModal({
  companyId,
  campaign,
  adAccounts,
  onClose,
  onDuplicated,
}: {
  companyId: string;
  campaign: AdCampaignRecord;
  adAccounts: AdAccountConfig[];
  onClose: () => void;
  onDuplicated: (newCmp: AdCampaignRecord) => void;
}) {
  const [newName, setNewName] = useState(`${campaign.name} (Cópia)`);
  const [selectedAccountId, setSelectedAccountId] = useState(
    campaign.ad_account_id
  );
  const [dailyBudgetReais, setDailyBudgetReais] = useState(
    (campaign.daily_budget_cents / 100).toFixed(2)
  );
  const [customAudienceOpen, setCustomAudienceOpen] = useState(false);
  const [locationQuery, setLocationQuery] = useState("");
  const [geoResults, setGeoResults] = useState<AdGeoLocationSelection[]>([]);
  const [selectedLocation, setSelectedLocation] =
    useState<AdGeoLocationSelection | null>(null);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [ageMin, setAgeMin] = useState("22");
  const [ageMax, setAgeMax] = useState("55");
  const [genderFilter, setGenderFilter] = useState<"ALL" | "WOMEN" | "MEN">(
    "ALL"
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSearchGeo() {
    if (!locationQuery.trim()) return;
    setSearchingGeo(true);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search_geo_locations",
          companyId,
          query: locationQuery.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.locations)) {
        setGeoResults(data.locations as AdGeoLocationSelection[]);
      }
    } finally {
      setSearchingGeo(false);
    }
  }

  async function handleSubmit() {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const genders: Array<1 | 2> =
        genderFilter === "WOMEN" ? [2] : genderFilter === "MEN" ? [1] : [];
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate_campaign",
          companyId,
          campaignId: campaign.id,
          newName: newName.trim() || `${campaign.name} (Cópia)`,
          adAccountId: selectedAccountId,
          dailyBudgetReais: Number(dailyBudgetReais.replace(",", ".")),
          ...(customAudienceOpen
            ? {
                locationQuery: locationQuery.trim() || null,
                selectedLocation,
                ageMin: Number(ageMin) || 22,
                ageMax: Number(ageMax) || 55,
                genders,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao duplicar campanha.");
      onDuplicated(data.campaign as AdCampaignRecord);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao duplicar campanha."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 backdrop-blur-xs sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900">
              Duplicar Campanha Completa
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Clona estratégia, metas de lucro e anúncios sem re-upload (criada em{" "}
              <strong>PAUSED</strong>).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-[10px] font-bold text-slate-700">
              Nome da Nova Campanha
            </label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-0.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-700">
                Conta de Anúncios (mesma Página)
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              >
                {adAccounts.map((acc) => (
                  <option key={acc.id} value={acc.ad_account_id}>
                    {formatAccountDisplayLabel(acc)} ({acc.ad_account_id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-700">
                Orçamento Diário ({campaign.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min={1}
                value={dailyBudgetReais}
                onChange={(e) => setDailyBudgetReais(e.target.value)}
                className="mt-0.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={customAudienceOpen}
              onChange={(e) => setCustomAudienceOpen(e.target.checked)}
              className="mt-0.5"
            />
            <span>Alterar cidade, idade ou gênero nesta cópia (opcional)</span>
          </label>

          {customAudienceOpen && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={locationQuery}
                  onChange={(e) => {
                    setSelectedLocation(null);
                    setLocationQuery(e.target.value);
                  }}
                  placeholder="Cidade ou região (ex: Uberlândia)"
                  className="w-full flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={searchingGeo || !locationQuery.trim()}
                  onClick={() => void handleSearchGeo()}
                  className="w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-700 sm:w-auto"
                >
                  {searchingGeo ? "Buscando..." : "Buscar"}
                </button>
              </div>
              {selectedLocation && (
                <p className="text-[10px] font-bold text-emerald-700">
                  Local selecionado: {selectedLocation.label}
                </p>
              )}
              {geoResults.length > 0 && (
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5">
                  {geoResults.map((loc, i) => (
                    <button
                      key={`${loc.label}-${i}`}
                      type="button"
                      onClick={() => {
                        setSelectedLocation(loc);
                        setLocationQuery(loc.label);
                        setGeoResults([]);
                      }}
                      className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-indigo-50"
                    >
                      {loc.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="number"
                  min={18}
                  max={65}
                  value={ageMin}
                  onChange={(e) => setAgeMin(e.target.value)}
                  placeholder="Idade mín"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                />
                <input
                  type="number"
                  min={18}
                  max={65}
                  value={ageMax}
                  onChange={(e) => setAgeMax(e.target.value)}
                  placeholder="Idade máx"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                />
                <select
                  value={genderFilter}
                  onChange={(e) =>
                    setGenderFilter(e.target.value as "ALL" | "WOMEN" | "MEN")
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                >
                  <option value="ALL">Todos</option>
                  <option value="WOMEN">Mulheres</option>
                  <option value="MEN">Homens</option>
                </select>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 sm:w-auto"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="w-full rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60 sm:w-auto"
            >
              {submitting ? "Duplicando..." : "Duplicar Campanha (PAUSADA)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function getCampaignAdsetSelectOptions(cmp: AdCampaignRecord): Array<{
  id: string;
  name: string;
  status: string;
  adCount: number;
}> {
  const map = new Map<
    string,
    { id: string; name: string; status: string; adCount: number }
  >();
  const fallbackName =
    typeof cmp.targeting_json?._adset_name === "string" &&
    (cmp.targeting_json._adset_name as string).trim()
      ? (cmp.targeting_json._adset_name as string).trim()
      : `${cmp.name} — Conjunto`;

  for (const s of cmp.last_insights_json?.adsets || []) {
    if (!s.meta_adset_id || s.meta_adset_id === "__default__") continue;
    map.set(s.meta_adset_id, {
      id: s.meta_adset_id,
      name: s.name?.trim() || fallbackName,
      status: s.status || cmp.status,
      adCount: s.ad_count || 0,
    });
  }

  for (const ad of cmp.ads || []) {
    if (ad.status === "ARCHIVED") continue;
    const setId = ad.meta_adset_id?.trim() || cmp.meta_adset_id?.trim() || "";
    if (!setId) continue;
    const existing = map.get(setId);
    if (existing) {
      if (!cmp.last_insights_json?.adsets?.length) {
        existing.adCount += 1;
      }
      if (existing.name === fallbackName && ad.adset_name?.trim()) {
        existing.name = ad.adset_name.trim();
      }
    } else {
      map.set(setId, {
        id: setId,
        name: ad.adset_name?.trim() || fallbackName,
        status: ad.status || cmp.status,
        adCount: 1,
      });
    }
  }

  if (cmp.meta_adset_id?.trim() && !map.has(cmp.meta_adset_id.trim())) {
    map.set(cmp.meta_adset_id.trim(), {
      id: cmp.meta_adset_id.trim(),
      name: fallbackName,
      status: cmp.status,
      adCount: 0,
    });
  }

  return Array.from(map.values());
}

function AddCreativesModal({
  companyId,
  campaign,
  availableCampaigns,
  publishedPosts,
  topics = [],
  onClose,
  onAdded,
}: {
  companyId: string;
  campaign: AdCampaignRecord;
  availableCampaigns: AdCampaignRecord[];
  publishedPosts: PostHistoryItem[];
  topics?: Topic[];
  onClose: () => void;
  onAdded: (addedCount: number, failedCount: number) => void;
}) {
  const campaignOptions = availableCampaigns.some((c) => c.id === campaign.id)
    ? availableCampaigns
    : [campaign, ...availableCampaigns];
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    campaign.id
  );
  const activeCampaign =
    campaignOptions.find((c) => c.id === selectedCampaignId) || campaign;
  const adsetOptions = getCampaignAdsetSelectOptions(activeCampaign);
  const [selectedAdsetId, setSelectedAdsetId] = useState<string>(
    () => adsetOptions[0]?.id || activeCampaign.meta_adset_id || ""
  );
  const effectiveAdsetId = adsetOptions.some((s) => s.id === selectedAdsetId)
    ? selectedAdsetId
    : adsetOptions[0]?.id || activeCampaign.meta_adset_id || "";
  const activeAdset =
    adsetOptions.find((s) => s.id === effectiveAdsetId) || null;

  const [selected, setSelected] = useState<SelectedCreativeDraft[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [topicFilter, setTopicFilter] = useState<string>("ALL");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    title?: string;
  } | null>(null);

  const candidates = publishedPosts.filter(
    (p) =>
      p.status === "PUBLISHED" &&
      (Boolean(p.fb_post_id) ||
        Boolean(p.ig_post_id) ||
        Boolean(p.image_urls_json?.[0]))
  );
  const topicMetaMap = buildTopicMetaMap(topics);
  const categoryOptions = buildPostCategoryOptions(candidates, topics);
  const effectiveCategoryFilter =
    categoryFilter === "ALL" ||
    categoryOptions.some((o) => o.value === categoryFilter)
      ? categoryFilter
      : "ALL";
  const specificTopicOptions = buildPostSpecificTopicOptions(
    candidates,
    effectiveCategoryFilter,
    topics
  );
  const effectiveTopicFilter =
    topicFilter === "ALL" ||
    specificTopicOptions.some((o) => o.value === topicFilter)
      ? topicFilter
      : "ALL";
  const filteredCandidates = candidates.filter((p) => {
    if (
      effectiveCategoryFilter !== "ALL" &&
      getPostCategoryKey(p, topicMetaMap) !== effectiveCategoryFilter
    ) {
      return false;
    }
    if (
      effectiveTopicFilter !== "ALL" &&
      getPostSpecificTopicKey(p) !== effectiveTopicFilter
    ) {
      return false;
    }
    return true;
  });
  const existingPostIds = new Set(
    (activeCampaign.ads || [])
      .filter(
        (a) =>
          !effectiveAdsetId ||
          !a.meta_adset_id ||
          a.meta_adset_id === effectiveAdsetId
      )
      .map((a) => a.post_id)
      .filter((id): id is string => Boolean(id))
  );

  function toggleSelect(post: PostHistoryItem) {
    setSelected((prev) => {
      const exists = prev.some((s) => s.post.id === post.id);
      if (exists) {
        return prev.filter((s) => s.post.id !== post.id);
      }
      if (prev.length >= 10) return prev;
      return [
        ...prev,
        {
          post,
          headline: post.headline || "",
          primaryText: buildPostFullPrimaryText(post),
          editing: false,
        },
      ];
    });
  }

  async function handleSubmit() {
    if (selected.length === 0 || !effectiveAdsetId) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_creatives",
          companyId,
          campaignId: activeCampaign.id,
          adsetId: effectiveAdsetId,
          adsetName: activeAdset?.name || null,
          creatives: selected.map((s) => ({
            postId: s.post.id,
            headline: s.headline.trim() || null,
            primaryText: s.primaryText.trim() || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao adicionar criativos.");
      }
      onAdded((data.addedAds || []).length, Number(data.failedCount || 0));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao adicionar criativos."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 backdrop-blur-xs sm:p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              + Adicionar Criativos ao Conjunto
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Escolha a <strong>Campanha</strong> e o <strong>Conjunto (AdSet)</strong>{" "}
              de destino. Novos anúncios entram <strong>PAUSADOS</strong> para
              testar criativos lado a lado sem parar os anúncios ativos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Seletores de Campanha e Conjunto de Destino */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Campanha de Destino ({campaignOptions.length})
              </label>
              <select
                value={activeCampaign.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedCampaignId(nextId);
                  const nextCmp = campaignOptions.find((c) => c.id === nextId);
                  if (nextCmp) {
                    const nextSets = getCampaignAdsetSelectOptions(nextCmp);
                    setSelectedAdsetId(
                      nextSets[0]?.id || nextCmp.meta_adset_id || ""
                    );
                  }
                }}
                aria-label="Campanha de destino para o novo anúncio"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              >
                {campaignOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Conjunto / AdSet de Destino ({adsetOptions.length})
              </label>
              <select
                value={effectiveAdsetId}
                onChange={(e) => setSelectedAdsetId(e.target.value)}
                disabled={adsetOptions.length === 0}
                aria-label="Conjunto de anúncios de destino"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                {adsetOptions.length === 0 ? (
                  <option value="">
                    Nenhum conjunto disponível — sincronize antes
                  </option>
                ) : (
                  adsetOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status} • {s.adCount} anúncio(s))
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Seletores em cascata: Categoria e Assunto */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Filtrar por Categoria
              </label>
              <SearchableSelect
                value={effectiveCategoryFilter}
                onChange={(val) => {
                  setCategoryFilter(val);
                  setTopicFilter("ALL");
                }}
                ariaLabel="Filtrar posts por categoria em +Criativo"
                searchPlaceholder="Digite para buscar categoria..."
                className="mt-1"
                buttonClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                options={[
                  {
                    value: "ALL",
                    label: `Todas as Categorias (${candidates.length})`,
                  },
                  ...categoryOptions.map((opt) => ({
                    value: opt.value,
                    label: `${opt.label} (${opt.count})`,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Filtrar por Assunto
              </label>
              <SearchableSelect
                value={effectiveTopicFilter}
                onChange={(val) => setTopicFilter(val)}
                ariaLabel="Filtrar posts por assunto em +Criativo"
                searchPlaceholder="Digite para buscar assunto..."
                className="mt-1"
                buttonClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                options={[
                  {
                    value: "ALL",
                    label:
                      effectiveCategoryFilter === "ALL"
                        ? `Todos os Assuntos (${specificTopicOptions.reduce((a, b) => a + b.count, 0)})`
                        : `Todos da Categoria (${specificTopicOptions.reduce((a, b) => a + b.count, 0)})`,
                  },
                  ...specificTopicOptions.map((opt) => ({
                    value: opt.value,
                    label: `${opt.label} (${opt.count})`,
                  })),
                ]}
              />
            </div>
          </div>

          <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            {filteredCandidates.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-500">
                {candidates.length === 0
                  ? "Nenhum post publicado elegível encontrado."
                  : "Nenhum post publicado encontrado para esta categoria ou assunto."}
              </p>
            ) : (
              filteredCandidates.map((cand) => {
                const isSel = selected.some((s) => s.post.id === cand.id);
                const inCampaign = existingPostIds.has(cand.id);
                return (
                  <div
                    key={cand.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2 text-xs ${
                      isSel
                        ? "border-indigo-400 bg-indigo-50/70"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {cand.image_urls_json[0] && (
                        <ZoomableCreativeThumb
                          images={cand.image_urls_json}
                          title={cand.headline}
                          onZoom={setLightboxState}
                          sizeClass="h-10 w-10"
                          roundedClass="rounded-lg"
                          badgeSizeClass="h-4 w-4"
                          iconSizeClass="h-2.5 w-2.5"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">
                          {cand.headline}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {new Date(cand.created_at).toLocaleDateString("pt-BR")}{" "}
                          • {getPostTopicDisplay(cand, topicMetaMap)}
                          {inCampaign ? " • Já possui anúncio neste conjunto" : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSelect(cand)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                        isSel
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {isSel ? "Selecionado ✓" : "+ Selecionar"}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {selected.length > 0 && (
            <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
              <p className="text-xs font-extrabold text-indigo-900">
                Selecionados ({selected.length}) — revise Título e Texto
                Principal se desejar:
              </p>
              {selected.map((item, idx) => (
                <div
                  key={item.post.id}
                  className="rounded-lg border border-indigo-200/70 bg-white p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-slate-800">
                      #{idx + 1}: {item.headline || item.post.headline}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelected((prev) =>
                          prev.map((s, sIdx) =>
                            sIdx === idx ? { ...s, editing: !s.editing } : s
                          )
                        )
                      }
                      className="shrink-0 text-[10px] font-bold text-indigo-700 hover:underline"
                    >
                      {item.editing ? "Ocultar campos" : "Editar Título/Texto"}
                    </button>
                  </div>
                  {item.editing && (
                    <div className="mt-2 space-y-2 border-t border-slate-100 pt-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600">
                          Título (Headline — até 90 caracteres)
                        </label>
                        <input
                          maxLength={90}
                          value={item.headline}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelected((prev) =>
                              prev.map((s, sIdx) =>
                                sIdx === idx ? { ...s, headline: val } : s
                              )
                            );
                          }}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600">
                          Texto principal (Legenda)
                        </label>
                        <textarea
                          rows={2}
                          value={item.primaryText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelected((prev) =>
                              prev.map((s, sIdx) =>
                                sIdx === idx ? { ...s, primaryText: val } : s
                              )
                            );
                          }}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting || selected.length === 0 || !effectiveAdsetId}
              onClick={() => void handleSubmit()}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95 disabled:opacity-60"
            >
              {submitting
                ? "Criando anúncios..."
                : `Adicionar ${selected.length || ""} criativo(s) (PAUSADOS)`}
            </button>
          </div>
        </div>
      </div>
      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          title={lightboxState.title}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
}

function EditCampaignModal({
  companyId,
  campaign,
  onClose,
  onSaved,
}: {
  companyId: string;
  campaign: AdCampaignRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initTargeting = (campaign.targeting_json || {}) as Record<
    string,
    unknown
  >;
  const initGenders = Array.isArray(initTargeting.genders)
    ? (initTargeting.genders as Array<1 | 2>)
    : [];

  const [loadingDetails, setLoadingDetails] = useState(true);
  const [name, setName] = useState(campaign.name);
  const [adsetName, setAdsetName] = useState(
    typeof initTargeting._adset_name === "string"
      ? initTargeting._adset_name
      : `${campaign.name} — AdSet`
  );
  const [budgetReais, setBudgetReais] = useState(
    (campaign.daily_budget_cents / 100).toFixed(2)
  );

  // Público
  const [ageMin, setAgeMin] = useState(String(initTargeting.age_min ?? 22));
  const [ageMax, setAgeMax] = useState(String(initTargeting.age_max ?? 55));
  const [genderFilter, setGenderFilter] = useState<"ALL" | "WOMEN" | "MEN">(
    initGenders.length === 1 && initGenders[0] === 2
      ? "WOMEN"
      : initGenders.length === 1 && initGenders[0] === 1
        ? "MEN"
        : "ALL"
  );
  const [currentLocationSummary, setCurrentLocationSummary] = useState(
    typeof initTargeting._location_label === "string"
      ? initTargeting._location_label
      : "Brasil"
  );
  const [locationInput, setLocationInput] = useState("");
  const [locationRadiusKm, setLocationRadiusKm] = useState("20");
  const [selectedLocation, setSelectedLocation] =
    useState<AdGeoLocationSelection | null>(null);
  const [geoResults, setGeoResults] = useState<AdGeoLocationSelection[]>([]);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [audienceTouched, setAudienceTouched] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    title?: string;
  } | null>(null);

  // Agendamento
  const [startDateTimeInput, setStartDateTimeInput] = useState("");
  const [endDateTimeInput, setEndDateTimeInput] = useState("");
  const [noEndDate, setNoEndDate] = useState(true);
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const [canEditStartTime, setCanEditStartTime] = useState(false);
  const [startTimeTouched, setStartTimeTouched] = useState(false);

  // Nomes dos anúncios
  const [adNames, setAdNames] = useState<
    Array<{ id: string; adName: string; imageUrl?: string | null }>
  >(() =>
    (campaign.ads || [])
      .filter((a) => a.status !== "ERROR" && a.status !== "ARCHIVED")
      .map((a) => ({
        id: a.id,
        adName: a.ad_name || a.headline,
        imageUrl: a.image_url,
      }))
  );

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadLiveDetails() {
      setLoadingDetails(true);
      try {
        const res = await fetch("/api/ads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "get_campaign_edit_details",
            companyId,
            campaignId: campaign.id,
          }),
        });
        const data = await res.json();
        if (!res.ok || cancelled || !data.details) return;
        const d = data.details as {
          campaign_name: string;
          adset_name: string;
          daily_budget_cents: number;
          age_min: number;
          age_max: number;
          genders: Array<1 | 2>;
          location_summary: string;
          location_radius_km: number;
          start_time: string | null;
          can_edit_start_time?: boolean;
          end_time: string | null;
          no_end_date: boolean;
        };
        setName(d.campaign_name);
        setAdsetName(d.adset_name);
        setBudgetReais((d.daily_budget_cents / 100).toFixed(2));
        setAgeMin(String(d.age_min));
        setAgeMax(String(d.age_max));
        if (d.genders?.length === 1 && d.genders[0] === 2) {
          setGenderFilter("WOMEN");
        } else if (d.genders?.length === 1 && d.genders[0] === 1) {
          setGenderFilter("MEN");
        } else {
          setGenderFilter("ALL");
        }
        setCurrentLocationSummary(d.location_summary || "Brasil");
        setLocationRadiusKm(String(d.location_radius_km || 20));
        if (d.start_time) {
          const parsedStart = new Date(d.start_time);
          if (!Number.isNaN(parsedStart.getTime())) {
            setStartDateTimeInput(toLocalDateTimeInputValue(parsedStart));
          }
        }
        setCanEditStartTime(
          typeof d.can_edit_start_time === "boolean"
            ? d.can_edit_start_time
            : canEditMetaAdSetStartTime(d.start_time)
        );
        setStartTimeTouched(false);
        setNoEndDate(Boolean(d.no_end_date));
        if (d.end_time) {
          const parsedEnd = new Date(d.end_time);
          if (!Number.isNaN(parsedEnd.getTime())) {
            setEndDateTimeInput(toLocalDateTimeInputValue(parsedEnd));
          }
        }
      } catch {
        // mantém valores locais
      } finally {
        if (!cancelled) setLoadingDetails(false);
      }
    }
    void loadLiveDetails();
    return () => {
      cancelled = true;
    };
  }, [companyId, campaign.id]);

  async function handleSearchGeoLocations() {
    const q = locationInput.trim();
    if (!q) return;
    setSearchingGeo(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search_geo_locations",
          companyId,
          query: q,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao buscar localizações.");
      setGeoResults((data.locations || []) as AdGeoLocationSelection[]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao buscar localizações."
      );
    } finally {
      setSearchingGeo(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanAdsetName = adsetName.trim();
    const parsedBudget = Number(budgetReais.replace(",", "."));
    if (!cleanName) {
      setErrorMsg("Informe o nome da campanha.");
      return;
    }
    if (!cleanAdsetName) {
      setErrorMsg("Informe o nome do conjunto de anúncios.");
      return;
    }
    if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      setErrorMsg("Informe um orçamento diário válido.");
      return;
    }

    const parsedAgeMin = Math.max(18, Math.min(65, Math.round(Number(ageMin) || 22)));
    const parsedAgeMax = Math.max(
      parsedAgeMin,
      Math.min(65, Math.round(Number(ageMax) || 55))
    );
    const genders: Array<1 | 2> =
      genderFilter === "WOMEN" ? [2] : genderFilter === "MEN" ? [1] : [];
    const parsedRadius = Math.max(
      1,
      Math.min(80, Math.round(Number(locationRadiusKm) || 20))
    );

    const startIso = startDateTimeInput.trim()
      ? new Date(startDateTimeInput).toISOString()
      : null;
    const endIso =
      !noEndDate && endDateTimeInput.trim()
        ? new Date(endDateTimeInput).toISOString()
        : null;

    const effectiveStartChanged = canEditStartTime && startTimeTouched;

    if (scheduleTouched && !noEndDate && endIso) {
      const endMs = new Date(endIso).getTime();
      if (endMs <= Date.now() + 60_000) {
        setErrorMsg("A data/hora de término deve estar no futuro.");
        return;
      }
      const startMs = startIso ? new Date(startIso).getTime() : Date.now();
      if (endMs <= startMs + 60_000) {
        setErrorMsg(
          "A data/hora de término deve ser posterior à data/hora de início."
        );
        return;
      }
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_campaign",
          companyId,
          campaignId: campaign.id,
          name: cleanName,
          adsetName: cleanAdsetName,
          dailyBudgetCents: Math.round(parsedBudget * 100),
          audienceChanged: audienceTouched,
          ageMin: parsedAgeMin,
          ageMax: parsedAgeMax,
          genders,
          locationQuery: locationInput.trim() || undefined,
          locationRadiusKm: parsedRadius,
          selectedLocation: selectedLocation
            ? { ...selectedLocation, radius_km: parsedRadius }
            : undefined,
          scheduleChanged: scheduleTouched,
          startTimeChanged: effectiveStartChanged,
          startTime: effectiveStartChanged ? startIso : undefined,
          endTime: endIso,
          noEndDate,
          adNames: adNames.map((a) => ({ id: a.id, adName: a.adName })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao atualizar campanha na Meta.");
      }
      onSaved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao atualizar campanha."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 backdrop-blur-xs sm:p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Editar Campanha, Conjunto, Público e Anúncios
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {loadingDetails
                ? "Carregando configurações atuais da Meta Ads..."
                : "Alterações aplicadas diretamente na Meta Ads API e sincronizadas no PilotFlow."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        {/* Bloco 1: Identificação & Orçamento */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
          <p className="font-extrabold text-slate-800">
            Campanha, Conjunto &amp; Orçamento
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700">
                Nome da Campanha
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                Nome do Conjunto de Anúncios (AdSet)
              </label>
              <input
                value={adsetName}
                onChange={(e) => setAdsetName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                Orçamento Diário ({campaign.currency})
              </label>
              <input
                value={budgetReais}
                onChange={(e) => setBudgetReais(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Bloco 2: Público (Idade, Gênero e Localização Precisa) */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
          <p className="font-extrabold text-slate-800">
            Público (Idade, Gênero &amp; Localização Precisa)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                Idade Mínima
              </label>
              <input
                type="number"
                min={18}
                max={65}
                value={ageMin}
                onChange={(e) => {
                  setAudienceTouched(true);
                  setAgeMin(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                Idade Máxima
              </label>
              <input
                type="number"
                min={18}
                max={65}
                value={ageMax}
                onChange={(e) => {
                  setAudienceTouched(true);
                  setAgeMax(e.target.value);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700">
                Gênero do Público
              </label>
              <select
                value={genderFilter}
                onChange={(e) => {
                  setAudienceTouched(true);
                  setGenderFilter(
                    e.target.value as "ALL" | "WOMEN" | "MEN"
                  );
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500"
              >
                <option value="ALL">Todos</option>
                <option value="WOMEN">Mulheres</option>
                <option value="MEN">Homens</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {selectedLocation ? (
                <div className="text-[11px]">
                  <p className="font-bold text-emerald-800">
                    Nova localização (ao salvar):{" "}
                    <span>
                      {selectedLocation.label}
                      {(selectedLocation.type === "city" ||
                        selectedLocation.type === "custom_pin") &&
                        ` • Raio ${locationRadiusKm} km`}
                    </span>
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Salvo atualmente na Meta: {currentLocationSummary}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] font-bold text-slate-700">
                  Localização salva na Meta:{" "}
                  <span className="text-indigo-700">{currentLocationSummary}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMapModalOpen(true)}
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                >
                  📍 Abrir mapa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudienceTouched(true);
                    setLocationInput("Brasil");
                    setSelectedLocation({
                      label: "País: Brasil (Todo o Brasil)",
                      type: "country",
                      country_code: "BR",
                    });
                    setGeoResults([]);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  Brasil inteiro
                </button>
                {selectedLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLocation(null);
                      setLocationInput("");
                      setGeoResults([]);
                    }}
                    className="text-[10px] font-bold text-rose-600 hover:underline"
                  >
                    Cancelar troca
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const showRadius = shouldShowLocationRadius(
                locationInput,
                selectedLocation
              );
              return (
                <div
                  className={`grid grid-cols-1 gap-2 ${
                    showRadius
                      ? "sm:grid-cols-[1fr_auto_95px]"
                      : "sm:grid-cols-[1fr_auto]"
                  }`}
                >
                  <input
                    value={locationInput}
                    onChange={(e) => {
                      setAudienceTouched(true);
                      setSelectedLocation(null);
                      setLocationInput(e.target.value);
                    }}
                    placeholder="Alterar para: cidade, bairro, CEP ou endereço exato"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={searchingGeo || !locationInput.trim()}
                    onClick={() => void handleSearchGeoLocations()}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    {searchingGeo ? "Buscando..." : "Buscar local"}
                  </button>
                  {showRadius && (
                    <div>
                      <input
                        type="number"
                        min={1}
                        max={80}
                        value={locationRadiusKm}
                        onChange={(e) => {
                          setAudienceTouched(true);
                          setLocationRadiusKm(e.target.value);
                        }}
                        title="Raio em km (Cidades: 17–80 km • Pino Exato: 1–80 km)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
                      />
                      <span className="mt-0.5 block text-center text-[9px] text-slate-500">
                        Raio (km)
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            {geoResults.length > 0 && (
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                {geoResults.map((item, idx) => (
                  <button
                    key={`${item.type}-${item.key || item.latitude}-${idx}`}
                    type="button"
                    onClick={() => {
                      setAudienceTouched(true);
                      setSelectedLocation(item);
                      setLocationInput(
                        item.label.replace(
                          /^(?:País|Cidade|Bairro|Estado|CEP|Sub-região|📍\s*Pino Exato):\s*/i,
                          ""
                        )
                      );
                      if (item.type === "custom_pin") {
                        setLocationRadiusKm(String(item.radius_km ?? 5));
                      } else if (item.type === "city") {
                        setLocationRadiusKm(String(item.radius_km ?? 20));
                      }
                      setGeoResults([]);
                    }}
                    className="block w-full rounded-md px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            Obs.: alterar público em uma campanha já ativa reinicia a fase de
            aprendizado na Meta; em campanhas pausadas é imediato e sem impacto.
          </p>
        </div>

        {/* Bloco 3: Agendamento */}
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
          <p className="font-extrabold text-slate-800">
            Agendamento (Início e Término)
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="block text-[10px] font-bold text-slate-600">
                  Data e Hora de Início
                </label>
                {!loadingDetails && !canEditStartTime && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-600">
                    Bloqueado (igual à Meta)
                  </span>
                )}
              </div>
              <input
                type="datetime-local"
                value={startDateTimeInput}
                disabled={!canEditStartTime || loadingDetails}
                onChange={(e) => {
                  if (!canEditStartTime) return;
                  setScheduleTouched(true);
                  setStartTimeTouched(true);
                  setStartDateTimeInput(e.target.value);
                }}
                className={`mt-0.5 w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                  !canEditStartTime || loadingDetails
                    ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500"
                    : "border-slate-200 bg-white text-slate-900"
                }`}
              />
              <span className="mt-0.5 block text-[9px] leading-snug text-slate-500">
                {loadingDetails
                  ? "Verificando regra de agendamento na Meta..."
                  : !canEditStartTime
                    ? "Bloqueado como na Meta: após criar/iniciar o conjunto (mesmo pausado), a data de início não pode ser alterada. Você ainda pode editar a data de término."
                    : "Agendamento futuro: a Meta permite alterar o início enquanto o horário agendado ainda não começou."}
              </span>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600">
                Data e Hora de Término
              </label>
              {noEndDate ? (
                <div className="mt-0.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600">
                  Contínua (sem data de término definida)
                </div>
              ) : (
                <input
                  type="datetime-local"
                  value={endDateTimeInput}
                  onChange={(e) => {
                    setScheduleTouched(true);
                    setEndDateTimeInput(e.target.value);
                  }}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
          </div>
          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
            <input
              type="checkbox"
              checked={noEndDate}
              onChange={(e) => {
                const checked = e.target.checked;
                setScheduleTouched(true);
                setNoEndDate(checked);
                if (!checked && !endDateTimeInput.trim()) {
                  const base = startDateTimeInput.trim()
                    ? new Date(startDateTimeInput)
                    : new Date();
                  const plus7 = new Date(
                    Math.max(base.getTime(), Date.now()) +
                      7 * 24 * 60 * 60 * 1000
                  );
                  setEndDateTimeInput(toLocalDateTimeInputValue(plus7));
                }
              }}
            />
            Sem data de término (campanha contínua)
          </label>
        </div>

        {/* Bloco 4: Nomes dos Anúncios neste Conjunto */}
        {adNames.length > 0 && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-extrabold text-slate-800">
              Nomes dos Anúncios neste Conjunto ({adNames.length})
            </p>
            <div className="space-y-2">
              {adNames.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2"
                >
                  {item.imageUrl && (
                    <ZoomableCreativeThumb
                      images={[item.imageUrl]}
                      title={item.adName}
                      onZoom={setLightboxState}
                      sizeClass="h-10 w-10"
                      roundedClass="rounded"
                      badgeSizeClass="h-4 w-4"
                      iconSizeClass="h-2.5 w-2.5"
                    />
                  )}
                  <input
                    maxLength={120}
                    value={item.adName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAdNames((prev) =>
                        prev.map((row, rIdx) =>
                          rIdx === idx ? { ...row, adName: val } : row
                        )
                      );
                    }}
                    placeholder={`Nome do Anúncio #${idx + 1}`}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? "Salvando na Meta..." : "Salvar alterações"}
          </button>
        </div>
      </form>
      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          title={lightboxState.title}
          onClose={() => setLightboxState(null)}
        />
      )}
      <LocationPinMapModal
        open={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        companyId={companyId}
        initialQuery={locationInput}
        initialLocation={selectedLocation}
        initialRadiusKm={Number(locationRadiusKm) || 10}
        onConfirm={(pinLoc) => {
          setAudienceTouched(true);
          setSelectedLocation(pinLoc);
          setLocationInput(
            pinLoc.label.replace(/^📍\s*Pino Exato:\s*/i, "")
          );
          setLocationRadiusKm(String(pinLoc.radius_km ?? 10));
          setGeoResults([]);
        }}
      />
    </div>
  );
}

interface ScaleBudgetTarget {
  campaign: AdCampaignRecord;
  metaAdsetId: string | null;
  adId: string | null;
  label: string;
  actionKey: string;
  activeSiblingsCount: number;
}

function ScaleBudgetModal({
  companyId,
  target,
  onClose,
  onScaled,
}: {
  companyId: string;
  target: ScaleBudgetTarget;
  onClose: () => void;
  onScaled: (res: {
    previousBudgetCents: number;
    newBudgetCents: number;
    scope: "ADSET" | "CAMPAIGN";
    percent: number;
    pausedSiblingsCount: number;
  }) => void;
}) {
  const baseCents = Math.max(100, target.campaign.daily_budget_cents || 1000);
  const currency = target.campaign.currency || "BRL";
  const [percentInput, setPercentInput] = useState("20");
  const [budgetInput, setBudgetInput] = useState(
    ((baseCents * 1.2) / 100).toFixed(2)
  );
  const [pauseSiblings, setPauseSiblings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedPercent = Math.max(
    1,
    Math.min(500, Math.round(Number(percentInput.replace(",", ".")) || 0))
  );
  const parsedBudgetCents = Math.round(
    (Number(budgetInput.replace(",", ".")) || 0) * 100
  );

  function applyPercentValue(pct: number) {
    const clean = Math.max(1, Math.min(500, Math.round(pct)));
    setPercentInput(String(clean));
    setBudgetInput(((baseCents * (1 + clean / 100)) / 100).toFixed(2));
  }

  function handleBudgetFieldChange(val: string) {
    setBudgetInput(val);
    const num = Number(val.replace(",", "."));
    if (Number.isFinite(num) && num > baseCents / 100) {
      const nextPct = Math.round(((num * 100) / baseCents - 1) * 100);
      setPercentInput(String(Math.max(1, Math.min(500, nextPct))));
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isFinite(parsedPercent) || parsedPercent < 1) {
      setErrorMsg("Informe um percentual de aumento válido (mínimo 1%).");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "scale_campaign_budget",
          companyId,
          campaignId: target.campaign.id,
          metaAdsetId: target.metaAdsetId,
          focusAdId: target.adId,
          pauseSiblingAds: Boolean(target.adId && pauseSiblings),
          percent: parsedPercent,
        }),
      });
      const data = (await res.json()) as {
        previousBudgetCents?: number;
        newBudgetCents?: number;
        scope?: "ADSET" | "CAMPAIGN";
        pausedSiblingsCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Erro ao escalar orçamento na Meta Ads.");
      }
      onScaled({
        previousBudgetCents: data.previousBudgetCents ?? baseCents,
        newBudgetCents:
          data.newBudgetCents ??
          (parsedBudgetCents > baseCents
            ? parsedBudgetCents
            : Math.round(baseCents * (1 + parsedPercent / 100))),
        scope: data.scope || "ADSET",
        percent: parsedPercent,
        pausedSiblingsCount: data.pausedSiblingsCount ?? 0,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Falha ao aplicar escala na Meta Ads."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs">
      <form
        onSubmit={(e) => void handleConfirm(e)}
        className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
              Escalar Orçamento · Meta Ads
            </span>
            <h3 className="mt-1 truncate text-sm font-extrabold text-slate-900">
              {target.label}
            </h3>
            <p className="text-[11px] text-slate-500">
              Orçamento atual de referência:{" "}
              <strong className="text-slate-800">
                {formatMoney(baseCents / 100, currency)}/dia
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
          >
            Fechar
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700">
              Percentual de aumento (%)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[20, 30, 50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPercentValue(pct)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-extrabold transition ${
                    parsedPercent === pct
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  +{pct}%
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <input
                type="number"
                min={1}
                max={500}
                step={1}
                value={percentInput}
                onChange={(e) => {
                  setPercentInput(e.target.value);
                  const num = Number(e.target.value);
                  if (Number.isFinite(num) && num >= 1) {
                    setBudgetInput(
                      ((baseCents * (1 + num / 100)) / 100).toFixed(2)
                    );
                  }
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-extrabold text-slate-900 outline-none focus:border-emerald-500"
              />
              <span className="mt-1 block text-[10px] text-slate-500">
                Padrão seguro sugerido: +20%
              </span>
            </div>

            <div>
              <input
                type="number"
                min={1}
                step="0.01"
                value={budgetInput}
                onChange={(e) => handleBudgetFieldChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-extrabold text-emerald-700 outline-none focus:border-emerald-500"
              />
              <span className="mt-1 block text-[10px] text-slate-500">
                Novo orçamento estimado ({currency}/dia)
              </span>
            </div>
          </div>
        </div>

        {parsedPercent > 30 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
            Atenção: aumentos acima de 30% de uma só vez podem reiniciar a fase
            de aprendizado da Meta Ads e oscilar seu CPA nas primeiras 48h.
          </div>
        )}

        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
          <p>
            <strong>Importante sobre a Meta Ads:</strong> o orçamento diário
            sempre pertence ao <strong>Conjunto / Campanha</strong> (a Meta não
            permite verba exclusiva dentro de um único anúncio).
          </p>
          {target.adId && target.activeSiblingsCount > 0 && (
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-emerald-200 bg-white p-2.5 text-slate-800">
              <input
                type="checkbox"
                checked={pauseSiblings}
                onChange={(e) => setPauseSiblings(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-600"
              />
              <span>
                <strong>Focar 100% deste aumento só neste anúncio:</strong>{" "}
                pausar automaticamente os outros{" "}
                <strong>{target.activeSiblingsCount} anúncio(s)</strong> ativos
                deste conjunto para toda a nova verba ir para ele.
              </span>
            </label>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
          >
            {submitting
              ? "Aplicando na Meta..."
              : `Aplicar +${parsedPercent}% (${formatMoney(
                  parsedBudgetCents > 0
                    ? parsedBudgetCents / 100
                    : (baseCents * (1 + parsedPercent / 100)) / 100,
                  currency
                )}/dia)`}
          </button>
        </div>
      </form>
    </div>
  );
}

function EditAdModal({
  companyId,
  ad,
  onClose,
  onSaved,
}: {
  companyId: string;
  ad: AdCampaignAdRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [adName, setAdName] = useState(ad.ad_name || "");
  const [headline, setHeadline] = useState(ad.headline || "");
  const [primaryText, setPrimaryText] = useState(ad.primary_text || "");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const creativeChanged =
    headline.trim() !== (ad.headline || "").trim() ||
    primaryText.trim() !== (ad.primary_text || "").trim();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adName.trim()) {
      setErrorMsg("Informe o nome do anúncio.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_ad",
          companyId,
          adId: ad.id,
          adName: adName.trim(),
          headline: headline.trim(),
          primaryText: primaryText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao atualizar anúncio na Meta.");
      }
      onSaved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao atualizar anúncio."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 backdrop-blur-xs sm:p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Editar Anúncio na Meta Ads
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Altera o nome e/ou os textos do criativo diretamente no anúncio
              existente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700">
              Nome do Anúncio (identificação interna e na Meta)
            </label>
            <input
              maxLength={120}
              value={adName}
              onChange={(e) => setAdName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700">
              Título (Headline — até 90 caracteres)
            </label>
            <input
              maxLength={90}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700">
              Texto principal (Legenda do anúncio)
            </label>
            <textarea
              rows={4}
              value={primaryText}
              onChange={(e) => setPrimaryText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
            />
          </div>

          {creativeChanged && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <strong>Aviso:</strong> Ao alterar Título ou Texto Principal, a
              Meta cria um novo AdCreative vinculado a este anúncio e ele passa
              novamente por revisão automática (se mudar apenas o Nome do
              Anúncio, não entra em revisão).
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? "Atualizando na Meta..." : "Salvar anúncio"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function CampaignsPanel({
  companyId,
  companyName,
  publishedPosts,
  topics = [],
  refreshKey,
  onOpenBoostModal,
  onOpenIntegrations,
  onUseHookInStudio,
  onAccountsLoaded,
  onPostsEngagementSynced,
}: {
  companyId: string;
  companyName?: string;
  publishedPosts: PostHistoryItem[];
  topics?: Topic[];
  refreshKey: number;
  onOpenBoostModal: (post: PostHistoryItem) => void;
  onOpenIntegrations: () => void;
  onUseHookInStudio: (hookPrompt: string) => void;
  onAccountsLoaded?: (accounts: AdAccountConfig[]) => void;
  onPostsEngagementSynced?: (updatedPosts: Record<string, PostOrganicMetrics>) => void;
}) {
  const [state, setState] = useState<AdsDashboardStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [addCreativesTarget, setAddCreativesTarget] =
    useState<AdCampaignRecord | null>(null);
  const [editCampaignTarget, setEditCampaignTarget] =
    useState<AdCampaignRecord | null>(null);
  const [editGoalsTarget, setEditGoalsTarget] =
    useState<AdCampaignRecord | null>(null);
  const [duplicateCampaignTarget, setDuplicateCampaignTarget] =
    useState<AdCampaignRecord | null>(null);
  const [duplicateAdSetTarget, setDuplicateAdSetTarget] = useState<{
    campaign: AdCampaignRecord;
    group: CampaignAdSetGroup;
  } | null>(null);
  const [editAdTarget, setEditAdTarget] = useState<AdCampaignAdRecord | null>(
    null
  );
  const [scaleBudgetTarget, setScaleBudgetTarget] =
    useState<ScaleBudgetTarget | null>(null);
  const [expandedCampaignIds, setExpandedCampaignIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedAdSetKeys, setExpandedAdSetKeys] = useState<
    Record<string, boolean>
  >({});
  const [expandedAdIds, setExpandedAdIds] = useState<Record<string, boolean>>(
    {}
  );
  const [readyPostsExpanded, setReadyPostsExpanded] = useState(false);
  type NoticeItem = {
    type: "success" | "warning" | "error";
    text: string;
    anchorId?: string;
    anchorLabel?: string;
  };
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const setNotice = useCallback((next: NoticeItem | NoticeItem[] | null) => {
    if (!next) {
      setNotices([]);
    } else {
      setNotices(Array.isArray(next) ? next : [next]);
    }
  }, []);

  const [remoteBusinesses, setRemoteBusinesses] = useState<
    RemoteMetaBusiness[]
  >([]);
  const [remoteAccounts, setRemoteAccounts] = useState<RemoteMetaAdAccount[]>(
    []
  );
  const [remoteWarnings, setRemoteWarnings] = useState<string[]>([]);
  const [hasSearchedRemote, setHasSearchedRemote] = useState(false);
  const [showIneligibleRemote, setShowIneligibleRemote] = useState(false);
  const [permissions, setPermissions] = useState<AdsPermissionsState | null>(
    null
  );
  const [advisor, setAdvisor] = useState<AdsAdvisorReport | null>(null);
  const [advisorModalOpen, setAdvisorModalOpen] = useState(false);
  const [advisorModalError, setAdvisorModalError] = useState<string | null>(
    null
  );
  const [metricsDiagnosis, setMetricsDiagnosis] =
    useState<AdsMetricsAIDiagnosis | null>(null);
  const [diagnosisModalOpen, setDiagnosisModalOpen] = useState(false);
  const [diagnosisModalScope, setDiagnosisModalScope] = useState<string>("");
  const [diagnosisModalCampaignId, setDiagnosisModalCampaignId] = useState<
    string | null
  >(null);
  const [diagnosisModalError, setDiagnosisModalError] = useState<string | null>(
    null
  );
  const [diagnosisBarVisible, setDiagnosisBarVisible] = useState(false);
  const [advisorBarVisible, setAdvisorBarVisible] = useState(false);
  const [openingPdfType, setOpeningPdfType] = useState<
    "diagnosis" | "advisor" | null
  >(null);
  const [selectedWindow, setSelectedWindow] = useState<AdInsightsWindow>("7d");
  const perfDefaultEndDate = getLocalIsoDate(0);
  const perfDefaultStartDate = getLocalIsoDate(-6);
  const [perfStartDate, setPerfStartDate] = useState<string>(() =>
    getLocalIsoDate(-6)
  );
  const [perfEndDate, setPerfEndDate] = useState<string>(() =>
    getLocalIsoDate(0)
  );
  const perfDateMeta = resolveDateRangeMeta(
    perfStartDate,
    perfEndDate,
    perfDefaultStartDate,
    perfDefaultEndDate
  );
  const [accountFilter, setAccountFilter] = useState<string>("ALL");
  const [providerFilter, setProviderFilter] = useState<"ALL" | AdProvider>("ALL");
  const [postSortBy, setPostSortBy] = useState<"RECENT" | "ENGAGEMENT">(
    "RECENT"
  );
  const [readyCategoryFilter, setReadyCategoryFilter] =
    useState<string>("ALL");
  const [readyPostTopicFilter, setReadyPostTopicFilter] =
    useState<string>("ALL");
  const [engagementPermInfo, setEngagementPermInfo] = useState<{
    has_instagram_manage_insights: boolean;
    has_read_insights: boolean;
    missing_insights_scopes: string[];
  } | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    title: string;
  } | null>(null);
  const [deleteConfirmRequest, setDeleteConfirmRequest] =
    useState<DoubleConfirmRequest | null>(null);
  const [accountBillingMap, setAccountBillingMap] = useState<
    Record<string, AdAccountBillingInfo>
  >({});
  const [loadingBilling, setLoadingBilling] = useState(false);

  // Formulário de Conta de Anúncios & Perfil decide() (fechado por padrão)
  const [accountFormMode, setAccountFormMode] = useState<
    "closed" | "create" | "edit"
  >("closed");
  const [editingAccountRowId, setEditingAccountRowId] = useState<string | null>(
    null
  );
  const [accId, setAccId] = useState("");
  const [accName, setAccName] = useState("");
  const [accBusinessId, setAccBusinessId] = useState("");
  const [accBusinessName, setAccBusinessName] = useState("");
  const [accCurrency, setAccCurrency] = useState("BRL");
  const [accStatus, setAccStatus] = useState<number | null>(null);
  const [cpaMax, setCpaMax] = useState("35");
  const [roasMin, setRoasMin] = useState("2");
  const [minClicks, setMinClicks] = useState("50");
  const [defaultLink, setDefaultLink] = useState("");
  const [baseLocation, setBaseLocation] = useState("Brasil");
  const [autoPause, setAutoPause] = useState(false);
  const [accIsDefault, setAccIsDefault] = useState(false);

  const resetAndCloseAccountForm = useCallback(() => {
    setAccId("");
    setAccName("");
    setAccBusinessId("");
    setAccBusinessName("");
    setAccCurrency("BRL");
    setAccStatus(null);
    setCpaMax("35");
    setRoasMin("2");
    setMinClicks("50");
    setDefaultLink("");
    setBaseLocation("Brasil");
    setAutoPause(false);
    setAccIsDefault(false);
    setEditingAccountRowId(null);
    setAccountFormMode("closed");
  }, []);

  useEffect(() => {
    resetAndCloseAccountForm();
    setAdvisor(null);
    setAdvisorModalOpen(false);
    setAdvisorModalError(null);
    setAdvisorBarVisible(false);
    setMetricsDiagnosis(null);
    setDiagnosisModalOpen(false);
    setDiagnosisModalError(null);
    setDiagnosisModalCampaignId(null);
    setDiagnosisBarVisible(false);
    setRemoteBusinesses([]);
    setRemoteAccounts([]);
    setAccountBillingMap({});
  }, [companyId, resetAndCloseAccountForm]);

  useEffect(() => {
    if (!diagnosisModalOpen && !advisorModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDiagnosisModalOpen(false);
        setAdvisorModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [diagnosisModalOpen, advisorModalOpen]);

  const applyAccountToForm = useCallback((acc: AdAccountConfig) => {
    setAccId(acc.ad_account_id);
    setAccName(acc.account_name || acc.ad_account_id);
    setAccBusinessId(acc.business_id || "");
    setAccBusinessName(acc.business_name || "");
    setAccCurrency(acc.currency || "BRL");
    setAccStatus(acc.account_status ?? null);
    setCpaMax(String(acc.cpa_maximo ?? 35));
    setRoasMin(String(acc.roas_minimo ?? 2));
    setMinClicks(String(acc.amostra_minima_cliques ?? 50));
    setDefaultLink(acc.link_destino_padrao || "");
    setBaseLocation(acc.localizacao_base || "Brasil");
    setAutoPause(Boolean(acc.auto_pause_enabled));
    setAccIsDefault(Boolean(acc.is_default));
    setEditingAccountRowId(acc.id);
    setAccountFormMode("edit");
  }, []);

  const handleStartNewAccount = useCallback(() => {
    setAccId("");
    setAccName("");
    setAccBusinessId("");
    setAccBusinessName("");
    setAccCurrency("BRL");
    setAccStatus(null);
    setCpaMax("35");
    setRoasMin("2");
    setMinClicks("50");
    setDefaultLink("");
    setBaseLocation("Brasil");
    setAutoPause(false);
    setAccIsDefault((state?.ad_accounts.length || 0) === 0);
    setEditingAccountRowId(null);
    setAccountFormMode("create");
  }, [state?.ad_accounts.length]);

  const fetchAccountsBilling = useCallback(async () => {
    setLoadingBilling(true);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fetch_accounts_billing", companyId }),
      });
      const data = (await res.json()) as {
        billing?: Record<string, AdAccountBillingInfo>;
      };
      if (res.ok && data.billing) {
        setAccountBillingMap(data.billing);
      }
    } catch {
      // ignora silenciosamente se falhar em segundo plano
    } finally {
      setLoadingBilling(false);
    }
  }, [companyId]);

  const fetchAdsState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/ads?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao carregar campanhas.");
      const parsed = data as AdsDashboardStateResponse;
      setState(parsed);
      onAccountsLoaded?.(parsed.ad_accounts || []);
      if (parsed.has_meta_token && (parsed.ad_accounts || []).length > 0) {
        void fetchAccountsBilling();
      }
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao carregar campanhas.",
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, fetchAccountsBilling, onAccountsLoaded]);

  useEffect(() => {
    void fetchAdsState();
  }, [fetchAdsState, refreshKey]);

  async function handleListRemoteAccounts() {
    setBusyAction("list_remote");
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_meta_ad_accounts",
          companyId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao buscar contas Meta.");
      const list = (data.remote_accounts || []) as RemoteMetaAdAccount[];
      const bms = (data.businesses || []) as RemoteMetaBusiness[];
      const warnings = Array.isArray(data.warnings)
        ? (data.warnings as string[])
        : [];
      const updatedSaved = Array.isArray(data.saved_accounts)
        ? (data.saved_accounts as AdAccountConfig[])
        : null;
      setRemoteBusinesses(bms);
      setRemoteAccounts(list);
      setRemoteWarnings(warnings);
      setHasSearchedRemote(true);
      setShowIneligibleRemote(false);
      setPermissions((data.permissions || null) as AdsPermissionsState | null);
      if (updatedSaved) {
        setState((prev) =>
          prev
            ? {
                ...prev,
                ad_accounts: updatedSaved,
                default_ad_account:
                  updatedSaved.find((a) => a.is_default) ||
                  updatedSaved[0] ||
                  null,
              }
            : prev
        );
        onAccountsLoaded?.(updatedSaved);
      }
      const updatedBmCount = Number(data.updated_bm_count || 0);
      const eligibleCount = list.filter(
        (acc) => acc.matches_company_page !== false
      ).length;
      const hiddenCount = list.length - eligibleCount;

      if (list.length === 0) {
        setNotice({
          type: "error",
          text:
            warnings[0] ||
            "Nenhuma conta de anúncios retornada pelo token da Meta. Veja o diagnóstico abaixo.",
        });
      } else if (eligibleCount === 0) {
        const pageRef =
          (data.company_fb_page_id as string | null) || state?.fb_page_id;
        setNotice({
          type: "error",
          text: `${list.length} conta(s) encontrada(s) na Meta, mas todas ficaram ocultas por pertencerem a outra BM ou não incluírem a Página desta empresa${pageRef ? ` (${pageRef})` : ""}. Clique em "Ver ${hiddenCount} conta(s) ocultada(s)" abaixo para diagnosticar.`,
        });
      } else {
        setNotice({
          type: "success",
          text:
            bms.length > 0
              ? `${bms.length} BM(s) e ${eligibleCount} conta(s) elegível(is) encontrada(s) na Meta${
                  updatedBmCount > 0
                    ? ` (${updatedBmCount} conta(s) conectada(s) associada(s) à BM automaticamente)`
                    : ""
                }${hiddenCount > 0 ? ` • ${hiddenCount} ocultada(s) de outra Página` : ""}.`
              : `${eligibleCount} conta(s) de anúncio encontrada(s) na Meta${hiddenCount > 0 ? ` (${hiddenCount} ocultada(s) de outra Página)` : ""}.`,
        });
      }
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao consultar Meta Ads.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleImportBusinessAccounts(
    groupKey: string,
    groupLabel: string,
    groupAccounts: RemoteMetaAdAccount[]
  ) {
    if (groupAccounts.length === 0) return;
    setBusyAction(`import-bm-${groupKey}`);
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import_bm_ad_accounts",
          companyId,
          accounts: groupAccounts.map((acc) => ({
            ad_account_id: acc.id,
            account_name: acc.name,
            currency: acc.currency,
            account_status: acc.account_status,
            business_id: acc.business_id || null,
            business_name: acc.business_name || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao importar contas da BM.");
      await fetchAdsState();
      setNotice({
        type: "success",
        text: `${groupAccounts.length} conta(s) de "${groupLabel}" sincronizada(s) nesta empresa!`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao importar contas da BM.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveAdAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accId.trim()) {
      setNotice({
        type: "error",
        text: "Informe ou selecione o ID da conta de anúncios (ex: act_123456).",
      });
      return;
    }
    setBusyAction("save_account");
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_ad_account",
          companyId,
          ad_account_id: accId.trim(),
          account_name: accName.trim() || accId.trim(),
          business_id: accBusinessId.trim() || null,
          business_name: accBusinessName.trim() || null,
          currency: accCurrency.trim() || "BRL",
          account_status: accStatus,
          is_default: accIsDefault,
          cpa_maximo: Number(cpaMax) || 35,
          roas_minimo: Number(roasMin) || 2,
          amostra_minima_cliques: Number(minClicks) || 50,
          link_destino_padrao: defaultLink.trim() || null,
          localizacao_base: baseLocation.trim() || "Brasil",
          auto_pause_enabled: autoPause,
          preferred_ai_provider: "AUTO",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao salvar conta.");
      await fetchAdsState();
      resetAndCloseAccountForm();
      setNotice({
        type: "success",
        text: "Conta de anúncios e perfil de decisão salvos com sucesso!",
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar conta.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetDefaultAdAccount(acc: AdAccountConfig) {
    setBusyAction(`default-acc-${acc.id}`);
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_default_ad_account",
          companyId,
          accountRowId: acc.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao definir conta padrão.");
      }
      await fetchAdsState();
      setNotice({
        type: "success",
        text: `Conta "${acc.account_name}" definida como padrão desta empresa.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao alterar conta padrão.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  function handleDeleteAdAccount(acc: AdAccountConfig) {
    setDeleteConfirmRequest({
      title: "Remover conta de anúncios",
      itemName: `${acc.account_name} (${acc.ad_account_id})`,
      description:
        "A conta de anúncios será removida da lista desta empresa (campanhas já criadas na Meta Ads permanecem no histórico).",
      confirmCheckboxLabel: `Sim, desejo remover a conta "${acc.account_name}".`,
      confirmButtonLabel: "Remover Conta",
      onConfirm: async () => {
        setBusyAction(`delete-acc-${acc.id}`);
        setNotice(null);
        try {
          const res = await fetch("/api/ads", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "delete_ad_account",
              companyId,
              accountRowId: acc.id,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Erro ao remover conta.");
          if (editingAccountRowId === acc.id || accId === acc.ad_account_id) {
            resetAndCloseAccountForm();
          }
          if (accountFilter === acc.ad_account_id) {
            setAccountFilter("ALL");
          }
          await fetchAdsState();
          setNotice({
            type: "success",
            text: `Conta "${acc.account_name}" removida da lista desta empresa.`,
          });
        } catch (err) {
          setNotice({
            type: "error",
            text: err instanceof Error ? err.message : "Erro ao remover conta.",
          });
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  async function handleRefreshMetrics() {
    setBusyAction("refresh_metrics");
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh_metrics", companyId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao atualizar métricas.");
      if (data.state) {
        setState(data.state as AdsDashboardStateResponse);
      } else {
        await fetchAdsState();
      }
      void fetchAccountsBilling();
      const sum = data.summary as {
        campaignsUpdated?: number;
        metadataSynced?: number;
        autoPaused?: number;
        errors?: string[];
      };
      setNotice({
        type: sum?.errors?.length ? "error" : "success",
        text:
          sum?.errors?.length
            ? `Sincronização concluída (${sum.campaignsUpdated || 0} campanhas, ${sum.metadataSynced || 0} atualizações cadastrais), avisos: ${sum.errors.join("; ")}`
            : `Sincronizado com a Meta (${sum?.metadataSynced || 0} ajuste(s) cadastrais, ${sum?.campaignsUpdated || 0} campanha(s) em métricas, ${sum?.autoPaused || 0} auto-pausada(s)).`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao atualizar métricas.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLoadAdvisor() {
    setBusyAction("advisor");
    setNotice(null);
    setAdvisorModalError(null);
    setAdvisorModalOpen(true);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "get_advisor",
          companyId,
          aiProvider: "AUTO",
          adAccountId: accountFilter !== "ALL" ? accountFilter : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao gerar recomendações.");
      const adv = data.advice as AdsAdvisorReport;
      setAdvisor(adv);
      setAdvisorBarVisible(true);
      if (adv.fallback_notice) {
        setNotice({
          type: "error",
          text: adv.fallback_notice,
        });
      } else {
        setNotice(null);
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Erro no Consultor IA.";
      setAdvisorModalError(errMsg);
      setNotice({
        type: "error",
        text: errMsg,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAnalyzeMetricsWithAI(campaignId?: string) {
    const scopeLabel = campaignId
      ? state?.campaigns.find((c) => c.id === campaignId)?.name ||
        "Campanha selecionada"
      : accountFilter !== "ALL"
        ? (() => {
            const matchedAcc = state?.ad_accounts.find(
              (a) => a.ad_account_id === accountFilter
            );
            return matchedAcc
              ? formatAccountDisplayLabel(matchedAcc)
              : accountFilter;
          })()
        : "Todas as contas";

    setBusyAction(campaignId ? `metrics-ai-${campaignId}` : "metrics-ai");
    setNotice(null);
    setDiagnosisModalScope(scopeLabel);
    setDiagnosisModalCampaignId(campaignId || null);
    setDiagnosisModalError(null);
    setDiagnosisModalOpen(true);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "analyze_metrics_ai",
          companyId,
          campaignId: campaignId || null,
          adAccountId: accountFilter !== "ALL" ? accountFilter : null,
          aiProvider: "AUTO",
          window: selectedWindow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao analisar métricas com IA.");
      }
      const diag = data.diagnosis as AdsMetricsAIDiagnosis;
      setMetricsDiagnosis(diag);
      setDiagnosisBarVisible(true);
      if (diag.fallback_notice) {
        setNotice({
          type: "error",
          text: diag.fallback_notice,
        });
      } else {
        setNotice(null);
      }
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : "Erro ao gerar diagnóstico de métricas com IA.";
      setDiagnosisModalError(errMsg);
      setNotice({
        type: "error",
        text: errMsg,
      });
    } finally {
      setBusyAction(null);
    }
  }

  function resolveActiveAccountLabel(): string {
    if (accountFilter !== "ALL") {
      const matched = state?.ad_accounts.find(
        (a) => a.ad_account_id === accountFilter
      );
      return matched ? formatAccountDisplayLabel(matched) : accountFilter;
    }
    if (state?.default_ad_account) {
      return formatAccountDisplayLabel(state.default_ad_account);
    }
    return "Todas as Contas";
  }

  async function handleOpenDiagnosisPdf() {
    if (!metricsDiagnosis || openingPdfType !== null) return;
    const previewWin =
      typeof window !== "undefined" ? window.open("", "_blank") : null;
    setOpeningPdfType("diagnosis");
    try {
      const { openMetricsDiagnosisPdf } = await import("@/lib/ads-report-pdf");
      await openMetricsDiagnosisPdf(
        {
          companyName: companyName || "Empresa",
          accountLabel: resolveActiveAccountLabel(),
          windowLabel: selectedWindow,
          diagnosis: metricsDiagnosis,
        },
        previewWin
      );
    } catch (err) {
      if (previewWin && !previewWin.closed) previewWin.close();
      const msg =
        err instanceof Error
          ? err.message
          : "Erro ao gerar PDF do diagnóstico.";
      setDiagnosisModalError(msg);
      setNotice({ type: "error", text: msg });
    } finally {
      setOpeningPdfType(null);
    }
  }

  async function handleOpenAdvisorPdf() {
    if (!advisor || openingPdfType !== null) return;
    const previewWin =
      typeof window !== "undefined" ? window.open("", "_blank") : null;
    setOpeningPdfType("advisor");
    try {
      const { openAdvisorReportPdf } = await import("@/lib/ads-report-pdf");
      await openAdvisorReportPdf(
        {
          companyName: companyName || "Empresa",
          accountLabel: resolveActiveAccountLabel(),
          advisor,
        },
        previewWin
      );
    } catch (err) {
      if (previewWin && !previewWin.closed) previewWin.close();
      const msg =
        err instanceof Error
          ? err.message
          : "Erro ao gerar PDF do Consultor IA.";
      setAdvisorModalError(msg);
      setNotice({ type: "error", text: msg });
    } finally {
      setOpeningPdfType(null);
    }
  }

  async function handleToggleCampaignStatus(
    cmp: AdCampaignRecord,
    nextStatus: "ACTIVE" | "PAUSED" | "ARCHIVED"
  ) {
    const executeToggle = async () => {
      setBusyAction(`status-${cmp.id}`);
      setNotice(null);
      try {
        const res = await fetch("/api/ads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle_status",
            companyId,
            campaignId: cmp.id,
            status: nextStatus,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Erro ao alterar status.");
        await fetchAdsState();
        setNotice({
          type: "success",
          text: `Campanha "${cmp.name}" alterada para ${nextStatus}.`,
        });
      } catch (err) {
        setNotice({
          type: "error",
          text: err instanceof Error ? err.message : "Erro ao alterar status.",
        });
      } finally {
        setBusyAction(null);
      }
    };

    if (
      nextStatus === "ACTIVE" &&
      typeof window !== "undefined" &&
      !window.confirm(
        `Confirmar ativação da campanha "${cmp.name}" (${formatMoney(
          cmp.daily_budget_cents / 100,
          cmp.currency
        )}/dia) na Meta Ads?`
      )
    ) {
      return;
    }

    if (nextStatus === "ARCHIVED") {
      setDeleteConfirmRequest({
        title: "Arquivar campanha na Meta Ads",
        itemName: cmp.name,
        description:
          "A campanha será arquivada permanentemente na Meta Ads e encerrada no monitoramento.",
        confirmCheckboxLabel: `Sim, tenho certeza e desejo arquivar "${cmp.name}".`,
        confirmButtonLabel: "Arquivar Campanha",
        onConfirm: executeToggle,
      });
      return;
    }

    await executeToggle();
  }

  function handleScaleCampaignBudget(params: {
    campaignId: string;
    metaAdsetId?: string | null;
    adId?: string | null;
    label: string;
    actionKey: string;
  }) {
    const cmp = (state?.campaigns || []).find((c) => c.id === params.campaignId);
    if (!cmp) return;

    const targetAdsetId =
      params.metaAdsetId && params.metaAdsetId !== "__default__"
        ? params.metaAdsetId
        : cmp.meta_adset_id || null;

    const activeSiblingsCount = params.adId
      ? (cmp.ads || []).filter((a) => {
          if (a.id === params.adId) return false;
          if (a.status !== "ACTIVE" || !a.meta_ad_id) return false;
          if (targetAdsetId && a.meta_adset_id) {
            return a.meta_adset_id === targetAdsetId;
          }
          return true;
        }).length
      : 0;

    setScaleBudgetTarget({
      campaign: cmp,
      metaAdsetId: targetAdsetId,
      adId: params.adId || null,
      label: params.label,
      actionKey: params.actionKey,
      activeSiblingsCount,
    });
  }

  function openAdsDoubleConfirmDelete(params: {
    title: string;
    itemName: string;
    description: string;
    confirmCheckboxLabel: string;
    confirmButtonLabel: string;
    busyKey: string;
    payload: Record<string, unknown>;
    successText: string;
  }) {
    setDeleteConfirmRequest({
      title: params.title,
      itemName: params.itemName,
      description: params.description,
      confirmCheckboxLabel: params.confirmCheckboxLabel,
      confirmButtonLabel: params.confirmButtonLabel,
      onConfirm: async () => {
        setBusyAction(params.busyKey);
        setNotice(null);
        try {
          const res = await fetch("/api/ads", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              companyId,
              ...params.payload,
            }),
          });
          const data = await res.json();
          if (!res.ok)
            throw new Error(data.error || "Erro ao excluir item.");
          await fetchAdsState();
          setNotice({
            type: "success",
            text: params.successText,
          });
        } catch (err) {
          setNotice({
            type: "error",
            text: err instanceof Error ? err.message : "Erro ao excluir.",
          });
        } finally {
          setBusyAction(null);
        }
      },
    });
  }

  function handleDeleteCampaign(cmp: AdCampaignRecord) {
    openAdsDoubleConfirmDelete({
      title: "Excluir campanha",
      itemName: cmp.name,
      description:
        "Esta campanha (junto com seus conjuntos e anúncios vinculados) será excluída/arquivada na Meta e removida do painel do PilotFlow.",
      confirmCheckboxLabel: `Sim, tenho certeza e desejo excluir permanentemente a campanha "${cmp.name}".`,
      confirmButtonLabel: "Excluir Campanha",
      busyKey: `delete-${cmp.id}`,
      payload: {
        action: "delete_campaign",
        campaignId: cmp.id,
      },
      successText: `Campanha "${cmp.name}" excluída com sucesso.`,
    });
  }

  function handleDeleteAdSet(cmp: AdCampaignRecord, grp: CampaignAdSetGroup) {
    openAdsDoubleConfirmDelete({
      title: "Excluir conjunto de anúncios",
      itemName: grp.name,
      description:
        "Este conjunto e os anúncios vinculados a ele serão excluídos/arquivados na Meta e removidos do painel do PilotFlow.",
      confirmCheckboxLabel: `Sim, tenho certeza e desejo excluir permanentemente o conjunto "${grp.name}".`,
      confirmButtonLabel: "Excluir Conjunto",
      busyKey: `delete-adset-${cmp.id}-${grp.id}`,
      payload: {
        action: "delete_adset",
        campaignId: cmp.id,
        metaAdsetId: grp.id !== "__default__" ? grp.id : cmp.meta_adset_id || "__default__",
      },
      successText: `Conjunto "${grp.name}" excluído com sucesso.`,
    });
  }

  function handleDeleteAd(cmp: AdCampaignRecord, ad: AdCampaignAdRecord) {
    const adLabel = ad.headline || ad.ad_name;
    openAdsDoubleConfirmDelete({
      title: "Excluir anúncio",
      itemName: adLabel,
      description:
        "Este anúncio será excluído/arquivado na Meta e removido do conjunto no painel do PilotFlow.",
      confirmCheckboxLabel: `Sim, tenho certeza e desejo excluir permanentemente o anúncio "${adLabel}".`,
      confirmButtonLabel: "Excluir Anúncio",
      busyKey: `delete-ad-${ad.id}`,
      payload: {
        action: "delete_ad",
        campaignId: cmp.id,
        adId: ad.id,
      },
      successText: `Anúncio "${adLabel}" excluído com sucesso.`,
    });
  }

  async function handleToggleAdStatus(
    ad: AdCampaignAdRecord,
    nextStatus: "ACTIVE" | "PAUSED"
  ) {
    if (
      nextStatus === "ACTIVE" &&
      typeof window !== "undefined" &&
      !window.confirm(
        `Ativar apenas o anúncio "${ad.headline || ad.ad_name}" na Meta Ads?`
      )
    ) {
      return;
    }
    setBusyAction(`ad-status-${ad.id}`);
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_ad_status",
          companyId,
          adId: ad.id,
          status: nextStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Erro ao alterar status do anúncio.");
      await fetchAdsState();
      setNotice({
        type: "success",
        text: `Anúncio "${ad.headline || ad.ad_name}" alterado para ${nextStatus}.`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao alterar status do anúncio.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncPostEngagement() {
    setBusyAction("sync_engagement");
    setNotice(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_post_engagement",
          companyId,
          limit: 25,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao buscar engajamento na Meta.");
      }
      if (data.updatedPosts) {
        onPostsEngagementSynced?.(
          data.updatedPosts as Record<string, PostOrganicMetrics>
        );
      }
      if (data.permissions) {
        setEngagementPermInfo(data.permissions);
      }
      const missing: string[] = data.permissions?.missing_insights_scopes || [];
      setNotice({
        type: "success",
        text:
          missing.length > 0
            ? `Curtidas e comentários atualizados em ${data.syncedCount || 0} post(s). Para liberar Visualizações/Alcance, adicione: ${missing.join(", ")}.`
            : `Engajamento orgânico completo atualizado em ${data.syncedCount || 0} post(s)!`,
      });
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao sincronizar engajamento.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  const eligiblePosts = publishedPosts.filter(
    (p) => p.status === "PUBLISHED" && (Boolean(p.ig_post_id) || Boolean(p.fb_post_id))
  );
  const topicMetaMap = buildTopicMetaMap(topics);
  const readyCategoryOptions = buildPostCategoryOptions(eligiblePosts, topics);
  const effectiveReadyCategoryFilter =
    readyCategoryFilter === "ALL" ||
    readyCategoryOptions.some((o) => o.value === readyCategoryFilter)
      ? readyCategoryFilter
      : "ALL";
  const readyTopicOptions = buildPostSpecificTopicOptions(
    eligiblePosts,
    effectiveReadyCategoryFilter,
    topics
  );
  const effectiveReadyTopicFilter =
    readyPostTopicFilter === "ALL" ||
    readyTopicOptions.some((o) => o.value === readyPostTopicFilter)
      ? readyPostTopicFilter
      : "ALL";
  const filteredEligiblePosts = eligiblePosts.filter((p) => {
    if (
      effectiveReadyCategoryFilter !== "ALL" &&
      getPostCategoryKey(p, topicMetaMap) !== effectiveReadyCategoryFilter
    ) {
      return false;
    }
    if (
      effectiveReadyTopicFilter !== "ALL" &&
      getPostSpecificTopicKey(p) !== effectiveReadyTopicFilter
    ) {
      return false;
    }
    return true;
  });
  const topEngagementScore = filteredEligiblePosts.reduce(
    (max, p) => Math.max(max, p.organic_metrics?.engagement_score || 0),
    0
  );
  const readyPosts = [...filteredEligiblePosts]
    .sort((a, b) => {
      if (postSortBy === "ENGAGEMENT") {
        const diff =
          (b.organic_metrics?.engagement_score ?? -1) -
          (a.organic_metrics?.engagement_score ?? -1);
        if (diff !== 0) return diff;
      }
      return b.created_at.localeCompare(a.created_at);
    })
    .slice(0, 9);

  return (
    <div className="space-y-6">
      {/* Cabeçalho Campanhas */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Campanhas</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Impulsione posts orgânicos já publicados reaproveitando curtidas e
            comentários, com criação segura em modo PAUSADO e monitoramento
            automático.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`rounded-full px-2.5 py-0.5 font-bold ${
                state?.has_meta_token
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              Meta Ads (IG &amp; FB):{" "}
              {state?.has_meta_token ? "Token Conectado" : "Token Pendente"}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-bold text-slate-600">
              TikTok Ads{" "}
              <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] text-amber-800">
                Em breve
              </span>
            </span>
            {!state?.has_meta_token && (
              <button
                type="button"
                onClick={onOpenIntegrations}
                className="font-bold text-indigo-600 underline hover:text-indigo-800"
              >
                Configurar token em Integrações →
              </button>
            )}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleRefreshMetrics}
            className="w-full rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-center text-xs font-extrabold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60 sm:w-auto"
          >
            {busyAction === "refresh_metrics"
              ? "Sincronizando..."
              : "Sincronizar Meta & Métricas"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleAnalyzeMetricsWithAI()}
            className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-center text-xs font-extrabold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60 sm:w-auto"
          >
            {busyAction === "metrics-ai"
              ? "Analisando métricas..."
              : "Diagnóstico IA (Métricas)"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleLoadAdvisor}
            className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-center text-xs font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60 sm:w-auto"
          >
            {busyAction === "advisor"
              ? "Analisando..."
              : "Consultor IA (Verba & Copy)"}
          </button>
          <a
            href={METRICS_CALCULATOR_XLSX_URL}
            target="_blank"
            rel="noopener noreferrer"
            download="Calculadora-de-Metricas-PilotFlow.xlsx"
            title="Baixar planilha Calculadora de Métricas (.xlsx)"
            className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-center text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 sm:w-auto"
          >
            Calculadora de Métricas (.xlsx) ⬇
          </a>
        </div>
      </div>

      <details className="rounded-2xl border border-slate-200 bg-white/90 px-4 py-3 text-[11px] text-slate-600 shadow-sm">
        <summary className="cursor-pointer font-bold text-slate-800 hover:text-indigo-700">
          Como usar Sincronização, Diagnóstico de Métricas e Consultor?
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed">
          <li>
            <strong>Motores de IA (padrão das Integrações):</strong> o{" "}
            <strong>Diagnóstico IA (Métricas)</strong> (
            {state?.ai_service_preferences?.ads_diagnosis?.model || "padrão"}) e
            o <strong>Consultor IA (Verba &amp; Copy)</strong> (
            {state?.ai_service_preferences?.ads_advisor?.model || "padrão"})
            seguem o provedor e modelo escolhidos na aba{" "}
            <strong>Integrações</strong> desta empresa (ou eventual
            override definido na Conta/Campanha).
          </li>
          <li>
            <strong>Sincronizar Meta &amp; Métricas:</strong> puxa os números
            mais recentes (4d, 7d, 14d, 30d), status real e alterações feitas no
            Gerenciador da Meta. Rode antes de pedir análises se acabou de editar
            ou ativar algo por lá.
          </li>
          <li>
            <strong>Diagnóstico IA (Métricas):</strong> lê as métricas da janela
            selecionada ({selectedWindow}) respeitando o filtro de{" "}
            <strong>Conta</strong> abaixo (ou analisa uma única campanha pelo
            botão <strong>Analisar IA</strong> no card dela).
          </li>
          <li>
            <strong>Consultor IA (Verba &amp; Copy):</strong> recomenda onde
            escalar ou pausar verba e cria 3 ganchos novos de copy para testar no
            Estúdio Manual.
          </li>
        </ul>
      </details>

      <FloatingNoticeToast
        items={notices.map((n, idx) => ({
          id: `cmp-notice-${idx}-${n.type}`,
          type: n.type,
          text: n.text,
          actionLabel: n.anchorId ? n.anchorLabel || "Ver" : undefined,
          onAction: n.anchorId
            ? () => {
                if (
                  n.anchorId === "diagnostico-ia-metricas" &&
                  metricsDiagnosis
                ) {
                  setDiagnosisModalScope(metricsDiagnosis.scope_label);
                  setDiagnosisModalCampaignId(
                    metricsDiagnosis.campaign_id || null
                  );
                  setDiagnosisModalError(null);
                  setDiagnosisModalOpen(true);
                  return;
                }
                if (n.anchorId === "consultor-ia-verba" && advisor) {
                  setAdvisorModalError(null);
                  setAdvisorModalOpen(true);
                  return;
                }
                document
                  .getElementById(n.anchorId!)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }
            : undefined,
        }))}
        onDismiss={(idx) =>
          setNotices((prev) => prev.filter((_, i) => i !== idx))
        }
      />

      {((metricsDiagnosis && diagnosisBarVisible) ||
        (advisor && advisorBarVisible)) && (
        <div className="space-y-2">
          {metricsDiagnosis && diagnosisBarVisible && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              <span className="min-w-0 flex-1">
                Diagnóstico executado por {metricsDiagnosis.provider_used} —{" "}
                {metricsDiagnosis.scope_label}.
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDiagnosisModalScope(metricsDiagnosis.scope_label);
                    setDiagnosisModalCampaignId(
                      metricsDiagnosis.campaign_id || null
                    );
                    setDiagnosisModalError(null);
                    setDiagnosisModalOpen(true);
                  }}
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-1 text-[11px] font-extrabold text-emerald-800 shadow-xs hover:bg-emerald-100"
                >
                  Ver
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosisBarVisible(false)}
                  aria-label="Fechar barra de diagnóstico"
                  className="rounded-lg border border-emerald-200 bg-white/70 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}

          {advisor && advisorBarVisible && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800">
              <span className="min-w-0 flex-1">
                Consultor IA executado por {advisor.provider_used} (
                {advisor.budget_recommendations?.length || 0} recomendação(ões)
                e {advisor.creative_hooks?.length || 0} gancho(s)).
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAdvisorModalError(null);
                    setAdvisorModalOpen(true);
                  }}
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-1 text-[11px] font-extrabold text-emerald-800 shadow-xs hover:bg-emerald-100"
                >
                  Ver
                </button>
                <button
                  type="button"
                  onClick={() => setAdvisorBarVisible(false)}
                  aria-label="Fechar barra do consultor"
                  className="rounded-lg border border-emerald-200 bg-white/70 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Relatório Completo com Métricas & Gráficos */}
      <CampaignsReportCharts
        companyName={companyName || "Empresa"}
        accountName={
          state?.default_ad_account
            ? formatAccountDisplayLabel(state.default_ad_account)
            : accName || null
        }
        currency={
          state?.default_ad_account?.currency || accCurrency || "BRL"
        }
        adAccounts={state?.ad_accounts || []}
        campaigns={state?.campaigns || []}
        selectedWindow={selectedWindow}
        onSelectWindow={setSelectedWindow}
        cpaMaximo={
          state?.default_ad_account?.cpa_maximo ?? (Number(cpaMax) || 35)
        }
        roasMinimo={
          state?.default_ad_account?.roas_minimo ?? (Number(roasMin) || 2)
        }
        metricsDiagnosis={metricsDiagnosis}
        advisor={advisor}
        onScaleBudget={handleScaleCampaignBudget}
        scalingActionKey={
          busyAction && busyAction.startsWith("scale-") ? busyAction : null
        }
      />

      {/* Conta de Anúncios & Metas decide() */}
      <form
        onSubmit={handleSaveAdAccount}
        className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Contas de Anúncios &amp; Perfil de Decisão (decide)
            </h3>
            <p className="text-[11px] text-slate-500">
              Conecte uma ou mais contas de anúncios desta empresa, escolha a
              conta padrão e defina os limites de CPA/ROAS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PdfGuideButton
              guide={INTEGRATION_GUIDES.campaigns_ad_account}
              size="sm"
            />
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleStartNewAccount}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
            >
              + Adicionar Nova Conta
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleListRemoteAccounts}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
            >
              {busyAction === "list_remote"
                ? "Buscando..."
                : "Buscar Contas na Meta"}
            </button>
          </div>
        </div>

        <details className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 px-3.5 py-2.5 text-[11px] text-slate-700">
          <summary className="cursor-pointer font-bold text-indigo-800 hover:underline">
            Passo a passo: Como vincular BM, App, Token e Contas de Anúncios da Meta
          </summary>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4 leading-relaxed">
            <li>
              Na aba <strong>Integrações</strong>, gere um token permanente do{" "}
              <strong>Usuário do Sistema (Administrador)</strong> dentro do{" "}
              <strong>Portfólio Empresarial (BM)</strong> dono do seu App Meta,
              atribuindo controle total em <strong>App</strong>,{" "}
              <strong>Página</strong>, <strong>Instagram</strong>,{" "}
              <strong>Conta de Anúncios</strong> e <strong>Pixel</strong> e
              marcando <strong>todas as permissões disponíveis</strong> ao gerar
              o token.
            </li>
            <li>
              Se usar uma segunda BM apenas como parceira, compartilhe a{" "}
              <strong>Página, Instagram, Conta de Anúncios e Pixel</strong> via{" "}
              <em>Usuários → Parceiros</em> antes de gerar o token.
            </li>
            <li>
              Após salvar o token e validar em <strong>Testar Conexões</strong>{" "}
              (aba Integrações), clique em{" "}
              <strong>Buscar Contas na Meta</strong> acima para importar
              automaticamente suas BMs e Contas de Anúncios (<code>act_...</code>
              ) e definir qual será a conta padrão e a meta de CPA/ROAS.
            </li>
          </ol>
        </details>

        {(state?.ad_accounts?.length || 0) > 0 ? (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-extrabold text-slate-700">
                  Portfólios (BM) &amp; Contas de Anúncios Conectadas (
                  {state?.ad_accounts.length || 0})
                </p>
                {state?.fb_page_id && (
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    Página única: {state.fb_page_id}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {state?.has_meta_token && (
                  <button
                    type="button"
                    disabled={loadingBilling || busyAction !== null}
                    onClick={() => void fetchAccountsBilling()}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    {loadingBilling
                      ? "Consultando saldo..."
                      : "Atualizar Saldo & Pagamento"}
                  </button>
                )}
                <span className="text-[10px] text-slate-500">
                  Clique em Editar para ajustar metas ou em Tornar Padrão
                </span>
              </div>
            </div>

            {(() => {
              const savedGroupsMap = new Map<
                string,
                {
                  key: string;
                  businessId: string | null;
                  businessName: string | null;
                  accounts: AdAccountConfig[];
                }
              >();

              for (const acc of state?.ad_accounts || []) {
                const bId = acc.business_id?.trim() || null;
                const bName = acc.business_name?.trim() || null;
                const key = bId
                  ? `bm_${bId}`
                  : bName
                    ? `bname_${bName.toLowerCase()}`
                    : "__PERSONAL__";
                const existingGroup = savedGroupsMap.get(key);
                if (existingGroup) {
                  existingGroup.accounts.push(acc);
                  if (!existingGroup.businessId && bId) {
                    existingGroup.businessId = bId;
                  }
                  if (!existingGroup.businessName && bName) {
                    existingGroup.businessName = bName;
                  }
                } else {
                  savedGroupsMap.set(key, {
                    key,
                    businessId: bId,
                    businessName: bName,
                    accounts: [acc],
                  });
                }
              }

              const savedGroups = Array.from(savedGroupsMap.values()).sort(
                (a, b) => {
                  if (a.key === "__PERSONAL__" && b.key !== "__PERSONAL__") {
                    return 1;
                  }
                  if (a.key !== "__PERSONAL__" && b.key === "__PERSONAL__") {
                    return -1;
                  }
                  return (a.businessName || "").localeCompare(
                    b.businessName || ""
                  );
                }
              );

              return (
                <div className="space-y-3">
                  {savedGroups.map((group) => (
                    <div
                      key={group.key}
                      className="space-y-2 rounded-xl border border-slate-200/90 bg-white/70 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            {group.key === "__PERSONAL__"
                              ? "Conta Pessoal (sem BM)"
                              : `BM: ${group.businessName || group.businessId}`}
                          </span>
                          {group.businessId && (
                            <span className="font-mono text-[10px] text-slate-500">
                              ID: {group.businessId}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-slate-500">
                            • {group.accounts.length} conta(s)
                          </span>
                        </div>
                        {group.businessId && (
                          <a
                            href={`https://business.facebook.com/settings/ad-accounts?business_id=${encodeURIComponent(
                              group.businessId
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            Abrir BM ↗
                          </a>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                        {group.accounts.map((acc) => {
                          const isEditing =
                            accountFormMode === "edit" &&
                            editingAccountRowId === acc.id;
                          const billing =
                            accountBillingMap[acc.ad_account_id] || null;
                          const billingCurrency =
                            billing?.currency || acc.currency;
                          return (
                            <div
                              key={acc.id}
                              className={`flex flex-col justify-between gap-2 rounded-xl border p-3 text-xs transition ${
                                isEditing
                                  ? "border-indigo-400 bg-indigo-50/60"
                                  : "border-slate-200 bg-white"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate font-extrabold text-slate-900">
                                      {acc.account_name}
                                    </span>
                                    {acc.is_default && (
                                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                                        Padrão
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-slate-600">
                                    <span className="font-mono">
                                      {acc.ad_account_id}
                                    </span>{" "}
                                    • {acc.currency}
                                    {acc.auto_pause_enabled
                                      ? " • Piloto Automático ativo"
                                      : ""}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => applyAccountToForm(acc)}
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                                  >
                                    Editar
                                  </button>
                                  {!acc.is_default && (
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      onClick={() =>
                                        handleSetDefaultAdAccount(acc)
                                      }
                                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                                    >
                                      Tornar Padrão
                                    </button>
                                  )}
                                  <a
                                    href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(
                                      stripAdAccountPrefix(acc.ad_account_id)
                                    )}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-100"
                                  >
                                    Abrir Meta ↗
                                  </a>
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => handleDeleteAdAccount(acc)}
                                    className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                                  >
                                    Remover
                                  </button>
                                </div>
                              </div>

                              {billing ? (
                                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-700">
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                    <span>
                                      {billing.is_prepay_account
                                        ? "Saldo disponível:"
                                        : "Fatura em aberto:"}{" "}
                                      <strong
                                        className={
                                          billing.is_prepay_account
                                            ? billing.available_balance_cents !==
                                                null &&
                                              billing.available_balance_cents <
                                                2000
                                              ? "text-rose-700"
                                              : "text-emerald-700"
                                            : "text-slate-900"
                                        }
                                      >
                                        {billing.is_prepay_account
                                          ? billing.available_balance_cents !==
                                            null
                                            ? formatMoney(
                                                billing.available_balance_cents /
                                                  100,
                                                billingCurrency
                                              )
                                            : billing.funding_display ||
                                              "Pré-pago"
                                          : formatMoney(
                                              billing.balance_cents / 100,
                                              billingCurrency
                                            )}
                                      </strong>
                                    </span>
                                    <span>
                                      Total gasto:{" "}
                                      <strong>
                                        {formatMoney(
                                          billing.amount_spent_cents / 100,
                                          billingCurrency
                                        )}
                                      </strong>
                                    </span>
                                    {!billing.is_prepay_account &&
                                      billing.spend_cap_cents !== null && (
                                        <span>
                                          Limite:{" "}
                                          <strong>
                                            {formatMoney(
                                              billing.spend_cap_cents / 100,
                                              billingCurrency
                                            )}
                                          </strong>
                                        </span>
                                      )}
                                  </div>
                                  <div className="text-slate-600">
                                    Último pagamento:{" "}
                                    <strong>
                                      {billing.last_payment_at
                                        ? `${new Date(
                                            billing.last_payment_at
                                          ).toLocaleDateString("pt-BR")} • ${
                                            billing.last_payment_label ||
                                            "Confirmado"
                                          }`
                                        : "Não retornado pela API"}
                                    </strong>
                                  </div>
                                  {billing.billing_error && (
                                    <p className="w-full text-[10px] text-amber-700">
                                      Aviso financeiro: {billing.billing_error}
                                    </p>
                                  )}
                                </div>
                              ) : loadingBilling ? (
                                <p className="text-[10px] text-slate-400">
                                  Consultando saldo e último pagamento na Meta...
                                </p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        ) : (
          accountFormMode === "closed" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
              <span>
                Nenhuma conta de anúncios conectada ainda nesta empresa. Clique
                em <strong>Buscar Contas na Meta</strong> ou{" "}
                <strong>+ Adicionar Nova Conta</strong> para configurar.
              </span>
            </div>
          )
        )}

        <details className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600">
          <summary className="cursor-pointer font-bold text-slate-700 hover:text-indigo-700">
            Como usar Múltiplas Contas de Anúncios por BM e empresa/perfil?
          </summary>
          <ol className="mt-2 list-decimal space-y-1 pl-4 leading-relaxed">
            <li>
              Clique em <strong>Buscar Contas na Meta</strong> para listar suas{" "}
              <strong>BMs (Portfólios Empresariais)</strong> e contas vinculadas.
              Você pode importar todas as contas de uma BM em um clique ou
              clicar em <strong>+ Adicionar Nova Conta</strong> manualmente.
            </li>
            <li>
              Para clientes <strong>autônomos sem BM</strong>, o sistema agrupa
              automaticamente em <strong>Conta Pessoal (sem BM)</strong> — não é
              obrigatório preencher BM.
            </li>
            <li>
              Para ajustar metas/IA de qualquer conta sem deixar dados expostos
              na tela, clique em <strong>Editar</strong> no card dela; caso
              desista, clique em <strong>Cancelar</strong> para limpar e fechar
              os campos.
            </li>
          </ol>
        </details>

        {permissions &&
          (!permissions.has_ads_management || !permissions.has_ads_read) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Atenção às permissões do token Meta:</strong> para criar e
              ler campanhas, o token precisa das permissões{" "}
              <code>ads_management</code> e <code>ads_read</code> (hoje:{" "}
              {permissions.granted.join(", ") || "nenhuma"}).
            </div>
          )}

        {(hasSearchedRemote || remoteAccounts.length > 0) &&
          (() => {
            const remoteGroupsMap = new Map<
              string,
              {
                key: string;
                businessId: string | null;
                businessName: string;
                accounts: RemoteMetaAdAccount[];
              }
            >();

            for (const bm of remoteBusinesses) {
              const key = `bm_${bm.id}`;
              if (!remoteGroupsMap.has(key)) {
                remoteGroupsMap.set(key, {
                  key,
                  businessId: bm.id,
                  businessName: bm.name || `BM ${bm.id}`,
                  accounts: [],
                });
              }
            }

            const eligibleRemoteAccounts = remoteAccounts.filter(
              (acc) => acc.matches_company_page !== false
            );
            const ineligibleRemoteAccounts = remoteAccounts.filter(
              (acc) => acc.matches_company_page === false
            );
            const ineligibleRemoteCount = ineligibleRemoteAccounts.length;

            for (const acc of eligibleRemoteAccounts) {
              const bId = acc.business_id?.trim() || null;
              const bName = acc.business_name?.trim() || null;
              const key = bId
                ? `bm_${bId}`
                : bName
                  ? `bname_${bName.toLowerCase()}`
                  : "__PERSONAL__";
              const existingGroup = remoteGroupsMap.get(key);
              if (existingGroup) {
                existingGroup.accounts.push(acc);
              } else {
                remoteGroupsMap.set(key, {
                  key,
                  businessId: bId,
                  businessName:
                    key === "__PERSONAL__"
                      ? "Conta Pessoal (sem BM)"
                      : bName || `BM ${bId}`,
                  accounts: [acc],
                });
              }
            }

            const remoteGroups = Array.from(remoteGroupsMap.values()).filter(
              (g) => g.accounts.length > 0
            );
            const savedIdsSet = new Set(
              (state?.ad_accounts || []).map((a) =>
                a.ad_account_id.toLowerCase()
              )
            );

            return (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-slate-700">
                      {remoteAccounts.length > 0
                        ? "Contas encontradas na Meta autorizadas para a Página desta empresa (agrupadas por BM):"
                        : "Diagnóstico da busca de contas na Meta:"}
                    </p>
                    {ineligibleRemoteCount > 0 && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <p className="text-[10px] font-semibold text-amber-700">
                          {ineligibleRemoteCount} conta(s) de outras páginas foram ocultadas pela regra de 1 Página por empresa
                          {state?.fb_page_id ? ` (Página ${state.fb_page_id})` : ""}.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setShowIneligibleRemote((prev) => !prev)
                          }
                          className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          {showIneligibleRemote
                            ? "Ocultar diagnóstico"
                            : `Ver ${ineligibleRemoteCount} conta(s) ocultada(s)`}
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRemoteAccounts([]);
                      setRemoteBusinesses([]);
                      setRemoteWarnings([]);
                      setHasSearchedRemote(false);
                      setShowIneligibleRemote(false);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    Fechar
                  </button>
                </div>

                {remoteWarnings.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-[11px] text-amber-900">
                    <p className="font-bold">Avisos retornados pela Meta API:</p>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {remoteWarnings.map((warning, idx) => (
                        <li key={idx}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {remoteAccounts.length === 0 && (
                  <div className="space-y-1.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-[11px] text-rose-900">
                    <p className="font-bold">
                      Nenhuma conta de anúncios foi retornada pelo token da Meta.
                    </p>
                    <ul className="list-disc space-y-1 pl-4 leading-relaxed">
                      <li>
                        No <strong>Meta Business Manager → Usuários do Sistema</strong>, verifique se o usuário dono do token recebeu atribuição com controle total na <strong>Conta de Anúncios</strong> e na <strong>Página</strong>.
                      </li>
                      <li>
                        Ao gerar o token permanente, marque as permissões{" "}
                        <code>ads_management</code>, <code>ads_read</code> e{" "}
                        <code>business_management</code>
                        {permissions && !permissions.has_business_management
                          ? " (o token atual não possui business_management)"
                          : ""}
                        .
                      </li>
                      <li>
                        Se a conta já aparece em{" "}
                        <strong>Contas de Anúncios Conectadas</strong> acima, você pode clicar em <strong>Editar</strong> nela diretamente — ela continuará funcionando se o token tiver acesso à conta.
                      </li>
                    </ul>
                  </div>
                )}

                {remoteAccounts.length > 0 &&
                  eligibleRemoteAccounts.length === 0 &&
                  !showIneligibleRemote && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] text-amber-900">
                      A Meta retornou <strong>{remoteAccounts.length} conta(s)</strong>, mas nenhuma está vinculada à Página desta empresa
                      {state?.fb_page_id ? ` (${state.fb_page_id})` : ""} via <code>promote_pages</code> ou na mesma BM. Mantenha Página e conta na mesma BM ou clique em{" "}
                      <strong>Ver {ineligibleRemoteCount} conta(s) ocultada(s)</strong> acima para conferir os IDs retornados.
                    </div>
                  )}

                {showIneligibleRemote && ineligibleRemoteAccounts.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <p className="text-[11px] font-bold text-amber-900">
                      Contas retornadas pela Meta fora da BM / sem vínculo com a Página{" "}
                      {state?.fb_page_id || "desta empresa"}:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {ineligibleRemoteAccounts.map((acc) => {
                        const isSaved = savedIdsSet.has(acc.id.toLowerCase());
                        const linkedPagesCount = acc.promotable_page_ids?.length || 0;
                        const reasonText =
                          acc.page_match_reason === "different_bm"
                            ? "BM diferente da Página"
                            : "Não pertence à mesma BM nem consta em promote_pages";
                        return (
                          <button
                            key={`hidden-${acc.id}`}
                            type="button"
                            onClick={() => {
                              const existing = state?.ad_accounts.find(
                                (saved) =>
                                  saved.ad_account_id.toLowerCase() ===
                                  acc.id.toLowerCase()
                              );
                              if (existing) {
                                applyAccountToForm({
                                  ...existing,
                                  business_id:
                                    existing.business_id ||
                                    acc.business_id ||
                                    null,
                                  business_name:
                                    existing.business_name ||
                                    acc.business_name ||
                                    null,
                                });
                                return;
                              }
                              setNotice({
                                type: "error",
                                text: `A conta ${acc.name} (${acc.id}) não pôde ser vinculada à Página ${state?.fb_page_id || "desta empresa"}: ${reasonText} (${linkedPagesCount} página(s) em promote_pages: ${acc.promotable_page_ids?.slice(0, 5).join(", ") || "nenhuma"}).`,
                              });
                            }}
                            className="max-w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-left text-[11px] font-semibold text-amber-900 whitespace-normal break-words hover:bg-amber-50"
                          >
                            {acc.name} ({acc.id} • {acc.currency})
                            {acc.business_name ? ` • ${acc.business_name}` : ""}
                            {isSaved
                              ? " • ✓ Conectada no PilotFlow (clique para editar)"
                              : ` • ${reasonText}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {remoteGroups.map((group) => {
                    const importBusy =
                      busyAction === `import-bm-${group.key}`;
                    const notSavedCount = group.accounts.filter(
                      (acc) => !savedIdsSet.has(acc.id.toLowerCase())
                    ).length;
                    return (
                      <div
                        key={group.key}
                        className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-indigo-900 px-2 py-0.5 text-[10px] font-extrabold text-white">
                              {group.key === "__PERSONAL__"
                                ? "Conta Pessoal (sem BM)"
                                : `BM: ${group.businessName}`}
                            </span>
                            {group.businessId && (
                              <span className="font-mono text-[10px] text-slate-500">
                                ID: {group.businessId}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-500">
                              • {group.accounts.length} conta(s)
                            </span>
                          </div>
                          {group.key !== "__PERSONAL__" &&
                            (notSavedCount === 0 ? (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                ✓ Todas conectadas
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  handleImportBusinessAccounts(
                                    group.key,
                                    group.businessName,
                                    group.accounts
                                  )
                                }
                                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                              >
                                {importBusy
                                  ? "Importando..."
                                  : `Importar todas desta BM (${group.accounts.length})`}
                              </button>
                            ))}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {group.accounts.map((acc) => {
                            const isSaved = savedIdsSet.has(
                              acc.id.toLowerCase()
                            );
                            const isSelected =
                              accountFormMode !== "closed" &&
                              accId.toLowerCase() === acc.id.toLowerCase();
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => {
                                  const existing = state?.ad_accounts.find(
                                    (saved) =>
                                      saved.ad_account_id.toLowerCase() ===
                                      acc.id.toLowerCase()
                                  );
                                  if (existing) {
                                    applyAccountToForm({
                                      ...existing,
                                      business_id:
                                        existing.business_id ||
                                        acc.business_id ||
                                        null,
                                      business_name:
                                        existing.business_name ||
                                        acc.business_name ||
                                        null,
                                    });
                                    return;
                                  }
                                  setCpaMax("35");
                                  setRoasMin("2");
                                  setMinClicks("50");
                                  setDefaultLink("");
                                  setBaseLocation("Brasil");
                                  setAutoPause(false);
                                  setAccId(acc.id);
                                  setAccName(acc.name);
                                  setAccBusinessId(acc.business_id || "");
                                  setAccBusinessName(acc.business_name || "");
                                  setAccCurrency(acc.currency);
                                  setAccStatus(acc.account_status);
                                  setAccIsDefault(
                                    (state?.ad_accounts.length || 0) === 0
                                  );
                                  setEditingAccountRowId(null);
                                  setAccountFormMode("create");
                                }}
                                className={`max-w-full rounded-lg border px-3 py-1.5 text-left text-[11px] font-bold whitespace-normal break-words transition ${
                                  isSelected
                                    ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                                    : "border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                {acc.name} ({acc.id} • {acc.currency}){" "}
                                {acc.is_active ? "• Ativa" : "• Inativa"}
                                {acc.ownership_type === "CLIENT"
                                  ? " • Cliente"
                                  : acc.ownership_type === "OWNED"
                                    ? " • Própria"
                                    : ""}
                                {isSaved ? " • ✓ Conectada" : ""}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

        {accountFormMode !== "closed" && (
          <div className="space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  {accountFormMode === "edit"
                    ? `Editando: ${accName || accId}`
                    : "Adicionar Nova Conta de Anúncios"}
                </p>
                <p className="text-[11px] text-slate-500">
                  Preencha ou ajuste os campos abaixo e salve, ou clique em
                  Cancelar para limpar e fechar.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={resetAndCloseAccountForm}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                Cancelar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  ID da Conta Meta Ads (act_...)
                </label>
                <input
                  value={accId}
                  onChange={(e) => setAccId(e.target.value)}
                  placeholder="act_123456789"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Nome da Conta
                </label>
                <input
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Conta Principal"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  BM / Portfólio Empresarial (opcional)
                </label>
                <input
                  value={accBusinessName}
                  onChange={(e) => setAccBusinessName(e.target.value)}
                  placeholder="Ex: BM 01 (deixe vazio se pessoal)"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  ID da BM (opcional)
                </label>
                <input
                  value={accBusinessId}
                  onChange={(e) => setAccBusinessId(e.target.value)}
                  placeholder="Ex: 123456789012345"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Moeda
                </label>
                <input
                  value={accCurrency}
                  onChange={(e) => setAccCurrency(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600">
                  Localização Base Padrão
                </label>
                <input
                  value={baseLocation}
                  onChange={(e) => setBaseLocation(e.target.value)}
                  placeholder="Ex: Brasil ou Uberaba"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                <p className="mt-1 text-[10px] leading-snug text-slate-500">
                  Padrão sugerido para novas campanhas. Ao criar cada campanha,
                  você pode ajustar cidade, bairro ou pino com raio.
                </p>
              </div>
            </div>

            <details className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600">
              <summary className="cursor-pointer font-bold text-slate-700 hover:text-indigo-700">
                Como funciona o Piloto Automático (metas definidas por campanha)?
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                <li>
                  <strong>Metas e destino individuais por campanha:</strong> CPA
                  Máximo, ROAS Mínimo (padrão 2x), Amostra Mínima de Cliques e o
                  Link de Destino (WhatsApp ou Site) são escolhidos
                  individualmente em cada campanha, pois cada produto tem seu
                  próprio ticket e canal.
                </li>
                <li>
                  <strong>Stop-Loss de emergência (antes e depois das 48h):</strong>{" "}
                  pausa automaticamente anúncios que gastarem{" "}
                  <strong>≥ 2× CPA Máximo</strong> sem conversão,{" "}
                  <strong>≥ 3× CPA Máximo</strong> com CPA &gt; 1,5× o teto, ou
                  que atingirem{" "}
                  <strong>100% do orçamento diário hoje com 0 conversões hoje</strong>{" "}
                  (cortando o excedente de até +75% da Meta; se houver conversão
                  hoje, a Meta continua liberada).
                </li>
                <li>
                  <strong>ESCALAR (+20% — respeita carência de 48h):</strong>{" "}
                  após 48h e atingir os cliques mínimos com CPA ≤ CPA Máximo (ou
                  ROAS ≥ ROAS Mínimo) e sem fadiga criativa.
                </li>
                <li>
                  <strong>PAUSAR em cascata (Anúncio → Conjunto → Campanha):</strong>{" "}
                  pausa apenas os <strong>anúncios ruins</strong>. Um{" "}
                  <strong>Conjunto</strong> só pausa se todos os anúncios ativos
                  dele caírem; uma <strong>Campanha</strong> só pausa se todos
                  os conjuntos ativos dela caírem.
                </li>
              </ul>
            </details>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={accIsDefault}
                    onChange={(e) => setAccIsDefault(e.target.checked)}
                  />
                  Definir como conta padrão desta empresa
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoPause}
                    onChange={(e) => setAutoPause(e.target.checked)}
                  />
                  Piloto Automático (Bottom-Up): pausar automaticamente Anúncios
                  ruins, depois Conjuntos sem anúncios ativos e Campanhas sem
                  conjuntos ativos (Stop-Loss antes e depois de 48h)
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={resetAndCloseAccountForm}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {busyAction === "save_account"
                    ? "Salvando..."
                    : accountFormMode === "edit"
                      ? "Salvar Alterações"
                      : "Salvar Conta & Metas"}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>

      {/* Posts Publicados Prontos para Impulsionar */}
      <div className="min-w-0 max-w-full space-y-3 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => setReadyPostsExpanded((prev) => !prev)}
            aria-expanded={readyPostsExpanded}
            className="flex w-full min-w-0 max-w-full items-start gap-2.5 text-left sm:flex-1 sm:items-center"
          >
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-[10px] font-black text-slate-600 sm:mt-0"
            >
              {readyPostsExpanded ? "▼" : "▶"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-words text-sm font-extrabold text-slate-900">
                  Posts Publicados Prontos para Impulsionar ({readyPosts.length})
                </h3>
                <span className="text-[11px] font-bold text-indigo-600">
                  {readyPostsExpanded
                    ? "Encolher ▲"
                    : `Estender (${readyPosts.length}) ▼`}
                </span>
              </div>
              <p className="break-words text-[11px] text-slate-500">
                Compare curtidas, comentários e visualizações orgânicas para
                impulsionar o post que mais chamou atenção.
              </p>
            </div>
          </button>
          {readyPostsExpanded && (
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <SearchableSelect
              value={effectiveReadyCategoryFilter}
              onChange={(val) => {
                setReadyCategoryFilter(val);
                setReadyPostTopicFilter("ALL");
              }}
              ariaLabel="Filtrar posts prontos para impulsionar por categoria"
              searchPlaceholder="Digite para buscar categoria..."
              className="w-full sm:w-auto sm:min-w-[190px]"
              buttonClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-indigo-500"
              options={[
                {
                  value: "ALL",
                  label: `Todas as Categorias (${eligiblePosts.length})`,
                },
                ...readyCategoryOptions.map((opt) => ({
                  value: opt.value,
                  label: `${opt.label} (${opt.count})`,
                })),
              ]}
            />
            <SearchableSelect
              value={effectiveReadyTopicFilter}
              onChange={(val) => setReadyPostTopicFilter(val)}
              ariaLabel="Filtrar posts prontos para impulsionar por assunto"
              searchPlaceholder="Digite para buscar assunto..."
              className="w-full sm:w-auto sm:min-w-[190px]"
              buttonClassName="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-indigo-500"
              options={[
                {
                  value: "ALL",
                  label:
                    effectiveReadyCategoryFilter === "ALL"
                      ? `Todos os Assuntos (${readyTopicOptions.reduce((a, b) => a + b.count, 0)})`
                      : `Todos da Categoria (${readyTopicOptions.reduce((a, b) => a + b.count, 0)})`,
                },
                ...readyTopicOptions.map((opt) => ({
                  value: opt.value,
                  label: `${opt.label} (${opt.count})`,
                })),
              ]}
            />
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px]">
              <button
                type="button"
                onClick={() => setPostSortBy("RECENT")}
                className={`rounded-lg px-2.5 py-1 font-bold ${
                  postSortBy === "RECENT"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                Mais Recentes
              </button>
              <button
                type="button"
                onClick={() => setPostSortBy("ENGAGEMENT")}
                className={`rounded-lg px-2.5 py-1 font-bold ${
                  postSortBy === "ENGAGEMENT"
                    ? "bg-amber-500 text-white"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                🔥 Melhor Engajamento
              </button>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSyncPostEngagement}
              className="rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-[11px] font-extrabold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60"
            >
                {busyAction === "sync_engagement"
                  ? "Buscando na Meta..."
                  : "Atualizar Engajamento"}
              </button>
            </div>
          )}
        </div>

        {readyPostsExpanded && (
          <>
            {engagementPermInfo &&
              engagementPermInfo.missing_insights_scopes.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900">
                  <strong>Visualizações/Alcance parciais:</strong> seu token já
                  traz curtidas e comentários, mas faltam os escopos{" "}
                  <code>
                    {engagementPermInfo.missing_insights_scopes.join(", ")}
                  </code>{" "}
                  para liberar visualizações e alcance detalhados.
                </div>
              )}

            {readyPosts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Publique um post no Instagram ou Facebook para que ele apareça aqui
                com o botão de Criar Campanha.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {readyPosts.map((p) => {
                  const score = p.organic_metrics?.engagement_score || 0;
                  const isTop =
                    topEngagementScore > 0 && score === topEngagementScore;
                  return (
                    <div
                      key={p.id}
                      className={`flex min-w-0 max-w-full items-start gap-3 overflow-hidden rounded-xl border p-3 ${
                        isTop
                          ? "border-amber-300 bg-amber-50/40"
                          : "border-slate-200 bg-slate-50/70"
                      }`}
                    >
                      {p.image_urls_json[0] && (
                        <ZoomableCreativeThumb
                          images={p.image_urls_json}
                          title={p.headline}
                          onZoom={setLightboxState}
                          sizeClass="h-14 w-14"
                          roundedClass="rounded-lg"
                          badgeSizeClass="h-5 w-5"
                          iconSizeClass="h-3 w-3"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                        <p className="min-w-0 max-w-full break-words font-extrabold text-slate-900">
                          {p.headline}
                        </p>
                        <p className="break-words text-[10px] text-slate-500">
                          {p.ig_post_id ? "IG OK" : "Sem IG"} •{" "}
                          {p.fb_post_id ? "FB OK" : "Sem FB"} •{" "}
                          {getPostTopicDisplay(p, topicMetaMap)}
                        </p>
                        <PostOrganicMetricsBar
                          metrics={p.organic_metrics}
                          isTopPerformer={isTop}
                        />
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onOpenBoostModal(p)}
                            className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                          >
                            Criar Campanha
                          </button>
                          <PostExternalLinks
                            companyId={companyId}
                            post={p}
                            onPermalinkResolved={(postId, metrics) => {
                              if (metrics) {
                                onPostsEngagementSynced?.({ [postId]: metrics });
                              }
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Lista de Campanhas Criadas */}
      {(() => {
        const allCampaigns = state?.campaigns || [];
        const accountNameMap = new Map<string, string>();
        for (const acc of state?.ad_accounts || []) {
          accountNameMap.set(
            acc.ad_account_id,
            formatAccountDisplayLabel(acc)
          );
        }
        const distinctAccountIds = Array.from(
          new Set([
            ...(state?.ad_accounts || []).map((a) => a.ad_account_id),
            ...allCampaigns.map((c) => c.ad_account_id),
          ])
        ).filter(Boolean);

        const filteredCampaigns = allCampaigns.filter((cmp) => {
          if (accountFilter !== "ALL" && cmp.ad_account_id !== accountFilter) {
            return false;
          }
          if (providerFilter !== "ALL" && cmp.provider !== providerFilter) {
            return false;
          }
          return true;
        });

        return (
      <div className="min-w-0 max-w-full space-y-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Campanhas &amp; Performance ({filteredCampaigns.length}
              {filteredCampaigns.length !== allCampaigns.length
                ? ` de ${allCampaigns.length}`
                : ""}
              )
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Período: <strong>{perfDateMeta.periodLabel}</strong> • Estrutura:{" "}
              <strong>Campanha → Conjunto → Anúncio</strong>
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {distinctAccountIds.length > 0 && (
              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                aria-label="Filtrar por conta de anúncios"
                className="w-full max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 sm:w-auto sm:py-1"
              >
                <option value="ALL">
                  Todas as Contas ({distinctAccountIds.length})
                </option>
                {distinctAccountIds.map((id) => (
                  <option key={id} value={id}>
                    {accountNameMap.get(id) || id} ({id})
                  </option>
                ))}
              </select>
            )}
            <select
              value={providerFilter}
              onChange={(e) =>
                setProviderFilter(e.target.value as "ALL" | AdProvider)
              }
              aria-label="Filtrar por rede de anúncios"
              className="w-full max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 sm:w-auto sm:py-1"
            >
              <option value="ALL">Todas as Redes</option>
              <option value="META">Meta Ads (IG &amp; FB)</option>
              <option value="TIKTOK">TikTok Ads (Em breve)</option>
            </select>
            <div className="flex w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 sm:w-auto">
              {(() => {
                const todayIso = getLocalIsoDate(0);
                const yesterdayIso = getLocalIsoDate(-1);
                const isToday =
                  perfDateMeta.effectiveStartDate === todayIso &&
                  perfDateMeta.effectiveEndDate === todayIso;
                const isYesterday =
                  perfDateMeta.effectiveStartDate === yesterdayIso &&
                  perfDateMeta.effectiveEndDate === yesterdayIso;
                return (
                  <div className="flex items-center gap-1 pr-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPerfStartDate(todayIso);
                        setPerfEndDate(todayIso);
                        setSelectedWindow("4d");
                      }}
                      className={`rounded-lg px-2 py-1 text-[10px] font-extrabold transition ${
                        isToday
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Hoje
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPerfStartDate(yesterdayIso);
                        setPerfEndDate(yesterdayIso);
                        setSelectedWindow("4d");
                      }}
                      className={`rounded-lg px-2 py-1 text-[10px] font-extrabold transition ${
                        isYesterday
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Ontem
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPerfStartDate(perfDefaultStartDate);
                        setPerfEndDate(perfDefaultEndDate);
                        setSelectedWindow("7d");
                      }}
                      className={`rounded-lg px-2 py-1 text-[10px] font-extrabold transition ${
                        perfDateMeta.isDefault7Days
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      7 dias
                    </button>
                  </div>
                );
              })()}
              <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <span>De</span>
                <input
                  type="date"
                  aria-label="Data de início de Campanhas e Performance"
                  value={perfDateMeta.effectiveStartDate}
                  max={perfDateMeta.effectiveEndDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setPerfStartDate(val);
                    const nextEnd =
                      val > perfDateMeta.effectiveEndDate
                        ? val
                        : perfDateMeta.effectiveEndDate;
                    if (val > perfDateMeta.effectiveEndDate) {
                      setPerfEndDate(val);
                    }
                    const days = buildDateRangeList(val, nextEnd).length;
                    setSelectedWindow(
                      days <= 4
                        ? "4d"
                        : days <= 7
                          ? "7d"
                          : days <= 14
                            ? "14d"
                            : "30d"
                    );
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </label>
              <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <span>Até</span>
                <input
                  type="date"
                  aria-label="Data final de Campanhas e Performance"
                  value={perfDateMeta.effectiveEndDate}
                  min={perfDateMeta.effectiveStartDate}
                  max={perfDefaultEndDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setPerfEndDate(val);
                    const nextStart =
                      val < perfDateMeta.effectiveStartDate
                        ? val
                        : perfDateMeta.effectiveStartDate;
                    if (val < perfDateMeta.effectiveStartDate) {
                      setPerfStartDate(val);
                    }
                    const days = buildDateRangeList(nextStart, val).length;
                    setSelectedWindow(
                      days <= 4
                        ? "4d"
                        : days <= 7
                          ? "7d"
                          : days <= 14
                            ? "14d"
                            : "30d"
                    );
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </label>
              {!perfDateMeta.isDefault7Days && (
                <button
                  type="button"
                  onClick={() => {
                    setPerfStartDate(perfDefaultStartDate);
                    setPerfEndDate(perfDefaultEndDate);
                    setSelectedWindow("7d");
                  }}
                  className="rounded-lg bg-indigo-50 px-2 py-1 text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-100"
                >
                  7 dias (padrão)
                </button>
              )}
            </div>
          </div>
        </div>

        {loading && !state ? (
          <p className="text-xs text-slate-500">Carregando campanhas...</p>
        ) : !state || filteredCampaigns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            {allCampaigns.length === 0
              ? "Nenhuma campanha criada ainda. Clique em Criar Campanha acima ou em Criar Campanha no Histórico de Posts."
              : "Nenhuma campanha encontrada para os filtros selecionados."}
          </div>
        ) : (
          <div className="w-full min-w-0 max-w-full divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {filteredCampaigns.map((cmp) => {
              const winMetrics = extractRangeMetrics(
                cmp.last_insights_json,
                perfDateMeta.effectiveStartDate,
                perfDateMeta.effectiveEndDate,
                perfDateMeta.matchedPresetWindow,
                perfDateMeta.nearestWindow
              );
              const spend = winMetrics.spend;
              const impressions = winMetrics.impressions;
              const clicks = winMetrics.clicks;
              const ctr = winMetrics.ctr;
              const cpc = winMetrics.cpc;
              const cpm = winMetrics.cpm;
              const freq = winMetrics.frequency;
              const conversions = winMetrics.conversions;
              const cpa = winMetrics.cpa;
              const roas = winMetrics.roas;
              const cmpCpaMax =
                state?.ad_accounts?.find(
                  (a) => a.ad_account_id === cmp.ad_account_id
                )?.cpa_maximo ?? 35;
              const adSetGroups = buildCampaignAdSetGroups({
                campaign: cmp,
                campaignMetrics: winMetrics,
                startIso: perfDateMeta.effectiveStartDate,
                endIso: perfDateMeta.effectiveEndDate,
                matchedPreset: perfDateMeta.matchedPresetWindow,
                nearestWindow: perfDateMeta.nearestWindow,
                cpaMaximo: cmpCpaMax,
              });
              const adManagerLink = buildCampaignAdLink(cmp);
              const accountLabel =
                accountNameMap.get(cmp.ad_account_id) || cmp.ad_account_id;
              const isCampaignExpanded = Boolean(expandedCampaignIds[cmp.id]);
              const activeAdsCount = (cmp.ads || []).filter(
                (a) => a.status !== "ARCHIVED"
              ).length;
              const rejectedAdsCount = (cmp.ads || []).filter((a) =>
                isAdRejected(
                  a.status,
                  a.last_insights_json?.meta_effective_status,
                  a.error_message
                )
              ).length;

              return (
                <div
                  key={cmp.id}
                  className={`min-w-0 max-w-full overflow-hidden text-xs transition-colors ${getEntityCardSurfaceClass(
                    cmp.status
                  )}`}
                >
                  <div className="flex min-w-0 max-w-full flex-col gap-2.5 p-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:p-4">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCampaignIds((prev) => ({
                          ...prev,
                          [cmp.id]: !prev[cmp.id],
                        }))
                      }
                      aria-expanded={isCampaignExpanded}
                      className="w-full min-w-0 max-w-full break-words text-left sm:flex-1"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-[10px] font-black text-slate-600"
                        >
                          {isCampaignExpanded ? "▼" : "▶"}
                        </span>
                        <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                          Campanha
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${getEntityStatusBadgeClass(
                            cmp.status
                          )}`}
                        >
                          {cmp.status}
                        </span>
                        {cmp.provider === "META" ? (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            Meta (FB + IG)
                          </span>
                        ) : (
                          <>
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              {cmp.provider}
                            </span>
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                              {cmp.channel}
                            </span>
                          </>
                        )}
                        {cmp.last_verdict && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              cmp.last_verdict === "ESCALAR"
                                ? "bg-emerald-600 text-white"
                                : cmp.last_verdict === "PAUSAR"
                                  ? "bg-rose-600 text-white"
                                  : "bg-slate-700 text-white"
                            }`}
                          >
                            Veredito: {cmp.last_verdict}
                          </span>
                        )}
                        {cmp.last_insights_json?.creative_fatigue && (
                          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            Fadiga Criativa
                          </span>
                        )}
                        {cmp.ai_provider_preference &&
                          cmp.ai_provider_preference !== "AUTO" && (
                            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                              IA: {formatAIProviderLabel(cmp.ai_provider_preference)}
                            </span>
                          )}
                        {cmp.created_at && (() => {
                          const createdMs = new Date(cmp.created_at).getTime();
                          const isRecent =
                            Number.isFinite(createdMs) &&
                            Date.now() - createdMs < 2 * 60 * 60 * 1000;
                          const createdLabel = Number.isFinite(createdMs)
                            ? new Date(createdMs).toLocaleString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "";
                          return (
                            <>
                              {isRecent && (
                                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                  Nova
                                </span>
                              )}
                              {createdLabel && (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                  Criada em {createdLabel}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      <p className="mt-1.5 break-words text-sm font-extrabold text-slate-900">
                        {cmp.name}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {cmp.objective} ({cmp.optimization_goal}) •{" "}
                        <strong>
                          {formatMoney(cmp.daily_budget_cents / 100, cmp.currency)}
                          /dia
                        </strong>{" "}
                        • Conta <strong>{accountLabel}</strong>{" "}
                        <span className="font-mono text-[10px] text-slate-500">
                          ({cmp.ad_account_id})
                        </span>
                      </p>
                      {(() => {
                        const accFallback = state?.ad_accounts.find(
                          (a) => a.ad_account_id === cmp.ad_account_id
                        );
                        const activeCpa =
                          cmp.cpa_maximo_custom ?? accFallback?.cpa_maximo ?? 35;
                        const activeRoas =
                          cmp.roas_minimo_custom ?? accFallback?.roas_minimo ?? 2;
                        const hasCustomGoal = Boolean(
                          cmp.cpa_maximo_custom ||
                            cmp.ticket_medio ||
                            cmp.roas_minimo_custom
                        );
                        return (
                          <p className="mt-0.5 text-[10px] font-semibold text-indigo-700">
                            {hasCustomGoal ? "Meta da Campanha:" : "Meta Padrão:"} CPA máx{" "}
                            <strong>{formatMoney(activeCpa, cmp.currency)}</strong> • ROAS mín{" "}
                            <strong>{activeRoas}x</strong>
                            {cmp.tipo_conversao === "whatsapp_lead" && cmp.leads_por_venda
                              ? ` (${cmp.leads_por_venda} leads/venda`
                              : ""}
                            {cmp.ticket_medio
                              ? cmp.tipo_conversao === "whatsapp_lead" && cmp.leads_por_venda
                                ? ` • Ticket ${formatMoney(cmp.ticket_medio, cmp.currency)})`
                                : ` (Ticket ${formatMoney(cmp.ticket_medio, cmp.currency)})`
                              : cmp.tipo_conversao === "whatsapp_lead" && cmp.leads_por_venda
                                ? ")"
                                : ""}
                          </p>
                        );
                      })()}
                      <p className="mt-1 text-[10px] text-slate-500">
                        Gasto: <strong>{formatMoney(spend, cmp.currency)}</strong> • Impr.:{" "}
                        <strong>
                          {impressions !== undefined
                            ? Number(impressions).toLocaleString("pt-BR")
                            : "—"}
                        </strong>{" "}
                        • Cliques: <strong>{clicks ?? "—"}</strong> • Conv.:{" "}
                        <strong>{conversions ?? "—"}</strong> •{" "}
                        <span className="font-bold text-indigo-600">
                          {isCampaignExpanded
                            ? "Encolher ▲"
                            : `Estender conjuntos (${adSetGroups.length}) e anúncios (${activeAdsCount}${
                                rejectedAdsCount > 0
                                  ? ` • ${rejectedAdsCount} rejeitado${rejectedAdsCount > 1 ? "s" : ""}`
                                  : ""
                              }) ▼`}
                        </span>
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {adManagerLink && (
                        <a
                          href={adManagerLink.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={adManagerLink.title}
                          className={adManagerLink.className}
                        >
                          {adManagerLink.label}
                        </a>
                      )}
                      {cmp.provider === "META" && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleAnalyzeMetricsWithAI(cmp.id)}
                          className="rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1.5 text-[11px] font-bold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60"
                        >
                          {busyAction === `metrics-ai-${cmp.id}`
                            ? "Analisando..."
                            : "Analisar IA"}
                        </button>
                      )}
                      {cmp.provider === "META" &&
                        cmp.meta_campaign_id &&
                        cmp.status !== "ARCHIVED" &&
                        cmp.status !== "ERROR" &&
                        cmp.last_verdict === "ESCALAR" && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void handleScaleCampaignBudget({
                                campaignId: cmp.id,
                                metaAdsetId: cmp.meta_adset_id || null,
                                label: cmp.name,
                                actionKey: `scale-cmp-${cmp.id}`,
                              })
                            }
                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {busyAction === `scale-cmp-${cmp.id}`
                              ? "Escalando..."
                              : "Escalar"}
                          </button>
                        )}
                      {cmp.provider === "META" && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setEditGoalsTarget(cmp)}
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                        >
                          Ajustar Meta
                        </button>
                      )}
                      {cmp.provider === "META" && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setDuplicateCampaignTarget(cmp)}
                          className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
                        >
                          Duplicar
                        </button>
                      )}
                      {cmp.provider === "META" &&
                        cmp.meta_campaign_id &&
                        cmp.status !== "ARCHIVED" &&
                        cmp.status !== "ERROR" && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setEditCampaignTarget(cmp)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                          >
                            Editar
                          </button>
                        )}
                      {cmp.provider === "META" &&
                        cmp.status !== "ARCHIVED" &&
                        cmp.status !== "ERROR" &&
                        (Boolean(cmp.meta_adset_id) ||
                          Boolean(cmp.last_insights_json?.adsets?.length) ||
                          (cmp.ads || []).some((a) =>
                            Boolean(a.meta_adset_id)
                          )) && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setAddCreativesTarget(cmp)}
                            className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-60"
                          >
                            + Criativo
                          </button>
                        )}
                      {cmp.status === "PAUSED" && cmp.meta_campaign_id && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleToggleCampaignStatus(cmp, "ACTIVE")
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          Ativar
                        </button>
                      )}
                      {cmp.status === "ACTIVE" && cmp.meta_campaign_id && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleToggleCampaignStatus(cmp, "PAUSED")
                          }
                          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                        >
                          Pausar
                        </button>
                      )}
                      {cmp.status !== "ARCHIVED" &&
                        cmp.status !== "ERROR" &&
                        cmp.meta_campaign_id && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              handleToggleCampaignStatus(cmp, "ARCHIVED")
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
                          >
                            Arquivar
                          </button>
                        )}
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleDeleteCampaign(cmp)}
                        title="Excluir campanha"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                      >
                        <TrashIcon />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </div>

                  {!isCampaignExpanded && cmp.error_message && (
                    <p className="mx-3.5 mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700 sm:mx-4">
                      Erro Meta Ads: {cmp.error_message}
                    </p>
                  )}

                  {isCampaignExpanded && (
                    <div className="min-w-0 max-w-full space-y-3 overflow-hidden border-t border-slate-200/80 bg-slate-50/50 p-2.5 sm:p-4">
                      {/* Métricas da janela */}
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">Gasto</p>
                          <p className="font-extrabold text-slate-900">
                            {formatMoney(spend, cmp.currency)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">Impressões</p>
                          <p className="font-extrabold text-slate-900">
                            {impressions !== undefined
                              ? Number(impressions).toLocaleString("pt-BR")
                              : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">Cliques</p>
                          <p className="font-extrabold text-slate-900">
                            {clicks ?? "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">CTR</p>
                          <p className="font-extrabold text-slate-900">
                            {ctr !== undefined ? `${Number(ctr).toFixed(2)}%` : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">CPC</p>
                          <p className="font-extrabold text-slate-900">
                            {formatMoney(cpc, cmp.currency)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">CPM</p>
                          <p className="font-extrabold text-slate-900">
                            {formatMoney(cpm, cmp.currency)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">Frequência</p>
                          <p className="font-extrabold text-slate-900">
                            {freq !== undefined ? Number(freq).toFixed(2) : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">Conversões</p>
                          <p className="font-extrabold text-slate-900">
                            {conversions ?? "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">CPA / CPL</p>
                          <p className="font-extrabold text-slate-900">
                            {formatMoney(cpa, cmp.currency)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-200/70 bg-white p-2">
                          <p className="text-[10px] text-slate-500">ROAS</p>
                          <p className="font-extrabold text-slate-900">
                            {roas !== null && roas !== undefined
                              ? `${Number(roas).toFixed(2)}x`
                              : "—"}
                          </p>
                        </div>
                      </div>

                      {cmp.last_verdict_reason && (
                        <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                          <strong>Análise:</strong> {cmp.last_verdict_reason}
                        </p>
                      )}

                      {cmp.error_message && (
                        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
                          Erro Meta Ads: {cmp.error_message}
                        </p>
                      )}

                      {adSetGroups.length > 0 && (
                        <div className="min-w-0 max-w-full space-y-2 overflow-hidden rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3">
                          <p className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold text-slate-700">
                            <span>
                              Conjuntos ({adSetGroups.length}) &amp; Anúncios ({activeAdsCount})
                            </span>
                            {rejectedAdsCount > 0 && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-800">
                                {rejectedAdsCount} anúncio{rejectedAdsCount > 1 ? "s" : ""} rejeitado{rejectedAdsCount > 1 ? "s" : ""}
                              </span>
                            )}
                          </p>
                          <div className="min-w-0 max-w-full divide-y divide-violet-200/70 overflow-hidden rounded-xl border border-violet-200/80 bg-white">
                            {adSetGroups.map((grp) => {
                              const adsetKey = `${cmp.id}::${grp.id}`;
                              const isAdSetExpanded = Boolean(
                                expandedAdSetKeys[adsetKey]
                              );

                              return (
                                <div
                                  key={grp.id}
                                  className={`min-w-0 max-w-full overflow-hidden transition-colors ${getEntityCardSurfaceClass(
                                    grp.status,
                                    "bg-indigo-50/20"
                                  )}`}
                                >
                                  {/* Nível 2: Conjunto de Anúncios */}
                                  <div className="flex min-w-0 max-w-full flex-col gap-2 p-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:p-3">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedAdSetKeys((prev) => ({
                                          ...prev,
                                          [adsetKey]: !prev[adsetKey],
                                        }))
                                      }
                                      aria-expanded={isAdSetExpanded}
                                      className="w-full min-w-0 max-w-full break-words text-left sm:flex-1"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                          aria-hidden="true"
                                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-violet-200 bg-white text-[9px] font-black text-violet-700"
                                        >
                                          {isAdSetExpanded ? "▼" : "▶"}
                                        </span>
                                        <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                                          ↳ Conjunto
                                        </span>
                                        <span
                                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${getEntityStatusBadgeClass(
                                            grp.status
                                          )}`}
                                        >
                                          {grp.status}
                                        </span>
                                        <span className="break-words text-xs font-extrabold text-slate-900">
                                          {grp.name}
                                        </span>
                                        <span className="text-[10px] font-semibold text-slate-500">
                                          ({grp.ads.length} anúncio(s))
                                        </span>
                                      </div>
                                      <p className="mt-1 text-[10px] text-slate-600">
                                        Gasto:{" "}
                                        <strong>
                                          {formatMoney(
                                            grp.metrics.spend,
                                            cmp.currency
                                          )}
                                        </strong>{" "}
                                        • Impr.:{" "}
                                        <strong>
                                          {Math.round(
                                            grp.metrics.impressions
                                          ).toLocaleString("pt-BR")}
                                        </strong>{" "}
                                        • Cliques:{" "}
                                        <strong>
                                          {Math.round(
                                            grp.metrics.clicks
                                          ).toLocaleString("pt-BR")}
                                        </strong>{" "}
                                        • CTR:{" "}
                                        <strong>
                                          {`${Number(grp.metrics.ctr).toFixed(2)}%`}
                                        </strong>{" "}
                                        • Conv.:{" "}
                                        <strong>
                                          {Math.round(
                                            grp.metrics.conversions
                                          ).toLocaleString("pt-BR")}
                                        </strong>{" "}
                                        • CPA:{" "}
                                        <strong>
                                          {formatMoney(
                                            grp.metrics.cpa,
                                            cmp.currency
                                          )}
                                        </strong>{" "}
                                        •{" "}
                                        <span className="font-bold text-indigo-600">
                                          {isAdSetExpanded
                                            ? "Encolher anúncios ▲"
                                            : `Estender anúncios (${grp.ads.length}) ▼`}
                                        </span>
                                      </p>
                                    </button>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {grp.verdict && (
                                        <span
                                          title={grp.verdictReason || undefined}
                                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${verdictBadgeClass(grp.verdict)}`}
                                        >
                                          Veredito: {grp.verdict}
                                        </span>
                                      )}
                                      {grp.verdict === "ESCALAR" &&
                                        cmp.provider === "META" &&
                                        cmp.status !== "ARCHIVED" &&
                                        cmp.status !== "ERROR" && (
                                          <button
                                            type="button"
                                            disabled={busyAction !== null}
                                            onClick={() =>
                                              void handleScaleCampaignBudget({
                                                campaignId: cmp.id,
                                                metaAdsetId:
                                                  grp.id !== "__default__"
                                                    ? grp.id
                                                    : cmp.meta_adset_id || null,
                                                label: grp.name,
                                                actionKey: `scale-grp-${cmp.id}-${grp.id}`,
                                              })
                                            }
                                            className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                                          >
                                            {busyAction ===
                                            `scale-grp-${cmp.id}-${grp.id}`
                                              ? "Escalando..."
                                              : "Escalar"}
                                          </button>
                                        )}
                                      {cmp.provider === "META" &&
                                        cmp.meta_campaign_id &&
                                        cmp.status !== "ARCHIVED" &&
                                        cmp.status !== "ERROR" &&
                                        grp.id !== "__default__" && (
                                          <button
                                            type="button"
                                            disabled={busyAction !== null}
                                            onClick={() =>
                                              setDuplicateAdSetTarget({
                                                campaign: cmp,
                                                group: grp,
                                              })
                                            }
                                            title="Duplicar conjunto de anúncios (cria cópia em PAUSED)"
                                            className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                                          >
                                            Duplicar
                                          </button>
                                        )}
                                      <button
                                        type="button"
                                        disabled={busyAction !== null}
                                        onClick={() => handleDeleteAdSet(cmp, grp)}
                                        title="Excluir conjunto"
                                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                                      >
                                        <TrashIcon className="h-3 w-3" />
                                        <span>Excluir</span>
                                      </button>
                                    </div>
                                  </div>

                                  {/* Nível 3: Anúncios do Conjunto (só expande ao clicar no Conjunto) */}
                                  {isAdSetExpanded && (
                                    <div className="min-w-0 max-w-full space-y-2 overflow-hidden border-t border-violet-200/60 bg-white/80 p-2 sm:p-2.5 sm:pl-5">
                                      {grp.verdictReason && (
                                        <p className="break-words rounded-md bg-slate-50 px-2.5 py-1.5 text-[10px] leading-snug text-slate-600">
                                          <strong>Análise do conjunto:</strong>{" "}
                                          {grp.verdictReason}
                                        </p>
                                      )}

                                      {grp.ads.length === 0 ? (
                                        <p className="rounded-lg border border-dashed border-slate-200 bg-white px-2.5 py-2 text-[10px] text-slate-500">
                                          Nenhum anúncio ativo registrado neste
                                          conjunto.
                                        </p>
                                      ) : (
                                        <div className="min-w-0 max-w-full divide-y divide-slate-200/80 overflow-hidden rounded-lg border border-slate-200 bg-white">
                                          {grp.ads.map(
                                            ({
                                              ad,
                                              metrics: adM,
                                              verdict: adVerdict,
                                              verdictReason: adVerdictReason,
                                            }) => {
                                              const adSpend = adM.spend;
                                              const adImpr = adM.impressions;
                                              const adClicks = adM.clicks;
                                              const adCtr = adM.ctr;
                                              const adCpc = adM.cpc;
                                              const adCpm = adM.cpm;
                                              const adFreq = adM.frequency;
                                              const adConv = adM.conversions;
                                              const adCpa = adM.cpa;
                                              const adRoas = adM.roas;
                                              const isAdExpanded = Boolean(
                                                expandedAdIds[ad.id]
                                              );
                                              const adMetaEff =
                                                ad.last_insights_json
                                                  ?.meta_effective_status ?? null;
                                              const adRejected = isAdRejected(
                                                ad.status,
                                                adMetaEff,
                                                ad.error_message
                                              );
                                              const adStatusLabel =
                                                formatAdStatusBadgeLabel(
                                                  ad.status,
                                                  adMetaEff,
                                                  ad.error_message
                                                );

                                              return (
                                                <div
                                                  key={ad.id}
                                                  className={`min-w-0 max-w-full overflow-hidden text-[11px] transition-colors ${getEntityCardSurfaceClass(
                                                    ad.status
                                                  )}`}
                                                >
                                                  <div className="flex min-w-0 max-w-full flex-col gap-2 px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                                                    <div className="flex w-full min-w-0 max-w-full items-start gap-2 sm:flex-1 sm:items-center">
                                                      {ad.image_url && (
                                                        <ZoomableCreativeThumb
                                                          images={[
                                                            ad.image_url,
                                                          ]}
                                                          title={
                                                            ad.headline ||
                                                            ad.ad_name
                                                          }
                                                          onZoom={
                                                            setLightboxState
                                                          }
                                                          sizeClass="h-9 w-9"
                                                          roundedClass="rounded"
                                                          badgeSizeClass="h-4 w-4"
                                                          iconSizeClass="h-2.5 w-2.5"
                                                        />
                                                      )}
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          setExpandedAdIds(
                                                            (prev) => ({
                                                              ...prev,
                                                              [ad.id]:
                                                                !prev[ad.id],
                                                            })
                                                          )
                                                        }
                                                        aria-expanded={
                                                          isAdExpanded
                                                        }
                                                        className="min-w-0 max-w-full flex-1 break-words text-left"
                                                      >
                                                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                                          <span
                                                            aria-hidden="true"
                                                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-[8px] font-black text-slate-600"
                                                          >
                                                            {isAdExpanded
                                                              ? "▼"
                                                              : "▶"}
                                                          </span>
                                                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-slate-700">
                                                            • Anúncio
                                                          </span>
                                                          <span
                                                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${getEntityStatusBadgeClass(
                                                              ad.status,
                                                              adMetaEff
                                                            )}`}
                                                          >
                                                            {adStatusLabel}
                                                          </span>
                                                          <span className="min-w-0 max-w-full break-words font-bold text-slate-900">
                                                            {ad.headline ||
                                                              ad.ad_name}
                                                          </span>
                                                          {adVerdict && (
                                                            <span
                                                              title={
                                                                adVerdictReason ||
                                                                undefined
                                                              }
                                                              className={`rounded-full border px-1.5 py-0.5 text-[9px] font-extrabold ${verdictBadgeClass(adVerdict)}`}
                                                            >
                                                              Veredito:{" "}
                                                              {adVerdict}
                                                            </span>
                                                          )}
                                                        </div>
                                                        <p className="mt-0.5 text-[10px] text-slate-600">
                                                          Gasto:{" "}
                                                          <strong>
                                                            {formatMoney(
                                                              adSpend,
                                                              cmp.currency
                                                            )}
                                                          </strong>{" "}
                                                          • Cliques:{" "}
                                                          <strong>
                                                            {adClicks}
                                                          </strong>{" "}
                                                          • CTR:{" "}
                                                          <strong>
                                                            {`${Number(adCtr).toFixed(2)}%`}
                                                          </strong>{" "}
                                                          • Conv.:{" "}
                                                          <strong>
                                                            {adConv}
                                                          </strong>{" "}
                                                          • CPA:{" "}
                                                          <strong>
                                                            {formatMoney(
                                                              adCpa,
                                                              cmp.currency
                                                            )}
                                                          </strong>{" "}
                                                          •{" "}
                                                          <span className="font-bold text-indigo-600">
                                                            {isAdExpanded
                                                              ? "Encolher ▲"
                                                              : "Detalhes ▼"}
                                                          </span>
                                                        </p>
                                                        {adRejected && (
                                                          <p className="mt-1 rounded bg-rose-100/80 px-2 py-1 text-[10px] font-semibold leading-snug text-rose-800">
                                                            <strong>
                                                              Rejeitado pela Meta:
                                                            </strong>{" "}
                                                            {formatMetaRejectionReasonPtBr(
                                                              ad.error_message
                                                            ) ||
                                                              "Este anúncio foi reprovado na revisão da Meta Ads."}
                                                          </p>
                                                        )}
                                                      </button>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-1">
                                                      {adVerdict === "ESCALAR" &&
                                                        cmp.provider === "META" &&
                                                        ad.status !== "ERROR" &&
                                                        ad.status !==
                                                          "ARCHIVED" && (
                                                          <button
                                                            type="button"
                                                            disabled={
                                                              busyAction !== null
                                                            }
                                                            onClick={() =>
                                                              void handleScaleCampaignBudget(
                                                                {
                                                                  campaignId:
                                                                    cmp.id,
                                                                  metaAdsetId:
                                                                    ad.meta_adset_id ||
                                                                    (grp.id !==
                                                                    "__default__"
                                                                      ? grp.id
                                                                      : cmp.meta_adset_id ||
                                                                        null),
                                                                  adId: ad.id,
                                                                  label:
                                                                    ad.headline ||
                                                                    ad.ad_name,
                                                                  actionKey: `scale-ad-${ad.id}`,
                                                                }
                                                              )
                                                            }
                                                            className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                                                          >
                                                            {busyAction ===
                                                            `scale-ad-${ad.id}`
                                                              ? "Escalando..."
                                                              : "Escalar"}
                                                          </button>
                                                        )}
                                                      {ad.meta_ad_id &&
                                                        ad.status !== "ERROR" &&
                                                        ad.status !==
                                                          "ARCHIVED" && (
                                                          <button
                                                            type="button"
                                                            disabled={
                                                              busyAction !== null
                                                            }
                                                            onClick={() =>
                                                              setEditAdTarget(ad)
                                                            }
                                                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                                                          >
                                                            Editar
                                                          </button>
                                                        )}
                                                      {ad.meta_ad_id &&
                                                        ad.status ===
                                                          "PAUSED" && (
                                                          <button
                                                            type="button"
                                                            disabled={
                                                              busyAction !== null
                                                            }
                                                            onClick={() =>
                                                              void handleToggleAdStatus(
                                                                ad,
                                                                "ACTIVE"
                                                              )
                                                            }
                                                            className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                                          >
                                                            Ativar
                                                          </button>
                                                        )}
                                                      {ad.meta_ad_id &&
                                                        ad.status ===
                                                          "ACTIVE" && (
                                                          <button
                                                            type="button"
                                                            disabled={
                                                              busyAction !== null
                                                            }
                                                            onClick={() =>
                                                              void handleToggleAdStatus(
                                                                ad,
                                                                "PAUSED"
                                                              )
                                                            }
                                                            className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                                                          >
                                                            Pausar
                                                          </button>
                                                        )}
                                                      <button
                                                        type="button"
                                                        disabled={
                                                          busyAction !== null
                                                        }
                                                        onClick={() =>
                                                          handleDeleteAd(
                                                            cmp,
                                                            ad
                                                          )
                                                        }
                                                        title="Excluir anúncio"
                                                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                                                      >
                                                        <TrashIcon className="h-3 w-3" />
                                                        <span>Excluir</span>
                                                      </button>
                                                    </div>
                                                  </div>

                                                  {isAdExpanded && (
                                                    <div className="min-w-0 max-w-full space-y-1.5 break-words border-t border-slate-100 bg-slate-50/80 px-2.5 py-2 text-[10px] text-slate-600 sm:px-3">
                                                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                                                        <span>
                                                          Impressões:{" "}
                                                          <strong>
                                                            {Math.round(
                                                              adImpr
                                                            ).toLocaleString(
                                                              "pt-BR"
                                                            )}
                                                          </strong>
                                                        </span>
                                                        <span>
                                                          CPC:{" "}
                                                          <strong>
                                                            {formatMoney(
                                                              adCpc,
                                                              cmp.currency
                                                            )}
                                                          </strong>
                                                        </span>
                                                        <span>
                                                          CPM:{" "}
                                                          <strong>
                                                            {formatMoney(
                                                              adCpm,
                                                              cmp.currency
                                                            )}
                                                          </strong>
                                                        </span>
                                                        <span>
                                                          Frequência:{" "}
                                                          <strong>
                                                            {Number(
                                                              adFreq
                                                            ).toFixed(2)}
                                                          </strong>
                                                        </span>
                                                        <span>
                                                          ROAS:{" "}
                                                          <strong>
                                                            {adRoas !== null &&
                                                            adRoas !== undefined
                                                              ? `${Number(adRoas).toFixed(2)}x`
                                                              : "—"}
                                                          </strong>
                                                        </span>
                                                      </div>
                                                      {ad.primary_text && (
                                                        <p className="leading-snug">
                                                          <strong>
                                                            Legenda:
                                                          </strong>{" "}
                                                          {ad.primary_text}
                                                        </p>
                                                      )}
                                                      {adVerdictReason && (
                                                        <p className="leading-snug">
                                                          <strong>
                                                            Motivo do veredito:
                                                          </strong>{" "}
                                                          {adVerdictReason}
                                                        </p>
                                                      )}
                                                      {ad.error_message && (
                                                        <p className="font-bold text-rose-700">
                                                          {adRejected
                                                            ? "Motivo da rejeição:"
                                                            : "Erro:"}{" "}
                                                          {adRejected
                                                            ? formatMetaRejectionReasonPtBr(
                                                                ad.error_message
                                                              )
                                                            : ad.error_message}
                                                        </p>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              );
                                            }
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
        );
      })()}

      {addCreativesTarget && (
        <AddCreativesModal
          companyId={companyId}
          campaign={addCreativesTarget}
          availableCampaigns={(state?.campaigns || []).filter(
            (c) =>
              c.provider === "META" &&
              c.status !== "ARCHIVED" &&
              c.status !== "ERROR" &&
              (Boolean(c.meta_adset_id) ||
                Boolean(c.last_insights_json?.adsets?.length) ||
                (c.ads || []).some((a) => Boolean(a.meta_adset_id)))
          )}
          publishedPosts={publishedPosts}
          topics={topics}
          onClose={() => setAddCreativesTarget(null)}
          onAdded={(addedCount, failedCount) => {
            setAddCreativesTarget(null);
            void fetchAdsState();
            setNotice({
              type: failedCount > 0 && addedCount === failedCount ? "error" : "success",
              text:
                failedCount > 0
                  ? `${addedCount} criativo(s) processado(s) na campanha (${failedCount} com erro).`
                  : `${addedCount} novo(s) anúncio(s) adicionado(s) em PAUSED no conjunto.`,
            });
          }}
        />
      )}

      {scaleBudgetTarget && (
        <ScaleBudgetModal
          companyId={companyId}
          target={scaleBudgetTarget}
          onClose={() => setScaleBudgetTarget(null)}
          onScaled={(res) => {
            const cmpCurrency = scaleBudgetTarget.campaign.currency || "BRL";
            setScaleBudgetTarget(null);
            void fetchAdsState();
            const prevStr = formatMoney(
              res.previousBudgetCents / 100,
              cmpCurrency
            );
            const nextStr = formatMoney(res.newBudgetCents / 100, cmpCurrency);
            const pausedTxt =
              res.pausedSiblingsCount > 0
                ? ` • ${res.pausedSiblingsCount} anúncio(s) concorrente(s) pausado(s) para focar 100% da verba`
                : "";
            setNotice({
              type: "success",
              text: `Orçamento escalado em +${res.percent}% na Meta Ads (${
                res.scope === "CAMPAIGN" ? "Campanha CBO" : "Conjunto"
              }): ${prevStr}/dia → ${nextStr}/dia${pausedTxt}!`,
            });
          }}
        />
      )}

      {editCampaignTarget && (
        <EditCampaignModal
          companyId={companyId}
          campaign={editCampaignTarget}
          onClose={() => setEditCampaignTarget(null)}
          onSaved={() => {
            setEditCampaignTarget(null);
            void fetchAdsState();
            setNotice({
              type: "success",
              text: "Campanha atualizada na Meta Ads e sincronizada no PilotFlow.",
            });
          }}
        />
      )}

      {editGoalsTarget && (
        <EditCampaignGoalsModal
          companyId={companyId}
          campaign={editGoalsTarget}
          accountFallback={
            state?.ad_accounts.find(
              (a) => a.ad_account_id === editGoalsTarget.ad_account_id
            ) || null
          }
          onClose={() => setEditGoalsTarget(null)}
          onSaved={() => {
            setEditGoalsTarget(null);
            void fetchAdsState();
            setNotice({
              type: "success",
              text: "Metas de lucro da campanha atualizadas e veredito recalculado!",
            });
          }}
        />
      )}

      {duplicateCampaignTarget && (
        <DuplicateCampaignModal
          companyId={companyId}
          campaign={duplicateCampaignTarget}
          adAccounts={state?.ad_accounts || []}
          onClose={() => setDuplicateCampaignTarget(null)}
          onDuplicated={(newCmp) => {
            setDuplicateCampaignTarget(null);
            void fetchAdsState();
            setNotice({
              type: "success",
              text: `Campanha "${newCmp.name}" duplicada em PAUSED sem re-upload!`,
            });
          }}
        />
      )}

      {duplicateAdSetTarget && (
        <DuplicateAdSetModal
          companyId={companyId}
          campaign={duplicateAdSetTarget.campaign}
          group={duplicateAdSetTarget.group}
          onClose={() => setDuplicateAdSetTarget(null)}
          onDuplicated={(res) => {
            setDuplicateAdSetTarget(null);
            void fetchAdsState();
            setNotice({
              type: "success",
              text: `Conjunto "${res.newAdsetName}" duplicado em PAUSED com ${res.clonedCount} anúncio(s) sem re-upload!`,
            });
          }}
        />
      )}

      {editAdTarget && (
        <EditAdModal
          companyId={companyId}
          ad={editAdTarget}
          onClose={() => setEditAdTarget(null)}
          onSaved={() => {
            setEditAdTarget(null);
            void fetchAdsState();
            setNotice({
              type: "success",
              text: "Anúncio atualizado na Meta Ads e sincronizado no PilotFlow.",
            });
          }}
        />
      )}

      {diagnosisModalOpen && (() => {
        const isDiagnosisLoading =
          busyAction === "metrics-ai" ||
          Boolean(busyAction?.startsWith("metrics-ai-"));
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs"
            onClick={() => setDiagnosisModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Diagnóstico IA de Métricas"
              className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-cyan-200 bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-cyan-100 pb-3">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-cyan-950">
                    Diagnóstico IA de Métricas
                  </h3>
                  <p className="mt-0.5 text-[11px] text-cyan-800/80">
                    {isDiagnosisLoading ? (
                      <>
                        {diagnosisModalScope || "Analisando..."} • Janela:{" "}
                        {selectedWindow}
                      </>
                    ) : metricsDiagnosis ? (
                      <>
                        {metricsDiagnosis.scope_label || diagnosisModalScope} •
                        Gerado em{" "}
                        {new Date(metricsDiagnosis.generated_at).toLocaleString(
                          "pt-BR"
                        )}
                      </>
                    ) : (
                      diagnosisModalScope || `Janela: ${selectedWindow}`
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isDiagnosisLoading && metricsDiagnosis && (
                    <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-0.5 text-[10px] font-bold text-cyan-800">
                      Motor: {metricsDiagnosis.provider_used}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setDiagnosisModalOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-4">
                {isDiagnosisLoading ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-cyan-200 bg-cyan-50/60 px-6 py-12 text-center">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-cyan-200 border-t-cyan-600" />
                    <p className="mt-4 text-sm font-extrabold text-cyan-950">
                      Analisando métricas com IA...
                    </p>
                    <p className="mt-1 text-xs text-cyan-800/80">
                      {diagnosisModalScope || "Escopo selecionado"} • Janela:{" "}
                      {selectedWindow}
                    </p>
                    <p className="mt-2 text-[11px] text-slate-600">
                      Aguarde alguns segundos — o diagnóstico aparecerá
                      automaticamente aqui.
                    </p>
                  </div>
                ) : diagnosisModalError ? (
                  <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                    <p className="font-bold">{diagnosisModalError}</p>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void handleAnalyzeMetricsWithAI(
                          diagnosisModalCampaignId || undefined
                        )
                      }
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-extrabold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : metricsDiagnosis ? (
                  <>
                    {metricsDiagnosis.fallback_notice && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900">
                        {metricsDiagnosis.fallback_notice}
                      </div>
                    )}

                    <p className="rounded-xl border border-cyan-200/80 bg-cyan-50/40 p-3.5 text-xs leading-relaxed text-slate-800">
                      {metricsDiagnosis.summary}
                    </p>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div className="rounded-xl border border-emerald-200 bg-white p-3.5 text-xs">
                        <p className="font-extrabold text-emerald-900">
                          Pontos Fortes
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-700">
                          {metricsDiagnosis.highlights.length > 0 ? (
                            metricsDiagnosis.highlights.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))
                          ) : (
                            <li>Sem destaques positivos relevantes ainda.</li>
                          )}
                        </ul>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-white p-3.5 text-xs">
                        <p className="font-extrabold text-amber-900">Alertas</p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-700">
                          {metricsDiagnosis.alerts.length > 0 ? (
                            metricsDiagnosis.alerts.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))
                          ) : (
                            <li>Nenhum alerta crítico neste período.</li>
                          )}
                        </ul>
                      </div>
                      <div className="rounded-xl border border-indigo-200 bg-white p-3.5 text-xs">
                        <p className="font-extrabold text-indigo-900">
                          Próximas Ações
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-700">
                          {metricsDiagnosis.next_actions.length > 0 ? (
                            metricsDiagnosis.next_actions.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))
                          ) : (
                            <li>
                              Continue monitorando após atingir a amostra
                              mínima.
                            </li>
                          )}
                        </ul>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                {!isDiagnosisLoading && metricsDiagnosis && (
                  <button
                    type="button"
                    disabled={openingPdfType !== null}
                    onClick={() => void handleOpenDiagnosisPdf()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-800 shadow-xs hover:border-red-300 hover:bg-red-50/50 disabled:opacity-60"
                  >
                    <span className="inline-flex items-center rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wide text-white">
                      PDF
                    </span>
                    <span>
                      {openingPdfType === "diagnosis"
                        ? "Abrindo PDF..."
                        : "Abrir PDF"}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[10px] text-slate-400"
                    >
                      ↗
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void handleAnalyzeMetricsWithAI(
                      diagnosisModalCampaignId || undefined
                    )
                  }
                  className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2 text-xs font-extrabold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60"
                >
                  Reanalisar
                </button>
                <button
                  type="button"
                  onClick={() => setDiagnosisModalOpen(false)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {advisorModalOpen && (() => {
        const isAdvisorLoading = busyAction === "advisor";
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs"
            onClick={() => setAdvisorModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Consultor IA de Verba e Novos Ganchos"
              className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-indigo-100 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-indigo-950">
                    Consultor IA de Verba &amp; Novos Ganchos Orgânicos
                  </h3>
                  <p className="mt-0.5 text-[11px] text-indigo-800/80">
                    {isAdvisorLoading
                      ? "Analisando campanhas e oportunidades de copy..."
                      : advisor
                        ? `Gerado em ${new Date(
                            advisor.generated_at
                          ).toLocaleString("pt-BR")}`
                        : "Recomendações estratégicas"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isAdvisorLoading && advisor && (
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                      Motor: {advisor.provider_used}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setAdvisorModalOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    Fechar
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-4">
                {isAdvisorLoading ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50/60 px-6 py-12 text-center">
                    <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
                    <p className="mt-4 text-sm font-extrabold text-indigo-950">
                      Gerando recomendações de verba e novos ganchos com IA...
                    </p>
                    <p className="mt-2 text-[11px] text-slate-600">
                      Aguarde alguns segundos — o relatório aparecerá
                      automaticamente aqui.
                    </p>
                  </div>
                ) : advisorModalError ? (
                  <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                    <p className="font-bold">{advisorModalError}</p>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleLoadAdvisor()}
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-extrabold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : advisor ? (
                  <>
                    {advisor.fallback_notice && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900">
                        {advisor.fallback_notice}
                      </div>
                    )}

                    {advisor.budget_recommendations.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-slate-700">
                          Realocação de Orçamento:
                        </p>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                          {advisor.budget_recommendations.map((rec, i) => (
                            <div
                              key={i}
                              className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                            >
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  rec.action === "ESCALAR"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : rec.action === "PAUSAR"
                                      ? "bg-rose-100 text-rose-800"
                                      : "bg-indigo-100 text-indigo-800"
                                }`}
                              >
                                {rec.action}
                              </span>
                              <p className="mt-1 font-extrabold text-slate-900">
                                {rec.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                {rec.reason}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {advisor.creative_hooks.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-slate-700">
                          Novos Ganchos de Copy para Testar no Estúdio Manual:
                        </p>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                          {advisor.creative_hooks.map((hook, i) => (
                            <div
                              key={i}
                              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                            >
                              <div>
                                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                                  {hook.angle}
                                </span>
                                <p className="mt-1.5 font-extrabold text-slate-900">
                                  {hook.headline_suggestion}
                                </p>
                                <p className="mt-1 text-[11px] text-slate-600">
                                  {hook.hook_text}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdvisorModalOpen(false);
                                  onUseHookInStudio(
                                    `Título em destaque: "${hook.headline_suggestion}"\nÂngulo: ${hook.angle}\nDireção: ${hook.hook_text}`
                                  );
                                }}
                                className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                              >
                                Testar no Estúdio Manual →
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                {!isAdvisorLoading && advisor && (
                  <button
                    type="button"
                    disabled={openingPdfType !== null}
                    onClick={() => void handleOpenAdvisorPdf()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-800 shadow-xs hover:border-red-300 hover:bg-red-50/50 disabled:opacity-60"
                  >
                    <span className="inline-flex items-center rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wide text-white">
                      PDF
                    </span>
                    <span>
                      {openingPdfType === "advisor"
                        ? "Abrindo PDF..."
                        : "Abrir PDF"}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[10px] text-slate-400"
                    >
                      ↗
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleLoadAdvisor()}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-extrabold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                >
                  Reanalisar
                </button>
                <button
                  type="button"
                  onClick={() => setAdvisorModalOpen(false)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          title={lightboxState.title}
          onClose={() => setLightboxState(null)}
        />
      )}

      <DoubleConfirmDeleteModal
        request={deleteConfirmRequest}
        onClose={() => setDeleteConfirmRequest(null)}
      />
    </div>
  );
}
