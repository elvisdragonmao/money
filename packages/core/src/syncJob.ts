import { z } from "zod";

export const syncMethodsSchema = z.record(z.string(), z.enum(["browser", "report", "api", "external", "mcp"]));
export type SyncMethods = z.infer<typeof syncMethodsSchema>;

export const syncSteps = {
	start: ["開始同步", "working"],
	range_requested: ["已記錄本次要求的期間", "success"],
	statement_period: ["已核對實際交易日期範圍", "success"],
	browser_open: ["啟動同步瀏覽器", "working"],
	device_profile: ["使用此銀行專用的 Chrome 設定檔", "working"],
	portal_ready: ["已開啟官方網頁", "success"],
	portal_untrusted: ["網頁導向未驗證的網址", "error"],
	credentials_missing: ["目前沒有可用的登入資料", "error"],
	screen_unexpected: ["銀行畫面與預期不符", "error"],
	login_unavailable: ["無法完成網銀登入表單", "error"],
	login_form_waiting: ["等待登入頁就緒", "working"],
	login_form_ready: ["登入頁已就緒", "success"],
	login_submitted: ["已送出登入表單", "success"],
	login_confirmed: ["已確認接續銀行登入", "success"],
	sms_page_ready: ["已找到銀行的兩步驟驗證頁", "success"],
	sms_requested: ["已按下銀行的簡訊發送按鈕", "working"],
	sms_reported: ["銀行頁面顯示簡訊已送出", "success"],
	sms_unconfirmed: ["銀行頁面未確認簡訊是否已送出", "waiting"],
	sms_input_missing: ["沒有找到可用的簡訊驗證欄位", "error"],
	oauth_waiting: ["等待完成官方 MCP 授權", "waiting"],
	totp_generated: ["已從儲存的驗證器產生代碼", "success"],
	totp_waiting: ["等待輸入驗證器代碼", "waiting"],
	sms_waiting: ["等待輸入簡訊驗證碼", "waiting"],
	image_waiting: ["等待輸入圖形驗證碼", "waiting"],
	image_ready: ["已核對圖形驗證欄位與圖片", "success"],
	passkey_requested: ["已啟動通行密鑰驗證", "working"],
	passkey_waiting: ["等待完成通行密鑰驗證", "waiting"],
	email_code_reported: ["平台已寄送電子郵件驗證碼", "success"],
	email_code_waiting: ["等待輸入電子郵件驗證碼", "waiting"],
	email_reported: ["銀行已寄送新裝置核准郵件", "success"],
	email_waiting: ["等待核准郵件中的新裝置", "waiting"],
	app_waiting: ["等待在銀行 App 核准", "waiting"],
	answer_received: ["帳本已收到你的驗證回覆", "success"],
	answer_forwarded: ["已將驗證碼送給銀行", "success"],
	answer_timeout: ["等待驗證逾時", "error"],
	answer_skipped: ["已略過驗證", "neutral"],
	answer_cancelled: ["驗證工作階段已關閉", "neutral"],
	trust_deferred: ["已略過銀行的裝置信任設定", "success"],
	bank_logout: ["已正常登出網銀", "success"],
	login_ready: ["已進入網銀帳務頁面", "success"],
	statement_read: ["正在查詢交易明細", "working"],
	notice_dismissed: ["已關閉銀行提示", "success"],
	statement_loaded: ["已載入較早交易明細", "success"],
	transaction_verified: ["已核對單筆交易明細", "success"],
	statement_query: ["已選擇帳戶與查詢期間", "working"],
	statement_verified: ["已核對銀行明細筆數", "success"],
	statement_columns: ["已核對銀行明細欄位", "success"],
	report_submitted: ["已提交官方報表申請", "success"],
	report_waiting: ["等待官方報表產生", "working"],
	report_downloaded: ["已下載並核對官方報表", "success"],
	report_read: ["正在取得官方報表", "working"],
	mcp_read: ["正在連接官方 MCP", "working"],
	portfolio_read: ["正在讀取完整投資部位", "working"],
	portfolio_verified: ["已核對投資部位與資產", "success"],
	cash_verified: ["已核對鏈上錢包餘額", "success"],
	api_read: ["正在查詢公開 API", "working"],
	external_read: ["正在向同步程式讀取明細", "working"],
	part_skipped: ["部分項目未能讀取，其餘已匯入", "error"],
	statement_ready: ["已讀取可匯入的明細", "success"],
	commit: ["明細已寫入帳本", "success"],
	failed: ["來源未完成同步", "error"],
	skipped: ["來源已略過", "neutral"]
} as const;
export type SyncStep = keyof typeof syncSteps;
export const syncEvidenceSchema = z.object({ expected: z.string().max(200), observed: z.string().max(340).optional() });
export type SyncEvidence = z.infer<typeof syncEvidenceSchema>;
export type SyncStepReporter = (step: SyncStep, evidence?: SyncEvidence) => void;
export const syncTraceSchema = z.array(z.object({ at: z.number().int().nonnegative(), step: z.enum(Object.keys(syncSteps) as SyncStep[]), evidence: syncEvidenceSchema.optional() })).max(256);
export type SyncTrace = z.infer<typeof syncTraceSchema>;
const jobTrace = z.array(z.object({ source: z.string(), events: syncTraceSchema })).default([]);

export const syncChallengeSchema = z.object({
	id: z.string(),
	source: z.string(),
	kind: z.enum(["sms", "image", "app", "email", "email_code", "passkey", "totp", "oauth"]),
	authorizationUrl: z.url().refine(value => new URL(value).origin === "https://mcp.ether.fi").optional(),
	expiresAt: z.number()
});
export type SyncChallenge = z.infer<typeof syncChallengeSchema>;
export const syncJobSchema = z.discriminatedUnion("status", [
	z.object({ id: z.string(), status: z.literal("running"), challenges: z.array(syncChallengeSchema), trace: jobTrace }),
	z.object({ id: z.string(), status: z.literal("done"), result: z.string(), count: z.number().int().nonnegative(), detail: z.string().optional(), runId: z.string().optional(), trace: jobTrace }),
	z.object({ id: z.string(), status: z.literal("failed"), trace: jobTrace })
]);
export type SyncJob = z.infer<typeof syncJobSchema>;
