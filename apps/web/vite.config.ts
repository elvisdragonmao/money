import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { modelCatalog } from "./server/modelCatalog.ts";

export default defineConfig({
	plugins: [
		modelCatalog(),
		react(),
		tailwindcss(),
		VitePWA({
			registerType: "autoUpdate",
			manifest: {
				name: "em$ 記帳",
				short_name: "em$",
				lang: "zh-Hant",
				theme_color: "#f7f7f2",
				background_color: "#f7f7f2",
				display: "standalone",
				icons: [
					{ src: "icon-192.png", sizes: "192x192", type: "image/png" },
					{ src: "icon-512.png", sizes: "512x512", type: "image/png" },
					{ src: "icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
				]
			},
			workbox: { navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/mcp(?:\/|$)/], globPatterns: ["**/*.{js,css,html,png,svg,woff2}"] }
		})
	],
	build: {
		rolldownOptions: {
			output: {
				strictExecutionOrder: true,
				codeSplitting: {
					groups: [
						{
							name: "react-core",
							test: /[\/]node_modules[\/](react|react-dom|scheduler)[\/]/,
							includeDependenciesRecursively: false
						},
						{
							name: "chart-renderer",
							test: /[\/]node_modules[\/]zrender[\/]/,
							includeDependenciesRecursively: false
						}
					]
				}
			}
		}
	},
	resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } }
});
