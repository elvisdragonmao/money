import { z } from "zod";

/**
 * Spending and income categories. The list is part of the ledger (the `categories` setting) and edited on the
 * settings page; `defaultCategories` applies until the user saves their own list.
 */

/** Categories the app relies on by name: 餐飲 drives meal tracking, 轉賣 resale flows, 其他 is the fallback. */
export const systemCategories = ["餐飲", "轉賣", "其他"] as const;
export const fallbackCategory = "其他";

export const categoryNameSchema = z.string().trim().min(1).max(32);
const categoryDefinitionSchema = z.object({
	name: categoryNameSchema,
	subcategories: z.array(z.string().trim().min(1).max(64)).max(80)
});
export type CategoryDefinition = z.infer<typeof categoryDefinitionSchema>;

export const categoryListSchema = z
	.array(categoryDefinitionSchema)
	.min(1)
	.max(100)
	.refine(list => new Set(list.map(item => item.name)).size === list.length, { message: "分類名稱不可重複" })
	.refine(list => list.every(item => new Set(item.subcategories).size === item.subcategories.length), { message: "同一分類的子分類不可重複" })
	.refine(list => systemCategories.every(name => list.some(item => item.name === name)), { message: "餐飲、轉賣、其他為必要分類" });

export const defaultCategories: CategoryDefinition[] = [
	{ name: "餐飲", subcategories: ["早餐", "午餐", "晚餐", "宵夜", "點心", "飲料"] },
	{ name: "交通", subcategories: ["公車", "捷運", "客運", "火車", "高鐵", "電動滑板車", "YouBike", "計程車", "停車", "油資", "共享單車", "共享滑板車", "共享雨傘", "共享機車"] },
	{ name: "日用", subcategories: ["日用品", "清潔用品", "個人用品", "洗衣機"] },
	{ name: "運動健身", subcategories: ["游泳池", "健身房", "運動用品", "運動課程"] },
	{ name: "繳稅", subcategories: [] },
	{ name: "電話費", subcategories: [] },
	{ name: "冷氣費", subcategories: [] },
	{ name: "訂閱", subcategories: ["軟體", "影音", "雲端服務", "會員", "AI", "音樂"] },
	{ name: "學習", subcategories: ["書籍", "課程", "學費", "文具", "報名費"] },
	{ name: "購物", subcategories: ["衣物", "電子產品", "居家用品"] },
	{ name: "轉賣", subcategories: ["進貨", "銷售", "二手出售", "運費", "手續費"] },
	{ name: "工作收入", subcategories: ["薪資", "接案", "獎金"] },
	{ name: "信用卡回饋", subcategories: ["現金回饋", "紅利"] },
	{ name: "投資", subcategories: ["持倉收益", "利息"] },
	{ name: "其他", subcategories: ["其他"] }
];

type WithCategories = { categories?: CategoryDefinition[] };
export const categoriesOf = (data: WithCategories | undefined) => data?.categories ?? defaultCategories;
export const categoryNames = (data: WithCategories | undefined) => categoriesOf(data).map(item => item.name);
export const subcategoriesOf = (data: WithCategories | undefined, category: string | undefined) => (category ? (categoriesOf(data).find(item => item.name === category)?.subcategories ?? []) : []);
export const isSystemCategory = (name: string) => (systemCategories as readonly string[]).includes(name);

export function automaticMeal(time?: string) {
	if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) return undefined;
	const hour = Number(time.slice(0, 2));
	if (hour < 5 || hour >= 21) return "宵夜";
	if (hour < 10) return "早餐";
	if (hour < 14) return "午餐";
	if (hour < 17) return "點心";
	return "晚餐";
}
export function resolveSubcategory(category: string | undefined, selection: string | undefined, time?: string, data?: WithCategories) {
	if (category === "餐飲" && selection === "auto") return automaticMeal(time);
	return subcategoriesOf(data, category).includes(selection ?? "") ? selection : undefined;
}

/** Subcategories of the default categories by name. Prefer `subcategoriesOf(data, category)`, which follows the ledger's own list. */
export const subcategories: Record<string, readonly string[]> = Object.fromEntries(defaultCategories.map(item => [item.name, item.subcategories]));
