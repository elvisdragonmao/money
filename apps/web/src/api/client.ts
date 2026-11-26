import { z } from "zod";
import { workspaceSchema } from "@em-money/core/model";
import { syncMethodsSchema } from "@em-money/core/syncJob";

export const sessionSchema = z.object({ backend: z.literal(true), authenticated: z.boolean(), syncMethods: syncMethodsSchema.default({}) });
export const stateSchema = z.object({ revision: z.number().int().nonnegative(), data: workspaceSchema });
export type ServerState = z.infer<typeof stateSchema>;

export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

export async function getSession(signal?: AbortSignal) {
	const response = await fetch("/api/session", { signal, cache: "no-store" });
	if (response.status === 404 || (response.ok && response.headers.get("Content-Type")?.startsWith("text/html"))) return null;
	if (!response.ok) throw new ApiError(response.status, "暫時無法連線至帳本服務");
	return sessionSchema.parse(await response.json());
}

export async function api(path: string, method = "GET", data?: unknown, signal?: AbortSignal) {
	const response = await fetch(path, {
		method,
		signal,
		cache: "no-store",
		headers: data === undefined ? undefined : { "Content-Type": "application/json" },
		body: data === undefined ? undefined : JSON.stringify(data)
	});
	const result = await response.json().catch(() => null);
	if (!response.ok) throw new ApiError(response.status, typeof result?.error === "string" ? result.error : "暫時無法連線至帳本服務");
	return result;
}

export async function fetchWorkspace(signal?: AbortSignal) {
	return stateSchema.parse(await api("/api/workspace", "GET", undefined, signal));
}
