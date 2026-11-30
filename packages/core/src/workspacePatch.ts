import { z } from "zod";
import { workspaceSchema, type Workspace } from "./model.ts";

/**
 * A ledger change expressed as row upserts and deletions, so a client sends only what it edited instead of the
 * whole ledger. The same functions run on the client (to build a patch) and on the server (to apply it).
 */

export const collectionKeys = ["transactions", "accounts", "flowCases", "rules", "sources", "runs"] as const;
export type CollectionKey = (typeof collectionKeys)[number];
export const settingKeys = ["ai", "mcp", "schedule", "nextFlowNumber", "categories", "categorySchemaVersion", "usdTwdRates"] as const;
export type SettingKey = (typeof settingKeys)[number];

const shape = workspaceSchema.shape;
export const collectionItemSchemas = {
	transactions: shape.transactions.element,
	accounts: shape.accounts.element,
	flowCases: shape.flowCases.unwrap().element,
	rules: shape.rules.element,
	sources: shape.sources.element,
	runs: shape.runs.element
} as const;
export const settingSchemas = {
	ai: shape.ai.unwrap(),
	mcp: shape.mcp.unwrap(),
	schedule: shape.schedule,
	nextFlowNumber: shape.nextFlowNumber.unwrap(),
	categories: shape.categories.unwrap(),
	categorySchemaVersion: shape.categorySchemaVersion.unwrap(),
	usdTwdRates: shape.usdTwdRates.unwrap()
} as const;

function collectionPatch<T extends z.ZodType>(item: T) {
	return z.object({
		upsert: z.array(item).optional(),
		delete: z.array(z.string()).optional(),
		/** Full id order, sent only when the default placement (new rows first, others unchanged) is not the intended order. */
		order: z.array(z.string()).optional()
	});
}

export const workspacePatchSchema = z.object({
	transactions: collectionPatch(collectionItemSchemas.transactions).optional(),
	accounts: collectionPatch(collectionItemSchemas.accounts).optional(),
	flowCases: collectionPatch(collectionItemSchemas.flowCases).optional(),
	rules: collectionPatch(collectionItemSchemas.rules).optional(),
	sources: collectionPatch(collectionItemSchemas.sources).optional(),
	runs: collectionPatch(collectionItemSchemas.runs).optional(),
	/** A setting set to null is removed. */
	settings: z
		.object({
			ai: settingSchemas.ai.nullable(),
			mcp: settingSchemas.mcp.nullable(),
			schedule: settingSchemas.schedule,
			nextFlowNumber: settingSchemas.nextFlowNumber.nullable(),
			categories: settingSchemas.categories.nullable(),
			categorySchemaVersion: settingSchemas.categorySchemaVersion.nullable(),
			usdTwdRates: settingSchemas.usdTwdRates.nullable()
		})
		.partial()
		.optional()
});
export type WorkspacePatch = z.infer<typeof workspacePatchSchema>;
type Row = { id: string };

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const itemsOf = (data: Workspace, key: CollectionKey): Row[] => (data[key] ?? []) as Row[];

/** Default placement used when a patch has no explicit order: new rows first (in patch order), then the rest unchanged. */
function placeDefault(base: Row[], upserts: Row[], deleted: ReadonlySet<string>) {
	const known = new Set(base.map(row => row.id));
	const replaced = new Map(upserts.map(row => [row.id, row]));
	const added = upserts.filter(row => !known.has(row.id));
	return [...added, ...base.filter(row => !deleted.has(row.id)).map(row => replaced.get(row.id) ?? row)];
}

export function diffWorkspace(before: Workspace, after: Workspace): WorkspacePatch {
	const patch: WorkspacePatch = {};
	for (const key of collectionKeys) {
		const previous = itemsOf(before, key);
		const next = itemsOf(after, key);
		const old = new Map(previous.map(row => [row.id, row]));
		const nextIds = new Set(next.map(row => row.id));
		const upsert = next.filter(row => !same(old.get(row.id), row));
		const deleted = previous.filter(row => !nextIds.has(row.id)).map(row => row.id);
		const placed = placeDefault(previous, upsert, new Set(deleted));
		const reordered = placed.length !== next.length || placed.some((row, index) => row.id !== next[index].id);
		if (!upsert.length && !deleted.length && !reordered) continue;
		(patch as Record<string, unknown>)[key] = {
			...(upsert.length ? { upsert } : {}),
			...(deleted.length ? { delete: deleted } : {}),
			...(reordered ? { order: next.map(row => row.id) } : {})
		};
	}
	const settings: Record<string, unknown> = {};
	for (const key of settingKeys) if (!same(before[key], after[key])) settings[key] = after[key] ?? null;
	if (Object.keys(settings).length) patch.settings = settings as WorkspacePatch["settings"];
	return patch;
}

export function applyWorkspacePatch(base: Workspace, patch: WorkspacePatch): Workspace {
	const result: Record<string, unknown> = { ...base };
	for (const key of collectionKeys) {
		const change = patch[key];
		if (!change) continue;
		const deleted = new Set(change.delete ?? []);
		const upserts = (change.upsert ?? []) as Row[];
		let rows = placeDefault(itemsOf(base, key), upserts, deleted);
		if (change.order) {
			// Rows the patch author had not seen (added elsewhere meanwhile) stay first, in their current order.
			const position = new Map(change.order.map((id, index) => [id, index]));
			const unseen = rows.filter(row => !position.has(row.id));
			const seen = rows.filter(row => position.has(row.id)).sort((a, b) => position.get(a.id)! - position.get(b.id)!);
			rows = [...unseen, ...seen];
		}
		result[key] = rows;
	}
	for (const [key, value] of Object.entries(patch.settings ?? {})) {
		if (value === null) delete result[key];
		else result[key] = value;
	}
	return result as Workspace;
}

/** Ids and setting keys a patch writes, for per-row conflict checks. */
export function touchedByPatch(patch: WorkspacePatch) {
	const rows: { collection: CollectionKey; id: string }[] = [];
	for (const key of collectionKeys) {
		for (const row of (patch[key]?.upsert ?? []) as Row[]) rows.push({ collection: key, id: row.id });
		for (const id of patch[key]?.delete ?? []) rows.push({ collection: key, id });
	}
	return { rows, settings: Object.keys(patch.settings ?? {}) as SettingKey[] };
}

export const isEmptyPatch = (patch: WorkspacePatch) => !collectionKeys.some(key => patch[key]) && !patch.settings;
