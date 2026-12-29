import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseLoopbackIdentity } from "../desktop/windows-identity.mjs";
import { startHost } from "../server/host.ts";
import {
	assertWindowsStorage,
	checkWindowsStorageReport,
	protectedWindowsStorage,
	WindowsStorageError,
	windowsProbe,
	windowsProcessStart,
} from "../server/windows-storage.ts";

test("Windows requires a protected fixed NTFS drive with a private workspace", () => {
	const expected = { ntfs: true, fixed: true, bitLocker: 1, privateAcl: true };
	assert.equal(protectedWindowsStorage(expected), true);
	for (const key of ["ntfs", "fixed", "privateAcl"])
		assert.equal(protectedWindowsStorage({ ...expected, [key]: false }), false);
	for (const bitLocker of [
		undefined,
		null,
		"1",
		0,
		2,
		3,
		4,
		5,
		6,
		true,
		-1,
		NaN,
	])
		assert.equal(protectedWindowsStorage({ ...expected, bitLocker }), false);
	for (const value of [null, undefined, "garbage", {}])
		assert.equal(protectedWindowsStorage(value), false);
	assert.equal(windowsProcessStart(0), "");
});

test("Explorer COM values normalize only a single supported digit before the storage check", () => {
	const drive = { ntfs: true, fixed: true, privateAcl: true };
	for (const bitLocker of [1, "1"]) {
		checkWindowsStorageReport({ ...drive, bitLocker });
		for (const key of Object.keys(drive)) {
			assert.throws(
				() =>
					checkWindowsStorageReport({ ...drive, bitLocker, [key]: undefined }),
				WindowsStorageError,
			);
		}
	}
	for (const bitLocker of [
		true,
		false,
		0,
		7,
		-1,
		Infinity,
		NaN,
		"01",
		"+1",
		"1 ",
		"1\n",
		"١",
		"1.0",
		[],
		[1],
		null,
		undefined,
		{},
	]) {
		assert.throws(() => checkWindowsStorageReport({ ...drive, bitLocker }), {
			name: "WindowsStorageError",
			reason: "probe",
			detail: "unavailable",
		});
	}
});

test("storage diagnostics distinguish protection, drive, permissions and unknown state without exposing paths", () => {
	const valid = { ntfs: true, fixed: true, bitLocker: 1, privateAcl: true };
	function expectFailure(report: unknown, reason: string, detail: string) {
		assert.throws(
			() => checkWindowsStorageReport(report),
			(error) => {
				assert(error instanceof WindowsStorageError);
				assert.equal(error.reason, reason);
				assert.equal(error.detail, detail);
				assert.match(error.message, /private, encrypted/);
				assert.doesNotMatch(error.message, /private-name/);
				return true;
			},
		);
	}
	for (const bitLocker of [2, "2"])
		expectFailure({ ...valid, bitLocker }, "volume", "off");
	for (const bitLocker of [3, 4, 5, 6, "3", "4", "5", "6"])
		expectFailure({ ...valid, bitLocker }, "volume", "protection");
	for (const key of ["fixed", "ntfs"])
		expectFailure({ ...valid, [key]: false }, "volume", "drive");
	expectFailure({ ...valid, privateAcl: false }, "access", "privacy");
	expectFailure({ privateAcl: false }, "access", "privacy");
	for (const report of [undefined, null, "private-name", {}, { bitLocker: 1 }])
		expectFailure(report, "probe", "unavailable");
	assert.throws(
		() => assertWindowsStorage(join(tmpdir(), "private-name", "missing")),
		{ name: "WindowsStorageError", reason: "access", detail: "privacy" },
	);
});

test(
	"Windows PowerShell accepts a localized private folder with a CREATOR OWNER template and rejects unrelated templates",
	{ skip: process.platform !== "win32" },
	(t) => {
		const local = process.env.LOCALAPPDATA;
		assert(local);
		const directory = mkdtempSync(join(local, "VODLoot l'été & 東京 "));
		t.after(() => rmSync(directory, { recursive: true, force: true }));
		// Apply test rules only to the disposable, empty folder. The unrelated SID
		// is the null SID and does not grant another account access.
		const addTemplate = (sid: "S-1-3-0" | "S-1-0-0") =>
			windowsProbe(
				`
		$dir = [IO.DirectoryInfo]::new($env:VODLOOT_PROBE_INPUT)
		$acl = $dir.GetAccessControl()
		$who = [Security.Principal.SecurityIdentifier]::new('${sid}')
		$rule = [Security.AccessControl.FileSystemAccessRule]::new(
		    $who, 'Read', 'ContainerInherit, ObjectInherit', 'InheritOnly', 'Allow')
		$acl.AddAccessRule($rule)
		$dir.SetAccessControl($acl)
	`,
				directory,
			);
		addTemplate("S-1-3-0");
		try {
			assertWindowsStorage(directory);
		} catch (error) {
			// A known unprotected drive must still reject saved projects.
			assert(
				error instanceof WindowsStorageError &&
					["off", "protection"].includes(error.detail),
			);
		}
		addTemplate("S-1-0-0");
		assert.throws(() => assertWindowsStorage(directory), {
			name: "WindowsStorageError",
			reason: "access",
			detail: "privacy",
		});
	},
);

test("the desktop TLS path refuses an unguarded host", async () => {
	await assert.rejects(
		startHost(
			0,
			undefined,
			"portable",
			undefined,
			{},
			{ key: "", cert: Buffer.alloc(0) },
		),
		/isolated desktop workspace/,
	);
});

test(
	"Windows loopback identity requires the ephemeral key, leaf certificate and IPv4 SAN",
	{ skip: process.platform === "win32" },
	(t) => {
		const directory = mkdtempSync(join(tmpdir(), "vodloot-win-tls-"));
		t.after(() => rmSync(directory, { recursive: true, force: true }));
		const config = join(directory, "config"),
			key = join(directory, "test.key"),
			cert = join(directory, "cert");
		const fixture = (ip: string) => {
			writeFileSync(
				config,
				`[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=Test
[ext]
subjectAltName=IP:${ip}
basicConstraints=critical,CA:FALSE
`,
			);
			execFileSync(
				"/usr/bin/openssl",
				[
					"req",
					"-x509",
					"-newkey",
					"rsa:2048",
					"-nodes",
					"-config",
					config,
					"-days",
					"1",
					"-keyout",
					key,
					"-out",
					cert,
				],
				{ stdio: "ignore" },
			);
			const leaf = new X509Certificate(readFileSync(cert));
			const pkcs8 = createPrivateKey(readFileSync(key)).export({
				format: "der",
				type: "pkcs8",
			});
			return [leaf.raw.toString("base64"), pkcs8.toString("base64")];
		};
		const valid = fixture("127.0.0.1");
		const fromProbe = parseLoopbackIdentity(valid.join("\r\n"));
		assert.ok(
			new X509Certificate(fromProbe.cert).checkPrivateKey(
				createPrivateKey(fromProbe.key),
			),
		);
		const other = fixture("127.0.0.2");
		assert.throws(() => parseLoopbackIdentity(other.join("\n")));
		assert.throws(() =>
			parseLoopbackIdentity([other[0], ...valid.slice(1)].join("\n")),
		);
		assert.throws(() => parseLoopbackIdentity(valid.slice(1).join("\n")));
	},
);
