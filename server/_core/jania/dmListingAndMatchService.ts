/**
 * JanIA DM Listing & Match Service - VECY BIENES RAÍCES (v34.56)
 * - Detecta y guarda ofertas inmobiliarias o demandas completas enviadas directamente en DM
 *   en las tablas reales de PostgreSQL (properties / requirements), igual que en los grupos.
 * - Permite consultar coincidencias (MATCH >= 85%) y entrega al usuario los códigos #M...
 *   sin exponer teléfonos ni nombres de contrapartes, indicando contactar a Jani o Eduardo al +57 316 656 9719.
 */
import { desc, eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { properties, propertyMatches, requirements, users } from "../../../drizzle/schema";
import { findMatchesForProperty, findMatchesForRequirement } from "../matching";
import { stripExternalBrokerContactsFromText } from "../../../shared/antiBypassSanitizer";
import { detectParkingListingType } from "../../../shared/colombiaCatalog";
import type { FlyerVisionResult } from "./types";
import type { PrivateMatchUpdate } from "./privateMatchFollowup";

const WEB_AUTHENTICATED_USER_ID_RE = /^web-(?:admin-web-user-|user-|admin-)(\d+)$/i;

export function buildPortalRegistrationCueMessage(): string {
  return (
    `🌟 *Crea tu cuenta gratis en VECY* y usa tu panel para gestionar tus ofertas y demandas.\n` +
    `Consulta qué planes incluyen *página web personalizable*, *fichas con tu marca*, *CRM* y herramientas de *JanIA*.\n\n` +
    `👉 Regístrate gratis aquí: https://vecy-bienes-raices.vercel.app/login?mode=register\n` +
    `💎 Conoce nuestros planes: https://vecy-bienes-raices.vercel.app/planes\n` +
    `_¿Te gustaría registrarte gratis o conocer más sobre nuestros planes?_`
  );
}

async function isUnregisteredForWebPortal(userId: string): Promise<boolean> {
  const raw = String(userId || "").trim();
  if (!raw) return true;
  if (WEB_AUTHENTICATED_USER_ID_RE.test(raw)) return false;

  const digits = /^(?:web-|guest-)/i.test(raw) ? "" : raw.split("@")[0].split(":")[0].replace(/\D/g, "");
  if (!digits) return true;
  const tail = digits.length >= 10 ? digits.slice(-10) : digits;

  try {
    const db = await getDb();
    if (!db) return true;
    const matched = await db
      .select({
        id: users.id,
        email: users.email,
        loginMethod: users.loginMethod,
      })
      .from(users)
      .where(or(eq(users.phone, digits), sql`${users.phone} LIKE ${"%" + tail + "%"}`))
      .limit(1);
    const u = matched[0];
    if (!u) return true;
    const hasWebEmail = Boolean(String(u.email || "").trim());
    const hasWebLogin = Boolean(u.loginMethod && u.loginMethod !== "whatsapp");
    return !(hasWebEmail && hasWebLogin);
  } catch {
    return true;
  }
}

export interface PublicMatchCodeCard {
  matchCode: string;
  score: number;
  summary: string;
  zone?: string;
  priceLabel?: string;
}

const OFFICIAL_SAFE_PHONE_TAILS = new Set(["3166569719", "3192919978"]);

/**
 * Sanitiza cualquier texto de oferta/demanda o reporte de MATCH para uso público o DM,
 * eliminando teléfonos/WhatsApps externos, enlaces wa.me de terceros, correos electrónicos
 * y nombres de brókers externos, preservando únicamente las líneas oficiales de VECY.
 */
export function sanitizeMatchPublicText(text?: string | null): string {
  if (!text || typeof text !== "string") return "";

  // Proteger temporalmente las líneas y enlaces oficiales de VECY antes de ejecutar stripExternalBrokerContactsFromText
  const placeholders: Array<{ token: string; original: string }> = [];
  let working = text;

  const protectPattern = (regex: RegExp) => {
    working = working.replace(regex, (match) => {
      const token = `__VECY_OFFICIAL_${placeholders.length}__`;
      placeholders.push({ token, original: match });
      return token;
    });
  };

  protectPattern(/https?:\/\/(?:api\.whatsapp\.com\/send\?phone=|wa\.me\/)\+?57(?:3166569719|3192919978)[^\s)]*/gi);
  protectPattern(/https?:\/\/(?:www\.)?vecygroup\.com[^\s)]*/gi);
  protectPattern(/(?:\+?\s*57[\s.-]*)?(?:316[\s.-]*656[\s.-]*9719|319[\s.-]*291[\s.-]*9978)\b/g);
  protectPattern(/[a-zA-Z0-9._%+-]+@(?:vecygroup\.com|vecy\.network)\b/gi);

  let cleaned = stripExternalBrokerContactsFromText(working) || working;

  // Eliminar correos electrónicos externos residuales antes de restaurar tokens
  cleaned = cleaned.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]*(?:\.[a-zA-Z]{2,})?/g, "");

  // Restaurar expresiones oficiales protegidas
  for (const { token, original } of placeholders) {
    cleaned = cleaned.replace(token, original);
  }

  // Eliminar enlaces wa.me/<otro>
  cleaned = cleaned.replace(/https?:\/\/(?:api\.whatsapp\.com\/send\?phone=|wa\.me\/)\+?(\d{7,15})[^\s)]*/gi, (full, digits) => {
    const tail = String(digits || "").slice(-10);
    return OFFICIAL_SAFE_PHONE_TAILS.has(tail) ? full : "";
  });

  // Eliminar correos electrónicos externos (preservando solo vecygroup.com / vecy.network)
  cleaned = cleaned.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, (email) => {
    return /@(?:vecygroup\.com|vecy\.network)$/i.test(email) ? email : "";
  });

  // Eliminar secuencias telefónicas (7 a 13 dígitos con o sin +57, espacios o guiones) distintas a las líneas oficiales
  cleaned = cleaned.replace(
    /(?:\+?\s*57[\s.-]*)?(?:\(?0?\d{1,3}\)?[\s.-]*)?\b\d(?:[\s.-]*\d){6,11}\b/g,
    (seq, offset, fullStr) => {
      const digits = seq.replace(/\D/g, "");
      const tail = digits.length >= 10 ? digits.slice(-10) : digits;
      if (OFFICIAL_SAFE_PHONE_TAILS.has(tail)) return seq;
      if (digits.length < 7) return seq;

      // Proteger cifras monetarias en COP/USD y metrajes (ej. $450.000.000 COP, $2.500.000 COP/mes)
      const prevSlice = fullStr.slice(Math.max(0, offset - 6), offset);
      const nextSlice = fullStr.slice(offset + seq.length, offset + seq.length + 14);
      const trimmedSeq = seq.trim();
      if (
        /\$\s*$/.test(prevSlice) ||
        /^\s*(?:COP|USD|millon|m2|m²|mts)/i.test(nextSlice) ||
        /^\d{1,3}(?:\.\d{3}){2,}$/.test(trimmedSeq) ||
        /^\d{1,3}(?:,\d{3}){2,}$/.test(trimmedSeq)
      ) {
        return seq;
      }

      return "";
    },
  );

  return cleaned
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.;:])/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[\s,.;:\-—]+|[\s,.;:\-—]+$/g, "")
    .trim();
}

