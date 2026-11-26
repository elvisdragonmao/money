import { XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";

/**
 * A modal dialog. With `dismissible={false}` it ignores Escape and backdrop clicks and has no close button, for
 * prompts that must be answered explicitly (a dismissal would otherwise count as an answer).
 */
export function Dialog({ title, close, children, dismissible = true }: { title: string; close: () => void; children: ReactNode; dismissible?: boolean }) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current;
		dialog?.showModal();
		return () => dialog?.close();
	}, []);
	return (
		<dialog
			ref={ref}
			className="dialog"
			aria-label={title}
			onCancel={event => {
				event.preventDefault();
				if (dismissible) close();
			}}
			onClick={event => {
				if (dismissible && event.target === event.currentTarget) close();
			}}
		>
			<section className="dialog-panel">
				<div className="dialog-head">
					<h2>{title}</h2>
					{dismissible && (
						<Button variant="icon" aria-label="關閉" onClick={close}>
							<XIcon size={19} />
						</Button>
					)}
				</div>
				{children}
			</section>
		</dialog>
	);
}
