# 把本機資料搬到雲端帳號 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 已登入的桌面版可以把本機模式（`local.db`）的資料整批覆蓋到雲端帳號，成功後封存並清空本機。

**Architecture:** 前端讀本機（`invoke('local_api')`）與雲端（`apiFetch`）→ 後端 `POST /account/data/validate` 預先檢查 → 使用者確認警告 → `PUT /account/data` 在一個 Prisma transaction 裡取代 → 成功後 Rust `archive_local_data` 用 `VACUUM INTO` 備份再清空本機。流程控制寫成可注入依賴的純函式 `runMoveToCloud`，`page.tsx` 只負責 UI 接線。

**Tech Stack:** NestJS 11 + Prisma（PostgreSQL）+ class-validator / jest；Next.js + Mantine（`@mantine/modals`）/ jest；Tauri v2 + rusqlite 0.32（bundled）。

**Spec:** `docs/superpowers/specs/2026-11-20-move-local-to-cloud-design.md`（實作者必須先讀完）

## Global Constraints

- 順序是硬性要求：**一定要雲端回 2xx 之後才能動本機**
- 數量上限：`groups` 最多 200 個、`reminders` 最多 1000 則
- 錯誤碼：驗證失敗 `400 { code: "INVALID_ACCOUNT_DATA", message, errors, limitErrors }`；雲端在警告後變動 `409 { code: "CLOUD_DATA_CHANGED", message }`
- JSON body 上限放寬到 `2mb`
- 本機備份檔名：`local.db.uploaded-YYYYMMDD-HHMMSS`（本地時間；檔名已存在就加流水號 `-2`、`-3`…）
- 入口只在 `isTauri()` 且已登入 且 本機提醒數 > 0 或本機群組數 > 0 時出現
- 雲端模式下讀本機資料一律直接 `invoke('local_api', …)`，**不能**用 `apiFetch`（雲端模式下它會打雲端）
- 給使用者看的文字一律放在 `frontend/src/lib/modeText.ts`，內容照 Task 6 的字串
- 不新增任何 npm / cargo 套件

## Review Focus

1. **按入口時雲端讀取失敗（離線、500）** → 不能拿舊的或空的數量跳警告，要直接顯示錯誤。測試在 Task 5（`fetchCloud` reject → 沒呼叫 `confirmWarning`）。
2. **本機提醒的 `groupId` 指向本機已不存在的群組** → 當成未分組搬過去，而不是讓整批驗證失敗。測試在 Task 5（`buildAccountDataPayload`）。
3. **連點入口兩次 / 前一次還沒跑完又按** → 第二次直接回 `busy`，不會有兩個流程同時覆蓋或封存。測試在 Task 5。
4. **`expected.latestReminderUpdatedAt` 的字串格式跟資料庫不同但時間相同**（例如 `…08:00:00Z` vs `…08:00:00.000Z`）→ 視為相同，不能誤判 409。測試在 Task 2。
5. **本機顯示設定的 `targetScreenId` 是 null / 空字串，或請求沒帶 `displaySetting`** → 存成 null；沒帶時雲端顯示設定完全不動。測試在 Task 2。

---

## 檔案結構

| 檔案 | 動作 | 責任 |
|------|------|------|
| `backend/src/reminders/reminder-validation.ts` | 新增 | 從 `RemindersService` 抽出的 `validateReminderInput`，兩邊共用 |
| `backend/src/reminders/reminders.service.ts` | 修改 | 改呼叫共用的 `validateReminderInput` |
| `backend/src/account-data/dto/account-data.dto.ts` | 新增 | 請求 DTO（外層淺驗證 + 單則用的 DTO） |
| `backend/src/account-data/account-data.validation.ts` | 新增 | 純函式 `validateAccountData`：逐則驗證、組 400 錯誤 |
| `backend/src/account-data/account-data.service.ts` | 新增 | `validate` / `replace`（transaction） |
| `backend/src/account-data/account-data.controller.ts` | 新增 | `POST /account/data/validate`、`PUT /account/data` |
| `backend/src/account-data/account-data.module.ts` | 新增 | module 註冊 |
| `backend/src/scheduler/scheduler.service.ts` | 修改 | 新增 `forgetUserQueues(userId)` |
| `backend/src/app.module.ts`、`backend/src/app.setup.ts` | 修改 | 註冊 module、body 上限 2mb |
| `src-tauri/src/local_store.rs` | 修改 | `archive_local_db` + 測試 |
| `src-tauri/src/lib.rs` | 修改 | `archive_local_data` 指令 |
| `frontend/src/lib/moveToCloud.ts` | 新增 | 型別、`computeExpected`、`buildAccountDataPayload`、`parseInvalidAccountData`、`runMoveToCloud`（不 import 任何 Tauri / apiFetch） |
| `frontend/src/lib/moveToCloudDeps.ts` | 新增 | 用 `invoke` / `apiFetch` 實作 `MoveToCloudDeps` 的 IO 部分、`readLocalCounts` |
| `frontend/src/lib/modeText.ts` | 修改 | 所有新文字 |
| `frontend/src/app/page.tsx` | 修改 | 入口按鈕、對話框、結果通知、文字調整 |
| `docs/architecture.md`、`docs/superpowers/specs/2026-11-19-local-mode-design.md`、本 spec | 修改 | 文件 |

