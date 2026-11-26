import { useRef, type FocusEvent, type FormEvent } from "react";

// Wait for controlled inputs and conditional fields to render before serializing.
export function useAutoSave(save: (form: HTMLFormElement) => void, enabled = true) {
	const latest = useRef(save);
	latest.current = save;
	const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	function cancel() {
		clearTimeout(pending.current);
		pending.current = undefined;
	}
	function schedule(form: HTMLFormElement) {
		if (!enabled) return;
		cancel();
		pending.current = setTimeout(() => {
			pending.current = undefined;
			latest.current(form);
		}, 0);
	}
	return {
		onBlur: (event: FocusEvent<HTMLFormElement>) => {
			if (!enabled) return;
			cancel();
			latest.current(event.currentTarget);
		},
		onChange: (event: FormEvent<HTMLFormElement>) => {
			const target = event.target;
			if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && ["checkbox", "radio"].includes(target.type))) schedule(event.currentTarget);
		},
		onSubmitCapture: cancel
	};
}
