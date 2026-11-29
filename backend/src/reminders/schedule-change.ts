/**
 * 判斷一次更新有沒有改到「何時觸發」：只有這些欄位變了，才需要清掉延後狀態與 fireCount。
 * 只改標題、內容、群組、自動關閉、稍後提醒秒數時保留原狀態，否則延後中的單次提醒改個錯字就永遠不會再響。
 * 本機版 `src-tauri/src/local_api.rs` 的 `schedule_changed` 用同一套規則，兩邊要一起改。
 */
export type ScheduleRuleSnapshot = {
  ruleMode: string;
  monthDay?: number | null;
  weekDays?: number[] | null;
  timeOfDay?: string | null;
  intervalMinutes?: number | null;
  activeFrom?: string | null;
  activeUntil?: string | null;
};

export type ScheduleSnapshot = {
  scheduleType: string;
  oneTimeAt: Date | null;
  endAt: Date | null;
  maxOccurrences: number | null;
  recurrenceRules: ScheduleRuleSnapshot[];
};

function sameInstant(a: Date | null, b: Date | null): boolean {
  if (a === null || b === null) return a === b;
  return a.getTime() === b.getTime();
}

/** null / undefined / 省略 / 空陣列視為相同，weekDays 不看順序 */
function normalizeRule(rule: ScheduleRuleSnapshot) {
  return {
    ruleMode: rule.ruleMode,
    monthDay: rule.monthDay ?? null,
    weekDays: [...(rule.weekDays ?? [])].sort((a, b) => a - b),
    timeOfDay: rule.timeOfDay ?? null,
    intervalMinutes: rule.intervalMinutes ?? null,
    activeFrom: rule.activeFrom ?? null,
    activeUntil: rule.activeUntil ?? null,
  };
}

export function scheduleChanged(
  before: ScheduleSnapshot,
  after: ScheduleSnapshot,
): boolean {
  if (before.scheduleType !== after.scheduleType) return true;
  if (!sameInstant(before.oneTimeAt, after.oneTimeAt)) return true;
  if (!sameInstant(before.endAt, after.endAt)) return true;
  if (before.maxOccurrences !== after.maxOccurrences) return true;
  if (before.recurrenceRules.length !== after.recurrenceRules.length)
    return true;
  return before.recurrenceRules.some(
    (rule, i) =>
      JSON.stringify(normalizeRule(rule)) !==
      JSON.stringify(normalizeRule(after.recurrenceRules[i])),
  );
}
