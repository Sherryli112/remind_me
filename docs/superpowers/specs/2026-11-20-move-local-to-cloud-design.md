# 把本機資料搬到雲端帳號（設計）

- 狀態：已實作
- 修改：`2026-11-19-local-mode-design.md` 的「登入後**不上傳**本機資料」改為「可以手動把本機資料**搬**到雲端帳號」；其餘決定（登入後只顯示雲端、不合併、不同步）不變

## 目的

桌面版本機模式的提醒只存在這台電腦。使用者登入雲端帳號後，想把這些提醒搬到帳號裡，讓手機網頁版也看得到，之後改用雲端帳號。

這是一次性的「搬家」，不是同步：搬完之後，雲端帳號的內容就是原本本機的內容，本機清空。

## 使用者決定

| 項目 | 決定 |
|------|------|
| 搬移方式 | 不比對、不合併，**直接用本機資料覆蓋**雲端帳號 |
| 雲端帳號原本的資料 | 全部刪除（包含在手機上建立的），**不另外備份**；所以執行前要跳警告，寫明刪除後無法復原 |
| 搬完後的本機資料 | **清空**（另存備份檔，不在 App 內顯示） |
| 警告內容 | 要寫清楚：雲端會被刪除幾則、換成本機幾則，**而且本機資料會被清空** |
| 入口 | 側邊欄帳號區的按鈕，只在「已登入的桌面版」而且「本機有資料」時出現（使用者可以先看過雲端內容再決定） |
| 實作方式 | 前端主導，後端新增一個「整批取代」API（見「做法比較」） |

## 目標 / 非目標 / 絕對不能發生的事

**目標**

- 群組（含順序）、提醒、重複規則、已觸發次數（`fireCount`）、排序、顯示設定，搬完後在雲端看起來跟原本本機一樣，而且在同樣的時間觸發
- 雲端的取代是原子性的：全部成功，或雲端完全沒變

**非目標**

- 合併、比對、挑選部分提醒搬移
- 反方向（雲端 → 本機）
- 雲端舊資料的備份、App 內的「復原」功能（本機備份檔只給人工救援用）
- 自訂吉祥物圖片（`MascotImage`）：目前沒有上傳功能，本機也沒有資料，不搬
- 網頁版、`MobileShell` 的入口：網頁版沒有本機資料；桌面 App 視窗最小寬度 860，大於手機版面斷點 768，不會出現 `MobileShell`

**絕對不能發生**

- 雲端只被取代一半（舊的刪了一部分、新的只建了一部分）
- 雲端寫入失敗，本機卻被清空了
- 部分提醒沒搬上去，本機卻被清空了（等於從 App 裡消失）
- 刪掉使用者在警告裡沒看到的雲端資料（警告的數字是舊的、或雲端在確認前又變了）
- 動到其他使用者的資料
- 搬移過程把使用者登出

## 做法比較

| 做法 | 說明 | 取捨 | 結論 |
|------|------|------|------|
| **1. 前端主導 + 後端整批取代 API** | 前端用 `local_api` 讀本機資料 → 呼叫新的後端 API 在一個 transaction 裡取代 → 成功後呼叫新的 Rust 指令封存本機資料 | 401 / refresh / 錯誤處理沿用現有 `apiFetch`；每層各自好測 | **採用** |
| 2. 全部交給 Rust | 一個 Rust 指令讀 `local.db`、帶 token 打後端、成功後封存 | Rust 要另外實作 refresh，且要跟前端的 single-flight refresh 協調，做錯會把使用者登出 | 不採用 |
| 3. 只用現有 API 一筆一筆刪、建 | 不改後端 | 做不到原子性，中途失敗雲端只剩一半，違反「絕對不能發生」 | 排除 |

## 流程

