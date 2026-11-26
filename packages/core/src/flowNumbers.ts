import type { FundFlow } from "./model.ts";

export const flowCode = (flow?: FundFlow) => (flow?.number ? `T${flow.number}` : "—");

export function numberFlows(flows: FundFlow[], next = 1) {
	const used = new Set<number>();
	let counter = flows.reduce((counter, flow) => Math.max(counter, (flow.number ?? 0) + 1), next);
	const numbered = flows.map(flow => {
		if (flow.number && !used.has(flow.number)) {
			used.add(flow.number);
			return flow;
		}
		const number = counter++;
		used.add(number);
		return { ...flow, number };
	});
	return { flows: numbered, next: counter };
}
