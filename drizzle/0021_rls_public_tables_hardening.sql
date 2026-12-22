-- Migration 0021: Blindaje integral de Row Level Security (RLS) en tablas de aplicacion del esquema public
-- Idempotente y compatible tanto con PostgreSQL 17.11 nativo (VPS Contabo) como con Supabase (anon/authenticated/service_role).
--
-- Reglas de seguridad aplicadas:
-- 1. Excluye tablas de sistema de PostGIS (spatial_ref_sys, geometry_columns, geography_columns, raster_*).
-- 2. Habilita ENABLE ROW LEVEL SECURITY en TODAS las demas tablas del esquema public.
-- 3. Elimina politicas heredadas permisivas sobre {public} (allow_all_policy, vecy_unrestricted_access,
--    "Acceso total ...", allow_all_lexicon, allow_all_feedback, "Allow public read access",
--    "Public profiles are viewable by everyone." y service_role_all_* mal enlazadas a {public}).
-- 4. Si existen roles Supabase:
--    - service_role: acceso completo (backend/Edge Functions).
--    - anon/authenticated: denegacion explicita por defecto en todas las tablas internas.
--    - profiles (unica tabla consultada por frontend con Supabase Auth): anon denegado;
--      authenticated solo puede leer/insertar/actualizar su propia fila (id = auth.uid()).
-- 5. En PostgreSQL 17.11 nativo (VPS Contabo): todas las tablas quedan con RLS activo y sin politicas
--    permisivas para {public} (default-deny para cualquier rol restringido); vecy_admin/postgres mantienen
--    operacion completa del backend Express/PM2.

DO $$
DECLARE
  tbl RECORD;
  pol RECORD;
  has_service_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
  has_anon_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
  has_auth_role BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
  has_auth_uid_fn BOOLEAN := (to_regprocedure('auth.uid()') IS NOT NULL);
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN (
        'spatial_ref_sys',
        'geometry_columns',
        'geography_columns',
        'raster_columns',
        'raster_overviews'
      )
    ORDER BY tablename
  LOOP
    -- 1. Activar RLS en la tabla
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.tablename);

    -- 2. Limpiar politicas legacy abiertas o de ejecuciones previas de esta migracion
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl.tablename
        AND (
          policyname IN (
            'allow_all_policy',
            'vecy_unrestricted_access',
            'allow_all_lexicon',
            'allow_all_feedback',
            'Allow public read access',
            'Public profiles are viewable by everyone.'
          )
          OR policyname LIKE 'Acceso total %'
          OR policyname LIKE 'service_role_all_%'
          OR policyname LIKE 'deny_anon_%'
          OR policyname LIKE 'rls_vecy_%'
        )
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl.tablename);
    END LOOP;

    -- 3. Politica de servicio si existe el rol service_role (Supabase)
    IF has_service_role THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'rls_vecy_service_role_all',
        tbl.tablename
      );
    END IF;

    -- 4. Politicas para roles de cliente (anon / authenticated) si existen (Supabase)
    IF tbl.tablename = 'profiles' THEN
      IF has_anon_role THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO anon USING (false) WITH CHECK (false)',
          'rls_vecy_profiles_deny_anon',
          tbl.tablename
        );
      END IF;

      IF has_auth_role THEN
        IF has_auth_uid_fn THEN
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (id = auth.uid())',
            'rls_vecy_profiles_own_select',
            tbl.tablename
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (id = auth.uid())',
            'rls_vecy_profiles_own_insert',
            tbl.tablename
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid())',
            'rls_vecy_profiles_own_update',
            tbl.tablename
          );
        ELSE
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)',
            'rls_vecy_profiles_deny_authenticated',
            tbl.tablename
          );
        END IF;
      END IF;
    ELSE
      IF has_anon_role AND has_auth_role THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
          'rls_vecy_deny_client_roles',
          tbl.tablename
        );
      ELSIF has_anon_role THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO anon USING (false) WITH CHECK (false)',
          'rls_vecy_deny_anon',
          tbl.tablename
        );
      ELSIF has_auth_role THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)',
          'rls_vecy_deny_authenticated',
          tbl.tablename
        );
      END IF;
    END IF;
  END LOOP;
END
$$;
