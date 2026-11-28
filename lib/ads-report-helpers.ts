import {
  AdCampaignAdRecord,
  AdCampaignRecord,
  AdCampaignStatus,
  AdDecisionVerdict,
  AdInsightsSnapshot,
  AdInsightsWindow,
  AdInsightsWindowMetrics,
  AdSetVerdictSummary,
} from "./types";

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

  if (groupsMap.size === 0) {
    const setKey = cmp.meta_adset_id || "__default__";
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
