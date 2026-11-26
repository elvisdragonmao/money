import { subcategories } from "@em-money/core/categories";
import { type FormEvent, useState } from "react";
import { categories, type Category, getPayment, matchKeyword, normalizeKeyword, paymentRules, type Rule, type Workspace } from "@em-money/core/model";
import { Badge, Button, Field, PanelTitle, Select } from "@/ui/components";

const groups = { merchant: "商家辨識", payment: "結帳方式" } as const;
type Group = keyof typeof groups;

export default function RuleBook({ data, save, reapply, canReapply }: { data: Workspace; save: (rules: Rule[]) => void; reapply: () => void; canReapply: boolean }) {
	const [kind, setKind] = useState<Group>("merchant");
	const [editCategories, setEditCategories] = useState<Record<string, Category>>({});
	const [editing, setEditing] = useState<string>();
	const [confirm, setConfirm] = useState<string>();
	const [error, setError] = useState<{ id: string; message: string }>();
	const [result, setResult] = useState<{
		merchant: string;
		category: string;
		payment: string;
		source: string;
	}>();
	function store(event: FormEvent<HTMLFormElement>, initial?: Rule) {
		event.preventDefault();
		const id = initial?.id ?? "new";
		const fields = new FormData(event.currentTarget);
		const keyword = String(fields.get("keyword") ?? "").trim();
		const name = String(fields.get("name") ?? "").trim();
		if (
			!keyword ||
			(kind === "payment" && !name) ||
			data.rules.some(rule => rule.id !== initial?.id && (rule.kind ?? "merchant") === kind && normalizeKeyword(rule.keyword) === normalizeKeyword(keyword))
		) {
			setError({ id, message: "關鍵字不可留空或重複，結帳方式需填寫名稱。" });
			return;
		}
		const rule: Rule = {
			id: initial?.id ?? crypto.randomUUID(),
			kind,
			keyword,
			name,
			category: (fields.get("category") as Category) || "其他",
			subcategory: String(fields.get("subcategory") ?? "") || undefined,
			applySubcategory: !!fields.get("subcategory"),
			meal: undefined
		};
		save(initial ? data.rules.map(item => (item.id === rule.id ? rule : item)) : [...data.rules, rule]);
		if (!initial) {
			event.currentTarget.reset();
			setEditCategories(current => {
				const next = { ...current };
				delete next.new;
				return next;
			});
		}
		setEditing(undefined);
		setError(undefined);
	}
	function test(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const raw = String(form.get("memo"));
		const account = String(form.get("account"));
		const match = matchKeyword(raw, data.rules, "merchant");
		const { channel, source } = getPayment({ id: "", date: "", status: "pending", kind: "expense", amount: 0, account, raw, name: raw }, data.accounts, data.rules);
		setResult({
			merchant: match ? match.name || raw : "未找到商家",
			category: match?.category ?? "未分類",
			payment: channel,
			source
		});
	}
	const rows = data.rules.filter(rule => (rule.kind ?? "merchant") === kind);
	return (
		<section className="panel later-panel" id="recognition-rules">
			<PanelTitle
				actions={
					<div className="flex flex-wrap items-center justify-end gap-2">
						<Button
							title={!canReapply ? "請先儲存或取消交易編輯" : editing ? "請先更新或取消規則編輯" : "以已儲存規則重新辨識所有日期的未核對交易"}
							onClick={reapply}
							disabled={!canReapply || !!editing || !data.rules.length || !data.transactions.some(row => row.status === "pending")}
						>
							重新辨識未核對交易
						</Button>
						<div className="tabs tabs-box" aria-label="規則類型">
							{(Object.entries(groups) as [Group, string][]).map(([key, label]) => (
								<button
									className={`tab ${key === kind ? "tab-active" : ""}`}
									type="button"
									key={key}
									aria-pressed={kind === key}
									onClick={() => {
										setKind(key);
										setEditing(undefined);
										setConfirm(undefined);
										setError(undefined);
									}}
								>
									{label}
								</button>
							))}
						</div>
					</div>
				}
			>
				關鍵字辨識規則
			</PanelTitle>
			<div className="overflow-x-auto">
				<table className="table data-table recognition-table">
					<thead>
						<tr>
							<th scope="col">備註包含</th>
							<th scope="col">辨識結果</th>
							<th scope="col">分類</th>
							<th scope="col">子分類</th>
							<th scope="col" className="end-col">
								操作
							</th>
						</tr>
					</thead>
					<tbody key={kind}>
						{[undefined, ...rows].map(rule => {
							const id = rule?.id ?? "new";
							const active = !rule || editing === rule.id;
							const form = `recognition-${id}`;
							return (
								<tr key={id} className={!rule ? "rule-new" : undefined}>
									<td>
										{active ? (
											<input form={form} name="keyword" aria-label="備註包含" className="input field-control" required maxLength={75} defaultValue={rule?.keyword} />
										) : (
											<code>{rule.keyword}</code>
										)}
									</td>
									<td>
										{active ? (
											<input
												form={form}
												name="name"
												aria-label="辨識結果"
												className="input field-control"
												required={kind === "payment"}
												placeholder={kind === "merchant" ? "留空保留原名稱" : ""}
												maxLength={60}
												defaultValue={rule?.name}
											/>
										) : (
											rule.name || "保留原名稱"
										)}
									</td>
									<td>
										{kind === "payment" ? (
											"—"
										) : active ? (
											<Select
												form={form}
												name="category"
												aria-label="分類"
												defaultValue={rule?.category ?? "其他"}
												onChange={event => setEditCategories(current => ({ ...current, [rule?.id ?? "new"]: event.target.value as Category }))}
											>
												{categories.map(item => (
													<option key={item}>{item}</option>
												))}
											</Select>
										) : (
											rule.category
										)}
									</td>
									<td>
										{kind === "payment" ? (
											"—"
										) : active ? (
											<Select
												form={form}
												name="subcategory"
												aria-label="子分類"
												key={editCategories[rule?.id ?? "new"] ?? rule?.category ?? "其他"}
												defaultValue={rule?.category === "餐飲" && !rule.applySubcategory ? "" : (rule?.subcategory ?? rule?.meal ?? "")}
											>
												<option value="">{(editCategories[rule?.id ?? "new"] ?? rule?.category) === "餐飲" ? "依每筆交易判斷" : "未指定"}</option>
												{(subcategories[editCategories[rule?.id ?? "new"] ?? rule?.category ?? "其他"] ?? []).map(item => (
													<option key={item}>{item}</option>
												))}
											</Select>
										) : rule.category === "餐飲" && !rule.applySubcategory ? (
											"依每筆交易判斷"
										) : (
											(rule.subcategory ?? "—")
										)}
									</td>
									<td className="end-col">
										{active ? (
											<form id={form} className="inline-actions" onSubmit={event => store(event, rule)}>
												{rule && (
													<Button
														onClick={() => {
															setEditing(undefined);
															setError(undefined);
														}}
													>
														取消
													</Button>
												)}
												<Button variant={rule ? "default" : "primary"} type="submit">
													{rule ? "更新" : "新增規則"}
												</Button>
											</form>
										) : (
											<div className="inline-actions">
												<Button
													variant="quiet"
													aria-label={`編輯規則 ${rule.keyword}`}
													onClick={() => {
														setEditing(rule.id);
														setConfirm(undefined);
														setError(undefined);
													}}
												>
													編輯
												</Button>
												<Button
													variant="quiet"
													onClick={() => {
														if (confirm === rule.id) {
															save(data.rules.filter(item => item.id !== rule.id));
															setConfirm(undefined);
														} else setConfirm(rule.id);
													}}
												>
													{confirm === rule.id ? "確認刪除" : "刪除"}
												</Button>
											</div>
										)}
										{error?.id === id && (
											<p role="alert" className="form-error">
												{error.message}
											</p>
										)}
									</td>
								</tr>
							);
						})}
						{kind === "payment" &&
							paymentRules.map((rule, index) => (
								<tr key={`builtin-${index}`}>
									<td>
										<code>{rule.keyword}</code>
									</td>
									<td>{rule.name}</td>
									<td>—</td>
									<td>—</td>
									<td className="end-col">
										<Badge>內建</Badge>
									</td>
								</tr>
							))}
					</tbody>
				</table>
			</div>
			<form className="inline-fields panel-inner rule-test" onSubmit={test}>
				<Field label="測試原始備註">
					<input name="memo" className="input field-control" required maxLength={120} />
				</Field>
				<Field label="扣款帳戶">
					<Select name="account" defaultValue="cube">
						{data.accounts.map(account => (
							<option key={account.id} value={account.id}>
								{account.name}
							</option>
						))}
					</Select>
				</Field>
				<Button type="submit">測試辨識</Button>
			</form>
			{result && (
				<dl className="entry-evidence panel-inner" aria-live="polite">
					<div>
						<dt>商家</dt>
						<dd>{result.merchant}</dd>
					</div>
					<div>
						<dt>分類</dt>
						<dd>{result.category}</dd>
					</div>
					<div>
						<dt>結帳方式</dt>
						<dd>{result.payment}</dd>
					</div>
					<div>
						<dt>扣款帳戶</dt>
						<dd>{result.source}</dd>
					</div>
				</dl>
			)}
		</section>
	);
}
