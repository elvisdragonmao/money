import { numberFlows } from "./flowNumbers.ts";
import { type FundFlow, type FundLink, type Transaction, type Workspace, rates } from "./model.ts";

export const flowLabels = {
	advance: "我先代墊",
	payable: "別人先代墊",
	prefunded: "先收款後購買",
	receivable: "客戶待付款",
	resale: "商品轉賣",
	transfer: "本人互轉"
} as const;

type Side = FundLink["side"];
type Plan = { side: Side; label: string; amount: number; direction: "in" | "out"; account?: string };
export const isOutflow = (row: Transaction) => {
	if (row.investmentAction === "deposit") return false;
	if (row.investmentAction === "withdrawal") return true;
	if (row.kind === "transfer" && row.bankFields?.direction === "in") return false;
	return !["income", "repayment"].includes(row.kind);
};
const completed = (row: Transaction) => row.status === "done" && !row.skip && !row.cancelled;
const cents = (amount: number) => Math.round(amount * 100) / 100;

export function flowsFor(data: Workspace): FundFlow[] {
	const custom = data.flowCases ?? [];
	const savedIds = new Set(custom.map(flow => flow.id));
	const derived = data.transactions.flatMap<FundFlow>(row => {
		const id = `F-${row.id.toUpperCase()}`;
		if (row.unlinkedFlow || savedIds.has(id)) return [];
		if ((!row.peer || row.kind !== "transfer") && (row.kind !== "advance" || (row.flowLink && row.flowLink.id !== id))) return [];
		const account = data.accounts.find(item => item.id === row.account);
		if (row.kind === "transfer" && row.peer) {
			const peer = data.accounts.find(item => item.id === row.peer?.account);
			return [
				{
					id,
					name: row.name,
					kind: "transfer",
					currency: account?.currency ?? "TWD",
					origin: row.id,
					from: account?.name ?? "轉出帳戶",
					to: peer?.name ?? "轉入帳戶",
					fromAccount: row.account,
					toAccount: row.peer.account,
					expectedIn: row.peer.amount,
					expectedOut: row.amount,
					targetCurrency: peer?.currency
				}
			];
		}
		return [
			{
				id,
				name: row.name,
				kind: "advance",
				currency: account?.currency ?? "TWD",
				origin: row.id,
				from: row.counterparty ?? (row.name.includes("校") || row.name.includes("場地") ? "學校" : "對方"),
				via: "我",
				to: row.raw ?? row.name,
				expectedIn: Math.max(0, row.amount - (row.own ?? 0)),
				expectedOut: row.amount
			}
		];
	});
	return numberFlows([...custom, ...derived], data.nextFlowNumber).flows;
}

export function withFlowNumbers(data: Workspace, previous?: Workspace): Workspace {
	const prior = previous ? new Map(flowsFor(previous).map(flow => [flow.id, flow.number])) : undefined;
	const flows = flowsFor(data).map(flow => (prior ? { ...flow, number: prior.get(flow.id) } : flow));
	const next = previous ? numberFlows(flowsFor(previous), previous.nextFlowNumber).next : data.nextFlowNumber;
	const numbered = numberFlows(flows, next);
	return { ...data, flowCases: numbered.flows, nextFlowNumber: numbered.next };
}

export function linkOf(row: Transaction, flows: FundFlow[]): FundLink | undefined {
	if (row.flowLink) return flows.some(flow => flow.id === row.flowLink?.id) ? row.flowLink : undefined;
	if (row.unlinkedFlow) return;
	const origin = flows.find(flow => flow.origin === row.id);
	if (origin) return { id: origin.id, side: origin.kind === "transfer" ? "pair" : "purchase" };
}

export function planFor(flow: FundFlow): Plan[] {
	if (flow.kind === "transfer")
		return [
			{ side: "out", label: "轉出", amount: flow.expectedOut, direction: "out", account: flow.fromAccount },
			{ side: "in", label: "轉入", amount: flow.expectedIn, direction: "in", account: flow.toAccount }
		];
	const inward: Plan = {
		side: "receive",
		label: flow.kind === "payable" ? "我還給對方" : "收款",
		amount: flow.expectedIn,
		direction: flow.kind === "payable" ? "out" : "in"
	};
	return (flow.expectedOut > 0 || flow.kind === "resale") && flow.kind !== "payable"
		? [inward, { side: "purchase", label: flow.kind === "resale" ? "成本" : "付款", amount: flow.expectedOut, direction: "out" }]
		: [inward];
}

