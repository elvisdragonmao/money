import { defaultCategories, type CategoryDefinition } from "./categories.ts";
import { meals, type Workspace } from "./model.ts";

/** One-time purpose taxonomy migration. Unknown user categories and children are retained. */
export const categorySchemaVersion = 1;
const parents: Record<string, string> = {
	日用: "居家用品與家務",
	運動健身: "休閒、運動與文化",
	活動休閒娛樂: "休閒、運動與文化",
	繳稅: "稅捐與法定負擔",
	電話費: "通訊",
	冷氣費: "居住與水電",
	訂閱: "數位產品與服務",
	學習: "學習與研究",
	醫療: "醫療保健",
	信用卡回饋: "回饋收入",
	投資: "投資收益"
};
export function purposeCategory(category: string, child?: string) {
	if (category === "餐飲") return { category, subcategory: child === "點心" ? "點心零食" : (meals as readonly string[]).includes(child ?? "") ? "外食" : (child ?? "外食") };
	if (category === "購物")
		return {
			category: child === "奇怪的東西" ? "休閒、運動與文化" : child === "衣物" ? "衣著與個人照護" : ["電子產品", "電子零件"].includes(child ?? "") ? "數位產品與服務" : "居家用品與家務",
			subcategory: child
		};
	if (category === "日用" && child === "個人用品") return { category: "衣著與個人照護", subcategory: child };
	if (category === "交通" && ["停車費", "YouBike"].includes(child ?? "")) return { category, subcategory: child === "停車費" ? "停車" : "共享單車" };
	return { category: parents[category] ?? category, subcategory: child ?? (["電話費", "冷氣費"].includes(category) ? category : undefined) };
}
export function migratePurposeCategories(data: Workspace): Workspace {
	if ((data.categorySchemaVersion ?? 0) >= categorySchemaVersion) return data;
	const definitions: CategoryDefinition[] = defaultCategories.map(item => ({ ...item, subcategories: [...item.subcategories] }));
	const remember = (category: string, subcategory?: string) => {
		let target = definitions.find(item => item.name === category);
		if (!target) {
			target = { name: category, subcategories: [] };
			definitions.splice(definitions.length - 1, 0, target);
		}
		if (subcategory && !target.subcategories.includes(subcategory)) target.subcategories.push(subcategory);
	};
	for (const item of data.categories ?? []) {
		if (!item.subcategories.length) {
			const mapped = purposeCategory(item.name);
			remember(mapped.category, mapped.subcategory);
		}
		for (const child of item.subcategories) {
			const mapped = purposeCategory(item.name, child);
			remember(mapped.category, mapped.subcategory);
		}
	}
	const move = <T extends { category?: string; subcategory?: string; meal?: (typeof meals)[number] }>(item: T): T => {
		if (!item.category) return item;
		const mapped = purposeCategory(item.category, item.subcategory);
		remember(mapped.category, mapped.subcategory);
		const meal = item.meal ?? (item.category === "餐飲" && (meals as readonly string[]).includes(item.subcategory ?? "") ? (item.subcategory as (typeof meals)[number]) : undefined);
		return { ...item, ...mapped, ...(meal ? { meal } : {}) };
	};
	const transactions = data.transactions.map(move);
	const rules = data.rules.map(move);
	return { ...data, categorySchemaVersion, categories: definitions, transactions, rules };
}
