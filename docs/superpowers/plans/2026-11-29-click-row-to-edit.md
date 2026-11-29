# 點提醒列就開編輯彈窗 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 點提醒列就在主視窗內的彈窗編輯提醒（新增也用彈窗），儲存只有在排程或結束條件變動時才重置延後與已響次數。

**Architecture:** 後端（NestJS）與桌面本機引擎（Rust `local_api`）各加一個「新舊排程是否不同」的比對函式，只有不同才重置；前端沿用 `page.tsx` 既有的 `taskView` / 防呆 / 草稿還原，把表單改放進共用的 `ReminderEditorModal`（桌面置中、手機全螢幕），錯誤訊息改顯示在彈窗內固定的底部按鈕列上方，提醒列整列可點、可用鍵盤開啟。

**Tech Stack:** NestJS 11 + Prisma（jest）、Rust + rusqlite（cargo test）、Next.js + Mantine 9.1.1 + dnd-kit（jest，node 環境、只有純函式測試）

**Spec:** `docs/superpowers/specs/2026-11-29-click-row-to-edit-design.md`

## Global Constraints

- 分支 `feat/click-row-to-edit`；不要 commit `.claude/`、`.superpowers/`，也不要 commit `package-lock.json` 的變動
- commit 訊息用中文，格式沿用 repo：`feat(backend): …`、`feat(tauri): …`、`feat(frontend): …`、`docs: …`
- 前端：寫程式前先讀 `frontend/node_modules/next/dist/docs/` 中相關指南（`frontend/AGENTS.md`：「This is NOT the Next.js you know」）
- 不新增任何套件
- 重置規則雲端與本機必須一致：**會重置** `scheduleType`、`oneTimeAt`、`recurrenceRules`、`endAt`、`maxOccurrences`；**不會重置** `title`、`content`、`groupId`、`autoCloseEnabled`、`autoCloseSeconds`、`snoozeDefaultSeconds`、`enabled`
- 比對：比值不比「有沒有送」；時間用毫秒比；規則的 null / undefined / 省略 / 空陣列視為相同，`weekDays` 不看順序；規則清單依序逐條比
- 「重置」= 現有行為（雲端 `schedulerService.resetReminder(id)`；本機 `"snoozeUntil" = NULL, "fireCount" = 0` + `db.clear_fired(id)`）；沒變動就完全不碰這些狀態
- 固定文字：彈窗標題「新增提醒」／「編輯提醒」；按鈕「取消」、「建立提醒」／「更新提醒」；離開確認沿用「確定要離開嗎？」／「提醒尚未編輯完畢，確定要離開嗎？」／「確定離開」／「繼續編輯」；404「找不到這則提醒或所選的群組，可能已在其他裝置上刪除，已重新載入清單。」；成功「提醒建立成功」／「提醒更新成功」
- 驗證指令：後端 `cd backend && npx jest`；前端 `cd frontend && npx tsc --noEmit && npx eslint . && npx jest`；Rust `cd src-tauri && cargo test --lib`
- 既有、不用處理：前端 lint 2 個 warning（`postcss.config.mjs`、popup-manager `hovered`）

## Review Focus

1. 離開確認開著時按 Esc：只關掉確認、回到編輯彈窗，內容保留，不會再跳第二個確認（Mantine 每個開著的 modal 都在 window 上聽 Esc）→ Task 4 的 `closeOnEscape={!leaveConfirmOpen}` + 手動驗證
2. 前端照常送完整 payload、排程其實沒變（規則一樣但 `weekDays` 順序不同、`oneTimeAt` 同一時間不同 ISO 寫法、`maxOccurrences` null）→ 不可重置 → Task 1、Task 2 測試
3. 單次提醒延後中只改標題 → 延後保留，之後照樣會響（這次要修的 bug 本身）→ Task 1、Task 2 測試
4. 點列上的啟用、刪除、拖曳把手不開彈窗；焦點在列內按鈕時按 Enter 只觸發那個按鈕 → Task 3 測試 + 手動
5. 長表單捲到上面時儲存失敗：錯誤訊息不用捲動就看得到，彈窗不關、內容保留；404 照舊重新抓清單 → Task 4 測試 + 手動

