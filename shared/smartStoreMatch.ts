import {
  checkMatchArea,
  excludesFirstFloor,
  getMatchAreaBounds,
  getMatchRentTotal,
  hasOpportunityPriceSignal,
  parseAdminFee,
  parseArea,
  parseColombianListing,
  readMatchFloor,
  readPublishedAreaRange,
  readPublishedBudgetRange,
  readPublishedMatchPrice,
  stripInvisibleWhatsAppChars,
} from "./colombianRealEstateParser";
import { getParkingPropertyType } from "./colombiaCatalog";

export type SmartMatchMode = "demand" | "property";

export interface SmartMatchCriteria {
  mode: SmartMatchMode;
  rawText: string;
  sourceLabel: string;
  title?: string | null;
  propertyType: string | null;
  transactionType: string | null;
  city: string | null;
  zones: string[];
  priceMin: number | null;
  priceMax: number | null;
  rentPrice: number | null;
  adminFee: number | null;
  adminIncluded: boolean;
  areaMin: number | null;
  areaMax: number | null;
  bedroomsMin: number | null;
  bedroomsMax: number | null;
  bathroomsMin: number | null;
  garagesMin: number | null;
  stratum: number[] | null;
  floor: number | null;
  excludesFirstFloor: boolean;
  isOpportunityPrice: boolean;
}

export interface SmartMatchResult {
  score: number;
  tier: "match" | "close" | "none";
  reasons: string[];
  blockReason?: string;
  isOpportunityException?: boolean;
}

export const PROPERTY_TYPE_LABELS_ES: Record<string, string> = {
  apartment: "Apartamento",
  house: "Casa",
  building: "Edificio",
  warehouse: "Bodega",
  farm: "Finca",
  hotel: "Hotel / Hostal",
  office: "Oficina",
  land: "Lote / Terreno",
  commercial: "Local comercial",
  loft: "Loft / Apartaestudio",
  consultorio: "Consultorio",
  cabin: "Cabaña",
  parking: "Parqueadero",
  commercial_parking: "Parqueadero comercial",
};

export const TX_TYPE_LABELS_ES: Record<string, string> = {
  venta: "Venta",
  arriendo: "Arriendo",
  venta_o_arriendo: "Venta o Arriendo",
  arriendo_temporal: "Arriendo temporal",
  arriendo_con_opcion_de_compra: "Arriendo con opción de compra",
  permuta: "Permuta",
  venta_permuta: "Venta / Permuta",
  aporte: "Aporte",
};

const KNOWN_CITIES = [
  "Bogotá, D.C.",
  "Medellín",
  "Cali",
  "Barranquilla",
  "Cartagena",
  "Bucaramanga",
  "Pereira",
  "Manizales",
  "Santa Marta",
  "Ibagué",
  "Villavicencio",
  "Cúcuta",
  "Chía",
  "Cajicá",
  "Sopó",
  "Envigado",
  "Sabaneta",
  "Rionegro",
  "Zipaquirá",
  "La Calera",
  "Cota",
  "Mosquera",
  "Funza",
  "Madrid",
  "Soacha",
  "Fusagasugá",
  "Girardot",
  "Anapoima",
  "Melgar",
  "Valledupar",
  "Montería",
  "Neiva",
  "Armenia",
  "Popayán",
  "Pasto",
];

const KNOWN_ZONES_AND_BARRIOS = [
  "Chicó",
  "Rosales",
  "Cabrera",
  "Retiro",
  "Chapinero",
  "Usaquén",
  "Cedritos",
  "Santa Bárbara",
  "Santa Barbara",
  "Colina Campestre",
  "Colina",
  "Mazurén",
  "Mazuren",
  "Suba",
  "Niza",
  "Bella Suiza",
  "Contador",
  "Alcalá",
  "Country",
  "Teusaquillo",
  "Salitre",
  "Ciudad Salitre",
  "Modelia",
  "Hayuelos",
  "Castilla",
  "Tintal",
  "Kennedy",
  "Fontibón",
  "Engativá",
  "Normandía",
  "Bosa",
  "Candelaria",
  "Pontevedra",
  "Morato",
  "Unicentro",
  "El Poblado",
  "Laureles",
  "Belén",
  "Envigado",
  "Pance",
  "Ciudad Jardín",
  "Cabecera",
  "Lagos del Cacique",
  "Bocagrande",
  "El Prado",
  "Alto Prado",
  "Sindamanoy",
  "Hacienda Fontanar",
  "San Patricio",
  "Santa Ana",
  "San José de Bavaria",
  "Chicó Reservado",
  "Chicó Norte",
  "Lago",
  "Galerías",
  "Quinta Camacho",
];

const STOP_ZONE_WORDS = new Set([
  "en",
  "de",
  "la",
  "el",
  "los",
  "las",
  "un",
  "una",
  "y",
  "o",
  "con",
  "sin",
  "por",
  "para",
  "hasta",
  "desde",
  "min",
  "max",
  "m2",
  "mts",
  "colombia",
  "bogota",
  "cualquier",
  "sector",
  "zona",
]);

