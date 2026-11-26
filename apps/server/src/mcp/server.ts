import type { TransactionQuery } from "../storage/database.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { categoryNames, categoryNameSchema } from "@em-money/core/categories";
import { balanceFor, meals, type Workspace } from "@em-money/core/model";
import { walletRowsSchema, walletSourceSchema, type WalletSource } from "@em-money/core/walletImports";

const result = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const denied = (message: string) => ({ ...result({ error: message }), isError: true });

export async function handleMcp(
	request: FastifyRequest,
	reply: FastifyReply,
	options: {
		read: () => Workspace;
		transactions: (query: TransactionQuery) => Workspace["transactions"];
		save: (change: (data: Workspace) => Workspace) => Workspace;
		importWallet: (source: WalletSource, entries: z.infer<typeof walletRowsSchema>) => { imported: number; duplicates: number };
		sync: () => Promise<unknown>;
	}
) {
	const read = options.read;
	const permissions = read().mcp?.permissions ?? ["read"];
	const server = new McpServer({ name: "em-money", version: "0.1.0" });
	if (permissions.includes("read")) {
		server.registerTool(
			"list_accounts",
			{
				title: "查詢帳戶餘額",
				annotations: { readOnlyHint: true },
				inputSchema: {}
			},
			() => {
				const data = read();
				return result(
					data.accounts.map(account => ({ id: account.id, name: account.name, currency: account.currency, balance: account.balanceKnown === false ? null : balanceFor(account, data.transactions) }))
				);
			}
		);
		server.registerTool(
			"list_transactions",
			{
				title: "查詢交易",
				annotations: { readOnlyHint: true },
				description: "依日期區間查詢，可再依帳戶 ID（list_accounts 的 id）、類別或核對狀態篩選，新到舊排序。",
				inputSchema: {
					start: z.iso.date(),
					end: z.iso.date(),
					limit: z.number().int().min(1).max(250).default(100),
					account: z.string().min(1).max(120).optional(),
					category: categoryNameSchema.optional(),
					status: z.enum(["pending", "waiting", "done"]).optional()
				}
			},
			({ start, end, limit, account, category, status }) => {
				if (start > end) return denied("起日不能晚於迄日");
				return result(options.transactions({ start, end, limit, account, category, status }));
			}
		);
	}
	if (permissions.includes("record")) {
		server.registerTool(
			"import_wallet_transactions",
			{
				title: "匯入街口支付或 iPASS MONEY 交易",
				description: "傳入已辨識的台幣交易 JSON，新增至每日核對。amountMinor 為分，100 等於 1 元。ref 和 time 可省略，只有明細上可辨識時才填。",
				inputSchema: { source: walletSourceSchema, transactions: walletRowsSchema.min(1) }
			},
			({ source, transactions }) => result(options.importWallet(source, transactions))
		);
		server.registerTool(
			"record_cash",
			{
				title: "新增現金記錄",
				inputSchema: {
					account: z.string(),
					date: z.iso.date(),
					name: z.string().trim().min(1).max(200),
					amount: z.number().positive(),
					kind: z.enum(["expense", "income"]),
					category: categoryNameSchema.optional(),
					meal: z.enum(meals).optional()
				}
			},
			input => {
				if (!read().accounts.some(account => account.id === input.account && account.type === "現金")) return denied("請指定現金帳戶");
				if (input.category && !categoryNames(read()).includes(input.category)) return denied(unknownCategory(read()));
				const id = crypto.randomUUID();
				options.save(data => ({ ...data, transactions: [{ ...input, id, posted: input.date, status: "done", manual: true }, ...data.transactions] }));
				return result({ id });
			}
		);
	}
	if (permissions.includes("review")) {
		server.registerTool(
			"review_transaction",
			{
				title: "更新交易分類與核對狀態",
				inputSchema: { id: z.string(), category: categoryNameSchema, meal: z.enum(meals).optional() }
			},
			({ id, category, meal }) => {
				if (!categoryNames(read()).includes(category)) return denied(unknownCategory(read()));
				const row = read().transactions.find(row => row.id === id);
				if (!row || row.status !== "pending" || row.review === "meal" || !["expense", "income"].includes(row.kind)) return denied("這筆交易需要在每日核對中處理");
				options.save(data => ({
					...data,
					transactions: data.transactions.map(item => (item.id === id ? { ...item, status: "done", category, meal: category === "餐飲" ? meal : undefined, deferred: false } : item))
				}));
				return result({ id });
			}
		);
	}
	if (permissions.includes("sync")) {
		server.registerTool("sync_banks", { title: "啟動銀行同步", inputSchema: {} }, async () => result(await options.sync()));
	}

	const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
	await server.connect(transport);
	reply.hijack();
	reply.raw.setHeader("Cache-Control", "no-store");
	try {
		await transport.handleRequest(request.raw, reply.raw, request.body);
	} finally {
		await server.close();
	}
}

const unknownCategory = (data: Workspace) => `分類不在帳本的分類清單中。可用分類：${categoryNames(data).join("、")}`;
