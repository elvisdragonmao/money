import { categories, type Category } from "@em-money/core/model";
import { subcategories } from "@em-money/core/categories";
import { Field, Select } from "@/ui/components";
export default function CategoryFields({ category, subcategory, onChange }: { category?: Category; subcategory?: string; onChange: (category: Category | undefined, subcategory?: string) => void }) {
	const options = category ? (subcategories[category] ?? []) : [];
	return (
		<>
			<Field label="分類">
				<Select name="category" value={category ?? ""} onChange={event => onChange((event.target.value as Category) || undefined)}>
					<option value="">未分類</option>
					{categories.map(value => (
						<option key={value}>{value}</option>
					))}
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
