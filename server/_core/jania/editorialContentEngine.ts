/**
 * VECY NETWORK — MOTOR EDITORIAL DINÁMICO SIN REPETICIONES (v34.55)
 *
 * Resuelve la repetición mensual/semanal de publicaciones en Canal Oficial y Grupos:
 *  1. Biblioteca curricular de 36 temas reales en 12 pilares (técnicas jurídicas, ventas,
 *     marketing, publicación perfecta para Match 85%-100%, casos reales, tutoriales de
 *     trámites, reglas/sanciones de grupos y guía completa de vecygroup.com + JanIA).
 *  2. Rotación por día del año + año con filtro anti-repetición de 60 días contra PostgreSQL.
 *  3. Inyección anonimizada de necesidades reales recientes de la red y contexto noticioso real.
 *  4. Rotación semanal para los viernes (adiós al comunicado idéntico repetido) y 6 plantillas
 *     variadas de teaser en Grupos 2 y 3.
 */
import { desc, gte, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { requirements } from "../../../drizzle/schema";
import { OFFICIAL_GROUPS_GUIDE } from "./group1PublishingGuide";
import { VECY_OFFICIAL_GROUPS } from "../../../shared/const";

export interface EditorialTopicItem {
  key: string;
  pillar:
    | "matching_publicacion"
    | "tecnica_juridica"
    | "ventas_negociacion"
    | "marketing_proptech"
    | "tutorial_tramites"
    | "casos_gestion"
    | "reglas_grupos"
    | "ecosistema_vecy";
  topicTitle: string;
  themeKey: string;
  angle: string;
  searchQuery: string;
  teaserQuestion: string;
}

export const EDITORIAL_TOPICS_LIBRARY: EditorialTopicItem[] = [
  {
    key: "matching_exact_alcobas_area",
    pillar: "matching_publicacion",
    topicTitle: "Cómo Publicar para Lograr Match 85%–100% Sin Descarte",
    themeKey: "tecnica_publicacion",
    angle:
      "Explica por qué nuestro motor exige coincidencia exacta en alcobas (1=1), área construida >= mínima, baños/garajes >= y canon separado de administración.",
    searchQuery: "demanda vivienda características clave compradores Colombia 2026",
    teaserQuestion:
      "¿Cuántos negocios se pierden solo por omitir m² o mezclar administración en el canon?",
  },
  {
    key: "matching_demandas_completas",
    pillar: "matching_publicacion",
    topicTitle: "Anatomía de un Requerimiento Ganador en Tienda Demandas",
    themeKey: "tecnica_demanda",
    angle:
      `Guía práctica para redactar requerimientos en ${VECY_OFFICIAL_GROUPS.grupo1.name} o vecygroup.com/demandas con barrio exacto, presupuesto real, forma de pago y vigencia de 15 días.`,
    searchQuery: "tendencias búsqueda vivienda usada arriendo compra Colombia",
    teaserQuestion:
      "Cuando publicas un cliente buscando inmueble, ¿incluyes rango real y forma de pago?",
  },
  {
    key: "juridico_ctl_falsa_tradicion",
    pillar: "tecnica_juridica",
    topicTitle: "Cómo Detectar Falsa Tradición (Cód. 0600) Antes de Ofertar",
    themeKey: "juridico_notarial",
    angle:
      "Pasos claros para leer las anotaciones de un Certificado de Tradición y Libertad (SNR) en 10–20 años y cómo JanIA lo audita gratis por WhatsApp o Web.",
    searchQuery: "certificado tradición y libertad falsa tradición riesgos compraventa Colombia",
    teaserQuestion:
      "¿Alguna vez se te cayó una promesa en notaría por revisar tarde el CTL?",
  },
  {
    key: "juridico_arras_vs_penal",
    pillar: "tecnica_juridica",
    topicTitle: "Arras Confirmatorias vs. Retractatorias vs. Cláusula Penal",
    themeKey: "juridico_arras",
    angle:
      "Errores costosos al redactar promesas de compraventa: cuándo el comprador puede retractarse perdiendo las arras y cuándo exigir cumplimiento forzoso.",
    searchQuery: "arras retractatorias cláusula penal promesa compraventa jurisprudencia Colombia",
    teaserQuestion:
      "En tus promesas de compraventa, ¿usas arras retractatorias o confirmación con cláusula penal?",
  },
  {
    key: "juridico_ley_820_restitucion",
    pillar: "tecnica_juridica",
    topicTitle: "Terminación y Restitución de Arriendo Vivienda (Ley 820)",
    themeKey: "juridico_arrendamiento",
    angle:
      "Plazos legales exactos de preaviso (3 meses antes de prórroga), causales válidas e indemnización de 3 cánones sin perder seguridad jurídica.",
    searchQuery: "Ley 820 de 2003 terminación contrato arrendamiento vivienda Colombia",
    teaserQuestion:
      "¿Qué duda te hacen más seguido los propietarios sobre preavisos en Ley 820?",
  },
  {
    key: "juridico_rph_ley_675_airbnb",
    pillar: "tecnica_juridica",
    topicTitle: "Rentas Cortas, Airbnb y RNT en Propiedad Horizontal (Ley 675)",
    themeKey: "propiedad_horizontal",
    angle:
      "Cómo validar el Reglamento de Propiedad Horizontal antes de prometer rentabilidad turística, evitando multas de asamblea y bloqueos de ingreso.",
    searchQuery: "propiedad horizontal vivienda turística Airbnb RNT Ley 675 Colombia",
    teaserQuestion:
      "¿Cómo verificas si un edificio realmente permite renta corta antes de ofrecerlo?",
  },
  {
    key: "ventas_propietario_sin_corretaje",
    pillar: "ventas_negociacion",
    topicTitle: "Cómo Manejar al Propietario que Evita Firmar Corretaje",
    themeKey: "etica_corretaje",
    angle:
      "Fórmula de 3 pasos: valor previo demostrable, autorización digital verificable por correo/Ley 527 de 1999 y saber retirarse a tiempo para evitar pleitos.",
    searchQuery: "contrato corretaje inmobiliario autorización venta seguridad jurídica Colombia",
    teaserQuestion:
      "¿Cuál es tu mejor argumento cuando un propietario te dice 'tráeme el cliente primero y luego firmamos'?",
  },
  {
    key: "ventas_perfilamiento_comprador",
    pillar: "ventas_negociacion",
    topicTitle: "5 Preguntas para Calificar Compradores Antes de Mostrar",
    themeKey: "arrendamiento_perfilamiento",
    angle:
      "Filtra curiosos y protege el tiempo del captador validando preaprobación hipotecaria, cuota inicial líquida, tiempos de mudanza y tomadores de decisión.",
    searchQuery: "perfilamiento comprador crédito hipotecario vivienda Colombia",
    teaserQuestion:
      "¿Qué pregunta nunca falta en tu filtro antes de coordinar una visita presencial?",
  },
  {
    key: "marketing_swap_test_aida",
    pillar: "marketing_proptech",
    topicTitle: "Adiós al 'Lindo Apto': Método AIDA y Swap Test en Fichas",
    themeKey: "marketing_fotografia",
    angle:
      "Cómo reemplazar clichés vacíos por beneficios concretos (orientación solar, metraje útil, conectividad y perfil de comprador ideal ICP) con ayuda de JanIA.",
    searchQuery: "copywriting inmobiliario marketing digital ventas bienes raíces",
    teaserQuestion:
      "Si intercambias la descripción de tu inmueble por la de otro edificio, ¿se nota la diferencia?",
  },
  {
    key: "marketing_marca_blanca_cerorastro",
    pillar: "marketing_proptech",
    topicTitle: "Fichas Marca Blanca Cero Rastro y Brochure PDF A4 en Vecy",
    themeKey: "portal_vecy",
    angle:
      "Cómo compartir inmuebles de la red sin exponer contactos externos ni perder la comisión: modos Sin Marca, Con Mi Marca y protección anti-bypass.",
    searchQuery: "estrategia marca blanca agentes inmobiliarios proptech Colombia",
    teaserQuestion:
      "¿Ya probaste enviar el Brochure PDF A4 sin marca desde vecygroup.com a tus compradores?",
  },
  {
    key: "tramite_predial_idu_bogota",
    pillar: "tutorial_tramites",
    topicTitle: "Tutorial Paso a Paso: Predial CHIP e IDU Gratis con JanIA",
    themeKey: "seguridad_identidad",
    angle:
      "Qué datos enviar por WhatsApp o Web (CHIP AAA... y cédula/NIT del titular) para descargar Predial Bogotá y Paz y Salvo IDU sin filas ni intermediarios.",
    searchQuery: "impuesto predial Bogotá CHIP IDU paz y salvo valorización",
    teaserQuestion:
      "¿Qué trámite ante Secretaría de Hacienda o IDU te quita más horas antes de escriturar?",
  },
  {
    key: "tramite_antecedentes_rues_sarlaft",
    pillar: "tutorial_tramites",
    topicTitle: "Cómo Blindar Visitas con Antecedentes, ADRES y RUES al Instante",
    themeKey: "seguridad_identidad",
    angle:
      "Buenas prácticas de verificación preventiva (Policía, Procuraduría, Contraloría, ADRES y Cámara de Comercio RUES) antes de firmar o mostrar inmuebles.",
    searchQuery: "debida diligencia compradores inmuebles SARLAFT RUES Colombia",
    teaserQuestion:
      "¿Ya verificas cédulas y empresas en RUES antes de presentar clientes de alto valor?",
  },
  {
    key: "tributario_ganancia_5000_uvt",
    pillar: "tecnica_juridica",
    topicTitle: "Cómo Ahorrar en Ganancia Ocasional con la Exención 5.000 UVT",
    themeKey: "tributario_exencion",
    angle:
      "Requisitos legales (Art. 311-1 E.T., Ley 2277/2022) para que el vendedor de vivienda no pierda dinero por desconocer cuentas AFC o reinversión.",
    searchQuery: "ganancia ocasional venta vivienda exención 5000 UVT Colombia 2026",
    teaserQuestion:
      "¿Tus clientes vendedores calculan la ganancia ocasional antes de fijar el precio final?",
  },
  {
    key: "notarial_liquidacion_50_50",
    pillar: "tutorial_tramites",
    topicTitle: "Quién Paga Qué en Escrituración: Notaría, Retención y Registro",
    themeKey: "tributario",
    angle:
      "Desglose claro en Colombia: derechos notariales 50/50, retención en la fuente 1% a cargo del vendedor y beneficencia/registro (~1.67%) del comprador.",
    searchQuery: "gastos notariales beneficencia registro compraventa Colombia 2026",
    teaserQuestion:
      "¿Tus compradores tienen claro cuánto reservar para beneficencia y registro antes de la firma?",
  },
  {
    key: "avaluo_acm_versus_catastral",
    pillar: "casos_gestion",
    topicTitle: "Por Qué el Avalúo Catastral No Sirve para Fijar Precio Comercial",
    themeKey: "avaluos_mercado",
    angle:
      "Diferencia real entre valor catastral, valor comercial por m² y estudio comparativo (ACM) por zona, antigüedad y estado de remodelación.",
    searchQuery: "diferencia avalúo catastral comercial mercado inmobiliario Colombia",
    teaserQuestion:
      "¿Cómo le explicas con argumentos al propietario cuando quiere vender muy por encima del m² del sector?",
  },
  {
    key: "pot_bogota_uso_suelo",
    pillar: "tutorial_tramites",
    topicTitle: "Antes de Vender un Lote o Casa: Edificabilidad y POT Bogotá",
    themeKey: "urbanismo_sinupot",
    angle:
      "Cómo consultar tratamientos urbanísticos, alturas, aislamientos y alertas viales con JanIA (Decreto 555 de 2021) para defender el valor real del predio.",
    searchQuery: "POT Bogotá Decreto 555 edificabilidad lotes renovación urbana",
    teaserQuestion:
      "¿Alguna vez descubriste tarde una reserva vial o restricción de uso en un lote comercial?",
  },
  {
    key: "reglas_grupos_sanciones_vecy",
    pillar: "reglas_grupos",
    topicTitle: "Reglas Claras de Nuestros 3 Grupos Oficiales y Cero Spam",
    themeKey: "modelo_colaborativo",
    angle:
      "Explica cómo participar en cada grupo. En el Grupo 1, cuenta cómo interpretar cada reacción y usa un ejemplo de anuncio con datos completos. Invita a preguntar en el Grupo 2 y a compartir propuestas en el Grupo 3.",
    searchQuery: "comunidades inmobiliarias profesionales buenas prácticas WhatsApp",
    teaserQuestion:
      "¿Tienes claro en cuál de los 3 grupos publicar un inmueble vs. consultar un tema jurídico?",
  },
  {
    key: "ecosistema_vecygroup_guia_completa",
    pillar: "ecosistema_vecy",
    topicTitle: "Todo lo que Puedes Hacer Hoy en vecygroup.com y con JanIA",
    themeKey: "vision_vecy",
    angle:
      "Recorrido completo con alto enfoque comercial: Ofertas y Demandas vigentes (<=15 días), Barra Mágica sobre la red viva, Match automático 85%–100%, modelo 40/20/40 y Bolsa 40/10/10/40, Vecy Agenda Pro, Fichas Marca Blanca, CRM, 4 plantillas web y planes claros (Gratis $0 / 3 fichas, Profesional $69.900 / 20 fichas, Inmobiliaria $129.900 / 60 fichas + Agente IA 24/7, Corporativo IA $189.900 / 150 fichas + Marca Blanca Total).",
    searchQuery: "proptech inteligencia artificial bienes raíces Colombia",
    teaserQuestion:
      "De todas las herramientas de vecygroup.com y JanIA, ¿cuál te ha ahorrado más tiempo esta semana?",
  },
  {
    key: "marketing_que_es_el_match_y_grupo1",
    pillar: "matching_publicacion",
    topicTitle: "Qué Es el MATCH de VECY y Cómo Recibir Alertas en Grupo 1",
    themeKey: "matches",
    angle:
      `Explica paso a paso con ejemplos reales qué es el MATCH efectivo (cruzar inmuebles/Ofertas con requerimientos/Demandas de todo tipo y de todo el país en segundos, 85%–100%, incluso rastreando grupos externos), cómo registrarse gratis en el Súper Portal con CRM integrado en vecygroup.com y cómo recibir alertas personalizadas #M... etiquetándote en ${VECY_OFFICIAL_GROUPS.grupo1.name}.`,
    searchQuery: "coincidencias automáticas inmobiliarias compradores vendedores Colombia",
    teaserQuestion:
      "¿Tienes hoy un inmueble sin comprador o un cliente buscando urgente para probar el MATCH?",
  },
  {
    key: "marketing_planes_vecy_claros_2027",
    pillar: "ecosistema_vecy",
    topicTitle: "Planes VECY en Español: Desde Gratis ($0) Hasta Marca Blanca",
    themeKey: "portal_vecy",
    angle:
      "Comparación transparente de los 4 planes en https://vecygroup.com/planes sin mencionar competidores: Gratis ($0 · 3 fichas privadas), Profesional ($69.900 · 20 fichas públicas + web vecygroup.com/@tu-marca + botón WhatsApp), Inmobiliaria ($129.900 · Más elegido · 60 fichas + 5 colegas + Agente IA 24/7 + dominio .com/.co) y Corporativo IA ($189.900 · 150 fichas + 10 colegas + Marca Blanca Total 0 % VECY).",
    searchQuery: "herramientas digitales agentes inmobiliarios planes Colombia",
    teaserQuestion:
      "¿Qué te pesa más al elegir plataforma: sitio web propio, Agente IA 24/7 o red de MATCH?",
  },
  {
    key: "marketing_red_abierta_40_10_10_40",
    pillar: "casos_gestion",
    topicTitle: "Red Abierta 40/20/40 y Bolsa 40/10/10/40: Cero Monopolios",
    themeKey: "modelo_colaborativo",
    angle:
      "Resalta la ventaja real de VECY: red 100 % abierta (no prohíbe alianzas externas), cruce directo 40/20/40 y Bolsa Colaborativa 40/10/10/40 donde VECY solo retiene el 10 % y entrega el otro 10 % a los colegas difusores que mueven tu inmueble con fichas limpias.",
    searchQuery: "red colaborativa inmobiliaria comisiones compartidas Colombia",
    teaserQuestion:
      "¿Prefieres trabajar solo o multiplicar cierres en red abierta con colegas verificados?",
  },
  {
    key: "tutorial_superpoderes_jania_reales",
    pillar: "tutorial_tramites",
    topicTitle: "Guía Práctica: Todo lo que JanIA Sí Hace Hoy por WhatsApp",
    themeKey: "seguridad_identidad",
    angle:
      "Presenta únicamente capacidades reales y verificadas 24/7 en +57 319 291 9978: Factura Predial Bogotá (CHIP + cédula/NIT), Ficha Catastral IDECA + Estrato + Metro L1, Paz y Salvo IDU, verificación ADRES/Procuraduría/Contraloría/Policía, RUES + Supersociedades, Estudio de Títulos CTL, ACM con comparables reales + UPRA/IGAC, POT Bogotá, Minutas PDF y Fichas Marca Blanca.",
    searchQuery: "inteligencia artificial trámites inmobiliarios verificación Colombia",
    teaserQuestion:
      "¿Ya probaste pedirle a JanIA un Predial, un RUES, un CTL o un ACM por WhatsApp?",
  },
  {
    key: "casos_anti_bypass_proteccion",
    pillar: "casos_gestion",
    topicTitle: "Cómo Blindamos Cada Operación Contra el Salto de Comisión",
    themeKey: "etica_corretaje",
    angle:
      "Por qué aislamos flyers y teléfonos externos en bóveda privada, verificamos identidad en Vecy Agenda Pro y respaldamos cada cierre con trazabilidad Ley 527.",
    searchQuery: "protección comisión corretaje inmobiliario contrato digital Colombia",
    teaserQuestion:
      "¿Qué medidas tomas hoy para evitar que propietario y comprador se salten tu gestión?",
  },
  {
    key: "ventas_bodegas_locales_industria",
    pillar: "ventas_negociacion",
    topicTitle: "Qué Exigen las Empresas al Arrendar Bodegas y Oficinas",
    themeKey: "avaluos_mercado",
    angle:
      "Datos que nunca pueden faltar al publicar activos corporativos: altura libre, carga eléctrica (kVA), resistencia de piso, uso de suelo e IVA en canon comercial.",
    searchQuery: "mercado bodegas locales comerciales arrendamiento Colombia 2026",
    teaserQuestion:
      "¿Incluyes capacidad eléctrica y altura libre cuando captas bodegas o locales?",
  },
  {
    key: "finanzas_hipoteca_vs_leasing",
    pillar: "ventas_negociacion",
    topicTitle: "Crédito Hipotecario vs. Leasing Habitacional: Cómo Asesorar",
    themeKey: "creditos_subsidios",
    angle:
      "Diferencias prácticas de LTV (70% vs. 80%–85%), opción de compra, beneficios tributarios y cómo usar la calculadora ROI de JanIA antes de ofertar.",
    searchQuery: "tasas crédito hipotecario leasing habitacional bancos Colombia 2026",
    teaserQuestion:
      "¿Tus compradores comparan cuota en UVR vs. pesos y leasing antes de radicar crédito?",
  },
  {
    key: "juridico_desenglobe_sucesion",
    pillar: "tecnica_juridica",
    topicTitle: "Inmuebles en Sucesión o Sin Desenglobe: Cómo No Perder el Cierre",
    themeKey: "juridico_sucesion",
    angle:
      "Checklist jurídico preventivo cuando firman varios herederos, hay afectación a vivienda familiar o falta reglamento/desenglobe antes de escriturar.",
    searchQuery: "compraventa inmueble sucesión afectación vivienda familiar Colombia",
    teaserQuestion:
      "¿Has tenido negocios frenados por falta de firma de cónyuge o sucesión abierta?",
  },
  {
    key: "matching_vigencia_15_dias",
    pillar: "matching_publicacion",
    topicTitle: "Por Qué Renovamos Ofertas y Demandas Cada 15 Días en VECY",
    themeKey: "portal_vecy",
    angle:
      "Cero inventario fantasma: cómo mantener tus inmuebles y búsquedas activas actualizándolas o publicándolas directo en vecygroup.com para prioridad en Match.",
    searchQuery: "calidad inventario portales inmobiliarios inmuebles vigentes",
    teaserQuestion:
      "¿Cada cuánto depuras los inmuebles vendidos o arrendados de tu portafolio?",
  },
  {
    key: "casos_firma_electronica_ley_527",
    pillar: "casos_gestion",
    topicTitle: "Firma Electrónica Gratis y Válida en Colombia (Ley 527/1999)",
    themeKey: "ecologia_cero_papel",
    angle:
      "Cómo firmar contratos de corretaje, cartas de presentación y acuerdos 40/20/40 desde el celular con código OTP y trazabilidad jurídica sin imprimir papel.",
    searchQuery: "firma electrónica validez legal contratos inmobiliarios Ley 527 Colombia",
    teaserQuestion:
      "¿Sigues imprimiendo contratos o ya cierras acuerdos digitales el mismo día?",
  },
];

export interface EditorialCommunityInsights {
  summaryBlock: string;
  activeRequirements7d: number;
  topZones: string[];
  topTypes: string[];
}

function normalizeForSimilarity(raw: string): Set<string> {
  const stopWords = new Set([
    "como", "para", "sobre", "entre", "desde", "hasta", "donde", "cuando", "quien",
    "cual", "esto", "esta", "unos", "unas", "del", "las", "los", "con", "sin",
    "por", "que", "una", "vecy", "jania", "colombia", "bienes", "raices",
  ]);
  const tokens = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));
  return new Set(tokens);
}

