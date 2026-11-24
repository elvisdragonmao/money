import {
	ArrowRightIcon,
	CreditCardIcon,
	PencilSimpleIcon,
	TrendUpIcon,
	WalletIcon
} from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import { AssetHero } from "@/features/insights/FinancialPanels";
import { PaymentReminders } from "@/features/insights/PaymentReminders";
import { assetSummary } from "@/data/model";
import {
	type Account,
	accountSchema,
	balanceFor,
	currencies,
	money,
	rates,
	shortDate,
	type Workspace
} from "@/data/model";
import {
	accountIcon,
	AddButton,
	Badge,
	Button,
	Dialog,
	Field,
	Glyph,
	PageHead,
	PanelTitle,
	Select
} from "@/ui/components";

export function Accounts({ data, save }: { data: Workspace; save: (account: Account) => void }) {
	const [editor, setEditor] = useState<Account | "new">();
	const [position, setPosition] = useState(false);
	const value = assetSummary(data);
	const { accounts, transactions } = data;
	const mapped = accounts.map(account => ({ account, balance: balanceFor(account, transactions) }));
	const investment = mapped.filter(({ account }) => account.type === "投資");
	const card = mapped.filter(({ account }) => account.type === "信用卡");
	const cash = mapped.filter(({ account }) => account.type !== "投資" && account.type !== "信用卡");
	const twd = (rows: typeof mapped) =>
		rows.reduce((sum, { account, balance }) => sum + balance * rates[account.currency], 0);
	return (
		<>
			<PageHead title="帳戶與資產">
				<a className="btn control" href="#/sync">
					資料來源
				</a>
				<AddButton onClick={() => setEditor("new")} label="新增帳戶" />
			</PageHead>
			<AssetHero data={data} />
			<PaymentReminders data={data} onAccount={setEditor} />
			<div className="stat-grid three">
				<section className="stat-card stat-marked">
					<div className="stat-label">
						<Glyph tone="lime">
							<WalletIcon size={18} />
						</Glyph>
						可用資金
					</div>
					<strong>{money(twd(cash))}</strong>
					<p>存款、電子支付與隨身現金</p>
				</section>
				<section className="stat-card">
					<div className="stat-label">
						<Glyph tone="purple">
							<CreditCardIcon size={18} />
						</Glyph>
						信用卡待付款
					</div>
					<strong>{money(-twd(card))}</strong>
					<p>
						{card[0]?.account.due
							? `最近繳款日 ${shortDate(
									card
										.map(row => row.account.due)
										.filter(Boolean)
										.sort()[0]!
								)}`
							: "以最新入帳餘額計算"}
					</p>
				</section>
				<section className="stat-card">
					<div className="stat-label">
						<Glyph tone="blue">
							<TrendUpIcon size={18} />
						</Glyph>
						投資估值
					</div>
					<strong>{money(twd(investment))}</strong>
					<p>
						未實現損益{" "}
						{money(
							investment.reduce(
								(sum, { account, balance }) =>
									sum + (balance - (account.cost ?? balance)) * rates[account.currency],
								0
							)
						)}
					</p>
				</section>
			</div>
			<section className="panel">
				<PanelTitle actions={<Button onClick={() => setPosition(true)}>查看部位明細</Button>}>
					帳戶清冊
				</PanelTitle>
				<div className="table-scroll">
					<table className="table data-table general-table">
						<thead>
							<tr>
								<th scope="col">帳戶</th>
								<th scope="col">類型</th>
								<th scope="col">幣別</th>
								<th scope="col" className="numeric-col">
									原幣餘額
								</th>
								<th scope="col" className="numeric-col">
									折合台幣
								</th>
								<th scope="col" className="end-col">
									操作
								</th>
							</tr>
						</thead>
						<tbody>
							{mapped.map(({ account, balance }) => {
								const Icon = accountIcon[account.type];
								return (
									<tr key={account.id}>
										<td>
											<div className="row-identity">
												<Glyph tone={account.tone}>
													<Icon size={18} weight="duotone" />
												</Glyph>
												<span className="row-name">{account.name}</span>
											</div>
										</td>
										<td>{account.type}</td>
										<td>
											<Badge>{account.currency}</Badge>
										</td>
										<td className="numeric-col">{money(balance, account.currency)}</td>
										<td className="numeric-col">{money(balance * rates[account.currency])}</td>
										<td className="end-col">
											<div className="inline-actions">
												<a className="btn control control-quiet" href={`#/ledger?account=${account.id}`}>
													明細 <ArrowRightIcon size={15} />
												</a>
												<Button
													variant="icon"
													aria-label={`編輯 ${account.name}`}
													onClick={() => setEditor(account)}
												>
													<PencilSimpleIcon size={16} />
												</Button>
											</div>
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
				<p className="panel-caption">折算匯率 1 USD / USDC = NT$ {rates.USD}</p>
			</section>
			<section className="panel later-panel">
				<PanelTitle
					actions={
						<a className="text-link" href="#/flows">
							核銷明細 <ArrowRightIcon size={15} />
						</a>
					}
				>
					負債、應收與部位
				</PanelTitle>
				<dl className="amount-list panel-inner">
					<div>
						<dt>信用卡應付</dt>
						<dd>{money(-value.debt)}</dd>
					</div>
					<div>
						<dt>刷卡授權保留</dt>
						<dd>{money(-value.reserved)}</dd>
					</div>
					<div>
						<dt>代墊應收</dt>
						<dd>{money(value.receivable)}</dd>
					</div>
					<div>
						<dt>投資估值</dt>
						<dd>{money(value.investing)}</dd>
					</div>
				</dl>
			</section>
			{position && (
				<Dialog title="投資部位明細" close={() => setPosition(false)}>
					<div className="dialog-form">
						{investment.map(({ account, balance }) => (
							<section key={account.id}>
								<h2>{account.name}</h2>
								<dl className="amount-list">
									<div>
										<dt>投入本金</dt>
										<dd>{money(account.cost ?? balance, account.currency)}</dd>
									</div>
									<div>
										<dt>目前估值</dt>
										<dd>
											{money(balance, account.currency)} · {money(balance * rates[account.currency])}
										</dd>
									</div>
									<div>
										<dt>未實現損益</dt>
										<dd>{money((balance - (account.cost ?? balance)) * rates[account.currency])}</dd>
									</div>
								</dl>
							</section>
						))}
					</div>
				</Dialog>
			)}
			{editor && (
				<AccountEditor
					data={data}
					account={editor === "new" ? undefined : editor}
					close={() => setEditor(undefined)}
					onSave={account => {
						save(account);
						setEditor(undefined);
					}}
				/>
			)}
		</>
	);
}

function AccountEditor({
	data,
	account,
	close,
	onSave
}: {
	data: Workspace;
	account?: Account;
	close: () => void;
	onSave: (account: Account) => void;
}) {
	const [type, setType] = useState<Account["type"]>(account?.type ?? "銀行帳戶");
	const [error, setError] = useState(false);
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const fields = new FormData(event.currentTarget);
		const parsed = accountSchema.safeParse({
			...account,
			id: account?.id ?? crypto.randomUUID(),
			tone: account?.tone ?? "blue",
			name: fields.get("name"),
			type,
			currency: account?.currency ?? fields.get("currency"),
			balance: Number(fields.get("balance")),
			cost: fields.get("cost") ? Number(fields.get("cost")) : undefined,
			due: fields.get("due") || undefined,
			paymentAccount: fields.get("paymentAccount") || undefined
		});
		if (parsed.success) onSave(parsed.data);
		else setError(true);
	}
	return (
		<Dialog title={account ? "編輯帳戶" : "新增帳戶"} close={close}>
			<form className="dialog-form" onSubmit={submit}>
				<div className="form-grid">
					<Field label="帳戶名稱" wide>
						<input className="input field-control" name="name" defaultValue={account?.name} required />
					</Field>
					<Field label="類型">
						<Select value={type} onChange={event => setType(event.target.value as Account["type"])}>
							{Object.keys(accountIcon).map(item => (
								<option key={item}>{item}</option>
							))}
						</Select>
					</Field>
					<Field label="幣別">
						<Select name="currency" defaultValue={account?.currency} disabled={!!account}>
							{currencies.map(item => (
								<option key={item}>{item}</option>
							))}
						</Select>
					</Field>
					<Field label="基準餘額">
						<input
							className="input field-control"
							name="balance"
							type="number"
							step="any"
							defaultValue={account?.balance ?? 0}
							required
						/>
					</Field>
					{type === "投資" && (
						<Field label="持有成本">
							<input
								className="input field-control"
								name="cost"
								type="number"
								min="0"
								step="any"
								defaultValue={account?.cost}
							/>
						</Field>
					)}
					{type === "信用卡" && (
						<Field label="繳款日">
							<input className="input field-control" name="due" type="date" defaultValue={account?.due} />
						</Field>
					)}
					{type === "信用卡" && (
						<Field label="扣款帳戶">
							<Select name="paymentAccount" defaultValue={account?.paymentAccount ?? ""}>
								<option value="">未指定</option>
								{data.accounts
									.filter(item => item.type === "銀行帳戶" && item.currency === (account?.currency ?? "TWD"))
									.map(item => (
										<option key={item.id} value={item.id}>
											{item.name}
										</option>
									))}
							</Select>
						</Field>
					)}
				</div>
				{error && (
					<p className="form-error" role="alert">
						請檢查帳戶名稱和數值。
					</p>
				)}
				<div className="form-actions">
					<Button onClick={close} variant="quiet">
						取消
					</Button>
					<Button type="submit" variant="primary">
						儲存帳戶
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
