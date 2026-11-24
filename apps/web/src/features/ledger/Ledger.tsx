import { flowsFor, linkOf } from "@/features/flows/fundFlows";
import {
	CaretDownIcon,
	CaretRightIcon,
	DownloadSimpleIcon,
	PencilSimpleIcon,
	SortAscendingIcon,
	SortDescendingIcon
} from "@phosphor-icons/react";
import { Fragment, useEffect, useState } from "react";
import {
	getPayment,
	isFlowTransfer,
	kindLabels,
	money,
	shortDate,
	transactionStatus,
	type Transaction,
	type Workspace
} from "@/data/model";
import EntryDetail from "@/features/ledger/EntryDetail";
import { exportCsv } from "@/features/ledger/exportCsv";
import {
	AddButton,
	Badge,
	Button,
	Empty,
	Field,
	PageHead,
	Pagination,
	Search,
	Select
} from "@/ui/components";
import { inRange, PeriodPicker, preset, usePeriod } from "@/ui/Period";

const pageSize = 25;
const columns = {
	date: "交易日",
	name: "交易",
	amount: "金額",
	account: "扣款帳戶",
	category: "分類",
	payment: "結帳",
	status: "狀態"
};
type Column = keyof typeof columns;
const views = { all: "全部", pending: "待處理", expense: "個人支出", movement: "資金移動", income: "收入" };
const statuses = ["已入帳", "待入帳", "待核對", "等待明細", "已配對"];
export default function Ledger({
	data,
	edit,
	add,

	repay
}: {
	data: Workspace;
	edit: (row: Transaction) => void;
	add: () => void;

	repay: (row: Transaction) => void;
}) {
	const params = new URLSearchParams(location.hash.split("?")[1]);
	const { period, setPeriod } = usePeriod();
	const [linked, setLinked] = useState(params.get("item") ?? "");
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("");
	const [category, setCategory] = useState("");
	const [payment, setPayment] = useState("");
	const [status, setStatus] = useState("");
	const [accountId, setAccountId] = useState(params.get("account") ?? "");
	const [view, setView] = useState(params.get("view") ?? "all");
	const [open, setOpen] = useState(params.get("item") ?? "");
	const [page, setPage] = useState(0);
	const [sort, setSort] = useState<{ key: Column; asc: boolean }>({ key: "date", asc: false });
	const [basis, setBasis] = useState("date");
	const { transactions, accounts } = data;
	const flows = flowsFor(data);
	const findAccount = (id: string) => accounts.find(account => account.id === id);
	const dateOf = (row: Transaction) => (basis === "posted" ? row.posted : row.date);
	const scoped = transactions
		.filter(row => !row.skip && row.amount > 0 && !!dateOf(row) && inRange(dateOf(row)!, period))
		.map(row => ({
			row,
			payment: getPayment(row, accounts, data.rules).channel,
			status: transactionStatus(row),
			category: isFlowTransfer(row) ? "本人互轉" : (row.category ?? kindLabels[row.kind]),
			account: findAccount(row.account)?.name ?? "—"
		}));
	const values = <T extends string>(rows: T[]) =>
		[...new Set(rows)].sort((a, b) => a.localeCompare(b, "zh-TW"));
	const rows = scoped
		.filter(item => {
			const { row } = item;
			const terms = [row.name, row.raw, row.meal, row.memo, item.category, item.account, item.payment]
				.filter(Boolean)
				.join(" ")
				.toLowerCase();
			const matchesView =
				view === "all" ||
				(view === "pending" && row.status !== "done") ||
				(view === "expense" && (row.kind === "expense" || row.kind === "split") && !isFlowTransfer(row)) ||
				(view === "income" && row.kind === "income" && !isFlowTransfer(row)) ||
				(view === "movement" && (isFlowTransfer(row) || !["income", "expense"].includes(row.kind)));
			return (
				matchesView &&
				(!kind ||
					(kind === "transfer"
						? row.kind === kind || isFlowTransfer(row)
						: row.kind === kind && !isFlowTransfer(row))) &&
				(!accountId || row.account === accountId || row.peer?.account === accountId) &&
				(!status || status === item.status) &&
				(!category || item.category === category) &&
				(!payment || item.payment === payment) &&
				terms.includes(query.trim().toLowerCase())
			);
		})
		.toSorted((a, b) => {
			const value = (item: typeof a) =>
				sort.key === "date"
					? `${dateOf(item.row)}${item.row.time ?? ""}`
					: sort.key === "name"
						? item.row.name
						: sort.key === "amount"
							? item.row.amount
							: item[sort.key];
			const left = value(a);
			const right = value(b);
			const result =
				typeof left === "number" ? left - Number(right) : left.localeCompare(String(right), "zh-TW");
			return sort.asc ? result : -result;
		});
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
			rows.map(({ row, account, payment, status, category }) => ({
				交易日: row.date,
				入帳日: row.posted,
				名稱: row.name,
				原始摘要: row.raw,
				扣款帳戶: account,
				幣別: findAccount(row.account)?.currency,
				金額: row.amount,
				類型: isFlowTransfer(row) ? "本人互轉" : kindLabels[row.kind],
				流向_ID: linkOf(row, flows)?.id,
				分類: category,
				結帳方式: payment,
				狀態: status,
				轉入帳戶: row.peer && findAccount(row.peer.account)?.name,
				轉入金額: row.peer?.amount,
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

				<AddButton onClick={add} />
			</PageHead>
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
						<Search
							value={query}
							placeholder="店名、帳戶或原始備註"
							onChange={event => change(setQuery, event.target.value)}
						/>
					</Field>
					<Field label="扣款帳戶">
						<Select value={accountId} onChange={event => change(setAccountId, event.target.value)}>
							<option value="">全部</option>
							{accounts.map(account => (
								<option key={account.id} value={account.id}>
									{account.name}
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
					<Field label="交易類型">
						<Select value={kind} onChange={event => change(setKind, event.target.value)}>
							<option value="">全部</option>
							{Object.entries(kindLabels).map(([key, label]) => (
								<option key={key} value={key}>
									{label}
								</option>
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
						<table className="table data-table ledger-table">
							<thead>
								<tr>
									{(Object.entries(columns) as [Column, string][]).map(([key, label]) => (
										<th
											key={key}
											scope="col"
											aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : undefined}
											className={key === "amount" ? "numeric-col" : ""}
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
								{rows
									.slice(current * pageSize, (current + 1) * pageSize)
									.map(({ row, category, account, payment, status }) => {
										const isOpen = open === row.id;
										const link = linkOf(row, flows);
										const income = row.kind === "income" || row.kind === "repayment";
										return (
											<Fragment key={row.id}>
												<tr>
													<td className="muted tabular">{shortDate(dateOf(row)!)}</td>
													<td>
														<button
															type="button"
															className="expand-trigger"
															aria-expanded={isOpen}
															onClick={() => setOpen(isOpen ? "" : row.id)}
														>
															{isOpen ? <CaretDownIcon size={14} /> : <CaretRightIcon size={14} />}
															<span className="row-name">{row.name}</span>
														</button>
														{link && (
															<a
																className="flow-id-link"
																href={`#/flows?item=${encodeURIComponent(link.id)}`}
															>
																{link.id}
															</a>
														)}
													</td>
													<td className={`numeric-col ${income ? "positive" : ""}`}>
														{income ? "+" : row.kind === "transfer" ? "" : "−"}
														{money(row.amount, findAccount(row.account)?.currency)}
													</td>
													<td>{account}</td>
													<td>
														{category}
														{row.meal && ` · ${row.meal}`}
													</td>
													<td>{payment}</td>
													<td>
														<Badge
															tone={
																row.status === "pending"
																	? "amber"
																	: row.status === "waiting"
																		? "blue"
																		: "grey"
															}
														>
															{status}
														</Badge>
													</td>
													<td className="end-col">
														<Button variant="icon" aria-label={`編輯 ${row.name}`} onClick={() => edit(row)}>
															<PencilSimpleIcon size={17} />
														</Button>
													</td>
												</tr>
												{isOpen && (
													<tr className="inline-row">
														<td colSpan={8}>
															<EntryDetail data={data} row={row} edit={() => edit(row)} repay={repay} />
														</td>
													</tr>
												)}
											</Fragment>
										);
									})}
							</tbody>
						</table>
					</div>
				) : (
					<Empty
						text="找不到符合條件的交易"
						action={
							<Button
								onClick={() => {
									setQuery("");
									setKind("");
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
									<dd>{money(row.amount, findAccount(row.account)?.currency)}</dd>
								</div>
							))}
					</dl>
				</section>
			)}
		</>
	);
}
