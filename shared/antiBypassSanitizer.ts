/**
 * VECY NETWORK — BLINDAJE ANTI-BYPASS Y SANITIZACIÓN DE FICHAS PÚBLICAS (v34.53)
 *
 * Mantiene los flyers de WhatsApp (con marcas y teléfonos de terceros) en bóveda privada
 * para /admin y Mesa de Coincidencias (Match 85%–100%), evitando cualquier fuga de
 * contacto directo en el catálogo público, fichas y previsualizaciones OpenGraph.
 */

const WA_FLYER_URL_RE = /(?:^|\/)flyers\/(?:req_)?wa_[^/?#\s]+/i;

/**
 * Determina si una URL corresponde a un flyer/imagen captado automáticamente desde WhatsApp.
 */
export function isWhatsAppFlyerImageUrl(url: unknown): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return WA_FLYER_URL_RE.test(trimmed);
}

/**
 * Normaliza un valor de imágenes (array o JSON string) a lista de URLs no vacías.
 */
export function normalizeImageArrayInput(images: unknown): string[] {
  if (Array.isArray(images)) {
    return images
      .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
      .map((u) => u.trim());
  }
  if (typeof images === "string") {
    const trimmed = images.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
            .map((u) => u.trim());
        }
      } catch {
        // continuar como cadena simple
      }
    }
    return [trimmed];
  }
  return [];
}

/**
 * Filtra imágenes para exposición pública, excluyendo todo flyer de WhatsApp.
 */
export function filterPublicSafePropertyImages(images: unknown): string[] {
  const list = normalizeImageArrayInput(images);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of list) {
    if (isWhatsAppFlyerImageUrl(url)) continue;
    if (!seen.has(url)) {
      seen.add(url);
      result.push(url);
    }
  }
  return result;
}

/**
 * Recopila URLs de flyers privados desde images y amenities.privateFlyerUrls para /admin.
 */
export function extractPrivateFlyerUrls(images: unknown, amenities?: unknown): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  for (const url of normalizeImageArrayInput(images)) {
    if (isWhatsAppFlyerImageUrl(url) && !seen.has(url)) {
      seen.add(url);
      collected.push(url);
    }
  }

  if (amenities && typeof amenities === "object" && !Array.isArray(amenities)) {
    const rawVault = (amenities as Record<string, unknown>).privateFlyerUrls;
    for (const url of normalizeImageArrayInput(rawVault)) {
      if (!seen.has(url)) {
        seen.add(url);
        collected.push(url);
      }
    }
  }

  return collected;
}

/**
 * Elimina teléfonos, nombres de brókers/inmobiliarias externas, URLs y encabezados
 * de OCR de flyers sin alterar especificaciones técnicas (precio, área, dirección, etc.).
 */
