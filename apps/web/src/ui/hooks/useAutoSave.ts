import { useEffect, useRef, type FormEvent } from "react";

/**
 * Saves an edit form when focus leaves it, when a select/checkbox/radio changes, and when the form unmounts with
 * unsaved typing (closing the dialog with Escape or the backdrop does not blur the focused input first).
 * Saves run one tick later so state set in the same event (for example a category recognized on blur) is rendered first.
 */
export function useAutoSave(save: (form: HTMLFormElement) => void, enabled = true) {
	const latest = useRef(save);
	latest.current = save;
	const form = useRef<HTMLFormElement | null>(null);
	const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const dirty = useRef(false);
	function cancel() {
		clearTimeout(pending.current);
		pending.current = undefined;
	}
	function run(element: HTMLFormElement) {
		pending.current = undefined;
		dirty.current = false;
		latest.current(element);
	}
	function schedule(element: HTMLFormElement) {
		if (!enabled) return;
		cancel();
		pending.current = setTimeout(() => run(element), 0);
	}
	useEffect(
		() => () => {
			const element = form.current;
			const unsaved = pending.current !== undefined || dirty.current;
			cancel();
			if (enabled && element && unsaved) run(element);
		},
		[enabled]
	);
	return {
		ref: form,
		onBlur: (event: FormEvent<HTMLFormElement>) => schedule(event.currentTarget),
		onInput: () => {
			if (enabled) dirty.current = true;
		},
		onChange: (event: FormEvent<HTMLFormElement>) => {
			const target = event.target;
			if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type))) schedule(event.currentTarget);
		},
		onSubmitCapture: () => {
			cancel();
			dirty.current = false;
		}
	};
}
