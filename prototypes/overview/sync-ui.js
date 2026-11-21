"use strict";

const syncSurface = location.protocol === "file:" ? "preview" : "local";
const syncLocale = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "short", timeStyle: "short" });
const syncProviderNames = { off: "停用", ollama: "Ollama", lmstudio: "LM Studio" };
const initialScopeEnd = syncSurface === "preview" ? "2026-11-20" : new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", dateStyle: "short" }).format(new Date());

let syncUi = {
	availability: syncSurface === "preview" ? "preview" : "unknown",
	source: "",
	mode: "full",
	start: initialScopeEnd.slice(0, 7) + "-01",
	end: initialScopeEnd,
	job: "",
	file: null,
	report: null,
	jobs: [],
	busy: false,
	message: "",
	error: false,
	reset: false,
	models: []
};

function syncText(job) {
	return job.mode === "full" ? "全量" : `${escapeHtml(job.start)} 至 ${escapeHtml(job.end)}`;
}

function syncStatus(job) {
	if (!job) return "尚未同步";
	if (job.status === "demo") return "模擬完成";
	return job.status === "imported" ? "已匯入" : "等待匯出明細";
}

function syncSourceName(sourceId) {
	return escapeHtml(syncSources.find(source => source.id === sourceId)?.name || (sourceId === "linepay" ? "LINE Pay" : sourceId));
}

function syncPage() {
	const settings = location.hash === "#sync/settings";
	const tabs = `<nav class="sync-tabs" aria-label="同步頁籤"><a href="#sync" class="button" ${settings ? "" : 'aria-current="page"'}>同步來源</a><a href="#sync/settings" class="button" ${settings ? 'aria-current="page"' : ""}>AI 設定</a></nav>`;
	const description = settings ? "選擇本機模型服務與要使用的模型。" : syncSurface === "preview" ? "原型預覽 · 各來源可試做全量與指定日期同步" : "按來源建立同步，將官方匯出明細存到本機。";
	return `${heading(settings ? "AI 設定" : "資料同步", description, tabs)}
		<div id="sync-feedback" class="sync-feedback ${syncUi.error ? "sync-error" : ""}" role="status">${escapeHtml(syncUi.message)}</div>
		${settings ? syncSettingsCard() : `${syncSetupCard()}${syncImportCard()}${syncReportCard()}${syncSourceCard()}${syncHistoryCard()}`}`;
}

function syncSetupCard() {
	const source = syncSources.find(item => item.id === syncUi.source);
	if (!source) return "";
	const ready = syncUi.availability === "ready";
	const preview = syncSurface === "preview";
	return `<section class="card sync-workspace" aria-labelledby="sync-setup-title">
		<div class="card-head"><h2 id="sync-setup-title">${source.name} · 同步範圍</h2>${button("關閉", "sync-close", "", "button button-ghost")}</div>
		<form class="sync-scope-form" data-form="source-sync">
			<fieldset class="sync-radios">
				<legend>同步類型</legend>
				<label><input type="radio" name="mode" value="full" ${syncUi.mode === "full" ? "checked" : ""}> 全量</label>
				<label><input type="radio" name="mode" value="range" ${syncUi.mode === "range" ? "checked" : ""}> 指定日期</label>
			</fieldset>
			<div class="sync-dates" ${syncUi.mode === "range" ? "" : "hidden"}>
				${labelField("開始日期", `<input name="start" type="date" value="${syncUi.start}" ${syncUi.mode === "range" ? "required" : "disabled"}>`)}
				${labelField("結束日期", `<input name="end" type="date" value="${syncUi.end}" ${syncUi.mode === "range" ? "required" : "disabled"}>`)}
			</div>
			<button type="submit" class="button button-primary" ${syncUi.busy || (!preview && !ready) ? "disabled" : ""}>${preview ? "模擬同步" : "建立同步"}</button>
		</form>
		<p class="chart-foot">全量收錄提供的全部明細。指定日期保留區間內的交易，能匯出的歷史長度由各機構決定。</p>
	</section>`;
}