function norm(value?: string | null): string {
  return stripInvisibleWhatsAppChars(String(value || ""))
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function looksLikeUrl(text: string): boolean {
  const trimmed = String(text || "").trim();
  return /^(?:https?:\/\/|www\.)\S+/i.test(trimmed) || /https?:\/\/[^\s]+/i.test(trimmed);
}

export function extractFirstUrl(text: string): string | null {
  const m = String(text || "").match(/https?:\/\/[^\s]+|www\.[^\s]+/i);
  if (!m) return null;
  const raw = m[0].replace(/[),.;]+$/, "");
  return /^www\./i.test(raw) ? `https://${raw}` : raw;
}

export function isSmartMatchPrompt(text: string): boolean {
  const trimmed = stripInvisibleWhatsAppChars(String(text || "")).trim();
  if (!trimmed) return false;
  if (looksLikeUrl(trimmed)) return true;
  if (trimmed.length >= 28) return true;
  return /\b(?:busco|requiero|necesito|compro|vendo|arriendo|alquilo|permut\w*|millon\w*|presupuesto|ppto|estrato|alcob\w*|hab(?:itaciones)?|m2|m²|mts2?|no\s+primer\s+piso|ganga|oportunidad)\b|\$\s*\d/i.test(
    trimmed,
  );
}

export function normalizePropertyTypeKey(raw?: string | null, fallbackText = ""): string | null {
  const parkingKey = getParkingPropertyType(`${raw || ""} ${fallbackText}`);
  if (parkingKey) return parkingKey;

  const combined = norm(raw);
  const directMap: Record<string, string> = {
    apartment: "apartment",
    apartamento: "apartment",
    apto: "apartment",
    apartaestudio: "loft",
    penthouse: "apartment",
    "pent house": "apartment",
    house: "house",
    casa: "house",
    "casa campestre": "house",
    "casa quinta": "house",
    "casa comercial": "house",
    building: "building",
    edificio: "building",
    warehouse: "warehouse",
    bodega: "warehouse",
    farm: "farm",
    finca: "farm",
    hotel: "hotel",
    hostal: "hotel",
    "aparta hotel": "hotel",
    office: "office",
    oficina: "office",
    consultorio: "consultorio",
    land: "land",
    lote: "land",
    terreno: "land",
    commercial: "commercial",
    local: "commercial",
    "local comercial": "commercial",
    loft: "loft",
    cabin: "cabin",
    cabana: "cabin",
    parking: "parking",
    parqueadero: "parking",
    garaje: "parking",
    commercial_parking: "commercial_parking",
  };
  if (combined && directMap[combined]) return directMap[combined];

  const text = `${combined} ${norm(fallbackText)}`.trim();
  if (!text) return null;
  if (/\bconsultorio\b/.test(text)) return "consultorio";
  if (/\b(?:apartaestudio|apartastudio|loft)\b/.test(text)) return "loft";
  if (/\b(?:bodega|nave\s+industrial)\b/.test(text)) return "warehouse";
  if (/\b(?:local\s+comercial|local)\b/.test(text)) return "commercial";
  if (/\boficina\b/.test(text)) return "office";
  if (/\b(?:hotel|hostal|hospedaje|aparta\s*hotel)\b/.test(text)) return "hotel";
  if (/\bfinca\b/.test(text)) return "farm";
  if (/\b(?:lote|terreno|predio\s+rural)\b/.test(text)) return "land";
  if (/\bcabana\b/.test(text)) return "cabin";
  if (/\bedificio\b/.test(text)) return "building";
  if (/\b(?:apartamento|apto|pent\s*house|ph)\b/.test(text)) return "apartment";
  if (/\bcasa\b/.test(text)) return "house";
  return null;
}

export function normalizeTransactionTypeKey(raw?: string | null, fallbackText = ""): string | null {
  const r = norm(raw);
  const valid = new Set([
    "venta",
    "arriendo",
    "venta_o_arriendo",
    "arriendo_temporal",
    "arriendo_con_opcion_de_compra",
    "permuta",
    "venta_permuta",
    "aporte",
  ]);
  if (valid.has(String(raw || "").trim())) return String(raw || "").trim();

  const text = `${r} ${norm(fallbackText)}`.trim();
  if (!text) return null;
  if (/opcion\s+de\s+compra/.test(text)) return "arriendo_con_opcion_de_compra";
  if (/\b(?:venta\s+o\s+arriendo|arriendo\s+o\s+venta|venta\/arriendo)\b/.test(text)) {
    return "venta_o_arriendo";
  }
  if (/\b(?:venta\s*(?:y|\/)?\s*permuta|permuta\s*(?:y|\/)?\s*venta)\b/.test(text)) {
    return "venta_permuta";
  }
  if (/\bpermut\w*\b/.test(text)) return "permuta";
  if (/\baporte\b/.test(text)) return "aporte";
  if (/\b(?:arriendo\s+temporal|airbnb|vacacional|por\s+dias)\b/.test(text)) {
    return "arriendo_temporal";
  }
  if (/\b(?:arriendo|arrendar|arrendamiento|alquiler|alquilo|canon)\b/.test(text)) {
    return "arriendo";
  }
  if (/\b(?:venta|vendo|compra|compro|comprador)\b/.test(text)) {
    return "venta";
  }
  return null;
}

