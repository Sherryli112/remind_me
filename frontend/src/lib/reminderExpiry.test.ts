import { isOneTimeExpired, MAX_TIMER_MS, msUntilNextExpiry } from './reminderExpiry';

const T = Date.parse('2026-12-16T06:30:00.000Z');
const oneTime = (ms: number) => ({ scheduleType: 'one_time' as const, oneTimeAt: new Date(ms).toISOString() });
const recurring = { scheduleType: 'recurring' as const, oneTimeAt: null };

describe('isOneTimeExpired', () => {
  it('單次提醒的時間已過 → 已過期', () => {
    expect(isOneTimeExpired(oneTime(T), T + 1)).toBe(true);
  });

  it('剛好在提醒時間 → 還不算過期', () => {
    expect(isOneTimeExpired(oneTime(T), T)).toBe(false);
  });

  it('重複提醒、沒有時間、時間格式壞掉 → 不算過期', () => {
    expect(isOneTimeExpired(recurring, T)).toBe(false);
    expect(isOneTimeExpired({ scheduleType: 'one_time', oneTimeAt: null }, T)).toBe(false);
    expect(isOneTimeExpired({ scheduleType: 'one_time', oneTimeAt: 'not-a-date' }, T)).toBe(false);
  });
});

describe('msUntilNextExpiry', () => {
  it('回傳最近一則還沒過期的單次提醒，到變成「已過期」那一刻的毫秒數（提醒時間再多 1ms）', () => {
    expect(msUntilNextExpiry([oneTime(T + 5000), recurring, oneTime(T + 2000)], T)).toBe(2001);
  });

  it('本機時鐘比雲端慢：雲端已經通知到期、本機時間還差 1.6 秒 → 1601ms 後要再畫一次', () => {
    expect(msUntilNextExpiry([oneTime(T)], T - 1600)).toBe(1601);
  });

  it('已過期的不算；剛好在提醒時間的還沒過期 → 1ms 後', () => {
    expect(msUntilNextExpiry([oneTime(T - 1000), oneTime(T)], T)).toBe(1);
  });

  it('沒有還沒過期的單次提醒 → null（不用排計時器）', () => {
    expect(msUntilNextExpiry([oneTime(T - 1000), recurring], T)).toBeNull();
    expect(msUntilNextExpiry([], T)).toBeNull();
  });

  it('超過 setTimeout 的上限（約 24.8 天）時回傳上限，避免計時器溢位後立刻觸發', () => {
    expect(MAX_TIMER_MS).toBe(2 ** 31 - 1);
    expect(msUntilNextExpiry([oneTime(T + 30 * 24 * 3600 * 1000)], T)).toBe(MAX_TIMER_MS);
  });
});
