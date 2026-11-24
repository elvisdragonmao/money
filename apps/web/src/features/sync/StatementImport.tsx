import { DownloadSimpleIcon } from "@phosphor-icons/react";
import Papa from "papaparse";
import { type FormEvent, useState } from "react";
import {
	type Account,
	applyRule,
	currencies,
	money,
	type Source,
	type SyncRun,
	type Transaction,
	transactionSchema,
	type Workspace
} from "@/data/model";
import { officialHelp } from "@/features/sync/sourceCatalog";
import { Button, Dialog, Field, Select } from "@/ui/components";
import { inRange } from "@/ui/Period";

type Statement = { headers: string[]; rows: Record<string, string>[]; digest: string };
export type ImportOutcome = {
	rows: Transaction[];
	accounts: Account[];
	duplicates: number;
	skipped: number;
	account: string;
};
const fieldList = {
	date: ["交易日期", "交易日", "日期", "Date", "Completed Date"],
	memo: ["交易摘要", "摘要", "備註", "Description", "Name", "Memo"],
	amount: ["正負金額", "交易金額", "金額", "Amount", "Net"],
	debit: ["支出", "支出金額", "Debit"],
	credit: ["收入", "收入金額", "Credit"],
	currency: ["幣別欄", "幣別", "Currency"],
	externalId: ["交易識別欄", "交易序號", "交易編號", "Transaction ID", "TransferWise ID"],
	account: ["帳戶欄", "帳戶", "Account"]
} as const;
type Mapping = keyof typeof fieldList;

