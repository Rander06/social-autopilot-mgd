export const META_SCHEDULE_FUTURE_BUFFER_MS = 60_000;

/**
 * A Meta bloqueia permanentemente a alteração de `start_time` em um Conjunto de Anúncios
 * depois que a data/hora de início já foi atingida (mesmo que o conjunto esteja PAUSADO).
 * Só é possível alterar `start_time` se o início atual ainda estiver no futuro.
 */
export function canEditMetaAdSetStartTime(
  existingStartTime: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!existingStartTime || typeof existingStartTime !== "string") {
    return false;
  }
  const parsedMs = new Date(existingStartTime).getTime();
  if (!Number.isFinite(parsedMs)) {
    return false;
  }
  return parsedMs > nowMs + META_SCHEDULE_FUTURE_BUFFER_MS;
}

export function isStartTimeDifferent(
  prevIso: string | null | undefined,
  nextIso: string | null | undefined
): boolean {
  if (!nextIso || typeof nextIso !== "string") {
    return false;
  }
  const nextMs = new Date(nextIso).getTime();
  if (!Number.isFinite(nextMs)) {
    return false;
  }
  if (!prevIso || typeof prevIso !== "string") {
    return true;
  }
  const prevMs = new Date(prevIso).getTime();
  if (!Number.isFinite(prevMs)) {
    return true;
  }
  return Math.abs(nextMs - prevMs) > META_SCHEDULE_FUTURE_BUFFER_MS;
}
