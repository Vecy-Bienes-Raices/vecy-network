# VECY NETWORK — BITÁCORA MAESTRA DE HISTORIAL Y EVOLUCIÓN DE CONVERSACIONES 📜🚀

> **INSTRUCCIÓN MANDATORIA PARA LA IA (ANTIGRAVITY / CLAUDE / GEMINI)**:
> 1. Este archivo es la **MEMORIA MAESTRA Y CONTEXTO ESTRATÉGICO PERSISTENTE** del proyecto VECY Network. 
> 2. Léelos COMPLETAMENTE al inicio de CADA nueva conversación antes de proponer o ejecutar cualquier acción.
> 3. **REGISTRO DUAL EN CADA SESIÓN**: Registra siempre la solicitud de Eduardo, el diagnóstico técnico, las acciones ejecutadas en el código/DB y el resumen explícito de las respuestas y confirmaciones entregadas a Eduardo.
> 4. **ROL DE GUARDIÁN CRÍTICO**: Si el usuario (Eduardo A. Rivera) da una instrucción que pueda romper una regla doctrinal, degradar el motor de matching o alterar una funcionalidad probada previa, la IA DEBE frenar prudentemente, explicar el riesgo con amabilidad y proponer la alternativa aditiva más segura.
> 5. **REGLA DE CÓDIGO PURO ADITIVO**: Cada nueva modificación debe ser 100% aditiva, enriqueciendo el sistema sin romper, borrar o alterar funcionalidades previas validadas.

### 31 de diciembre de 2026 — Parada de encuestas automáticas y blindaje de captura pasiva Meta AI (`v35.40.0`)

