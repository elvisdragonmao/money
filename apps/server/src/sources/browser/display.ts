import { spawn } from "node:child_process";

const passedVariables = /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|TZ|TMPDIR|TMP|TEMP|DISPLAY|XAUTHORITY|WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|LC_\w+|XDG_\w+|FONTCONFIG_\w+)$/;

/**
 * Environment for Chromium and Xvfb. Bank pages run in these processes, so they must not inherit the ledger
 * password, MCP/worker tokens or API keys from the server environment.
 */
export function browserEnv(extra: Record<string, string> = {}) {
	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(process.env)) if (value !== undefined && passedVariables.test(name)) env[name] = value;
	return { ...env, ...extra };
}

export async function bankDisplay() {
	if (process.platform !== "linux" || process.env.DISPLAY) return { env: browserEnv(), close: () => {} };
	const display = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1440x1000x24", "-nolisten", "tcp", "-noreset"], { stdio: ["ignore", "ignore", "ignore", "pipe"], env: browserEnv() });
	const close = () => {
		display.kill("SIGTERM");
	};
	try {
		const number = await new Promise<string>((resolve, reject) => {
			let output = "";
			const timer = setTimeout(() => {
				clearTimeout(timer);
				reject(new Error("虛擬螢幕啟動逾時"));
			}, 6000);
			const fail = () => {
				clearTimeout(timer);
				reject(new Error("無法啟動虛擬螢幕，請確認伺服器已安裝 xvfb"));
			};
			display.once("error", fail);
			display.once("exit", fail);
			display.stdio[3]?.on("data", chunk => {
				output += chunk.toString();
				const match = output.match(/^(\d+)\n/);
				if (match) {
					clearTimeout(timer);
					resolve(match[1]);
				}
			});
		});
		return { env: browserEnv({ DISPLAY: ":" + number }), close };
	} catch (error) {
		close();
		throw error;
	}
}
