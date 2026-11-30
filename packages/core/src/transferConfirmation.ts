import { flowsFor, linkOf } from "./fundFlows.ts";
import type { Workspace } from "./model.ts";

/** A transfer can be approved atomically only when both imported sides are present. */
export function transferConfirmationRows(data: Workspace, id: string) {
	const flows = flowsFor(data),
		flow = flows.find(item => item.id === id);
	if (!flow || flow.kind !== "transfer") return [];
	const rows = data.transactions.filter(row => !row.skip && !row.cancelled && row.status !== "waiting" && linkOf(row, flows)?.id === id);
	let out = 0,
		incoming = 0;
	for (const row of rows) {
		const side = linkOf(row, flows)?.side;
		if (side === "out" || side === "pair") out += row.amount;
		if (side === "in") incoming += row.amount;
		if (side === "pair") incoming += row.peer?.amount ?? 0;
	}
	if (out + 1e-6 < flow.expectedOut || incoming + 1e-6 < flow.expectedIn) return [];
	return rows.filter(row => row.status === "pending");
}
export function confirmTransferFlow(data: Workspace, id: string): Workspace {
	const ids = new Set(transferConfirmationRows(data, id).map(row => row.id));
	return ids.size ? { ...data, transactions: data.transactions.map(row => (ids.has(row.id) ? { ...row, status: "done", deferred: false } : row)) } : data;
}
