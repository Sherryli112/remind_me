/**
 * 新增／編輯提醒儲存失敗時，顯示在編輯彈窗內的文字。
 * 彈窗開著時頁面上的訊息會被擋住，所以失敗訊息一律放在彈窗裡，彈窗不關、內容保留。
 */

// 雲端版資料可能在別台裝置被刪掉：後端對「提醒本身不存在」或「groupId 不屬於自己／不存在」都回 404
export const REMINDER_NOT_FOUND_TEXT =
  '找不到這則提醒或所選的群組，可能已在其他裝置上刪除，已重新載入清單。';

function verb(isEditing: boolean) {
  return isEditing ? '更新' : '建立';
}

/** 2xx 回 null；404 回 REMINDER_NOT_FOUND_TEXT；其他：後端的 message 是字串就用它，否則用預設文字 */
export function reminderSaveErrorText(status: number, data: unknown, isEditing: boolean): string | null {
  if (status >= 200 && status < 300) return null;
  if (status === 404) return REMINDER_NOT_FOUND_TEXT;
  if (
    typeof data === 'object' &&
    data !== null &&
    'message' in data &&
    typeof (data as { message: unknown }).message === 'string'
  ) {
    return (data as { message: string }).message;
  }
  return `${verb(isEditing)}提醒失敗，請檢查欄位`;
}

export function reminderSaveNetworkErrorText(isEditing: boolean): string {
  return `${verb(isEditing)}提醒失敗，請確認後端狀態。`;
}

export function reminderSaveCancelledText(isEditing: boolean): string {
  return `已取消${verb(isEditing)}提醒`;
}
