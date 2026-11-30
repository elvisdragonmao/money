import { recognizeFxTransfers } from "./fxTransfers.ts";
import { recognizeCryptoTransfers } from "./cryptoTransfers.ts";
import { recognizeCashDeposits, recognizeCashWithdrawals } from "./cashTransfers.ts";
import type { Account, FundFlow, Transaction, Workspace } from "./model.ts";

function accountTokens(row: Transaction) {
	const text =
		Object.entries(row.bankFields ?? {})
			.filter(([key]) => /帳號|帳戶|備註|交易資訊/.test(key))
			.map(([, value]) => value)
			.join(" ") ||
		row.raw ||
		"";
	return text.normalize("NFKC").match(/(?<![\dA-Za-z])[\d][\d*＊xX●•-]{6,22}[\d](?![\dA-Za-z])/g) ?? [];
}
function matchesNumber(token: string, number: string, strict = true) {
	const normalized = number.replace(/^0+/, "");
	return [token, token.replace(/^\d{3}-/, "")].some(candidate => {
		const value = candidate
			.replace(/-/g, "")
			.replace(/[＊xX●•]/g, "*")
			.replace(/^0+/, "");
		if (!value.includes("*")) return value === normalized;
		if (strict && (value.replace(/\*/g, "").length < 8 || !/\d{4,}$/.test(value))) return false;
		return new RegExp("^" + value.replace(/\*+/g, "\\d+") + "$").test(normalized);
	});
}
function references(row: Transaction, accounts: Account[]) {
	return new Set(accounts.filter(account => account.number && accountTokens(row).some(token => matchesNumber(token, account.number!))).map(account => account.id));
}
function compatibleCounterparty(row: Transaction, target: Account) {
	const tokens = accountTokens(row);
	return !tokens.length || tokens.some(token => matchesNumber(token, target.number!, false));
}
function closeInTime(a: Transaction, b: Transaction) {
	const stamp = (row: Transaction) => (row.time && /^\d{2}:\d{2}(?::\d{2})?$/.test(row.time) ? Date.parse(`${row.date}T${row.time.length === 5 ? row.time + ":00" : row.time}Z`) : undefined);
	const left = stamp(a),
		right = stamp(b);
	if (left === undefined || right === undefined) return a.date === b.date;
	return Math.abs(left - right) <= 10 * 60_000;
}
function reason(out: Transaction, incoming: Transaction, accounts: Account[]) {
	const both = references(out, accounts).has(incoming.account) && references(incoming, accounts).has(out.account);
	return `同幣別、同金額；${out.time && incoming.time ? "交易時間相符" : "交易日期相符（一側未提供時間）"}；${both ? "雙方對方帳號均相符" : "對方帳號相符"}`;
}
export function recognizeOwnTransfers(data: Workspace) {
	data = recognizeFxTransfers(recognizeCryptoTransfers(recognizeCashDeposits(recognizeCashWithdrawals(data))));
	const accounts = data.accounts.filter(account => account.type === "銀行帳戶" && account.number);
	const byId = new Map(accounts.map(account => [account.id, account]));
	const existingFlows = data.flowCases?.map(flow => {
		if (!flow.automatic || !byId.has(flow.fromAccount ?? "") || !byId.has(flow.toAccount ?? "")) return flow;
		const out = data.transactions.find(row => row.flowLink?.id === flow.id && row.flowLink.side === "out");
		const incoming = data.transactions.find(row => row.flowLink?.id === flow.id && row.flowLink.side === "in");
		if (!out || !incoming) return flow;
		const matchReason = reason(out, incoming, accounts);
		return flow.matchReason === matchReason ? flow : { ...flow, matchReason };
	});
	const origins = new Set((data.flowCases ?? []).map(flow => flow.origin));
	const rows = data.transactions.filter(
		row =>
			row.status === "pending" &&
			!row.skip &&
			!row.cancelled &&
			!row.flowLink &&
			!row.peer &&
			!row.unlinkedFlow &&
			!row.fundingDraft?.enabled &&
			!row.reference &&
			!row.investmentAction &&
			!origins.has(row.id) &&
			["income", "expense"].includes(row.kind) &&
			byId.has(row.account) &&
			/轉帳|跨行|轉入|轉出|跨轉|轉存|匯款|匯入|匯出|調撥/.test([row.name, row.bankFields?.摘要, row.raw].join(" "))
	);
	const refs = new Map(rows.map(row => [row.id, references(row, accounts)]));
	const candidates = new Map(
		rows.map(row => [
			row.id,
			rows.filter(other => {
				if (
					row.id === other.id ||
					row.account === other.account ||
					row.kind === other.kind ||
					row.amount <= 0 ||
					row.amount !== other.amount ||
					byId.get(row.account)!.currency !== byId.get(other.account)!.currency ||
					!closeInTime(row, other)
				)
					return false;
				if (!compatibleCounterparty(row, byId.get(other.account)!) || !compatibleCounterparty(other, byId.get(row.account)!)) return false;
				const a = refs.get(row.id)!,
					b = refs.get(other.id)!;
				return (a.has(other.account) || b.has(row.account)) && (!a.size || a.has(other.account)) && (!b.size || b.has(row.account));
			})
		])
	);
	const edits = new Map<string, Transaction>();
	const flows: FundFlow[] = [];
	for (const row of rows) {
		if (row.kind !== "expense" || edits.has(row.id)) continue;
		const options = candidates.get(row.id)!;
		if (options.length !== 1 || candidates.get(options[0].id)!.length !== 1) continue;
		const incoming = options[0],
			from = byId.get(row.account)!,
			to = byId.get(incoming.account)!;
		let id = `F-${row.id.replace(/^tx-/, "").slice(0, 12).toUpperCase()}`;
		if ((data.flowCases ?? []).some(flow => flow.id === id) || flows.some(flow => flow.id === id)) id = `F-${row.id}-${incoming.id}`;
		flows.push({
			id,
			name: `${from.name} → ${to.name}`,
			kind: "transfer",
			currency: from.currency,
			from: from.name,
			to: to.name,
			fromAccount: from.id,
			toAccount: to.id,
			expectedOut: row.amount,
			expectedIn: incoming.amount,
			origin: row.id,
			automatic: true,
			matchReason: reason(row, incoming, accounts)
		});
		edits.set(row.id, { ...row, review: "transfer", flowLink: { id, side: "out" }, unlinkedFlow: false });
		edits.set(incoming.id, { ...incoming, review: "transfer", flowLink: { id, side: "in" }, unlinkedFlow: false });
	}
	return {
		...data,
		transactions: edits.size ? data.transactions.map(row => edits.get(row.id) ?? row) : data.transactions,
		flowCases: flows.length ? [...(existingFlows ?? []), ...flows] : existingFlows
	};
}
