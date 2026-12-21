import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  AdCampaignStatus,
  AdDecisionVerdict,
  AdsAdvisorReport,
  AdsMetricsAIDiagnosis,
} from "@/lib/types";

export interface CampaignPdfDailyPoint {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number | null;
  conversions: number;
}

export interface CampaignPdfWindowTotal {
  label: string;
  spend: number;
  clicks: number;
  conversions: number;
}

export interface CampaignPdfCompareRow {
  channel: string;
  name: string;
  verdict: AdDecisionVerdict | null;
  valueFormatted: string;
  fillRatio: number;
}

export interface CampaignPdfHierarchyRow {
  level: "CAMPAIGN" | "ADSET" | "AD";
  name: string;
  channel: string;
  status: AdCampaignStatus;
  currency: string;
  adCount?: number;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number | null;
  cpm: number | null;
  conversions: number;
  cpa: number | null;
  verdict: AdDecisionVerdict | null;
  verdictReason: string | null;
}

export interface CampaignReportPdfInput {
  fileName: string;
  logoDataUrl?: string | null;
  companyName: string;
  accountLabel: string;
  selectedCampaignName: string | null;
  periodLabel: string;
  currency: string;
  cpaMaximo: number;
  roasMinimo: number;
  compareMetricTitle: string;
  report: {
    totalSpend: number;
    totalImpressions: number;
    totalClicks: number;
    totalConversions: number;
    avgCtr: number;
    avgCpc: number | null;
    avgCpm: number | null;
    avgCpa: number | null;
    convRate: number;
    consolidatedRoas: number | null;
    escalarCount: number;
    manterCount: number;
    pausarCount: number;
    adsetVerdictCounts: { escalar: number; manter: number; pausar: number };
    adVerdictCounts: { escalar: number; manter: number; pausar: number };
    hasDailyData: boolean;
    dailySeries: CampaignPdfDailyPoint[];
    hasAnyWindowData: boolean;
    windowTotals: CampaignPdfWindowTotal[];
    hierarchyRows: CampaignPdfHierarchyRow[];
  };
  compareRows: CampaignPdfCompareRow[];
  metricsDiagnosis: AdsMetricsAIDiagnosis | null;
  advisor: AdsAdvisorReport | null;
}

export interface MetricsDiagnosisPdfInput {
  companyName: string;
  accountLabel?: string | null;
  windowLabel?: string | null;
  diagnosis: AdsMetricsAIDiagnosis;
  logoDataUrl?: string | null;
}

export interface AdvisorReportPdfInput {
  companyName: string;
  accountLabel?: string | null;
  advisor: AdsAdvisorReport;
  logoDataUrl?: string | null;
}

export type PdfDeliveryOutcome =
  | { status: "downloaded" | "shared" | "opened_viewer" | "cancelled"; message: string };

/**
 * Converte símbolos Unicode fora de Latin-1/WinAnsi para equivalentes limpos,
 * garantindo leitura perfeita na fonte padrão Helvetica do jsPDF.
 */
function pdfText(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replaceAll("→", "->")
    .replaceAll("↳", ">")
    .replaceAll("›", ">")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("•", "·")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function fmtMoney(value: number | null | undefined, currency = "BRL"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  const prefix = currency.toUpperCase() === "USD" ? "US$" : "R$";
  return `${prefix} ${Number(value).toFixed(2).replace(".", ",")}`;
}

function fmtInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return Math.round(Number(value)).toLocaleString("pt-BR");
}

function fmtPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return `${Number(value).toFixed(2).replace(".", ",")}%`;
}

function fmtShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function getLastTableY(doc: jsPDF, fallback: number): number {
  const withTable = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof withTable.lastAutoTable?.finalY === "number"
    ? withTable.lastAutoTable.finalY
    : fallback;
}

function ensureSpace(doc: jsPDF, y: number, neededHeight: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + neededHeight > pageHeight - 16) {
    doc.addPage();
    return 14;
  }
  return y;
}

function drawSectionHeading(doc: jsPDF, title: string, y: number, color: [number, number, number] = [51, 65, 85]): number {
  const nextY = ensureSpace(doc, y, 14);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...color);
  doc.text(pdfText(title).toUpperCase(), 12, nextY);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(12, nextY + 1.8, 198, nextY + 1.8);
  return nextY + 5.5;
}