- **Solicitud de Eduardo:** detener las encuestas automáticas porque casi nadie vota y confirmar que continúan activas las publicaciones diarias alternando con el reporte e imagen diaria de Meta AI.
- **Diagnóstico real en Contabo:** `vecy_launch_2027_campaign_v1` ya estaba pausada (`enabled: false`), pero la encuesta vespertina salió hoy (`daily_broadcasts` `#150`, `2026-12-31`, `canal_evening_poll`) porque seguía agendada (`30 18 * * 2,4`). Además, el reporte diario de Meta AI todavía no había quedado en `pendingSessions` (`vecy_meta_ai_daily_digest_v1`) porque puede llegar envuelto en `richResponseMessage` o `messages.update` (streaming/edición progresiva) o desde el JID `867051314767696@bot`.
- **Cambios ejecutados:** `cronService.ts` (`ROUTINE_EVENING_POLLS_ENABLED = false`, cron y failsafe de encuestas desactivados conservando la función y los demás crons diarios), `metaAiDailyDigestService.ts` (`867051314767696` y `extractMetaAiMessageText`), `whatsapp-match.ts` (listener pasivo `messages.update` + log diagnóstico `[JANIA-META-AI-RX]`/`[JANIA-META-AI-UPDATE]` sin responder ni reaccionar), `metaAiDigestPlansAndMarketingV35_36.test.ts` (pruebas #7 y #8), `package.json` (`35.40.0`), `shared/const.ts` (`v35.40`) y las 4 bitácoras.

### 31 de diciembre de 2026 — Corrección de extracción geográfica/negocio (`#8720` y `#8725`) y blindaje total de moderación en Grupos 1, 2 y 3 (`v35.39.0`)

- **Solicitud de Eduardo:** estabilizar a JanIA y erradicar errores en extracción y moderación de los 3 grupos oficiales: corregir los 2 bugs reales detectados en `#8720` (`"avenida Boyaca con 167"` → `Boyacá` / `La Catedral`) y `#8725` (`"Valor arriendo:"` vacío + `Modelo Norte` → `venta_o_arriendo` / `N/E`), y asegurar que JanIA elimine, amoneste explicando el porqué y redirija cualquier contenido ajeno al tema de cada grupo (incluyendo groserías, insultos, ataques malintencionados, memes/imágenes off-topic, videos ajenos y ofertas/demandas fuera de Grupo 1).
- **Cambios ejecutados:** `colombia-geography.ts` (evita confundir avenidas bogotanas con departamentos/ciudades), `geography.ts` (barrios faltantes de Barrios Unidos, corredores viales con nombre y guardia anti-falso positivo en `extractIntersectionFromText` + respaldo `Cantalejo`/`Colina Campestre`), `parsers.ts` (`stripEmptyRentLabelLines`, barrios de Barrios Unidos y `resolveIntersectionToBarrio`), `propertiesHandler.ts` (uso de `stripEmptyRentLabelLines`, preservación de `venta_o_arriendo` y corrección `detData.zone` en Fast-Path), `heuristics.ts` (ventas/donaciones/entretenimiento ajenos), `groupModerationService.ts` (`detectAbusiveOrMaliciousContent`, ofertas/demandas en texto y videos ajenos en Grupos 2 y 3, imágenes/memes OCR off-topic en Grupo 1 y títulos oficiales exactos), `whatsapp-match.ts` (respeto de `shouldDelete` para redirecciones, `classifyGroup1NonListingMessage` y `stripEmptyRentLabelLines`), suite `parserGeoAndStrictGroupModerationV35_39.test.ts`, `package.json` (`35.39.0`), `shared/const.ts` (`v35.39`) y las 4 bitácoras.
- **Saneamiento en producción:** reparación controlada en PostgreSQL Contabo de `#8720` (`Cantalejo` / `Suba` / `Bogotá, D.C.`) y `#8725` (`Modelo Norte` / `Barrios Unidos` / `venta`).

### 31 de diciembre de 2026 — Fix moderación visual `¡Feliz Año 2027!` / `Sagrada Familia` y eliminación retroactiva de *De La Pava Group Inmobiliario* (`v35.38.0`)

- **Reporte de Eduardo:** compartió captura del grupo oficial con la tarjeta navideña/Año Nuevo 2027 de *De La Pava Group Inmobiliario* (`17:47`) preguntando por qué JanIA no la eliminó y pidiendo borrarla con aviso explicativo.
- **Diagnóstico real en Contabo:** JanIA estaba activa y sana (a las `01:03` borró otra imagen infractora `13543 → 13544`). Descargó `4AAD5C0E300CAAC0C0C8` (`219.9 KB`, `105188731928753@lid`) y leyó los **201 caracteres** con `gemini-3.5-flash-lite` (Key Gratis #4), pero `detectFestiveGreetingOrChainCard` solo buscaba `feliz año nuevo` y dejó pasar `¡Feliz Año 2027!` y `Sagrada Familia`.
- **Cambios ejecutados:** `groupModerationService.ts`, `whatsapp-match.ts`, `cronService.ts`, `bolsaPilot.ts`, `groupModerationVideoAndMentionsV34_56.test.ts` (prueba #13), `package.json` (`35.38.0`), `shared/const.ts` (`v35.38`) y las 4 bitácoras. Ejecución retroactiva encolada en `group_retroactive_moderation_queue_v1` para `4AAD5C0E300CAAC0C0C8`.

### 31 de diciembre de 2026 — Marketing de alto gancho (Súper Portal + CRM + MATCH efectivo) y nombres oficiales exactos de grupos y canal (`v35.37.0`)

- **Solicitud de Eduardo:** reforzar todos los mensajes de grupos y canal invitando a registrarse gratis en el Súper Portal con CRM integrado y Búsquedas y Cruces Inteligentes con MATCH efectivo, resaltar que JanIA busca inmuebles y requerimientos en grupos externos para los miembros de la comunidad de Ofertas y Demandas, y nombrar SIEMPRE cada grupo por su título oficial exacto (nunca `Grupo 1`, `Grupo 2` ni `Grupo 3`) y el canal como **`Canal Oficial de VECY BIENES RAÍCES`**.
- **Cambios ejecutados:** `metaAiDailyDigestService.ts`, `cronService.ts`, `editorialContentEngine.ts`, `group1CommunityService.ts`, `metaAiDigestPlansAndMarketingV35_36.test.ts`, `package.json` (`35.37.0`), `shared/const.ts` (`v35.37`) y las 4 bitácoras. Verificadas también en Contabo las automatizaciones MATCH en tiempo real (`dispatchGroup1CounterpartMatchAlertsIfEligible`) + barrido post-arranque (`45 s`) + 4 barridos diarios (`11:30 / 14:30 / 17:30 / 19:30` Bogotá).

### 31 de diciembre de 2026 — Cupos `3 / 20 / 60 / 150`, pausa Campaña 2027, Meta AI pasivo → difusión marketing VECY e invitaciones a grupos (`v35.36.0`)

- **Solicitud de Eduardo:** silenciar el ruido de `396` avisos cosméticos en `.md`, pausar `vecy_launch_2027_campaign_v1` dejando activas las publicaciones diarias en Canal y Grupos 2/3 con alto marketing propio (noticias, consejos, casos, servicios reales, planes y explicación de MATCH), aprovechar de forma pasiva los reportes diarios e imágenes que Meta AI le envía a `+57 319 291 9978`, invitar de forma individual a los 3 grupos (en especial Grupo 1), agregar recordatorios sobrios dentro de Grupo 1 (todo tipo de inmuebles y toda Colombia) y aprobar la tabla de cupos `3 / 20 / 60 / 150`.
- **Cambios ejecutados:** `.markdownlint.json`, `server/_core/planEntitlements.ts`, `client/src/pages/Planes.tsx`, `server/_core/jania/promptRagService.ts`, `server/_core/jania/founderKnowledgeService.ts`, `server/_core/jania/launch2027CampaignService.ts`, `server/_core/jania/metaAiDailyDigestService.ts`, `server/_core/whatsapp-match.ts`, `server/_core/cronService.ts`, `server/_core/jania/editorialContentEngine.ts`, `server/__tests__/phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`, `server/__tests__/metaAiDigestPlansAndMarketingV35_36.test.ts`, `package.json` (`35.36.0`), `shared/const.ts` (`v35.36`) y las 4 bitácoras. En Contabo: `vecy_launch_2027_campaign_v1` pausada (`enabled: false`) y `plan_entitlements` sincronizada a `3 / 20 / 60 / 150` en español.

### 31 de diciembre de 2026 — Limpieza total de «Wasi», Barra Mágica sobre Red Viva (`≤ 15 días`) y Grupo 1 tiempo real (`v35.35.0`)

- **Solicitud de Eduardo:** eliminar toda mención a *Wasi* en la web y planes, comparar tarifas reales del mercado colombiano (Metrocuadrado, Fincaraíz, Ciencuadras, Mercado Libre, Wasi y Qrador), hacer que la Barra Mágica funcione de verdad y lograr que las alertas MATCH del Grupo 1 salgan solas sin forzarlas.
- **Diagnóstico real en Contabo:** en `/demandas` la vitrina pública devolvía **`0` demandas** (Opción B) y `/ofertas` solo `42`, mientras PostgreSQL tiene **159 demandas y 400 ofertas vigentes `≤ 15 días`**; en Grupo 1 los 3 matches propios (`#M16519`, `#M16523`, `#M16524`) ya habían salido, pero en tiempo real `dispatchGroup1CounterpartMatchAlertsIfEligible` no consultaba `publisherJid` de `group1-publication:*` para fichas republicadas. Campaña `vecy_launch_2027_campaign_v1` sigue `enabled: true` (eps. `1, 2, 3` enviados; pendiente confirmación de Eduardo si desea pausarla).
- **Cambios ejecutados:** `Planes.tsx`, `AgentDashboard.tsx`, `SmartMatchSearchBar.tsx`, `planEntitlements.ts`, `promptRagService.ts`, `founderKnowledgeService.ts`, `smartMatchNetworkService.ts`, `server/routers/properties.ts`, `server/routers/janIA.ts`, `Properties.tsx`, `RequirementsMarketplace.tsx`, `group1MatchAuditService.ts`, `group1CommunityService.ts`, `cronService.ts`, `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`, `smartMatchNetworkAndCleanBrandV35_35.test.ts`, `package.json` (`35.35.0`), `shared/const.ts` (`v35.35`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Fix reporte RUES completo (`TRM-4TRRKG`), Croma Capa 0, sticker inteligente y salto rápido `503` (`v35.34.0`)

- **Reporte de Eduardo:** compartió captura de `NIT 900.455.950-1` (`TRM-4TRRKG`) donde JanIA devolvió solo 1 línea y un sticker `¡Gracias!`, preguntando si se habían perdido las skills.
- **Diagnóstico real en Contabo:** las **24 herramientas** de JanIA siguen intactas y activas; `queryEmpresaOrNit("900.455.950-1")` sí obtuvo el reporte completo de 1.735 chars (`INVERSIONES PRS S A S`, matrícula `2128316`, C.C. `1.019.037.412` Cindy Gisel Puin Salamanca, sin insolvencia), pero `dmHandler.ts` (L1395) lo truncaba a 1 línea al irse a `runHeavyTaskWithFastRace` (disparado por `5 s` de timeout de `elasticprd.rues.org.co`).
- **Cambios ejecutados:** `server/_core/jania/handlers/dmHandler.ts`, `server/_core/ruesService.ts`, `server/_core/jania/stickerService.ts`, `server/_core/llm.ts`, `server/__tests__/ruesFullReportAndStickerGuardV35_34.test.ts`, `package.json` (`35.34.0`), `shared/const.ts` (`v35.34`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Botón «Armar mi sitio con JanIA en 15 segundos» (`$0 COP`) y Foto de Portada editorial en Hero (`v35.33.0`)

- **Solicitud de Eduardo:** avanzar con el botón «Armar mi sitio con JanIA en 15 segundos» para mejorar los sitios web de los agentes usando el motor Gemini gratuito que ya opera en VECY.
- **Cambios ejecutados:** `server/_core/websiteAiBuilderService.ts` (propuesta estructurada con guardarraíl de contraste `>= 4.5:1` y solo llaves gratuitas `allowPaidFailover: false`), `server/_core/index.ts` (`hero_banner` público), `server/routers/agent.ts` (`generateSiteProposalWithJania` + `heroTitle`/`heroBannerUrl`/`trustHighlights` en `theme_config`), `client/src/pages/AgentDashboard.tsx`, `client/src/pages/AgentMicrosite.tsx`, `server/__tests__/websiteAiBuilderAndHeroV35_33.test.ts`, `package.json` (`35.33.0`), `shared/const.ts` (`v35.33`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Corrección del Playbook Comercial de JanIA, lenguaje sencillo en Barra Mágica y blindaje real de `AgentMicrosite.tsx` (`v35.32.0`)

- **Solicitud de Eduardo:** corrigió el Paso 1 del Playbook de JanIA (diferenciar *inmueble (Oferta)* o enlace de Wasi/portal en `/demandas` vs. *requerimiento (Demanda)* en `/ofertas`, sin asumir que todo el gremio entiende qué significa *"pega un enlace"*), preguntó con franqueza si los sitios web de agentes realmente cumplen o son mediocres, y pidió mirar referentes del mercado e IAs / Google AI Studio.
- **Diagnóstico honesto:** los sitios son **4 plantillas profesionales personalizables** (no diseño web libre por IA), y la auditoría en `AgentMicrosite.tsx` detectó 5 fallos concretos antes de promocionarlos fuerte (precio `$0 COP` en arriendos, foto repetida de Unsplash, enlace compartido en subdominio wildcard, falta de prefijo `57` en `WhatsApp Directo` + `"en VECY"` en Marca Blanca, ancla `#contacto-agencia` faltante y bajo contraste en `VECY Minimal`).
- **Cambios ejecutados:** `server/_core/jania/promptRagService.ts`, `server/_core/jania/founderKnowledgeService.ts`, `client/src/components/SmartMatchSearchBar.tsx`, `client/src/pages/AgentMicrosite.tsx`, `server/__tests__/phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`, `package.json` (`35.32.0`), `shared/const.ts` (`v35.32`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Escalera de planes diferenciada (Efecto Señuelo), WhatsApp directo tipo Wasi y Playbook Comercial de JanIA (`v35.31.0`)

- **Solicitud de Eduardo:** diferenciar de verdad el plan de `$69.900` vs `$129.900` (quitando Agente IA del individual y poniéndole botón flotante de WhatsApp tipo Wasi), eliminar la promesa confusa de *«WhatsApp empresarial»* en el de `$189.900`, y aplicar marketing real (Efecto Señuelo + dolores reales + cero fatiga publicitaria) también en las respuestas de venta de JanIA.
- **Cambios ejecutados:** `server/_core/planEntitlements.ts`, `client/src/pages/AgentMicrosite.tsx` (`microsite-whatsapp-float`), `client/src/pages/AgentDashboard.tsx`, `client/src/pages/Planes.tsx`, `server/_core/jania/promptRagService.ts` (`planes_ventas_consultivas`), `server/_core/jania/founderKnowledgeService.ts`, `server/__tests__/phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`, `package.json` (`35.31.0`), `shared/const.ts` (`v35.31`), sincronización de `plan_entitlements` en PostgreSQL Contabo y las 4 bitácoras.

### 30 de diciembre de 2026 — Erradicación de `no_recipient` en alertas MATCH Grupo 1 (`#M16524`, `#M16523`) y rescate automático (`v35.30.0`)

- **Consulta de Eduardo:** reportó no ver más alertas MATCH en el Grupo 1.
- **Diagnóstico en Contabo (BD + PM2):** el motor SÍ generó **6 matches `>= 85 %`** hoy `30 dic` (y el Episodio 3 de las `9:00 a. m.` salió limpio 1 sola vez). Las alertas de `#M16524` (`marinaangelicanieto`, `#8680`) y `#M16523` (`Diego Gomez`, `#8047`) fallaron con **`no_recipient`** por 3 causas: `resolvePhoneForLid` sin respaldo en `advisors`, `onConflictDoUpdate` pisando `publisherJid` en republicaciones, y `dispatchPendingGroup1MatchAlerts` omitiendo `property_publication_history`.
- **Cambios ejecutados:** `server/_core/whatsapp-match.ts`, `server/_core/jania/group1MatchAuditService.ts`, `server/_core/jania/handlers/propertiesHandler.ts`, `server/_core/jania/group1CommunityService.ts`, `server/_core/cronService.ts` (`30 17 * * *`), `server/__tests__/group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`, `package.json` (`35.30.0`), `shared/const.ts` (`v35.30`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Fix NIT 9 dígitos sin DV en Predial, cero auto-handoff a fundadores y rescate de CHIP del historial (`v35.29.0`)

- **Reporte real de Eduardo (`media_1798654723510_45b1fb80.jpg`):** confirmó la salida de `FICHA CATASTRAL INFORMATIVA BOGOTÁ` en logs de Contabo (`13:18`), y mostró dos bugs en Predial (`TRM-R6REBS`): envió `CC 8903002794` en vez de `NIT 890300279` (sin DV) y le respondió al propio Eduardo que le escribiera a Eduardo Rivera por honorarios; además la ficha catastral esperó un turno extra cuando el CHIP estaba en el mensaje anterior.
- **Cambios ejecutados:** `server/_core/predialService.ts` (`isColombianCorporateNitDigits`, `options.isFounder`), `server/_core/jania/handlers/dmHandler.ts` (`tipoDocumento` en `consultar_factura_predial_bogota`, rescate de CHIP en historial para `consultar_procesos_judiciales_y_catastro`), `server/_core/jania/promptRagService.ts`, `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`, `package.json` (`35.29.0`), `shared/const.ts` (`v35.29`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Conector oficial IDECA en ArcGIS Online sin geobloqueo en Contabo (`v35.28.0`)

- **Hallazgo en verificación real (`v35.27.0`):** desde la IP del VPS Contabo, `serviciosgis.catastrobogota.gov.co` respondía timeout (`ERR=28`). Se verificó en vivo desde Contabo el espejo oficial de IDECA en ArcGIS Online (`services1.arcgis.com/J5ltM0ovtzXUbp7B/ArcGIS/rest/services/lote/FeatureServer/3` y `/1`), con `HTTP 200 <1s` y todos los datos reales de `AAA0058EEXS`.
- **Cambios ejecutados:** `server/_core/bogotaCatastroPublicService.ts` (primaria AGOL + fallback `serviciosgis`, campos `nupre`, `direccionSecundaria`, `anioActualizacion`, `regimenPropiedad` PH/NPH y `estratoIdeca`), `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`, `package.json` (`35.28.0`), `shared/const.ts` (`v35.28`) y las 4 bitácoras.

### 30 de diciembre de 2026 — Honestidad en Certificados Catastrales, Ficha Catastral Informativa IDECA Bogotá y Guardarraíl anti-URLs `.gov.co` falsas (`v35.27.0`)

- **Solicitud de Eduardo:** captura real de WhatsApp DM (`AAA0058EEXS`) donde JanIA (1) prometió emitir el Certificado Catastral oficial, (2) solo devolvió `Estrato 0` + Metro L1 sin los datos catastrales públicos reales ni explicar qué es `Estrato 0`, y (3) alucinó el enlace roto `https://catastrovirtual.catastrobogota.gov.co`.
- **Diagnóstico real:** el enlace `catastrovirtual.catastrobogota.gov.co` no resuelve por DNS (NXDOMAIN); los portales oficiales verificados `HTTP 200` son `https://catastroenlinea.catastrobogota.gov.co/cel` y `https://www.catastrobogota.gov.co`. Además IDECA público (`catastro/lote/MapServer/3`) sí devuelve en vivo `DG 115A 70B 08`, barrio `POTOSI`, cédula catastral `SB U 106 51 28`, área terreno `304.8 m²`, área construida `443.58 m²`, vetustez `1970` y destino `21` (Comercial puntual).
- **Cambios ejecutados:** `server/_core/jania/officialGovUrlGuard.ts`, `server/_core/bogotaCatastroPublicService.ts`, `parsers.ts`, `server/routers/janIA.ts`, `cromaPublicDataService.ts`, `dmHandler.ts`, `promptRagService.ts`, `founderKnowledgeService.ts`, `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`, `package.json` (`35.27.0`), `shared/const.ts` (`v35.27`) y las 4 bitácoras.

### 29 de diciembre de 2026 — Preparación del Episodio 3 (`mié 30 dic · 9:00 a. m.`): Sitio Web, CRM, 4 Plantillas y Agente IA 24/7 (`v35.26.0`)

- **Solicitud de Eduardo:** dejar listo de una vez el Episodio 3 de mañana miércoles 30 dic a las `9:00 a. m.` con la imagen publicitaria y el video entregados.
- **Confirmación en Contabo:** el Episodio 2 de hoy (`6:00 p. m.`) salió limpio **1 sola vez** (`2026-12-29T23:01:27.882Z`, `12/12` entregas `ok: true`, `inFlightEpisodes: {}`).
- **Cambios ejecutados:** instalados `dia03-web-crm-agente-ia.jpg` (`1080×1080` progresivo) y `dia03-web-crm-agente-ia.mp4` (`6,3 MB`), ampliado el copy explicativo del Episodio 3 con encuesta en los 4 destinos (`launch2027CampaignService.ts`) y actualizada `launch2027CampaignV35_15.test.ts`.

### 29 de diciembre de 2026 — Botones `135deg` unificados, vidrio esmerilado interno en Admin y diagnóstico de alerta `VCY-DM-5143` (`v35.25.0`)

- **Solicitud de Eduardo:** preguntar qué hacer con la alerta `1` en *Portero IA y Bolsa* y señalar que el botón superior de `/admin` (`Exportar CSV`) y los paneles internos seguían con el estilo anterior.
- **Diagnóstico alerta `1` (BD Contabo `bolsa_pilot:clean_listings_v1`):** demanda `VCY-DM-5143` (`requirementId: 5143`, Lia Janeth Rivas, arriendo máx. `$7M`), retenida por la regla Opción B (`blocked_contaminated`: cuenta sin plan pago activo). Eduardo decide pulsar **Retirar** (mantener Opción B) o **Aprobar** (excepción manual).
- **Cambios ejecutados:** reemplazado gradiente viejo `180deg` con franja blanca por `135deg` en `ui/button.tsx` y `FloatingScrollToTop.tsx`; convertidos a vidrio esmerilado los paneles internos opacos de `AdminMatches.tsx`, `AdminBolsaPilot.tsx`, `Group1MatchAudit.tsx`, `AdminProperties.tsx`, `AdminRequirements.tsx`, `AdminAgenda.tsx` y `Admin.tsx` (`BotStatusWidget`).

### 29 de diciembre de 2026 — Unificación visual total, panel Admin, modales Bolsa y adaptación móvil (`v35.24.0`)

- **Solicitud de Eduardo:** revisar hasta el último rincón de `client/src/` porque el rediseño previo quedó a medias (botones altos/gordos en móvil, `Admin` sin adaptar, popup de unirse a la Bolsa con diseño viejo y botón naranja) y no dejar ninguna página, card o modal inconsistente.
- **Cambios ejecutados:** 35 archivos en `client/src/` incluyendo `index.css` (vidrio esmerilado `.panel-card`, `.vecy-modal-shell`, regla anti-botones gordos `<640px`, `text-wrap`), `BolsaJoinModal.tsx`, `BolsaCleanFichaView.tsx`, `BolsaPilot.tsx` (`PageHeroHeader`), `PropertyDetail.tsx`, `PropertyCard.tsx`, `UnbrandedFicha.tsx`, `Admin.tsx` + 5 submódulos admin, `AgentDashboard.tsx`, `Agenda.tsx`, `Login.tsx` (preservando fondos sólidos anti-rayas), `FirmaMatch.tsx`, `StealthPropertyView.tsx`, `NotFound.tsx`, `AgentMicrosite.tsx`, `JanIAConsole.tsx`, `Services.tsx` (fix `btn-gold-subtle`), `Properties.tsx` (`overflow-x-clip`), `SmartMatchSearchBar.tsx` (grid limpio en `360px`), `Home.tsx` (eyebrow simétrico) y 7 modales. Preservada intacta la etiqueta naranja `VENTA` y `data-testid`.
- **Verificación real:** Puppeteer/Chromium sobre `http://127.0.0.1:5174` (`360/390/768/1440`) con `0 px` overflow horizontal, `0` errores JS, `<canvas>` visible en todas las rutas, `Bolsa` tabs `107×44px` sin recortes, `Login` password `rgb(13,13,16)` sin rayas, **29/29** pruebas Vitest, `npm run check`, `npm run build` y `WOMPI_UI_REFS=0`.

### 29 de diciembre de 2026 — Superpoderes Croma Fase 2 (ACM real + UPRA + IGAC + Estrato CHIP + Metro + CTL) y Resiliencia en los 3 ámbitos (`v35.23.0`)

- **Solicitud de Eduardo:** aprovechar al máximo los datasets reales de Croma para los reportes ACM y optimizar a JanIA en Web, DM y Grupos Oficiales para que nunca se paralice, entre en bucle ni alucine cifras.
- **Cambios ejecutados:** 6 nuevos conectores en `cromaPublicDataService.ts` (caché 30d), `executeEnrichedMarketValuationSurvey()` en `valuation.ts` (comparables reales de `properties` + respaldo oficial verificado, preservando `executeMarketValuationSurvey` intacta), enriquecimiento CHIP/Metro L1 en `ctlTitleStudyService.ts`, ampliación de `consultar_procesos_judiciales_y_catastro` y bypass directo ACM/Croma en `dmHandler.ts`, anti-loop + `try/catch` + paraguas anti-silencio en `dmHandler.ts` y `webToolsService.ts`, ACM enriquecido en `webChatService.ts`, `consultingHandler.ts` y `circuloHandler.ts`, filtro anti-JSON crudo en Grupos 2/3, RAG actualizado en `promptRagService.ts` y suite `janiaSuperpowersAndResilienceV35_23.test.ts`.

### 29 de diciembre de 2026 — Integración oficial Croma API (`Vecy Datos`) como Capa 0 + Rama Judicial, Supersociedades e IGAC (`v35.22.0`)

- **Solicitud de Eduardo:** evaluar el video promocional de Croma (`mcp-croma.mp4`), configurar la guía en `.env` para su clave `"Vecy Datos"` y encargarnos de probar los endpoints reales de Colombia, integrarlo en JanIA con caché y respaldo gratuito, sincronizar al VPS Contabo y desplegar.
- **Pruebas reales contra `api.croma.run` (`CC 1019010406` / `NIT 900788832`):** ADRES (`200`, *Laura Juliana Orozco Hernandez*, Compensar Contributivo), Contraloría SIBOR (`200`, código de verificación real), Policía Nacional (`200`, `464 ms`, `has_records: false`, `full_name: null`), Procuraduría SIRI (`200`, `469 ms`, `has_records: false`), RUES (`200`, `related_parties` principal/suplente), Supersociedades Insolvencia (`200`, dataset `1` crédito), Rama Judicial (`200`) e IGAC Folio (`200`, dataset `1` crédito).
- **Cambios ejecutados:** `server/_core/cromaPublicDataService.ts`, `server/_core/identityVerificationService.ts`, `server/routers/agenda.ts`, `server/_core/ruesService.ts`, `server/_core/jania/handlers/dmHandler.ts`, `server/_core/jania/webToolsService.ts`, `server/_core/jania/promptRagService.ts`, `.env.example`, `server/__tests__/cromaPublicDataServiceV35_22.test.ts`, `package.json` (`35.22.0`), `shared/const.ts` (`v35.22`) y las 4 bitácoras.

### 29 de diciembre de 2026 — Alertas MATCH Grupo 1 citando y replicando ficha propia + blindaje de verificación de identidad (`v35.21.0`)

- **Solicitud de Eduardo:** que las alertas de MATCH del Grupo 1 respondan citando y replicando la Oferta/Demanda exacta del miembro (para no confundirse cuando publican varias), potenciarlas para atraer usuarios a la Barra Mágica y los planes, y corregir los fallos de JanIA vistos en la captura de ayer (`CC 1019010406`: `TRM-Y39L3U`/`TRM-5AT3RJ` llegando después del reporte y mensaje falso de *"Documento no localizado"*).
- **Diagnóstico real en Contabo:** 2Captcha sí tenía saldo (`$2,04 USD`), pero las consultas de identidad corrían **en serie** (ADRES → Procuraduría 6 intentos → Contraloría → Policía `35 s` sin reintento de 2Captcha), disparando el timeout diferido `TRM-...` de `8,5 s` que luego pasaba por Gemini y salía en orden invertido.
- **Cambios ejecutados:** `group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`, `asyncTaskQueueService.ts`, `dmHandler.ts`, `agenda.ts`, `identityVerificationService.ts`, `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`, `package.json` (`35.21.0`), `shared/const.ts` (`v35.21`) y bitácoras.

### 29 de diciembre de 2026 — Identidad real `publisherJid` en Grupo 1, saneamiento de `#5103` (Patty) y despacho `#M16519` (`v35.20.0`)

- **Solicitud de Eduardo:** aplicar las dos mejoras estructurales, sanear el registro mezclado de Patty (`#5103`) y disparar de inmediato `#M16519` más cualquier otro MATCH real del Grupo 1.
- **Diagnóstico confirmado:** en `advisors` `#188` (*Inm Zulma Sandoval*, `573128157999`) figuraba mezclado el LID `247463264915529` de **Patty** (`573202347401`), autora real de `#5103` en el Grupo 1 (`whatsapp_inbox_messages` id `12647`). Al no encontrar a `573128157999` en el Grupo 1, el barrido `11:30 a. m.` detuvo `#M16519` con `no_recipient`.
- **Cambios ejecutados:** `group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`, `bolsaPilot.ts`, `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`, `package.json` (`35.20.0`), `shared/const.ts` (`v35.20`) y bitácoras; saneamiento BD Contabo, recálculo silencioso de fichas Grupo 1 (15d) y despacho en vivo sobre `jania-server`.

### 29 de diciembre de 2026 — Preparación del Episodio 2 (`6:00 p. m.`): multimedia real y copy explicativo ≤ 15 días (`v35.19.0`)

- **Solicitud de Eduardo:** cargar la imagen y el video del Episodio 2 para hoy a las `6:00 p. m.`, redactar explicaciones claras y detalladas para el público (sin lenguaje telegráfico), recalcando que en las tiendas solo se aceptan publicaciones no mayores a 15 días para evitar inmuebles ya vendidos/arrendados y demandas cuyo cliente ya consiguió, y cuidar que no salga duplicado.
- **Cambios ejecutados:** `client/public/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.jpg` (`1080×1080` JPEG progresivo), `dia02-dos-tiendas-15-dias.mp4` (`5,9 MB`, `git add -f`), `server/_core/jania/launch2027CampaignService.ts` (textos completos de Canal, Grupos, Redes y encuesta en los 4 destinos), `server/__tests__/launch2027CampaignV35_15.test.ts`, `package.json` (`35.19.0`), `shared/const.ts` (`v35.19`) y bitácoras. Se reporta además un pequeño typo de IA en la pared de la imagen (*"La firal Inmotalleria Intoligente"*) por si Eduardo desea corregirla antes de las `6:00 p. m.`.

### 29 de diciembre de 2026 — Triple candado anti-duplicados concurrentes en campañas y barrido Grupo 1 (`v35.18.0`)

- **Solicitud de Eduardo:** revisar y corregir de inmediato el doble envío de la primera publicación de hoy (`Ep. 1`, `9:00 a. m.`) para que no se repita en las siguientes entregas.
- **Diagnóstico en Contabo (`pm2 logs jania-server`):** el cron `0 9 * * *` arrancó el despacho de los 12 envíos (`09:00:00 → 09:02:08 a. m.`), y `sentEpisodes["1"]` solo se persistía al final. A las `09:01:00 a. m.` el failsafe minutero (`min >= 1`) lanzó un segundo envío completo en paralelo (dos encuestas de Canal: `3EB0179B4B5929A7859B` y `3EB018A1D7E8FD001D19`).
- **Cambios ejecutados:** `server/_core/jania/launch2027CampaignService.ts` (candado sincrónico en memoria + `inFlightEpisodes` pre-envío en PostgreSQL con TTL 15 min), `server/_core/jania/evolutionSeriesCampaignService.ts` (mismo blindaje con `inFlightChapters`), `server/_core/jania/group1CommunityService.ts` (`group1SweepInFlight` en `dispatchPendingGroup1MatchAlerts`), `server/_core/cronService.ts` (`cronSchedulerInitialized` + holgura real en ventanas failsafe `09:08–09:25`, `18:08–18:25` y `11:36–11:55`), pruebas de concurrencia real en `launch2027CampaignV35_15.test.ts` y `evolutionSeriesCampaignV34_72.test.ts`, `package.json` y `shared/const.ts`.

### 29 de diciembre de 2026 — Barrido diario de alertas MATCH Grupo 1 reprogramado a las `11:30 a. m.` (`v35.17.0`)

- **Solicitud de Eduardo:** correr el anuncio de MATCHes pendientes del Grupo 1 para hoy a las **`11:30 a. m.`** (2 h 30 min después del Ep. 1 de las `9:00 a. m.`), dando margen para nuevas publicaciones de la mañana y continuando luego con los avisos en vivo etiquetando a sus autores.
- **Cambios ejecutados:** `server/_core/cronService.ts` (`30 11 * * *` + failsafe `11:31–11:50`), `server/_core/whatsapp-match.ts`, `server/__tests__/group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`, `package.json`, `shared/const.ts` y bitácoras.

### 29 de diciembre de 2026 — Guardas multi-barrio, fin de rebote `in_progress` Grupo 1, saneamiento y barrido diario `8:00 a. m.` (`v35.16.0`)

- **Solicitud de Eduardo:** auditar por qué no salían alertas MATCH en el Grupo 1, afinar los motores para resultados reales, **no enviar nada de madrugada**, y dejar listo el disparo automático de las alertas del Grupo 1 para las **8:00 a. m.** etiquetando a sus autores.
- **Hallazgos raíz en Contabo:** (1) la guarda `1.44` bloqueó con `0 %` el cruce real **`#5103` (Patty Bejarano, G1) ↔ `#8188` (ELYS REAL ESTATE, externo)** (`94,99 %`) porque la demanda listaba a la vez *Santa Bárbara* y *Virrey*; (2) el debounce de 20 s (`in_progress`) silenciaba republicaciones inmediatas al Grupo 1 (`#5103`, `#5102`, `#8415`); (3) 4 fichas vigentes de G1 quedaron mal clasificadas (`#8569` `warehouse`, `#8415` `building`, `#8223` `loft`/`0 hab`, `#4910` `Cantagallo`).
- **Cambios ejecutados:** `server/_core/matching.ts`, `server/_core/jania/parsers.ts`, `server/_core/jania/handlers/propertiesHandler.ts`, `server/_core/jania/group1CommunityService.ts`, `server/_core/whatsapp-match.ts`, `server/_core/cronService.ts`, `server/__tests__/group1MultiBarrioMatchAndMorningSweepV35_16.test.ts` + saneamiento quirúrgico de esas 4 fichas en PostgreSQL Contabo y recálculo silencioso.

### 28 de diciembre de 2026 — Campaña Lanzamiento VECY 2027 (`9:00 a. m.` / `6:00 p. m.` + Especial 31 Dic), pausa de avisos rutinarios y panel en «Portero IA y Bolsa» (`v35.15.0`)

- **Solicitud de Eduardo:** frenar las publicaciones rutinarias de mañana/tarde (Tips `8:45 a. m.`, encuestas, noticias y servicios `6:30 p. m.`), reemplazarlas por la nueva campaña de lanzamiento a las **`9:00 a. m.` y `6:00 p. m.`**, incluir un **Especial Fin de Año el 31 de diciembre**, y dejar todos los episodios visibles en **Admin → Portero IA y Bolsa** con imágenes/videos, textos completos, botón copiar y ganchos/encuestas (seguro anti-envío vacío mientras sube las demás piezas mañana).
- **Cambios técnicos ejecutados:** `server/_core/jania/launch2027CampaignService.ts`, `server/_core/cronService.ts`, `server/routers/bolsaPilot.ts`, `client/src/components/admin/AdminBolsaPilot.tsx`, `server/__tests__/launch2027CampaignV35_15.test.ts` y actualización de `CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md`.
- **Verificación:** `launch2027CampaignV35_15.test.ts` + suites de campaña/pausa/visibilidad, `npm run check`, `npm run build`, `WOMPI_UI_REFS=0` y despliegue en Contabo.

### 28 de diciembre de 2026 — Opción B (Vitrina solo planes pagos), copy Barra Mágica + borrador post-login, compresión de logo, archivo de bitácoras y campaña 7 días (`v35.14.0`)

- **Solicitud de Eduardo:** confirmar **Opción B** (solo los 3 planes pagos salen en la Tienda pública web; Plan Gratis cruza en privado / Grupo Oficial), ajustar los textos para no decir *"pegar un WhatsApp"* sino diferenciar compradores/propietarios de colegas (*"esa misma publicación que hiciste en los grupos de WhatsApp"*), comprimir el logo pesado, archivar los `.md` gigantescos y preparar la campaña diaria de 7 días arrancando mañana con la imagen y video enviados.
- **Cambios técnicos ejecutados:**
  - `server/_core/publicVisibilityPolicy.ts`: `PUBLIC_STORE_ELIGIBLE_PLAN_CODES` ahora contiene `agente_pro`, `inmobiliaria_growth` y `elite_ia` (excluyendo `free` y manteniendo bloqueados los grupos externos).
  - `server/_core/planEntitlements.ts` y `client/src/pages/Planes.tsx`: `free.autoRepublishStore = false`, descripciones y viñetas alineadas en español sencillo (`WOMPI_UI_REFS=0`).
  - `client/src/components/SmartMatchSearchBar.tsx`, `client/src/pages/Properties.tsx`, `client/src/pages/RequirementsMarketplace.tsx`: nuevos textos guía diferenciados y persistencia temporal `vecy_smart_match_pending_publish` (TTL 30 min) para recuperar el borrador y abrir el modal automáticamente al volver del login/registro.
  - Compresión de activos: `logo-vecy.png` `3.552,6 KB → 38,0 KB` (RGBA 512×512 PNG-256 con alfa verificado), `jania_perfil.png` y `assets/jania_perfil.png` `813,2 KB → 234,3 KB`, `portada-metadatos.jpg/.jpeg` `2.260,9 KB → 176,2 KB` (1200×896 progresivo).
  - Activos Día 1 guardados en `client/public/assets/jania/lanzamiento-2027/` (`dia01-barra-magica.jpg` y `dia01-barra-magica.mp4`).
  - Archivado histórico anterior a `v34.94.0` en `VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/` y creación de `VECY_CORE_PROYECTO/documentos_maestros/CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md`.
- **Verificación:** `publicVisibilityOptionBAndDraftV35_14.test.ts`, suites dirigidas, `npm run check`, `npm run build`, `WOMPI_UI_REFS=0` y despliegue verificado en Contabo.

### 28 de diciembre de 2026 — Fix extracción de precio vs `m²` y falsos positivos de oportunidad en Barra Mágica (`v35.13.0`)

- **Hallazgo real en producción (`https://vecygroup.com/demandas`):** al probar `"Vendo apto 95 m² en Cedritos, 3 hab, 2 baños, 2 garajes, $550 millones"`, `normalizeAiParsedToCriteria()` concatenaba `ai.description` (redactado por Gemini) y dejaba que `"venta ... 95 m²"` ganara como `\$95.000.000`, además de evaluar `hasOpportunityPriceSignal()` sobre texto generado por IA.
- **Solución:** `priceSafeText` antes de leer precios en `buildDeterministicCriteriaFromText()`, separación estricta de `userSourceText` vs `ai.description` en `normalizeAiParsedToCriteria()`, prioridad a `aiPriceMax` cuando no hay rango explícito, y test de regresión exacto en `smartStoreMatchV35_12.test.ts`.

### 28 de diciembre de 2026 — Rediseño UX/UI unificado, simetría 2:1 y Barra Mágica de MATCH con JanIA (`v35.12.0`)

- **Solicitudes y aprobaciones de Eduardo:** pulido visual en local (fondo fijo con pulso `MATCH` + `Footer` opaco, vidrio esmerilado, 13 íconos por tipo de inmueble con `Fotos pendientes`, planes en español sencillo, `MÁS ▾` fiable, limpieza de `/planes` e historial de pagos privado en `MI PANEL`, `BOLSA` → `/red-colaboracion`, simetría 2:1 en títulos Hero, eliminación de campo `Ciudad` redundante y aprobación entusiasta de la **Barra Mágica de MATCH con JanIA** en ambas tiendas) y luz verde para desplegar a producción.
- **Acciones desplegadas:** `PageHeroHeader.tsx` (escala matemática 2:1 `Audiowide`, doble rayita centrada, `Δ = 0 px`, `1/1` líneas en 7 páginas principales + 4 secundarias), `PropertyTypeIcon.tsx`, `Navbar.tsx` controlado, `ScrollReveal.tsx` con animación restaurada y `0 px` overflow móvil/tablet, `AgentDashboard.tsx` (`?tab=billing`), `planEntitlements.ts` en español claro, `shared/smartStoreMatch.ts`, `SmartMatchSearchBar.tsx`, integración en `Properties.tsx` (texto + captura → `% MATCH` ofertas) y `RequirementsMarketplace.tsx` (texto + enlace web + PDF/flyer → `% MATCH` compradores) y precarga 1-clic en `UnifiedPublishModal.tsx`.
- **Verificación:** `12` suites / `102/102` pruebas en verde (`smartStoreMatchV35_12.test.ts` 5/5), `npm run check`, `npm run build`, `WOMPI_UI_REFS=0` y verificación empírica en Puppeteer (`360–1920 px`).

### 28 de diciembre de 2026 — Blindaje anti-publicidad en Grupo 3 (caso Carolina Rodríguez) (`v35.11.0`)

- **Causa raíz:** Carolina Rodríguez (`6206244520102@lid`) ofreció servicios de campañas/marketing inmobiliario en Grupo 3; `isPromotionalAd()` solo verificaba teléfono y no LID, y la compuerta no frenaba el chat conversacional ni el sticker de agradecimiento.
- **Solución desplegada (`groupModerationService.ts`, `heuristics.ts`, `whatsapp-match.ts`):** respaldo unificado con `esMensajeSpamOBasura`, nuevas frases de marketing/campañas/redes/algoritmo y bloqueo de LID reincidente en los 3 grupos oficiales (texto e imágenes/flyers), eliminando el mensaje, reaccionando `🚫`, advirtiendo y cortando el flujo antes de cualquier respuesta o sticker. Protege preguntas legítimas a JanIA y comunicados del fundador.

### 23 de diciembre de 2026 — Restauración de fluidez 60 fps y puntos fugaces en la red de fondo (`v35.10.0`)

- **Reporte de Eduardo:** tras `v35.09.0`, la red de fondo ya se movía pero demasiado lento/trabada y sin los puntos fugaces dorados.
- **Causa y solución (`NetworkBackground.tsx`):** se quitó el límite `33/55 ms` en escritorio (`FRAME_INTERVAL = isMobile ? 24 : 0`), se agregó delta-time (`dt`) para movimiento sedoso en cualquier frecuencia de pantalla, se quitó el bloqueo de los puntos fugaces bajo `prefers-reduced-motion`, se añadieron 3 chispas iniciales visibles desde el primer frame + destellos radiales (`bursts`) al llegar + estela larga sin `shadowBlur`, se restauró el doble anillo dorado del cursor y se cachearon los gradientes de fondo/viñeta.

### 23 de diciembre de 2026 — Animación de red viva, sitio gratis elegante y vista previa de 4 plantillas + Agente IA libre (`v35.09.0`)

- **Reportes de Eduardo con pruebas reales (6 capturas):** (1) animación de red congelada en el Home; (2) correo de seguridad de Google mostrando `knzmpoprlmbonejshfys.supabase.co` al iniciar sesión con Google; (3) confusión en `/agent-dashboard` para encontrar las 4 plantillas y el nombre libre del Agente IA; (4) sitio gratuito `/s/37846` en azul oscuro ilegible `#0f4c81`; y (5) confirmación de correo de transacción rechazada de Wompi (validando pagos en producción).
- **Cambios desplegados:** desbloqueo de `NetworkBackground.tsx` (`contentVisibility: 'auto'` eliminado + `speedScale` + `IntersectionObserver`), tema estándar profesional AAA (`#d4af37` / `#0b0b0e`) y cumplimiento real de plan gratis en `server/routers/agent.ts` (`isFreeStandardSite`, `contactOnly`, Agente IA apagado sin cuota), contraste automático y diferenciación de las 4 plantillas en `AgentMicrosite.tsx`, y experiencia completa de **Modo Vista Previa Interactiva** en `AgentDashboard.tsx` (accesos directos, galería de 4 plantillas, vista previa del sitio y del chat, y nombre 100 % libre del Agente IA).

### 23 de diciembre de 2026 — Integración auditada de rangos de demanda y privacidad en grupos/predial (`v35.08.0`)

- **Autorización de Eduardo:** aprobó la Opción 1 (corregir los 3 hallazgos detectados al auditar los 19 archivos locales de Codex, subir todo limpio como `v35.08.0` y continuar hacia el Acta de Certificación End-to-End de Fase 4).
- **Correcciones aplicadas antes del despliegue:**
  1. `server/_core/whatsapp-match.ts`: `getGroupConsultationRedirect()` queda acotado a `isConsultationGroup` (Grupos 2 y 3), evitando descartes silenciosos de inmuebles en Grupo 1 y grupos externos con matrícula, CHIP, NIT o predial; y la guarda de respuesta solo reemplaza si hay identificador privado también en el mensaje/cita de entrada.
  2. `server/_core/jania/consultationHandoff.ts`: excluye simulaciones financieras/hipotecarias/Cap Rate/pre-liquidaciones sin identificadores privados y evita que `pre-liquida` active el filtro de liquidación real (`Suite 201` en verde).
  3. `server/_core/predialService.ts`: conserva los tips útiles de diagnóstico (nota NIT sin dígito verificador a 1 de enero de 2026, titular catastral + nota leasing/fiducia, error oficial SDH) junto a `buildEduardoHandoff("unverified-predial")` **sin** exponer el número de documento.
- **Verificación:** **82/82** pruebas dirigidas (`consultationHandoff.test.ts` **9/9**), **17/17** en `regression.test.ts` (`Suite 201`, `Suite 203` y Predial), `npm run check` (`0` errores), `npm run build` OK y `WOMPI_UI_REFS=0`.

### 23 de diciembre de 2026 — Privacidad y atención humana en consultas de JanIA

- Los grupos conservan la orientación general y los ejemplos ficticios. Una consulta con datos de un titular, CHIP o documento del consultorio ofrece continuar por privado. La respuesta grupal evita citar el aviso y la ruta de ingreso aplica el filtro antes de guardar los datos detectados o enviarlos a visión. Los grupos externos conservan el silencio.
- Las consultas prediales de varios predios o vigencias, con intereses de mora o sin factura oficial verificable en el intento, ofrecen la línea de Eduardo. El usuario inicia el contacto y el asesor confirma los honorarios si aplica. Las pruebas usan ejemplos ficticios y proveedores simulados. Pasaron 24 pruebas dirigidas, TypeScript y el empaquetado del servidor. El cambio queda en local. [Enrutamiento de consultas](../../server/_core/jania/consultationHandoff.ts) · [Pruebas](../../server/__tests__/consultationHandoff.test.ts)

### 23 de diciembre de 2026 — Fix visual en Contraseña (Login/Registro), fluidez global y sincronización Wompi Producción (`v35.07.0`)

- **Reporte de Eduardo:** rayas horizontales molestas sobre el campo Contraseña en `/login`, solicitud de optimizar fluidez en todos los dispositivos y ayuda con la terminal SSH para cargar las llaves Wompi.
- **Acciones:** eliminada la doble capa `backdrop-filter` en `Login.tsx` con inputs opacos `bg-[#0d0d10]` y atributos `autoComplete` estándar; añadido `color-scheme: dark`, estilo `:autofill` oscuro y optimización GPU/móvil en `index.css` y `NetworkBackground.tsx` (~25/30 fps sin `shadowBlur`, pausa fuera de pantalla y respeto a `prefers-reduced-motion`). Sincronizadas de forma cifrada las 5 variables de Wompi Producción (`WOMPI_SANDBOX=false`) desde `.env` local hacia Contabo con `chmod 600` y reinicio de `jania-server` sin exponer secretos.

### 23 de diciembre de 2026 — Fase 4 (Parte A): Activación Wompi completa con retorno instantáneo y guía segura `.env` (`v35.06.0`)

- **Solicitud de Eduardo:** iniciar Fase 4 y activar todo lo posible de Wompi (sin poner "Wompi" en los botones), consultando cómo cargar las llaves de forma segura.
- **Acciones:** auto-detección y validación de prefijos en `getWompiGatewayConfigStatus()`, reconciliación idempotente al volver del checkout (`billing.verifyReturnPayment` + `Planes.tsx`), historial reciente de pagos, `billing.gatewayHealth`, pruebas `$0 COP` (`phase4WompiReturnAndCertificationV35_06.test.ts`), y `WOMPI_UI_REFS=0` en `client/src/`. Se entrega guía segura para guardar las 5 variables en `/var/www/vecy-network/.env` sin exponer secretos en el chat y configurar la URL de Eventos `https://vecygroup.com/api/webhooks/wompi` (sin SFTP/FTPS).

### 22 de diciembre de 2026 — Fix urgente: restauración de `/agenda`, `/planes`, `/bolsa`, `/historia` y `/jania` (`v35.05.0`)

- **Reporte de Eduardo:** `www.vecygroup.com/agenda` devolvía pantalla `404 PÁGINA NO ENCONTRADA`.
- **Causa raíz y fix:** en `client/src/App.tsx`, la ruta comodín `/:handle` para `/@tu-marca` estaba declarada antes de las rutas estáticas de 1 segmento. Se movió al final del `<Switch>` (después de `/404`) y se añadió prueba automática anti-sombra en `phase2BrandingAiAgentAndAgendaLey1581V35_03.test.ts`.

### 22 de diciembre de 2026 — Fase 3 Bolsa de Activos Colaborativa `40/10/10/40`, tope atómico de 7 promotores, Vecy Scoring Engine y Ley 527 (`v35.04.0`)

- **Solicitud de Eduardo:** luz verde para ejecutar la Fase 3 del Pliego Unificado (Bolsa Colaborativa `40/10/10/40`).
- **Implementación:** migración idempotente `0024` con RLS, bloqueo atómico transaccional al intentar entrar un 8.º agente (`7/7`), protección total del captador original en `/property/:id?ref=VP-...`, Vecy Scoring Engine con deduplicación y filtro anti-bots (`+1` clic válido, `+3` interacción, `+10` visita agendada), acuerdo electrónico Ley 527 en modal nativo `<dialog>`, switch de Bolsa por inmueble en el panel del agente, tablero de puntos y simulador `40/10/10/40` vs `40/20/40` en `/bolsa`.
- **Compatibilidad:** actualizadas 3 llamadas legadas de prueba en `bolsaAgendaAndAuthorizedImportV34_68.test.ts` para enviar `autorizacion: true` (requisito Ley 1581 de Fase 2); 34/34 pruebas en verde.

### 22 de diciembre de 2026 — Precisión en la captura de rangos de una demanda de arriendo

- Eduardo pidió asegurar que los datos que lee JanIA coincidan con lo publicado. El aviso de prueba recupera los rangos de 80 a 150 m² y de $5 a $10 millones desde el texto original. Se contrastaron la captura directa, el respaldo, el guardado, Match Rápido y la Mesa. La Bandeja mantiene el vínculo con la ficha incompleta cuando falta aclarar la administración. La corrección se verificó en local y queda pendiente de despliegue. [Diagnóstico y pruebas](INFORME_REVISION_JANIA_MATCHING_Y_PARQUEADEROS.md#incidente-de-captura-de-rangos-en-grupo-1--22-de-diciembre-de-2026)

### 22 de diciembre de 2026 — Fase 2 Identidad Propia, Portada/Open Graph, Agente IA Propio y Vecy Agenda Pro Ley 1581 (`v35.03.0`)

- **Aclaración a Eduardo:** explicado en castellano sencillo que las coincidencias entre `80 %` y `84,99 %` sí se guardan y se muestran en pantalla para revisión manual, pero no disparan alertas automáticas para evitar saturar a los colegas; desde `85 %` en adelante sí timbran automáticamente según el plan.
- **Implementación:** migración `0023`, portada pública en `/uploads/` + `og:image`, rutas `/@tu-marca` e `/inmobiliaria/tu-marca`, contraste WCAG, biografía/redes, avatar circular PNG o IA por cuota, aislamiento de inventario en widget web, anti-bots `20 msgs / 10 min`, consentimiento obligatorio Ley 1581/527 con trazabilidad y tolerancia a fallos estatales con `retryIdentityVerification`.

### 22 de diciembre de 2026 — Fase 1 del Pliego Unificado: `plan_entitlements`, recargas, botones limpios, WhatsApp OTP, alertas multicanal y restauración de códigos históricos (`v35.02.0`)

- **Decisiones confirmadas por Eduardo:** mantener reglas `v35.01` (precio `90–100 %` + Ganga sin límite, área `+30 %`/sin techo, umbral `80 %`, etiqueta `94,99 %`), dejar Wompi preparado/verificado en simulación hasta recibir llaves productivas en Fase 4, y ejecutar Fase 1 completa antes de pasar a Fase 2.
- **Acciones:** migración idempotente `0022` + RLS, topes finitos exactos de Sección 7 (`free`, `agente_pro`, `inmobiliaria_growth`, `elite_ia`), 3 add-ons, gracia 3d + downgrade limpio sin borrar datos, `0` menciones `"Wompi"` en UI, RBAC canónico, OTP WhatsApp E.164 en perfil/Grupo Oficial, alertas multicanal privadas (`>= 85 %`), fix prefiltro `3Alcobas` (`#16469`) y restauración controlada de códigos `#M16460`, `#M16467`, `#M16476` y `#M16469`.

### 22 de diciembre de 2026 — Paridad 1:1 estricta en filtro anti-anuncios huecos de matching (`v35.01.0`)

- **Hallazgo tras recálculo `v35.00` en Contabo (`17` en BD vs `16` visibles en Mesa):** `#16511` (`prop=4235` vs `req=4944`) tenía `rawText` de 10 palabras (`"Venta Lote con Casa en Cedritos\nAPTO PARA CONSTRUCCIÓN\n__is_sub_message__"`) con `description` corruptamente mezclada de otro lote en Envigado. La pantalla ya lo ocultaba (`16 = 14 Compraventa + 2 Arriendo`), pero el servidor lo dejaba pasar por el atajo `hasPropertyType && hasOperation` en `isHollowListing()` y por leer columnas BD contaminadas en `nightlyRematch.ts`.
- **Solución (`v35.01.0`):** `isHollowListing()` limpia `__is_sub_message__` y añade `{ strictForMatching?: boolean }` para exigir `technicalSignals >= 2` en `rawText` solo en matching (`explicarMatch`, `findMatchesForProperty`, `findMatchesForRequirement`, `nightlyRematch.ts`), preservando intacta la ingesta (`propertiesHandler.ts` / `regression.test.ts:116`). Limpiado `#16511` en producción para paridad exacta `16 === 16 === 14 + 2`.

### 22 de diciembre de 2026 — Paridad exacta BD↔Mesa, botones sin doble conteo y JanIA Maestra de Publicación (`v35.00.0`)

- **Solicitud de Eduardo:** (1) Emparejar los números entre el sistema interno, la pantalla de Coincidencias y los botones de Compraventa/Arriendo (eliminando el doble conteo de ofertas duales); (2) Que JanIA enseñe a los colegas cómo publicar de forma clara para conseguir muchos más matches reales.
- **Acciones ejecutadas (`v34.99` → `v35.00`, regla `.99` → `.00`):**
  - `shared/colombianRealEstateParser.ts`: `PV: $850 MM`, `"Presupuesto maaximo 10 con adm incluida"` → `$10.000.000`, y `isPhoneNumberLikePrice` (compartido en servidor y Mesa, filtrando prefijos celulares como `315835000`).
  - `shared/matchRequiredFeatures.ts`: `terraza comunal` no satisface `TERRAZA SÍ O SÍ!` salvo que la demanda acepte terraza comunal.
  - `server/_core/matching.ts` (`VRIF-2.2-parity-clean-buckets`) y `AdminMatches.tsx`: desambiguación `land` → `apartment` (evita cruzar apartamentos contra lotes), inferencia de `arriendo` cuando una demanda solo dice `con adm incluida`/`canon`, bloqueo simétrico de `administración incluida` sin tope confirmado, y `resolveMatchBusinessBucket()` para un único botón por pareja sin doble conteo.
  - `server/jobs/nightlyRematch.ts`: `CHUNK_SIZE = 5` (`40 ms` para cuidar Baileys), filtro anti-anuncios huecos reforzado y purga final de huérfanos fuera de `seenPairs`.
  - JanIA Maestra de Publicación: nuevo `server/_core/jania/listingPublishingGuide.ts` + actualización en `base.md`, `VECY_SOPORTE_LEGAL_TRIBUTARIO_Y_AVALUOS.md`, `propertiesHandler.ts`, `webChatService.ts`, `listingClarification.ts` y `founderKnowledgeService.ts` (`seed-pedagogia-publicacion-matches-v35-00`).

### 22 de diciembre de 2026 — Optimización `O(1)` de `nightlyRematch.ts` (`v34.99.0`)

- Durante el recálculo silencioso de `v34.98.0` en Contabo se detectó un cuello de botella heredado en `server/jobs/nightlyRematch.ts`: consultaba las `7.498` propiedades históricas (vs `1.111` vigentes de 15d) y disparaba `~1,48 millones` de `DELETE` secuenciales sobre pares inexistentes (~25 min).
- Se filtra la ventana de 15 días directamente en SQL, se precarga `propertyMatches` en un `Map` (`existingMatchesMap`) para upserts y depuraciones `O(1)` mediante `deleteExistingMatchIfPresent()`, manteniendo `CHUNK_SIZE = 25`, pausa de `50 ms` y `0` alertas WhatsApp.

### 22 de diciembre de 2026 — Corredor `90–100 %`, excepción `Ganga` sin límite, área `+30 %`/sin techo, `No primer piso`, `U+2060` y desglose Arriendo+Admin (`v34.98.0`)

- **Solicitud y confirmación de Eduardo:** Tras revisar la simulación empírica sobre los últimos 15 días (`1.107` ofertas × `219` demandas), Eduardo confirmó: (1) corredor general **`90–100 %`** + excepción controlada **`Ganga / Precio de oportunidad`** sin límite porcentual hacia abajo + columna `BUSCADO` mostrando solo el presupuesto real (sin rango calculado); (2) área **`+30 %`** cuando hay presupuesto máximo y **sin techo** cuando es presupuesto abierto (respetando rangos explícitos); (3) agudizar la comprensión de **`"No primer piso"`** (evitar confundirlo con exigencia de primer piso) y desglosar correctamente los arriendos con administración incluida cuando también informan el valor mensual; y (4) desplegar `v34.98.0` y ejecutar el recálculo silencioso autorizado (`0` alertas WhatsApp).
- **Cambios aplicados (`v34.98.0`):**
  - `shared/colombianRealEstateParser.ts`: `stripInvisibleWhatsAppChars()`, `hasOpportunityPriceSignal()`, `excludesFirstFloor()`, `excludesLastFloor()`, `formatRentAdminBreakdown()`; `checkFinancialSegmentCoherence()` con piso `90 %` y excepción `isOpportunityMatch` sin límite inferior (respetando tope y `budgetMin` explícito); `getMatchAreaBounds()` / `checkMatchArea()` con `+30 %` (con presupuesto), sin techo (presupuesto abierto), rango literal y guardia anti-`$700M`; `parseAdminFee()` acotado a la misma línea (`10.000–30.000.000`) preservando `isIncluded` + `fee`; `readMatchFloor()` ignorando negaciones de primer/último piso.
  - `server/_core/matching.ts`: `MATCH_POLICY_VERSION = "VRIF-2.1-90-bargain-area30-floor-admin"`, bloqueo real de `Piso 1` ante `"No primer piso"` y positivo en `Piso 2+`, guardia `$30M` sobre `property.adminFee`, excepción ganga y desglose arriendo+admin en `positives`.
  - `server/jobs/nightlyRematch.ts`: prefiltros alineados con `getMatchAreaBounds()` y rangos de alcobas, persistiendo `matchExplanation`, `ipc` y actualizando cuando cambia `engineVersion` (cero alertas WhatsApp).
  - `client/src/components/admin/AdminMatches.tsx`: columna `BUSCADO (DEMANDA)` sin rango calculado, badge `🔥 Precio de oportunidad`, `formatRentAdminBreakdown()` en `Precio de Arriendo / Canon` y `Valor admin`, `≥ X m²` en `Área Total` y `No primer piso (≥ Piso 2)` → `Coincide` en verde en `Piso / Nivel`.
  - Pruebas: `pricingBargainAreaFloorAndRentAdminV34_98.test.ts` y alineación de `requiredMatchFeatures.test.ts`, `listingEvidenceAndMatch.test.ts`, `parkingBudgetGroup1PrivacyAndRlsV34_91.test.ts` y `regression.test.ts`.

### 22 de diciembre de 2026 — Continuación del informe de Codex, privacidad Externo↔Externo y desambiguación `building`→`apartment` (`v34.97.0`)

- **Solicitud de Eduardo:** Leer el informe de Codex ([INFORME_REVISION_JANIA_MATCHING_Y_PARQUEADEROS.md](INFORME_REVISION_JANIA_MATCHING_Y_PARQUEADEROS.md)) y las capturas de las conversaciones previas para continuar con los ajustes necesarios tras el cierre local de `v34.96.0` (`8974b982`).
- **Hallazgos auditados y acciones ejecutadas (`v34.97.0`):**
  1. **Tests obsoletos de emojis que frenaron la suite de Codex:** Actualizados `paso5PrivateJaniaAndLegalSuite.test.ts` y `regression.test.ts` (`Suite v33.49 > 1.`) a la leyenda vigente de 6 reacciones (`🏷️`, `🗝️`, `🔀`, `🔎`, `📋`, `🔁`).
  2. **Alertas Grupo 1 (`server/_core/jania/group1CommunityService.ts`):** Exige `hasRecentGroup1Publication` también sobre la ficha contraparte para que un cruce **Externo ↔ Externo** jamás se anuncie en Grupo 1 aunque uno de los autores sea miembro; se conserva en la Mesa (`80–100 %`).
  3. **Canon con administración incluida y presupuestos `"Hasta $2.500M"` (`propertiesHandler.ts`, `colombianRealEstateParser.ts`, `matching.ts`):** En `venta_o_arriendo` no resta `adminFee` cuando `parseAdminFee().isIncluded` es verdadero; `readPublishedMatchPrice` soporta `ARRIENDO 7 MILLONES` y `Hasta $2.500M` sin la palabra `"presupuesto"`; `matching.ts` protege `budgetMax` contra valores `> $50.000M` (ej. `req #3151`) y prefijos celulares multiplicados por `1000` (ej. `req #4713`).
  4. **Reacción para duales (`listingReactions.ts`):** `venta_o_arriendo` usa `🏷️` (oferta) / `🔎` (demanda) en lugar de etiquetarse solo como arriendo.
  5. **ADRES (`adresProviderAdapter.ts`, `identityVerificationService.ts`):** Usa `/\bactiv[oa]\b/i` para no elegir estados `INACTIVO`/`INACTIVA`; `formatCompactIdentityVerificationReport` muestra el mensaje limpio acordado con enlace oficial (`https://www.adres.gov.co/consulte-su-eps`) sin alterar `cleanAdresErrorMessage()`.
  6. **Anomalías empíricas 15d (`matching.ts`, `AdminMatches.tsx`, `geography.ts`):** Desambiguación `building` → `apartment` para apartamentos de Qrador/Wasi mal guardados como `building` en BD (preservando edificios completos reales), y precompilación a nivel de módulo de las `RegExp` geográficas en `deducirLocalidadesDesdeTexto()`.
- **Auditoría de los 14 códigos desaparecidos (solo lectura en Contabo, sin tocar `propertyMatches` en producción):**
  - 3 se cayeron por el nuevo piso del `95 %` (`#M16476`, `#M16467`, `#M16460`), 3 por el tope `+5 %` de área (`#M16486`, `#M16485`, `#M16461`), 4 por `CBS`/`Terraza` sin acreditar (`#M16484`, `#M16482`, `#M16481`, `#M16477`), 2 por superar presupuesto (`#M16488` a `$920M` vs `$900M`, `#M16459` a `$1.600M` vs `$1.500M`) y 2 por vencer > 15 días (`#M16487`, `#M16455`).
  - Queda pendiente autorización explícita de Eduardo antes de ejecutar cualquier recálculo masivo sobre `propertyMatches` en producción.

### 22 de diciembre de 2026 — Terminología de las respuestas de JanIA (`v34.96.0`)

- Eduardo pidió evitar la repetición de «finca raíz» y «bienes raíces». Se actualizó la respuesta ante solicitudes de datos personales y se añadió la misma pauta de lenguaje a las instrucciones de WhatsApp privado y del chat web.
- Eduardo confirmó el piso de afinidad de 80 % y el intervalo de precio de 95 % a 100 % del presupuesto. Se sincronizaron guardado, lectura, panel y búsqueda administrativa. Se verificaron 12 códigos desaparecidos con fichas aún vigentes y se reprodujo la omisión de «tercer piso en adelante». La recuperación de códigos queda descrita en el informe para Antigravity.

### 22 de diciembre de 2026 — Memoria vigente de JanIA (`v34.95.0`)

- La carga de la memoria actualiza también la leyenda de inventario guardada en instalaciones anteriores. Queda una enseñanza activa sobre el cotejo obligatorio y las preferencias que Eduardo confirmó.

### 22 de diciembre de 2026 — Requisitos indispensables y reacciones de registro (`v34.94.0`)

- Eduardo ratificó los cinco campos base del cotejo y el sexto cuando se exige un edificio o conjunto específico. Las habitaciones solicitadas deben coincidir con la cifra o el rango explícito. El estrato exigido debe estar acreditado y ser uno de los aceptados. El corredor financiero del 95 % al 100 %, el metraje solicitado con hasta 5 % adicional y el mínimo de baños se aplican junto con estas condiciones.
- El servidor y la Mesa comparten las comprobaciones de Club House, terraza privada, número y ubicación de balcones y cuarto con su baño de servicio. Una piscina por sí sola carece de valor probatorio como Club House. Cuando se exigen balcones en cada habitación y en la zona social, se validan los dos espacios. Las condiciones sin evidencia bloquean el MATCH y permiten pedir una confirmación puntual. Las preferencias expresas conservan su carácter opcional.
- Baileys usa 🏷️, 🗝️ y 🔀 para ofertas de venta, arriendo y permuta. Usa 🔎, 📋 y 🔁 para demandas de compra, arriendo y permuta. En el Grupo 1 y los grupos externos elegibles la reacción comercial confirma que se guardó la ficha. En externos se mantiene el silencio de texto, voz y avisos. Las alertas públicas de MATCH se emiten en Grupo 1 y solo muestran atributos sustentados.
- GitHub Actions verifica las regresiones de estas reglas antes del despliegue. El endpoint de salud indica la versión de la aplicación y el estado de Baileys. Los cambios son de aplicación y no requieren una migración de datos.


---

> **Histórico archivado (`≤ v34.93.0`):** Todo el historial anterior a `v34.94.0` se conserva íntegro en [`archivo_historico/HISTORIAL_CONVERSACIONES_MAESTRO_hasta_v34_93.md`](file:///home/eddu/Proyectos/vecy-network/VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/HISTORIAL_CONVERSACIONES_MAESTRO_hasta_v34_93.md).
