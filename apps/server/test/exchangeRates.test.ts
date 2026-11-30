import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCbcRates, withExchangeMatches } from "../src/sync/exchangeRates.ts";
import { emptyWorkspace } from "../src/workspace/bootstrap.ts";
test("validates official CBC field names and retains only quotes relevant to ether.fi dates", () => {
	const quotes = parseCbcRates([
		{ 日期: "20261127", NTD_USD: "32.935" },
		{ 日期: "20261130", NTD_USD: "33" }
	]);
	assert.equal(quotes[0].date, "2026-11-27");
	assert.throws(() => parseCbcRates([{ 日期: "bad", NTD_USD: "x" }]));
	const data = emptyWorkspace();
	data.accounts.push({ id: "e", name: "ether.fi", source: "etherfi", currency: "USD", type: "電子支付", balance: 0, tone: "blue" });
	data.transactions.push({ id: "in", name: "入金", date: "2026-11-29", account: "e", amount: 1, kind: "transfer", status: "pending", bankFields: { direction: "in" } });
	assert.deepEqual(withExchangeMatches(data, quotes).usdTwdRates, [quotes[0]]);
});
