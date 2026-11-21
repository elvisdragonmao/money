"use strict";

const storageKey = "em-dollar-prototype-flows-v1";
const day = "2026-11-21";
const goal = 1_000_000;
const formatNumber = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
const fmt = value => formatNumber.format(value);
const money = value => `NT$ ${fmt(Math.abs(value))}`;
const signed = value => `${value > 0 ? "+" : value < 0 ? "−" : ""}${money(value)}`;
const escapeHtml = value =>
	String(value).replace(
		/[&<>"']/g,
		character =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;"
			})[character]
	);
const shortDate = date => date.slice(-5).replace("-", "/");
const categoryNames = ["餐飲", "交通", "學習", "購物", "服務", "其他"];
const mealNames = ["早餐", "午餐", "晚餐", "宵夜"];
const routes = ["flows", "activity", "analysis", "accounts"];
const periods = {
	day: { title: "日", label: "11/21", start: "2026-11-21" },
	week: { title: "週", label: "11/16–11/21", start: "2026-11-16" },
	month: { title: "月", label: "11/01–11/21", start: "2026-11-01" }
};
const balances = [
	{ id: "bank", label: "生活帳戶", type: "台幣銀行帳戶", amount: 184680, currency: "TWD", rate: 1 },
	{ id: "saving", label: "儲蓄帳戶", type: "台幣銀行帳戶", amount: 72000, currency: "TWD", rate: 1 },
	{ id: "cash", label: "現金錢包", type: "現金", amount: 8600, currency: "TWD", rate: 1 },
	{ id: "wallet", label: "電子錢包", type: "支付餘額", amount: 4800, currency: "TWD", rate: 1 },
	{ id: "usd", label: "美金帳戶", type: "外幣存款", amount: 200, currency: "USD", rate: 32 },
	{ id: "crypto", label: "鏈上錢包", type: "數位資產", amount: 80, currency: "USDC", rate: 32 }
];
const startingPostedDebt = 11440;
const cardAuthorization = 420;
const position = { cost: 12000, value: 12800 };
const advance = { total: 7200, initialReceived: 2400 };
const expense = (id, date, label, amount, category, account, meal = "", time = "") => ({
	id,
	date,
	label,
	amount,
	category,
	account,
	meal,
	time,
	group: "expense",
	status: "已入帳"
});
const events = [
	{
		id: "withdrawal",
		date: day,
		time: "09:18",
		label: "ATM 提款",
		amount: 1500,
		group: "transfer",
		account: "生活帳戶 · 現金錢包",
		status: "待配對",
		from: "生活帳戶",
		to: "現金錢包",
		tone: "green",
		filter: ["bank", "cash"],
		lane: "提款"
	},
	{
		id: "advance",
		date: "2026-11-20",
		time: "14:08",
		label: "校園活動器材",
		amount: 7200,
		group: "advance",
		account: "生活帳戶 · 學校",
		status: "部分收回",
		from: "生活帳戶",
		to: "學校應收款",
		tone: "gold",
		filter: ["bank"],
		lane: "代墊"
	},
	{
		id: "settlement",
		date: "2026-11-19",
		time: "07:30",
		label: "信用卡帳單繳款",
		amount: 8230,
		group: "settlement",
		account: "生活帳戶 · 信用卡",
		status: "已配對",
		from: "生活帳戶",
		to: "信用卡",
		tone: "violet",
		filter: ["bank", "card"],
		lane: "繳款"
	},
	{
		id: "card",
		date: day,
		time: "11:03",
		label: "城際客運",
		amount: cardAuthorization,
		group: "expense",
		category: "交通",
		account: "信用卡",
		status: "待入帳"
	},
	{
		id: "unknown",
		date: day,
		time: "12:01",
		label: "TW *M-1847",
		amount: 185,
		group: "expense",
		category: "待分類",
		account: "信用卡",
		status: "待確認"
	},
	{
		id: "move",
		date: "2026-11-18",
		time: "10:25",
		label: "轉入儲蓄帳戶",
		amount: 4000,
		group: "transfer",
		account: "生活帳戶 · 儲蓄帳戶",
		status: "已配對",
		from: "生活帳戶",
		to: "儲蓄帳戶",
		tone: "blue",
		filter: ["bank", "saving"],
		lane: "互轉"
	},
	{
		id: "split",
		date: "2026-11-18",
		time: "18:25",
		label: "與小林結算",
		amount: 180,
		group: "split",
		account: "生活帳戶 · 小林",
		status: "已入帳",
		from: "生活帳戶",
		to: "小林",
		tone: "gold",
		filter: ["bank"],
		lane: "分帳"
	},
	{
		id: "salary",
		date: "2026-11-19",
		label: "設計接案入款",
		amount: 16800,
		group: "income",
		account: "生活帳戶",
		category: "工作",
		status: "已入帳"
	},
	{
		id: "reward",
		date: "2026-11-16",
		label: "代購刷卡回饋",
		amount: 72,
		group: "income",
		account: "生活帳戶",
		category: "信用卡回饋",
		status: "已入帳"
	},
	{
		id: "payback",
		date: day,
		time: "10:05",
		label: "學校第一筆核銷",
		amount: 2400,
		group: "reimbursement",
		account: "生活帳戶 · 學校",
		status: "已入帳"
	},
	expense("break21", day, "巷口早餐", 65, "餐飲", "現金錢包", "早餐", "08:08"),
	expense("dinner21", day, "家庭便當", 120, "餐飲", "電子錢包", "晚餐", "18:42"),
	expense("break20", "2026-11-20", "巷口早餐", 75, "餐飲", "現金錢包", "早餐"),
	expense("lunch20", "2026-11-20", "學生活動中心", 110, "餐飲", "信用卡", "午餐"),
	expense("dinner20", "2026-11-20", "麵食館", 135, "餐飲", "信用卡", "晚餐"),
	expense("break19", "2026-11-19", "飯糰攤", 55, "餐飲", "現金錢包", "早餐"),
	expense("lunch19", "2026-11-19", "學生活動中心", 95, "餐飲", "信用卡", "午餐"),
	expense("late19", "2026-11-19", "便利商店", 59, "餐飲", "電子錢包", "宵夜"),
	expense("books17", "2026-11-17", "設計基礎教材", 580, "學習", "信用卡"),
	expense("train18", "2026-11-18", "通勤車票", 88, "交通", "電子錢包"),
	expense("break12", "2026-11-12", "巷口早餐", 80, "餐飲", "現金錢包", "早餐"),
	expense("lunch12", "2026-11-12", "小館日常", 165, "餐飲", "信用卡", "午餐"),
	expense("dinner12", "2026-11-12", "家庭便當", 125, "餐飲", "信用卡", "晚餐"),
	expense("books10", "2026-11-10", "紙本工具書", 340, "學習", "信用卡"),
	expense("shop06", "2026-11-06", "桌面配件", 720, "購物", "信用卡"),
	expense("server05", "2026-11-05", "雲端主機", 190, "服務", "信用卡"),
	{
		id: "salary05",
		date: "2026-11-05",
		label: "工作室請款",
		amount: 9100,
		group: "income",
		account: "生活帳戶",
		category: "工作",
		status: "已入帳"
	}
];
const laneEvents = ["withdrawal", "advance", "settlement", "move", "split"];
const trackedMeals = ["2026-11-12", "2026-11-19", "2026-11-20", day];

