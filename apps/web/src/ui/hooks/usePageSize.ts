import { useState } from "react";
const key = "em-money/page-size";
export const pageSizes = [25, 50, 100, 200] as const;
export function usePageSize() {
	const [size, setSize] = useState(() => {
		try {
			const value = Number(localStorage.getItem(key));
			return pageSizes.some(size => size === value) ? value : 50;
		} catch {
			return 50;
		}
	});
	return [
		size,
		(value: number) => {
			if (!pageSizes.some(size => size === value)) return;
			setSize(value);
			try {
				localStorage.setItem(key, String(value));
			} catch {
				/* Keep the preference for this session. */
			}
		}
	] as const;
}
