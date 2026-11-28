import {
  loginConfirmText,
  logoutConfirmText,
  moveToCloudWarningLines,
  moveToCloudButtonLabel,
  moveToCloudInvalidText,
  moveToCloudDoneText,
  MOVE_TO_CLOUD_SESSION_LOST_TEXT,
  sessionExpiredTitle,
} from './modeText';

describe('登入 / 登出確認對話框文字', () => {
  it('登入前提示本機提醒數量、會保留、不合併', () => {
    expect(loginConfirmText(3)).toBe('登入後會顯示雲端帳號的提醒；這台電腦上的 3 則本機提醒會保留，登出後回來。');
    expect(loginConfirmText(0)).toBe('登入後會顯示雲端帳號的提醒。');
  });

  it('桌面 App 登出會說明回到本機提醒；網頁版只確認 email', () => {
    expect(logoutConfirmText('a@b.com', true)).toContain('回到這台電腦上的本機提醒');
    expect(logoutConfirmText('a@b.com', false)).toBe('確定要登出 a@b.com 嗎？');
  });
});

describe('搬到雲端文字', () => {
  const base = { email: 'a@b.com', cloudReminders: 5, cloudGroups: 1, localReminders: 18, localGroups: 2, accountTimeZone: 'Asia/Taipei', localTimeZone: 'Asia/Taipei' };

  it('警告行（雲端有資料）', () => {
    expect(moveToCloudWarningLines(base)).toEqual([
      '刪除雲端帳號 a@b.com 目前的 5 則提醒、1 個群組（包含在手機上建立的），刪除後無法復原',
      '換成這台電腦的 18 則提醒、2 個群組與顯示設定',
      '清空這台電腦的本機資料（會另存一份備份檔，但 App 裡不會再顯示）',
    ]);
  });

  it('雲端沒有提醒也沒有群組時，第一行改為直接搬過去', () => {
    expect(moveToCloudWarningLines({ ...base, cloudReminders: 0, cloudGroups: 0 })[0])
      .toBe('雲端帳號 a@b.com 目前沒有提醒，這台電腦的資料會直接搬過去');
  });

  it('雲端有群組但沒有提醒時，仍用刪除雲端帳號的行', () => {
    expect(moveToCloudWarningLines({ ...base, cloudReminders: 0, cloudGroups: 1 })[0])
      .toBe('刪除雲端帳號 a@b.com 目前的 0 則提醒、1 個群組（包含在手機上建立的），刪除後無法復原');
  });

  it('時區不同時在第 4 行說明', () => {
    expect(moveToCloudWarningLines({ ...base, accountTimeZone: 'UTC' })[3])
      .toBe('帳號時區會從 UTC 改成這台電腦的 Asia/Taipei，提醒會依這台電腦的時間觸發');
  });

  it('時區相同時不多一行', () => {
    expect(moveToCloudWarningLines(base)).toHaveLength(3);
  });

  it('按鈕文字', () => {
    expect(moveToCloudButtonLabel(18)).toBe('把本機 18 則提醒搬到此帳號');
    expect(moveToCloudButtonLabel(0)).toBe('把本機資料搬到此帳號');
  });

  it('無法搬移的提醒：標題、每則錯誤行與 footer', () => {
    expect(moveToCloudInvalidText({ errors: [
      { title: '喝水', messages: ['interval activeFrom 必須早於 activeUntil（不支援跨夜）'] },
      { title: '', messages: ['title should not be empty'] },
    ], limitErrors: [] })).toEqual({
      title: '有 2 則提醒無法搬到雲端',
      lines: ['「喝水」：interval activeFrom 必須早於 activeUntil（不支援跨夜）', '「（無標題）」：title should not be empty'],
      footer: '請先登出，回到本機模式修改這些提醒，再登入搬移。',
    });
  });

  it('只有 limitErrors 時標題為本機資料無法搬到雲端', () => {
    expect(moveToCloudInvalidText({ errors: [], limitErrors: ['提醒最多 1000 則'] }).title).toBe('本機資料無法搬到雲端');
  });

  it('limitErrors 排在提醒錯誤之前', () => {
    const result = moveToCloudInvalidText({
      errors: [{ title: '喝水', messages: ['title should not be empty'] }],
      limitErrors: ['提醒最多 1000 則', '群組最多 50 個'],
    });
    expect(result.lines).toEqual([
      '提醒最多 1000 則',
      '群組最多 50 個',
      '「喝水」：title should not be empty',
    ]);
  });

  it('同一則提醒的多個訊息用「；」串起來', () => {
    const result = moveToCloudInvalidText({
      errors: [{ title: '運動', messages: ['訊息一', '訊息二', '訊息三'] }],
      limitErrors: [],
    });
    expect(result.lines).toEqual(['「運動」：訊息一；訊息二；訊息三']);
  });

  it('完成、過期與讀取失敗文字', () => {
    expect(moveToCloudDoneText(18)).toBe('已搬移 18 則提醒到雲端帳號，本機資料已清空');
    expect(sessionExpiredTitle(3)).toBe('登入已過期，目前顯示本機提醒');
    expect(sessionExpiredTitle(0)).toBe('登入已過期，請重新登入以查看雲端提醒');
  });

  it('搬移途中登入過期文字', () => {
    expect(MOVE_TO_CLOUD_SESSION_LOST_TEXT).toBe('登入已過期，請重新登入後再搬移');
  });
});
