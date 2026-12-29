import type { RecordingJob } from "./account-client.ts";

export interface LocalRecording {
	id: string;
	file: File;
	name: string;
	owner: string;
	detailed?: boolean;
}

export type SubmitRecording = (
	recording: LocalRecording,
	signal: AbortSignal,
	progress: (percent: number) => void,
) => Promise<void>;

// Retain file handles only in this window. The engine signals when its one
// audio buffer has been released, including after cancellation.
export function desktopImports(
	submit: SubmitRecording,
	accepted: (item: LocalRecording, canceled: boolean) => void,
	failed: (job: RecordingJob) => void,
	changed: () => void,
	refresh: () => void,
) {
	const waiting = new Map<string, LocalRecording>();
	let current:
		| { id: string; controller: AbortController; percent: number | null }
		| undefined;
	let stopped = false;
	const row = (item: LocalRecording, position: number): RecordingJob => ({
		id: item.id,
		name: item.name,
		state: position ? "queued" : "running",
		stage: position ? "queued" : "decoding",
		percent: position ? null : (current?.percent ?? null),
		position: position || null,
		waitSeconds: null,
		created: Date.now(),
		updated: Date.now(),
		error: null,
	});
	async function advance(owner: string, ready: boolean) {
		if (stopped || !ready || current) return;
		const next = waiting.values().next().value;
		if (!next || next.owner !== owner) return;
		const controller = new AbortController();
		current = { id: next.id, controller, percent: null };
		changed();
		try {
			await submit(next, controller.signal, (percent) => {
				if (
					current?.controller === controller &&
					!stopped &&
					!controller.signal.aborted &&
					current.percent !== percent
				) {
					current.percent = percent;
					changed();
				}
			});
		} catch (error) {
			if (stopped) return;
			waiting.delete(next.id);
			current = undefined;
			if (!controller.signal.aborted)
				failed({
					...row(next, 0),
					state: "failed",
					stage: "done",
					error:
						error instanceof Error
							? error.message
							: "Couldn’t read this recording. Select it again to retry.",
				});
			changed();
			refresh();
			return;
		}
		if (stopped) return;
		waiting.delete(next.id);
		current = undefined;
		accepted(next, controller.signal.aborted);
		refresh();
	}
	return {
		add(items: LocalRecording[]) {
			if (stopped)
				throw Error("Reopen your workspace before adding recordings.");
			for (const item of items) waiting.set(item.id, item);
			changed();
			refresh();
		},
		advance,
		owns: (id: string) => waiting.has(id),
		canceling: () =>
			current?.controller.signal.aborted ? current.id : undefined,
		cancel(id: string) {
			if (!waiting.has(id)) return false;
			if (current?.id === id) current.controller.abort();
			else waiting.delete(id);
			changed();
			return true;
		},
		rows() {
			let position = 0;
			return Array.from(waiting.values(), (item) =>
				row(item, current?.id === item.id ? 0 : ++position),
			);
		},
		stop() {
			stopped = true;
			waiting.clear();
			current?.controller.abort();
			current = undefined;
		},
	};
}
