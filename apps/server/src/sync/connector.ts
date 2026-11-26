import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stmtSchema, type BankReader } from "./statement.ts";

const runConnector = promisify(execFile);

// Reads statements from the external program configured in EM_MONEY_CONNECTOR.
export function connectorReader(program: string | undefined, configured: ReadonlySet<string>): BankReader {
	return async (bank, _verification, progress) => {
		if (!program || !configured.has(bank)) return { status: "skipped", detail: "尚未設定此銀行的連線" };
		progress?.("external_read");
		try {
			const { stdout } = await runConnector(program, [bank], {
				timeout: 120_000,
				maxBuffer: 12 * 1024 * 1024,
				env: {
					PATH: process.env.PATH,
					EM_MONEY_CONNECTOR_STATE: process.env.EM_MONEY_CONNECTOR_STATE,
					EM_MONEY_CONNECTOR_CREDENTIALS: process.env.EM_MONEY_CONNECTOR_CREDENTIALS
				}
			});
			const response = JSON.parse(stdout);
			if (response?.status === "authorization_required") return { status: "error", detail: "銀行登入或裝置驗證未完成" };
			const parsed = stmtSchema.safeParse(response);
			return parsed.success ? { statement: parsed.data } : { status: "error", detail: "連線回傳的帳戶或明細格式有誤" };
		} catch {
			return { status: "error", detail: "未取得銀行明細" };
		}
	};
}
