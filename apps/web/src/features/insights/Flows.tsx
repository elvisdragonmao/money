import { Fragment, useEffect, useState } from "react";
import { money, shortDate, type FundFlow, type Transaction, type Workspace } from "@/data/model";
import FlowEditor from "@/features/flows/FlowEditor";
import { flowBalances, flowLabels, flowsFor, linkOf, summarizeFlow } from "@/features/flows/fundFlows";
import { Badge, Button, Empty, PageHead, Search } from "@/ui/components";

const selections = { all: "全部", open: "未完成", done: "已完成" } as const;

function Segment({
	planned,
	actual,
	currency,
	action,
	unconfirmed
}: {
	planned: number;
	actual: number;
	currency: FundFlow["currency"];
	action: string;
	unconfirmed?: boolean;
}) {
	const pending = actual + 0.0001 < planned;
	return (
		<div
			className={`flow-segment ${pending ? (unconfirmed ? "flow-unconfirmed" : "flow-pending") : "flow-paid"}`}
		>
			<strong>{money(pending ? planned : actual, currency)}</strong>
			<span className="flow-arrow" aria-hidden="true" />
			<span>
				{pending
					? actual > 0
						? `已${action} ${money(actual, currency)}`
						: unconfirmed
							? `${action}待核對`
							: `尚未${action}`
					: `已${action}`}
			</span>
			{pending && actual > 0 && (
				<small>
					待{action} {money(planned - actual, currency)}
				</small>
			)}
		</div>
	);
}