function triggerAnchorDownload(blobUrl: string, fileName: string) {
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Entrega o Blob PDF respeitando as diferenças reais entre Desktop, Android e iOS:
 * - iOS Safari / Chrome iOS / PWA ignoram `<a download>` em blobs: usa Share Sheet nativa (`File`) com fallback no leitor PDF.
 * - WebViews mobile embutidos (WhatsApp/Instagram) também priorizam Share Sheet.
 * - Android Chrome e Desktop baixam o arquivo `.pdf` diretamente na pasta Downloads.
 */
async function deliverPdfBlob(blob: Blob, fileName: string): Promise<PdfDeliveryOutcome> {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isInAppWebView = /FBAN|FBAV|Instagram|WhatsApp|; wv\)/i.test(ua);

  const file = new File([blob], fileName, { type: "application/pdf" });
  const supportsFileShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    (() => {
      try {
        return navigator.canShare({ files: [file] });
      } catch {
        return false;
      }
    })();

  if ((isIOS || (isAndroid && isInAppWebView)) && supportsFileShare) {
    try {
      await navigator.share({
        files: [file],
        title: fileName,
      });
      return {
        status: "shared",
        message: "PDF pronto! Use 'Salvar em Arquivos' ou compartilhe pelo menu do aparelho.",
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return {
          status: "cancelled",
          message: "Exportação de PDF cancelada.",
        };
      }
    }
  }

  const blobUrl = URL.createObjectURL(blob);
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 60_000);

  if (isIOS) {
    const opened = window.open(blobUrl, "_blank");
    if (!opened) {
      window.location.href = blobUrl;
    }
    return {
      status: "opened_viewer",
      message: "PDF aberto no visualizador do iPhone/iPad. Toque em Compartilhar -> Salvar em Arquivos.",
    };
  }

  triggerAnchorDownload(blobUrl, fileName);
  return {
    status: "downloaded",
    message: `PDF "${fileName}" gerado e baixado com sucesso.`,
  };
}

