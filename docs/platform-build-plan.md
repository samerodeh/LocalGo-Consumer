# LocalGO platform build plan

This tracks the full product request. A feature is **done** only when its server
rules, app UI, permission checks, automated tests, and relevant device or
connected-service checks pass. Local code alone is not a release.

| Area | Current state | Acceptance gate |
| --- | --- | --- |
| Registration and account recovery | Consumer and driver flows exist; provider and SMTP setup remain external | Real Android sign-up, sign-in, recovery, sign-out and account-switch tests |
| Montreal merchant directory | Two hard-coded food listings; no managed merchant registry; fixed distance claims removed | Published merchants only, accurate hours/categories and computed distances, owner update flow, search/filter tests |
| Secure checkout and clear pricing | Stripe and server-cart quote exist; older paid path now binds customer and item IDs; native release unverified | Server-priced CAD total visible before pay; payment, retry, refund and dispatch tests |
| Live delivery and ETA | Dispatch, claim, progress and photos implemented; approach is foreground-only | Two phones, push and email at every milestone, photo and 400 m tests |
| English, French and Arabic | English UI only | Every customer checkout/support screen translated, RTL checked on device |
| Support local businesses | No verified ownership data | Opt-in merchant attribute and directory section without inferred claims |
| Reviews and ratings | False listing ratings removed; delivered-order review UI, API, and restricted schema built | New paid order through delivery and review on device; moderation and abuse checks |
| Support, complaints and refunds | Order-linked cases and app status screen; role-checked staff triage with audit log built; live refund process and staff account not configured | Staff account setup, customer status notification, documented refund decisions and live tests |
| Promotions, referrals and rewards | Admin-only draft values built; no customer offers or accounting yet | Published rules, eligibility, idempotent ledger and redemption tests |
| Group ordering | Not implemented | Invite/permissions, concurrent cart edits, one payer, clear total and cancellation rules |
| Scheduled delivery | Not implemented | Availability windows, cutoffs, reservations, dispatch timing, DST tests |
| Merchant dashboard | Not implemented | Owner-scoped menus, prices, hours, incoming orders and sales metrics |
| Driver operations | Delivery and chat exist; fabricated distance removed; earnings/support incomplete | Verified payout ledger, support access and route/device checks |
| Grocery and other retail | Food-only product model | Merchant type, category-appropriate catalog and fulfillment rules |
| LocalGO Plus | Admin-only draft price and delivery benefit built; no live subscription | Eligibility, billing, cancellation and audit trail |

The owner deferred halal certification and requested no LocalGO certification
claim for now. Rewards and Plus values will be admin-configurable; no live
discount or subscription should appear without a published rule.

## Release dependencies

- The consumer and driver code is local until deployed. Repository instructions
  prohibit pushing without a later explicit change to that instruction.
- SMTP sender and customer push token setup are required for live progress mail
  and notifications. A physical Android build is required for native acceptance.
- Public proof-photo URLs are still accessible to anyone who has a URL. Move
  to a private bucket with time-limited access before promising photo privacy.
