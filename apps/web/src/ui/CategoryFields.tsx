import { categoryNames, subcategoriesOf } from "@em-money/core/categories";
import { meals, type Category, type Workspace } from "@em-money/core/model";
import { Field, Select } from "@/ui/components";

/** Category and subcategory selects, offering the ledger's own category list. */
export default function CategoryFields({
	data,
	category,
	subcategory,
	meal,
	onMealChange,
	onChange
}: {
	data: Workspace;
	category?: Category;
	subcategory?: string;
	meal?: string;
	onMealChange?: (meal: string | undefined) => void;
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
				<Select name="subcategory" value={options.includes(subcategory ?? "") ? subcategory : ""} disabled={!category} onChange={event => onChange(category, event.target.value || undefined)}>
					<option value="">未指定</option>
					{options.map(value => (
						<option key={value}>{value}</option>
					))}
				</Select>
			</Field>
			{category === "餐飲" && onMealChange && (
				<Field label="餐別">
					<Select name="meal" value={meal ?? ""} onChange={event => onMealChange(event.target.value || undefined)}>
						<option value="">未指定</option>
						<option value="auto">自動判斷</option>
						{meals.map(value => (
							<option key={value}>{value}</option>
						))}
					</Select>
				</Field>
			)}
		</>
	);
}
