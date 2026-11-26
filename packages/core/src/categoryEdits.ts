import { categoriesOf, categoryListSchema, fallbackCategory, isSystemCategory, type CategoryDefinition } from "./categories.ts";
import { meals, type Workspace } from "./model.ts";

/**
 * Edits to the category list that keep transactions and rules consistent: renaming moves every use to the new
 * name, removing moves them to a replacement. Each function returns a new ledger or throws with a message for the user.
 */

const isMeal = (category: string, name: string) => category === "餐飲" && (meals as readonly string[]).includes(name);

function withList(data: Workspace, list: CategoryDefinition[]) {
	return { ...data, categories: categoryListSchema.parse(list) };
}

export function addCategory(data: Workspace, name: string) {
	const trimmed = name.trim();
	if (categoriesOf(data).some(item => item.name === trimmed)) throw new Error("已有同名分類");
	const list = categoriesOf(data);
	// Keep 其他 last.
	const at = list.findIndex(item => item.name === fallbackCategory);
	return withList(data, [...list.slice(0, at), { name: trimmed, subcategories: [] }, ...list.slice(at)]);
}

export function renameCategory(data: Workspace, from: string, to: string) {
	const name = to.trim();
	if (from === name) return data;
	if (isSystemCategory(from)) throw new Error(`「${from}」是必要分類，不能改名`);
	if (categoriesOf(data).some(item => item.name === name)) throw new Error("已有同名分類");
	return {
		...withList(
			data,
			categoriesOf(data).map(item => (item.name === from ? { ...item, name } : item))
		),
		transactions: data.transactions.map(row => (row.category === from ? { ...row, category: name } : row)),
		rules: data.rules.map(rule => (rule.category === from ? { ...rule, category: name } : rule))
	};
}

export function removeCategory(data: Workspace, name: string, replacement = fallbackCategory) {
	if (isSystemCategory(name)) throw new Error(`「${name}」是必要分類，不能刪除`);
	if (name === replacement || !categoriesOf(data).some(item => item.name === replacement)) throw new Error("請選擇另一個現有分類");
	const kept = new Set(categoriesOf(data).find(item => item.name === replacement)?.subcategories);
	const move = <T extends { category?: string; subcategory?: string }>(item: T): T =>
		item.category === name ? { ...item, category: replacement, subcategory: item.subcategory && kept.has(item.subcategory) ? item.subcategory : undefined } : item;
	return {
		...withList(
			data,
			categoriesOf(data).filter(item => item.name !== name)
		),
		transactions: data.transactions.map(move),
		rules: data.rules.map(move)
	};
}

export function moveCategory(data: Workspace, name: string, offset: -1 | 1) {
	const list = [...categoriesOf(data)];
	const index = list.findIndex(item => item.name === name);
	const target = index + offset;
	if (index < 0 || target < 0 || target >= list.length) return data;
	[list[index], list[target]] = [list[target], list[index]];
	return withList(data, list);
}

export function addSubcategory(data: Workspace, category: string, name: string) {
	const trimmed = name.trim();
	return withList(
		data,
		categoriesOf(data).map(item => {
			if (item.name !== category) return item;
			if (item.subcategories.includes(trimmed)) throw new Error("已有同名子分類");
			return { ...item, subcategories: [...item.subcategories, trimmed] };
		})
	);
}

export function renameSubcategory(data: Workspace, category: string, from: string, to: string) {
	const name = to.trim();
	if (from === name) return data;
	if (isMeal(category, from)) throw new Error("餐次子分類用於餐費追蹤，不能改名");
	if (
		categoriesOf(data)
			.find(item => item.name === category)
			?.subcategories.includes(name)
	)
		throw new Error("已有同名子分類");
	const rename = <T extends { category?: string; subcategory?: string }>(item: T): T => (item.category === category && item.subcategory === from ? { ...item, subcategory: name } : item);
	return {
		...withList(
			data,
			categoriesOf(data).map(item => (item.name === category ? { ...item, subcategories: item.subcategories.map(value => (value === from ? name : value)) } : item))
		),
		transactions: data.transactions.map(rename),
		rules: data.rules.map(rename)
	};
}

export function removeSubcategory(data: Workspace, category: string, name: string) {
	if (isMeal(category, name)) throw new Error("餐次子分類用於餐費追蹤，不能刪除");
	const clear = <T extends { category?: string; subcategory?: string }>(item: T): T => (item.category === category && item.subcategory === name ? { ...item, subcategory: undefined } : item);
	return {
		...withList(
			data,
			categoriesOf(data).map(item => (item.name === category ? { ...item, subcategories: item.subcategories.filter(value => value !== name) } : item))
		),
		transactions: data.transactions.map(clear),
		rules: data.rules.map(clear)
	};
}

/** How many transactions and rules use a category (and optionally one of its subcategories). */
export function categoryUsage(data: Workspace, category: string, subcategory?: string) {
	// Older rows record their meal only in `meal`, so a meal subcategory also counts rows by meal.
	const uses = (item: { category?: string; subcategory?: string; meal?: string }) => item.category === category && (subcategory === undefined || (item.subcategory ?? item.meal) === subcategory);
	return { transactions: data.transactions.filter(uses).length, rules: data.rules.filter(uses).length };
}
