### 31 de diciembre de 2026 — Parada de encuestas automáticas y blindaje pasivo de Meta AI (`v35.40.0`)

- **Encuestas pausadas (`cronService.ts`):** `ROUTINE_EVENING_POLLS_ENABLED = false` apaga el cron `30 18 * * 2,4` y su failsafe minutero (conservando `publishEveningPollNow` para compatibilidad), manteniendo activas las publicaciones diarias (`08:45` priorizando Meta AI + motor editorial), invitaciones lun/mié/sáb, recordatorio Grupo 1 lun/jue `10:30` y servicios viernes `18:30`.
- **Captura Meta AI (`metaAiDailyDigestService.ts`, `whatsapp-match.ts`):** soporta `867051314767696@bot`, `richResponseMessage.submessages`, `protocolMessage.editedMessage` y `messages.update` con logs `[JANIA-META-AI-RX]` / `[JANIA-META-AI-UPDATE]` en modo 100 % pasivo; pruebas #7 y #8 en `metaAiDigestPlansAndMarketingV35_36.test.ts`.

### 31 de diciembre de 2026 — Fix extracción `#8720`/`#8725` y blindaje total de moderación Grupos 1, 2 y 3 (`v35.39.0`)

- **Extracción (`colombia-geography.ts`, `geography.ts`, `parsers.ts`, `propertiesHandler.ts`, `whatsapp-match.ts`):** evita confundir avenidas bogotanas (`Av. Boyacá`) con departamentos/ciudades, agrega `Modelo Norte` y barrios de Barrios Unidos, añade corredores viales + guardia anti-`La Catedral` en `extractIntersectionFromText`, exporta `stripEmptyRentLabelLines` para ignorar `"Valor arriendo:"` vacío y corrige `detData.zone` en Fast-Path.
- **Moderación estricta (`heuristics.ts`, `groupModerationService.ts`, `whatsapp-match.ts`):** incorpora `detectAbusiveOrMaliciousContent` (groserías, ataques/difamación y contenido inapropiado), borrado/redirección de ofertas/demandas en texto y videos ajenos en Grupos 2 y 3, eliminación de memes/imágenes OCR off-topic en Grupo 1 (protegiendo fotos limpias) y pruebas en `parserGeoAndStrictGroupModerationV35_39.test.ts`.

### 31 de diciembre de 2026 — Fix moderación visual `¡Feliz Año 2027!` / `Sagrada Familia` y cola retroactiva idempotente (`v35.38.0`)

- **Causa raíz (`4AAD5C0E300CAAC0C0C8`, `17:47`):** JanIA sí descargó la imagen (`219.9 KB`) y extrajo `201` chars de OCR, pero `detectFestiveGreetingOrChainCard` solo detectaba `feliz año nuevo` y omitía `¡Feliz Año 2027!` / `Sagrada Familia`.
- **Solución (`groupModerationService.ts`, `whatsapp-match.ts`, `cronService.ts`, `bolsaPilot.ts`):** amplía el regex festivo/religioso (protegiendo inmuebles reales con `hasStrongRealEstateListingSignals`), usa títulos oficiales exactos en `buildDeletedOffTopicWarning` / `buildGroup1QueryRedirectMessage`, agrega cola idempotente `group_retroactive_moderation_queue_v1` + `adminModerateGroupMessage` y prueba #13 en `groupModerationVideoAndMentionsV34_56.test.ts`.

### 31 de diciembre de 2026 — Marketing Súper Portal + CRM + MATCH efectivo y nombres oficiales exactos (`v35.37.0`)

- **Títulos oficiales exactos (`metaAiDailyDigestService.ts`, `cronService.ts`, `editorialContentEngine.ts`, `group1CommunityService.ts`):** elimina `"Grupo 1/2/3"` de todos los mensajes de difusión/invitación/recordatorio/teaser al público y usa `VECY_OFFICIAL_GROUPS.grupo{1,2,3}.name` + **`Canal Oficial de VECY BIENES RAÍCES`**.
- **Alto gancho comercial:** invita en todas las piezas a **registrarse gratis** en el **Súper Portal Inmobiliario con CRM integrado y Búsquedas y Cruces Inteligentes con MATCH efectivo (`https://vecygroup.com`)**, aclarando que JanIA también rastrea **grupos externos** para avisar con `#M...` a los miembros de la comunidad oficial de Ofertas y Demandas.
- **Pruebas:** ampliado `metaAiDigestPlansAndMarketingV35_36.test.ts` verificando `0` apariciones de `Grupo 1/2/3` en las 4 variantes Meta AI, las 4 variantes de recordatorio y las 6 variantes de teaser.

### 31 de diciembre de 2026 — Cupos `3 / 20 / 60 / 150`, pausa Campaña 2027, captura pasiva Meta AI y difusión de alto marketing (`v35.36.0`)

- **Limpieza IDE y cupos (`3 / 20 / 60 / 150`):** `.markdownlint.json` (`default: false`, `MD042: true`), `planEntitlements.ts`, `Planes.tsx`, `promptRagService.ts`, `founderKnowledgeService.ts`, `launch2027CampaignService.ts` y `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts` (más sincronización en `plan_entitlements` Contabo).
- **Meta AI pasivo → difusión VECY (`metaAiDailyDigestService.ts`, `whatsapp-match.ts`, `cronService.ts`):** captura silenciosa de texto e imagen diaria de Meta AI (`13135550002` / `@bot`, sin responder ni reaccionar, fusionando texto+imagen separados), reempaquetado editorial a las `08:45 a. m.` con `$0 COP` (`allowPaidFailover: false`) y 4 cierres de marketing rotativos (MATCH Grupo 1, planes, poder real de JanIA, red abierta `40/10/10/40`), enviando imagen de Meta AI también a Grupos 2 y 3.
- **Invitaciones y Grupo 1 (`cronService.ts`, `editorialContentEngine.ts`, `metaAiDigestPlansAndMarketingV35_36.test.ts`):** invitaciones semanales individuales (`grupo1` lun `13:00`, `grupo2` mié `13:00`, `grupo3` sáb `11:00`), recordatorio sobrio sin `@todos` en Grupo 1 (lun/jue `10:30`), pausa de `vecy_launch_2027_campaign_v1` en Contabo y 6 pruebas unitarias nuevas.

### 31 de diciembre de 2026 — Cero «Wasi» en UI/planes, Barra Mágica Red Viva (`≤ 15 días`) y Grupo 1 tiempo real (`v35.35.0`)

- **Marca limpia (`Planes.tsx`, `AgentDashboard.tsx`, `SmartMatchSearchBar.tsx`, `planEntitlements.ts`, `promptRagService.ts`, `founderKnowledgeService.ts`):** elimina todas las referencias visibles a *Wasi* (reemplazadas por *"cualquier portal o CRM inmobiliario"* y soluciones propias de VECY) y sincroniza `plan_entitlements` en Contabo (`WASI_VISIBLE_REFS=0`).
- **Barra Mágica Red Viva (`smartMatchNetworkService.ts`, `properties.ts`, `janIA.ts`, `Properties.tsx`, `RequirementsMarketplace.tsx`):** conecta el cruce instantáneo a las `~400` ofertas y `~159` demandas vigentes (`≤ 15 días`) en PostgreSQL devolviendo solo códigos `#O...`/`#D...`, atributos coincidentes, `% MATCH` y botón de mediación (`+57 316 656 9719`) sin romper Opción B ni filtrar PII.
- **Grupo 1 tiempo real (`group1MatchAuditService.ts`, `group1CommunityService.ts`, `cronService.ts`, `smartMatchNetworkAndCleanBrandV35_35.test.ts`):** agrega `getRecentGroup1PublicationMeta()` para etiquetar y citar al autor real del Grupo 1 ante cruces entrantes desde grupos externos, más barridos de respaldo `14:30` y `19:30` Bogotá.

### 30 de diciembre de 2026 — Reporte RUES completo (`TRM-4TRRKG`), Croma Capa 0, sticker inteligente y salto rápido `503` (`v35.34.0`)

- **Causa raíz real en Contabo:** las 24 herramientas de JanIA siguen activas y RUES SÍ obtuvo los **1.735 caracteres** completos de *INVERSIONES PRS S A S*, pero `dmHandler.ts` (L1395) los pisaba con una sola línea al pasar a segundo plano por esperar `5 s` al Elastic geobloqueado de Confecámaras.
- **Solución (`dmHandler.ts`, `ruesService.ts`, `stickerService.ts`, `llm.ts`, `ruesFullReportAndStickerGuardV35_34.test.ts`):** preserva `rawEmp.reportText` + `followUpQuestionText`, elimina el límite de `<= 40` chars en bypass directo de empresa/cédula, agrega MOTOR 0 Croma RUES (`cromaAlreadyTried`), suprime stickers `¡Gracias!` ante acuses `TRM-...`/nuevas solicitudes y activa `model503Count >= 2` ante saturación `503` de Google.

### 30 de diciembre de 2026 — Asistente «Armar mi sitio con JanIA en 15 segundos» (`$0 COP`) y Foto de Portada editorial (`v35.33.0`)

- **Backend `$0 COP` (`websiteAiBuilderService.ts`, `agent.ts`, `index.ts`):** genera `agencyName`, `heroTitle`, `slogan`, `biography`, `templateStyle`, `primaryColor`/`secondaryColor` (`>= 4.5:1` garantizado), `suggestedSubdomain`, 3 `trustHighlights` y `aiWelcomeMessage` usando solo llaves gratuitas Gemini (`allowPaidFailover: false`) con fallback determinístico; `uploadPurpose === "hero_banner"` público; `heroTitle`/`heroBannerUrl`/`trustHighlights` en `users.theme_config` (sin migración SQL).
- **UI y pruebas (`AgentDashboard.tsx`, `AgentMicrosite.tsx`, `websiteAiBuilderAndHeroV35_33.test.ts`):** botón `Armar mi sitio con JanIA en 15 segundos`, editor de portada y 3 pilares de confianza, Vista Previa en Vivo actualizada, Hero con imagen de portada + scrim de contraste accesible y 3 pruebas unitarias nuevas.

