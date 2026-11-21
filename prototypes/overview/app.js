"use strict";

const TODAY = "2026-11-20";
const SYNC_DATE = "2026-11-21";
const START_OF_MEAL_DATA = "2026-10-01";
const GOAL = 1000000;
const STORAGE_KEY = "em-overview-prototype-v1";
const MEALS = ["早餐", "午餐", "晚餐", "宵夜"];
const CATEGORIES = ["餐飲", "交通", "生活", "訂閱", "其他"];
const NAV = {
	overview: { label: "財務總覽", short: "總覽", icon: "⊞" },
	review: { label: "待核對", short: "待核對", icon: "◫" },
	transactions: { label: "交易紀錄", short: "交易", icon: "▤" }
};

const BASE_LEDGER = [
	["project-1", 3, 14, "接案尾款", "台幣帳戶", "工作", 16500, "income"],
	["project-2", 14, 13, "活動設計案", "台幣帳戶", "工作", 8200, "income"],
	["project-3", 18, 15, "網站維護", "台幣帳戶", "工作", 8400, "income"],
	["project-4", 20, 10, "設計工作小額款", "台幣帳戶", "工作", 2300, "income"],
	["reward", 19, 9, "信用卡現金回饋", "台幣帳戶", "信用卡回饋", 286, "income"],
	["subscription", 5, 1, "設計工具月費", "日常信用卡", "訂閱", -630, "expense", "", "2026-11-07"],
	["helmet", 7, 18, "安全帽", "台幣帳戶", "生活", -1260, "expense"],
	["train", 12, 16, "高鐵車票", "日常信用卡", "交通", -580, "expense", "", "2026-11-14"],
	["stationery", 16, 12, "筆記用品", "日常信用卡", "生活", -420, "expense", "", "2026-11-18"],
	["transport", 19, 8, "交通卡加值", "台幣帳戶", "交通", -500, "expense"],
	["card-payment", 13, 9, "信用卡帳單扣款", "台幣帳戶", "帳單扣款", -7400, "settlement"],
	["advance", 18, 9, "校園活動器材代墊", "台幣帳戶", "代墊", -12200, "advance"],
	["reimbursement", 19, 15, "活動組匯款", "台幣帳戶", "代墊回收", 5000, "reimbursement"],
	["merchant", 19, 18, "FAMI*XH035", "日常信用卡", "待分類", -320, "unknown", "", "2026-11-20"],
	["transfer-out", 20, 9, "ATM 現金提款", "台幣帳戶", "待配對", -3000, "transferCandidate"],
	["transfer-in", 20, 9, "手上現金增加", "手上現金", "待配對", 3000, "transferCandidate"],
	["card-desk", 20, 11, "桌面配件", "日常信用卡", "生活", -1280, "expense", "", ""]
];

const FOOD = {
	1: [65, 120, 190],
	2: [55, 110, 150],
	3: [75, 145, 170],
	4: [58, 130, 165],
	5: [75, 130, 120],
	6: [60, 175, 210],
	7: [95, 140, 160],
	8: [85, 150, 235],
	9: [68, 115, 145],
	10: [60, 125, 180],
	11: [70, 120, 168],
	12: [65, 152, 165],
	13: [85, 125, 255],
	14: [70, 135, 228],
	15: [92, 105, 160],
	16: [65, 120, 155],
	17: [80, 128, 210, 65],
	18: [75, 0, 200],
	19: [70, 108, 0],
	20: [60, 135, 0]
};

const CASH_ACCOUNTS = [
	{ name: "台幣帳戶", currency: "TWD", balance: 163420, rate: 1 },
	{ name: "數位銀行存款", currency: "TWD", balance: 24860, rate: 1 },
	{ name: "手上現金", currency: "TWD", balance: 6200, rate: 1 },
	{ name: "美元帳戶", currency: "USD", balance: 340, rate: 31.8 },
	{ name: "支付錢包", currency: "CNY", balance: 255, rate: 4.4 }
];

const INVESTMENTS = [
	{ name: "Polymarket 部位", currency: "USDC", balance: 1677.36, rate: 31.8, cost: 50000 },
	{ name: "加密資產", currency: "USDC", balance: 350, rate: 31.8, cost: 10400 }
];

const seed = () => ({
	merchant: null,
	rules: [],
	transfer: false,
	reimbursements: [],
	skippedMeals: [],
	notes: [{ id: "dinner-note", date: TODAY, text: "晚餐 185，刷日常信用卡", amount: 185, matched: false }],
	synced: false,
	added: []
});

function load() {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		return saved ? { ...seed(), ...JSON.parse(saved) } : seed();
	} catch {
		return seed();
	}
}

let state = load();
let range = presetRange("month");
let rangeOpen = false;
let rangeEditor = "custom";
let reviewFilter = "open";
let sort = { key: "date", direction: "descending" };
let accountFilter = "";
let categoryFilter = "";
let paymentFilter = "";
let transactionPage = 1;
let paymentView = "channel";
let assetSpan = "month";
let activeTransaction = "";
let activeTree = { expense: "", income: "" };
let utility = "";
const openDetails = new Map();
let selectedBucket = null;
let transactionFilter = "all";
let searchQuery = "";
let toastTimer = 0;

const content = document.getElementById("content");
const toast = document.getElementById("toast");
const formatNumber = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
const fmt = value => formatNumber.format(value);
const money = value => (value < 0 ? `−NT$${fmt(-value)}` : `NT$${fmt(value)}`);
const signMoney = value => (value > 0 ? `+${money(value)}` : money(value));
const escapeHtml = value =>
	String(value).replace(
		/[&<>"']/g,
		char =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;"
			})[char]
	);
