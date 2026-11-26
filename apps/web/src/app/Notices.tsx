import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/ui/components";

type Notice = { message: string; undo?: () => void; id: number };

/** One toast at a time; it hides itself after a few seconds (longer when it offers undo). */
export function useNotices() {
	const [notice, setNotice] = useState<Notice>();
	const nextId = useRef(0);
	useEffect(() => {
		if (!notice) return;
		const timeout = setTimeout(() => setNotice(undefined), notice.undo ? 10000 : 5500);
		return () => clearTimeout(timeout);
	}, [notice]);
	return {
		notice,
		notify: (message: string, undo?: () => void) => setNotice({ message, undo, id: ++nextId.current }),
		dismiss: () => setNotice(undefined)
	};
}

export function NoticeArea({ notice, notify, dismiss, reducedMotion }: ReturnType<typeof useNotices> & { reducedMotion: boolean }) {
	return (
		<div className="notice-area" aria-live="polite">
			<AnimatePresence initial={false}>
				{notice && (
					<motion.div
						key={notice.id}
						className="notice"
						initial={{ opacity: 0, y: reducedMotion ? 0 : 10 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0 }}
						transition={{ duration: reducedMotion ? 0 : 0.16 }}
					>
						<span>{notice.message}</span>
						{notice.undo && (
							<Button
								variant="quiet"
								onClick={() => {
									notice.undo?.();
									notify("已復原核對變更");
								}}
							>
								復原
							</Button>
						)}
						<Button variant="icon" aria-label="關閉通知" onClick={dismiss}>
							×
						</Button>
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
