# 套件安全更新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 後端、前端、桌面版（Rust）的依賴都升到目前大版本內的最新版，清掉所有 critical 與後端可從網路觸發的弱點，功能不變。

**Architecture:** 每個子專案各一個任務，各自升版、各自跑完整驗證後 commit。不改程式行為；新版要求的程式調整只做最小修改。最後一個任務填寫殘留弱點、讓使用者手動驗證，再在本機合併進 `main`。

**Tech Stack:** npm 10（本機 Node 22；CI 與 Docker 用 Node 20）、NestJS 11 + Prisma 6 + jest、Next.js 16（靜態匯出）+ Mantine 9、Tauri 2（cargo）

**Spec:** `docs/superpowers/specs/2026-12-16-dependency-security-update-design.md`

## Global Constraints

- 只升同一個大版本：`prisma` / `@prisma/client` 維持 6.x、TypeScript 5.x、ESLint 9.x、前端 `@types/node` 20.x、後端 `@types/node` 24.x、Rust `reqwest` 0.12、`@vercel/ncc` 0.38
- 禁止 `npm audit fix --force`、禁止 `overrides`、禁止降版
- `package-lock.json` 與 `Cargo.lock` 的變動要 commit
- 原本釘死版本的 `next`、`react`、`react-dom`、`eslint-config-next` 維持釘死（`--save-exact`）
- 不產生新的 Prisma migration；API 的請求與回應格式不變（已安裝的 0.5.0、0.6.0 要能繼續用）
- 前端改程式前先讀 `frontend/node_modules/next/dist/docs/`（`frontend/AGENTS.md`）
- 不用 `cargo tauri dev`（這台沒裝，正式環境的 CORS 也不允許 localhost:3001）
- 分支 `chore/deps-update`；使用者同意才 commit、push；只結束自己開的程式
- commit 訊息、註解、文件用中文

## Review Focus

- JSON body 的 2mb 上限在 body-parser 更新後仍然有效（這次修的弱點之一正是「limit 設錯時大小限制被悄悄關掉」）→ Task 1 新增「超過 2mb → 413」的測試
- Next 16.5 的靜態匯出仍產生 Tauri 視窗要載入的頁面（`out/popup.html`、`out/popup-manager.html`、`out/login.html`）→ Task 2 的驗證步驟逐一檢查
- 升級不能改到正式資料庫：Prisma 版本不變、`backend/prisma/` 沒有新檔、`prisma migrate status` 顯示 schema 已是最新 → Task 1 驗證
- Mantine 9.1→9.9 可能改變彈窗與時間欄位的鍵盤行為（14d66424 依賴 capture 階段攔 ↑↓、Esc 先收起下拉）→ 沒有元件測試環境，列入 Task 4 的手動驗證
- Tauri 2.11→2.13 可能影響透明彈窗、目標螢幕定位、單一執行個體、開機自啟 → 列入 Task 4 的手動驗證

---

### Task 1: 後端套件更新

**Files:**
- Modify: `backend/package.json`、`backend/package-lock.json`
- Test: `backend/src/account-data/account-data.http.spec.ts`（在「約 300KB 的請求 → 不是 413」之後新增一個測試）

**Interfaces:**
- Consumes: 無
- Produces: 分支 `chore/deps-update`（後面的任務都在這個分支上）

- [ ] **Step 1: 開分支**

Run: `git switch -c chore/deps-update`
Expected: `Switched to a new branch 'chore/deps-update'`

- [ ] **Step 2: 新增 body 上限測試**

沿用同檔案的 `server()`、`auth()`：

```ts
it('超過 2mb 的請求 → 413（body 大小上限仍有效）', async () => {
  const res = await request(server())
    .post('/account/data/validate')
    .set('Authorization', auth())
    .send({ ...validBody(), padding: 'x'.repeat(2 * 1024 * 1024 + 1) });
  expect(res.status).toBe(413);
});
```

- [ ] **Step 3: 在舊版本上跑，確認測試本身正確**

Run（`backend/`）: `npx jest src/account-data/account-data.http.spec.ts`
Expected: 全部 PASS（這個測試固定目前的行為，升版後要繼續 PASS）

