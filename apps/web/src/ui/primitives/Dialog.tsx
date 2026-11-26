import { XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";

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
			className="dialog"
			aria-label={title}
			onCancel={event => {
				event.preventDefault();
				close();
			}}
			onClick={event => {
				if (event.target === event.currentTarget) close();
			}}
		>
			<section className="dialog-panel">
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
