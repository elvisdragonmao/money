import {
	DownloadSimpleIcon,
	PencilSimpleIcon,
	SortDescendingIcon,
	SortAscendingIcon
} from "@phosphor-icons/react";
import Papa from "papaparse";
import { useState } from "react";
import { kindLabels, money, shortDate, statusLabels, type Transaction, type Workspace } from "@/data/model";
import {
	AccountName,
	AddButton,
	Badge,
	Button,
	Empty,
	Glyph,
	kindIcon,
	PageHead,
	Pagination,
	Search,
	Select
} from "@/ui/components";

const pageSize = 12;
export default function Ledger({
	data,
	edit,
	add
}: {
	data: Workspace;
	edit: (row: Transaction) => void;
	add: () => void;
}) {
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("");
	const [status, setStatus] = useState("");
	const [accountId, setAccountId] = useState(
		new URLSearchParams(location.hash.split("?")[1]).get("account") ?? ""
	);
	const [page, setPage] = useState(0);
	const [reverse, setReverse] = useState(false);
	const [basis, setBasis] = useState("date");
	const { transactions, accounts } = data;
	const findAccount = (id: string) => accounts.find(account => account.id === id);
	const dateOf = (row: Transaction) => (basis === "posted" ? row.posted : row.date);
	const rows = transactions
		.filter(row => {
			const terms = [row.name, row.raw, row.category, row.memo, findAccount(row.account)?.name]
				.filter(Boolean)
				.join(" ")
				.toLowerCase();
			return (
				!row.skip &&
				row.amount > 0 &&
				(!kind || row.kind === kind) &&
				(!accountId || row.account === accountId || row.peer?.account === accountId) &&
				(!status || status === row.status) &&
				terms.includes(query.trim().toLowerCase())
			);
		})
		.toSorted((a, b) => (reverse ? -1 : 1) * (dateOf(b) ?? "").localeCompare(dateOf(a) ?? ""));
	const currentPage = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
	const SortIcon = reverse ? SortAscendingIcon : SortDescendingIcon;
	function download() {
		const csv = Papa.unparse(
			rows.map(row => ({
				交易日: row.date,
				入帳日: row.posted ?? "",
				名稱: row.name,
				原始摘要: row.raw ?? "",
				帳戶: findAccount(row.account)?.name,
				幣別: findAccount(row.account)?.currency,
				金額: row.amount,
				類型: kindLabels[row.kind],
				分類: row.category ?? "",
				狀態: statusLabels[row.status],
				轉入帳戶: row.peer && findAccount(row.peer.account)?.name,
				轉入金額: row.peer?.amount ?? "",
				備註: row.memo ?? ""
			})),
			{ escapeFormulae: true }
		);
		const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = "em-money-交易明細.csv";
		anchor.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	return (
		<>
			<PageHead title="交易明細" description="查詢交易日、入帳日、來源與分類。">
				<Button onClick={download} disabled={!rows.length}>
					<DownloadSimpleIcon size={18} />
					匯出 CSV
				</Button>
				<AddButton onClick={add} />
			</PageHead>
			<section className="panel" aria-label="交易明細清單">
				<div className="ledger-toolbar">
					<Search
						value={query}
						placeholder="搜尋交易…"
						aria-label="搜尋交易"
						onChange={event => {
							setQuery(event.target.value);
							setPage(0);
						}}
					/>
					<Select
						aria-label="交易類型"
						value={kind}
						onChange={event => {
							setKind(event.target.value);
							setPage(0);
						}}
					>
						<option value="">全部類型</option>
						{Object.entries(kindLabels).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</Select>
					<Select
						aria-label="帳戶篩選"
						value={accountId}
						onChange={event => {
							setAccountId(event.target.value);
							setPage(0);
						}}
					>
						<option value="">全部帳戶</option>
						{accounts.map(account => (
							<option key={account.id} value={account.id}>
								{account.name}
							</option>
						))}
					</Select>
					<Select
						aria-label="核對狀態"
						value={status}
						onChange={event => {
							setStatus(event.target.value);
							setPage(0);
						}}
					>
						<option value="">全部狀態</option>
						{Object.entries(statusLabels).map(([key, label]) => (
							<option key={key} value={key}>
								{label}
							</option>
						))}
					</Select>
					<Select
						aria-label="日期口徑"
						value={basis}
						onChange={event => {
							setBasis(event.target.value);
							setPage(0);
						}}
					>
						<option value="date">依交易日</option>
						<option value="posted">依入帳日</option>
					</Select>
				</div>
				{rows.length ? (
					<div className="table-scroll">
						<table className="table data-table ledger-table">
							<thead>
								<tr>
									<th scope="col" aria-sort={reverse ? "ascending" : "descending"}>
										<button
											type="button"
											className="sort-control"
											onClick={() => {
												setReverse(!reverse);
												setPage(0);
											}}
										>
											{basis === "posted" ? "入帳日" : "交易日"}
											<SortIcon size={15} />
										</button>
									</th>
									<th scope="col">交易明細</th>
									<th scope="col">帳戶</th>
									<th scope="col">分類</th>
									<th scope="col" className="numeric-col">
										金額
									</th>
									<th scope="col">狀態</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(row => {
									const account = findAccount(row.account);
									const Icon = kindIcon[row.kind];
									const positive = row.kind === "income" || row.kind === "repayment";
									return (
										<tr key={row.id}>
											<td className="muted tabular">{dateOf(row) ? shortDate(dateOf(row)!) : "—"}</td>
											<td>
												<div className="row-identity">
													<Glyph tone={account?.tone}>
														<Icon size={17} />
													</Glyph>
													<div>
														<span className="row-name">{row.name}</span>
														{(row.raw || row.memo || row.peer) && (
															<span className="row-sub">
																{row.raw ?? row.memo ?? `→ ${findAccount(row.peer!.account)?.name}`}
															</span>
														)}
													</div>
												</div>
											</td>
											<td>
												<AccountName account={account} />
											</td>
											<td>{row.category ?? kindLabels[row.kind]}</td>
											<td className={`numeric-col ${positive ? "positive" : ""}`}>
												{positive ? "+" : row.kind === "transfer" ? "" : "−"}
												{money(row.amount, account?.currency)}
											</td>
											<td>
												<Badge
													tone={
														row.status === "pending" ? "lime" : row.status === "waiting" ? "amber" : "grey"
													}
												>
													{statusLabels[row.status]}
												</Badge>
											</td>
											<td className="end-col">
												<Button variant="icon" aria-label={`編輯 ${row.name}`} onClick={() => edit(row)}>
													<PencilSimpleIcon size={17} />
												</Button>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				) : (
					<Empty
						text="沒有符合條件的交易"
						action={
							<Button
								onClick={() => {
									setQuery("");
									setKind("");
									setAccountId("");
									setStatus("");
									setPage(0);
								}}
							>
								清除篩選
							</Button>
						}
					/>
				)}
				<Pagination count={rows.length} page={currentPage} size={pageSize} onChange={setPage} />
			</section>
		</>
	);
}
