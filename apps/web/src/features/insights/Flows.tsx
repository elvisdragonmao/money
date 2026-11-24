import { ArrowRightIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import {
	kindLabels,
	money,
	outstanding,
	shortDate,
	transactionStatus,
	type Transaction,
	type Workspace
} from "@/data/model";
import { AssetHero } from "@/features/insights/FinancialPanels";
import EntryDetail, { RepaymentHistory } from "@/features/ledger/EntryDetail";
import { Badge, Button, Empty, PageHead, PanelTitle } from "@/ui/components";
import { inRange, PeriodPicker, periodText, usePeriod } from "@/ui/Period";

const filters = { all: "全部", bank: "生活帳戶", saving: "儲蓄", cash: "現金", card: "信用卡" };
export default function Flows({
	data,
	repay,
	hermes,
	edit,
	confirm
}: {
	data: Workspace;
	repay: (row: Transaction) => void;
	hermes: () => void;
	edit: (row: Transaction) => void;
	confirm: (row: Transaction) => void;
}) {
	const { period } = usePeriod();
	const [filter, setFilter] = useState<keyof typeof filters>("all");
	const [selected, setSelected] = useState("");
	const [advanceFilter, setAdvanceFilter] = useState("open");
	const { accounts, transactions } = data;
	const account = (id: string) => accounts.find(item => item.id === id);
	const recent = transactions
		.filter(row => !row.skip && row.amount > 0 && inRange(row.date, period))
		.toSorted((a, b) => b.date.localeCompare(a.date));
	const flows = recent.filter(row => row.peer || ["advance", "repayment", "split"].includes(row.kind));
	const lane = flows.filter(row => {
		const legs = [account(row.account), row.peer && account(row.peer.account)];
		return (
			filter === "all" ||
			legs.some(
				item =>
					item &&
					((filter === "bank" && item.type === "銀行帳戶") ||
						(filter === "saving" &&
							(item.id === "line" || item.currency !== "TWD" || item.type === "投資")) ||
						(filter === "cash" && item.type === "現金") ||
						(filter === "card" && item.type === "信用卡"))
			)
		);
	});
	const current = recent.find(row => row.id === selected) ?? lane[0];
	const advances = transactions
		.filter(row => row.kind === "advance" && row.status === "done")
		.map(row => ({ row, remaining: outstanding(transactions, row) }));
	const visible = advances.filter(item => advanceFilter === "all" || item.remaining);
	return (
		<>
			<PageHead title="資金流向">
				<PeriodPicker />
				<a className="btn control" href="#/ledger?view=pending">
					查看待處理 {recent.filter(row => row.status !== "done").length}
				</a>
				<Button variant="primary" onClick={hermes}>
					＋ Hermes 記一筆
				</Button>
			</PageHead>
			<AssetHero data={data} />
			<div className="flow-inspector-grid">
				<section className="panel">
					<PanelTitle actions={<span className="muted">{periodText(period)}</span>}>帳戶流向</PanelTitle>
					<div className="flow-filters segmented" aria-label="依帳戶篩選">
						{Object.entries(filters).map(([key, label]) => (
							<button
								type="button"
								key={key}
								aria-pressed={filter === key}
								onClick={() => {
									setFilter(key as keyof typeof filters);
									setSelected("");
								}}
							>
								{label}
							</button>
						))}
					</div>
					{lane.length ? (
						<div className="flow-lanes">
							{lane.map(row => {
								const upstream = account(row.account);
								const from = row.kind === "repayment" ? "代墊應收" : upstream?.name;
								const to = row.peer
									? account(row.peer.account)?.name
									: row.kind === "advance"
										? "代墊應收"
										: row.kind === "repayment"
											? upstream?.name
											: (row.counterparty ?? "對方");
								return (
									<button
										type="button"
										key={row.id}
										className="flow-lane"
										aria-pressed={current?.id === row.id}
										aria-controls="flow-inspector"
										onClick={() => setSelected(row.id)}
									>
										<span title={from}>{from}</span>
										<span className="flow-path">
											<strong>{money(row.amount, upstream?.currency)}</strong>
											<i aria-hidden="true" />
											<span>{kindLabels[row.kind]}</span>
										</span>
										<span title={to}>{to}</span>
									</button>
								);
							})}
						</div>
					) : (
						<Empty text="此期間沒有符合的資金移動" />
					)}
				</section>
				<section className="panel" id="flow-inspector">
					<PanelTitle
						actions={
							current && (
								<Badge tone={current.status === "done" ? "green" : "amber"}>
									{transactionStatus(current)}
								</Badge>
							)
						}
					>
						{current?.name ?? "交易明細"}
					</PanelTitle>
					{current ? (
						<EntryDetail
							row={current}
							data={data}
							repay={repay}
							edit={() => edit(current)}
							confirm={
								current.status === "pending" && current.kind === "transfer" && current.peer
									? () => confirm(current)
									: undefined
							}
						/>
					) : (
						<Empty text="選擇交易查看分錄" />
					)}
				</section>
			</div>
			<section className="panel later-panel">
				<PanelTitle
					actions={
						<a className="text-link" href="#/ledger">
							全部交易 <ArrowRightIcon size={15} />
						</a>
					}
				>
					最近交易
				</PanelTitle>
				<div className="table-scroll">
					<table className="table data-table general-table">
						<thead>
							<tr>
								<th scope="col">交易日</th>
								<th scope="col">事件</th>
								<th scope="col">帳戶</th>
								<th scope="col" className="numeric-col">
									金額
								</th>
								<th scope="col">狀態</th>
							</tr>
						</thead>
						<tbody>
							{recent.slice(0, 6).map(row => (
								<tr key={row.id}>
									<td>{shortDate(row.date)}</td>
									<td>
										<button
											className="expand-trigger"
											type="button"
											onClick={() => {
												setSelected(row.id);
												document.getElementById("flow-inspector")?.scrollIntoView({ block: "nearest" });
											}}
										>
											<CaretRightIcon size={13} />
											{row.name}
										</button>
									</td>
									<td>{account(row.account)?.name}</td>
									<td className="numeric-col">{money(row.amount, account(row.account)?.currency)}</td>
									<td>
										<Badge>{transactionStatus(row)}</Badge>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
			<section className="panel later-panel">
				<PanelTitle
					actions={
						<div className="segmented">
							<button
								type="button"
								aria-pressed={advanceFilter === "open"}
								onClick={() => setAdvanceFilter("open")}
							>
								待收回
							</button>
							<button
								type="button"
								aria-pressed={advanceFilter === "all"}
								onClick={() => setAdvanceFilter("all")}
							>
								全部
							</button>
						</div>
					}
				>
					代墊與應收
				</PanelTitle>
				{visible.length ? (
					<div className="table-scroll">
						<table className="table data-table general-table">
							<thead>
								<tr>
									<th scope="col">日期</th>
									<th scope="col">代墊項目</th>
									<th scope="col" className="numeric-col">
										總付款
									</th>
									<th scope="col" className="numeric-col">
										個人自付
									</th>
									<th scope="col" className="numeric-col">
										尚待回收
									</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{visible.map(({ row, remaining }) => {
									const currency = account(row.account)?.currency;
									return (
										<tr key={row.id}>
											<td>{shortDate(row.date)}</td>
											<td>
												<strong>{row.name}</strong>
												<RepaymentHistory advance={row} data={data} />
											</td>
											<td className="numeric-col">{money(row.amount, currency)}</td>
											<td className="numeric-col">{money(row.own ?? 0, currency)}</td>
											<td className="numeric-col">{money(remaining, currency)}</td>
											<td className="end-col">
												{remaining ? (
													<Button onClick={() => repay(row)}>登記回款</Button>
												) : (
													<Badge tone="green">已結清</Badge>
												)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				) : (
					<Empty text="目前沒有待收回記錄" />
				)}
			</section>
		</>
	);
}
