-- Migration 0023: Fase 2 — Identidad propia, foto de portada, Open Graph,
-- disponibilidad horaria de Vecy Agenda Pro y trazabilidad Ley 1581 / Ley 527.
-- 100% idempotente y compatible con PostgreSQL 17.11 (Contabo) y Supabase.

-- 1. Trazabilidad jurídica Ley 1581/527 y estado de verificación en solicitudes (Agenda Pro)
ALTER TABLE public.solicitudes
  ADD COLUMN IF NOT EXISTS consent_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS consent_ip varchar(64),
  ADD COLUMN IF NOT EXISTS consent_user_agent text,
  ADD COLUMN IF NOT EXISTS consent_text_version varchar(40),
  ADD COLUMN IF NOT EXISTS verification_status varchar(30) NOT NULL DEFAULT 'pending_validation',
  ADD COLUMN IF NOT EXISTS verification_sources jsonb;

CREATE INDEX IF NOT EXISTS idx_solicitudes_agent_created
  ON public.solicitudes (agent_id, created_at DESC);

-- 2. Foto de portada explícita en propiedades y galería/portada en requerimientos
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS cover_image_url text;

ALTER TABLE public.requirements
  ADD COLUMN IF NOT EXISTS cover_image_url text,
  ADD COLUMN IF NOT EXISTS images jsonb;

-- 3. Biografía, redes sociales y disponibilidad horaria en agencias marca blanca
ALTER TABLE public.agencies
  ADD COLUMN IF NOT EXISTS biography text,
  ADD COLUMN IF NOT EXISTS social_links jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS availability_schedule jsonb;
