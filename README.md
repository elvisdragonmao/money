# em$

`pnpm dev` 和 `pnpm preview` 可開啟前端預覽。要執行會寫入 SQLite 的帳本，先執行 `pnpm build`，再以 `pnpm start` 啟動 Fastify。預設在 [http://127.0.0.1:4317](http://127.0.0.1:4317)。

初次啟動正式帳本前，將至少 12 個字元的帳本密碼放在本機權限為 `0600` 的檔案，並在 `apps/server/.env` 裡設定 `EM_MONEY_PASSWORD_FILE`。第一次啟動完成後可移除該設定，後續由登入時輸入的密碼解鎖。設定欄位見 [apps/server/.env.example](apps/server/.env.example)。預覽的瀏覽器資料與正式 SQLite 帳本分開。

經反向代理對外開放時，設定 `EM_MONEY_TRUST_PROXY`（`true` 或代理伺服器位址／CIDR，以逗號分隔），登入嘗試次數才會依實際來源 IP 分開計算。

## 專案結構

```
packages/core/   @em-money/core   前後端共用的帳本模型、規則與計算（純 TypeScript，無 React、無 Node API）
apps/server/     @em-money/server Fastify 服務
  src/main.ts, config.ts            啟動與環境變數
  src/app.ts                        組裝儲存、登入、同步與路由
  src/http/                         路由；/api 下的路由預設需要登入，公開或工作者路由需在 route config 標示 access
  src/auth/                         登入工作階段
  src/storage/                      SQLite 帳本（每筆交易、帳戶、資金流、規則各一列）與加密憑證庫
  src/sync/                         同步編排、排程、互動驗證工作、明細格式與匯入
  src/sources/                      各來源讀取器：browser/ 共用瀏覽器、banks/、reports/、etherfi/、polymarket.ts
  src/wallet/ mcp/ ai/ cli/         錢包截圖、MCP、模型清單、命令列工具
  test/                             node --test
apps/web/        @em-money/web    React 前端
  src/app/                          外殼：路由、側欄、通知、登入、同步控制
  src/api/                          伺服器 API 與帳本查詢、寫入
  src/features/                     各頁面
  src/ui/                           自有共用元件（從 @/ui/components 匯入）與 hooks，不使用元件庫
  src/styles/                       tokens、base、ui/（每個元件一檔）、layout/、features/；index.css 說明匯入順序
  src/demo/                         無後端時的示範資料
```

### 帳本資料庫

私有資料預設都放在 repo 的 `data/`（已被 git 與 Docker 忽略，可用 `EM_MONEY_DATA_DIR` 改位置）：帳本 `ledger.sqlite`、`worker-token`、`mcp-token`、銀行瀏覽器設定檔 `browser-profiles/` 與 `backups/`。個別路徑仍可用 `EM_MONEY_DATABASE`、`EM_MONEY_BROWSER_DIR`、`EM_MONEY_WORKER_TOKEN_FILE`、`EM_MONEY_MCP_TOKEN_FILE` 覆寫。

帳本存在 SQLite。交易、帳戶、資金流、規則、同步來源與同步紀錄各一張表、一筆一列；完整內容在 `data` 欄，日期、帳戶、金額（`amount_minor` 為整數分）、分類、狀態等欄位由 SQLite 自動產生並建立索引，可直接查詢，例如：

```sql
SELECT category, sum(amount_minor) / 100.0 FROM transactions
WHERE kind = 'expense' AND date >= '2026-11-01' GROUP BY category;
```

程式只支援目前的資料庫格式，遇到舊格式會拒絕開啟，不會自動轉換。分類清單、餐次判斷規則、提款與存款配對都屬帳本邏輯，放在 `packages/core`。

## 銀行同步

自動同步來源 ID 為 `cathay`、`chinatrust`、`line`、`taishin`、`post`、`paypal`、`wise`、`etherfi` 和 `polymarket`。伺服器可使用 Web 瀏覽器工作階段，或由另外的連線程式提供已正規化的明細。

- 在「資料同步」按「立即同步」會並行查詢已連線來源，按個別銀行的「同步」則只查該來源。尚未連線時，用「重新授權」啟動該來源的登入驗證，成功讀取後才能同步。需驗證時，帳本會顯示銀行的原始圖形驗證圖片或驗證碼欄位。驗證內容與圖片限該次登入工作階段使用，略過某一來源不會中止其餘來源。
- 每個機構旁的問號列出配置中的讀取方式。歷史查詢上限是機構網站、App 或報表的範圍。帳本的網銀讀取器使用目前頁面結果，報表讀取器使用下載到的報表。
- 瀏覽器模式在 `apps/server/.env` 設定 Chromium 執行檔、私有瀏覽器資料目錄和 `EM_MONEY_CONNECTED_BANKS`。執行 `pnpm bank:authorize line` 或其他來源 ID，在第一方網銀完成驗證後關閉視窗。同步只讀取明細頁；授權到期、欄位結構不合或資料來源只允許其他登入方式時會回報狀態。
- 外部連線程式由 `EM_MONEY_CONNECTOR` 設定絕對路徑，接收一個來源 ID 參數，從標準輸出回傳 `accounts` 和 `transactions`。金額用整數分，正值為收入，負值為支出。交易應提供跨次查詢固定的 `id`；缺少識別碼時用帳戶、日期、金額、原始摘要和同組序號比對。完整欄位見 [statement.ts](apps/server/src/sync/statement.ts)。
- 若連線工作者已取得明細，也可帶 `EM_MONEY_WORKER_TOKEN` 呼叫 `POST /api/connector-result/:id`。帳本的資料同步頁只會在服務端成功收錄資料後顯示完成。排程依台北時間，預設 05:00。

國泰、中信、LINE Bank、台新與中華郵政共用「匯入期間」選擇，可選全部、本週、本月或自訂日期。LINE Bank 友善網銀提供最近 30 天，查詢時核對帳號、餘額、完整筆數與畫面金額。Richart 目前可經「看更多」載入當月及前 11 個月份，逐筆保存交易日期、帳務日期、摘要、備註與轉帳說明；使用銀行交易識別碼避免同日同額明細互相覆蓋。中華郵政可查近一年，依六個月單次上限分段查詢全部存簿帳戶，核對查詢條件與完整筆數，並保留備註、附言及續行內容。較早紀錄可手動匯入。

瀏覽器讀取涵蓋網銀明細頁及 PayPal、Wise 官方 CSV。Wise 支援記住的帳戶、密碼、簡訊與新裝置郵件核准；交易匯出頁限制為過去一年、最多 10,000 筆，匯入時保留交易對象、備註、原始欄位並計入帳戶側手續費。Polymarket 使用憑證庫的公開錢包地址（或 `EM_MONEY_POLYMARKET_WALLET`），指定 `start=1` 並讀取全部游標分頁，僅同步入出金。

ether.fi 改用官方 `https://mcp.ether.fi/mcp`。在「資料同步 → ether.fi Cash → 重新授權」開啟官方 OAuth 頁面，只請求 `transactions:read`，以原帳戶的 Passkey 核准。回呼網址為網站 origin 加上 `/api/oauth/etherfi/callback`，採用一次性 state 與 PKCE；授權 token 與 OAuth client 資料存進登入密碼加密的 SQLite 憑證庫。連線有效期以 ether.fi 官方授權為準（目前 90 天），撤銷本機連線會刪除本機 token。使用 `list_transactions` 讀取全部 `nextPage` 分頁，只匯入已入帳交易。保留商家、卡末四碼、原幣金額、類型與狀態；負數刷卡金額按退款入帳，入金、出金及資產存入記為資金移動。每頁最多 100 筆、頁碼上限 200；不完整回應不會部分寫入。所選期間依臺北時區轉成 ISO 時間。背景同步沿用加密 token，並使用有效登入工作階段的金鑰副本；副本在該次同步結束時清除。服務重啟後需先登入一次，或明確設定 `EM_MONEY_PASSWORD_FILE` 供無人值守啟動使用。

## Ubuntu Server 執行環境

正式服務可使用 Docker。容器包含 Node.js 26、Chromium、Xvfb 和中文字型，並以非 root 使用者執行。中國信託、PayPal、Wise 與 ether.fi 使用一般 Chrome 模式，在 Linux 沒有 `DISPLAY` 時自動啟動 Xvfb 虛擬螢幕；每次同步結束會關閉瀏覽器與該次虛擬螢幕。Mac／Windows 上從網頁同步時使用 Chrome 背景模式；只有明確執行 `bank:authorize` 的人工除錯流程才顯示視窗。其他來源依各自讀取方式啟動。瀏覽器的除錯連線只綁定容器內的 loopback。

```sh
cat > .env <<'ENV'
EM_MONEY_DATA=/absolute/private/em-money
EM_MONEY_ORIGIN=https://ledger.example.com
EM_MONEY_CONNECTED_BANKS=cathay,chinatrust,line,taishin
EM_MONEY_TRUST_PROXY=172.16.0.0/12
ENV
docker compose up -d --build
```

`compose.yaml` 只在 loopback 公開 4317，前面需要有 TLS 反向代理。映像檔內含 Codex CLI；要用 Codex 辨識截圖或讀取模型清單，在 `.env` 設定 `EM_MONEY_CODEX_HOME` 為主機上已登入的 `~/.codex`，容器會與主機共用同一份登入。資料目錄要讓容器的 UID 1000 可讀寫；`EM_MONEY_TRUST_PROXY` 填反向代理連進容器時的來源位址，登入次數限制才會以真正的用戶端 IP 計算。

需要無人值守啟動時，可另外掛入密碼檔並設定 `EM_MONEY_PASSWORD_FILE`。SQLite 與各銀行設定檔保存在 `/data`。銀行憑證匯入同一個 SQLite 後，由帳本登入密碼解鎖。驗證碼與驗證圖片由帳本網頁顯示。主機原生執行時，需先安裝 Chrome／Chromium 與 `xvfb`，並設定 `EM_MONEY_CHROMIUM` 的絕對路徑。容器使用的 seccomp 設定取自 Playwright 官方專案，授權文字在 `deploy/PLAYWRIGHT-LICENSE`。Linux 有視窗瀏覽器使用 Xvfb 的環境需求見 [Playwright 官方文件](https://playwright.dev/docs/ci#running-headed)。

同步下載的 CSV 在讀取後立即刪除，下載或讀取失敗也會清理；上傳截圖交給 Codex CLI 時使用獨立暫存目錄，成功或失敗都會刪除。圖形驗證圖片僅放在記憶體，回答、取消或逾時即清空。銀行專用設定檔保留 Cookie 與裝置識別；錯誤診斷每家只保留最新的 `last-error.png` 與欄位摘要，後續錯誤會覆寫。

## 錢包截圖與 MCP 匯入

街口支付與 iPASS MONEY 可從「新增記錄」選擇錢包帳戶，也可在「資料同步」按「上傳截圖」，將多張圖片拖入框中，或按中央的「選擇截圖」。每批最多 12 張 PNG、JPG 或 WebP，單張 5 MB、合計 15 MB。截圖會送至「設定」選擇的 Codex CLI 或 OpenAI API 模型，帳本只將通過格式驗證的交易寫入每日核對。截圖不存入 SQLite。

MCP 的 `import_wallet_transactions` 可在「新增記錄與匯入錢包交易」權限開啟時使用。`source` 為 `jkpay` 或 `ipass`，`transactions` 為一組含 `date`、`name`、`amountMinor` 和 `kind` 的物件。日期使用 `YYYY-MM-DD`，金額用整數分，例如 `5500` 代表 NT$55。`kind` 為 `expense`、`income`、`transfer_in` 或 `transfer_out`。可附 `time` 與畫面可辨識的 `ref` 交易編號以協助去重。

## Polymarket

使用已設定的公開錢包地址，透過官方 Data API v2 讀取全部活動、目前及已平倉部位。各路徑沿游標讀至最後一頁，並與 `trades?taker_only=false` 核對逐筆成交。可用資金以 Polygon 主網的唯讀 `eth_call` 查詢 pUSD、USDC.e 與 USDC，同一區塊的餘額加總後，再與官方持倉市值相加。

上述讀取不需要私鑰或交易 API Key。可設定 `EM_MONEY_POLYGON_RPC_URL` 為自己的 HTTPS RPC；預設使用公開 Polygon RPC。讀取或分頁不完整時不寫入部分結果，也不將未知資產當成 0。投資買賣列為資金移動，持倉收益列為收入；活動保留原始金額精度與市場、結果、數量、單價及交易雜湊。

參考：[官方 Data API v2](https://data-api.polymarket.com/v2/docs)、[錢包活動](https://docs.polymarket.com/trading/wallet-activity)、[合約地址](https://docs.polymarket.com/resources/contracts)。

## 銀行憑證

在服務執行主機，將既有私有憑證檔匯入同一個帳本 SQLite。使用 `pnpm bank:import-credentials /絕對路徑/銀行憑證.json`。匯入器接受以來源 ID 為鍵的 JSON，欄位為 `identity`、`username`、`password` 或公開的 `address`，也可讀取既有標示「身分證字號」、「使用者代號」和「密碼」的本機文件。預設寫入 `data/ledger.sqlite`（或 `EM_MONEY_DATABASE`），並於終端機輸入帳本密碼，或透過 `EM_MONEY_PASSWORD_FILE` 提供。憑證檔只開放擁有者讀寫。更新原始憑證文件後，需要重新執行匯入；同步讀取的是 SQLite 中已加密的憑證。

SQLite 憑證以帳本密碼經 scrypt 衍生的金鑰進行 AES-256-GCM 加密。服務啟動後，以 SQLite 的驗證值檢查輸入的帳本密碼。成功登入才解鎖該工作階段，登出或服務重啟後需重新登入。驗證碼及圖形驗證圖片不入庫。排程使用既有網銀登入工作階段。

## MCP

設定 `EM_MONEY_MCP_TOKEN` 後，將 MCP 客戶端指向 `http://127.0.0.1:4317/mcp`，並設定 Bearer 金鑰。同一份權限可在帳本的「設定」中調整。Codex 模型列表直接由執行帳本主機的 Codex CLI 取得，OpenAI API 模型列表使用執行環境的 `OPENAI_API_KEY`。

驗證指令為 `pnpm test`、`pnpm typecheck` 和 `pnpm build`。

### 首頁瀏覽統計

網址與部署設定公開，預設不啟用。設定 `VITE_ANALYTICS_DOMAIN` 為正式站主機名、
`VITE_ANALYTICS_ENDPOINT` 為 HTTPS 收集端點，並重建前端。啟用 Umami 時使用
`https://你的統計站/api/send` 並設定 `VITE_UMAMI_WEBSITE_ID`。自訂收集器可留空網站 ID，
接收 `{hostname, url, title}` 的 JSON POST，再轉發給 GA4 或其他分析服務。GA4 的
Measurement Protocol 金鑰應保留在收集器，不能放在前端環境變數裡。

只在正式主機名的根路徑送出一次固定頁名的瀏覽事件。應用程式不會執行第三方追蹤
腳本，也不會傳送帳號、內容、動態路徑、網址參數、referrer 或 Cookie。有設 CSP 的部署
需在 `connect-src` 允許該 HTTPS 收集端點。