---

### Task 1: 後端驗證（共用提醒驗證 + `validateAccountData`）

**Files:**
- Create: `backend/src/reminders/reminder-validation.ts`
- Modify: `backend/src/reminders/reminders.service.ts:264-348`（private `validateReminderInput` 移出）
- Create: `backend/src/account-data/dto/account-data.dto.ts`
- Create: `backend/src/account-data/account-data.validation.ts`
- Test: `backend/src/account-data/account-data.validation.spec.ts`

**Interfaces:**
- Produces:
  - `validateReminderInput(dto: CreateReminderDto, opts?: { confirmedMonthDays?: number[] }): void`（`reminder-validation.ts`，行為與錯誤訊息跟原本 private 方法完全相同）
  - DTO（`account-data.dto.ts`）：
    - `ImportGroupDto`：`key: string`（`@IsString @IsNotEmpty`）、`name: string`（同 `CreateGroupDto`：`@IsString @IsNotEmpty @Length(1, 60)`）
    - `ImportReminderDto extends OmitType(CreateReminderDto, ['groupId', 'skipShortMonthConfirmation'])`（`@nestjs/swagger` 的 `OmitType`）+ `groupKey?: string | null`（null 允許）+ `fireCount?: number`（`@IsInt @Min(0)`）
    - `ExpectedCloudStateDto`：`reminderCount: number`、`groupCount: number`（`@IsInt @Min(0)`）、`latestReminderUpdatedAt: string | null`（非 null 時 `@IsDateString`）
    - `AccountDataBodyDto`（給全域 ValidationPipe 的外層）：`groups: unknown[]`（`@IsArray`）、`reminders: unknown[]`（`@IsArray`）、`displaySetting?: Record<string, unknown>`（`@IsOptional @IsObject`）、`timezone: string`（`@IsIanaTimeZone()`）、`expected?: ExpectedCloudStateDto`（`@IsOptional @ValidateNested @Type`）。**`groups` / `reminders` 的元素不加 `@ValidateNested`**，讓逐則錯誤由 `validateAccountData` 產生
  - `ACCOUNT_DATA_LIMITS = { groups: 200, reminders: 1000 } as const`
  - `type AccountDataErrorBody = { code: 'INVALID_ACCOUNT_DATA'; message: string; errors: { index: number; title: string; messages: string[] }[]; limitErrors: string[] }`
  - `type ValidatedAccountData = { groups: ImportGroupDto[]; reminders: ImportReminderDto[]; displaySetting: UpdateDisplaySettingDto | null; timezone: string; expected?: ExpectedCloudStateDto }`
  - `validateAccountData(body: AccountDataBodyDto): Promise<ValidatedAccountData>`：不合格時 `throw new BadRequestException(errorBody)`

- [ ] **Step 1: 安裝依賴並確認現有測試是綠的**

Run: `cd backend; npm install; npm run prisma:generate; npx jest`
Expected: 全部 PASS（拉下 0.5.0 後 `package.json` 有變動，要先裝）

- [ ] **Step 2: 寫 `account-data.validation.spec.ts` 的失敗測試**

用一個 `validReminder()` / `validBody()` 工廠函式產生合格資料（一則 `daily_time 09:45` 的 recurring、一則有 `oneTimeAt` 的 one_time，群組 `{ key: 'g1', name: '工作' }`，`timezone: 'Asia/Taipei'`）。測試：

```ts
it('合格資料 → 回傳轉成 DTO instance 的資料', async () => {
  const out = await validateAccountData(validBody());
  expect(out.reminders).toHaveLength(2);
  expect(out.reminders[0]).toBeInstanceOf(ImportReminderDto);
  expect(out.displaySetting).toBeNull(); // validBody 沒帶 displaySetting
});

it('單次提醒沒有 oneTimeAt → errors 指到那一則', async () => {
  const body = validBody();
  body.reminders[1] = { ...validOneTime(), title: '繳費', oneTimeAt: undefined };
  await expect(validateAccountData(body)).rejects.toMatchObject({
    response: {
      code: 'INVALID_ACCOUNT_DATA',
      message: '有 1 則提醒無法搬移',
      errors: [{ index: 1, title: '繳費', messages: ['單次提醒必須提供 oneTimeAt'] }],
      limitErrors: [],
    },
  });
});

it('跨夜 interval → 錯誤訊息沿用後端原本的文字', /* activeFrom '22:00' activeUntil '06:00' */
  → messages 包含 'interval activeFrom 必須早於 activeUntil（不支援跨夜）');

it('每月 31 號不需要確認也能通過', /* monthly_day monthDay 31 timeOfDay '10:00'，不帶 skipShortMonthConfirmation */
  → resolves);

it('groupKey 不在 groups 裡 → 該則錯誤 "指定的群組不存在"');
it('空標題 → 該則有錯誤（class-validator 訊息，messages 非空）');
it('多帶 id 欄位 → 該則有錯誤（forbidNonWhitelisted）');
it('群組名稱重複 → limitErrors 包含 "群組名稱重複：工作"，message 為 "本機資料無法搬移"');
it('群組 key 重複 → limitErrors 包含 "群組 key 重複：g1"');
it('1001 則提醒 → limitErrors 包含 "提醒最多 1000 則"');
it('201 個群組 → limitErrors 包含 "群組最多 200 個"');
it('displaySetting.size 不合法 → limitErrors 有一條以 "顯示設定：" 開頭');
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `cd backend; npx jest src/account-data/account-data.validation.spec.ts`
Expected: FAIL（找不到 `./account-data.validation`）

- [ ] **Step 4: 抽出 `validateReminderInput` 到 `reminder-validation.ts`，`RemindersService` 改呼叫它**

純搬移，不改任何訊息或判斷。

- [ ] **Step 5: 確認既有提醒測試仍通過**

Run: `cd backend; npx jest src/reminders`
Expected: PASS

- [ ] **Step 6: 實作 DTO 與 `validateAccountData`**

逐則用 `plainToInstance` + class-validator 的 `validate(instance, { whitelist: true, forbidNonWhitelisted: true })`；巢狀錯誤（`recurrenceRules`）要攤平成 `constraints` 的字串陣列。class-validator 通過後，以 `{ ...instance, skipShortMonthConfirmation: true }` 呼叫 `validateReminderInput`，接住 `HttpException` 取其 message 放進該則的 `messages`。`groupKey` 非 null 且不在本次 `groups` 的 key 裡 → `'指定的群組不存在'`。`title` 取原始物件的 `title`（不是字串時用 `''`）。超過上限時不逐則驗證，直接回 `limitErrors`。`errors.length > 0` 時 `message` 為 `` `有 ${errors.length} 則提醒無法搬移` ``，否則 `'本機資料無法搬移'`。

- [ ] **Step 7: 跑測試確認通過**

Run: `cd backend; npx jest src/account-data src/reminders`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add backend/src/reminders backend/src/account-data
git commit -m "feat(backend): 帳號資料搬移的逐則驗證，抽出共用的提醒驗證"
```

