// 本機 ↔ 雲端模式切換時給使用者看的文字（主畫面的確認對話框用），抽出來方便測試。
import type { MoveToCloudSummary } from './moveToCloud';

/** 本機模式按「登入」前的確認：說清楚登入後只看得到雲端資料、本機提醒保留不合併。 */
export function loginConfirmText(localReminderCount: number): string {
  if (localReminderCount === 0) {
    return '登入後會顯示雲端帳號的提醒。';
  }
  return `登入後會顯示雲端帳號的提醒；這台電腦上的 ${localReminderCount} 則本機提醒會保留，登出後回來。`;
}

/** 登出確認。桌面 App 登出後回到本機模式；網頁版回到登入頁。 */
export function logoutConfirmText(email: string | undefined, isDesktop: boolean): string {
  return isDesktop
    ? `確定要登出 ${email} 嗎？登出後會回到這台電腦上的本機提醒，雲端帳號的提醒不會在這台電腦跳出。`
    : `確定要登出 ${email} 嗎？`;
}

export const MOVE_TO_CLOUD_TITLE = '把本機資料搬到雲端帳號';
export const MOVE_TO_CLOUD_INTRO = '⚠ 這個動作會：';
export const MOVE_TO_CLOUD_CONFIRM_LABEL = '刪除雲端資料並搬移';

/** 搬移前的警告行。雲端完全沒有資料時不說「刪除」，只說會直接搬過去。 */
export function moveToCloudWarningLines(s: MoveToCloudSummary): string[] {
  const lines: string[] = [];
  if (s.cloudReminders === 0 && s.cloudGroups === 0) {
    lines.push(`雲端帳號 ${s.email} 目前沒有提醒，這台電腦的資料會直接搬過去`);
  } else {
    lines.push(
      `刪除雲端帳號 ${s.email} 目前的 ${s.cloudReminders} 則提醒、${s.cloudGroups} 個群組（包含在手機上建立的），刪除後無法復原`,
    );
  }
  lines.push(`換成這台電腦的 ${s.localReminders} 則提醒、${s.localGroups} 個群組與顯示設定`);
  lines.push('清空這台電腦的本機資料（會另存一份備份檔，但 App 裡不會再顯示）');
  if (s.accountTimeZone !== s.localTimeZone) {
    lines.push(
      `帳號時區會從 ${s.accountTimeZone} 改成這台電腦的 ${s.localTimeZone}，提醒會依這台電腦的時間觸發`,
    );
  }
  return lines;
}

export function moveToCloudButtonLabel(localReminders: number): string {
  return localReminders > 0 ? `把本機 ${localReminders} 則提醒搬到此帳號` : '把本機資料搬到此帳號';
}

/** 搬移被雲端或本機資料限制擋下時的說明：先列數量限制，再逐則列出無法搬的提醒。 */
export function moveToCloudInvalidText(report: {
  errors: { title: string; messages: string[] }[];
  limitErrors: string[];
}): { title: string; lines: string[]; footer: string } {
  const title =
    report.errors.length > 0
      ? `有 ${report.errors.length} 則提醒無法搬到雲端`
      : '本機資料無法搬到雲端';
  const lines = [
    ...report.limitErrors,
    ...report.errors.map((e) => `「${e.title || '（無標題）'}」：${e.messages.join('；')}`),
  ];
  return {
    title,
    lines,
    footer: '請先登出，回到本機模式修改這些提醒，再登入搬移。',
  };
}

export function moveToCloudDoneText(reminders: number): string {
  return `已搬移 ${reminders} 則提醒到雲端帳號，本機資料已清空`;
}

export const MOVE_TO_CLOUD_ARCHIVE_FAILED_TEXT = '雲端已更新，但清除本機資料失敗';
export const MOVE_TO_CLOUD_SESSION_LOST_TEXT = '登入已過期，請重新登入後再搬移';
export const MOVE_TO_CLOUD_CHANGED_TEXT = '雲端資料剛剛有變動，請重新確認';
export const MOVE_TO_CLOUD_READ_FAILED_TEXT = '無法讀取雲端或本機資料，請確認網路連線後再試';

export function sessionExpiredTitle(localReminders: number): string {
  return localReminders > 0
    ? '登入已過期，目前顯示本機提醒'
    : '登入已過期，請重新登入以查看雲端提醒';
}
