import { flowCode } from "@em-money/core/flowNumbers";
import { usePageSize } from "@/ui/hooks/usePageSize";
import { investmentLabels } from "@em-money/core/investments";
import { flowsFor, linkOf } from "@em-money/core/fundFlows";
import { CaretDownIcon, CaretRightIcon, DownloadSimpleIcon, PencilSimpleIcon, PencilSimpleLineIcon, SortAscendingIcon, SortDescendingIcon } from "@phosphor-icons/react";
import type { BulkChange } from "@em-money/core/bulkEdit";
import BulkEdit from "@/features/ledger/BulkEdit";
import { Fragment, useEffect, useRef, useState } from "react";
import {
	accountLabel,
	getPayment,
	isFlowTransfer,
	isMealReimbursement,
	transactionCurrency,
	kindLabels,
	money,
	shortDate,
	standardAmount,
	transactionStatus,
	type Transaction,
	type Workspace
} from "@em-money/core/model";
import EntryDetail from "@/features/ledger/EntryDetail";
import { exportCsv } from "@/features/ledger/exportCsv";
import { AddButton, Badge, Button, Empty, Field, PageHead, Pagination, Search, Select, onRowToggle, Table } from "@/ui/components";
import { inRange, PeriodPicker, preset, usePeriod } from "@/ui/Period";

