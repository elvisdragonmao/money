import { useEffect, type RefObject } from "react";

/** Closes a <details> menu on outside click or Escape. */
export function useDismissDetails(ref: RefObject<HTMLDetailsElement | null>) {
	useEffect(() => {
		const dismiss = (event: PointerEvent) => {
			if (event.target instanceof Node && !ref.current?.contains(event.target)) ref.current?.removeAttribute("open");
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && ref.current?.open) {
				ref.current.open = false;
				ref.current.querySelector("summary")?.focus();
			}
		};
		document.addEventListener("pointerdown", dismiss);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", dismiss);
			document.removeEventListener("keydown", escape);
		};
	}, [ref]);
}