function initialState() {
	return {
		withdrawalPaired: false,
		merchant: null,
		reimbursements: [],
		skipped: [],
		mealEntries: [],
		hermes: [],
		synced: false
	};
}

function readState() {
	try {
		return { ...initialState(), ...JSON.parse(localStorage.getItem(storageKey)) };
	} catch {
		return initialState();
	}
}

let state = readState();
let selected = "withdrawal";
let accountFilter = "all";
let activityFilter = "all";
let period = "week";
let noticeTimer;
let dialogOrigin;
const main = document.querySelector("#main");
const dialog = document.querySelector("#dialog");
const notice = document.querySelector("#notice");

function save() {
	try {
		localStorage.setItem(storageKey, JSON.stringify(state));
	} catch {
		// The current session remains usable when storage is unavailable.
	}
}

function announce(message) {
	clearTimeout(noticeTimer);
	notice.textContent = message;
	notice.classList.add("visible");
	noticeTimer = setTimeout(() => notice.classList.remove("visible"), 4700);
}

function getRoute() {
	const hash = location.hash.slice(1);
	return routes.includes(hash) ? hash : "flows";
}

function received() {
	return advance.initialReceived + state.reimbursements.reduce((sum, item) => sum + item.amount, 0);
}

function remaining() {
	return advance.total - received();
}

function eventList() {
	return [
		...events.map(item => {
			if (item.id === "withdrawal" && state.withdrawalPaired) return { ...item, status: "已配對" };
			if (item.id === "advance" && remaining() === 0) return { ...item, status: "全數收回" };
			if (item.id === "card" && state.synced) return { ...item, status: "已入帳" };
			if (item.id === "unknown" && state.merchant) {
				return { ...item, label: state.merchant.name, category: state.merchant.category, meal: state.merchant.meal, status: "已確認" };
			}
			return item;
		}),
		...state.mealEntries,
		...state.reimbursements.map((item, index) => ({
			...item,
			id: `reimbursement-${index}`,
			label: "新增學校核銷",
			group: "reimbursement",
			account: "生活帳戶 · 學校",
			status: "已入帳"
		})),
		...state.hermes
			.filter(item => !item.matched)
			.map(item => ({
				...item,
				group: "note",
				category: "待比對",
				account: "Hermes · 信用卡",
				status: "待比對"
			}))
	].sort((a, b) => b.date.localeCompare(a.date) || (b.time || "00:00").localeCompare(a.time || "00:00"));
}

function totals() {
	const returned = received() - advance.initialReceived;
	const manualExpense = state.mealEntries.reduce((sum, item) => sum + item.amount, 0);
	const liquid = balances.filter(item => item.currency === "TWD").reduce((sum, item) => sum + item.amount, 0) + returned - manualExpense;
	const foreign = balances.filter(item => item.currency !== "TWD").reduce((sum, item) => sum + item.amount * item.rate, 0);
	const pendingReserve = state.synced ? 0 : cardAuthorization;
	const postedDebt = startingPostedDebt + (state.synced ? cardAuthorization : 0);
	const cardCommitment = postedDebt + pendingReserve;
	return {
		liquid,
		foreign,
		pendingReserve,
		postedDebt,
		available: liquid - cardCommitment,
		net: liquid + foreign - cardCommitment + remaining() + position.value
	};
}

