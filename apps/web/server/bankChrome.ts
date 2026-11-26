import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout } from "node:timers/promises";
import { bankDisplay } from "./bankDisplay.ts";
import { chromium } from "playwright-core";

export function bankChromeArguments(directory: string, port: number, headless: boolean, platform: NodeJS.Platform = process.platform) {
	return [
		"--user-data-dir=" + directory,
		"--remote-debugging-port=" + port,
		"--remote-debugging-address=127.0.0.1",
		"--no-first-run",
		"--no-default-browser-check",
		...(headless && platform !== "linux" ? ["--headless=new"] : []),
		"about:blank"
	];
}

export async function openChromeProfile(directory: string, executablePath: string, headless = true) {
	const reservation = createServer();
	await new Promise<void>((resolve, reject) => {
		reservation.once("error", reject);
		reservation.listen(0, "127.0.0.1", resolve);
	});
	const address = reservation.address();
	if (!address || typeof address === "string") throw new Error("無法配置銀行瀏覽器連線");
	const port = address.port;
	await new Promise<void>((resolve, reject) => reservation.close(error => (error ? reject(error) : resolve())));
	const display = await bankDisplay();
	const chrome = spawn(executablePath, bankChromeArguments(directory, port, headless), { stdio: "ignore", env: display.env });
	chrome.once("exit", display.close);
	let failure: Error | undefined;
	chrome.once("error", error => {
		failure = error;
	});
	try {
		for (let attempt = 0; attempt < 40; attempt++) {
			if (failure) throw failure;
			if (chrome.exitCode !== null || chrome.signalCode !== null) throw new Error("銀行專用 Chrome 未能啟動，請確認設定檔是否已開啟");
			const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }).catch(() => undefined);
			if (browser) {
				const context = browser.contexts()[0];
				if (!context) throw new Error("Chrome 未提供銀行工作階段");
				context.once("close", () => chrome.kill("SIGTERM"));
				browser.once("disconnected", () => chrome.kill("SIGTERM"));
				return context;
			}
			await setTimeout(200);
		}
		throw new Error("啟動銀行專用 Chrome 逾時");
	} catch (error) {
		chrome.kill("SIGTERM");
		display.close();
		throw error;
	}
}
