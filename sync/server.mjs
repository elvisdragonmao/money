import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sources from "../prototypes/overview/sync-catalog.js";
import { InputError, maxFileBytes, normalizeStatement, openStatement, parseScope } from "./statements.mjs";
import { listModels, testModel } from "./local-models.mjs";

const port = Number(process.env.EM_MONEY_PORT || 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("EM_MONEY_PORT must be a number between 1024 and 65535.");

process.umask(0o077);
const defaultDirectory = process.platform === "darwin" ? join(homedir(), "Library", "Application Support", "em-dollar") : join(homedir(), ".local", "share", "em-dollar");
const directory = process.env.EM_MONEY_SYNC_DIR || defaultDirectory;
await mkdir(directory, { recursive: true, mode: 0o700 });
const database = new DatabaseSync(join(directory, "sync.sqlite"));
database.exec(`
	CREATE TABLE IF NOT EXISTS sync_jobs (
		id TEXT PRIMARY KEY, source TEXT NOT NULL, mode TEXT NOT NULL, start TEXT, end TEXT,
		status TEXT NOT NULL, createdAt TEXT NOT NULL, finishedAt TEXT, imported INTEGER, duplicates INTEGER, skipped INTEGER, account TEXT
	);
	CREATE TABLE IF NOT EXISTS statements (
		source TEXT NOT NULL, account TEXT NOT NULL, importKey TEXT NOT NULL, date TEXT NOT NULL,
		memo TEXT NOT NULL, amountMinor INTEGER NOT NULL, currency TEXT NOT NULL, job TEXT NOT NULL,
		PRIMARY KEY (source, account, importKey)
	);
`);

const jobs = database.prepare("SELECT * FROM sync_jobs ORDER BY createdAt DESC, rowid DESC LIMIT 40");
const sourceIds = new Set(sources.map(source => source.id));
const insertJob = database.prepare("INSERT INTO sync_jobs (id, source, mode, start, end, status, createdAt) VALUES (?, ?, ?, ?, ?, 'awaiting_export', ?)");
const getJob = database.prepare("SELECT * FROM sync_jobs WHERE id = ?");
const insertStatement = database.prepare("INSERT OR IGNORE INTO statements (source, account, importKey, date, memo, amountMinor, currency, job) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
const finishJob = database.prepare("UPDATE sync_jobs SET status='imported', finishedAt=?, imported=?, duplicates=?, skipped=?, account=? WHERE id=?");
const report = database.prepare("SELECT date, memo, amountMinor, currency FROM statements WHERE job = ? ORDER BY date DESC, rowid DESC LIMIT 50");
const files = new URL("../prototypes/", import.meta.url);
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp" };
const loopback = `127.0.0.1:${port}`;
const origin = `http://${loopback}`;

function json(response, status, body) {
	response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
	response.end(JSON.stringify(body));
}

async function bodyOf(request) {
	if (request.headers["content-type"] !== "application/json") throw new InputError("請送出 JSON 請求。");
	const chunks = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > Math.ceil(maxFileBytes / 3) * 4 + 25000) throw new InputError("資料超過明細大小限制。");
		chunks.push(chunk);
	}
	try {
		const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
		return parsed;
	} catch {
		throw new InputError("請送出有效的物件。");
	}
}

function importJob(job, statement, input) {
	if (!sourceIds.has(job.source)) throw new InputError("這個來源已停止獨立同步。");
	if (getJob.get(job.id).status !== "awaiting_export") throw new InputError("這次同步已完成，請建立新的同步。");
	const { rows, skipped } = normalizeStatement(statement, input, job);
	const account = input.account;
	let imported = 0;
	database.exec("BEGIN IMMEDIATE");
	try {
		for (const record of rows) {
			imported += Number(insertStatement.run(job.source, account, record.key, record.date, record.memo, record.amount, record.currency, job.id).changes);
		}
		finishJob.run(new Date().toISOString(), imported, rows.length - imported, skipped, account, job.id);
		database.exec("COMMIT");
	} catch (error) {
		database.exec("ROLLBACK");
		throw error;
	}
	return getJob.get(job.id);
}

const server = createServer(async (request, response) => {
	try {
		if (
			request.headers.host !== loopback ||
			(request.headers.origin && request.headers.origin !== origin) ||
			(request.headers["sec-fetch-site"] && !["same-origin", "none"].includes(request.headers["sec-fetch-site"]))
		) {
			return json(response, 403, { error: "請從 em$ 本機頁面操作。" });
		}
		const url = new URL(request.url, origin);
		const { pathname } = url;
		const method = request.method;
		if (method === "GET" && pathname === "/api/sync/jobs") return json(response, 200, { jobs: jobs.all() });
		if (method === "POST" && pathname === "/api/sync/jobs") {
			const input = await bodyOf(request);
			if (!sourceIds.has(input.source)) throw new InputError("找不到這個資料來源。");
			const { mode, start, end } = parseScope(input);
			const id = randomUUID();
			insertJob.run(id, input.source, mode, start, end, new Date().toISOString());
			return json(response, 201, getJob.get(id));
		}
		if (method === "POST" && pathname === "/api/sync/inspect") {
			const { headers, records } = openStatement(await bodyOf(request));
			return json(response, 200, { headers, count: records.length });
		}
		const route = /^\/api\/sync\/jobs\/([a-f0-9-]{36})\/(import|rows)$/.exec(pathname);
		if (route && ((method === "POST" && route[2] === "import") || (method === "GET" && route[2] === "rows"))) {
			const job = getJob.get(route[1]);
			if (!job) return json(response, 404, { error: "找不到這次同步。" });
			if (method === "GET") return json(response, 200, { rows: report.all(job.id) });
			const input = await bodyOf(request);
			return json(response, 200, importJob(job, openStatement(input), input));
		}
		if (method === "GET" && pathname === "/api/models") return json(response, 200, { models: await listModels(url.searchParams.get("provider")) });
		if (method === "POST" && pathname === "/api/models/test") {
			const { provider, model } = await bodyOf(request);
			return json(response, 200, { output: await testModel(provider, model) });
		}

		const relative = pathname === "/" ? "index.html" : pathname.slice(1);
		const contentType = mime[extname(relative)];
		if (method !== "GET" || !contentType || !/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(?:html|css|js|webp)$/.test(relative)) {
			return json(response, 404, { error: "找不到這個頁面。" });
		}
		try {
			const file = await readFile(new URL(relative, files));
			response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
			response.end(file);
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
			json(response, 404, { error: "找不到這個頁面。" });
		}
	} catch (error) {
		if (error instanceof InputError) return json(response, 400, { error: error.message });
		json(response, 500, { error: "本機服務發生錯誤，請重試。" });
	}
});

server.requestTimeout = 60000;
server.listen(port, "127.0.0.1", () => console.log(`em$ 本機同步：${origin}/overview/index.html#sync`));
