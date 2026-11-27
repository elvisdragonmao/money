import { type ReactNode, useState } from "react";
import { Brand, Button, Dialog, Field, TextInput } from "@/ui/components";

function PasswordForm({ signIn, className, children }: { signIn: (password: string) => Promise<void>; className?: string; children?: ReactNode }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	return (
		<form
			className={className}
			onSubmit={event => {
				event.preventDefault();
				const password = String(new FormData(event.currentTarget).get("password") ?? "");
				setPending(true);
				setError("");
				void signIn(password)
					.catch(error => setError(error instanceof Error ? error.message : "無法登入"))
					.finally(() => setPending(false));
			}}
		>
			{children}
			<Field label="密碼">
				<TextInput name="password" type="password" autoComplete="current-password" required autoFocus />
			</Field>
			{error && (
				<p className="form-error" role="alert">
					{error}
				</p>
			)}
			<Button variant="primary" type="submit" disabled={pending}>
				{pending ? "登入中…" : "登入"}
			</Button>
		</form>
	);
}

export function Login({ signIn }: { signIn: (password: string) => Promise<void> }) {
	return (
		<main className="grid min-h-screen place-items-center px-5">
			<PasswordForm className="panel login-form" signIn={signIn}>
				<Brand />
				<h1>登入</h1>
			</PasswordForm>
		</main>
	);
}

/**
 * Asks for the password again over the current page when the session ends mid-use (the server restarted or the
 * login ran out), so the page, any open form and edits not yet saved are still there afterwards.
 */
export function Relogin({ signIn, parked }: { signIn: (password: string) => Promise<void>; parked: number }) {
	return (
		<Dialog title="重新登入" close={() => {}} dismissible={false}>
			<PasswordForm className="dialog-form" signIn={signIn}>
				<p>
					帳本服務重新啟動或登入已逾時，請再輸入一次密碼。登入後會留在這個畫面
					{parked ? `，並補存剛才的 ${parked} 筆修改` : ""}。
				</p>
			</PasswordForm>
		</Dialog>
	);
}
