BEGIN;

CREATE TABLE public.volunteering_activities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE RESTRICT,
    -- Keep the immutable attribution even if the author account is later removed.
    created_by uuid NOT NULL,
    date date NOT NULL CHECK (date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    name text NOT NULL CHECK (char_length(name) <= 160 AND name ~ '[^[:space:]]'),
    hours_per_participant numeric NOT NULL CHECK (
        hours_per_participant > 0 AND hours_per_participant <= 1000
        AND hours_per_participant = trunc(hours_per_participant, 2)
    ),
    participants integer NOT NULL CHECK (participants BETWEEN 1 AND 1000000),
    hourly_rate numeric NOT NULL CHECK (
        hourly_rate BETWEEN 0 AND 1000000 AND hourly_rate = trunc(hourly_rate, 4)
    ),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    people_reached integer NOT NULL CHECK (people_reached BETWEEN 0 AND 1000000000)
);

CREATE INDEX volunteering_activities_company_date_id_idx
    ON public.volunteering_activities (company_id, date DESC, id DESC);

ALTER TABLE public.volunteering_activities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.volunteering_activities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.volunteering_activities TO authenticated;

CREATE POLICY volunteering_activities_select_member
    ON public.volunteering_activities
    FOR SELECT
    TO authenticated
    USING (public.is_company_member(company_id));

-- Only the server can submit writes after validating the exact accepted currencies
-- and currency-specific rounded total with the shared schema.
CREATE FUNCTION public.klimatka_save_volunteering_activity(
    p_secret_hash text,
    p_company_id uuid,
    p_date date,
    p_name text,
    p_hours_per_participant numeric,
    p_participants integer,
    p_hourly_rate numeric,
    p_currency text,
    p_people_reached integer,
    p_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
    v_role text;
    v_expected_hash text;
    v_activity public.volunteering_activities;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT secret_hash INTO v_expected_hash
    FROM public.klimatka_environment_write_guard
    WHERE id = 1;
    IF v_expected_hash IS NULL OR p_secret_hash IS DISTINCT FROM v_expected_hash THEN
        RAISE EXCEPTION 'volunteering write authorization failed';
    END IF;

    SELECT role INTO v_role
    FROM public.company_memberships
    WHERE company_id = p_company_id AND user_id = v_user_id AND revoked_at IS NULL
    FOR SHARE;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'active company membership required' USING ERRCODE = '42501';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.volunteering_activities (
            company_id, created_by, date, name, hours_per_participant,
            participants, hourly_rate, currency, people_reached
        ) VALUES (
            p_company_id, v_user_id, p_date, p_name, p_hours_per_participant,
            p_participants, p_hourly_rate, p_currency, p_people_reached
        ) RETURNING * INTO v_activity;
    ELSE
        SELECT activity.* INTO v_activity
        FROM public.volunteering_activities AS activity
        WHERE activity.company_id = p_company_id AND activity.id = p_id
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'volunteering activity not found' USING ERRCODE = 'P0002';
        END IF;
        IF v_role <> 'admin' AND v_activity.created_by IS DISTINCT FROM v_user_id THEN
            RAISE EXCEPTION 'members may only update their own activities' USING ERRCODE = '42501';
        END IF;

        UPDATE public.volunteering_activities
        SET date = p_date,
            name = p_name,
            hours_per_participant = p_hours_per_participant,
            participants = p_participants,
            hourly_rate = p_hourly_rate,
            currency = p_currency,
            people_reached = p_people_reached
        WHERE company_id = p_company_id AND id = p_id
        RETURNING * INTO v_activity;
    END IF;

    RETURN to_jsonb(v_activity);
END;
$function$;

REVOKE ALL ON FUNCTION public.klimatka_save_volunteering_activity(text, uuid, date, text, numeric, integer, numeric, text, integer, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.klimatka_save_volunteering_activity(text, uuid, date, text, numeric, integer, numeric, text, integer, uuid)
    TO authenticated;

COMMIT;