---

### Task 1: 後端只在排程變動時重置

**Files:**
- Create: `backend/src/reminders/schedule-change.ts`
- Create: `backend/src/reminders/schedule-change.spec.ts`
- Modify: `backend/src/reminders/reminders.service.ts:186-192`（`update` 的 `resetReminder` 呼叫）
- Modify: `backend/src/reminders/reminders.service.spec.ts`
- Modify: `docs/architecture.md:294`（`PATCH /reminders/:id` 那列）

**Interfaces:**
- Produces:
  ```ts
  export type ScheduleRuleSnapshot = {
    ruleMode: string;
    monthDay?: number | null;
    weekDays?: number[] | null;
    timeOfDay?: string | null;
    intervalMinutes?: number | null;
    activeFrom?: string | null;
    activeUntil?: string | null;
  };
  export type ScheduleSnapshot = {
    scheduleType: string;
    oneTimeAt: Date | null;
    endAt: Date | null;
    maxOccurrences: number | null;
    recurrenceRules: ScheduleRuleSnapshot[];
  };
  export function scheduleChanged(before: ScheduleSnapshot, after: ScheduleSnapshot): boolean;
  ```

- [ ] **Step 1: 寫 `schedule-change.spec.ts`（失敗）**

```ts
const base: ScheduleSnapshot = {
  scheduleType: 'recurring',
  oneTimeAt: null,
  endAt: null,
  maxOccurrences: 3,
  recurrenceRules: [{ ruleMode: 'weekly_day', weekDays: [1, 3], timeOfDay: '09:00',
    monthDay: null, intervalMinutes: null, activeFrom: null, activeUntil: null }],
};

it('完全相同 → false', () => expect(scheduleChanged(base, { ...base })).toBe(false));
it('weekDays 順序不同、省略的欄位視為 null → false', () => {
  expect(scheduleChanged(base, { ...base,
    recurrenceRules: [{ ruleMode: 'weekly_day', weekDays: [3, 1], timeOfDay: '09:00' }] })).toBe(false);
});
it('weekDays null / 省略 / [] 相同 → false', () => {
  const daily = { ...base, recurrenceRules: [{ ruleMode: 'daily_time', timeOfDay: '09:00', weekDays: [] }] };
  expect(scheduleChanged(daily, { ...daily, recurrenceRules: [{ ruleMode: 'daily_time', timeOfDay: '09:00' }] })).toBe(false);
  expect(scheduleChanged(daily, { ...daily, recurrenceRules: [{ ruleMode: 'daily_time', timeOfDay: '09:00', weekDays: null }] })).toBe(false);
});
it('同一時間不同 ISO 寫法 → false', () => {
  const one = { ...base, scheduleType: 'one_time', oneTimeAt: new Date('2026-05-20T03:00:00.000Z') };
  expect(scheduleChanged(one, { ...one, oneTimeAt: new Date('2026-05-20T03:00:00Z') })).toBe(false);
});
it.each([
  ['timeOfDay', { recurrenceRules: [{ ...base.recurrenceRules[0], timeOfDay: '09:30' }] }],
  ['weekDays', { recurrenceRules: [{ ...base.recurrenceRules[0], weekDays: [1, 3, 5] }] }],
  ['多一條規則', { recurrenceRules: [...base.recurrenceRules, { ruleMode: 'daily_time', timeOfDay: '10:00' }] }],
  ['ruleMode', { recurrenceRules: [{ ruleMode: 'interval', intervalMinutes: 30 }] }],
  ['maxOccurrences 改值', { maxOccurrences: 5 }],
  ['maxOccurrences 清掉', { maxOccurrences: null }],
  ['endAt', { endAt: new Date('2026-12-31T00:00:00.000Z') }],
  ['scheduleType', { scheduleType: 'one_time', oneTimeAt: new Date('2026-05-20T03:00:00.000Z') }],
])('%s 變動 → true', (_name, patch) => expect(scheduleChanged(base, { ...base, ...patch })).toBe(true));
```

