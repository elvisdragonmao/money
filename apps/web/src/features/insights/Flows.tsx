import { transferConfirmationRows } from "@em-money/core/transferConfirmation";
import { flowCode } from "@em-money/core/flowNumbers";
import { Fragment, useEffect, useState } from "react";
import { money, transactionCurrency, shortDate, type FundFlow, type Transaction, type Workspace } from "@em-money/core/model";
import FlowEditor from "@/features/flows/FlowEditor";
import { flowBalances, flowLabels, flowsFor, linkOf, summarizeFlow } from "@em-money/core/fundFlows";
import { Badge, Button, Empty, PageHead, Search, onRowToggle, Table, Tabs, Tab } from "@/ui/components";

const selections = { all: "全部", open: "未完成", done: "已完成" } as const;
/** Flow kinds grouped the way they are looked for: moving one's own money, covering for others, and buying to sell. */
const kindGroups = {
	all: { label: "全部類型", kinds: [] as FundFlow["kind"][] },
	transfer: { label: "本人互轉", kinds: ["transfer"] as FundFlow["kind"][] },
	advance: { label: "代墊", kinds: ["advance", "payable"] as FundFlow["kind"][] },
	trade: { label: "買賣", kinds: ["resale", "prefunded", "receivable"] as FundFlow["kind"][] }
};
type KindGroup = keyof typeof kindGroups;
const inGroup = (flow: FundFlow, group: KindGroup) => group === "all" || kindGroups[group].kinds.includes(flow.kind);

function Segment({ planned, actual, currency, action, unconfirmed }: { planned: number; actual: number; currency: FundFlow["currency"]; action: string; unconfirmed?: boolean }) {
	const pending = actual + 0.0001 < planned;
	return (
		<div className={`flow-segment ${pending ? (unconfirmed ? "flow-unconfirmed" : "flow-pending") : "flow-paid"}`}>
			<strong>{money(pending ? planned : actual, currency)}</strong>
			<span className="flow-arrow" aria-hidden="true" />
			<span>{pending ? (actual > 0 ? `已${action} ${money(actual, currency)}` : unconfirmed ? `${action}待核對` : `尚未${action}`) : `已${action}`}</span>
			{pending && actual > 0 && (
				<small>
					待{action} {money(planned - actual, currency)}
				</small>
			)}
		</div>
	);
}

