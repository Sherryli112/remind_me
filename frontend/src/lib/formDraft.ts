/**
 * 編輯中的提醒表單草稿（存在 sessionStorage，重新整理後還原回編輯彈窗）。
 * snapshot 是打開編輯時的表單，用來判斷「有沒有改過」（關閉要不要確認），
 * 以及送出時哪些時間欄位沒動過可以不送；所以要跟草稿一起存，還原後才不會遺失。
 */
export type FormDraft<F> = {
  form: F;
  editingId: string | null;
  selectedGroupId: string | null;
  snapshot: F | null;
};

export function serializeFormDraft<F>(draft: FormDraft<F>): string {
  return JSON.stringify(draft);
}

/** 沒有草稿或草稿壞掉回傳 null；舊版草稿沒有 snapshot，就當作 null。 */
export function parseFormDraft<F>(raw: string | null): FormDraft<F> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FormDraft<F>> | null;
    if (!parsed?.form) return null;
    return {
      form: parsed.form,
      editingId: parsed.editingId ?? null,
      selectedGroupId: parsed.selectedGroupId ?? null,
      snapshot: parsed.snapshot ?? null,
    };
  } catch {
    return null;
  }
}

/** 沒有快照（不在編輯）不算改動；有快照就比對內容。 */
export function isFormDirty<F>(form: F, snapshot: F | null): boolean {
  return snapshot !== null && JSON.stringify(form) !== JSON.stringify(snapshot);
}
