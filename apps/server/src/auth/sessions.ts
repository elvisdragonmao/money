import type { FastifyRequest } from "fastify";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { WorkspaceStore } from "../storage/database.ts";

export const sessionCookie = "em_money_session";
export const sessionMs = 7 * 24 * 60 * 60 * 1000;

export const hashToken = (text: string) => createHash("sha256").update(text).digest("hex");
export const sameSecret = (a: string, b: string) => timingSafeEqual(Buffer.from(hashToken(a), "hex"), Buffer.from(hashToken(b), "hex"));

type Unlocked = { key: Buffer; expires: number; timer: NodeJS.Timeout };

/**
 * Login sessions. The database keeps hashed session tokens; this module also keeps the vault key that each
 * successful login unlocked, only in memory, and wipes it when the session ends or expires.
 */
export function createSessions(database: WorkspaceStore) {
	const unlocked = new Map<string, Unlocked>();
	const endListeners: ((owner: string) => void)[] = [];
	const notifyEnd = (owner: string) => endListeners.forEach(listener => listener(owner));

	function forget(owner: string) {
		const entry = unlocked.get(owner);
		if (!entry) return;
		clearTimeout(entry.timer);
		entry.key.fill(0);
		unlocked.delete(owner);
	}
	function active(owner: string) {
		const entry = unlocked.get(owner);
		if (!entry) return false;
		const now = Date.now();
		if (entry.expires > now && database.hasSession(owner, now)) return true;
		forget(owner);
		return false;
	}
	return {
		/** Session owner id (the token hash) of the request's cookie, whether or not it is still valid. */
		ownerOf(request: FastifyRequest) {
			const token = request.cookies[sessionCookie];
			return token ? hashToken(token) : undefined;
		},
		active,
		/** The vault key of an active session. */
		key(owner: string) {
			return active(owner) ? unlocked.get(owner)!.key : undefined;
		},
		/** A copy of the vault key of any active session, for unattended syncs. */
		copyAnyKey() {
			const owner = [...unlocked.keys()].find(active);
			return owner ? Buffer.from(unlocked.get(owner)!.key) : undefined;
		},
		start(key: Buffer, now = Date.now()) {
			const token = randomBytes(32).toString("base64url");
			for (const [owner, entry] of unlocked) if (entry.expires <= now) forget(owner);
			const owner = hashToken(token);
			database.createSession(owner, now, now + sessionMs);
			const timer = setTimeout(
				() => {
					notifyEnd(owner);
					forget(owner);
				},
				Math.max(0, now + sessionMs - Date.now())
			).unref();
			unlocked.set(owner, { key, expires: now + sessionMs, timer });
			return token;
		},
		end(owner: string) {
			notifyEnd(owner);
			forget(owner);
			database.revokeSession(owner);
		},
		onEnd(listener: (owner: string) => void) {
			endListeners.push(listener);
		},
		close() {
			for (const owner of [...unlocked.keys()]) forget(owner);
		}
	};
}

export type Sessions = ReturnType<typeof createSessions>;