- [ ] **Step 2:** `cd backend && npx jest src/reminders/schedule-change.spec.ts` → FAIL（模組不存在）
- [ ] **Step 3: 實作 `scheduleChanged`**：日期用 `getTime()`（兩邊都 null 才算相同）；每條規則正規化成 `{ ruleMode, monthDay ?? null, weekDays: [...(weekDays ?? [])].sort((a, b) => a - b), timeOfDay ?? null, intervalMinutes ?? null, activeFrom ?? null, activeUntil ?? null }` 後依序比對、長度不同即不同。
- [ ] **Step 4:** 同上指令 → PASS
- [ ] **Step 5: 在 `reminders.service.spec.ts` 加兩個 `update` 測試（失敗）**——在測試內把一筆完整的提醒 push 進 `prisma.reminders`（不要改 `makePrisma` 的預設兩筆，`findAll` 的既有斷言才不會變）：

```ts
const full = { id: 'rC', userId: 'A', title: 't', content: '', scheduleType: 'recurring',
  oneTimeAt: null, endAt: null, maxOccurrences: 3, enabled: true, autoCloseEnabled: false,
  autoCloseSeconds: 10, snoozeDefaultSeconds: 300, group: null,
  recurrenceRules: [{ ruleMode: 'daily_time', timeOfDay: '09:00', monthDay: null, weekDays: [],
    intervalMinutes: null, activeFrom: null, activeUntil: null }] };

it('update 只改標題（照前端送完整排程）→ 不重置延後與 fireCount', async () => {
  prisma.reminders.push(full as any);
  await svc.update('A', 'rC', { title: '新標題', scheduleType: ScheduleType.RECURRING,
    recurrenceRules: [{ ruleMode: 'daily_time' as any, timeOfDay: '09:00' }],
    endAt: null as any, maxOccurrences: 3 });
  expect(scheduler.resetReminder).not.toHaveBeenCalled();
});

it('update 改時間 → 重置', async () => {
  prisma.reminders.push(full as any);
  await svc.update('A', 'rC', { recurrenceRules: [{ ruleMode: 'daily_time' as any, timeOfDay: '10:00' }] });
  expect(scheduler.resetReminder).toHaveBeenCalledWith('rC');
});
```

- [ ] **Step 6:** `cd backend && npx jest src/reminders` → 第一個新測試 FAIL（目前每次都重置）
- [ ] **Step 7: 改 `update`**：`before` 取自 `current`；`after` 用跟寫入 payload 相同的合併規則（`scheduleType = dto ?? current`；`oneTimeAt` / `endAt`：`dto.x !== undefined ? (dto.x ? new Date(dto.x) : null) : current.x`；`maxOccurrences`：`dto !== undefined ? dto : current`；`recurrenceRules = dto.recurrenceRules ?? current.recurrenceRules`）；`prisma.reminder.update` 之後只有 `scheduleChanged(before, after)` 為 true 才 `await this.schedulerService.resetReminder(id)`。更新 `resetReminder` 上方註解（`scheduler.service.ts:236`）為「排程或結束條件被修改時…」。
- [ ] **Step 8:** `cd backend && npx jest` → 全部 PASS
- [ ] **Step 9: 文件**：`docs/architecture.md` 的 `| PATCH | /reminders/:id | 更新提醒 |` 改成 `更新提醒（只有 scheduleType、oneTimeAt、recurrenceRules、endAt、maxOccurrences 變動時才重置延後與 fireCount）`
- [ ] **Step 10: Commit**

```bash
git add backend/src/reminders/schedule-change.ts backend/src/reminders/schedule-change.spec.ts \
  backend/src/reminders/reminders.service.ts backend/src/reminders/reminders.service.spec.ts \
  backend/src/scheduler/scheduler.service.ts docs/architecture.md
git commit -m "feat(backend): 只在排程或結束條件變動時重置延後與 fireCount"
```

---

### Task 2: 本機 PATCH 同規則

**Files:**
- Modify: `src-tauri/src/local_api.rs:877-981`（`reminders_update`）與同檔測試 `update_merges_and_resets_state`（:1603）

