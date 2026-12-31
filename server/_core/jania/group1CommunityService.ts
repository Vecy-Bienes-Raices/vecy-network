/**
 * JanIA Group 1 Community Service - VECY BIENES RAÍCES (v34.64)
 * - Operación 100% determinista a $0 COP para el Grupo 1 oficial:
 *   1. Tutorial automático para silenciar notificaciones en WhatsApp (Android y iPhone).
 *   2. Respuestas @JanIA dentro del Grupo 1 (buscador de ofertas/demandas ≤ 15 días con códigos
 *      sin contactos externos, reglas de comisiones 40/20/40 vs 50/50 directos VECY, guía #M...).
 *   3. Alertas consolidadas de MATCH (#M...) en tiempo real 24/7 con menciones azules y blindaje anti-bypass.
 *   4. Bienvenida automática por lotes cada 10 nuevos ingresos persistida en PostgreSQL.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { pendingSessions, properties, propertyMatches, propertyPublicationHistory, requirements } from "../../../drizzle/schema";
import { checkMatchArea, getMatchAreaBounds, getOfferedMatchArea, readPublishedBaths } from "../../../shared/colombianRealEstateParser";
import { readMatchStrata } from "../../../shared/matchRequiredFeatures";
import { resolveOfficialVecyGroupKey, VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { buildBlueMentionTag, GroupParticipantLike } from "./groupModerationService";
import { sanitizeMatchPublicText } from "./dmListingAndMatchService";
import { hasStrongRealEstateListingSignals } from "./heuristics";
import { getGreetingByTime } from "../whatsapp-utils";
import { getRecentGroup1PublicationMeta, hasRecentGroup1Publication, recordGroup1MatchAudit, type Group1MatchStatus } from "./group1MatchAuditService";
import { GROUP1_REQUIREMENT_GUIDE } from "./group1PublishingGuide";

export const GROUP1_WELCOME_BATCH_SIZE = 10;
export const GROUP1_WELCOME_SESSION_KEY = "group1_welcome_batch_v1";

const BOT_IDENTIFIERS = new Set(["573192919978", "3192919978", "167108705018103"]);
const OFFICIAL_BROKER_PHONE_DISPLAY = "+57 316 656 9719";
const OFFICIAL_BOT_PHONE_DISPLAY = "+57 319 291 9978";

export type Group1MentionIntent =
  | "MUTE_NOTIFICATIONS_HELP"
  | "COMMISSION_RULES"
  | "MATCH_EXPLANATION"
  | "GROUP_RULES_AND_GUIDE"
  | "SEARCH_LISTING"
  | "REDIRECT_OTHER_QUERY";

export interface Group1SearchResultItem {
  kind: "OFERTA" | "DEMANDA";
  code: string;
  id: number;
  title: string;
  propertyType: string;
  transactionType: string;
  location: string;
  priceLabel: string;
  summary: string;
}

export interface Group1InventoryStats {
  activeOffersCount: number;
  activeRequirementsCount: number;
}

export interface Group1MatchAlertPayload {
  text: string;
  mentions: string[];
  matchCodes: string[];
  publisherJid?: string;
  isCounterpartAlert?: boolean;
  memberListingId?: number;
  memberListingKind?: "offer" | "requirement";
  memberListingSnippet?: string;
  memberQuotedMsgRef?: {
    waMessageId: string;
    participantJid?: string;
    snippet?: string;
  };
  memberQuotedMsg?: any;
}

export type Group1MatchAlertSender = (
  groupId: string,
  buildPayload: (groupParticipants?: GroupParticipantLike[]) => Group1MatchAlertPayload | null,
) => Promise<string | null>;

let welcomeQueueState: string[] = [];
let welcomeQueueHydrated = false;
let matchAlertSender: Group1MatchAlertSender | null = null;
const recentMatchAlertDispatchMap = new Map<string, number>();
const group1AlertsInFlight = new Set<string>();
let group1SweepInFlight = false;
const GROUP1_ALERT_STORAGE_PREFIX = "group1_match_alert:";

function normalizeParticipantJid(raw: any): string {
  if (!raw) return "";
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.includes("@")) {
      const [userPart, domainPart] = trimmed.split("@");
      return `${userPart.split(":")[0]}@${domainPart}`;
    }
    const digits = trimmed.replace(/\D/g, "");
    return digits ? `${digits}@s.whatsapp.net` : "";
  }
  const candidate = raw.id || raw.lid || raw.phoneNumber || raw.jid || "";
  return normalizeParticipantJid(String(candidate));
}

function extractCoreDigits(jid?: string | null): string {
  if (!jid || typeof jid !== "string") return "";
  return jid.split("@")[0].split(":")[0].replace(/\D/g, "");
}

function isBotCoreJid(jid: string): boolean {
  const digits = extractCoreDigits(jid);
  if (!digits) return true;
  if (BOT_IDENTIFIERS.has(digits)) return true;
  return digits.length >= 10 && BOT_IDENTIFIERS.has(digits.slice(-10));
}

function formatCopLabel(rawValue: any): string {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) return "A convenir";
  return `$${Math.round(num).toLocaleString("es-CO")} COP`;
}

function stripBotMentionTokens(text: string): string {
  return String(text || "")
    .replace(/@?(?:57)?3192919978\b/gi, " ")
    .replace(/@?167108705018103\b/gi, " ")
    .replace(/@?jania\b/gi, " ")
    .replace(/@?todos\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizePublicSnippet(text?: string | null, maxLen = 140): string {
  const cleaned = sanitizeMatchPublicText(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trim()}…` : cleaned;
}

/**
 * Detecta quejas por volumen de mensajes, ruido o notificaciones en grupos oficiales
 * sin generar falsos positivos en ofertas o demandas inmobiliarias.
 */
export function detectGroupNotificationComplaint(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();
  if (!clean || clean.length > 350) return false;
  if (hasStrongRealEstateListingSignals(clean)) return false;

  return (
    /\b(?:muchos?\s+mensajes?|tantos?\s+mensajes?|demasiados?\s+mensajes?|no\s+paran\s+de\s+(?:escribir|enviar|mandar)|suena\s+(?:mucho|demasiado)|me\s+(?:llenan|saturan|tienen\s+harto|tienen\s+mamado|molestan)\s+(?:el\s+celular|las?\s+notificaciones?|de\s+mensajes)|(?:c[oó]mo|como)\s+(?:silencio|silenciar|desactivo|quito)\s+(?:las?\s+notificaciones?|este\s+grupo|el\s+grupo)|silenciar\s+(?:este\s+)?grupo|desactivar\s+notificaciones|a\s+esta\s+hora\s+(?:escribiendo|mandando|enviando)|dejen\s+dormir|qu[eé]\s+(?:bulla|ruido|cansancio|ladilla|spam\s+de\s+notificaciones)|mucho\s+ruido\s+en\s+el\s+grupo|saturan\s+el\s+grupo)\b/i.test(
      clean,
    ) ||
    (/(?:notificaciones|timbre|sonido|vibrando)/i.test(clean) &&
      /(?:silenciar|apagar|desactivar|molest|fastidi|noche|madrugada|dormir|satura)/i.test(clean))
  );
}

/**
 * Tutorial amable paso a paso (Android e iPhone) para silenciar notificaciones sin salir del grupo.
 */
export function buildMuteGroupNotificationsTutorialMessage(
  participantJid: string,
  fallbackName?: string,
): string {
  const { mentionText } = buildBlueMentionTag(participantJid, fallbackName);
  return (
    `🔕 *CÓMO SILENCIAR NOTIFICACIONES SIN SALIR DEL GRUPO* 🔕\n\n` +
    `Hola ${mentionText} 👋🏻, entendemos perfectamente que recibes alertas en distintos horarios. Recuerda que *JanIA opera 24/7* para que ninguna oferta, demanda o *MATCH* quede sin respuesta sin importar la hora. 🌙⚡\n\n` +
    `Puedes dejar el grupo en silencio total y entrar solo cuando necesites buscar o publicar negocios:\n\n` +
    `📱 *En Android:*\n` +
    `1️⃣ Abre este grupo y toca el *nombre del grupo* arriba.\n` +
    `2️⃣ Toca *Notificaciones* → activa *Silenciar notificaciones*.\n` +
    `3️⃣ Elige *Siempre* y desmarca *Mostrar notificaciones* si no quieres alertas en pantalla.\n\n` +
    `🍎 *En iPhone (iOS):*\n` +
    `1️⃣ Abre este grupo y toca el *nombre del grupo* arriba.\n` +
    `2️⃣ Entra a *Silenciar* y selecciona *Siempre*.\n\n` +
    `Así no te sonará el celular a ninguna hora y seguirás aprovechando el motor *MATCH 85%–100%* cuando lo necesites. 🤝✨`
  );
}

/**
 * Clasifica la intención de un usuario cuando etiqueta a @JanIA dentro del Grupo 1.
 */
