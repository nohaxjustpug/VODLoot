# Private hosting review

## Scope
This review covers the local private service, its queue and backup code. Run the checks again on the intended host with original fixtures and a disposable workspace. Neither a Mac test nor a capacity estimate establishes that a hosting environment is ready for customer data.

## Checks to repeat after a change

1. Run `node --test tests/host-safety.test.ts`. The tests cover direct peer and transport checks, writable path selection, hard-linked or symbolic database paths, private scratch permissions, worker configuration, admission across five accounts, retry exhaustion, missing input, and late callbacks after cancellation. They use only temporary files.
2. Run `npm run test:accounts`, `npm run test:owner-live`, and `npm run test:owner` on the prepared Mac. Check the separate roles, revoked sessions, private exports, account deletion, verification expiry, and redacted reporting. Do not designate a real owner for this exercise.
3. Run `npm run test:restart` and `npm run test:queue` after speech setup. Compare completed projects and counted usage. Check that failed and canceled imports released their reservations. After the disposable queue drains, confirm the media scratch area is empty.
4. Run `FIRSTCUT_TEST_SPEECH=1 npm run test:restore` on the prepared Mac. In a separate host rehearsal use the [encrypted backup procedure](OWNER-STORAGE.md), save to an independent location and restore into a fresh directory. Record elapsed recovery time and the timestamp of the last recoverable change. A matching archive and key alone do not establish application recovery.

## After an interrupted backup or restore

- Identify the exact operator command, workspace and destination. Confirm that the process has stopped and no other copy or restore is using the same directories. If ownership is unclear, pause cleanup.
- Inspect the owner, permissions, location and modification time of any leftover staging directory. Treat `.firstcut-backup-*` under recording scratch and `.firstcut-restore-*` beside the target as potentially containing plaintext. `.firstcut-sealed-*` beside the archive can contain a partially written encrypted backup.
- Preserve the last verified snapshot and its separately held key. Never publish a partial restore. Repeat the operation with a fresh destination and confirm a fresh login, expected projects, usage, isolation and invalidation of previous sessions and codes. Reconcile deletions, credential changes and any billing events after the snapshot before returning restored data to service.
- Remove only an individually confirmed abandoned staging directory under the approved retention policy. Leave active queue inputs, unknown directories and operator keys alone. Record the result without account names, source titles, contents, credentials or keys.

## External beta decision

Keep invitations on hold until an operator verifies each item on the selected deployment.

- Serve a production build through the approved HTTPS origin. Keep development and preview servers private. Verify that forwarded headers cannot establish a trusted session on an untrusted direct connection.
- Verify encrypted persistent storage, temporary space and operator-controlled key recovery. Limit disk use during overlapping uploads and decoding. Keep source files, SQLite sidecars, study ledgers, key material and staging directories outside the served tree.
- Confirm that ordinary users can only read, export, cancel and delete their own work. Test duplicate deliveries, rate limits and concurrent sign-ins. Verify owner enrollment and recovery in the deployed environment separately from the Mac-only operator flow.
- Agree on maximum acceptable downtime and recoverable data loss. Record an independent backup schedule and retention period, restore drill results, support contact and incident response owner. Validate cleanup after a full disk, stopped worker or unavailable volume.
- Rehearse provider test events and reconcile entitlements after a restore before enabling paid access. Keep payments and public invitations disabled until the founder approves the corresponding gate.
