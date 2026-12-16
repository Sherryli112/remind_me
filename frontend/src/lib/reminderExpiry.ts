/** setTimeout 的延遲上限（2^31 - 1 毫秒，約 24.8 天）；超過會溢位，計時器立刻觸發。 */
export const MAX_TIMER_MS = 2 ** 31 - 1;

type ExpiryInput = { scheduleType: 'one_time' | 'recurring'; oneTimeAt: string | null };

function oneTimeTarget(reminder: ExpiryInput): number | null {
  if (reminder.scheduleType !== 'one_time' || !reminder.oneTimeAt) return null;
  const target = new Date(reminder.oneTimeAt).getTime();
  return Number.isNaN(target) ? null : target;
}

/** 單次提醒的時間已經過了（嚴格大於提醒時間才算）。重複提醒不會過期。 */
export function isOneTimeExpired(reminder: ExpiryInput, nowMs: number): boolean {
  const target = oneTimeTarget(reminder);
  return target !== null && target < nowMs;
}

/**
 * 到最近一則「還沒過期」的單次提醒變成已過期，還要幾毫秒；沒有就回傳 null。
 * 列表的「已過期」是畫面重繪時用本機時間算的，到了提醒時間要有東西觸發重繪，
 * 這裡算出計時器該設多久。上限是 MAX_TIMER_MS，太遠的提醒到時再重新計算。
 */
export function msUntilNextExpiry(reminders: ExpiryInput[], nowMs: number): number | null {
  let next: number | null = null;
  for (const reminder of reminders) {
    const target = oneTimeTarget(reminder);
    if (target === null || target < nowMs) continue;
    const delay = target - nowMs + 1;
    if (next === null || delay < next) next = delay;
  }
  return next === null ? null : Math.min(next, MAX_TIMER_MS);
}
