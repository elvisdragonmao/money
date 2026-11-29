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
	{
		name: "餐飲",
		subcategories: ["外食", "飲料", "點心零食", "食材"]
	},
	{
		name: "居住與水電",
		subcategories: ["房租", "宿舍費", "水費", "電費", "瓦斯", "冷氣費", "管理費"]
	},
	{
		name: "居家用品與家務",
		subcategories: ["日用品", "清潔用品", "洗衣", "家具", "家電", "居家維修"]
	},
	{
		name: "衣著與個人照護",
		subcategories: ["衣物", "鞋襪", "包袋配件", "個人用品", "保養理容"]
	},
	{
		name: "交通",
		subcategories: ["公車", "捷運", "客運", "火車", "高鐵", "電動滑板車", "計程車", "停車", "油資", "共享單車", "共享滑板車", "共享雨傘", "共享機車", "維修保養"]
	},
	{
		name: "通訊",
		subcategories: ["電話費", "網路費", "通訊設備"]
	},
	{
		name: "數位產品與服務",
		subcategories: ["電子產品", "電子零件", "軟體", "AI", "雲端服務", "網域", "音樂", "影音", "會員"]
	},
	{
		name: "學習與研究",
		subcategories: ["書籍", "課程", "學費", "文具", "報名費", "考試檢定"]
	},
	{
		name: "醫療保健",
		subcategories: ["掛號費", "藥費", "診療", "牙科", "檢查", "保健用品"]
	},
	{
		name: "休閒、運動與文化",
		subcategories: ["報名費", "電影展演", "門票", "遊戲", "興趣用品", "奇怪的東西", "游泳池", "健身房", "運動用品", "運動課程", "旅遊", "住宿"]
	},
	{
		name: "保險與金融服務",
		subcategories: ["商業保險", "匯款手續費", "帳戶服務費", "信用卡年費"]
	},
	{
		name: "稅捐與法定負擔",
		subcategories: ["所得稅", "其他稅款", "社會保險", "罰鍰"]
	},
	{
		name: "人情與捐贈",
		subcategories: ["禮金", "贈與", "捐款", "扶養支持"]
	},
	{
		name: "轉賣",
		subcategories: ["進貨", "銷售", "二手出售", "運費", "手續費"]
	},
	{
		name: "收入",
		subcategories: ["薪資", "接案", "獎金", "獎學金", "生活費", "補助"]
	},
	{
		name: "回饋收入",
		subcategories: ["現金回饋", "紅利"]
	},
	{
		name: "投資收益",
		subcategories: ["持倉收益", "利息"]
	},
	{
		name: "其他",
		subcategories: ["其他"]
	}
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
	return subcategoriesOf(data, category).includes(selection ?? "") ? selection : undefined;
}
