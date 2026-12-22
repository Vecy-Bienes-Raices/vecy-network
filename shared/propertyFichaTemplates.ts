import { COMMERCIAL_PARKING_LABEL, getParkingPropertyType, getPropertyRefCityPrefix, PARKING_PROPERTY_LABEL } from "./colombiaCatalog";

export type FichaCategoryKey =
  | "apartment"
  | "house"
  | "warehouse"
  | "land"
  | "parking"
  | "commercial_parking"
  | "farm"
  | "office"
  | "commercial"
  | "building_hotel";

export type FichaBrandMode = "neutral" | "branded" | "vecy";
export type CanonicalVecyTemplateStyle =
  | "vecy-executive"
  | "vecy-editorial"
  | "vecy-minimal"
  | "vecy-crystal";
export type FichaTemplateStyle =
  | CanonicalVecyTemplateStyle
  | "dark-luxury"
  | "wasi-classic"
  | "netlify-glass"
  | "luxury-editorial"
  | "modern-minimal";

export const VECY_TEMPLATE_OPTIONS: Array<{ value: CanonicalVecyTemplateStyle; label: string }> = [
  { value: "vecy-executive", label: "VECY Ejecutiva" },
  { value: "vecy-editorial", label: "VECY Autor" },
  { value: "vecy-minimal", label: "VECY Minimal" },
  { value: "vecy-crystal", label: "VECY Cristal" },
];

export function normalizeTemplateStyle(raw?: string | null): CanonicalVecyTemplateStyle {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "vecy-editorial" || val === "luxury-editorial" || val === "dark-luxury") {
    return "vecy-editorial";
  }
  if (val === "vecy-minimal" || val === "modern-minimal") {
    return "vecy-minimal";
  }
  if (val === "vecy-crystal" || val === "netlify-glass") {
    return "vecy-crystal";
  }
  return "vecy-executive";
}

export interface FichaSpecItem {
  key: string;
  label: string;
  value: string;
  icon: string;
}

export interface CardKpiMetric {
  label: string;
  value: string;
}

export interface FichaCategoryConfig {
  key: FichaCategoryKey;
  label: string;
  badgeText: string;
  badgeEmoji: string;
  specsTitle: string;
  internalTitle: string;
  externalTitle: string;
  descriptionTitle: string;
  showAdminFee: boolean;
  accentGradient: string;
}

