import { realpathSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import { serveBackground } from "./server/backgrounds.ts";
import { localTls, workspace } from "./server/workspace.ts";

function localWorkspace(server: PreviewServer | ViteDevServer) {
	server.middlewares.use((req, res, next) => {
		if (req.url?.startsWith("/backgrounds/"))
			return serveBackground(
				join(server.config.root, "desktop", "backgrounds"),
				req,
				res,
			);
		next();
	});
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
				"**/.tools/**",
				"**/.firstcut-private/**",
				"**/*.sqlite*",
			],
		},
	},
	plugins: [
		{
			name: "vodloot-local-workspace",
			configureServer: localWorkspace,
			configurePreviewServer: localWorkspace,
		},
	],
});
