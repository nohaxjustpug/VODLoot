import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { win32 } from "node:path";

// The desktop helper receives a minimal environment from the packaged launcher.
// Never look up a shell from PATH or splice account names or paths into code.
export function windowsProbe(script: string, value = "") {
	const system = process.env.SystemRoot;
	if (
		process.platform !== "win32" ||
		!system ||
		!/^[a-z]:\\[^:]+$/i.test(system)
	)
		throw Error("Windows system directory unavailable.");
	const shell = win32.join(system, "System32", "WindowsPowerShell", "v1.0");
	return execFileSync(
		win32.join(shell, "powershell.exe"),
		[
			"-NoProfile",
			"-NonInteractive",
			"-STA",
			"-Command",
			`$ErrorActionPreference = 'Stop'\n${script}`,
		],
		{
			cwd: shell,
			env: {
				SystemRoot: system,
				WINDIR: system,
				USERPROFILE: process.env.USERPROFILE,
				LOCALAPPDATA: process.env.LOCALAPPDATA,
				TEMP: process.env.TEMP,
				TMP: process.env.TMP,
				PATH: [win32.join(system, "System32"), system, shell].join(";"),
				PSModulePath: win32.join(shell, "Modules"),
				VODLOOT_PROBE_INPUT: value,
			},
			windowsHide: true,
			timeout: 10000,
			maxBuffer: 32768,
			stdio: ["ignore", "pipe", "ignore"],
			encoding: "utf8",
		},
	).trim();
}

const failures = {
	off: "Windows reports Device Encryption or BitLocker is off for this drive.",
	protection:
		"Windows reports drive protection is incomplete, suspended or locked.",
	drive: "This location is outside a fixed, local NTFS drive.",
	privacy:
		"Windows could not confirm that only your account and trusted system users have access. Open VODLoot normally in your own Windows profile.",
	unavailable:
		"Windows could not verify drive protection. Check Device Encryption or BitLocker in Windows settings.",
};

export class WindowsStorageError extends Error {
	readonly reason: "volume" | "access" | "probe";
	readonly detail: keyof typeof failures;

	constructor(detail: keyof typeof failures) {
		super(
			`${failures[detail]} Saved projects require a private, encrypted Windows folder.`,
		);
		this.name = "WindowsStorageError";
		this.detail = detail;
		this.reason =
			detail === "privacy"
				? "access"
				: detail === "unavailable"
					? "probe"
					: "volume";
	}
}

// Win32_EncryptableVolume requires admin. Explorer's read-only property also
// works for ordinary accounts. The numeric values are undocumented. Follow
// Chromium's interpretation, but require fully protected AND unlocked.
// https://chromium.googlesource.com/experimental/chromium/src/+/lkgr/chrome/browser/enterprise/signals/device_info_fetcher_win.cc
export function protectedWindowsStorage(result: unknown) {
	return (
		typeof result === "object" &&
		result !== null &&
		"ntfs" in result &&
		result.ntfs === true &&
		"fixed" in result &&
		result.fixed === true &&
		"bitLocker" in result &&
		result.bitLocker === 1 &&
		"privateAcl" in result &&
		result.privateAcl === true
	);
}

// Accept only canonical one-digit Explorer values. Coercing the COM result
// with Number() would accidentally accept true, [1] and other unrelated types.
export function checkWindowsStorageReport(report: unknown) {
	if (typeof report !== "object" || report === null)
		throw new WindowsStorageError("unavailable");
	const { privateAcl, ntfs, fixed, bitLocker } = report as Record<
		string,
		unknown
	>;
	if (privateAcl === false) throw new WindowsStorageError("privacy");
	if (ntfs === false || fixed === false) throw new WindowsStorageError("drive");
	const state =
		typeof bitLocker === "string" && /^[1-6]$/.test(bitLocker)
			? Number(bitLocker)
			: bitLocker;
	if (protectedWindowsStorage({ privateAcl, ntfs, fixed, bitLocker: state }))
		return;
	if (state === 2) throw new WindowsStorageError("off");
	if (typeof state === "number" && [3, 4, 5, 6].includes(state))
		throw new WindowsStorageError("protection");
	throw new WindowsStorageError("unavailable");
}