```
使用者按「把本機 N 則提醒搬到此帳號」（按鈕進入「處理中」並停用；登出按鈕也停用）
  → 同時進行：
      a. 讀本機：invoke local_api GET /reminders、/groups、/display-settings/current
      b. 重抓雲端：apiFetch GET /reminders、/groups（同時更新主畫面 state）
  → 任一失敗 → 顯示錯誤，結束（不跳警告；不能用舊的或空的雲端數量顯示警告）
  → 組請求內容 → POST /account/data/validate
      有不合格的提醒 → 跳「無法搬移」對話框（見下），結束
  → 跳警告（數字用 a、b 剛讀到的）→ 使用者取消 → 結束
  → PUT /account/data（帶 expected，雲端 transaction 取代）
      409 CLOUD_DATA_CHANGED → 通知「雲端資料剛剛有變動，請重新確認」，回到「重抓雲端」重跑一次
      其他失敗 → 顯示錯誤，雲端與本機都沒變，結束
  → invoke archive_local_data（本機另存備份 + 清空）
      失敗 → 顯示「雲端已更新，但清除本機資料失敗」；入口按鈕仍在，再按一次會用同一份本機資料再覆蓋一次（結果相同，安全）
  → 重新載入雲端清單、更新 authUser 的 timezone、入口按鈕消失、
    通知「已搬移 N 則提醒到雲端帳號，本機資料已清空」
```

順序是硬性要求：**一定要雲端回 2xx 之後才能動本機**。

雲端模式下本機資料不會變動（本機排程器暫停、前端不呼叫 `local_api`），所以「讀本機」到「封存本機」之間不需要額外上鎖。

## 前端

### 入口

- 條件：`isTauri()` 且已登入 且 本機有資料（本機提醒數 > 0 或本機群組數 > 0）
- 本機數量：主畫面在雲端模式載入時（包含啟動、`mode-changed` 切到 cloud）用 `invoke('local_api', { method: 'GET', path: '/reminders' })`、`/groups` 取得；這裡要**直接呼叫 local_api**，不能用 `apiFetch`（雲端模式下 `apiFetch` 會打雲端）
- 位置：桌面側邊欄帳號區「修改密碼」上方，按鈕文字「把本機 N 則提醒搬到此帳號」；側邊欄收合時改成圖示 + tooltip，跟「修改密碼」「登出」的寫法一致

### 警告對話框

用現有的 `modals.openConfirmModal`，文字抽到 `lib/modeText.ts`（方便測試）：

```
把本機資料搬到雲端帳號

⚠ 這個動作會：
• 刪除雲端帳號 {email} 目前的 {cloudReminders} 則提醒、{cloudGroups} 個群組
  （包含在手機上建立的），刪除後無法復原
• 換成這台電腦的 {localReminders} 則提醒、{localGroups} 個群組與顯示設定
• 清空這台電腦的本機資料（會另存一份備份檔，但 App 裡不會再顯示）
• 〔只在時區不同時顯示〕帳號時區會從 {accountTz} 改成這台電腦的 {localTz}，
  提醒會依這台電腦的時間觸發

                         [取消]  [刪除雲端資料並搬移]（紅色）
```

- 雲端是 0 則、0 個時，第一點改成「雲端帳號 {email} 目前沒有提醒，這台電腦的資料會直接搬過去」
- 這台電腦的時區用 `Intl.DateTimeFormat().resolvedOptions().timeZone`；帳號時區用 `authUser.timezone`

### 「無法搬移」對話框

`/account/data/validate` 回傳不合格的提醒時顯示，不提供搬移按鈕：

```
有 2 則提醒無法搬到雲端

• 「喝水」：interval 限定時段不支援跨夜
• 「（無標題）」：標題不能是空的

請先登出，回到本機模式修改這些提醒，再登入搬移。
                                            [知道了]
```

超過數量上限（提醒 1000 則、群組 200 個）也走這個對話框，訊息說明上限。

### 組請求內容

寫成純函式（例如 `lib/moveToCloud.ts` 的 `buildAccountDataPayload(...)`），有單元測試：

