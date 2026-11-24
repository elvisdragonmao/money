import {
	ArrowRightIcon,
	ArrowsLeftRightIcon,
	BankIcon,
	CreditCardIcon,
	PencilSimpleIcon,
	PlusIcon,
	TrendUpIcon,
	WalletIcon
} from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import {
	type Account,
	accountSchema,
	balanceFor,
	currencies,
	money,
	outstanding,
	rates,
	shortDate,
	type Transaction,
	type Workspace
} from "@/data/model";
import {
	AccountName,
	accountIcon,
	AddButton,
	Badge,
	Button,
	Dialog,
	Empty,
	Field,
	Glyph,
	PageHead,
	PanelTitle,
	Select
} from "@/ui/components";

export function Flows({ data, repay }: { data: Workspace; repay: (row: Transaction) => void }) {
	const [tab, setTab] = useState<"open" | "all">("open");
	const { transactions, accounts } = data;
	const account = (id: string) => accounts.find(item => item.id === id);
	const transfers = transactions
		.filter(row => row.kind === "transfer" && row.peer)
		.toSorted((a, b) => b.date.localeCompare(a.date));
	const advances = transactions
		.filter(row => row.kind === "advance" && row.status === "done")
		.map(row => ({ row, remaining: outstanding(transactions, row) }));
	const due = advances.reduce(
		(sum, { row, remaining }) => sum + remaining * rates[account(row.account)?.currency ?? "TWD"],
		0
	);
	const recovered = transactions
		.filter(row => row.kind === "repayment" && row.status === "done")
		.reduce((sum, row) => sum + row.amount * rates[account(row.account)?.currency ?? "TWD"], 0);
	const visible = advances.filter(item => tab === "all" || item.remaining);
	return (
		<>
			<PageHead title="資金流向" description="追蹤本人互轉、提款與代墊回收。" />
			<div className="stat-grid three">
				<section className="stat-card stat-marked">
					<div className="stat-label">
						<Glyph tone="lime">
							<WalletIcon size={18} />
						</Glyph>
						待收代墊
					</div>
					<strong>{money(due)}</strong>
					<p>{advances.filter(item => item.remaining).length} 筆尚待回收</p>
				</section>
				<section className="stat-card">
					<div className="stat-label">
						<Glyph tone="green">
							<BankIcon size={18} />
						</Glyph>
						已收回
					</div>
					<strong>{money(recovered)}</strong>
					<p>列入現金流，沖銷應收</p>
				</section>
				<section className="stat-card">
					<div className="stat-label">
						<Glyph tone="blue">
							<ArrowsLeftRightIcon size={18} />
						</Glyph>
						已配對互轉
					</div>
					<strong>{transfers.filter(row => row.status === "done").length} 筆</strong>
					<p>不計入收入與支出</p>
				</section>
			</div>
			<section className="panel">
				<PanelTitle
					actions={
						<div className="segmented">
							<button type="button" aria-pressed={tab === "open"} onClick={() => setTab("open")}>
								待收回
							</button>
							<button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>
								全部
							</button>
						</div>
					}
				>
					代墊與應收
				</PanelTitle>
				{visible.length ? (
					<div className="table-scroll">
						<table className="table data-table general-table">
							<thead>
								<tr>
									<th scope="col">日期</th>
									<th scope="col">代墊項目</th>
									<th scope="col" className="numeric-col">
										總付款
									</th>
									<th scope="col" className="numeric-col">
										個人自付
									</th>
									<th scope="col" className="numeric-col">
										尚待回收
									</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{visible.map(({ row, remaining }) => {
									const currency = account(row.account)?.currency;
									return (
										<tr key={row.id}>
											<td className="muted">{shortDate(row.date)}</td>
											<td>
												<span className="row-name">{row.name}</span>
												<span className="row-sub">{account(row.account)?.name}</span>
											</td>
											<td className="numeric-col">{money(row.amount, currency)}</td>
											<td className="numeric-col">{money(row.own ?? 0, currency)}</td>
											<td className="numeric-col">{money(remaining, currency)}</td>
											<td className="end-col">
												{remaining ? (
													<Button onClick={() => repay(row)}>
														<PlusIcon size={16} />
														登記回款
													</Button>
												) : (
													<Badge tone="green">已結清</Badge>
												)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				) : (
					<Empty text="這個檢視沒有代墊記錄" />
				)}
			</section>
			<section className="panel later-panel">
				<PanelTitle>帳戶互轉</PanelTitle>
				{transfers.length ? (
					<div className="table-scroll">
						<table className="table data-table general-table">
							<thead>
								<tr>
									<th scope="col">日期</th>
									<th scope="col">轉帳明細</th>
									<th scope="col">帳戶流向</th>
									<th scope="col" className="numeric-col">
										轉出金額
									</th>
									<th scope="col" className="end-col">
										狀態
									</th>
								</tr>
							</thead>
							<tbody>
								{transfers.map(row => (
									<tr key={row.id}>
										<td className="muted">{shortDate(row.date)}</td>
										<td>
											<span className="row-name">{row.name}</span>
										</td>
										<td>
											<span className="transfer-route">
												<AccountName account={account(row.account)} />
												<ArrowRightIcon size={16} />
												<AccountName account={account(row.peer!.account)} />
											</span>
										</td>
										<td className="numeric-col">{money(row.amount, account(row.account)?.currency)}</td>
										<td className="end-col">
											{row.status === "done" ? (
												<Badge tone="green">已配對</Badge>
											) : (
												<a href="#/review" className="text-link">
													前往核對 <ArrowRightIcon size={14} />
												</a>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<Empty text="目前沒有互轉記錄" />
				)}
			</section>
		</>
	);
}

export function Accounts({ data, save }: { data: Workspace; save: (account: Account) => void }) {
	const [editor, setEditor] = useState<Account | "new">();
	const { accounts, transactions } = data;
	const mapped = accounts.map(account => ({ account, balance: balanceFor(account, transactions) }));
	const investment = mapped.filter(({ account }) => account.type === "投資");
	const card = mapped.filter(({ account }) => account.type === "信用卡");
	const cash = mapped.filter(({ account }) => account.type !== "投資" && account.type !== "信用卡");
	const twd = (rows: typeof mapped) =>
		rows.reduce((sum, { account, balance }) => sum + balance * rates[account.currency], 0);
	return (
		<>
			<PageHead title="帳戶與資產" description="檢視原幣餘額、卡費及投資估值。">
				<AddButton onClick={() => setEditor("new")} label="新增帳戶" />
			</PageHead>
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
				<PanelTitle>帳戶清冊</PanelTitle>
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
				<p className="panel-caption">示範匯率：1 USD / USDC = NT$ {rates.USD}</p>
			</section>
			{editor && (
				<AccountEditor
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
	account,
	close,
	onSave
}: {
	account?: Account;
	close: () => void;
	onSave: (account: Account) => void;
}) {
	const [type, setType] = useState<Account["type"]>(account?.type ?? "銀行帳戶");
	const [error, setError] = useState(false);
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const parsed = accountSchema.safeParse({
			...account,
			id: account?.id ?? crypto.randomUUID(),
			tone: account?.tone ?? "blue",
			name: data.get("name"),
			type,
			currency: account?.currency ?? data.get("currency"),
			balance: Number(data.get("balance")),
			cost: data.get("cost") ? Number(data.get("cost")) : undefined,
			due: data.get("due") || undefined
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
