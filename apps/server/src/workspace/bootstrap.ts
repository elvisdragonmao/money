import type { Workspace } from "@em-money/core/model";
import { bankIds, bankNames, sourceType } from "../sources/registry.ts";

export function emptyWorkspace(): Workspace {
	return {
		categorySchemaVersion: 1,
		transactions: [],
		flowCases: [],
		accounts: [{ id: "cash", name: "隨身現金", type: "現金", currency: "TWD", balance: 0, tone: "amber" }],
		sources: bankIds.map(id => ({
			id,
			name: bankNames[id],
			initial: bankNames[id].slice(0, 1),
			type: sourceType(id),
			status: "auth",
			report: "帳戶交易明細",
			tone: "blue"
		})),
		runs: [],
		rules: [],
		schedule: { enabled: true, time: "05:00" }
	};
}

export function withRegisteredSources(data: Workspace): Workspace {
	const known = new Set(data.sources.map(source => source.id));
	return { ...data, sources: [...data.sources, ...emptyWorkspace().sources.filter(source => !known.has(source.id))] };
}
