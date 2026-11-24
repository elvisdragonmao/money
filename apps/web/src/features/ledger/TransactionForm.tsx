import { type FormEvent, useState } from "react";
import {
	categories,
	paymentChoices,
	DEMO_DAY,
	type Kind,
	kindLabels,
	meals,
	money,
	outstanding,
	type Transaction,
	transactionSchema,
	type Workspace
} from "@/data/model";
import { Button, Checkbox, Dialog, Field, Select } from "@/ui/components";

export default function TransactionForm({
	data,
	existing,
	advance,
	hermes = false,
	close,
	onSave
}: {
	data: Workspace;
	existing?: Transaction;
	advance?: Transaction;
	hermes?: boolean;
	close: () => void;
	onSave: (row: Transaction) => void;
}) {
	const [kind, setKind] = useState<Kind>(advance ? "repayment" : (existing?.kind ?? "expense"));
	const [accountId, setAccountId] = useState(
		existing?.account ?? advance?.account ?? (hermes ? "cube" : "cash")
	);
	const [category, setCategory] = useState(existing?.category ?? "餐飲");
	const [error, setError] = useState("");
	const currency = data.accounts.find(account => account.id === accountId)?.currency;
	const availableAdvances = data.transactions.filter(
		row =>
			row.kind === "advance" &&
			row.status === "done" &&
			(row.id === existing?.reference || outstanding(data.transactions, row) > 0) &&
			data.accounts.find(account => account.id === row.account)?.currency === currency
	);

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const date = String(form.get("date"));
		const amount = Number(form.get("amount"));
		const own = kind === "advance" || kind === "split" ? Number(form.get("own")) : undefined;
		const reference = kind === "repayment" ? String(form.get("reference")) : undefined;
		const target = data.accounts.find(account => account.id === form.get("peer"));
		if (
			(kind === "transfer" || kind === "settlement") &&
			(!target ||
				target.id === accountId ||
				(target.currency === currency && Number(form.get("peerAmount")) !== amount))
		) {
			setError("請確認轉入帳戶。同幣別轉帳的轉入與轉出金額須相同。");
			return;
		}
		if (kind === "advance" && own != null && own > amount) {
			setError("個人自付金額須小於或等於交易金額。");
			return;
		}
		if (reference) {
			const original = availableAdvances.find(row => row.id === reference);
			const balance = original
				? outstanding(
						data.transactions.filter(row => row.id !== existing?.id),
						original
					)
				: 0;
			if (amount > balance) {
				setError(`回款金額超過未收金額 ${money(balance, currency)}。`);
				return;
			}
		}
		const waiting = hermes || form.has("waiting");
		const counterparty = kind === "split" ? String(form.get("counterparty")) : undefined;
		const parsed = transactionSchema.safeParse({
			...existing,
			id: existing?.id ?? crypto.randomUUID(),
			name: form.get("name"),
			date,
			posted: form.get("posted") || undefined,
			account: accountId,
			amount,
			kind,
			category: kind === "expense" || kind === "income" || kind === "split" ? category : undefined,
			meal:
				(kind === "expense" || kind === "split") && category === "餐飲"
					? form.get("meal") || undefined
					: undefined,
			peer:
				kind === "transfer" || kind === "settlement"
					? {
							...existing?.peer,
							date: existing?.peer?.date ?? date,
							account: form.get("peer"),
							amount: Number(form.get("peerAmount"))
						}
					: undefined,
			own,
			counterparty,
			payment: String(form.get("payment") ?? "") || undefined,
			time: String(form.get("time") ?? "") || undefined,
			reserved: waiting && (form.has("reserved") || existing?.reserved),
			details:
				kind === "split"
					? [
							{ name: `${counterparty}代付`, amount: -(own ?? amount) },
							{ name: "先前代付抵銷", amount: (own ?? amount) - amount }
						]
					: undefined,
			reference,
			memo: form.get("memo"),
			status: waiting ? "waiting" : existing?.status === "pending" ? "pending" : "done",
			manual: existing ? existing.manual : true
		});
		if (!parsed.success) {
			setError("請檢查必填欄位與金額。");
			return;
		}
		onSave(parsed.data);
	}
	return (
		<Dialog
			title={advance ? "登記回款" : existing ? "編輯交易" : hermes ? "新增 Hermes 記錄" : "新增記錄"}
			close={close}
		>
			<form className="dialog-form" onSubmit={submit}>
				<div className="form-grid">
					<Field label="類型">
						<Select
							value={kind}
							onChange={event => {
								const next = event.target.value as Kind;
								setKind(next);
								setCategory(next === "income" ? "工作收入" : "餐飲");
							}}
							disabled={!!advance || hermes}
						>
							{Object.entries(kindLabels).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
							))}
						</Select>
					</Field>
					<Field label="交易日期">
						<input
							className="input field-control"
							name="date"
							type="date"
							defaultValue={existing?.date ?? DEMO_DAY}
							required
						/>
					</Field>
					<Field label="交易名稱" wide>
						<input
							className="input field-control"
							name="name"
							placeholder={kind === "repayment" ? "例如：活動組匯款" : "例如：午餐便當"}
							required
							defaultValue={existing?.name ?? (advance ? `${advance.name}回款` : undefined)}
						/>
					</Field>
					<Field label={kind === "transfer" || kind === "settlement" ? "轉出帳戶" : "帳戶"}>
						<Select value={accountId} onChange={event => setAccountId(event.target.value)}>
							{data.accounts
								.filter(account => !advance || account.currency === currency)
								.map(account => (
									<option key={account.id} value={account.id}>
										{account.name}
									</option>
								))}
						</Select>
					</Field>
					<Field label={`金額（${currency ?? "TWD"}）`}>
						<input
							className="input field-control"
							name="amount"
							type="number"
							min="0.01"
							step="any"
							defaultValue={existing?.amount}
							required
						/>
					</Field>
					{(kind === "income" || kind === "expense" || kind === "split") && (
						<Field label="分類">
							<Select
								value={category}
								onChange={event => setCategory((event.target.value as Transaction["category"]) ?? "其他")}
							>
								{categories.map(item => (
									<option key={item}>{item}</option>
								))}
							</Select>
						</Field>
					)}
					{(kind === "expense" || kind === "split") && category === "餐飲" && (
						<Field label="餐別">
							<Select name="meal" defaultValue={existing?.meal ?? ""}>
								<option value="">未指定</option>
								{meals.map(item => (
									<option key={item}>{item}</option>
								))}
							</Select>
						</Field>
					)}
					{(kind === "transfer" || kind === "settlement") && (
						<>
							<Field label="轉入帳戶">
								<Select key={accountId} name="peer" required defaultValue={existing?.peer?.account ?? ""}>
									<option value="" disabled>
										選擇帳戶
									</option>
									{data.accounts
										.filter(
											account =>
												account.id !== accountId && (kind !== "settlement" || account.type === "信用卡")
										)
										.map(account => (
											<option key={account.id} value={account.id}>
												{account.name}
											</option>
										))}
								</Select>
							</Field>
							<Field label="轉入金額（轉入帳戶原幣）">
								<input
									className="input field-control"
									name="peerAmount"
									type="number"
									min="0.01"
									step="any"
									defaultValue={existing?.peer?.amount}
									required
								/>
							</Field>
						</>
					)}
					{(kind === "advance" || kind === "split") && (
						<Field label="個人自付">
							<input
								className="input field-control"
								name="own"
								type="number"
								min="0"
								step="any"
								defaultValue={existing?.own ?? 0}
								required
							/>
						</Field>
					)}
					{kind === "split" && (
						<Field label="往來對象">
							<input
								className="input field-control"
								name="counterparty"
								defaultValue={existing?.counterparty}
								required
							/>
						</Field>
					)}
					{kind === "repayment" && (
						<Field label="對應代墊" wide>
							<Select
								key={accountId}
								name="reference"
								required
								defaultValue={advance?.id ?? existing?.reference ?? ""}
							>
								<option value="" disabled>
									{availableAdvances.length ? "選擇代墊記錄" : "此幣別沒有可回收代墊"}
								</option>
								{availableAdvances.map(row => (
									<option key={row.id} value={row.id}>
										{row.name} · 尚待 {money(outstanding(data.transactions, row), currency)}
									</option>
								))}
							</Select>
						</Field>
					)}
					{!advance && (
						<Field label="入帳日期">
							<input
								className="input field-control"
								name="posted"
								type="date"
								defaultValue={existing?.posted}
							/>
						</Field>
					)}
					<Field label="交易時間">
						<input className="input field-control" name="time" type="time" defaultValue={existing?.time} />
					</Field>
					<Field label="結帳方式">
						<Select name="payment" defaultValue={existing?.payment ?? ""}>
							<option value="">自動辨識</option>
							{[...new Set([...paymentChoices, ...(existing?.payment ? [existing.payment] : [])])].map(
								choice => (
									<option key={choice}>{choice}</option>
								)
							)}
						</Select>
					</Field>
					<Field label={hermes ? "消費備註" : "備註"} wide>
						<input className="input field-control" name="memo" defaultValue={existing?.memo} />
					</Field>
					{!hermes && kind === "expense" && !existing?.review && (
						<label className="check-label field-wide">
							<Checkbox name="waiting" defaultChecked={existing?.status === "waiting"} />
							先暫存，等待入帳明細
						</label>
					)}
				</div>
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<div className="form-actions">
					{hermes && data.transactions.some(row => row.status === "waiting") && (
						<Button
							onClick={event => {
								const draft = data.transactions.find(row => row.status === "waiting");
								const form = event.currentTarget.form;
								if (!draft || !form) return;
								for (const [key, value] of Object.entries({
									name: draft.name,
									amount: String(draft.amount),
									memo: draft.memo ?? ""
								})) {
									const input = form.elements.namedItem(key);
									if (input instanceof HTMLInputElement) input.value = value;
								}
								setAccountId(draft.account);
								setCategory(draft.category ?? "餐飲");
							}}
						>
							沿用上筆暫存
						</Button>
					)}
					<Button variant="quiet" onClick={close}>
						取消
					</Button>
					<Button variant="primary" type="submit">
						{hermes ? "保存待配對記錄" : "儲存記錄"}
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
