import { getDb } from "../db";
import { and, eq, sql } from "drizzle-orm";
import { propertyMatches, properties, requirements, matchFeedback } from "../../drizzle/schema";
import {
  normalizarTextoGeografico,
  isLasSantasZone,
  isBarrioInLasSantas,
  BARRIOS_LAS_SANTAS,
  isCityOrGenericZone,
  deducirLocalidadesDesdeTexto,
  parseLocalitiesList
} from "./geography";
import { buscarLugarColombia } from "./colombia-geography";
import { findVeredaInText } from "./veredas-lookup";
import { lookupBarriosByPerimeter } from "./geo-lookup";
import { resolveOfficialVecyGroupKey, VECY_VERSION_LABEL } from "../../shared/const";
import { extractFallbackDataFromText } from "./jania/parsers";
import { commercialParkingScope, getParkingPropertyType, getPropertyCategoryGroup } from "../../shared/colombiaCatalog";
import {
  parseSecurityType,
  demands24hSecurity,
  checkFinancialSegmentCoherence,
  parseOutdoorAreas,
  parseAdminFee,
  parseArea,
  hasConditionalParking,
  hasBathroomPerBedroom,
  excludesPropertyExchange,
  requiresNewProperty,
  extractPureBarrio,
  extractBuildingOrComplex
} from "../../shared/colombianRealEstateParser";
import { detectSameBrokerOrAgencySelfMatch } from "../../shared/antiSelfMatch";

/**
 * Caché en memoria de pares rechazados por feedback doctrinal humano (v31.4)
 * Clave: `${propertyId}_${requirementId}`
 */
let cachedRejectedPairs: Set<string> | null = null;
let lastRejectedPairsFetch = 0;
const REJECTED_PAIRS_TTL_MS = 25000; // 25 segundos

export async function getRejectedPairsSet(): Promise<Set<string>> {
  const now = Date.now();
  if (cachedRejectedPairs && (now - lastRejectedPairsFetch < REJECTED_PAIRS_TTL_MS)) {
    return cachedRejectedPairs;
  }
  try {
    const db = await getDb();
    if (!db) return cachedRejectedPairs || new Set();
    const set = new Set<string>();

    const rejected = await db
      .select({ propertyId: matchFeedback.propertyId, requirementId: matchFeedback.requirementId })
      .from(matchFeedback)
      .where(eq(matchFeedback.action, 'rechazado'));

    for (const r of rejected) {
      if (r.propertyId && r.requirementId) {
        set.add(`${r.propertyId}_${r.requirementId}`);
      }
    }

    const rejectedMatches = await db
      .select({ propertyId: propertyMatches.propertyId, requirementId: propertyMatches.requirementId })
      .from(propertyMatches)
      .where(sql`CAST(${propertyMatches.status} AS TEXT) IN ('rejected', 'rechazado')`);

    for (const m of rejectedMatches) {
      if (m.propertyId && m.requirementId) {
        set.add(`${m.propertyId}_${m.requirementId}`);
      }
    }

    cachedRejectedPairs = set;
    lastRejectedPairsFetch = now;
    return set;
  } catch (e: any) {
    console.error("[Matching] Error cargando rejected pairs cache:", e.message);
    return cachedRejectedPairs || new Set();
  }
}

export function invalidateRejectedPairsCache() {
  cachedRejectedPairs = null;
  lastRejectedPairsFetch = 0;
}

export function isPairRejectedInMemory(propertyId: number | string, requirementId: number | string): boolean {
  if (!cachedRejectedPairs) return false;
  return cachedRejectedPairs.has(`${propertyId}_${requirementId}`);
}

/**
 * Motor de Matching VECY CORE v12.00 (TypeScript)
 * Calcula el matchScore en TypeScript para evaluar lógicas complejas de JSONB,
 * rangos de área y tolerancias de campos N/A por tipo de inmueble.
 */

function hasAledanos(text: string): boolean {
  if (!text) return false;
  const n = normalizarTextoGeografico(text);
  return n.includes("aledan") || n.includes("cercan") || n.includes("alrededor") || n.includes("similar") || n.includes("proxim") || n.includes("otro");
}

export function extractRealPhone(item: any): string | null {
  if (!item) return null;

  // 1. Revisar campos directos de teléfono y usuario
  const candidates = [
    item.idUsuarioWhatsapp,
    item.origenId,
    item.contactPhone,
    item.brokerPhone,
    item.phone,
    item.usuarioWhatsapp,
    item.contactNumber,
    item.sellerPhone,
    item.captadorPhone,
    item.user?.phone,
    item.user?.idUsuarioWhatsapp,
    item.user?.contactPhone
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    const clean = String(cand).split("@")[0].replace(/\D/g, "");
    // Rechazar identificadores numéricos de grupos de WhatsApp o hilos de Baileys
    if (clean.startsWith("11") || clean.startsWith("12036") || clean.startsWith("1203") || clean.length > 13) {
      continue;
    }
    // Celular Colombia: 12 dígitos (573XXXXXXXXX) o 10 dígitos (3XXXXXXXXX)
    if (clean.length === 12 && clean.startsWith("573")) return clean;
    if (clean.length === 10 && clean.startsWith("3")) return `57${clean}`;
    // Fijo Colombia: 12 dígitos (5760XXXXXXXX) o 10 dígitos (60XXXXXXXX)
    if (clean.length === 12 && clean.startsWith("5760")) return clean;
    if (clean.length === 10 && clean.startsWith("60")) return `57${clean}`;
    // Internacionales válidos (entre 10 y 12 dígitos)
    if (clean.length >= 10 && clean.length <= 12) return clean;
  }

  // 2. Buscar en el contenido textual completo (rawText, description, name, etc.)
  const textToSearch = `${item.rawText || ""} ${item.description || ""} ${item.name || ""} ${item.rawMessage || ""}`;
  const phoneMatches = textToSearch.match(/(?:\+?57\s*)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g);
  if (phoneMatches && phoneMatches.length > 0) {
    const rawMatch = phoneMatches[0].replace(/\D/g, "");
    const clean10 = rawMatch.startsWith("57") && rawMatch.length === 12 ? rawMatch.substring(2) : rawMatch;
    if (clean10.length === 10 && clean10.startsWith("3")) {
      return `57${clean10}`;
    }
  }

  // 3. Barrido de contingencia en metadatos JSONB (metadata, rawJson, extraData)
  const jsonSources = [item.metadata, item.rawJson, item.extraData];
  for (const jsonSrc of jsonSources) {
    if (!jsonSrc) continue;
    const str = typeof jsonSrc === "string" ? jsonSrc : JSON.stringify(jsonSrc);
    const jsonMatches = str.match(/(?:\+?57\s*)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g);
    if (jsonMatches && jsonMatches.length > 0) {
      const rawMatch = jsonMatches[0].replace(/\D/g, "");
      const clean10 = rawMatch.startsWith("57") && rawMatch.length === 12 ? rawMatch.substring(2) : rawMatch;
      if (clean10.length === 10 && clean10.startsWith("3")) {
        return `57${clean10}`;
      }
    }
  }

  return null;
}

/**
 * Compatibilidad inteligente de tipos de transacción (Doctrina VECY Network - 8 Reglas):
 * 1. Venta ↔ Venta (100% Compatible)
 * 2. Arriendo ↔ Arriendo (100% Compatible)
 * 3. Arriendo Puro ↔ Venta o Arriendo / Vendo o Arriendo (100% Compatible)
 * 4. Venta Pura ↔ Venta o Arriendo / Vendo o Arriendo (100% Compatible)
 * 5. Venta ↔ Venta/Permuta (100% Compatible)
 * 6. Venta ↔ Arriendo Puro → 0% BLOQUEO ABSOLUTO
 * 7. Arriendo Puro ↔ Arriendo con Opción de Compra → 0% BLOQUEO ABSOLUTO (Regla Doctrinal v17.2)
 * 8. Requerimiento "Arriendo con Opción de Compra" ↔ "Arriendo con Opción de Compra", "Venta o Arriendo" o "Venta" (100% Compatible)
 */
const TRANSACTION_COMPATIBILITY_MATRIX: Record<string, Set<string>> = {
  venta: new Set(["venta", "venta_o_arriendo", "venta_permuta", "permuta"]),
  arriendo: new Set(["arriendo", "venta_o_arriendo", "arriendo_temporal"]),
  venta_o_arriendo: new Set(["venta", "arriendo", "venta_o_arriendo", "venta_permuta", "arriendo_temporal", "permuta", "arriendo_con_opcion_de_compra"]),
  arriendo_temporal: new Set(["arriendo_temporal", "arriendo", "venta_o_arriendo"]),
  arriendo_con_opcion_de_compra: new Set(["arriendo_con_opcion_de_compra", "venta_o_arriendo", "venta"]),
  permuta: new Set(["permuta", "venta_permuta", "venta", "venta_o_arriendo"]),
  venta_permuta: new Set(["venta_permuta", "permuta", "venta", "venta_o_arriendo"]),
  aporte: new Set(["aporte"]),
};

/**
 * Extrae el porcentaje de permuta de un texto (ej: "50/50", "70/30", "venta 60% permuta 40%")
 * Retorna { ventaPct, permutaPct } o null si no hay porcentaje explícito.
 */
export function extractPermutaPercentage(text: string): { ventaPct: number; permutaPct: number } | null {
  const t = (text || "").toLowerCase();
  // Formato "XX/YY" (ej: "50/50", "70/30")
  const slashMatch = t.match(/(\d{1,3})\s*\/\s*(\d{1,3})/);
  if (slashMatch) {
    const a = parseInt(slashMatch[1], 10);
    const b = parseInt(slashMatch[2], 10);
    if (a + b === 100) {
      // Determinar cuál es venta y cuál permuta por contexto
      const ventaFirst = t.indexOf("venta") < t.indexOf("permuta") || !t.includes("permuta");
      return ventaFirst ? { ventaPct: a, permutaPct: b } : { ventaPct: b, permutaPct: a };
    }
  }
  // Formato "venta X% / permuta Y%" o "X% venta Y% permuta"
  const pctMatch = t.match(/(?:venta|vdo|vdo\.)\s*(\d{1,3})\s*%.*?(?:permuta|carro|vehiculo|bien)\s*(\d{1,3})\s*%/);
  if (pctMatch) {
    return { ventaPct: parseInt(pctMatch[1], 10), permutaPct: parseInt(pctMatch[2], 10) };
  }
  return null;
}

export function checkTransactionCompatibility(reqType: string | null | undefined, propType: string | null | undefined, propAccepted: string[] = []): boolean {
  if (!reqType || !propType) return false;
  let r = reqType.toLowerCase().trim();
  let p = propType.toLowerCase().trim();

  if (r.startsWith("venta_permuta")) r = "venta_permuta";
  if (p.startsWith("venta_permuta")) p = "venta_permuta";

  if (propAccepted.length > 0 && propAccepted.includes(r)) return true;

  const compatibleSet = TRANSACTION_COMPATIBILITY_MATRIX[r];
  if (!compatibleSet) return false;

  return compatibleSet.has(p);
}

/**
 * 🎯 Motor Matemático de Matriz Vectorial 15-Dimensional (CVP - Closest Vector Problem en Lattices)
 * Basado en la teoría de empaquetamiento de hiperesferas S^14 y proyección reticular.
 */
export function calculateCvpVector15DMatch(requirement: any, property: any): { cvpScore: number; distance: number; vectorReq: number[]; vectorProp: number[] } {
  const vReq: number[] = new Array(15).fill(0);
  const vProp: number[] = new Array(15).fill(0);

  // 1. Precio (Normalización logarítmica en escala 0-1)
  const reqMax = parseFloat(String(requirement.presupuestoMax || "0"));
  const propPrice = parseFloat(String(property.price || "0"));
  if (reqMax > 0 && propPrice > 0) {
    vReq[0] = Math.log10(reqMax);
    vProp[0] = Math.log10(propPrice);
  }

  // 2. Área M2
  const reqArea = parseFloat(String(requirement.areaMin || requirement.areaMinimaM2 || "0"));
  const propArea = parseFloat(String(property.areaTotal || property.areaConstruidaM2 || "0"));
  vReq[1] = reqArea > 0 ? reqArea / 100 : 0;
  vProp[1] = propArea > 0 ? propArea / 100 : 0;

  // 3. Habitaciones
  vReq[2] = Number(requirement.habitacionesMin || 0);
  vProp[2] = Number(property.bedrooms || 0);

  // 4. Baños
  vReq[3] = Number(requirement.banosMin || 0);
  vProp[3] = Number(property.bathrooms || 0);

  // 5. Parqueaderos (Ponderado por independencia)
  vReq[4] = Number(requirement.parqueaderosMin || 0);
  const garP = Number(property.garages || 0);
  const garType = String(property.garageType || "").toLowerCase();
  vProp[4] = garType === "lineal" ? garP * 0.7 : garP;

  // 6. Estrato
  const estratoReq = Array.isArray(requirement.estratoDeseado) ? Number(requirement.estratoDeseado[0] || 0) : Number(requirement.estratoDeseado || 0);
  vReq[5] = estratoReq;
  vProp[5] = Number(property.stratum || property.estrato || 0);

  // 7. Antigüedad
  vReq[6] = Number(requirement.antiguedadMax || 0);
  vProp[6] = Number(property.antiguedadAnos || 0);

  // 8. Administración
  vReq[7] = parseFloat(String(requirement.adminFeeMax || "0")) / 100000;
  vProp[7] = parseFloat(String(property.adminFee || "0")) / 100000;

  // 9. Balcón / Terraza
  const reqText = String(requirement.rawText || "").toLowerCase();
  const propText = String(property.rawText || "").toLowerCase();
  vReq[8] = (reqText.includes("balcon") || reqText.includes("balcón") || reqText.includes("terraza")) ? 1 : 0;
  vProp[8] = (propText.includes("balcon") || propText.includes("balcón") || propText.includes("terraza") || property.hasBalcony || property.hasTerrace) ? 1 : 0;

  // 10. Ascensor
  vReq[9] = reqText.includes("ascensor") ? 1 : 0;
  vProp[9] = (propText.includes("ascensor") || property.hasElevator) ? 1 : 0;

  // 11. Equipamiento Conjunto (Club House / Gym)
  vReq[10] = (reqText.includes("club house") || reqText.includes("gimnasio") || reqText.includes("piscina")) ? 1 : 0;
  vProp[10] = (propText.includes("club house") || propText.includes("gimnasio") || propText.includes("piscina")) ? 1 : 0;

  // 12. Depósito / Bodega Interna
  vReq[11] = (reqText.includes("deposito") || reqText.includes("depósito") || reqText.includes("bodega")) ? 1 : 0;
  vProp[11] = (propText.includes("deposito") || propText.includes("depósito") || propText.includes("bodega") || property.hasStorage) ? 1 : 0;

  // 13. Permuta / Vehículo parte de pago
  vReq[12] = (reqText.includes("permuta") || reqText.includes("carro")) ? 1 : 0;
  vProp[12] = (propText.includes("permuta") || propText.includes("recibe vehiculo")) ? 1 : 0;

  // 14. Calidad de Vida (Silencioso / Sin Vías Principales)
  vReq[13] = (reqText.includes("silencioso") || reqText.includes("tranquilo")) ? 1 : 0;
  vProp[13] = (!propText.includes("ruidoso") && !propText.includes("via principal")) ? 1 : 0;

  // 15. Coherencia Financiera (Piso y Techo de Presupuesto Doctrina v31.107 del 90 al 95%)
  vReq[14] = 1;
  vProp[14] = (reqMax > 0 && propPrice > 0 && propPrice >= reqMax * 0.90 && propPrice <= reqMax) ? 1 : 0.8;

  // Distancia Euclídea de CVP
  let sumSq = 0;
  for (let i = 0; i < 15; i++) {
    const diff = vReq[i] - vProp[i];
    sumSq += diff * diff;
  }
  const distance = Math.sqrt(sumSq);

  // Cosine Similarity en Hiperesfera S^14
  let dot = 0, normReq = 0, normProp = 0;
  for (let i = 0; i < 15; i++) {
    dot += vReq[i] * vProp[i];
    normReq += vReq[i] * vReq[i];
    normProp += vProp[i] * vProp[i];
  }
  const normDenom = Math.sqrt(normReq) * Math.sqrt(normProp);
  const cosSim = normDenom > 0 ? (dot / normDenom) : 0.8;
  const cvpScore = Math.min(100, Math.max(0, Math.round(cosSim * 100)));

  return { cvpScore, distance, vectorReq: vReq, vectorProp: vProp };
}


export interface StreetCarreraBoundaries {
  minStreet?: number;
  maxStreet?: number;
  minCarrera?: number;
  maxCarrera?: number;
}

export interface PropertyAddressNumbers {
  street?: number;
  carrera?: number;
  isAutoNorte?: boolean;
}

export function esFormatoCuadrante(texto: string): boolean {
  if (!texto) return false;
  const norm = (texto || "").toLowerCase();
  return (
    /(?:entre|calle|clle|cll|carrera|cra|autopista|circunvalar|septima)/i.test(norm) &&
    /\d/.test(norm)
  );
}

const boundariesCache = new Map<string, StreetCarreraBoundaries>();
const MAX_BOUNDARIES_CACHE = 2500;

export function parseStreetCarreraBoundaries(text: string): StreetCarreraBoundaries {
  if (!text || typeof text !== "string") return {};
  const norm = String(text || "").replace(/\s+/g, " ").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!norm || norm.length < 5) return {};

  const cached = boundariesCache.get(norm);
  if (cached) return cached;

  const res: StreetCarreraBoundaries = {};

  // Pre-filtro ultrarrápido: Si no contiene términos geográficos clave ni números, salir de inmediato sin tocar expresiones regulares
  const hasGeographicWords = /(?:calle|calles|clle|cll|cna|carrera|carreras|cra|autopista|autonorte|circunvalar|septima|entre)/i.test(norm);
  if (!hasGeographicWords || !/\d/.test(norm)) {
    if (boundariesCache.size >= MAX_BOUNDARIES_CACHE) {
      const firstKey = boundariesCache.keys().next().value;
      if (firstKey) boundariesCache.delete(firstKey);
    }
    boundariesCache.set(norm, res);
    return res;
  }

  // 1. Rango de Calles:
  // Excluir terminantemente unidades de área (m2, mts), precio (millones, mdp), habitaciones, baños, etc.
  let streetMatch: RegExpMatchArray | null = null;

  if (norm.includes("calle") || norm.includes("calles") || norm.includes("clle") || norm.includes("cll") || norm.includes("cna")) {
    // Caso 1A: Con prefijo explícito de calle (calle, calles, clle, cll, cna)
    const explicitStreetRegex = /(?:entre|de)?\s*(?:la|las)?\s*(?:calle|calles|clle|cll|cna)\s*(\d{1,3})\s*(?:a|y|-|hasta)\s*(?:la|las)?\s*(?:calle|calles|clle|cll|cna)?\s*(\d{1,3})(?!\s*(?:m2|mts|mt2|metros|millones|mdp|hab|bano|alcoba|parqueadero))/i;
    streetMatch = norm.match(explicitStreetRegex);

    // Caso 1C: 'calle 100 a 127' o 'cll 86 a 92'
    if (!streetMatch) {
      const singlePrefixRegex = /(?:calle|calles|clle|cll)\s+(\d{1,3})\s*(?:a|y|-|hasta)\s*(\d{1,3})(?!\s*(?:m2|mts|mt2|metros|millones|mdp|hab|bano))/i;
      streetMatch = norm.match(singlePrefixRegex);
    }
  } else if (norm.includes("entre ") || norm.includes("de ")) {
    // Caso 1B: 'de la 100 a la 127' o 'entre la 86 y la 92' en contexto geográfico sin unidades métricas
    const contextStreetRegex = /(?:entre|de)\s+(?:la|las)\s+(\d{1,3})\s+(?:a|y|-|hasta)\s+(?:la|las)\s+(\d{1,3})(?!\s*(?:m2|mts|mt2|metros|millones|mdp|hab|bano|alcoba|parqueadero|garaje|piso|ano))/i;
    const candidate = norm.match(contextStreetRegex);
    if (candidate) {
      const n1 = parseInt(candidate[1], 10);
      const n2 = parseInt(candidate[2], 10);
      if (!isNaN(n1) && !isNaN(n2) && n1 >= 20 && n1 <= 250 && n2 >= 20 && n2 <= 250) {
        streetMatch = candidate;
      }
    }
  }

  if (streetMatch) {
    const n1 = parseInt(streetMatch[1], 10);
    const n2 = parseInt(streetMatch[2], 10);
    if (!isNaN(n1) && !isNaN(n2) && (n1 > 20 || n2 > 20)) {
      res.minStreet = Math.min(n1, n2);
      res.maxStreet = Math.max(n1, n2);
    }
  }

  // 2. Rango de Carreras:
  // Caso 2A: 'entre 7 y autopista' / 'séptima y autopista' / 'entre la 7 y la autopista'
  if ((norm.includes("autopista") || norm.includes("autonorte")) && (norm.includes("7") || norm.includes("septima"))) {
    const autoMatch = norm.match(/(?:entre|de\s+la|de)?\s*(?:cra|carrera)?\s*(?:la)?\s*(?:7|septima)\s*(?:a|y|-|hasta)\s*(?:la\s+)?(?:autopista|autonorte)/i) ||
                      norm.match(/(?:entre|de\s+la|de)?\s*(?:la\s+)?(?:autopista|autonorte)\s*(?:a|y|-|hasta)\s*(?:la\s+)?(?:cra|carrera)?\s*(?:la)?\s*(?:7|septima)/i);
    if (autoMatch) {
      res.minCarrera = 7;
      // Si la calle es < 100, la autopista en Chapinero es Carrera 20. Si es >= 100 en Usaquén, es Cra 45.
      const isUnder100 = res.maxStreet && res.maxStreet <= 100;
      res.maxCarrera = isUnder100 ? 20 : 45;
    }
  }

  // Caso 2B: 'entre cra 7 y 15', 'entre carrera 9 y 15'
  if (!res.minCarrera || !res.maxCarrera) {
    if (norm.includes("cra") || norm.includes("carrera") || norm.includes("carreras")) {
      const carreraRangeMatch = norm.match(/(?:cra|carrera|carreras)\s*(?:la|las)?\s*(circunvalar|cerros|\d{1,3})\s*(?:a|y|-|hasta)\s*(?:la|las)?\s*(\d{1,3})/i);
      if (carreraRangeMatch) {
        const rawN1 = carreraRangeMatch[1];
        const n1 = (rawN1 === "circunvalar" || rawN1 === "cerros") ? 1 : parseInt(rawN1, 10);
        const n2 = parseInt(carreraRangeMatch[2], 10);
        if (!isNaN(n1) && !isNaN(n2)) {
          res.minCarrera = Math.min(n1, n2);
          res.maxCarrera = Math.max(n1, n2);
        }
      }
    }
  }

  // Caso 2C: 'de la 13 a la 7ª', 'de la 13 a la 7', 'de 13 a 7', 'entre 7 y 15', 'de la 7 a la 15'
  if (!res.minCarrera || !res.maxCarrera) {
    if (norm.includes("entre ") || norm.includes("de ")) {
      const contextCarreraRegex = /(?:de|entre)\s+(?:la\s+)?(\d{1,2}|septima|7a?)\s*(?:a|y|-|hasta)\s*(?:la\s+)?(\d{1,2}|septima|7a?)/i;
      const match = norm.match(contextCarreraRegex);
      if (match) {
        const raw1 = match[1].replace(/7a?/i, "7").replace(/septima/i, "7");
        const raw2 = match[2].replace(/7a?/i, "7").replace(/septima/i, "7");
        const n1 = parseInt(raw1, 10);
        const n2 = parseInt(raw2, 10);
        if (!isNaN(n1) && !isNaN(n2) && n1 >= 1 && n1 <= 40 && n2 >= 1 && n2 <= 40 && (n1 !== res.minStreet || n2 !== res.maxStreet)) {
          res.minCarrera = Math.min(n1, n2);
          res.maxCarrera = Math.max(n1, n2);
        }
      }
    }
  }

  // 3. Orientación en cuadrante arterial
  const mencionaAutopistaNorte = norm.includes("autopista norte") || norm.includes("autonorte");
  const orienteAutopista = norm.includes("arriba de la autopista") || norm.includes("oriente de la autopista") || norm.includes("sobre la autopista");
  const occidenteAutopista = norm.includes("abajo de la autopista") || norm.includes("occidente de la autopista");

  if (mencionaAutopistaNorte || orienteAutopista) {
    if (!occidenteAutopista) {
      if (!res.minCarrera) res.minCarrera = 1;
      const isUnder100 = res.maxStreet && res.maxStreet <= 100;
      if (!res.maxCarrera) res.maxCarrera = isUnder100 ? 20 : 44;
    }
  }
  if (occidenteAutopista) {
    const isUnder100 = res.maxStreet && res.maxStreet <= 100;
    if (!res.minCarrera) res.minCarrera = isUnder100 ? 20 : 45;
  }

  if (norm.includes("arriba de la septima") || norm.includes("arriba de la 7")) {
    if (!res.minCarrera) res.minCarrera = 1;
    if (!res.maxCarrera) res.maxCarrera = 7;
  } else if (norm.includes("abajo de la septima") || norm.includes("abajo de la 7")) {
    if (!res.minCarrera) res.minCarrera = 7;
  }

  if (boundariesCache.size >= MAX_BOUNDARIES_CACHE) {
    const firstKey = boundariesCache.keys().next().value;
    if (firstKey) boundariesCache.delete(firstKey);
  }
  boundariesCache.set(norm, res);

  return res;
}

const propertyAddressNumbersCache = new Map<string, PropertyAddressNumbers>();
const MAX_ADDRESS_NUMBERS_CACHE = 2500;

export function parsePropertyAddressNumbers(text: string): PropertyAddressNumbers {
  if (!text) return {};
  const norm = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!norm) return {};

  const cached = propertyAddressNumbersCache.get(norm);
  if (cached) return cached;

  const res: PropertyAddressNumbers = {};

  // 1. Detección estricta de CALLE (Calle, Cll, Cl, C/)
  const streetMatch = norm.match(/(?:calle|cll|cl|c\/)\s*#?\s*(\d{1,3})\b/i);
  if (streetMatch) {
    const sNum = parseInt(streetMatch[1], 10);
    if (!isNaN(sNum) && sNum > 0 && sNum <= 260) res.street = sNum;
  }

  // 2. Detección estricta de CARRERA (Carrera, Cra, Cr, Kra, Kr, K/)
  const carreraMatch = norm.match(/(?:carrera|cra|cr|kra|kr|k\/|\bk\b)\s*#?\s*(\d{1,3})\b/i);
  if (carreraMatch) {
    const cNum = parseInt(carreraMatch[1], 10);
    if (!isNaN(cNum) && cNum > 0 && cNum <= 160) res.carrera = cNum;
  }

  // 3. Ejes Arteriales Clave (Autopista Norte)
  if (norm.includes("autonorte") || norm.includes("autopista norte")) {
    res.isAutoNorte = true;
  }

  if (propertyAddressNumbersCache.size >= MAX_ADDRESS_NUMBERS_CACHE) {
    const firstKey = propertyAddressNumbersCache.keys().next().value;
    if (firstKey) propertyAddressNumbersCache.delete(firstKey);
  }
  propertyAddressNumbersCache.set(norm, res);

  return res;
}

export const KNOWN_BARRIOS_CANONICAL = [
  "santa bárbara occidental", "santa barbara occidental", "santa bárbara oriental", "santa barbara oriental",
  "santa bárbara central", "santa barbara central", "santa bárbara alta", "santa barbara alta",
  "santa bárbara norte", "santa barbara norte", "santa bárbara", "santa barbara",
  "santa ana occidental", "santa ana oriental", "santa ana central", "santa ana alta", "santa ana",
  "chico reservado norte", "chico reservado", "chico norte iii", "chico norte ii", "chico norte", "rincón del chicó", "rincon del chico", "chico navarra", "el chicó", "chico",
  "cedritos", "los cedros", "santa paula", "santa bibiana", "santa teresa", "san patricio", "navarra", "molinos norte", "la calleja", "calleja baja", "calleja alta",
  "bella suiza", "el contador", "la carolina", "mazurén", "mazuren", "country club", "antiguo country", "nuevo country", "usaquén", "usaquen", "multicentro",
  "north point", "san cristóbal norte", "san cristobal norte",
  "alameda 170", "alameda norte", "la alameda", "barrio alameda", "alameda", "san antonio noroccidental", "san antonio norte", "alcalá", "alcala", "belmira", "portales del norte", "san cipriano", "toberín", "toberin", "villa magdala",
  "los rosales alto", "rosales alto", "los rosales bajo", "rosales bajo", "los rosales", "rosales",
  "el refugio", "refugio", "la cabrera", "cabrera", "el nogal", "nogal", "el virrey", "el retiro", "el lago", "quinta camacho", "chapinero alto", "chapinero central", "chapinero",
  "la castellana", "castellana", "polo club", "polo", "san felipe",
  "colina campestre", "colina", "san josé de bavaria", "san jose de bavaria", "carmel club", "alejandría", "alejandria", "cantalejo", "sotavento", "victoria norte", "britalia norte", "niza norte", "niza", "la alhambra", "alhambra", "pasadena", "batán", "batan", "el batán", "el batan", "prado veraniego", "pontevedra", "morato", "la floresta", "floresta", "suba",
  "ciudad salitre", "salitre", "hayuelos", "modelia", "fontibón", "fontibon", "teusaquillo", "la soledad", "palermo", "quinta paredes", "la esmeralda", "nicolás de federmann", "nicolas de federmann",
  "ciudad jardín norte", "ciudad jardin norte", "ciudad jardín sur", "ciudad jardin sur", "ciudad jardín", "ciudad jardin",
  "álamos norte", "alamos norte", "álamos sur", "alamos sur", "álamos", "alamos",
  "la candelaria centro", "candelaria centro", "candelaria la nueva", "candelaria sur", "la candelaria", "candelaria",
  "el poblado", "poblado", "altos del poblado", "castropol", "provenza", "manila", "patio bonito", "san lucas", "los balsos", "los naranjos", "el tesoro", "laureles", "estadio", "conquistadores", "suramericana", "carlos e restrepo", "san javier", "comuna 13", "belén", "belen", "loma de los bernal", "la mota", "la américa", "la america", "calasanz", "robledo", "pilarica", "castilla", "aranjuez", "manrique", "buenos aires", "guayabal", "prado", "envigado", "sabaneta", "itagüí", "itagui", "la estrella", "rionegro", "la ceja", "el retiro",
  "san antonio", "granada", "ciudad jardín", "ciudad jardin", "pance", "valle del lili", "el caney", "bochalema", "ciudad meléndez", "ciudad melendez", "el peñón", "el peñon", "juanambú", "juanambu", "santa mónica", "santa monica", "la flora", "chipichape", "menga", "san fernando", "tequendama", "imbanaco", "versalles", "san cayetano", "centenario", "miraflores", "santa teresita", "cristales", "bellavista", "limonar", "el limonar", "ciudad capri", "ingenio", "santa anita", "meléndez", "melendez", "juanchito", "jamundí", "jamundi", "yumbo", "palmira",
  "altos de riomar", "barrio abajo", "alto prado", "el prado", "villa santos", "buenavista", "riomar", "villa carolina", "villa campestre", "el golf", "villa country", "el limon", "el limón", "paraiso", "paraíso", "delicias", "el recreo", "rebolo", "soledad", "puerto colombia",
  "bocagrande", "castillogrande", "el laguito", "manga", "crespo", "marbella", "pie de la popa", "getsemaní", "getsemani", "serena del mar", "cielo mar", "los morros",
  "cabecera del llano", "cabecera", "sotomayor", "cañaveral", "canaveral", "ruitoque condominio", "ruitoque", "floridablanca", "piedecuesta", "girón", "giron",
  "el rodadero", "pozos colorados", "bello horizonte", "playa dormida", "taganga",
  "pinares", "cerritos", "circunvalar", "dosquebradas"
];
KNOWN_BARRIOS_CANONICAL.sort((a, b) => b.length - a.length);

interface CompiledBarrio {
  name: string;
  regex: RegExp;
}

const COMPILED_BARRIOS: CompiledBarrio[] = KNOWN_BARRIOS_CANONICAL.map(b => {
  const bNorm = b.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const escaped = bNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    name: b.charAt(0).toUpperCase() + b.slice(1),
    regex: new RegExp(`\\b${escaped}\\b`, "i"),
  };
});

const extractBarriosCache = new Map<string, string[]>();
const MAX_BARRIOS_CACHE = 2500;

export function extractAllBarriosFromText(text: string): string[] {
  if (!text) return [];
  const cached = extractBarriosCache.get(text);
  if (cached) return cached;

  let norm = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const found: string[] = [];
  for (const item of COMPILED_BARRIOS) {
    if (item.regex.test(norm)) {
      found.push(item.name);
      norm = norm.replace(item.regex, " ");
    }
  }

  if (extractBarriosCache.size >= MAX_BARRIOS_CACHE) {
    const firstKey = extractBarriosCache.keys().next().value;
    if (firstKey) extractBarriosCache.delete(firstKey);
  }
  extractBarriosCache.set(text, found);

  return found;
}

