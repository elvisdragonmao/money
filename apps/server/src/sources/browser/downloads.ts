import { readFile } from "node:fs/promises";
import type { Download } from "playwright-core";

type ReportDownload = Pick<Download, "suggestedFilename" | "failure" | "path" | "delete">;

export async function readDownloadedCsv(file: ReportDownload) {
	try {
		if (!/\.csv$/i.test(file.suggestedFilename()) || (await file.failure())) throw new Error("官方 CSV 下載未完成");
		return await readFile(await file.path(), "utf8");
	} finally {
		// Remove the raw report before parsing: malformed CSVs and read failures
		// must not leave files behind either.
		await file.delete();
	}
}