- 群組：照本機 `GET /groups` 的順序，`{ key: <本機 id>, name }`
- 提醒：照本機 `GET /reminders` 的順序，帶 `CreateReminderDto` 的欄位 + `groupKey`（本機 groupId，或 null）+ `fireCount`
- 重複規則：`ruleMode`、`monthDay`、`weekDays`、`timeOfDay`、`intervalMinutes`、`activeFrom`、`activeUntil`（null 的欄位省略，符合 DTO 的 `@IsOptional`）
- 顯示設定：`size`、`theme`、`corner`、`showContent`、`targetScreenId`、`mascotMode`、`mascotIcon`
- `timezone`：這台電腦的時區
- `expected`：從剛重抓的雲端資料算出 `{ reminderCount, groupCount, latestReminderUpdatedAt }`（沒有提醒時 `latestReminderUpdatedAt` 為 null）
- 不帶：`id`、`createdAt`、`updatedAt`、本機專用的延後狀態

### 其他文字調整

- 「登入已過期，目前顯示本機提醒」（`page.tsx` 的 `sessionExpiredAlert`）：本機沒有提醒時改成「登入已過期，請重新登入以查看雲端提醒」，避免使用者搬完後以為資料不見
- `loginConfirmText(0)`：本機沒有提醒時不要寫「0 則本機提醒會保留」，改成只說「登入後會顯示雲端帳號的提醒」

## 後端

新的 module（例如 `backend/src/account-data/`），兩個端點都需要登入（全域 JWT guard），只作用在 token 的使用者，請求內容相同。

### 請求

```jsonc
{
  "groups": [{ "key": "local-group-id", "name": "工作" }],
  "reminders": [
    {
      // CreateReminderDto 的欄位（title、content、enabled、scheduleType、oneTimeAt、
      // autoCloseEnabled、autoCloseSeconds、snoozeDefaultSeconds、endAt、maxOccurrences、recurrenceRules）
      "groupKey": "local-group-id",   // 或 null
      "fireCount": 3                  // >= 0
    }
  ],
  "displaySetting": { /* UpdateDisplaySettingDto 的欄位，可省略 */ },
  "timezone": "Asia/Taipei",          // IANA 時區，驗證沿用 @IsIanaTimeZone
  "expected": { "reminderCount": 5, "groupCount": 1, "latestReminderUpdatedAt": "2026-11-20T08:00:00.000Z" }
                                      // validate 端點可省略；PUT 必填
}
```

### 驗證（兩個端點共用）

- 單則提醒的規則沿用現有 DTO（`CreateReminderDto`、`RecurrenceRuleInputDto`、`CreateGroupDto`、`UpdateDisplaySettingDto`）與 `RemindersService` 的 `validateReminderInput`，**但略過「每月 29~31 號要確認」**（本機建立時已確認過）；`validateReminderInput` 抽成可共用的函式，不要複製一份
- 另外：`groups` 最多 200 個、`reminders` 最多 1000 則；群組 `key` 不可重複、`name` 不可重複（雲端有 `@@unique([userId, name])`）；`groupKey` 必須是本次 `groups` 裡的某個 `key`
- 錯誤要能對應到**每一則提醒**，所以單則提醒的驗證在 service 內逐則執行（例如用 class-validator 的 `validate()`），不要只靠全域 ValidationPipe 回傳一串平坦的訊息。錯誤回應：

```jsonc
// 400
{
  "code": "INVALID_ACCOUNT_DATA",
  "message": "有 2 則提醒無法搬移",
  "errors": [
    { "index": 3, "title": "喝水", "messages": ["interval 限定時段不支援跨夜"] }
  ],
  "limitErrors": ["提醒最多 1000 則"]   // 數量上限、群組重複等非單則的錯誤
}
```

- 請求大小：1000 則提醒的 JSON 可能超過 Express 預設的 100kb 上限，要放寬到足夠的大小（例如 2mb，可以只針對這兩個路由）

