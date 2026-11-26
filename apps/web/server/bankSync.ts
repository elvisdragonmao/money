import { recognizeOwnTransfers } from "../src/data/ownTransfers.ts";
import { recoverAccountNumbers } from "./accountNumbers.ts";
import { cashSnapshotSchema } from "../src/data/cash.ts";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { investmentActionSchema, investmentSnapshotSchema } from "../src/data/investments.ts";
import { applyRule, currencies, localTimestamp, type Source, type SyncRun, type Transaction, type Workspace } from "../src/data/model.ts";
import type { SyncMethods, SyncStepReporter, SyncTrace } from "../src/data/syncJob.ts";

import type { Verification } from "./syncJobs.ts";

const runConnector = promisify(execFile);
export const bankUrls = {
	cathay: "https://www.cathaybk.com.tw/mybank/",
	chinatrust: "https://www.ctbcbank.com/twrbo/zh_tw/index.html",
	line: "https://accessibility.linebank.com.tw/login",
	taishin: "https://richart.tw/WebBank/users/login?lang=zh-tw",
	post: "https://ipost.post.gov.tw/",
	jkpay: "https://www.jkopay.com/",
	paypal: "https://www.paypal.com/tw/signin",
	wise: "https://wise.com/login/",
	etherfi: "https://www.ether.fi/app/cash/transaction-history",
	polymarket: "https://polymarket.com/"
};
export type BankId = keyof typeof bankUrls;
export const bankNames: Record<BankId, string> = {
	cathay: "國泰世華",
	chinatrust: "中國信託",
	line: "LINE Bank",
	taishin: "台新 Richart",
	post: "中華郵政",
	jkpay: "街口支付",
	paypal: "PayPal",
	wise: "Wise",
	etherfi: "ether.fi Cash",
	polymarket: "Polymarket"
};
export const bankIds = Object.keys(bankUrls) as BankId[];

export function bankSyncMethod(id: BankId): SyncMethods[string] {
	if (id === "etherfi") return "mcp";
	if (id === "polymarket") return "api";
	if (id === "jkpay") return "external";
	if (id === "paypal" || id === "wise") return "report";
	return "browser";
}

const sourceType = (id: BankId) => (id === "polymarket" ? ("投資" as const) : ["jkpay", "paypal", "wise", "etherfi"].includes(id) ? ("電子支付" as const) : ("銀行帳戶" as const));

const accountId = z.string().trim().min(1).max(120);
const accountKind = z.enum(["銀行帳戶", "信用卡", "電子支付", "投資"]);
const stmtSchema = z
	.object({
		accounts: z
			.array(
				z.object({
					key: accountId,
					number: z
						.string()
						.regex(/^\d{8,20}$/)
						.optional(),
					name: z.string().trim().min(1).max(80),
					type: accountKind.default("銀行帳戶"),
					currency: z.enum(currencies),
					investment: investmentSnapshotSchema.optional(),
					cashSnapshot: cashSnapshotSchema.optional(),
					balanceExact: z.number().optional(),
					balanceMinor: z.number().int().optional()
				})
			)
			.min(1)
			.max(80),
		transactions: z
			.array(
				z.object({
					account: accountId,
					id: z.string().trim().min(1).max(160).optional(),
					date: z.iso.date(),
					time: z
						.string()
						.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
						.optional(),
					posted: z.iso.date().optional(),
					kind: z.enum(["income", "expense", "transfer"]).optional(),
					memo: z.string().trim().min(1).max(500),
					bankFields: z.record(z.string().min(1).max(40), z.string().max(2000)).optional(),
					amountExact: z.number().optional(),
					investmentAction: investmentActionSchema.optional(),
					amountMinor: z.number().int()
				})
			)
			.max(25_000)
	})
	.superRefine((batch, context) => {
		for (const [index, account] of batch.accounts.entries()) {
			if (account.balanceExact !== undefined && Math.sign(account.balanceExact) * Math.round(Math.abs(account.balanceExact) * 100) !== account.balanceMinor)
				context.addIssue({ code: "custom", message: "Exact balance does not match cents", path: ["accounts", index, "balanceExact"] });
		}
		for (const [index, transaction] of batch.transactions.entries()) {
			if (transaction.amountExact !== undefined && Math.sign(transaction.amountExact) * Math.round(Math.abs(transaction.amountExact) * 100) !== transaction.amountMinor)
				context.addIssue({ code: "custom", message: "Exact source amount does not match cents", path: ["transactions", index, "amountExact"] });
			if (transaction.amountMinor !== 0) continue;
			if (
				transaction.amountExact === 0 &&
				transaction.kind === "transfer" &&
				transaction.investmentAction &&
				transaction.bankFields?.["非現金活動"] === "true" &&
				transaction.bankFields?.["原始金額"] === "0"
			)
				continue;
			const original = transaction.bankFields?.["原始金額"];
			if (!original || !/^-?\d+(?:\.\d+)?$/.test(original) || Math.abs(Number(original)) >= 0.005 || Number(original) === 0)
				context.addIssue({ code: "custom", message: "Zero amount requires a verifiable sub-cent source amount", path: ["transactions", index, "amountMinor"] });
		}
		const keys = new Set(batch.accounts.map(account => account.key));
		if (keys.size !== batch.accounts.length) context.addIssue({ code: "custom", message: "Repeated accounts" });
		if (batch.transactions.some(item => !keys.has(item.account))) context.addIssue({ code: "custom", message: "Unknown transaction account" });
	});
