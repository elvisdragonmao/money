import assert from "node:assert/strict";
import { test } from "node:test";
import type { Workspace } from "../src/model.ts";
import { applyWorkspacePatch, diffWorkspace, isEmptyPatch } from "../src/workspacePatch.ts";

const row = (id: string, name = id) => ({ id, name, date: "2026-11-20", account: "cash", amount: 100, kind: "expense" as const, status: "pending" as const });
const rule = (id: string) => ({ id, keyword: id, name: id, category: "餐飲" as const });
const base: Workspace = {
	transactions: [row("a"), row("b"), row("c")],
	flowCases: [],
	accounts: [{ id: "cash", name: "現金", type: "現金", currency: "TWD", balance: 0, tone: "amber" }],
	sources: [],
	runs: [],
	rules: [rule("r1"), rule("r2"), rule("r3")],
	schedule: { enabled: true, time: "05:00" }
};

function roundTrip(after: Workspace) {
	const patch = diffWorkspace(base, after);
	assert.deepEqual(applyWorkspacePatch(base, patch), after);
	return patch;
}

test("an unchanged ledger produces an empty patch", () => {
	assert.ok(isEmptyPatch(diffWorkspace(base, structuredClone(base))));
});

test("edits, prepends and deletions round-trip without sending the whole collection or an order", () => {
	const patch = roundTrip({ ...base, transactions: [row("new"), row("a", "edited"), row("c")] });
	assert.deepEqual(
		patch.transactions?.upsert?.map(item => item.id),
		["new", "a"]
	);
	assert.deepEqual(patch.transactions?.delete, ["b"]);
	assert.equal(patch.transactions?.order, undefined);
	assert.equal(patch.rules, undefined);
});

test("moving a rule to the front or appending an account sends the intended order", () => {
	const moved = roundTrip({ ...base, rules: [rule("r3"), rule("r1"), rule("r2")] });
	assert.deepEqual(moved.rules?.order, ["r3", "r1", "r2"]);
	assert.equal(moved.rules?.upsert, undefined);
	const appended = roundTrip({ ...base, accounts: [...base.accounts, { id: "wallet", name: "錢包", type: "電子支付", currency: "TWD", balance: 0, tone: "blue" }] });
	assert.deepEqual(appended.accounts?.order, ["cash", "wallet"]);
});

test("settings are set and removed", () => {
	const withAi = roundTrip({ ...base, ai: { provider: "codex", model: "gpt" } });
	assert.deepEqual(withAi.settings, { ai: { provider: "codex", model: "gpt" } });
	const after = applyWorkspacePatch({ ...base, ai: { provider: "codex", model: "gpt" } }, { settings: { ai: null } });
	assert.equal("ai" in after, false);
});

test("rows added elsewhere after the patch was built stay in place when an order is applied", () => {
	const patch = diffWorkspace(base, { ...base, rules: [rule("r2"), rule("r1"), rule("r3")] });
	const server = { ...base, rules: [rule("server"), ...base.rules] };
	assert.deepEqual(
		applyWorkspacePatch(server, patch).rules.map(item => item.id),
		["server", "r2", "r1", "r3"]
	);
});
