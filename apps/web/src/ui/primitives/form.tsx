import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { cloneElement, isValidElement, useEffect, useId, useRef, type ComponentProps, type ReactNode } from "react";

export function Search(props: ComponentProps<"input">) {
	return (
		<span className="input finder">
			<MagnifyingGlassIcon size={18} aria-hidden />
			<input type="search" {...props} />
		</span>
	);
}

export function Select({ children, className = "", ...props }: ComponentProps<"select">) {
	return (
		<span className={`select-wrap ${className}`}>
			<select className="select field-control" {...props}>
				{children}
			</select>
			<CaretDownIcon aria-hidden size={13} />
		</span>
	);
}

export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
	const labelId = useId();
	return (
		<label className={`field ${wide ? "field-wide" : ""}`}>
			<span id={labelId}>{label}</span>
			{isValidElement<{ "aria-labelledby"?: string }>(children) ? cloneElement(children, { "aria-labelledby": labelId }) : children}
		</label>
	);
}

export function Checkbox({ mixed = false, ...props }: ComponentProps<"input"> & { mixed?: boolean }) {
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (ref.current) ref.current.indeterminate = mixed;
	}, [mixed]);
	return <input ref={ref} type="checkbox" className="checkbox review-checkbox" {...props} />;
}