export function buildCampaignReportPdfBlob(input: CampaignReportPdfInput): Blob {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm
  const { report } = input;
  const nowFormatted = new Date().toLocaleString("pt-BR");

  // 1. Cabeçalho Executivo Colorido (Logo PilotFlow + Empresa Ativa)
  const headerY = 10;
  const headerH = 26;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, headerY, contentWidth, headerH, 2.5, 2.5, "FD");

  // Barra superior multicolorida (Ciano -> Azul -> Índigo -> Violeta)
  const stripColors: [number, number, number][] = [
    [6, 182, 212],
    [59, 130, 246],
    [79, 70, 229],
    [124, 58, 237],
  ];
  const segW = contentWidth / stripColors.length;
  stripColors.forEach((rgb, idx) => {
    doc.setFillColor(...rgb);
    doc.rect(margin + idx * segW, headerY, segW, 1.5, "F");
  });

  // Moldura branca arredondada da logo (estilo barra superior do SaaS)
  const logoBoxX = margin + 3.5;
  const logoBoxY = headerY + 4.5;
  const logoBoxSize = 15;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 2.5, 2.5, "FD");

  if (input.logoDataUrl) {
    try {
      const imgFormat = input.logoDataUrl.startsWith("data:image/png")
        ? "PNG"
        : "JPEG";
      doc.addImage(
        input.logoDataUrl,
        imgFormat,
        logoBoxX + 1.1,
        logoBoxY + 1.1,
        logoBoxSize - 2.2,
        logoBoxSize - 2.2
      );
    } catch {
      doc.setFillColor(79, 70, 229);
      doc.circle(
        logoBoxX + logoBoxSize / 2,
        logoBoxY + logoBoxSize / 2,
        4.5,
        "F"
      );
    }
  } else {
    doc.setFillColor(79, 70, 229);
    doc.circle(
      logoBoxX + logoBoxSize / 2,
      logoBoxY + logoBoxSize / 2,
      4.5,
      "F"
    );
  }

  const textX = logoBoxX + logoBoxSize + 4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Social PilotFlow SaaS", textX, headerY + 8.5);

  // Badge colorido do tipo de relatório à direita
  const badgeText = "RELATÓRIO DE TRÁFEGO PAGO";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  const badgeW = doc.getTextWidth(badgeText) + 6;
  const badgeX = pageWidth - margin - badgeW - 3;
  doc.setFillColor(224, 231, 255);
  doc.setDrawColor(165, 180, 252);
  doc.roundedRect(badgeX, headerY + 4.3, badgeW, 5.2, 2.2, 2.2, "FD");
  doc.setTextColor(67, 56, 202);
  doc.text(badgeText, badgeX + 3, headerY + 7.8);

  // Linha da Empresa ativa destacada em índigo colorido (como no header do SaaS)
  const prefixLabel = "Empresa ativa: ";
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(prefixLabel, textX, headerY + 13.8);
  const prefixWidth = doc.getTextWidth(prefixLabel);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(67, 56, 202);
  const maxCompanyWidth = contentWidth - (textX - margin) - prefixWidth - 4;
  const companyLine = doc.splitTextToSize(
    pdfText(input.companyName),
    Math.max(30, maxCompanyWidth)
  )[0];
  doc.text(companyLine || "-", textX + prefixWidth, headerY + 13.8);

  // Metadados do filtro ativo + data de geração
  const metaLine = [
    `Conta: ${input.accountLabel || "Todas as Contas"}`,
    input.selectedCampaignName ? `Campanha: ${input.selectedCampaignName}` : null,
    `Janela: ${input.periodLabel}`,
  ]
    .filter(Boolean)
    .join(" · ");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const metaWrapped = doc.splitTextToSize(
    pdfText(metaLine),
    contentWidth - (textX - margin) - 42
  );
  doc.text(metaWrapped.slice(0, 2), textX, headerY + 18.6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    pdfText(`Gerado em ${nowFormatted}`),
    pageWidth - margin - 3,
    headerY + 23.2,
    { align: "right" }
  );

  let y = headerY + headerH + 5;

  // 2. Grid de 8 KPIs (2 linhas x 4 colunas) com destaque colorido
  const kpiCards: {
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }[] = [
    {
      label: "GASTO TOTAL",
      value: fmtMoney(report.totalSpend, input.currency),
      sub: "",
      accent: [79, 70, 229],
    },
    {
      label: "IMPRESSÕES",
      value: fmtInt(report.totalImpressions),
      sub: `CPM médio: ${fmtMoney(report.avgCpm, input.currency)}`,
      accent: [6, 182, 212],
    },
    {
      label: `CLIQUES (CTR ${fmtPct(report.avgCtr)})`,
      value: fmtInt(report.totalClicks),
      sub: "",
      accent: [59, 130, 246],
    },
    {
      label: "CPC MÉDIO",
      value: fmtMoney(report.avgCpc, input.currency),
      sub: "",
      accent: [124, 58, 237],
    },
    {
      label: "CONVERSÕES",
      value: fmtInt(report.totalConversions),
      sub: `Taxa: ${fmtPct(report.convRate)}`,
      accent: [16, 185, 129],
    },
    {
      label: "CPA / CPL MÉDIO",
      value: fmtMoney(report.avgCpa, input.currency),
      sub: `Meta teto: ${fmtMoney(input.cpaMaximo, input.currency)}`,
      accent: [244, 63, 94],
    },
    {
      label: "ROAS CONSOLIDADO",
      value:
        report.consolidatedRoas !== null
          ? `${report.consolidatedRoas.toFixed(2).replace(".", ",")}x`
          : "-",
      sub: `Meta mín.: ${input.roasMinimo.toFixed(1).replace(".", ",")}x`,
      accent: [14, 165, 233],
    },
    {
      label: "VEREDITOS IA",
      value: `${report.escalarCount}E / ${report.manterCount}M / ${report.pausarCount}P`,
      sub: `Conj ${report.adsetVerdictCounts.escalar}E/${report.adsetVerdictCounts.pausar}P · Anún ${report.adVerdictCounts.escalar}E/${report.adVerdictCounts.pausar}P`,
      accent: [99, 102, 241],
    },
  ];

  const kpiGap = 3;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  const kpiH = 16.5;

  kpiCards.forEach((card, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = margin + col * (kpiW + kpiGap);
    const cy = y + row * (kpiH + kpiGap);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cy, kpiW, kpiH, 2, 2, "FD");
    doc.setFillColor(...card.accent);
    doc.rect(x + 2, cy, kpiW - 4, 1.1, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfText(card.label), x + 2.5, cy + 4.8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(card.value), x + 2.5, cy + 10.6);

    if (card.sub) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.2);
      doc.setTextColor(71, 85, 105);
      const subLines = doc.splitTextToSize(pdfText(card.sub), kpiW - 5);
      doc.text(subLines[0] || "", x + 2.5, cy + 14.6);
    }
  });

  y += kpiH * 2 + kpiGap + 5;

  // 3. Funil de Conversão (3 caixas coloridas)
  const funnelGap = 3;
  const funnelW = (contentWidth - funnelGap * 2) / 3;
  const funnelSteps: {
    text: string;
    bg: [number, number, number];
    border: [number, number, number];
    color: [number, number, number];
  }[] = [
    {
      text: `1. Impressões: ${fmtInt(report.totalImpressions)} (CPM ${fmtMoney(report.avgCpm, input.currency)})`,
      bg: [240, 249, 255],
      border: [186, 230, 253],
      color: [7, 89, 133],
    },
    {
      text: `2. Cliques: ${fmtInt(report.totalClicks)} (CTR ${fmtPct(report.avgCtr)})`,
      bg: [238, 242, 255],
      border: [199, 210, 254],
      color: [55, 48, 163],
    },
    {
      text: `3. Conversões: ${fmtInt(report.totalConversions)} (Taxa ${fmtPct(report.convRate)})`,
      bg: [236, 253, 245],
      border: [167, 243, 208],
      color: [6, 95, 70],
    },
  ];
  funnelSteps.forEach((step, idx) => {
    const x = margin + idx * (funnelW + funnelGap);
    doc.setFillColor(...step.bg);
    doc.setDrawColor(...step.border);
    doc.roundedRect(x, y, funnelW, 9.5, 1.8, 1.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...step.color);
    const lines = doc.splitTextToSize(pdfText(step.text), funnelW - 4);
    doc.text(lines[0] || "", x + 2.2, y + 5.8);
  });

  y += 15;

  // 4. Evolução Diária ou Comparativo por Janela
  if (report.hasDailyData) {
    const activeDaily = report.dailySeries.filter(
      (d) => d.spend > 0 || d.impressions > 0 || d.clicks > 0 || d.conversions > 0
    );
    const series = activeDaily.length > 0 ? activeDaily : report.dailySeries;

    y = drawSectionHeading(doc, `Evolução Diária (${input.periodLabel})`, y);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "striped",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [67, 56, 202],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      head: [["Data", "Gasto", "Impr.", "Cliques", "CTR", "CPC", "Conv."]],
      body: series.map((d) => [
        pdfText(fmtShortDate(d.date)),
        pdfText(fmtMoney(d.spend, input.currency)),
        pdfText(fmtInt(d.impressions)),
        pdfText(fmtInt(d.clicks)),
        pdfText(fmtPct(d.ctr)),
        pdfText(fmtMoney(d.cpc, input.currency)),
        pdfText(fmtInt(d.conversions)),
      ]),
    });
    y = getLastTableY(doc, y) + 6;
  } else if (report.hasAnyWindowData) {
    y = drawSectionHeading(doc, "Comparativo Acumulado por Janela", y);
    const winW = (contentWidth - kpiGap * 3) / 4;
    report.windowTotals.slice(0, 4).forEach((wt, idx) => {
      const x = margin + idx * (winW + kpiGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, y, winW, 14, 1.8, 1.8, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(pdfText(wt.label).toUpperCase(), x + 2.5, y + 4);
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfText(fmtMoney(wt.spend, input.currency)), x + 2.5, y + 9);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(
        pdfText(`${fmtInt(wt.clicks)} cliques · ${fmtInt(wt.conversions)} conv.`),
        x + 2.5,
        y + 12.6
      );
    });
    y += 19;
  }

  // 5. Comparativo entre Campanhas
  if (input.compareRows.length > 0) {
    y = drawSectionHeading(
      doc,
      `Comparativo entre Campanhas (${input.compareMetricTitle})`,
      y
    );
    for (const row of input.compareRows) {
      y = ensureSpace(doc, y, 10);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      const leftLabel = pdfText(
        `[${row.channel}] ${row.name} (${row.verdict || "-"})`
      );
      const rightVal = pdfText(row.valueFormatted);
      doc.text(leftLabel.slice(0, 82), margin, y);
      doc.text(rightVal, pageWidth - margin, y, { align: "right" });

      doc.setFillColor(226, 232, 240);
      doc.roundedRect(margin, y + 1.5, contentWidth, 2.3, 1, 1, "F");
      const barWidth = Math.max(2, Math.min(contentWidth, contentWidth * row.fillRatio));
      doc.setFillColor(79, 70, 229);
      doc.roundedRect(margin, y + 1.5, barWidth, 2.3, 1, 1, "F");
      y += 7;
    }
    y += 3;
  }

  // 6. Detalhamento & Vereditos (Campanha -> Conjunto -> Anúncio)
  y = drawSectionHeading(
    doc,
    "Detalhamento & Vereditos (Campanha -> Conjunto -> Anúncio)",
    y
  );

  const hierarchyMeta = report.hierarchyRows;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    showHead: "everyPage",
    styles: {
      font: "helvetica",
      fontSize: 6.7,
      cellPadding: 1.8,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: "top",
    },
    headStyles: {
      fillColor: [67, 56, 202],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.7,
    },
    columnStyles: {
      0: { cellWidth: 56 },
      1: { cellWidth: 16, halign: "right" },
      2: { cellWidth: 13, halign: "right" },
      3: { cellWidth: 12, halign: "right" },
      4: { cellWidth: 12, halign: "right" },
      5: { cellWidth: 15, halign: "right" },
      6: { cellWidth: 15, halign: "right" },
      7: { cellWidth: 10, halign: "right" },
      8: { cellWidth: 15, halign: "right" },
      9: { cellWidth: 22 },
    },
    head: [
      [
        "Estrutura",
        "Gasto",
        "Impr.",
        "Cliques",
        "CTR",
        "CPC",
        "CPM",
        "Conv.",
        "CPA",
        "Veredito",
      ],
    ],
    body:
      hierarchyMeta.length === 0
        ? [
            [
              "Nenhuma campanha encontrada para este filtro.",
              "-",
              "-",
              "-",
              "-",
              "-",
              "-",
              "-",
              "-",
              "-",
            ],
          ]
        : hierarchyMeta.map((h) => {
            const prefix =
              h.level === "CAMPAIGN"
                ? "[CAMP] "
                : h.level === "ADSET"
                  ? "  > [CONJ] "
                  : "    - [ANUN] ";
            const subMeta =
              h.level === "ADSET"
                ? `${h.status} · ${h.adCount ?? 0} anúncio(s)`
                : `${h.channel} · ${h.status}`;
            const verdictCell = h.verdictReason
              ? `${h.verdict || "-"}\n${h.verdictReason}`
              : h.verdict || "-";

            return [
              pdfText(`${prefix}${h.name}\n${subMeta}`),
              pdfText(fmtMoney(h.spend, h.currency || input.currency)),
              pdfText(fmtInt(h.impressions)),
              pdfText(fmtInt(h.clicks)),
              pdfText(fmtPct(h.ctr)),
              pdfText(fmtMoney(h.cpc, h.currency || input.currency)),
              pdfText(fmtMoney(h.cpm, h.currency || input.currency)),
              pdfText(fmtInt(h.conversions)),
              pdfText(fmtMoney(h.cpa, h.currency || input.currency)),
              pdfText(verdictCell),
            ];
          }),
    didParseCell: (data) => {
      if (data.section !== "body" || hierarchyMeta.length === 0) return;
      const rowItem = hierarchyMeta[data.row.index];
      if (!rowItem) return;

      if (rowItem.level === "CAMPAIGN") {
        data.cell.styles.fillColor = [241, 245, 249];
        if (data.column.index === 0) data.cell.styles.fontStyle = "bold";
      } else if (rowItem.level === "ADSET") {
        data.cell.styles.fillColor = [238, 242, 255];
      } else {
        data.cell.styles.fillColor = [255, 255, 255];
      }

      if (data.column.index === 9 && rowItem.verdict) {
        data.cell.styles.fontStyle = "bold";
        if (rowItem.verdict === "ESCALAR") {
          data.cell.styles.textColor = [6, 95, 70];
        } else if (rowItem.verdict === "PAUSAR") {
          data.cell.styles.textColor = [159, 18, 57];
        } else {
          data.cell.styles.textColor = [30, 41, 59];
        }
      }
    },
  });

  y = getLastTableY(doc, y) + 6;

  // 7. Diagnóstico IA de Métricas (se exibido na tela)
  if (input.metricsDiagnosis) {
    const diag = input.metricsDiagnosis;
    y = drawSectionHeading(
      doc,
      `Diagnóstico IA de Métricas - ${diag.scope_label}`,
      y,
      [22, 78, 99]
    );

    const summaryText = pdfText(
      `Motor: ${diag.provider_used} · Gerado em ${new Date(diag.generated_at).toLocaleString("pt-BR")}\n\n${diag.summary}`
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.4,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [165, 243, 252],
        fillColor: [236, 254, 255],
      },
      body: [[summaryText]],
    });
    y = getLastTableY(doc, y) + 2;

    const fmtBullets = (items: string[], fallback: string) =>
      (items.length > 0 ? items : [fallback]).map((item) => `- ${pdfText(item)}`).join("\n");

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7,
        cellPadding: 2.2,
        textColor: [51, 65, 85],
        lineColor: [203, 213, 225],
        valign: "top",
      },
      headStyles: {
        fillColor: [207, 250, 254],
        textColor: [22, 78, 99],
        fontStyle: "bold",
      },
      head: [["Pontos Fortes", "Alertas", "Próximas Ações"]],
      body: [
        [
          fmtBullets(diag.highlights, "Sem destaques positivos relevantes ainda."),
          fmtBullets(diag.alerts, "Nenhum alerta crítico neste período."),
          fmtBullets(
            diag.next_actions,
            "Continue monitorando após atingir a amostra mínima."
          ),
        ],
      ],
    });
    y = getLastTableY(doc, y) + 6;
  }

  // 8. Consultor IA de Verba & Novos Ganchos Orgânicos (se exibido na tela)
  if (input.advisor) {
    const adv = input.advisor;
    y = drawSectionHeading(
      doc,
      `Consultor IA de Verba & Ganchos Orgânicos (${adv.provider_used})`,
      y,
      [49, 46, 129]
    );

    if (adv.budget_recommendations.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 7.2,
          cellPadding: 2.2,
          textColor: [30, 41, 59],
          lineColor: [199, 210, 254],
          valign: "top",
        },
        headStyles: {
          fillColor: [224, 231, 255],
          textColor: [49, 46, 129],
          fontStyle: "bold",
        },
        columnStyles: {
          0: { cellWidth: 24, fontStyle: "bold" },
          1: { cellWidth: 52, fontStyle: "bold" },
          2: { cellWidth: 110 },
        },
        head: [["Ação", "Realocação de Orçamento", "Justificativa"]],
        body: adv.budget_recommendations.map((rec) => [
          pdfText(rec.action),
          pdfText(rec.title),
          pdfText(rec.reason),
        ]),
      });
      y = getLastTableY(doc, y) + 3;
    }

    if (adv.creative_hooks.length > 0) {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 7.2,
          cellPadding: 2.2,
          textColor: [30, 41, 59],
          lineColor: [199, 210, 254],
          valign: "top",
        },
        headStyles: {
          fillColor: [237, 233, 254],
          textColor: [91, 33, 182],
          fontStyle: "bold",
        },
        columnStyles: {
          0: { cellWidth: 36, fontStyle: "bold" },
          1: { cellWidth: 54, fontStyle: "bold" },
          2: { cellWidth: 96 },
        },
        head: [["Ângulo", "Sugestão de Headline", "Gancho de Copy"]],
        body: adv.creative_hooks.map((hook) => [
          pdfText(hook.angle),
          pdfText(hook.headline_suggestion),
          pdfText(hook.hook_text),
        ]),
      });
      y = getLastTableY(doc, y) + 4;
    }
  }

  // Rodapé com paginação em todas as páginas
  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      pdfText(`PilotFlow · ${input.companyName}`),
      margin,
      pageHeight - 6
    );
    doc.text(
      `Página ${p} de ${totalPages}`,
      pageWidth - margin,
      pageHeight - 6,
      { align: "right" }
    );
  }

  return doc.output("blob");
}

