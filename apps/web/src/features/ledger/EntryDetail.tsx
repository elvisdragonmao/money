import { flowCode } from "@em-money/core/flowNumbers";
import { investmentLabels } from "@em-money/core/investments";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { getPayment, kindLabels, money, outstanding, shortDate, transactionCurrency, transactionStatus, transferLegs, type Transaction, type Workspace } from "@em-money/core/model";
import { flowBalances, flowsFor, linkOf, summarizeFlow } from "@em-money/core/fundFlows";
import { AccountName, Badge, Button } from "@/ui/components";

function RepaymentHistory({ advance, data }: { advance: Transaction; data: Workspace }) {
	const account = data.accounts.find(row => row.id === advance.account);
	const flows = flowsFor(data);
	const link = linkOf(advance, flows);
	const history = data.transactions
		.filter(row => {
			const payment = linkOf(row, flows);
			return row.status === "done" && (link ? payment?.id === link.id && payment?.side === "receive" : row.kind === "repayment" && row.reference === advance.id);
		})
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
				{invoice.items.map((item, index) => (
					<div key={`${index}-${item.name}`}>
						<dt>{item.name}</dt>
						<dd>{money(item.amount)}</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

export default function EntryDetail({ row, data, edit, repay, confirm }: { row: Transaction; data: Workspace; edit?: () => void; repay?: (advance: Transaction) => void; confirm?: () => void }) {
	const account = data.accounts.find(item => item.id === row.account);
	const flows = flowsFor(data);
	const flowLink = linkOf(row, flows);
	const flow = flows.find(item => item.id === flowLink?.id);
	const position = flow ? summarizeFlow(flow, flowBalances(data, flows)) : undefined;
	const legs = transferLegs(row);
	const source = data.accounts.find(item => item.id === legs?.from.account);
	const target = data.accounts.find(item => item.id === legs?.to.account);
	const payment = getPayment(row, data.accounts, data.rules);
	const advance =
		row.kind === "advance"
			? row
			: data.transactions.find(item => {
					const link = linkOf(item, flows);
					return item.kind === "advance" && (flowLink ? link?.id === flowLink.id && link?.side === "purchase" : item.id === row.reference);
				});
	const remaining = position?.dueIn ?? (advance ? outstanding(data.transactions, advance) : 0);
	const advanceUnit = data.accounts.find(item => item.id === advance?.account)?.currency;
	const positive = row.investmentAction ? Number(row.bankFields?.["原始金額"] ?? 0) >= 0 : row.kind === "income" || row.kind === "repayment";
	const review = row.status !== "done";
	const reviewHref = `#/review?view=${row.status === "waiting" ? "waiting" : row.review === "advance" ? "todo" : row.review === "meal" ? "missing" : "audit"}&item=${row.id}`;
	return (
		<div className="entry-detail">
			{flow?.matchReason && <p className="inline-context">配對依據：{flow.matchReason}</p>}
			<dl className="entry-evidence">
				{row.bankFields ? (
					Object.entries(row.bankFields).map(([label, value]) => (
						<div key={label}>
							<dt>{label}</dt>
							<dd className="whitespace-pre-line break-words">{value}</dd>
						</div>
					))
				) : (
					<div>
						<dt>原始備註</dt>
						<dd>{row.raw ?? row.memo ?? row.name}</dd>
					</div>
				)}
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
				{row.dateOverride && (
					<div>
						<dt>銀行原始日期</dt>
						<dd>{row.sourceDate}</dd>
					</div>
				)}
				<div>
					<dt>入帳日</dt>
					<dd>{row.posted ?? "—"}</dd>
				</div>
			</dl>
			{legs && (
				<div className="entry-legs">
					<div>
						<AccountName account={source} />
						<strong>{money(-legs.from.amount, source?.currency)}</strong>
					</div>
					<ArrowRightIcon size={18} />
					<div>
						<AccountName account={target} />
						<strong>+{money(legs.to.amount, target?.currency)}</strong>
					</div>
				</div>
			)}
			{row.invoice && <InvoiceDetail row={row} />}
			{row.details && (
				<dl className="amount-list">
					{row.details.map((detail, index) => (
						<div key={`${index}-${detail.name}`}>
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
						<dd>{money(row.own ?? 0, account?.currency)}</dd>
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
							<dd>{money(position?.paid.purchase ?? advance.amount, advanceUnit)}</dd>
						</div>
						<div>
							<dt>個人自付</dt>
							<dd>{money(advance.own ?? 0, advanceUnit)}</dd>
						</div>
						<div>
							<dt>已收回</dt>
							<dd>{money(position?.paid.receive ?? advance.amount - (advance.own ?? 0) - remaining, advanceUnit)}</dd>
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
						<dd>{money(positive ? row.amount : -row.amount, transactionCurrency(row, data.accounts))}</dd>
					</div>
					<div>
						<dt>分類</dt>
						<dd>
							{flow?.kind === "transfer"
								? "本人互轉"
								: row.investmentAction && !row.category
									? investmentLabels[row.investmentAction]
									: [row.category ?? kindLabels[row.kind], row.subcategory, row.meal].filter(Boolean).join(" / ")}
						</dd>
					</div>
					<div>
						<dt>狀態</dt>
						<dd>
							<Badge tone={review ? "amber" : "green"}>{transactionStatus(row)}</Badge>
						</dd>
					</div>
				</dl>
			)}
			{flowLink && (
				<a className="flow-id-link" href={`#/flows?item=${encodeURIComponent(flowCode(flow))}`}>
					流向 ID · {flowCode(flow)}
				</a>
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
					<a className="control" href={reviewHref}>
						前往待核對 <ArrowRightIcon size={15} />
					</a>
				)}
				{row.status === "waiting" && row.reserved && (
					<a className="control" href="#/sync">
						查看同步狀態
					</a>
				)}
			</div>
		</div>
	);
}