export default function Flows({ data, save, record, confirm }: { data: Workspace; save: (flow: FundFlow) => void; record: (row: Transaction) => void; confirm: (id: string) => void }) {
	const flows = flowsFor(data);
	const requested = new URLSearchParams(location.hash.split("?")[1]).get("item") ?? "";
	const target = flows.find(flow => flow.id === requested || flowCode(flow) === requested)?.id ?? requested;
	const [open, setOpen] = useState<string[]>(target ? [target] : []);
	const [selector, setSelector] = useState<keyof typeof selections>("all");
	const [kind, setKind] = useState<KindGroup>("all");
	const [query, setQuery] = useState("");
	const [editor, setEditor] = useState<"new" | FundFlow>();
	const balances = flowBalances(data, flows);
	const links = new Map<string, Transaction[]>();
	for (const row of data.transactions) {
		const link = linkOf(row, flows);
		if (link) links.set(link.id, [...(links.get(link.id) ?? []), row]);
	}
	const rows = flows.filter(flow => {
		const { dueIn, dueOut } = summarizeFlow(flow, balances);
		return (
			inGroup(flow, kind) &&
			(selector === "all" || (selector === "open" ? dueIn + dueOut > 0 : dueIn + dueOut === 0)) &&
			(!query || [flowCode(flow), flow.id, flow.name, flow.from, flow.via, flow.to, flowLabels[flow.kind]].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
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
					<Tabs aria-label="完成狀態">
						{Object.entries(selections).map(([key, label]) => (
							<Tab key={key} active={selector === key} onClick={() => setSelector(key as keyof typeof selections)}>
								{label}
							</Tab>
						))}
					</Tabs>
					<Tabs aria-label="流向類型">
						{Object.entries(kindGroups).map(([key, group]) => (
							<Tab key={key} active={kind === key} onClick={() => setKind(key as KindGroup)}>
								{group.label}
								<span className="tab-count">{flows.filter(flow => inGroup(flow, key as KindGroup)).length}</span>
							</Tab>
						))}
					</Tabs>
					<Search aria-label="搜尋流向" placeholder="事項、對象或流向 ID" value={query} onChange={event => setQuery(event.target.value)} />
				</div>
				{rows.length ? (
					<div className="table-scroll">
						<Table className="flow-table" role="table">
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
									const toggle = () => setOpen(ids => (ids.includes(flow.id) ? ids.filter(id => id !== flow.id) : [...ids, flow.id]));
									const related = links.get(flow.id) ?? [];
									const pending = (side: "receive" | "purchase") => related.some(row => row.status === "pending" && linkOf(row, flows)?.side === side);
									const pendingRows = transferConfirmationRows(data, flow.id);
									const transfer = flow.kind === "transfer";
									const third = !!flow.via;
									const targetCurrency = flow.targetCurrency ?? flow.currency;
									return (
										<Fragment key={flow.id}>
											<tr className={`fund-row clickable-row ${target === flow.id ? "fund-target" : ""}`} id={flow.id} role="row" onClick={event => onRowToggle(event, toggle)}>
												<td className="fund-name" role="cell">
													<button type="button" className="expand-trigger" aria-expanded={checked} aria-controls={`detail-${flow.id}`} onClick={toggle}>
														<span aria-hidden="true">{checked ? "▾" : "▸"}</span>
														<strong>{flow.name}</strong>
													</button>
													<div className="fund-meta">
														<code>{flowCode(flow)}</code>
														<span>{flowLabels[flow.kind]}</span>
														{flow.kind === "resale" && <span>預計價差 {money(flow.expectedIn - flow.expectedOut, flow.currency)}</span>}
													</div>
												</td>
												<td className="fund-path-cell" role="cell">
													<div className={`fund-path ${third ? "fund-path-three" : "fund-path-two"}`}>
														<strong className="fund-party">{flow.from}</strong>
														{transfer ? (
															<div className={`flow-segment ${dueIn + dueOut > 0 ? "flow-pending" : "flow-paid"}`}>
																<strong>
																	{flow.currency === targetCurrency ? money(flow.expectedOut, flow.currency) : `${money(flow.expectedOut, flow.currency)} / ${money(flow.expectedIn, targetCurrency)}`}
																</strong>
																<span className="flow-arrow" aria-hidden="true" />
																<span>{dueIn + dueOut === 0 ? "已完成" : pendingRows.length ? "待核對" : dueIn > 0 && dueOut > 0 ? "尚未配對" : dueOut > 0 ? "待補轉出" : "待補轉入"}</span>
															</div>
														) : (
															<Segment planned={flow.expectedIn} actual={paid.receive} currency={flow.currency} action={flow.kind === "payable" ? "還款" : "收款"} unconfirmed={pending("receive")} />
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
													{pendingRows.length > 0 && <Button onClick={() => confirm(flow.id)}>{pendingRows.length === 2 ? "同時核對兩筆" : "核對關聯交易"}</Button>}
													<Button variant="quiet" aria-label={`編輯 ${flow.name}`} onClick={() => setEditor(flow)}>
														編輯
													</Button>
												</td>
											</tr>
											{checked && (
												<tr className="inline-row fund-detail" id={`detail-${flow.id}`}>
													<td colSpan={3}>
														<div className="panel-inner">
															<div className="fund-detail-title flex-wrap gap-2">
																<h3 className="shrink-0">關聯交易</h3>
																{flow.kind === "resale" && (
																	<span>
																		已收 {money(paid.receive, flow.currency)} · 已付成本 {money(paid.purchase, flow.currency)} · 收付差額 {money(paid.receive - paid.purchase, flow.currency)}
																	</span>
																)}
															</div>
															{flow.matchReason && <p className="muted">{flow.matchReason}</p>}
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
																							? row.externalCurrency
																								? "他人代墊"
																								: "付款"
																							: flow.kind === "payable"
																								? "還款"
																								: "收款";
																		return (
																			<div key={row.id}>
																				<dt>
																					<a href={`#/ledger?item=${row.id}`} className="text-link">
																						{shortDate(row.date)} · {row.name}
																					</a>{" "}
																					· {label} {row.status !== "done" && <Badge tone="amber">待核對</Badge>}
																				</dt>
																				<dd>
																					{money(row.amount, transactionCurrency(row, data.accounts))}{" "}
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
						</Table>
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
