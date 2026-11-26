import { categoriesOf, fallbackCategory, isSystemCategory } from "@em-money/core/categories";
import { addCategory, addSubcategory, categoryUsage, moveCategory, removeCategory, removeSubcategory, renameCategory, renameSubcategory } from "@em-money/core/categoryEdits";
import { meals, type Workspace } from "@em-money/core/model";
import { ArrowDownIcon, ArrowUpIcon, LockSimpleIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import { Button, Dialog, Field, type Notify, PanelTitle, Select, TextInput } from "@/ui/components";

type Props = { data: Workspace; update: (fn: (data: Workspace) => Workspace) => boolean; notify: Notify };

/** Edits the ledger's categories and subcategories. Renames and removals also move the transactions and rules that use them. */
export default function CategorySettings({ data, update, notify }: Props) {
	const list = categoriesOf(data);
	const [selected, select] = useState(list[0]?.name ?? fallbackCategory);
	const [removing, setRemoving] = useState<string>();
	const current = list.find(item => item.name === selected) ?? list[0];
	const locked = isSystemCategory(current.name);

	/** Runs an edit on the current ledger first, so a rejected edit shows its reason instead of failing later. */
	function apply(edit: (data: Workspace) => Workspace, message: string) {
		try {
			edit(data);
		} catch (error) {
			notify(error instanceof Error ? error.message : "無法套用這個變更");
			return false;
		}
		notify(update(edit) ? message : `${message}（僅保留在本次頁面）`);
		return true;
	}
	const submitted = (event: FormEvent<HTMLFormElement>, field: string) => {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem(field) as HTMLInputElement;
		const value = input.value.trim();
		return { value, clear: () => (input.value = "") };
	};

	return (
		<section className="panel category-settings">
			<PanelTitle actions={<span className="muted">改名或刪除會一併更新使用中的交易與規則</span>}>分類</PanelTitle>
			<div className="panel-inner category-editor">
				<div className="category-list">
					<ul aria-label="分類">
						{list.map((item, index) => {
							const usage = categoryUsage(data, item.name);
							return (
								<li key={item.name} className={item.name === current.name ? "category-active" : undefined}>
									<button type="button" className="category-name" aria-current={item.name === current.name} onClick={() => select(item.name)}>
										<span>{item.name}</span>
										{isSystemCategory(item.name) && <LockSimpleIcon size={13} aria-label="必要分類" />}
										<small>{usage.transactions} 筆</small>
									</button>
									<Button variant="icon" aria-label={`上移${item.name}`} disabled={index === 0} onClick={() => apply(next => moveCategory(next, item.name, -1), `已移動「${item.name}」`)}>
										<ArrowUpIcon size={14} />
									</Button>
									<Button variant="icon" aria-label={`下移${item.name}`} disabled={index === list.length - 1} onClick={() => apply(next => moveCategory(next, item.name, 1), `已移動「${item.name}」`)}>
										<ArrowDownIcon size={14} />
									</Button>
								</li>
							);
						})}
					</ul>
					<form
						className="category-add"
						onSubmit={event => {
							const { value, clear } = submitted(event, "category");
							if (value && apply(next => addCategory(next, value), `已新增分類「${value}」`)) {
								clear();
								select(value);
							}
						}}
					>
						<TextInput name="category" placeholder="新增分類" aria-label="新增分類名稱" maxLength={32} />
						<Button type="submit" aria-label="新增分類">
							<PlusIcon size={15} />
						</Button>
					</form>
				</div>

				<div className="category-detail">
					<form
						key={current.name}
						className="category-rename"
						onSubmit={event => {
							const { value } = submitted(event, "name");
							if (value && value !== current.name && apply(next => renameCategory(next, current.name, value), `已將「${current.name}」改名為「${value}」`)) select(value);
						}}
					>
						<Field label="分類名稱">
							<TextInput name="name" defaultValue={current.name} disabled={locked} maxLength={32} />
						</Field>
						{!locked && <Button type="submit">改名</Button>}
					</form>
					{locked && <p className="muted">「{current.name}」是程式依賴的必要分類，不能改名或刪除；子分類可以調整。</p>}

					<h3>子分類</h3>
					<ul className="subcategory-list">
						{current.subcategories.map(name => (
							<Subcategory
								key={name}
								name={name}
								count={categoryUsage(data, current.name, name).transactions}
								fixed={current.name === "餐飲" && (meals as readonly string[]).includes(name)}
								rename={value => apply(next => renameSubcategory(next, current.name, name, value), `已將「${name}」改名為「${value}」`)}
								remove={() => apply(next => removeSubcategory(next, current.name, name), `已刪除子分類「${name}」`)}
							/>
						))}
						{!current.subcategories.length && <li className="muted">尚無子分類</li>}
					</ul>
					<form
						className="category-add"
						onSubmit={event => {
							const { value, clear } = submitted(event, "subcategory");
							if (value && apply(next => addSubcategory(next, current.name, value), `已新增子分類「${value}」`)) clear();
						}}
					>
						<TextInput name="subcategory" placeholder={`新增「${current.name}」的子分類`} aria-label="新增子分類名稱" maxLength={64} />
						<Button type="submit" aria-label="新增子分類">
							<PlusIcon size={15} />
						</Button>
					</form>

					{!locked && (
						<Button variant="danger" className="category-remove" onClick={() => setRemoving(current.name)}>
							<TrashIcon size={15} />
							刪除分類
						</Button>
					)}
				</div>
			</div>
			{removing && (
				<RemoveCategory
					data={data}
					name={removing}
					close={() => setRemoving(undefined)}
					remove={replacement => {
						if (apply(next => removeCategory(next, removing, replacement), `已刪除「${removing}」，使用中的記錄改為「${replacement}」`)) {
							select(replacement);
							setRemoving(undefined);
						}
					}}
				/>
			)}
		</section>
	);
}

function Subcategory({ name, count, fixed, rename, remove }: { name: string; count: number; fixed: boolean; rename: (value: string) => boolean; remove: () => void }) {
	const [editing, setEditing] = useState(false);
	if (editing)
		return (
			<li>
				<form
					className="subcategory-edit"
					onSubmit={event => {
						event.preventDefault();
						const value = (new FormData(event.currentTarget).get("value") as string).trim();
						if (!value || value === name || rename(value)) setEditing(false);
					}}
				>
					<TextInput name="value" defaultValue={name} aria-label={`${name} 的新名稱`} maxLength={64} autoFocus />
					<Button type="submit">儲存</Button>
					<Button variant="quiet" onClick={() => setEditing(false)}>
						取消
					</Button>
				</form>
			</li>
		);
	return (
		<li>
			<span>{name}</span>
			<small className="muted">{count} 筆</small>
			{fixed ? (
				<LockSimpleIcon size={13} aria-label="餐次子分類，用於餐費追蹤" />
			) : (
				<>
					<Button variant="icon" aria-label={`改名${name}`} onClick={() => setEditing(true)}>
						<PencilSimpleIcon size={14} />
					</Button>
					<Button variant="icon" aria-label={`刪除${name}`} onClick={remove}>
						<TrashIcon size={14} />
					</Button>
				</>
			)}
		</li>
	);
}

function RemoveCategory({ data, name, close, remove }: { data: Workspace; name: string; close: () => void; remove: (replacement: string) => void }) {
	const usage = categoryUsage(data, name);
	const [replacement, setReplacement] = useState(fallbackCategory);
	return (
		<Dialog title={`刪除「${name}」？`} close={close}>
			<div className="dialog-form">
				<p>
					有 {usage.transactions} 筆交易與 {usage.rules} 條規則使用這個分類，刪除後會改為下列分類。不在新分類中的子分類會清除。
				</p>
				<Field label="改為">
					<Select value={replacement} onChange={event => setReplacement(event.target.value)}>
						{categoriesOf(data)
							.filter(item => item.name !== name)
							.map(item => (
								<option key={item.name}>{item.name}</option>
							))}
					</Select>
				</Field>
				<div className="form-actions">
					<Button onClick={close}>取消</Button>
					<Button variant="danger" onClick={() => remove(replacement)}>
						刪除分類
					</Button>
				</div>
			</div>
		</Dialog>
	);
}
