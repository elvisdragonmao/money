# em$ 本機同步

在專案根目錄執行 `node sync/server.mjs`，再開啟 <http://127.0.0.1:4317/overview/index.html#sync>。服務使用 Node.js 內建 SQLite，綁定本機的 127.0.0.1。macOS 預設資料庫在 `~/Library/Application Support/em-dollar/sync.sqlite`。可用 `EM_MONEY_PORT` 與 `EM_MONEY_SYNC_DIR` 指定其他位置。

## 匯入一個來源

1. 點選來源旁的「同步」，選全量或指定日期。全量涵蓋選取的匯出檔，實際可取得的期間由機構決定。
2. 登入機構的官方頁面完成驗證，自交易明細下載檔案。支援第一列為欄名的 CSV 或 TSV，編碼可選 UTF-8 或 Big5。
3. 在同步頁「檢視欄位」，指定交易日期、摘要、正負金額或收支分欄，填入固定的帳戶暱稱並匯入。支出用負數，收入用正數。
4. 到同步紀錄查看新增、重複及區間外筆數。使用同一帳戶暱稱與固定交易識別欄可跨檔去重。缺少識別欄時，同一份檔案可重跑，內容不同且區間重疊的檔案要先核對。

正式匯入的明細可在同步紀錄內查閱。總覽與交易頁仍使用原型資料。直接開啟 HTML 時使用模擬同步。

## 2026-11-22 瀏覽器實測

使用 Firefox 隱私視窗和 Chrome 無痕視窗驗證以下路徑。實測依序記錄登入、查詢及取得的檔案格式。

| 來源 | 實際在瀏覽器上看到或完成的操作 |
| --- | --- |
| 中國信託 | 帳密登入成功，進入「活存明細查詢 → 歷史明細下載」。選定臺幣帳戶與 11 月的短日期區間後，點「下載 PDF」，並在 Firefox 開啟有密碼保護的歷史明細。歷史下載頁說明每次最多查三年或 1,000 筆，迄日最多到申請日前兩個營業日。[活存明細入口](https://www.ctbcbank.com/twrbc/twrbc-deposit/qu002/010) |
| LINE Bank | 友善網銀帳密登入成功。選帳戶後查到交易明細表，表內有交易摘要、金額和餘額。此次查詢頁未見下載或匯出控制。[友善網銀](https://accessibility.linebank.com.tw/) |
| 台新銀行 | 開啟個人網銀的一般登入表單。表單要求圖形驗證碼，尚未進到登入後明細。[個人網銀](https://my.taishinbank.com.tw/TIBNetBank/) |
| 中華郵政 | 開啟網路郵局的身分證登入表單。表單要求圖形驗證碼，尚未進到登入後明細。[網路郵局](https://ipost.post.gov.tw/pst/home.html) |
| 國泰世華 | CUBE 網銀於實測時顯示「網路銀行系統維護中」，沒有進入登入表單。友善入口此次也未取得可用的登入表單。[CUBE 網銀](https://www.cathaybk.com.tw/OnlineBanking/) |
| Wise | 裝置核准後成功登入並查到交易。以 2026/06/07 至 06/08 測試交易明細的 CSV 匯出，送出後停在載入。另用同期間建立單次美元 CSV 對帳單，畫面進到「Download statement」，點擊及重試後也停在載入。本次未取得檔案，CSV 欄位尚待驗證。[Wise 登入](https://wise.com/login/) |
| PayPal | 實際提交電子郵件，畫面要求密碼，也提供通行密鑰。檔內沒有可辨識的 PayPal 密碼，此次停在登入頁。[PayPal 登入](https://www.paypal.com/signin) |
| 街口支付 | 實際開啟消費者網站，看到 App 下載及店家專區。這條消費者入口未提供個人交易登入，尚未驗證 App 的明細或匯出。[街口消費者入口](https://www.jkopay.com/application) |
| iPASS MONEY | 實際開啟「交易查詢」，表單要求票卡背面卡號。MONEY 的個人服務頁指向一卡通 iPASS MONEY App，尚未取得 MONEY 帳戶的明細。[票卡查詢](https://www.i-pass.com.tw/Inquire/Index) · [iPASS MONEY](https://www.i-pass.com.tw/Page/iPMIntroduce) |

LINE Pay 是交易的結帳方式。網站的網頁登入為商店後台，因此同步來源清單以實際扣款帳戶為主。

目前同步服務可讀 CSV 與 TSV。中信已驗證的下載路徑提供 PDF，之後需以該檔案結構驗證解析。LINE Bank 已驗證的來源是登入後交易表格，適合評估從可見表格整理結構化明細。

## 本機模型

「資料同步 → AI 設定」可選 Ollama 或 LM Studio，讀取本機模型並用虛構消費測試。模型服務需先在本機啟動，預設埠分別為 11434 和 1234。匯入流程在本機解析 CSV/TSV，AI 測試只傳送程式內建範例。

模型清單參考 [Ollama List Models](https://docs.ollama.com/api/tags) 和 [LM Studio List Models](https://lmstudio.ai/docs/developer/openai-compat/models)。
