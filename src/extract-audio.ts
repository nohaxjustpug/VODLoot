import {
	BlobSource,
	BufferTarget,
	EncodedAudioPacketSource,
	EncodedPacketSink,
	Input,
	type InputAudioTrack,
	MP4,
	Mp4OutputFormat,
	Output,
	QTFF,
} from "mediabunny";
import { maxRecordingBytes, maxRecordingMinutes } from "./recording-limits.ts";

// Only compressed sound goes into the output buffer. A high-bitrate or
// malformed track can exceed a sensible browser budget even in a short clip.
const audioByteLimit = 128 * 1024 ** 2;
export class RecordingLimitError extends Error {
	constructor(minutes: number) {
		super(
			`This recording exceeds your ${minutes}-minute limit. Trim it or split it into shorter files and try again.`,
		);
	}
}

// Use actual packet timing, not a container's approximate duration. An AAC
// encoder may pad the final packet past the last frame of an on-limit video.
export async function audioTiming(
	input: Input,
	track: InputAudioTrack,
	minutes: number,
) {
	const limit = minutes * 60;
	const end = await track.computeDuration();
	if (!Number.isFinite(end) || end <= 0) throw new Error();
	const video = await input.getPrimaryVideoTrack();
	const videoEnd = await video?.getDurationFromMetadata();
	if (end > limit) {
		if (
			!videoEnd ||
			videoEnd > limit ||
			end - videoEnd > 0.1 ||
			(await track.getCodec()) !== "aac"
		)
			throw new RecordingLimitError(minutes);
		const last = await new EncodedPacketSink(track).getPacket(Infinity, {
			metadataOnly: true,
		});
		if (
			!last ||
			last.timestamp >= videoEnd ||
			last.timestamp + last.duration < videoEnd
		)
			throw new RecordingLimitError(minutes);
	}
	return { end, videoEnd };
}

/**
 * Copy the primary AAC track locally, without decoding video or re-encoding
 * audio. A null result leaves the choice of fallback with the caller.
 */
export async function extractAudio(
	file: File,
	signal: AbortSignal,
	onProgress: (percent: number) => void,
	minutes: number = maxRecordingMinutes,
): Promise<File | null> {
	signal.throwIfAborted();
	if (
		!/\.(mp4|mov)$/i.test(file.name) ||
		!file.size ||
		file.size > maxRecordingBytes
	)
		return null;

	const input = new Input({
		formats: [MP4, QTFF],
		source: new BlobSource(file),
	});
	const dispose = () => input.dispose();
	signal.addEventListener("abort", dispose, { once: true });
	const output = new Output({
		format: new Mp4OutputFormat({ fastStart: false }),
		target: new BufferTarget(),
	});
	try {
		onProgress(0);
		const track = await input.getPrimaryAudioTrack();
		if (!track || (await track.getCodec()) !== "aac") return null;
		const decoderConfig = await track.getDecoderConfig();
		if (!decoderConfig) return null;
		const { end, videoEnd } = await audioTiming(input, track, minutes);
		const durationLimit = minutes * 60;
		// A 90-minute AAC track at 48 kHz already exceeds 250,000 packets.
		const packetLimit = Math.ceil((250_000 * minutes) / maxRecordingMinutes);
		const source = new EncodedAudioPacketSource("aac");
		output.addAudioTrack(source);
		await output.start();
		let bytes = 0;
		let count = 0;
		let progress = 0;
		let previousEnd = 0;
		let lastYield = performance.now();
		const sample = 1 / decoderConfig.sampleRate;
		for await (const packet of new EncodedPacketSink(track).packets()) {
			signal.throwIfAborted();
			bytes += packet.byteLength;
			count++;
			const packetEnd = packet.timestamp + packet.duration;
			if (
				bytes > audioByteLimit ||
				count > packetLimit ||
				packet.duration <= 0 ||
				!Number.isFinite(packetEnd) ||
				packetEnd > end + sample ||
				(count > 1 && Math.abs(packet.timestamp - previousEnd) > sample)
			)
				return null;
			previousEnd = packetEnd;

			// Keep negative timestamps (AAC encoder priming). If the final
			// packet straddles the picture end, trim just its padding, so
			// an on-limit export stays within the allowance.
			const trim =
				videoEnd &&
				packet.timestamp < videoEnd &&
				videoEnd < packetEnd &&
				Math.abs(packetEnd - end) < sample;
			if ((trim ? videoEnd : packetEnd) > durationLimit)
				throw new RecordingLimitError(minutes);
			await source.add(
				trim ? packet.clone({ duration: videoEnd - packet.timestamp }) : packet,
				{ decoderConfig },
			);
			const percent = Math.min(99, Math.floor((packetEnd / end) * 100));
			if (percent > progress) {
				progress = percent;
				onProgress(progress);
			}
			// Cached packets can otherwise keep the browser busy between reads.
			if (performance.now() - lastYield > 32) {
				await new Promise((resolve) => setTimeout(resolve, 0));
				lastYield = performance.now();
			}
		}
		signal.throwIfAborted();
		if (!bytes || Math.abs(previousEnd - end) > sample) return null;
		await output.finalize();
		signal.throwIfAborted();
		const buffer = output.target.buffer;
		if (!buffer || buffer.byteLength > audioByteLimit) return null;
		const audio = new File([buffer], "audio.m4a", { type: "audio/mp4" });
		onProgress(100);
		signal.throwIfAborted();
		return audio;
	} catch (error) {
		signal.throwIfAborted();
		if (error instanceof RecordingLimitError) throw error;
		return null;
	} finally {
		signal.removeEventListener("abort", dispose);
		dispose();
		if (output.state === "started") await output.cancel();
	}
}
