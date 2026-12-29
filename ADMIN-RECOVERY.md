# Owner dashboard recovery

[The dashboard recovery tool](deploy/admin-recovery.mjs) covers the admin inbox, review decisions, sent dates, invitation attempts, duplicate and withdrawal markers, and the owner’s enrolled passkey record and signature counter. The physical passkey remains on the owner's device. Keep the separate account and licensing recovery archive, the trusted deployment kit, and the form signing and email credentials available for a host loss. This archive alone cannot bring up a new server.

## Deployed schedule and owner checks

The server makes and verifies a dashboard archive every six hours at 00:37, 06:37, 12:37 and 18:37 UTC. It keeps 28 scheduled copies in the automatic series. Existing manual copies and the separate twice-daily account backups are preserved. The Mac collector checks hourly while logged in with the private connection open. It retains authenticated encrypted copies under `~/Library/Application Support/VODLoot Recovery/Admin`. The neighboring `Scheduled` folder holds account backups. The five-minute monitor warns if the dashboard copy is missing, a verification fails, the local check is over 100 minutes old or the archive is over eight hours old.

If monitoring reports trouble, open VODLoot Licensing and select **Reconnect** on the owner Mac. Check that the Mac can reach both sites, that it has space and that the login keychain is unlocked. Keep the last verified archives. A failed check does not authorize overwriting the running databases. The Mac jobs depend on the owner session and the pinned recovery tools. Reverify them after moving or changing the operator checkout.

A reboot needs an operator. First unlock the existing encrypted storage, verify that swap is disabled and restore private licensing and its timers. Check a recent independent copy. Run the protected resume procedure captured with the current release. It checks the release identities and a different boot, starts the linked services and validates access restrictions before declaring success. Confirm that both website addresses work, anonymous access to dashboard data fails, approved installer hashes match, the dashboard passkey works and new backups verify. Do not enroll a new owner, recreate the volume or issue new invitations as part of a restart.

## Operator setup

Use Node 24.12 or later in the 24 series as the non-root user that owns the files. The tool uses Python’s [SQLite serialization API](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.serialize) from the system Python 3.11 or later at `/usr/bin/python3` on Linux, or the operator Mac's Python at `/Library/Frameworks/Python.framework/Versions/3.13/bin/python3`. The Python installation must include SQLite serialization and deserialization. Use a trusted copy of the recovery tool. Nothing in the archive is executable.

- Keep a dedicated, randomly generated 32-byte key in a protected store separate from the archives. Keep an independently protected copy for recovery if the original device is lost. Keep older keys available until their last archive has expired.
- Supply exactly 64 hexadecimal characters and an optional final newline through a private pipe or redirected file descriptor. Never pass the key in an argument, environment variable, log or chat. Disable tracing and core dumps. Use a host with protected swap or swap disabled.
- Use actual paths without symlinks. The input data directory and each destination parent must already belong to the operator with mode 0700. Files must have mode 0600 and one link. Keep all recovery material outside the repository.
- Check that the live data is on the unlocked encrypted volume. The archive format covers up to 32 MiB of form data and 2 MiB of passkey data. Changes to the schema or database journal mode require a restore test and a reviewed tool update.

## Make and check a copy

The following examples use a trusted operator process to provide the key on stdin for each command. The path variables hold filenames only. Never paste a key into a terminal prompt.

```sh
node deploy/admin-recovery.mjs backup "$ADMIN_DATA" "$NEW_ARCHIVE" < "$PROTECTED_KEY_FILE"
node deploy/admin-recovery.mjs verify "$ARCHIVE_COPY" < "$PROTECTED_KEY_FILE"
```

1. Take the backup while the owner service is running. The tool holds read transactions on both databases during capture. It seals the pair together with AES-256-GCM, decrypts the written archive and restores both databases in memory before publishing the new file. An existing destination is refused.
2. Transfer only the encrypted archive to independently controlled storage. Verify it there using the independently saved key. Verification needs no plaintext files and does not contact the server. It verifies authentication, both SQLite integrity checks, expected schema, enrollment, and the connection between invitations and form requests.
3. Require exit code zero for both commands and match their reports. `when` is the snapshot time in Unix milliseconds. `requests`, `sent` and `passkeys` are counts. `sent` counts all recorded sent dates, including manual ones. `sha256` covers the encrypted file. Compare its digest and time with the trusted schedule record to detect a stale or misplaced copy. A valid old archive can still pass verification.
4. If any check fails, keep the last independently verified archive. Check storage, ownership, permissions, key selection and the expected schema. Never recreate an enrollment or replace a database as a diagnostic step.

## Restore to a separate directory

```sh
node deploy/admin-recovery.mjs restore "$ARCHIVE_COPY" "$NEW_DIRECTORY" < "$PROTECTED_KEY_FILE"
```

The new directory must not exist. Its parent must be on a directly mounted LUKS filesystem or a FileVault-protected APFS volume. The tool verifies the archive and restores only `forms.db` and `passkeys.db`. It checks both files after writing and leaves existing data and services untouched.

For a recovery drill, inspect the restored copy in isolation. For actual recovery, stop owner writes, preserve the current store and verify counts and timestamps first. Retain a newer intact passkey database to avoid rolling back its counter. Reconcile decisions, withdrawals, sent links and outstanding attempts against the account service, verified Netlify submissions and Resend. Never replay email automatically. Check the existing passkey, owner sign-in and signed-out access restrictions before resuming approvals.

## Exercise with synthetic records

Run `node --test tests/admin-recovery.test.ts`. On an encrypted volume, look for **Protected fresh-directory restore and independent reopen passed**. If the test directory is on unverified storage the test checks that writing plaintext is refused. The tests also cover invalid keys, modified archives, soft and hard links, existing files, missing enrollment and inconsistent delivery records. No messages are sent.
