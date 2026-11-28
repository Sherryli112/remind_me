// 把本機資料搬到雲端帳號的流程邏輯。純函式 + 注入的 deps，不 import apiBase / auth / Tauri。

export type MoveToCloudSummary = {
  email: string;
  cloudReminders: number;
  cloudGroups: number;
  localReminders: number;
  localGroups: number;
  accountTimeZone: string;
  localTimeZone: string;
};

export type LocalRule = {
  ruleMode: 'interval' | 'daily_time' | 'weekly_day' | 'monthly_day';
  monthDay: number | null;
  weekDays: number[];
  timeOfDay: string | null;
  intervalMinutes: number | null;
  activeFrom: string | null;
  activeUntil: string | null;
};
export type LocalReminder = {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
  scheduleType: 'one_time' | 'recurring';
  oneTimeAt: string | null;
  autoCloseEnabled: boolean;
  autoCloseSeconds: number;
  snoozeDefaultSeconds: number;
  endAt: string | null;
  maxOccurrences: number | null;
  fireCount: number;
  groupId: string | null;
  recurrenceRules: LocalRule[];
};
export type LocalGroup = { id: string; name: string };
export type LocalDisplaySetting = {
  size: string;
  theme: string;
  corner: string;
  showContent: boolean;
  targetScreenId: string | null;
  mascotMode: string;
  mascotIcon: string;
};
export type LocalSnapshot = {
  reminders: LocalReminder[];
  groups: LocalGroup[];
  displaySetting: LocalDisplaySetting | null;
};
export type CloudSnapshot = {
  reminders: { updatedAt: string }[];
  groups: unknown[];
  /** /auth/me 取得的帳號時區（最新值） */
  accountTimeZone?: string;
};
export type ExpectedCloudState = {
  reminderCount: number;
  groupCount: number;
  latestReminderUpdatedAt: string | null;
};
export type AccountDataPayload = {
  groups: { key: string; name: string }[];
  reminders: Record<string, unknown>[];
  displaySetting?: Record<string, unknown>;
  timezone: string;
  expected: ExpectedCloudState;
};
export type InvalidReport = {
  errors: { index: number; title: string; messages: string[] }[];
  limitErrors: string[];
};
export type ReplaceResult = {
  groups: number;
  reminders: number;
  displaySetting: boolean;
  timezone: string;
};

export function computeExpected(cloud: CloudSnapshot): ExpectedCloudState {
  let latest: string | null = null;
  for (const r of cloud.reminders) {
    if (latest === null || r.updatedAt > latest) latest = r.updatedAt;
  }
  return {
    reminderCount: cloud.reminders.length,
    groupCount: cloud.groups.length,
    latestReminderUpdatedAt: latest,
  };
}

// 後端 DTO 用 forbidNonWhitelisted：一律明確挑欄位，不展開本機物件。
function buildRule(rule: LocalRule): Record<string, unknown> {
  const out: Record<string, unknown> = { ruleMode: rule.ruleMode, weekDays: rule.weekDays };
  if (rule.monthDay !== null) out.monthDay = rule.monthDay;
  if (rule.timeOfDay !== null) out.timeOfDay = rule.timeOfDay;
  if (rule.intervalMinutes !== null) out.intervalMinutes = rule.intervalMinutes;
  if (rule.activeFrom !== null) out.activeFrom = rule.activeFrom;
  if (rule.activeUntil !== null) out.activeUntil = rule.activeUntil;
  return out;
}

function buildReminder(r: LocalReminder, groupIds: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    title: r.title,
    content: r.content,
    enabled: r.enabled,
    scheduleType: r.scheduleType,
    autoCloseEnabled: r.autoCloseEnabled,
    autoCloseSeconds: r.autoCloseSeconds,
    snoozeDefaultSeconds: r.snoozeDefaultSeconds,
    recurrenceRules: r.recurrenceRules.map(buildRule),
    groupKey: r.groupId !== null && groupIds.has(r.groupId) ? r.groupId : null,
    fireCount: r.fireCount,
  };
  if (r.oneTimeAt !== null) out.oneTimeAt = r.oneTimeAt;
  if (r.endAt !== null) out.endAt = r.endAt;
  if (r.maxOccurrences !== null) out.maxOccurrences = r.maxOccurrences;
  return out;
}

function buildDisplaySetting(d: LocalDisplaySetting): Record<string, unknown> {
  const out: Record<string, unknown> = {
    size: d.size,
    theme: d.theme,
    corner: d.corner,
    showContent: d.showContent,
    mascotMode: d.mascotMode,
    mascotIcon: d.mascotIcon,
  };
  if (d.targetScreenId) out.targetScreenId = d.targetScreenId;
  return out;
}