export function checkSmartTransactionCompatibility(
  propTx: string | null | undefined,
  reqTx: string | null | undefined,
): boolean {
  if (!propTx || !reqTx) return true;
  const p = String(propTx).trim();
  const r = String(reqTx).trim();
  if (p === r) return true;

  // Regla doctrinal v17.2: arriendo con opción de compra JAMÁS coincide con arriendo puro
  if (
    (p === "arriendo_con_opcion_de_compra" && r === "arriendo") ||
    (r === "arriendo_con_opcion_de_compra" && p === "arriendo")
  ) {
    return false;
  }

  // Arriendo puro JAMÁS coincide con venta pura
  if ((p === "arriendo" && r === "venta") || (p === "venta" && r === "arriendo")) {
    return false;
  }

  if (p === "venta_o_arriendo" || r === "venta_o_arriendo") {
    const other = p === "venta_o_arriendo" ? r : p;
    return [
      "venta",
      "arriendo",
      "venta_o_arriendo",
      "venta_permuta",
      "arriendo_con_opcion_de_compra",
    ].includes(other);
  }

  if (p === "venta" || r === "venta") {
    const other = p === "venta" ? r : p;
    return ["venta_permuta", "arriendo_con_opcion_de_compra"].includes(other);
  }

  if (p === "permuta" || r === "permuta") {
    const other = p === "permuta" ? r : p;
    return other === "venta_permuta";
  }

  return false;
}

function detectCity(text: string): string | null {
  const clean = norm(text);
  for (const city of KNOWN_CITIES) {
    const cn = norm(city.replace(", D.C.", ""));
    if (cn && new RegExp(`\\b${cn}\\b`).test(clean)) return city;
  }
  return null;
}

function detectZones(text: string): string[] {
  const clean = norm(text);
  const found: string[] = [];
  for (const z of KNOWN_ZONES_AND_BARRIOS) {
    const zn = norm(z);
    if (!zn || STOP_ZONE_WORDS.has(zn)) continue;
    if (new RegExp(`\\b${zn}\\b`).test(clean)) {
      if (!found.some((existing) => norm(existing) === zn)) {
        found.push(z);
      }
    }
  }
  // Eliminar subcadenas redundantes (ej. "Chicó" si ya está "Chicó Reservado" o "Colina" si está "Colina Campestre")
  return found.filter(
    (z) => !found.some((other) => other !== z && norm(other).includes(norm(z))),
  );
}

function parseBedroomsRange(text: string): { min: number | null; max: number | null } {
  const clean = norm(text);
  const range = clean.match(/\b([1-9]|10)\s*(?:o|a|y|al|hasta|-)\s*([1-9]|10)\s*(?:hab(?:itaciones)?|alcobas?|cuartos?|dormitorios?)\b/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (a > 0 && b >= a) return { min: a, max: b };
  }
  const single =
    clean.match(/\b([1-9]|10)\s*(?:hab(?:itaciones)?|alcobas?|cuartos?|dormitorios?)\b/) ||
    clean.match(/\b(?:hab(?:itaciones)?|alcobas?)\s*:?\s*([1-9]|10)\b/);
  if (single) {
    const n = Number(single[1]);
    return { min: n, max: n };
  }
  return { min: null, max: null };
}

function parseSmallInt(text: string, regexes: RegExp[]): number | null {
  const clean = norm(text);
  for (const re of regexes) {
    const m = clean.match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 0 && n <= 50) return n;
    }
  }
  return null;
}

function parseNumericPrice(val: unknown): number | null {
  if (val == null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) && val > 0 ? val : null;
  const s = String(val).replace(/[^\d.,]/g, "").trim();
  if (!s) return null;
  const digitsOnly = s.replace(/[.,]/g, "");
  const n = Number(digitsOnly);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function splitZoneTokens(value?: string | null): string[] {
  if (!value) return [];
  return stripInvisibleWhatsAppChars(value)
    .split(/[,;/|]|\s+o\s+/i)
    .map((x) => x.trim())
    .filter((x) => x.length >= 3 && !STOP_ZONE_WORDS.has(norm(x)));
}

function parseStratumList(text: string): number[] | null {
  const clean = norm(text);
  const range = clean.match(/\bestratos?\s*([1-6])\s*(?:o|y|a|-|al)\s*([1-6])\b/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    const arr: number[] = [];
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) arr.push(i);
    return arr;
  }
  const single = clean.match(/\bestratos?\s*:?\s*([1-6])\b/);
  if (single) return [Number(single[1])];
  return null;
}

