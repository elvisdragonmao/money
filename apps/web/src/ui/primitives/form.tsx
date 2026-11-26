import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { cloneElement, isValidElement, useEffect, useId, useRef, type ComponentProps, type ReactNode } from "react";

export function Search(props: ComponentProps<"input">) {
	return (
		<span className="finder">
			<MagnifyingGlassIcon size={18} aria-hidden />
			<input type="search" {...props} />
		</span>
	);
}

/** Single-line text, number, date and time fields share one look (ui/field.css). */
export function TextInput({ className = "", ...props }: ComponentProps<"input">) {
	return <input className={`field-control ${className}`} {...props} />;
}

export function Select({ children, className = "", ...props }: ComponentProps<"select">) {
	return (
		<span className={`select-wrap ${className}`}>
			<select className="field-control" {...props}>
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

/** A labelled group of related controls (radio or checkbox sets). */
export function Fieldset({ legend, className = "", children }: { legend: string; className?: string; children: ReactNode }) {
	return (
		<fieldset className={`form-fieldset ${className}`}>
			<legend>{legend}</legend>
			{children}
		</fieldset>
	);
}

/** `plain` keeps the larger outlined box used where a checkbox stands alone in a form. */
export function Checkbox({ mixed = false, plain = false, ...props }: ComponentProps<"input"> & { mixed?: boolean; plain?: boolean }) {
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (ref.current) ref.current.indeterminate = mixed;
	}, [mixed]);
	return <input ref={ref} type="checkbox" className={plain ? "check-input check-input-plain" : "check-input"} {...props} />;
}
