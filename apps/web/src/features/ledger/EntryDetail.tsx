import { ArrowRightIcon } from "@phosphor-icons/react";
import {
	getPayment,
	kindLabels,
	money,
	outstanding,
	shortDate,
	transactionStatus,
	type Transaction,
	type Workspace
} from "@/data/model";
import { PostingTable } from "@/features/journal/PostingTable";
import { AccountName, Badge, Button } from "@/ui/components";

export function RepaymentHistory({ advance, data }: { advance: Transaction; data: Workspace }) {
	const account = data.accounts.find(row => row.id === advance.account);
	const history = data.transactions
		.filter(row => row.kind === "repayment" && row.reference === advance.id && row.status === "done")
		.toSorted((a, b) => a.date.localeCompare(b.date));
	return (
		<details className="calculation-details">
			<summary>核銷明細</summary>
			<dl className="amount-list">
				{history.length ? (
					history.map(row => (
						<div key={row.id}>
							<dt>
								{shortDate(row.date)} · {row.name}
							</dt>
							<dd>{money(row.amount, account?.currency)}</dd>
						</div>
					))
				) : (
					<div>
						<dt>尚無回款</dt>
						<dd>—</dd>
					</div>
				)}
			</dl>
		</details>
	);
}

export function InvoiceDetail({ row }: { row: Transaction }) {
	const invoice = row.invoice;
	if (!invoice) return null;
	return (
		<details className="calculation-details invoice-detail">
			<summary>發票明細</summary>
			<dl className="entry-evidence">
				<div>
					<dt>發票號碼</dt>
					<dd>{invoice.number}</dd>
				</div>
				<div>
					<dt>開立日期</dt>
					<dd>{invoice.date}</dd>
				</div>
				<div>
					<dt>票面金額</dt>
					<dd>{money(invoice.amount)}</dd>
				</div>
			</dl>
			<dl className="amount-list">
				{invoice.items.map(item => (
					<div key={item.name}>
						<dt>{item.name}</dt>
						<dd>{money(item.amount)}</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

export default function EntryDetail({
	row,
	data,
	edit,
	repay,
	confirm,
	showPostings = true
}: {
	row: Transaction;
	data: Workspace;
	edit?: () => void;
	repay?: (advance: Transaction) => void;
	confirm?: () => void;
	showPostings?: boolean;
}) {
	const account = data.accounts.find(item => item.id === row.account);
	const target = data.accounts.find(item => item.id === row.peer?.account);
	const payment = getPayment(row, data.accounts, data.rules);
	const advance =
		row.kind === "advance"
			? row
			: data.transactions.find(item => item.id === row.reference && item.kind === "advance");
	const remaining = advance ? outstanding(data.transactions, advance) : 0;
	const advanceUnit = data.accounts.find(item => item.id === advance?.account)?.currency;
	const positive = row.kind === "income" || row.kind === "repayment";
	const review = row.status !== "done";
	const reviewHref = `#/review?view=${row.status === "waiting" ? "waiting" : row.review === "advance" ? "todo" : row.review === "meal" ? "missing" : "audit"}&item=${row.id}`;
	return (
		<div className="entry-detail">
			<dl className="entry-evidence">
				<div>
					<dt>原始備註</dt>
					<dd>{row.raw ?? row.memo ?? row.name}</dd>
				</div>
				<div>
					<dt>結帳與扣款</dt>
					<dd>
						{payment.channel} · {payment.source}
					</dd>
				</div>
				<div>
					<dt>交易日</dt>
					<dd>
						{row.date}
						{row.time && ` ${row.time}`}
					</dd>
				</div>
				<div>
					<dt>入帳日</dt>
					<dd>{row.posted ?? "—"}</dd>
				</div>
			</dl>
			{row.peer && (
				<div className="entry-legs">
					<div>
						<AccountName account={account} />
						<strong>{money(-row.amount, account?.currency)}</strong>
					</div>
					<ArrowRightIcon size={18} />
					<div>
						<AccountName account={target} />
						<strong>+{money(row.peer.amount, target?.currency)}</strong>
					</div>
				</div>
			)}
			{row.invoice && <InvoiceDetail row={row} />}
			{row.details && (
				<dl className="amount-list">
					{row.details.map(detail => (
						<div key={detail.name}>
							<dt>{detail.name}</dt>
							<dd>{money(detail.amount, account?.currency)}</dd>
						</div>
					))}
				</dl>
			)}
			{row.kind === "split" && (
				<dl className="entry-evidence">
					<div>
						<dt>實際轉出</dt>
						<dd>{money(-row.amount, account?.currency)}</dd>
					</div>
					<div>
						<dt>個人支出</dt>
						<dd>{money(row.own ?? row.amount, account?.currency)}</dd>
					</div>
				</dl>
			)}
			{row.kind === "settlement" && (
				<dl className="entry-evidence">
					<div>
						<dt>現金流</dt>
						<dd>{money(-row.amount, account?.currency)}</dd>
					</div>
					<div>
						<dt>新增支出</dt>
						<dd>{money(0)}</dd>
					</div>
				</dl>
			)}
			{row.kind === "transfer" && (
				<dl className="entry-evidence">
					<div>
						<dt>實際支出</dt>
						<dd>{money(0)}</dd>
					</div>
					<div>
						<dt>總金額</dt>
						<dd>{money(row.amount, account?.currency)}</dd>
					</div>
				</dl>
			)}
			{advance && (
				<>
					<dl className="entry-evidence">
						<div>
							<dt>先付款</dt>
							<dd>{money(advance.amount, advanceUnit)}</dd>
						</div>
						<div>
							<dt>個人自付</dt>
							<dd>{money(advance.own ?? 0, advanceUnit)}</dd>
						</div>
						<div>
							<dt>已收回</dt>
							<dd>{money(advance.amount - (advance.own ?? 0) - remaining, advanceUnit)}</dd>
						</div>
						<div>
							<dt>尚待收回</dt>
							<dd>{money(remaining, advanceUnit)}</dd>
						</div>
					</dl>
					<RepaymentHistory advance={advance} data={data} />
				</>
			)}
			{!row.peer && !advance && row.kind !== "split" && (
				<dl className="entry-evidence">
					<div>
						<dt>金額</dt>
						<dd>{money(positive ? row.amount : -row.amount, account?.currency)}</dd>
					</div>
					<div>
						<dt>分類</dt>
						<dd>{row.category ?? kindLabels[row.kind]}</dd>
					</div>
					<div>
						<dt>狀態</dt>
						<dd>
							<Badge tone={review ? "amber" : "green"}>{transactionStatus(row)}</Badge>
						</dd>
					</div>
				</dl>
			)}
			{showPostings && !review && (
				<details className="calculation-details">
					<summary>查看複式分錄</summary>
					<PostingTable row={row} data={data} />
				</details>
			)}
			<div className="entry-actions">
				{edit && <Button onClick={edit}>編輯交易</Button>}
				{advance?.status === "done" && remaining > 0 && repay && (
					<Button variant="primary" onClick={() => repay(advance)}>
						登記回收款
					</Button>
				)}
				{confirm && (
					<Button variant="primary" onClick={confirm}>
						確認是同一筆
					</Button>
				)}
				{review && !confirm && (
					<a className="btn control" href={reviewHref}>
						前往待核對 <ArrowRightIcon size={15} />
					</a>
				)}
				{row.status === "waiting" && row.reserved && (
					<a className="btn control" href="#/sync">
						查看同步狀態
					</a>
				)}
			</div>
		</div>
	);
}