export function classifyGroup1DirectMentionIntent(text: string): Group1MentionIntent {
  const stripped = stripBotMentionTokens(text);
  const lower = stripped.toLowerCase();

  if (detectGroupNotificationComplaint(stripped) || /\bsilenciar\b/i.test(lower)) {
    return "MUTE_NOTIFICATIONS_HELP";
  }

  if (/\bc[oó]mo\s+(?:publico|publicar|se\s+publica|subo|registro|registrar)\b/i.test(lower)) {
    return "GROUP_RULES_AND_GUIDE";
  }

  if (
    /\b(?:40\s*\/\s*20\s*\/\s*40|50\s*\/\s*50|80\s*\/\s*20|comisi[oó]n|comisiones|honorarios|colegaje|puntas?|porcentaje|alianza\s+con\s+vecy|inmuebles?\s+directos?\s+de\s+vecy|propiedad\s+directa)\b/i.test(
      lower,
    )
  ) {
    return "COMMISSION_RULES";
  }

  if (
    /\b(?:match|matches|coincidencia|coincidencias|#m\d+|c[oó]digo\s+(?:del\s+)?match|conectar\s+puntas|c[oó]mo\s+(?:funciona|gestiono|reclamo)\s+(?:un|el)\s+match)\b/i.test(
      lower,
    )
  ) {
    return "MATCH_EXPLANATION";
  }

  if (
    /\b(?:reglas|reglamento|c[oó]mo\s+funciona\s+(?:el\s+grupo|jania|esto)|qu[eé]\s+se\s+puede\s+publicar|15\s+d[ií]as|tiendas?\s+web|p[aá]gina\s+web|vecygroup|beneficios\s+del\s+grupo|permutas?|opci[oó]n\s+de\s+compra)\b/i.test(
      lower,
    )
  ) {
    return "GROUP_RULES_AND_GUIDE";
  }

  const hasSearchVerb =
    /\b(?:busca|buscas|b[uú]scame|buscame|encuentra|encu[eé]ntrame|localiza|local[ií]zame|ubica|ub[ií]came|recuerdas|no\s+recuerdo|vi\s+un[a]?|hab[ií]a\s+un[a]?|publicaron|tienes\s+(?:alg[uú]n|alguna)|hay\s+(?:alg[uú]n|alguna)|mu[eé]strame|dame\s+el\s+c[oó]digo|cu[aá]l\s+era)\b/i.test(
      lower,
    );
  const hasRealEstateNoun =
    /\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|penthouse|apartaestudio|caba[ñn]a|oferta|demanda|requerimiento|permuta|arriendo|venta|inmueble|propiedad)\b/i.test(
      lower,
    );

  if ((hasSearchVerb && hasRealEstateNoun) || /\b(?:en\s+(?:bogot[aá]|medell[ií]n|cali|barranquilla|chia|ch[ií]a|cajic[aá]|subachoque|cedritos|chapinero|usaqu[eé]n|envigado|poblado|sabaneta|cartagena|bucaramanga))\b/i.test(lower)) {
    return "SEARCH_LISTING";
  }

  if (hasRealEstateNoun && stripped.length >= 10 && !/\b(?:impuesto|dian|retenci[oó]n|notar[ií]a|sucesi[oó]n|ley\s+820|escritura|promesa|aval[uú]o|predial|idu|ctl|tradici[oó]n|deslinde)\b/i.test(lower)) {
    return "SEARCH_LISTING";
  }

  return "REDIRECT_OTHER_QUERY";
}

/**
 * Respuesta pedagógica determinista ($0 COP) cuando etiquetan a @JanIA en Grupo 1.
 */
export function buildGroup1DeterministicMentionReply(
  intent: Exclude<Group1MentionIntent, "SEARCH_LISTING">,
  participantJid: string,
  fallbackName?: string,
  rawText?: string,
): string {
  const { mentionText } = buildBlueMentionTag(participantJid, fallbackName);

  if (intent === "MUTE_NOTIFICATIONS_HELP") {
    return buildMuteGroupNotificationsTutorialMessage(participantJid, fallbackName);
  }

  if (intent === "COMMISSION_RULES") {
    const mentions8020 = /\b80\s*\/\s*20\b/.test(String(rawText || ""));
    const note8020 = mentions8020
      ? `\n📌 *Nota sobre el 80/20 del portal web:* El esquema *80/20* aplica exclusivamente en https://vecygroup.com/terminos-y-condiciones cuando un asesor capta y cierra directamente usando las herramientas web de VECY (después de 5 días de gracia al 100%). Aquí en el grupo, para evitar confusiones en propiedades propias de VECY, trabajamos *50/50*.\n`
      : "";

    return (
      `🤝 *ESQUEMAS DE COMISIÓN EN EL GRUPO — VECY BIENES RAÍCES* 🤝\n\n` +
      `Hola ${mentionText} 👋🏻, aquí operamos con reglas claras para proteger todas las puntas:\n\n` +
      `1️⃣ *Cruces colaborativos entre colegas y propiedades en alianza:* *40 / 20 / 40*\n` +
      `• *40%* Punta Captadora (quien aporta el inmueble).\n` +
      `• *20%* Mesa de Operaciones VECY (cruce IA 24/7, protección jurídica de puntas y acompañamiento hasta el cierre).\n` +
      `• *40%* Punta Colocadora (quien aporta el comprador o arrendatario).\n` +
      `_(Cuando subamos al grupo una propiedad de otro colega en alianza, especificaremos expresamente que trabaja *40/20/40*.)_\n\n` +
      `2️⃣ *Propiedades directas propias de VECY BIENES RAÍCES:* *50 / 50*\n` +
      `• Si traes el cliente para una propiedad directa nuestra, compartimos honorarios *50% y 50%*.\n` +
      note8020 +
      `\n📄 Términos completos: https://vecygroup.com/terminos-y-condiciones\n` +
      `📲 Conexiones directas: *Eduardo o Jani al ${OFFICIAL_BROKER_PHONE_DISPLAY}*`
    );
  }

  if (intent === "MATCH_EXPLANATION") {
    return (
      `🎯 *¿CÓMO FUNCIONAN LOS CÓDIGOS DE MATCH (#M...) EN VECY?* 🎯\n\n` +
      `Hola ${mentionText} 👋🏻, te explico cómo cerramos negocios rápido y sin bypass:\n\n` +
      `1️⃣ *¿Para qué sirve el código #M...?*\n` +
      `Identifica de forma única y confidencial un cruce verificado (*85%–100%*) entre una Oferta y una Demanda de nuestra base de datos, sin exponer teléfonos externos en público.\n\n` +
      `2️⃣ *¿Cómo lo gestionas?*\n` +
      `Cuando *JanIA* te etiquete en el grupo con un código (ej. *#M1234*), escríbele de inmediato a *Eduardo Rivera o Jani Alves al ${OFFICIAL_BROKER_PHONE_DISPLAY}* enviando ese código.\n` +
      `Ellos confirman disponibilidad vigente, agendan visita por *Vecy Agenda Pro* y conectan ambas puntas bajo el acuerdo *40/20/40* (o *50/50* si es propiedad directa nuestra). 🤝✨`
    );
  }

  if (intent === "GROUP_RULES_AND_GUIDE") {
    return (
      `📋 *GUÍA OFICIAL — ${VECY_OFFICIAL_GROUPS.grupo1.name}* 📋\n\n` +
      `Hola ${mentionText} 👋🏻, así funciona este grupo administrado *24/7 por JanIA*:\n\n` +
      `✅ *Qué sí puedes publicar:* Ofertas, Demandas, Permutas y Arriendos con opción de compra en Colombia (texto completo, flyers o videos acompañados de datos y condiciones).\n` +
      `⏳ Los avisos registrados pueden participar en el cotejo durante su vigencia. La publicación en las tiendas web depende de la ficha y de sus condiciones de publicación.\n` +
      `\n${GROUP1_REQUIREMENT_GUIDE}\n\n` +
      `Si hay un dato que no pude confirmar, podemos revisar la ficha paso a paso en mi chat privado o en la consola de VECY.\n\n` +
      `🎯 *Alertas de MATCH 24/7:* Si hay coincidencia ≥ 85%, te etiqueto con el código *#M...* para que escribas a *Eduardo o Jani (${OFFICIAL_BROKER_PHONE_DISPLAY})*.\n` +
      `🔎 *Buscador instantáneo:* Etiqueta a *@JanIA* y dime qué inmueble viste (zona, tipo o precio) para darte el código.\n` +
      `🤝 *Esquema:* *40/20/40* en alianzas y cruces colaborativos | *50/50* en propiedades directas propias de VECY.\n` +
      `🚫 *Cero tolerancia (borrado ipso facto):* Venta de cursos, marketing, servicios externos, links a otros grupos/canales, Zoom/Meet, política, religión o tarjetas navideñas/festivas.\n\n` +
      `📄 Condiciones: https://vecygroup.com/terminos-y-condiciones`
    );
  }

  return (
    `💡 *CANALES ESPECIALIZADOS VECY* 💡\n\n` +
    `Hola ${mentionText} 👋🏻, para mantener *${VECY_OFFICIAL_GROUPS.grupo1.name}* 100% enfocado en Ofertas, Demandas y MATCHES:\n\n` +
    `• *Consultas legales, tributarias, avalúos o tips:*\n👉 ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
    `• *Comunidad y proyecto VECY:*\n👉 ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n` +
    `• *Asistente privada 24/7:* https://wa.me/573192919978 (${OFFICIAL_BOT_PHONE_DISPLAY})\n\n` +
    `_Si buscas recordar una publicación del grupo, vuelve a etiquetarme indicando tipo de inmueble, barrio o precio y la localizo al instante._ 🔎🏠`
  );
}

const STOPWORDS = new Set([
  "jania", "hola", "por", "favor", "para", "con", "sin", "sobre", "entre", "desde",
  "hasta", "donde", "cual", "como", "quien", "este", "esta", "estos", "estas",
  "busco", "buscar", "buscame", "encuentra", "encuentrame", "recuerdo", "recuerdas",
  "publicacion", "publicación", "inmueble", "propiedad", "oferta", "demanda",
  "uno", "una", "unos", "unas", "que", "del", "las", "los", "hay", "tienes",
  "ayer", "hoy", "hace", "dias", "días", "semana", "pasada", "codigo", "código",
]);

export function extractGroup1SearchTokens(queryText: string): string[] {
  const cleaned = stripBotMentionTokens(queryText)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ");

  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const unique: string[] = [];
  for (const tok of rawTokens) {
    if (tok.length < 3 || STOPWORDS.has(tok)) continue;
    if (!unique.includes(tok)) unique.push(tok);
    if (unique.length >= 6) break;
  }
  return unique;
}

/**
 * Busca en PostgreSQL publicaciones recientes (≤ 15 días) para responder @JanIA en Grupo 1.
 */