function badge(status) {
	const kind = status.startsWith("待") || status === "部分收回" ? "pending" : "";
	return `<span class="pill ${kind}">${escapeHtml(status)}</span>`;
}

function hero() {
	const values = totals();
	const percent = (values.net / goal) * 100;
	return `
    <section class="hero" aria-label="資產總覽">
      <div class="hero-main">
        <h2>估計淨資產</h2>
        <strong class="hero-total num"><span class="money-prefix">NT$</span>${fmt(values.net)}</strong>
        <small>含應收款及部位估值 · 已扣應付與刷卡保留額</small>
      </div>
      <div class="hero-mid">
        <p><small>手頭可用台幣</small><strong class="num">${money(values.liquid)}</strong></p>
        <p><small>預留卡費後</small><strong class="num">${money(values.available)}</strong></p>
      </div>
      <div class="hero-goal">
        <h2>大四畢業存款目標</h2>
        <strong>${percent.toFixed(1)}%</strong>
        <progress class="progress" value="${Math.min(100, percent)}" max="100" aria-label="百萬目標進度"></progress>
        <small>距 NT$ 1,000,000 還差 ${money(Math.max(0, goal - values.net))}</small>
      </div>
    </section>`;
}

function pageHead(title, description, actions) {
	return `<div class="page-head"><div><h1>${title}</h1><p>${description}</p></div><div class="actions">${actions}</div></div>`;
}

function menu(items, action, current, label) {
	return `<div class="chips" role="group" aria-label="${label}">${items
		.map(([key, name]) => `<button class="chip" type="button" data-action="${action}" data-value="${key}" aria-pressed="${key === current}">${name}</button>`)
		.join("")}</div>`;
}

function flowMap(list) {
	const rows = laneEvents.map(id => list.find(item => item.id === id)).filter(item => accountFilter === "all" || item.filter.includes(accountFilter));
	return `
    <section class="card flow-map" aria-labelledby="flow-map-title">
      <div class="section-head"><h2 id="flow-map-title">帳戶流向</h2><small>11/16–11/21</small></div>
      ${menu(
				[
					["all", "全部"],
					["bank", "生活帳戶"],
					["saving", "儲蓄"],
					["cash", "現金"],
					["card", "信用卡"]
				],
				"flow-filter",
				accountFilter,
				"依帳戶篩選"
			)}
      <div class="flow-rows">
        ${rows
					.map(
						item => `
          <button type="button" class="flow-lane" data-tone="${item.tone}" data-action="select-flow"
            data-value="${item.id}" aria-pressed="${selected === item.id}" aria-controls="flow-detail"
            aria-label="${item.lane}，${item.from} 到 ${item.to}，${money(item.amount)}">
            <span class="node">${item.from}</span>
            <span class="path"><strong class="num">${money(item.amount)}</strong><span aria-hidden="true"></span><small>${item.lane}</small></span>
            <span class="node">${item.to}</span>
          </button>`
					)
					.join("")}
      </div>
    </section>`;
}

function legRows(rows) {
	return `<div class="legs">${rows
		.map(
			([mark, label, description, amount]) => `
    <div class="leg">
      <span class="leg-mark" aria-hidden="true">${mark}</span>
      <div><strong>${label}</strong><small>${description}</small></div>
      <strong class="num ${amount < 0 ? "negative" : "positive"}">${signed(amount)}</strong>
    </div>`
		)
		.join("")}</div>`;
}

function effects(first, second) {
	return `<div class="effect"><span>${first[0]} <strong>${first[1]}</strong></span><span>${second[0]} <strong>${second[1]}</strong></span></div>`;
}

