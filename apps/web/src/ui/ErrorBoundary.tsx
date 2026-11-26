import { Component, type ReactNode } from "react";
import { Button } from "./primitives/Button";

/** Shows a recoverable message instead of unmounting the whole app when a page throws or its code fails to load. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
	state: { error?: Error } = {};
	static getDerivedStateFromError(error: Error) {
		return { error };
	}
	render() {
		if (!this.state.error) return this.props.children;
		return (
			<div className="loading-state" role="alert">
				<p>這個頁面無法顯示，可能是帳本已更新到新版本。</p>
				<Button onClick={() => location.reload()}>重新載入</Button>
			</div>
		);
	}
}
