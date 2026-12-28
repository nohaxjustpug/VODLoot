# VODLoot domain, email and Tally setup — 2026-12-27

## Decisions and current status
- Founder approved Tally Free and proposed 15% affiliate commission (existing first-three-paid-months structure unchanged; no live referral program or payouts approved).
- Founder reports vodloot.com is now registered and Zoho Mail mailboxes/configuration are set up. Registrar, actual costs, address inventory and mail delivery/authentication have not been independently verified in this session.
- Prefer Spaceship: advertised .com $9.48 first year + $0.20 ICANN fee = $9.68; current renewal $10.68 + $0.20 = $10.88/year. Namecheap quoted $12.08 first year and $19.98 renewal (check applicable fees). .xyz costs less initially but renews higher at Spaceship. Do not assume standard price is final checkout price; no add-ons, purchases or accounts until approved.
- A preliminary live USPTO phrase search for VODLoot and VOD LOOT returned zero results. This is NOT comprehensive clearance; search similar marks, common-law use, app/social namespaces and get appropriate legal review before significant brand spend or launch.
- Conventional .com registration is renewable, not perpetual. Do not purchase multiple years or recurring extras without approval.

## Domain registration
1. Founder approves exact domain, registrar, term, total and renewal terms. Recheck availability and final price on Spaceship. Use truthful registrant details, free privacy if eligible, secure recovery and 2FA. Stop if premium or unexpected cost/terms; no hosting bundle. Keep credentials out of chat, Git and issue records.
2. Verify ownership/email and registrar DNS control. Keep existing DNS intact; if no existing records, configure only the authorized services. Do not publish VODLoot website or app until separate approval.
3. Record registrar, renewal date, amount and authorized owner in private operations records (never store credentials or contact details in repo).

## Zoho Mail
1. Use US Zoho Mail Free Forever if offered to the new organization (one domain, up to 5 mail users, 5 GB per user, web/mobile access; IMAP/POP restrictions). Verify exact plan at signup; if unavailable, stop, price Mail Lite separately and ask founder. No purchase or account creation without approval.
2. Add vodloot.com to Zoho Admin Console. Copy the actual ownership verification TXT from Zoho to Spaceship DNS and verify. Do not invent it.
3. Suggested public addresses: hello@vodloot.com (applications/contact), support@vodloot.com (help), partnerships@vodloot.com (affiliate program), privacy@vodloot.com (data requests). Start with one founder-controlled mailbox and only set up supported aliases or groups; confirm inbound and reply identity. Do not expose founder's personal mailbox. A private admin account may be separate if appropriate.
4. Publish the exact MX, SPF, DKIM values and selector generated for the organization's data center. Use one SPF record; avoid conflicting MX. Use Zoho-generated DMARC policy initially monitoring with appropriate report destination, then move toward enforcement after verifying legitimate traffic. Verify each record in both DNS and Zoho. Use 2FA and recovery settings.
5. Send and receive one labeled test between authorized accounts. Confirm SPF, DKIM and DMARC in received headers. Verify aliases and owner access. No external outreach yet.

## Tally
Founder authorized account creation, completed Tally authentication, and reports changing the account email from personal to VODLoot business email. The exact login mailbox was not inspected. Founder confirmed privacy@vodloot.com for applicant privacy requests. Tally connection has access to saved private draft https://tally.so/forms/EqLzLX; founder approved publication and the form is live at https://tally.so/r/EqLzLX. Desktop respondent QA and retrieval of a labeled synthetic submission passed; mobile, duplicate rejection and CSV export not tested. Manual retention implementation and dummy cleanup remain pending. No custom domain or paid upgrades; use verified tally.so responder link after approval. Keep submission access restricted and manually apply approved retention. Obtain founder approval for first exact community/link/message and moderator permission before posting. No mass outreach.

## Evidence / official references
- https://www.spaceship.com/domains/ (price list, accessed 2026-12-27)
- https://www.namecheap.com/domains/registration/results/?domain=vodloot.com (EPP check on 2026-12-27)
- https://rdap.verisign.com/com/v1/domain/vodloot.com (registry status via RDAP lookup)
- https://tmsearch.uspto.gov/ (live phrase searches, no exact results; no legal conclusion)
- https://www.icann.org/resources/pages/faqs-84-2012-02-25-en (domain rights and renewals)
- https://www.zoho.com/mail/zohomail-pricing.html and https://www.zoho.com/mail/complete-guide-to-setup-zohomail.html
- https://www.zoho.com/mail/help/adminconsole/domain-verification.html
- https://www.zoho.com/mail/help/adminconsole/configure-email-delivery.html
- https://www.zoho.com/mail/help/adminconsole/spf-configuration.html
- https://www.zoho.com/mail/help/adminconsole/dkim-configuration.html
- https://www.zoho.com/mail/help/adminconsole/dmarc-policy.html
- https://tally.so/help/plans-and-pricing and https://tally.so/help/fair-use-policy