function transactionDetail(item) {
	if (!item) return `<p class="empty">選擇一筆交易查看明細。</p>`;
	if (item.group === "transfer") {
		const withdrawal = item.id === "withdrawal";
		return `
      <p class="detail-copy">${withdrawal ? "銀行扣款和錢包現金增加的時間及金額相符。" : "同名帳戶的兩筆銀行交易已合併為同一筆資金移動。"}</p>
      ${legRows([
				["−", item.from, `${shortDate(item.date)} ${item.time} · 銀行轉出`, -item.amount],
				["+", item.to, `${shortDate(item.date)} ${withdrawal ? "09:20 · 現金紀錄" : "10:26 · 銀行轉入"}`, item.amount]
			])}
      ${effects(["實際支出", money(0)], ["淨資產影響", money(0)])}
      ${item.status === "待配對" ? '<div class="actions"><button class="button primary" data-action="pair">確認是同一筆</button></div>' : '<p class="summary-note">兩筆分錄共用同一個交易事件，合計支出為 0。</p>'}`;
	}

	if (item.group === "advance") {
		return `
      <p class="detail-copy">以應收款追蹤器材費。每筆款項收回時，銀行餘額同步增加。</p>
      ${legRows([
				["−", "生活帳戶", "11/20 · 銀行轉出", -advance.total],
				["+", "學校應收款", "11/20 · 建立代墊", advance.total],
				["+", "已收回", `${1 + state.reimbursements.length} 筆核銷 · 收入生活帳戶`, received()]
			])}
      ${effects(["尚待收回", money(remaining())], ["個人支出", money(0)])}
      <div class="actions">
        ${remaining() ? '<button class="button primary" data-action="repay-open">登記一筆收回</button>' : ""}
        <button class="button" data-action="repay-history">核銷明細</button>
      </div>`;
	}

	if (item.group === "settlement") {
		return `
      <p class="detail-copy">這筆款項沖銷信用卡負債。每筆刷卡費用歸在原消費日期。</p>
      ${legRows([
				["−", "生活帳戶", "11/19 07:30 · 帳單自動扣款", -item.amount],
				["−", "信用卡應付", "11/19 08:05 · 銀行確認繳款", -item.amount]
			])}
      ${effects(["現金流", signed(-item.amount)], ["新增支出", money(0)])}`;
	}

	if (item.group === "split") {
		return `
      <p class="detail-copy">兩筆互相代付的金額在一次轉帳中抵銷。</p>
      ${legRows([
				["−", "小林代付晚餐", "個人餐飲 · 11/18", -300],
				["+", "我代付車票", "收回小林應付的車資 · 11/18", 120]
			])}
      ${effects(["實際轉出", signed(-180)], ["個人支出", money(300)])}`;
	}

	if (item.group === "note") {
		return `<p class="detail-copy">等待同步出現相同商家及金額的信用卡明細。此備忘目前不計入金額。</p>
      ${item.memo ? `<p class="summary-note">${escapeHtml(item.memo)}</p>` : ""}
      ${legRows([["…", "Hermes 模擬收件", `${shortDate(item.date)} · 待比對`, -item.amount]])}
      ${effects(["已確認支出", money(0)], ["備忘金額", money(item.amount)])}`;
	}

	if (item.id === "unknown") {
		const merchant = state.merchant;
		return `
      <p class="detail-copy">銀行原始備註為 <strong>TW *M-1847</strong>。${merchant ? "已確認商家和用途。" : "款項已入帳，請補上商家與用途。"}</p>
      ${legRows([["−", "信用卡", "11/21 12:01 · 已入帳", -item.amount]])}
      ${effects(["分類", escapeHtml(item.category)], ["支出", money(item.amount)])}
      ${merchant?.alias ? '<p class="summary-note">已儲存商家對照，下次相同備註會套用此名稱。</p>' : ""}
      <div class="actions"><button class="button primary" data-action="merchant-open">${merchant ? "編輯商家分類" : "確認商家與分類"}</button></div>`;
	}

	if (item.id === "card") {
		const note = state.hermes.find(entry => entry.matched);
		return `
      <p class="detail-copy">${state.synced ? "模擬發卡行已確認入帳。後續帳單扣款只沖銷應付款。" : "已授權的刷卡預估先扣除可用餘額，等發卡行入帳後才列入已確認支出。"}</p>
      ${legRows([
				["−", "信用卡消費", "11/21 11:03 · 交易日", -item.amount],
				[state.synced ? "+" : "…", "信用卡應付", state.synced ? "11/22 05:00 · 入帳" : "等待發卡行入帳", item.amount]
			])}
      ${effects(["已確認支出", money(state.synced ? item.amount : 0)], ["銀行扣款", "尚未扣款"])}
      ${note ? '<p class="summary-note">已和 Hermes 備忘合併，這筆只會算一次。</p>' : ""}
      ${state.synced ? "" : '<div class="actions"><button class="button" data-action="sync-open">查看同步狀態</button></div>'}`;
	}

	const label = item.group === "reimbursement" ? "代墊收回" : item.category;
	const amount = item.group === "expense" ? -item.amount : item.amount;
	return `
    ${legRows([[amount < 0 ? "−" : "+", escapeHtml(item.account), `${shortDate(item.date)} ${item.time || ""} · ${item.status}`, amount]])}
    ${effects(["分類", escapeHtml(label)], [item.group === "income" ? "本期收入" : "實際支出", money(amount < 0 || item.group === "income" ? item.amount : 0)])}`;
}

function detailCard(item) {
	return `<section class="card detail" id="flow-detail" aria-live="polite" aria-label="所選資金事件">
    <div class="section-head"><h2>${escapeHtml(item.label)}</h2>${badge(item.status)}</div>
    ${transactionDetail(item)}
  </section>`;
}

const groupName = {
	transfer: "帳戶互轉",
	expense: "個人支出",
	advance: "學校代墊",
	settlement: "信用卡繳款",
	split: "分帳結算",
	income: "收入",
	reimbursement: "應收款收回",
	note: "備忘"
};

function activityTable(list) {
	return `
    <div class="table-head" aria-hidden="true"><span>交易日</span><span>事件</span><span>帳戶</span><span class="right">金額</span><span class="right">狀態</span></div>
    ${
			list.length
				? list
						.map(item => {
							const direction = ["income", "reimbursement"].includes(item.group) ? 1 : -1;
							const amountLabel = item.group === "transfer" || item.group === "note" ? money(item.amount) : signed(direction * item.amount);
							return `<button class="record" type="button" data-action="record" data-value="${item.id}">
        <span>${shortDate(item.date)} <small>${item.time || ""}</small></span>
        <span><strong class="record-title">${escapeHtml(item.label)}</strong><small>${escapeHtml(item.category && item.category !== "待分類" ? item.category : groupName[item.group])}</small></span>
        <span>${escapeHtml(item.account)}</span>
        <strong class="right num ${direction > 0 ? "positive" : ""}">${amountLabel}</strong>
        <span class="right">${badge(item.status)}</span>
      </button>`;
						})
						.join("")
				: '<p class="empty">這個篩選條件目前沒有交易。</p>'
		}`;
}

