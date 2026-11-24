import { additionalSources } from "@/features/sync/sourceCatalog";
import { applyRule, type Transaction, type Workspace } from "@/data/model";

export function seed(): Workspace {
	const accounts: Workspace["accounts"] = [
		{
			id: "cathay",
			name: "國泰世華",
			type: "銀行帳戶",
			currency: "TWD",
			balance: 91240,
			tone: "green",
			source: "cathay"
		},
		{
			id: "cube",
			name: "CUBE 信用卡",
			type: "信用卡",
			currency: "TWD",
			balance: -8462,
			due: "2026-11-26",
			paymentAccount: "cathay",
			tone: "purple",
			source: "cathay"
		},
		{
			id: "line",
			name: "LINE Bank",
			type: "銀行帳戶",
			currency: "TWD",
			balance: 42580,
			tone: "green",
			source: "line"
		},
		{
			id: "ipass",
			name: "一卡通 iPASS MONEY",
			type: "電子支付",
			currency: "TWD",
			balance: 1520,
			tone: "blue",
			source: "ipass"
		},
		{
			id: "wise",
			name: "Wise 美元",
			type: "銀行帳戶",
			currency: "USD",
			balance: 486.5,
			tone: "blue",
			source: "wise"
		},
		{ id: "cash", name: "隨身現金", type: "現金", currency: "TWD", balance: 4280, tone: "amber" },
		{
			id: "position",
			name: "美元投資部位",
			type: "投資",
			currency: "USDC",
			balance: 688,
			cost: 640,
			tone: "purple"
		}
	];
	const transactions: Transaction[] = [
		{
			id: "r01",
			date: "2026-11-24",
			name: "路易莎咖啡",
			raw: "LOUISA COFFEE HSINCHU",
			account: "cube",
			amount: 125,
			kind: "expense",
			status: "pending",
			review: "category",
			category: "餐飲",
			meal: "早餐",
			posted: "2026-11-24"
		},
		{
			id: "r02",
			date: "2026-11-24",
			name: "ATM 現金提款",
			raw: "ATM 跨行提款",
			account: "line",
			amount: 3000,
			kind: "transfer",
			status: "pending",
			review: "transfer",
			peer: { account: "cash", amount: 3000, date: "2026-11-24", raw: "Hermes · 提領現金" }
		},
		{
			id: "r03",
			date: "2026-11-24",
			name: "台灣鐵路",
			raw: "APPLE PAY * TRA ONLINE TKT",
			account: "cube",
			amount: 197,
			kind: "expense",
			status: "pending",
			review: "category",
			category: "交通"
		},
		{
			id: "r04",
			date: "2026-11-23",
			name: "校園活動器材",
			raw: "校園文具商行",
			account: "cathay",
			amount: 4800,
			own: 200,
			kind: "advance",
			status: "pending",
			review: "advance",
			memo: "學校應付 4,600 元"
		},
		{
			id: "r05",
			date: "2026-11-23",
			name: "巷口麵店",
			raw: "SQ * LANE NOODLES",
			account: "cube",
			amount: 165,
			kind: "expense",
			status: "pending",
			review: "match",
			category: "餐飲",
			meal: "晚餐",
			memo: "Hermes 暫存：晚餐麵店 $165",
			posted: "2026-11-24"
		},
		{
			id: "r06",
			date: "2026-11-23",
			name: "全家便利商店",
			raw: "LINE PAY * FAMI 032886",
			account: "ipass",
			amount: 89,
			kind: "expense",
			status: "pending",
			review: "category",
			category: "日用"
		},
		{
			id: "r07",
			date: "2026-11-22",
			name: "早餐未記錄",
			account: "cash",
			amount: 0,
			kind: "expense",
			status: "pending",
			review: "meal",
			category: "餐飲",
			meal: "早餐"
		},
		{
			id: "r08",
			date: "2026-11-22",
			name: "Apple iCloud+",
			raw: "APPLE.COM/BILL",
			account: "cube",
			amount: 90,
			kind: "expense",
			status: "pending",
			review: "category",
			category: "訂閱"
		},
		{
			id: "w01",
			date: "2026-11-24",
			name: "午餐便當",
			account: "cube",
			amount: 115,
			kind: "expense",
			status: "waiting",
			category: "餐飲",
			meal: "午餐",
			memo: "Hermes 午餐",
			reserved: true
		},
		{
			id: "w02",
			date: "2026-11-23",
			name: "網路書店",
			account: "cube",
			amount: 540,
			kind: "expense",
			status: "waiting",
			category: "學習",
			memo: "Hermes 暫存 · 等待刷卡明細"
		},
		{
			id: "d01",
			date: "2026-11-22",
			name: "超商取貨",
			raw: "C2C 取貨付款",
			account: "ipass",
			amount: 380,
			kind: "expense",
			status: "done",
			review: "category",
			category: "購物"
		},
		{
			id: "d02",
			date: "2026-11-21",
			name: "工作室設計尾款",
			account: "cathay",
			amount: 32500,
			kind: "income",
			status: "done",
			review: "category",
			category: "工作收入"
		},
		{
			id: "d03",
			date: "2026-11-21",
			name: "市區公車",
			account: "ipass",
			amount: 30,
			kind: "expense",
			status: "done",
			review: "category",
			category: "交通"
		},
		{
			id: "d04",
			date: "2026-11-20",
			name: "轉入生活費",
			account: "cathay",
			amount: 8000,
			kind: "transfer",
			status: "done",
			review: "transfer",
			peer: { account: "line", amount: 8000, date: "2026-11-20" }
		},
		{
			id: "d05",
			date: "2026-11-20",
			name: "場地費代墊",
			account: "cathay",
			amount: 9600,
			kind: "advance",
			status: "done",
			review: "advance",
			memo: "校方活動場地費"
		},
		{
			id: "d06",
			date: "2026-11-21",
			name: "活動組匯款",
			account: "cathay",
			amount: 3000,
			kind: "repayment",
			status: "done",
			reference: "d05"
		}
	];
	transactions.push(
		{
			id: "settlement-nov",
			date: "2026-11-19",
			posted: "2026-11-19",
			time: "07:30",
			name: "CUBE 信用卡自動扣款",
			account: "cathay",
			amount: 8320,
			kind: "settlement",
			status: "done",
			peer: { account: "cube", amount: 8320, date: "2026-11-19" }
		},
		{
			id: "split-nov",
			date: "2026-11-18",
			time: "20:10",
			name: "小林餐費與車資互抵",
			account: "line",
			amount: 180,
			own: 300,
			kind: "split",
			status: "done",
			category: "餐飲",
			meal: "晚餐",
			counterparty: "小林",
			details: [
				{ name: "小林代付晚餐", amount: -300 },
				{ name: "我代付車票", amount: 120 }
			]
		}
	);
	transactions.push({
		id: "invoice-match-nov",
		date: "2026-11-23",
		posted: "2026-11-24",
		name: "全聯福利中心",
		raw: "PX MART 2706",
		account: "cube",
		amount: 269,
		kind: "expense",
		status: "pending",
		review: "invoice",
		category: "日用",
		invoice: {
			number: "AB-07234561",
			date: "2026-11-23",
			amount: 269,
			items: [
				{ name: "鮮奶", amount: 109 },
				{ name: "家庭用品", amount: 160 }
			]
		}
	});
	const records = [
		["01", "信用卡回饋", 462, "信用卡回饋", "income"],
		["02", "手作早餐", 95, "餐飲", "早餐"],
		["03", "外帶咖哩", 155, "餐飲", "晚餐"],
		["04", "高鐵車票", 1230, "交通"],
		["06", "房租", 6400, "日用"],
		["07", "二手相機鏡頭", 3180, "購物"],
		["08", "校園便當", 120, "餐飲", "午餐"],
		["09", "Adobe Creative Cloud", 672, "訂閱"],
		["10", "案款匯入", 12800, "工作收入", "income"],
		["11", "日式丼飯", 210, "餐飲", "晚餐"],
		["13", "工具書與講義", 980, "學習"],
		["15", "餐廳聚會", 1080, "餐飲", "晚餐"],
		["17", "旅行高鐵票", 870, "交通"],
		["18", "雲端主機", 288, "訂閱"],
		["19", "市場採買", 790, "餐飲"],
		["20", "早餐店", 80, "餐飲", "早餐"],
		["21", "午間套餐", 185, "餐飲", "午餐"],
		["22", "鹽酥雞", 140, "餐飲", "宵夜"],
		["23", "紅豆餅", 45, "餐飲", "點心"]
	] as const;
	const months = ["06", "07", "08", "09", "10", "11"];
	const factor = [0.91, 0.83, 1.22, 0.76, 1.12, 1];
	for (const [index, month] of months.entries()) {
		for (const [day, name, amount, category, tag] of records) {
			transactions.push({
				id: `hist-${month}-${day}`,
				date: `2026-${month}-${day}`,
				posted: `2026-${month}-${day}`,
				name,
				account: tag === "income" || category === "日用" ? "cathay" : "cube",
				amount: Math.round(amount * factor[index]),
				kind: tag === "income" ? "income" : "expense",
				status: "done",
				category,
				meal: tag === "income" ? undefined : tag
			});
		}
		if (month !== "11")
			transactions.push({
				id: `pay-${month}`,
				date: `2026-${month}-21`,
				name: "工作室案款",
				account: "cathay",
				amount: [21400, 17200, 32000, 21600, 28900][index],
				kind: "income",
				status: "done",
				category: "工作收入"
			});
	}
	transactions.push({
		id: "fund-friend-out",
		name: "小林午餐代墊",
		date: "2026-11-23",
		posted: "2026-11-23",
		account: "cash",
		amount: 350,
		own: 10,
		status: "done",
		kind: "advance",
		counterparty: "小林",
		flowLink: { id: "F-FRIEND01", side: "purchase" }
	});
	transactions.push({
		id: "fund-prefunded-in",
		name: "林子晴桌遊預付款",
		date: "2026-11-24",
		posted: "2026-11-24",
		account: "line",
		amount: 500,
		status: "done",
		kind: "repayment",
		counterparty: "林子晴",
		flowLink: { id: "F-PRE01", side: "receive" }
	});

	const mealSamples = [
		["2026-11-21", "早餐店", 70, "早餐"],
		["2026-11-21", "巷口乾麵", 145, "晚餐"],
		["2026-11-21", "豆花", 45, "點心"],
		["2026-11-22", "海南雞便當", 160, "午餐"],
		["2026-11-22", "咖哩飯", 195, "晚餐"]
	] as const;
	transactions.push(
		...mealSamples.map(([date, name, amount, meal], index): Transaction => ({
			id: `meal-nov-${index + 1}`,
			name,
			date,
			posted: date,
			account: "cash",
			amount,
			meal,
			category: "餐飲",
			kind: "expense",
			status: "done"
		}))
	);

	return {
		accounts,
		transactions,
		flowCases: [
			{
				id: "F-FRIEND01",
				name: "幫小林買午餐",
				kind: "advance",
				currency: "TWD",
				from: "小林",
				via: "我",
				to: "巷口便當店",
				expectedIn: 340,
				expectedOut: 350
			},
			{
				id: "F-FRIEND02",
				name: "小林幫我買晚餐",
				kind: "payable",
				currency: "TWD",
				from: "我",
				via: "小林",
				to: "小葉麵店",
				expectedIn: 185,
				expectedOut: 185,
				externalPaid: 185
			},
			{
				id: "F-PRE01",
				name: "幫林子晴買桌遊",
				kind: "prefunded",
				currency: "TWD",
				from: "林子晴",
				via: "我",
				to: "桌遊店",
				expectedIn: 500,
				expectedOut: 500
			},
			{
				id: "F-WEB01",
				name: "網站設計尾款",
				kind: "receivable",
				currency: "TWD",
				from: "青禾工作室",
				to: "我",
				expectedIn: 12500,
				expectedOut: 0
			}
		],
		sources: [
			{
				id: "cathay",
				name: "國泰世華",
				initial: "國",
				type: "銀行與信用卡",
				status: "ready",
				last: "2026-11-24 05:00",
				report: "銀行明細、信用卡明細",
				tone: "green"
			},
			{
				id: "line",
				name: "LINE Bank",
				initial: "L",
				type: "銀行帳戶",
				status: "ready",
				last: "2026-11-24 05:00",
				report: "存款往來明細",
				tone: "green"
			},
			{
				id: "ipass",
				name: "一卡通 iPASS MONEY",
				initial: "i",
				type: "電子支付",
				status: "ready",
				last: "2026-11-24 05:00",
				report: "錢包交易明細",
				tone: "blue"
			},
			{
				id: "wise",
				name: "Wise",
				initial: "W",
				type: "多幣別帳戶",
				status: "auth",
				last: "2026-11-23 05:00",
				report: "交易活動明細",
				tone: "amber"
			},
			{
				id: "csv",
				name: "CSV 匯入",
				initial: "C",
				type: "手動匯入",
				status: "manual",
				report: "date、name、amount、account",
				tone: "grey"
			},
			...additionalSources
		],
		runs: [
			{
				id: "run1",
				date: "2026-11-24 05:00",
				source: "排程同步",
				trigger: "scheduled",
				result: "部分完成",
				count: 8,
				checks: [
					{ sourceId: "cathay", name: "國泰世華", status: "done" },
					{ sourceId: "line", name: "LINE Bank", status: "done" },
					{ sourceId: "ipass", name: "一卡通 iPASS MONEY", status: "done" },
					{ sourceId: "wise", name: "Wise", status: "error", detail: "需重新授權" }
				]
			},
			{
				id: "run2",
				date: "2026-11-23 05:00",
				source: "排程同步",
				trigger: "scheduled",
				result: "完成",
				count: 6,
				checks: [
					{ sourceId: "cathay", name: "國泰世華", status: "done" },
					{ sourceId: "line", name: "LINE Bank", status: "done" },
					{ sourceId: "ipass", name: "一卡通 iPASS MONEY", status: "done" },
					{ sourceId: "wise", name: "Wise", status: "done" }
				]
			},
			{ id: "run3", date: "2026-11-22 16:20", source: "CSV 匯入", result: "完成", count: 3 }
		],
		rules: [
			{ id: "rule-1", keyword: "LOUISA", name: "路易莎咖啡", category: "餐飲" },
			{ id: "rule-2", keyword: "TRA ONLINE", name: "台灣鐵路", category: "交通" }
		],
		schedule: { enabled: true, time: "05:00" }
	};
}

