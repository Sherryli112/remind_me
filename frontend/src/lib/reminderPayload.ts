/** 表單上跟時間有關、用來判斷「有沒有改過」的欄位（FormState 的子集） */
export type TimeFormFields = {
  scheduleType: string;
  oneTimeAt: string;
  endAt: string;
};

/**
 * 編輯提醒時，表單上沒動過的時間欄位不送，讓雲端／本機沿用目前存的值（兩邊都是 `dto ?? current` 合併）。
 * 表單只有分鐘精度，但單次提醒按「稍後」會把 oneTimeAt 移到「現在 + 秒數」（帶秒與毫秒）；
 * 原樣送回會被當成改了時間：提早最多 59 秒、或落在觸發視窗外永遠不響，也會蓋掉編輯期間在彈窗按的延後。
 * snapshot 是打開編輯時的表單；沒有 snapshot（重新整理後還原的草稿）就全部照送。
 */
export function omitUnchangedTimeFields<T extends object>(
  payload: T,
  form: TimeFormFields,
  snapshot: TimeFormFields | null,
): T {
  if (!snapshot) return payload;
  const next = { ...payload } as Record<string, unknown>;
  if (form.scheduleType === snapshot.scheduleType && form.oneTimeAt === snapshot.oneTimeAt) {
    delete next.oneTimeAt;
  }
  if (form.endAt === snapshot.endAt) {
    delete next.endAt;
  }
  return next as T;
}