### `POST /account/data/validate`

只驗證、不寫入。合格回 `200 { "ok": true }`，不合格回上面的 400。

### `PUT /account/data`

先跑同一套驗證（不合格回同樣的 400），再在同一個 Prisma transaction 裡：

1. 檢查 `expected`：重新計算這個使用者目前的提醒數、群組數、最新的提醒 `updatedAt`，任何一項跟 `expected` 不同 → 回 `409 { code: "CLOUD_DATA_CHANGED", message }`，不寫入
2. 記下這個使用者目前所有提醒的 id（給 commit 後用）
3. 刪除這個使用者的所有提醒（重複規則 cascade 刪除）、所有群組
4. 依陣列順序建立群組（後端產生新 uuid；`createdAt` 依陣列順序遞增，例如基準時間 + index 毫秒，讓雲端依 `createdAt` 排序時順序跟本機一樣），建立 `key → 新 id` 對照
5. 依陣列順序建立提醒（新 uuid、`sortOrder` = 陣列索引、`fireCount` 照帶、`groupId` 用對照表換成新 id）與重複規則
6. 有帶 `displaySetting` 時 upsert 這個使用者的顯示設定（只更新上面列的欄位，`targetScreenId` 空字串視為 null，跟 `updateCurrent` 一致；既有的 `MascotImage` 不動）
7. 把 `User.timezone` 更新成請求的 `timezone`

transaction commit 之後：對第 2 步的每個舊 id 呼叫 `SchedulerService.forgetReminder`，並清掉這個使用者所有裝置佇列（`queues`）裡還沒被取走的提醒，避免已刪除的提醒還跳出彈窗。

資料量最多 1000 則，Prisma interactive transaction 預設 5 秒逾時；用 `createMany`（id 先在程式裡產生）或調高 timeout，確保 1000 則能在時限內完成。

回應：`200 { "groups": 2, "reminders": 18, "displaySetting": true, "timezone": "Asia/Taipei" }`

## Rust：`archive_local_data` 指令

在 `local_store.rs` / `lib.rs` 新增 Tauri 指令。**不關閉連線、不改名 `local.db`**，`local.db` 全程存在：

1. 取得 `LocalStore` 的鎖
2. 用 `VACUUM INTO '{app_data_dir}/local.db.uploaded-YYYYMMDD-HHMMSS'`（本地時間；檔名已存在就加流水號）另存一份完整備份
3. 在一個 transaction 裡清空 `RecurrenceRule`、`Reminder`、`Group`、`MascotImage`、`DisplaySetting`（之後 `GET /display-settings/current` 會照現有邏輯建立預設值）
4. 清空 `LocalDb.fired`
5. 回傳備份檔名

失敗處理：

- 第 2 步失敗 → 回傳錯誤，本機資料完全沒變
- 第 3 步失敗 → transaction rollback，本機資料完全沒變；已產生的備份檔留著無害，回傳錯誤

這個指令不需要檢查目前模式（跟 `local_api` 一樣由前端決定何時呼叫）。

## 測試

- 後端（`account-data.service.spec.ts`、HTTP 層）：
  - 取代後只剩請求裡的資料；`sortOrder`、`fireCount`、群組對照與群組順序正確；新 id 跟請求的 key 無關；`User.timezone` 已更新
  - 另一個使用者的資料完全不受影響
  - 驗證失敗（不存在的 `groupKey`、重複群組名稱、單次提醒沒有 `oneTimeAt`、跨夜 interval、超過數量上限）→ 400 的 `errors` / `limitErrors` 指到正確的那一則，且原本資料完全沒變；`validate` 端點回同樣的錯誤
  - `expected` 不符 → 409 且資料沒變
  - 每月 31 號的規則不需要確認也能匯入
  - 舊提醒的 scheduler 狀態與裝置佇列被清掉