export async function searchGroup1RecentListings(
  queryText: string,
  limit = 5,
): Promise<Group1SearchResultItem[]> {
  const db = await getDb();
  if (!db) return [];

  const tokens = extractGroup1SearchTokens(queryText);
  const lower = stripBotMentionTokens(queryText).toLowerCase();
  const wantsOnlyOffers = /\boferta|ofrecen|venden|arriendan\b/i.test(lower) && !/\bdemanda|requerimiento|buscan\b/i.test(lower);
  const wantsOnlyRequirements = /\bdemanda|requerimiento|buscan|cliente\s+busca\b/i.test(lower) && !/\boferta|venden\b/i.test(lower);

  const results: Group1SearchResultItem[] = [];

  if (!wantsOnlyRequirements) {
    const propConditions: any[] = [
      eq(properties.available, true),
      sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt}) >= NOW() - INTERVAL '15 days'`,
    ];

    if (tokens.length > 0) {
      const tokenOrs = tokens.map((tok) => {
        const pattern = `%${tok}%`;
        return or(
          sql`LOWER(COALESCE(${properties.name}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.zone}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.city}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.addressNeighborhood}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.propertyType}::text, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.transactionType}::text, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.description}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${properties.rawText}, '')) LIKE ${pattern}`,
        );
      });
      propConditions.push(or(...tokenOrs));
    }

    const propRows = await db
      .select({
        id: properties.id,
        name: properties.name,
        propertyType: properties.propertyType,
        transactionType: properties.transactionType,
        zone: properties.zone,
        city: properties.city,
        price: properties.price,
        rentPrice: properties.rentPrice,
        description: properties.description,
        rawText: properties.rawText,
      })
      .from(properties)
      .where(and(...propConditions))
      .orderBy(desc(sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt})`))
      .limit(limit);

    for (const row of propRows) {
      const mainPrice = Number(row.price || 0) > 0 ? row.price : row.rentPrice;
      const loc = [row.zone, row.city].filter(Boolean).join(", ") || "Colombia";
      results.push({
        kind: "OFERTA",
        code: `#O${row.id}`,
        id: row.id,
        title: sanitizePublicSnippet(row.name, 75) || "Inmueble disponible",
        propertyType: String(row.propertyType || "inmueble"),
        transactionType: String(row.transactionType || "venta"),
        location: sanitizePublicSnippet(loc, 50),
        priceLabel: formatCopLabel(mainPrice),
        summary: sanitizePublicSnippet(row.rawText || row.description, 110),
      });
    }
  }

  if (!wantsOnlyOffers && results.length < limit) {
    const reqConditions: any[] = [
      eq(requirements.status, "active"),
      sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt}) >= NOW() - INTERVAL '15 days'`,
    ];

    if (tokens.length > 0) {
      const tokenOrs = tokens.map((tok) => {
        const pattern = `%${tok}%`;
        return or(
          sql`LOWER(COALESCE(${requirements.name}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${requirements.zonaDeseada}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${requirements.ciudadDeseada}, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${requirements.tipoInmuebleDeseado}::text, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${requirements.tipoNegocioDeseado}::text, '')) LIKE ${pattern}`,
          sql`LOWER(COALESCE(${requirements.rawText}, '')) LIKE ${pattern}`,
        );
      });
      reqConditions.push(or(...tokenOrs));
    }

    const reqRows = await db
      .select({
        id: requirements.id,
        name: requirements.name,
        tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
        tipoNegocioDeseado: requirements.tipoNegocioDeseado,
        zonaDeseada: requirements.zonaDeseada,
        ciudadDeseada: requirements.ciudadDeseada,
        presupuestoMax: requirements.presupuestoMax,
        rawText: requirements.rawText,
      })
      .from(requirements)
      .where(and(...reqConditions))
      .orderBy(desc(sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt})`))
      .limit(limit - results.length);

    for (const row of reqRows) {
      const loc = [row.zonaDeseada, row.ciudadDeseada].filter(Boolean).join(", ") || "Colombia";
      results.push({
        kind: "DEMANDA",
        code: `#D${row.id}`,
        id: row.id,
        title: sanitizePublicSnippet(row.name, 75) || "Requerimiento vigente",
        propertyType: String(row.tipoInmuebleDeseado || "inmueble"),
        transactionType: String(row.tipoNegocioDeseado || "venta"),
        location: sanitizePublicSnippet(loc, 50),
        priceLabel: formatCopLabel(row.presupuestoMax),
        summary: sanitizePublicSnippet(row.rawText, 110),
      });
    }
  }

  return results.slice(0, limit);
}

/**
 * Formatea los resultados del buscador en Grupo 1 con códigos y blindaje anti-bypass (cero teléfonos externos).
 */
export function formatGroup1SearchResults(
  items: Group1SearchResultItem[],
  queryText: string,
  participantJid: string,
  fallbackName?: string,
): string {
  const { mentionText } = buildBlueMentionTag(participantJid, fallbackName);
  const cleanQuery = sanitizePublicSnippet(stripBotMentionTokens(queryText), 70);

  if (!items || items.length === 0) {
    return (
      `🔎 *BUSCADOR INTELIGENTE JANIA (VIGENCIA 15 DÍAS)* 🔎\n\n` +
      `Hola ${mentionText} 👋🏻, no encontré publicaciones vigentes en los últimos 15 días con esos datos${cleanQuery ? ` ("${cleanQuery}")` : ""}.\n\n` +
      `💡 *Tip:* Intenta mencionarme nuevamente con otro barrio, tipo de inmueble o precio, o explora el catálogo completo:\n` +
      `• Ofertas: https://vecygroup.com/ofertas\n` +
      `• Demandas: https://vecygroup.com/demandas\n` +
      `• Ayuda directa: *Eduardo o Jani al ${OFFICIAL_BROKER_PHONE_DISPLAY}*`
    );
  }

  const lines = items.map((item, idx) => {
    const icon = item.kind === "OFERTA" ? "🏷️" : "📝";
    const safeTitle = sanitizePublicSnippet(item.title, 75) || "Publicación vigente";
    const safeLocation = sanitizePublicSnippet(item.location, 50) || "Colombia";
    const safeSummary = sanitizePublicSnippet(item.summary, 110);
    const snippetLine = safeSummary ? `\n   _${safeSummary}_` : "";
    return (
      `${idx + 1}. ${icon} *${item.code}* (${item.kind} — ${item.transactionType.toUpperCase()})\n` +
      `   *${safeTitle}* · 📍 ${safeLocation} · 💰 ${item.priceLabel}` +
      snippetLine
    );
  });

  return (
    `🔎 *COINCIDENCIAS ENCONTRADAS POR JANIA (≤ 15 DÍAS)* 🔎\n\n` +
    `Hola ${mentionText} 👋🏻, localicé estas publicaciones activas relacionadas:\n\n` +
    `${lines.join("\n\n")}\n\n` +
    `📲 *¿Alguna es la que buscabas?* Escríbele a *Eduardo o Jani al ${OFFICIAL_BROKER_PHONE_DISPLAY}* con el código (*#O...* o *#D...*) para ubicar al colega y coordinar la conexión (esquema *40/20/40* o *50/50* en directos VECY). 🤝✨`
  );
}

/**
 * Orquestador completo ($0 COP) para cuando un usuario etiqueta a @JanIA en el Grupo 1.
 */
export async function handleGroup1DirectMention(params: {
  text: string;
  participantJid: string;
  fallbackName?: string;
  isFounder?: boolean;
  searchFn?: (queryText: string) => Promise<Group1SearchResultItem[]>;
}): Promise<{ replyText: string; intent: Group1MentionIntent; shouldDeleteUserMessage: boolean }> {
  const intent = classifyGroup1DirectMentionIntent(params.text);

  if (intent === "SEARCH_LISTING") {
    const items = params.searchFn
      ? await params.searchFn(params.text)
      : await searchGroup1RecentListings(params.text);
    return {
      replyText: formatGroup1SearchResults(items, params.text, params.participantJid, params.fallbackName),
      intent,
      shouldDeleteUserMessage: false,
    };
  }

  return {
    replyText: buildGroup1DeterministicMentionReply(
      intent,
      params.participantJid,
      params.fallbackName,
      params.text,
    ),
    intent,
    shouldDeleteUserMessage: false,
  };
}

const MAX_GROUP1_COUNTERPART_ALERTS_PER_INGEST = 3;

function isPhoneTailMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a.length < 10 || a.length > 12 || b.length < 10 || b.length > 12) return false;
  return a.slice(-10) === b.slice(-10);
}

function sameMemberIdentity(jidA?: string | null, jidB?: string | null): boolean {
  const normA = normalizeParticipantJid(jidA);
  const normB = normalizeParticipantJid(jidB);
  if (normA && normB && normA === normB) return true;
  const digitsA = extractCoreDigits(jidA);
  const digitsB = extractCoreDigits(jidB);
  if (!digitsA || !digitsB) return false;
  if (digitsA === digitsB) return true;
  return isPhoneTailMatch(digitsA, digitsB);
}

function getMemberIdentityKey(rawJid?: string | null): string {
  const digits = extractCoreDigits(rawJid);
  if (!digits) return "";
  if (digits.length >= 10 && digits.length <= 12) return digits.slice(-10);
  return digits;
}

/**
 * Resuelve el JID exacto con el que un participante figura en `groupMetadata.participants`
 * (soportando mapeo bidireccional PN ↔ `@lid`), para garantizar menciones en azul en WhatsApp 2026.
 */
export function resolveGroupMemberMentionJid(
  rawJid: string | null | undefined,
  groupParticipants?: GroupParticipantLike[],
): string | null {
  const rawNorm = normalizeParticipantJid(rawJid);
  const rawDigits = extractCoreDigits(rawJid);
  if (!rawDigits || rawDigits.length < 7 || !Array.isArray(groupParticipants) || groupParticipants.length === 0) {
    return null;
  }

  for (const p of groupParticipants) {
    const candidates = [p.id, p.lid, p.phoneNumber].filter(Boolean) as string[];
    for (const c of candidates) {
      const cNorm = normalizeParticipantJid(c);
      const cDigits = extractCoreDigits(c);
      if (
        (rawNorm && cNorm && cNorm === rawNorm) ||
        (cDigits && cDigits === rawDigits) ||
        isPhoneTailMatch(cDigits, rawDigits)
      ) {
        return normalizeParticipantJid(p.id || p.lid || p.phoneNumber || c);
      }
    }
  }
  return null;
}

function formatPropertyTypeLabelForGroup1(rawType?: string | null): string {
  const key = String(rawType || "").toLowerCase().trim();
  const map: Record<string, string> = {
    apartment: "Apartamento",
    house: "Casa",
    warehouse: "Bodega",
    office: "Oficina",
    commercial: "Local comercial",
    consultorio: "Consultorio",
    land: "Lote / Terreno",
    parking: "Parqueadero individual",
    commercial_parking: "Parqueadero comercial",
    farm: "Finca",
    building: "Edificio",
    hotel: "Hotel / Hostal",
    loft: "Apartaestudio / Loft",
    cabin: "Cabaña",
    villa: "Villa",
  };
  return map[key] || "";
}

function formatTransactionLabelForGroup1(rawTx?: string | null): string {
  const key = String(rawTx || "").toLowerCase().trim();
  const map: Record<string, string> = {
    venta: "Venta",
    arriendo: "Arriendo",
    venta_o_arriendo: "Venta o Arriendo",
    venta_permuta: "Venta / Permuta",
    permuta: "Permuta",
    arriendo_con_opcion_de_compra: "Arriendo con opción de compra",
    arriendo_temporal: "Arriendo temporal",
    aporte: "Aporte",
  };
  return map[key] || "";
}

