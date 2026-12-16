# 時間欄位用 ↑↓ 調整時可以跨整點

> 2026-12-16。小改動，0.6.0 發佈前一起做（分支 `fix/pre-0.6.0`）。

## 目的

使用者在提醒表單用鍵盤 ↑↓ 調時間時，分鐘卡在 00／59 不會借位或進位，例如想從 10:00 調到 9:59 做不到。希望分鐘跨整點時小時跟著變。

## 現況

Mantine 的時間欄位（`SpinInput`）把 ↑↓ 限制在該格範圍內：`clamp(value ± step, min, max)`，分鐘到 00 就停在 00、小時到 23 停在 23。表單裡有兩種時間欄位：

- 純時間（Mantine `TimePicker`，已包在 `EscapeSafeTimePicker`）：每日時間、每週與每月的「什麼時間？」、時段起、時段迄；24 小時制
- 日期時間（Mantine `DateTimePicker`，時間欄位在下拉選單裡）：「提醒時間」（單次，12 小時制加 AM/PM）、「結束日期」（24 小時制）

## 使用者決定

- 範圍選 **B**：純時間欄位和日期時間選擇器都改，行為一致

## 行為

- 分鐘格 ↑↓：±1 分鐘，跨整點時小時跟著進位或借位（10:00 ↓ → 09:59，09:59 ↑ → 10:00）
- 小時格 ↑↓：±1 小時
- 跨午夜：
  - 純時間欄位繞回：00:00 ↓ → 23:59，23:xx 的小時 ↑ → 00:xx（Claude 的提議，時間沒有日期可變）
  - 日期時間欄位的日期跟著變：12/16 00:00 ↓ → 12/15 23:59
- 「提醒時間」是 12 小時制：一律照 24 小時換算，11:xx AM 的小時 ↑ → 12:xx PM，AM/PM 跟著換；11:xx PM ↑ → 隔天 12:xx AM。Mantine 原本在 11 AM 按 ↑ 會變成 12 AM，也就是半夜
- 欄位還沒填完整（空白或只填了一格）時，照 Mantine 原本的行為
- AM/PM 下拉、左右鍵、打字、Home、End 都不變

## 做法比較

| 做法 | 取捨 | 結論 |
|------|------|------|
| **在按鍵送到 Mantine 之前攔下 ↑↓（capture 階段），用純函式算出新時間，寫回表單的值** | 不動套件；Mantine 會跟著表單的值更新顯示。日期時間選擇器的時間欄位 `value` 寫在 `...timePickerProps` 之前，所以可以從外面接管 | **採用** |
| 用 patch-package 改 Mantine 原始碼 | 要加套件、動到 `package-lock.json`；Mantine 升級就失效 | 不採用 |
| 自己做時間輸入，或把「日期」和「時間」拆成兩個欄位 | 控制最完整，但畫面會變，改動大 | 不採用 |

## 設計

- `frontend/src/lib/timeStep.ts`（純函式，jest 測試）：
  - `stepTime('HH:mm', 'hours' | 'minutes', ±1)` → `{ time, dayOffset }`，格式不對時回傳 null
  - `stepDateTime('YYYY-MM-DDTHH:MM', 單位, ±1)` → 新的字串，日期依 `dayOffset` 調整，格式不對時回傳 null
- 純時間欄位：在 `EscapeSafeTimePicker` 的時、分輸入框加 `onKeyDownCapture`。值完整時攔下 ↑↓（`preventDefault`、`stopPropagation`），用 `stepTime` 算出新值，再呼叫 `onChange`。元件改名 `FormTimePicker`，因為它已經不只處理 Esc
- 日期時間欄位：新增 `FormDateTimePicker` 包住 `DateTimePicker`，取代兩個用法
  - 用 `timePickerProps.value` 讓下拉裡的時間跟著表單的值。Mantine 原本只在下拉關著時才同步，所以跨日時日期變了，時間卻不會更新
  - 時、分輸入框的 ↑↓ 用 `stepDateTime` 算出新值，寫回 `onChange`，日期和時間一起變
  - **順便修（Claude 的發現）**：Mantine 把 `data-mantine-stop-propagation` 加在時間欄位的外框，而 Modal 檢查的是焦點所在的輸入框，所以在下拉裡的時間欄位按 Esc，很可能連編輯彈窗一起關掉。下拉是 popover 時，在時、分輸入框加上這個屬性，第一次 Esc 只關下拉。手動測試時確認
- 表單沒有日期（還沒選）時，`timePickerProps` 不帶 `value`，維持 Mantine 原本的行為，以免清掉剛打的時間

## 留給實作者

- 函式與元件的細部命名、是否把 Esc 與 ↑↓ 的處理抽成共用 hook
- 測試案例的切法（至少涵蓋：分鐘借位、分鐘進位、小時加減、純時間跨午夜繞回、日期時間跨午夜換日、跨月與跨年、格式不對回傳 null）

## 驗證

- 自動：`timeStep` 的 jest 測試、`tsc`、`eslint`、全部 jest 與 `cargo test`
- 手動（測試版）：
  - 每日時間 10:00 按 ↓ 要變成 9:59，00:00 按 ↓ 要變成 23:59
  - 提醒時間 12/16 12:00 AM 的分鐘按 ↓，要變成 12/15 11:59 PM，月曆上的日期也跟著變
  - 提醒時間 11:30 AM 的小時按 ↑，要變成 12:30 PM
  - 在提醒時間和結束日期下拉裡的時間欄位按 Esc，第一次只關下拉

## 實作差異

- 元件：`frontend/src/components/FormTimePicker.tsx`（原 EscapeSafeTimePicker）、`FormDateTimePicker.tsx`；純函式在 `frontend/src/lib/timeStep.ts`
- 日期時間欄位：時、分或 AM/PM 有任一格是空的（使用者清掉了）就不攔 ↑↓，照 Mantine 原本的行為。表單的值這時仍然完整，只看表單的值會跟畫面對不上
- **最終審查後追加**：
  - ↑↓ 繞過了 Mantine 內部記的時間，點月曆換日期時它會套回打開下拉時的舊時間。所以日期一變，就沿用表單目前的時間（`keepTimeOnDateChange`）
  - Mantine 做了一次「值沒變」的內部修改（例如在 00 按 Home、重打一樣的數字）後，會略過下一次外部傳入的值，畫面跟表單就對不上。遇到這種情況，兩個元件都把傳進去的值在 `HH:mm` 和 `HH:mm:00` 之間切換，讓它重新同步一次
  - 已知、未處理：日期時間欄位跨月後，月曆不會翻到新的月份（輸入框的值正確）
- 同一輪也修了目標螢幕的遷移（`DisplayPanel`）：舊版存的顯示器名稱，在螢幕清單載入後換成識別碼，下次儲存就完成遷移。選單也設成 `allowDeselect={false}`，點已選中的項目不會清空