**Interfaces:**
- Produces（檔內私有）：
  ```rust
  fn schedule_changed(current: &ReminderRow, schedule_type: &str, one_time_at: Option<i64>,
      end_at: Option<i64>, max_occurrences: Option<i64>, rules: &[RuleInput]) -> bool
  ```

- [ ] **Step 1: 改測試（失敗）**
  - `update_merges_and_resets_state` 改名 `update_merges_fields`：第一次 PATCH（只改 `content`）後改成斷言**保留**：`body["fireCount"] == 2`、`!db.fired.is_empty()`、`snoozeUntil == Some(1)`；第二次 PATCH（`maxOccurrences: null` + 換成 interval 規則）後加斷言 `body["fireCount"] == 0`、`db.fired.is_empty()`。其餘既有斷言不變。
  - 新增 `update_like_frontend_without_schedule_change_keeps_fire_state`：建 recurring `weekly_day` `weekDays [1, 3]` `09:00`、`maxOccurrences 3`；設 `fireCount = 2`、`snoozeUntil = 1`、`db.fired.insert(format!("{id}-x"), NOW)`；PATCH `{ "title": "新", "content": "c", "scheduleType": "recurring", "recurrenceRules": [{ "ruleMode": "weekly_day", "weekDays": [3, 1], "timeOfDay": "09:00" }], "endAt": null, "maxOccurrences": 3 }` → `fireCount == 2`、`snoozeUntil == Some(1)`、`fired` 非空
  - 新增 `update_one_time_title_only_keeps_snooze`：`create_one_time`（`oneTimeAt` `2026-05-20T03:00:00.000Z`）；設 `snoozeUntil = 1`；PATCH `{ "title": "改錯字", "scheduleType": "one_time", "oneTimeAt": "2026-05-20T03:00:00Z", "endAt": null, "maxOccurrences": null }` → `snoozeUntil == Some(1)`
  - 新增 `update_schedule_change_resets_fire_state`：建跟上面同樣的 weekly 提醒；對下列每個 patch，先設回 `fireCount = 2`、`snoozeUntil = 1`、`fired` 一筆，PATCH 後斷言 `fireCount == 0`、`snoozeUntil == None`、`fired` 為空：
    - `{ "recurrenceRules": [{ "ruleMode": "weekly_day", "weekDays": [1, 3], "timeOfDay": "09:30" }] }`
    - `{ "maxOccurrences": 5 }`
    - `{ "endAt": "2026-12-31T00:00:00.000Z" }`
    - `{ "scheduleType": "one_time", "oneTimeAt": "2026-05-21T00:00:00Z" }`