- [ ] **Step 4: 記下升版前的基準**

Run: `npm audit` → 記下總數（預期 critical 3、high 12、moderate 31、low 1）；`npx eslint "{src,apps,libs,test}/**/*.ts" 2>&1 | tail -3` → 記下錯誤數

- [ ] **Step 5: 升版**

Run: `npm update --save`，接著 `npm audit fix`（不加 `--force`）
Expected: `npm ls prisma @prisma/client` 都是 6.19.x；`npm ls @nestjs/core` 是 11.2.x；`package.json` 沒有任何套件換了大版本

- [ ] **Step 6: 單元測試與建置**

Run: `npx prisma generate && npm test && npm run build`
Expected: 全部 PASS，build 成功；`npx eslint` 的錯誤數不多於 Step 4

- [ ] **Step 7: e2e 測試（用獨立的資料庫，不動本機開發用的 `remindme`）**

Run（repo 根目錄）: `docker compose up -d db`，然後 `docker exec remindme-dev-db createdb -U postgres remindme_deps_e2e`
Run（`backend/`，環境變數 `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/remindme_deps_e2e?schema=public`、`JWT_ACCESS_SECRET=ci-only-not-a-secret-0123456789abcdef`）: `npx prisma migrate deploy && npx prisma migrate status && npm run test:e2e`
Expected: migrate status 顯示 `Database schema is up to date!`；e2e 全部 PASS
收尾: `docker exec remindme-dev-db dropdb -U postgres remindme_deps_e2e`

- [ ] **Step 8: 確認沒有新的 migration、弱點清單**

Run: `git status --short backend/prisma` → 沒有輸出；`npm audit` → critical 0，把剩下的弱點（套件、等級、為什麼修不掉）記下來給 Task 4

- [ ] **Step 9: Commit**（使用者同意後）

```bash
git add backend/package.json backend/package-lock.json backend/src/account-data/account-data.http.spec.ts
git commit -m "chore(backend): 套件升到同大版本的最新版（NestJS 11.2 等，修正 body-parser、qs 等弱點）"
```

---

### Task 2: 前端套件更新

**Files:**
- Modify: `frontend/package.json`、`frontend/package-lock.json`
- Modify（只在新版要求時）: `frontend/src/**` 的最小調整

**Interfaces:**
- Consumes: 分支 `chore/deps-update`
- Produces: `@tauri-apps/api` 2.13.x（Task 3 要讓 `tauri` crate 跟它對齊）

- [ ] **Step 1: 升版前的基準**

Run（`frontend/`）: `npm run lint && npm test`、`npm audit`（預期 critical 3、high 8、moderate 28、low 1）
Expected: lint、test 都 PASS

- [ ] **Step 2: 升級釘死版本的套件**

Run: `npm view next@16 version`、`npm view react@19 version` 取 16.x 與 19.x 的最新版（盤點時是 next 16.5.2、react 19.3.1），然後
`npm install --save-exact next@<16.x 最新> eslint-config-next@<同版本> react@<19.x 最新> react-dom@<同版本>`
Expected: `package.json` 這四個仍沒有 `^`

- [ ] **Step 3: 升級其他套件**

Run: `npm update --save`，接著 `npm audit fix`（不加 `--force`）
Expected: `typescript` 5.x、`eslint` 9.x、`@types/node` 20.x、`@tauri-apps/api` 2.13.x、`@mantine/*` 9.x 且彼此同版本

- [ ] **Step 4: lint、測試、建置**

Run: `npm run lint && npm test`，再用 `NEXT_PUBLIC_API_BASE_URL=https://example.invalid npm run build`
Expected: 全部 PASS；如果有錯誤，先讀 `node_modules/next/dist/docs/` 相關章節再做最小修改

- [ ] **Step 5: 確認靜態匯出的頁面都在**

Run: `ls out/index.html out/login.html out/popup.html out/popup-manager.html`
Expected: 四個檔案都存在

- [ ] **Step 6: 弱點清單**

Run: `npm audit` → critical 0，把剩下的弱點記下來給 Task 4

