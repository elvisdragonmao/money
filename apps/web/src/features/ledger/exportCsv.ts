import Papa from "papaparse";

export function exportCsv(name: string, rows: Record<string, string | number | undefined>[]) {
	const csv = Papa.unparse(rows, { escapeFormulae: true });
	const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = `em-money-${name}.csv`;
	anchor.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
