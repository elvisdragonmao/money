import { purposeCategory } from "./categoryMigration.ts";
import { normalizeKeyword, type Category, type Rule } from "./model.ts";

export type MerchantRuleEntry = readonly [keyword: string, name: string, category: Category, subcategory?: string];
export const merchantRuleEntries: readonly MerchantRuleEntry[] = [
	["泰鮮美泰", "泰鮮美", "餐飲"],
	["一也豆乳", "一也豆乳雞", "餐飲"],
	["早安美芝", "早安美芝城", "餐飲"],
	["梁社漢排", "梁社漢排骨", "餐飲"],
	["ChatGPT", "ChatGPT", "訂閱", "AI"],
	["臺灣鐵路", "臺灣鐵路", "交通", "火車"],
	["高鐵", "台灣高鐵", "交通", "高鐵"],
	["微笑單車", "YouBike", "交通", "共享單車"],
	["客運", "客運", "交通", "客運"],
	["oloo", "oloo", "交通", "共享滑板車"],
	["連加*rain", "Raingo 雨傘", "交通", "共享雨傘"],
	["報名費", "報名費", "學習", "報名費"],
	["和雲行動服務", "iRent", "交通", "共享機車"],
	["威摩科技", "WeMo", "交通", "共享機車"],
	["GoPocke", "GoShare", "交通", "共享機車"],
	["上洋產業", "洗衣機", "日用", "洗衣機"],
	["Spotify", "Spotify", "訂閱", "音樂"],
	["Apple Music", "Apple Music", "訂閱", "音樂"],
	["拉亞漢堡－新竹交", "拉亞漢堡", "餐飲", "早餐"],
	["連加*拉亞漢堡", "拉亞漢堡", "餐飲"],
	["連加*交大-姊", "阿嬤飯桶", "餐飲"],
	["藤村屋滷味", "藤村屋滷味", "餐飲"],
	["KFC-新竹清", "KFC", "餐飲"],
	["全家便利店LI", "全家", "餐飲"],
	["全家便利商店", "全家", "餐飲"],
	["邦柏智慧", "販賣機", "餐飲", "飲料"],
	["統一超商", "7-11", "餐飲"],
	["萊爾富", "萊爾富", "餐飲"],
	["連加*開心茶事", "開心茶事", "餐飲"],
	["全美自助餐(交大)", "全美自助餐", "餐飲"],
	["連加*John", "強尼兄弟", "餐飲"],
	["連加*泰筷-陽", "泰筷", "餐飲"],
	["連加*交大-茶", "", "餐飲", "飲料"],
	["連加*泰筷-陽", "", "餐飲"],
	["連加*和食軒丼", "和食軒丼飯", "餐飲"],
	["連加*好呷雞米", "好呷雞", "餐飲"],
	["連加*奶奶的魔", "奶奶的魔法廚房", "餐飲"],
	["台灣麥當勞", "麥當勞", "餐飲"],
	["連加*SUBW", "SUBWAY", "餐飲"],
	["連加*芸知雲味", "芸知雲味", "餐飲"],
	["連加*天晟燒臘", "天晟燒臘", "餐飲"],
	["交大－茶", "", "餐飲", "飲料"],
	["連加*捲捲義大", "卷卷義大利麵", "餐飲"],
	["立晉豆花店", "立晉豆花", "餐飲"],
	["SUKIYA", "SUKIYA", "餐飲"],
	["強尼兄弟", "強尼兄弟", "餐飲"],
	["小木屋鬆餅", "小木屋鬆餅", "餐飲"],
	["歐嗑鴨肉飯", "歐嗑鴨肉飯", "餐飲"],
	["連支*果汁甜品", "果汁甜品", "餐飲", "飲料"],
	["姐妹飯桶", "阿嬤飯桶", "餐飲"],
	["連加＊哈奇客韓式炸雞", "哈奇客韓式炸雞", "餐飲"],
	["連支＊細鳳果茶－交大店", "細鳳果茶", "餐飲", "飲料"],
	["太祖魷魚羹", "太祖魷魚羹", "餐飲"],
	["肯德基", "KFC", "餐飲"],
	["家園燒臘快餐", "家園燒臘", "餐飲"],
	["異？館", "異人館", "餐飲"],
	["壽司郎", "壽司郎", "餐飲"],
	["連加＊牛柚拉麵店", "牛柚拉麵店", "餐飲"],
	["7-11", "7-11", "餐飲"]
];

export function mergeMerchantRules(existing: Rule[], entries = merchantRuleEntries) {
	const unique = new Map<string, MerchantRuleEntry>();
	for (const entry of entries) {
		const key = normalizeKeyword(entry[0]),
			prior = unique.get(key);
		unique.set(key, prior ? [prior[0], prior[1] || entry[1], entry[2], prior[3] || entry[3]] : entry);
	}
	const result = [...existing];
	let added = 0,
		updated = 0;
	for (const [key, [keyword, name, category, subcategory]] of unique) {
		const prior = result.find(rule => (rule.kind ?? "merchant") === "merchant" && normalizeKeyword(rule.keyword) === key);
		const mapped = purposeCategory(category, subcategory);
		const fixedMeal = category === "餐飲" && ["早餐", "午餐", "晚餐", "宵夜", "點心"].includes(subcategory ?? "") ? (subcategory as Rule["meal"]) : undefined;
		const rule: Rule = { id: prior?.id ?? crypto.randomUUID(), kind: "merchant", keyword, name, ...mapped, meal: fixedMeal, applySubcategory: !!mapped.subcategory };
		if (prior) {
			if ((["id", "kind", "keyword", "name", "category", "subcategory", "applySubcategory", "meal"] as const).some(field => prior[field] !== rule[field])) updated++;
		} else added++;
		const index = prior ? result.indexOf(prior) : result.length;
		const remaining = result.filter(item => (item.kind ?? "merchant") !== "merchant" || normalizeKeyword(item.keyword) !== key);
		remaining.splice(Math.min(index, remaining.length), 0, rule);
		result.splice(0, result.length, ...remaining);
	}
	return { rules: result, added, updated, imported: unique.size, duplicateRows: entries.length - unique.size };
}
