import assert from "node:assert/strict";
import { test } from "node:test";
import { cashFlow, totals, type Transaction, type Workspace } from "@em-money/core/model";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
import { normalizeCardMerchant, pairCathayCardPayments, reconcileCathayCard } from "../src/sync/reconcileCathayCard.ts";

function workspace(rows: Transaction[]): Workspace {
	return {
		...emptyWorkspace(),
		accounts: [
			{ id: "legacy", name: "國泰世華 Cube（歷史紀錄）", type: "信用卡", currency: "TWD", balance: 0, tone: "grey" },
			{ id: "official", name: "CUBE", type: "信用卡", source: "cathay", currency: "TWD", balance: 0, tone: "blue" }
		],
		transactions: rows
	};
}
const legacy = (id = "old", fields: Partial<Transaction> = {}): Transaction => ({
	id,
	name: "連加＊泰鮮美泰緬雲南料 經過",
	date: "2026-04-05",
	account: "legacy",
	amount: 444,
	kind: "expense",
	status: "done",
	category: "餐飲",
	manual: true,
	...fields
});
const bank = (id = "bank", fields: Partial<Transaction> = {}): Transaction => ({
	id,
	externalKey: id,
	name: "泰鮮美泰緬雲南料理",
	date: "2026-04-02",
	posted: "2026-04-05",
	account: "official",
	amount: 444,
	kind: "expense",
	status: "pending",
	raw: "official evidence",
	...fields
});

test("normalizes fullwidth payment prefixes and old classification suffixes", () => {
	assert.equal(normalizeCardMerchant("連加＊連加＊ＷａｋｅＣａｆ飲食"), "wakecaf");
});

test("matches posting dates while preserving official facts, CSV classification and flow references", () => {
	const old = legacy("old", { flowLink: { id: "mom", side: "purchase" }, own: 0, counterparty: "媽媽", memo: "代付媽媽" });
	const before = workspace([old]);
	before.flowCases = [{ id: "mom", name: "媽媽代付", kind: "advance", currency: "TWD", from: "媽媽", to: "餐廳", expectedIn: 444, expectedOut: 444, origin: "old" }];
	const imported = { ...before, transactions: [old, bank(), legacy("refund", { account: "official", reference: "old" })] };
	const result = reconcileCathayCard(before, imported);
	assert.equal(result.matches.length, 1);
	const merged = result.data.transactions.find(row => row.id === "bank")!;
	assert.equal(merged.raw, "official evidence");
	assert.equal(merged.date, "2026-04-02");
	assert.equal(merged.category, "餐飲");
	assert.equal(merged.counterparty, "媽媽");
	assert.equal(merged.manual, false);
	assert.equal(merged.flowLink?.id, "mom");
	assert.equal(result.data.flowCases?.[0].origin, "bank");
	assert.equal(result.data.transactions.find(row => row.id === "refund")?.reference, "bank");
	assert.deepEqual(result.retiredAccounts, ["legacy"]);
	assert.equal(before.transactions.length, 1);
});

test("preserves the multiplicity of identical real purchases", () => {
	const old = [legacy("old1"), legacy("old2")];
	const before = workspace(old);
	const result = reconcileCathayCard(before, workspace([...old, bank("new1"), bank("new2")]));
	assert.equal(result.matches.length, 2);
	assert.equal(result.data.transactions.length, 2);
	assert.equal(new Set(result.matches.map(match => match.bankId)).size, 2);
});

test("does not guess when duplicate counts differ", () => {
	const old = [legacy("old1"), legacy("old2")];
	const result = reconcileCathayCard(workspace(old), workspace([...old, bank()]));
	assert.equal(result.matches.length, 0);
	assert.equal(result.unmatchedLegacy.length, 2);
	assert.equal(result.data.transactions.length, 3);
	assert.deepEqual(result.retiredAccounts, []);
});

test("rejects same-amount different merchants, directions, currencies and adjacent dates", () => {
	const old = legacy();
	const variants = [bank("other", { name: "另一家餐廳" }), bank("refund", { kind: "income" }), bank("tomorrow", { posted: "2026-04-06" })];
	const before = workspace([old]);
	const imported = workspace([old, ...variants]);
	assert.equal(reconcileCathayCard(before, imported).matches.length, 0);
	imported.accounts.find(account => account.id === "official")!.currency = "USD";
	imported.transactions.push(bank());
	assert.equal(reconcileCathayCard(before, imported).matches.length, 0);
});

test("does not rematch rows already reconciled by a previous sync", () => {
	const old = legacy();
	const first = reconcileCathayCard(workspace([old]), workspace([old, bank()]));
	assert.equal(reconcileCathayCard(first.data, first.data).matches.length, 0);
	assert.equal(first.data.transactions.length, 1);
});

test("never consumes the same official row again when another legacy row remains", () => {
	const previous = bank("bank", { memo: "已與舊CSV交易 prior-old 核對，保留銀行原始明細。" });
	const old = legacy();
	const data = workspace([old, previous]);
	assert.equal(reconcileCathayCard(data, data).matches.length, 0);
});

