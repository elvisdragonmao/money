import { useState } from "react";
import { api } from "@/data/server";
import type { SyncChallenge, SyncTrace } from "@/data/syncJob";
import { formatSyncTime, SyncTimeline } from "@/features/sync/SyncTimeline";
import { Button, Dialog, Field } from "@/ui/components";

export default function SyncVerification({ job, challenge, name, remaining, events }: { job: string; challenge: SyncChallenge; name: string; remaining: number; events: SyncTrace }) {
	const [sending, setSending] = useState(false);
	const [error, setError] = useState("");
	const [imageError, setImageError] = useState(false);
	const path = `/api/sync/jobs/${job}/challenges/${challenge.id}`;
	const label = challenge.kind === "sms" ? "簡訊驗證碼" : challenge.kind === "image" ? "圖形驗證碼" : "App 驗證";
	const sent = events.some(event => event.step === "sms_reported");
	async function respond(code?: string) {
		if (sending) return;
		setSending(true);
		setError("");
		try {
			await api(path, "POST", code === undefined ? null : { code });
		} catch (error) {
			setError(error instanceof Error ? error.message : "無法送出驗證");
			setSending(false);
		}
	}
	return (
		<Dialog title={`${name} · ${label}`} close={() => void respond()}>
			<form
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					const code = challenge.kind === "app" ? "approved" : String(new FormData(event.currentTarget).get("code") ?? "");
					void respond(code);
				}}
			>
				{remaining > 1 && <p role="status">另外有 {remaining - 1} 個來源等待驗證</p>}
				{challenge.kind === "sms" && (
					<p className="sync-verification-note">
						{sent ? "銀行頁面顯示已送出簡訊。" : "銀行頁面尚未確認簡訊已送出。"} 驗證期限 {formatSyncTime(challenge.expiresAt)}。
					</p>
				)}
				{challenge.kind === "image" && <img className="mx-auto max-h-36 max-w-full object-contain" src={`${path}/image`} alt={`${name}驗證圖片`} onError={() => setImageError(true)} />}
				{imageError && (
					<p className="form-error" role="alert">
						無法顯示驗證圖片
					</p>
				)}
				{challenge.kind === "app" ? (
					<p>請在官方 App 完成核准，再回來繼續。</p>
				) : (
					<Field label={label}>
						<input
							className="input field-control"
							name="code"
							type="text"
							inputMode={challenge.kind === "sms" ? "numeric" : "text"}
							autoComplete={challenge.kind === "sms" ? "one-time-code" : "off"}
							autoCapitalize="none"
							spellCheck={false}
							maxLength={16}
							autoFocus
							required
							disabled={sending}
						/>
					</Field>
				)}
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				{events.length > 0 && (
					<details className="sync-verification-log" open={challenge.kind === "sms" || undefined}>
						<summary>查看同步步驟</summary>
						<SyncTimeline events={events} />
					</details>
				)}
				<div className="form-actions">
					<Button variant="quiet" disabled={sending} onClick={() => void respond()}>
						略過此來源
					</Button>
					<Button variant="primary" type="submit" disabled={sending || imageError}>
						{sending ? "處理中…" : challenge.kind === "app" ? "已核准，繼續" : "送出驗證碼"}
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
