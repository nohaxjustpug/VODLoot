import {
	BlobSource,
	Conversion,
	Input,
	MkvOutputFormat,
	MovOutputFormat,
	MP4,
	Mp4OutputFormat,
	Output,
	StreamTarget,
	WEBM,
	WebMOutputFormat,
} from "mediabunny";
import type { VideoFormat } from "./video-export.ts";

// Long edits can exceed the browser's maximum ArrayBuffer size. Keep the
// movie in Blob chunks and patch the container index by slicing, not by
// materializing a second full-size buffer in the renderer.
export function movieTarget(signal: AbortSignal) {
	let parts: Blob[] = [];
	let length = 0;
	const target = new StreamTarget(
		new WritableStream({
			write({ position, data }) {
				signal.throwIfAborted();
				if (position < 0 || position > length)
					throw Error("Invalid movie file position.");
				const block = new Blob([data]);
				if (position === length) parts.push(block);
				else {
					const body = new Blob(parts);
					parts = [
						body.slice(0, position),
						block,
						body.slice(position + block.size),
					];
				}
				length = Math.max(length, position + block.size);
			},
		}),
		{ chunked: true, chunkSize: 4 * 1024 * 1024 },
	);
	return { target, blob: (type: string) => new Blob(parts, { type }) };
}

export async function finalizeMovie(
	raw: Blob,
	profile: VideoFormat,
	signal: AbortSignal,
) {
	signal.throwIfAborted();
	const format =
		profile.ext === "mov"
			? new MovOutputFormat({ fastStart: false })
			: profile.ext === "mp4"
				? new Mp4OutputFormat({ fastStart: false })
				: profile.ext === "webm"
					? new WebMOutputFormat()
					: new MkvOutputFormat();
	const input = new Input({
		formats: [MP4, WEBM],
		source: new BlobSource(raw),
	});
	const file = movieTarget(signal);
	const output = new Output({ format, target: file.target });
	try {
		const video = await input.getPrimaryVideoTrack();
		const audio = await input.getPrimaryAudioTrack();
		if (
			!video ||
			!audio ||
			(await video.getCodec()) !== profile.video ||
			(await audio.getCodec()) !== profile.audio ||
			(profile.video === "avc" &&
				!(await video.getCodecParameterString())?.startsWith("avc1."))
		) {
			throw Error(
				"The device did not produce the selected video and audio. Try another format.",
			);
		}
		// The recorder produces fragments. Reuse the encoded packets and
		// write the movie index and track durations for desktop players.
		const conversion = await Conversion.init({
			input,
			output,
			tracks: "primary",
			video: { codec: profile.video },
			audio: { codec: profile.audio },
			showWarnings: false,
		});
		if (
			!conversion.isValid ||
			conversion.discardedTracks.length ||
			conversion.utilizedTracks.length !== 2
		)
			throw Error("Couldn’t finish both tracks. Try another export format.");
		const cancel = () => {
			void conversion.cancel().catch(() => {});
		};
		signal.throwIfAborted();
		signal.addEventListener("abort", cancel, { once: true });
		try {
			await conversion.execute();
		} finally {
			signal.removeEventListener("abort", cancel);
		}
		signal.throwIfAborted();
		const result = file.blob(format.mimeType);
		if (!result.size)
			throw Error("No video was produced. Choose a longer cut.");
		return result;
	} finally {
		input.dispose();
	}
}
