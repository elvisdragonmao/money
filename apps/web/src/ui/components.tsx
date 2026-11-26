import InstitutionMark from "./InstitutionMark";
import { institutionMarks } from "@/data/institutions";
import { pageSizes } from "./usePageSize";
import {
	ArrowDownLeftIcon,
	ArrowLeftIcon,
	ArrowRightIcon,
	ArrowsLeftRightIcon,
	BankIcon,
	CaretDownIcon,
	CreditCardIcon,
	MagnifyingGlassIcon,
	PlusIcon,
	TrendUpIcon,
	WalletIcon,
	XIcon
} from "@phosphor-icons/react";
import { type ButtonHTMLAttributes, cloneElement, isValidElement, useId, type ComponentProps, type ReactNode, type MouseEvent, type RefObject, useEffect, useRef } from "react";
import type { Account, Kind } from "@/data/model";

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

export function PageHead({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
	return (
		<div className="page-head">
			<div>
				<h1>{title}</h1>
				{description && <p>{description}</p>}
			</div>
			{children && <div className="head-actions">{children}</div>}
		</div>
	);
}

export function Brand() {
	return (
		<span className="brand">
			<img src="/icon.svg" width="35" height="35" alt="" />
			<span>
				em<span>$</span>
			</span>
		</span>
	);
}

export function Badge({ tone = "grey", children }: { tone?: string; children: ReactNode }) {
	return <span className={`badge pill tone-${tone}`}>{children}</span>;
}

export const kindIcon = {
	expense: CreditCardIcon,
	income: ArrowDownLeftIcon,
	transfer: ArrowsLeftRightIcon,
	advance: WalletIcon,
	repayment: ArrowDownLeftIcon,
	settlement: CreditCardIcon,
	split: ArrowsLeftRightIcon
} satisfies Record<Kind, unknown>;
export const accountIcon = {
	銀行帳戶: BankIcon,
	信用卡: CreditCardIcon,
	電子支付: WalletIcon,
	現金: WalletIcon,
	投資: TrendUpIcon
};
export function Glyph({ tone = "grey", children }: { tone?: string; children: ReactNode }) {
	return (
		<span aria-hidden="true" className={`glyph tone-${tone}`}>
			{children}
		</span>
	);
}
export function AccountName({ account }: { account?: Account }) {
	const Icon = accountIcon[account?.type ?? "現金"];
	return (
		<span className="account-name">
			{account?.source && institutionMarks.has(account.source) ? <InstitutionMark source={account.source} /> : <Icon size={15} />}
			<span className="account-name-label" title={account?.name}>
				{account?.name ?? "—"}
			</span>
		</span>
	);
}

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

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
	return (
		<div className="empty">
			<p>{text}</p>
			{action}
		</div>
	);
}

export function Pagination({
	count,
	page,
	size,
	onChange,
	onSizeChange,
	noun = "筆"
}: {
	count: number;
	page: number;
	size: number;
	onChange: (page: number) => void;
	onSizeChange?: (size: number) => void;
	noun?: string;
}) {
	const last = Math.max(1, Math.ceil(count / size));
	return (
		<footer className="pagination">
			<span>{count ? `顯示 ${page * size + 1}–${Math.min((page + 1) * size, count)} ${noun}，共 ${count} ${noun}` : `共 0 ${noun}`}</span>
			<div>
				{onSizeChange && (
					<label className="inline-flex items-center gap-2">
						每頁
						<Select className="w-24 shrink-0" aria-label="每頁顯示項目數" value={size} onChange={event => onSizeChange(Number(event.target.value))}>
							{pageSizes.map(value => (
								<option key={value} value={value}>
									{value} 筆
								</option>
							))}
						</Select>
					</label>
				)}
				<Button variant="icon" aria-label="上一頁" disabled={page === 0} onClick={() => onChange(page - 1)}>
					<ArrowLeftIcon size={16} />
				</Button>
				<span className="page-number">
					{page + 1} / {last}
				</span>
				<Button variant="icon" aria-label="下一頁" disabled={page + 1 >= last} onClick={() => onChange(page + 1)}>
					<ArrowRightIcon size={16} />
				</Button>
			</div>
		</footer>
	);
}

export function PanelTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
	return (
		<div className="panel-title">
			<h2>{children}</h2>
			{actions}
		</div>
	);
}

export type Notify = (message: string, undo?: () => void) => void;

export function Checkbox({ mixed = false, ...props }: ComponentProps<"input"> & { mixed?: boolean }) {
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (ref.current) ref.current.indeterminate = mixed;
	}, [mixed]);
	return <input ref={ref} type="checkbox" className="checkbox review-checkbox" {...props} />;
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current;
		dialog?.showModal();
		return () => dialog?.close();
	}, []);
	return (
		<dialog
			ref={ref}
			className="modal"
			aria-label={title}
			onCancel={event => {
				event.preventDefault();
				close();
			}}
			onClick={event => {
				if (event.target === event.currentTarget) close();
			}}
		>
			<section className="modal-box">
				<div className="dialog-head">
					<h2>{title}</h2>
					<Button variant="icon" aria-label="關閉" onClick={close}>
						<XIcon size={19} />
					</Button>
				</div>
				{children}
			</section>
		</dialog>
	);
}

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

export function AddButton({ onClick, label = "新增記錄" }: { onClick: () => void; label?: string }) {
	return (
		<Button variant="primary" onClick={onClick}>
			<PlusIcon size={18} weight="bold" />
			{label}
		</Button>
	);
}

export function onRowToggle(event: MouseEvent<HTMLTableRowElement>, toggle: () => void) {
	if (event.target instanceof Element && !event.target.closest("button, a, input, select, textarea, label, summary, [contenteditable]") && !window.getSelection()?.toString()) {
		toggle();
	}
}
