import type { Account, Kind } from "@em-money/core/model";
import { ArrowDownLeftIcon, ArrowsLeftRightIcon, BankIcon, CreditCardIcon, TrendUpIcon, WalletIcon } from "@phosphor-icons/react";
import InstitutionMark from "@/ui/InstitutionMark";
import { institutionMarks } from "@/ui/institutions";

export const kindIcon = {
	expense: CreditCardIcon,
	income: ArrowDownLeftIcon,
	transfer: ArrowsLeftRightIcon,
	advance: WalletIcon,
	repayment: ArrowDownLeftIcon,
	settlement: CreditCardIcon,
	split: ArrowsLeftRightIcon
} satisfies Record<Kind, unknown>;

export const accountIcon = {
	銀行帳戶: BankIcon,
	信用卡: CreditCardIcon,
	電子支付: WalletIcon,
	現金: WalletIcon,
	投資: TrendUpIcon
};

export function AccountName({ account }: { account?: Account }) {
	const Icon = accountIcon[account?.type ?? "現金"];
	return (
		<span className="account-name">
			{account?.source && institutionMarks.has(account.source) ? <InstitutionMark source={account.source} /> : <Icon size={15} />}
			<span className="account-name-label" title={account?.name}>
				{account?.name ?? "—"}
			</span>
		</span>
	);
}