/**
 * Detecta si en el DM el usuario está preguntando si hay coincidencias o códigos MATCH.
 */
export function isUserMatchCheckRequest(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();
  if (!clean) return false;
  return /\b(?:hay\s+(?:alg[uú]n\s+|alguna[s]?\s+)?(?:match|matches|coincidencias?|clientes?\s+para\s+mi|compradores?\s+para\s+mi|inmuebles?\s+para\s+mi)|tengo\s+(?:alg[uú]n\s+|alguna[s]?\s+)?(?:match|matches|coincidencias?)|revisa(?:me)?\s+(?:si\s+hay\s+)?(?:match|coincidencias?)|ver\s+mis\s+(?:matches|coincidencias)|c[oó]digos?\s+(?:del\s+|de\s+)?match|qu[eé]\s+(?:match|matches|coincidencias)\s+(?:tengo|hay|salieron)|consultar?\s+(?:mis\s+)?(?:matches|coincidencias)|cruces?\s+para\s+mi)\b/i.test(
    clean,
  );
}

/**
 * Detecta si un mensaje de DM es una oferta inmobiliaria o una demanda completa lista para
 * guardar en PostgreSQL y cruzar en el motor de Match (sin activar falsos positivos en consultas
 * jurídicas, avalúos, trámites, agenda o preguntas sobre el catálogo).
 */