// ─── Catálogo de Límites Viales por Barrio (Bogotá Norte / Chapinero / Usaquén / Suba) ───
export const BOGOTA_BARRIO_STREET_BOUNDS: Record<string, { minStreet: number; maxStreet: number; minCra?: number; maxCra?: number }> = {
  // Chapinero
  "rosales": { minStreet: 70, maxStreet: 85, minCra: 1, maxCra: 7 },
  "los rosales": { minStreet: 70, maxStreet: 85, minCra: 1, maxCra: 7 },
  "rosales alto": { minStreet: 70, maxStreet: 85, minCra: 1, maxCra: 5 },
  "rosales bajo": { minStreet: 70, maxStreet: 85, minCra: 5, maxCra: 7 },
  "el nogal": { minStreet: 76, maxStreet: 82, minCra: 7, maxCra: 15 },
  "nogal": { minStreet: 76, maxStreet: 82, minCra: 7, maxCra: 15 },
  "el retiro": { minStreet: 81, maxStreet: 85, minCra: 11, maxCra: 15 },
  "retiro": { minStreet: 81, maxStreet: 85, minCra: 11, maxCra: 15 },
  "la cabrera": { minStreet: 84, maxStreet: 88, minCra: 7, maxCra: 15 },
  "cabrera": { minStreet: 84, maxStreet: 88, minCra: 7, maxCra: 15 },
  "antiguo country": { minStreet: 84, maxStreet: 88, minCra: 15, maxCra: 20 },
  "el virrey": { minStreet: 85, maxStreet: 90, minCra: 7, maxCra: 20 },
  "virrey": { minStreet: 85, maxStreet: 90, minCra: 7, maxCra: 20 },
  "parque el virrey": { minStreet: 85, maxStreet: 90, minCra: 7, maxCra: 20 },
  "chico": { minStreet: 88, maxStreet: 100, minCra: 7, maxCra: 15 },
  "el chico": { minStreet: 88, maxStreet: 100, minCra: 7, maxCra: 15 },
  "chico norte": { minStreet: 92, maxStreet: 100, minCra: 11, maxCra: 15 },
  "chico norte ii": { minStreet: 94, maxStreet: 100, minCra: 11, maxCra: 15 },
  "chico norte iii": { minStreet: 94, maxStreet: 100, minCra: 15, maxCra: 20 },
  "chico reservado": { minStreet: 92, maxStreet: 98, minCra: 7, maxCra: 11 },
  "chico reservado norte": { minStreet: 94, maxStreet: 100, minCra: 7, maxCra: 11 },
  "quinta camacho": { minStreet: 67, maxStreet: 72, minCra: 7, maxCra: 15 },
  "chapinero alto": { minStreet: 53, maxStreet: 72, minCra: 1, maxCra: 7 },
  "chapinero central": { minStreet: 53, maxStreet: 67, minCra: 7, maxCra: 14 },
  // Usaquén
  "rincon del chico": { minStreet: 100, maxStreet: 106, minCra: 9, maxCra: 15 },
  "rincón del chicó": { minStreet: 100, maxStreet: 106, minCra: 9, maxCra: 15 },
  "navarra": { minStreet: 106, maxStreet: 116, minCra: 15, maxCra: 20 },
  "chico navarra": { minStreet: 106, maxStreet: 116, minCra: 15, maxCra: 20 },
  "san patricio": { minStreet: 106, maxStreet: 116, minCra: 15, maxCra: 19 },
  "santa paula": { minStreet: 106, maxStreet: 116, minCra: 11, maxCra: 15 },
  "santa bibiana": { minStreet: 100, maxStreet: 106, minCra: 15, maxCra: 20 },
  "santa ana": { minStreet: 108, minCra: 7, maxCra: 9, maxStreet: 116 },
  "santa ana oriental": { minStreet: 108, maxStreet: 116, minCra: 1, maxCra: 7 },
  "santa ana occidental": { minStreet: 108, maxStreet: 116, minCra: 7, maxCra: 9 },
  "santa barbara": { minStreet: 116, maxStreet: 127, minCra: 7, maxCra: 19 },
  "santa barbara central": { minStreet: 116, maxStreet: 127, minCra: 11, maxCra: 15 },
  "santa barbara occidental": { minStreet: 116, maxStreet: 127, minCra: 15, maxCra: 19 },
  "santa barbara oriental": { minStreet: 116, maxStreet: 127, minCra: 7, maxCra: 11 },
  "santa barbara alta": { minStreet: 116, maxStreet: 127, minCra: 1, maxCra: 7 },
  "la carolina": { minStreet: 127, maxStreet: 134, minCra: 9, maxCra: 15 },
  "la calleja": { minStreet: 127, maxStreet: 134, minCra: 15, maxCra: 19 },
  "country club": { minStreet: 127, maxStreet: 134, minCra: 15, maxCra: 19 },
  "multicentro": { minStreet: 122, maxStreet: 127, minCra: 11, maxCra: 15 },
  "unicentro": { minStreet: 122, maxStreet: 127, minCra: 11, maxCra: 15 },
  "cedritos": { minStreet: 134, maxStreet: 153, minCra: 7, maxCra: 19 },
  "los cedros": { minStreet: 134, maxStreet: 153, minCra: 7, maxCra: 19 },
  "el contador": { minStreet: 134, maxStreet: 140, minCra: 9, maxCra: 19 },
  "contador": { minStreet: 134, maxStreet: 140, minCra: 9, maxCra: 19 },
  "belmira": { minStreet: 138, maxStreet: 147, minCra: 7, maxCra: 9 },
  "toberin": { minStreet: 161, maxStreet: 170, minCra: 16, maxCra: 21 },
  "toberín": { minStreet: 161, maxStreet: 170, minCra: 16, maxCra: 21 },
  // Suba
  "pasadena": { minStreet: 100, maxStreet: 106, minCra: 45, maxCra: 55 },
  "alhambra": { minStreet: 114, maxStreet: 116, minCra: 45, maxCra: 55 },
  "la alhambra": { minStreet: 114, maxStreet: 116, minCra: 45, maxCra: 55 },
  "el batan": { minStreet: 122, maxStreet: 127, minCra: 45, maxCra: 55 },
  "batan": { minStreet: 122, maxStreet: 127, minCra: 45, maxCra: 55 },
  "prado veraniego": { minStreet: 128, maxStreet: 138, minCra: 45, maxCra: 55 },
  "niza": { minStreet: 118, maxStreet: 129, minCra: 60, maxCra: 72 },
  "colina campestre": { minStreet: 134, maxStreet: 160, minCra: 55, maxCra: 72 },
  "colina": { minStreet: 134, maxStreet: 160, minCra: 55, maxCra: 72 },
  // Barrios Unidos
  "polo club": { minStreet: 80, maxStreet: 87, minCra: 20, maxCra: 28 },
  "polo": { minStreet: 80, maxStreet: 87, minCra: 20, maxCra: 28 },
  "la castellana": { minStreet: 92, maxStreet: 100, minCra: 28, maxCra: 50 },
  "castellana": { minStreet: 92, maxStreet: 100, minCra: 28, maxCra: 50 },
};

export function matchesGeography(
  reqZoneRaw: string,
  propZoneRaw: string,
  reqLocRaw: string,
  propLocRaw: string,
  reqCityRaw: string,
  propCityRaw: string,
  reqFullText?: string,
  propFullText?: string
): { matches: boolean; score: number } {
  const reqCity = normalizarTextoGeografico(reqCityRaw || "");
  const propCity = normalizarTextoGeografico(propCityRaw || "");
  const reqZone = normalizarTextoGeografico(reqZoneRaw || "");
  const propZone = normalizarTextoGeografico(propZoneRaw || "");
  const reqLoc = normalizarTextoGeografico(reqLocRaw || "");
  const propLoc = normalizarTextoGeografico(propLocRaw || "");

  const isBogotaCityAlias = (c: string) => {
    return c === "bogota" || c === "bogota d c" || c === "bogota dc" || c === "distrito capital" || c === "bogota d.c.";
  };

  const isSameCanonicalCity = (c1: string, c2: string) => {
    if (!c1 || !c2) return true;
    if (c1 === c2) return true;
    if (isBogotaCityAlias(c1) && isBogotaCityAlias(c2)) return true;
    if (c1.includes(c2) || c2.includes(c1)) return true;
    return false;
  };

  // 1. SIEMPRE: Municipio / Ciudad exacto es obligatorio (Filtro duro)
  if (reqCity && propCity && !isSameCanonicalCity(reqCity, propCity)) {
    return { matches: false, score: 0 };
  }

  // 1.3 Delimitación de Perímetro Vial (Calles y Carreras - Bounding Box Guard)
  const reqBoundaries = parseStreetCarreraBoundaries(`${reqZoneRaw} ${reqLocRaw} ${reqFullText || ""}`);
  const propNumbers = parsePropertyAddressNumbers(`${propZoneRaw} ${propFullText || ""}`);

  if (propNumbers.street && reqBoundaries.minStreet && reqBoundaries.maxStreet) {
    if (propNumbers.street < reqBoundaries.minStreet || propNumbers.street > reqBoundaries.maxStreet) {
      return { matches: false, score: 0 };
    }
  }

  if (propNumbers.carrera && reqBoundaries.minCarrera && reqBoundaries.maxCarrera) {
    if (propNumbers.carrera < reqBoundaries.minCarrera || propNumbers.carrera > reqBoundaries.maxCarrera) {
      return { matches: false, score: 0 };
    }
  }

  // 1.35 Bounding Box Catastral por Barrio (Regla Doctrinal v31.4)
  // Si la oferta no especifica número de calle exacto, pero está en un barrio con límites viales conocidos:
  if (reqBoundaries.minStreet && reqBoundaries.maxStreet) {
    const propCleanNorm = normalizarTextoGeografico(`${propZoneRaw} ${propFullText || ""}`);
    for (const [barrioKey, bounds] of Object.entries(BOGOTA_BARRIO_STREET_BOUNDS)) {
      if (propCleanNorm.includes(barrioKey)) {
        // Validar si el rango de calles del barrio ofertado tiene solapamiento con el perímetro exigido
        if (bounds.maxStreet < reqBoundaries.minStreet || bounds.minStreet > reqBoundaries.maxStreet) {
          return { matches: false, score: 0 };
        }
        if (reqBoundaries.maxCarrera && bounds.minCra && bounds.minCra > reqBoundaries.maxCarrera) {
          return { matches: false, score: 0 };
        }
        if (reqBoundaries.minCarrera && bounds.maxCra && bounds.maxCra < reqBoundaries.minCarrera) {
          return { matches: false, score: 0 };
        }
        break;
      }
    }
  }

  // 1.4 Guard de Cuadrante No Resuelto (Bug #3 Fix)
  if (esFormatoCuadrante(reqZoneRaw) && !reqBoundaries.minStreet && !reqBoundaries.minCarrera) {
    return { matches: false, score: 0 };
  }

  // 1.4 Guard de Sabana Norte Campestre vs Bogotá Urbano DENSIDAD (Regla Doctrinal v21.20)
  const reqFullNorm = normalizarTextoGeografico(`${reqZoneRaw} ${reqLocRaw} ${reqCityRaw} ${reqFullText || ""}`);
  const propFullNorm = normalizarTextoGeografico(`${propZoneRaw} ${propLocRaw} ${propCityRaw} ${propFullText || ""}`);

  const sabanaSuburbanSectors = [
    "san simon", "guaymaral", "hacienda fontanar", "fontanar", "fagua", "potosi",
    "sindamanoy", "yerbabuena", "yerbabona", "briceno", "hatogrande", "chia", "sopo", "cajica", "cota", "la calera"
  ];

  const reqAskaSabana = sabanaSuburbanSectors.some(sec => reqFullNorm.includes(sec));
  const bogotaUrbanSectors = [
    "prado veraniego", "cedritos", "chico", "chico norte", "chico reservado", "chapinero",
    "santa barbara", "pasadena", "alhambra", "batán", "el batan", "niza", "metropolis", "polo club", "castellana"
  ];
  const propIsUrbanBogota = bogotaUrbanSectors.some(sec => propFullNorm.includes(sec));

  if (reqAskaSabana && propIsUrbanBogota) {
    return { matches: false, score: 0 };
  }

  // 1.44 Guard Doctrinal v22.5: Incompatibilidad entre Santa Bárbara (Usaquén) y Virrey / Rincón del Chicó (Chapinero)
  const isSantaBarbaraProp = propFullNorm.includes("santa barbara");
  const isVirreyReq = reqFullNorm.includes("virrey") || reqFullNorm.includes("rincon del chico");
  const isSantaBarbaraReq = reqFullNorm.includes("santa barbara");
  const isVirreyProp = propFullNorm.includes("virrey") || propFullNorm.includes("rincon del chico");
  if ((isSantaBarbaraProp && isVirreyReq) || (isSantaBarbaraReq && isVirreyProp)) {
    if (!hasAledanos(reqZoneRaw) && !hasAledanos(propZoneRaw)) {
      return { matches: false, score: 0 };
    }
  }

  // 1.46 Guard Doctrinal v28.9 / v29.4: Familias Chicó y Delimitación Catastral IDECA de Rincón del Chicó
  // - Chicó Tradicional (El Chicó, Chicó Norte, Chicó Reservado) = CHAPINERO.
  // - Chicó Navarra / Navarra = USAQUÉN.
  // - Rincón del Chicó: 
  //     * Con Calle >= 100 o 'Usaquén' = USAQUÉN (Sector catastral oficial IDECA al norte de Calle 100).
  //     * Con Calle < 100 o 'Chapinero' = CHAPINERO (Sector tradicional al sur de Calle 100).
  const isRinconChicoReq = reqFullNorm.includes("rincon del chico") || reqFullNorm.includes("rincón del chicó");
  const isRinconChicoProp = propFullNorm.includes("rincon del chico") || propFullNorm.includes("rincón del chicó");
  
  const reqStreetNum = parsePropertyAddressNumbers(reqFullText || reqZoneRaw || "").street;
  const propStreetNum = parsePropertyAddressNumbers(propFullText || propZoneRaw || "").street;
  
  const isRinconUsaquenReq = isRinconChicoReq && (reqFullNorm.includes("usaquen") || (reqStreetNum !== undefined && reqStreetNum >= 100));
  const isRinconUsaquenProp = isRinconChicoProp && (propFullNorm.includes("usaquen") || (propStreetNum !== undefined && propStreetNum >= 100));
  
  const isChicoNavarraReq = reqFullNorm.includes("chico navarra") || reqFullNorm.includes("navarra") || isRinconUsaquenReq;
  const isChicoNavarraProp = propFullNorm.includes("chico navarra") || propFullNorm.includes("navarra") || isRinconUsaquenProp;
  const isChicoTradicionalReq = (reqFullNorm.includes("chico") || reqFullNorm.includes("chicó")) && !isChicoNavarraReq;
  const isChicoTradicionalProp = (propFullNorm.includes("chico") || propFullNorm.includes("chicó")) && !isChicoNavarraProp;

  if ((isChicoNavarraReq && isChicoTradicionalProp) || (isChicoTradicionalReq && isChicoNavarraProp)) {
    return { matches: false, score: 0 };
  }

  // 1.47 Guard Doctrinal v29.4: Rosales Alto vs Rosales Bajo
  // Rosales Bajo = Sector plano / caminable (entre Cra 7 y Circunvalar / Cra 5).
  // Rosales Alto = Sector de montaña / ladera oriental (arriba de la Circunvalar).
  // Bloqueo absoluto cuando una parte exige explícitamente Alto o Bajo y la otra es lo opuesto.
  const isRosalesAltoReq = reqFullNorm.includes("rosales alto") || reqFullNorm.includes("rosales parte alta") || reqFullNorm.includes("rosales arriba");
  const isRosalesBajoReq = reqFullNorm.includes("rosales bajo") || reqFullNorm.includes("rosales parte baja") || reqFullNorm.includes("rosales abajo") || reqFullNorm.includes("rosales plano");
  const isRosalesAltoProp = propFullNorm.includes("rosales alto") || propFullNorm.includes("rosales parte alta") || propFullNorm.includes("rosales arriba");
  const isRosalesBajoProp = propFullNorm.includes("rosales bajo") || propFullNorm.includes("rosales parte baja") || propFullNorm.includes("rosales abajo") || propFullNorm.includes("rosales plano");

  if ((isRosalesBajoReq && isRosalesAltoProp) || (isRosalesAltoReq && isRosalesBajoProp)) {
    return { matches: false, score: 0 };
  }

  // 1.48 Guard Doctrinal v29.4: Homónimos de Extremos Opuestos (Ciudad Jardín Norte vs Sur, Álamos Norte vs Sur, Candelaria Centro vs Sur, Calleja Alta vs Baja)
  const isCjNorteReq = reqFullNorm.includes("ciudad jardin norte") || reqFullNorm.includes("ciudad jardin (norte)");
  const isCjSurReq = reqFullNorm.includes("ciudad jardin sur") || reqFullNorm.includes("ciudad jardin (sur)");
  const isCjNorteProp = propFullNorm.includes("ciudad jardin norte") || propFullNorm.includes("ciudad jardin (norte)");
  const isCjSurProp = propFullNorm.includes("ciudad jardin sur") || propFullNorm.includes("ciudad jardin (sur)");
  if ((isCjNorteReq && isCjSurProp) || (isCjSurReq && isCjNorteProp)) {
    return { matches: false, score: 0 };
  }

  const isAlamosNorteReq = reqFullNorm.includes("alamos norte") || reqFullNorm.includes("álamos norte");
  const isAlamosSurReq = reqFullNorm.includes("alamos sur") || reqFullNorm.includes("álamos sur");
  const isAlamosNorteProp = propFullNorm.includes("alamos norte") || propFullNorm.includes("álamos norte");
  const isAlamosSurProp = propFullNorm.includes("alamos sur") || propFullNorm.includes("álamos sur");
  if ((isAlamosNorteReq && isAlamosSurProp) || (isAlamosSurReq && isAlamosNorteProp)) {
    return { matches: false, score: 0 };
  }

  const isCandelariaCentroReq = reqFullNorm.includes("candelaria centro") || (reqFullNorm.includes("candelaria") && !reqFullNorm.includes("nueva") && !reqFullNorm.includes("sur"));
  const isCandelariaSurReq = reqFullNorm.includes("candelaria la nueva") || reqFullNorm.includes("candelaria sur");
  const isCandelariaCentroProp = propFullNorm.includes("candelaria centro") || (propFullNorm.includes("candelaria") && !propFullNorm.includes("nueva") && !propFullNorm.includes("sur"));
  const isCandelariaSurProp = propFullNorm.includes("candelaria la nueva") || propFullNorm.includes("candelaria sur");
  if ((isCandelariaCentroReq && isCandelariaSurProp) || (isCandelariaSurReq && isCandelariaCentroProp)) {
    return { matches: false, score: 0 };
  }

  const isCallejaAltaReq = reqFullNorm.includes("calleja alta") || reqFullNorm.includes("la calleja alta");
  const isCallejaBajaReq = reqFullNorm.includes("calleja baja") || reqFullNorm.includes("la calleja baja");
  const isCallejaAltaProp = propFullNorm.includes("calleja alta") || propFullNorm.includes("la calleja alta");
  const isCallejaBajaProp = propFullNorm.includes("calleja baja") || propFullNorm.includes("la calleja baja");
  if ((isCallejaAltaReq && isCallejaBajaProp) || (isCallejaBajaReq && isCallejaAltaProp)) {
    return { matches: false, score: 0 };
  }

  // 1.481 Guard Doctrinal v31.4: Incompatibilidad Absoluta El Virrey vs El Nogal / Rincón del Chicó / Polo Club
  // El Virrey (Cl 85-90, Chapinero) es un micro-sector estrictamente delimitado alrededor del Parque El Virrey.
  // Es incompatible con El Nogal (Cl 76-82), Rincón del Chicó (Cl 100-106) y Polo Club (Barrios Unidos / occidente de Autopista).
  const isVirreySpecificReq = (reqFullNorm.includes("virrey") || reqFullNorm.includes("parque el virrey")) && !reqFullNorm.includes("nogal") && !reqFullNorm.includes("rincon del chico") && !reqFullNorm.includes("rincón del chicó");
  const isNogalProp = propFullNorm.includes("el nogal") || propFullNorm.includes("nogal");
  const isRinconProp = propFullNorm.includes("rincon del chico") || propFullNorm.includes("rincón del chicó");
  const isPoloProp = propFullNorm.includes("polo club") || propFullNorm.includes("polo");

  if (isVirreySpecificReq && (isNogalProp || isRinconProp || isPoloProp)) {
    if (!hasAledanos(reqZoneRaw)) {
      return { matches: false, score: 0 };
    }
  }

  // Si la oferta es en El Virrey y la demanda pide expresamente El Nogal o Rincón del Chicó sin pedir Virrey:
  const isVirreyPropSpecific = (propFullNorm.includes("virrey") || propFullNorm.includes("parque el virrey")) && !propFullNorm.includes("nogal") && !propFullNorm.includes("rincon del chico") && !propFullNorm.includes("rincón del chicó");
  const isNogalReq = (reqFullNorm.includes("el nogal") || reqFullNorm.includes("nogal")) && !reqFullNorm.includes("virrey");
  const isRinconReq = (reqFullNorm.includes("rincon del chico") || reqFullNorm.includes("rincón del chicó")) && !reqFullNorm.includes("virrey");
  if (isVirreyPropSpecific && (isNogalReq || isRinconReq)) {
    if (!hasAledanos(reqZoneRaw)) {
      return { matches: false, score: 0 };
    }
  }

  // 1.482 Guard Doctrinal v31.4: Incompatibilidad Absoluta Rosales vs Chicó Tradicional
  // Rosales (al oriente de Cra 7, ladera de los cerros) vs Chicó (al occidente de Cra 7).
  // Solo se permite si la demanda solicita explícitamente AMBOS en su texto (ej: "Rosales o Chicó") o aledaños.
  const isRosalesReqOnly = (reqFullNorm.includes("rosales") || reqFullNorm.includes("los rosales")) && !reqFullNorm.includes("chico") && !reqFullNorm.includes("chicó") && !hasAledanos(reqZoneRaw);
  const isChicoPropOnly = (propFullNorm.includes("chico") || propFullNorm.includes("chicó")) && !propFullNorm.includes("chico navarra") && !propFullNorm.includes("rosales");
  if (isRosalesReqOnly && isChicoPropOnly) {
    return { matches: false, score: 0 };
  }

  const isChicoReqOnly = (reqFullNorm.includes("chico") || reqFullNorm.includes("chicó")) && !reqFullNorm.includes("chico navarra") && !reqFullNorm.includes("rosales") && !hasAledanos(reqZoneRaw);
  const isRosalesPropOnly = (propFullNorm.includes("rosales") || propFullNorm.includes("los rosales")) && !propFullNorm.includes("chico") && !propFullNorm.includes("chicó");
  if (isChicoReqOnly && isRosalesPropOnly) {
    return { matches: false, score: 0 };
  }

  // 1.483 Guard Doctrinal v31.4: Incompatibilidad Absoluta El Nogal vs Chicó Norte / Chicó Reservado
  // El Nogal (Cl 76-82) vs Chicó Norte / Chicó Reservado (Cl 92-100). Distancia > 10 cuadras comerciales.
  const isNogalReqOnly = (reqFullNorm.includes("el nogal") || reqFullNorm.includes("nogal")) && !reqFullNorm.includes("chico") && !reqFullNorm.includes("chicó") && !hasAledanos(reqZoneRaw);
  const isChicoNortePropOnly = (propFullNorm.includes("chico norte") || propFullNorm.includes("chico reservado")) && !propFullNorm.includes("nogal");
  if (isNogalReqOnly && isChicoNortePropOnly) {
    return { matches: false, score: 0 };
  }

  // 1.45 Guard Doctrinal v21.21: Cardinales y Zonas Genéricas ("Norte", "Sur", "Oriente", "Occidente", "Centro", "Sabana", Ciudades)
  // "Norte" o "Bogotá" NO es un barrio ni vereda. No puede coincidir como nombre de barrio ni dar 20 puntos por coincidir la palabra "Norte" o "Bogotá".
  const GENERIC_CARDINAL_TERMS = new Set([
    "norte", "sur", "oriente", "occidente", "centro", "sabana", "sabana norte", "sabana occidente",
    "zona norte", "zona sur", "zona oriente", "zona occidente", "zona centro",
    "bogota", "bogotá", "bogota d.c.", "bogota dc", "bogota, d.c.", "medellin", "medellín", "cali", "barranquilla", "cartagena", "bucaramanga", "colombia",
    "bogota norte", "bogotá norte", "bogota sur", "bogotá sur", "bogota centro", "bogotá centro",
    "bogota occidente", "bogotá occidente", "cualquiera", "varias zonas", "varios barrios",
    "toda la ciudad", "sin especificar", "n/e", "na", "n/a", "por definir"
  ]);

  const isReqGeneric = !reqZone || isCityOrGenericZone(reqZoneRaw) || isCityOrGenericZone(reqZone);
  const isPropGeneric = !propZone || isCityOrGenericZone(propZoneRaw) || isCityOrGenericZone(propZone);

  // Si la zona es genérica (ej: "Norte" o nombre de ciudad sin barrio legítimo), BLOQUEAR (0% MATCH INVIABLE)
  if (isReqGeneric || isPropGeneric) {
    return { matches: false, score: 0 };
  }

  // 1.5 Definimos las equivalencias de zonas coloquiales (F4)
  const equivalenciasZonas: Record<string, string[]> = {
    "las santas": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "santas": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "zona santas": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "sector santas": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "sector de las santas": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "santas de usaquen": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    "barrios santa norte": [
      "santa barbara", "santa barbara alta", "santa barbara oriental", "santa barbara central", "santa barbara occidental", "santa barbara norte",
      "santa ana", "santa ana oriental", "santa ana occidental", "santa ana alta", "santa ana central",
      "santa paula", "santa bibiana", "san patricio", "navarra", "chico navarra", "molinos norte", "usaquen", "multicentro"
    ],
    // REGLA DOCTRINAL v28.9: Todos los Chicó son CHAPINERO, excepto Navarra = Usaquén.
    "el chico": ["chico", "chico sur", "chico norte", "chico reservado", "chico reservado norte"],
    "chico": ["el chico", "chico sur", "chico norte", "chico reservado", "chico reservado norte"],
    "chico norte": ["chico norte", "chico norte ii", "chico norte iii", "chico reservado norte", "chico reservado", "chico", "el chico"],
    "chico reservado": ["chico reservado norte", "chico norte", "chico norte ii", "chico norte iii", "chico", "el chico"],
    "chico reservado norte": ["chico reservado", "chico norte", "chico norte ii", "chico norte iii"],
    // Navarra → USAQUÉN (incompatible con TODOS los Chicó de Chapinero):
    "chico navarra": ["chico navarra", "navarra"],
    "navarra": ["chico navarra", "navarra"],
    // Rosales: Distinción Doctrinal v29.4
    "rosales alto": ["rosales alto", "los rosales alto", "rosales parte alta"],
    "rosales bajo": ["rosales bajo", "los rosales bajo", "rosales parte baja"],
    "rosales": ["rosales", "los rosales", "rosales alto", "rosales bajo", "los rosales alto", "los rosales bajo"],
    "los rosales": ["rosales", "los rosales", "rosales alto", "rosales bajo", "los rosales alto", "los rosales bajo"],
    "lagos": ["lagos de torca", "club los lagartos", "el lago"],
    "las lomas": ["lomas de niza", "lomas"]
  };

  // Guard de Sub-barrios y Micro-sectores Estrictos (v20.0 Precisión Catastral)
  const tieneAledanosInicial = hasAledanos(reqZoneRaw);
  if (reqZone && propZone && !tieneAledanosInicial) {
    const s1 = reqZone.toLowerCase();
    const s2 = propZone.toLowerCase();

    // Si están declaradas explícitamente en equivalenciasZonas (ej: "chico" y "chico norte"), son 100% compatibles doctrinariamente
    const sonEquivalentes = equivalenciasZonas[s1]?.includes(s2) || equivalenciasZonas[s2]?.includes(s1);
    if (!sonEquivalentes) {
      const orientaciones = ["oriental", "occidental", "norte", "sur", "alta", "alto", "baja", "bajo", "reservado", " central", "navarra"];
      const o1 = orientaciones.filter(o => s1.includes(o));
      const o2 = orientaciones.filter(o => s2.includes(o));
      const tieneDiffOrientacion = (o1.length > 0 && o2.length > 0 && !o1.some(o => o2.includes(o))) ||
        (o1.length > 0 && o2.length === 0 && !s2.includes(s1));

      const tieneNum1 = s1.match(/\b(i|ii|iii|iv|v|1|2|3|4)\b/);
      const tieneNum2 = s2.match(/\b(i|ii|iii|iv|v|1|2|3|4)\b/);
      const diffNum = tieneNum1 && tieneNum2 && tieneNum1[0] !== tieneNum2[0];

      if (tieneDiffOrientacion || diffNum) {
        return { matches: false, score: 0 };
      }
    }
  }

  // Helper para expandir una frase si es zona coloquial o devolverla tal cual
  const expandirZona = (phrase: string): string[] => {
    if (equivalenciasZonas[phrase]) {
      return equivalenciasZonas[phrase];
    }
    return [phrase];
  };

  // Helper para limpiar y extraer frases individuales
  const splitPhrases = (text: string): string[] => {
    if (!text) return [];
    let norm = normalizarTextoGeografico(text);

    // Quitar frases de proximidad
    norm = norm.replace(/\b(u\s+)?otros\s+barrios\s+aledanos\b/gi, "");
    norm = norm.replace(/\by\s+aleda[nñ]os\b/gi, "");
    norm = norm.replace(/\baleda[nñ]os\b/gi, "");
    norm = norm.replace(/\by\s+alrededores\b/gi, "");
    norm = norm.replace(/\balrededores\b/gi, "");

    const parts = norm.split(/[,;\/\-\n|]|\by\b|\bo\b/gi);
    return parts.map(p => p.trim()).filter(p => p.length >= 2);
  };

  const extractNeighborhoodTokens = (text: string): string[] => {
    if (!text) return [];
    let norm = normalizarTextoGeografico(text);
    const found: string[] = [];

    // Catálogo canónico de barrios reales
    const knownNeighborhoods = [
      // Familia 2 Chicó: USAQUÉN Cls 100-106
      "chico reservado norte", "chico reservado", "chico norte iii", "chico norte ii", "chico norte",
      // Familia 3 Chicó: USAQUÉN ~Cls 106-120
      "chico navarra",
      // Familia 1 Chicó: CHAPINERO Cls 88-100 (Rincón del Chicó = junto al Parque El Virrey, Chapinero)
      "rincon del chico", "chico",
      // Macro-Sector Las Santas / Usaquén Cls 100-127
      "las santas", "todas las santas", "sector de las santas", "sector santas", "zona santas", "santas",
      "santa barbara alta", "santa barbara oriental", "santa barbara occidental", "santa barbara central", "santa barbara norte", "santa barbara",
      "santa ana alta", "santa ana oriental", "santa ana occidental", "santa ana central", "santa ana",
      // Barrios Usaquén Cls 100-127 (oriente Autopista Norte)
      "cedritos", "los cedros", "santa paula", "santa bibiana", "santa teresa", "san patricio",
      "navarra", "molinos norte", "la calleja", "calleja baja", "calleja alta",
      "bella suiza", "el contador", "la carolina", "mazuren", "country club", "antiguo country", "nuevo country", "usaquen", "multicentro",
      "alameda 170", "alameda norte", "la alameda", "alameda", "san antonio noroccidental", "san antonio norte", "alcala", "belmira", "portales del norte", "san cipriano", "toberin", "villa magdala",
      // Chapinero
      "los rosales alto", "rosales alto", "los rosales bajo", "rosales bajo", "los rosales", "rosales",
      "la cabrera", "el nogal", "nogal", "el virrey", "el retiro", "el lago", "quinta camacho", "chapinero alto", "chapinero central", "chapinero",
      "la castellana", "castellana", "polo club", "polo", "san felipe",
      // Suba (Prado Veraniego está al OESTE de la Autopista Norte, pertenece a Suba, NO a Usaquén)
      "colina campestre", "colina", "san jose de bavaria", "carmel club", "alejandria", "cantalejo", "sotavento", "victoria norte", "britalia norte", "niza norte", "niza", "alhambra", "la alhambra", "pasadena", "batan", "el batan", "prado veraniego", "pontevedra", "morato", "la floresta", "floresta", "suba",
      "ciudad salitre", "salitre", "hayuelos", "modelia", "fontibon", "teusaquillo", "la soledad", "palermo", "quinta paredes", "la esmeralda", "nicolas de federmann",
      "el poblado", "poblado", "laureles", "envigado", "sabaneta", "belen", "estadio", "conquistadores", "granada", "el peñon",
      "juanambu", "ciudad jardin", "san fernando", "valle del lili", "el prado", "alto prado", "riomar", "villa santos", "buenavista", "cabecera", "canaveral", "ruitoque", "sotomayor"
    ];

    // Ordenar de mayor a menor longitud para que compuestos como "chico navarra" se procesen antes que "chico"
    knownNeighborhoods.sort((a, b) => b.length - a.length);

    for (const n of knownNeighborhoods) {
      const reg = new RegExp(`\\b${n}\\b`, "i");
      if (reg.test(norm)) {
        found.push(n);
        // Consumir el token encontrado para no extraer subcadenas espurias (ej: no extraer "chico" de "chico navarra")
        norm = norm.replace(reg, " ");
      }
    }
    return found;
  };

  let reqPhrases = splitPhrases(reqZoneRaw);
  let propPhrases = splitPhrases(propZoneRaw);

  const reqExtracted = extractNeighborhoodTokens(reqZoneRaw);
  const propExtracted = extractNeighborhoodTokens(propZoneRaw);

  if (reqPhrases.length === 0 && reqExtracted.length > 0) reqPhrases = reqExtracted;
  else if (reqExtracted.length > 0) reqPhrases = Array.from(new Set([...reqPhrases, ...reqExtracted]));

  if (propPhrases.length === 0 && propExtracted.length > 0) propPhrases = propExtracted;
  else if (propExtracted.length > 0) propPhrases = Array.from(new Set([...propPhrases, ...propExtracted]));

  // Inserción IDECA Catastral (1,230 sectores Bogotá): resolver perímetros viales en barrios reales
  if (reqBoundaries.minStreet && reqBoundaries.maxStreet) {
    try {
      const defaultMaxCra = (reqBoundaries.maxStreet <= 100) ? 20 : 45;
      const idecaRes = lookupBarriosByPerimeter({
        calleNorte: reqBoundaries.maxStreet,
        calleSur: reqBoundaries.minStreet,
        craOriente: reqBoundaries.minCarrera || 1,
        craOccidente: reqBoundaries.maxCarrera || defaultMaxCra,
        ciudad: "bogota"
      });
      if (idecaRes.barrios && idecaRes.barrios.length > 0) {
        const idecaNorm = idecaRes.barrios.map(b => normalizarTextoGeografico(b));
        // Si el requerimiento NO especificó ningún barrio por nombre, poblar con los del perímetro
        if (reqPhrases.length === 0) {
          reqPhrases = idecaNorm;
        } else if (hasAledanos(reqZoneRaw)) {
          // Solo si pide aledaños, agregar los barrios adicionales del perímetro
          reqPhrases = Array.from(new Set([...reqPhrases, ...idecaNorm]));
        }
      }
    } catch (idecaErr) {
      console.warn("[Matching-IDECA] Error resolviendo perímetro en matching:", idecaErr);
    }
  }

  const reqExpanded = reqPhrases.flatMap(expandirZona);
  const propExpanded = propPhrases.flatMap(expandirZona);

  // Palabras genéricas geográficas que no deben ser usadas para coincidencia parcial de barrio
  const palabrasGenericas = new Set([
    "bogota", "bogotá", "colombia", "medellin", "medellín", "cali", "barranquilla", "bucaramanga",
    "santa", "santo", "san", "del", "los", "las", "la", "el", "villa", "vista",
    "alto", "altos", "bajo", "bajos", "nueva", "nuevo", "valle", "valles",
    "portal", "portales", "rincon", "brisas", "colina", "colinas", "bosque",
    "bosques", "prado", "prados", "real", "lago", "lagos", "norte", "sur",
    "occidente", "oriente", "centro", "sector", "zona", "barrio", "vereda"
  ]);

  const stripLocationTypePrefix = (s: string): string =>
    s
      .replace(/^(?:barrio|sector|vereda|vda\.?|corregimiento|corr\.?|caserio|caserío|inspeccion|centro\s+poblado|urbanizacion|conjunto)\s+/gi, "")
      .replace(/\s+/g, " ")
      .trim();

  const esCoincidenciaAproximada = (p1: string, p2: string): boolean => {
    const a = stripLocationTypePrefix(p1.trim());
    const b = stripLocationTypePrefix(p2.trim());
    return Boolean(a && b && (p1.trim() === p2.trim() || a === b));
  };


  // 3. Evaluar coincidencia nominal en barrios (con expansión de zonas coloquiales)
  if (reqExpanded.length > 0 && propExpanded.length > 0) {
    for (const rp of reqExpanded) {
      for (const pp of propExpanded) {
        if (esCoincidenciaAproximada(rp, pp)) {
          return { matches: true, score: 25 };
        }
      }
    }
  }

  // 4. Si el requerimiento pide barrios específicos pero NO menciona "aledaños", "cercanos", etc.
  // entonces la ubicación DEBE ser exacta. Si no ha coincidido arriba, descartamos (0).
  const tieneAledanos = hasAledanos(reqZoneRaw);

  if (!tieneAledanos) {
    if (reqExpanded.length > 0) {
      return { matches: false, score: 0 };
    }
  }

  // 5. CASO 4: El requerimiento incluye "aledaños", "cercanos", "u otros":
  // Aceptamos propiedades en barrios contiguos del mismo municipio y cualquiera de las localidades/comunas válidas de la demanda.
  if (tieneAledanos && reqLoc && propLoc && reqLoc !== "bogota" && propLoc !== "bogota") {
    const reqLocTokens = parseLocalitiesList(reqLocRaw).map(normalizarTextoGeografico);
    const propLocTokens = parseLocalitiesList(propLocRaw).map(normalizarTextoGeografico);
    const matchesMultiLoc =
      reqLoc === propLoc ||
      reqLoc.includes(propLoc) ||
      propLoc.includes(reqLoc) ||
      reqLocTokens.some(rl => propLocTokens.some(pl => rl === pl || rl.includes(pl) || pl.includes(rl)));
    if (matchesMultiLoc) {
      return { matches: true, score: 15 };
    }
  }

  // 6. Si no hay match nominal ni por localidad aledaña, y ambos especifican algo concreto, es mismatch.
  const isReqLocSpec = reqLoc && reqLoc !== "bogota";
  const isPropLocSpec = propLoc && propLoc !== "bogota";
  const isReqZoneSpec = reqZone && reqZone !== "bogota" && reqExpanded.length > 0;
  const isPropZoneSpec = propZone && propZone !== "bogota" && propExpanded.length > 0;

  if ((isReqLocSpec || isReqZoneSpec) && (isPropLocSpec || isPropZoneSpec)) {
    return { matches: false, score: 0 };
  }

  // 7. Misma ciudad por defecto (si al menos uno es genérico y no hay mismatch explícito)
  if (reqCity && propCity && reqCity === propCity) {
    return { matches: true, score: 10 };
  }

  return { matches: false, score: 0 };
}

