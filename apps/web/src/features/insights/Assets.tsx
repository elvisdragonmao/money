import InstitutionMark from "@/ui/InstitutionMark";
import InvestmentDetail from "@/features/insights/InvestmentDetail";
import { outstandingAdvances } from "@em-money/core/fundFlows";
import { Fragment, type FormEvent, useState } from "react";
import { type Account, accountSchema, assetSummary, currencies, money, rates, valuationRateDate, type Workspace } from "@em-money/core/model";
import { accountIcon, AddButton, Badge, Button, Checkbox, Dialog, Field, PageHead, PanelTitle, Select } from "@/ui/components";

export function Accounts({ data, save }: { data: Workspace; save: (account: Account) => void }) {
	const [editor, setEditor] = useState<Account | "new">();
	const [investmentId, setInvestmentId] = useState("");
	const value = assetSummary(data, outstandingAdvances(data));

	return (
		<div className="accounts-page">
			<PageHead title="帳戶與資產">
				<a className="btn control" href="#/sync">
					資料來源
				</a>
				<AddButton onClick={() => setEditor("new")} label="新增帳戶" />
			</PageHead>
			<div className="account-available">
				<div>
					<span>手頭可用臺幣</span>
					<strong>{money(value.localCash)}</strong>
				</div>
				<div>
					<span>手頭可用美金</span>
					<strong>{money(value.availableUsd, "USD")}</strong>
					{!value.usdKnown && (
						<p>
							未取得餘額：
							{value.included
								.filter(({ account }) => ["USD", "USDC"].includes(account.currency) && !["投資", "信用卡"].includes(account.type) && account.balanceKnown === false)
								.map(({ account }) => account.name)
								.join("、")}
						</p>
					)}
				</div>
			</div>
			<div className="account-available account-positions">
				<div>
					<span>投資</span>
					<strong>{value.investmentKnown ? money(value.investing) : "—"}</strong>
					<p>未實現損益 {value.investmentKnown ? money(value.gains) : "—"}</p>
				</div>
				<div>
					<span>代墊</span>
					<strong>{money(value.receivable)}</strong>
					<a className="text-link" href="#/flows">
						查看資金流向
					</a>
				</div>
			</div>
			<section className="panel">
				<PanelTitle>帳戶清冊</PanelTitle>
				<div className="table-scroll @container" role="region" aria-label="帳戶清冊" tabIndex={0}>
					<table className="table data-table general-table accounts-table">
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
							{value.tracked.map(({ account, balance }) => (
								<Fragment key={account.id}>
									<tr>
										<td>
											<span className="institution-name">
												<InstitutionMark source={account.source} />
												<strong>{account.name}</strong>
												{account.excludeFromAssets && <Badge>不計入資產</Badge>}
											</span>
										</td>
										<td>{account.type}</td>
										<td>
											<Badge>{account.currency}</Badge>
										</td>
										<td className="numeric-col">
											{account.balanceKnown === false ? "—" : money(balance, account.currency)}
											{account.cashSnapshot && (
												<span className="block text-base text-base-content/70">可用 {money(Math.min(account.cashSnapshot.available, Math.max(0, balance)), account.currency)}</span>
											)}
										</td>
										<td className="numeric-col">{account.balanceKnown === false ? "—" : money(balance * rates[account.currency])}</td>
										<td>
											<div className="inline-actions">
												<a className="btn control control-quiet" href={`#/ledger?account=${account.id}${account.investment ? "&range=all" : ""}`}>
													明細
												</a>
												{account.investment && (
													<Button
														variant="quiet"
														aria-label={`查看${account.name}投資明細`}
														aria-controls={`investment-${account.id}`}
														aria-expanded={investmentId === account.id}
														onClick={() => setInvestmentId(investmentId === account.id ? "" : account.id)}
													>
														投資明細
													</Button>
												)}
												<Button variant="quiet" aria-label={`編輯 ${account.name}`} onClick={() => setEditor(account)}>
													編輯
												</Button>
											</div>
										</td>
									</tr>
									{account.investment && investmentId === account.id && (
										<tr id={`investment-${account.id}`}>
											<td colSpan={6}>
												<InvestmentDetail snapshot={account.investment} account={account} />
											</td>
										</tr>
									)}
								</Fragment>
							))}
						</tbody>
					</table>
				</div>
				<p className="panel-caption">
					估值匯率（臺銀即期中價 {valuationRateDate}）：USD / USDC {rates.USD} · EUR {rates.EUR} · JPY {rates.JPY}
				</p>
			</section>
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
		</div>
	);
}

function AccountEditor({ data, account, close, onSave }: { data: Workspace; account?: Account; close: () => void; onSave: (account: Account) => void }) {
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
			balance: account?.balance ?? 0,
			excludeFromAssets: fields.get("excludeFromAssets") === "on",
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
				<label className="check-label">
					<Checkbox name="excludeFromAssets" defaultChecked={account?.excludeFromAssets} />
					不計入我的資產
				</label>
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
					{type === "投資" && (
						<Field label="持有成本">
							<input className="input field-control" name="cost" type="number" min="0" step="any" defaultValue={account?.cost} />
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
