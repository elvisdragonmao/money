import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

process.umask(0o077);
const config = loadConfig();
const app = await createApp(config.app);
const address = await app.listen({ host: config.host, port: config.port });
console.log(`em$ ${address}`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
	process.once(signal, () => {
		void app.close();
	});
