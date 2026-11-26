import { useState } from "react";
import { Brand, Button, Field } from "@/ui/components";

export function Login({ signIn }: { signIn: (password: string) => Promise<void> }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	return (
		<main className="grid min-h-screen place-items-center px-5">
			<form
				className="card panel login-form"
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
				<Brand />
				<h1>登入</h1>
				<Field label="密碼">
					<input className="input field-control" name="password" type="password" autoComplete="current-password" required />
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
		</main>
	);
}
