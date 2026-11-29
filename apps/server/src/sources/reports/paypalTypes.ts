export const paypalCancelledStatus = (status: string) =>
	/^(cancelled|canceled|denied|declined|failed|expired|reversed|void|voided|已取消|已拒絕|被拒絕|失敗|已過期|已撤銷|已作廢)$/i.test(status.trim());
export const paypalFundingType = (type: string) =>
	/^(一般卡片存款|一般銀行存款|一般提款|一般貨幣轉換|一般信用卡提款|一般卡片提領|銀行存款至 PayPal 帳戶|general card deposit|general credit card deposit|general bank deposit|general withdrawal|general card withdrawal|general credit card withdrawal|general currency conversion|bank deposit to pp account)$/i.test(
		type.trim()
	);
