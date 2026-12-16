# 點提醒列就開編輯彈窗 — 設計

狀態：已實作（2026-11-29，分支 `feat/click-row-to-edit`）

## 為什麼要做

提醒列本來就有 pointer 游標和 hover 浮起效果，看起來可以點，點了卻沒有反應，要找到右邊的鉛筆才能編輯，使用者覺得不直覺。另外桌面版的新增／編輯會把整個清單換成表單，編完才回得來。

## 目標

- 點提醒列就開啟編輯；新增、編輯都在主視窗內的彈窗裡進行，清單留在後面
- 編輯途中誤關不會丟掉改動
- 順便修掉「任何儲存都會清掉延後、把已響次數歸零」：單次提醒延後中改個錯字，就永遠不會再響

## 不做

- 不做多人同時編輯的衝突提示：背景有變動不提示，以最後按儲存的為準
- 不改表單欄位本身（排程、自動關閉、稍後提醒的內容與驗證不變）
- 不改提醒到期時跳出的獨立小視窗（popup）

## 現況

- 桌面版：`page.tsx` 的 `taskView` 在 `'list'` / `'editor'` 之間切換，編輯時內容區換成返回箭頭 + `TaskForm`
- 手機版（寬度 < 768px）：`MobileShell` 已經用全螢幕 `Modal` 包 `TaskForm`，關閉走 `cancelEdit`
- 已有的防呆：`confirmLeaveEditor` / `isFormDirty`（跟 `formSnapshotRef` 比對），改過才跳「確定要離開嗎？」
- 已有的草稿還原：編輯中把表單寫進 sessionStorage（`remindme:form-draft`），重新整理後回到編輯
- 儲存只送表單欄位（`buildReminderPayload`），不帶 `enabled`，後端 `dto ?? current` 合併，所以不會蓋掉別台裝置的啟用／停用
- 重置問題的兩個位置：
  - 雲端：`backend/src/reminders/reminders.service.ts` 的 `update` 每次都呼叫 `schedulerService.resetReminder(id)`（清 firedSet、snoozeUntilMap、`fireCount = 0`）
  - 本機：`src-tauri/src/local_api.rs` 的 PATCH 每次都 `"snoozeUntil" = NULL, "fireCount" = 0` 並 `db.clear_fired(id)`
- 列元件：`frontend/src/components/SortableReminderRow.tsx`，右側有啟用、鉛筆、刪除三個按鈕，桌面版左側有拖曳把手

## 做法（Approaches）

| 做法 | 取捨 | 結論 |
|------|------|------|
| **沿用現有狀態與防呆，把桌面版表單放進彈窗** | 改動集中在顯示層，防呆、草稿還原、送出流程都不動 | **採用** |
| 把編輯器拆成獨立元件，自己管表單狀態與送出 | `page.tsx` 會變乾淨，但改動大、畫面上看不出差別，草稿還原與短月份確認都要重接 | 不採用 |
| 重置判斷：前端送「要不要重置」的旗標 | 要相信每一版前端都送對 | 不採用；改由後端比對新舊內容 |

## 已決定的做法

### 彈窗

- 桌面版（含 Tauri App）：置中彈窗蓋在清單上；手機版維持全螢幕彈窗
- 彈窗標題「新增提醒」／「編輯提醒」
- 表單在彈窗內捲動，按鈕列固定在底部（桌面、手機都一樣）：左「取消」（新增時也有），右「建立提醒」／「更新提醒」
- 拿掉桌面版的返回箭頭與 `taskView` 換頁的顯示方式；清單一直留在後面
- 草稿還原照舊：重新整理後有草稿就重新打開彈窗

### 關閉

- X、Esc、點彈窗外面、按「取消」都走同一個 `confirmLeaveEditor`：沒改過直接關，改過就問「確定要離開嗎？」（確定離開／繼續編輯）

### 提醒列

- 拿掉鉛筆按鈕（桌面、手機都拿掉）
- 點整列開編輯；停用、已過期的提醒也一樣
- 點列上的啟用／停用、刪除按鈕或拖曳把手，不開彈窗
- 列可以用 Tab 聚焦，按 Enter 開啟；焦點在列內的按鈕上時，Enter 只觸發那個按鈕

### 錯誤顯示

- 儲存失敗的所有訊息都顯示在彈窗內（按鈕列上方），彈窗不關、內容保留：
  - 404（提醒或所選群組已在其他裝置刪除）：沿用現有文字「找不到這則提醒或所選的群組，可能已在其他裝置上刪除，已重新載入清單。」，照舊重新抓清單與群組
  - 欄位錯誤、連不上伺服器、短月份確認按取消
- 理由（Claude 的判斷）：彈窗開著時頁面上的訊息會被擋住
- 儲存成功：關閉彈窗，在頁面上顯示「提醒建立成功」／「提醒更新成功」，重新抓清單（照舊）

### 背景變動

- 彈窗開著時，清單照常因 `reminders-updated` 等事件更新；表單內容不被背景資料覆蓋
- 儲存只送表單欄位，以最後按儲存的為準，不提示衝突（現況已是如此，不需改）

### 何時重置延後與已響次數

雲端 `reminders.service.ts` 的 `update` 與本機 `local_api.rs` 的 PATCH 用**相同規則**：比對更新前後的值，下列任一項不同才重置（清掉延後、已觸發紀錄，`fireCount = 0`）；都相同就完全不動這些狀態。