function flowPage(list) {
	const item = list.find(event => event.id === selected) || list.find(event => event.id === "withdrawal");
	const pending = list.filter(event => event.status.startsWith("待")).length;
	return `
    ${pageHead("資金流向", "追蹤帳戶餘額、卡費與尚待收回的款項。", `<a class="button" href="#activity" data-pending-link>查看待處理 ${pending}</a><button type="button" class="button primary" data-action="hermes-open">＋ Hermes 記一筆</button>`)}
    ${hero()}
    <div class="split-cols">${flowMap(list)}${detailCard(item)}</div>
    <section class="card wide">
      <div class="section-head"><h2>最近交易</h2><a class="link-button" href="#activity" data-all-link>全部交易</a></div>
      ${activityTable(list.slice(0, 6))}
    </section>`;
}

function activityPage(list) {
	const isPending = item => item.status.startsWith("待");
	const filterItems = [
		["all", "全部"],
		["pending", `待處理 ${list.filter(isPending).length}`],
		["expense", "個人支出"],
		["movement", "資金移動"],
		["income", "收入"]
	];
	const movementGroups = ["transfer", "settlement", "advance", "reimbursement", "split"];
	const filtered = list.filter(
		item => activityFilter === "all" || item.group === activityFilter || (activityFilter === "pending" && isPending(item)) || (activityFilter === "movement" && movementGroups.includes(item.group))
	);
	return `
    ${pageHead("交易明細", "檢查來源、入帳日和對帳狀態。", '<button type="button" class="button primary" data-action="hermes-open">＋ Hermes 記一筆</button>')}
    <section class="card">
      <div class="section-head">
        ${menu(filterItems, "activity-filter", activityFilter, "依狀態篩選交易")}
        <small>${filtered.length} 筆</small>
      </div>
      ${activityTable(filtered)}
    </section>`;
}

function missingMeals(list, start) {
	return trackedMeals
		.filter(date => date >= start)
		.flatMap(date =>
			mealNames
				.slice(0, 3)
				.filter(meal => !list.some(item => item.date === date && item.meal === meal))
				.filter(meal => !state.skipped.includes(`${date}|${meal}`))
				.map(meal => [date, meal])
		)
		.reverse();
}

function analysisPage(list) {
	const current = periods[period];
	const scoped = list.filter(item => item.date >= current.start);
	const confirmed = scoped.filter(item => item.group === "expense" && item.status !== "待入帳");
	if (scoped.some(item => item.id === "split")) {
		confirmed.push({ category: "餐飲", amount: 300, meal: "晚餐" });
	}
	const income = scoped.filter(item => item.group === "income");
	const spending = confirmed.reduce((sum, item) => sum + item.amount, 0);
	const revenue = income.reduce((sum, item) => sum + item.amount, 0);
	const categories = [...categoryNames, "待分類"]
		.map(name => [name, confirmed.filter(item => item.category === name).reduce((sum, item) => sum + item.amount, 0)])
		.filter(([, amount]) => amount)
		.sort((a, b) => b[1] - a[1]);
	const meals = confirmed
		.filter(item => item.meal)
		.map(item => item.amount)
		.sort((a, b) => a - b);
	const midpoint = Math.floor(meals.length / 2);
	const median = meals.length % 2 ? meals[midpoint] : (meals[midpoint - 1] + meals[midpoint]) / 2;
	const missing = missingMeals(confirmed, current.start);
	const pending = scoped.filter(item => item.status === "待入帳").reduce((sum, item) => sum + item.amount, 0);
	return `
    ${pageHead(
			"收支分析",
			"以消費日統計實際花費，分開查看待入帳金額。",
			`<div class="period actions">${menu(
				Object.entries(periods).map(([key, value]) => [key, value.title]),
				"period",
				period,
				"分析期間"
			)}<span class="period-label">${current.label}</span></div>`
		)}
    <section class="summary-cards" aria-label="本期收入與花費">
      <div class="metric card"><h2>已確認支出</h2><strong class="num">${money(spending)}</strong><small>待入帳刷卡 ${money(pending)}</small></div>
      <div class="metric card"><h2>本期收入</h2><strong class="num">${money(revenue)}</strong><small>回饋 ${money(income.filter(item => item.category === "信用卡回饋").reduce((sum, item) => sum + item.amount, 0))} · 其餘為工作收入</small></div>
      <div class="metric card"><h2>收支差額</h2><strong class="num ${revenue >= spending ? "positive" : "negative"}">${signed(revenue - spending)}</strong><small>排除互轉、信用卡繳款和應收款收回</small></div>
    </section>
    <div class="split-cols">
      <section class="card" aria-label="支出分類">
        <div class="section-head"><h2>花在哪裡</h2></div>
        ${
					categories.length
						? categories
								.map(
									([name, amount]) => `
          <div class="bar-row">
            <span>${name}</span><span class="bar" aria-hidden="true"><span style="width:${(amount / spending) * 100}%"></span></span>
            <strong class="num">${money(amount)}</strong>
          </div>`
								)
								.join("")
						: '<p class="empty">這段期間沒有已確認支出。</p>'
				}
      </section>
      <section class="card" aria-label="餐飲分析">
        <div class="section-head"><h2>餐飲紀錄</h2></div>
        <div class="meal-median"><strong class="num">${meals.length ? money(median) : "—"}</strong><span class="dim">每餐中位數 · ${meals.length} 餐</span></div>
        <h3>缺少紀錄 · ${missing.length} 餐</h3>
        ${
					missing.length
						? missing
								.map(
									([date, meal]) => `
          <div class="missing-row">
            <div><strong>${meal}</strong><small>${shortDate(date)}</small></div>
            <button class="button" data-action="meal-open" data-value="${date}|${meal}" aria-label="處理 ${shortDate(date)} ${meal}">處理</button>
          </div>`
								)
								.join("")
						: '<p class="summary-note">已追蹤日期的三餐都有處理結果。</p>'
				}
        <p class="summary-note"><small>缺餐以範例追蹤日期的三餐計算，宵夜為選填。</small></p>
      </section>
    </div>`;
}