---

### Task 2: 後端取代服務（transaction + scheduler 清理）

**Files:**
- Create: `backend/src/account-data/account-data.service.ts`
- Modify: `backend/src/scheduler/scheduler.service.ts`（新增方法）
- Test: `backend/src/account-data/account-data.service.spec.ts`、`backend/src/scheduler/scheduler.service.spec.ts`

**Interfaces:**
- Consumes: `validateAccountData`、`ValidatedAccountData`、`AccountDataBodyDto`（Task 1）
- Produces:
  - `SchedulerService.forgetUserQueues(userId: string): void`：刪除 `queues` 裡所有 `${userId}:` 開頭的 key
  - `AccountDataService.validate(body: AccountDataBodyDto): Promise<{ ok: true }>`
  - `AccountDataService.replace(userId: string, body: AccountDataBodyDto): Promise<ReplaceAccountDataResult>`
  - `type ReplaceAccountDataResult = { groups: number; reminders: number; displaySetting: boolean; timezone: string }`
  - `CLOUD_DATA_CHANGED` 時 `throw new ConflictException({ code: 'CLOUD_DATA_CHANGED', message: '雲端資料在確認後有變動，請重新確認' })`

- [ ] **Step 1: 寫 `forgetUserQueues` 的失敗測試（`scheduler.service.spec.ts`）**

```ts
it('forgetUserQueues 只清掉該使用者所有裝置的佇列', () => {
  // 用 (svc as any).queues 直接塞資料：'u1:d1'、'u1:d2'、'u2:d1' 各一則
  svc.forgetUserQueues('u1');
  expect(svc.consumeDue('u1', 'd1')).toEqual([]);
  expect(svc.consumeDue('u1', 'd2')).toEqual([]);
  expect(svc.consumeDue('u2', 'd1')).toHaveLength(1);
});
```

- [ ] **Step 2: 寫 `account-data.service.spec.ts` 的失敗測試**

照 `reminders.service.spec.ts` 的做法用記憶體 fake Prisma：使用者 A 有提醒 `rA1`（附一條規則）、群組 `gA`、顯示設定；使用者 B 有提醒 `rB1`、群組 `gB`。fake 的 `$transaction(fn, opts)` 要在 `fn` 丟例外時把所有陣列還原成進入前的快照。`scheduler` 用 `{ forgetReminder: jest.fn(), forgetUserQueues: jest.fn() }`。

```ts
it('只剩請求裡的資料；B 的資料完全不變', …);
it('新 id 跟請求的 key 無關；groupKey 換成新群組 id；sortOrder = 陣列索引；fireCount 照帶', …);
it('群組 createdAt 依陣列順序嚴格遞增', …);
it('User.timezone 更新成請求的 timezone', …);
it('displaySetting.targetScreenId 為 "" → 存成 null', …);
it('沒帶 displaySetting → 不呼叫 displaySetting.upsert，原本的顯示設定不變', …);
it('expected 的提醒數、群組數、latestReminderUpdatedAt 任一不符 → 409 CLOUD_DATA_CHANGED，資料不變，scheduler 沒被呼叫', …);
it('latestReminderUpdatedAt 用 "…T08:00:00Z" 比對資料庫的 …T08:00:00.000Z → 視為相同', …);
it('雲端沒有提醒時 expected.latestReminderUpdatedAt 為 null 才相符', …);
it('replace 沒帶 expected → 400', …);
it('驗證失敗 → 400 INVALID_ACCOUNT_DATA，資料不變', …);
it('成功後對每個舊提醒 id 呼叫 forgetReminder，並呼叫 forgetUserQueues(userId)', …);
it('回傳 { groups, reminders, displaySetting, timezone }', …);
```