export function buildAccountDataPayload(
  local: LocalSnapshot,
  expected: ExpectedCloudState,
  timezone: string,
): AccountDataPayload {
  const groupIds = new Set(local.groups.map((g) => g.id));
  const payload: AccountDataPayload = {
    groups: local.groups.map((g) => ({ key: g.id, name: g.name })),
    reminders: local.reminders.map((r) => buildReminder(r, groupIds)),
    timezone,
    expected,
  };
  if (local.displaySetting) payload.displaySetting = buildDisplaySetting(local.displaySetting);
  return payload;
}

/** PUT 200 的回應必須形狀正確且筆數與送出的內容一致，否則不能當成已取代成功。 */
export function parseReplaceResult(body: unknown, payload: AccountDataPayload): ReplaceResult | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (
    typeof b.reminders !== 'number' ||
    typeof b.groups !== 'number' ||
    typeof b.displaySetting !== 'boolean' ||
    typeof b.timezone !== 'string'
  ) {
    return null;
  }
  if (b.reminders !== payload.reminders.length || b.groups !== payload.groups.length) return null;
  return { reminders: b.reminders, groups: b.groups, displaySetting: b.displaySetting, timezone: b.timezone };
}

export function parseInvalidAccountData(status: number, body: unknown): InvalidReport | null {
  if (status !== 400 || typeof body !== 'object' || body === null) return null;
  const b = body as { code?: unknown; errors?: unknown; limitErrors?: unknown };
  if (b.code !== 'INVALID_ACCOUNT_DATA') return null;
  return {
    errors: Array.isArray(b.errors) ? (b.errors as InvalidReport['errors']) : [],
    limitErrors: Array.isArray(b.limitErrors) ? (b.limitErrors as string[]) : [],
  };
}

export type MoveToCloudDeps = {
  readLocal(): Promise<LocalSnapshot>;
  fetchCloud(): Promise<CloudSnapshot>;
  validate(payload: AccountDataPayload): Promise<{ ok: true } | { ok: false; invalid: InvalidReport }>;
  replace(
    payload: AccountDataPayload,
  ): Promise<
    { ok: true; result: ReplaceResult } | { ok: false; conflict: true } | { ok: false; conflict: false; message: string }
  >;
  archiveLocal(): Promise<string>;
  confirmWarning(summary: MoveToCloudSummary): Promise<boolean>;
  showInvalid(report: InvalidReport): void;
  onCloudChanged(): void;
};
export type MoveToCloudContext = { email: string; accountTimeZone: string; localTimeZone: string };
export type MoveToCloudOutcome =
  | { kind: 'busy' }
  | { kind: 'cancelled' }
  | { kind: 'invalid' }
  | { kind: 'failed'; stage: 'read' | 'validate' | 'replace'; message: string }
  | { kind: 'archive-failed'; result: ReplaceResult; message: string }
  | { kind: 'done'; result: ReplaceResult; backupFile: string };

let inFlight = false;

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function runMoveToCloud(
  deps: MoveToCloudDeps,
  ctx: MoveToCloudContext,
): Promise<MoveToCloudOutcome> {
  if (inFlight) return { kind: 'busy' };
  inFlight = true;
  try {
    let local: LocalSnapshot;
    let cloud: CloudSnapshot;
    try {
      [local, cloud] = await Promise.all([deps.readLocal(), deps.fetchCloud()]);
    } catch (e) {
      return { kind: 'failed', stage: 'read', message: messageOf(e) };
    }

    const build = () => buildAccountDataPayload(local, computeExpected(cloud), ctx.localTimeZone);

    // 本機資料不會變，validate 只需跑一次
    try {
      const v = await deps.validate(build());
      if (!v.ok) {
        deps.showInvalid(v.invalid);
        return { kind: 'invalid' };
      }
    } catch (e) {
      return { kind: 'failed', stage: 'validate', message: messageOf(e) };
    }

    for (;;) {
      const confirmed = await deps.confirmWarning({
        email: ctx.email,
        cloudReminders: cloud.reminders.length,
        cloudGroups: cloud.groups.length,
        localReminders: local.reminders.length,
        localGroups: local.groups.length,
        accountTimeZone: cloud.accountTimeZone ?? ctx.accountTimeZone,
        localTimeZone: ctx.localTimeZone,
      });
      if (!confirmed) return { kind: 'cancelled' };

      let res: Awaited<ReturnType<MoveToCloudDeps['replace']>>;
      try {
        res = await deps.replace(build());
      } catch (e) {
        return { kind: 'failed', stage: 'replace', message: messageOf(e) };
      }

      if (res.ok) {
        // 雲端已回 2xx，才動本機
        try {
          const backupFile = await deps.archiveLocal();
          return { kind: 'done', result: res.result, backupFile };
        } catch (e) {
          return { kind: 'archive-failed', result: res.result, message: messageOf(e) };
        }
      }
      if (!res.conflict) return { kind: 'failed', stage: 'replace', message: res.message };

      deps.onCloudChanged();
      try {
        cloud = await deps.fetchCloud();
      } catch (e) {
        return { kind: 'failed', stage: 'read', message: messageOf(e) };
      }
    }
  } finally {
    inFlight = false;
  }
}