export function isDirectDmPropertyOfferOrCompleteDemand(
  text: string,
  hasMedia: boolean = false,
): { shouldSave: boolean; kind?: "offer" | "demand" } {
  if (!text || typeof text !== "string") return { shouldSave: false };
  const clean = text.trim();
  if (clean.length < 25) return { shouldSave: false };
  const lower = clean.toLowerCase();

  // Excluir preguntas legales, notariales, avalúos, trámites o búsqueda de catálogo
  const isNonListingServiceIntent =
    /\b(?:ley\s*820|ley\s*675|promesa\s+de\s+compraventa|minuta|contrato\s+de|escritura|notar[ií]a|notarial|retenci[oó]n|ganancia\s+ocasional|predial|chip|idu|c[eé]dula|antecedentes|rues|nit|aval[uú]o|acm|sondeo|cu[aá]nto\s+vale|precio\s+sugerido|estudio\s+de\s+t[ií]tulos|ctl|agendar|agenda|cita|visita|mu[eé]strame|qu[eé]\s+tienes\s+disponible|cat[aá]logo|hay\s+match|coincidencias?|c[oó]digos?\s+(?:del\s+|de\s+)?match)\b/i.test(
      lower,
    );
  if (isNonListingServiceIntent) return { shouldSave: false };

  // Si es una pregunta abierta corta con '?', normalmente es consulta al catálogo o duda, salvo ficha explícita de publicación
  const isExplicitSaveVerb =
    /\b(?:guarda(?:r|me)?|registra(?:r|me)?|sube|subir|publica(?:r|me)?|radica(?:r|me)?|consigno|quiero\s+(?:vender|arrendar|publicar|subir|registrar|guardar)|tengo\s+(?:en\s+)?(?:venta|arriendo)|vendo|se\s+vende|ofrezco|arriendo|se\s+arrienda|alquilo|se\s+alquila|permuto|se\s+permuta)\b/i.test(
      lower,
    );
  if (clean.includes("?") && !isExplicitSaveVerb) {
    return { shouldSave: false };
  }

  const isParking = detectParkingListingType(clean);
  const hasPropertyType = isParking ||
    /\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|hotel|caba[ñn]a|loft|apartaestudio|penthouse|terreno|predio|quinta|d[úu]plex)\b/i.test(
      lower,
    );
  if (!hasPropertyType) return { shouldSave: false };

  const hasOfferSignal =
    /\b(?:vendo|se\s+vende|en\s+venta|tengo\s+(?:en\s+|para\s+)?venta|ofrezco|arriendo|se\s+arrienda|en\s+arriendo|tengo\s+(?:en\s+|para\s+)?arriendo|alquilo|se\s+alquila|permuto|se\s+permuta|arriendo\s+con\s+opci[oó]n\s+de\s+compra|consigno|quiero\s+(?:vender|arrendar|publicar|subir|guardar|registrar)|guarda(?:r|me)?\s+(?:este\s+|mi\s+)?inmueble|sube\s+(?:este\s+|mi\s+)?inmueble)\b/i.test(
      lower,
    );

  const hasDemandSignal =
    /\b(?:busco|buscamos|necesito|necesitamos|requiero|requerimos|requerimiento|solicito|compro|compramos|cliente\s+busca|comprador\s+busca|tengo\s+cliente)\b/i.test(
      lower,
    );

  // Contar señales estructuradas (ubicación, precio/presupuesto, área, especificaciones físicas)
  let specCount = 0;
  if (/\$\s*\d|\d+[\.,]?\d*\s*(?:millones?|mil\s+millones?|mm\b|m\b)|\b(?:precio|valor|canon|presupuesto)\b/i.test(lower)) {
    specCount++;
  }
  if (/\b\d+[\.,]?\d*\s*(?:m2|m²|mts2?|metros?|ha|hect[aá]reas?|fanegadas?)\b/i.test(lower)) {
    specCount++;
  }
  if (/\b\d+\s*(?:alcobas?|habitaciones?|habs?|ba[ñn]os?|garajes?|parqueaderos?)\b|\bestrato\s*\d\b/i.test(lower)) {
    specCount++;
  }
  if (
    /\b(?:bogot[aá]|medell[ií]n|cali|barranquilla|cartagena|bucaramanga|ch[ií]a|cajic[aá]|subachoque|cedritos|chapinero|chic[oó]|usaqu[eé]n|suba|colina|salitre|niza|envigado|poblado|laureles|barrio|sector|conjunto|urbanizaci[oó]n)\b/i.test(
      lower,
    ) ||
    /\ben\s+[a-záéíóúñ]{3,}/i.test(lower)
  ) {
    specCount++;
  }

  if (hasOfferSignal && !hasDemandSignal && (specCount >= 2 || (hasMedia && specCount >= 1))) {
    return { shouldSave: true, kind: "offer" };
  }

  if (hasDemandSignal && specCount >= (isParking ? 2 : 3)) {
    return { shouldSave: true, kind: "demand" };
  }

  return { shouldSave: false };
}

