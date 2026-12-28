import {
	account,
	cancelRecording,
	loadRecordingProject,
	privateIds,
	recordingQueue,
	verifySession,
	type RecordingJob,
} from "./account-client.ts";
import { forgetRecording } from "./cut-editor.ts";

export function active(job: RecordingJob) {
	return job.state === "queued" || job.state === "running";
}

export function jobStatus(job: RecordingJob) {
	switch (job.state) {
		case "queued": {
			const place = job.position ? ` · Position ${job.position}` : "";
			const wait = job.waitSeconds;
			if (wait === null) return `Queued${place} · Estimating wait`;
			return `Queued${place} · ${wait < 60 ? "Less than a minute" : `About ${Math.ceil(wait / 60)} min`} to start`;
		}
		case "running":
			switch (job.stage) {
				case "decoding":
					return "Preparing audio";
				case "transcribing":
					return "Transcribing speech";
				case "finalizing":
					return "Finding moments";
				default:
					return "Processing";
			}
		case "succeeded":
			return "Ready to review";
		case "canceled":
			return "Canceled";
		default:
			return (
				job.error || "Import interrupted. Select the recording again to retry."
			);
	}
}

export function createRecordingQueue(
	paint: () => void,
	open: (id: string) => void,
	say: (message: string, error?: boolean) => void,
	onCompletion: () => void,
) {
	const jobs = new Map<string, RecordingJob>();
	const dismissed = new Set<string>();
	const canceling = new Set<string>();
	let notice = "";
	let notify = false;
	// On a fresh visit only an empty workspace can be filled automatically.
	let autoOpen: string | undefined;
	let timer = 0;
	let stopped = false;
	let polling = false;
	let refreshRequested = false;

	function keepView() {
		autoOpen = "";
	}
	function dismiss(id: string) {
		dismissed.add(id);
		jobs.delete(id);
		if (autoOpen === id) keepView();
		paint();
	}
	function submitted(id: string, name: string) {
		autoOpen = id;
		jobs.set(id, {
			id,
			name,
			state: "queued",
			stage: "queued",
			position: null,
			percent: null,
			waitSeconds: null,
			created: Date.now(),
			updated: Date.now(),
			error: null,
		});
		paint();
		void poll();
	}

	async function cancel(id: string) {
		if (canceling.has(id)) return;
		canceling.add(id);
		paint();
		try {
			await cancelRecording(id);
		} catch {
			if (!stopped)
				say(
					"Cancellation could not be confirmed. Check the queue before retrying.",
					true,
				);
		} finally {
			canceling.delete(id);
			if (!stopped) void poll();
		}
	}

	async function toggleNotifications() {
		if (notify) notify = false;
		else {
			try {
				notify = (await Notification.requestPermission()) === "granted";
			} catch {
				notify = false;
			}
			if (!stopped && !notify)
				say(
					"Notifications are unavailable. You can still check progress in Radar.",
				);
		}
		if (!stopped) paint();
	}

	function finish(job: RecordingJob) {
		const done = job.state === "succeeded";
		const canceled = job.state === "canceled";
		if (!done) forgetRecording(job.id);
		const message = done
			? "Recording ready in Radar."
			: canceled
				? "Recording import canceled."
				: "Recording import failed. Check Radar for details.";
		say(message, !done && !canceled);
		if (notify && !canceled && document.hidden) {
			// Keep project names and content off the lock screen.
			try {
				new Notification("VODLoot", { body: message, icon: "/vodloot-icon.png" });
			} catch {
				notify = false;
			}
		}
		if (
			done &&
			(autoOpen === job.id ||
				(autoOpen === undefined && privateIds().length === 1)) &&
			location.hash === "#radar" &&
			!document.querySelector("dialog[open]")
		) {
			dismiss(job.id);
			open(job.id);
		}
		if (autoOpen === job.id) keepView();
	}

	async function poll() {
		const owner = account?.id;
		if (stopped || !owner) return;
		if (polling) {
			refreshRequested = true;
			return;
		}
		polling = true;
		window.clearTimeout(timer);
		try {
			const prior = [...jobs.values()].filter(active);
			const { jobs: latest } = await recordingQueue();
			if (stopped || owner !== account?.id) return;
			notice = "";
			// A different tab can complete and delete a project between polls.
			for (const previous of prior) {
				if (!latest.some((job) => job.id === previous.id)) {
					forgetRecording(previous.id);
					dismiss(previous.id);
					say(
						"The import is no longer listed. Check Radar before retrying.",
						true,
					);
				}
			}
			let completed = false;
			for (const job of latest) {
				if (dismissed.has(job.id)) continue;
				const prev = jobs.get(job.id);
				if (prev && !active(prev)) continue;
				if (active(job)) {
					jobs.set(job.id, job);
					continue;
				}
				if (job.state === "succeeded") {
					if (!prev && privateIds().includes(job.id)) continue;
					try {
						await loadRecordingProject(job.id, owner);
					} catch {
						notice =
							"A completed project could not be loaded. Retrying automatically…";
						continue;
					}
					if (stopped || account?.id !== owner) return;
				} else if (
					!prev &&
					(job.state === "canceled" || job.updated < Date.now() - 86400000)
				)
					continue;
				jobs.set(job.id, job);
				if (prev || job.state === "succeeded") {
					completed = true;
					finish(job);
				}
			}
			if (completed) {
				onCompletion();
				void verifySession().catch(() => {});
			}
		} catch {
			notice = "Queue status unavailable. Retrying automatically…";
		} finally {
			polling = false;
			if (!stopped && owner === account?.id) {
				paint();
				const busy = [...jobs.values()].some(active);
				timer = window.setTimeout(
					poll,
					refreshRequested ? 0 : notice ? 4000 : busy ? 1200 : 20000,
				);
				refreshRequested = false;
			}
		}
	}
	return {
		submitted,
		dismiss,
		cancel,
		keepView,
		toggleNotifications,
		poll,
		stop() {
			stopped = true;
			window.clearTimeout(timer);
			jobs.clear();
		},
		view() {
			return {
				jobs: [...jobs.values()].sort(
					(a, b) =>
						Number(active(b)) - Number(active(a)) || b.created - a.created,
				),
				canceling,
				notice,
				notify,
			};
		},
	};
}
