import { CaretDownIcon, CaretRightIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { kindLabels, money, shortDate, type Workspace } from "@/data/model";
import { postingsFor, postingTotals } from "@/features/journal/postings";
import { Badge, Button, Empty, PageHead, Pagination, Search } from "@/ui/components";
import { inRange, PeriodPicker, usePeriod } from "@/ui/Period";
import { exportCsv } from "@/features/ledger/exportCsv";

import { PostingTable } from "@/features/journal/PostingTable";

export default function Journal({ data }: { data: Workspace }) {
	const { period } = usePeriod();
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState(new URLSearchParams(location.hash.split("?")[1]).get("item") ?? "");
	const [page, setPage] = useState(0);
	const rows = data.transactions
		.filter(
			row =>
				inRange(row.date, period) &&
				postingsFor(row, data.accounts).length &&
				[
					row.name,
					row.memo,
					kindLabels[row.kind],
					...postingsFor(row, data.accounts).map(line => line.account)
				]
					.filter(Boolean)
					.join(" ")
					.toLowerCase()
					.includes(query.trim().toLowerCase())
		)
		.toSorted((a, b) => b.date.localeCompare(a.date));
	const pageSize = 20;
	const current = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
	return (
		<>
			<PageHead title="複式分錄">
				<PeriodPicker />
				<Button
					disabled={!rows.length}
					onClick={() =>
						exportCsv(
							"複式分錄",
							rows.flatMap(row =>
								postingsFor(row, data.accounts).map(posting => ({
									日期: row.date,
									摘要: row.name,
									科目: posting.account,
									幣別: posting.currency,
									原幣: posting.amount,
									借方_TWD: posting.side === "debit" ? posting.twd : "",
									貸方_TWD: posting.side === "credit" ? posting.twd : ""
								}))
							)
						)
					}
				>
					<DownloadSimpleIcon size={17} />
					匯出 CSV
				</Button>
			</PageHead>
			<section className="panel">
				<div className="ledger-toolbar">
					<Search
						aria-label="搜尋分錄"
						placeholder="交易名稱或會計科目"
						value={query}
						onChange={event => {
							setQuery(event.target.value);
							setPage(0);
						}}
					/>
				</div>
				{rows.length ? (
					<div className="journal-list">
						{rows.slice(current * pageSize, (current + 1) * pageSize).map(row => {
							const sum = postingTotals(postingsFor(row, data.accounts));
							return (
								<div key={row.id} className="journal-item">
									<button
										type="button"
										aria-expanded={open === row.id}
										onClick={() => setOpen(open === row.id ? "" : row.id)}
									>
										{open === row.id ? <CaretDownIcon size={15} /> : <CaretRightIcon size={15} />}
										<time dateTime={row.date}>{shortDate(row.date)}</time>
										<strong>{row.name}</strong>
										<Badge>{kindLabels[row.kind]}</Badge>
										<span>{money(sum.debit)}</span>
									</button>
									{open === row.id && <PostingTable row={row} data={data} />}
								</div>
							);
						})}
					</div>
				) : (
					<Empty text="沒有符合條件的分錄" />
				)}
				<Pagination count={rows.length} page={current} size={pageSize} onChange={setPage} />
			</section>
		</>
	);
}
