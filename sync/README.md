# em$ 本機同步

在專案根目錄執行 `node sync/server.mjs`，再開啟 <http://127.0.0.1:4317/overview/index.html#sync>。服務使用 Node.js 內建 SQLite，綁定本機的 127.0.0.1。macOS 預設資料庫在 `~/Library/Application Support/em-dollar/sync.sqlite`。可用 `EM_MONEY_PORT` 與 `EM_MONEY_SYNC_DIR` 指定其他位置。

## 匯入一個來源

1. 點選來源旁的「同步」，選全量或指定日期。全量涵蓋選取的匯出檔，實際可取得的期間由機構決定。
2. 登入機構的官方頁面完成驗證，自交易明細下載檔案。支援第一列為欄名的 CSV 或 TSV，編碼可選 UTF-8 或 Big5。
3. 在同步頁「檢視欄位」，指定交易日期、摘要、正負金額或收支分欄，填入固定的帳戶暱稱並匯入。支出用負數，收入用正數。
4. 到同步紀錄查看新增、重複及區間外筆數。使用同一帳戶暱稱與固定交易識別欄可跨檔去重。缺少識別欄時，同一份檔案可重跑，內容不同且區間重疊的檔案要先核對。

正式匯入的明細可在同步紀錄內查閱。總覽與交易頁仍使用原型資料。直接開啟 HTML 時使用模擬同步。

## 官方路徑盤點

目前根據官方文件確認下列能力。實際登入、下載及檔案結構是個別驗證項目。

| 來源 | 公開文件已確認 | 官方說明 |
| --- | --- | --- |
| 國泰世華 | CUBE App 可選帳戶與時間區間，經電子郵件收取臺外幣電子存摺 | [下載存摺明細](https://www.cathaybk.com.tw/cathaybk/personal/contact/help/faq/?MA=&c=atm&s=maximum) |
| 台新銀行 | Richart 會員可用個人網銀查歷史交易，實際匯出格式待驗證 | [個人網銀常見問題](https://web.taishinbank.com.tw/TSB/customer-service-center/qa/index.html?nav1=type05) |
| 中國信託 | 個人網銀可查存款明細，提供較長期間的下載入口 | [帳戶交易查詢](https://service.ctbcbank.com/FAQ/Page01?kmid=10217) |
| LINE Bank | 友善網銀提供登入後交易明細查詢，檔案下載待驗證 | [友善網銀](https://accessibility.linebank.com.tw/) |
| 中華郵政 | 網路郵局可查交易明細及補寄數位帳戶對帳單 | [數位存款帳戶常見問題](https://www.post.gov.tw/post/internet/B_saving/index.jsp?ID=1628559021256&faq_kind_sn=154&lang=CHINESE&topage=5) |
| 街口支付 | App 可查交易紀錄，較早的紀錄可向客服申請 | [交易核對機制](https://www.jkopay.com/app/contract_and_policy.html) |
| Wise、PayPal | 網站提供交易 CSV 下載 | [Wise 交易紀錄](https://wise.com/help/articles/2489458/how-do-i-download-my-transaction-history)、[PayPal 活動報告](https://www.paypal.com/tw/cshelp/article/help145) |

## 本機模型

「資料同步 → AI 設定」可選 Ollama 或 LM Studio，讀取本機模型並用虛構消費測試。模型服務需先在本機啟動，預設埠分別為 11434 和 1234。匯入流程在本機解析 CSV/TSV，AI 測試只傳送程式內建範例。

模型清單參考 [Ollama List Models](https://docs.ollama.com/api/tags) 和 [LM Studio List Models](https://lmstudio.ai/docs/developer/openai-compat/models)。
