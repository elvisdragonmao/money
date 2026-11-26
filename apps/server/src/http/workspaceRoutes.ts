import { allocateAdvanceExpenses } from "@em-money/core/fundFlows";
import { workspaceSchema, type Workspace } from "@em-money/core/model";
import { applyWorkspacePatch, diffWorkspace, touchedByPatch, workspacePatchSchema, type WorkspacePatch } from "@em-money/core/workspacePatch";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ChangeGuard } from "../storage/database.ts";
import { preserveSyncedData } from "../workspace/merge.ts";
import type { AppContext } from "./context.ts";

const patchBody = z.object({ revision: z.number().int().nonnegative(), changes: workspacePatchSchema });
/** Whole-ledger saves from clients built before row patches (an open tab during an upgrade). */
const legacyBody = z.object({ revision: z.number().int().nonnegative(), data: workspaceSchema });

/** A patch may be applied when none of the rows or settings it writes changed after the revision the client saw. */
const unchangedSince =
	(revision: number, patch: WorkspacePatch): ChangeGuard =>
	store => {
		const touched = touchedByPatch(patch);
		return touched.rows.every(row => store.rowVersion(row.collection, row.id) <= revision) && touched.settings.every(key => store.settingVersion(key) <= revision);
	};

export function workspaceRoutes(app: FastifyInstance, { database }: AppContext) {
	app.get("/workspace", () => database.read());
	app.put("/workspace", (request, reply) => {
		const body = request.body as Record<string, unknown> | undefined;
		if (body && "data" in body) {
			const { revision, data } = legacyBody.parse(body);
			const result = database.change(current => allocateAdvanceExpenses(preserveSyncedData(current, data)), revision);
			return result ?? reply.code(409).send({ error: "帳本已在別處更新，請重新套用這筆修改" });
		}
		const { revision, changes } = patchBody.parse(body);
		let before: Workspace | undefined;
		let base = 0;
		const result = database.change(
			current => {
				before = current;
				return allocateAdvanceExpenses(preserveSyncedData(current, applyWorkspacePatch(current, changes)));
			},
			store => {
				base = store.revision;
				return unchangedSince(revision, changes)(store);
			}
		);
		if (!result) return reply.code(409).send({ error: "這幾筆記錄已在別處更新，請重新套用這筆修改" });
		// `changes` turns the ledger at `base` into the committed one. A client whose copy is at `base` applies it;
		// otherwise it reloads.
		return { revision: result.revision, base, changes: diffWorkspace(before!, result.data) };
	});
}
