export const subcategories: Record<string, readonly string[]> = {
	餐飲: ["早餐", "午餐", "晚餐", "宵夜", "點心", "飲料"],
	交通: ["公車", "捷運", "客運", "火車", "高鐵", "電動滑板車", "YouBike", "計程車", "停車", "油資", "共享單車", "共享滑板車", "共享雨傘", "共享機車"],
	日用: ["日用品", "清潔用品", "個人用品", "洗衣機"],
	繳稅: [],
	電話費: [],
	冷氣費: [],
	訂閱: ["軟體", "影音", "雲端服務", "會員", "AI", "音樂"],
	學習: ["書籍", "課程", "學費", "文具", "報名費"],
	購物: ["衣物", "電子產品", "居家用品"],
	轉賣: ["進貨", "銷售", "二手出售", "運費", "手續費"],
	工作收入: ["薪資", "接案", "獎金"],
	信用卡回饋: ["現金回饋", "紅利"],
	投資: ["持倉收益", "利息"],
	其他: ["其他"]
};

export function automaticMeal(time?: string) {
	if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) return undefined;
	const hour = Number(time.slice(0, 2));
	if (hour < 5 || hour >= 21) return "宵夜";
	if (hour < 10) return "早餐";
	if (hour < 14) return "午餐";
	if (hour < 17) return "點心";
	return "晚餐";
}
export function resolveSubcategory(category: string | undefined, selection: string | undefined, time?: string) {
	if (category === "餐飲" && selection === "auto") return automaticMeal(time);
	return category && subcategories[category]?.includes(selection ?? "") ? selection : undefined;
}
