import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import { ownerFootage } from "./desktop/owner-footage.mjs";
import { createBackgroundServer } from "./server/backgrounds.ts";
import { localTls, workspace } from "./server/workspace.ts";

// Optional, local-only preview of the same validated assets as the apps.
const catalog = join(process.cwd(), ".tools", "starter-024");
const library =
	process.env.VODLOOT_PREVIEW_LIBRARY === "1" &&
	existsSync(join(catalog, "choices.json"))
		? ownerFootage(catalog)
		: undefined;
const serveBackground = createBackgroundServer(library?.clips ?? []);

function localWorkspace(server: PreviewServer | ViteDevServer) {
	server.middlewares.use((req, res, next) => {
		if (req.url?.startsWith("/backgrounds/"))
			return serveBackground(
				library?.folder ?? join(catalog, "footage"),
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
	define: { __VODLOOT_OWNER_CLIPS__: JSON.stringify(library?.clips ?? []) },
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
