# em$

`pnpm dev` 和 `pnpm preview` 可開啟前端預覽。要執行會寫入 SQLite 的帳本，先執行 `pnpm build`，再以 `pnpm start` 啟動 Fastify。預設在 [http://127.0.0.1:4317](http://127.0.0.1:4317)。

啟動正式帳本前，將至少 12 個字元的帳本密碼放在本機權限為 `0600` 的檔案，並在 `apps/web/.env` 裡設定 `EM_MONEY_PASSWORD_FILE`。設定欄位見 [apps/web/.env.example](apps/web/.env.example)。帳本密碼和銀行密碼各自使用獨立的檔案。預覽的瀏覽器資料與正式 SQLite 帳本分開。

## 銀行同步

來源 ID 為 `cathay`、`chinatrust`、`line`、`taishin` 和 `post`。伺服器可使用 Web 瀏覽器工作階段，或由另外的連線程式提供已正規化的明細。

- 瀏覽器模式在 `apps/web/.env` 設定 Chromium 執行檔、私有瀏覽器資料目錄和 `EM_MONEY_CONNECTED_BANKS`。執行 `pnpm bank:authorize line` 或其他來源 ID，在第一方網銀完成驗證後關閉視窗。同步只讀取明細頁；授權到期、欄位結構不合或資料來源只允許其他登入方式時會回報狀態。
- 外部連線程式由 `EM_MONEY_CONNECTOR` 設定絕對路徑，接收一個來源 ID 參數，從標準輸出回傳 `accounts` 和 `transactions`。金額用整數分，正值為收入，負值為支出。交易應提供跨次查詢固定的 `id`；缺少識別碼時用帳戶、日期、金額、原始摘要和同組序號比對。完整欄位見 [bankSync.ts](apps/web/server/bankSync.ts)。
- 若連線工作者已取得明細，也可帶 `EM_MONEY_WORKER_TOKEN` 呼叫 `POST /api/connector-result/:id`。帳本的資料同步頁只會在服務端成功收錄資料後顯示完成。排程依台北時間，預設 05:00。

## MCP

設定 `EM_MONEY_MCP_TOKEN` 後，將 MCP 客戶端指向 `http://127.0.0.1:4317/mcp`，並設定 Bearer 金鑰。同一份權限可在帳本的「設定」中調整。Codex 模型列表直接由執行帳本主機的 Codex CLI 取得，OpenAI API 模型列表使用執行環境的 `OPENAI_API_KEY`。

驗證指令為 `pnpm test`、`pnpm typecheck` 和 `pnpm build`。
