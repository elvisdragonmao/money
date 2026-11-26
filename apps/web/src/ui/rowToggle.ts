import type { MouseEvent } from "react";

/** Toggles a table row on click, unless the click was on a control inside it or the user is selecting text. */
export function onRowToggle(event: MouseEvent<HTMLTableRowElement>, toggle: () => void) {
	if (event.target instanceof Element && !event.target.closest("button, a, input, select, textarea, label, summary, [contenteditable]") && !window.getSelection()?.toString()) {
		toggle();
	}
}