- [ ] **Step 2:** `cd src-tauri && cargo test --lib local_api::tests::update` → 新測試 FAIL
- [ ] **Step 3: 實作**：`schedule_changed` 依 Global Constraints 的比對規則（`RuleInput.week_days: None` 等同空陣列、排序後比；`RuleRow` 同樣正規化）；在 `reminders_update` 裡用已算好的 `schedule_type`、`one_time_at`、`end_at`、`max_occurrences`、`merged_rules` 算出 `reset`（在 `schedule_type` 被 move 進 `params!` 之前算）；SQL 只有 `reset` 時才把 `"snoozeUntil"` 設 NULL、`"fireCount"` 設 0（寫法自選，例如 `CASE WHEN ?14 THEN … ELSE "fireCount" END`），`db.clear_fired(id)` 也只在 `reset` 時呼叫。更新那行 SQL 註解。
- [ ] **Step 4:** `cd src-tauri && cargo test --lib` → 全部 PASS
- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/local_api.rs
git commit -m "feat(tauri): 本機 PATCH 只在排程或結束條件變動時重置延後與 fireCount"
```

---

### Task 3: 提醒列整列可點、可用鍵盤開啟

**Files:**
- Create: `frontend/src/lib/reminderRow.ts`
- Create: `frontend/src/lib/reminderRow.test.ts`
- Modify: `frontend/src/components/SortableReminderRow.tsx`
- Modify: `frontend/src/app/globals.css`（`.surface-interactive` 附近，:98）

**Interfaces:**
- Produces:
  ```ts
  /** key 為 null 代表滑鼠點擊；fromInnerControl 代表事件來自列內的按鈕（啟用、刪除、拖曳把手）。 */
  export function rowActivationOpensEditor(key: string | null, fromInnerControl: boolean): boolean;
  ```
- `SortableReminderRow` 的 props 不變（`onEdit` 照舊，`page.tsx` 不用改）

- [ ] **Step 1: 寫 `reminderRow.test.ts`（失敗）**

```ts
it('點列開啟', () => expect(rowActivationOpensEditor(null, false)).toBe(true));
it('點列內按鈕不開', () => expect(rowActivationOpensEditor(null, true)).toBe(false));
it('列本身按 Enter / Space 開啟', () => {
  expect(rowActivationOpensEditor('Enter', false)).toBe(true);
  expect(rowActivationOpensEditor(' ', false)).toBe(true);
});
it('焦點在列內按鈕時按 Enter 不開（只觸發該按鈕）', () => expect(rowActivationOpensEditor('Enter', true)).toBe(false));
it('其他按鍵不開', () => {
  expect(rowActivationOpensEditor('Tab', false)).toBe(false);
  expect(rowActivationOpensEditor('a', false)).toBe(false);
});
```

- [ ] **Step 2:** `cd frontend && npx jest src/lib/reminderRow.test.ts` → FAIL
- [ ] **Step 3: 實作 `rowActivationOpensEditor`**（`fromInnerControl` → false；`null`、`'Enter'`、`' '` → true；其他 → false）
- [ ] **Step 4:** 同上 → PASS
- [ ] **Step 5: 改 `SortableReminderRow.tsx`**
  - `RowContent` 拿掉鉛筆按鈕與 `PenLine` import、`onEdit` prop
  - `SortableReminderRow` 的 `Paper` 加 `role="button"`、`tabIndex={0}`、`aria-label={`編輯提醒「${title}」`}`
  - `onClick`：`fromInnerControl` = 點擊目標往上找到的 `button` 元素存在且在這一列裡（`currentTarget.contains`）；`rowActivationOpensEditor(null, fromInnerControl)` 為 true 才 `onEdit()`
  - `onKeyDown`：`fromInnerControl = event.target !== event.currentTarget`；為 true 時 `preventDefault()`（Space 不捲動頁面）並 `onEdit()`
  - `ReminderRowOverlay` 不加這些（它只是拖曳中的漂浮卡）
- [ ] **Step 6: globals.css**：`.surface-interactive:focus-visible { outline: 2px solid var(--mantine-color-indigo-5); outline-offset: 2px; }`
- [ ] **Step 7:** `cd frontend && npx tsc --noEmit && npx eslint . && npx jest` → 0 錯誤（2 個既有 warning）、全部 PASS
- [ ] **Step 8: Commit**

```bash
git add frontend/src/lib/reminderRow.ts frontend/src/lib/reminderRow.test.ts \
  frontend/src/components/SortableReminderRow.tsx frontend/src/app/globals.css
