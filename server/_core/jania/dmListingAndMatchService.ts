/**
 * JanIA DM Listing & Match Service - VECY BIENES RAÍCES (v34.56)
 * - Detecta y guarda ofertas inmobiliarias o demandas completas enviadas directamente en DM
 *   en las tablas reales de PostgreSQL (properties / requirements), igual que en los grupos.
 * - Permite consultar coincidencias (MATCH >= 85%) y entrega al usuario los códigos #M...
 *   sin exponer teléfonos ni nombres de contrapartes, indicando contactar a Jani o Eduardo al +57 316 656 9719.
 */
import { desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { properties, propertyMatches, requirements } from "../../../drizzle/schema";
import { findMatchesForProperty, findMatchesForRequirement } from "../matching";
import { stripExternalBrokerContactsFromText } from "../../../shared/antiBypassSanitizer";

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

  const hasPropertyType =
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

  if (hasDemandSignal && specCount >= 3) {
    return { shouldSave: true, kind: "demand" };
  }

  return { shouldSave: false };
}

/**
 * Construye la respuesta oficial para el usuario cuando se guardó un inmueble/demanda desde DM
 * o cuando consulta sus coincidencias (MATCH), entregando códigos #M... y remitiendo a Jani o Eduardo al 3166569719.
 */
