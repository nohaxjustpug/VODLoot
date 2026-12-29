export type Background = {
	id: string;
	title: string;
	category: string;
	seconds: number;
};

// Only desktop bundles and the local editor with the separately provisioned
// media pack receive the catalogue. A source-only checkout can use My video.
declare const __VODLOOT_OWNER_CLIPS__: readonly Background[] | undefined;
export const backgrounds: readonly Background[] =
	typeof __VODLOOT_OWNER_CLIPS__ === "undefined"
		? []
		: (__VODLOOT_OWNER_CLIPS__ ?? []);

const byId = new Map(backgrounds.map((clip) => [clip.id, clip]));
export const backgroundById = (id: string) => byId.get(id);
export const isBackground = (id: unknown): id is string =>
	typeof id === "string" && (id === "file" || byId.has(id));
export const defaultBackground = backgrounds[0]?.id ?? "file";

// Only replace known retired choices. Keep the original edit intact until
// the user changes it, and let the caller validate the rest of the style.
const retired = new Set(["bounce", "rush", "skyline", "drop", "garden"]);
export function migrateBackground(raw: unknown) {
	if (
		raw &&
		typeof raw === "object" &&
		!Array.isArray(raw) &&
		"background" in raw &&
		typeof raw.background === "string" &&
		retired.has(raw.background)
	)
		return { ...raw, background: defaultBackground, offset: 0 };
	return raw;
}