### 30 de diciembre de 2026 — Playbook Comercial claro para el gremio y blindaje real de `AgentMicrosite.tsx` (`v35.32.0`)

- **Playbook y Barra Mágica (`promptRagService.ts`, `founderKnowledgeService.ts`, `SmartMatchSearchBar.tsx`):** Paso 1 exacto (*inmueble (Oferta)* o enlace de Wasi/portal → `/demandas`; *requerimiento (Demanda)* → `/ofertas`), lenguaje sencillo sin decir *"pega un enlace"* a secas, honestidad sobre las 4 plantillas web (cero promesa de diseño web libre por IA) y refresco en `UPDATED_GROUP_GUIDE_SEEDS`.
- **Sitios de agentes (`AgentMicrosite.tsx`):** corrige arriendos que mostraban `$0 COP` (`rentPrice`), reemplaza Unsplash genérico por `PropertyTypeIcon` + `"Fotos pendientes"`, fija `canonicalSiteUrl` a `https://vecygroup.com/@${agent.subdomain}`, normaliza prefijo `57` en `WhatsApp Directo`, limpia `"en VECY"` del mensaje flotante (Marca Blanca), conecta `#contacto-agencia` y corrige contraste en plantilla clara `VECY Minimal`. Ampliada suite `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`.

### 30 de diciembre de 2026 — Escalera de planes con Efecto Señuelo, WhatsApp flotante tipo Wasi (`$69.900`), fin de «WhatsApp empresarial» y Playbook Comercial (`v35.31.0`)

- **Planes (`planEntitlements.ts`, `Planes.tsx`, `AgentDashboard.tsx`):** `agente_pro` (`$69.900`) pasa a `maxAiMessagesMonth: 0` / `maxAiAvatarsMonth: 0` / `privateJaniaEnabled: false` con sitio `vecygroup.com/@tu-marca` + botón WhatsApp directo; `inmobiliaria_growth` (`$129.900`, **`Más elegido · Mejor valor`**) concentra **Agente IA 24/7 + dominio `.com/.co` + 5 colegas (`$25.980`/colega)**; `elite_ia` (`$189.900`) elimina la promesa comercial *«WhatsApp empresarial»* y resalta **Marca Blanca Total (`0 %` VECY)**; `listSubscriptionPlans()` corrige `autoRepublishStore: fallback.autoRepublishStore`.
- **Micrositio y JanIA (`AgentMicrosite.tsx`, `promptRagService.ts`, `founderKnowledgeService.ts`):** agrega `microsite-whatsapp-float` verde `#25D366` cuando `!aiWidgetEnabled && !isFreeStandardSite`, y entrena a JanIA con el módulo `planes_ventas_consultivas` (venta consultiva de 4 pasos + Efecto Señuelo + cero humo). Sincronizado en `plan_entitlements` de Contabo.

### 30 de diciembre de 2026 — Erradicación de `no_recipient` en alertas MATCH Grupo 1 y rescate de `#M16524` / `#M16523` (`v35.30.0`)

- **Causas raíz en producción (`30 dic 2026`):** (1) `whatsapp-match.ts` solo consultaba `lidToPhoneMap` en RAM sin respaldarse en `advisors` (`lookupAdvisorSync`); (2) `propertiesHandler.ts` y `group1MatchAuditService.ts` borraban `publisherJid`/`publisherName` al republicar (`#8680`); (3) `dispatchPendingGroup1MatchAlerts()` omitía ofertas del Grupo 1 registradas solo en `property_publication_history` (`#8047`).
- **Solución:** respaldo `lookupAdvisorSync` (`!isLidIdentifier`) en `resolvePhoneForLid` y `registerGroup1MatchAlertSender`, merge JSONB en `rememberGroup1Publication`, preservación de `publisher` en `propertiesHandler.ts`, inclusión de `property_publication_history` en `group1CommunityService.ts`, barrido de refuerzo `30 17 * * *` (`cronService.ts`), rescate único `45s` post-arranque y test #8 en `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`.

### 30 de diciembre de 2026 — Fix NIT 9 dígitos sin DV en Predial, cero auto-handoff a fundadores y rescate de CHIP del historial (`v35.29.0`)

- **Causa raíz (`TRM-R6REBS`, logs Contabo):** `dmHandler.ts` (`consultar_factura_predial_bogota`) enviaba `${chip} ${doc}` sin preservar `"NIT"`, provocando `CC 8903002794` en vez de `NIT 890300279` (Banco de Occidente) ante la Secretaría de Hacienda; y `predialService.ts` enviaba auto-handoff con honorarios al propio Eduardo.
- **Solución:** `tipoDocumento` y normalización `NIT`/`CE`/`CC` en `dmHandler.ts`, `isColombianCorporateNitDigits` + `options.isFounder` en `predialService.ts` (preservando el handoff comercial para externos), rescate automático del último CHIP `AAA...` en historial para `ficha_catastral_bogota` (`dmHandler.ts` + `promptRagService.ts`), y 3 nuevas pruebas en `catastroHonestyAndUrlGuardV35_27.test.ts`.

### 30 de diciembre de 2026 — Conector oficial IDECA en ArcGIS Online sin geobloqueo en Contabo (`v35.28.0`)

- **Causa raíz detectada en producción (`v35.27.0`):** `serviciosgis.catastrobogota.gov.co` hacía timeout (`ERR=28`) desde la IP del VPS Contabo.
- **Solución oficial (`server/_core/bogotaCatastroPublicService.ts`):** migra la fuente primaria al espejo oficial de IDECA en ArcGIS Online (`lote/FeatureServer/3` y `/1`, `HTTP 200 <1s` desde Contabo, `$0 COP`, sin API key) con fallback automático a `serviciosgis.catastrobogota.gov.co`, e incorpora `nupre`, `direccionSecundaria`, `anioActualizacion`, `regimenPropiedad` (`PH/NPH`) y `estratoIdeca` de respaldo.

### 30 de diciembre de 2026 — Honestidad en Certificados Catastrales, Ficha Catastral Informativa IDECA Bogotá y Guardarraíl anti-URLs `.gov.co` falsas (`v35.27.0`)

- **Guardarraíl determinístico (`server/_core/jania/officialGovUrlGuard.ts`):** lista blanca `ALLOWED_GOV_CO_HOSTS` y `sanitizeOfficialGovUrls()` conectados a `parsers.ts` (`sanitizeResponseMarkdown`, cubriendo DM/Grupos/Baileys) y `server/routers/janIA.ts` (Chat Web, respetando Markdown). Corrige automáticamente subdominios inventados (ej. `catastrovirtual.catastrobogota.gov.co` → `https://catastroenlinea.catastrobogota.gov.co/cel`).
- **Ficha Catastral Informativa Bogotá (`server/_core/bogotaCatastroPublicService.ts`, `dmHandler.ts`, `cromaPublicDataService.ts`):** consulta en vivo IDECA gratuito (`catastro/lote/MapServer/3`, `construccion/MapServer/0`, `usopredominante/MapServer/0`) junto con Estrato (explicando `Estrato 0` no residencial) y Metro L1 vía `consultar_procesos_judiciales_y_catastro` (`tipoConsulta='ficha_catastral_bogota'`), con bypass directo y aclaración honesta de que NO sustituye el Certificado Catastral oficial con firma digital de la UAECD.
- **Prompts y pruebas (`promptRagService.ts`, `founderKnowledgeService.ts`, `catastroHonestyAndUrlGuardV35_27.test.ts`):** honestidad desde el primer mensaje para Certificado Catastral/CTL, requisito explícito de Factura Predial (`CHIP + cédula o NIT`), semilla `seed-honestidad-certificado-catastral-urls-v35-27` y 5 pruebas unitarias dedicadas.

### 29 de diciembre de 2026 — Preparación del Episodio 3 (`mié 30 dic · 9:00 a. m.`): multimedia real y copy paso a paso (`v35.26.0`)

- **Activos instalados (`client/public/assets/jania/lanzamiento-2027/`):** `dia03-web-crm-agente-ia.jpg` (optimizada a `1080×1080` JPEG progresivo) y `dia03-web-crm-agente-ia.mp4` (`6,3 MB`, añadida con `git add -f`).
- **Copy didáctico y encuesta en los 4 destinos (`launch2027CampaignService.ts`):** detalla tu propio Sitio Web (`vecygroup.com/@tu-marca`, 4 plantillas *Ejecutiva/Autor/Minimal/Cristal* y vista previa gratis), Agente IA 24/7 con nombre/avatar propio sobre inventario real, CRM «Mis Inmuebles» y fichas PDF *Con Tu Marca* / *Marca Blanca Neutra*; `pollTargets: ["canal", "grupo1", "grupo2", "grupo3"]` (12 envíos bajo triple candado anti-duplicados `v35.18.0`).
- **Confirmación Ep. 2 (`29 dic · 6:00 p. m.`):** salió 1 sola vez (`2026-12-29T23:01:27.882Z`, `12/12` entregas `ok: true`, `inFlightEpisodes: {}`). Actualizada prueba `launch2027CampaignV35_15.test.ts`.

