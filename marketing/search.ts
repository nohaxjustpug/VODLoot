// The build stores .html files, but people share the extensionless Netlify URLs.
export function pagePath(file: string) {
	return file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`;
}

export function searchTags(origin: string | undefined, file: string) {
	if (!origin) return '<meta name="robots" content="noindex,nofollow">';
	const url = origin + pagePath(file);
	const tags = [
		`<link rel="canonical" href="${url}">`,
		`<meta property="og:url" content="${url}">`,
	];
	if (file === "index.html") {
		// Only the validated public origin enters this data block.
		const name = JSON.stringify({
			"@context": "https://schema.org",
			"@type": "WebSite",
			name: "VODLoot",
			url,
		});
		tags.push(`<script type="application/ld+json">${name}</script>`);
	}
	return tags.join("\n ");
}