function normStr(val: string | null | undefined): string {
  return String(val || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/**
 * Resuelve la categoría de ficha técnica a partir del tipo de BD y el tipo exacto (19 tipologías).
 */
export function resolveFichaCategory(
  propertyType?: string | null,
  tipoExacto?: string | null,
): FichaCategoryKey {
  const exact = normStr(tipoExacto);
  const base = normStr(propertyType);
  const combined = `${exact} ${base}`.trim();

  const parkingType = getParkingPropertyType(base) || getParkingPropertyType(exact);
  if (parkingType) return parkingType;
  if (/\b(lote|terreno|land)\b/.test(combined)) return "land";
  if (/\b(bodega|warehouse|galpon|nave)\b/.test(combined)) return "warehouse";
  if (/\b(oficina|office|consultorio)\b/.test(combined)) return "office";
  if (/\b(local|commercial|comercial)\b/.test(combined)) return "commercial";
  if (/\b(finca|farm|hacienda|parcela)\b/.test(combined)) return "farm";
  if (/\b(edificio|building|hotel|hostal|aparta\s*hotel)\b/.test(combined)) return "building_hotel";
  if (/\b(pent\s*house|penthouse|apartamento|apartaestudio|apartment|loft)\b/.test(combined)) return "apartment";
  if (/\b(casa|house|villa|cabana|quinta)\b/.test(combined)) return "house";
  return "apartment";
}

const CATEGORY_CONFIGS: Record<FichaCategoryKey, FichaCategoryConfig> = {
  apartment: {
    key: "apartment",
    label: "Propiedad Horizontal Residencial",
    badgeText: "Apartamento / Residencia en Altura",
    badgeEmoji: "🏢",
    specsTitle: "Detalles del Apartamento",
    internalTitle: "Distribución y Espacios Interiores",
    externalTitle: "Amenidades del Conjunto y Entorno",
    descriptionTitle: "Descripción Ejecutiva del Apartamento",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #c19a6b 0%, #6b5744 60%, #3e2723 100%)",
  },
  house: {
    key: "house",
    label: "Casa / Vivienda Unifamiliar",
    badgeText: "Casa / Residencia Unifamiliar",
    badgeEmoji: "🏡",
    specsTitle: "Detalles de la Casa",
    internalTitle: "Distribución Interior y Comodidades",
    externalTitle: "Exteriores, Seguridad y Sector",
    descriptionTitle: "Beneficios y Descripción de la Casa",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #c19a6b 0%, #5c4033 65%, #3e2723 100%)",
  },
  warehouse: {
    key: "warehouse",
    label: "Bodega / Activo Industrial y Logístico",
    badgeText: "Bodega / Infraestructura Logística",
    badgeEmoji: "🏭",
    specsTitle: "Especificaciones Técnicas e Industriales",
    internalTitle: "Infraestructura Operativa y Oficinas",
    externalTitle: "Accesos Logísticos y Seguridad",
    descriptionTitle: "Capacidad Operativa y Ubicación Estratégica",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #334155 0%, #1e293b 60%, #0f172a 100%)",
  },
  land: {
    key: "land",
    label: "Lote / Terreno de Desarrollo",
    badgeText: "Lote / Terreno Urbano o Rural",
    badgeEmoji: "📐",
    specsTitle: "Normativa, Medidas y Ficha del Lote",
    internalTitle: "Condiciones del Terreno y Servicios",
    externalTitle: "Vías, Usos Permitidos y Entorno",
    descriptionTitle: "Potencial Urbanístico y Descripción del Terreno",
    showAdminFee: false,
    accentGradient: "linear-gradient(135deg, #365314 0%, #14532d 60%, #052e16 100%)",
  },
  parking: {
    key: "parking",
    label: PARKING_PROPERTY_LABEL,
    badgeText: PARKING_PROPERTY_LABEL,
    badgeEmoji: "🚗",
    specsTitle: "Datos del parqueadero",
    internalTitle: "Medidas y condiciones del cupo",
    externalTitle: "Acceso y seguridad",
    descriptionTitle: "Descripción del parqueadero",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #334155 0%, #1e293b 60%, #0f172a 100%)",
  },
  commercial_parking: {
    key: "commercial_parking",
    label: COMMERCIAL_PARKING_LABEL,
    badgeText: COMMERCIAL_PARKING_LABEL,
    badgeEmoji: "🚛",
    specsTitle: "Capacidad y condiciones del parqueadero",
    internalTitle: "Espacios y tipos de vehículos",
    externalTitle: "Accesos y seguridad",
    descriptionTitle: "Descripción del activo comercial",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #334155 0%, #1e293b 60%, #0f172a 100%)",
  },
  farm: {
    key: "farm",
    label: "Finca / Propiedad Campestre y Productiva",
    badgeText: "Finca / Activo Campestre",
    badgeEmoji: "🌳",
    specsTitle: "Especificaciones de la Finca y Terreno",
    internalTitle: "Construcciones, Vivienda y Servicios",
    externalTitle: "Recursos Hídricos, Clima y Accesos",
    descriptionTitle: "Potencial Campestre y Entorno Natural",
    showAdminFee: false,
    accentGradient: "linear-gradient(135deg, #166534 0%, #14532d 60%, #064e3b 100%)",
  },
  office: {
    key: "office",
    label: "Oficina / Consultorio Corporativo",
    badgeText: "Oficina / Espacio Corporativo",
    badgeEmoji: "💼",
    specsTitle: "Especificaciones Corporativas",
    internalTitle: "Adecuaciones y Espacios de Trabajo",
    externalTitle: "Servicios del Edificio Corporativo",
    descriptionTitle: "Perfil Empresarial y Conectividad",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #1e3a8a 0%, #1e293b 65%, #0f172a 100%)",
  },
  commercial: {
    key: "commercial",
    label: "Local Comercial / Vitrina",
    badgeText: "Local Comercial / Punto de Alto Flujo",
    badgeEmoji: "🏪",
    specsTitle: "Especificaciones Comerciales",
    internalTitle: "Infraestructura Interna del Local",
    externalTitle: "Flujo Peatonal, Vitrina y Entorno",
    descriptionTitle: "Potencial Comercial y Visibilidad",
    showAdminFee: true,
    accentGradient: "linear-gradient(135deg, #9a3412 0%, #7c2d12 60%, #431407 100%)",
  },
  building_hotel: {
    key: "building_hotel",
    label: "Edificio / Hotel / Activo Institucional",
    badgeText: "Edificio / Activo de Renta Completa",
    badgeEmoji: "🏛️",
    specsTitle: "Ficha Técnica del Edificio / Activo",
    internalTitle: "Distribución de Unidades y Niveles",
    externalTitle: "Equipamiento, Accesos y Entorno",
    descriptionTitle: "Tesis Patrimonial y Descripción del Activo",
    showAdminFee: false,
    accentGradient: "linear-gradient(135deg, #475569 0%, #1e293b 60%, #09090b 100%)",
  },
};

export function getFichaCategoryConfig(category: FichaCategoryKey): FichaCategoryConfig {
  return CATEGORY_CONFIGS[category] || CATEGORY_CONFIGS.apartment;
}

/**
 * Elimina teléfonos, correos, enlaces y menciones de marca de VECY/portales
 * para garantizar fichas 100% marca blanca o adaptadas a la marca de terceros.
 */
export function sanitizeTextForWhiteLabel(
  text: string | null | undefined,
  mode: FichaBrandMode,
): string {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (mode === "vecy") return raw;

  let clean = raw
    // Enlaces HTTP/HTTPS y dominios wa.me
    .replace(/https?:\/\/[^\s)]+/gi, "")
    .replace(/\b(?:www\.)?[a-z0-9-]+\.(?:com|co|net|org|app|io)(?:\/[^\s)]*)?/gi, (m) => {
      if (/\.(jpg|jpeg|png|webp|pdf)$/i.test(m)) return "";
      if (/vecy|wasi|fincaraiz|metrocuadrado|ciencuadras|habi|qrador|wa\.me|whatsapp/i.test(m)) return "";
      return m;
    })
    // Correos electrónicos
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "")
    // Teléfonos colombianos celulares (+57 3xx xxx xxxx, 3xx-xxx-xxxx, etc.) y fijos 60x
    .replace(/(?:\+?57[\s.-]*)?(?:3\d{2}|60\d)[\s.-]*\d{3}[\s.-]*\d{4}\b/g, "")
    // Cláusulas explícitas de contacto directo hasta el siguiente punto o salto de línea (sin borrar oraciones previas)
    .replace(/\b(?:contacto\s*directo|whatsapp|cel(?:ular)?|tel[eé]fono|comun[ií]cate\s*al|escr[ií]benos|agenda\s*con\s*vecy)\b[^.\n]*/gi, "")
    // Menciones explícitas de marcas de la plataforma o competidores
    .replace(/\b(?:vecy\s*bienes\s*ra[ií]ces|vecy\s*network|vecy\s*agenda|vecygroup|vecy\.co|vecy|jania|wasi\.co|wasi|fincara[ií]z|metrocuadrado|ciencuadras)\b/gi, "")
    // Handles @usuario
    .replace(/@[a-z0-9_.-]{3,}/gi, "");

  // Limpiar espacios, puntuación huérfana y múltiples saltos de línea
  clean = clean
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return clean;
}

