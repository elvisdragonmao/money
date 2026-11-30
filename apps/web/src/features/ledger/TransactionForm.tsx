import { withTransactionDate } from "@em-money/core/transactionDates";
import { withInferredMeals } from "@em-money/core/meals";
import { flowCode } from "@em-money/core/flowNumbers";
import AdvanceLinkFields from "@/features/flows/AdvanceLinkFields";
import { fundingChange } from "@em-money/core/funding";
import { useAutoSave } from "@/ui/hooks/useAutoSave";
import { resolveSubcategory } from "@em-money/core/categories";
import CategoryFields from "@/ui/CategoryFields";
import { useId, useState } from "react";
import { accountLabel, type Category, type FundFlow, type FundLink, fundFlowSchema, kindLabels, matchKeyword, meals, type Transaction, transactionSchema, type Workspace } from "@em-money/core/model";
import { walletAccount, walletPayment, walletSources } from "@em-money/core/walletImports";
import { allowedFlowSides, connectRow, flowLabels, flowsFor, linkOf } from "@em-money/core/fundFlows";
import { usePeriod } from "@/ui/Period";
import MealEditor from "@/features/review/MealEditor";
import { Button, Dialog, Field, Select, TextInput, Fieldset } from "@/ui/components";

type Mode = Transaction["kind"] | "payable" | "receivable" | "prefunded";
const createModes = {
	expense: "支出",
	income: "收入",
	advance: "我幫別人代墊",
	payable: "別人幫我代墊",
	prefunded: "收到代購預付款",
	receivable: "待收款"
} as const;
const modeLabel = (mode: Mode) => (mode in createModes ? createModes[mode as keyof typeof createModes] : kindLabels[mode as Transaction["kind"]]);

function infer(name: string) {
	const incomingFriend = name.match(/^(.+?)(?:幫我|替我)(?:代墊|先墊|買|付)?\s*(.*)$/);
	const outgoingFriend = name.match(/(?:幫|替)(.+?)(?:代墊|先墊|代購|買|付)\s*(.*)$/);
	const advance = name.match(/^(.+?)(?:\s*還沒付款|\s*未付款|\s*還欠|\s*待付)/);
	const meal = meals.find(item => name.includes(item)) ?? (/零食|甜點|餅乾/.test(name) ? "點心" : undefined);
	const dining = !!meal || /便當|咖啡|餐費|麵店|小吃|手搖/.test(name);
	let mode: Mode | undefined;
	let person: string | undefined;
	let item: string | undefined;
	if (incomingFriend) {
		mode = "payable";
		[, person, item] = incomingFriend;
	} else if (/預付款|先收款|代購預收/.test(name)) {
		mode = "prefunded";
		person = name.match(/^(.+?)(?:給我|先付|預付)/)?.[1];
	} else if (/待收款|未收款|還沒付款|未付款|還欠|尾款未收/.test(name)) {
		mode = "receivable";
		person = advance?.[1];
	} else if (outgoingFriend || /先墊|代墊/.test(name)) {
		mode = /收回|還我|報銷回款/.test(name) ? "income" : "advance";
		person = outgoingFriend?.[1];
		item = outgoingFriend?.[2];
	} else if (/收到|收款|退款|收入|還我/.test(name)) mode = "income";
	return { mode, person, item, meal, category: dining ? ("餐飲" as const) : undefined };
}

