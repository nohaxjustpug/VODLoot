import assert from "node:assert/strict";

// Use the actual renderer and device client. Only the local desktop account,
// project and queue routes are fixtures. No access to the system clipboard.
export async function openDesktop(tab, origin, client) {
	const paths = {
		"/api/workspace-mode": { privateAccounts: true, activation: true },
		"/api/account/projects": { projects: [] },
		"/api/transcribe/queue": { jobs: [] },
	};
	await tab.route("**/api/**", async (route) => {
		const req = route.request();
		const url = new URL(req.url());
		if (url.origin !== origin) return route.fallback();
		if (req.method() === "POST" && url.pathname === "/api/account/activation") {
			const action = req.postDataJSON().action;
			if (!["start", "refresh"].includes(action)) return route.fallback();
			return route.fulfill({ json: await client.status(action) });
		}
		if (req.method() !== "GET") return route.fallback();
		if (url.pathname === "/api/account/session") {
			const grant = client.current();
			return route.fulfill({
				json: {
					account: { id: "fixture", email: "desktop@example.invalid" },
					usage: {
						plan: grant?.plan ?? "trial",
						tester: grant?.source === "tester",
					},
				},
			});
		}
		if (Object.hasOwn(paths, url.pathname))
			return route.fulfill({ json: paths[url.pathname] });
		return route.fallback();
	});
	await tab.goto(`${origin}/#desktop`);
	await tab.evaluate(() => {
		window.handoffs = [];
		document.addEventListener(
			"click",
			(event) => {
				const link = event.target.closest("#lic-open");
				if (!link) return;
				event.preventDefault();
				window.handoffs.push(link.href);
			},
			true,
		);
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (value) => {
					window.copied = value;
				},
			},
		});
	});
	await tab
		.getByRole("button", { name: "Connect account", exact: true })
		.click();
	await tab.locator("#lic-open").waitFor();
	const { code } = await client.status();
	assert.match(code, /^[A-Z2-9]{12}$/);
	const [link] = await tab.evaluate(() => window.handoffs);
	assert(link === `${origin}/#desktop/link/${code}`);
	await tab.locator("#lic-copy").click();
	assert(
		(await tab.evaluate(() => window.copied)) === code.match(/.{4}/g).join("-"),
	);
	return {
		link,
		code,
		async verifyActivation() {
			await tab.getByText("Tester · Free Pro", { exact: true }).waitFor();
			assert.equal(await tab.locator("#lic-open, .lic-code").count(), 0);
			assert.equal(await tab.evaluate(() => window.handoffs.length), 1);
			await tab.context().close();
		},
	};
}
