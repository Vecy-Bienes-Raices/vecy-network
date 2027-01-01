# Dossier Estratégico y de Arquitectura Técnica: Ecosistema VECY Network 🚀🏠
_Manual maestro de visión de producto, lógica de negocio, arquitectura de software y plan de evolución de la Red Colaborativa._

> [!NOTE]
> **Nota para Auditoría AI-to-AI**: Este dossier técnico describe los adaptadores e infraestructura del sistema. Está diseñado para alinearse y soportar el guion de startup y el plan comercial detallado en [vecy_network_business_plan.md](file:///home/eddu/.gemini/antigravity-ide/brain/0bf8270e-e7ac-4c7a-968d-681c91ac7aea/vecy_network_business_plan.md).

---

### 31 de diciembre de 2026 — Encuestas automáticas pausadas y captura pasiva Meta AI blindada (`v35.40.0`)

- `cronService.ts`, `metaAiDailyDigestService.ts`, `whatsapp-match.ts`, `metaAiDigestPlansAndMarketingV35_36.test.ts`: introduce `ROUTINE_EVENING_POLLS_ENABLED = false` (apaga cron `30 18 * * 2,4` y failsafe minutero manteniendo intactos `publishTodayTipNow`, invitaciones lun/mié/sáb, recordatorio Grupo 1 lun/jue y servicios viernes), añade `867051314767696` en `isMetaAiSender`, exporta `extractMetaAiMessageText` (`richResponseMessage.submessages`, `protocolMessage.editedMessage`, `botInvokeMessage`), agrega listener pasivo `messages.update` y log `[JANIA-META-AI-RX]`/`[JANIA-META-AI-UPDATE]`.

### 31 de diciembre de 2026 — Extracción geográfica/negocio (`#8720`, `#8725`) y moderación estricta en Grupos 1, 2 y 3 (`v35.39.0`)

- `colombia-geography.ts`, `geography.ts`, `parsers.ts`, `propertiesHandler.ts`, `heuristics.ts`, `groupModerationService.ts`, `whatsapp-match.ts`, `parserGeoAndStrictGroupModerationV35_39.test.ts`: limpia nombres de avenidas bogotanas antes de `MAPA_COLOMBIA`/`DIVIPOLA`, agrega Barrios Unidos (`Modelo Norte`, etc.) y corredores viales en `extractIntersectionFromText` (bloqueando falsos positivos como `pisos 1 y 2` → `La Catedral`), añade `stripEmptyRentLabelLines`, corrige `detData.zone` en Fast-Path, incorpora `detectAbusiveOrMaliciousContent` (groserías, ataques malintencionados, contenido inapropiado), borra y redirige ofertas/demandas en texto y videos ajenos en Grupos 2 y 3, y elimina imágenes/memes OCR sin vocabulario inmobiliario en Grupo 1 respetando fotos limpias.

### 31 de diciembre de 2026 — Moderación festiva/religiosa `20\d{2}` y cola retroactiva idempotente (`v35.38.0`)

- `groupModerationService.ts`, `whatsapp-match.ts`, `cronService.ts`, `bolsaPilot.ts`, `groupModerationVideoAndMentionsV34_56.test.ts`: amplía `detectFestiveGreetingOrChainCard` para cubrir `¡Feliz Año 2027!`, `felices fiestas`, `próspero 2027` y bendiciones religiosas sin inmueble (`Sagrada Familia`, `habite en sus hogares`), exporta `buildDeletedOffTopicWarning` con títulos oficiales exactos, añade `processPendingRetroactiveGroupModerations` (`group_retroactive_moderation_queue_v1`), `runPendingRetroactiveGroupModerations` y `adminModerateGroupMessage`.

### 31 de diciembre de 2026 — Títulos oficiales exactos de grupos/canal y gancho Súper Portal + CRM + MATCH efectivo (`v35.37.0`)

- `metaAiDailyDigestService.ts`, `cronService.ts`, `editorialContentEngine.ts`, `group1CommunityService.ts`, `metaAiDigestPlansAndMarketingV35_36.test.ts`: sustituye `Grupo 1/2/3` en mensajes públicos por `VECY_OFFICIAL_GROUPS.grupo{1,2,3}.name` y `Canal Oficial de VECY BIENES RAÍCES`, refuerza CTA de registro gratuito en Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo (`https://vecygroup.com`) y destaca el rastreo activo de grupos externos.

### 31 de diciembre de 2026 — Cupos `3 / 20 / 60 / 150`, Meta AI Daily Digest pasivo, invitaciones semanales y Grupo 1 (`v35.36.0`)

- `.markdownlint.json`, `planEntitlements.ts`, `Planes.tsx`, `promptRagService.ts`, `founderKnowledgeService.ts`, `launch2027CampaignService.ts`, `metaAiDailyDigestService.ts`, `whatsapp-match.ts` (`botInvokeMessage`, captura silenciosa antes del `return` anti-loop, `sendImageToGroups`), `cronService.ts` (`publishTodayTipNow`, `publishChannelGroupInvitation` lun/mié/sáb, `publishGroup1EngagementReminderNow` lun/jue sin `@todos`), `editorialContentEngine.ts`, `metaAiDigestPlansAndMarketingV35_36.test.ts`: reactiva difusión rutinaria pausando `vecy_launch_2027_campaign_v1`, aplica cupos `3 / 20 / 60 / 150`, captura y reempaqueta reportes diarios + imagen de Meta AI (`$0 COP`).

### 31 de diciembre de 2026 — Limpieza total de «Wasi», `smartMatchNetwork` (`≤ 15 días`) y `getRecentGroup1PublicationMeta` (`v35.35.0`)

- `Planes.tsx`, `AgentDashboard.tsx`, `SmartMatchSearchBar.tsx`, `planEntitlements.ts`, `promptRagService.ts`, `founderKnowledgeService.ts`, `smartMatchNetworkService.ts`, `properties.ts`, `janIA.ts`, `Properties.tsx`, `RequirementsMarketplace.tsx`, `group1MatchAuditService.ts`, `group1CommunityService.ts`, `cronService.ts`, `smartMatchNetworkAndCleanBrandV35_35.test.ts`: elimina menciones visibles a *Wasi*, expone búsqueda MATCH blindada sobre toda la red vigente (`#O...`/`#D...`, cero PII), resuelve autor real del Grupo 1 en alertas bidireccionales tiempo real y refuerza barridos `14:30` / `19:30` Bogotá.

### 30 de diciembre de 2026 — Reporte RUES completo, Croma Capa 0, sticker inteligente y salto `503` (`v35.34.0`)

- `dmHandler.ts`, `ruesService.ts`, `stickerService.ts`, `llm.ts`, `ruesFullReportAndStickerGuardV35_34.test.ts`: elimina el truncado de `rawEmp.reportText` en `runHeavyTaskWithFastRace`, remueve el tope `<= 40` chars de `shouldDirectBypassToolResponse` para empresa/cédula, añade MOTOR 0 Croma RUES (`cromaAlreadyTried`), suprime stickers `¡Gracias!` en acuses `TRM-...` y nuevas solicitudes técnicas, y añade `model503Count >= 2` en `invokeGemini`.

### 30 de diciembre de 2026 — Asistente IA de sitios web (`$0 COP`) y Hero Banner editorial (`v35.33.0`)

- `websiteAiBuilderService.ts`, `server/_core/index.ts`, `server/routers/agent.ts`, `AgentDashboard.tsx`, `AgentMicrosite.tsx`, `websiteAiBuilderAndHeroV35_33.test.ts`: generación de identidad inicial sobre las 4 plantillas con Gemini gratis (`allowPaidFailover: false`, rate limit 12/10 min, fallback determinístico), subida pública `hero_banner`, persistencia JSONB sin migraciones (`heroTitle`, `heroBannerUrl`, `trustHighlights`) y scrim de contraste WCAG en el Hero.

### 30 de diciembre de 2026 — Playbook Comercial claro (`inmueble (Oferta)` / `requerimiento (Demanda)`) y blindaje de `AgentMicrosite.tsx` (`v35.32.0`)

- `promptRagService.ts`, `founderKnowledgeService.ts`, `SmartMatchSearchBar.tsx`, `AgentMicrosite.tsx`, `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`: Paso 1 exacto con lenguaje no técnico, regla anti-sobrepromesa sobre diseño web libre por IA, `UPDATED_GROUP_GUIDE_SEEDS` refrescando la semilla comercial, soporte real de `rentPrice` en tarjetas del micrositio, fallback `PropertyTypeIcon` + `"Fotos pendientes"` (sin Unsplash genérico), `canonicalSiteUrl` en `https://vecygroup.com/@${agent.subdomain}`, `wa.me/${normalizedWhatsappDigits}` en cabecera, mensaje WhatsApp flotante sin `"en VECY"`, ancla `#contacto-agencia` y contraste en `VECY Minimal`.

### 30 de diciembre de 2026 — Escalera de planes Efecto Señuelo, WhatsApp flotante y Playbook Comercial (`v35.31.0`)

- `planEntitlements.ts`, `AgentMicrosite.tsx`, `AgentDashboard.tsx`, `Planes.tsx`, `promptRagService.ts`, `founderKnowledgeService.ts`, `phase1EntitlementsBillingWhatsappAlertsV35_02.test.ts`: `agente_pro` (`$69.900`) sin Agente IA ni dominio propio con botón flotante `microsite-whatsapp-float` tipo Wasi; `inmobiliaria_growth` (`$129.900`) como plan central con Agente IA 24/7 + dominio `.com/.co` + 5 colegas; `elite_ia` sin mención comercial a *«WhatsApp empresarial»*; `autoRepublishStore: fallback.autoRepublishStore` y módulo `planes_ventas_consultivas`.

### 30 de diciembre de 2026 — Resolución LID→PN con `advisors`, merge JSONB y barrido `17:30` en Grupo 1 (`v35.30.0`)

- `whatsapp-match.ts`, `group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `cronService.ts`, `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`: elimina el `no_recipient` conectando `lookupAdvisorSync` en `resolvePhoneForLid` y `registerGroup1MatchAlertSender`, preserva metadatos de autor con merge JSONB, lee también `property_publication_history`, añade cron `30 17 * * *` y barrido único `45s` post-arranque.

### 30 de diciembre de 2026 — Fix NIT 9 dígitos en Predial, `isFounder` sin auto-handoff y CHIP desde historial (`v35.29.0`)

- `predialService.ts`, `dmHandler.ts`, `promptRagService.ts`, `catastroHonestyAndUrlGuardV35_27.test.ts`: `isColombianCorporateNitDigits` (`800/830/860/890/891/892/899/900/901`), preservación explícita de `tipoDocumento` (`NIT`/`CE`/`CC`) en `consultar_factura_predial_bogota`, supresión de auto-handoff con honorarios para fundadores (preservando `consultationHandoff.test.ts` para externos) y rescate de último CHIP `AAA...` desde historial en `ficha_catastral_bogota`.

### 30 de diciembre de 2026 — Espejo oficial IDECA en ArcGIS Online sin geobloqueo en Contabo (`v35.28.0`)

- `server/_core/bogotaCatastroPublicService.ts`, `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`: migración de fuente primaria a `services1.arcgis.com/J5ltM0ovtzXUbp7B/ArcGIS/rest/services/lote/FeatureServer/{3,1}` (`HTTP 200` desde Contabo, `$0 COP`) con fallback a `serviciosgis.catastrobogota.gov.co`, más `nupre`, `direccionSecundaria`, `anioActualizacion`, `regimenPropiedad` (`PH/NPH`) y `estratoIdeca`.

### 30 de diciembre de 2026 — Ficha Catastral Informativa IDECA Bogotá y Guardarraíl anti-URLs `.gov.co` alucinadas (`v35.27.0`)

- `server/_core/jania/officialGovUrlGuard.ts`, `server/_core/bogotaCatastroPublicService.ts`, `parsers.ts`, `server/routers/janIA.ts`, `cromaPublicDataService.ts`, `dmHandler.ts`, `promptRagService.ts`, `founderKnowledgeService.ts`, `server/__tests__/catastroHonestyAndUrlGuardV35_27.test.ts`: validación determinística de URLs `.gov.co` en DM/Grupos/Baileys y Chat Web (`catastrovirtual.catastrobogota.gov.co` → `https://catastroenlinea.catastrobogota.gov.co/cel`), consulta pública IDECA gratuita (`catastro/lote/MapServer/3`, `construccion/MapServer/0`, `usopredominante/MapServer/0`) unificada con Estrato (`Estrato 0` explicado) y Metro L1, bypass directo en `dmHandler.ts`, honestidad desde el primer turno sobre certificados oficiales UAECD/SNR y requisito explícito `CHIP + cédula/NIT` en Factura Predial.

### 29 de diciembre de 2026 — Episodio 3 (`mié 30 dic · 9:00 a. m.`) multimedia real y encuesta en 4 destinos (`v35.26.0`)

- `client/public/assets/jania/lanzamiento-2027/dia03-web-crm-agente-ia.{jpg,mp4}`, `launch2027CampaignService.ts`, `launch2027CampaignV35_15.test.ts`: optimización `1080×1080` progresivo + video `6,3 MB`, copy paso a paso de Sitio Web propio (`4` plantillas), Agente IA `24/7` libre, CRM «Mis Inmuebles» y fichas PDF *Con Tu Marca* / *Marca Blanca Neutra*, `pollTargets` en Canal + Grupos 1–3. Confirmado Ep. 2 `12/12` único en Contabo.

### 29 de diciembre de 2026 — Botones `135deg` unificados y vidrio esmerilado interno en Admin (`v35.25.0`)

- `ui/button.tsx`, `FloatingScrollToTop.tsx`, `AdminMatches.tsx`, `AdminBolsaPilot.tsx`, `Group1MatchAudit.tsx`, `AdminProperties.tsx`, `AdminRequirements.tsx`, `AdminAgenda.tsx`, `Admin.tsx`: erradica el gradiente `180deg` de 6 paradas con franja blanca horizontal (0 ocurrencias en `client/src/`), unifica `<Button>` con `.btn-gold`/`.btn-gold-outline` (`135deg`) y pasa KPIs, Match Rápido, sticky toolbar, tarjetas de cruce y bloques de *Portero IA y Bolsa* a vidrio esmerilado `bg-[#0a0a0f]/74`–`/82` sobre `NetworkBackground`.

### 29 de diciembre de 2026 — Unificación visual total, vidrio esmerilado y responsividad móvil (`v35.24.0`)

- `client/src/index.css` + 34 páginas/componentes/modales (`BolsaJoinModal.tsx`, `BolsaCleanFichaView.tsx`, `BolsaPilot.tsx`, `PropertyDetail.tsx`, `PropertyCard.tsx`, `UnbrandedFicha.tsx`, `Admin.tsx`, `AdminMatches.tsx`, `AdminBolsaPilot.tsx`, `AdminAgenda.tsx`, `AdminProperties.tsx`, `AdminWhatsAppInbox.tsx`, `AgentDashboard.tsx`, `Agenda.tsx`, `GraciasScreen.jsx`, `AuthModal.jsx`, `Login.tsx`, `FirmaMatch.tsx`, `StealthPropertyView.tsx`, `NotFound.tsx`, `AgentMicrosite.tsx`, `JanIAConsole.tsx`, `RequirementsMarketplace.tsx`, `NuestraHistoria.tsx`, `Contact.tsx`, `Services.tsx`, `Properties.tsx`, `SmartMatchSearchBar.tsx`, `Home.tsx`, `UnifiedPublishModal.tsx`, `ShareModal.tsx`, `PropertyShareSheetModal.tsx`, `TaxCalculatorModal.tsx`, `Blog.tsx`, `CaseStudyCarousel.tsx`): vidrio esmerilado sobre `NetworkBackground`, `.vecy-modal-shell`, regla móvil anti-botones gordos, `SmartMatchSearchBar` grid en `360px`, fix `btn-gold-subtle` en `Services.tsx`, `overflow-x-clip` en `Properties.tsx` y cero estilos legacy sólidos (`bg-amber-500`/`bg-blue-600`). Verificado con Puppeteer/Chromium (`0 px` overflow en `360/390/768/1440`), `29/29` tests, `tsc --noEmit`, `npm run build` y `WOMPI_UI_REFS=0`.

### 29 de diciembre de 2026 — Superpoderes Croma Fase 2 + Resiliencia Anti-Loop/Anti-Silencio (`v35.23.0`)

- `cromaPublicDataService.ts`, `valuation.ts`, `ctlTitleStudyService.ts`, `dmHandler.ts`, `webToolsService.ts`, `webChatService.ts`, `consultingHandler.ts`, `circuloHandler.ts`, `promptRagService.ts`, `janiaSuperpowersAndResilienceV35_23.test.ts`: 6 conectores dataset (caché 30d), ACM calibrado con comparables reales de `properties` (60/40) + UPRA/IGAC/Estrato CHIP/Metro Bogotá, CTL Bogotá con verificación Metro L1 y estrato oficial, anti-loop por firma de herramienta, bypass directo ACM/Croma, `try/catch` por tool, paraguas anti-silencio y filtro anti-JSON crudo en Grupos 2/3.

### 29 de diciembre de 2026 — Croma API Capa 0 Colombia + Rama Judicial, Supersociedades e IGAC (`v35.22.0`)

- `cromaPublicDataService.ts`, `identityVerificationService.ts`, `agenda.ts`, `ruesService.ts`, `dmHandler.ts`, `webToolsService.ts`, `promptRagService.ts`, `.env.example`, `cromaPublicDataServiceV35_22.test.ts`: conector oficial `api.croma.run` con caché persistente PostgreSQL (`pendingSessions`, prefijo `croma_cache:*`), tope diario `CROMA_DAILY_CALL_CAP`, degradación automática a Contabo ante `402`/`429`/`5xx`/timeout, integración en ADRES/PGN/CGR SIBOR/PONAL/RUES (MOTOR 1.5), alerta de insolvencia Supersociedades en empresas, y herramienta `consultar_procesos_judiciales_y_catastro` en WhatsApp DM + Chat Web.

### 29 de diciembre de 2026 — Citado/réplica en alertas G1 e identidad paralela sin desorden `TRM-...` (`v35.21.0`)

- `group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`, `asyncTaskQueueService.ts`, `dmHandler.ts`, `agenda.ts`, `identityVerificationService.ts`: `buildMemberListingSummaryLine()`, citado verificado vía `waMessageId`/`whatsapp_inbox_messages` (`inbound`), CTA discreta `/planes`, cortocircuito `enProcesoAsincrono` + `isAsyncJobAlreadySettled`, paralelización `Promise.allSettled` de ADRES/PGN/CGR/PONAL, reintento 2Captcha (`50 s` × 2) y honestidad ante intermitencia estatal.

### 29 de diciembre de 2026 — Identidad real `publisherJid` en Grupo 1 y `@lid ↔ PN` (`v35.20.0`)

- `group1MatchAuditService.ts`, `propertiesHandler.ts`, `group1CommunityService.ts`, `whatsapp-match.ts`, `bolsaPilot.ts`, `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`: persiste y prioriza `publisherJid`/`publisherName` en `group1-publication:*`, añade `skippedDetails` en barrido Grupo 1, enriquece `participants` con `lidToPhoneMap`/`phoneToLidMap` y expone `adminDispatchPendingGroup1MatchAlerts`.

### 29 de diciembre de 2026 — Episodio 2 (`6:00 p. m.`) multimedia real y copy explicativo ≤ 15 días (`v35.19.0`)

- `client/public/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.{jpg,mp4}`, `launch2027CampaignService.ts`, `launch2027CampaignV35_15.test.ts`: carga de activos reales del Episodio 2 (`1080×1080` progresivo + video `5,9 MB`), redacción didáctica sobre Dos Tiendas Vivas (`Ofertas` / `Demandas`) y vigencia máxima de 15 días, `pollTargets` en Canal y Grupos 1–3, listo para disparo único a las `18:00` Bogotá bajo el triple candado `v35.18.0`.

### 29 de diciembre de 2026 — Triple candado anti-duplicados concurrentes (`v35.18.0`)

- `launch2027CampaignService.ts`, `evolutionSeriesCampaignService.ts`, `group1CommunityService.ts`, `cronService.ts`: candado sincrónico pre-`await`, reserva `inFlightEpisodes`/`inFlightChapters` en `pendingSessions` (TTL 15 min + liberación en `finally`), `group1SweepInFlight` para el barrido de las `11:30 a. m.`, guarda `cronSchedulerInitialized`, y ventanas failsafe separadas (`09:08–09:25`, `18:08–18:25`, `11:36–11:55`). Pruebas `Promise.all` en `launch2027CampaignV35_15.test.ts` y `evolutionSeriesCampaignV34_72.test.ts`.

### 29 de diciembre de 2026 — Barrido diario de alertas MATCH Grupo 1 a las `11:30 a. m.` (`v35.17.0`)

- Reprograma `dispatchPendingGroup1MatchAlerts()` a `30 11 * * *` (failsafe `11:31–11:50`, `America/Bogota`) en `cronService.ts`, actualiza el log de retención nocturna en `whatsapp-match.ts` y ajusta la prueba `group1MultiBarrioMatchAndMorningSweepV35_16.test.ts`.

### 29 de diciembre de 2026 — Guardas multi-barrio, fin de rebote `in_progress` Grupo 1, extracción limpia y barrido `8:00 a. m.` (`v35.16.0`)

- Corrige `1.44`/`1.46`, `resolveCityField` (`Cantagallo` Bogotá) y `deduceFullType` (`warehouse`/`loft` → `apartment`) en `matching.ts`; amplía `explicitlyApartment` y fallback de emojis de cama en `parsers.ts`; agrega `returnExistingOnDebounce: true` en `propertiesHandler.ts`; implementa silencio nocturno (`22:30–05:00` Bogotá) y barrido diario `0 8 * * *` (`dispatchPendingGroup1MatchAlerts`) en `group1CommunityService.ts`, `whatsapp-match.ts` y `cronService.ts`.

### 28 de diciembre de 2026 — Campaña Lanzamiento VECY 2027 (`9am`/`6pm` + Especial 31 Dic), pausa de rutinarios y panel Admin (`v35.15.0`)

- Añade `launch2027CampaignService.ts` (8 episodios con validación de multimedia real e idempotencia en `pendingSessions`), crons diarios `0 9 * * *` / `0 18 * * *` + pausa automática de rutinarios en `cronService.ts`, endpoints en `bolsaPilot.ts` y panel interactivo con `<dialog>` nativo, vista previa multimedia, copys copiables y ganchos en `AdminBolsaPilot.tsx`.

### 28 de diciembre de 2026 — Opción B vitrina planes pagos, Barra Mágica + borrador post-login, compresión de activos, archivo de bitácoras y campaña 7 días (`v35.14.0`)

- Actualiza `PUBLIC_STORE_ELIGIBLE_PLAN_CODES` a `agente_pro`, `inmobiliaria_growth`, `elite_ia` (`free` con `autoRepublishStore: false` en motor privado de MATCH / Grupo Oficial) y alinea `planEntitlements.ts` / `Planes.tsx` (`WOMPI_UI_REFS=0`).
- Mejora `SmartMatchSearchBar.tsx` (sin redacción ambigua) y añade `vecy_smart_match_pending_publish` en `Properties.tsx` y `RequirementsMarketplace.tsx`.
- Comprime `logo-vecy.png` (`3,55 MB → 38 KB`), `jania_perfil.png` (`813 KB → 234 KB`) y `portada-metadatos.jpg/.jpeg` (`2,26 MB → 176 KB`), archiva bitácoras previas a `v34.94.0` en `archivo_historico/` y crea `CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md`.

### 28 de diciembre de 2026 — Fix extracción de precio vs `m²` y señal de oportunidad en Barra Mágica (`v35.13.0`)

- `shared/smartStoreMatch.ts`, `server/__tests__/smartStoreMatchV35_12.test.ts`: `priceSafeText` evita confundir áreas (`95 m²`) con precios en millones; `normalizeAiParsedToCriteria()` separa `userSourceText` de `ai.description`, prioriza `aiPriceMax` sin rango explícito y evalúa `hasOpportunityPriceSignal()` solo sobre el texto original del usuario/OCR.

### 28 de diciembre de 2026 — Rediseño UX/UI unificado, simetría 2:1 y Barra Mágica de MATCH con JanIA (`v35.12.0`)

- `client/src/components/{PageHeroHeader,PropertyTypeIcon,SmartMatchSearchBar,Navbar,NetworkBackground,Footer,PropertyCard,ScrollReveal,JanIAFloatingButton}.tsx`, `client/src/components/publish/UnifiedPublishModal.tsx`, `client/src/index.css`, `client/src/pages/{Home,Properties,RequirementsMarketplace,RedColaboracion,BolsaPilot,Planes,Services,NuestraHistoria,Contact,Blog,Investors,TerminosCondiciones,PoliticaPrivacidad,PropertyDetail,AgentDashboard}.tsx`, `server/_core/planEntitlements.ts`, `shared/smartStoreMatch.ts`, `server/__tests__/smartStoreMatchV35_12.test.ts`: rediseño UX/UI unificado (`0 px` overflow en `360–1920 px`), simetría matemática 2:1 en `PageHeroHeader`, menú `MÁS ▾` controlado, historial de pagos privado en `AgentDashboard`, planes en español claro (`WOMPI_UI_REFS=0`) y Barra Mágica de MATCH con JanIA en `/ofertas` y `/demandas`.

### 28 de diciembre de 2026 — Blindaje anti-publicidad en Grupo 3 y grupos oficiales (`v35.11.0`)

- `server/_core/jania/groupModerationService.ts`, `server/_core/jania/heuristics.ts`, `server/_core/whatsapp-match.ts`, `server/__tests__/group3PromoModerationFix.test.ts`: compuerta unificada `esMensajeSpamOBasura` + LID reincidente en Grupos 1, 2 y 3 (texto e imagen/flyer) antes de chat/stickers.

### 23 de diciembre de 2026 — Fluidez 60 fps con delta-time y puntos fugaces activos (`v35.10.0`)

- `client/src/components/NetworkBackground.tsx`, `server/__tests__/phase4WompiReturnAndCertificationV35_06.test.ts`: 60 fps nativos en escritorio (`FRAME_INTERVAL = isMobile ? 24 : 0`), física con `dt`, `sparks` siempre activos con 3 iniciales y `bursts` radiales, doble anillo del cursor y gradientes cacheados sin `shadowBlur`.

### 23 de diciembre de 2026 — Animación de red viva, sitio gratis AAA y vista previa 4 plantillas + Agente IA libre (`v35.09.0`)

- `client/src/components/NetworkBackground.tsx`, `server/routers/agent.ts`, `client/src/pages/AgentMicrosite.tsx`, `client/src/pages/AgentDashboard.tsx`, `server/__tests__/phase4WompiReturnAndCertificationV35_06.test.ts`: elimina `contentVisibility: 'auto'`, modo suave `speedScale`, contraste AAA en micrositio, `isFreeStandardSite` / `contactOnly` y experiencia de vista previa para Vecy Semilla.

### 23 de diciembre de 2026 — Integración auditada de rangos de demanda y privacidad de consultas (`v35.08.0`)

- `shared/colombianRealEstateParser.ts`, `server/_core/demandParserService.ts`, `server/_core/matching.ts`, `client/src/components/admin/AdminMatches.tsx`, `server/_core/jania/handlers/{propertiesHandler,consultingHandler,circuloHandler,dmHandler,webChatService}.ts`, `server/_core/jania/{consultationHandoff,parsers,types}.ts`, `server/_core/whatsapp-match.ts`, `server/_core/predialService.ts`, `server/__tests__/{consultationHandoff,listingEvidenceAndMatch,stage1BehaviorIsolationV34_68,regression}.test.ts`: rangos de área/presupuesto en demandas y blindaje de privacidad con 3 fixes de auditoría (Grupo 1/externos protegidos, simulaciones financieras permitidas, tips prediales útiles sin exponer documento).

### 23 de diciembre de 2026 — Fix visual Login/autofill, fluidez GPU y Wompi Producción activo (`v35.07.0`)

- `client/src/pages/Login.tsx`, `client/src/index.css`, `client/src/components/NetworkBackground.tsx`, `server/__tests__/phase4WompiReturnAndCertificationV35_06.test.ts` + sync seguro `WOMPI_*` (`WOMPI_SANDBOX=false`) en Contabo.

### 23 de diciembre de 2026 — Fase 4 (Parte A): Wompi retorno instantáneo y diagnóstico seguro (`v35.06.0`)

- `server/_core/wompiBillingService.ts`, `server/routers/billing.ts`, `client/src/pages/Planes.tsx`, `server/__tests__/phase4WompiReturnAndCertificationV35_06.test.ts`: `getWompiGatewayConfigStatus()`, `applyVerifiedWompiTransactionStatus()`, `verifyWompiTransactionAndReconcile()`, `billing.verifyReturnPayment`, `billing.gatewayHealth`, historial reciente de pagos y `WOMPI_UI_REFS=0`.

### 22 de diciembre de 2026 — Fix sombra de ruta `/:handle` en `App.tsx` (`v35.05.0`)

- `client/src/App.tsx`, `server/__tests__/phase2BrandingAiAgentAndAgendaLey1581V35_03.test.ts`: mueve `<Route path={"/:handle"}>` al final de `<Switch>` (después de `/404`) y verifica orden estricto sobre `/agenda`, `/agendar`, `/bolsa`, `/planes`, `/historia`, `/jania`, `/red-colaboracion`, `/terminos-y-condiciones` y `/politica-privacidad`.

### 22 de diciembre de 2026 — Fase 3 Bolsa de Activos Colaborativa `40/10/10/40` (`v35.04.0`)

- `drizzle/0024_phase3_bolsa_promoters_scoring_ley527.sql`, `drizzle/schema.ts`, `shared/bolsaAgreement.ts`, `server/_core/bolsaPromoterService.ts`, `server/routers/properties.ts`, `server/routers/affiliates.ts`, `server/routers/agenda.ts`, `server/routers/bolsaPilot.ts`, `client/src/components/bolsa/BolsaJoinModal.tsx`, `client/src/components/PropertyCard.tsx`, `client/src/pages/Properties.tsx`, `client/src/pages/PropertyDetail.tsx`, `client/src/pages/Agenda.tsx`, `client/src/components/agenda-pro/AgendaForm.jsx`, `client/src/pages/BolsaPilot.tsx`, `client/src/pages/AgentDashboard.tsx`, `server/__tests__/phase3BolsaAtomicSevenScoringLey527V35_04.test.ts`.

### 22 de diciembre de 2026 — Fase 2 Identidad Propia, Portada/OG, Agente IA y Agenda Pro Ley 1581 (`v35.03.0`)

- `drizzle/0023_phase2_branding_ai_agent_agenda_ley1581.sql`, `shared/brandContrast.ts`, `shared/legalConsent.ts`, `client/src/lib/imageOptimizer.ts`, `server/_core/aiAvatarGeneratorService.ts`, `server/_core/aiWidgetRateLimiter.ts`, `server/_core/ogMetaService.ts`, `server/_core/index.ts`, `server/_core/privateJaniaService.ts`, `server/routers/agent.ts`, `server/routers/agenda.ts`, `server/routers/properties.ts`, `client/src/App.tsx`, `client/src/pages/AgentMicrosite.tsx`, `client/src/pages/AgentDashboard.tsx`, `client/src/components/AgentProToolsWidget.tsx`, `client/src/components/agenda-pro/AgendaForm.jsx`, `client/src/components/publish/UnifiedPublishModal.tsx`.

### 22 de diciembre de 2026 — Fase 1 Cimientos SaaS (`v35.02.0`)

- `drizzle/0022_phase1_plan_entitlements_addons_whatsapp_alerts.sql` + `planEntitlements.ts` + `wompiBillingService.ts` + `billing.ts` + `Planes.tsx` + `rbac.ts` + `whatsappLinkService.ts` + `matchMultichannelAlertService.ts` + `notification.ts` + `propertiesHandler.ts` + `Login.tsx` + `AgentDashboard.tsx` + `WhatsappAlertsPanel.tsx` + `nightlyRematch.ts`: cierra la Fase 1 del Pliego Unificado preservando reglas `v35.01`.

### 22 de diciembre de 2026 — Paridad 1:1 estricta en filtro anti-anuncios huecos de matching (`v35.01.0`)

- `server/_core/matching.ts` (`isHollowListing` con `{ strictForMatching?: boolean }` y limpieza de `__is_sub_message__`) + `server/jobs/nightlyRematch.ts`: alinea el filtro anti-huecas de matching con `AdminMatches.tsx` sin alterar la ingesta (`propertiesHandler.ts`), eliminando `#16511` y logrando paridad exacta 1:1 (`16 === 16 === 14 + 2`).

### 22 de diciembre de 2026 — Paridad exacta BD↔Mesa, botones sin doble conteo y JanIA Maestra de Publicación (`v35.00.0`)

- `shared/colombianRealEstateParser.ts`, `shared/matchRequiredFeatures.ts`, `server/_core/matching.ts` (`VRIF-2.2-parity-clean-buckets`), `server/jobs/nightlyRematch.ts` (`CHUNK_SIZE = 5` + purga de huérfanos) y `client/src/components/admin/AdminMatches.tsx` (`resolveMatchBusinessBucket()` sin doble conteo): paridad exacta 1:1 entre PostgreSQL, Mesa y botones.
- `server/_core/jania/listingPublishingGuide.ts`, `base.md`, `VECY_SOPORTE_LEGAL_TRIBUTARIO_Y_AVALUOS.md`, `propertiesHandler.ts`, `webChatService.ts`, `listingClarification.ts` y `founderKnowledgeService.ts` (`seed-pedagogia-publicacion-matches-v35-00`): pedagogía de 6 hábitos claros para multiplicar matches reales.

### 22 de diciembre de 2026 — Optimización `O(1)` de `nightlyRematch.ts` (`v34.99.0`)

- `server/jobs/nightlyRematch.ts`: filtro SQL de 15 días en `requirements` y `properties`, precarga de `propertyMatches` en `Map` y `deleteExistingMatchIfPresent()` para erradicar ~1,48M de `DELETE` redundantes (`CHUNK_SIZE = 25`, `0` alertas WhatsApp).

### 22 de diciembre de 2026 — Corredor `90–100 %`, excepción `Ganga` sin límite, área `+30 %`/sin techo, `No primer piso`, `U+2060` y desglose Arriendo+Admin (`v34.98.0`)

- `shared/colombianRealEstateParser.ts`: `stripInvisibleWhatsAppChars()`, `hasOpportunityPriceSignal()`, `excludesFirstFloor()`, `excludesLastFloor()`, `formatRentAdminBreakdown()`; `checkFinancialSegmentCoherence()` (`90–100 %` + ganga sin límite inferior cuando no hay `budgetMin`); `getMatchAreaBounds()` (`+30 %` con presupuesto, sin techo con presupuesto abierto, guardia `$700M` → `700 m²`); `parseAdminFee()` en la misma línea con rango `10.000–30.000.000`; `readMatchFloor()` inmune a negaciones.
- `server/_core/matching.ts` (`MATCH_POLICY_VERSION = "VRIF-2.1-90-bargain-area30-floor-admin"`), `server/jobs/nightlyRematch.ts` y `client/src/components/admin/AdminMatches.tsx`: paridad motor↔Mesa en presupuesto limpio (sin rango inventado), badge `🔥 Precio de oportunidad`, desglose arriendo+admin, `≥ X m²`, y `No primer piso (≥ Piso 2)` → `Coincide` en verde. Recálculo silencioso en Contabo autorizado (`0` alertas WhatsApp).

### 22 de diciembre de 2026 — Continuación del informe de Codex y anomalías empíricas 15d (`v34.97.0`)

- `group1CommunityService.ts`: exige publicación efectiva en Grupo 1 en la ficha contraparte para impedir avisos de cruces Externo↔Externo aunque el autor sea miembro.
- `propertiesHandler.ts`, `colombianRealEstateParser.ts`, `matching.ts`, `listingReactions.ts`: protege el canon total cuando la administración está incluida en `venta_o_arriendo`, soporta `"Hasta $2.500M"` y descarta teléfonos/montos astronómicos en `budgetMax`, y prioriza `🏷️`/`🔎` para ofertas/demandas duales.
- `adresProviderAdapter.ts`, `identityVerificationService.ts`: selecciona únicamente `\bactiv[oa]\b` en afiliaciones ADRES y emite mensaje limpio con `https://www.adres.gov.co/consulte-su-eps` cuando la consulta queda pendiente.
- `matching.ts`, `AdminMatches.tsx`, `geography.ts`: desambigua apartamentos mal etiquetados como `building` (paridad servidor/Mesa) y precompila regex geográficas en `deducirLocalidadesDesdeTexto()`. Validado con `server/__tests__/codexContinuationFixesV34_97.test.ts` (**5/5**), `npm run check` y `npm run build` (`VECY_VERSION = "v34.97"`, `package.json = "34.97.0"`).

### 22 de diciembre de 2026 — Terminología de las respuestas de JanIA (`v34.96.0`)

- `trustedContacts.ts` simplifica la respuesta de protección de datos personales. `promptRagService.ts` comparte una pauta de terminología entre las instrucciones de WhatsApp privado y el chat web.
- `VECY_MIN_MATCH_SCORE` centraliza el umbral de 80 % para persistencia y administración. La política financiera conserva su rango de 95 % a 100 % del presupuesto. `colombianRealEstateParser.ts` resuelve pisos mínimos ordinales para el motor y la tabla. La notificación mantiene el umbral previo de 85 %.

### 22 de diciembre de 2026 — Memoria vigente de JanIA (`v34.95.0`)

- La carga de la memoria actualiza también la leyenda de inventario guardada en instalaciones anteriores. Queda una enseñanza activa sobre el cotejo obligatorio y las preferencias que Eduardo confirmó.

### 22 de diciembre de 2026 — Requisitos indispensables y reacciones de registro (`v34.94.0`)

- Eduardo ratificó los cinco campos base del cotejo y el sexto cuando se exige un edificio o conjunto específico. Las habitaciones solicitadas deben coincidir con la cifra o el rango explícito. El estrato exigido debe estar acreditado y ser uno de los aceptados. El corredor financiero del 95 % al 100 %, el metraje solicitado con hasta 5 % adicional y el mínimo de baños se aplican junto con estas condiciones.
- El servidor y la Mesa comparten las comprobaciones de Club House, terraza privada, número y ubicación de balcones y cuarto con su baño de servicio. Una piscina por sí sola carece de valor probatorio como Club House. Cuando se exigen balcones en cada habitación y en la zona social, se validan los dos espacios. Las condiciones sin evidencia bloquean el MATCH y permiten pedir una confirmación puntual. Las preferencias expresas conservan su carácter opcional.
- Baileys usa 🏷️, 🗝️ y 🔀 para ofertas de venta, arriendo y permuta. Usa 🔎, 📋 y 🔁 para demandas de compra, arriendo y permuta. En el Grupo 1 y los grupos externos elegibles la reacción comercial confirma que se guardó la ficha. En externos se mantiene el silencio de texto, voz y avisos. Las alertas públicas de MATCH se emiten en Grupo 1 y solo muestran atributos sustentados.
- GitHub Actions verifica las regresiones de estas reglas antes del despliegue. El endpoint de salud indica la versión de la aplicación y el estado de Baileys. Los cambios son de aplicación y no requieren una migración de datos.

## 📄 ÍNDICE GENERAL

1.  **[El Origen de VECY Network y la Filosofía del Cambio](#1-el-origen-de-vecy-network-y-la-filosofía-del-cambio)**
    *   *Quiénes somos*
    *   *Qué queremos o qué buscamos*
    *   *El porqué y el para qué*
    *   *Misión, visión y el vacío de los "Dinosaurios Inmobiliarios"*
2.  **[Definición de Categoría: Qué es y qué debe ser VECY](#2-definición-de-categoría-qué-es-y-qué-debe-ser-vecy)**
    *   *Ecosistema Inmobiliario de Colaboración Transaccional*
3.  **[El Modelo "Red de Mercadeo Inmobiliario" (Bolsa Colaborativa)](#3-el-modelo-red-de-mercadeo-inmobiliario-bolsa-colaborativa)**
    *   *El Catálogo Doble: Tienda de Inmuebles vs Tienda de Requerimientos*
    *   *Interacciones: "Agendar Visita" (Cliente) vs "Participar" (Agente)*
4.  **[Esquema de Comisiones y Reparto de Regalías (Total 3% / 1 Canon)](#4-esquema-de-comisiones-y-reparto-de-regalías-total-3--1-canon)**
    *   *Desglose del 35% / 35% / 15% / 15%*
    *   *Premio/Descuento para el Comprador Directo*
5.  **[Tecnología de Rastreo de Enlaces y Gamificación (Engagement Tracker)](#5-tecnología-de-rastreo-de-enlaces-y-gamificación-engagement-tracker)**
    *   *Ficha Técnica Web (Dossier Web) con SEO Potenciado*
    *   *Métrica de Interacción General (Likes, Clicks, Shares)*
6.  **[Análisis de Flujos de Registro y Onboarding (Para Auditoría AI)](#6-análisis-de-flujos-de-registro-y-onboarding-para-auditoría-ai)**
7.  **[El Rol de JanIA y el Canal de WhatsApp](#7-el-rol-de-jania-y-el-canal-de-whatsapp)**
    *   *Extracción pasiva sin discriminación y políticas anti-ban*
8.  **[Mapa Interactivo de Colombia y Coincidencias al 100%](#8-mapa-interactivo-de-colombia-y-coincidencias-al-100%)**


---

## 🎨 DIAGRAMAS VISUALES DE ARQUITECTURA Y ÁRBOLES DE DECISIÓN DE VECY NETWORK

### 📊 Diagrama 1: Arquitectura General del Ecosistema VECY Network
```mermaid
graph TD
    A["📱 WhatsApp (Baileys WebSocket)"] -->|"Texto / Voz / PDF / Link"| B["🧠 JanIA Brain (Gemini 2.5 Flash)"]
    W["🌐 Consola Web (React + Vite)"] -->|"tRPC Router"| B
    B -->|"Extracción & Clasificación"| C[("🗄️ Supabase PostgreSQL (Drizzle ORM)")]
    C -->|"Filtros Duros & Scoring (85%+)"| D["⚙️ Motor de Matching (matching.ts)"]
    D -->|"Match Perfecto (100%) / VECY Match"| E["📊 Admin / Consola de Coincidencias Web"]
    B -->|"Calculadora Tax & Valuation"| F["⚖️ Motor Tributario & ACM (taxEngine / valuation)"]
    D -->|"Aspersión 35/35/15/15"| G["💰 Wallet Engine (walletEngine.ts)"]
```

---

### 🌲 Diagrama 2: Árbol de Decisión del Motor de Matching (Filtros Duros & Threshold 85%-100%)
```mermaid
flowchart TD
    Start["📥 Entrada: Inmueble (Oferta) vs Requerimiento (Demanda)"] --> F0A{"¿Tiene Teléfono Válido en Ambos? (Filtro 0B)"}
    F0A -- "No" --> Reject0["❌ SCORE 0% (Teléfono Faltante - Descartado)"]
    F0A -- "Sí" --> F1{"¿Tipo de Negocio Compatible? (Arriendo vs Venta)"}
    F1 -- "Incompatible" --> Reject1["❌ SCORE 0% (Bloqueo Absoluto)"]
    F1 -- "Compatible" --> F2{"¿Tipo/Subtipo Inmueble Coincide?"}
    F2 -- "Incompatible" --> Reject2["❌ SCORE 0% (Apto vs Casa/Loft)"]
    F2 -- "Compatible" --> F3{"¿Ubicación / Barrio Válido?"}
    F3 -- "Fuera de Zona" --> Reject3["❌ SCORE 0% (Barrio no aledaño)"]
    F3 -- "Coincide" --> F4{"¿Área Total >= AreaMin * 0.98?"}
    F4 -- "Menor al Mínimo" --> Reject4["❌ SCORE 0% (Metraje Insuficiente)"]
    F4 -- "Cumple" --> F5{"¿Precio <= Presupuesto Max?"}
    F5 -- "Excede Presupuesto" --> Reject5["❌ SCORE 0% (Precio no apto)"]
    F5 -- "Cumple" --> CalcScore["📐 Cálculo de Puntuación (Habitaciones, Baños, Parqueaderos)"]
    CalcScore --> Check100{"¿Todos los Campos Presentes sin N/E?"}
    Check100 -- "Sí" --> Perfect["🌟 MATCH PERFECTO (100%)"]
    Check100 -- "Hay N/E (Incompleto)" --> Check85{"¿Score >= 85%?"}
    Check85 -- "Sí" --> ValidMatch["✅ VECY MATCH (85% - 84%)"]
    Check85 -- "No (< 85%)" --> RejectScore["❌ SCORE < 85% (Ignorado)"]
```

---

### 💰 Diagrama 3: Esquema de Aspersión Financiera (Wallet Engine 35% / 35% / 15% / 15%)
```mermaid
graph LR
    Comm["💰 Comisión Total (3% Venta)"] --> A["💼 35% Agente Vendedor (Captador)"]
    Comm --> B["🤝 35% Punta Demanda"]
    Comm --> C["🚀 15% Bolsa Colaborativa (Difusión)"]
    Comm --> D["🌐 15% Plataforma VECY Network"]

    B -->|¿Viene por Agente Comprador?| B1["👤 35% Agente Comprador (+ % Bolsa)"]
    B -->|¿Comprador Directo por vecy.co?| B2["🎁 35% Bono Notarial & Escrituración para Comprador"]

    C -->|Acumulación por Puntos VECY COINS| C1["☕ Bonos Digitales (Juan Valdez / Tostao / Oma)"]
```

---

### 🔀 Diagrama 4: Diagrama de Enrutamiento y Moderación Inter-Grupos
```mermaid
stateDiagram-v2
    [*] --> Ingestion: Mensaje Entrante en WhatsApp
    Ingestion --> CheckGroup: Auditar Grupo de Origen

    state CheckGroup {
        Grupo1: Grupo 1 - VECY INMUEBLES NETWORK
        Grupo2: Grupo 2 - SOPORTE LEGAL, TRIBUTARIO Y AVALÚOS
        Grupo3: Grupo 3 - PROYECTO VECY NETWORK
    }

    Grupo1 --> Evaluacion1: Si publica Dudas Legales/Avalúos -> Redirigir a Grupo 2
    Grupo1 --> Evaluacion1B: Si debate Comisiones/Proyecto -> Redirigir a Grupo 3

    Grupo2 --> Evaluacion2: Si publica Oferta/Demanda Predial -> Redirigir a Grupo 1
    Grupo3 --> Evaluacion3: Si publica Oferta/Demanda Predial -> Redirigir a Grupo 1
```

---

## 1. EL ORIGEN DE VECY NETWORK Y LA FILOSOFÍA DEL CAMBIO

### ¿Quiénes somos?
**VECY Network** es una red transaccional y colaborativa de corretaje inmobiliario para Colombia. Es una iniciativa tecnológica nacida de la experiencia empírica y estratégica del equipo de VECY, liderado por **Eduardo A. Rivera** (Director de Tecnología y Creador Conceptual) y **Jani Alves** (Directora de Operaciones y Relaciones Humanas).

### ¿Qué queremos o qué buscamos?
Queremos revolucionar el corretaje inmobiliario tradicional creando una economía de colaboración abierta y descentralizada en Colombia. Buscamos eliminar la intermediación ineficiente, erradicar la desintermediación maliciosa, democratizar el marketing de propiedades y garantizar que el esfuerzo de difusión masiva de todos los corredores de la red sea remunerado de manera justa y equitativa mediante regalías Fintech basadas en mérito y engagement.

### El porqué y el para qué de la idea
*   **El porqué (El Estancamiento del Sector)**: Tradicionalmente, los portales inmobiliarios cobran altas sumas de dinero a los corredores simplemente por publicar listados de inmuebles (oferta), pero aíslan las demandas (requerimientos de compra) en libretas personales o chats privados. Los asesores pierden semanas buscando inmuebles compatibles en cadenas infinitas de grupos de WhatsApp, lo que provoca lentitud y que los clientes finales los salten (desintermediación).
*   **El para qué (La Disrupción)**: VECY nace para automatizar la conexión entre la oferta y la demanda, centralizando todo en una **Bolsa Inmobiliaria Colaborativa**. Mediante inteligencia artificial, el sistema asume la tarea de cruzar al instante las intenciones de los agentes, permitiéndoles colaborar de manera segura, compartir comisiones transparentemente y cerrar negocios en una fracción del tiempo tradicional.

### Misión y Visión
*   **Misión**: Empoderar a los agentes inmobiliarios independientes de Colombia mediante tecnología de inteligencia artificial y procesos digitales automatizados (cero papel, firmas electrónicas y transacciones seguras), eliminando la fricción de búsqueda y protegiendo su comisión.
*   **Visión**: Convertirse en la Bolsa Colaborativa de Bienes Raíces líder en Latinoamérica, donde cada propiedad y cliente comprador de la red se conecten de forma inmediata gracias al análisis predictivo e inferencia de la IA.

### Los "Dinosaurios Inmobiliarios"
Los grandes portales tradicionales de Colombia (Metrocuadrado, Fincaraíz, Ciencuadras) se han quedado obsoletos por dos razones fundamentales:
1.  **Cero Inteligencia Artificial**: Operan como directorios pasivos de anuncios clasificados. No analizan la elasticidad de los precios, la viabilidad de la zona, ni simulan pre-negociaciones.
2.  **Inexistencia del Catálogo de Requerimientos**: Ninguno de estos portales ofrece una "tienda" o buscador público para los requerimientos (qué busca comprar la gente). VECY es el primer ecosistema que da el mismo valor e interfaz a la demanda (requerimientos) que a la oferta (inmuebles), facilitando un flujo comercial bidireccional.

---

## 2. DEFINICIÓN DE CATEGORÍA: QUÉ ES Y QUÉ DEBE SER VECY

### Categorización de Producto
Para que cualquier IA comprenda el ecosistema de VECY, no debe catalogarse bajo un solo término clásico. **VECY es un Ecosistema Inmobiliario de Colaboración Transaccional (B2B/B2C)**.

Une e integra los siguientes pilares:
1.  **Portal de Matches**: Una plataforma web pública con mapas interactivos y listados cruzados.
2.  **Bolsa Colaborativa / Red de Mercadeo Inmobiliario**: Un modelo de distribución y promoción masiva de inmuebles entre agentes aliados que comparten comisiones en red.
3.  **Herramienta Inmobiliaria con IA (WhatsApp Concierge)**: JanIA actúa como la captadora silenciosa en WhatsApp, digitalizando y normalizando la informalidad de los grupos comerciales.
4.  **Fintech Inmobiliaria (El "Modelo Starbucks")**: VECY evoluciona de pasarela de pagos a una Fintech completa. Adopta el exitoso modelo financiero de Starbucks (donde los puntos y saldos de la app funcionan como una wallet y moneda digital del ecosistema). Los agentes acumulan puntos por compartir, interactuar y cerrar negocios.
5.  **Programa de Fidelización "VECY COINS" (Alianzas con Juan Valdez, Tostao y Oma)**: Modelo de redención por Bonos Digitales de canje instantáneo para disfrutar en las principales cadenas de café de Colombia (Juan Valdez, Tostao' y Café Oma) permitiendo a los asesores pagar sus consumos en reuniones de cierre directamente con sus puntos acumulados.
6.  **Portafolio de Servicios Financieros**: VECY aprovecha su músculo Fintech para ofrecer financiamiento de vivienda: créditos hipotecarios, leasing habitacional, créditos de libre inversión con garantía hipotecaria y pactos de retroventa para otorgar liquidez inmediata a propietarios. Es decir: *un negocio inmobiliario y financiero completo detrás de una taza de café*.

---

## 3. EL MODELO "RED DE MERCADEO INMOBILIARIO" (BOLSA COLABORATIVA)

La gran innovación del modelo VECY es la fusión del corretaje tradicional con las mecánicas de una **Red de Mercadeo (Marketing Multinivel/Afiliados)** aplicadas a propiedades físicas:

### 3.1 El Catálogo Doble (Tienda Web)
El sitio web (`vecy.co`) expone dos interfaces públicas:
*   **Tienda de Inmuebles**: Catálogo donde clientes y agentes ven propiedades en venta y arriendo con excelente material audiovisual y especificaciones técnicas.
*   **Tienda de Requerimientos**: Catálogo público donde los vendedores y agentes de la red pueden ver qué presupuestos y características están buscando activamente los compradores en cada zona, permitiendo ofrecer propiedades directamente al cliente que ya tiene la plata en mano.

### 3.2 Interacciones y Botones de Acción
Dentro del Catálogo, cada ficha de inmueble cuenta con dos opciones según la naturaleza del visitante:

#### A. Botón "Agendar Visita" (Para Clientes Directos)
*   *Destinatario*: Compradores finales, inversionistas o arrendatarios.
*   *Función*: Abre un flujo directo para seleccionar fecha y hora de visita, el cual es asignado al corredor que captó el inmueble para su acompañamiento.

#### B. Botón "Participar en Promoción" (Para Agentes de la Red)
*   *Destinatario*: Asesores independientes que pertenecen a la Red Colaborativa.
*   *Función*: Permite al agente sumarse a la promoción del inmueble. El sistema le genera un enlace personalizado y rastreable (**Dossier Web** o **Ficha Técnica Web** de Marca Blanca) con las fotos y videos de la propiedad. El agente comparte este link en sus redes sociales, blogs o WhatsApp. Si se concreta una venta gracias a la difusión de la red, los participantes reciben regalías económicas.

---

## 4. ESQUEMA DE COMISIONES Y REPARTO DE REGALÍAS: EL MODELO COLABORATIVO 40 / 20 / 40

Para incentivar la cooperación masiva, erradicar las tercerías deshonestas y multiplicar la velocidad de cierre, VECY BIENES RAÍCES establece una distribución de comisiones transparente, matemática y altamente motivadora sobre el total de la comisión cobrada (habitualmente el **3% del valor final de venta** o **1 canon de arrendamiento mensual**):

```
       [ Comisión Total Cobrada (3% de Venta o 1 Canon de Arriendo) ]
                                      │
          ┌───────────────────────────┼───────────────────────────┐
          ▼                           ▼                           ▼
[ Captador del Inmueble ]       [ Bolsa del 20% ]         [ Colocador del Cliente ]
        (40%)                         │                         (40%)
                         ┌────────────┴────────────┐
                         ▼                         ▼
               [ Red Colaborativa ]       [ VECY BIENES RAÍCES ]
                      (10%)                      (10%)
```

### 4.1 Desglose del Reparto Oficial 40 / 20 / 40
1. **40% - Punta de Captación**: Para el corredor o agencia que consiguió el inmueble y lo subió al portal de VECY BIENES RAÍCES. Quien tiene la captación tiene asegurado y respetado su 40% sin riesgo de que se lo puenteen.
2. **20% - Bolsa Intermedia de Aceleración y Soporte**:
   - **10% - Bolsa de la Red Colaborativa**: Un fondo que se distribuye entre los agentes promotores de la red que viralizan el enlace parametrizado del inmueble (marca blanca) según sus puntos de engagement/clicks únicos. Esto motiva a decenas de agentes a compartir el inmueble sin pelearse la captación ni armar tercerías.
   - **10% - Plataforma VECY BIENES RAÍCES**: Retribución por la provisión tecnológica, el algoritmo de Matches de JanIA, la pasarela de pagos, los contratos inteligentes y el respaldo jurídico y notarial.
3. **40% - Punta de Colocación**: Para el corredor de la red que consiguió al comprador o arrendatario calificado, coordinó la presentación, agendó la visita a través de la plataforma y logró el cierre efectivo del negocio.

### 4.2 Por Qué el Modelo 40/20/40 Supera al 50/50 y al 100% Individual
- **Frente al 100% individual**: El agente tradicional que no comparte tarda meses o años en cerrar un negocio; con el 40/20/40 multiplica su rotación y volumen mensual, cerrando negocios continuos cada 3-4 días con IA.
- **Frente al 50/50 tradicional**: El esquema 50/50 suele verse contaminado por **tercerías** (intermediarios intermedios ocultos que no aportan valor pero exigen parte de la comisión, generando desconfianza y rompiendo negociaciones). En VECY BIENES RAÍCES, las dos puntas activas (Captación 40% y Colocación 40%) están blindadas, y los promotores externos ganan del 10% de la red sin meter las manos en la negociación directa.

### 4.3 El Beneficio para el Comprador Directo en el Portal
* **¿Qué pasa si el comprador llega solo (directamente por el portal sin un agente colocador)?**
  * La comisión se mantiene igual (VECY cobra el 3%).
  * El 40% de la captación va al agente que subió el inmueble, el 10% a la Bolsa de la Red Colaborativa de esa propiedad y el 10% a VECY.
  * El **40% correspondiente a la punta colocadora se le otorga directamente al comprador final como un descuento en el precio de compra del inmueble**. Esto incentiva de forma masiva a los compradores directos a buscar en el portal de VECY BIENES RAÍCES para ahorrarse dinero en la transacción.

---

## 5. TECNOLOGÍA DE RASTREO DE ENLACES Y GAMIFICACIÓN

Para distribuir justamente el **10% de la Bolsa de la Red Colaborativa**, el sistema implementa tecnología de rastreo de tráfico único y un modelo de puntuación de engagement:

### 5.1 Ficha Técnica Web de Marca Blanca (Dossier Web) con SEO Potenciado
Al hacer clic en "Participar", el agente de la red obtiene un link parametrizado (ej: `vecy.co/inmueble/apto-cedritos?ref=agente_juan`). 
* Este enlace cuenta con la marca blanca de VECY BIENES RAÍCES (protegiendo el negocio) y está optimizado con el más potente SEO dinámico (meta tags, títulos estructurados para Google) basado en los datos específicos de la propiedad.
* Esto garantiza que cuando múltiples agentes publiquen la propiedad en internet, los buscadores indexen masivamente el contenido, generando publicidad orgánica exponencial.

### 5.2 Métrica de Interacción y Mitigación de Fraude
El backend de VECY incorpora rastreadores de tráfico único:
* **Contador de Clicks/Tráfico**: El servidor registra cada click de visitante único que llega al link parametrizado.
* **Puntos de Ranking (Multiplicador, No Efectivo Directo)**: Para evitar fraudes por click-bots, los puntos acumulados actúan estrictamente como pesos relativos de ranking.
* **Liquidación Dinámica Post-Negociación**: Solo cuando el negocio se cierra y se firma la venta por el valor final acordado ($P_{final}$), la comisión real ($C_{real} = P_{final} \times 0.03$) es facturada y el 10% ($B_{real} = C_{real} \times 0.10$) ingresa a la bolsa de la red.
* **Fórmula de Conversión Dinámica**: El backend calcula el valor de cada punto dividiendo la bolsa real entre el total de clicks únicos ($S$) generados por los promotores registrados: $V_{punto} = B_{real} / S$. Cada agente recibe $Pago_i = E_i \times V_{punto}$. Los puntos no respaldados por cierres reales no tienen valor monetario, eliminando el riesgo de caja para la startup y adaptándose a cualquier descuento acordado en la mesa de negociación.
* *Atracción Adicional*: Si un agente participante, al compartir en sus redes sociales, es contactado directamente por un interesado real que termina comprando la propiedad, ese agente **pasa automáticamente a ganar el 40% de la colocación (en vez de solo un pedazo del 10%)**, multiplicando exponencialmente su ganancia.

### 5.3 Control de Cupos y UI/UX en el Catálogo Web
* **Límite de Cupos**: El backend restringe a un máximo de **7 registros de agentes promotores** por cada inmueble en la tabla de relaciones de Supabase para evitar dilución.
* **Indicador Visual (Progress Line)**: La interfaz de la tarjeta de inmueble incluye una barra de progreso que indica visualmente el estado de ocupación de los cupos (ej: `3/7 cupos tomados`).
* **Bloqueo de Acción**: Al completarse los 7 cupos, el frontend cambia la barra a estado inactivo (`CUPOS COMPLETADOS`) y bloquea/deshabilita el botón de "Participar en Promoción" para ese inmueble.

---

## 6. ANÁLISIS DE FLUJOS DE REGISTRO Y ONBOARDING

Para optimizar la conversión de usuarios y el crecimiento de la red de agentes, se presentan dos enfoques de registro en el portal web para evaluación de la IA:

### Opción 1: Registro Previo Obligatorio (Closed Ecosystem)
*   *Flujo*: El visitante ingresa a `vecy.co`. Para ver cualquier catálogo (inmuebles o requerimientos), buscar en el mapa o interactuar, debe registrarse obligatoriamente con su celular y datos básicos.
*   *Pros*: Captación de leads inmediata (100% de conversión de visitantes a usuarios registrados), base de datos de agentes limpia y verificada desde el inicio, y mayor exclusividad del ecosistema.
*   *Contras*: Alta fricción de ingreso. Muchos visitantes se irán de la página sin registrarse si solo quieren curiosear.

### Opción 2: Registro por Acción / Acceso Público (Open Ecosystem - Recomendado)
*   *Flujo*: El sitio web, los catálogos y el mapa interactivo son **100% públicos** y accesibles. Cualquier persona puede buscar propiedades o requerimientos sin trabas. Sin embargo, en el momento exacto en que un agente decide dar clic en **"Participar en Promoción"** para obtener su link rastreable, o un cliente da clic en **"Agendar Visita"**, el sistema abre un pop-up de registro obligatorio e inmediato.
*   *Pros*: Fricción cero de entrada, indexación SEO de las páginas en Google excelente (los buscadores pueden rastrear todo el catálogo público), y los agentes se registran motivados por una recompensa clara (obtener el link de promoción).
*   *Contras*: Muchos usuarios verán los inmuebles sin registrarse en la plataforma, pero la conversión final se da en las interacciones comerciales reales.

---

## 7. EL ROL DE JANIA, LÓGICA DE COMPORTAMIENTO Y CANAL DE WHATSAPP

El scraping y procesamiento de WhatsApp sigue siendo la principal vía de ingesta. No obstante, JanIA no actúa como un bot parametrizado clásico, sino como una **IA Cognitiva con Libre Albedrío y Raciocinio** enmarcada bajo estrictos controles operativos.

### 7.1 Identidad Cognitiva y Libre Albedrío (Cero Respuestas Guionizadas)
*   **Personalidad y Raciocinio**: JanIA no utiliza plantillas ni guiones robóticos predeterminados. Responde utilizando un modelo de lenguaje (LLM) con directrices cognitivas de lógica de negocios, capacidad matemática y discernimiento profesional.
*   **Enfoque de Negocios**: JanIA posee un conocimiento amplio en diversos temas, pero su libre albedrío está guiado para mantener las conversaciones estrictamente enfocadas en el área inmobiliaria, legal, de avalúos y transaccional. Si un usuario intenta desviar el tema, ella responderá brevemente con cortesía y reconducirá la conversación con elegancia hacia los bienes raíces.

### 7.2 Permisos y Reglas por Grupos Autorizados (Número +573166569719)
JanIA solo opera activamente en los 3 grupos oficiales donde es administradora. En cualquier otro grupo, permanece en **silencio absoluto** (solo escucha y extrae información).

1.  **Grupo 1: 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗨𝗘𝗕𝗟𝗘𝗦 𝗡𝗘𝗧𝗪𝗢𝗥𝗞**
    *   *Comportamiento*: **Silencio absoluto para preguntas y respuestas**. JanIA tiene prohibido responder preguntas en texto o en audio. Solo lee, extrae información y reacciona exclusivamente con los emojis correspondientes (👍/📌).
    *   *Excepción*: Puede enviar los audios de motivación libres previamente programados, únicamente en los días y horarios correspondientes establecidos.
2.  **Grupo 2: 𝗩𝗘𝗖𝗬: 𝗦𝗢𝗣𝗢𝗥𝗧𝗘 𝗟𝗘𝗚𝗔𝗟, 𝗧𝗥𝗜𝗕𝗨𝗧𝗔𝗥𝗜𝗢 𝗬 𝗔𝗩𝗔𝗟Ú𝗢𝗦**
    *   *Comportamiento*: **Conversación activa (Texto/Audio)**. Responde por escrito o en notas de voz según lo consultado por los usuarios en temas de:
        *   *Consultas Legales e Inmobiliarias*: Dudas legales, contratos, conflictos en negociaciones, disputas entre agentes, y temas tributarios.
        *   *Promesas de Compraventa*: Capacidad de redactar o corregir borradores de contratos y promesas directamente por texto.
        *   *Estudio de Títulos*: Capacidad de realizar análisis jurídicos básicos de una propiedad. Puede hacer preguntas de aclaración, solicitar documentos PDF o imágenes (como el Certificado de Tradición y Libertad o el recibo predial del año en curso), leer y extraer sus datos/metadatos, analizarlos y generar un informe analítico escrito detallado.
        *   *Guías y Trámites*: Guiar paso a paso al usuario en cómo realizar trámites virtuales (ej: solicitar un Certificado de Tradición y Libertad en páginas estatales, descargar el impuesto predial por internet o firmar documentos digitalmente con validez plena en Colombia a través del portal de Autenticación Digital Ciudadana: `https://autenticaciondigital.and.gov.co/`).
        *   *Avalúos y Estudios de Mercado*: Realizar estudios de tasación de precios, reportar el valor comercial del metro cuadrado en zonas o barrios específicos de Colombia, y emitir reportes comparativos detallados (únicamente por escrito).
        *   *Investigación Activa*: JanIA puede navegar por internet mediante búsqueda web para resolver vacíos de información o cotejar datos inmobiliarios/legales antes de emitir su informe final.
3.  **Grupo 3: 𝗣𝗥𝗢𝗬𝗘𝗖𝗧𝗢 "𝗩𝗲𝗰𝘆 𝗡𝗲𝘁𝘄𝗼𝗿𝗸"**
    *   *Comportamiento*: **Conversación activa (Texto/Audio)**. Responde dudas operativas del portal, la bolsa colaborativa y el roadmap.

*   **Restricción Horaria (Silencio Nocturno)**: Los audios motivacionales y mensajes interactivos de JanIA en los grupos 1, 2 y 3 se desactivan estrictamente **de 10:30 PM a 5:00 AM** para respetar el sueño de los usuarios. La ingesta y geocodificación silenciosa en la base de datos sigue operando las 24 horas del día.

### 7.3 Extracción Indiscriminada y Regla de Upsert en Supabase
*   **Inmuebles y Requerimientos Incompletos**: JanIA extrae *toda* publicación clasificada como oferta o demanda de WhatsApp, sin importar si faltan datos esenciales. Si reacciona en WhatsApp, lo sube de inmediato a Supabase.
*   **Upsert Automático (Actualizaciones)**: Si un inmueble o requerimiento se re-publica, Supabase aplica un **Upsert** (`ON CONFLICT (id) DO UPDATE`), actualizando los campos correspondientes, refrescando la fecha del post y eliminando o actualizando las coincidencias (matches) anteriores en cascada.
*   **Lugar de Matches**: De ahora en adelante, los Matches o coincidencias **se reportan únicamente en la página web de coincidencias** (nunca por WhatsApp). Solo se guardan y muestran coincidencias que cumplan con un umbral de afinidad del **85%, 90%, 95% o 100% (match perfecto)**, aplicando estrictamente los filtros geográficos, de tipo de negocio, de estrato y de precios máximos (datos en duro).

### 7.4 Protocolo de Coexistencia en Chats Privados (DMs) y Advertencia de Anti-Ban
*   **Aclaración sobre el Blindaje contra Bloqueos**:
    > [!IMPORTANT]
    > **Advertencia de Viabilidad Financiera y Técnica**: Baileys (la librería WebSocket de WhatsApp) **no se puede blindar por código contra los reportes de spam de Meta**. Si la IA (o un humano) envía un mensaje directo (DM) a un contacto desconocido (que no tiene guardado nuestro número en sus contactos), WhatsApp muestra un banner gigante al usuario: *"¿Reportar como Spam o Bloquear?"*. Si 3 o 5 usuarios pulsan "Reportar", el número será baneado permanentemente de forma automática en los servidores de Meta, independientemente de Baileys.
*   **Protocolo de Prevención de Bloqueos en DMs**:
    *   **Iniciación Humana**: Si Jani, Eduardo o JanIA deciden iniciar un chat directo (DM) con un número desconocido, el sistema debe ralentizar los envíos (delays aleatorios de 20-40 segundos) y usar patrones conversacionales humanos.
    *   **Prioridad Humana**: Si un agente humano interviene en un DM con un cliente, JanIA se desactiva de inmediato para ese número de teléfono y guarda silencio absoluto.
    *   **Prioridad IA**: Si JanIA habla primero por DM para responder a un match relevante y el usuario responde, JanIA continúa. Pero en el instante en que el agente humano escriba un mensaje, JanIA se silencia automáticamente y se retira de la conversación.

---

## 8. MAPA INTERACTIVO DE COLOMBIA Y COINCIDENCIAS AL 100%

Una sección clave del portal web será el **Mapa Transaccional en Tiempo Real**:
*   Un mapa interactivo georeferenciado de Colombia que muestra la actividad del mercado de corretaje de VECY Network.
*   Para evitar ruido visual y saturación, el mapa se enfocará en mostrar **coincidencias perfectas (Matches del 100%)** detectadas por el sistema en cada zona geográfica.
*   Muestra marcadores dinámicos que indican cuántos cruces exitosos se han dado en cada barrio o localidad de ciudades principales (ej: Bogotá, Cali, Medellín), demostrando visualmente el dinamismo y efectividad del ecosistema.

---

## 9. PROPUESTA EVOLUTIVA DEL SISTEMA (DEJAR, ELIMINAR, CREAR)

### 🟢 Qué Dejar (Fortalezas Técnicas)
1.  **Conexión Baileys native WebSocket**: Proporciona una escucha estable, liviana y eficiente de los grupos de WhatsApp en el VPS sin Puppeteer.
2.  **Motor de Matching MIC**: El balance de filtros duros para geocodificación catastral colombiana y pesos flexibles cualitativos.
3.  **DM Shield de Privacidad**: El bloqueo absoluto de mensajes directos salientes desde la IA a clientes, eliminando el riesgo de baneos de WhatsApp por interacción simultánea.

### 🔴 Qué Eliminar (Optimización y Limpieza de Código)
1.  **Archivos Basura en la Raíz**:
    *   `vecy-network - Acceso directo.lnk` (Acceso directo de Windows inútil en Linux/Servidor VPS).
    *   `error_facebook.png` (Captura de pantalla temporal de un error).
    *   `extracted_request.txt` (Volcado de texto de depuración).
    *   `jania_diagnostico_match_engine.html` (Diagnóstico temporal).
    *   `qr-match.png` (Imagen de código QR vieja generada en caliente).
2.  **Duplicados y Basura en `VECY_CORE_PROYECTO/`**:
    *   `flujo_proactive_supabase (1).md` (Duplicado exacto de `flujo_proactive_supabase.md`).
    *   `6 (1). Estrategia de Monetización y Contingencia...` (Duplicado de la versión principal).
    *   `pasted_content.txt` y `pasted_content_2.txt` (Textos temporales pegados).
    *   *Propuesta*: Conservar únicamente las versiones oficiales limpias, y consolidar los documentos de diseño antiguos dentro de este dossier.
3.  **Depuración de `scratch/`**:
    *   Esta carpeta contiene más de 50 scripts de testing individuales (ej: `check_cristina.ts`, `inspect_chico.ts`). Aunque están en `.gitignore`, deben borrarse o moverse a una carpeta comprimida `.zip` en local para evitar clutter de archivos.
    *   **Crítico**: Eliminar `google-service-account.json` de la carpeta scratch local/remota y parametrizar sus credenciales por variables de entorno para evitar filtraciones de seguridad.
4.  **Aviso de Matches y Audios Automáticos de WhatsApp**:
    *   Eliminar el envío de alertas de matches al WhatsApp de Jani/Eduardo y los audios generados por TTS en frío a grupos masivos. Todo debe trasladarse a la interfaz web.
5.  **Excepción: Carpeta `client/src/components/agenda-pro` (MANTENER y REFACTORIZAR)**:
    *   *Análisis*: Aunque los archivos dentro de esta carpeta están en formato JavaScript tradicional (`.jsx` / `.js`) y no TypeScript, **no debemos eliminar esta carpeta**. La página `client/src/pages/Agenda.tsx` utiliza activamente `AgendaForm` y `GraciasScreen` de este módulo para el agendamiento de visitas. Se debe mantener, sugiriendo su posterior refactorización a TypeScript (`.tsx`) para unificar la base de código.

    4.  **Shared Inbox (Buzón de Intervención Humana)**: Panel web administrativo para que el equipo humano (Jani Alves) responda chats privados de WhatsApp centralizadamente desde la plataforma.

---

## 10. CHANGELOG TÉCNICO Y DECISIONES DE ARQUITECTURA

> **Changelog histórico archivado (`≤ v34.93.0`):** Todo el detalle técnico previo a `v34.94.0` se conserva íntegro en [`archivo_historico/vecy_network_technical_dossier_changelog_hasta_v34_93.md`](file:///home/eddu/Proyectos/vecy-network/VECY_CORE_PROYECTO/documentos_maestros/archivo_historico/vecy_network_technical_dossier_changelog_hasta_v34_93.md).

### Hitos históricos preservados para trazabilidad y regresión
- **`v33.14.0` (2026-10-16):** Presencia continua Baileys, desacople de línea bróker oficial VECY (`+573166569719`) y cognición universal de señales cortas/stickers.
- **`v33.13.0` (2026-10-15):** Doctrina de saludo horario universal, cero `"Hola"` aislado y cierre cordial en DM.