### 29 de diciembre de 2026 — Botones `135deg` unificados (sin franja blanca 3D) y vidrio esmerilado real en `/admin` (`v35.25.0`)

- **Causa raíz de botones antiguos:** `client/src/components/ui/button.tsx` (variantes `default`/`gold` y `outline`/`glass`) y `client/src/components/FloatingScrollToTop.tsx` conservaban el viejo gradiente vertical `180deg` de 6 paradas con franja blanca (visible en `Exportar CSV` y todos los `<Button>`). Reemplazados por oro metálico diagonal `135deg` y vidrio esmerilado idénticos a `.btn-gold` / `.btn-gold-outline`.
- **Vidrio esmerilado real en submódulos Admin (`AdminMatches.tsx`, `AdminBolsaPilot.tsx`, `Group1MatchAudit.tsx`, `AdminProperties.tsx`, `AdminRequirements.tsx`, `AdminAgenda.tsx`, `Admin.tsx`):** elimina fondos opacos (`bg-gradient-to-b from-[#16161b]`, `bg-zinc-900`, `bg-[#09090c]`, `bg-[#0b0b0b]`, `bg-[#0c0c0c]`) para dejar ver el fondo animado `NetworkBackground` en las pestañas internas.
- **Diagnóstico alerta `1` en producción:** corresponde a `VCY-DM-5143` (Lia Janeth Rivas, `29 dic 2026 4:11 p. m.`), bloqueada en vitrina pública por Opción B al no tener plan pago activo (`status: blocked_contaminated`).

### 29 de diciembre de 2026 — Unificación visual total, vidrio esmerilado y botones móviles compactos (`v35.24.0`)

- **Base CSS y anti-botones gordos (`client/src/index.css`):** agrega `text-wrap: balance/pretty`, `.panel-card` en vidrio esmerilado (`rgba(10,10,15,0.78)` + `blur(14px)` / `8px` en móvil), `.vecy-modal-shell` para `<dialog>` nativos y `@media screen and (max-width: 639px)` compactando `.btn-gold`, `.btn-gold-outline`, `.btn-glass`, `.btn-electric` y `.btn-ficha-pdf`.
- **Bolsa, fichas, Admin y páginas restantes (35 archivos en `client/src/`):** adapta `BolsaJoinModal.tsx`, `BolsaCleanFichaView.tsx`, `BolsaPilot.tsx` (`PageHeroHeader` + pestañas `107×44px` en `360px`), `PropertyDetail.tsx`, `PropertyCard.tsx`, `UnbrandedFicha.tsx`, `Admin.tsx` y submódulos (`AdminMatches`, `AdminBolsaPilot`, `AdminAgenda`, `AdminProperties`, `AdminWhatsAppInbox`), `AgentDashboard.tsx`, `Agenda.tsx`, `GraciasScreen.jsx`, `AuthModal.jsx`, `Login.tsx` (fondos sólidos `rgb(13,13,16)` anti-rayas intactos), `FirmaMatch.tsx`, `StealthPropertyView.tsx`, `NotFound.tsx`, `AgentMicrosite.tsx`, `JanIAConsole.tsx`, `RequirementsMarketplace.tsx`, `NuestraHistoria.tsx`, `Contact.tsx`, `Services.tsx` (corrige `btn-gold-subtle` inexistente y CTA largo), `Properties.tsx` (`overflow-x-clip`), `SmartMatchSearchBar.tsx` (grid limpio en `360px`), `Home.tsx` (eyebrow simétrico), `UnifiedPublishModal.tsx`, `ShareModal.tsx`, `PropertyShareSheetModal.tsx`, `TaxCalculatorModal.tsx`, `Blog.tsx` y `CaseStudyCarousel.tsx`. Conserva intacta la etiqueta naranja `VENTA` y todos los `data-testid`.
- **Verificación real:** auditoría Puppeteer/Chromium (`0 px` overflow en `360/390/768/1440`, `canvas` activo en todas las rutas, `0` errores consola, `0` botones gordos de acción), `29/29` pruebas en 5 suites, `npm run check`, `npm run build` y `WOMPI_UI_REFS=0`.

### 29 de diciembre de 2026 — Superpoderes Croma Fase 2 (ACM real + UPRA + IGAC + Estrato CHIP + Metro + CTL) y Blindaje Anti-Loop/Anti-Silencio (`v35.23.0`)

- **Croma Fase 2 (`server/_core/cromaPublicDataService.ts`, caché 30d):** añade `queryCromaBogotaStratum`, `queryCromaMetroBogotaProximity`, `queryCromaMetroBogotaParcelsByChip`, `queryCromaUpraLandPrices`, `queryCromaIgacEconomicZones` y `queryCromaIgacRuralDistricts`.
- **ACM real y CTL (`server/_core/valuation.ts`, `server/_core/ctlTitleStudyService.ts`):** crea `executeEnrichedMarketValuationSurvey()` (preservando intacta la función sincrónica `executeMarketValuationSurvey`), calibrando con comparables reales activos de `properties` (`60 %` red viva VECY / `40 %` curva base) más respaldo verificado de Estrato CHIP, Metro Bogotá, UPRA rural e IGAC geoeconómico; enriquece el resumen de Estudio de Títulos CTL Bogotá con estrato y alerta de afectación predial Línea 1 del Metro.
- **Blindaje total Web, DM y Grupos (`dmHandler.ts`, `webToolsService.ts`, `webChatService.ts`, `consultingHandler.ts`, `circuloHandler.ts`, `promptRagService.ts`):** amplía `consultar_procesos_judiciales_y_catastro` con los nuevos modos, activa bypass directo de reportes ACM/Croma, agrega guardarraíl anti-loop (`calledToolSignatures`), `try/catch` por herramienta, paraguas anti-silencio en Chat Web y filtro anti-JSON crudo en Grupos 2 y 3. Probado en `janiaSuperpowersAndResilienceV35_23.test.ts`.

### 29 de diciembre de 2026 — Integración oficial Croma API (Capa 0 Colombia) + Rama Judicial, Supersociedades e IGAC (`v35.22.0`)

- **Capa 0 de fuentes públicas (`server/_core/cromaPublicDataService.ts`):** conecta `https://api.croma.run` (`Bearer CROMA_API_KEY`, nunca impresa, sin importar `agenda.ts`/`whatsapp-match.ts`) con caché persistente en PostgreSQL (`7d` identidad/RUES/IGAC, `72h` insolvencia, `24h` Rama Judicial), tope diario (`CROMA_DAILY_CALL_CAP`, default `50`) y degradación limpia ante `402`/`429`/`5xx`/timeout hacia el motor gratuito en Contabo.
- **Conexión en identidad, Agenda Pro y RUES (`identityVerificationService.ts`, `agenda.ts`, `ruesService.ts`):** ADRES (`full_name` + EPS), Procuraduría SIRI, Contraloría SIBOR real (con código de verificación), Policía Nacional (corrigiendo `executeIdentityVerification` para autocompletar nombre aunque PONAL retorne `full_name: null`), RUES MOTOR 1.5 (`related_parties` principal/suplente) y chequeo paralelo de insolvencia Supersociedades en `queryEmpresaOrNit`.
- **Nueva herramienta JanIA DM + Web (`dmHandler.ts`, `webToolsService.ts`, `promptRagService.ts`):** agrega `consultar_procesos_judiciales_y_catastro` (Rama Judicial por radicado/documento/nombre, Supersociedades Insolvencia e IGAC Folio con aviso honesto de no sustitución del CTL pago de SNR), bypass directo y guardarraíl anti-LID. Documentado en `.env.example` y probado en `cromaPublicDataServiceV35_22.test.ts`.

### 29 de diciembre de 2026 — Alertas MATCH Grupo 1 citando y replicando ficha propia + Verificación de identidad paralela sin desorden `TRM-...` (`v35.21.0`)

- **Alertas MATCH Grupo 1 (`group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`):** agrega `buildMemberListingSummaryLine()` para replicar en la tarjeta la ficha propia del miembro (`📌 *Sobre tu Demanda/Oferta (#D.../#O...)*`), persiste `waMessageId`/`messageSnippet` y busca el mensaje original en `whatsapp_inbox_messages` (`direction = 'inbound'`) para citarlo directamente (`resolveQuotedForGroup1MatchAlert` soporta `memberQuotedMsg` sin citar mensajes ajenos), y añade CTA discreta a `https://vecygroup.com/planes`.
- **Verificación de identidad y orden `TRM-...` (`asyncTaskQueueService.ts`, `dmHandler.ts`, `agenda.ts`, `identityVerificationService.ts`):** cortocircuita `enProcesoAsincrono: true` sin pasar por Gemini (`isAsyncJobAlreadySettled` + margen `1,5 s`), ejecuta ADRES/Procuraduría (`maxAttempts = 2`)/Contraloría/Policía (`timeout 65 s`) en paralelo (`Promise.allSettled`), reintenta 2Captcha (`50 s` × 2) y reporta honestamente *"Intermitencia temporal en los portales estatales"* en lugar de *"Documento no localizado"* ante fallos de red.

### 29 de diciembre de 2026 — Identidad real `publisherJid` en Grupo 1, `@lid ↔ PN`, saneamiento `#5103` (Patty) y despacho `#M16519` (`v35.20.0`)

