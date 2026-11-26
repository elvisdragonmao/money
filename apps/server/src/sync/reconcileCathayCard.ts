import type { FundFlow, Transaction, Workspace } from "@em-money/core/model";

export type CathayCardMatch = { legacyId: string; bankId: string; reason: "unique" | "equal-multiplicity" };
export type CathayCardReconciliation = {
	data: Workspace;
	matches: CathayCardMatch[];
	unmatchedLegacy: { id: string; candidates: string[] }[];
	retiredAccounts: string[];
};

/** Compare merchant identities without treating a payment processor as the merchant. */
export function normalizeCardMerchant(name: string) {
	return name
		.normalize("NFKC")
		.toLowerCase()
		.replace(/^(?:(?:連加|連支|街口電支|line\s*pay)[*＊\s－-]*)+/i, "")
		.replace(/\s*(?:經過|飲食|早餐|午餐|晚餐|宵夜)\s*$/g, "")
		.replace(/[^\p{L}\p{N}]/gu, "");
}

function originalSign(row: Transaction): "in" | "out" {
	try {
		const signed = JSON.parse(row.raw ?? "{}")["異動"];
		if (typeof signed === "string" && signed.trim()) return signed.includes("-") ? "out" : "in";
	} catch {
		/* Bank raw is a labelled text record, not the legacy CSV JSON. */
	}
	if (row.kind === "income" || row.kind === "repayment") return "in";
	// The reader labels card-side payments as transfers; bank-side debits are not candidates.
	if (row.kind === "transfer" && /繳款|繳費|payment/i.test(row.bankFields?.["交易類型"] ?? row.name)) return "in";
	return "out";
}

function merchantMatches(left: Transaction, right: Transaction) {
	// A card-side credit payment can have different channel descriptions in the
	// CSV and official statement. Never treat a negative CSV adjustment as payment.
	if (
		left.kind === "settlement" &&
		originalSign(left) === "in" &&
		right.kind === "transfer" &&
		originalSign(right) === "in" &&
		/信用卡款|繳款|繳費|payment/i.test(left.name.normalize("NFKC")) &&
		/繳款|繳費|payment/i.test(right.bankFields?.["交易類型"] ?? right.name.normalize("NFKC"))
	)
		return true;
	const a = normalizeCardMerchant(left.name);
	const b = normalizeCardMerchant(right.bankFields?.["交易說明"] ?? right.bankFields?.["摘要"] ?? right.name);
	if (!a || !b) return false;
	if (a === b) return true;
	// Older CSV exports truncate merchant labels. Require a substantial shared prefix.
	return Math.min(a.length, b.length) >= 6 && (a.startsWith(b) || b.startsWith(a));
}

/**
 * Replace legacy CSV copies only when official card rows prove the match.
 * Bank identity, dates, signed direction and original evidence remain authoritative.
 * Call after importStatement; this function does not access or write the database.
 */
export function reconcileCathayCard(before: Workspace, imported: Workspace, legacyAccountIds?: string[]): CathayCardReconciliation {
	const legacyIds = new Set(legacyAccountIds ?? before.accounts.filter(account => account.type === "信用卡" && !account.source && /Cube/i.test(account.name)).map(account => account.id));
	const accounts = new Map(imported.accounts.map(account => [account.id, account]));
	const legacy = before.transactions.filter(row => legacyIds.has(row.account) && imported.transactions.some(item => item.id === row.id));
	const banks = imported.transactions.filter(
		row => accounts.get(row.account)?.type === "信用卡" && accounts.get(row.account)?.source === "cathay" && !!row.externalKey && !row.memo?.includes("已與舊CSV交易 ")
	);
	const candidates = new Map(
		legacy.map(row => {
			const eligible = banks.filter(
				bank =>
					Math.abs(row.amount - bank.amount) < 0.000001 &&
					accounts.get(row.account)?.currency === accounts.get(bank.account)?.currency &&
					originalSign(row) === originalSign(bank) &&
					(row.date === bank.date || row.date === bank.posted) &&
					merchantMatches(row, bank)
			);
			// Prefer the actual consumption date; posting-date fallback is useful for
			// old exports, but must not compete with an otherwise exact same-day match.
			const consumedOnDate = eligible.filter(bank => bank.date === row.date);
			return [row.id, (consumedOnDate.length ? consumedOnDate : eligible).map(bank => bank.id)] as const;
		})
	);
	const matches: CathayCardMatch[] = [];
	const consumed = new Set<string>();
	const remaining = new Set(legacy.map(row => row.id));
	let changed = true;
	while (changed) {
		changed = false;
		for (const id of remaining) {
			const options = candidates.get(id)!.filter(candidate => !consumed.has(candidate));
			if (options.length !== 1) continue;
			const bankId = options[0];
			const reverse = [...remaining].filter(other =>
				candidates
					.get(other)!
					.filter(candidate => !consumed.has(candidate))
					.includes(bankId)
			);
			if (reverse.length !== 1) continue;
			matches.push({ legacyId: id, bankId, reason: "unique" });
			consumed.add(bankId);
			remaining.delete(id);
			changed = true;
		}
	}
	// Repeated real purchases are preserved one for one, never collapsed to one bank row.
	for (const id of [...remaining]) {
		if (!remaining.has(id)) continue;
		const options = candidates
			.get(id)!
			.filter(candidate => !consumed.has(candidate))
			.sort();
		if (options.length < 2) continue;
		const peers = [...remaining]
			.filter(other => {
				const values = candidates
					.get(other)!
					.filter(candidate => !consumed.has(candidate))
					.sort();
				return JSON.stringify(values) === JSON.stringify(options);
			})
			.sort();
		if (peers.length !== options.length || [...remaining].some(other => !peers.includes(other) && candidates.get(other)!.some(candidate => options.includes(candidate)))) continue;
		for (let index = 0; index < peers.length; index++) {
			matches.push({ legacyId: peers[index], bankId: options[index], reason: "equal-multiplicity" });
			remaining.delete(peers[index]);
			consumed.add(options[index]);
		}
	}
	const replacements = new Map(matches.map(match => [match.legacyId, match.bankId]));
	const oldRows = new Map(legacy.map(row => [row.id, row]));
	const byBank = new Map(matches.map(match => [match.bankId, oldRows.get(match.legacyId)!]));
	const replaceId = (id: string | undefined) => (id ? (replacements.get(id) ?? id) : undefined);
	const transactions = imported.transactions
		.filter(row => !replacements.has(row.id))
		.map(row => {
			const old = byBank.get(row.id);
			const merged: Transaction = old
				? {
						...row,
						category: old.category ?? row.category,
						subcategory: old.subcategory ?? row.subcategory,
						meal: old.meal ?? row.meal,
						memo: [...new Set([row.memo, old.memo, `已與舊CSV交易 ${old.id} 核對，保留銀行原始明細。`].filter(Boolean))].join("\n"),
						flowLink: old.flowLink ?? row.flowLink,
						unlinkedFlow: old.unlinkedFlow ?? row.unlinkedFlow,
						own: old.own ?? row.own,
						counterparty: old.counterparty ?? row.counterparty,
						payment: old.payment ?? row.payment,
						invoice: old.invoice ?? row.invoice,
						details: old.details ?? row.details,
						status: old.status,
						review: old.review,
						manual: false
					}
				: { ...row };
			return { ...merged, reference: replaceId(merged.reference) };
		});
	const retiredAccounts = [...legacyIds].filter(
		id => !transactions.some(row => row.account === id || row.peer?.account === id) && !imported.flowCases?.some(flow => flow.fromAccount === id || flow.toAccount === id)
	);
	return {
		data: pairCathayCardPayments({
			...imported,
			transactions,
			accounts: imported.accounts.filter(account => !retiredAccounts.includes(account.id)),
			flowCases: imported.flowCases?.map(flow => ({ ...flow, origin: replaceId(flow.origin) })),
			runs: imported.runs.map(run => ({ ...run, rowIds: run.rowIds?.map(id => replaceId(id)!) }))
		}),
		matches,
		unmatchedLegacy: [...remaining].map(id => ({ id, candidates: candidates.get(id)! })),
		retiredAccounts
	};
}

