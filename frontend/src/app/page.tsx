'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Divider,
  Group,
  NavLink,
  Notification,
  Paper,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  DropAnimation,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  BellPlus,
  BellRing,
  CloudUpload,
  HardDrive,
  KeyRound,
  ListTodo,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PenLine,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { DisplayPanel, DisplaySetting } from '../components/DisplayPanel';
import { MobileShell } from '../components/MobileShell';
import { ReminderEditorModal } from '../components/ReminderEditorModal';
import { ReminderRowOverlay, SortableReminderRow } from '../components/SortableReminderRow';
import { FormState, TaskForm, toLocalDateTimeString } from '../components/TaskForm';
import { apiFetch } from '../lib/apiBase';
import {
  AppMode,
  AuthUser,
  clearRustSession,
  clearStoredAuth,
  consumeSessionExpiredNotice,
  expireSession,
  getMode,
  getStoredAuth,
  logout,
  onModeChanged,
  refreshAccessToken,
  setStoredAuth,
  syncSessionToRust,
} from '../lib/auth';
import { localInputToIso } from '../lib/dateInput';
import { isFormDirty, parseFormDraft, serializeFormDraft } from '../lib/formDraft';
import {
  MOVE_TO_CLOUD_ARCHIVE_FAILED_TEXT,
  MOVE_TO_CLOUD_CHANGED_TEXT,
  MOVE_TO_CLOUD_CONFIRM_LABEL,
  MOVE_TO_CLOUD_INTRO,
  MOVE_TO_CLOUD_READ_FAILED_TEXT,
  MOVE_TO_CLOUD_TITLE,
  loginConfirmText,
  logoutConfirmText,
  moveToCloudButtonLabel,
  moveToCloudDoneText,
  moveToCloudInvalidText,
  moveToCloudWarningLines,
  sessionExpiredTitle,
} from '../lib/modeText';
import { runMoveToCloud } from '../lib/moveToCloud';
import { createMoveToCloudDeps, readLocalCounts } from '../lib/moveToCloudDeps';
import { isTauri } from '../lib/platform';
import { isOneTimeExpired, msUntilNextExpiry } from '../lib/reminderExpiry';
import { omitUnchangedTimeFields } from '../lib/reminderPayload';
import {
  reminderSaveCancelledText,
  reminderSaveErrorText,
  reminderSaveNetworkErrorText,
} from '../lib/reminderSaveError';
import { useIsMobile } from '../lib/platformHooks';

// 主視窗主動 refresh access token 的週期（access token 預設 15 分鐘過期）
const SESSION_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

type Group = {
  id: string;
  name: string;
  createdAt: string;
};

type GroupView = {
  id: string | null;
  name: string;
  items: Reminder[];
};

type Reminder = {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
  scheduleType: 'one_time' | 'recurring';
  oneTimeAt: string | null;
  sortOrder: number;
  endAt: string | null;
  maxOccurrences: number | null;
  autoCloseEnabled: boolean;
  autoCloseSeconds: number;
  snoozeDefaultSeconds: number;
  groupId: string | null;
  recurrenceRules: Array<{
    id: string;
    ruleMode: 'interval' | 'daily_time' | 'weekly_day' | 'monthly_day';
    monthDay: number | null;
    weekDays: number[];
    timeOfDay: string | null;
    intervalMinutes: number | null;
    activeFrom: string | null;
    activeUntil: string | null;
  }>;
};

const SESSION_KEY_FORM_DRAFT = 'remindme:form-draft';

// 直接呼叫 getBoundingClientRect，繞過 dnd-kit 預設 measure 在我們 layout 下會偏移的問題
function getRectFromNode(node: HTMLElement) {
  const r = node.getBoundingClientRect();
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    right: r.right,
    bottom: r.bottom,
  };
}

const DEFAULT_FORM: FormState = {
  title: '',
  content: '',
  scheduleType: 'one_time',
  oneTimeAt: '',
  recurrenceMode: 'daily_time',
  dailyTime: '15:00',
  weeklyWeekDays: [1],
  weeklyTime: '15:00',
  monthlyMonthDay: 1,
  monthlyTime: '09:00',
  intervalMinutes: 30,
  intervalUseWindow: false,
  intervalActiveFrom: '09:00',
  intervalActiveUntil: '18:00',
  intervalUseWeekdays: false,
  intervalWeekDays: [1, 2, 3, 4, 5],
  endAt: '',
  maxOccurrences: '',
  autoCloseEnabled: false,
  autoCloseSeconds: 60,
  snoozeDefaultSeconds: 300,
};

// 新增提醒時，時間欄位先帶入「現在 + 10 分鐘」，不要留空——使用者臨時要設一個
// 提醒時，通常就是想要「等一下」提醒自己，不用每次都自己選日期時間。
function buildFreshForm(): FormState {
  return {
    ...DEFAULT_FORM,
    oneTimeAt: toLocalDateTimeString(new Date(Date.now() + 10 * 60000)),
  };
}