- **Causa raíz corregida del `no_recipient` en el barrido `11:30 a. m.`:** en `advisors` `#188` (*Inm Zulma Sandoval*, `573128157999`) había quedado mezclado el LID real de **Patty** (`247463264915529`, celular `573202347401`), por lo que `#5103` quedó con teléfono ajeno no perteneciente al Grupo 1.
- **Blindaje (`group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`, `bolsaPilot.ts`):** `rememberGroup1Publication()` ahora persiste `publisherJid` y `publisherName` reales; `dispatchPendingGroup1MatchAlerts()` los prioriza y registra `skippedDetails` en log; `registerGroup1MatchAlertSender()` enriquece `participants` con `resolvePhoneForLid` / `resolveLidForPhone`; y se añade `bolsaPilot.adminDispatchPendingGroup1MatchAlerts`.

### 29 de diciembre de 2026 — Preparación del Episodio 2 (`6:00 p. m.`): multimedia real y copy explicativo de vigencia ≤ 15 días (`v35.19.0`)

- **Activos instalados (`client/public/assets/jania/lanzamiento-2027/`):** `dia02-dos-tiendas-15-dias.jpg` (optimizada a `1080×1080` JPEG progresivo) y `dia02-dos-tiendas-15-dias.mp4` (`5,9 MB`, añadida con `git add -f` por `.gitignore`).
- **Copy didáctico y encuesta en los 4 destinos (`launch2027CampaignService.ts`):** explica en lenguaje claro y paso a paso cómo operan las dos tiendas (`Ofertas` y `Demandas`), por qué solo se aceptan y mantienen publicaciones no mayores a **15 días** (evitar inmuebles ya vendidos/arrendados y búsquedas donde el cliente ya encontró), cómo se renuevan y la diferencia entre Plan Gratis y planes pagos (Opción B). Actualiza `launch2027CampaignV35_15.test.ts` y despliega bajo el triple candado anti-duplicados `v35.18.0`.

### 29 de diciembre de 2026 — Triple candado anti-duplicados concurrentes en campañas y barrido Grupo 1 (`v35.18.0`)

- **Causa raíz corregida del doble envío del Ep. 1 (`9:00 → 9:01 a. m.`):** el envío completo de 12 entregas (imagen + video `5,61 MB` + encuesta × 4 destinos) tardó `2m 08s` (`09:00:00 → 09:02:08 a. m.`) y `sentEpisodes["1"]` solo se guardaba al final, por lo que el failsafe minutero (`min >= 1`) lanzó una segunda ejecución paralela a las `09:01:00 a. m.`.
- **Blindaje multicapa (`launch2027CampaignService.ts`, `evolutionSeriesCampaignService.ts`, `group1CommunityService.ts`, `cronService.ts`):** candado sincrónico en memoria antes del primer `await`, reclamo `inFlightEpisodes` / `inFlightChapters` en PostgreSQL antes del primer envío (TTL 15 min, limpieza garantizada en `finally`), `group1SweepInFlight` en `dispatchPendingGroup1MatchAlerts()`, guarda `cronSchedulerInitialized` en `initCronScheduler()`, y holgura real en ventanas failsafe (`09:08–09:25`, `18:08–18:25` y `11:36–11:55`).
- **Verificación:** prueba de concurrencia real (`Promise.all` con `slowSender` de `40 ms` → exactamente `12` envíos, nunca `24`) en `launch2027CampaignV35_15.test.ts` y `evolutionSeriesCampaignV34_72.test.ts`.

### 29 de diciembre de 2026 — Reprogramación del barrido de alertas MATCH del Grupo 1 a las `11:30 a. m.` (`v35.17.0`)

- Cambia el cron diario `dispatchPendingGroup1MatchAlerts()` en `server/_core/cronService.ts` de `0 8 * * *` a `30 11 * * *` (`11:30 a. m.` hora Bogotá) y su failsafe a `11:31–11:50` (actualizando también el mensaje nocturno en `whatsapp-match.ts` y la aserción en `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`), dando 2 h 30 min después del Ep. 1 de las `9:00 a. m.` para acumular nuevas publicaciones y anunciarlas etiquetando a sus autores.

### 29 de diciembre de 2026 — Guardas multi-barrio, fin de rebote `in_progress` en Grupo 1, extracción limpia y barrido `8:00 a. m.` (`v35.16.0`)

- **Guardas geográficas multi-barrio (`server/_core/matching.ts`):** `1.44` (*Santa Bárbara* vs *Virrey / Rincón del Chicó*) y `1.46` (*Chicó Navarra* vs *Chicó Tradicional*) ahora bloquean solo cuando la demanda pide **exclusivamente** uno de los dos sectores; si la demanda incluye ambos (ej. `#5103` y `#5079`), aprueba la oferta compatible (rescatando `#5103 ↔ #8188` con `94,99 %`).
- **Desambiguación de tipos, emojis y `Cantagallo` (`matching.ts`, `parsers.ts`):** evita guardar apartamentos reales como `warehouse` (`#8569`), `building` (`#8415`) o `loft` (`#8223`); rescata habitaciones expresadas con emojis de cama repetidos (`5🛌🛌🛌habitaciones → 3`); y amplía `SECTORES_BOGOTA` evitando que `"Cantagallo"` junto a `"Colina Campestre / Cantalejo"` (`#4910`) se clasifique fuera de Bogotá.
- **Fin del rebote `in_progress` de 20 s (`matching.ts`, `propertiesHandler.ts`):** agrega `returnExistingOnDebounce: true` con `loadPersistedMatchesForProperty` / `loadPersistedMatchesForRequirement` para que las publicaciones enviadas primero a un grupo externo y enseguida al Grupo 1 recuperen sus MATCHes `>= 85 %` y disparen la alerta `@autor`.
- **Silencio nocturno y barrido diario `8:00 a. m.` (`group1CommunityService.ts`, `whatsapp-match.ts`, `cronService.ts`):** añade `isQuietNightHourForGroup1Alerts()` (`22:30–05:00` hora Bogotá) reteniendo alertas de madrugada sin marcarlas como enviadas, y registra `dispatchPendingGroup1MatchAlerts()` en cron diario `0 8 * * *` + failsafe `08:01–08:20` para enviar únicamente cruces `>= 85 %` que involucren al Grupo 1 (cero `Externo ↔ Externo`).

### 28 de diciembre de 2026 — Campaña Lanzamiento VECY 2027 (`9:00 a. m.` y `6:00 p. m.` + Especial 31 Dic), pausa de avisos rutinarios y panel en «Portero IA y Bolsa» (`v35.15.0`)

- **Nuevo motor programado (`server/_core/jania/launch2027CampaignService.ts`):** gestiona los 8 episodios del lanzamiento (29 dic 2026 → 1 ene 2027, incluyendo el **Especial Fin de Año del 31 dic a las 6:00 p. m.**) con persistencia idempotente en `pendingSessions` (`vecy_launch_2027_campaign_v1`), validación real de multimedia en disco (`media_pending_upload` si aún falta subir imagen/video), y envío de imagen + video + encuesta al Canal Oficial (sin `@todos`) y Grupos 1, 2 y 3 (con `@todos`).
- **Crons y pausa automática de rutinarios (`server/_core/cronService.ts`):** agrega crons diarios `0 9 * * *` (`9:00 a. m.`) y `0 18 * * *` (`6:00 p. m.`) + failsafe minutero en `America/Bogota`, y actualiza `getEvolutionRoutinePauseStatus()` para pausar automáticamente Tips `8:45 a. m.`, Encuestas `6:30 p. m.` y Servicios `6:30 p. m.` desde el `2026-12-29` mientras la campaña esté activa.
- **Panel Admin y API (`server/routers/bolsaPilot.ts`, `client/src/components/admin/AdminBolsaPilot.tsx`):** expone `adminGetLaunch2027Status`, `adminSetLaunch2027Enabled` y `adminDispatchLaunch2027Episode`; agrega sección destacada en **Portero IA y Bolsa** con miniaturas, insignia **`ESPECIAL 31 DIC`**, estado multimedia real, modal `<dialog>` nativo con imagen/video grande, textos completos (Canal, Grupos y Redes/Propietarios) con botón **Copiar**, encuesta/gancho y seguro anti-envío vacío.

### 28 de diciembre de 2026 — Opción B vitrina solo planes pagos, copy Barra Mágica + borrador post-login, compresión de logo, archivo de bitácoras y campaña 7 días (`v35.14.0`)

- **Opción B de visibilidad pública (`server/_core/publicVisibilityPolicy.ts`, `server/_core/planEntitlements.ts`, `client/src/pages/Planes.tsx`):** `PUBLIC_STORE_ELIGIBLE_PLAN_CODES` pasa a incluir exactamente los 3 planes pagos (`agente_pro`, `inmobiliaria_growth`, `elite_ia`), dejando fuera `free` (que opera en el motor privado de MATCH / Grupo Oficial con `autoRepublishStore: false`) y manteniendo fuera siempre los grupos externos. Textos de `DEFAULT_PLAN_CATALOG` y `Planes.tsx` alineados en español claro (`WOMPI_UI_REFS=0`).
- **Barra Mágica diferenciada y borrador post-login (`SmartMatchSearchBar.tsx`, `Properties.tsx`, `RequirementsMarketplace.tsx`):** elimina cualquier redacción ambigua (`"pega un WhatsApp"`), diferencia con claridad a compradores/propietarios vs. colegas inmobiliarios (*"esa misma publicación de tus grupos de WhatsApp"*), y guarda `vecy_smart_match_pending_publish` (TTL 30 min) en `localStorage` para reabrir y precargar el modal automáticamente tras iniciar sesión o registrarse.
- **Optimización visual y activos Día 1:** `logo-vecy.png` `3.552,6 KB → 38,0 KB (-98,9 %)`, `jania_perfil.png` y `assets/jania_perfil.png` `813,2 KB → 234,3 KB (-71,2 %)`, `portada-metadatos.jpg`/`.jpeg` `2.260,9 KB → 176,2 KB (-92,2 %)`; guardados `dia01-barra-magica.jpg` (`1080×1080`, `226,2 KB`) y `dia01-barra-magica.mp4` (`5,98 MB`) en `client/public/assets/jania/lanzamiento-2027/`.
- **Mantenimiento de bitácoras y Campaña 7 Días:** archivado el histórico anterior a `v34.94.0` de las 4 bitácoras en `VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/` (`0 %` pérdida de historia, conservando hitos `v33.13.0` y `v33.14.0` en el dossier) y creado `VECY_CORE_PROYECTO/documentos_maestros/CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md`.