/**
 * Construye los chips seguros de características coincidentes ("en verde" de la tabla de cotejo)
 * para dar transparencia y confianza al miembro del Grupo 1 sin filtrar jamás teléfonos, nombres,
 * inmobiliarias, edificios ni grupos externos (Doctrina Eduardo v34.92).
 */
export function buildGroup1MatchedCriteriaChips(params: {
  offerLike?: any;
  demandLike?: any;
  positives?: string[];
}): string[] {
  const offer = params.offerLike || {};
  const demand = params.demandLike || {};
  const positives = Array.isArray(params.positives) ? params.positives : [];
  const chips: string[] = [];
  const seen = new Set<string>();

  const pushChip = (label: string) => {
    const clean = sanitizePublicSnippet(label, 42);
    if (!clean) return;
    if (/(?:\d{7,}|@|https?:\/\/|wa\.me|tel[eé]fono|contacto|whatsapp|inmobiliaria|asesor|grupo)/i.test(clean)) return;
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    chips.push(clean);
  };

  // 1. Tipo de inmueble y tipo de negocio
  const propTypeLabel = formatPropertyTypeLabelForGroup1(
    offer.propertyType || demand.tipoInmuebleDeseado || demand.propertyType,
  );
  if (propTypeLabel) pushChip(`Tipo: ${propTypeLabel}`);

  const txLabel = formatTransactionLabelForGroup1(
    demand.tipoNegocioDeseado || offer.transactionType || demand.transactionType,
  );
  if (txLabel) pushChip(`Negocio: ${txLabel}`);

  // Publicar únicamente valores acreditados por la oferta dentro de la condición solicitada.
  const offerText = offer.rawText || offer.description || "";
  const demandText = demand.rawText || "";
  const offerArea = getOfferedMatchArea(offerText, Number(offer.areaTotal || offer.areaConstruida));
  const demandArea = getMatchAreaBounds(demandText, Number(demand.areaMin));
  if (offerArea > 0 && (demandArea.min > 0 || demandArea.max > 0) && !checkMatchArea(offerArea, demandArea)) {
    pushChip(`Área: ${offerArea.toLocaleString("es-CO")} m²`);
  }

  const offerBeds = Number(offer.bedrooms || 0);
  const demandBeds = Number(demand.habitacionesMin || 0);
  const demandBedsMax = Math.max(demandBeds, Number(demand.habitacionesMax) || 0);
  if (demandBeds > 0 && offerBeds >= demandBeds && offerBeds <= demandBedsMax) {
    pushChip(`${offerBeds} ${offerBeds === 1 ? "habitación" : "habitaciones"}`);
  }

  const offerBaths = readPublishedBaths(offerText)?.count ?? Number(offer.bathrooms || 0);
  const demandBaths = readPublishedBaths(demandText)?.count ?? Number(demand.banosMin || 0);
  if (demandBaths > 0 && offerBaths >= demandBaths) {
    pushChip(`${offerBaths.toLocaleString("es-CO")} ${offerBaths === 1 ? "baño" : "baños"}`);
  }

  const offerGarages = Number(offer.garages || 0);
  const demandGarages = Number(demand.parqueaderosMin || demand.garajesMin || 0);
  if (demandGarages > 0 && offerGarages >= demandGarages) {
    pushChip(`${offerGarages} ${offerGarages === 1 ? "garaje" : "garajes"}`);
  }

  const stratum = readMatchStrata(offerText, offer.stratum)[0];
  if (stratum && readMatchStrata(demandText, demand.estratoDeseado || demand.stratum).includes(stratum)) {
    pushChip(`Estrato ${stratum}`);
  }

  // 3. Señales adicionales "en verde" reportadas por el motor de cotejo (sin texto crudo libre)
  const joinedPos = positives.join(" | ").toLowerCase();
  if (/\b(?:antig[uü]edad|estrenar|modern[oa])\b/.test(joinedPos)) pushChip("Antigüedad / Estado");
  if (/\bvista\s+exterior\b/.test(joinedPos)) pushChip("Vista exterior");
  if (/\b(?:balc[oó]n(?:es)?|terrazas?)\b/.test(joinedPos)) pushChip("Balcón / Terraza");
  if (/\bcumple club house\b/.test(joinedPos)) pushChip("Club House");
  if (/\bcumple cuarto de servicio\b/.test(joinedPos)) pushChip("Cuarto y baño de servicio");
  if (/\bcocina\s+(?:abierta|integral|isla|americana)\b/.test(joinedPos)) pushChip("Cocina");
  if (/\bestudio\b/.test(joinedPos)) pushChip("Estudio");
  if (/\bchimenea\b/.test(joinedPos)) pushChip("Chimenea");
  if (/\blavander[ií]a\b/.test(joinedPos)) pushChip("Lavandería");
  if (/\bascensor\b/.test(joinedPos)) pushChip("Ascensor");
  if (/\bdep[oó]sito\b/.test(joinedPos)) pushChip("Depósito");
  if (/\bpiso\b/.test(joinedPos)) pushChip("Piso / Nivel");

  return chips.slice(0, 12);
}

/**
 * Resume de forma segura y clara la propia Oferta o Demanda del miembro del Grupo 1
 * para que nunca haya confusión cuando un colega publica varias fichas seguidas.
 */
export function buildMemberListingSummaryLine(record: any, isProperty: boolean): string {
  if (!record || typeof record !== "object") return "";
  const idNum = Number(record.id);
  const codePart = Number.isSafeInteger(idNum) && idNum > 0
    ? ` (${isProperty ? "#O" : "#D"}${idNum})`
    : "";
  const label = isProperty ? "Oferta" : "Demanda";
  const parts: string[] = [];

  const typeLabel = formatPropertyTypeLabelForGroup1(
    record.propertyType || record.tipoInmuebleDeseado,
  );
  const txLabel = formatTransactionLabelForGroup1(
    record.transactionType || record.tipoNegocioDeseado,
  );
  if (typeLabel && txLabel) parts.push(`${typeLabel} en ${txLabel}`);
  else if (typeLabel) parts.push(typeLabel);
  else if (txLabel) parts.push(txLabel);

  const zone = sanitizePublicSnippet(
    record.addressNeighborhood ||
      record.zone ||
      record.zonaDeseada ||
      record.addressCity ||
      record.city ||
      record.ciudadDeseada,
    40,
  );
  if (zone) parts.push(zone);

  const areaRaw = isProperty
    ? Number(record.areaTotal || record.areaConstruida || 0)
    : Number(record.areaMin || 0);
  if (Number.isFinite(areaRaw) && areaRaw > 0) {
    parts.push(`${isProperty ? "" : "≥ "}${Math.round(areaRaw)} m²`);
  }

  const beds = Number(isProperty ? record.bedrooms || 0 : record.habitacionesMin || 0);
  if (Number.isFinite(beds) && beds > 0) parts.push(`${beds} hab`);
  const baths = Number(isProperty ? record.bathrooms || 0 : record.banosMin || 0);
  if (Number.isFinite(baths) && baths > 0) parts.push(`${baths} baños`);
  const garages = Number(isProperty ? record.garages || 0 : record.parqueaderosMin || 0);
  if (Number.isFinite(garages) && garages > 0) parts.push(`${garages} gar`);

  const priceVal = isProperty
    ? Number(record.price || 0) > 0 ? record.price : record.rentPrice
    : record.presupuestoMax || record.price;
  const priceNum = Number(priceVal || 0);
  if (Number.isFinite(priceNum) && priceNum > 0) {
    parts.push(isProperty ? formatCopLabel(priceNum) : `hasta ${formatCopLabel(priceNum)}`);
  }

  if (parts.length >= 2) {
    return `📌 *Sobre tu ${label}${codePart}:* ${parts.join(" · ")}`;
  }

  const fallbackSnippet = sanitizePublicSnippet(record.name || record.rawText, 90);
  if (fallbackSnippet) {
    return `📌 *Sobre tu ${label}${codePart}:* ${fallbackSnippet}`;
  }
  return "";
}

/**
 * Construye una sola tarjeta consolidada de alerta MATCH (#M...) para Grupo 1 (≥ 85%),
 * con menciones azules seguras (@lid + PN), saludo horario Colombia y cero contactos externos expuestos.
 */