git commit -m "feat(frontend): 點提醒列就開編輯，拿掉鉛筆按鈕，可用 Tab + Enter 開啟"
```

---

### Task 4: 新增／編輯改成彈窗，錯誤顯示在彈窗內

**Files:**
- Create: `frontend/src/components/ReminderEditorModal.tsx`
- Create: `frontend/src/lib/reminderSaveError.ts`
- Create: `frontend/src/lib/reminderSaveError.test.ts`
- Modify: `frontend/src/components/TaskForm.tsx:275-808`（props、標題、底部按鈕列）
- Modify: `frontend/src/components/MobileShell.tsx`（移除編輯彈窗相關 props 與 `Modal`）
- Modify: `frontend/src/app/page.tsx`（`readErrorMessage` :706、`handleSubmit` :713、`beginEdit` :761、`confirmLeaveEditor` :837、`createReminderInGroup` :1069、`taskForm` :1240、手機分支 :1516、桌面內容區 :1813-1835、`ArrowLeft` import :43）
- Modify: `frontend/src/app/globals.css`

**Interfaces:**
- Produces:
  ```ts
  // reminderSaveError.ts
  export const REMINDER_NOT_FOUND_TEXT: string;
  /** 2xx 回 null；404 回 REMINDER_NOT_FOUND_TEXT；其他：data.message 是字串就用它，否則「{更新|建立}提醒失敗，請檢查欄位」 */
  export function reminderSaveErrorText(status: number, data: unknown, isEditing: boolean): string | null;
  export function reminderSaveNetworkErrorText(isEditing: boolean): string; // 「{更新|建立}提醒失敗，請確認後端狀態。」
  export function reminderSaveCancelledText(isEditing: boolean): string;    // 「已取消{更新|建立}提醒」

  // ReminderEditorModal.tsx
  export function ReminderEditorModal(props: {
    opened: boolean; title: string; mobile: boolean; closeOnEscape: boolean;
    onClose: () => void; children: ReactNode;
  });

  // TaskForm props 變更：onCancelEdit → onCancel，新增 errorText: string | null
  ```

- [ ] **Step 1: 寫 `reminderSaveError.test.ts`（失敗）**

```ts
expect(REMINDER_NOT_FOUND_TEXT).toBe('找不到這則提醒或所選的群組，可能已在其他裝置上刪除，已重新載入清單。');
expect(reminderSaveErrorText(200, {}, true)).toBeNull();
expect(reminderSaveErrorText(201, {}, false)).toBeNull();
expect(reminderSaveErrorText(404, { message: 'Not Found' }, true)).toBe(REMINDER_NOT_FOUND_TEXT);
expect(reminderSaveErrorText(400, { message: '單次提醒必須提供 oneTimeAt' }, false)).toBe('單次提醒必須提供 oneTimeAt');
expect(reminderSaveErrorText(400, { message: ['a', 'b'] }, true)).toBe('更新提醒失敗，請檢查欄位');
expect(reminderSaveErrorText(500, null, false)).toBe('建立提醒失敗，請檢查欄位');
expect(reminderSaveNetworkErrorText(true)).toBe('更新提醒失敗，請確認後端狀態。');
expect(reminderSaveNetworkErrorText(false)).toBe('建立提醒失敗，請確認後端狀態。');
expect(reminderSaveCancelledText(true)).toBe('已取消更新提醒');
expect(reminderSaveCancelledText(false)).toBe('已取消建立提醒');
```

- [ ] **Step 2:** `cd frontend && npx jest src/lib/reminderSaveError.test.ts` → FAIL
- [ ] **Step 3: 實作 `reminderSaveError.ts`** → Step 2 指令 PASS
- [ ] **Step 4: `ReminderEditorModal`**：Mantine `Modal`；`title` 用 `<Text fw={700} size="lg" c="indigo.8">`；`closeButtonProps={{ 'aria-label': '關閉' }}`；`closeOnEscape` 照 prop；點外面關閉保持預設（開）。桌面：`centered`、`size="xl"`、`radius="lg"`。手機：`fullScreen`、`radius={0}`、`transitionProps={{ transition: 'slide-up', duration: 200 }}`、關閉鈕 `size: 'xl'`（從 `MobileShell` 搬過來）。
- [ ] **Step 5: `TaskForm`**
  - props：`onCancelEdit` 改名 `onCancel`，新增 `errorText: string | null`
  - 拿掉桌面版的標題區塊（「新增提醒」Title + 說明文字）與外層 `Paper`，桌面手機都直接回傳表單（標題由彈窗提供）
  - 最後的按鈕 `Group` 包進 `<div className="task-form-footer">`：上方 `errorText` 有值時顯示 `<Alert color="red" variant="light">`；按鈕「取消」（`variant="default"`、`type="button"`、新增時也顯示）與 submit「建立提醒」／「更新提醒」
  - `globals.css`：`.task-form-footer { position: sticky; bottom: 0; z-index: 1; background-color: var(--mantine-color-body); padding-block: var(--mantine-spacing-sm); border-top: 1px solid var(--mantine-color-default-border); }`（Mantine 9 的 Modal content 是 `overflow-y: auto` 的捲動容器、header 已是 sticky top，footer 用 sticky bottom 即可固定）
- [ ] **Step 6: `page.tsx`**
  - 新 state：`editorError: string | null`、`leaveConfirmOpen: boolean`
  - `handleSubmit`：開頭 `setEditorError(null)`；所有失敗改 `setEditorError(...)`（用 Step 3 的三個函式；404 照舊先 `void fetchGroups(); void fetchReminders();`），不再用 `setMessage` 顯示失敗；成功路徑不變（關彈窗、`setMessage` 成功訊息、`fetchReminders`）；刪掉 `readErrorMessage`
  - `beginEdit`、`createReminderInGroup` 開頭 `setEditorError(null)`
  - `confirmLeaveEditor`：沒改過照舊直接 `onLeave()`；`leaveConfirmOpen` 為 true 時直接 return（不疊第二個確認）；開確認前 `setLeaveConfirmOpen(true)`，`onConfirm` / `onCancel` / `onClose` 都 `setLeaveConfirmOpen(false)`（`onConfirm` 再呼叫 `onLeave()`）
  - `taskForm`：`onCancel={cancelEdit}`、`errorText={editorError}`
  - 新增 `editorModal = <ReminderEditorModal opened={activeTool === 'task' && taskView === 'editor'} title={isEditing ? '編輯提醒' : '新增提醒'} mobile={isMobile} closeOnEscape={!leaveConfirmOpen} onClose={cancelEdit}>{taskForm}</ReminderEditorModal>`，手機與桌面兩個 return 都放（跟 `changePasswordModal` 一樣）
  - 桌面內容區：`activeTool === 'display' ? displayPanel : taskList`，拿掉返回箭頭分支與 `ArrowLeft` import
  - 手機：不再傳 `editorOpen` / `editorTitle` / `onCloseEditor` / `editor` 給 `MobileShell`
- [ ] **Step 7: `MobileShell`**：移除上述四個 props、`Modal` 與其 import，更新檔頭註解（不再包編輯表單）
- [ ] **Step 8:** `cd frontend && npx tsc --noEmit && npx eslint . && npx jest` → 0 錯誤（2 個既有 warning）、全部 PASS
- [ ] **Step 9: Commit**

```bash
git add frontend/src/components/ReminderEditorModal.tsx frontend/src/lib/reminderSaveError.ts \
  frontend/src/lib/reminderSaveError.test.ts frontend/src/components/TaskForm.tsx \
  frontend/src/components/MobileShell.tsx frontend/src/app/page.tsx frontend/src/app/globals.css
