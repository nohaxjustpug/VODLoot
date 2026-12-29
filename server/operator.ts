import { lstatSync, readFileSync } from "node:fs";

// Only a named SSH operator, audited by the Linux kernel and using sudo
// to act as the service user, may run the physical-console equivalent.
export function operatorMatches(
	expected: string,
	login: string,
	sudo: string | undefined,
	service: number | undefined,
) {
	return (
		/^[1-9][0-9]{0,9}$/.test(expected) &&
		Number(expected) < 4294967295 &&
		login === expected &&
		sudo === expected &&
		!!service &&
		Number(expected) !== service
	);
}
export function linuxOwner() {
	const file = "/etc/vodloot/owner-uid";
	for (const path of ["/etc/vodloot", file]) {
		const info = lstatSync(path);
		if (
			info.uid !== 0 ||
			(info.mode & 0o022) !== 0 ||
			!(path === file ? info.isFile() && info.size <= 16 : info.isDirectory())
		)
			return false;
	}
	return operatorMatches(
		readFileSync(file, "utf8").trim(),
		readFileSync("/proc/self/loginuid", "utf8").trim(),
		process.env.SUDO_UID,
		process.getuid?.(),
	);
}
