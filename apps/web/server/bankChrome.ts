import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { chromium } from "playwright-core";

export async function openChromeProfile(directory: string, executablePath: string) {
	const portFile = join(directory, "DevToolsActivePort");
	await rm(portFile, { force: true });
	const process = spawn(
		executablePath,
		["--user-data-dir=" + directory, "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--no-first-run", "--no-default-browser-check", "about:blank"],
		{ stdio: "ignore" }
	);
	let failure: Error | undefined;
	process.once("error", error => {
		failure = error;
	});
	try {
		for (let attempt = 0; attempt < 50; attempt++) {
			if (failure) throw failure;
			if (process.exitCode !== null) throw new Error("銀行專用 Chrome 未能啟動，請確認設定檔是否已開啟");
			const port = await readFile(portFile, "utf8").then(
				text => Number(text.split("\n")[0]),
				() => NaN
			);
			if (Number.isInteger(port) && port > 0 && port < 65536) {
				const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 6000 });
				const context = browser.contexts()[0];
				if (!context) throw new Error("Chrome 未提供銀行工作階段");
				context.once("close", () => process.kill("SIGTERM"));
				browser.once("disconnected", () => process.kill("SIGTERM"));
				return context;
			}
			await setTimeout(200);
		}
		throw new Error("啟動銀行專用 Chrome 逾時");
	} catch (error) {
		process.kill("SIGTERM");
		throw error;
	}
}