- [ ] **Step 3: 跑測試確認失敗**

Run: `cd backend; npx jest src/account-data/account-data.service.spec.ts src/scheduler`
Expected: FAIL（`forgetUserQueues` / `AccountDataService` 不存在）

- [ ] **Step 4: 實作 `forgetUserQueues`**

- [ ] **Step 5: 實作 `AccountDataService`**

`replace` 先 `validateAccountData`、確認有 `expected`，再 `prisma.$transaction(async (tx) => …, { timeout: 20_000 })`：依 spec「`PUT /account/data`」第 1~7 步。id 用 `crypto.randomUUID()` 先產生，群組 / 提醒 / 規則都用 `createMany`；群組 `createdAt = new Date(base + index)`；`latestReminderUpdatedAt` 用 `getTime()` 比對。transaction 成功後才呼叫 scheduler 的兩個方法。

- [ ] **Step 6: 跑測試確認通過**

Run: `cd backend; npx jest src/account-data src/scheduler`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add backend/src/account-data backend/src/scheduler
git commit -m "feat(backend): 帳號資料整批取代（transaction、expected 檢查、清除排程狀態）"
```

---

### Task 3: 後端端點、body 上限與 API 文件

**Files:**
- Create: `backend/src/account-data/account-data.controller.ts`、`backend/src/account-data/account-data.module.ts`
- Modify: `backend/src/app.module.ts`、`backend/src/app.setup.ts`、`docs/architecture.md`（「API 端點」加一節、「錯誤代碼」加兩個 code）
- Test: `backend/src/account-data/account-data.http.spec.ts`

**Interfaces:**
- Consumes: `AccountDataService`（Task 2）
- Produces（前端 Task 5/7 依賴）：
  - `POST /account/data/validate` → `200 { ok: true }` 或 `400 AccountDataErrorBody`
  - `PUT /account/data` → `200 ReplaceAccountDataResult`、`400 AccountDataErrorBody`、`409 { code: 'CLOUD_DATA_CHANGED', message }`

- [ ] **Step 1: 寫 `account-data.http.spec.ts` 的失敗測試**

照 `auth.http.spec.ts` 建 app（`configureApp`、`JwtAuthGuard` 當 `APP_GUARD`）；providers 用真的 `AccountDataService`，`PrismaService` 給空的 fake、`SchedulerService` 給 stub；PUT 的測試用 `jest.spyOn(service, 'replace')`。

```ts
it('沒帶 token → 兩個端點都 401', …);
it('validate：reminders 元素帶 groupKey、fireCount 的合格資料 → 200 { ok: true }（全域 pipe 不會擋或刪掉元素欄位）', …);
it('validate：不合格 → 400，body.code === "INVALID_ACCOUNT_DATA"，body.errors[0].index 正確', …);
it('validate：timezone 不是 IANA → 400', …);
it('約 300KB 的請求（1000 則、content 各 250 字）→ 不是 413', …);
it('PUT：service 回傳結果 → 200 並以 (userId, body) 呼叫 replace', …);
it('PUT：service 丟 CLOUD_DATA_CHANGED → 409 且 body.code 正確', …);
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `cd backend; npx jest src/account-data/account-data.http.spec.ts`
Expected: FAIL

- [ ] **Step 3: 實作 controller / module，註冊到 `AppModule`，`configureApp` 加 `app.useBodyParser('json', { limit: '2mb' })`**

controller：`@ApiTags('account-data') @ApiBearerAuth() @Controller('account/data')`；validate 用 `@Post('validate') @HttpCode(HttpStatus.OK)`；replace 用 `@Put()`。module 依 `RemindersModule` 的寫法 import `PrismaModule`、`SchedulerModule`。

- [ ] **Step 4: 跑全部後端測試**

Run: `cd backend; npx jest`
Expected: 全部 PASS

- [ ] **Step 5: 更新 `docs/architecture.md`**

「API 端點」新增「### 帳號資料（/account/data）」列出兩個端點與用途；「錯誤代碼」加 `INVALID_ACCOUNT_DATA`（400）、`CLOUD_DATA_CHANGED`（409）。

- [ ] **Step 6: Commit**

```bash
git add backend/src docs/architecture.md
git commit -m "feat(backend): 新增 /account/data 端點與 2mb body 上限"
```

---

### Task 4: Rust `archive_local_data`

**Files:**
- Modify: `src-tauri/src/local_store.rs`（新增函式 + `mod tests` 內測試）
- Modify: `src-tauri/src/lib.rs`（新增 command、加進 `generate_handler!`）、`docs/architecture.md`（「Tauri Commands」加一行）

**Interfaces:**
- Produces:
  - `pub fn archive_local_db(db: &mut LocalDb, data_dir: &Path) -> Result<String, String>`：回傳備份檔名（只有檔名，不含路徑）
  - Tauri command `archive_local_data(app: tauri::AppHandle, store: tauri::State<'_, LocalStore>) -> Result<String, String>`；`LocalStore` 是 `None` 時回 `Err("本機資料庫無法使用")`。前端呼叫：`invoke<string>('archive_local_data')`

