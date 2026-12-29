export const formats = [
	{ id: "mp4", label: "MP4 · H.264", ext: "mp4", video: "avc", audio: "aac" },
	{
		id: "mov",
		label: "MOV · QuickTime",
		ext: "mov",
		video: "avc",
		audio: "aac",
	},
	{
		id: "mp4-hevc",
		label: "MP4 · HEVC",
		ext: "mp4",
		video: "hevc",
		audio: "aac",
	},
	{
		id: "mov-hevc",
		label: "MOV · HEVC",
		ext: "mov",
		video: "hevc",
		audio: "aac",
	},
	{ id: "webm", label: "WebM · VP9", ext: "webm", video: "vp9", audio: "opus" },
	{ id: "mkv", label: "MKV · VP9", ext: "mkv", video: "vp9", audio: "opus" },
] as const;
export type VideoFormat = (typeof formats)[number];
export type Quality = "compact" | "high" | "maximum";
export type FrameRate = 30 | 60;
export type Resolution = "edit" | "720" | "1080" | "2160";

// Capture an explicit video/audio pair. A bare video/mp4 can silently pick
// Opus, and the avc3 sample entry isn't playable on some Apple decoders.
export function recordingType(
	format: VideoFormat,
	width: number,
	height: number,
	fps: FrameRate,
	supports: (mime: string) => boolean,
) {
	const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
	const large = macroblocks > 8704 || macroblocks * fps > 522240;
	const types =
		format.video === "avc"
			? (large
					? ["avc1.640034", "avc1.420034"]
					: ["avc1.64002A", "avc1.42E02A"]
				).map((code) => `video/mp4;codecs=${code},mp4a.40.2`)
			: format.video === "hevc"
				? [`video/mp4;codecs=hvc1.1.6.L${large ? 153 : 123}.B0,mp4a.40.2`]
				: ["video/webm;codecs=vp9,opus"];
	return types.find(supports);
}

export function renderSize(
	[width, height]: [number, number],
	resolution: Resolution,
): [number, number] {
	if (!(width > 0 && height > 0 && Number.isFinite(width + height)))
		throw Error("Load a video before exporting.");
	const limit = resolution === "edit" ? 2160 : Number(resolution);
	// Preserve the framing. The editor never enlarges a small source just
	// to label it HD. A vertical render can explicitly request a UHD canvas.
	const scale = Math.min(
		1,
		limit / Math.min(width, height),
		Math.round((limit * 16) / 9) / Math.max(width, height),
	);
	const even = (n: number) => Math.max(2, 2 * Math.round((n * scale) / 2));
	return [even(width), even(height)];
}
export function rates(
	quality: Quality,
	width: number,
	height: number,
	fps: FrameRate,
) {
	const [base, sound] = {
		compact: [4, 128],
		high: [12, 192],
		maximum: [32, 320],
	}[quality];
	const pixels = (width * height) / (1920 * 1080);
	return {
		videoBitsPerSecond: Math.round(
			Math.min(150, Math.max(0.1, pixels) * (fps === 60 ? 1.5 : 1) * base) *
				1_000_000,
		),
		audioBitsPerSecond: sound * 1000,
	};
}