export function stripExternalBrokerContactsFromText(text: string | null | undefined): string {
  const raw = String(text || "").trim();
  if (!raw) return "";

  let clean = raw
    // 1. Líneas completas de contacto explícito (ej. "• 📞 Contacto Broker: 451218629")
    .replace(
      /^[•*\-\s]*📞?\s*(?:contacto\s*(?:br[oó]ker|asesor|directo|inmobiliari[ao])?|br[oó]ker|whatsapp|cel(?:ular)?|tel[eé]fono|mayor(?:es)?\s*informes?|inf(?:ormaci[oó]n)?|ll[aá]manos|escr[ií]benos)\s*[:\-–].*$/gim,
      "",
    )
    // 2. Cabecera del bloque OCR de flyer
    .replace(/📋?\s*Ficha\s+T[eé]cnica\s+Extra[ií]da\s+de\s+Flyer\s*\/?\s*Banner\s*:?/gi, "")
    // 3. Cláusulas OCR embebidas tipo "BROKER: JUAN PABLO TOBO INMO PROPIEDADES 311 291 1829"
    .replace(
      /\b(?:br[oó]ker|asesor(?:a)?\s*(?:inmobiliari[oa]|comercial)?|agente\s*(?:inmobiliari[oa]|comercial)?|contacto\s*(?:br[oó]ker|asesor|directo)?)\s*[:\-–]\s*[^\n($•💰📐🛏️🚿🚗📍🏙️]{1,110}/gi,
      "",
    )
    // 4. Prefijos de inmobiliarias externas frecuentes en logos OCR (conserva VECY si aparece como contexto oficial propio)
    .replace(/(?:^|[\s|•\-–])INMO\s+PROPIEDADES\b/gi, " ")
    .replace(/\b(?:INMOBILIARIA|BIENES\s+RA[IÍ]CES)\s+(?!VECY\b)[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s&.]{2,35}(?=\s*(?:\+?\d|cel|tel|wa|whatsapp|com|co|$|\n|\())/gi, "")
    // 5. Enlaces HTTP/HTTPS, wa.me, www y correos electrónicos
    .replace(/https?:\/\/[^\s)]+/gi, "")
    .replace(/\b(?:www\.)?[a-z0-9-]+\.(?:com|co|net|org|app|io)(?:\/[^\s)]*)?/gi, (m) => {
      if (/\.(jpg|jpeg|png|webp|pdf)$/i.test(m)) return "";
      if (/wa\.me|whatsapp|inmo|fincaraiz|metrocuadrado|ciencuadras|wasi|habi|qrador/i.test(m)) return "";
      return m;
    })
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "")
    .replace(/@[a-z0-9_.-]{3,}/gi, "")
    // 6. Teléfonos junto a palabras clave de contacto (incluye números truncados de 8-10 dígitos como 451218629)
    .replace(
      /(?:\b(?:tel[eé]?(?:fono)?|cel(?:ular)?|wa|whatsapp|contacto|br[oó]ker|llamar|info(?:rmes)?)\b[:.\s#-]*)\+?\d[\d\s.\-()]{6,16}\d/gi,
      "",
    )
    // 7. Celulares y líneas fijas 60x colombianos sin signo $ (protege precios en pesos como $450.000.000)
    .replace(/(?<!\$)\b(?:\+?57[\s.-]*)?(?:3\d{2}|60\d)[\s.-]*\d{3}[\s.-]*\d{4}\b/g, "")
    // 8. Residuos visuales
    .replace(/📞|📋/g, "")
    .replace(/^[•*\-\s]+$/gm, "")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return clean;
}

const COMPETITOR_BRANDS_PUBLIC_RE =
  /\b(?:wasi|qrador|fincar[aá][ií]z|finca\s*r[aá][ií]z|metrocuadrado|metro\s*cuadrado|ciencuadras|cien\s*cuadras|properati|century\s*21|century21|remax|re\/max|ubicapp|houm|habi|olx|mercadolibre)\b/gi;
const EXTERNAL_JID_LID_PUBLIC_RE =
  /\b\d{6,18}@(?:s\.whatsapp\.net|lid|g\.us)\b|\b(?:lid|jid)\s*[:#-]?\s*\d{8,18}\b/gi;
const EXTERNAL_WHATSAPP_WIDGET_PUBLIC_RE =
  /\b(?:widget\s*(?:de)?\s*whatsapp|bot[oó]n\s*(?:de)?\s*whatsapp|escr[ií]beme\s+al\s+whatsapp|contactar\s+(?:al|con\s+el)\s+(?:agente|propietario|asesor))\b/gi;

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Limpieza automática integral para copias públicas (Ofertas y Demandas):
 * remueve contactos externos, enlaces, identificadores WhatsApp/JID/LID, marcas
 * competidoras, llamados externos y nombres personales de agentes/propietarios/solicitantes.
 */
export function scrubPublicRealEstateCopy(
  text: string | null | undefined,
  options?: { knownNames?: Array<string | null | undefined> },
): string {
  const base = stripExternalBrokerContactsFromText(text);
  if (!base) return "";

  let cleaned = base
    .replace(EXTERNAL_JID_LID_PUBLIC_RE, "")
    .replace(COMPETITOR_BRANDS_PUBLIC_RE, "")
    .replace(EXTERNAL_WHATSAPP_WIDGET_PUBLIC_RE, "");

  for (const rawName of options?.knownNames || []) {
    const cleanName = String(rawName || "").trim();
    if (cleanName.length < 4) continue;
    const directRe = new RegExp(`\\b${escapeRegExp(cleanName)}\\b`, "gi");
    cleaned = cleaned.replace(directRe, "");
    const noAccentName = stripAccents(cleanName);
    if (noAccentName.toLowerCase() !== cleanName.toLowerCase()) {
      const words = noAccentName
        .split(/\s+/)
        .filter(Boolean)
        .map((w) =>
          w
            .split("")
            .map((ch) => {
              const lower = ch.toLowerCase();
              if (lower === "a") return "[aá]";
              if (lower === "e") return "[eé]";
              if (lower === "i") return "[ií]";
              if (lower === "o") return "[oó]";
              if (lower === "u") return "[uúü]";
              if (lower === "n") return "[nñ]";
              return escapeRegExp(ch);
            })
            .join(""),
        );
      if (words.length > 0) {
        cleaned = cleaned.replace(new RegExp(`\\b${words.join("\\s+")}\\b`, "gi"), "");
      }
    }
  }

  return cleaned
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;:\-–—])\s*\1+/g, "$1")
    .replace(/^[\s,.;:\-—|/]+|[\s,.;:\-—|/]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Construye una descripción segura y limpia para vitrina pública, con fallback institucional VECY.
 */
export function sanitizePublicPropertyDescription(
  description: string | null | undefined,
  fallbackSpecs?: {
    propertyType?: string | null;
    zone?: string | null;
    city?: string | null;
    areaTotal?: string | number | null;
  },
): string {
  const cleaned = stripExternalBrokerContactsFromText(description);
  if (cleaned.length >= 15) return cleaned;

  const zoneText = [fallbackSpecs?.zone, fallbackSpecs?.city].filter(Boolean).join(", ");
  const areaText = fallbackSpecs?.areaTotal ? ` con ${fallbackSpecs.areaTotal} m²` : "";
  return zoneText
    ? `Activo inmobiliario verificado${areaText} en ${zoneText}. Solicita la ficha completa, galería privada y agenda tu visita guiada oficial con Vecy Bienes Raíces.`
    : "Activo inmobiliario verificado en la red de Vecy Bienes Raíces. Solicita la ficha completa, galería privada y agenda tu visita guiada oficial.";
}

/**
 * Sanitiza un inmueble completo antes de responder desde endpoints públicos o caché compartida.
 * Para administradores (isAdmin: true), preserva datos internos e incluye privateFlyerUrls.
 */
export function sanitizePropertyForPublicResponse<T extends Record<string, any>>(
  prop: T,
  options?: { isAdmin?: boolean },
): T {
  if (!prop || typeof prop !== "object") return prop;
  const isAdmin = options?.isAdmin === true;

  const rawAmenities =
    prop.amenities && typeof prop.amenities === "object" && !Array.isArray(prop.amenities)
      ? { ...(prop.amenities as Record<string, any>) }
      : prop.amenities;

  const privateFlyers = extractPrivateFlyerUrls(prop.images, rawAmenities);

  if (isAdmin) {
    return {
      ...prop,
      ...(privateFlyers.length > 0 ? { privateFlyerUrls: privateFlyers } : {}),
    };
  }

  const publicImages = filterPublicSafePropertyImages(prop.images);
  const publicImagesList = Array.isArray(prop.imagesList)
    ? prop.imagesList.filter((img: any) => !isWhatsAppFlyerImageUrl(img?.imageUrl || img?.url || img))
    : prop.imagesList;

  if (rawAmenities && typeof rawAmenities === "object" && !Array.isArray(rawAmenities)) {
    delete rawAmenities.privateFlyerUrls;
    const knownOwnerOrAgentNames = [
      typeof prop.nombreUsuarioWhatsapp === "string" ? prop.nombreUsuarioWhatsapp : "",
    ].filter(Boolean);
    for (const key of ["caracteristicasInternas", "caracteristicasExternas"] as const) {
      if (Array.isArray(rawAmenities[key])) {
        rawAmenities[key] = rawAmenities[key]
          .map((item: unknown) =>
            typeof item === "string"
              ? scrubPublicRealEstateCopy(item, { knownNames: knownOwnerOrAgentNames })
              : "",
          )
          .filter((item: string) => item.length > 0);
      }
    }
  }

  const knownPublicNames = [
    typeof prop.nombreUsuarioWhatsapp === "string" ? prop.nombreUsuarioWhatsapp : "",
  ].filter(Boolean);
  const cleanDescription = scrubPublicRealEstateCopy(prop.description, { knownNames: knownPublicNames });
  const cleanName =
    scrubPublicRealEstateCopy(prop.name, { knownNames: knownPublicNames }) ||
    scrubPublicRealEstateCopy(prop.name) ||
    prop.name;
  const safeEnlaceOrigen = isWhatsAppFlyerImageUrl(prop.enlaceOrigen) ? null : prop.enlaceOrigen;

  return {
    ...prop,
    name: cleanName,
    description: cleanDescription,
    images: publicImages,
    ...(Array.isArray(publicImagesList) ? { imagesList: publicImagesList } : {}),
    amenities: rawAmenities,
    rawText: null,
    idUsuarioWhatsapp: null,
    nombreUsuarioWhatsapp: null,
    enlaceOrigen: safeEnlaceOrigen,
    hasPrivateFlyerVault: privateFlyers.length > 0 || isWhatsAppFlyerImageUrl(prop.enlaceOrigen),
  };
}