const dateOf = day => `2026-11-${String(day).padStart(2, "0")}`;
const shortDate = date => (date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : "—");
const sum = rows => rows.reduce((total, entry) => total + entry.amount, 0);
const costOf = rows => -sum(rows.filter(entry => entry.type === "expense" && entry.status === "posted"));
const incomeOf = rows => sum(rows.filter(entry => entry.type === "income" && entry.status === "posted"));
const median = values => {
	if (!values.length) return null;
	const sorted = [...values].sort((first, second) => first - second);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function save() {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {}
}

function ledger() {
	const entries = BASE_LEDGER.map(([id, day, hour, name, account, category, amount, type, meal, posted]) => {
		const isCard = account.includes("信用卡");
		const entry = {
			id,
			memo: id === "merchant" ? "LINE PAY * FAMI*XH035" : name,
			date: dateOf(day),
			hour,
			name,
			account,
			category,
			amount,
			type,
			meal,
			status: id === "card-desk" && !state.synced ? "pending" : "posted",
			postDate: id === "card-desk" && state.synced ? SYNC_DATE : isCard ? posted : dateOf(day),
			updatesCardBalance: id === "card-desk"
		};
		if (id === "merchant" && state.merchant) {
			entry.name = state.merchant.name;
			entry.category = state.merchant.category;
			entry.type = "expense";
			entry.meal = state.merchant.meal;
			entry.manualPayment = state.merchant.payment;
		}
		if (entry.type === "transferCandidate" && state.transfer) {
			entry.type = "transfer";
			entry.category = "內部互轉";
		}
		return entry;
	});

	for (const [month, days] of [
		["2026-10", 31],
		["2026-11", 20]
	]) {
		for (let day = 1; day <= days; day++) {
			const values = FOOD[((day - 1) % 20) + 1];
			values.forEach((price, index) => {
				// October includes a complete set of example days and one missing meal.
				if ((!price && month === "2026-11") || (month === "2026-10" && day === 15 && index === 1)) return;
				const date = `${month}-${String(day).padStart(2, "0")}`;
				const isCard = index > 0 && day % 3 === 1;
				const checkout = isCard && day % 2 ? "LINE PAY" : index !== 0 && !isCard && day % 3 === 2 ? "JKOPAY" : "";
				const names = [
					["晨間早餐店", "日光飯糰", "晨間早餐店"],
					["校園餐館", "向陽食堂", "橋邊麵店"],
					["巷口食堂", "山禾便當", "河畔拉麵"],
					["深夜小吃", "深夜小吃", "巷口滷味"]
				];
				const name = names[index][day % 3];
				entries.push({
					id: `meal-${month}-${day}-${index}`,
					date,
					hour: [8, 12, 18, 22][index],
					name,
					memo: [checkout, name].filter(Boolean).join(" * "),
					account: isCard ? "日常信用卡" : index === 0 ? "手上現金" : "台幣帳戶",
					category: "餐飲",
					amount: -(price || 145),
					type: "expense",
					meal: MEALS[index],
					status: "posted",
					postDate: isCard ? dateOffset(date, 2) : date
				});
			});
		}
	}
	entries.push(
		{ id: "oct-work", date: "2026-10-09", hour: 14, name: "網站設計尾款", account: "台幣帳戶", category: "工作", amount: 24300, type: "income", status: "posted", postDate: "2026-10-09" },
		{ id: "oct-travel", date: "2026-10-17", hour: 9, name: "台灣高鐵", account: "日常信用卡", category: "交通", amount: -990, type: "expense", status: "posted", postDate: "2026-10-18" },
		{ id: "oct-reward", date: "2026-10-26", hour: 10, name: "信用卡現金回饋", account: "台幣帳戶", category: "信用卡回饋", amount: 199, type: "income", status: "posted", postDate: "2026-10-26" }
	);

	state.reimbursements.forEach((amount, index) =>
		entries.push({
			id: `recovered-${index}`,
			date: TODAY,
			hour: 16,
			name: "校方報銷入帳",
			account: "台幣帳戶",
			category: "代墊回收",
			amount,
			type: "reimbursement",
			status: "posted",
			postDate: TODAY
		})
	);

	state.notes
		.filter(note => !note.matched)
		.forEach(note =>
			entries.push({
				id: note.id,
				date: note.date,
				hour: 18,
				name: note.text,
				account: "Hermes",
				amount: -note.amount,
				category: "待銀行明細",
				type: "note",
				status: "pending"
			})
		);

	if (state.synced) {
		if (state.ruleSampleAdded) {
			const receipt = {
				id: "rule-example",
				date: TODAY,
				hour: 13,
				memo: "LINE PAY * FAMI*新竹門市",
				name: "LINE PAY * FAMI*新竹門市",
				account: "日常信用卡",
				category: "待分類",
				amount: -96,
				type: "unknown",
				status: "posted",
				postDate: SYNC_DATE,
				updatesCardBalance: true
			};
			if (state.ruleReceipt) {
				const classification = state.ruleReceipt;
				Object.assign(receipt, { name: classification.name, category: classification.category, meal: classification.meal || "", type: "expense", manualPayment: classification.payment });
			}
			entries.push(receipt);
		}
		const matched = state.notes.find(note => note.id === "dinner-note").matched;
		entries.push({
			id: "late-dinner",
			date: TODAY,
			hour: 18,
			name: "巷口食堂",
			account: "日常信用卡",
			amount: -185,
			category: matched ? "餐飲" : "待配對",
			meal: matched ? "晚餐" : undefined,
			type: matched ? "expense" : "matchCandidate",
			status: "posted",
			postDate: SYNC_DATE,
			updatesCardBalance: true
		});
	}

	return entries
		.concat(state.added)
		.map(entry => ({ ...entry, payment: paymentFor(entry) }))
		.sort((a, b) => b.date.localeCompare(a.date) || b.hour - a.hour);
}

function cashEffect(entry) {
	return entry.status === "posted" && !entry.account.includes("信用卡") && ["income", "expense", "settlement", "advance", "reimbursement"].includes(entry.type);
}

function totals(entries = ledger()) {
	const addedCash = sum(state.added.filter(cashEffect));
	const recovered = state.reimbursements.reduce((total, amount) => total + amount, 0);
	const cash = CASH_ACCOUNTS.reduce((total, item) => total + Math.round(item.balance * item.rate), 0) + addedCash + recovered;
	const investment = INVESTMENTS.reduce((total, item) => total + Math.round(item.balance * item.rate), 0);
	const gains = investment - INVESTMENTS.reduce((total, item) => total + item.cost, 0);
	const remaining = 7200 - recovered;
	const cardUpdates = entries.filter(entry => entry.updatesCardBalance);
	const payable = 9604 - sum(cardUpdates.filter(entry => entry.status === "posted"));
	const reserved = -sum(cardUpdates.filter(entry => entry.status === "pending"));
	return { cash, investment, gains, remaining, payable, reserved, recovered, available: cash - payable - reserved, net: cash + investment + remaining - payable };
}

function currentView() {
	const page = location.hash.slice(1).split("/")[0];
	return Object.hasOwn(NAV, page) ? page : "overview";
}

const DAY_MS = 86400000;
const toDay = date => new Date(date).getTime();
const duration = (first, last) => Math.round((toDay(last) - toDay(first)) / DAY_MS) + 1;
const money0 = value => money(Math.round(value));
const palette = ["#477454", "#bd7651", "#8a9952", "#6d7eaa", "#ad6d86", "#898667", "#527f7e", "#9e695c"];
const channelChoices = ["自動辨識", "信用卡", "LINE Pay", "街口支付", "iPass Money", "PayPal", "現金", "銀行轉帳"];
const accountNames = {
	台幣帳戶: "國泰世華 · 台幣活存",
	數位銀行存款: "LINE Bank · 台幣活存",
	日常信用卡: "中國信託 · 日常信用卡",
	手上現金: "手上現金",
	Hermes: "Hermes"
};
const displayAccount = value => accountNames[value] || value;
const builtInPayments = [
	{ id: "linepay", keyword: "LINE PAY", label: "LINE Pay" },
	{ id: "jkpay", keyword: "JKOPAY", label: "街口支付" },
	{ id: "ipass", keyword: "IPASS MONEY", label: "iPass Money" },
	{ id: "paypal", keyword: "PAYPAL", label: "PayPal" }
];

function dateOffset(date, days) {
	return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}

function monthRange(month) {
	const [year, number] = month.split("-").map(Number);
	const end = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
	return { mode: "month", start: month + "-01", end };
}

function presetRange(mode, anchor = TODAY) {
	if (mode === "day") return { mode, start: anchor, end: anchor };
	if (mode === "week") {
		const day = new Date(anchor).getUTCDay();
		const start = dateOffset(anchor, -((day + 6) % 7));
		return { mode, start, end: dateOffset(start, 6) };
	}
	return monthRange(anchor.slice(0, 7));
}

function shiftRange(direction) {
	if (range.mode === "month") {
		const [year, month] = range.start.split("-").map(Number);
		const next = new Date(Date.UTC(year, month - 1 + direction, 1)).toISOString().slice(0, 7);
		return monthRange(next);
	}
	const days = duration(range.start, range.end) * direction;
	return { mode: range.mode, start: dateOffset(range.start, days), end: dateOffset(range.end, days) };
}

function rangeLabel(r = range) {
	const [year, month] = r.start.split("-");
	if (r.mode === "month") return `${year} 年 ${Number(month)} 月`;
	if (r.start === r.end) return `${year}/${shortDate(r.start)}`;
	return `${year}/${shortDate(r.start)} – ${r.end.startsWith(year) ? shortDate(r.end) : r.end.replaceAll("-", "/")}`;
}

function within(date, r = range) {
	return date >= r.start && date <= r.end;
}

function periodRows(rows) {
	return rows.filter(entry => within(entry.date));
}

function findRule(kind, memo) {
	const normalized = memo.toLocaleLowerCase();
	const ordered = [...state.rules].reverse();
	return ordered.find(rule => rule.kind === kind && normalized.includes(rule.keyword.toLocaleLowerCase()));
}

function paymentFor(entry, useManual = true) {
	const memo = String(entry.memo || entry.name);
	const source = displayAccount(entry.account);
	if (entry.type === "note") return { channel: "待辨識", source: "待銀行明細" };
	const direct = entry.account.includes("信用卡") ? "信用卡" : entry.account === "手上現金" ? "現金" : "銀行轉帳";
	const rule = findRule("payment", memo) || builtInPayments.find(item => memo.toUpperCase().includes(item.keyword));
	const manual = useManual && entry.manualPayment !== "自動辨識" ? entry.manualPayment : "";
	return { channel: manual || rule?.label || direct, source, keyword: rule?.keyword || "" };
}

function compatibilityRules() {
	if (state.merchant?.alias && !state.rules.some(rule => rule.kind === "merchant") && !state.rulesMigrated) {
		state.rules.push({ id: "original-merchant", kind: "merchant", keyword: "FAMI", label: state.merchant.name, category: state.merchant.category, meal: state.merchant.meal });
	}
	state.rulesMigrated = true;
}

function mealGroups(rows) {
	const groups = new Map();
	for (const entry of rows) {
		if (!entry.meal || entry.status !== "posted" || entry.type !== "expense") continue;
		const key = `${entry.date}:${entry.meal}`;
		groups.set(key, (groups.get(key) || 0) - entry.amount);
	}
	return groups;
}

function missingMeals(rows, r = range) {
	const groups = mealGroups(rows);
	const missing = [];
	const first = r.start > START_OF_MEAL_DATA ? r.start : START_OF_MEAL_DATA;
	for (let day = r.end < TODAY ? r.end : TODAY; day >= first; day = dateOffset(day, -1)) {
		for (const meal of MEALS.slice(0, 3)) {
			const key = `${day}:${meal}`;
			if (!groups.has(key) && !state.skippedMeals.includes(key)) missing.push({ date: day, meal, key });
		}
	}
	return missing;
}

function reviewItems(entries, value, r = range) {
	const items = [];
	for (const entry of entries.filter(entry => ["merchant", "rule-example"].includes(entry.id))) {
		items.push({ id: `verify-${entry.id}`, kind: "merchant", status: entry.type === "unknown" ? "audit" : "done", date: entry.date, title: "商家與付款辨識", amount: entry.amount, entry });
	}
	const transfer = entries.find(entry => entry.id === "transfer-out");
	items.push({ id: "transfer", kind: "transfer", status: state.transfer ? "done" : "audit", date: transfer.date, title: "確認現金提款配對", amount: -transfer.amount });
	items.push({ id: "advance", kind: "advance", status: value.remaining ? "todo" : "done", date: "2026-11-18", title: "校園活動器材代墊", amount: value.remaining });
	const dinner = entries.find(entry => entry.id === "late-dinner");
	if (dinner) items.push({ id: "match", kind: "match", status: dinner.type === "expense" ? "done" : "audit", date: dinner.date, title: "Hermes 晚餐與刷卡配對", amount: dinner.amount });
	for (const entry of entries.filter(entry => entry.status === "pending" && !(dinner && entry.id === "dinner-note"))) {
		items.push({ id: `waiting-${entry.id}`, kind: "pending", status: "waiting", date: entry.date, title: entry.name, amount: entry.amount, entry });
	}
	const postedCard = entries.find(entry => entry.id === "card-desk" && entry.status === "posted");
	if (postedCard) items.push({ id: "posted-desk", kind: "posted", status: "done", date: postedCard.date, title: postedCard.name, amount: postedCard.amount, entry: postedCard });
	for (const meal of missingMeals(entries, r)) {
		items.push({ id: meal.key, kind: "meal", status: "missing", date: meal.date, title: `${meal.meal}缺少紀錄`, meal: meal.meal });
	}
	for (const key of [...state.skippedMeals, ...state.added.filter(item => item.meal).map(item => `${item.date}:${item.meal}`)]) {
		const [date, meal] = key.split(":");
		items.push({ id: key, kind: "meal", status: "done", date, title: `${meal}紀錄已處理`, meal });
	}
	return items.filter(item => within(item.date, r));
}

const reviewLabels = { todo: "待處理", audit: "待審核", done: "已處理", missing: "缺少餐次", waiting: "等待入帳" };
const reviewUnits = { missing: "餐" };
const countItems = (items, status) => items.filter(item => item.status === status).length;

function button(label, action, extra = "", kind = "button") {
	return `<button type="button" class="${kind}" data-action="${action}" ${extra}>${label}</button>`;
}

function heading(title, subtitle, controls = "") {
	return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${controls}</div>`;
}

function rangePicker() {
	const navigationLabels = { day: ["前一天", "後一天"], week: ["上一週", "下一週"], month: ["上個月", "下個月"], custom: ["上一個同長度期間", "下一個同長度期間"] };
	const [prev, next] = navigationLabels[range.mode];
	const [year, selectedMonth] = range.start.split("-");
	const trigger = `<div class="range-control" role="group" aria-label="選擇時間範圍">
		${button("‹", "range-step", `data-id="-1" aria-label="${prev}" title="${prev}"`, "range-arrow")}
		${button(`<span aria-hidden="true">▦</span> ${rangeLabel()} <span aria-hidden="true">⌄</span>`, "range-toggle", `aria-expanded="${rangeOpen}" aria-controls="range-panel"`, "range-trigger")}
		${button("›", "range-step", `data-id="1" aria-label="${next}" title="${next}"`, "range-arrow")}
	</div>`;
	return `<div class="range-picker">${trigger}
		<section id="range-panel" class="card range-panel" aria-label="時間範圍" ${rangeOpen ? "" : "hidden"}>
			<div class="range-presets" aria-label="快速選擇">${[
				["day", "今天"],
				["week", "本週"],
				["month", "本月"]
			]
				.map(([key, label]) => button(label, "range-preset", `data-id="${key}"`))
				.join("")}</div>
			<div class="segmented" role="group" aria-label="選擇方式">${[
				["custom", "自訂日期"],
				["month", "按月選擇"]
			]
				.map(([key, label]) => button(label, "range-mode", `data-id="${key}" aria-pressed="${rangeEditor === key}"`, ""))
				.join("")}</div>
			<form data-form="range" class="range-fields">
				${
					rangeEditor === "month"
						? `<label>年份<input type="number" name="year" required value="${year}" min="2000" max="2099" step="1"></label>
						<label>月份<select name="month">${optionPairs(
							Array.from({ length: 12 }, (_, index) => [String(index + 1).padStart(2, "0"), `${index + 1} 月`]),
							selectedMonth
						)}</select></label>`
						: `<label>開始日期<input type="date" name="start" required value="${range.start}" min="2000-01-01" max="2099-12-31"></label>
						<label>結束日期<input type="date" name="end" required value="${range.end}" min="2000-01-01" max="2099-12-31"></label>`
				}
				<button class="button button-primary" type="submit">套用</button>
			</form>
		</section>
	</div>`;
}

function bucketItems(rows) {
	const start = range.start < START_OF_MEAL_DATA ? START_OF_MEAL_DATA : range.start;
	const end = range.end > TODAY ? TODAY : range.end;
	if (start > end) return [];
	const days = duration(start, end);
	if (days === 1) {
		return [0, 6, 12, 18].map(hour => ({ label: `${String(hour).padStart(2, "0")} 時`, rows: rows.filter(row => row.hour >= hour && row.hour < hour + 6) }));
	}
	const step = Math.ceil(days / (range.mode === "week" ? 7 : 5));
	return Array.from({ length: Math.ceil(days / step) }, (_, index) => {
		const first = dateOffset(start, index * step);
		const last = dateOffset(first, Math.min(step - 1, days - index * step - 1));
		return { label: first === last ? shortDate(first) : `${shortDate(first)}–${shortDate(last)}`, rows: rows.filter(row => within(row.date, { start: first, end: last })) };
	});
}

function plotCard(rows) {
	const flow = sum(rows.filter(cashEffect));
	const data = bucketItems(rows).map(item => ({ label: item.label, income: incomeOf(item.rows), expense: costOf(item.rows), flow: sum(item.rows.filter(cashEffect)) }));
	const max = Math.max(1, ...data.flatMap(item => [item.income, item.expense, item.flow]));
	const min = Math.min(0, ...data.map(item => item.flow));
	const unit = max - min < 500 ? 100 : max - min < 5000 ? 500 : max - min < 20000 ? 2000 : 5000;
	const upper = Math.ceil(max / unit) * unit;
	const lower = Math.floor(min / unit) * unit;
	const y = value => ((upper - value) / (upper - lower)) * 100;
	const zero = y(0);
	const points = data.map((item, index) => `${((index + 0.5) * 100) / data.length},${y(item.flow)}`).join(" ");
	const selected = data[selectedBucket];
	const ticks = [...new Set([upper, min < 0 ? 0 : Math.round(upper / 2), lower])];
	return `<figure class="card plot-card trend-card">
		<div class="card-head"><div><h2>收支趨勢</h2><p>${rangeLabel()}${range.start <= TODAY && range.end > TODAY ? ` · 資料截至 ${shortDate(TODAY)}` : ""} · 新臺幣</p></div></div>
		<dl class="balance-metrics">
			<div><dt>實際收入</dt><dd class="positive">${money(incomeOf(rows))}</dd></div>
			<div><dt>實際支出</dt><dd>${money(costOf(rows))}</dd></div>
			<div><dt>現金淨流</dt><dd class="${flow < 0 ? "negative" : "positive"}">${signMoney(flow)}</dd></div>
		</dl>
		${
			data.length
				? `<div class="trend">
			<div class="trend-axis" aria-hidden="true">${ticks.map(value => `<span style="--y:${y(value)}%">${fmt(value)}</span>`).join("")}</div>
			<div class="trend-area">
				<div class="trend-rules" aria-hidden="true">${ticks.map(value => `<i style="--y:${y(value)}%"></i>`).join("")}</div>
				<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>
				<div class="trend-bars" style="--count:${data.length}">${data
					.map(
						(item, index) => `
					<button type="button" class="trend-bucket" data-action="bucket" data-id="${index}" aria-pressed="${selectedBucket === index}"
						aria-label="${item.label}，收入 ${money(item.income)}，支出 ${money(item.expense)}，現金淨流 ${signMoney(item.flow)}">
						<span class="trend-bar trend-income" style="--y:${y(item.income)}%;--height:${zero - y(item.income)}%"></span>
						<span class="trend-bar trend-expense" style="--y:${y(item.expense)}%;--height:${zero - y(item.expense)}%"></span>
						<span class="trend-label" aria-hidden="true">${item.label}</span>
					</button>`
					)
					.join("")}</div>
			</div>
		</div>`
				: '<p class="empty">這段期間沒有示範交易紀錄。</p>'
		}
		<figcaption class="plot-caption" aria-live="polite"><span><i class="bar-in"></i>收入</span><span><i class="bar-out"></i>支出</span><span><i class="legend-flow"></i>現金淨流</span>
			${selected ? `<strong>${selected.label} · 收入 ${money(selected.income)} · 支出 ${money(selected.expense)} · 淨流 ${signMoney(selected.flow)}</strong>` : ""}</figcaption>
		<details class="metric-help"><summary>統計口徑</summary><p>收入和支出按交易日計入已分類項目。現金淨流是實際收付，包含卡款扣款、代墊與回收。本人互轉的兩端互抵。</p></details>
	</figure>`;
}

function grouped(entries, labelFor, amountFor) {
	const groups = new Map();
	for (const entry of entries) {
		const name = labelFor(entry);
		const group = groups.get(name) || { name, amount: 0, entries: [] };
		group.amount += amountFor(entry);
		group.entries.push(entry);
		groups.set(name, group);
	}
	return [...groups.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "zh-TW"));
}

function treeLayout(items, x = 0, y = 0, width = 100, height = 100) {
	if (items.length === 1) return [{ ...items[0], x, y, width, height }];
	const sumAmount = items.reduce((total, item) => total + item.amount, 0);
	let division = 1;
	let first = items[0].amount;
	while (division < items.length - 1 && first + items[division].amount / 2 < sumAmount / 2) {
		first += items[division].amount;
		division++;
	}
	const fraction = first / sumAmount;
	if (width >= height) {
		const split = width * fraction;
		return [...treeLayout(items.slice(0, division), x, y, split, height), ...treeLayout(items.slice(division), x + split, y, width - split, height)];
	}
	const split = height * fraction;
	return [...treeLayout(items.slice(0, division), x, y, width, split), ...treeLayout(items.slice(division), x, y + split, width, height - split)];
}

function tilePosition(tile) {
	return `left:${tile.x}%;top:${tile.y}%;width:${tile.width}%;height:${tile.height}%`;
}

function treemap(title, entries, kind) {
	const value = entry => Math.abs(entry.amount);
	const groups = grouped(entries, entry => entry.category, value);
	const open = groups.find(group => group.name === activeTree[kind]);
	return `<section class="card treemap-card" aria-label="${title}">
		<div class="card-head"><h2>${title}</h2><strong>${money(groups.reduce((total, item) => total + item.amount, 0))}</strong></div>
		${
			groups.length
				? `<div class="treemap">
			${treeLayout(groups)
				.map((tile, index) => {
					const merchants = grouped(tile.entries, entry => entry.name, value);
					const color = palette[index % palette.length];
					return `<div class="tree-region${Math.min(tile.width, tile.height) < 11 ? " tiny" : ""}" style="${tilePosition(tile)};--tile:${color}">
					<button class="tree-tile" type="button" data-action="tree" data-id="${kind}:${escapeHtml(tile.name)}" aria-label="${escapeHtml(tile.name)} ${money(tile.amount)}" aria-pressed="${open?.name === tile.name}">
						<span class="tree-caption">${escapeHtml(tile.name)} <b>${money(tile.amount)}</b></span>
						<span class="tree-children" aria-hidden="true">${treeLayout(merchants)
							.map(item => `<span style="${tilePosition(item)}" title="${escapeHtml(item.name)} ${money(item.amount)}">${item.width > 20 && item.height > 20 ? escapeHtml(item.name) : ""}</span>`)
							.join("")}</span>
					</button>
				</div>`;
				})
				.join("")}
		</div>`
				: '<p class="empty">這段期間沒有符合的交易。</p>'
		}
		${
			open
				? `<div class="tree-breakdown"><h3>${escapeHtml(open.name)} · 商家與明細</h3><ul>${grouped(open.entries, entry => entry.name, value)
						.map(item => `<li><span>${escapeHtml(item.name)} <small>${item.entries.length} 筆</small></span><strong>${money(item.amount)}</strong></li>`)
						.join("")}</ul></div>`
				: ""
		}
	</section>`;
}

function pieCard(title, entries, keyFor, controls = "", note = "") {
	const groups = grouped(entries, keyFor, entry => -entry.amount);
	const total = groups.reduce((amount, item) => amount + item.amount, 0);
	let position = 0;
	const slices = groups.map((item, index) => {
		const from = position;
		position += (item.amount / total) * 100;
		const color = palette[index % palette.length];
		return { ...item, color, stop: `${color} ${from}% ${position}%` };
	});
	return `<section class="card pie-card" aria-label="${title}">
		<div class="card-head"><h2>${title}</h2>${controls}</div>
		${
			slices.length
				? `<div class="pie-layout">
			<div class="pie" aria-hidden="true" style="background:conic-gradient(${slices.map(item => item.stop).join(",")})"></div>
			<ul class="pie-legend">${slices.map(item => `<li><i aria-hidden="true" style="background:${item.color}"></i><span>${escapeHtml(item.name)}</span><strong>${fmt((item.amount / total) * 100)}%</strong><small>${money(item.amount)}</small></li>`).join("")}</ul>
		</div>`
				: '<p class="empty">這段期間沒有實際支出。</p>'
		}
		${note ? `<p class="chart-foot">${note}</p>` : ""}
	</section>`;
}

function curve(title, series, dates) {
	const points = series.flatMap(line => line.values.filter(value => value != null));
	if (!points.length) return '<p class="empty">這段期間沒有可繪製的紀錄。</p>';
	const width = 670,
		height = 170,
		left = 73,
		right = 644,
		top = 14,
		bottom = 141;
	const min = Math.min(...points);
	const max = Math.max(...points);
	const magnitude = Math.max(10, 10 ** Math.floor(Math.log10(Math.max(1, max - min))) / 2);
	const low = Math.floor(min / magnitude) * magnitude;
	const high = Math.max(low + magnitude, Math.ceil(max / magnitude) * magnitude);
	const x = index => (dates.length === 1 ? (left + right) / 2 : left + (index / (dates.length - 1)) * (right - left));
	const y = value => bottom - ((value - low) / (high - low)) * (bottom - top);
	const ticks = [...new Set([0, Math.floor((dates.length - 1) / 2), dates.length - 1])];
	const axis = [low, Math.round((low + high) / 2), high];
	return `<figure class="curve"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}">
		${axis.map(value => `<g class="curve-axis"><line x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}"/><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${fmt(value)}</text></g>`).join("")}
		${ticks.map(index => `<text class="curve-axis" x="${x(index)}" y="163" text-anchor="middle">${escapeHtml(dates[index])}</text>`).join("")}
		${series
			.map(line => {
				const recorded = line.values.flatMap((value, index) => (value == null ? [] : [{ x: x(index), y: y(value), date: dates[index], value }]));
				return `<g stroke="${line.color}" fill="${line.color}">
				<polyline fill="none" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" points="${recorded.map(point => `${point.x},${point.y}`).join(" ")}"/>
				${recorded.map(point => `<circle cx="${point.x}" cy="${point.y}" r="3"><title>${point.date} · ${line.name} ${money0(point.value)}</title></circle>`).join("")}
			</g>`;
			})
			.join("")}
	</svg><figcaption class="curve-legend">${series
		.filter(line => line.values.some(value => value != null))
		.map(line => `<span><i style="background:${line.color}"></i>${line.name}</span>`)
		.join("")}</figcaption></figure>`;
}

function mealCard(rows) {
	const groups = mealGroups(rows);
	const all = [...groups.values()];
	const actualDates = [...new Set([...groups.keys()].map(key => key.split(":")[0]))].sort();
	const dates = actualDates.length ? Array.from({ length: duration(actualDates[0], actualDates.at(-1)) }, (_, index) => dateOffset(actualDates[0], index)) : [];
	const series = MEALS.map((name, index) => ({ name, color: palette[index], values: dates.map(date => groups.get(`${date}:${name}`)) }));
	const valueText = value => (value == null ? "—" : money(value));
	return `<section class="card meal-card">
		<div class="card-head"><h2>每餐價格</h2><div class="meal-median"><span>每餐中位數</span> <strong>${valueText(median(all))}</strong></div></div>
		<dl class="meal-stat-grid">${series
			.map(line => {
				const values = line.values.filter(value => value != null);
				return `<div><dt>${line.name}中位數</dt><dd>${valueText(median(values))}</dd><small>${values.length ? `${money(Math.min(...values))}–${money(Math.max(...values))} · ${values.length} 餐` : "無紀錄"}</small></div>`;
			})
			.join("")}</dl>
		${curve("每日各餐別價格的折線圖，單位新臺幣", series, dates.map(shortDate))}
	</section>`;
}

function statusCards(items) {
	return `<section class="card status-overview">
		<div class="card-head"><h2>需要處理</h2><a href="#review" class="button button-ghost">開啟待核對</a></div>
		<div class="status-grid">${Object.entries(reviewLabels)
			.map(
				([status, label]) => `
			<a href="#review/${status}" class="status-metric ${status}">
				<span>${label}</span><strong>${countItems(items, status)}</strong><small>${reviewUnits[status] || "筆"}</small>
			</a>`
			)
			.join("")}</div>
	</section>`;
}

function netCard(value) {
	const parts = [value.available, value.reserved, value.investment + value.remaining].map(amount => Math.max(0, amount));
	const combined = parts.reduce((a, b) => a + b, 0) || 1;
	return `<article class="card net-card">
		<div class="card-head"><h2 class="net-title">淨資產</h2><small>11/20 · 示範快照</small></div>
		<p class="net-value"><span>NT$</span>${fmt(value.net)}</p>
		<div class="net-composition" aria-hidden="true">${parts.map((amount, index) => `<i class="legend-${["available", "reserved", "other"][index]}" style="width:${(amount / combined) * 100}%"></i>`).join("")}</div>
		<dl>
			<div class="net-key"><dt><i class="legend-available"></i>可動用現金</dt><dd>${money(value.available)}</dd></div>
			<div class="net-key"><dt><i class="legend-reserved"></i>待入帳刷卡保留額</dt><dd>${money(value.reserved)}</dd></div>
			<div class="net-key"><dt><i class="legend-other"></i>投資與應收代墊</dt><dd>${money(value.investment + value.remaining)}</dd></div>
		</dl>
		<div class="net-actions"><small>帳上現金 ${money(value.cash)}</small><button type="button" class="button button-light" data-action="jump-assets">查看帳戶明細</button></div>
		<details class="metric-help"><summary>計算明細</summary><p>帳上現金 ${money(value.cash)} ＋ 投資 ${money(value.investment)} ＋ 應收 ${money(value.remaining)} − 已入帳卡費 ${money(value.payable)}。</p></details>
	</article>`;
}

function goalCard(value) {
	const percent = Math.round((value.net / GOAL) * 1000) / 10;
	return `<article class="card goal-card">
		<div class="card-head"><h3>畢業前存到一百萬</h3><strong class="goal-percent">${fmt(percent)}%</strong></div>
		<p class="goal-big">${money(value.net)}</p>
		<progress class="goal-track" value="${Math.max(0, Math.min(value.net, GOAL))}" max="${GOAL}" aria-label="新臺幣一百萬元儲蓄目標"></progress>
		<div class="goal-foot"><span>以目前淨資產估算</span><span>距目標 ${money(Math.max(0, GOAL - value.net))}</span></div>
	</article>`;
}

function assetInstitutions(value) {
	const manualCash = sum(state.added.filter(cashEffect));
	return [
		{
			id: "cathy",
			label: "國泰世華",
			accounts: [
				["台幣活存", "TWD", 115400 + value.recovered, 1],
				["美元活存", "USD", 220, 31.8]
			]
		},
		{
			id: "taishin",
			label: "台新銀行",
			accounts: [
				["台幣活存", "TWD", 23320, 1],
				["外幣活存", "USD", 80, 31.8]
			]
		},
		{
			id: "chinatrust",
			label: "中國信託",
			accounts: [
				["台幣活存", "TWD", 15100, 1],
				["信用卡已入帳應付", "TWD", -value.payable, 1],
				["待入帳刷卡保留", "TWD", -value.reserved, 1, true]
			]
		},
		{ id: "linebank", label: "LINE Bank", accounts: [["台幣活存", "TWD", 21780, 1]] },
		{ id: "post", label: "中華郵政", accounts: [["郵政儲金", "TWD", 9600, 1]] },
		{ id: "ipass", label: "iPass Money", accounts: [["電子支付餘額", "TWD", 1800, 1]] },
		{ id: "jkpay", label: "街口支付", accounts: [["電子支付餘額", "TWD", 1280, 1]] },
		{ id: "wise", label: "Wise", accounts: [["美元餘額", "USD", 40, 31.8]] },
		{ id: "cny", label: "境外支付錢包", accounts: [["人民幣餘額", "CNY", 255, 4.4]] },
		{ id: "cash", label: "隨身現金", accounts: [["現金", "TWD", 6200 + manualCash, 1]] }
	];
}

function logo(id) {
	const available = ["cathy", "taishin", "chinatrust", "linebank", "post", "ipass", "jkpay", "wise", "linepay", "paypal"];
	return available.includes(id)
		? `<span class="bank-logo${id === "taishin" ? " logo-taishin" : ""}"><img src="brands/${id}.webp" width="38" height="30" alt=""></span>`
		: '<span class="bank-logo bank-placeholder" aria-hidden="true">NT$</span>';
}

function assetHistory(last, span, seedValue = 1) {
	const months = span === "year";
	const dates = months ? ["12 月", "1 月", "2 月", "3 月", "4 月", "5 月", "6 月", "7 月", "8 月", "9 月", "10 月", "11/20"] : ["10/21", "10/27", "11/02", "11/08", "11/14", "11/20"];
	const changes = months ? [0.7, 0.74, 0.81, 0.78, 0.8, 0.84, 0.82, 0.875, 0.89, 0.92, 0.94, 1] : [0.94, 0.956, 0.92, 0.95, 0.966, 1];
	const values = changes.map((change, index) => (index === changes.length - 1 ? last : Math.round(last * (change + (((seedValue * index) % 5) - 2) * 0.012))));
	return { dates, values };
}

function assetSection(value) {
	const spanControl = `<div class="segmented" role="group" aria-label="資產變化期間">
		${[
			["month", "近一個月"],
			["year", "近一年"]
		]
			.map(([key, text]) => button(text, "asset-span", `data-id="${key}" aria-pressed="${assetSpan === key}"`, ""))
			.join("")}</div>`;
	const overall = assetHistory(value.net, assetSpan);
	const institution = assetInstitutions(value);
	const groups = [
		["銀行及外幣存款", value.cash - (255 * 4.4 + 1280 + 1800 + 6200 + sum(state.added.filter(cashEffect))), "含台幣活存、美元存款及 Wise 美元餘額"],
		["支付錢包與現金", 255 * 4.4 + 1280 + 1800 + 6200 + sum(state.added.filter(cashEffect)), "含電子支付、境外錢包及隨身現金"],
		["投資部位", value.investment, `未實現損益 ${signMoney(value.gains)} · ${INVESTMENTS.map(item => item.name).join("、")}`],
		["代墊應收", value.remaining, "校園活動器材待回收"],
		["信用卡應付", -value.payable, `另有 ${money(value.reserved)} 待入帳刷卡保留`]
	];
	return `<section id="account-section" class="asset-section" aria-labelledby="asset-title">
		<div class="section-heading"><div><h2 id="asset-title" tabindex="-1">資產與帳戶</h2><p>2026/11/20 帳戶快照 · 固定參考匯率</p></div></div>
		<div class="analysis-grid asset-grid">
			<article class="card">
				<div class="card-head"><h3>淨資產變化</h3>${spanControl}</div>
				${curve("示範淨資產變化，單位新臺幣", [{ name: "估計淨資產", color: palette[0], values: overall.values }], overall.dates)}
				<p class="chart-foot">歷史金額為示範快照。</p>
			</article>
			<div class="stack">
				${goalCard(value)}
				<article class="card asset-types"><div class="card-head"><h3>資產類別</h3></div>
					${groups
						.map(([label, amount, description], index) =>
							inlineDetails(
								`asset-group-${index}`,
								`<span>${label}</span><strong>${money0(amount)}</strong>`,
								index === 2
									? `<p>${description}</p><dl class="breakdown">${INVESTMENTS.map(item => `<dt>${item.name}<small class="payment-source">${fmt(item.balance)} ${item.currency} · 成本 ${money(item.cost)}</small></dt><dd>${money0(item.balance * item.rate)}</dd>`).join("")}</dl>`
									: `<p>${description}</p>`
							)
						)
						.join("")}
				</article>
			</div>
		</div>
		<article class="card institution-list">
			<div class="card-head"><div><h3>依機構與帳戶</h3><p>原幣金額與折合新臺幣</p></div></div>
			${institution
				.map((bank, index) => {
					const net = bank.accounts.filter(item => !item[4]).reduce((total, [, , amount, rate]) => total + Math.round(amount * rate), 0);
					const history = assetHistory(net, assetSpan, index + 1);
					return inlineDetails(
						`bank-${bank.id}`,
						`${logo(bank.id)}<span><strong>${bank.label}</strong><small>${bank.accounts.length} 個項目</small></span><strong>${money(net)}</strong>`,
						`<div class="bank-detail-grid"><dl class="breakdown">${bank.accounts.map(([label, currency, amount, rate, hold]) => `<dt>${label}<small class="payment-source">${currency} ${fmt(amount)}${currency !== "TWD" ? ` × ${rate}` : ""}${hold ? " · 保留額" : ""}</small></dt><dd>${money0(amount * rate)}</dd>`).join("")}</dl>
						${curve(`${bank.label}餘額變化，單位新臺幣`, [{ name: assetSpan === "year" ? "近一年餘額" : "近一個月餘額", color: palette[0], values: history.values }], history.dates)}</div>`,
						"bank-row"
					);
				})
				.join("")}
		</article>
	</section>`;
}

function overviewPage(entries, value) {
	const rows = periodRows(entries);
	const expenses = rows.filter(entry => entry.type === "expense" && entry.status === "posted");
	const income = rows.filter(entry => entry.type === "income" && entry.status === "posted");
	const paymentControl = `<div class="segmented" role="group" aria-label="消費方式口徑">
		${[
			["channel", "結帳方式"],
			["source", "扣款來源"]
		]
			.map(([key, text]) => button(text, "payment-view", `data-id="${key}" aria-pressed="${paymentView === key}"`, ""))
			.join("")}</div>`;
	return `${heading("財務總覽", "收支、待核對與帳戶餘額", rangePicker())}
		${utilityPanel()}
		<div class="hero-grid">${netCard(value)}${plotCard(rows)}</div>
		${statusCards(reviewItems(entries, value))}
		<div class="analysis-grid">${treemap("花費與商家", expenses, "expense")}${treemap("收入來源", income, "income")}</div>
		<div class="analysis-grid">
			${pieCard("花費分類", expenses, entry => entry.category)}
			${pieCard("消費方式", expenses, entry => entry.payment[paymentView], paymentControl, paymentView === "channel" ? "以結帳方式分組。用 LINE Pay 綁信用卡的交易只放在 LINE Pay。" : "以實際扣款帳戶分組。同一筆交易在這個口徑只會計算一次。")}
		</div>
		${mealCard(rows)}
		${assetSection(value)}`;
}

function inlineDetails(id, summary, body, className = "") {
	return `<details class="inline-detail ${className}" data-key="${id}" ${openDetails.get(id) ? "open" : ""}>
		<summary><span class="expand-glyph" aria-hidden="true"></span>${summary}</summary><div class="inline-body">${body}</div>
	</details>`;
}

function entriesDetail(rows) {
	return `<dl class="breakdown evidence">${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}</dl>`;
}

function options(values, current) {
	return values.map(value => `<option value="${escapeHtml(value)}" ${value === current ? "selected" : ""}>${escapeHtml(value)}</option>`).join("");
}

function optionPairs(pairs, selected) {
	return pairs.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`).join("");
}

