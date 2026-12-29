// Keep the published requirements, eligibility check and installation guide in sync.
export const macOS = "14.0";
export const platforms = {
	windows: {
		label: "Windows",
		icon: '<path fill="currentColor" d="M2 2h9v9H2zm11 0h9v9h-9zM2 13h9v9H2zm11 0h9v9h-9z"/>',
		system: "Windows 11 x64",
		disk: "Personal Windows login",
		qualification: "11-x64",
		confirm: "I have a Windows 11 x64 PC and my own Windows login.",
		requirements:
			"In <strong>Settings → System → About</strong>, look for a 64-bit operating system and an x64 processor. VODLoot protects saved projects with your Windows login. BitLocker is optional. Windows on Arm is outside this beta.",
		safety:
			"The installer is unsigned. If SmartScreen, Windows or your browser shows a warning, stop and keep your security settings on.",
		image: "windows-radar.png",
		caption: "Windows layout preview",
	},
	mac: {
		label: "Mac",
		icon: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4 17V5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5V17M2 17h20l-1 2.5a1 1 0 0 1-1 .5H4a1 1 0 0 1-1-.5z"/><path fill="currentColor" d="m12.4 7-3 4h2.3l-.3 3.5 3.6-5h-2.8z"/>',
		system: `macOS ${macOS}+`,
		disk: "Personal Mac login",
		qualification: "apple-silicon",
		confirm: `I have an Apple silicon Mac (M1 or newer) with macOS ${macOS} or later and my own Mac login.`,
		requirements: `In <strong>Apple menu → About This Mac</strong>, check for an Apple chip (M1 or newer) and macOS ${macOS} or later. VODLoot protects saved projects with your Mac login. FileVault is optional. Intel Macs are outside this beta.`,
		safety:
			"The Mac preview uses a local ad hoc signature. Apple hasn’t notarized it. If Gatekeeper, macOS or your browser shows a warning, stop and keep your security settings on.",
		image: "desktop-radar.png",
		caption: "Mac app preview",
	},
} as const;
export type Platform = keyof typeof platforms;
export const systems = Object.keys(platforms) as Platform[];
export function platformIcon(name: Platform) {
	return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">${platforms[name].icon}</svg>`;
}
