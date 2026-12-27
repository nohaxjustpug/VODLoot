import { realpathSync } from "node:fs";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import { localTls, workspace } from "./server/workspace.ts";

function localWorkspace(server: PreviewServer | ViteDevServer) {
	server.middlewares.use(
		workspace(
			realpathSync(server.config.root),
			server.httpServer,
			"ws" in server,
		),
	);
}
const https = localTls();

export default defineConfig({
	preview: { https },
	server: {
		https,
		fs: {
			allow: [realpathSync(process.cwd())],
			deny: [
				".env",
				".env.*",
				"*.{crt,pem}",
				"**/.git/**",
				"**/.firstcut-private/**",
				"**/*.sqlite*",
			],
		},
	},
	plugins: [
		{
			name: "firstcut-local-workspace",
			configureServer: localWorkspace,
			configurePreviewServer: localWorkspace,
		},
	],
});