export default function Home() {
  const router = useRouter();
  // null = 還在檢查登入狀態（或已導向 /login），這段期間不渲染主畫面也不抓資料。
  // 'local' = 桌面 App 沒有登入（本機模式），'cloud' = 已登入
  const [mode, setMode] = useState<AppMode | null>(null);
  const modeRef = useRef<AppMode | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  // 桌面 App 登入後，這台電腦本機還有多少資料可以搬到雲端帳號（null = 不顯示入口）
  const [localCounts, setLocalCounts] = useState<{ reminders: number; groups: number } | null>(null);
  const [moving, setMoving] = useState(false);
  // 桌面 App 的登入在背景失效時，切回本機模式並顯示這個提示
  const [sessionExpired, setSessionExpired] = useState(false);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  // 進入編輯畫面當下的快照，用來判斷使用者是否已經改過內容（離開時要不要跳確認）
  const formSnapshotRef = useRef<FormState | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'error'; onRetry?: () => void } | null>(
    null,
  );
  const { setColorScheme } = useMantineColorScheme();
  const colorScheme = useComputedColorScheme('light');
  const [mounted, setMounted] = useState(false);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  // 只用來在單次提醒過期的那一刻觸發重繪（見下面的 useEffect）
  const [expiryTick, setExpiryTick] = useState(0);
  // fetchReminders 現在有好幾個獨立觸發來源（掛載、拖曳排序後、跨視窗事件），
  // 一定會有同時飛在外面的多個請求；用序號確保「比較舊的請求」就算比較晚回來，
  // 也不會蓋掉比較新的結果（例如剛拖曳排序完，卻被較晚回來的舊排序覆蓋回去）。
  const fetchRemindersSeqRef = useRef(0);
  // 讓拖曳排序的「存檔+重新抓取」序列化，見 handleDragEnd 裡的說明
  const reorderQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [savedDisplaySetting, setSavedDisplaySetting] = useState<DisplaySetting | null>(null);
  const [displaySetting, setDisplaySetting] = useState<DisplaySetting | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<'display' | 'task'>('task');
  const [taskView, setTaskView] = useState<'list' | 'editor'>('list');
  // 編輯彈窗內顯示的儲存失敗訊息（彈窗開著時頁面上的訊息會被擋住）
  const [editorError, setEditorError] = useState<string | null>(null);
  // 「確定要離開嗎？」開著時，編輯彈窗暫時不理 Esc，避免關掉確認後又馬上跳一次
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupValue, setEditingGroupValue] = useState('');
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // 寬度 < 768px（手機瀏覽器）改用單欄版面；桌面 App 視窗最小 860，永遠走桌面版面
  const isMobile = useIsMobile();
  useEffect(() => {
    // localStorage 只能在 mount 後讀（靜態預渲染時沒有），放進 useState 初始值會 hydration mismatch
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSidebarCollapsed(localStorage.getItem('remindme:sidebar-collapsed') === '1');
  }, []);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  // 放下時的歸位動畫：平順 ease-out，避免 overshoot 造成抖動
  const dropAnimation: DropAnimation = {
    duration: 220,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    sideEffects: defaultDropAnimationSideEffects({
      styles: { active: { opacity: '0.4' } },
    }),
  };
  const activeReminder = useMemo(
    () => (activeDragId ? reminders.find((item) => item.id === activeDragId) ?? null : null),
    [activeDragId, reminders],
  );
  const isEditing = Boolean(editingId);
  const statusText = useMemo(() => (loading ? '載入中...' : ''), [loading]);
  const groupedView = useMemo<GroupView[]>(() => {
    const result: GroupView[] = groups.map((g) => ({
      id: g.id,
      name: g.name,
      items: reminders.filter((r) => r.groupId === g.id),
    }));
    const ungrouped = reminders.filter((r) => !r.groupId);
    if (ungrouped.length > 0) {
      result.push({ id: null, name: '未分組', items: ungrouped });
    }
    return result;
  }, [groups, reminders]);

  useEffect(() => {
    if (!message) return;
    // 成功訊息看完就消，錯誤訊息留久一點 + 提供關閉鈕（見 Notification withCloseButton）
    const duration = message.tone === 'success' ? 2600 : 6000;
    const timer = window.setTimeout(() => setMessage(null), duration);
    return () => window.clearTimeout(timer);
  }, [message]);

  // 用來判斷「已經在 client 端」，色彩模式圖示要等 mount 後才顯示，避免 hydration mismatch
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setMounted(true); }, []);

  /**
   * 依 localStorage 的登入狀態決定模式並重新載入資料。模式沒變時不做事（除非 force），
   * 避免「自己登出 + Rust 發 mode-changed」重複載入兩次。
   */
  function applyModeFromStorage(force = false) {
    const nextMode = getMode();
    if (!force && modeRef.current === nextMode) return;
    const switched = modeRef.current !== null && modeRef.current !== nextMode;
    modeRef.current = nextMode;
    setMode(nextMode);
    setAuthUser(getStoredAuth()?.user ?? null);
    if (nextMode === 'cloud') setSessionExpired(false);
    if (nextMode === 'cloud' && isTauri()) {
      void readLocalCounts().then((counts) => {
        if (modeRef.current === 'cloud') setLocalCounts(counts);
      });
    } else {
      setLocalCounts(null);
    }
    if (switched) {
      // 另一個模式的資料 id 對不上，編輯中的內容與草稿都不能沿用
      setEditingId(null);
      setForm(DEFAULT_FORM);
      setTaskView('list');
      setSelectedGroupId(null);
      setReminders([]);
      setGroups([]);
      try {
        window.sessionStorage.removeItem(SESSION_KEY_FORM_DRAFT);
      } catch {
        // ignore
      }
    }
    void loadAll();
  }

  // 登入檢查：這是 output: export 的靜態站，只能在 client 端導頁。
  // 桌面 App 沒有登入 → 本機模式（資料在這台電腦）；網頁版沒有登入 → 導向 /login。
  // 啟動時一定要回報一次模式給 Rust（set_session / clear_session），Rust 的排程器在那之前都不跑。
  useEffect(() => {
    const auth = getStoredAuth();
    if (!auth && !isTauri()) {
      router.replace('/login');
      return;
    }
    void syncSessionToRust();
    // localStorage 只有 client 端讀得到，靜態預渲染時一定是 null，不能放進 useState 初始值
    // （會造成 hydration mismatch），只能 mount 後再設定
    // eslint-disable-next-line react-hooks/set-state-in-effect
    applyModeFromStorage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 模式切換（登入、登出、session 在背景失效）時 Rust 會 broadcast mode-changed，所有視窗重新載入
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void onModeChanged((next) => {
      if (next === 'local' && consumeSessionExpiredNotice()) setSessionExpired(true);
      applyModeFromStorage();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 維持 session：啟動時先 refresh 一次（App 隔夜重開時 access token 早就過期了），
  // 之後每 10 分鐘主動 refresh；Rust 輪詢收到 401 時會發 session-expired，收到就立刻 refresh。
  // refreshAccessToken 成功後會自己呼叫 set_session 把新 token 交給 Rust。
  useEffect(() => {
    if (!authUser) return;
    let disposed = false;
    const refresh = async () => {
      const result = await refreshAccessToken();
      if (disposed || result.ok || result.reason !== 'invalid') return;
      // refresh token 被拒絕（過期/撤銷）：session 已失效。
      // 桌面 App 切回本機模式並提示；網頁版回登入頁。網路錯誤時（reason: network）維持雲端模式。
      if (isTauri()) {
        await expireSession();
        consumeSessionExpiredNotice();
        setSessionExpired(true);
        applyModeFromStorage();
        return;
      }
      clearStoredAuth();
      await clearRustSession();
      router.replace('/login');
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), SESSION_REFRESH_INTERVAL_MS);
    let unlisten: (() => void) | undefined;
    // session-expired 是 Rust 輪詢器 / 彈窗發的，只有桌面 App 才有
    if (isTauri()) {
      import('@tauri-apps/api/event')
        .then(({ listen }) => listen('session-expired', () => void refresh()))
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      window.clearInterval(timer);
      unlisten?.();
    };
    // applyModeFromStorage 只讀 ref 與 setState，不需要列進依賴
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser, router]);

  function handleLogout() {
    if (moving) return;
    modals.openConfirmModal({
      title: '登出',
      children: (
        <Text size="sm">{logoutConfirmText(authUser?.email, isTauri())}</Text>
      ),
      labels: { confirm: '登出', cancel: '取消' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        await logout();
        try {
          window.sessionStorage.removeItem(SESSION_KEY_FORM_DRAFT);
        } catch {
          // ignore
        }
        if (isTauri()) {
          // 桌面 App 回到本機模式（Rust 也會發 mode-changed，applyModeFromStorage 會略過重複的那次）
          applyModeFromStorage();
          return;
        }
        router.replace('/login');
      },
    });
  }

  /** 把本機資料搬到目前登入的雲端帳號：警告 → 取代雲端 → 封存本機。流程邏輯在 moveToCloud.ts。 */
  async function handleMoveToCloud() {
    if (!authUser || moving) return;
    setMoving(true);
    try {
      const deps = createMoveToCloudDeps({
        confirmWarning: (summary) =>
          new Promise<boolean>((resolve) => {
            let settled = false;
            const settle = (v: boolean) => {
              if (settled) return;
              settled = true;
              resolve(v);
            };
            modals.openConfirmModal({
              title: MOVE_TO_CLOUD_TITLE,
              children: (
                <Stack gap={4}>
                  <Text size="sm">{MOVE_TO_CLOUD_INTRO}</Text>
                  <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
                    {moveToCloudWarningLines(summary).map((line) => (
                      <li key={line}>
                        <Text size="sm">{line}</Text>
                      </li>
                    ))}
                  </ul>
                </Stack>
              ),
              labels: { confirm: MOVE_TO_CLOUD_CONFIRM_LABEL, cancel: '取消' },
              confirmProps: { color: 'red' },
              onConfirm: () => settle(true),
              onCancel: () => settle(false),
              onClose: () => settle(false),
            });
          }),
        showInvalid: (report) => {
          const text = moveToCloudInvalidText(report);
          modals.open({
            title: text.title,
            children: (
              <Stack gap="sm">
                <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
                  {text.lines.map((line, i) => (
                    <li key={i}>
                      <Text size="sm">{line}</Text>
                    </li>
                  ))}
                </ul>
                <Text size="sm">{text.footer}</Text>
                <Group justify="flex-end">
                  <Button onClick={() => modals.closeAll()}>知道了</Button>
                </Group>
              </Stack>
            ),
          });
        },
        onCloudChanged: () => setMessage({ text: MOVE_TO_CLOUD_CHANGED_TEXT, tone: 'error' }),
      });
      const outcome = await runMoveToCloud(deps, {
        email: authUser.email,
        accountTimeZone: authUser.timezone,
        localTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || authUser.timezone,
      });
      // 先重新載入（loadAll 失敗會 setMessage），再設定結果訊息，避免唯一的確認訊息被蓋掉。
      // 除了 busy 以外，讓主畫面跟警告裡看到的雲端資料一致
      if (outcome.kind !== 'busy') await loadAll();
      if (outcome.kind === 'done') {
        setMessage({ text: moveToCloudDoneText(outcome.result.reminders), tone: 'success' });
        setLocalCounts({ reminders: 0, groups: 0 });
        const auth = getStoredAuth();
        if (auth) {
          const user = { ...auth.user, timezone: outcome.result.timezone };
          setStoredAuth({ ...auth, user });
          setAuthUser(user);
        }
      } else if (outcome.kind === 'archive-failed') {
        setMessage({ text: `${MOVE_TO_CLOUD_ARCHIVE_FAILED_TEXT}（${outcome.message}）`, tone: 'error' });
      } else if (outcome.kind === 'failed') {
        setMessage({
          text: outcome.stage === 'read' ? MOVE_TO_CLOUD_READ_FAILED_TEXT : outcome.message,
          tone: 'error',
        });
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : String(err), tone: 'error' });
    } finally {
      setMoving(false);
    }
  }

  /** 本機模式 → 登入。登入後只顯示雲端資料，本機提醒保留但不顯示，先跟使用者說清楚。 */
  function handleLoginClick() {
    const count = reminders.length;
    modals.openConfirmModal({
      title: '登入以使用雲端同步',
      children: (
        <Text size="sm">{loginConfirmText(count)}</Text>
      ),
      labels: { confirm: '前往登入', cancel: '取消' },
      onConfirm: () => {
        setSessionExpired(false);
        router.push('/login');
      },
    });
  }

  // 提醒的延後/到期都是在另一個視窗（popup-manager）發生，這裡的清單是獨立的
  // React state，不會自動知道——監聽跨視窗事件，有變動就重新抓一次清單。
  // reminders-updated：後端排程判斷有提醒到期時，Rust 會廣播這個事件（用來跳彈窗）
  // reminder-mutated：使用者在彈窗按了「延後」時，popup-manager 自己額外廣播的事件
  useEffect(() => {
    // 網頁版沒有彈窗、也沒有 Rust 排程，不需要（也不能）監聽 Tauri 事件
    if (!isTauri()) return;
    let unlistenFns: Array<() => void> = [];
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        Promise.all([
          listen('reminders-updated', () => void fetchReminders()),
          listen('reminder-mutated', () => void fetchReminders()),
        ]),
      )
      .then((fns) => { unlistenFns = fns; })
      .catch(() => {});
    return () => unlistenFns.forEach((fn) => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 「已過期」是重繪當下用本機時間算的，到了提醒時間要有東西觸發重繪才會出現。
  // 雲端通知到期時主畫面會重抓清單，但本機時鐘比雲端慢時，那次重繪還沒過提醒時間；
  // 停用的提醒、網頁版則完全沒有通知。所以排一個計時器，在最近一則過期的時間點重繪。
  useEffect(() => {
    const delay = msUntilNextExpiry(reminders, Date.now());
    if (delay === null) return;
    const timer = window.setTimeout(() => setExpiryTick((n) => n + 1), delay);
    return () => window.clearTimeout(timer);
  }, [reminders, expiryTick]);

  // mount 時若 sessionStorage 有編輯草稿，還原進入編輯頁
  useEffect(() => {
    // 壞掉的草稿直接忽略
    const draft = parseFormDraft<FormState>(window.sessionStorage.getItem(SESSION_KEY_FORM_DRAFT));
    if (!draft) return;
    // 打開時的快照一起還原：關閉時才會判斷出有改過而跳確認，沒動過的時間也照樣不送
    formSnapshotRef.current = draft.snapshot;
    // sessionStorage 只能在 mount 後讀，同上
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm(draft.form);
    setEditingId(draft.editingId);
    setSelectedGroupId(draft.selectedGroupId);
    setActiveTool('task');
    setTaskView('editor');
  }, []);

  // 在編輯頁時持續把表單寫進 sessionStorage，離開編輯頁清掉
  useEffect(() => {
    if (taskView !== 'editor') {
      window.sessionStorage.removeItem(SESSION_KEY_FORM_DRAFT);
      return;
    }
    window.sessionStorage.setItem(
      SESSION_KEY_FORM_DRAFT,
      serializeFormDraft({ form, editingId, selectedGroupId, snapshot: formSnapshotRef.current }),
    );
  }, [form, editingId, selectedGroupId, taskView]);

  async function fetchReminders() {
    const seq = ++fetchRemindersSeqRef.current;
    setLoading(true);
    try {
      const response = await apiFetch('/reminders', { cache: 'no-store' });
      if (!response.ok) throw new Error('讀取提醒失敗');
      const data = (await response.json()) as Reminder[];
      // 這段等待 API 的期間，如果又有更新的 fetchReminders() 被呼叫過，
      // 代表現在這個結果已經過時了，不要用它蓋掉更新的狀態。
      if (seq === fetchRemindersSeqRef.current) setReminders(data);
    } catch {
      setMessage({
        text: getMode() === 'local' ? '讀取本機提醒失敗。' : '無法連線到雲端伺服器，請確認網路連線。',
        tone: 'error',
        onRetry: () => void loadAll(),
      });
    } finally {
      setLoading(false);
    }
  }

  async function fetchDisplaySetting() {
    try {
      const response = await apiFetch('/display-settings/current', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('讀取顯示設定失敗');
      const incoming = (await response.json()) as DisplaySetting;
      setSavedDisplaySetting(incoming);
      setDisplaySetting(incoming);
    } catch {
      setMessage({ text: '讀取顯示設定失敗', tone: 'error' });
    }
  }

  async function fetchGroups() {
    try {
      const response = await apiFetch('/groups', { cache: 'no-store' });
      if (!response.ok) throw new Error('讀取群組失敗');
      setGroups((await response.json()) as Group[]);
    } catch {
      setMessage({ text: '無法讀取群組資料', tone: 'error' });
    }
  }

  async function loadAll() {
    await Promise.all([fetchReminders(), fetchDisplaySetting(), fetchGroups()]);
  }

  function buildRecurrenceRule() {
    if (form.recurrenceMode === 'monthly_day') {
      return {
        ruleMode: 'monthly_day' as const,
        monthDay: form.monthlyMonthDay,
        timeOfDay: form.monthlyTime,
      };
    }
    if (form.recurrenceMode === 'weekly_day') {
      return {
        ruleMode: 'weekly_day' as const,
        weekDays: form.weeklyWeekDays,
        timeOfDay: form.weeklyTime,
      };
    }
    if (form.recurrenceMode === 'interval') {
      return {
        ruleMode: 'interval' as const,
        intervalMinutes: form.intervalMinutes,
        ...(form.intervalUseWindow
          ? { activeFrom: form.intervalActiveFrom, activeUntil: form.intervalActiveUntil }
          : {}),
        ...(form.intervalUseWeekdays ? { weekDays: form.intervalWeekDays } : {}),
      };
    }
    return { ruleMode: 'daily_time' as const, timeOfDay: form.dailyTime };
  }

  function buildReminderPayload(skipShortMonthConfirmation: boolean) {
    return form.scheduleType === 'one_time'
      ? {
          title: form.title,
          content: form.content,
          scheduleType: form.scheduleType,
          oneTimeAt: new Date(form.oneTimeAt).toISOString(),
          autoCloseEnabled: form.autoCloseEnabled,
          autoCloseSeconds: form.autoCloseSeconds,
          snoozeDefaultSeconds: form.snoozeDefaultSeconds,
          endAt: localInputToIso(form.endAt),
          maxOccurrences: form.maxOccurrences ? Number(form.maxOccurrences) : null,
          skipShortMonthConfirmation,
          groupId: selectedGroupId,
        }
      : {
          title: form.title,
          content: form.content,
          scheduleType: form.scheduleType,
          recurrenceRules: [buildRecurrenceRule()],
          autoCloseEnabled: form.autoCloseEnabled,
          autoCloseSeconds: form.autoCloseSeconds,
          snoozeDefaultSeconds: form.snoozeDefaultSeconds,
          endAt: localInputToIso(form.endAt),
          maxOccurrences: form.maxOccurrences ? Number(form.maxOccurrences) : null,
          skipShortMonthConfirmation,
          groupId: selectedGroupId,
        };
  }

  async function upsertReminder(skipShortMonthConfirmation = false) {
    const method = isEditing ? 'PATCH' : 'POST';
    const path = isEditing ? `/reminders/${editingId}` : '/reminders';
    const payload = buildReminderPayload(skipShortMonthConfirmation);
    // 編輯時沒動過的時間不送：延後後的單次提醒時間帶秒，表單只有分鐘，送回去會被當成改了時間
    const body = isEditing ? omitUnchangedTimeFields(payload, form, formSnapshotRef.current) : payload;
    return apiFetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setEditorError(null);
    try {
      let response = await upsertReminder(false);
      let data = await response.json();
      // 後端用 409 + { code: 'SHORT_MONTH_CONFIRMATION_REQUIRED' } 表示需要二次確認
      const shortMonthRequired =
        response.status === 409 && data?.code === 'SHORT_MONTH_CONFIRMATION_REQUIRED';

      if (shortMonthRequired) {
        const confirmed = window.confirm('若遇到沒有該日期的月份，此月份將跳過提醒，是否確定繼續？');
        if (!confirmed) return setEditorError(reminderSaveCancelledText(isEditing));
        response = await upsertReminder(true);
        data = await response.json();
      }

      // 失敗一律顯示在彈窗內，彈窗不關、內容保留。
      // 404（提醒或所選群組已在別台裝置刪除）時重新抓清單讓後面的畫面跟雲端一致
      if (response.status === 404) {
        void fetchGroups();
        void fetchReminders();
      }
      const errorText = reminderSaveErrorText(response.status, data, isEditing);
      if (errorText) return setEditorError(errorText);
      setForm(DEFAULT_FORM);
      setEditingId(null);
      setTaskView('list');
      setMessage({ text: `提醒${isEditing ? '更新' : '建立'}成功`, tone: 'success' });
      await fetchReminders();
    } catch {
      setEditorError(reminderSaveNetworkErrorText(isEditing));
    }
  }

  function formatDateTimeForInput(value: string | null) {
    if (!value) return '';
    const date = new Date(value);
    const offsetMs = date.getTimezoneOffset() * 60 * 1000;
    return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
  }

  function beginEdit(reminder: Reminder) {
    setEditorError(null);
    setSelectedGroupId(reminder.groupId ?? null);
    const firstRule = reminder.recurrenceRules[0];
    setEditingId(reminder.id);
    setTaskView('editor');
    const ruleMode: FormState['recurrenceMode'] = firstRule
      ? (firstRule.ruleMode as FormState['recurrenceMode'])
      : 'daily_time';
    const built: FormState = {
      ...DEFAULT_FORM,
      title: reminder.title,
      content: reminder.content,
      scheduleType: reminder.scheduleType,
      oneTimeAt: formatDateTimeForInput(reminder.oneTimeAt),
      recurrenceMode: ruleMode,
      dailyTime:
        firstRule?.ruleMode === 'daily_time'
          ? firstRule.timeOfDay ?? '15:00'
          : DEFAULT_FORM.dailyTime,
      weeklyWeekDays:
        firstRule?.ruleMode === 'weekly_day' && firstRule.weekDays?.length
          ? firstRule.weekDays
          : DEFAULT_FORM.weeklyWeekDays,
      weeklyTime:
        firstRule?.ruleMode === 'weekly_day'
          ? firstRule.timeOfDay ?? '15:00'
          : DEFAULT_FORM.weeklyTime,
      monthlyMonthDay:
        firstRule?.ruleMode === 'monthly_day'
          ? firstRule.monthDay ?? 1
          : DEFAULT_FORM.monthlyMonthDay,
      monthlyTime:
        firstRule?.ruleMode === 'monthly_day'
          ? firstRule.timeOfDay ?? '09:00'
          : DEFAULT_FORM.monthlyTime,
      intervalMinutes:
        firstRule?.ruleMode === 'interval'
          ? firstRule.intervalMinutes ?? 30
          : DEFAULT_FORM.intervalMinutes,
      intervalUseWindow:
        firstRule?.ruleMode === 'interval' ? Boolean(firstRule.activeFrom) : false,
      intervalActiveFrom:
        firstRule?.ruleMode === 'interval' && firstRule.activeFrom
          ? firstRule.activeFrom
          : DEFAULT_FORM.intervalActiveFrom,
      intervalActiveUntil:
        firstRule?.ruleMode === 'interval' && firstRule.activeUntil
          ? firstRule.activeUntil
          : DEFAULT_FORM.intervalActiveUntil,
      intervalUseWeekdays:
        firstRule?.ruleMode === 'interval'
          ? (firstRule.weekDays?.length ?? 0) > 0
          : false,
      intervalWeekDays:
        firstRule?.ruleMode === 'interval' && firstRule.weekDays?.length
          ? firstRule.weekDays
          : DEFAULT_FORM.intervalWeekDays,
      endAt: formatDateTimeForInput(reminder.endAt),
      maxOccurrences: reminder.maxOccurrences ? String(reminder.maxOccurrences) : '',
      autoCloseEnabled: reminder.autoCloseEnabled,
      autoCloseSeconds: reminder.autoCloseSeconds,
      snoozeDefaultSeconds: reminder.snoozeDefaultSeconds,
    };
    setForm(built);
    formSnapshotRef.current = built;
  }

  // 提醒編輯到一半（不管是按返回鈕，還是從側邊欄切去其他工具）都算「離開編輯畫面」，
  // 共用同一個防呆：內容有改過才跳確認，沒改過就直接放行。
  function confirmLeaveEditor(onLeave: () => void) {
    if (taskView !== 'editor' || !isFormDirty(form, formSnapshotRef.current)) return onLeave();
    if (leaveConfirmOpen) return; // 已經在問了，不疊第二個確認
    setLeaveConfirmOpen(true);
    modals.openConfirmModal({
      title: '確定要離開嗎？',
      centered: true,
      children: <Text size="sm">提醒尚未編輯完畢，確定要離開嗎？</Text>,
      labels: { confirm: '確定離開', cancel: '繼續編輯' },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        setLeaveConfirmOpen(false);
        onLeave();
      },
      onCancel: () => setLeaveConfirmOpen(false),
      onClose: () => setLeaveConfirmOpen(false),
    });
  }

  function cancelEdit() {
    confirmLeaveEditor(() => {
      setEditingId(null);
      setForm(DEFAULT_FORM);
      setTaskView('list');
    });
  }

  function switchToDisplayTool() {
    confirmLeaveEditor(() => {
      setEditingId(null);
      setForm(DEFAULT_FORM);
      setTaskView('list');
      setActiveTool('display');
      setDisplaySetting(savedDisplaySetting);
    });
  }

  function switchToTaskTool() {
    confirmLeaveEditor(() => {
      setEditingId(null);
      setForm(DEFAULT_FORM);
      setActiveTool('task');
      setTaskView('list');
      setDisplaySetting(savedDisplaySetting);
    });
  }

  function deleteReminder(id: string) {
    const target = reminders.find((reminder) => reminder.id === id);
    modals.openConfirmModal({
      title: '確定要刪除這則提醒？',
      centered: true,
      children: (
        <Text size="sm">
          將永久刪除「
          <Text component="span" fw={700}>
            {target?.title ?? '此提醒'}
          </Text>
          」，無法復原。
        </Text>
      ),
      labels: { confirm: '刪除', cancel: '取消' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        await apiFetch(`/reminders/${id}`, { method: 'DELETE' });
        await fetchReminders();
      },
    });
  }

  async function toggleReminderEnabled(reminder: Reminder) {
    const nextEnabled = !reminder.enabled;
    // 樂觀更新：先在前端切，失敗時 revert，省掉 fetchReminders 造成的整列閃動
    setReminders((current) =>
      current.map((item) =>
        item.id === reminder.id ? { ...item, enabled: nextEnabled } : item,
      ),
    );
    const action = reminder.enabled ? 'disable' : 'enable';
    const response = await apiFetch(`/reminders/${reminder.id}/${action}`, {
      method: 'PATCH',
    });
    if (!response.ok) {
      setReminders((current) =>
        current.map((item) =>
          item.id === reminder.id ? { ...item, enabled: reminder.enabled } : item,
        ),
      );
      setMessage({ text: '更新啟用狀態失敗', tone: 'error' });
    }
  }

  function formatDateTimeForDisplay(value: string | null) {
    if (!value) return '未設定';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '未設定';
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mi = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}/${mm}/${dd} ${hh}:${mi}`;
  }

  function describeReminderSchedule(reminder: Reminder) {
    if (reminder.scheduleType === 'one_time') {
      return `單次 · ${formatDateTimeForDisplay(reminder.oneTimeAt)}`;
    }
    const rule = reminder.recurrenceRules[0];
    if (!rule) return '重複';
    const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
    if (rule.ruleMode === 'monthly_day') {
      return `每月 ${rule.monthDay ?? '?'} 號 ${rule.timeOfDay ?? ''}`.trim();
    }
    if (rule.ruleMode === 'weekly_day') {
      const days = (rule.weekDays ?? [])
        .slice()
        .sort((a, b) => a - b)
        .map((d) => weekNames[d] ?? '?')
        .join('、');
      return `每週 ${days || '?'} ${rule.timeOfDay ?? ''}`.trim();
    }
    if (rule.ruleMode === 'interval') {
      const m = rule.intervalMinutes ?? 0;
      const intervalLabel =
        m >= 60 && m % 60 === 0 ? `${m / 60} 小時` : `${m} 分鐘`;
      const parts = [`每隔 ${intervalLabel}`];
      if (rule.activeFrom && rule.activeUntil) {
        parts.push(`${rule.activeFrom}–${rule.activeUntil}`);
      }
      if (rule.weekDays && rule.weekDays.length > 0 && rule.weekDays.length < 7) {
        const days = rule.weekDays
          .slice()
          .sort((a, b) => a - b)
          .map((d) => weekNames[d] ?? '?')
          .join('、');
        parts.push(`週${days}`);
      }
      return parts.join(' · ');
    }
    return `每日 ${rule.timeOfDay ?? '--:--'}`;
  }

  function isReminderExpired(reminder: Reminder) {
    return isOneTimeExpired(reminder, Date.now());
  }

  async function saveDisplaySetting() {
    if (!displaySetting) return;
    const response = await apiFetch('/display-settings/current', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        size: displaySetting.size,
        theme: displaySetting.theme,
        corner: displaySetting.corner,
        showContent: displaySetting.showContent,
        targetScreenId: displaySetting.targetScreenId ?? '',
        mascotMode: displaySetting.mascotMode,
        mascotIcon: displaySetting.mascotIcon,
      }),
    });
    if (!response.ok) return setMessage({ text: '顯示設定更新失敗', tone: 'error' });
    const updated = (await response.json()) as DisplaySetting;
    setSavedDisplaySetting(updated);
    setDisplaySetting(updated);
    setMessage({ text: '顯示設定已更新', tone: 'success' });
    setActiveTool('task');
    setTaskView('list');
    // popup-manager 是另一個視窗，只在自己第一次載入時抓過一次顯示設定，
    // 不會知道這裡剛存了新設定——用事件通知它重新抓一次。
    if (isTauri()) {
      import('@tauri-apps/api/event').then(({ emit }) => emit('display-settings-changed')).catch(() => {});
    }
  }

  async function createGroup() {
    const name = newGroupName.trim() || '未命名群組';
    if (name === '未分組') {
      setMessage({ text: '「未分組」為系統保留名稱，請使用其他名稱。', tone: 'error' });
      return;
    }
    try {
      const response = await apiFetch('/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (response.status === 409) {
        setMessage({ text: '此群組名已佔用，請使用其他名稱。', tone: 'error' });
        return;
      }
      if (!response.ok) throw new Error('建立群組失敗');
      const created = (await response.json()) as Group;
      setGroups((prev) => [...prev, created]);
      setSelectedGroupId(created.id);
      setShowCreateGroup(false);
      setNewGroupName('');
    } catch {
      setMessage({ text: '建立群組失敗，請確認後端狀態。', tone: 'error' });
    }
  }

  function deleteGroup(id: string, name: string) {
    const count = reminders.filter((r) => r.groupId === id).length;
    modals.openConfirmModal({
      title: `確定要刪除群組「${name}」？`,
      centered: true,
      children: (
        <Text size="sm">
          {count > 0
            ? `群組內 ${count} 則提醒不會被刪除，會自動歸入「未分組」。`
            : '此群組目前沒有提醒。'}
        </Text>
      ),
      labels: { confirm: '刪除群組', cancel: '取消' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        const res = await apiFetch(`/groups/${id}`, { method: 'DELETE' });
        if (!res.ok) {
          setMessage({ text: '刪除群組失敗，請稍後再試。', tone: 'error' });
          return;
        }
        setGroups((prev) => prev.filter((g) => g.id !== id));
        if (selectedGroupId === id) {
          setSelectedGroupId(null);
          setTaskView('list');
          setEditingId(null);
          setForm(DEFAULT_FORM);
        }
        await fetchReminders();
      },
    });
  }

  function createReminderInGroup(groupId: string | null) {
    setEditorError(null);
    setSelectedGroupId(groupId);
    setEditingId(null);
    const fresh = buildFreshForm();
    setForm(fresh);
    formSnapshotRef.current = fresh;
    setTaskView('editor');
  }

  async function renameGroup(id: string) {
    const nextName = editingGroupValue.trim();
    if (!nextName) {
      setEditingGroupId(null);
      setEditingGroupValue('');
      return;
    }
    if (nextName === '未分組') {
      setMessage({ text: '「未分組」為系統保留名稱，請使用其他名稱。', tone: 'error' });
      return;
    }
    try {
      const response = await apiFetch(`/groups/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nextName }),
      });
      if (response.status === 409) {
        setMessage({ text: '此群組名已佔用，請使用其他名稱。', tone: 'error' });
        return;
      }
      if (!response.ok) throw new Error('重命名失敗');
      const updated = (await response.json()) as Group;
      setGroups((prev) => prev.map((g) => (g.id === id ? updated : g)));
      setEditingGroupId(null);
      setEditingGroupValue('');
    } catch {
      setMessage({ text: '重命名群組失敗，請確認後端狀態。', tone: 'error' });
    }
  }

  function getGroupOf(id: string) {
    return reminders.find((r) => r.id === id)?.groupId ?? null;
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(event.active.id as string);
  }

  function handleDragCancel() {
    setActiveDragId(null);
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    if (getGroupOf(active.id as string) !== getGroupOf(over.id as string)) return;

    const oldIndex = reminders.findIndex((item) => item.id === active.id);
    const newIndex = reminders.findIndex((item) => item.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(reminders, oldIndex, newIndex);
    setReminders(reordered);

    // 連續拖曳好幾次時，每次都各自送出「完整排序」請求＋各自重新抓取，如果沒有
    // 排隊、讓上一次真正結束（存檔+重新抓取都完成）才送下一次，後端處理完成的
    // 順序不保證跟使用者操作的順序一致，最後結果可能是好幾次拖曳混在一起。
    reorderQueueRef.current = reorderQueueRef.current.then(async () => {
      try {
        const res = await apiFetch('/reminders/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: reordered.map((reminder, sortOrder) => ({ id: reminder.id, sortOrder })),
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          console.error('[reorder] failed', res.status, body);
          setMessage({ text: `排序儲存失敗（${res.status}），重新整理已還原成資料庫的順序`, tone: 'error' });
        }
      } catch (err) {
        console.error('[reorder] request error', err);
        setMessage({ text: '排序儲存失敗（連線錯誤），重新整理已還原成資料庫的順序', tone: 'error' });
      }
      await fetchReminders();
    });
    await reorderQueueRef.current;
  }

  if (!mode) return null;

  // ── 桌面版與手機版共用的區塊 ────────────────────────────────────────────
  // 手機上的按鈕/圖示放大成手指好點的尺寸（44px），桌面維持原本大小（undefined = 預設值）
  const btnSize = isMobile ? 'md' : undefined;
  const iconSize = isMobile ? 'xl' : undefined;
  const glyph = isMobile ? 18 : 14;

  const notification = message ? (
    <Notification
      color={message.tone === 'success' ? 'teal' : 'red'}
      radius="md"
      withCloseButton={message.tone === 'error'}
      onClose={() => setMessage(null)}
      style={
        isMobile
          ? {
              position: 'fixed',
              top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
              left: 12,
              right: 12,
              zIndex: 10000,
              boxShadow: 'var(--mantine-shadow-md)',
            }
          : {
              position: 'fixed',
              top: 18,
              right: 18,
              zIndex: 10000,
              maxWidth: 360,
              boxShadow: 'var(--mantine-shadow-md)',
            }
      }
    >
      <Group gap="xs" wrap="nowrap" align="center">
        <Text size="sm" style={{ flex: 1 }}>{message.text}</Text>
        {message.onRetry ? (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => { setMessage(null); message.onRetry?.(); }}
          >
            <RotateCcw size={14} />
          </ActionIcon>
        ) : null}
      </Group>
    </Notification>
  ) : null;

  // 桌面 App 的登入在背景失效（refresh token 過期 / 被撤銷）時顯示，提供重新登入
  const sessionExpiredAlert = sessionExpired && mode === 'local' ? (
    <Alert
      color="yellow"
      variant="light"
      radius="md"
      mb="md"
      withCloseButton
      onClose={() => setSessionExpired(false)}
      title={sessionExpiredTitle(reminders.length)}
    >
      <Group gap="sm" justify="space-between" wrap="nowrap">
        <Text size="sm">雲端帳號的提醒不會在這台電腦跳出，重新登入後就會恢復。</Text>
        <Button size="xs" variant="light" color="yellow" onClick={() => router.push('/login')}>
          重新登入
        </Button>
      </Group>
    </Alert>
  ) : null;

  const displayPanel = (
    <DisplayPanel
      displaySetting={displaySetting}
      onChange={setDisplaySetting}
      onSave={() => void saveDisplaySetting()}
      form={form}
      mobile={isMobile}
    />
  );

  const taskForm = (
    <TaskForm
      form={form}
      isEditing={isEditing}
      onSubmit={handleSubmit}
      onCancel={cancelEdit}
      onChange={setForm}
      errorText={editorError}
      mobile={isMobile}
    />
  );

  // 新增 / 編輯提醒：桌面置中彈窗、手機全螢幕。關閉（X、Esc、點外面、取消）都走 cancelEdit 的防呆
  const editorModal = (
    <ReminderEditorModal
      opened={activeTool === 'task' && taskView === 'editor'}
      title={isEditing ? '編輯提醒' : '新增提醒'}
      mobile={isMobile}
      closeOnEscape={!leaveConfirmOpen}
      onClose={cancelEdit}
    >
      {taskForm}
    </ReminderEditorModal>
  );

  const taskList = (
    <Stack gap="md">
        <Stack gap="sm">
          <Button
            fullWidth
            variant="default"
            size={btnSize}
            leftSection={<Plus size={16} />}
            onClick={() => {
              setShowCreateGroup((prev) => !prev);
              setNewGroupName('');
            }}
            styles={{
              root: {
                borderStyle: 'dashed',
                borderColor: 'var(--mantine-color-indigo-3)',
                background: 'var(--mantine-color-indigo-light)',
                color: 'var(--mantine-color-indigo-7)',
                fontWeight: 600,
              },
            }}
          >
            新增任務群組
          </Button>
          {showCreateGroup ? (
            <Group gap="xs" wrap="nowrap">
              <TextInput
                style={{ flex: 1 }}
                placeholder="未命名群組"
                value={newGroupName}
                autoFocus
                onChange={(event) => setNewGroupName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    createGroup();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setShowCreateGroup(false);
                    setNewGroupName('');
                  }
                }}
              />
              <Button variant="default" size={btnSize} onClick={() => setShowCreateGroup(false)}>
                取消
              </Button>
              <Button size={btnSize} onClick={createGroup}>建立</Button>
            </Group>
          ) : null}
        </Stack>

        {groupedView.length === 0 ? (
          <Paper className="surface-subtle" radius="md" p="xl">
            <Stack gap="sm" align="center" ta="center">
              <ThemeIcon size={56} radius="xl" variant="light" color="indigo">
                <BellPlus size={28} />
              </ThemeIcon>
              <div>
                <Text fw={700} size="md">
                  還沒有任何提醒
                </Text>
                <Text c="dimmed" size="sm" mt={4}>
                  可以直接新增第一則提醒，或先建立群組做分類管理。
                </Text>
              </div>
              <Group gap="xs" mt={4}>
                <Button
                  leftSection={<Plus size={14} />}
                  onClick={() => createReminderInGroup(null)}
                >
                  立即新增提醒
                </Button>
                <Button
                  variant="default"
                  leftSection={<Plus size={14} />}
                  onClick={() => {
                    setShowCreateGroup(true);
                    setNewGroupName('');
                  }}
                >
                  建立群組
                </Button>
              </Group>
            </Stack>
          </Paper>
        ) : null}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          // 關掉水平 autoscroll：cursor 拖到右邊時不要把畫面整個往右捲，
          // 避免看到 body 邊界外的空白；垂直保留 0.2 讓長列表能自動捲動
          autoScroll={{ threshold: { x: 0, y: 0.2 } }}
          // 強制兩種 measure 都用真實 getBoundingClientRect，並每次拖曳都重新量。
          // 預設的 measure 會被 ancestor 的 transform/containing block 干擾
          // （globals.css 的 surface-fade-in animation+both 在 surface 元素上殘留
          // transform: translateY(0)，這雖然視覺等於沒位移，但會建立新的 containing
          // block，使 dnd-kit 內部 rect 計算偏移到「左欄寬度」的位置）。
          measuring={{
            draggable: { measure: getRectFromNode },
            droppable: {
              strategy: MeasuringStrategy.Always,
              measure: getRectFromNode,
            },
          }}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          {groupedView.map((group) => (
          <Paper key={group.id ?? 'ungrouped'} className="surface" radius="md" p="md">
            <Stack gap="sm">
              <Group justify="space-between" align="center" wrap="nowrap">
                {editingGroupId !== null && editingGroupId === group.id ? (
                  <TextInput
                    size="sm"
                    style={{ flex: 1 }}
                    value={editingGroupValue}
                    autoFocus
                    onChange={(event) => setEditingGroupValue(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void renameGroup(group.id!);
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setEditingGroupId(null);
                        setEditingGroupValue('');
                      }
                    }}
                    onBlur={() => {
                      // 沒改過名稱就點旁邊空白：視同取消編輯，不用特地按「取消」
                      if (editingGroupValue === group.name) {
                        setEditingGroupId(null);
                        setEditingGroupValue('');
                      }
                    }}
                  />
                ) : (
                  <Text fw={700}>
                    {group.name}
                  </Text>
                )}
                {group.id !== null ? (
                  <Group gap={4} wrap="nowrap">
                    {editingGroupId !== null && editingGroupId === group.id ? (
                      <>
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() => {
                            setEditingGroupId(null);
                            setEditingGroupValue('');
                          }}
                        >
                          取消
                        </Button>
                        <Button size="xs" onClick={() => void renameGroup(group.id!)}>
                          儲存
                        </Button>
                      </>
                    ) : (
                      <>
                        <Tooltip label="編輯群組名稱" disabled={isMobile}>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size={iconSize}
                            aria-label="編輯群組名稱"
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setEditingGroupValue(group.name);
                            }}
                          >
                            <PenLine size={glyph} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label="刪除群組" disabled={isMobile}>
                          <ActionIcon
                            variant="subtle"
                            color="red"
                            size={iconSize}
                            aria-label="刪除群組"
                            onClick={() => deleteGroup(group.id!, group.name)}
                          >
                            <Trash2 size={glyph} />
                          </ActionIcon>
                        </Tooltip>
                      </>
                    )}
                  </Group>
                ) : null}
              </Group>

              <Button
                variant="subtle"
                size={isMobile ? 'md' : 'sm'}
                leftSection={<Plus size={14} />}
                onClick={() => createReminderInGroup(group.id)}
                style={{ alignSelf: 'flex-start' }}
              >
                新增提醒
              </Button>

              {group.items.length === 0 ? (
                <Text c="dimmed" size="sm" pl="xs">
                  此群組目前無提醒項目
                </Text>
              ) : (
                <SortableContext
                  items={group.items.map((item) => item.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <Stack gap="xs">
                    {group.items.map((item) => (
                      <SortableReminderRow
                        key={item.id}
                        id={item.id}
                        title={item.title}
                        scheduleSummary={describeReminderSchedule(item)}
                        enabled={item.enabled}
                        expired={isReminderExpired(item)}
                        onToggle={() => void toggleReminderEnabled(item)}
                        onEdit={() => {
                          beginEdit(item);
                        }}
                        onDelete={() => deleteReminder(item.id)}
                        mobile={isMobile}
                      />
                    ))}
                  </Stack>
                </SortableContext>
              )}
            </Stack>
          </Paper>
          ))}
          <DragOverlay dropAnimation={dropAnimation} zIndex={10000}>
            {activeReminder ? (
              <ReminderRowOverlay
                title={activeReminder.title}
                scheduleSummary={describeReminderSchedule(activeReminder)}
                enabled={activeReminder.enabled}
                expired={isReminderExpired(activeReminder)}
              />
            ) : null}
          </DragOverlay>
        </DndContext>
    </Stack>
  );

  const showMoveToCloud =
    authUser !== null && localCounts !== null && (localCounts.reminders > 0 || localCounts.groups > 0);

  // 修改密碼（只在已登入時有入口）；成功後其他裝置登出、這台換成新 token
  const changePasswordModal = (
    <ChangePasswordModal
      opened={changePasswordOpen && authUser !== null}
      fullScreen={isMobile}
      onClose={() => setChangePasswordOpen(false)}
      onSuccess={() => {
        setChangePasswordOpen(false);
        setMessage({ text: '密碼已更新，其他裝置需要用新密碼重新登入', tone: 'success' });
      }}
    />
  );

  if (isMobile) {
    return (
      <>
      {changePasswordModal}
      {editorModal}
      <MobileShell
        email={authUser?.email ?? '本機模式'}
        activeTool={activeTool}
        statusText={statusText}
        colorScheme={mounted ? colorScheme : 'light'}
        onToggleColorScheme={() => setColorScheme(colorScheme === 'dark' ? 'light' : 'dark')}
        onLogout={handleLogout}
        onChangePassword={authUser ? () => setChangePasswordOpen(true) : undefined}
        onSelectTask={switchToTaskTool}
        onSelectDisplay={switchToDisplayTool}
        notification={notification}
      >
        {activeTool === 'display' ? displayPanel : taskList}
      </MobileShell>
      </>
    );
  }

  return (
    <Box component="main" p="md" mih="100vh">
      {notification}
      {changePasswordModal}
      {editorModal}

      <Box style={{ display: 'flex', alignItems: 'flex-start' }}>
        {/* ── 側邊欄（sticky wrapper + Divider 放在一起，確保分隔線跟 sidebar 等高） ── */}
        <Box
          style={{
            position: 'sticky',
            top: 16,
            height: 'calc(100vh - 32px)',
            flexShrink: 0,
            display: 'flex',
          }}
        >
          <Box
            p="xs"
            style={{
              width: sidebarCollapsed ? 80 : 160,
              transition: 'width 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              height: '100%',
            }}
          >
          {/* 頂部 logo + 收合按鈕 */}
          <Group
            justify={sidebarCollapsed ? 'center' : 'space-between'}
            wrap="nowrap"
            mb="xs"
            px={2}
            style={{ minHeight: 36 }}
          >
            {sidebarCollapsed ? (
              <Tooltip label="展開側邊欄" position="right">
                <ActionIcon
                  variant="subtle"
                  color="indigo"
                  size="lg"
                  onClick={() => {
                    setSidebarCollapsed(false);
                    window.localStorage.setItem('remindme:sidebar-collapsed', '0');
                  }}
                >
                  <BellRing size={20} />
                </ActionIcon>
              </Tooltip>
            ) : (
              <>
                <Group gap={6} wrap="nowrap">
                  <BellRing size={18} color="var(--mantine-color-indigo-6)" />
                  <Text fw={700} c="indigo.7" size="sm" style={{ whiteSpace: 'nowrap' }}>
                    RemindMe
                  </Text>
                </Group>
                <Tooltip label="收合側邊欄">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    onClick={() => {
                      setSidebarCollapsed(true);
                      window.localStorage.setItem('remindme:sidebar-collapsed', '1');
                    }}
                  >
                    <PanelLeftClose size={15} />
                  </ActionIcon>
                </Tooltip>
              </>
            )}
          </Group>

          {/* 導航項目 */}
          <Stack gap={4} style={{ flex: 1 }}>
            {sidebarCollapsed ? (
              <>
                <Tooltip label="顯示工具" position="right">
                  <ActionIcon
                    variant={activeTool === 'display' ? 'filled' : 'subtle'}
                    color="indigo"
                    size="lg"
                    style={{ width: '100%', borderRadius: 'var(--mantine-radius-md)' }}
                    onClick={switchToDisplayTool}
                  >
                    <Monitor size={17} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="任務工具" position="right">
                  <ActionIcon
                    variant={activeTool === 'task' ? 'filled' : 'subtle'}
                    color="indigo"
                    size="lg"
                    style={{ width: '100%', borderRadius: 'var(--mantine-radius-md)' }}
                    onClick={switchToTaskTool}
                  >
                    <ListTodo size={17} />
                  </ActionIcon>
                </Tooltip>
              </>
            ) : (
              <>
                <NavLink
                  label="顯示工具"
                  leftSection={<Monitor size={16} />}
                  active={activeTool === 'display'}
                  variant="filled"
                  color="indigo"
                  onClick={switchToDisplayTool}
                  styles={{ root: { borderRadius: 'var(--mantine-radius-md)' }, label: { whiteSpace: 'nowrap' } }}
                />
                <NavLink
                  label="任務工具"
                  leftSection={<ListTodo size={16} />}
                  active={activeTool === 'task'}
                  variant="filled"
                  color="indigo"
                  onClick={switchToTaskTool}
                  styles={{ root: { borderRadius: 'var(--mantine-radius-md)' }, label: { whiteSpace: 'nowrap' } }}
                />
              </>
            )}
          </Stack>

          {/* 底部：載入狀態 + 目前模式（帳號 email 或「本機模式」）+ 登出 / 登入 + 暗色切換 */}
          <Stack gap={4} pt="xs" align="center">
            {statusText && !sidebarCollapsed ? (
              <Text c="dimmed" size="xs">{statusText}</Text>
            ) : null}
            {authUser ? (
              sidebarCollapsed ? (
                <Tooltip label={`目前登入：${authUser.email}`} position="right">
                  <ThemeIcon variant="light" color="indigo" size="md" radius="xl">
                    <UserRound size={15} />
                  </ThemeIcon>
                </Tooltip>
              ) : (
                <Tooltip label={authUser.email} openDelay={400}>
                  <Group gap={6} wrap="nowrap" w="100%" px={4}>
                    <UserRound size={14} color="var(--mantine-color-dimmed)" style={{ flexShrink: 0 }} />
                    <Text size="xs" c="dimmed" truncate="end" style={{ minWidth: 0 }}>
                      {authUser.email}
                    </Text>
                  </Group>
                </Tooltip>
              )
            ) : sidebarCollapsed ? (
              <Tooltip label="本機模式：提醒存在這台電腦" position="right">
                <ThemeIcon variant="light" color="gray" size="md" radius="xl">
                  <HardDrive size={15} />
                </ThemeIcon>
              </Tooltip>
            ) : (
              <Tooltip label="提醒存在這台電腦，不會同步到其他裝置" openDelay={400}>
                <Group gap={6} wrap="nowrap" w="100%" px={4}>
                  <HardDrive size={14} color="var(--mantine-color-dimmed)" style={{ flexShrink: 0 }} />
                  <Text size="xs" c="dimmed" truncate="end" style={{ minWidth: 0 }}>
                    本機模式
                  </Text>
                </Group>
              </Tooltip>
            )}
            {authUser ? (
              sidebarCollapsed ? (
                <>
                  {showMoveToCloud ? (
                    <Tooltip label={moveToCloudButtonLabel(localCounts.reminders)} position="right">
                      <ActionIcon
                        variant="subtle"
                        color="indigo"
                        size="md"
                        loading={moving}
                        disabled={moving}
                        onClick={() => void handleMoveToCloud()}
                        aria-label={moveToCloudButtonLabel(localCounts.reminders)}
                      >
                        <CloudUpload size={16} />
                      </ActionIcon>
                    </Tooltip>
                  ) : null}
                  <Tooltip label="修改密碼" position="right">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="md"
                      onClick={() => setChangePasswordOpen(true)}
                      aria-label="修改密碼"
                    >
                      <KeyRound size={16} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="登出" position="right">
                    <ActionIcon variant="subtle" color="gray" size="md" onClick={handleLogout} disabled={moving} aria-label="登出">
                      <LogOut size={16} />
                    </ActionIcon>
                  </Tooltip>
                </>
              ) : (
                <>
                {showMoveToCloud ? (
                  <Button
                    variant="light"
                    color="indigo"
                    size="xs"
                    fullWidth
                    loading={moving}
                    disabled={moving}
                    leftSection={<CloudUpload size={14} />}
                    onClick={() => void handleMoveToCloud()}
                  >
                    {moveToCloudButtonLabel(localCounts.reminders)}
                  </Button>
                ) : null}
                <Button
                  variant="subtle"
                  color="gray"
                  size="xs"
                  fullWidth
                  leftSection={<KeyRound size={14} />}
                  onClick={() => setChangePasswordOpen(true)}
                >
                  修改密碼
                </Button>
                <Button
                  variant="subtle"
                  color="gray"
                  size="xs"
                  fullWidth
                  leftSection={<LogOut size={14} />}
                  disabled={moving}
                  onClick={handleLogout}
                >
                  登出
                </Button>
                </>
              )
            ) : sidebarCollapsed ? (
              <Tooltip label="登入以使用雲端同步" position="right">
                <ActionIcon variant="subtle" color="indigo" size="md" onClick={handleLoginClick} aria-label="登入以使用雲端同步">
                  <LogIn size={16} />
                </ActionIcon>
              </Tooltip>
            ) : (
              <Button
                variant="light"
                color="indigo"
                size="xs"
                fullWidth
                leftSection={<LogIn size={14} />}
                onClick={handleLoginClick}
              >
                登入以使用雲端同步
              </Button>
            )}
            <Tooltip label={mounted && colorScheme === 'dark' ? '切換為亮色模式' : '切換為暗色模式'} position="right">
              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                onClick={() => setColorScheme(colorScheme === 'dark' ? 'light' : 'dark')}
              >
                {mounted && colorScheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </ActionIcon>
            </Tooltip>
          </Stack>
          </Box>

          <Divider orientation="vertical" />
        </Box>

        {/* ── 內容區 ── */}
        <Box p="md" style={{ flex: 1, minWidth: 0 }}>
          {sessionExpiredAlert}
          {/* 新增 / 編輯提醒在 editorModal 裡，清單一直留在後面 */}
          {activeTool === 'display' ? displayPanel : taskList}
        </Box>
      </Box>

    </Box>
  );
}
