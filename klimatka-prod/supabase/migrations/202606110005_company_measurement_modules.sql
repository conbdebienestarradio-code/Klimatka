BEGIN;

CREATE TABLE public.company_measurement_modules (
    id text PRIMARY KEY DEFAULT ('company-module-' || gen_random_uuid()::text)
        CHECK (id ~ '^company-module-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    template_id text NOT NULL CHECK (template_id IN (
        'business-travel', 'commuting', 'freight', 'purchases',
        'water-reuse', 'water-discharge', 'water-quality', 'custom'
    )),
    name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120 AND name !~ '^[[:space:]]|[[:space:]]$'),
    description text NOT NULL CHECK (char_length(description) <= 500 AND description !~ '^[[:space:]]|[[:space:]]$'),
    unit text NOT NULL CHECK (char_length(unit) BETWEEN 1 AND 40 AND unit !~ '^[[:space:]]|[[:space:]]$'),
    metric_name text NOT NULL CHECK (char_length(metric_name) BETWEEN 1 AND 80 AND metric_name !~ '^[[:space:]]|[[:space:]]$'),
    emission_scope integer,
    factor_value double precision,
    source_reference text,
    valid_from date,
    CONSTRAINT company_measurement_modules_emission_check CHECK (
        (emission_scope IS NULL AND factor_value IS NULL AND source_reference IS NULL AND valid_from IS NULL)
        OR (
            emission_scope IS NOT NULL AND emission_scope IN (1, 3)
            AND (template_id = 'custom' OR (template_id IN ('business-travel', 'commuting', 'freight', 'purchases') AND emission_scope = 3))
            AND factor_value IS NOT NULL AND factor_value BETWEEN 0 AND 1e12
            AND source_reference IS NOT NULL AND char_length(source_reference) BETWEEN 5 AND 500
            AND source_reference !~ '^[[:space:]]|[[:space:]]$'
            AND valid_from IS NOT NULL AND valid_from BETWEEN DATE '0001-01-01' AND DATE '9999-12-01'
            AND extract(day FROM valid_from) = 1
        )
    )
);

CREATE UNIQUE INDEX company_measurement_modules_company_name_key
    ON public.company_measurement_modules (company_id, lower(name));
CREATE INDEX company_measurement_modules_company_id_idx
    ON public.company_measurement_modules (company_id, id);

CREATE TRIGGER company_measurement_modules_no_change
    BEFORE UPDATE OR DELETE ON public.company_measurement_modules
    FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_change('company measurement modules are immutable');
CREATE TRIGGER company_measurement_modules_no_truncate
    BEFORE TRUNCATE ON public.company_measurement_modules
    FOR EACH STATEMENT EXECUTE FUNCTION public.reject_immutable_change('company measurement modules are immutable');

ALTER TABLE public.company_measurement_modules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.company_measurement_modules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.company_measurement_modules TO authenticated;

CREATE POLICY company_measurement_modules_select_member
    ON public.company_measurement_modules
    FOR SELECT TO authenticated
    USING (public.is_company_member(company_id));

CREATE FUNCTION public.klimatka_environment_create_company_module(
    p_secret_hash text,
    p_company_id uuid,
    p_template_id text,
    p_name text,
    p_description text,
    p_unit text,
    p_metric_name text,
    p_emission_scope integer,
    p_factor_value double precision,
    p_source_reference text,
    p_valid_from date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_expected_hash text;
    v_module public.company_measurement_modules;
BEGIN
    SELECT secret_hash INTO v_expected_hash
    FROM public.klimatka_environment_write_guard
    WHERE id = 1;
    IF v_expected_hash IS NULL OR p_secret_hash IS DISTINCT FROM v_expected_hash THEN
        RAISE EXCEPTION 'environment write authorization failed' USING ERRCODE = '42501';
    END IF;
    IF NOT public.is_company_admin(p_company_id) THEN
        RAISE EXCEPTION 'company admin required' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.company_measurement_modules (
        company_id, template_id, name, description, unit, metric_name,
        emission_scope, factor_value, source_reference, valid_from
    ) VALUES (
        p_company_id, p_template_id, p_name, p_description, p_unit, p_metric_name,
        p_emission_scope, p_factor_value, p_source_reference, p_valid_from
    ) RETURNING * INTO v_module;

    RETURN to_jsonb(v_module) - 'company_id';
END;
$function$;

REVOKE ALL ON FUNCTION public.klimatka_environment_create_company_module(text, uuid, text, text, text, text, text, integer, double precision, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.klimatka_environment_create_company_module(text, uuid, text, text, text, text, text, integer, double precision, text, date) TO authenticated;

CREATE INDEX calculation_runs_emitting_source_idx
    ON public.calculation_runs (tenant_id, facility_id, reporting_period, lower(btrim(source_reference)))
    WHERE co2e_total_tonnes IS NOT NULL AND factor_value IS NOT NULL;

CREATE FUNCTION public.reject_duplicate_company_module_emissions()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_source text := lower(btrim(NEW.source_reference));
BEGIN
    -- Lock even legacy emitters: either kind of run can win the insert race.
    -- At READ COMMITTED, the separate query below takes a fresh snapshot after waiting.
    PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(
        'company-module-gei', NEW.tenant_id, NEW.facility_id, NEW.reporting_period, v_source
    )::text, 0));

    IF EXISTS (
        SELECT 1
        FROM public.calculation_runs AS run
        WHERE run.tenant_id = NEW.tenant_id
          AND run.facility_id = NEW.facility_id
          AND run.reporting_period = NEW.reporting_period
          AND lower(btrim(run.source_reference)) = v_source
          AND run.co2e_total_tonnes IS NOT NULL
          AND run.factor_value IS NOT NULL
          AND (
              (NEW.category = 'CUSTOM' AND NEW.subcategory LIKE 'company-module-%')
              OR (run.category = 'CUSTOM' AND run.subcategory LIKE 'company-module-%')
          )
    ) THEN
        RAISE EXCEPTION 'duplicate company measurement module emissions' USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.reject_duplicate_company_module_emissions() FROM PUBLIC, anon, authenticated;

-- Recalculations use DELETE + INSERT. The existing UPDATE guard permits only
-- clearing created_by (for auth-user deletion), which cannot alter the GEI key.
CREATE TRIGGER calculation_runs_no_duplicate_company_module_emissions
    BEFORE INSERT ON public.calculation_runs
    FOR EACH ROW WHEN (NEW.co2e_total_tonnes IS NOT NULL AND NEW.factor_value IS NOT NULL)
    EXECUTE FUNCTION public.reject_duplicate_company_module_emissions();

COMMIT;
