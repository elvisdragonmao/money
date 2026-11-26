import { fundFlowSchema, type FundFlow, type FundLink, type Transaction, type Workspace } from "./model.ts";
import { allowedFlowSides, connectRow, flowsFor, linkOf } from "../features/flows/fundFlows.ts";

export function fundingChange(row: Transaction, form: FormData, data: Workspace): { row: Transaction; flow?: FundFlow; error?: string } {
	if (!form.has("fundingId")) return { row };
	const flows = flowsFor(data),
		original = linkOf(row, flows);
	const enabled = form.get("fundingEnabled") === "on";
	if (!enabled) {
		const hadAdvance = row.fundingDraft?.enabled || (original && flows.find(flow => flow.id === original.id)?.kind !== "transfer");
		return {
			row: hadAdvance
				? {
						...row,
						kind: row.fundingDraft?.originalKind ?? (row.kind === "advance" ? "expense" : row.kind === "repayment" ? "income" : row.kind),
						fundingDraft: undefined,
						flowLink: undefined,
						reference: undefined,
						unlinkedFlow: true,
						own: undefined
					}
				: { ...row, fundingDraft: undefined }
		};
	}
	const draft: NonNullable<Transaction["fundingDraft"]> = {
		id: String(form.get("fundingId")),
		enabled,
		kind: form.get("fundingKind") === "resale" ? "resale" : "advance",
		mode: form.get("fundingMode") === "existing" ? "existing" : "new",
		person: String(form.get("fundingPerson") ?? ""),
		merchant: String(form.get("fundingMerchant") ?? ""),
		expected: String(form.get("fundingExpected") ?? row.amount),
		flowId: String(form.get("fundingFlow") ?? ""),
		side: (String(form.get("fundingSide") ?? "") || undefined) as FundLink["side"] | undefined,
		originalKind: row.fundingDraft?.originalKind ?? row.kind
	};
	const next = { ...row, fundingDraft: draft };
	if (draft.mode === "existing") {
		const flow = flows.find(flow => flow.id === draft.flowId && flow.kind !== "transfer");
		if (!flow) return { row: next, error: "請選擇要連結的代墊、轉賣或往來項目。" };
		const possible = allowedFlowSides({ ...next, kind: draft.originalKind }, flow, data);
		const side = draft.side ?? (possible.length === 1 ? possible[0].side : undefined);
		if (!side || !possible.some(plan => plan.side === side)) return { row: next, error: "請選擇符合幣別與資金方向的環節。" };
		return { row: connectRow({ ...next, kind: draft.originalKind, peer: undefined }, flow, side) };
	}
	const incoming = ["income", "repayment"].includes(draft.originalKind);
	const expected = Number(draft.expected);
	if (!draft.person.trim() || !draft.merchant.trim() || !draft.expected.trim() || !Number.isFinite(expected) || expected < 0 || !row.amount)
		return { row: next, error: "請填寫往來對象、店家或用途，以及預計金額。" };
	const flow = fundFlowSchema.parse({
		id: draft.id,
		origin: row.id,
		name: row.name,
		kind: draft.kind === "resale" ? "resale" : incoming ? "prefunded" : "advance",
		currency: row.externalCurrency ?? data.accounts.find(account => account.id === row.account)?.currency ?? "TWD",
		from: draft.person.trim(),
		via: "我",
		to: draft.merchant.trim(),
		expectedIn: incoming ? row.amount : expected,
		expectedOut: incoming ? expected : row.amount
	});
	return {
		row: {
			...connectRow({ ...next, kind: draft.originalKind === "advance" ? "expense" : draft.originalKind, peer: undefined }, flow, incoming ? "receive" : "purchase"),
			counterparty: draft.person.trim()
		},
		flow
	};
}
