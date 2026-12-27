export interface CutRange {
	title: string;
	start_ms: number;
	end_ms: number;
}

export interface SourceIdentity {
	name: string;
	size: number;
	durationMs: number;
	fingerprint: string;
}

export interface CutDraft {
	version: 1;
	source: SourceIdentity;
	cuts: (CutRange & { id: string })[];
}

export function validateRange(cut: CutRange, durationMs: number) {
	if (
		!Number.isSafeInteger(cut.start_ms) ||
		!Number.isSafeInteger(cut.end_ms) ||
		cut.start_ms < 0 ||
		cut.end_ms > durationMs ||
		cut.end_ms <= cut.start_ms
	) {
		throw new Error("Place the end after the start, within the recording.");
	}
	if (
		typeof cut.title !== "string" ||
		!cut.title.trim() ||
		cut.title.length > 200
	) {
		throw new Error("Use a cut title of 1–200 characters.");
	}
}

export function validateCutDraft(value: unknown): CutDraft {
	const d = value as CutDraft;
	if (
		d?.version !== 1 ||
		typeof d.source?.name !== "string" ||
		d.source.name.length > 1024 ||
		!Number.isSafeInteger(d.source.size) ||
		d.source.size <= 0 ||
		!Number.isSafeInteger(d.source.durationMs) ||
		d.source.durationMs <= 0 ||
		typeof d.source.fingerprint !== "string" ||
		!/^[0-9a-f]{64}$/.test(d.source.fingerprint) ||
		!Array.isArray(d.cuts)
	) {
		throw new Error("This sequence draft has an invalid source or format.");
	}
	const ids = new Set<string>();
	for (const cut of d.cuts) {
		if (
			typeof cut?.id !== "string" ||
			!/^[\w-]{1,80}$/.test(cut.id) ||
			ids.has(cut.id)
		)
			throw new Error("Invalid sequence cut ID.");
		ids.add(cut.id);
		validateRange(cut, d.source.durationMs);
	}
	return d;
}

export async function identifySource(
	file: File,
	durationMs: number,
): Promise<SourceIdentity> {
	// Bounded reads keep reattachment practical even for multi-gigabyte recordings.
	const chunkSize = 65536;
	const positions = [
		0,
		Math.max(0, Math.floor((file.size - chunkSize) / 2)),
		Math.max(0, file.size - chunkSize),
	];
	const pieces = await Promise.all(
		positions.map((pos) => file.slice(pos, pos + chunkSize).arrayBuffer()),
	);
	const digest = await crypto.subtle.digest(
		"SHA-256",
		await new Blob(pieces).arrayBuffer(),
	);
	return {
		name: file.name,
		size: file.size,
		durationMs,
		fingerprint: Array.from(new Uint8Array(digest), (b) =>
			b.toString(16).padStart(2, "0"),
		).join(""),
	};
}