function primarySubmit(label) {
	return `<button type="submit" class="button button-primary">${label}</button>`;
}

function labelField(label, input) {
	return `<label>${label}${input}</label>`;
}

function paymentLogo(channel) {
	const id = builtInPayments.find(item => item.label === channel)?.id;
	return id ? logo(id) : "";
}

function reimbursementBody(value) {
	const received = 5000 + value.recovered;
	return `<div class="advance-detail">
		<ol class="advance-flow" aria-label="代墊款項流程">
			<li><small>先付款</small><strong>${money(12200)}</strong><span>國泰世華 · 11/18</span></li>
			<li><small>校方回款</small><strong>${money(received)}</strong><span>${state.reimbursements.length + 1} 筆已入帳</span></li>
			<li><small>待回收</small><strong>${money(value.remaining)}</strong><span>${value.remaining ? "列為應收" : "已結清"}</span></li>
		</ol>
		<div class="advance-extra">
			${entriesDetail([
				["活動組器材", money(8700)],
				["耗材與運費", money(3500)],
				["實際個人支出", money(0)]
			])}
			<details><summary>回款明細</summary><ul class="simple-list"><li>11/19 · 活動組匯款 <strong>${money(5000)}</strong></li>
			${state.reimbursements.map((amount, index) => `<li>11/20 · 報銷回款 ${index + 1}<strong>${money(amount)}</strong></li>`).join("")}</ul></details>
		</div>
		${value.remaining > 0 ? `<form data-form="reimbursement" class="inline-form">${labelField("這次實收（NT$）", `<input required type="number" min="1" max="${value.remaining}" step="1" name="recovered" placeholder="${value.remaining}">`)}${primarySubmit("登記回收款")}</form>` : ""}
	</div>`;
}

