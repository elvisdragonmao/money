import { withFlowNumbers } from "@em-money/core/fundFlows";
import { recognizeOwnTransfers } from "@em-money/core/ownTransfers";
import { bankIds } from "../sources/registry.ts";
import type { WorkspaceStore } from "../storage/database.ts";
import { recoverAccountNumbers } from "./accountNumbers.ts";
import { withRegisteredSources } from "./bootstrap.ts";

/** Brings a stored workspace up to date with code changes: newly added sources, recovered account numbers, recognized transfers and flow numbers. */
export function refreshStoredWorkspace(database: WorkspaceStore) {
	const sources = new Set(database.read().data.sources.map(source => source.id));
	if (bankIds.some(id => !sources.has(id))) database.change(withRegisteredSources);
	const original = database.read().data;
	const recognized = withFlowNumbers(recognizeOwnTransfers(recoverAccountNumbers(original)));
	if (JSON.stringify(original) !== JSON.stringify(recognized)) database.change(() => recognized);
}
