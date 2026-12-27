// Container size and audio duration are independent limits. The recognizer reads
// the small, decoded mono track regardless of the video bitrate.
export const recordingSizeGiB = 32;
export const maxRecordingBytes = recordingSizeGiB * 1024 ** 3;
export const recordingSizeLabel = `${recordingSizeGiB} GiB`;
export const maxRecordingMinutes = 30;
