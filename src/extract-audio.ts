import {
	BlobSource,
	BufferTarget,
	EncodedAudioPacketSource,
	EncodedPacketSink,
	Input,
	MP4,
	Mp4OutputFormat,
	Output,
	QTFF,
} from "mediabunny";
import { maxRecordingBytes, maxRecordingMinutes } from "./recording-limits.ts";

// Only compressed sound goes into the output buffer. A high-bitrate or
// malformed track can exceed a sensible browser budget even in a short clip.
const audioByteLimit = 128 * 1024 ** 2;
const durationLimit = maxRecordingMinutes * 60;

/**
 * Copy the primary AAC track locally, without decoding video or re-encoding
 * audio. A null result leaves the choice of fallback with the caller.
 */
export async function extractAudio(
	file: File,
	signal: AbortSignal,
	onProgress: (percent: number) => void,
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
		const end = await track.getDurationFromMetadata();
		if (!decoderConfig || !end || end <= 0 || end > durationLimit + 1)
			return null;

		const video = await input.getPrimaryVideoTrack();
		const videoEnd = await video?.getDurationFromMetadata();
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
				count > 250_000 ||
				packet.duration <= 0 ||
				!Number.isFinite(packetEnd) ||
				packetEnd > end + sample ||
				(count > 1 && Math.abs(packet.timestamp - previousEnd) > sample)
			)
				return null;
			previousEnd = packetEnd;

			// Keep negative timestamps (AAC encoder priming). If the final
			// packet straddles the picture end, trim just its padding, so
			// a 30-minute export doesn't become 30 minutes plus a fraction.
			const trim =
				videoEnd &&
				packet.timestamp < videoEnd &&
				videoEnd < packetEnd &&
				Math.abs(packetEnd - end) < sample;
			if ((trim ? videoEnd : packetEnd) > durationLimit) return null;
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
	} catch {
		signal.throwIfAborted();
		return null;
	} finally {
		signal.removeEventListener("abort", dispose);
		dispose();
		if (output.state === "started") await output.cancel();
	}
}