function isTopicSimilarToHistory(candidateTitle: string, recentTitles: string[]): boolean {
  const candNorm = candidateTitle
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const candSet = normalizeForSimilarity(candidateTitle);

  for (const prev of recentTitles) {
    const prevNorm = String(prev || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
    if (!prevNorm) continue;
    if (prevNorm === candNorm || prevNorm.includes(candNorm) || candNorm.includes(prevNorm)) {
      return true;
    }
    const prevSet = normalizeForSimilarity(prev);
    if (candSet.size === 0 || prevSet.size === 0) continue;
    let overlap = 0;
    candSet.forEach((tok) => {
      if (prevSet.has(tok)) overlap += 1;
    });
    const unionSize = new Set([...candSet, ...prevSet]).size;
    if (unionSize > 0 && overlap / unionSize >= 0.45) {
      return true;
    }
  }
  return false;
}

export function getBogotaDayOfYear(d = new Date()): number {
  const bogota = new Date(d.toLocaleString("en-US", { timeZone: "America/Bogota" }));
  const start = new Date(bogota.getFullYear(), 0, 0);
  const diff = bogota.getTime() - start.getTime();
  return Math.max(1, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

/**
 * Selecciona un tema editorial único rotando por día del año y saltando cualquier tema
 * similar publicado en los últimos 60 días (evita repetir publicaciones mes a mes).
 */
export function selectNonRepeatingEditorialTopic(
  recentTitles: string[] = [],
  date = new Date(),
): EditorialTopicItem {
  const bogota = new Date(date.toLocaleString("en-US", { timeZone: "America/Bogota" }));
  const dayOfYear = getBogotaDayOfYear(date);
  const startIdx = (dayOfYear + bogota.getFullYear() * 7) % EDITORIAL_TOPICS_LIBRARY.length;

  for (let offset = 0; offset < EDITORIAL_TOPICS_LIBRARY.length; offset++) {
    const idx = (startIdx + offset) % EDITORIAL_TOPICS_LIBRARY.length;
    const candidate = EDITORIAL_TOPICS_LIBRARY[idx];
    if (!isTopicSimilarToHistory(candidate.topicTitle, recentTitles)) {
      return candidate;
    }
  }

  return EDITORIAL_TOPICS_LIBRARY[startIdx];
}

/**
 * Consulta necesidades y búsquedas reales de la última semana (100% anonimizadas)
 * para inspirar el contenido diario en casos reales del gremio.
 */
export async function gatherLiveCommunityInsightsForEditorial(
  dbOverride?: any,
): Promise<EditorialCommunityInsights> {
  if (process.env.NODE_ENV === "test" && !dbOverride) {
    return { summaryBlock: "", activeRequirements7d: 0, topZones: [], topTypes: [] };
  }
  try {
    const db = dbOverride ?? (await getDb());
    if (!db) return { summaryBlock: "", activeRequirements7d: 0, topZones: [], topTypes: [] };

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({
        tipo: requirements.tipoInmuebleDeseado,
        negocio: requirements.tipoNegocioDeseado,
        zona: requirements.zonaDeseada,
        ciudad: requirements.ciudadDeseada,
        presupuesto: requirements.presupuestoMax,
      })
      .from(requirements)
      .where(gte(requirements.createdAt, sevenDaysAgo))
      .orderBy(desc(requirements.id))
      .limit(80);

    if (!rows || rows.length === 0) {
      return { summaryBlock: "", activeRequirements7d: 0, topZones: [], topTypes: [] };
    }

    const zoneCount = new Map<string, number>();
    const typeCount = new Map<string, number>();
    for (const r of rows) {
      const z = String(r.zona || r.ciudad || "").trim();
      if (z && z.toLowerCase() !== "n/e") {
        zoneCount.set(z, (zoneCount.get(z) || 0) + 1);
      }
      const t = String(r.tipo || "").trim();
      if (t) {
        typeCount.set(t, (typeCount.get(t) || 0) + 1);
      }
    }

    const topZones = Array.from(zoneCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => k);
    const topTypes = Array.from(typeCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => k);

    const summaryBlock =
      `[MUESTRA ANONIMIZADA DE LA RED (ÚLTIMOS 7 DÍAS)]: ` +
      `${rows.length} registros recientes de búsqueda revisados` +
      (topTypes.length > 0 ? ` | Tipologías más mencionadas en la muestra: ${topTypes.join(", ")}` : "") +
      (topZones.length > 0 ? ` | Zonas más mencionadas en la muestra: ${topZones.join(", ")}` : "") +
      `. Si citas la cifra, descríbela como una muestra de registros revisados, nunca como el total de búsquedas activas. No reveles nombres ni teléfonos.`;

    return { summaryBlock, activeRequirements7d: rows.length, topZones, topTypes };
  } catch {
    return { summaryBlock: "", activeRequirements7d: 0, topZones: [], topTypes: [] };
  }
}

/**
 * Busca contexto noticioso real del sector inmobiliario colombiano en fuentes confiables
 * con timeout estricto de 4.5s para no bloquear el cron ni generar costos pagados.
 */
export async function fetchRealEstateNewsContextSafe(topicQuery: string): Promise<string> {
  if (process.env.NODE_ENV === "test") return "";
  try {
    const { searchWebGrounding } = await import("../scraper");
    const enrichedQuery = `${topicQuery} site:camacol.co OR site:fedelonjas.org.co OR site:larepublica.co OR site:portafolio.co OR Colombia inmobiliario`;
    const res = await Promise.race([
      searchWebGrounding(enrichedQuery, 1500),
      new Promise<{ success: false; summary: string }>((resolve) =>
        setTimeout(() => resolve({ success: false, summary: "" }), 4500),
      ),
    ]);
    if (res && res.success && res.summary) {
      return `[FUENTES EXTERNAS DEL SECTOR INMOBILIARIO COLOMBIANO]: ${res.summary.slice(0, 900)}`;
    }
  } catch {
    // Opcional no bloqueante
  }
  return "";
}

/**
 * Genera micro-ganchos variados (6 estilos rotativos) para Grupos 2 y 3 con enlaces vecygroup.com.
 */
export function buildVariedGroupTeaser(params: {
  topicTitle: string;
  teaserQuestion: string;
  channelUrl: string;
  dayOfYear?: number;
}): string {
  const day = params.dayOfYear ?? getBogotaDayOfYear();
  const variant = day % 6;

  switch (variant) {
    case 0:
      return (
        `💡 *TEMA PRÁCTICO DE HOY EN EL CANAL OFICIAL DE VECY BIENES RAÍCES:* ${params.topicTitle}\n\n` +
        `Llévate el paso a paso para cerrar más rápido y *regístrate gratis en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo* 👉 https://vecygroup.com\n\n` +
        `📰 *Léelo completo en el Canal Oficial de VECY BIENES RAÍCES:* ${params.channelUrl}\n\n` +
        `🗣️ ${params.teaserQuestion}`
      );
    case 1:
      return (
        `📌 *CLAVE DE NEGOCIO PARA CORREDORES VECY:* ${params.topicTitle}\n\n` +
        `Ya subimos el análisis completo al *Canal Oficial de VECY BIENES RAÍCES*. Además, crea tu cuenta gratis hoy en el *Súper Portal con CRM integrado y MATCH efectivo*: https://vecygroup.com\n\n` +
        `📲 *Míralo aquí:* ${params.channelUrl}\n\n` +
        `💬 ${params.teaserQuestion}`
      );
    case 2:
      return (
        `⚖️ *BLINDA TU COMISIÓN Y TU TIEMPO:* ${params.topicTitle}\n\n` +
        `Evita reprocesos y negocios perdidos. Entra al *Canal Oficial de VECY BIENES RAÍCES* y *regístrate gratis en el Súper Portal con CRM y MATCH efectivo* 👉 https://vecygroup.com\n\n` +
        `👉 *Guía completa:* ${params.channelUrl}\n\n` +
        `👇 Cuéntanos tu experiencia: ${params.teaserQuestion}`
      );
    case 3:
      return (
        `🚀 *MÁS CIERRES EN MENOS TIEMPO CON VECY:* ${params.topicTitle}\n\n` +
        `Regístrate gratis en nuestro *Súper Portal Inmobiliario con CRM integrado («Mis Inmuebles») y Búsquedas y Cruces Inteligentes con MATCH efectivo* 👉 https://vecygroup.com\n\n` +
        `🔗 *Lee la cápsula en el Canal Oficial de VECY BIENES RAÍCES:* ${params.channelUrl}\n\n` +
        `🤝 ${params.teaserQuestion}`
      );
    case 4:
      return (
        `📊 *ACTUALIDAD Y VENTAJA REAL VECY:* ${params.topicTitle}\n\n` +
        `Publicamos el análisis del día en el *Canal Oficial de VECY BIENES RAÍCES*. Prueba el *Súper Portal con CRM integrado y MATCH efectivo gratis* en https://vecygroup.com\n\n` +
        `👉 *Léelo aquí:* ${params.channelUrl}\n\n` +
        `💭 ${params.teaserQuestion}`
      );
    default:
      return (
        `🏠 *OPORTUNIDAD DEL DÍA EN VECY BIENES RAÍCES:* ${params.topicTitle}\n\n` +
        `Deja de depender de chats perdidos: *regístrate gratis en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo* 👉 https://vecygroup.com\n\n` +
        `📲 *Ver en el Canal Oficial de VECY BIENES RAÍCES:* ${params.channelUrl}\n\n` +
        `🗣️ ${params.teaserQuestion}`
      );
  }
}

export interface WeeklySpotlightEdition {
  key: string;
  topicTitle: string;
  headline: string;
  channelBody: string;
  groupTeaser: string;
}

const WEEKLY_SPOTLIGHTS: WeeklySpotlightEdition[] = [
  {
    key: "guia_completa_vecygroup",
    topicTitle: "Guía Completa: Qué Es vecygroup.com y Cómo Multiplica Tus Cierres",
    headline: "🌐 *CÓMO FUNCIONA VECY BIENES RAÍCES EN vecygroup.com*",
    channelBody:
      `¿Quieres saber cómo aprovechar al 100% nuestro ecosistema y escalar tus cierres?\n\n` +
      `✅ *Súper Portal + CRM integrado («Mis Inmuebles») + Tiendas Vivas (/ofertas y /demandas):* Inventario fresco (≤ 15 días), Barra Mágica sobre la red viva y blindaje anti-bypass.\n` +
      `✅ *Motor de MATCH efectivo (85 %–100 %):* Cruza inmuebles y búsquedas de todo tipo y de todo Colombia —incluso rastreando grupos externos—; en *${VECY_OFFICIAL_GROUPS.grupo1.name}* te etiquetamos con código *#M...*.\n` +
      `✅ *Red Abierta 40/20/40 y Bolsa 40/10/10/40:* VECY solo retiene el 10 % en Bolsa (el otro 10 % es para colegas difusores).\n` +
      `✅ *Planes en español:* Gratis ($0 · 3 fichas), Profesional ($69.900 · 20 fichas + web propia), Inmobiliaria ($129.900 · 60 fichas + 5 colegas + Agente IA 24/7 + dominio .com/.co) y Corporativo IA ($189.900 · 150 fichas + 10 colegas + Marca Blanca Total) en https://vecygroup.com/planes.`,
    groupTeaser:
      `🌐 *REGÍSTRATE GRATIS EN NUESTRO SÚPER PORTAL CON CRM Y MATCH EFECTIVO:*\nHoy publicamos en el *Canal Oficial de VECY BIENES RAÍCES* la guía paso a paso de Ofertas, Demandas, MATCH 85 %–100 %, Bolsa 40/10/10/40 y planes 👉`,
  },
  {
    key: "tutorial_tramites_gratis_jania",
    topicTitle: "Tutorial Viernes: Trámites Gratuitos 24/7 con JanIA en WhatsApp y Web",
    headline: "🛡️ *TRÁMITES Y CONSULTAS OFICIALES GRATIS 24/7 CON JANIA*",
    channelBody:
      `Cierra negocios seguros este fin de semana pidiendo por WhatsApp (+57 319 291 9978) o Chat Web en https://vecygroup.com/jania:\n\n` +
      `• *Factura Predial Bogotá e IDU:* Envía el CHIP AAA... y cédula/NIT del titular (o solo CHIP para Ficha Catastral IDECA + Estrato + Metro L1).\n` +
      `• *Validación de Identidad y ADRES / Antecedentes:* Envía el número de cédula antes de mostrar un inmueble (ADRES, Procuraduría, Contraloría y Policía).\n` +
      `• *Empresas RUES / NIT + Supersociedades, Estudio de Títulos CTL, POT Bogotá, ACM real y Gastos Notariales:* Respuesta directa y descarga en PDF.`,
    groupTeaser:
      `🛡️ *¿VAS A MOSTRAR O PROMESAR ESTE FIN DE SEMANA?*\nMira en el Canal cómo pedir gratis Predial, IDU, RUES, CTL y antecedentes a JanIA 👉`,
  },
  {
    key: "ficha_marca_blanca_y_brochure",
    topicTitle: "Comparte Inmuebles Sin Perder Clientes: Marca Blanca y Brochure A4",
    headline: "🎨 *MARCA BLANCA CERO RASTRO Y BROCHURE PDF A4 EN VECY*",
    channelBody:
      `Cuando compartes propiedades desde https://vecygroup.com puedes elegir 3 modos según tu estrategia:\n\n` +
      `1️⃣ *Sin Marca (/ficha/:id?mode=neutral):* 0% logos y 0% contactos externos para enviar directo a clientes o colegas.\n` +
      `2️⃣ *Con Mi Marca:* Tu logo, tus colores y tu asistente IA en tu propio micrositio.\n` +
      `3️⃣ *Brochure Técnico A4 PDF:* Listo para descargar o imprimir sin mostrar flyers ni teléfonos de terceros.`,
    groupTeaser:
      `🎨 *COMPARTE FICHAS SIN MARCA O CON TU PROPIO LOGO EN SEGUNDOS*\nTe explicamos en el Canal cómo funciona el Brochure A4 y la bóveda anti-bypass 👉`,
  },
  {
    key: "publicacion_perfecta_match",
    topicTitle: "Fórmula Exacta para Publicar Ofertas y Demandas con Match >= 85%",
    headline: "🎯 *FÓRMULA DE PUBLICACIÓN PERFECTA PARA MATCH AUTOMÁTICO*",
    channelBody:
      `Para que JanIA cruce tu publicación al instante en la Mesa de Coincidencias:\n\n` +
      `• *Alcobas exactas (1=1):* Indica siempre el número exacto.\n` +
      `• *Área real (m², ha o fanegadas)* y *barrio exacto + ciudad*.\n` +
      `• *Precio de venta o canon NETO separado de la administración*.\n` +
      `• *Tipo de negocio claro* (venta, arriendo, permuta o arriendo con opción de compra) y *parqueaderos*.`,
    groupTeaser:
      `🎯 *¿QUIERES QUE JANIA TE CRUCE COINCIDENCIAS DEL 85% AL 100% HOY MISMO?*\nRevisa la fórmula de publicación exacta en nuestro Canal Oficial 👉`,
  },
  {
    key: "reglas_claras_grupos_sanciones",
    topicTitle: "Convivencia de Alto Nivel: Reglas y Sanciones de Grupos Oficiales",
    headline: "📜 *REGLAS CLARAS DE NUESTROS 3 GRUPOS OFICIALES VECY*",
    channelBody: OFFICIAL_GROUPS_GUIDE,
    groupTeaser:
      `📜 *REGLAS CLARAS Y CERO SPAM EN LA COMUNIDAD VECY*\nHoy recordamos en el Canal el uso exacto de cada grupo y las medidas contra publicaciones ajenas al sector 👉`,
  },
  {
    key: "minutas_acm_y_marketing_ia",
    topicTitle: "Redacta Minutas PDF, Audita Copy AIDA y Calcula ACM en Minutos",
    headline: "📑 *MINUTAS PDF, AVALÚOS VIRTUALES ACM Y AUDITORÍA AIDA*",
    channelBody:
      `Desde el Chat Web de https://vecygroup.com/jania o WhatsApp (+57 319 291 9978) ahora ejecutas en vivo:\n\n` +
      `• *Minutas y Cartas con QR:* Promesa, Arriendo Ley 820, Corretaje, Terminación y Restitución.\n` +
      `• *Sondeos de Mercado ACM:* Precio sugerido por m² urbano y rural (fanegadas/hectáreas).\n` +
      `• *Auditoría Marketing AIDA + Swap Test:* Convierte textos genéricos en anuncios de alta conversión.`,
    groupTeaser:
      `📑 *¿NECESITAS UN BORRADOR DE MINUTA PDF O CALCULAR UN SONDEO ACM HOY?*\nMira en el Canal cómo pedirlos tanto en WhatsApp como en el Chat Web de vecygroup.com 👉`,
  },
];

export function selectWeeklyServicesSpotlight(
  recentTitles: string[] = [],
  date = new Date(),
): WeeklySpotlightEdition {
  const dayOfYear = getBogotaDayOfYear(date);
  const weekSlot = Math.floor(dayOfYear / 7) % WEEKLY_SPOTLIGHTS.length;
  for (let offset = 0; offset < WEEKLY_SPOTLIGHTS.length; offset++) {
    const candidate = WEEKLY_SPOTLIGHTS[(weekSlot + offset) % WEEKLY_SPOTLIGHTS.length];
    if (!isTopicSimilarToHistory(candidate.topicTitle, recentTitles)) {
      return candidate;
    }
  }
  return WEEKLY_SPOTLIGHTS[weekSlot];
}

/**
 * Guía maestra resumida de qué es vecygroup.com, qué hace JanIA y cómo ayuda al gremio.
 */
export function buildCompleteVecyAndJaniaGuide(channel: "dm" | "group" | "web" = "web"): string {
  const linkFmt = (url: string) => (channel === "web" ? url : `👉 ${url}`);
  return (
    `🏠 *¿QUÉ ES VECY BIENES RAÍCES (vecygroup.com) Y CÓMO TE AYUDA JANIA?*\n\n` +
    `Somos el ecosistema colaborativo inmobiliario de Colombia diseñado para que propietarios, agentes e inversionistas cierren negocios más rápido y sin salto de comisión:\n\n` +
    `1. *Tiendas Activas (Ofertas y Demandas ≤ 15 días):* Publica gratis inmuebles en ${linkFmt("https://vecygroup.com/ofertas")} o búsquedas de clientes en ${linkFmt("https://vecygroup.com/demandas")}, con blindaje anti-bypass (flyers y teléfonos externos protegidos en bóveda privada).\n` +
    `2. *Motor de Match 85%–100% + Modelo 40/20/40:* Cruzamos oferta y demanda con rigor (1=1 en alcobas, área ≥ mínima) y compartimos comisiones: 40% captador, 40% colocador y 20% mesa VECY (10% Bolsa Colaborativa para difusores + 10% plataforma), o 80/20 directo tras 5 días de gracia.\n` +
    `3. *Fichas Marca Blanca y Vecy Agenda Pro:* Comparte fichas 100% sin marca o con tu logo + Brochure PDF A4 y coordina visitas verificadas en ${linkFmt("https://vecygroup.com/agenda")}.\n` +
    `4. *JanIA 24/7 (WhatsApp +57 319 291 9978 y Chat Web):* Consulta catálogo, agenda visitas, liquida Predial Bogotá, IDU, antecedentes/ADRES, RUES, estudio de títulos CTL, POT Bogotá, avalúos ACM, gastos notariales, minutas PDF y marketing AIDA.\n` +
    `5. *Atención Bróker Humana:* Eduardo A. Rivera y Jani Alves en el +57 316 656 9719.`
  );
}