import { vrifEvents } from "./events";

export interface MatchExplanation {
  score: number;
  blockers: string[];
  positives: string[];
  negatives: string[];
  confidence: number;
  generatedAt: string;
  engineVersion: string; // VRIF Engine Version (e.g. VRIF-2.0)
  ipc?: MatchIpc;
  isStrictCompliant?: boolean;
  missingFields?: string[];
  reviewQuestion?: { side: "offer" | "demand"; question: string };
}

export interface MatchIpc {
  score: number;
  factors: {
    matching: number;
    freshness: number;
    brokerTrust: number;
    dataQuality: number;
    marketDemand: number;
  };
  generatedAt: string;
  version: string;
}

export function calcularIPC(requirement: any, property: any, matchScore: number): MatchIpc {
  // 1. Matching
  const matching = Math.round(matchScore);

  // 2. Freshness (Recencia)
  const repCount = Number(property.republicacionesCount || 0);
  const propEffectiveDate = (repCount > 0 && property.fechaUltimaPublicacion)
    ? property.fechaUltimaPublicacion
    : (property.fechaUltimaPublicacion || property.createdAt || new Date());
  const reqEffectiveDate = requirement.createdAt || requirement.fechaExtraccion || new Date();

  const propAgeDays = Math.max(0, (Date.now() - new Date(propEffectiveDate).getTime()) / (1000 * 60 * 60 * 24));
  const reqAgeDays = Math.max(0, (Date.now() - new Date(reqEffectiveDate).getTime()) / (1000 * 60 * 60 * 24));

  const getAgeFactor = (days: number) => {
    if (days <= 3) return 100;
    if (days <= 7) return 90;
    if (days <= 14) return 75;
    if (days <= 20) return 55;
    return 15; // Penalización severa al superar los 20 días sin republicación activa (Regla Doctrinal v31.76)
  };
  const freshness = Math.round((getAgeFactor(propAgeDays) + getAgeFactor(reqAgeDays)) / 2);

  // 3. Broker Trust (Confianza)
  const propBrokerHasInfo = property.idUsuarioWhatsapp ? 90 : 70;
  const reqBrokerHasInfo = requirement.idUsuarioWhatsapp ? 90 : 70;
  const brokerTrust = Math.round((propBrokerHasInfo + reqBrokerHasInfo) / 2);

  // 4. Data Quality (Completitud)
  const getCompletitud = (item: any, isProp: boolean) => {
    let fields = 6;
    let present = 0;
    const priceVal = isProp ? item.price : (item.presupuestoMax || item.presupuestoMin);
    if (priceVal && parseFloat(String(priceVal)) > 0) present++;
    const areaVal = isProp ? item.areaTotal : item.areaMin;
    if (areaVal && parseFloat(String(areaVal)) > 0) present++;
    const bedVal = isProp ? item.bedrooms : item.habitacionesMin;
    if (bedVal && Number(bedVal) > 0) present++;
    const bathVal = isProp ? item.bathrooms : item.banosMin;
    if (bathVal && Number(bathVal) > 0) present++;
    const zoneVal = isProp ? item.zone : item.zonaDeseada;
    if (zoneVal && zoneVal.trim() !== "" && zoneVal !== "NA") present++;
    if (item.idUsuarioWhatsapp) present++;
    return Math.round((present / fields) * 100);
  };
  const dataQuality = Math.round((getCompletitud(property, true) + getCompletitud(requirement, false)) / 2);

  // 5. Market Demand (Precio / Demanda)
  const priceNum = parseFloat(String(property.price || "0"));
  let marketDemand = 70;
  if (priceNum > 0) {
    if (priceNum <= 300_000_000) marketDemand = 95;
    else if (priceNum <= 600_000_000) marketDemand = 85;
    else if (priceNum <= 1_200_000_000) marketDemand = 75;
    else marketDemand = 60;
  }

  // Weight formula: IPC = 40% matching + 20% freshness + 10% brokerTrust + 20% dataQuality + 10% marketDemand
  const finalScore = Math.round(
    (matching * 0.4) +
    (freshness * 0.2) +
    (brokerTrust * 0.1) +
    (dataQuality * 0.2) +
    (marketDemand * 0.1)
  );

  return {
    score: finalScore,
    factors: {
      matching,
      freshness,
      brokerTrust,
      dataQuality,
      marketDemand
    },
    generatedAt: new Date().toISOString(),
    version: "VRIF-2.0"
  };
}

function buildExplanationResult(
  score: number,
  blockers: string[],
  positives: string[],
  negatives: string[],
  isStrictCompliant: boolean = true,
  missingFields: string[] = [],
  reviewQuestion?: MatchExplanation["reviewQuestion"],
): MatchExplanation {
  return {
    score,
    blockers,
    positives,
    negatives,
    confidence: 1.0,
    generatedAt: new Date().toISOString(),
    engineVersion: "VRIF-2.0",
    isStrictCompliant,
    missingFields,
    ...(reviewQuestion ? { reviewQuestion } : {}),
  };
}

const REAL_ESTATE_PROPERTY_CORE_RE =
  /\b(?:casa|casas|casa\s*(?:quinta|campestre|lote)|casalotes?|apartamento|apartamentos|apto|aptos|apartaestudios?|aptoestudios?|bodega|bodegas|oficina|oficinas|local|locales|lote|lotes|finca|fincas|edificio|edificios|penthouse|ph|consultorio|consultorios|cabana|cabanas|terreno|terrenos|predio|predios|inmueble|inmuebles|propiedad|propiedades|hotel|hoteles|hostal|hostales|parque\s+industrial|condominio|conjunto|parcela|duplex|triplex|loft|estacion\s+de\s+servicio|estacion\s+de\s+gasolina)\b/i;

const REAL_ESTATE_PORTAL_URL_RE =
  /(?:wasi\.co|fincaraiz\.com|metrocuadrado\.com|ciencuadras\.com|properati\.com|habi\.co|qrador\.com)/i;

const REAL_ESTATE_SPEC_OR_COMMERCIAL_RE =
  /\b(?:venta|vendo|vende|arriendo|arrendo|arrienda|renta|rento|alquilo|alquiler|permuta|permuto|oferto|ofrezco|busco|requiero|requerimiento|demanda|habitacion(?:es)?|alcoba(?:s)?|bano(?:s)?|estrato|parqueadero(?:s)?|garaje(?:s)?|m2|mts2?|metros|area|millones|canon|administracion|fachada|chimenea|balcon(?:es)?|estudio|niveles|pisos|cocina|hectareas?|fanegadas?|disponible)\b/i;

const STRICT_NON_REAL_ESTATE_RE =
  /\b(?:prestamos\s+de\s+dinero|creditos\s+al\s+instante|prestamos\s+gota\s+a\s+gota|trading|criptomonedas|bitcoin|inversionistas\s+forex|oferta\s+de\s+empleo|se\s+busca\s+conductor|se\s+busca\s+vigilante|servicios\s+de\s+mudanza|carbon\s+termico|carbon\s+mineral|carbon\s+coque|antracita|oro\s+de\s+aluvion|chatarra|lingotes|viajes?\s+de\s+arena)\b/i;

const CONTEXTUAL_CONSTRUCTION_OR_LOGISTICS_RE =
  /\b(?:canteras?|minas?\s+de|caliza|piedra\s+y\s+arena|arena\s+y\s+piedra|triturado|recebo|balasto|petroleo|gasolina|crudo|esmeraldas|cemento|varillas?|ladrillos?|bloque\s+estructural|tejas\s+de\s+zinc|hierro\s+figurado|material(?:es)?\s+de\s+construccion|concreto\s+premezclado|volquetas?|retroexcavadora|maquinaria\s+amarilla|tractomulas?|cargador\s+frontal|camion\s+sencillo|camiones\s+doble\s+troque|transporte\s+de\s+carga|fletes\s+pesados)\b/i;

function hasRealEstateListingContext(normalizedText: string): boolean {
  const hasPropertyType =
    REAL_ESTATE_PROPERTY_CORE_RE.test(normalizedText) ||
    REAL_ESTATE_PORTAL_URL_RE.test(normalizedText);
  return hasPropertyType && REAL_ESTATE_SPEC_OR_COMMERCIAL_RE.test(normalizedText);
}

export function isNonRealEstateText(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (STRICT_NON_REAL_ESTATE_RE.test(t)) return true;
  if (!CONTEXTUAL_CONSTRUCTION_OR_LOGISTICS_RE.test(t)) return false;
  return !hasRealEstateListingContext(t);
}

export function normalizeCanonicalCity(city: string | null | undefined): string {
  if (!city) return "Bogotá";
  const c = city.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (c.includes("bogota")) return "Bogotá";
  if (c.includes("cali")) return "Cali";
  if (c.includes("medellin")) return "Medellín";
  if (c.includes("barranquilla")) return "Barranquilla";
  if (c.includes("bucaramanga")) return "Bucaramanga";
  if (c.includes("cartagena")) return "Cartagena";
  if (c.includes("pereira")) return "Pereira";
  if (c.includes("manizales")) return "Manizales";
  if (c.includes("armenia")) return "Armenia";
  if (c.includes("santa marta")) return "Santa Marta";
  if (c.includes("villavicencio")) return "Villavicencio";
  if (c.includes("ibague")) return "Ibagué";
  if (c.includes("cucuta")) return "Cúcuta";
  if (c.includes("valledupar")) return "Valledupar";
  if (c.includes("monteria")) return "Montería";
  if (c.includes("sincelejo")) return "Sincelejo";
  if (c.includes("neiva")) return "Neiva";
  if (c.includes("pasto")) return "Pasto";
  if (c.includes("popayan")) return "Popayán";
  if (c.includes("tunja")) return "Tunja";
  if (c.includes("yopal")) return "Yopal";
  if (c.includes("chia")) return "Chía";
  if (c.includes("cajica")) return "Cajicá";
  if (c.includes("cota")) return "Cota";
  if (c.includes("sopo")) return "Sopó";
  if (c.includes("rionegro")) return "Rionegro";
  if (c.includes("envigado")) return "Envigado";
  if (c.includes("sabaneta")) return "Sabaneta";
  if (c.includes("itagui")) return "Itagüí";
  if (c.includes("floridablanca")) return "Floridablanca";
  if (c.includes("piedecuesta")) return "Piedecuesta";
  if (c.includes("soacha")) return "Soacha";
  const lugar = buscarLugarColombia(city);
  if (lugar && lugar.nombreCanonico) return lugar.nombreCanonico;
  return city.trim();
}

export function extractTrueCityFromText(rawText: string | null | undefined, fallbackCity: string | null | undefined): string {
  const t = (rawText || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const hasGeoKw = (textNorm: string, kw: string) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, "i").test(textNorm);
  };
  
  const bogotaKeywords = [
    "bogota", "chico", "rosales", "cedritos", "santa barbara", "chapinero", "la cabrera", "el nogal", "el retiro", "virrey",
    "calle 94", "calle 93", "calle 100", "calle 85", "calle 116", "calle 127", "calle 134", "calle 140", "calle 147", "calle 153", "calle 170", "calle 72", "calle 80",
    "carrera 7", "carrera 9", "carrera 11", "carrera 15", "carrera 19", "carrera 30",
    "usaquen", "suba", "niza", "alhambra", "pasadena", "batan", "colina campestre", "polo club", "castellana",
    "teusaquillo", "salitre", "santa ana", "santa paula", "santa bibiana", "san patricio", "toberin", "mazuren",
    "kennedy", "bosa", "engativa", "fontibon", "puente aranda", "antonio narino", "rafael uribe", "ciudad bolivar",
    "tunjuelito", "usme", "san cristobal", "los martires", "la candelaria", "modelia", "hayuelos", "tintal", "castilla", "restrepo", "venecia"
  ];

  const caliKeywords = [
    "cali", "el penon", "granada cali", "san antonio cali", "ciudad jardin cali", "santa monica cali", "pance", "cristales cali", "chipichape", "san fernando cali", "valle del lili", "santa teresita cali", "menga", "dapa"
  ];

  const medellinKeywords = [
    "medellin", "el poblado", "laureles", "envigado", "sabaneta", "belen", "conquistadores", "el tesoro", "las lomas", "patio bonito", "ciudad del rio"
  ];

  // Si fallbackCity ya trae una ciudad nacional explícita diferente a Bogotá, respetarla salvo contradicción clara
  if (fallbackCity && fallbackCity.trim() !== "") {
    const fbNorm = fallbackCity.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (fbNorm && !fbNorm.includes("bogota")) {
      return normalizeCanonicalCity(fallbackCity);
    }
  }

  const lugarNacional = buscarLugarColombia(rawText || "");
  if (lugarNacional && lugarNacional.nombreCanonico) {
    const lc = lugarNacional.nombreCanonico.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    // Evitar falsos positivos de homónimos (ej: Armenia barrio en Teusaquillo o subcadenas en texto de Bogotá)
    if (lc === "bogota" || !bogotaKeywords.some(k => hasGeoKw(t, k))) {
      return normalizeCanonicalCity(lugarNacional.nombreCanonico);
    }
  }

  if (caliKeywords.some(k => hasGeoKw(t, k)) && !hasGeoKw(t, "bogota")) return "Cali";
  if (medellinKeywords.some(k => hasGeoKw(t, k)) && !hasGeoKw(t, "bogota")) return "Medellín";

  if (/\b(?:vereda|vda|corregimiento|corr|caserio|caserío)\b/i.test(t)) {
    const vMatch = findVeredaInText(rawText || "");
    if (vMatch?.municipio) {
      return normalizeCanonicalCity(vMatch.municipio);
    }
  }

  if (bogotaKeywords.some(k => hasGeoKw(t, k))) return "Bogotá";

  return normalizeCanonicalCity(fallbackCity);
}

/**
 * Doctrina v31.5: Detección estricta de publicaciones huecas, frases sueltas, teasers o comentarios de chat
 * que carecen de ficha técnica o especificaciones mínimas en su texto original.
 */
export function isHollowListing(rawText: string | null | undefined, name?: string | null, externalUrl?: string | null): { isHollow: boolean; reason: string } {
  if (!rawText || rawText.trim() === '') {
    return { isHollow: true, reason: 'Texto original vacío o nulo' };
  }
  const clean = rawText.trim();

  // Si contiene un enlace web externo verificado, cuenta con ficha técnica en la web
  if (/https?:\/\/[^\s]+/i.test(clean) || (externalUrl && /https?:\/\/[^\s]+/i.test(externalUrl))) {
    return { isHollow: false, reason: 'Ficha técnica en enlace web externo' };
  }

  const words = clean.split(/\s+/).filter(Boolean);

  // Mensajes de saludo, avisos o frases fragmentadas típicas de chat
  const lower = clean.toLowerCase();
  const isGreetingOrTeaser = (
    lower === 'como están? 🤗' ||
    lower === 'buen día 🤗☀️' ||
    (lower.startsWith('hola ') && words.length < 8) ||
    (lower.startsWith('buenas ') && words.length < 8) ||
    lower === 'en santa barbara' ||
    lower === '*en santa barbara*' ||
    lower === 'en la cabrera' ||
    lower === '*en la cabrera*' ||
    lower === '*requerimiento*' ||
    lower === '*requerimientos*' ||
    lower === 'inversion' ||
    (lower.includes('comparto requerimiento:') && words.length < 10) ||
    (lower.includes('busco para cliente') && words.length < 8) ||
    (lower.includes('quién tiene') && words.length < 8) ||
    (lower.includes('quien tiene') && words.length < 8) ||
    (lower.includes('quién mandó') && words.length < 8) ||
    (lower.includes('quien mando') && words.length < 8) ||
    (lower.includes('cuál es el presupuesto') && words.length < 8) ||
    (lower.includes('sigue estando disponible') && words.length < 8)
  );
  if (isGreetingOrTeaser) {
    return { isHollow: true, reason: `Mensaje conversacional informal o teaser sin ficha técnica: "${clean.slice(0, 60)}"` };
  }

  // Si tiene menos de 15 palabras sin enlace web:
  if (words.length < 15) {
    const hasPrice = /(?:\$|\b(?:millones|mdp|cop|pesos|canon|precio|valor|renta|arriendo)\b|\d{3,}\.\d{3})/i.test(clean);
    const hasArea = /(?:\b(?:m2|mts|metros|hect[aá]reas?|fanegadas?|ha\b)\b)/i.test(clean);
    const hasRooms = /(?:\b(?:alcobas?|hab(?:itaciones)?|cuartos?|dormitorios?|baños?)\b)/i.test(clean);
    const hasLocation = /(?:\b(?:calle|carrera|cll|cra|diagonal|transversal|clle|cr|vereda|corregimiento|municipio|localidad|comuna|sector|barrio|chico|rosales|cabrera|nogal|cedritos|santa barbara|usaquen|suba|chapinero|salitre|kennedy|bosa|engativa|fontibon|poblado|laureles|pance|bocagrande|cabecera)\b)/i.test(clean);

    const hasPropertyType = /(?:\b(?:casa|casas|apto|aptos|apartamento|apartamentos|bodega|bodegas|oficina|oficinas|consultorio|consultorios|lote|lotes|finca|fincas|local|locales|edificio|edificios|terreno|terrenos|hotel|hostal|cabaña|cabana)\b)/i.test(clean);
    const hasOperation = /(?:\b(?:renta|arriendo|alquilo|alquiler|canon|venta|vendo|se vende|se arrienda|se renta|se alquila|compro|comprar|busco)\b)/i.test(clean);
    if (hasPropertyType && hasOperation) {
      return { isHollow: false, reason: 'Oferta o requerimiento con tipología y operación explícita' };
    }

    let technicalSignals = 0;
    if (hasPrice) technicalSignals++;
    if (hasArea) technicalSignals++;
    if (hasRooms) technicalSignals++;
    if (hasLocation) technicalSignals++;

    // Debe contener al menos 2 datos técnicos explícitos en el texto mismo
    if (technicalSignals < 2) {
      return {
        isHollow: true,
        reason: `Frase suelta sin ficha técnica mínima (${words.length} palabras, ${technicalSignals}/4 datos técnicos verificables): "${clean.slice(0, 60)}"`
      };
    }
  }

  return { isHollow: false, reason: 'Publicación con contenido suficiente' };
}

