# 時間欄位 ↑↓ 跨整點 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 提醒表單的時間欄位用鍵盤 ↑↓ 調整時，分鐘跨整點會進位或借位，日期時間欄位跨午夜時日期跟著變。

**Architecture:** 純函式 `timeStep.ts` 負責算時間；兩個包裝元件在 capture 階段攔下時、分輸入框的 ↑↓，用純函式算出新值後呼叫 `onChange` 寫回表單，Mantine 再依表單的值更新顯示。日期時間選擇器另外用 `timePickerProps.value` 讓下拉裡的時間跟著表單走。

**Tech Stack:** Next.js 16 + React 19 + Mantine 9（`@mantine/dates`）、jest（ts-jest，node 環境，沒有 React Testing Library）

**Spec:** `docs/superpowers/specs/2026-12-16-time-arrow-carry-design.md`

## Global Constraints

- 不加套件、不動 `package-lock.json`
- 元件行為沒有自動測試環境：可測的邏輯放 `frontend/src/lib/`，用 jest 測；元件行為靠手動驗證
- 表單的值格式：純時間是 `HH:mm`；日期時間是 `YYYY-MM-DDTHH:MM`（`TaskForm` 用 `toPickerDate`／`fromPickerDate` 轉成 Mantine 的 `YYYY-MM-DD HH:MM`）
- 欄位不完整（純函式回傳 null）時不攔按鍵，照 Mantine 原本的行為
- 使用者要求才 commit（下面的 commit 步驟要等使用者說可以）；註解與文件用中文

## Review Focus

- 跨月、跨年、閏年的換日（12/31 23:59 ↑、2028/03/01 00:30 的小時 ↓）→ 日期要正確，測試放在 Task 1
- 12 小時制的中午與午夜（11:30 AM 的小時 ↑ 要變 12:30 PM，12:xx PM 的小時 ↓ 要變 11:xx AM）→ 純函式照 24 小時算即可，測試放在 Task 1（`11:30` → `12:30`、`12:15` → `11:15`）
- 日期時間欄位還沒選日期時打時間 → 不能把剛打的時間清掉（Task 3 只在有日期時傳 `value`）
- 換日計算不能受時區或日光節約影響 → 用 `Date.UTC` 計算，不用本地時間（Task 1）
- 帶秒的值（`HH:mm:ss`）→ 只看前 5 個字元，回傳 `HH:mm`（Task 1 測試）

---

### Task 1: 時間加減的純函式

**Files:**
- Create: `frontend/src/lib/timeStep.ts`
- Test: `frontend/src/lib/timeStep.test.ts`

**Interfaces:**
- Produces:
  - `export type TimeUnit = 'hours' | 'minutes'`
  - `export function stepTime(time: string, unit: TimeUnit, delta: number): { time: string; dayOffset: number } | null`
  - `export function stepDateTime(value: string, unit: TimeUnit, delta: number): string | null`

- [ ] **Step 1: 寫失敗的測試**

```ts
describe('stepTime', () => {
  it('分鐘借位到小時', () => expect(stepTime('10:00', 'minutes', -1)).toEqual({ time: '09:59', dayOffset: 0 }));
  it('分鐘進位到小時', () => expect(stepTime('09:59', 'minutes', 1)).toEqual({ time: '10:00', dayOffset: 0 }));
  it('小時加減', () => {
    expect(stepTime('11:30', 'hours', 1)).toEqual({ time: '12:30', dayOffset: 0 });
    expect(stepTime('12:15', 'hours', -1)).toEqual({ time: '11:15', dayOffset: 0 });
  });
  it('跨午夜回報換日', () => {
    expect(stepTime('00:00', 'minutes', -1)).toEqual({ time: '23:59', dayOffset: -1 });
    expect(stepTime('23:59', 'minutes', 1)).toEqual({ time: '00:00', dayOffset: 1 });
    expect(stepTime('23:15', 'hours', 1)).toEqual({ time: '00:15', dayOffset: 1 });
  });
  it('帶秒的值只看時分', () => expect(stepTime('10:00:00', 'minutes', -1)).toEqual({ time: '09:59', dayOffset: 0 }));
  it('不完整或格式不對回傳 null', () => {
    expect(stepTime('', 'minutes', 1)).toBeNull();
    expect(stepTime('10:', 'minutes', 1)).toBeNull();
    expect(stepTime('25:00', 'minutes', 1)).toBeNull();
  });
});

describe('stepDateTime', () => {
  it('同一天內', () => expect(stepDateTime('2026-12-16T10:00', 'minutes', -1)).toBe('2026-12-16T09:59'));
  it('跨午夜換日', () => expect(stepDateTime('2026-12-16T00:00', 'minutes', -1)).toBe('2026-12-15T23:59'));
  it('跨年', () => expect(stepDateTime('2026-12-31T23:59', 'minutes', 1)).toBe('2027-01-01T00:00'));
  it('閏年跨月', () => expect(stepDateTime('2028-03-01T00:30', 'hours', -1)).toBe('2028-02-29T23:30'));
  it('不完整或格式不對回傳 null', () => {
    expect(stepDateTime('', 'minutes', 1)).toBeNull();
    expect(stepDateTime('2026-12-16', 'minutes', 1)).toBeNull();
  });
});
```

- [ ] **Step 2: 執行測試，確認失敗**

Run: `cd frontend && npx jest src/lib/timeStep.test.ts`
Expected: FAIL（函式回傳空殼值）

- [ ] **Step 3: 實作兩個函式**