export function buildGroup1MatchAlertPayload(params: {
  isProperty: boolean;
  savedRecord: any;
  matches: any[];
  publisherJid: string;
  publisherName?: string;
  groupParticipants?: GroupParticipantLike[];
}): Group1MatchAlertPayload | null {
  const qualified = (params.matches || [])
    .filter((m) => Number(m?.score || 0) >= 85 && m?.matchId)
    .sort((a, b) => Number(b?.score || 0) - Number(a?.score || 0));

  if (qualified.length === 0) return null;

  const seenIds = new Set<string>();
  const uniqueMatches: any[] = [];
  for (const m of qualified) {
    const codeKey = String(m.matchId);
    if (seenIds.has(codeKey)) continue;
    seenIds.add(codeKey);
    uniqueMatches.push(m);
    if (uniqueMatches.length >= 5) break;
  }

  const mentions: string[] = [];
  const resolvedPublisherJid = resolveGroupMemberMentionJid(params.publisherJid, params.groupParticipants) ||
    normalizeParticipantJid(params.publisherJid);
  if (!resolvedPublisherJid || isBotCoreJid(resolvedPublisherJid)) return null;
  const pubTag = buildBlueMentionTag(resolvedPublisherJid, sanitizePublicSnippet(params.publisherName, 45));
  if (pubTag.mentionJid) mentions.push(pubTag.mentionJid);

  const matchCodes: string[] = [];
  const matchLines: string[] = [];

  for (const m of uniqueMatches) {
    const code = `#M${m.matchId}`;
    matchCodes.push(code);
    const score = Math.round(Number(m.score || 85));
    const zone = sanitizePublicSnippet(
      m.zonaDeseada || m.zone || m.ciudadDeseada || m.city || params.savedRecord?.zone || params.savedRecord?.zonaDeseada || "Colombia",
      45,
    ) || "Colombia";
    const priceVal = params.isProperty ? m.presupuestoMax || m.price : m.price || m.rentPrice;
    const priceLabel = formatCopLabel(priceVal);

    // Doctrina anti-bypass y privacidad (v34.82 + v34.92):
    // En alertas públicas del Grupo 1 JAMÁS se expone el título/texto crudo, contacto, asesor ni origen
    // (interno o externo) de la contraparte; únicamente código #M..., % afinidad, zona, precio y los
    // campos técnicos coincidentes ("en verde" de la tabla de cotejo).
    const chips = buildGroup1MatchedCriteriaChips({
      offerLike: params.isProperty ? params.savedRecord : m,
      demandLike: params.isProperty ? m : params.savedRecord,
      positives: Array.isArray(m?.matchedPositives) ? m.matchedPositives : undefined,
    });
    const criteriaLine = chips.length > 0 ? `\n  ✅ *Coincide en:* ${chips.join(" · ")}` : "";

    matchLines.push(
      `• *${code}* (${score}% afinidad)\n` +
      `  📍 ${zone} · 💰 ${priceLabel} · 🔒 Contraparte verificada en Red VECY` +
      criteriaLine,
    );
  }

  const pubKindLabel = params.isProperty ? "tu Oferta" : "tu Demanda";
  const pubTitle = sanitizePublicSnippet(params.savedRecord?.name || params.savedRecord?.rawText, 75);
  const memberSummaryLine = buildMemberListingSummaryLine(params.savedRecord, params.isProperty);
  const memberContextBlock = memberSummaryLine ? `${memberSummaryLine}\n\n` : "";
  const greeting = getGreetingByTime();

  const text =
    `🎯 *¡MATCH DETECTADO POR JANIA!* 🎯\n\n` +
    `¡${greeting}, ${pubTag.mentionText}! 👋🏻 Encontré *${uniqueMatches.length} coincidencia(s) ≥ 85%* para ${pubKindLabel}${pubTitle ? ` (*${pubTitle}*)` : ""}:\n\n` +
    memberContextBlock +
    `${matchLines.join("\n\n")}\n\n` +
    `📲 *¿Cómo conectar de inmediato?*\n` +
    `Escribe ahora mismo a *Eduardo Rivera o Jani Alves al ${OFFICIAL_BROKER_PHONE_DISPLAY}* indicando el código (${matchCodes.join(", ")}) para validar disponibilidad, agendar por *Vecy Agenda Pro* y coordinar el cierre (*40/20/40* colaborativo o *50/50* en directos VECY). 🤝✨\n\n` +
    `🚀 _Regístrate gratis en nuestro Súper Portal con CRM integrado, Barra Mágica de cruces inteligentes y alertas privadas de MATCH 👉 https://vecygroup.com/planes_`;

  return {
    text,
    mentions,
    matchCodes,
    publisherJid: pubTag.mentionJid || resolvedPublisherJid,
    isCounterpartAlert: false,
    memberListingId: Number(params.savedRecord?.id) || undefined,
    memberListingKind: params.isProperty ? "offer" : "requirement",
    memberListingSnippet: sanitizePublicSnippet(params.savedRecord?.rawText || params.savedRecord?.name, 120) || undefined,
  };
}

function recordDedupKey(key: string): void {
  if (recentMatchAlertDispatchMap.size >= 300) {
    const oldest = recentMatchAlertDispatchMap.keys().next().value;
    if (oldest) recentMatchAlertDispatchMap.delete(oldest);
  }
  recentMatchAlertDispatchMap.set(key, Date.now());
}

async function getPendingAlertKeys(keys: string[]): Promise<Set<string>> {
  const freshKeys = new Set(keys.filter(key => !recentMatchAlertDispatchMap.has(key)));
  if (freshKeys.size === 0 || process.env.NODE_ENV === "test") return freshKeys;
  const db = await getDb();
  if (!db) throw new Error("No se pudo comprobar el historial de alertas del Grupo 1");
  const rows = await db.select({ jid: pendingSessions.jid })
    .from(pendingSessions)
    .where(inArray(pendingSessions.jid, [...freshKeys].map(key => GROUP1_ALERT_STORAGE_PREFIX + key)));
  for (const row of rows) freshKeys.delete(row.jid.slice(GROUP1_ALERT_STORAGE_PREFIX.length));
  return freshKeys;
}

async function recordConfirmedAlert(keys: string[], messageId: string): Promise<void> {
  for (const key of keys) recordDedupKey(key);
  if (keys.length === 0 || process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) throw new Error("PostgreSQL no disponible");
    const updatedAt = new Date();
    for (const key of keys) {
      const sessionData = { messageId };
      await db.insert(pendingSessions).values({ jid: GROUP1_ALERT_STORAGE_PREFIX + key, sessionData, updatedAt })
        .onConflictDoUpdate({ target: pendingSessions.jid, set: { sessionData, updatedAt } });
    }
  } catch (error) {
    console.warn("[Grupo 1] Alerta confirmada, recibo pendiente de persistir:", error);
  }
}

function getAlertMatchKeys(payload: Group1MatchAlertPayload) {
  return payload.matchCodes.map(code => `counterpart:match:${code.slice(2)}`);
}

function eligibleAlertMatches(matches: any[]) {
  const byId = new Map<number, any>();
  for (const match of matches) {
    const id = Number(match?.matchId);
    if (!Number.isSafeInteger(id) || id <= 0 || !(Number(match?.score) >= 85)) continue;
    if (!byId.has(id) || Number(match.score) > Number(byId.get(id)?.score)) byId.set(id, match);
  }
  return [...byId.values()].sort((a, b) => Number(b.score) - Number(a.score));
}

type MatchBatchResult = { status: Group1MatchStatus; matchIds: number[]; messageId?: string };

async function sendGroup1MatchBatch(
  groupId: string,
  matches: any[],
  build: (selected: any[], participants?: GroupParticipantLike[]) => Group1MatchAlertPayload | null,
): Promise<MatchBatchResult> {
  const sender = matchAlertSender;
  const allIds = matches.map(match => Number(match.matchId));
  if (allIds.length === 0) return { status: "no_match", matchIds: [] };
  if (!sender) return { status: "unavailable", matchIds: allIds };
  const pairKey = (match: any) => `counterpart:match:${match.matchId}`;
  let reservedKeys: string[] = [];
  try {
    const unsent = await getPendingAlertKeys(matches.map(pairKey));
    if (unsent.size === 0) return { status: "duplicate", matchIds: allIds };
    const unconfirmed = matches.filter(match => unsent.has(pairKey(match)) && !recentMatchAlertDispatchMap.has(pairKey(match)));
    if (unconfirmed.length === 0) return { status: "duplicate", matchIds: allIds };
    const selected = unconfirmed.filter(match => !group1AlertsInFlight.has(pairKey(match))).slice(0, 5);
    if (selected.length === 0) return { status: "in_progress", matchIds: allIds };
    reservedKeys = selected.map(pairKey);
    for (const key of reservedKeys) group1AlertsInFlight.add(key);
    const decision: { payload: Group1MatchAlertPayload | null; built: boolean } = { payload: null, built: false };
    const messageId = await sender(groupId, participants => {
      decision.built = true;
      decision.payload = build(selected, participants);
      return decision.payload;
    });
    if (!decision.payload || !messageId) {
      return { status: decision.built && !decision.payload ? "no_recipient" : "failed", matchIds: selected.map(match => Number(match.matchId)) };
    }
    await recordConfirmedAlert(getAlertMatchKeys(decision.payload), messageId);
    return { status: "sent", matchIds: decision.payload.matchCodes.map(code => Number(code.slice(2))), messageId };
  } catch {
    return { status: "failed", matchIds: allIds };
  } finally {
    for (const key of reservedKeys) group1AlertsInFlight.delete(key);
  }
}

export function registerGroup1MatchAlertSender(sender: Group1MatchAlertSender | null): void {
  matchAlertSender = sender;
}

export async function dispatchGroup1MatchAlertIfEligible(params: {
  groupId: string;
  isProperty: boolean;
  savedRecord: any;
  matches: any[];
  publisherJid: string;
  publisherName?: string;
  groupParticipants?: GroupParticipantLike[];
}): Promise<boolean> {
  if (!params.savedRecord?.id) return false;
  const result = await sendGroup1MatchBatch(params.groupId, eligibleAlertMatches(params.matches), (matches, participants) =>
    buildGroup1MatchAlertPayload({ ...params, matches, groupParticipants: participants ?? params.groupParticipants }));
  await recordGroup1MatchAudit({
    listingId: params.savedRecord.id, kind: params.isProperty ? "offer" : "requirement", source: "group1",
    status: result.status, matchIds: result.matchIds, sentCount: result.status === "sent" ? 1 : 0,
  });
  return result.status === "sent";
}

/**
 * Construye alerta bidireccional de MATCH en Grupo 1 cuando ingresa una oferta/demanda desde fuera del Grupo 1
 * (grupo externo, DM o web) y cruza ≥ 85 % contra una publicación vigente de un miembro del Grupo 1.
 * Arroba en azul únicamente al miembro del Grupo 1 sin revelar datos ni origen de la contraparte externa.
 */