export function formatTransactionLabel(transactionType?: string | null): string {
  const t = normStr(transactionType);
  if (t.includes("arriendo_con_opcion") || t.includes("opcion_de_compra")) return "Arriendo con Opción";
  if (t.includes("arriendo_temporal") || t.includes("temporal")) return "Arriendo Temporal";
  if (t.includes("venta_o_arriendo") || (t.includes("venta") && t.includes("arriendo"))) return "Venta | Arriendo";
  if (t.includes("venta_permuta") || (t.includes("venta") && t.includes("permuta"))) return "Venta | Permuta";
  if (t.includes("permuta")) return "Permuta";
  if (t.includes("aporte")) return "Aporte";
  if (t.includes("arriendo") || t.includes("rent")) return "Arriendo";
  return "Venta";
}

function readDetail(property: any, ...keys: string[]): string | number | null {
  const rawAm = property?.amenities;
  const details = rawAm && typeof rawAm === "object" && !Array.isArray(rawAm) ? rawAm : {};
  const propDetails = property?.propertyDetails && typeof property.propertyDetails === "object" ? property.propertyDetails : {};

  for (const k of keys) {
    const val = property?.[k] ?? details?.[k] ?? propDetails?.[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return null;
}

function hasPositiveNum(val: unknown): boolean {
  const n = Number(val);
  return Number.isFinite(n) && n > 0;
}

export function buildPropertyRefCode(property: any): string {
  const city = property?.addressCity || property?.city || "Bogotá";
  const prefix = getPropertyRefCityPrefix(city);
  const rawZone = String(property?.addressNeighborhood || property?.zone || "GEN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();
  const zoneCode = (rawZone || "GEN").slice(0, 3);
  const id = String(property?.id || property?.numericId || "0").padStart(3, "0");
  return `REF-${prefix}-${zoneCode}-${id}`;
}

/**
 * Construye la grilla técnica de especificaciones adaptada estrictamente a la categoría del inmueble.
 */
export function buildCategorySpecs(property: any): FichaSpecItem[] {
  const rawAm = property?.amenities;
  const tipoExacto =
    (rawAm && typeof rawAm === "object" && !Array.isArray(rawAm) ? rawAm.tipoExacto : null) ||
    property?.tipoExacto ||
    null;
  const category = resolveFichaCategory(property?.propertyType, tipoExacto);
  const specs: FichaSpecItem[] = [];

  const areaTotal = Number(property?.areaTotal ?? property?.area ?? 0);
  const areaPrivate = Number(property?.areaPrivate ?? readDetail(property, "areaPrivada") ?? 0);
  const price = Number(property?.price ?? 0);
  const adminFee = Number(property?.adminFee ?? readDetail(property, "administrationFee") ?? 0);
  const bedrooms = property?.bedrooms;
  const bathrooms = property?.bathrooms;
  const garages = property?.garages ?? property?.parking;
  const stratum = property?.stratum ?? readDetail(property, "estrato");
  const yearBuilt = property?.yearBuilt;
  const floorVal = readDetail(property, "pisoEdificio", "floorDetail", "piso");
  const stateVal = readDetail(property, "estadoInmueble", "condition");
  const barrioVal = property?.addressNeighborhood || property?.zone;
  const cityVal = property?.addressCity || property?.city;

  const pushIf = (key: string, label: string, val: unknown, icon: string) => {
    if (val === undefined || val === null) return;
    const str = String(val).trim();
    if (!str || str === "0" && (key === "bedrooms" || key === "bathrooms")) return;
    specs.push({ key, label, value: str, icon });
  };

  // Área siempre primera
  if (areaTotal > 0) {
    const areaLabel = category === "parking" ? "Área del cupo" : category === "land" || category === "farm" ? "Área del Terreno" : "Área Construida";
    pushIf("areaTotal", areaLabel, `${areaTotal.toLocaleString("es-CO")} m²`, "📐");
  }
  if (areaPrivate > 0 && areaPrivate !== areaTotal && category !== "land") {
    pushIf("areaPrivate", "Área Privada", `${areaPrivate.toLocaleString("es-CO")} m²`, "📏");
  }
  if (price > 0 && areaTotal > 0) {
    const sqm = Math.round(price / areaTotal);
    pushIf("pricePerSqm", "Valor / m²", `$${sqm.toLocaleString("es-CO")} COP`, "💎");
  }

  if (category === "apartment" || category === "house") {
    if (hasPositiveNum(bedrooms)) pushIf("bedrooms", "Habitaciones", String(bedrooms), "🛏️");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (garages !== undefined && garages !== null && Number(garages) >= 0) {
      const moto = readDetail(property, "garajesMoto");
      const gText = `${garages}${moto ? ` + ${moto} moto(s)` : ""}`;
      pushIf("garages", "Parqueaderos", gText, "🚗");
    }
    if (category === "apartment" && floorVal) pushIf("floor", "Piso", String(floorVal), "🏢");
    if (category === "house") {
      const levels = readDetail(property, "floors", "niveles", "pisoEdificio");
      if (levels) pushIf("levels", "Niveles", String(levels), "🏠");
    }
    if (hasPositiveNum(stratum)) pushIf("stratum", "Estrato", String(stratum), "⭐");
    if (hasPositiveNum(yearBuilt)) pushIf("yearBuilt", "Año Construcción", String(yearBuilt), "🏗️");
    if (adminFee > 0) pushIf("adminFee", "Administración", `$${adminFee.toLocaleString("es-CO")} COP`, "💵");
    const cocina = readDetail(property, "cocina");
    if (cocina) pushIf("cocina", "Cocina", String(cocina), "🍳");
    if (stateVal) pushIf("state", "Estado", String(stateVal), "✨");
  } else if (category === "warehouse") {
    const height = readDetail(property, "height", "alturaLibre");
    const power = readDetail(property, "power", "capacidadKva");
    const docks = readDetail(property, "docks", "muelles");
    const officeArea = readDetail(property, "officeArea", "areaOficina");
    if (height) pushIf("height", "Altura Libre", String(height), "⬆️");
    if (power) pushIf("power", "Capacidad KVA", String(power), "⚡");
    if (docks) pushIf("docks", "Muelles de Carga", String(docks), "🚚");
    if (officeArea) pushIf("officeArea", "Área Oficinas", String(officeArea), "💼");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (hasPositiveNum(garages)) pushIf("garages", "Parqueaderos", String(garages), "🚗");
    const usage = readDetail(property, "usage", "usoSuelo");
    if (usage) pushIf("usage", "Uso Permitido", String(usage), "🏭");
    if (hasPositiveNum(yearBuilt)) pushIf("yearBuilt", "Año Construcción", String(yearBuilt), "🏗️");
    if (adminFee > 0) pushIf("adminFee", "Administración", `$${adminFee.toLocaleString("es-CO")} COP`, "💵");
  } else if (getParkingPropertyType(category)) {
    if (hasPositiveNum(garages)) pushIf("garages", "Cupos", String(garages), "🚗");
    if (floorVal) pushIf("floor", "Nivel", String(floorVal), "🏢");
    if (adminFee > 0) pushIf("adminFee", "Administración", `$${adminFee.toLocaleString("es-CO")} COP`, "💵");
  } else if (category === "land") {
    const usage = readDetail(property, "usage", "usoSuelo");
    const services = readDetail(property, "services", "serviciosPublicos");
    const frente = readDetail(property, "frente");
    const fondo = readDetail(property, "fondo");
    const topography = readDetail(property, "topography", "topografia");
    if (usage) pushIf("usage", "Uso de Suelo", String(usage), "🏗️");
    if (frente) pushIf("frente", "Frente", String(frente), "↔️");
    if (fondo) pushIf("fondo", "Fondo", String(fondo), "↕️");
    if (topography) pushIf("topography", "Topografía", String(topography), "🗺️");
    if (services) pushIf("services", "Servicios Públicos", String(services), "⚡");
    if (hasPositiveNum(stratum)) pushIf("stratum", "Estrato", String(stratum), "⭐");
  } else if (category === "farm") {
    const water = readDetail(property, "water", "fuentesAgua");
    const topography = readDetail(property, "topography", "topografia");
    const climate = readDetail(property, "climate", "clima");
    const fence = readDetail(property, "fence", "cercado");
    if (water) pushIf("water", "Fuentes de Agua", String(water), "💧");
    if (climate) pushIf("climate", "Clima", String(climate), "☀️");
    if (topography) pushIf("topography", "Topografía", String(topography), "🗺️");
    if (fence) pushIf("fence", "Cercado", String(fence), "🌿");
    if (hasPositiveNum(bedrooms)) pushIf("bedrooms", "Alcobas Casa", String(bedrooms), "🛏️");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (hasPositiveNum(garages)) pushIf("garages", "Parqueaderos", String(garages), "🚗");
  } else if (category === "office") {
    const divisions = readDetail(property, "divisions", "divisiones");
    const leed = readDetail(property, "leed");
    if (hasPositiveNum(bedrooms)) pushIf("bedrooms", "Oficinas / Salas", String(bedrooms), "💼");
    else if (divisions) pushIf("divisions", "Divisiones", String(divisions), "🗂️");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (hasPositiveNum(garages)) pushIf("garages", "Parqueaderos", String(garages), "🚗");
    if (floorVal) pushIf("floor", "Piso", String(floorVal), "🏢");
    if (leed) pushIf("leed", "Certificación", String(leed), "🌿");
    if (hasPositiveNum(yearBuilt)) pushIf("yearBuilt", "Año Construcción", String(yearBuilt), "🏗️");
    if (adminFee > 0) pushIf("adminFee", "Administración", `$${adminFee.toLocaleString("es-CO")} COP`, "💵");
  } else if (category === "commercial") {
    const frente = readDetail(property, "frente", "vitrina");
    const power = readDetail(property, "power", "capacidadKva");
    if (frente) pushIf("frente", "Frente / Vitrina", String(frente), "🏪");
    if (floorVal) pushIf("floor", "Nivel / Piso", String(floorVal), "🏢");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (hasPositiveNum(garages)) pushIf("garages", "Parqueaderos", String(garages), "🚗");
    if (power) pushIf("power", "Carga Eléctrica", String(power), "⚡");
    if (hasPositiveNum(stratum)) pushIf("stratum", "Estrato", String(stratum), "⭐");
    if (adminFee > 0) pushIf("adminFee", "Administración", `$${adminFee.toLocaleString("es-CO")} COP`, "💵");
  } else if (category === "building_hotel") {
    const units = readDetail(property, "units", "unidades");
    const floors = readDetail(property, "floors", "pisoEdificio", "niveles");
    const rooms = readDetail(property, "rooms") ?? bedrooms;
    const stars = readDetail(property, "stars");
    if (units) pushIf("units", "Unidades", String(units), "🏢");
    if (floors) pushIf("floors", "Pisos / Niveles", String(floors), "🏗️");
    if (hasPositiveNum(rooms)) pushIf("rooms", "Habitaciones / Espacios", String(rooms), "🛏️");
    if (hasPositiveNum(bathrooms)) pushIf("bathrooms", "Baños", String(bathrooms), "🚿");
    if (hasPositiveNum(garages)) pushIf("garages", "Parqueaderos", String(garages), "🚗");
    if (stars) pushIf("stars", "Categoría", `${stars} ★`, "⭐");
    if (hasPositiveNum(yearBuilt)) pushIf("yearBuilt", "Año Construcción", String(yearBuilt), "📅");
  }

  // Ubicación y negocio comunes al cierre
  if (barrioVal) pushIf("neighborhood", "Sector / Barrio", String(barrioVal), "📍");
  if (cityVal) pushIf("city", "Ciudad", String(cityVal), "🌆");
  pushIf("transactionType", "Negocio", formatTransactionLabel(property?.transactionType), "💼");

  return specs;
}

/**
 * Devuelve exactamente 4 métricas de resumen para tarjetas de Tienda, Micrositio y portada de Ficha.
 */
export function buildCardSummaryMetrics(property: any): CardKpiMetric[] {
  const rawAm = property?.amenities;
  const tipoExacto =
    (rawAm && typeof rawAm === "object" && !Array.isArray(rawAm) ? rawAm.tipoExacto : null) ||
    property?.tipoExacto ||
    null;
  const category = resolveFichaCategory(property?.propertyType, tipoExacto);
  const area = Number(property?.areaTotal ?? property?.area ?? 0);
  const areaLabel = area > 0 ? `${area.toLocaleString("es-CO")} m²` : "-";
  const bedrooms = hasPositiveNum(property?.bedrooms) ? String(property.bedrooms) : "-";
  const bathrooms = hasPositiveNum(property?.bathrooms) ? String(property.bathrooms) : "-";
  const garages = hasPositiveNum(property?.garages ?? property?.parking)
    ? String(property?.garages ?? property?.parking)
    : "-";
  const floorVal = readDetail(property, "pisoEdificio", "floorDetail", "piso");
  const txLabel = formatTransactionLabel(property?.transactionType);

  switch (category) {
    case "parking":
    case "commercial_parking":
      return [
        { label: "Área", value: areaLabel },
        { label: "Cupos", value: garages },
        { label: "Nivel", value: String(floorVal || "-") },
        { label: "Negocio", value: txLabel },
      ];
    case "land": {
      const usage = readDetail(property, "usage", "usoSuelo");
      const stratum = property?.stratum ?? readDetail(property, "estrato");
      return [
        { label: "Área", value: areaLabel },
        { label: usage ? "Uso Suelo" : "Sector", value: String(usage || property?.addressNeighborhood || property?.zone || "-") },
        { label: hasPositiveNum(stratum) ? "Estrato" : "Ciudad", value: hasPositiveNum(stratum) ? String(stratum) : String(property?.addressCity || property?.city || "-") },
        { label: "Negocio", value: txLabel },
      ];
    }
    case "warehouse": {
      const height = readDetail(property, "height", "alturaLibre");
      const power = readDetail(property, "power", "capacidadKva");
      return [
        { label: "Área", value: areaLabel },
        { label: height ? "Altura" : power ? "KVA" : "Garajes", value: String(height || power || garages) },
        { label: "Baños", value: bathrooms },
        { label: "Negocio", value: txLabel },
      ];
    }
    case "farm": {
      const water = readDetail(property, "water", "fuentesAgua");
      const climate = readDetail(property, "climate", "clima");
      return [
        { label: "Área", value: areaLabel },
        { label: hasPositiveNum(property?.bedrooms) ? "Alcobas" : "Clima", value: hasPositiveNum(property?.bedrooms) ? bedrooms : String(climate || "-") },
        { label: hasPositiveNum(property?.bathrooms) ? "Baños" : "Agua", value: hasPositiveNum(property?.bathrooms) ? bathrooms : String(water || "-") },
        { label: "Negocio", value: txLabel },
      ];
    }
    case "office":
      return [
        { label: "Área", value: areaLabel },
        { label: "Espacios", value: bedrooms },
        { label: "Baños", value: bathrooms },
        { label: "Garajes", value: garages },
      ];
    case "commercial": {
      const frente = readDetail(property, "frente", "vitrina");
      return [
        { label: "Área", value: areaLabel },
        { label: frente ? "Vitrina" : "Nivel", value: String(frente || floorVal || "-") },
        { label: "Baños", value: bathrooms },
        { label: "Garajes", value: garages },
      ];
    }
    case "building_hotel": {
      const units = readDetail(property, "units", "unidades");
      const floors = readDetail(property, "floors", "pisoEdificio", "niveles");
      return [
        { label: "Área", value: areaLabel },
        { label: units ? "Unidades" : "Espacios", value: String(units || bedrooms) },
        { label: "Pisos", value: String(floors || "-") },
        { label: "Garajes", value: garages },
      ];
    }
    case "house":
      return [
        { label: "Alcobas", value: bedrooms },
        { label: "Baños", value: bathrooms },
        { label: "Garajes", value: garages },
        { label: "Área", value: areaLabel },
      ];
    case "apartment":
    default:
      return [
        { label: "Alcobas", value: bedrooms },
        { label: "Baños", value: bathrooms },
        { label: floorVal ? "Piso" : "Garajes", value: String(floorVal || garages) },
        { label: "Área", value: areaLabel },
      ];
  }
}

export function sanitizeUnicodeSurrogates(value: string): string {
  const str = String(value ?? "");
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += str[i] + str[i + 1];
        i++;
      }
    } else if (code < 0xdc00 || code > 0xdfff) {
      out += str[i];
    }
  }
  return out;
}