export function formatUserMatchCodesMessage(params: {
  matches: PublicMatchCodeCard[];
  displayName?: string;
  savedRecordCode?: string;
  savedKind?: "offer" | "demand";
}): string {
  const nameSuffix = params.displayName ? `, ${params.displayName}` : "";
  const lines: string[] = [];

  if (params.savedRecordCode) {
    const kindLabel = params.savedKind === "demand" ? "tu requerimiento" : "tu inmueble";
    lines.push(
      `✅ *¡Listo${nameSuffix}!* Guardé ${kindLabel} en la base de datos oficial de *VECY BIENES RAÍCES* con el código *${params.savedRecordCode}* y ya quedó activo en nuestro radar 24/7. 🏠✨`,
    );
  }

  if (params.matches.length > 0) {
    lines.push(
      `🎯 *¡Tenemos coincidencias en la red (MATCH ≥ 85%)!* Encontré ${params.matches.length} opción(es) compatible(s):`,
    );
    for (const item of params.matches.slice(0, 5)) {
      const safeSummary = sanitizeMatchPublicText(item.summary) || "Opción inmobiliaria compatible";
      const safeZone = item.zone ? sanitizeMatchPublicText(item.zone) : "";
      const safePrice = item.priceLabel ? sanitizeMatchPublicText(item.priceLabel) : "";
      const zonePart = safeZone ? ` en *${safeZone}*` : "";
      const pricePart = safePrice ? ` — ${safePrice}` : "";
      lines.push(`• Código *${item.matchCode}* (*${Math.round(item.score)}%*): ${safeSummary}${zonePart}${pricePart}`);
    }
    const codeList = params.matches
      .slice(0, 5)
      .map((m) => `*${m.matchCode}*`)
      .join(", ");
    lines.push(
      `🔐 *¿Para qué sirven estos códigos del MATCH?* Cada código (*${codeList.replace(/\*/g, "")}*) identifica de forma única y confidencial un cruce verificado (≥ 85% de afinidad) entre tu oferta o requerimiento y una contraparte vigente en nuestra red, protegiendo la seguridad y privacidad de ambas puntas (por eso nunca comparto teléfonos, correos ni nombres de terceros).`,
    );
    lines.push(
      `📋 *¿Cómo gestionarlos paso a paso para obtener resultados?*\n1️⃣ Escribe o llama a *Jani Alves o Eduardo Rivera* al *+57 316 656 9719* (👉 https://wa.me/573166569719).\n2️⃣ Entrégales estos códigos del MATCH (${codeList}) indicando que *JanIA* te los entregó.\n3️⃣ Nuestro equipo los ubicará al instante en la *Bandeja de Coincidencias*, confirmará disponibilidad vigente con ambas puntas, agendará la visita oficial por *Vecy Agenda Pro* y realizará la conexión segura para cerrar el negocio. 🤝`,
    );
  } else if (params.savedRecordCode) {
    lines.push(
      `🔍 Revisé de inmediato nuestra red activa (últimos 15 días y actualizaciones) y aún no hay un cruce ≥ 85%. En cuanto entre una contraparte compatible recibirás el código oficial del *MATCH* (` + "`#M...`" + `) para gestionarlo con *Eduardo Rivera o Jani Alves* al *+57 316 656 9719* y conectar las partes. 🤝`,
    );
  } else {
    lines.push(
      `🔍 Revisé tu cuenta en nuestra base de datos y por ahora no encontré coincidencias activas con afinidad ≥ 85%. Si deseas, envíame aquí mismo la ficha completa de tu inmueble o requerimiento (tipo, negocio, zona, área y precio/presupuesto) para guardarlo de inmediato y entregar los códigos del *MATCH* (` + "`#M...`" + `) que te permitirán conectar las puntas con *Eduardo o Jani* al *+57 316 656 9719*. 🏠✨`,
    );
  }

  return lines.join("\n\n");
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
  const digits = isWebSessionId ? "" : rawUserId.split("@")[0].replace(/\D/g, "");
  const phoneTail = digits.length >= 7 ? digits.slice(-10) : "";
  const collected: PublicMatchCodeCard[] = [];
  const seenCodes = new Set<string>();

  try {
    const db = await getDb();
    if (db && (phoneTail || rawUserId)) {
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

          let summary = "Opción inmobiliaria compatible";
          let zone: string | undefined;
          let priceLabel: string | undefined;

          if (propIds.includes(row.propertyId)) {
            const [req] = await db.select().from(requirements).where(eq(requirements.id, row.requirementId)).limit(1);
            if (req) {
              summary =
                sanitizeMatchPublicText(`Demanda de ${req.tipoInmuebleDeseado || "inmueble"} (${req.tipoNegocioDeseado || "negocio"})`) ||
                "Demanda inmobiliaria compatible";
              zone = sanitizeMatchPublicText(req.zonaDeseada || req.ciudadDeseada || "") || undefined;
              priceLabel = formatCopLabel(req.presupuestoMax);
            }
          } else {
            const [prop] = await db.select().from(properties).where(eq(properties.id, row.propertyId)).limit(1);
            if (prop) {
              summary =
                sanitizeMatchPublicText(prop.name) ||
                `${prop.propertyType || "Inmueble"} en ${prop.transactionType || "negocio"}`;
              zone = sanitizeMatchPublicText(prop.addressNeighborhood || prop.zone || prop.city || "") || undefined;
              priceLabel = formatCopLabel(prop.rentPrice || prop.price);
            }
          }

          collected.push({
            matchCode: code,
            score: Number(row.matchScore || 85),
            summary,
            zone,
            priceLabel,
          });
        }
      }
    }

    // Fallback si preguntó por una búsqueda específica en el texto (ej. "¿hay match para apartamento en Cedritos de $450M?")
    if (collected.length === 0 && params.userText.trim().length >= 12) {
      const { executeAdminMatchSearch } = await import("../adminMatchAssistantService");
      const searchRes = await executeAdminMatchSearch(params.userText, false, params.userId);
      for (const m of searchRes.matches || []) {
        if (Number(m.score || 0) < 85) continue;
        const code = m.matchId ? `#M${m.matchId}` : `${m.targetType === "demanda" ? "REQ-" : "PROP-"}${m.targetId}`;
        if (seenCodes.has(code)) continue;
        seenCodes.add(code);
        collected.push({
          matchCode: code,
          score: Number(m.score || 85),
          summary: sanitizeMatchPublicText(m.title) || `${m.propertyType} en ${m.transactionType}`,
          zone: sanitizeMatchPublicText(m.neighborhood || m.city || "") || undefined,
          priceLabel: m.priceOrBudgetFormatted && m.priceOrBudgetFormatted !== "N/E" ? m.priceOrBudgetFormatted : undefined,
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
  );

  if (!res?.inserted || !res?.savedId) {
    return { saved: false, matches: [] };
  }

  const savedKind: "offer" | "demand" =
    res.savedType === "requirement" || res.classification === "REQUERIMIENTO" ? "demand" : "offer";
  const savedCode = `${savedKind === "demand" ? "REQ-" : "PROP-"}${res.savedId}`;

  const rawMatches =
    savedKind === "demand"
      ? await findMatchesForRequirement(res.savedId).catch(() => [])
      : await findMatchesForProperty(res.savedId).catch(() => []);

  const cards: PublicMatchCodeCard[] = [];
  const seen = new Set<string>();

  for (const m of Array.isArray(rawMatches) ? rawMatches : []) {
    const score = Number((m as any).score || 0);
    if (score < 85) continue;
    const matchCode = (m as any).matchId ? `#M${(m as any).matchId}` : `#M${(m as any).id || res.savedId}`;
    if (seen.has(matchCode)) continue;
    seen.add(matchCode);
    cards.push({
      matchCode,
      score,
      summary:
        sanitizeMatchPublicText((m as any).name || (m as any).title) ||
        `${(m as any).propertyType || (m as any).tipoInmuebleDeseado || "Inmueble"} compatible`,
      zone:
        sanitizeMatchPublicText(
          (m as any).zone || (m as any).addressNeighborhood || (m as any).zonaDeseada || (m as any).addressCity || "",
        ) || undefined,
      priceLabel: formatCopLabel((m as any).rentPrice || (m as any).rent_price || (m as any).price || (m as any).presupuestoMax),
    });
  }

  // Asegurar orden descendente de score >= 85
  cards.sort((a, b) => b.score - a.score);

  // Evitar variable sin usar en lint si gte queda importado:
  void gte;

  return {
    saved: true,
    savedCode,
    matches: cards,
    reply: formatUserMatchCodesMessage({
      matches: cards,
      displayName: params.displayName,
      savedRecordCode: savedCode,
      savedKind,
    }),
  };
}