export function buildGroup1CounterpartMatchAlertPayload(params: {
  isIncomingProperty: boolean;
  incomingRecord: any;
  memberRecordMatches: any[];
  memberWhatsappId: string;
  memberFallbackName?: string;
  groupParticipants?: GroupParticipantLike[];
}): Group1MatchAlertPayload | null {
  const qualified = (params.memberRecordMatches || [])
    .filter((m) => Number(m?.score || 0) >= 85 && m?.matchId)
    .sort((a, b) => Number(b?.score || 0) - Number(a?.score || 0));

  if (qualified.length === 0) return null;
  if (!params.memberWhatsappId || isBotCoreJid(params.memberWhatsappId)) return null;
  if (sameMemberIdentity(params.memberWhatsappId, params.incomingRecord?.idUsuarioWhatsapp)) {
    return null;
  }

  let resolvedMemberJid: string | null = null;
  if (Array.isArray(params.groupParticipants) && params.groupParticipants.length > 0) {
    resolvedMemberJid = resolveGroupMemberMentionJid(params.memberWhatsappId, params.groupParticipants);
    if (!resolvedMemberJid) return null;
  } else {
    const originatedInGroup1 = qualified.some((m) => m?.origenId === VECY_OFFICIAL_GROUPS.grupo1.id);
    if (!originatedInGroup1) return null;
    resolvedMemberJid = normalizeParticipantJid(params.memberWhatsappId) || null;
  }

  if (!resolvedMemberJid || isBotCoreJid(resolvedMemberJid)) return null;

  const memberTag = buildBlueMentionTag(resolvedMemberJid, params.memberFallbackName);
  if (!memberTag.mentionJid) return null;

  const seenIds = new Set<string>();
  const uniqueMatches: any[] = [];
  for (const m of qualified) {
    const codeKey = String(m.matchId);
    if (seenIds.has(codeKey)) continue;
    seenIds.add(codeKey);
    uniqueMatches.push(m);
    if (uniqueMatches.length >= 5) break;
  }

  const incomingKindLabel = params.isIncomingProperty ? "nueva Oferta" : "nueva Demanda";
  const memberKindLabel = params.isIncomingProperty ? "tu Demanda vigente" : "tu Oferta vigente";
  const incomingZone =
    sanitizePublicSnippet(
      params.incomingRecord?.addressNeighborhood ||
        params.incomingRecord?.zone ||
        params.incomingRecord?.zonaDeseada ||
        params.incomingRecord?.addressCity ||
        params.incomingRecord?.city ||
        params.incomingRecord?.ciudadDeseada ||
        "Colombia",
      45,
    ) || "Colombia";
  const incomingPriceVal = params.isIncomingProperty
    ? params.incomingRecord?.price || params.incomingRecord?.rentPrice
    : params.incomingRecord?.presupuestoMax || params.incomingRecord?.price;
  const incomingPriceLabel = formatCopLabel(incomingPriceVal);

  const matchCodes: string[] = [];
  const matchLines: string[] = [];
  for (const m of uniqueMatches) {
    const code = `#M${m.matchId}`;
    matchCodes.push(code);
    const score = Math.round(Number(m.score || 85));
    // Plantilla unificada anti-bypass (v34.92): muestra código, %, zona, precio y campos en verde
    // coincidentes del cotejo sin exponer nunca título crudo, contacto, edificio ni grupo de la contraparte.
    const chips = buildGroup1MatchedCriteriaChips({
      offerLike: params.isIncomingProperty ? params.incomingRecord : m,
      demandLike: params.isIncomingProperty ? m : params.incomingRecord,
      positives: Array.isArray(m?.matchedPositives) ? m.matchedPositives : undefined,
    });
    const criteriaLine = chips.length > 0 ? `\n  ✅ *Coincide en:* ${chips.join(" · ")}` : "";

    matchLines.push(
      `• *${code}* (${score}% afinidad)\n` +
      `  📍 ${incomingZone} · 💰 ${incomingPriceLabel} · 🔒 Contraparte verificada en Red VECY` +
      criteriaLine,
    );
  }

  const isMemberProperty = !params.isIncomingProperty;
  const memberSummaryLines: string[] = [];
  const seenMemberIds = new Set<string>();
  for (const m of uniqueMatches) {
    const key = String(m?.id || m?.matchId);
    if (seenMemberIds.has(key)) continue;
    seenMemberIds.add(key);
    const line = buildMemberListingSummaryLine(m, isMemberProperty);
    if (line && !memberSummaryLines.includes(line)) memberSummaryLines.push(line);
    if (memberSummaryLines.length >= 2) break;
  }
  const memberContextBlock = memberSummaryLines.length > 0 ? `${memberSummaryLines.join("\n")}\n\n` : "";
  const primaryMemberRecord = uniqueMatches[0];

  const greeting = getGreetingByTime();
  const text =
    `🎯 *¡NUEVO MATCH EN LA RED VECY!* 🎯\n\n` +
    `¡${greeting}, ${memberTag.mentionText}! 👋🏻 Acaba de ingresar una *${incomingKindLabel}* compatible (*≥ 85%*) con ${memberKindLabel}:\n\n` +
    memberContextBlock +
    `${matchLines.join("\n\n")}\n\n` +
    `📲 *¿Cómo conectar de inmediato?*\n` +
    `Escribe ahora mismo a *Eduardo Rivera o Jani Alves al ${OFFICIAL_BROKER_PHONE_DISPLAY}* indicando el código (${matchCodes.join(", ")}) para validar disponibilidad, agendar por *Vecy Agenda Pro* y coordinar el cierre (*40/20/40* colaborativo o *50/50* en directos VECY). 🤝✨\n\n` +
    `🚀 _Regístrate gratis en nuestro Súper Portal con CRM integrado, Barra Mágica de cruces inteligentes y alertas privadas de MATCH 👉 https://vecygroup.com/planes_`;

  return {
    text,
    mentions: [memberTag.mentionJid],
    matchCodes,
    publisherJid: memberTag.mentionJid,
    isCounterpartAlert: true,
    memberListingId: Number(primaryMemberRecord?.id) || undefined,
    memberListingKind: isMemberProperty ? "offer" : "requirement",
    memberListingSnippet: sanitizePublicSnippet(primaryMemberRecord?.rawText || primaryMemberRecord?.name, 120) || undefined,
    ...(primaryMemberRecord?.memberQuotedMsgRef ? { memberQuotedMsgRef: primaryMemberRecord.memberQuotedMsgRef } : {}),
  };
}

/**
 * Da prioridad al autor de una ficha antes publicada en el Grupo 1. Conserva el aviso
 * a la contraparte cuando ella pertenece al grupo. Cada código se anuncia una vez.
 */
export async function dispatchGroup1CounterpartMatchAlertsIfEligible(params: {
  isIncomingProperty: boolean;
  incomingRecord: any;
  matches: any[];
  groupId?: string;
}): Promise<number> {
  const { incomingRecord, isIncomingProperty } = params;
  if (!incomingRecord?.id || resolveOfficialVecyGroupKey(incomingRecord.origenId) === "grupo1") return 0;
  const matches = eligibleAlertMatches(params.matches);
  if (matches.length === 0) {
    if (Number(incomingRecord.republicacionesCount) > 0 && await hasRecentGroup1Publication(isIncomingProperty, incomingRecord)) {
      await recordGroup1MatchAudit({
        listingId: incomingRecord.id, kind: isIncomingProperty ? "offer" : "requirement", source: "external",
        status: "no_match", matchIds: [], sentCount: 0,
      });
    }
    return 0;
  }
  const matchIds = matches.map(match => Number(match.matchId));
  const idHash = createHash("sha256").update([...matchIds].sort((a, b) => a - b).join(",")).digest("hex");
  const eventKey = `event:${isIncomingProperty ? "offer" : "requirement"}:${incomingRecord.id}:${idHash}`;
  if (group1AlertsInFlight.has(eventKey)) return 0;
  group1AlertsInFlight.add(eventKey);
  try {
    if (!(await getPendingAlertKeys([eventKey])).has(eventKey)) {
      await recordGroup1MatchAudit({
        listingId: incomingRecord.id, kind: isIncomingProperty ? "offer" : "requirement", source: "external",
        status: "duplicate", sentCount: 0, matchIds,
      });
      return 0;
    }
    return await dispatchExternalMatchBatches(params, matches, eventKey);
  } finally {
    group1AlertsInFlight.delete(eventKey);
  }
}

async function dispatchExternalMatchBatches(
  params: { isIncomingProperty: boolean; incomingRecord: any; groupId?: string },
  matches: any[],
  eventKey: string,
): Promise<number> {
  const { incomingRecord, isIncomingProperty } = params;
  const targetGroupId = params.groupId || process.env.WHATSAPP_GROUP_ID || VECY_OFFICIAL_GROUPS.grupo1.id;
  const outcomes: MatchBatchResult[] = [];
  let sentCount = 0;

  try {
    if (incomingRecord.idUsuarioWhatsapp && await hasRecentGroup1Publication(isIncomingProperty, incomingRecord)) {
      const ownerResult = await sendGroup1MatchBatch(targetGroupId, matches, (selected, participants) => {
        const member = resolveGroupMemberMentionJid(incomingRecord.idUsuarioWhatsapp, participants);
        if (!member) return null;
        return buildGroup1MatchAlertPayload({
          isProperty: isIncomingProperty,
          savedRecord: incomingRecord,
          matches: selected,
          publisherJid: member,
          groupParticipants: participants,
        });
      });
      outcomes.push(ownerResult);
      if (ownerResult.status === "sent") sentCount++;
    }
  } catch {
    outcomes.push({ status: "failed", matchIds: matches.map(match => Number(match.matchId)) });
  }

  const groupedByMember = new Map<
    string,
    { memberWhatsappId: string; memberFallbackName?: string; maxScore: number; matches: any[] }
  >();

  for (const m of matches) {
    const score = Number(m.score);
    if (!m.idUsuarioWhatsapp) continue;
    const rawWa = String(m.idUsuarioWhatsapp).trim();
    if (!rawWa || isBotCoreJid(rawWa)) continue;
    if (sameMemberIdentity(rawWa, params.incomingRecord?.idUsuarioWhatsapp)) continue;

    // Regla estricta Grupo 1: un cruce Externo <-> Externo jamás se anuncia en el Grupo 1,
    // aunque uno de los autores también sea miembro. Al menos una de las dos fichas debe
    // haberse publicado efectivamente en el Grupo 1 oficial dentro de los últimos 15 días.
    const counterpartInGroup1 = await hasRecentGroup1Publication(!isIncomingProperty, {
      id: Number(m.id),
      origenId: m.origenId ?? null,
      fechaUltimaPublicacion: m.fechaUltimaPublicacion ?? null,
      createdAt: m.createdAt ?? null,
    });
    if (!counterpartInGroup1) continue;

    // Priorizar el autor real registrado en Grupo 1 (evita no_recipient cuando una ficha
    // vino primero de un grupo externo y luego un miembro la republicó en el Grupo 1).
    const pubMeta = await getRecentGroup1PublicationMeta(!isIncomingProperty, Number(m.id));
    const effectiveWa =
      pubMeta?.publisherJid && !isBotCoreJid(pubMeta.publisherJid)
        ? pubMeta.publisherJid
        : rawWa;
    const effectiveName = pubMeta?.publisherName || m.nombreUsuarioWhatsapp || undefined;
    if (sameMemberIdentity(effectiveWa, params.incomingRecord?.idUsuarioWhatsapp)) continue;

    const enrichedMatch = pubMeta?.waMessageId
      ? {
          ...m,
          memberQuotedMsgRef: {
            waMessageId: pubMeta.waMessageId,
            participantJid: effectiveWa,
            snippet: pubMeta.messageSnippet,
          },
        }
      : m;

    const identityKey = getMemberIdentityKey(effectiveWa);
    if (!identityKey) continue;

    const existing = groupedByMember.get(identityKey);
    if (existing) {
      existing.matches.push(enrichedMatch);
      if (score > existing.maxScore) existing.maxScore = score;
    } else {
      groupedByMember.set(identityKey, {
        memberWhatsappId: effectiveWa,
        memberFallbackName: effectiveName,
        maxScore: score,
        matches: [enrichedMatch],
      });
    }
  }

  const orderedGroups = Array.from(groupedByMember.values()).sort((a, b) => b.maxScore - a.maxScore);
  for (const group of orderedGroups) {
    if (sentCount >= MAX_GROUP1_COUNTERPART_ALERTS_PER_INGEST) break;
    const result = await sendGroup1MatchBatch(targetGroupId, group.matches, (selected, groupParticipants) =>
      buildGroup1CounterpartMatchAlertPayload({
        isIncomingProperty, incomingRecord, memberRecordMatches: selected,
        memberWhatsappId: group.memberWhatsappId, memberFallbackName: group.memberFallbackName, groupParticipants,
      }));
    outcomes.push(result);
    if (result.status === "sent") sentCount++;
  }
  const failure = outcomes.find(result => result.status === "failed" || result.status === "unavailable");
  const confirmed = outcomes.find(result => result.messageId);
  if (confirmed?.messageId && sentCount >= MAX_GROUP1_COUNTERPART_ALERTS_PER_INGEST && !failure) {
    await recordConfirmedAlert([eventKey], confirmed.messageId);
  }
  const status = sentCount > 0 ? (failure ? "partial" : "sent") : failure?.status ??
    outcomes.find(result => result.status === "in_progress" || result.status === "duplicate")?.status ?? "no_recipient";
  await recordGroup1MatchAudit({
    listingId: incomingRecord.id, kind: isIncomingProperty ? "offer" : "requirement", source: "external",
    status, sentCount, matchIds: outcomes.length ? outcomes.filter(result => result.status === status ||
      result.status === "sent" || result === failure).flatMap(result => result.matchIds) : matches.map(match => Number(match.matchId)),
  });
  return sentCount;
}