let cachedLogoDataUrl: string | null = null;

async function loadPilotFlowLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  if (typeof window === "undefined" || typeof fetch !== "function") return null;
  try {
    const resp = await fetch("/logo-pilotflow.jpg");
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (dataUrl) cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return null;
  }
}

export async function generateAndDownloadCampaignReportPdf(
  input: CampaignReportPdfInput
): Promise<PdfDeliveryOutcome> {
  const logoDataUrl = input.logoDataUrl ?? (await loadPilotFlowLogoDataUrl());
  const blob = buildCampaignReportPdfBlob({ ...input, logoDataUrl });
  return deliverPdfBlob(blob, input.fileName);
}

function slugifyFilePart(raw: string): string {
  return String(raw || "relatorio")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "relatorio";
}

function drawExecutivePdfHeader(
  doc: jsPDF,
  opts: {
    logoDataUrl?: string | null;
    badgeText: string;
    companyName: string;
    metaLine: string;
    generatedAtLabel: string;
  }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const headerY = 10;
  const headerH = 26;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, headerY, contentWidth, headerH, 2.5, 2.5, "FD");

  const stripColors: [number, number, number][] = [
    [6, 182, 212],
    [59, 130, 246],
    [79, 70, 229],
    [124, 58, 237],
  ];
  const segW = contentWidth / stripColors.length;
  stripColors.forEach((rgb, idx) => {
    doc.setFillColor(...rgb);
    doc.rect(margin + idx * segW, headerY, segW, 1.5, "F");
  });

  const logoBoxX = margin + 3.5;
  const logoBoxY = headerY + 4.5;
  const logoBoxSize = 15;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 2.5, 2.5, "FD");

  if (opts.logoDataUrl) {
    try {
      const imgFormat = opts.logoDataUrl.startsWith("data:image/png")
        ? "PNG"
        : "JPEG";
      doc.addImage(
        opts.logoDataUrl,
        imgFormat,
        logoBoxX + 1.1,
        logoBoxY + 1.1,
        logoBoxSize - 2.2,
        logoBoxSize - 2.2
      );
    } catch {
      doc.setFillColor(79, 70, 229);
      doc.circle(
        logoBoxX + logoBoxSize / 2,
        logoBoxY + logoBoxSize / 2,
        4.5,
        "F"
      );
    }
  } else {
    doc.setFillColor(79, 70, 229);
    doc.circle(
      logoBoxX + logoBoxSize / 2,
      logoBoxY + logoBoxSize / 2,
      4.5,
      "F"
    );
  }

  const textX = logoBoxX + logoBoxSize + 4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Social PilotFlow SaaS", textX, headerY + 8.5);

  const badgeText = pdfText(opts.badgeText).toUpperCase();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  const badgeW = doc.getTextWidth(badgeText) + 6;
  const badgeX = pageWidth - margin - badgeW - 3;
  doc.setFillColor(224, 231, 255);
  doc.setDrawColor(165, 180, 252);
  doc.roundedRect(badgeX, headerY + 4.3, badgeW, 5.2, 2.2, 2.2, "FD");
  doc.setTextColor(67, 56, 202);
  doc.text(badgeText, badgeX + 3, headerY + 7.8);

  const prefixLabel = "Empresa ativa: ";
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(prefixLabel, textX, headerY + 13.8);
  const prefixWidth = doc.getTextWidth(prefixLabel);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(67, 56, 202);
  const maxCompanyWidth = contentWidth - (textX - margin) - prefixWidth - 4;
  const companyLine = doc.splitTextToSize(
    pdfText(opts.companyName),
    Math.max(30, maxCompanyWidth)
  )[0];
  doc.text(companyLine || "-", textX + prefixWidth, headerY + 13.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const metaWrapped = doc.splitTextToSize(
    pdfText(opts.metaLine),
    contentWidth - (textX - margin) - 42
  );
  doc.text(metaWrapped.slice(0, 2), textX, headerY + 18.6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    pdfText(`Gerado em ${opts.generatedAtLabel}`),
    pageWidth - margin - 3,
    headerY + 23.2,
    { align: "right" }
  );

  return headerY + headerH + 6;
}

