# VODLoot 0.2.6 tester links

**External invitations are on hold.** The [Windows application](https://vodloot.com/testers#windows) and [Mac application](https://vodloot.com/testers#mac) collect interest. Applying grants no account or download. The temporary page at `download.vodloot.com` is for the owner's review only. Keep its code and both private installers out of tester messages.

## Standard candidates for internal qualification

The founder confirmed permission to include the 20 supplied videos on Windows and Mac. Both refreshed 0.2.6 packages include 16 Mega Ramp and four Parkour choices. Match the full hash before use. Older builds with the same filenames contained either 22 videos or two. They are retired. Only the temporary founder download is online. No installer is hosted for testers yet.

| Standard installer | Bytes | SHA-256 |
| --- | ---: | --- |
| VODLoot-0.2.6-x64.exe | 413498635 | `c33ff2d9e3dc60f79b8c779acb755218143c5b3e2b654baaa7e013b5085382bf` |
| VODLoot-0.2.6-arm64.dmg | 435914326 | `bc3ba9238863c396e657d558338211474c76a987636b6efb3743ba1122013faa` |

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
- [x] Prepare the [standard pack](SHORT-FORM.md), build both platforms and verify each of the 20 videos and matching posters in both packages. Keep the five source recordings and cut sheet off public hosting.
- [ ] Complete [clean Windows and Mac checks](DESKTOP-BETA.md#internal-qualification). Stop for any browser or OS security warning. The owner builds have no Windows publisher signature or Apple notarization.
- [ ] Obtain approval for the [paired hosting procedure](deploy/README.md) and a founder-controlled tester rehearsal. Verify the live `serve-hosted` service against both approved manifests. Confirm a current, independently restorable off-host backup, working monitoring, `ownerBound`, `diskReady`, `recentRestore` and billing off. Keep public owner access and server media processing closed.
- [ ] Rehearse the steps below with a new founder-controlled address. Confirm each installer downloads only with access. Test one linked device at a time, switching platforms before revocation. Confirm Intel Lite, relaunch, refresh and withdrawal. Record the UTC time, versions, platforms and outcomes without email addresses, links, codes or account data.
- [ ] Obtain founder approval for the selected recipients and delivery before contacting anyone. Start with one to three consenting applicants from **Netlify → VODLoot → Forms → testers**. Check their platform and eligibility. Affiliate interest alone does not authorize an invitation.

## Issue and withdraw access

1. Follow the [operator procedure](deploy/README.md). Use `tester` for a new address and confirm that address twice. The issuer prints a single-use link and sends no mail. Deliver it privately to that address only. Keep the complete link out of tickets, logs and analytics.
2. The recipient opens the original link while signed out and creates an account within 24 hours. Reloading clears the invitation from memory. Reopen the original message if the link is still unused and valid. Issuing a replacement invalidates the previous invitation. Existing accounts cannot redeem a new signup link.
3. Follow [the tester instructions](DESKTOP-BETA.md#what-a-tester-will-do). Look for **Tester · Free Pro**, verify the downloaded file, then choose **Connect account**. Confirm the matching code within ten minutes. No payment, Terminal command or owner code belongs in this flow.
4. Use `end-test` to cancel an outstanding link or remove an active grant. Check that both protected downloads are denied and that the next online refresh returns Trial if there is no paid plan. A cached license can last up to 24 hours. Ending the grant leaves the account and local projects intact.