- [ ] **Step 1: 在 `local_store.rs` 的 `mod tests` 寫失敗測試（用既有的 `temp_dir` helper）**

```rust
#[test]
fn archive_backs_up_then_clears_all_tables() {
    // 在 temp_dir 開 local.db（open()），插入 1 群組、1 提醒（含 1 規則）、1 顯示設定；db.fired 塞一筆
    // let name = archive_local_db(&mut db, &dir).unwrap();
    // assert!(name.starts_with("local.db.uploaded-"));
    // 備份檔用 Connection::open 開起來：Group/Reminder/RecurrenceRule/DisplaySetting 各 1 筆
    // 原本的 db.conn：五張表都是 0 筆；db.fired 是空的
    // 之後還能在 db.conn 插入一則新提醒（連線仍可用）
}

#[test]
fn archive_twice_in_same_second_uses_distinct_backup_names() {
    // 連續呼叫兩次，兩個回傳檔名不同，兩個檔案都存在
}

#[test]
fn archive_leaves_data_untouched_when_backup_fails() {
    // data_dir 傳一個不存在的資料夾 → Err；原本的資料仍是 1 群組、1 提醒
}
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `cd src-tauri; cargo test --lib archive_`
Expected: FAIL（`archive_local_db` 不存在，編譯錯誤）

- [ ] **Step 3: 實作 `archive_local_db`**

檔名：`format!("local.db.uploaded-{}", chrono::Local::now().format("%Y%m%d-%H%M%S"))`，已存在就加 `-2`、`-3`…；`db.conn.execute("VACUUM INTO ?1", [path_str])`；成功後一個 transaction 依序 `DELETE FROM "RecurrenceRule"`、`"Reminder"`、`"Group"`、`"MascotImage"`、`"DisplaySetting"`，commit 後 `db.fired.clear()`。VACUUM 失敗直接回 Err，不動資料。

- [ ] **Step 4: 實作 command 並註冊**

`app.path().app_data_dir()` 取得資料夾；`store.0.lock().unwrap_or_else(|e| e.into_inner())`，跟 `local_api` 同一種寫法。

- [ ] **Step 5: 跑 Rust 測試**

Run: `cd src-tauri; cargo test --lib`
Expected: 全部 PASS

- [ ] **Step 6: 更新 `docs/architecture.md`「Tauri Commands」，Commit**

```bash
git add src-tauri/src docs/architecture.md
git commit -m "feat(tauri): archive_local_data 指令（VACUUM INTO 備份後清空本機資料）"
```

---

### Task 5: 前端流程邏輯 `moveToCloud.ts`

**Files:**
- Create: `frontend/src/lib/moveToCloud.ts`
- Test: `frontend/src/lib/moveToCloud.test.ts`

**Interfaces:**
- Consumes: 後端回應格式（Task 3）
- Produces（`moveToCloud.ts`，不 import `apiBase` / `auth` / Tauri）：

```ts
export type MoveToCloudSummary = { email: string; cloudReminders: number; cloudGroups: number; localReminders: number; localGroups: number; accountTimeZone: string; localTimeZone: string };
export type LocalRule = { ruleMode: 'interval' | 'daily_time' | 'weekly_day' | 'monthly_day'; monthDay: number | null; weekDays: number[]; timeOfDay: string | null; intervalMinutes: number | null; activeFrom: string | null; activeUntil: string | null };
export type LocalReminder = { id: string; title: string; content: string; enabled: boolean; scheduleType: 'one_time' | 'recurring'; oneTimeAt: string | null; autoCloseEnabled: boolean; autoCloseSeconds: number; snoozeDefaultSeconds: number; endAt: string | null; maxOccurrences: number | null; fireCount: number; groupId: string | null; recurrenceRules: LocalRule[] };
export type LocalGroup = { id: string; name: string };
export type LocalDisplaySetting = { size: string; theme: string; corner: string; showContent: boolean; targetScreenId: string | null; mascotMode: string; mascotIcon: string };
export type LocalSnapshot = { reminders: LocalReminder[]; groups: LocalGroup[]; displaySetting: LocalDisplaySetting | null };
export type CloudSnapshot = { reminders: { updatedAt: string }[]; groups: unknown[] };
export type ExpectedCloudState = { reminderCount: number; groupCount: number; latestReminderUpdatedAt: string | null };
export type AccountDataPayload = { groups: { key: string; name: string }[]; reminders: Record<string, unknown>[]; displaySetting?: Record<string, unknown>; timezone: string; expected: ExpectedCloudState };
export type InvalidReport = { errors: { index: number; title: string; messages: string[] }[]; limitErrors: string[] };
export type ReplaceResult = { groups: number; reminders: number; displaySetting: boolean; timezone: string };

export function computeExpected(cloud: CloudSnapshot): ExpectedCloudState;
export function buildAccountDataPayload(local: LocalSnapshot, expected: ExpectedCloudState, timezone: string): AccountDataPayload;
export function parseInvalidAccountData(status: number, body: unknown): InvalidReport | null;

