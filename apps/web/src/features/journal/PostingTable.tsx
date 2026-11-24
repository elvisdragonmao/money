import { money, numeric, type Transaction, type Workspace } from "@/data/model";
import { postingsFor, postingTotals } from "@/features/journal/postings";
import { Badge } from "@/ui/components";

const postingMoney = (amount: number) => `NT$ ${numeric(amount)}`;

export function PostingTable({ row, data }: { row: Transaction; data: Workspace }) {
	const postings = postingsFor(row, data.accounts);
	if (!postings.length) return null;
	const totals = postingTotals(postings);
	return (
		<div className="posting-detail">
			<div className="posting-title">
				<strong>複式分錄</strong>
				<Badge tone={totals.difference ? "amber" : "green"}>
					{totals.difference ? "借貸不平" : "借貸平衡"}
				</Badge>
			</div>
			<div className="table-scroll">
				<table className="table data-table posting-table">
					<thead>
						<tr>
							<th scope="col">會計科目</th>
							<th scope="col" className="numeric-col">
								借方（TWD）
							</th>
							<th scope="col" className="numeric-col">
								貸方（TWD）
							</th>
						</tr>
					</thead>
					<tbody>
						{postings.map((posting, index) => (
							<tr key={index}>
								<td>
									{posting.account}
									{posting.currency !== "TWD" && (
										<span className="row-sub">{money(posting.amount, posting.currency)}</span>
									)}
								</td>
								<td className="numeric-col">{posting.side === "debit" ? postingMoney(posting.twd) : "—"}</td>
								<td className="numeric-col">{posting.side === "credit" ? postingMoney(posting.twd) : "—"}</td>
							</tr>
						))}
					</tbody>
					<tfoot>
						<tr>
							<th scope="row">合計</th>
							<th className="numeric-col">{postingMoney(totals.debit)}</th>
							<th className="numeric-col">{postingMoney(totals.credit)}</th>
						</tr>
					</tfoot>
				</table>
			</div>
		</div>
	);
}