function syncSourceCard() {
	const history = syncSurface === "preview" ? state.demoSyncJobs || [] : syncUi.jobs;
	return `<section class="card sync-sources">
		<div class="card-head"><div><h2>銀行與支付來源</h2><p>${syncSurface === "preview" ? "使用案例資料演練同步。" : "每個來源各自建立任務並追蹤最近結果。"}</p></div></div>
		${syncSources
			.map(source => {
				const job = history.find(item => item.source === source.id);
				return `<div class="sync-source-row">${logo(source.id)}<div><strong>${source.name}</strong><small>${source.detail}</small></div>
				<a href="${escapeHtml(source.url)}" rel="noopener noreferrer" target="_blank">官方說明</a>
				<span class="sync-source-status">${syncStatus(job)}</span>
				${button("同步", "sync-source", `data-id="${source.id}" aria-label="同步 ${source.name}" ${syncUi.busy ? "disabled" : ""}`)}
			</div>`;
			})
			.join("")}
	</section>`;
}

function syncHistoryCard() {
	const history = syncSurface === "preview" ? state.demoSyncJobs || [] : syncUi.jobs;
	return `<section class="card sync-history">
		<div class="card-head"><h2>同步紀錄</h2>${syncSurface === "preview" ? button("重設示範資料", "sync-reset") : ""}</div>
		${syncUi.reset ? `<form data-form="sync-reset" class="inline-form"><p>清除這版瀏覽器中的原型操作和模擬紀錄。</p>${primarySubmit("確認重設")}</form>` : ""}
		${
			history.length
				? `<ol class="simple-list sync-job-list">${history
						.map(job => {
							const source = syncSources.find(item => item.id === job.source);
							const status = job.status === "awaiting_export" && !source ? "已停止獨立同步" : syncStatus(job);
							return `<li><div><strong>${syncSourceName(job.source)} · ${syncText(job)}</strong><small>${syncLocale.format(new Date(job.createdAt))}</small></div>
				<div class="sync-job-actions"><span>${status}${job.status === "imported" ? ` · ${job.imported} 筆新增 · ${job.duplicates} 筆重複 · ${job.skipped} 筆區間外` : ""}</span>
				${job.status === "awaiting_export" && source ? button("繼續匯入", "sync-select-job", `data-id="${job.id}"`) : job.status === "imported" ? button("查看明細", "sync-report", `data-id="${job.id}"`) : ""}</div></li>`;
						})
						.join("")}</ol>`
				: '<p class="empty">目前沒有同步紀錄。</p>'
		}
	</section>`;
}

function syncImportCard() {
	const job = syncUi.jobs.find(item => item.id === syncUi.job && item.status === "awaiting_export");
	if (!job) return "";
	const source = syncSources.find(item => item.id === job.source);
	if (!source) return "";
	const multiple = syncUi.file?.format === "split";
	const headers = syncUi.file?.headers || [];
	const fields = [
		["date", "交易日期", ["交易日期", "交易日", "日期", "Date"]],
		["memo", "交易摘要", ["交易摘要", "摘要", "備註", "Description", "Name"]],
		...(multiple
			? [
					["debit", "支出", ["支出金額", "支出", "Debit"]],
					["credit", "收入", ["收入金額", "收入", "Credit"]]
				]
			: [["amount", "正負金額", ["Amount", "交易金額", "金額", "Net"]]]),
		["currency", "幣別欄", ["Currency", "幣別"]],
		["externalId", "交易識別欄", ["Transaction ID", "TransferWise ID", "交易序號", "交易編號"]]
	];
	return `<section class="card sync-workspace" id="sync-import" aria-labelledby="sync-import-title">
		<div class="card-head"><div><h2 id="sync-import-title">${source.name} · 匯入明細</h2><p>${syncText(job)} · 等待官方匯出檔</p></div>${button("關閉", "sync-close-import", "", "button button-ghost")}</div>
		<form class="inline-form" data-form="sync-inspect">
			${labelField("CSV 或 TSV 檔", '<input name="statement" type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" required>')}
			${labelField("編碼", '<select name="encoding"><option value="utf-8">UTF-8</option><option value="big5">Big5</option></select>')}
			${labelField("分隔格式", '<select name="delimiter"><option value="csv">逗點 CSV</option><option value="tab">定位字元 TSV</option></select>')}
			<button type="submit" class="button" ${syncUi.busy ? "disabled" : ""}>檢視欄位</button>
			<a href="${escapeHtml(source.url)}" rel="noopener noreferrer" target="_blank" class="button button-ghost">官方查詢與匯出說明</a>
		</form>
		${
			headers.length
				? `<form class="sync-map-form" data-form="sync-import">
			<p>${syncUi.file.count} 筆資料。請核對錢的方向與交易日期欄位。</p>
			<div class="sync-map-fields">
				${labelField("帳戶暱稱", `<input name="account" required maxlength="40" value="${escapeHtml(syncUi.file.account || "")}" placeholder="例如常用活存">`)}
				${labelField(
					"金額欄位類型",
					`<select name="format">${optionPairs(
						[
							["signed", "一欄正負金額"],
							["split", "支出和收入分欄"]
						],
						syncUi.file.format
					)}</select>`
				)}
				${labelField("預設幣別", `<input name="defaultCurrency" maxlength="3" pattern="[A-Za-z]{3}" value="${escapeHtml(syncUi.file.currency || "TWD")}" required>`)}
				${fields
					.map(([key, label, aliases]) => {
						const selected = syncUi.file.mapping[key] ?? headers.find(header => aliases.some(alias => alias.toLowerCase() === header.toLowerCase()));
						const required = ["date", "memo", "amount"].includes(key);
						return labelField(label, `<select name="${key}" ${required ? "required" : ""}>${optionPairs([["", "未選擇"], ...headers.map(header => [header, header])], selected || "")}</select>`);
					})
					.join("")}
			</div>
			<p class="chart-foot">帳戶暱稱請在同一來源保持一致。檔案有固定交易識別欄時，可跨批次辨識重複交易；其餘會辨識完全相同的檔案。</p>
			${primarySubmit("匯入至本機")}
		</form>`
				: ""
		}
	</section>`;
}