function drawPageFooters(doc: jsPDF, companyName: string): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(pdfText(`PilotFlow · ${companyName}`), margin, pageHeight - 6);
    doc.text(
      `Página ${p} de ${totalPages}`,
      pageWidth - margin,
      pageHeight - 6,
      { align: "right" }
    );
  }
}

async function openPdfBlobInNewTab(
  blob: Blob,
  fileName: string,
  preOpenedWindow?: Window | null
): Promise<PdfDeliveryOutcome> {
  const blobUrl = URL.createObjectURL(blob);
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 180_000);

  if (preOpenedWindow && !preOpenedWindow.closed) {
    preOpenedWindow.location.href = blobUrl;
    return {
      status: "opened_viewer",
      message: "PDF aberto em nova aba.",
    };
  }

  const opened =
    typeof window !== "undefined" ? window.open(blobUrl, "_blank") : null;
  if (opened) {
    return {
      status: "opened_viewer",
      message: "PDF aberto em nova aba.",
    };
  }

  return deliverPdfBlob(blob, fileName);
}

export function buildMetricsDiagnosisPdfBlob(
  input: MetricsDiagnosisPdfInput
): Blob {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  const margin = 12;
  const { diagnosis } = input;
  const metaLine = [
    `Escopo: ${diagnosis.scope_label}`,
    input.accountLabel ? `Conta: ${input.accountLabel}` : null,
    input.windowLabel ? `Janela: ${input.windowLabel}` : null,
    `Motor: ${diagnosis.provider_used}`,
  ]
    .filter(Boolean)
    .join(" · ");

  let y = drawExecutivePdfHeader(doc, {
    logoDataUrl: input.logoDataUrl,
    badgeText: "DIAGNÓSTICO IA DE MÉTRICAS",
    companyName: input.companyName,
    metaLine,
    generatedAtLabel: new Date(diagnosis.generated_at).toLocaleString("pt-BR"),
  });

  if (diagnosis.fallback_notice) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 2.5,
        textColor: [146, 64, 14],
        lineColor: [252, 211, 77],
        fillColor: [255, 251, 235],
        fontStyle: "bold",
      },
      body: [[pdfText(diagnosis.fallback_notice)]],
    });
    y = getLastTableY(doc, y) + 4;
  }

  y = drawSectionHeading(doc, "Resumo Executivo", y, [22, 78, 99]);
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8.2,
      cellPadding: 3,
      textColor: [30, 41, 59],
      lineColor: [165, 243, 252],
      fillColor: [236, 254, 255],
    },
    body: [[pdfText(diagnosis.summary)]],
  });
  y = getLastTableY(doc, y) + 5;

  const sections: {
    title: string;
    items: string[];
    fallback: string;
    headFill: [number, number, number];
    headText: [number, number, number];
    lineColor: [number, number, number];
  }[] = [
    {
      title: "Pontos Fortes",
      items: diagnosis.highlights,
      fallback: "Sem destaques positivos relevantes ainda.",
      headFill: [209, 250, 229],
      headText: [6, 95, 70],
      lineColor: [167, 243, 208],
    },
    {
      title: "Alertas",
      items: diagnosis.alerts,
      fallback: "Nenhum alerta crítico neste período.",
      headFill: [254, 243, 199],
      headText: [146, 64, 14],
      lineColor: [253, 230, 138],
    },
    {
      title: "Próximas Ações",
      items: diagnosis.next_actions,
      fallback: "Continue monitorando após atingir a amostra mínima.",
      headFill: [224, 231, 255],
      headText: [49, 46, 129],
      lineColor: [199, 210, 254],
    },
  ];

  for (const sec of sections) {
    y = ensureSpace(doc, y, 22);
    const rows = (sec.items.length > 0 ? sec.items : [sec.fallback]).map(
      (item) => [`- ${pdfText(item)}`]
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.8,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: sec.lineColor,
      },
      headStyles: {
        fillColor: sec.headFill,
        textColor: sec.headText,
        fontStyle: "bold",
        fontSize: 8.2,
      },
      head: [[pdfText(sec.title)]],
      body: rows,
    });
    y = getLastTableY(doc, y) + 4;
  }

  drawPageFooters(doc, input.companyName);
  return doc.output("blob");
}

