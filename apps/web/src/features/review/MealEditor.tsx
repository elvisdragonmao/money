import { useAutoSave } from "@/ui/hooks/useAutoSave";
import { useState } from "react";
import { currencies, fundFlowSchema, transactionSchema, type FundFlow, type Transaction, type Workspace } from "@em-money/core/model";
import { Button, Field, Select } from "@/ui/components";

export default function MealEditor({
	row,
	data,
	className,
	cancel,
	reopen,
	save,
	patch
}: {
	row: Transaction;
	data: Workspace;
	className: string;
	cancel: () => void;
	reopen?: () => void;
	save: (row: Transaction, flow?: FundFlow) => void;
	patch?: (row: Transaction, flow?: FundFlow) => void;
}) {
	const existing = data.flowCases?.find(flow => flow.kind === "payable" && flow.origin === row.id);
	const cash = data.accounts.filter(account => account.type === "現金");
	const pending = row.status === "pending";
	const [payable, choosePayable] = useState(!!row.externalCurrency || !cash.length);
	const [accountId, chooseAccount] = useState(cash.some(account => account.id === row.account) ? row.account : (cash[0]?.id ?? ""));
	const [currency, setCurrency] = useState(row.externalCurrency ?? "TWD");
	const [error, setError] = useState("");
	const account = cash.find(item => item.id === accountId);
	const name = row.amount ? row.name : `${row.meal ?? "餐費"}（補記）`;

	function persist(element: HTMLFormElement, confirm = false) {
		setError("");
		const form = new FormData(element);
		const apply = confirm || !patch ? save : patch;
		if (!apply) return;
		const amount = Number(form.get("amount"));
		const counterparty = payable ? String(form.get("counterparty") ?? "").trim() : undefined;
		if (!Number.isFinite(amount) || amount <= 0 || (payable ? !counterparty : !account)) {
			setError("請確認金額與付款資料。");
			return;
		}
		const id = payable ? (existing?.id ?? `F-${crypto.randomUUID().slice(0, 8).toUpperCase()}`) : undefined;
		const parsed = transactionSchema.safeParse({
			...row,
			name: form.get("name"),
			amount,
			account: payable ? "" : account?.id,
			externalCurrency: payable ? currency : undefined,
			posted: payable ? undefined : (row.posted ?? row.date),
			counterparty,
			flowLink: id ? { id, side: "purchase" } : undefined,
			deferred: false,
			skip: false,
			manual: true,
			status: confirm ? "done" : row.status,
			subcategory: row.subcategory ?? row.meal,
			category: "餐飲",
			memo: String(form.get("memo") ?? "")
		});
		if (!parsed.success) {
			setError("請確認餐點名稱與金額。");
			return;
		}
		if (!payable) {
			if (confirm || JSON.stringify(parsed.data) !== JSON.stringify(row)) apply(parsed.data);
			return;
		}
		const flow = fundFlowSchema.safeParse({
			id,
			origin: row.id,
			name: parsed.data.name,
			kind: "payable",
			currency,
			from: "我",
			via: counterparty,
			to: parsed.data.name,
			expectedIn: existing && existing.expectedIn !== existing.expectedOut ? existing.expectedIn : amount,
			expectedOut: amount,
			externalPaid: amount
		});
		if (!flow.success) {
			setError("請確認代墊者與金額。");
			return;
		}
		if (confirm || JSON.stringify(parsed.data) !== JSON.stringify(row) || JSON.stringify(flow.data) !== JSON.stringify(existing)) apply(parsed.data, flow.data);
	}

	const autoSave = useAutoSave(form => persist(form), !!patch);
	return (
		<form
			{...autoSave}
			className={className}
			id={`edit-${row.id}`}
			onSubmit={event => {
				event.preventDefault();
				persist(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "confirm");
			}}
		>
			<div className="inline-fields">
				<Field label="付款方式">
					<Select value={payable ? "payable" : "cash"} onChange={event => choosePayable(event.target.value === "payable")} disabled={!!existing}>
						<option value="cash" disabled={!cash.length}>
							現金
						</option>
						<option value="payable">別人幫我代墊</option>
					</Select>
				</Field>
				<Field label="餐點名稱">
					<input className="input field-control" name="name" defaultValue={name} required />
				</Field>
				{payable ? (
					<>
						<Field label="代墊者">
							<input className="input field-control" name="counterparty" defaultValue={row.counterparty} required />
						</Field>
						<Field label="幣別">
							<Select value={currency} onChange={event => setCurrency(event.target.value as typeof currency)} disabled={!!existing}>
								{currencies.map(unit => (
									<option key={unit}>{unit}</option>
								))}
							</Select>
						</Field>
					</>
				) : (
					<Field label="現金帳戶">
						<Select value={accountId} onChange={event => chooseAccount(event.target.value)} required>
							{cash.map(item => (
								<option key={item.id} value={item.id}>
									{item.name}
								</option>
							))}
						</Select>
					</Field>
				)}
				<Field label={`${row.meal ?? "餐費"}金額（${payable ? currency : (account?.currency ?? "TWD")}）`}>
					<input className="input field-control" name="amount" type="number" min="0.01" step="0.01" defaultValue={row.amount || undefined} required />
				</Field>
				<Field label="備註">
					<input className="input field-control" name="memo" defaultValue={row.memo} />
				</Field>
			</div>
			{error && (
				<p className="form-error" role="alert">
					{error}
				</p>
			)}
			<div className="form-actions">
				<Button variant="quiet" onClick={cancel}>
					{patch ? "完成" : "取消"}
				</Button>
				{pending && !existing && <Button onClick={() => save({ ...row, status: "done", skip: true })}>這餐未用餐</Button>}
				{!pending && !existing && reopen && <Button onClick={reopen}>移回待核對</Button>}
				{!patch && (
					<Button variant="primary" type="submit">
						儲存
					</Button>
				)}
				{pending && (
					<Button value="confirm" variant="default" type="submit">
						確認核對
					</Button>
				)}
			</div>
		</form>
	);
}
