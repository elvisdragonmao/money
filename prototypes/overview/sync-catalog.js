"use strict";

const syncSources = [
	{ id: "cathy", name: "國泰世華", detail: "CUBE App 可按日期匯出電子存摺", url: "https://www.cathaybk.com.tw/cathaybk/personal/contact/help/faq/?MA=&c=atm&s=maximum" },
	{ id: "taishin", name: "台新銀行", detail: "Richart／個人網銀可查歷史明細", url: "https://web.taishinbank.com.tw/TSB/customer-service-center/qa/index.html?nav1=type05" },
	{ id: "chinatrust", name: "中國信託", detail: "個人網銀歷史明細可下載加密 PDF", url: "https://service.ctbcbank.com/FAQ/Page01?kmid=10217" },
	{ id: "linebank", name: "LINE Bank", detail: "友善網銀可查帳戶交易明細表", url: "https://accessibility.linebank.com.tw/" },
	{
		id: "post",
		name: "中華郵政",
		detail: "網路郵局查交易明細與補寄數位帳戶對帳單",
		url: "https://www.post.gov.tw/post/internet/B_saving/index.jsp?ID=1628559021256&faq_kind_sn=154&lang=CHINESE&topage=5"
	},
	{ id: "jkpay", name: "街口支付", detail: "App 查交易紀錄，較早明細可向客服申請", url: "https://www.jkopay.com/app/contract_and_policy.html" },
	{ id: "ipass", name: "iPASS MONEY", detail: "個人交易使用 iPASS MONEY App", url: "https://www.i-pass.com.tw/Page/iPMIntroduce" },
	{ id: "linepay", name: "LINE Pay", detail: "網頁登入為商店後台，個人入口在 App", url: "https://pay.line.me/portal/tw/main" },
	{ id: "wise", name: "Wise", detail: "網站交易紀錄支援 CSV 匯出", url: "https://wise.com/help/articles/2489458/how-do-i-download-my-transaction-history" },
	{ id: "paypal", name: "PayPal", detail: "網站自訂交易活動報告支援 CSV", url: "https://www.paypal.com/tw/cshelp/article/help145" }
];

if (typeof module !== "undefined") module.exports = syncSources;