function merchantBody(item) {
	const entry = item.entry;
	const rule = findRule("merchant", entry.memo);
	const detected = paymentFor(entry, false);
	const merchant = item.status === "done" ? entry.name : rule?.label || "全家便利商店";
	const category = item.status === "done" ? entry.category : rule?.category || "生活";
	const meal = entry.meal || rule?.meal || "";
	const last = entry.manualPayment || "自動辨識";
	return `<div class="review-evidence">
		${entriesDetail([
			["原始備註", `<code>${escapeHtml(entry.memo)}</code>`],
			["交易／入帳日", `${shortDate(entry.date)}／${shortDate(entry.postDate)}`]
		])}
		<div class="payment-match">${paymentLogo(detected.channel)}<div><strong>${escapeHtml(detected.channel)}</strong><small>${detected.keyword ? `符合「${escapeHtml(detected.keyword)}」` : "依原帳戶辨識"} · 扣款 ${escapeHtml(detected.source)}</small></div></div>
	</div>
	<form data-form="merchant" data-key="${entry.id}" class="inline-form merchant-form">
		${labelField("商店名稱", `<input name="merchant" required maxlength="60" value="${escapeHtml(merchant)}">`)}
		${labelField("支出分類", `<select name="category">${options(CATEGORIES, category)}</select>`)}
		${labelField("餐別", `<select name="meal" ${category === "餐飲" ? "" : "disabled"}>${optionPairs([["", "未指定"], ...MEALS.map(name => [name, name])], meal)}</select>`)}
		${labelField("結帳方式", `<select name="payment">${options(last && !channelChoices.includes(last) ? [...channelChoices, last] : channelChoices, last)}</select>`)}
		<label class="check"><input type="checkbox" name="remember" ${item.status === "done" ? "" : "checked"}>儲存商家關鍵字</label>
		${labelField("符合備註的關鍵字", `<input name="keyword" value="${escapeHtml(rule?.keyword || "FAMI")}" maxlength="75" ${item.status === "done" ? "disabled" : "required"}>`)}
		${primarySubmit(item.status === "done" ? "更新分類" : "確認分類")}
	</form>`;
}

