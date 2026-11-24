import { outstandingAdvances } from "@/features/flows/fundFlows";
import { type FormEvent, useState } from "react";
import {
	type Account,
	accountSchema,
	assetSummary,
	currencies,
	money,
	rates,
	type Workspace
} from "@/data/model";
import {
	accountIcon,
	AddButton,
	Badge,
	Button,
	Dialog,
	Field,
	PageHead,
	PanelTitle,
	Select
} from "@/ui/components";

export function Accounts({ data, save }: { data: Workspace; save: (account: Account) => void }) {
	const [editor, setEditor] = useState<Account | "new">();
	const value = assetSummary(data, outstandingAdvances(data));
	const availableUsd = value.tracked
		.filter(
			({ account }) => account.currency === "USD" && ["銀行帳戶", "電子支付", "現金"].includes(account.type)
		)
		.reduce((sum, { balance }) => sum + balance, 0);
	return (
		<>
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
					<strong>{money(availableUsd, "USD")}</strong>
				</div>
			</div>
			<div className="asset-stat-grid">
				<section className="stat-card">
					<div className="stat-label">投資</div>
					<strong>{money(value.investing)}</strong>
					<p>未實現損益 {money(value.gains)}</p>
				</section>
				<section className="stat-card">
					<div className="stat-label">代墊</div>
					<strong>{money(value.receivable)}</strong>
					<a className="text-link" href="#/flows">
						查看資金流向
					</a>
				</section>
			</div>
			<section className="panel">
				<PanelTitle>帳戶清冊</PanelTitle>
				<div className="overflow-x-auto">
					<table className="table table-sm data-table general-table">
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
								<tr key={account.id}>
									<td>
										<strong>{account.name}</strong>
									</td>
									<td>{account.type}</td>
									<td>
										<Badge>{account.currency}</Badge>
									</td>
									<td className="numeric-col">{money(balance, account.currency)}</td>
									<td className="numeric-col">{money(balance * rates[account.currency])}</td>
									<td>
										<div className="inline-actions">
											<a className="btn control control-quiet" href={`#/ledger?account=${account.id}`}>
												明細
											</a>
											<Button
												variant="quiet"
												aria-label={`編輯 ${account.name}`}
												onClick={() => setEditor(account)}
											>
												編輯
											</Button>
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
				<p className="panel-caption">折算匯率 1 USD / USDC = NT$ {rates.USD}</p>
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