export function buildDeterministicCriteriaFromText(
  rawText: string,
  mode: SmartMatchMode,
  sourceLabel = "Texto",
): SmartMatchCriteria {
  const clean = stripInvisibleWhatsAppChars(String(rawText || "")).trim();
  const priceSafeText = clean.replace(
    /\b\d+(?:[.,]\d+)?\s*(?:m2|m²|mts2?|mt2|metros(?:\s+cuadrados)?)\b/gi,
    " ",
  );
  const parsed = parseColombianListing(priceSafeText);
  const tx = normalizeTransactionTypeKey(null, clean);
  const propType = normalizePropertyTypeKey(null, clean);
  const city = detectCity(clean);
  const zones = detectZones(clean);

  const budgetRange = readPublishedBudgetRange(priceSafeText);
  const explicitPrice =
    tx === "arriendo" || tx === "arriendo_temporal"
      ? readPublishedMatchPrice(priceSafeText, "rent") ?? parsed.rentPriceCOP ?? readPublishedMatchPrice(priceSafeText, "budget") ?? null
      : mode === "demand"
        ? readPublishedMatchPrice(priceSafeText, "budget") ?? parsed.salePriceCOP ?? parsed.rentPriceCOP ?? null
        : readPublishedMatchPrice(priceSafeText, "sale") ?? parsed.salePriceCOP ?? parsed.rentPriceCOP ?? null;

  let priceMin = budgetRange?.min ?? null;
  let priceMax = budgetRange?.max ?? explicitPrice ?? null;
  let rentPrice = parsed.rentPriceCOP ?? null;

  // Rescate para montos cortos en arriendo ("hasta $5M", "$3.5M", "$3,5 millones")
  if (!priceMax) {
    const shortM = priceSafeText.match(/(?:hasta|max|máximo|canon|arriendo|valor|precio|\$)\s*:?\s*\$?\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:m\b|mm\b|millones?|mill[oó]n)/i);
    if (shortM) {
      const n = Number(shortM[1].replace(",", "."));
      if (Number.isFinite(n) && n > 0) {
        priceMax = Math.round(n * 1_000_000);
        if (tx === "arriendo") rentPrice = priceMax;
      }
    }
  }
  if (tx === "arriendo" && !rentPrice && priceMax && priceMax <= 100_000_000) {
    rentPrice = priceMax;
  }

  const areaRange = readPublishedAreaRange(clean);
  const parsedArea = parseArea(clean);
  const areaMin = areaRange?.min ?? (parsedArea && parsedArea > 0 ? parsedArea : null);
  const areaMax = areaRange?.max ?? null;

  const admin = parseAdminFee(clean);
  const beds = parseBedroomsRange(clean);
  const baths = parseSmallInt(clean, [
    /\b([1-9]|1[0-9])\s*(?:o\s+mas\s+)?(?:banos?|bano|wc)\b/,
    /\b(?:banos?|wc)\s*:?\s*([1-9]|1[0-9])\b/,
  ]);
  const garages = parseSmallInt(clean, [
    /\b([1-9]|1[0-9])\s*(?:o\s+mas\s+)?(?:garajes?|parqueaderos?|parq|pq)\b/,
    /\b(?:garajes?|parqueaderos?)\s*:?\s*([1-9]|1[0-9])\b/,
  ]);

  const stratum = parseStratumList(clean);
  const floor = readMatchFloor(clean);
  const noFirstFloor = excludesFirstFloor(clean);
  const isOpportunity = hasOpportunityPriceSignal(clean);

  return {
    mode,
    rawText: clean,
    sourceLabel,
    title: null,
    propertyType: propType,
    transactionType: tx,
    city,
    zones,
    priceMin,
    priceMax,
    rentPrice,
    adminFee: admin.fee,
    adminIncluded: admin.isIncluded,
    areaMin,
    areaMax,
    bedroomsMin: beds.min,
    bedroomsMax: beds.max,
    bathroomsMin: baths,
    garagesMin: garages,
    stratum,
    floor,
    excludesFirstFloor: noFirstFloor,
    isOpportunityPrice: isOpportunity,
  };
}