export default function Flows({
	data,
	save,
	record,
	confirm
}: {
	data: Workspace;
	save: (flow: FundFlow) => void;
	record: (row: Transaction) => void;
	confirm: (row: Transaction) => void;
}) {
	const target = new URLSearchParams(location.hash.split("?")[1]).get("item") ?? "";
	const [open, setOpen] = useState<string[]>(target ? [target] : []);
	const [selector, setSelector] = useState<keyof typeof selections>("all");
	const [query, setQuery] = useState("");
	const [editor, setEditor] = useState<"new" | FundFlow>();
	const flows = flowsFor(data);
	const balances = flowBalances(data, flows);
	const links = new Map<string, Transaction[]>();
	for (const row of data.transactions) {
		const link = linkOf(row, flows);
		if (link) links.set(link.id, [...(links.get(link.id) ?? []), row]);
	}
	const rows = flows.filter(flow => {
		const { dueIn, dueOut } = summarizeFlow(flow, balances);
		return (
			(selector === "all" || (selector === "open" ? dueIn + dueOut > 0 : dueIn + dueOut === 0)) &&
			(!query ||
				[flow.id, flow.name, flow.from, flow.via, flow.to, flowLabels[flow.kind]]
					.join(" ")
					.toLowerCase()
					.includes(query.trim().toLowerCase()))
		);
	});
	useEffect(() => {
		if (target) document.getElementById(target)?.scrollIntoView({ block: "nearest" });
	}, [target]);
	return (
		<>
			<PageHead title="資金流向">
				<Button variant="primary" onClick={() => setEditor("new")}>
					新增資金流
				</Button>
			</PageHead>
			<section className="panel" aria-label="資金流向清單">
				<div className="ledger-toolbar flow-toolbar">
					<div className="tabs tabs-box" aria-label="完成狀態">
						{Object.entries(selections).map(([key, label]) => (
							<button
								type="button"
								key={key}
								className={`tab ${selector === key ? "tab-active" : ""}`}
								aria-pressed={selector === key}
								onClick={() => setSelector(key as keyof typeof selections)}
							>
								{label}
							</button>
						))}
					</div>
					<Search
						aria-label="搜尋流向"
						placeholder="事項、對象或流向 ID"
						value={query}
						onChange={event => setQuery(event.target.value)}
					/>
				</div>
				{rows.length ? (
					<div className="table-scroll">
						<table className="table data-table flow-table" role="table">
							<thead>
								<tr>
									<th scope="col">事項</th>
									<th scope="col">資金流向</th>
									<th scope="col" className="end-col">
										操作
									</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(flow => {
									const { paid, dueIn, dueOut } = summarizeFlow(flow, balances);
									const checked = open.includes(flow.id);
									const related = links.get(flow.id) ?? [];
									const pending = (side: "receive" | "purchase") =>
										related.some(row => row.status === "pending" && linkOf(row, flows)?.side === side);
									const pendingPair =
										flow.kind === "transfer"
											? related.find(row => row.status === "pending" && row.peer)
											: undefined;
									const transfer = flow.kind === "transfer";
									const third = !!flow.via;
									const targetCurrency = flow.targetCurrency ?? flow.currency;
									return (
										<Fragment key={flow.id}>
											<tr
												className={`fund-row ${target === flow.id ? "fund-target" : ""}`}
												id={flow.id}
												role="row"
											>
												<td className="fund-name" role="cell">
													<button
														type="button"
														className="expand-trigger"
														aria-expanded={checked}
														aria-controls={`detail-${flow.id}`}
														onClick={() =>
															setOpen(ids =>
																ids.includes(flow.id) ? ids.filter(id => id !== flow.id) : [...ids, flow.id]
															)
														}
													>
														<span aria-hidden="true">{checked ? "▾" : "▸"}</span>
														<strong>{flow.name}</strong>
													</button>
													<div className="fund-meta">
														<code>{flow.id}</code>
														<span>{flowLabels[flow.kind]}</span>
													</div>
												</td>
												<td className="fund-path-cell" role="cell">
													<div className={`fund-path ${third ? "fund-path-three" : "fund-path-two"}`}>
														<strong className="fund-party">{flow.from}</strong>
														{transfer ? (
															<div
																className={`flow-segment ${dueIn + dueOut > 0 ? "flow-pending" : "flow-paid"}`}
															>
																<strong>
																	{flow.currency === targetCurrency
																		? money(flow.expectedOut, flow.currency)
																		: `${money(flow.expectedOut, flow.currency)} / ${money(flow.expectedIn, targetCurrency)}`}
																</strong>
																<span className="flow-arrow" aria-hidden="true" />
																<span>
																	{dueIn + dueOut === 0
																		? "已完成"
																		: dueIn > 0 && dueOut > 0
																			? "尚未配對"
																			: dueOut > 0
																				? "待補轉出"
																				: "待補轉入"}
																</span>
															</div>
														) : (
															<Segment
																planned={flow.expectedIn}
																actual={paid.receive}
																currency={flow.currency}
																action={flow.kind === "payable" ? "還款" : "收款"}
																unconfirmed={pending("receive")}
															/>
														)}
														{third && (
															<>
																<strong className="fund-party">{flow.via}</strong>
																<Segment
																	planned={flow.expectedOut}
																	actual={flow.kind === "payable" ? (flow.externalPaid ?? 0) : paid.purchase}
																	currency={flow.currency}
																	action="付款"
																	unconfirmed={pending("purchase")}
																/>
															</>
														)}
														<strong className="fund-party">{flow.to}</strong>
													</div>
												</td>
												<td className="fund-action end-col" role="cell">
													<Button
														variant="quiet"
														aria-label={`編輯 ${flow.name}`}
														onClick={() => setEditor(flow)}
													>
														編輯
													</Button>
												</td>
											</tr>
											{checked && (
												<tr className="inline-row fund-detail" id={`detail-${flow.id}`}>
													<td colSpan={3}>
														<div className="panel-inner">
															<div className="fund-detail-title">
																<h3>關聯交易</h3>
																{pendingPair && (
																	<Button onClick={() => confirm(pendingPair)}>確認本人互轉</Button>
																)}
															</div>
															{related.length ? (
																<dl className="amount-list">
																	{related.map(row => {
																		const side = linkOf(row, flows)?.side;
																		const label =
																			side === "out"
																				? "轉出"
																				: side === "in"
																					? "轉入"
																					: side === "pair"
																						? "轉出及轉入"
																						: side === "purchase"
																							? "付款"
																							: flow.kind === "payable"
																								? "還款"
																								: "收款";
																		return (
																			<div key={row.id}>
																				<dt>
																					<a href={`#/ledger?item=${row.id}`} className="text-link">
																						{shortDate(row.date)} · {row.name}
																					</a>{" "}
																					· {label}{" "}
																					{row.status !== "done" && <Badge tone="amber">待核對</Badge>}
																				</dt>
																				<dd>
																					{money(
																						row.amount,
																						data.accounts.find(account => account.id === row.account)
																							?.currency
																					)}{" "}
																					<Button variant="quiet" onClick={() => record(row)}>
																						編輯交易
																					</Button>
																				</dd>
																			</div>
																		);
																	})}
																</dl>
															) : (
																<p className="muted">尚無關聯交易</p>
															)}
														</div>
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
					<Empty text="沒有符合條件的資金流向" />
				)}
			</section>
			{editor && (
				<FlowEditor
					data={data}
					initial={editor === "new" ? undefined : editor}
					close={() => setEditor(undefined)}
					save={flow => {
						save(flow);
						setEditor(undefined);
					}}
				/>
			)}
		</>
	);
}