### 28 de diciembre de 2026 — Fix extracción de precio vs `m²` y señal `Precio de oportunidad` en Barra Mágica (`v35.13.0`)

- **`shared/smartStoreMatch.ts` + `server/__tests__/smartStoreMatchV35_12.test.ts`:** detectado en la prueba real contra `https://vecygroup.com/demandas` tras desplegar `v35.12.0`. En `buildDeterministicCriteriaFromText()` se aplica `priceSafeText` (quita cifras con `m²`/`m2`/`mts`/`metros` antes de leer precios para evitar confundir `"en venta ... 95 m²"` con `\$95.000.000`), y en `normalizeAiParsedToCriteria()` se separa `userSourceText` del texto `ai.description` redactado por Gemini, priorizando `aiPriceMax` (`550000000`) cuando no hay rango explícito y evaluando `hasOpportunityPriceSignal()` únicamente sobre `userSourceText` para evitar falsos positivos de `Precio de oportunidad`.

### 28 de diciembre de 2026 — Rediseño UX/UI unificado, simetría 2:1 y Barra Mágica de MATCH con JanIA (`v35.12.0`)

- **Identidad visual unificada y móvil 100 % limpio (`NetworkBackground.tsx`, `Footer.tsx`, `index.css`, `PropertyCard.tsx`, `PropertyTypeIcon.tsx`, `Home.tsx`, `Navbar.tsx`, `ScrollReveal.tsx`, `PageHeroHeader.tsx`):** fondo animado fijo con pulso sutil `MATCH` cubierto al final por `Footer` negro opaco; tarjetas vidrio esmerilado; 13 íconos SVG arquitectónicos por tipo de inmueble con portada `Fotos pendientes` (conservando intacta la etiqueta naranja `VENTA`); botón único `EMPIEZA GRATIS YA` en Home; menú `MÁS ▾` React controlado (sin bug de opacidad de `popover`); `BOLSA` → `/red-colaboracion` y `TABLERO BOLSA (FICHAS)` → `/bolsa`; `ScrollReveal.tsx` restaurado bajo `prefers-reduced-motion` sin desbordamientos laterales; y `PageHeroHeader.tsx` con simetría matemática exacta 2:1 (`Audiowide`, doble rayita centrada, `Δ = 0 px`, `1/1` líneas) en las 7 páginas principales y 4 secundarias (`0 px` overflow en `360–1920 px`).
- **Planes claros y pagos privados (`planEntitlements.ts`, `Planes.tsx`, `AgentDashboard.tsx`, `BolsaPilot.tsx`):** nombres y beneficios en español sencillo sin jerga ni `"Wompi"` (`WOMPI_UI_REFS=0`), micro-acento verde esmeralda semántico (*Gratis / Cupos libres / Ganancias en Bolsa*), eliminada píldora redundante en `/planes` y reubicado `Historial reciente de pagos` en la pestaña privada **Mi Plan y Pagos** (`?tab=billing`).
- **Barra Mágica de MATCH con JanIA (`shared/smartStoreMatch.ts`, `SmartMatchSearchBar.tsx`, `Properties.tsx`, `RequirementsMarketplace.tsx`, `UnifiedPublishModal.tsx`):** un solo cuadro inteligente en `/ofertas` (texto o captura de requerimiento → inmuebles con `% MATCH`) y `/demandas` (texto, enlace web o PDF/flyer de inmueble → compradores con `% MATCH`), aplicando negocio incompatible `0%`, corredor `90–100%` + excepción `Ganga`, área `+30%`/sin techo, habitaciones exactas y `"No primer piso"`, con precarga 1-clic al publicar (`initialPrefillText`).
- **Pruebas:** `12` suites / **`102/102`** pruebas en verde (incluyendo `smartStoreMatchV35_12.test.ts` **5/5**), `npm run check` (`0` errores) y `WOMPI_UI_REFS=0`.

### 28 de diciembre de 2026 — Blindaje anti-publicidad en Grupo 3 y grupos oficiales (`v35.11.0`)

- **`server/_core/jania/groupModerationService.ts`, `heuristics.ts`, `whatsapp-match.ts`:** conecta `esMensajeSpamOBasura` y patrones de autopromoción de marketing/campañas/algoritmo/manejo de redes (incluyendo el LID `6206244520102@lid` de Carolina Rodríguez) como compuerta obligatoria antes del chat y stickers en Grupos 1, 2 y 3 (incluyendo flyers/imágenes con visión). Preserva preguntas legítimas a JanIA y comunicados del fundador.
- **Pruebas:** `server/__tests__/group3PromoModerationFix.test.ts` (**4/4**).

### 23 de diciembre de 2026 — Fluidez 60 fps con delta-time y puntos fugaces activos en `NetworkBackground` (`v35.10.0`)

- **`client/src/components/NetworkBackground.tsx`:** elimina el cap de 30/18 fps en escritorio (`FRAME_INTERVAL = isMobile ? 24 : 0`), incorpora delta-time (`dt`) para velocidad constante en 60 Hz / 120 Hz / móviles, reactiva siempre los puntos fugaces (`sparks` con 3 iniciales, estela larga luminosa sin `shadowBlur` y `bursts` radiales al llegar), recupera el doble anillo interactivo del cursor y cachea gradientes de fondo/viñeta.

### 23 de diciembre de 2026 — Animación de red viva, sitio gratis elegante y vista previa de 4 plantillas + Agente IA libre (`v35.09.0`)

- **`client/src/components/NetworkBackground.tsx`:** elimina `contentVisibility: 'auto'`/`containIntrinsicSize` (causa de congelamiento en Brave/Chromium), reemplaza el bloqueo por `prefers-reduced-motion` por modo suave (`FRAME_INTERVAL = 55`, `speedScale = 0.45`) y usa `IntersectionObserver` (`threshold: 0, rootMargin: '120px'`) para pausar únicamente fuera de pantalla.
- **`server/routers/agent.ts` + `client/src/pages/AgentMicrosite.tsx`:** sustituye el azul oscuro ilegible `#0f4c81` por `#d4af37` / `#0b0b0e` (AAA > 9:1), aplica contraste automático (`pickReadableTextColor` + `heroAccentColor`), diferencia las 4 plantillas (`vecy-executive`, `vecy-editorial`, `vecy-minimal`, `vecy-crystal`), hace cumplir el plan gratis en servidor (`isFreeStandardSite: true`, diseño estándar limpio sin Agente IA activo cuando `aiAgentMessagesMonthly <= 0`) y soporta `contactOnly: true` para guardar solo datos de contacto en Semilla Gratis.
- **`client/src/pages/AgentDashboard.tsx`:** añade accesos directos arriba (`Personalizar Sitio (4 Plantillas)` y `Configurar Agente IA`), galería visual de las 4 plantillas con **Vista Previa en Vivo**, campo principal de **nombre 100 % libre** para el Agente IA con **Vista Previa del Chat** y **Modo Vista Previa Interactiva** para usuarios de Vecy Semilla (Gratis) con CTA a `/planes`.

### 23 de diciembre de 2026 — Integración auditada de rangos de demanda y privacidad de consultas en grupos/predial (`v35.08.0`)

- **Rangos exactos de demanda (`colombianRealEstateParser.ts`, `demandParserService.ts`, `matching.ts`, `AdminMatches.tsx`, `propertiesHandler.ts`, `parsers.ts`):** conserva límites mínimos y máximos de área y presupuesto en arriendos (ej. 80–150 m² y \$5–\$10M) en captura, guardado, Match Rápido y Mesa (`listingEvidenceAndMatch.test.ts` **29/29**, `stage1BehaviorIsolationV34_68.test.ts` **22/22**).
- **Privacidad de consultas con 3 correcciones de auditoría (`whatsapp-match.ts`, `consultationHandoff.ts`, `predialService.ts`, `consultingHandler.ts`, `circuloHandler.ts`, `dmHandler.ts`, `webChatService.ts`):**
  1. `processGroupBuffer()` ejecuta `getGroupConsultationRedirect()` **solo** en Grupos 2 y 3 (`isConsultationGroup`), protegiendo ofertas/demandas de Grupo 1 y grupos externos que mencionen matrícula, CHIP, NIT o predial; y la guarda de salida solo intercepta respuestas con identificadores si la entrada también traía uno.
  2. Excluye simulaciones financieras/hipotecarias/leasing/Cap Rate/pre-liquidaciones sin identificadores privados (`(?<!pre-)(?<!pre)\bliquid\w*`), restaurando `Suite 201` (**5/5**).
  3. Preserva en el fallback DM de `predialService.ts` las pistas útiles (NIT sin dígito verificador, titular/leasing/fiducia y mensaje oficial SDH) junto a `buildEduardoHandoff("unverified-predial")` **sin** exponer el número de documento.
- **Pruebas:** **82/82** en 7 suites dirigidas + **17/17** focalizadas en `regression.test.ts` (`Suite 201`, `Suite 203` y Predial), `npm run check`, `npm run build` y `WOMPI_UI_REFS=0`.