export function normalizeAiParsedToCriteria(
  aiPayload: any,
  mode: SmartMatchMode,
  fallbackText: string,
  sourceLabel = "Texto",
): SmartMatchCriteria {
  const ai = aiPayload?.extracted ?? aiPayload?.data ?? aiPayload ?? {};
  const userSourceText = [fallbackText, ai.rawText]
    .filter((x) => typeof x === "string" && x.trim().length > 0)
    .join(" ")
    .trim();
  const det = buildDeterministicCriteriaFromText(
    userSourceText || [ai.name, ai.title].filter(Boolean).join(" "),
    mode,
    sourceLabel,
  );

  const zoneCandidates = [
    ...det.zones,
    ...splitZoneTokens(ai.addressNeighborhood),
    ...splitZoneTokens(ai.zonaDeseada),
    ...splitZoneTokens(ai.zone),
    ...splitZoneTokens(ai.addressLocality),
  ];
  const uniqueZones: string[] = [];
  for (const z of zoneCandidates) {
    if (!uniqueZones.some((u) => norm(u) === norm(z))) {
      uniqueZones.push(z);
    }
  }

  const aiStratum = Array.isArray(ai.estratoDeseado)
    ? ai.estratoDeseado.map(Number).filter((n: number) => n >= 1 && n <= 6)
    : ai.stratum != null && Number(ai.stratum) >= 1 && Number(ai.stratum) <= 6
      ? [Number(ai.stratum)]
      : null;

  const aiPriceMax =
    parseNumericPrice(ai.presupuestoMax) ??
    parseNumericPrice(ai.price) ??
    parseNumericPrice(ai.rentPrice) ??
    null;

  const aiArea =
    parseNumericPrice(ai.areaMin) ??
    parseNumericPrice(ai.areaConstruida) ??
    parseNumericPrice(ai.areaTotal) ??
    parseNumericPrice(ai.area) ??
    null;

  const aiBeds = ai.habitacionesMin ?? ai.bedrooms;
  const parsedBeds = aiBeds != null && Number(aiBeds) > 0 ? Number(aiBeds) : null;

  const aiBaths = ai.banosMin ?? ai.bathrooms;
  const parsedBaths = aiBaths != null && Number(aiBaths) > 0 ? Number(aiBaths) : null;

  const aiGarages = ai.parqueaderosMin ?? ai.garages;
  const parsedGarages = aiGarages != null && Number(aiGarages) > 0 ? Number(aiGarages) : null;

  const aiAdmin =
    parseNumericPrice(ai.adminFeeMax) ??
    parseNumericPrice(ai.adminFee) ??
    null;

  const propertyType =
    normalizePropertyTypeKey(ai.tipoInmuebleDeseado || ai.propertyType || ai.propertyTypeExact, userSourceText) ??
    det.propertyType;

  const transactionType =
    normalizeTransactionTypeKey(ai.tipoNegocioDeseado || ai.transactionType, userSourceText) ??
    det.transactionType;

  return {
    mode,
    rawText: String(fallbackText || ai.rawText || userSourceText).trim(),
    sourceLabel,
    title: typeof (ai.name || ai.title) === "string" ? String(ai.name || ai.title).trim() : null,
    propertyType,
    transactionType,
    city: (typeof (ai.ciudadDeseada || ai.addressCity || ai.city) === "string"
      ? String(ai.ciudadDeseada || ai.addressCity || ai.city).trim()
      : null) || det.city,
    zones: uniqueZones,
    priceMin: parseNumericPrice(ai.presupuestoMin) ?? det.priceMin,
    priceMax: det.priceMin ? (det.priceMax ?? aiPriceMax) : (aiPriceMax ?? det.priceMax),
    rentPrice: parseNumericPrice(ai.rentPrice) ?? det.rentPrice,
    adminFee: aiAdmin ?? det.adminFee,
    adminIncluded: Boolean(ai.adminIncluded ?? det.adminIncluded),
    areaMin: det.areaMin ?? aiArea,
    areaMax: det.areaMax,
    bedroomsMin: det.bedroomsMin ?? parsedBeds,
    bedroomsMax: det.bedroomsMax ?? parsedBeds,
    bathroomsMin: parsedBaths ?? det.bathroomsMin,
    garagesMin: parsedGarages ?? det.garagesMin,
    stratum: aiStratum && aiStratum.length > 0 ? aiStratum : det.stratum,
    floor: readMatchFloor(ai.piso ?? ai.floor) ?? det.floor,
    excludesFirstFloor: det.excludesFirstFloor || excludesFirstFloor(ai.otrasEspecificaciones || ""),
    isOpportunityPrice: hasOpportunityPriceSignal(userSourceText),
  };
}

function formatCopShort(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(val);
}

export function formatCriteriaChips(
  criteria: SmartMatchCriteria,
): Array<{ label: string; tone?: "gold" | "emerald" | "neutral" }> {
  const chips: Array<{ label: string; tone?: "gold" | "emerald" | "neutral" }> = [];
  if (criteria.propertyType) {
    chips.push({
      label: PROPERTY_TYPE_LABELS_ES[criteria.propertyType] || criteria.propertyType,
      tone: "gold",
    });
  }
  if (criteria.transactionType) {
    chips.push({
      label: TX_TYPE_LABELS_ES[criteria.transactionType] || criteria.transactionType,
      tone: "gold",
    });
  }
  if (criteria.zones.length > 0) {
    chips.push({ label: criteria.zones.slice(0, 3).join(" / "), tone: "neutral" });
  }
  if (criteria.city) {
    chips.push({ label: criteria.city, tone: "neutral" });
  }
  if (criteria.priceMax) {
    const prefix = criteria.mode === "demand" ? "Hasta " : "";
    chips.push({
      label: `${prefix}${formatCopShort(criteria.priceMax)}${criteria.adminIncluded ? " (adm. incl.)" : ""}`,
      tone: "emerald",
    });
  }
  if (criteria.areaMin) {
    chips.push({
      label: criteria.areaMax ? `${criteria.areaMin}–${criteria.areaMax} m²` : `≥ ${criteria.areaMin} m²`,
      tone: "neutral",
    });
  }
  if (criteria.bedroomsMin != null) {
    const bedText =
      criteria.bedroomsMax != null && criteria.bedroomsMax !== criteria.bedroomsMin
        ? `${criteria.bedroomsMin}–${criteria.bedroomsMax} hab`
        : `${criteria.bedroomsMin} hab`;
    chips.push({ label: bedText, tone: "neutral" });
  }
  if (criteria.bathroomsMin != null) {
    chips.push({ label: `${criteria.bathroomsMin}+ baños`, tone: "neutral" });
  }
  if (criteria.garagesMin != null) {
    chips.push({ label: `${criteria.garagesMin}+ garajes`, tone: "neutral" });
  }
  if (criteria.excludesFirstFloor) {
    chips.push({ label: "No primer piso", tone: "emerald" });
  }
  if (criteria.isOpportunityPrice) {
    chips.push({ label: "Precio de oportunidad", tone: "emerald" });
  }
  return chips;
}

