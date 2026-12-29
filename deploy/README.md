# VODLoot hosting and recovery

The public checkout includes the account service, invitation checks, recovery logic, download gate, web assets, sample service boundary and local test harnesses. The owner keeps the live server addresses, privileged scripts, deployment records, credentials and operational runbooks on the release Mac. The release Mac has additional guides in this directory for maintenance, account recovery, hosted setup, monitoring and private downloads. Never commit a server staging folder, installer, private video library, invitation or recovery archive.

## Public marketing site

Netlify builds only `marketing-dist` from the reviewed main branch. The [Windows](https://vodloot.com/testers#windows) and [Mac](https://vodloot.com/testers#mac) application forms record interest. No account data, server processes or installers belong in that publication.

## Private installer test

The existing code-protected download at [download.vodloot.com](https://download.vodloot.com/) is for the founder alone. The current window closes at **03:50:55 UTC on 30 December 2026**. A new browser session can use the same code until then. Check for **20 backgrounds** next to the 0.2.6 version. Use the [desktop checklist](../DESKTOP-BETA.md) and the matching version of each file. After the window, verify the shutdown record, absence of all download services, sockets, firewall exceptions and payloads, then confirm the private issuer and both monitoring timers are healthy. Keep the account rehearsal closed until these checks pass.

## Account service and invitations

Browser sign-in, the private operator session and installer delivery have distinct access controls. The account-only rehearsal permits linking existing accounts. It keeps registration and downloads closed. The [tester checklist](../TESTER-LINKS.md) explains how to qualify the standard builds before a separate enrollment decision. Each accepted tester gets free Pro. No live charge is part of the flow.

Use Node 24.12 or later in the 24.x series and `npm ci`. Run `npm test`, `npm run build` and the focused tests in the checklist. On a prepared test machine, `npm run test:hosted` uses loopback with test accounts and synthetic files. `npm run test:issuer-recovery` restores a disposable service in a fresh process. These checks do not authorize distribution.

The private operations kit is required for `test:issuer`, `test:operations`, `test:maintenance`, `test:storage` and `stage:windows`. These tasks check the specific release host or its operator tooling. Use the protected guides on the release Mac for maintenance, backup and restore. A real recovery pass requires independent recovery material, a verified restore and a matched signing identity.