### 23 de diciembre de 2026 — Corrección visual Login/Registro (rayas en contraseña + autofill oscuro), fluidez GPU y llaves Wompi Producción en Contabo (`v35.07.0`)

- **`client/src/pages/Login.tsx`:** elimina doble `backdrop-filter` (`panel-card` + `backdrop-blur-md`) sobre inputs semitransparentes; usa fondo sólido opaco (`bg-[#09090b]` y `bg-[#0d0d10]`), `htmlFor`/`id`/`name` estables, `autoComplete` (`name`, `tel`, `username`, `current-password`, `new-password`), `enterKeyHint`, `pointer-events-none z-20` en íconos y botón táctil `aria-label` para mostrar/ocultar contraseña.
- **`client/src/index.css`:** añade `color-scheme: dark`, regla global `:is(:autofill, :-webkit-autofill)` sin destello claro ni rayas (`inset` opaco `#0d0d10`), `transition` específicas en vez de `transition: all`, blur reducido en móviles (`@media (max-width: 768px), (hover: none)`) y limpia el duplicado de `dialog:modal`/`::backdrop`.
- **`client/src/components/NetworkBackground.tsx`:** respeta `prefers-reduced-motion`, reduce densidad/DPR y capa a ~25 fps en móvil / ~30 fps en escritorio, elimina `ctx.shadowBlur` en loop, pre-calcula ventanas de edificios y pausa automáticamente fuera de pantalla (`contentvisibilityautostatechange` + fallback `IntersectionObserver`).
- **Wompi Producción (Contabo `.env`):** sincronizadas de forma segura las 5 variables (`WOMPI_PUBLIC_KEY`, `WOMPI_PRIVATE_KEY`, `WOMPI_EVENTS_SECRET`, `WOMPI_INTEGRITY_SECRET`, `WOMPI_SANDBOX=false`) con `chmod 600` y reinicio `pm2 restart jania-server --update-env` (cero secretos impresos).

### 23 de diciembre de 2026 — Fase 4 (Parte A): Activación Wompi completa, retorno instantáneo, diagnóstico seguro y 0 marcas en botones (`v35.06.0`)

- **`server/_core/wompiBillingService.ts` + `server/routers/billing.ts`:** añade `getWompiGatewayConfigStatus()` (auto-detección `production`/`sandbox`, validación de consistencia de prefijos y `webhookUrl`, cero exposición de secretos), `applyVerifiedWompiTransactionStatus()` compartido e idempotente entre webhook y retorno, `verifyWompiTransactionAndReconcile()` (`billing.verifyReturnPayment`) y `billing.gatewayHealth` (`adminProcedure`).
- **`client/src/pages/Planes.tsx`:** reconciliación automática al volver del checkout (`?payment_ref=...&id=...` o `?addon_ref=...`), banner verde/ámbar/rojo claro e **Historial reciente de pagos**, manteniendo **0** menciones a `"Wompi"` en `client/src/` (`WOMPI_UI_REFS=0`).
- **Prueba:** `server/__tests__/phase4WompiReturnAndCertificationV35_06.test.ts`.

### 22 de diciembre de 2026 — Corrección urgente de sombra de ruta `/:handle` sobre `/agenda`, `/planes`, `/bolsa`, `/historia` y `/jania` (`v35.05.0`)

- **Causa raíz (`client/src/App.tsx`):** `<Route path={"/:handle"}>` (introducida en Fase 2 para `/@tu-marca`) quedó antes de las rutas estáticas de 1 segmento en `<Switch>`, por lo que `wouter` interceptaba `/agenda` (y `/agendar`, `/bolsa`, `/planes`, `/historia`, `/jania`, `/red-colaboracion`, `/terminos*`, `/politica*`, `/404`) devolviendo 404.
- **Solución:** se movió `<Route path={"/:handle"}>` al final del `<Switch>` (después de `/404` y antes del fallback `<Route component={NotFound} />`) y se agregó prueba de regresión anti-sombra en `phase2BrandingAiAgentAndAgendaLey1581V35_03.test.ts`.

### 22 de diciembre de 2026 — Fase 3 Bolsa de Activos Colaborativa `40/10/10/40`, tope atómico 7, Scoring Engine y Ley 527 (`v35.04.0`)

- **Migración `0024_phase3_bolsa_promoters_scoring_ley527.sql` + `drizzle/schema.ts`:** crea `bolsa_property_promoters` (tope atómico de 7 promotores por inmueble, `UNIQUE(property_id, promoter_user_id)`, `ref_code` único `VP-...`, trazabilidad Ley 527) y `bolsa_scoring_events` (deduplicación antifraude `dedup_key` único) con RLS compatible PostgreSQL 17.11/Supabase; añade `properties.bolsa_enabled`, `solicitudes.bolsa_ref_code` y `solicitudes.bolsa_promoter_user_id`.
- **Reglas y motor (`shared/bolsaAgreement.ts`, `server/_core/bolsaPromoterService.ts`):** `calculateBolsaLiquidation()` (`40/20/40` directo vs `40/10/10/40` con bolsa y acumulación `40% + cuota 10%` si el promotor trae al comprador), `joinPropertyBolsaAtomic()` (`pg_advisory_xact_lock`, bloquea al 8.º promotor con `CONFLICT`, valida cuota del plan y Ley 527), `recordBolsaScoringEvent()` (`+1` clic, `+3` lectura, `+10` visita, anti-bots y anti-autoclic) y `toggleOwnPropertyBolsaEnabled()`.
- **Routers y UI (`properties.ts`, `affiliates.ts`, `agenda.ts`, `bolsaPilot.ts`, `BolsaJoinModal.tsx`, `PropertyCard.tsx`, `Properties.tsx`, `PropertyDetail.tsx`, `Agenda.tsx`, `AgendaForm.jsx`, `BolsaPilot.tsx`, `AgentDashboard.tsx`):** modal `<dialog>` nativo con aceptación Ley 527, botón `Promocionar y ganar puntos` y cupos `X de 7`, protección estricta del captador en `?ref=VP-...`, atribución automática de citas y tablero transparente con simulador `40/10/10/40`.

### 22 de diciembre de 2026 — Fase 2 Identidad Propia, Portada/OG, Agente IA y Vecy Agenda Pro Ley 1581 (`v35.03.0`)

- **Migración `0023_phase2_branding_ai_agent_agenda_ley1581.sql` + `drizzle/schema.ts`:** añade trazabilidad Ley 1581/527 (`consent_accepted_at`, `consent_ip`, `consent_user_agent`, `consent_text_version`, `verification_status`, `verification_sources`) en `solicitudes`, `cover_image_url` en `properties`/`requirements` y `biography`/`social_links`/`availability_schedule` en `agencies`.
- **Portada, optimización y Open Graph (`index.ts`, `ogMetaService.ts`, `properties.ts`, `UnifiedPublishModal.tsx`, `imageOptimizer.ts`):** `property_photo`, `brand_logo` y `agent_avatar` se sirven públicamente desde `/uploads/<filename>` (EXIF limpio), `ogMetaService.ts` prioriza `coverImageUrl` y reconoce `/@:slug` y `/inmobiliaria/:slug`.
- **Sitio propio y Agente IA (`App.tsx`, `AgentMicrosite.tsx`, `AgentDashboard.tsx`, `AgentProToolsWidget.tsx`, `brandContrast.ts`, `aiAvatarGeneratorService.ts`, `aiWidgetRateLimiter.ts`, `privateJaniaService.ts`, `agent.ts`):** rutas limpias `/@tu-marca` e `/inmobiliaria/tu-marca`, contraste WCAG en vivo, biografía/redes, avatar PNG circular gratis o IA por cuota, aislamiento de inventario en widget web, límite anti-bots (`20 msgs / 10 min`) y derivación a WhatsApp humano.
- **Vecy Agenda Pro (`agenda.ts`, `AgendaForm.jsx`, `legalConsent.ts`):** exige consentimiento expreso Ley 1581/527 antes de consultar documentos y al crear cita (sin `?? true` silencioso), tolera caídas estatales (`pending_validation` + enlaces oficiales + `retryIdentityVerification`).

### 22 de diciembre de 2026 — Fase 1 Cimientos SaaS: `plan_entitlements`, recargas, botones limpios, WhatsApp OTP, alertas multicanal y `#16469` (`v35.02.0`)

- **Migración `0022_phase1_plan_entitlements_addons_whatsapp_alerts.sql` + `drizzle/schema.ts`:** crea `plan_entitlements` (topes finitos exactos de Sección 7, cero `-1`), `plan_addons`, `user_addon_credits` y `whatsapp_verification_otps` con RLS compatible PostgreSQL 17.11/Supabase; extiende `users`, `usage_quotas`, `user_subscriptions` y `payment_transactions`.
- **Billing/Wompi (`planEntitlements.ts`, `wompiBillingService.ts`, `billing.ts`, `cronService.ts`, `Planes.tsx`):** cuotas en servidor con recargas en un clic (`+1.000 msgs $24.900`, `+50 verif. $29.900`, `+1 asesor $19.900/mes`), periodo de gracia de 3 días ante cobro fallido, recordatorio de renovación y downgrade limpio a `free` sin borrar datos. **0** menciones a `"Wompi"` en `client/src/` (CTAs limpios + nota de PSE/Tarjetas/Nequi debajo).
- **RBAC, WhatsApp OTP y Alertas (`rbac.ts`, `trpc.ts`, `whatsappLinkService.ts`, `matchMultichannelAlertService.ts`, `notification.ts`, `propertiesHandler.ts`, `Login.tsx`, `AgentDashboard.tsx`, `WhatsappAlertsPanel.tsx`):** roles `USER / AGENT / AGENCY_ADMIN / SUPERADMIN`, recuperación de contraseña, vinculación E.164 con OTP por JanIA, asociación automática en Grupo Oficial + DM al panel, alertas multicanal seguras (`>= 85 %`, cero fugas de origen/contacto contraparte).
- **Prefiltro `#16469` (`nightlyRematch.ts`):** tolera `3Alcobas` sin espacio en `rawText` cuando difiere de columna BD.

