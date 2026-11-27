import { categoryNames, subcategoriesOf } from "./categories.ts";
import { isFlowTransfer, meals, type Transaction, type Workspace } from "./model.ts";

/** What a bulk edit changes. A field left out stays as it is; `subcategory: null` clears the subcategory. */
export type BulkChange = { name?: string; category?: string; subcategory?: string | null };

/** Rows a category means something for: spending and income, not money moved between one's own accounts. */
export const categorizable = (row: Transaction) => ["expense", "income", "advance", "split"].includes(row.kind) && !isFlowTransfer(row);

/**
 * Renames and recategorizes many past transactions at once. Transfers keep their category. When the category
 * changes and no subcategory is given, a subcategory that also exists in the new category stays and any other is
 * cleared. A subcategory chosen here counts as set by hand, so meal inference no longer moves it.
 */
export function bulkEdit(data: Workspace, ids: ReadonlySet<string>, change: BulkChange) {
	const name = change.name?.trim();
	if (change.category !== undefined && !categoryNames(data).includes(change.category)) throw new Error(`沒有「${change.category}」這個分類`);
	let changed = 0;
	const transactions = data.transactions.map(row => {
		if (!ids.has(row.id)) return row;
		let next: Transaction = name ? { ...row, name } : row;
		if (categorizable(row) && (change.category !== undefined || change.subcategory !== undefined)) {
			const category = change.category ?? row.category;
			const choices = subcategoriesOf(data, category);
			if (typeof change.subcategory === "string" && !choices.includes(change.subcategory)) throw new Error(`「${category ?? "未分類"}」沒有「${change.subcategory}」這個子分類`);
			const current = row.subcategory ?? row.meal;
			const subcategory = change.subcategory === null ? undefined : (change.subcategory ?? (current && choices.includes(current) ? current : undefined));
			const meal = category === "餐飲" && (meals as readonly string[]).includes(subcategory ?? "") ? (subcategory as Transaction["meal"]) : undefined;
			const autoSubcategory = subcategory === undefined ? undefined : change.subcategory === undefined && subcategory === current ? row.autoSubcategory : false;
			next = { ...next, category, subcategory, meal, autoSubcategory };
		}
		if (JSON.stringify(next) === JSON.stringify(row)) return row;
		changed++;
		return next;
	});
	return { data: changed ? { ...data, transactions } : data, changed };
}
