import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryNames, defaultCategories, resolveSubcategory, subcategoriesOf } from "../src/categories.ts";
import { addCategory, addSubcategory, categoryUsage, moveCategory, removeCategory, removeSubcategory, renameCategory, renameSubcategory } from "../src/categoryEdits.ts";
import { workspaceSchema, type Workspace } from "../src/model.ts";

const ledger = (): Workspace => ({
	transactions: [
		{ id: "swim", name: "游泳", date: "2026-11-20", account: "cash", amount: 120, kind: "expense", status: "done", category: "休閒、運動與文化", subcategory: "游泳池" },
		{ id: "book", name: "書", date: "2026-11-20", account: "cash", amount: 300, kind: "expense", status: "done", category: "學習與研究", subcategory: "書籍" }
	],
	accounts: [],
	sources: [],
	runs: [],
	rules: [{ id: "r", keyword: "游泳", name: "游泳", category: "休閒、運動與文化", subcategory: "游泳池" }],
	schedule: { enabled: true, time: "05:00" }
});

test("the default list includes 休閒、運動與文化 and applies until the ledger has its own list", () => {
	assert.ok(categoryNames(undefined).includes("休閒、運動與文化"));
	assert.ok(subcategoriesOf(ledger(), "休閒、運動與文化").includes("游泳池"));
	assert.equal(resolveSubcategory("休閒、運動與文化", "健身房"), "健身房");
	assert.equal(resolveSubcategory("餐飲", "auto", "12:30"), undefined);
});

test("renaming a category or subcategory moves its transactions and rules", () => {
	const renamed = renameCategory(ledger(), "休閒、運動與文化", "運動");
	assert.equal(renamed.transactions[0].category, "運動");
	assert.equal(renamed.rules[0].category, "運動");
	assert.ok(categoryNames(renamed).includes("運動") && !categoryNames(renamed).includes("休閒、運動與文化"));
	const sub = renameSubcategory(renamed, "運動", "游泳池", "游泳");
	assert.equal(sub.transactions[0].subcategory, "游泳");
	assert.equal(sub.rules[0].subcategory, "游泳");
	assert.deepEqual(categoryUsage(sub, "運動", "游泳"), { transactions: 1, rules: 1 });
	assert.doesNotThrow(() => workspaceSchema.parse(sub));
});

test("removing a category moves its uses to a replacement and drops subcategories it does not have", () => {
	const removed = removeCategory(ledger(), "休閒、運動與文化", "居家用品與家務");
	assert.equal(removed.transactions[0].category, "居家用品與家務");
	assert.equal(removed.transactions[0].subcategory, undefined);
	assert.equal(removed.rules[0].category, "居家用品與家務");
	assert.ok(!categoryNames(removed).includes("休閒、運動與文化"));
	const cleared = removeSubcategory(ledger(), "學習與研究", "書籍");
	assert.equal(cleared.transactions[1].subcategory, undefined);
});

test("system categories are protected and purpose names stay unique, and names stay unique", () => {
	assert.throws(() => renameCategory(ledger(), "餐飲", "吃飯"), /必要分類/);
	assert.throws(() => removeCategory(ledger(), "其他"), /必要分類/);
	assert.doesNotThrow(() => renameSubcategory(ledger(), "餐飲", "外食", "外帶"));
	assert.throws(() => addCategory(ledger(), "交通"), /同名/);
	assert.throws(() => addSubcategory(ledger(), "休閒、運動與文化", "健身房"), /同名/);
	const added = addCategory(ledger(), "寵物");
	assert.equal(categoryNames(added).at(-1), "其他", "其他 stays last");
	assert.equal(categoryNames(moveCategory(ledger(), "交通", -1)).indexOf("交通"), categoryNames(ledger()).indexOf("交通") - 1);
	assert.equal(defaultCategories.length, categoryNames(ledger()).length);
});