- 會重置：`scheduleType`、`oneTimeAt`、`recurrenceRules`、`endAt`、`maxOccurrences`
- 不會重置：`title`、`content`、`groupId`、`autoCloseEnabled`、`autoCloseSeconds`、`snoozeDefaultSeconds`、`enabled`

比對注意：

- 前端每次都會送完整的 `recurrenceRules`（單次提醒則每次都送 `oneTimeAt`），所以要比對值，不能用「有沒有送」判斷
- 時間比對用絕對時間（毫秒），不比字串
- 規則比對要把 null / undefined / 空陣列視為相同，`weekDays` 不看順序

## 測試

- 後端：只改標題 → `fireCount`、延後保留；改時間規則／單次時間／結束時間／最多次數／類型 → 重置；送一樣的規則（不同順序的 weekDays、null vs 空陣列）→ 不重置
- 本機（Rust）：同一組情境，取代現有的 `update_merges_and_resets_state`
- 前端：列點擊開編輯、點列內按鈕不開；Enter 開啟；儲存失敗訊息在彈窗內且彈窗不關
- 手動：桌面版與手機寬度各走一次新增、編輯、誤關、404（另一個分頁先刪掉）

## 留給實作的決定

- 彈窗寬度、最大高度、捲動與固定按鈕列的實作方式
- 桌面、手機共用一個彈窗元件，或各自保留（`MobileShell` 現有的全螢幕彈窗）
- 列的可點擊與鍵盤操作實作方式（role、aria-label、Space 是否也開啟）
- 規則相同時要不要略過重建 `RecurrenceRule`
- 前端程式要先讀 `frontend/node_modules/next/dist/docs/` 對應的指南（`frontend/AGENTS.md`）

## 實作差異

- 桌面、手機共用 `frontend/src/components/ReminderEditorModal.tsx`（桌面 `centered` + `size="xl"`、手機 `fullScreen`）；`MobileShell` 不再包編輯表單
- 桌面版原本表單上方的說明文字「設定提醒的內容、排程、自動關閉與稍後提醒。」拿掉，標題改由彈窗顯示
- 提醒列 `role="button"`，Enter 與 Space 都會開啟（Space 不捲動頁面）；列內按鈕來的點擊與按鍵不開
- 「確定要離開嗎？」開著時編輯彈窗 `closeOnEscape` 暫時關閉：Mantine 每個開著的 modal 都在 window 上聽 Esc，不關的話按 Esc 會關掉確認又馬上跳一次
- 短月份確認按取消的訊息改成依情況顯示「已取消建立提醒」／「已取消更新提醒」（原本編輯時也顯示「建立」）
- 錯誤文字整理到 `frontend/src/lib/reminderSaveError.ts`；後端回陣列訊息（class-validator）時照舊顯示預設文字「…提醒失敗，請檢查欄位」
- 規則相同時仍照舊重建 `RecurrenceRule`（只影響規則 id，不影響行為）
- 比對函式：雲端 `backend/src/reminders/schedule-change.ts` 的 `scheduleChanged`、本機 `src-tauri/src/local_api.rs` 的 `schedule_changed`
- **整體審查後追加**：單次提醒的「稍後」不是存在 `snoozeUntil`，而是把 `oneTimeAt` 移到「現在 + 秒數」（帶秒與毫秒）；表單只有分鐘精度，原樣送回會被當成改了時間（提早最多 59 秒，或落在 30 秒觸發視窗外永遠不響）。所以編輯時，表單上沒動過的 `oneTimeAt` / `endAt` 不送（`frontend/src/lib/reminderPayload.ts` 的 `omitUnchangedTimeFields`），由後端 `dto ?? current` 沿用目前的值；編輯期間在彈窗按的延後也因此保留。重新整理還原的草稿沒有打開時的快照，照舊全部送出
- 底部按鈕列 `z-index: 3`：要高於 Mantine SegmentedControl 的 2（否則捲動時切換鈕會疊在儲存按鈕上），低於彈窗標題列的 1000

## 0.6.0 發佈前的修正（2026-12-16）

上面「實作差異」裡有兩條被這裡取代：

- **提醒列不再設 `role="button"`**：按鈕的子元素對螢幕閱讀器是純展示，列內的啟用、刪除、拖曳把手會讀不到。改成把標題做成「編輯」按鈕（`data-row-edit`，`aria-label` 照舊是「編輯提醒「…」」）。鍵盤 Tab 到標題時整列框起來（`globals.css` 的 `:has(.reminder-row-edit:focus-visible)`），Enter / Space 用原生按鈕行為開啟。滑鼠點整列照舊開啟，點列內其他按鈕不開（`frontend/src/lib/reminderRow.ts` 的 `rowClickOpensEditor`）。Tab 順序變成「拖曳把手 → 標題 → 啟用 → 刪除」
- **草稿一起存打開時的快照**（`frontend/src/lib/formDraft.ts`）：重新整理還原後，關閉時照樣判斷有沒有改過、要不要確認，沒動過的時間也照樣不送。舊版草稿沒有快照，行為跟以前一樣
- 關閉淡出期間，彈窗沿用最後一次開著時的標題與表單（`ReminderEditorModal`），不再閃成空白的「新增提醒」
- 時間欄位（Mantine TimePicker）在彈窗裡按 Esc：第一次只收起下拉選單，再按一次才關彈窗（`frontend/src/components/FormTimePicker.tsx`）。Mantine 的 Select、DateTimePicker 本來就會擋，只有 TimePicker 沒有
