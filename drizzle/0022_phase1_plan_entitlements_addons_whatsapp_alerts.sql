-- Migration 0022: Fase 1 — plan_entitlements, paquetes de recarga (plan_addons / user_addon_credits),
-- vinculación WhatsApp E.164 OTP, preferencias de alertas multicanal y ciclo de vida de suscripciones.
-- Idempotente y compatible con PostgreSQL 17.11 (VPS Contabo) y Supabase (RLS).

-- 1. Tabla centralizada y parametrizable de permisos y cuotas por plan (cero cuotas ilimitadas sin techo)
CREATE TABLE IF NOT EXISTS public.plan_entitlements (
  plan_code varchar(50) PRIMARY KEY,
  name varchar(120) NOT NULL,
  description text,
  monthly_price_cop integer NOT NULL DEFAULT 0,
  annual_price_cop integer NOT NULL DEFAULT 0,
  max_team_seats integer NOT NULL DEFAULT 1,
  max_active_listings integer NOT NULL DEFAULT 5,
  max_jania_ingests_month integer NOT NULL DEFAULT 8,
  custom_website_enabled boolean NOT NULL DEFAULT false,
  custom_domain_enabled boolean NOT NULL DEFAULT false,
  max_ai_agent_messages_month integer NOT NULL DEFAULT 0,
  max_ai_avatars_month integer NOT NULL DEFAULT 0,
  max_agenda_verifications_month integer NOT NULL DEFAULT 0,
  bolsa_promoter_limit integer NOT NULL DEFAULT 5,
  bolsa_own_properties_limit integer NOT NULL DEFAULT 0,
  match_alert_channels jsonb NOT NULL DEFAULT '["group1"]'::jsonb,
  max_emails_month integer NOT NULL DEFAULT 0,
  max_ctl_studies_month integer NOT NULL DEFAULT 0,
  max_valuations_month integer NOT NULL DEFAULT 5,
  whatsapp_cloud_byo_enabled boolean NOT NULL DEFAULT false,
  features_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed/Upsert exacto de la matriz definitiva de la Sección 7
INSERT INTO public.plan_entitlements (
  plan_code, name, description, monthly_price_cop, annual_price_cop,
  max_team_seats, max_active_listings, max_jania_ingests_month,
  custom_website_enabled, custom_domain_enabled,
  max_ai_agent_messages_month, max_ai_avatars_month, max_agenda_verifications_month,
  bolsa_promoter_limit, bolsa_own_properties_limit, match_alert_channels,
  max_emails_month, max_ctl_studies_month, max_valuations_month,
  whatsapp_cloud_byo_enabled, features_json, is_active, sort_order, updated_at
) VALUES
(
  'free',
  'Vecy Semilla (Gratis)',
  'Empieza gratis con vitrina de 15 días, 5 fichas activas, 8 ingestas IA al mes y alertas en el Grupo Oficial.',
  0, 0,
  1, 5, 8,
  false, false,
  0, 0, 0,
  5, 0, '["group1"]'::jsonb,
  0, 0, 5,
  false,
  '["1 asesor incluido", "5 fichas activas (vitrina 15 días)", "8 ingestas IA con JanIA / mes", "Bolsa Colaborativa: promotor en hasta 5 inmuebles", "Alertas MATCH en el Grupo Oficial", "Agenda básica de solicitudes"]'::jsonb,
  true, 1, now()
),
(
  'agente_pro',
  'Vecy Agente Pro',
  'Tu sitio web propio, Agente IA personalizable, Vecy Agenda Pro con verificación y alertas por WhatsApp privado y correo.',
  69900, 699000,
  1, 40, 50,
  true, false,
  500, 2, 25,
  20, 10, '["group1","whatsapp_dm","email"]'::jsonb,
  100, 5, 30,
  false,
  '["1 asesor incluido", "40 fichas activas simultáneas", "50 ingestas IA con JanIA / mes", "Sitio web propio personalizado (vecygroup.com/@marca)", "500 mensajes de Agente IA propio / mes", "2 avatares IA / mes (PNG propio ilimitado)", "25 verificaciones Vecy Agenda Pro / mes", "Bolsa: promotor (20) + 10 inmuebles propios", "Alertas en Grupo Oficial, WhatsApp privado y correo", "100 correos CRM/mes + 5 estudios CTL"]'::jsonb,
  true, 2, now()
),
(
  'inmobiliaria_growth',
  'Vecy Inmobiliaria Growth',
  'Para equipos en crecimiento: hasta 5 asesores, dominio propio, 150 fichas, Agente IA ampliado y Bolsa Colaborativa.',
  129900, 1299000,
  5, 150, 150,
  true, true,
  1500, 5, 60,
  50, 35, '["group1","whatsapp_dm","email"]'::jsonb,
  500, 25, 120,
  false,
  '["Hasta 5 asesores incluidos", "150 fichas activas simultáneas", "150 ingestas IA con JanIA / mes", "Sitio corporativo + dominio propio (CNAME)", "1.500 mensajes de Agente IA propio / mes", "5 avatares IA / mes (PNG propio ilimitado)", "60 verificaciones Vecy Agenda Pro / mes", "Bolsa: promotor (50) + 35 inmuebles propios", "Alertas en Grupo Oficial, WhatsApp privado y correo (equipo)", "500 correos CRM/mes + 25 estudios CTL"]'::jsonb,
  true, 3, now()
),
(
  'elite_ia',
  'Vecy Élite IA',
  'Marca blanca total con 10 asesores, dominio propio, 350 fichas, máxima cuota de IA y prioridad en Mesa de Coincidencias.',
  189900, 1899000,
  10, 350, 250,
  true, true,
  2500, 10, 100,
  100, 100, '["group1","whatsapp_dm","email","priority_desk"]'::jsonb,
  1500, 100, 500,
  true,
  '["Hasta 10 asesores incluidos", "350 fichas activas simultáneas", "250 ingestas IA con JanIA / mes", "Marca blanca completa + dominio propio (CNAME)", "2.500 mensajes de Agente IA propio / mes", "10 avatares IA / mes (PNG propio ilimitado)", "100 verificaciones Vecy Agenda Pro / mes", "Bolsa: promotor (100) + 100 inmuebles propios", "Alertas multicanal + prioridad en Mesa", "1.500 correos CRM/mes + 100 estudios CTL + WhatsApp Cloud propio"]'::jsonb,
  true, 4, now()
)
ON CONFLICT (plan_code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  monthly_price_cop = EXCLUDED.monthly_price_cop,
  annual_price_cop = EXCLUDED.annual_price_cop,
  max_team_seats = EXCLUDED.max_team_seats,
  max_active_listings = EXCLUDED.max_active_listings,
  max_jania_ingests_month = EXCLUDED.max_jania_ingests_month,
  custom_website_enabled = EXCLUDED.custom_website_enabled,
  custom_domain_enabled = EXCLUDED.custom_domain_enabled,
  max_ai_agent_messages_month = EXCLUDED.max_ai_agent_messages_month,
  max_ai_avatars_month = EXCLUDED.max_ai_avatars_month,
  max_agenda_verifications_month = EXCLUDED.max_agenda_verifications_month,
  bolsa_promoter_limit = EXCLUDED.bolsa_promoter_limit,
  bolsa_own_properties_limit = EXCLUDED.bolsa_own_properties_limit,
  match_alert_channels = EXCLUDED.match_alert_channels,
  max_emails_month = EXCLUDED.max_emails_month,
  max_ctl_studies_month = EXCLUDED.max_ctl_studies_month,
  max_valuations_month = EXCLUDED.max_valuations_month,
  whatsapp_cloud_byo_enabled = EXCLUDED.whatsapp_cloud_byo_enabled,
  features_json = EXCLUDED.features_json,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();

-- Sincronizar subscription_plans legacy con los mismos topes finitos (sin -1)
INSERT INTO public.subscription_plans (
  code, name, description, monthly_price_cop, annual_price_cop,
  max_active_properties, max_active_requirements, max_url_imports_per_month, max_team_seats,
  custom_domain_enabled, private_jania_enabled, email_campaigns_monthly_quota,
  max_ai_messages_month, whatsapp_cloud_byo_enabled, max_ctl_studies_month,
  max_identity_checks_month, max_valuations_month, auto_republish_store,
  features_json, sort_order, is_active, updated_at
)
SELECT
  pe.plan_code,
  pe.name,
  pe.description,
  pe.monthly_price_cop,
  pe.annual_price_cop,
  pe.max_active_listings,
  pe.max_active_listings,
  pe.max_jania_ingests_month,
  pe.max_team_seats,
  pe.custom_domain_enabled,
  (pe.max_ai_agent_messages_month > 0),
  pe.max_emails_month,
  pe.max_ai_agent_messages_month,
  pe.whatsapp_cloud_byo_enabled,
  pe.max_ctl_studies_month,
  pe.max_agenda_verifications_month,
  pe.max_valuations_month,
  true,
  pe.features_json,
  pe.sort_order,
  pe.is_active,
  now()
FROM public.plan_entitlements pe
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  monthly_price_cop = EXCLUDED.monthly_price_cop,
  annual_price_cop = EXCLUDED.annual_price_cop,
  max_active_properties = EXCLUDED.max_active_properties,
  max_active_requirements = EXCLUDED.max_active_requirements,
  max_url_imports_per_month = EXCLUDED.max_url_imports_per_month,
  max_team_seats = EXCLUDED.max_team_seats,
  custom_domain_enabled = EXCLUDED.custom_domain_enabled,
  private_jania_enabled = EXCLUDED.private_jania_enabled,
  email_campaigns_monthly_quota = EXCLUDED.email_campaigns_monthly_quota,
  max_ai_messages_month = EXCLUDED.max_ai_messages_month,
  whatsapp_cloud_byo_enabled = EXCLUDED.whatsapp_cloud_byo_enabled,
  max_ctl_studies_month = EXCLUDED.max_ctl_studies_month,
  max_identity_checks_month = EXCLUDED.max_identity_checks_month,
  max_valuations_month = EXCLUDED.max_valuations_month,
  features_json = EXCLUDED.features_json,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  updated_at = now();

-- 2. Paquetes de recarga opcionales (Add-ons)
CREATE TABLE IF NOT EXISTS public.plan_addons (
  code varchar(60) PRIMARY KEY,
  name varchar(140) NOT NULL,
  description text,
  price_cop integer NOT NULL,
  billing_type varchar(20) NOT NULL DEFAULT 'one_time',
  credit_type varchar(40) NOT NULL,
  credit_amount integer NOT NULL,
  eligible_plan_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.plan_addons (
  code, name, description, price_cop, billing_type, credit_type, credit_amount, eligible_plan_codes, is_active, sort_order, updated_at
) VALUES
(
  'addon_ai_messages_1000',
  '+1.000 mensajes de Agente IA',
  'Se suma de inmediato a tu saldo mensual vigente del Agente IA propio.',
  24900, 'one_time', 'ai_messages', 1000,
  '["agente_pro","inmobiliaria_growth","elite_ia"]'::jsonb, true, 1, now()
),
(
  'addon_agenda_verif_50',
  '+50 verificaciones Vecy Agenda Pro',
  'Saldo adicional para consultas de identidad y antecedentes en tus citas.',
  29900, 'one_time', 'agenda_verifications', 50,
  '["agente_pro","inmobiliaria_growth","elite_ia"]'::jsonb, true, 2, now()
),
(
  'addon_extra_seat_1',
  '+1 asesor adicional (Growth / Élite)',
  'Cupo recurrente adicional para un miembro activo de tu equipo.',
  19900, 'recurring', 'team_seats', 1,
  '["inmobiliaria_growth","elite_ia"]'::jsonb, true, 3, now()
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_cop = EXCLUDED.price_cop,
  billing_type = EXCLUDED.billing_type,
  credit_type = EXCLUDED.credit_type,
  credit_amount = EXCLUDED.credit_amount,
  eligible_plan_codes = EXCLUDED.eligible_plan_codes,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();

CREATE TABLE IF NOT EXISTS public.user_addon_credits (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  addon_code varchar(60) NOT NULL REFERENCES public.plan_addons(code),
  credit_type varchar(40) NOT NULL,
  credit_amount integer NOT NULL,
  period_key varchar(20),
  payment_reference varchar(120) UNIQUE,
  status varchar(20) NOT NULL DEFAULT 'active',
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_addon_credits_user_period
  ON public.user_addon_credits (user_id, period_key, status);

-- 3. Extensiones aditivas en tablas existentes
ALTER TABLE public.usage_quotas
  ADD COLUMN IF NOT EXISTS jania_ingests_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_avatars_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agenda_verifications_used integer NOT NULL DEFAULT 0;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS whatsapp_phone_e164 varchar(24),
  ADD COLUMN IF NOT EXISTS whatsapp_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS match_alert_prefs jsonb NOT NULL DEFAULT '{"group1":true,"whatsappDm":true,"email":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS rbac_role varchar(32) NOT NULL DEFAULT 'USER';

CREATE INDEX IF NOT EXISTS idx_users_whatsapp_e164
  ON public.users (whatsapp_phone_e164)
  WHERE whatsapp_phone_e164 IS NOT NULL;

ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS renewal_reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_payment_failed_at timestamptz;

ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS item_type varchar(20) NOT NULL DEFAULT 'plan',
  ADD COLUMN IF NOT EXISTS addon_code varchar(60);

-- 4. Verificación OTP de WhatsApp para vinculación segura de agentes
CREATE TABLE IF NOT EXISTS public.whatsapp_verification_otps (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  phone_e164 varchar(24) NOT NULL,
  code_hash varchar(128) NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_otp_user_exp
  ON public.whatsapp_verification_otps (user_id, expires_at DESC);

-- 5. RLS compatible con PostgreSQL 17.11 nativo (Contabo) y Supabase
DO $$
DECLARE
  t text;
  has_service_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
  has_anon_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_auth_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'plan_entitlements',
    'plan_addons',
    'user_addon_credits',
    'whatsapp_verification_otps'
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
