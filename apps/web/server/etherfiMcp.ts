import { withEtherfiBalances } from "./etherfiBalances.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { OAuthClientInformationSchema, OAuthTokensSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BankOutcome } from "./bankSync.ts";
import type { Verification } from "./syncJobs.ts";
import type { SyncStepReporter } from "../src/data/syncJob.ts";
import { readEtherfiTransactions } from "./etherfiTransactions.ts";
import type { SyncRange } from "../src/data/syncRange.ts";
import { awaitEtherfiAuthorization } from "./etherfiOAuth.ts";

const scopes = "transactions:read balances:read";
const endpoint = new URL("https://mcp.ether.fi/mcp");
export async function readEtherfiMcp(directory: string, verification?: Verification, progress?: SyncStepReporter, range?: SyncRange): Promise<BankOutcome> {
	if (!verification?.oauthRedirectUrl || !verification.saveCredentials) return { status: "error", detail: "需從資料同步完成 ether.fi MCP 授權", requiresAuthorization: true };
	if (verification.signal.aborted) return { status: "skipped", detail: "已取消 ether.fi MCP 同步" };
	const authorization = awaitEtherfiAuthorization(verification.signal);
	let credentials = verification.credentials?.() ?? {};
	let verifier = "";
	let redirect: URL | undefined;
	const save = () => verification.saveCredentials!(credentials);
	const provider: OAuthClientProvider = {
		redirectUrl: verification.oauthRedirectUrl,
		clientMetadata: {
			client_name: "em$",
			redirect_uris: [verification.oauthRedirectUrl],
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
			token_endpoint_auth_method: "none",
			scope: scopes
		},
		state: () => authorization.state,
		clientInformation: () => (credentials.mcp?.client ? OAuthClientInformationSchema.passthrough().parse(credentials.mcp.client) : undefined),
		saveClientInformation: client => {
			credentials = { ...credentials, mcp: { ...credentials.mcp, client } };
			save();
		},
		tokens: () =>
			credentials.mcp?.tokens &&
			String(credentials.mcp.tokens.scope ?? "")
				.split(" ")
				.includes("balances:read")
				? OAuthTokensSchema.passthrough().parse(credentials.mcp.tokens)
				: undefined,
		saveTokens: tokens => {
			credentials = { ...credentials, mcp: { ...credentials.mcp, tokens } };
			save();
		},
		saveCodeVerifier: value => {
			verifier = value;
		},
		codeVerifier: () => verifier,
		redirectToAuthorization: url => {
			if (url.origin !== endpoint.origin || url.pathname !== "/oauth2/authorize") throw new Error("MCP 授權網址不符");
			url.searchParams.set("scope", scopes);
			redirect = url;
		},
		invalidateCredentials: scope => {
			if (scope === "all" || scope === "tokens") credentials = { ...credentials, mcp: { ...credentials.mcp, tokens: undefined } };
			if (scope === "all" || scope === "client") credentials = { ...credentials, mcp: { ...credentials.mcp, client: undefined } };
			if (scope === "all" || scope === "verifier") verifier = "";
			save();
		}
	};
	let client = new Client({ name: "em-money", version: "0.1.0" });
	let transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider });
	const abort = () => void client.close().catch(() => {});
	verification.signal.addEventListener("abort", abort, { once: true });
	try {
		progress?.("mcp_read", { expected: "ether.fi 官方 MCP、交易與餘額讀取權限", observed: "https://mcp.ether.fi/mcp" });
		try {
			await client.connect(transport);
		} catch (error) {
			if (!(error instanceof UnauthorizedError) || !redirect) throw error;
			await client.close().catch(() => {});
			const code = await verification.ask({ kind: "oauth", url: redirect.href, completion: authorization.completion });
			if (!code || verification.signal.aborted) return { status: "error", detail: "ether.fi MCP 授權未完成", requiresAuthorization: true };
			await transport.finishAuth(code);
			client = new Client({ name: "em-money", version: "0.1.0" });
			transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider });
			await client.connect(transport);
		}
		const result = await client.listTools();
		progress?.("login_ready", { expected: "MCP 授權成功、交易與餘額查詢工具", observed: `已連接官方 MCP，取得 ${result.tools.length} 個工具定義` });
		await mkdir(join(directory, "etherfi"), { recursive: true, mode: 0o700 });
		await writeFile(join(directory, "etherfi", "mcp-tools.json"), JSON.stringify(result.tools, null, 2), { mode: 0o600 });
		if (!result.tools.some(tool => tool.name === "list_transactions")) throw new Error("MCP 未提供 list_transactions");
		if (!result.tools.some(tool => tool.name === "get_main_account")) return { status: "error", detail: "ether.fi 尚未授權餘額讀取，請重新授權並勾選餘額", requiresAuthorization: true };
		const statement = await readEtherfiTransactions(args => client.callTool({ name: "list_transactions", arguments: args }), range, progress, verification.signal);
		const combined = withEtherfiBalances(statement, await client.callTool({ name: "get_main_account", arguments: {} }));
		const cash = combined.accounts.find(account => account.key === "USD")!.cashSnapshot!;
		progress?.("statement_verified", {
			expected: "資產估值、可用金額、借款與完整性",
			observed: `資產 USD ${cash.assets}、可用 USD ${cash.available}、借款 USD ${cash.borrowed}；${cash.complete ? "資產估值完整" : "資產估值不完整，保留未知狀態"}。授信額度不計入資產。`
		});
		return { statement: combined };
	} catch (error) {
		const reason = error instanceof Error ? error.name.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 60) : "UnknownError";
		const code = error instanceof Error ? error.message.match(/invalid_grant|invalid_client|invalid_scope|access_denied|insufficient_scope/i)?.[0] : undefined;
		progress?.("screen_unexpected", { expected: "ether.fi MCP 完成 OAuth 並列出交易工具", observed: `官方 MCP 連線未完成（${reason}${code ? " · " + code : ""}）` });
		return { status: "error", detail: "ether.fi MCP 連線未完成，請查看授權狀態", requiresAuthorization: true };
	} finally {
		verification.signal.removeEventListener("abort", abort);
		authorization.cancel();
		verifier = "";
		await client.close().catch(() => {});
	}
}
