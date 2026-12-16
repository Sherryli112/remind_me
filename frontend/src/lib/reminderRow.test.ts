import { rowClickOpensEditor } from './reminderRow';

describe('rowClickOpensEditor', () => {
  it('點列的空白處開啟', () => {
    expect(rowClickOpensEditor(null)).toBe(true);
  });

  it('點標題（編輯按鈕）開啟；鍵盤 Tab 到標題按 Enter / Space 也是觸發它的點擊', () => {
    expect(rowClickOpensEditor('edit')).toBe(true);
  });

  it('點列內其他按鈕（啟用、刪除、拖曳把手）不開，只讓那個按鈕自己動作', () => {
    expect(rowClickOpensEditor('other')).toBe(false);
  });
});
