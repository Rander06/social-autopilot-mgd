export const LEARNING_PHASE_HOURS = 48;

export interface DailyPointLike {
  date: string;
  spend: number;
  conversions: number;
}

export interface DecisionSnapshotLike {
  spend?: number;
  clicks?: number;
  conversions?: number;
  cpa?: number | null;
  roas?: number | null;
  frequency?: number;
  ctr?: number;
  creative_fatigue?: boolean;
  windows?: {
    "4d"?: { ctr: number };
    "7d"?: { ctr: number };
  };
  daily?: DailyPointLike[];
}

export interface DecisionAccountGoalsLike {
  cpa_maximo: number;
  roas_minimo: number;
  amostra_minima_cliques: number;
}

export function getSaoPauloDateIso(nowMs = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(nowMs));
}

export function extractDailyTotalsForDate(
  daily?: DailyPointLike[] | null,
  dateIso = getSaoPauloDateIso()
): { spend: number; conversions: number } {
  if (!Array.isArray(daily) || daily.length === 0) {
    return { spend: 0, conversions: 0 };
  }
  let spend = 0;
  let conversions = 0;
  for (const pt of daily) {
    if (pt?.date === dateIso) {
      spend += Number(pt.spend || 0);
      conversions += Number(pt.conversions || 0);
    }
  }
  return {
    spend: Number(spend.toFixed(2)),
    conversions,
  };
}

/**
 * Avalia desempenho de anúncio/conjunto/campanha aplicando:
 * - Stop-Loss ANTES das 48h (trava +75% diária da Meta se 0 conversões hoje;
 *   >= 2x CPA sem conversão; >= 3x CPA com CPA > 1,5x teto);
 * - Proteção de aprendizado de 48h mantida para ESCALAR, amostra por cliques e fadiga.
 */
