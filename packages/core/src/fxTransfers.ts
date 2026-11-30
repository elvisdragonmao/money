import type { FundFlow, Transaction, Workspace } from "./model.ts";

/** Reference quotes are evidence for a review suggestion, never a replacement for actual bank amounts. */
export type UsdTwdQuote = { date: string; rate: number };
export function recognizeFxTransfers(data: Workspace): Workspace {
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	const origins = new Set(data.flowCases?.map(flow => flow.origin));
	const eligible = data.transactions.filter(
		row =>
			row.status === "pending" &&
			!row.skip &&
			!row.cancelled &&
			!row.manual &&
			!row.flowLink &&
			!row.peer &&
			!row.reference &&
			!row.unlinkedFlow &&
			!row.fundingDraft?.enabled &&
			!origins.has(row.id) &&
			row.amount > 0
	);
	const incoming = eligible.filter(row => {
		const a = accounts.get(row.account),
			f = row.bankFields ?? {};
		return (
			a?.source === "etherfi" &&
			["USD", "USDC"].includes(a.currency) &&
			row.kind === "transfer" &&
			f.direction === "in" &&
			f.status === "CLEARED" &&
			(["USDC", "USDT"].includes(f.token?.toUpperCase()) || (!f.token && ["on_ramp", "due_on_ramp"].includes(f.type) && f.currency?.toUpperCase() === "USD")) &&
			["topup", "due_on_ramp", "on_ramp", "liquid_deposit"].includes(f.type)
		);
	});
	const outgoing = eligible.filter(row => {
		const a = accounts.get(row.account);
		return (
			a?.currency === "TWD" &&
			a.type === "銀行帳戶" &&
			!a.excludeFromAssets &&
			["expense", "transfer"].includes(row.kind) &&
			!row.investmentAction &&
			/轉出|轉帳|跨轉|匯款|匯出/.test([row.raw, row.name, ...Object.values(row.bankFields ?? {})].join(" "))
		);
	});
	const quotes = (data.usdTwdRates ?? []).toSorted((a, b) => b.date.localeCompare(a.date));
	const matches = incoming.flatMap(row => {
		const quote = quotes.find(q => q.date <= row.date && Date.parse(row.date) - Date.parse(q.date) <= 7 * 86400000);
		if (!quote) return [];
		const estimate = row.amount * quote.rate;
		return outgoing.filter(out => out.date === row.date && Math.abs(out.amount - estimate) <= estimate * 0.03).map(out => ({ row, out, quote, estimate }));
	});
	const edits = new Map<string, Transaction>(),
		flows: FundFlow[] = [];
	for (const match of matches) {
		const { row, out, quote, estimate } = match;
		if (matches.filter(m => m.row.id === row.id).length !== 1 || matches.filter(m => m.out.id === out.id).length !== 1) continue;
		const from = accounts.get(out.account)!,
			to = accounts.get(row.account)!;
		const id = `F-FX-${out.id}-${row.id}`;
		flows.push({
			id,
			kind: "transfer",
			name: `${from.name} → ${to.name}`,
			currency: "TWD",
			targetCurrency: to.currency,
			from: from.name,
			to: to.name,
			fromAccount: from.id,
			toAccount: to.id,
			expectedOut: out.amount,
			expectedIn: row.amount,
			origin: out.id,
			automatic: true,
			matchReason: `換匯配對建議：同日唯一臺幣轉出，央行 ${quote.date} USD/TWD ${quote.rate}，估算 NT$${Math.round(estimate)}；實際 NT$${out.amount} / US$${row.amount}，差異 ${((Math.abs(out.amount - estimate) / estimate) * 100).toFixed(2)}%（容許 3%）；需核對換匯對象。`
		});
		edits.set(out.id, { ...out, kind: "transfer", review: "transfer", category: undefined, subcategory: undefined, meal: undefined, flowLink: { id, side: "out" } });
		edits.set(row.id, { ...row, review: "transfer", flowLink: { id, side: "in" } });
	}
	return flows.length ? { ...data, transactions: data.transactions.map(row => edits.get(row.id) ?? row), flowCases: [...(data.flowCases ?? []), ...flows] } : data;
}
