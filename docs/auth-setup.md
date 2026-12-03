# LocalGO sign-in and recovery setup

The app has working Google and Apple button handlers, a PKCE callback route,
and a FastAPI-owned password reset flow. Provider credentials and SMTP secrets
belong in dashboards or server environment settings, never in this repository.

## Google and Apple

The connected Supabase project currently reports `google: false` and
`apple: false` at `/auth/v1/settings`. Enable each provider under **Supabase →
Authentication → Providers** using the LocalGO credentials you already have.

For **Google**, create/use a Google Cloud OAuth **Web application** client.
Register this provider callback with Google:

`https://sxednzdbbfjxdvezmouf.supabase.co/auth/v1/callback`

Place its Client ID and Client Secret in Supabase's Google provider settings.

For **Apple**, use a Services ID, Team ID, Key ID, and signing key from Apple
Developer. Set the website domain to `sxednzdbbfjxdvezmouf.supabase.co` and
the return URL to the same `/auth/v1/callback` URL above. Put the Apple details
in Supabase's Apple provider settings. Keep the signing key private and plan
for Apple's required client-secret rotation.

In **Supabase → Authentication → URL Configuration**, allow the app callback
`localgo://auth-callback`. For web testing, also allow
`http://localhost:19006/auth-callback`; add the exact production web callback
when one exists. The app requests a PKCE code, exchanges it using the same
Supabase client, and persists the resulting session. Test each provider on an
Android device and an iOS device or simulator after enabling it.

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