function syncReportCard() {
	if (!syncUi.report) return "";
	const { job, rows } = syncUi.report;
	return `<section class="card sync-workspace" id="sync-report">
		<div class="card-head"><div><h2>${syncSourceName(job.source)} · 匯入明細</h2><p>${escapeHtml(job.account)} · 顯示這次新增的最近 50 筆</p></div>${button("關閉", "sync-close-report", "", "button button-ghost")}</div>
		${
			rows.length
				? `<div class="transaction-wrap"><table class="dense-table sync-report-table"><thead><tr><th scope="col">交易日期</th><th scope="col">摘要</th><th scope="col">幣別</th><th scope="col" class="table-amount">金額</th></tr></thead>
			<tbody>${rows.map(row => `<tr><td>${row.date}</td><td>${escapeHtml(row.memo)}</td><td>${row.currency}</td><td class="table-amount">${fmt(row.amountMinor / 100)}</td></tr>`).join("")}</tbody></table></div>`
				: '<p class="empty">這次沒有新增交易。</p>'
		}
	</section>`;
}

function syncSettingsCard() {
	const preferences = state.localAI || { provider: "off", model: "" };
	const modelList = [...new Set([preferences.model, ...syncUi.models].filter(Boolean))];
	const ready = syncUi.availability === "ready";
	return `<section class="card sync-workspace">
		<div class="card-head"><div><h2>本機 AI Provider</h2><p>測試模型會送出一筆虛構交易摘要。</p></div></div>
		<form class="inline-form sync-model-form" data-form="sync-ai">
			${labelField("Provider", `<select name="provider">${optionPairs(Object.entries(syncProviderNames), preferences.provider)}</select>`)}
			${labelField("模型", `<select name="model" ${preferences.provider === "off" ? "disabled" : ""}>${optionPairs([["", "請選擇"], ...modelList.map(id => [id, id])], preferences.model)}</select>`)}
			${button("讀取模型清單", "sync-models", preferences.provider === "off" || !ready || syncUi.busy ? "disabled" : "")}
			${button("測試模型", "sync-test-model", !preferences.model || !ready || syncUi.busy ? "disabled" : "", "button button-primary")}
		</form>
		<p class="chart-foot">${syncSurface === "preview" ? "啟動本機同步服務後即可讀取及測試模型。" : "先在本機啟動 Ollama 或 LM Studio。預設連到 localhost 的模型服務。"}</p>
		${syncUi.modelOutput ? `<p class="sync-model-output">模型回應：${escapeHtml(syncUi.modelOutput)}</p>` : ""}
	</section>`;
}

