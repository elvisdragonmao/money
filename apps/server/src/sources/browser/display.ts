import { spawn } from "node:child_process";

export async function bankDisplay() {
	if (process.platform !== "linux" || process.env.DISPLAY) return { env: process.env, close: () => {} };
	const display = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1440x1000x24", "-nolisten", "tcp", "-noreset"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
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
		return { env: { ...process.env, DISPLAY: ":" + number }, close };
	} catch (error) {
		close();
		throw error;
	}
}