async function persistWelcomeQueueToDb(queue: string[]): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const payload = { queue, updatedAt: new Date().toISOString() };
    await db
      .insert(pendingSessions)
      .values({
        jid: GROUP1_WELCOME_SESSION_KEY,
        sessionData: payload,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: payload,
          updatedAt: new Date(),
        },
      });
  } catch (err: any) {
    console.warn("[GROUP1-WELCOME] No se pudo persistir cola de bienvenida:", err?.message || err);
  }
}

export async function hydrateGroup1WelcomeQueueFromDb(): Promise<string[]> {
  if (welcomeQueueHydrated) return [...welcomeQueueState];
  welcomeQueueHydrated = true;
  if (process.env.NODE_ENV === "test") return [...welcomeQueueState];
  try {
    const db = await getDb();
    if (!db) return [...welcomeQueueState];
    const [row] = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, GROUP1_WELCOME_SESSION_KEY))
      .limit(1);
    const loaded = (row?.sessionData as any)?.queue;
    if (Array.isArray(loaded)) {
      const merged = new Set<string>();
      for (const item of [...loaded, ...welcomeQueueState]) {
        const norm = normalizeParticipantJid(item);
        if (norm && !isBotCoreJid(norm)) merged.add(norm);
      }
      welcomeQueueState = Array.from(merged);
    }
  } catch (err: any) {
    console.warn("[GROUP1-WELCOME] Error hidratando cola de bienvenida:", err?.message || err);
  }
  return [...welcomeQueueState];
}

/**
 * Acumula nuevos ingresos al Grupo 1 y dispara bienvenida en lote al completar 10 miembros.
 */
export async function enqueueGroup1NewParticipants(
  rawParticipants: any[],
  batchSize = GROUP1_WELCOME_BATCH_SIZE,
): Promise<{ shouldSendWelcome: boolean; batchJids: string[]; pendingCount: number }> {
  await hydrateGroup1WelcomeQueueFromDb();

  const existingCores = new Set(welcomeQueueState.map((j) => extractCoreDigits(j)).filter(Boolean));
  for (const raw of rawParticipants || []) {
    const norm = normalizeParticipantJid(raw);
    if (!norm || isBotCoreJid(norm)) continue;
    const core = extractCoreDigits(norm);
    if (core && existingCores.has(core)) continue;
    if (core) existingCores.add(core);
    welcomeQueueState.push(norm);
  }

  if (welcomeQueueState.length >= batchSize) {
    const batchJids = welcomeQueueState.slice(0, batchSize);
    welcomeQueueState = welcomeQueueState.slice(batchSize);
    await persistWelcomeQueueToDb(welcomeQueueState);
    return {
      shouldSendWelcome: true,
      batchJids,
      pendingCount: welcomeQueueState.length,
    };
  }

  await persistWelcomeQueueToDb(welcomeQueueState);
  return {
    shouldSendWelcome: false,
    batchJids: [],
    pendingCount: welcomeQueueState.length,
  };
}

export async function getGroup1ActiveInventoryStats(): Promise<Group1InventoryStats> {
  if (process.env.NODE_ENV === "test") {
    return { activeOffersCount: 0, activeRequirementsCount: 0 };
  }
  try {
    const db = await getDb();
    if (!db) return { activeOffersCount: 0, activeRequirementsCount: 0 };
    const [offersRes] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(properties)
      .where(
        and(
          eq(properties.available, true),
          sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt}) >= NOW() - INTERVAL '15 days'`,
        ),
      );
    const [reqsRes] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(requirements)
      .where(
        and(
          eq(requirements.status, "active"),
          sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt}) >= NOW() - INTERVAL '15 days'`,
        ),
      );
    return {
      activeOffersCount: Number(offersRes?.count || 0),
      activeRequirementsCount: Number(reqsRes?.count || 0),
    };
  } catch {
    return { activeOffersCount: 0, activeRequirementsCount: 0 };
  }
}

/**
 * Genera el mensaje consolidado de bienvenida para cada bloque de 10 nuevos miembros del Grupo 1.
 */