// Validate existing access rules without changing the user's machine. All
// components must be ordinary directories, not junctions or volume mounts.
// Inspect immediate children before opening pre-existing databases or tokens.
// Keep paths in the Unicode environment, including names with spaces, quotes
// or non-Latin characters. Only ASCII status values leave Windows PowerShell.
const inspect = String.raw`
function Check-PrivateEntry($entry) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'redirection' }
    $acl = $entry.GetAccessControl()
    if ($acl.GetOwner($sid).Value -ne $identity.User.Value) { throw 'owner' }
    $userAccess = $false
    foreach ($rule in $acl.GetAccessRules($true,$true,$sid)) {
        if ($rule.AccessControlType -ne 'Allow') { continue }
        $principal = $rule.IdentityReference.Value
        $template = $rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly
        # CREATOR OWNER can be retained as an inheritance template alongside
        # the effective user grant. Never exempt other inherit-only principals.
        if ($principal -eq 'S-1-3-0' -and $template -and ($entry -is [IO.DirectoryInfo]) -and
            $rule.InheritanceFlags -ne [Security.AccessControl.InheritanceFlags]::None) { continue }
        if ($principal -notin $allowed) { throw 'shared' }
        if (!$template -and $principal -eq $identity.User.Value) { $userAccess = $true }
    }
    if (!$userAccess) { throw 'access' }
}
try {
    $dir = [IO.DirectoryInfo]::new($env:VODLOOT_PROBE_INPUT)
    $local = [Environment]::GetFolderPath([System.Environment+SpecialFolder]::LocalApplicationData)
    if (!$local -or !$dir.FullName.StartsWith($local.TrimEnd([char]92) + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'location' }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'elevation' }
    $sid = [Security.Principal.SecurityIdentifier]
    $allowed = @($identity.User.Value, 'S-1-5-18', 'S-1-5-32-544')
    for ($ancestor = $dir; $ancestor; $ancestor = $ancestor.Parent) {
        if (!$ancestor.Exists -or ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'redirection' }
    }
    $drive = [IO.DriveInfo]::new($dir.Root.FullName)
    $fixed = $drive.DriveType -eq [IO.DriveType]::Fixed
    if (!$fixed -or $drive.DriveFormat -ne 'NTFS') {
        @{fixed = $fixed; ntfs = $false} | ConvertTo-Json -Compress
        return
    }
    Check-PrivateEntry $dir
    foreach ($item in $dir.EnumerateFileSystemInfos()) { Check-PrivateEntry $item }
} catch {
    if ($_.Exception.Message -notin @('location','elevation','owner','shared','access','redirection') -and
        $_.Exception.GetBaseException() -isnot [UnauthorizedAccessException]) { throw }
    @{privateAcl = $false} | ConvertTo-Json -Compress
    return
}
$shell = New-Object -ComObject Shell.Application
$state = $null
# Try both Explorer drive forms. Confirm each returned item is the root
# of the intended drive before using its status.
$letter = $drive.Name.TrimEnd([char]92)
foreach ($root in @($drive.Name, $letter)) {
    try {
        $item = $shell.NameSpace($root).Self
        if (!$item -or $item.Path.TrimEnd([char]92) -ne $letter) { continue }
        $raw = $item.ExtendedProperty('System.Volume.BitLockerProtection')
        if ($null -eq $raw -or ($raw -is [string] -and $raw.Length -eq 0)) { continue }
        if ($raw.GetType().Name -notin @('Byte','Int16','UInt16','Int32','UInt32','Int64','UInt64','String')) { break }
        $state = $raw
        break
    } catch { continue }
}
@{
    ntfs = $true
    fixed = $true
    bitLocker = $state
    privateAcl = $true
} | ConvertTo-Json -Compress
`;

export function assertWindowsStorage(directory: string) {
	let actual: string;
	try {
		actual = realpathSync.native(directory);
		if (
			!lstatSync(directory).isDirectory() ||
			!/^[a-z]:\\/i.test(directory) ||
			actual.toLowerCase() !== win32.resolve(directory).toLowerCase()
		)
			throw new WindowsStorageError("privacy");
	} catch {
		throw new WindowsStorageError("privacy");
	}
	let report: unknown;
	try {
		report = JSON.parse(windowsProbe(inspect, actual));
	} catch {
		throw new WindowsStorageError("unavailable");
	}
	checkWindowsStorageReport(report);
}

export function windowsProcessStart(pid: number) {
	if (!Number.isSafeInteger(pid) || pid <= 0) return "";
	const ticks = windowsProbe(
		"[Diagnostics.Process]::GetProcessById([int]$env:VODLOOT_PROBE_INPUT).StartTime.ToUniversalTime().Ticks",
		String(pid),
	);
	return /^\d{15,20}$/.test(ticks) ? ticks : "";
}
