import type { FundFlow, Transaction, Workspace } from "./model.ts";

type Leg = { row: Transaction; source: "etherfi" | "polymarket"; direction: "in" | "out"; at: number; hash?: string };

// A USD reporting account can carry USDC. Match the native token, not every USD-denominated activity.
export function recognizeCryptoTransfers(data: Workspace): Workspace {
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	const origins = new Set((data.flowCases ?? []).map(flow => flow.origin));
	const legs = data.transactions.flatMap<Leg>(row => {
		const account = accounts.get(row.account);
		if (
			!account ||
			row.kind !== "transfer" ||
			row.status !== "pending" ||
			row.skip ||
			row.cancelled ||
			row.manual ||
			row.flowLink ||
			row.peer ||
			row.unlinkedFlow ||
			row.reference ||
			row.fundingDraft?.enabled ||
			origins.has(row.id) ||
			!(row.amount > 0)
		)
			return [];
		const fields = row.bankFields ?? {};
		let source: Leg["source"], direction: Leg["direction"], rawTime: string | undefined, hash: string | undefined;
		if (account.source === "etherfi" && ["USD", "USDC"].includes(account.currency)) {
			if (fields.token?.toUpperCase() !== "USDC" || fields.status !== "CLEARED") return [];
			if (fields.type === "completed_withdrawal" && fields.direction === "out") direction = "out";
			else if (["topup", "due_on_ramp", "on_ramp", "liquid_deposit"].includes(fields.type) && fields.direction === "in") direction = "in";
			else return [];
			const original = Number(fields.原始金額 ?? fields.amount);
			if (!Number.isFinite(original) || Math.abs(Math.abs(original) - row.amount) > 1e-9) return [];
			source = "etherfi";
			rawTime = fields.date;
			hash = fields.txHash;
		} else if (account.source === "polymarket" && account.currency === "USDC" && ["deposit", "withdrawal"].includes(row.investmentAction ?? "")) {
			source = "polymarket";
			direction = row.investmentAction === "deposit" ? "in" : "out";
			rawTime = fields.原始時間;
			hash = fields.鏈上交易;
		} else return [];
		const at =
			rawTime && /(?:Z|[+-]\d{2}:\d{2})$/.test(rawTime)
				? Date.parse(rawTime)
				: row.time && /^\d{2}:\d{2}(?::\d{2})?$/.test(row.time)
					? Date.parse(`${row.date}T${row.time.length === 5 ? row.time + ":00" : row.time}+08:00`)
					: NaN;
		return Number.isFinite(at) ? [{ row, source, direction, at, hash }] : [];
	});
	const candidates = new Map(
		legs.map(leg => [
			leg.row.id,
			legs.filter(other => other.source !== leg.source && other.direction !== leg.direction && Math.abs(other.row.amount - leg.row.amount) < 1e-9 && Math.abs(other.at - leg.at) <= 10 * 60_000)
		])
	);
	const edits = new Map<string, Transaction>();
	const flows: FundFlow[] = [];
	for (const out of legs.filter(leg => leg.direction === "out")) {
		const matches = candidates.get(out.row.id)!;
		if (matches.length !== 1 || candidates.get(matches[0].row.id)!.length !== 1) continue;
		const incoming = matches[0];
		const from = accounts.get(out.row.account)!,
			to = accounts.get(incoming.row.account)!;
		const id = `F-CRYPTO-${out.row.id}`;
		if (data.flowCases?.some(flow => flow.id === id)) continue;
		const sameHash = out.hash && incoming.hash && out.hash.toLowerCase() === incoming.hash.toLowerCase();
		flows.push({
			id,
			name: `${from.name} → ${to.name}`,
			kind: "transfer",
			currency: from.currency,
			targetCurrency: to.currency,
			from: from.name,
			to: to.name,
			fromAccount: from.id,
			toAccount: to.id,
			expectedOut: out.row.amount,
			expectedIn: incoming.row.amount,
			origin: out.row.id,
			automatic: true,
			matchReason: `原始 token 為 USDC；同金額、10 分鐘內唯一對應入出金；${sameHash ? "鏈上交易雜湊相同" : "兩側鏈上雜湊未能直接對應，需核對中間轉帳環節"}`
		});
		edits.set(out.row.id, { ...out.row, review: "transfer", flowLink: { id, side: "out" } });
		edits.set(incoming.row.id, { ...incoming.row, review: "transfer", flowLink: { id, side: "in" } });
	}
	return flows.length ? { ...data, transactions: data.transactions.map(row => edits.get(row.id) ?? row), flowCases: [...(data.flowCases ?? []), ...flows] } : data;
}
