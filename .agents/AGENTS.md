# VECY NETWORK — CONTEXTO MAESTRO DEL PROYECTO
# Leído automáticamente por Antigravity al inicio de cada nueva conversación

> **INSTRUCCIÓN MANDATORIA PARA LA IA (ANTIGRAVITY / CLAUDE / GEMINI)**:
> 1. Este archivo y el documento maestro de bitácora [`VECY_CORE_PROYECTO/documentos_maestros/HISTORIAL_CONVERSACIONES_MAESTRO.md`](file:///home/eddu/Proyectos/vecy-network/VECY_CORE_PROYECTO/documentos_maestros/HISTORIAL_CONVERSACIONES_MAESTRO.md) son tu **MEMORIA PERSISTENTE Y BITÁCORA MAESTRA** del proyecto VECY Network. 
> 2. Léelos COMPLETOS al inicio de CADA nueva conversación antes de proponer o ejecutar cualquier acción.
> 3. **REGLA DE CÓDIGO PURO ADITIVO**: Cada nueva modificación debe ser 100% aditiva, enriqueciendo el sistema sin romper, borrar o alterar funcionalidades previas validadas.
> 4. **INCREMENTO OBLIGATORIO DE VERSIÓN**: Cada sesión finalizada debe incrementar la versión oficial e inscribirse en el historial.
> 5. **REGLA DOCTRINAL DE VERSIONAMIENTO (.99 -> .00)**: Las versiones menores van de `.00` a `.99` (ej. `v32.99`). Al alcanzar `.99`, el siguiente incremento salta OBLIGATORIAMENTE al siguiente número entero mayor con `.00` (ej. `v31.99` + implementación => `v32.00`; `v32.99` + implementación => `v33.00`). JAMÁS usar `.100` ni romper esta regla.

---

## 🛡️ LAS 5 DIRECTIVAS MANDATORIAS DE GOBERNANZA (VECY DOCTRINE v33.03)
1. **CONSULTA Y ACTUALIZACIÓN DE BITÁCORAS (.md):** Obligatorio registrar cada sesión en `HISTORIAL_CONVERSACIONES_MAESTRO.md`, `AGENTS.md`, `GEMINI.md` y `vecy_network_technical_dossier.md`.
2. **CI/CD Y AUTO-DESPLIEGUE A CONTABO:** Tras verificar `npm test`, `npm run check` y `npm run build`, realizar `git push origin main`. El workflow de GitHub Actions (`.github/workflows/deploy.yml`) se encarga del despliegue en el VPS (`13.140.149.144`). **Cierre limpio obligatorio y anti-rezagos de Antigravity IDE:** Antigravity IDE reescribe de forma asíncrona archivos recién creados con `write_file` (añadiendo un `\n` extra al final ~25–90s después del commit). Para evitar archivos `M` fantasma post-push, crear archivos nuevos que se vayan a commitear por shell/script (`cat << 'EOF' > ...` o equivalente) o asegurar su aceptación antes de commitear, y ejecutar `git status --porcelain` como último paso post-deploy hasta confirmar `0` cambios pendientes.
3. **VIGILANCIA DE COSTOS Y BLINDAJE DE APIS:** Prohibido usar claves de pago en tests (`NODE_ENV=test`). En producción, prioridad absoluta a las 4 claves gratuitas; la de pago solo actúa como failover temporal ante 429 masivo y regresa a costo $0 COP tras el cooldown.
4. **SEGURIDAD Y ANTI-BANEO EN BAILEYS:** Mantener emulación humana de presencia (typing delay entre 1.5s y 3.5s con jitter aleatorio), control de frecuencia y reconexión limpia del socket de WhatsApp.
5. **INTEGRIDAD DE LA MESA DE COINCIDENCIAS:** Proteger las heurísticas de cruce sin alterar las reglas de negocio existentes.

---

### 31 de diciembre de 2026 — Parada de encuestas automáticas y captura pasiva Meta AI (`richResponseMessage` / `messages.update`) (`v35.40.0`)

- Detiene las encuestas vespertinas automáticas (`ROUTINE_EVENING_POLLS_ENABLED = false`) en `cronService.ts` (cron `30 18 * * 2,4` y failsafe minutero), preservando activos los crons diarios de difusión (`08:45` Meta AI + motor editorial), invitaciones semanales (`lun 13:00`, `mié 13:00`, `sáb 11:00`), recordatorio Grupo 1 (`lun/jue 10:30` sin `@todos`) y servicios (`vie 18:30`).
- Blinda la captura pasiva de Meta AI (`metaAiDailyDigestService.ts`, `whatsapp-match.ts`): reconoce `867051314767696@bot`, extrae texto de `richResponseMessage.submessages` / `protocolMessage.editedMessage` / `botInvokeMessage`, agrega listener `messages.update` y logs `[JANIA-META-AI-RX]`/`[JANIA-META-AI-UPDATE]` en silencio absoluto, más pruebas #7 y #8 en `metaAiDigestPlansAndMarketingV35_36.test.ts`.

### 31 de diciembre de 2026 — Fix extracción `#8720`/`#8725` y blindaje total de moderación en Grupos 1, 2 y 3 (`v35.39.0`)

- Corrige `#8720` (`"avenida Boyaca con 167"` → `Bogotá, D.C.` / `Suba` / `Cantalejo`, nunca `Boyacá` ni `La Catedral`) en `colombia-geography.ts`, `geography.ts` (`extractIntersectionFromText` + corredores viales + guardia anti-`pisos 1 y 2`) y `parsers.ts`.
- Corrige `#8725` (`"Valor arriendo:"` vacío + `Modelo Norte`) con `stripEmptyRentLabelLines` en `parsers.ts`, `propertiesHandler.ts` (Fast-Path corrigiendo `detData.zone` y preservando `venta_o_arriendo`) y `whatsapp-match.ts`.
- Blinda la moderación en los 3 grupos oficiales (`heuristics.ts`, `groupModerationService.ts`, `whatsapp-match.ts`): `detectAbusiveOrMaliciousContent` (groserías, ataques/difamación, contenido inapropiado, protegiendo consultas sobre estafas/falsa tradición y energía prepago), borrado y redirección de ofertas/demandas en texto y videos ajenos en Grupos 2 y 3, borrado de memes/imágenes OCR off-topic en Grupo 1 (protegiendo fotos limpias), y suite `parserGeoAndStrictGroupModerationV35_39.test.ts`.

### 31 de diciembre de 2026 — Fix moderación visual de tarjetas de Año Nuevo / religiosas (`¡Feliz Año 2027!` / `Sagrada Familia`) y cola retroactiva idempotente (`v35.38.0`)

- **Causa raíz confirmada en Contabo (`17:47`):** JanIA NO estaba bloqueada ni caída (la noche anterior borró la fila `13543 → 13544`). Descargó la imagen de *De La Pava Group Inmobiliario* (`4AAD5C0E300CAAC0C0C8`, `219.9 KB`) y extrajo los **201 caracteres** de OCR con `gemini-3.5-flash-lite`, pero `detectFestiveGreetingOrChainCard` solo cubría `feliz año nuevo` y no `¡Feliz Año 2027!` ni mensajes religiosos (`Sagrada Familia`, `habite en sus hogares`).
- **Solución (`groupModerationService.ts`, `whatsapp-match.ts`, `cronService.ts`, `bolsaPilot.ts`, `groupModerationVideoAndMentionsV34_56.test.ts`):** amplía `detectFestiveGreetingOrChainCard` (respetando `hasStrongRealEstateListingSignals`), exporta `buildDeletedOffTopicWarning` con los títulos oficiales exactos (`0` `Grupo 1/2`), agrega cola idempotente `group_retroactive_moderation_queue_v1` en `pendingSessions` (ejecutada `15 s` post-arranque y en el intervalo de `60 s` de `cronService.ts`) más mutación `bolsaPilot.adminModerateGroupMessage`, y prueba #13.

### 31 de diciembre de 2026 — Marketing de alto gancho (Súper Portal + CRM + MATCH efectivo) y títulos oficiales exactos de grupos y canal (`v35.37.0`)

- Elimina todo texto genérico `"Grupo 1"` / `"Grupo 2"` / `"Grupo 3"` de los mensajes al público en `metaAiDailyDigestService.ts`, `cronService.ts`, `editorialContentEngine.ts` y cierres de `group1CommunityService.ts`, reemplazándolos por los **títulos oficiales exactos** (`VECY_OFFICIAL_GROUPS.grupo{1,2,3}.name`) y **`Canal Oficial de VECY BIENES RAÍCES`**.
- Refuerza todos los cierres, invitaciones semanales, recordatorios (`lun/jue 10:30` sin `@todos`), encuestas, servicios y teasers para invitar a **registrarse gratis en nuestro Súper Portal Inmobiliario con CRM integrado y Búsquedas y Cruces Inteligentes con MATCH efectivo (`https://vecygroup.com`)**, destacando que JanIA también rastrea **grupos externos** para cruzar contra los miembros de `VECY INMO OFERTAS Y DEMANDAS COLOMBIA`.
- Amplía `metaAiDigestPlansAndMarketingV35_36.test.ts` validando cero `"Grupo 1/2/3"`, títulos exactos y CTA de registro gratuito.

### 31 de diciembre de 2026 — Cupos `3 / 20 / 60 / 150`, pausa Campaña 2027, captura pasiva Meta AI → difusión marketing VECY, invitaciones a grupos y `.markdownlint.json` (`v35.36.0`)

- Crea `.markdownlint.json` (`default: false`, `MD042: true`) para limpiar los 396 avisos cosméticos de estilo en las bitácoras `.md`.
- Aplica los nuevos cupos aprobados (`5→3`, `40→20`, `150→60`, `350→150`) en `planEntitlements.ts`, `Planes.tsx`, `promptRagService.ts`, `founderKnowledgeService.ts`, `launch2027CampaignService.ts` y `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts` (y sincroniza `plan_entitlements` en PostgreSQL Contabo).
- Crea `server/_core/jania/metaAiDailyDigestService.ts` y lo conecta en modo **100 % pasivo** en `whatsapp-match.ts` (soporta `botInvokeMessage`, texto + imagen en mensajes separados en cualquier orden, sin responder ni reaccionar a Meta AI, excluyendo Virgin Mobile y `0@s.whatsapp.net`) + envío con imagen opcional a Grupos 2 y 3 en `sendMorningPillAndGroupTeasers`.
- En `cronService.ts` y `editorialContentEngine.ts`: prioriza el boletín diario de Meta AI a las `08:45 a. m.` reempaquetado con marca VECY y 4 cierres de marketing rotativos, renueva `publishChannelGroupInvitation` (`grupo1` lun `13:00`, `grupo2` mié `13:00`, `grupo3` sáb `11:00`) y añade `publishGroup1EngagementReminderNow` (lun/jue `10:30`, sin `@todos`). Pausa `vecy_launch_2027_campaign_v1` en Contabo. Agrega `server/__tests__/metaAiDigestPlansAndMarketingV35_36.test.ts`.

### 31 de diciembre de 2026 — Cero menciones a «Wasi», Barra Mágica sobre Red Viva VECY (`≤ 15 días`) y alertas Grupo 1 en tiempo real (`v35.35.0`)

- Elimina toda mención visible a *Wasi* en `Planes.tsx`, `AgentDashboard.tsx`, `SmartMatchSearchBar.tsx`, `planEntitlements.ts`, `promptRagService.ts` (`planes_ventas_consultivas` prohibiendo citar marcas competidoras), `founderKnowledgeService.ts` (`seed-planes-efecto-senuelo-venta-consultiva-v35-31`) y `plan_entitlements` en PostgreSQL Contabo (`WASI_VISIBLE_REFS=0`).
- Crea `server/_core/smartMatchNetworkService.ts` y expone `properties.smartMatchNetwork` y `janIA.smartMatchNetwork` para que la Barra Mágica cruce contra las ~400 ofertas y ~159 demandas vigentes (`≤ 15 días`) manteniendo Opción B intacta en la vitrina pública y devolviendo tarjetas 100 % blindadas (`#O...`/`#D...`, sin contactos ni origen externo, con CTA `Conectar este MATCH` hacia `+57 316 656 9719`).
- Añade `getRecentGroup1PublicationMeta()` en `group1MatchAuditService.ts` y lo integra en `dispatchGroup1CounterpartMatchAlertsIfEligible()` (`group1CommunityService.ts`) para etiquetar al autor real de fichas republicadas en Grupo 1 en tiempo real, más barridos de respaldo `30 14 * * *` y `30 19 * * *` en `cronService.ts`. Agrega `server/__tests__/smartMatchNetworkAndCleanBrandV35_35.test.ts`.

### 30 de diciembre de 2026 — Fix reporte RUES completo (fin de truncado `TRM-4TRRKG`), Croma Capa 0, sticker inteligente y salto rápido `503` (`v35.34.0`)

- Resuelve los 4 fallos detectados en la consulta real `NIT 900.455.950-1` (*INVERSIONES PRS S A S*): (1) `dmHandler.ts` (`consultar_empresa_o_nit`) ahora preserva el `rawEmp.reportText` completo (1.735 chars + `followUpQuestionText`) en vez de sobrescribirlo con 1 renglón; (2) `shouldDirectBypassToolResponse` quita el techo artificial de `<= 40` caracteres para reportes de empresa y cédula; (3) `ruesService.ts` prioriza **MOTOR 0 (Croma RUES `< 1.5s`, `cromaAlreadyTried`)** antes del timeout de `elasticprd.rues.org.co` desde Contabo; (4) `stickerService.ts` suprime stickers `¡Gracias!` en acuses `TRM-...` y mensajes con nueva solicitud técnica; (5) `llm.ts` salta de modelo tras `2` respuestas `503 UNAVAILABLE`. Agrega `server/__tests__/ruesFullReportAndStickerGuardV35_34.test.ts`.

### 30 de diciembre de 2026 — Botón «Armar mi sitio con JanIA en 15 segundos» (`$0 COP`) y Foto de Portada editorial en Hero (`v35.33.0`)

- Crea `server/_core/websiteAiBuilderService.ts` (propuesta estructurada sobre las 4 plantillas con Gemini gratis `allowPaidFailover: false`, fallback determinístico `$0 COP`, limpieza de términos prohibidos y validación automática de contraste `>= 4.5:1`), agrega `generateSiteProposalWithJania` y campos JSONB `heroTitle`/`heroBannerUrl`/`trustHighlights` en `server/routers/agent.ts` (limpios en `isFreeStandardSite`), y habilita subida pública `hero_banner` en `server/_core/index.ts`.
- Integra el asistente **`Armar mi sitio con JanIA en 15 segundos`** + subida/edición de portada y pilares de confianza en `AgentDashboard.tsx` (actualizando la Vista Previa en Vivo), renderiza portada editorial con overlay de contraste WCAG y `trustHighlights` en `AgentMicrosite.tsx`, y agrega `server/__tests__/websiteAiBuilderAndHeroV35_33.test.ts`.

### 30 de diciembre de 2026 — Corrección del Playbook Comercial de JanIA (lenguaje sencillo) y blindaje real de `AgentMicrosite.tsx` (`v35.32.0`)

- Corrige el Paso 1 del Playbook de JanIA (`promptRagService.ts`, `founderKnowledgeService.ts` + refresco automático en `UPDATED_GROUP_GUIDE_SEEDS`) y los textos de `SmartMatchSearchBar.tsx`: invita a pegar un **inmueble (Oferta)** —o el enlace de donde lo tenga publicado en Wasi o en cualquier portal o tienda inmobiliaria— en `/demandas`, o un **requerimiento (Demanda)** en `/ofertas`, prohibiendo decir *"pega un enlace"* sin contexto y prohibiendo prometer diseño web libre por IA (son 4 plantillas profesionales personalizables).
- Audita y corrige 5 fallos reales en `AgentMicrosite.tsx`: (1) usa `rentPrice` en arriendos en vez de mostrar `$0 COP`; (2) elimina la foto genérica repetida de Unsplash reemplazándola por `PropertyTypeIcon` + `"Fotos pendientes"`; (3) corrige `canonicalSiteUrl` a `https://vecygroup.com/@${agent.subdomain}` (priorizando dominio propio si existe); (4) normaliza prefijo `57` en el botón `WhatsApp Directo` del header y quita `"en VECY"` del mensaje flotante para respetar Marca Blanca Total; (5) agrega `id="contacto-agencia"` al formulario CRM y corrige contraste en plantilla clara `VECY Minimal`.

### 30 de diciembre de 2026 — Nueva escalera de planes (Efecto Señuelo), botón flotante WhatsApp tipo Wasi en Plan Profesional, fin de «WhatsApp empresarial» y Playbook Comercial de JanIA (`v35.31.0`)

- Diferencia cada escalón de forma real en código y UI (`planEntitlements.ts`, `Planes.tsx`, `AgentMicrosite.tsx`, `AgentDashboard.tsx`): **Plan Profesional (`$69.900`)** queda sin Agente IA (`maxAiMessagesMonth: 0`, `maxAiAvatarsMonth: 0`, `privateJaniaEnabled: false`, `customDomainEnabled: false`) y estrena **botón flotante directo a WhatsApp** (`microsite-whatsapp-float`, tipo Wasi); **Plan Inmobiliaria (`$129.900`, `Más elegido · Mejor valor`)** desbloquea los 3 grandes saltos (**5 colegas `$25.980`/c.u.**, **Agente IA 24/7 `1.500` resp./mes** y **dominio propio `.com/.co`**); **Plan Corporativo IA (`$189.900`, `$18.990`/colega)** elimina toda mención comercial a *«WhatsApp empresarial»* y destaca **Marca Blanca Total (`0 %` rastro VECY en web y PDFs)**. Corrige `autoRepublishStore: fallback.autoRepublishStore` en `listSubscriptionPlans()`, suma el módulo `planes_ventas_consultivas` en `promptRagService.ts` y la semilla `seed-planes-efecto-senuelo-venta-consultiva-v35-31`.

### 30 de diciembre de 2026 — Erradicación de `no_recipient` en alertas MATCH Grupo 1 (LID↔advisors, merge JSONB, historial y rescate) (`v35.30.0`)

- Resuelve las 3 causas raíz detectadas en Contabo (`#M16524` de `marinaangelicanieto` y `#M16523` de `Diego Gomez` omitidas con `no_recipient` hoy 30 dic): (1) conecta `lookupAdvisorSync` (`advisors.whatsapp_lids ↔ phone`) en `resolvePhoneForLid` y `registerGroup1MatchAlertSender` (`whatsapp-match.ts`); (2) aplica merge JSONB en `rememberGroup1Publication` (`group1MatchAuditService.ts`) y pasa `publisher` en `propertiesHandler.ts` (L1366/L1932) para no borrar `publisherJid`/`waMessageId`; (3) incluye `property_publication_history` en `dispatchPendingGroup1MatchAlerts` (`group1CommunityService.ts`), agrega barrido de refuerzo `17:30` Bogotá (`cronService.ts`) y rescate único `45s` post-arranque.

### 30 de diciembre de 2026 — Fix NIT 9 dígitos sin DV en Predial, cero auto-handoff a fundadores y rescate de CHIP del historial (`v35.29.0`)

- Corrige el bug detectado en logs reales de Contabo (`TRM-R6REBS`): `consultar_factura_predial_bogota` en `dmHandler.ts` perdía la etiqueta `"NIT"` al armar `queryStr`, enviando `CC 8903002794` a la Secretaría de Hacienda en lugar de `NIT 890300279` (9 dígitos sin DV). Añade `tipoDocumento`, `isColombianCorporateNitDigits` en `predialService.ts`, suprime el auto-handoff con honorarios para fundadores (`isFounder: true`, intacto para externos), y rescata el último CHIP `AAA...` del historial reciente para `ficha_catastral_bogota` en `dmHandler.ts` + `promptRagService.ts`.

### 30 de diciembre de 2026 — Conector oficial IDECA en ArcGIS Online (0 % geobloqueo desde Contabo) + NUPRE/PH/NPH/Estrato respaldo (`v35.28.0`)

- Resuelve el timeout (`ERR=28`) de `serviciosgis.catastrobogota.gov.co` desde la IP extranjera de Contabo migrando `server/_core/bogotaCatastroPublicService.ts` al espejo oficial de IDECA en ArcGIS Online (`services1.arcgis.com/J5ltM0ovtzXUbp7B/ArcGIS/rest/services/lote/FeatureServer/3` y `/1`), manteniendo fallback automático a `serviciosgis.catastrobogota.gov.co`. Enriquecido con `nupre` (`PRENUPRE`), `direccionSecundaria` (`PREDSI`), `anioActualizacion` (`PREVACTUAL`), `regimenPropiedad` (`PH/NPH`) y `estratoIdeca` gratuito. Actualiza `catastroHonestyAndUrlGuardV35_27.test.ts`.

### 30 de diciembre de 2026 — Honestidad en Certificados Catastrales, Ficha Catastral Informativa IDECA Bogotá y Guardarraíl anti-URLs `.gov.co` alucinadas (`v35.27.0`)

- Crea `server/_core/jania/officialGovUrlGuard.ts` (`ALLOWED_GOV_CO_HOSTS` + `sanitizeOfficialGovUrls`) y lo conecta a todos los canales: `sanitizeResponseMarkdown` en `parsers.ts` (DM, Grupos y Baileys) y `server/routers/janIA.ts` (Chat Web, sin tocar `**negritas**`), corrigiendo de forma determinística subdominios inventados como `catastrovirtual.catastrobogota.gov.co` → `https://catastroenlinea.catastrobogota.gov.co/cel`. Crea `server/_core/bogotaCatastroPublicService.ts` (endpoints gratuitos IDECA `catastro/lote/MapServer/3`, `construccion/MapServer/0` y `usopredominante/MapServer/0`) y lo integra en `dmHandler.ts` (`ficha_catastral_bogota` + bypass directo), explica `Estrato 0` no residencial en `cromaPublicDataService.ts`, actualiza `promptRagService.ts` + `founderKnowledgeService.ts` (honestidad desde el primer turno sobre Certificado Catastral/CTL y requisito real de Factura Predial `CHIP + cédula/NIT`), y agrega `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`.

### 29 de diciembre de 2026 — Preparación del Episodio 3 (`mié 30 dic · 9:00 a. m.`): Sitio Web + CRM + 4 Plantillas + Agente IA 24/7 (`v35.26.0`)

- Instala `dia03-web-crm-agente-ia.jpg` (`1080×1080` JPEG progresivo) y `dia03-web-crm-agente-ia.mp4` (`6,3 MB`, `git add -f`). Amplía el copy explicativo del Episodio 3 en `launch2027CampaignService.ts` (Sitio propio `vecygroup.com/@tu-marca` con 4 plantillas, Agente IA con nombre/avatar libre sobre inventario real, CRM «Mis Inmuebles» y fichas PDF Con Tu Marca / Marca Blanca Neutra) y habilita encuesta en los 4 destinos (`pollTargets: ["canal", "grupo1", "grupo2", "grupo3"]`). Actualiza `launch2027CampaignV35_15.test.ts`. Confirma que el Ep. 2 de hoy (`6:00 p. m.`) salió una sola vez (`12/12` envíos en Contabo).

### 29 de diciembre de 2026 — Botones unificados `135deg` (fin de franja blanca 3D) y vidrio esmerilado real en paneles internos de Admin (`v35.25.0`)

- Reemplaza el gradiente antiguo 3D `180deg` de 6 paradas con franja blanca horizontal en `client/src/components/ui/button.tsx` (`default`/`gold` → oro metálico diagonal `135deg` idéntico a `.btn-gold`; `outline`/`glass` → vidrio esmerilado) y `client/src/components/FloatingScrollToTop.tsx`. Convierte a vidrio esmerilado real sobre `NetworkBackground` los paneles internos opacos de `AdminMatches.tsx` (4 KPIs, Módulo 5, Match Rápido, barra sticky, tarjetas de cruce y paginación), `AdminBolsaPilot.tsx`, `Group1MatchAudit.tsx`, `AdminProperties.tsx`, `AdminRequirements.tsx`, `AdminAgenda.tsx` y `BotStatusWidget` en `Admin.tsx`. Explica a Eduardo la alerta `1` de Portero IA (`VCY-DM-5143`, Plan Gratis retenido por regla Opción B).

### 29 de diciembre de 2026 — Unificación visual total, vidrio esmerilado y botones móviles compactos (`v35.24.0`)

- Extiende la identidad unificada (`NetworkBackground`, tarjetas vidrio esmerilado, `.vecy-modal-shell`, `Audiowide`, botones `btn-gold`/`btn-gold-outline`) a **todo `client/src/`**: `index.css` (regla `@media screen and (max-width: 639px)` anti-botones gordos, `text-wrap: balance/pretty`, `.panel-card` esmerilado), Bolsa Colaborativa (`BolsaJoinModal.tsx`, `BolsaCleanFichaView.tsx`, `BolsaPilot.tsx` con `PageHeroHeader` y pestañas compactas `107×44px` en `360px`), `PropertyDetail.tsx`, `PropertyCard.tsx`, `UnbrandedFicha.tsx`, `Admin.tsx` y sus submódulos (`AdminMatches`, `AdminBolsaPilot`, `AdminAgenda`, `AdminProperties`, `AdminWhatsAppInbox`), `AgentDashboard.tsx`, `Agenda.tsx`, `GraciasScreen.jsx`, `AuthModal.jsx`, `Login.tsx` (conservando fondos sólidos `rgb(13,13,16)` anti-rayas), `FirmaMatch.tsx`, `StealthPropertyView.tsx`, `NotFound.tsx`, `AgentMicrosite.tsx` (L138), `JanIAConsole.tsx`, `RequirementsMarketplace.tsx`, `NuestraHistoria.tsx`, `Contact.tsx`, `Services.tsx` (reemplaza clase inexistente `btn-gold-subtle`), `Properties.tsx` (`overflow-x-clip`), `SmartMatchSearchBar.tsx`, `Home.tsx`, `UnifiedPublishModal.tsx`, `ShareModal.tsx`, `PropertyShareSheetModal.tsx`, `TaxCalculatorModal.tsx`, `Blog.tsx` y `CaseStudyCarousel.tsx`. Validado con Puppeteer/Chromium (`0 px` overflow en 15 rutas × 4 resoluciones `360/390/768/1440`, `0` botones de acción gordos, `0` errores JS), **29/29** pruebas Vitest, `npm run check`, `npm run build` y `WOMPI_UI_REFS=0`.

### 29 de diciembre de 2026 — Superpoderes Croma Fase 2 (ACM real + UPRA + IGAC + Estrato CHIP + Metro + CTL) y Resiliencia Anti-Loop/Anti-Silencio (`v35.23.0`)

- Amplía `cromaPublicDataService.ts` con 6 conectores dataset (caché 30d): Estrato oficial Bogotá por CHIP, Proximidad y Afectación Predial Metro Bogotá L1, Precios Comerciales Rurales UPRA, Zonas Geoeconómicas IGAC y Veredas Rurales IGAC. Agrega `executeEnrichedMarketValuationSurvey` en `valuation.ts` (calibración 60/40 con comparables reales de `properties` + respaldo oficial, dejando `executeMarketValuationSurvey` intacta) y enriquece `ctlTitleStudyService.ts` con estrato CHIP y alerta Metro L1. Blinda los 3 ámbitos (DM, Web y Grupos 2/3) con bypass directo ACM/Croma, anti-loop por firma de herramienta, `try/catch` por tool, paraguas anti-silencio y filtro anti-JSON crudo.

### 29 de diciembre de 2026 — Integración oficial Croma API (Capa 0 Colombia) + Rama Judicial, Supersociedades e IGAC (`v35.22.0`)

- Integra `server/_core/cromaPublicDataService.ts` como Capa 0 en `identityVerificationService.ts` (ADRES, Procuraduría, Contraloría SIBOR real e Insolvencia Supersociedades en `queryEmpresaOrNit`), `agenda.ts` (Policía Nacional + corrección de autocompletado de nombre cuando `full_name` es `null`) y `ruesService.ts` (MOTOR 1.5 con representantes legales); agrega caché persistente en PostgreSQL (`pendingSessions`), tope diario (`CROMA_DAILY_CALL_CAP`), degradación limpia al motor gratuito en Contabo, herramienta `consultar_procesos_judiciales_y_catastro` en DM + Web (`dmHandler.ts`, `webToolsService.ts`, `promptRagService.ts`), `.env.example` y suite `cromaPublicDataServiceV35_22.test.ts`.

### 29 de diciembre de 2026 — Alertas MATCH Grupo 1 citando ficha propia e identidad paralela sin desorden `TRM-...` (`v35.21.0`)

- Replica la ficha propia (`buildMemberListingSummaryLine`) y cita el mensaje original verificado del miembro en Grupo 1 (`waMessageId`/`messageSnippet` + respaldo `whatsapp_inbox_messages` `inbound` + CTA a `/planes`). Blindaje de identidad: cortocircuito `enProcesoAsincrono` en `dmHandler.ts`, `isAsyncJobAlreadySettled` + espera `1,5 s` en `asyncTaskQueueService.ts`, consultas en paralelo (`Promise.allSettled`), reintento 2Captcha (`50 s` × 2) y mensaje honesto de intermitencia estatal.

### 29 de diciembre de 2026 — Identidad real `publisherJid` en Grupo 1 y despacho `#M16519` (`v35.20.0`)

- Corrige el `no_recipient` del barrido `11:30 a. m.` (`#5103` atribuido erróneamente a `573128157999` por LID `247463264915529` de Patty mezclado en `advisors` `#188`): persiste `publisherJid`/`publisherName` en `rememberGroup1Publication()`, los prioriza con log `skippedDetails` en `dispatchPendingGroup1MatchAlerts()`, enriquece `participants` vía `resolvePhoneForLid`/`resolveLidForPhone` en `whatsapp-match.ts` y expone `bolsaPilot.adminDispatchPendingGroup1MatchAlerts`.

### 29 de diciembre de 2026 — Episodio 2 (`6:00 p. m.`) listo con multimedia real y copy claro ≤ 15 días (`v35.19.0`)

- Instala `dia02-dos-tiendas-15-dias.jpg` (`1080×1080` progresivo) y `dia02-dos-tiendas-15-dias.mp4` (`5,9 MB`), amplía el copy explicativo del Episodio 2 en `launch2027CampaignService.ts` (Dos Tiendas Vivas + vigencia máxima de 15 días evitando inmuebles vendidos/arrendados y requerimientos ya cerrados + encuesta en Canal y Grupos 1, 2 y 3) y actualiza `launch2027CampaignV35_15.test.ts`.

### 29 de diciembre de 2026 — Triple candado anti-duplicados concurrentes en campañas y barrido Grupo 1 (`v35.18.0`)

- Corrige de raíz el doble envío del Ep. 1 de las `9:00 a. m.` (causado por el failsafe de `09:01` solapándose con los `2m 08s` de despacho antes de guardar `sentEpisodes["1"]`): añade candado sincrónico en memoria + reclamo `inFlightEpisodes`/`inFlightChapters` en PostgreSQL (TTL 15 min, `finally` garantizado) en `launch2027CampaignService.ts` y `evolutionSeriesCampaignService.ts`, `group1SweepInFlight` en `group1CommunityService.ts`, guarda `cronSchedulerInitialized` y holgura en ventanas failsafe de `cronService.ts` (`09:08–09:25`, `18:08–18:25`, `11:36–11:55`).

### 29 de diciembre de 2026 — Barrido de alertas MATCH Grupo 1 reprogramado a las `11:30 a. m.` (`v35.17.0`)

- Reprograma `dispatchPendingGroup1MatchAlerts()` en `cronService.ts` a `30 11 * * *` (`11:30 a. m.` Bogotá, failsafe `11:31–11:50`) y actualiza el log nocturno en `whatsapp-match.ts` + test `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`.

### 29 de diciembre de 2026 — Guardas multi-barrio, fin de rebote `in_progress` Grupo 1, extracción limpia y barrido `8:00 a. m.` (`v35.16.0`)

- Corrige las guardas `1.44` (*Santa Bárbara* vs *Virrey*) y `1.46` (*Chicó Navarra* vs *Chicó*) en `matching.ts` para demandas multi-barrio (rescatando `#5103 ↔ #8188` al `94,99 %`), evita falsos `warehouse`/`building`/`loft`, rescata emojis de cama (`5🛌🛌🛌habitaciones → 3`) y `Cantagallo` en Bogotá (`parsers.ts`, `matching.ts`), elimina el rebote `in_progress` de 20 s (`returnExistingOnDebounce: true`), retiene alertas de madrugada (`22:30–05:00` Bogotá) y agrega el barrido automático diario `0 8 * * *` (`dispatchPendingGroup1MatchAlerts`) en `group1CommunityService.ts`, `whatsapp-match.ts` y `cronService.ts`.

### 28 de diciembre de 2026 — Campaña Lanzamiento VECY 2027 (`9am`/`6pm` + Especial 31 Dic) y panel en «Portero IA y Bolsa» (`v35.15.0`)

- Implementa `launch2027CampaignService.ts` (8 episodios, `2026-12-29` → `2027-01-01`, incl. Especial Fin de Año 31 dic 6:00 p. m.), crons diarios `0 9 * * *` / `0 18 * * *` + failsafe en `cronService.ts`, pausa automática de Tips/Encuestas/Servicios rutinarios desde el `2026-12-29`, 3 endpoints `adminProcedure` en `bolsaPilot.ts` y sección completa con `<dialog>` nativo, vista previa multimedia, copys copiables y ganchos en `AdminBolsaPilot.tsx`. Ep. 1 (Barra Mágica) listo para salir mañana `29 dic 9:00 a. m.` con imagen y video corregidos.

### 28 de diciembre de 2026 — Opción B vitrina planes pagos, Barra Mágica + borrador post-login, compresión logo, archivo bitácoras y campaña 7 días (`v35.14.0`)

- Implementa **Opción B** en `publicVisibilityPolicy.ts` (`agente_pro`, `inmobiliaria_growth`, `elite_ia` visibles en Tiendas Públicas; `free` en motor privado de MATCH / Grupo Oficial con `autoRepublishStore: false`; grupos externos siempre ocultos) y alinea los textos de `planEntitlements.ts` y `Planes.tsx` (`WOMPI_UI_REFS=0`).
- Mejora el copy de `SmartMatchSearchBar.tsx` para compradores/propietarios y colegas (*"publicación de tus grupos de WhatsApp"*) y persiste `vecy_smart_match_pending_publish` (TTL 30 min) en `Properties.tsx` y `RequirementsMarketplace.tsx` para retomar el modal precargado tras el login.
- Comprime `logo-vecy.png` (`3,55 MB → 38 KB`), `jania_perfil.png` (`813 KB → 234 KB`) y `portada-metadatos.jpg/.jpeg` (`2,26 MB → 176 KB`), guarda los activos Día 1 en `client/public/assets/jania/lanzamiento-2027/`, archiva las 4 bitácoras previas a `v34.94.0` en `archivo_historico/` y crea `CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md`.

### 28 de diciembre de 2026 — Fix extracción de precio vs `m²` y señal de oportunidad en Barra Mágica (`v35.13.0`)

- Corrige el bug detectado en la prueba en vivo sobre `https://vecygroup.com/demandas`: `priceSafeText` impide confundir `"95 m²"` con `\$95M`, y `normalizeAiParsedToCriteria()` prioriza el precio estructurado de `properties.parseText` y evalúa `hasOpportunityPriceSignal()` solo sobre el texto original del usuario (sin la redacción de Gemini).

### 28 de diciembre de 2026 — Rediseño UX/UI unificado, simetría 2:1 y Barra Mágica de MATCH con JanIA (`v35.12.0`)

- Unifica el fondo animado fijo con pulso `MATCH` y `Footer` opaco, tarjetas vidrio esmerilado, `PropertyTypeIcon.tsx` (13 íconos + `Fotos pendientes`), planes en español sencillo sin jerga (`WOMPI_UI_REFS=0`), `Historial reciente de pagos` privado en `AgentDashboard.tsx` (`?tab=billing`), menú `MÁS ▾` React controlado, `BOLSA` → `/red-colaboracion` + `TABLERO BOLSA (FICHAS)` → `/bolsa`, `ScrollReveal.tsx` restaurado y `PageHeroHeader.tsx` con simetría matemática 2:1 en 11 páginas (`0 px` overflow en `360–1920 px`). Incorpora la **Barra Mágica de MATCH con JanIA** (`shared/smartStoreMatch.ts`, `SmartMatchSearchBar.tsx`, `Properties.tsx`, `RequirementsMarketplace.tsx`, `UnifiedPublishModal.tsx`). Validado con **102/102** pruebas en 12 suites (`smartStoreMatchV35_12.test.ts` 5/5) y `npm run check`.

### 28 de diciembre de 2026 — Blindaje anti-publicidad en Grupo 3 y grupos oficiales (`v35.11.0`)

- Conecta `esMensajeSpamOBasura`, patrones de marketing/campañas/algoritmo y el LID `6206244520102@lid` como compuerta obligatoria antes del chat y stickers en Grupos 1, 2 y 3 (también para imágenes/flyers). Validado con `group3PromoModerationFix.test.ts` (4/4), sin bloquear preguntas legítimas a JanIA ni mensajes del fundador.

### 23 de diciembre de 2026 — Fluidez 60 fps con delta-time y puntos fugaces siempre activos (`v35.10.0`)

- Restaura 60 fps nativos en escritorio (`FRAME_INTERVAL = isMobile ? 24 : 0`), física basada en `dt`, chispas fugaces siempre activas (3 iniciales + `sparkAccumulator` + estela larga luminosa + `bursts` radiales al llegar), doble anillo interactivo del cursor y caché de gradientes de fondo/viñeta sin `shadowBlur`.

### 23 de diciembre de 2026 — Animación viva, sitio gratis elegante y vista previa de 4 plantillas + Agente IA libre (`v35.09.0`)

- Descongela `NetworkBackground.tsx` (quita `contentVisibility: 'auto'`, modo suave con `prefers-reduced-motion`, `IntersectionObserver`), reemplaza `#0f4c81` por `#d4af37` / `#0b0b0e` AAA en `agent.ts` con cumplimiento real de plan gratis (`isFreeStandardSite`, `contactOnly`), añade contraste dinámico y diferenciación visual de 4 plantillas en `AgentMicrosite.tsx`, y rediseña `AgentDashboard.tsx` con accesos directos, galería de 4 plantillas + Vista Previa en Vivo, nombre 100 % libre para el Agente IA + Vista Previa del Chat y Modo Vista Previa Interactiva para Vecy Semilla (Gratis).

### 23 de diciembre de 2026 — Integración auditada de rangos de demanda y privacidad de consultas en grupos/predial (`v35.08.0`)

- Integra las mejoras de rangos de demanda (área y presupuesto en arriendo) y el enrutamiento privado de consultas de Codex aplicando 3 correcciones de auditoría: `getGroupConsultationRedirect()` solo en Grupos 2 y 3 (sin descartar ofertas en Grupo 1 ni externos), excepción para simulaciones financieras/pre-liquidaciones sin identificadores (`Suite 201` 5/5) y pistas útiles sin exponer documento en fallback predial junto al handoff a Eduardo. Verificado con 82/82 pruebas dirigidas, 17/17 en `regression.test.ts`, `npm run check`, `npm run build` y `WOMPI_UI_REFS=0`.

### 23 de diciembre de 2026 — Fix rayas en Contraseña, autofill oscuro, fluidez GPU y sync Wompi Producción (`v35.07.0`)

- Corrige el artefacto visual en Login/Registro (`bg-[#09090b]`/`bg-[#0d0d10]`, `autoComplete` semántico), blinda `:autofill` y `color-scheme: dark` en `index.css`, optimiza `NetworkBackground.tsx` (`~25/30 fps`, sin `shadowBlur`, pausa fuera de pantalla) y sincroniza las 5 llaves `WOMPI_*` de producción (`WOMPI_SANDBOX=false`) en Contabo.

### 23 de diciembre de 2026 — Fase 4 (Parte A): Retorno instantáneo, reconciliación y diagnóstico seguro de pagos (`v35.06.0`)

- Añade `getWompiGatewayConfigStatus()`, `verifyWompiTransactionAndReconcile()` (`billing.verifyReturnPayment`), `billing.gatewayHealth` (`adminProcedure`), reconciliación al retorno en `Planes.tsx` e historial reciente de pagos, manteniendo `WOMPI_UI_REFS=0` en `client/src/`.

### 22 de diciembre de 2026 — Fix ruta comodín `/:handle` en `App.tsx` (`v35.05.0`)

- Mueve `<Route path={"/:handle"}>` al final de `<Switch>` (después de `/404`) para que no intercepte `/agenda`, `/agendar`, `/bolsa`, `/planes`, `/historia`, `/jania`, `/red-colaboracion`, `/terminos*` ni `/politica*`. Agrega test anti-sombra en `phase2BrandingAiAgentAndAgendaLey1581V35_03.test.ts`.

### 22 de diciembre de 2026 — Fase 3 Bolsa Colaborativa `40/10/10/40` (`v35.04.0`)

- Implementa migración `0024` (`bolsa_property_promoters`, `bolsa_scoring_events` + RLS), tope atómico de 7 promotores por inmueble (`pg_advisory_xact_lock`, bloqueo estricto al 8.º), enlaces `?ref=VP-...` sin datos del captador, Vecy Scoring Engine antifraude (`+1/+3/+10`), liquidación `40/20/40` y `40/10/10/40` (acumulando `40% + cuota 10%` si trae al comprador), modal `<dialog>` nativo Ley 527, switch en `AgentDashboard` y tablero + simulador en `/bolsa`.

### 22 de diciembre de 2026 — Fase 2 Identidad Propia, Portada/OG, Agente IA y Agenda Pro Ley 1581 (`v35.03.0`)

- Implementa migración `0023`, rutas limpias `/@tu-marca` e `/inmobiliaria/tu-marca`, `ogMetaService.ts` con `coverImageUrl` pública, contraste WCAG (`shared/brandContrast.ts`), recorte circular PNG / avatar IA por cuota (`aiAvatarGeneratorService.ts`), aislamiento de inventario y rate limiter anti-bots (`aiWidgetRateLimiter.ts`), y consentimiento obligatorio Ley 1581/527 con tolerancia a caídas estatales (`agenda.ts` + `AgendaForm.jsx`).

### 22 de diciembre de 2026 — Fase 1 Cimientos SaaS (`v35.02.0`)

- Implementa migración `0022` (`plan_entitlements`, `plan_addons`, `user_addon_credits`, `whatsapp_verification_otps` + RLS), cuotas finitas exactas de Sección 7, recargas en un clic, ciclo de vida Wompi (gracia 3d, recordatorio y downgrade limpio a `free`), `0` menciones a `"Wompi"` en `client/src/`, RBAC (`USER/AGENT/AGENCY_ADMIN/SUPERADMIN`), recuperación de contraseña, vinculación WhatsApp E.164 OTP, alertas multicanal seguras (`>= 85 %`, cero fugas de contraparte) y fix de prefiltro `3Alcobas` (`#16469`).

### 22 de diciembre de 2026 — Paridad 1:1 estricta en filtro anti-anuncios huecos de matching (`v35.01.0`)

- `isHollowListing(..., { strictForMatching: true })` limpia `__is_sub_message__` y exige al menos 2 datos técnicos dentro de `rawText` cuando `< 15` palabras sin URL (igual que `AdminMatches.tsx`), cerrando `#16511` (`prop=4235` con `description` mezclada de Envigado) sin afectar el rescate de ingesta (`propertiesHandler.ts`).

### 22 de diciembre de 2026 — Paridad exacta BD↔Mesa, botones sin doble conteo y JanIA Maestra de Publicación (`v35.00.0`)

- Regla `.99` → `.00` (`v34.99` → `v35.00`). Unifica `PV: $850 MM`, `"Presupuesto maaximo 10 con adm incluida"`, `isPhoneNumberLikePrice` (incluye prefijos celulares truncados `315835000`), bloqueo de `terraza comunal` frente a `TERRAZA SÍ O SÍ!`, desambiguación `land` → `apartment` (paridad servidor/Mesa), `resolveMatchBusinessBucket()` sin doble conteo en los botones de negocio, y `nightlyRematch.ts` con `CHUNK_SIZE = 5` + purga de huérfanos (`MATCH_POLICY_VERSION = "VRIF-2.2-parity-clean-buckets"`). Incorpora `listingPublishingGuide.ts`, `seed-pedagogia-publicacion-matches-v35-00` y pautas claras de publicación en `base.md`, Grupo 2, Grupo 1 (solo si preguntan cómo publicar), chat web y aclaraciones.

### 22 de diciembre de 2026 — Optimización `O(1)` de `nightlyRematch.ts` (`v34.99.0`)

- Filtra ofertas y demandas por 15 días directamente en SQL (`7.498` → `~1.111` ofertas), precarga `propertyMatches` en `Map` y elimina ~1,48M de `DELETE` secuenciales innecesarios en el bucle interno (`CHUNK_SIZE = 25`, `0` alertas WhatsApp).

### 22 de diciembre de 2026 — Corredor `90–100 %`, excepción `Ganga` sin límite, área `+30 %`/sin techo, `No primer piso`, `U+2060` y desglose Arriendo+Admin (`v34.98.0`)

- Implementa las reglas definitivas confirmadas por Eduardo: corredor **`90–100 %`** + excepción **`Ganga / Precio de Oportunidad`** sin límite porcentual hacia abajo (cumpliendo tope máximo, rango explícito y filtros duros) + columna `BUSCADO (DEMANDA)` mostrando únicamente el presupuesto real declarado; área **`+30 %`** con presupuesto definido y **sin techo** con presupuesto abierto (rango explícito literal, guardia `$700M` → `700 m²`, etiqueta `≥ X m²`); comprensión exacta de **`"No primer piso"`** (`excludesFirstFloor`, bloquea Piso 1 y aprueba Piso 2+ en verde); `stripInvisibleWhatsAppChars()` (limpia `U+2060` de WhatsApp); `parseAdminFee()` sin cruzar saltos de línea (tope `$30M`); y `formatRentAdminBreakdown()` para desglosar arriendos con administración incluida (`total = canon neto + admin incluida`). `MATCH_POLICY_VERSION = "VRIF-2.1-90-bargain-area30-floor-admin"`. `nightlyRematch.ts` persiste `matchExplanation` e `ipc` sin alertas WhatsApp.

### 22 de diciembre de 2026 — Continuación del informe de Codex y anomalías empíricas 15d (`v34.97.0`)

- Consolida `v34.96.0` + `v34.97.0` sobre `main`: actualiza 2 pruebas obsoletas de emojis a la leyenda vigente (`🏷️`/`🗝️`/`🔀`/`🔎`/`📋`/`🔁`), bloquea alertas en Grupo 1 para cruces Externo↔Externo aunque un autor sea miembro (`group1CommunityService.ts`), evita restar administración cuando ya está incluida en duales `venta_o_arriendo` (`propertiesHandler.ts`), reconoce `"Hasta $2.500M"` y descarta teléfonos/montos astronómicos en presupuestos (`colombianRealEstateParser.ts`, `matching.ts`), prioriza `🏷️`/`🔎` en duales (`listingReactions.ts`), prioriza `\bactiv[oa]\b` y mensaje limpio en ADRES (`adresProviderAdapter.ts`, `identityVerificationService.ts`), desambigua apartamentos guardados como `building` en motor y Mesa (`matching.ts`, `AdminMatches.tsx`) y precompila regex de `deducirLocalidadesDesdeTexto()` (`geography.ts`).

### 22 de diciembre de 2026 — Terminología de las respuestas de JanIA (`v34.96.0`)

- JanIA usa una sola denominación por idea en las respuestas privadas de WhatsApp y del chat web. La respuesta de protección de datos personales presenta la marca VECY BIENES RAÍCES una vez.
- El registro, la Mesa y la búsqueda administrativa de MATCH comparten un mínimo de afinidad de 80 %. El precio conserva el intervalo de 95 % a 100 % del presupuesto. El motor y la Mesa reconocen pisos mínimos escritos en palabras. El informe de Antigravity registra los códigos desaparecidos, el alcance de la corrección y la recuperación pendiente.

### 22 de diciembre de 2026 — Memoria vigente de JanIA (`v34.95.0`)

- Se actualiza la leyenda ya guardada en instalaciones anteriores y se conserva una enseñanza activa sobre los requisitos del cotejo confirmados por Eduardo.

### 22 de diciembre de 2026 — Requisitos indispensables y reacciones de registro (`v34.94.0`)

- Eduardo ratificó los cinco campos base del cotejo y el sexto cuando se exige un edificio o conjunto específico. Las habitaciones solicitadas deben coincidir con la cifra o el rango explícito. El estrato exigido debe estar acreditado y ser uno de los aceptados. El corredor financiero del 95 % al 100 %, el metraje solicitado con hasta 5 % adicional y el mínimo de baños se aplican junto con estas condiciones.
- El servidor y la Mesa comparten las comprobaciones de Club House, terraza privada, número y ubicación de balcones y cuarto con su baño de servicio. Una piscina por sí sola carece de valor probatorio como Club House. Cuando se exigen balcones en cada habitación y en la zona social, se validan los dos espacios. Las condiciones sin evidencia bloquean el MATCH y permiten pedir una confirmación puntual. Las preferencias expresas conservan su carácter opcional.
- Baileys usa 🏷️, 🗝️ y 🔀 para ofertas de venta, arriendo y permuta. Usa 🔎, 📋 y 🔁 para demandas de compra, arriendo y permuta. En el Grupo 1 y los grupos externos elegibles la reacción comercial confirma que se guardó la ficha. En externos se mantiene el silencio de texto, voz y avisos. Las alertas públicas de MATCH se emiten en Grupo 1 y solo muestran atributos sustentados.
- GitHub Actions verifica las regresiones de estas reglas antes del despliegue. El endpoint de salud indica la versión de la aplicación y el estado de Baileys. Los cambios son de aplicación y no requieren una migración de datos.

## 🏢 IDENTIDAD DEL PROYECTO

**VECY Network** — Red colaborativa de corretaje inmobiliario para Colombia.
- **Fundadores**: Eduardo A. Rivera (Director Tecnología) + Jani Alves (Directora Operaciones)
- **Repositorio**: `Vecy-Bienes-Raices/vecy-network` en GitHub
- **Workspace local**: `/home/eddu/Proyectos/vecy-network`
- **Servidor**: VPS con PM2
- **Número WhatsApp JanIA Socket/Baileys ACTIVO**: **+573192919978** (Línea donde corre el bot en el VPS)
- **Número Comercial Oficial VECY BIENES RAÍCES (Atención Bróker)**: **+573166569719** (Línea oficial de la inmobiliaria para llamadas y cotizaciones de clientes)
- **Base de datos**: PostgreSQL 17.11 + PostGIS 3.6.4 (Nativo en VPS — 0% Cuotas Supabase)
- **Dominio Activo Oficial del Proyecto**: **https://vecy-bienes-raices.vercel.app/** (Web oficial pública activa, panel admin: `https://vecy-bienes-raices.vercel.app/admin`, JanIA landing: `https://vecy-bienes-raices.vercel.app/jania`)
- **Dominio Secundario / Transición**: `https://vecy-network.vercel.app` (Redirección 308 automática activa hacia el dominio oficial) / `https://vecy.co`

> 🌐 **DOCTRINA DE DOMINIO OFICIAL VECY (v32.84)**:
> El dominio principal activo del proyecto es OBLIGATORIAMENTE **`https://vecy-bienes-raices.vercel.app/`**. NINGÚN agente debe olvidar este dominio ni omitirlo en comunicaciones o bitácoras. El dominio anterior `vecy-network.vercel.app` opera con redirección permanente HTTP 308 en Vercel para garantizar cero enlaces rotos.

> 📞 **DISTINCIÓN DOCTRINAL TELEFÓNICA OFICIAL (v31.28)**:
> - **JanIA Bot en Baileys**: Opera EXCLUSIVAMENTE conectada al socket mediante la línea **`+573192919978`**.
> - **Atención Comercial Humana de Vecy Bienes Raíces**: JanIA DEBE recomendar a los usuarios comunicarse al número oficial de nuestro bróker: **`+573166569719`** para peritajes, cotizaciones y acompañamiento personalizado de Eduardo y Jani.

---

## 🏗️ STACK TECNOLÓGICO

```
Backend:     Node.js + TypeScript + Express
Framework:   tRPC (routers en server/routers/)
ORM:         Drizzle ORM → drizzle/schema.ts
Base datos:  PostgreSQL 17.11 + PostGIS 3.6.4 (Nativo en VPS — 0% Cuotas Supabase)
IA:          Google Gemini 2.5 Flash (via @google/generative-ai)
WhatsApp:    Baileys (WebSocket nativo — NO Puppeteer) — VPS vía PM2
Frontend:    React + Vite (client/) — Deploy en Vercel
Deploy:      PM2 en VPS Linux (backend + BD) + Vercel (frontend)
```

**Archivos críticos:**

| Archivo | Función |
|---|---|
| `server/_core/janIA.ts` | Cerebro de JanIA: extracción, clasificación, inserción en BD |
| `server/_core/matching.ts` | Motor de matching propiedades ↔ requerimientos (v20.0) |
| `server/_core/llm.ts` | Cliente de Google Gemini (invocar LLM) |
| `server/_core/whatsapp-match.ts` | Escucha de Baileys y despacho de mensajes |
| `drizzle/schema.ts` | Esquema de BD (fuente de verdad de tipos) |
| `server/_core/prompts/base.md` | Prompt base de JanIA (leído en cada llamada LLM) |
| `server/_core/prompts/grupos/` | Prompts específicos por grupo de WhatsApp |
| `VECY_CORE_PROYECTO/documentos_maestros/vecy_network_technical_dossier.md` | Dossier técnico maestro + Changelog en §10 |

---

## 🤖 JANIA — COMPORTAMIENTO POR GRUPO

| Grupo | Comportamiento |
|---|---|
| **Grupo 1: VECY INMUEBLES NETWORK** | Silencio absoluto de texto/voz. Extrae, guarda en Supabase, reacciona con emoji (👍 inmueble / 📝 requerimiento) |
| **Grupo 2: SOPORTE LEGAL, TRIBUTARIO Y AVALÚOS** | Conversación activa (texto + TTS). Responde consultas legales, avalúos, trámites |
| **Grupo 3: PROYECTO VECY NETWORK** | Conversación activa. Explica el proyecto, debate, educa |
| **Grupos externos (no oficiales)** | Extrae, guarda en Supabase y reacciona con emoji (👍 inmueble / 📝 requerimiento). Sin mensajes de texto. |

**Silencio nocturno**: 10:30 PM — 5:00 AM hora Bogotá (UTC-5). Ingesta activa, mensajes salientes bloqueados.

---

## 🗄️ ESQUEMA BD — Estado actual v20.0

### Enum `transactionType` (COMPLETO)
```
venta                         → Venta pura
arriendo                      → Arriendo puro
venta_o_arriendo              → Venta O arriendo (lo que primero ocurra)
arriendo_temporal             → Arriendo por temporada/vacacional
arriendo_con_opcion_de_compra → Arrendatario con derecho de compra (REGLA DOCTRINAL v17.2)
permuta                       → Intercambio puro de bienes
venta_permuta                 → Venta + parte en bien (inmueble/vehículo)
aporte                        → Aporte a proyecto de construcción
```

### Columnas clave en tabla `properties` (v20.0)
```
garageType     TEXT nullable  → "independiente" | "lineal" | "mixto" | null  ← NUEVA v20.0
yearBuilt      INTEGER        → Año de construcción
antiguedadAnos INTEGER        → Años de antigüedad
rentPrice      DECIMAL        → Canon de arriendo (distinto de price = precio venta)
```

---

## 🔀 MATCHING CRUZADO INTELIGENTE (v17.3 — REGLAS DOCTRINALES)

Función `checkTransactionCompatibility()` en `server/_core/matching.ts`:

- **`Arriendo` vs `Venta`** → ❌ **0% IMPOSIBLE (Bloqueo Absoluto)**
- **`Arriendo` vs `Venta o Arriendo`** (o viceversa) → ✅ **100% POSIBLE / OK**
- **`Arriendo` vs `Arriendo con opción de compra`** → ❌ **0% IMPOSIBLE (Regla Doctrinal v17.2)**
- **`Venta` ↔ `Venta`, `Venta o Arriendo`, `Venta/Permuta`, `Arriendo con opción de compra`** → ✅ **100% POSIBLE / OK**

> ⚠️ **REGLA CRÍTICA DOCTRINAL (v17.2/v17.3)**: `arriendo_con_opcion_de_compra` **JAMÁS coincide con `arriendo` puro**.

---

## 📐 VECY MATCHING THRESHOLD (85% - 100%) — v20.0 DOCTRINAL

### Distribución de pesos (total = 100 pts siempre)
```
Tipo Inmueble  → 15 pts
Tipo Negocio   → 15 pts
Ubicación      → 20 pts
Presupuesto    → 15 pts
Área Total     → 10 pts
Habitaciones   → 10 pts
Baños          →  4 pts  (redistribuido en v20.0)
Parqueaderos   →  4 pts  (redistribuido en v20.0)
Estrato        →  3 pts  (redistribuido en v20.0)
Antigüedad     →  4 pts  (NUEVO en v20.0)
TOTAL          → 100 pts ✅
```

### Filtros Duros Inquebrantables
- `transactionType` incompatible → ❌ 0%
- `propArea < reqAreaMin` → ❌ 0% (Tolerancia 0% por debajo del mínimo exigido, REGLA DOCTRINAL v27.4 — Oferta < Demanda = Bloqueo Inmediato)
- `propertyType` incompatible → ❌ 0%
- Barrio incompatible → ❌ 0%
- Precio supera presupuesto máximo → ❌ 0%
- **Especificaciones Físicas Mínimas (REGLA DOCTRINAL v22.4 / v27.4 / v33.57)**:
  - **Habitaciones (REGLA DE ORO DE COINCIDENCIA EXACTA v33.57 — Doctrina Eduardo A. Rivera)**: **GUILLOTINA ESTRICTA OBLIGATORIA (1=1, 2=2, 3=3...)**. Si la oferta tiene una cantidad distinta (más o menos) de alcobas que las solicitadas por el cliente, **JAMÁS hay match (`prop !== req` → ❌ 0% Match Inviable / Bloqueo Inmediato)**. Se erradica toda aproximación o margen de confort en alcobas; únicamente se admiten opciones dentro del rango si el cliente declaró expresamente un intervalo (ej: "2 o 3 alcobas").
  - **Baños, Parqueaderos, Depósitos, Balcones y Terrazas**: **JAMÁS pueden ser menores en la Oferta que en lo Demandado (`prop < req` → ❌ 0% Match Inviable / Bloqueo Absoluto)**. Sin embargo, **SIEMPRE se aceptan cuando en la Oferta son IGUALES O MAYORES que en la Demanda (`prop >= req` → ✅ 100% Cumplimiento / Confort)**.

### Campana de Tolerancia de Área (v27.4)
- `< reqMin`                     → Bloqueo 0% (Tolerancia 0% por debajo del piso exigido)
- `reqMin ≤ propArea ≤ reqMin * 1.15` → Zona confort — puntaje completo (10 pts)
- `> reqMin * 1.15` y `≤ reqMax * 1.35` → Pasa con advertencia/plus de mayor metraje
- `> reqMax * 1.35`              → Bloqueo 0% por desborde excesivo de área

### Auditoría de Confort de Parqueaderos (v20.0)
- Garaje lineal cuando se pide independiente → 40% del atributo + negativa informativa
- Garaje independiente excedente → 4 pts + positivo de bono de confort

### Umbral mínimo VECY
- Score ≥ 85% para almacenar. Por debajo → descartado.

---

## ⚠️ BUGS RESUELTOS (NO revertir)

### 1. Google Gemini 400 Bad Request — RESUELTO en llm.ts
`googleSearch` NO puede combinarse con `responseMimeType: "application/json"`.

### 2. Filtro de grupos externos — RESUELTO en whatsapp-match.ts
JanIA extrae de TODOS los grupos.

### 3. Nginx Connection Upgrade Proxy Bug — RESUELTO en Nginx VPS
Nginx forzaba `Connection: upgrade` en peticiones HTTP normales → congelamiento 110s. Resuelto con `map $http_upgrade $connection_upgrade`.

### 4. Alias priceRent → rentPrice — RESUELTO en matching.ts (v18.0)
Campo `rent_price` de Supabase accedido correctamente como `property.rentPrice`.

### 5. Roles Telefónicos en WhatsApp — DOCTRINA v31.28
- **Línea Baileys (JanIA Bot)**: Opera EXCLUSIVAMENTE con **`+573192919978`** (número de Eduardo).
- **Línea Bróker (Atención Personalizada Humana)**: JanIA refiere a los usuarios al **`+573166569719`** para peritaj
es, cotizaciones y contratación personalizada con Eduardo y Jani en VECY BIENES RAÍCES.

### 6. Autonomía Sagrada de JanIA como "IA PURA" y Cero Re-envíos Forzados — DOCTRINA v32.25
- **Prohibición Absoluta de Duplicar o Forzar Saludos**: JAMÁS volver a reenviar manualmente o forzar un segundo saludo si ya se emitió uno en una conversación. Lo que quedó, quedó.
- **Preservación de la Identidad de IA Pura**: Forzar correcciones o dobles saludos hace que JanIA se perciba como un bot rígido o manipulado externamente. JanIA debe operar con autonomía orgánica total, esperando siempre la respuesta del usuario para continuar la conversación con fluidez y naturalidad.


---

> **Histórico archivado (`≤ v34.93.0`):** Las entradas de versiones anteriores a `v34.94.0` se conservaron íntegramente en [`VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/AGENTS_historico_hasta_v34_93.md`](file:///home/eddu/Proyectos/vecy-network/VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/AGENTS_historico_hasta_v34_93.md).
