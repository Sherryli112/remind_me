import {
  REMINDER_NOT_FOUND_TEXT,
  reminderSaveCancelledText,
  reminderSaveErrorText,
  reminderSaveNetworkErrorText,
} from './reminderSaveError';

describe('reminderSaveErrorText', () => {
  it('404 沿用「可能已在其他裝置上刪除」的文字', () => {
    expect(REMINDER_NOT_FOUND_TEXT).toBe(
      '找不到這則提醒或所選的群組，可能已在其他裝置上刪除，已重新載入清單。',
    );
    expect(reminderSaveErrorText(404, { message: 'Not Found' }, true)).toBe(REMINDER_NOT_FOUND_TEXT);
  });

  it('成功回 null', () => {
    expect(reminderSaveErrorText(200, {}, true)).toBeNull();
    expect(reminderSaveErrorText(201, {}, false)).toBeNull();
  });

  it('後端的字串訊息直接顯示', () => {
    expect(reminderSaveErrorText(400, { message: '單次提醒必須提供 oneTimeAt' }, false)).toBe(
      '單次提醒必須提供 oneTimeAt',
    );
  });

  it('沒有字串訊息時用預設文字', () => {
    expect(reminderSaveErrorText(400, { message: ['a', 'b'] }, true)).toBe('更新提醒失敗，請檢查欄位');
    expect(reminderSaveErrorText(500, null, false)).toBe('建立提醒失敗，請檢查欄位');
  });
});

describe('其他儲存失敗文字', () => {
  it('連不上後端', () => {
    expect(reminderSaveNetworkErrorText(true)).toBe('更新提醒失敗，請確認後端狀態。');
    expect(reminderSaveNetworkErrorText(false)).toBe('建立提醒失敗，請確認後端狀態。');
  });

  it('短月份確認按取消', () => {
    expect(reminderSaveCancelledText(true)).toBe('已取消更新提醒');
    expect(reminderSaveCancelledText(false)).toBe('已取消建立提醒');
  });
});
