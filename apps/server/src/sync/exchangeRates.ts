import type { UsdTwdQuote } from "@em-money/core/fxTransfers";
import { recognizeOwnTransfers } from "@em-money/core/ownTransfers";
import type { Workspace } from "@em-money/core/model";
import type { WorkspaceStore } from "../storage/database.ts";

export const cbcRateUrl = "https://cpx.cbc.gov.tw/api/OpenData/FTDOpenData_Day";
export function parseCbcRates(value: unknown): UsdTwdQuote[] {
	if (!Array.isArray(value)) throw Error("央行匯率格式不符");
	return value.map(row => {
		const date = String(row?.日期 ?? "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"),
			rate = Number(row?.NTD_USD);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(rate) || rate <= 0) throw Error("央行匯率欄位不符");
		return { date, rate };
	});
}
let cached: { at: number; quotes: UsdTwdQuote[] } | undefined;
export async function loadUsdTwdRates() {
	if (cached && Date.now() - cached.at < 6 * 3600000) return cached.quotes;
	const response = await fetch(cbcRateUrl, { signal: AbortSignal.timeout(8000) });
	if (!response.ok) throw Error("央行匯率讀取失敗");
	const quotes = parseCbcRates(await response.json());
	if (!quotes.length) throw Error("央行未提供匯率");
	cached = { at: Date.now(), quotes };
	return quotes;
}
export function withExchangeMatches(data: Workspace, quotes: UsdTwdQuote[]): Workspace {
	const accounts = new Set(data.accounts.filter(account => account.source === "etherfi").map(account => account.id));
	const dates = [...new Set(data.transactions.filter(row => accounts.has(row.account) && row.bankFields?.direction === "in").map(row => row.date))];
	const sorted = quotes.toSorted((a, b) => b.date.localeCompare(a.date));
	const used = new Map((data.usdTwdRates ?? []).map(quote => [quote.date, quote]));
	for (const date of dates) {
		const quote = sorted.find(q => q.date <= date && Date.parse(date) - Date.parse(q.date) <= 7 * 86400000);
		if (quote) used.set(quote.date, quote);
	}
	return recognizeOwnTransfers({ ...data, usdTwdRates: [...used.values()].toSorted((a, b) => a.date.localeCompare(b.date)) });
}
/** Network failures keep the existing ledger and cached quotes; they never block source imports. */
export async function refreshExchangeMatches(database: WorkspaceStore) {
	const current = database.read().data;
	if (!current.accounts.some(account => account.source === "etherfi")) return;
	try {
		const quotes = await loadUsdTwdRates();
		database.change(data => withExchangeMatches(data, quotes));
	} catch {
		/* Retry on the next sync; no guessed fallback rate. */
	}
}
