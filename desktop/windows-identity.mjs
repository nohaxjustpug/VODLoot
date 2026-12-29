import { createPrivateKey, X509Certificate } from "node:crypto";
import { windowsProbe } from "../server/windows-storage.ts";

// Windows 11 ships .NET Framework and Windows PowerShell. Use a fresh,
// non-persisted identity for the isolated Electron session. This never adds
// a trust anchor to the browser, Windows stores or the user's keychain.
const generate = `
$signer = [Security.Cryptography.RSACng]::new(2048)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=VODLoot local workspace', $signer, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress([Net.IPAddress]::Loopback)
    [void]$request.CertificateExtensions.Add($names.Build())
    [void]$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddMinutes(-10), $now.AddDays(7))
    $keyDer = $signer.Key.Export([Security.Cryptography.CngKeyBlobFormat]::Pkcs8PrivateBlob)
    [Console]::Out.WriteLine([Convert]::ToBase64String($cert.RawData))
    [Console]::Out.WriteLine([Convert]::ToBase64String($keyDer))
} finally {
    if ($cert) { $cert.Dispose() }
    $signer.Dispose()
}
`;

export function parseLoopbackIdentity(result) {
	const [der, pkcs8, ...extra] = result.split(/\r?\n/);
	if (!der || !pkcs8 || extra.length) throw Error("Invalid local certificate");
	const key = createPrivateKey({
		format: "der",
		type: "pkcs8",
		key: Buffer.from(pkcs8, "base64"),
	});
	const cert = new X509Certificate(Buffer.from(der, "base64"));
	if (
		!cert.checkPrivateKey(key) ||
		!cert.verify(cert.publicKey) ||
		cert.ca ||
		!cert.checkIP("127.0.0.1") ||
		cert.validFromDate > new Date() ||
		cert.validToDate <= new Date()
	)
		throw Error("Invalid local certificate");
	return {
		cert: Buffer.from(cert.toString()),
		key: key.export({ type: "pkcs8", format: "pem" }),
	};
}

export function windowsIdentity() {
	try {
		return parseLoopbackIdentity(windowsProbe(generate));
	} catch {
		// Keep the private payload out of errors and diagnostic logs.
		throw Error("Failed to create a local TLS identity.");
	}
}
