# 套件安全更新（設計）

- 狀態：已核准（2026-12-16）
- 範圍：`frontend/`、`backend/`、`src-tauri/` 的依賴套件

## 目的

使用者要求檢查目前用到的所有套件，過舊的就更新到安全的新版。

2026-12-16 盤點結果：

| 子專案 | 結果 |
|--------|------|
| 後端（雲端，對外開放） | `npm audit` 47 個弱點（critical 3、high 12）。body-parser、qs 的 DoS 可以直接從網路觸發 |
| 前端 | `npm audit` 40 個弱點（critical 3、high 8），幾乎都在建置與測試工具。Next.js 的 critical 只影響 Next 伺服器；網頁版是靜態匯出（`output: 'export'`），由 Caddy 提供，不受影響 |
| 桌面版（Rust） | 這台沒有 `cargo audit`。`cargo update --dry-run` 顯示 Tauri 2.11→2.13、wry、webview2-com、hyper、time 等都有相容的新版 |

## 做法比較

| 做法 | 取捨 | 結論 |
|------|------|------|
| **A. 只升同一個大版本內的新版 + `npm audit fix`** | 清掉所有 critical 和後端可從網路觸發的弱點；風險低，靠現有自動測試加一輪手動驗證 | **採用**（使用者 2026-12-16 選定） |
| B. A 再加上跨大版本升級（Prisma 7、NestJS 12、TypeScript 7、ESLint 10） | 版本最新，但 Prisma 7 改了連資料庫的方式，正式環境資料庫要一起驗證；工作量是 A 的好幾倍，安全效益很少（Prisma 7 清掉的弱點只在執行 migration 指令時用到，外部碰不到） | 不採用 |
| C. 只修有弱點的套件 | 改動最少，但舊版會繼續累積 | 不採用 |

## 目標

- 三個子專案都升到目前大版本內的最新版，例如：
  - 前端：`next` 與 `eslint-config-next` 16.5.x、`react` / `react-dom` 19.3.x、Mantine 9.9.x、`@tauri-apps/api` 2.13.x、`lucide-react`、`dayjs`、`postcss`、`jest` 30.5.x、`ts-jest`、`@types/*`
  - 後端：`@nestjs/*` 11.2.x（swagger 11.4.x）、`jest`、`ts-jest`、`typescript-eslint` 8.x、`prettier`、`supertest` 等
  - Rust：`cargo update` 更新 `Cargo.lock`（Tauri 2.13、外掛、wry 等）
- `@tauri-apps/api` 的 major.minor 跟 `tauri` crate 對齊（Tauri CLI 會檢查兩者版本是否一致）
- 更新後 `npm audit` 沒有 critical；剩下的弱點都是要跨大版本才能修、或還沒有修正版的，逐一列在本文件最後並註明原因

## 非目標

- 跨大版本升級：Prisma 7、NestJS 12、TypeScript 7、ESLint 10、`@types/node` 換大版本、Rust 的 `reqwest` 0.12→0.13、`@vercel/ncc` 0.38→0.45（0.x 的 minor 依 semver 視同破壞性改動）
- 改功能或改程式行為。新版要求的程式調整（型別、棄用的 API）只做最小修改
- Node 版本（CI 與 Docker 映像都用 Node 20）

## 絕對不能發生

- 正式環境的資料庫 schema 被改（Prisma 維持 6.x，不產生新的 migration）
- 雲端更新後，已安裝的桌面版（0.5.0、0.6.0）不能用（API 的請求與回應格式不能變）
- 為了消掉 audit 警告而降版，或使用 `npm audit fix --force`（它會跨大版本，甚至建議把 ts-jest 降到 27.0.3）

## 限制與決定

- `package-lock.json` 與 `Cargo.lock` 的變動**要 commit**：雲端部署（Docker 裡的 `npm ci`）和 CI 都靠 lockfile 安裝套件。「不 commit package-lock」的規則是針對無意間被改到的情況，這次是刻意升版（Claude 的判斷）
- 原本釘死版本的套件（`next`、`react`、`react-dom`、`eslint-config-next` 沒有 `^`）維持釘死，只改版本號（Claude 的判斷）
- 不用 `overrides` 強制指定深層套件的版本；修不掉的就列出來（Claude 的判斷，避免讓上層套件拿到它沒測過的版本）
- 前端改程式前先讀 `node_modules/next/dist/docs/`（`frontend/AGENTS.md`）
- 工作在本機分支，完成後在本機合併進 `main`；push 要先經過使用者同意