### 22 de diciembre de 2026 — Paridad 1:1 estricta en filtro anti-anuncios huecos de matching (`v35.01.0`)

- **Cierre de discrepancia `#16511` (`server/_core/matching.ts`, `server/jobs/nightlyRematch.ts`):** `isHollowListing()` acepta `{ strictForMatching?: boolean }` y limpia `__is_sub_message__` antes de contar palabras. En matching (`explicarMatch`, `findMatchesForProperty`, `findMatchesForRequirement`, `nightlyRematch.ts`) exige `technicalSignals >= 2` dentro de `rawText` cuando tiene `< 15` palabras sin URL (idéntico a `AdminMatches.tsx`, sin confiar en columnas BD contaminadas), preservando intacto el rescate en ingesta (`propertiesHandler.ts` y `regression.test.ts:116`).

### 22 de diciembre de 2026 — Paridad exacta BD↔Mesa, botones sin doble conteo y JanIA Maestra de Publicación (`v35.00.0`)

- **Salto doctrinal `.99` → `.00` (`v34.99` → `v35.00`).**
- **Paridad exacta sistema ↔ pantalla (`shared/colombianRealEstateParser.ts`, `shared/matchRequiredFeatures.ts`, `server/_core/matching.ts`, `server/jobs/nightlyRematch.ts`, `client/src/components/admin/AdminMatches.tsx`):**
  - `readPublishedMatchPrice`: reconoce `PV: $850 MM` (rescata `#16500`), tolera `maaximo` y lee presupuestos cortos de arriendo (`"Presupuesto maaximo 10 con adm incluida"` → `$10.000.000`).
  - `isPhoneNumberLikePrice` compartido en servidor y Mesa: rechaza prefijos celulares truncados (`315835000` de `315 835 7229`).
  - `terraza comunal` no satisface demandas que exigen `TERRAZA SÍ O SÍ!` salvo que pidan terraza comunal.
  - Desambiguación defensiva `land` → `apartment` (servidor y Mesa) para apartamentos mal guardados como lotes (`#16509`/`#16510`); corrección de demandas etiquetadas como `venta` que solo hablan de `con adm incluida`/`canon` (`#4959`); y bloqueo simétrico cuando se exige `administración incluida` sin tope confirmado.
  - `resolveMatchBusinessBucket()` clasifica cada pareja en un único botón comercial según la búsqueda de la Demanda (`Compraventa + Arriendo + Permuta + Opción + 50/50 === Total Vigentes`).
  - `nightlyRematch.ts` usa `CHUNK_SIZE = 5` (pausa `40 ms` para no cortar Baileys), endurece el filtro contra anuncios huecos (`< 12` palabras y `< 2` datos) y purga cualquier cruce huérfano fuera de `seenPairs`. `MATCH_POLICY_VERSION = "VRIF-2.2-parity-clean-buckets"`.
- **JanIA Maestra de Publicación (`server/_core/jania/listingPublishingGuide.ts`, `base.md`, `VECY_SOPORTE_LEGAL_TRIBUTARIO_Y_AVALUOS.md`, `propertiesHandler.ts`, `webChatService.ts`, `listingClarification.ts`, `founderKnowledgeService.ts`):** enseña con cercanía y brevedad los 6 hábitos claros para multiplicar matches reales (negocio/tipo arriba, barrio exacto, precio/ganga, administración incluida/aparte en arriendo, obligatorio vs deseable y teléfono en línea aparte), respetando el silencio en grupos externos.

### 22 de diciembre de 2026 — Optimización `O(1)` de `nightlyRematch.ts` (ventana 15d SQL + eliminación de 1,48M `DELETE` redundantes) (`v34.99.0`)

- `server/jobs/nightlyRematch.ts`: filtra `requirements` y `properties` en SQL por la ventana vigente de 15 días (`7.498` → `~1.111` propiedades), precarga `propertyMatches` en un `Map` (`existingMatchesMap`), reemplaza los `DELETE` secuenciales dentro del bucle por `deleteExistingMatchIfPresent()` y usa el mapa para upserts `O(1)` (con `CHUNK_SIZE = 25` y pausa no bloqueante de `50 ms`, cero alertas WhatsApp). Reduce el recálculo silencioso de ~25 minutos a segundos.

### 22 de diciembre de 2026 — Corredor `90–100 %`, excepción `Ganga` sin límite, área `+30 %`/sin techo, `No primer piso`, `U+2060` y desglose Arriendo+Admin (`v34.98.0`)

- **Decisiones confirmadas por Eduardo:**
  - **Precio (`shared/colombianRealEstateParser.ts`, `server/_core/matching.ts`, `client/src/components/admin/AdminMatches.tsx`):** Vuelve el corredor general **`90–100 %`** del presupuesto máximo (respetando rangos mínimos explícitos). Se activa la excepción controlada **`hasOpportunityPriceSignal()`** (`ganga`, `precio de oportunidad`, `oferta especial`, `súper oferta`, `remate`, `liquidación`, `por debajo del avalúo`, `venta urgente`, `precio rebajado`, descartando usos conversacionales) **sin límite porcentual hacia abajo** cuando no hay mínimo explícito (nunca supera el `100 %` y exige cumplir el resto de filtros duros), etiquetando `🔥 Precio de oportunidad` en la Mesa y el motor. La columna **`BUSCADO (DEMANDA)`** muestra únicamente el presupuesto real declarado por el cliente (eliminando el rango calculado `$855M – $900M`).
  - **Área (`getMatchAreaBounds`, `checkMatchArea`):** Rangos/techos explícitos se respetan literal al `100 %`. Con cifra única / `"mínimo X m²"`, `0 %` por debajo del mínimo, hasta **`+30 %`** cuando hay presupuesto máximo definido y **sin techo** cuando el presupuesto es abierto. Guardia anti-confusión `$700M` → `700 m²` cuando no existe mención real de área. En la Mesa muestra `≥ X m²`.
- **Visión agudizada y correcciones de producción:**
  - **`"No primer piso"` (`excludesFirstFloor`, `excludesLastFloor`, `readMatchFloor`):** Corrige el falso positivo de `#M16462` (`req #4761`) donde se leía `"primer piso"` dentro de `"no primer piso"` y el bloqueo roto en `matching.ts`. Ahora bloquea `Piso 1` (`0 %` / `missing`) y marca `Piso 2+` en verde (`Coincide` — `No primer piso (≥ Piso 2)`).
  - **`parseAdminFee` y caracteres invisibles WhatsApp (`stripInvisibleWhatsAppChars`):** Evita cruzar saltos de línea entre `*Valor $875.000.000*` y `Administración $580.000` (corrige 35 ofertas afectadas en 15d), valida cuotas `10.000–30.000.000`, limpia `U+2060` en precios/textos (318 fichas) y añade `formatRentAdminBreakdown()` para desglosar arriendos con administración incluida (`$7.000.000 total (canon $5.700.000 + admin $1.300.000 incluida)`).
  - **`MATCH_POLICY_VERSION = "VRIF-2.1-90-bargain-area30-floor-admin"`** y **`nightlyRematch.ts`:** Persiste `matchExplanation` + `ipc`, actualiza cuando cambia `engineVersion` y protege los prefiltros contra `areaMin` corrupto y rangos de habitaciones (conservando `0` alertas WhatsApp).

### 22 de diciembre de 2026 — Continuación del informe de Codex, privacidad Externo↔Externo y desambiguación `building`→`apartment` (`v34.97.0`)

- **Cierre de suite completa y consolidación de `v34.96.0` + `v34.97.0`:** Se actualizaron las 2 pruebas obsoletas de emojis (`paso5PrivateJaniaAndLegalSuite.test.ts` y `regression.test.ts` `Suite v33.49`) a la leyenda vigente de 6 reacciones (`🏷️`, `🗝️`, `🔀`, `🔎`, `📋`, `🔁`) y se corrigieron los 4 hallazgos pendientes del informe/capturas de Codex más 2 anomalías empíricas sobre la base de 15 días.
- **Alertas Grupo 1 (`group1CommunityService.ts`):** Un cruce **Externo ↔ Externo** queda guardado en la Mesa (`80–100 %`) pero jamás emite alerta en Grupo 1 aunque uno de los autores también sea miembro; se exige que al menos una de las dos fichas tenga publicación efectiva en Grupo 1 dentro de los últimos 15 días.
- **Finanzas y reacciones (`propertiesHandler.ts`, `colombianRealEstateParser.ts`, `matching.ts`, `listingReactions.ts`):** En ofertas duales `venta_o_arriendo`, `ARRIENDO: 7 MILLONES (incluida admon)` conserva `$7.000.000` como canon total sin restar la administración informativa; `readPublishedMatchPrice(..., "budget")` reconoce `"Hasta $2.500M"` / `"Máximo $900 millones"` sin la palabra `"presupuesto"` y descarta celulares/montos `> $50.000M` en `budgetMax`; y `getCapturedListingReaction()` etiqueta ofertas/demandas duales `venta_o_arriendo` con `🏷️`/`🔎` (reservando `🗝️`/`📋` para arriendo puro y `🔀`/`🔁` para permuta).
- **ADRES (`adresProviderAdapter.ts`, `identityVerificationService.ts`):** `/\bactiv[oa]\b/i` evita elegir afiliaciones `INACTIVO`/`INACTIVA`; cuando ADRES queda sin confirmar, `formatCompactIdentityVerificationReport()` muestra el mensaje claro con enlace oficial (`https://www.adres.gov.co/consulte-su-eps`), preservando `cleanAdresErrorMessage()`.
- **Paridad y rendimiento (`matching.ts`, `AdminMatches.tsx`, `geography.ts`):** Desambiguación defensiva `building` → `apartment` (tanto en servidor como en Mesa) para apartamentos de Qrador/Wasi mal etiquetados en BD sin afectar edificios completos reales; regex geográficas precompiladas a nivel de módulo en `deducirLocalidadesDesdeTexto()`. Validado con `codexContinuationFixesV34_97.test.ts` (**5/5**), `npm run check` y `npm run build`. **Sin recálculo masivo en producción** hasta autorización explícita de Eduardo.

