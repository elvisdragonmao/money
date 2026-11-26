import { PlusIcon } from "@phosphor-icons/react";
import type { ButtonHTMLAttributes } from "react";

export function Button({
	variant = "default",
	className = "",
	type = "button",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	variant?: "default" | "primary" | "quiet" | "icon" | "confirm" | "danger";
}) {
	return <button type={type} className={`btn control control-${variant} ${className}`} {...props} />;
}

export function AddButton({ onClick, label = "新增記錄" }: { onClick: () => void; label?: string }) {
	return (
		<Button variant="primary" onClick={onClick}>
			<PlusIcon size={18} weight="bold" />
			{label}
		</Button>
	);
}
