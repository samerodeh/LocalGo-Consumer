-- LocalGO owns recovery tokens and request throttling. Supabase Auth remains the
-- credential store; only the FastAPI service role can invoke these functions.
BEGIN;

CREATE TABLE public.localgo_password_reset_requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email_fingerprint text NOT NULL CHECK (email_fingerprint ~ '^[0-9a-f]{64}$'),
    ip_fingerprint text NOT NULL CHECK (ip_fingerprint ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX localgo_reset_requests_email_time
    ON public.localgo_password_reset_requests (email_fingerprint, created_at DESC);
CREATE INDEX localgo_reset_requests_ip_time
    ON public.localgo_password_reset_requests (ip_fingerprint, created_at DESC);

CREATE TABLE public.localgo_password_reset_tokens (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);
CREATE INDEX localgo_reset_tokens_user ON public.localgo_password_reset_tokens (user_id);

ALTER TABLE public.localgo_password_reset_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.localgo_password_reset_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.localgo_password_reset_requests, public.localgo_password_reset_tokens
    FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.localgo_password_reset_requests, public.localgo_password_reset_tokens
    TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.localgo_password_reset_requests_id_seq TO service_role;

CREATE FUNCTION public.issue_localgo_password_reset(
    p_email text,
    p_email_fingerprint text,
    p_ip_fingerprint text,
    p_token_hash text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user_id uuid;
    v_now timestamptz := now();
BEGIN
    IF p_email IS NULL OR length(p_email) > 254
       OR p_email_fingerprint !~ '^[0-9a-f]{64}$'
       OR p_ip_fingerprint !~ '^[0-9a-f]{64}$'
       OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Invalid recovery request' USING ERRCODE = '22023';
    END IF;

    -- Serialize requests for the same email and IP across backend replicas.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('email:' || p_email_fingerprint, 0));
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ip:' || p_ip_fingerprint, 0));
    IF EXISTS (
        SELECT 1 FROM public.localgo_password_reset_requests
        WHERE email_fingerprint = p_email_fingerprint
          AND created_at > v_now - interval '60 seconds'
    ) OR (
        SELECT count(*) FROM public.localgo_password_reset_requests
        WHERE email_fingerprint = p_email_fingerprint
          AND created_at > v_now - interval '1 hour'
    ) >= 3 OR (
        SELECT count(*) FROM public.localgo_password_reset_requests
        WHERE ip_fingerprint = p_ip_fingerprint
          AND created_at > v_now - interval '1 hour'
    ) >= 120 THEN
        RETURN false;
    END IF;

    -- Count unknown addresses too, so the throttle does not reveal membership.
    INSERT INTO public.localgo_password_reset_requests (email_fingerprint, ip_fingerprint)
        VALUES (p_email_fingerprint, p_ip_fingerprint);

    SELECT id INTO v_user_id FROM auth.users
        WHERE pg_catalog.lower(email) = pg_catalog.lower(p_email)
          AND email_confirmed_at IS NOT NULL
        LIMIT 1;
    IF v_user_id IS NULL THEN
        RETURN false;
    END IF;

    DELETE FROM public.localgo_password_reset_tokens
        WHERE user_id = v_user_id AND consumed_at IS NULL;
    INSERT INTO public.localgo_password_reset_tokens (token_hash, user_id, expires_at)
        VALUES (p_token_hash, v_user_id, v_now + interval '20 minutes');
    RETURN true;
END;
$$;

CREATE FUNCTION public.claim_localgo_password_reset(p_token_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user_id uuid;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
        RETURN NULL;
    END IF;
    UPDATE public.localgo_password_reset_tokens
       SET consumed_at = now()
     WHERE token_hash = p_token_hash
       AND consumed_at IS NULL
       AND expires_at > now()
     RETURNING user_id INTO v_user_id;
    RETURN v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_localgo_password_reset(text,text,text,text),
    public.claim_localgo_password_reset(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_localgo_password_reset(text,text,text,text),
    public.claim_localgo_password_reset(text) TO service_role;

COMMIT;
