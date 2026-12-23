# Restaurant tablet

Web app: `https://localgo-backend-md2s.onrender.com/restaurant/` (files in `backend/restaurant_web/`).
It is off for every restaurant until `uses_tablet` is true.

## Turn it on, in this order
1. Apply `supabase/migrations/20261223150000_restaurant_orders.sql`.
2. Deploy the backend (push to `main`).
3. Release the new customer and driver apps. Older customer apps cannot answer a missing-item question.
4. Create a Supabase account for the restaurant, then:
   `update localgo_merchants set owner_id = '<user id>', uses_tablet = true where id = 'al-taib';`
5. On Render set `LOCALGO_ALERT_USER_IDS` to your Supabase user id (push when a restaurant is silent for 5 minutes).
6. On the tablet: open the address, sign in, tap "Turn on order sound", add to the home screen, keep it plugged in.

## Limits
- Render's free plan sleeps, so the 5 and 10 minute time limits can run late. A held card is never charged by waiting.
- Turning it off (`uses_tablet = false`) affects new orders only; finish the open ones first.
