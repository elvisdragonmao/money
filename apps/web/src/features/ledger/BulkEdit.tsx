import { type BulkChange, categorizable } from "@em-money/core/bulkEdit";
import { categoryNames, subcategoriesOf } from "@em-money/core/categories";
import type { Transaction, Workspace } from "@em-money/core/model";
import { type FormEvent, useState } from "react";
import { Button, Dialog, Field, Select, TextInput } from "@/ui/components";

const keep = "";
const clear = "\u0000clear";

/** Renames and recategorizes every transaction the ledger's filters currently show, not just the visible page. */
export default function BulkEdit({ data, rows, close, apply }: { data: Workspace; rows: Transaction[]; close: () => void; apply: (change: BulkChange) => void }) {
	const [name, setName] = useState("");
	const [category, setCategory] = useState(keep);
	const [subcategory, setSubcategory] = useState(keep);
	const [error, setError] = useState<string>();
	const names = [...rows.reduce((counts, row) => counts.set(row.name, (counts.get(row.name) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
	const categorized = rows.filter(categorizable);
	const current = [...new Set(categorized.map(row => row.category))];
	// Subcategories belong to one category: the chosen one, or the one all rows already share.
	const target = category || (current.length === 1 ? current[0] : undefined);
	const subcategories = subcategoriesOf(data, target);
	const change: BulkChange = {
		...(name.trim() ? { name: name.trim() } : {}),
		...(category ? { category } : {}),
		...(subcategory === clear ? { subcategory: null } : subcategory ? { subcategory } : {})
	};
	const empty = !Object.keys(change).length;

	function submit(event: FormEvent) {
		event.preventDefault();
		if (empty) return;
		try {
			apply(change);
			close();
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : "無法套用這個修改");
		}
	}

	return (
		<Dialog title={`批次修改 ${rows.length} 筆交易`} close={close}>
			<form className="dialog-form bulk-edit" onSubmit={submit}>
				<p className="muted">套用到目前篩選條件下的全部交易，不只這一頁。留空或選「不變」的欄位維持原樣。</p>
				<ul className="bulk-edit-names" aria-label="目前的名稱">
					{names.slice(0, 6).map(([value, count]) => (
						<li key={value}>
							<span>{value}</span>
							<small>{count} 筆</small>
						</li>
					))}
					{names.length > 6 && <li className="muted">另有 {names.length - 6} 種名稱</li>}
				</ul>
				<Field label="名稱">
					<TextInput value={name} onChange={event => setName(event.target.value)} placeholder="不變" maxLength={120} />
				</Field>
				<Field label="分類">
					<Select
						value={category}
						onChange={event => {
							setCategory(event.target.value);
							setSubcategory(keep);
						}}
					>
						<option value={keep}>不變</option>
						{categoryNames(data).map(item => (
							<option key={item}>{item}</option>
						))}
					</Select>
				</Field>
				<Field label="子分類">
					<Select value={subcategory} onChange={event => setSubcategory(event.target.value)} disabled={!target}>
						<option value={keep}>{target ? "不變" : "先選一個分類"}</option>
						<option value={clear}>清除子分類</option>
						{subcategories.map(item => (
							<option key={item}>{item}</option>
						))}
					</Select>
				</Field>
				{categorized.length < rows.length && (category || subcategory) && <p className="muted">其中 {rows.length - categorized.length} 筆是轉帳或資金移動，只會改名稱，不改分類。</p>}
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<div className="form-actions">
					<Button onClick={close}>取消</Button>
					<Button type="submit" variant="primary" disabled={empty}>
						套用到 {rows.length} 筆
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
