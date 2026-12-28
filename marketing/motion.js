import { reveal } from "./reveal.js";

reveal(
	document,
	[
		".lead",
		".download-copy",
		".download-preview",
		".download-help > *",
		".desk",
		".workflow > div",
		".workflow li",
		".paths > *",
		".plan-summary > :is(div, article)",
		".offer",
		".page > h1",
		".page > .intro",
		".measure > h2",
		".program > section",
		".program li",
		"footer",
	].join(","),
);
