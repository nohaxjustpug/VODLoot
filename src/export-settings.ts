import {
	type FrameRate,
	formats,
	type Quality,
	type Resolution,
	rates,
	recordingType,
	renderSize,
} from "./video-export.ts";
import "./export-settings.css";

export function exportSettings(
	field: HTMLFieldSetElement,
	size: () => [number, number],
	vertical: () => boolean,
) {
	field.innerHTML = `<label class="field">Export as<select data-output-format>${formats.map((f) => `<option value="${f.id}">${f.label}</option>`).join("")}</select></label>
	<label class="field">Quality<select data-output-quality><option value="compact">Compact</option><option value="high" selected>High</option><option value="maximum">Maximum</option></select></label>
	<label class="field">Resolution<select data-output-resolution><option value="edit">As edited</option><option value="720">Up to 720p</option><option value="1080">Up to 1080p</option><option value="2160">Up to 4K</option></select></label>
	<label class="field">Frame rate<select data-output-fps><option value="30">30 fps</option><option value="60">60 fps</option></select></label>
	<small data-output-summary aria-live="polite"></small>`;
	const [format, quality, resolution, fps] = field.querySelectorAll("select");
	const summary = field.querySelector("small");
	if (!summary) throw Error("Missing export summary");
	const details = summary;
	const supported = (mime: string) =>
		typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime);

	function current() {
		const profile = formats.find((f) => f.id === format.value);
		if (!profile) throw Error("Choose a supported export format.");
		const rate = Number(fps.value) as FrameRate;
		const uhd = resolution.value === "2160" && vertical();
		const [width, height] = renderSize(
			uhd ? [2160, 3840] : size(),
			resolution.value as Resolution,
		);
		const mimeType = recordingType(profile, width, height, rate, supported);
		if (!mimeType)
			throw Error(
				"This format is unavailable here. Choose a supported format or lower resolution.",
			);
		const bitrate = rates(quality.value as Quality, width, height, rate);
		return { profile, width, height, rate, options: { mimeType, ...bitrate } };
	}
	function update() {
		const [w, h] = size();
		const isUHD = resolution.value === "2160" && vertical();
		const [width, height] = renderSize(
			isUHD ? [2160, 3840] : w && h ? [w, h] : [1920, 1080],
			resolution.value as Resolution,
		);
		for (const [i, entry] of formats.entries()) {
			const item = format.options[i];
			item.disabled = !recordingType(
				entry,
				width,
				height,
				Number(fps.value) as FrameRate,
				supported,
			);
			item.textContent = entry.label + (item.disabled ? " · unavailable" : "");
		}
		if (format.selectedOptions[0]?.disabled && !w) {
			format.selectedIndex = Array.from(format.options).findIndex(
				(item) => !item.disabled,
			);
		}
		if (!w || !h) {
			details.textContent = "Applies to clips and sequences.";
			return;
		}
		try {
			const { profile, options } = current();
			const codec =
				profile.video === "avc"
					? "H.264"
					: profile.video === "hevc"
						? "HEVC"
						: "VP9";
			details.textContent = `${width} × ${height}  ·  ${codec} + ${profile.audio === "aac" ? "AAC" : "Opus"}  ·  ${+(options.videoBitsPerSecond / 1e6).toFixed(2)} Mbps target${isUHD ? "  ·  4K canvas" : ""}`;
		} catch {
			details.textContent =
				"Choose a supported export format or lower resolution.";
		}
	}
	field.addEventListener("change", update);
	return { current, update };
}