function redrawSync(selector) {
	if (currentView() !== "sync") return;
	content.innerHTML = syncPage();
	if (selector) content.querySelector(selector)?.focus();
}

function syncMessage(message, error = false) {
	syncUi.message = message;
	syncUi.error = error;
}

async function syncApi(path, body) {
	const response = await fetch(path, {
		method: body ? "POST" : "GET",
		headers: body ? { "Content-Type": "application/json" } : undefined,
		body: body ? JSON.stringify(body) : undefined,
		cache: "no-store"
	});
	if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("請從 em$ 本機同步服務開啟此頁。");
	const result = await response.json();
	if (!response.ok) throw new Error(result.error || "本機同步出現錯誤。");
	return result;
}

async function loadSyncJobs() {
	if (syncUi.availability !== "unknown") return;
	syncUi.availability = "loading";
	try {
		syncUi.jobs = (await syncApi("/api/sync/jobs")).jobs;
		syncUi.availability = "ready";
	} catch {
		syncUi.availability = "unavailable";
		syncMessage("本機同步服務未連上。請用 node sync/server.mjs 啟動。", true);
	}
	redrawSync();
}

async function syncTask(work) {
	if (syncUi.busy) return;
	syncUi.busy = true;
	const view = content.querySelector("#sync-feedback");
	if (view) {
		view.classList.remove("sync-error");
		view.textContent = "處理中…";
	}
	try {
		await work();
	} catch (error) {
		syncMessage(error.message, true);
	} finally {
		syncUi.busy = false;
		redrawSync();
	}
}

function markDemoBank(source, scope) {
	const latest = { ...scope, source, status: "demo", createdAt: new Date().toISOString(), id: `demo-${Date.now()}` };
	state.demoSyncJobs = [latest, ...(state.demoSyncJobs || [])].slice(0, 40);
	if (source === "chinatrust" && !state.synced && (scope.mode === "full" || within(TODAY, scope))) {
		const rule = findRule("merchant", "LINE PAY * FAMI*新竹門市");
		if (rule) state.ruleReceipt = { name: rule.label, category: rule.category, meal: rule.meal };
		state.ruleSampleAdded = true;
		state.synced = true;
	}
	save();
}

async function encodeStatement(file) {
	if (!file?.size || file.size > 4 * 1024 * 1024) throw new Error("請選擇 4 MB 以內的明細檔。");
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(new Error("無法讀取檔案。"));
		reader.onload = () => resolve(reader.result.split(",", 2)[1]);
		reader.readAsDataURL(file);
	});
}

function syncClick(action, id) {
	switch (action) {
		case "sync-source":
			if (syncUi.busy) return;
			syncUi.source = id;
			syncUi.report = null;
			syncUi.job = "";
			syncUi.file = null;
			syncMessage("");
			redrawSync(".sync-scope-form input:checked");
			return;
		case "sync-close":
			syncUi.source = "";
			break;
		case "sync-select-job":
			if (syncUi.busy) return;
			syncUi.job = id;
			syncUi.file = null;
			syncUi.source = "";
			syncUi.report = null;
			redrawSync('#sync-import input[type="file"]');
			return;
		case "sync-close-import":
			if (syncUi.busy) return;
			syncUi.job = "";
			syncUi.file = null;
			break;
		case "sync-report":
			syncTask(async () => {
				const { rows } = await syncApi(`/api/sync/jobs/${id}/rows`);
				syncUi.job = "";
				syncUi.file = null;
				syncUi.report = { rows, job: syncUi.jobs.find(job => job.id === id) };
				syncMessage("");
			}).then(() => content.querySelector("#sync-report")?.scrollIntoView({ block: "nearest" }));
			return;
		case "sync-close-report":
			syncUi.report = null;
			break;
		case "sync-reset":
			syncUi.reset = !syncUi.reset;
			break;
		case "sync-models":
			syncTask(async () => {
				syncUi.models = (await syncApi(`/api/models?provider=${encodeURIComponent(state.localAI?.provider)}`)).models;
				syncMessage(syncUi.models.length ? `找到 ${syncUi.models.length} 個本機模型。` : "目前沒有可用模型。");
			});
			return;
		case "sync-test-model":
			syncTask(async () => {
				syncUi.modelOutput = "";
				const { output } = await syncApi("/api/models/test", state.localAI);
				syncUi.modelOutput = output;
				syncMessage("模型已回應。");
			});
			return;
		default:
			return;
	}
	redrawSync();
}

