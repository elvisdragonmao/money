import { reconcilePaypal } from "./reconcilePaypal.ts";
import { applyRule, localTimestamp, type Source, type SyncRun, type Transaction, type Workspace } from "@em-money/core/model";
import { recognizeOwnTransfers } from "@em-money/core/ownTransfers";
import type { SyncTrace } from "@em-money/core/syncJob";
import { createHash } from "node:crypto";
import { bankNames, type BankId } from "../sources/registry.ts";
import { reconcileCathayCard } from "./reconcileCathayCard.ts";
import type { BankOutcome, BankStatement } from "./statement.ts";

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
			due: item.due ?? existing?.due,
			paymentAccount: existing?.paymentAccount
		});
	}
	const rows = new Map(data.transactions.map(row => [row.id, row]));
	// A full authorization snapshot replaces only the source's provisional card rows.
	const completeCardAccounts = new Set(statement.accounts.filter(a => a.authorizationsComplete).map(a => aliases.get(a.key)));
	for (const [id, row] of rows) {
		if (bank === "cathay" && completeCardAccounts.has(row.account) && row.status === "waiting" && row.bankFields?.["交易類型"] === "授權未請款") {
			const stillPresent = statement.transactions.some(t => t.status === "waiting" && t.id && `tx-${keyOf(bank, row.account, t.id)}` === id);
			if (!stillPresent) rows.delete(id);
		}
	}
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
		const amount = entry.cancelled && entry.amountMinor === 0 && existing ? existing.amount : entry.amountExact === undefined ? Math.abs(entry.amountMinor) / 100 : Math.abs(entry.amountExact);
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
				(!entry.cancelled || existing.cancelled) &&
				existing.investmentAction === entry.investmentAction &&
				(bank === "paypal" || existing.posted === entry.posted) &&
				existing.raw === raw &&
				JSON.stringify(existing.bankFields) === JSON.stringify(fields) &&
				(bank === "paypal" || (existing.sourceDate ?? existing.date) === entry.date) &&
				(bank === "paypal" || existing.time === entry.time)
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
				sourceDate: bank === "paypal" ? (existing.sourceDate ?? existing.date) : entry.date,
				date: existing.dateOverride ?? (bank === "paypal" ? (existing.sourceDate ?? existing.date) : entry.date),
				posted: bank === "paypal" ? existing.posted : entry.posted,
				time: bank === "paypal" ? existing.time : entry.time,
				raw,
				bankFields: fields,
				investmentAction: entry.investmentAction,
				amount,
				cancelled: existing.cancelled || entry.cancelled || undefined,
				status: existing.cancelled || entry.cancelled ? "done" : changedAmount ? "pending" : existing.status
			});
			continue;
		}
		const row: Transaction = {
			id,
			account,
			name: title,
			raw,
			bankFields: fields,
			sourceDate: entry.date,
			date: entry.date,
			time: entry.time,
			posted: entry.posted,
			amount,
			kind,
			status: entry.cancelled ? "done" : (entry.status ?? "pending"),
			cancelled: entry.cancelled || undefined,
			reserved: entry.reserved,
			review: kind === "transfer" ? "transfer" : "category",
			investmentAction: entry.investmentAction,
			externalKey: id
		};
		rows.set(id, applyRule(row, data.rules));
		added++;
	}
	const merged = { ...data, accounts: [...accounts.values()], transactions: [...rows.values()] };
	const imported = recognizeOwnTransfers(bank === "paypal" ? reconcilePaypal(merged) : merged);
	const reconciled = bank === "cathay" ? reconcileCathayCard(data, imported).data : imported;
	return { data: reconciled, added, duplicates, updated };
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