export function buildGroup1BatchWelcomeMessage(
  batchJids: string[],
  stats?: Group1InventoryStats,
): { text: string; mentions: string[] } {
  const mentions: string[] = [];
  const memberListLines: string[] = [];

  batchJids.forEach((jid, idx) => {
    const tag = buildBlueMentionTag(jid);
    if (tag.mentionJid && !mentions.includes(tag.mentionJid)) {
      mentions.push(tag.mentionJid);
    }
    memberListLines.push(`${idx + 1}. ${tag.mentionText}`);
  });

  const offersCount = Number(stats?.activeOffersCount || 0);
  const reqsCount = Number(stats?.activeRequirementsCount || 0);
  const inventoryLine =
    offersCount > 0 || reqsCount > 0
      ? `📊 *Inventario vivo en los últimos 15 días:* *${offersCount} Ofertas* y *${reqsCount} Demandas* activas listas para cruce.\n`
      : "";

  const text =
    `🎉 *¡BIENVENIDOS A ${VECY_OFFICIAL_GROUPS.grupo1.name}!* 🎉\n\n` +
    `Saludamos a nuestros *${batchJids.length} nuevos colegas*:\n` +
    `${memberListLines.join("\n")}\n\n` +
    `🤖 Soy *JanIA*, la IA administradora de este grupo *24/7*. Así trabajamos aquí para que cierres más rápido:\n\n` +
    `1️⃣ *Publica Ofertas, Demandas, Permutas y Arriendos con opción de compra* (texto, flyer o video con datos completos). Todo sube automático a nuestras tiendas con vigencia estricta de *15 días*:\n` +
    `• 🏷️ Tienda de Ofertas: https://vecygroup.com/ofertas\n` +
    `• 📝 Tienda de Demandas: https://vecygroup.com/demandas\n` +
    inventoryLine +
    `\n2️⃣ *Alertas de MATCH (#M...):* Cuando tu publicación cruza ≥ 85% con otra oferta/demanda, te etiqueto aquí mismo con el código para que escribas a *Eduardo o Jani al ${OFFICIAL_BROKER_PHONE_DISPLAY}*.\n` +
    `3️⃣ *Buscador inteligente:* Si buscas algo publicado recientemente, etiqueta a *@JanIA* indicando tipo, zona o presupuesto.\n` +
    `4️⃣ *Reglas de comisión y orden:*\n` +
    `• 🤝 Cruces colaborativos y propiedades en alianza: *40 / 20 / 40*\n` +
    `• 🏠 Propiedades directas propias de VECY: *50 / 50*\n` +
    `• 🚫 *Cero spam (borrado ipso facto):* prohibido publicar cursos, marketing, servicios externos, links a otros grupos/canales, Zoom/Meet, política, religión o tarjetas navideñas/festivas.\n` +
    `• 🔕 Si prefieres silenciar las notificaciones del grupo, etiqueta a *@JanIA* diciendo *"cómo silencio el grupo"*.\n\n` +
    `📄 Condiciones oficiales: https://vecygroup.com/terminos-y-condiciones\n` +
    `💡 Consultas legales/avalúos: ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
    `🚀 Comunidad Proyecto VECY: ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}`;

  return { text, mentions };
}

export function isQuietNightHourForGroup1Alerts(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (hour === 22 && minute >= 30) || hour >= 23 || hour < 5;
}

export async function dispatchPendingGroup1MatchAlerts(options?: {
  now?: Date;
  forceQuietHours?: boolean;
  targetGroupId?: string;
  maxBatches?: number;
}): Promise<{
  sentAlerts: number;
  skippedQuietHours: boolean;
  candidateMatches: number;
  dispatchedCodes: string[];
  skippedInFlight?: boolean;
  skippedDetails?: Array<{ status: string; member: string; matchIds: number[] }>;
}> {
  const now = options?.now ?? new Date();
  if (!options?.forceQuietHours && isQuietNightHourForGroup1Alerts(now)) {
    return { sentAlerts: 0, skippedQuietHours: true, candidateMatches: 0, dispatchedCodes: [] };
  }

  if (group1SweepInFlight) {
    console.warn("[GROUP1-SWEEP] ⏭️ Barrido de alertas MATCH ya está en curso; omitiendo ejecución concurrente.");
    return {
      sentAlerts: 0,
      skippedQuietHours: false,
      candidateMatches: 0,
      dispatchedCodes: [],
      skippedInFlight: true,
    };
  }
  group1SweepInFlight = true;

  try {
    const db = await getDb();
    if (!db) {
      return { sentAlerts: 0, skippedQuietHours: false, candidateMatches: 0, dispatchedCodes: [] };
    }

    const targetGroupId = options?.targetGroupId || process.env.WHATSAPP_GROUP_ID || VECY_OFFICIAL_GROUPS.grupo1.id;
    const maxBatches = Math.max(1, options?.maxBatches ?? 10);

    // Cargar publicaciones recientes del Grupo 1 (directas o republicadas) en últimos 15 días
    const g1PubRows = await db
      .select({
        jid: pendingSessions.jid,
        sessionData: pendingSessions.sessionData,
        updatedAt: pendingSessions.updatedAt,
      })
      .from(pendingSessions)
      .where(
        and(
          sql`${pendingSessions.jid} LIKE 'group1-publication:%'`,
          sql`${pendingSessions.updatedAt} >= NOW() - INTERVAL '15 days'`,
        ),
      )
      .orderBy(pendingSessions.updatedAt);
    const g1OfferIds = new Set<number>();
    const g1ReqIds = new Set<number>();
    type G1PublisherMeta = {
      publisherJid?: string;
      publisherName?: string;
      waMessageId?: string;
      messageSnippet?: string;
    };
    const g1OfferPublishers = new Map<number, G1PublisherMeta>();
    const g1ReqPublishers = new Map<number, G1PublisherMeta>();
    for (const row of g1PubRows) {
      const parts = String(row.jid || "").split(":");
      const kind = parts[1];
      const listingId = Number(parts[2]);
      if (!Number.isSafeInteger(listingId) || listingId <= 0) continue;
      const sd = (row.sessionData && typeof row.sessionData === "object")
        ? (row.sessionData as Record<string, any>)
        : null;
      const pubJid = typeof sd?.publisherJid === "string" ? sd.publisherJid.trim() : "";
      const pubName = typeof sd?.publisherName === "string" ? sd.publisherName.trim() : "";
      const waMessageId = typeof sd?.waMessageId === "string" ? sd.waMessageId.trim() : "";
      const messageSnippet = typeof sd?.messageSnippet === "string" ? sd.messageSnippet.trim() : "";
      const prevMap = kind === "offer" ? g1OfferPublishers : g1ReqPublishers;
      if (kind === "offer") g1OfferIds.add(listingId);
      else if (kind === "requirement") g1ReqIds.add(listingId);
      else continue;
      const prev = prevMap.get(listingId) || {};
      const next: G1PublisherMeta = {
        ...prev,
        ...(pubJid && !isBotCoreJid(pubJid) ? { publisherJid: pubJid } : {}),
        ...(pubName ? { publisherName: pubName } : {}),
        ...(waMessageId ? { waMessageId } : {}),
        ...(messageSnippet ? { messageSnippet } : {}),
      };
      if (Object.keys(next).length > 0) prevMap.set(listingId, next);
    }

    // Incluir también ofertas históricas recientes del Grupo 1 registradas en property_publication_history
    try {
      const legacyG1Offers = await db
        .select({ propertyId: propertyPublicationHistory.propertyId })
        .from(propertyPublicationHistory)
        .where(
          and(
            eq(propertyPublicationHistory.grupo, VECY_OFFICIAL_GROUPS.grupo1.name),
            sql`${propertyPublicationHistory.fecha} >= NOW() - INTERVAL '15 days'`,
          ),
        );
      for (const r of legacyG1Offers) {
        if (Number.isSafeInteger(r.propertyId) && r.propertyId > 0) {
          g1OfferIds.add(r.propertyId);
        }
      }
    } catch (_) {}

    // Matches vigentes ≥ 85 %
    const rows = await db
      .select({
        matchId: propertyMatches.id,
        matchScore: propertyMatches.matchScore,
        matchExplanation: propertyMatches.matchExplanation,
        prop: properties,
        req: requirements,
      })
      .from(propertyMatches)
      .innerJoin(properties, eq(properties.id, propertyMatches.propertyId))
      .innerJoin(requirements, eq(requirements.id, propertyMatches.requirementId))
      .where(
        and(
          eq(properties.available, true),
          eq(requirements.status, "active"),
          sql`${propertyMatches.matchScore} >= 85`,
          sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt}) >= NOW() - INTERVAL '15 days'`,
          sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt}) >= NOW() - INTERVAL '15 days'`,
        ),
      )
      .orderBy(desc(propertyMatches.matchScore));

    // Filtrar solo cruces donde al menos una ficha sea del Grupo 1 (nunca Externo ↔ Externo)
    const g1Candidates = rows.filter(({ prop, req }) => {
      const propInG1 = prop.origenId === targetGroupId || g1OfferIds.has(prop.id);
      const reqInG1 = req.origenId === targetGroupId || g1ReqIds.has(req.id);
      if (!propInG1 && !reqInG1) return false;
      if (sameMemberIdentity(prop.idUsuarioWhatsapp, req.idUsuarioWhatsapp)) return false;
      return true;
    });

    if (g1Candidates.length === 0) {
      return { sentAlerts: 0, skippedQuietHours: false, candidateMatches: 0, dispatchedCodes: [] };
    }

    const pendingKeys = await getPendingAlertKeys(
      g1Candidates.map((r) => `counterpart:match:${r.matchId}`),
    );
    const unsentCandidates = g1Candidates.filter((r) =>
      pendingKeys.has(`counterpart:match:${r.matchId}`),
    );

    if (unsentCandidates.length === 0) {
      return { sentAlerts: 0, skippedQuietHours: false, candidateMatches: 0, dispatchedCodes: [] };
    }

    // Agrupar por miembro autor del Grupo 1 (priorizando el autor real de la publicación en G1)
    type PendingGroupEntry = {
      memberWhatsappId: string;
      memberFallbackName?: string;
      isIncomingProperty: boolean;
      incomingRecord: any;
      matches: any[];
      maxScore: number;
    };
    const grouped = new Map<string, PendingGroupEntry>();

    for (const row of unsentCandidates) {
      const propInG1 = row.prop.origenId === targetGroupId || g1OfferIds.has(row.prop.id);
      const reqInG1 = row.req.origenId === targetGroupId || g1ReqIds.has(row.req.id);
      const score = Number(row.matchScore);
      const positives = Array.isArray((row.matchExplanation as any)?.positives)
        ? (row.matchExplanation as any).positives
        : [];

      // Si la demanda está en G1 (o ambas), avisamos al autor de la demanda sobre la oferta compatible
      const targetIsDemandAuthor = reqInG1 && Boolean(g1ReqPublishers.get(row.req.id)?.publisherJid || row.req.idUsuarioWhatsapp);
      const g1Pub = targetIsDemandAuthor
        ? g1ReqPublishers.get(row.req.id)
        : g1OfferPublishers.get(row.prop.id);
      const memberWa = g1Pub?.publisherJid
        ? g1Pub.publisherJid
        : targetIsDemandAuthor
          ? String(row.req.idUsuarioWhatsapp || "").trim()
          : String(row.prop.idUsuarioWhatsapp || "").trim();
      const memberName = g1Pub?.publisherName
        ? g1Pub.publisherName
        : targetIsDemandAuthor
          ? (row.req as any).nombreUsuarioWhatsapp || undefined
          : (row.prop as any).nombreUsuarioWhatsapp || undefined;
      if (!memberWa || isBotCoreJid(memberWa)) continue;

      const identityKey = getMemberIdentityKey(memberWa);
      if (!identityKey) continue;

      // isIncomingProperty = true cuando avisamos al autor de la demanda sobre una oferta entrante
      const isIncomingProperty = targetIsDemandAuthor;
      const incomingRecord = isIncomingProperty ? row.prop : row.req;
      const counterpartRecord = isIncomingProperty ? row.req : row.prop;
      const enrichedMatch = {
        ...counterpartRecord,
        matchId: row.matchId,
        score,
        origenId: targetGroupId,
        matchedPositives: positives,
        ...(g1Pub?.waMessageId
          ? {
              memberQuotedMsgRef: {
                waMessageId: g1Pub.waMessageId,
                participantJid: g1Pub.publisherJid || memberWa,
                snippet: g1Pub.messageSnippet,
              },
            }
          : {}),
      };

      const existing = grouped.get(identityKey);
      if (existing && existing.isIncomingProperty === isIncomingProperty) {
        existing.matches.push(enrichedMatch);
        if (score > existing.maxScore) existing.maxScore = score;
      } else {
        const groupKey = `${identityKey}:${isIncomingProperty ? "p" : "r"}`;
        const existingTyped = grouped.get(groupKey);
        if (existingTyped) {
          existingTyped.matches.push(enrichedMatch);
          if (score > existingTyped.maxScore) existingTyped.maxScore = score;
        } else {
          grouped.set(groupKey, {
            memberWhatsappId: memberWa,
            memberFallbackName: memberName,
            isIncomingProperty,
            incomingRecord,
            matches: [enrichedMatch],
            maxScore: score,
          });
        }
      }
    }

    let sentAlerts = 0;
    const dispatchedCodes: string[] = [];
    const skippedDetails: Array<{ status: string; member: string; matchIds: number[] }> = [];
    const orderedGroups = [...grouped.values()].sort((a, b) => b.maxScore - a.maxScore);

    for (const grp of orderedGroups) {
      if (sentAlerts >= maxBatches) break;
      const result = await sendGroup1MatchBatch(targetGroupId, grp.matches, (selected, participants) =>
        buildGroup1CounterpartMatchAlertPayload({
          isIncomingProperty: grp.isIncomingProperty,
          incomingRecord: grp.incomingRecord,
          memberRecordMatches: selected,
          memberWhatsappId: grp.memberWhatsappId,
          memberFallbackName: grp.memberFallbackName,
          groupParticipants: participants,
        }),
      );
      if (result.status === "sent") {
        sentAlerts++;
        dispatchedCodes.push(...result.matchIds.map((id) => `#M${id}`));
        if (sentAlerts < maxBatches) {
          await new Promise((r) => setTimeout(r, 2800));
        }
      } else {
        skippedDetails.push({
          status: result.status,
          member: grp.memberWhatsappId,
          matchIds: result.matchIds,
        });
        console.warn(
          `[GROUP1-SWEEP] ⚠️ Lote omitido (status=${result.status}, member=${grp.memberWhatsappId}, matches=${result.matchIds.map((id) => `#M${id}`).join(",")})`,
        );
      }
    }

    return {
      sentAlerts,
      skippedQuietHours: false,
      candidateMatches: unsentCandidates.length,
      dispatchedCodes,
      ...(skippedDetails.length > 0 ? { skippedDetails } : {}),
    };
  } finally {
    group1SweepInFlight = false;
  }
}

export function resetGroup1CommunityStateForTests(): void {
  welcomeQueueState = [];
  welcomeQueueHydrated = false;
  matchAlertSender = null;
  recentMatchAlertDispatchMap.clear();
  group1AlertsInFlight.clear();
  group1SweepInFlight = false;
}
