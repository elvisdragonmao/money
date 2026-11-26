import type { Source } from "@em-money/core/model";
import type { SyncMethods } from "@em-money/core/syncJob";

export const ipassMoneySource: Source = {
	id: "ipass",
	name: "一卡通 iPASS MONEY",
	initial: "i",
	type: "電子支付",
	status: "off",
	report: "錢包交易明細",
	tone: "blue"
};

export const previewSyncMethods: SyncMethods = {
	cathay: "browser",
	chinatrust: "browser",
	line: "browser",
	taishin: "browser",
	post: "browser",
	paypal: "report",
	wise: "report",
	etherfi: "mcp",
	polymarket: "api"
};

type SourceDetails = { period: string; range: string; input: string };
export const sourceDetails: Record<string, SourceDetails> = {
	cathay: {
		period: "2019 年起",
		range: "網銀從 2019 年 1 月 1 日起可查，單次最多 12 個月。全部臺幣帳戶一併處理。可選全部紀錄、本週、本月或自訂期間，超過單次上限會分年查詢。",
		input: "登入網銀，核對臺幣明細的帳戶、幣別與筆數，再匯入帳本。若銀行要求簡訊驗證，驗證視窗會開在帳本內。"
	},
	chinatrust: {
		period: "活存近 6 個月",
		range: "逐一查詢全部臺幣活存帳戶的月份分頁，核對銀行回應的筆數與後續分頁。較早紀錄需使用歷史明細下載，可查 2006 年起、單次最多 3 年，每帳戶每天最多申請 5 次。",
		input: "使用此銀行專用的一般 Chrome 登入網銀，從活存明細頁讀取交易、商家註記與帳戶餘額。"
	},
	line: {
		period: "最近 30 天",
		range: "友善網銀提供最近 30 天交易。可按本週、本月或自訂期間匯入，較早紀錄請手動匯入。",
		input: "登入友善網銀，選擇帳戶後查詢。核對帳號、完整筆數與頁面金額，保存摘要、交易資訊及備註。"
	},
	taishin: {
		period: "近 12 個月份",
		range: "目前可經「看更多」載入當月及前 11 個月份。可選本週、本月或自訂期間，較早紀錄請手動匯入。",
		input: "登入 Richart WebBank，核對臺幣帳號、餘額與清單，再逐筆讀取摘要、交易日期、帳務日期、備註及轉帳說明。若出現圖形驗證，驗證視窗會開在帳本內。"
	},
	post: {
		period: "近 1 年",
		range: "網路郵局存簿明細可查近 1 年，單次最多 6 個月；較長期間會分段查詢，全部存簿帳戶一併處理。",
		input: "登入網路郵局，核對全部存簿帳號與餘額，讀取交易、備註與附言。續行資料會合回原交易。若出現圖形驗證，驗證視窗會開在帳本內。"
	},
	paypal: {
		period: "報表近 7 年",
		range: "官方交易活動報表可查近 7 年，每份最多 12 個月。較長期間會分年申請，等待 PayPal 產生後下載。",
		input: "透過 PayPal 官方網頁匯出「所有交易」CSV，保存商品、附註與交易 ID；卡片補款列為資金移動。使用已儲存的 Passkey 或驗證器完成對應驗證。"
	},
	wise: { period: "過去 1 年 · 最多 10,000 筆", range: "已核對交易匯出頁：過去一年，最多 10,000 筆；較早歷史需手動匯入。", input: "從 Wise 網頁下載目前篩選結果的 CSV。登入可能要求簡訊及新裝置郵件核准，匯出時可能需要再次驗證。" },
	etherfi: {
		period: "完整歷史 · 每頁 100 筆",
		range: "官方 MCP 支援日期篩選與 nextPage 分頁；每頁最多 100 筆、頁碼上限 200，超限時需縮小日期範圍。",
		input: "連接 https://mcp.ether.fi/mcp，以 OAuth 與 Passkey 在官方頁面授權交易讀取。授權有效 90 天。"
	},
	polymarket: {
		period: "完整歷史",
		range: "以 start=1 查詢全部活動，包含買賣、入出金、收益、獎勵、結算與組合活動；沿游標讀至最後一頁，並交叉核對 maker／taker 成交。",
		input: "使用公開地址讀取官方 Data API 的完整活動、持倉、已平倉與市值，再以 Polygon 唯讀 RPC 核對可用資金。"
	},
	jkpay: { period: "約 2 年，待驗證", range: "App 的篩選說明標示近 2 年，實際上限待登入驗證。", input: "個人交易紀錄可在街口支付 App 查詢。目前沒有接入可讀取個人交易的同步程式。" },
	ipass: { period: "App 近 1 年", range: "官方提供近 1 年免費查詢，較早紀錄可另外向一卡通申請。", input: "電支帳戶明細可在 iPASS MONEY App 查詢。目前沒有接入同步程式。" }
};

export const additionalSources: Source[] = [
	{
		id: "taishin",
		name: "台新銀行",
		initial: "台",
		type: "銀行帳戶",
		status: "off",
		report: "存款往來明細",
		tone: "blue"
	},
	{
		id: "chinatrust",
		name: "中國信託",
		initial: "中",
		type: "銀行帳戶",
		status: "off",
		report: "帳戶交易明細",
		tone: "blue"
	},
	{
		id: "post",
		name: "中華郵政",
		initial: "郵",
		type: "銀行帳戶",
		status: "off",
		report: "數位帳戶對帳單",
		tone: "green"
	},
	{
		id: "jkpay",
		name: "街口支付",
		initial: "街",
		type: "電子支付",
		status: "off",
		report: "錢包交易明細",
		tone: "amber"
	},
	{
		id: "paypal",
		name: "PayPal",
		initial: "P",
		type: "電子支付",
		status: "off",
		report: "交易活動報告",
		tone: "blue"
	}
];
