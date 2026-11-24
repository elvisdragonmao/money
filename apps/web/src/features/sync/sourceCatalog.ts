import type { Source } from "@/data/model";

export const officialHelp: Record<string, string> = {
	cathay: "https://www.cathaybk.com.tw/cathaybk/personal/contact/help/faq/",
	line: "https://accessibility.linebank.com.tw/",
	ipass: "https://www.i-pass.com.tw/Page/iPMIntroduce",
	wise: "https://wise.com/help/articles/2489458/how-do-i-download-my-transaction-history",
	taishin: "https://web.taishinbank.com.tw/TSB/customer-service-center/qa/index.html?nav1=type05",
	chinatrust: "https://service.ctbcbank.com/FAQ/Page01?kmid=10217",
	post: "https://www.post.gov.tw/post/internet/B_saving/index.jsp?ID=1628559021256&faq_kind_sn=154&lang=CHINESE&topage=5",
	jkpay: "https://www.jkopay.com/app/contract_and_policy.html",
	paypal: "https://www.paypal.com/tw/cshelp/article/help145"
};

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