const columns = {
	date: "交易日",
	name: "交易",
	flowId: "流向 ID",
	amount: "金額",
	account: "扣款帳戶",
	category: "分類",
	payment: "結帳",
	status: "狀態"
};
type Column = keyof typeof columns;
const views = { all: "全部", spending: "收支", pending: "待處理", expense: "個人支出", movement: "資金移動", income: "收入" };
const statuses = ["已取消", "已入帳", "已記錄", "待入帳", "待核對", "等待明細", "已配對"];
export default function Ledger({
	data,
	edit,
	add,
	bulkEdit,
	repay
}: {
	data: Workspace;
	edit: (row: Transaction) => void;
	add: () => void;
	bulkEdit: (ids: string[], change: BulkChange) => void;
	repay: (row: Transaction) => void;
}) {
	const params = new URLSearchParams(location.hash.split("?")[1]);
	const { period, setPeriod } = usePeriod();
	// #/ledger?date=YYYY-MM-DD (from the meal calendar) shows that one day.
	const linkedDate = params.get("date");
	useEffect(() => {
		if (linkedDate && /^\d{4}-\d{2}-\d{2}$/.test(linkedDate)) setPeriod(preset("day", linkedDate));
	}, [linkedDate, setPeriod]);
	const fullHistory = useRef(params.get("range") === "all");
	const [linked, setLinked] = useState(params.get("item") ?? "");
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState("");
	const [payment, setPayment] = useState("");
	const [status, setStatus] = useState("");
	const [accountId, setAccountId] = useState(params.get("account") ?? "");
	const [view, setView] = useState(params.get("view") ?? "all");
	const [open, setOpen] = useState(params.get("item") ?? "");
	const [page, setPage] = useState(0);
	const [pageSize, setPageSize] = usePageSize();
	const [sort, setSort] = useState<{ key: Column; asc: boolean }>({ key: "date", asc: false });
	const [basis, setBasis] = useState("date");
	const [bulk, setBulk] = useState(false);
	const { transactions, accounts } = data;
	const flows = flowsFor(data);
	const findAccount = (id: string) => accounts.find(account => account.id === id);
	const dateOf = (row: Transaction) => (basis === "posted" ? row.posted : row.date);
	const scoped = transactions
		.filter(row => !row.skip && (row.amount > 0 || !!row.investmentAction) && !!dateOf(row) && inRange(dateOf(row)!, period))
		.map(row => ({
			row,
			flowId: linkOf(row, flows) ? flowCode(flows.find(flow => flow.id === linkOf(row, flows)?.id)) : "",
			payment: getPayment(row, accounts, data.rules).channel,
			status: transactionStatus(row),
			category: isFlowTransfer(row) ? "本人互轉" : (row.category ?? (row.investmentAction ? investmentLabels[row.investmentAction] : kindLabels[row.kind])),
			account: row.externalCurrency ? "他人代墊" : (findAccount(row.account)?.name ?? "—")
		}));
	const values = <T extends string>(rows: T[]) => [...new Set(rows)].sort((a, b) => a.localeCompare(b, "zh-TW"));
	const rows = scoped
		.filter(item => {
			const { row } = item;
			const reimbursement = isMealReimbursement(row, data.flowCases);
			const movement = reimbursement || isFlowTransfer(row) || !["income", "expense"].includes(row.kind);
			const terms = [
				row.name,
				row.raw,
				row.subcategory,
				row.meal,
				row.memo,
				item.category,
				item.account,
				item.payment,
				item.flowId,
				...(item.category === "本人互轉" ? ["轉給自己", "自己互轉", "自己轉帳"] : [])
			]
				.filter(Boolean)
				.join(" ")
				.toLowerCase();
			const matchesView =
				view === "all" ||
				(view === "spending" && !movement) ||
				(view === "pending" && row.status !== "done") ||
				(view === "expense" && (row.kind === "expense" || row.kind === "split") && !isFlowTransfer(row) && !reimbursement) ||
				(view === "income" && row.kind === "income" && !isFlowTransfer(row)) ||
				(view === "movement" && movement);
			return (
				matchesView &&
				(!accountId || row.account === accountId || row.peer?.account === accountId) &&
				(!status || status === item.status) &&
				(!category || item.category === category) &&
				(!payment || item.payment === payment) &&
				terms.includes(query.trim().toLowerCase())
			);
		})
		.toSorted((a, b) => {
			const value = (item: typeof a) =>
				sort.key === "date" ? `${dateOf(item.row)}${item.row.time ?? ""}` : sort.key === "name" ? item.row.name : sort.key === "amount" ? standardAmount(item.row, data.accounts) : item[sort.key];
			const left = value(a);
			const right = value(b);
			const result = typeof left === "number" ? left - Number(right) : left.localeCompare(String(right), "zh-TW", { numeric: sort.key === "flowId" });
			return sort.asc ? result : -result;
		});
	useEffect(() => {
		if (!fullHistory.current) return;
		const dates = transactions
			.filter(row => !accountId || row.account === accountId || row.peer?.account === accountId)
			.map(row => row.date)
			.sort();
		if (!dates.length) return;
		fullHistory.current = false;
		setPeriod({ mode: "custom", start: dates[0], end: dates.at(-1)! });
	}, [transactions, accountId, setPeriod]);
	useEffect(() => {
		if (!linked) return;
		const record = transactions.find(row => row.id === linked);
		if (record && !inRange(record.date, period)) {
			setPeriod(preset("month", record.date));
			return;
		}
		const index = rows.findIndex(item => item.row.id === linked);
		if (index >= 0) setPage(Math.floor(index / pageSize));
		setLinked("");
	}, [linked, period, rows, setPeriod, transactions]);
	const current = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
	const SortIcon = sort.asc ? SortAscendingIcon : SortDescendingIcon;
	function change(set: (value: string) => void, value: string) {
		set(value);
		setPage(0);
	}
	function download() {
		exportCsv(
			"交易明細",
			rows.map(({ row, account, payment, status, category, flowId }) => ({
				交易日: row.date,
				入帳日: row.posted,
				名稱: row.name,
				原始摘要: row.raw,
				扣款帳戶: account,
				幣別: transactionCurrency(row, accounts),
				金額: row.amount,
				類型: row.investmentAction ? investmentLabels[row.investmentAction] : isFlowTransfer(row) ? "本人互轉" : kindLabels[row.kind],
				流向_ID: flowId,
				分類: category,
				子分類: row.subcategory,
				餐別: row.meal,
				結帳方式: payment,
				狀態: status,
				對方帳戶: row.peer && findAccount(row.peer.account)?.name,
				對方金額: row.peer?.amount,
				備註: row.memo
			}))
		);
	}
	return (
		<>
			<PageHead title="交易明細">
				<PeriodPicker />
				<Button onClick={download} disabled={!rows.length}>
					<DownloadSimpleIcon size={17} />
					匯出 CSV
				</Button>
				<Button onClick={() => setBulk(true)} disabled={!rows.length}>
					<PencilSimpleLineIcon size={17} />
					批次修改
				</Button>
				<AddButton onClick={add} />
			</PageHead>
			{bulk && (
				<BulkEdit
					data={data}
					rows={rows.map(item => item.row)}
					close={() => setBulk(false)}
					apply={change =>
						bulkEdit(
							rows.map(item => item.row.id),
							change
						)
					}
				/>
			)}
			<section className="panel" aria-label="交易明細清單">
				<div className="ledger-views segmented" aria-label="依狀態篩選交易">
					{Object.entries(views).map(([key, label]) => (
						<button key={key} type="button" aria-pressed={view === key} onClick={() => change(setView, key)}>
							{label}
							{key === "pending" && ` ${scoped.filter(item => item.row.status !== "done").length}`}
						</button>
					))}
				</div>
				<div className="ledger-toolbar ledger-filters">
					<Field label="搜尋交易">
						<Search value={query} placeholder="店名、帳戶或原始備註" onChange={event => change(setQuery, event.target.value)} />
					</Field>
					<Field label="扣款帳戶">
						<Select value={accountId} onChange={event => change(setAccountId, event.target.value)}>
							<option value="">全部</option>
							{accounts.map(account => (
								<option key={account.id} value={account.id}>
									{accountLabel(account, data.sources)}
								</option>
							))}
						</Select>
					</Field>
					<Field label="分類">
						<Select value={category} onChange={event => change(setCategory, event.target.value)}>
							<option value="">全部</option>
							{values(scoped.map(item => item.category)).map(value => (
								<option key={value}>{value}</option>
							))}
						</Select>
					</Field>
					<Field label="結帳方式">
						<Select value={payment} onChange={event => change(setPayment, event.target.value)}>
							<option value="">全部</option>
							{values(scoped.map(item => item.payment)).map(value => (
								<option key={value}>{value}</option>
							))}
						</Select>
					</Field>
					<Field label="狀態">
						<Select value={status} onChange={event => change(setStatus, event.target.value)}>
							<option value="">全部</option>
							{statuses.map(value => (
								<option key={value}>{value}</option>
							))}
						</Select>
					</Field>
					<Field label="日期口徑">
						<Select value={basis} onChange={event => change(setBasis, event.target.value)}>
							<option value="date">依交易日</option>
							<option value="posted">依入帳日</option>
						</Select>
					</Field>
				</div>
				{rows.length ? (
					<div className="table-scroll">
						<Table className="ledger-table">
							<colgroup>
								{[7, 19, 12, 17, 13, 10, 8, 8, 6].map((width, index) => (
									<col key={index} style={{ width: `${width}%` }} />
								))}
							</colgroup>
							<thead>
								<tr>
									{(Object.entries(columns) as [Column, string][]).map(([key, label]) => (
										<th
											key={key}
											scope="col"
											aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : undefined}
											className={key === "amount" ? "numeric-col" : key === "flowId" ? "col-flow" : ""}
										>
											<button
												type="button"
												className="sort-control"
												onClick={() => {
													setSort({
														key,
														asc: sort.key === key ? !sort.asc : key !== "date" && key !== "amount"
													});
													setPage(0);
												}}
											>
												{key === "date" && basis === "posted" ? "入帳日" : label}
												{sort.key === key ? (
													<SortIcon size={14} />
												) : (
													<span className="sort-idle" aria-hidden>
														↕
													</span>
												)}
											</button>
										</th>
									))}
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{rows.slice(current * pageSize, (current + 1) * pageSize).map(({ row, category, account, payment, status, flowId }) => {
									const isOpen = open === row.id;
									const toggle = () => setOpen(isOpen ? "" : row.id);
									const investmentCash = row.investmentAction ? Number(row.bankFields?.["原始金額"] ?? 0) : undefined;
									const income = investmentCash === undefined ? row.kind === "income" || row.kind === "repayment" : investmentCash > 0;
									return (
										<Fragment key={row.id}>
											<tr className="clickable-row" onClick={event => onRowToggle(event, toggle)}>
												<td className="muted tabular">{shortDate(dateOf(row)!)}</td>
												<td>
													<button type="button" className="expand-trigger" aria-expanded={isOpen} onClick={toggle}>
														{isOpen ? <CaretDownIcon size={14} /> : <CaretRightIcon size={14} />}
														<span className="row-name" title={row.name}>
															{row.name}
														</span>
													</button>
												</td>
												<td className="col-flow">
													{flowId ? (
														<a className="flow-id-link" href={`#/flows?item=${encodeURIComponent(flowId)}`} title={flowId}>
															{flowId}
														</a>
													) : (
														"—"
													)}
												</td>
												<td className={`numeric-col ${income ? "positive" : ""}`}>
													{investmentCash !== undefined ? (investmentCash > 0 ? "+" : investmentCash < 0 ? "−" : "") : income ? "+" : row.kind === "transfer" ? "" : "−"}
													{money(row.amount, transactionCurrency(row, accounts))}
												</td>
												<td>
													<span className="ledger-cell-text" title={account}>
														{account}
													</span>
												</td>
												<td>
													<span className="ledger-cell-text" title={[category, row.subcategory, row.meal].filter(Boolean).join(" · ")}>
														{category}
														{[row.subcategory, row.meal]
															.filter(Boolean)
															.map(value => ` · ${value}`)
															.join("")}
													</span>
												</td>
												<td>
													<span className="ledger-cell-text" title={payment}>
														{payment}
													</span>
												</td>
												<td>
													<Badge tone={row.status === "pending" ? "amber" : row.status === "waiting" ? "blue" : "grey"}>{status}</Badge>
												</td>
												<td className="end-col">
													<Button variant="icon" aria-label={`編輯 ${row.name}`} onClick={() => edit(row)}>
														<PencilSimpleIcon size={17} />
													</Button>
												</td>
											</tr>
											{isOpen && (
												<tr className="inline-row">
													<td colSpan={Object.keys(columns).length + 1}>
														<EntryDetail data={data} row={row} edit={() => edit(row)} repay={repay} />
													</td>
												</tr>
											)}
										</Fragment>
									);
								})}
							</tbody>
						</Table>
					</div>
				) : (
					<Empty
						text="找不到符合條件的交易"
						action={
							<Button
								onClick={() => {
									setQuery("");
									setAccountId("");
									setStatus("");
									setCategory("");
									setPayment("");
									setView("all");
									setPage(0);
								}}
							>
								清除篩選
							</Button>
						}
					/>
				)}
				<Pagination
					count={rows.length}
					page={current}
					size={pageSize}
					onSizeChange={size => {
						setPageSize(size);
						setPage(0);
						setOpen("");
					}}
					onChange={index => {
						setPage(index);
						setOpen("");
					}}
				/>
			</section>
			{scoped.some(item => item.row.status === "waiting") && (
				<section className="panel later-panel">
					<div className="panel-title">
						<h2>等待入帳</h2>
						<button type="button" className="text-link" onClick={() => change(setView, "pending")}>
							查看待處理
						</button>
					</div>
					<dl className="amount-list panel-inner">
						{scoped
							.filter(item => item.row.status === "waiting")
							.slice(0, 5)
							.map(({ row, account }) => (
								<div key={row.id}>
									<dt>
										<a className="text-link" href={`#/review?view=waiting&item=${row.id}`}>
											{row.name} · {account}
										</a>
									</dt>
									<dd>{money(row.amount, transactionCurrency(row, accounts))}</dd>
								</div>
							))}
					</dl>
				</section>
			)}
		</>
	);
}
