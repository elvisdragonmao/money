import { useState } from "react";
import { api } from "@/api/client";
import type { SyncChallenge, SyncTrace } from "@em-money/core/syncJob";
import { formatSyncTime, SyncTimeline } from "@/features/sync/SyncTimeline";
import { Button, Dialog, Field, TextInput } from "@/ui/components";

export default function SyncVerification({ job, challenge, name, remaining, events }: { job: string; challenge: SyncChallenge; name: string; remaining: number; events: SyncTrace }) {
	const [sending, setSending] = useState(false);
	const [error, setError] = useState("");
	const [imageError, setImageError] = useState(false);
	const path = `/api/sync/jobs/${job}/challenges/${challenge.id}`;
	const oauth = challenge.kind === "oauth";
	const approval = oauth || challenge.kind === "app" || challenge.kind === "email" || challenge.kind === "passkey";
	const label = { oauth: "MCP 授權", totp: "驗證器代碼", sms: "簡訊驗證碼", image: "圖形驗證碼", app: "App 驗證", email: "郵件核准新裝置", email_code: "電子郵件驗證碼", passkey: "通行密鑰驗證" }[
		challenge.kind
	];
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
		<Dialog title={`${name} · ${label}`} close={() => void respond()} dismissible={false}>
			<form
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					if (oauth) return;
					const code = approval ? "approved" : String(new FormData(event.currentTarget).get("code") ?? "");
					void respond(code);
				}}
			>
				{remaining > 1 && <p role="status">另外有 {remaining - 1} 個來源等待驗證</p>}
				{challenge.kind === "sms" && (
					<p className="sync-verification-note">
						{sent ? "銀行頁面顯示已送出簡訊。" : "銀行頁面尚未確認簡訊已送出。"} 驗證期限 {formatSyncTime(challenge.expiresAt)}。
					</p>
				)}
				{challenge.kind === "totp" && <p className="sync-verification-note">請輸入驗證應用程式目前顯示的六碼代碼。</p>}
				{challenge.kind === "email_code" && <p className="sync-verification-note">請輸入平台寄至電子郵件的六碼登入驗證碼。驗證期限 {formatSyncTime(challenge.expiresAt)}。</p>}
				{challenge.kind === "image" && <img className="mx-auto max-h-36 max-w-full object-contain" src={`${path}/image`} alt={`${name}驗證圖片`} onError={() => setImageError(true)} />}
				{imageError && (
					<p className="form-error" role="alert">
						無法顯示驗證圖片
					</p>
				)}
				{oauth ? (
					<div>
						<a className="control control-primary" href={challenge.authorizationUrl} target="_blank" rel="noopener noreferrer">
							開啟 ether.fi 官方授權
						</a>
						<p>在官方頁面完成授權後，同步會自動繼續。</p>
					</div>
				) : approval ? (
					<p>
						{challenge.kind === "passkey"
							? "請在平台開啟的驗證視窗完成通行密鑰認證，再回來繼續。"
							: challenge.kind === "email"
								? "請在這台裝置開啟銀行寄來的郵件，核准新裝置後再回來繼續。"
								: "請在官方 App 完成核准，再回來繼續。"}
					</p>
				) : (
					<Field label={label}>
						<TextInput
							name="code"
							type="text"
							inputMode={challenge.kind === "sms" || challenge.kind === "email_code" || challenge.kind === "totp" ? "numeric" : "text"}
							autoComplete={challenge.kind === "sms" || challenge.kind === "email_code" || challenge.kind === "totp" ? "one-time-code" : "off"}
							autoCapitalize="none"
							spellCheck={false}
							maxLength={challenge.kind === "email_code" || challenge.kind === "totp" ? 6 : 16}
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
					{!oauth && (
						<Button variant="primary" type="submit" disabled={sending || imageError}>
							{sending ? "處理中…" : approval ? "已核准，繼續" : "送出驗證碼"}
						</Button>
					)}
				</div>
			</form>
		</Dialog>
	);
}