export type BankStatement = z.infer<typeof stmtSchema>;
export type BankOutcome = { statement: BankStatement } | { status: "error" | "skipped"; detail: string; requiresAuthorization?: boolean };
export type BankReader = (bank: BankId, verification?: Verification, progress?: SyncStepReporter, range?: import("../src/data/syncRange.ts").SyncRange) => Promise<BankOutcome>;

export function emptyWorkspace(): Workspace {
	return {
		transactions: [],
		flowCases: [],
		accounts: [{ id: "cash", name: "隨身現金", type: "現金", currency: "TWD", balance: 0, tone: "amber" }],
		sources: bankIds.map(id => ({
			id,
			name: bankNames[id],
			initial: bankNames[id].slice(0, 1),
			type: sourceType(id),
			status: "auth",
			report: "帳戶交易明細",
			tone: "blue"
		})),
		runs: [],
		rules: [],
		schedule: { enabled: true, time: "05:00" }
	};
}

export function withRegisteredSources(data: Workspace): Workspace {
	const known = new Set(data.sources.map(source => source.id));
	return { ...data, sources: [...data.sources, ...emptyWorkspace().sources.filter(source => !known.has(source.id))] };
}

export function connectorReader(program: string | undefined, configured: ReadonlySet<string>): BankReader {
	return async (bank, _verification, progress) => {
		if (!program || !configured.has(bank)) return { status: "skipped", detail: "尚未設定此銀行的連線" };
		progress?.("external_read");
		try {
			const { stdout } = await runConnector(program, [bank], {
				timeout: 120_000,
				maxBuffer: 12 * 1024 * 1024,
				env: {
					PATH: process.env.PATH,
					EM_MONEY_CONNECTOR_STATE: process.env.EM_MONEY_CONNECTOR_STATE,
					EM_MONEY_CONNECTOR_CREDENTIALS: process.env.EM_MONEY_CONNECTOR_CREDENTIALS
				}
			});
			const response = JSON.parse(stdout);
			if (response?.status === "authorization_required") return { status: "error", detail: "銀行登入或裝置驗證未完成" };
			const parsed = stmtSchema.safeParse(response);
			return parsed.success ? { statement: parsed.data } : { status: "error", detail: "連線回傳的帳戶或明細格式有誤" };
		} catch {
			return { status: "error", detail: "未取得銀行明細" };
		}
	};
}
export const bankStatement = (payload: unknown) => stmtSchema.parse(payload);
const keyOf = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
function sourceTitle(fields: Record<string, string> | undefined, memo: string) {
	const primary = fields?.["說明"] ?? fields?.["摘要"] ?? memo;
	const notes = [fields?.["備註"], fields?.["註記"], fields?.["附言"]].filter(Boolean);
	return [...new Set([primary, ...(notes.length ? notes : [fields?.["交易資訊"]])].filter(Boolean).map(value => value!.replace(/\s+/g, " ").trim()))].join(" · ").slice(0, 160);
}

