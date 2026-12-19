export interface ExtraStorageBillingInput {
  extraStorageMb: number;
  previousExtraStorageMb?: number;
  pricePerGbBrl: number;
  expiresAt?: string | null;
  now?: Date;
}

export interface ExtraStorageBillingResult {
  extraMonthlyBrl: number;
  daysUntilDue: number;
  isProrated: boolean;
  proratedDays: number;
  proratedFirstMonthBrl: number;
  deltaExtraMb: number;
  proratedDeltaBrl: number;
}

function toLocalDateUtcMidnightMs(value: Date | string): number | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (
        Number.isInteger(year) &&
        Number.isInteger(month) &&
        Number.isInteger(day) &&
        month >= 1 &&
        month <= 12 &&
        day >= 1 &&
        day <= 31
      ) {
        return Date.UTC(year, month - 1, day);
      }
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  if (Number.isNaN(value.getTime())) return null;
  return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
}

/**
 * Calcula o valor mensal e o valor proporcional (pro-rata, base 30 dias)
 * do 1º mês para contratação de espaço extra em nuvem (GB decimal = 1000 MB).
 */
export function calculateExtraStorageBilling(
  input: ExtraStorageBillingInput
): ExtraStorageBillingResult {
  const extraStorageMb = Math.max(
    0,
    Math.round(Number(input.extraStorageMb) || 0)
  );
  const pricePerGbBrl = Math.max(0, Number(input.pricePerGbBrl) || 0);
  const extraMonthlyBrl =
    extraStorageMb > 0
      ? Number(((extraStorageMb / 1000) * pricePerGbBrl).toFixed(2))
      : 0;

  const hasPrevious = input.previousExtraStorageMb !== undefined;
  const previousMb = hasPrevious
    ? Math.max(0, Math.round(Number(input.previousExtraStorageMb) || 0))
    : 0;
  const deltaExtraMb = hasPrevious
    ? Math.max(0, extraStorageMb - previousMb)
    : extraStorageMb;
  const deltaMonthlyBrl =
    deltaExtraMb > 0
      ? Number(((deltaExtraMb / 1000) * pricePerGbBrl).toFixed(2))
      : 0;

  const nowMs = toLocalDateUtcMidnightMs(input.now ?? new Date());
  const dueMs = input.expiresAt ? toLocalDateUtcMidnightMs(input.expiresAt) : null;
  const daysUntilDue =
    nowMs !== null && dueMs !== null
      ? Math.round((dueMs - nowMs) / 86_400_000)
      : 0;

  const isProrated = daysUntilDue >= 1 && daysUntilDue < 30;
  const proratedDays = isProrated ? daysUntilDue : daysUntilDue >= 30 ? 30 : 0;
  const proratedFirstMonthBrl = isProrated
    ? Number(((extraMonthlyBrl / 30) * daysUntilDue).toFixed(2))
    : extraMonthlyBrl;
  const proratedDeltaBrl = isProrated
    ? Number(((deltaMonthlyBrl / 30) * daysUntilDue).toFixed(2))
    : deltaMonthlyBrl;

  return {
    extraMonthlyBrl,
    daysUntilDue,
    isProrated,
    proratedDays,
    proratedFirstMonthBrl,
    deltaExtraMb,
    proratedDeltaBrl,
  };
}
