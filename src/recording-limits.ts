// Container size and audio duration are independent limits. The recognizer reads
// the small, decoded mono track regardless of the video bitrate.
export const recordingSizeGiB = 32;
export const maxRecordingBytes = recordingSizeGiB * 1024 ** 3;
export const recordingSizeLabel = `${recordingSizeGiB} GiB`;
export const maxRecordingMinutes = 30;
export const starterRecordingMinutes = 90;
export const starterMonthlyMinutes = 600;
export const trialMonthlyMinutes = 120;
export const starterCents = 1499;
export const proRecordingMinutes = 90;
export const proMonthlyMinutes = 1200;
export const proCents = 2999;
export type PaidTier = "starter" | "pro";
