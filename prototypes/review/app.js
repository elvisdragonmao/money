"use strict";

const icons = {
	logo: '<path d="M5 16V9h2.5a3 3 0 0 1 3 3v4m0-4a3 3 0 0 1 3-3H16v7m4-11v4m-2-2h4"/>',
	inbox: '<path d="M4 4h16l2 11v5H2v-5L4 4zM3 15h5l2 2h4l2-2h5"/>',
	chart: '<path d="M4 19V5m0 14h16M8 15v-4m4 4V7m4 8v-5m4 5V4"/>',
	wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4m2 0a1 1 0 0 1 1 1v3m0 6v3H5a2 2 0 0 1-2-2V5m18 6h-4a3 3 0 0 0 0 6h4v-6zm-4 3h.01"/>',
	ledger: '<path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 5h7m-7 4h7m-7 4h4"/>',
	sync: '<path d="M20 10a8 8 0 0 0-13.7-4.5L4 8m0-4v4h4m-4 6a8 8 0 0 0 13.7 4.5L20 16m0 4v-4h-4"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	shop: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6m-18 0c0 3 4 3 4 0 0 3 5 3 5 0 0 3 5 3 5 0 0 3 4 3 4 0M9 20v-5h6v5"/>',
	transfer: '<path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4"/>',
	case: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12a21 21 0 0 0 18 0m-9 1v2"/>',
	meal: '<path d="M5 3v5a3 3 0 0 0 6 0V3M8 3v18m10 0V3c-3 2-4 6-4 10h4"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
	check: '<path d="m5 12 4 4L19 6"/>',
	chevron: '<path d="m9 6 6 6-6 6"/>',
	info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
	close: '<path d="m6 6 12 12M18 6 6 18"/>',
	brain: '<path d="M12 5a3 3 0 0 0-5 2 3 3 0 0 0-2 5 4 4 0 0 0 2 7c1 2 4 2 5 0m0-14a3 3 0 0 1 5 2 3 3 0 0 1 2 5 4 4 0 0 1-2 7c-1 2-4 2-5 0m0-14v14m-5-7c1 0 2 .5 2 2m8-2c-1 0-2 .5-2 2"/>',
	receipt: '<path d="M5 3v18l3-2 4 2 4-2 3 2V3l-3 2-4-2-4 2-3-2zm4 6h6m-6 4h6"/>',
	bank: '<path d="m3 8 9-5 9 5H3zm2 12h14M6 11v6m4-6v6m4-6v6m4-6v6"/>',
	card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18m-14 6h3m3 0h2"/>',
	reset: '<path d="M4 11a8 8 0 1 1 2 6m-2-6V6m0 5h5"/>',
	target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'
};

const DAY = "2026-11-21";
const DEMO_TIME = "2026/11/21・週六";
const STORE = "em-dollar-review-v1";
const sections = {
	review: { label: "每日核對", icon: "inbox" },
	spending: { label: "收支分析", icon: "chart" },
	ledger: { label: "交易明細", icon: "ledger" },
	assets: { label: "帳戶與目標", icon: "wallet" },
	sync: { label: "同步與規則", icon: "sync" }
};
const tabs = { todo: "待核對", waiting: "等待入帳", done: "已核對" };
const types = {
	merchant: { title: "商店待確認", icon: "shop", color: "warning" },
	transfer: { title: "配對建議", icon: "transfer", color: "blue" },
	reimb: { title: "待確認代墊", icon: "case", color: "purple" },
	meal: { title: "餐費缺漏", icon: "meal", color: "good" },
	card: { title: "信用卡授權", icon: "card", color: "warning" },
	hermes: { title: "Hermes 暫存", icon: "brain", color: "purple" },
	match: { title: "交易配對", icon: "transfer", color: "blue" }
};
const categories = ["餐飲", "交通", "日用品", "學習", "娛樂", "其他"];
const meals = { breakfast: "早餐", lunch: "午餐", dinner: "晚餐", late: "宵夜" };
const exampleMemo = "CARD*JS FOOD 0427";
const records = [
	{ id: "merchant-1", type: "merchant", title: exampleMemo, amount: 145, date: "2026-11-20", time: "19:24", booked: DAY, source: "日光信用卡", name: "巷口咖哩", category: "餐飲", meal: "dinner" },
	{ id: "transfer-1", type: "transfer", title: "晴空銀行 → 隨身現金", amount: 3000, date: "2026-11-20", time: "16:42", source: "晴空銀行＋隨身現金", from: "晴空銀行", to: "隨身現金" },
	{ id: "reimb-1", type: "reimb", title: "活動物資 · 青禾文具", amount: 2480, date: "2026-11-20", time: "14:18", source: "晴空銀行", name: "青禾文具", category: "日用品", reimbursedPortion: 2050 },
	{ id: "meal-1", type: "meal", title: "11/21 早餐未記錄", amount: 0, date: DAY, time: "09:30", source: "餐費分析", meal: "breakfast" },
	{ id: "card-1", type: "card", title: "河岸書店", amount: 690, date: "2026-11-20", time: "20:18", source: "日光信用卡" }
];
const extraMerchant = {
	id: "merchant-2",
	type: "merchant",
	title: exampleMemo,
	amount: 125,
	date: DAY,
	booked: "2026-11-22",
	time: "12:25",
	source: "日光信用卡",
	name: "巷口咖哩",
	category: "餐飲",
	meal: "lunch"
};
const firstDraft = { id: "hermes-1", type: "hermes", title: "跟同學吃拉麵，刷卡 170 元", amount: 170, date: DAY, time: "18:46", source: "Hermes", name: "河畔拉麵", meal: "dinner" };
const bankRamen = {
	id: "merchant-ramen",
	type: "merchant",
	title: "CARD*RIVER RAMEN",
	date: DAY,
	booked: "2026-11-22",
	time: "18:46",
	source: "日光信用卡",
	name: "河畔拉麵",
	category: "餐飲",
	amount: 170,
	meal: "dinner"
};
const liquidity = [
	{ name: "晴空銀行", label: "活期存款", symbol: "TWD", amount: 168400, rate: 1, icon: "bank" },
	{ name: "隨身現金", label: "錢包", symbol: "TWD", amount: 5380, rate: 1, icon: "wallet" },
	{ name: "LINE Pay 錢包", label: "電子支付", symbol: "TWD", amount: 3800, rate: 1, icon: "wallet" },
	{ name: "海灣銀行", label: "美元帳戶", symbol: "USD", amount: 920, rate: 31.8, icon: "bank" },
	{ name: "電子錢包", label: "人民幣帳戶", symbol: "CNY", amount: 260, rate: 4.5, icon: "wallet" }
];
const investment = { cost: 38000, value: 40460 };
const stablecoin = { amount: 180, rate: 31.8 };
const cardDue = 12960;
const goal = 1000000;
const history = [
	["2026-11-01", "11:50", "橘子早午餐", "餐飲", 135, "expense", "lunch"],
	["2026-11-02", "10:15", "網站維護接案", "工作收入", 12500, "income"],
	["2026-11-03", "19:03", "輕食便當", "餐飲", 100, "expense", "dinner"],
	["2026-11-05", "17:55", "交通月票", "交通", 399, "expense"],
	["2026-11-06", "18:20", "校園書店", "學習", 1190, "expense"],
	["2026-11-07", "11:50", "日用品補貨", "日用品", 780, "expense"],
	["2026-11-09", "09:25", "貝果與拿鐵", "餐飲", 115, "expense", "breakfast"],
	["2026-11-10", "14:40", "雲端訂閱", "學習", 320, "expense"],
	["2026-11-12", "20:00", "看電影", "娛樂", 320, "expense"],
	["2026-11-13", "18:10", "泰式簡餐", "餐飲", 165, "expense", "dinner"],
	["2026-11-14", "12:35", "巷口咖哩", "餐飲", 145, "expense", "lunch"],
	["2026-11-15", "10:20", "麵包店", "餐飲", 70, "expense", "breakfast"],
	["2026-11-16", "12:30", "學校餐廳", "餐飲", 95, "expense", "lunch"],
	["2026-11-16", "18:30", "市區公車", "交通", 24, "expense"],
	["2026-11-17", "09:00", "信用卡回饋", "信用卡回饋", 380, "income"],
	["2026-11-17", "19:00", "越式河粉", "餐飲", 155, "expense", "dinner"],
	["2026-11-17", "23:00", "鹹酥雞", "餐飲", 90, "expense", "late"],
	["2026-11-18", "10:25", "專案款入帳", "工作收入", 18600, "income"],
	["2026-11-18", "18:40", "牛肉麵", "餐飲", 180, "expense", "dinner"],
	["2026-11-19", "12:10", "自助餐", "餐飲", 120, "expense", "lunch"],
	["2026-11-19", "18:45", "朋友分攤餐費", "餐飲", 265, "expense", "dinner"],
	["2026-11-20", "08:20", "早餐店", "餐飲", 75, "expense", "breakfast"],
	["2026-11-20", "12:38", "學校餐廳", "餐飲", 105, "expense", "lunch"],
	["2026-11-21", "12:06", "自助餐", "餐飲", 110, "expense", "lunch"],
	["2026-11-21", "13:40", "市區公車", "交通", 48, "expense"],
	["2026-11-21", "15:30", "生活用品", "日用品", 210, "expense"]
].map(([date, time, name, category, amount, kind, meal]) => ({ date, time, name, category, amount, kind, meal, source: "示範明細" }));

