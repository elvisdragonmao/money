import type { Source } from "@/data/model";

export const additionalSources: Source[] = [
	{
		id: "taishin",
		name: "台新銀行",
		initial: "台",
		type: "銀行帳戶",
		status: "off",
		report: "存款往來明細",
		tone: "blue"
	},
	{
		id: "chinatrust",
		name: "中國信託",
		initial: "中",
		type: "銀行帳戶",
		status: "off",
		report: "帳戶交易明細",
		tone: "blue"
	},
	{
		id: "post",
		name: "中華郵政",
		initial: "郵",
		type: "銀行帳戶",
		status: "off",
		report: "數位帳戶對帳單",
		tone: "green"
	},
	{
		id: "jkpay",
		name: "街口支付",
		initial: "街",
		type: "電子支付",
		status: "off",
		report: "錢包交易明細",
		tone: "amber"
	},
	{
		id: "paypal",
		name: "PayPal",
		initial: "P",
		type: "電子支付",
		status: "off",
		report: "交易活動報告",
		tone: "blue"
	}
];