export function importStatement(data: Workspace, bank: BankId, statement: BankStatement) {
	const aliases = new Map<string, string>();
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	for (const item of statement.accounts) {
		const id = `bank-${keyOf(bank, item.key)}`;
		const existing = accounts.get(id);
		aliases.set(item.key, id);
		accounts.set(id, {
			id,
			name: existing?.name ?? item.name,
			number: item.number ?? existing?.number,
			type: item.type,
			currency: item.currency,
			source: bank,
			tone: existing?.tone ?? "blue",
			balance: item.balanceExact ?? (item.balanceMinor === undefined ? (existing?.balance ?? 0) : item.balanceMinor / 100),
			balanceKnown: (item.balanceExact !== undefined || item.balanceMinor !== undefined || existing?.balanceKnown === true) && item.cashSnapshot?.complete !== false,
			cashSnapshot: item.cashSnapshot ?? existing?.cashSnapshot,
			investment: item.investment ?? existing?.investment,
			excludeFromAssets: existing?.excludeFromAssets,
			cost: existing?.cost,
			due: existing?.due,
			paymentAccount: existing?.paymentAccount
		});
	}
	const rows = new Map(data.transactions.map(row => [row.id, row]));
	const occurrences = new Map<string, number>();
	let added = 0;
	let duplicates = 0;
	let updated = 0;
	for (const entry of statement.transactions) {
		const account = aliases.get(entry.account)!;
		const signature = bank === "cathay" && entry.time ? keyOf(account, entry.date, entry.time, entry.amountMinor, entry.memo) : keyOf(account, entry.date, entry.amountMinor, entry.memo);
		const occurrence = (occurrences.get(signature) ?? 0) + 1;
		occurrences.set(signature, occurrence);
		const id = `tx-${entry.id ? keyOf(bank, account, entry.id) : keyOf(bank, signature, occurrence)}`;
		const existing = rows.get(id);
		const amount = entry.amountExact === undefined ? Math.abs(entry.amountMinor) / 100 : Math.abs(entry.amountExact);
		const fields = entry.bankFields ?? existing?.bankFields;
		const raw = fields
			? Object.entries(fields)
					.map(([label, value]) => `${label}｜${value}`)
					.join("\n")
			: entry.memo;
		const title = sourceTitle(fields, entry.memo);
		const kind = entry.kind ?? (entry.amountMinor > 0 ? "income" : "expense");
		if (existing) {
			if (
				existing.amount === amount &&
				existing.investmentAction === entry.investmentAction &&
				existing.posted === entry.posted &&
				existing.raw === raw &&
				JSON.stringify(existing.bankFields) === JSON.stringify(fields) &&
				existing.date === entry.date &&
				existing.time === entry.time
			) {
				duplicates++;
				continue;
			}
			updated++;
			const changedAmount = existing.amount !== amount;
			const automaticName = !existing.bankFields ? existing.name === existing.raw || existing.name === entry.memo : existing.name === sourceTitle(existing.bankFields, entry.memo);
			rows.set(id, {
				...existing,
				name: automaticName ? title : existing.name,
				date: entry.date,
				posted: entry.posted,
				time: entry.time,
				raw,
				bankFields: fields,
				investmentAction: entry.investmentAction,
				amount,
				status: changedAmount ? "pending" : existing.status
			});
			continue;
		}
		const row: Transaction = {
			id,
			account,
			name: title,
			raw,
			bankFields: fields,
			date: entry.date,
			time: entry.time,
			posted: entry.posted,
			amount,
			kind,
			status: "pending",
			review: kind === "transfer" ? "transfer" : "category",
			investmentAction: entry.investmentAction,
			externalKey: id
		};
		rows.set(id, applyRule(row, data.rules));
		added++;
	}
	return { data: recognizeOwnTransfers(recoverAccountNumbers({ ...data, accounts: [...accounts.values()], transactions: [...rows.values()] })), added, duplicates, updated };
}
export function applySync(data: Workspace, results: { bank: BankId; outcome: BankOutcome; trace?: SyncTrace }[], trigger: "manual" | "scheduled") {
	let updated = data;
	let count = 0;
	let duplicates = 0;
	const date = localTimestamp();
	const checks: NonNullable<SyncRun["checks"]> = [];
	const sources = new Map<string, Source>(data.sources.map(source => [source.id, source]));
	for (const { bank, outcome, trace } of results) {
		const source = sources.get(bank);
		if (!("statement" in outcome)) {
			if (source && outcome.status === "error" && (outcome.requiresAuthorization || outcome.detail === "銀行登入或裝置驗證未完成")) sources.set(bank, { ...source, status: "auth" });
			checks.push({ sourceId: bank, name: bankNames[bank], status: outcome.status, detail: outcome.detail, trace });
			continue;
		}
		const result = importStatement(updated, bank, outcome.statement);
		updated = result.data;
		count += result.added;
		duplicates += result.duplicates;
		if (source) sources.set(bank, { ...source, status: "ready", last: date });
		checks.push({ sourceId: bank, name: bankNames[bank], status: "done", detail: `新增 ${result.added} 筆，更新 ${result.updated} 筆`, trace });
	}
	const completed = checks.filter(check => check.status === "done").length;
	const result = completed === checks.length ? "完成" : completed ? "部分完成" : "未完成";
	const run: SyncRun = {
		id: crypto.randomUUID(),
		date,
		source: trigger === "scheduled" ? "排程同步" : checks.length === 1 ? checks[0].name : "手動同步",
		sourceId: checks.length === 1 ? checks[0].sourceId : undefined,
		result,
		count,
		duplicates,
		checks,
		trigger
	};
	return { data: { ...updated, sources: [...sources.values()], runs: [run, ...updated.runs].slice(0, 150) }, run };
}
