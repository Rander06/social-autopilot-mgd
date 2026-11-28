"use client";

import { useMemo, useState } from "react";
import {
  AdAccountConfig,
  AdCampaignRecord,
  AdCampaignStatus,
  AdDecisionVerdict,
  AdInsightsDailyPoint,
  AdInsightsWindow,
  AdsAdvisorReport,
  AdsMetricsAIDiagnosis,
} from "@/lib/types";
import {
  buildCampaignAdSetGroups,
  buildDateRangeList,
  extractRangeMetrics,
  getLocalIsoDate,
  resolveDateRangeMeta,
  verdictBadgeClass,
  WINDOW_LABELS,
} from "@/lib/ads-report-helpers";

type CompareMetricKey = "spend" | "clicks" | "conversions" | "cpa";
type SecondaryChartMetric = "clicks" | "conversions";

function formatMoney(value: number | null | undefined, currency = "BRL"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const prefix = currency.toUpperCase() === "USD" ? "US$" : "R$";
  return `${prefix} ${Number(value).toFixed(2).replace(".", ",")}`;
}

function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Math.round(Number(value)).toLocaleString("pt-BR");
}

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${Number(value).toFixed(2).replace(".", ",")}%`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const text = raw === null || raw === undefined ? "" : String(raw);
  if (/[;"\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

type HierarchyLevel = "CAMPAIGN" | "ADSET" | "AD";

interface HierarchyReportRow {
  key: string;
  level: HierarchyLevel;
  campaignId: string;
  campaignName: string;
  adsetName: string | null;
  name: string;
  channel: string;
  status: AdCampaignStatus;
  currency: string;
  objective: string;
  dailyBudgetCents: number;
  imageUrl?: string | null;
  adCount?: number;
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
  verdict: AdDecisionVerdict | null;
  verdictReason: string | null;
}

interface CampaignRowSummary {
  campaign: AdCampaignRecord;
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

export function CampaignsReportCharts({
  companyName,
  accountName,
  currency,
  adAccounts = [],
  campaigns,
  selectedWindow: _selectedWindow,
  onSelectWindow,
  cpaMaximo = 35,
  roasMinimo = 2,
  metricsDiagnosis = null,
  advisor = null,
}: {
  companyName: string;
  accountName?: string | null;
  currency: string;
  adAccounts?: AdAccountConfig[];
  campaigns: AdCampaignRecord[];
  selectedWindow: AdInsightsWindow;
  onSelectWindow: (win: AdInsightsWindow) => void;
  cpaMaximo?: number;
  roasMinimo?: number;
  metricsDiagnosis?: AdsMetricsAIDiagnosis | null;
  advisor?: AdsAdvisorReport | null;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("ALL");
  const defaultEndDate = useMemo(() => getLocalIsoDate(0), []);
  const defaultStartDate = useMemo(() => getLocalIsoDate(-6), []);
  const [startDate, setStartDate] = useState<string>(() => getLocalIsoDate(-6));
  const [endDate, setEndDate] = useState<string>(() => getLocalIsoDate(0));
  const [secondarySeries, setSecondarySeries] =
    useState<SecondaryChartMetric>("clicks");
  const [compareMetric, setCompareMetric] =
    useState<CompareMetricKey>("spend");
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const {
    effectiveStartDate,
    effectiveEndDate,
    orderedDates,
    isDefault7Days,
    matchedPresetWindow,
    nearestWindow,
    periodLabel,
    periodSlug,
  } = useMemo(
    () =>
      resolveDateRangeMeta(
        startDate,
        endDate,
        defaultStartDate,
        defaultEndDate
      ),
    [startDate, endDate, defaultStartDate, defaultEndDate]
  );

  const accountOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const acc of adAccounts) {
      const base = acc.account_name?.trim() || acc.ad_account_id;
      const bm = acc.business_name?.trim();
      map.set(acc.ad_account_id, {
        id: acc.ad_account_id,
        label: bm ? `${bm} › ${base} (${acc.ad_account_id})` : `${base} (${acc.ad_account_id})`,
      });
    }
    for (const cmp of campaigns) {
      if (cmp.ad_account_id && !map.has(cmp.ad_account_id)) {
        map.set(cmp.ad_account_id, {
          id: cmp.ad_account_id,
          label: cmp.ad_account_id,
        });
      }
    }
    return Array.from(map.values());
  }, [adAccounts, campaigns]);

  const effectiveAccountId =
    selectedAccountId === "ALL" ||
    accountOptions.some((opt) => opt.id === selectedAccountId)
      ? selectedAccountId
      : "ALL";

  const validCampaignsInAccount = useMemo(
    () =>
      campaigns.filter(
        (c) =>
          c.status !== "ERROR" &&
          (effectiveAccountId === "ALL" || c.ad_account_id === effectiveAccountId)
      ),
    [campaigns, effectiveAccountId]
  );

  const effectiveCampaignId =
    selectedCampaignId === "ALL" ||
    validCampaignsInAccount.some((c) => c.id === selectedCampaignId)
      ? selectedCampaignId
      : "ALL";

  const scopedCampaigns = useMemo(
    () =>
      effectiveCampaignId === "ALL"
        ? validCampaignsInAccount
        : validCampaignsInAccount.filter((c) => c.id === effectiveCampaignId),
    [validCampaignsInAccount, effectiveCampaignId]
  );

  const selectedCampaignObj = useMemo(
    () =>
      effectiveCampaignId === "ALL"
        ? null
        : validCampaignsInAccount.find((c) => c.id === effectiveCampaignId) || null,
    [validCampaignsInAccount, effectiveCampaignId]
  );

  const activeAccount = useMemo(() => {
    const targetAccId =
      effectiveAccountId !== "ALL"
        ? effectiveAccountId
        : selectedCampaignObj?.ad_account_id || null;
    if (!targetAccId) return null;
    return adAccounts.find((a) => a.ad_account_id === targetAccId) || null;
  }, [adAccounts, effectiveAccountId, selectedCampaignObj]);

  const effectiveCurrency =
    activeAccount?.currency || selectedCampaignObj?.currency || currency;
  const effectiveCpaMaximo = activeAccount?.cpa_maximo ?? cpaMaximo;
  const effectiveRoasMinimo = activeAccount?.roas_minimo ?? roasMinimo;
  const effectiveAccountLabel =
    effectiveAccountId !== "ALL"
      ? activeAccount?.business_name?.trim()
        ? `${activeAccount.business_name.trim()} › ${activeAccount.account_name}`
        : activeAccount?.account_name || effectiveAccountId
      : selectedCampaignObj && activeAccount
        ? activeAccount.business_name?.trim()
          ? `${activeAccount.business_name.trim()} › ${activeAccount.account_name}`
          : activeAccount.account_name
        : accountOptions.length > 1
          ? `Todas as Contas (${accountOptions.length})`
          : accountName || null;

  const report = useMemo(() => {
    const validCampaigns = scopedCampaigns;

    const rows: CampaignRowSummary[] = validCampaigns.map((cmp) => {
      const m = extractRangeMetrics(
        cmp.last_insights_json,
        effectiveStartDate,
        effectiveEndDate,
        matchedPresetWindow,
        nearestWindow
      );
      return {
        campaign: cmp,
        ...m,
      };
    });

    let totalSpend = 0;
    let totalImpressions = 0;
    let totalClicks = 0;
    let totalConversions = 0;
    let totalRevenue = 0;
    let weightedRoasNumerator = 0;
    let weightedRoasDenominator = 0;

    for (const r of rows) {
      totalSpend += r.spend;
      totalImpressions += r.impressions;
      totalClicks += r.clicks;
      totalConversions += r.conversions;
      totalRevenue += r.revenue;
      if (r.roas !== null && r.spend > 0) {
        weightedRoasNumerator += r.roas * r.spend;
        weightedRoasDenominator += r.spend;
      }
    }

    const avgCtr =
      totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const avgCpc = totalClicks > 0 ? totalSpend / totalClicks : null;
    const avgCpm =
      totalImpressions > 0 ? (totalSpend / totalImpressions) * 1000 : null;
    const avgCpa =
      totalConversions > 0 ? totalSpend / totalConversions : null;
    const convRate =
      totalClicks > 0 ? (totalConversions / totalClicks) * 100 : 0;
    const consolidatedRoas =
      totalRevenue > 0 && totalSpend > 0
        ? totalRevenue / totalSpend
        : weightedRoasDenominator > 0
          ? weightedRoasNumerator / weightedRoasDenominator
          : null;

    const activeCount = validCampaigns.filter(
      (c) => c.status === "ACTIVE"
    ).length;
    const pausedCount = validCampaigns.filter(
      (c) => c.status === "PAUSED"
    ).length;
    const escalarCount = validCampaigns.filter(
      (c) => c.last_verdict === "ESCALAR"
    ).length;
    const manterCount = validCampaigns.filter(
      (c) => c.last_verdict === "MANTER"
    ).length;
    const pausarCount = validCampaigns.filter(
      (c) => c.last_verdict === "PAUSAR"
    ).length;

    let lastUpdatedAt: string | null = null;
    for (const c of scopedCampaigns.length > 0 ? scopedCampaigns : campaigns) {
      if (
        c.last_insights_at &&
        (!lastUpdatedAt || c.last_insights_at > lastUpdatedAt)
      ) {
        lastUpdatedAt = c.last_insights_at;
      }
    }

    // Série diária consolidada para o período selecionado (Início -> Fim)
    const dailyMap = new Map<string, AdInsightsDailyPoint>();
    for (const iso of orderedDates) {
      dailyMap.set(iso, {
        date: iso,
        spend: 0,
        impressions: 0,
        clicks: 0,
        conversions: 0,
        revenue: 0,
        ctr: 0,
        cpc: 0,
      });
    }

    let hasDailyData = false;
    for (const cmp of validCampaigns) {
      const points = cmp.last_insights_json?.daily || [];
      for (const pt of points) {
        const key = String(pt.date || "").slice(0, 10);
        const target = dailyMap.get(key);
        if (!target) continue;
        target.spend += Number(pt.spend || 0);
        target.impressions += Number(pt.impressions || 0);
        target.clicks += Number(pt.clicks || 0);
        target.conversions += Number(pt.conversions || 0);
        target.revenue += Number(pt.revenue || 0);
        if (
          Number(pt.spend || 0) > 0 ||
          Number(pt.impressions || 0) > 0 ||
          Number(pt.clicks || 0) > 0 ||
          Number(pt.conversions || 0) > 0
        ) {
          hasDailyData = true;
        }
      }
    }

    const dailySeries: AdInsightsDailyPoint[] = orderedDates.map((iso) => {
      const item = dailyMap.get(iso)!;
      return {
        ...item,
        spend: Number(item.spend.toFixed(2)),
        revenue: Number(item.revenue.toFixed(2)),
        ctr:
          item.impressions > 0 ? (item.clicks / item.impressions) * 100 : 0,
        cpc: item.clicks > 0 ? item.spend / item.clicks : 0,
      };
    });

    // Totais por janela (4d, 7d, 14d, 30d) para fallback visual antes de haver série diária
    const windowTotals = (["4d", "7d", "14d", "30d"] as AdInsightsWindow[]).map(
      (winKey) => {
        let spend = 0;
        let clicks = 0;
        let conversions = 0;
        for (const cmp of validCampaigns) {
          const w =
            cmp.last_insights_json?.windows?.[winKey] ||
            cmp.last_insights_json ||
            {};
          spend += Number(w.spend || 0);
          clicks += Number(w.clicks || 0);
          conversions += Number(w.conversions || 0);
        }
        return {
          key: winKey,
          label: WINDOW_LABELS[winKey],
          spend,
          clicks,
          conversions,
        };
      }
    );

    const hasAnyWindowData = windowTotals.some(
      (w) => w.spend > 0 || w.clicks > 0 || w.conversions > 0
    );

    // Hierarquia completa na sequência: Campanha -> Conjunto -> Anúncios do Conjunto -> Próximo Conjunto...
    const hierarchyRows: HierarchyReportRow[] = [];
    const adsetVerdictCounts = { escalar: 0, manter: 0, pausar: 0, total: 0 };
    const adVerdictCounts = { escalar: 0, manter: 0, pausar: 0, total: 0 };

    for (const r of rows) {
      const cmp = r.campaign;
      const cmpCurrency = cmp.currency || effectiveCurrency;
      hierarchyRows.push({
        key: `cmp-${cmp.id}`,
        level: "CAMPAIGN",
        campaignId: cmp.id,
        campaignName: cmp.name,
        adsetName: null,
        name: cmp.name,
        channel: cmp.channel,
        status: cmp.status,
        currency: cmpCurrency,
        objective: cmp.objective,
        dailyBudgetCents: cmp.daily_budget_cents,
        spend: r.spend,
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: r.ctr,
        cpc: r.cpc,
        cpm: r.cpm,
        frequency: r.frequency,
        conversions: r.conversions,
        revenue: r.revenue,
        cpa: r.cpa,
        roas: r.roas,
        verdict: cmp.last_verdict || null,
        verdictReason: cmp.last_verdict_reason || null,
      });

      const groups = buildCampaignAdSetGroups({
        campaign: cmp,
        campaignMetrics: r,
        startIso: effectiveStartDate,
        endIso: effectiveEndDate,
        matchedPreset: matchedPresetWindow,
        nearestWindow,
        cpaMaximo: effectiveCpaMaximo,
      });

      for (const grp of groups) {
        adsetVerdictCounts.total += 1;
        if (grp.verdict === "ESCALAR") adsetVerdictCounts.escalar += 1;
        else if (grp.verdict === "MANTER") adsetVerdictCounts.manter += 1;
        else if (grp.verdict === "PAUSAR") adsetVerdictCounts.pausar += 1;

        hierarchyRows.push({
          key: `adset-${cmp.id}-${grp.id}`,
          level: "ADSET",
          campaignId: cmp.id,
          campaignName: cmp.name,
          adsetName: grp.name,
          name: grp.name,
          channel: cmp.channel,
          status: grp.status,
          currency: cmpCurrency,
          objective: cmp.objective,
          dailyBudgetCents: cmp.daily_budget_cents,
          adCount: grp.adCount,
          ...grp.metrics,
          verdict: grp.verdict,
          verdictReason: grp.verdictReason,
        });

        for (const item of grp.ads) {
          adVerdictCounts.total += 1;
          if (item.verdict === "ESCALAR") adVerdictCounts.escalar += 1;
          else if (item.verdict === "MANTER") adVerdictCounts.manter += 1;
          else if (item.verdict === "PAUSAR") adVerdictCounts.pausar += 1;

          const adDisplayName =
            item.ad.headline?.trim() &&
            item.ad.headline.trim() !== item.ad.ad_name?.trim()
              ? `${item.ad.ad_name} (${item.ad.headline.trim()})`
              : item.ad.ad_name || item.ad.headline || "Anúncio";

          hierarchyRows.push({
            key: `ad-${cmp.id}-${grp.id}-${item.ad.id}`,
            level: "AD",
            campaignId: cmp.id,
            campaignName: cmp.name,
            adsetName: grp.name,
            name: adDisplayName,
            channel: cmp.channel,
            status: item.ad.status,
            currency: cmpCurrency,
            objective: cmp.objective,
            dailyBudgetCents: cmp.daily_budget_cents,
            imageUrl: item.ad.image_url || null,
            ...item.metrics,
            verdict: item.verdict,
            verdictReason: item.verdictReason,
          });
        }
      }
    }

    return {
      rows,
      hierarchyRows,
      totalSpend,
      totalImpressions,
      totalClicks,
      totalConversions,
      totalRevenue,
      avgCtr,
      avgCpc,
      avgCpm,
      avgCpa,
      convRate,
      consolidatedRoas,
      activeCount,
      pausedCount,
      escalarCount,
      manterCount,
      pausarCount,
      adsetVerdictCounts,
      adVerdictCounts,
      lastUpdatedAt,
      dailySeries,
      hasDailyData,
      windowTotals,
      hasAnyWindowData,
    };
  }, [
    scopedCampaigns,
    campaigns,
    orderedDates,
    effectiveStartDate,
    effectiveEndDate,
    matchedPresetWindow,
    nearestWindow,
    effectiveCurrency,
    effectiveCpaMaximo,
  ]);

  function handleExportCsv() {
    setExportNotice(null);
    const header = [
      "Nivel",
      "Campanha",
      "Conjunto",
      "Estrutura",
      "Canal",
      "Status",
      "Objetivo",
      "Orcamento_Diario",
      "Moeda",
      "Janela",
      "Gasto",
      "Impressoes",
      "Cliques",
      "CTR_Percent",
      "CPC",
      "CPM",
      "Frequencia",
      "Conversoes",
      "CPA_CPL",
      "ROAS",
      "Veredito",
      "Motivo_Veredito",
    ];

    const summaryRow = [
      "RESUMO",
      selectedCampaignObj
        ? `RESUMO (${companyName} — ${selectedCampaignObj.name})`
        : `RESUMO CONSOLIDADO (${companyName})`,
      "—",
      `${report.rows.length} campanha(s) • ${report.adsetVerdictCounts.total} conjunto(s) • ${report.adVerdictCounts.total} anúncio(s)`,
      selectedCampaignObj ? selectedCampaignObj.channel : "TODAS",
      `${report.activeCount} ativa(s) / ${scopedCampaigns.length} exibida(s)`,
      "—",
      "—",
      effectiveCurrency,
      periodLabel,
      report.totalSpend.toFixed(2).replace(".", ","),
      Math.round(report.totalImpressions),
      Math.round(report.totalClicks),
      report.avgCtr.toFixed(2).replace(".", ","),
      report.avgCpc !== null ? report.avgCpc.toFixed(2).replace(".", ",") : "—",
      report.avgCpm !== null ? report.avgCpm.toFixed(2).replace(".", ",") : "—",
      "—",
      Math.round(report.totalConversions),
      report.avgCpa !== null ? report.avgCpa.toFixed(2).replace(".", ",") : "—",
      report.consolidatedRoas !== null
        ? report.consolidatedRoas.toFixed(2).replace(".", ",")
        : "—",
      `Camp: ${report.escalarCount}E/${report.manterCount}M/${report.pausarCount}P | Conj: ${report.adsetVerdictCounts.escalar}E/${report.adsetVerdictCounts.manter}M/${report.adsetVerdictCounts.pausar}P | Anun: ${report.adVerdictCounts.escalar}E/${report.adVerdictCounts.manter}M/${report.adVerdictCounts.pausar}P`,
      "—",
    ];

    const hierarchyCsvRows = report.hierarchyRows.map((h) => [
      h.level === "CAMPAIGN"
        ? "CAMPANHA"
        : h.level === "ADSET"
          ? "CONJUNTO"
          : "ANUNCIO",
      h.campaignName,
      h.adsetName || "—",
      h.name,
      h.channel,
      h.status,
      h.objective,
      h.level === "AD" ? "—" : (h.dailyBudgetCents / 100).toFixed(2).replace(".", ","),
      h.currency || effectiveCurrency,
      periodLabel,
      h.spend.toFixed(2).replace(".", ","),
      Math.round(h.impressions),
      Math.round(h.clicks),
      h.ctr.toFixed(2).replace(".", ","),
      h.cpc !== null ? h.cpc.toFixed(2).replace(".", ",") : "—",
      h.cpm !== null ? h.cpm.toFixed(2).replace(".", ",") : "—",
      h.frequency.toFixed(2).replace(".", ","),
      Math.round(h.conversions),
      h.cpa !== null ? h.cpa.toFixed(2).replace(".", ",") : "—",
      h.roas !== null ? h.roas.toFixed(2).replace(".", ",") : "—",
      h.verdict || "—",
      h.verdictReason || "—",
    ]);

    const csvLines = [header, summaryRow, ...hierarchyCsvRows]
      .map((line) => line.map(escapeCsvCell).join(";"))
      .join("\r\n");

    const blob = new Blob([`\uFEFF${csvLines}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const slug = companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/(^-|-$)/g, "");
    const cmpSlug = selectedCampaignObj
      ? `-${selectedCampaignObj.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/gi, "-")
          .replace(/(^-|-$)/g, "")
          .slice(0, 32)}`
      : "";
    const todayIso = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `relatorio-campanhas-${slug || "empresa"}${cmpSlug}-${periodSlug}-${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportNotice("Arquivo CSV baixado com sucesso.");
  }

  function handlePrintReport() {
    setExportNotice(null);
    const win = window.open("", "_blank", "width=1120,height=820");
    if (!win) {
      setExportNotice(
        "Seu navegador bloqueou a janela de impressão. Libere pop-ups para este site ou use Exportar CSV."
      );
      return;
    }

    const nowFormatted = new Date().toLocaleString("pt-BR");
    const safeCompany = escapeHtml(companyName);
    const safeAccount = escapeHtml(effectiveAccountLabel || "Todas as Contas");
    const safeCampaignScope = selectedCampaignObj
      ? ` • Campanha: <strong>${escapeHtml(selectedCampaignObj.name)}</strong>`
      : "";
    const safeWindow = escapeHtml(periodLabel);

    const verdictPillStyle = (v: AdDecisionVerdict | null) => {
      if (v === "ESCALAR") return "background:#d1fae5;color:#065f46;border:1px solid #a7f3d0;";
      if (v === "PAUSAR") return "background:#ffe4e6;color:#9f1239;border:1px solid #fecdd3;";
      if (v === "MANTER") return "background:#e2e8f0;color:#1e293b;border:1px solid #cbd5e1;";
      return "background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0;";
    };

    const rowsHtml =
      report.hierarchyRows.length === 0
        ? `<tr><td colspan="10" style="text-align:center;color:#64748b;padding:18px;">Nenhuma campanha encontrada para este filtro.</td></tr>`
        : report.hierarchyRows
            .map((h) => {
              const rowBg =
                h.level === "CAMPAIGN"
                  ? "background:#f1f5f9;"
                  : h.level === "ADSET"
                    ? "background:#eef2ff;"
                    : "background:#ffffff;";
              const indentPx =
                h.level === "CAMPAIGN" ? 6 : h.level === "ADSET" ? 22 : 40;
              const levelBadge =
                h.level === "CAMPAIGN"
                  ? `<span style="display:inline-block;background:#4f46e5;color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;margin-right:6px;">CAMPANHA</span>`
                  : h.level === "ADSET"
                    ? `<span style="display:inline-block;background:#7c3aed;color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;margin-right:6px;">↳ CONJUNTO</span>`
                    : `<span style="display:inline-block;background:#e2e8f0;color:#334155;font-size:9px;font-weight:800;padding:2px 6px;border-radius:4px;margin-right:6px;">• ANÚNCIO</span>`;
              const subMeta =
                h.level === "ADSET"
                  ? `${escapeHtml(h.status)} • ${h.adCount ?? 0} anúncio(s)`
                  : `${escapeHtml(h.channel)} • ${escapeHtml(h.status)}`;
              const reasonLine = h.verdictReason
                ? `<div style="font-size:10px;color:#475569;margin-top:2px;">${escapeHtml(h.verdictReason)}</div>`
                : "";
              return `
          <tr style="${rowBg}">
            <td style="padding-left:${indentPx}px;">
              <div>${levelBadge}<strong>${escapeHtml(h.name)}</strong></div>
              <div style="color:#64748b;font-size:10px;margin-top:2px;">${subMeta}</div>
            </td>
            <td>${escapeHtml(formatMoney(h.spend, h.currency || effectiveCurrency))}</td>
            <td>${escapeHtml(formatInt(h.impressions))}</td>
            <td>${escapeHtml(formatInt(h.clicks))}</td>
            <td>${escapeHtml(formatPct(h.ctr))}</td>
            <td>${escapeHtml(formatMoney(h.cpc, h.currency || effectiveCurrency))}</td>
            <td>${escapeHtml(formatMoney(h.cpm, h.currency || effectiveCurrency))}</td>
            <td>${escapeHtml(formatInt(h.conversions))}</td>
            <td>${escapeHtml(formatMoney(h.cpa, h.currency || effectiveCurrency))}</td>
            <td>
              <span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;${verdictPillStyle(h.verdict)}">${escapeHtml(h.verdict || "—")}</span>
              ${reasonLine}
            </td>
          </tr>`;
            })
            .join("");

    // Seção de Evolução Diária / Janelas (mesmo dado do bloco da tela)
    const activeDaily = report.dailySeries.filter(
      (d) => d.spend > 0 || d.impressions > 0 || d.clicks > 0 || d.conversions > 0
    );
    const dailySectionHtml = report.hasDailyData
      ? `<div class="section-box">
          <h2>Evolução Diária (${safeWindow})</h2>
          <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Gasto</th>
                <th>Impr.</th>
                <th>Cliques</th>
                <th>CTR</th>
                <th>CPC</th>
                <th>Conv.</th>
              </tr>
            </thead>
            <tbody>
              ${(activeDaily.length > 0 ? activeDaily : report.dailySeries)
                .map(
                  (d) => `<tr>
                    <td><strong>${escapeHtml(formatShortDate(d.date))}</strong></td>
                    <td>${escapeHtml(formatMoney(d.spend, effectiveCurrency))}</td>
                    <td>${escapeHtml(formatInt(d.impressions))}</td>
                    <td>${escapeHtml(formatInt(d.clicks))}</td>
                    <td>${escapeHtml(formatPct(d.ctr))}</td>
                    <td>${escapeHtml(formatMoney(d.cpc, effectiveCurrency))}</td>
                    <td>${escapeHtml(formatInt(d.conversions))}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
          </div>
        </div>`
      : report.hasAnyWindowData
        ? `<div class="section-box">
            <h2>Comparativo Acumulado por Janela</h2>
            <div class="win-grid">
              ${report.windowTotals
                .map(
                  (wt) => `<div class="kpi">
                    <div class="kpi-label">${escapeHtml(wt.label)}</div>
                    <div class="kpi-val">${escapeHtml(formatMoney(wt.spend, effectiveCurrency))}</div>
                    <div class="kpi-sub">${escapeHtml(formatInt(wt.clicks))} cliques • ${escapeHtml(formatInt(wt.conversions))} conv.</div>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : "";

    // Comparativo entre Campanhas (ordenado pela métrica ativa)
    const printSortedCampaigns = [...report.rows]
      .sort((a, b) => {
        if (compareMetric === "cpa") {
          return (a.cpa ?? Number.POSITIVE_INFINITY) - (b.cpa ?? Number.POSITIVE_INFINITY);
        }
        return b[compareMetric] - a[compareMetric];
      })
      .slice(0, 8);
    const printMaxComp = Math.max(
      1,
      compareMetric === "cpa" ? effectiveCpaMaximo : 0,
      ...printSortedCampaigns.map((r) => (compareMetric === "cpa" ? r.cpa || 0 : r[compareMetric]))
    );
    const compareMetricTitle =
      compareMetric === "spend"
        ? "Gasto"
        : compareMetric === "clicks"
          ? "Cliques"
          : compareMetric === "conversions"
            ? "Conversões"
            : "CPA";
    const compareHtml =
      printSortedCampaigns.length === 0
        ? ""
        : `<div class="section-box">
            <h2>Comparativo entre Campanhas (${compareMetricTitle})</h2>
            ${printSortedCampaigns
              .map((row) => {
                const val = compareMetric === "cpa" ? row.cpa ?? 0 : row[compareMetric];
                const pct =
                  compareMetric === "cpa" && row.cpa === null
                    ? 0
                    : Math.max(4, Math.min(100, (val / printMaxComp) * 100));
                const formatted =
                  compareMetric === "spend"
                    ? formatMoney(row.spend, row.campaign.currency || effectiveCurrency)
                    : compareMetric === "cpa"
                      ? formatMoney(row.cpa, row.campaign.currency || effectiveCurrency)
                      : formatInt(row[compareMetric]);
                return `<div style="margin-bottom:8px;">
                  <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;">
                    <span>[${escapeHtml(row.campaign.channel)}] ${escapeHtml(row.campaign.name)} (${escapeHtml(row.campaign.last_verdict || "—")})</span>
                    <span>${escapeHtml(formatted)}</span>
                  </div>
                  <div style="height:7px;background:#e2e8f0;border-radius:999px;overflow:hidden;margin-top:3px;">
                    <div style="height:100%;width:${pct.toFixed(1)}%;background:#4f46e5;"></div>
                  </div>
                </div>`;
              })
              .join("")}
          </div>`;

    const renderDiagList = (items: string[], fallback: string) =>
      (items.length > 0 ? items : [fallback])
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join("");

    const diagnosisHtml = metricsDiagnosis
      ? `<div class="section-box" style="border-color:#a5f3fc;background:#ecfeff;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
            <div>
              <h2 style="margin:0;color:#164e63;">Diagnóstico IA de Métricas — ${escapeHtml(metricsDiagnosis.scope_label)}</h2>
              <div style="font-size:10px;color:#0e7490;margin-top:2px;">Gerado em ${escapeHtml(
                new Date(metricsDiagnosis.generated_at).toLocaleString("pt-BR")
              )}</div>
            </div>
            <span style="display:inline-block;background:#ffffff;border:1px solid #a5f3fc;color:#155e75;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;">Motor: ${escapeHtml(
              metricsDiagnosis.provider_used
            )}</span>
          </div>
          <div style="background:#ffffff;border:1px solid #cffafe;border-radius:8px;padding:10px;font-size:11px;line-height:1.5;color:#1e293b;margin-bottom:10px;">
            ${escapeHtml(metricsDiagnosis.summary)}
          </div>
          <div class="funnel" style="margin:0;">
            <div class="funnel-step" style="background:#ffffff;border-color:#a7f3d0;">
              <strong style="color:#065f46;">Pontos Fortes</strong>
              <ul style="margin:6px 0 0;padding-left:16px;font-size:10px;line-height:1.45;color:#334155;">
                ${renderDiagList(
                  metricsDiagnosis.highlights,
                  "Sem destaques positivos relevantes ainda."
                )}
              </ul>
            </div>
            <div class="funnel-step" style="background:#ffffff;border-color:#fde68a;">
              <strong style="color:#92400e;">Alertas</strong>
              <ul style="margin:6px 0 0;padding-left:16px;font-size:10px;line-height:1.45;color:#334155;">
                ${renderDiagList(
                  metricsDiagnosis.alerts,
                  "Nenhum alerta crítico neste período."
                )}
              </ul>
            </div>
            <div class="funnel-step" style="background:#ffffff;border-color:#c7d2fe;">
              <strong style="color:#3730a3;">Próximas Ações</strong>
              <ul style="margin:6px 0 0;padding-left:16px;font-size:10px;line-height:1.45;color:#334155;">
                ${renderDiagList(
                  metricsDiagnosis.next_actions,
                  "Continue monitorando após atingir a amostra mínima."
                )}
              </ul>
            </div>
          </div>
        </div>`
      : "";

    const advisorBudgetHtml =
      advisor && advisor.budget_recommendations.length > 0
        ? `<div style="margin-bottom:10px;">
            <div style="font-size:11px;font-weight:700;color:#334155;margin-bottom:6px;">Realocação de Orçamento:</div>
            <div class="budget-grid">
              ${advisor.budget_recommendations
                .map((rec) => {
                  const pill =
                    rec.action === "ESCALAR"
                      ? "background:#d1fae5;color:#065f46;"
                      : rec.action === "PAUSAR"
                        ? "background:#ffe4e6;color:#9f1239;"
                        : "background:#e0e7ff;color:#3730a3;";
                  return `<div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;">
                    <span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:800;${pill}">${escapeHtml(
                      rec.action
                    )}</span>
                    <div style="font-size:11px;font-weight:800;color:#0f172a;margin-top:4px;">${escapeHtml(
                      rec.title
                    )}</div>
                    <div style="font-size:10px;color:#475569;margin-top:2px;line-height:1.4;">${escapeHtml(
                      rec.reason
                    )}</div>
                  </div>`;
                })
                .join("")}
            </div>
          </div>`
        : "";

    const advisorHooksHtml =
      advisor && advisor.creative_hooks.length > 0
        ? `<div>
            <div style="font-size:11px;font-weight:700;color:#334155;margin-bottom:6px;">Novos Ganchos de Copy para Testar no Estúdio Manual:</div>
            <div class="funnel" style="margin:0;">
              ${advisor.creative_hooks
                .map(
                  (hook) => `<div class="funnel-step" style="background:#ffffff;border-color:#cbd5e1;">
                    <span style="display:inline-block;background:#ede9fe;color:#5b21b6;border-radius:999px;padding:2px 7px;font-size:9px;font-weight:700;">${escapeHtml(
                      hook.angle
                    )}</span>
                    <div style="font-size:11px;font-weight:800;color:#0f172a;margin-top:5px;">${escapeHtml(
                      hook.headline_suggestion
                    )}</div>
                    <div style="font-size:10px;color:#475569;margin-top:3px;line-height:1.4;">${escapeHtml(
                      hook.hook_text
                    )}</div>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : "";

    const advisorHtml = advisor
      ? `<div class="section-box" style="border-color:#c7d2fe;background:#eef2ff;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
            <div>
              <h2 style="margin:0;color:#1e1b4b;">Consultor IA de Verba &amp; Novos Ganchos Orgânicos</h2>
              <div style="font-size:10px;color:#4338ca;margin-top:2px;">Gerado em ${escapeHtml(
                new Date(advisor.generated_at).toLocaleString("pt-BR")
              )}</div>
            </div>
            <span style="display:inline-block;background:#ffffff;border:1px solid #c7d2fe;color:#3730a3;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;">Motor: ${escapeHtml(
              advisor.provider_used
            )}</span>
          </div>
          ${advisorBudgetHtml}
          ${advisorHooksHtml}
        </div>`
      : "";

    const printToolbarHtml = `
  <div class="no-print print-toolbar">
    <span class="toolbar-title">Prévia de Impressão / PDF</span>
    <div class="toolbar-actions">
      <button type="button" class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
      <button type="button" class="btn-exit" onclick="exitPrintView()">← Sair da Impressão</button>
    </div>
    <div id="exit-fallback-msg" class="exit-hint"></div>
  </div>`;

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Relatório de Tráfego Pago — ${safeCompany}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 24px; }
    h1 { margin: 0; font-size: 21px; }
    h2 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: #334155; }
    .meta { color: #475569; font-size: 12px; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 18px 0; }
    .win-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .budget-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
    .kpi-label { font-size: 10px; color: #64748b; font-weight: 700; text-transform: uppercase; }
    .kpi-val { font-size: 16px; font-weight: 800; margin-top: 4px; }
    .kpi-sub { font-size: 10px; color: #475569; margin-top: 4px; line-height: 1.35; }
    .funnel { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 14px 0 18px; }
    .funnel-step { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; font-size: 12px; }
    .section-box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; margin-bottom: 16px; background: #fff; break-inside: avoid; }
    .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 6px; text-align: left; vertical-align: top; }
    th { background: #e2e8f0; font-size: 10px; text-transform: uppercase; color: #334155; }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 50;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 14px;
      border-radius: 12px;
      margin-bottom: 16px;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.18);
    }
    .toolbar-title { font-size: 12px; font-weight: 700; color: #e2e8f0; }
    .toolbar-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn-print, .btn-exit {
      appearance: none;
      border: 0;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      min-height: 38px;
    }
    .btn-print { background: #4f46e5; color: #ffffff; }
    .btn-exit { background: #e11d48; color: #ffffff; }
    .exit-hint { display: none; width: 100%; font-size: 11px; color: #fde68a; font-weight: 600; }
    @media screen and (max-width: 640px) {
      body { margin: 10px; }
      h1 { font-size: 17px; }
      .kpis, .win-grid { grid-template-columns: repeat(2, 1fr); }
      .funnel, .budget-grid { grid-template-columns: 1fr; }
      .print-toolbar { padding: 10px; }
      .toolbar-actions { width: 100%; }
      .btn-print, .btn-exit { flex: 1; text-align: center; }
    }
    @media print {
      body { margin: 10px; }
      .no-print { display: none !important; }
      .table-wrap { overflow: visible; }
    }
  </style>
  <script>
    function exitPrintView() {
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.focus();
        }
      } catch (e) {}
      try {
        window.close();
      } catch (e) {}
      setTimeout(function () {
        if (!window.closed) {
          if (window.history.length > 1) {
            window.history.back();
          }
          var el = document.getElementById("exit-fallback-msg");
          if (el) {
            el.style.display = "block";
            el.textContent = "Se a janela não fechou automaticamente no celular, toque no botão Voltar ou feche esta aba do navegador.";
          }
        }
      }, 150);
    }
  </script>
</head>
<body>
  ${printToolbarHtml}
  <h1>Relatório de Performance — Tráfego Pago</h1>
  <div class="meta">Empresa: <strong>${safeCompany}</strong> • Conta: ${safeAccount}${safeCampaignScope} • Janela: <strong>${safeWindow}</strong> • Gerado em ${escapeHtml(
      nowFormatted
    )}</div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Gasto Total</div><div class="kpi-val">${escapeHtml(
      formatMoney(report.totalSpend, effectiveCurrency)
    )}</div></div>
    <div class="kpi"><div class="kpi-label">Impressões</div><div class="kpi-val">${escapeHtml(
      formatInt(report.totalImpressions)
    )}</div><div class="kpi-sub">CPM médio: ${escapeHtml(formatMoney(report.avgCpm, effectiveCurrency))}</div></div>
    <div class="kpi"><div class="kpi-label">Cliques (CTR ${escapeHtml(
      formatPct(report.avgCtr)
    )})</div><div class="kpi-val">${escapeHtml(
      formatInt(report.totalClicks)
    )}</div></div>
    <div class="kpi"><div class="kpi-label">CPC Médio</div><div class="kpi-val">${escapeHtml(
      formatMoney(report.avgCpc, effectiveCurrency)
    )}</div></div>
    <div class="kpi"><div class="kpi-label">Conversões</div><div class="kpi-val">${escapeHtml(
      formatInt(report.totalConversions)
    )}</div><div class="kpi-sub">Taxa: ${escapeHtml(formatPct(report.convRate))}</div></div>
    <div class="kpi"><div class="kpi-label">CPA / CPL Médio</div><div class="kpi-val">${escapeHtml(
      formatMoney(report.avgCpa, effectiveCurrency)
    )}</div><div class="kpi-sub">Meta teto: ${escapeHtml(formatMoney(effectiveCpaMaximo, effectiveCurrency))}</div></div>
    <div class="kpi"><div class="kpi-label">ROAS Consolidado</div><div class="kpi-val">${
      report.consolidatedRoas !== null
        ? escapeHtml(`${report.consolidatedRoas.toFixed(2).replace(".", ",")}x`)
        : "—"
    }</div><div class="kpi-sub">Meta mínima: ${escapeHtml(effectiveRoasMinimo.toFixed(1).replace(".", ","))}x</div></div>
    <div class="kpi">
      <div class="kpi-label">Vereditos IA</div>
      <div class="kpi-sub" style="font-weight:700;color:#0f172a;">
        Campanhas: ${report.escalarCount} Escalar • ${report.manterCount} Manter • ${report.pausarCount} Pausar<br/>
        Conjuntos: ${report.adsetVerdictCounts.escalar} Escalar • ${report.adsetVerdictCounts.manter} Manter • ${report.adsetVerdictCounts.pausar} Pausar<br/>
        Anúncios: ${report.adVerdictCounts.escalar} Escalar • ${report.adVerdictCounts.manter} Manter • ${report.adVerdictCounts.pausar} Pausar
      </div>
    </div>
  </div>

  <div class="funnel">
    <div class="funnel-step"><strong>1. Impressões:</strong> ${escapeHtml(
      formatInt(report.totalImpressions)
    )} (CPM ${escapeHtml(formatMoney(report.avgCpm, effectiveCurrency))})</div>
    <div class="funnel-step"><strong>2. Cliques:</strong> ${escapeHtml(
      formatInt(report.totalClicks)
    )} (CTR ${escapeHtml(formatPct(report.avgCtr))})</div>
    <div class="funnel-step"><strong>3. Conversões:</strong> ${escapeHtml(
      formatInt(report.totalConversions)
    )} (Taxa ${escapeHtml(formatPct(report.convRate))})</div>
  </div>

  ${dailySectionHtml}
  ${compareHtml}

  <div class="section-box">
    <h2>Detalhamento &amp; Vereditos (Campanha → Conjunto → Anúncio)</h2>
    <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Estrutura (Campanha / Conjunto / Anúncio)</th>
          <th>Gasto</th>
          <th>Impr.</th>
          <th>Cliques</th>
          <th>CTR</th>
          <th>CPC</th>
          <th>CPM</th>
          <th>Conv.</th>
          <th>CPA</th>
          <th>Veredito</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    </div>
  </div>

  ${diagnosisHtml}
  ${advisorHtml}

  <div class="no-print print-toolbar" style="position:static;margin-top:16px;margin-bottom:0;">
    <span class="toolbar-title">Fim do relatório</span>
    <div class="toolbar-actions">
      <button type="button" class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
      <button type="button" class="btn-exit" onclick="exitPrintView()">← Sair da Impressão</button>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  }

  // Geometria do gráfico SVG de evolução diária
  const chartWidth = 720;
  const chartHeight = 220;
  const padLeft = 48;
  const padRight = 40;
  const padTop = 18;
  const padBottom = 34;
  const plotW = chartWidth - padLeft - padRight;
  const plotH = chartHeight - padTop - padBottom;

  const dailyPoints = report.dailySeries;
  const maxDailySpend = Math.max(
    1,
    ...dailyPoints.map((d) => Number(d.spend || 0))
  );
  const maxDailySecondary = Math.max(
    1,
    ...dailyPoints.map((d) =>
      secondarySeries === "clicks"
        ? Number(d.clicks || 0)
        : Number(d.conversions || 0)
    )
  );
  const slotW = dailyPoints.length > 0 ? plotW / dailyPoints.length : plotW;
  const barW = Math.max(6, Math.min(28, slotW * 0.56));

  const lineCoords = dailyPoints.map((d, idx) => {
    const val = secondarySeries === "clicks" ? d.clicks : d.conversions;
    const cx = padLeft + slotW * idx + slotW / 2;
    const cy = padTop + plotH - (val / maxDailySecondary) * plotH;
    return { cx, cy, val, point: d };
  });
  const linePath = lineCoords
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`)
    .join(" ");

  const hoveredPoint =
    hoveredDayIndex !== null && dailyPoints[hoveredDayIndex]
      ? dailyPoints[hoveredDayIndex]
      : null;

  // Comparativo horizontal entre campanhas
  const sortedCampaigns = useMemo(() => {
    const list = [...report.rows];
    list.sort((a, b) => {
      if (compareMetric === "cpa") {
        const av = a.cpa ?? Number.POSITIVE_INFINITY;
        const bv = b.cpa ?? Number.POSITIVE_INFINITY;
        return av - bv;
      }
      return b[compareMetric] - a[compareMetric];
    });
    return list.slice(0, 8);
  }, [report.rows, compareMetric]);

  const maxCompareValue = useMemo(() => {
    if (sortedCampaigns.length === 0) return 1;
    const vals = sortedCampaigns.map((r) => {
      if (compareMetric === "cpa") return r.cpa || 0;
      return r[compareMetric];
    });
    return Math.max(
      1,
      effectiveCpaMaximo && compareMetric === "cpa" ? effectiveCpaMaximo : 0,
      ...vals
    );
  }, [sortedCampaigns, compareMetric, effectiveCpaMaximo]);

  const ctrRatioWidth = Math.min(
    100,
    report.totalImpressions > 0
      ? Math.max(4, (report.totalClicks / report.totalImpressions) * 100 * 6)
      : 0
  );
  const convRatioWidth = Math.min(
    100,
    report.totalImpressions > 0
      ? Math.max(
          report.totalConversions > 0 ? 3 : 0,
          (report.totalConversions / report.totalImpressions) * 100 * 14
        )
      : report.totalClicks > 0 && report.totalConversions > 0
        ? Math.max(4, (report.totalConversions / report.totalClicks) * 100)
        : 0
  );

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
      {/* Cabeçalho do Relatório */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-slate-900">
            Relatório de Performance &amp; Gráficos
          </h3>
          <p className="mt-0.5 break-words text-[11px] text-slate-500">
            {companyName}
            {effectiveAccountLabel ? ` • ${effectiveAccountLabel}` : ""}
            {selectedCampaignObj ? ` • ${selectedCampaignObj.name}` : ""} •
            Período: <strong>{periodLabel}</strong>
            {report.lastUpdatedAt
              ? ` • Última sinc.: ${new Date(report.lastUpdatedAt).toLocaleString("pt-BR")}`
              : " • Clique em Sincronizar Meta & Métricas para atualizar"}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 sm:w-auto">
            <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <span>De</span>
              <input
                type="date"
                aria-label="Data de início do relatório"
                value={effectiveStartDate}
                max={effectiveEndDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setStartDate(val);
                  const nextEnd = val > effectiveEndDate ? val : effectiveEndDate;
                  if (val > effectiveEndDate) setEndDate(val);
                  const days = buildDateRangeList(val, nextEnd).length;
                  onSelectWindow(
                    days <= 4 ? "4d" : days <= 7 ? "7d" : days <= 14 ? "14d" : "30d"
                  );
                }}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </label>
            <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <span>Até</span>
              <input
                type="date"
                aria-label="Data final do relatório"
                value={effectiveEndDate}
                min={effectiveStartDate}
                max={defaultEndDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setEndDate(val);
                  const nextStart =
                    val < effectiveStartDate ? val : effectiveStartDate;
                  if (val < effectiveStartDate) setStartDate(val);
                  const days = buildDateRangeList(nextStart, val).length;
                  onSelectWindow(
                    days <= 4 ? "4d" : days <= 7 ? "7d" : days <= 14 ? "14d" : "30d"
                  );
                }}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </label>
            {!isDefault7Days && (
              <button
                type="button"
                onClick={() => {
                  setStartDate(defaultStartDate);
                  setEndDate(defaultEndDate);
                  onSelectWindow("7d");
                }}
                className="rounded-lg bg-indigo-50 px-2 py-1 text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-100"
              >
                7 dias (padrão)
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
          >
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={handlePrintReport}
            className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
          >
            Imprimir / PDF
          </button>
        </div>
      </div>

      {/* Filtros do Relatório (Conta/BM & Campanha) */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_auto]">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Filtrar por Conta / BM
            </label>
            <select
              value={effectiveAccountId}
              onChange={(e) => {
                setSelectedAccountId(e.target.value);
                setSelectedCampaignId("ALL");
              }}
              aria-label="Filtrar relatório por conta ou BM"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
            >
              <option value="ALL">
                Todas as Contas ({accountOptions.length})
              </option>
              {accountOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Selecionar Campanha do Relatório
            </label>
            <select
              value={effectiveCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              aria-label="Selecionar campanha do relatório"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
            >
              <option value="ALL">
                Todas as Campanhas ({validCampaignsInAccount.length})
              </option>
              {validCampaignsInAccount.map((cmp) => (
                <option key={cmp.id} value={cmp.id}>
                  {cmp.name} ({cmp.status})
                </option>
              ))}
            </select>
          </div>

          {(effectiveAccountId !== "ALL" || effectiveCampaignId !== "ALL") && (
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => {
                  setSelectedAccountId("ALL");
                  setSelectedCampaignId("ALL");
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </div>

        <details className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-[11px] text-slate-600">
          <summary className="cursor-pointer font-bold text-slate-700 hover:text-indigo-700">
            Como usar os filtros e exportar o Relatório?
          </summary>
          <p className="mt-1.5 leading-relaxed">
            Use <strong>Filtrar por Conta / BM</strong> e{" "}
            <strong>Selecionar Campanha do Relatório</strong> (junto com o período{" "}
            <strong>De / Até</strong> no calendário, padrão de 7 dias) para gerar números de uma
            campanha específica ou consolidados por conta/empresa. Todos os 8
            KPIs, a Evolução Diária, o Funil Visual, <strong>Exportar CSV</strong>{" "}
            e <strong>Imprimir / PDF</strong> geram exatamente o recorte
            selecionado aqui.
          </p>
        </details>
      </div>

      {exportNotice && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-800">
          {exportNotice}
        </div>
      )}

      {/* Grid de KPIs Consolidados (8 cards) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Gasto Total
          </p>
          <p className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
            {formatMoney(report.totalSpend, effectiveCurrency)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            {report.activeCount} ativa(s) • {report.pausedCount} pausada(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Impressões
          </p>
          <p className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
            {formatInt(report.totalImpressions)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            CPM médio: {formatMoney(report.avgCpm, effectiveCurrency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Cliques
          </p>
          <p className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
            {formatInt(report.totalClicks)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            CTR médio: <strong>{formatPct(report.avgCtr)}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            CPC Médio
          </p>
          <p className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
            {formatMoney(report.avgCpc, effectiveCurrency)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            Custo médio por clique
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Conversões
          </p>
          <p className="mt-1 text-base font-extrabold text-slate-900 sm:text-lg">
            {formatInt(report.totalConversions)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            Taxa de conv.: {formatPct(report.convRate)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            CPA / CPL Médio
          </p>
          <p
            className={`mt-1 text-base font-extrabold sm:text-lg ${
              report.avgCpa === null
                ? "text-slate-900"
                : report.avgCpa <= effectiveCpaMaximo
                  ? "text-emerald-700"
                  : "text-rose-700"
            }`}
          >
            {formatMoney(report.avgCpa, effectiveCurrency)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            Meta teto: {formatMoney(effectiveCpaMaximo, effectiveCurrency)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            ROAS Consolidado
          </p>
          <p
            className={`mt-1 text-base font-extrabold sm:text-lg ${
              report.consolidatedRoas === null
                ? "text-slate-900"
                : report.consolidatedRoas >= effectiveRoasMinimo
                  ? "text-emerald-700"
                  : "text-amber-700"
            }`}
          >
            {report.consolidatedRoas !== null
              ? `${report.consolidatedRoas.toFixed(2).replace(".", ",")}x`
              : "—"}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            Meta mínima: {effectiveRoasMinimo.toFixed(1).replace(".", ",")}x
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Vereditos IA
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] font-extrabold">
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
              {report.escalarCount} Escalar
            </span>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-slate-700">
              {report.manterCount} Manter
            </span>
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">
              {report.pausarCount} Pausar
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-slate-600">
            Conj.: <strong>{report.adsetVerdictCounts.escalar}</strong>E /{" "}
            <strong>{report.adsetVerdictCounts.manter}</strong>M /{" "}
            <strong>{report.adsetVerdictCounts.pausar}</strong>P • Anún.:{" "}
            <strong>{report.adVerdictCounts.escalar}</strong>E /{" "}
            <strong>{report.adVerdictCounts.manter}</strong>M /{" "}
            <strong>{report.adVerdictCounts.pausar}</strong>P
          </p>
        </div>
      </div>

      {/* Gráfico 1: Evolução Diária */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-slate-900">
              Evolução Diária ({periodLabel})
            </h4>
            <p className="text-[11px] text-slate-500">
              Barras em roxo/indigo mostram o <strong>Gasto diário</strong>; a
              linha mostra{" "}
              <strong>
                {secondarySeries === "clicks" ? "Cliques" : "Conversões"}
              </strong>{" "}
              por dia.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSecondarySeries("clicks")}
              className={`rounded-md px-2.5 py-1 font-bold ${
                secondarySeries === "clicks"
                  ? "bg-cyan-600 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Cliques
            </button>
            <button
              type="button"
              onClick={() => setSecondarySeries("conversions")}
              className={`rounded-md px-2.5 py-1 font-bold ${
                secondarySeries === "conversions"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Conversões
            </button>
          </div>
        </div>

        {report.hasDailyData ? (
          <div className="mt-3">
            <div className="relative overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="h-56 w-full min-w-[460px]"
                role="img"
                aria-label="Gráfico de evolução diária de gasto e performance"
              >
                <defs>
                  <linearGradient id="pilotSpendBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.92" />
                    <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.45" />
                  </linearGradient>
                </defs>

                {/* Linhas guia horizontais */}
                {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                  const y = padTop + plotH * (1 - step);
                  const valLabel = formatMoney(
                    maxDailySpend * step,
                    effectiveCurrency
                  );
                  return (
                    <g key={step}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={chartWidth - padRight}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={step === 0 ? undefined : "3 3"}
                      />
                      <text
                        x={padLeft - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="9"
                        fill="#64748b"
                      >
                        {valLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Barras de Gasto Diário */}
                {dailyPoints.map((d, idx) => {
                  const x = padLeft + slotW * idx + (slotW - barW) / 2;
                  const h = (Number(d.spend || 0) / maxDailySpend) * plotH;
                  const y = padTop + plotH - h;
                  const showLabel =
                    dailyPoints.length <= 10 ||
                    idx % Math.ceil(dailyPoints.length / 8) === 0 ||
                    idx === dailyPoints.length - 1;

                  return (
                    <g
                      key={d.date}
                      onMouseEnter={() => setHoveredDayIndex(idx)}
                      onMouseLeave={() => setHoveredDayIndex(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={padLeft + slotW * idx}
                        y={padTop}
                        width={slotW}
                        height={plotH}
                        fill={
                          hoveredDayIndex === idx
                            ? "rgba(79,70,229,0.06)"
                            : "transparent"
                        }
                      />
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={Math.max(2, h)}
                        rx={3}
                        fill="url(#pilotSpendBar)"
                      />
                      {showLabel && (
                        <text
                          x={padLeft + slotW * idx + slotW / 2}
                          y={chartHeight - 10}
                          textAnchor="middle"
                          fontSize="9"
                          fill="#475569"
                        >
                          {formatShortDate(d.date)}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Linha da série secundária (Cliques ou Conversões) */}
                {lineCoords.length > 1 && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke={
                      secondarySeries === "clicks" ? "#06b6d4" : "#10b981"
                    }
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {lineCoords.map((pt, idx) => (
                  <circle
                    key={pt.point.date}
                    cx={pt.cx}
                    cy={pt.cy}
                    r={hoveredDayIndex === idx ? 5 : 3.2}
                    fill={secondarySeries === "clicks" ? "#0891b2" : "#059669"}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    onMouseEnter={() => setHoveredDayIndex(idx)}
                    onMouseLeave={() => setHoveredDayIndex(null)}
                    className="cursor-pointer"
                  />
                ))}
              </svg>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[11px]">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" />
                  Gasto (R$)
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      secondarySeries === "clicks"
                        ? "bg-cyan-500"
                        : "bg-emerald-500"
                    }`}
                  />
                  {secondarySeries === "clicks" ? "Cliques" : "Conversões"}
                </span>
              </div>

              {hoveredPoint ? (
                <div className="font-semibold text-slate-800">
                  <strong>{formatShortDate(hoveredPoint.date)}:</strong>{" "}
                  {formatMoney(hoveredPoint.spend, effectiveCurrency)} •{" "}
                  {formatInt(hoveredPoint.impressions)} impr. •{" "}
                  {formatInt(hoveredPoint.clicks)} cliques (
                  {formatPct(hoveredPoint.ctr)}) •{" "}
                  {formatInt(hoveredPoint.conversions)} conv.
                </div>
              ) : (
                <span className="text-slate-400">
                  Passe o mouse sobre o gráfico para detalhar o dia
                </span>
              )}
            </div>
          </div>
        ) : report.hasAnyWindowData ? (
          <div className="mt-3 space-y-3">
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              Exibindo comparativo acumulado por janela. Clique em{" "}
              <strong>Atualizar Métricas</strong> no topo para carregar a série
              dia a dia da Meta.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {report.windowTotals.map((wt) => {
                const maxWinSpend = Math.max(
                  1,
                  ...report.windowTotals.map((item) => item.spend)
                );
                const pct = Math.max(6, (wt.spend / maxWinSpend) * 100);
                return (
                  <div
                    key={wt.key}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-bold text-slate-700">
                      <span>{wt.label}</span>
                      <span>{formatMoney(wt.spend, effectiveCurrency)}</span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[10px] text-slate-500">
                      {formatInt(wt.clicks)} cliques •{" "}
                      {formatInt(wt.conversions)} conv.
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Ainda não há dados de entrega registrados para desenhar a evolução
            diária. Assim que uma campanha estiver ativa e você clicar em{" "}
            <strong>Atualizar Métricas</strong>, os gráficos serão preenchidos
            automaticamente.
          </div>
        )}
      </div>

      {/* Grid 2 Colunas: Funil Visual + Comparativo entre Campanhas */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Gráfico 2: Funil Visual */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
          <div>
            <h4 className="text-xs font-extrabold text-slate-900">
              Funil Visual de Conversão
            </h4>
            <p className="text-[11px] text-slate-500">
              Passagem de público entre alcance, interesse e ação no período{" "}
              {periodLabel}.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">1. Impressões</span>
                <span className="font-extrabold text-slate-900">
                  {formatInt(report.totalImpressions)}
                </span>
              </div>
              <div className="h-6 overflow-hidden rounded-lg bg-slate-200/70">
                <div
                  className="flex h-full items-center rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-2.5 text-[10px] font-bold text-white transition-all"
                  style={{
                    width: report.totalImpressions > 0 ? "100%" : "0%",
                  }}
                >
                  {report.totalImpressions > 0
                    ? `CPM ${formatMoney(report.avgCpm, effectiveCurrency)}`
                    : ""}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">2. Cliques</span>
                <span className="font-extrabold text-slate-900">
                  {formatInt(report.totalClicks)}{" "}
                  <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                    CTR {formatPct(report.avgCtr)}
                  </span>
                </span>
              </div>
              <div className="h-6 overflow-hidden rounded-lg bg-slate-200/70">
                <div
                  className="flex h-full items-center rounded-lg bg-gradient-to-r from-cyan-600 to-sky-500 px-2.5 text-[10px] font-bold text-white transition-all"
                  style={{ width: `${ctrRatioWidth}%` }}
                >
                  {report.totalClicks > 0
                    ? `CPC ${formatMoney(report.avgCpc, effectiveCurrency)}`
                    : ""}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">3. Conversões</span>
                <span className="font-extrabold text-slate-900">
                  {formatInt(report.totalConversions)}{" "}
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Taxa {formatPct(report.convRate)}
                  </span>
                </span>
              </div>
              <div className="h-6 overflow-hidden rounded-lg bg-slate-200/70">
                <div
                  className="flex h-full items-center rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 px-2.5 text-[10px] font-bold text-white transition-all"
                  style={{ width: `${convRatioWidth}%` }}
                >
                  {report.totalConversions > 0
                    ? `CPA ${formatMoney(report.avgCpa, effectiveCurrency)}`
                    : ""}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Gráfico 3: Comparativo entre Campanhas */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900">
                Comparativo entre Campanhas
              </h4>
              <p className="text-[11px] text-slate-500">
                Ranking das campanhas na janela selecionada.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 text-[10px]">
              {(
                [
                  { id: "spend", label: "Gasto" },
                  { id: "clicks", label: "Cliques" },
                  { id: "conversions", label: "Conv." },
                  { id: "cpa", label: "CPA" },
                ] as Array<{ id: CompareMetricKey; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCompareMetric(tab.id)}
                  className={`rounded-md px-2 py-1 font-bold ${
                    compareMetric === tab.id
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {sortedCampaigns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Crie sua primeira campanha para comparar desempenho entre posts e
              públicos.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedCampaigns.map((row) => {
                const val =
                  compareMetric === "cpa"
                    ? row.cpa ?? 0
                    : row[compareMetric];
                const barWidth =
                  compareMetric === "cpa" && row.cpa === null
                    ? 0
                    : Math.max(4, Math.min(100, (val / maxCompareValue) * 100));
                const cpaOverLimit =
                  compareMetric === "cpa" &&
                  row.cpa !== null &&
                  row.cpa > effectiveCpaMaximo;

                const formattedVal =
                  compareMetric === "spend"
                    ? formatMoney(
                        row.spend,
                        row.campaign.currency || effectiveCurrency
                      )
                    : compareMetric === "cpa"
                      ? formatMoney(
                          row.cpa,
                          row.campaign.currency || effectiveCurrency
                        )
                      : formatInt(row[compareMetric]);

                return (
                  <div
                    key={row.campaign.id}
                    className="rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-extrabold text-indigo-700">
                          {row.campaign.channel === "INSTAGRAM" ? "IG" : "FB"}
                        </span>
                        <span className="truncate font-bold text-slate-800">
                          {row.campaign.name}
                        </span>
                        {row.campaign.last_verdict && (
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                              row.campaign.last_verdict === "ESCALAR"
                                ? "bg-emerald-100 text-emerald-800"
                                : row.campaign.last_verdict === "PAUSAR"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {row.campaign.last_verdict}
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 font-extrabold ${
                          cpaOverLimit ? "text-rose-700" : "text-slate-900"
                        }`}
                      >
                        {formattedVal}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          cpaOverLimit
                            ? "bg-rose-500"
                            : compareMetric === "conversions"
                              ? "bg-emerald-500"
                              : compareMetric === "clicks"
                                ? "bg-cyan-500"
                                : "bg-indigo-600"
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {compareMetric === "cpa" && (
                <p className="text-[10px] text-slate-500">
                  Referência de meta: CPA Máximo{" "}
                  <strong>
                    {formatMoney(effectiveCpaMaximo, effectiveCurrency)}
                  </strong>{" "}
                  (barras em vermelho estão acima do teto).
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Detalhamento Hierárquico & Vereditos (Campanha → Conjunto → Anúncio) */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-extrabold text-slate-900">
              Detalhamento &amp; Vereditos por Campanha, Conjunto e Anúncio
            </h4>
            <p className="text-[11px] text-slate-500">
              Mesma tabela do relatório impresso/PDF na sequência{" "}
              <strong>Campanha → Conjunto → Anúncios do Conjunto</strong> (
              {report.rows.length} campanha(s), {report.adsetVerdictCounts.total}{" "}
              conjunto(s), {report.adVerdictCounts.total} anúncio(s)).
            </p>
          </div>
        </div>

        {report.hierarchyRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Nenhuma campanha encontrada para este filtro.
          </div>
        ) : (
          <>
            {/* Visão Desktop / Tablet: Tabela Completa */}
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white sm:block">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100/90 text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                    <th className="px-3 py-2.5">
                      Estrutura (Campanha / Conjunto / Anúncio)
                    </th>
                    <th className="px-2.5 py-2.5">Gasto</th>
                    <th className="px-2.5 py-2.5">Impr.</th>
                    <th className="px-2.5 py-2.5">Cliques</th>
                    <th className="px-2.5 py-2.5">CTR</th>
                    <th className="px-2.5 py-2.5">CPC</th>
                    <th className="px-2.5 py-2.5">CPM</th>
                    <th className="px-2.5 py-2.5">Conv.</th>
                    <th className="px-2.5 py-2.5">CPA</th>
                    <th className="px-3 py-2.5">Veredito</th>
                  </tr>
                </thead>
                <tbody>
                  {report.hierarchyRows.map((h) => {
                    const rowBg =
                      h.level === "CAMPAIGN"
                        ? "bg-slate-50/95 font-semibold"
                        : h.level === "ADSET"
                          ? "bg-indigo-50/35"
                          : "bg-white";
                    const indentClass =
                      h.level === "CAMPAIGN"
                        ? "pl-3"
                        : h.level === "ADSET"
                          ? "pl-7"
                          : "pl-11";
                    return (
                      <tr
                        key={h.key}
                        className={`border-b border-slate-100 last:border-b-0 ${rowBg}`}
                      >
                        <td className={`py-2.5 pr-3 ${indentClass}`}>
                          <div className="flex items-start gap-2">
                            {h.level === "AD" && h.imageUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={h.imageUrl}
                                alt={h.name}
                                className="mt-0.5 h-7 w-7 shrink-0 rounded object-cover ring-1 ring-slate-200"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                                    h.level === "CAMPAIGN"
                                      ? "bg-indigo-600 text-white"
                                      : h.level === "ADSET"
                                        ? "bg-violet-600 text-white"
                                        : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  {h.level === "CAMPAIGN"
                                    ? "Campanha"
                                    : h.level === "ADSET"
                                      ? "↳ Conjunto"
                                      : "• Anúncio"}
                                </span>
                                <span className="font-bold text-slate-900">
                                  {h.name}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[10px] text-slate-500">
                                {h.level === "ADSET"
                                  ? `${h.status} • ${h.adCount ?? 0} anúncio(s)`
                                  : `${h.channel} • ${h.status}`}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-bold text-slate-900">
                          {formatMoney(h.spend, h.currency || effectiveCurrency)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                          {formatInt(h.impressions)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                          {formatInt(h.clicks)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                          {formatPct(h.ctr)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                          {formatMoney(h.cpc, h.currency || effectiveCurrency)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-700">
                          {formatMoney(h.cpm, h.currency || effectiveCurrency)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-bold text-slate-900">
                          {formatInt(h.conversions)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2.5 font-bold text-slate-900">
                          {formatMoney(h.cpa, h.currency || effectiveCurrency)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            title={h.verdictReason || undefined}
                            className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${verdictBadgeClass(h.verdict)}`}
                          >
                            {h.verdict || "—"}
                          </span>
                          {h.verdictReason && (
                            <details className="mt-1 text-[10px] text-slate-500">
                              <summary className="cursor-pointer font-semibold text-slate-600 hover:text-indigo-700">
                                Ver motivo
                              </summary>
                              <p className="mt-0.5 max-w-xs leading-snug text-slate-600">
                                {h.verdictReason}
                              </p>
                            </details>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Visão Mobile: Cartões Hierárquicos Empilhados (sem scroll horizontal) */}
            <div className="space-y-2 sm:hidden">
              {report.hierarchyRows.map((h) => (
                <div
                  key={h.key}
                  className={`rounded-xl border p-3 text-xs ${
                    h.level === "CAMPAIGN"
                      ? "border-indigo-200 bg-white shadow-xs"
                      : h.level === "ADSET"
                        ? "ml-2.5 border-violet-200 bg-indigo-50/40"
                        : "ml-5 border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {h.level === "AD" && h.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={h.imageUrl}
                          alt={h.name}
                          className="mt-0.5 h-8 w-8 shrink-0 rounded object-cover ring-1 ring-slate-200"
                        />
                      )}
                      <div className="min-w-0">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                            h.level === "CAMPAIGN"
                              ? "bg-indigo-600 text-white"
                              : h.level === "ADSET"
                                ? "bg-violet-600 text-white"
                                : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {h.level === "CAMPAIGN"
                            ? "Campanha"
                            : h.level === "ADSET"
                              ? "↳ Conjunto"
                              : "• Anúncio"}
                        </span>
                        <p className="mt-1 break-words font-bold text-slate-900">
                          {h.name}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {h.level === "ADSET"
                            ? `${h.status} • ${h.adCount ?? 0} anúncio(s)`
                            : `${h.channel} • ${h.status}`}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${verdictBadgeClass(h.verdict)}`}
                    >
                      {h.verdict || "—"}
                    </span>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 p-2 text-[10px]">
                    <div>
                      <span className="text-slate-500">Gasto:</span>{" "}
                      <strong className="text-slate-900">
                        {formatMoney(h.spend, h.currency || effectiveCurrency)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Impr.:</span>{" "}
                      <strong className="text-slate-900">
                        {formatInt(h.impressions)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Cliques:</span>{" "}
                      <strong className="text-slate-900">
                        {formatInt(h.clicks)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">CTR:</span>{" "}
                      <strong className="text-slate-900">
                        {formatPct(h.ctr)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Conv.:</span>{" "}
                      <strong className="text-slate-900">
                        {formatInt(h.conversions)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">CPA:</span>{" "}
                      <strong className="text-slate-900">
                        {formatMoney(h.cpa, h.currency || effectiveCurrency)}
                      </strong>
                    </div>
                  </div>

                  {h.verdictReason && (
                    <details className="mt-1.5 text-[10px] text-slate-600">
                      <summary className="cursor-pointer font-semibold text-indigo-700">
                        Ver motivo do veredito
                      </summary>
                      <p className="mt-0.5 leading-snug">{h.verdictReason}</p>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
