import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCathayCardBills } from "../src/sources/banks/cathayCards.ts";
const ok = (content: unknown) => ({ success: true, returnCode: "0000", content });
const row = (transDesc: string, amount: number, consumeDate: string | null = "2026-03-01T00:00:00") => ({
	cardNo: "0000000000001234",
	consumeDate,
	beginValueDate: "2026-03-03T00:00:00",
	transDesc,
	amount
});
const packet = (groups: unknown[]) => ({
	month: "2026-03-23",
	info: ok({ paymentDeadline: "2026-04-09T00:00:00", currencyBillInfoList: [{ currency: "TWD", billDate: "2026-03-23T00:00:00", currentPaymentAmount: 100, paymentAmount: 0 }] }),
	detail: ok({ cardInfoList: [{ cardName: "CUBE", cardNumber: "0000000000001234" }], twdBillDetailInfo: groups, usdBillDetailInfo: null, cnyBillDetailInfo: null })
});
const group = (detailType: string, tradeData: unknown[], consumeSumAmount?: number) => ({ detailCurrencyType: "TWD", detailType, tradeData, consumeSumAmount });
test("card charges, refunds and payments have distinct directions and prior balances are excluded", () => {
	const s = parseCathayCardBills([
		packet([
			group("LastBillAmount", [row("上期帳單總額", 300, null)]),
			group("PaymentAmount", [row("ＦＩＳＣ跨行轉帳繳款", -200)], -200),
			group("PrimaryCardConsume", [row("餐廳", 100), row("退款", -30)], 70)
		])
	]);
	assert.equal(s.accounts[0].type, "信用卡");
	assert.deepEqual(
		s.transactions.map(t => [t.memo, t.amountMinor, t.kind]),
		[
			["ＦＩＳＣ跨行轉帳繳款", 20000, "transfer"],
			["餐廳", -10000, "expense"],
			["退款", 3000, "income"]
		]
	);
	assert.equal(s.transactions[1].bankFields?.["卡號末四碼"], "1234");
});
test("preserves identical purchases by occurrence and does not duplicate overlapping bills", () => {
	const p = packet([group("PrimaryCardConsume", [row("餐廳", 100), row("餐廳", 100)], 200)]);
	const s = parseCathayCardBills([p, p]);
	assert.equal(s.transactions.length, 2);
	assert.notEqual(s.transactions[0].id, s.transactions[1].id);
});
test("rejects failed bank responses, wrong month and subtotal mismatches", () => {
	assert.throws(() => parseCathayCardBills([{ ...packet([]), detail: { success: false } }]));
	assert.throws(() => parseCathayCardBills([{ ...packet([]), month: "2026-02-23" }]));
	assert.throws(() => parseCathayCardBills([packet([group("PrimaryCardConsume", [row("餐廳", 100)], 99)])]));
});

test("records authorization separately from settled credit balance and accepts only explicit empty unbilled data", async () => {
	const { parseCathayCardCurrent } = await import("../src/sources/banks/cathayCards.ts");
	const latest = ok({ dueDate: "2026-12-09T00:00:00", twdBillDetail: { currency: "TWD", billAmount: -3649 }, usdBillDetail: null });
	const quota = ok({ currentAmount: -3170 });
	const current = ok({ currentConsumeDetail: [{ consumeDate: "2026-11-13T00:00:00", merchantName: "稅款", twdAmount: 479, cardNo: "0000000000001234" }], queryIsOverLimit: false });
	const empty = { success: true, returnCode: "E702", content: { unBilledAmount: 0, unBilledCount: 0, twdUnbilledConsumeDetail: null, foreignUnbilledConsumeDetail: null, queryIsOverLimit: false } };
	const s = parseCathayCardCurrent(latest, quota, current, empty);
	assert.equal(s.accounts[0].balanceMinor, 364900);
	assert.equal(s.accounts[0].due, "2026-12-09");
	assert.equal(s.transactions[0].status, "waiting");
	assert.equal(s.transactions[0].amountMinor, -47900);
	assert.equal(s.transactions[0].reserved, true);
	assert.throws(() => parseCathayCardCurrent(latest, quota, current, { ...empty, returnCode: "AUTH_ERROR" }));
	assert.throws(() => parseCathayCardCurrent(latest, quota, current, { ...empty, content: { ...empty.content, unBilledCount: 1 } }));
});

test("sync stores authorization as waiting, imports once and removes only expired authorizations from a complete snapshot", async () => {
	const { importStatement } = await import("../src/sync/importStatement.ts");
	const { emptyWorkspace } = await import("../src/workspace/bootstrap.ts");
	const s = {
		accounts: [{ key: "card", name: "信用卡", type: "信用卡" as const, currency: "TWD" as const, balanceMinor: 364900, authorizationsComplete: true }],
		transactions: [
			{
				account: "card",
				id: "auth-1",
				date: "2026-11-13",
				memo: "稅款",
				amountMinor: -47900,
				kind: "expense" as const,
				status: "waiting" as const,
				reserved: true,
				bankFields: { 交易類型: "授權未請款" }
			}
		]
	};
	const first = importStatement(emptyWorkspace(), "cathay", s);
	assert.equal(first.data.transactions[0].status, "waiting");
	assert.equal(first.data.transactions[0].reserved, true);
	assert.equal(importStatement(first.data, "cathay", s).added, 0);
	const partial = importStatement(first.data, "cathay", { accounts: s.accounts.map(a => ({ ...a, authorizationsComplete: false })), transactions: [] });
	assert.equal(partial.data.transactions.length, 1);
	const cleared = importStatement(first.data, "cathay", { accounts: s.accounts, transactions: [] });
	assert.equal(cleared.data.transactions.length, 0);
});

test("unbilled purchases and fees retain identities when they move to a closed bill", async () => {
	const { parseCathayCardCurrent } = await import("../src/sources/banks/cathayCards.ts");
	const s = parseCathayCardCurrent(
		ok({ dueDate: "2026-04-09T00:00:00", twdBillDetail: { currency: "TWD", billAmount: 0 }, usdBillDetail: null }),
		ok({ currentAmount: 105 }),
		ok({ currentConsumeDetail: [], queryIsOverLimit: false }),
		ok({
			unBilledAmount: 105,
			unBilledCount: 1,
			twdUnbilledConsumeDetail: [
				{ consumeDate: "2026-03-01T00:00:00", merchantName: "SHOP", twdAmount: 100, currency: "TWD", valueDateTime: "2026-03-03T00:00:00", fee: 5, cardNo: "0000000000001234" }
			],
			foreignUnbilledConsumeDetail: null,
			queryIsOverLimit: false
		})
	);
	const closed = parseCathayCardBills([packet([group("PrimaryCardConsume", [row("SHOP", 100), row("國外交易手續費 -SHOP", 5)], 105)])]);
	assert.equal(s.transactions.length, 2);
	assert.deepEqual(
		s.transactions.map(t => t.id),
		closed.transactions.map(t => t.id)
	);
	assert.equal(s.accounts[0].balanceMinor, -10500);
});
