import { type Account, rates, type Transaction, type Workspace } from "@/data/model";

type Side = "debit" | "credit";
type Posting = { account: string; side: Side; amount: number; currency: Account["currency"]; twd: number };
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function postingsFor(row: Transaction, accounts: Workspace["accounts"]): Posting[] {
	if (row.status !== "done" || row.skip || !row.amount) return [];
	const from = accounts.find(item => item.id === row.account);
	const destination = accounts.find(item => item.id === row.peer?.account);
	const currency = from?.currency ?? "TWD";
	const name = (account?: Account) =>
		`${account?.type === "信用卡" ? "負債" : "資產"}：${account?.name ?? "未指定帳戶"}`;
	const lines: Posting[] = [];
	function post(account: string, side: Side, amount: number, unit = currency) {
		if (amount > 0) lines.push({ account, side, amount, currency: unit, twd: round(amount * rates[unit]) });
	}
	switch (row.kind) {
		case "expense":
			post(`費用：${row.category ?? "其他"}`, "debit", row.amount);
			post(name(from), "credit", row.amount);
			break;
		case "income":
			post(name(from), "debit", row.amount);
			post(`收入：${row.category ?? "其他"}`, "credit", row.amount);
			break;
		case "advance":
			post(`費用：${row.category ?? "個人自付"}`, "debit", row.own ?? 0);
			post("資產：代墊應收", "debit", row.amount - (row.own ?? 0));
			post(name(from), "credit", row.amount);
			break;
		case "repayment":
			post(name(from), "debit", row.amount);
			post("資產：代墊應收", "credit", row.amount);
			break;
		case "settlement":
		case "transfer":
			if (!row.peer) return [];
			post(name(destination), "debit", row.peer.amount, destination?.currency ?? currency);
			post(name(from), "credit", row.amount);
			if (currency !== destination?.currency) {
				const delta = postingTotals(lines).difference;
				post("匯兌差額", delta > 0 ? "credit" : "debit", Math.abs(delta), "TWD");
			}
			break;
		case "split": {
			const personal = row.own ?? row.amount;
			const delta = personal - row.amount;
			post(`費用：${row.category ?? "個人自付"}`, "debit", personal);
			post(name(from), "credit", row.amount);
			post(`資產：${row.counterparty ?? "對方"}應收`, delta >= 0 ? "credit" : "debit", Math.abs(delta));
			break;
		}
	}
	return lines;
}

export function postingTotals(lines: Posting[]) {
	const debit = round(lines.filter(line => line.side === "debit").reduce((sum, line) => sum + line.twd, 0));
	const credit = round(lines.filter(line => line.side === "credit").reduce((sum, line) => sum + line.twd, 0));
	return { debit, credit, difference: round(debit - credit) };
}