/**
 * Construye la respuesta oficial para el usuario cuando se guardó un inmueble/demanda desde DM
 * o cuando consulta sus coincidencias (MATCH), entregando códigos #M... y remitiendo a Jani o Eduardo al 3166569719.
 */
export const GROUP1_MATCH_NOTICE = "Los avisos de fichas publicadas en el grupo se consultan en el *Grupo 1 Oficial de VECY*.";

export function formatUserMatchCodesMessage(params: {
  matches: PublicMatchCodeCard[];
  displayName?: string;
  savedRecordCode?: string;
  savedKind?: "offer" | "demand";
  includeRegistrationCue?: boolean;
  gatekeeperNotice?: string | null;
  groupOnly?: boolean;
  privateUpdate?: PrivateMatchUpdate;
}): string {
  const nameSuffix = params.displayName ? `, ${params.displayName}` : "";
  const lines: string[] = [];

  if (params.savedRecordCode) {
    const kindLabel = params.savedKind === "demand" ? "tu requerimiento" : "tu inmueble";
    lines.push(
      `✅ *¡Listo${nameSuffix}!* Guardé ${kindLabel} en la base de datos oficial de *VECY BIENES RAÍCES* con el código *${params.savedRecordCode}*.`,
    );
  }

  if (params.gatekeeperNotice) {
    lines.push(`🛡️ ${params.gatekeeperNotice}`);
  }

  if (params.groupOnly) {
    lines.push(GROUP1_MATCH_NOTICE);
  } else if (params.matches.length > 0) {
    lines.push(
      `🎯 *¡Tenemos coincidencias activas en la red!* Encontré ${params.matches.length} código(s) de *MATCH*:`,
    );
    for (const item of params.matches.slice(0, 5)) {
      lines.push(`• Código *${item.matchCode}*`);
    }
    const codeList = params.matches
      .slice(0, 5)
      .map((m) => `*${m.matchCode}*`)
      .join(", ");
    lines.push(
      `🔐 *¿Para qué sirven estos códigos del MATCH?* Cada código (*${codeList.replace(/\*/g, "")}*) identifica de forma única y confidencial un cruce verificado en nuestra red entre tu publicación y una contraparte vigente, protegiendo los detalles y contactos de ambas puntas.`,
    );
    lines.push(
      `📋 *¿Cómo gestionarlos paso a paso para obtener resultados?*\n1️⃣ Escribe o llama a *Jani Alves o Eduardo Rivera* al *+57 316 656 9719* (👉 https://wa.me/573166569719).\n2️⃣ Entrégales estos códigos del MATCH (${codeList}) indicando que *JanIA* te los entregó.\n3️⃣ Nuestro equipo los ubicará en la *Bandeja de Coincidencias*, hará la presentación oficial y gestionará las visitas y contratos de forma segura. 🤝`,
    );
  } else if (params.savedRecordCode) {
    lines.push(params.privateUpdate?.eligible === false
      ? "La ficha queda pendiente de completar antes de participar en el cotejo."
      : params.privateUpdate?.evaluated
        ? "Por ahora no encontré coincidencias vigentes para esta ficha."
        : "El cruce de tu ficha queda pendiente de confirmación.");
  } else {
    lines.push(
      `🔍 Por ahora no encontré coincidencias activas para esa búsqueda o tu cuenta. Si deseas recibir atención personalizada, comunícate con *Jani Alves o Eduardo Rivera* al *+57 316 656 9719* o envíame la ficha de tu inmueble o requerimiento para registrarlo. 🏠✨`,
    );
  }

  if (params.privateUpdate?.tracking) {
    lines.push("Si aparece una coincidencia nueva mientras la ficha siga vigente, te enviaré el código por este mismo chat.");
  }

  if (params.includeRegistrationCue) {
    lines.push(buildPortalRegistrationCueMessage());
  }

  return lines.join("\n\n");
}

