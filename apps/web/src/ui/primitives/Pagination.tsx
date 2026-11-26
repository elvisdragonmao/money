import { ArrowLeftIcon, ArrowRightIcon } from "@phosphor-icons/react";
import { pageSizes } from "@/ui/hooks/usePageSize";
import { Button } from "./Button";
import { Select } from "./form";

export function Pagination({
	count,
	page,
	size,
	onChange,
	onSizeChange,
	noun = "筆"
}: {
	count: number;
	page: number;
	size: number;
	onChange: (page: number) => void;
	onSizeChange?: (size: number) => void;
	noun?: string;
}) {
	const last = Math.max(1, Math.ceil(count / size));
	return (
		<footer className="pagination">
			<span>{count ? `顯示 ${page * size + 1}–${Math.min((page + 1) * size, count)} ${noun}，共 ${count} ${noun}` : `共 0 ${noun}`}</span>
			<div>
				{onSizeChange && (
					<label className="inline-flex items-center gap-2">
						每頁
						<Select className="w-24 shrink-0" aria-label="每頁顯示項目數" value={size} onChange={event => onSizeChange(Number(event.target.value))}>
							{pageSizes.map(value => (
								<option key={value} value={value}>
									{value} 筆
								</option>
							))}
						</Select>
					</label>
				)}
				<Button variant="icon" aria-label="上一頁" disabled={page === 0} onClick={() => onChange(page - 1)}>
					<ArrowLeftIcon size={16} />
				</Button>
				<span className="page-number">
					{page + 1} / {last}
				</span>
				<Button variant="icon" aria-label="下一頁" disabled={page + 1 >= last} onClick={() => onChange(page + 1)}>
					<ArrowRightIcon size={16} />
				</Button>
			</div>
		</footer>
	);
}
