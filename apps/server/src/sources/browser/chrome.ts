import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { bankDisplay } from "./display.ts";
import { chromium } from "playwright-core";

export function bankChromeArguments(directory: string, port: number, headless: boolean, platform: NodeJS.Platform = process.platform) {
	return [
		"--user-data-dir=" + directory,
		"--remote-debugging-port=" + port,
		"--remote-debugging-address=127.0.0.1",
		"--no-first-run",
		"--no-default-browser-check",
		// A Chrome started with remote debugging reports navigator.webdriver = true, and CTBC's bot check then sends
		// every page to its APP-1053 "system busy" screen before the login form appears.
		"--disable-blink-features=AutomationControlled",
		...(headless && platform !== "linux" ? ["--headless=new"] : []),
		"about:blank"
	];
}

/** The port Chrome chose for --remote-debugging-port=0, from the DevToolsActivePort file it writes into the profile. */
async function activePort(directory: string) {
	const contents = await readFile(join(directory, "DevToolsActivePort"), "utf8").catch(() => "");
	const port = Number(contents.split("\n")[0]);
	return Number.isInteger(port) && port > 0 ? port : undefined;
}

/**
 * Starts a normal (non-automation) Chrome on the bank's profile and attaches over CDP. Chrome picks a free
 * loopback port itself, so no other process can take a port reserved for it between reservation and launch.
 */
export async function openChromeProfile(directory: string, executablePath: string, headless = true) {
	await rm(join(directory, "DevToolsActivePort"), { force: true });
	const display = await bankDisplay();
	const chrome = spawn(executablePath, bankChromeArguments(directory, 0, headless), { stdio: "ignore", env: display.env });
	chrome.once("exit", display.close);
	let failure: Error | undefined;
	chrome.once("error", error => {
		failure = error;
	});
	try {
		for (let attempt = 0; attempt < 40; attempt++) {
			if (failure) throw failure;
			if (chrome.exitCode !== null || chrome.signalCode !== null) throw new Error("銀行專用 Chrome 未能啟動，請確認設定檔是否已開啟");
			const port = await activePort(directory);
			const browser = port ? await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }).catch(() => undefined) : undefined;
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