/** Link a proven bank debit to the official card credit, counting cash only once. */
export function pairCathayCardPayments(data: Workspace): Workspace {
	const accounts = new Map(data.accounts.map(account => [account.id, account]));
	const cards = data.transactions.filter(
		row => accounts.get(row.account)?.source === "cathay" && accounts.get(row.account)?.type === "信用卡" && row.kind === "transfer" && row.bankFields?.["交易類型"] === "信用卡繳款" && !row.flowLink
	);
	const debits = data.transactions.filter(
		row =>
			accounts.get(row.account)?.type === "銀行帳戶" &&
			originalSign(row) === "out" &&
			!row.flowLink &&
			(row.kind === "settlement" || (row.kind === "expense" && /信用卡款|信用卡.*繳|信用卡作業部/.test([row.name, row.raw].filter(Boolean).join("\n"))))
	);
	const closeDates = (left: Transaction, right: Transaction) =>
		[left.date, left.posted].filter(Boolean).some(a => [right.date, right.posted].filter(Boolean).some(b => Math.abs(Date.parse(a!) - Date.parse(b!)) <= 3 * 86400000));
	const candidates = new Map(
		cards.map(card => [card.id, debits.filter(debit => debit.amount === card.amount && accounts.get(debit.account)?.currency === accounts.get(card.account)?.currency && closeDates(debit, card))])
	);
	const updates = new Map<string, Transaction>();
	const flows: FundFlow[] = [...(data.flowCases ?? [])];
	for (const card of cards) {
		const choices = candidates.get(card.id)!;
		if (choices.length !== 1) continue;
		const debit = choices[0];
		if (cards.filter(other => candidates.get(other.id)!.some(candidate => candidate.id === debit.id)).length !== 1) continue;
		const from = accounts.get(debit.account)!;
		const to = accounts.get(card.account)!;
		const id = `F-CATHAY-PAYMENT-${debit.id}`;
		if (flows.some(flow => flow.id === id)) continue;
		flows.push({
			id,
			name: `${from.name} → ${to.name} 繳款`,
			kind: "transfer",
			currency: from.currency,
			from: from.name,
			to: to.name,
			fromAccount: from.id,
			toAccount: to.id,
			expectedIn: card.amount,
			expectedOut: debit.amount,
			origin: debit.id,
			automatic: true,
			matchReason: "官方信用卡繳款與銀行卡費扣款；同幣同額、日期相差最多三天、雙向唯一配對"
		});
		updates.set(debit.id, {
			...debit,
			manual: debit.externalKey?.startsWith("desktop-csv:") ? false : debit.manual,
			kind: "settlement",
			status: "done",
			skip: false,
			review: undefined,
			unlinkedFlow: false,
			flowLink: { id, side: "out" }
		});
		updates.set(card.id, { ...card, kind: "transfer", status: "done", skip: false, review: undefined, unlinkedFlow: false, flowLink: { id, side: "in" } });
	}
	return updates.size ? { ...data, transactions: data.transactions.map(row => updates.get(row.id) ?? row), flowCases: flows } : data;
}