export function formatPrivateListingReceipt(params: {
  savedRecordCode: string;
  savedKind: "offer" | "demand";
  displayName?: string;
  privateUpdate?: PrivateMatchUpdate;
}): string {
  return formatUserMatchCodesMessage({ ...params, matches: toPrivateMatchCards(params.privateUpdate) });
}

function toPrivateMatchCards(update?: PrivateMatchUpdate): PublicMatchCodeCard[] {
  return (update?.matches || []).map(({ matchCode, score }) => ({
    matchCode, score, summary: "Coincidencia confidencial VECY",
  }));
}

function formatCopLabel(val: any): string | undefined {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return `$${Math.round(num).toLocaleString("es-CO")} COP`;
}

/**
 * Consulta coincidencias activas (>= 85%) para un usuario en PostgreSQL a partir de sus inmuebles/requerimientos
 * o de los criterios de su consulta, devolviendo códigos #M... sin revelar teléfonos ni nombres externos.
 */
export async function lookupUserMatchesAndFormatReply(params: {
  userId: string;
  userText: string;
  displayName?: string;
}): Promise<{
  totalFound: number;
  matches: PublicMatchCodeCard[];
  reply: string;
}> {
  const rawUserId = String(params.userId || "").trim();
  const isWebSessionId = /^(?:web-|guest-)/i.test(rawUserId);
  const webUserMatch = /^web-(?:admin-web-user-|user-|admin-)(\d+)$/i.exec(rawUserId);
  const webNumericUserId = webUserMatch ? Number(webUserMatch[1]) : null;
  const digits = isWebSessionId ? "" : rawUserId.split("@")[0].replace(/\D/g, "");
  const phoneTail = digits.length >= 7 ? digits.slice(-10) : "";
  const collected: PublicMatchCodeCard[] = [];
  const seenCodes = new Set<string>();

  try {
    const db = await getDb();
    if (db && (phoneTail || rawUserId || webNumericUserId)) {
      const userProps = phoneTail
        ? await db
            .select()
            .from(properties)
            .where(
              or(
                eq(properties.idUsuarioWhatsapp, rawUserId),
                sql`${properties.idUsuarioWhatsapp} LIKE ${"%" + phoneTail + "%"}`,
              ),
            )
            .orderBy(desc(properties.id))
            .limit(5)
        : webNumericUserId
          ? await db
              .select()
              .from(properties)
              .where(
                or(
                  eq(properties.agentId, webNumericUserId),
                  eq(properties.idUsuarioWhatsapp, rawUserId),
                ),
              )
              .orderBy(desc(properties.id))
              .limit(5)
          : isWebSessionId
            ? await db
                .select()
                .from(properties)
                .where(eq(properties.idUsuarioWhatsapp, rawUserId))
                .orderBy(desc(properties.id))
                .limit(5)
            : [];

      const userReqs = phoneTail
        ? await db
            .select()
            .from(requirements)
            .where(
              or(
                eq(requirements.idUsuarioWhatsapp, rawUserId),
                sql`${requirements.idUsuarioWhatsapp} LIKE ${"%" + phoneTail + "%"}`,
              ),
            )
            .orderBy(desc(requirements.id))
            .limit(5)
        : webNumericUserId
          ? await db
              .select()
              .from(requirements)
              .where(
                or(
                  eq(requirements.userId, webNumericUserId),
                  eq(requirements.idUsuarioWhatsapp, rawUserId),
                ),
              )
              .orderBy(desc(requirements.id))
              .limit(5)
          : isWebSessionId
            ? await db
                .select()
                .from(requirements)
                .where(eq(requirements.idUsuarioWhatsapp, rawUserId))
                .orderBy(desc(requirements.id))
                .limit(5)
            : [];

      const propIds = userProps.map((p) => p.id);
      const reqIds = userReqs.map((r) => r.id);

      // Si tiene registros recientes pero sin cruce ejecutado todavía, correr el motor una vez
      if (propIds.length > 0 || reqIds.length > 0) {
        const existingMatches = await db
          .select()
          .from(propertyMatches)
          .where(
            andConditionsForUser(propIds, reqIds),
          )
          .orderBy(desc(propertyMatches.matchScore), desc(propertyMatches.id))
          .limit(6);

        let rowsToUse = existingMatches.filter((m) => Number(m.matchScore || 0) >= 85);

        if (rowsToUse.length === 0) {
          if (propIds[0]) {
            await findMatchesForProperty(propIds[0]).catch(() => []);
          }
          if (reqIds[0]) {
            await findMatchesForRequirement(reqIds[0]).catch(() => []);
          }
          const refreshed = await db
            .select()
            .from(propertyMatches)
            .where(andConditionsForUser(propIds, reqIds))
            .orderBy(desc(propertyMatches.matchScore), desc(propertyMatches.id))
            .limit(6);
          rowsToUse = refreshed.filter((m) => Number(m.matchScore || 0) >= 85);
        }

        for (const row of rowsToUse) {
          const code = `#M${row.id}`;
          if (seenCodes.has(code)) continue;
          seenCodes.add(code);

          // Modo solo códigos #M... (doctrina VECY): sin revelar resumen, zona, precio ni puntaje de la contraparte
          collected.push({
            matchCode: code,
            score: Number(row.matchScore || 85),
            summary: "Coincidencia confidencial VECY",
          });
        }
      }
    }

    // Fallback si preguntó por una búsqueda específica en el texto (ej. "¿hay match para apartamento en Cedritos de $450M?")
    // Cruza todo el inventario (público y privado) pero SOLO entrega códigos #M... reales existentes en property_matches
    if (collected.length === 0 && params.userText.trim().length >= 12) {
      const { executeAdminMatchSearch } = await import("../adminMatchAssistantService");
      const searchRes = await executeAdminMatchSearch(params.userText, false, db);
      for (const m of searchRes.matches || []) {
        if (Number(m.score || 0) < 85) continue;
        if (!m.matchId) continue;
        const code = `#M${m.matchId}`;
        if (seenCodes.has(code)) continue;
        seenCodes.add(code);
        collected.push({
          matchCode: code,
          score: Number(m.score || 85),
          summary: "Coincidencia confidencial VECY",
        });
      }
    }
  } catch (err: any) {
    console.warn("[dmListingAndMatchService] Error consultando matches de usuario:", err?.message || err);
  }

  return {
    totalFound: collected.length,
    matches: collected,
    reply: formatUserMatchCodesMessage({
      matches: collected,
      displayName: params.displayName,
    }),
  };
}

