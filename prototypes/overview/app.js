"use strict";

const TODAY = "2026-11-20";
const SYNC_DATE = "2026-11-21";
const GOAL = 1000000;
const STORAGE_KEY = "em-overview-prototype-v1";
const MEALS = ["早餐", "午餐", "晚餐", "宵夜"];
const CATEGORIES = ["餐飲", "交通", "生活", "訂閱", "其他"];
const PERIODS = {
	day: { label: "日", start: 20, date: "11 月 20 日", subtitle: "今日" },
	week: { label: "週", start: 16, date: "11 月 16–20 日", subtitle: "本週截至 11/20" },
	month: { label: "月", start: 1, date: "11 月 1–20 日", subtitle: "本月截至 11/20" }
};
const NAV = {
	overview: { label: "財務總覽", short: "總覽", icon: "⊞" },
	review: { label: "待核對", short: "待核對", icon: "◫" },
	transactions: { label: "交易紀錄", short: "交易", icon: "▤" },
	meals: { label: "三餐分析", short: "三餐", icon: "◷" },
	assets: { label: "資產與目標", short: "資產", icon: "◇" }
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
let period = "month";
let selectedBucket = null;
let transactionFilter = "all";
let searchQuery = "";
let toastTimer = 0;
let dialogTrigger = null;

const content = document.getElementById("content");
const dialog = document.getElementById("dialog");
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
		}
		if (entry.type === "transferCandidate" && state.transfer) {
			entry.type = "transfer";
			entry.category = "內部互轉";
		}
		return entry;
	});

	for (const [day, values] of Object.entries(FOOD)) {
		values.forEach((price, index) => {
			if (!price) return;
			const date = dateOf(day);
			const isCard = index > 0 && Number(day) % 3 === 1;
			entries.push({
				id: `meal-${day}-${index}`,
				date,
				hour: [8, 12, 18, 22][index],
				name: ["晨間早餐店", "校園餐館", "巷口食堂", "深夜小吃"][index],
				account: isCard ? "日常信用卡" : index === 0 ? "手上現金" : "台幣帳戶",
				category: "餐飲",
				amount: -price,
				type: "expense",
				meal: MEALS[index],
				status: "posted",
				postDate: isCard ? dateOf(Math.min(Number(day) + 2, 20)) : date
			});
		});
	}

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

	return entries.concat(state.added).sort((a, b) => b.date.localeCompare(a.date) || b.hour - a.hour);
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
	const page = location.hash.slice(1);
	return Object.hasOwn(NAV, page) ? page : "overview";
}

