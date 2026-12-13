import { getPropertyRefCityPrefix } from "./colombiaCatalog";

export interface SearchablePropertyLike {
  id: number | string;
  name?: string | null;
  location?: string | null;
  zone?: string | null;
  city?: string | null;
  addressCity?: string | null;
  addressLocality?: string | null;
  addressNeighborhood?: string | null;
  matriculaInmobiliaria?: string | null;
  canonicalExternalId?: string | null;
}

/**
 * Normaliza un texto para comparación tolerante a tildes y mayúsculas.
 */
export function normalizeAdminText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Normaliza códigos de referencia (quita tildes, espacios, guiones, guiones bajos y '#').
 */
export function normalizeSearchCode(value: unknown): string {
  return normalizeAdminText(value).replace(/[\s\-_#]+/g, "");
}

/**
 * Devuelve un código corto legible para mostrar en las tarjetas/tablas de gestión.
 */
export function getDisplayPropertyRefCode(prop: SearchablePropertyLike): string {
  const canonical = String(prop.canonicalExternalId || "").trim();
  const idMatch = canonical.match(/(ID-[A-Z0-9-]+)/i);
  if (idMatch?.[1]) {
    return idMatch[1].toUpperCase();
  }

  const cityPrefix = getPropertyRefCityPrefix(prop.addressCity || prop.city || undefined);
  const rawZone = String(prop.addressNeighborhood || prop.zone || prop.location || cityPrefix)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();
  const zoneCode = (rawZone.substring(0, 3) || cityPrefix).padEnd(3, "X");
  return `ID-${cityPrefix}-${zoneCode}`;
}

function buildLegacyRefVariants(prop: SearchablePropertyLike): string[] {
  const variants: string[] = [];
  if (prop.canonicalExternalId) {
    variants.push(String(prop.canonicalExternalId));
    variants.push(String(prop.canonicalExternalId).replace(/^VECY:/i, ""));
  }
  variants.push(getDisplayPropertyRefCode(prop));

  const zoneRaw = String(prop.zone || prop.addressNeighborhood || "");
  const legacy3 = zoneRaw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .substring(0, 3)
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  const legacyNoSpace3 = zoneRaw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 3)
    .toUpperCase();

  const cityPrefix = getPropertyRefCityPrefix(prop.addressCity || prop.city || undefined);
  for (const city of new Set(["BOG", cityPrefix])) {
    for (const zc of new Set([legacy3, legacyNoSpace3].filter(Boolean))) {
      variants.push(`ID-${city}-${zc}`);
      variants.push(`ID-${city}-${zc}01`);
    }
  }
  return variants;
}

/**
 * Evalúa si un inmueble coincide con una búsqueda por ID numérico, código de referencia,
 * matrícula, nombre, barrio o ciudad.
 */
export function matchesPropertyAdminSearch(prop: SearchablePropertyLike, rawQuery: string): boolean {
  const trimmed = String(rawQuery || "").trim();
  if (!trimmed) return true;

  const textQuery = normalizeAdminText(trimmed);
  const codeQuery = normalizeSearchCode(trimmed);
  const idStr = String(prop.id ?? "").trim();

  // 1. Coincidencia directa por ID numérico (ej: "7731", "#7731", "ID #7731", "#O7731", "PROP-7731")
  const explicitIdMatch = trimmed.match(/^(?:#\s*[oO]?|id\s*#?\s*|prop[-_\s]*#?)?(\d{1,10})$/i);
  if (explicitIdMatch && explicitIdMatch[1] === idStr) {
    return true;
  }
  if (idStr && (textQuery === idStr || codeQuery === idStr || codeQuery === `o${idStr}` || codeQuery === `id${idStr}` || codeQuery === `prop${idStr}`)) {
    return true;
  }

  // 2. Coincidencia por código de referencia / canonicalExternalId (tolerante a espacios y guiones)
  if (codeQuery.length >= 3) {
    const codeVariants = buildLegacyRefVariants(prop).map(normalizeSearchCode);
    for (const candidate of codeVariants) {
      if (!candidate) continue;
      if (candidate.includes(codeQuery) || (codeQuery.startsWith("id") && codeQuery.length >= 6 && codeQuery.includes(candidate))) {
        return true;
      }
    }
  }

  // 3. Coincidencia de texto normalizada (nombre, ubicación, barrio, ciudad, matrícula)
  const fields = [
    prop.name,
    prop.location,
    prop.zone,
    prop.city,
    prop.addressCity,
    prop.addressLocality,
    prop.addressNeighborhood,
    prop.matriculaInmobiliaria,
    prop.canonicalExternalId,
  ];
  return fields.some((f) => normalizeAdminText(f).includes(textQuery));
}