export function simulateSync(data: Workspace, sourceId?: string): { data: Workspace; imported: number } {
	const active = data.sources.filter(
		source => source.status === "ready" && (!sourceId || source.id === sourceId)
	);
	if (!active.length) return { data, imported: 0 };
	const timestamp = new Intl.DateTimeFormat("sv-SE", {
		timeZone: "Asia/Taipei",
		dateStyle: "short",
		timeStyle: "short"
	}).format(new Date());
	const hasCathay = active.some(source => source.id === "cathay");
	let imported = 0;
	let postedTotal = 0;
	const rowIds: string[] = [];
	const transactions = data.transactions.map(row => {
		if (hasCathay && row.id === "w01" && row.status === "waiting" && row.account === "cube") {
			imported++;
			rowIds.push(row.id);
			postedTotal += row.amount;
			return {
				...row,
				status: "pending",
				review: "match",
				raw: "LUNCH BENTO POS",
				posted: "2026-11-24"
			} as const;
		}
		return row;
	});
	if (hasCathay && !transactions.some(row => row.id === "synced-cube-01")) {
		imported++;
		rowIds.push("synced-cube-01");
		postedTotal += 85;
		transactions.push(
			applyRule(
				{
					id: "synced-cube-01",
					date: "2026-11-24",
					posted: "2026-11-24",
					name: "路易莎咖啡",
					raw: "LOUISA HSINCHU NORTH",
					account: "cube",
					amount: 85,
					kind: "expense",
					status: "pending",
					category: "餐飲",
					review: "category"
				},
				data.rules
			)
		);
	}
	return {
		imported,
		data: {
			...data,
			accounts: data.accounts.map(account =>
				account.id === "cube" ? { ...account, balance: account.balance - postedTotal } : account
			),
			transactions,
			sources: data.sources.map(source =>
				active.includes(source) ? { ...source, last: timestamp } : source
			),
			runs: [
				{
					id: crypto.randomUUID(),
					date: timestamp,
					source: sourceId ? active[0].name : "手動同步",
					result: !sourceId && data.sources.some(source => source.status === "auth") ? "部分完成" : "完成",
					count: imported,
					rowIds,
					sourceId,
					trigger: "manual",
					checks: data.sources
						.filter(source => source.status !== "manual" && (!sourceId || source.id === sourceId))
						.map(source => ({
							sourceId: source.id,
							name: source.name,
							status: source.status === "ready" ? "done" : source.status === "auth" ? "error" : "skipped",
							detail:
								source.status === "auth" ? "需重新授權" : source.status !== "ready" ? "尚未連線" : undefined
						}))
				},
				...data.runs
			]
		}
	};
}
