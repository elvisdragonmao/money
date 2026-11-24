import { BellIcon } from "@phosphor-icons/react";
import { assetSummary, DEMO_DAY, money, shortDate, type Account, type Workspace } from "@/data/model";
import { Badge, Button, PanelTitle } from "@/ui/components";
import { dateOffset } from "@/ui/Period";

export function PaymentReminders({
	data,
	onAccount
}: {
	data: Workspace;
	onAccount?: (account: Account) => void;
}) {
	const { tracked } = assetSummary(data);
	const cards = tracked.filter(
		({ account, balance }) =>
			account.type === "信用卡" && account.due && account.due <= dateOffset(DEMO_DAY, 3) && balance < 0
	);
	const demand = new Map<string, number>();
	for (const { account, balance } of cards) {
		if (account.paymentAccount)
			demand.set(account.paymentAccount, (demand.get(account.paymentAccount) ?? 0) - balance);
	}
	if (!cards.length) return null;
	return (
		<section className="panel payment-reminders">
			<PanelTitle actions={<BellIcon size={18} />}>近期繳款</PanelTitle>
			{cards.map(({ account, balance }) => {
				const payer = tracked.find(item => item.account.id === account.paymentAccount);
				const available = payer && payer.account.currency === account.currency ? payer.balance : undefined;
				const deficit =
					available === undefined ? undefined : Math.max(0, (demand.get(payer!.account.id) ?? 0) - available);
				return (
					<details key={account.id} className="asset-details">
						<summary>
							<span>
								{account.name} · {shortDate(account.due!)}
							</span>
							<Badge tone={deficit === 0 ? "green" : "amber"}>
								{deficit === undefined ? "待繳款" : deficit ? "扣款餘額不足" : "扣款餘額足夠"}
							</Badge>
							<strong>{money(-balance, account.currency)}</strong>
						</summary>
						<dl className="amount-list">
							<div>
								<dt>應繳金額</dt>
								<dd>{money(-balance, account.currency)}</dd>
							</div>
							<div>
								<dt>扣款帳戶</dt>
								<dd>{payer?.account.name ?? "未設定"}</dd>
							</div>
							{available !== undefined && (
								<div>
									<dt>扣款帳戶餘額</dt>
									<dd>{money(available, account.currency)}</dd>
								</div>
							)}
							{!!deficit && (
								<div>
									<dt>尚差</dt>
									<dd>{money(deficit, account.currency)}</dd>
								</div>
							)}
						</dl>
						{onAccount ? (
							<Button onClick={() => onAccount(account)}>設定扣款帳戶</Button>
						) : (
							<a className="btn control" href="#/accounts">
								管理扣款帳戶
							</a>
						)}
					</details>
				);
			})}
		</section>
	);
}