function reviewBody(item, value) {
	switch (item.kind) {
		case "merchant":
			return merchantBody(item);
		case "advance":
			return reimbursementBody(value);
		case "transfer":
			return `${entriesDetail([
				["11/20 09:12 · 國泰世華", money(-3000)],
				["11/20 09:13 · 手上現金", signMoney(3000)],
				["實際個人支出", money(0)]
			])}
				<p class="chart-foot">兩筆金額相同、方向相反，合計現金維持原值。</p>
				${item.status === "done" ? "" : button("確認本人互轉", "confirm-transfer", "", "button button-primary")}`;
		case "match":
			return `${entriesDetail([
				["Hermes 暫存", "晚餐 NT$185"],
				["巷口食堂 · 中國信託", money(-185)],
				["消費／入帳日", "11/20／11/21"]
			])}
				<p class="chart-foot">已入帳卡款包含此金額。配對後歸為晚餐，計入一筆花費。</p>
				${item.status === "done" ? "" : button("配對並列為晚餐", "confirm-match", "", "button button-primary")}`;
		case "meal":
			return item.status === "done"
				? `<p>${state.skippedMeals.includes(item.id) ? "已標記未用餐。" : "已補記現金餐費。"}</p>`
				: `<form data-form="meal" data-key="${item.id}" class="inline-form">
					${labelField("餐費（NT$）", '<input name="amount" type="number" required min="1" max="10000" step="1" placeholder="150">')}
					${primarySubmit("補記現金餐費")}${button("這餐未用餐", "skip-meal", `data-id="${item.id}"`)}
				</form>`;
		case "posted":
			return entriesDetail([
				["扣款帳戶", escapeHtml(displayAccount(item.entry.account))],
				["消費日", shortDate(item.entry.date)],
				["已入帳日", shortDate(item.entry.postDate)]
			]);
		default:
			return `${entriesDetail([
				["帳戶", escapeHtml(displayAccount(item.entry.account))],
				["預估金額", money(item.amount)]
			])}
				<p class="chart-foot">${item.entry.type === "note" ? "Hermes 暫存等候相符銀行明細。" : "已預先保留刷卡金額，尚待正式入帳。"}</p>`;
	}
}