export function buildAdvisorReportPdfBlob(input: AdvisorReportPdfInput): Blob {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  const margin = 12;
  const { advisor } = input;
  const metaLine = `Conta: ${input.accountLabel || "Todas as Contas"} · Motor: ${advisor.provider_used}`;

  let y = drawExecutivePdfHeader(doc, {
    logoDataUrl: input.logoDataUrl,
    badgeText: "CONSULTOR IA · VERBA & COPY",
    companyName: input.companyName,
    metaLine,
    generatedAtLabel: new Date(advisor.generated_at).toLocaleString("pt-BR"),
  });

  if (advisor.fallback_notice) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 2.5,
        textColor: [146, 64, 14],
        lineColor: [252, 211, 77],
        fillColor: [255, 251, 235],
        fontStyle: "bold",
      },
      body: [[pdfText(advisor.fallback_notice)]],
    });
    y = getLastTableY(doc, y) + 4;
  }

  if (advisor.budget_recommendations.length > 0) {
    y = drawSectionHeading(doc, "Realocação de Orçamento", y, [49, 46, 129]);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.6,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [199, 210, 254],
        valign: "top",
      },
      headStyles: {
        fillColor: [224, 231, 255],
        textColor: [49, 46, 129],
        fontStyle: "bold",
      },
      columnStyles: {
        0: { cellWidth: 24, fontStyle: "bold" },
        1: { cellWidth: 54, fontStyle: "bold" },
        2: { cellWidth: 108 },
      },
      head: [["Ação", "Recomendação", "Justificativa"]],
      body: advisor.budget_recommendations.map((rec) => [
        pdfText(rec.action),
        pdfText(rec.title),
        pdfText(rec.reason),
      ]),
      didParseCell: (data) => {
        if (data.section !== "body" || data.column.index !== 0) return;
        const val = String(data.cell.raw || "").toUpperCase();
        if (val === "ESCALAR") {
          data.cell.styles.textColor = [6, 95, 70];
        } else if (val === "PAUSAR") {
          data.cell.styles.textColor = [159, 18, 57];
        } else {
          data.cell.styles.textColor = [49, 46, 129];
        }
      },
    });
    y = getLastTableY(doc, y) + 5;
  }

  if (advisor.creative_hooks.length > 0) {
    y = drawSectionHeading(
      doc,
      "Novos Ganchos de Copy (Estúdio Manual)",
      y,
      [91, 33, 182]
    );
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.6,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [221, 214, 254],
        valign: "top",
      },
      headStyles: {
        fillColor: [237, 233, 254],
        textColor: [91, 33, 182],
        fontStyle: "bold",
      },
      columnStyles: {
        0: { cellWidth: 36, fontStyle: "bold" },
        1: { cellWidth: 54, fontStyle: "bold" },
        2: { cellWidth: 96 },
      },
      head: [["Ângulo", "Sugestão de Headline", "Gancho de Copy"]],
      body: advisor.creative_hooks.map((hook) => [
        pdfText(hook.angle),
        pdfText(hook.headline_suggestion),
        pdfText(hook.hook_text),
      ]),
    });
    y = getLastTableY(doc, y) + 4;
  }

  if (
    advisor.budget_recommendations.length === 0 &&
    advisor.creative_hooks.length === 0
  ) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 3,
        textColor: [71, 85, 105],
        lineColor: [226, 232, 240],
        fillColor: [248, 250, 252],
      },
      body: [
        [
          pdfText(
            "Nenhuma recomendação ou gancho disponível neste relatório."
          ),
        ],
      ],
    });
  }

  drawPageFooters(doc, input.companyName);
  return doc.output("blob");
}

