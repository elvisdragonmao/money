import { type FormEvent, useState } from "react";
import { currencies, type Account, type FundFlow, fundFlowSchema, type Workspace } from "@em-money/core/model";
import { flowLabels } from "@em-money/core/fundFlows";
import { Button, Dialog, Field, Select } from "@/ui/components";

export default function FlowEditor({ data, initial, close, save }: { data: Workspace; initial?: FundFlow; close: () => void; save: (flow: FundFlow) => void }) {
	const [kind, choose] = useState<FundFlow["kind"]>(initial?.kind ?? "advance");
	const [currency, setCurrency] = useState<Account["currency"]>(initial?.currency ?? "TWD");
	const [error, setError] = useState("");
	const [withCost, setWithCost] = useState(!!initial?.expectedOut);
	const transfer = kind === "transfer";
	const payable = kind === "payable";
	const resale = kind === "resale";
	const hasPurchase = kind !== "receivable" || withCost;
	const own = data.accounts.filter(account => account.type !== "信用卡" && account.type !== "投資");
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const field = (name: string) => String(form.get(name) ?? "").trim();
		const fromAccount = own.find(account => account.id === field("fromAccount"));
		const toAccount = own.find(account => account.id === field("toAccount"));
		const expectedIn = Number(field("expectedIn"));
		const expectedOut = hasPurchase ? Number(field("expectedOut")) : 0;
		const externalPaid = payable ? Number(field("externalPaid")) : undefined;
		if (transfer && (!fromAccount || !toAccount || fromAccount.id === toAccount.id || (fromAccount.currency === toAccount.currency && expectedIn !== expectedOut))) {
			setError("請選不同帳戶。同幣別轉帳的轉出與轉入金額須相同。");
			return;
		}
		if (externalPaid !== undefined && externalPaid > expectedOut) {
			setError("對方已付金額不可高於預計付款。");
			return;
		}
		// Start from the existing flow so fields this form does not edit (automatic, matchReason, number) survive.
		const parsed = fundFlowSchema.safeParse({
			...initial,
			id: initial?.id ?? `F-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
			origin: initial?.origin,
			name: field("name"),
			kind,
			currency: fromAccount?.currency ?? currency,
			targetCurrency: toAccount?.currency,
			from: transfer ? fromAccount?.name : payable ? "我" : field("person"),
			via: transfer || !hasPurchase ? undefined : payable ? field("person") : "我",
			to: transfer ? toAccount?.name : hasPurchase ? field("merchant") : "我",
			fromAccount: fromAccount?.id,
			toAccount: toAccount?.id,
			expectedIn,
			expectedOut,
			externalPaid
		});
		if (!parsed.success) {
			setError("請填寫名稱、往來對象和金額。");
			return;
		}
		save(parsed.data);
	}
	return (
		<Dialog title={initial ? "編輯資金流" : "新增資金流"} close={close}>
			<form className="dialog-form" onSubmit={submit}>
				<div className="form-grid">
					<Field label="類型" wide>
						<Select
							value={kind}
							disabled={!!initial}
							onChange={event => {
								choose(event.target.value as FundFlow["kind"]);
								setError("");
							}}
						>
							{Object.entries(flowLabels).map(([key, label]) => (
								<option value={key} key={key}>
									{label}
								</option>
							))}
						</Select>
					</Field>
					<Field label="事項" wide>
						<input name="name" className="input field-control" required defaultValue={initial?.name} />
					</Field>
					{transfer ? (
						<>
							<Field label="轉出帳戶">
								<Select name="fromAccount" required defaultValue={initial?.fromAccount ?? ""}>
									<option value="" disabled>
										選擇帳戶
									</option>
									{own.map(account => (
										<option key={account.id} value={account.id}>
											{account.name} · {account.currency}
										</option>
									))}
								</Select>
							</Field>
							<Field label="轉入帳戶">
								<Select name="toAccount" required defaultValue={initial?.toAccount ?? ""}>
									<option value="" disabled>
										選擇帳戶
									</option>
									{own.map(account => (
										<option key={account.id} value={account.id}>
											{account.name} · {account.currency}
										</option>
									))}
								</Select>
							</Field>
						</>
					) : (
						<>
							<Field label={resale ? "買家或銷售平台" : kind === "receivable" ? "客戶" : "往來對象"}>
								<input name="person" className="input field-control" required defaultValue={payable ? initial?.via : initial?.from} />
							</Field>
							<Field label="幣別">
								<Select value={currency} disabled={!!initial} onChange={event => setCurrency(event.target.value as Account["currency"])}>
									{currencies.map(unit => (
										<option key={unit}>{unit}</option>
									))}
								</Select>
							</Field>
							{kind === "receivable" && (
								<label className="check-label field-wide">
									<input className="checkbox" type="checkbox" checked={withCost} onChange={event => setWithCost(event.target.checked)} />
									同時追蹤付款成本
								</label>
							)}
							{hasPurchase && (
								<Field label={resale ? "進貨來源或商品" : "店家或用途"} wide>
									<input name="merchant" className="input field-control" required defaultValue={initial && (resale || initial.expectedOut) ? initial.to : undefined} />
								</Field>
							)}
						</>
					)}
					<Field label={transfer ? "預計轉入（轉入原幣）" : payable ? "預計還款" : resale ? "預計銷售收入" : "預計收款"}>
						<input name="expectedIn" className="input field-control" type="number" min="0.01" step="0.01" defaultValue={initial?.expectedIn} required />
					</Field>
					{hasPurchase && (
						<Field label={transfer ? "預計轉出（轉出原幣）" : resale ? "預計總成本（含運費與手續費）" : "預計付款"}>
							<input
								name="expectedOut"
								className="input field-control"
								type="number"
								min={resale ? "0" : "0.01"}
								step="0.01"
								defaultValue={resale ? initial?.expectedOut : initial?.expectedOut || undefined}
								required
							/>
						</Field>
					)}
					{payable && (
						<Field label="對方已付款">
							<input name="externalPaid" className="input field-control" type="number" min="0" step="0.01" defaultValue={initial?.externalPaid ?? 0} />
						</Field>
					)}
				</div>
				{error && (
					<p role="alert" className="form-error">
						{error}
					</p>
				)}
				<div className="form-actions">
					<Button onClick={close}>取消</Button>
					<Button type="submit" variant="primary">
						儲存
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
