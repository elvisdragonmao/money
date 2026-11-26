import { useEffect } from "react";
import { Brand, Button } from "@/ui/components";
import { navigation } from "./navigation";

type SidebarProps = {
	activeId?: string;
	pending: number;
	syncErrors: number;
	open: boolean;
	setOpen: (open: boolean) => void;
	logout: () => void;
};

/** Main navigation. On narrow screens it is a drawer that traps focus while open. */
export function Sidebar({ activeId, pending, syncErrors, open, setOpen, logout }: SidebarProps) {
	useDrawerFocus(open, () => setOpen(false));
	const close = () => setOpen(false);
	return (
		<>
			{open && <button type="button" aria-label="關閉選單" tabIndex={-1} className="nav-backdrop" onClick={close} />}
			<aside className={`sidebar ${open ? "sidebar-open" : ""}`} id="workspace-nav">
				<div className="sidebar-top">
					<a href="#/overview" aria-label="em$ 財務總覽" onClick={close}>
						<Brand />
					</a>
					<Button className="mobile-close" variant="icon" aria-label="關閉導覽" onClick={close}>
						關閉
					</Button>
				</div>
				<nav aria-label="主要導覽">
					{navigation.map(({ id, label }) => (
						<a
							key={id}
							href={`#/${id}`}
							aria-current={activeId === id ? "page" : undefined}
							className={`${activeId === id ? "nav-active" : ""} ${id === "sync" ? "nav-secondary" : ""}`}
							onClick={close}
						>
							<span>{label}</span>
							{id === "review" && pending > 0 && <span className="nav-count">{pending}</span>}
							{id === "sync" && syncErrors > 0 && (
								<span className="badge badge-warning sync-error-count" aria-label={`${syncErrors} 個排程同步失敗`}>
									{syncErrors}
								</span>
							)}
						</a>
					))}
				</nav>
				<div className="sidebar-bottom">
					<Button variant="quiet" onClick={logout}>
						Logout
					</Button>
				</div>
			</aside>
		</>
	);
}

function useDrawerFocus(open: boolean, close: () => void) {
	useEffect(() => {
		if (!open) return;
		const drawer = document.querySelector<HTMLElement>(".sidebar");
		const controls = drawer?.querySelectorAll<HTMLElement>("a, button");
		const trigger = document.querySelector<HTMLButtonElement>(".mobile-toggle");
		drawer?.querySelector<HTMLButtonElement>(".mobile-close")?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") close();
			if (event.key !== "Tab" || !controls?.length) return;
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			}
			if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		};
		const desktop = window.matchMedia("(min-width: 971px)");
		const hideOnDesktop = () => {
			if (desktop.matches) close();
		};
		window.addEventListener("keydown", onKey);
		desktop.addEventListener("change", hideOnDesktop);
		return () => {
			window.removeEventListener("keydown", onKey);
			desktop.removeEventListener("change", hideOnDesktop);
			trigger?.focus();
		};
		// Depends on `open` only: close just flips state, and re-running on every render would move focus back to the close button.
	}, [open]);
}
