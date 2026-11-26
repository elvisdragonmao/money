import { randomBytes } from "node:crypto";

// Authorization codes are short-lived, bound to one pending job and never stored.
const pending = new Map<string, { finish: (code?: string) => void; timer: NodeJS.Timeout }>();
export function awaitEtherfiAuthorization(signal: AbortSignal) {
	const state = randomBytes(32).toString("base64url");
	let finish!: (code?: string) => void;
	const completion = new Promise<string | undefined>(resolve => {
		finish = code => {
			const request = pending.get(state);
			if (!request) return;
			clearTimeout(request.timer);
			pending.delete(state);
			signal.removeEventListener("abort", cancel);
			resolve(code);
		};
		const cancel = () => finish();
		pending.set(state, { finish, timer: setTimeout(cancel, 600000) });
		signal.addEventListener("abort", cancel, { once: true });
	});
	return { state, completion, cancel: () => finish() };
}
export function completeEtherfiAuthorization(state: string, code?: string) {
	const request = pending.get(state);
	if (!request) return false;
	request.finish(code);
	return true;
}
