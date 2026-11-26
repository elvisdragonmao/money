import type { ComponentProps } from "react";

/** A boxed row of toggle buttons; the pressed one is raised (ui/tabs.css). */
export function Tabs({ className = "", ...props }: ComponentProps<"div">) {
	return <div className={`tab-group ${className}`} {...props} />;
}

export function Tab({ active, ...props }: ComponentProps<"button"> & { active: boolean }) {
	return <button type="button" aria-pressed={active} {...props} />;
}
