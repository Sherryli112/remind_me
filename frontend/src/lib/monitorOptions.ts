/** 桌面 App `list_monitors` 指令回傳的一台螢幕。 */
export type MonitorInfo = {
  /** 存進 targetScreenId 的值：重開機不變的螢幕識別碼（macOS 等拿不到時等於 name） */
  id: string;
  /** 系統當下的顯示器名稱；Windows 上重開機後可能互換，所以不拿來存 */
  name: string;
  width: number;
  height: number;
};

export type MonitorOption = { value: string; label: string };

export function toMonitorOptions(list: MonitorInfo[]): MonitorOption[] {
  return list.map((m) => ({ value: m.id, label: `${m.name} (${m.width}×${m.height})` }));
}

/**
 * 選單要選中哪一項。舊版存的是顯示器名稱，就選目前叫這個名稱的螢幕，
 * 跟彈窗實際出現的位置一致；使用者重選並儲存後就改存穩定識別碼。
 */
export function selectedMonitorValue(stored: string | null, list: MonitorInfo[]): string | null {
  if (stored === null) return null;
  if (list.some((m) => m.id === stored)) return stored;
  return list.find((m) => m.name === stored)?.id ?? stored;
}

/**
 * 舊版存的是顯示器名稱（重開機可能指到別台）。對得到目前的螢幕時回傳那台的識別碼，
 * 讓顯示工具一打開就換成識別碼，下次儲存自然完成遷移；不需要遷移時回傳 null。
 */
export function legacyMonitorMigration(stored: string | null, list: MonitorInfo[]): string | null {
  if (stored === null || list.some((m) => m.id === stored)) return null;
  const match = list.find((m) => m.name === stored);
  return match && match.id !== stored ? match.id : null;
}
