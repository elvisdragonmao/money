import type { ReactNode } from "react";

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

export function PanelTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
	return (
		<div className="panel-title">
			<h2>{children}</h2>
			{actions}
		</div>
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

export function Badge({ tone = "grey", children }: { tone?: string; children: ReactNode }) {
	return <span className={`badge pill tone-${tone}`}>{children}</span>;
}

export function Glyph({ tone = "grey", children }: { tone?: string; children: ReactNode }) {
	return (
		<span aria-hidden="true" className={`glyph tone-${tone}`}>
			{children}
		</span>
	);
}