export type MoveToCloudDeps = {
  readLocal(): Promise<LocalSnapshot>;
  fetchCloud(): Promise<CloudSnapshot>;
  validate(payload: AccountDataPayload): Promise<{ ok: true } | { ok: false; invalid: InvalidReport }>;
  replace(payload: AccountDataPayload): Promise<{ ok: true; result: ReplaceResult } | { ok: false; conflict: true } | { ok: false; conflict: false; message: string }>;
  archiveLocal(): Promise<string>;
  confirmWarning(summary: MoveToCloudSummary): Promise<boolean>;
  showInvalid(report: InvalidReport): void;
  onCloudChanged(): void;
};
export type MoveToCloudContext = { email: string; accountTimeZone: string; localTimeZone: string };
export type MoveToCloudOutcome =
  | { kind: 'busy' } | { kind: 'cancelled' } | { kind: 'invalid' }
  | { kind: 'failed'; stage: 'read' | 'validate' | 'replace'; message: string }
  | { kind: 'archive-failed'; result: ReplaceResult; message: string }
  | { kind: 'done'; result: ReplaceResult; backupFile: string };
export function runMoveToCloud(deps: MoveToCloudDeps, ctx: MoveToCloudContext): Promise<MoveToCloudOutcome>;
```

- [ ] **Step 1: 寫失敗測試**

`computeExpected`：

```ts
expect(computeExpected({ reminders: [], groups: [] }))
  .toEqual({ reminderCount: 0, groupCount: 0, latestReminderUpdatedAt: null });
// 兩則 updatedAt '2026-11-20T08:00:00.000Z'、'2026-11-21T01:00:00.000Z'、一個群組
  → { reminderCount: 2, groupCount: 1, latestReminderUpdatedAt: '2026-11-21T01:00:00.000Z' }
```

`buildAccountDataPayload`：

```ts
it('群組 key = 本機 id，順序保留', …);
it('提醒帶 groupKey、fireCount，不帶 id / groupId / createdAt / updatedAt / sortOrder', …);
it('groupId 指向不存在的本機群組 → groupKey 為 null', …);   // Review Focus 2
it('規則的 null 欄位省略、不帶 id / reminderId；weekDays 照帶', …);
it('oneTimeAt / endAt / maxOccurrences 為 null 時省略', …);
it('displaySetting 為 null → payload 沒有 displaySetting；targetScreenId null → 省略', …);
it('帶入 timezone 與 expected', …);
```

`parseInvalidAccountData`：400 + `code: 'INVALID_ACCOUNT_DATA'` → 回 `{ errors, limitErrors }`；其他 status 或 code → `null`。

`runMoveToCloud`（用 jest.fn 做 deps，記錄呼叫順序）：

```ts
it('成功：readLocal/fetchCloud → validate → confirmWarning → replace → archiveLocal，回 done', …);
it('archiveLocal 只在 replace 回 ok 之後才被呼叫', …);
it('fetchCloud reject → failed（stage "read"），沒呼叫 confirmWarning / replace / archiveLocal', …);   // Review Focus 1
it('readLocal reject → failed（stage "read"）', …);
it('validate reject（網路錯誤）→ failed（stage "validate"）', …);
it('validate 回 invalid → 呼叫 showInvalid，回 invalid，沒有 confirmWarning', …);
it('使用者取消 → cancelled，沒有 replace', …);
it('replace 回 conflict → onCloudChanged、重新 fetchCloud、再 confirmWarning；第二次成功 → done', …);
it('replace 失敗（非 conflict）→ failed（stage "replace"，message 照帶），沒有 archiveLocal', …);
it('archiveLocal reject → archive-failed，帶 replace 的 result', …);
it('confirmWarning 收到的 summary 數字來自剛讀到的本機與雲端，時區來自 ctx', …);
it('前一次還沒結束又呼叫 → 第二次立刻回 busy；結束後可以再跑', …);   // Review Focus 3
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `cd frontend; npm install; npx jest src/lib/moveToCloud.test.ts`
Expected: FAIL（找不到 `./moveToCloud`）

- [ ] **Step 3: 實作 `moveToCloud.ts`**

`runMoveToCloud` 用模組層級的 in-flight 旗標實作 `busy`（`finally` 清掉）；`readLocal` 與 `fetchCloud` 用 `Promise.all` 同時跑；`validate` 只跑一次（409 重來時本機沒變，不需要再驗證），409 後只重跑 `fetchCloud` → 重組 payload → `confirmWarning` → `replace`。任何 dep reject 都轉成 `failed`，`stage` 標明是哪一步，`message` 用 error 的 message（顯示文字由 `page.tsx` 決定）。

- [ ] **Step 4: 跑測試確認通過**

Run: `cd frontend; npx jest src/lib/moveToCloud.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/moveToCloud.ts frontend/src/lib/moveToCloud.test.ts
git commit -m "feat(frontend): 搬到雲端的流程控制與請求內容組裝"
```

---

### Task 6: 前端文字（`modeText.ts`）

**Files:**
- Modify: `frontend/src/lib/modeText.ts`
- Test: `frontend/src/lib/modeText.test.ts`

**Interfaces:**
- Consumes: `import type { MoveToCloudSummary } from './moveToCloud'`（Task 5）
- Produces：

