import { CaretRightIcon } from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import {
	categories,
	type Category,
	getPayment,
	matchKeyword,
	meals,
	paymentRules,
	type Rule,
	type Workspace
} from "@/data/model";
import { Badge, Button, Empty, Field, PanelTitle, Select } from "@/ui/components";

export default function RuleBook({ data, save }: { data: Workspace; save: (rules: Rule[]) => void }) {
	const [result, setResult] = useState<{
		merchant: string;
		category: string;
		payment: string;
		source: string;
	}>();
	function store(rule: Rule) {
		save(
			data.rules.some(item => item.id === rule.id)
				? data.rules.map(item => (item.id === rule.id ? rule : item))
				: [...data.rules, rule]
		);
	}
	function test(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const raw = String(form.get("memo"));
		const account = String(form.get("account"));
		const match = matchKeyword(raw, data.rules, "merchant");
		const { channel, source } = getPayment(
			{ id: "", date: "", status: "pending", kind: "expense", amount: 0, account, raw, name: raw },
			data.accounts,
			data.rules
		);
		setResult({
			merchant: match?.name ?? "未找到商家",
			category: match?.category ?? "未分類",
			payment: channel,
			source
		});
	}
	return (
		<section className="panel later-panel" id="recognition-rules">
			<PanelTitle>關鍵字辨識規則</PanelTitle>
			<RuleEditor rules={data.rules} store={store} />
			{data.rules.length ? (
				<div className="rule-list">
					{data.rules.toReversed().map(rule => (
						<details key={rule.id}>
							<summary>
								<CaretRightIcon size={14} />
								<code>{rule.keyword}</code>
								<span>{rule.name}</span>
								<Badge>{rule.kind === "payment" ? "結帳方式" : "商家"}</Badge>
							</summary>
							<RuleEditor
								initial={rule}
								rules={data.rules}
								store={store}
								remove={() => save(data.rules.filter(item => item.id !== rule.id))}
							/>
						</details>
					))}
				</div>
			) : (
				<Empty text="目前沒有辨識規則" />
			)}
			<details className="calculation-details panel-inner">
				<summary>內建結帳方式</summary>
				<dl className="amount-list">
					{paymentRules.map(rule => (
						<div key={rule.keyword}>
							<dt>{rule.name}</dt>
							<dd>
								<code>{rule.keyword}</code>
							</dd>
						</div>
					))}
				</dl>
			</details>
			<form className="inline-fields panel-inner rule-test" onSubmit={test}>
				<Field label="測試原始備註">
					<input
						name="memo"
						className="input field-control"
						required
						maxLength={120}
						defaultValue="LINE PAY * FAMI 032886"
					/>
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
						<dt>支出分類</dt>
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

function RuleEditor({
	initial,
	rules,
	store,
	remove
}: {
	initial?: Rule;
	rules: Rule[];
	store: (rule: Rule) => void;
	remove?: () => void;
}) {
	const [kind, setKind] = useState(initial?.kind ?? "merchant");
	const [error, setError] = useState("");
	const [confirm, setConfirm] = useState(false);
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const keyword = String(form.get("keyword")).trim();
		const name = String(form.get("name")).trim();
		if (
			!keyword ||
			!name ||
			rules.some(
				rule =>
					rule.id !== initial?.id &&
					(rule.kind ?? "merchant") === kind &&
					rule.keyword.toLowerCase() === keyword.toLowerCase()
			)
		) {
			setError("請填寫辨識結果和未使用的關鍵字。");
			return;
		}
		store({
			id: initial?.id ?? crypto.randomUUID(),
			kind,
			keyword,
			name,
			category: (form.get("category") as Category) || "其他",
			meal: (form.get("meal") as Rule["meal"]) || undefined
		});
		if (!initial) event.currentTarget.reset();
		setError("");
	}
	return (
		<form className="panel-inner" onSubmit={submit}>
			<div className="inline-fields rule-form">
				<Field label="規則類型">
					<Select value={kind} onChange={event => setKind(event.target.value as "merchant" | "payment")}>
						<option value="merchant">辨識商家</option>
						<option value="payment">辨識結帳方式</option>
					</Select>
				</Field>
				<Field label="備註包含">
					<input
						name="keyword"
						required
						maxLength={75}
						className="input field-control"
						defaultValue={initial?.keyword}
						placeholder="例如 FAMI"
					/>
				</Field>
				<Field label="辨識結果">
					<input
						name="name"
						required
						maxLength={60}
						className="input field-control"
						defaultValue={initial?.name}
						placeholder={kind === "merchant" ? "商家名稱" : "結帳方式"}
					/>
				</Field>
				{kind === "merchant" && (
					<>
						<Field label="支出分類">
							<Select name="category" defaultValue={initial?.category ?? "其他"}>
								{categories.map(item => (
									<option key={item}>{item}</option>
								))}
							</Select>
						</Field>
						<Field label="餐別">
							<Select name="meal" defaultValue={initial?.meal ?? ""}>
								<option value="">未指定</option>
								{meals.map(item => (
									<option key={item}>{item}</option>
								))}
							</Select>
						</Field>
					</>
				)}
				<Button type="submit" variant="primary">
					{initial ? "更新規則" : "新增規則"}
				</Button>
				{remove && (
					<Button
						variant={confirm ? "danger" : "quiet"}
						onClick={() => (confirm ? remove() : setConfirm(true))}
					>
						{confirm ? "確認刪除" : "刪除規則"}
					</Button>
				)}
				{confirm && (
					<Button variant="quiet" onClick={() => setConfirm(false)}>
						取消
					</Button>
				)}
			</div>
			{error && (
				<p role="alert" className="form-error">
					{error}
				</p>
			)}
		</form>
	);
}