git commit -m "feat(frontend): 新增／編輯提醒改成彈窗，按鈕固定在底部，儲存失敗訊息顯示在彈窗內"
```

---

### Task 5: 文件收尾與手動驗證清單

**Files:**
- Modify: `docs/superpowers/specs/2026-11-29-click-row-to-edit-design.md`（狀態改「已實作（2026-11-29）」，有跟設計不同的地方加「實作差異」一節）

- [ ] **Step 1:** 更新 spec 狀態與實作差異
- [ ] **Step 2:** 三組驗證指令全部跑過（見 Global Constraints）
- [ ] **Step 3: 手動驗證（交給使用者，桌面 `cargo tauri dev` + 瀏覽器縮到手機寬度各一次）**
  1. 點提醒列開編輯；點啟用、刪除、拖曳把手不開；拖曳排序後放開不開
  2. Tab 移到某列按 Enter 開啟；Tab 到列內刪除鈕按 Enter 只跳刪除確認
  3. 改過內容後按 X / Esc / 點外面 / 取消都跳「確定要離開嗎？」；在確認上按 Esc 只關確認、回到編輯，不會再跳一次；沒改過直接關
  4. 表單捲到最上面，在另一個分頁刪掉這則提醒後按「更新提醒」：錯誤訊息出現在底部按鈕上方、彈窗不關、內容保留，後面清單已少了那則
  5. 單次提醒按「稍後」延後中，打開改標題儲存 → 延後時間到照樣跳出；改時間儲存 → 依新時間跳出
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-11-29-click-row-to-edit-design.md
git commit -m "docs: 點提醒列開編輯彈窗標記已實作"
```
