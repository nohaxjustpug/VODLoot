# Protect and recover the private VODLoot workspace

The local private workspace uses a FileVault-protected APFS volume for the live SQLite database, its write-ahead log, and recording scratch. On the prepared Mac, the volume check uses the device that backs the actual directory. An unavailable or inconclusive system report blocks operations that require verified storage. User file permissions restrict other local users. A signed-in operator or software running as that operator can still read mounted files. The hosted deployment needs its own verified disk, temporary-storage and key-management configuration. [Apple's FileVault documentation](https://support.apple.com/guide/security/volume-encryption-with-filevault-sec4c6dc1b6e/web)

## Create an encrypted snapshot

Use the same terminal setup as the [workspace operator instructions](README.md). Select the active workspace with `FIRSTCUT_ACCOUNT_DIR` when using a custom directory. Create separate private folders outside the checkout for the key and the backups. On this Mac, run the following from the project folder. Keep the original directory names and key paths when restoring an existing backup.

```sh
umask 077
mkdir -p -m 700 ../firstcut-operator-keys ../private-backups
export FIRSTCUT_BACKUP_KEY_FILE="$PWD/../firstcut-operator-keys/workspace-v1.key"
npm run workspace -- keygen
npm run workspace -- backup ../private-backups/checkpoint-01.fcb
```

Run `keygen` once per new key. It generates 32 random bytes in a new owner-only file. The environment variable contains the **path**. The terminal prints only the operation result. The command refuses to overwrite an existing key. Keep the key directory on encrypted storage and make a separately secured recovery copy. The backup requires that exact key. Use a different filename for each new snapshot.

The backup creates a committed SQLite snapshot, removes copied sessions and access codes, removes queue entries and interrupts copied active jobs, and validates the resulting database. It seals the snapshot using Node's AES-256-GCM implementation with a new random nonce and a 16-byte authentication tag. It reads the encrypted archive back and verifies authentication before publishing. Backups exclude the separate owner-authorization database, raw media and keys. [Node.js authenticated encryption](https://nodejs.org/docs/latest-v24.x/api/crypto.html)

## Restore and confirm

```sh
npm run workspace -- restore ../private-backups/checkpoint-01.fcb ../restored-private
```

Use a new destination on a verified encrypted volume, and keep the live workspace selected while doing the drill. A restore authenticates the archive before SQLite opens the staged plaintext, checks schema and integrity, and publishes only into a new directory. An incorrect key or damaged archive stops the restore. Start a separate local private preview with the restored directory using the documented HTTPS setup, log in again, and inspect a project, Vault and usage. Reconcile intervening deletions and credential changes before any decision to put a restored workspace into service.

The live workspace records a timestamp after backup. Restoring its latest verified snapshot also records the database restore time in the live workspace. The dashboard can show these timestamps without storing filenames or account details. A successful database restore still warrants the separate application checks above.

For an older trusted **plaintext** SQLite snapshot on a FileVault-protected volume, use `npm run workspace -- restore-legacy OLD_FILE NEW_DIRECTORY`. Once verified, select that recovered directory as the source and make a new encrypted backup. Existing plaintext copies retain their original protection until the operator retires them.

## Key rotation and cleanup

Set `FIRSTCUT_BACKUP_KEY_FILE` to a fresh key path and run `keygen`. Make a new backup and verify restoration with its key. Keep previous keys secured for any older backups you intend to retain. Define a retention period and independent key custody before external beta. The operator schedules backups and manages old files and keys.

Interrupted backup commands can leave `.firstcut-backup-*` inside the live `recording-work` directory, with private staging files on encrypted storage. Restore staging uses `.firstcut-restore-*` beside the destination on its verified volume. A `.firstcut-sealed-*` staging directory beside a backup target contains ciphertext. Confirm the corresponding command has ended before inspecting or removing a leftover directory. Normal completion and handled errors clean these directories automatically.

## Host and billing changes

The private Mac preview still uses FileVault. The separate [host rehearsal](HOSTING.md) supports a directly mounted Linux LUKS filesystem with a dedicated private temporary directory. Do not reuse the Mac workspace for host rehearsals. Schema 5 snapshots preserve local subscription tests and suspend active or unresolved Stripe sandbox subscriptions in the copy. After restore compare current provider records and intervening changes before enabling access. Follow the [stale-stage and recovery checklist](HOST-REVIEW.md) before handling interrupted operations.

## Pro recovery

Version 6 adds subscription tiers, tester grants and Intel posts. An older version 5 snapshot restores existing subscriptions as Starter. Redeemed grants and posts are part of new backups. Pending tester links are stripped. Before returning a recovered workspace to use, reapply tester revocations made since the snapshot, reconcile Stripe state, and reissue any still-needed links through the [operator workflow](README.md#free-pro-tester-links).

## Version 7 and desktop licensing

Version 7 adds voluntary account feedback and monthly desktop summaries to the encrypted account database and its backups. Older snapshots are checked against their original schema and migrate when the restored service opens. The separate owner store holds the owner binding, short-lived session grants and device digests. No owner role, verified session, paired device or license signing key is granted from a workspace backup. After recovery verify the selected owner independently, reconcile Stripe state and reconnect devices. Protect and rotate backups and external keys separately. Previously issued offline licenses can remain valid until their signed expiry. See [account operations](desktop/ACCOUNT-GUIDE.md).

The prepared Mac uses native user verification to designate or revoke ownership and for owner recovery. For daily access, [sign in to the private dashboard](README.md#owner-dashboard-and-secure-setup). The separate private Linux issuer pins the administrator login UID and service UID on encrypted storage. It accepts initial owner registration and designation only from the authenticated operator using sudo in a terminal. Read [InterServer setup](deploy/README.md) before restarting. The older Linux editor operator wrapper is separate. Recovery and revocation on the hosted issuer still need an operator drill before external use.
