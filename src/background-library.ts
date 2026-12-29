export type Background = {
	id: string;
	title: string;
	category: string;
	seconds: number;
	ownerOnly: boolean;
};

// Set at build time in the two desktop bundles. Ordinary builds and local
// browser sessions contain only the reviewed, redistributable collection.
declare const __VODLOOT_OWNER_CLIPS__: readonly Background[] | undefined;
const ownerClips =
	typeof __VODLOOT_OWNER_CLIPS__ === "undefined"
		? []
		: (__VODLOOT_OWNER_CLIPS__ ?? []);
export const backgrounds: readonly Background[] = [
	...ownerClips,
	{
		id: "drop",
		title: "Drop",
		category: "More",
		seconds: 18,
		ownerOnly: false,
	},
	{
		id: "garden",
		title: "Garden",
		category: "More",
		seconds: 27,
		ownerOnly: false,
	},
];

const byId = new Map(backgrounds.map((clip) => [clip.id, clip]));
export const backgroundById = (id: string) => byId.get(id);
export const isBackground = (id: unknown): id is string =>
	typeof id === "string" && (id === "file" || byId.has(id));
export const defaultBackground = backgrounds[0].id;
export function initialOffset(id: string) {
	return id === "drop" ? 64 : id === "garden" ? 48 : 0;
}