export async function openMetricsDiagnosisPdf(
  input: MetricsDiagnosisPdfInput,
  preOpenedWindow?: Window | null
): Promise<PdfDeliveryOutcome> {
  const logoDataUrl = input.logoDataUrl ?? (await loadPilotFlowLogoDataUrl());
  const blob = buildMetricsDiagnosisPdfBlob({ ...input, logoDataUrl });
  const datePart = new Date(input.diagnosis.generated_at)
    .toISOString()
    .slice(0, 10);
  const fileName = `diagnostico-ia-${slugifyFilePart(input.diagnosis.scope_label)}-${datePart}.pdf`;
  return openPdfBlobInNewTab(blob, fileName, preOpenedWindow);
}

export async function openAdvisorReportPdf(
  input: AdvisorReportPdfInput,
  preOpenedWindow?: Window | null
): Promise<PdfDeliveryOutcome> {
  const logoDataUrl = input.logoDataUrl ?? (await loadPilotFlowLogoDataUrl());
  const blob = buildAdvisorReportPdfBlob({ ...input, logoDataUrl });
  const datePart = new Date(input.advisor.generated_at)
    .toISOString()
    .slice(0, 10);
  const fileName = `consultor-ia-${slugifyFilePart(input.companyName)}-${datePart}.pdf`;
  return openPdfBlobInNewTab(blob, fileName, preOpenedWindow);
}