function syncChange(target) {
	const form = target.form;
	if (form.dataset.form === "source-sync" && target.name === "mode") {
		syncUi.mode = target.value;
		const fields = form.querySelector(".sync-dates");
		fields.hidden = target.value !== "range";
		for (const input of fields.querySelectorAll("input")) {
			input.disabled = target.value !== "range";
			input.required = !input.disabled;
		}
	} else if (form.dataset.form === "sync-ai") {
		if (syncUi.busy) return;
		const provider = form.elements.provider.value;
		const model = target.name === "provider" ? "" : target.value;
		if (target.name === "provider") syncUi.models = [];
		state.localAI = { provider, model };
		syncUi.modelOutput = "";
		syncMessage("");
		save();
		redrawSync(`.sync-model-form [name="${target.name}"]`);
	} else if (form.dataset.form === "sync-import" && target.name === "format") {
		const data = new FormData(form);
		syncUi.file.account = data.get("account");
		syncUi.file.currency = data.get("defaultCurrency");
		for (const key of ["date", "memo", "amount", "debit", "credit", "currency", "externalId"]) {
			if (data.has(key)) syncUi.file.mapping[key] = data.get(key);
		}
		syncUi.file.format = target.value;
		redrawSync('.sync-map-form [name="format"]');
	}
}

function syncSubmit(form) {
	const data = new FormData(form);
	const read = key => String(data.get(key) || "").trim();
	switch (form.dataset.form) {
		case "source-sync": {
			const scope = { mode: read("mode"), start: read("start"), end: read("end") };
			if (scope.mode === "range" && scope.start > scope.end) {
				form.elements.end.setCustomValidity("結束日期不能早於開始日期。");
				form.elements.end.reportValidity();
				return;
			}
			syncUi.start = scope.start || syncUi.start;
			syncUi.end = scope.end || syncUi.end;
			const source = syncUi.source;
			syncTask(async () => {
				if (syncSurface === "preview") {
					markDemoBank(source, scope);
					syncMessage(`${syncSources.find(item => item.id === source).name}模擬完成。`);
					render();
				} else {
					const job = await syncApi("/api/sync/jobs", { source, ...scope });
					syncUi.jobs.unshift(job);
					syncUi.job = job.id;
					syncUi.file = null;
					syncMessage("已建立同步。完成銀行查詢後，請選擇匯出檔。");
				}
				syncUi.source = "";
			}).then(() => content.querySelector('#sync-import input[type="file"]')?.focus());
			break;
		}
		case "sync-inspect":
			syncTask(async () => {
				syncUi.file = null;
				const file = await encodeStatement(data.get("statement"));
				const input = { file, encoding: read("encoding"), delimiter: read("delimiter") };
				syncUi.file = { ...input, ...(await syncApi("/api/sync/inspect", input)), mapping: {}, format: "signed" };
				syncMessage("已讀取欄位，請核對欄位對應。");
			});
			break;
		case "sync-import":
			syncTask(async () => {
				const { file, encoding, delimiter } = syncUi.file;
				const account = read("account");
				const defaultCurrency = read("defaultCurrency").toUpperCase();
				const mapping = Object.fromEntries(["date", "memo", "amount", "debit", "credit", "currency", "externalId"].map(key => [key, read(key)]));
				// Keep field choices if the statement needs correction.
				Object.assign(syncUi.file, { account, currency: defaultCurrency, mapping });
				const id = syncUi.job;
				const job = await syncApi(`/api/sync/jobs/${id}/import`, { file, encoding, delimiter, account, defaultCurrency, mapping });
				syncUi.jobs = syncUi.jobs.map(item => (item.id === id ? job : item));
				syncUi.job = "";
				syncUi.file = null;
				syncMessage(`新增 ${job.imported} 筆，重複 ${job.duplicates} 筆，區間外 ${job.skipped} 筆。`);
			});
			break;
		case "sync-reset":
			state = seed();
			compatibilityRules();
			syncUi.reset = false;
			syncUi.models = [];
			utility = "";
			save();
			syncMessage("已還原示範資料。");
			render();
			break;
	}
}