test("prefers consumption date over posting date for repeated laundry charges", () => {
	const common = { name: "連支＊上洋產業股份有限", amount: 20 };
	const old = [legacy("old1", { ...common, date: "2026-04-06" }), legacy("old2", { ...common, date: "2026-04-07" }), legacy("old3", { ...common, date: "2026-04-07" })];
	const official = [
		bank("new1", { ...common, date: "2026-04-06", posted: "2026-04-07" }),
		bank("new2", { ...common, date: "2026-04-07", posted: "2026-04-08" }),
		bank("new3", { ...common, date: "2026-04-07", posted: "2026-04-08" })
	];
	const result = reconcileCathayCard(workspace(old), workspace([...old, ...official]));
	assert.equal(result.matches.length, 3);
	assert.equal(result.matches.find(match => match.legacyId === "old1")?.bankId, "new1");
	assert.equal(result.data.transactions.length, 3);
});

test("matches positive card payment synonyms but keeps a negative adjustment separate", () => {
	const paid = legacy("paid", { name: "信用卡款", amount: 16033, kind: "settlement", raw: JSON.stringify({ 異動: "$16,033.0" }) });
	const adjustment = legacy("adjustment", { name: "信用卡款 經過", amount: 191, kind: "settlement", raw: JSON.stringify({ 異動: "-$191.0" }) });
	const official = [
		bank("payment", { name: "CUBEApp轉帳繳款", amount: 16033, kind: "transfer", bankFields: { 交易類型: "信用卡繳款" } }),
		bank("other", { name: "CUBEApp轉帳繳款", amount: 191, kind: "transfer", bankFields: { 交易類型: "信用卡繳款" } })
	];
	const result = reconcileCathayCard(workspace([paid, adjustment]), workspace([paid, adjustment, ...official]));
	assert.deepEqual(
		result.matches.map(match => match.legacyId),
		["paid"]
	);
	assert.deepEqual(
		result.unmatchedLegacy.map(row => row.id),
		["adjustment"]
	);
	assert.equal(result.data.transactions.find(row => row.id === "payment")?.kind, "transfer");
});

function payments(debits: Transaction[]): Workspace {
	const data = workspace([bank("paid", { name: "CUBEApp轉帳繳款", kind: "transfer", date: "2026-04-05", posted: "2026-04-06", amount: 1451, bankFields: { 交易類型: "信用卡繳款" } }), ...debits]);
	data.accounts.push({ id: "checking", name: "存款", type: "銀行帳戶", source: "chinatrust", currency: "TWD", balance: 10000, tone: "blue" });
	return data;
}
const cardDebit = (id = "debit", fields: Partial<Transaction> = {}): Transaction => ({
	id,
	externalKey: id,
	account: "checking",
	name: "信用卡作業部",
	date: "2026-04-08",
	amount: 1451,
	kind: "expense",
	status: "pending",
	raw: "銀行原始扣款",
	...fields
});

test("pairs card payments once and counts only the bank debit in cash flow", () => {
	const before = payments([cardDebit()]);
	const result = pairCathayCardPayments(before);
	assert.equal(result.flowCases?.length, 1);
	const debit = result.transactions.find(row => row.id === "debit")!;
	const credit = result.transactions.find(row => row.id === "paid")!;
	assert.equal(debit.kind, "settlement");
	assert.equal(credit.kind, "transfer");
	assert.equal(debit.flowLink?.side, "out");
	assert.equal(credit.flowLink?.side, "in");
	assert.equal(debit.status, "done");
	assert.equal(debit.externalKey, "debit");
	assert.equal(debit.raw, "銀行原始扣款");
	assert.equal(debit.amount, 1451);
	assert.equal(cashFlow(result.transactions, result.accounts), -1451);
	assert.equal(totals(result.transactions, result.accounts, result.flowCases).expense, 0);
	assert.deepEqual(pairCathayCardPayments(result), result);
	assert.equal(before.transactions[0].status, "pending");
});

test("leaves ambiguous payment debits, unrelated expenses and distant dates unpaired", () => {
	const ambiguous = payments([cardDebit("one"), cardDebit("two")]);
	assert.equal(pairCathayCardPayments(ambiguous).flowCases?.length ?? 0, 0);
	const unrelated = payments([cardDebit("other", { name: "普通購物" })]);
	assert.equal(pairCathayCardPayments(unrelated).flowCases?.length ?? 0, 0);
	const distant = payments([cardDebit("late", { date: "2026-04-10" })]);
	assert.equal(pairCathayCardPayments(distant).flowCases?.length ?? 0, 0);
});

test("reconciliation also links proven card payments without legacy matches", () => {
	const data = payments([cardDebit("debit", { kind: "settlement" })]);
	assert.equal(reconcileCathayCard(data, data).data.flowCases?.length, 1);
});