function reviewTable(items, value) {
	const allowed = reviewFilter === "open" ? ["audit", "todo", "missing"] : [reviewFilter];
	const filtered = items.filter(item => allowed.includes(item.status)).sort((a, b) => allowed.indexOf(a.status) - allowed.indexOf(b.status) || b.date.localeCompare(a.date));
	if (!filtered.length) return '<p class="empty">這段期間沒有符合的核對項目。</p>';
	return `<div class="review-table-wrap"><table class="review-table"><thead><tr><th scope="col">交易日</th><th scope="col">項目與明細</th><th scope="col">狀態</th><th scope="col" class="table-amount">金額</th></tr></thead>
		<tbody>${filtered
			.map(item => {
				const key = `review-${item.id}`;
				const expanded = openDetails.get(key) ?? ["audit", "todo", "missing"].includes(item.status);
				return `<tr class="review-line" data-review-id="${item.id}">
				<td>${shortDate(item.date)}</td>
				<td>${button(`<span class="expand-glyph" aria-hidden="true"></span>${escapeHtml(item.title)}`, "expand", `data-id="${key}" aria-expanded="${expanded}" aria-controls="${key}"`, "table-toggle")}</td>
				<td><span class="status ${item.status === "done" ? "soft" : "wait"}">${reviewLabels[item.status]}</span></td>
				<td class="table-amount">${typeof item.amount === "number" ? signMoney(item.amount) : "—"}</td>
			</tr>
			<tr class="review-detail" id="${key}" ${expanded ? "" : "hidden"}><td colspan="4"><div class="table-detail-content">${reviewBody(item, value)}</div></td></tr>`;
			})
			.join("")}</tbody></table></div>`;
}

function ruleFields(rule = null) {
	const kind = rule?.kind || "merchant";
	return `<form data-form="rule" data-key="${rule?.id || ""}" class="inline-form rules-fields">
		${labelField(
			"規則類型",
			`<select name="kind">${optionPairs(
				[
					["merchant", "辨識商家"],
					["payment", "辨識結帳方式"]
				],
				kind
			)}</select>`
		)}
		${labelField("備註包含", `<input name="keyword" required maxlength="75" value="${escapeHtml(rule?.keyword || "")}" placeholder="例如 FAMI 或 LINEPAY">`)}
		${labelField("辨識結果", `<input name="label" required maxlength="60" value="${escapeHtml(rule?.label || "")}" placeholder="例如全家便利商店">`)}
		<label class="rule-category" ${kind === "payment" ? "hidden" : ""}>支出分類<select name="category" ${kind === "payment" ? "disabled" : ""}>${options(CATEGORIES, rule?.category || "生活")}</select></label>
		${primarySubmit(rule ? "更新規則" : "新增規則")}
		${rule ? button("刪除規則", "delete-rule", `data-id="${rule.id}"`, "button button-ghost") : ""}
	</form>`;
}

function rulesCard() {
	return `<section class="card rules-card" id="rules">
		<div class="card-head"><div><h2>關鍵字辨識規則</h2><p>比對匯入備註。商家與結帳方式分開判斷，扣款來源保留原帳戶。</p></div></div>
		${ruleFields()}
		${
			state.rules.length
				? `<div class="rule-list">${[...state.rules]
						.reverse()
						.map(rule =>
							inlineDetails(`rule-${rule.id}`, `<code>${escapeHtml(rule.keyword)}</code><span>${rule.kind === "merchant" ? "商家" : "結帳方式"} · ${escapeHtml(rule.label)}</span>`, ruleFields(rule))
						)
						.join("")}</div>`
				: ""
		}
		<details class="metric-help"><summary>內建結帳方式</summary><ul class="simple-list">${builtInPayments.map(rule => `<li><span>${paymentLogo(rule.label)}${rule.label}</span><code>${rule.keyword}</code></li>`).join("")}</ul></details>
		<form data-form="test-rule" class="inline-form rule-test">
			${labelField("測試原始備註", '<input name="memo" required maxlength="120" value="LINE PAY * FAMI*XH035">')}
			${labelField(
				"扣款帳戶",
				`<select name="account">${optionPairs(
					[
						["日常信用卡", accountNames.日常信用卡],
						["台幣帳戶", accountNames.台幣帳戶],
						["手上現金", accountNames.手上現金]
					],
					"日常信用卡"
				)}</select>`
			)}
			${primarySubmit("測試辨識")}
			<output aria-live="polite"></output>
		</form>
	</section>`;
}

function reviewPage(entries, value) {
	const items = reviewItems(entries, value);
	const tabs = [["open", "全部未處理"], ...Object.entries(reviewLabels)];
	return `${heading(
		"待核對",
		`${rangeLabel()} · 核對匯入明細、缺漏與代墊款`,
		`<div class="head-actions">${button("辨識規則", "jump-rules")}${button("新增 Hermes 記錄", "hermes", "", "button button-primary")}</div>`
	)}
		${utilityPanel()}
		<section class="card review-card">
			<div class="card-head"><h2>核對表</h2>${rangePicker()}</div>
			<div class="review-tabs" aria-label="核對狀態">${tabs
				.map(([status, label]) => {
					const count = status === "open" ? items.filter(item => ["todo", "audit", "missing"].includes(item.status)).length : countItems(items, status);
					return button(`${label} <span>${count}</span>`, "review-filter", `data-id="${status}" aria-pressed="${reviewFilter === status}"`, "filter-tab");
				})
				.join("")}</div>
			${reviewTable(items, value)}
		</section>
		${rulesCard()}`;
}

function transactionStatus(entry) {
	if (entry.status === "pending") return ["wait", entry.type === "note" ? "等待明細" : "待入帳"];
	if (["unknown", "transferCandidate", "matchCandidate"].includes(entry.type)) return ["wait", "待核對"];
	if (entry.type === "transfer") return ["soft", "已配對"];
	return ["", "已入帳"];
}

function entryDetail(entry, value) {
	const account = `${escapeHtml(entry.payment.channel)} · ${escapeHtml(entry.payment.source)}`;
	const details = entriesDetail([
		["原始備註", `<code>${escapeHtml(entry.memo || entry.name)}</code>`],
		["支付與扣款", account],
		["交易日", entry.date],
		["入帳日", entry.postDate || "—"],
		["金額", signMoney(entry.amount)]
	]);
	if (["advance", "reimbursement"].includes(entry.type)) return `${details}${reimbursementBody(value)}`;
	const fund = entry.type === "transfer" ? '<p class="chart-foot">同一筆本人互轉，支出為 NT$0。</p>' : "";
	const reviewLinks = { unknown: "audit", transferCandidate: "audit", matchCandidate: "audit", note: "waiting" };
	const href = reviewLinks[entry.type];
	return `${details}${fund}${href ? `<a class="button" href="#review/${href}">前往待核對</a>` : ""}`;
}

const transactionColumns = [
	["date", "交易日"],
	["name", "交易"],
	["amount", "金額"],
	["account", "扣款帳戶"],
	["category", "分類"],
	["payment", "結帳"],
	["status", "狀態"]
];
const transactionSize = 25;