- [ ] **Step 7: Commit**（使用者同意後）

```bash
git add frontend/package.json frontend/package-lock.json   # 加上 Step 4 有改到的原始碼
git commit -m "chore(frontend): 套件升到同大版本的最新版（Next 16.5、React 19.3、Mantine 9.9 等）"
```

---

### Task 3: 桌面版 Rust 套件更新

**Files:**
- Modify: `src-tauri/Cargo.lock`（`Cargo.toml` 不用改，`tauri = "2.11.2"` 已允許 2.13）

**Interfaces:**
- Consumes: Task 2 的 `@tauri-apps/api` 2.13.x
- Produces: `src-tauri/target/release/app.exe`（連正式環境，給 Task 4 手動驗證）

- [ ] **Step 1: 更新 lockfile**

Run（`src-tauri/`）: `cargo update`
Expected: `cargo tree -i tauri --depth 0` 顯示 2.13.x，major.minor 跟 `frontend/node_modules/@tauri-apps/api/package.json` 的版本一致；`reqwest` 的直接依賴仍是 0.12.x

- [ ] **Step 2: Rust 測試**

Run: `cargo test`
Expected: 全部 PASS

- [ ] **Step 3: 建出連正式環境的測試版**

取得網址: `gh variable get API_BASE_URL`
Run: 設定 `NEXT_PUBLIC_API_BASE_URL` 與 `REMINDME_API_BASE_URL` 為該網址 → `frontend/` 執行 `npm run build` → repo 根目錄執行 `npx @tauri-apps/cli@2 build --no-bundle`
Expected: 建置成功、沒有「version mismatched Tauri packages」的錯誤，產出 `src-tauri/target/release/app.exe`

- [ ] **Step 4: Commit**（使用者同意後）

```bash
git add src-tauri/Cargo.lock
git commit -m "chore(tauri): Rust 套件升到相容的最新版（Tauri 2.13、wry 等）"
```

---

### Task 4: 殘留弱點紀錄、手動驗證、合併

**Files:**
- Modify: `docs/superpowers/specs/2026-12-16-dependency-security-update-design.md`（「更新後仍存在的弱點」一節）

**Interfaces:**
- Consumes: Task 1、2 記下的弱點清單；Task 3 的 `app.exe`
- Produces: 合併進本機 `main` 的分支

- [ ] **Step 1: 填寫殘留弱點**

照子專案分組，每條寫：套件、等級、為什麼這次不修（要跨大版本，例如 Prisma 7；或還沒有修正版）、外部能不能觸發。Rust 註明「沒有 `cargo audit`，只做了相容版本更新」。

- [ ] **Step 2: 請使用者手動驗證**

已安裝的 RemindMe 有單一執行個體限制，請使用者先自己從系統匣結束它（不要替使用者結束），再啟動 `src-tauri/target/release/app.exe`。驗證清單：
1. 登入後雲端清單正常顯示
2. 點提醒列開編輯彈窗，改標題儲存；有改動時按 Esc 會跳確認
3. 時間欄位：↑↓ 跨整點會進位；下拉開著時按 Esc 先收起下拉，不關彈窗
4. 拖拽排序
5. 提醒彈窗出現在目標螢幕
6. 顯示設定裡的開機自啟開關可以切換

Expected: 使用者回報 6 項都正常

- [ ] **Step 3: Commit 文件**（使用者同意後）

```bash
git add docs/superpowers/specs/2026-12-16-dependency-security-update-design.md docs/superpowers/plans/2026-12-16-dependency-security-update.md
git commit -m "docs: 套件安全更新的設計、計畫與殘留弱點"
```

- [ ] **Step 4: 合併進 main**

Run: `git switch main && git merge --ff-only chore/deps-update && git branch -d chore/deps-update`
Expected: fast-forward 成功；push 要另外經過使用者同意

- [ ] **Step 5: 更新記憶與交接**

`project_todo.md`：套件更新完成；後端與網頁版要在另一台電腦重新部署（`./deploy/deploy.sh`，跟原本待做的網頁部署合併）；桌面版等自動更新一起發佈 0.7.0
