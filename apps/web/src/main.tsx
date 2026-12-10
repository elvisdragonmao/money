import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/wght.css";
import { App } from "@/app/App";
import "@/styles/index.css";

import { trackLandingPage } from "./analytics";

trackLandingPage();

// After a deploy, an open tab may request code chunks the new service worker no longer serves. Reload once to get
// the current build; the timestamp guard prevents a reload loop if the chunk is genuinely missing.
window.addEventListener("vite:preloadError", event => {
	try {
		const last = Number(sessionStorage.getItem("em-money/preload-reload") ?? 0);
		if (Date.now() - last < 30_000) return;
		sessionStorage.setItem("em-money/preload-reload", String(Date.now()));
	} catch {
		return;
	}
	event.preventDefault();
	location.reload();
});

const client = new QueryClient();
createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={client}>
			<App />
		</QueryClientProvider>
	</StrictMode>
);
