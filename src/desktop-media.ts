import type { ShortSettings } from "./short-render.ts";

type Role = "source" | "background";
export type LocalVideo = {
	url: string;
	name: string;
	size: number;
	fingerprint: string;
};
interface LocalLibrary {
	link(id: string, role: Role, file: File): Promise<boolean>;
	lookup(id: string, role: Role): Promise<Omit<LocalVideo, "url"> | null>;
	remove(id: string, role?: Role): Promise<boolean>;
	settings(id: string): Promise<unknown>;
	save(id: string, settings: ShortSettings): Promise<boolean>;
}
declare global {
	interface Window {
		readonly vodlootMedia?: LocalLibrary;
	}
}

export function mediaAvailable() {
	return typeof window !== "undefined" && !!window.vodlootMedia;
}
export async function linkVideo(id: string, role: Role, file: File) {
	if (!mediaAvailable()) return false;
	try {
		return (await window.vodlootMedia?.link(id, role, file)) === true;
	} catch {
		return false;
	}
}

export async function linkedVideo(
	id: string,
	role: Role,
): Promise<LocalVideo | null> {
	if (!mediaAvailable()) return null;
	const entry = await window.vodlootMedia?.lookup(id, role);
	if (!entry) return null;
	// Ephemeral loopback origin, protected by the desktop device and session.
	return {
		...entry,
		url: `/api/desktop/media/${encodeURIComponent(id)}/${role}`,
	};
}

export async function unlinkVideo(id: string, role?: Role): Promise<void> {
	if (!mediaAvailable()) return;
	if (!(await window.vodlootMedia?.remove(id, role)))
		throw Error("Could not clear saved video links.");
}

export async function savedStyle(id: string): Promise<unknown> {
	return mediaAvailable() ? window.vodlootMedia?.settings(id) : null;
}
export async function saveStyle(
	id: string,
	style: ShortSettings,
): Promise<boolean> {
	if (!mediaAvailable()) return false;
	try {
		return (await window.vodlootMedia?.save(id, style)) === true;
	} catch {
		return false;
	}
}
