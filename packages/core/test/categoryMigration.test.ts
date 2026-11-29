import assert from "node:assert/strict";
import { test } from "node:test";
import { migratePurposeCategories } from "../src/categoryMigration.ts";
import { workspaceSchema, type Workspace } from "../src/model.ts";

test("migrates purposes and fixed meals once while retaining custom definitions and source facts", () => {
	const row = {
		id: "food",
		name: "自訂店名",
		category: "餐飲",
		subcategory: "午餐",
		meal: "午餐" as const,
		date: "2026-11-30",
		amount: 2,
		account: "usd",
		kind: "expense" as const,
		status: "done" as const,
		raw: "provider original",
		bankFields: { id: "original" },
		flowLink: { id: "long-internal-id", side: "purchase" as const }
	};
	const data: Workspace = {
		transactions: [row, { ...row, id: "custom", category: "購物", subcategory: "奇怪的東西", meal: undefined }],
		rules: [{ id: "rule", keyword: "早餐店", name: "早餐店", category: "餐飲", subcategory: "早餐" }],
		accounts: [],
		sources: [],
		runs: [],
		schedule: { enabled: true, time: "05:00" },
		categories: [
			{ name: "餐飲", subcategories: ["早餐", "飲料"] },
			{ name: "轉賣", subcategories: [] },
			{ name: "其他", subcategories: [] },
			{ name: "訂閱", subcategories: ["S/MIME 證書"] },
			{ name: "購物", subcategories: ["奇怪的東西"] },
			{ name: "自訂專案", subcategories: ["保留"] }
		]
	};
	const next = migratePurposeCategories(data);
	assert.equal(next.transactions[0].subcategory, "外食");
	assert.equal(next.transactions[0].meal, "午餐");
	assert.equal(next.transactions[1].category, "休閒、運動與文化");
	assert.equal(next.rules[0].subcategory, "外食");
	assert.equal(next.rules[0].meal, "早餐");
	assert.ok(next.categories?.find(item => item.name === "數位產品與服務")?.subcategories.includes("S/MIME 證書"));
	assert.ok(next.categories?.some(item => item.name === "通訊"));
	assert.ok(next.categories?.find(item => item.name === "自訂專案")?.subcategories.includes("保留"));
	for (const key of ["amount", "date", "account", "kind", "status", "name", "raw", "bankFields", "flowLink"] as const) assert.deepEqual(next.transactions[0][key], row[key]);
	assert.equal(migratePurposeCategories(next), next);
	assert.doesNotThrow(() => workspaceSchema.parse(next));
});
