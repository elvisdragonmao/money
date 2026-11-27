import { rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { bankIds, bankUrls } from "../sources/registry.ts";
import { openBank } from "../sources/browser/reader.ts";
import { dataDir } from "../config.ts";

const bank = z.enum(bankIds).parse(process.argv[2]);
const directory = process.env.EM_MONEY_BROWSER_DIR || join(dataDir(), "browser-profiles");
const browser = z.string().min(1).parse(process.env.EM_MONEY_CHROMIUM);
process.umask(0o077);
if (bank !== "cathay") await rm(join(directory, bank, "storage-state.json"), { force: true });
const context = await openBank(directory, bank, browser, false);
const closed = new Promise<void>(resolve => context.once("close", () => resolve()));
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(bankUrls[bank], { waitUntil: "domcontentloaded" });
process.once("SIGINT", () => void context.close());
await closed;