`stepTime` 用「當天的分鐘數 ± delta（hours 乘 60）」，再用 floor 除以 1440 得到 `dayOffset`，餘數換回 `HH:mm`。`stepDateTime` 拆出日期與時間，呼叫 `stepTime`，再用 `Date.UTC(y, m - 1, d + dayOffset)` 換日（不受時區影響）。格式用正規表示式檢查，小時要在 0–23、分鐘在 0–59。

- [ ] **Step 4: 執行測試，確認通過**

Run: `cd frontend && npx jest src/lib/timeStep.test.ts`
Expected: PASS

### Task 2: 純時間欄位 `FormTimePicker`

**Files:**
- Rename: `frontend/src/components/EscapeSafeTimePicker.tsx` → `frontend/src/components/FormTimePicker.tsx`（元件名 `FormTimePicker`，保留原本的 Esc 處理）
- Modify: `frontend/src/components/TaskForm.tsx`（5 處 `<EscapeSafeTimePicker` 與 import 改名）
- Modify: `docs/superpowers/specs/2026-11-29-click-row-to-edit-design.md`（最後一節的檔名 `EscapeSafeTimePicker.tsx` 改成 `FormTimePicker.tsx`）

**Interfaces:**
- Consumes: `stepTime`、`TimeUnit`（Task 1）
- Produces: `export function FormTimePicker(props: TimePickerProps)`，用法跟 Mantine `TimePicker` 相同

- [ ] **Step 1: 改名並加上 ↑↓ 處理**

時、分輸入框原本的 `onKeyDownCapture` 合併成一個處理函式：Esc 照舊；`ArrowUp`／`ArrowDown` 時，如果 `stepTime(String(props.value ?? ''), unit, ±1)` 不是 null，就呼叫 `event.preventDefault()`、`event.stopPropagation()`（擋掉 SpinInput 自己的 clamp），再 `props.onChange?.(result.time)`。純時間欄位不理 `dayOffset`，結果自然會繞回。值不完整時不攔。

- [ ] **Step 2: `TaskForm` 換成 `FormTimePicker`；`tsc`、`eslint` 通過**

Run: `cd frontend && npx tsc --noEmit -p . && npx eslint src/components/FormTimePicker.tsx src/components/TaskForm.tsx`
Expected: 沒有輸出

### Task 3: 日期時間欄位 `FormDateTimePicker`

**Files:**
- Create: `frontend/src/components/FormDateTimePicker.tsx`
- Modify: `frontend/src/components/TaskForm.tsx`（「提醒時間」「結束日期」兩個 `DateTimePicker` 換掉）

**Interfaces:**
- Consumes: `stepDateTime`、`TimeUnit`（Task 1）
- Produces: `export function FormDateTimePicker(props: Omit<DateTimePickerProps, 'value' | 'onChange'> & { value: string; onChange: (value: string) => void })`，其中 `value` 和 `onChange` 用表單的 `YYYY-MM-DDTHH:MM` 格式（空字串代表沒選）。元件內部負責和 Mantine 的 `YYYY-MM-DD HH:MM` 互轉，也就是把 `toPickerDate`／`fromPickerDate` 從 `TaskForm` 搬進來；`TaskForm` 其他地方沒用到就刪掉

- [ ] **Step 1: 實作元件**

- 把傳進來的 `timePickerProps` 往下傳，再合併以下設定：
  - `value`：有日期時是 `value.slice(11, 16)`；沒日期時不放這個 key，交給 Mantine 自己處理
  - `hoursInputProps`、`minutesInputProps`：保留呼叫端原本的 props（例如 `TIME_SEGMENT_PROPS`），另外加上：
    - `onKeyDownCapture`：`ArrowUp`／`ArrowDown` 時，如果 `stepDateTime(value, unit, ±1)` 不是 null，就呼叫 `preventDefault`、`stopPropagation`，再 `onChange(結果)`
    - 呼叫端沒傳 `dropdownType` 或傳 `'popover'` 時，加上 `'data-mantine-stop-propagation': 'true'`
- 原本 `TaskForm` 傳給 `DateTimePicker` 的其他 props（`valueFormat`、`clearable`、`required`、`dropdownType`、`getDayProps`、`timePickerProps` 等）照舊傳入

- [ ] **Step 2: `TaskForm` 換成 `FormDateTimePicker`；`tsc`、`eslint` 通過**

Run: `cd frontend && npx tsc --noEmit -p . && npx eslint src/components/FormDateTimePicker.tsx src/components/TaskForm.tsx`
Expected: 沒有輸出

### Task 4: 整體驗證與測試版

**Files:**
- Modify: `docs/superpowers/specs/2026-12-16-time-arrow-carry-design.md`（實作後有差異就在文末加「實作差異」）

- [ ] **Step 1: 全部測試**

Run: `cd frontend && npx jest`，以及 `cd src-tauri && cargo test`
Expected: 全部通過

- [ ] **Step 2: 建連雲端的測試版並啟動**

- 先在 PowerShell 設定兩個變數：
  - `$env:NEXT_PUBLIC_API_BASE_URL="https://remind-cloud.duckdns.org"`
  - `$env:REMINDME_API_BASE_URL="https://remind-cloud.duckdns.org"`
- 到 `frontend` 執行 `npm run build`，再回 repo 根目錄執行 `npx --yes @tauri-apps/cli@2 build --no-bundle`。
- 啟動前關掉我開的上一個測試版。用 PID 找，不要動已安裝的 0.5.0。
- Expected：`src-tauri/target/release/app.exe` 更新、程式啟動；`src-tauri/Cargo.toml` 沒有變動，如果只有換行符號被改，執行 `git checkout -- src-tauri/Cargo.toml`。

- [ ] **Step 3: 請使用者手動驗證**（spec「驗證 → 手動」4 項，加上 0.6.0 前另外 5 個修正的清單）