export function allowedFlowSides(row: Transaction, flow: FundFlow, data: Workspace): Plan[] {
	const account = data.accounts.find(item => item.id === row.account);
	if (flow.kind === "transfer" && row.kind === "transfer" && row.peer && row.account === flow.fromAccount && row.peer.account === flow.toAccount) {
		return [{ side: "pair", label: "轉出及轉入", amount: flow.expectedOut, direction: "out" }];
	}
	return planFor(flow).filter(plan => {
		const currency = plan.side === "in" ? (flow.targetCurrency ?? flow.currency) : flow.currency;
		return (plan.amount > 0 || flow.kind === "resale") && (!plan.account || row.account === plan.account) && account?.currency === currency && (isOutflow(row) ? "out" : "in") === plan.direction;
	});
}

export function summarizeFlow(flow: FundFlow, balances: Map<string, { receive: number; purchase: number; out: number; in: number }>) {
	const paid = balances.get(flow.id) ?? { receive: 0, purchase: 0, out: 0, in: 0 };
	const dueIn = Math.max(0, cents(flow.expectedIn - (flow.kind === "transfer" ? paid.in : paid.receive)));
	const dueOut = Math.max(0, cents(flow.expectedOut - (flow.kind === "transfer" ? paid.out : flow.kind === "payable" ? (flow.externalPaid ?? 0) : paid.purchase)));
	return { paid, dueIn, dueOut };
}
export function flowBalances(data: Workspace, flows: FundFlow[]) {
	const balances = new Map<string, { receive: number; purchase: number; out: number; in: number }>();
	for (const row of data.transactions) {
		const importedCash =
			!row.manual &&
			!row.skip &&
			!row.cancelled &&
			row.status !== "waiting" &&
			!row.unlinkedFlow &&
			row.flowLink?.side === "pair" &&
			data.accounts.some(account => account.id === row.peer?.account && account.type === "現金");
		if ((!completed(row) && !importedCash) || row.externalCurrency) continue;
		const link = linkOf(row, flows);
		if (!link) continue;
		const paid = balances.get(link.id) ?? { receive: 0, purchase: 0, out: 0, in: 0 };
		if (link.side === "pair") {
			paid.out += row.amount;
			paid.in += row.peer?.amount ?? 0;
		} else paid[link.side] += row.amount;
		balances.set(link.id, paid);
	}
	return balances;
}

export function outstandingAdvances(data: Workspace) {
	const flows = flowsFor(data);
	const balances = flowBalances(data, flows);
	return flows
		.filter(flow => flow.kind === "advance")
		.reduce((sum, flow) => {
			const { paid } = summarizeFlow(flow, balances);
			return sum + Math.max(0, cents(Math.min(flow.expectedIn, paid.purchase) - paid.receive)) * rates[flow.currency];
		}, 0);
}

export function connectRow(row: Transaction, flow: FundFlow, side: Side): Transaction {
	const linked = { ...row, reference: undefined, flowLink: { id: flow.id, side }, unlinkedFlow: false };
	if (flow.kind === "transfer" || flow.kind === "receivable" || flow.kind === "payable" || flow.kind === "resale") return linked;
	if (side === "receive") return { ...linked, kind: "repayment", reference: flow.origin };
	if (side === "purchase")
		return {
			...linked,
			kind: "advance",
			own: row.kind === "advance" ? row.own : flow.kind === "advance" ? Math.max(0, Math.min(row.amount, flow.expectedOut - flow.expectedIn)) : 0
		};
	return linked;
}

// Allocate the expected reimbursement once, even when a purchase has several payments.
export function allocateAdvanceExpenses(data: Workspace): Workspace {
	const advances = (data.flowCases ?? []).filter(flow => flow.kind === "advance");
	if (!advances.length) return data;
	const remaining = new Map(advances.map(flow => [flow.id, flow.expectedIn]));
	const owners = new Map<string, number>();
	for (const row of data.transactions.toSorted((a, b) => a.date.localeCompare(b.date))) {
		if (!completed(row) || row.kind !== "advance") continue;
		const link = linkOf(row, advances);
		if (link?.side !== "purchase") continue;
		const covered = Math.min(row.amount, remaining.get(link.id) ?? 0);
		remaining.set(link.id, cents((remaining.get(link.id) ?? 0) - covered));
		const own = cents(row.amount - covered);
		if (row.own !== own) owners.set(row.id, own);
	}
	return owners.size
		? {
				...data,
				transactions: data.transactions.map(row => (owners.has(row.id) ? { ...row, own: owners.get(row.id) } : row))
			}
		: data;
}
