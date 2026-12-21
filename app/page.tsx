"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FloatingNoticeToast } from "@/app/components/FloatingNoticeToast";
import {
  sharePostToWhatsApp,
  type WhatsAppPostPayload,
} from "@/lib/whatsapp-share";
import packageJson from "../package.json";

const APP_VERSION = packageJson.version;
import {
  AI_PHOTO_PROMPT_EXAMPLES,
  applyBrandColorDraft,
  BRAND_CARD_LAYOUTS,
  BRAND_COLOR_FIELDS,
  type BrandColorFieldKey,
  createBrandColorDrafts,
  LUMINOUS_THEME_PRESETS,
  MAX_PHOTO_UPLOAD_BYTES,
  NICHE_TOPIC_TEMPLATES,
  normalizeBrandCardLayout,
  normalizeBrandHexColor,
  PHOTO_UPLOAD_SPEC_TEXT,
  SCHEDULE_TIME_SLOTS,
  validatePhotoDimensions,
  WEEKDAY_LABELS,
} from "@/lib/presets";
import { isDemoCompany } from "@/lib/demo-mode";
import {
  extractPublishedMetaChannelIds,
  isRealExternalPostId,
} from "@/lib/meta-published-ids";
import {
  buildSupportWhatsappPreviewText,
  buildSupportWhatsappUrl,
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_DISPLAY,
  TIP_COMPLETED_DEFAULT_MESSAGE,
  TIP_ENCOURAGEMENT_TEXT,
} from "@/lib/support";
import {
  buildPostCategoryOptions,
  buildPostSpecificTopicOptions,
  buildTopicMetaMap,
  findSimilarTopicCategory,
  getPostCategoryKey,
  getPostSpecificTopicKey,
  getPostTopicDisplay,
  normalizeCategoryBasic,
} from "@/lib/ads-report-helpers";
import {
  BoostCampaignModal,
  CampaignsPanel,
  PostExternalLinks,
  PostOrganicMetricsBar,
} from "./components/CampaignsModule";
import { AIServiceSelectorCard } from "./components/AIServiceSelectorCard";
import { CommentAutomationPanel } from "./components/CommentAutomationPanel";
import { StorageManagerPanel } from "./components/StorageManagerPanel";
import { calculateExtraStorageBilling } from "@/lib/storage-billing";
import {
  AjudaIAClient,
  clearStoredAssistantMessages,
  createInitialAssistantMessages,
  loadStoredAssistantMessages,
  loadStoredAssistantOpen,
  saveStoredAssistantMessages,
  saveStoredAssistantOpen,
} from "./components/AjudaIAClient";
import { ImageLightboxModal } from "./components/ImageLightboxModal";
import { PdfGuideButton } from "./components/PdfGuideButton";
import { SearchableSelect } from "./components/SearchableSelect";
import {
  INTEGRATION_GUIDES,
  META_INTEGRATION_GUIDES,
} from "@/lib/integration-guides";
import {
  DoubleConfirmDeleteModal,
  DoubleConfirmRequest,
} from "./components/DoubleConfirmDeleteModal";
import {
  AssistantChatMessage,
  AssistantNavigationTarget,
  AssistantTopicDraft,
} from "@/lib/assistant-knowledge";
import {
  AI_SERVICE_DEFINITIONS,
  AIServiceKey,
  AIServicePreference,
  encodeAIServiceOptionValue,
  encodeImageSelectionOverride,
  encodeTextSelectionOverride,
  findCatalogModelOption,
  getCatalogForService,
  getDefaultAIServicePreferences,
  getServiceDefinition,
  resolveCompanyAIServicePreferences,
  resolveImageOverrideForSave,
  resolveTextOverrideForSave,
  toLegacyImageProvider,
  toLegacyTextProvider,
} from "@/lib/ai-catalog";
import {
  AdAccountConfig,
  AIProvider,
  AIPhotoMode,
  ApprovalMode,
  AspectRatio,
  AuditLogItem,
  BrandSettings,
  Company,
  CompanyIntegrationsPublic,
  CompanyStatus,
  CompanyStorageSummary,
  GeneratedContentPayload,
  ImageAIProvider,
  ImprovementTip,
  isCreativeAiPhotoMode,
  isPlanAiPhotoRequired,
  Plan,
  PostFormat,
  PostHistoryItem,
  PostOrganicMetrics,
  PublishTargets,
  Topic,
  TopicCategory,
  TopicPhoto,
  TopicPhotoRole,
  TopicPhotoUsageMode,
  TopicRawArtQueueMode,
  TopicRepostCaptionMode,
  TopicRepostMode,
  UserRole,
} from "@/lib/types";

interface SessionUser {
  id: string;
  company_id: string | null;
  role: UserRole;
  email: string;
  name: string;
}

interface WorkspaceData {
  database_mode: "supabase" | "memory";
  company: Company;
  plan: Plan;
  brand: BrandSettings;
  integrations: CompanyIntegrationsPublic;
  topic_categories?: TopicCategory[];
  topics: Topic[];
  photos: TopicPhoto[];
  posts: PostHistoryItem[];
  audits: AuditLogItem[];
  tips: ImprovementTip[];
}

interface AdminCompanyRow extends Company {
  plan_name: string;
  plan_price: number;
  plan_limit: number;
  plan_max_topics?: number;
  extra_storage_price_per_gb_brl?: number;
  extra_storage_cost_brl?: number;
  extra_storage_prorated_brl?: number;
  extra_storage_is_prorated?: boolean;
  days_until_due?: number;
  total_first_month_brl?: number;
  total_monthly_brl?: number;
  topics_count: number;
  integrations: CompanyIntegrationsPublic;
}

interface AdminSnapshot {
  database_mode: "supabase" | "memory";
  reels_renderer_ready?: boolean;
  metrics: {
    total_companies: number;
    active_companies: number;
    trial_companies: number;
    blocked_or_due: number;
    mrr_plan_brl?: number;
    mrr_extra_storage_brl?: number;
    mrr_brl: number;
    total_posts_month: number;
  };
  plans: Plan[];
  companies: AdminCompanyRow[];
  users: Array<{
    id: string;
    company_id: string | null;
    name: string;
    email: string;
    role: UserRole;
  }>;
  posts: PostHistoryItem[];
  audits: AuditLogItem[];
  tips: ImprovementTip[];
}

interface StudioPreviewState {
  companyId: string;
  draftPostId?: string | null;
  topicId: string | null;
  topicTitle: string;
  providerUsed: string;
  imageProviderUsed?: string;
  format: PostFormat;
  aspectRatio: AspectRatio;
  slidesCount: number;
  imageUrl: string;
  imageUrls: string[];
  storyImageUrls?: string[];
  videoUrl?: string | null;
  publishTargets?: PublishTargets;
  demoSimulated?: boolean;
  post: GeneratedContentPayload;
  logs: string[];
}

type ClientTab =
  | "dashboard"
  | "topics"
  | "studio"
  | "brand"
  | "integrations"
  | "history"
  | "campaigns"
  | "comments"
  | "comment_automation"
  | "storage"
  | "support";

type AdminTab = "overview" | "companies" | "plans" | "audit" | "tips";

function fileToBase64(file: File): Promise<{
  base64: string;
  contentType: string;
  width?: number;
  height?: number;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || "");
      if (typeof document === "undefined" || !file.type.startsWith("image/")) {
        resolve({
          base64: rawDataUrl,
          contentType: file.type || "image/jpeg",
        });
        return;
      }

      const img = new Image();
      img.onload = () => {
        const origWidth = img.width || undefined;
        const origHeight = img.height || undefined;
        const maxSide = 1280;
        const largest = Math.max(img.width || 1, img.height || 1);
        const scale = Math.min(1, maxSide / largest);

        if (
          scale >= 1 &&
          file.size <= 450_000 &&
          file.type !== "image/webp"
        ) {
          resolve({
            base64: rawDataUrl,
            contentType: file.type || "image/jpeg",
            width: origWidth,
            height: origHeight,
          });
          return;
        }

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({
            base64: rawDataUrl,
            contentType: file.type || "image/jpeg",
            width: origWidth,
            height: origHeight,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let outputMime =
          file.type === "image/png" ? "image/png" : "image/jpeg";
        if (outputMime === "image/png") {
          try {
            const pixels = ctx.getImageData(
              0,
              0,
              canvas.width,
              canvas.height
            ).data;
            let hasTransparency = false;
            for (let p = 3; p < pixels.length; p += 16) {
              if (pixels[p] < 250) {
                hasTransparency = true;
                break;
              }
            }
            if (!hasTransparency) {
              outputMime = "image/jpeg";
            }
          } catch {
            // segue com PNG se não conseguir inspecionar pixels
          }
        }
        resolve({
          base64: canvas.toDataURL(outputMime, 0.85),
          contentType: outputMime,
          width: origWidth,
          height: origHeight,
        });
      };
      img.onerror = () =>
        resolve({
          base64: rawDataUrl,
          contentType: file.type || "image/jpeg",
        });
      img.src = rawDataUrl;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const MAX_SINGLE_REQUEST_BASE64_LEN = 2_800_000;
const CHUNK_RAW_BYTES = 1_800_000;

function blobToBase64Data(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const str = String(r.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    r.onerror = () => reject(new Error("Falha ao ler arquivo para envio."));
    r.readAsDataURL(blob);
  });
}

async function preparePhotoUploadPayload(params: {
  file: File;
  base64: string;
  contentType: string;
  companyId: string;
  onChunkProgress?: (chunkNum: number, totalChunks: number) => void;
}): Promise<{
  fileBase64?: string;
  chunkUploadId?: string;
  chunkCount?: number;
  contentType: string;
}> {
  const { file, base64, contentType, companyId, onChunkProgress } = params;
  if (base64.length <= MAX_SINGLE_REQUEST_BASE64_LEN) {
    return { fileBase64: base64, contentType };
  }
  const chunkCount = Math.max(1, Math.ceil(file.size / CHUNK_RAW_BYTES));
  const uploadId = `up-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  for (let idx = 0; idx < chunkCount; idx += 1) {
    onChunkProgress?.(idx + 1, chunkCount);
    const start = idx * CHUNK_RAW_BYTES;
    const end = Math.min(file.size, start + CHUNK_RAW_BYTES);
    const chunkBase64 = await blobToBase64Data(file.slice(start, end));
    const chunkRes = await fetch("/api/saas/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upload_photo_chunk",
        companyId,
        uploadId,
        chunkIndex: idx,
        chunkBase64,
      }),
    });
    const chunkData = (await chunkRes.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!chunkRes.ok) {
      throw new Error(
        chunkData.error ||
          `Erro ao enviar parte ${idx + 1}/${chunkCount} de "${file.name}" (HTTP ${chunkRes.status}).`
      );
    }
  }
  return {
    chunkUploadId: uploadId,
    chunkCount,
    contentType: file.type || contentType || "image/heic",
  };
}

function daysUntil(isoDate?: string | null): number | null {
  if (!isoDate) return null;
  return Math.ceil(
    (new Date(isoDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
  );
}

function normalizeVisualMode(mode?: AIPhotoMode): AIPhotoMode {
  if (mode === "RAW_ART") return "RAW_ART";
  if (mode === "RAW_VIDEO") return "RAW_VIDEO";
  if (
    mode === "AI_FULL_CREATIVE" ||
    mode === "AI_REAL_PHOTOS" ||
    mode === "EDITORIAL_MOCKUP" ||
    mode === "ENHANCE"
  ) {
    return "AI_FULL_CREATIVE";
  }
  return "NONE";
}

function formatVideoDuration(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "MP4";
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function formatVideoSizeMb(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  return `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}

async function extractVideoMetadataAndCover(file: File): Promise<{
  durationSec: number;
  width: number;
  height: number;
  thumbnailBase64: string | null;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      resolve({
        durationSec: 0,
        width: 0,
        height: 0,
        thumbnailBase64: null,
      });
    }, 12_000);

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup();
      reject(
        new Error(
          `Não foi possível ler o vídeo "${file.name}". Use um arquivo MP4 (H.264) válido.`
        )
      );
    };

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      const captureAt = Math.min(1.0, Math.max(0.1, durationSec * 0.15));
      try {
        video.currentTime = durationSec > 0.2 ? captureAt : 0;
      } catch {
        window.clearTimeout(timeout);
        cleanup();
        resolve({ durationSec, width, height, thumbnailBase64: null });
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      let thumbnailBase64: string | null = null;
      try {
        const maxSide = 1080;
        const scale =
          width > 0 && height > 0
            ? Math.min(1, maxSide / Math.max(width, height))
            : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((width || 720) * scale));
        canvas.height = Math.max(1, Math.round((height || 1280) * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          thumbnailBase64 = canvas.toDataURL("image/jpeg", 0.84);
        }
      } catch {
        thumbnailBase64 = null;
      }
      cleanup();
      resolve({ durationSec, width, height, thumbnailBase64 });
    };
  });
}

function uploadVideoToR2WithProgress(
  uploadUrl: string,
  file: File,
  contentType: string,
  onPercent: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onPercent(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(
          new Error(
            `Falha ao enviar vídeo direto ao Cloudflare R2 (HTTP ${xhr.status}).`
          )
        );
      }
    };
    xhr.onerror = () => {
      reject(
        new Error(
          "Falha de rede/CORS ao enviar vídeo direto para o Cloudflare R2. Verifique se a regra de CORS (PUT) está configurada no bucket."
        )
      );
    };
    xhr.send(file);
  });
}

function parseScheduleTimesList(
  scheduleTime?: string | null,
  scheduleTimes?: string[] | null
): string[] {
  const raw =
    Array.isArray(scheduleTimes) && scheduleTimes.length > 0
      ? scheduleTimes
      : String(scheduleTime || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  const valid = Array.from(
    new Set(raw.filter((s) => /^\d{2}:\d{2}$/.test(s)))
  ).sort();
  return valid.length > 0 ? valid : ["10:00"];
}

function defaultPublishTargets(
  t?: Partial<Topic> | null,
  tiktokEnabled = false
): PublishTargets {
  if (t?.publish_targets) {
    const pt = t.publish_targets;
    const anySelected =
      pt.ig_feed ||
      pt.ig_stories ||
      pt.ig_reels ||
      pt.fb_feed ||
      pt.fb_stories ||
      pt.fb_reels ||
      pt.tiktok_feed;
    return {
      ig_feed: anySelected ? Boolean(pt.ig_feed) : true,
      ig_stories: Boolean(pt.ig_stories),
      ig_reels: Boolean(pt.ig_reels),
      fb_feed: Boolean(pt.fb_feed),
      fb_stories: Boolean(pt.fb_stories),
      fb_reels: Boolean(pt.fb_reels),
      tiktok_feed: Boolean(pt.tiktok_feed),
    };
  }
  const stories = Boolean(t?.publish_to_stories);
  const onlyVertical = t?.aspect_ratio === "9:16" && !stories;
  return {
    ig_feed: !onlyVertical,
    ig_stories: stories || onlyVertical,
    ig_reels: false,
    fb_feed: !onlyVertical,
    fb_stories: stories,
    fb_reels: false,
    tiktok_feed: Boolean(tiktokEnabled && (stories || onlyVertical)),
  };
}

function DownloadIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

function buildDownloadBaseName(prefix: string, label?: string | null): string {
  const slug = String(label || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44);
  return slug ? `${prefix}-${slug}` : prefix;
}

function extensionFromMimeOrUrl(mime?: string | null, url?: string): string {
  const m = (mime || "").toLowerCase();
  if (m.includes("png")) return ".png";
  if (m.includes("webp")) return ".webp";
  if (m.includes("jpeg") || m.includes("jpg")) return ".jpg";
  if (url) {
    const cleanUrl = url.split("?")[0].toLowerCase();
    if (cleanUrl.endsWith(".png")) return ".png";
    if (cleanUrl.endsWith(".webp")) return ".webp";
  }
  return ".jpg";
}

interface IntegTestDisplayItem {
  key: string;
  label: string;
  status: "ok" | "error" | "unconfigured";
  detail: string;
}

const INTEG_TEST_ORDER: Array<{ key: string; label: string }> = [
  { key: "openai", label: "Conexão OpenAI" },
  { key: "claude", label: "Conexão Anthropic (Claude)" },
  { key: "gemini", label: "Conexão Google Gemini" },
  { key: "meta", label: "Token Meta (App & Validade)" },
  { key: "meta_facebook", label: "Página do Facebook (Postagem)" },
  { key: "meta_instagram", label: "Instagram Business (Postagem)" },
  { key: "tiktok", label: "Conexão TikTok" },
  { key: "cloudflare_r2", label: "Conexão Cloudflare R2" },
];

function buildIntegTestRows(
  report: Record<string, unknown>
): IntegTestDisplayItem[] {
  const seen = new Set<string>();
  const orderedKeys = [
    ...INTEG_TEST_ORDER.map((item) => item.key),
    ...Object.keys(report).filter(
      (k) => !INTEG_TEST_ORDER.some((item) => item.key === k)
    ),
  ];

  const rows: IntegTestDisplayItem[] = [];
  for (const key of orderedKeys) {
    if (seen.has(key) || !(key in report)) continue;
    seen.add(key);

    const raw = report[key];
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;

    const preset = INTEG_TEST_ORDER.find((item) => item.key === key);
    const label = preset ? preset.label : `Conexão ${key}`;

    const status: "ok" | "error" | "unconfigured" =
      entry.valid === true
        ? "ok"
        : entry.configured === false
          ? "unconfigured"
          : "error";

    let detail = "";
    if (key === "meta" && status === "ok") {
      const accountName =
        typeof entry.name === "string" && entry.name.trim()
          ? `Conta: ${entry.name.trim()}`
          : "Conexão ativa.";
      const expiryInfo =
        typeof entry.days_remaining === "number"
          ? `Expira em ${entry.days_remaining} dia(s)`
          : "Token sem expiração";
      detail = `${accountName} • ${expiryInfo}`;
    } else {
      const rawText =
        (typeof entry.message === "string" && entry.message.trim()) ||
        (typeof entry.warning === "string" && entry.warning.trim()) ||
        (typeof entry.error === "string" && entry.error.trim()) ||
        "";

      if (
        /The access token is invalid or not found in the request\./i.test(
          rawText
        )
      ) {
        detail =
          "Token do TikTok inválido ou expirado. Reconecte sua conta do TikTok.";
      } else if (rawText) {
        detail = rawText;
      } else if (key === "cloudflare_r2" && status === "ok") {
        detail =
          typeof entry.bucket === "string" && entry.bucket
            ? `Bucket "${entry.bucket}" conectado.`
            : "Armazenamento conectado.";
      } else if (status === "ok") {
        detail = "Conexão ativa.";
      } else if (status === "unconfigured") {
        detail = "Não configurada.";
      } else {
        detail = "Falha ao conectar.";
      }
    }

    rows.push({ key, label, status, detail });
  }

  return rows;
}

function formatImageModelTag(raw: string): string {
  const trimmed = raw.trim();
  if (/^gemini-/i.test(trimmed)) return `GEMINI (${trimmed})`;
  if (/^OpenAI\s+/i.test(trimmed)) {
    return `OPENAI (${trimmed.replace(/^OpenAI\s+/i, "").trim()})`;
  }
  return trimmed;
}

function resolveStudioImageProvider(preview: StudioPreviewState): string {
  if (preview.imageProviderUsed?.trim()) {
    return formatImageModelTag(preview.imageProviderUsed);
  }
  if (preview.post?.image_provider_used?.trim()) {
    return formatImageModelTag(preview.post.image_provider_used);
  }
  const fromLogs = Array.from(
    new Set(
      (preview.logs || [])
        .map((l) => l.match(/Criativo 100% IA \(([^)]+)\) concluído:/i)?.[1])
        .filter((v): v is string => Boolean(v))
        .map(formatImageModelTag)
    )
  );
  if (fromLogs.length > 0) return fromLogs.join(", ");
  return "—";
}

function getStudioPreviewCacheKey(companyId: string): string {
  return `pilotflow_studio_preview_${companyId}`;
}

function clearStudioPreviewCache(companyId?: string | null): void {
  if (typeof window === "undefined" || !companyId) return;
  try {
    window.localStorage.removeItem(getStudioPreviewCacheKey(companyId));
  } catch {
    // ignore storage errors
  }
}

function readStudioPreviewCache(
  companyId: string,
  posts: PostHistoryItem[]
): StudioPreviewState | null {
  if (typeof window === "undefined" || !companyId) return null;
  try {
    const raw = window.localStorage.getItem(getStudioPreviewCacheKey(companyId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StudioPreviewState | null;
    if (
      !parsed ||
      parsed.companyId !== companyId ||
      !parsed.post ||
      !Array.isArray(parsed.imageUrls)
    ) {
      clearStudioPreviewCache(companyId);
      return null;
    }
    if (parsed.draftPostId) {
      const matched = posts.find((p) => p.id === parsed.draftPostId);
      if (!matched || matched.status !== "PENDING_APPROVAL") {
        clearStudioPreviewCache(companyId);
        return null;
      }
    }
    return parsed;
  } catch {
    clearStudioPreviewCache(companyId);
    return null;
  }
}

function writeStudioPreviewCache(preview: StudioPreviewState): void {
  if (typeof window === "undefined" || !preview.companyId) return;
  try {
    window.localStorage.setItem(
      getStudioPreviewCacheKey(preview.companyId),
      JSON.stringify(preview)
    );
  } catch {
    // ignore storage quota errors
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

async function downloadSingleImage(url: string, baseName: string): Promise<void> {
  if (!url || typeof document === "undefined") return;

  if (url.startsWith("data:")) {
    const mimeMatch = url.match(/^data:([^;]+);/);
    const ext = extensionFromMimeOrUrl(mimeMatch?.[1], url);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${baseName}${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  try {
    const proxyUrl = `/api/media/proxy?url=${encodeURIComponent(
      url
    )}&download=1&filename=${encodeURIComponent(baseName)}`;
    const res = await fetch(proxyUrl);
    if (res.ok) {
      const disposition = res.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename =
        match?.[1] ||
        `${baseName}${extensionFromMimeOrUrl(
          res.headers.get("content-type"),
          url
        )}`;
      const blob = await res.blob();
      triggerBlobDownload(blob, filename);
      return;
    }
  } catch {
    // Fallback para fetch direto abaixo
  }

  try {
    const directRes = await fetch(url);
    if (directRes.ok) {
      const blob = await directRes.blob();
      const ext = extensionFromMimeOrUrl(
        blob.type || directRes.headers.get("content-type"),
        url
      );
      triggerBlobDownload(blob, `${baseName}${ext}`);
      return;
    }
  } catch {
    // Fallback final abre em nova aba
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

async function downloadImageList(urls: string[], baseName: string): Promise<void> {
  const validUrls = urls.filter((u) => Boolean(u?.trim()));
  if (validUrls.length === 0) return;

  if (validUrls.length === 1) {
    await downloadSingleImage(validUrls[0], baseName);
    return;
  }

  for (let i = 0; i < validUrls.length; i++) {
    await downloadSingleImage(validUrls[i], `${baseName}-slide-${i + 1}`);
    if (i < validUrls.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

function mergePromptWithLegacyBenefits(
  prompt: string,
  benefits?: string[] | null
): string {
  const base = (prompt || "").trim();
  const normalizedBase = base
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const missing = (benefits || [])
    .map((b) => b.trim())
    .filter((b) => {
      if (!b) return false;
      const normB = b
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return !normalizedBase.includes(normB);
    });
  if (missing.length === 0) return base;
  const bullets = missing.map((b) => `- ${b}`).join("\n");
  return base
    ? `${base}\n\nPrincipais diferenciais:\n${bullets}`
    : `Principais diferenciais:\n${bullets}`;
}

const GUIDED_PROMPT_TEMPLATE = `Título no topo da arte (opcional — apague esta linha no Piloto Automático para a IA variar): "[Frase curta de até 7 palavras]"

1. O QUE VOCÊ VENDE E PARA QUEM
- Produto/Serviço: [Ex: Criação de sites / Clínica odontológica / Consultoria]
- Público-alvo: [Quem compra de você]
- Objetivo do post: [Ex: gerar mensagens no WhatsApp / agendar avaliação / vender oferta]

2. DOR, BENEFÍCIO E DIFERENCIAIS
- Dor que resolve: [Principal problema do cliente]
- Resultado principal: [Grande benefício que ele ganha]
- Principais diferenciais (3 a 5 tópicos curtos):
  - [Diferencial 1]
  - [Diferencial 2]
  - [Diferencial 3]

3. ESTILO VISUAL DESEJADO (OPCIONAL)
- Cena/Elemento principal: [Ex: pessoa feliz usando o produto / ambiente real bem iluminado]
- Clima e estilo: [Ex: foto realista luminosa / visual moderno escuro e sofisticado]
- Tom da legenda: [Ex: direto e persuasivo / acolhedor e consultivo]

4. REGRAS E O QUE EVITAR
- Quando não houver fotos anexadas, adicionar a frase "Imagem gerada por IA" bem pequena no centro inferior do criativo.
- [Ex: nunca citar preços errados, nunca falar em mensalidade, não usar termos como X]`;

const EXTERNAL_AI_META_PROMPT = `Você vai criar um BRIEFING DINÂMICO DE CAMPANHA para eu colar no meu sistema de automação de posts (PilotFlow), que vai gerar vários criativos e legendas DIFERENTES ao longo da semana com base nesse mesmo texto.

Analise a foto que enviei (se houver) e a descrição simples do meu negócio abaixo, e transforme isso em um briefing limpo, enxuto e em português perfeito.

REGRAS OBRIGATÓRIAS:
1. NÃO crie um roteiro estático de uma única imagem nem trave um título fixo entre aspas — o sistema precisa variar títulos, layouts e ângulos em cada post.
2. NÃO inclua proporção/formato (1:1, 4:5, 9:16), não escreva legenda pronta e não inclua saudações ("Claro, aqui está..."). Entregue APENAS o texto final pronto para copiar e colar.
3. Deixe 100% claro logo nas 2 primeiras linhas O QUE é vendido e PARA QUEM (público-alvo), evitando qualquer ambiguidade.
4. Liste de 4 a 6 diferenciais/ângulos distintos em tópicos curtos para a IA alternar o foco a cada publicação.
5. Descreva o estilo visual geral inspirado na foto (ex.: atmosfera, tipo de cena/produto, iluminação), sem travar posições rígidas de texto nem códigos de cor.
6. Inclua um bloco curto de "Regras e o que evitar" com base no que eu informar.

EXEMPLO DO FORMATO IDEAL DE SAÍDA (substitua 100% pelo meu negócio):
---
OBJETIVO: Venda de [produto/serviço] para [público-alvo específico], com foco em [objetivo: gerar mensagens no WhatsApp / agendamentos / vendas]. Fale sempre direto com [quem decide a compra].

DORES E ÂNGULOS PARA VARIAR A CADA POST:
- [Ângulo/Diferencial 1 curto e claro]
- [Ângulo/Diferencial 2 curto e claro]
- [Ângulo/Diferencial 3 curto e claro]
- [Ângulo/Diferencial 4 curto e claro]

UNIVERSO VISUAL E TOM:
- Mostrar [elementos reais do produto/ambiente observados na foto], em composições variadas, luminosas e limpas (sempre full-bleed e sem poluição visual).
- Tom de voz: [ex.: direto, confiável e persuasivo].

REGRAS E O QUE EVITAR:
- Quando não houver fotos anexadas, adicionar a frase "Imagem gerada por IA" bem pequena no centro inferior do criativo.
- [Restrições importantes do negócio, termos proibidos e cuidados].
---

AGORA, AQUI ESTÃO AS INFORMAÇÕES DO MEU NEGÓCIO (e a foto em anexo):
- O que eu vendo: [escreva aqui em 1 ou 2 frases simples]
- Quem é meu cliente: [escreva aqui]
- Diferenciais / preço / detalhes importantes: [escreva aqui]
- O que NÃO quero que a IA fale: [opcional]`;

function PromptGuidePanel({
  hasExistingText,
  onReplace,
  onAppend,
  onClose,
}: {
  hasExistingText: boolean;
  onReplace: (template: string) => void;
  onAppend: (template: string) => void;
  onClose: () => void;
}) {
  const [guideTab, setGuideTab] = useState<"template" | "external_ai">(
    "template"
  );
  const [copied, setCopied] = useState(false);
  const [copiedMeta, setCopiedMeta] = useState(false);

  async function handleCopy(text: string, isMeta: boolean) {
    try {
      await navigator.clipboard?.writeText(text);
      if (isMeta) {
        setCopiedMeta(true);
        setTimeout(() => setCopiedMeta(false), 1800);
      } else {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      setCopied(false);
      setCopiedMeta(false);
    }
  }

  return (
    <div className="mb-2 mt-2 space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-slate-700">
      <div className="flex items-center justify-between gap-2">
        <p className="font-extrabold text-indigo-950">
          Como montar um bom prompt no PilotFlow
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-500 transition hover:bg-white hover:text-slate-800"
        >
          Fechar
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setGuideTab("template")}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${guideTab === "template"
            ? "bg-indigo-600 text-white shadow-2xs"
            : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100/60"
            }`}
        >
          1. Preencher aqui
        </button>
        <button
          type="button"
          onClick={() => setGuideTab("external_ai")}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${guideTab === "external_ai"
            ? "bg-indigo-600 text-white shadow-2xs"
            : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100/60"
            }`}
        >
          2. Criar no ChatGPT / Gemini (com foto)
        </button>
      </div>

      {guideTab === "template" ? (
        <>
          <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600">
            <li>
              <strong>Modo 3 — 100% IA (Prompt Livre):</strong> a IA obedece
              integralmente ao prompt — se quiser texto, preço, site ou botão
              dentro da imagem, especifique aqui. Os campos <em>Preço</em> e{" "}
              <em>CTA da marca</em> continuam alimentando a legenda e o Modo 1 —
              Padrão (Cards originais).
            </li>
            <li>
              <strong>Título fixo (opcional):</strong> a linha{" "}
              <code className="rounded bg-white px-1 py-0.5 text-[10px]">
                Título no topo da arte: &quot;...&quot;
              </code>{" "}
              trava exatamente essa frase (ótima no Estúdio Manual; no Piloto
              Automático, apague a linha para a IA variar).
            </li>
            <li>
              <strong>Substitua os colchetes</strong>{" "}
              <code className="rounded bg-white px-1 py-0.5 text-[10px]">
                [...]
              </code>{" "}
              pelos seus dados reais e apague o que não for usar — prompts
              enxutos geram imagens mais nítidas e sem erros de escrita.
            </li>
          </ul>

          <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-lg border border-indigo-100 bg-white p-2.5 font-sans text-[11px] leading-relaxed text-slate-700">
            {GUIDED_PROMPT_TEMPLATE}
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            {!hasExistingText ? (
              <button
                type="button"
                onClick={() => onReplace(GUIDED_PROMPT_TEMPLATE)}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition hover:bg-indigo-700"
              >
                Usar este modelo no Prompt
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onReplace(GUIDED_PROMPT_TEMPLATE)}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition hover:bg-indigo-700"
                >
                  Substituir Prompt atual
                </button>
                <button
                  type="button"
                  onClick={() => onAppend(GUIDED_PROMPT_TEMPLATE)}
                  className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100/60"
                >
                  Adicionar ao final
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleCopy(GUIDED_PROMPT_TEMPLATE, false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100"
            >
              {copied ? "Copiado!" : "Copiar modelo"}
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600">
            <li>
              Clique em <strong>Copiar comando para ChatGPT / Gemini</strong>{" "}
              abaixo.
            </li>
            <li>
              Abra seu ChatGPT ou Gemini, <strong>anexe uma foto</strong> do seu
              produto/espaço (opcional), cole o comando e preencha só as 4
              linhas simples no final.
            </li>
            <li>
              Copie a resposta gerada (briefing dinâmico que permite à IA variar
              criativos e legendas a cada post) e cole aqui no campo Prompt.
            </li>
          </ol>

          <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-lg border border-indigo-100 bg-white p-2.5 font-sans text-[11px] leading-relaxed text-slate-700">
            {EXTERNAL_AI_META_PROMPT}
          </pre>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy(EXTERNAL_AI_META_PROMPT, true)}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition hover:bg-indigo-700"
            >
              {copiedMeta
                ? "Comando copiado!"
                : "Copiar comando para ChatGPT / Gemini"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function deriveRatioFromTargets(targets: PublishTargets): AspectRatio {
  const hasFeed = targets.ig_feed || targets.fb_feed;
  const hasVertical =
    targets.ig_stories ||
    targets.ig_reels ||
    targets.fb_stories ||
    targets.fb_reels ||
    targets.tiktok_feed;
  return !hasFeed && hasVertical ? "9:16" : "1:1";
}

function formatTargetsSummary(targets?: PublishTargets): string {
  if (!targets) return "IG Feed • FB Feed";
  const items: string[] = [];
  if (targets.ig_feed) items.push("IG Feed");
  if (targets.ig_stories) items.push("IG Story");
  if (targets.ig_reels) items.push("IG Reels");
  if (targets.fb_feed) items.push("FB Feed");
  if (targets.fb_stories) items.push("FB Story");
  if (targets.fb_reels) items.push("FB Reels");
  if (targets.tiktok_feed) items.push("TikTok");
  return items.length > 0 ? items.join(" • ") : "IG Feed";
}

function PublishTargetsSelector({
  value,
  onChange,
  availableNetworks,
  onOpenIntegrations,
  label = "Redes Sociais & Locais de Publicação (Dimensões Automáticas)",
}: {
  value: PublishTargets;
  onChange: (next: PublishTargets) => void;
  availableNetworks: {
    instagram: boolean;
    facebook: boolean;
    tiktok: boolean;
  };
  onOpenIntegrations?: () => void;
  label?: string;
}) {
  const sanitizeForAvailable = (candidate: PublishTargets): PublishTargets => ({
    ig_feed: availableNetworks.instagram ? Boolean(candidate.ig_feed) : false,
    ig_stories: availableNetworks.instagram
      ? Boolean(candidate.ig_stories)
      : false,
    ig_reels: availableNetworks.instagram ? Boolean(candidate.ig_reels) : false,
    fb_feed: availableNetworks.facebook ? Boolean(candidate.fb_feed) : false,
    fb_stories: availableNetworks.facebook
      ? Boolean(candidate.fb_stories)
      : false,
    fb_reels: availableNetworks.facebook ? Boolean(candidate.fb_reels) : false,
    tiktok_feed: availableNetworks.tiktok
      ? Boolean(candidate.tiktok_feed)
      : false,
  });

  const togglePlacement = (key: keyof PublishTargets) => {
    onChange(sanitizeForAvailable({ ...value, [key]: !value[key] }));
  };

  const igActive =
    availableNetworks.instagram &&
    (value.ig_feed || value.ig_stories || value.ig_reels);
  const fbActive =
    availableNetworks.facebook &&
    (value.fb_feed || value.fb_stories || value.fb_reels);
  const ttActive = availableNetworks.tiktok && value.tiktok_feed;

  const hasFeed =
    (availableNetworks.instagram && value.ig_feed) ||
    (availableNetworks.facebook && value.fb_feed);
  const hasVertical =
    (availableNetworks.instagram && (value.ig_stories || value.ig_reels)) ||
    (availableNetworks.facebook && (value.fb_stories || value.fb_reels)) ||
    (availableNetworks.tiktok && value.tiktok_feed);

  const visibleCount =
    (availableNetworks.instagram ? 1 : 0) +
    (availableNetworks.facebook ? 1 : 0) +
    (availableNetworks.tiktok ? 1 : 0);

  return (
    <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 sm:p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-950">
          {label}
        </span>
        {visibleCount > 0 && (
          <span className="max-w-full break-words rounded-full bg-white px-2.5 py-0.5 text-[10px] font-extrabold leading-snug text-indigo-700 ring-1 ring-indigo-200">
            {hasFeed && hasVertical
              ? "1080×1080 (Feed) + 1080×1920 (Stories/Reels/TikTok)"
              : hasVertical
                ? "1080×1920 (9:16 Vertical Nativo)"
                : "1080×1080 (1:1 Feed Padrão)"}
          </span>
        )}
      </div>

      {visibleCount === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
          <p className="font-bold">
            Nenhuma rede social com token ativo encontrada em Integrações.
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800">
            Assim que você conectar o token do Instagram, Facebook ou TikTok na
            aba Integrações, a rede aparecerá automaticamente aqui para você
            ativar ou desativar por post.
          </p>
          {onOpenIntegrations && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="mt-2 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800"
            >
              Ir para Integrações →
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
          {/* INSTAGRAM (só exibe se tiver token Meta + IG_USER_ID) */}
          {availableNetworks.instagram && (
            <div
              className={`overflow-hidden rounded-xl border p-3 transition ${igActive
                ? "border-indigo-300 bg-white shadow-xs"
                : "border-slate-200 bg-white/70 opacity-80"
                }`}
            >
              <label className="flex cursor-pointer items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <input
                    type="checkbox"
                    checked={igActive}
                    onChange={() => {
                      if (igActive) {
                        onChange(
                          sanitizeForAvailable({
                            ...value,
                            ig_feed: false,
                            ig_stories: false,
                            ig_reels: false,
                          })
                        );
                      } else {
                        onChange(
                          sanitizeForAvailable({
                            ...value,
                            ig_feed: true,
                          })
                        );
                      }
                    }}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                  />
                  Instagram
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${igActive
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-600"
                    }`}
                >
                  {igActive ? "Ativado" : "Desativado"}
                </span>
              </label>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.ig_feed
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={value.ig_feed}
                      onChange={() => togglePlacement("ig_feed")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Post / Feed</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-slate-500">
                    (1080×1080)
                  </span>
                </label>

                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.ig_stories
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={value.ig_stories}
                      onChange={() => togglePlacement("ig_stories")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Story</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-indigo-600">
                    (1080×1920)
                  </span>
                </label>

                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.ig_reels
                    ? "border-purple-300 bg-purple-50/80 text-purple-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                  title="Gera vídeo MP4 vertical (1080×1920) via Cloud Run FFmpeg + IA e publica no Instagram Reels"
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(value.ig_reels)}
                      onChange={() => togglePlacement("ig_reels")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-purple-600"
                    />
                    <span>Reel (Vídeo)</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-purple-600">
                    (MP4 9:16)
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* FACEBOOK (só exibe se tiver token Meta + FB_PAGE_ID) */}
          {availableNetworks.facebook && (
            <div
              className={`overflow-hidden rounded-xl border p-3 transition ${fbActive
                ? "border-indigo-300 bg-white shadow-xs"
                : "border-slate-200 bg-white/70 opacity-80"
                }`}
            >
              <label className="flex cursor-pointer items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <input
                    type="checkbox"
                    checked={fbActive}
                    onChange={() => {
                      if (fbActive) {
                        onChange(
                          sanitizeForAvailable({
                            ...value,
                            fb_feed: false,
                            fb_stories: false,
                            fb_reels: false,
                          })
                        );
                      } else {
                        onChange(
                          sanitizeForAvailable({
                            ...value,
                            fb_feed: true,
                          })
                        );
                      }
                    }}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                  />
                  Facebook
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${fbActive
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-600"
                    }`}
                >
                  {fbActive ? "Ativado" : "Desativado"}
                </span>
              </label>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.fb_feed
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={value.fb_feed}
                      onChange={() => togglePlacement("fb_feed")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Post / Feed</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-slate-500">
                    (1080×1080)
                  </span>
                </label>

                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.fb_stories
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={value.fb_stories}
                      onChange={() => togglePlacement("fb_stories")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Story</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-indigo-600">
                    (1080×1920)
                  </span>
                </label>

                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.fb_reels
                    ? "border-purple-300 bg-purple-50/80 text-purple-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                  title="Gera vídeo MP4 vertical (1080×1920) via Cloud Run FFmpeg + IA e publica no Facebook Reels"
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(value.fb_reels)}
                      onChange={() => togglePlacement("fb_reels")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-purple-600"
                    />
                    <span>Reel (Vídeo)</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-purple-600">
                    (MP4 9:16)
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* TIKTOK (só exibe se tiver token TikTok ativo em Integrações) */}
          {availableNetworks.tiktok && (
            <div
              className={`overflow-hidden rounded-xl border p-3 transition ${ttActive
                ? "border-indigo-300 bg-white shadow-xs"
                : "border-slate-200 bg-white/70 opacity-80"
                }`}
            >
              <label className="flex cursor-pointer items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                  <input
                    type="checkbox"
                    checked={ttActive}
                    onChange={() => togglePlacement("tiktok_feed")}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600"
                  />
                  TikTok
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${ttActive
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-600"
                    }`}
                >
                  {ttActive ? "Ativado" : "Desativado"}
                </span>
              </label>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <label
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:w-auto sm:justify-start sm:gap-1.5 ${value.tiktok_feed
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : "border-slate-200 bg-slate-50/60 text-slate-600"
                    }`}
                >
                  <span className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={value.tiktok_feed}
                      onChange={() => togglePlacement("tiktok_feed")}
                      className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Post / Photo Mode</span>
                  </span>
                  <span className="font-mono text-[10px] font-bold text-indigo-600">
                    (1080×1920)
                  </span>
                </label>
                <span className="text-[10px] text-slate-500">
                  Imagem única ou carrossel vertical (9:16).
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {visibleCount > 0 && (
        <p className="text-[11px] leading-relaxed text-indigo-950/80">
          {hasFeed && hasVertical ? (
            <>
              <strong>1 único post, 2 dimensões exatas sem custo extra:</strong>{" "}
              a IA gera a arte base em <strong>1080×1080 (1:1)</strong> para o
              Feed e monta automaticamente a versão{" "}
              <strong>1080×1920 (9:16)</strong> para Stories/TikTok estendendo a
              cor real do fundo da própria arte (sem faixas desfocadas e sem
              cortar textos).
            </>
          ) : hasVertical ? (
            <>
              <strong>Modo Vertical Nativo:</strong> como apenas Stories/TikTok
              estão ativados, a arte será gerada diretamente em{" "}
              <strong>1080×1920 (9:16)</strong> em tela cheia.
            </>
          ) : (
            <>
              <strong>Modo Feed Padrão:</strong> a arte será gerada em{" "}
              <strong>1080×1080 (1:1)</strong> para os Feeds ativados.
            </>
          )}
        </p>
      )}
    </div>
  );
}

function ServiceOverrideModelGuide({
  serviceKey,
  value,
  onChange,
  defaultPreference,
  keyAvailability,
  allowDefault = true,
  allowMultiAi = true,
  lockedProvider = null,
  label,
  subtitle,
}: {
  serviceKey: "post_copy" | "creative_image";
  value: string;
  onChange: (val: string) => void;
  defaultPreference: AIServicePreference;
  keyAvailability?: {
    gemini: boolean;
    openai: boolean;
    claude?: boolean;
  };
  allowDefault?: boolean;
  allowMultiAi?: boolean;
  lockedProvider?: AIProvider | null;
  label?: string;
  subtitle?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  const catalog = getCatalogForService(serviceKey);
  const definition = getServiceDefinition(serviceKey);
  const resolvedLabel =
    label ||
    (serviceKey === "post_copy"
      ? definition.title
      : "Modelo da IA de Imagem");
  const resolvedSubtitle =
    subtitle !== undefined
      ? subtitle
      : serviceKey === "post_copy"
        ? "Título da arte, subtítulo, benefícios, slides de carrossel, legenda e hashtags."
        : "";

  const defaultOption =
    findCatalogModelOption(serviceKey, defaultPreference) ||
    catalog.find((item) => item.isSystemDefault) ||
    catalog[0];
  const defaultEncoded = encodeAIServiceOptionValue({
    provider: defaultOption.provider,
    model: defaultOption.id,
  });
  const normalizedValue =
    allowDefault && (!value || value === defaultEncoded) ? "" : value;

  const alternativeOptions = catalog.filter(
    (opt) =>
      !(
        allowDefault &&
        opt.provider === defaultOption.provider &&
        opt.id === defaultOption.id
      )
  );

  const selectedAlternative = normalizedValue
    ? alternativeOptions.find(
        (opt) =>
          encodeAIServiceOptionValue({
            provider: opt.provider,
            model: opt.id,
          }) === normalizedValue
      ) || null
    : null;

  const activeOption = selectedAlternative || defaultOption;
  const isUsingIntegrationsDefault = !selectedAlternative;
  const defaultShortLabel = defaultOption.label
    .replace(/\s*•\s*~\d+x\s+mais\s+barata/gi, "")
    .replace(/\s*—\s*Padrão.*$/i, "")
    .trim();

  const groups: Array<"Google Gemini" | "OpenAI (GPT)" | "Anthropic Claude"> =
    serviceKey === "creative_image"
      ? ["Google Gemini", "OpenAI (GPT)"]
      : ["Google Gemini", "OpenAI (GPT)", "Anthropic Claude"];

  const hasProviderKey = (provider: string) => {
    if (!keyAvailability) return true;
    if (provider === "GEMINI") return keyAvailability.gemini;
    if (provider === "OPENAI" || provider === "OPENAI_MINI") {
      return keyAvailability.openai;
    }
    if (provider === "CLAUDE") return Boolean(keyAvailability.claude);
    return true;
  };

  const isProviderBlockedByPlan = (provider: string) => {
    if (allowMultiAi || !lockedProvider) return false;
    return toLegacyTextProvider(provider as AIServicePreference["provider"]) !== lockedProvider;
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-2.5 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-3.5">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="min-w-0 break-words text-xs font-extrabold leading-snug text-slate-900">
            {resolvedLabel}
          </label>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
              isUsingIntegrationsDefault
                ? "bg-emerald-100 text-emerald-800"
                : "bg-indigo-100 text-indigo-800"
            }`}
          >
            {isUsingIntegrationsDefault ? "Padrão" : "Personalizado"}
          </span>
        </div>
        {resolvedSubtitle && (
          <p className="break-words text-[11px] leading-snug text-slate-500">
            {resolvedSubtitle}
          </p>
        )}
      </div>

      <select
        value={normalizedValue}
        onChange={(e) => onChange(e.target.value)}
        aria-label={resolvedLabel}
        className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800 sm:px-3"
      >
        {allowDefault && (
          <option value="">{defaultShortLabel}</option>
        )}
        {groups.map((groupLabel) => {
          const opts = alternativeOptions.filter(
            (o) => o.groupLabel === groupLabel
          );
          if (opts.length === 0) return null;
          return (
            <optgroup key={groupLabel} label={groupLabel}>
              {opts.map((opt) => {
                const blockedByPlan = isProviderBlockedByPlan(opt.provider);
                return (
                  <option
                    key={`${opt.provider}::${opt.id}`}
                    disabled={blockedByPlan}
                    value={encodeAIServiceOptionValue({
                      provider: opt.provider,
                      model: opt.id,
                    })}
                  >
                    {opt.label}
                    {blockedByPlan
                      ? " (Multi-IA bloqueado no plano)"
                      : !hasProviderKey(opt.provider)
                        ? " (chave ausente)"
                        : ""}
                  </option>
                );
              })}
            </optgroup>
          );
        })}
      </select>

      <div className="min-w-0 max-w-full space-y-2 break-words rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700">
        <div>
          {isUsingIntegrationsDefault ? (
            <p className="font-bold text-slate-900">
              • Padrão das Integrações — {defaultOption.groupLabel} —{" "}
              {defaultShortLabel} ({defaultOption.costSummary}):{" "}
              <span className="font-normal text-slate-600">
                {defaultOption.usageSummary}
              </span>
            </p>
          ) : (
            <p className="font-bold text-slate-900">
              • {selectedAlternative.groupLabel} — {selectedAlternative.label} (
              {selectedAlternative.costSummary}):{" "}
              <span className="font-normal text-slate-600">
                {selectedAlternative.usageSummary}
              </span>
            </p>
          )}
          {!hasProviderKey(activeOption.provider) && (
            <p className="mt-1 text-[10px] font-bold text-rose-700">
              Atenção: chave de API de {activeOption.groupLabel} não
              configurada na aba Integrações.
            </p>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-left text-[11px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline"
          >
            {expanded
              ? "Ocultar todos os modelos e preços ▲"
              : `Ver todos os modelos e preços (${alternativeOptions.length}) ▼`}
          </button>

          {expanded && (
            <div className="mt-2 space-y-2.5 border-t border-slate-200 pt-2">
              {groups.map((groupLabel) => {
                const opts = alternativeOptions.filter(
                  (o) => o.groupLabel === groupLabel
                );
                if (opts.length === 0) return null;
                return (
                  <div key={groupLabel} className="space-y-1">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      {groupLabel}
                    </p>
                    {opts.map((opt) => {
                      const isCurrent =
                        selectedAlternative?.provider === opt.provider &&
                        selectedAlternative?.id === opt.id;
                      return (
                        <p
                          key={`${opt.provider}-${opt.id}`}
                          className={`rounded px-1.5 py-0.5 ${
                            isCurrent ? "bg-indigo-50 text-slate-900" : ""
                          }`}
                        >
                          <strong>
                            • {opt.label} ({opt.costSummary}):
                          </strong>{" "}
                          {opt.usageSummary}
                        </p>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SaasAppPage() {
  const [bootLoading, setBootLoading] = useState(true);
  const [databaseMode, setDatabaseMode] = useState<"supabase" | "memory">(
    "memory"
  );
  const [user, setUser] = useState<SessionUser | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [adminSnapshot, setAdminSnapshot] = useState<AdminSnapshot | null>(
    null
  );
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<Plan | null>(null);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [creatingNewPlan, setCreatingNewPlan] = useState(false);
  const [adminReelsTargetCompanyId, setAdminReelsTargetCompanyId] =
    useState<string>("ALL");
  const [adminReelsPref, setAdminReelsPref] = useState<AIServicePreference>(
    () => getServiceDefinition("reels_video").defaultPreference
  );
  const [savingAdminReels, setSavingAdminReels] = useState(false);
  const [showAdminReelsGuide, setShowAdminReelsGuide] = useState(false);
  const [deleteConfirmRequest, setDeleteConfirmRequest] =
    useState<DoubleConfirmRequest | null>(null);
  const [duplicateConfirmTarget, setDuplicateConfirmTarget] = useState<{
    topic: Topic;
    newTitle: string;
    copyPhotos: boolean;
    photosCount: number;
  } | null>(null);
  const [duplicatingTopic, setDuplicatingTopic] = useState(false);

  // Auth screen states (Entrar / Criar Conta / Recuperar Senha)
  const [authScreen, setAuthScreen] = useState<"login" | "register" | "recovery">(
    "login"
  );
  const [loginMode, setLoginMode] = useState<"credentials" | "cron">(
    "credentials"
  );
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(
    null
  );
  const [resendingConfirm, setResendingConfirm] = useState(false);

  // Register states
  const [regCompanyName, setRegCompanyName] = useState("");
  const [regName, setRegName] = useState("");
  const [regWhatsapp, setRegWhatsapp] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");

  // Recovery states
  const [recoveryMethod, setRecoveryMethod] = useState<"email" | "reset">(
    "email"
  );
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryAccessToken, setRecoveryAccessToken] = useState("");
  const [recoveryCronSecret, setRecoveryCronSecret] = useState("");
  const [recoveryNewPassword, setRecoveryNewPassword] = useState("");

  // Navigation
  const [viewScope, setViewScope] = useState<"client" | "admin">("client");
  const [clientTab, setClientTab] = useState<ClientTab>("dashboard");
  const [unreadCommentsCount, setUnreadCommentsCount] = useState(0);
  const [storageSummary, setStorageSummary] =
    useState<CompanyStorageSummary | null>(null);
  const [configMenuOpen, setConfigMenuOpen] = useState(false);
  const configMenuRef = useRef<HTMLDivElement | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    title: string;
    initialIndex?: number;
  } | null>(null);
  const [videoPreviewModal, setVideoPreviewModal] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<
    AssistantChatMessage[]
  >([]);
  const assistantCompanyRef = useRef("");
  const [holdingOnboardingGate, setHoldingOnboardingGate] = useState(false);
  const [keyValidatedInOnboarding, setKeyValidatedInOnboarding] =
    useState(false);
  const [previewOnboardingGate, setPreviewOnboardingGate] = useState(false);

  useEffect(() => {
    if (!configMenuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        configMenuRef.current &&
        !configMenuRef.current.contains(e.target as Node)
      ) {
        setConfigMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setConfigMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [configMenuOpen]);

  const markCommentsSeen = useCallback(
    (companyId: string, latestIso?: string | null) => {
      if (typeof window === "undefined" || !companyId) return;
      const latestMs = latestIso ? new Date(latestIso).getTime() : 0;
      const nextSeenMs = Math.max(
        Date.now(),
        Number.isFinite(latestMs) ? latestMs : 0
      );
      try {
        window.localStorage.setItem(
          `pilotflow_comments_last_seen_${companyId}`,
          String(nextSeenMs)
        );
      } catch {
        // Ignora erro de localStorage bloqueado
      }
      setUnreadCommentsCount(0);
    },
    []
  );

  useEffect(() => {
    const activeCompanyId = workspace?.company?.id;
    const canUseComments = Boolean(workspace?.plan?.allow_comment_dm);
    if (!activeCompanyId || !canUseComments || viewScope !== "client") {
      setUnreadCommentsCount(0);
      return;
    }

    let cancelled = false;
    const storageKey = `pilotflow_comments_last_seen_${activeCompanyId}`;

    const fetchSummary = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      try {
        const res = await fetch(
          `/api/comment-automations?companyId=${encodeURIComponent(
            activeCompanyId
          )}&summary=1`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          logs?: Array<{ id: string; created_at: string }>;
        };
        const logsList = Array.isArray(data.logs) ? data.logs : [];
        if (cancelled) return;

        if (clientTab === "comments") {
          markCommentsSeen(activeCompanyId, logsList[0]?.created_at ?? null);
          return;
        }

        let lastSeenMs = 0;
        try {
          const savedRaw = window.localStorage.getItem(storageKey);
          const parsed = savedRaw ? Number(savedRaw) : NaN;
          if (Number.isFinite(parsed) && parsed > 0) {
            lastSeenMs = parsed;
          } else {
            lastSeenMs = Date.now() - 24 * 60 * 60 * 1000;
            window.localStorage.setItem(storageKey, String(lastSeenMs));
          }
        } catch {
          lastSeenMs = Date.now() - 24 * 60 * 60 * 1000;
        }

        const unseen = logsList.filter((l) => {
          const ts = new Date(l.created_at).getTime();
          return Number.isFinite(ts) && ts > lastSeenMs;
        }).length;
        setUnreadCommentsCount(unseen);
      } catch {
        // Silencia falha transitória de rede no polling discreto
      }
    };

    void fetchSummary();
    const intervalId = window.setInterval(() => {
      void fetchSummary();
    }, 30_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchSummary();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    workspace?.company?.id,
    workspace?.plan?.allow_comment_dm,
    viewScope,
    clientTab,
    markCommentsSeen,
  ]);

  useEffect(() => {
    const activeCompanyId = workspace?.company?.id;
    if (!activeCompanyId || viewScope !== "client") {
      setStorageSummary(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/storage?companyId=${encodeURIComponent(activeCompanyId)}&summary=1`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { summary?: CompanyStorageSummary };
        if (!cancelled && data.summary) {
          setStorageSummary(data.summary);
        }
      } catch {
        // Silencia erro transitório de consulta de cota
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    workspace?.company?.id,
    workspace?.company?.extra_storage_mb,
    workspace?.plan?.max_storage_mb,
    viewScope,
  ]);

  useEffect(() => {
    if (!workspace) {
      assistantCompanyRef.current = "";
      return;
    }
    const hasKey = Boolean(
      workspace.integrations.has_gemini_key ||
        workspace.integrations.has_openai_key ||
        workspace.integrations.has_anthropic_key
    );
    const hasR2 = Boolean(
      workspace.integrations.has_r2_access_key &&
        workspace.integrations.has_r2_secret_key &&
        workspace.integrations.r2_account_id?.trim() &&
        workspace.integrations.r2_bucket_name?.trim() &&
        workspace.integrations.r2_public_url?.trim()
    );
    const hasMetaConfigured = Boolean(
      workspace.integrations.has_meta_token &&
        (workspace.integrations.ig_user_id?.trim() ||
          workspace.integrations.fb_page_id?.trim())
    );
    const onboardingDone = hasKey && hasR2;
    const isCoreConfigured = onboardingDone && hasMetaConfigured;
    if (assistantCompanyRef.current !== workspace.company.id) {
      assistantCompanyRef.current = workspace.company.id;
      const scope = onboardingDone ? "system" : "onboarding";
      const restored = loadStoredAssistantMessages(workspace.company.id, scope);
      setAssistantMessages(
        restored && restored.length > 0
          ? restored
          : createInitialAssistantMessages(
              workspace.company.name,
              onboardingDone,
              isCoreConfigured
            )
      );
      setHoldingOnboardingGate(!onboardingDone);
      setKeyValidatedInOnboarding(false);
      setAssistantOpen(
        onboardingDone ? loadStoredAssistantOpen(workspace.company.id) : false
      );
      return;
    }
    if (!onboardingDone) {
      setHoldingOnboardingGate(true);
      setKeyValidatedInOnboarding(false);
    }
  }, [
    workspace?.company.id,
    workspace?.company.name,
    workspace?.integrations.has_gemini_key,
    workspace?.integrations.has_openai_key,
    workspace?.integrations.has_anthropic_key,
    workspace?.integrations.has_r2_access_key,
    workspace?.integrations.has_r2_secret_key,
    workspace?.integrations.r2_account_id,
    workspace?.integrations.r2_bucket_name,
    workspace?.integrations.r2_public_url,
  ]);

  useEffect(() => {
    if (!workspace || assistantCompanyRef.current !== workspace.company.id) {
      return;
    }
    if (assistantMessages.length === 0) return;
    const hasKey = Boolean(
      workspace.integrations.has_gemini_key ||
        workspace.integrations.has_openai_key ||
        workspace.integrations.has_anthropic_key
    );
    const hasR2 = Boolean(
      workspace.integrations.has_r2_access_key &&
        workspace.integrations.has_r2_secret_key &&
        workspace.integrations.r2_account_id?.trim() &&
        workspace.integrations.r2_bucket_name?.trim() &&
        workspace.integrations.r2_public_url?.trim()
    );
    const inOnboarding =
      (user?.role !== "SUPER_ADMIN" && (!hasKey || !hasR2 || holdingOnboardingGate)) ||
      (user?.role === "SUPER_ADMIN" && previewOnboardingGate);
    const scope = inOnboarding ? "onboarding" : "system";
    saveStoredAssistantMessages(workspace.company.id, scope, assistantMessages);
  }, [
    assistantMessages,
    workspace?.company.id,
    workspace?.integrations.has_gemini_key,
    workspace?.integrations.has_openai_key,
    workspace?.integrations.has_anthropic_key,
    workspace?.integrations.has_r2_access_key,
    workspace?.integrations.has_r2_secret_key,
    workspace?.integrations.r2_account_id,
    workspace?.integrations.r2_bucket_name,
    workspace?.integrations.r2_public_url,
    holdingOnboardingGate,
    previewOnboardingGate,
    user?.role,
  ]);

  useEffect(() => {
    if (!workspace || assistantCompanyRef.current !== workspace.company.id) {
      return;
    }
    saveStoredAssistantOpen(workspace.company.id, assistantOpen);
  }, [assistantOpen, workspace?.company.id]);
  const [adminTab, setAdminTab] = useState<AdminTab>("overview");
  const [globalNotice, setGlobalNotice] = useState<{
    type: "success" | "warning" | "error";
    text: string;
  } | null>(null);

  // Brand form
  const [brandForm, setBrandForm] = useState<BrandSettings | null>(null);
  const [brandColorDrafts, setBrandColorDrafts] = useState<
    Record<BrandColorFieldKey, string>
  >(() => createBrandColorDrafts({}));
  const [brandColorErrors, setBrandColorErrors] = useState<
    Partial<Record<BrandColorFieldKey, string>>
  >({});
  const [savingBrand, setSavingBrand] = useState(false);
  const [uploadingBrandLogo, setUploadingBrandLogo] = useState<
    "light" | "dark" | null
  >(null);

  // Integrations form
  const [integTextAi, setIntegTextAi] = useState<AIProvider>("GEMINI");
  const [integImageAi, setIntegImageAi] =
    useState<ImageAIProvider>("OPENAI_MINI");
  const [integServicePrefs, setIntegServicePrefs] = useState<
    Record<AIServiceKey, AIServicePreference>
  >(() => getDefaultAIServicePreferences());
  const [integAllowImageFallback, setIntegAllowImageFallback] = useState(false);
  const [integGeminiKey, setIntegGeminiKey] = useState("");
  const [integOpenAiKey, setIntegOpenAiKey] = useState("");
  const [integAnthropicKey, setIntegAnthropicKey] = useState("");
  const [integMetaToken, setIntegMetaToken] = useState("");
  const [integIgUserId, setIntegIgUserId] = useState("");
  const [integFbPageId, setIntegFbPageId] = useState("");
  const [integR2AccountId, setIntegR2AccountId] = useState("");
  const [integR2Bucket, setIntegR2Bucket] = useState("");
  const [integR2PublicUrl, setIntegR2PublicUrl] = useState("");
  const [integR2AccessKey, setIntegR2AccessKey] = useState("");
  const [integR2SecretKey, setIntegR2SecretKey] = useState("");
  const [integTiktokEnabled, setIntegTiktokEnabled] = useState(false);
  const [integTiktokOpenId, setIntegTiktokOpenId] = useState("");
  const [integTiktokToken, setIntegTiktokToken] = useState("");
  const [savingInteg, setSavingInteg] = useState(false);
  const [testingInteg, setTestingInteg] = useState(false);
  const [integTestReport, setIntegTestReport] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [aiModelsSectionOpen, setAiModelsSectionOpen] = useState(false);

  // Topic Editor & Categorias
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [copyPhotosFromTopicId, setCopyPhotosFromTopicId] = useState<
    string | null
  >(null);
  const [topicCategoryName, setTopicCategoryName] = useState("");
  const [topicTitle, setTopicTitle] = useState("");
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(
    null
  );
  const [renamingCategoryName, setRenamingCategoryName] = useState("");
  const [showQuickNewCategory, setShowQuickNewCategory] = useState(false);
  const [quickNewCategoryName, setQuickNewCategoryName] = useState("");
  const [topicTemplateId, setTopicTemplateId] = useState("custom");
  const [topicPrompt, setTopicPrompt] = useState("");
  const [showTopicPromptGuide, setShowTopicPromptGuide] = useState(false);
  const [topicPrice, setTopicPrice] = useState("");
  const [topicFormat, setTopicFormat] = useState<PostFormat>("SINGLE");
  const [topicSlides, setTopicSlides] = useState(3);
  const [topicRatio, setTopicRatio] = useState<AspectRatio>("1:1");
  const [topicApproval, setTopicApproval] = useState<ApprovalMode>("AUTO");
  const [topicPhotoMode, setTopicPhotoMode] = useState<AIPhotoMode>("NONE");
  const [topicPhotoUsageMode, setTopicPhotoUsageMode] =
    useState<TopicPhotoUsageMode>("MULTI_REFERENCE");
  const [topicPhotoPrompt, setTopicPhotoPrompt] = useState("");
  const [topicTextAi, setTopicTextAi] = useState<string>("");
  const [topicImageAi, setTopicImageAi] = useState<string>("");
  const [topicDays, setTopicDays] = useState<number[]>([1, 3, 5]);
  const [topicTimes, setTopicTimes] = useState<string[]>(["10:00"]);
  const [topicPublishToStories, setTopicPublishToStories] = useState(false);
  const [topicPublishTargets, setTopicPublishTargets] =
    useState<PublishTargets>({
      ig_feed: true,
      ig_stories: false,
      ig_reels: false,
      fb_feed: true,
      fb_stories: false,
      fb_reels: false,
      tiktok_feed: false,
    });
  const [topicActive, setTopicActive] = useState(true);
  const [topicRepostMode, setTopicRepostMode] = useState<TopicRepostMode>("OFF");
  const [topicRepostTargetPool, setTopicRepostTargetPool] = useState(15);
  const [topicRepostCaptionMode, setTopicRepostCaptionMode] =
    useState<TopicRepostCaptionMode>("SAME");
  const [topicRepostMinDays, setTopicRepostMinDays] = useState(15);
  const [topicRepostCycleReposts, setTopicRepostCycleReposts] = useState(3);
  const [topicRepostCycleNew, setTopicRepostCycleNew] = useState(0);
  const [topicRawArtQueueMode, setTopicRawArtQueueMode] =
    useState<TopicRawArtQueueMode>("LOOP");
  const [topicRawArtVisionCaption, setTopicRawArtVisionCaption] =
    useState(true);
  const [resettingPhotoQueueTopicId, setResettingPhotoQueueTopicId] = useState<
    string | null
  >(null);
  const [repostingPostId, setRepostingPostId] = useState<string | null>(null);
  const [testingTopicRepost, setTestingTopicRepost] = useState(false);
  const [togglingRepostBlockId, setTogglingRepostBlockId] = useState<
    string | null
  >(null);
  const [savingTopic, setSavingTopic] = useState(false);
  const [uploadingPhotoTopicId, setUploadingPhotoTopicId] = useState<
    string | null
  >(null);
  const [uploadingPhotoProgress, setUploadingPhotoProgress] = useState<
    string | null
  >(null);
  const [uploadingCoverPhotoId, setUploadingCoverPhotoId] = useState<
    string | null
  >(null);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editingPhotoRole, setEditingPhotoRole] =
    useState<TopicPhotoRole>("REFERENCE");
  const [editingPhotoLabel, setEditingPhotoLabel] = useState("");
  const [savingPhotoMeta, setSavingPhotoMeta] = useState(false);

  // Paid Campaigns (Meta Ads)
  const [boostModalPost, setBoostModalPost] = useState<PostHistoryItem | null>(
    null
  );
  const [companyAdAccounts, setCompanyAdAccounts] = useState<AdAccountConfig[]>(
    []
  );
  const [campaignsRefreshKey, setCampaignsRefreshKey] = useState(0);
  const [syncingPostEngagement, setSyncingPostEngagement] = useState(false);
  const [historySortBy, setHistorySortBy] = useState<"RECENT" | "ENGAGEMENT">(
    "RECENT"
  );
  const [engagementPermWarning, setEngagementPermWarning] = useState<
    string | null
  >(null);

  const mergePostsOrganicMetrics = useCallback(
    (updatedPosts: Record<string, PostOrganicMetrics>) => {
      setWorkspace((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          posts: prev.posts.map((p) => {
            const m = updatedPosts[p.id];
            if (!m) return p;
            return {
              ...p,
              organic_metrics: m,
              content_json: {
                ...p.content_json,
                organic_metrics: m,
              },
            };
          }),
        };
      });
    },
    []
  );

  async function handleSyncHistoryEngagement() {
    if (!workspace) return;
    setSyncingPostEngagement(true);
    setGlobalNotice(null);
    setEngagementPermWarning(null);
    try {
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_post_engagement",
          companyId: workspace.company.id,
          limit: 25,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Erro ao buscar engajamento orgânico na Meta."
        );
      }
      if (data.updatedPosts) {
        mergePostsOrganicMetrics(
          data.updatedPosts as Record<string, PostOrganicMetrics>
        );
      }
      const missing: string[] = data.permissions?.missing_insights_scopes || [];
      if (missing.length > 0) {
        setEngagementPermWarning(
          `Curtidas e comentários já estão sendo exibidos. Para liberar Visualizações/Alcance detalhados, adicione os escopos ${missing.join(", ")} ao token Meta.`
        );
      }
      setGlobalNotice({
        type: "success",
        text: `Engajamento atualizado em ${data.syncedCount || 0} post(s) publicado(s)!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao sincronizar engajamento na Meta.",
      });
    } finally {
      setSyncingPostEngagement(false);
    }
  }

  async function handleOpenBoostModal(post: PostHistoryItem) {
    setBoostModalPost(post);
    if (workspace && companyAdAccounts.length === 0) {
      try {
        const res = await fetch(
          `/api/ads?companyId=${encodeURIComponent(workspace.company.id)}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (res.ok && Array.isArray(data.ad_accounts)) {
          setCompanyAdAccounts(data.ad_accounts as AdAccountConfig[]);
        }
      } catch {
        // segue abrindo o modal normalmente
      }
    }
  }

  // Studio Manual
  const studioInitializedCompanyRef = useRef<string | null>(null);
  const studioTopicSyncedSigRef = useRef<string | null>(null);
  const prevClientTabRef = useRef<ClientTab>("dashboard");
  const [studioTopicId, setStudioTopicId] = useState<string>("__free__");
  const [studioTopicSyncNotice, setStudioTopicSyncNotice] = useState<string | null>(
    null
  );
  const [studioTitle, setStudioTitle] = useState("");
  const [studioPrompt, setStudioPrompt] = useState("");
  const [showStudioPromptGuide, setShowStudioPromptGuide] = useState(false);
  const [studioPrice, setStudioPrice] = useState("");
  const [studioFormat, setStudioFormat] = useState<PostFormat>("SINGLE");
  const [studioSlides, setStudioSlides] = useState(3);
  const [studioRatio, setStudioRatio] = useState<AspectRatio>("1:1");
  const [studioPhotoMode, setStudioPhotoMode] = useState<AIPhotoMode>("NONE");
  const [studioManualVideo, setStudioManualVideo] = useState<{
    url: string;
    thumbnailUrl: string | null;
    durationSec: number | null;
    name: string;
    sizeBytes: number;
  } | null>(null);
  const [uploadingStudioVideoProgress, setUploadingStudioVideoProgress] =
    useState<string | null>(null);
  const [studioPhotoUsageMode, setStudioPhotoUsageMode] =
    useState<TopicPhotoUsageMode>("MULTI_REFERENCE");
  const [studioTextAi, setStudioTextAi] = useState<string>("");
  const [studioImageAi, setStudioImageAi] = useState<string>("");
  const [studioPublishToStories, setStudioPublishToStories] = useState(false);
  const [studioPublishTargets, setStudioPublishTargets] =
    useState<PublishTargets>({
      ig_feed: true,
      ig_stories: false,
      ig_reels: false,
      fb_feed: true,
      fb_stories: false,
      fb_reels: false,
      tiktok_feed: false,
    });
  const [studioReelsAudioMood, setStudioReelsAudioMood] = useState<
    "none" | "energetic" | "calm" | "corporate"
  >("energetic");
  const [showReelsAudioTips, setShowReelsAudioTips] = useState(false);
  const [studioPhotoPrompt, setStudioPhotoPrompt] = useState("");
  const [studioPhotoBase64, setStudioPhotoBase64] = useState<string | null>(
    null
  );
  const [studioPhotoType, setStudioPhotoType] = useState<string>("image/jpeg");
  const [studioAction, setStudioAction] = useState<
    | "idle"
    | "generating_preview"
    | "updating_art"
    | "saving_draft"
    | "publishing"
  >("idle");
  const [studioPreview, setStudioPreview] =
    useState<StudioPreviewState | null>(null);
  const [studioAutoSaveDraft, setStudioAutoSaveDraft] = useState(true);
  const [studioReturnTab, setStudioReturnTab] = useState<ClientTab | null>(
    null
  );
  const [studioPublishLogs, setStudioPublishLogs] = useState<string[]>([]);
  const [studioCreditAlert, setStudioCreditAlert] = useState<{
    message: string;
    failedProvider: "GEMINI" | "OPENAI";
    alternativeProvider: "GEMINI" | "OPENAI" | null;
    retryOptions: {
      previewOnly: boolean;
      useEditedContent?: boolean;
      saveAsDraft?: boolean;
    };
  } | null>(null);
  const [approvingPostId, setApprovingPostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [deletePostModalState, setDeletePostModalState] = useState<{
    post: PostHistoryItem;
    deleteFacebookFeed: boolean;
    deleteFacebookReels: boolean;
    deleteInstagramFeed: boolean;
    deleteInstagramReels: boolean;
    deleteInstagramStories: boolean;
    deleteR2: boolean;
    deleteOwnUnusedMedia: boolean;
    confirmed: boolean;
    modalError?: string | null;
  } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  async function handleDownloadMedia(
    key: string,
    urls: string[],
    baseName: string
  ) {
    if (!urls.length || downloadingKey) return;
    setDownloadingKey(key);
    try {
      await downloadImageList(urls, baseName);
    } finally {
      setDownloadingKey(null);
    }
  }

  // Topics filter & pagination (10 em 10)
  const [topicsVisibleCount, setTopicsVisibleCount] = useState(10);
  const [topicsSearch, setTopicsSearch] = useState("");
  const [topicsCategoryFilter, setTopicsCategoryFilter] =
    useState<string>("ALL");
  const [topicsStatusFilter, setTopicsStatusFilter] = useState<
    "ALL" | "ACTIVE" | "PAUSED"
  >("ACTIVE");
  const [topicsFormatFilter, setTopicsFormatFilter] = useState<
    "ALL" | "SINGLE" | "CAROUSEL"
  >("ALL");
  const [topicsDayFilter, setTopicsDayFilter] = useState<number[]>([]);
  const [showTopicsAdvancedFilters, setShowTopicsAdvancedFilters] =
    useState(false);
  const [expandedPhotoTopicIds, setExpandedPhotoTopicIds] = useState<string[]>(
    []
  );
  const [mobileTopicsPane, setMobileTopicsPane] = useState<"list" | "editor">(
    "list"
  );
  const [togglingTopicActiveId, setTogglingTopicActiveId] = useState<
    string | null
  >(null);
  const topicEditorRef = useRef<HTMLFormElement | null>(null);

  // History filter & pagination (50 em 50)
  const [historyVisibleCount, setHistoryVisibleCount] = useState(50);
  const [historyDateFrom, setHistoryDateFrom] = useState("");
  const [historyDateTo, setHistoryDateTo] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [historyCategoryFilter, setHistoryCategoryFilter] =
    useState<string>("ALL");
  const [historyTopicFilter, setHistoryTopicFilter] = useState<string>("ALL");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    "ALL" | "PUBLISHED" | "PENDING_APPROVAL" | "ERROR"
  >("ALL");

  // Admin: New / Edit Company
  const [admCompId, setAdmCompId] = useState<string | undefined>(undefined);
  const [admCompName, setAdmCompName] = useState("");
  const [admCompOwner, setAdmCompOwner] = useState("");
  const [admCompWhatsapp, setAdmCompWhatsapp] = useState("");
  const [admCompEmail, setAdmCompEmail] = useState("");
  const [admCompPassword, setAdmCompPassword] = useState("");
  const [admCompPlanId, setAdmCompPlanId] = useState("plan-pro");
  const [admCompStatus, setAdmCompStatus] = useState<CompanyStatus>("ACTIVE");
  const [admCompExpires, setAdmCompExpires] = useState(
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)
  );
  const [admCompExtraStorageMb, setAdmCompExtraStorageMb] = useState("0");
  const [admCompPrevExtraStorageMb, setAdmCompPrevExtraStorageMb] = useState(0);
  const [savingAdminComp, setSavingAdminComp] = useState(false);

  // Support & Improvement Tips
  const [tipMessage, setTipMessage] = useState("");
  const [submittingTip, setSubmittingTip] = useState(false);
  const [copiedSupportEmail, setCopiedSupportEmail] = useState(false);
  const [adminTipFilter, setAdminTipFilter] = useState<
    "ALL" | "OPEN" | "COMPLETED"
  >("ALL");
  const [adminTipReplyDrafts, setAdminTipReplyDrafts] = useState<
    Record<string, string>
  >({});
  const [updatingTipId, setUpdatingTipId] = useState<string | null>(null);

  const syncWorkspaceForms = useCallback((ws: WorkspaceData | null) => {
    if (!ws) return;
    setBrandForm(ws.brand);
    setBrandColorDrafts(createBrandColorDrafts(ws.brand));
    setBrandColorErrors({});
    setIntegTextAi(ws.integrations.preferred_text_ai);
    setIntegImageAi(ws.integrations.preferred_image_ai);
    setIntegServicePrefs(resolveCompanyAIServicePreferences(ws.integrations));
    setIntegAllowImageFallback(Boolean(ws.integrations.allow_image_ai_fallback));
    setIntegIgUserId(ws.integrations.ig_user_id || "");
    setIntegFbPageId(ws.integrations.fb_page_id || "");
    setIntegR2AccountId(ws.integrations.r2_account_id || "");
    setIntegR2Bucket(ws.integrations.r2_bucket_name || "");
    setIntegR2PublicUrl(ws.integrations.r2_public_url || "");
    setIntegR2AccessKey("");
    setIntegR2SecretKey("");
    setIntegTiktokEnabled(Boolean(ws.integrations.has_tiktok_token));
    setIntegTiktokOpenId(ws.integrations.tiktok_open_id || "");
    setIntegGeminiKey("");
    setIntegOpenAiKey("");
    setIntegAnthropicKey("");
    setIntegMetaToken("");
    setIntegTiktokToken("");

    if (studioInitializedCompanyRef.current !== ws.company.id) {
      studioInitializedCompanyRef.current = ws.company.id;
      const activeTopics = ws.topics.filter((t) => t.is_active);
      if (activeTopics.length > 0) {
        const first = activeTopics[0];
        const targets = defaultPublishTargets(
          first,
          Boolean(ws.integrations.has_tiktok_token)
        );
        setStudioTopicId("__free__");
        setStudioTitle("");
        setStudioPrompt("");
        setStudioPrice("");
        setStudioFormat(first.post_format);
        setStudioSlides(first.slides_count);
        setStudioPublishTargets(targets);
        setStudioRatio(deriveRatioFromTargets(targets));
        setStudioPhotoMode(normalizeVisualMode(first.ai_photo_mode));
        setStudioManualVideo(null);
        setStudioTextAi(
          encodeTextSelectionOverride(
            first.preferred_text_ai,
            first.preferred_text_model
          )
        );
        setStudioImageAi(
          encodeImageSelectionOverride(
            first.preferred_image_ai,
            first.preferred_image_model
          )
        );
        setStudioPublishToStories(
          Boolean(targets.ig_stories || targets.fb_stories)
        );
        setStudioPhotoPrompt("");
      } else {
        const targets: PublishTargets = {
          ig_feed: true,
          ig_stories: false,
          ig_reels: false,
          fb_feed: true,
          fb_stories: false,
          fb_reels: false,
          tiktok_feed: false,
        };
        setStudioTopicId("__free__");
        setStudioTitle("");
        setStudioPrompt("");
        setStudioPrice("");
        setStudioFormat("SINGLE");
        setStudioSlides(3);
        setStudioPublishTargets(targets);
        setStudioRatio("1:1");
        setStudioPhotoMode("NONE");
        setStudioManualVideo(null);
        setStudioTextAi("");
        setStudioImageAi("");
        setStudioPublishToStories(false);
        setStudioPhotoPrompt("");
      }
      const cachedPreview = readStudioPreviewCache(ws.company.id, ws.posts);
      setStudioPreview(cachedPreview);
    }
  }, []);

  const loadState = useCallback(
    async (companyId?: string) => {
      try {
        const qs = companyId
          ? `?companyId=${encodeURIComponent(companyId)}`
          : "";
        const res = await fetch(`/api/saas/state${qs}`, { cache: "no-store" });
        const data = await res.json();
        setDatabaseMode(data.database_mode || "memory");
        if (data.authenticated) {
          setUser(data.user);
          setWorkspace(data.workspace);
          setAdminSnapshot(data.adminSnapshot || null);
          syncWorkspaceForms(data.workspace);
        } else {
          setUser(null);
          setWorkspace(null);
          setAdminSnapshot(null);
        }
      } catch {
        setGlobalNotice({
          type: "error",
          text: "Erro ao carregar dados do servidor.",
        });
      } finally {
        setBootLoading(false);
      }
    },
    [syncWorkspaceForms]
  );

  useEffect(() => {
    void loadState();
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const tabParam = searchParams.get("tab");
      const tiktokStatus = searchParams.get("tiktok");
      const tiktokError = searchParams.get("tiktok_error");
      if (tabParam === "integrations") {
        setClientTab("integrations");
      }
      if (tiktokStatus === "connected") {
        setClientTab("integrations");
        setGlobalNotice({
          type: "success",
          text: "Conta TikTok conectada com sucesso! O token será renovado automaticamente.",
        });
        window.history.replaceState(null, "", window.location.pathname);
      } else if (tiktokError) {
        setClientTab("integrations");
        setGlobalNotice({
          type: "error",
          text: `TikTok: ${tiktokError}`,
        });
        window.history.replaceState(null, "", window.location.pathname);
      }
    }
    if (typeof window !== "undefined" && window.location.hash) {
      const hashParams = new URLSearchParams(
        window.location.hash.replace(/^#/, "")
      );
      const token = hashParams.get("access_token");
      const type = hashParams.get("type");
      const hashError = hashParams.get("error_description");
      if (hashError) {
        setLoginError(hashError);
        window.history.replaceState(null, "", window.location.pathname);
      } else if (token && type === "recovery") {
        setRecoveryAccessToken(token);
        setAuthScreen("recovery");
        setRecoveryMethod("reset");
        setAuthFeedback(
          "Link de recuperação validado! Digite abaixo a sua nova senha."
        );
        window.history.replaceState(null, "", window.location.pathname);
      } else if (type === "signup" || type === "email") {
        setAuthScreen("login");
        setLoginMode("credentials");
        setPendingConfirmEmail(null);
        setAuthFeedback(
          "E-mail confirmado com sucesso! Agora você já pode entrar com seu e-mail e senha."
        );
        window.history.replaceState(null, "", window.location.pathname);
      }
    }
  }, [loadState]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setAuthFeedback(null);
    setAuthSubmitting(true);
    try {
      const payload =
        loginMode === "cron"
          ? { action: "login", cronSecret: loginPassword }
          : { action: "login", email: loginEmail, password: loginPassword };

      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "EMAIL_NOT_CONFIRMED") {
          setPendingConfirmEmail(data.email || loginEmail.trim());
        }
        setLoginError(data.error || "Falha ao autenticar.");
        return;
      }
      setPendingConfirmEmail(null);
      setGlobalNotice(null);
      setStorageSummary(null);
      setViewScope("client");
      setClientTab("dashboard");
      setDatabaseMode(data.database_mode || "memory");
      setUser(data.user);
      setWorkspace(data.workspace);
      setAdminSnapshot(data.adminSnapshot || null);
      syncWorkspaceForms(data.workspace);
      setLoginPassword("");
    } catch {
      setLoginError("Erro de conexão com o servidor.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setAuthFeedback(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          companyName: regCompanyName,
          name: regName,
          whatsapp: regWhatsapp,
          email: regEmail,
          password: regPassword,
          redirectTo:
            typeof window !== "undefined" ? window.location.origin : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Não foi possível criar sua conta.");
        return;
      }
      if (data.requiresEmailConfirmation) {
        const targetEmail = data.email || regEmail.trim();
        setPendingConfirmEmail(targetEmail);
        setLoginEmail(targetEmail);
        setRegPassword("");
        setAuthScreen("login");
        setLoginMode("credentials");
        setAuthFeedback(
          data.message ||
          "Conta criada! Enviamos um link de confirmação para o seu e-mail."
        );
        return;
      }
      setPendingConfirmEmail(null);
      setGlobalNotice(null);
      setStorageSummary(null);
      setViewScope("client");
      setClientTab("dashboard");
      setDatabaseMode(data.database_mode || "memory");
      setUser(data.user);
      setWorkspace(data.workspace);
      setAdminSnapshot(data.adminSnapshot || null);
      syncWorkspaceForms(data.workspace);
    } catch {
      setLoginError("Erro de conexão ao cadastrar conta.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleResendConfirmation() {
    if (!pendingConfirmEmail || resendingConfirm) return;
    setResendingConfirm(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resend_confirmation",
          email: pendingConfirmEmail,
          redirectTo:
            typeof window !== "undefined" ? window.location.origin : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Erro ao reenviar confirmação.");
        return;
      }
      setAuthFeedback(
        data.message ||
        "Reenviamos o link de confirmação para o seu e-mail."
      );
    } catch {
      setLoginError("Erro de conexão ao reenviar confirmação.");
    } finally {
      setResendingConfirm(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setAuthFeedback(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "forgot_password",
          email: recoveryEmail,
          redirectTo:
            typeof window !== "undefined" ? window.location.origin : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Erro ao enviar e-mail de recuperação.");
        return;
      }
      setAuthFeedback(
        data.message || "Link de recuperação enviado para seu e-mail."
      );
    } catch {
      setLoginError("Erro de conexão com o servidor.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setAuthFeedback(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_password",
          email: recoveryEmail,
          recoveryAccessToken,
          cronSecret: recoveryCronSecret,
          newPassword: recoveryNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Erro ao redefinir senha.");
        return;
      }
      setAuthFeedback(
        data.message || "Senha redefinida com sucesso! Já pode entrar."
      );
      if (data.email) setLoginEmail(data.email);
      setRecoveryAccessToken("");
      setRecoveryCronSecret("");
      setRecoveryNewPassword("");
      setAuthScreen("login");
      setLoginMode("credentials");
    } catch {
      setLoginError("Erro de conexão ao redefinir senha.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    clearStudioPreviewCache(workspace?.company.id);
    studioInitializedCompanyRef.current = null;
    await fetch("/api/saas/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setUser(null);
    setWorkspace(null);
    setAdminSnapshot(null);
    setStudioPreview(null);
    setGlobalNotice(null);
    setStorageSummary(null);
    setViewScope("client");
    setClientTab("dashboard");
  }

  async function handleSwitchCompany(companyId: string) {
    setGlobalNotice(null);
    const res = await fetch("/api/saas/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch_company", companyId }),
    });
    const data = await res.json();
    if (res.ok && data.workspace) {
      setWorkspace(data.workspace);
      syncWorkspaceForms(data.workspace);
      startNewTopic();
      setShowCategoryManager(false);
      setNewCategoryName("");
      setRenamingCategoryId(null);
      setRenamingCategoryName("");
      setShowQuickNewCategory(false);
      setQuickNewCategoryName("");
      setTopicsCategoryFilter("ALL");
      setHistoryCategoryFilter("ALL");
      setHistoryTopicFilter("ALL");
      setViewScope("client");
      setClientTab("dashboard");
      setGlobalNotice({
        type: "success",
        text: `Visualizando painel da empresa "${data.workspace.company.name}".`,
      });
    }
  }

  function commitBrandColorField(
    field: BrandColorFieldKey,
    rawOverride?: string
  ) {
    if (!brandForm) return;
    const rawValue = rawOverride ?? brandColorDrafts[field] ?? "";
    const result = applyBrandColorDraft(
      brandForm,
      brandColorDrafts,
      field,
      rawValue
    );
    setBrandForm(result.brand);
    setBrandColorDrafts(result.drafts);
    setBrandColorErrors((prev) => {
      const next = { ...prev };
      if (result.error) {
        next[field] = result.error;
      } else {
        delete next[field];
      }
      return next;
    });
  }

  async function handleSaveBrand(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || !brandForm) return;

    let validatedBrand = brandForm;
    let validatedDrafts = { ...brandColorDrafts };
    const nextErrors: Partial<Record<BrandColorFieldKey, string>> = {};
    let firstInvalidMsg: string | null = null;

    for (const { field } of BRAND_COLOR_FIELDS) {
      const res = applyBrandColorDraft(
        validatedBrand,
        validatedDrafts,
        field,
        validatedDrafts[field] ?? String(validatedBrand[field] || "")
      );
      validatedDrafts = res.drafts;
      if (res.error) {
        nextErrors[field] = res.error;
        if (!firstInvalidMsg) firstInvalidMsg = res.error;
      } else {
        validatedBrand = res.brand;
      }
    }

    if (firstInvalidMsg) {
      setBrandColorDrafts(validatedDrafts);
      setBrandColorErrors(nextErrors);
      setGlobalNotice({
        type: "error",
        text: `Corrija a cor antes de salvar: ${firstInvalidMsg}`,
      });
      return;
    }

    setBrandForm(validatedBrand);
    setBrandColorDrafts(validatedDrafts);
    setBrandColorErrors({});
    setSavingBrand(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_brand",
          companyId: workspace.company.id,
          brand: validatedBrand,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setWorkspace({ ...workspace, brand: data.brand });
      setBrandForm(data.brand);
      setBrandColorDrafts(createBrandColorDrafts(data.brand));
      setGlobalNotice({
        type: "success",
        text: "Identidade visual salva com sucesso!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar marca.",
      });
    } finally {
      setSavingBrand(false);
    }
  }

  async function handleUploadBrandLogo(
    file: File,
    variant: "light" | "dark" = "light"
  ) {
    if (!workspace || !brandForm) return;
    setUploadingBrandLogo(variant);
    setGlobalNotice(null);
    try {
      const { base64, contentType } = await fileToBase64(file);
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload_brand_logo",
          companyId: workspace.company.id,
          fileBase64: base64,
          contentType,
          variant,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setBrandForm(data.brand);
      setWorkspace({ ...workspace, brand: data.brand });
      setGlobalNotice({
        type: "success",
        text:
          variant === "dark"
            ? "Logomarca para Fundo Escuro (PNG sem fundo) salva com sucesso!"
            : "Logomarca para Fundo Claro (PNG sem fundo) salva com sucesso!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao enviar logomarca da empresa.",
      });
    } finally {
      setUploadingBrandLogo(null);
    }
  }

  function handleRemoveBrandLogo(variant: "light" | "dark") {
    if (!workspace || !brandForm) return;
    const label =
      variant === "dark" ? "Logo para Fundo Escuro" : "Logo para Fundo Claro";
    setDeleteConfirmRequest({
      title: "Remover logomarca da empresa",
      itemName: label,
      description:
        "A logomarca deixará de ser aplicada automaticamente nas novas artes e vídeos gerados pela empresa.",
      confirmCheckboxLabel: `Sim, desejo remover a ${label} desta empresa.`,
      confirmButtonLabel: "Confirmar Remoção",
      onConfirm: async () => {
        setSavingBrand(true);
        setGlobalNotice(null);
        try {
          const updatedBrand =
            variant === "dark"
              ? { ...brandForm, logo_dark_url: null }
              : { ...brandForm, logo_url: null };
          const res = await fetch("/api/saas/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "save_brand",
              companyId: workspace.company.id,
              brand: updatedBrand,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          setBrandForm(data.brand);
          setWorkspace({ ...workspace, brand: data.brand });
          setGlobalNotice({
            type: "success",
            text:
              variant === "dark"
                ? "Logomarca de fundo escuro removida."
                : "Logomarca de fundo claro removida.",
          });
        } catch (err) {
          setGlobalNotice({
            type: "error",
            text:
              err instanceof Error
                ? err.message
                : "Erro ao remover logomarca.",
          });
        } finally {
          setSavingBrand(false);
        }
      },
    });
  }

  async function handleSaveIntegrations(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setSavingInteg(true);
    setGlobalNotice(null);
    try {
      const payload: Record<string, unknown> = {
        preferred_text_ai: toLegacyTextProvider(
          integServicePrefs.post_copy.provider
        ),
        preferred_image_ai: toLegacyImageProvider(
          integServicePrefs.creative_image.provider
        ),
        ai_service_preferences: integServicePrefs,
        allow_image_ai_fallback: integAllowImageFallback,
        ig_user_id: integIgUserId,
        fb_page_id: integFbPageId,
        r2_account_id: integR2AccountId,
        r2_bucket_name: integR2Bucket,
        r2_public_url: integR2PublicUrl,
        tiktok_enabled: Boolean(
          integTiktokToken.trim() || workspace.integrations.has_tiktok_token
        ),
        tiktok_open_id: integTiktokOpenId,
      };
      if (integGeminiKey.trim()) payload.gemini_api_key = integGeminiKey.trim();
      if (integOpenAiKey.trim()) payload.openai_api_key = integOpenAiKey.trim();
      if (integAnthropicKey.trim())
        payload.anthropic_api_key = integAnthropicKey.trim();
      if (integMetaToken.trim())
        payload.meta_access_token = integMetaToken.trim();
      if (integR2AccessKey.trim())
        payload.r2_access_key_id = integR2AccessKey.trim();
      if (integR2SecretKey.trim())
        payload.r2_secret_access_key = integR2SecretKey.trim();
      if (integTiktokToken.trim())
        payload.tiktok_access_token = integTiktokToken.trim();

      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_integrations",
          companyId: workspace.company.id,
          integrations: payload,
        }),
      });
      const rawText = await res.text();
      let data: { integrations?: CompanyIntegrationsPublic; error?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          res.status === 504 || /an error occurred|timeout/i.test(rawText)
            ? "O servidor demorou para salvar as integrações. Tente novamente."
            : `Resposta inválida do servidor ao salvar integrações (HTTP ${res.status}).`
        );
      }
      if (!res.ok || !data.integrations) {
        throw new Error(data.error || "Erro ao salvar integrações.");
      }
      setWorkspace({ ...workspace, integrations: data.integrations });
      setIntegGeminiKey("");
      setIntegOpenAiKey("");
      setIntegAnthropicKey("");
      setIntegMetaToken("");
      setIntegR2AccessKey("");
      setIntegR2SecretKey("");
      setIntegTiktokToken("");
      setGlobalNotice({
        type: "success",
        text: "Chaves criptografadas com AES-256 e salvas com sucesso!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar integrações.",
      });
    } finally {
      setSavingInteg(false);
    }
  }

  async function persistAIServicePreferences(
    nextPrefs: Record<AIServiceKey, AIServicePreference>,
    successText: string
  ) {
    if (!workspace || savingInteg) return;
    const nextTextAi = toLegacyTextProvider(nextPrefs.post_copy.provider);
    const nextImageAi = toLegacyImageProvider(nextPrefs.creative_image.provider);
    setIntegServicePrefs(nextPrefs);
    setIntegTextAi(nextTextAi);
    setIntegImageAi(nextImageAi);
    setSavingInteg(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_integrations",
          companyId: workspace.company.id,
          integrations: {
            preferred_text_ai: nextTextAi,
            preferred_image_ai: nextImageAi,
            ai_service_preferences: nextPrefs,
          },
        }),
      });
      const rawText = await res.text();
      let data: { integrations?: CompanyIntegrationsPublic; error?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          res.status === 504 || /an error occurred|timeout/i.test(rawText)
            ? "O servidor demorou para salvar os padrões de IA. Tente novamente."
            : `Resposta inválida do servidor (HTTP ${res.status}).`
        );
      }
      if (!res.ok || !data.integrations) {
        throw new Error(data.error || "Erro ao salvar padrões de IA.");
      }
      setWorkspace((prev) =>
        prev ? { ...prev, integrations: data.integrations! } : prev
      );
      setGlobalNotice({
        type: "success",
        text: successText,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao salvar padrões de IA.",
      });
    } finally {
      setSavingInteg(false);
    }
  }

  function handleRemoveAiKey(provider: AIProvider) {
    if (!workspace || savingInteg) return;
    const label =
      provider === "GEMINI"
        ? "Google Gemini"
        : provider === "OPENAI"
          ? "OpenAI (ChatGPT)"
          : "Anthropic Claude";

    setDeleteConfirmRequest({
      title: "Remover chave de API de IA",
      itemName: label,
      description:
        "Os serviços configurados para esse provedor serão movidos para outra IA ativa. Se nenhuma outra chave restar na empresa, o sistema voltará para a Tela Inicial de Ativação.",
      confirmCheckboxLabel: `Sim, tenho certeza e desejo remover a chave da ${label}.`,
      confirmButtonLabel: "Remover Chave",
      onConfirm: async () => {
        setSavingInteg(true);
        setGlobalNotice(null);
        try {
          const nextPreferred: AIProvider =
            integTextAi === provider
              ? provider !== "OPENAI" && workspace.integrations.has_openai_key
                ? "OPENAI"
                : provider !== "GEMINI" && workspace.integrations.has_gemini_key
                  ? "GEMINI"
                  : provider === "GEMINI"
                    ? "OPENAI"
                    : "GEMINI"
              : integTextAi;

          const fallbackTextPref: AIServicePreference =
            nextPreferred === "OPENAI"
              ? { provider: "OPENAI", model: "gpt-6-luna" }
              : nextPreferred === "CLAUDE"
                ? { provider: "CLAUDE", model: "claude-haiku-5-5" }
                : { provider: "GEMINI", model: "gemini-3.8-flash" };

          const fallbackImgProvider: "GEMINI" | "OPENAI_MINI" =
            provider === "GEMINI"
              ? "OPENAI_MINI"
              : provider === "OPENAI"
                ? "GEMINI"
                : "OPENAI_MINI";

          const isMatchingRemoved = (p: string) =>
            p === provider || (provider === "OPENAI" && p === "OPENAI_MINI");

          const updatedServicePrefs: Record<AIServiceKey, AIServicePreference> = {
            ...integServicePrefs,
          };
          for (const def of AI_SERVICE_DEFINITIONS) {
            const cur = updatedServicePrefs[def.key];
            if (!cur || !isMatchingRemoved(cur.provider)) continue;
            if (def.category === "image") {
              updatedServicePrefs[def.key] =
                fallbackImgProvider === "OPENAI_MINI"
                  ? { provider: "OPENAI_MINI", model: "gpt-image-2.6-flare" }
                  : {
                      provider: "GEMINI",
                      model:
                        def.key === "photo_enhance"
                          ? "gemini-3.1-flash-image"
                          : "gemini-3-pro-image",
                    };
            } else {
              updatedServicePrefs[def.key] = { ...fallbackTextPref };
            }
          }

          const integrationsPayload: Record<string, unknown> = {
            preferred_text_ai: toLegacyTextProvider(
              updatedServicePrefs.post_copy.provider
            ),
            preferred_image_ai: toLegacyImageProvider(
              updatedServicePrefs.creative_image.provider
            ),
            ai_service_preferences: updatedServicePrefs,
          };
          if (provider === "GEMINI") integrationsPayload.gemini_api_key = "";
          if (provider === "OPENAI") integrationsPayload.openai_api_key = "";
          if (provider === "CLAUDE") integrationsPayload.anthropic_api_key = "";

          const res = await fetch("/api/saas/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "save_integrations",
              companyId: workspace.company.id,
              integrations: integrationsPayload,
            }),
          });
          const rawText = await res.text();
          let data: { integrations?: CompanyIntegrationsPublic; error?: string } = {};
          try {
            data = rawText ? JSON.parse(rawText) : {};
          } catch {
            throw new Error(
              `Resposta inválida do servidor ao remover chave (HTTP ${res.status}).`
            );
          }
          if (!res.ok || !data.integrations) {
            throw new Error(data.error || "Erro ao remover chave.");
          }

          setWorkspace({ ...workspace, integrations: data.integrations });
          setIntegTextAi(nextPreferred);
          setIntegServicePrefs(
            resolveCompanyAIServicePreferences(data.integrations)
          );
          if (provider === "GEMINI") setIntegGeminiKey("");
          if (provider === "OPENAI") setIntegOpenAiKey("");
          if (provider === "CLAUDE") setIntegAnthropicKey("");

          setGlobalNotice({
            type: "success",
            text: `Chave ${label} removida com sucesso!`,
          });

          const stillHasClientAi = Boolean(
            data.integrations?.has_gemini_key ||
              data.integrations?.has_openai_key ||
              data.integrations?.has_anthropic_key
          );
          if (!stillHasClientAi) {
            setKeyValidatedInOnboarding(false);
            setHoldingOnboardingGate(true);
            setAssistantMessages(
              createInitialAssistantMessages(workspace.company.name, false)
            );
          }
        } catch (err) {
          setGlobalNotice({
            type: "error",
            text:
              err instanceof Error ? err.message : "Erro ao remover chave.",
          });
        } finally {
          setSavingInteg(false);
        }
      },
    });
  }

  async function handleTestIntegrations() {
    if (!workspace) return;
    setTestingInteg(true);
    setIntegTestReport(null);
    setGlobalNotice(null);
    try {
      const draftSecrets: Record<string, string> = {};
      if (integMetaToken.trim())
        draftSecrets.meta_access_token = integMetaToken.trim();
      if (integFbPageId.trim()) draftSecrets.fb_page_id = integFbPageId.trim();
      if (integIgUserId.trim()) draftSecrets.ig_user_id = integIgUserId.trim();
      if (integGeminiKey.trim())
        draftSecrets.gemini_api_key = integGeminiKey.trim();
      if (integOpenAiKey.trim())
        draftSecrets.openai_api_key = integOpenAiKey.trim();
      if (integAnthropicKey.trim())
        draftSecrets.anthropic_api_key = integAnthropicKey.trim();

      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test_integrations",
          companyId: workspace.company.id,
          draftSecrets,
        }),
      });
      const rawText = await res.text();
      let data: { report?: Record<string, unknown>; error?: string } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
      if (!res.ok) {
        throw new Error(
          data.error || `Erro ao testar conexões (HTTP ${res.status}).`
        );
      }
      setIntegTestReport(data.report || {});
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao testar conexões das integrações.",
      });
    } finally {
      setTestingInteg(false);
    }
  }

  function startNewTopic() {
    const defaultTargets: PublishTargets = {
      ig_feed: true,
      ig_stories: false,
      ig_reels: false,
      fb_feed: true,
      fb_stories: false,
      fb_reels: false,
      tiktok_feed: false,
    };
    setEditingTopicId(null);
    setCopyPhotosFromTopicId(null);
    setTopicCategoryName("");
    setTopicTitle("");
    setShowQuickNewCategory(false);
    setQuickNewCategoryName("");
    setTopicTemplateId("custom");
    setTopicPrompt("");
    setTopicPrice("");
    setTopicFormat("SINGLE");
    setTopicSlides(3);
    setTopicPublishTargets(defaultTargets);
    setTopicRatio("1:1");
    setTopicApproval("AUTO");
    setTopicPhotoMode("NONE");
    setTopicPhotoUsageMode("MULTI_REFERENCE");
    setTopicTextAi("");
    setTopicImageAi("");
    setTopicPhotoPrompt("");
    setTopicDays([1, 3, 5]);
    setTopicTimes(["10:00"]);
    setTopicPublishToStories(false);
    setTopicActive(true);
    setTopicRepostMode("OFF");
    setTopicRepostTargetPool(15);
    setTopicRepostCaptionMode("SAME");
    setTopicRepostMinDays(15);
    setTopicRepostCycleReposts(3);
    setTopicRepostCycleNew(0);
    setTopicRawArtQueueMode("LOOP");
    setTopicRawArtVisionCaption(true);
  }

  function loadTopicIntoEditor(t: Topic) {
    const targets = defaultPublishTargets(
      t,
      workspace?.integrations.tiktok_enabled
    );
    setEditingTopicId(t.id);
    setCopyPhotosFromTopicId(null);
    setTopicCategoryName(t.category_name || "");
    setTopicTitle(t.title);
    setTopicTemplateId(t.niche_template || "custom");
    setTopicPrompt(
      mergePromptWithLegacyBenefits(t.prompt_instructions, t.benefits_json)
    );
    setTopicPrice(t.offer_price || "");
    const nextTopicFormat: PostFormat =
      workspace?.plan.allow_carousel === false ? "SINGLE" : t.post_format;
    setTopicFormat(nextTopicFormat);
    setTopicSlides(nextTopicFormat === "CAROUSEL" ? t.slides_count || 3 : 1);
    setTopicPublishTargets(targets);
    setTopicRatio(deriveRatioFromTargets(targets));
    setTopicApproval(t.approval_mode || "AUTO");
    const rawNormalizedMode = normalizeVisualMode(t.ai_photo_mode);
    const normalizedMode: AIPhotoMode =
      workspace?.plan.allow_ai_photo === false &&
      isPlanAiPhotoRequired(rawNormalizedMode)
        ? "NONE"
        : rawNormalizedMode;
    setTopicPhotoMode(normalizedMode);
    setTopicPhotoUsageMode(
      t.photo_usage_mode ||
        (normalizedMode === "RAW_ART" ? "SINGLE_QUEUE" : "MULTI_REFERENCE")
    );
    setTopicTextAi(
      encodeTextSelectionOverride(t.preferred_text_ai, t.preferred_text_model)
    );
    setTopicImageAi(
      encodeImageSelectionOverride(
        t.preferred_image_ai,
        t.preferred_image_model
      )
    );
    setTopicPhotoPrompt(t.ai_photo_prompt || "");
    setTopicDays(t.schedule_days || [1, 3, 5]);
    setTopicTimes(parseScheduleTimesList(t.schedule_time, t.schedule_times));
    setTopicPublishToStories(
      Boolean(targets.ig_stories || targets.fb_stories)
    );
    setTopicActive(t.is_active);
    setTopicRepostMode(t.repost_mode || "OFF");
    setTopicRepostTargetPool(t.repost_target_pool ?? 15);
    setTopicRepostCaptionMode(t.repost_caption_mode || "SAME");
    setTopicRepostMinDays(t.repost_min_days ?? 15);
    setTopicRepostCycleReposts(t.repost_cycle_reposts ?? 3);
    setTopicRepostCycleNew(t.repost_cycle_new ?? 0);
    setTopicRawArtQueueMode(t.raw_art_queue_mode || "LOOP");
    setTopicRawArtVisionCaption(t.raw_art_vision_caption !== false);
  }

  function focusTopicEditor() {
    if (typeof window === "undefined") return;
    if (window.innerWidth < 1024) {
      setMobileTopicsPane("editor");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      topicEditorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }

  function handleOpenNewTopicEditor() {
    if (workspace && workspace.topics.length >= (workspace.plan.max_topics || 15)) {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" permite até ${workspace.plan.max_topics || 15} assunto(s)/produto(s) (${workspace.topics.length}/${workspace.plan.max_topics || 15}). Exclua um assunto existente ou faça upgrade.`,
      });
      return;
    }
    startNewTopic();
    focusTopicEditor();
  }

  function handleEditTopicFromCard(t: Topic) {
    loadTopicIntoEditor(t);
    focusTopicEditor();
  }

  function toggleTopicPhotosAccordion(topicId: string) {
    setExpandedPhotoTopicIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  }

  async function handleToggleTopicActive(t: Topic) {
    if (!workspace || togglingTopicActiveId) return;
    const nextActive = !t.is_active;
    setTogglingTopicActiveId(t.id);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_topic_active",
          companyId: workspace.company.id,
          topicId: t.id,
          isActive: nextActive,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Erro ao alterar status do assunto.");
      }
      await loadState(workspace.company.id);
      if (editingTopicId === t.id) {
        setTopicActive(nextActive);
      }
      setGlobalNotice({
        type: "success",
        text: `Assunto "${t.title}" ${
          nextActive ? "ativado" : "pausado"
        } na agenda automática.`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao alterar status do assunto.",
      });
    } finally {
      setTogglingTopicActiveId(null);
    }
  }

  function applyNicheTemplate(templateId: string) {
    setTopicTemplateId(templateId);
    const found = NICHE_TOPIC_TEMPLATES.find((tpl) => tpl.id === templateId);
    if (!found) return;
    setTopicTitle(found.title);
    setTopicPrice(found.offer_price);
    setTopicPrompt(
      mergePromptWithLegacyBenefits(found.prompt_instructions, found.benefits)
    );
    setTopicPhotoPrompt(found.ai_photo_prompt);
  }

  async function handleCreateTopicCategory(
    rawName: string,
    applyToTopicForm = false
  ) {
    if (!workspace) return;
    const clean = rawName.replace(/\s+/g, " ").trim();
    if (clean.length < 2) {
      setGlobalNotice({
        type: "error",
        text: "O nome da categoria deve ter pelo menos 2 caracteres.",
      });
      return;
    }
    const existingCats = workspace.topic_categories || [];
    const similar = findSimilarTopicCategory(clean, existingCats);
    if (similar) {
      setGlobalNotice({
        type: "error",
        text: `Já existe uma categoria igual ou muito parecida: "${similar.name}". Use a existente para evitar duplicidade.`,
      });
      if (applyToTopicForm) {
        setTopicCategoryName(similar.name);
        setShowQuickNewCategory(false);
        setQuickNewCategoryName("");
      }
      return;
    }
    setSavingCategory(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_topic_category",
          companyId: workspace.company.id,
          name: clean,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao criar categoria.");
      await loadState(workspace.company.id);
      if (applyToTopicForm && data.category?.name) {
        setTopicCategoryName(data.category.name);
        setShowQuickNewCategory(false);
        setQuickNewCategoryName("");
      } else {
        setNewCategoryName("");
      }
      setGlobalNotice({
        type: "success",
        text: `Categoria "${data.category.name}" cadastrada!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao criar categoria.",
      });
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleRenameTopicCategory(categoryId: string) {
    if (!workspace) return;
    const clean = renamingCategoryName.replace(/\s+/g, " ").trim();
    if (clean.length < 2) {
      setGlobalNotice({
        type: "error",
        text: "O nome da categoria deve ter pelo menos 2 caracteres.",
      });
      return;
    }
    const existingCats = workspace.topic_categories || [];
    const similar = findSimilarTopicCategory(clean, existingCats, categoryId);
    if (similar) {
      setGlobalNotice({
        type: "error",
        text: `Já existe outra categoria igual ou muito parecida: "${similar.name}".`,
      });
      return;
    }
    setSavingCategory(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename_topic_category",
          companyId: workspace.company.id,
          categoryId,
          name: clean,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao renomear categoria.");
      setRenamingCategoryId(null);
      setRenamingCategoryName("");
      await loadState(workspace.company.id);
      setGlobalNotice({
        type: "success",
        text: `Categoria renomeada para "${data.category.name}"!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao renomear categoria.",
      });
    } finally {
      setSavingCategory(false);
    }
  }

  function handleDeleteTopicCategory(cat: TopicCategory) {
    if (!workspace) return;
    setDeleteConfirmRequest({
      title: "Excluir categoria de assunto",
      itemName: cat.name,
      description:
        "Esta categoria será removida permanentemente da organização de assuntos da empresa.",
      confirmCheckboxLabel: `Sim, desejo excluir a categoria "${cat.name}".`,
      confirmButtonLabel: "Excluir Categoria",
      onConfirm: async () => {
        setSavingCategory(true);
        setGlobalNotice(null);
        try {
          const res = await fetch("/api/saas/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "delete_topic_category",
              companyId: workspace.company.id,
              categoryId: cat.id,
            }),
          });
          const data = await res.json();
          if (!res.ok)
            throw new Error(data.error || "Erro ao excluir categoria.");
          if (
            normalizeCategoryBasic(topicCategoryName) ===
            normalizeCategoryBasic(cat.name)
          ) {
            setTopicCategoryName("");
          }
          await loadState(workspace.company.id);
          setGlobalNotice({
            type: "success",
            text: `Categoria "${cat.name}" excluída.`,
          });
        } catch (err) {
          setGlobalNotice({
            type: "error",
            text:
              err instanceof Error
                ? err.message
                : "Erro ao excluir categoria.",
          });
        } finally {
          setSavingCategory(false);
        }
      },
    });
  }

  async function handleSaveTopic(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    const cleanCategory = topicCategoryName.trim();
    if (!cleanCategory) {
      setGlobalNotice({
        type: "error",
        text: "Informe a Categoria do assunto (obrigatória para organização).",
      });
      return;
    }
    const maxTopicsAllowed = workspace.plan.max_topics || 15;
    if (!editingTopicId && workspace.topics.length >= maxTopicsAllowed) {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" permite até ${maxTopicsAllowed} assunto(s)/produto(s) (${workspace.topics.length}/${maxTopicsAllowed}). Exclua um assunto existente ou faça upgrade.`,
      });
      return;
    }
    if (workspace.plan.allow_carousel === false && topicFormat === "CAROUSEL") {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" não habilita Carrosséis. Selecione Imagem Única ou faça upgrade.`,
      });
      return;
    }
    if (
      workspace.plan.allow_ai_photo === false &&
      isPlanAiPhotoRequired(topicPhotoMode)
    ) {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" não habilita Imagem/Foto com IA. Use 1 - Padrão (Cards originais) ou 2 - Arte Pronta (Imagem limpa).`,
      });
      return;
    }
    setSavingTopic(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert_topic",
          companyId: workspace.company.id,
          copyPhotosFromTopicId: !editingTopicId
            ? copyPhotosFromTopicId || undefined
            : undefined,
          topic: {
            id: editingTopicId || undefined,
            category_name: cleanCategory,
            title: topicTitle,
            niche_template: topicTemplateId,
            prompt_instructions: topicPrompt,
            offer_price: topicPrice,
            benefits_json: [],
            post_format: topicFormat,
            slides_count: topicFormat === "CAROUSEL" ? topicSlides : 1,
            aspect_ratio: deriveRatioFromTargets(topicPublishTargets),
            approval_mode: topicApproval,
            ai_photo_mode:
              topicPhotoMode === "AI_REAL_PHOTOS"
                ? "AI_FULL_CREATIVE"
                : topicPhotoMode,
            ai_photo_prompt: topicPhotoPrompt,
            photo_usage_mode: topicPhotoUsageMode,
            ...(() => {
              const txtOv = resolveTextOverrideForSave(
                topicTextAi,
                workspace.integrations
              );
              const imgOv = resolveImageOverrideForSave(
                topicImageAi,
                workspace.integrations
              );
              return {
                preferred_text_ai: txtOv.preferredTextAI,
                preferred_text_model: txtOv.preferredTextModel,
                preferred_image_ai: imgOv.preferredImageAI,
                preferred_image_model: imgOv.preferredImageModel,
              };
            })(),
            publish_to_stories: Boolean(
              topicPublishTargets.ig_stories || topicPublishTargets.fb_stories
            ),
            publish_targets: topicPublishTargets,
            schedule_days: topicDays,
            schedule_time: topicTimes.join(","),
            schedule_times: topicTimes,
            repost_mode:
              topicPhotoMode === "RAW_ART" || topicPhotoMode === "RAW_VIDEO"
                ? "OFF"
                : topicRepostMode,
            repost_target_pool: Math.max(
              1,
              Math.min(200, Math.round(Number(topicRepostTargetPool) || 15))
            ),
            repost_caption_mode: topicRepostCaptionMode,
            repost_min_days: Math.max(
              1,
              Math.min(365, Math.round(Number(topicRepostMinDays) || 15))
            ),
            repost_cycle_reposts: Math.max(
              1,
              Math.min(200, Math.round(Number(topicRepostCycleReposts) || 3))
            ),
            repost_cycle_new: Math.max(
              0,
              Math.min(
                50,
                Math.round(
                  Number.isFinite(Number(topicRepostCycleNew))
                    ? Number(topicRepostCycleNew)
                    : 0
                )
              )
            ),
            raw_art_queue_mode: topicRawArtQueueMode,
            raw_art_vision_caption: topicRawArtVisionCaption,
            is_active: topicActive,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await loadState(workspace.company.id);
      setCopyPhotosFromTopicId(null);
      if (data.topic?.id) {
        setEditingTopicId(data.topic.id);
        if (studioTopicId === data.topic.id) {
          applyTopicFieldsToStudio(
            data.topic as Topic,
            Boolean(workspace.integrations.has_tiktok_token)
          );
          setStudioTopicSyncNotice(
            `Campos de "${data.topic.title}" atualizados para a próxima geração no Estúdio Manual.`
          );
        }
      }
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setMobileTopicsPane("list");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      const copiedCount = Number(data.copiedPhotosCount || 0);
      setGlobalNotice({
        type: "success",
        text:
          copiedCount > 0
            ? `Assunto "${data.topic.title}" salvo na agenda com ${copiedCount} foto(s) anexada(s) do Kit Visual!`
            : `Assunto "${data.topic.title}" salvo na agenda!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar assunto.",
      });
    } finally {
      setSavingTopic(false);
    }
  }

  function handleDeleteTopic(topicId: string) {
    if (!workspace) return;
    const topicTarget = workspace.topics.find((t) => t.id === topicId);
    const topicName = topicTarget?.title || topicId;
    setDeleteConfirmRequest({
      title: "Excluir assunto agendado",
      itemName: topicName,
      description:
        "O assunto, o prompt configurado, a agenda automática e a fila de fotos vinculada a ele serão excluídos permanentemente (os posts já publicados continuam no Histórico).",
      confirmCheckboxLabel: `Sim, tenho certeza e desejo excluir definitivamente o assunto "${topicName}".`,
      confirmButtonLabel: "Excluir Assunto",
      onConfirm: async () => {
        const res = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "delete_topic",
            companyId: workspace.company.id,
            topicId,
          }),
        });
        if (res.ok) {
          await loadState(workspace.company.id);
          if (editingTopicId === topicId) startNewTopic();
          if (studioTopicId === topicId) handleSelectStudioTopic("__free__");
          setGlobalNotice({
            type: "success",
            text: `Assunto "${topicName}" excluído.`,
          });
        }
      },
    });
  }

  function requestDuplicateTopic(topic: Topic) {
    if (!workspace) return;
    const maxTopicsAllowed = workspace.plan.max_topics || 15;
    if (workspace.topics.length >= maxTopicsAllowed) {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" permite até ${maxTopicsAllowed} assunto(s)/produto(s) (${workspace.topics.length}/${maxTopicsAllowed}). Exclua um assunto existente antes de duplicar.`,
      });
      return;
    }
    const photosCount = workspace.photos.filter(
      (p) => p.topic_id === topic.id
    ).length;
    setDuplicateConfirmTarget({
      topic,
      newTitle: `${topic.title} (Cópia)`,
      copyPhotos: photosCount > 0,
      photosCount,
    });
  }

  async function confirmDuplicateTopic() {
    if (!workspace || !duplicateConfirmTarget || duplicatingTopic) return;
    const target = duplicateConfirmTarget;
    const trimmedTitle =
      target.newTitle.trim() || `${target.topic.title} (Cópia)`;
    setDuplicatingTopic(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate_topic",
          companyId: workspace.company.id,
          topicId: target.topic.id,
          newTitle: trimmedTitle,
          copyPhotos: target.copyPhotos,
        }),
      });
      const data = (await res.json()) as {
        topic?: Topic;
        copiedPhotosCount?: number;
        error?: string;
      };
      if (!res.ok || !data.topic) {
        throw new Error(data.error || "Não foi possível duplicar o assunto.");
      }

      await loadState(workspace.company.id);
      loadTopicIntoEditor(data.topic);
      focusTopicEditor();
      setDuplicateConfirmTarget(null);
      const photoSuffix =
        data.copiedPhotosCount && data.copiedPhotosCount > 0
          ? ` com ${data.copiedPhotosCount} foto(s) do Kit Visual`
          : "";
      setGlobalNotice({
        type: "success",
        text: `Assunto "${data.topic.title}" duplicado${photoSuffix} e carregado no editor!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Erro ao duplicar assunto.",
      });
    } finally {
      setDuplicatingTopic(false);
    }
  }

  async function handleUploadTopicVideoCover(photoId: string, file: File) {
    if (!workspace) return;
    setUploadingCoverPhotoId(photoId);
    setGlobalNotice(null);
    try {
      const { base64, contentType } = await fileToBase64(file);
      const uploadPayload = await preparePhotoUploadPayload({
        file,
        base64,
        contentType,
        companyId: workspace.company.id,
      });
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload_topic_video_cover",
          companyId: workspace.company.id,
          photoId,
          ...uploadPayload,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Erro ao enviar capa do vídeo.");
      }
      await loadState(workspace.company.id);
      setGlobalNotice({
        type: "success",
        text: "Capa personalizada do vídeo atualizada com sucesso!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao atualizar capa do vídeo.",
      });
    } finally {
      setUploadingCoverPhotoId(null);
    }
  }

  async function handleUploadTopicVideos(
    topicId: string,
    fileInput: File | File[] | FileList
  ) {
    if (!workspace) return;
    const files = Array.isArray(fileInput)
      ? fileInput
      : fileInput instanceof File
        ? [fileInput]
        : Array.from(fileInput);
    if (files.length === 0) return;

    const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
    const WARN_VIDEO_BYTES = 40 * 1024 * 1024;

    setUploadingPhotoTopicId(topicId);
    setUploadingPhotoProgress("Analisando vídeo(s)...");
    setGlobalNotice(null);

    const blockedReasons: string[] = [];
    const warnings: string[] = [];
    let uploadedCount = 0;

    try {
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const rawMime = (f.type || "").split(";")[0].trim().toLowerCase();
        const extLower = f.name.toLowerCase();
        const contentType =
          rawMime === "video/mp4" ||
          rawMime === "video/quicktime" ||
          rawMime === "video/x-m4v" ||
          rawMime === "video/webm"
            ? rawMime
            : extLower.endsWith(".mov")
              ? "video/quicktime"
              : extLower.endsWith(".webm")
                ? "video/webm"
                : extLower.endsWith(".mp4") || extLower.endsWith(".m4v")
                  ? "video/mp4"
                  : "";
        if (!contentType) {
          blockedReasons.push(
            `"${f.name}" não é um formato suportado (use MP4, MOV ou WebM).`
          );
          continue;
        }
        if (f.size > MAX_VIDEO_BYTES) {
          blockedReasons.push(
            `"${f.name}" tem ${formatVideoSizeMb(f.size)} e excede o limite de 100 MB por vídeo.`
          );
          continue;
        }
        if (f.size > WARN_VIDEO_BYTES) {
          warnings.push(
            `"${f.name}" tem ${formatVideoSizeMb(f.size)} (acima de 40 MB). Dica: exportar em 1080p MP4 (H.264) economiza cota.`
          );
        }

        setUploadingPhotoProgress(
          files.length > 1
            ? `Lendo capa do vídeo ${i + 1}/${files.length}...`
            : "Lendo capa e duração do vídeo..."
        );
        const meta = await extractVideoMetadataAndCover(f);

        setUploadingPhotoProgress(
          files.length > 1
            ? `Preparando envio ${i + 1}/${files.length}...`
            : "Preparando upload direto no R2..."
        );
        const prepRes = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "prepare_topic_video_upload",
            companyId: workspace.company.id,
            topicId,
            fileSizeBytes: f.size,
            contentType,
            thumbnailBase64: meta.thumbnailBase64,
          }),
        });
        const prepData = (await prepRes.json()) as {
          uploadUrl?: string;
          videoUrl?: string;
          thumbnailUrl?: string | null;
          error?: string;
        };
        if (!prepRes.ok || !prepData.uploadUrl || !prepData.videoUrl) {
          blockedReasons.push(
            prepData.error || `Falha ao preparar envio de "${f.name}".`
          );
          continue;
        }

        await uploadVideoToR2WithProgress(
          prepData.uploadUrl,
          f,
          contentType,
          (pct) =>
            setUploadingPhotoProgress(
              files.length > 1
                ? `Enviando vídeo ${i + 1}/${files.length} (${pct}%)...`
                : `Enviando vídeo ao R2 (${pct}%)...`
            )
        );

        const regRes = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register_topic_video",
            companyId: workspace.company.id,
            topicId,
            videoUrl: prepData.videoUrl,
            thumbnailUrl: prepData.thumbnailUrl || null,
            durationSec: meta.durationSec || null,
            width: meta.width || null,
            height: meta.height || null,
            sizeBytes: f.size,
            label: f.name.replace(/\.[^.]+$/, "").slice(0, 80),
          }),
        });
        const regData = (await regRes.json()) as { error?: string };
        if (!regRes.ok) {
          blockedReasons.push(
            regData.error || `Erro ao registrar "${f.name}" na fila.`
          );
          continue;
        }
        uploadedCount += 1;
      }

      if (uploadedCount > 0) {
        await loadState(workspace.company.id);
        setExpandedPhotoTopicIds((prev) =>
          prev.includes(topicId) ? prev : [...prev, topicId]
        );
      }

      if (uploadedCount === 0) {
        setGlobalNotice({
          type: "error",
          text:
            blockedReasons.slice(0, 2).join(" | ") ||
            "Nenhum vídeo pôde ser enviado.",
        });
      } else if (blockedReasons.length > 0 || warnings.length > 0) {
        setGlobalNotice({
          type: "warning",
          text: [
            `${uploadedCount} vídeo(s) adicionado(s) à fila.`,
            ...warnings.slice(0, 1),
            ...blockedReasons.slice(0, 1),
          ].join(" "),
        });
      } else {
        setGlobalNotice({
          type: "success",
          text: `${uploadedCount} vídeo(s) MP4 adicionado(s) à fila do assunto!`,
        });
      }
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao enviar vídeo.",
      });
    } finally {
      setUploadingPhotoTopicId(null);
      setUploadingPhotoProgress("");
    }
  }

  async function handleUploadTopicPhoto(
    topicId: string,
    fileInput: File | File[] | FileList
  ) {
    if (!workspace) return;
    const files = Array.isArray(fileInput)
      ? fileInput
      : fileInput instanceof File
        ? [fileInput]
        : Array.from(fileInput);
    if (files.length === 0) return;

    const blockedReasons: string[] = [];
    const sizedFiles: File[] = [];
    for (const f of files) {
      if (f.size > MAX_PHOTO_UPLOAD_BYTES) {
        blockedReasons.push(
          `"${f.name}" excede 10 MB (${(f.size / (1024 * 1024)).toFixed(1)} MB)`
        );
      } else {
        sizedFiles.push(f);
      }
    }

    if (sizedFiles.length === 0) {
      setGlobalNotice({
        type: "error",
        text: `Envio bloqueado: ${blockedReasons.slice(0, 2).join(" • ")}. ${PHOTO_UPLOAD_SPEC_TEXT}`,
      });
      return;
    }

    setUploadingPhotoTopicId(topicId);
    setUploadingPhotoProgress(
      sizedFiles.length > 1
        ? `Validando e enviando 1/${sizedFiles.length} ao R2...`
        : "Validando e enviando ao R2..."
    );
    let uploadedCount = 0;
    try {
      for (let i = 0; i < sizedFiles.length; i += 1) {
        const f = sizedFiles[i];
        if (sizedFiles.length > 1) {
          setUploadingPhotoProgress(
            `Validando e enviando ${i + 1}/${sizedFiles.length} ao R2...`
          );
        }
        const { base64, contentType, width, height } = await fileToBase64(f);
        if (width && height) {
          const dimError = validatePhotoDimensions(width, height, f.name);
          if (dimError) {
            blockedReasons.push(dimError);
            continue;
          }
        }
        let uploadPayload: Awaited<ReturnType<typeof preparePhotoUploadPayload>>;
        try {
          uploadPayload = await preparePhotoUploadPayload({
            file: f,
            base64,
            contentType,
            companyId: workspace.company.id,
            onChunkProgress: (partNum, totalParts) =>
              setUploadingPhotoProgress(
                sizedFiles.length > 1
                  ? `Enviando foto ${i + 1}/${sizedFiles.length} (parte ${partNum}/${totalParts})...`
                  : `Convertendo e enviando parte ${partNum}/${totalParts} ao R2...`
              ),
          });
        } catch (chunkErr) {
          const msg =
            chunkErr instanceof Error
              ? chunkErr.message
              : `Erro ao enviar "${f.name}".`;
          if (sizedFiles.length === 1 && uploadedCount === 0) {
            throw new Error(msg);
          }
          blockedReasons.push(msg);
          continue;
        }
        const res = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upload_topic_photo",
            companyId: workspace.company.id,
            topicId,
            ...uploadPayload,
            aiPromptUsed: topicPhotoPrompt,
            role: "REFERENCE" as TopicPhotoRole,
            includeInAi: true,
          }),
        });
        const rawText = await res.text();
        let data: { error?: string } = {};
        try {
          data = rawText ? (JSON.parse(rawText) as { error?: string }) : {};
        } catch {
          if (res.status === 413) {
            blockedReasons.push(
              `"${f.name}" excedeu o limite de envio da nuvem (~4,5 MB após codificação).`
            );
            continue;
          }
        }
        if (!res.ok) {
          const serverErr =
            data.error ||
            (res.status === 413
              ? `Arquivo "${f.name}" muito grande para envio na nuvem (HTTP 413).`
              : `Erro ao enviar "${f.name}" (HTTP ${res.status}).`);
          if (sizedFiles.length === 1 && uploadedCount === 0) {
            throw new Error(serverErr);
          }
          blockedReasons.push(serverErr);
          continue;
        }
        uploadedCount += 1;
      }
      if (uploadedCount > 0) {
        await loadState(workspace.company.id);
        setExpandedPhotoTopicIds((prev) =>
          prev.includes(topicId) ? prev : [...prev, topicId]
        );
      }
      if (uploadedCount === 0) {
        setGlobalNotice({
          type: "error",
          text:
            blockedReasons.length > 0
              ? blockedReasons.slice(0, 2).join(" | ")
              : "Nenhuma imagem enviada atendeu ao padrão mínimo.",
        });
        return;
      }
      const blockedNotice =
        blockedReasons.length > 0
          ? ` ⚠️ ${blockedReasons.length} foto(s) bloqueada(s) fora do padrão: ${blockedReasons
              .slice(0, 2)
              .join(" | ")}`
          : "";
      setGlobalNotice({
        type: blockedReasons.length > 0 ? "error" : "success",
        text:
          (uploadedCount > 1
            ? `${uploadedCount} fotos otimizadas e adicionadas ao Kit Visual no Cloudflare R2!`
            : "Foto otimizada e adicionada ao Kit Visual no Cloudflare R2!") +
          blockedNotice,
      });
    } catch (err) {
      if (uploadedCount > 0) {
        await loadState(workspace.company.id);
      }
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao enviar foto.",
      });
    } finally {
      setUploadingPhotoTopicId(null);
      setUploadingPhotoProgress(null);
    }
  }

  function handleStartEditTopicPhoto(ph: TopicPhoto) {
    setEditingPhotoId(ph.id);
    setEditingPhotoRole(ph.role || "REFERENCE");
    setEditingPhotoLabel(ph.label || "");
  }

  async function handleUpdateTopicPhoto(
    photoId: string,
    patch: {
      role?: TopicPhotoRole;
      label?: string | null;
      includeInAi?: boolean;
    }
  ) {
    if (!workspace) return;
    setSavingPhotoMeta(true);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_topic_photo",
          companyId: workspace.company.id,
          photoId,
          role: patch.role,
          label: patch.label,
          includeInAi: patch.includeInAi,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao atualizar foto.");
      if (editingPhotoId === photoId && patch.role !== undefined) {
        setEditingPhotoId(null);
      }
      await loadState(workspace.company.id);
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao atualizar foto.",
      });
    } finally {
      setSavingPhotoMeta(false);
    }
  }

  function handleDeleteTopicPhoto(photoId: string) {
    if (!workspace) return;
    setDeleteConfirmRequest({
      title: "Excluir foto da fila do produto",
      itemName: "Foto do produto na fila sem repetição",
      description:
        "Esta foto será removida da fila automática deste assunto e não será mais usada nas próximas publicações.",
      confirmCheckboxLabel:
        "Sim, desejo excluir esta foto da fila do produto.",
      confirmButtonLabel: "Excluir Foto",
      onConfirm: async () => {
        await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "delete_topic_photo",
            companyId: workspace.company.id,
            photoId,
          }),
        });
        await loadState(workspace.company.id);
      },
    });
  }

  function buildTopicStudioSignature(found: Topic): string {
    return JSON.stringify({
      title: found.title,
      prompt: found.prompt_instructions,
      benefits: found.benefits_json,
      price: found.offer_price || "",
      format: found.post_format,
      slides: found.slides_count,
      mode: normalizeVisualMode(found.ai_photo_mode),
      usage: found.photo_usage_mode || null,
      txtAi: found.preferred_text_ai || null,
      txtModel: found.preferred_text_model || null,
      imgAi: found.preferred_image_ai || null,
      imgModel: found.preferred_image_model || null,
      targets: found.publish_targets || null,
      stories: Boolean(found.publish_to_stories),
      active: Boolean(found.is_active),
    });
  }

  function applyTopicFieldsToStudio(found: Topic, tiktokEnabled?: boolean) {
    const targets = defaultPublishTargets(
      found,
      tiktokEnabled ?? workspace?.integrations.tiktok_enabled
    );
    setStudioTitle(found.title);
    setStudioPrompt(
      mergePromptWithLegacyBenefits(
        found.prompt_instructions,
        found.benefits_json
      )
    );
    setStudioPrice(found.offer_price || "");
    const nextFormat =
      workspace?.plan.allow_carousel === false ? "SINGLE" : found.post_format;
    setStudioFormat(nextFormat);
    setStudioSlides(nextFormat === "CAROUSEL" ? found.slides_count : 1);
    setStudioPublishTargets(targets);
    setStudioRatio(deriveRatioFromTargets(targets));
    const rawStudioPhotoMode = normalizeVisualMode(found.ai_photo_mode);
    const normalizedStudioPhotoMode =
      workspace?.plan.allow_ai_photo === false &&
      isPlanAiPhotoRequired(rawStudioPhotoMode)
        ? "NONE"
        : rawStudioPhotoMode;
    setStudioPhotoMode(normalizedStudioPhotoMode);
    setStudioPhotoUsageMode(
      found.photo_usage_mode ||
        (isCreativeAiPhotoMode(normalizedStudioPhotoMode)
          ? "MULTI_REFERENCE"
          : "SINGLE_QUEUE")
    );
    setStudioTextAi(
      encodeTextSelectionOverride(
        found.preferred_text_ai,
        found.preferred_text_model
      )
    );
    setStudioImageAi(
      encodeImageSelectionOverride(
        found.preferred_image_ai,
        found.preferred_image_model
      )
    );
    setStudioPublishToStories(
      Boolean(targets.ig_stories || targets.fb_stories)
    );
    setStudioPhotoPrompt(found.ai_photo_prompt || "");
    studioTopicSyncedSigRef.current = buildTopicStudioSignature(found);
  }

  function handleSelectStudioTopic(topicId: string) {
    setStudioTopicId(topicId);
    clearStudioPreviewCache(workspace?.company.id);
    setStudioPreview(null);
    setStudioPhotoBase64(null);
    setStudioPhotoType("image/jpeg");
    setStudioTopicSyncNotice(null);
    if (topicId === "__free__") {
      studioTopicSyncedSigRef.current = null;
      setStudioTitle("");
      setStudioPrompt("");
      setStudioPrice("");
      setStudioPhotoPrompt("");
      setStudioPhotoUsageMode("MULTI_REFERENCE");
      return;
    }
    const found = workspace?.topics.find((t) => t.id === topicId);
    if (!found) {
      studioTopicSyncedSigRef.current = null;
      return;
    }
    applyTopicFieldsToStudio(found, workspace?.integrations.tiktok_enabled);
  }

  // Sincroniza automaticamente o Estúdio Manual se o assunto selecionado for atualizado na aba Assuntos
  useEffect(() => {
    if (!workspace || studioTopicId === "__free__") {
      studioTopicSyncedSigRef.current = null;
      return;
    }
    const latestTopic = workspace.topics.find((t) => t.id === studioTopicId);
    if (!latestTopic) {
      handleSelectStudioTopic("__free__");
      return;
    }
    const nextSig = buildTopicStudioSignature(latestTopic);
    if (
      studioTopicSyncedSigRef.current &&
      studioTopicSyncedSigRef.current !== nextSig
    ) {
      applyTopicFieldsToStudio(
        latestTopic,
        Boolean(workspace.integrations.has_tiktok_token)
      );
      setStudioTopicSyncNotice(
        `Assunto "${latestTopic.title}" atualizado — campos do Estúdio sincronizados para a próxima geração (prévia atual preservada).`
      );
    } else if (!studioTopicSyncedSigRef.current) {
      studioTopicSyncedSigRef.current = nextSig;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    studioTopicId,
    workspace?.topics,
    workspace?.integrations.has_tiktok_token,
  ]);

  // Ao retornar para a aba Estúdio Manual, garante dados mais recentes do servidor (Assuntos e Kit Visual)
  useEffect(() => {
    const prev = prevClientTabRef.current;
    prevClientTabRef.current = clientTab;
    if (clientTab === "studio" && prev !== "studio" && workspace?.company.id) {
      void loadState(workspace.company.id);
    }
  }, [clientTab, workspace?.company.id, loadState]);

  // Mantém a prévia aberta sincronizada no cache local da empresa atual
  useEffect(() => {
    if (!workspace?.company.id || !studioPreview) return;
    if (studioPreview.companyId !== workspace.company.id) return;
    writeStudioPreviewCache(studioPreview);
  }, [studioPreview, workspace?.company.id]);

  async function handleSelectStudioManualVideo(file: File) {
    if (!workspace) return;
    const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
    const WARN_VIDEO_BYTES = 40 * 1024 * 1024;
    const rawMime = (file.type || "").split(";")[0].trim().toLowerCase();
    const extLower = file.name.toLowerCase();
    const contentType =
      rawMime === "video/mp4" ||
      rawMime === "video/quicktime" ||
      rawMime === "video/x-m4v" ||
      rawMime === "video/webm"
        ? rawMime
        : extLower.endsWith(".mov")
          ? "video/quicktime"
          : extLower.endsWith(".webm")
            ? "video/webm"
            : extLower.endsWith(".mp4") || extLower.endsWith(".m4v")
              ? "video/mp4"
              : "";
    if (!contentType) {
      setGlobalNotice({
        type: "error",
        text: "Formato inválido. Envie um vídeo MP4, MOV ou WebM.",
      });
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setGlobalNotice({
        type: "error",
        text: `"${file.name}" tem ${formatVideoSizeMb(file.size)} e excede o limite de 100 MB por vídeo.`,
      });
      return;
    }

    setUploadingStudioVideoProgress("Lendo capa e duração do vídeo...");
    setGlobalNotice(null);
    try {
      const meta = await extractVideoMetadataAndCover(file);
      setUploadingStudioVideoProgress("Preparando upload direto no R2...");
      const prepRes = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepare_topic_video_upload",
          companyId: workspace.company.id,
          topicId: studioTopicId !== "__free__" ? studioTopicId : "studio-manual",
          fileSizeBytes: file.size,
          contentType,
          thumbnailBase64: meta.thumbnailBase64,
        }),
      });
      const prepData = (await prepRes.json()) as {
        uploadUrl?: string;
        videoUrl?: string;
        thumbnailUrl?: string | null;
        error?: string;
      };
      if (!prepRes.ok || !prepData.uploadUrl || !prepData.videoUrl) {
        throw new Error(
          prepData.error || `Falha ao preparar envio de "${file.name}".`
        );
      }
      await uploadVideoToR2WithProgress(
        prepData.uploadUrl,
        file,
        contentType,
        (pct) => setUploadingStudioVideoProgress(`Enviando vídeo ao R2 (${pct}%)...`)
      );
      setStudioManualVideo({
        url: prepData.videoUrl,
        thumbnailUrl: prepData.thumbnailUrl || null,
        durationSec: meta.durationSec || null,
        name: file.name,
        sizeBytes: file.size,
      });
      setStudioPhotoMode("RAW_VIDEO");
      setStudioFormat("SINGLE");
      setStudioPhotoBase64(null);
      setStudioPublishTargets((prev) => ({
        ...prev,
        ig_reels: prev.ig_reels || prev.fb_reels ? prev.ig_reels : true,
        fb_reels: prev.ig_reels || prev.fb_reels ? prev.fb_reels : true,
      }));
      setGlobalNotice({
        type: file.size > WARN_VIDEO_BYTES ? "warning" : "success",
        text:
          file.size > WARN_VIDEO_BYTES
            ? `Vídeo "${file.name}" carregado (${formatVideoSizeMb(file.size)}, acima de 40 MB). Dica: exportar em 1080p H.264 economiza cota.`
            : `Vídeo "${file.name}" pronto no R2 para prévia e publicação!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao enviar vídeo no Estúdio Manual.",
      });
    } finally {
      setUploadingStudioVideoProgress(null);
    }
  }

  async function handleRunStudio(options: {
    previewOnly: boolean;
    useEditedContent?: boolean;
    saveAsDraft?: boolean;
    allowImageFallback?: boolean;
    aiPhotoModeOverride?: AIPhotoMode;
  }) {
    if (!workspace) return;
    const effectiveMode = options.aiPhotoModeOverride || studioPhotoMode;
    if (workspace.plan.allow_carousel === false && studioFormat === "CAROUSEL") {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" não habilita Carrosséis. Selecione Imagem Única ou faça upgrade.`,
      });
      return;
    }
    if (
      workspace.plan.allow_ai_photo === false &&
      isPlanAiPhotoRequired(effectiveMode)
    ) {
      setGlobalNotice({
        type: "error",
        text: `O plano "${workspace.plan.name}" não habilita Imagem/Foto com IA. Use 1 - Padrão, 2 - Arte Pronta ou 4 - Vídeo Pronto.`,
      });
      return;
    }
    if (
      studioTopicId === "__free__" &&
      !studioPrompt.trim() &&
      effectiveMode !== "RAW_ART" &&
      effectiveMode !== "RAW_VIDEO"
    ) {
      setGlobalNotice({
        type: "error",
        text: 'Digite ou cole o prompt no campo "Prompt para a IA" antes de gerar em Prompt Livre Avulso.',
      });
      return;
    }
    const actionKind = !options.previewOnly
      ? "publishing"
      : options.useEditedContent
        ? "updating_art"
        : "generating_preview";
    setStudioAction(actionKind);
    setGlobalNotice(null);
    setStudioCreditAlert(null);
    setStudioPublishLogs([]);

    try {
      const derivedFreeTitle =
        studioPrompt
          .trim()
          .split(/[\n.!?]/)[0]
          ?.slice(0, 60)
          .trim() || "Campanha Especial";
      const payload: Record<string, unknown> = {
        companyId: workspace.company.id,
        topicId: studioTopicId !== "__free__" ? studioTopicId : undefined,
        customTitle:
          studioTopicId === "__free__"
            ? derivedFreeTitle
            : studioTitle || "Post Especial",
        customPrompt: studioPrompt,
        offerPrice: studioPrice,
        format: studioFormat,
        slidesCount: studioFormat === "CAROUSEL" ? studioSlides : 1,
        aspectRatio: deriveRatioFromTargets(studioPublishTargets),
        aiPhotoMode: effectiveMode,
        photoUsageMode: isCreativeAiPhotoMode(effectiveMode)
          ? studioPhotoUsageMode
          : undefined,
        ...resolveTextOverrideForSave(studioTextAi, workspace.integrations),
        ...resolveImageOverrideForSave(studioImageAi, workspace.integrations),
        allowImageFallback: Boolean(options.allowImageFallback),
        publishToStories: Boolean(
          studioPublishTargets.ig_stories || studioPublishTargets.fb_stories
        ),
        publishTargets: studioPublishTargets,
        reelsAudioMood:
          studioPublishTargets.ig_reels || studioPublishTargets.fb_reels
            ? studioReelsAudioMood
            : undefined,
        manualPhotoBase64: studioPhotoBase64,
        manualPhotoContentType: studioPhotoType,
        previewOnly: options.previewOnly,
        saveAsDraft: Boolean(options.saveAsDraft),
      };

      if (effectiveMode === "RAW_VIDEO" && studioManualVideo) {
        payload.existingVideoUrl = studioManualVideo.url;
        if (!studioPhotoBase64 && studioManualVideo.thumbnailUrl) {
          payload.manualPhotoUrl = studioManualVideo.thumbnailUrl;
        }
        if (studioManualVideo.durationSec) {
          payload.videoDurationSec = studioManualVideo.durationSec;
        }
      }

      if (options.useEditedContent && studioPreview) {
        payload.editedContent = {
          ...studioPreview.post,
          beneficios: (studioPreview.post.beneficios || [])
            .map((b) => b.trim())
            .filter(Boolean),
        };
        if (
          !options.previewOnly &&
          Array.isArray(studioPreview.imageUrls) &&
          studioPreview.imageUrls.length > 0
        ) {
          payload.existingImageUrls = studioPreview.imageUrls;
          if (
            Array.isArray(studioPreview.storyImageUrls) &&
            studioPreview.storyImageUrls.length > 0
          ) {
            payload.existingStoryImageUrls = studioPreview.storyImageUrls;
          }
        }
        const existingReelsVideo =
          studioPreview.videoUrl || studioPreview.post.video_url;
        if (!options.previewOnly && existingReelsVideo) {
          payload.existingVideoUrl = existingReelsVideo;
        }
        if (studioPreview.draftPostId) {
          payload.draftPostId = studioPreview.draftPostId;
        }
      }

      const includesReels = Boolean(
        studioPublishTargets.ig_reels || studioPublishTargets.fb_reels
      );
      const requestTimeoutMs = includesReels ? 180_000 : 125_000;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
      let res: Response;
      try {
        res = await fetch("/api/cron/gerar-e-postar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const rawBody = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      } catch {
        if (res.status === 504 || /timeout|an error occurred/i.test(rawBody)) {
          throw new Error(
            "O servidor atingiu o tempo limite (60s) ao gerar as imagens do carrossel. Tente novamente ou reduza a quantidade de slides."
          );
        }
        throw new Error(
          `Resposta inválida do servidor (HTTP ${res.status}). Tente novamente em instantes.`
        );
      }

      if (Array.isArray(data.logs)) setStudioPublishLogs(data.logs as string[]);
      if (!res.ok) {
        if (data.code === "AI_CREDIT_EXHAUSTED") {
          setStudioCreditAlert({
            message:
              typeof data.error === "string"
                ? data.error
                : "A IA selecionada está sem crédito ou faturamento ativo.",
            failedProvider:
              (data.failedProvider as "GEMINI" | "OPENAI") || "GEMINI",
            alternativeProvider:
              (data.alternativeProvider as "GEMINI" | "OPENAI" | null) || null,
            retryOptions: {
              previewOnly: options.previewOnly,
              useEditedContent: options.useEditedContent,
              saveAsDraft: options.saveAsDraft,
            },
          });
        }
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Erro ao processar post."
        );
      }

      if (options.previewOnly) {
        const previewData = data as unknown as StudioPreviewState;
        setStudioPreview(previewData);
        if (previewData.draftPostId) {
          await loadState(workspace.company.id);
        }
        setGlobalNotice({
          type: "success",
          text: data.demoSimulated
            ? "Modo Demonstração: este post não foi gerado realmente — ele está mostrando apenas como o Estúdio funciona. Para gerar um post verdadeiro, crie sua própria conta."
            : options.useEditedContent && previewData.draftPostId
              ? "Arte atualizada e salva como rascunho (sem publicar ainda)!"
              : previewData.draftPostId
                ? "Prévia gerada e salva automaticamente nos Rascunhos Pendentes! Revise ou edite abaixo antes de publicar."
                : "Prévia gerada! Revise ou edite qualquer texto abaixo antes de salvar ou publicar.",
        });
        scrollToStudioPreview();
      } else {
        clearStudioPreviewCache(workspace.company.id);
        setStudioPreview(null);
        setStudioReturnTab(null);
        await loadState(workspace.company.id);
        setGlobalNotice({
          type: "success",
          text: data.demoSimulated
            ? "Simulação de Demonstração: este post não foi gerado nem publicado realmente — está mostrando apenas como funciona. Para gerar um post verdadeiro, crie sua própria conta."
            : "Post publicado com sucesso no Instagram e Página do Facebook!",
        });
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      setGlobalNotice({
        type: "error",
        text: isAbort
          ? `A geração excedeu o limite de ${
              studioPublishTargets.ig_reels || studioPublishTargets.fb_reels
                ? "180s"
                : "85s"
            } no navegador. Tente novamente.`
          : err instanceof Error
            ? err.message
            : "Erro no Estúdio.",
      });
    } finally {
      setStudioAction("idle");
    }
  }

  function scrollToStudioPreview() {
    if (typeof window === "undefined") return;
    setTimeout(() => {
      const el = document.getElementById("studio-preview-section");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}#studio-preview-section`
        );
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }, 80);
  }

  function handleOpenDraftInStudio(post: PostHistoryItem) {
    const matchedTopic = post.topic_id
      ? workspace?.topics.find((t) => t.id === post.topic_id)
      : undefined;
    const savedStoryUrls =
      Array.isArray(post.story_image_urls_json) &&
        post.story_image_urls_json.length > 0
        ? post.story_image_urls_json
        : Array.isArray(post.content_json?.story_image_urls)
          ? post.content_json.story_image_urls
          : [];
    const savedTargets =
      post.publish_targets || post.content_json?.publish_targets;
    const targets = savedTargets
      ? { ...savedTargets }
      : defaultPublishTargets(
        matchedTopic || { aspect_ratio: post.aspect_ratio },
        workspace?.integrations.tiktok_enabled
      );
    if (
      savedStoryUrls.length > 0 &&
      !targets.ig_stories &&
      !targets.fb_stories &&
      !targets.tiktok_feed
    ) {
      targets.ig_stories = true;
      targets.fb_stories = true;
    }

    setStudioTopicId(matchedTopic ? matchedTopic.id : "__free__");
    studioTopicSyncedSigRef.current = matchedTopic
      ? buildTopicStudioSignature(matchedTopic)
      : null;
    setStudioTopicSyncNotice(null);
    setStudioTitle(matchedTopic?.title || post.headline || "");
    setStudioPrompt(
      matchedTopic
        ? mergePromptWithLegacyBenefits(
          matchedTopic.prompt_instructions,
          matchedTopic.benefits_json
        )
        : ""
    );
    setStudioPrice(matchedTopic?.offer_price || "");
    setStudioFormat(post.format);
    setStudioSlides(post.slides_count || post.image_urls_json.length || 3);
    setStudioPublishTargets(targets);
    setStudioReelsAudioMood(post.content_json?.reels_audio_mood || "energetic");
    setStudioRatio(post.aspect_ratio || deriveRatioFromTargets(targets));
    setStudioPublishToStories(
      Boolean(targets.ig_stories || targets.fb_stories)
    );
    setStudioPhotoMode(
      normalizeVisualMode(matchedTopic?.ai_photo_mode || "NONE")
    );
    setStudioPhotoPrompt(matchedTopic?.ai_photo_prompt || "");
    setStudioPhotoBase64(null);

    const isPendingDraft = post.status === "PENDING_APPROVAL";
    setStudioReturnTab(clientTab === "studio" ? "dashboard" : clientTab);
    setStudioPreview({
      companyId: post.company_id,
      draftPostId: isPendingDraft ? post.id : null,
      topicId: post.topic_id || null,
      topicTitle: matchedTopic?.title || post.topic_title || post.headline,
      providerUsed: post.ai_provider_used || "IA",
      imageProviderUsed: post.content_json?.image_provider_used || undefined,
      format: post.format,
      aspectRatio: post.aspect_ratio,
      slidesCount: post.slides_count || post.image_urls_json.length || 1,
      imageUrl: post.image_urls_json[0] || "",
      imageUrls: post.image_urls_json || [],
      storyImageUrls: savedStoryUrls,
      videoUrl: post.content_json?.video_url || null,
      publishTargets: targets,
      post: {
        ...post.content_json,
        beneficios: post.content_json?.beneficios || [],
        slides: post.content_json?.slides || [],
        hashtags: post.content_json?.hashtags || "",
      },
      logs: post.logs_json || [],
    });
    setStudioPublishLogs(post.logs_json || []);
    setClientTab("studio");
    setGlobalNotice({
      type: "success",
      text: isPendingDraft
        ? "Rascunho aberto no Estúdio! Edite os textos/legenda, regenere a arte se quiser e clique em Aprovar e Publicar Agora."
        : "Post carregado no Estúdio para visualização ou reaproveitamento como novo post.",
    });
    scrollToStudioPreview();
  }

  function handleCancelStudioEdit() {
    clearStudioPreviewCache(workspace?.company.id);
    setStudioPreview(null);
    setStudioPublishLogs([]);
    setGlobalNotice(null);
    setClientTab(studioReturnTab || "dashboard");
    setStudioReturnTab(null);
  }

  async function handleSaveDraftTextOnly() {
    if (!workspace || !studioPreview) return;
    setStudioAction("saving_draft");
    setGlobalNotice(null);
    try {
      const resolvedImgProvider = resolveStudioImageProvider(studioPreview);
      const cleanPost = {
        ...studioPreview.post,
        beneficios: (studioPreview.post.beneficios || [])
          .map((b) => b.trim())
          .filter(Boolean),
        ...(resolvedImgProvider !== "—"
          ? { image_provider_used: resolvedImgProvider }
          : {}),
      };
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_draft_post",
          companyId: workspace.company.id,
          postId: studioPreview.draftPostId || undefined,
          topicId: studioPreview.topicId,
          topicTitle: studioPreview.topicTitle,
          providerUsed: studioPreview.providerUsed,
          format: studioPreview.format,
          aspectRatio: studioPreview.aspectRatio,
          slidesCount: studioPreview.slidesCount,
          editedContent: cleanPost,
          imageUrls: studioPreview.imageUrls,
          storyImageUrls: studioPreview.storyImageUrls || [],
          publishTargets: studioPublishTargets,
          logs: studioPreview.logs || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.post?.id) {
        setStudioPreview({
          ...studioPreview,
          draftPostId: data.post.id,
          imageProviderUsed:
            resolvedImgProvider !== "—"
              ? resolvedImgProvider
              : studioPreview.imageProviderUsed,
          post: cleanPost,
        });
      }
      await loadState(workspace.company.id);
      setGlobalNotice({
        type: "success",
        text: "Rascunho salvo com sucesso (arte e textos salvos, sem publicar ainda)!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar rascunho.",
      });
    } finally {
      setStudioAction("idle");
    }
  }

  function openDeletePostModal(post: PostHistoryItem) {
    const hasAnyMedia = Boolean(
      (post.image_urls_json && post.image_urls_json.length > 0) ||
        (post.story_image_urls_json && post.story_image_urls_json.length > 0) ||
        (post.content_json?.story_image_urls &&
          post.content_json.story_image_urls.length > 0) ||
        post.content_json?.video_url ||
        post.content_json?.enhanced_photo_url ||
        post.content_json?.original_photo_url
    );
    setDeletePostModalState({
      post,
      deleteFacebookFeed: false,
      deleteFacebookReels: false,
      deleteInstagramFeed: false,
      deleteInstagramReels: false,
      deleteInstagramStories: false,
      deleteR2: hasAnyMedia,
      deleteOwnUnusedMedia: false,
      confirmed: false,
    });
  }

  async function confirmDeletePostFromModal() {
    if (!workspace || !deletePostModalState || !deletePostModalState.confirmed) {
      return;
    }
    const {
      post,
      deleteFacebookFeed,
      deleteFacebookReels,
      deleteInstagramFeed,
      deleteInstagramReels,
      deleteInstagramStories,
      deleteR2,
      deleteOwnUnusedMedia,
    } = deletePostModalState;
    const deleteFacebook = deleteFacebookFeed || deleteFacebookReels;
    const deleteInstagram =
      deleteInstagramFeed || deleteInstagramReels || deleteInstagramStories;
    const deleteSocial = deleteFacebook || deleteInstagram;
    setDeletingPostId(post.id);
    setGlobalNotice(null);
    setDeletePostModalState((prev) =>
      prev ? { ...prev, modalError: null } : prev
    );
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_post",
          companyId: workspace.company.id,
          postId: post.id,
          deleteSocial,
          deleteFacebook,
          deleteInstagram,
          deleteFacebookFeed,
          deleteFacebookReels,
          deleteFacebookStories: false,
          deleteInstagramFeed,
          deleteInstagramReels,
          deleteInstagramStories,
          deleteR2,
          deleteOwnUnusedMedia,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        socialDeletedChannels?: string[];
        r2DeletedCount?: number;
        r2ProtectedActiveTopicCount?: number;
        r2ProtectedDeliveringCount?: number;
        removedTopicPhotosCount?: number;
        warnings?: string[];
      };
      if (!res.ok) {
        throw new Error(data.error || "Erro ao excluir publicação.");
      }

      if (studioPreview?.draftPostId === post.id) {
        clearStudioPreviewCache(workspace.company.id);
        setStudioPreview(null);
      }
      setDeletePostModalState(null);
      await loadState(workspace.company.id);

      const parts: string[] = ["Publicação excluída do histórico."];
      if (data.socialDeletedChannels && data.socialDeletedChannels.length > 0) {
        parts.push(
          `Redes sociais removidas: ${data.socialDeletedChannels.join(", ")}.`
        );
      }
      if (typeof data.r2DeletedCount === "number" && data.r2DeletedCount > 0) {
        parts.push(
          `${data.r2DeletedCount} mídia(s) removida(s) do Cloudflare R2.`
        );
      }
      if (
        typeof data.removedTopicPhotosCount === "number" &&
        data.removedTopicPhotosCount > 0
      ) {
        parts.push(
          `${data.removedTopicPhotosCount} vínculo(s) removido(s) de assunto pausado.`
        );
      }
      if (
        typeof data.r2ProtectedActiveTopicCount === "number" &&
        data.r2ProtectedActiveTopicCount > 0
      ) {
        parts.push(
          `${data.r2ProtectedActiveTopicCount} imagem(ns) mantida(s) intacta(s) por vínculo em assunto ativo.`
        );
      }
      if (
        typeof data.r2ProtectedDeliveringCount === "number" &&
        data.r2ProtectedDeliveringCount > 0
      ) {
        parts.push(
          `${data.r2ProtectedDeliveringCount} mídia(s) mantida(s) por rascunho/veiculação.`
        );
      }
      if (data.warnings && data.warnings.length > 0) {
        parts.push(`Avisos: ${data.warnings.join(" | ")}`);
      }

      setGlobalNotice({
        type:
          data.warnings && data.warnings.length > 0 ? "warning" : "success",
        text: parts.join(" "),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao excluir publicação.";
      setDeletePostModalState((prev) =>
        prev ? { ...prev, modalError: msg } : prev
      );
      setGlobalNotice({
        type: "error",
        text: msg,
      });
    } finally {
      setDeletingPostId(null);
    }
  }

  function handleDeleteDraft(postId: string) {
    if (!workspace) return;
    const matchedPost = workspace.posts.find((p) => p.id === postId);
    const draftLabel =
      matchedPost?.headline ||
      (studioPreview?.draftPostId === postId
        ? studioPreview.post.headline_arte
        : "") ||
      postId;

    setDeleteConfirmRequest({
      title: "Excluir rascunho permanentemente",
      itemName: draftLabel,
      description:
        "Este rascunho pendente de aprovação será apagado definitivamente e não poderá ser recuperado.",
      confirmCheckboxLabel:
        "Sim, tenho certeza e desejo excluir este rascunho.",
      confirmButtonLabel: "Excluir Rascunho",
      onConfirm: async () => {
        setDeletingPostId(postId);
        setGlobalNotice(null);
        try {
          const res = await fetch("/api/saas/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "delete_draft_post",
              companyId: workspace.company.id,
              postId,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          if (studioPreview?.draftPostId === postId) {
            clearStudioPreviewCache(workspace.company.id);
            setStudioPreview(null);
          }
          await loadState(workspace.company.id);
          setGlobalNotice({
            type: "success",
            text: "Rascunho excluído com sucesso.",
          });
        } catch (err) {
          setGlobalNotice({
            type: "error",
            text:
              err instanceof Error
                ? err.message
                : "Erro ao excluir rascunho.",
          });
        } finally {
          setDeletingPostId(null);
        }
      },
    });
  }

  async function handleApproveDraft(
    postId: string,
    customPreview?: StudioPreviewState
  ) {
    if (!workspace) return;
    setApprovingPostId(postId);
    if (customPreview) setStudioAction("publishing");
    setGlobalNotice(null);
    try {
      const cleanEdited = customPreview
        ? {
          ...customPreview.post,
          beneficios: (customPreview.post.beneficios || [])
            .map((b) => b.trim())
            .filter(Boolean),
        }
        : undefined;
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_draft_post",
          companyId: workspace.company.id,
          postId,
          editedContent: cleanEdited,
          imageUrls: customPreview?.imageUrls,
          storyImageUrls: customPreview?.storyImageUrls,
          publishToStories: customPreview
            ? Boolean(
              studioPublishTargets.ig_stories ||
              studioPublishTargets.fb_stories
            )
            : undefined,
          publishTargets: customPreview ? studioPublishTargets : undefined,
        }),
      });
      const rawBody = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      } catch {
        if (res.status === 504 || /timeout|an error occurred/i.test(rawBody)) {
          throw new Error(
            "O servidor atingiu o tempo limite ao publicar o vídeo. Verifique o Histórico de Posts para conferir os canais já publicados."
          );
        }
        throw new Error(
          `Resposta inválida do servidor (HTTP ${res.status}). Verifique o Histórico de Posts e tente novamente.`
        );
      }
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Erro ao aprovar e publicar rascunho."
        );
      }
      const postObj = data.post as { logs_json?: string[] } | undefined;
      if (Array.isArray(postObj?.logs_json)) {
        setStudioPublishLogs(postObj.logs_json);
      }
      if (customPreview || studioPreview?.draftPostId === postId) {
        clearStudioPreviewCache(workspace.company.id);
        setStudioPreview(null);
        setStudioReturnTab(null);
      }
      await loadState(workspace.company.id);
      setGlobalNotice({
        type: "success",
        text:
          typeof data.message === "string" && (data.demoSimulated || data.simulated)
            ? data.message
            : "Rascunho aprovado e publicado no Instagram e Facebook!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao publicar rascunho.",
      });
    } finally {
      setApprovingPostId(null);
      setStudioAction("idle");
    }
  }

  async function handleRepostNow(post: PostHistoryItem) {
    if (!workspace || isDemoAccount) return;
    setRepostingPostId(post.id);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/cron/gerar-e-postar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: workspace.company.id,
          topicId: post.topic_id || undefined,
          repostSourcePostId: post.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao repostar publicação.");
      }
      await loadState(workspace.company.id);
      setGlobalNotice({
        type: "success",
        text: "Post repostado com sucesso reutilizando o mesmo link do R2 (0 MB)!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao repostar.",
      });
    } finally {
      setRepostingPostId(null);
    }
  }

  async function handleTogglePostRepostBlock(post: PostHistoryItem) {
    if (!workspace || isDemoAccount) return;
    const nextExclude = !post.content_json?.exclude_from_repost;
    setTogglingRepostBlockId(post.id);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_post_repost_block",
          companyId: workspace.company.id,
          postId: post.id,
          exclude: nextExclude,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao atualizar bloqueio de repost.");
      }
      if (data.workspace) {
        setWorkspace(data.workspace);
      } else {
        await loadState(workspace.company.id);
      }
      setGlobalNotice({
        type: "success",
        text: nextExclude
          ? "Post removido do rodízio automático de repostagem."
          : "Post liberado novamente para o rodízio automático de repostagem.",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao atualizar post.",
      });
    } finally {
      setTogglingRepostBlockId(null);
    }
  }

  async function handleTestTopicRepostNow() {
    if (!workspace || !editingTopicId || isDemoAccount) return;
    const savedTopic = workspace.topics.find((t) => t.id === editingTopicId);
    const hasUnsavedRepostChange =
      !savedTopic ||
      (savedTopic.repost_mode || "OFF") !== topicRepostMode ||
      (topicRepostMode === "AFTER_POOL" &&
        ((savedTopic.repost_target_pool ?? 15) !== topicRepostTargetPool ||
          (savedTopic.repost_cycle_reposts ?? 3) !== topicRepostCycleReposts ||
          (savedTopic.repost_cycle_new ?? 0) !== topicRepostCycleNew));
    if (hasUnsavedRepostChange) {
      setGlobalNotice({
        type: "error",
        text: "Clique em 'Salvar Assunto' primeiro para aplicar as alterações de repostagem antes de testar.",
      });
      return;
    }
    setTestingTopicRepost(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/cron/gerar-e-postar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: workspace.company.id,
          topicId: editingTopicId,
          repostTestOnly: true,
        }),
      });
      const data = await res.json();
      await loadState(workspace.company.id);
      if (!res.ok) {
        const errText = String(data.error || "Erro ao testar repostagem.");
        if (/Repostagem pausada: nenhuma m[íi]dia viva/i.test(errText)) {
          setGlobalNotice({
            type: "warning",
            text: "Teste concluído: acervo vazio detectado (0 gastos de IA/R2)! Abra a aba Dashboard para ver o alerta amarelo de repostagem pausada.",
          });
          return;
        }
        throw new Error(errText);
      }
      if (data.skippedNewCreation) {
        setGlobalNotice({
          type: "warning",
          text:
            data.message ||
            "Nenhuma arte nova foi gerada pelo teste (0 gastos de IA/R2).",
        });
        return;
      }
      setGlobalNotice({
        type: "success",
        text: "Rodada de repost executada com sucesso (0 MB no R2)!",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao testar repostagem.",
      });
    } finally {
      setTestingTopicRepost(false);
    }
  }

  async function handleResetTopicPhotoQueue(
    topicId: string,
    reactivate = false
  ) {
    if (!workspace || isDemoAccount) return;
    setResettingPhotoQueueTopicId(topicId);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reset_topic_photos_usage",
          companyId: workspace.company.id,
          topicId,
          reactivate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao zerar fila de fotos.");
      }
      if (data.workspace) {
        setWorkspace(data.workspace);
      } else {
        await loadState(workspace.company.id);
      }
      setGlobalNotice({
        type: "success",
        text: reactivate
          ? `Fila zerada (${data.resetCount || 0} foto(s)) e assunto reativado!`
          : `Contagem zerada para ${data.resetCount || 0} foto(s). A fila recomeçará da primeira imagem.`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Erro ao zerar fila de fotos.",
      });
    } finally {
      setResettingPhotoQueueTopicId(null);
    }
  }

  async function handleAdminSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    if (!admCompName.trim()) {
      setGlobalNotice({
        type: "error",
        text: "Informe o nome da empresa.",
      });
      return;
    }
    const cleanEmail = admCompEmail.trim();
    const cleanPass = admCompPassword.trim();
    if ((cleanEmail && !cleanPass) || (!cleanEmail && cleanPass)) {
      setGlobalNotice({
        type: "error",
        text: "Para definir ou alterar o login da empresa, preencha E-mail e Senha (ou deixe ambos em branco).",
      });
      return;
    }
    setSavingAdminComp(true);
    setGlobalNotice(null);
    try {
      const expiresIso = admCompExpires
        ? new Date(`${admCompExpires}T23:59:59Z`).toISOString()
        : new Date(Date.now() + 30 * 86400_000).toISOString();
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_save_company",
          company: {
            id: admCompId,
            name: admCompName.trim(),
            owner_name: admCompOwner.trim(),
            owner_whatsapp: admCompWhatsapp.trim(),
            admin_email: cleanEmail,
            admin_password: cleanPass,
            plan_id: admCompPlanId,
            status: admCompStatus,
            expires_at: expiresIso,
            extra_storage_mb: Math.max(
              0,
              Math.round(Number(admCompExtraStorageMb) || 0)
            ),
          },
        }),
      });
      const rawText = await res.text();
      let data: {
        company?: { id: string; name: string };
        adminSnapshot?: AdminSnapshot;
        error?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Erro inesperado do servidor (HTTP ${res.status}).`);
      }
      if (!res.ok) throw new Error(data.error || "Erro ao salvar empresa.");
      if (data.adminSnapshot) {
        setAdminSnapshot(data.adminSnapshot);
      }
      if (workspace?.company.id && data.company?.id === workspace.company.id) {
        await loadState(workspace.company.id);
      }
      setAdmCompId(undefined);
      setAdmCompName("");
      setAdmCompOwner("");
      setAdmCompWhatsapp("");
      setAdmCompEmail("");
      setAdmCompPassword("");
      setAdmCompStatus("ACTIVE");
      setAdmCompExtraStorageMb("0");
      setAdmCompPrevExtraStorageMb(0);
      setGlobalNotice({
        type: "success",
        text: `Empresa "${data.company?.name || admCompName}" salva no SaaS!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao salvar empresa.",
      });
    } finally {
      setSavingAdminComp(false);
    }
  }

  async function handleAdminQuickToggleBlock(c: AdminCompanyRow) {
    const nextStatus: CompanyStatus =
      c.status === "ACTIVE" ? "BLOCKED" : "ACTIVE";
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_save_company",
          company: {
            id: c.id,
            name: c.name,
            plan_id: c.plan_id,
            status: nextStatus,
            expires_at: c.expires_at,
          },
        }),
      });
      const rawText = await res.text();
      let data: { adminSnapshot?: AdminSnapshot; error?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Erro inesperado do servidor (HTTP ${res.status}).`);
      }
      if (!res.ok) {
        throw new Error(data.error || "Erro ao alterar status da empresa.");
      }
      if (data.adminSnapshot) setAdminSnapshot(data.adminSnapshot);
      if (workspace?.company.id === c.id) {
        await loadState(c.id);
      }
      setGlobalNotice({
        type: "success",
        text:
          nextStatus === "BLOCKED"
            ? `Empresa "${c.name}" bloqueada.`
            : `Empresa "${c.name}" reativada (Ativo).`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao atualizar status da empresa.",
      });
    }
  }

  async function handleAdminSavePlan(p: Plan): Promise<boolean> {
    setSavingPlanId(p.id || "__new__");
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin_save_plan", plan: p }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGlobalNotice({
          type: "error",
          text: data.error || `Erro ao salvar plano "${p.name}".`,
        });
        return false;
      }
      if (data.adminSnapshot) {
        setAdminSnapshot(data.adminSnapshot);
      }
      if (workspace && workspace.plan.id === p.id && data.plan) {
        setWorkspace((prev) => (prev ? { ...prev, plan: data.plan } : prev));
      }
      setGlobalNotice({
        type: "success",
        text: `Plano "${p.name}" atualizado!`,
      });
      return true;
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Erro ao salvar alterações do plano.",
      });
      return false;
    } finally {
      setSavingPlanId(null);
    }
  }

  async function handleAdminSetReelsEngine() {
    setSavingAdminReels(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_set_reels_engine",
          targetCompanyId: adminReelsTargetCompanyId,
          preference: adminReelsPref,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao salvar motor de Reels.");
      if (data.adminSnapshot) setAdminSnapshot(data.adminSnapshot);
      setGlobalNotice({
        type: "success",
        text:
          adminReelsTargetCompanyId === "ALL"
            ? `Motor de Reels "${adminReelsPref.model}" aplicado em ${data.updatedCount || "todas"} empresa(s)!`
            : `Motor de Reels "${adminReelsPref.model}" salvo para a empresa selecionada!`,
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Erro ao atualizar motor de Reels.",
      });
    } finally {
      setSavingAdminReels(false);
    }
  }

  async function handleSubmitTip(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || !tipMessage.trim()) return;
    setSubmittingTip(true);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_improvement_tip",
          companyId: workspace.company.id,
          message: tipMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao enviar sugestão.");
      if (data.workspace) setWorkspace(data.workspace);
      if (data.adminSnapshot) setAdminSnapshot(data.adminSnapshot);
      setTipMessage("");
      setGlobalNotice({
        type: "success",
        text: "Sua sugestão foi enviada para o painel administrativo! Obrigado por contribuir.",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao enviar sugestão.",
      });
    } finally {
      setSubmittingTip(false);
    }
  }

  async function handleMarkTipsSeen() {
    if (!workspace) return;
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_tips_seen",
          companyId: workspace.company.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.workspace) {
        setWorkspace(data.workspace);
      }
    } catch {
      // Ignora erro silencioso
    }
  }

  async function handleAdminUpdateTipStatus(
    tipId: string,
    nextStatus: "OPEN" | "COMPLETED"
  ) {
    setUpdatingTipId(tipId);
    setGlobalNotice(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin_update_tip_status",
          companyId: workspace?.company.id,
          tipId,
          status: nextStatus,
          adminReply:
            nextStatus === "COMPLETED"
              ? adminTipReplyDrafts[tipId] || ""
              : "",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao atualizar sugestão.");
      if (data.adminSnapshot) setAdminSnapshot(data.adminSnapshot);
      if (data.workspace) setWorkspace(data.workspace);
      setGlobalNotice({
        type: "success",
        text:
          nextStatus === "COMPLETED"
            ? "Sugestão marcada como concluída! O cliente receberá a notificação."
            : "Sugestão reaberta como pendente.",
      });
    } catch (err) {
      setGlobalNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao atualizar sugestão.",
      });
    } finally {
      setUpdatingTipId(null);
    }
  }

  async function handleCopySupportEmail() {
    try {
      await navigator.clipboard?.writeText(SUPPORT_EMAIL);
      setCopiedSupportEmail(true);
      setTimeout(() => setCopiedSupportEmail(false), 1800);
    } catch {
      setCopiedSupportEmail(false);
    }
  }

  if (bootLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 rounded-2xl border border-indigo-100 bg-white/90 px-6 py-4 shadow-lg shadow-indigo-500/10">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <span className="text-sm font-semibold text-slate-700">
            Carregando Social PilotFlow SaaS...
          </span>
        </div>
      </div>
    );
  }

  // ==================== TELA DE LOGIN / CADASTRO / RECUPERAÇÃO ====================
  if (!user || !workspace) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-8 shadow-2xl shadow-indigo-500/10 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <img
              src="/logo-pilotflow.jpg"
              alt="Social PilotFlow SaaS"
              className="h-12 w-12 rounded-2xl border border-slate-200 bg-white object-cover shadow-lg shadow-indigo-500/15"
            />
            <div>
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                Multi-IA &amp; Multi-Empresas
              </span>
              <h1 className="text-xl font-extrabold text-slate-900">
                Social PilotFlow SaaS
              </h1>
            </div>
          </div>

          {/* Navegação Principal da Tela de Acesso */}
          <div className="mt-5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {(
              [
                ["login", "Entrar"],
                ["register", "Criar Conta"],
                ["recovery", "Recuperar Senha"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setAuthScreen(key);
                  setLoginError(null);
                  setAuthFeedback(null);
                }}
                className={`rounded-lg px-1.5 py-2 text-[11px] font-bold leading-tight transition sm:px-2 sm:text-xs ${authScreen === key
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {authFeedback && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              {authFeedback}
            </div>
          )}

          {loginError && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {loginError}
            </div>
          )}

          {pendingConfirmEmail && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                Aguardando confirmação de{" "}
                <strong className="break-all">{pendingConfirmEmail}</strong>.
              </span>
              <button
                type="button"
                disabled={resendingConfirm}
                onClick={() => void handleResendConfirmation()}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {resendingConfirm
                  ? "Reenviando..."
                  : "Reenviar e-mail de confirmação"}
              </button>
            </div>
          )}

          {/* TELA 1: ENTRAR */}
          {authScreen === "login" && (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-indigo-50/70 p-1">
                <button
                  type="button"
                  onClick={() => setLoginMode("credentials")}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${loginMode === "credentials"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600"
                    }`}
                >
                  E-mail e Senha
                </button>
                <button
                  type="button"
                  onClick={() => setLoginMode("cron")}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${loginMode === "cron"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600"
                    }`}
                >
                  Token CRON_SECRET
                </button>
              </div>

              <form key="login-form" onSubmit={handleLogin} className="mt-4 space-y-4">
                {loginMode === "credentials" && (
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      E-mail
                    </label>
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="Digite seu e-mail..."
                      required
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                    />
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      {loginMode === "cron" ? "Token CRON_SECRET" : "Senha"}
                    </label>
                    {loginMode === "credentials" && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthScreen("recovery");
                          setRecoveryEmail(loginEmail);
                          setLoginError(null);
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        Esqueci minha senha
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="login-password"
                      name="password"
                      type={showAuthPassword ? "text" : "password"}
                      autoComplete={
                        loginMode === "cron" ? "off" : "current-password"
                      }
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                      placeholder={
                        loginMode === "cron"
                          ? "Cole seu CRON_SECRET..."
                          : "Digite sua senha..."
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 pr-20 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500 hover:text-slate-800"
                    >
                      {showAuthPassword ? "Ocultar" : "Mostrar"}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:opacity-95 disabled:opacity-60"
                >
                  {authSubmitting ? "Autenticando..." : "Entrar no Painel"}
                </button>
              </form>
            </>
          )}

          {/* TELA 2: CRIAR CONTA (SINCRONIZADA COM SUPABASE AUTH) */}
          {authScreen === "register" && (
            <form
              key="register-form"
              onSubmit={handleRegister}
              autoComplete="off"
              className="mt-4 space-y-3"
            >
              <p className="text-xs text-slate-600">
                Cadastre sua empresa no <strong>Social PilotFlow</strong>.
                Após confirmar seu e-mail, fale com o administrador/suporte para
                ativar o plano escolhido.
              </p>
              <input
                type="text"
                name="register-company-name"
                autoComplete="organization"
                data-lpignore="true"
                data-1p-ignore="true"
                readOnly
                onFocus={(e) => {
                  e.currentTarget.readOnly = false;
                }}
                value={regCompanyName}
                onChange={(e) => setRegCompanyName(e.target.value)}
                placeholder="Nome da Empresa (ex: Loja Vitrine)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  name="register-owner-name"
                  autoComplete="name"
                  data-lpignore="true"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Seu Nome"
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                />
                <input
                  type="text"
                  name="register-whatsapp"
                  autoComplete="tel"
                  data-lpignore="true"
                  value={regWhatsapp}
                  onChange={(e) => setRegWhatsapp(e.target.value)}
                  placeholder="WhatsApp (DDD)"
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                />
              </div>
              <input
                type="email"
                name="register-email"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore="true"
                readOnly
                onFocus={(e) => {
                  e.currentTarget.readOnly = false;
                }}
                required
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="Seu melhor e-mail"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="password"
                name="register-new-password"
                autoComplete="new-password"
                data-lpignore="true"
                data-1p-ignore="true"
                readOnly
                onFocus={(e) => {
                  e.currentTarget.readOnly = false;
                }}
                required
                minLength={6}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Crie uma senha (mín. 6 caracteres)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-500/25 transition hover:opacity-95 disabled:opacity-60"
              >
                {authSubmitting ? "Criando conta..." : "Cadastrar e Entrar"}
              </button>
            </form>
          )}

          {/* TELA 3: RECUPERAR SENHA (E-MAIL SUPABASE OU REDEFINIÇÃO IMEDIATA) */}
          {authScreen === "recovery" && (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-indigo-50/70 p-1">
                <button
                  type="button"
                  onClick={() => setRecoveryMethod("email")}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${recoveryMethod === "email"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600"
                    }`}
                >
                  Enviar Link p/ E-mail
                </button>
                <button
                  type="button"
                  onClick={() => setRecoveryMethod("reset")}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${recoveryMethod === "reset"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600"
                    }`}
                >
                  Definir Nova Senha
                </button>
              </div>

              {recoveryMethod === "email" ? (
                <form onSubmit={handleForgotPassword} className="space-y-3">
                  <p className="text-xs text-slate-600">
                    O <strong>Social PilotFlow</strong> enviará um link seguro
                    para você redefinir sua senha.
                  </p>
                  <input
                    type="email"
                    required
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="E-mail da conta"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-500 py-3 text-sm font-bold text-white shadow-md"
                  >
                    {authSubmitting
                      ? "Enviando..."
                      : "Enviar E-mail de Recuperação"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-3">
                  {!recoveryAccessToken ? (
                    <>
                      <p className="text-xs text-slate-600">
                        Se você é o administrador e ainda não configurou SMTP no
                        painel de e-mail, redefina usando seu{" "}
                        <code>CRON_SECRET</code>:
                      </p>
                      <input
                        type="email"
                        required
                        value={recoveryEmail}
                        onChange={(e) => setRecoveryEmail(e.target.value)}
                        placeholder="E-mail da conta"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                      />
                      <input
                        type="password"
                        required
                        value={recoveryCronSecret}
                        onChange={(e) => setRecoveryCronSecret(e.target.value)}
                        placeholder="Cole o CRON_SECRET para autorizar"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                      />
                    </>
                  ) : (
                    <p className="text-xs font-semibold text-emerald-700">
                      Token de recuperação do e-mail ativo! Escolha sua nova
                      senha abaixo:
                    </p>
                  )}

                  <input
                    type="password"
                    required
                    minLength={6}
                    value={recoveryNewPassword}
                    onChange={(e) => setRecoveryNewPassword(e.target.value)}
                    placeholder="Nova senha (mín. 6 caracteres)"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-700"
                  >
                    {authSubmitting ? "Salvando..." : "Salvar Nova Senha"}
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-[11px] text-slate-500">
            <span>Meu Gestor Digital</span>
            <div className="flex items-center gap-3">
              <Link
                href="/suporte"
                className="font-semibold text-indigo-600 hover:underline"
              >
                Suporte
              </Link>
              <Link
                href="/termos"
                className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline"
              >
                Termos de Serviço
              </Link>
              <Link
                href="/privacidade"
                className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline"
              >
                Política de Privacidade
              </Link>
            </div>
            <span>
              Sistema:{" "}
              <strong className="text-slate-700">
                {databaseMode === "supabase"
                  ? "Nuvem Ativa"
                  : "Modo Demonstração Local"}
              </strong>
            </span>
          </div>
        </div>
      </main>
    );
  }

  const pendingDrafts = workspace.posts.filter(
    (p) => p.status === "PENDING_APPROVAL"
  );
  const unseenCompletedTips = (workspace.tips || []).filter(
    (t) => t.status === "COMPLETED" && !t.client_seen_at
  );
  const openAdminTipsCount = (adminSnapshot?.tips || []).filter(
    (t) => t.status === "OPEN"
  ).length;
  const metaDaysLeft = daysUntil(workspace.integrations.meta_token_expires_at);
  const planDaysLeft = daysUntil(workspace.company.expires_at);

  async function handleApplyAssistantTopicDraft(draft: AssistantTopicDraft) {
    if (!workspace) return;
    const rawCat = draft.category_name.trim() || "Geral";
    const existingCat = (workspace.topic_categories || []).find(
      (c) => normalizeCategoryBasic(c.name) === normalizeCategoryBasic(rawCat)
    );
    let resolvedCategoryName = existingCat?.name || rawCat;

    if (!existingCat) {
      try {
        const res = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "create_topic_category",
            companyId: workspace.company.id,
            name: rawCat,
          }),
        });
        const data = (await res.json()) as {
          category?: TopicCategory;
          categories?: TopicCategory[];
        };
        if (res.ok && data.category?.name) {
          resolvedCategoryName = data.category.name;
          if (Array.isArray(data.categories)) {
            setWorkspace((prev) =>
              prev ? { ...prev, topic_categories: data.categories } : prev
            );
          }
        }
      } catch {
        // Mantém o nome sugerido no campo caso a criação automática falhe
      }
    }

    const baseTitle = draft.title.trim() || "Novo Assunto";
    const normalizedBase = baseTitle
      .replace(/\s*\(Cópia(?:\s+IA)?(?:\s+\d+)?\)\s*$/i, "")
      .trim()
      .toLowerCase();
    const matchedByTitle =
      workspace.topics.find(
        (t) => t.title.trim().toLowerCase() === baseTitle.toLowerCase()
      ) ||
      workspace.topics.find(
        (t) => t.title.trim().toLowerCase() === normalizedBase
      );
    const matchedOpenEditor = editingTopicId
      ? workspace.topics.find((t) => t.id === editingTopicId)
      : undefined;
    const sourceTopicForPhotos = matchedByTitle || matchedOpenEditor || null;
    const sourcePhotosCount = sourceTopicForPhotos
      ? workspace.photos.filter((p) => p.topic_id === sourceTopicForPhotos.id)
          .length
      : 0;

    const existingTitleSet = new Set(
      workspace.topics.map((t) => t.title.trim().toLowerCase())
    );
    let resolvedTitle = baseTitle;
    if (existingTitleSet.has(resolvedTitle.toLowerCase())) {
      resolvedTitle = `${baseTitle} (Cópia IA)`;
      let counter = 2;
      while (existingTitleSet.has(resolvedTitle.toLowerCase())) {
        resolvedTitle = `${baseTitle} (Cópia IA ${counter})`;
        counter += 1;
      }
    }

    setEditingTopicId(null);
    setCopyPhotosFromTopicId(
      sourceTopicForPhotos && sourcePhotosCount > 0
        ? sourceTopicForPhotos.id
        : null
    );
    setTopicCategoryName(resolvedCategoryName);
    setTopicTitle(resolvedTitle);
    setTopicPrompt(draft.prompt_instructions);
    setTopicPrice(draft.offer_price || "");
    setViewScope("client");
    setClientTab("topics");
    focusTopicEditor();
    setGlobalNotice({
      type: "success",
      text:
        resolvedTitle !== baseTitle
          ? `Assunto preenchido como "${resolvedTitle}" (diferenciado do existente) na categoria "${resolvedCategoryName}".${
              sourcePhotosCount > 0
                ? ` Ao salvar, ${sourcePhotosCount} foto(s) do Kit Visual também serão copiadas.`
                : ""
            } Revise os horários e clique em Salvar Assunto.`
          : `Assunto "${resolvedTitle}" preenchido na categoria "${resolvedCategoryName}"!${
              sourcePhotosCount > 0
                ? ` Ao salvar, ${sourcePhotosCount} foto(s) do Kit Visual de "${sourceTopicForPhotos?.title}" também serão copiadas.`
                : ""
            } Revise os horários e clique em Salvar Assunto.`,
    });
  }

  // ==================== INTERFACE LOGADA LUMINOSA ====================
  const hasClientOwnAiKey = Boolean(
    workspace.integrations.has_gemini_key ||
      workspace.integrations.has_openai_key ||
      workspace.integrations.has_anthropic_key
  );
  const hasClientOwnR2 = Boolean(
    workspace.integrations.has_r2_access_key &&
      workspace.integrations.has_r2_secret_key &&
      workspace.integrations.r2_account_id?.trim() &&
      workspace.integrations.r2_bucket_name?.trim() &&
      workspace.integrations.r2_public_url?.trim()
  );
  const hasAnySocialNetworkConnected = Boolean(
    (workspace.integrations.has_meta_token &&
      (workspace.integrations.ig_user_id?.trim() ||
        workspace.integrations.fb_page_id?.trim())) ||
      workspace.integrations.has_tiktok_token
  );
  const isDemoAccount = isDemoCompany(workspace.company.id);
  const maxTopicsInPlan = workspace.plan.max_topics || 15;
  const topicLimitReached = workspace.topics.length >= maxTopicsInPlan;
  const allowCarouselInPlan = workspace.plan.allow_carousel !== false;
  const allowAiPhotoInPlan = workspace.plan.allow_ai_photo !== false;
  const allowMultiAiInPlan = workspace.plan.allow_multi_ai !== false;
  const allowCampaignsInPlan = workspace.plan.allow_campaigns !== false;
  const allowCommentDmInPlan = Boolean(workspace.plan.allow_comment_dm);
  const singleAllowedAiProvider: AIProvider | null = (() => {
    if (allowMultiAiInPlan) return null;
    const pref = workspace.integrations.preferred_text_ai;
    const hasKey = (p: AIProvider) =>
      p === "GEMINI"
        ? Boolean(workspace.integrations.has_gemini_key)
        : p === "OPENAI"
          ? Boolean(workspace.integrations.has_openai_key)
          : Boolean(workspace.integrations.has_anthropic_key);
    if (hasKey(pref)) return pref;
    if (workspace.integrations.has_gemini_key) return "GEMINI";
    if (workspace.integrations.has_openai_key) return "OPENAI";
    if (workspace.integrations.has_anthropic_key) return "CLAUDE";
    return pref || null;
  })();
  const effectiveClientTab: ClientTab =
    (!allowCampaignsInPlan && clientTab === "campaigns") ||
    (!allowCommentDmInPlan &&
      (clientTab === "comments" || clientTab === "comment_automation"))
      ? "dashboard"
      : clientTab;
  const hasAllMandatoryIntegrations =
    hasClientOwnAiKey && hasAnySocialNetworkConnected;
  const canUseDemoOrReady = hasAllMandatoryIntegrations || isDemoAccount;
  const shouldShowOnboardingGate =
    (!isDemoAccount &&
      user.role !== "SUPER_ADMIN" &&
      (!hasClientOwnAiKey || holdingOnboardingGate)) ||
    (user.role === "SUPER_ADMIN" && previewOnboardingGate);

  if (shouldShowOnboardingGate) {
    return (
      <AjudaIAClient
        variant="onboarding_gate"
        companyId={workspace.company.id}
        companyName={workspace.company.name}
        integrations={workspace.integrations}
        messages={assistantMessages}
        setMessages={setAssistantMessages}
        keyValidatedThisSession={keyValidatedInOnboarding}
        isPreviewMode={user.role === "SUPER_ADMIN" && previewOnboardingGate}
        onExitPreview={() => setPreviewOnboardingGate(false)}
        onLogout={handleLogout}
        onKeyActivated={(nextInteg) => {
          setWorkspace((prev) =>
            prev ? { ...prev, integrations: nextInteg } : prev
          );
          syncWorkspaceForms({ ...workspace, integrations: nextInteg });
          setKeyValidatedInOnboarding(true);
        }}
        onStartSystem={() => {
          if (user.role === "SUPER_ADMIN" && previewOnboardingGate) {
            setPreviewOnboardingGate(false);
            return;
          }
          clearStoredAssistantMessages(workspace.company.id, "onboarding");
          const isMetaReady = Boolean(
            workspace.integrations.has_meta_token &&
              (workspace.integrations.ig_user_id?.trim() ||
                workspace.integrations.fb_page_id?.trim())
          );
          const welcomeMsgs = createInitialAssistantMessages(
            workspace.company.name,
            true,
            isMetaReady
          );
          saveStoredAssistantMessages(workspace.company.id, "system", welcomeMsgs);
          saveStoredAssistantOpen(workspace.company.id, true);
          setAssistantMessages(welcomeMsgs);
          setHoldingOnboardingGate(false);
          setClientTab("dashboard");
          setAssistantOpen(true);
        }}
      />
    );
  }

  const isCompanySingleHeaderNav =
    user.role !== "SUPER_ADMIN" && viewScope === "client";

  function renderClientDesktopNav(compact: boolean) {
    const baseItems: Array<[ClientTab, string]> = compact
      ? [
          ["dashboard", "Dashboard"],
          ["topics", "Assuntos"],
          ["studio", "Estúdio"],
          ["history", "Histórico"],
          ["campaigns", "Campanhas"],
          ["comments", "Comentários"],
        ]
      : [
          ["dashboard", "Dashboard"],
          ["topics", "Assuntos & Produtos"],
          ["studio", "Estúdio Manual"],
          ["history", "Histórico de Posts"],
          ["campaigns", "Campanhas"],
          ["comments", "Comentários"],
        ];
    const items = baseItems.filter(([k]) => {
      if (k === "campaigns") return allowCampaignsInPlan;
      if (k === "comments") return allowCommentDmInPlan;
      return true;
    });

    return (
      <nav
        aria-label="Navegação principal desktop"
        className={`flex items-center justify-center ${
          compact ? "gap-1.5" : "flex-wrap gap-2"
        }`}
      >
        {items.map(([tabKey, label]) => {
          const active = effectiveClientTab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => {
                setConfigMenuOpen(false);
                if (tabKey === "comments" && workspace?.company?.id) {
                  markCommentsSeen(workspace.company.id);
                }
                if (clientTab !== tabKey && typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
                setClientTab(tabKey);
              }}
              className={`shrink-0 whitespace-nowrap rounded-xl font-bold transition ${
                compact
                  ? "px-3 py-1.5 text-xs"
                  : "px-3.5 py-2 text-xs sm:px-4 sm:py-2"
              } ${
                active
                  ? "bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 text-white shadow-md shadow-indigo-500/20"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {label}
              {tabKey === "dashboard" && pendingDrafts.length > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-900">
                  {pendingDrafts.length}
                </span>
              )}
              {tabKey === "comments" && unreadCommentsCount > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-900">
                  {unreadCommentsCount > 99 ? "99+" : unreadCommentsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip pb-36 sm:pb-16">
      {/* Barra Superior Glass */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
        <div
          className={`mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 md:px-8 ${
            isCompanySingleHeaderNav ? "lg:flex-nowrap lg:gap-3" : ""
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-3 ${
              isCompanySingleHeaderNav ? "lg:max-w-[260px] lg:shrink-0" : ""
            }`}
          >
            <img
              src="/logo-pilotflow.jpg"
              alt="Social PilotFlow SaaS"
              className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white object-cover shadow-sm"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-extrabold text-slate-900">
                  Social PilotFlow SaaS
                </span>
                {user.role === "SUPER_ADMIN" && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${databaseMode === "supabase"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                      }`}
                  >
                    {databaseMode === "supabase"
                      ? "Supabase Ativo"
                      : "Memória (Falta Supabase)"}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500">
                Empresa ativa:{" "}
                <strong className="text-indigo-700">
                  {workspace.company.name}
                </strong>{" "}
                • Plano {workspace.plan.name}
              </p>
            </div>
          </div>

          {isCompanySingleHeaderNav && (
            <div className="hidden min-w-0 flex-1 justify-center lg:flex">
              {renderClientDesktopNav(true)}
            </div>
          )}

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5 lg:shrink-0">
            {user.role === "SUPER_ADMIN" && adminSnapshot && (
              <>
                <select
                  value={workspace.company.id}
                  onChange={(e) => handleSwitchCompany(e.target.value)}
                  className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 sm:w-auto sm:max-w-xs"
                  title="Trocar empresa ativa (Impersonate)"
                >
                  {adminSnapshot.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      Empresa: {c.name} ({c.status})
                    </option>
                  ))}
                </select>

                <div className="flex rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setViewScope("client")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewScope === "client"
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600"
                      }`}
                  >
                    Painel
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewScope("admin")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${viewScope === "admin"
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                      : "text-slate-600"
                      }`}
                  >
                    Admin
                  </button>
                </div>
              </>
            )}

            <div ref={configMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={configMenuOpen}
                aria-haspopup="menu"
                onClick={() => setConfigMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  viewScope === "client" &&
                  (clientTab === "brand" ||
                    clientTab === "integrations" ||
                    clientTab === "comment_automation" ||
                    clientTab === "storage" ||
                    clientTab === "support")
                    ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>Configurações</span>
                {unseenCompletedTips.length > 0 && (
                  <span className="rounded-full bg-emerald-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                    {unseenCompletedTips.length}
                  </span>
                )}
                <span className="text-[10px] opacity-80">
                  {configMenuOpen ? "▲" : "▾"}
                </span>
              </button>

              {configMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] space-y-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl sm:left-auto sm:right-0"
                >
                  {(
                    (
                      [
                        ["brand", "Identidade Visual"],
                        ["integrations", "Integrações"],
                        ["storage", "Armazenamento"],
                        ["comment_automation", "Auto-DM (Comentários)"],
                        ["support", "Suporte"],
                      ] as Array<[ClientTab, string]>
                    ).filter(([menuKey]) =>
                      menuKey === "comment_automation"
                        ? allowCommentDmInPlan
                        : true
                    )
                  ).map(([menuKey, menuLabel]) => {
                    const active =
                      viewScope === "client" && clientTab === menuKey;
                    return (
                      <button
                        key={menuKey}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setViewScope("client");
                          setClientTab(menuKey);
                          setConfigMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition ${
                          active
                            ? "bg-indigo-50 text-indigo-700"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span>{menuLabel}</span>
                        {menuKey === "support" &&
                          unseenCompletedTips.length > 0 && (
                            <span className="rounded-full bg-emerald-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                              {unseenCompletedTips.length}
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Sair
            </button>
          </div>
        </div>

        {(viewScope === "client" ||
          (viewScope === "admin" &&
            user.role === "SUPER_ADMIN" &&
            adminSnapshot)) && (
          <div
            className={`hidden border-t border-slate-200/70 bg-slate-50/70 sm:block ${
              isCompanySingleHeaderNav ? "lg:hidden" : ""
            }`}
          >
            <div className="mx-auto max-w-7xl px-4 py-2 md:px-8">
              {viewScope === "client" ? (
                renderClientDesktopNav(false)
              ) : (
                <nav
                  aria-label="Navegação administrativa desktop"
                  className="flex flex-wrap items-center justify-center gap-2"
                >
                  {(
                    [
                      ["overview", "Dashboard Executivo SaaS"],
                      ["companies", "Empresas Clientes"],
                      ["plans", "Planos & Limites"],
                      ["tips", "Sugestões & Melhorias"],
                      ["audit", "Auditoria & Logs Globais"],
                    ] as Array<[AdminTab, string]>
                  ).map(([tabKey, label], idx) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => {
                        if (
                          adminTab !== tabKey &&
                          typeof window !== "undefined"
                        ) {
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }
                        setAdminTab(tabKey);
                      }}
                      className={`${idx === 4 ? "col-span-2 sm:col-span-1" : ""} rounded-xl px-3 py-2 text-center text-[11px] font-bold leading-snug transition sm:shrink-0 sm:whitespace-nowrap sm:px-4 sm:py-2 sm:text-xs ${
                        adminTab === tabKey
                          ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/20"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                      {tabKey === "tips" && openAdminTipsCount > 0 && (
                        <span className="ml-2 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] text-slate-900">
                          {openAdminTipsCount}
                        </span>
                      )}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPreviewOnboardingGate(true)}
                    className="rounded-xl border border-cyan-200 bg-cyan-50 px-3.5 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-100"
                  >
                    Prévia Tela Inicial (Ajuda IA)
                  </button>
                </nav>
              )}
            </div>
          </div>
        )}
      </header>

      {viewScope === "client" &&
        !isDemoAccount &&
        storageSummary &&
        storageSummary.mode === "platform" &&
        storageSummary.warning95 && (
          <div className="w-full bg-rose-600 text-white shadow-sm">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs md:px-8">
              <p className="font-bold">
                {storageSummary.overLimit
                  ? `Armazenamento cheio (${(storageSummary.usedBytes / 1_000_000).toFixed(1)} MB / ${storageSummary.totalLimitMb} MB — ${storageSummary.percentUsed}%): novos uploads e gerações estão bloqueados.`
                  : `Atenção: seu armazenamento atingiu ${storageSummary.percentUsed}% (${(storageSummary.usedBytes / 1_000_000).toFixed(1)} MB de ${storageSummary.totalLimitMb} MB).`}{" "}
                <span className="font-normal opacity-95">
                  Espaço adicional: R${" "}
                  {storageSummary.extraPricePerGbBrl.toFixed(2).replace(".", ",")}/GB.
                </span>
              </p>
              <button
                type="button"
                onClick={() => setClientTab("storage")}
                className="shrink-0 rounded-lg bg-white px-3 py-1 text-[11px] font-extrabold text-rose-700 hover:bg-rose-50"
              >
                Gerenciar Armazenamento →
              </button>
            </div>
          </div>
        )}

      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 pt-6 md:px-8">
        {isDemoAccount && (
          <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-violet-50 to-cyan-50 p-4 text-xs text-indigo-950 shadow-sm">
            <strong>Vitrine Demonstração ({workspace.company.name}):</strong>{" "}
            explore livremente Assuntos, Histórico, Campanhas e simule gerações no Estúdio{" "}
            <strong>sem custo de IA ou R2</strong>. Alterações em senhas, integrações e exclusões ficam protegidas nesta conta modelo.
          </div>
        )}

        {databaseMode === "memory" && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 shadow-sm">
            <strong>Modo Demonstração:</strong> As variáveis{" "}
            <code>SUPABASE_URL</code> e <code>SUPABASE_SERVICE_ROLE_KEY</code>{" "}
            ainda não foram configuradas no ambiente. Você já pode testar todas
            as telas; assim que rodar o arquivo{" "}
            <code>supabase/schema.sql</code> no Supabase e adicionar essas duas
            variáveis, todos os dados ficam persistidos permanentemente no seu
            banco gratuito!
          </div>
        )}

        <FloatingNoticeToast
          items={globalNotice ? [globalNotice] : []}
          onDismiss={() => setGlobalNotice(null)}
        />

        {/* ==================== VISÃO SUPER ADMIN ==================== */}
        {viewScope === "admin" && user.role === "SUPER_ADMIN" && adminSnapshot && (
          <div className="space-y-6">
            {adminTab === "overview" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      MRR Estimado (Ativas)
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-emerald-600">
                      R$ {adminSnapshot.metrics.mrr_brl.toFixed(2).replace(".", ",")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {adminSnapshot.metrics.active_companies} empresas pagantes
                    </p>
                    {(adminSnapshot.metrics.mrr_extra_storage_brl || 0) > 0 && (
                      <p className="mt-1 text-[11px] font-semibold text-slate-600">
                        Planos: R${" "}
                        {(adminSnapshot.metrics.mrr_plan_brl ?? adminSnapshot.metrics.mrr_brl)
                          .toFixed(2)
                          .replace(".", ",")}{" "}
                        + Adicional nuvem: R${" "}
                        {(adminSnapshot.metrics.mrr_extra_storage_brl || 0)
                          .toFixed(2)
                          .replace(".", ",")}
                      </p>
                    )}
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Total de Empresas
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-indigo-600">
                      {adminSnapshot.metrics.total_companies}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {adminSnapshot.metrics.active_companies} ativas •{" "}
                      {adminSnapshot.metrics.blocked_or_due} bloqueadas/pendentes
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Posts Publicados (Mês)
                    </p>
                    <p className="mt-2 text-3xl font-extrabold text-cyan-600">
                      {adminSnapshot.metrics.total_posts_month}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Mídias 100% no Cloudflare R2
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Infraestrutura &amp; Reels
                    </p>
                    <p className="mt-2 text-xl font-extrabold text-slate-900">
                      {databaseMode === "supabase"
                        ? "Supabase + R2 OK"
                        : "Aguardando Supabase"}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <span>Worker Cloud Run (Reels):</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${adminSnapshot.reels_renderer_ready
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                          }`}
                      >
                        {adminSnapshot.reels_renderer_ready
                          ? "Conectado"
                          : "Aguardando REELS_RENDER_WORKER_URL"}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="space-y-4 rounded-2xl border border-purple-200/80 bg-white p-4 shadow-sm sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex rounded-full bg-purple-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-purple-800">
                          Exclusivo Super Admin
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setShowAdminReelsGuide((prev) => !prev)
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-[10px] font-bold text-purple-800 transition hover:bg-purple-100"
                        >
                          {showAdminReelsGuide
                            ? "✕ Fechar Guia Completo"
                            : "📖 Abrir Guia Completo (docs/guia-reels-cloud-run.md)"}
                        </button>
                      </div>
                      <h2 className="mt-1.5 text-base font-extrabold text-slate-900">
                        Motor de Vídeo &amp; Reels (Cloud Run FFmpeg + IA)
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Defina qual motor de vídeo é usado para gerar Reels nas
                        empresas. Os clientes apenas marcam &ldquo;Reel (Vídeo)&rdquo; no
                        painel, sem acesso a essa configuração técnica.
                      </p>
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                      <select
                        value={adminReelsTargetCompanyId}
                        onChange={(e) => {
                          const nextTarget = e.target.value;
                          setAdminReelsTargetCompanyId(nextTarget);
                          if (nextTarget !== "ALL") {
                            const matched = adminSnapshot.companies.find(
                              (c) => c.id === nextTarget
                            );
                            const existingPref =
                              matched?.integrations?.ai_service_preferences
                                ?.reels_video;
                            if (existingPref) {
                              setAdminReelsPref(existingPref);
                            }
                          }
                        }}
                        aria-label="Selecionar escopo de empresas para Motor de Reels"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
                      >
                        <option value="ALL">
                          Todas as Empresas ({adminSnapshot.companies.length})
                        </option>
                        {adminSnapshot.companies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (
                            {c.integrations?.ai_service_preferences?.reels_video
                              ?.model || "motion-gemini-flash"}
                            )
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={savingAdminReels}
                        onClick={() => void handleAdminSetReelsEngine()}
                        className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-purple-700 disabled:opacity-60"
                      >
                        {savingAdminReels
                          ? "Aplicando..."
                          : "Aplicar Motor de Reels"}
                      </button>
                    </div>
                  </div>

                  <AIServiceSelectorCard
                    definition={getServiceDefinition("reels_video")}
                    value={adminReelsPref}
                    keyAvailability={{
                      gemini: true,
                      openai: true,
                      claude: false,
                    }}
                    onChange={(nextPref) => setAdminReelsPref(nextPref)}
                    onRestoreDefault={() =>
                      setAdminReelsPref(
                        getServiceDefinition("reels_video").defaultPreference
                      )
                    }
                  />

                  {showAdminReelsGuide && (
                    <div
                      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
                      role="dialog"
                      aria-modal="true"
                      aria-label="Guia de Ativação e Uso — Vídeo & Reels"
                      onClick={() => setShowAdminReelsGuide(false)}
                    >
                      <div
                        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-purple-200 bg-white p-5 shadow-2xl sm:p-7"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="sticky top-0 z-10 -mx-5 -mt-5 mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-5 py-3.5 backdrop-blur-xs sm:-mx-7 sm:-mt-7 sm:px-7">
                          <div>
                            <span className="inline-flex rounded bg-purple-100 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-800">
                              docs/guia-reels-cloud-run.md
                            </span>
                            <h3 className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
                              Guia de Ativação e Uso — Vídeo &amp; Reels (Cloud
                              Run FFmpeg + R2)
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowAdminReelsGuide(false)}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                          >
                            ✕ Fechar
                          </button>
                        </div>

                        <div className="space-y-6 text-xs leading-relaxed text-slate-700">
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <p className="font-semibold text-slate-800">
                              Este guia cobre as duas etapas para habilitar{" "}
                              <strong>Instagram Reels</strong> e{" "}
                              <strong>Facebook Reels</strong> no{" "}
                              <strong>Social PilotFlow</strong>:
                            </p>
                            <ol className="mt-2 list-decimal space-y-1 pl-5 font-semibold text-slate-900">
                              <li>
                                Ativação da infraestrutura (feita uma única vez
                                pelo administrador do SaaS)
                              </li>
                              <li>
                                Uso no dia a dia pelo cliente dentro do painel
                              </li>
                            </ol>
                          </div>

                          <div className="space-y-4">
                            <h4 className="border-b border-purple-200 pb-1.5 text-sm font-extrabold text-purple-950">
                              Parte 1 — Ativação em Produção (Administrador /
                              Dono do SaaS)
                            </h4>

                            <div className="space-y-1.5">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                1.1. Precisa instalar Docker no computador?
                              </h5>
                              <p>
                                <strong>Não.</strong> O aviso do VS Code
                                sugerindo instalar a extensão <em>Docker</em>{" "}
                                aparece apenas porque o repositório contém{" "}
                                <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                  workers/reels-renderer/Dockerfile
                                </code>
                                . Como o build da imagem é executado na nuvem
                                pelo <strong>Google Cloud Build</strong> (
                                <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                  gcloud run deploy --source .
                                </code>
                                ), você não precisa instalar Docker Desktop nem
                                a extensão do VS Code.
                              </p>
                            </div>

                            <div className="space-y-2">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                1.2. Deploy do Worker no Google Cloud Run
                              </h5>
                              <p>
                                Pré-requisitos: conta Google Cloud com projeto
                                criado, faturamento (Billing) ativo e{" "}
                                <a
                                  href="https://cloud.google.com/sdk/docs/install"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-bold text-indigo-600 underline"
                                >
                                  Google Cloud CLI (gcloud)
                                </a>{" "}
                                instalada.
                              </p>
                              <p className="text-[11px] italic text-slate-500">
                                Os comandos abaixo usam 1 linha por comando para
                                funcionar direto tanto no Prompt de Comando /
                                Google Cloud SDK Shell (CMD) quanto no
                                PowerShell:
                              </p>
                              <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 text-[11px] leading-relaxed text-emerald-300">
{`# 1. Login e seleção do projeto GCP
gcloud auth login
gcloud config set project SEU_PROJETO_GCP

# 2. Habilitar APIs necessárias (uma única vez)
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# 3. Gerar chave secreta forte via Node.js (copie o código gerado como SUA_CHAVE_SECRETA)
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"

# 4. Entrar na pasta do worker e fazer deploy
cd /d workers\\reels-renderer
gcloud run deploy pilotflow-reels-worker --source . --project SEU_PROJETO_GCP --region southamerica-east1 --allow-unauthenticated --memory 2Gi --cpu 2 --timeout 180 --set-env-vars REELS_RENDER_WORKER_SECRET="SUA_CHAVE_SECRETA"`}
                              </pre>
                              <p>
                                Teste acessando no navegador{" "}
                                <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                  https://SUA-URL-DO-CLOUD-RUN/health
                                </code>{" "}
                                — o retorno esperado é:
                              </p>
                              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] text-amber-300">
{`{"ok":true,"service":"pilotflow-reels-renderer"}`}
                              </pre>
                            </div>

                            <div className="space-y-2">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                1.3. (Opcional) Trilhas Sonoras MP3 no
                                Cloudflare R2
                              </h5>
                              <p>
                                Para que as opções <strong>Energético</strong>,{" "}
                                <strong>Calmo</strong> e{" "}
                                <strong>Corporativo</strong> tenham música de
                                fundo automática (o FFmpeg faz loop e{" "}
                                <em>fade-out</em> automático):
                              </p>
                              <ol className="list-decimal space-y-1 pl-5">
                                <li>
                                  Baixe 3 músicas instrumentais{" "}
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    .mp3
                                  </code>{" "}
                                  livres de direitos autorais (
                                  <em>royalty-free</em>, 15s–60s).
                                </li>
                                <li>
                                  Envie para o seu bucket público no{" "}
                                  <strong>Cloudflare R2</strong> em uma pasta{" "}
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    audio/
                                  </code>
                                  :
                                  <ul className="mt-1 list-disc pl-5 font-mono text-[11px] text-slate-800">
                                    <li>audio/energetic.mp3</li>
                                    <li>audio/calm.mp3</li>
                                    <li>audio/corporate.mp3</li>
                                  </ul>
                                </li>
                                <li>
                                  Confirme que as URLs públicas (
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    https://pub-xxxx.r2.dev/audio/...
                                  </code>
                                  ) abrem diretamente no navegador sem exigir
                                  login.
                                </li>
                              </ol>
                            </div>

                            <div className="space-y-2">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                1.4. Variáveis de Ambiente na Vercel
                              </h5>
                              <p>
                                Em{" "}
                                <strong>
                                  Vercel -&gt; Projeto -&gt; Settings -&gt;
                                  Environment Variables
                                </strong>
                                , cadastre:
                              </p>
                              <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 text-[11px] leading-relaxed text-cyan-300">
{`# Obrigatórias
REELS_RENDER_WORKER_URL=https://pilotflow-reels-worker-xxxx.a.run.app
REELS_RENDER_WORKER_SECRET=SUA_CHAVE_SECRETA

# Opcionais (trilhas automáticas por estilo no R2)
REELS_AUDIO_ENERGETIC_URL=https://pub-SEU_BUCKET.r2.dev/audio/energetic.mp3
REELS_AUDIO_CALM_URL=https://pub-SEU_BUCKET.r2.dev/audio/calm.mp3
REELS_AUDIO_CORPORATE_URL=https://pub-SEU_BUCKET.r2.dev/audio/corporate.mp3`}
                              </pre>
                              <p>
                                Depois faça{" "}
                                <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                  git push
                                </code>{" "}
                                para a{" "}
                                <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                  main
                                </code>{" "}
                                (ou <strong>Redeploy</strong> na Vercel) e
                                valide na aba <strong>Visão Geral</strong> do{" "}
                                <strong>Super Admin</strong> se aparece:{" "}
                                <strong className="text-emerald-700">
                                  Worker Cloud Run (Reels): Conectado
                                </strong>
                                .
                              </p>
                            </div>
                          </div>

                          <div className="space-y-3 border-t border-slate-200 pt-4">
                            <h4 className="border-b border-purple-200 pb-1.5 text-sm font-extrabold text-purple-950">
                              Parte 2 — Controle Exclusivo do Super Admin + Uso
                              pelo Cliente
                            </h4>

                            <div className="space-y-1">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                Para o Super Admin:
                              </h5>
                              <p>
                                Em{" "}
                                <strong>
                                  Painel Super Admin → Visão Geral → Motor de
                                  Vídeo &amp; Reels (Exclusivo Super Admin)
                                </strong>
                                , você escolhe para todas as empresas (ou por
                                empresa) entre{" "}
                                <strong>Motion Reels Econômico</strong> ou{" "}
                                <strong>Google Veo</strong>. Os clientes não
                                enxergam nem alteram esse motor técnico.
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <h5 className="text-xs font-extrabold text-slate-900">
                                Para o Cliente no Painel:
                              </h5>
                              <ol className="list-decimal space-y-1.5 pl-5">
                                <li>
                                  <strong>
                                    Confirmar conexões (Aba Integrações):
                                  </strong>{" "}
                                  basta ter <strong>Meta Graph API</strong> (
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    META_ACCESS_TOKEN
                                  </code>
                                  ,{" "}
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    IG_USER_ID
                                  </code>
                                  ,{" "}
                                  <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                    FB_PAGE_ID
                                  </code>
                                  ) e <strong>Cloudflare R2</strong> salvos.
                                </li>
                                <li>
                                  <strong>
                                    Criar um Reel avulso (Estúdio Manual) ou
                                    recorrente (Assuntos &amp; Agenda):
                                  </strong>
                                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                                    <li>
                                      Em{" "}
                                      <strong>
                                        Redes Sociais &amp; Locais de Publicação
                                      </strong>
                                      , marque{" "}
                                      <strong>
                                        Reel (Vídeo) (MP4 9:16)
                                      </strong>{" "}
                                      no Instagram e/ou Facebook.
                                    </li>
                                    <li>
                                      Escolha a{" "}
                                      <strong>Trilha Sonora Automática</strong>{" "}
                                      (<em>Energético</em>,{" "}
                                      <em>Corporativo</em>, <em>Calmo</em> ou{" "}
                                      <em>Sem áudio</em>).
                                    </li>
                                  </ul>
                                </li>
                                <li>
                                  <strong>Visualizar e Publicar:</strong>
                                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                                    <li>
                                      No Estúdio Manual, clique em{" "}
                                      <strong>Gerar Prévia</strong> para
                                      assistir ao vídeo MP4{" "}
                                      <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                        1080×1920
                                      </code>{" "}
                                      diretamente no player (com botão para
                                      download) e depois clique em{" "}
                                      <strong>Publicar Agora</strong>.
                                    </li>
                                    <li>
                                      Posts já publicados ficam com link de
                                      playback/download no{" "}
                                      <strong>Histórico</strong> (
                                      <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">
                                        ▶ Assistir / Baixar Reels MP4
                                      </code>
                                      ).
                                    </li>
                                  </ul>
                                </li>
                              </ol>
                            </div>
                          </div>
                        </div>

                        <div className="mt-6 flex justify-end border-t border-slate-200 pt-4">
                          <button
                            type="button"
                            onClick={() => setShowAdminReelsGuide(false)}
                            className="rounded-xl bg-purple-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-purple-700"
                          >
                            Fechar Guia
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Saúde Rápida das Empresas
                  </h2>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-2 pb-2 first:pl-0">Empresa</th>
                          <th className="px-2 pb-2">Plano</th>
                          <th className="px-2 pb-2 whitespace-nowrap">Uso Mês</th>
                          <th className="px-2 pb-2 whitespace-nowrap">Assuntos</th>
                          <th className="px-2 pb-2 whitespace-nowrap">Vencimento</th>
                          <th className="px-2 pb-2">Status</th>
                          <th className="px-2 pb-2 pr-0 text-right">Acesso</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {adminSnapshot.companies.map((c) => (
                          <tr key={c.id}>
                            <td className="py-3 pr-2 font-bold text-slate-900">
                              {c.name}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              {c.plan_name}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              {c.posts_used_month}/{c.plan_limit}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              {c.topics_count}/
                              {(c.plan_max_topics ?? 15) >= 999
                                ? "∞"
                                : c.plan_max_topics ?? 15}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              {new Date(c.expires_at).toLocaleDateString(
                                "pt-BR"
                              )}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === "ACTIVE"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : c.status === "PAST_DUE"
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-rose-50 text-rose-700"
                                  }`}
                              >
                                {c.status === "ACTIVE"
                                  ? "Ativo"
                                  : c.status === "PAST_DUE"
                                    ? "Em Atraso"
                                    : c.status === "TRIAL"
                                      ? "Pendente"
                                      : "Bloqueado"}
                              </span>
                            </td>
                            <td className="py-3 pl-2 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleSwitchCompany(c.id)}
                                className="rounded-lg bg-indigo-50 px-3 py-1 font-bold text-indigo-700 hover:bg-indigo-100"
                              >
                                Entrar no Painel
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {adminTab === "companies" && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleAdminSaveCompany}
                  autoComplete="off"
                  className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      {admCompId ? "Editar Empresa" : "Cadastrar Nova Empresa"}
                    </h2>
                    {admCompId && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdmCompId(undefined);
                          setAdmCompName("");
                          setAdmCompOwner("");
                          setAdmCompWhatsapp("");
                          setAdmCompEmail("");
                          setAdmCompPassword("");
                          setAdmCompStatus("ACTIVE");
                          setAdmCompExtraStorageMb("0");
                          setAdmCompPrevExtraStorageMb(0);
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                  <input
                    placeholder="Nome da Empresa (ex: Loja Bella)"
                    value={admCompName}
                    onChange={(e) => setAdmCompName(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                  <input
                    placeholder="Nome do Responsável"
                    value={admCompOwner}
                    onChange={(e) => setAdmCompOwner(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                  <input
                    placeholder="WhatsApp (com DDD)"
                    value={admCompWhatsapp}
                    onChange={(e) => setAdmCompWhatsapp(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={admCompPlanId}
                      onChange={(e) => setAdmCompPlanId(e.target.value)}
                      className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold outline-none focus:border-indigo-500"
                    >
                      {adminSnapshot.plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (R${p.price_brl})
                        </option>
                      ))}
                    </select>
                    <select
                      value={admCompStatus}
                      onChange={(e) =>
                        setAdmCompStatus(e.target.value as CompanyStatus)
                      }
                      className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold outline-none focus:border-indigo-500"
                    >
                      <option value="ACTIVE">Ativo</option>
                      <option value="PAST_DUE">Em Atraso</option>
                      <option value="BLOCKED">Bloqueado</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600">
                      Data de Vencimento
                    </label>
                    <input
                      type="date"
                      value={admCompExpires}
                      onChange={(e) => setAdmCompExpires(e.target.value)}
                      required
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600">
                      Espaço Extra Contratado (MB)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={admCompExtraStorageMb}
                      onChange={(e) => setAdmCompExtraStorageMb(e.target.value)}
                      placeholder="0"
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(
                        [
                          [0, "0"],
                          [500, "+500 MB (0,5 GB)"],
                          [1000, "+1 GB (1000)"],
                          [2000, "+2 GB (2000)"],
                          [5000, "+5 GB (5000)"],
                        ] as const
                      ).map(([mb, label]) => (
                        <button
                          key={mb}
                          type="button"
                          onClick={() => setAdmCompExtraStorageMb(String(mb))}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                            Number(admCompExtraStorageMb || 0) === mb
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {(() => {
                      const selPlan = adminSnapshot.plans.find(
                        (p) => p.id === admCompPlanId
                      );
                      const planVal = Number(selPlan?.price_brl || 0);
                      const extraMb = Math.max(
                        0,
                        Math.round(Number(admCompExtraStorageMb) || 0)
                      );
                      const pricePerGb = Math.max(
                        0,
                        Number(selPlan?.extra_storage_price_per_gb_brl ?? 9.9)
                      );
                      const billing = calculateExtraStorageBilling({
                        extraStorageMb: extraMb,
                        previousExtraStorageMb: admCompId
                          ? admCompPrevExtraStorageMb
                          : undefined,
                        pricePerGbBrl: pricePerGb,
                        expiresAt: admCompExpires,
                      });
                      const extraVal = billing.extraMonthlyBrl;
                      const totalVal = Number((planVal + extraVal).toFixed(2));
                      const totalFirstMonthVal = billing.isProrated
                        ? Number(
                            (planVal + billing.proratedFirstMonthBrl).toFixed(2)
                          )
                        : totalVal;
                      const dueLabel = admCompExpires
                        ? admCompExpires.split("-").reverse().join("/")
                        : "—";
                      const formatMbLabel = (mb: number) =>
                        mb >= 1000
                          ? `${(mb / 1000).toFixed(mb % 1000 === 0 ? 0 : 1).replace(".", ",")} GB`
                          : `${mb} MB`;
                      const fmtBrl = (v: number) =>
                        Number(v || 0).toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        });
                      return extraMb > 0 && billing.isProrated ? (
                        <div className="mt-2 space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5 text-[11px] text-slate-700">
                          <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/80 p-2">
                            <p className="text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
                              1º Vencimento (proporcional —{" "}
                              {billing.proratedDays} dias até {dueLabel})
                            </p>
                            <div className="flex items-center justify-between gap-2">
                              <span>Plano ({selPlan?.name || "—"}):</span>
                              <strong className="shrink-0 text-slate-900">
                                R$ {fmtBrl(planVal)}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-amber-900">
                                Adicional proporcional ({billing.proratedDays}d):
                              </span>
                              <strong className="shrink-0 text-amber-950">
                                R$ {fmtBrl(billing.proratedFirstMonthBrl)}
                              </strong>
                            </div>
                            {admCompPrevExtraStorageMb > 0 &&
                              billing.deltaExtraMb > 0 && (
                                <div className="flex items-center justify-between gap-2 border-t border-amber-200/70 pt-1 text-[10px] text-amber-800">
                                  <span>
                                    Só diferença do aumento (+
                                    {formatMbLabel(billing.deltaExtraMb)}):
                                  </span>
                                  <strong className="shrink-0 text-amber-950">
                                    R$ {fmtBrl(billing.proratedDeltaBrl)}
                                  </strong>
                                </div>
                              )}
                            <div className="flex items-center justify-between gap-2 border-t border-amber-200 pt-1 text-xs">
                              <span className="font-extrabold text-amber-950">
                                Total 1º vencimento:
                              </span>
                              <span className="shrink-0 font-extrabold text-emerald-700">
                                R$ {fmtBrl(totalFirstMonthVal)}{" "}
                                <span className="text-[10px] font-semibold text-slate-500">
                                  • Venc.: {dueLabel}
                                </span>
                              </span>
                            </div>
                          </div>

                          <div className="space-y-0.5 px-1 text-[10px] text-slate-600">
                            <p className="font-extrabold uppercase tracking-wide text-indigo-900">
                              Próximos meses (renovação cheia)
                            </p>
                            <p>
                              Plano R$ {fmtBrl(planVal)} + Adicional (
                              {formatMbLabel(extraMb)}) R$ {fmtBrl(extraVal)} ={" "}
                              <strong className="text-slate-900">
                                R$ {fmtBrl(totalVal)}/mês
                              </strong>
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 space-y-1 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5 text-[11px] text-slate-700">
                          <div className="flex items-center justify-between">
                            <span>Plano ({selPlan?.name || "—"}):</span>
                            <strong className="text-slate-900">
                              R$ {fmtBrl(planVal)}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Adicional ({formatMbLabel(extraMb)}):</span>
                            <strong
                              className={
                                extraVal > 0 ? "text-cyan-800" : "text-slate-500"
                              }
                            >
                              R$ {fmtBrl(extraVal)}
                            </strong>
                          </div>
                          {extraMb > 0 && (
                            <p className="text-[10px] text-amber-800">
                              {billing.daysUntilDue >= 30
                                ? `Vence em ${billing.daysUntilDue} dias — aplica valor cheio.`
                                : "Plano já vencido ou vence hoje — aplica valor cheio."}
                            </p>
                          )}
                          <div className="flex items-center justify-between border-t border-indigo-200/70 pt-1 text-xs">
                            <span className="font-extrabold text-indigo-950">
                              Total mensal:
                            </span>
                            <span className="font-extrabold text-emerald-700">
                              R$ {fmtBrl(totalVal)}/mês{" "}
                              <span className="text-[10px] font-semibold text-slate-500">
                                • Venc.: {dueLabel}
                              </span>
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-xs font-bold text-indigo-700">
                      Login da Empresa (Opcional ao editar)
                    </p>
                    <input
                      type="email"
                      name="company-client-login-email"
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      readOnly
                      onFocus={(e) => {
                        e.currentTarget.readOnly = false;
                      }}
                      placeholder="E-mail de acesso do cliente"
                      value={admCompEmail}
                      onChange={(e) => setAdmCompEmail(e.target.value)}
                      className="mb-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                    />
                    <input
                      type="password"
                      name="company-client-login-secret"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      readOnly
                      onFocus={(e) => {
                        e.currentTarget.readOnly = false;
                      }}
                      placeholder="Senha de acesso"
                      value={admCompPassword}
                      onChange={(e) => setAdmCompPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingAdminComp}
                    className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-xs font-bold text-white shadow-md"
                  >
                    {savingAdminComp
                      ? "Salvando..."
                      : admCompId
                        ? "Atualizar Empresa"
                        : "Criar Empresa & Login"}
                  </button>
                </form>

                <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-8">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Empresas Cadastradas ({adminSnapshot.companies.length})
                  </h2>
                  <div className="space-y-3">
                    {adminSnapshot.companies.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-slate-900">
                              {c.name}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === "ACTIVE"
                                ? "bg-emerald-100 text-emerald-800"
                                : c.status === "PAST_DUE"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-800"
                                }`}
                            >
                              {c.status === "ACTIVE"
                                ? "Ativo"
                                : c.status === "PAST_DUE"
                                  ? "Em Atraso"
                                  : c.status === "TRIAL"
                                    ? "Pendente"
                                    : "Bloqueado"}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            Uso: {c.posts_used_month}/{c.plan_limit} posts/mês •
                            Assuntos: {c.topics_count}/{c.plan_max_topics ?? 15}
                          </p>
                          {(() => {
                            const fmtBrl = (v: number) =>
                              Number(v || 0).toLocaleString("pt-BR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              });
                            const extraMb = Number(c.extra_storage_mb || 0);
                            const daysUntilDue = Number(c.days_until_due ?? 0);
                            const isProratedCard =
                              extraMb > 0 &&
                              (Boolean(c.extra_storage_is_prorated) ||
                                (daysUntilDue >= 1 && daysUntilDue < 30));
                            const totalFirstMonth = Number(
                              c.total_first_month_brl ??
                                Number(c.plan_price || 0) +
                                  Number(c.extra_storage_prorated_brl || 0)
                            );
                            const totalMonthly = Number(
                              c.total_monthly_brl ?? c.plan_price ?? 0
                            );
                            const dueStr = new Date(
                              c.expires_at
                            ).toLocaleDateString("pt-BR");
                            return isProratedCard ? (
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
                                <span>
                                  Plano (<strong>{c.plan_name}</strong>):{" "}
                                  <strong>R$ {fmtBrl(c.plan_price)}</strong>
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                  Adicional 1º mês ({daysUntilDue}d): R${" "}
                                  {fmtBrl(Number(c.extra_storage_prorated_brl || 0))}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="font-extrabold text-emerald-700">
                                  Total 1º venc.: R$ {fmtBrl(totalFirstMonth)}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="font-semibold text-slate-600">
                                  Vence em {dueStr}
                                </span>
                                <span className="w-full text-[10px] text-slate-500">
                                  Próximos meses: R$ {fmtBrl(totalMonthly)}/mês
                                  (+{extraMb} MB = R${" "}
                                  {fmtBrl(Number(c.extra_storage_cost_brl || 0))})
                                </span>
                              </div>
                            ) : (
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
                                <span>
                                  Plano (<strong>{c.plan_name}</strong>):{" "}
                                  <strong>R$ {fmtBrl(c.plan_price)}</strong>
                                </span>
                                {extraMb > 0 && (
                                  <>
                                    <span className="text-slate-300">•</span>
                                    <span className="text-cyan-800">
                                      Adicional (+{extraMb} MB):{" "}
                                      <strong>
                                        R${" "}
                                        {fmtBrl(
                                          Number(c.extra_storage_cost_brl || 0)
                                        )}
                                      </strong>
                                      /mês
                                    </span>
                                  </>
                                )}
                                <span className="text-slate-300">•</span>
                                <span className="font-extrabold text-emerald-700">
                                  Total: R$ {fmtBrl(totalMonthly)}/mês
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="font-semibold text-slate-600">
                                  Vence em {dueStr}
                                </span>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleSwitchCompany(c.id)}
                            className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                          >
                            Acessar como Cliente
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdmCompId(c.id);
                              setAdmCompName(c.name);
                              setAdmCompOwner(c.owner_name || "");
                              setAdmCompWhatsapp(c.owner_whatsapp || "");
                              setAdmCompPlanId(c.plan_id);
                              setAdmCompStatus(
                                c.status === "TRIAL" ? "BLOCKED" : c.status
                              );
                              setAdmCompExpires(
                                (c.expires_at || "").slice(0, 10) ||
                                  admCompExpires
                              );
                              setAdmCompExtraStorageMb(
                                String(c.extra_storage_mb ?? 0)
                              );
                              setAdmCompPrevExtraStorageMb(
                                Number(c.extra_storage_mb ?? 0)
                              );
                              setAdmCompEmail("");
                              setAdmCompPassword("");
                            }}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdminQuickToggleBlock(c)}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                              c.status === "ACTIVE"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {c.status === "ACTIVE" ? "Bloquear" : "Ativar"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {adminTab === "plans" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:px-6">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Planos &amp; Limites do Sistema
                    </h2>
                    <p className="text-xs text-slate-500">
                      Altere valores, limites mensais ou clique em{" "}
                      <strong>Liberado / Bloqueado</strong> para ativar ou
                      bloquear Carrosséis, Foto com IA, Multi-IA e a aba{" "}
                      <strong>Campanhas (Tráfego Pago)</strong> em qualquer
                      plano.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingNewPlan(true);
                      setEditingPlanId("__new__");
                      setPlanDraft({
                        id: "",
                        name: "",
                        price_brl: 197,
                        max_posts_month: 20,
                        max_topics: 10,
                        max_storage_mb: 500,
                        extra_storage_price_per_gb_brl: 9.9,
                        allow_carousel: true,
                        allow_ai_photo: false,
                        allow_multi_ai: false,
                        allow_campaigns: false,
                        allow_comment_dm: false,
                      });
                    }}
                    className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
                  >
                    + Novo Plano
                  </button>
                </div>

                {creatingNewPlan && editingPlanId === "__new__" && planDraft && (
                  <div className="space-y-4 rounded-2xl border-2 border-indigo-300 bg-white p-6 shadow-sm">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold text-indigo-900">
                        Criar Novo Plano
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingNewPlan(false);
                          setEditingPlanId(null);
                          setPlanDraft(null);
                        }}
                        className="text-xs font-bold text-slate-500 hover:text-slate-700"
                      >
                        Cancelar
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Nome do Plano
                        </label>
                        <input
                          type="text"
                          value={planDraft.name}
                          onChange={(e) =>
                            setPlanDraft({ ...planDraft, name: e.target.value })
                          }
                          placeholder="Ex: Essencial Plus"
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Preço mensal (R$)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={planDraft.price_brl}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              price_brl: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Limite de posts/mês
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.max_posts_month}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              max_posts_month: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Qtd. Assuntos/Produtos
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.max_topics}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              max_topics: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {(
                            [
                              [10, "10"],
                              [20, "20"],
                              [50, "50"],
                              [100, "100"],
                              [999, "Ilimitado"],
                            ] as const
                          ).map(([qty, label]) => (
                            <button
                              key={qty}
                              type="button"
                              onClick={() =>
                                setPlanDraft({ ...planDraft, max_topics: qty })
                              }
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                planDraft.max_topics === qty
                                  ? "border-indigo-600 bg-indigo-600 text-white"
                                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Armazenamento incluso (MB)
                        </label>
                        <input
                          type="number"
                          min={50}
                          value={planDraft.max_storage_mb ?? 500}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              max_storage_mb: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {([100, 300, 500, 1000, 2000] as const).map((mb) => (
                            <button
                              key={mb}
                              type="button"
                              onClick={() =>
                                setPlanDraft({
                                  ...planDraft,
                                  max_storage_mb: mb,
                                })
                              }
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                (planDraft.max_storage_mb ?? 500) === mb
                                  ? "border-indigo-600 bg-indigo-600 text-white"
                                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Valor por GB extra (R$)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={planDraft.extra_storage_price_per_gb_brl ?? 9.9}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              extra_storage_price_per_gb_brl: Number(
                                e.target.value
                              ),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {(
                        [
                          ["allow_carousel", "Carrosséis"],
                          ["allow_ai_photo", "Foto com IA"],
                          ["allow_multi_ai", "Multi-IA"],
                          ["allow_campaigns", "Aba Campanhas"],
                          ["allow_comment_dm", "Direct & Messenger"],
                        ] as const
                      ).map(([fieldKey, fieldLabel]) => {
                        const enabled = Boolean(planDraft[fieldKey]);
                        return (
                          <button
                            key={fieldKey}
                            type="button"
                            onClick={() =>
                              setPlanDraft({
                                ...planDraft,
                                [fieldKey]: !enabled,
                              })
                            }
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-bold transition ${
                              enabled
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-rose-200 bg-rose-50 text-rose-800"
                            }`}
                          >
                            <span>{fieldLabel}</span>
                            <span>{enabled ? "Liberado" : "Bloqueado"}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingPlanId === "__new__"}
                        onClick={async () => {
                          const ok = await handleAdminSavePlan(planDraft);
                          if (ok) {
                            setCreatingNewPlan(false);
                            setEditingPlanId(null);
                            setPlanDraft(null);
                          }
                        }}
                        className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60"
                      >
                        {savingPlanId === "__new__"
                          ? "Salvando..."
                          : "Criar Plano"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {adminSnapshot.plans.map((p) => {
                    const isEditingThis =
                      !creatingNewPlan && editingPlanId === p.id && planDraft;
                    const isBusy = savingPlanId === p.id;

                    return (
                      <div
                        key={p.id}
                        className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                      >
                        {isEditingThis ? (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
                                Editando Plano
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPlanId(null);
                                  setPlanDraft(null);
                                }}
                                className="text-xs font-bold text-slate-500 hover:text-slate-700"
                              >
                                Cancelar
                              </button>
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600">
                                Nome do Plano
                              </label>
                              <input
                                type="text"
                                value={planDraft.name}
                                onChange={(e) =>
                                  setPlanDraft({
                                    ...planDraft,
                                    name: e.target.value,
                                  })
                                }
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Preço (R$/mês)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={planDraft.price_brl}
                                  onChange={(e) =>
                                    setPlanDraft({
                                      ...planDraft,
                                      price_brl: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Posts/mês
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={planDraft.max_posts_month}
                                  onChange={(e) =>
                                    setPlanDraft({
                                      ...planDraft,
                                      max_posts_month: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Assuntos
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={planDraft.max_topics}
                                  onChange={(e) =>
                                    setPlanDraft({
                                      ...planDraft,
                                      max_topics: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="mr-1 text-[10px] font-bold text-slate-500">
                                Assuntos rápidos:
                              </span>
                              {(
                                [
                                  [10, "10"],
                                  [20, "20"],
                                  [50, "50"],
                                  [100, "100"],
                                  [999, "Ilimitado"],
                                ] as const
                              ).map(([qty, label]) => (
                                <button
                                  key={qty}
                                  type="button"
                                  onClick={() =>
                                    setPlanDraft({
                                      ...planDraft,
                                      max_topics: qty,
                                    })
                                  }
                                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                                    planDraft.max_topics === qty
                                      ? "border-indigo-600 bg-indigo-600 text-white"
                                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  Nuvem (MB)
                                </label>
                                <input
                                  type="number"
                                  min={50}
                                  value={planDraft.max_storage_mb ?? 500}
                                  onChange={(e) =>
                                    setPlanDraft({
                                      ...planDraft,
                                      max_storage_mb: Number(e.target.value),
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-slate-600">
                                  GB extra (R$)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={
                                    planDraft.extra_storage_price_per_gb_brl ??
                                    9.9
                                  }
                                  onChange={(e) =>
                                    setPlanDraft({
                                      ...planDraft,
                                      extra_storage_price_per_gb_brl: Number(
                                        e.target.value
                                      ),
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {([100, 300, 500, 1000, 2000] as const).map(
                                (mb) => (
                                  <button
                                    key={mb}
                                    type="button"
                                    onClick={() =>
                                      setPlanDraft({
                                        ...planDraft,
                                        max_storage_mb: mb,
                                      })
                                    }
                                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                                      (planDraft.max_storage_mb ?? 500) === mb
                                        ? "border-indigo-600 bg-indigo-600 text-white"
                                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                                    }`}
                                  >
                                    {mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`}
                                  </button>
                                )
                              )}
                            </div>
                            <div className="space-y-1.5 pt-1">
                              {(
                                [
                                  ["allow_carousel", "Carrosséis"],
                                  ["allow_ai_photo", "Foto com IA"],
                                  [
                                    "allow_multi_ai",
                                    "Multi-IA (Claude/GPT/Gemini)",
                                  ],
                                  ["allow_campaigns", "Aba Campanhas"],
                                  ["allow_comment_dm", "Direct & Messenger"],
                                ] as const
                              ).map(([fieldKey, fieldLabel]) => {
                                const enabled = Boolean(planDraft[fieldKey]);
                                return (
                                  <button
                                    key={fieldKey}
                                    type="button"
                                    onClick={() =>
                                      setPlanDraft({
                                        ...planDraft,
                                        [fieldKey]: !enabled,
                                      })
                                    }
                                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <span>{fieldLabel}</span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                        enabled
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-rose-100 text-rose-800"
                                      }`}
                                    >
                                      {enabled ? "Liberado" : "Bloqueado"}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                const ok = await handleAdminSavePlan(planDraft);
                                if (ok) {
                                  setEditingPlanId(null);
                                  setPlanDraft(null);
                                }
                              }}
                              className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
                            >
                              {isBusy ? "Salvando..." : "Salvar Alterações"}
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <h3 className="text-lg font-extrabold text-slate-900">
                                    {p.name}
                                  </h3>
                                  <p className="text-2xl font-extrabold text-indigo-600">
                                    R$ {Number(p.price_brl).toFixed(2)}/mês
                                  </p>
                                </div>
                                <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-500">
                                  {p.id}
                                </span>
                              </div>

                              <ul className="space-y-1.5 text-xs text-slate-600">
                                <li className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                                  <span>Limite mensal:</span>
                                  <strong className="text-slate-900">
                                    {p.max_posts_month} posts/mês
                                  </strong>
                                </li>
                                <li className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                                  <span>Assuntos/Produtos:</span>
                                  <strong className="text-slate-900">
                                    {p.max_topics >= 999
                                      ? "Ilimitado (999)"
                                      : `Até ${p.max_topics}`}
                                  </strong>
                                </li>
                                <li className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                                  <span>Nuvem inclusa:</span>
                                  <strong className="text-slate-900">
                                    {p.max_storage_mb ?? 500} MB
                                    <span className="ml-1 font-normal text-slate-500">
                                      (+R${" "}
                                      {Number(
                                        p.extra_storage_price_per_gb_brl ?? 9.9
                                      )
                                        .toFixed(2)
                                        .replace(".", ",")}
                                      /GB)
                                    </span>
                                  </strong>
                                </li>
                                {(
                                  [
                                    ["allow_carousel", "Carrosséis"],
                                    ["allow_ai_photo", "Foto com IA"],
                                    [
                                      "allow_multi_ai",
                                      "Multi-IA (Claude/GPT/Gemini)",
                                    ],
                                    ["allow_campaigns", "Aba Campanhas"],
                                    ["allow_comment_dm", "Direct & Messenger"],
                                  ] as const
                                ).map(([fieldKey, fieldLabel]) => {
                                  const enabled = Boolean(p[fieldKey]);
                                  return (
                                    <li
                                      key={fieldKey}
                                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1 hover:bg-slate-50"
                                    >
                                      <span>{fieldLabel}:</span>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        title="Clique para alternar entre Liberado e Bloqueado"
                                        onClick={() =>
                                          void handleAdminSavePlan({
                                            ...p,
                                            [fieldKey]: !enabled,
                                          })
                                        }
                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold transition hover:opacity-85 disabled:opacity-50 ${
                                          enabled
                                            ? "bg-emerald-100 text-emerald-800"
                                            : "bg-rose-100 text-rose-800"
                                        }`}
                                      >
                                        {enabled ? "Liberado" : "Bloqueado"}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setCreatingNewPlan(false);
                                setEditingPlanId(p.id);
                                setPlanDraft({ ...p });
                              }}
                              className="w-full rounded-xl border border-indigo-200 bg-indigo-50 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                            >
                              Alterar Plano, Valor e Limite
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {adminTab === "tips" && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Sugestões e Melhorias dos Clientes ({(adminSnapshot.tips || []).length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Ordenadas por data de envio (mais recentes primeiro). Ao marcar
                      como concluído, o cliente recebe automaticamente o aviso de que
                      a sugestão foi atendida.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["ALL", "Todas"],
                        ["OPEN", "Pendentes"],
                        ["COMPLETED", "Concluídas"],
                      ] as const
                    ).map(([filterKey, filterLabel]) => (
                      <button
                        key={filterKey}
                        type="button"
                        onClick={() => setAdminTipFilter(filterKey)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${adminTipFilter === filterKey
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                          }`}
                      >
                        {filterLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {(() => {
                  const sortedTips = [...(adminSnapshot.tips || [])]
                    .sort(
                      (a, b) =>
                        new Date(b.created_at).getTime() -
                        new Date(a.created_at).getTime()
                    )
                    .filter((t) =>
                      adminTipFilter === "ALL" ? true : t.status === adminTipFilter
                    );

                  if (sortedTips.length === 0) {
                    return (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                        Nenhuma sugestão encontrada neste filtro.
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-3">
                      {sortedTips.map((tip) => (
                        <div
                          key={tip.id}
                          className={`rounded-2xl border p-4 text-xs transition ${tip.status === "COMPLETED"
                            ? "border-emerald-200 bg-emerald-50/40"
                            : "border-slate-200 bg-slate-50/70"
                            }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${tip.status === "COMPLETED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                                  }`}
                              >
                                {tip.status === "COMPLETED"
                                  ? "Concluída"
                                  : "Pendente"}
                              </span>
                              <span className="font-extrabold text-slate-900">
                                {tip.company_name}
                              </span>
                              <span className="text-slate-600">
                                • {tip.user_name} ({tip.user_email})
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-500">
                              Enviada em{" "}
                              {new Date(tip.created_at).toLocaleString("pt-BR")}
                            </span>
                          </div>

                          <p className="mt-2.5 whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-white p-3 text-sm text-slate-800">
                            {tip.message}
                          </p>

                          {tip.status === "COMPLETED" ? (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5 text-[11px] font-semibold text-emerald-800">
                                <p>
                                  Concluída em:{" "}
                                  <strong>
                                    {tip.completed_at
                                      ? new Date(
                                        tip.completed_at
                                      ).toLocaleString("pt-BR")
                                      : "—"}
                                  </strong>
                                </p>
                                <p>
                                  Mensagem ao cliente:{" "}
                                  {tip.admin_reply ||
                                    TIP_COMPLETED_DEFAULT_MESSAGE}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={updatingTipId === tip.id}
                                onClick={() =>
                                  void handleAdminUpdateTipStatus(tip.id, "OPEN")
                                }
                                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              >
                                Reabrir
                              </button>
                            </div>
                          ) : (
                            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                value={adminTipReplyDrafts[tip.id] || ""}
                                onChange={(e) =>
                                  setAdminTipReplyDrafts((prev) => ({
                                    ...prev,
                                    [tip.id]: e.target.value,
                                  }))
                                }
                                placeholder="Mensagem opcional ao cliente (se vazio, envia: Sua sugestão foi atendida!)"
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={updatingTipId === tip.id}
                                onClick={() =>
                                  void handleAdminUpdateTipStatus(
                                    tip.id,
                                    "COMPLETED"
                                  )
                                }
                                className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                {updatingTipId === tip.id
                                  ? "Salvando..."
                                  : "Marcar como concluído"}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {adminTab === "audit" && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-extrabold text-slate-900">
                  Auditoria Global (Últimos Eventos)
                </h2>
                <div className="mt-4 space-y-2">
                  {adminSnapshot.audits.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                          {a.action}
                        </span>{" "}
                        <span className="ml-2 break-all text-slate-600">
                          {JSON.stringify(a.details_json)}
                        </span>
                      </div>
                      <span className="text-slate-400">
                        {new Date(a.created_at).toLocaleString("pt-BR")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== VISÃO EMPRESA CLIENTE ==================== */}
        {viewScope === "client" && (
          <div className="space-y-6">
            {workspace.company.status !== "ACTIVE" && !isDemoAccount && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950 shadow-xs">
                <span>
                  <strong>
                    Conta{" "}
                    {workspace.company.status === "PAST_DUE"
                      ? "em atraso"
                      : "aguardando ativação do plano"}
                    :
                  </strong>{" "}
                  seu acesso para gerar ou agendar publicações está bloqueado. Fale com o administrador para ativar um plano.
                </span>
                <button
                  type="button"
                  onClick={() => setClientTab("support")}
                  className="rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-800"
                >
                  Ir para Suporte →
                </button>
              </div>
            )}
            {/* ---------- ABA 1: DASHBOARD DA EMPRESA ---------- */}
            {effectiveClientTab === "dashboard" && (
              <div className="space-y-6">
                {unseenCompletedTips.length > 0 && (
                  <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-emerald-900">
                        Boa notícia! Sua sugestão de melhoria foi atendida
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setClientTab("support")}
                          className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100/60"
                        >
                          Ver em Suporte
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMarkTipsSeen()}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          Entendi
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {unseenCompletedTips.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-xl border border-emerald-200 bg-white p-3"
                        >
                          <p className="font-semibold text-slate-800">
                            &ldquo;{t.message}&rdquo;
                          </p>
                          <p className="mt-1 text-[11px] font-bold text-emerald-700">
                            {t.admin_reply || TIP_COMPLETED_DEFAULT_MESSAGE}
                            {t.completed_at
                              ? ` • Concluída em ${new Date(
                                t.completed_at
                              ).toLocaleString("pt-BR")}`
                              : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {(() => {
                  const latestCreditError = workspace.posts.find(
                    (p) =>
                      p.status === "ERROR" &&
                      (p.logs_json || []).some((line) =>
                        /cr[ée]dito|faturamento|quota|sem saldo/i.test(line)
                      )
                  );
                  if (!latestCreditError) return null;
                  const errDetail =
                    (latestCreditError.logs_json || []).find((line) =>
                      /cr[ée]dito|faturamento|quota|sem saldo/i.test(line)
                    ) ||
                    "Post não gerado: chave OpenAI/Gemini sem crédito.";
                  return (
                    <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-900">
                      <p>
                        <strong>Alerta do Piloto Automático:</strong>{" "}
                        {errDetail}
                      </p>
                      <p className="mt-1 text-xs font-normal text-rose-800">
                        Assunto: <strong>{latestCreditError.topic_title}</strong>{" "}
                        em{" "}
                        {new Date(latestCreditError.created_at).toLocaleString(
                          "pt-BR"
                        )}
                        . Nenhuma outra IA paga foi usada sem sua autorização.{" "}
                        <button
                          type="button"
                          onClick={() => setClientTab("integrations")}
                          className="font-bold underline"
                        >
                          Verificar Integrações e Chaves →
                        </button>
                      </p>
                    </div>
                  );
                })()}

                {(() => {
                  const emptyPoolTopics = workspace.topics
                    .filter((t) => t.is_active && t.repost_mode === "REPOST_ONLY")
                    .map((t) => {
                      const latestPost = workspace.posts.find(
                        (p) => p.topic_id === t.id
                      );
                      if (
                        !latestPost ||
                        latestPost.status !== "ERROR" ||
                        !(latestPost.logs_json || []).some((line) =>
                          /Repostagem pausada: nenhuma m[íi]dia viva/i.test(line)
                        )
                      ) {
                        return null;
                      }
                      return { topic: t, post: latestPost };
                    })
                    .filter(
                      (
                        item
                      ): item is { topic: Topic; post: PostHistoryItem } =>
                        item !== null
                    );
                  if (emptyPoolTopics.length === 0) return null;
                  return (
                    <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                      <p className="text-sm font-extrabold text-amber-900">
                        Repostagem pausada: acervo vazio no R2
                      </p>
                      {emptyPoolTopics.map(({ topic, post }) => (
                        <div
                          key={topic.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2"
                        >
                          <div>
                            <p className="font-bold text-slate-900">
                              Assunto: {topic.title}
                            </p>
                            <p className="text-[11px] text-slate-600">
                              Nenhuma mídia viva encontrada no R2 em{" "}
                              {new Date(post.created_at).toLocaleString("pt-BR")}
                              . A postagem foi pulada para não gastar IA nem R2.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              loadTopicIntoEditor(topic);
                              setClientTab("topics");
                              focusTopicEditor();
                            }}
                            className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                          >
                            Abrir Assunto →
                          </button>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {(() => {
                  const completedRawArtTopics = workspace.topics
                    .filter(
                      (t) =>
                        !t.is_active &&
                        (t.ai_photo_mode === "RAW_ART" ||
                          t.ai_photo_mode === "RAW_VIDEO") &&
                        t.raw_art_queue_mode === "PAUSE_WHEN_DONE"
                    )
                    .map((t) => {
                      const expectedType =
                        t.ai_photo_mode === "RAW_VIDEO" ? "VIDEO" : "IMAGE";
                      const activePhotos = workspace.photos.filter(
                        (ph) =>
                          ph.topic_id === t.id &&
                          ph.include_in_ai !== false &&
                          (ph.media_type || "IMAGE") === expectedType
                      );
                      if (
                        activePhotos.length === 0 ||
                        activePhotos.some((ph) => (ph.times_used || 0) === 0)
                      ) {
                        return null;
                      }
                      return { topic: t, totalPhotos: activePhotos.length };
                    })
                    .filter(
                      (item): item is { topic: Topic; totalPhotos: number } =>
                        item !== null
                    );
                  if (completedRawArtTopics.length === 0) return null;
                  return (
                    <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950">
                      <p className="text-sm font-extrabold text-indigo-900">
                        Fila de Mídia Pronta concluída
                      </p>
                      {completedRawArtTopics.map(({ topic, totalPhotos }) => (
                        <div
                          key={topic.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white px-3 py-2"
                        >
                          <div>
                            <p className="font-bold text-slate-900">
                              Assunto: {topic.title}
                            </p>
                            <p className="text-[11px] text-slate-600">
                              Todos os <strong>{totalPhotos}</strong>{" "}
                              {topic.ai_photo_mode === "RAW_VIDEO"
                                ? "vídeo(s)"
                                : "item(ns)"}{" "}
                              foram publicados e o assunto foi pausado
                              automaticamente. Suba novos arquivos ou zere a
                              fila para repetir.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={
                                resettingPhotoQueueTopicId === topic.id ||
                                isDemoAccount
                              }
                              onClick={() =>
                                void handleResetTopicPhotoQueue(topic.id, true)
                              }
                              className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                            >
                              {resettingPhotoQueueTopicId === topic.id
                                ? "Zerando..."
                                : "↻ Zerar fila e reativar"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                loadTopicIntoEditor(topic);
                                setClientTab("topics");
                                focusTopicEditor();
                              }}
                              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                            >
                              Abrir Assunto →
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {metaDaysLeft !== null && metaDaysLeft <= 7 && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
                    Alerta de Validade Meta: seu token expira em{" "}
                    {metaDaysLeft} dia(s). Vá em{" "}
                    <button
                      type="button"
                      onClick={() => setClientTab("integrations")}
                      className="underline"
                    >
                      Integrações
                    </button>{" "}
                    para atualizar com um Token Permanente.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Uso do Plano ({workspace.plan.name})
                    </p>
                    <p className="mt-2 text-2xl font-extrabold text-indigo-600">
                      {workspace.company.posts_used_month} /{" "}
                      {workspace.plan.max_posts_month} posts/mês
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Vence em{" "}
                      {new Date(workspace.company.expires_at).toLocaleDateString(
                        "pt-BR"
                      )}{" "}
                      ({planDaysLeft ?? 0} dias) • Assuntos:{" "}
                      <strong>
                        {workspace.topics.length}/{maxTopicsInPlan}
                      </strong>
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-semibold text-slate-600">
                      <span>
                        Carrosséis:{" "}
                        <strong
                          className={
                            allowCarouselInPlan
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {allowCarouselInPlan ? "Liberado" : "Bloqueado"}
                        </strong>
                      </span>
                      <span>
                        Foto IA:{" "}
                        <strong
                          className={
                            allowAiPhotoInPlan
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {allowAiPhotoInPlan ? "Liberado" : "Bloqueado"}
                        </strong>
                      </span>
                      <span>
                        Multi-IA:{" "}
                        <strong
                          className={
                            allowMultiAiInPlan
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {allowMultiAiInPlan ? "Liberado" : "Bloqueado"}
                        </strong>
                      </span>
                      <span>
                        Campanhas:{" "}
                        <strong
                          className={
                            allowCampaignsInPlan
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {allowCampaignsInPlan ? "Liberado" : "Bloqueado"}
                        </strong>
                      </span>
                      <span>
                        Auto-DM:{" "}
                        <strong
                          className={
                            allowCommentDmInPlan
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {allowCommentDmInPlan ? "Liberado" : "Bloqueado"}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      IAs Conectadas
                    </p>
                    <p className="mt-2 text-lg font-extrabold text-slate-900">
                      {workspace.integrations.has_gemini_key ||
                        workspace.integrations.has_openai_key ||
                        workspace.integrations.has_anthropic_key ? (
                        <span className="text-emerald-600">Chave Ativa</span>
                      ) : (
                        <span className="text-rose-600">Configurar Chave</span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Gemini:{" "}
                      {workspace.integrations.has_gemini_key ? "OK" : "—"} •
                      GPT: {workspace.integrations.has_openai_key ? "OK" : "—"}{" "}
                      • Claude:{" "}
                      {workspace.integrations.has_anthropic_key ? "OK" : "—"}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    {(() => {
                      const fbOk = Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.fb_page_id
                      );
                      const igOk = Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.ig_user_id
                      );
                      const tiktokOk = Boolean(
                        workspace.integrations.has_tiktok_token
                      );
                      return (
                        <>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Redes Sociais
                          </p>
                          <p className="mt-2 text-lg font-extrabold">
                            {fbOk || igOk || tiktokOk ? (
                              <span className="text-emerald-600">
                                Conectado
                              </span>
                            ) : (
                              <span className="text-amber-600">Pendente</span>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Facebook: {fbOk ? "OK" : "—"} • Instagram:{" "}
                            {igOk ? "OK" : "—"} • TikTok:{" "}
                            {tiktokOk ? "OK" : "—"}
                          </p>
                        </>
                      );
                    })()}
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    {(() => {
                      const totalTopics = workspace.topics.length;
                      const activeTopicsCount = workspace.topics.filter(
                        (t) => t.is_active
                      ).length;
                      const pausedTopicsCount = totalTopics - activeTopicsCount;
                      return (
                        <>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Assuntos / Temas
                          </p>
                          <p className="mt-2 text-2xl font-extrabold text-cyan-600">
                            {totalTopics} {totalTopics === 1 ? "tema" : "temas"}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
                              {activeTopicsCount}{" "}
                              {activeTopicsCount === 1 ? "ativo" : "ativos"}
                            </span>
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                              {pausedTopicsCount}{" "}
                              {pausedTopicsCount === 1 ? "pausado" : "pausados"}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setClientTab("studio")}
                            className="mt-2 text-xs font-bold text-indigo-600 hover:underline"
                          >
                            Abrir Estúdio Manual →
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Card de Armazenamento em Nuvem (Plano + Adicional) */}
                {(() => {
                  const planMb =
                    storageSummary?.planStorageMb ??
                    Math.max(0, Number(workspace.plan.max_storage_mb ?? 500));
                  const extraMb =
                    storageSummary?.extraStorageMb ??
                    Math.max(0, Number(workspace.company.extra_storage_mb ?? 0));
                  const totalMb = storageSummary?.totalLimitMb ?? planMb + extraMb;
                  const isCustomBucket = storageSummary?.mode === "custom";
                  const extraPricePerGb = Number(
                    storageSummary?.extraPricePerGbBrl ??
                      workspace.plan.extra_storage_price_per_gb_brl ??
                      9.9
                  );
                  const usedBytes = storageSummary?.usedBytes ?? 0;
                  const totalBytes = storageSummary?.limitBytes ?? totalMb * 1_000_000;
                  const freeBytes = Math.max(0, totalBytes - usedBytes);
                  const pct = storageSummary
                    ? Math.min(100, Math.max(0, storageSummary.percentUsed))
                    : 0;
                  const barColor =
                    storageSummary?.warning95 || storageSummary?.overLimit
                      ? "bg-rose-600"
                      : pct >= 80
                        ? "bg-amber-500"
                        : "bg-emerald-500";
                  const formatStorageMb = (mb: number) => {
                    const safe = Math.max(0, Math.round(mb));
                    if (safe >= 1000) {
                      const gbStr = (safe / 1000).toLocaleString("pt-BR", {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      });
                      return `${gbStr} GB (${safe.toLocaleString("pt-BR")} MB)`;
                    }
                    return `${safe.toLocaleString("pt-BR")} MB`;
                  };
                  const formatStorageBytes = (bytes: number) => {
                    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
                    const kb = bytes / 1000;
                    if (kb < 1000) return `${kb.toFixed(0)} KB`;
                    const mb = kb / 1000;
                    if (mb < 1000) {
                      return `${mb.toFixed(mb < 10 ? 2 : 1).replace(".", ",")} MB`;
                    }
                    const gb = mb / 1000;
                    return `${gb.toLocaleString("pt-BR", {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })} GB`;
                  };
                  return (
                    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Armazenamento em Nuvem
                            </p>
                            {isCustomBucket ? (
                              <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[10px] font-extrabold text-cyan-800">
                                Bucket Dedicado (Sem limite do plano)
                              </span>
                            ) : storageSummary?.overLimit ? (
                              <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                                Limite atingido • Envios bloqueados
                              </span>
                            ) : storageSummary?.warning95 ? (
                              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-800">
                                Quase cheio ({storageSummary.percentUsed}%)
                              </span>
                            ) : storageSummary ? (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                                {storageSummary.percentUsed}% utilizado
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                                Calculando uso...
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                            <p className="text-lg font-extrabold text-slate-900">
                              {storageSummary
                                ? isCustomBucket
                                  ? `${formatStorageBytes(usedBytes)} utilizados`
                                  : `${formatStorageBytes(usedBytes)} / ${formatStorageMb(totalMb)}`
                                : isCustomBucket
                                  ? "Bucket dedicado ativo"
                                  : `Limite: ${formatStorageMb(totalMb)}`}
                            </p>
                            {storageSummary && !isCustomBucket && (
                              <span className="text-xs font-semibold text-slate-500">
                                Livre:{" "}
                                <strong className="text-slate-700">
                                  {formatStorageBytes(freeBytes)}
                                </strong>
                              </span>
                            )}
                            {storageSummary && isCustomBucket && (
                              <span className="text-xs font-semibold text-slate-500">
                                ({storageSummary.fileCount} arquivo(s))
                              </span>
                            )}
                          </div>

                          {!isCustomBucket && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] font-semibold">
                              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                                Plano ({workspace.plan.name}):{" "}
                                <strong>{formatStorageMb(planMb)}</strong>
                              </span>
                              {extraMb > 0 && (
                                <>
                                  <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-cyan-900">
                                    + Adicional:{" "}
                                    <strong>{formatStorageMb(extraMb)}</strong>
                                  </span>
                                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-indigo-800">
                                    = Total:{" "}
                                    <strong>{formatStorageMb(totalMb)}</strong>
                                  </span>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setClientTab("storage")}
                          className="shrink-0 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                        >
                          Gerenciar Armazenamento →
                        </button>
                      </div>

                      {!isCustomBucket && (
                        <div className="mt-3 space-y-1.5">
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                              {storageSummary
                                ? `${storageSummary.fileCount} arquivo(s) salvo(s) na nuvem`
                                : "Carregando quantidade de arquivos..."}
                            </span>
                            <span>
                              Espaço extra:{" "}
                              <strong className="text-slate-700">
                                R${" "}
                                {extraPricePerGb.toLocaleString("pt-BR", {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                                /GB
                              </strong>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Rascunhos Aguardando Aprovação */}
                {pendingDrafts.length > 0 && (
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-extrabold text-indigo-950">
                        Rascunhos Aguardando Sua Aprovação ({pendingDrafts.length})
                      </h2>
                      <span className="text-xs font-semibold text-indigo-700">
                        Clique na imagem ou em &quot;Visualizar &amp; Editar&quot; para abrir, ampliar e ajustar textos antes de publicar
                      </span>
                    </div>
                    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                      {pendingDrafts.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-col gap-3 rounded-2xl border border-white bg-white p-4 shadow-sm transition hover:border-indigo-300"
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenDraftInStudio(d)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleOpenDraftInStudio(d);
                              }
                            }}
                            className="flex cursor-pointer gap-4 text-left group"
                            title="Clique para visualizar todas as artes e editar textos no Estúdio"
                          >
                            {d.image_urls_json[0] && (
                              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={d.image_urls_json[0]}
                                  alt={d.headline}
                                  className="h-full w-full object-cover transition group-hover:scale-105"
                                />
                                {d.content_json?.video_url && (
                                  <span className="absolute bottom-1 left-1 rounded bg-purple-700/90 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                                    MP4 Reels
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={Boolean(downloadingKey)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDownloadMedia(
                                      `draft-${d.id}`,
                                      d.image_urls_json,
                                      buildDownloadBaseName(
                                        "pilotflow-rascunho",
                                        d.headline
                                      )
                                    );
                                  }}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  title={
                                    d.image_urls_json.length > 1
                                      ? `Baixar todos os ${d.image_urls_json.length} slides`
                                      : "Baixar imagem"
                                  }
                                  aria-label={
                                    d.image_urls_json.length > 1
                                      ? `Baixar todos os ${d.image_urls_json.length} slides`
                                      : "Baixar imagem"
                                  }
                                  className="absolute right-1 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-white shadow-md transition hover:bg-indigo-600 disabled:opacity-50"
                                >
                                  <DownloadIcon className="h-3.5 w-3.5" />
                                </button>
                                <span className="absolute bottom-1 right-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                  {d.image_urls_json.length > 1
                                    ? `${d.image_urls_json.length} slides`
                                    : "Ampliar"}
                                </span>
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                  {d.format === "CAROUSEL"
                                    ? `Carrossel (${d.slides_count}x)`
                                    : "Imagem Única"}{" "}
                                  • {d.aspect_ratio}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-400">
                                  {new Date(d.created_at).toLocaleString("pt-BR")}
                                </span>
                              </div>
                              <p className="break-words text-sm font-extrabold text-slate-900 group-hover:text-indigo-700">
                                {d.headline}
                              </p>
                              <p className="line-clamp-2 break-words text-xs text-slate-600">
                                {d.content_json.legenda}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              onClick={() => handleOpenDraftInStudio(d)}
                              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                            >
                              Visualizar &amp; Editar
                            </button>
                            <button
                              type="button"
                              disabled={approvingPostId === d.id}
                              onClick={() => handleApproveDraft(d.id)}
                              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              {approvingPostId === d.id
                                ? "Publicando..."
                                : "Aprovar e Publicar Agora"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void sharePostToWhatsApp({
                                  title: d.headline,
                                  caption: d.content_json?.legenda,
                                  hashtags: d.content_json?.hashtags,
                                  mediaUrls: d.image_urls_json,
                                })
                              }
                              className="rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#1ebe5d]"
                              title="Enviar direto no WhatsApp (no PC copia a imagem p/ Ctrl+V e abre o WhatsApp Web)"
                            >
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              disabled={deletingPostId === d.id}
                              onClick={() => handleDeleteDraft(d.id)}
                              className="ml-auto rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                            >
                              {deletingPostId === d.id ? "..." : "Excluir"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grade Semanal */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-extrabold text-slate-900">
                      Grade Semanal de Postagens Automáticas
                    </h2>
                    <button
                      type="button"
                      onClick={() => setClientTab("topics")}
                      className="text-xs font-bold text-indigo-600 hover:underline"
                    >
                      Editar Assuntos &amp; Horários →
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7">
                    {WEEKDAY_LABELS.map((day) => {
                      const daySlots = workspace.topics
                        .filter(
                          (t) =>
                            t.is_active && t.schedule_days.includes(day.value)
                        )
                        .flatMap((t) =>
                          parseScheduleTimesList(
                            t.schedule_time,
                            t.schedule_times
                          ).map((time) => ({ t, time }))
                        )
                        .sort((a, b) => a.time.localeCompare(b.time));
                      return (
                        <div
                          key={day.value}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                        >
                          <p className="text-xs font-extrabold uppercase text-slate-700">
                            {day.full}
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {daySlots.length === 0 ? (
                              <p className="text-[11px] text-slate-400">
                                Sem agendamento
                              </p>
                            ) : (
                              daySlots.map(({ t, time }) => (
                                <div
                                  key={`${day.value}-${t.id}-${time}`}
                                  className="rounded-lg border border-indigo-100 bg-white p-2 text-[11px] shadow-xs"
                                >
                                  <span className="font-bold text-indigo-700">
                                    {time}
                                  </span>{" "}
                                  <span className="font-semibold text-slate-800">
                                    {t.title}
                                  </span>
                                  <p className="mt-0.5 text-[10px] text-slate-500">
                                    {t.post_format === "CAROUSEL"
                                      ? `Carrossel ${t.slides_count}x`
                                      : "Imagem"}{" "}
                                    • {formatTargetsSummary(t.publish_targets)}
                                  </p>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ---------- ABA 2: MEUS ASSUNTOS & PRODUTOS ---------- */}
            {clientTab === "topics" && (
              <div className="min-w-0 space-y-4">
                {/* Seletor rápido Mobile/Tablet para alternar Lista <-> Editor sem rolar até o fim da página */}
                <div className="flex items-center gap-2 rounded-2xl border border-indigo-200/80 bg-white p-1.5 shadow-xs lg:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopicsPane("list");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                      mobileTopicsPane === "list"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Lista de Assuntos ({workspace.topics.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopicsPane("editor");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                      mobileTopicsPane === "editor"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {editingTopicId ? "Editando Assunto" : "+ Novo / Editor"}
                  </button>
                </div>

              <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
                {/* Lista de assuntos (rolagem própria independente abaixo do header no Desktop) */}
                <div
                  className={`${
                    mobileTopicsPane === "editor" ? "hidden lg:flex" : "flex"
                  } min-w-0 flex-col gap-3 lg:sticky lg:top-24 lg:col-span-5 lg:max-h-[calc(100vh-7rem)]`}
                >
                  {(() => {
                    const registeredCategories = workspace.topic_categories || [];
                    const topicCategoryMap = new Map<
                      string,
                      { value: string; label: string; count: number }
                    >();
                    for (const c of registeredCategories) {
                      const key = normalizeCategoryBasic(c.name) || c.name.toLowerCase();
                      if (!topicCategoryMap.has(key)) {
                        topicCategoryMap.set(key, { value: key, label: c.name, count: 0 });
                      }
                    }
                    for (const t of workspace.topics) {
                      const cat = t.category_name?.trim();
                      if (!cat) continue;
                      const key = normalizeCategoryBasic(cat) || cat.toLowerCase();
                      const existing = topicCategoryMap.get(key);
                      if (existing) existing.count += 1;
                      else topicCategoryMap.set(key, { value: key, label: cat, count: 1 });
                    }
                    const topicCategoryOptions = Array.from(
                      topicCategoryMap.values()
                    ).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
                    const effectiveTopicsCategoryFilter =
                      topicsCategoryFilter === "ALL" ||
                      topicCategoryOptions.some(
                        (c) => c.value === topicsCategoryFilter
                      )
                        ? topicsCategoryFilter
                        : "ALL";

                    const activeTopicsTotal = workspace.topics.filter(
                      (t) => t.is_active
                    ).length;
                    const pausedTopicsTotal =
                      workspace.topics.length - activeTopicsTotal;
                    const searchTerm = topicsSearch
                      .trim()
                      .normalize("NFD")
                      .replace(/[\u0300-\u036f]/g, "")
                      .toLowerCase();
                    const hasActiveTopicFilters = Boolean(
                      searchTerm ||
                      effectiveTopicsCategoryFilter !== "ALL" ||
                      topicsStatusFilter !== "ACTIVE" ||
                      topicsFormatFilter !== "ALL" ||
                      topicsDayFilter.length > 0
                    );

                    const filteredTopics = workspace.topics.filter((t) => {
                      const tCatNorm = t.category_name?.trim()
                        ? normalizeCategoryBasic(t.category_name) ||
                          t.category_name.trim().toLowerCase()
                        : "";
                      if (
                        effectiveTopicsCategoryFilter !== "ALL" &&
                        tCatNorm !== effectiveTopicsCategoryFilter
                      ) {
                        return false;
                      }
                      if (
                        topicsStatusFilter === "ACTIVE" &&
                        !t.is_active
                      ) {
                        return false;
                      }
                      if (
                        topicsStatusFilter === "PAUSED" &&
                        t.is_active
                      ) {
                        return false;
                      }
                      if (
                        topicsFormatFilter !== "ALL" &&
                        t.post_format !== topicsFormatFilter
                      ) {
                        return false;
                      }
                      if (
                        topicsDayFilter.length > 0 &&
                        !topicsDayFilter.some((day) =>
                          (t.schedule_days || []).includes(day)
                        )
                      ) {
                        return false;
                      }
                      if (searchTerm) {
                        const normalizedText = `${t.category_name || ""} ${t.title}`
                          .normalize("NFD")
                          .replace(/[\u0300-\u036f]/g, "")
                          .toLowerCase();
                        if (!normalizedText.includes(searchTerm)) return false;
                      }
                      return true;
                    });

                    const visibleTopics = filteredTopics.slice(
                      0,
                      topicsVisibleCount
                    );
                    const remainingTopicsCount = Math.max(
                      0,
                      filteredTopics.length - visibleTopics.length
                    );

                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-base font-extrabold text-slate-900">
                            Assuntos &amp; Produtos ({workspace.topics.length}/
                            {maxTopicsInPlan})
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setShowCategoryManager((prev) => !prev)
                              }
                              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                            >
                              {showCategoryManager
                                ? "Fechar Categorias"
                                : `Categorias (${registeredCategories.length})`}
                            </button>
                            <button
                              type="button"
                              disabled={topicLimitReached}
                              title={
                                topicLimitReached
                                  ? `Limite de ${maxTopicsInPlan} assunto(s) atingido no plano ${workspace.plan.name}`
                                  : "Criar novo assunto"
                              }
                              onClick={handleOpenNewTopicEditor}
                              className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              + Novo Assunto
                            </button>
                          </div>
                        </div>
                        {topicLimitReached && (
                          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                            🔒 Limite do plano <strong>{workspace.plan.name}</strong>{" "}
                            atingido ({workspace.topics.length}/{maxTopicsInPlan}{" "}
                            assuntos/produtos). Você ainda pode editar os existentes,
                            ou excluir um para criar outro.
                          </p>
                        )}

                        {showCategoryManager && (
                          <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 text-xs shadow-2xs">
                            <div>
                              <h3 className="font-extrabold text-indigo-950">
                                Cadastro Único de Categorias
                              </h3>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                Evita duplicidades e nomes parecidos (ex.:
                                &ldquo;Sapato&rdquo; e &ldquo;Sapatos&rdquo; são
                                bloqueados automaticamente).
                              </p>
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                value={newCategoryName}
                                maxLength={60}
                                onChange={(e) =>
                                  setNewCategoryName(e.target.value)
                                }
                                placeholder="Nova categoria (ex.: Sapatos)"
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={savingCategory}
                                onClick={() =>
                                  void handleCreateTopicCategory(
                                    newCategoryName,
                                    false
                                  )
                                }
                                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                              >
                                {savingCategory
                                  ? "Salvando..."
                                  : "+ Cadastrar"}
                              </button>
                            </div>

                            {registeredCategories.length === 0 ? (
                              <p className="text-[11px] text-slate-500">
                                Nenhuma categoria cadastrada ainda. Crie a
                                primeira acima.
                              </p>
                            ) : (
                              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                                {registeredCategories.map((cat) => {
                                  const catNorm =
                                    normalizeCategoryBasic(cat.name) ||
                                    cat.name.toLowerCase();
                                  const linkedCount = workspace.topics.filter(
                                    (t) =>
                                      t.category_name?.trim() &&
                                      (normalizeCategoryBasic(t.category_name) ||
                                        t.category_name.trim().toLowerCase()) ===
                                        catNorm
                                  ).length;
                                  const isEditingCat =
                                    renamingCategoryId === cat.id;

                                  return (
                                    <div
                                      key={cat.id}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                                    >
                                      {isEditingCat ? (
                                        <div className="flex w-full flex-wrap items-center gap-1.5">
                                          <input
                                            type="text"
                                            value={renamingCategoryName}
                                            maxLength={60}
                                            onChange={(e) =>
                                              setRenamingCategoryName(
                                                e.target.value
                                              )
                                            }
                                            className="min-w-0 flex-1 rounded-lg border border-indigo-300 px-2.5 py-1 text-xs outline-none focus:border-indigo-500"
                                          />
                                          <button
                                            type="button"
                                            disabled={savingCategory}
                                            onClick={() =>
                                              void handleRenameTopicCategory(
                                                cat.id
                                              )
                                            }
                                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                                          >
                                            Salvar
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setRenamingCategoryId(null);
                                              setRenamingCategoryName("");
                                            }}
                                            className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600"
                                          >
                                            Cancelar
                                          </button>
                                        </div>
                                      ) : (
                                        <>
                                          <div className="min-w-0">
                                            <span className="font-bold text-slate-900">
                                              {cat.name}
                                            </span>
                                            <span className="ml-2 text-[10px] text-slate-500">
                                              ({linkedCount} assunto(s))
                                            </span>
                                          </div>
                                          <div className="flex shrink-0 items-center gap-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setRenamingCategoryId(cat.id);
                                                setRenamingCategoryName(
                                                  cat.name
                                                );
                                              }}
                                              className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-indigo-100 hover:text-indigo-700"
                                            >
                                              Renomear
                                            </button>
                                            <button
                                              type="button"
                                              disabled={
                                                savingCategory || linkedCount > 0
                                              }
                                              title={
                                                linkedCount > 0
                                                  ? "Mova ou edite os assuntos desta categoria antes de excluir"
                                                  : "Excluir categoria"
                                              }
                                              onClick={() =>
                                                void handleDeleteTopicCategory(
                                                  cat
                                                )
                                              }
                                              className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                                            >
                                              Excluir
                                            </button>
                                          </div>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Filtros da lista de assuntos (barra compacta + filtros avançados recolhíveis) */}
                        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={topicsSearch}
                              onChange={(e) => {
                                setTopicsSearch(e.target.value);
                                setTopicsVisibleCount(10);
                              }}
                              placeholder="Buscar por categoria ou assunto..."
                              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowTopicsAdvancedFilters((prev) => !prev)
                              }
                              className={`shrink-0 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                                showTopicsAdvancedFilters ||
                                effectiveTopicsCategoryFilter !== "ALL" ||
                                topicsFormatFilter !== "ALL" ||
                                topicsDayFilter.length > 0
                                  ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              Filtros{" "}
                              {effectiveTopicsCategoryFilter !== "ALL" ||
                              topicsFormatFilter !== "ALL" ||
                              topicsDayFilter.length > 0
                                ? `(${
                                    (effectiveTopicsCategoryFilter !== "ALL"
                                      ? 1
                                      : 0) +
                                    (topicsFormatFilter !== "ALL" ? 1 : 0) +
                                    (topicsDayFilter.length > 0 ? 1 : 0)
                                  })`
                                : showTopicsAdvancedFilters
                                  ? "▲"
                                  : "▼"}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                {
                                  key: "ACTIVE",
                                  label: `Ativos (${activeTopicsTotal})`,
                                },
                                {
                                  key: "PAUSED",
                                  label: `Pausados (${pausedTopicsTotal})`,
                                },
                                {
                                  key: "ALL",
                                  label: `Todos (${workspace.topics.length})`,
                                },
                              ] as const
                            ).map((tab) => (
                              <button
                                key={tab.key}
                                type="button"
                                onClick={() => {
                                  setTopicsStatusFilter(tab.key);
                                  setTopicsVisibleCount(10);
                                }}
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                                  topicsStatusFilter === tab.key
                                    ? "bg-indigo-600 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                            <span className="ml-auto text-[11px] text-slate-500">
                              <strong>{visibleTopics.length}</strong>/
                              <strong>{filteredTopics.length}</strong>
                            </span>
                            {hasActiveTopicFilters && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTopicsSearch("");
                                  setTopicsCategoryFilter("ALL");
                                  setTopicsStatusFilter("ACTIVE");
                                  setTopicsFormatFilter("ALL");
                                  setTopicsDayFilter([]);
                                  setTopicsVisibleCount(10);
                                }}
                                className="text-[11px] font-bold text-indigo-600 hover:underline"
                              >
                                Limpar
                              </button>
                            )}
                          </div>

                          {showTopicsAdvancedFilters && (
                            <div className="space-y-2 border-t border-slate-100 pt-2">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <SearchableSelect
                                  value={effectiveTopicsCategoryFilter}
                                  onChange={(val) => {
                                    setTopicsCategoryFilter(val);
                                    setTopicsVisibleCount(10);
                                  }}
                                  ariaLabel="Filtrar assuntos por categoria"
                                  searchPlaceholder="Digite para buscar categoria..."
                                  emptyText="Nenhuma categoria encontrada."
                                  buttonClassName="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
                                  options={[
                                    {
                                      value: "ALL",
                                      label: `Todas as Categorias (${workspace.topics.length})`,
                                    },
                                    ...topicCategoryOptions.map((cat) => ({
                                      value: cat.value,
                                      label: `${cat.label} (${cat.count})`,
                                    })),
                                  ]}
                                />
                                <select
                                  value={topicsFormatFilter}
                                  onChange={(e) => {
                                    setTopicsFormatFilter(
                                      e.target.value as
                                        | "ALL"
                                        | "SINGLE"
                                        | "CAROUSEL"
                                    );
                                    setTopicsVisibleCount(10);
                                  }}
                                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500"
                                >
                                  <option value="ALL">Todos os formatos</option>
                                  <option value="SINGLE">Imagem Única</option>
                                  <option value="CAROUSEL">Carrossel</option>
                                </select>
                              </div>
                              <div>
                                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  Dia da semana
                                </p>
                                <div className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTopicsDayFilter([]);
                                      setTopicsVisibleCount(10);
                                    }}
                                    className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-bold transition sm:py-1 ${
                                      topicsDayFilter.length === 0
                                        ? "bg-indigo-600 text-white"
                                        : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                                    }`}
                                  >
                                    Todos
                                  </button>
                                  {WEEKDAY_LABELS.map((d) => {
                                    const selected = topicsDayFilter.includes(
                                      d.value
                                    );
                                    return (
                                      <button
                                        key={d.value}
                                        type="button"
                                        onClick={() => {
                                          setTopicsDayFilter((prev) =>
                                            prev.includes(d.value)
                                              ? prev.filter((x) => x !== d.value)
                                              : [...prev, d.value].sort()
                                          );
                                          setTopicsVisibleCount(10);
                                        }}
                                        className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-bold transition sm:py-1 ${
                                          selected
                                            ? "bg-indigo-600 text-white"
                                            : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                                        }`}
                                      >
                                        {d.short}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">

                        {filteredTopics.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                            {workspace.topics.length === 0
                              ? "Nenhum assunto cadastrado ainda."
                              : "Nenhum assunto encontrado com os filtros selecionados."}
                          </div>
                        ) : (
                          visibleTopics.map((t) => {
                            const topicPhotos = workspace.photos.filter(
                              (p) => p.topic_id === t.id
                            );
                            return (
                              <div
                                key={t.id}
                                className={`min-w-0 rounded-2xl border p-3.5 transition ${editingTopicId === t.id
                                    ? "border-indigo-500 bg-indigo-50/40 shadow-sm"
                                    : "border-slate-200 bg-white"
                                  }`}
                              >
                                <div className="min-w-0 space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      {t.category_name?.trim() ? (
                                        <span className="inline-block max-w-full truncate rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700">
                                          {t.category_name.trim()}
                                        </span>
                                      ) : (
                                        <span className="inline-block max-w-full truncate rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                          Sem categoria (edite p/ definir)
                                        </span>
                                      )}
                                      {t.ai_photo_mode !== "RAW_ART" &&
                                        t.ai_photo_mode !== "RAW_VIDEO" &&
                                        t.repost_mode === "REPOST_ONLY" && (
                                        <span className="inline-block max-w-full truncate rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-extrabold text-teal-800">
                                          ♻️ Só Repost
                                        </span>
                                      )}
                                      {t.ai_photo_mode !== "RAW_ART" &&
                                        t.ai_photo_mode !== "RAW_VIDEO" &&
                                        t.repost_mode === "AFTER_POOL" && (
                                        <span className="inline-block max-w-full truncate rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-extrabold text-teal-800">
                                          {(t.repost_cycle_new ?? 0) > 0
                                            ? `♻️ Após ${t.repost_target_pool ?? 15}: ${t.repost_cycle_reposts ?? 3} repost / +${t.repost_cycle_new} novo`
                                            : `♻️ Repost após ${t.repost_target_pool ?? 15}`}
                                        </span>
                                      )}
                                    </div>
                                    <span
                                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${t.is_active
                                          ? "bg-emerald-100 text-emerald-700"
                                          : "bg-slate-200 text-slate-600"
                                        }`}
                                    >
                                      {t.is_active ? "Ativo" : "Pausado"}
                                    </span>
                                  </div>

                                  <h3 className="break-words text-sm font-extrabold leading-snug text-slate-900">
                                    {t.title}
                                  </h3>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                                    <span>
                                      Criado em{" "}
                                      {new Date(t.created_at).toLocaleString(
                                        "pt-BR",
                                        {
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "numeric",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        }
                                      )}
                                    </span>
                                    {t.last_posted_at && (
                                      <span>
                                        • Último post:{" "}
                                        {new Date(
                                          t.last_posted_at
                                        ).toLocaleString("pt-BR", {
                                          day: "2-digit",
                                          month: "2-digit",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </span>
                                    )}
                                  </div>

                                  {t.prompt_instructions?.trim() && (
                                    <p className="line-clamp-2 break-words rounded-lg bg-slate-50 px-2 py-1 text-[11px] leading-snug text-slate-500">
                                      {t.prompt_instructions.trim()}
                                    </p>
                                  )}

                                  <p className="break-words text-xs text-slate-600">
                                    Dias:{" "}
                                    {t.schedule_days
                                      .map(
                                        (d) =>
                                          WEEKDAY_LABELS.find(
                                            (w) => w.value === d
                                          )?.short
                                      )
                                      .join(", ")}{" "}
                                    às{" "}
                                    <strong>
                                      {parseScheduleTimesList(
                                        t.schedule_time,
                                        t.schedule_times
                                      ).join(", ")}
                                    </strong>{" "}
                                    •{" "}
                                    {t.post_format === "CAROUSEL"
                                      ? `Carrossel (${t.slides_count} slides)`
                                      : "Imagem Única"}{" "}
                                    • {formatTargetsSummary(t.publish_targets)}
                                  </p>

                                  <p className="break-words text-[11px] text-slate-500">
                                    Modo:{" "}
                                    {t.approval_mode === "DRAFT"
                                      ? "Aprovação Manual"
                                      : "100% Automático"}{" "}
                                    • Kit Visual:{" "}
                                    {
                                      topicPhotos.filter(
                                        (p) => p.include_in_ai !== false
                                      ).length
                                    }
                                    /{topicPhotos.length} foto(s) ativas
                                    {(() => {
                                      const cardMode = normalizeVisualMode(
                                        t.ai_photo_mode
                                      );
                                      if (!isCreativeAiPhotoMode(cardMode)) {
                                        return " (Fila sequencial em todas as fotos)";
                                      }
                                      const usage =
                                        t.photo_usage_mode || "MULTI_REFERENCE";
                                      if (usage === "NO_PHOTO") {
                                        return " (Sem foto — 100% Prompt)";
                                      }
                                      return usage === "SINGLE_QUEUE"
                                        ? " (Fila 1 por post)"
                                        : " (Multi-Referência IA)";
                                    })()}
                                  </p>

                                  <div className="grid grid-cols-2 gap-1.5 pt-1 sm:grid-cols-4">
                                    <button
                                      type="button"
                                      onClick={() => handleEditTopicFromCard(t)}
                                      className="rounded-lg bg-slate-100 px-2 py-1.5 text-center text-xs font-bold text-slate-700 hover:bg-indigo-100 hover:text-indigo-700"
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      disabled={togglingTopicActiveId === t.id}
                                      onClick={() =>
                                        void handleToggleTopicActive(t)
                                      }
                                      className={`rounded-lg px-2 py-1.5 text-center text-xs font-bold transition disabled:opacity-50 ${
                                        t.is_active
                                          ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                          : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      }`}
                                      title={
                                        t.is_active
                                          ? "Pausar este assunto na agenda automática"
                                          : "Ativar este assunto na agenda automática"
                                      }
                                    >
                                      {togglingTopicActiveId === t.id
                                        ? "..."
                                        : t.is_active
                                          ? "Pausar"
                                          : "Ativar"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => requestDuplicateTopic(t)}
                                      className="rounded-lg bg-amber-50 px-2 py-1.5 text-center text-xs font-bold text-amber-800 hover:bg-amber-100"
                                      title="Duplicar este assunto com confirmação"
                                    >
                                      Duplicar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTopic(t.id)}
                                      className="rounded-lg bg-rose-50 px-2 py-1.5 text-center text-xs font-bold text-rose-700 hover:bg-rose-100"
                                    >
                                      Excluir
                                    </button>
                                  </div>
                                </div>

                                {/* Kit Visual / Acordeão compacto para não alongar a lista */}
                                {(() => {
                                  const isRawVideoTopic =
                                    t.ai_photo_mode === "RAW_VIDEO";
                                  const orderedPhotos = [...topicPhotos]
                                    .filter((item) =>
                                      isRawVideoTopic
                                        ? (item.media_type || "IMAGE") ===
                                          "VIDEO"
                                        : (item.media_type || "IMAGE") !==
                                          "VIDEO"
                                    )
                                    .sort(
                                      (a, b) =>
                                        new Date(a.created_at).getTime() -
                                        new Date(b.created_at).getTime()
                                    );
                                  const isPhotosExpanded =
                                    expandedPhotoTopicIds.includes(t.id);
                                  const previewPhotos = orderedPhotos.slice(
                                    0,
                                    4
                                  );
                                  const extraPhotosCount = Math.max(
                                    0,
                                    orderedPhotos.length - previewPhotos.length
                                  );
                                  return (
                                    <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                          {previewPhotos.length > 0 && (
                                            <div className="flex items-center gap-1">
                                              {previewPhotos.map((ph, idx) => (
                                                <button
                                                  key={ph.id}
                                                  type="button"
                                                  onClick={() =>
                                                    isRawVideoTopic
                                                      ? setVideoPreviewModal({
                                                          url: ph.original_url,
                                                          title:
                                                            ph.label ||
                                                            `${t.title} — Vídeo ${idx + 1}`,
                                                        })
                                                      : setLightboxState({
                                                          images:
                                                            orderedPhotos.map(
                                                              (item) =>
                                                                item.enhanced_url ||
                                                                item.original_url
                                                            ),
                                                          title: `${t.title} — Foto ${
                                                            idx + 1
                                                          }/${orderedPhotos.length}`,
                                                          initialIndex: idx,
                                                        })
                                                  }
                                                  title={
                                                    isRawVideoTopic
                                                      ? "Assistir vídeo"
                                                      : "Ampliar foto"
                                                  }
                                                  className={`relative h-7 w-7 overflow-hidden rounded border bg-slate-900 ${
                                                    ph.include_in_ai !== false
                                                      ? "border-slate-200"
                                                      : "border-slate-200 opacity-50"
                                                  }`}
                                                >
                                                  {ph.enhanced_url ||
                                                  !isRawVideoTopic ? (
                                                    /* eslint-disable-next-line @next/next/no-img-element */
                                                    <img
                                                      src={
                                                        ph.enhanced_url ||
                                                        ph.original_url
                                                      }
                                                      alt={
                                                        ph.label ||
                                                        "Miniatura do assunto"
                                                      }
                                                      className="h-full w-full object-cover"
                                                    />
                                                  ) : (
                                                    <span className="flex h-full w-full items-center justify-center text-[9px] font-bold text-white">
                                                      ▶
                                                    </span>
                                                  )}
                                                </button>
                                              ))}
                                              {extraPhotosCount > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    toggleTopicPhotosAccordion(
                                                      t.id
                                                    )
                                                  }
                                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-200"
                                                >
                                                  +{extraPhotosCount}
                                                </button>
                                              )}
                                            </div>
                                          )}

                                          <button
                                            type="button"
                                            onClick={() =>
                                              toggleTopicPhotosAccordion(t.id)
                                            }
                                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                                          >
                                            {orderedPhotos.length === 0
                                              ? isPhotosExpanded
                                                ? "Ocultar detalhes ▲"
                                                : isRawVideoTopic
                                                  ? "Sem vídeos (Detalhes ▼)"
                                                  : "Sem fotos (Detalhes ▼)"
                                              : isPhotosExpanded
                                                ? isRawVideoTopic
                                                  ? `Ocultar Vídeos (${orderedPhotos.length}) ▲`
                                                  : `Ocultar Fotos (${orderedPhotos.length}) ▲`
                                                : isRawVideoTopic
                                                  ? `Gerenciar Vídeos (${orderedPhotos.length}) ▼`
                                                  : `Gerenciar Fotos (${orderedPhotos.length}) ▼`}
                                          </button>
                                          {(() => {
                                            const activeCount =
                                              orderedPhotos.filter(
                                                (p) => p.include_in_ai !== false
                                              ).length;
                                            const usedCount =
                                              orderedPhotos.filter(
                                                (p) =>
                                                  p.include_in_ai !== false &&
                                                  (p.times_used || 0) > 0
                                              ).length;
                                            if (activeCount === 0) return null;
                                            const isCompleted =
                                              usedCount >= activeCount &&
                                              (t.ai_photo_mode === "RAW_ART" ||
                                                isRawVideoTopic) &&
                                              t.raw_art_queue_mode ===
                                                "PAUSE_WHEN_DONE";
                                            return (
                                              <span
                                                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                                  isCompleted
                                                    ? "bg-amber-100 text-amber-900"
                                                    : "bg-slate-100 text-slate-700"
                                                }`}
                                              >
                                                {isCompleted
                                                  ? `Fila concluída (${usedCount}/${activeCount})`
                                                  : `Usadas: ${usedCount}/${activeCount}`}
                                              </span>
                                            );
                                          })()}
                                        </div>

                                        <label className="cursor-pointer rounded-lg bg-cyan-50 px-2.5 py-1 text-[11px] font-bold text-cyan-800 hover:bg-cyan-100">
                                          {uploadingPhotoTopicId === t.id
                                            ? uploadingPhotoProgress ||
                                              "Enviando ao R2..."
                                            : isRawVideoTopic
                                              ? "+ Subir Vídeo(s) MP4"
                                              : "+ Subir Foto(s)"}
                                          <input
                                            type="file"
                                            accept={
                                              isRawVideoTopic
                                                ? "video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
                                                : "image/jpeg,image/png,image/webp,image/*"
                                            }
                                            multiple
                                            className="hidden"
                                            onChange={(e) => {
                                              const files = e.target.files;
                                              if (files && files.length > 0) {
                                                if (isRawVideoTopic) {
                                                  void handleUploadTopicVideos(
                                                    t.id,
                                                    Array.from(files)
                                                  );
                                                } else {
                                                  void handleUploadTopicPhoto(
                                                    t.id,
                                                    Array.from(files)
                                                  );
                                                }
                                              }
                                              e.target.value = "";
                                            }}
                                          />
                                        </label>
                                      </div>

                                      {isPhotosExpanded && (
                                        <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            {orderedPhotos.filter(
                                              (p) => p.include_in_ai !== false
                                            ).length > 6 && (
                                              <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                                Até 6 fotos ativas são escolhidas
                                                em rodízio aleatório por post
                                              </span>
                                            )}
                                            {orderedPhotos.some(
                                              (p) => (p.times_used || 0) > 0
                                            ) && (
                                              <button
                                                type="button"
                                                disabled={
                                                  resettingPhotoQueueTopicId ===
                                                    t.id || isDemoAccount
                                                }
                                                onClick={() =>
                                                  void handleResetTopicPhotoQueue(
                                                    t.id,
                                                    (t.ai_photo_mode ===
                                                      "RAW_ART" ||
                                                      isRawVideoTopic) &&
                                                      t.raw_art_queue_mode ===
                                                        "PAUSE_WHEN_DONE" &&
                                                      !t.is_active
                                                  )
                                                }
                                                className="ml-auto rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                                              >
                                                {resettingPhotoQueueTopicId ===
                                                t.id
                                                  ? "Zerando..."
                                                  : "↻ Zerar fila (recomeçar do zero)"}
                                              </button>
                                            )}
                                          </div>
                                          <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-600">
                                            {isRawVideoTopic
                                              ? "Aceita MP4/MOV/WebM até 100 MB por vídeo (recomendado 1080×1920 H.264 até 40 MB). A capa é gerada automaticamente do vídeo, ou você pode clicar em 'Capa' em qualquer vídeo para subir uma capa personalizada. Vídeos acima de 60s são divididos automaticamente em partes de 59s nos Stories."
                                              : PHOTO_UPLOAD_SPEC_TEXT}
                                          </p>
                                          {orderedPhotos.length > 0 && (() => {
                                            const activePhotoOrder = new Map<
                                              string,
                                              number
                                            >();
                                            orderedPhotos
                                              .filter(
                                                (p) => p.include_in_ai !== false
                                              )
                                              .forEach((p, i) =>
                                                activePhotoOrder.set(p.id, i + 1)
                                              );
                                            return (
                                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                                                {orderedPhotos.map(
                                                  (ph, phIdx) => {
                                                    const isActiveForAi =
                                                      ph.include_in_ai !== false;
                                                    const aiNum =
                                                      activePhotoOrder.get(ph.id);
                                                    const roleShortLabel =
                                                      ph.role === "PRODUCT"
                                                        ? "Produto"
                                                        : ph.role ===
                                                            "BACKGROUND"
                                                          ? "Cenário"
                                                          : ph.role === "MODEL"
                                                            ? "Pessoa"
                                                            : "Ref.";
                                                    const openTopicPhotoLightbox =
                                                      () =>
                                                        setLightboxState({
                                                          images:
                                                            orderedPhotos.map(
                                                              (item) =>
                                                                item.enhanced_url ||
                                                                item.original_url
                                                            ),
                                                          title: `${t.title} — ${
                                                            ph.label ||
                                                            `Foto ${phIdx + 1}/${
                                                              orderedPhotos.length
                                                            } (${roleShortLabel})`
                                                          }`,
                                                          initialIndex: phIdx,
                                                        });
                                                    return (
                                                      <div
                                                        key={ph.id}
                                                        className={`flex flex-col overflow-hidden rounded-lg border bg-white p-1.5 transition ${
                                                          isActiveForAi
                                                            ? "border-slate-200"
                                                            : "border-slate-200/70 opacity-60"
                                                        }`}
                                                      >
                                                        <div className="group relative h-20 w-full overflow-hidden rounded bg-slate-900">
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              isRawVideoTopic
                                                                ? setVideoPreviewModal(
                                                                    {
                                                                      url: ph.original_url,
                                                                      title:
                                                                        ph.label ||
                                                                        `${t.title} — Vídeo ${phIdx + 1}`,
                                                                    }
                                                                  )
                                                                : openTopicPhotoLightbox()
                                                            }
                                                            title={
                                                              isRawVideoTopic
                                                                ? "Clique para assistir o vídeo"
                                                                : "Clique para ampliar a foto"
                                                            }
                                                            className="block h-full w-full cursor-pointer"
                                                          >
                                                            {ph.enhanced_url ||
                                                            !isRawVideoTopic ? (
                                                              /* eslint-disable-next-line @next/next/no-img-element */
                                                              <img
                                                                src={
                                                                  ph.enhanced_url ||
                                                                  ph.original_url
                                                                }
                                                                alt={
                                                                  ph.label ||
                                                                  (isRawVideoTopic
                                                                    ? "Capa do vídeo"
                                                                    : "Foto do assunto")
                                                                }
                                                                className="h-full w-full object-cover transition group-hover:scale-105"
                                                              />
                                                            ) : (
                                                              <span className="flex h-full w-full items-center justify-center text-xs font-bold text-white">
                                                                ▶ Vídeo MP4
                                                              </span>
                                                            )}
                                                          </button>
                                                          <span className="pointer-events-none absolute left-1 top-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                                            {isRawVideoTopic
                                                              ? `▶ ${formatVideoDuration(ph.duration_sec)}${
                                                                  ph.size_bytes
                                                                    ? ` • ${formatVideoSizeMb(ph.size_bytes)}`
                                                                    : ""
                                                                }`
                                                              : `${
                                                                  aiNum
                                                                    ? `#${aiNum} • `
                                                                    : ""
                                                                }${roleShortLabel}`}
                                                          </span>
                                                          <span
                                                            className={`pointer-events-none absolute bottom-1 left-1 rounded px-1 text-[9px] font-bold text-white ${
                                                              (ph.times_used ||
                                                                0) === 0
                                                                ? "bg-emerald-600/90"
                                                                : "bg-slate-900/75"
                                                            }`}
                                                          >
                                                            {(ph.times_used ||
                                                              0) === 0
                                                              ? "Inédita"
                                                              : `${ph.times_used}x`}
                                                          </span>
                                                          <button
                                                            type="button"
                                                            onClick={
                                                              openTopicPhotoLightbox
                                                            }
                                                            title="Ampliar foto"
                                                            aria-label="Ampliar foto"
                                                            className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/80 text-white shadow-sm transition hover:bg-indigo-600"
                                                          >
                                                            <svg
                                                              xmlns="http://www.w3.org/2000/svg"
                                                              viewBox="0 0 24 24"
                                                              fill="none"
                                                              stroke="currentColor"
                                                              strokeWidth="2.4"
                                                              strokeLinecap="round"
                                                              strokeLinejoin="round"
                                                              className="h-3 w-3"
                                                            >
                                                              <circle
                                                                cx="11"
                                                                cy="11"
                                                                r="7"
                                                              />
                                                              <line
                                                                x1="21"
                                                                y1="21"
                                                                x2="16.65"
                                                                y2="16.65"
                                                              />
                                                            </svg>
                                                          </button>
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              handleDeleteTopicPhoto(
                                                                ph.id
                                                              )
                                                            }
                                                            title="Excluir foto"
                                                            className="absolute right-1 top-1 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white hover:bg-rose-700"
                                                          >
                                                            ×
                                                          </button>
                                                        </div>
                                                        {ph.label && (
                                                          <p
                                                            className="mt-1 truncate text-[10px] font-semibold text-slate-700"
                                                            title={ph.label}
                                                          >
                                                            {ph.label}
                                                          </p>
                                                        )}
                                                        <div className="mt-1 flex items-center justify-between gap-1">
                                                          <button
                                                            type="button"
                                                            disabled={
                                                              savingPhotoMeta
                                                            }
                                                            onClick={() =>
                                                              void handleUpdateTopicPhoto(
                                                                ph.id,
                                                                {
                                                                  includeInAi:
                                                                    !isActiveForAi,
                                                                }
                                                              )
                                                            }
                                                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                                              isActiveForAi
                                                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                                                : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                            }`}
                                                          >
                                                            {isActiveForAi
                                                              ? "Ativa na IA"
                                                              : "Pausada"}
                                                          </button>
                                                          {isRawVideoTopic && (
                                                            <label
                                                              className={`cursor-pointer rounded bg-cyan-50 px-1.5 py-0.5 text-[9px] font-bold text-cyan-800 hover:bg-cyan-100 ${
                                                                uploadingCoverPhotoId ===
                                                                ph.id
                                                                  ? "pointer-events-none opacity-60"
                                                                  : ""
                                                              }`}
                                                              title="Enviar ou trocar a capa personalizada deste vídeo"
                                                            >
                                                              {uploadingCoverPhotoId ===
                                                              ph.id
                                                                ? "Enviando..."
                                                                : "Capa"}
                                                              <input
                                                                type="file"
                                                                accept="image/jpeg,image/png,image/webp,image/*"
                                                                className="hidden"
                                                                onChange={(e) => {
                                                                  const file =
                                                                    e.target
                                                                      .files?.[0];
                                                                  if (file) {
                                                                    void handleUploadTopicVideoCover(
                                                                      ph.id,
                                                                      file
                                                                    );
                                                                  }
                                                                  e.target.value =
                                                                    "";
                                                                }}
                                                              />
                                                            </label>
                                                          )}
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              editingPhotoId ===
                                                              ph.id
                                                                ? setEditingPhotoId(
                                                                    null
                                                                  )
                                                                : handleStartEditTopicPhoto(
                                                                    ph
                                                                  )
                                                            }
                                                            className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 hover:bg-indigo-100"
                                                          >
                                                            {editingPhotoId ===
                                                            ph.id
                                                              ? "Fechar"
                                                              : "Etiqueta"}
                                                          </button>
                                                        </div>
                                                        {editingPhotoId ===
                                                          ph.id && (
                                                          <div className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5">
                                                            <select
                                                              value={
                                                                editingPhotoRole
                                                              }
                                                              onChange={(e) =>
                                                                setEditingPhotoRole(
                                                                  e.target
                                                                    .value as TopicPhotoRole
                                                                )
                                                              }
                                                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-[10px] font-semibold"
                                                            >
                                                              <option value="PRODUCT">
                                                                Produto
                                                              </option>
                                                              <option value="MODEL">
                                                                Pessoa / Modelo
                                                              </option>
                                                              <option value="BACKGROUND">
                                                                Fundo / Cenário
                                                              </option>
                                                              <option value="REFERENCE">
                                                                Referência Geral
                                                              </option>
                                                            </select>
                                                            <input
                                                              type="text"
                                                              value={
                                                                editingPhotoLabel
                                                              }
                                                              onChange={(e) =>
                                                                setEditingPhotoLabel(
                                                                  e.target.value
                                                                )
                                                              }
                                                              placeholder="Ex: no pé, lateral, vitrine..."
                                                              maxLength={60}
                                                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-[10px]"
                                                            />
                                                            <button
                                                              type="button"
                                                              disabled={
                                                                savingPhotoMeta
                                                              }
                                                              onClick={() =>
                                                                void handleUpdateTopicPhoto(
                                                                  ph.id,
                                                                  {
                                                                    role: editingPhotoRole,
                                                                    label:
                                                                      editingPhotoLabel,
                                                                  }
                                                                )
                                                              }
                                                              className="w-full rounded bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                                                            >
                                                              {savingPhotoMeta
                                                                ? "Salvando..."
                                                                : "Salvar"}
                                                            </button>
                                                          </div>
                                                        )}
                                                      </div>
                                                    );
                                                  }
                                                )}
                                              </div>
                                            );
                                          })()}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                            );
                          })
                        )}

                        {(remainingTopicsCount > 0 ||
                          topicsVisibleCount > 10) && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {remainingTopicsCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTopicsVisibleCount((prev) => prev + 10)
                                  }
                                  className="flex-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
                                >
                                  + Carregar mais 10 assuntos (restam{" "}
                                  {remainingTopicsCount})
                                </button>
                              )}
                              {topicsVisibleCount > 10 && (
                                <button
                                  type="button"
                                  onClick={() => setTopicsVisibleCount(10)}
                                  className="rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                                >
                                  Mostrar apenas 10
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Editor de Assunto */}
                <form
                  ref={topicEditorRef}
                  onSubmit={handleSaveTopic}
                  className={`${
                    mobileTopicsPane === "list" ? "hidden lg:block" : "block"
                  } min-w-0 max-w-full space-y-4 overflow-x-clip rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 lg:col-span-7`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 lg:hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileTopicsPane("list");
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      ← Voltar para Lista
                    </button>
                    <button
                      type="submit"
                      disabled={savingTopic || !hasAllMandatoryIntegrations}
                      className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white disabled:opacity-50"
                    >
                      {savingTopic ? "Salvando..." : "Salvar"}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      {editingTopicId
                        ? "Editar Assunto / Produto"
                        : "Criar Novo Assunto / Produto"}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <PdfGuideButton
                        guide={INTEGRATION_GUIDES.topics_schedule}
                        size="xs"
                      />
                      <select
                        value={topicTemplateId}
                        onChange={(e) => applyNicheTemplate(e.target.value)}
                        className="w-full max-w-full truncate rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 outline-none sm:w-auto sm:py-1.5"
                      >
                        <option value="custom">
                          Carregar Exemplo de Prompt...
                        </option>
                        {NICHE_TOPIC_TEMPLATES.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {!editingTopicId &&
                    copyPhotosFromTopicId &&
                    (() => {
                      const srcTopic = workspace.topics.find(
                        (t) => t.id === copyPhotosFromTopicId
                      );
                      const srcPhotosCount = workspace.photos.filter(
                        (p) => p.topic_id === copyPhotosFromTopicId
                      ).length;
                      if (!srcTopic || srcPhotosCount === 0) return null;
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
                          <span>
                            <strong>Kit Visual vinculado:</strong> ao salvar,{" "}
                            <strong>{srcPhotosCount} foto(s)</strong> anexada(s)
                            em &quot;{srcTopic.title}&quot; serão copiadas
                            automaticamente para este novo assunto.
                          </span>
                          <button
                            type="button"
                            onClick={() => setCopyPhotosFromTopicId(null)}
                            className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            Não copiar fotos
                          </button>
                        </div>
                      );
                    })()}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-600">
                          Categoria (Obrigatório)
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setShowQuickNewCategory((prev) => !prev)
                          }
                          className="text-[11px] font-bold text-indigo-600 hover:underline"
                        >
                          {showQuickNewCategory ? "Cancelar" : "+ Nova Categoria"}
                        </button>
                      </div>
                      {showQuickNewCategory ? (
                        <div className="mt-1 flex gap-1.5">
                          <input
                            type="text"
                            value={quickNewCategoryName}
                            maxLength={60}
                            onChange={(e) =>
                              setQuickNewCategoryName(e.target.value)
                            }
                            placeholder="Nome da nova categoria..."
                            className="min-w-0 flex-1 rounded-xl border border-indigo-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                          />
                          <button
                            type="button"
                            disabled={savingCategory}
                            onClick={() =>
                              void handleCreateTopicCategory(
                                quickNewCategoryName,
                                true
                              )
                            }
                            className="shrink-0 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                          >
                            {savingCategory ? "..." : "Criar"}
                          </button>
                        </div>
                      ) : (
                        <SearchableSelect
                          value={topicCategoryName}
                          onChange={(val) => setTopicCategoryName(val)}
                          ariaLabel="Categoria do assunto"
                          placeholder="Selecione uma categoria..."
                          searchPlaceholder="Digite para buscar categoria..."
                          emptyText="Nenhuma categoria encontrada. Clique em + Nova Categoria."
                          className="mt-1"
                          buttonClassName="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-indigo-500"
                          options={(() => {
                            const list = (workspace.topic_categories || []).map(
                              (c) => c.name
                            );
                            if (
                              topicCategoryName.trim() &&
                              !list.some(
                                (n) =>
                                  normalizeCategoryBasic(n) ===
                                  normalizeCategoryBasic(topicCategoryName)
                              )
                            ) {
                              list.unshift(topicCategoryName.trim());
                            }
                            return list.map((catName) => ({
                              value: catName,
                              label: catName,
                            }));
                          })()}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-bold text-slate-600">
                        Assunto / Produto para a IA
                      </label>
                      <input
                        value={topicTitle}
                        onChange={(e) => setTopicTitle(e.target.value)}
                        required
                        placeholder="Ex: Sapato Social de Couro ou Landing Pages"
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-bold text-slate-600">
                        Preço / Condição na Arte (Opcional)
                      </label>
                      <input
                        value={topicPrice}
                        onChange={(e) => setTopicPrice(e.target.value)}
                        placeholder="Ex: 12x de R$149,90 ou A partir de R$99"
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-600">
                        Prompt / Briefing e Diferenciais para a IA (Arte e Legenda)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setShowTopicPromptGuide((prev) => !prev)
                        }
                        className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        {showTopicPromptGuide ? "Fechar guia" : "Guia de Prompt"}
                      </button>
                    </div>
                    {showTopicPromptGuide && (
                      <PromptGuidePanel
                        hasExistingText={Boolean(topicPrompt.trim())}
                        onReplace={(tpl) => {
                          setTopicPrompt(tpl);
                          setShowTopicPromptGuide(false);
                        }}
                        onAppend={(tpl) => {
                          setTopicPrompt((prev) =>
                            prev.trim() ? `${prev.trim()}\n\n${tpl}` : tpl
                          );
                          setShowTopicPromptGuide(false);
                        }}
                        onClose={() => setShowTopicPromptGuide(false)}
                      />
                    )}
                    <textarea
                      rows={5}
                      value={topicPrompt}
                      onChange={(e) => setTopicPrompt(e.target.value)}
                      required
                      placeholder="Descreva o produto/serviço, público-alvo, regras e principais diferenciais em tópicos..."
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* Dias da Semana e Horário */}
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      Dia e Horas Exclusivos Deste Assunto (Horário de Brasília)
                    </p>
                    <div className="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:gap-1.5">
                      {WEEKDAY_LABELS.map((d) => {
                        const checked = topicDays.includes(d.value);
                        return (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() =>
                              setTopicDays((prev) =>
                                checked
                                  ? prev.filter((x) => x !== d.value)
                                  : [...prev, d.value].sort()
                              )
                            }
                            className={`rounded-lg px-1 py-1.5 text-center text-[11px] font-bold transition sm:px-3 sm:text-xs ${checked
                              ? "bg-indigo-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600"
                              }`}
                          >
                            {d.short}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-col gap-2.5 border-t border-slate-200/80 pt-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-600">
                          Horários por dia:
                        </span>
                        {topicTimes.map((time) => (
                          <span
                            key={time}
                            className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800"
                          >
                            {time}
                            {topicTimes.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTopicTimes((prev) =>
                                    prev.filter((t) => t !== time)
                                  )
                                }
                                title="Remover horário"
                                className="ml-0.5 text-indigo-500 hover:text-rose-600"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                      <select
                        value=""
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          setTopicTimes((prev) =>
                            Array.from(new Set([...prev, val])).sort()
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 sm:w-auto sm:py-1.5"
                      >
                        <option value="">+ Adicionar horário</option>
                        {SCHEDULE_TIME_SLOTS.filter(
                          (slot) => !topicTimes.includes(slot)
                        ).map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Formato e Automação */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-bold text-slate-600">
                        Formato
                      </label>
                      <select
                        value={!allowCarouselInPlan && topicFormat === "CAROUSEL" ? "SINGLE" : topicFormat}
                        onChange={(e) =>
                          setTopicFormat(e.target.value as PostFormat)
                        }
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
                      >
                        <option value="SINGLE">Imagem Única</option>
                        {allowCarouselInPlan && (
                          <option value="CAROUSEL">Carrossel</option>
                        )}
                      </select>
                      {!allowCarouselInPlan && (
                        <p className="mt-1 text-[10px] font-semibold text-amber-700">
                          🔒 Carrossel bloqueado no plano {workspace.plan.name}.
                        </p>
                      )}
                    </div>

                    {allowCarouselInPlan && topicFormat === "CAROUSEL" && (
                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-slate-600">
                          Qtd. Slides (2-8)
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={8}
                          value={topicSlides}
                          onChange={(e) =>
                            setTopicSlides(Number(e.target.value))
                          }
                          className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
                        />
                      </div>
                    )}

                    <div className="min-w-0">
                      <label className="block text-xs font-bold text-slate-600">
                        Automação
                      </label>
                      <select
                        value={topicApproval}
                        onChange={(e) =>
                          setTopicApproval(e.target.value as ApprovalMode)
                        }
                        className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
                      >
                        <option value="AUTO">100% Automático</option>
                        <option value="DRAFT">Aprovar Antes (Rascunho)</option>
                      </select>
                    </div>
                  </div>

                  {/* Seletor de Redes Sociais e Posicionamentos */}
                  <PublishTargetsSelector
                    value={topicPublishTargets}
                    onChange={(next) => {
                      setTopicPublishTargets(next);
                      setTopicRatio(deriveRatioFromTargets(next));
                      setTopicPublishToStories(
                        Boolean(next.ig_stories || next.fb_stories)
                      );
                    }}
                    availableNetworks={{
                      instagram: Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.ig_user_id
                      ),
                      facebook: Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.fb_page_id
                      ),
                      tiktok: Boolean(workspace.integrations.has_tiktok_token),
                    }}
                    onOpenIntegrations={() => setClientTab("integrations")}
                  />

                  {/* Estilo Visual da Arte */}
                  <div className="min-w-0 max-w-full space-y-2.5 overflow-hidden rounded-xl border border-cyan-200 bg-cyan-50/50 p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="min-w-0 break-words text-xs font-extrabold uppercase tracking-wider text-cyan-900">
                        Modo de Criação de Texto e Imagem Deste Assunto
                      </label>
                      <select
                        value={
                          !allowAiPhotoInPlan &&
                          isPlanAiPhotoRequired(topicPhotoMode)
                            ? "NONE"
                            : topicPhotoMode === "AI_REAL_PHOTOS"
                              ? "AI_FULL_CREATIVE"
                              : topicPhotoMode
                        }
                        onChange={(e) => {
                          const nextMode = e.target.value as AIPhotoMode;
                          setTopicPhotoMode(nextMode);
                          if (nextMode === "RAW_VIDEO") {
                            setTopicFormat("SINGLE");
                            setTopicPublishTargets((prev) => ({
                              ...prev,
                              ig_reels:
                                prev.ig_reels || prev.fb_reels
                                  ? prev.ig_reels
                                  : true,
                              fb_reels:
                                prev.ig_reels || prev.fb_reels
                                  ? prev.fb_reels
                                  : true,
                            }));
                          }
                        }}
                        className="w-full min-w-0 max-w-full truncate rounded-lg border border-cyan-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                      >
                        <option value="NONE">
                          1 - Padrão (Cards originais)
                        </option>
                        <option value="RAW_ART">
                          2 - Arte Pronta (Imagem limpa)
                        </option>
                        {allowAiPhotoInPlan && (
                          <option value="AI_FULL_CREATIVE">
                            3 - 100% IA (Prompt Livre)
                          </option>
                        )}
                        <option value="RAW_VIDEO">
                          4 - Vídeo Pronto (MP4 limpo)
                        </option>
                      </select>
                    </div>
                    {!allowAiPhotoInPlan && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
                        🔒 Criação/edição de imagem com IA (Foto com IA) bloqueada no plano{" "}
                        <strong>{workspace.plan.name}</strong>. Use 1 - Padrão, 2 - Arte Pronta ou 4 - Vídeo Pronto.
                      </p>
                    )}
                    <p className="text-[11px] text-cyan-900/80">
                      {isCreativeAiPhotoMode(topicPhotoMode) ? (
                        <>
                          <strong>Modo 3 — 100% IA (Prompt Livre):</strong> o campo{" "}
                          <strong>Prompt / Briefing</strong> comanda toda a arte
                          (sem layout fixo, preço ou logo forçados — se quiser texto,
                          preço ou botão na imagem, peça no próprio prompt).
                        </>
                      ) : topicPhotoMode === "RAW_VIDEO" ? (
                        <>
                          <strong>Modo 4 — Vídeo Pronto (MP4 limpo):</strong>{" "}
                          publica seus vídeos MP4 na fila (até 100 MB cada, direto
                          no R2) sem regravar mídia. Gera apenas legenda e hashtags
                          com IA e divide vídeos &gt; 60s automaticamente em partes
                          de 59s nos Stories.
                        </>
                      ) : topicPhotoMode === "RAW_ART" ? (
                        <>
                          <strong>Modo 2 — Arte Pronta (Imagem limpa):</strong>{" "}
                          publica suas fotos/artes na sequência exata sem alterações
                          (em carrossel, usa a sequência de slides disponíveis).
                        </>
                      ) : (
                        <>
                          <strong>Modo 1 — Padrão (Cards originais):</strong> mantém
                          o card original da marca e insere a foto da fila em coluna ao
                          lado dos benefícios percorrendo todas as fotos enviadas.
                        </>
                      )}
                    </p>
                    {(topicPhotoMode === "RAW_ART" ||
                      topicPhotoMode === "RAW_VIDEO") && (
                      <div className="min-w-0 max-w-full space-y-2.5 rounded-lg border border-cyan-200/80 bg-white/90 p-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-cyan-900">
                            {topicPhotoMode === "RAW_VIDEO"
                              ? "Ao terminar todos os vídeos enviados"
                              : "Ao terminar todas as fotos enviadas"}
                          </label>
                          <select
                            value={topicRawArtQueueMode}
                            onChange={(e) =>
                              setTopicRawArtQueueMode(
                                e.target.value as TopicRawArtQueueMode
                              )
                            }
                            className="mt-1 w-full min-w-0 max-w-full truncate rounded-lg border border-cyan-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                          >
                            <option value="LOOP">
                              Repetir a fila em loop (contínuo)
                            </option>
                            <option value="PAUSE_WHEN_DONE">
                              {topicPhotoMode === "RAW_VIDEO"
                                ? "Pausar assunto automaticamente quando todos forem postados 1x"
                                : "Pausar assunto automaticamente quando todas forem postadas 1x"}
                            </option>
                          </select>
                        </div>
                        <label className="flex cursor-pointer items-start gap-2 text-[11px] text-slate-700">
                          <input
                            type="checkbox"
                            checked={topicRawArtVisionCaption}
                            onChange={(e) =>
                              setTopicRawArtVisionCaption(e.target.checked)
                            }
                            className="mt-0.5 h-3.5 w-3.5 rounded border-cyan-300 text-indigo-600"
                          />
                          <span>
                            <strong>
                              {topicPhotoMode === "RAW_VIDEO"
                                ? "Leitura visual da capa do vídeo pela IA (Vision)"
                                : "Leitura visual da arte pela IA (Vision)"}
                            </strong>
                            <span className="block text-[10px] text-slate-500">
                              {topicPhotoMode === "RAW_VIDEO"
                                ? "A IA lê a capa do vídeo da vez (e a nota de contexto individual, se houver) para escrever uma legenda sob medida."
                                : "A IA lê a imagem da vez (produto, oferta e texto visível) para escrever uma legenda sob medida."}
                            </span>
                          </span>
                        </label>
                      </div>
                    )}
                    {isCreativeAiPhotoMode(topicPhotoMode) && (
                      <div className="min-w-0 max-w-full rounded-lg border border-cyan-200/80 bg-white/80 p-2.5">
                        <label className="block text-[11px] font-bold text-cyan-900">
                          Uso das Fotos do Assunto na IA
                        </label>
                        <select
                          value={topicPhotoUsageMode}
                          onChange={(e) =>
                            setTopicPhotoUsageMode(
                              e.target.value as TopicPhotoUsageMode
                            )
                          }
                          className="mt-1 w-full min-w-0 max-w-full truncate rounded-lg border border-cyan-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                        >
                          <option value="MULTI_REFERENCE">
                            Multi-Referência (até 6 fotos ativas ou do zero)
                          </option>
                          <option value="SINGLE_QUEUE">
                            Fila sem Repetição (1 foto diferente por post)
                          </option>
                          <option value="NO_PHOTO">
                            Sem anexar foto (gerar 100% pelo Prompt)
                          </option>
                        </select>
                      </div>
                    )}
                    <ServiceOverrideModelGuide
                      serviceKey="post_copy"
                      value={topicTextAi}
                      onChange={setTopicTextAi}
                      defaultPreference={
                        resolveCompanyAIServicePreferences(
                          workspace?.integrations
                        ).post_copy
                      }
                      keyAvailability={{
                        gemini: Boolean(workspace?.integrations.has_gemini_key),
                        openai: Boolean(workspace?.integrations.has_openai_key),
                        claude: Boolean(
                          workspace?.integrations.has_anthropic_key
                        ),
                      }}
                      allowMultiAi={allowMultiAiInPlan}
                      lockedProvider={singleAllowedAiProvider}
                      allowDefault
                    />

                    {allowAiPhotoInPlan && isCreativeAiPhotoMode(topicPhotoMode) && (
                      <ServiceOverrideModelGuide
                        serviceKey="creative_image"
                        value={topicImageAi}
                        onChange={setTopicImageAi}
                        defaultPreference={
                          resolveCompanyAIServicePreferences(
                            workspace?.integrations
                          ).creative_image
                        }
                        keyAvailability={{
                          gemini: Boolean(
                            workspace?.integrations.has_gemini_key
                          ),
                          openai: Boolean(
                            workspace?.integrations.has_openai_key
                          ),
                        }}
                        allowMultiAi={allowMultiAiInPlan}
                        lockedProvider={singleAllowedAiProvider}
                        allowDefault
                      />
                    )}
                  </div>

                  {isDemoAccount ? (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-3 text-xs text-indigo-900">
                      <strong>Conta Demonstração protegida:</strong> os assuntos e horários modelo (Sistema PilotFlow, Calçados, Moda Íntima e Jeans) já estão configurados na agenda semanal. Vá na aba <strong>Estúdio</strong> para simular gerações com custo zero.
                    </div>
                  ) : (
                    !hasAllMandatoryIntegrations && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <span>
                          <strong>Integração pendente:</strong> para salvar
                          assuntos no agendador automático, conecte{" "}
                          {!hasClientOwnAiKey
                            ? "sua Chave de IA, "
                            : ""}
                          {!hasAnySocialNetworkConnected
                            ? "pelo menos 1 rede social (Instagram/Facebook ou TikTok)"
                            : ""}
                          .
                        </span>
                        <button
                          type="button"
                          onClick={() => setClientTab("integrations")}
                          className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                        >
                          Ir para Integrações →
                        </button>
                      </div>
                    )
                  )}

                  {topicPhotoMode !== "RAW_ART" &&
                    topicPhotoMode !== "RAW_VIDEO" && (
                    <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5">
                      <div>
                        <p className="text-xs font-extrabold text-teal-950">
                          Automação de Repostagem (0 MB no R2 • Sem regravar mídia)
                        </p>
                      <p className="mt-0.5 text-[11px] text-teal-900/80">
                        Reutiliza os links já salvos no R2 nos horários deste assunto sem gerar novas imagens nem gastar armazenamento.
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700">
                        Modo de Repostagem
                      </label>
                      <select
                        value={topicRepostMode}
                        onChange={(e) =>
                          setTopicRepostMode(e.target.value as TopicRepostMode)
                        }
                        className="mt-1 w-full rounded-lg border border-teal-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                      >
                        <option value="OFF">
                          Desativado (Sempre criar arte nova)
                        </option>
                        <option value="REPOST_ONLY">
                          Só Repostar Acervo Existente (0 MB no R2 / R$ 0 IA de imagem)
                        </option>
                        <option value="AFTER_POOL">
                          Repostar após atingir X criativos no acervo
                        </option>
                      </select>
                    </div>
                    {topicRepostMode !== "OFF" && (
                      <div className="space-y-3">
                        {topicRepostMode === "AFTER_POOL" && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              Meta do acervo (X criativos publicados)
                            </label>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                max={200}
                                value={topicRepostTargetPool}
                                onChange={(e) =>
                                  setTopicRepostTargetPool(
                                    Math.max(
                                      1,
                                      Math.min(200, Number(e.target.value) || 1)
                                    )
                                  )
                                }
                                className="w-24 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                              />
                              {([5, 10, 15, 30] as const).map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => setTopicRepostTargetPool(n)}
                                  className={`rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                                    topicRepostTargetPool === n
                                      ? "border-teal-600 bg-teal-600 text-white"
                                      : "border-teal-200 bg-white text-teal-800 hover:bg-teal-100"
                                  }`}
                                >
                                  {n}
                                </button>
                              ))}
                            </div>
                            {editingTopicId && (
                              <p className="mt-1 text-[10px] font-semibold text-teal-800">
                                Publicados neste assunto:{" "}
                                {
                                  workspace.posts.filter(
                                    (p) =>
                                      p.topic_id === editingTopicId &&
                                      p.status === "PUBLISHED" &&
                                      p.image_urls_json.length > 0 &&
                                      !p.content_json?.is_repost &&
                                      !p.content_json?.exclude_from_repost
                                  ).length
                                }{" "}
                                criativo(s) únicos registrados no histórico.
                              </p>
                            )}

                            <div className="mt-3 space-y-2.5 rounded-lg border border-teal-200/80 bg-white/80 p-3">
                              <p className="text-[11px] font-extrabold text-teal-950">
                                Ciclo após atingir {topicRepostTargetPool}{" "}
                                criativos (do {topicRepostTargetPool + 1}º em
                                diante)
                              </p>
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                  <label className="block text-[11px] font-bold text-slate-700">
                                    Repostar quantos seguidos
                                  </label>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={1}
                                      max={200}
                                      value={topicRepostCycleReposts}
                                      onChange={(e) =>
                                        setTopicRepostCycleReposts(
                                          Math.max(
                                            1,
                                            Math.min(
                                              200,
                                              Number(e.target.value) || 1
                                            )
                                          )
                                        )
                                      }
                                      className="w-20 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                                    />
                                    {([3, 6, 10] as const).map((n) => (
                                      <button
                                        key={n}
                                        type="button"
                                        onClick={() =>
                                          setTopicRepostCycleReposts(n)
                                        }
                                        className={`rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                                          topicRepostCycleReposts === n
                                            ? "border-teal-600 bg-teal-600 text-white"
                                            : "border-teal-200 bg-white text-teal-800 hover:bg-teal-100"
                                        }`}
                                      >
                                        {n}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div>
                                  <label className="block text-[11px] font-bold text-slate-700">
                                    Depois criar quantos novos
                                  </label>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      max={50}
                                      value={topicRepostCycleNew}
                                      onChange={(e) => {
                                        const raw = Number(e.target.value);
                                        setTopicRepostCycleNew(
                                          Number.isFinite(raw)
                                            ? Math.max(
                                                0,
                                                Math.min(50, Math.round(raw))
                                              )
                                            : 0
                                        );
                                      }}
                                      className="w-20 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                                    />
                                    {([0, 1, 2, 3] as const).map((n) => (
                                      <button
                                        key={n}
                                        type="button"
                                        onClick={() =>
                                          setTopicRepostCycleNew(n)
                                        }
                                        className={`rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                                          topicRepostCycleNew === n
                                            ? "border-teal-600 bg-teal-600 text-white"
                                            : "border-teal-200 bg-white text-teal-800 hover:bg-teal-100"
                                        }`}
                                      >
                                        {n}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                              <p className="rounded-md bg-teal-50 px-2.5 py-1.5 text-[10px] font-semibold text-teal-900">
                                {topicRepostCycleNew === 0
                                  ? `Deixando em 0: após o ${topicRepostTargetPool}º criativo, ele ficará SÓ repostando em fila circular e não criará mais artes novas.`
                                  : `Ciclo ativo: monta ${topicRepostTargetPool} criativos iniciais → do ${topicRepostTargetPool + 1}º em diante reposta ${topicRepostCycleReposts} seguidos → cria ${topicRepostCycleNew} novo(s) → repete.`}
                              </p>
                            </div>
                          </div>
                        )}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              Legenda na Repostagem
                            </label>
                            <select
                              value={topicRepostCaptionMode}
                              onChange={(e) =>
                                setTopicRepostCaptionMode(
                                  e.target.value as TopicRepostCaptionMode
                                )
                              }
                              className="mt-1 w-full rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-teal-500"
                            >
                              <option value="SAME">
                                Mesma legenda original (Custo zero total)
                              </option>
                              <option value="NEW_AI">
                                Gerar nova legenda com IA (mesma imagem)
                              </option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              Não repetir a mesma arte antes de
                            </label>
                            <select
                              value={topicRepostMinDays}
                              onChange={(e) =>
                                setTopicRepostMinDays(Number(e.target.value) || 15)
                              }
                              className="mt-1 w-full rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-teal-500"
                            >
                              <option value={3}>3 dias</option>
                              <option value={7}>7 dias</option>
                              <option value={15}>15 dias</option>
                              <option value={30}>30 dias</option>
                              <option value={60}>60 dias</option>
                            </select>
                          </div>
                        </div>
                        <p className="text-[10px] text-teal-900/80">
                          Se todas as imagens deste assunto forem apagadas do R2 no modo &quot;Só Repostar&quot;, o sistema pula a postagem e avisa no Dashboard sem gastar IA nem R2.
                        </p>
                        {editingTopicId && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-teal-200/70 pt-2.5">
                            <span className="text-[10px] font-semibold text-teal-900/80">
                              Salve o assunto antes de testar o disparo automático.
                            </span>
                            <button
                              type="button"
                              disabled={
                                testingTopicRepost ||
                                savingTopic ||
                                isDemoAccount
                              }
                              onClick={() => void handleTestTopicRepostNow()}
                              className="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-[11px] font-bold text-teal-800 shadow-2xs transition hover:bg-teal-100 disabled:opacity-50"
                            >
                              {testingTopicRepost
                                ? "Testando rodada..."
                                : "▶ Testar Rodada de Repost Agora"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={topicActive}
                        onChange={(e) => setTopicActive(e.target.checked)}
                      />
                      Assunto ativo no agendador automático
                    </label>
                    <button
                      type="submit"
                      disabled={
                        savingTopic ||
                        !hasAllMandatoryIntegrations ||
                        (!editingTopicId && topicLimitReached)
                      }
                      className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 text-center text-xs font-bold text-white shadow-md disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      {savingTopic
                        ? "Salvando..."
                        : !editingTopicId && topicLimitReached
                          ? `Limite atingido (${workspace.topics.length}/${maxTopicsInPlan})`
                          : "Salvar Assunto"}
                    </button>
                  </div>
                </form>
              </div>
              </div>
            )}

            {/* ---------- ABA 3: ESTÚDIO MANUAL & PREVIEW EDITÁVEL ---------- */}
            {clientTab === "studio" && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 lg:col-span-5">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Estúdio de Criação Manual
                  </h2>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-600">
                        Basear em Assunto Cadastrado ou Prompt Livre
                      </label>
                      {studioTopicId !== "__free__" && (
                        <button
                          type="button"
                          onClick={() => {
                            const found = workspace?.topics.find(
                              (t) => t.id === studioTopicId
                            );
                            if (found) {
                              applyTopicFieldsToStudio(
                                found,
                                Boolean(
                                  workspace?.integrations.has_tiktok_token
                                )
                              );
                              setStudioTopicSyncNotice(
                                `Campos de "${found.title}" recarregados para a próxima geração (prévia atual mantida).`
                              );
                            }
                          }}
                          className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                          title="Recarregar as configurações salvas deste assunto para a próxima geração"
                        >
                          ↻ Recarregar Assunto
                        </button>
                      )}
                    </div>
                    <select
                      value={studioTopicId}
                      onChange={(e) => handleSelectStudioTopic(e.target.value)}
                      className="mt-1 w-full max-w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500"
                    >
                      <option value="__free__">
                        Prompt Livre Avulso (Escrever agora)
                      </option>
                      {workspace.topics
                        .filter((t) => t.is_active || t.id === studioTopicId)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                            {!t.is_active ? " (Pausado)" : ""}
                          </option>
                        ))}
                    </select>
                    {studioTopicSyncNotice && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800">
                        <span>{studioTopicSyncNotice}</span>
                        <button
                          type="button"
                          onClick={() => setStudioTopicSyncNotice(null)}
                          className="shrink-0 font-bold underline opacity-75"
                        >
                          OK
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-600">
                        Prompt para a IA (Arte, Diferenciais e Legenda)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setShowStudioPromptGuide((prev) => !prev)
                        }
                        className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        {showStudioPromptGuide ? "Fechar guia" : "Guia de Prompt"}
                      </button>
                    </div>
                    {showStudioPromptGuide && (
                      <PromptGuidePanel
                        hasExistingText={Boolean(studioPrompt.trim())}
                        onReplace={(tpl) => {
                          setStudioPrompt(tpl);
                          setShowStudioPromptGuide(false);
                        }}
                        onAppend={(tpl) => {
                          setStudioPrompt((prev) =>
                            prev.trim() ? `${prev.trim()}\n\n${tpl}` : tpl
                          );
                          setShowStudioPromptGuide(false);
                        }}
                        onClose={() => setShowStudioPromptGuide(false)}
                      />
                    )}
                    <textarea
                      rows={5}
                      value={studioPrompt}
                      onChange={(e) => setStudioPrompt(e.target.value)}
                      placeholder="Descreva ou cole o prompt completo com oferta, regras e diferenciais para a IA gerar a imagem e a legenda..."
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      value={studioPrice}
                      onChange={(e) => setStudioPrice(e.target.value)}
                      placeholder="Preço (ex: 12x R$149,90)"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                    />
                    <div>
                      <select
                        value={
                          !allowCarouselInPlan && studioFormat === "CAROUSEL"
                            ? "SINGLE"
                            : studioFormat
                        }
                        onChange={(e) =>
                          setStudioFormat(e.target.value as PostFormat)
                        }
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
                      >
                        <option value="SINGLE">Imagem Única</option>
                        {allowCarouselInPlan && (
                          <option value="CAROUSEL">Carrossel</option>
                        )}
                      </select>
                      {!allowCarouselInPlan && (
                        <p className="mt-1 text-[10px] font-semibold text-amber-700">
                          🔒 Carrossel bloqueado no plano {workspace.plan.name}.
                        </p>
                      )}
                    </div>
                    {allowCarouselInPlan && studioFormat === "CAROUSEL" && (
                      <input
                        type="number"
                        min={2}
                        max={8}
                        value={studioSlides}
                        onChange={(e) =>
                          setStudioSlides(Number(e.target.value))
                        }
                        title="Quantidade de slides (2 a 8)"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                      />
                    )}
                  </div>

                  {/* Seletor de Redes Sociais e Posicionamentos */}
                  <PublishTargetsSelector
                    value={studioPublishTargets}
                    onChange={(next) => {
                      setStudioPublishTargets(next);
                      setStudioRatio(deriveRatioFromTargets(next));
                      setStudioPublishToStories(
                        Boolean(next.ig_stories || next.fb_stories)
                      );
                    }}
                    availableNetworks={{
                      instagram: Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.ig_user_id
                      ),
                      facebook: Boolean(
                        workspace.integrations.has_meta_token &&
                        workspace.integrations.fb_page_id
                      ),
                      tiktok: Boolean(workspace.integrations.has_tiktok_token),
                    }}
                    onOpenIntegrations={() => setClientTab("integrations")}
                  />

                  {(studioPublishTargets.ig_reels ||
                    studioPublishTargets.fb_reels) && (
                    <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/60 p-3">
                      <span className="block text-xs font-extrabold text-purple-950">
                        Configuração do Vídeo Reels (1080×1920 MP4)
                      </span>
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                        <label className="text-[11px] font-semibold text-purple-900">
                          Trilha Sonora Automática:
                        </label>
                        <select
                          value={studioReelsAudioMood}
                          onChange={(e) =>
                            setStudioReelsAudioMood(
                              e.target.value as
                                | "none"
                                | "energetic"
                                | "calm"
                                | "corporate"
                            )
                          }
                          aria-label="Trilha Sonora Automática do Reels"
                          className="rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                        >
                          <option value="energetic">
                            Energético (Pulso Dinâmico)
                          </option>
                          <option value="corporate">
                            Corporativo (Moderno &amp; Limpo)
                          </option>
                          <option value="calm">
                            Calmo (Ambiente Suave)
                          </option>
                          <option value="none">Sem áudio (Mudo)</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setShowReelsAudioTips((prev) => !prev)
                        }
                        className="text-left text-[11px] font-bold text-purple-700 transition hover:text-purple-900"
                      >
                        {showReelsAudioTips
                          ? "Ocultar qual trilha atrai mais o público ▲"
                          : "Ver qual trilha atrai mais o público (Dicas de alcance) ▼"}
                      </button>
                      {showReelsAudioTips && (
                        <div className="space-y-2 rounded-lg border border-purple-200/80 bg-white p-3 text-[11px] leading-relaxed text-slate-700">
                          <div
                            className={`rounded-md p-2 ${studioReelsAudioMood === "energetic"
                              ? "bg-purple-50/90 ring-1 ring-purple-200"
                              : ""
                              }`}
                          >
                            <p className="font-extrabold text-slate-900">
                              1. Energético (Pulso Dinâmico) — Melhor escolha
                              geral para atenção rápida
                            </p>
                            <p className="mt-0.5 text-slate-600">
                              Segura melhor os{" "}
                              <strong>3 primeiros segundos</strong> (métrica
                              principal do algoritmo).{" "}
                              <strong>Ideal para:</strong> promoções, ofertas
                              com preço, delivery/gastronomia, moda, lojas,
                              academias, eventos e anúncios diretos.
                            </p>
                          </div>
                          <div
                            className={`rounded-md p-2 ${studioReelsAudioMood === "corporate"
                              ? "bg-purple-50/90 ring-1 ring-purple-200"
                              : ""
                              }`}
                          >
                            <p className="font-extrabold text-slate-900">
                              2. Corporativo (Moderno &amp; Limpo) — Melhor para
                              autoridade e B2B/serviços
                            </p>
                            <p className="mt-0.5 text-slate-600">
                              Passa credibilidade sem cansar nem parecer
                              &ldquo;barulhento&rdquo;.{" "}
                              <strong>Ideal para:</strong> softwares/sites,
                              SaaS, imóveis/locação, clínicas, escritórios,
                              consultorias e serviços de ticket médio/alto.
                            </p>
                          </div>
                          <div
                            className={`rounded-md p-2 ${studioReelsAudioMood === "calm"
                              ? "bg-purple-50/90 ring-1 ring-purple-200"
                              : ""
                              }`}
                          >
                            <p className="font-extrabold text-slate-900">
                              3. Calmo (Ambiente Suave) — Melhor para estética e
                              conexão
                            </p>
                            <p className="mt-0.5 text-slate-600">
                              Cria clima agradável para vídeos visuais mais
                              contemplativos. <strong>Ideal para:</strong>{" "}
                              pousadas/chácaras/lazer, arquitetura, decoração,
                              estética/bem-estar e conteúdo educativo.
                            </p>
                          </div>
                          <div
                            className={`rounded-md p-2 ${studioReelsAudioMood === "none"
                              ? "bg-purple-50/90 ring-1 ring-purple-200"
                              : ""
                              }`}
                          >
                            <p className="font-extrabold text-slate-900">
                              4. Sem áudio (Mudo) — Use apenas se for editar no
                              celular
                            </p>
                            <p className="mt-0.5 text-slate-600">
                              Vídeos mudos perdem retenção no Reels orgânico. Só
                              vale usar se você for <strong>baixar o MP4</strong>{" "}
                              para colocar uma música em alta direto pelo app do
                              Instagram antes de postar.
                            </p>
                          </div>
                          <div className="rounded-md border border-indigo-100 bg-indigo-50/60 p-2 text-indigo-950">
                            <strong>💡 Dica de alcance:</strong> usar formato{" "}
                            <strong>Carrossel (3 a 5 slides)</strong> junto com{" "}
                            <strong>Reel (Vídeo)</strong> cria várias cenas com
                            transições suaves e aumenta o tempo assistido!
                          </div>
                        </div>
                      )}
                      {!workspace.integrations.reels_renderer_ready && (
                        <p className="text-[11px] text-amber-900">
                          Geração de vídeo Reels temporariamente indisponível no
                          servidor — contate o suporte caso precise ativar.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Modo de Geração + Imagem Opcional (R2) */}
                  <div className="min-w-0 max-w-full space-y-2.5 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words text-xs font-bold text-slate-700">
                        Modo de Criação de Texto e{" "}
                        {studioPhotoMode === "RAW_VIDEO" ? "Vídeo" : "Imagem"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {studioPhotoMode === "RAW_VIDEO" ? (
                          <>
                            {studioManualVideo && (
                              <button
                                type="button"
                                onClick={() => setStudioManualVideo(null)}
                                className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Remover Vídeo
                              </button>
                            )}
                            {studioPhotoBase64 && (
                              <button
                                type="button"
                                onClick={() => setStudioPhotoBase64(null)}
                                className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Remover Capa
                              </button>
                            )}
                            <label
                              className={`cursor-pointer rounded-lg bg-cyan-50 px-2.5 py-1 text-[11px] font-bold text-cyan-800 hover:bg-cyan-100 ${
                                uploadingStudioVideoProgress
                                  ? "pointer-events-none opacity-60"
                                  : ""
                              }`}
                            >
                              {uploadingStudioVideoProgress ||
                                "Selecionar Vídeo MP4"}
                              <input
                                type="file"
                                accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  if (f) void handleSelectStudioManualVideo(f);
                                }}
                              />
                            </label>
                            <label className="cursor-pointer rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100">
                              Capa (opcional)
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  if (!f) return;
                                  if (f.size > MAX_PHOTO_UPLOAD_BYTES) {
                                    setGlobalNotice({
                                      type: "error",
                                      text: "Capa acima do limite máximo de 10 MB.",
                                    });
                                    return;
                                  }
                                  const { base64, contentType } =
                                    await fileToBase64(f);
                                  setStudioPhotoBase64(base64);
                                  setStudioPhotoType(contentType);
                                }}
                              />
                            </label>
                          </>
                        ) : (
                          <>
                            {studioPhotoBase64 && (
                              <button
                                type="button"
                                onClick={() => setStudioPhotoBase64(null)}
                                className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Remover Imagem
                              </button>
                            )}
                            <label className="cursor-pointer rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700">
                              Selecionar Imagem
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  if (!f) return;
                                  if (f.size > MAX_PHOTO_UPLOAD_BYTES) {
                                    setGlobalNotice({
                                      type: "error",
                                      text: "Imagem acima do limite máximo de 10 MB por foto. Reduza o arquivo antes de enviar.",
                                    });
                                    return;
                                  }
                                  const { base64, contentType, width, height } =
                                    await fileToBase64(f);
                                  if (width && height) {
                                    const dimError = validatePhotoDimensions(
                                      width,
                                      height,
                                      f.name
                                    );
                                    if (dimError) {
                                      setGlobalNotice({
                                        type: "error",
                                        text: dimError,
                                      });
                                      return;
                                    }
                                  }
                                  if (
                                    (!width ||
                                      !height ||
                                      base64.length >
                                        MAX_SINGLE_REQUEST_BASE64_LEN) &&
                                    workspace
                                  ) {
                                    try {
                                      const uploadPayload =
                                        await preparePhotoUploadPayload({
                                          file: f,
                                          base64,
                                          contentType,
                                          companyId: workspace.company.id,
                                        });
                                      const optRes = await fetch(
                                        "/api/saas/state",
                                        {
                                          method: "POST",
                                          headers: {
                                            "Content-Type": "application/json",
                                          },
                                          body: JSON.stringify({
                                            action: "optimize_studio_photo",
                                            companyId: workspace.company.id,
                                            ...uploadPayload,
                                          }),
                                        }
                                      );
                                      const optData = (await optRes
                                        .json()
                                        .catch(() => ({}))) as {
                                        dataUrl?: string;
                                        contentType?: string;
                                        error?: string;
                                      };
                                      if (!optRes.ok || !optData.dataUrl) {
                                        throw new Error(
                                          optData.error ||
                                            `Não foi possível processar "${f.name}" (HTTP ${optRes.status}).`
                                        );
                                      }
                                      setStudioPhotoBase64(optData.dataUrl);
                                      setStudioPhotoType(
                                        optData.contentType || "image/jpeg"
                                      );
                                    } catch (optErr) {
                                      setGlobalNotice({
                                        type: "error",
                                        text:
                                          optErr instanceof Error
                                            ? optErr.message
                                            : "Erro ao processar foto no servidor.",
                                      });
                                      return;
                                    }
                                  } else {
                                    setStudioPhotoBase64(base64);
                                    setStudioPhotoType(contentType);
                                  }
                                  if (studioPhotoMode === "NONE") {
                                    setStudioPhotoMode("RAW_ART");
                                  }
                                }}
                              />
                            </label>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-600">
                      {studioPhotoMode === "RAW_VIDEO"
                        ? "Aceita MP4/MOV/WebM até 100 MB por vídeo (envio direto ao R2). Se não selecionar um vídeo manual, o Estúdio usa o próximo vídeo da fila do Assunto selecionado. A capa é gerada automaticamente ou você pode subir uma capa opcional."
                        : PHOTO_UPLOAD_SPEC_TEXT}
                    </p>
                    {studioPhotoMode === "RAW_VIDEO" && studioManualVideo && (
                      <p className="text-[11px] font-semibold text-emerald-700">
                        Vídeo manual pronto: {studioManualVideo.name} (
                        {formatVideoDuration(studioManualVideo.durationSec)} •{" "}
                        {formatVideoSizeMb(studioManualVideo.sizeBytes)})
                      </p>
                    )}
                    {studioPhotoBase64 && (
                      <p className="text-[11px] font-semibold text-emerald-700">
                        {studioPhotoMode === "RAW_VIDEO"
                          ? "Capa personalizada carregada (substitui a capa automática do vídeo neste post)!"
                          : "Imagem manual carregada pronta para envio ao R2 (substitui o kit do assunto neste post)!"}
                      </p>
                    )}
                    {(studioPhotoMode === "RAW_VIDEO"
                      ? !studioManualVideo
                      : !studioPhotoBase64) &&
                      studioTopicId !== "__free__" &&
                      !(
                        studioPhotoMode === "AI_FULL_CREATIVE" &&
                        studioPhotoUsageMode === "NO_PHOTO"
                      ) &&
                      (() => {
                        const isStudioRawVideo = studioPhotoMode === "RAW_VIDEO";
                        const activeTopicKit = (workspace?.photos || [])
                          .filter(
                            (p) =>
                              p.topic_id === studioTopicId &&
                              p.include_in_ai !== false &&
                              (isStudioRawVideo
                                ? (p.media_type || "IMAGE") === "VIDEO"
                                : (p.media_type || "IMAGE") !== "VIDEO")
                          )
                          .sort(
                            (a, b) =>
                              new Date(a.created_at).getTime() -
                              new Date(b.created_at).getTime()
                          );
                        if (activeTopicKit.length === 0) return null;
                        return (
                          <div className="rounded-lg border border-cyan-200 bg-cyan-50/70 p-2">
                            <p className="text-[11px] font-semibold text-cyan-900">
                              {isStudioRawVideo
                                ? `Fila de Vídeos deste assunto (${activeTopicKit.length} vídeo(s) ativo(s), em sequência sem repetição):`
                                : `Kit Visual deste assunto (${activeTopicKit.length} foto(s) ativa(s)${
                                    isCreativeAiPhotoMode(studioPhotoMode)
                                      ? studioPhotoUsageMode === "SINGLE_QUEUE"
                                        ? ", 1 foto da fila por geração"
                                        : `, até ${Math.min(6, activeTopicKit.length)} sorteadas em rodízio na IA`
                                      : ", em sequência sem repetição"
                                  }):`}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {activeTopicKit.map((kp, kIdx) => (
                                <button
                                  key={kp.id}
                                  type="button"
                                  onClick={() =>
                                    isStudioRawVideo
                                      ? setVideoPreviewModal({
                                          url: kp.original_url,
                                          title:
                                            kp.label ||
                                            `Fila de Vídeos — Vídeo #${kIdx + 1}`,
                                        })
                                      : setLightboxState({
                                          images: activeTopicKit.map(
                                            (item) =>
                                              item.enhanced_url ||
                                              item.original_url
                                          ),
                                          title:
                                            kp.label ||
                                            `Kit Visual — Foto #${kIdx + 1}`,
                                          initialIndex: kIdx,
                                        })
                                  }
                                  className="group relative h-10 w-10 cursor-pointer overflow-hidden rounded border border-cyan-200 bg-slate-900"
                                  title={
                                    isStudioRawVideo
                                      ? `${kp.label || `Vídeo #${kIdx + 1}`} — Clique para assistir`
                                      : kp.label
                                        ? `${kp.label} — Clique para ampliar`
                                        : `Foto #${kIdx + 1} — Clique para ampliar`
                                  }
                                >
                                  {kp.enhanced_url || !isStudioRawVideo ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                      src={kp.enhanced_url || kp.original_url}
                                      alt={kp.label || `Ref ${kIdx + 1}`}
                                      className="h-full w-full object-cover transition group-hover:scale-105"
                                    />
                                  ) : (
                                    <span className="flex h-full w-full items-center justify-center text-xs font-bold text-white">
                                      ▶
                                    </span>
                                  )}
                                  <span className="pointer-events-none absolute bottom-0 left-0 bg-slate-900/75 px-1 text-[8px] font-bold text-white">
                                    {isStudioRawVideo
                                      ? `▶ ${formatVideoDuration(kp.duration_sec)}`
                                      : `#${kIdx + 1}`}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                    <select
                      value={
                        !allowAiPhotoInPlan &&
                        isPlanAiPhotoRequired(studioPhotoMode)
                          ? "NONE"
                          : studioPhotoMode === "AI_REAL_PHOTOS"
                            ? "AI_FULL_CREATIVE"
                            : studioPhotoMode
                      }
                      onChange={(e) => {
                        const nextMode = e.target.value as AIPhotoMode;
                        setStudioPhotoMode(nextMode);
                        if (nextMode === "RAW_VIDEO") {
                          setStudioFormat("SINGLE");
                          setStudioPublishTargets((prev) => ({
                            ...prev,
                            ig_reels:
                              prev.ig_reels || prev.fb_reels
                                ? prev.ig_reels
                                : true,
                            fb_reels:
                              prev.ig_reels || prev.fb_reels
                                ? prev.fb_reels
                                : true,
                          }));
                        } else {
                          setStudioManualVideo(null);
                        }
                      }}
                      className="w-full max-w-full truncate rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold"
                    >
                      <option value="NONE">
                        1 - Padrão (Cards originais)
                      </option>
                      <option value="RAW_ART">
                        2 - Arte Pronta (Imagem limpa)
                      </option>
                      {allowAiPhotoInPlan && (
                        <option value="AI_FULL_CREATIVE">
                          3 - 100% IA (Prompt Livre)
                        </option>
                      )}
                      <option value="RAW_VIDEO">
                        4 - Vídeo Pronto (MP4 limpo)
                      </option>
                    </select>
                    {!allowAiPhotoInPlan && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
                        🔒 Foto/Criativo com IA bloqueado no plano{" "}
                        <strong>{workspace.plan.name}</strong>. Use 1 - Padrão, 2 - Arte Pronta ou 4 - Vídeo Pronto.
                      </p>
                    )}
                    {isCreativeAiPhotoMode(studioPhotoMode) && (
                      <div className="rounded-lg border border-slate-200 bg-white p-2">
                        <label className="block text-[11px] font-bold text-slate-700">
                          Uso de Fotos na IA deste Post
                        </label>
                        <select
                          value={studioPhotoUsageMode}
                          onChange={(e) =>
                            setStudioPhotoUsageMode(
                              e.target.value as TopicPhotoUsageMode
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"
                        >
                          <option value="MULTI_REFERENCE">
                            Usar Kit Visual (até 6 fotos ativas ou do zero se não houver)
                          </option>
                          <option value="SINGLE_QUEUE">
                            Fila sem Repetição (apenas 1 foto do assunto)
                          </option>
                          <option value="NO_PHOTO">
                            Sem anexar foto (gerar 100% do zero pelo Prompt)
                          </option>
                        </select>
                      </div>
                    )}
                    <ServiceOverrideModelGuide
                      serviceKey="post_copy"
                      value={studioTextAi}
                      onChange={setStudioTextAi}
                      defaultPreference={
                        resolveCompanyAIServicePreferences(
                          workspace?.integrations
                        ).post_copy
                      }
                      keyAvailability={{
                        gemini: Boolean(workspace?.integrations.has_gemini_key),
                        openai: Boolean(workspace?.integrations.has_openai_key),
                        claude: Boolean(
                          workspace?.integrations.has_anthropic_key
                        ),
                      }}
                      allowMultiAi={allowMultiAiInPlan}
                      lockedProvider={singleAllowedAiProvider}
                      allowDefault
                    />

                    {allowAiPhotoInPlan && isCreativeAiPhotoMode(studioPhotoMode) && (
                      <ServiceOverrideModelGuide
                        serviceKey="creative_image"
                        value={studioImageAi}
                        onChange={setStudioImageAi}
                        defaultPreference={
                          resolveCompanyAIServicePreferences(
                            workspace?.integrations
                          ).creative_image
                        }
                        keyAvailability={{
                          gemini: Boolean(
                            workspace?.integrations.has_gemini_key
                          ),
                          openai: Boolean(
                            workspace?.integrations.has_openai_key
                          ),
                        }}
                        allowMultiAi={allowMultiAiInPlan}
                        lockedProvider={singleAllowedAiProvider}
                        allowDefault
                      />
                    )}
                  </div>

                  {studioCreditAlert && (
                    <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900">
                      <p className="font-extrabold">
                        {studioCreditAlert.message}
                      </p>
                      <p className="text-[11px] text-rose-800">
                        O sistema não trocou de IA automaticamente para evitar
                        gastos sem sua autorização. Como deseja prosseguir?
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {studioCreditAlert.alternativeProvider && (
                          <button
                            type="button"
                            disabled={studioAction !== "idle"}
                            onClick={() =>
                              handleRunStudio({
                                ...studioCreditAlert.retryOptions,
                                allowImageFallback: true,
                              })
                            }
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                          >
                            Autorizar{" "}
                            {studioCreditAlert.alternativeProvider === "OPENAI"
                              ? "OpenAI"
                              : "Google Gemini"}{" "}
                            desta vez
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={studioAction !== "idle"}
                          onClick={() => {
                            setStudioPhotoMode("NONE");
                            void handleRunStudio({
                              ...studioCreditAlert.retryOptions,
                              aiPhotoModeOverride: "NONE",
                            });
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                        >
                          Usar Cards Originais (Grátis)
                        </button>
                      </div>
                    </div>
                  )}

                  {isDemoAccount ? (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-3 text-xs text-indigo-900">
                      <strong>Modo Demonstração (Sem Custo):</strong> escolha um assunto ou preencha um título e clique em <strong>Gerar Nova Prévia</strong> para testar a experiência do Estúdio sem consumir tokens de IA.
                    </div>
                  ) : (
                    !hasAllMandatoryIntegrations && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <span>
                          <strong>Integrações obrigatórias pendentes:</strong>{" "}
                          conecte{" "}
                          {!hasClientOwnAiKey ? "sua Chave de IA, " : ""}
                          {!hasAnySocialNetworkConnected
                            ? "pelo menos 1 rede social (Instagram/Facebook ou TikTok)"
                            : ""}{" "}
                          antes de gerar ou publicar posts.
                        </span>
                        <button
                          type="button"
                          onClick={() => setClientTab("integrations")}
                          className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                        >
                          Ir para Integrações →
                        </button>
                      </div>
                    )
                  )}

                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={studioAutoSaveDraft}
                      onChange={(e) => setStudioAutoSaveDraft(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>
                      <strong className="font-bold text-slate-800">
                        Salvar prévia automaticamente como Rascunho
                      </strong>{" "}
                      <span className="text-[11px] text-slate-500">
                        (evita perder o criativo e os créditos caso você troque
                        de aba)
                      </span>
                    </span>
                  </label>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={
                        studioAction !== "idle" ||
                        Boolean(approvingPostId) ||
                        !canUseDemoOrReady
                      }
                      onClick={() =>
                        handleRunStudio({
                          previewOnly: true,
                          saveAsDraft: studioAutoSaveDraft,
                        })
                      }
                      className="rounded-xl border border-indigo-200 bg-indigo-50 py-3 text-xs font-extrabold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {studioAction === "generating_preview"
                        ? "Gerando Prévia..."
                        : isDemoAccount
                          ? "Gerar Nova Prévia (Demo)"
                          : "Gerar Nova Prévia (IA)"}
                    </button>
                    <button
                      type="button"
                      disabled={
                        studioAction !== "idle" ||
                        Boolean(approvingPostId) ||
                        !canUseDemoOrReady
                      }
                      onClick={() =>
                        studioPreview?.draftPostId
                          ? handleApproveDraft(
                            studioPreview.draftPostId,
                            studioPreview
                          )
                          : handleRunStudio({
                            previewOnly: false,
                            useEditedContent: Boolean(studioPreview),
                          })
                      }
                      className="rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 py-3 text-xs font-extrabold text-white shadow-md disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {studioAction === "publishing" || Boolean(approvingPostId)
                        ? "Publicando..."
                        : isDemoAccount
                          ? "Simular Publicação (Demo)"
                          : "Aprovar e Publicar Agora"}
                    </button>
                  </div>
                </div>

                {/* Preview Editável + Logs */}
                <div
                  id="studio-preview-section"
                  className="scroll-mt-24 space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 lg:col-span-7"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      Pré-visualização &amp; Edição Antes de Postar
                    </h2>
                    {studioPreview?.draftPostId && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-800">
                        Editando Rascunho Pendente
                      </span>
                    )}
                  </div>

                  {!studioPreview ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500 sm:p-10">
                      Clique em <strong>&quot;Gerar Nova Prévia (IA)&quot;</strong>{" "}
                      para visualizar as artes geradas no Cloudflare R2, ou abra
                      um <strong>Rascunho Pendente</strong> no Dashboard para
                      visualizar, editar e aprovar.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {(studioPreview.demoSimulated || isDemoAccount) && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
                          <strong>Simulação de Demonstração:</strong> este post{" "}
                          <strong>não foi gerado realmente por IA</strong> — ele
                          mostra apenas como o Estúdio funciona na prática. Para
                          gerar um post verdadeiro com sua marca,{" "}
                          <strong>crie a sua própria conta</strong>.
                        </div>
                      )}
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-bold text-indigo-800">
                            IA Texto: {studioPreview.providerUsed}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-0.5 font-bold text-cyan-800">
                            IA Imagem: {resolveStudioImageProvider(studioPreview)}
                          </span>
                          {(() => {
                            const refSummaryLine = (studioPreview.logs || []).find(
                              (l) =>
                                /foto\(s\)\s+real\(is\)\s+carregada|imagem\(ns\)\s+de\s+referência\s+carregada/i.test(
                                  l
                                )
                            );
                            const countMatch = refSummaryLine?.match(
                              /(\d+(?:\/\d+)?)\s*(?:foto\(s\)|imagem\(ns\))/i
                            );
                            if (!countMatch) return null;
                            return (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-800">
                                Fotos na IA: {countMatch[1]} carregada(s)
                              </span>
                            );
                          })()}
                        </div>
                        {studioPreview.logs && studioPreview.logs.length > 0 && (
                          <details className="text-[11px] text-slate-600">
                            <summary className="cursor-pointer font-semibold text-slate-500 hover:text-slate-700">
                              Ver log técnico da geração ({studioPreview.logs.length} etapas)
                            </summary>
                            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-900 p-2.5 text-[10px] leading-relaxed text-emerald-300">
                              {studioPreview.logs.join("\n")}
                            </pre>
                          </details>
                        )}
                      </div>
                      {(() => {
                        const activeTargets =
                          studioPreview.publishTargets || studioPublishTargets;
                        const hasFeedTarget =
                          activeTargets.ig_feed || activeTargets.fb_feed;
                        const hasVerticalTarget =
                          activeTargets.ig_stories ||
                          activeTargets.ig_reels ||
                          activeTargets.fb_stories ||
                          activeTargets.fb_reels ||
                          activeTargets.tiktok_feed;
                        const activeVideoUrl =
                          studioPreview.videoUrl ||
                          studioPreview.post.video_url ||
                          null;
                        const isNativeVerticalOnly =
                          !hasFeedTarget &&
                          studioPreview.aspectRatio === "9:16";
                        const feedUrls = isNativeVerticalOnly
                          ? []
                          : studioPreview.imageUrls || [];
                        const verticalUrls =
                          Array.isArray(studioPreview.storyImageUrls) &&
                            studioPreview.storyImageUrls.length > 0
                            ? studioPreview.storyImageUrls
                            : isNativeVerticalOnly
                              ? studioPreview.imageUrls || []
                              : [];

                        const feedNetworks = [
                          activeTargets.ig_feed ? "Instagram Feed" : null,
                          activeTargets.fb_feed ? "Facebook Feed" : null,
                        ].filter(Boolean);
                        const verticalNetworks = [
                          activeTargets.ig_stories ? "Instagram Story" : null,
                          activeTargets.ig_reels ? "Instagram Reels" : null,
                          activeTargets.fb_stories ? "Facebook Story" : null,
                          activeTargets.fb_reels ? "Facebook Reels" : null,
                          activeTargets.tiktok_feed
                            ? "TikTok Photo Mode"
                            : null,
                        ].filter(Boolean);

                        const isRawVideoPreview = Boolean(
                          studioPreview.post.is_raw_video
                        );

                        return (
                          <div className="space-y-4">
                            {isRawVideoPreview && activeVideoUrl && (
                              <div className="space-y-3 rounded-2xl border border-purple-200 bg-purple-50/50 p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold text-purple-950">
                                    Prévia Vídeo Pronto MP4
                                  </span>
                                  <a
                                    href={activeVideoUrl}
                                    download
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition hover:bg-purple-700"
                                  >
                                    <DownloadIcon className="h-3.5 w-3.5" />
                                    Baixar Vídeo MP4
                                  </a>
                                </div>
                                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                                  <video
                                    src={activeVideoUrl}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="aspect-[9/16] max-h-96 rounded-xl border border-purple-200 bg-black shadow-md"
                                  />
                                  {feedUrls[0] && (
                                    <div className="w-36 shrink-0 space-y-1.5">
                                      <p className="text-[11px] font-bold text-purple-900">
                                        Capa do Vídeo (Reels &amp; miniatura)
                                      </p>
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={feedUrls[0]}
                                        alt="Capa do vídeo"
                                        className="w-full rounded-xl border border-purple-200 object-cover shadow-xs"
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {!isRawVideoPreview && feedUrls.length > 0 && (
                              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold text-slate-900">
                                    Prévia Feed • 1080×1080 (1:1)
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {feedUrls.length > 1 && (
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingKey)}
                                        onClick={() =>
                                          void handleDownloadMedia(
                                            "studio-feed-all",
                                            feedUrls,
                                            buildDownloadBaseName(
                                              "pilotflow-feed",
                                              studioPreview.post.headline_arte
                                            )
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-700 shadow-2xs transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                                        title={`Baixar todos os ${feedUrls.length} slides`}
                                      >
                                        <DownloadIcon className="h-3 w-3" />
                                        {downloadingKey === "studio-feed-all"
                                          ? "Baixando..."
                                          : "Baixar todos"}
                                      </button>
                                    )}
                                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                                      {feedNetworks.length > 0
                                        ? feedNetworks.join(" + ")
                                        : "Feed 1:1"}
                                    </span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  {feedUrls.map((url, idx) => (
                                    <div
                                      key={`feed-${url}-${idx}`}
                                      className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                                    >
                                      <a
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="block"
                                        title="Clique para abrir imagem 1080×1080 em tamanho original"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={url}
                                          alt={`Arte Feed ${idx + 1}`}
                                          className="aspect-square w-full object-cover"
                                        />
                                        <span className="absolute bottom-2 right-2 rounded-lg bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white opacity-90 group-hover:opacity-100 sm:px-2 sm:py-1 sm:text-[10px]">
                                          Slide {idx + 1} (1080×1080) • HD ↗
                                        </span>
                                      </a>
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingKey)}
                                        onClick={() =>
                                          void handleDownloadMedia(
                                            `studio-feed-${idx}`,
                                            [url],
                                            buildDownloadBaseName(
                                              "pilotflow-feed",
                                              studioPreview.post.headline_arte
                                            ) +
                                            (feedUrls.length > 1
                                              ? `-slide-${idx + 1}`
                                              : "")
                                          )
                                        }
                                        title="Baixar imagem"
                                        aria-label={`Baixar imagem Feed Slide ${idx + 1}`}
                                        className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/80 text-white shadow-md backdrop-blur-xs transition hover:bg-indigo-600 disabled:opacity-50"
                                      >
                                        <DownloadIcon className="h-4 w-4" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {!isRawVideoPreview &&
                              hasVerticalTarget &&
                              verticalUrls.length > 0 && (
                              <div className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold text-indigo-950">
                                    Prévia Stories &amp; TikTok • 1080×1920
                                    (9:16 Vertical)
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {verticalUrls.length > 1 && (
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingKey)}
                                        onClick={() =>
                                          void handleDownloadMedia(
                                            "studio-vert-all",
                                            verticalUrls,
                                            buildDownloadBaseName(
                                              "pilotflow-story",
                                              studioPreview.post.headline_arte
                                            )
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 shadow-2xs transition hover:bg-indigo-100 disabled:opacity-50"
                                        title={`Baixar todos os ${verticalUrls.length} slides`}
                                      >
                                        <DownloadIcon className="h-3 w-3" />
                                        {downloadingKey === "studio-vert-all"
                                          ? "Baixando..."
                                          : "Baixar todos"}
                                      </button>
                                    )}
                                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                                      {verticalNetworks.join(" + ")}
                                    </span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                                  {verticalUrls.map((url, idx) => (
                                    <div
                                      key={`vert-${url}-${idx}`}
                                      className="group relative overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-xs"
                                    >
                                      <a
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="block"
                                        title="Clique para abrir imagem 1080×1920 em tamanho original"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={url}
                                          alt={`Arte Vertical ${idx + 1}`}
                                          className="aspect-[9/16] w-full object-cover"
                                        />
                                        <span className="absolute bottom-1.5 right-1.5 rounded-lg bg-indigo-950/85 px-1.5 py-0.5 text-[9px] font-bold text-white opacity-90 group-hover:opacity-100 sm:bottom-2 sm:right-2 sm:px-2 sm:py-1 sm:text-[10px]">
                                          Slide {idx + 1} (1080×1920) ↗
                                        </span>
                                      </a>
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingKey)}
                                        onClick={() =>
                                          void handleDownloadMedia(
                                            `studio-vert-${idx}`,
                                            [url],
                                            buildDownloadBaseName(
                                              "pilotflow-story",
                                              studioPreview.post.headline_arte
                                            ) +
                                            (verticalUrls.length > 1
                                              ? `-slide-${idx + 1}`
                                              : "")
                                          )
                                        }
                                        title="Baixar imagem"
                                        aria-label={`Baixar imagem Vertical Slide ${idx + 1}`}
                                        className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-indigo-950/85 text-white shadow-md backdrop-blur-xs transition hover:bg-indigo-600 disabled:opacity-50"
                                      >
                                        <DownloadIcon className="h-4 w-4" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {!isRawVideoPreview &&
                              hasVerticalTarget &&
                              verticalUrls.length === 0 &&
                              feedUrls.length > 0 && (
                                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs text-indigo-900">
                                  <strong>Stories &amp; TikTok (9:16):</strong>{" "}
                                  Este post antigo foi salvo antes do histórico
                                  de miniaturas verticais. Ao clicar em{" "}
                                  <strong>Atualizar Prévia</strong> ou{" "}
                                  <strong>Publicar</strong>, o sistema gerará
                                  automaticamente as imagens 1080×1920 a partir
                                  do Feed acima.
                                </div>
                              )}

                            {!isRawVideoPreview && activeVideoUrl && (
                              <div className="space-y-2.5 rounded-2xl border border-purple-200 bg-purple-50/50 p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold text-purple-950">
                                    Prévia Reels MP4 • 1080×1920 (9:16)
                                  </span>
                                  <a
                                    href={activeVideoUrl}
                                    download
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition hover:bg-purple-700"
                                  >
                                    <DownloadIcon className="h-3.5 w-3.5" />
                                    Baixar Vídeo MP4
                                  </a>
                                </div>
                                <video
                                  src={activeVideoUrl}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="mx-auto aspect-[9/16] max-h-96 rounded-xl border border-purple-200 bg-black shadow-md"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {studioPreview.post.original_photo_url &&
                        studioPreview.post.enhanced_photo_url && (
                          <div className="grid grid-cols-1 gap-3 rounded-xl border border-cyan-200 bg-cyan-50/50 p-3 sm:grid-cols-2">
                            <div>
                              <p className="mb-1 text-[11px] font-bold text-slate-600">
                                Foto Original
                              </p>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={studioPreview.post.original_photo_url}
                                alt="Original"
                                className="h-32 w-full rounded-lg object-cover"
                              />
                            </div>
                            <div>
                              <p className="mb-1 text-[11px] font-bold text-emerald-700">
                                Foto Ambientada pela IA
                              </p>
                              <div className="relative overflow-hidden rounded-lg">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={studioPreview.post.enhanced_photo_url}
                                  alt="Melhorada IA"
                                  className="h-32 w-full object-cover"
                                />
                                <button
                                  type="button"
                                  disabled={Boolean(downloadingKey)}
                                  onClick={() =>
                                    void handleDownloadMedia(
                                      "studio-enhanced",
                                      [studioPreview.post.enhanced_photo_url!],
                                      buildDownloadBaseName(
                                        "pilotflow-foto-ia",
                                        studioPreview.post.headline_arte
                                      )
                                    )
                                  }
                                  title="Baixar foto ambientada pela IA"
                                  aria-label="Baixar foto ambientada pela IA"
                                  className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white shadow-md transition hover:bg-emerald-600 disabled:opacity-50"
                                >
                                  <DownloadIcon className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4">
                        <p className="text-xs font-extrabold text-indigo-700">
                          Editar Textos Gerados ({studioPreview.providerUsed})
                        </p>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600">
                              Badge Superior (Tema Visual)
                            </label>
                            <input
                              value={studioPreview.post.tema_visual}
                              onChange={(e) =>
                                setStudioPreview({
                                  ...studioPreview,
                                  post: {
                                    ...studioPreview.post,
                                    tema_visual: e.target.value,
                                  },
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600">
                              Selo de Destaque
                            </label>
                            <input
                              value={studioPreview.post.destaque_selo}
                              onChange={(e) =>
                                setStudioPreview({
                                  ...studioPreview,
                                  post: {
                                    ...studioPreview.post,
                                    destaque_selo: e.target.value,
                                  },
                                })
                              }
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            {studioPreview.format === "CAROUSEL"
                              ? "Headline da Capa (Slide 1 do Carrossel)"
                              : "Headline Principal da Arte"}
                          </label>
                          <input
                            value={studioPreview.post.headline_arte}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  headline_arte: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            {studioPreview.format === "CAROUSEL"
                              ? "Subtítulo da Capa (Slide 1)"
                              : "Subtítulo da Arte"}
                          </label>
                          <input
                            value={studioPreview.post.subtitulo_arte}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  subtitulo_arte: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            {studioPreview.format === "CAROUSEL"
                              ? "Caixa de Destaque / Dor vs Solução (Capa Slide 1)"
                              : "Dor vs Solução"}
                          </label>
                          <input
                            value={studioPreview.post.dor_vs_solucao}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  dor_vs_solucao: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            Tópicos / Benefícios na Arte (1 por linha — aparece no último slide)
                          </label>
                          <textarea
                            rows={3}
                            value={(studioPreview.post.beneficios || []).join("\n")}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  beneficios: e.target.value.split("\n"),
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        {studioPreview.format === "CAROUSEL" &&
                          Array.isArray(studioPreview.post.slides) &&
                          studioPreview.post.slides.some((_, idx) => idx >= 1) && (
                            <div className="space-y-2 rounded-xl border border-indigo-100 bg-white p-3">
                              <p className="text-[11px] font-extrabold text-indigo-800">
                                Textos dos Slides Seguintes (Slide 2 em diante)
                              </p>
                              {studioPreview.post.slides.map((sl, sIdx) => {
                                if (sIdx === 0) return null;
                                return (
                                  <div
                                    key={sIdx}
                                    className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
                                  >
                                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
                                      Slide {sIdx + 1}
                                    </p>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      <input
                                        value={sl.badge}
                                        placeholder={`Tag Slide ${sIdx + 1}`}
                                        onChange={(e) => {
                                          const nextSlides = [
                                            ...studioPreview.post.slides,
                                          ];
                                          nextSlides[sIdx] = {
                                            ...sl,
                                            badge: e.target.value,
                                          };
                                          setStudioPreview({
                                            ...studioPreview,
                                            post: {
                                              ...studioPreview.post,
                                              slides: nextSlides,
                                            },
                                          });
                                        }}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold"
                                      />
                                      <input
                                        value={sl.highlight || ""}
                                        placeholder={`Selo Destaque Slide ${sIdx + 1} (opcional)`}
                                        onChange={(e) => {
                                          const nextSlides = [
                                            ...studioPreview.post.slides,
                                          ];
                                          nextSlides[sIdx] = {
                                            ...sl,
                                            highlight: e.target.value,
                                          };
                                          setStudioPreview({
                                            ...studioPreview,
                                            post: {
                                              ...studioPreview.post,
                                              slides: nextSlides,
                                            },
                                          });
                                        }}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold"
                                      />
                                    </div>
                                    <input
                                      value={sl.title}
                                      placeholder={`Título Slide ${sIdx + 1}`}
                                      onChange={(e) => {
                                        const nextSlides = [
                                          ...studioPreview.post.slides,
                                        ];
                                        nextSlides[sIdx] = {
                                          ...sl,
                                          title: e.target.value,
                                        };
                                        setStudioPreview({
                                          ...studioPreview,
                                          post: {
                                            ...studioPreview.post,
                                            slides: nextSlides,
                                          },
                                        });
                                      }}
                                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold"
                                    />
                                    <textarea
                                      rows={2}
                                      value={sl.body}
                                      placeholder={`Texto Slide ${sIdx + 1}`}
                                      onChange={(e) => {
                                        const nextSlides = [
                                          ...studioPreview.post.slides,
                                        ];
                                        nextSlides[sIdx] = {
                                          ...sl,
                                          body: e.target.value,
                                        };
                                        setStudioPreview({
                                          ...studioPreview,
                                          post: {
                                            ...studioPreview.post,
                                            slides: nextSlides,
                                          },
                                        });
                                      }}
                                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            Legenda do Post (Instagram &amp; Facebook)
                          </label>
                          <textarea
                            rows={4}
                            value={studioPreview.post.legenda}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  legenda: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600">
                            Hashtags
                          </label>
                          <input
                            value={studioPreview.post.hashtags || ""}
                            onChange={(e) =>
                              setStudioPreview({
                                ...studioPreview,
                                post: {
                                  ...studioPreview.post,
                                  hashtags: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-2 pt-1 sm:flex sm:flex-wrap sm:items-center">
                          <button
                            type="button"
                            disabled={studioAction !== "idle" || Boolean(approvingPostId)}
                            onClick={handleSaveDraftTextOnly}
                            className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-center text-xs font-bold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                          >
                            {studioAction === "saving_draft"
                              ? "Salvando Rascunho..."
                              : "Salvar Rascunho"}
                          </button>

                          <button
                            type="button"
                            disabled={studioAction !== "idle" || Boolean(approvingPostId)}
                            onClick={() => {
                              clearStudioPreviewCache(workspace?.company.id);
                              setStudioPreview(null);
                              setStudioPublishLogs([]);
                            }}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-center text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                          >
                            Limpar Prévia
                          </button>

                          <button
                            type="button"
                            disabled={studioAction !== "idle" || Boolean(approvingPostId)}
                            onClick={handleCancelStudioEdit}
                            className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-center text-xs font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-60"
                          >
                            Cancelar e Voltar
                          </button>

                          {studioPreview.draftPostId && (
                            <button
                              type="button"
                              disabled={
                                deletingPostId === studioPreview.draftPostId ||
                                studioAction !== "idle"
                              }
                              onClick={() =>
                                handleDeleteDraft(studioPreview.draftPostId!)
                              }
                              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-center text-xs font-bold text-rose-700 hover:bg-rose-100 sm:ml-auto"
                            >
                              Excluir Rascunho
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {studioPublishLogs.length > 0 && (
                    <div className="overflow-x-auto break-words rounded-xl bg-slate-900 p-4 font-mono text-[11px] text-slate-200">
                      <p className="mb-1.5 font-bold text-cyan-400">
                        LOGS DE EXECUÇÃO &amp; META API
                      </p>
                      {studioPublishLogs.map((l, i) => (
                        <p key={i} className="break-words leading-relaxed">
                          {l}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ---------- ABA 4: IDENTIDADE VISUAL (BRAND KIT LUMINOSO) ---------- */}
            {clientTab === "brand" && brandForm && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleSaveBrand}
                  className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-7"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      Temas Luminosos &amp; Cores da Marca
                    </h2>
                    <PdfGuideButton
                      guide={INTEGRATION_GUIDES.brand_identity}
                      size="xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {LUMINOUS_THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          if (preset.id === "personalizado") {
                            setBrandForm((prev) =>
                              prev
                                ? { ...prev, theme_preset: "personalizado" }
                                : prev
                            );
                            setBrandColorErrors({});
                            return;
                          }
                          setBrandForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  theme_preset: preset.id,
                                  primary_color: preset.primary_color,
                                  secondary_color: preset.secondary_color,
                                  accent_color: preset.accent_color,
                                  bg_color: preset.bg_color,
                                  text_color: preset.text_color,
                                }
                              : prev
                          );
                          setBrandColorDrafts(createBrandColorDrafts(preset));
                          setBrandColorErrors({});
                        }}
                        className={`rounded-xl border p-3 text-left transition ${brandForm.theme_preset === preset.id
                          ? "border-indigo-500 bg-indigo-50/50"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-slate-900">
                            {preset.name}
                          </span>
                          <div className="flex gap-1">
                            {[
                              preset.primary_color,
                              preset.secondary_color,
                              preset.accent_color,
                            ].map((hex) => (
                              <span
                                key={hex}
                                className="h-3.5 w-3.5 rounded-full border border-white shadow-xs"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {preset.description}
                        </p>
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {BRAND_COLOR_FIELDS.map(({ field, label, fallback }) => {
                        const pickerValue =
                          normalizeBrandHexColor(
                            String(brandForm[field] || "")
                          ) || fallback;
                        const draftValue =
                          brandColorDrafts[field] ?? pickerValue;
                        const fieldError = brandColorErrors[field];
                        return (
                          <div
                            key={field}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5"
                          >
                            <label
                              htmlFor={`brand-hex-${field}`}
                              className="block text-[11px] font-bold text-slate-700"
                            >
                              {label}
                            </label>
                            <div className="mt-1.5 flex items-center gap-2">
                              <input
                                type="color"
                                aria-label={`Seletor visual de cor ${label}`}
                                value={pickerValue}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                  }
                                }}
                                onChange={(e) => {
                                  const nextHex = e.target.value.toUpperCase();
                                  setBrandForm((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          theme_preset: "personalizado",
                                          [field]: nextHex,
                                        }
                                      : prev
                                  );
                                  setBrandColorDrafts((prev) => ({
                                    ...prev,
                                    [field]: nextHex,
                                  }));
                                  setBrandColorErrors((prev) => {
                                    if (!prev[field]) return prev;
                                    const next = { ...prev };
                                    delete next[field];
                                    return next;
                                  });
                                }}
                                className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
                              />
                              <input
                                id={`brand-hex-${field}`}
                                type="text"
                                inputMode="text"
                                autoComplete="off"
                                spellCheck={false}
                                maxLength={22}
                                placeholder="#C2511F"
                                value={draftValue}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setBrandColorDrafts((prev) => ({
                                    ...prev,
                                    [field]: nextVal,
                                  }));
                                  setBrandColorErrors((prev) => {
                                    if (!prev[field]) return prev;
                                    const next = { ...prev };
                                    delete next[field];
                                    return next;
                                  });
                                }}
                                onBlur={(e) =>
                                  commitBrandColorField(
                                    field,
                                    e.currentTarget.value
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    commitBrandColorField(
                                      field,
                                      e.currentTarget.value
                                    );
                                    e.currentTarget.blur();
                                  }
                                }}
                                className={`min-w-0 flex-1 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs font-semibold uppercase tracking-wide text-slate-800 outline-none focus:ring-2 ${
                                  fieldError
                                    ? "border-rose-400 focus:border-rose-500 focus:ring-rose-100"
                                    : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-100"
                                }`}
                              />
                            </div>
                            {fieldError && (
                              <p className="mt-1 text-[10px] font-semibold text-rose-600">
                                {fieldError}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Digite o código hex ao lado de cada cor (ex.:{" "}
                      <code>#C2511F</code>) e saia do campo para aplicar na
                      prévia.
                    </p>
                  </div>

                  {/* Logomarca Oficial da Empresa (PNG Sem Fundo — 2 Versões: Fundo Claro e Fundo Escuro) */}
                  <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-950">
                          Logomarca Oficial da Empresa (PNG Sem Fundo)
                        </span>
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${brandForm.logo_url || brandForm.logo_dark_url
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                            }`}
                        >
                          {brandForm.logo_url && brandForm.logo_dark_url
                            ? "2 Versões Ativas (Claro + Escuro)"
                            : brandForm.logo_url || brandForm.logo_dark_url
                              ? "1 Versão Ativa (+ Contraste Automático)"
                              : "Usando Texto no Rodapé"}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {/* CARD 1: LOGO PARA FUNDO CLARO */}
                      <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-slate-800">
                              1. Logo p/ Fundo Claro
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                              Letras Escuras
                            </span>
                          </div>
                          <div className="mt-2 flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-2">
                            {brandForm.logo_url ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={brandForm.logo_url}
                                alt="Logo Fundo Claro"
                                className="max-h-14 max-w-[190px] object-contain"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                Nenhuma logo enviada
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <label className="cursor-pointer rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700">
                            {uploadingBrandLogo === "light"
                              ? "Enviando..."
                              : brandForm.logo_url
                                ? "Trocar PNG"
                                : "+ Subir PNG (Fundo Claro)"}
                            <input
                              type="file"
                              accept="image/png,image/webp,image/svg+xml"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleUploadBrandLogo(f, "light");
                              }}
                            />
                          </label>
                          {brandForm.logo_url && (
                            <>
                              <a
                                href={brandForm.logo_url}
                                target="_blank"
                                rel="noreferrer"
                                download="logo-fundo-claro.png"
                                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                              >
                                Baixar
                              </a>
                              <button
                                type="button"
                                disabled={
                                  savingBrand || Boolean(uploadingBrandLogo)
                                }
                                onClick={() => handleRemoveBrandLogo("light")}
                                className="ml-auto rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Remover
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* CARD 2: LOGO PARA FUNDO ESCURO */}
                      <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900 p-3.5 text-white shadow-xs">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-white">
                              2. Logo p/ Fundo Escuro
                            </span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                              Letras Brancas / Claras
                            </span>
                          </div>
                          <div className="mt-2 flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-2">
                            {brandForm.logo_dark_url ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={brandForm.logo_dark_url}
                                alt="Logo Fundo Escuro"
                                className="max-h-14 max-w-[190px] object-contain"
                              />
                            ) : brandForm.logo_url ? (
                              <div className="flex flex-col items-center gap-1">
                                <div className="rounded-lg bg-white/95 px-2.5 py-1">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={brandForm.logo_url}
                                    alt="Logo com etiqueta automática"
                                    className="max-h-9 max-w-[150px] object-contain"
                                  />
                                </div>
                                <span className="text-[9px] text-slate-400">
                                  Etiqueta clara automática (ou suba a versão
                                  branca abaixo)
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                Nenhuma logo enviada
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <label className="cursor-pointer rounded-lg bg-cyan-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-cyan-400">
                            {uploadingBrandLogo === "dark"
                              ? "Enviando..."
                              : brandForm.logo_dark_url
                                ? "Trocar PNG"
                                : "+ Subir PNG (Fundo Escuro)"}
                            <input
                              type="file"
                              accept="image/png,image/webp,image/svg+xml"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleUploadBrandLogo(f, "dark");
                              }}
                            />
                          </label>
                          {brandForm.logo_dark_url && (
                            <>
                              <a
                                href={brandForm.logo_dark_url}
                                target="_blank"
                                rel="noreferrer"
                                download="logo-fundo-escuro.png"
                                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                              >
                                Baixar
                              </a>
                              <button
                                type="button"
                                disabled={
                                  savingBrand || Boolean(uploadingBrandLogo)
                                }
                                onClick={() => handleRemoveBrandLogo("dark")}
                                className="ml-auto rounded-lg border border-rose-500/40 bg-rose-500/20 px-2 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/30"
                              >
                                Remover
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-indigo-100 bg-white p-3 text-[11px] leading-relaxed text-slate-600">
                      <p className="font-extrabold text-indigo-950">
                        Parâmetros &amp; Tamanhos Recomendados (Site, Posts e
                        Vídeos):
                      </p>
                      <ul className="list-disc space-y-1 pl-4">
                        <li>
                          <strong>Por que 2 versões separadas?</strong> O
                          cliente cria e sobe a versão normal (para artes claras)
                          e a versão com escrita branca/clara (para artes
                          escuras). O sistema mede automaticamente o brilho do
                          canto da arte gerada e escolhe a versão certa!
                        </li>
                        <li>
                          <strong>Formato obrigatório:</strong>{" "}
                          <code>PNG sem fundo (transparente)</code> ou{" "}
                          <code>WebP transparente</code> • Peso máximo:{" "}
                          <strong>2 MB</strong>.
                        </li>
                        <li>
                          <strong>
                            Logo Horizontal / Retangular (ideal p/ rodapé de
                            posts e vídeos):
                          </strong>{" "}
                          recomendado <strong>600×200 px</strong> (mínimo{" "}
                          <strong>250×100 px</strong> • máximo{" "}
                          <strong>1200×400 px</strong>).
                        </li>
                        <li>
                          <strong>Logo Quadrada / Ícone + Nome:</strong>{" "}
                          recomendado <strong>512×512 px</strong> (mínimo{" "}
                          <strong>250×250 px</strong> • máximo{" "}
                          <strong>1080×1080 px</strong>).
                        </li>
                        <li>
                          <strong>
                            Zona Reservada Anti-Sobreposição na IA:
                          </strong>{" "}
                          a IA fica proibida de colocar qualquer escrita, botão
                          ou logo inventada no{" "}
                          <strong>canto inferior esquerdo</strong> (máx.{" "}
                          <code>220×88 px</code>). Se o cliente enviar apenas 1
                          versão e a arte vier da mesma cor, o sistema aplica
                          uma etiqueta de contraste automática para a logo nunca
                          ficar apagada.
                        </li>
                      </ul>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="brand-footer-name"
                        className="block text-xs font-bold text-slate-600"
                      >
                        Nome da Empresa / Assinatura (Usado nas legendas e
                        quando sem logo PNG)
                      </label>
                      <input
                        id="brand-footer-name"
                        name="brand_footer_name"
                        type="text"
                        autoComplete="off"
                        value={brandForm.footer_name}
                        onChange={(e) =>
                          setBrandForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  footer_name: e.target.value,
                                }
                              : prev
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="brand-cta-default"
                        className="block text-xs font-bold text-slate-600"
                      >
                        CTA Padrão do Botão
                      </label>
                      <input
                        id="brand-cta-default"
                        name="brand_cta_default"
                        type="text"
                        autoComplete="off"
                        value={brandForm.cta_default}
                        onChange={(e) =>
                          setBrandForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  cta_default: e.target.value,
                                }
                              : prev
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <input
                    id="brand-subtitle-default"
                    name="brand_subtitle_default"
                    type="text"
                    autoComplete="off"
                    value={brandForm.subtitle_default}
                    onChange={(e) =>
                      setBrandForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              subtitle_default: e.target.value,
                            }
                          : prev
                      )
                    }
                    placeholder="Subtítulo no rodapé (ex: Enviamos para todo o Brasil)"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />

                  <button
                    type="submit"
                    disabled={savingBrand}
                    className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 text-xs font-bold text-white shadow-md"
                  >
                    {savingBrand ? "Salvando..." : "Salvar Identidade Visual"}
                  </button>
                </form>

                {/* Preview ao vivo da identidade (3 modelos selecionáveis) */}
                {(() => {
                  const activeCardLayout = normalizeBrandCardLayout(
                    brandForm.card_layout
                  );
                  const activeLayoutSpec =
                    BRAND_CARD_LAYOUTS.find(
                      (item) => item.id === activeCardLayout
                    ) || BRAND_CARD_LAYOUTS[0];
                  const activePreviewPhotos = (workspace?.photos || [])
                    .filter((p) => p.include_in_ai !== false)
                    .slice(0, 2);
                  const previewPhoto1 =
                    activePreviewPhotos[0]?.enhanced_url ||
                    activePreviewPhotos[0]?.original_url ||
                    null;
                  const previewPhoto2 =
                    activePreviewPhotos[1]?.enhanced_url ||
                    activePreviewPhotos[1]?.original_url ||
                    null;
                  const splitUsableLogo =
                    brandForm.logo_dark_url || brandForm.logo_url;

                  return (
                    <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-5">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Prévia ao Vivo das Cores Luminosas
                      </p>

                      <div className="mt-3 grid grid-cols-3 gap-1.5">
                        {BRAND_CARD_LAYOUTS.map((layoutOpt) => {
                          const isSelected =
                            activeCardLayout === layoutOpt.id;
                          return (
                            <button
                              key={layoutOpt.id}
                              type="button"
                              onClick={() =>
                                setBrandForm((prev) =>
                                  prev
                                    ? { ...prev, card_layout: layoutOpt.id }
                                    : prev
                                )
                              }
                              className={`rounded-xl border px-2 py-2 text-center text-[11px] font-bold transition ${
                                isSelected
                                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 shadow-xs"
                                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              {layoutOpt.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-slate-500">
                        <strong className="text-slate-700">
                          {activeLayoutSpec.label}:
                        </strong>{" "}
                        {activeLayoutSpec.description} Clique em{" "}
                        <strong>Salvar Identidade Visual</strong> para usar nos
                        posts do modo <strong>1 - Padrão</strong>.
                      </p>

                      {activeCardLayout === "classic_luminous" && (
                        <div
                          className="mt-4 flex aspect-square flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 p-3.5 shadow-inner sm:p-5"
                          style={{
                            backgroundColor: brandForm.bg_color,
                            color: brandForm.text_color,
                          }}
                        >
                          <div
                            className="rounded-2xl p-3.5 text-white sm:p-5"
                            style={{
                              backgroundImage: `linear-gradient(135deg, ${brandForm.primary_color} 0%, ${brandForm.secondary_color} 100%)`,
                            }}
                          >
                            <span
                              className="inline-block rounded-full px-3 py-1 text-[10px] font-extrabold uppercase"
                              style={{ backgroundColor: brandForm.accent_color }}
                            >
                              OFERTA EM DESTAQUE
                            </span>
                            <p className="mt-2.5 text-base font-extrabold leading-tight sm:mt-3 sm:text-xl">
                              Sua Headline Publicitária Aparece Aqui
                            </p>
                            <p className="mt-1 text-xs opacity-90">
                              Design moderno e luminoso gerado sob medida.
                            </p>
                          </div>

                          <div className="rounded-xl border border-slate-200/70 bg-white p-3 text-xs shadow-xs sm:p-4">
                            <p className="font-bold">
                              Diferenciais da sua empresa
                            </p>
                            <p className="mt-1 text-slate-500">
                              Cards luminosos com ícones nítidos e foto do
                              produto.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs sm:p-3.5">
                            <div className="flex items-center gap-2.5">
                              {brandForm.logo_url ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={brandForm.logo_url}
                                  alt={brandForm.footer_name}
                                  className="h-9 max-w-[140px] object-contain"
                                />
                              ) : (
                                <div>
                                  <p className="text-xs font-extrabold">
                                    {brandForm.footer_name}
                                  </p>
                                  <p className="text-[10px] text-slate-500">
                                    {brandForm.subtitle_default}
                                  </p>
                                </div>
                              )}
                            </div>
                            <span
                              className="rounded-lg px-3 py-1.5 text-[10px] font-extrabold text-white"
                              style={{
                                backgroundImage: `linear-gradient(135deg, ${brandForm.primary_color} 0%, ${brandForm.secondary_color} 100%)`,
                              }}
                            >
                              {brandForm.cta_default}
                            </span>
                          </div>
                        </div>
                      )}

                      {activeCardLayout === "split_dual_photo" && (
                        <div
                          className="mt-4 flex aspect-square overflow-hidden rounded-2xl border border-slate-200 shadow-inner"
                          style={{ backgroundColor: brandForm.primary_color }}
                        >
                          {/* Coluna esquerda: 2 fotos empilhadas */}
                          <div className="flex h-full w-1/2 flex-col overflow-hidden">
                            <div className="relative h-1/2 w-full overflow-hidden">
                              {previewPhoto1 ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={previewPhoto1}
                                  alt="Foto Real 1"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div
                                  className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] font-bold text-white/90"
                                  style={{
                                    backgroundImage: `linear-gradient(155deg, ${brandForm.secondary_color} 0%, ${brandForm.primary_color} 100%)`,
                                  }}
                                >
                                  Foto Real #1 do Assunto
                                </div>
                              )}
                            </div>
                            <div className="relative h-1/2 w-full overflow-hidden border-t border-white/15">
                              {previewPhoto2 || previewPhoto1 ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={previewPhoto2 || previewPhoto1 || ""}
                                  alt="Foto Real 2"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div
                                  className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] font-bold text-white/90"
                                  style={{
                                    backgroundImage: `linear-gradient(135deg, ${brandForm.primary_color} 0%, ${brandForm.secondary_color} 100%)`,
                                  }}
                                >
                                  Foto Real #2 do Assunto
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Coluna direita: escrita lateral na cor da marca */}
                          <div className="flex h-full w-1/2 flex-col items-center justify-between p-3 text-center text-white sm:p-4">
                            <div className="flex flex-col items-center">
                              {splitUsableLogo ? (
                                <div
                                  className={
                                    brandForm.logo_dark_url
                                      ? ""
                                      : "rounded-lg bg-white/95 px-2 py-1"
                                  }
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={splitUsableLogo}
                                    alt={brandForm.footer_name}
                                    className="h-7 max-w-[115px] object-contain sm:h-8"
                                  />
                                </div>
                              ) : (
                                <>
                                  <p className="text-xs font-extrabold leading-tight sm:text-sm">
                                    {brandForm.footer_name || "Sua Empresa"}
                                  </p>
                                  {brandForm.subtitle_default && (
                                    <p className="mt-0.5 line-clamp-1 text-[8px] text-white/80">
                                      {brandForm.subtitle_default}
                                    </p>
                                  )}
                                </>
                              )}
                            </div>

                            <div className="px-1">
                              <p className="text-[11px] font-extrabold leading-tight sm:text-[13px]">
                                Sua comemoração perfeita{" "}
                                <span
                                  style={{ color: brandForm.accent_color }}
                                >
                                  começa aqui!
                                </span>
                              </p>
                            </div>

                            <div className="w-full space-y-1.5 text-left text-[9px] font-bold sm:space-y-2 sm:text-[10px]">
                              {[
                                "Diferencial principal em destaque",
                                "Estrutura completa garantida",
                                "Condição especial no site",
                              ].map((label, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center gap-1.5"
                                >
                                  <span
                                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px] font-black"
                                    style={{
                                      borderColor: brandForm.accent_color,
                                      color: brandForm.accent_color,
                                    }}
                                  >
                                    ✓
                                  </span>
                                  <span className="line-clamp-2 leading-tight">
                                    {label}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div className="w-full space-y-1">
                              <div
                                className="w-full rounded-full px-2 py-1.5 text-[9px] font-extrabold uppercase text-white shadow-sm sm:text-[10px]"
                                style={{
                                  backgroundColor: brandForm.secondary_color,
                                }}
                              >
                                {(
                                  brandForm.cta_default || "RESERVE AGORA"
                                ).slice(0, 26)}
                              </div>
                              <p className="line-clamp-1 text-[7px] text-white/80 sm:text-[8px]">
                                {brandForm.subtitle_default ||
                                  brandForm.footer_name}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {activeCardLayout === "editorial_full_photo" && (
                        <div
                          className="relative mt-4 flex aspect-square flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 p-4 text-white shadow-inner sm:p-5"
                          style={{
                            backgroundImage: `linear-gradient(145deg, ${brandForm.primary_color} 0%, ${brandForm.secondary_color} 100%)`,
                          }}
                        >
                          {previewPhoto1 && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={previewPhoto1}
                              alt="Prévia Full-Bleed"
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                          )}
                          <div
                            className="absolute inset-0"
                            style={{
                              backgroundImage: `linear-gradient(180deg, rgba(15,23,42,0.35) 0%, rgba(15,23,42,0.08) 40%, ${brandForm.primary_color}E0 75%, ${brandForm.primary_color}FA 100%)`,
                            }}
                          />

                          <div className="relative flex items-center justify-between gap-2">
                            {splitUsableLogo ? (
                              <div
                                className={
                                  brandForm.logo_dark_url
                                    ? ""
                                    : "rounded-lg bg-white/90 px-2 py-1"
                                }
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={splitUsableLogo}
                                  alt={brandForm.footer_name}
                                  className="h-7 max-w-[120px] object-contain"
                                />
                              </div>
                            ) : (
                              <span className="text-xs font-extrabold">
                                {brandForm.footer_name}
                              </span>
                            )}
                            <span
                              className="rounded-full px-2.5 py-1 text-[9px] font-extrabold uppercase text-white shadow"
                              style={{ backgroundColor: brandForm.accent_color }}
                            >
                              DESTAQUE
                            </span>
                          </div>

                          <div className="relative space-y-2.5">
                            <div>
                              <p className="text-base font-extrabold leading-tight sm:text-lg">
                                Sua Headline Full-Bleed Aparece Aqui
                              </p>
                              <p className="mt-1 text-[10px] text-white/90">
                                Foto inteira sem cortes com leitura contrastada.
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {["Benefício #1", "Benefício #2"].map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full border border-white/30 bg-white/15 px-2.5 py-0.5 text-[9px] font-bold"
                                >
                                  ✓ {tag}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-white/20 pt-2">
                              <span className="line-clamp-1 text-[9px] text-white/85">
                                {brandForm.subtitle_default ||
                                  brandForm.footer_name}
                              </span>
                              <span
                                className="shrink-0 rounded-full px-3 py-1 text-[9px] font-extrabold uppercase text-white shadow"
                                style={{
                                  backgroundColor: brandForm.secondary_color,
                                }}
                              >
                                {brandForm.cta_default || "SAIBA MAIS"}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* ---------- ABA 5: INTEGRAÇÕES (MULTI-IA + META + TIKTOK) ---------- */}
            {clientTab === "integrations" && (
              <div className="mx-auto max-w-4xl">
                <form
                  onSubmit={handleSaveIntegrations}
                  className="min-w-0 space-y-5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      Chaves Próprias da Empresa (Criptografia AES-256)
                    </h2>
                    <button
                      type="button"
                      disabled={testingInteg}
                      onClick={handleTestIntegrations}
                      className="rounded-xl border border-cyan-200 bg-cyan-50 px-3.5 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-100"
                    >
                      {testingInteg ? "Testando..." : "Testar Conexões"}
                    </button>
                  </div>

                  {integTestReport && (() => {
                    const testRows = buildIntegTestRows(integTestReport);
                    const okCount = testRows.filter(
                      (r) => r.status === "ok"
                    ).length;
                    const errCount = testRows.filter(
                      (r) => r.status === "error"
                    ).length;
                    const unconfiguredCount = testRows.filter(
                      (r) => r.status === "unconfigured"
                    ).length;

                    return (
                      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-extrabold text-slate-900">
                              Resultado do Teste de Conexões
                            </span>
                            <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                              {okCount} OK
                            </span>
                            {errCount > 0 && (
                              <span className="rounded-full border border-rose-200 bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                                {errCount} Erro
                              </span>
                            )}
                            {unconfiguredCount > 0 && (
                              <span className="rounded-full border border-slate-300/70 bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                                {unconfiguredCount} Não configurada
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setIntegTestReport(null)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                          >
                            Fechar
                          </button>
                        </div>

                        <div className="space-y-2">
                          {testRows.map((row) => (
                            <div
                              key={row.key}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${row.status === "ok"
                                        ? "bg-emerald-500"
                                        : row.status === "error"
                                          ? "bg-rose-500"
                                          : "bg-slate-400"
                                      }`}
                                  />
                                  <p className="text-xs font-bold text-slate-900">
                                    {row.label}
                                  </p>
                                </div>
                                <p className="mt-0.5 pl-4.5 text-[11px] leading-snug text-slate-600">
                                  {row.detail}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${row.status === "ok"
                                    ? "border border-emerald-200 bg-emerald-100 text-emerald-800"
                                    : row.status === "error"
                                      ? "border border-rose-200 bg-rose-100 text-rose-800"
                                      : "border border-slate-300/70 bg-slate-200/80 text-slate-600"
                                  }`}
                              >
                                {row.status === "ok"
                                  ? "OK"
                                  : row.status === "error"
                                    ? "Erro"
                                    : "Não configurada"}
                              </span>
                            </div>
                          ))}
                        </div>

                        <details>
                          <summary className="cursor-pointer text-[11px] font-semibold text-slate-500 hover:text-slate-700">
                            Ver detalhes técnicos (JSON)
                          </summary>
                          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-300">
                            {JSON.stringify(integTestReport, null, 2)}
                          </pre>
                        </details>
                      </div>
                    );
                  })()}

                  <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAiModelsSectionOpen((prev) => !prev)
                        }
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                      >
                        <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                          Motores e Modelos de IA por Serviço
                        </span>
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {
                            AI_SERVICE_DEFINITIONS.filter(
                              (def) => def.key !== "reels_video"
                            ).length
                          }{" "}
                          serviços
                        </span>
                        {!allowMultiAiInPlan && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                            🔒 1 IA no plano
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAiModelsSectionOpen((prev) => !prev)
                        }
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        {aiModelsSectionOpen ? "Encolher ▲" : "Estender ▼"}
                      </button>
                    </div>

                    {aiModelsSectionOpen && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] text-slate-600">
                              Escolha o provedor e modelo específico de cada
                              ambiente com foco em custo-benefício. Em artes 100%
                              IA e ambientação, o padrão econômico do sistema é{" "}
                              <code>gpt-image-2.6-flare</code> (~US$ 0,014/img).
                            </p>
                            <p className="mt-1 text-[10px] font-medium text-amber-700">
                              Nota: os valores em US$ e R$ exibidos abaixo são
                              referências aproximadas e não são 100% atualizados
                              em tempo real (variam conforme tabela dos
                              provedores e cotação do dólar).
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={savingInteg}
                            onClick={() => {
                              const defaults = getDefaultAIServicePreferences();
                              const nextPrefs: Record<
                                AIServiceKey,
                                AIServicePreference
                              > = {
                                ...defaults,
                                reels_video: integServicePrefs.reels_video,
                              };
                              void persistAIServicePreferences(
                                nextPrefs,
                                "Padrões de IA restaurados e salvos com sucesso!"
                              );
                            }}
                            className="w-full shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center text-[11px] font-bold text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-50 sm:w-auto"
                          >
                            {savingInteg
                              ? "Salvando padrões..."
                              : "Restaurar todos os padrões"}
                          </button>
                        </div>

                        {!allowMultiAiInPlan && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                            🔒{" "}
                            <strong>
                              Multi-IA bloqueado no plano {workspace.plan.name}:
                            </strong>{" "}
                            este plano permite utilizar apenas 1 provedor de IA
                            por vez
                            {singleAllowedAiProvider
                              ? ` (${singleAllowedAiProvider})`
                              : ""}
                            . Para combinar Gemini, ChatGPT e Claude
                            simultaneamente entre serviços, faça upgrade de
                            plano.
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-3">
                          {AI_SERVICE_DEFINITIONS.filter(
                            (def) => def.key !== "reels_video"
                          ).map((def) => (
                            <AIServiceSelectorCard
                              key={def.key}
                              definition={def}
                              value={integServicePrefs[def.key]}
                              allowMultiAi={allowMultiAiInPlan}
                              lockedProvider={singleAllowedAiProvider}
                              keyAvailability={{
                                gemini: workspace.integrations.has_gemini_key,
                                openai: workspace.integrations.has_openai_key,
                                claude: workspace.integrations.has_anthropic_key,
                              }}
                              onChange={(nextPref) => {
                                setIntegServicePrefs((prev) => ({
                                  ...prev,
                                  [def.key]: nextPref,
                                }));
                                if (def.key === "post_copy") {
                                  setIntegTextAi(
                                    toLegacyTextProvider(nextPref.provider)
                                  );
                                }
                                if (def.key === "creative_image") {
                                  setIntegImageAi(
                                    toLegacyImageProvider(nextPref.provider)
                                  );
                                }
                              }}
                              onRestoreDefault={() => {
                                const fallback = getServiceDefinition(
                                  def.key
                                ).defaultPreference;
                                const nextPrefs: Record<
                                  AIServiceKey,
                                  AIServicePreference
                                > = {
                                  ...integServicePrefs,
                                  [def.key]: { ...fallback },
                                };
                                void persistAIServicePreferences(
                                  nextPrefs,
                                  `Padrão de "${def.title}" restaurado e salvo com sucesso!`
                                );
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <label
                    className={`flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-800 ${
                      !allowMultiAiInPlan ? "opacity-60" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!allowMultiAiInPlan}
                      checked={allowMultiAiInPlan ? integAllowImageFallback : false}
                      onChange={(e) =>
                        setIntegAllowImageFallback(e.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 disabled:cursor-not-allowed"
                    />
                    <span>
                      <strong>
                        Permitir usar a outra IA automaticamente como backup no
                        cron caso falte crédito
                      </strong>
                      {!allowMultiAiInPlan && (
                        <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          Bloqueado no plano {workspace.plan.name}
                        </span>
                      )}
                      <span className="mt-0.5 block text-[11px] text-slate-600">
                        Desmarcado por padrão: se a IA escolhida ficar sem
                        crédito no piloto automático, o post é pausado e um
                        alerta aparece no Dashboard sem gastar outra IA paga.
                      </span>
                    </span>
                  </label>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      Status e Saldo das IAs
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <p className="font-bold text-slate-800">
                          OpenAI (ChatGPT / gpt-image)
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Chave:{" "}
                          <strong
                            className={
                              workspace.integrations.has_openai_key
                                ? "text-emerald-700"
                                : "text-slate-500"
                            }
                          >
                            {workspace.integrations.has_openai_key
                              ? `Configurada (${workspace.integrations.openai_key_mask})`
                              : "Não configurada"}
                          </strong>
                        </p>
                        <a
                          href="https://platform.openai.com/settings/organization/billing"
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-block text-[11px] font-bold text-indigo-600 underline"
                        >
                          Ver saldo em US$ no painel OpenAI →
                        </a>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <p className="font-bold text-slate-800">
                          Google Gemini
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Chave:{" "}
                          <strong
                            className={
                              workspace.integrations.has_gemini_key
                                ? "text-emerald-700"
                                : "text-slate-500"
                            }
                          >
                            {workspace.integrations.has_gemini_key
                              ? `Configurada (${workspace.integrations.gemini_key_mask})`
                              : "Não configurada"}
                          </strong>
                        </p>
                        <a
                          href="https://aistudio.google.com/"
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-block text-[11px] font-bold text-indigo-600 underline"
                        >
                          Ver faturamento no Google AI Studio →
                        </a>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <p className="font-bold text-slate-800">
                          Anthropic Claude (Texto/Copy)
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Chave:{" "}
                          <strong
                            className={
                              workspace.integrations.has_anthropic_key
                                ? "text-emerald-700"
                                : "text-slate-500"
                            }
                          >
                            {workspace.integrations.has_anthropic_key
                              ? `Configurada (${workspace.integrations.anthropic_key_mask})`
                              : "Não configurada"}
                          </strong>
                        </p>
                        <a
                          href="https://console.anthropic.com/settings/billing"
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-block text-[11px] font-bold text-indigo-600 underline"
                        >
                          Ver saldo em US$ na Anthropic →
                        </a>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Nota: por segurança das plataformas, chaves de API comuns (
                      <code>sk-proj-...</code> e <code>AIza...</code>) não
                      liberam consulta automática do saldo em dólares — o painel
                      avisa imediatamente sempre que alguma chamada retornar
                      falta de crédito.
                    </p>
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                      Provedores de Inteligência Artificial (BYOK)
                    </p>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          GEMINI_API_KEY{" "}
                          {workspace.integrations.has_gemini_key && (
                            <span className="ml-1 font-mono text-emerald-700">
                              (Salva: {workspace.integrations.gemini_key_mask})
                            </span>
                          )}
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PdfGuideButton
                            guide={INTEGRATION_GUIDES.gemini}
                            size="xs"
                          />
                          {workspace.integrations.has_gemini_key && (
                            <button
                              type="button"
                              disabled={savingInteg}
                              onClick={() => void handleRemoveAiKey("GEMINI")}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Remover chave
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="password"
                        value={integGeminiKey}
                        onChange={(e) => setIntegGeminiKey(e.target.value)}
                        placeholder="Cole para cadastrar ou substituir..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          OPENAI_API_KEY (ChatGPT / gpt-image-2.6){" "}
                          {workspace.integrations.has_openai_key && (
                            <span className="ml-1 font-mono text-emerald-700">
                              (Salva: {workspace.integrations.openai_key_mask})
                            </span>
                          )}
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PdfGuideButton
                            guide={INTEGRATION_GUIDES.openai}
                            size="xs"
                          />
                          {workspace.integrations.has_openai_key && (
                            <button
                              type="button"
                              disabled={savingInteg}
                              onClick={() => void handleRemoveAiKey("OPENAI")}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Remover chave
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="password"
                        value={integOpenAiKey}
                        onChange={(e) => setIntegOpenAiKey(e.target.value)}
                        placeholder="sk-..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          ANTHROPIC_API_KEY (Claude){" "}
                          {workspace.integrations.has_anthropic_key && (
                            <span className="ml-1 font-mono text-emerald-700">
                              (Salva:{" "}
                              {workspace.integrations.anthropic_key_mask})
                            </span>
                          )}
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PdfGuideButton
                            guide={INTEGRATION_GUIDES.claude}
                            size="xs"
                          />
                          {workspace.integrations.has_anthropic_key && (
                            <button
                              type="button"
                              disabled={savingInteg}
                              onClick={() => void handleRemoveAiKey("CLAUDE")}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Remover chave
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="password"
                        value={integAnthropicKey}
                        onChange={(e) => setIntegAnthropicKey(e.target.value)}
                        placeholder="sk-ant-..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                      Meta Graph API (Instagram Business &amp; Página Facebook)
                    </p>
                    <div className="space-y-1.5 rounded-xl border border-indigo-100 bg-white/80 p-2.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Siga os 3 guias em ordem (abre um por vez em nova aba):
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {META_INTEGRATION_GUIDES.map((guide) => (
                          <PdfGuideButton
                            key={guide.id}
                            guide={guide}
                            size="xs"
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700">
                        META_ACCESS_TOKEN{" "}
                        {workspace.integrations.has_meta_token && (
                          <span className="ml-1 font-mono text-emerald-700">
                            (Salvo: {workspace.integrations.meta_token_mask})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={integMetaToken}
                        onChange={(e) => setIntegMetaToken(e.target.value)}
                        placeholder="EAA..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={integIgUserId}
                        onChange={(e) => setIntegIgUserId(e.target.value)}
                        placeholder="IG_USER_ID"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        value={integFbPageId}
                        onChange={(e) => setIntegFbPageId(e.target.value)}
                        placeholder="FB_PAGE_ID"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {/* Armazenamento em Nuvem (R2 Próprio visível apenas para Super Admin) */}
                  {user.role === "SUPER_ADMIN" ? (
                    <details className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-4">
                      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-extrabold uppercase tracking-wider text-cyan-900">
                        <span>
                          Cloudflare R2 Próprio (Avançado • Somente Super Admin)
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold normal-case tracking-normal ${
                            hasClientOwnR2
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {hasClientOwnR2
                            ? "R2 Próprio Ativo"
                            : "Usando Nuvem PilotFlow"}
                        </span>
                      </summary>
                      <div className="mt-3 space-y-3">
                        <div className="flex justify-end">
                          <PdfGuideButton
                            guide={INTEGRATION_GUIDES.cloudflare_r2}
                            label="Passo a passo R2 (PDF)"
                            tone="cyan"
                            size="xs"
                          />
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              ID da Conta (R2_ACCOUNT_ID)
                            </label>
                            <input
                              value={integR2AccountId}
                              onChange={(e) => setIntegR2AccountId(e.target.value)}
                              placeholder="Ex: a1b2c3d4..."
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              Nome do Bucket (R2_BUCKET_NAME)
                            </label>
                            <input
                              value={integR2Bucket}
                              onChange={(e) => setIntegR2Bucket(e.target.value)}
                              placeholder="Ex: minha-loja-media"
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700">
                            URL Pública (R2_PUBLIC_URL)
                          </label>
                          <input
                            value={integR2PublicUrl}
                            onChange={(e) => setIntegR2PublicUrl(e.target.value)}
                            placeholder="Ex: https://pub-xxxx.r2.dev"
                            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              ID da Chave de Acesso{" "}
                              {workspace.integrations.has_r2_access_key && (
                                <span className="font-mono text-emerald-700">
                                  ({workspace.integrations.r2_access_key_mask})
                                </span>
                              )}
                            </label>
                            <input
                              type="password"
                              value={integR2AccessKey}
                              onChange={(e) => setIntegR2AccessKey(e.target.value)}
                              placeholder="Cole p/ salvar ou substituir..."
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700">
                              Chave de Acesso Secreta{" "}
                              {workspace.integrations.has_r2_secret_key && (
                                <span className="font-mono text-emerald-700">
                                  ({workspace.integrations.r2_secret_key_mask})
                                </span>
                              )}
                            </label>
                            <input
                              type="password"
                              value={integR2SecretKey}
                              onChange={(e) => setIntegR2SecretKey(e.target.value)}
                              placeholder="Cole p/ salvar ou substituir..."
                              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-cyan-900/90">
                          Visível apenas para Super Admin: deixe vazio para usar
                          o armazenamento em nuvem do PilotFlow com cota por
                          plano.
                        </p>
                      </div>
                    </details>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                      <div>
                        <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
                          Armazenamento em Nuvem PilotFlow
                        </p>
                        <p className="mt-1 text-xs text-emerald-800">
                          Ativo automaticamente ({(workspace.plan.max_storage_mb ?? 500) + Number(workspace.company.extra_storage_mb ?? 0)} MB disponíveis nesta empresa).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setClientTab("storage")}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Gerenciar Armazenamento →
                      </button>
                    </div>
                  )}

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                          TikTok Photo &amp; Content API v2
                        </span>
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${workspace.integrations.has_tiktok_token
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                            }`}
                        >
                          {workspace.integrations.has_tiktok_token
                            ? `Ativo • Conectado (${workspace.integrations.tiktok_open_id
                              ? workspace.integrations.tiktok_open_id.slice(
                                0,
                                10
                              ) + "..."
                              : "Token ativo"
                            })`
                            : "Desconectado"}
                        </span>
                      </div>
                      <PdfGuideButton
                        guide={INTEGRATION_GUIDES.tiktok}
                        size="xs"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/tiktok/auth?companyId=${encodeURIComponent(
                          workspace.company.id
                        )}`}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-slate-800"
                      >
                        {workspace.integrations.has_tiktok_token
                          ? "Reconectar Conta TikTok (1 Clique)"
                          : "Conectar Conta TikTok (1 Clique)"}
                      </a>
                      <span className="text-[11px] text-slate-500">
                        O cliente autoriza direto no TikTok dele e o token é
                        renovado automaticamente.
                      </span>
                    </div>

                    <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <summary className="cursor-pointer text-[11px] font-bold text-slate-600">
                        Configuração manual avançada (opcional)
                      </summary>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          value={integTiktokOpenId}
                          onChange={(e) => setIntegTiktokOpenId(e.target.value)}
                          placeholder="TikTok Open ID"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                        <input
                          type="password"
                          value={integTiktokToken}
                          onChange={(e) => setIntegTiktokToken(e.target.value)}
                          placeholder="TikTok Access Token"
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    </details>
                  </div>

                  <button
                    type="submit"
                    disabled={savingInteg}
                    className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-xs font-bold text-white shadow-md"
                  >
                    {savingInteg
                      ? "Criptografando e Salvando..."
                      : "Salvar Credenciais com Criptografia AES-256"}
                  </button>
                </form>
              </div>
            )}

            {/* ---------- ABA 6: HISTÓRICO DE PUBLICAÇÕES ---------- */}
            {clientTab === "history" &&
              (() => {
                const historyTopicMetaMap = buildTopicMetaMap(
                  workspace.topics
                );
                const historyCategoryOptions = buildPostCategoryOptions(
                  workspace.posts,
                  workspace.topics
                );
                const effectiveHistoryCategoryFilter =
                  historyCategoryFilter === "ALL" ||
                  historyCategoryOptions.some(
                    (o) => o.value === historyCategoryFilter
                  )
                    ? historyCategoryFilter
                    : "ALL";
                const historyTopicOptions = buildPostSpecificTopicOptions(
                  workspace.posts,
                  effectiveHistoryCategoryFilter,
                  workspace.topics
                );
                const effectiveHistoryTopicFilter =
                  historyTopicFilter === "ALL" ||
                  historyTopicOptions.some(
                    (o) => o.value === historyTopicFilter
                  )
                    ? historyTopicFilter
                    : "ALL";
                const hasActiveFilters = Boolean(
                  historyDateFrom ||
                  historyDateTo ||
                  historySearch.trim() ||
                  effectiveHistoryCategoryFilter !== "ALL" ||
                  effectiveHistoryTopicFilter !== "ALL" ||
                  historyStatusFilter !== "ALL"
                );
                const query = historySearch.trim().toLowerCase();

                const filteredPosts = workspace.posts.filter((p) => {
                  const localDateStr = new Date(
                    p.created_at
                  ).toLocaleDateString("sv-SE");
                  if (historyDateFrom && localDateStr < historyDateFrom) {
                    return false;
                  }
                  if (historyDateTo && localDateStr > historyDateTo) {
                    return false;
                  }
                  if (
                    effectiveHistoryCategoryFilter !== "ALL" &&
                    getPostCategoryKey(p, historyTopicMetaMap) !==
                      effectiveHistoryCategoryFilter
                  ) {
                    return false;
                  }
                  if (
                    effectiveHistoryTopicFilter !== "ALL" &&
                    getPostSpecificTopicKey(p) !==
                      effectiveHistoryTopicFilter
                  ) {
                    return false;
                  }
                  if (
                    historyStatusFilter !== "ALL" &&
                    p.status !== historyStatusFilter
                  ) {
                    return false;
                  }
                  if (query) {
                    const haystack = [
                      p.headline,
                      getPostTopicDisplay(p, historyTopicMetaMap),
                      p.content_json?.legenda,
                      p.ig_post_id,
                      p.fb_post_id,
                      p.tiktok_post_id,
                    ]
                      .filter(Boolean)
                      .join(" ")
                      .toLowerCase();
                    if (!haystack.includes(query)) return false;
                  }
                  return true;
                });

                const sortedFilteredPosts =
                  historySortBy === "ENGAGEMENT"
                    ? [...filteredPosts].sort((a, b) => {
                      const diff =
                        (b.organic_metrics?.engagement_score ?? -1) -
                        (a.organic_metrics?.engagement_score ?? -1);
                      if (diff !== 0) return diff;
                      return b.created_at.localeCompare(a.created_at);
                    })
                    : filteredPosts;

                const topHistoryScore = filteredPosts.reduce(
                  (max, p) =>
                    Math.max(max, p.organic_metrics?.engagement_score || 0),
                  0
                );

                const getMediaSig = (post: PostHistoryItem) =>
                  (post.image_urls_json || [])
                    .map((u) => (typeof u === "string" ? u.trim() : ""))
                    .filter(Boolean)
                    .join("|");

                const repostGroups = new Map<string, PostHistoryItem[]>();
                for (const post of workspace.posts) {
                  if (post.status === "ERROR" || !post.content_json?.is_repost) {
                    continue;
                  }
                  const sig =
                    getMediaSig(post) ||
                    post.content_json?.reposted_from_post_id ||
                    post.id;
                  const list = repostGroups.get(sig) || [];
                  list.push(post);
                  repostGroups.set(sig, list);
                }

                const totalRepostsByMediaSig = new Map<string, number>();
                const repostSeqByPostId = new Map<string, number>();
                repostGroups.forEach((group, sig) => {
                  const ordered = [...group].sort((a, b) =>
                    a.created_at.localeCompare(b.created_at)
                  );
                  totalRepostsByMediaSig.set(sig, ordered.length);
                  ordered.forEach((item, idx) => {
                    repostSeqByPostId.set(item.id, idx + 1);
                  });
                });

                const visiblePosts = sortedFilteredPosts.slice(
                  0,
                  historyVisibleCount
                );
                const remainingCount = Math.max(
                  0,
                  sortedFilteredPosts.length - visiblePosts.length
                );

                return (
                  <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900">
                          Histórico de Publicações ({workspace.posts.length})
                        </h2>
                        <p className="text-xs text-slate-500">
                          Exibindo <strong>{visiblePosts.length}</strong> de{" "}
                          <strong>{sortedFilteredPosts.length}</strong> post(s)
                          {hasActiveFilters ? " filtrados" : " mais recentes"} (20
                          por página)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setHistorySortBy("RECENT")}
                            className={`rounded-lg px-2.5 py-1 font-bold ${historySortBy === "RECENT"
                                ? "bg-slate-900 text-white"
                                : "text-slate-600 hover:bg-white"
                              }`}
                          >
                            Mais Recentes
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistorySortBy("ENGAGEMENT")}
                            className={`rounded-lg px-2.5 py-1 font-bold ${historySortBy === "ENGAGEMENT"
                                ? "bg-amber-500 text-white"
                                : "text-slate-600 hover:bg-white"
                              }`}
                          >
                            🔥 Melhor Engajamento
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={syncingPostEngagement}
                          onClick={() => void handleSyncHistoryEngagement()}
                          className="rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-extrabold text-cyan-800 hover:bg-cyan-100 disabled:opacity-60"
                        >
                          {syncingPostEngagement
                            ? "Sincronizando Meta..."
                            : "Atualizar Engajamento (Meta)"}
                        </button>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryDateFrom("");
                              setHistoryDateTo("");
                              setHistorySearch("");
                              setHistoryCategoryFilter("ALL");
                              setHistoryTopicFilter("ALL");
                              setHistoryStatusFilter("ALL");
                              setHistoryVisibleCount(50);
                            }}
                            className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
                          >
                            Limpar Filtros
                          </button>
                        )}
                      </div>
                    </div>

                    {engagementPermWarning && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                        {engagementPermWarning}
                      </div>
                    )}

                    {/* Barra de Filtros por Data, Categoria, Assunto, Status e Texto */}
                    <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Data Inicial (De)
                        </label>
                        <input
                          type="date"
                          value={historyDateFrom}
                          onChange={(e) => {
                            setHistoryDateFrom(e.target.value);
                            setHistoryVisibleCount(50);
                          }}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Data Final (Até)
                        </label>
                        <input
                          type="date"
                          value={historyDateTo}
                          onChange={(e) => {
                            setHistoryDateTo(e.target.value);
                            setHistoryVisibleCount(50);
                          }}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Categoria
                        </label>
                        <SearchableSelect
                          value={effectiveHistoryCategoryFilter}
                          onChange={(val) => {
                            setHistoryCategoryFilter(val);
                            setHistoryTopicFilter("ALL");
                            setHistoryVisibleCount(50);
                          }}
                          ariaLabel="Filtrar histórico de publicações por categoria"
                          searchPlaceholder="Digite para buscar categoria..."
                          className="mt-1"
                          options={[
                            {
                              value: "ALL",
                              label: `Todas as Categorias (${workspace.posts.length})`,
                            },
                            ...historyCategoryOptions.map((opt) => ({
                              value: opt.value,
                              label: `${opt.label} (${opt.count})`,
                            })),
                          ]}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Assunto
                        </label>
                        <SearchableSelect
                          value={effectiveHistoryTopicFilter}
                          onChange={(val) => {
                            setHistoryTopicFilter(val);
                            setHistoryVisibleCount(50);
                          }}
                          ariaLabel="Filtrar histórico de publicações por assunto"
                          searchPlaceholder="Digite para buscar assunto..."
                          className="mt-1"
                          options={[
                            {
                              value: "ALL",
                              label:
                                effectiveHistoryCategoryFilter === "ALL"
                                  ? `Todos os Assuntos (${historyTopicOptions.reduce((a, b) => a + b.count, 0)})`
                                  : `Todos da Categoria (${historyTopicOptions.reduce((a, b) => a + b.count, 0)})`,
                            },
                            ...historyTopicOptions.map((opt) => ({
                              value: opt.value,
                              label: `${opt.label} (${opt.count})`,
                            })),
                          ]}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Status da Publicação
                        </label>
                        <select
                          value={historyStatusFilter}
                          onChange={(e) => {
                            setHistoryStatusFilter(
                              e.target.value as
                              | "ALL"
                              | "PUBLISHED"
                              | "PENDING_APPROVAL"
                              | "ERROR"
                            );
                            setHistoryVisibleCount(50);
                          }}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                        >
                          <option value="ALL">Todos os Status</option>
                          <option value="PUBLISHED">Publicados (PUBLISHED)</option>
                          <option value="PENDING_APPROVAL">
                            Rascunhos Pendentes
                          </option>
                          <option value="ERROR">Com Erro (ERROR)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600">
                          Pesquisar Título / Legenda
                        </label>
                        <input
                          type="text"
                          value={historySearch}
                          onChange={(e) => {
                            setHistorySearch(e.target.value);
                            setHistoryVisibleCount(50);
                          }}
                          placeholder="Buscar palavra-chave..."
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    {filteredPosts.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center text-xs text-slate-500">
                        {workspace.posts.length === 0
                          ? "Nenhum post gerado ainda para esta empresa."
                          : "Nenhum post encontrado para a data ou filtro selecionado."}
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {visiblePosts.map((p) => (
                            <div
                              key={p.id}
                              className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                            >
                              <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                                {p.image_urls_json[0] ? (
                                  <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-slate-200">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        p.content_json?.video_url &&
                                        p.content_json?.is_raw_video
                                          ? setVideoPreviewModal({
                                              url: p.content_json.video_url,
                                              title: p.headline,
                                            })
                                          : setLightboxState({
                                              images: p.image_urls_json,
                                              title: p.headline,
                                            })
                                      }
                                      className="block h-full w-full cursor-zoom-in"
                                      title={
                                        p.content_json?.video_url &&
                                        p.content_json?.is_raw_video
                                          ? "Clique para assistir o vídeo"
                                          : "Clique para ampliar a imagem"
                                      }
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={p.image_urls_json[0]}
                                        alt={p.headline}
                                        className="h-full w-full object-cover transition hover:scale-105"
                                      />
                                      {p.image_urls_json.length > 1 && (
                                        <span className="absolute bottom-1 right-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                          {p.image_urls_json.length} slides
                                        </span>
                                      )}
                                      {p.content_json?.video_url && (
                                        <span className="absolute bottom-1 left-1 rounded bg-purple-700/90 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                                          {p.content_json?.is_raw_video
                                            ? "▶ Vídeo MP4"
                                            : "Reels MP4"}
                                        </span>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={Boolean(downloadingKey)}
                                      onClick={() =>
                                        void handleDownloadMedia(
                                          `history-${p.id}`,
                                          p.image_urls_json,
                                          buildDownloadBaseName(
                                            "pilotflow-post",
                                            p.headline
                                          )
                                        )
                                      }
                                      title={
                                        p.image_urls_json.length > 1
                                          ? `Baixar todos os ${p.image_urls_json.length} slides`
                                          : "Baixar imagem"
                                      }
                                      aria-label={
                                        p.image_urls_json.length > 1
                                          ? `Baixar todos os ${p.image_urls_json.length} slides`
                                          : "Baixar imagem"
                                      }
                                      className="absolute right-1.5 top-1.5 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/80 text-white shadow-md transition hover:bg-indigo-600 disabled:opacity-50"
                                    >
                                      <DownloadIcon className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : p.content_json?.video_url ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVideoPreviewModal({
                                        url: p.content_json!.video_url!,
                                        title: p.headline,
                                      })
                                    }
                                    title="Clique para assistir o vídeo"
                                    className="flex h-28 w-28 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-white transition hover:bg-slate-800"
                                  >
                                    <span className="text-xl">▶</span>
                                    <span className="mt-1 text-[10px] font-bold">
                                      Vídeo MP4
                                    </span>
                                  </button>
                                ) : null}
                                <div className="min-w-0 flex-1 space-y-1 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.status === "PENDING_APPROVAL"
                                          ? "bg-amber-100 text-amber-800"
                                          : p.status === "ERROR"
                                            ? "bg-rose-100 text-rose-700"
                                            : "bg-emerald-100 text-emerald-700"
                                          }`}
                                      >
                                        {p.status === "PENDING_APPROVAL"
                                          ? "RASCUNHO PENDENTE"
                                          : p.status}
                                      </span>
                                      {(() => {
                                        const mediaSig = getMediaSig(p);
                                        const totalReposts = mediaSig
                                          ? totalRepostsByMediaSig.get(mediaSig) ||
                                            0
                                          : 0;
                                        const repostSeq =
                                          repostSeqByPostId.get(p.id) ||
                                          totalReposts ||
                                          1;
                                        if (p.content_json?.is_repost) {
                                          const countLabel =
                                            repostSeq === totalReposts ||
                                            totalReposts <= 1
                                              ? `${totalReposts || 1}x`
                                              : `${repostSeq}/${totalReposts}x`;
                                          return (
                                            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-extrabold text-teal-800">
                                              ♻️ Repost {countLabel} (0 MB)
                                            </span>
                                          );
                                        }
                                        if (totalReposts > 0) {
                                          return (
                                            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 ring-1 ring-teal-200">
                                              ♻️ Repostado {totalReposts}x
                                            </span>
                                          );
                                        }
                                        return null;
                                      })()}
                                      {p.content_json?.exclude_from_repost && (
                                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                          Fora do rodízio
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-slate-400">
                                      {new Date(p.created_at).toLocaleString(
                                        "pt-BR"
                                      )}
                                    </span>
                                  </div>
                                  <p className="break-words text-sm font-extrabold text-slate-900">
                                    {p.headline}
                                  </p>
                                  <p className="text-[11px] font-semibold text-indigo-700">
                                    Categoria / Assunto:{" "}
                                    {getPostTopicDisplay(
                                      p,
                                      historyTopicMetaMap
                                    )}
                                  </p>
                                  <p className="text-[11px] text-slate-600">
                                    IA: {p.ai_provider_used} • {p.format} (
                                    {p.slides_count}x {p.aspect_ratio})
                                  </p>
                                  <p className="break-all font-mono text-[10px] text-indigo-700">
                                    IG: {p.ig_post_id || "—"} | FB:{" "}
                                    {p.fb_post_id || "—"} | TikTok:{" "}
                                    {p.tiktok_post_id || "—"}
                                  </p>
                                  {p.content_json?.video_url && (
                                    <a
                                      href={p.content_json.video_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-800 ring-1 ring-purple-200 hover:bg-purple-100"
                                    >
                                      ▶ Assistir / Baixar Reels MP4
                                    </a>
                                  )}
                                  {p.status === "PUBLISHED" &&
                                    (p.ig_post_id || p.fb_post_id) && (
                                      <div className="pt-1">
                                        <PostOrganicMetricsBar
                                          metrics={p.organic_metrics}
                                          isTopPerformer={
                                            topHistoryScore > 0 &&
                                            (p.organic_metrics
                                              ?.engagement_score || 0) ===
                                            topHistoryScore
                                          }
                                        />
                                      </div>
                                    )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenDraftInStudio(p)}
                                  className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
                                >
                                  {p.status === "PENDING_APPROVAL"
                                    ? "Visualizar & Editar Rascunho"
                                    : "Visualizar"}
                                </button>
                                {allowCampaignsInPlan &&
                                  p.status === "PUBLISHED" &&
                                  (p.ig_post_id || p.fb_post_id) && (
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenBoostModal(p)}
                                      className="rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:opacity-95"
                                    >
                                      Criar Campanha
                                    </button>
                                  )}
                                {p.status === "PUBLISHED" && (
                                  <PostExternalLinks
                                    companyId={workspace.company.id}
                                    post={p}
                                    onPermalinkResolved={(postId, metrics) => {
                                      if (metrics) {
                                        mergePostsOrganicMetrics({
                                          [postId]: metrics,
                                        });
                                      }
                                    }}
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const payload: WhatsAppPostPayload = {
                                      title: p.headline,
                                      caption: p.content_json?.legenda,
                                      hashtags: p.content_json?.hashtags,
                                      mediaUrls: p.image_urls_json,
                                      instagramUrl: p.organic_metrics?.ig?.permalink,
                                      facebookUrl: p.organic_metrics?.fb?.permalink,
                                    };
                                    void sharePostToWhatsApp(payload);
                                  }}
                                  className="rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-[#1ebe5d]"
                                  title="Enviar direto no WhatsApp (no PC copia a imagem p/ Ctrl+V e abre o WhatsApp Web)"
                                >
                                  WhatsApp
                                </button>
                                {p.status === "PENDING_APPROVAL" && (
                                  <button
                                    type="button"
                                    disabled={approvingPostId === p.id}
                                    onClick={() => handleApproveDraft(p.id)}
                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                  >
                                    {approvingPostId === p.id
                                      ? "Publicando..."
                                      : "Aprovar e Publicar"}
                                  </button>
                                )}
                                {p.status === "PUBLISHED" &&
                                  p.image_urls_json.length > 0 && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={
                                          repostingPostId === p.id || isDemoAccount
                                        }
                                        onClick={() => void handleRepostNow(p)}
                                        className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-[11px] font-bold text-teal-800 hover:bg-teal-100 disabled:opacity-60"
                                        title="Publicar novamente usando o mesmo link do R2 (0 MB)"
                                      >
                                        {repostingPostId === p.id
                                          ? "Repostando..."
                                          : "♻️ Repostar Agora"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          togglingRepostBlockId === p.id ||
                                          isDemoAccount
                                        }
                                        onClick={() =>
                                          void handleTogglePostRepostBlock(p)
                                        }
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                                      >
                                        {p.content_json?.exclude_from_repost
                                          ? "Incluir no Repost"
                                          : "Bloquear do Repost"}
                                      </button>
                                    </>
                                  )}
                                <button
                                  type="button"
                                  disabled={deletingPostId === p.id}
                                  onClick={() => openDeletePostModal(p)}
                                  className="ml-auto rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  {deletingPostId === p.id
                                    ? "Excluindo..."
                                    : "Excluir"}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Rodapé de Paginação (50 em 50) */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4">
                          <span className="text-xs font-semibold text-slate-600">
                            Mostrando <strong>{visiblePosts.length}</strong> de{" "}
                            <strong>{filteredPosts.length}</strong> post(s)
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {historyVisibleCount > 50 && (
                              <button
                                type="button"
                                onClick={() => setHistoryVisibleCount(50)}
                                className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
                              >
                                Mostrar apenas os últimos 50
                              </button>
                            )}
                            {remainingCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setHistoryVisibleCount((prev) => prev + 50)
                                }
                                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
                              >
                                + Carregar mais 50 posts (restam{" "}
                                {remainingCount})
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

            {/* ---------- ABA 7: CAMPANHAS (TRÁFEGO PAGO) ---------- */}
            {effectiveClientTab === "campaigns" && allowCampaignsInPlan && (
              <CampaignsPanel
                companyId={workspace.company.id}
                companyName={workspace.company.name}
                publishedPosts={workspace.posts}
                topics={workspace.topics}
                refreshKey={campaignsRefreshKey}
                onOpenBoostModal={(post) => void handleOpenBoostModal(post)}
                onOpenIntegrations={() => setClientTab("integrations")}
                onAccountsLoaded={setCompanyAdAccounts}
                onPostsEngagementSynced={mergePostsOrganicMetrics}
                onUseHookInStudio={(hookPrompt) => {
                  setStudioTopicId("__free__");
                  setStudioTitle("");
                  setStudioPrompt(hookPrompt);
                  setStudioPhotoMode(allowAiPhotoInPlan ? "AI_FULL_CREATIVE" : "NONE");
                  clearStudioPreviewCache(workspace?.company.id);
                  setStudioPreview(null);
                  setClientTab("studio");
                  setGlobalNotice({
                    type: "success",
                    text: "Gancho vencedor carregado no Estúdio Manual! Ajuste se desejar e gere uma nova prévia.",
                  });
                }}
              />
            )}

            {/* ---------- ABA 7B: COMENTÁRIOS (FACEBOOK & INSTAGRAM) ---------- */}
            {effectiveClientTab === "comments" && allowCommentDmInPlan && (
              <CommentAutomationPanel
                mode="comments_monitor"
                companyId={workspace.company.id}
                companyName={workspace.company.name}
                topics={workspace.topics}
                isDemoAccount={isDemoAccount}
                onOpenSettings={() => setClientTab("comment_automation")}
                onLogsViewed={(latestIso) =>
                  markCommentsSeen(workspace.company.id, latestIso)
                }
                onNotice={(notice) => setGlobalNotice(notice)}
              />
            )}

            {/* ---------- CONFIGURAÇÕES: ARMAZENAMENTO ---------- */}
            {effectiveClientTab === "storage" && (
              <StorageManagerPanel
                companyId={workspace.company.id}
                companyName={workspace.company.name}
                isDemoAccount={isDemoAccount}
                onSummaryUpdated={(s) => setStorageSummary(s)}
                onNotice={(notice) => setGlobalNotice(notice)}
                onHistoryPostsDeleted={() =>
                  void loadState(workspace.company.id)
                }
              />
            )}

            {/* ---------- CONFIGURAÇÕES: AUTO-DM (COMENTÁRIOS) ---------- */}
            {effectiveClientTab === "comment_automation" &&
              allowCommentDmInPlan && (
                <CommentAutomationPanel
                  mode="settings"
                  companyId={workspace.company.id}
                  companyName={workspace.company.name}
                  topics={workspace.topics}
                  isDemoAccount={isDemoAccount}
                  onOpenMonitor={() => setClientTab("comments")}
                  onNotice={(notice) => setGlobalNotice(notice)}
                />
              )}

            {/* ---------- ABA 8: SUPORTE ---------- */}
            {clientTab === "support" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm">
                    <div>
                      <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                        Suporte por E-mail
                      </span>
                      <h2 className="mt-2 text-base font-extrabold text-slate-900">
                        {SUPPORT_EMAIL}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        Canal oficial para dúvidas técnicas, solicitações e suporte
                        da sua conta PilotFlow.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                          `Suporte PilotFlow - ${workspace.company.name}`
                        )}`}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                      >
                        Enviar E-mail
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopySupportEmail()}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        {copiedSupportEmail ? "Copiado!" : "Copiar e-mail"}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
                    <div>
                      <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                        Suporte via WhatsApp
                      </span>
                      <h2 className="mt-2 text-base font-extrabold text-slate-900">
                        {SUPPORT_WHATSAPP_DISPLAY}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        A mensagem já abre identificada para sabermos que você está
                        vindo do suporte do PilotFlow:
                      </p>
                      <p className="mt-1.5 rounded-lg border border-emerald-100 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-medium text-emerald-900">
                        &ldquo;{buildSupportWhatsappPreviewText(workspace.company.name)}&rdquo;
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={buildSupportWhatsappUrl(workspace.company.name)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                      >
                        Falar no WhatsApp (Suporte PilotFlow) ↗
                      </a>
                      <Link
                        href="/suporte"
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        Abrir página /suporte ↗
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Caixa de Sugestões de Melhoria */}
                <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Dê sua sugestão para melhorar o projeto
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {TIP_ENCOURAGEMENT_TEXT}
                    </p>
                  </div>

                  {unseenCompletedTips.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
                      <span className="font-bold">
                        Você tem {unseenCompletedTips.length} sugestão(ões)
                        marcada(s) como atendida(s) abaixo!
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleMarkTipsSeen()}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        Marcar avisos como lidos
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleSubmitTip} className="space-y-3">
                    <textarea
                      rows={4}
                      required
                      minLength={5}
                      maxLength={2000}
                      value={tipMessage}
                      onChange={(e) => setTipMessage(e.target.value)}
                      placeholder="Descreva sua sugestão, ideia ou necessidade com o máximo de detalhes (onde você usaria, como gostaria que funcionasse e qual problema isso resolve no seu dia a dia)..."
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Sua sugestão vai direto para o painel administrativo do
                        PilotFlow em ordem de data.
                      </span>
                      <button
                        type="submit"
                        disabled={submittingTip}
                        className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                      >
                        {submittingTip ? "Enviando..." : "Enviar Sugestão"}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2 border-t border-slate-100 pt-4">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      Minhas Sugestões Enviadas ({(workspace.tips || []).length})
                    </h3>
                    {(workspace.tips || []).length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                        Você ainda não enviou nenhuma sugestão. Envie a primeira
                        acima!
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(workspace.tips || []).map((tip) => (
                          <div
                            key={tip.id}
                            className={`rounded-xl border p-4 text-xs ${tip.status === "COMPLETED"
                              ? "border-emerald-200 bg-emerald-50/50"
                              : "border-slate-200 bg-slate-50/60"
                              }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${tip.status === "COMPLETED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                                  }`}
                              >
                                {tip.status === "COMPLETED"
                                  ? `Concluída${tip.completed_at
                                    ? ` em ${new Date(
                                      tip.completed_at
                                    ).toLocaleDateString("pt-BR")}`
                                    : ""
                                  }`
                                  : "Em análise"}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                Enviada em{" "}
                                {new Date(tip.created_at).toLocaleString("pt-BR")}
                              </span>
                            </div>
                            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                              {tip.message}
                            </p>
                            {tip.status === "COMPLETED" && (
                              <div className="mt-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px] font-bold text-emerald-800">
                                {tip.admin_reply || TIP_COMPLETED_DEFAULT_MESSAGE}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {boostModalPost && allowCampaignsInPlan && workspace && (
              <BoostCampaignModal
                companyId={workspace.company.id}
                post={boostModalPost}
                availablePosts={workspace.posts}
                adAccounts={companyAdAccounts}
                fbPageId={workspace.integrations.fb_page_id || null}
                defaultAccountId={
                  companyAdAccounts.find((a) => a.is_default)?.ad_account_id ||
                  companyAdAccounts[0]?.ad_account_id ||
                  null
                }
                onClose={() => setBoostModalPost(null)}
                onOpenAccountSetup={() => setClientTab("campaigns")}
                onCreated={(campaign) => {
                  setBoostModalPost(null);
                  setCampaignsRefreshKey((prev) => prev + 1);
                  setClientTab("campaigns");
                  setGlobalNotice({
                    type: "success",
                    text: `Campanha "${campaign.name}" criada com sucesso na Meta Ads (status: PAUSED)! Ative quando estiver pronta.`,
                  });
                }}
              />
            )}
          </div>
        )}
      </main>

      <footer className="mx-auto mt-10 flex max-w-7xl flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 px-4 py-6 text-xs text-slate-500 md:px-8">
        <span>
          © {new Date().getFullYear()} Social PilotFlow SaaS • Meu Gestor
          Digital • (versão: {APP_VERSION})
        </span>
        <div className="flex items-center gap-4">
          <Link
            href="/suporte"
            className="font-semibold text-indigo-600 hover:underline"
          >
            Suporte
          </Link>
          <Link
            href="/termos"
            className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline"
          >
            Termos de Serviço
          </Link>
          <Link
            href="/privacidade"
            className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline"
          >
            Política de Privacidade
          </Link>
        </div>
      </footer>

      {viewScope === "admin" &&
        user.role === "SUPER_ADMIN" &&
        adminSnapshot &&
        !lightboxState && (
          <nav
            aria-label="Navegação admin mobile"
            className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-1.5 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.35rem)] shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.12)] backdrop-blur-xl sm:hidden"
          >
            <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
              {(
                [
                  ["overview", "Dashboard"],
                  ["companies", "Empresas"],
                  ["plans", "Planos"],
                  ["tips", "Sugestões"],
                  ["audit", "Auditoria"],
                ] as Array<[AdminTab, string]>
              ).map(([tabKey, shortLabel]) => {
                const active = adminTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setConfigMenuOpen(false);
                      if (adminTab !== tabKey && typeof window !== "undefined") {
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                      setAdminTab(tabKey);
                    }}
                    className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition ${
                      active
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-500/25"
                        : "text-slate-500 hover:bg-slate-100/80 hover:text-slate-800"
                    }`}
                  >
                    <span className="relative flex h-5 w-5 items-center justify-center">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        {tabKey === "overview" && (
                          <>
                            <line x1="4" y1="20" x2="20" y2="20" />
                            <rect x="5" y="11" width="3" height="6" rx="0.5" />
                            <rect x="10.5" y="7" width="3" height="10" rx="0.5" />
                            <rect x="16" y="4" width="3" height="13" rx="0.5" />
                          </>
                        )}
                        {tabKey === "companies" && (
                          <>
                            <rect x="4" y="3" width="16" height="18" rx="2" />
                            <line x1="9" y1="7" x2="9.01" y2="7" />
                            <line x1="15" y1="7" x2="15.01" y2="7" />
                            <line x1="9" y1="11" x2="9.01" y2="11" />
                            <line x1="15" y1="11" x2="15.01" y2="11" />
                            <path d="M10 21v-4h4v4" />
                          </>
                        )}
                        {tabKey === "plans" && (
                          <>
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                            <line x1="6" y1="15" x2="10" y2="15" />
                          </>
                        )}
                        {tabKey === "tips" && (
                          <>
                            <path d="M9 18h6" />
                            <path d="M10 22h4" />
                            <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z" />
                          </>
                        )}
                        {tabKey === "audit" && (
                          <>
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="8" y1="13" x2="16" y2="13" />
                            <line x1="8" y1="17" x2="13" y2="17" />
                          </>
                        )}
                      </svg>
                      {tabKey === "tips" && openAdminTipsCount > 0 && (
                        <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-extrabold leading-none text-slate-900 ring-2 ring-white">
                          {openAdminTipsCount}
                        </span>
                      )}
                    </span>
                    <span className="max-w-full truncate text-[10px] font-bold leading-tight tracking-tight">
                      {shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}

      {viewScope === "client" && !lightboxState && !boostModalPost && (
        <nav
          aria-label="Navegação principal mobile"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-1.5 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.35rem)] shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.12)] backdrop-blur-xl sm:hidden"
        >
          <div
            className={`mx-auto grid max-w-lg gap-1 ${
              allowCampaignsInPlan && allowCommentDmInPlan
                ? "grid-cols-6"
                : allowCampaignsInPlan || allowCommentDmInPlan
                  ? "grid-cols-5"
                  : "grid-cols-4"
            }`}
          >
            {(
              (
                [
                  ["dashboard", "Dashboard"],
                  ["topics", "Assuntos"],
                  ["studio", "Estúdio"],
                  ["history", "Histórico"],
                  ["campaigns", "Campanhas"],
                  ["comments", "Comentários"],
                ] as Array<[ClientTab, string]>
              ).filter(([tabKey]) => {
                if (tabKey === "campaigns") return allowCampaignsInPlan;
                if (tabKey === "comments") return allowCommentDmInPlan;
                return true;
              })
            ).map(([tabKey, shortLabel]) => {
              const active = effectiveClientTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setConfigMenuOpen(false);
                    if (tabKey === "comments" && workspace?.company?.id) {
                      markCommentsSeen(workspace.company.id);
                    }
                    if (clientTab !== tabKey && typeof window !== "undefined") {
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                    setClientTab(tabKey);
                  }}
                  className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition ${
                    active
                      ? "bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 text-white shadow-sm shadow-indigo-500/25"
                      : "text-slate-500 hover:bg-slate-100/80 hover:text-slate-800"
                  }`}
                >
                  <span className="relative flex h-5 w-5 items-center justify-center">
                    {tabKey === "dashboard" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <rect x="3" y="3" width="7" height="7" rx="1.5" />
                        <rect x="14" y="3" width="7" height="7" rx="1.5" />
                        <rect x="14" y="14" width="7" height="7" rx="1.5" />
                        <rect x="3" y="14" width="7" height="7" rx="1.5" />
                      </svg>
                    )}
                    {tabKey === "topics" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                        <line x1="7" y1="7" x2="7.01" y2="7" />
                      </svg>
                    )}
                    {tabKey === "studio" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <rect x="3" y="3" width="18" height="18" rx="3" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <path d="M21 15l-5-5L5 21" />
                      </svg>
                    )}
                    {tabKey === "history" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <polyline points="12 7 12 12 15 15" />
                      </svg>
                    )}
                    {tabKey === "campaigns" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <path d="M3 11l18-5v12L3 13v-2z" />
                        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                      </svg>
                    )}
                    {tabKey === "comments" && (
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5"
                      >
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </svg>
                    )}
                    {tabKey === "dashboard" && pendingDrafts.length > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-extrabold leading-none text-slate-900 ring-2 ring-white">
                        {pendingDrafts.length}
                      </span>
                    )}
                    {tabKey === "comments" && unreadCommentsCount > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-extrabold leading-none text-slate-900 ring-2 ring-white">
                        {unreadCommentsCount > 99 ? "99+" : unreadCommentsCount}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate text-[10px] font-bold leading-tight tracking-tight">
                    {shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {viewScope === "client" &&
        !lightboxState &&
        !boostModalPost &&
        !deletePostModalState && (
        <AjudaIAClient
          variant="panel"
          companyId={workspace.company.id}
          companyName={workspace.company.name}
          integrations={workspace.integrations}
          messages={assistantMessages}
          setMessages={setAssistantMessages}
          isOpen={assistantOpen}
          onOpenChange={setAssistantOpen}
          onKeyActivated={(nextInteg) => {
            setWorkspace((prev) =>
              prev ? { ...prev, integrations: nextInteg } : prev
            );
            syncWorkspaceForms({ ...workspace, integrations: nextInteg });
          }}
          onNavigateTab={(tab: AssistantNavigationTarget) => {
            setViewScope("client");
            setClientTab(tab);
          }}
          onApplyTopicDraft={handleApplyAssistantTopicDraft}
        />
      )}

      {lightboxState && (
        <ImageLightboxModal
          images={lightboxState.images}
          title={lightboxState.title}
          initialIndex={lightboxState.initialIndex}
          onClose={() => setLightboxState(null)}
        />
      )}

      {duplicateConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!duplicatingTopic) setDuplicateConfirmTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-amber-700">
                  Confirmação Necessária
                </p>
                <h3 className="mt-1 text-base font-extrabold text-slate-900">
                  Duplicar assunto agendado
                </h3>
              </div>
              <button
                type="button"
                disabled={duplicatingTopic}
                onClick={() => setDuplicateConfirmTarget(null)}
                className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                Fechar
              </button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Será criada uma cópia completa de{" "}
              <strong>{duplicateConfirmTarget.topic.title}</strong> na categoria{" "}
              <strong>
                {duplicateConfirmTarget.topic.category_name?.trim() || "Geral"}
              </strong>{" "}
              (mantendo prompt, horários, formato, modo visual e modelos de IA).
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  Título do assunto duplicado
                </label>
                <input
                  type="text"
                  value={duplicateConfirmTarget.newTitle}
                  disabled={duplicatingTopic}
                  onChange={(e) =>
                    setDuplicateConfirmTarget((prev) =>
                      prev ? { ...prev, newTitle: e.target.value } : prev
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500"
                />
              </div>

              {duplicateConfirmTarget.photosCount > 0 && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={duplicateConfirmTarget.copyPhotos}
                    disabled={duplicatingTopic}
                    onChange={(e) =>
                      setDuplicateConfirmTarget((prev) =>
                        prev ? { ...prev, copyPhotos: e.target.checked } : prev
                      )
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                  <span>
                    <strong>
                      Copiar também as {duplicateConfirmTarget.photosCount}{" "}
                      foto(s) do Kit Visual
                    </strong>{" "}
                    (etiquetas e status ativo mantidos, com contador zerado).
                  </span>
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={duplicatingTopic}
                onClick={() => setDuplicateConfirmTarget(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  duplicatingTopic || !duplicateConfirmTarget.newTitle.trim()
                }
                onClick={() => void confirmDuplicateTopic()}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {duplicatingTopic ? "Duplicando..." : "Confirmar Duplicação"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletePostModalState && (() => {
        const {
          post,
          deleteFacebookFeed,
          deleteFacebookReels,
          deleteInstagramFeed,
          deleteInstagramReels,
          deleteInstagramStories,
          deleteR2,
          deleteOwnUnusedMedia,
          confirmed,
        } = deletePostModalState;
        const isBusy = deletingPostId === post.id;
        const channelIds = extractPublishedMetaChannelIds(post);
        const hasFbFeed = Boolean(channelIds.fb_feed);
        const hasFbReels = Boolean(channelIds.fb_reels);
        const hasFbStories = channelIds.fb_stories.length > 0;
        const hasIgFeed = Boolean(channelIds.ig_feed);
        const hasIgReels = Boolean(channelIds.ig_reels);
        const hasIgStories = channelIds.ig_stories.length > 0;
        const hasRealTikTok = isRealExternalPostId(post.tiktok_post_id);
        const canDeleteInMeta =
          hasFbFeed ||
          hasFbReels ||
          hasIgFeed ||
          hasIgReels ||
          hasIgStories;
        const socialMasterChecked =
          (hasFbFeed && deleteFacebookFeed) ||
          (hasFbReels && deleteFacebookReels) ||
          (hasIgFeed && deleteInstagramFeed) ||
          (hasIgReels && deleteInstagramReels) ||
          (hasIgStories && deleteInstagramStories);
        const channelCheckboxes: Array<{
          key:
            | "deleteFacebookFeed"
            | "deleteFacebookReels"
            | "deleteInstagramFeed"
            | "deleteInstagramReels"
            | "deleteInstagramStories";
          available: boolean;
          checked: boolean;
          label: string;
        }> = [
          {
            key: "deleteFacebookFeed",
            available: hasFbFeed,
            checked: deleteFacebookFeed,
            label: "Facebook Feed",
          },
          {
            key: "deleteFacebookReels",
            available: hasFbReels,
            checked: deleteFacebookReels,
            label: "Facebook Reels",
          },
          {
            key: "deleteInstagramFeed",
            available: hasIgFeed,
            checked: deleteInstagramFeed,
            label: "Instagram Feed",
          },
          {
            key: "deleteInstagramReels",
            available: hasIgReels,
            checked: deleteInstagramReels,
            label: "Instagram Reels",
          },
          {
            key: "deleteInstagramStories",
            available: hasIgStories,
            checked: deleteInstagramStories,
            label: `Instagram Stories (${channelIds.ig_stories.length})`,
          },
        ];
        const hasAnyMedia = Boolean(
          (post.image_urls_json && post.image_urls_json.length > 0) ||
            (post.story_image_urls_json &&
              post.story_image_urls_json.length > 0) ||
            (post.content_json?.story_image_urls &&
              post.content_json.story_image_urls.length > 0) ||
            post.content_json?.video_url ||
            post.content_json?.enhanced_photo_url ||
            post.content_json?.original_photo_url
        );

        return (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-label="Excluir publicação permanentemente"
            onClick={() => {
              if (!isBusy) setDeletePostModalState(null);
            }}
          >
            <div
              className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Cabeçalho idêntico ao DoubleConfirmDeleteModal */}
              <div className="shrink-0 border-b border-rose-100 bg-rose-50/80 px-5 py-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-base text-rose-700">
                    ⚠️
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
                      Dupla Confirmação Obrigatória
                    </span>
                    <h3 className="mt-1 text-sm font-extrabold text-slate-900">
                      Excluir publicação permanentemente
                    </h3>
                  </div>
                </div>
              </div>

              {/* Conteúdo rolável no padrão do sistema */}
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-5 text-xs leading-relaxed text-slate-700">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Item selecionado
                    </p>
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {post.status === "PENDING_APPROVAL"
                        ? "RASCUNHO PENDENTE"
                        : post.status}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words font-extrabold text-slate-900">
                    {post.headline || "Publicação do histórico"}
                  </p>
                  <p className="mt-1 break-all font-mono text-[10px] text-slate-500">
                    IG Feed: {channelIds.ig_feed || "—"} | IG Reels:{" "}
                    {channelIds.ig_reels || "—"} | IG Stories:{" "}
                    {channelIds.ig_stories.length > 0
                      ? `${channelIds.ig_stories.length} ID(s)`
                      : "—"}{" "}
                    | FB Feed: {channelIds.fb_feed || "—"} | FB Reels:{" "}
                    {channelIds.fb_reels || "—"} | FB Stories:{" "}
                    {channelIds.fb_stories.length > 0
                      ? `${channelIds.fb_stories.length} ID(s)`
                      : "—"}{" "}
                    | TikTok: {post.tiktok_post_id || "—"}
                  </p>
                </div>

                <p className="text-slate-600">
                  A publicação será removida permanentemente do seu{" "}
                  <strong>Histórico de Posts</strong> no PilotFlow. Marque abaixo
                  o que deseja excluir também nas redes sociais e no Cloudflare R2:
                </p>

                {/* Seletor 1: Redes Sociais por canal (Feed, Reels e Stories) */}
                <div
                  className={`rounded-xl border p-3 transition ${
                    canDeleteInMeta
                      ? "border-slate-200 bg-slate-50/80"
                      : "border-slate-200/80 bg-slate-50/50 opacity-80"
                  }`}
                >
                  <div className="space-y-1.5">
                    <label
                      className={`flex items-start gap-2.5 ${
                        canDeleteInMeta ? "cursor-pointer" : "cursor-not-allowed"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={socialMasterChecked}
                        disabled={isBusy || !canDeleteInMeta}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setDeletePostModalState((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  deleteFacebookFeed: hasFbFeed ? checked : false,
                                  deleteFacebookReels: hasFbReels ? checked : false,
                                  deleteInstagramFeed: hasIgFeed ? checked : false,
                                  deleteInstagramReels: hasIgReels ? checked : false,
                                  deleteInstagramStories: hasIgStories ? checked : false,
                                }
                              : prev
                          );
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 disabled:cursor-not-allowed"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <strong className="text-slate-900">
                            1. Excluir também nas redes sociais
                          </strong>
                          {!canDeleteInMeta && !hasRealTikTok && !hasFbStories && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              Não publicada externamente
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-600">
                          {canDeleteInMeta
                            ? "Marque este item para selecionar todos ou escolha abaixo exatamente quais formatos deseja excluir via Meta Graph API:"
                            : hasRealTikTok || hasFbStories
                              ? "Nenhum canal com exclusão automática por API disponível neste registro."
                              : "Este registro ainda não foi publicado no Facebook/Instagram (rascunho ou erro)."}
                        </p>
                      </div>
                    </label>

                    {canDeleteInMeta && (
                      <div className="space-y-1.5 pl-6 pt-1">
                        <div className="flex flex-wrap gap-2">
                          {channelCheckboxes
                            .filter((item) => item.available)
                            .map((item) => (
                              <label
                                key={item.key}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-indigo-50/40"
                              >
                                <input
                                  type="checkbox"
                                  checked={item.checked}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    setDeletePostModalState((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            [item.key]: e.target.checked,
                                          }
                                        : prev
                                    )
                                  }
                                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                                />
                                {item.label}
                              </label>
                            ))}
                        </div>
                      </div>
                    )}

                    {hasFbStories && (
                      <p className="ml-6 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-900">
                        Facebook Stories ({channelIds.fb_stories.length}): a API
                        oficial da Meta não permite excluir Stories de Página por
                        terceiros — expira automaticamente em 24h ou remova
                        manualmente no app do Facebook / Meta Business Suite.
                      </p>
                    )}

                    {hasRealTikTok && (
                      <p className="ml-6 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-900">
                        TikTok: a API oficial pública não permite excluir
                        publicações por terceiros — remova manualmente no app
                        do TikTok.
                      </p>
                    )}
                  </div>
                </div>

                {/* Seletor 2: Cloudflare R2 padrão (sempre visível) */}
                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3 transition ${
                    hasAnyMedia
                      ? "cursor-pointer border-slate-200 bg-slate-50/80 hover:border-indigo-200"
                      : "cursor-not-allowed border-slate-200/80 bg-slate-50/50 opacity-75"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={deleteR2}
                    disabled={isBusy || !hasAnyMedia}
                    onChange={(e) =>
                      setDeletePostModalState((prev) =>
                        prev ? { ...prev, deleteR2: e.target.checked } : prev
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center justify-between gap-1.5">
                      <strong className="text-slate-900">
                        2. Excluir mídias deste post no Cloudflare R2
                      </strong>
                      {!hasAnyMedia && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          Sem mídias no R2
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] leading-relaxed text-slate-600">
                      Apaga imagens, stories e vídeos que não estejam vinculados
                      a assuntos ativos — e também remove fotos cujo{" "}
                      <strong>assunto esteja pausado</strong> (protege fotos em
                      assuntos ativos, logos e campanhas em veiculação).
                    </span>
                  </span>
                </label>

                {/* Seletor 3: Imagem própria sem veiculação (sempre visível) */}
                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3 transition ${
                    hasAnyMedia
                      ? "cursor-pointer border-slate-200 bg-slate-50/80 hover:border-amber-300"
                      : "cursor-not-allowed border-slate-200/80 bg-slate-50/50 opacity-75"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={deleteOwnUnusedMedia}
                    disabled={isBusy || !hasAnyMedia}
                    onChange={(e) =>
                      setDeletePostModalState((prev) =>
                        prev
                          ? { ...prev, deleteOwnUnusedMedia: e.target.checked }
                          : prev
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-amber-600 disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center justify-between gap-1.5">
                      <strong className="text-slate-900">
                        3. Excluir também imagem própria sem veiculação no R2
                      </strong>
                      {!hasAnyMedia && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          Sem mídias no R2
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] leading-relaxed text-slate-600">
                      Exclui do R2 a foto própria/original deste post caso ela{" "}
                      <strong>não esteja vinculada a nenhum assunto ativo</strong>{" "}
                      e <strong>não esteja em veiculação de campanha</strong>.
                      Se pertencer a um assunto ativo, ela será preservada
                      intacta para não quebrar (404); se o assunto estiver
                      pausado, poderá ser removida.
                    </span>
                  </span>
                </label>

                {deletePostModalState.modalError && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-900">
                    {deletePostModalState.modalError}
                  </div>
                )}

                {/* Dupla confirmação no padrão exato do DoubleConfirmDeleteModal */}
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs font-bold text-rose-950">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={isBusy}
                    onChange={(e) =>
                      setDeletePostModalState((prev) =>
                        prev ? { ...prev, confirmed: e.target.checked } : prev
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-rose-300 text-rose-600 focus:ring-rose-500 disabled:cursor-not-allowed"
                  />
                  <span>
                    Sim, tenho certeza e desejo confirmar esta exclusão
                    permanente conforme as opções marcadas acima.
                  </span>
                </label>
              </div>

              {/* Rodapé idêntico ao DoubleConfirmDeleteModal */}
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setDeletePostModalState(null)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isBusy || !confirmed}
                  onClick={() => void confirmDeletePostFromModal()}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-200 disabled:text-rose-500"
                >
                  {isBusy ? "Excluindo..." : "Excluir Publicação"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {videoPreviewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          onClick={() => setVideoPreviewModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <p className="truncate text-xs font-bold text-white">
                {videoPreviewModal.title}
              </p>
              <button
                type="button"
                onClick={() => setVideoPreviewModal(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              >
                Fechar
              </button>
            </div>
            <div className="bg-black">
              <video
                src={videoPreviewModal.url}
                controls
                autoPlay
                playsInline
                className="max-h-[75vh] w-full"
              />
            </div>
          </div>
        </div>
      )}

      <DoubleConfirmDeleteModal
        request={deleteConfirmRequest}
        onClose={() => setDeleteConfirmRequest(null)}
      />
    </div>
  );
}
