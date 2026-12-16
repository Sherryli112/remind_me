/** 點擊來自列內的哪種按鈕：'edit' 是標題的編輯按鈕，'other' 是啟用、刪除、拖曳把手；null 是列的空白處。 */
export type RowClickSource = 'edit' | 'other' | null;

/**
 * 提醒列被點擊時要不要開啟編輯彈窗。點列的空白處或標題（編輯按鈕）開啟；
 * 鍵盤使用者 Tab 到標題按 Enter / Space，瀏覽器也是送出這個按鈕的點擊。
 * 列內其他按鈕只做自己的事，不開編輯。
 */
export function rowClickOpensEditor(source: RowClickSource): boolean {
  return source !== 'other';
}
