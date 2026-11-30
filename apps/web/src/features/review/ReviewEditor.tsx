import { withTransactionDate } from "@em-money/core/transactionDates";
import { withInferredMeals } from "@em-money/core/meals";
import { flowCode } from "@em-money/core/flowNumbers";
import { reapplyRules } from "@/features/review/reapplyRules";
import AdvanceLinkFields from "@/features/flows/AdvanceLinkFields";
import { fundingChange } from "@em-money/core/funding";
import { resolveSubcategory } from "@em-money/core/categories";
import DayMealTimeline from "./DayMealTimeline";
import CategoryFields from "@/ui/CategoryFields";
import { usePageSize } from "@/ui/hooks/usePageSize";
import { investmentLabels } from "@em-money/core/investments";
import { flowsFor, linkOf } from "@em-money/core/fundFlows";
import {
	ArrowsClockwiseIcon,
	ArrowsLeftRightIcon,
	ArrowRightIcon,
	CheckIcon,
	ClockIcon,
	CoffeeIcon,
	ForkKnifeIcon,
	FunnelSimpleIcon,
	LinkSimpleIcon,
	PencilSimpleIcon,
	ReceiptIcon,
	TagIcon,
	TrainIcon,
	WalletIcon,
	XIcon
} from "@phosphor-icons/react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
	accountLabel,
	type Account,
	type FundFlow,
	transactionCurrency,
	getPayment,
	matchKeyword,
	normalizeKeyword,
	paymentChoices,
	type Rule,
	totals,
	isFlowTransfer,
	kindLabels,
	meals,
	money,
	reviewLabels,
	shortDate,
	type Transaction,
	receivesFromPeer,
	transactionSchema,
	transferLegs,
	type Workspace
} from "@em-money/core/model";
import {
	AccountName,
	AddButton,
	Badge,
	Button,
	Checkbox,
	Empty,
	Field,
	Glyph,
	kindIcon,
	type Notify,
	PageHead,
	Pagination,
	Search,
	Select,
	useDismissDetails,
	onRowToggle,
	TextInput,
	Table
} from "@/ui/components";

import MealEditor from "@/features/review/MealEditor";
import RuleBook from "@/features/review/RuleBook";
import { inRange, PeriodPicker, preset, usePeriod } from "@/ui/Period";
import EntryDetail, { InvoiceDetail } from "@/features/ledger/EntryDetail";
import { PanelTitle } from "@/ui/components";

import { recognitionGaps, reviewGroup, type ReviewView, reviewViews } from "@/features/review/reviewQueue";

