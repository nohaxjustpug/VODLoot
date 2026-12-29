export function byteRange(
	header: string | undefined,
	size: number,
): [number, number] | null {
	if (header === undefined) return [0, size - 1];
	const match =
		typeof header === "string" && /^bytes=(\d*)-(\d*)$/i.exec(header);
	if (!match) return null;
	const start = Number(match[1]),
		end = Number(match[2]);
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
	if (!match[1]) return end > 0 ? [Math.max(0, size - end), size - 1] : null;
	if (start >= size || (match[2] && end < start)) return null;
	return [start, match[2] ? Math.min(size - 1, end) : size - 1];
}
