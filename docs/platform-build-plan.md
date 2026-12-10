# LocalGO platform build plan

This tracks the full product request. A feature is **done** only when its server
rules, app UI, permission checks, automated tests, and relevant device or
connected-service checks pass. Local code alone is not a release.

| Area | Current state | Acceptance gate |
| --- | --- | --- |
| Registration and account recovery | Consumer and driver flows exist; provider and SMTP setup remain external | Real Android sign-up, sign-in, recovery, sign-out and account-switch tests |
| Order history | Signed-in customer history restores paid orders across devices and preserves verified line prices for new orders; older orders show charged total without invented line prices | Test fresh second-device sign-in and receipt against a paid order |
| Montreal merchant directory | Dev database has managed publication: Al Taib published, Château Kabab draft; public API, owner/admin controls, checkout and Montreal-hours gates, text search, sort, and open/local/type/ETA/delivery-fee filters from published data built. Merchant ownership and real hours are not configured; distance claims removed | Confirm merchant ownership and real hours/categories, computed distances, connected owner/admin and device filter tests |
| Secure checkout and clear pricing | Stripe and server-cart quote exist; older paid path now binds customer and item IDs; native release unverified | Server-priced CAD total visible before pay; payment, retry, refund and dispatch tests |
| Live delivery and ETA | Dispatch, claim, progress and photos implemented; approach is foreground-only. Paid orders waiting over two hours for a driver or pickup update now show customer guidance and appear in a staff queue. | Two phones, push and email at every milestone, photo and 400 m tests; staff follow-up on stalled orders |
| English, French and Arabic | English UI only | Every customer checkout/support screen translated, RTL checked on device |
| Support local businesses | Owner-controlled opt-in field and conditional directory section built; no owner has opted in yet | Connected owner edit and public listing test without inferred claims |
| Reviews and ratings | False listing ratings removed; delivered-order review UI and API, plus admin hide/restore decisions with audit records built | New paid order through delivery and review on device; connected moderation with a real review and abuse policy checks |
| Support, complaints and refunds | Order-linked cases, staff triage, and admin-only full Stripe refund with one-per-order reservation, audit trail, idempotent retry, and customer-visible status built; no refund issued yet. Staff decisions now trigger a best-effort customer or driver push when a device token exists. | Staff account setup, durable notification retry, email sender, manual reconciliation playbook, physical-device push, and sandbox refund test on a real paid order |
| Promotions, referrals and rewards | Admin-only draft values built; no customer offers or accounting yet | Published rules, eligibility, idempotent ledger and redemption tests |
| Group ordering | Not implemented | Invite/permissions, concurrent cart edits, one payer, clear total and cancellation rules |
| Scheduled delivery | Not implemented | Availability windows, cutoffs, reservations, dispatch timing, DST tests |
| Merchant dashboard | Owner-scoped profile/hours, paid order inbox, refund-adjusted sales, recent order counts and popular verified items built. Menu name, category, description, price, photo URL and availability edits share checkout's authoritative catalog; no owners attached yet | Attach a merchant owner; connected owner edit, performance and customer repricing tests, order management and actual settlement |
| Driver operations | Delivery and chat exist; fabricated distance removed; driver support requests and staff triage built. Driver app now shows recorded tips from delivered paid orders, excluding known refunds and unverified older orders; base pay and payouts remain absent | Choose driver base-pay rule, build verified payout ledger, connected driver tip and support case checks, route/device tests |
| Grocery and other retail | Food-only product model | Merchant type, category-appropriate catalog and fulfillment rules |
| LocalGO Plus | Admin-only draft price and delivery benefit built; no live subscription | Eligibility, billing, cancellation and audit trail |

The owner deferred halal certification and requested no LocalGO certification
claim for now. Rewards and Plus values will be admin-configurable; no live
discount or subscription should appear without a published rule.

The development merchant migration is applied. The customer app now requires the
new backend directory route; deploy the backend and attach verified merchant
owners before releasing the new app. The local backend public endpoint was checked
against the connected development database, but owner and admin routes still need
real staff and merchant sessions for connected acceptance.
The managed menu table migration is applied in development. The local backend
returns the current 73 published Al Taib products; no merchant product override
was written because no owner is linked yet. A merchant edit needs an authenticated
owner acceptance test before release. The Home and restaurant screens fetch the
live menu in server-cart mode, and checkout rejects removed items or stale prices.
The cart now offers an explicit idempotent price refresh after a merchant edit;
plain cart reloads keep the saved snapshot and never silently change totals.
The performance function is applied in development and executable only by the
service role. Seven older paid development orders have a null `merchant_id`, so
merchant reports intentionally exclude them; assigning them by a user-supplied
restaurant name would create unverified merchant sales.
Order publication now uses the backend service role after Stripe verification;
the development database has no client INSERT policy or grant. This backend
change must deploy before the next paid order, because the older backend still
publishes through an anonymous key. New paid orders store integer cent
components for merchant gross item value. Existing paid orders without a
verified breakdown are excluded, and the summary is not a settlement ledger.
The local canonical signed-in Goer product endpoint returns 73 Al Taib products
and zero draft Château Kabab products; the unauthenticated merchant order inbox
returns 401. The canonical catalog now filters to published restaurants. Goer
guest chat uses that same live catalog whenever its trusted backend URL is
configured. Unconnected sample mode still contains Château Kabab and is labeled
as a sample.

## Release dependencies

- The consumer and driver code is local until deployed. Repository instructions
  prohibit pushing without a later explicit change to that instruction.
- SMTP sender and customer push token setup are required for live progress mail
  and notifications. A physical Android build is required for native acceptance.
- Proof-photo clients now request one-hour signed URLs and mail uses an
  authenticated Storage read. The private-bucket migration is staged but not
  applied: the connected bucket still reports `public=true`. Deploy both apps
  and backend, then apply `20261208040000_private_order_photos.sql` and verify
  customer/driver access plus denied anonymous access before promising privacy.
