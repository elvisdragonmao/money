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

/**
 * The session, or null for the local demo. Only the Vite dev/preview server answers `{ backend: false }`; a 404,
 * an HTML page or any other failure is an unreachable backend, never a reason to switch to the demo and keep
 * entries in this browser only.
 */
export async function getSession(signal?: AbortSignal) {
	const response = await fetch("/api/session", { signal, cache: "no-store" });
	const body = response.ok && response.headers.get("Content-Type")?.includes("application/json") ? await response.json().catch(() => undefined) : undefined;
	if (!body) throw new ApiError(response.status, "暫時無法連線至帳本服務");
	if (body.backend === false) return null;
	return sessionSchema.parse(body);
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