const main = document.querySelector("#main");
const sidebar = document.querySelector("#sidebar");
const modal = document.querySelector("#modal");
const notification = document.querySelector("#notification");
const counter = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
const initialState = () => ({ outcomes: {}, aliases: {}, drafts: [firstDraft], repayments: [], synced: false, autoMerchant: false, matchedDraftId: null });
let state = load();
let page = route();
let tab = "todo";
let period = "week";
let ledgerFilter = "all";
let selection = "merchant-1";
let mobileOpen = false;
let noticeTimer;
let undo;

function load() {
	try {
		const saved = localStorage.getItem(STORE);
		return saved ? { ...initialState(), ...JSON.parse(saved) } : initialState();
	} catch {
		return initialState();
	}
}

function save() {
	try {
		localStorage.setItem(STORE, JSON.stringify(state));
	} catch {
		/* Browser storage can be disabled. */
	}
}

function escapeHTML(value) {
	return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function route() {
	const candidate = location.hash.slice(1);
	return Object.hasOwn(sections, candidate) ? candidate : "review";
}

const icon = name =>
	`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? icons.info}</svg>`;
const n = value => counter.format(value);
const nt = value => `NT$${n(value)}`;
const shortDate = date => date.slice(5).split("-").map(Number).join("/");
const chip = (label, color = "", glyph = "") => `<span class="chip ${color}">${glyph ? icon(glyph) : ""}${escapeHTML(label)}</span>`;
const bubble = (glyph, color = "") => `<span class="row-icon ${color}">${icon(glyph)}</span>`;
const note = (copy, glyph = "info", className = "") => `<p class="note ${className}">${icon(glyph)}<span>${copy}</span></p>`;
const btn = (text, action, glyph = "", className = "") => `<button type="button" class="btn ${className}" data-action="${action}">${glyph ? icon(glyph) : ""}${text}</button>`;
const navBtn = (text, destination, glyph = "") => `<a class="btn" href="#${destination}">${glyph ? icon(glyph) : ""}${text}</a>`;

function allCases() {
	const drafts = state.drafts.map(draft => (draft.id === state.matchedDraftId ? { ...draft, type: "match", memo: draft.title, title: "Hermes · 河畔拉麵" } : draft));
	if (!state.synced) return [...records, ...drafts];
	return [...records, ...drafts, extraMerchant, ...(state.matchedDraftId ? [] : [bankRamen])];
}

function status(item) {
	if (state.outcomes[item.id] || (item.type === "card" && state.synced) || (item.id === extraMerchant.id && state.autoMerchant)) return "done";
	if (item.type === "card" || item.type === "hermes") return "waiting";
	return "todo";
}

function filteredCases(filter) {
	return allCases().filter(item => status(item) === filter);
}

function confirmedReimbursement() {
	const amount = state.outcomes["reimb-1"]?.school ?? 0;
	const returned = state.repayments.reduce((total, item) => total + item.amount, 0);
	return { amount, returned, remaining: amount - returned, personal: amount ? records[2].amount - amount : 0 };
}

function balances() {
	const reimbursement = confirmedReimbursement();
	const cash = liquidity.reduce((total, item) => total + item.amount * item.rate, 0) + reimbursement.returned;
	const posted = cardDue + (state.synced ? records[4].amount + extraMerchant.amount + bankRamen.amount : 0);
	const planned = state.synced ? 0 : records[4].amount;
	const net = cash + stablecoin.amount * stablecoin.rate + investment.value + reimbursement.remaining - posted;
	return { cash, posted, planned, net, freeCash: cash - posted - planned, ...reimbursement };
}

function ledger() {
	const result = [...history];
	for (const item of allCases()) {
		const outcome = state.outcomes[item.id];
		if (item.type === "merchant" && (outcome || (item.id === extraMerchant.id && state.autoMerchant))) {
			result.push({ ...item, ...(outcome ?? state.autoMerchant), kind: "expense" });
		} else if (item.type === "transfer" && outcome) {
			result.push({ ...item, name: item.title, category: "本人互轉", kind: "transfer" });
		} else if (item.type === "reimb" && outcome) {
			const split = item.amount - outcome.school;
			if (split) result.push({ ...item, name: `${item.name}・自付部分`, amount: split, kind: "expense" });
			if (outcome.school) result.push({ ...item, name: "校方活動物資代墊", category: "代墊", amount: outcome.school, kind: "reimb" });
		} else if (item.type === "meal" && outcome?.amount) {
			result.push({ ...item, name: "補記早餐", category: "餐飲", amount: outcome.amount, kind: "expense", source: "手動補記" });
		} else if (item.type === "card" && state.synced) {
			result.push({ ...item, name: item.title, category: "學習", booked: "2026-11-22", kind: "expense" });
		} else if (item.type === "match" && outcome) {
			result.push({ ...item, name: bankRamen.name, category: "餐飲", meal: bankRamen.meal, booked: bankRamen.booked, source: "日光信用卡＋Hermes", kind: "expense" });
		}
	}
	for (const repayment of state.repayments) {
		result.push({ ...repayment, date: repayment.date ?? DAY, time: "10:30", name: "學校報銷回款", category: "代墊回收", kind: "repayment", source: "晴空銀行" });
	}
	return result.sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
}

function header(title, subtitle, actions = "") {
	return `<header class="page-head"><div><h1 id="page-title" tabindex="-1">${title}</h1><p class="page-date">${subtitle}</p></div><div class="page-actions">${actions}</div></header>`;
}

function metric(label, value, detail, glyph, destination, featured = false) {
	const tag = destination ? "a" : "div";
	return `<${tag} class="metric${featured ? " featured" : ""}"${destination ? ` href="#${destination}"` : ""}>
    <span class="metric-label">${label}</span><span class="metric-icon">${icon(glyph)}</span>
    <strong class="metric-number"><span class="currency">NT$</span>${n(value)}</strong><span class="metric-note">${detail}</span>
  </${tag}>`;
}

function renderSidebar() {
	const todo = filteredCases("todo").length;
	sidebar.innerHTML = `<a class="logo" href="#review" aria-label="em$ 每日核對"><span class="logo-mark">${icon("logo")}</span><span>em$</span></a>
    <nav class="nav" aria-label="主要導覽">${Object.entries(sections)
			.map(
				([key, value]) =>
					`<a class="nav-item" href="#${key}" ${key === page ? 'aria-current="page"' : ""}>${icon(value.icon)}<span>${value.label}</span>${key === "review" && todo ? `<span class="nav-count" aria-label="${todo} 筆待核對">${todo}</span>` : ""}</a>`
			)
			.join("")}</nav>
    <div class="sidebar-bottom"><a class="sync-preview" href="#sync">${icon("sync")}<span><strong>05:00 同步完成</strong><small>${state.synced ? "11/22" : "11/21"}・示範資料</small></span></a><div class="sidebar-utilities"><button type="button" class="sidebar-link" data-action="reset-modal">${icon("reset")}重設示範資料</button><a class="sidebar-link" href="../index.html">${icon("inbox")}比較其他原型</a></div></div>`;
}

function selector(group, options, current) {
	return `<div class="seg" role="group" aria-label="${group}">${options.map(([id, label, count]) => `<button type="button" data-action="${id}" aria-pressed="${id === current}">${label}${count === undefined ? "" : `<span class="seg-count">${count}</span>`}</button>`).join("")}</div>`;
}

function renderReview() {
	const amount = balances();
	const weekSpend = sum(ledger().filter(item => item.kind === "expense" && item.date >= "2026-11-16"));
	const group = filteredCases(tab);
	const active = group.find(item => item.id === selection) ?? group[0];
	selection = active?.id;
	return `${header("每日核對", state.synced ? "2026/11/22・週日" : DEMO_TIME, `${navBtn("同步紀錄", "sync", "sync")}${btn("Hermes 暫存", "draft-modal", "plus", "primary")}`)}
    <div class="summary" aria-label="財務摘要">
      ${metric("目前淨資產", amount.net, "依參考匯率換算", "wallet", "assets", true)}
      ${metric("本週已確認支出", weekSpend, "按交易日期統計", "chart", "spending")}
      ${metric("手上現金與存款", amount.cash, `扣除卡款後 ${nt(amount.freeCash)}`, "bank", "assets")}
    </div>
    <div class="review-grid">
      <section class="panel" id="queue" aria-labelledby="queue-title">
        <div class="panel-heading"><h2 id="queue-title">核對清單</h2>${chip("示範資料", "good")}</div>
        <div class="queue-meta">${selector(
					"核對清單篩選",
					Object.entries(tabs).map(([key, label]) => [`tab-${key}`, label, filteredCases(key).length]),
					`tab-${tab}`
				)}<time datetime="${state.synced ? "2026-11-22" : DAY}T05:00:00+08:00">05:00 批次</time></div>
        ${group.length ? `<ul class="queue-rows">${group.map(item => queueRow(item, active?.id)).join("")}</ul>` : empty("這裡沒有待處理的項目", tab === "todo" ? "可查看等待入帳的交易，或到同步紀錄模擬下一批。" : "項目會在狀態更新後出現在這裡。")}
        <div class="queue-footer"><span>${filteredCases("waiting").length} 筆等待入帳 · ${nt(amount.remaining)} 待收代墊</span><a class="btn subtle" href="#ledger">查看明細</a></div>
      </section>
      <section id="inspector" tabindex="-1" class="panel inspector${mobileOpen ? " mobile-open" : ""}" aria-label="核對內容">${active ? renderInspector(active) : empty("本批次核對完成", "可從已核對清單查閱處理紀錄。")}</section>
    </div>`;
}

function queueRow(item, active) {
	const kind = types[item.type];
	return `<li><button type="button" class="queue-row" data-action="select-${item.id}" aria-pressed="${item.id === active}" aria-controls="inspector">
    ${bubble(kind.icon, kind.color)}<span class="row-text"><span class="row-title${item.type === "merchant" ? " raw" : ""}">${escapeHTML(item.title)}</span><span class="row-meta">${kind.title} · ${escapeHTML(item.source)}</span></span>
    <span class="row-amount">${item.amount ? nt(item.amount) : "待補"}</span><span class="row-next">${icon("chevron")}</span>
  </button></li>`;
}

function empty(title, copy) {
	return `<div class="empty">${bubble("check")}<strong>${title}</strong><p>${copy}</p></div>`;
}

function evidence(entries) {
	return `<dl class="evidence">${entries.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}</dl>`;
}

function sourceDate(item) {
	return `${shortDate(item.date)} ${item.time}`;
}

function renderInspector(item) {
	const spec = types[item.type];
	const current = status(item);
	let details;
	if (current === "done") details = processed(item);
	else if (current === "waiting") details = waiting(item);
	else details = { merchant, transfer, reimb, meal, match }[item.type](item);
	return `<div class="panel-heading"><div class="inspector-head">${bubble(spec.icon, spec.color)}<div><h2>交易核對</h2></div></div><div class="action-row">${chip(tabs[current], current === "todo" ? "warning" : current === "done" ? "good" : "purple")}${btn("關閉", "close-inspector", "close", "subtle inspector-close")}</div></div>
    <div class="panel-body"><div><p class="detail-title">${escapeHTML(item.title)}</p>${item.amount ? `<p class="detail-amount"><span class="currency">NT$</span>${n(item.amount)}</p>` : ""}</div>${details}</div>`;
}

function field(label, name, value = "", extras = "") {
	return `<label class="field"><span>${label}</span><input name="${name}" value="${escapeHTML(value)}" ${extras}></label>`;
}

function choose(label, name, values, value) {
	return `<label class="field"><span>${label}</span><select name="${name}">${values
		.map(entry => (Array.isArray(entry) ? entry : [entry, entry]))
		.map(([key, title]) => `<option value="${key}"${key === value ? " selected" : ""}>${title}</option>`)
		.join("")}</select></label>`;
}

function advance(label) {
	return `<div class="action-row">${btn("稍後處理", "skip", "", "subtle")}<button class="btn primary" type="submit">${icon("check")}${label}</button></div>`;
}

function merchant(item) {
	const previous = state.aliases[item.title];
	return `${evidence([
		["來源帳戶", item.source],
		["消費日期", sourceDate(item)],
		["入帳日期", shortDate(item.booked)]
	])}
    ${note(previous ? "已有相同原始備註的商店規則，可先核對分類。" : "比對到過去 3 筆相似備註，建議歸到巷口咖哩。", "brain")}
    <form class="form" data-form="merchant"><div class="form-grid">${field("商店名稱", "name", previous?.name ?? item.name, 'required maxlength="40"')}${choose("支出分類", "category", categories, previous?.category ?? item.category)}</div>
    <label class="check"><input name="alias" type="checkbox" checked>下次相同備註套用這個商店與分類</label>${advance("確認分類")}</form>`;
}

function transfer(item) {
	return `${evidence([
		["兩筆交易時間", `${sourceDate(item)}／16:43`],
		["配對原因", "相同金額・相差 1 分鐘"]
	])}<div class="transfer-flow">
      <div class="flow-leg">${icon("bank")}<strong>${item.from}</strong><strong>−${nt(item.amount)}</strong></div><div class="flow-link"></div>
      <div class="flow-leg">${icon("wallet")}<strong>${item.to}</strong><strong>+${nt(item.amount)}</strong></div>
    </div>${note("確認後合併顯示兩筆明細，支出統計為 NT$0。")}
    <form data-form="transfer">${advance("確認本人互轉")}</form>`;
}

function reimb(item) {
	return `${evidence([
		["付款帳戶", item.source],
		["付款日期", sourceDate(item)]
	])}
    ${note("把校方應付的金額列為待收代墊，剩餘金額歸為個人支出。")}
    <form class="form" data-form="reimb"><div class="form-grid">${field("校方應付（NT$）", "school", item.reimbursedPortion, `type="number" min="1" max="${item.amount}" step="1" required`)}<label class="field"><span>個人自付（NT$）</span><input aria-label="個人自付（NT$）" id="split-preview" readonly value="${item.amount - item.reimbursedPortion}"></label></div>${advance("確認代墊分攤")}</form>`;
}

function meal(item) {
	return `${evidence([
		["日期", shortDate(item.date)],
		["餐別", meals[item.meal]]
	])}${note("同一天已有午餐紀錄。可以補記這一餐，或標記這天跳過早餐。")}
    <form class="form" data-form="meal">${field("補記餐費（NT$）", "amount", "", 'type="number" min="1" max="99999" step="1" required placeholder="例如 75"')}<div class="action-row">${btn("這餐未用餐", "skip-meal", "", "subtle")}<button class="btn primary" type="submit">${icon("check")}儲存早餐</button></div></form>`;
}

function match(item) {
	return `${evidence([
		["暫存原文", escapeHTML(item.memo)],
		["銀行新明細", "日光信用卡・河畔拉麵"],
		["消費／入帳", `${shortDate(item.date)}／11/22`]
	])}
    ${note("暫存與銀行交易的日期、金額相同。配對後只會計入一筆餐飲支出。", "brain")}
    <form data-form="match">${advance("合併為一筆交易")}</form>`;
}

function waiting(item) {
	if (item.type === "card")
		return `${evidence([
			["付款帳戶", item.source],
			["授權日期", sourceDate(item)],
			["入帳狀態", "等待銀行入帳"]
		])}${note("這筆刷卡已授權，會先從預估可用資金扣除。收到入帳資料後，支出會按消費日期統計。")}${navBtn("前往同步紀錄", "sync", "sync")}`;
	return `${evidence([
		["紀錄來源", item.source],
		["消費日期", shortDate(item.date)],
		["比對狀態", "等待相對應的入帳明細"]
	])}${note("暫存會保留原文，配對到實際交易後才計入支出。")}${btn("刪除此筆暫存", "delete-draft-modal", "", "subtle")}`;
}

function processed(item) {
	const outcome = state.outcomes[item.id];
	if (item.type === "card")
		return `${evidence([
			["消費日期", sourceDate(item)],
			["入帳日期", "11/22"],
			["來源帳戶", item.source]
		])}${note("支出歸入 11/20 的學習分類，信用卡款依 11/22 的入帳批次更新。", "check")}`;
	if (item.type === "reimb") {
		const amounts = confirmedReimbursement();
		return `${evidence([
			["個人自付", nt(amounts.personal)],
			["校方應付", nt(amounts.amount)],
			["已回款", nt(amounts.returned)],
			["待回款", nt(amounts.remaining)]
		])}
      ${note("報銷回款會增加銀行存款並減少待收代墊。", "check")}
      <div class="action-row">${amounts.remaining ? btn("登記回款", "repay-modal", "plus", "primary") : chip("已結清", "good", "check")}${!amounts.returned ? btn("復原核對", "undo-case", "reset", "subtle") : ""}</div>`;
	}
	let rows;
	if (item.type === "merchant") {
		const result = outcome ?? state.autoMerchant;
		rows = [
			["商店名稱", escapeHTML(result.name)],
			["支出分類", result.category],
			["處理方式", outcome ? "人工確認" : "由商店規則自動分類"],
			["入帳日期", shortDate(item.booked)]
		];
	} else if (item.type === "meal") {
		rows = [
			["餐別", meals[item.meal]],
			["處理結果", outcome.amount ? `已補記 ${nt(outcome.amount)}` : "這餐未用餐"]
		];
	} else if (item.type === "match") {
		rows = [
			["配對結果", "Hermes 暫存＋信用卡明細"],
			["實際支出", nt(item.amount)],
			["入帳日期", "11/22"]
		];
	} else {
		rows = [
			["轉出／轉入", `${item.from}／${item.to}`],
			["計入支出", "NT$0"],
			["原始金額", nt(item.amount)]
		];
	}
	return `${evidence(rows)}${outcome ? btn("復原核對", "undo-case", "reset", "subtle") : ""}`;
}

function sum(entries) {
	return entries.reduce((total, item) => total + item.amount, 0);
}

function periodInfo() {
	const ranges = {
		day: {
			start: DAY,
			name: "11 月 21 日",
			chart: [
				["00–06", 0],
				["06–12", 6],
				["12–18", 12],
				["18–24", 18]
			],
			bin: item => Math.floor(Number(item.time.slice(0, 2)) / 6)
		},
		week: { start: "2026-11-16", name: "11 月 16 日至 21 日", chart: [["一 16"], ["二 17"], ["三 18"], ["四 19"], ["五 20"], ["六 21"]], bin: item => Number(item.date.slice(-2)) - 16 },
		month: { start: "2026-11-01", name: "11 月 1 日至 21 日", chart: [["01–07"], ["08–14"], ["15–21"]], bin: item => Math.floor((Number(item.date.slice(-2)) - 1) / 7) }
	};
	return ranges[period];
}

function renderSpending() {
	const range = periodInfo();
	const rows = ledger().filter(item => item.date >= range.start && item.date <= DAY);
	const expenses = rows.filter(item => item.kind === "expense");
	const income = rows.filter(item => item.kind === "income");
	const totals = { expenses: sum(expenses), income: sum(income) };
	const mealTotals = {};
	for (const item of expenses.filter(item => item.meal && item.category === "餐飲")) {
		const key = `${item.date}/${item.meal}`;
		mealTotals[key] = (mealTotals[key] ?? 0) + item.amount;
	}
	const mealAmounts = Object.values(mealTotals).sort((a, b) => a - b);
	const splitAt = Math.floor(mealAmounts.length / 2);
	const median = !mealAmounts.length ? 0 : mealAmounts.length % 2 ? mealAmounts[splitAt] : (mealAmounts[splitAt - 1] + mealAmounts[splitAt]) / 2;
	const buckets = range.chart.map(([label]) => ({ label, amount: 0 }));
	for (const item of expenses) buckets[range.bin(item)].amount += item.amount;
	const max = Math.max(1, ...buckets.map(bucket => bucket.amount));
	const mealMissing = records.find(item => item.type === "meal");
	const chart = `<figure class="bar-chart" style="--bars:${buckets.length}" aria-label="各時段已確認支出">${buckets
		.map(({ label, amount }) => {
			const height = Math.round((amount / max) * 100);
			return `<div class="bar-slot" role="img" aria-label="${label} ${nt(amount)}" title="${nt(amount)}"><div class="bar-track">${amount ? `<div class="bar${height < 19 ? " short" : ""}" style="--height:${height}%">${n(amount)}</div>` : ""}</div><span>${label}</span></div>`;
		})
		.join("")}</figure>`;
	return `${header(
		"收支分析",
		`${range.name}・按交易日期統計`,
		selector(
			"統計期間",
			[
				["period-day", "日"],
				["period-week", "週"],
				["period-month", "月"]
			],
			`period-${period}`
		)
	)}
    <div class="summary" aria-label="期間摘要">
      ${metric("已確認支出", totals.expenses, `${expenses.length} 筆個人支出`, "chart", "", true)}
      ${metric("收入", totals.income, "工作收入與信用卡回饋", "wallet")}
      ${metric("每餐中位數", median, mealAmounts.length ? `${mealAmounts.length} 餐有紀錄` : "本期尚無紀錄", "meal")}
    </div>
    <div class="section-grid"><div class="stack">
      <section class="panel"><div class="panel-heading"><h2>支出趨勢</h2>${chip("已確認", "good")}</div><div class="panel-body">${chart}</div></section>
      <section class="panel"><div class="panel-heading"><h2>餐費紀錄</h2>${chip(state.outcomes[mealMissing.id] ? "範例缺漏已處理" : "1 餐待確認", state.outcomes[mealMissing.id] ? "good" : "warning")}</div>
      <div class="panel-body"><ul class="list-rows">${Object.entries(meals)
				.map(([key, title]) => {
					const values = Object.entries(mealTotals).filter(([name]) => name.endsWith(`/${key}`));
					return rowDetail(title, `${values.length} 餐已記錄`, nt(values.reduce((total, [, amount]) => total + amount, 0)), "", key === "breakfast" ? "meal" : "receipt");
				})
				.join(
					""
				)}</ul>${state.outcomes[mealMissing.id] ? note("11/21 早餐缺漏已處理。", "check") : `<div class="amount-line"><span class="muted">11/21・早餐未記錄</span>${btn("處理缺漏", "go-meal", "meal")}</div>`}</div></section>
    </div><div class="stack">
      <section class="panel"><div class="panel-heading"><h2>支出分類</h2></div><div class="panel-body">${categoryBreakdown(expenses, categories)}</div></section>
      <section class="panel"><div class="panel-heading"><h2>收入來源</h2></div><div class="panel-body">${categoryBreakdown(income, ["工作收入", "信用卡回饋"])}</div></section>
    </div></div>`;
}

function categoryBreakdown(entries, labels) {
	const total = sum(entries);
	return `<ul class="class-list">${labels
		.map(label => {
			const value = sum(entries.filter(item => item.category === label));
			return `<li><span>${label}</span><strong>${nt(value)}</strong><div class="progress-track" aria-hidden="true"><div class="progress-fill" style="--progress:${total ? (100 * value) / total : 0}%"></div></div></li>`;
		})
		.join("")}</ul>`;
}

function rowDetail(title, sub, total, descriptor = "", glyph) {
	return `<li><div class="list-inline">${glyph ? bubble(glyph) : ""}<div class="list-cell"><strong>${escapeHTML(title)}</strong>${sub ? `<small>${escapeHTML(sub)}</small>` : ""}</div></div><div class="list-cell list-value"><strong>${escapeHTML(total)}</strong>${descriptor ? `<small>${escapeHTML(descriptor)}</small>` : ""}</div></li>`;
}

function renderAssets() {
	const chart = balances();
	const percent = (100 * chart.net) / goal;
	const rateNote = "原型固定匯率・USD 31.80、CNY 4.50、USDC 31.80 TWD";
	const accountRows = liquidity.map((item, position) => {
		const original = item.amount + (position === 0 ? chart.returned : 0);
		return rowDetail(item.name, `${item.label} · ${item.symbol}`, nt(original * item.rate), item.symbol === "TWD" ? "" : `${item.symbol} ${n(original)}`, item.icon);
	});
	return `${header("帳戶與目標", rateNote, navBtn("交易明細", "ledger", "ledger"))}
    <div class="summary" aria-label="帳戶摘要">
      ${metric("目前淨資產", chart.net, "資產扣除已入帳卡款", "wallet", "", true)}
      ${metric("手上現金與存款", chart.cash, "含活存、電子支付與外幣", "bank")}
      ${metric("預估可用資金", chart.freeCash, "手上現金扣除卡款與已授權金額", "card")}
    </div>
    <div class="section-grid"><div class="stack">
      <section class="panel"><div class="panel-heading"><h2>現金、存款與信用卡</h2></div><div class="panel-body"><ul class="list-rows">${accountRows.join("")}${rowDetail("日光信用卡", "已入帳待繳", `−${nt(chart.posted)}`, chart.planned ? `另有 ${nt(chart.planned)} 已授權待入帳` : "本批次已入帳", "card")}</ul></div></section>
      <section class="panel"><div class="panel-heading"><h2>投資與加密資產</h2></div><div class="panel-body"><ul class="list-rows">${rowDetail("示範投資部位", `投入成本 ${nt(investment.cost)}`, nt(investment.value), `未實現 +${nt(investment.value - investment.cost)}`, "chart")}${rowDetail("穩定幣錢包", "USDC 180", nt(stablecoin.amount * stablecoin.rate), "依參考匯率換算", "wallet")}</ul>${note("投資市值與加密資產計入淨資產，分開顯示於現金與存款之外。")}</div></section>
    </div><div class="stack">
      <section class="panel large-panel goal-panel"><h2>大四畢業存到一百萬</h2><div class="amount-line"><strong>${nt(chart.net)}</strong><span class="muted">${percent.toFixed(1)}%</span></div><div class="progress-track" role="progressbar" aria-label="百萬目標進度" aria-valuenow="${percent.toFixed(1)}" aria-valuemax="100"><div class="progress-fill" style="--progress:${percent}%"></div></div><p class="muted">距淨資產目標還差 ${nt(goal - chart.net)}，目前進度含投資市值。</p></section>
      <section class="panel"><div class="panel-heading"><h2>代墊與應收</h2>${chip(chart.remaining ? "待回款" : chart.amount ? "已結清" : "待核對", chart.remaining ? "warning" : "good")}</div><div class="panel-body"><ul class="list-rows">${rowDetail("校方活動物資", chart.amount ? `個人自付 ${nt(chart.personal)} · 已回款 ${nt(chart.returned)}` : "交易金額 NT$2,480 · 待確認分攤", nt(chart.remaining), "待收餘額", "case")}</ul>${btn(chart.amount ? "查看分攤與回款" : "確認代墊分攤", "go-reimb", "case")}</div></section>
    </div></div>`;
}

function renderLedger() {
	const items = ledger();
	const kindNames = { expense: "支出", income: "收入", transfer: "本人互轉", reimb: "代墊", repayment: "代墊回收" };
	const filtered = ledgerFilter === "all" ? items : items.filter(item => (ledgerFilter === "reimb" ? ["reimb", "repayment"].includes(item.kind) : item.kind === ledgerFilter));
	return `${header("交易明細", `${items.length} 筆已確認紀錄・依交易日期排序`, btn("Hermes 暫存", "draft-modal", "plus", "primary"))}
    <div class="section-grid"><section class="panel"><div class="panel-heading"><h2>已確認的交易</h2></div><div class="panel-body">${selector(
			"交易類型",
			[
				["ledger-all", "全部"],
				["ledger-expense", "支出"],
				["ledger-income", "收入"],
				["ledger-transfer", "互轉"],
				["ledger-reimb", "代墊"]
			],
			`ledger-${ledgerFilter}`
		)}
    ${
			filtered.length
				? `<ul class="list-rows">${filtered
						.map(item => {
							const descriptor = [kindNames[item.kind], item.source, `${shortDate(item.date)} ${item.time}`].join(" · ");
							const sign = ["income", "repayment"].includes(item.kind) ? "+" : item.kind === "transfer" ? "" : "−";
							return rowDetail(
								item.name,
								descriptor,
								`${sign}${nt(item.amount)}`,
								item.booked ? `信用卡入帳 ${shortDate(item.booked)}` : item.category,
								item.kind === "transfer" ? "transfer" : "receipt"
							);
						})
						.join("")}</ul>`
				: empty("沒有符合的交易", "核對完成後，交易會出現在相對應的類型。")
		}</div></section>
    <aside class="stack"><section class="panel"><div class="panel-heading"><h2>等待入帳</h2>${chip(`${filteredCases("waiting").length} 筆`, "purple")}</div><div class="panel-body"><ul class="list-rows">${filteredCases(
			"waiting"
		)
			.map(item => rowDetail(item.title, `${types[item.type].title} · ${shortDate(item.date)}`, nt(item.amount), "", types[item.type].icon))
			.join("")}</ul>${btn("查看等待入帳", "go-waiting", "clock")}</div></section>
    <section class="panel large-panel"><h2>信用卡日期</h2><p class="muted">消費日期用於收支統計。信用卡帳款依銀行入帳日更新，已授權待入帳的金額用於預估可用資金。</p></section></aside></div>`;
}

function renderSync() {
	const aliases = Object.entries(state.aliases);
	const statusText = state.synced ? "11/22 05:00" : "11/21 05:00";
	const sourceRows = [
		["晴空銀行", "銀行帳戶", state.synced ? "沒有新明細" : "2 筆匯入"],
		["日光信用卡", "信用卡", state.synced ? "3 筆入帳" : "1 筆入帳、1 筆授權"],
		["隨身現金", "現金錢包", state.synced ? "沒有新明細" : "1 筆配對候選"],
		["Hermes", "手動暫存", state.matchedDraftId ? "1 筆配對候選" : `${state.drafts.length} 筆暫存`]
	];
	return `${header("同步與規則", "每天 05:00・Asia/Taipei・原型模擬", btn("重設示範資料", "reset-modal", "reset"))}
    <div class="section-grid"><div class="stack">
      <section class="panel"><div class="panel-heading"><h2>匯入紀錄</h2>${chip("模擬同步", "good")}</div><div class="panel-body"><div class="sync-summary">${bubble("sync")}<div><strong>${statusText} 批次已完成</strong><p class="muted">${state.synced ? "書店刷卡已入帳，並匯入一筆商店交易與一筆拉麵交易。" : "已匯入銀行明細、信用卡交易及授權紀錄。"}</p></div></div>
      <ul class="list-rows">${sourceRows.map(([name, type, value]) => rowDetail(name, type, value, "", type === "手動暫存" ? "brain" : type === "信用卡" ? "card" : "bank")).join("")}</ul>
      <div class="action-row">${state.synced ? navBtn("回到核對清單", "review", "inbox") : btn("模擬 11/22 05:00 同步", "run-sync", "sync", "primary")}</div></div></section>
    </div><div class="stack">
      <section class="panel"><div class="panel-heading"><h2>商店對應規則</h2>${chip(`${aliases.length} 條`)}</div><div class="panel-body">${aliases.length ? `<ul class="list-rows alias-table">${aliases.map(([memo, rule]) => `<li><div class="list-cell"><strong class="raw">${escapeHTML(memo)}</strong><small>${escapeHTML(rule.name)} · ${escapeHTML(rule.category)}</small></div><button class="btn subtle" type="button" data-action="remove-alias" data-memo="${escapeHTML(memo)}" aria-label="移除 ${escapeHTML(memo)} 的規則">移除</button></li>`).join("")}</ul>` : `<p class="muted">核對商店時，可以儲存規則讓相同備註自動分類。</p>`}</div></section>
      <section class="panel large-panel"><h2>Hermes 暫存</h2><p class="muted">保留消費備註，等入帳後確認是否為同一筆。</p>${btn("新增暫存", "draft-modal", "plus", "primary")}</section>
    </div></div>`;
}

function render() {
	document.title = `${sections[page].label} · em$`;
	renderSidebar();
	const content = { review: renderReview, spending: renderSpending, ledger: renderLedger, assets: renderAssets, sync: renderSync }[page]();
	main.innerHTML = `${content}<footer class="mobile-footer"><a class="btn subtle" href="../index.html">比較其他原型</a></footer>`;
}

function selectedCase() {
	return allCases().find(item => item.id === selection);
}

function showNotice(message, previous) {
	clearTimeout(noticeTimer);
	undo = previous;
	notification.hidden = false;
	notification.innerHTML = `${icon("check")}<span>${escapeHTML(message)}</span>${previous ? '<button type="button" data-action="undo-last">復原</button>' : ""}`;
	noticeTimer = setTimeout(
		() => {
			notification.hidden = true;
		},
		previous ? 12000 : 4500
	);
}

function update(message, mutate, beforeRender) {
	const prior = { state: structuredClone(state), tab, selection, mobileOpen };
	mutate();
	save();
	beforeRender?.();
	render();
	showNotice(message, prior);
}

function activateInspector() {
	const inspector = document.querySelector("#inspector");
	if (!inspector) return;
	inspector.focus({ preventScroll: true });
	if (matchMedia("(max-width: 830px)").matches && mobileOpen) inspector.scrollIntoView({ block: "start" });
}

function focusSelected() {
	document.querySelector(`[data-action="select-${selection}"]`)?.focus({ preventScroll: true });
}

function finishCase(outcome, message) {
	if (!selection) return;
	const id = selection;
	update(
		message,
		() => {
			state.outcomes[id] = outcome;
		},
		() => {
			selection = filteredCases("todo")[0]?.id;
			mobileOpen = Boolean(selection);
		}
	);
	if (selection) activateInspector();
	else document.querySelector("#page-title")?.focus();
}

function goCase(id, targetTab) {
	tab = targetTab;
	selection = id;
	mobileOpen = Boolean(id);
	if (page === "review") {
		render();
		if (id) activateInspector();
	} else {
		location.hash = "review";
	}
}

function showModal(title, content) {
	modal.innerHTML = `<header><h2 id="modal-title">${title}</h2><button class="btn icon-button" type="button" data-action="close-modal" aria-label="關閉">${icon("close")}</button></header>${content}`;
	modal.showModal();
	const firstField = modal.querySelector("input, textarea");
	if (firstField) firstField.focus();
}

function modalButtons(label, glyph) {
	return `<div class="action-row">${btn("取消", "close-modal")}<button class="btn primary" type="submit">${icon(glyph)}${label}</button></div>`;
}

function showDraft() {
	showModal(
		"新增 Hermes 暫存",
		`<p class="muted">這是原型中的手動輸入，消費確認前會留在等待入帳。</p><form class="form" data-form="draft"><label class="field"><span>消費備註</span><textarea name="memo" required maxlength="120" placeholder="例如：跟同學吃拉麵，刷卡 170 元"></textarea></label><div class="form-grid">${field("金額（NT$）", "amount", "", 'type="number" min="1" max="999999" step="1" required')}${field("消費日期", "date", DAY, `type="date" max="${DAY}" required`)}</div>${modalButtons("儲存暫存", "plus")}</form>`
	);
}

function showRepayment() {
	const amounts = confirmedReimbursement();
	if (!amounts.remaining) return;
	const today = state.synced ? "2026-11-22" : DAY;
	showModal(
		"登記校方回款",
		`<p class="muted">目前尚未收回 ${nt(amounts.remaining)}，可登記分次回款。</p><form class="form" data-form="repayment"><div class="form-grid">${field("實際回款（NT$）", "amount", Math.min(1250, amounts.remaining), `type="number" min="1" max="${amounts.remaining}" step="1" required`)}${field("回款日期", "date", today, `type="date" min="${records[2].date}" max="${today}" required`)}</div>${modalButtons("登記回款", "check")}</form>`
	);
}

function runSync() {
	if (state.synced) return;
	const alias = state.aliases[exampleMemo];
	const detail = alias ? `河岸書店已入帳，另有 1 筆商店交易套用既有規則。` : `河岸書店已入帳，另有 1 筆商店交易待確認。`;
	update(detail, () => {
		state.synced = true;
		state.autoMerchant = alias ? { ...alias } : false;
		state.matchedDraftId = state.drafts.find(draft => draft.date === bankRamen.date && draft.amount === bankRamen.amount)?.id ?? null;
	});
	document.querySelector("#page-title")?.focus();
}

function distributeButton(action, button) {
	if (action.startsWith("select-")) {
		selection = action.slice(7);
		mobileOpen = true;
		render();
		if (matchMedia("(max-width: 830px)").matches) activateInspector();
		else focusSelected();
		return;
	}
	if (action.startsWith("tab-") || action.startsWith("period-") || action.startsWith("ledger-")) {
		if (action.startsWith("tab-")) {
			tab = action.slice(4);
			mobileOpen = false;
		} else if (action.startsWith("period-")) period = action.slice(7);
		else ledgerFilter = action.slice(7);
		render();
		document.querySelector(`[data-action="${action}"]`)?.focus({ preventScroll: true });
		return;
	}
	switch (action) {
		case "draft-modal":
			showDraft();
			break;
		case "repay-modal":
			showRepayment();
			break;
		case "close-modal":
			modal.close();
			break;
		case "reset-modal":
			showModal("重設示範資料", `<p class="muted">回到原始的核對清單，清除這個瀏覽器中的示範變更。</p><form data-form="reset">${modalButtons("重設資料", "reset")}</form>`);
			break;
		case "delete-draft-modal":
			showModal("刪除此筆暫存？", `<p class="muted">尚未配對的備註會從等待入帳清單移除。</p><form data-form="delete-draft">${modalButtons("刪除暫存", "check")}</form>`);
			break;
		case "run-sync":
			runSync();
			break;
		case "remove-alias":
			update("已移除商店規則。", () => {
				delete state.aliases[button.dataset.memo];
			});
			break;
		case "close-inspector":
			mobileOpen = false;
			render();
			focusSelected();
			document.querySelector(`[data-action="select-${selection}"]`)?.scrollIntoView({ block: "nearest" });
			break;
		case "skip": {
			const current = filteredCases("todo");
			const index = current.findIndex(item => item.id === selection);
			if (current.length < 2) {
				showNotice("這是目前最後一筆待核對。您可以稍後回來處理。");
				return;
			}
			selection = current[(index + 1) % current.length].id;
			render();
			activateInspector();
			break;
		}
		case "skip-meal":
			finishCase({ amount: 0 }, "已標記這餐未用餐。");
			break;
		case "go-meal":
			goCase("meal-1", status(records[3]));
			break;
		case "go-reimb":
			goCase("reimb-1", status(records[2]));
			break;
		case "go-waiting":
			goCase(undefined, "waiting");
			break;
		case "undo-case": {
			const item = selectedCase();
			if (!item) return;
			update(
				"已放回待核對清單。",
				() => {
					const outcome = state.outcomes[item.id];
					if (outcome?.addedAlias) {
						if (outcome.previousAlias) state.aliases[item.title] = outcome.previousAlias;
						else delete state.aliases[item.title];
					}
					delete state.outcomes[item.id];
				},
				() => {
					tab = "todo";
				}
			);
			activateInspector();
			break;
		}
		case "undo-last":
			if (!undo) return;
			({ state, tab, selection, mobileOpen } = undo);
			save();
			render();
			showNotice("已復原上一步。");
			if (page === "review" && mobileOpen) activateInspector();
			else document.querySelector("#page-title")?.focus();
			break;
	}
}

function processForm(form) {
	const data = new FormData(form);
	const item = selectedCase();
	const kind = form.dataset.form;
	if (kind === "merchant") {
		const name = String(data.get("name")).trim();
		if (!name) {
			form.elements.name.setCustomValidity("請輸入商店名稱。");
			form.reportValidity();
			return;
		}
		const category = data.get("category");
		const addedAlias = data.has("alias");
		const previousAlias = state.aliases[item.title];
		const meal = category === "餐飲" ? item.meal : undefined;
		const result = { name, category, meal, addedAlias, previousAlias };
		const id = selection;
		update(
			addedAlias ? "交易已分類，並儲存商店規則。" : "交易已分類。",
			() => {
				if (addedAlias) state.aliases[item.title] = { name, category };
				state.outcomes[id] = result;
			},
			() => {
				selection = filteredCases("todo")[0]?.id;
				mobileOpen = Boolean(selection);
			}
		);
		if (selection) activateInspector();
		else document.querySelector("#page-title")?.focus();
	} else if (kind === "transfer") finishCase({ linked: true }, "已合併為本人互轉，本次支出增加 NT$0。");
	else if (kind === "reimb") finishCase({ school: Number(data.get("school")) }, `已登記個人自付與 ${nt(Number(data.get("school")))} 待收代墊。`);
	else if (kind === "meal") finishCase({ amount: Number(data.get("amount")) }, "已補記這餐的花費。");
	else if (kind === "match") finishCase({ linked: true }, "Hermes 暫存與卡片紀錄已合併為一筆。");
	else if (kind === "draft") {
		const title = String(data.get("memo")).trim();
		if (!title) {
			form.elements.memo.setCustomValidity("請輸入消費備註。");
			form.reportValidity();
			return;
		}
		const record = { id: `hermes-${Date.now()}`, type: "hermes", title, source: "Hermes", date: data.get("date"), time: "19:00", amount: Number(data.get("amount")) };
		modal.close();
		update("已加入等待入帳，可從核對清單查看。", () => {
			state.drafts.push(record);
		});
	} else if (kind === "repayment") {
		modal.close();
		const amount = Number(data.get("amount"));
		update(`已回收 ${nt(amount)}，代墊餘額已更新。`, () => {
			state.repayments.push({ amount, date: data.get("date") });
		});
	} else if (kind === "delete-draft") {
		modal.close();
		update("已刪除暫存。", () => {
			state.drafts = state.drafts.filter(draft => draft.id !== item.id);
		});
	} else if (kind === "reset") {
		modal.close();
		state = initialState();
		tab = "todo";
		period = "week";
		ledgerFilter = "all";
		mobileOpen = false;
		selection = records[0].id;
		save();
		render();
		showNotice("已回到原始示範資料。");
	}
}

document.addEventListener("click", event => {
	const button = event.target.closest("[data-action]");
	if (button) distributeButton(button.dataset.action, button);
});
document.addEventListener("submit", event => {
	if (!event.target.matches("form[data-form]")) return;
	event.preventDefault();
	processForm(event.target);
});
document.addEventListener("input", event => {
	if (event.target.name === "school") {
		const current = selectedCase();
		document.querySelector("#split-preview").value = Math.max(0, current.amount - Number(event.target.value));
	}
	if (event.target.name === "name" || event.target.name === "memo") event.target.setCustomValidity("");
});
window.addEventListener("hashchange", () => {
	page = route();
	render();
	if (page === "review" && mobileOpen && selection) activateInspector();
	else {
		document.querySelector("#page-title")?.focus({ preventScroll: true });
		window.scrollTo(0, 0);
	}
});
render();