function detect(headers: string[], key: Mapping) {
	const candidates: readonly string[] = fieldList[key];
	return headers.find(header => candidates.some(name => name.toLowerCase() === header.toLowerCase())) ?? "";
}
function normalizeDate(value: string) {
	const parts = value.match(/^(\d{2,4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|\s|T|$)/);
	if (!parts) return value;
	const [, year, month, day] = parts;
	return `${+year < 1911 ? +year + 1911 : +year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}
function amount(value: string) {
	return Number(
		value
			.replaceAll(",", "")
			.replaceAll("−", "-")
			.replace(/^\((.+)\)$/, "-$1")
			.trim()
	);
}
const template = "date,name,amount,account\n";

export default function StatementImport({
	data,
	source,
	job,
	close,
	save
}: {
	data: Workspace;
	source?: Source;
	job?: SyncRun;
	close: () => void;
	save: (result: ImportOutcome) => void;
}) {
	const [statement, setStatement] = useState<Statement>();
	const [format, setFormat] = useState<"signed" | "split">("signed");
	const [preview, setPreview] = useState<ImportOutcome>();
	const [error, setError] = useState("");
	const [reading, setReading] = useState(false);

	async function inspect(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const file = form.get("statement");
		setStatement(undefined);
		setPreview(undefined);
		setError("");
		if (!(file instanceof File) || !file.size || file.size > 5_000_000) {
			setError("請選擇 5 MB 以下的對帳檔。");
			return;
		}
		setReading(true);
		try {
			const bytes = await file.arrayBuffer();
			const decoded = new TextDecoder(String(form.get("encoding")), { fatal: true }).decode(bytes);
			const parsed = Papa.parse<Record<string, string>>(decoded, {
				header: true,
				skipEmptyLines: "greedy",
				delimiter: form.get("delimiter") === "tab" ? "\t" : ",",
				transformHeader: header => header.trim()
			});
			const headers = parsed.meta.fields ?? [];
			if (parsed.errors.length || headers.length < 2 || !parsed.data.length) {
				setError("檔案沒有可用的欄位或資料列，請檢查編碼與分隔格式。");
				return;
			}
			const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte =>
				byte.toString(16).padStart(2, "0")
			).join("");
			setStatement({ headers, rows: parsed.data, digest });
			setFormat(
				detect(headers, "amount")
					? "signed"
					: detect(headers, "debit") || detect(headers, "credit")
						? "split"
						: "signed"
			);
		} catch {
			setError("無法以選取的編碼讀取檔案。");
		} finally {
			setReading(false);
		}
	}
	function map(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!statement) return;
		setError("");
		setPreview(undefined);
		const form = new FormData(event.currentTarget);
		const map = (key: Mapping) => String(form.get(key) ?? "");
		const accounts: Account[] = [];
		const mappedRows: Transaction[] = [];
		const seen = new Set(data.transactions.flatMap(row => (row.externalKey ? [row.externalKey] : [])));
		const nickname = String(form.get("nickname") ?? "").trim();
		const fallback = String(form.get("target") ?? "");
		const scope = job?.scope;
		let duplicates = 0,
			skipped = 0;
		for (const [index, record] of statement.rows.entries()) {
			const read = (key: Mapping) => record[map(key)]?.trim() ?? "";
			const date = normalizeDate(read("date"));
			const parsedDate = transactionSchema.shape.date.safeParse(date);
			const raw = read("memo");
			const signed =
				format === "signed"
					? amount(read("amount"))
					: amount(read("credit")) - Math.abs(amount(read("debit")));
			const unit = (
				read("currency") || String(form.get("currencyDefault"))
			).toUpperCase() as Account["currency"];
			if (!parsedDate.success || !raw || !Number.isFinite(signed) || !signed || !currencies.includes(unit)) {
				setError(`第 ${index + 2} 列的日期、摘要、金額或幣別格式有誤。`);
				return;
			}
			if (
				scope?.mode === "range" &&
				scope.start &&
				scope.end &&
				!inRange(date, { start: scope.start, end: scope.end, mode: "custom" })
			) {
				skipped++;
				continue;
			}
			const named = read("account") || nickname || source?.name;
			const matched = [...data.accounts, ...accounts].find(
				item =>
					item.currency === unit && (named ? item.id === named || item.name === named : item.id === fallback)
			);
			const account: Account | undefined =
				matched ??
				(named
					? {
							id: crypto.randomUUID(),
							name: named,
							currency: unit,
							balance: 0,
							type: source?.type === "電子支付" ? "電子支付" : "銀行帳戶",
							tone: "blue",
							source: source?.id
						}
					: undefined);
			if (!account) {
				setError(`第 ${index + 2} 列請指定帳戶。`);
				return;
			}
			const externalId = read("externalId");
			const identity = source?.id ?? "csv";
			const fingerprint = externalId
				? JSON.stringify([identity, account.name, unit, externalId])
				: JSON.stringify([identity, account.name, unit, statement.digest, index]);
			if (seen.has(fingerprint)) {
				duplicates++;
				continue;
			}
			seen.add(fingerprint);
			if (!matched) accounts.push(account);
			mappedRows.push(
				applyRule(
					{
						id: crypto.randomUUID(),
						date,
						name: raw,
						raw,
						amount: Math.abs(signed),
						account: account.id,
						kind: signed > 0 ? "income" : "expense",
						status: "pending",
						review: "category",
						category: "其他",
						externalKey: fingerprint
					},
					data.rules
				)
			);
		}
		setPreview({
			rows: mappedRows,
			accounts,
			duplicates,
			skipped,
			account:
				nickname || data.accounts.find(account => account.id === fallback)?.name || source?.name || "交易明細"
		});
	}
	function download() {
		const url = URL.createObjectURL(new Blob(["\ufeff", template], { type: "text/csv;charset=utf-8" }));
		const link = document.createElement("a");
		link.href = url;
		link.download = "em-money-import.csv";
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	const fields: Mapping[] = [
		"date",
		"memo",
		...(format === "split" ? (["debit", "credit"] as const) : (["amount"] as const)),
		"currency",
		"externalId",
		"account"
	];
	return (
		<Dialog title={source ? `${source.name} · 匯入明細` : "匯入明細"} close={close}>
			<div className="dialog-form statement-dialog">
				<form className="form-grid" onSubmit={inspect}>
					<Field label="CSV 或 TSV 檔" wide>
						<input
							className="file-input field-control"
							type="file"
							name="statement"
							accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
							onChange={() => {
								setStatement(undefined);
								setPreview(undefined);
							}}
							required
						/>
					</Field>
					<Field label="編碼">
						<Select name="encoding">
							<option value="utf-8">UTF-8</option>
							<option value="big5">Big5</option>
						</Select>
					</Field>
					<Field label="分隔格式">
						<Select name="delimiter">
							<option value="csv">逗點 CSV</option>
							<option value="tab">定位字元 TSV</option>
						</Select>
					</Field>
					<div className="form-actions field-wide">
						{source && officialHelp[source.id] && (
							<a
								className="btn control control-quiet"
								href={officialHelp[source.id]}
								target="_blank"
								rel="noopener noreferrer"
							>
								查詢與匯出說明
							</a>
						)}
						<Button variant="quiet" onClick={download}>
							<DownloadSimpleIcon size={15} />
							下載 CSV 範本
						</Button>
						<Button type="submit" disabled={reading}>
							{reading ? "讀取中…" : "檢視欄位"}
						</Button>
					</div>
				</form>
				{statement && (
					<form className="form-grid statement-map" onSubmit={map} onChange={() => setPreview(undefined)}>
						<span className="field-wide">
							<strong>{statement.rows.length} 筆資料</strong>
						</span>
						<Field label="帳戶暱稱">
							<input
								name="nickname"
								className="input field-control"
								maxLength={40}
								placeholder="可沿用既有帳戶"
							/>
						</Field>
						<Field label="既有帳戶">
							<Select
								name="target"
								defaultValue={data.accounts.find(account => account.source === source?.id)?.id ?? ""}
							>
								<option value="">未指定</option>
								{data.accounts.map(account => (
									<option key={account.id} value={account.id}>
										{account.name} · {account.currency}
									</option>
								))}
							</Select>
						</Field>
						<Field label="金額欄位類型">
							<Select value={format} onChange={event => setFormat(event.target.value as typeof format)}>
								<option value="signed">一欄正負金額</option>
								<option value="split">支出和收入分欄</option>
							</Select>
						</Field>
						<Field label="預設幣別">
							<Select name="currencyDefault" defaultValue={source?.id === "wise" ? "USD" : "TWD"}>
								{currencies.map(currency => (
									<option key={currency}>{currency}</option>
								))}
							</Select>
						</Field>
						{fields.map(key => (
							<Field key={key} label={fieldList[key][0]}>
								<Select
									name={key}
									required={["date", "memo", "amount", "debit", "credit"].includes(key)}
									defaultValue={detect(statement.headers, key)}
								>
									<option value="">未選擇</option>
									{statement.headers.map(header => (
										<option key={header}>{header}</option>
									))}
								</Select>
							</Field>
						))}
						<div className="form-actions field-wide">
							<Button type="submit">預覽匯入</Button>
						</div>
					</form>
				)}
				{error && (
					<p role="alert" className="form-error">
						{error}
					</p>
				)}
				{preview && (
					<div className="import-preview">
						<strong>
							新增 {preview.rows.length} 筆 · 重複 {preview.duplicates} 筆 · 區間外 {preview.skipped} 筆
						</strong>
						{preview.rows.slice(0, 5).map(row => (
							<div key={row.id}>
								<span>
									{row.date} · {row.name}
								</span>
								<strong>
									{money(
										row.kind === "expense" ? -row.amount : row.amount,
										[...data.accounts, ...preview.accounts].find(item => item.id === row.account)?.currency
									)}
								</strong>
							</div>
						))}
					</div>
				)}
				<div className="form-actions">
					<Button variant="quiet" onClick={close}>
						關閉
					</Button>
					<Button
						variant="primary"
						disabled={!preview}
						onClick={() => {
							if (preview) save(preview);
						}}
					>
						確認匯入
					</Button>
				</div>
			</div>
		</Dialog>
	);
}
