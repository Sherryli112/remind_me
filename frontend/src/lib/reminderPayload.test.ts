import { omitUnchangedTimeFields } from './reminderPayload';

/**
 * 單次提醒按「稍後」會把 oneTimeAt 移到「現在 + 秒數」（帶秒與毫秒），表單只有分鐘精度。
 * 編輯時把沒動過的時間送回去，會被後端當成改了時間：提早最多 59 秒，或落在觸發視窗外永遠不響。
 */
describe('omitUnchangedTimeFields', () => {
  const snapshot = { scheduleType: 'one_time', oneTimeAt: '2026-05-20T10:05', endAt: '' };
  const payload = {
    title: '改錯字',
    scheduleType: 'one_time',
    oneTimeAt: '2026-05-20T02:05:00.000Z',
    endAt: null,
  };

  it('編輯時沒動過的 oneTimeAt、endAt 不送（後端沿用目前的值，包含延後後的時間）', () => {
    const result = omitUnchangedTimeFields(payload, { ...snapshot }, snapshot);
    expect(result).toEqual({ title: '改錯字', scheduleType: 'one_time' });
    expect('oneTimeAt' in result).toBe(false);
    expect('endAt' in result).toBe(false);
  });

  it('改了單次時間 → oneTimeAt 照送', () => {
    const result = omitUnchangedTimeFields(payload, { ...snapshot, oneTimeAt: '2026-05-20T11:00' }, snapshot);
    expect(result.oneTimeAt).toBe('2026-05-20T02:05:00.000Z');
  });

  it('從重複改成單次 → oneTimeAt 照送', () => {
    const recurring = { ...snapshot, scheduleType: 'recurring' };
    const result = omitUnchangedTimeFields(payload, { ...snapshot }, recurring);
    expect(result.oneTimeAt).toBe('2026-05-20T02:05:00.000Z');
  });

  it('改了或清掉結束時間 → endAt 照送', () => {
    const withEnd = { ...snapshot, endAt: '2026-12-31T00:00' };
    expect('endAt' in omitUnchangedTimeFields(payload, { ...snapshot }, withEnd)).toBe(true);
    const changed = omitUnchangedTimeFields(
      { ...payload, endAt: '2026-12-30T16:00:00.000Z' },
      { ...snapshot, endAt: '2026-12-31T00:00' },
      snapshot,
    );
    expect(changed.endAt).toBe('2026-12-30T16:00:00.000Z');
  });

  it('沒有 snapshot（重新整理後還原的草稿）→ 全部照送', () => {
    expect(omitUnchangedTimeFields(payload, { ...snapshot }, null)).toEqual(payload);
  });

  it('不改動傳入的 payload', () => {
    const input = { ...payload };
    omitUnchangedTimeFields(input, { ...snapshot }, snapshot);
    expect(input).toEqual(payload);
  });
});