function assetRow(label, detail, amount) {
	return `<div class="asset-row"><div><strong>${label}</strong><small>${detail}</small></div><span class="num">${amount}</span></div>`;
}

function accountsPage() {
	const returned = received() - advance.initialReceived;
	const spent = state.mealEntries.reduce((sum, item) => sum + item.amount, 0);
	const values = totals();
	return `
    ${pageHead("帳戶與資產", "以台幣彙總資產，保留原幣金額與估值方式。", '<button type="button" class="button" data-action="sync-open">資料來源</button>')}
    ${hero()}
    <div class="split-cols">
      <section class="card" aria-label="帳戶餘額">
        <div class="section-head"><h2>帳戶餘額</h2><small>匯率為原型參考值</small></div>
        ${balances
					.map(item =>
						assetRow(
							item.label,
							item.currency === "TWD" ? item.type : `${item.type} · ${item.currency} ${fmt(item.amount)} · 1 ${item.currency} ≈ NT$ ${fmt(item.rate)}`,
							money(item.amount * item.rate + (item.id === "bank" ? returned : item.id === "cash" ? -spent : 0))
						)
					)
					.join("")}
      </section>
      <section class="card" aria-label="負債、應收與部位">
        <div class="section-head"><h2>負債、應收與部位</h2></div>
        ${assetRow("信用卡應付", "已入帳但尚未繳款", signed(-values.postedDebt))}
        ${assetRow("刷卡授權保留", "尚待發卡行入帳", signed(-values.pendingReserve))}
        ${assetRow("學校應收款", `已收回 ${money(received())} / ${money(advance.total)}`, money(remaining()))}
        ${assetRow("Polymarket 部位", `成本 ${money(position.cost)} · 未實現損益 ${signed(position.value - position.cost)}`, money(position.value))}
        <div class="actions">
          <button type="button" class="button" data-action="repay-history">核銷明細</button>
          <button type="button" class="button" data-action="position-open">查看部位明細</button>
        </div>
      </section>
    </div>`;
}

function render(focusSelector) {
	const list = eventList();
	const route = getRoute();
	const page = { flows: flowPage, activity: activityPage, analysis: analysisPage, accounts: accountsPage }[route];
	document.querySelectorAll(".nav a").forEach(link => {
		if (link.hash === `#${route}`) link.setAttribute("aria-current", "page");
		else link.removeAttribute("aria-current");
	});
	document.querySelector("#sync-top-label").textContent = state.synced ? "11/22 05:00 已同步" : "05:00 已同步";
	main.innerHTML = page(list);
	if (focusSelector) main.querySelector(focusSelector)?.focus({ preventScroll: true });
}

