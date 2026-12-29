# VODLoot hosting and recovery

The public checkout includes the account service, invitation checks, recovery logic, download gate, web assets, sample service boundary and local test harnesses. The owner keeps the live server addresses, privileged scripts, deployment records, credentials and operational runbooks on the release Mac. The release Mac has additional guides in this directory for maintenance, account recovery, hosted setup, monitoring and private downloads. Never commit a server staging folder, installer, private video library, invitation or recovery archive.

## Owner website

The dedicated admin build runs separately from the public account portal. With the project dependencies installed, run `npm run build`, `npm run build:admin` and `npm run test:admin` on the prepared Mac. The tests use disposable accounts and a virtual passkey. The admin assets and server bundle belong only in the private deployment kit. Publish no key, form payload, operator cookie or database in a static site.

A restricted service on loopback holds the private owner session. The browser receives a short-lived host-only cookie. Passkey verification precedes password sign-in. Each form read or change depends on a current owner grant from the private service. Registration, recovery, arbitrary forwarding and downloads are excluded. The private Mac shortcut remains the fallback.

The inbox receives a signed [Netlify form notification](https://docs.netlify.com/manage/forms/notifications/) covering the two reviewed forms. Check the notification after any form change. Verify form identifiers, consent strings and the [signature](https://docs.netlify.com/deploy/deploy-notifications/#payload-signature) before import. Refresh in the dashboard reloads stored requests. Reconcile missed deliveries against verified submissions if the service was offline. Avoid logging addresses or secrets.

The admin service verifies separate SQLite copies at startup and every 12 hours on the encrypted volume, retaining the newest 14 completed sets. Existing account backups exclude those files. A separate [encrypted backup](../ADMIN-RECOVERY.md) runs every six hours and is checked on the owner Mac. Keep both the licensing and dashboard archives available. After a restart, restore licensing, the tester portal and private dashboard first. Restore the admin service using the existing databases and signing configuration, then check the two hosts and reconcile forms. Keep the original private listener off the public gateway.

### Approval email

Only the owner service sends email. Enroll a [domain-restricted sending key](https://resend.com/docs/dashboard/api-keys/permissions) for the verified domain. Keep receiving in Zoho and disable click and open tracking. Protect the key on the encrypted volume in the admin working directory as `outbound-key` with root ownership, group vlconsole and mode 0640. Never put it in a website variable, installer or request payload. The relay at `/run/vodloot-invites/resend.sock` accepts only the service group and forwards TLS exclusively to api.resend.com on 443. The application checks the TLS name. The owner service retains its loopback network restriction. Tests never load the live key.

- On restart, restore the account and private owner services, then the socket and relay configuration before the owner dashboard. Check the service identity, encrypted mount and latest recovery copy. Test the relay with an unauthenticated HTTPS request and confirm the public portal denies owner access. Keep existing passkeys, notifications and databases. Do not rerun first enrollment.
- A failed or withdrawn key requires a new domain-limited key. Replace it privately and atomically using the original permissions. Restart just the admin service, confirm the new setup with one expressly approved internal recipient, then retire the old key. A successful network probe alone does not confirm mail acceptance.
- Check Netlify’s [Spam submissions](https://docs.netlify.com/manage/forms/spam-filters/) if an application is missing. Review each case individually. Confirm the request appears once in the dashboard after verification. Reconciliation uses verified requests only and never emails them.
- Run `npm run test:hosted` for a local enrollment, invitation and review walkthrough. It uses a simulated notification, captured mail and two protected download fixtures. A confirmed provider response marks a request sent. If the result is uncertain, compare the recipient and time with Resend before manually replacing any link. The system does not retry automatically.

## Public marketing site

Netlify builds only `marketing-dist` from the reviewed main branch. The [Windows](https://vodloot.com/testers#windows) and [Mac](https://vodloot.com/testers#mac) application forms record interest. No account data, server processes or installers belong in that publication.

## Invite-only account service

The temporary owner download was retired early with approval on 29 December 2026. [app.vodloot.com](https://app.vodloot.com/) serves sign-in, device linking, optional feedback and both protected installers. First-time registration requires a personal [tester invitation](../TESTER-LINKS.md). Clients keep projects and media local. The operator connection stays private. General registration, billing and server video processing are disabled.

The [owner Mac shortcut](../TESTER-LINKS.md#create-a-link-on-the-owner-mac) connects to a dedicated private dashboard. This listener enforces **Tester access** for the Mac shortcut and the separate admin service. It shares the existing account database and delegates sign-in and device approval to the original private service. Never route the original listener directly through the public gateway. A failed readiness check suspends invitations and reset codes while the operator can still revoke access. Run `npm run test:owner-testers` after a build for the isolated dashboard walkthrough.

After a reboot, unlock the encrypted volume and restore private licensing first. The hosted services run under supervision for this beta and do not automatically start at boot. Restore the private dashboard after the account service. Verify both approved manifests, owner isolation, protected downloads and monitoring before resuming invitations. Preserve current databases when rolling back.

Use Node 24.12 or later in the 24.x series and `npm ci`. Run `npm test`, `npm run build` and the focused tests in the checklist. On a prepared test machine, `npm run test:hosted` uses loopback with test accounts and synthetic files. `npm run test:issuer-recovery` restores a disposable service in a fresh process. These checks do not authorize distribution.

The private operations kit is required for `test:issuer`, `test:operations`, `test:maintenance`, `test:storage` and `stage:windows`. These tasks check the specific release host or its operator tooling. Use the protected guides on the release Mac for maintenance, backup and restore. A real recovery pass requires independent recovery material, a verified restore and a matched signing identity.
