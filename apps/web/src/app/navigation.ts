import { useSyncExternalStore } from "react";

export const navigation = [
	{ id: "overview", label: "財務總覽" },
	{ id: "review", label: "每日核對" },
	{ id: "ledger", label: "交易明細" },
	{ id: "flows", label: "資金流向" },
	{ id: "accounts", label: "帳戶與資產" },
	{ id: "sync", label: "資料同步" },
	{ id: "settings", label: "設定" }
] as const;
export type Route = (typeof navigation)[number]["id"] | "login" | "analysis";

function subscribe(listener: () => void) {
	window.addEventListener("hashchange", listener);
	return () => window.removeEventListener("hashchange", listener);
}
const getHash = () => location.hash;

/** Hash-based routing (#/ledger?item=…). Old links (#/journal, #/mcp) redirect to their current pages. */
export function useHashRoute() {
	const hash = useSyncExternalStore(subscribe, getHash);
	const requested = hash.slice(2).split("?")[0];
	const redirected = requested === "journal" ? "flows" : requested === "mcp" ? "settings" : requested;
	const route: Route = redirected === "login" || redirected === "analysis" ? redirected : (navigation.find(link => link.id === redirected)?.id ?? "review");
	const active = navigation.find(link => link.id === (route === "analysis" ? "overview" : route));
	return { hash, route, active };
}
