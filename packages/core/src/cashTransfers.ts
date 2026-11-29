import type { FundFlow, Transaction, Workspace } from "./model.ts";

// Only bank cash withdrawals qualify; wallet withdrawals do not. Cash deposits are handled by recognizeCashDeposits.
export function recognizeCashWithdrawals(data: Workspace): Workspace {
	const cashFlows = new Map((data.flowCases ?? []).filter(flow => flow.automatic && flow.id.startsWith("F-CASH-")).map(flow => [flow.id, flow]));
	const refreshed = data.transactions.map(row => {
		const flow = row.flowLink && cashFlows.get(row.flowLink.id);
		if (!flow || !row.peer || row.flowLink?.side !== "pair" || flow.origin !== row.id || row.peer?.account !== flow.toAccount || (row.peer.amount === row.amount && row.peer.date === row.date))
			return row;
		return { ...row, peer: { ...row.peer, amount: row.amount, date: row.date } };
	});
	const byId = new Map(refreshed.map(row => [row.id, row]));
	data = {
		...data,
		transactions: refreshed,
		flowCases: data.flowCases?.map(flow => {
			const row = flow.origin && byId.get(flow.origin);
			return cashFlows.has(flow.id) && row && row.flowLink?.id === flow.id && row.peer?.account === flow.toAccount ? { ...flow, expectedIn: row.amount, expectedOut: row.amount } : flow;
		})
	};
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	const origins = new Set((data.flowCases ?? []).map(flow => flow.origin));
	const flows: FundFlow[] = [];
	const transactions = data.transactions.map(row => {
		const bank = accounts.get(row.account);
		if (
			!bank ||
			bank.type !== "銀行帳戶" ||
			bank.excludeFromAssets ||
			!bank.source ||
			row.manual ||
			row.skip ||
			row.cancelled ||
			row.status === "waiting" ||
			row.amount <= 0 ||
			row.kind !== "expense" ||
			row.investmentAction ||
			row.flowLink ||
			row.peer ||
			row.unlinkedFlow ||
			row.fundingDraft?.enabled ||
			row.reference ||
			origins.has(row.id)
		)
			return row;
		const description = [row.bankFields?.摘要 ?? row.bankFields?.說明 ?? row.name].join(" ").normalize("NFKC");
		if (!/提款|(?:現金|ATM|自動櫃員機)[\s·-]*(?:提領|提取|提)|提取現金|cash\s*withdrawal/i.test(description) || /手續費|費用|沖正|沖銷|退回|失敗|取消|fee|reversal|refund/i.test(description))
			return row;
		const candidates = data.accounts.filter(account => account.type === "現金" && !account.excludeFromAssets && account.currency === bank.currency);
		const cash = candidates.length === 1 ? candidates[0] : undefined;
		if (!cash) return row;
		const id = `F-CASH-${row.id}`;
		if ((data.flowCases ?? []).some(flow => flow.id === id)) return row;
		flows.push({
			id,
			name: `${bank.name} → ${cash.name}`,
			kind: "transfer",
			currency: bank.currency,
			from: bank.name,
			to: cash.name,
			fromAccount: bank.id,
			toAccount: cash.id,
			expectedIn: row.amount,
			expectedOut: row.amount,
			origin: row.id,
			automatic: true,
			matchReason: "銀行提款明細；同幣別轉入隨身現金"
		});
		return { ...row, review: "transfer", flowLink: { id, side: "pair" }, peer: { account: cash.id, amount: row.amount, date: row.date }, unlinkedFlow: false } satisfies Transaction;
	});
	return flows.length ? { ...data, transactions, flowCases: [...(data.flowCases ?? []), ...flows] } : data;
}

const depositPattern = /^現金$|現金(?:存|繳)|(?:CD|ATM|自動櫃員機|無卡)[\s·-]*存|存現|cash\s*deposit/i;
const notCashDeposit = /轉帳|轉來|轉入|匯入|息|手續費|費用|沖正|沖銷|退回|失敗|取消|fee|reversal|refund|interest|transfer/i;

/**
 * Cash paid into a bank account (ATM or counter deposit) is money moving from 隨身現金 to the bank, not income.
 * Pairs each such bank credit with the single cash account of the same currency, which then loses the amount.
 */
export function recognizeCashDeposits(data: Workspace): Workspace {
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	const origins = new Set((data.flowCases ?? []).map(flow => flow.origin));
	const flows: FundFlow[] = [];
	const transactions = data.transactions.map(row => {
		const bank = accounts.get(row.account);
		if (
			!bank ||
			bank.type !== "銀行帳戶" ||
			bank.excludeFromAssets ||
			!bank.source ||
			row.manual ||
			row.skip ||
			row.cancelled ||
			row.status === "waiting" ||
			row.amount <= 0 ||
			row.kind !== "income" ||
			row.investmentAction ||
			row.flowLink ||
			row.peer ||
			row.unlinkedFlow ||
			row.fundingDraft?.enabled ||
			row.reference ||
			origins.has(row.id)
		)
			return row;
		const description = String(row.bankFields?.摘要 ?? row.bankFields?.說明 ?? row.name)
			.normalize("NFKC")
			.trim();
		if (!depositPattern.test(description) || notCashDeposit.test(description)) return row;
		const candidates = data.accounts.filter(account => account.type === "現金" && !account.excludeFromAssets && account.currency === bank.currency);
		const cash = candidates.length === 1 ? candidates[0] : undefined;
		if (!cash) return row;
		const id = `F-CASHIN-${row.id}`;
		if ((data.flowCases ?? []).some(flow => flow.id === id)) return row;
		flows.push({
			id,
			name: `${cash.name} → ${bank.name}`,
			kind: "transfer",
			currency: bank.currency,
			from: cash.name,
			to: bank.name,
			fromAccount: cash.id,
			toAccount: bank.id,
			expectedIn: row.amount,
			expectedOut: row.amount,
			origin: row.id,
			automatic: true,
			matchReason: "銀行現金存款明細；同幣別由隨身現金轉出"
		});
		return { ...row, review: "transfer", flowLink: { id, side: "pair" }, peer: { account: cash.id, amount: row.amount, date: row.date }, unlinkedFlow: false } satisfies Transaction;
	});
	return flows.length ? { ...data, transactions, flowCases: [...(data.flowCases ?? []), ...flows] } : data;
}