export function safeUnicodeSlice(value: string, maxCodePoints: number): string {
  const clean = sanitizeUnicodeSurrogates(value);
  return Array.from(clean).slice(0, maxCodePoints).join("");
}

export function safeEncodeURIComponent(value: string): string {
  const clean = sanitizeUnicodeSurrogates(value);
  try {
    return encodeURIComponent(clean);
  } catch {
    return encodeURIComponent(clean.replace(/[\uD800-\uDFFF]/g, ""));
  }
}

export function buildPropertyShareUrl(params: {
  origin: string;
  propertyId: number | string;
  mode: FichaBrandMode;
  agentId?: number | null;
  refToken?: string | null;
  studio?: boolean;
  templateStyle?: FichaTemplateStyle;
}): string {
  const cleanOrigin = (params.origin || "").replace(/\/+$/, "");
  const id = safeEncodeURIComponent(String(params.propertyId));
  const query = new URLSearchParams();
  query.set("mode", params.mode);

  if (params.mode === "branded" && params.agentId) {
    query.set("agentId", String(params.agentId));
  }
  if (params.refToken) {
    query.set("ref", params.refToken);
  }
  if (params.mode === "branded" && params.templateStyle) {
    query.set("tpl", params.templateStyle);
  }
  if (params.studio) {
    query.set("studio", "1");
  }

  return `${cleanOrigin}/ficha/${id}?${query.toString()}`;
}