## 驗證

- 前端：`npm run lint`、`npm test`、`npm run build`
- 後端：`npx eslint`（只看結果，CI 目前也不擋）、`npm test`、用根目錄 `docker-compose.yml` 的 PostgreSQL 跑 `prisma migrate deploy` 和 `npm run test:e2e`、`npm run build`
- Rust：`cargo test`、`npx @tauri-apps/cli@2 build --no-bundle`（設定兩個 API_BASE_URL 指向正式環境）
- 手動（使用者）：用本機建出的桌面版連正式環境，確認登入後清單正常、點提醒列開編輯並儲存、時間欄位、拖拽排序、提醒彈窗出現在目標螢幕、開機自啟開關

## 發佈與部署

- 後端與網頁版：在另一台電腦執行 `./deploy/deploy.sh` 重新部署（Docker 會依新的 lockfile 安裝），可以跟還沒做的網頁版重新部署合併成一次
- 自動測試的 HTTP 層只涵蓋登入與帳號資料搬移，提醒、群組、顯示設定、`/scheduler/due` 沒有在新版 Express 上被真的 client 打過（最終審查 Important #1）。所以部署多兩步：
  - **部署前**在 VM 上替目前的映像檔加標籤，`deploy.sh` 最後的 `docker image prune -f` 只清沒有標籤的映像檔，加了標籤的舊版就會留著：
    `docker tag remindme-backend:latest remindme-backend:pre-deps && docker tag remindme-web:latest remindme-web:pre-deps`
  - **部署後**用已安裝的 0.6.0 桌面版和手機網頁版各點一輪：登入、清單、編輯並儲存、拖拽排序，並等一則提醒到期跳出彈窗（這會打到 `/scheduler/due`）
  - 有問題要退回：`docker tag remindme-backend:pre-deps remindme-backend:latest && docker tag remindme-web:pre-deps remindme-web:latest`，再執行 `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d`。這次沒有 migration，資料庫不用動。確認新版沒問題後，再用 `docker image rm remindme-backend:pre-deps remindme-web:pre-deps` 清掉舊版
- 桌面版：不單獨發佈，跟自動更新一起放進 0.7.0（Claude 建議的順序：先更新套件，再做自動更新）

## 留給實作者

- 用 `npm update` 還是逐一 `npm install 套件@版本`
- 新版要求的小幅程式調整怎麼改

## 更新後仍存在的弱點

2026-12-16 實作後的 `npm audit`：

| 子專案 | 更新前 | 更新後 |
|--------|--------|--------|
| 後端 | 47（critical 3、high 12、moderate 31、low 1） | 23（high 4、moderate 19） |
| 前端 | 40（critical 3、high 8、moderate 28、low 1） | 18（moderate 18） |

剩下的都是開發或部署工具，外部無法觸發：

- **後端 high ×4**：`prisma`、`@prisma/config`、`deepmerge-ts`、`effect`。問題在 Prisma CLI 載入自己的設定檔，只在執行 `prisma generate`、`prisma migrate deploy` 時用到，不處理外部輸入。要升到 Prisma 7 才修得掉（非目標）。
- **後端 moderate**：`@nestjs/cli` → `glob` / `minimatch`，要升 `@nestjs/cli` 12 才修得掉（非目標）；其餘同下面的 jest。
- **前後端 moderate**：jest 30 → `babel-plugin-istanbul` / `test-exclude` → `glob` / `minimatch`，只在跑測試時用到。npm 提供的「修法」是把 jest 降到 30.4.2，違反「不降版」，不採用；等 jest 出新版再更新。
- **Rust**：這台沒有 `cargo audit`，只做了相容版本更新（`cargo update`：Tauri 2.13.1、wry 0.58、hyper 1.13 等），沒有掃描弱點。
- 本機全域的 `@tauri-apps/cli` 是 2.11.2，build 時會出現「STATIC_VCRUNTIME is deprecated」警告。這是 CLI 的行為，專案程式沒問題，VC runtime 照樣靜態連結；更新全域 CLI 就會消失。
