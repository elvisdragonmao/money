import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Workspace, workspaceSchema } from "@/data/model";
import { seed } from "@/data/seed";

const storageKey = "em-money-demo/v1";
const key = ["workspace", "demo"] as const;
const initial = loadWorkspace();

function loadWorkspace() {
	try {
		const parsed = workspaceSchema.safeParse(JSON.parse(localStorage.getItem(storageKey) ?? "null"));
		if (parsed.success) return parsed.data;
	} catch {
		// Start with the demo if browser storage is unavailable.
	}
	return seed();
}

export function useWorkspace() {
	const queryClient = useQueryClient();
	const { data } = useQuery({
		queryKey: key,
		queryFn: loadWorkspace,
		initialData: initial,
		staleTime: Infinity
	});
	function save(update: (current: Workspace) => Workspace) {
		const current = queryClient.getQueryData<Workspace>(key) ?? data;
		const updated = update(current);
		queryClient.setQueryData(key, updated);
		try {
			localStorage.setItem(storageKey, JSON.stringify(updated));
			return true;
		} catch {
			return false;
		}
	}
	return { data, save };
}