export function evaluateAdDecision(params: {
  snapshot: DecisionSnapshotLike;
  account: DecisionAccountGoalsLike;
  campaignCreatedAt: string;
  dailyBudgetReais?: number | null;
  nowMs?: number;
}): {
  verdict: "ESCALAR" | "MANTER" | "PAUSAR";
  reason: string;
  creativeFatigue: boolean;
} {
  const nowMs = params.nowMs ?? Date.now();
  const createdMs = new Date(params.campaignCreatedAt).getTime();
  const hoursRunning = Number.isFinite(createdMs)
    ? Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60))
    : LEARNING_PHASE_HOURS;

  const spend = Number(params.snapshot.spend || 0);
  const clicks = Number(params.snapshot.clicks || 0);
  const conversions = Number(params.snapshot.conversions || 0);
  const cpa = params.snapshot.cpa ?? null;
  const roas = params.snapshot.roas ?? null;
  const frequency = Number(params.snapshot.frequency || 0);
  const ctr = Number(params.snapshot.ctr || 0);
  const w4 = params.snapshot.windows?.["4d"];
  const w7 = params.snapshot.windows?.["7d"];
  const ctrDropped = Boolean(
    w4 && w7 && w7.ctr > 0 && w4.ctr < w7.ctr * 0.75
  );
  const creativeFatigue =
    Boolean(params.snapshot.creative_fatigue) ||
    (frequency >= 2.8 && (ctr < 0.8 || ctrDropped));

  const cpaMax = Number(params.account.cpa_maximo || 35);
  const roasMin = Number(params.account.roas_minimo || 2);
  const minClicks = Number(params.account.amostra_minima_cliques || 50);

  const hasGoodCpa = cpa !== null && cpa <= cpaMax;
  const hasGoodRoas = roas !== null && roas >= roasMin;

  // 1. Trava do excedente diário (+75% da Meta): só corta se houver 0 conversões hoje
  const budgetReais = Number(params.dailyBudgetReais || 0);
  if (budgetReais > 0) {
    const todayIso = getSaoPauloDateIso(nowMs);
    const today = extractDailyTotalsForDate(params.snapshot.daily, todayIso);
    if (today.spend >= budgetReais && today.conversions === 0) {
      return {
        verdict: "PAUSAR",
        reason: `Stop-Loss diário: gasto de hoje (${today.spend.toFixed(
          2
        )}) atingiu 100% do orçamento diário (${budgetReais.toFixed(
          2
        )}) sem nenhuma conversão hoje (cortando excedente de até +75% da Meta).`,
        creativeFatigue,
      };
    }
  }

  // 2. Stop-Loss de emergência antes ou depois das 48h: >= 2x CPA com 0 conversões
  if (spend >= cpaMax * 2 && conversions === 0) {
    return {
      verdict: "PAUSAR",
      reason: `Stop-Loss${
        hoursRunning < LEARNING_PHASE_HOURS ? " (antes de 48h)" : ""
      }: gasto acumulado (${spend.toFixed(
        2
      )}) atingiu 2× o CPA máximo (${cpaMax.toFixed(
        2
      )}) sem nenhuma conversão registrada.`,
      creativeFatigue,
    };
  }

  // 3. Stop-Loss de emergência antes ou depois das 48h: >= 3x CPA com CPA > 1,5x teto
  if (
    spend >= cpaMax * 3 &&
    cpa !== null &&
    cpa > cpaMax * 1.5 &&
    !hasGoodRoas
  ) {
    return {
      verdict: "PAUSAR",
      reason: `Stop-Loss${
        hoursRunning < LEARNING_PHASE_HOURS ? " (antes de 48h)" : ""
      }: gasto acumulado (${spend.toFixed(
        2
      )}) atingiu ≥ 3× o CPA máximo (${cpaMax.toFixed(
        2
      )}) com CPA atual (${cpa.toFixed(2)}) acima de 1,5× o teto definido (${(
        cpaMax * 1.5
      ).toFixed(2)}).`,
      creativeFatigue,
    };
  }

  // 4. Carência de 48h preservada para ESCALAR, amostra por cliques e fadiga
  if (hoursRunning < LEARNING_PHASE_HOURS) {
    return {
      verdict: "MANTER",
      reason: `Em fase inicial de aprendizado (${Math.max(
        1,
        Math.floor(hoursRunning)
      )}h de ${LEARNING_PHASE_HOURS}h mínimas). Stop-Loss de emergência ativo; aguardando estabilização antes de escalar.`,
      creativeFatigue,
    };
  }

  if (
    clicks >= minClicks &&
    cpa !== null &&
    cpa > cpaMax * 1.5 &&
    !hasGoodRoas
  ) {
    return {
      verdict: "PAUSAR",
      reason: `Após ${clicks} cliques, o CPA atual (${cpa.toFixed(
        2
      )}) superou em mais de 50% o teto definido (${cpaMax.toFixed(2)}).`,
      creativeFatigue,
    };
  }

  if (clicks >= minClicks && (hasGoodCpa || hasGoodRoas) && !creativeFatigue) {
    return {
      verdict: "ESCALAR",
      reason: `Desempenho validado com ${clicks} cliques e ${conversions} conversões (${
        hasGoodCpa ? `CPA ${cpa?.toFixed(2)} ≤ ${cpaMax.toFixed(2)}` : ""
      }${hasGoodCpa && hasGoodRoas ? " • " : ""}${
        hasGoodRoas ? `ROAS ${roas?.toFixed(2)} ≥ ${roasMin.toFixed(2)}` : ""
      }). Recomenda-se aumentar orçamento em +20%.`,
      creativeFatigue,
    };
  }

  if (creativeFatigue) {
    return {
      verdict: "MANTER",
      reason: `Fadiga criativa detectada (Frequência ${frequency.toFixed(
        2
      )} e CTR ${ctr.toFixed(
        2
      )}%). Prepare um novo criativo/gancho para substituir em breve.`,
      creativeFatigue: true,
    };
  }

  return {
    verdict: "MANTER",
    reason: `Amostra em coleta (${clicks}/${minClicks} cliques • gasto ${spend.toFixed(
      2
    )}). Continue monitorando antes de escalar ou pausar.`,
    creativeFatigue: false,
  };
}
