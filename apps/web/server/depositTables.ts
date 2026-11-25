import type { Locator } from "playwright-core";

type Table = { headings: string[]; rows: string[][] };

function dateOf(value: string) {
	const match = value.trim().match(/^(\d{2,4})[.\/年-](\d{1,2})[.\/月-](\d{1,2})(?:\D|$)/);
	if (!match) return;
	const year = Number(match[1]) + (match[1].length < 4 ? 1911 : 0);
	return `${year}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}
function moneyOf(value: string) {
	const text = value
		.trim()
		.replace(/[,\s]/g, "")
		.replace(/^(NT\$|TWD)/, "")
		.replace(/−/g, "-");
	if (/^(|—|–|-)$/.test(text)) return 0;
	if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(text)) return NaN;
	return Math.round(Number(text) * 100);
}

export function parseDepositTable({ headings, rows }: Table) {
	const labels = headings.map(heading => heading.replace(/\s+/g, ""));
	const date = labels.findIndex(label => /^(交易日期|交易日|日期|帳務日期|交易時間|時間|日期時間|交易日期時間)$/.test(label));
	const memo = labels.findIndex(label => /^(摘要|備註|說明|交易摘要|交易項目|交易說明|交易備註|交易內容)$/.test(label));
	const posted = labels.findIndex(label => /^(帳務日期|帳務日)$/.test(label));
	const deposited = labels.findIndex(label => /^(存入(金額)?|轉入(金額)?|存款(額|金額)?|收入|收入金額|貸方金額)$/.test(label));
	const spent = labels.findIndex(label => /^(提領(金額)?|提出(金額)?|轉出(金額)?|提款(金額)?|支出(金額)?|扣款(金額)?|借方金額)$/.test(label));
	const signed = labels.findIndex(label => /^(金額|交易金額)$/.test(label));
	const balance = labels.findIndex(label => /^(餘額|存款餘額|帳戶餘額|結存餘額|結餘|可用餘額)$/.test(label));
	if (date < 0 || memo < 0 || (signed < 0 && (deposited < 0 || spent < 0))) return;
	const detailColumns = labels.flatMap((label, index) => (/^(說明|摘要|交易資訊|備註|註記|對方帳號)$/.test(label) ? [{ label, index }] : []));
	const transactions = rows.flatMap(row => {
		if (!row[date] || !dateOf(row[date])) return [];
		const amount = row[signed] ?? "";
		const direction = amount.match(/^(存入|收入|轉入|匯入|存款|提款|支出|轉出|匯出|扣款|提領|提出)\s*/);
		const amountMinor =
			deposited >= 0 && spent >= 0
				? Math.abs(moneyOf(row[deposited] ?? "")) - Math.abs(moneyOf(row[spent] ?? ""))
				: direction
					? (/^(存入|收入|轉入|匯入|存款)$/.test(direction[1]) ? 1 : -1) * Math.abs(moneyOf(amount.slice(direction[0].length)))
					: /^[+−-]/.test(amount.trim())
						? moneyOf(amount)
						: NaN;
		if (!Number.isSafeInteger(amountMinor) || !amountMinor) throw new Error("Unrecognized account entry");
		const bankFields = Object.fromEntries(detailColumns.map(({ label, index }) => [label, row[index]?.trim() ?? ""]).filter(([, value]) => value && !/^[—–−-]$/.test(value)));
		const hasDetails = detailColumns.some(({ label }) => ["交易資訊", "備註", "註記", "對方帳號"].includes(label) && label !== labels[memo]);
		const time = row[date].match(/(?:\s|T)((?:[01]\d|2[0-3]):[0-5]\d)(?!\d)/)?.[1];
		const postingDate = posted >= 0 ? dateOf(row[posted] ?? "") : undefined;
		return [
			{
				date: dateOf(row[date])!,
				...(postingDate ? { posted: postingDate } : {}),
				...(time ? { time } : {}),
				memo: row[memo]?.trim() || "銀行交易",
				...(hasDetails ? { bankFields } : {}),
				amountMinor,
				balanceMinor: balance >= 0 ? moneyOf(row[balance] ?? "") : undefined
			}
		];
	});
	return transactions;
}

export async function readDepositTables(tables: Locator): Promise<Table[]> {
	return tables.evaluateAll(elements =>
		elements.map(element => {
			const lines = Array.from((element as HTMLTableElement).rows);
			const header = lines.findIndex(row => !!row.querySelector("th"));
			const cells = (row: HTMLTableRowElement) =>
				Array.from(row.cells)
					.filter(cell => getComputedStyle(cell).display !== "none")
					.map(cell => cell.innerText.trim());
			return {
				headings: lines[header] ? cells(lines[header]) : [],
				rows: lines.slice(header + 1).map(cells)
			};
		})
	);
}
