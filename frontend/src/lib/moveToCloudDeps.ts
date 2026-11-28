// 把本機資料搬到雲端的 IO：讀本機（直接呼叫 Rust local_api，不能走 apiFetch，雲端模式它會打雲端）、
// 讀雲端、validate / replace、封存本機。流程邏輯在 moveToCloud.ts。
import { apiFetch } from './apiBase';
import { getMode, getTauriInvoke } from './auth';
import { MOVE_TO_CLOUD_SESSION_LOST_TEXT } from './modeText';
import {
  parseInvalidAccountData,
  parseReplaceResult,
  type AccountDataPayload,
  type CloudSnapshot,
  type LocalSnapshot,
  type MoveToCloudDeps,
} from './moveToCloud';

type LocalApiResult = { status: number; body: unknown };

async function localGet(
  invoke: NonNullable<Awaited<ReturnType<typeof getTauriInvoke>>>,
  path: string,
): Promise<unknown> {
  const res = await invoke<LocalApiResult>('local_api', { method: 'GET', path, body: null });
  if (res.status !== 200) throw new Error(`讀取本機資料失敗（${path}：HTTP ${res.status}）`);
  return res.body;
}

async function readLocal(): Promise<LocalSnapshot> {
  const invoke = await getTauriInvoke();
  if (!invoke) throw new Error('無法使用本機資料');
  const [reminders, groups, displaySetting] = await Promise.all([
    localGet(invoke, '/reminders'),
    localGet(invoke, '/groups'),
    localGet(invoke, '/display-settings/current'),
  ]);
  return {
    reminders: reminders as LocalSnapshot['reminders'],
    groups: groups as LocalSnapshot['groups'],
    displaySetting: (displaySetting as LocalSnapshot['displaySetting']) ?? null,
  };
}

function assertCloudMode(): void {
  if (getMode() !== 'cloud') throw new Error(MOVE_TO_CLOUD_SESSION_LOST_TEXT);
}

async function fetchCloudList(path: string): Promise<unknown[]> {
  const res = await apiFetch(path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`讀取雲端資料失敗（${path}：HTTP ${res.status}）`);
  return (await res.json()) as unknown[];
}

async function fetchCloud(): Promise<CloudSnapshot> {
  assertCloudMode();
  const [reminders, groups, me] = await Promise.all([
    fetchCloudList('/reminders'),
    fetchCloudList('/groups'),
    apiFetch('/auth/me', { cache: 'no-store' }),
  ]);
  if (!me.ok) throw new Error(`讀取帳號資料失敗（HTTP ${me.status}）`);
  const meBody = (await me.json()) as { timezone?: unknown } | null;
  const accountTimeZone = typeof meBody?.timezone === 'string' ? meBody.timezone : undefined;
  assertCloudMode();
  return { reminders: reminders as CloudSnapshot['reminders'], groups, accountTimeZone };
}

async function sendJson(method: 'POST' | 'PUT', path: string, payload: AccountDataPayload) {
  const res = await apiFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // 沒有 JSON body
  }
  return { status: res.status, body };
}

function messageFromBody(status: number, body: unknown): string {
  if (typeof body === 'object' && body !== null) {
    const m = (body as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  return `HTTP ${status}`;
}

async function validate(payload: AccountDataPayload) {
  assertCloudMode();
  const { status, body } = await sendJson('POST', '/account/data/validate', payload);
  if (status === 200) {
    if ((body as { ok?: unknown } | null)?.ok === true) return { ok: true as const };
    throw new Error('HTTP 200（回應內容不正確）');
  }
  const invalid = parseInvalidAccountData(status, body);
  if (invalid) return { ok: false as const, invalid };
  throw new Error(messageFromBody(status, body));
}

async function replace(payload: AccountDataPayload) {
  assertCloudMode();
  const { status, body } = await sendJson('PUT', '/account/data', payload);
  if (status === 200) {
    const result = parseReplaceResult(body, payload);
    if (result) return { ok: true as const, result };
    return { ok: false as const, conflict: false as const, message: 'HTTP 200（回應內容不正確）' };
  }
  if (status === 409 && (body as { code?: unknown } | null)?.code === 'CLOUD_DATA_CHANGED') {
    return { ok: false as const, conflict: true as const };
  }
  return { ok: false as const, conflict: false as const, message: messageFromBody(status, body) };
}

async function archiveLocal(): Promise<string> {
  const invoke = await getTauriInvoke();
  if (!invoke) throw new Error('無法使用本機資料');
  return invoke<string>('archive_local_data');
}

export function createMoveToCloudDeps(
  ui: Pick<MoveToCloudDeps, 'confirmWarning' | 'showInvalid' | 'onCloudChanged'>,
): MoveToCloudDeps {
  return { readLocal, fetchCloud, validate, replace, archiveLocal, ...ui };
}

/** 本機提醒 / 群組數量；非 Tauri 或讀取失敗回 null（入口就不顯示）。 */
export async function readLocalCounts(): Promise<{ reminders: number; groups: number } | null> {
  try {
    const invoke = await getTauriInvoke();
    if (!invoke) return null;
    const [reminders, groups] = await Promise.all([localGet(invoke, '/reminders'), localGet(invoke, '/groups')]);
    if (!Array.isArray(reminders) || !Array.isArray(groups)) return null;
    return { reminders: reminders.length, groups: groups.length };
  } catch {
    return null;
  }
}
