/**
 * Assigns sortable positions for `ids` in their new order while keeping as many existing positions as possible,
 * so prepending a row or moving one rule rewrites one row instead of the whole table.
 * Rows on the longest run whose stored positions are already increasing keep them; the rest get positions
 * between their neighbours. If the gaps get too small, every row is renumbered.
 */
export function assignPositions(ids: string[], storedPosition: (id: string) => number | undefined) {
	const stored = ids.map(storedPosition);
	const keep = longestIncreasing(stored);
	const result = new Map<string, number>();
	let index = 0;
	while (index < ids.length) {
		if (keep.has(index)) {
			result.set(ids[index], stored[index]!);
			index++;
			continue;
		}
		let end = index;
		while (end < ids.length && !keep.has(end)) end++;
		const left = index > 0 ? result.get(ids[index - 1]) : undefined;
		const right = end < ids.length ? stored[end] : undefined;
		const count = end - index;
		for (let offset = 0; offset < count; offset++) {
			const value =
				left !== undefined && right !== undefined
					? left + ((right - left) * (offset + 1)) / (count + 1)
					: left !== undefined
						? left + offset + 1
						: right !== undefined
							? right - (count - offset)
							: offset + 1;
			result.set(ids[index + offset], value);
		}
		if (left !== undefined && right !== undefined && (right - left) / (count + 1) < 1e-9) return renumber(ids);
		index = end;
	}
	return result;
}

function renumber(ids: string[]) {
	return new Map(ids.map((id, index) => [id, index + 1]));
}

/** Indexes of a longest strictly increasing subsequence of the defined values (patience sorting, O(n log n)). */
function longestIncreasing(values: (number | undefined)[]) {
	const tails: number[] = [];
	const previous = new Array<number>(values.length).fill(-1);
	for (let index = 0; index < values.length; index++) {
		const value = values[index];
		if (value === undefined) continue;
		let low = 0;
		let high = tails.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (values[tails[middle]]! < value) low = middle + 1;
			else high = middle;
		}
		if (low > 0) previous[index] = tails[low - 1];
		tails[low] = index;
	}
	const keep = new Set<number>();
	for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]) keep.add(index);
	return keep;
}
