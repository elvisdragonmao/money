import { categoryNames, subcategoriesOf } from "@em-money/core/categories";
import type { Category, Workspace } from "@em-money/core/model";
import { Field, Select } from "@/ui/components";

/** Category and subcategory selects, offering the ledger's own category list. */
export default function CategoryFields({
	data,
	category,
	subcategory,
	onChange
}: {
	data: Workspace;
	category?: Category;
	subcategory?: string;
	onChange: (category: Category | undefined, subcategory?: string) => void;
}) {
	const names = categoryNames(data);
	const options = subcategoriesOf(data, category);
	return (
		<>
			<Field label="分類">
				<Select name="category" value={category ?? ""} onChange={event => onChange(event.target.value || undefined)}>
					<option value="">未分類</option>
					{names.map(value => (
						<option key={value}>{value}</option>
					))}
					{/* A category removed from the list stays visible on rows that still use it. */}
					{category && !names.includes(category) && <option value={category}>{category}（已移除）</option>}
				</Select>
			</Field>
			<Field label="子分類">
				<Select
					name="subcategory"
					value={options.includes(subcategory ?? "") || (category === "餐飲" && subcategory === "auto") ? subcategory : ""}
					disabled={!category}
					onChange={event => onChange(category, event.target.value || undefined)}
				>
					<option value="">未指定</option>
					{category === "餐飲" && <option value="auto">自動判斷</option>}
					{options.map(value => (
						<option key={value}>{value}</option>
					))}
				</Select>
			</Field>
		</>
	);
}