function transactionsMarkup(entries, value) {
	const query = searchQuery.trim().toLowerCase();
	const matched = periodRows(entries).filter(entry => {
		const [, status] = transactionStatus(entry);
		return (
			(!transactionFilter || transactionFilter === "all" || transactionFilter === status) &&
			(!accountFilter || accountFilter === entry.account) &&
			(!categoryFilter || categoryFilter === entry.category) &&
			(!paymentFilter || paymentFilter === entry.payment.channel) &&
			(!query || [entry.name, entry.memo, entry.account, displayAccount(entry.account), entry.category, entry.meal, entry.payment.channel].join(" ").toLowerCase().includes(query))
		);
	});
	const sortingValue = (entry, key) => {
		if (key === "amount") return Math.abs(entry.amount);
		if (key === "date") return entry.date + String(entry.hour).padStart(2, "0");
		if (key === "account") return displayAccount(entry.account);
		if (key === "payment") return entry.payment.channel;
		if (key === "status") return transactionStatus(entry)[1];
		return entry[key];
	};
	matched.sort((a, b) => {
		const first = sortingValue(a, sort.key);
		const second = sortingValue(b, sort.key);
		const result = typeof first === "number" ? first - second : first.localeCompare(second, "zh-TW");
		return result * (sort.direction === "ascending" ? 1 : -1);
	});
	const pages = Math.max(1, Math.ceil(matched.length / transactionSize));
	transactionPage = Math.min(transactionPage, pages);
	const start = (transactionPage - 1) * transactionSize;
	if (!matched.length) return '<p class="empty">找不到符合條件的交易。</p>';
	return `<div class="transaction-wrap" tabindex="0" aria-label="交易明細，可水平捲動"><table class="dense-table">
		<thead><tr>${transactionColumns
			.map(([key, label]) => {
				const active = sort.key === key;
				return `<th scope="col" ${active ? `aria-sort="${sort.direction}"` : ""} class="${key === "amount" ? "table-amount" : ""}">
				${button(`${label}<span aria-hidden="true">${active ? (sort.direction === "ascending" ? " ↑" : " ↓") : " ↕"}</span>`, "sort", `data-id="${key}" title="${key === "amount" ? "依金額大小排序，不看正負號" : "依" + label + "排序"}"`, "sort-button")}</th>`;
			})
			.join("")}</tr></thead>
		<tbody>${matched
			.slice(start, start + transactionSize)
			.map(entry => {
				const key = `tx-${entry.id}`;
				const open = activeTransaction === entry.id;
				const [tone, status] = transactionStatus(entry);
				return `<tr class="transaction-line" data-tx-id="${entry.id}">
				<td>${shortDate(entry.date)}</td>
				<td>${button(`<span class="expand-glyph" aria-hidden="true"></span>${escapeHtml(entry.name)}`, "transaction", `data-id="${entry.id}" aria-expanded="${open}" aria-controls="${key}"`, "table-toggle")}</td>
				<td class="table-amount ${entry.amount > 0 ? "positive" : ""}">${signMoney(entry.amount)}</td>
				<td>${escapeHtml(displayAccount(entry.account))}</td>
				<td>${escapeHtml(entry.meal ? `${entry.category} · ${entry.meal}` : entry.category)}</td>
				<td>${escapeHtml(entry.payment.channel)}</td>
				<td><span class="status ${tone}">${status}</span></td></tr>
				<tr id="${key}" class="transaction-detail" ${open ? "" : "hidden"}><td colspan="7"><div class="table-detail-content">${open ? entryDetail(entry, value) : ""}</div></td></tr>`;
			})
			.join("")}</tbody>
	</table></div>
	<div class="pagination"><span>第 ${start + 1}–${Math.min(start + transactionSize, matched.length)} 筆，共 ${matched.length} 筆</span>
		<div>${button("上一頁", "tx-page", `data-id="-1" ${transactionPage === 1 ? "disabled" : ""}`)}
		${button("下一頁", "tx-page", `data-id="1" ${transactionPage === pages ? "disabled" : ""}`)}</div>
	</div>`;
}

function transactionsPage(entries, value) {
	const rows = periodRows(entries);
	const accounts = [...new Set(rows.map(entry => entry.account))].sort((a, b) => displayAccount(a).localeCompare(displayAccount(b), "zh-TW"));
	const categories = [...new Set(rows.map(entry => entry.category))].sort();
	const methods = [...new Set(rows.map(entry => entry.payment.channel))].sort();
	const filter = (key, title, values, current) => labelField(title, `<select data-filter="${key}">${optionPairs([["", "全部"], ...values], current)}</select>`);
	return `${heading("交易紀錄", `${rangeLabel()} · 消費日與實際入帳日`, rangePicker())}
		${utilityPanel()}
		<section class="card transaction-card" aria-label="交易明細">
			<div class="filters dense-filters">
				${labelField("搜尋交易", `<input type="search" id="search" value="${escapeHtml(searchQuery)}" placeholder="店名、帳戶或原始備註">`)}
				${filter(
					"account",
					"扣款帳戶",
					accounts.map(key => [key, displayAccount(key)]),
					accountFilter
				)}
				${filter(
					"category",
					"分類",
					categories.map(key => [key, key]),
					categoryFilter
				)}
				${filter(
					"payment",
					"結帳方式",
					methods.map(key => [key, key]),
					paymentFilter
				)}
				${filter(
					"status",
					"狀態",
					["已入帳", "待入帳", "待核對", "等待明細", "已配對"].map(key => [key, key]),
					transactionFilter
				)}
			</div>
			<div id="transaction-results">${transactionsMarkup(entries, value)}</div>
		</section>`;
}

function utilityPanel() {
	return '<div id="utility-slot"></div>';
}

function utilityContents() {
	if (!utility) return "";
	const close = button("收起", "utility-close", "", "button button-ghost");
	if (utility === "hermes")
		return `<section class="card utility-card">
		<div class="card-head"><h2>新增 Hermes 記錄</h2>${close}</div>
		<form class="inline-form" data-form="hermes">
			${labelField("消費線索", '<input name="note" required maxlength="120" placeholder="例如：午餐 140，刷日常信用卡">')}
			${labelField("預估金額（NT$）", '<input name="amount" type="number" min="1" max="1000000" step="1" required>')}
			${primarySubmit("保存待配對記錄")}
		</form>
	</section>`;
	return `<section class="card utility-card">
		<div class="card-head"><div><h2>資料同步</h2><p>每日 05:00（臺北） · 11/21 示範批次</p></div>${close}</div>
		<p class="chart-foot">${state.synced ? "已匯入新帳款，商家規則會套用到新的同關鍵字明細。" : "模擬同步會更新卡款入帳、匯入新商家明細並產生 Hermes 配對候選。"}</p>
		<div class="actions">
			${button(state.synced ? "本批次已完成" : "執行 05:00 模擬同步", "run-sync", state.synced ? "disabled" : "", "button button-primary")}
			${button("重設示範資料", "reset-panel")}
		</div>
		${utility === "reset" ? `<p class="chart-foot">重設會清除這一版的本機核對、規則和同步紀錄。</p><form data-form="reset">${primarySubmit("確認重設")}</form>` : ""}
	</section>`;
}

function renderUtility() {
	const slot = document.getElementById("utility-slot");
	if (slot) slot.innerHTML = utilityContents();
	for (const button of document.querySelectorAll('[data-action="sync-panel"], [data-action="hermes"]')) {
		const active = button.dataset.action === "hermes" ? utility === "hermes" : utility === "sync" || utility === "reset";
		button.setAttribute("aria-expanded", String(active));
		button.setAttribute("aria-controls", "utility-slot");
	}
}

function orderedReviewActions() {
	return [...content.querySelectorAll(".review-detail:not([hidden]) .button-primary")];
}

function focusNextReview(originalIndex) {
	const buttons = orderedReviewActions();
	const next = buttons[Math.min(originalIndex, buttons.length - 1)] || content.querySelector('[data-action="review-filter"][aria-pressed="true"]');
	next?.focus();
}

function restoreControl(control) {
	if (!control) return;
	if (control.isConnected) {
		control.focus({ preventScroll: true });
		return;
	}
	const { action, id } = control.dataset;
	if (!action && control.form?.dataset.form) {
		const { form, key } = control.form.dataset;
		const replacement = [...content.querySelectorAll("form[data-form]")].find(item => item.dataset.form === form && item.dataset.key === key);
		replacement?.querySelector('[type="submit"]')?.focus({ preventScroll: true });
		return;
	}
	const match = [...document.querySelectorAll("[data-action]")].find(item => item.dataset.action === action && item.dataset.id === id);
	if (match && !match.disabled) match.focus({ preventScroll: true });
}

function announce(message) {
	clearTimeout(toastTimer);
	toast.textContent = message;
	toast.classList.add("visible");
	toastTimer = setTimeout(() => toast.classList.remove("visible"), 4200);
}

function render() {
	const view = currentView();
	const entries = ledger();
	const value = totals(entries);
	const items = reviewItems(entries, value);
	const count = items.filter(item => ["audit", "todo", "missing"].includes(item.status)).length;
	const label = NAV[view].label;
	document.title = `${label} · em$`;
	document.getElementById("current-location").textContent = label;
	document.getElementById("sync-caption").textContent = state.synced ? "示範同步已完成" : "每日 05:00 · 模擬";
	document.getElementById("navigation").innerHTML = Object.entries(NAV)
		.map(
			([key, item]) =>
				`<a class="nav-item" href="#${key}" ${view === key ? 'aria-current="page"' : ""}><span aria-hidden="true" class="nav-glyph">${item.icon}</span><span>${item.short}</span>
			${key === "review" && count ? `<small class="nav-count" aria-label="${count} 筆待核對">${count}</small>` : ""}</a>`
		)
		.join("");
	const page = { overview: overviewPage, review: reviewPage, transactions: transactionsPage }[view];
	content.innerHTML = page(entries, value);
	renderUtility();
}

function readRoute() {
	const [page, filter] = location.hash.slice(1).split("/");
	if (page === "review") reviewFilter = Object.hasOwn(reviewLabels, filter) ? filter : "open";
	else if (page !== "content") reviewFilter = "open";
}

function setRange(next) {
	range = next;
	rangeOpen = false;
	selectedBucket = null;
	activeTree = { expense: "", income: "" };
	transactionPage = 1;
	activeTransaction = "";
	accountFilter = "";
	categoryFilter = "";
	paymentFilter = "";
}

function refreshTransactions(control) {
	const results = document.getElementById("transaction-results");
	if (!results) return;
	const entries = ledger();
	const wrap = results.querySelector(".transaction-wrap");
	const scroll = wrap?.scrollLeft || 0;
	results.innerHTML = transactionsMarkup(entries, totals(entries));
	const replacement = results.querySelector(".transaction-wrap");
	if (replacement) replacement.scrollLeft = scroll;
	restoreControl(control);
}

function persist(message, control, reviewIndex = -1) {
	save();
	render();
	if (currentView() === "review" && reviewIndex >= 0 && reviewFilter === "open") {
		focusNextReview(reviewIndex);
	} else {
		restoreControl(control);
	}
	if (message) announce(message);
}

function showUtility(name) {
	utility = utility === name ? "" : name;
	renderUtility();
	if (utility) {
		const slot = document.getElementById("utility-slot");
		slot.scrollIntoView({ block: "nearest" });
		slot.querySelector(utility === "hermes" ? "input" : "button")?.focus({ preventScroll: true });
	}
}

function upsertRule(rule) {
	state.rules = state.rules.filter(item => item.id !== rule.id && (item.kind !== rule.kind || item.keyword.toLowerCase() !== rule.keyword.toLowerCase()));
	state.rules.push(rule);
}

