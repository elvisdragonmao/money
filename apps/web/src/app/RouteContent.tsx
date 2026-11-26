import { motion } from "motion/react";
import { type ReactNode, useLayoutEffect } from "react";

/** Wraps each page: scrolls to the top on mount and fades the page in. */
export function RouteContent({ children, reducedMotion }: { children: ReactNode; reducedMotion: boolean }) {
	useLayoutEffect(() => {
		window.scrollTo(0, 0);
	}, []);
	return (
		<motion.div className="route-content" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.14 }}>
			{children}
		</motion.div>
	);
}
