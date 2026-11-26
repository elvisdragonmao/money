import { useState } from "react";
import type { InvestmentSnapshot } from "@em-money/core/investments";
import { money, type Account } from "@em-money/core/model";
import { Button, Pagination } from "@/ui/components";

const shares = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 6 });
const stamp = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "short", timeStyle: "medium" });

export default function InvestmentDetail({ snapshot, account }: { snapshot: InvestmentSnapshot; account: Account }) {
	const [closed, setClosed] = useState(false);
	const [page, setPage] = useState(0);
	const exited = (status: string, quantity: number) => status === "CLOSED" || (status.startsWith("RESOLVED") && quantity === 0);
	const active = snapshot.positions.filter(position => !exited(position.status, position.quantity));
	const completed = snapshot.positions.filter(position => exited(position.status, position.quantity));
	const rows = closed ? completed : active;
	const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1));
	return (
		<section className="w-[calc(100cqw-2rem)] max-w-full space-y-5 whitespace-normal px-2 py-4" aria-label={`${account.name}投資明細`}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<strong>{account.name}</strong>
				<a className="btn control control-quiet" href={`#/ledger?account=${encodeURIComponent(account.id)}&range=all`}>
					完整交易紀錄
				</a>
			</div>
			<dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
				{[
					["錢包餘額", snapshot.cash],
					["持倉市值", snapshot.holdingsValue],
					["未實現損益", snapshot.unrealizedPnl],
					["已實現交易損益", snapshot.realizedPnl],
					["累計持倉收益", snapshot.yieldIncome]
				].map(([label, amount]) => (
					<div key={String(label)}>
						<dt className="text-base-content/70">{label}</dt>
						<dd className="mt-1 font-semibold tabular-nums">{typeof amount === "number" ? money(amount, account.currency) : "—"}</dd>
					</div>
				))}
			</dl>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="segmented" role="group" aria-label="持倉狀態">
					<Button
						aria-pressed={!closed}
						onClick={() => {
							setClosed(false);
							setPage(0);
						}}
					>
						持有中 {active.length}
					</Button>
					<Button
						aria-pressed={closed}
						onClick={() => {
							setClosed(true);
							setPage(0);
						}}
					>
						已平倉 {completed.length}
					</Button>
				</div>
				<time dateTime={snapshot.at}>資產更新 {stamp.format(new Date(snapshot.at))}</time>
			</div>
			{rows.length ? (
				<>
					<div className="overflow-x-auto" role="region" aria-label="投資持倉" tabIndex={0}>
						<table className="table data-table general-table">
							<caption className="pb-2 text-left">持倉金額（{account.currency}）</caption>
							<thead>
								<tr>
									<th scope="col">市場</th>
									<th scope="col">結果</th>
									<th scope="col" className="numeric-col">
										數量
									</th>
									<th scope="col" className="numeric-col">
										單價
									</th>
									<th scope="col" className="numeric-col">
										市值
									</th>
									<th scope="col" className="numeric-col">
										成本
									</th>
									<th scope="col" className="numeric-col">
										{closed ? "已實現損益" : "未實現損益"}
									</th>
									<th scope="col">狀態</th>
								</tr>
							</thead>
							<tbody>
								{rows.slice(current * 20, (current + 1) * 20).map(position => (
									<tr key={`${position.id}-${position.status}`}>
										<td className="min-w-64 whitespace-normal">{position.title}</td>
										<td>{position.outcome}</td>
										<td className="numeric-col">{shares.format(position.quantity)}</td>
										<td className="numeric-col">{shares.format(position.price)}</td>
										<td className="numeric-col">
											{shares.format(position.value)}
											{position.valuation === "cost" && "（按成本）"}
										</td>
										<td className="numeric-col">{shares.format(position.cost)}</td>
										<td className="numeric-col">{shares.format(closed ? position.realizedPnl : position.unrealizedPnl)}</td>
										<td className="whitespace-nowrap">{closed ? "已平倉" : position.redeemable ? (position.value > 0 ? "待領回" : "已結算") : "持有中"}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<Pagination count={rows.length} page={current} size={20} onChange={setPage} />
				</>
			) : (
				<p className="py-4 text-base-content/70">{closed ? "沒有已平倉紀錄" : "目前沒有持倉"}</p>
			)}
			{snapshot.pnlAt && <p className="text-base-content/70">累計已實現損益與收益截至 {stamp.format(new Date(snapshot.pnlAt))}</p>}
		</section>
	);
}