function periodRows(rows) {
	return rows.filter(entry => entry.date >= dateOf(PERIODS[period].start) && entry.date <= TODAY);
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

function missingMeals(rows) {
	const groups = mealGroups(rows);
	const missing = [];
	for (let day = 20; day >= PERIODS[period].start; day -= 1) {
		for (const meal of MEALS.slice(0, 3)) {
			const dayText = dateOf(day);
			const key = `${dayText}:${meal}`;
			if (!groups.has(key) && !state.skippedMeals.includes(key)) missing.push({ date: dayText, meal, key });
		}
	}
	return missing;
}

function reviewItems(totalsValue) {
	return [
		...(!state.merchant ? [{ action: "merchant", title: "辨識未知商店", meta: "FAMI*XH035 · 日常信用卡", icon: "⌕", tone: "amber", amount: -320 }] : []),
		...(!state.transfer ? [{ action: "transfer", title: "確認現金提款配對", meta: "台幣帳戶 → 手上現金 · 兩筆明細", icon: "⇄", tone: "", amount: 3000 }] : []),
		...(state.synced && !state.notes.find(note => note.id === "dinner-note")?.matched
			? [
					{
						action: "match",
						title: "核對晚餐與刷卡明細",
						meta: "Hermes 記錄 · 1 筆同額刷卡",
						icon: "⊙",
						tone: "warm",
						amount: -185
					}
				]
			: []),
		...(totalsValue.remaining > 0
			? [
					{
						action: "reimbursement",
						title: "追蹤校園活動代墊",
						meta: `已回收 ${money(5000 + totalsValue.recovered)} · 2 個費用項目`,
						icon: "◎",
						tone: "warm",
						amount: totalsValue.remaining
					}
				]
			: [])
	];
}

function button(label, action, extra = "", kind = "button") {
	return `<button type="button" class="${kind}" data-action="${action}" ${extra}>${label}</button>`;
}

function actionLink(label, href, kind = "button button-ghost") {
	return `<a class="${kind}" href="#${href}">${label}</a>`;
}

function heading(title, subtitle, action = "") {
	return `<div class="page-heading"><div><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ""}</div>${action}</div>`;
}

function periodControl() {
	return `<div class="segmented" role="group" aria-label="統計區間">${Object.entries(PERIODS)
		.map(([value, option]) => `<button type="button" data-action="period" data-id="${value}" aria-pressed="${period === value}">${option.label}</button>`)
		.join("")}</div>`;
}

function rowButton(item) {
	return `<button type="button" class="review-row" data-action="${item.action}" ${item.id ? `data-id="${escapeHtml(item.id)}"` : ""}>
    <span aria-hidden="true" class="row-icon ${item.tone}">${item.icon}</span>
    <span><span class="row-title">${escapeHtml(item.title)}</span><span class="row-meta">${escapeHtml(item.meta)}</span></span>
    <span class="row-money">${typeof item.amount === "number" ? money(item.amount) : escapeHtml(item.amount ?? "")}</span>
    <span class="next-glyph" aria-hidden="true">›</span>
  </button>`;
}

function netCard(value, showAccounts = true) {
	const split = [value.available, value.reserved, value.investment + value.remaining];
	const splitTotal = split.reduce((total, amount) => total + Math.max(0, amount), 0);
	const widths = split.map(amount => (Math.max(0, amount) / splitTotal) * 100);
	return `<article class="card net-card">
    <div class="card-head"><h2 class="net-title">淨資產</h2>${button("計算明細", "asset-math", "", "button button-light")}</div>
    <p class="net-value"><span>NT$</span>${fmt(value.net)}</p>
    <div class="net-split" aria-hidden="true">${widths.map(width => `<i style="width:${width}%"></i>`).join("")}</div>
    <dl>
      <div class="net-key"><dt><i class="legend-available"></i>可動用現金</dt><dd>${money(value.available)}</dd></div>
      <div class="net-key"><dt><i class="legend-reserved"></i>待入帳刷卡保留額</dt><dd>${money(value.reserved)}</dd></div>
      <div class="net-key"><dt><i class="legend-other"></i>投資與應收代墊</dt><dd>${money(value.investment + value.remaining)}</dd></div>
    </dl>
    <div class="net-actions"><small>帳上現金 ${money(value.cash)}</small>${showAccounts ? actionLink("查看所有帳戶", "assets", "button button-light") : ""}</div>
  </article>`;
}

function goalCard(value) {
	const percent = Math.round((value.net / GOAL) * 1000) / 10;
	return `<article class="card goal-card">
    <div class="card-head"><h2>畢業前存到一百萬</h2><strong class="goal-percent">${fmt(percent)}%</strong></div>
    <p class="goal-big">${money(value.net)}</p>
    <progress class="goal-track" value="${Math.max(0, Math.min(value.net, GOAL))}" max="${GOAL}" aria-label="新臺幣一百萬元儲蓄目標"></progress>
    <div class="goal-foot"><span>以目前淨資產估算</span><span>距目標 ${money(Math.max(0, GOAL - value.net))}</span></div>
  </article>`;
}

function chartBuckets(rows) {
	if (period === "day") {
		return [
			[0, 5],
			[6, 11],
			[12, 17],
			[18, 23]
		].map(([first, last]) => ({
			name: `${String(first).padStart(2, "0")} 時`,
			rows: rows.filter(row => row.hour >= first && row.hour <= last)
		}));
	}
	const ranges =
		period === "week"
			? [
					[16, 16],
					[17, 17],
					[18, 18],
					[19, 19],
					[20, 20]
				]
			: [
					[1, 4],
					[5, 8],
					[9, 12],
					[13, 16],
					[17, 20]
				];
	return ranges.map(([first, last]) => ({
		name: first === last ? `11/${first}` : `11/${first}–${last}`,
		rows: rows.filter(row => row.date >= dateOf(first) && row.date <= dateOf(last))
	}));
}

function plotCard(rows) {
	const income = incomeOf(rows);
	const spend = costOf(rows);
	const flow = sum(rows.filter(cashEffect));
	const data = chartBuckets(rows).map(group => ({ name: group.name, income: incomeOf(group.rows), spend: costOf(group.rows) }));
	const maximum = Math.max(1, ...data.flatMap(bucket => [bucket.income, bucket.spend]));
	const magnitude = maximum < 1000 ? 100 : maximum < 5000 ? 1000 : 5000;
	const scale = Math.ceil(maximum / (3 * magnitude)) * 3 * magnitude;
	const axis = [scale, (scale * 2) / 3, scale / 3, 0];
	const selected = data[selectedBucket];
	const detail = selected && selectedBucket !== null ? `<strong>${selected.name} · 收入 ${money(selected.income)} · 支出 ${money(selected.spend)}</strong>` : "";
	return `<figure class="card plot-card">
    <div class="card-head"><div><h2>收支趨勢</h2><p>${PERIODS[period].date} · 按消費日計入已確認交易</p></div>${button("統計口徑", "cash-math", "", "button button-ghost")}</div>
    <dl class="balance-metrics">
      <div><dt>實際收入</dt><dd class="positive">${money(income)}</dd></div>
      <div><dt>實際花費</dt><dd>${money(spend)}</dd></div>
      <div><dt>現金淨流</dt><dd class="${flow < 0 ? "negative" : "positive"}">${signMoney(flow)}</dd></div>
    </dl>
    <div class="plot-grid">
      <div class="plot-axis" aria-hidden="true">${axis.map(value => `<span>${fmt(value)}</span>`).join("")}</div>
      <div class="plot-columns" role="group" aria-label="選取區間查看收入及支出金額">
        ${data
					.map(
						(bucket, index) => `<button type="button" class="plot-button" data-action="bucket" data-id="${index}"
          aria-label="${bucket.name}，收入 ${money(bucket.income)}，支出 ${money(bucket.spend)}" aria-pressed="${selectedBucket === index}">
          <span class="bar-pair" aria-hidden="true"><i class="bar-in" style="height:${(bucket.income / scale) * 100}%"></i><i class="bar-out" style="height:${(bucket.spend / scale) * 100}%"></i></span>
          <span>${bucket.name}</span>
        </button>`
					)
					.join("")}
      </div>
    </div>
    <figcaption class="plot-caption" aria-live="polite"><span><i class="bar-in"></i>收入</span><span><i class="bar-out"></i>支出</span>${detail}</figcaption>
  </figure>`;
}

function spendingCard(rows) {
	const flowRows = rows.filter(entry => entry.status === "posted");
	const allCosts = costOf(flowRows);
	const categories = CATEGORIES.map(name => ({ name, amount: costOf(flowRows.filter(entry => entry.category === name)) }))
		.filter(category => category.amount > 0)
		.sort((a, b) => b.amount - a.amount)
		.slice(0, 4);
	const income = ["工作", "信用卡回饋"].map(category => [category, money(incomeOf(flowRows.filter(entry => entry.category === category)))]);
	return `<article class="card">
    <div class="card-head"><div><h2>花費與收入明細</h2><p>${PERIODS[period].date}</p></div>${actionLink("全部交易", "transactions")}</div>
    ${categories.length ? categories.map(({ name, amount }) => `<div class="trend-line"><div class="detail-line"><span>${name}</span><strong>${money(amount)}</strong></div><div class="progress-bar" aria-hidden="true"><i style="width:${(amount / allCosts) * 100}%"></i></div></div>`).join("") : '<p class="empty">這段期間沒有花費</p>'}
    <hr class="rule"><dl class="breakdown">${income.map(([name, amount]) => `<dt>${name}</dt><dd>${amount}</dd>`).join("")}</dl>
  </article>`;
}

function reviewCard(items, showLink = true) {
	return `<article class="card"><div class="card-head"><h2>需要處理 <span class="subtle-count">${items.length}</span></h2>
    ${showLink ? actionLink("開啟待核對", "review") : ""}</div>
    ${items.length ? items.map(rowButton).join("") : '<p class="empty">核對完成，目前沒有待處理項目。</p>'}
  </article>`;
}

function mealOverview(rows) {
	const typical = median([...mealGroups(rows).values()]);
	return `<article class="card">
    <div class="card-head"><div><h2>三餐紀錄</h2><p>${PERIODS[period].date}</p></div>${actionLink("查看缺漏", "meals")}</div>
    <div class="meal-overview">
      <div><small>每餐中位數</small><strong>${typical === null ? "—" : money(typical)}</strong></div>
      <div><small>缺少紀錄</small><strong>${missingMeals(rows).length} 餐</strong></div>
    </div>
  </article>`;
}

function overviewPage(rows, value, items) {
	return `${heading("財務總覽", `統計期間 · ${PERIODS[period].subtitle}`, periodControl())}
    <div class="hero-grid">${netCard(value)}${plotCard(rows)}</div>
    <div class="split-grid">
      <div class="stack">${reviewCard(items)}${spendingCard(rows)}</div>
      <div class="stack">${goalCard(value)}${mealOverview(rows)}</div>
    </div>`;
}

function reviewPage(items) {
	const pending = ledger().filter(entry => entry.status === "pending");
	const notes = pending
		.map(entry =>
			rowButton({
				action: "transaction",
				id: entry.id,
				title: entry.name,
				meta: `${entry.account} · ${shortDate(entry.date)} · ${entry.type === "note" ? "等待明細" : "刷卡待入帳"}`,
				icon: entry.type === "note" ? "✎" : "▰",
				tone: "",
				amount: entry.amount
			})
		)
		.join("");
	return `${heading("待核對", "核對自動匯入結果，追蹤尚未回收或入帳的款項。", button("新增 Hermes 記錄", "hermes", "", "button button-primary"))}
    <div class="grid-two">
      ${reviewCard(items, false)}
      <div class="stack">
        <article class="card"><div class="card-head"><h2>等待入帳 <span class="subtle-count">${pending.length}</span></h2></div>
          ${notes || '<p class="empty">目前沒有待入帳的交易。</p>'}
        </article>
        <article class="card"><div class="card-head"><h2>商店識別規則</h2></div>
          ${
						state.merchant?.alias
							? `<ul class="alias-list"><li><code>FAMI*XH035</code> → ${escapeHtml(state.merchant.name)} · ${escapeHtml(state.merchant.category)}</li></ul>`
							: '<p class="detail-copy">辨識未知商店時，可以存下備註與商店名稱的對照。</p>'
					}
        </article>
      </div>
    </div>`;
}

function transactionStatus(entry) {
	if (entry.status === "pending") return ["wait", entry.type === "note" ? "等待明細" : "待入帳"];
	if (["unknown", "transferCandidate", "matchCandidate"].includes(entry.type)) return ["wait", "已入帳・待核對"];
	if (entry.type === "transfer") return ["soft", "已配對"];
	return ["", "已入帳"];
}

function transactionsMarkup() {
	const query = searchQuery.trim().toLowerCase();
	const matched = periodRows(ledger()).filter(entry => {
		const valid =
			transactionFilter === "all" ||
			(transactionFilter === "pending" && entry.status === "pending") ||
			(transactionFilter === "posted" && entry.status === "posted") ||
			(transactionFilter === "review" && ["unknown", "transferCandidate", "matchCandidate"].includes(entry.type));
		return valid && (!query || [entry.name, entry.account, entry.category, entry.meal, entry.id === "merchant" ? "FAMI*XH035" : ""].join(" ").toLowerCase().includes(query));
	});
	return matched.length
		? `<table><thead><tr><th scope="col">交易日</th><th scope="col">交易</th><th scope="col">帳戶</th><th scope="col">分類</th><th scope="col">狀態</th><th scope="col" class="table-amount">金額</th></tr></thead>
    <tbody>${matched
			.map(entry => {
				const [tone, status] = transactionStatus(entry);
				return `<tr><td>${shortDate(entry.date)}</td><td>${button(escapeHtml(entry.name), "transaction", `data-id="${escapeHtml(entry.id)}"`, "button button-ghost")}
      </td><td>${escapeHtml(entry.account)}</td><td>${escapeHtml(entry.meal ? `${entry.category} · ${entry.meal}` : entry.category)}</td><td><span class="status ${tone}">${status}</span></td>
      <td class="table-amount ${entry.amount > 0 ? "positive" : ""}">${signMoney(entry.amount)}</td></tr>`;
			})
			.join("")}</tbody></table>`
		: '<p class="empty">找不到符合條件的交易。</p>';
}

function transactionsPage() {
	const filters = [
		["all", "全部狀態"],
		["posted", "已入帳"],
		["pending", "待入帳"],
		["review", "待核對"]
	];
	return `${heading("交易紀錄", PERIODS[period].date, periodControl())}
    <section class="card" aria-label="交易明細">
      <div class="filters">
        <input type="search" id="search" value="${escapeHtml(searchQuery)}" placeholder="搜尋商店、帳戶或分類" aria-label="搜尋商店、帳戶或分類">
        <select id="transaction-filter" aria-label="交易狀態">${filters.map(([value, label]) => `<option value="${value}" ${value === transactionFilter ? "selected" : ""}>${label}</option>`).join("")}</select>
      </div>
      <div class="transaction-wrap" id="transaction-results" tabindex="0" aria-label="交易結果，可水平捲動">${transactionsMarkup()}</div>
    </section>`;
}

function mealsPage(rows) {
	const groups = mealGroups(rows);
	const all = [...groups.values()];
	const typical = median(all);
	const missing = missingMeals(rows);
	const stats = MEALS.map(meal => {
		const values = [...groups.entries()].filter(([key]) => key.endsWith(meal)).map(([, value]) => value);
		return `<div class="meal-type"><span>${meal}</span><strong>${values.length ? money(median(values)) : "—"}</strong><span>${values.length} 餐有紀錄</span></div>`;
	}).join("");
	const missingList = missing
		.map(item =>
			rowButton({
				action: "meal",
				id: item.key,
				icon: "◷",
				tone: "amber",
				title: `${shortDate(item.date)} ${item.meal}`,
				meta: "可以補一筆花費，或註記這餐跳過"
			})
		)
		.join("");
	return `${heading("三餐分析", PERIODS[period].date, periodControl())}
    <div class="metrics-grid">
      <div class="card"><small>每餐中位數</small><strong>${typical === null ? "—" : money(typical)}</strong></div>
      <div class="card"><small>已記錄餐費</small><strong>${money(all.reduce((total, amount) => total + amount, 0))}</strong></div>
      <div class="card"><small>缺少紀錄</small><strong>${missing.length} 餐</strong></div>
    </div>
    <div class="grid-two">
      <div class="stack">
        <article class="card"><div class="card-head"><h2>各餐金額中位數</h2></div><div class="meal-type-grid">${stats}</div>
          <p class="detail-copy chart-summary">同一天的同餐別先合計。早餐、午餐、晚餐列入缺漏檢查，宵夜依實際紀錄統計。</p>
        </article>
      </div>
      <article class="card"><div class="card-head"><h2>待補餐點</h2></div>${missingList || '<p class="empty">這段期間的三餐紀錄已完整。</p>'}</article>
    </div>`;
}

function assetsPage(value) {
	const accounts = CASH_ACCOUNTS.map((item, index) => {
		const balance = item.balance + (index === 0 ? value.recovered : 0) + (item.name === "手上現金" ? sum(state.added.filter(cashEffect)) : 0);
		return `<dt>${item.name}<small class="row-meta">${item.currency} ${fmt(balance)}${item.rate !== 1 ? ` · × ${fmt(item.rate)}` : ""}</small></dt><dd>${money(Math.round(balance * item.rate))}</dd>`;
	}).join("");
	const investments = INVESTMENTS.map(item => {
		const mark = Math.round(item.balance * item.rate);
		return `<dt>${item.name}<small class="row-meta">${fmt(item.balance)} ${item.currency} · 成本 ${money(item.cost)}</small></dt><dd>${money(mark)}<span class="row-meta positive">${signMoney(mark - item.cost)}</span></dd>`;
	}).join("");
	return `${heading("資產與目標", "2026/11/20 帳戶快照 · 新臺幣換算")}
  <div class="grid-two">
    <div class="stack">${netCard(value, false)}
      <article class="card"><div class="card-head"><h2>現金帳戶</h2><strong>${money(value.cash)}</strong></div><dl class="breakdown">${accounts}</dl>
        <p class="detail-copy asset-note">展示使用固定示範匯率。USD 31.8、CNY 4.4、USDC 31.8。</p>
      </article>
    </div>
    <div class="stack">${goalCard(value)}
      <article class="card"><div class="card-head"><h2>投資部位</h2><strong>${money(value.investment)}</strong></div><dl class="breakdown">${investments}</dl>
        <hr class="rule"><dl class="breakdown"><dt>未實現損益</dt><dd class="positive">${signMoney(value.gains)}</dd></dl>
      </article>
      <article class="card"><div class="card-head"><h2>應收與信用卡</h2></div>
        <dl class="breakdown"><dt>校園活動代墊待回收</dt><dd>${money(value.remaining)}</dd><dt>已入帳卡費</dt><dd>${money(value.payable)}</dd><dt>待入帳刷卡保留</dt><dd>${money(value.reserved)}</dd></dl>
        <div class="actions">${button("查看代墊明細", "reimbursement")}</div>
      </article>
    </div>
  </div>`;
}

function render() {
	const view = currentView();
	const entries = ledger();
	const rows = periodRows(entries);
	const value = totals(entries);
	const items = reviewItems(value);
	document.title = `${NAV[view].label} · em$`;
	document.getElementById("current-location").textContent = NAV[view].label;
	document.getElementById("sync-caption").textContent = state.synced ? "示範同步已完成" : "每日 05:00 · 模擬";
	document.getElementById("navigation").innerHTML = Object.entries(NAV)
		.map(
			([key, item]) =>
				`<a class="nav-item" href="#${key}" ${view === key ? 'aria-current="page"' : ""}><span aria-hidden="true" class="nav-glyph">${item.icon}</span><span>${item.short}</span>
      ${key === "review" && items.length ? `<small class="nav-count" aria-label="${items.length} 筆">${items.length}</small>` : ""}</a>`
		)
		.join("");
	content.innerHTML = {
		overview: () => overviewPage(rows, value, items),
		review: () => reviewPage(items),
		transactions: transactionsPage,
		meals: () => mealsPage(rows),
		assets: () => assetsPage(value)
	}[view]();
}

function modal(title, body) {
	if (!dialog.open) dialogTrigger = document.activeElement;
	dialog.innerHTML = `<div class="dialog-inner"><div class="dialog-head"><h2 id="dialog-title">${title}</h2>
    <button class="close-button" type="button" data-action="close" aria-label="關閉" autofocus>×</button></div>${body}</div>`;
	if (!dialog.open) dialog.showModal();
	dialog.querySelector(".close-button").focus();
}

function tableDetails(rows) {
	return `<dl class="breakdown">${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}</dl>`;
}

function ordinaryActions(submit) {
	return `<div class="actions">${button("取消", "close")}<button type="submit" class="button button-primary">${submit}</button></div>`;
}

function merchantDialog() {
	modal(
		"辨識未知商店",
		`<div class="detail-line"><span>銀行原始備註 <code>FAMI*XH035</code></span><strong>${money(-320)}</strong></div>
    <p class="detail-copy chart-summary">11/19 消費 · 11/20 信用卡入帳。依示範備註推測為全家便利商店，確認後會計入實際花費。</p>
    <form data-form="merchant"><div class="fields">
      <label>商店名稱<input name="merchant" required maxlength="50" value="全家便利商店"></label>
      <div class="two-fields">
        <label>支出分類<select name="category">${["餐飲", "生活", "交通", "訂閱", "其他"].map(category => `<option ${category === "生活" ? "selected" : ""}>${category}</option>`).join("")}</select></label>
        <label>餐別（可選）<select name="meal" disabled><option value="">未指定</option>${MEALS.map(meal => `<option>${meal}</option>`).join("")}</select></label>
      </div>
      <label class="check"><input type="checkbox" name="alias" checked>記住相同備註的商店與分類</label>
    </div>${ordinaryActions("確認分類")}</form>`
	);
}

function transferDialog() {
	modal(
		"確認現金提款配對",
		`<div class="detail-line"><span>09:12 · 台幣帳戶提款</span><strong>${money(-3000)}</strong></div>
    <div class="detail-line"><span>09:13 · 手上現金增加</span><strong>${signMoney(3000)}</strong></div>
    <p class="detail-copy chart-summary">兩筆帳戶明細金額相等、方向相反。確認後會配對為同一筆內部互轉，期間收入、花費與合計現金均維持原值。</p>
    <div class="actions">${button("稍後處理", "close")}${button("確認為內部互轉", "confirm-transfer", "", "button button-primary")}</div>`
	);
}

function reimbursementDialog() {
	const value = totals();
	modal(
		"校園活動代墊",
		`<div class="detail-line"><span>活動組器材</span><strong>${money(8700)}</strong></div>
    <div class="detail-line"><span>耗材與運費</span><strong>${money(3500)}</strong></div>
    ${tableDetails([
			["代墊總額", money(12200)],
			["已回收", money(5000 + value.recovered)],
			["剩餘應收", money(value.remaining)]
		])}
    <p class="detail-copy">11/19 已入帳 ${money(5000)}${state.reimbursements.length ? `，另於 11/20 入帳 ${state.reimbursements.map(money).join("、")}` : ""}。</p>
    ${
			value.remaining > 0
				? `<form data-form="reimbursement"><div class="fields"><label>這次實收款項（NT$）<input required type="number" min="1" max="${value.remaining}" step="1" name="recovered" value="${value.remaining}"></label></div>
      <p class="detail-copy chart-summary">回收款會增加台幣帳戶餘額並沖減應收，兩者合計維持原值。</p>${ordinaryActions("登記回收款")}</form>`
				: `<div class="actions">${button("完成", "close", "", "button button-primary")}</div>`
		}`
	);
}

function syncDialog() {
	modal(
		"資料同步",
		`${tableDetails([
			["預定時間", "每日 05:00（臺北）"],
			["示範批次", state.synced ? "11/21 05:00 · 已完成" : "11/21 05:00 · 尚待執行"],
			["台幣帳戶", "已載入示範快照"],
			["日常信用卡", state.synced ? "新增 2 筆已入帳明細" : "1 筆待入帳刷卡、1 筆待匯入明細"]
		])}
    <p class="detail-copy">手動觸發會播放一次示範批次，更新桌面配件的入帳狀態並新增晚餐候選配對。</p>
    <div class="actions">${button("重設示範資料", "reset-panel")}${button(state.synced ? "本批次已完成" : "執行 05:00 模擬同步", "run-sync", state.synced ? "disabled" : "", "button button-primary")}</div>`
	);
}

function cashMathDialog() {
	modal(
		"收支統計口徑",
		`<dl class="breakdown"><dt>實際收入</dt><dd>工作收入與回饋</dd><dt>實際花費</dt><dd>已確認的個人消費</dd><dt>現金淨流</dt><dd>實際收付的淨額</dd></dl>
    <p class="detail-copy">花費按消費日歸期。已授權並獲知金額的刷卡會先保留可動用餘額，Hermes 線索則等待刷卡明細。信用卡繳款、代墊與回收會影響現金淨流。同名帳戶互轉及提款在合計現金內互相抵消。</p>
    <div class="actions">${button("關閉說明", "close")}</div>`
	);
}

function assetMathDialog() {
	const value = totals();
	modal(
		"淨資產計算明細",
		`${tableDetails([
			["帳上現金", money(value.cash)],
			["投資帳面價值", money(value.investment)],
			["代墊應收", money(value.remaining)],
			["扣除已入帳卡費", money(-value.payable)],
			["淨資產", money(value.net)]
		])}
    <hr class="rule">${tableDetails([
			["帳上現金", money(value.cash)],
			["扣除已入帳卡費", money(-value.payable)],
			["扣除待入帳刷卡保留", money(-value.reserved)],
			["可動用現金", money(value.available)]
		])}
    <div class="actions">${button("關閉明細", "close")}</div>`
	);
}

function hermesDialog() {
	modal(
		"新增 Hermes 記錄",
		`<p class="detail-copy">先保存你提供的消費線索。匯入帳戶明細後，再把同一筆刷卡和線索配對。</p>
    <form data-form="hermes"><div class="fields">
      <label>消費線索<textarea required name="note" maxlength="120" placeholder="例如：午餐 140，刷日常信用卡"></textarea></label>
      <label>預估金額（NT$）<input required name="amount" min="1" max="1000000" type="number" step="1" placeholder="140"></label>
    </div>${ordinaryActions("保存待配對記錄")}</form>`
	);
}

function matchDialog() {
	modal(
		"核對晚餐與刷卡明細",
		`<div class="detail-line"><span>Hermes · 晚餐 185</span><strong>${money(-185)}</strong></div>
    <div class="detail-line"><span>日常信用卡 · 巷口食堂</span><strong>${money(-185)}</strong></div>
    <p class="detail-copy chart-summary">相同日期、帳戶及金額。確認後會將這筆交易歸為 11/20 晚餐，只計入一次花費並補齊缺漏。</p>
    <div class="actions">${button("稍後處理", "close")}${button("配對並列為晚餐", "confirm-match", "", "button button-primary")}</div>`
	);
}

function mealDialog(id) {
	const [date, meal] = id.split(":");
	if (!MEALS.includes(meal) || !/2026-11-(0[1-9]|1\d|20)$/.test(date)) return;
	modal(
		`補記 ${shortDate(date)} ${meal}`,
		`<p class="detail-copy">已刷卡但還沒入帳的消費，可先留在 Hermes 等候配對。現金花費可以直接補在這裡。</p>
    <form data-form="meal" data-key="${id}"><div class="fields">
      <label>餐費金額（NT$）<input name="amount" required type="number" min="1" max="10000" step="1" placeholder="150"></label>
    </div><div class="actions">${button("這餐未用餐", "skip-meal", `data-id="${id}"`)}
      <button type="submit" class="button button-primary">補記現金餐費</button></div></form>`
	);
}

function transactionDialog(id) {
	const entry = ledger().find(row => row.id === id);
	if (!entry) return;
	if (entry.type === "unknown") return merchantDialog();
	if (entry.type === "transferCandidate") return transferDialog();
	if (entry.type === "matchCandidate") return matchDialog();
	if (entry.type === "advance" || entry.type === "reimbursement") return reimbursementDialog();
	const [, status] = transactionStatus(entry);
	const description =
		entry.type === "note"
			? "等待匯入帳戶明細。這則記錄暫不計入花費。"
			: entry.type === "transfer"
				? "已和對向明細配對為同一筆內部互轉。"
				: entry.status === "pending"
					? "刷卡金額先預留，實際入帳後按消費日列入統計。"
					: "";
	modal(
		escapeHtml(entry.name),
		`${tableDetails([
			["金額", signMoney(entry.amount)],
			["帳戶", escapeHtml(entry.account)],
			["分類", escapeHtml(entry.category)],
			["交易日", shortDate(entry.date)],
			["入帳日", shortDate(entry.postDate)],
			["狀態", status]
		])}
    ${description ? `<p class="detail-copy">${description}</p>` : ""}
    <div class="actions">${entry.id === "dinner-note" && !entry.postDate && state.synced ? button("查看候選配對", "match", "", "button button-primary") : button("關閉明細", "close")}</div>`
	);
}

function announce(message) {
	clearTimeout(toastTimer);
	toast.textContent = message;
	toast.classList.add("visible");
	toastTimer = setTimeout(() => toast.classList.remove("visible"), 3800);
}

function restore(trigger, fallback = content) {
	if (trigger?.isConnected) {
		trigger.focus({ preventScroll: true });
		return;
	}
	const action = trigger?.dataset.action;
	const id = trigger?.dataset.id;
	const replacement = action && [...document.querySelectorAll("[data-action]")].find(element => element.dataset.action === action && element.dataset.id === id && !element.closest("dialog"));
	(replacement || fallback).focus({ preventScroll: true });
}

function dismiss() {
	const trigger = dialogTrigger;
	dialogTrigger = null;
	dialog.close();
	restore(trigger);
}

function update(message, trigger = dialogTrigger) {
	dialogTrigger = null;
	if (dialog.open) dialog.close();
	save();
	render();
	restore(trigger);
	if (message) announce(message);
}

document.addEventListener("click", event => {
	const control = event.target.closest("[data-action]");
	if (!control) return;
	const { action, id } = control.dataset;
	switch (action) {
		case "period":
			period = id;
			selectedBucket = null;
			render();
			restore(control);
			break;
		case "bucket":
			selectedBucket = selectedBucket === Number(id) ? null : Number(id);
			render();
			restore(control);
			break;
		case "merchant":
			merchantDialog();
			break;
		case "transfer":
			transferDialog();
			break;
		case "reimbursement":
			reimbursementDialog();
			break;
		case "sync-panel":
			syncDialog();
			break;
		case "cash-math":
			cashMathDialog();
			break;
		case "asset-math":
			assetMathDialog();
			break;
		case "hermes":
			hermesDialog();
			break;
		case "match":
			matchDialog();
			break;
		case "meal":
			mealDialog(id);
			break;
		case "transaction":
			transactionDialog(id);
			break;
		case "close":
			dismiss();
			break;
		case "confirm-transfer":
			state.transfer = true;
			update("已將兩筆明細配對為內部互轉");
			break;
		case "run-sync":
			state.synced = true;
			update("模擬同步完成，已入帳桌面配件並找到 1 筆晚餐配對");
			if (currentView() !== "review") location.hash = "review";
			break;
		case "confirm-match":
			state.notes = state.notes.map(note => (note.id === "dinner-note" ? { ...note, text: "巷口食堂", matched: true } : note));
			update("配對完成，已補齊 11/20 晚餐");
			break;
		case "skip-meal":
			state.skippedMeals.push(id);
			update("已記錄這餐未用餐，從缺漏清單移除");
			break;
		case "reset-panel":
			modal(
				"重設示範資料",
				`<p class="detail-copy">會清除這個原型裡的核對、補記與同步紀錄，恢復初始範例。</p>
        <div class="actions">${button("取消", "sync-panel")}${button("重設資料", "reset", "", "button button-primary")}</div>`
			);
			break;
		case "reset":
			state = seed();
			period = "month";
			transactionFilter = "all";
			searchQuery = "";
			selectedBucket = null;
			update("已還原示範資料");
			if (currentView() !== "overview") location.hash = "overview";
			break;
	}
});

const updateTransactionResults = () => {
	const results = document.getElementById("transaction-results");
	if (results) results.innerHTML = transactionsMarkup();
};

content.addEventListener("input", event => {
	if (event.target.id === "search") {
		searchQuery = event.target.value;
		updateTransactionResults();
	}
});

document.addEventListener("change", event => {
	if (event.target.id === "transaction-filter") {
		transactionFilter = event.target.value;
		updateTransactionResults();
	}
	if (event.target.name === "category") {
		const mealSelect = event.target.form.elements.meal;
		mealSelect.disabled = event.target.value !== "餐飲";
		if (mealSelect.disabled) mealSelect.value = "";
	}
});

dialog.addEventListener("cancel", event => {
	event.preventDefault();
	dismiss();
});

dialog.addEventListener("submit", event => {
	event.preventDefault();
	const form = event.target;
	const data = new FormData(form);
	const amount = Number(data.get("amount"));
	switch (form.dataset.form) {
		case "merchant": {
			const name = data.get("merchant").trim();
			if (!name) {
				form.elements.merchant.setCustomValidity("請輸入商店名稱");
				form.elements.merchant.reportValidity();
				form.elements.merchant.addEventListener("input", () => form.elements.merchant.setCustomValidity(""), { once: true });
				return;
			}
			state.merchant = { name, category: data.get("category"), meal: data.get("meal"), alias: data.has("alias") };
			update(state.merchant.alias ? "分類已確認，商店識別規則已儲存" : "分類已確認");
			break;
		}
		case "reimbursement":
			state.reimbursements.push(Number(data.get("recovered")));
			update("已登記回收款，應收與現金餘額已更新");
			break;
		case "hermes": {
			const note = data.get("note").trim();
			if (!note) {
				form.elements.note.setCustomValidity("請輸入消費線索");
				form.elements.note.reportValidity();
				form.elements.note.addEventListener("input", () => form.elements.note.setCustomValidity(""), { once: true });
				return;
			}
			state.notes.push({ id: `note-${Date.now()}`, text: note, date: TODAY, amount, matched: false });
			update("Hermes 記錄已保存，等待帳戶明細");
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
			update("已補記餐費，並更新實際花費與現金餘額");
			break;
		}
	}
});

window.addEventListener("hashchange", () => {
	if (location.hash === "#content") return;
	render();
	window.scrollTo(0, 0);
	content.focus({ preventScroll: true });
});

render();
