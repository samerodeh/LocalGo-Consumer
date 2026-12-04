# LocalGO sign-in and recovery setup

The app has a Google sign-in button and PKCE callback route,
and a FastAPI-owned password reset flow. Provider credentials and SMTP secrets
belong in dashboards or server environment settings, never in this repository.

## Google

The connected Supabase project reports `google: true` at `/auth/v1/settings`.
Google is enabled under **Supabase → Authentication → Providers**.

Use a Google Cloud OAuth **Web application** client.
Register this provider callback with Google:

`https://sxednzdbbfjxdvezmouf.supabase.co/auth/v1/callback`

Place its Client ID and Client Secret in Supabase's Google provider settings.

In **Supabase → Authentication → URL Configuration**, allow the app callback
`localgo://auth-callback`. For web testing, also allow
`http://localhost:19006/auth-callback`; add the exact production web callback
when one exists. The app requests a PKCE code, exchanges it using the same
Supabase client, and persists the resulting session. Test Google sign-in on an
Android device and in the browser.

## Password recovery

1. The migration `supabase/migrations/20261203211010_localgo_password_reset.sql`
   is applied to the connected LocalGo project. Apply it to other environments
   before enabling their password-reset endpoint.
2. Configure an SMTP sender for a LocalGO-controlled domain. Put `SMTP_HOST`,
   `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and `SMTP_USE_SSL`
   only in the FastAPI deployment environment. Configure SPF, DKIM, and DMARC
   for the sending domain with your provider.
3. Set `PASSWORD_RESET_PUBLIC_URL` to the backend's HTTPS origin and generate
   `PASSWORD_RESET_PEPPER` once with
   `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep the
   pepper stable across backend replicas and restarts.
4. Restart FastAPI and confirm `/health` reports
   `passwordResetConfigured: true`. Request a reset for a disposable test
   account, check the branded email, set a new password, and verify the link
   cannot be used a second time.

The backend returns the same request message for known and unknown emails,
limits requests per email and IP, and stores only token digests. A reset link
expires after 20 minutes. It opens a FastAPI page; the token stays in the URL
fragment and is removed from browser history before submission.
