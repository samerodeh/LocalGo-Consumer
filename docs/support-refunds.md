# Support refunds

The customer opens an order-linked support case. Staff move it to **In review**
and record the investigation. A verified LocalGO admin can then see the paid
order's full CAD amount and confirm one full refund. A support-role account can
review cases but cannot refund. The client cannot supply a payment ID or amount.

The backend reserves one refund per paid order in `localgo_support_refunds`
before contacting Stripe, verifies the PaymentIntent against the stored order
amount, checks for existing Stripe refunds, and uses one order-scoped idempotency
key. A repeated request reconciles the existing refund. The case cannot be
resolved while Stripe reports the refund as pending. The customer sees the
refund amount and status in Help & support, with a Refresh button.

## Development acceptance

1. Deploy the updated backend before testing the updated app. The additive
   `20261208050000_support_refunds.sql` migration is already installed in the
   development Supabase project. Do not apply the private-photo migration as
   part of this step.
2. Assign `app_metadata.localgo_role = "admin"` to a designated **test** user
   through Supabase Auth administration. Do not use editable `user_metadata`.
3. Place a small paid Stripe **test-mode** order with a separate customer user.
   Verify the order exists in dispatch and belongs to that customer.
4. Open an order-linked case as the customer. Move it to In review as staff.
   Confirm the admin screen shows the exact charged amount; tap Issue full refund
   and then Confirm. Verify one Stripe test refund for that PaymentIntent, one
   ledger row, and a visible customer refund status. Repeat the request and
   verify it does not issue a second refund.
5. If Stripe reports `pending`, use Check refund status until it settles, then
   resolve the case with an explanation. Verify a support-role user receives 403
   from the refund route and a foreign customer cannot see the case.

## Uncertain or conflicting refunds

When the API reports an uncertain outcome, retry the **same case**. It first
looks for a matching Stripe refund and records it. If another Stripe refund
exists, or an old reservation has no matching Stripe refund, the API stops.
An operator must inspect the order's PaymentIntent and refund history in Stripe
and the corresponding ledger row before changing any state. Never create a new
case or refund with a new idempotency key to bypass this stop. No automatic
manual-override endpoint exists.

SMTP and customer push configuration are still required for proactive refund
notifications; the in-app status works without them. A real connected paid
test order and designated staff accounts have not yet been created.