function openDialog(title, content, origin) {
	if (!dialog.open) dialogOrigin = origin || document.activeElement;
	dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escapeHtml(title)}</h2><button type="button" class="close" data-action="close" aria-label="關閉">×</button></div>${content}`;
	if (!dialog.open) dialog.showModal();
	const target = dialog.querySelector("[autofocus]") || dialog.querySelector(".close");
	target.focus({ preventScroll: true });
}

dialog.addEventListener("close", () => {
	if (dialogOrigin?.isConnected) dialogOrigin.focus({ preventScroll: true });
	else if (!main.contains(document.activeElement)) main.focus({ preventScroll: true });
});

function modalAction(text, action) {
	return `<div class="actions" style="margin-top:16px"><button type="button" class="button primary" data-action="${action}">${text}</button></div>`;
}

function merchantDialog() {
	const merchant = state.merchant;
	openDialog(
		"確認商家與分類",
		`
    <p class="detail-copy">原始備註 TW *M-1847 · ${money(185)}。模擬推測為向陽食堂的午餐。</p>
    <form class="fields" data-form="merchant">
      <label class="field">店名<input name="name" required maxlength="60" value="${escapeHtml(merchant?.name || "向陽食堂")}" autofocus></label>
      <label class="field">分類
        <select name="category">${categoryNames.map(name => `<option${name === (merchant?.category || "餐飲") ? " selected" : ""}>${name}</option>`).join("")}</select>
      </label>
      <label class="field">餐別
        <select name="meal"><option value="">不指定</option>${mealNames.map(name => `<option${name === (merchant?.meal ?? "午餐") ? " selected" : ""}>${name}</option>`).join("")}</select>
      </label>
      <label class="field check"><input type="checkbox" name="alias"${merchant?.alias !== false ? " checked" : ""}>把原始備註和店名儲存成對照</label>
      <p class="error" hidden aria-live="polite"></p>
      <div class="actions"><button class="button primary">儲存分類</button></div>
    </form>`
	);
}

function repayDialog() {
	if (!remaining()) return;
	openDialog(
		"登記核銷款",
		`
    <p class="detail-copy">學校仍有 ${money(remaining())} 未匯入生活帳戶。</p>
    <form class="fields" data-form="reimbursement">
      <label class="field">本次收回金額（NT$）
        <input name="amount" type="number" required min="1" max="${remaining()}" value="${remaining()}" autofocus>
      </label>
      <label class="field">備註<input name="memo" maxlength="80" placeholder="例如：活動器材第二期核銷"></label>
      <div class="actions"><button class="button primary">確認收回</button></div>
    </form>`
	);
}

function repayHistory() {
	const list = [{ date: day, amount: advance.initialReceived, memo: "第一筆核銷" }, ...state.reimbursements];
	openDialog(
		"學校核銷明細",
		`
    <p class="detail-copy">原代墊 ${money(advance.total)} · 尚待收回 ${money(remaining())}</p>
    ${list.map(item => assetRow(escapeHtml(item.memo || "核銷入款"), `${shortDate(item.date)} · 生活帳戶`, signed(item.amount))).join("")}
    ${remaining() ? modalAction("登記一筆收回", "repay-open") : ""}`
	);
}

function mealDialog(value) {
	const [date, meal] = value.split("|");
	openDialog(
		`補記 ${shortDate(date)} ${meal}`,
		`
    <p class="detail-copy">補上一筆現金消費，或標記當天跳過這餐。</p>
    <form class="fields" data-form="meal" data-value="${value}">
      <label class="field">店名或摘要<input name="name" required maxlength="60" placeholder="例如：學校餐廳" autofocus></label>
      <label class="field">現金金額（NT$）<input name="amount" type="number" required min="1" max="8600"></label>
      <p class="error" hidden aria-live="polite"></p>
      <div class="actions"><button class="button primary">補上餐費</button><button type="button" class="button" data-action="meal-skip" data-value="${value}">這餐沒吃</button></div>
    </form>`
	);
}

function hermesDialog() {
	openDialog(
		"Hermes 記一筆",
		`
    <p class="detail-copy">模擬助理收到一筆刷卡備忘。本次同步會用商家和金額尋找明細。</p>
    <form class="fields" data-form="hermes">
      <label class="field">商家或摘要<input name="name" required maxlength="60" placeholder="城際客運" autofocus></label>
      <label class="field">刷卡金額（NT$）<input name="amount" type="number" required min="1" max="999999" placeholder="420"></label>
      <label class="field">備註<textarea name="memo" maxlength="240" rows="2" placeholder="例如：週末搭車，等信用卡帳單出現"></textarea></label>
      <p class="error" hidden aria-live="polite"></p>
      <div class="actions">
        <button class="button primary">建立待比對備忘</button>
        <button type="button" class="button" data-action="fill-hermes">填入待入帳示例</button>
      </div>
    </form>`
	);
}

function syncDialog() {
	const unmatched = state.hermes.filter(item => !item.matched).length;
	const source = (name, detail, status) => `<div class="sync-row"><div><strong>${name}</strong><small>${detail}</small></div>${badge(status)}</div>`;
	openDialog(
		"同步與資料來源",
		`
    <p class="detail-copy">每日 05:00（台北時間）同步為模擬情境。最近一批是 11/${state.synced ? "22" : "21"} 05:00。</p>
    ${source("生活／儲蓄帳戶", "範例銀行帳戶流水", "已同步")}
    ${source("信用卡", state.synced ? "城際客運已於 11/22 入帳" : "有 1 筆授權待入帳", state.synced ? "已同步" : "待入帳")}
    ${source("Hermes", `${unmatched} 筆待比對 · ${state.hermes.length - unmatched} 筆已合併`, unmatched ? "待比對" : "已同步")}
    ${state.synced ? '<p class="summary-note">示範批次已跑完。其餘備忘保留至有相符的明細。</p>' : modalAction("模擬下次 05:00 同步", "sync-run")}`
	);
}

function commitChange(message) {
	save();
	dialog.close();
	render();
	announce(message);
}

function selectAndRender(action, value) {
	render(`[data-action="${action}"][data-value="${value}"]`);
}

document.addEventListener("click", event => {
	if (event.target.closest(".skip")) {
		event.preventDefault();
		main.focus();
		return;
	}
	const pendingLink = event.target.closest("[data-pending-link], [data-all-link]");
	if (pendingLink) activityFilter = pendingLink.hasAttribute("data-pending-link") ? "pending" : "all";
	const button = event.target.closest("[data-action]");
	if (!button) return;
	const { action, value } = button.dataset;

	switch (action) {
		case "flow-filter": {
			accountFilter = value;
			const lane = eventList().find(item => item.id === selected);
			if (value !== "all" && !lane?.filter?.includes(value)) {
				selected = laneEvents.find(id => events.find(item => item.id === id).filter.includes(value));
			}
			selectAndRender("flow-filter", value);
			break;
		}
		case "select-flow":
			selected = value;
			selectAndRender("select-flow", value);
			if (window.matchMedia("(max-width: 780px)").matches) {
				document.querySelector("#flow-detail").scrollIntoView({ block: "nearest" });
			}
			break;
		case "activity-filter":
			activityFilter = value;
			selectAndRender("activity-filter", value);
			break;
		case "period":
			period = value;
			selectAndRender("period", value);
			break;
		case "record": {
			const item = eventList().find(entry => entry.id === value);
			openDialog(item.label, `<div class="section-head"><small>${shortDate(item.date)}</small>${badge(item.status)}</div>${transactionDetail(item)}`, button);
			break;
		}
		case "pair":
			state.withdrawalPaired = true;
			commitChange("已將提款與現金入帳配對，支出仍為 NT$ 0。");
			if (getRoute() === "flows") main.querySelector('[data-value="withdrawal"][data-action="select-flow"]')?.focus();
			break;
		case "merchant-open":
			merchantDialog();
			break;
		case "repay-open":
			repayDialog();
			break;
		case "repay-history":
			repayHistory();
			break;
		case "meal-open":
			mealDialog(value);
			break;
		case "hermes-open":
			hermesDialog();
			break;
		case "sync-open":
			syncDialog();
			break;
		case "close":
			dialog.close();
			break;
		case "meal-skip":
			state.skipped.push(value);
			commitChange("已標記這餐沒吃，缺少紀錄清單已更新。");
			break;
		case "fill-hermes": {
			const form = dialog.querySelector("form");
			form.elements.name.value = "城際客運";
			form.elements.amount.value = cardAuthorization;
			form.elements.memo.value = "週末的車票，等信用卡入帳。";
			form.elements.name.focus();
			break;
		}
		case "sync-run": {
			if (state.synced) break;
			state.synced = true;
			const match = state.hermes.find(item => item.label === "城際客運" && item.amount === cardAuthorization);
			if (match) match.matched = true;
			save();
			render();
			syncDialog();
			announce(match ? "已入帳 1 筆並合併相符的 Hermes 備忘。" : "同步完成，新增 1 筆已入帳信用卡明細。");
			break;
		}
		case "position-open":
			openDialog(
				"Polymarket 部位",
				`
        <p class="detail-copy">部位以示範估值列入淨資產。手頭可用台幣只含銀行、現金及電子錢包。</p>
        ${assetRow("投入本金", "部位成本", money(position.cost))}
        ${assetRow("目前估值", "參考估值 400 USDC × NT$ 32", money(position.value))}
        ${assetRow("未實現損益", "目前估值減投入本金", signed(position.value - position.cost))}
      `
			);
			break;
		case "reset-open":
			openDialog("重設示範資料", '<p class="detail-copy">會清除這個瀏覽器在資金流向版更新的配對、分類、核銷和備忘。</p>' + modalAction("重設這版", "reset"));
			break;
		case "reset":
			state = initialState();
			selected = "withdrawal";
			accountFilter = "all";
			activityFilter = "all";
			period = "week";
			commitChange("已還原資金流向版的示範資料。");
			break;
	}
});

dialog.addEventListener("submit", event => {
	event.preventDefault();
	const form = event.target;
	const formData = new FormData(form);
	const name = String(formData.get("name") || "").trim();
	const amount = Number(formData.get("amount"));
	const memo = String(formData.get("memo") || "").trim();
	if (form.dataset.form !== "reimbursement" && !name) {
		const validation = form.querySelector(".error");
		validation.textContent = "請輸入名稱。";
		validation.hidden = false;
		form.elements.name.focus();
		return;
	}

	switch (form.dataset.form) {
		case "merchant": {
			const category = formData.get("category");
			state.merchant = { name, category, alias: formData.has("alias"), meal: category === "餐飲" ? formData.get("meal") : "" };
			commitChange(state.merchant.alias ? "已確認分類並儲存商家對照。" : "已確認這筆交易的商家與分類。");
			break;
		}
		case "reimbursement":
			state.reimbursements.push({ amount, date: day, memo, time: "18:50" });
			commitChange(`已登記 ${money(amount)} 核銷。尚待收回 ${money(remaining())}。`);
			break;
		case "meal": {
			const [date, meal] = form.dataset.value.split("|");
			const item = expense(`meal-${state.mealEntries.length}`, date, name, amount, "餐飲", "現金錢包", meal, "18:50");
			state.mealEntries.push(item);
			commitChange("已補記這筆餐費，重新計算餐飲統計。");
			break;
		}
		case "hermes": {
			const similar = name === "城際客運" && amount === cardAuthorization;
			const hasMatch = state.hermes.some(item => item.matched);
			const matched = state.synced && similar && !hasMatch;
			state.hermes.push({ id: `hermes-${state.hermes.length}`, label: name, amount, memo, date: day, time: "18:49", matched });
			commitChange(matched ? "已和相符的信用卡明細合併，金額只算一次。" : "已建立 Hermes 備忘，等候相符的信用卡明細。");
			break;
		}
	}
});

window.addEventListener("hashchange", () => {
	render();
	window.scrollTo(0, 0);
	main.focus({ preventScroll: true });
});

render();
