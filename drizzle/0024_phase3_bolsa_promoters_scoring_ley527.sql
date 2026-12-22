-- Migration 0024: Fase 3 — Bolsa de Activos Colaborativa (40/10/10/40), tope atómico de 7 agentes promotores,
-- Vecy Scoring Engine con deduplicación antifraude y trazabilidad electrónica Ley 527 de 1999.
-- 100% idempotente y compatible con PostgreSQL 17.11 (VPS Contabo) y Supabase (RLS).

-- 1. Bandera de habilitación de Bolsa en inmuebles y atribución de promotor en solicitudes (Agenda Pro)
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS bolsa_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.solicitudes
  ADD COLUMN IF NOT EXISTS bolsa_ref_code varchar(48),
  ADD COLUMN IF NOT EXISTS bolsa_promoter_user_id integer REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_solicitudes_bolsa_promoter
  ON public.solicitudes (bolsa_promoter_user_id, created_at DESC)
  WHERE bolsa_promoter_user_id IS NOT NULL;

-- 2. Inscripciones formales de agentes promotores en Bolsa Colaborativa (máximo 7 por inmueble)
CREATE TABLE IF NOT EXISTS public.bolsa_property_promoters (
  id serial PRIMARY KEY,
  property_id integer NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  promoter_user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ref_code varchar(48) NOT NULL UNIQUE,
  status varchar(24) NOT NULL DEFAULT 'active',
  points_total integer NOT NULL DEFAULT 0,
  valid_clicks_count integer NOT NULL DEFAULT 0,
  deep_interactions_count integer NOT NULL DEFAULT 0,
  scheduled_visits_count integer NOT NULL DEFAULT 0,
  terms_accepted_at timestamptz NOT NULL,
  terms_ip varchar(64),
  terms_user_agent text,
  terms_version varchar(48) NOT NULL,
  terms_hash_sha256 varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, promoter_user_id)
);

CREATE INDEX IF NOT EXISTS idx_bolsa_promoters_property_status
  ON public.bolsa_property_promoters (property_id, status);

CREATE INDEX IF NOT EXISTS idx_bolsa_promoters_user_status
  ON public.bolsa_property_promoters (promoter_user_id, status);

CREATE INDEX IF NOT EXISTS idx_bolsa_promoters_ref_code
  ON public.bolsa_property_promoters (ref_code);

-- 3. Eventos verificados del Vecy Scoring Engine con deduplicación antifraude
CREATE TABLE IF NOT EXISTS public.bolsa_scoring_events (
  id serial PRIMARY KEY,
  enrollment_id integer NOT NULL REFERENCES public.bolsa_property_promoters(id) ON DELETE CASCADE,
  property_id integer NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  promoter_user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type varchar(32) NOT NULL,
  points integer NOT NULL,
  dedup_key varchar(128) NOT NULL UNIQUE,
  visitor_fingerprint_hash varchar(64),
  visitor_ip varchar(64),
  visitor_user_agent text,
  solicitud_id bigint,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bolsa_events_enrollment_created
  ON public.bolsa_scoring_events (enrollment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bolsa_events_property
  ON public.bolsa_scoring_events (property_id, created_at DESC);

-- 4. RLS compatible con PostgreSQL 17.11 nativo (Contabo) y Supabase
DO $$
DECLARE
  t text;
  has_service_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
  has_anon_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_auth_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'bolsa_property_promoters',
    'bolsa_scoring_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF has_service_role THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'service_role_all_' || t, t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', 'service_role_all_' || t, t);
    END IF;
    IF has_anon_role THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'deny_anon_' || t, t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO anon USING (false) WITH CHECK (false)', 'deny_anon_' || t, t);
    END IF;
    IF has_auth_role THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'deny_auth_' || t, t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)', 'deny_auth_' || t, t);
    END IF;
  END LOOP;
END $$;
