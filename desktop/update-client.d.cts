export type UpdateInfo = Readonly<{
	version: string;
	name: string;
	bytes: number;
	sha256: string;
}>;
type Platform = "windows" | "mac";
type UpdateManifest = UpdateInfo &
	Readonly<{
		aud: "vodloot-desktop-update-v1";
		channel: "beta";
		platform: Platform;
		arch: "x64" | "arm64";
	}>;
export function verifyManifest(
	envelope: unknown,
	publicKey: string | Buffer,
	platform: Platform,
): UpdateManifest;
export function createUpdater(options: {
	publicKey: string | Buffer;
	currentVersion: string;
	directory: string;
	platform?: NodeJS.Platform;
	arch?: string;
}): {
	check(token: string, signal?: AbortSignal): Promise<UpdateInfo | null>;
	download(
		token: string,
		onProgress?: (received: number, total: number) => void,
		signal?: AbortSignal,
	): Promise<string>;
	verifiedPath(): Promise<string>;
	clear(): Promise<void>;
};