export function explicarMatch(
  requirement: any,
  property: any,
  precomputedFbReq?: any,
  precomputedFbProp?: any,
  precomputedReqBarrios?: string[],
  precomputedPropBarrios?: string[]
): MatchExplanation {
  const blockers: string[] = [];
  const positives: string[] = [];
  const negatives: string[] = [];

  // Reutilización y memoización de fallback data para evitar decenas de re-análisis por llamada (v31.77)
  const fbProp = precomputedFbProp || (property.rawText ? extractFallbackDataFromText(property.rawText) : {});
  const fbReq = precomputedFbReq || (requirement.rawText ? extractFallbackDataFromText(requirement.rawText) : {});

  // ── FILTRO DURO 00-HOLLOW: ANTI-PUBLICACIONES HUECAS O FRASES SUELTAS (Doctrinal v31.5) ──
  const propHollow = isHollowListing(property.rawText, property.name, property.externalUrl || property.enlace_origen);
  if (propHollow.isHollow) {
    blockers.push(`⛔ Oferta Inviable (Publicación Hueca / Frase Suelta): ${propHollow.reason}. MATCH IMPOSIBLE 0%.`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  const reqHollow = isHollowListing(requirement.rawText, requirement.name, requirement.externalUrl || requirement.enlace_origen);
  if (reqHollow.isHollow) {
    blockers.push(`⛔ Demanda Inviable (Requerimiento Hueco / Frase Suelta): ${reqHollow.reason}. MATCH IMPOSIBLE 0%.`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 00-VETO: VETO DOCTRINAL HUMANO (JanIA Feedback Memory v31.4) ──
  if (property.id && requirement.id && isPairRejectedInMemory(property.id, requirement.id)) {
    blockers.push("⛔ Descarte Doctrinal Humano (JanIA Feedback Memory): Este emparejamiento fue descartado manualmente por el operador comercial. JanIA respeta este veto absoluto y no volverá a sugerir esta pareja. MATCH INVIABLE 0%.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 00: PUBLICACIÓN NO INMOBILIARIA (Materiales, Canteras, etc.) ──
  if (isNonRealEstateText(requirement.rawText) || isNonRealEstateText(requirement.name) || isNonRealEstateText(property.rawText) || isNonRealEstateText(property.name)) {
    blockers.push("⛔ Publicación No Inmobiliaria: Solicitud de materiales de construcción, canteras o maquinaria. MATCH IMPOSIBLE 0%.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 00-A: ANTI-AUTO-MATCH / ANTI-CLON (Misma Publicación o Mismo Enlace) ──
  const propRawClean = (property.rawText || property.description || property.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const reqRawClean = (requirement.rawText || requirement.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const propLink = (property.externalUrl || property.enlace_origen || "").trim().toLowerCase();
  const reqLink = (requirement.externalUrl || requirement.enlace_origen || "").trim().toLowerCase();
  const isSharedPhotoLink = propLink.length > 15 && reqLink.length > 15 && propLink === reqLink;
  const isExactClone = propRawClean.length > 30 && reqRawClean.length > 30 && (propRawClean === reqRawClean || propRawClean.includes(reqRawClean) || reqRawClean.includes(propRawClean));

  if (isExactClone || isSharedPhotoLink) {
    blockers.push("⛔ Auto-Match / Publicación Duplicada: La oferta y la demanda contienen la misma publicación clonada. MATCH IMPOSIBLE 0%.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 0B: INCOMPATIBILIDAD GEOGRÁFICA REAL DEDUCIDA DEL TEXTO ──
  const propRealCity = extractTrueCityFromText(property.rawText || property.name, property.addressCity || property.city);
  const reqRealCity = extractTrueCityFromText(requirement.rawText || requirement.name, requirement.addressCity || requirement.ciudadDeseada);

  if (propRealCity && reqRealCity && normalizeCanonicalCity(propRealCity).toLowerCase() !== normalizeCanonicalCity(reqRealCity).toLowerCase()) {
    blockers.push(`⛔ Incompatibilidad Geográfica Real: Oferta en ${propRealCity} vs Demanda en ${reqRealCity}. MATCH IMPOSIBLE 0%.`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 0A: DATOS EN DURO OBLIGATORIOS (Doctrinal v22.1) ──────────────────────────────
  // REGLA: Si CUALQUIERA de los datos en duro es N/E (no especificado) en el INMUEBLE o en el
  // REQUERIMIENTO, ese registro NO PUEDE participar en ningún MATCH. Score 0%. No se muestra.
  // Datos en duro: Tipo de Inmueble, Tipo de Negocio, Ciudad/Municipio, Barrio/Vereda.

  const isNA = (v: string | null | undefined) =>
    !v || v.trim() === "" || v.trim().toUpperCase() === "NA" || v.trim().toUpperCase() === "N/E"
    || v.trim().toUpperCase() === "N/A" || v.trim() === "-";

  // Tipo de Inmueble obligatorio en ambos
  let propTypeHard = property.propertyType || (property as any).tipoInmueble || (property as any).property_type || "";
  let reqTypeHard = requirement.tipoInmuebleDeseado || requirement.propertyType || (requirement as any).property_type || "";
  if (!propTypeHard && fbProp.propertyType) propTypeHard = fbProp.propertyType;
  if (!reqTypeHard && fbReq.propertyType) reqTypeHard = fbReq.propertyType;
  if (isNA(propTypeHard)) {
    blockers.push("⛔ Inmueble Incompleto: Tipo de Inmueble no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (isNA(reqTypeHard)) {
    blockers.push("⛔ Requerimiento Incompleto: Tipo de Inmueble deseado no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // Tipo de Negocio obligatorio en ambos
  let propBizHard = property.transactionType || (property as any).transaction_type || "";
  let reqBizHard = requirement.tipoNegocioDeseado || requirement.transactionType || (requirement as any).transaction_type || "";
  if (fbProp.transactionType) propBizHard = fbProp.transactionType;
  if (fbReq.transactionType) reqBizHard = fbReq.transactionType;
  if (isNA(propBizHard)) {
    blockers.push("⛔ Inmueble Incompleto: Tipo de Negocio no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (isNA(reqBizHard)) {
    blockers.push("⛔ Requerimiento Incompleto: Tipo de Negocio deseado no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // Ciudad/Municipio obligatorio en ambos (con resolución canónica nacional de texto/zona)
  let propCityHard = property.addressCity || (property as any).address_city || property.city || "";
  if (!propCityHard || isNA(propCityHard)) {
    const rawProp = (property.rawText || property.zone || (property as any).address_neighborhood || "").toLowerCase();
    const lugarProp = buscarLugarColombia(rawProp);
    if (lugarProp && lugarProp.nombreCanonico) propCityHard = lugarProp.nombreCanonico;
    else if (rawProp.includes("cali") || rawProp.includes("jamundi") || rawProp.includes("yumbo")) propCityHard = "Cali";
    else if (rawProp.includes("medellin") || rawProp.includes("envigado") || rawProp.includes("poblado") || rawProp.includes("laureles")) propCityHard = "Medellín";
    else if (rawProp.includes("chia") || rawProp.includes("cajica")) propCityHard = "Chía";
    else if (rawProp.length > 0) propCityHard = extractTrueCityFromText(rawProp, "Bogotá");
  }

  let reqCityHard = requirement.addressCity || (requirement as any).address_city || requirement.ciudadDeseada || "";
  if (!reqCityHard || isNA(reqCityHard)) {
    const rawReq = (requirement.rawText || requirement.zonaDeseada || (requirement as any).address_neighborhood || "").toLowerCase();
    const lugarReq = buscarLugarColombia(rawReq);
    if (lugarReq && lugarReq.nombreCanonico) reqCityHard = lugarReq.nombreCanonico;
    else if (rawReq.includes("cali") || rawReq.includes("jamundi") || rawReq.includes("yumbo")) reqCityHard = "Cali";
    else if (rawReq.includes("medellin") || rawReq.includes("envigado") || rawReq.includes("poblado") || rawReq.includes("laureles")) reqCityHard = "Medellín";
    else if (rawReq.includes("chia") || rawReq.includes("cajica")) reqCityHard = "Chía";
    else if (rawReq.length > 0) reqCityHard = extractTrueCityFromText(rawReq, "Bogotá");
  }

  if (isNA(propCityHard)) {
    blockers.push("⛔ Inmueble Incompleto: Ciudad/Municipio no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (isNA(reqCityHard)) {
    blockers.push("⛔ Requerimiento Incompleto: Ciudad/Municipio deseado no especificado (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // Barrio/Vereda/Caserío obligatorio en ambos (DOCTRINA EDUARDO: NUNCA nombre de ciudad ni genérico)
  let propBarrioHard = extractPureBarrio(property.zone) ||
    extractPureBarrio((property as any).neighborhood) ||
    extractPureBarrio(property.addressNeighborhood) ||
    extractPureBarrio((property as any).address_neighborhood) ||
    "";
  let reqBarrioHard = extractPureBarrio(requirement.zonaDeseada) ||
    extractPureBarrio((requirement as any).neighborhood) ||
    extractPureBarrio(requirement.addressNeighborhood) ||
    extractPureBarrio((requirement as any).address_neighborhood) ||
    "";
  if (!propBarrioHard && fbProp.zone) {
    const pure = extractPureBarrio(fbProp.zone);
    if (pure) propBarrioHard = pure;
  }
  if (!reqBarrioHard && fbReq.zone) {
    const pure = extractPureBarrio(fbReq.zone);
    if (pure) reqBarrioHard = pure;
  }
  if (!propBarrioHard) {
    const pBarrios = precomputedPropBarrios || extractAllBarriosFromText((property as any).rawText || (property as any).description || property.name || "");
    if (pBarrios[0]) {
      const pure = extractPureBarrio(pBarrios[0]);
      if (pure) propBarrioHard = pure;
    }
  }
  if (!reqBarrioHard) {
    const rBarrios = precomputedReqBarrios || extractAllBarriosFromText((requirement as any).rawText || (requirement as any).description || requirement.name || "");
    if (rBarrios[0]) {
      const pure = extractPureBarrio(rBarrios[0]);
      if (pure) reqBarrioHard = pure;
    }
  }
  if (isNA(propBarrioHard) || isCityOrGenericZone(propBarrioHard)) {
    blockers.push("⛔ Inmueble Incompleto: Barrio/Vereda no especificado o contiene nombre de ciudad (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (isNA(reqBarrioHard) || isCityOrGenericZone(reqBarrioHard)) {
    blockers.push("⛔ Requerimiento Incompleto: Barrio/Vereda deseado no especificado o contiene nombre de ciudad (N/E). No puede participar en Matches.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO / EVALUACIÓN DE CONDOMINIO, CONJUNTO O EDIFICIO (v32.57) ──
  const reqComplex = extractBuildingOrComplex(requirement.rawText, requirement.name);
  const propComplex = extractBuildingOrComplex((property as any).rawText || (property as any).description, property.name);

  if (reqComplex && propComplex) {
    const normR = reqComplex.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    const normP = propComplex.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    if (normR !== normP && !normR.includes(normP) && !normP.includes(normR)) {
      blockers.push(`⛔ Incompatibilidad de Edificio/Condominio (Tolerancia Cero): La demanda exige '${reqComplex}' y la oferta es en '${propComplex}'. Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else {
      positives.push(`Condominio/Edificio idéntico: ${reqComplex} — Coincidencia 100%`);
    }
  } else if (reqComplex && !propComplex) {
    blockers.push(`⛔ Exigencia de Edificio/Condominio (Guillotina Casilla 4): La demanda exige '${reqComplex}' y la oferta no acredita pertenecer a ese conjunto/edificio. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  } else if (!reqComplex && propComplex) {
    positives.push(`Plus Ofertado: Edificio/Condominio ${propComplex}`);
  }

  // ── FILTRO DURO 0A-BIS: DEMANDA CIEGA / SIN PARÁMETROS FÍSICOS O FINANCIEROS (Doctrinal v27.2) ──
  const reqRawCheckText = (requirement.rawText || requirement.name || "").toLowerCase();
  const hasBudgetSpec = (requirement.presupuestoMax != null && parseFloat(String(requirement.presupuestoMax)) > 0) ||
    /(?:ppto|presupuesto|hasta|valor|canon)\s*:?\s*\$?([\d.]+)/i.test(reqRawCheckText) ||
    /\$?\s*([\d.]+)\s*(?:millones|millon|mll|mlls|mm|m)\b/i.test(reqRawCheckText) ||
    /(?:abierto|sin\s*limite|ilimitado|negociable\s*sin\s*tope)/i.test(reqRawCheckText);

  const hasAreaSpec = (requirement.areaMin != null && parseFloat(String(requirement.areaMin)) > 0) ||
    /(?:m2|mts|m²|metros)/i.test(reqRawCheckText);

  const hasBedroomsSpec = (requirement.habitacionesMin != null && parseInt(String(requirement.habitacionesMin), 10) > 0) ||
    /(?:hab|habitacion|habitaciones|alcoba|alcobas|dormitorio|cuarto)/i.test(reqRawCheckText);

  if (!hasBudgetSpec && !hasAreaSpec && !hasBedroomsSpec) {
    blockers.push("⛔ Demanda con Datos Insuficientes: El requerimiento no especifica Presupuesto, Área ni Habitaciones para contrastar. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 0A-TER: INCOMPATIBILIDAD DE ESTADO DE CONSERVACIÓN (Doctrinal v27.2 / v31.4) ──
  const propRawCheckText = (property.rawText || property.description || property.name || "").toLowerCase();
  const isReqParaRemodelar = /\b(para remodelar|por remodelar|a remodelar|para reformar|a reformar|para reconstruir|destruido|precio de oportunidad|de oportunidad)\b/i.test(reqRawCheckText);
  const isPropRemodelado = /\b(remodelad[oa]|totalmente remodelad[oa]|completamente remodelad[oa]|estrenar|para estrenar|a estrenar|nuevo|sobre planos)\b/i.test(propRawCheckText);
  const isPropParaRemodelar = /\b(para remodelar|por remodelar|a remodelar|para reformar|a reformar|remodelar|para actualizar|por actualizar|a actualizar|en obra gris|en obra negra|antiguo sin remodelar)\b/i.test(propRawCheckText);
  const isReqModernoOEstrenar = /\b(moderno[s]?|moderna[s]?|contempor[aá]neo[s]?|excelentes acabados|acabados de lujo|full acabados|acabados modernos|estilo moderno|para estrenar|a estrenar|estrenar|nuevo|sobre planos|no remodelar|no para remodelar|cero remodelaci[oó]n|sin remodelar nada)\b/i.test(reqRawCheckText);

  if (isReqParaRemodelar && isPropRemodelado && !isPropParaRemodelar) {
    blockers.push("⛔ Incompatibilidad de Estado del Inmueble (Tolerancia Cero 0%): Requerimiento exige inmueble 'Para Remodelar / Precio de Oportunidad' y la oferta es un inmueble 'Ya Remodelado / A Estrenar'. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  if (isReqModernoOEstrenar && isPropParaRemodelar && !isPropRemodelado) {
    blockers.push("⛔ Incompatibilidad de Estado del Inmueble (Tolerancia Cero 0% Doctrinal v31.4): El requerimiento exige expresamente inmueble 'Moderno / A Estrenar / Excelentes Acabados' y la oferta es 'Para Remodelar / Por Actualizar'. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── CAMPO 4: Localidad / Comuna — BLOQUEADOR DURO MULTI-LOCALIDAD (Doctrinal v22.1 / v34.93) ──
  // Si un requerimiento solicita barrios que abarcan varias localidades (ej. Mazurén/Colina=Suba y Cedritos=Usaquén),
  // se aceptan TODAS las localidades válidas derivadas de los barrios buscados ("Suba / Usaquén").
  // Si la oferta tiene localidad conocida y NO coincide con ninguna de las localidades buscadas -> 0% ABSOLUTO.
  const propBarrioForLoc =
    extractPureBarrio(property.addressNeighborhood) ||
    extractPureBarrio(property.zone) ||
    "";
  const propRawForLoc = (property as any).rawText || (property as any).description || property.name || "";
  const propCityHintForLoc = property.addressCity || property.city || "";
  const propLocalidadCol = property.addressLocality || (property as any).locality || "";
  const propLocFromBarrio = propBarrioForLoc
    ? deducirLocalidadesDesdeTexto(propBarrioForLoc, "", undefined, propCityHintForLoc)
    : [];
  const propLocFromRaw = propLocFromBarrio.length === 0 && isNA(propLocalidadCol)
    ? deducirLocalidadesDesdeTexto("", propRawForLoc, undefined, propCityHintForLoc).slice(0, 1)
    : [];
  const propLocalitiesResolved =
    propLocFromBarrio.length > 0
      ? [propLocFromBarrio[0]]
      : !isNA(propLocalidadCol)
        ? parseLocalitiesList(propLocalidadCol)
        : propLocFromRaw;

  const reqBarrioForLoc = requirement.zonaDeseada || requirement.addressNeighborhood || "";
  const reqRawForLoc = (requirement as any).rawText || requirement.name || "";
  const reqCityHintForLoc = requirement.addressCity || requirement.ciudadDeseada || requirement.city || "";
  const reqLocalidadCol = requirement.addressLocality || (requirement as any).localidadDeseada || "";
  const reqLocFromText = deducirLocalidadesDesdeTexto(reqBarrioForLoc, reqRawForLoc, undefined, reqCityHintForLoc);
  const reqLocalitiesResolved =
    reqLocFromText.length > 0
      ? reqLocFromText
      : !isNA(reqLocalidadCol)
        ? parseLocalitiesList(reqLocalidadCol)
        : [];

  if (propLocalitiesResolved.length > 0 && reqLocalitiesResolved.length > 0) {
    const normPropLocs = propLocalitiesResolved.map(normalizarTextoGeografico);
    const normReqLocs = reqLocalitiesResolved.map(normalizarTextoGeografico);
    const hasLocalityMatch = normPropLocs.some(pl =>
      normReqLocs.some(rl => pl === rl || pl.includes(rl) || rl.includes(pl))
    );
    if (!hasLocalityMatch) {
      blockers.push(
        `⛔ Localidad/Comuna Incompatible: buscada "${reqLocalitiesResolved.join(" / ")}", ofrecida "${propLocalitiesResolved[0]}". MATCH IMPOSIBLE.`
      );
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  // ── RESUMEN: 5 DATOS EN DURO VALIDADOS (v22.1) ──
  // ✅ 1. Tipo de Inmueble — obligatorio y compatible
  // ✅ 2. Tipo de Negocio  — obligatorio y compatible
  // ✅ 3. Barrio/Vereda    — obligatorio, exacto, sin sub-calificadores conflictivos
  // ✅ 4. Localidad/Comuna — obligatorio cuando disponible, exacta
  // ✅ 5. Ciudad/Municipio — obligatorio y compatible (se valida abajo)


  // ── REGLA DOCTRINAL DE COTEJO COMPLETO 100% VERDE/AMARILLO (CERO GRISES, CERO ROJOS) ──
  // Para que un match sea elegible, la demanda Y la oferta DEBEN tener especificadas las 8 características clave:
  // [Tipo de inmueble, Tipo de negocio, Ubicación/Barrio, Presupuesto, Área total, Habitaciones, Baños, Parqueaderos].
  // Si cualquiera de estos datos queda en Gris (Dato Pendiente / N/E) o Rojo (Fallido), el match se DESCALIFICA al 0%.

  const reqRawString = (requirement.rawText || requirement.name || "").trim();
  const reqTextLow = reqRawString.toLowerCase();
  const propRawString = (property.rawText || property.description || property.name || "").trim();
  const propTextLow = propRawString.toLowerCase();

  const SECTORES_BOGOTA_SABANA = [
    "cedritos", "usaquen", "usaquén", "chico", "chicó", "chapinero", "suba", "engativa", "engativá",
    "teusaquillo", "kennedy", "fontibon", "fontibón", "salitre", "rosales", "colina", "niza", "cabrera",
    "nogal", "recreo", "castellana", "patricio", "barbara", "bárbara", "belmira", "suiza", "navarra", "floresta",
    "granada", "santa barbara", "santa bárbara", "chico reservado", "chico norte", "rincon del chico",
    "rincón del chicó", "pasadena", "batan", "batán", "la carolina", "alambra", "mazuren", "mazurén", "calleja",
    "virrey", "el retiro", "antiguo country", "los rosales", "chia", "chía", "cajica", "cajicá", "cota", "sopó",
    "bosa", "ciudad bolivar", "ciudad bolivár", "tunjuelito", "rafael uribe", "san cristobal", "san cristóbal",
    "usme", "puente aranda", "antonio narino", "antonio nariño", "los martires", "los mártires", "santa fe",
    "la candelaria", "modelia", "hayuelos", "tintal", "castilla", "restrepo", "venecia", "macarena", "soledad",
    "poblado", "laureles", "envigado", "sabaneta", "belen", "belén", "pance", "ciudad jardin", "ciudad jardín",
    "bocagrande", "castillogrande", "cabecera", "cañaveral", "canaveral", "ruitoque", "alto prado", "riomar"
  ];

  // 1. Ubicación / Barrio / Vereda
  const reqZoneRawClean = (requirement.zonaDeseada || requirement.addressNeighborhood || "").trim().toLowerCase();
  const hasColZone = reqZoneRawClean !== "" && !isCityOrGenericZone(reqZoneRawClean);
  const hasTextZone = SECTORES_BOGOTA_SABANA.some(sector => reqTextLow.includes(sector)) || /zona|sector|barrio|vereda|corregimiento|localidad|comuna|calle|cra|carrera/i.test(reqTextLow);
  const hasSpecificReqZone = hasColZone || hasTextZone;

  // 2. Presupuesto Máximo Demanda (extracción desde columna o rawText)
  let budgetMaxCheck = parseFloat(String(requirement.presupuestoMax || "0"));
  if (budgetMaxCheck <= 0) {
    const mP = reqTextLow.match(/(?:ppto|presupuesto|busco|hasta|canon|valor)\s*:?\s*\$?([\d.]+)\s*(millones|millón|mll|mlls|mm|m|M)?/i)
      || reqTextLow.match(/\$?\s*([\d.]+)\s*(millones|millón|mll|mlls|mm|m|M)\b/i)
      || reqTextLow.replace(/['´`’‘\u00B4\u2019\u2018]/g, ".").match(/(?:\$|(?<=\s|^))(\d{1,4}(?:\.\d{3}){2,3})(?=\s|$|[.,;:!])/);
    if (mP) {
      let valR = parseFloat(mP[1].replace(/\./g, ""));
      if (!isNaN(valR)) {
        if (valR < 1000) valR *= 1000000;
        budgetMaxCheck = valR;
      }
    }
  }
  const isReqOpenBudget = /(?:ppto|presupuesto|canon|precio|valor)\s*(?:es\s*)?:?\s*(?:abierto|sin\s*l[ií]mite|ilimitado|negociable\s*sin\s*tope)\b/i.test(reqTextLow);
  const hasReqBudget = budgetMaxCheck > 0 || isReqOpenBudget;

  if (isReqOpenBudget) {
    positives.push("💰 Presupuesto Abierto en la Demanda: 100% de Cumplimiento Financiero / Sin Restricción de Presupuesto.");
  }

  // 3. Área Total Demanda (soporta m², hectáreas y fanegadas hasta 5.000 ha)
  let reqAreaCheck = parseFloat(String(requirement.areaMin || requirement.areaMinimaM2 || "0"));
  if (reqAreaCheck <= 0) {
    const parsedReqA = parseArea(reqRawString);
    if (parsedReqA && parsedReqA > 0) {
      reqAreaCheck = parsedReqA;
    } else {
      const mRA = reqTextLow.match(/(?:mínimo|min|de|área)?\s*([\d.,]+)\s*(?:m2|mts|m²|metros)/i);
      if (mRA) {
        let valRA = parseFloat(mRA[1].replace(/\./g, "").replace(",", "."));
        if (!isNaN(valRA) && valRA > 10 && valRA < 50_000_000) reqAreaCheck = valRA;
      }
    }
  }
  const hasReqArea = reqAreaCheck > 0;
  const reqAreaFlexible = !hasReqArea && /(?<!\p{L})(?:[aá]rea|metraje)\s+(?:flexible|sin\s+m[ií]nimo|indiferente)\b/iu.test(reqTextLow);

  // 4. Habitaciones Demanda
  let reqBedsCheck = requirement.habitacionesMin ? Number(requirement.habitacionesMin) : 0;
  if (reqBedsCheck <= 0) {
    const mB = reqTextLow.match(/(\d+(?:\s*-\s*\d+)?)\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio|cuarto|cuartos|hb)/i);
    if (mB) reqBedsCheck = parseInt(mB[1].split("-")[0].trim(), 10);
  }
  const hasReqBedrooms = reqBedsCheck > 0;

  // 5. Baños Demanda
  let reqBathsCheck = requirement.banosMin ? Number(requirement.banosMin) : 0;
  if (reqBathsCheck <= 0) {
    const mW = reqTextLow.match(/(\d+(?:\.\d+)?)\s*(?:o\s*más\s*)?(?:wc|baño|baños|bñ)/i) || reqTextLow.match(/(\d+)\s*hab\s*con\s*baño/i);
    if (mW) reqBathsCheck = parseFloat(mW[1]);
  }
  const reqWantsBathroomPerBedroom = hasBathroomPerBedroom(reqRawString);
  if (reqWantsBathroomPerBedroom) reqBathsCheck = Math.max(reqBathsCheck, reqBedsCheck);
  const hasReqBathrooms = reqBathsCheck > 0;

  // 6. Parqueaderos Demanda
  let reqGaragesCheck = requirement.parqueaderosMin ? Number(requirement.parqueaderosMin) : 0;
  if (reqGaragesCheck <= 0) {
    const mG = reqTextLow.match(/(?:parqueadero|parqueaderos|garaje|garajes|ptero|g\.)\s*\.?\s*(\d+)/i)
      || reqTextLow.match(/(\d+)\s*(?:parqueadero|parqueaderos|garaje|garajes|ptero|g\.|individuales)/i)
      || /garajes|parqueaderos/i.test(reqTextLow);
    if (mG && mG[1]) reqGaragesCheck = parseInt(mG[1], 10);
    else if (/garajes|parqueaderos/i.test(reqTextLow)) reqGaragesCheck = 1;
  }
  const hasReqGarages = reqGaragesCheck > 0;
  const hasReqAdmin = (requirement.adminFeeMax != null && Number(requirement.adminFeeMax) > 0) || /admon|administracion|administración/i.test(reqTextLow);

  // 7 & 8. Tipo de Inmueble y Negocio Demanda
  const hasReqType = !!(requirement.tipoInmuebleDeseado || requirement.propertyType) || /apto|apartamento|casa|oficina|consultorio|lote|terreno|bodega|local|finca|apartaestudio|loft|edificio|hotel|cabaña|cabana|villa/i.test(reqTextLow);
  const hasReqBizType = !!(requirement.tipoNegocioDeseado || requirement.transactionType) || /venta|vendo|compro|compra|arriendo|alquilo|renta/i.test(reqTextLow);

  // VERIFICACIÓN DATOS OBLIGATORIOS OFERTA
  let propPriceCheck = parseFloat(String(property.price || "0"));
  if (propPriceCheck <= 0 && property.rentPrice) propPriceCheck = parseFloat(String(property.rentPrice));
  if (propPriceCheck <= 0) {
    const mPP = propTextLow.match(/(?:venta|precio|valor|canon|arriendo)\s*:?\s*\$?([\d.,]+)\s*(millones|millón|m|M)?/i);
    if (mPP) {
      let valP = parseFloat(mPP[1].replace(/\./g, "").replace(/,/g, ""));
      if (!isNaN(valP) && valP > 1000) propPriceCheck = valP;
    }
  }

  let propAreaCheck = parseFloat(String(property.areaTotal || property.areaPrivate || "0"));
  if (propAreaCheck <= 0) {
    const parsedPropA = parseArea(propRawString);
    if (parsedPropA && parsedPropA > 0) {
      propAreaCheck = parsedPropA;
    } else {
      const mPA = propTextLow.match(/área\s*:?\s*([\d.,]+)/i) || propTextLow.match(/([\d.,]+)\s*(?:m2|mts|m²|metros)/i);
      if (mPA) {
        let valA = parseFloat(mPA[1].replace(/\./g, "").replace(",", "."));
        if (!isNaN(valA) && valA > 10 && valA < 50_000_000) propAreaCheck = valA;
      }
    }
  }

  let propBedsCheck = property.bedrooms ? Number(property.bedrooms) : 0;
  if (propBedsCheck <= 0) {
    const mPB = propTextLow.match(/(\d+)\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio)/i);
    if (mPB) propBedsCheck = parseInt(mPB[1], 10);
  }

  let propBathsCheck = property.bathrooms ? Number(property.bathrooms) : 0;
  if (propBathsCheck <= 0) {
    const mPBa = propTextLow.match(/(\d+)\s*(?:wc|baño|baños|bñ)/i);
    if (mPBa) propBathsCheck = parseInt(mPBa[1], 10);
  }

  let propGaragesCheck = property.garages ? Number(property.garages) : 0;
  const parkingIsConditional = hasConditionalParking(property.rawText || property.description || "");
  if (propGaragesCheck <= 0) {
    const mPG = propTextLow.match(/(\d+)\s*(?:parqueo|parqueos|parqueadero|parqueaderos|garaje|garajes|ptero)/i)
      || propTextLow.match(/(?:parqueo|parqueos|parqueadero|parqueaderos|garaje|garajes|ptero)\s*:?\s*(\d+)/i);
    if (mPG) propGaragesCheck = parseInt(mPG[1], 10);
  }
  if (parkingIsConditional) propGaragesCheck = 0;

  const reqCatGroupEarly = getPropertyCategoryGroup(reqTypeHard);
  const propCatGroupEarly = getPropertyCategoryGroup(propTypeHard);

  const missingReqFields: string[] = [];
  if (!hasSpecificReqZone) missingReqFields.push("Ubicación / Barrio");
  if (!hasReqBudget) missingReqFields.push("Presupuesto Máx.");
  if (!hasReqArea && !reqAreaFlexible) missingReqFields.push("Área Total");
  if (reqCatGroupEarly === "residential") {
    if (!hasReqBedrooms) missingReqFields.push("Habitaciones");
  }
  if (reqCatGroupEarly === "residential" || reqCatGroupEarly === "office_consultorio") {
    if (!hasReqBathrooms) missingReqFields.push("Baños");
  }
  if (reqCatGroupEarly === "residential" && !hasReqGarages) missingReqFields.push("Parqueaderos");
  if (!hasReqType) missingReqFields.push("Tipo de Inmueble");
  if (!hasReqBizType) missingReqFields.push("Tipo de Negocio");

  const missingPropFields: string[] = [];
  if (propPriceCheck <= 0) missingPropFields.push("Precio Oferta");
  if (propAreaCheck <= 0) missingPropFields.push("Área Oferta");
  if (propCatGroupEarly === "residential") {
    if (propBedsCheck <= 0) missingPropFields.push("Habitaciones Oferta");
  }
  if (propCatGroupEarly === "residential" || propCatGroupEarly === "office_consultorio") {
    if (propBathsCheck <= 0) missingPropFields.push("Baños Oferta");
  }
  if (propCatGroupEarly === "residential" && propGaragesCheck <= 0) missingPropFields.push("Parqueaderos Oferta");

  const isStrictCompliant = missingReqFields.length === 0 && missingPropFields.length === 0;
  const missingFieldsList = [...missingReqFields.map(f => `${f} (Demanda)`), ...missingPropFields.map(f => `${f} (Oferta)`)];

  if (!isStrictCompliant) {
    negatives.push(`Dato Pendiente por Enriquecer: Faltan especificaciones [${missingFieldsList.join(", ")}].`);
  }

  // Puntuación por Completitud de la Ficha de Demanda (Entre más completa, mayor prioridad VECY)
  let completenessBonus = 0;
  if (hasReqArea) completenessBonus += 2;
  if (hasReqBathrooms) completenessBonus += 2;
  if (hasReqGarages) completenessBonus += 2;
  if (hasReqAdmin) completenessBonus += 2;
  if (reqRawString.length > 120) completenessBonus += 2;

  if (completenessBonus >= 6) {
    positives.push(`✨ Requerimiento de Alta Fidelidad: Ficha de demanda ultra-completa con ${8 + Math.round(completenessBonus / 2)} especificaciones detalladas (+${completenessBonus}% Bono Prioridad).`);
  }

  // 0. Evitar auto-match (mismo broker)
  const propBroker = (property.idUsuarioWhatsapp || "").split('@')[0];
  const reqBroker = (requirement.idUsuarioWhatsapp || "").split('@')[0];
  if (propBroker && reqBroker && propBroker === reqBroker) {
    blockers.push("Auto-match: el inmueble y el requerimiento pertenecen al mismo asesor.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 1: Tipo de Negocio (arriendo vs venta NUNCA coinciden) ──
  let reqBiz = (requirement.tipoNegocioDeseado || requirement.transactionType || "").toLowerCase();
  let propBiz = (property.transactionType || "").toLowerCase();
  if (fbProp.transactionType) propBiz = fbProp.transactionType.toLowerCase();
  if (fbReq.transactionType) reqBiz = fbReq.transactionType.toLowerCase();
  const propAccepted: string[] = Array.isArray(property.acceptedTransactionTypes)
    ? (property.acceptedTransactionTypes as string[]).map((t: string) => t.toLowerCase())
    : [];

  const transactionCompatible = checkTransactionCompatibility(reqBiz, propBiz, propAccepted);
  if (!transactionCompatible) {
    blockers.push(`Incompatibilidad de negocio: buscado '${reqBiz}', ofrecido '${propBiz}'`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  positives.push(`Tipo de negocio compatible: req='${reqBiz}' ↔ prop='${propBiz}'`);

  // ── FILTRO DURO 1.5: Inmueble Vendido Ocupado/Rentando (Solo Inversionista) vs Comprador con Crédito/Habitar ──
  const propTextCleanLow = (property.rawText || property.description || property.name || "").toLowerCase();
  const reqTextCleanLow = (requirement.rawText || requirement.name || "").toLowerCase();
  const isPropInvestorOnly = /\b(?:para inversionista|inversionistas|arrendado|rentando actualmente|con contrato vigente)\b/i.test(propTextCleanLow) && !/\b(?:desocupado|entrega inmediata|libre|para habitar)\b/i.test(propTextCleanLow);
  const isReqCreditOrHabitar = /\b(?:cr[eé]dito|crédito bancolombia|crédito davivienda|crédito hipotecario|para habitar|para vivir|entrega inmediata)\b/i.test(reqTextCleanLow);
  if (isPropInvestorOnly && isReqCreditOrHabitar) {
    blockers.push("Incompatibilidad de Condición: Oferta se vende ocupada/rentando (Solo para Inversionista) vs Demanda busca predio con crédito/entrega para habitar.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 2: Ciudad (Cobertura Nacional Real — cero secuestro a Bogotá por campos vacíos) ──
  const CIUDADES_CO = [
    "bogota", "medellin", "cali", "barranquilla", "cartagena",
    "bucaramanga", "pereira", "manizales", "cucuta", "ibague", "santa marta",
    "villavicencio", "pasto", "monteria", "valledupar", "sincelejo", "armenia",
    "popayan", "neiva", "tunja", "yopal", "riohacha", "florencia", "quibdo",
    "chia", "zipaquira", "cajica", "cota", "sopo", "la calera", "tabio", "tenjo",
    "funza", "mosquera", "madrid", "facatativa", "soacha", "fusagasuga", "girardot",
    "melgar", "anapoima", "villeta", "envigado", "bello", "sabaneta", "itagui",
    "la estrella", "copacabana", "rionegro", "la ceja", "el retiro", "guarne",
    "floridablanca", "giron", "piedecuesta", "barrancabermeja", "san gil", "barichara",
    "jamundi", "yumbo", "palmira", "tulua", "buga", "cartago", "buenaventura",
    "soledad", "puerto colombia", "malambo", "turbaco", "dosquebradas", "santa rosa de cabal",
    "villamaria", "duitama", "sogamoso", "paipa", "villa de leyva", "acacias", "aguachica"
  ];

  const resolveCityField = (raw1: string, raw2: string, rawTextHint?: string): string => {
    const n1 = normalizarTextoGeografico(raw1 || "");
    const n2 = normalizarTextoGeografico(raw2 || "");

    const SECTORES_BOGOTA = [
      "cedritos", "usaquen", "chico", "chapinero", "suba", "engativa",
      "teusaquillo", "kennedy", "fontibon", "bosa", "salitre", "rosales",
      "colina", "niza", "cabrera", "nogal", "recreo", "castellana",
      "patricio", "barbara", "belmira", "suiza", "navarra", "floresta",
      "colsubsidio", "santa barbara", "chico reservado", "chico norte", "rincon del chico",
      "puente aranda", "antonio narino", "rafael uribe", "ciudad bolivar", "tunjuelito",
      "usme", "san cristobal", "los martires", "la candelaria", "santa fe", "modelia", "hayuelos"
    ];

    const isExplicitBogotaOrSector = (val: string) => {
      if (!val) return false;
      return val === "bogota" || val === "bogota d c" || val === "bogota dc" || val === "distrito capital" || SECTORES_BOGOTA.some(sector => val.includes(sector));
    };

    const matchNational = (val: string): string | null => {
      if (!val) return null;
      if (isExplicitBogotaOrSector(val)) return "bogota";
      const foundCo = CIUDADES_CO.find(c => c !== "bogota" && (val === c || val.includes(c)));
      if (foundCo) return foundCo;
      const lugar = buscarLugarColombia(val);
      if (lugar && lugar.nombreCanonico) {
        return normalizarTextoGeografico(lugar.nombreCanonico);
      }
      return null;
    };

    // Prioridad 1: campo principal explícito (ciudadDeseada / addressCity)
    const c1 = matchNational(n1);
    if (c1) return c1;
    // Prioridad 2: campo secundario explícito (city)
    const c2 = matchNational(n2);
    if (c2) return c2;
    // Prioridad 3: valores no vacíos aunque no estén en catálogo corto
    if (n1) return n1;
    if (n2) return n2;
    // Prioridad 4: inferir del rawText solo si ambos campos de ciudad están vacíos
    if (rawTextHint) {
      const cHint = matchNational(normalizarTextoGeografico(rawTextHint));
      if (cHint) return cHint;
      if (/\b(?:vereda|vda|corregimiento|corr|caserio|caserío)\b/i.test(rawTextHint)) {
        const vHint = findVeredaInText(rawTextHint);
        if (vHint?.municipio) {
          return normalizarTextoGeografico(normalizeCanonicalCity(vHint.municipio));
        }
      }
    }
    return "bogota";
  };

  const reqCity = resolveCityField(
    requirement.ciudadDeseada || requirement.addressCity || "",
    requirement.city || "",
    `${requirement.zonaDeseada || ""} ${requirement.rawText || requirement.name || ""}`
  );
  const propCity = resolveCityField(
    property.addressCity || "",
    property.city || "",
    `${property.zone || ""} ${property.rawText || property.name || ""}`
  );

  const reqCityNorm = normalizarTextoGeografico(reqCity);
  const propCityNorm = normalizarTextoGeografico(propCity);

  const propBarriosInText = precomputedPropBarrios || extractAllBarriosFromText((property as any).rawText || (property as any).description || property.name || "");
  const reqBarriosInText = precomputedReqBarrios || extractAllBarriosFromText((requirement as any).rawText || (requirement as any).description || requirement.name || "");

  const rawPropBarrio = (propBarriosInText[0] && !isCityOrGenericZone(propBarriosInText[0]))
    ? (extractPureBarrio(propBarriosInText[0]) || propBarriosInText[0])
    : (extractPureBarrio(property.zone) || extractPureBarrio((property as any).neighborhood) || extractPureBarrio(property.addressNeighborhood) || "");
  const rawReqBarriosList = (reqBarriosInText.length > 0 && !isCityOrGenericZone(reqBarriosInText[0]))
    ? reqBarriosInText.map(b => extractPureBarrio(b) || b).filter(b => !isCityOrGenericZone(b))
    : ([extractPureBarrio(requirement.zonaDeseada), extractPureBarrio((requirement as any).neighborhood), extractPureBarrio(requirement.addressNeighborhood)].filter(Boolean) as string[]);

  const reqLocality = requirement.addressLocality || requirement.localidadDeseada || "";
  const propLocality = property.addressLocality || property.locality || "";

  let geoValidation = { matches: false, score: 0 };
  const barriosToTest = rawReqBarriosList.length > 0 ? rawReqBarriosList : [""];
  for (const rBarrio of barriosToTest) {
    const res = matchesGeography(
      rBarrio,
      rawPropBarrio,
      reqLocality,
      propLocality,
      reqCity,
      propCity,
      (requirement as any).rawText || requirement.name || "",
      (property as any).rawText || (property as any).description || property.name || ""
    );
    if (res.matches) {
      geoValidation = res;
      break;
    }
  }

  if (!geoValidation.matches) {
    blockers.push(`⛔ Geografía Incompatible: Requerimiento="${rawReqBarriosList.join(', ') || reqCity}" ≠ Oferta="${rawPropBarrio || propCity}". MATCH IMPOSIBLE (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  positives.push(`Geografía compatible: ${rawPropBarrio || propCity} (${geoValidation.score} pts)`);




  function isPhoneNumberNotPrice(val: number | string | null | undefined, rawText?: string): boolean {
    if (val === undefined || val === null || val === "" || val === 0 || val === "0") return false;
    const numStr = String(val).replace(/\D/g, "");

    // Si termina en 5 o más ceros (ej: 3.500.000.000, 3.000.000.000, 3.200.000.000), es un PRECIO o PRESUPUESTO en miles de millones, NUNCA un teléfono
    if (/000000$/.test(numStr) || /00000$/.test(numStr)) {
      return false;
    }

    if (numStr.length === 10 && numStr.startsWith("3")) {
      if (rawText && /(?:\$|precio|valor|ppto|presupuesto|canon|hasta|venta)\s*3\d{9}/i.test(rawText)) return false;
      return true;
    }
    if (numStr.length === 12 && numStr.startsWith("573")) {
      if (rawText && /(?:\$|precio|valor|ppto|presupuesto|canon|hasta|venta)\s*573\d{9}/i.test(rawText)) return false;
      return true;
    }
    if (rawText) {
      const rawLower = rawText.toLowerCase();
      if (rawLower.includes(numStr) && numStr.length >= 8) {
        if (/wa|whatsapp|cel|celular|tel|telefono|teléfono|contacto|llamar/i.test(rawLower)) return true;
      }
    }
    return false;
  }

  let price = parseFloat(String(property.price || "0"));
  let budgetMax = parseFloat(String(requirement.presupuestoMax || "0"));
  const budgetMin = parseFloat(String(requirement.presupuestoMin || "0"));

  if (isPhoneNumberNotPrice(price, property.rawText)) price = 0;
  if (isPhoneNumberNotPrice(budgetMax, requirement.rawText)) budgetMax = 0;

  // ── SANIDAD PREDIAL DE PRECIOS EN EL MOTOR v20.0 / v25.4 / v31.3 / v34.91 ──────────────────────
  const isIndividualParkingEarly = getParkingPropertyType(property.propertyType) === "parking"
    || getParkingPropertyType(requirement.tipoInmuebleDeseado || requirement.propertyType) === "parking";
  const minValidSalePrice = isIndividualParkingEarly ? 5_000_000 : 30_000_000;
  const isSaleMatch = (property.transactionType || "").toLowerCase().includes("venta") || !(property.transactionType || "").toLowerCase().includes("arriendo");
  if (isSaleMatch) {
    if (price <= 0 || price < minValidSalePrice) {
      if (fbProp.price >= minValidSalePrice) {
        price = fbProp.price;
        if ((!property.adminFee || parseFloat(String(property.adminFee)) <= 0) && fbProp.adminFee > 0) {
          (property as any).adminFee = fbProp.adminFee;
        }
      } else {
        price = 0; // En venta, valores menores al umbral comercial son cuotas de administración o residuos, NUNCA precio de venta
      }
    } else if (price > 0 && price < minValidSalePrice) {
      price = 0;
    }
  }

  // Sanidad Predial de Precios y Presupuestos:
  let isReqRent = (requirement.tipoNegocioDeseado || requirement.transactionType || "").toLowerCase().includes("arriendo");

  let reqAreaMin = parseFloat(String(requirement.areaMin || requirement.areaMinimaM2 || "0"));
  if (reqAreaMin <= 0 && requirement.rawText) {
    const parsedReqAreaFallback = parseArea(requirement.rawText);
    if (parsedReqAreaFallback && parsedReqAreaFallback > 0) reqAreaMin = parsedReqAreaFallback;
  }
  let reqAreaMax = 0;
  let pBedrooms = property.bedrooms != null ? Number(property.bedrooms) : -1;
  let reqBedrooms = requirement.habitacionesMin != null ? Number(requirement.habitacionesMin) : -1;
  let reqBedroomsMax = requirement.habitacionesMax != null ? Number(requirement.habitacionesMax) : -1;
  let pBathrooms = property.bathrooms != null ? Number(property.bathrooms) : -1;
  let reqBathrooms = requirement.banosMin != null ? Number(requirement.banosMin) : -1;
  let pGarages = property.garages != null ? Number(property.garages) : -1;
  let reqGarages = requirement.parqueaderosMin != null ? Number(requirement.parqueaderosMin) : -1;

  if (fbReq.presupuestoMax || fbReq.areaMin || fbReq.areaMax || fbReq.bedroomsMin || fbReq.bathrooms || fbReq.garages) {
    if (budgetMax <= 0 || (isReqRent && budgetMax > 50_000_000) || (!isReqRent && budgetMax < 100_000_000)) {
      if (fbReq.presupuestoMax >= 300_000) {
        budgetMax = fbReq.presupuestoMax;
      }
    }
    if (reqAreaMin <= 0 && fbReq.areaMin) {
      reqAreaMin = fbReq.areaMin;
    }
    if (fbReq.areaMax) {
      reqAreaMax = fbReq.areaMax;
    }
    if (reqBedrooms <= 0 && fbReq.bedroomsMin) {
      reqBedrooms = fbReq.bedroomsMin;
    }
    if (reqBedroomsMax <= 0 && fbReq.bedroomsMax) {
      reqBedroomsMax = fbReq.bedroomsMax;
    }
    if (reqBathrooms <= 0 && fbReq.bathrooms) {
      reqBathrooms = fbReq.bathrooms;
    }
    if (reqGarages <= 0 && fbReq.garages) {
      reqGarages = fbReq.garages;
    }
  }

  let propArea = parseFloat(String(property.areaTotal || property.area || "0"));
  if (propArea <= 0 && (property.rawText || property.description)) {
    const parsedPropAreaFallback = parseArea(property.rawText || property.description);
    if (parsedPropAreaFallback && parsedPropAreaFallback > 0) propArea = parsedPropAreaFallback;
  }
  if (fbProp.price || fbProp.area || fbProp.bedrooms || fbProp.bathrooms || fbProp.garages) {
    if (price <= 0 && fbProp.price) price = fbProp.price;
    if (propArea <= 0 && fbProp.area) propArea = fbProp.area;
    if (pBedrooms <= 0 && fbProp.bedrooms) pBedrooms = fbProp.bedrooms;
    if (pBathrooms <= 0 && fbProp.bathrooms) pBathrooms = fbProp.bathrooms;
    if (pGarages <= 0 && fbProp.garages) pGarages = fbProp.garages;
  }
  if (parkingIsConditional) pGarages = -1;

  // 🛡️ DOCTRINA v32.57: Fidelidad absoluta al texto original de la oferta para alcobas
  const propTextToCheck = (property as any).rawText || (property as any).description || "";
  if (propTextToCheck) {
    const explicitBedMatchP = propTextToCheck.match(/(?:^|[\n\r\-•*#\s])(\d{1,2})\s*(?:alcobas?|hab(?:s|itaciones|itaci[oó]n)?|dormitorios?|cuartos?)\b/i);
    if (explicitBedMatchP) {
      const parsedExplicit = parseInt(explicitBedMatchP[1], 10);
      if (parsedExplicit > 0) pBedrooms = parsedExplicit;
    }
  }

  const pAdminFee = property.adminFee != null ? parseFloat(String(property.adminFee)) : -1;
  const reqAdminMax = requirement.adminFeeMax != null ? parseFloat(String(requirement.adminFeeMax)) : -1;

  const pEstrato = property.stratum != null && !isNaN(Number(property.stratum)) && Number(property.stratum) > 0 ? Number(property.stratum) :
    property.estrato != null && !isNaN(Number(property.estrato)) && Number(property.estrato) > 0 ? Number(property.estrato) : -1;

  let reqEstratoList: number[] = [];
  if (Array.isArray(requirement.estratoDeseado)) {
    reqEstratoList = requirement.estratoDeseado.map((e: any) => Number(e)).filter((e: number) => !isNaN(e) && e >= 1 && e <= 6);
  } else if (typeof requirement.estratoDeseado === "string") {
    try {
      const parsed = JSON.parse(requirement.estratoDeseado);
      if (Array.isArray(parsed)) {
        reqEstratoList = parsed.map((e: any) => Number(e)).filter((e: number) => !isNaN(e) && e >= 1 && e <= 6);
      } else if (!isNaN(Number(parsed)) && Number(parsed) >= 1 && Number(parsed) <= 6) {
        reqEstratoList = [Number(parsed)];
      }
    } catch {
      const m = requirement.estratoDeseado.match(/\d+/g);
      if (m) {
        reqEstratoList = m.map((e: string) => Number(e)).filter((e: number) => e >= 1 && e <= 6);
      }
    }
  } else if (typeof requirement.estratoDeseado === "number" && requirement.estratoDeseado >= 1 && requirement.estratoDeseado <= 6) {
    reqEstratoList = [requirement.estratoDeseado];
  }

  // Fallback a texto si estratoDeseado está vacío pero el texto del requerimiento exigió estrato
  if (reqEstratoList.length === 0 && requirement.rawText) {
    const rawReqStratum = requirement.rawText.match(/(?:estrato|estr\.?|e\s*[1-6]\b)\s*:?\s*([1-6]|uno|dos|tres|cuatro|cinco|seis)\b/i);
    if (rawReqStratum) {
      const sMap: Record<string, number> = { "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6 };
      const parsedVal = sMap[rawReqStratum[1].toLowerCase()] || Number(rawReqStratum[1]);
      if (parsedVal >= 1 && parsedVal <= 6) {
        reqEstratoList.push(parsedVal);
      }
    }
  }
  const reqEstrato = reqEstratoList.length > 0 ? reqEstratoList[0] : -1;

  const reqType = (requirement.tipoInmuebleDeseado || requirement.propertyType || "").toLowerCase().trim();
  const propType = (property.propertyType || "").toLowerCase().trim();

  let reqZone = normalizarTextoGeografico(requirement.zonaDeseada || requirement.addressNeighborhood || "");
  let propZone = normalizarTextoGeografico(property.zone || property.addressNeighborhood || "");

  if ((!reqZone || reqZone === "bogota" || reqZone === "n/e" || reqZone === "na") && fbReq.zone) {
    reqZone = normalizarTextoGeografico(fbReq.zone);
  }
  if ((!propZone || propZone === "bogota" || propZone === "n/e" || propZone === "na") && fbProp.zone) {
    propZone = normalizarTextoGeografico(fbProp.zone);
  }

  // ── FILTRO DURO 0: Inmueble/Requerimiento Vacío o Sin Contenido Legible (Tolerancia Cero) ──
  const propTextClean = (property.rawText || property.description || property.name || "").trim();
  const reqTextClean = (requirement.rawText || requirement.name || "").trim();

  if (propTextClean.length < 8 || reqTextClean.length < 8) {
    blockers.push("Publicación vacía o sin contenido textual legible en una de las partes. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  const reqCatGroup = getPropertyCategoryGroup(reqType || reqTypeHard);
  const propCatGroup = getPropertyCategoryGroup(propType || propTypeHard);

  const validPropSpecsCount = (price > 0 || (property.rentPrice && parseFloat(String(property.rentPrice)) > 0) ? 1 : 0) +
    (propArea > 0 ? 1 : 0) +
    (pBedrooms > 0 ? 1 : 0) +
    (pBathrooms > 0 ? 1 : 0) +
    (pGarages > 0 ? 1 : 0) +
    (propCatGroup !== "residential" && (pEstrato > 0 || Boolean(property.addressLocality)) ? 1 : 0);

  if (validPropSpecsCount < 2) {
    blockers.push("Inmueble incompleto sin datos prediales mínimos en la oferta (menos de 2 atributos especificados). Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── REVISIÓN DE CONTACTO: Bloqueo Anti-Auto-Match (mismo asesor o inmobiliaria) + Teléfono ──
  const selfBrokerCheck = detectSameBrokerOrAgencySelfMatch(requirement, property);
  if (selfBrokerCheck.isSelfMatch) {
    blockers.push(`${selfBrokerCheck.reason || "Mismo asesor o inmobiliaria en ambas puntas"}. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  const propRealPhone = extractRealPhone(property);
  const reqRealPhone = extractRealPhone(requirement);

  if (!propRealPhone || !reqRealPhone) {
    negatives.push("Teléfono de contacto directo pendiente por verificar en una de las partes.");
  } else {
    positives.push(`Contacto verificado: +${reqRealPhone} ↔ +${propRealPhone}`);
  }

  // ── FILTRO DURO 0C: Oferta sin precio vs Demanda con Presupuesto Especificado (Tolerancia Cero 0%) ──
  const effectivePropPriceForCheck = isSaleMatch ? price : (price > 0 ? price : (property.rentPrice ? parseFloat(String(property.rentPrice)) : 0));
  if (budgetMax > 0 && effectivePropPriceForCheck <= 0) {
    blockers.push("Match inviable: La oferta NO especifica precio comercial válido (N/E) y el requerimiento exige presupuesto.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 0D: Completitud de Ficha (Adaptado a Residencial, Lotes, Oficinas, Consultorios, Bodegas, Fincas) ──
  let reqFilledCount = 0;
  if (reqType) reqFilledCount++;
  if (reqBiz) reqFilledCount++;
  if (reqZone || requirement.ciudadDeseada || requirement.addressCity) reqFilledCount++;
  if (budgetMax > 0 || isReqOpenBudget) reqFilledCount++;
  if (reqAreaMin > 0) reqFilledCount++;
  if (reqBedrooms > 0) reqFilledCount++;
  if (reqBathrooms > 0) reqFilledCount++;
  if (reqGarages > 0) reqFilledCount++;
  if (reqCatGroup !== "residential" && (requirement.addressLocality || reqEstratoList.length > 0 || reqTextClean.length >= 25)) reqFilledCount++;

  let propFilledCount = 0;
  if (propType) propFilledCount++;
  if (propBiz) propFilledCount++;
  if (propZone || property.addressCity || property.city) propFilledCount++;
  if (price > 0 || (property.rentPrice && parseFloat(String(property.rentPrice)) > 0)) propFilledCount++;
  if (propArea > 0) propFilledCount++;
  if (pBedrooms > 0) propFilledCount++;
  if (pBathrooms > 0) propFilledCount++;
  if (pGarages > 0) propFilledCount++;
  if (propCatGroup !== "residential" && (property.addressLocality || pEstrato > 0 || propTextClean.length >= 25)) propFilledCount++;

  if (reqFilledCount < 3 || propFilledCount < 3) {
    blockers.push(`Ficha poco robusta (Demanda: ${reqFilledCount}/8 especificaciones, Oferta: ${propFilledCount}/8 especificaciones). Se requieren publicaciones con datos básicos mínimos (al menos 3 especificaciones).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 0D-2: Demanda Mediocre / Escasez Crítica de Datos (Doctrina v31.106) ──
  // Si la demanda está calificada como Mediocre (< 30% de completitud o vetada por calidad),
  // carece de datos discriminantes y es inviable para match comercial automático.
  if (requirement.calificacion === 'Mediocre') {
    blockers.push("Demanda Mediocre / Escasez Crítica de Datos: El requerimiento cuenta con calificación Mediocre (< 30% de completitud). No genera match comercial (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }


  // ── FILTRO DURO 0E: Incompatibilidad Geográfica Estricta de Ciudad (ya manejado arriba en v22.1) ──
  // (bloque legado reemplazado por reqCityNorm2 para evitar conflicto de variables)
  const reqCityNorm2 = (requirement.ciudadDeseada || requirement.addressCity || requirement.city || requirement.rawText || "").toLowerCase();
  const propCityNorm2 = (property.addressCity || property.city || property.zone || property.rawText || "").toLowerCase();

  const isReqCali = /\bcali\b/i.test(reqCityNorm2);
  const isPropCali = /\bcali\b/i.test(propCityNorm2);
  const isReqBogota = /\bbogot[aá]\b/i.test(reqCityNorm2);
  const isPropBogota = /\bbogot[aá]\b/i.test(propCityNorm2);

  if ((isReqCali && isPropBogota && !isPropCali) || (isReqBogota && isPropCali && !isPropBogota)) {
    blockers.push(`Incompatibilidad geográfica de ciudad: Requerimiento en ${isReqCali ? "Cali" : "Bogotá"} vs Oferta en ${isPropCali ? "Cali" : "Bogotá"}.`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // ── FILTRO DURO 3: Tipo de Inmueble y Compatibilidad de Uso de Suelo (Tolerancia Cero v29.0) ──
  // Taxonomía completa Colombia: Ley 388/1997 + tipologías comerciales y residenciales
  const deduceFullType = (typeRaw: string, text: string): string => {
    const t = (typeRaw || "").toLowerCase().trim();
    const parkingType = getParkingPropertyType(t);
    if (parkingType) return parkingType;
    // ── Tipos exactos por BD ──
    if (t === "consultorio") return "consultorio";
    if (t === "warehouse" || t === "bodega") return "warehouse";
    if (t === "office" || t === "oficina") return "office";
    if (t === "commercial" || t === "local") return "commercial";
    if (t === "farm" || t === "finca") return "farm";
    if (t === "land" || t === "lote" || t === "terreno" || t === "predio") return "land";
    if (t === "building" || t === "edificio") return "building";
    if (t === "hotel" || t === "hostal" || t === "aparta_hotel" || t === "motel" || t === "aparta_suit") return "hotel";
    if (t === "cabin" || t === "cabaña") return "cabin";
    if (t === "loft" || t === "apartaestudio" || t === "apartasuite" || t === "aparta_suite") return "loft";
    if (t === "villa") return "villa";
    if (t === "house" || t === "casa" || t.includes("casa_")) return "house";
    if (t === "penthouse" || t === "pent_house" || t === "ph") return "apartment";

    const clean = (text || "").toLowerCase().trim().replace(/[\s\-_,.]+/g, " ");
    // Consultorios / clínicas
    if (clean.includes("consultorio") || clean.includes("consultorios") || clean.includes("odontol") || clean.includes("medic")) {
      return "consultorio";
    }
    // Bodega industrial
    if (clean.includes("bodega") || clean.includes("bodegas") || clean.includes("warehouse")) {
      return "warehouse";
    }
    // Local comercial (antes de "oficina" para no colisionar)
    if (clean.includes("local comercial") || clean.includes("locales comerciales") || /\blocal\b/.test(clean) || /\blocales\b/.test(clean)) {
      return "commercial";
    }
    // Oficinas / edificio de oficinas
    if ((clean.includes("oficina") || clean.includes("oficinas") || /\boffice\b/.test(clean)) &&
        !clean.includes("home office") && !clean.includes("apartamento") && !clean.includes("apto") && !clean.includes("casa")) {
      return "office";
    }
    // Villa (protegiendo nombres propios de ciudades/barrios colombianos que empiezan por "Villa ")
    if (/\bvilla\b(?!\s*(?:de\s+leyva|del\s+rosario|del\s+prado|del\s+r[ií]o|del\s+sol|magdala|carolina|santos|campestre|ol[ií]mpica|luz|alsacia|gorgona|mar[ií]a|pinz[oó]n|nueva|garz[oó]n))/i.test(clean)) {
      return "villa";
    }
    // Hotel / hostal / aparta-hotel / motel / aparta-suite
    if (clean.includes("aparta hotel") || clean.includes("aparta-hotel") || clean.includes("apartahotel") ||
        clean.includes("aparta suit") || clean.includes("aparta-suit") || clean.includes("apartasuit") ||
        clean.includes("motel") || clean.includes("hostal") || clean.includes("hostel")) {
      return "hotel";
    }
    if (/\bhotel\b/.test(clean)) return "hotel";
    // Casa (todas sus subclases: conjunto, condominio, barrio, campestre, quinta)
    // IMPORTANTE: Verificar primero que no sea apartamento
    if ((clean.includes("casa") || clean.includes("townhouse") || clean.includes("chalet") || clean.includes("house")) &&
        !clean.includes("apartamento") && !clean.includes("apto")) {
      return "house";
    }
    // Cabaña
    if (clean.includes("cabaña") || clean.includes("cabana") || clean.includes("cabañas") || clean.includes("cabin")) {
      return "cabin";
    }
    // Finca / casa campestre
    if (clean.includes("finca") || clean.includes("farm") || (clean.includes("campestre") && !clean.includes("casa campestre") && !clean.includes("colina campestre") && !clean.includes("villa campestre"))) {
      return "farm";
    }
    // Lote / Terreno / Suelo (Urbano, Rural, Expansión, Suburbano, Protección)
    if (clean.includes("lote") || clean.includes("terreno") || clean.includes("predio") || clean.includes("land") ||
        clean.includes("suelo urbano") || clean.includes("suelo rural") || clean.includes("suelo suburbano") ||
        clean.includes("suelo expansion") || clean.includes("suelo de expansion") || clean.includes("suelo proteccion")) {
      return "land";
    }
    // Apartaestudio / Loft / Apartasuite (subclase residencial)
    if (clean.includes("apartaestudio") || clean.includes("aparta estudio") || clean.includes("apartasuite") ||
        clean.includes("aparta suite") || clean.includes("loft")) {
      return "loft";
    }
    // Apartamento (estándar, dúplex, penthouse, PH, apartamento en edificio)
    if (clean.includes("apartamento") || clean.includes("apto") || clean.includes("penthouse") ||
        clean.includes("pent house") || /\bph\b/.test(clean) || clean.includes("apartment")) {
      return "apartment";
    }
    // Edificio (completo, residencial o comercial)
    const isExplicitWholeBuilding = clean.includes("se vende edificio") || clean.includes("edificio en venta") || clean.includes("edificio completo") ||
        clean.includes("edificio de renta") || clean.includes("edificio en bloque");
    if (isExplicitWholeBuilding || (clean.startsWith("edificio") && !clean.includes("administraci") && !clean.includes("admon") && !clean.includes("alcoba") && !clean.includes("hab") && !clean.includes("apto") && !clean.includes("apartamento"))) {
      return "building";
    }
    return "apartment";
  };

  const effectivePropType = deduceFullType(propType, property.rawText || property.name || property.description || "");
  const effectiveReqType = deduceFullType(reqType, requirement.rawText || requirement.name || "");

  if (effectiveReqType !== effectivePropType && (getParkingPropertyType(effectiveReqType) || getParkingPropertyType(effectivePropType))) {
    blockers.push("El tipo de parqueadero no coincide. El cupo individual, el estacionamiento comercial y el terreno se evalúan por separado.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (effectiveReqType === "commercial_parking") {
    const requested = commercialParkingScope(reqTextClean);
    const offered = commercialParkingScope(propTextClean);
    if (requested && requested !== offered) {
      blockers.push(offered ? "El alcance de la operación del parqueadero difiere." : "Falta confirmar qué incluye el parqueadero comercial.");
      return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList, offered ? undefined : {
        side: "offer", question: "¿Ofreces solo el predio, solo el negocio en operación, o el predio y el negocio juntos?",
      });
    }
  }

  // CATEGORÍAS DE USO (TOLERANCIA CERO: UN APARTAMENTO NUNCA ES UN CONSULTORIO U OFICINA)
  const RESIDENCIALES = new Set(["apartment", "house", "loft", "cabin", "villa"]);
  const NO_RESIDENCIALES = new Set(["consultorio", "office", "commercial", "warehouse", "land"]);

  // BLOQUEO DURO: Residencial vs No Residencial (Consultorio, Local, Bodega, Oficina)
  if (
    (RESIDENCIALES.has(effectiveReqType) && NO_RESIDENCIALES.has(effectivePropType)) ||
    (NO_RESIDENCIALES.has(effectiveReqType) && RESIDENCIALES.has(effectivePropType))
  ) {
    blockers.push(`Incompatibilidad de uso de suelo y tipología (Tolerancia Cero 0%): Requerimiento ${effectiveReqType} (no residencial) vs Inmueble ${effectivePropType} (residencial).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // BLOQUEO DURO: Lote / Terreno
  if (
    (effectiveReqType === "land" && effectivePropType !== "land") ||
    (effectivePropType === "land" && effectiveReqType !== "land")
  ) {
    blockers.push(`Incompatibilidad de tipología: Lote/Terreno no coincide con inmueble edificado (${effectivePropType} ↔ ${effectiveReqType}).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // BLOQUEO DURO: Bodega vs Consultorio / Oficina
  if (
    (effectiveReqType === "warehouse" && effectivePropType !== "warehouse") ||
    (effectivePropType === "warehouse" && effectiveReqType !== "warehouse")
  ) {
    blockers.push(`Incompatibilidad de tipología: Bodega industrial no coincide con ${effectivePropType === "warehouse" ? effectiveReqType : effectivePropType}.`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  if (effectiveReqType && effectivePropType) {
    const aliases: Record<string, string[]> = {
      "apartamento": ["apto", "apartamento", "apartment"],
      "apto": ["apto", "apartamento", "apartment"],
      "apartment": ["apto", "apartamento", "apartment"],
      "casa": ["casa", "house", "townhouse"],
      "house": ["casa", "house", "townhouse"],
      "villa": ["villa", "casa", "house"],
      "finca": ["finca", "finca raiz", "finca raíz", "farm", "casa campestre", "casa de campo"],
      "farm": ["finca", "finca raiz", "finca raíz", "farm", "casa campestre", "casa de campo"],
      "lote": ["lote", "terreno", "predio", "land"],
      "terreno": ["lote", "terreno", "predio", "land"],
      "predio": ["lote", "terreno", "predio", "land"],
      "land": ["lote", "terreno", "predio", "land"],
      "bodega": ["bodega", "bodega industrial", "warehouse"],
      "warehouse": ["bodega", "bodega industrial", "warehouse"],
      "local": ["local", "local comercial", "commercial"],
      "commercial": ["local", "local comercial", "commercial"],
      "oficina": ["oficina", "office"],
      "office": ["oficina", "office"],
      "consultorio": ["consultorio"],
      "building": ["building", "edificio"],
      "edificio": ["building", "edificio"],
      "hotel": ["hotel", "hostal"],
      "cabin": ["cabin", "cabaña", "cabana"],
      "cabaña": ["cabin", "cabaña", "cabana"],
      "loft": ["loft", "apartaestudio", "apartasuite"],
      "apartaestudio": ["loft", "apartaestudio", "apartasuite"],
    };
    const reqAlias = aliases[effectiveReqType] || [effectiveReqType];
    const propAlias = aliases[effectivePropType] || [effectivePropType];

    // Compatibilidad doctrinal: Apartaestudio / Loft es subclase residencial de 1 alcoba
    const isLoftProp = (aliases["loft"] || []).includes(effectivePropType);
    const isLoftReq = (aliases["loft"] || []).includes(effectiveReqType);
    const isAptoProp = (aliases["apartment"] || []).includes(effectivePropType);
    const isAptoReq = (aliases["apartment"] || []).includes(effectiveReqType);

    const isLoftAptoCrossCompatible = 
      (isLoftReq && isAptoProp && (pBedrooms <= 1 || propArea <= 65 || propArea === 0)) ||
      (isAptoReq && isLoftProp && (reqBedrooms <= 1 || reqAreaMin <= 65 || reqAreaMin === 0));

    // Compatibilidad inteligente Consultorio <-> Oficina cuando una oficina declarada tiene subtipo médico/consultorio
    const reqTextSalud = /\b(?:consultorio|odontol|m[eé]dic[oa]|salud|cl[ií]nica|habilitaci[oó]n)\b/i.test(`${requirement.rawText || ""} ${requirement.name || ""} ${(requirement.caracteristicasDeseadas?.otrasEspecificaciones || "")}`);
    const propTextSalud = /\b(?:consultorio|odontol|m[eé]dic[oa]|salud|cl[ií]nica|habilitaci[oó]n)\b/i.test(`${property.rawText || ""} ${property.name || ""} ${property.description || ""} ${(property.amenities?.subtipo || "")}`);
    const isConsultorioOfficeCrossCompatible =
      (effectiveReqType === "consultorio" && effectivePropType === "office" && propTextSalud) ||
      (effectiveReqType === "office" && effectivePropType === "consultorio" && reqTextSalud);

    const isCampestreText = (txt: string) => /\b(?:casa\s+campestre|casa\s+quinta|campestre|finca)\b/i.test(txt);
    const reqFullRaw = `${requirement.rawText || ""} ${requirement.name || ""} ${(requirement.caracteristicasDeseadas?.tipoExacto || "")}`;
    const propFullRaw = `${property.rawText || ""} ${property.name || ""} ${property.description || ""} ${(property.amenities?.subtipo || "")}`;
    const isCasaCampestreFarmCrossCompatible =
      (effectiveReqType === "farm" && effectivePropType === "house" && isCampestreText(propFullRaw)) ||
      (effectiveReqType === "house" && isCampestreText(reqFullRaw) && effectivePropType === "farm");

    if (!reqAlias.some(a => propAlias.includes(a)) && !isLoftAptoCrossCompatible && !isConsultorioOfficeCrossCompatible && !isCasaCampestreFarmCrossCompatible) {
      blockers.push(`Tipo de activo incompatible (Tolerancia Cero 0%): deseado ${effectiveReqType}, ofrecido ${effectivePropType}`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  // ── REGLA DOCTRINAL v22.8 / v26.7: SUBTIPOS EXACTOS DE PROPIEDAD ──
  // Categorías: Apartaestudio/Apartasuite/Loft ≠ Apartamento Estándar ≠ PentHouse ≠ Dúplex/Tríplex ≠ Casa Urbana ≠ Casa Campestre/Finca
  const cleanText = (t: string) => (t || "").toLowerCase().trim().replace(/[\s\-_,.]+/g, " ");
  const reqRawText = cleanText(requirement.rawText || requirement.name || "");
  const propRawText = cleanText(property.rawText || property.name || "");

  const getHorizontalPropertySubtype = (type: string, raw: string): string => {
    const t = (type || "").toLowerCase().trim();
    const r = (raw || "").toLowerCase().trim();

    // ── HOTELES y ALOJAMIENTO (antes de todo para evitar colisiones) ──
    if (t === "hotel" || r.includes("hotel") || r.includes("hostal") || r.includes("aparta hotel") ||
        r.includes("aparta suit") || r.includes("motel")) {
      if (r.includes("aparta hotel") || r.includes("apartahotel") || r.includes("aparta-hotel")) return "aparta_hotel";
      if (r.includes("aparta suit") || r.includes("apartasuite") || r.includes("aparta-suit")) return "aparta_suit";
      if (r.includes("motel")) return "motel";
      if (r.includes("hostal") || r.includes("hostel")) return "hostal";
      return "hotel";
    }

    // ── VILLA ──
    if (t === "villa" || (/\bvilla\b/.test(r) && !r.includes("villa magdala") && !r.includes("villavicencio"))) {
      return "villa";
    }

    // ── BODEGA INDUSTRIAL ──
    if (t === "warehouse" || t === "bodega" || r.includes("bodega")) return "bodega";

    // ── LOCAL COMERCIAL ──
    if (t === "commercial" || t === "local" || r.includes("local comercial") || /\blocal\b/.test(r)) return "local";

    // ── CONSULTORIO ──
    if (t === "consultorio" || r.includes("consultorio")) return "consultorio";

    // ── OFICINA / EDIFICIO DE OFICINAS ──
    if (t === "office" || r.includes("oficina")) {
      if (r.includes("edificio")) return "edificio_oficinas";
      return "oficina";
    }

    // ── EDIFICIO (Residencial o Comercial en Bloque) ──
    const isExplicitBuildingListing = /\b(?:se\s*vende|compro|comprar|vendo|busca)\s*(?:un\s*)?edificio\b|\bedificio\s*(?:completo|en\s*bloque|de\s*renta|rentando)\b/i.test(r);
    if (t === "building" || (isExplicitBuildingListing && t !== "apartment" && t !== "apartamento" && t !== "house" && t !== "casa")) {
      if (r.includes("apartamento") || r.includes("apto") || r.includes("residencial")) return "edificio_residencial";
      if (r.includes("oficina") || r.includes("local") || r.includes("comercial")) return "edificio_comercial";
      return "edificio";
    }

    // ── LOTE / TERRENO — Subclases según Ley 388/1997 ──
    if (t === "land" || r.includes("lote") || r.includes("terreno") || r.includes("predio")) {
      if (r.includes("suelo rural") || r.includes("rural")) return "lote_rural";
      if (r.includes("suelo suburbano") || r.includes("suburbano") || r.includes("campestre")) return "lote_suburbano";
      if (r.includes("suelo expansion") || r.includes("expansion urbana")) return "lote_expansion";
      if (r.includes("suelo proteccion") || r.includes("proteccion ambiental") || r.includes("reserva")) return "lote_proteccion";
      if (r.includes("suelo urbano") || r.includes("urbano") || r.includes("residencial") || r.includes("comercial") || r.includes("industrial")) return "lote_urbano";
      return "lote_general"; // Sin restricción explícita de suelo
    }

    // ── FINCA / CASA CAMPESTRE ──
    if (t === "farm" || t === "finca" || r.includes("finca") || r.includes("casa de campo")) {
      return "finca";
    }

    // ── CABAÑA ──
    if (t === "cabin" || r.includes("cabaña") || r.includes("cabana")) return "cabaña";

    // ── APARTAESTUDIO / LOFT / APARTA-SUITE ──
    if (r.includes("apartaestudio") || r.includes("aparta estudio") ||
        r.includes("suite ejecutiva") || r.includes("alcoba independiente") ||
        t === "apartaestudio" || t === "studio") {
      return "apartaestudio";
    }
    if (r.includes("loft") || t === "loft") return "loft";

    // ── PENTHOUSE / PH (Dúplex o Estándar) ──
    const isPH = r.includes("penthouse") || r.includes("pent house") || /\bph\b/.test(r) || t === "penthouse";
    const isDuplex = r.includes("duplex") || r.includes("dúplex") || r.includes("triplex") || r.includes("tríplex");
    if (isPH && isDuplex) return "penthouse_duplex";
    if (isPH) return "penthouse";
    if (isDuplex) return "apartamento_duplex";

    // ── CASAS — Subclases completas ──
    if (t === "house" || t === "casa" || r.includes("casa")) {
      // Casa Campestre en Condominio o Conjunto
      if ((r.includes("campestre") || r.includes("campo")) && (r.includes("conjunto") || r.includes("condominio"))) return "casa_campestre_condominio";
      // Casa Campestre sola
      if (r.includes("campestre") || r.includes("finca raiz") || r.includes("finca raíz")) return "casa_campestre";
      // Casa Quinta (grande, con jardines extensos)
      if (r.includes("quinta") || r.includes("mansion")) return "casa_quinta";
      // Casa de Condominio (cerrado, puertas privadas, sin portería común)
      if (r.includes("condominio")) return "casa_condominio";
      // Casa de Conjunto (portería compartida, zonas comunes)
      if (r.includes("conjunto") || r.includes("unidad") || r.includes("urbanizacion") || r.includes("urbanización")) return "casa_conjunto";
      // Casa de Barrio (sin conjunto ni condominio)
      if (r.includes("barrio") || (!r.includes("conjunto") && !r.includes("condominio"))) return "casa_barrio";
      return "casa_urbana";
    }

    // ── APARTAMENTO ESTÁNDAR (default residencial) ──
    if (t === "apartment" || t === "apartamento" || t === "apto") {
      return "apartamento_estandar";
    }

    return t;
  };

  // Grupo de compatibilidad de subtipos (subtipos que pueden emparejarse entre sí)
  const SUBTYPE_COMPATIBILITY_GROUPS: Record<string, string[]> = {
    // Casas — todas las subclases son compatibles entre sí cuando el req no especifica subclase
    "casa_urbana": ["casa_urbana", "casa_barrio", "casa_conjunto", "casa_condominio"],
    "casa_barrio": ["casa_urbana", "casa_barrio"],
    "casa_conjunto": ["casa_urbana", "casa_barrio", "casa_conjunto", "casa_condominio"],
    "casa_condominio": ["casa_urbana", "casa_barrio", "casa_conjunto", "casa_condominio", "villa"],
    "casa_campestre": ["casa_campestre", "casa_campestre_condominio", "casa_quinta", "finca", "villa"],
    "casa_campestre_condominio": ["casa_campestre", "casa_campestre_condominio", "casa_quinta", "villa"],
    "casa_quinta": ["casa_campestre", "casa_campestre_condominio", "casa_quinta", "villa"],
    "villa": ["villa", "casa_campestre", "casa_campestre_condominio", "casa_quinta", "casa_condominio"],
    "finca": ["finca", "casa_campestre", "casa_campestre_condominio"],
    // Apartamentos — estándar y dúplex son compatibles; penthouse NO es estándar
    "apartamento_estandar": ["apartamento_estandar", "apartamento_duplex"],
    "apartamento_duplex": ["apartamento_estandar", "apartamento_duplex"],
    "penthouse": ["penthouse", "penthouse_duplex"],
    "penthouse_duplex": ["penthouse", "penthouse_duplex"],
    // Lotes — estrictos cuando ambas partes declaran suelo incompatible; flexibles si la búsqueda es general
    "lote_general": ["lote_general", "lote_urbano", "lote_rural", "lote_suburbano", "lote_expansion"],
    "lote_urbano": ["lote_urbano", "lote_general"],
    "lote_rural": ["lote_rural", "lote_suburbano", "lote_general"],
    "lote_suburbano": ["lote_rural", "lote_suburbano", "lote_general"],
    "lote_expansion": ["lote_expansion", "lote_general"],
    "lote_proteccion": ["lote_proteccion"],
    // Oficinas y Consultorios médicos
    "consultorio": ["consultorio", "oficina"],
    "oficina": ["oficina", "consultorio", "edificio_oficinas"],
    // Hoteles y alojamiento
    "hotel": ["hotel", "hostal", "aparta_hotel", "aparta_suit", "motel"],
    "hostal": ["hotel", "hostal"],
    "aparta_hotel": ["aparta_hotel", "aparta_suit", "hotel"],
    "aparta_suit": ["aparta_hotel", "aparta_suit", "hotel"],
    "motel": ["motel"],
    // Edificios
    "edificio": ["edificio", "edificio_residencial", "edificio_comercial", "edificio_oficinas"],
    "edificio_residencial": ["edificio", "edificio_residencial"],
    "edificio_comercial": ["edificio", "edificio_comercial", "edificio_oficinas"],
    "edificio_oficinas": ["edificio", "edificio_comercial", "edificio_oficinas", "oficina"],
  };

  const reqSubtype = getHorizontalPropertySubtype(reqType, reqRawText);
  const propSubtype = getHorizontalPropertySubtype(propType, propRawText);

  if (reqSubtype && propSubtype && reqSubtype !== propSubtype) {
    // Verificar grupo de compatibilidad antes de bloquear
    const compatGroup = SUBTYPE_COMPATIBILITY_GROUPS[reqSubtype];
    const isCompatibleSubtype = compatGroup ? compatGroup.includes(propSubtype) : false;
    if (!isCompatibleSubtype) {
      blockers.push(`Subtipo de activo incompatible (Tolerancia Cero 0%): Requerimiento exige estrictamente '${reqSubtype}' y la oferta es '${propSubtype}'. No clasifica para Match.`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  positives.push(`Tipo de activo compatible: ${propSubtype || propType}`);

  // ── FILTRO DURO 4: Ubicación / Barrio Estricto (Incluye cuadrante perimetral) ──
  let geoResult = { matches: false, score: 0 };
  for (const rBarrio of barriosToTest) {
    const res = matchesGeography(
      rBarrio,
      rawPropBarrio,
      requirement.addressLocality || "",
      property.addressLocality || "",
      requirement.ciudadDeseada || requirement.city || "",
      property.addressCity || property.city || "",
      (requirement as any).rawText || requirement.name || "",
      (property as any).rawText || (property as any).description || property.name || ""
    );
    if (res.matches) {
      geoResult = res;
      break;
    }
  }

  if (!geoResult.matches) {
    blockers.push(`Ubicación incompatible: requerida zona '${rawReqBarriosList.join(', ') || ""}', ofrecida '${rawPropBarrio || ""}'`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  positives.push(`Ubicación compatible en zona: ${rawPropBarrio || ""}`);

  // ── FILTRO DURO 5: Estrato Socioeconómico (Regla Doctrinal: Dato en duro si el cliente lo exige) ──
  if (reqEstratoList.length > 0 && pEstrato >= 1 && !reqEstratoList.includes(pEstrato)) {
    blockers.push(`⛔ Estrato Incompatible (Dato en Duro Exigido): Requerimiento exige estrato ${reqEstratoList.join(' o ')}, pero la oferta es estrato ${pEstrato}. MATCH IMPOSIBLE (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (reqEstratoList.length > 0 && pEstrato >= 1 && reqEstratoList.includes(pEstrato)) {
    positives.push(`✅ Estrato compatible (${pEstrato})`);
  }

  // ── FILTRO DURO 6: Área (REGLA DOCTRINAL v27.4: Mínimo exigido con Tolerancia 0% e Inmueble dentro de Rango) ──
  if (reqAreaMin > 0) {
    if (propArea > 0) {
      if (propArea < reqAreaMin) {
        blockers.push(`Guillotina de Área Estricta (Tolerancia 0%): Área ofrecida (${propArea} m²) es inferior al mínimo exigido (${reqAreaMin} m²). Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }
      if (reqAreaMax > 0 && propArea > reqAreaMax * 1.35) {
        blockers.push(`Guillotina de Área Estricta: Área ofrecida (${propArea} m²) excede desproporcionadamente (+35%) el rango máximo buscado (${reqAreaMax} m²). Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }
      positives.push(`✅ Área de ${propArea} m² cumple plenamente el requerimiento mínimo (${reqAreaMin} m²)`);
    } else {
      blockers.push(`No se puede verificar el área requerida (${reqAreaMin} m²) por falta de información en la oferta.`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }


  // ── FILTRO DURO 7: Presupuesto (REGLA DOCTRINAL: Máximo 1% por debajo o igual, si sobrepasa = 0%) ──
  if (isReqOpenBudget) {
    positives.push(`✅ Presupuesto Abierto en la Demanda: 100% de Cumplimiento Financiero con el valor comercial ofertado.`);
  } else if (budgetMax > 0) {
    const isReqRent = reqBiz.includes("arriendo");

    if (isReqRent) {
      let propRent = property.rentPrice ? parseFloat(String(property.rentPrice)) : 0;
      if (propRent <= 0 && property.rawText) {
        const rawP = property.rawText.toLowerCase();
        const matchRentP = rawP.match(/(?:arriendo|canon|renta)\s*:?\s*\$?([\d.]+)\s*(millones|millón|m|M)?/i);
        if (matchRentP) {
          let valP = parseFloat(matchRentP[1].replace(/\./g, ""));
          if (!isNaN(valP)) {
            if (valP < 1000) valP *= 1000000;
            propRent = valP;
          }
        }
      }
      if (propRent <= 0 && price > 0 && price < 100000000) {
        // En arriendo, solo asumir price como canon si no es idéntico a la cuota de administración
        if (pAdminFee <= 0 || Math.abs(price - pAdminFee) > 100) {
          propRent = price;
        }
      }

      const isPropAdminIncluded = (property.rawText || "").toLowerCase().includes("incluida la administraci") ||
                                  (property.rawText || "").toLowerCase().includes("incluida administraci") ||
                                  (property.rawText || "").toLowerCase().includes("admon incluida") ||
                                  (property.rawText || "").toLowerCase().includes("administracion incluida") ||
                                  (property.rawText || "").toLowerCase().includes("con admon") ||
                                  (property.rawText || "").toLowerCase().includes("con administración");
      const adminVal = (!isPropAdminIncluded && pAdminFee > 0) ? pAdminFee : 0;
      const totalRent = propRent + adminVal;

      if (propRent <= 0) {
        blockers.push(`Guillotina Financiera (Tolerancia Cero): La oferta no especifica canon de arriendo comercial válido (N/E) para contrastar con el presupuesto máximo de $${budgetMax.toLocaleString()}. Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      const budgetMin = requirement.presupuestoMin ? parseFloat(String(requirement.presupuestoMin)) : 0;

      if (totalRent > budgetMax) {
        blockers.push(`Guillotina Financiera (Tolerancia Cero): Canon de arriendo total ($${totalRent.toLocaleString()}) supera el presupuesto máximo de $${budgetMax.toLocaleString()}`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      // 🛡️ REGLA DOCTRINAL v31.107 / confirmada para lanzamiento v34.92:
      // Guillotina estricta de Piso Financiero del 90% en Arriendo para TODOS los tipos de inmueble (incluido parking).
      const rentFloorRatio = 0.90;
      const lowerRentLimit = budgetMin > 0 ? (budgetMin * rentFloorRatio) : (budgetMax * rentFloorRatio);
      if (totalRent < lowerRentLimit) {
        blockers.push(`Guillotina de Segmento Financiero (Piso Financiero): Canon de arriendo total ($${totalRent.toLocaleString()}) está por debajo del segmento solicitado (piso mínimo admisible $${lowerRentLimit.toLocaleString()} COP, ${Math.round(rentFloorRatio * 100)}% del canon). Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      if (budgetMin > 0) {
        positives.push(`✅ Presupuesto de arriendo cumple: Total $${totalRent.toLocaleString()} dentro del rango (mín $${lowerRentLimit.toLocaleString()} a máx $${budgetMax.toLocaleString()})`);
      } else {
        positives.push(`✅ Presupuesto de arriendo cumple: Total $${totalRent.toLocaleString()} dentro del presupuesto máximo ($${budgetMax.toLocaleString()})`);
      }

      // Chequeo de Coherencia de Segmento Financiero en Arriendo (Doctrina v31.105 / v34.91)
      const segmentRentCheck = checkFinancialSegmentCoherence({
        budgetMax,
        offeredPrice: totalRent,
        offeredArea: propArea,
        isSale: false,
        budgetMin,
        propertyType: effectivePropType,
      });
      if (!segmentRentCheck.isCompatible) {
        blockers.push(`Guillotina de Segmento Financiero y Metraje: ${segmentRentCheck.reason} Match Inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }
    } else {
      // Para Compras / Ventas:
      const budgetMin = requirement.presupuestoMin ? parseFloat(String(requirement.presupuestoMin)) : 0;
      const isIndividualParking = effectivePropType === "parking" || effectiveReqType === "parking";
      const minCommercialSalePrice = isIndividualParking ? 5_000_000 : 30_000_000;
      let salePrice = price;

      if (salePrice <= 0 || salePrice < minCommercialSalePrice) {
        blockers.push(`Guillotina Financiera (Tolerancia Cero): La oferta no especifica un precio de venta comercial válido (N/E o menor a $${Math.round(minCommercialSalePrice / 1_000_000)}M) para contrastar con el presupuesto máximo de $${budgetMax.toLocaleString()}. Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      if (salePrice > budgetMax) {
        blockers.push(`Guillotina Financiera (Tolerancia Cero): El precio de la propiedad ($${salePrice.toLocaleString()}) supera el presupuesto máximo del comprador ($${budgetMax.toLocaleString()}). Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      // 🛡️ REGLA DOCTRINAL v31.107 / confirmada para lanzamiento v34.92:
      // Guillotina estricta de Piso Financiero del 90% en Venta para TODOS los tipos de inmueble (incluido parking).
      const saleFloorRatio = 0.90;
      const lowerSaleLimit = budgetMin > 0 ? (budgetMin * saleFloorRatio) : (budgetMax * saleFloorRatio);
      if (salePrice < lowerSaleLimit) {
        blockers.push(`Guillotina de Segmento Financiero (Piso Financiero): El precio del inmueble ($${salePrice.toLocaleString()} COP) está por debajo del segmento solicitado (piso mínimo admisible $${lowerSaleLimit.toLocaleString()} COP, ${Math.round(saleFloorRatio * 100)}% del presupuesto). Match inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }

      // Chequeo de Coherencia de Segmento Financiero en Venta (Doctrina v31.105 / v34.91)
      const segmentSaleCheck = checkFinancialSegmentCoherence({
        budgetMax,
        offeredPrice: salePrice,
        offeredArea: propArea,
        isSale: true,
        budgetMin,
        propertyType: effectivePropType,
      });
      if (!segmentSaleCheck.isCompatible) {
        blockers.push(`Guillotina de Segmento Financiero y Metraje: ${segmentSaleCheck.reason} Match Inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      }
    }
  }


  // ── INFERENCIA DE ESPECIFICACIONES MÍNIMAS EN LA DEMANDA DESDE RAWTEXT ──
  let effectiveReqBeds = reqBedrooms;
  let effectiveReqBedsMax = reqBedroomsMax;
  if (effectiveReqBeds <= 0) {
    const rangeB = reqTextLow.match(/(\d+)\s*(?:a|-|o|hasta)\s*(\d+)\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio)/i);
    if (rangeB) {
      effectiveReqBeds = parseInt(rangeB[1], 10);
      effectiveReqBedsMax = parseInt(rangeB[2], 10);
    } else {
      const mB = reqTextLow.match(/(\d+(?:\s*-\s*\d+)?)\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio)/i);
      if (mB) effectiveReqBeds = parseInt(mB[1].split("-")[0].trim(), 10);
    }
  } else if (effectiveReqBedsMax <= 0) {
    const rangeB = reqTextLow.match(/(\d+)\s*(?:a|-|o|hasta)\s*(\d+)\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio)/i);
    if (rangeB) {
      effectiveReqBedsMax = parseInt(rangeB[2], 10);
    }
  }

  let effectiveReqBaths = reqWantsBathroomPerBedroom ? Math.max(reqBathrooms, reqBedsCheck) : reqBathrooms;
  // 🛡️ REGLA DOCTRINAL v31.104: Si la demanda exige "X baños + [el] baño social", el mínimo real es X + 1 (2 alcobas + social = 3 baños)
  const socialBathInReq = reqTextLow.match(/(\d+|un|una|dos|tres|cuatro|cinco)\s*(?:baño|baños|bñ)\s*(?:\+|\+|y|m[aá]s|con)\s*(?:el\s*|un\s*)?baño\s*social/i);
  if (socialBathInReq) {
    const SPANISH_NUM_LOCAL: Record<string, number> = { "un": 1, "una": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5 };
    const bWord = socialBathInReq[1].toLowerCase();
    const base = SPANISH_NUM_LOCAL[bWord] || parseInt(bWord, 10) || 2;
    effectiveReqBaths = Math.max(effectiveReqBaths, base + 1);
  } else if (effectiveReqBaths <= 0) {
    const mW = reqTextLow.match(/(\d+(?:[\.,]\d+)?)\s*(?:o\s*más\s*)?(?:wc|baño|baños|bñ)/i)
      || reqTextLow.match(/(\d+)\s*hab\s*con\s*baño/i);
    if (mW) {
      const v = parseFloat(mW[1].replace(',', '.'));
      effectiveReqBaths = (v > 0 && v % 1 !== 0) ? Math.ceil(v) : v;
    }
  }

  // Normalizar baños en la oferta si en el texto dice 2.5 baños (o si vino como 5 por bug previo)
  if (property.rawText) {
    const rawPLow = property.rawText.toLowerCase();
    if (/2[\.,]5\s*(?:baño|baños|bñ)/i.test(rawPLow) || /2\s*(?:baños?|bñ)\s*(?:y\s*medio|y\s*medio\s*baño)/i.test(rawPLow)) {
      pBathrooms = 3; // 2 baños completos + 1 medio baño social = 3 unidades físicas
    } else if (pBathrooms === 5 && rawPLow.includes("2.5")) {
      pBathrooms = 3;
    }
  }

  let effectiveReqGarages = reqGarages;
  if (effectiveReqGarages <= 0) {
    const mG = reqTextLow.match(/(?:parqueadero|parqueaderos|garaje|garajes|ptero|g\.)\s*\.?\s*(\d+)/i)
      || reqTextLow.match(/(\d+)\s*(?:parqueadero|parqueaderos|garaje|garajes|ptero|g\.|individuales)/i);
    if (mG) effectiveReqGarages = parseInt(mG[1], 10);
    else if (/\b(?:parqueaderos|garajes|estacionamientos|pks)\b/i.test(reqTextLow)) {
      effectiveReqGarages = 2; // "garajes" en plural sin número -> exige mínimo 2
    }
  }

  // ── FILTRO DE ADMINISTRACIÓN MÁXIMA (Presupuesto de Administración) ──
  let reqAdminMaxVal = requirement.adminFeeMax ? parseFloat(String(requirement.adminFeeMax)) : 0;
  if (reqAdminMaxVal <= 0 && requirement.rawText) {
    const parsedFee = parseAdminFee(requirement.rawText);
    if (parsedFee.fee && parsedFee.fee >= 10_000 && parsedFee.fee <= 30_000_000 && !isPhoneNumberNotPrice(parsedFee.fee, requirement.rawText)) {
      reqAdminMaxVal = parsedFee.fee;
    } else {
      const rawReqLow = requirement.rawText.toLowerCase();
      const adminMaxMatch = rawReqLow.match(/(?:administraci[oó]n|admin|admon|cta\s*admon)\s*:?\s*(?:m[aá]xima|max|hasta|tope|no\s*mayor\s*a|no\s*superior\s*a|menor\s*a)?\s*:?\s*(?:aprox\.?|mensual)?\s*\$?\s*([\d.,\s]+?)(?:-|\s|\(|\/|\+|$|\n)/i);
      if (adminMaxMatch) {
        const parsedAdmin = parseFloat(adminMaxMatch[1].replace(/[.,\s]/g, ''));
        if (!isNaN(parsedAdmin) && parsedAdmin >= 10_000 && parsedAdmin <= 30_000_000 && !isPhoneNumberNotPrice(parsedAdmin, requirement.rawText)) {
          reqAdminMaxVal = parsedAdmin;
        }
      }
    }
  }

  let effectivePropAdmin = pAdminFee;
  if (effectivePropAdmin <= 0 && property.rawText) {
    const parsedPropFee = parseAdminFee(property.rawText);
    if (parsedPropFee.fee && parsedPropFee.fee >= 10_000 && parsedPropFee.fee <= 30_000_000 && !isPhoneNumberNotPrice(parsedPropFee.fee, property.rawText)) {
      effectivePropAdmin = parsedPropFee.fee;
    } else {
      const rawPropLow = property.rawText.toLowerCase();
      const adminPropMatch = rawPropLow.match(/(?:administraci[oó]n|admin|admon|cta\s*admon)\s*:?\s*(?:aprox\.?|mensual)?\s*\$?\s*([\d.,\s]+?)(?:-|\s|\(|\/|\+|$|\n)/i);
      if (adminPropMatch) {
        const parsedAdmin = parseFloat(adminPropMatch[1].replace(/[.,\s]/g, ''));
        if (!isNaN(parsedAdmin) && parsedAdmin >= 10_000 && parsedAdmin <= 30_000_000 && !isPhoneNumberNotPrice(parsedAdmin, property.rawText)) {
          effectivePropAdmin = parsedAdmin;
        }
      }
    }
  }

  // 🛡️ REGLA DOCTRINAL v31.104: Guillotina Financiera de Coherencia en Administración
  // Si la demanda exige "administración baja", "administración económica" o "edificio inteligente",
  // no es viable emparejar con inmuebles de administración alta (> $750.000 COP y con mayor razón > $1.000.000 COP).
  const rawReqTextAdmin = (requirement.rawText || "").toLowerCase();
  const requiresLowAdmin = /administraci[oó]n\s*(?:muy\s*)?baja|baja\s*administraci[oó]n|administraci[oó]n\s*econ[oó]mica|edificio(?:s)?\s*(?:de\s*)?administraci[oó]n\s*baja|sin\s*administraci[oó]n/i.test(rawReqTextAdmin);

  if (requiresLowAdmin && reqAdminMaxVal <= 0 && effectivePropAdmin > 750_000) {
    blockers.push(`Guillotina Financiera (Administración Incompatible): La demanda exige estrictamente edificio de administración baja o inteligente, y la oferta tiene una cuota de administración de $${effectivePropAdmin.toLocaleString()} COP. Incoherente e inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  if (reqAdminMaxVal > 0 && effectivePropAdmin > 0) {
    if (effectivePropAdmin > reqAdminMaxVal) {
      blockers.push(`Guillotina Financiera (Administración): Cuota de administración de $${effectivePropAdmin.toLocaleString()} supera el máximo aceptado de $${reqAdminMaxVal.toLocaleString()}`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else {
      positives.push(`Administración favorable: $${effectivePropAdmin.toLocaleString()} dentro del presupuesto máx de $${reqAdminMaxVal.toLocaleString()}`);
    }
  }


  const propRawTextLower = (property.rawText || property.description || "").toLowerCase();
  const isReqSingleRoomSubtype = reqSubtype === "apartaestudio" || reqSubtype === "loft";
  if (effectiveReqBeds <= 0 && isReqSingleRoomSubtype) {
    effectiveReqBeds = 1;
  }

  // ── FILTRO DURO 8: Habitaciones (GUILLOTINA ESTRICTA DOCTRINAL v33.57 — COINCIDENCIA EXACTA OBLIGATORIA) ──
  // Doctrina Eduardo A. Rivera: Si el cliente pide 1 = 1, si pide 2 = 2, si pide 3 = 3...
  // Cero tolerancia de confort (+1), cero aproximaciones, cero sugerencias. Es exacto o NO hay MATCH (0%).
  if (effectiveReqBeds > 0) {
    if (pBedrooms >= 0) {
      const hasBedRange = effectiveReqBedsMax > effectiveReqBeds;
      const isMatch = hasBedRange
        ? (pBedrooms >= effectiveReqBeds && pBedrooms <= effectiveReqBedsMax)
        : (pBedrooms === effectiveReqBeds);

      if (!isMatch) {
        const reqDesc = hasBedRange ? `entre ${effectiveReqBeds} y ${effectiveReqBedsMax}` : `exactamente ${effectiveReqBeds}`;
        blockers.push(`Guillotina Estricta de Habitaciones (Coincidencia Exacta Obligatoria): La demanda exige ${reqDesc} habitación(es) y la oferta tiene ${pBedrooms}. Match Inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      } else {
        positives.push(`Habitaciones exactas (${pBedrooms} habs): coincidencia exacta con lo solicitado — Cumplimiento Perfecto`);
      }
    } else {
      blockers.push(`No se pueden verificar las habitaciones requeridas (${effectiveReqBeds}) por falta de información en la oferta.`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  // ── FILTRO DURO 9: Baños Mínimos (REGLA DOCTRINAL v22.4: Oferta < Demanda = BLOQUEO 0%) ──
  if (reqWantsBathroomPerBedroom && !hasBathroomPerBedroom(propTextToCheck) && (pBathrooms < 0 || pBathrooms >= effectiveReqBaths)) {
    blockers.push("Falta confirmar si cada habitación cuenta con baño privado.");
    return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList, {
      side: "offer", question: "¿Cada habitación tiene su propio baño privado?",
    });
  }

  if (effectiveReqBaths > 0) {
    if (pBathrooms >= 0) {
      if (pBathrooms < effectiveReqBaths) {
        blockers.push(`Atributo Fallido (Baños): Ofrecidos (${pBathrooms}) son inferiores a los requeridos (${effectiveReqBaths}). Match Inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      } else {
        positives.push(`Baños ofrecidos (${pBathrooms}) iguales o superiores a los requeridos (${effectiveReqBaths}) — Cumplimiento Confort`);
      }
    } else {
      blockers.push(`No se pueden verificar los baños requeridos (${effectiveReqBaths}) por falta de información en la oferta.`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  // ── FILTRO DURO 10: Parqueaderos Mínimos (REGLA DOCTRINAL v22.4: Oferta < Demanda = BLOQUEO 0%) ──
  if (effectiveReqGarages > 0) {
    if (pGarages >= 0) {
      if (pGarages < effectiveReqGarages) {
        blockers.push(`Atributo Fallido (Parqueaderos): Ofrecidos (${pGarages}) son inferiores a los requeridos (${effectiveReqGarages}). Match Inviable (0%).`);
        return buildExplanationResult(0, blockers, positives, negatives);
      } else {
        positives.push(`Parqueaderos ofrecidos (${pGarages}) iguales o superiores a los requeridos (${effectiveReqGarages}) — Cumplimiento Confort`);
      }
    } else {
      blockers.push(`No se pueden verificar los parqueaderos requeridos (${effectiveReqGarages}) por falta de información en la oferta.`);
      return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList, {
        side: "offer",
        question: parkingIsConditional
          ? "¿Cuántos cupos de parqueadero tiene asignados de forma exclusiva el inmueble?"
          : "¿Cuántos parqueaderos tiene asignados el inmueble?",
      });
    }
  }

  // ── FILTRO DURO 10B: Depósitos Mínimos (REGLA DOCTRINAL v22.4 / v32.11) ──
  let effectiveReqDeposits = 0;
  if (requirement.hasStorage || reqTextLow.includes("con deposito") || reqTextLow.includes("con depósito") || reqTextLow.includes("exige deposito") || reqTextLow.includes("exige depósito") || reqTextLow.includes("bodega")) {
    const mDep = reqTextLow.match(/(\d+)\s*(?:depósito|depósitos|deposito|depositos|bodega|bodegas)/i);
    effectiveReqDeposits = mDep ? parseInt(mDep[1], 10) : 1;
  }

  const propMentionsDep = property.hasStorage || propRawTextLower.includes("deposito") || propRawTextLower.includes("depósito") || propRawTextLower.includes("bodega");
  const propExplicitNoDep = propRawTextLower.includes("sin deposito") || propRawTextLower.includes("sin depósito") || propRawTextLower.includes("no tiene deposito") || propRawTextLower.includes("no tiene depósito");
  let propDeposits = 0;
  if (propMentionsDep && !propExplicitNoDep) {
    const mPropDep = propRawTextLower.match(/(\d+)\s*(?:depósito|depósitos|deposito|depositos|bodega|bodegas)/i);
    propDeposits = mPropDep ? parseInt(mPropDep[1], 10) : (property.storageUnits ? Number(property.storageUnits) : 1);
  }

  if (effectiveReqDeposits > 0) {
    if (propExplicitNoDep) {
      blockers.push(`Atributo Fallido (Depósitos): Oferta declara explícitamente que no tiene depósito. Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else if (!propMentionsDep) {
      negatives.push(`Dato Pendiente: Por confirmar si la oferta cuenta con depósito (${effectiveReqDeposits} exigido(s)).`);
    } else if (propDeposits < effectiveReqDeposits) {
      blockers.push(`Atributo Fallido (Depósitos): Depósitos/bodegas ofrecidos (${propDeposits}) son inferiores a los exigidos (${effectiveReqDeposits}). Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else {
      positives.push(`Depósitos ofrecidos (${propDeposits}) iguales o superiores a los exigidos (${effectiveReqDeposits}) — Cumplimiento Confort`);
    }
  }

  // ── FILTRO DURO 10C: Balcones Mínimos (REGLA DOCTRINAL v22.4 / v32.11) ──
  let effectiveReqBalconies = 0;
  if (requirement.hasBalcony || reqTextLow.includes("con balcon") || reqTextLow.includes("con balcón") || reqTextLow.includes("exige balcon") || reqTextLow.includes("exige balcón") || reqTextLow.includes("balcones")) {
    const mBal = reqTextLow.match(/(\d+)\s*(?:balcón|balcones|balcon)/i);
    effectiveReqBalconies = mBal ? parseInt(mBal[1], 10) : 1;
  }

  const propMentionsBal = property.hasBalcony || propRawTextLower.includes("balcon") || propRawTextLower.includes("balcón") || propRawTextLower.includes("balcones");
  const propExplicitNoBal = propRawTextLower.includes("sin balcon") || propRawTextLower.includes("sin balcón") || propRawTextLower.includes("no tiene balcon") || propRawTextLower.includes("no tiene balcón");
  let propBalconies = 0;
  if (propMentionsBal && !propExplicitNoBal) {
    const mPropBal = propRawTextLower.match(/(\d+)\s*(?:balcón|balcones|balcon)/i);
    propBalconies = mPropBal ? parseInt(mPropBal[1], 10) : (property.balconies ? Number(property.balconies) : 1);
  }

  if (effectiveReqBalconies > 0) {
    if (propExplicitNoBal) {
      blockers.push(`Atributo Fallido (Balcones): Oferta declara explícitamente que no tiene balcón. Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else if (!propMentionsBal) {
      negatives.push(`Dato Pendiente: Por confirmar si la oferta cuenta con balcón.`);
    } else if (propBalconies < effectiveReqBalconies) {
      blockers.push(`Atributo Fallido (Balcones): Balcones ofrecidos (${propBalconies}) son inferiores a los exigidos (${effectiveReqBalconies}). Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else {
      positives.push(`Balcones ofrecidos (${propBalconies}) iguales o superiores a los exigidos (${effectiveReqBalconies}) — Cumplimiento Confort`);
    }
  }

  // ── FILTRO DURO 10D: Terrazas Mínimas y Metraje (REGLA DOCTRINAL v22.4 / v31.91 / v32.11) ──
  const reqOutdoorInfo = parseOutdoorAreas(reqTextLow);
  const propOutdoorInfo = parseOutdoorAreas(propRawTextLower);

  let effectiveReqTerraces = 0;
  if (requirement.hasTerrace || reqTextLow.includes("con terraza") || reqTextLow.includes("exige terraza") || reqOutdoorInfo.hasTerrace) {
    effectiveReqTerraces = reqOutdoorInfo.terraceCount > 0 ? reqOutdoorInfo.terraceCount : 1;
  }

  const propMentionsTerr = property.hasTerrace || propRawTextLower.includes("terraza") || propOutdoorInfo.hasTerrace;
  const propExplicitNoTerr = propRawTextLower.includes("sin terraza") || propRawTextLower.includes("no tiene terraza");
  let propTerraces = 0;
  if (propMentionsTerr && !propExplicitNoTerr) {
    propTerraces = propOutdoorInfo.terraceCount > 0 ? propOutdoorInfo.terraceCount : (property.terraces ? Number(property.terraces) : 1);
  }

  if (effectiveReqTerraces > 0) {
    if (propExplicitNoTerr) {
      blockers.push(`Atributo Fallido (Terrazas): Oferta declara explícitamente que no tiene terraza. Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else if (!propMentionsTerr) {
      negatives.push(`Dato Pendiente: Por confirmar si la oferta cuenta con terraza.`);
    } else if (propTerraces < effectiveReqTerraces) {
      blockers.push(`Atributo Fallido (Terrazas): Terrazas ofrecidas (${propTerraces}) son inferiores a las exigidas (${effectiveReqTerraces}). Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else {
      // Evaluar metraje de terraza si la demanda exige un metraje mínimo
      if (reqOutdoorInfo.terraceArea && reqOutdoorInfo.terraceArea > 0) {
        const propTArea = propOutdoorInfo.terraceArea || Number((property.amenities as any)?.areaTerraza) || 0;
        if (propTArea > 0 && propTArea < reqOutdoorInfo.terraceArea) {
          blockers.push(`Atributo Fallido (Área de Terraza): El área de terraza ofertada (${propTArea} m²) es inferior a la mínima exigida (${reqOutdoorInfo.terraceArea} m²). Match Inviable (0%).`);
          return buildExplanationResult(0, blockers, positives, negatives);
        } else if (propTArea >= reqOutdoorInfo.terraceArea) {
          positives.push(`Área de terraza ofertada (${propTArea} m²) cumple la exigencia demandada (≥ ${reqOutdoorInfo.terraceArea} m²)`);
        }
      }
      positives.push(`Terrazas ofrecidas (${propTerraces}) iguales o superiores a las exigidas (${effectiveReqTerraces}) — Cumplimiento Confort`);
    }
  }

  // ── FILTRO DURO 11 v20.0: Matriz de Intencionalidad Humana (Bloqueos por Choque de Intención) ──
  const reqRawTextLower = (requirement.rawText || "").toLowerCase();

  // A. Choque de Permuta ("NO PERMUTA" vs "ENTREGO CARRO / PARTE DE PAGO")
  const propRejectsPermute = excludesPropertyExchange(propRawTextLower) ||
    propRawTextLower.includes("no se reciben vehiculos");

  const reqOffersTradeIn = requirement.tipoNegocioDeseado === "permuta" ||
    reqRawTextLower.includes("entrego carro") ||
    reqRawTextLower.includes("doy carro") ||
    reqRawTextLower.includes("recibo vehiculo") ||
    reqRawTextLower.includes("parte de pago") ||
    reqRawTextLower.includes("pelo a pelo");

  if (propRejectsPermute && reqOffersTradeIn) {
    blockers.push("Choque de Intención Negocial: La oferta especifica 'NO PERMUTA / Solo Efectivo' y la demanda busca entregar vehículo u otro bien en parte de pago.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // B. Choque de Calidad de Vida (Exige "Silencioso / Sin Vías Principales" vs "Sobre Vía Principal / Ruidoso")
  const reqDemandsQuiet = reqRawTextLower.includes("silencioso") ||
    reqRawTextLower.includes("tranquilo") ||
    reqRawTextLower.includes("nada sobre vias principales") ||
    reqRawTextLower.includes("sin vias principales") ||
    reqRawTextLower.includes("no vias principales") ||
    reqRawTextLower.includes("sin ruido");

  const propIsMainRoadNoise = propRawTextLower.includes("sobre avenida") ||
    propRawTextLower.includes("via principal") ||
    propRawTextLower.includes("frente a avenida") ||
    propRawTextLower.includes("zona de alto trafico") ||
    propRawTextLower.includes("zona ruidosa");

  if (reqDemandsQuiet && propIsMainRoadNoise) {
    blockers.push("Choque de Calidad de Vida: El comprador exige inmueble silencioso sin vías principales y la oferta está situada sobre vía principal o zona ruidosa.");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // C. Choque de Tipología Arquitectónica ("NO DUPLEX" vs "DUPLEX / 2 NIVELES") (Doctrina v22.4)
  const reqRejectsDuplex = reqRawTextLower.includes("no duplex") ||
    reqRawTextLower.includes("no dúplex") ||
    reqRawTextLower.includes("cero duplex") ||
    reqRawTextLower.includes("sin duplex") ||
    reqRawTextLower.includes("nada de duplex") ||
    reqRawTextLower.includes("sin escaleras") ||
    reqRawTextLower.includes("un solo nivel") ||
    reqRawTextLower.includes("un solo piso");

  const propIsDuplex = propRawTextLower.includes("duplex") ||
    propRawTextLower.includes("dúplex") ||
    propRawTextLower.includes("dos niveles") ||
    propRawTextLower.includes("2 niveles") ||
    propRawTextLower.includes("dos pisos") ||
    propRawTextLower.includes("2 pisos") ||
    (property.name || "").toLowerCase().includes("duplex") ||
    (property.name || "").toLowerCase().includes("dúplex");

  if (reqRejectsDuplex && propIsDuplex) {
    blockers.push("Choque de Tipología Expresa: El cliente exige expresamente 'NO DUPLEX' y el inmueble ofrecido es DÚPLEX / Dos Niveles. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // D. Choque de Nivel ("NO PRIMER PISO" vs "PISO 1")
  const reqRejectsFirstFloor = reqRawTextLower.includes("no primer piso") ||
    reqRawTextLower.includes("no 1er piso") ||
    reqRawTextLower.includes("no piso 1") ||
    reqRawTextLower.includes("piso alto");

  const propIsFirstFloor = propRawTextLower.includes("primer piso") ||
    propRawTextLower.includes("piso 1") ||
    propRawTextLower.includes("piso primero") ||
    propRawTextLower.includes("1er piso");

  if (reqRejectsFirstFloor && propIsFirstFloor && !reqRawTextLower.includes("primer piso")) {
    blockers.push("Choque de Nivel Expreso: El cliente exige expresamente 'NO PRIMER PISO' y la oferta está en Piso 1. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // E. Choque de Accesibilidad / Ascensor Obligatorio (Doctrina v25.0)
  const reqDemandsElevator = reqRawTextLower.includes("con ascensor") ||
    reqRawTextLower.includes("exige ascensor") ||
    reqRawTextLower.includes("obligatorio ascensor") ||
    reqRawTextLower.includes("adulto mayor") ||
    reqRawTextLower.includes("tercera edad") ||
    reqRawTextLower.includes("discapacidad") ||
    reqRawTextLower.includes("no escaleras");

  const propNoElevator = propRawTextLower.includes("sin ascensor") ||
    propRawTextLower.includes("no tiene ascensor") ||
    propRawTextLower.includes("por escaleras") ||
    propRawTextLower.includes("acceso por escaleras");

  if (reqDemandsElevator && propNoElevator) {
    blockers.push("Choque de Accesibilidad: El cliente exige obligatoriamente ASCENSOR (por edad/movilidad) y el inmueble ofrecido es por ESCALERAS / Sin Ascensor. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // F. Choque de Orientación Visual (Exige "Exterior" vs "Interior") (Doctrina v25.0 / v31.85)
  const reqDemandsExterior = /\b(?:exterior|solo\s*exterior|estrictamente\s*exterior|nada\s*interior|cero\s*interior|no\s*interior)\b/i.test(reqRawTextLower) ||
    requirement.caracteristicasDeseadas?.interiorExterior === "Exterior";

  const propIsInterior = /\b(?:es\s*interior|vista\s*interior|apartamento\s*interior|apto\s*interior|inmueble\s*interior)\b/i.test(propRawTextLower) &&
    !/\b(?:vista\s*exterior|apartamento\s*exterior|apto\s*exterior|piso\s*\d+\s*exterior)\b/i.test(propRawTextLower);

  if (reqDemandsExterior && propIsInterior) {
    blockers.push("Choque de Orientación Visual: El cliente exige expresamente 'EXTERIOR' y el inmueble ofrecido es de tipología INTERIOR. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // G. Regla Doctrinal de Tercería Inmobiliaria (50/50 y Standby Directo Vecy v31.72)
  const propNoTerceria = property.aceptaTerceria === false ||
    property.standByDirectoVecy === true ||
    /\b(?:no\s*tercer[ií]a|no\s*tercerias|sin\s*tercer[ií]a|no\s*se\s*acepta\s*tercer[ií]a|comisi[oó]n\s*50[-/]50\s*no\s*tercer[ií]a|solo\s*50[-/]50|no\s*intermediarios|directo\s*con\s*captador)\b/i.test(propRawTextLower);

  const reqIsThirdPartyBroker = requirement.origenTipo === "grupo_externo" &&
    /\b(?:colega|inmobiliaria|asesor|br[oó]ker|punta|compartir|50[-/]50|comisi[oó]n)\b/i.test(reqRawTextLower);

  if (propNoTerceria && reqIsThirdPartyBroker) {
    blockers.push("Standby Directo Vecy (Regla Doctrinal 50/50 No Tercería): La oferta estipula expresamente 'NO TERCERÍA / Solo 50-50 Directo'. La demanda proviene de un intermediario externo solicitando comisión compartida, lo que fragmentaría la punta de Vecy. Match puesto en STANDBY para cierre directo por Vecy Bienes Raíces (0% Match Público).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // H. Choque de Distribución: Estudio / Star de TV Obligatorio (Doctrina v31.72)
  const reqRequiresStudyObligatory = /\b(?:con\s*estudio\s*obligatorio|estudio\s*obligatorio|exige\s*estudio|estudio\s*indispensable|estudio\s*ojal[aá]\s*cerrado)\b/i.test(reqRawTextLower) ||
    requirement.caracteristicasDeseadas?.estudio === "obligatorio";

  const propHasStudy = /\b(?:estudio|star\s*de\s*tv|estar\s*de\s*tv|sala\s*de\s*tv|estudio\s*independiente|zona\s*de\s*estudio|hall\s*de\s*alcobas)\b/i.test(propRawTextLower) ||
    Boolean(property.caracteristicas?.estudio) ||
    Boolean((property as any).hasStudy);

  if (reqRequiresStudyObligatory && !propHasStudy) {
    blockers.push("Choque de Distribución Arquitectónica: La demanda exige ESTUDIO OBLIGATORIO / Estar de TV indispensable y la oferta no cuenta con estudio ni sala de TV. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // I. Choque de Nivel: Piso Mínimo Exigido (Doctrina v31.72)
  const reqMinFloorMatch = reqRawTextLower.match(/(?:unicamente\s*ven\s*opciones\s*del\s*piso|del\s*piso|piso|pisos)\s*(\d{1,2})\s*(?:hacia\s*arriba|en\s*adelante|o\s*superior|\+|\s*mas)\b/i);
  const reqMinFloor = reqMinFloorMatch ? parseInt(reqMinFloorMatch[1], 10) : (requirement.caracteristicasDeseadas?.pisoMinimo || null);

  let propFloor: number | null = null;
  if (property.floor !== undefined && property.floor !== null && !isNaN(Number(property.floor))) {
    propFloor = Number(property.floor);
  } else {
    const propFloorMatch = propRawTextLower.match(/\bpiso\s*(\d{1,2})\b/i);
    if (propFloorMatch) {
      propFloor = parseInt(propFloorMatch[1], 10);
    } else if (/\b(?:primer\s*piso|piso\s*primero|1er\s*piso)\b/i.test(propRawTextLower)) {
      propFloor = 1;
    }
  }

  if (reqMinFloor && propFloor !== null && propFloor < reqMinFloor) {
    blockers.push(`Choque de Nivel / Altura: La demanda exige estrictamente piso ${reqMinFloor} o superior y la oferta está ubicada en piso ${propFloor}. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // J. Choque de Orientación Visual y Luminosidad (Doctrina v31.72)
  const reqDemandsHighLight = /\b(?:muy\s*luminoso|muy\s*iluminado|exterior\s*muy\s*iluminado|vista\s*exterior\s*agradable|vista\s*panor[aá]mica)\b/i.test(reqRawTextLower);
  if (reqDemandsHighLight && propIsInterior) {
    blockers.push("Choque de Confort Lumínico: El cliente exige expresamente inmueble muy luminoso / con vista agradable exterior y la oferta es de tipología interior. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // N. Detección Temprana de Antigüedad para Guillotinas Cualitativas
  let earlyPropAge = property.antiguedadAnos != null ? Number(property.antiguedadAnos) : -1;
  if (earlyPropAge < 0 && property.yearBuilt != null) {
    earlyPropAge = new Date().getFullYear() - Number(property.yearBuilt);
  }
  if (earlyPropAge < 0 && property.rawText) {
    const mPropAge = property.rawText.toLowerCase().match(/(?:edificio\s*de|antigüedad|antiguedad|tiene)\s*(\d{1,2})\s*años/i)
      || property.rawText.toLowerCase().match(/(\d{1,2})\s*años\s*(?:de\s*)?(?:antigüedad|construido|edificio)/i);
    if (mPropAge) earlyPropAge = parseInt(mPropAge[1], 10);
  }

  // K. Choque de Tipología de Cocina (Cerrada vs Abierta / Tipo Americana / Tipo Isla) (Doctrina v31.80 / v31.85 / v31.87)
  const reqKitchenClosed = /\b(?:cocinas?\s*cerradas?|cocinas?\s*tradicional(?:es)?|cocinas?\s*independiente(?:s)?|cerrada\s*indispensable|cocinas?\s*no\s*abierta(?:s)?)\b/i.test(reqRawTextLower) ||
    requirement.caracteristicasDeseadas?.cocina === "Cerrada";
  const reqKitchenOpen = /\b(?:cocinas?\s*abiertas?|cocinas?\s*americanas?|cocinas?\s*tipo\s*americana|tipo\s*isla|cocinas?\s*tipo\s*isla|cocinas?\s*integradas?|aman\s*(?:las\s*)?cocinas?\s*abiertas?|les\s*encantan?\s*(?:las\s*)?cocinas?\s*abiertas?|quieren\s*cocinas?\s*abiertas?|prefieren\s*cocinas?\s*abiertas?)\b/i.test(reqRawTextLower) ||
    requirement.caracteristicasDeseadas?.cocina === "Abierta" || requirement.caracteristicasDeseadas?.cocina === "Abierta tipo Isla" || requirement.caracteristicasDeseadas?.cocina === "Americana";

  const propKitchenClosed = /\b(?:cocinas?\s*cerradas?|cocinas?\s*independiente(?:s)?|cocinas?\s*tradicional(?:es)?)\b/i.test(propRawTextLower) ||
    property.amenities?.cocina === "Cerrada";
  const propKitchenOpen = /\b(?:cocinas?\s*abiertas?|cocinas?\s*tipo\s*isla|tipo\s*isla|cocinas?\s*americanas?|cocinas?\s*tipo\s*americana|cocinas?\s*integradas?|cocinas?\s*abiertas?\s*modernas?)\b/i.test(propRawTextLower) ||
    property.amenities?.cocina === "Abierta" || property.amenities?.cocina === "Abierta tipo Isla" || property.amenities?.cocina === "Americana";

  if (reqKitchenClosed && propKitchenOpen && !propKitchenClosed) {
    blockers.push("Choque de Tipología de Cocina: La demanda exige estrictamente COCINA CERRADA y la oferta cuenta con COCINA ABIERTA / Tipo Americana. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (reqKitchenOpen && propKitchenClosed && !propKitchenOpen) {
    blockers.push("Choque de Tipología de Cocina: La demanda exige COCINA ABIERTA / Tipo Americana y la oferta cuenta con COCINA CERRADA tradicional independiente. Match Inviable (0%).");
    return buildExplanationResult(0, blockers, positives, negatives);
  }
  if (reqKitchenOpen && !propKitchenOpen && earlyPropAge >= 25) {
    blockers.push(`Choque de Tipología de Cocina: La demanda exige COCINA ABIERTA y la oferta es un inmueble antiguo de ${earlyPropAge} años con cocina tradicional cerrada sin remodelar. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // L. Choque de Cuarto de Servicio: CBS Indispensable insatisfecho (Doctrina v31.80)
  const reqRequiresCBSMandatory = /\b(?:cbs\s*(?:indispensable|obligatorio|si\s*o\s*si|innegociable|excluyente)|cuarto\s*(?:de\s*)?servicio\s*(?:indispensable|obligatorio|si\s*o\s*si|innegociable|excluyente)|exige\s*cbs)\b/i.test(reqRawTextLower) ||
    (requirement as any).demandsCBSMandatory === true;

  const propHasCBS = Boolean(property.caracteristicas?.cbs) ||
    Boolean((property as any).hasServiceRoom) ||
    Boolean(property.amenities?.cuartoBanoServicio && String(property.amenities?.cuartoBanoServicio).toLowerCase().includes("cuarto")) ||
    /\b(?:cbs|cuarto\s*(?:de\s*)?servicio|alcoba\s*(?:de\s*)?servicio|cuarto\s*y\s*baño\s*de\s*servicio|cuarto\s*y\s*bano\s*de\s*servicio|habitaci[oó]n\s*de\s*servicio)\b/i.test(propRawTextLower);

  const propOnlyServiceBath = !propHasCBS && /\b(?:baño\s*de\s*servicio|bano\s*de\s*servicio)\b/i.test(propRawTextLower);

  if (reqRequiresCBSMandatory && (!propHasCBS || propOnlyServiceBath)) {
    blockers.push("Choque de Distribución (CBS Indispensable): La demanda exige estrictamente CUARTO Y BAÑO DE SERVICIO (CBS) y la oferta no dispone de habitación de servicio" + (propOnlyServiceBath ? " (solo cuenta con baño de servicio)." : ". Match Inviable (0%)."));
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // M. Choque de Disponibilidad Temporal Incompatible (Para Ya vs Entrega Diferida / Meses Vista) (Doctrina v31.80)
  const reqDemandsImmediate = /\b(?:para\s*ya|arriendo\s*para\s*ya|inmediat[oa]|urgente|lo\s*antes\s*posible|este\s*mes|entrega\s*inmediata|disponibilidad\s*inmediata|ingreso\s*inmediato|mudanza\s*inmediata)\b/i.test(reqRawTextLower);
  const propHasDeferredAvailability = propRawTextLower.match(/\b(?:disponible\s*(?:para|a\s*partir\s*de|desde|en)?|desocupan?\s*(?:el|en)?|entrega\s*(?:para|a\s*partir\s*de|en)?)\s*(?:finales\s*de|mediados\s*de|principios\s*de)?\s*(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|nov\.?|dic\.?|ene\.?|feb\.?|mar\.?|abr\.?|may\.?|jun\.?|jul\.?|ago\.?|sep\.?|oct\.?|\d{1,2}\s*de\s*[a-z]+)\b/i);

  if (reqDemandsImmediate && propHasDeferredAvailability && !/\b(?:disponible\s*ya|disponibilidad\s*inmediata|desocupado|vac[ií]o)\b/i.test(propRawTextLower)) {
    blockers.push(`Choque de Disponibilidad Temporal: La demanda exige arriendo/entrega 'PARA YA' (Inmediata) y la oferta está '${propHasDeferredAvailability[0].trim()}'. Desfase temporal incompatible. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // O. Choque de Estado Físico y Modernidad: Demanda busca Moderno/Estrenar vs Oferta Para Remodelar/Antigua (Doctrina v31.85)
  const reqDemandsModern = /\b(?:moderno|modernos|acabados\s*modernos|bonito,\s*moderno)\b/i.test(reqRawTextLower);
  const propNeedsRemodel = /\b(?:para\s*remodelar|potencial\s*de\s*remodelaci[oó]n|remodelar|para\s*actualizar|original)\b/i.test(propRawTextLower);

  if (requiresNewProperty(reqRawTextLower)) {
    if (earlyPropAge > 0 || /\b(?:usad[oa]|remodelad[oa])\b/i.test(propRawTextLower)) {
      blockers.push("La demanda exige estrenar. La oferta es usada o remodelada.");
      return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList);
    }
    if (!requiresNewProperty(propRawTextLower)) {
      blockers.push("Falta confirmar si el inmueble está para estrenar.");
      return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList, {
        side: "offer", question: "¿El inmueble está para estrenar o ya ha sido ocupado?",
      });
    }
  }

  if (reqDemandsModern && (propNeedsRemodel || earlyPropAge >= 25)) {
    blockers.push(`Choque de Estado Físico y Modernidad: La demanda busca un inmueble moderno y la oferta es antigua o requiere remodelación. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // P. Choque por Adecuación para Carro Eléctrico (Doctrina v31.85 / v31.87)
  const reqWantsElectricCar = /\b(?:carro\s*el[eé]ctrico|veh[ií]culo\s*el[eé]ctrico|electrolinera|carga\s*el[eé]ctrica|toma\s*el[eé]ctric\w*)\b/i.test(reqRawTextLower) ||
    Boolean((requirement.caracteristicasDeseadas as any)?.carro_electrico);
  const propMentionsElectricCar = /\b(?:carro\s*el[eé]ctrico|veh[ií]culo\s*el[eé]ctrico|electrolinera|carga\s*el[eé]ctrica|toma\s*el[eé]ctric\w*)\b/i.test(propRawTextLower) ||
    Boolean(property.amenities?.carro_electrico);

  if (reqWantsElectricCar && !propMentionsElectricCar) {
    blockers.push(`Choque de Infraestructura para Vehículo Eléctrico: La demanda solicita capacidad o adecuación para carro eléctrico, y el inmueble ofrecido (${earlyPropAge >= 0 ? earlyPropAge + ' años' : 'edificio'}) no certifica infraestructura ni tomas de carga eléctrica. Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives);
  }

  // Auditoría de tipo de garaje (independiente vs lineal) v20.0 / v31.87
  const propGarageType = (property.garageType || "").toLowerCase();
  const reqGarageTypeRaw = (requirement.rawText || "").toLowerCase();
  const reqWantsIndependent = reqGarageTypeRaw.includes("independiente") || reqGarageTypeRaw.includes("libre") || reqGarageTypeRaw.includes("no lineal");

  let garageComfortPenalty = 0;
  if (reqGarages > 0 && pGarages >= reqGarages) {
    if (reqWantsIndependent && (propGarageType === "lineal" || propRawTextLower.includes("lineal") || propRawTextLower.includes("servidumbre"))) {
      blockers.push(`Choque de Tipología de Parqueadero: El demandante exige garajes INDEPENDIENTES y la oferta cuenta con garajes lineales / servidumbre. Match Inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    } else if (propGarageType === "independiente" && pGarages > reqGarages) {
      garageComfortPenalty = 2; // bono de excedente independiente
      positives.push(`✅ Excedente de parqueaderos independientes (${pGarages} ofrecidos vs ${reqGarages} requeridos) — Bono de confort`);
    } else if (propGarageType === "lineal" && pGarages >= reqGarages) {
      negatives.push(`ℹ️ Parqueadero(s) lineales/servidumbre — requiere mover vehículos para acceder.`);
    }
  }

  // Q. Choque de Seguridad 24/7 vs Edificio Automatizado / Conserje / Sin Vigilancia (Doctrina v31.90)
  const reqDemands24h = demands24hSecurity(reqRawTextLower) || demands24hSecurity((requirement as any).notes || "") || demands24hSecurity(String((requirement.caracteristicasDeseadas as any)?.seguridad || ""));
  if (reqDemands24h) {
    const propSecCombinedText = propRawTextLower + " " + (property.description || "") + " " + String((property.amenities as any)?.seguridad || "");
    const propSecType = parseSecurityType(propSecCombinedText);
    if (propSecType === "automated") {
      blockers.push("Choque de Seguridad y Vigilancia: La demanda exige estrictamente SEGURIDAD / VIGILANCIA 24 HORAS y la oferta es un EDIFICIO AUTOMATIZADO / CONSERJE (sin celaduría presencial permanente 24/7). Match Inviable (0%).");
      return buildExplanationResult(0, blockers, positives, negatives);
    } else if (propSecType === "none") {
      blockers.push("Choque de Seguridad y Vigilancia: La demanda exige estrictamente SEGURIDAD / VIGILANCIA 24 HORAS y la oferta NO certifica vigilancia 24 horas ni portería permanente. Match Inviable (0%).");
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  }

  // Auditoría de Confort Técnico, Vistas y Luz Natural (Doctrina v25.0)
  const reqWantsLightAir = reqRawTextLower.includes("luz natural") ||
    reqRawTextLower.includes("ventilacion natural") ||
    reqRawTextLower.includes("vista panoramica") ||
    reqRawTextLower.includes("vista a la ciudad") ||
    reqRawTextLower.includes("vista a la montana") ||
    reqRawTextLower.includes("vista a cerros") ||
    reqRawTextLower.includes("vista verde") ||
    reqRawTextLower.includes("frente a parque") ||
    reqRawTextLower.includes("iluminacion") ||
    reqRawTextLower.includes("iluminado") ||
    reqRawTextLower.includes("esquinero") ||
    reqRawTextLower.includes("sol de manana") ||
    reqRawTextLower.includes("sol de tarde");

  const propHasLightAir = propRawTextLower.includes("luz natural") ||
    propRawTextLower.includes("ventilacion natural") ||
    propRawTextLower.includes("vista panoramica") ||
    propRawTextLower.includes("vista a la ciudad") ||
    propRawTextLower.includes("vista a la montana") ||
    propRawTextLower.includes("vista a cerros") ||
    propRawTextLower.includes("vista verde") ||
    propRawTextLower.includes("frente a parque") ||
    propRawTextLower.includes("iluminado") ||
    propRawTextLower.includes("exterior") ||
    propRawTextLower.includes("esquinero") ||
    propRawTextLower.includes("sol de manana") ||
    propRawTextLower.includes("sol de tarde");

  let lightAirBonus = false;
  if (reqWantsLightAir && propHasLightAir) {
    lightAirBonus = true;
    positives.push(`✨ Confort Técnico & Visual Coincidente: Inmueble con excelente iluminación, vista privilegiada / panorámica / verde (+15 pts)`);
  }

  // Auditoría de Climatización y Chimeneas (Gas / Leña / Bioetanol)
  const reqWantsFireplace = reqRawTextLower.includes("chimenea");
  const propHasFireplace = propRawTextLower.includes("chimenea") || propRawTextLower.includes("a gas") || propRawTextLower.includes("a lena") || propRawTextLower.includes("bioetanol") || propRawTextLower.includes("alcohol");
  if (reqWantsFireplace && propHasFireplace) {
    positives.push(`🔥 Climatización & Calidez: Cuenta con chimenea compatible (gas / leña / bioetanol)`);
  }

  // Auditoría de Distribución y Ambientes (Sala-Comedor Independiente)
  const reqWantsIndependentLiving = reqRawTextLower.includes("sala independiente") || reqRawTextLower.includes("comedor independiente") || reqRawTextLower.includes("sala y comedor independiente");
  const propHasIndependentLiving = propRawTextLower.includes("sala independiente") || propRawTextLower.includes("comedor independiente") || propRawTextLower.includes("sala y comedor independiente") || propRawTextLower.includes("ambientes separados");
  if (reqWantsIndependentLiving && propHasIndependentLiving) {
    positives.push(`🛋️ Distribución Espacial: Sala y comedor independientes con ambientes diferenciados`);
  }

  // Auditoría de Zonas Comunes & Club House (Piscina, Gym, Zonas Verdes, Seguridad 24/7)
  const reqWantsClubHouse = reqRawTextLower.includes("club house") || reqRawTextLower.includes("piscina") || reqRawTextLower.includes("gimnasio") || reqRawTextLower.includes("zonas verdes") || reqRawTextLower.includes("vigilancia 24");
  const propHasClubHouse = propRawTextLower.includes("club house") || propRawTextLower.includes("piscina") || propRawTextLower.includes("gimnasio") || propRawTextLower.includes("zonas verdes") || propRawTextLower.includes("vigilancia 24") || propRawTextLower.includes("porteria 24");
  if (reqWantsClubHouse && propHasClubHouse) {
    positives.push(`🏊 Amenidades & Seguridad: Conjunto / Edificio con Club House, zonas húmedas/verdes y vigilancia 24/7`);
  }

  // Auditoría de Entorno Urbano & Cercanías (Comercio, Hospitales, Transporte Masivo)
  const reqWantsNearTransport = reqRawTextLower.includes("transmilenio") || reqRawTextLower.includes("transporte") || reqRawTextLower.includes("centros comerciales") || reqRawTextLower.includes("hospitales") || reqRawTextLower.includes("clinicas");
  const propHasNearTransport = propRawTextLower.includes("transmilenio") || propRawTextLower.includes("estacion") || propRawTextLower.includes("centros comerciales") || propRawTextLower.includes("hospitales") || propRawTextLower.includes("clinicas") || propRawTextLower.includes("vias de acceso");
  if (reqWantsNearTransport && propHasNearTransport) {
    positives.push(`🚇 Conectividad & Servicios: Excelente ubicación cercana a transporte masivo, comercio y centros de salud`);
  }

  // Auditoría de Tipologías Especiales (Casas, Fincas, Bodegas, Oficinas, Locales)
  if (propType === "warehouse") {
    if (propRawTextLower.includes("triple altura") || propRawTextLower.includes("muelle") || propRawTextLower.includes("trifasica") || propRawTextLower.includes("tonelada")) {
      positives.push(`🏭 Especificaciones Industriales: Cuenta con altura libre, muelle de carga y capacidad eléctrica trifásica`);
    }
  } else if (propType === "farm") {
    if (propRawTextLower.includes("piscina") || propRawTextLower.includes("kiosko") || propRawTextLower.includes("bbq") || propRawTextLower.includes("mayordomo") || propRawTextLower.includes("nacimiento")) {
      positives.push(`🌳 Dotación Campestre: Finca con casa de mayordomo, quiosco BBQ, piscina o fuentes hídricas`);
    }
  } else if (propType === "commercial" || propType === "office") {
    if (propRawTextLower.includes("vitrina") || propRawTextLower.includes("bateria") || propRawTextLower.includes("habilitacion") || propRawTextLower.includes("trafico")) {
      positives.push(`💼 Vocación Comercial / Corporativa: Excelente vitrina, alto flujo peatonal y batería de servicios`);
    }
  }


  // ── PONDERACIÓN v20.0: Compatibilidad Humana de Alta Inferencia ──────────────
  // Distribución de 100 pts:
  //   Tipo Inmueble  15 | Tipo Negocio 15 | Ubicación 20 | Presupuesto 15
  //   Área           10 | Habitaciones 10 | Baños      4  | Parqueaderos 4
  //   Estrato         3 | Antigüedad   4  = 100 ✅
  let earnedPoints = 0;
  const totalPossible = 100;

  // 1. Tipo Inmueble (15 pts) — pasó filtro duro
  earnedPoints += 15;

  // 2. Tipo Negocio (15 pts) — pasó filtro duro
  earnedPoints += 15;

  // 3. Ubicación (20 pts)
  earnedPoints += Math.round((geoResult.score / 25) * 20);

  // 4. Presupuesto (15 pts) — bifurcado por tipo de negocio
  const reqBizForScore = reqBiz.toLowerCase();
  const isReqRentForScore = reqBizForScore.includes("arriendo");
  const isReqSaleForScore = reqBizForScore.includes("venta") || reqBizForScore.includes("permuta");

  const isIndividualParkingScore = effectivePropType === "parking" || effectiveReqType === "parking";
  let effectivePrice = price;
  if (isReqRentForScore) {
    const rp = property.rentPrice ? parseFloat(String(property.rentPrice)) : 0;
    if (rp > 0) effectivePrice = rp;
    else if (price > 0 && price < 100_000_000) effectivePrice = price;
  } else if (isReqSaleForScore) {
    const minSaleThreshold = isIndividualParkingScore ? 5_000_000 : 30_000_000;
    if (effectivePrice < minSaleThreshold) {
      effectivePrice = 0; // en ventas, valores menores al mínimo comercial son cuotas de administración o N/E
    }
  }

  if (budgetMax > 0) {
    if (effectivePrice > 0) {
      if (budgetMin > 0) {
        if (effectivePrice >= budgetMin && effectivePrice <= budgetMax) {
          earnedPoints += 15;
          positives.push(`💰 Precio óptimo: $${effectivePrice.toLocaleString()} dentro del rango solicitado ($${budgetMin.toLocaleString()} - $${budgetMax.toLocaleString()})`);
        } else if (effectivePrice < budgetMin && effectivePrice >= budgetMin * 0.90) {
          earnedPoints += 12;
          positives.push(`💰 Oportunidad: precio $${effectivePrice.toLocaleString()} ligeramente por debajo del rango ($${budgetMin.toLocaleString()})`);
        } else if (effectivePrice <= budgetMax * 1.01) {
          earnedPoints += 13;
        } else {
          negatives.push(`Precio $${effectivePrice.toLocaleString()} fuera del rango de presupuesto`);
        }
      } else {
        const ratio = effectivePrice / budgetMax;
        if (ratio >= 0.95 && ratio <= 1.0) {
          earnedPoints += 15;
          positives.push(`💰 Presupuesto óptimo (95-100%): precio $${effectivePrice.toLocaleString()} coincide plenamente con el segmento buscado ($${budgetMax.toLocaleString()})`);
        } else if (ratio >= 0.90 && ratio < 0.95) {
          earnedPoints += 12;
          positives.push(`💰 Oportunidad favorable (90-95%): precio $${effectivePrice.toLocaleString()} (${Math.round(ratio * 100)}% del presupuesto máx $${budgetMax.toLocaleString()})`);
        } else if (effectivePrice <= budgetMax * 1.01) {
          earnedPoints += 13;
        } else {
          negatives.push(`Precio $${effectivePrice.toLocaleString()} fuera del rango de presupuesto admisible (piso 90% = $${Math.round(budgetMax * 0.90).toLocaleString()})`);
        }
      }
    } else {
      negatives.push("Presupuesto no especificado en la oferta (N/E)");
    }
  } else {
    earnedPoints += 10; // sin restricción de presupuesto → crédito neutral
  }

  // 5. Área v27.4 — Mínimo Exigido con Tolerancia 0% (10 pts)
  if (reqAreaMin > 0) {
    if (propArea > 0) {
      if (propArea >= reqAreaMin) earnedPoints += 10;
    } else {
      negatives.push("Área no especificada en la oferta (N/E)");
    }
  } else {
    earnedPoints += 7; // demanda sin restricción de área → crédito neutral
  }


  // 6. Habitaciones (10 pts — Guillotina Estricta v33.57)
  const targetReqBeds = effectiveReqBeds > 0 ? effectiveReqBeds : reqBedrooms;
  if (targetReqBeds > 0) {
    if (pBedrooms >= 0) {
      if (pBedrooms === targetReqBeds) earnedPoints += 10;
      else negatives.push(`Habitaciones (${pBedrooms}) no coinciden exactamente con las requeridas (${targetReqBeds})`);
    } else {
      negatives.push("Habitaciones no especificadas en la oferta (N/E)");
    }
  } else {
    earnedPoints += 7; // sin restricción → crédito neutral
  }

  // 7. Baños (4 pts — redistribuido desde 5)
  if (reqBathrooms > 0) {
    if (pBathrooms >= 0) {
      if (pBathrooms >= reqBathrooms) earnedPoints += 4;
      else negatives.push(`Baños (${pBathrooms}) inferiores a los requeridos (${reqBathrooms})`);
    } else {
      negatives.push("Baños no especificados en la oferta (N/E)");
    }
  } else {
    earnedPoints += 3; // crédito neutral
  }

  // 8. Parqueaderos v20.0 — Auditoría de Confort (4 pts — redistribuido desde 5)
  if (reqGarages > 0) {
    if (pGarages >= 0) {
      if (pGarages >= reqGarages) {
        if (garageComfortPenalty === 1) {
          // Parqueaderos lineales cuando se piden independientes → 40% del atributo
          earnedPoints += Math.round(4 * 0.40);
        } else if (garageComfortPenalty === 2) {
          // Excedente de independientes → 4 pts + bono de confort (ya contabilizado en positives)
          earnedPoints += 4;
        } else {
          earnedPoints += 4;
        }
      } else {
        negatives.push(`Parqueaderos (${pGarages}) inferiores a los requeridos (${reqGarages})`);
      }
    } else {
      negatives.push("Parqueaderos no especificados en la oferta (N/E)");
    }
  } else {
    earnedPoints += 3; // crédito neutral
  }

  // 9. Estrato (3 pts — redistribuido para dar espacio a antigüedad)
  if (reqEstratoList.length > 0 && pEstrato >= 1) {
    if (reqEstratoList.includes(pEstrato)) earnedPoints += 3;
    // Si no coincide ya lo bloqueó el filtro duro anterior
  } else if (pEstrato >= 1) {
    earnedPoints += 3; // Demanda flexible: crédito por transparencia de estrato en la oferta
  } else {
    earnedPoints += 2; // crédito neutral
  }

  // 10. Antigüedad / Año de Construcción (4 pts) ─────────────────
  let reqAntiguedadMax = requirement.antiguedadMax != null ? Number(requirement.antiguedadMax) : -1;
  if (reqAntiguedadMax < 0 && requirement.rawText) {
    const mAntig = requirement.rawText.toLowerCase().match(/(?:máximo|max|hasta)\s*(\d{1,2})\s*años?\s*(?:de\s*)?(?:construido|construccion|construcción|antigüedad|antiguedad)?/i)
      || requirement.rawText.toLowerCase().match(/(\d{1,2})\s*años?\s*(?:de\s*)?(?:construido|antigüedad)/i);
    if (mAntig) {
      reqAntiguedadMax = parseInt(mAntig[1], 10);
    }
  }

  const propAntiguedadAnos = property.antiguedadAnos != null ? Number(property.antiguedadAnos) : -1;
  const propYearBuilt = property.yearBuilt != null ? Number(property.yearBuilt) : -1;

  let propAge = propAntiguedadAnos;
  if (propAge < 0 && propYearBuilt > 0) {
    propAge = new Date().getFullYear() - propYearBuilt;
  }
  if (propAge < 0 && property.rawText) {
    const mPropAge = property.rawText.toLowerCase().match(/(?:edificio\s*de|antigüedad|antiguedad|tiene)\s*(\d{1,2})\s*años/i)
      || property.rawText.toLowerCase().match(/(\d{1,2})\s*años\s*(?:de\s*)?(?:antigüedad|construido)/i);
    if (mPropAge) {
      propAge = parseInt(mPropAge[1], 10);
    }
  }

  if (reqAntiguedadMax >= 0 && propAge >= 0) {
    if (propAge <= reqAntiguedadMax) {
      earnedPoints += 4;
      positives.push(`✅ Antigüedad: ${propAge} años (máximo pedido: ${reqAntiguedadMax} años)`);
    } else {
      blockers.push(`Antigüedad del inmueble (${propAge} años) SUPERA el máximo exigido de (${reqAntiguedadMax} años). Match inviable (0%).`);
      return buildExplanationResult(0, blockers, positives, negatives);
    }
  } else if (reqAntiguedadMax < 0 && propAge >= 0) {
    earnedPoints += 3;
    if (propAge > 0) positives.push(`ℹ️ Antigüedad de la oferta: ${propAge} años (sin restricción por la demanda)`);
  } else {
    earnedPoints += 2;
  }

  // 10. Intersección Semántica de Comodidades (Vestier 100%, Balcón/Terraza 70%, Entorno 100%/80%)
  const semRes = evaluarInterseccionComodidadesSemanticas(requirement, property);
  if (semRes.positives.length > 0) {
    positives.push(...semRes.positives);
  }

  // Aplicación de Pesos de Afinidad Profunda (v20.0 Big Tech Weights)
  if (garageComfortPenalty === 1) {
    earnedPoints -= 30; // Castigo duro por servidumbre (-30 pts)
  }
  if (lightAirBonus) {
    earnedPoints += 15; // Bono de confort por luz/ventilación (+15 pts)
  }

  // ── ESTADÍSTICA Y TABULACIÓN DOCTRINAL DE MATCH VECY ──
  // 1. Si cualquiera de los 5 primeros campos en duro NO COINCIDE 100% (no está en verde) -> 0% (SACADO DE ALLÍ)
  if (blockers.length > 0) {
    return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList);
  }

  // 2. Con los 5 campos en duro 100% en VERDE, calculamos la completitud BILATERAL de los campos de ahí hacia abajo:
  // Si a la demanda le faltan tanto presupuesto como área Y habitaciones (demanda totalmente ciega), es inviable
  const hasCoreDemandSpec = (budgetMaxCheck > 0 || isReqOpenBudget) && (hasReqArea || hasReqBedrooms);
  if (!hasCoreDemandSpec && missingReqFields.length >= 4) {
    blockers.push(`Demanda incompleta: a la demanda le faltan especificaciones cuantitativas esenciales (${missingReqFields.join(", ")}). Match Inviable (0%).`);
    return buildExplanationResult(0, blockers, positives, negatives, false, missingFieldsList);
  }

  const matchCategoryGroup = getPropertyCategoryGroup(effectiveReqType || effectivePropType);
  const hasAnyValidPropPrice = price > 0 || effectivePrice > 0 || (property.rentPrice && parseFloat(String(property.rentPrice)) > 0);

  let totalDownstreamSpecs = 8;
  let filledDownstreamSpecs = 0;

  if (matchCategoryGroup === "land") {
    // Lotes / Terrenos: evaluar Precio/Presupuesto, Área y Contexto/Uso/Estrato (sin penalizar habitaciones ni administración)
    totalDownstreamSpecs = 3;
    if ((hasAnyValidPropPrice && budgetMaxCheck > 0) || isReqOpenBudget) filledDownstreamSpecs++;
    if (propArea > 0 && hasReqArea) filledDownstreamSpecs++;
    if (pEstrato > 0 || propTextClean.length >= 25 || Boolean(property.addressLocality)) filledDownstreamSpecs++;
  } else if (matchCategoryGroup === "office_consultorio" || matchCategoryGroup === "commercial_warehouse") {
    // Oficinas, Consultorios, Locales y Bodegas: NO requieren habitaciones; evalúan Precio, Área, Baños/Parqueaderos, Admin/Estrato/Antigüedad
    totalDownstreamSpecs = 6;
    if ((hasAnyValidPropPrice && budgetMaxCheck > 0) || isReqOpenBudget) filledDownstreamSpecs++;
    if (propArea > 0 && hasReqArea) filledDownstreamSpecs++;
    if ((pBathrooms > 0 && hasReqBathrooms) || (!hasReqBathrooms && pBathrooms >= 0)) filledDownstreamSpecs++;
    if ((pGarages > 0 && hasReqGarages) || (!hasReqGarages && pGarages >= 0)) filledDownstreamSpecs++;
    if ((pAdminFee > 0 || /administraci[oó]n|admon|admin/i.test(property.rawText || "")) && hasReqAdmin) filledDownstreamSpecs++;
    else if (pAdminFee > 0 || !hasReqAdmin) filledDownstreamSpecs += 0.5;
    if (pEstrato > 0 || propAge >= 0) filledDownstreamSpecs += 0.5;
    if (propAge >= 0 || propTextClean.length >= 30) filledDownstreamSpecs += 1;
  } else if (matchCategoryGroup === "rural_farm" || matchCategoryGroup === "building_hotel") {
    // Fincas, Edificios y Hoteles: evalúan Precio, Área, Baños/Habitaciones (si aplican) y Contexto
    totalDownstreamSpecs = 4;
    if ((hasAnyValidPropPrice && budgetMaxCheck > 0) || isReqOpenBudget) filledDownstreamSpecs++;
    if (propArea > 0 && hasReqArea) filledDownstreamSpecs++;
    if ((pBathrooms > 0 && hasReqBathrooms) || (!hasReqBathrooms && pBathrooms > 0)) filledDownstreamSpecs++;
    else if (!hasReqBathrooms) filledDownstreamSpecs += 0.5;
    if ((pBedrooms > 0 && hasReqBedrooms) || (!hasReqBedrooms && (propAge >= 0 || pGarages >= 0 || propTextClean.length >= 30))) filledDownstreamSpecs++;
  } else {
    // Residencial (Apartamentos, Casas, Lofts, Cabañas): 8 criterios doctrinales exactos
    totalDownstreamSpecs = 8;
    // 1. Precio / Presupuesto
    if ((hasAnyValidPropPrice && budgetMaxCheck > 0) || isReqOpenBudget) filledDownstreamSpecs++;
    // 2. Admin Fee
    if ((pAdminFee > 0 || /administraci[oó]n|admon|admin/i.test(property.rawText || "")) && hasReqAdmin) filledDownstreamSpecs++;
    else if (pAdminFee > 0) filledDownstreamSpecs += 0.5;
    // 3. Área Total
    if (propArea > 0 && hasReqArea) filledDownstreamSpecs++;
    // 4. Habitaciones
    if (pBedrooms > 0 && hasReqBedrooms) filledDownstreamSpecs++;
    // 5. Baños
    if (pBathrooms > 0 && hasReqBathrooms) filledDownstreamSpecs++;
    // 6. Parqueaderos
    if (pGarages > 0 && hasReqGarages) filledDownstreamSpecs++;
    // 7. Estrato
    if (pEstrato > 0) filledDownstreamSpecs += 0.5;
    if (reqEstratoList.length > 0 ? reqEstratoList.includes(pEstrato) : pEstrato > 0) filledDownstreamSpecs += 0.5;
    // 8. Antigüedad
    if (propAge >= 0) filledDownstreamSpecs++;
  }

  const applicableSpecs = reqAreaFlexible ? totalDownstreamSpecs - 1 : totalDownstreamSpecs;
  const completionRatio = Math.min(1.0, filledDownstreamSpecs / applicableSpecs);

  // DOCTRINA VECY v31.80: Con los 5 campos en duro 100% en verde y CERO bloqueadores:
  // 100.00% es y siempre será EXCLUSIVO de Coincidencia Plena (Match Perfecto 100%).
  // Si hay cualquier especificación faltante o aproximación, es 'Casi Perfecto' (máximo 99.99%).
  let finalPercentage = 80;
  if (completionRatio >= 1.0) {
    finalPercentage = 100;
    positives.push(`🌟 MATCH PERFECTO 100%: 5 campos en duro 100% en verde + TODAS las especificaciones compatibles!`);
  } else {
    const scaled = 80 + (completionRatio * 19.99);
    finalPercentage = Number(Math.max(80.00, Math.min(99.99, scaled)).toFixed(2));
    positives.push(`✅ Match Compatible ${finalPercentage}%: 5 campos en duro 100% en verde + alta compatibilidad en especificaciones (${Math.round(completionRatio * 100)}%)`);
  }

  const reviewQuestion = !hasReqArea && !reqAreaFlexible && /\b(?:apartamento|casa|apto|bodega|oficina|lote|consultorio)\b/i.test(reqRawString)
    ? { side: "demand" as const, question: "¿El cliente exige un área mínima o puede ser flexible con el metraje?" }
    : undefined;
  return buildExplanationResult(finalPercentage, blockers, positives, negatives, isStrictCompliant, missingFieldsList, reviewQuestion);

}

export interface SemanticAmenitiesResult {
  vestierScore: number;       // 0 a 1.0 (100% coincidencia exacta, ej. Vestier vs Walk-in-closet)
  balconTerrasaScore: number; // 0 a 1.0 (1.0 exacta, 0.70 parcial por analogía espacio abierto)
  entornoScore: number;       // 0 a 1.0 (1.0 exterior frente a parque / vista verde, 0.80 interior silencioso)
  positives: string[];
}

/**
 * Matriz de Intersección Semántica de Comodidades (v17.9)
 * Evalúa la equivalencia entre Vestier ↔ Walk-in-closet, Balcón ↔ Terraza y Entorno.
 */
export function evaluarInterseccionComodidadesSemanticas(req: any, prop: any): SemanticAmenitiesResult {
  const reqText = `${req.rawText || ""} ${req.description || ""}`.toLowerCase();
  const propText = `${prop.rawText || ""} ${prop.description || ""}`.toLowerCase();

  const positives: string[] = [];

  // 1. CRUCE VESTIER / WALK-IN CLOSET (100% Coincidencia Exacta)
  const reqHasVestier = req.hasWalkInCloset || reqText.includes("vestier") || reqText.includes("walk") || reqText.includes("closet");
  const propHasVestier = prop.hasWalkInCloset || propText.includes("vestier") || propText.includes("walk") || propText.includes("closet");

  let vestierScore = 0;
  if (reqHasVestier && propHasVestier) {
    vestierScore = 1.0; // 100% de puntos
    positives.push("Homologación Semántica: Coincidencia Exacta entre Vestier y Walk-in Closet (100%)");
  }

  // 2. CRUCE BALCÓN / TERRAZA (100% Exacto si coinciden, 70% Parcial por analogía espacio abierto)
  const reqHasBalcony = req.hasBalcony || reqText.includes("balcon") || reqText.includes("balcón");
  const reqHasTerrace = req.hasTerrace || reqText.includes("terraza") || reqText.includes("patio");
  const propHasBalcony = prop.hasBalcony || propText.includes("balcon") || propText.includes("balcón");
  const propHasTerrace = prop.hasTerrace || propText.includes("terraza") || propText.includes("patio");

  let balconTerrasaScore = 0;
  if (reqHasBalcony && propHasBalcony) {
    balconTerrasaScore = 1.0; // Exacta 100%
    positives.push("Coincidencia Exacta de Balcón (100%)");
  } else if (reqHasTerrace && propHasTerrace) {
    balconTerrasaScore = 1.0; // Exacta 100%
    positives.push("Coincidencia Exacta de Terraza (100%)");
  } else if ((reqHasBalcony && propHasTerrace) || (reqHasTerrace && propHasBalcony)) {
    balconTerrasaScore = 0.70; // Analogía 70%
    positives.push("Homologación Semántica: Coincidencia Parcial por Analogía de Espacio Abierto (Balcón ↔ Terraza 70%)");
  }

  // 3. CRUCE DE ENTORNO Y ESTILO DE VIDA (Vista verde / Silencioso / Exterior / Interior)
  const reqWantsGreen = reqText.includes("vista verde") || reqText.includes("parque") || reqText.includes("cerros") || reqText.includes("tranquilo");
  const propIsParkFront = propText.includes("vista verde") || propText.includes("frente a parque") || propText.includes("exterior");
  const propIsSilentInterior = propText.includes("interior") || propText.includes("silencioso");

  let entornoScore = 0;
  if (reqWantsGreen && propIsParkFront) {
    entornoScore = 1.0; // 100%
    positives.push("Entorno: Coincidencia Exacta Vista Verde / Exterior frente a Parque (100%)");
  } else if (reqWantsGreen && propIsSilentInterior) {
    entornoScore = 0.80; // 80%
    positives.push("Entorno: Coincidencia Parcial Vista Verde ↔ Interior Silencioso (80%)");
  }

  return { vestierScore, balconTerrasaScore, entornoScore, positives };
}

export function calcularScoreMatch(requirement: any, property: any): number {
  return explicarMatch(requirement, property).score;
}

export function evaluarMatch(requirement: any, property: any): boolean {
  return calcularScoreMatch(requirement, property) >= 85;
}

// ── Concurrencia y Debounce de Matching (v31.77) ──────────────────────────
const activeMatchingReqs = new Set<number>();
const activeMatchingProps = new Set<number>();
const lastMatchingTimeReqs = new Map<number, number>();
const lastMatchingTimeProps = new Map<number, number>();

export interface FindMatchesOptions {
  skipCounterpartGroup1Alert?: boolean;
  onEvaluationSkipped?: (reason: "in_progress" | "matching_error") => void;
  onEvaluationCompleted?: (matchIds: number[]) => void;
}

/**
 * Busca requerimientos que hagan match con un inmueble recién publicado.
 */
async function saveCalculatedMatch(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  propertyId: number,
  requirementId: number,
  explanation: ReturnType<typeof explicarMatch>,
  previouslyFoundId?: number,
) {
  const score = explanation.score.toFixed(2);
  const persist = async (writer: Pick<typeof db, "insert" | "update">, existingId?: number) => {
    if (existingId) {
      await writer.update(propertyMatches).set({
        matchScore: score, matchExplanation: explanation, ipc: explanation.ipc, createdAt: new Date(),
      }).where(eq(propertyMatches.id, existingId));
      return { id: existingId, created: false };
    }
    const [inserted] = await writer.insert(propertyMatches).values({
      propertyId,
      requirementId,
      matchScore: score,
      matchReason: `VECY CORE TS Scoring: ${score}/100`,
      matchExplanation: explanation,
      ipc: explanation.ipc,
      status: "suggested",
      ownerConfirmed: false,
      seekerConfirmed: false,
    }).returning({ id: propertyMatches.id });
    return { id: inserted.id, created: true };
  };

  if (previouslyFoundId || typeof db.transaction !== "function") return persist(db, previouslyFoundId);
  return db.transaction(async tx => {
    // Ambos sentidos del motor comparten el candado para la misma oferta y demanda.
    await tx.execute(sql`select pg_advisory_xact_lock(${propertyId}::int, ${requirementId}::int)`);
    const [current] = await tx.select({ id: propertyMatches.id }).from(propertyMatches)
      .where(and(eq(propertyMatches.propertyId, propertyId), eq(propertyMatches.requirementId, requirementId)))
      .orderBy(propertyMatches.id).limit(1);
    return persist(tx, current?.id);
  });
}

export async function findMatchesForProperty(propertyId: number, options?: FindMatchesOptions) {
  if (activeMatchingProps.has(propertyId)) {
    options?.onEvaluationSkipped?.("in_progress");
    console.log(`[MATCHING-DEBOUNCE] Propiedad #${propertyId} ya está en ejecución activa. Omitiendo duplicado.`);
    return [];
  }
  const lastTimeP = lastMatchingTimeProps.get(propertyId) || 0;
  if (Date.now() - lastTimeP < 20_000) {
    options?.onEvaluationSkipped?.("in_progress");
    console.log(`[MATCHING-DEBOUNCE] Propiedad #${propertyId} evaluada hace menos de 20s. Omitiendo recálculo concurrente.`);
    return [];
  }
  activeMatchingProps.add(propertyId);
  lastMatchingTimeProps.set(propertyId, Date.now());

  const db = await getDb();
  if (!db) {
    options?.onEvaluationSkipped?.("matching_error");
    activeMatchingProps.delete(propertyId);
    return [];
  }

  try {
    const [property] = await db.select().from(properties).where(eq(properties.id, propertyId));
    if (!property) return [];
    if (isHollowListing(property.rawText, property.name, property.externalUrl).isHollow) {
      console.log(`[MATCHING-FILTER] ⛔ Propiedad #${propertyId} omitida por ser publicación hueca o frase suelta sin ficha técnica.`);
      return [];
    }

    // REGLA DOCTRINAL v32.58: Vigencia Estricta de 15 días para Inmuebles. Si supera 15 días sin republicación activa, se omite de matching
    const repCount = Number(property.republicacionesCount || 0);
    const propEffectiveDate = (repCount > 0 && property.fechaUltimaPublicacion)
      ? property.fechaUltimaPublicacion
      : (property.fechaUltimaPublicacion || property.createdAt);
    const propAgeDays = propEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(propEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
    if (propAgeDays > 15) {
      console.log(`[MATCHING-FILTER] ⏳ Propiedad #${propertyId} omitida por superar 15 días de antigüedad sin republicación activa.`);
      return [];
    }

    // Extracción determinista única de la propiedad para 0ms de re-análisis en el loop
    const fbProp = property.rawText ? extractFallbackDataFromText(property.rawText) : {};
    const propBarrios = extractAllBarriosFromText((property as any).rawText || (property as any).description || property.name || "");

    // Carga requerimientos activos para cotejo en memoria con resolución geográfica canónica (matchesGeography)
    const activeRequirements = await db
      .select()
      .from(requirements)
      .where(eq(requirements.status, "active"));

    const rejectedSet = await getRejectedPairsSet();
    const validMatches: any[] = [];

    // Carga de matches existentes para esta propiedad en 1 sola consulta
    const existingMatches = await db
      .select({ id: propertyMatches.id, requirementId: propertyMatches.requirementId })
      .from(propertyMatches)
      .where(eq(propertyMatches.propertyId, propertyId));
    const existingMatchesMap = new Map<number, number>(existingMatches.map(m => [m.requirementId, m.id]));

    let compCounter = 0;
    for (const req of activeRequirements) {
      compCounter++;
      if (compCounter % 20 === 0) {
        await new Promise(r => setTimeout(r, 10));
      }

      // Regla Doctrinal v32.58: Omitir requerimientos inactivos, vencidos, o de más de 15 días sin republicación
      if ((req as any).status === 'expired') {
        continue;
      }
      if ((req as any).calificacion === 'Mediocre') {
        const fbCheck = req.rawText ? extractFallbackDataFromText(req.rawText) : {};
        const hasRecoverableCriteria = (fbCheck.presupuestoMax > 0 || Number(req.presupuestoMax) > 0) &&
          (fbCheck.areaMin > 0 || Number(req.areaMin) > 0 || fbCheck.bedroomsMin > 0 || Number(req.habitacionesMin) > 0);
        if (!hasRecoverableCriteria) {
          continue;
        }
      }
      if (isHollowListing(req.rawText, req.name, req.enlaceOrigen).isHollow) {
        continue;
      }
      const reqRepCount = Number((req as any).republicacionesCount || 0);
      const reqEffectiveDate = (reqRepCount > 0 && (req as any).fechaUltimaPublicacion)
        ? (req as any).fechaUltimaPublicacion
        : ((req as any).fechaUltimaPublicacion || req.createdAt || (req as any).fechaExtraccion);
      const reqAgeDays = reqEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(reqEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
      if (reqAgeDays > 15) {
        continue;
      }

      if (rejectedSet.has(`${propertyId}_${req.id}`)) {
        if (existingMatchesMap.has(req.id)) {
          await db.delete(propertyMatches).where(eq(propertyMatches.id, existingMatchesMap.get(req.id)!));
          existingMatchesMap.delete(req.id);
        }
        continue;
      }
      const explanation = explicarMatch(req, property, undefined, fbProp, undefined, propBarrios);
      const score = explanation.score;
      if (score >= 85) {
        explanation.ipc = calcularIPC(req, property, score);
        const match = await saveCalculatedMatch(db, propertyId, req.id, explanation, existingMatchesMap.get(req.id));
        const matchId = match.id;
        vrifEvents.emit(match.created ? "match:created" : "match:updated", matchId);

        validMatches.push({
          ...req,
          score: score,
          matchId: matchId,
          idUsuarioWhatsapp: req.idUsuarioWhatsapp,
          matchedPositives: explanation.positives || [],
        });
      } else if (existingMatchesMap.has(req.id)) {
        // Si el score bajó de 80 o es inviable, purgar SOLO si existía previamente
        const deletedId = existingMatchesMap.get(req.id)!;
        await db.delete(propertyMatches).where(eq(propertyMatches.id, deletedId));
        existingMatchesMap.delete(req.id);
        vrifEvents.emit("match:updated", deletedId);
      }
    }

    console.log(`[Matching] Inmueble #${propertyId}: ${validMatches.length} matches detectados.`);
    if (
      !options?.skipCounterpartGroup1Alert &&
      resolveOfficialVecyGroupKey(property.origenId ?? undefined) !== "grupo1"
    ) {
      void import("./jania/group1CommunityService")
        .then(({ dispatchGroup1CounterpartMatchAlertsIfEligible }) =>
          dispatchGroup1CounterpartMatchAlertsIfEligible({
            isIncomingProperty: true,
            incomingRecord: property,
            matches: validMatches,
          }),
        )
        .catch((err: any) =>
          console.warn("[Matching] Aviso alerta bidireccional Grupo 1 (propiedad):", err?.message || err),
        );
    }
    options?.onEvaluationCompleted?.(validMatches.map(match => match.matchId));
    return validMatches;
  } catch (e: any) {
    options?.onEvaluationSkipped?.("matching_error");
    console.error("[Matching] Error en findMatchesForProperty:", e.message);
    return [];
  } finally {
    activeMatchingProps.delete(propertyId);
  }
}

/**
 * Busca inmuebles que hagan match con un requerimiento recién publicado.
 */
export async function findMatchesForRequirement(requirementId: number, options?: FindMatchesOptions) {
  if (activeMatchingReqs.has(requirementId)) {
    options?.onEvaluationSkipped?.("in_progress");
    console.log(`[MATCHING-DEBOUNCE] Requerimiento #${requirementId} ya está en ejecución activa. Omitiendo duplicado.`);
    return [];
  }
  const lastTimeR = lastMatchingTimeReqs.get(requirementId) || 0;
  if (Date.now() - lastTimeR < 20_000) {
    options?.onEvaluationSkipped?.("in_progress");
    console.log(`[MATCHING-DEBOUNCE] Requerimiento #${requirementId} evaluado hace menos de 20s. Omitiendo recálculo concurrente.`);
    return [];
  }
  activeMatchingReqs.add(requirementId);
  lastMatchingTimeReqs.set(requirementId, Date.now());

  const db = await getDb();
  if (!db) {
    options?.onEvaluationSkipped?.("matching_error");
    activeMatchingReqs.delete(requirementId);
    return [];
  }

  try {
    const [req] = await db.select().from(requirements).where(eq(requirements.id, requirementId));
    if (!req) return [];
    if (isHollowListing(req.rawText, req.name, req.enlaceOrigen).isHollow) {
      console.log(`[MATCHING-FILTER] ⛔ Requerimiento #${requirementId} omitido por ser frase suelta sin criterios de búsqueda.`);
      return [];
    }

    // REGLA DOCTRINAL v32.58: Vigencia Estricta de 15 días para Demandas. Si supera 15 días sin republicación activa, se omite de matching
    if ((req as any).status === 'expired') {
      console.log(`[MATCHING-FILTER] ⏳ Requerimiento #${requirementId} omitido por estar marcado como vencido.`);
      return [];
    }
    if ((req as any).calificacion === 'Mediocre') {
      const fbCheck = req.rawText ? extractFallbackDataFromText(req.rawText) : {};
      const hasRecoverableCriteria = (fbCheck.presupuestoMax > 0 || Number(req.presupuestoMax) > 0) &&
        (fbCheck.areaMin > 0 || Number(req.areaMin) > 0 || fbCheck.bedroomsMin > 0 || Number(req.habitacionesMin) > 0);
      if (!hasRecoverableCriteria) {
        console.log(`[MATCHING-FILTER] ⏳ Requerimiento #${requirementId} omitido por ser genuinamente mediocre sin criterios.`);
        return [];
      }
    }
    const reqRepCount = Number((req as any).republicacionesCount || 0);
    const reqEffectiveDate = (reqRepCount > 0 && (req as any).fechaUltimaPublicacion)
      ? (req as any).fechaUltimaPublicacion
      : ((req as any).fechaUltimaPublicacion || req.createdAt || (req as any).fechaExtraccion);
    const reqAgeDays = reqEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(reqEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
    if (reqAgeDays > 15) {
      console.log(`[MATCHING-FILTER] ⏳ Requerimiento #${requirementId} omitido por superar 15 días de antigüedad sin republicación activa.`);
      return [];
    }

    // Extracción determinista única del requerimiento para 0ms de re-análisis en el loop
    const fbReq = req.rawText ? extractFallbackDataFromText(req.rawText) : {};
    const reqBarrios = extractAllBarriosFromText((req as any).rawText || (req as any).description || req.name || "");

    // Carga inmuebles disponibles para cotejo en memoria con resolución geográfica canónica (matchesGeography)
    const availableProperties = await db
      .select()
      .from(properties)
      .where(eq(properties.available, true));

    const rejectedSet = await getRejectedPairsSet();
    const validMatches: any[] = [];

    // Carga de matches existentes para este requerimiento en 1 sola consulta
    const existingMatches = await db
      .select({ id: propertyMatches.id, propertyId: propertyMatches.propertyId })
      .from(propertyMatches)
      .where(eq(propertyMatches.requirementId, requirementId));
    const existingMatchesMap = new Map<number, number>(existingMatches.map(m => [m.propertyId, m.id]));

    let propCompCounter = 0;
    for (const prop of availableProperties) {
      propCompCounter++;
      if (propCompCounter % 20 === 0) {
        await new Promise(r => setTimeout(r, 10));
      }

      // Regla Doctrinal v32.58 + v34.25: Inmuebles activos publicados en la web participan siempre;
      // registros de grupos/redes tienen vigencia de 15 días salvo republicación activa
      const isWebPortalInventory =
        prop.origenTipo === "web_admin_unified" ||
        String(prop.canonicalExternalId || "").startsWith("VECY:") ||
        !prop.origenTipo;
      const propRepCount = Number(prop.republicacionesCount || 0);
      const propEffectiveDate = (propRepCount > 0 && prop.fechaUltimaPublicacion)
        ? prop.fechaUltimaPublicacion
        : (prop.fechaUltimaPublicacion || prop.createdAt);
      const propAgeDays = propEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(propEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
      if (!isWebPortalInventory && propAgeDays > 15) {
        continue;
      }

      if (rejectedSet.has(`${prop.id}_${requirementId}`)) {
        if (existingMatchesMap.has(prop.id)) {
          await db.delete(propertyMatches).where(eq(propertyMatches.id, existingMatchesMap.get(prop.id)!));
          existingMatchesMap.delete(prop.id);
        }
        continue;
      }
      const explanation = explicarMatch(req, prop, fbReq, undefined, reqBarrios, undefined);
      const score = explanation.score;
      if (score >= 85) {
        explanation.ipc = calcularIPC(req, prop, score);
        const match = await saveCalculatedMatch(db, prop.id, requirementId, explanation, existingMatchesMap.get(prop.id));
        const matchId = match.id;
        vrifEvents.emit(match.created ? "match:created" : "match:updated", matchId);

        validMatches.push({
          ...prop,
          score: score,
          matchId: matchId,
          idUsuarioWhatsapp: prop.idUsuarioWhatsapp,
          matchedPositives: explanation.positives || [],
        });
      } else if (existingMatchesMap.has(prop.id)) {
        // Si el score bajó de 80 o es inviable, purgar SOLO si existía previamente
        const deletedId = existingMatchesMap.get(prop.id)!;
        await db.delete(propertyMatches).where(eq(propertyMatches.id, deletedId));
        existingMatchesMap.delete(prop.id);
        vrifEvents.emit("match:updated", deletedId);
      }
    }

    console.log(`[Matching] Requerimiento #${requirementId}: ${validMatches.length} matches detectados.`);
    if (
      !options?.skipCounterpartGroup1Alert &&
      resolveOfficialVecyGroupKey(req.origenId ?? undefined) !== "grupo1"
    ) {
      void import("./jania/group1CommunityService")
        .then(({ dispatchGroup1CounterpartMatchAlertsIfEligible }) =>
          dispatchGroup1CounterpartMatchAlertsIfEligible({
            isIncomingProperty: false,
            incomingRecord: req,
            matches: validMatches,
          }),
        )
        .catch((err: any) =>
          console.warn("[Matching] Aviso alerta bidireccional Grupo 1 (requerimiento):", err?.message || err),
        );
    }
    options?.onEvaluationCompleted?.(validMatches.map(match => match.matchId));
    return validMatches;
  } catch (e: any) {
    options?.onEvaluationSkipped?.("matching_error");
    console.error("[Matching] Error en findMatchesForRequirement:", e.message);
    return [];
  } finally {
    activeMatchingReqs.delete(requirementId);
  }
}

/**
 * MÓDULO 5 & MÓDULO 6: Motor de Match Real y Alertas Directas y Confidenciales a Socios
 * Reglas estrictas de Eduardo: mismo tipo, mismo barrio/ciudad, área ±10%, precio+admin dentro del presupuesto, mismas habitaciones.
 */
export async function executeMatchEngine(
  propertyId: number | null,
  requirementId: number | null,
  options?: FindMatchesOptions,
): Promise<void> {
  const db = await getDb();
  if (!db) {
    options?.onEvaluationSkipped?.("matching_error");
    return;
  }

  try {
    if (!propertyId && !requirementId) {
      console.log(`[MATCHING-FULL] 🚀 Recalculando matches para TODAS las propiedades activas en DB...`);
      const activeProps = await db.select({ id: properties.id }).from(properties).where(eq(properties.available, true));
      let totalMatches = 0;
      for (const p of activeProps) {
        const matches = await findMatchesForProperty(p.id, { skipCounterpartGroup1Alert: true });
        totalMatches += matches.length;
      }
      console.log(`[MATCHING-FULL] ✅ Recálculo completo finalizado. ${activeProps.length} propiedades evaluadas, ${totalMatches} matches registrados/actualizados.`);
      return;
    }

    if (requirementId) {
      console.log(`[MATCHING-TS] ⚡ Ejecutando Motor Autoritativo TypeScript para Requerimiento #${requirementId}...`);
      const matches = await findMatchesForRequirement(requirementId, options);
      console.log(`[MATCHING-TS] ✅ ${matches.length} matches validados por TypeScript para Requerimiento #${requirementId}.`);
    } else if (propertyId) {
      console.log(`[MATCHING-TS] ⚡ Ejecutando Motor Autoritativo TypeScript para Propiedad #${propertyId}...`);
      const matches = await findMatchesForProperty(propertyId, options);
      console.log(`[MATCHING-TS] ✅ ${matches.length} matches validados por TypeScript para Propiedad #${propertyId}.`);
    }
  } catch (err: any) {
    options?.onEvaluationSkipped?.("matching_error");
    console.error(`[MATCHING-RPC-ERROR] Error ejecutando RPC:`, err?.message || err);
  }
}

async function sendDirectAlertToAdmins(message: string): Promise<void> {
  // Notificaciones de Match a WhatsApp desactivadas por preferencia del usuario.
  // Los matches se registran exclusivamente en Supabase y se visualizan en el Panel Web Admin.
  console.log(`[Matching-Notification-Disabled] Match registrado en DB (alerta WhatsApp desactivada por usuario).`);
  return;
}

/**
 * Genera el Reporte de Inteligencia de Negocio Big Tech (v20.0 Concierge)
 * Se envía exclusivamente a Eduardo y Jani (+573192919978 / +573188096811).
 */
export function buildBigTechAdminReport(prop: any, req: any, score: number): string {
  const formatCOP = (val: any) => {
    const num = parseFloat(String(val));
    if (isNaN(num) || num === 0) return "N/E";
    return `$${num.toLocaleString('es-CO')}`;
  };

  const propPriceStr = prop.price ? formatCOP(prop.price) : "N/E";
  const reqBudgetStr = req.presupuestoMax ? formatCOP(req.presupuestoMax) : "N/E";

  const propBroker = (prop.idUsuarioWhatsapp || 'Captador').replace(/\D/g, "");
  const reqBroker = (req.idUsuarioWhatsapp || 'Requiriente').replace(/\D/g, "");

  let intentReason = `El cliente busca inmueble en ${req.zonaDeseada || prop.zone || 'Bogotá'}`;
  if (req.rawText && req.rawText.toLowerCase().includes("silencioso")) {
    intentReason += " y exige huir del ruido de las vías principales. Este inmueble cumple el criterio de tranquilidad.";
  } else if (req.rawText && req.rawText.toLowerCase().includes("luz natural")) {
    intentReason += " y prioriza iluminación y ventilación natural.";
  } else {
    intentReason += ". Coincidencia de alta intencionalidad comercial.";
  }

  let techDetails = `Coincide en distribución (${prop.bedrooms || 'N/E'} habs, ${prop.bathrooms || 'N/E'} baños)`;
  if (prop.garageType === 'independiente') {
    techDetails += " y tiene garajes independientes ✅";
  } else if (prop.garageType === 'lineal') {
    techDetails += " (⚠️ garajes en servidumbre)";
  }

  return `🚀 *VECY INTEL: Oportunidad de Cierre Detectada (${score}% MATCH)*
👤 *ASESORES:* +${propBroker} ↔ +${reqBroker}
🏠 *OFERTA #${prop.id}:* ${prop.name || prop.title || 'Inmueble'} (${propPriceStr})
📋 *DEMANDA #${req.id}:* ${req.name || 'Requerimiento'} (${reqBudgetStr})
🧠 *INTENCIÓN:* ${intentReason}
⚖️ *TÉCNICO:* ${techDetails}.
💰 *ESTRATEGIA:* Eduardo / Jani, coincidencia de alta probabilidad validada. ¡Vayan por esa comisión! 🚀

👉 Ver en el panel web: https://vecy-bienes-raices.vercel.app/admin`;
}
