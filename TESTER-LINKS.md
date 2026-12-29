# VODLoot 0.2.6 tester links

**External invitations are on hold.** The [Windows application](https://vodloot.com/testers#windows) and [Mac application](https://vodloot.com/testers#mac) collect interest. Applying grants no account or download. The temporary page at `download.vodloot.com` is for the owner's review only. Keep its code and both private installers out of tester messages.

## Standard candidates for internal qualification

The owner and standard packages use identical filenames. Verify the specific release by its full hash. Only the following two standard candidates contain the reviewed Drop and Garden library without the additional 20 private recordings. Neither file is hosted for testers. Separate local packaging, installer extraction and browser download checks passed. On the release Mac the reviewed files, test report and checksums are under the ignored tester026 folder.

| Standard installer | Bytes | SHA-256 |
| --- | ---: | --- |
| VODLoot-0.2.6-x64.exe | 292325386 | `3e7bd5f767e77d3b74f50b881888540aaeb98e79d013121f1671634143029378` |
| VODLoot-0.2.6-arm64.dmg | 316075833 | `135c3cc503146657d94348638728533cde97c4305eaeedc73058e39b28482a01` |

Windows remains unsigned. The Mac app has an ad hoc signature and lacks notarization. Stop on a browser or system block. Keep protections enabled. This release needs a clean-machine check for each platform.

## Rehearse with temporary accounts

Run from the checkout with dependencies installed and Node 24.12 or later in the 24.x series. The owner and recovery tests need the OS to confirm encrypted storage on the development machine.

```sh
node --test --test-name-pattern='tester links|Intel requires Pro|tester signup|current tester|activation survives|signed device|only the account holder|only the designated owner|linking requires' \
  tests/accounts.test.ts tests/license-flow.test.ts tests/tester-recovery.test.ts tests/license-client.test.ts
```

Expect nine passes. These tests work in process with temporary databases and generated keys. They cover email matching, expiry, replacement, single use, free Pro, Intel Lite authorization, device linking, offline expiry, revocation and password reset. No message or usable invitation leaves the test.

For the [browser walkthrough](deploy/test-tester-journey.mjs), use the prepared release Mac with Chrome and the local Caddy binary. Run `npm run build` and `npm run test:hosted`. Check that the browser rejects a wrong address, accepts the invited address, removes the invitation from the address bar, downloads both synthetic files, grants Pro after device approval and blocks both downloads after revocation. These files exercise browser delivery only. Real installation checks are separate.

## Before creating a real invitation

- [ ] Confirm [private delivery has shut down](deploy/README.md) and complete the owner sign-in and device test. The `serve-accounts` rehearsal keeps enrollment closed.
- [x] Use separate standard builds from `npm run build:windows` and `npm run build:mac` in a clean release workspace. Preserve the private candidates. Confirm only Drop and Garden ship with the [standard library](SHORT-FORM.md) and check their credits. Exclude the 20 private videos. Review the actual version, sizes, hashes and issuer identity for both files. Use the new manifests in place of older filenames in example commands.
- [ ] Complete [clean Windows and Mac checks](DESKTOP-BETA.md#internal-qualification). Stop for any browser or OS security warning. The owner builds have no Windows publisher signature or Apple notarization.
- [ ] Obtain approval for the [paired hosting procedure](deploy/README.md) and a founder-controlled tester rehearsal. Verify the live `serve-hosted` service against both approved manifests. Confirm a current, independently restorable off-host backup, working monitoring, `ownerBound`, `diskReady`, `recentRestore` and billing off. Keep public owner access and server media processing closed.
- [ ] Rehearse the steps below with a new founder-controlled address. Confirm each installer downloads only with access. Test one linked device at a time, switching platforms before revocation. Confirm Intel Lite, relaunch, refresh and withdrawal. Record the UTC time, versions, platforms and outcomes without email addresses, links, codes or account data.
- [ ] Obtain founder approval for the selected recipients and delivery before contacting anyone. Start with one to three consenting applicants from **Netlify → VODLoot → Forms → testers**. Check their platform and eligibility. Affiliate interest alone does not authorize an invitation.

## Issue and withdraw access

1. Follow the [operator procedure](deploy/README.md). Use `tester` for a new address and confirm that address twice. The issuer prints a single-use link and sends no mail. Deliver it privately to that address only. Keep the complete link out of tickets, logs and analytics.
2. The recipient opens the original link while signed out and creates an account within 24 hours. Reloading clears the invitation from memory. Reopen the original message if the link is still unused and valid. Issuing a replacement invalidates the previous invitation. Existing accounts cannot redeem a new signup link.
3. Follow [the tester instructions](DESKTOP-BETA.md#what-a-tester-will-do). Look for **Tester · Free Pro**, verify the downloaded file, then choose **Connect account**. Confirm the matching code within ten minutes. No payment, Terminal command or owner code belongs in this flow.
4. Use `end-test` to cancel an outstanding link or remove an active grant. Check that both protected downloads are denied and that the next online refresh returns Trial if there is no paid plan. A cached license can last up to 24 hours. Ending the grant leaves the account and local projects intact.