function andConditionsForUser(propIds: number[], reqIds: number[]) {
  if (propIds.length > 0 && reqIds.length > 0) {
    return or(
      inArray(propertyMatches.propertyId, propIds),
      inArray(propertyMatches.requirementId, reqIds),
    );
  }
  if (propIds.length > 0) {
    return inArray(propertyMatches.propertyId, propIds);
  }
  return inArray(propertyMatches.requirementId, reqIds);
}

/**
 * Guarda un inmueble o demanda completa enviada por chat privado (DM) en PostgreSQL
 * reutilizando el pipeline oficial de extracción (`processWhatsAppMessage`), ejecuta el
 * cruce de Match >= 85% y devuelve la respuesta con códigos #M... y remisión a 3166569719.
 */
export async function saveDmListingAndCheckMatches(params: {
  text: string;
  userId: string;
  userName?: string;
  displayName?: string;
  imageBuffer?: string;
  pdfBuffer?: string;
  pdfMimeType?: string;
  flyerVisionData?: FlyerVisionResult;
  reviewBeforeSave?: boolean;
  singleListing?: boolean;
}): Promise<{
  saved: boolean;
  savedCode?: string;
  matches: PublicMatchCodeCard[];
  reply?: string;
}> {
  const { processWhatsAppMessage } = await import("./handlers/propertiesHandler");
  const hasMedia = Boolean(params.imageBuffer || params.pdfBuffer);

  const res = await processWhatsAppMessage(
    params.text,
    params.userId,
    params.userName,
    hasMedia,
    [],
    undefined,
    params.imageBuffer,
    false,
    params.pdfBuffer,
    params.pdfMimeType,
    undefined, undefined, params.flyerVisionData, undefined,
    { reviewBeforeSave: params.reviewBeforeSave ?? true, singleListing: params.singleListing },
  );

  if (!res?.inserted || !res?.savedId) {
    return { saved: false, matches: [], reply: res?.listingClarification };
  }

  const savedKind: "offer" | "demand" =
    res.savedType === "requirement" || res.classification === "REQUERIMIENTO" ? "demand" : "offer";
  const savedCode = `${savedKind === "demand" ? "REQ-" : "PROP-"}${res.savedId}`;
  const isDmOrigin = !/^(?:web-|guest-)/i.test(String(params.userId || ""));

  const cards = toPrivateMatchCards(res.privateMatchUpdate);
  const includeRegistrationCue = await isUnregisteredForWebPortal(params.userId);
  let gatekeeperNotice: string | null = null;

  try {
    const {
      evaluateAndCleanOfferTextForAutoGate,
      evaluateAndCleanDemandTextForAutoGate,
      autoApproveRegisteredOfferInCleanStore,
      autoApproveRegisteredDemandInCleanStore,
    } = await import("./autoGatekeeperService");
    const webMatch = String(params.userId || "").match(WEB_AUTHENTICATED_USER_ID_RE);
    const ownerUserId = webMatch ? Number(webMatch[1]) : null;

    if (savedKind === "offer") {
      const gate = evaluateAndCleanOfferTextForAutoGate({
        title: params.text.slice(0, 120),
        description: params.text,
        knownAgentNames: params.displayName ? [params.displayName] : [],
      });
      gatekeeperNotice = gate.noticeForUser;
      if (!includeRegistrationCue) {
        await autoApproveRegisteredOfferInCleanStore({
          propertyId: res.savedId,
          propertyType: "apartment",
          transactionType: "venta",
          city: "Bogotá",
          generalZone: "Bogotá",
          title: gate.cleanedTitle,
          description: gate.cleanedDescription || gate.cleanedTitle,
          agentId: ownerUserId,
          agentName: params.displayName || params.userName || null,
          origenTipo: isDmOrigin ? "dm_whatsapp_jania" : "web_chat_jania",
          rawText: params.text,
          originChannel: isDmOrigin ? "dm_whatsapp" : "web",
        });
      }
    } else {
      const gate = evaluateAndCleanDemandTextForAutoGate({
        title: params.text.slice(0, 120),
        rawText: params.text,
        knownPersonNames: params.displayName ? [params.displayName] : [],
      });
      gatekeeperNotice = gate.noticeForUser;
      if (!includeRegistrationCue) {
        await autoApproveRegisteredDemandInCleanStore({
          requirementId: res.savedId,
          transactionType: "venta",
          propertyType: "apartment",
          city: "Bogotá",
          generalZone: "Bogotá",
          summary: gate.cleanedSummary || gate.cleanedTitle,
          userId: ownerUserId,
          requesterName: params.displayName || params.userName || null,
          origenTipo: isDmOrigin ? "dm_whatsapp_jania" : "web_chat_jania",
          rawText: params.text,
        });
      }
    }
  } catch (gateErr: any) {
    console.warn("[dmListingAndMatchService] Aviso en Portero Automático:", gateErr?.message || gateErr);
  }

  return {
    saved: true,
    savedCode,
    matches: cards,
    reply: formatUserMatchCodesMessage({
      matches: cards,
      displayName: params.displayName,
      savedRecordCode: savedCode,
      savedKind,
      includeRegistrationCue,
      gatekeeperNotice,
      privateUpdate: res.privateMatchUpdate,
    }),
  };
}
