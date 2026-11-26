import { type FormEvent, useRef, useState } from "react";
import type { Workspace } from "@em-money/core/model";
import { maxScreenshotBatchBytes, maxScreenshotBytes, maxScreenshots, screenshotTypes, walletNames, type WalletSource } from "@em-money/core/walletImports";
import { Button, Dialog, type Notify } from "@/ui/components";

export type UploadWalletScreenshots = (source: WalletSource, files: File[]) => Promise<{ imported: number; duplicates: number; unreadable: number }>;

export default function WalletScreenshotDialog({
	source,
	ai,
	upload,
	close,
	notify
}: {
	source: WalletSource;
	ai: Workspace["ai"];
	upload?: UploadWalletScreenshots;
	close: () => void;
	notify: Notify;
}) {
	const [files, setFiles] = useState<File[]>([]);
	const chooser = useRef<HTMLInputElement>(null);
	const dragDepth = useRef(0);
	const [dragging, setDragging] = useState(false);
	const [sending, setSending] = useState(false);
	const [error, setError] = useState("");
	const configured = ai && ai.provider !== "off" && ai.model;
	function selectFiles(selection: File[]) {
		if (!selection.length) return;
		const next = [...files, ...selection];
		if (next.length > maxScreenshots || next.some(file => file.size > maxScreenshotBytes) || next.reduce((sum, file) => sum + file.size, 0) > maxScreenshotBatchBytes) {
			setError("每批最多 12 張，單張 5 MB，合計 15 MB。");
			return;
		}
		if (next.some(file => !(screenshotTypes as readonly string[]).includes(file.type))) {
			setError("請選擇 PNG、JPG 或 WebP 截圖。");
			return;
		}
		setError("");
		setFiles(next);
	}
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!upload || !configured || !files.length || sending) return;
		setError("");
		setSending(true);
		try {
			const result = await upload(source, files);
			const notes = [result.duplicates ? `略過 ${result.duplicates} 筆重複` : "", result.unreadable ? `${result.unreadable} 筆無法辨識` : ""].filter(Boolean);
			const message = result.imported ? `已匯入 ${result.imported} 筆至每日核對` : "沒有可匯入的新交易";
			notify([message, ...notes].join(" · "));
			close();
		} catch (error) {
			setError(error instanceof Error ? error.message : "無法辨識截圖");
		} finally {
			setSending(false);
		}
	}
	return (
		<Dialog
			title={`${walletNames[source]} · 上傳截圖`}
			close={() => {
				if (!sending) close();
			}}
		>
			<form className="dialog-form" onSubmit={submit} aria-busy={sending}>
				{configured && upload ? (
					<p>使用 {ai.model} 辨識，交易會進入每日核對。</p>
				) : upload ? (
					<p>
						請先在{" "}
						<a className="text-(--lime) underline" href="#/settings" onClick={close}>
							AI 設定
						</a>{" "}
						選擇模型並儲存。
					</p>
				) : (
					<p>請從正式帳本開啟此頁以上傳截圖。</p>
				)}
				<div
					role="group"
					aria-label="截圖上傳區"
					aria-disabled={!upload || sending}
					className={`rounded-(--radius-card) border-2 border-dashed px-5 py-8 text-center transition-colors motion-reduce:transition-none ${dragging ? "border-(--lime) bg-(--lime)/10" : "border-(--line-soft) bg-(--inset)/30"}`}
					onDragEnter={event => {
						event.preventDefault();
						if (!upload || sending || !event.dataTransfer.types.includes("Files")) return;
						dragDepth.current++;
						setDragging(true);
					}}
					onDragOver={event => {
						event.preventDefault();
						event.dataTransfer.dropEffect = !upload || sending ? "none" : "copy";
					}}
					onDragLeave={event => {
						event.preventDefault();
						dragDepth.current = Math.max(0, dragDepth.current - 1);
						if (!dragDepth.current) setDragging(false);
					}}
					onDrop={event => {
						event.preventDefault();
						dragDepth.current = 0;
						setDragging(false);
						if (upload && !sending) selectFiles(Array.from(event.dataTransfer.files));
					}}
				>
					<p className="font-medium">{dragging ? "放開以加入截圖" : "拖曳截圖至此"}</p>
					<Button className="my-3" onClick={() => chooser.current?.click()} disabled={!upload || sending}>
						選擇截圖
					</Button>
					<p className="muted" aria-live="polite">
						{files.length ? `已選 ${files.length} 張` : "PNG、JPG 或 WebP"}
					</p>
					<input
						ref={chooser}
						type="file"
						aria-label="交易截圖"
						tabIndex={-1}
						multiple
						accept={screenshotTypes.join(",")}
						className="sr-only"
						disabled={!upload || sending}
						onChange={event => {
							selectFiles(Array.from(event.currentTarget.files ?? []));
							event.currentTarget.value = "";
						}}
					/>
				</div>
				{files.length > 0 && (
					<ul className="max-h-44 overflow-y-auto" aria-label="已選截圖">
						{files.map((file, index) => (
							<li key={`${index}-${file.name}`} className="flex items-center justify-between gap-3 border-b border-(--line-soft) py-1.5">
								<span className="min-w-0 truncate">{file.name}</span>
								<Button variant="quiet" disabled={sending} aria-label={`移除 ${file.name}`} onClick={() => setFiles(current => current.filter((_, i) => i !== index))}>
									移除
								</Button>
							</li>
						))}
					</ul>
				)}
				{error && (
					<p className="form-error" role="alert">
						{error}
					</p>
				)}
				<div className="form-actions">
					<Button disabled={sending} onClick={close}>
						取消
					</Button>
					<Button variant="primary" type="submit" disabled={!upload || !configured || !files.length || sending}>
						{sending ? "辨識中…" : files.length ? `辨識並匯入 ${files.length} 張` : "辨識並匯入"}
					</Button>
				</div>
			</form>
		</Dialog>
	);
}