export function buildFichaShareMessage(params: {
  property: any;
  mode: FichaBrandMode;
  url: string;
  agencyName?: string;
  contactPhone?: string;
}): string {
  const { property, mode, url, agencyName, contactPhone } = params;
  const rawAm = property?.amenities;
  const tipoExacto =
    (rawAm && typeof rawAm === "object" && !Array.isArray(rawAm) ? rawAm.tipoExacto : null) ||
    property?.tipoExacto ||
    property?.propertyType ||
    "Inmueble";
  const category = resolveFichaCategory(property?.propertyType, tipoExacto);
  const cfg = getFichaCategoryConfig(category);

  const txLabel = formatTransactionLabel(property?.transactionType);
  const sector = [property?.addressNeighborhood || property?.zone, property?.addressCity || property?.city]
    .filter(Boolean)
    .join(", ");
  const priceNum = Number(property?.price || 0);
  const priceStr = priceNum > 0 ? `$${priceNum.toLocaleString("es-CO")} COP` : "Precio a consultar";
  const kpis = buildCardSummaryMetrics(property)
    .filter((m) => m.value !== "-")
    .map((m) => `• *${m.label}:* ${m.value}`)
    .join("\n");

  const rawTitle = sanitizeUnicodeSurrogates(
    sanitizeTextForWhiteLabel(property?.name || `${tipoExacto} en ${sector}`, mode),
  );
  const rawSnippet = sanitizeUnicodeSurrogates(
    sanitizeTextForWhiteLabel(property?.description || "", mode).replace(/\s+/g, " ").trim(),
  );
  const cleanSnippet = safeUnicodeSlice(rawSnippet, 180).trim();
  const wasSnippetTruncated = Array.from(rawSnippet).length > 180;

  const lines: string[] = [
    `${cfg.badgeEmoji} *${rawTitle.toUpperCase()}*`,
    `💼 *Modalidad:* ${txLabel}`,
    `💰 *Valor:* ${priceStr}`,
  ];

  if (sector) lines.push(`📍 *Ubicación:* ${sector}`);
  if (kpis) lines.push("", kpis);
  if (cleanSnippet) lines.push("", `✨ ${cleanSnippet}${wasSnippetTruncated ? "..." : ""}`);

  if (mode === "branded" && agencyName) {
    lines.push("", `🏢 *Presentado por:* ${agencyName}${contactPhone ? ` · ${contactPhone}` : ""}`);
  } else if (mode === "vecy") {
    lines.push("", `🏢 *Portafolio Oficial:* VECY BIENES RAÍCES`);
  }

  lines.push("", `🔗 *Ver ficha completa, fotos y detalles:*`, url);
  return sanitizeUnicodeSurrogates(lines.join("\n"));
}