```ts
export const MOVE_TO_CLOUD_TITLE = '把本機資料搬到雲端帳號';
export const MOVE_TO_CLOUD_INTRO = '⚠ 這個動作會：';
export const MOVE_TO_CLOUD_CONFIRM_LABEL = '刪除雲端資料並搬移';
export function moveToCloudWarningLines(s: MoveToCloudSummary): string[];
export function moveToCloudButtonLabel(localReminders: number): string;
export function moveToCloudInvalidText(report: { errors: { title: string; messages: string[] }[]; limitErrors: string[] }): { title: string; lines: string[]; footer: string };
export function moveToCloudDoneText(reminders: number): string;
export const MOVE_TO_CLOUD_ARCHIVE_FAILED_TEXT = '雲端已更新，但清除本機資料失敗';
export const MOVE_TO_CLOUD_CHANGED_TEXT = '雲端資料剛剛有變動，請重新確認';
export const MOVE_TO_CLOUD_READ_FAILED_TEXT = '無法讀取雲端或本機資料，請確認網路連線後再試';
export function sessionExpiredTitle(localReminders: number): string;
// 修改：loginConfirmText(0)
```

- [ ] **Step 1: 寫失敗測試（字串是 spec 定的，逐字比對）**

```ts
const base = { email: 'a@b.com', cloudReminders: 5, cloudGroups: 1, localReminders: 18, localGroups: 2, accountTimeZone: 'Asia/Taipei', localTimeZone: 'Asia/Taipei' };

expect(moveToCloudWarningLines(base)).toEqual([
  '刪除雲端帳號 a@b.com 目前的 5 則提醒、1 個群組（包含在手機上建立的），刪除後無法復原',
  '換成這台電腦的 18 則提醒、2 個群組與顯示設定',
  '清空這台電腦的本機資料（會另存一份備份檔，但 App 裡不會再顯示）',
]);
expect(moveToCloudWarningLines({ ...base, cloudReminders: 0, cloudGroups: 0 })[0])
  .toBe('雲端帳號 a@b.com 目前沒有提醒，這台電腦的資料會直接搬過去');
expect(moveToCloudWarningLines({ ...base, accountTimeZone: 'UTC' })[3])
  .toBe('帳號時區會從 UTC 改成這台電腦的 Asia/Taipei，提醒會依這台電腦的時間觸發');

expect(moveToCloudButtonLabel(18)).toBe('把本機 18 則提醒搬到此帳號');
expect(moveToCloudButtonLabel(0)).toBe('把本機資料搬到此帳號');

expect(moveToCloudInvalidText({ errors: [
  { title: '喝水', messages: ['interval activeFrom 必須早於 activeUntil（不支援跨夜）'] },
  { title: '', messages: ['title should not be empty'] },
], limitErrors: [] })).toEqual({
  title: '有 2 則提醒無法搬到雲端',
  lines: ['「喝水」：interval activeFrom 必須早於 activeUntil（不支援跨夜）', '「（無標題）」：title should not be empty'],
  footer: '請先登出，回到本機模式修改這些提醒，再登入搬移。',
});
expect(moveToCloudInvalidText({ errors: [], limitErrors: ['提醒最多 1000 則'] }).title).toBe('本機資料無法搬到雲端');
// 同一則多個訊息用「；」串起來

expect(moveToCloudDoneText(18)).toBe('已搬移 18 則提醒到雲端帳號，本機資料已清空');
expect(sessionExpiredTitle(3)).toBe('登入已過期，目前顯示本機提醒');
expect(sessionExpiredTitle(0)).toBe('登入已過期，請重新登入以查看雲端提醒');
expect(loginConfirmText(0)).toBe('登入後會顯示雲端帳號的提醒。');
expect(loginConfirmText(3)).toBe('登入後會顯示雲端帳號的提醒；這台電腦上的 3 則本機提醒會保留，登出後回來。');
```

原本 `expect(loginConfirmText(0)).toContain('0 則本機提醒')` 這行刪掉。

- [ ] **Step 2: 跑測試確認失敗**

Run: `cd frontend; npx jest src/lib/modeText.test.ts`
Expected: FAIL

- [ ] **Step 3: 實作**

- [ ] **Step 4: 跑測試確認通過**

Run: `cd frontend; npx jest src/lib/modeText.test.ts src/lib/moveToCloud.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/modeText.ts frontend/src/lib/modeText.test.ts
git commit -m "feat(frontend): 搬到雲端相關文字，本機沒有提醒時的登入/過期提示"
```

---

### Task 7: 前端接線（入口、對話框、IO）與收尾文件

**Files:**
- Create: `frontend/src/lib/moveToCloudDeps.ts`
- Modify: `frontend/src/app/page.tsx`（側邊欄帳號區約 1545-1625 行、`sessionExpiredAlert` 約 1092 行、`handleLogout` 約 372 行、模式載入的 effect）
- Modify: `docs/superpowers/specs/2026-11-19-local-mode-design.md`（「使用者決定」表格「登入後的資料」一列註明「不上傳」已由 2026-11-20 搬移設計修改）、`docs/superpowers/specs/2026-11-20-move-local-to-cloud-design.md`（狀態改「已實作」，如有實作差異列在文末）