- Rust：封存後備份檔存在且內容是原本的資料、`local.db` 的資料表是空的且可以繼續讀寫；同一秒封存兩次檔名不衝突
- 前端：`buildAccountDataPayload`（群組 key 對照、null 欄位省略、順序保留、`expected` 計算）；警告文字（含雲端 0 則、時區不同的版本）；「無法搬移」文字；`loginConfirmText(0)`
- 手動：本機建幾則提醒（含群組、每週、每隔 N 分鐘、停用的）→ 登入有資料的帳號 → 搬移 → 桌面與手機網頁版看到的內容一樣、本機資料夾有 `local.db.uploaded-*` → 登出後本機是空的 → 重新登入資料都在；在警告開著時從手機新增一則提醒 → 按確認應該看到「雲端資料剛剛有變動」

## 影響範圍

- `backend/src/`：新增 account-data module；`reminders.service.ts` 抽出驗證函式；`scheduler.service.ts` 新增清除某使用者佇列的方法；`app.module.ts` 註冊；調整這兩個路由的 body 大小上限
- `src-tauri/src/`：`local_store.rs`（封存函式 + 測試）、`lib.rs`（註冊指令）
- `frontend/src/`：`app/page.tsx`（入口、流程、文字調整）、`lib/modeText.ts`、新增 `lib/moveToCloud.ts`
- 文件：本文件；`2026-11-19-local-mode-design.md` 標註被修改的決定；`docs/architecture.md` 的 API 章節加上兩個新端點

## 留給實作者決定

- 後端 module / 檔案命名、DTO class 的拆法
- 用 `createMany` 還是調高 transaction timeout
- 排程器掃描與取代 transaction 同時進行時的處理（只要不會跳出已刪除的提醒）
- 入口按鈕的圖示、「處理中」的呈現
- 備份檔名的時間格式細節（只要能排序、不衝突）

## 設計過程中由 Claude 決定的事項（請使用者確認）

1. 按下入口時**重抓雲端資料**，抓不到就不跳警告；並在 PUT 帶 `expected`，雲端在警告之後有變動就回 409、重新確認
2. 本機有不合格的提醒時**整批不搬**，先用 `validate` 端點列出是哪幾則（用標題），請使用者登出修改後再搬；不採用「跳過不合格的照搬」
3. 搬移時把**帳號時區改成這台電腦的時區**（時區不同時警告裡會寫出來），讓提醒在原本的時間觸發
4. 本機清空改用 `VACUUM INTO` 備份 + transaction 清空，`local.db` 全程不改名
5. 群組依本機順序搬移（`createdAt` 遞增）
6. 搬移期間停用登出按鈕

## 實作差異

- 搬移遇到 409（雲端資料剛變動）時，會重新讀取雲端並再跳警告，重試迴圈可重複多次，直到成功、取消或其他錯誤。
- 後端除了比對 `expected`，取代時也比對各表 `deleteMany` 的刪除筆數；排程器掃描中若使用者被取代，不會把該使用者加入佇列。
- 「無法搬移」對話框的每一行直接顯示後端回傳的訊息（不另外改寫）。
- `archive_local_data` 實作在 `local_store.rs`。
- 流程結束後主畫面才透過 `loadAll` 重新整理（不是在中途重讀雲端時更新）；完成訊息在 `loadAll` 之後才顯示，避免被重新載入的錯誤訊息蓋掉。
- 2mb JSON body 上限是全域設定（`configureApp`），不是只針對單一路由。
- 正式環境需要 Caddy 的 `/account` 與 `/account/*` 路由（`deploy/Caddyfile`），否則請求會落到靜態網頁處理而 404。
- PUT 200 的回應內容會先檢查形狀與筆數（`parseReplaceResult`），符合才封存本機資料。
- 警告畫面顯示的「原時區」來自 `/auth/me` 的帳號時區（不是登入時存下的值）；後端寫入時區前會先 `normalizeTimeZone`。