function arePropertyTypesCompatible(offerType: string | null, reqType: string | null): boolean {
  if (!offerType || !reqType) return true;
  if (offerType === reqType) return true;
  if ((offerType === "loft" && reqType === "apartment") || (offerType === "apartment" && reqType === "loft")) {
    return true;
  }
  return false;
}

function matchZones(
  offerText: string,
  offerCity: string,
  demandZones: string[],
  demandCity: string | null,
): { ok: boolean; matchedLabel?: string; partial?: boolean } {
  const oCity = norm(offerCity.replace(", D.C.", ""));
  const dCity = demandCity ? norm(demandCity.replace(", D.C.", "")) : "";

  if (dCity && oCity && !oCity.includes(dCity) && !dCity.includes(oCity)) {
    return { ok: false };
  }

  if (demandZones.length === 0) {
    return { ok: true, matchedLabel: demandCity || undefined, partial: !demandCity };
  }

  const oText = norm(offerText);
  for (const z of demandZones) {
    const zn = norm(z);
    if (zn && oText.includes(zn)) {
      return { ok: true, matchedLabel: z };
    }
  }
  return { ok: false };
}

export function scoreOfferAgainstDemandCriteria(
  offerInput: any,
  demand: SmartMatchCriteria,
): SmartMatchResult {
  const offerRaw = [
    offerInput.title,
    offerInput.name,
    offerInput.description,
    offerInput.rawText,
    offerInput.zone,
    offerInput.addressNeighborhood,
    offerInput.addressLocality,
    offerInput.city,
    offerInput.addressCity,
  ]
    .filter(Boolean)
    .join(" ");

  const offerType = normalizePropertyTypeKey(offerInput.propertyType, offerRaw);
  const offerTx = normalizeTransactionTypeKey(offerInput.transactionType, offerRaw);
  const offerCity = String(offerInput.addressCity || offerInput.city || "").trim();
  const offerFloor = readMatchFloor(offerInput.floor ?? offerInput.piso ?? offerRaw);
  const offerIsOpportunity =
    Boolean(offerInput.isOpportunityPrice) || hasOpportunityPriceSignal(offerRaw);

  // 1. Negocio incompatible → 0 %
  if (!checkSmartTransactionCompatibility(offerTx, demand.transactionType)) {
    return { score: 0, tier: "none", reasons: [], blockReason: "Tipo de negocio incompatible." };
  }

  // 2. Tipo de inmueble incompatible → 0 %
  if (!arePropertyTypesCompatible(offerType, demand.propertyType)) {
    return { score: 0, tier: "none", reasons: [], blockReason: "Tipo de inmueble diferente." };
  }

  // 3. "No primer piso" → bloquea piso 1 explícito
  if (demand.excludesFirstFloor && offerFloor === 1) {
    return { score: 0, tier: "none", reasons: [], blockReason: "La búsqueda excluye primer piso." };
  }

  // 4. Ubicación
  const zoneCheck = matchZones(offerRaw, offerCity, demand.zones, demand.city);
  if (!zoneCheck.ok) {
    return { score: 0, tier: "none", reasons: [], blockReason: "Ubicación fuera de las zonas pedidas." };
  }

  // 5. Presupuesto y corredor 90–100 % (+ excepción Ganga sin piso)
  const isRent =
    demand.transactionType === "arriendo" ||
    demand.transactionType === "arriendo_temporal" ||
    (offerTx === "arriendo" && !demand.transactionType);

  const rawSalePrice = Number(offerInput.price ?? offerInput.priceMax ?? 0);
  const rawRentPrice = Number(offerInput.rentPrice ?? (isRent ? rawSalePrice : 0));
  const rawAdmin = Number(offerInput.adminFee ?? 0);
  const adminIncluded = Boolean(offerInput.adminIncluded) || parseAdminFee(offerRaw).isIncluded;
  const effectiveOfferPrice = isRent
    ? getMatchRentTotal(rawRentPrice > 0 ? rawRentPrice : rawSalePrice, rawAdmin, adminIncluded)
    : rawSalePrice;

  let priceWeightAwarded = 0;
  let priceWeightTotal = 0;
  let priceCloseCap = false;
  let isOpportunityException = false;
  const reasons: string[] = [];

  if (offerType && demand.propertyType) {
    reasons.push(PROPERTY_TYPE_LABELS_ES[offerType] || offerType);
  }
  if (offerTx && demand.transactionType) {
    reasons.push(TX_TYPE_LABELS_ES[offerTx] || offerTx);
  }
  if (zoneCheck.matchedLabel) {
    reasons.push(zoneCheck.matchedLabel);
  }

  if (demand.priceMax && demand.priceMax > 0) {
    priceWeightTotal = 15;
    if (effectiveOfferPrice > 0) {
      if (effectiveOfferPrice > demand.priceMax) {
        return { score: 0, tier: "none", reasons: [], blockReason: "Supera el presupuesto máximo." };
      }
      const lowerLimit = demand.priceMin && demand.priceMin > 0 ? demand.priceMin : demand.priceMax * 0.9;
      if (effectiveOfferPrice >= lowerLimit) {
        priceWeightAwarded = 15;
        reasons.push(formatCopShort(effectiveOfferPrice));
      } else if (offerIsOpportunity && !(demand.priceMin && demand.priceMin > 0)) {
        priceWeightAwarded = 15;
        isOpportunityException = true;
        reasons.push(`Precio de oportunidad (${formatCopShort(effectiveOfferPrice)})`);
      } else if (effectiveOfferPrice >= demand.priceMax * 0.8) {
        priceWeightAwarded = 10;
        priceCloseCap = true;
        reasons.push(`Bajo el 90 % (${formatCopShort(effectiveOfferPrice)})`);
      } else {
        return { score: 0, tier: "none", reasons: [], blockReason: "Muy por debajo del corredor 90–100 % sin señal de ganga." };
      }
    } else {
      priceWeightAwarded = 6;
    }
  }

  // 6. Área
  const bounds = getMatchAreaBounds(demand.rawText || "", demand.areaMin || 0, {
    hasBudget: Boolean(demand.priceMax && demand.priceMax > 0),
  });
  const effBounds =
    demand.areaMax && demand.areaMax > 0
      ? { min: demand.areaMin || 0, max: demand.areaMax, isExplicitRange: true, isUnbounded: false }
      : bounds;
  const offerArea = Number(
    offerInput.area ?? offerInput.areaTotal ?? offerInput.areaConstruida ?? offerInput.areaMin ?? parseArea(offerRaw) ?? 0,
  );
  let areaWeightTotal = 0;
  let areaWeightAwarded = 0;
  if (effBounds.min > 0 || effBounds.max > 0) {
    areaWeightTotal = 10;
    if (offerArea > 0) {
      const areaErr = checkMatchArea(offerArea, effBounds);
      if (areaErr) {
        return { score: 0, tier: "none", reasons: [], blockReason: areaErr };
      }
      areaWeightAwarded = 10;
      reasons.push(`${offerArea} m²`);
    } else {
      areaWeightAwarded = 4;
    }
  }

  // 7. Habitaciones (regla exacta en residencial)
  const offerBeds = offerInput.bedrooms ?? offerInput.bedroomsMin;
  let bedWeightTotal = 0;
  let bedWeightAwarded = 0;
  if (demand.bedroomsMin != null && demand.bedroomsMin > 0) {
    bedWeightTotal = 10;
    if (offerBeds != null && Number(offerBeds) > 0) {
      const ob = Number(offerBeds);
      const minB = demand.bedroomsMin;
      const maxB = demand.bedroomsMax ?? minB;
      if (ob < minB || ob > maxB) {
        return { score: 0, tier: "none", reasons: [], blockReason: `Habitaciones distintas (${ob} vs ${minB}).` };
      }
      bedWeightAwarded = 10;
      reasons.push(`${ob} hab`);
    } else {
      bedWeightAwarded = 4;
    }
  }

  // 8. Baños (>= mínimo)
  const offerBaths = offerInput.bathrooms ?? offerInput.bathroomsMin;
  let bathWeightTotal = 0;
  let bathWeightAwarded = 0;
  if (demand.bathroomsMin != null && demand.bathroomsMin > 0) {
    bathWeightTotal = 5;
    if (offerBaths != null && Number(offerBaths) > 0) {
      if (Number(offerBaths) < demand.bathroomsMin) {
        return { score: 0, tier: "none", reasons: [], blockReason: "Menos baños de los solicitados." };
      }
      bathWeightAwarded = 5;
      reasons.push(`${offerBaths} baños`);
    } else {
      bathWeightAwarded = 2;
    }
  }

  // 9. Parqueaderos (>= mínimo)
  const offerGarages = offerInput.garages ?? offerInput.garagesMin;
  let garageWeightTotal = 0;
  let garageWeightAwarded = 0;
  if (demand.garagesMin != null && demand.garagesMin > 0) {
    garageWeightTotal = 5;
    if (offerGarages != null && Number(offerGarages) > 0) {
      if (Number(offerGarages) < demand.garagesMin) {
        return { score: 0, tier: "none", reasons: [], blockReason: "Menos parqueaderos de los solicitados." };
      }
      garageWeightAwarded = 5;
      reasons.push(`${offerGarages} garajes`);
    } else {
      garageWeightAwarded = 2;
    }
  }

  // 10. Suma ponderada normalizada sobre los atributos evaluados
  let totalWeight = 0;
  let awarded = 0;

  if (demand.propertyType) {
    totalWeight += 15;
    awarded += offerType ? 15 : 6;
  }
  if (demand.transactionType) {
    totalWeight += 15;
    awarded += offerTx ? 15 : 7;
  }
  if (demand.zones.length > 0 || demand.city) {
    totalWeight += 20;
    awarded += zoneCheck.partial ? 14 : 20;
  }

  totalWeight += priceWeightTotal + areaWeightTotal + bedWeightTotal + bathWeightTotal + garageWeightTotal;
  awarded += priceWeightAwarded + areaWeightAwarded + bedWeightAwarded + bathWeightAwarded + garageWeightAwarded;

  if (demand.excludesFirstFloor && offerFloor != null && offerFloor >= 2) {
    totalWeight += 5;
    awarded += 5;
    reasons.push(`Piso ${offerFloor} (≥ 2)`);
  }

  if (totalWeight === 0) {
    return { score: 0, tier: "none", reasons: [] };
  }

  let score = Math.round((awarded / totalWeight) * 100);
  if (priceCloseCap && score >= 80) score = 74;
  score = Math.max(0, Math.min(100, score));

  const tier: "match" | "close" | "none" = score >= 80 ? "match" : score >= 60 ? "close" : "none";
  return {
    score,
    tier,
    reasons: reasons.slice(0, 5),
    isOpportunityException,
  };
}

