# Plan de Despliegue Controlado — VECY Network `v34.91.0`

**Estado actual:** Validado en local en la rama `codex/jania-cierre-lanzamiento` (reconciliada con `origin/main` `fd34ff0d`). Producción en VPS Contabo (`13.140.149.144`) sigue intacta en `fd34ff0d` (`v34.89.0`, `PM2: online`, PostgreSQL 17.11 `49` tablas / `2` con RLS).

---

## 1. Qué se va a desplegar (resumen auditable)
1. **Calidad de extracción, seguimiento privado de MATCH y parqueaderos (`v34.90.0`):**
   - Nuevos tipos de inmueble `parking` (cupo individual) y `commercial_parking` (estacionamiento comercial) en tiendas, filtros, fichas y motor de cruce.
   - Corrección de los 4 hallazgos P0 del informe técnico (canon bajo `$250.000` / `250 mil` / solo administración; capacidad múltiple `30 tractocamiones`; encabezados `En arriendo: parqueadero...`; y `commercialParkingScope` con tildes y variantes).
2. **Decisiones de negocio y Prioridad 2 RLS (`v34.91.0`):**
   - **Presupuesto en `parking`:** respeta el presupuesto como tope máximo sin rango explícito (piso anti-error `50 %`, umbral de venta `$5M`; `$40M` vs `$45M` → `100 %`), conservando intacto el piso del `90 %` en vivienda, comercial y `commercial_parking`.
   - **Privacidad unificada en Grupo 1:** alertas públicas con `#M...`, `% afinidad`, `zona`, `precio` y sello uniforme `🔒 Contraparte verificada en Red VECY`, eliminando títulos/extractos crudos y origen de la contraparte en los 3 sentidos de cruce.
   - **Blindaje RLS (`drizzle/0021_rls_public_tables_hardening.sql`):** activa `ENABLE ROW LEVEL SECURITY` en las `48/48` tablas de aplicación de `public` (excluyendo `spatial_ref_sys` de PostGIS), purga políticas legacy permisivas sobre `{public}` y deja default-deny para roles no-superusuario (`vecy_admin` del backend PM2 opera 100 % normal).

---

## 2. Evidencia previa ya verificada en ensayo aislado (PostgreSQL 17.11)
Sobre un clon efímero solo-esquema de `vecy_network` (`vecy_rls_dryrun_tmp`, eliminado al finalizar sin tocar producción):
- `drizzle/0020_parking_property_type.sql` ejecutada **2 veces**: idempotente; inserción y filtrado verificado (`land`, `parking`, `commercial_parking` → `3/3`).
- `drizzle/0021_rls_public_tables_hardening.sql` ejecutada **2 veces**: idempotente; `RLS_ENABLED_TABLES=48`, `RLS_DISABLED_TABLES=spatial_ref_sys`, `REMAINING_POLICIES=0`.
- Prueba de acceso real: rol no-superusuario vio `0` filas en `public.properties`; `vecy_admin` vio `3/3` filas.

---

## 3. Secuencia ordenada de ejecución (cuando Eduardo dé luz verde)

### Paso A — Backup completo previo en Contabo (obligatorio)
```bash
ssh contabo-vecy 'mkdir -p /root/backups_vecy && sudo -u postgres pg_dump -Fc vecy_network -f /root/backups_vecy/vecy_network_pre_v34_91_$(date +%Y%m%d_%H%M%S).dump && ls -lh /root/backups_vecy/ | tail -n 3'
```

### Paso B — Aplicar migraciones SQL en orden ANTES de reiniciar la app
*(Debe ejecutarse antes de subir código que inserte `'parking'` / `'commercial_parking'` en `properties` o `requirements`.)*
```bash
scp drizzle/0020_parking_property_type.sql drizzle/0021_rls_public_tables_hardening.sql contabo-vecy:/tmp/
ssh contabo-vecy 'sudo -u postgres psql -v ON_ERROR_STOP=1 -d vecy_network -f /tmp/0020_parking_property_type.sql && \
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d vecy_network -f /tmp/0021_rls_public_tables_hardening.sql && \
  rm -f /tmp/0020_parking_property_type.sql /tmp/0021_rls_public_tables_hardening.sql'
```
Verificación inmediata en PostgreSQL:
```bash
ssh contabo-vecy 'sudo -u postgres psql -d vecy_network -Atc "SELECT unnest(enum_range(NULL::public.\"propertyType\"));" | tail -n 4 && \
  sudo -u postgres psql -d vecy_network -Atc "SELECT count(*) FILTER (WHERE rowsecurity) AS rls_on, count(*) FILTER (WHERE NOT rowsecurity) AS rls_off FROM pg_tables WHERE schemaname = '\''public'\''; SELECT count(*) AS legacy_policies FROM pg_policies WHERE schemaname = '\''public'\'';"'
```
*(Resultado esperado: `'parking'` y `'commercial_parking'` presentes, `rls_on=48`, `rls_off=1` (`spatial_ref_sys`), `legacy_policies=0`.)*

### Paso C — Fusión a `main` y despliegue por GitHub Actions + Vercel
```bash
git checkout main && git pull --ff-only origin main
git merge --no-ff codex/jania-cierre-lanzamiento -m "Release v34.91.0: consolidación JanIA/parqueaderos, fixes P0, privacidad Grupo 1 y blindaje RLS"
git push origin main
```
- GitHub Actions (`.github/workflows/deploy.yml`) compila y despliega automáticamente en `/var/www/vecy-network` y recarga PM2 `jania-server`.
- Vercel despliega automáticamente el frontend (`https://vecygroup.com` y `https://vecy-bienes-raices.vercel.app`).

### Paso D — Verificaciones post-despliegue en producción
1. Estado de PM2 y logs sin errores de arranque ni de permisos SQL:
   ```bash
   ssh contabo-vecy 'pm2 status jania-server && pm2 logs jania-server --lines 60 --nostream'
   ```
2. Salud del servicio y conexión Baileys intacta (`.baileys_auth` sin tocar, `0` sesiones zombi):
   ```bash
   curl -sS https://vecygroup.com/api/health
   ```
3. Comprobación en `/admin` y tiendas públicas:
   - Versión visible `v34.91` en `/admin`.
   - Filtros **Lotes / Terrenos**, **Parqueadero / Garaje individual** y **Parqueadero comercial** en `/ofertas` y `/demandas`.
   - Verificación en PostgreSQL de que `vecy_admin` sigue leyendo e insertando ofertas/demandas con normalidad.
4. *(Opcional si hay proyecto espejo en Supabase):* ejecutar `drizzle/0021_rls_public_tables_hardening.sql` también en el SQL Editor de Supabase para limpiar las alertas del Security Advisor allí.

---

## 4. Plan de Rollback inmediato (si ocurriera cualquier anomalía)
1. **Código (en < 2 min):**
   ```bash
   git checkout main && git revert -m 1 HEAD && git push origin main
   ```
   *(Nota: los nuevos valores del enum `'parking'`/`'commercial_parking'` son 100 % compatibles hacia atrás con `v34.89.0`, y `vecy_admin` es superusuario, por lo que volver al código anterior no requiere revertir el esquema.)*
2. **Base de datos (solo en caso extremo de corrupción):**
   Restaurar el backup `pg_dump -Fc` generado en el Paso A (`pg_restore`).
