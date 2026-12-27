import {
	BlobSource,
	BufferTarget,
	Conversion,
	Input,
	MP3,
	MP4,
	Output,
	QTFF,
	WAVE,
	WavOutputFormat,
} from "mediabunny";
import { maxRecordingMinutes } from "./recording-limits.ts";

export async function prepareSpeech(
	file: File,
	signal: AbortSignal,
	onProgress: (p: number) => void,
) {
	signal.throwIfAborted();
	const input = new Input({
		formats: [MP4, QTFF, MP3, WAVE],
		source: new BlobSource(file),
	});
	const target = new BufferTarget();
	const output = new Output({ format: new WavOutputFormat(), target });
	const limit = maxRecordingMinutes * 60;
	let conversion: Conversion | undefined;
	const stop = () => {
		void conversion?.cancel().catch(() => {});
		input.dispose();
	};
	signal.addEventListener("abort", stop, { once: true });
	try {
		const track = await input.getPrimaryAudioTrack();
		if (!track) throw new Error();
		const duration = await track.computeDuration();
		if (!Number.isFinite(duration) || duration <= 0) throw new Error();
		if (duration > limit + 0.1) throw new RangeError();
		conversion = await Conversion.init({
			input,
			output,
			tags: {},
			video: { discard: true },
			audio: (t) =>
				t === track
					? {
							codec: "pcm-s16",
							numberOfChannels: 1,
							sampleRate: 16000,
							forceTranscode: true,
						}
					: { discard: true },
			trim: { start: 0, end: limit },
		});
		signal.throwIfAborted();
		if (!conversion.isValid) throw new Error();
		conversion.onProgress = (p) =>
			onProgress(Math.min(99, Math.floor(p * 100)));
		await conversion.execute();
		signal.throwIfAborted();
		if (
			!target.buffer ||
			target.buffer.byteLength <= 44 ||
			target.buffer.byteLength > 44 + limit * 32000
		)
			throw new Error();
		onProgress(100);
		return new File([target.buffer], "speech.wav", { type: "audio/wav" });
	} catch (err) {
		signal.throwIfAborted();
		throw new Error(
			err instanceof RangeError
				? "Choose up to 30 minutes of audio."
				: "This browser could not prepare the audio. Try Chrome or a WAV export. No recording was sent.",
		);
	} finally {
		signal.removeEventListener("abort", stop);
		input.dispose();
	}
}