export function requirementRowToCriteria(row: any): SmartMatchCriteria {
  const extras =
    row?.caracteristicasDeseadas && typeof row.caracteristicasDeseadas === "object"
      ? row.caracteristicasDeseadas
      : null;
  const raw = [row?.rawText, row?.name, extras?.otrasEspecificaciones, row?.zonaDeseada, row?.addressNeighborhood]
    .filter(Boolean)
    .join(" ");
  const det = buildDeterministicCriteriaFromText(raw, "demand", "Demanda");
  const zoneCandidates = [
    ...splitZoneTokens(row?.addressNeighborhood),
    ...splitZoneTokens(row?.zonaDeseada),
    ...splitZoneTokens(row?.addressLocality),
    ...det.zones,
  ];
  const uniqueZones: string[] = [];
  for (const z of zoneCandidates) {
    if (!uniqueZones.some((u) => norm(u) === norm(z))) uniqueZones.push(z);
  }
  return {
    mode: "demand",
    rawText: String(row?.rawText || raw),
    sourceLabel: "Demanda",
    title: row?.name || null,
    propertyType: normalizePropertyTypeKey(row?.tipoInmuebleDeseado, raw) ?? det.propertyType,
    transactionType: normalizeTransactionTypeKey(row?.tipoNegocioDeseado, raw) ?? det.transactionType,
    city: row?.addressCity || row?.ciudadDeseada || det.city,
    zones: uniqueZones,
    priceMin: parseNumericPrice(row?.presupuestoMin) ?? det.priceMin,
    priceMax: parseNumericPrice(row?.presupuestoMax) ?? det.priceMax,
    rentPrice: null,
    adminFee: parseNumericPrice(row?.adminFeeMax) ?? det.adminFee,
    adminIncluded: det.adminIncluded,
    areaMin: parseNumericPrice(row?.areaMin) ?? det.areaMin,
    areaMax: det.areaMax,
    bedroomsMin: row?.habitacionesMin != null ? Number(row.habitacionesMin) : det.bedroomsMin,
    bedroomsMax: row?.habitacionesMin != null ? Number(row.habitacionesMin) : det.bedroomsMax,
    bathroomsMin: row?.banosMin != null ? Number(row.banosMin) : det.bathroomsMin,
    garagesMin: row?.parqueaderosMin != null ? Number(row.parqueaderosMin) : det.garagesMin,
    stratum: Array.isArray(row?.estratoDeseado) ? row.estratoDeseado.map(Number) : det.stratum,
    floor: det.floor,
    excludesFirstFloor: det.excludesFirstFloor,
    isOpportunityPrice: false,
  };
}

export function scoreDemandAgainstPropertyCriteria(
  demandRow: any,
  property: SmartMatchCriteria,
): SmartMatchResult {
  const demandCriteria = requirementRowToCriteria(demandRow);
  const offerObj = {
    title: property.title || "",
    rawText: property.rawText,
    description: property.rawText,
    propertyType: property.propertyType,
    transactionType: property.transactionType,
    city: property.city,
    zone: property.zones.join(", "),
    price: property.priceMax,
    rentPrice: property.rentPrice,
    adminFee: property.adminFee,
    adminIncluded: property.adminIncluded,
    area: property.areaMin,
    bedrooms: property.bedroomsMin,
    bathrooms: property.bathroomsMin,
    garages: property.garagesMin,
    floor: property.floor,
    isOpportunityPrice: property.isOpportunityPrice,
  };
  return scoreOfferAgainstDemandCriteria(offerObj, demandCriteria);
}
