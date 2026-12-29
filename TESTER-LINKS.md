# VODLoot 0.2.7 tester links

**Already using 0.2.6?** [Install 0.2.7 once](DESKTOP-UPDATES.md) for automatic downloads and guided feedback. Finish installation when you are ready.

## Review requests from a phone or computer

1. Bookmark [admin.vodloot.com](https://admin.vodloot.com/). Choose **Use passkey**, verify on your device, then sign in with the designated VODLoot email and password. Use the passkey saved during setup. A phone using the same synced passkey can sign in directly. **First time here?** is for initial enrollment only. Keep the owner login separate from the tester portal.
2. In **Form requests**, choose **Refresh**. Search or filter by program and review status. Open a request to see its original date, consent and available answers. Missing hardware details may predate the hardware questions. Repeat submissions for the same email and program keep the original row.
3. For a new or waitlisted tester, confirm the platform, address and **Email consent given**. Choose **Approved**, check the recipient shown, then choose **Approve & email invite**. This saves the review and sends one invitation from support@vodloot.com. For an eligible tester approved earlier, choose **Email invite**. Earlier approvals never trigger a batch send.
4. Check **Link sent** and **Date sent**. VODLoot fills these in when Resend accepts the email. The tester may still need to check spam. Each link works once for that email within 24 hours of issue. The message includes the UTC deadline, free Pro signup, both installation guides, device linking and optional feedback. Replies reach support in Zoho Mail.

**Save changes** only saves the review, notes and contact history. Use it for **Waitlist**, **Declined**, **Do not contact** or affiliate requests. Track affiliate replies manually with **Email sent**. Save before leaving the tab. The report clears when hidden and locks after five minutes. Password rechecks renew access. The browser session lasts up to one hour.

### Check a missing application

If the tester saw a confirmation but you cannot find the application, clear filters and refresh **Form requests**. In Netlify, open VODLoot → Forms → testers → Spam submissions. Verify only entries you recognize as legitimate and check the dashboard again. [How Netlify filters submissions](https://docs.netlify.com/manage/forms/spam-filters/).

### Check a missing invitation

- **Sending invite…** or interrupted connection — discard unsaved edits if needed, then **Refresh**. Check the latest request and **Tester access** before trying again.
- **Email failed** — check for an outstanding link. Once the problem is resolved and no link remains, choose **Email invite** to retry.
- **Email unconfirmed** — the message may already be on its way. Check Resend and **Tester access** before replacing a link. VODLoot won’t retry automatically.
- **Sent** — check the address and delivery status in Resend if the tester cannot find the email. Use **Tester access** for pending, expired or active access. A replacement invalidates the old link and needs to be sent privately by hand.

If email sending is disabled, save the approval, choose **Open tester access** and follow the manual steps below. After sending, return to **Form requests**, check **Link sent**, confirm the date and save.

**Remove request** removes the dashboard entry, its notes and email status. The original Netlify submission, existing messages, invitations and accounts remain. Handle deletion in each system when required.

If the passkey is unavailable, use the existing private Mac shortcut for tester controls and arrange verified recovery. Never paste a sign-in code, link or password into notes.

**Private beta access.** The [account portal](https://app.vodloot.com/) is live. New testers register through a unique link tied to one email. The [Windows application](https://vodloot.com/testers#windows) and [Mac application](https://vodloot.com/testers#mac) collect interest only. The old temporary download code has been retired.

## Create a link on the owner Mac

1. Open **VODLoot Owner.app** on the owner Mac. Keep the private connection open. Sign in at the [private owner dashboard](https://127.0.0.1:44240/#owner) with your VODLoot account. The public portal blocks owner sign-in. After five minutes, use the same password to unlock the dashboard again.
2. Under **Tester access**, enter the new tester’s email and choose **Create link**. Check the address and select **Copy link** before leaving the tab. The dashboard shows the link once. Choose **Done** and send it privately to the intended recipient. Creating or replacing a link here sends no email.
3. Each link works once within 24 hours. The tester opens it while signed out and creates a password using the invited email. They receive **Tester · Free Pro** until you revoke access. They can download either installer, then choose **License → Connect account** and confirm the matching code within ten minutes. See the [tester guide](DESKTOP-BETA.md#what-a-tester-will-do).

### Manage invitations and access

Choose **Refresh list** and search by email. Confirm the intended address before each change.

| Status | Action |
| --- | --- |
| Pending or expired | **Replace link** invalidates the previous invitation and shows a new link once. **Cancel invite** removes the invitation. |
| Active | **Revoke access** ends free Pro and protected downloads. An online refresh returns the app to Trial if there is no other plan. An offline license may last up to 24 hours. Projects and the account stay intact. |
| Active, verified reset request | **Reset password** creates a one-time code. Verify the request with the tester first and deliver the code privately. |

If you lost a link, use **Replace link**. If a tester just redeemed it, refresh the list before taking action. Existing accounts should sign in. **Create link** is for new accounts. Keep links and codes out of screenshots and public messages.

If health or backup checks pause new invitations, cancellation and revocation remain available while the dashboard is connected. The private **VODLoot Tester Links** utility remains available for maintenance and recovery. Never share it with testers.

## Link the owner's installed app

1. On your PC or Mac, open VODLoot 0.2.7 and select **License → Connect account**. Keep the displayed code private. If the app opens the public tester sign-in page, close that tab. Owner sign-in is private.
2. On the connected owner Mac, sign in on the [private Desktop page](https://127.0.0.1:44240/#desktop). Enter the 12-character code from your own app in **Link code** and choose **Approve device** within ten minutes. Only one computer can be linked at a time. Use **Unlink device** here before switching.
3. Return to VODLoot and look for **Owner · Free Pro**. Choose **Refresh license** if needed. To test reviews, go to **Settings → Write feedback**, answer a question, then choose **Share with owner**. Usage sharing is optional.

## Approved installer files

The founder confirmed permission to include the 20 supplied videos on Windows and Mac. Both refreshed 0.2.7 packages include 16 Mega Ramp and four Parkour choices. Match the full hash before use. Older builds with the same filenames contained either 22 videos or two. They are retired. Both files are protected by a tester account.

| Standard installer | Bytes | SHA-256 |
| --- | ---: | --- |
| VODLoot-0.2.7-x64.exe | 413528551 | `92a33e40e8401fc2cb223ab3deb02dbfb3a26017476bcdf4a2f86883ab7e9a71` |
| VODLoot-0.2.7-arm64.dmg | 435947850 | `91a89cf68ab8014e7d299ebed9c98674b7de92586d61e05f67125e9c581aac99` |

Windows remains unsigned. The Mac app has an ad hoc signature and lacks notarization. Stop on a browser or system block. Keep protections enabled. The founder tested the previous 0.2.6 release on Windows and Mac. Record native 0.2.7 checks separately.

## Rehearse with temporary accounts

Run from the checkout with dependencies installed and Node 24.12 or later in the 24.x series. The owner and recovery tests need the OS to confirm encrypted storage on the development machine.

```sh
node --test --test-name-pattern='tester links|Intel requires Pro|tester signup|current tester|activation survives|signed device|only the account holder|only the designated owner|linking requires' \
  tests/accounts.test.ts tests/license-flow.test.ts tests/tester-recovery.test.ts tests/license-client.test.ts
```

Expect nine passes. These tests work in process with temporary databases and generated keys. They cover email matching, expiry, replacement, single use, free Pro, Intel Lite authorization, device linking, offline expiry, revocation and password reset. No message or usable invitation leaves the test.

For the [application and approval](tests/invite-journey.mjs) and [tester walkthrough](deploy/test-tester-journey.mjs), use the prepared release Mac with Chrome and the local Caddy binary. Run `npm run build` and `npm run test:hosted`. The rehearsal simulates Netlify’s notification and captures the email locally. Check for one invitation, its 24-hour deadline and a sent date. Follow its link through signup, both sample downloads, device approval, free Pro, feedback in the owner report and revocation. Verify real inbox delivery and installation separately.

For a separate walkthrough of the private dashboard, run `npm run build` and `npm run test:owner-testers` on the prepared Mac. The test uses temporary accounts, a simulated clipboard and local HTTPS. It covers replacement, cancellation, free Pro signup, password recovery and revocation without accessing the live owner session.

## External invitations

Select consenting applicants with the founder before contacting anyone. Confirm platform eligibility and start with a small group. Affiliate interest alone does not authorize a tester invitation. Keep billing off. Never publish the private links.
