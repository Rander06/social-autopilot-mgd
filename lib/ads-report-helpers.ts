import {
  AdCampaignAdRecord,
  AdCampaignRecord,
  AdCampaignStatus,
  AdDecisionVerdict,
  AdInsightsSnapshot,
  AdInsightsWindow,
  AdInsightsWindowMetrics,
  AdSetVerdictSummary,
  PostHistoryItem,
  Topic,
} from "./types";

export interface TopicMetaInfo {
  title: string;
  categoryName: string | null;
}

export function buildTopicMetaMap(
  topics?: Array<{ id: string; title: string; category_name?: string | null }>
): Map<string, TopicMetaInfo> {
  const map = new Map<string, TopicMetaInfo>();
  for (const t of topics || []) {
    if (t.id && t.title?.trim()) {
      map.set(t.id, {
        title: t.title.trim(),
        categoryName: t.category_name?.trim() || null,
      });
    }
  }
  return map;
}

export function buildTopicTitleMap(
  topics?: Array<{ id: string; title: string; category_name?: string | null }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of topics || []) {
    if (t.id && t.title?.trim()) {
      map.set(t.id, t.title.trim());
    }
  }
  return map;
}

function getResolvedPostCategory(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string | null {
  const id = post.topic_id?.trim();
  const fromTopic = id ? topicMetaMap?.get(id)?.categoryName : null;
  return fromTopic?.trim() || post.category_name?.trim() || null;
}

export function getPostTopicKey(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string {
  const cat = getResolvedPostCategory(post, topicMetaMap);
  if (cat) return `cat:${cat.toLowerCase()}`;
  const id = post.topic_id?.trim();
  if (id) return `id:${id}`;
  const title = post.topic_title?.trim();
  if (title) return `title:${title.toLowerCase()}`;
  return "__MANUAL__";
}

export function getPostTopicLabel(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo> | Map<string, string>
): string {
  const id = post.topic_id?.trim();
  const entry = id ? topicMetaMap?.get(id) : undefined;
  const resolvedTitle =
    typeof entry === "string" ? entry : entry?.title;
  if (resolvedTitle) return resolvedTitle;
  if (post.topic_title?.trim()) {
    return post.topic_title.trim();
  }
  if (!id) {
    return "Estúdio Manual / Sem Assunto";
  }
  return "Assunto anterior (removido)";
}

export function getPostTopicDisplay(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string {
  const cat = getResolvedPostCategory(post, topicMetaMap);
  const title = getPostTopicLabel(post, topicMetaMap);
  if (cat && title && cat.toLowerCase() !== title.toLowerCase()) {
    return `${cat} › ${title}`;
  }
  return cat || title;
}

export function getPostCategoryFilterLabel(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string {
  const cat = getResolvedPostCategory(post, topicMetaMap);
  if (cat) return cat;
  return getPostTopicLabel(post, topicMetaMap);
}

export function normalizeCategoryBasic(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function singularizePtWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("oes") || word.endsWith("aes") || word.endsWith("aos")) {
    return `${word.slice(0, -3)}ao`;
  }
  if (word.endsWith("eis") && word.length > 4) {
    return `${word.slice(0, -3)}el`;
  }
  if (word.endsWith("ais") && word.length > 4) {
    return `${word.slice(0, -2)}l`;
  }
  if (word.endsWith("ns") && word.length > 3) {
    return `${word.slice(0, -2)}m`;
  }
  if (word.endsWith("is") && word.length > 4) {
    return `${word.slice(0, -1)}`;
  }
  if (word.endsWith("es") && word.length > 4 && !/(ss|ch|sh|x|z)es$/.test(word)) {
    return word.slice(0, -1);
  }
  if (word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

export function normalizeCategoryTokensKey(raw: string): string {
  const stopWords = new Set(["de", "da", "do", "das", "dos", "e", "para", "com", "em"]);
  const words = normalizeCategoryBasic(raw)
    .split(" ")
    .filter((w) => w && !stopWords.has(w))
    .map(singularizePtWord);
  return words.join(" ");
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let cur = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const next = Math.min(prev[j] + 1, cur + 1, prev[j - 1] + cost);
      prev[j - 1] = cur;
      cur = next;
    }
    prev[b.length] = cur;
  }
  return prev[b.length];
}

export function findSimilarTopicCategory<
  T extends { id?: string; name: string },
>(
  candidateRaw: string,
  existingCategories: T[],
  excludeId?: string
): T | null {
  const basicA = normalizeCategoryBasic(candidateRaw);
  const tokenA = normalizeCategoryTokensKey(candidateRaw);
  if (!basicA) return null;

  for (const cat of existingCategories) {
    if (excludeId && cat.id === excludeId) continue;
    const basicB = normalizeCategoryBasic(cat.name);
    const tokenB = normalizeCategoryTokensKey(cat.name);
    if (!basicB) continue;

    if (basicA === basicB || (tokenA && tokenA === tokenB)) {
      return cat;
    }

    const compactA = tokenA.replace(/\s+/g, "");
    const compactB = tokenB.replace(/\s+/g, "");
    const maxLen = Math.max(compactA.length, compactB.length);
    if (maxLen >= 4 && Math.abs(compactA.length - compactB.length) <= 2) {
      const dist = levenshteinDistance(compactA, compactB);
      if (maxLen >= 7 ? dist <= 2 : dist <= 1) {
        return cat;
      }
    }
  }
  return null;
}

export function getPostCategoryKey(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string {
  const cat = getResolvedPostCategory(post, topicMetaMap);
  if (cat) return `cat:${normalizeCategoryBasic(cat) || cat.toLowerCase()}`;
  if (!post.topic_id?.trim()) return "__MANUAL__";
  return "__NO_CAT__";
}

export function getPostCategoryOptionLabel(
  post: PostHistoryItem,
  topicMetaMap?: Map<string, TopicMetaInfo>
): string {
  const cat = getResolvedPostCategory(post, topicMetaMap);
  if (cat) return cat;
  if (!post.topic_id?.trim()) return "Estúdio Manual / Sem Assunto";
  return "Sem Categoria (Assuntos Antigos)";
}

export function buildPostCategoryOptions(
  posts: PostHistoryItem[],
  topics?: Pick<Topic, "id" | "title" | "category_name">[]
): Array<{ value: string; label: string; count: number }> {
  const topicMetaMap = buildTopicMetaMap(topics);
  const map = new Map<string, { value: string; label: string; count: number }>();

  for (const p of posts) {
    const value = getPostCategoryKey(p, topicMetaMap);
    const label = getPostCategoryOptionLabel(p, topicMetaMap);
    const existing = map.get(value);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(value, { value, label, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR")
  );
}

export function getPostSpecificTopicKey(post: PostHistoryItem): string {
  const id = post.topic_id?.trim();
  if (id) return `id:${id}`;
  const title = post.topic_title?.trim();
  if (title) return `title:${title.toLowerCase()}`;
  return "__MANUAL__";
}

export function buildPostSpecificTopicOptions(
  posts: PostHistoryItem[],
  categoryFilter: string,
  topics?: Pick<Topic, "id" | "title" | "category_name">[]
): Array<{ value: string; label: string; count: number }> {
  const topicMetaMap = buildTopicMetaMap(topics);
  const map = new Map<string, { value: string; label: string; count: number }>();

  for (const p of posts) {
    if (
      categoryFilter !== "ALL" &&
      getPostCategoryKey(p, topicMetaMap) !== categoryFilter
    ) {
      continue;
    }
    const value = getPostSpecificTopicKey(p);
    const label = getPostTopicLabel(p, topicMetaMap);
    const existing = map.get(value);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(value, { value, label, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR")
  );
}

export function buildPostTopicOptions(
  posts: PostHistoryItem[],
  topics?: Pick<Topic, "id" | "title" | "category_name">[]
): Array<{ value: string; label: string; count: number }> {
  const topicMetaMap = buildTopicMetaMap(topics);
  const map = new Map<string, { value: string; label: string; count: number }>();

  for (const p of posts) {
    const value = getPostTopicKey(p, topicMetaMap);
    const label = getPostCategoryFilterLabel(p, topicMetaMap);
    const existing = map.get(value);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(value, { value, label, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR")
  );
}

export const WINDOW_LABELS: Record<AdInsightsWindow, string> = {
  "4d": "4 dias",
  "7d": "7 dias",
  "14d": "14 dias",
  "30d": "30 dias",
};

export interface ComputedWindowMetrics {
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number | null;
  cpm: number | null;
  frequency: number;
  conversions: number;
  revenue: number;
  cpa: number | null;
  roas: number | null;
}

export function formatBrDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildDateRangeList(startIso: string, endIso: string): string[] {
  const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startIso);
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endIso);
  if (!startMatch || !endMatch) return [getLocalIsoDate(0)];
  const cur = new Date(
    Number(startMatch[1]),
    Number(startMatch[2]) - 1,
    Number(startMatch[3]),
    12,
    0,
    0,
    0
  );
  const end = new Date(
    Number(endMatch[1]),
    Number(endMatch[2]) - 1,
    Number(endMatch[3]),
    12,
    0,
    0,
    0
  );
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime()) || cur > end) {
    return [endIso || startIso || getLocalIsoDate(0)];
  }
  const dates: string[] = [];
  for (let i = 0; i < 180 && cur <= end; i += 1) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const day = String(cur.getDate()).padStart(2, "0");
    dates.push(`${y}-${m}-${day}`);
    cur.setDate(cur.getDate() + 1);
  }
  return dates.length > 0 ? dates : [endIso];
}

export function resolveDateRangeMeta(
  startDate: string,
  endDate: string,
  defaultStartDate: string,
  defaultEndDate: string
): {
  effectiveStartDate: string;
  effectiveEndDate: string;
  orderedDates: string[];
  rangeDaysCount: number;
  isDefault7Days: boolean;
  matchedPresetWindow: AdInsightsWindow | null;
  nearestWindow: AdInsightsWindow;
  periodLabel: string;
  periodSlug: string;
} {
  const effectiveEndDate = endDate || defaultEndDate;
  const effectiveStartDate =
    startDate && startDate <= effectiveEndDate ? startDate : effectiveEndDate;
  const orderedDates = buildDateRangeList(effectiveStartDate, effectiveEndDate);
  const rangeDaysCount = orderedDates.length;
  const isDefault7Days =
    effectiveStartDate === defaultStartDate &&
    effectiveEndDate === defaultEndDate;
  const matchedPresetWindow: AdInsightsWindow | null =
    effectiveEndDate === defaultEndDate
      ? rangeDaysCount === 4
        ? "4d"
        : rangeDaysCount === 7
          ? "7d"
          : rangeDaysCount === 14
            ? "14d"
            : rangeDaysCount === 30
              ? "30d"
              : null
      : null;
  const nearestWindow: AdInsightsWindow =
    rangeDaysCount <= 4
      ? "4d"
      : rangeDaysCount <= 7
        ? "7d"
        : rangeDaysCount <= 14
          ? "14d"
          : "30d";
  const periodLabel = `${formatBrDate(effectiveStartDate)} a ${formatBrDate(effectiveEndDate)} (${rangeDaysCount} ${rangeDaysCount === 1 ? "dia" : "dias"})`;
  const periodSlug = `${effectiveStartDate}_a_${effectiveEndDate}`;

  return {
    effectiveStartDate,
    effectiveEndDate,
    orderedDates,
    rangeDaysCount,
    isDefault7Days,
    matchedPresetWindow,
    nearestWindow,
    periodLabel,
    periodSlug,
  };
}

export function extractWindowMetrics(
  snapshot: AdInsightsSnapshot | undefined,
  win: AdInsightsWindow
): ComputedWindowMetrics {
  const w: Partial<AdInsightsWindowMetrics> =
    snapshot?.windows?.[win] || snapshot || {};
  const spend = Number(w.spend || 0);
  const impressions = Number(w.impressions || 0);
  const clicks = Number(w.clicks || 0);
  const conversions = Number(w.conversions || 0);
  const revenue = Number(w.revenue || 0);
  const ctr =
    w.ctr !== undefined && w.ctr !== null
      ? Number(w.ctr)
      : impressions > 0
        ? (clicks / impressions) * 100
        : 0;
  const cpc =
    w.cpc !== undefined && w.cpc !== null && Number(w.cpc) > 0
      ? Number(w.cpc)
      : clicks > 0
        ? spend / clicks
        : null;
  const cpm =
    w.cpm !== undefined && w.cpm !== null && Number(w.cpm) > 0
      ? Number(w.cpm)
      : impressions > 0
        ? (spend / impressions) * 1000
        : null;
  const cpa =
    w.cpa !== undefined && w.cpa !== null
      ? Number(w.cpa)
      : conversions > 0
        ? spend / conversions
        : null;
  const roas =
    w.roas !== undefined && w.roas !== null
      ? Number(w.roas)
      : spend > 0 && revenue > 0
        ? revenue / spend
        : null;
  return {
    spend,
    impressions,
    clicks,
    ctr,
    cpc,
    cpm,
    frequency: Number(w.frequency || 0),
    conversions,
    revenue,
    cpa,
    roas,
  };
}

export function extractRangeMetrics(
  snapshot: AdInsightsSnapshot | undefined,
  startIso: string,
  endIso: string,
  matchedPreset: AdInsightsWindow | null,
  fallbackWin: AdInsightsWindow
): ComputedWindowMetrics {
  if (matchedPreset && snapshot?.windows?.[matchedPreset]) {
    return extractWindowMetrics(snapshot, matchedPreset);
  }
  const dailyPoints = snapshot?.daily || [];
  if (dailyPoints.length > 0) {
    let spend = 0;
    let impressions = 0;
    let clicks = 0;
    let conversions = 0;
    let revenue = 0;
    for (const pt of dailyPoints) {
      const key = String(pt.date || "").slice(0, 10);
      if (key < startIso || key > endIso) continue;
      spend += Number(pt.spend || 0);
      impressions += Number(pt.impressions || 0);
      clicks += Number(pt.clicks || 0);
      conversions += Number(pt.conversions || 0);
      revenue += Number(pt.revenue || 0);
    }
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
    const cpc = clicks > 0 ? spend / clicks : null;
    const cpm = impressions > 0 ? (spend / impressions) * 1000 : null;
    const cpa = conversions > 0 ? spend / conversions : null;
    const roas = spend > 0 && revenue > 0 ? revenue / spend : null;
    const frequency = Number(
      snapshot?.windows?.[fallbackWin]?.frequency || snapshot?.frequency || 0
    );
    return {
      spend,
      impressions,
      clicks,
      ctr,
      cpc,
      cpm,
      frequency,
      conversions,
      revenue,
      cpa,
      roas,
    };
  }
  return extractWindowMetrics(snapshot, fallbackWin);
}

export function deriveSetVerdictFromAds(params: {
  ads: Array<{ verdict: AdDecisionVerdict | null; cpa: number | null }>;
  setCpa: number | null;
  cpaMaximo: number;
  fallbackVerdict: AdDecisionVerdict | null;
}): { verdict: AdDecisionVerdict | null; reason: string | null } {
  const verdicts = params.ads
    .map((a) => a.verdict)
    .filter((v): v is AdDecisionVerdict => Boolean(v));
  if (verdicts.length === 0) {
    return { verdict: params.fallbackVerdict, reason: null };
  }
  const escalar = verdicts.filter((v) => v === "ESCALAR").length;
  const manter = verdicts.filter((v) => v === "MANTER").length;
  const pausar = verdicts.filter((v) => v === "PAUSAR").length;
  if (
    escalar > 0 &&
    (params.setCpa === null || params.setCpa <= params.cpaMaximo)
  ) {
    return {
      verdict: "ESCALAR",
      reason: `Conjunto com ${escalar} anúncio(s) em ESCALAR e CPA dentro da meta.`,
    };
  }
  if (pausar === verdicts.length) {
    return {
      verdict: "PAUSAR",
      reason: `Todos os ${pausar} anúncios do conjunto recomendados para PAUSAR.`,
    };
  }
  return {
    verdict: "MANTER",
    reason: `Resumo dos anúncios: ${escalar} Escalar • ${manter} Manter • ${pausar} Pausar.`,
  };
}

export function verdictBadgeClass(verdict: AdDecisionVerdict | null): string {
  if (verdict === "ESCALAR")
    return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (verdict === "PAUSAR")
    return "bg-rose-100 text-rose-800 border-rose-200";
  if (verdict === "MANTER")
    return "bg-slate-200 text-slate-800 border-slate-300";
  return "bg-slate-100 text-slate-500 border-slate-200";
}

export interface CampaignAdItemSummary {
  ad: AdCampaignAdRecord;
  metrics: ComputedWindowMetrics;
  verdict: AdDecisionVerdict | null;
  verdictReason: string | null;
}

export interface CampaignAdSetGroup {
  id: string;
  name: string;
  status: AdCampaignStatus;
  adCount: number;
  metrics: ComputedWindowMetrics;
  verdict: AdDecisionVerdict | null;
  verdictReason: string | null;
  ads: CampaignAdItemSummary[];
}

export function buildCampaignAdSetGroups(params: {
  campaign: AdCampaignRecord;
  campaignMetrics: ComputedWindowMetrics;
  startIso: string;
  endIso: string;
  matchedPreset: AdInsightsWindow | null;
  nearestWindow: AdInsightsWindow;
  cpaMaximo: number;
}): CampaignAdSetGroup[] {
  const {
    campaign: cmp,
    campaignMetrics: r,
    startIso,
    endIso,
    matchedPreset,
    nearestWindow,
    cpaMaximo,
  } = params;

  const activeAds: AdCampaignAdRecord[] = (cmp.ads || []).filter(
    (a) => a.status !== "ARCHIVED"
  );
  const savedAdsets: AdSetVerdictSummary[] =
    cmp.last_insights_json?.adsets || [];
  const fallbackSetName =
    typeof cmp.targeting_json?._adset_name === "string" &&
    (cmp.targeting_json._adset_name as string).trim()
      ? (cmp.targeting_json._adset_name as string).trim()
      : `${cmp.name} — Conjunto`;

  const groupsMap = new Map<
    string,
    {
      id: string;
      name: string;
      ads: AdCampaignAdRecord[];
      saved: AdSetVerdictSummary | undefined;
    }
  >();

  for (const ad of activeAds) {
    const setKey = ad.meta_adset_id || cmp.meta_adset_id || "__default__";
    const saved = savedAdsets.find((s) => s.meta_adset_id === setKey);
    const existing = groupsMap.get(setKey);
    if (existing) {
      existing.ads.push(ad);
      if (!existing.name && ad.adset_name?.trim()) {
        existing.name = ad.adset_name.trim();
      }
    } else {
      groupsMap.set(setKey, {
        id: setKey,
        name: saved?.name || ad.adset_name?.trim() || fallbackSetName,
        ads: [ad],
        saved,
      });
    }
  }

  for (const s of savedAdsets) {
    if (!groupsMap.has(s.meta_adset_id)) {
      groupsMap.set(s.meta_adset_id, {
        id: s.meta_adset_id,
        name: s.name || fallbackSetName,
        ads: [],
        saved: s,
      });
    }
  }

  if (groupsMap.size === 0 && cmp.meta_adset_id) {
    const setKey = cmp.meta_adset_id;
    groupsMap.set(setKey, {
      id: setKey,
      name: fallbackSetName,
      ads: [],
      saved: savedAdsets[0],
    });
  }

  const groups = Array.from(groupsMap.values());
  const singleGroupInCampaign = groups.length === 1;
  const totalAdsInCampaign = activeAds.length;

  return groups.map((grp) => {
    const adItems: CampaignAdItemSummary[] = grp.ads.map((ad) => {
      let m = extractRangeMetrics(
        ad.last_insights_json,
        startIso,
        endIso,
        matchedPreset,
        nearestWindow
      );
      const adHasZeroMetrics =
        m.spend === 0 && m.impressions === 0 && m.clicks === 0;
      if (
        adHasZeroMetrics &&
        totalAdsInCampaign === 1 &&
        (r.spend > 0 || r.impressions > 0 || r.clicks > 0)
      ) {
        m = { ...r };
      }
      const verdict =
        ad.last_verdict ||
        (totalAdsInCampaign === 1 ? cmp.last_verdict || null : null);
      const verdictReason =
        ad.last_verdict_reason ||
        (totalAdsInCampaign === 1 ? cmp.last_verdict_reason || null : null);
      return { ad, metrics: m, verdict, verdictReason };
    });

    let setMetrics: ComputedWindowMetrics;
    if (matchedPreset && grp.saved?.windows?.[matchedPreset]) {
      setMetrics = extractWindowMetrics(
        {
          windows: grp.saved.windows,
          spend: grp.saved.spend,
          impressions: grp.saved.impressions,
          clicks: grp.saved.clicks,
          conversions: grp.saved.conversions,
        },
        matchedPreset
      );
    } else if (adItems.length > 0) {
      const sumSpend = adItems.reduce((acc, x) => acc + x.metrics.spend, 0);
      const sumImpr = adItems.reduce(
        (acc, x) => acc + x.metrics.impressions,
        0
      );
      const sumClicks = adItems.reduce((acc, x) => acc + x.metrics.clicks, 0);
      const sumConv = adItems.reduce(
        (acc, x) => acc + x.metrics.conversions,
        0
      );
      const sumRev = adItems.reduce((acc, x) => acc + x.metrics.revenue, 0);
      const maxFreq = adItems.reduce(
        (acc, x) => Math.max(acc, x.metrics.frequency),
        0
      );
      if (
        sumSpend === 0 &&
        sumImpr === 0 &&
        sumClicks === 0 &&
        singleGroupInCampaign &&
        (r.spend > 0 || r.impressions > 0 || r.clicks > 0)
      ) {
        setMetrics = { ...r };
      } else {
        setMetrics = {
          spend: sumSpend,
          impressions: sumImpr,
          clicks: sumClicks,
          ctr: sumImpr > 0 ? (sumClicks / sumImpr) * 100 : 0,
          cpc: sumClicks > 0 ? sumSpend / sumClicks : null,
          cpm: sumImpr > 0 ? (sumSpend / sumImpr) * 1000 : null,
          frequency: maxFreq,
          conversions: sumConv,
          revenue: sumRev,
          cpa: sumConv > 0 ? sumSpend / sumConv : null,
          roas: sumSpend > 0 && sumRev > 0 ? sumRev / sumSpend : null,
        };
      }
    } else if (singleGroupInCampaign) {
      setMetrics = { ...r };
    } else if (grp.saved?.windows?.[nearestWindow]) {
      setMetrics = extractWindowMetrics(
        {
          windows: grp.saved.windows,
          spend: grp.saved.spend,
          impressions: grp.saved.impressions,
          clicks: grp.saved.clicks,
          conversions: grp.saved.conversions,
        },
        nearestWindow
      );
    } else {
      setMetrics = extractWindowMetrics(undefined, nearestWindow);
    }

    const derivedSet = deriveSetVerdictFromAds({
      ads: adItems.map((x) => ({
        verdict: x.verdict,
        cpa: x.metrics.cpa,
      })),
      setCpa: setMetrics.cpa,
      cpaMaximo,
      fallbackVerdict: singleGroupInCampaign ? cmp.last_verdict || null : null,
    });

    const setVerdict: AdDecisionVerdict | null =
      grp.saved?.last_verdict ||
      (singleGroupInCampaign && cmp.last_verdict
        ? cmp.last_verdict
        : derivedSet.verdict);
    const setVerdictReason: string | null =
      grp.saved?.last_verdict_reason ||
      (singleGroupInCampaign && cmp.last_verdict_reason
        ? cmp.last_verdict_reason
        : derivedSet.reason);
    const setStatus: AdCampaignStatus =
      grp.saved?.status ||
      (grp.ads.some((a) => a.status === "ACTIVE")
        ? "ACTIVE"
        : grp.ads[0]?.status || cmp.status);

    return {
      id: grp.id,
      name: grp.name,
      status: setStatus,
      adCount: grp.ads.length,
      metrics: setMetrics,
      verdict: setVerdict,
      verdictReason: setVerdictReason,
      ads: adItems,
    };
  });
}

export function isAdRejected(
  status?: string | null,
  metaEffectiveStatus?: string | null,
  errorMessage?: string | null
): boolean {
  const eff = String(metaEffectiveStatus || "").trim().toUpperCase();
  if (eff === "DISAPPROVED") return true;
  return (
    status === "ERROR" && /rejeitad|disapproved/i.test(errorMessage || "")
  );
}

export function formatAdStatusBadgeLabel(
  status?: string | null,
  metaEffectiveStatus?: string | null,
  errorMessage?: string | null
): string {
  if (isAdRejected(status, metaEffectiveStatus, errorMessage)) {
    return "REJEITADO";
  }
  const eff = String(metaEffectiveStatus || "").trim().toUpperCase();
  if (eff === "WITH_ISSUES") return "COM AVISO";
  if (eff === "PENDING_REVIEW") return "EM ANÁLISE";
  return status || "PAUSED";
}

const META_REJECTION_CATEGORY_MAP: Array<[RegExp, string]> = [
  [/\bCircumventing Systems\b/gi, "Evasão de sistemas"],
  [/\bUnacceptable Business Practices\b/gi, "Práticas comerciais inaceitáveis"],
  [/\bMisleading Claims\b/gi, "Alegações enganosas"],
  [/\bDeceptive Content\b/gi, "Conteúdo enganoso"],
  [/\bPersonal Attributes\b/gi, "Atributos pessoais"],
  [/\bAdult Content\b/gi, "Conteúdo adulto"],
  [/\bAdult Nudity\b/gi, "Nudez adulta"],
  [/\bLow Quality or Disruptive Content\b/gi, "Conteúdo de baixa qualidade ou disruptivo"],
  [/\bUnrealistic Outcomes\b/gi, "Resultados irreais"],
  [/\bThird-Party Infringement\b/gi, "Violação de direitos de terceiros"],
  [/\bHealth and Wellness\b/gi, "Saúde e bem-estar"],
  [/\bPersonal Health\b/gi, "Saúde pessoal"],
  [/\bProhibited Financial Products and Services\b/gi, "Produtos e serviços financeiros proibidos"],
  [/\bFinancial Products and Services\b/gi, "Produtos e serviços financeiros"],
  [/\bCryptocurrency\b/gi, "Criptomoedas"],
  [/\bGambling\b/gi, "Jogos de azar e apostas"],
  [/\bAlcohol\b/gi, "Álcool"],
  [/\bWeapons, Ammunition, or Explosives\b/gi, "Armas, munições ou explosivos"],
  [/\bTobacco and Related Products\b/gi, "Tabaco e produtos relacionados"],
  [/\bNon-Functional Landing Page\b/gi, "Página de destino não funcional"],
  [/\bGrammar and Profanity\b/gi, "Gramática e linguagem imprópria"],
  [/\bSensational Content\b/gi, "Conteúdo sensacionalista"],
  [/\bSocial Issues, Elections or Politics\b/gi, "Temas sociais, eleições ou política"],
  [/\bDiscriminatory Practices\b/gi, "Práticas discriminatórias"],
  [/\bMulti-Level Marketing\b/gi, "Marketing multinível"],
  [/\bSpyware or Malware\b/gi, "Spyware ou malware"],
];

const META_REJECTION_SENTENCE_MAP: Array<[RegExp, string]> = [
  [
    /It looks like your ad contains content that is not allowed on Meta(?:'|’)?s Advertising platforms\.?/gi,
    "Parece que seu anúncio contém conteúdo que não é permitido nas plataformas de anúncios da Meta.",
  ],
  [
    /This goes against our Advertising Standards,\s*Community Standards or Terms of Service\.?/gi,
    "Isso viola nossos Padrões de Publicidade, Padrões da Comunidade ou Termos de Serviço.",
  ],
  [
    /This goes against our Advertising Standards or Community Standards\.?/gi,
    "Isso viola nossos Padrões de Publicidade ou Padrões da Comunidade.",
  ],
  [
    /This goes against our Advertising Standards\.?/gi,
    "Isso viola nossos Padrões de Publicidade.",
  ],
  [
    /This doesn(?:'|’)t follow our Advertising Standards\.?/gi,
    "Isso não segue nossos Padrões de Publicidade.",
  ],
  [
    /Visit Business Support Home to understand why your ad was removed and how to fix it\.?/gi,
    "Acesse a Central de Suporte para Empresas (Business Support Home) para entender por que seu anúncio foi removido e como corrigi-lo.",
  ],
  [
    /Visit Account Quality to understand why your ad was removed and how to fix it\.?/gi,
    "Acesse Qualidade da Conta para entender por que seu anúncio foi removido e como corrigi-lo.",
  ],
  [
    /Your ad was rejected because it doesn(?:'|’)t follow our Advertising Policies\.?/gi,
    "Seu anúncio foi rejeitado porque não segue nossas Políticas de Publicidade.",
  ],
  [
    /Your ad wasn(?:'|’)t approved because it doesn(?:'|’)t follow our Advertising Standards\.?/gi,
    "Seu anúncio não foi aprovado porque não segue nossos Padrões de Publicidade.",
  ],
  [
    /Ads must not assert or imply personal attributes\.?/gi,
    "Os anúncios não devem afirmar nem insinuar atributos pessoais.",
  ],
  [
    /Ads must not contain misleading or deceptive claims\.?/gi,
    "Os anúncios não devem conter alegações enganosas ou falsas.",
  ],
  [
    /Ads cannot promote products or services using unrealistic outcomes\.?/gi,
    "Os anúncios não podem promover produtos ou serviços usando promessas de resultados irreais.",
  ],
  [
    /Your ad(?:'|’)s landing page isn(?:'|’)t working properly or doesn(?:'|’)t match the ad\.?/gi,
    "A página de destino do seu anúncio não está funcionando corretamente ou não corresponde ao anúncio.",
  ],
  [/Advertising Standards/gi, "Padrões de Publicidade"],
  [/Advertising Policies/gi, "Políticas de Publicidade"],
  [/Community Standards/gi, "Padrões da Comunidade"],
  [/Terms of Service/gi, "Termos de Serviço"],
  [/Business Support Home/gi, "Central de Suporte para Empresas"],
  [/Account Quality/gi, "Qualidade da Conta"],
];

export function formatMetaRejectionReasonPtBr(raw?: string | null): string {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  let translated = clean;
  for (const [pattern, replacement] of META_REJECTION_CATEGORY_MAP) {
    translated = translated.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of META_REJECTION_SENTENCE_MAP) {
    translated = translated.replace(pattern, replacement);
  }
  return translated.replace(/\s{2,}/g, " ").trim();
}

export function getEntityStatusBadgeClass(
  status?: string | null,
  metaEffectiveStatus?: string | null
): string {
  const eff = String(metaEffectiveStatus || "").trim().toUpperCase();
  if (eff === "DISAPPROVED" || status === "ERROR") {
    return "bg-rose-100 text-rose-800";
  }
  if (eff === "WITH_ISSUES") return "bg-amber-100 text-amber-800";
  if (status === "ACTIVE") return "bg-emerald-100 text-emerald-800";
  if (status === "ARCHIVED") return "bg-slate-200 text-slate-600";
  return "bg-amber-100 text-amber-800";
}

export function getEntityCardSurfaceClass(
  status?: string | null,
  defaultSurfaceClass = "bg-white"
): string {
  if (status === "ACTIVE") {
    return `${defaultSurfaceClass} border-l-4 border-l-emerald-500`;
  }
  if (status === "PAUSED") {
    return "bg-yellow-100/70 border-l-4 border-l-yellow-400";
  }
  if (status === "ERROR") {
    return "bg-rose-50/40 border-l-4 border-l-rose-500";
  }
  if (status === "ARCHIVED") {
    return "bg-slate-50 border-l-4 border-l-slate-300";
  }
  return defaultSurfaceClass;
}

export function buildPostFullPrimaryText(
  post?: PostHistoryItem | null
): string {
  const legenda = (post?.content_json?.legenda || "").trim();
  const hashtags = (post?.content_json?.hashtags || "").trim();
  if (legenda && hashtags) {
    if (legenda.includes(hashtags)) return legenda;
    return `${legenda}\n\n${hashtags}`;
  }
  return legenda || hashtags;
}
