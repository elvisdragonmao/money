import { createHash } from "node:crypto";

export class InputError extends Error {}

export const maxFileBytes = 4 * 1024 * 1024;
const maxRows = 50000;

export function validDate(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const parsed = new Date(value);
	return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseScope(input) {
	if (input.mode === "full") return { mode: "full", start: null, end: null };
	const { start, end } = input;
	if (input.mode !== "range" || !validDate(start) || !validDate(end) || start > end) {
		throw new InputError("請填寫有效的開始和結束日期。");
	}
	return { mode: "range", start, end };
}

function bytesFrom(encoded) {
	if (typeof encoded !== "string" || encoded.length > Math.ceil(maxFileBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
		throw new InputError("請選擇 4 MB 以內的明細檔。");
	}
	const bytes = Buffer.from(encoded, "base64");
	if (!bytes.length || bytes.length > maxFileBytes || bytes.toString("base64") !== encoded) {
		throw new InputError("明細檔無效或超過 4 MB。");
	}
	return bytes;
}

function textFrom(bytes, encoding) {
	if (!["utf-8", "big5"].includes(encoding)) throw new InputError("請選擇 UTF-8 或 Big5 編碼。");
	if (bytes.includes(0)) throw new InputError("此檔案不是支援的文字明細。可從銀行匯出 CSV，或將試算表另存為 CSV。");
	try {
		return new TextDecoder(encoding, { fatal: true }).decode(bytes);
	} catch {
		throw new InputError("無法用所選編碼讀取檔案，請切換 UTF-8 或 Big5 再試。");
	}
}

function parseRows(text, separator) {
	const rows = [];
	let fields = [];
	let field = "";
	let quoted = false;
	let closedQuote = false;

	function finishField() {
		if (field.length > 10000 || fields.length >= 100) throw new InputError("欄位數或單欄文字量超出支援範圍。");
		fields.push(field);
		field = "";
		closedQuote = false;
	}
	function finishRow() {
		finishField();
		if (fields.some(value => value.trim())) rows.push(fields);
		if (rows.length > maxRows + 1) throw new InputError("每份明細最多 50,000 筆。");
		fields = [];
	}

	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (quoted) {
			if (char === '"' && text[index + 1] === '"') {
				field += char;
				index++;
			} else if (char === '"') {
				quoted = false;
				closedQuote = true;
			} else field += char;
		} else if (char === separator) {
			finishField();
		} else if (char === "\r" || char === "\n") {
			finishRow();
			if (char === "\r" && text[index + 1] === "\n") index++;
		} else if (closedQuote || (char === '"' && field)) {
			throw new InputError("明細的引號格式無效。");
		} else if (char === '"') {
			quoted = true;
		} else field += char;
	}
	if (quoted) throw new InputError("明細包含未關閉的引號。");
	if (field || fields.length || closedQuote) finishRow();
	return rows;
}

export function openStatement(input) {
	const bytes = bytesFrom(input.file);
	const text = textFrom(bytes, input.encoding);
	const separator = input.delimiter === "tab" ? "\t" : ",";
	const [header, ...records] = parseRows(text, separator);
	const headers = header?.map(value => value.trim());
	if (!headers || headers.length < 2 || headers.some(value => !value || value.length > 100) || new Set(headers).size !== headers.length) {
		throw new InputError("第一列需要是至少兩個不同的欄名。請確認分隔格式，並整理重複或空白欄名。");
	}
	const invalid = records.findIndex(row => row.length !== headers.length);
	if (invalid !== -1) throw new InputError(`第 ${invalid + 1} 筆資料的欄位數與標題不同。`);
	return { headers, records, digest: createHash("sha256").update(bytes).digest("hex") };
}

function statementDate(raw) {
	const value = raw.trim();
	const match = /^(\d{2,4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?:[T ]\d\d:\d\d(?::\d\d)?)?$/.exec(value);
	if (!match) return null;
	const [, y, m, d] = match;
	const year = y.length < 4 ? Number(y) + 1911 : Number(y);
	const iso = `${String(year).padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
	return validDate(iso) ? iso : null;
}

function minorAmount(raw) {
	const match = /^([+-]?)(\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.(\d{1,2}))?$/.exec(raw.trim().replace("−", "-"));
	if (!match) return null;
	const [, sign, integer, fraction = ""] = match;
	return (Number(integer.replaceAll(",", "")) * 100 + Number(fraction.padEnd(2, "0"))) * (sign === "-" ? -1 : 1);
}

export function normalizeStatement(statement, input, scope) {
	const { headers, records, digest } = statement;
	const { mapping, account, defaultCurrency } = input;
	if (typeof account !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u.test(account)) {
		throw new InputError("請輸入 1 至 40 個字元的帳戶暱稱。");
	}
	if (!mapping || typeof mapping !== "object" || !/^[A-Z]{3}$/.test(defaultCurrency || "")) throw new InputError("請選擇明細欄位與幣別。");
	const keys = ["date", "memo", "amount", "debit", "credit", "currency", "externalId"];
	const index = Object.fromEntries(keys.map(key => [key, headers.indexOf(mapping[key])]));
	const picked = keys.filter(key => mapping[key]);
	if (
		picked.some(key => index[key] === -1) ||
		new Set(picked.map(key => index[key])).size !== picked.length ||
		index.date < 0 ||
		index.memo < 0 ||
		(index.amount >= 0 ? index.debit >= 0 || index.credit >= 0 : index.debit < 0 && index.credit < 0)
	) {
		throw new InputError("請選擇日期、摘要及一種金額方式，每個欄位只選一次。");
	}

	const rows = [];
	let skipped = 0;
	records.forEach((row, ordinal) => {
		const cell = key => (row[index[key]] ?? "").trim();
		const date = statementDate(cell("date"));
		if (!date) throw new InputError(`第 ${ordinal + 1} 筆交易的日期格式無法確認，請先整理為年／月／日。`);
		if (scope.mode === "range" && (date < scope.start || date > scope.end)) {
			skipped++;
			return;
		}
		const debit = cell("debit") ? minorAmount(cell("debit")) : 0;
		const credit = cell("credit") ? minorAmount(cell("credit")) : 0;
		const amount = index.amount >= 0 ? minorAmount(cell("amount")) : debit === null || credit === null || debit < 0 || credit < 0 || (debit !== 0 && credit !== 0) ? null : credit - debit;
		const currency = (cell("currency") || defaultCurrency).toUpperCase();
		if (amount === null || !/^[A-Z]{3}$/.test(currency)) throw new InputError(`第 ${ordinal + 1} 筆交易的金額或幣別有誤。`);
		const externalId = cell("externalId");
		const key = externalId ? `id:${externalId}` : `file:${digest}:${ordinal}`;
		rows.push({ key: createHash("sha256").update(key).digest("hex"), date, memo: cell("memo"), amount, currency });
	});
	return { rows, skipped };
}