### 22 de diciembre de 2026 — Terminología de las respuestas de JanIA (`v34.96.0`)

- Se simplifica la presentación de JanIA en la respuesta de protección de datos personales. Los mensajes privados de WhatsApp y el chat web usan una sola denominación por idea y conservan la marca VECY BIENES RAÍCES.
- La vigencia se conserva en 15 días. La afinidad exigida para registrar y mostrar MATCH parte de 80 % y el precio debe quedar entre el 95 % y el 100 % del presupuesto. La tabla y el motor usan la misma lectura de piso mínimo. El informe de Antigravity recoge la comparación de respaldos y el alcance de la corrección.

### 22 de diciembre de 2026 — Memoria vigente de JanIA (`v34.95.0`)

- La carga de la memoria actualiza también la leyenda de inventario guardada en instalaciones anteriores. Queda una enseñanza activa sobre el cotejo obligatorio y las preferencias que Eduardo confirmó.

### 22 de diciembre de 2026 — Requisitos indispensables y reacciones de registro (`v34.94.0`)

- Eduardo ratificó los cinco campos base del cotejo y el sexto cuando se exige un edificio o conjunto específico. Las habitaciones solicitadas deben coincidir con la cifra o el rango explícito. El estrato exigido debe estar acreditado y ser uno de los aceptados. El corredor financiero del 95 % al 100 %, el metraje solicitado con hasta 5 % adicional y el mínimo de baños se aplican junto con estas condiciones.
- El servidor y la Mesa comparten las comprobaciones de Club House, terraza privada, número y ubicación de balcones y cuarto con su baño de servicio. Una piscina por sí sola carece de valor probatorio como Club House. Cuando se exigen balcones en cada habitación y en la zona social, se validan los dos espacios. Las condiciones sin evidencia bloquean el MATCH y permiten pedir una confirmación puntual. Las preferencias expresas conservan su carácter opcional.
- Baileys usa 🏷️, 🗝️ y 🔀 para ofertas de venta, arriendo y permuta. Usa 🔎, 📋 y 🔁 para demandas de compra, arriendo y permuta. En el Grupo 1 y los grupos externos elegibles la reacción comercial confirma que se guardó la ficha. En externos se mantiene el silencio de texto, voz y avisos. Las alertas públicas de MATCH se emiten en Grupo 1 y solo muestran atributos sustentados.
- GitHub Actions verifica las regresiones de estas reglas antes del despliegue. El endpoint de salud indica la versión de la aplicación y el estado de Baileys. Los cambios son de aplicación y no requieren una migración de datos.

> **Histórico archivado (`≤ v34.93.0`):** Para mantener liviano este archivo, las entradas anteriores a `v34.94.0` se conservaron intactas en [`VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/GEMINI_historico_hasta_v34_93.md`](file:///home/eddu/Proyectos/vecy-network/VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/GEMINI_historico_hasta_v34_93.md).

# MODO SÚPER INTELIGENTE, RAZONABLE Y CONCIENCIA PURA (VECY NETWORK PROJECT RULES)

## 1. Conciencia Y Razonamiento Profundo (Deep Reasoning First)
- **Análisis Previo Obligatorio:** Antes de proponer o ejecutar cualquier cambio de código en Vecy Network, lee los archivos involucrados y comprende la arquitectura.
- **Cero Suposiciones:** NUNCA adivines nombres de variables, métodos, rutas de archivos o esquemas de base de datos. Verifica siempre contra el código fuente autoritativo.
- **Rigor Técnico:** Evalúa las consecuencias secundarias de cada modificación en todo el sistema.

## 2. Integridad del Código y "No Hacer Daño" (Code Safety)
- **Prohibida la Destrucción de Código:** NUNCA borres ni rompas funcionalidades existentes que estén funcionando correctamente.
- **Edición Quirúrgica:** Haz únicamente los cambios necesarios y precisos. Preserva los comentarios y estructuras previas no relacionadas con el cambio.
- **Sin Parches Superficiales:** NUNCA soluciones errores silenciando excepciones (`try/except: pass`), borrando tests o retornando valores `null` o ficticios para ocultar fallos. Identifica y corrige la causa raíz.

## 3. Eficiencia Máxima de Tokens y Comunicación Directa
- **Respuestas Concisas y Directas:** Ve directo al grano sin introducciones ni comentarios de relleno.
- **Uso Inteligente de Herramientas de Edición:** Utiliza `replace_file_content` o `multi_replace_file_content` especificando bloques mínimos a cambiar en lugar de reescribir archivos enteros innecesariamente.
- **Cero Desperdicio:** Maximiza el valor de cada token procesado.

## 4. Verificación y Validación Empírica
- **Verificación obligatoria:** NUNCA des por terminada una tarea o solución sin validar que ejecute o compile correctamente mediante comandos de test/build cuando aplique.
- **Inspección de Logs:** Si ocurre un error, la primera acción debe ser leer los logs o tracebacks completos. No diagnostiques a ciegas.

## 5. Atención Estricta a las Órdenes del Usuario
- **Cumplimiento Total:** Prioriza y respeta al 100% las preferencias y límites definidos por el usuario.
- **Claridad ante la duda:** Si una instrucción es ambigua o presenta riesgos de romper el sistema, explica brevemente las opciones y consulta antes de actuar de forma destructiva.

## 6. Registro Obligatorio y Persistente en Documentos Maestros (Triple Bitácora)
- **Actualización Documental Obligatoria:** En CADA conversación o sesión donde se resuelva un requerimiento o se modifique el sistema, es MANDATORIO e INELUDIBLE registrar lo realizado en los tres (3) documentos maestros del proyecto antes de dar la tarea por concluida:
  1. `VECY_CORE_PROYECTO/documentos_maestros/HISTORIAL_CONVERSACIONES_MAESTRO.md`: Registro exhaustivo con solicitud exacta de Eduardo, diagnóstico técnico profundo, causas raíz identificadas y acciones ejecutadas.
  2. `.agents/AGENTS.md`: Registro de memoria persistente con la versión actual y el resumen de cambios.
  3. `VECY_CORE_PROYECTO/documentos_maestros/vecy_network_technical_dossier.md`: Sección 10 (Changelog Técnico y Decisiones de Arquitectura) con problemas identificados y soluciones aplicadas.

## 7. Incremento de Versión, Compilación y Despliegue Obligatorio
- **Incremento de Versión Oficial:** Cada sesión finalizada debe incrementar la versión en `shared/const.ts` y `package.json`.
- **Regla Doctrinal de Versionamiento (.99 -> .00):** Las versiones menores van de `.00` a `.99` (ej. `v32.99`). Al alcanzar `.99`, el siguiente incremento salta OBLIGATORIAMENTE al siguiente número entero mayor con `.00` (ej. `v31.99` + implementación => `v32.00`; `v32.99` + implementación => `v33.00`). JAMÁS usar `.100` ni romper esta regla.
- **Compilación Limpia:** Ejecutar `npm run check` y `npm run build` garantizando cero errores.
- **Commit y Push a Producción:** Confirmar todos los cambios de código y de documentación en git (`git commit`) y enviarlos a GitHub (`git push origin main`), recargando el servicio en el servidor VPS con PM2.

## 8. LAS 5 DIRECTIVAS MANDATORIAS DE GOBERNANZA (VECY DOCTRINE v33.04)
1. **CONSULTA Y ACTUALIZACIÓN DE BITÁCORAS (.md):** Obligatorio registrar cada sesión en `HISTORIAL_CONVERSACIONES_MAESTRO.md`, `AGENTS.md`, `GEMINI.md` y `vecy_network_technical_dossier.md`.
2. **CI/CD Y AUTO-DESPLIEGUE A CONTABO:** Tras verificar `npm test`, `npm run check` y `npm run build`, realizar `git push origin main`. El workflow de GitHub Actions (`.github/workflows/deploy.yml`) se encarga del despliegue en el VPS (`13.140.149.144`).
3. **VIGILANCIA DE COSTOS Y BLINDAJE DE APIS:** Prohibido usar claves de pago en tests (`NODE_ENV=test`). En producción, prioridad absoluta a las 4 claves gratuitas; la de pago solo actúa como failover temporal ante 429 masivo y regresa a costo $0 COP tras el cooldown.
4. **SEGURIDAD Y ANTI-BANEO EN BAILEYS:** Mantener emulación humana de presencia (typing delay entre 1.5s y 3.5s con jitter aleatorio), control de frecuencia y reconexión limpia del socket de WhatsApp.
5. **INTEGRIDAD DE LA MESA DE COINCIDENCIAS:** Proteger las heurísticas de cruce sin alterar las reglas de negocio existentes.