type FormProps = {
	data: Workspace;
	existing?: Transaction;
	advance?: Transaction;
	close: () => void;
	onSave: (row?: Transaction, flow?: FundFlow) => void;
	onPatch?: (row: Transaction, flow?: FundFlow) => void;
};
export default function TransactionForm(props: FormProps) {
	const { existing, data, close, onSave } = props;
	if (existing?.externalCurrency) {
		return (
			<Dialog title="編輯餐點" close={close}>
				<MealEditor row={existing} data={data} className="dialog-form" cancel={close} save={onSave} patch={props.onPatch} />
			</Dialog>
		);
	}
	return <TransactionEditor {...props} />;
}
function TransactionEditor({ data, existing, advance, close, onSave, onPatch }: FormProps) {
	const { today } = usePeriod();
	const flows = flowsFor(data);
	const originalLink = existing ? linkOf(existing, flows) : advance ? linkOf(advance, flows) : undefined;
	const wallets = walletSources.map(source => ({ source, account: walletAccount(data, source) }));
	const editableAccounts = [...data.accounts.filter(account => account.type === "現金"), ...wallets.map(wallet => wallet.account)];
	const [mode, setMode] = useState<Mode>(advance ? "income" : (existing?.kind ?? "expense"));
	const [accountId, setAccountId] = useState(existing?.account ?? editableAccounts[0]?.id ?? "");
	const [category, setCategory] = useState<Category | undefined>(existing ? existing.category : "其他");
	const [subcategory, setSubcategory] = useState<string | undefined>(existing?.subcategory);
	const [meal, setMeal] = useState<string | undefined>(existing?.autoSubcategory ? "auto" : existing?.meal);
	const [person, setPerson] = useState(existing?.counterparty ?? "");
	const [merchant, setMerchant] = useState("");
	const [name, setName] = useState(existing?.name ?? (advance ? `${advance.name}回款` : ""));
	const [detected, setDetected] = useState("");
	const [error, setError] = useState("");
	const [flowId, setFlowId] = useState(originalLink?.id ?? "");
	const [side, setSide] = useState<FundLink["side"] | "">(advance ? "receive" : (originalLink?.side ?? ""));
	const typeGroup = useId();
	const caseOnly = !existing && (mode === "payable" || mode === "receivable");
	const createCase = caseOnly || (!existing && !flowId && (mode === "advance" || mode === "prefunded"));
	const imported = !!existing && (!existing.manual || !editableAccounts.some(account => account.id === existing.account));
	const account = data.accounts.find(item => item.id === accountId) ?? editableAccounts.find(item => item.id === accountId);
	const wallet = wallets.find(item => item.account.id === accountId);
	const currency = account?.currency ?? "TWD";
	const kind: Transaction["kind"] = mode === "prefunded" ? "repayment" : mode === "payable" || mode === "receivable" ? "expense" : mode;
	const selected = flows.find(flow => flow.id === flowId);
	const base = {
		...existing,
		id: existing?.id ?? "",
		name,
		category,
		kind,
		account: accountId,
		date: existing?.date ?? today,
		amount: existing?.amount ?? 0,
		status: existing?.status ?? "done"
	} satisfies Transaction;
	const possibleSides = selected ? allowedFlowSides(base, selected, data) : [];
	const paired = existing?.peer && ["transfer", "settlement"].includes(existing.kind);
	const modes: Mode[] = !existing
		? (Object.keys(createModes) as Mode[])
		: ["income", "repayment"].includes(existing.kind)
			? ["income", "repayment"]
			: [...new Set<Mode>(["expense", "advance", existing.kind])];
	function choose(next: Mode) {
		setMode(next);
		setError("");
	}
	function classify() {
		if (!name.trim()) return;
		const rule = matchKeyword(name, data.rules, "merchant");
		const parsed = infer(name.trim());
		const detectedMode = !existing && parsed.mode;
		if (detectedMode) choose(detectedMode);
		// On an existing row, recognition only fills a category or subcategory that is still empty.
		if ((rule?.category || parsed.category) && (!existing || !category)) setCategory(rule?.category ?? parsed.category!);
		const detectedCategory = rule?.category ?? parsed.category;
		const child = detectedCategory === "餐飲" ? (rule?.applySubcategory ? rule.subcategory : "外食") : rule?.subcategory;
		if (child && (!existing || !subcategory)) setSubcategory(child);
		const detectedMeal = detectedCategory === "餐飲" ? (rule?.meal ?? parsed.meal ?? "auto") : undefined;
		if (detectedMeal && (!existing || !meal)) setMeal(detectedMeal);
		if (parsed.person && !person) setPerson(parsed.person.trim());
		if (parsed.item && !merchant) setMerchant(parsed.item.trim());
		setDetected([detectedMode && modeLabel(detectedMode), rule?.name, rule?.category ?? parsed.category, child, detectedMeal].filter(Boolean).join(" · "));
	}

	function persist(element: HTMLFormElement, auto = false) {
		setError("");
		const form = new FormData(element);
		const save = auto && onPatch ? onPatch : onSave;
		const amount = imported && existing ? existing.amount : Number(form.get("amount"));
		const date = String(form.get("date") ?? existing?.date ?? today);
		const time = imported ? existing?.time : String(form.get("time") ?? "") || undefined;
		const child = resolveSubcategory(category, subcategory, time, data);
		const row = transactionSchema.safeParse({
			...withTransactionDate(base, date),
			id: existing?.id ?? crypto.randomUUID(),
			name,
			date,
			amount,
			time,
			posted: imported ? existing?.posted : date,
			category,
			subcategory: child,
			autoSubcategory: category === "餐飲" && meal === "auto",
			meal: category === "餐飲" ? (meal === "auto" ? undefined : meals.includes(meal as (typeof meals)[number]) ? meal : undefined) : undefined,
			memo: String(form.get("memo") ?? ""),
			manual: existing ? existing.manual : true,
			payment: existing?.payment ?? (wallet && walletPayment[wallet.source]),
			raw: existing?.raw,
			counterparty: person.trim() || undefined,
			peer: kind === "transfer" || kind === "settlement" ? existing?.peer : undefined
		});
		if (!row.success || !amount || (!caseOnly && !account)) {
			setError("請確認交易名稱、金額和帳戶。");
			return;
		}
		if (row.data.autoSubcategory)
			row.data.meal = withInferredMeals({ ...data, transactions: [...data.transactions.filter(item => item.id !== row.data.id), row.data] }).transactions.find(item => item.id === row.data.id)?.meal;
		if (form.has("fundingId")) {
			const funding = fundingChange(row.data, form, data);
			setError(funding.error ?? "");
			if (!auto && funding.error) return;
			if (
				!auto ||
				JSON.stringify(funding.row) !== JSON.stringify(existing) ||
				(funding.flow && JSON.stringify(funding.flow) !== JSON.stringify(data.flowCases?.find(item => item.id === funding.flow?.id)))
			)
				save(funding.row, funding.flow);
			return;
		}
		if (selected && !caseOnly) {
			if (!possibleSides.some(plan => plan.side === side)) {
				setError("請選擇與這筆交易的帳戶、方向與幣別相符的環節。");
				return;
			}
			save(connectRow(row.data, selected, side as FundLink["side"]));
			return;
		}
		if (!createCase) {
			save({
				...row.data,
				flowLink: undefined,
				unlinkedFlow: !!originalLink || existing?.unlinkedFlow,
				reference: originalLink ? undefined : existing?.reference
			});
			return;
		}

		const expectedIn = mode === "advance" ? Number(form.get("expectedIn")) : amount;
		const expectedOut = mode === "prefunded" ? Number(form.get("expectedOut")) : mode === "receivable" ? 0 : amount;
		const flow = fundFlowSchema.safeParse({
			id: `F-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
			name,
			kind: mode,
			currency,
			from: mode === "payable" ? "我" : person.trim(),
			via: mode === "receivable" ? undefined : mode === "payable" ? person.trim() : "我",
			to: mode === "receivable" ? "我" : merchant.trim(),
			expectedIn,
			expectedOut,
			externalPaid: mode === "payable" ? amount : undefined
		});
		if (!flow.success) {
			setError("請確認往來對象、店家與預計金額。");
			return;
		}
		onSave(caseOnly ? undefined : connectRow(row.data, flow.data, mode === "advance" ? "purchase" : "receive"), flow.data);
	}

	const autoSave = useAutoSave(form => persist(form, true), !!existing);
	return (
		<Dialog title={existing ? "編輯交易" : "新增記錄"} close={close}>
			<form
				{...autoSave}
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					persist(event.currentTarget);
				}}
			>
				<Field label="交易名稱">
					<TextInput
						name="name"
						value={name}
						onChange={event => {
							setName(event.target.value);
							setDetected("");
						}}
						onBlur={classify}
						required
					/>
				</Field>
				<Fieldset legend="類型" className="transaction-modes">
					<div className="transaction-type-group">
						{(paired ? [existing.kind] : modes).map(value => (
							<label key={value}>
								<input className="sr-only" name={typeGroup} type="radio" checked={mode === value} onChange={() => choose(value)} />
								{existing ? kindLabels[value as Transaction["kind"]] : modeLabel(value)}
							</label>
						))}
					</div>
				</Fieldset>
				{detected && (
					<output className="form-recognition" aria-live="polite">
						已辨識 {detected}
					</output>
				)}
				<div className="form-grid">
					{!caseOnly && (
						<>
							<Field label="交易日期">
								<TextInput name="date" type="date" defaultValue={existing?.date ?? today} required />
							</Field>
							<Field label="帳戶">
								{existing ? (
									<TextInput value={account?.name ?? "—"} readOnly />
								) : (
									<Select
										value={accountId}
										onChange={event => {
											setAccountId(event.target.value);
											setSide("");
										}}
										required
									>
										{editableAccounts.map(item => (
											<option key={item.id} value={item.id}>
												{accountLabel(item, data.sources)}
											</option>
										))}
									</Select>
								)}
							</Field>
						</>
					)}
					<Field label={mode === "payable" ? `對方已墊金額（${currency}）` : mode === "receivable" ? `預計收款（${currency}）` : `金額（${currency}）`}>
						<TextInput name="amount" type="number" min="0.01" step="0.01" readOnly={imported} defaultValue={existing?.amount} required />
					</Field>
					{!caseOnly && (
						<Field label="交易時間">
							<TextInput type="time" name="time" readOnly={imported} defaultValue={existing?.time} />
						</Field>
					)}
					{createCase && (
						<>
							<Field label={mode === "receivable" ? "客戶" : "往來對象"}>
								<TextInput value={person} onChange={event => setPerson(event.target.value)} required />
							</Field>
							{mode !== "receivable" && (
								<Field label="店家或用途">
									<TextInput value={merchant} onChange={event => setMerchant(event.target.value)} required />
								</Field>
							)}
							{mode === "advance" && (
								<Field label="預計收回">
									<TextInput name="expectedIn" type="number" min="0.01" step="0.01" required />
								</Field>
							)}
							{mode === "prefunded" && (
								<Field label="預計付款">
									<TextInput name="expectedOut" type="number" min="0.01" step="0.01" required />
								</Field>
							)}
						</>
					)}
					{!caseOnly && !paired && (
						<>
							<CategoryFields
								data={data}
								category={category}
								subcategory={subcategory}
								meal={meal}
								onMealChange={setMeal}
								onChange={(category, child) => {
									setCategory(category);
									setSubcategory(child);
								}}
							/>
						</>
					)}
					{!caseOnly && paired && (
						<>
							<Field label="連結資金流向" wide>
								<Select
									value={flowId}
									onChange={event => {
										const id = event.target.value;
										const flow = flows.find(item => item.id === id);
										const compatible = flow ? allowedFlowSides(base, flow, data) : [];
										setFlowId(id);
										setSide(compatible.length === 1 ? compatible[0].side : "");
										setError("");
									}}
								>
									<option value="" disabled={paired && existing?.kind === "transfer"}>
										不連結
									</option>
									{flows.map(flow => (
										<option key={flow.id} value={flow.id}>
											{flowCode(flow)} · {flowLabels[flow.kind]} · {flow.name}
										</option>
									))}
								</Select>
							</Field>
							{selected && (
								<Field label="對應環節" wide>
									<Select value={possibleSides.some(plan => plan.side === side) ? side : ""} required onChange={event => setSide(event.target.value as FundLink["side"])}>
										<option value="">{possibleSides.length ? "選擇環節" : "交易帳戶、方向或幣別不符"}</option>
										{possibleSides.map(plan => (
											<option key={plan.side} value={plan.side}>
												{plan.label}
											</option>
										))}
									</Select>
								</Field>
							)}
						</>
					)}
					<Field label="備註" wide>
						<TextInput name="memo" defaultValue={existing?.memo} />
					</Field>
				</div>
				{!caseOnly && !paired && !createCase && <AdvanceLinkFields row={base} data={data} />}
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<div className="form-actions">
					<Button onClick={close}>{existing ? "完成" : "取消"}</Button>
					{!existing && (
						<Button type="submit" variant="primary">
							新增記錄
						</Button>
					)}
				</div>
			</form>
		</Dialog>
	);
}