**Interfaces:**
- Consumes: `runMoveToCloud`、`MoveToCloudDeps` 等（Task 5）；`modeText.ts` 的文字（Task 6）；`invoke<string>('archive_local_data')`（Task 4）；後端端點（Task 3）
- Produces（`moveToCloudDeps.ts`）：
  - `createMoveToCloudDeps(ui: Pick<MoveToCloudDeps, 'confirmWarning' | 'showInvalid' | 'onCloudChanged'>): MoveToCloudDeps`
  - `readLocalCounts(): Promise<{ reminders: number; groups: number } | null>`（非 Tauri 或讀取失敗回 null）

- [ ] **Step 1: 實作 `moveToCloudDeps.ts`**

- `readLocal`：`getTauriInvoke()` 後 `invoke('local_api', { method: 'GET', path, body: null })` 讀 `/reminders`、`/groups`、`/display-settings/current`，任一 `status !== 200` 就 throw
- `fetchCloud`：`apiFetch('/reminders', { cache: 'no-store' })`、`/groups`，`!res.ok` 就 throw
- `validate`：`apiFetch('/account/data/validate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })`；200 → `{ ok: true }`；`parseInvalidAccountData` 有結果 → `{ ok: false, invalid }`；其他 throw
- `replace`：同上用 `PUT /account/data`；200 → result；409 且 `code === 'CLOUD_DATA_CHANGED'` → conflict；其他 → `{ ok: false, conflict: false, message }`（message 取 body.message，沒有就 `HTTP ${status}`）
- `archiveLocal`：`invoke<string>('archive_local_data')`

- [ ] **Step 2: `page.tsx` 接線**

- state：`localCounts: { reminders: number; groups: number } | null`、`moving: boolean`
- `mode === 'cloud' && isTauri()` 時（含啟動與 `mode-changed`）呼叫 `readLocalCounts()` 更新 `localCounts`；切回 local 時設 null
- 入口：`authUser && localCounts && (localCounts.reminders > 0 || localCounts.groups > 0)` 時，在「修改密碼」上方顯示 `Button`（展開）/ `ActionIcon + Tooltip`（收合），文字 `moveToCloudButtonLabel(localCounts.reminders)`；`moving` 時 `loading` 且停用；「登出」在 `moving` 時停用
- `confirmWarning`：用 `modals.openConfirmModal` 包成 Promise——標題 `MOVE_TO_CLOUD_TITLE`，內容 `MOVE_TO_CLOUD_INTRO` + `moveToCloudWarningLines` 的條列，`labels: { confirm: MOVE_TO_CLOUD_CONFIRM_LABEL, cancel: '取消' }`、`confirmProps: { color: 'red' }`；`onConfirm` resolve true，`onCancel` 與 `onClose` resolve false（只 resolve 一次）
- `showInvalid`：`modals.open`，內容用 `moveToCloudInvalidText`，只有「知道了」按鈕
- `onCloudChanged`：`setMessage({ text: MOVE_TO_CLOUD_CHANGED_TEXT, tone: 'error' })`
- `ctx`：`email: authUser.email`、`accountTimeZone: authUser.timezone`、`localTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || authUser.timezone`
- 結果：`done` → `setMessage({ text: moveToCloudDoneText(result.reminders), tone: 'success' })`、`setLocalCounts({ reminders: 0, groups: 0 })`、`setStoredAuth` 把 `user.timezone` 換成 `result.timezone` 並 `setAuthUser`、`loadAll()`；`archive-failed` → `setMessage({ text: `${MOVE_TO_CLOUD_ARCHIVE_FAILED_TEXT}（${message}）`, tone: 'error' })`；`failed` → `stage === 'read'` 時顯示 `MOVE_TO_CLOUD_READ_FAILED_TEXT`，其他顯示 `message`；`busy` / `cancelled` / `invalid` 不另外通知。除了 `busy` 以外的結果都呼叫 `loadAll()`，讓主畫面跟警告裡看到的雲端資料一致（spec 流程 b「同時更新主畫面 state」）
- `sessionExpiredAlert` 的 title 改成 `sessionExpiredTitle(reminders.length)`

- [ ] **Step 3: 型別檢查、lint、全部前端測試**

Run: `cd frontend; npx tsc --noEmit; npm run lint; npx jest`
Expected: 沒有錯誤，全部 PASS

- [ ] **Step 4: 手動驗證（spec「測試 → 手動」）**

用本機後端（`backend` 的 `npm run start:dev`）+ `cargo tauri dev`：
1. 本機模式建 2 個群組、提醒含每週、每隔 N 分鐘、停用的各一 → 登入一個已有 1 則提醒的測試帳號 → 側邊欄出現「把本機 N 則提醒搬到此帳號」
2. 按下 → 警告數字正確（雲端 1 則、本機 N 則）→ 取消 → 什麼都沒變
3. 再按 → 警告開著時用另一個瀏覽器分頁對同帳號新增一則 → 按確認 → 看到「雲端資料剛剛有變動，請重新確認」並重新跳警告，雲端數字變成 2
4. 確認 → 成功通知；清單與網頁版一致、群組順序一致；入口消失；`%APPDATA%\com.funtime.remindme`（dev 為對應的 app data 目錄）出現 `local.db.uploaded-*`
5. 登出 → 本機模式是空的；重新登入 → 雲端資料都在

- [ ] **Step 5: 更新兩份 spec，Commit**

```bash
git add frontend/src docs/superpowers/specs
git commit -m "feat(frontend): 側邊欄「搬到此帳號」入口與確認流程"
```