/** The inline editor for one row in 每日核對: category, meal, payment, funding link, and confirm or delete. */
export default function ReviewEditor({
	row,
	accounts,
	data,
	repay,
	onClose,
	onDelete,
	onUnpair,
	onSave
}: {
	row: Transaction;
	accounts: Account[];
	data: Workspace;
	repay: (row: Transaction) => void;
	onClose: () => void;
	onDelete: () => void;
	onUnpair: () => void;
	onSave: (row: Transaction, message: string, rule?: Rule, flow?: FundFlow) => void;
}) {
	const [categoryValue, setCategoryValue] = useState(row.category);
	const [subcategoryValue, setSubcategoryValue] = useState(row.subcategory);
	const [mealValue, setMealValue] = useState<string | undefined>(row.autoSubcategory ? "auto" : row.meal);
	const [error, setError] = useState("");
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [remember, setRemember] = useState(false);
	const pending = row.status === "pending";
	const transfer = isFlowTransfer(row) || (row.kind === "transfer" && (!row.investmentAction || ["deposit", "withdrawal"].includes(row.investmentAction)));
	const legs = transferLegs(row);
	// For a bank deposit the other account is where the money came from.
	const peerSide = receivesFromPeer(row) ? "轉出" : "轉入";
	const advance = row.kind === "advance" || row.kind === "split";
	const linked = row.flowLink && linkOf(row, flowsFor(data));
	const merchant = !transfer && (!row.investmentAction || row.kind === "income") && (row.review === "category" || row.review === "match" || (row.kind === "expense" && !row.category));
	const payment = getPayment(row, accounts, data.rules);
	const existingRule = matchKeyword([row.name, row.raw, ...Object.values(row.bankFields ?? {})].filter(Boolean).join(" "), data.rules, "merchant");
	const ownCurrency = accounts.find(account => account.id === row.account)?.currency;
	function persist(form: HTMLFormElement, confirm = false) {
		const fields = new FormData(form);
		const category = fields.has("category") ? fields.get("category") || undefined : row.category;
		const child = fields.has("subcategory") ? String(fields.get("subcategory") ?? "") : row.subcategory;
		const subcategory = resolveSubcategory(category as string | undefined, child, row.time, data);
		const mealSelection = fields.has("meal") ? String(fields.get("meal") ?? "") : mealValue;
		const meal = category === "餐飲" ? (mealSelection === "auto" ? undefined : meals.includes(mealSelection as Transaction["meal"] & string) ? mealSelection : undefined) : undefined;
		const name = String(fields.get("name") ?? row.name);
		if (confirm && pending && fields.has("counterparty") && !String(fields.get("counterparty")).trim()) {
			setError("請填寫代墊對象。");
			return;
		}
		const peer =
			transfer && fields.get("peer")
				? {
						...row.peer,
						account: String(fields.get("peer")),
						amount: Number(fields.get("peerAmount")),
						date: row.peer?.date ?? row.date
					}
				: row.peer;
		if (peer && accounts.find(account => account.id === peer.account)?.currency === ownCurrency && peer.amount !== row.amount) {
			setError("同幣別轉帳的轉入與轉出金額須相同。");
			return;
		}
		const parsed = transactionSchema.safeParse({
			...withTransactionDate(row, String(fields.get("date") ?? row.date)),
			name,
			category,
			subcategory,
			autoSubcategory: category === "餐飲" && mealSelection === "auto",
			meal,
			memo: String(fields.get("memo") ?? row.memo ?? ""),
			peer,
			own: fields.get("own") ? Number(fields.get("own")) : row.own,
			counterparty: fields.has("counterparty") ? String(fields.get("counterparty")).trim() || undefined : row.counterparty,
			flowLink: linked || undefined,
			skip: false,
			payment: String(fields.get("payment") ?? row.payment ?? "") || undefined,
			deferred: pending ? false : row.deferred,
			status: confirm && pending ? "done" : row.status
		});
		if (!parsed.success) {
			setError("請確認名稱、金額與配對欄位。");
			return;
		}
		if (parsed.data.autoSubcategory)
			parsed.data.meal = withInferredMeals({ ...data, transactions: [...data.transactions.filter(item => item.id !== row.id), parsed.data] }).transactions.find(item => item.id === row.id)?.meal;
		const keyword = String(fields.get("keyword") ?? "").trim();
		if (remember && !keyword) {
			setError("請填寫符合備註的關鍵字。");
			return;
		}
		const prior = data.rules.find(rule => (rule.kind ?? "merchant") === "merchant" && normalizeKeyword(rule.keyword) === normalizeKeyword(keyword));
		const rule: Rule | undefined =
			remember && keyword
				? {
						id: prior?.id ?? crypto.randomUUID(),
						kind: "merchant",
						keyword,
						name: parsed.data.name,
						category: parsed.data.category ?? "其他",
						meal: parsed.data.category === "餐飲" && fields.get("ruleMeal") === "on" ? parsed.data.meal : undefined,
						applySubcategory: parsed.data.category !== "餐飲" || fields.get("ruleSubcategory") === "on",
						subcategory: parsed.data.category !== "餐飲" || fields.get("ruleSubcategory") === "on" ? parsed.data.subcategory : undefined
					}
				: undefined;
		const funding = fundingChange(parsed.data, fields, data);
		setError(funding.error ?? "");
		if (funding.error) return;
		if (confirm && recognitionGaps({ ...funding.row, status: "pending" }, [...flowsFor(data).filter(item => item.id !== funding.flow?.id), ...(funding.flow ? [funding.flow] : [])]).length) {
			setError("請先補齊未辨識欄位。");
			return;
		}
		if (confirm) onSave(funding.row, `已核對「${funding.row.name}」`, rule, funding.flow);
		else onSave(funding.row, "已儲存修改", rule, funding.flow);
	}

	return (
		<form
			className="inline-editor"
			id={`edit-${row.id}`}
			onSubmit={event => {
				event.preventDefault();
				persist(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "confirm");
			}}
		>
			{((advance && row.status === "done") || (transfer && linked)) && <EntryDetail row={row} data={data} repay={repay} />}
			{row.invoice && <InvoiceDetail row={row} />}
			{merchant && (
				<dl className="entry-evidence">
					<div>
						<dt>{row.externalKey ? "銀行日期" : "交易日"}</dt>
						<dd>{row.sourceDate ?? row.date}</dd>
					</div>
					<div>
						<dt>入帳日</dt>
						<dd>{row.posted ?? "—"}</dd>
					</div>
					<div>
						<dt>結帳方式</dt>
						<dd>{payment.channel}</dd>
					</div>
					<div>
						<dt>扣款來源</dt>
						<dd>{payment.source}</dd>
					</div>
				</dl>
			)}
			{transfer && legs && (
				<div className="inline-pair">
					<div>
						<span>轉出</span>
						<AccountName account={accounts.find(account => account.id === legs.from.account)} />
						<strong>−{money(legs.from.amount, accounts.find(account => account.id === legs.from.account)?.currency)}</strong>
					</div>
					<ArrowRightIcon size={20} />
					<div>
						<span>轉入</span>
						<AccountName account={accounts.find(account => account.id === legs.to.account)} />
						<strong>+{money(legs.to.amount, accounts.find(account => account.id === legs.to.account)?.currency)}</strong>
					</div>
				</div>
			)}
			{row.review === "category" && row.raw && (
				<p className="inline-context">
					<ReceiptIcon size={17} />
					{row.raw}
				</p>
			)}
			{row.review === "match" && row.memo && (
				<p className="inline-context">
					<LinkSimpleIcon size={17} />
					{row.memo}
					{row.posted && ` · ${shortDate(row.posted)} 入帳`}
				</p>
			)}
			{row.status === "waiting" && (
				<p className="inline-context">
					<ClockIcon size={17} />
					{row.memo || "等待同步到對應的來源明細。"}
				</p>
			)}
			<div className="inline-fields">
				<Field label="交易日期">
					<TextInput name="date" type="date" defaultValue={row.date} required />
				</Field>
				<Field label={merchant && !row.investmentAction ? "商店名稱" : "交易名稱"}>
					<TextInput name="name" defaultValue={row.name} required />
				</Field>
				{transfer && (!linked || row.peer) ? (
					<>
						<Field label={`${peerSide}帳戶`}>
							<Select name="peer" defaultValue={row.peer?.account ?? ""} required>
								<option value="" disabled>
									選擇帳戶
								</option>
								{accounts
									.filter(account => account.id !== row.account)
									.map(account => (
										<option key={account.id} value={account.id}>
											{accountLabel(account, data.sources)}
										</option>
									))}
							</Select>
						</Field>
						<Field label={`${peerSide}金額`}>
							<TextInput name="peerAmount" type="number" min="0.01" step="any" defaultValue={row.peer?.amount ?? row.amount} required />
						</Field>
					</>
				) : advance ? (
					<>
						{!linked && (
							<Field label="代墊對象">
								<TextInput name="counterparty" defaultValue={row.counterparty} required={pending} />
							</Field>
						)}
						<Field label={`個人自付（${ownCurrency ?? "TWD"}）`}>
							<TextInput name="own" type="number" min="0" max={row.amount} step="any" defaultValue={row.own} required={pending && !linked} />
						</Field>
					</>
				) : null}
				{!transfer && (!row.investmentAction || row.kind === "income") && (
					<CategoryFields
						data={data}
						category={categoryValue}
						subcategory={subcategoryValue}
						meal={mealValue}
						onMealChange={setMealValue}
						onChange={(category, subcategory) => {
							setCategoryValue(category);
							setSubcategoryValue(subcategory);
						}}
					/>
				)}
				{(categoryValue === "餐飲" || row.category === "餐飲") && row.kind !== "income" && <DayMealTimeline data={data} row={row} />}

				{merchant && (
					<Field label="結帳方式">
						<Select name="payment" defaultValue={row.payment ?? ""}>
							<option value="">自動辨識 · {payment.channel}</option>
							{[...new Set([...paymentChoices, ...(row.payment ? [row.payment] : [])])].map(choice => (
								<option key={choice}>{choice}</option>
							))}
						</Select>
					</Field>
				)}
				<Field label="備註">
					<TextInput name="memo" defaultValue={row.memo} />
				</Field>
			</div>
			{!transfer && !row.investmentAction && <AdvanceLinkFields row={row} data={data} />}
			{merchant && (
				<div className="remember-rule">
					<label className="check-label">
						<Checkbox checked={remember} onChange={event => setRemember(event.target.checked)} />
						記住商家名稱與分類
					</label>
					{remember && (
						<>
							<Field label="符合備註的關鍵字">
								<TextInput name="keyword" defaultValue={existingRule?.keyword ?? ""} placeholder="例如 FAMI" required maxLength={75} />
							</Field>
							{categoryValue === "餐飲" && (
								<>
									<label className="check-label">
										<Checkbox name="ruleSubcategory" defaultChecked={existingRule?.applySubcategory} disabled={!subcategoryValue} />
										同時固定子分類
									</label>
									<label className="check-label">
										<Checkbox name="ruleMeal" defaultChecked={!!existingRule?.meal} disabled={!mealValue || mealValue === "auto"} />
										同時固定餐別
									</label>
								</>
							)}
						</>
					)}
				</div>
			)}
			{remember && <p className="inline-context">關鍵字符合交易名稱或原始備註時，套用商家名稱與分類；子分類與餐別各自套用勾選的固定值。</p>}
			{error && (
				<p className="form-error" role="alert">
					{error}
				</p>
			)}
			{confirmDelete && <p className="inline-context">刪除這筆尚未入帳的暫存？</p>}
			<div className="form-actions">
				<Button variant="quiet" onClick={confirmDelete ? () => setConfirmDelete(false) : onClose}>
					取消
				</Button>
				{row.status === "waiting" && (
					<Button variant="danger" onClick={confirmDelete ? onDelete : () => setConfirmDelete(true)}>
						{confirmDelete ? "確認刪除暫存" : "刪除暫存"}
					</Button>
				)}

				{pending && transfer && (
					<Button onClick={row.flowLink ? onUnpair : () => onSave({ ...row, kind: "expense", review: "category", category: undefined, peer: undefined }, "已退回分類核對")}>取消配對建議</Button>
				)}
				{row.status === "done" && <Button onClick={() => onSave({ ...row, status: "pending", skip: false }, "已移回待核對")}>移回待核對</Button>}
				<Button variant="primary" type="submit" disabled={confirmDelete}>
					儲存
				</Button>
				{pending && (
					<Button value="confirm" variant="default" type="submit" disabled={confirmDelete}>
						確認核對
					</Button>
				)}
			</div>
		</form>
	);
}