function idForRule() {
	return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

document.addEventListener("click", event => {
	const control = event.target.closest("[data-action]");
	if (!control) return;
	const { action, id } = control.dataset;
	const inReview = control.closest(".review-detail");
	const reviewIndex = inReview ? orderedReviewActions().indexOf(control) : -1;
	switch (action) {
		case "range-toggle":
			rangeOpen = !rangeOpen;
			control.setAttribute("aria-expanded", String(rangeOpen));
			document.getElementById("range-panel").hidden = !rangeOpen;
			return;
		case "range-mode":
			rangeEditor = id;
			render();
			restoreControl(control);
			return;
		case "range-step":
			setRange(shiftRange(Number(id)));
			break;
		case "range-preset":
			setRange(presetRange(id));
			render();
			content.querySelector('[data-action="range-toggle"]')?.focus();
			return;
		case "bucket":
			selectedBucket = selectedBucket === Number(id) ? null : Number(id);
			break;
		case "payment-view":
			paymentView = id;
			break;
		case "asset-span":
			assetSpan = id;
			break;
		case "tree": {
			const index = id.indexOf(":");
			const kind = id.slice(0, index);
			const category = id.slice(index + 1);
			activeTree[kind] = activeTree[kind] === category ? "" : category;
			break;
		}
		case "expand": {
			const expanded = control.getAttribute("aria-expanded") !== "true";
			openDetails.set(id, expanded);
			control.setAttribute("aria-expanded", String(expanded));
			document.getElementById(id).hidden = !expanded;
			return;
		}
		case "transaction":
			activeTransaction = activeTransaction === id ? "" : id;
			refreshTransactions(control);
			return;
		case "sort":
			sort = { key: id, direction: sort.key === id && sort.direction === "descending" ? "ascending" : "descending" };
			transactionPage = 1;
			activeTransaction = "";
			refreshTransactions(control);
			return;
		case "tx-page":
			transactionPage += Number(id);
			activeTransaction = "";
			refreshTransactions(control);
			return;
		case "review-filter":
			reviewFilter = id;
			history.replaceState(null, "", id === "open" ? "#review" : `#review/${id}`);
			break;
		case "confirm-transfer":
			state.transfer = true;
			persist("已將提款配對為本人互轉，實際支出維持原值", control, reviewIndex);
			return;
		case "confirm-match":
			state.notes.find(note => note.id === "dinner-note").matched = true;
			persist("已配對帳款並補齊晚餐", control, reviewIndex);
			return;
		case "skip-meal":
			if (!state.skippedMeals.includes(id)) state.skippedMeals.push(id);
			persist(
				"已標記這餐未用餐",
				control,
				orderedReviewActions().findIndex(item => item.closest(".review-detail") === inReview)
			);
			return;
		case "delete-rule":
			state.rules = state.rules.filter(rule => rule.id !== id);
			persist("已移除辨識規則", control);
			content.querySelector('#rules [name="keyword"]')?.focus();
			return;
		case "jump-assets":
			document.getElementById("account-section").scrollIntoView({ block: "start" });
			document.getElementById("asset-title").focus({ preventScroll: true });
			return;
		case "jump-rules":
			document.getElementById("rules").scrollIntoView({ block: "start" });
			document.querySelector("#rules input")?.focus({ preventScroll: true });
			return;
		case "sync-panel":
			showUtility("sync");
			return;
		case "hermes":
			showUtility("hermes");
			return;
		case "utility-close": {
			const action = utility === "hermes" ? "hermes" : "sync-panel";
			utility = "";
			renderUtility();
			const target = [...document.querySelectorAll(`[data-action="${action}"]`)].find(item => item.getClientRects().length);
			target?.focus({ preventScroll: true });
			return;
		}
		case "reset-panel":
			showUtility("reset");
			return;
		case "run-sync": {
			if (state.synced) return;
			const rule = findRule("merchant", "LINE PAY * FAMI*新竹門市");
			if (rule) state.ruleReceipt = { name: rule.label, category: rule.category, meal: rule.meal };
			state.ruleSampleAdded = true;
			state.synced = true;
			persist(rule ? "模擬同步已完成，新門市已套用已存的商家規則" : "模擬同步已完成，已新增待核對的交易", control);
			return;
		}
		default:
			return;
	}
	render();
	restoreControl(control);
});

content.addEventListener("input", event => {
	if (event.target.id === "search") {
		searchQuery = event.target.value;
		transactionPage = 1;
		activeTransaction = "";
		refreshTransactions();
	}
	event.target.setCustomValidity?.("");
});

content.addEventListener("change", event => {
	const target = event.target;
	const key = target.dataset.filter;
	if (key) {
		if (key === "account") accountFilter = target.value;
		if (key === "category") categoryFilter = target.value;
		if (key === "payment") paymentFilter = target.value;
		if (key === "status") transactionFilter = target.value;
		transactionPage = 1;
		activeTransaction = "";
		refreshTransactions();
	}
	const form = target.form;
	if (form?.dataset.form === "merchant") {
		if (target.name === "category") {
			form.elements.meal.disabled = target.value !== "餐飲";
			if (form.elements.meal.disabled) form.elements.meal.value = "";
		}
		if (target.name === "remember") {
			form.elements.keyword.disabled = !target.checked;
			form.elements.keyword.required = target.checked;
		}
	}
	if (form?.dataset.form === "rule" && target.name === "kind") {
		form.querySelector(".rule-category").hidden = target.value === "payment";
		form.elements.category.disabled = target.value === "payment";
	}
});

content.addEventListener(
	"toggle",
	event => {
		if (event.target.isConnected && event.target.matches("details[data-key]")) openDetails.set(event.target.dataset.key, event.target.open);
	},
	true
);

content.addEventListener("keydown", event => {
	if (event.key === "Escape" && rangeOpen && event.target.closest(".range-picker")) {
		const trigger = content.querySelector('[data-action="range-toggle"]');
		trigger.click();
		trigger.focus();
	}
});

content.addEventListener("submit", event => {
	const form = event.target;
	if (!form.dataset.form) return;
	event.preventDefault();
	const data = new FormData(form);
	const read = key => String(data.get(key) || "").trim();
	const amount = Number(data.get("amount"));
	const submit = event.submitter;
	const index = orderedReviewActions().indexOf(submit);
	function requireText(field, text, label) {
		if (text) return true;
		form.elements[field].setCustomValidity(label);
		form.elements[field].reportValidity();
		return false;
	}
	switch (form.dataset.form) {
		case "range": {
			const start = read("start"),
				end = read("end"),
				month = read("month");
			if (month) setRange(monthRange(`${read("year")}-${month}`));
			else {
				if (start > end) {
					form.elements.end.setCustomValidity("結束日期需在開始日期當天或之後");
					form.elements.end.reportValidity();
					return;
				}
				setRange({ mode: "custom", start, end });
			}
			render();
			content.querySelector('[data-action="range-toggle"]')?.focus();
			break;
		}
		case "merchant": {
			const name = read("merchant");
			if (!requireText("merchant", name, "請輸入商店名稱")) return;
			const category = read("category"),
				meal = read("meal"),
				payment = read("payment");
			const keyword = read("keyword");
			if (data.has("remember")) {
				const receipt = ledger().find(entry => entry.id === form.dataset.key);
				if (!requireText("keyword", keyword && receipt.memo.toLowerCase().includes(keyword.toLowerCase()), "關鍵字須出現在這筆原始備註中")) return;
				upsertRule({ id: idForRule(), kind: "merchant", keyword, label: name, category, meal });
			}
			const classification = { name, category, meal, payment };
			if (form.dataset.key === "merchant") state.merchant = classification;
			else state.ruleReceipt = classification;
			persist(data.has("remember") ? "分類已確認並儲存商家關鍵字" : "分類已確認", submit, index);
			break;
		}
		case "rule": {
			const kind = read("kind"),
				keyword = read("keyword"),
				label = read("label");
			if (!requireText("keyword", keyword, "請輸入備註關鍵字") || !requireText("label", label, "請輸入辨識結果")) return;
			upsertRule({ id: form.dataset.key || idForRule(), kind, keyword, label, category: read("category") });
			persist("已保存關鍵字規則", submit);
			if (!form.dataset.key) content.querySelector('#rules [name="keyword"]')?.focus();
			break;
		}
		case "test-rule": {
			const memo = read("memo");
			if (!requireText("memo", memo, "請輸入測試備註")) return;
			const rule = findRule("merchant", memo);
			const payment = paymentFor({ memo, account: read("account") });
			form.querySelector("output").textContent = `商家 ${rule ? `${rule.label}（${rule.category}）` : "待確認"}　｜　結帳 ${payment.channel}　｜　扣款 ${payment.source}`;
			break;
		}
		case "reimbursement": {
			const received = Number(data.get("recovered"));
			const { remaining } = totals();
			if (received < 1 || received > remaining) return;
			state.reimbursements.push(received);
			persist("回款已登記，現金增加並沖減代墊應收", submit, received === remaining ? index : -1);
			break;
		}
		case "meal": {
			const [date, meal] = form.dataset.key.split(":");
			state.added.push({
				id: `cash-meal-${date}-${meal}`,
				date,
				hour: [8, 12, 18, 22][MEALS.indexOf(meal)],
				name: `補記${meal}`,
				meal,
				account: "手上現金",
				amount: -amount,
				category: "餐飲",
				type: "expense",
				status: "posted",
				postDate: date
			});
			persist("已補記現金餐費", submit, index);
			break;
		}
		case "hermes": {
			const note = read("note");
			if (!requireText("note", note, "請輸入消費線索")) return;
			state.notes.push({ id: `note-${Date.now()}`, text: note, date: TODAY, amount, matched: false });
			utility = "";
			persist("Hermes 記錄已保存，等待帳戶明細", submit);
			break;
		}
		case "reset":
			state = seed();
			compatibilityRules();
			setRange(presetRange("month"));
			reviewFilter = "open";
			activeTransaction = "";
			searchQuery = "";
			transactionFilter = "all";
			sort = { key: "date", direction: "descending" };
			openDetails.clear();
			utility = "";
			history.replaceState(null, "", "#overview");
			persist("已還原這版示範資料");
			break;
	}
});

window.addEventListener("hashchange", () => {
	if (location.hash === "#content") return;
	readRoute();
	rangeOpen = false;
	utility = "";
	render();
	window.scrollTo(0, 0);
	content.focus({ preventScroll: true });
});

compatibilityRules();
readRoute();
render();
