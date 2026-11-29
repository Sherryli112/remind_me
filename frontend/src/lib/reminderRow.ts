/**
 * 提醒列被點擊或按鍵時要不要開啟編輯彈窗。
 * key 為 null 代表滑鼠點擊；fromInnerControl 代表事件來自列內的按鈕（啟用、刪除、拖曳把手），
 * 這時只讓那個按鈕自己動作，不開編輯。列本身照 role="button" 的慣例，Enter 與 Space 都開啟。
 */
export function rowActivationOpensEditor(key: string | null, fromInnerControl: boolean): boolean {
  if (fromInnerControl) return false;
  return key === null || key === 'Enter' || key === ' ';
}
