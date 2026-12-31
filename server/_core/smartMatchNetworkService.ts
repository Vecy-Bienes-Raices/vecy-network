/**
 * VECY NETWORK — Servicio de MATCH contra la Red Viva (≤ 15 días) para la Barra Mágica (v35.35.0)
 *
 * Permite que cualquier visitante en /ofertas o /demandas pruebe la Barra Mágica contra TODO
 * el inventario vigente de los últimos 15 días en PostgreSQL (sin romper Opción B en la vitrina),
 * devolviendo tarjetas 100 % blindadas (sin teléfonos, sin nombres de terceros, sin grupo externo
 * y sin descripciones crudas) para mediación segura 40/20/40 por +57 316 656 9719.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db";
import { properties, requirements } from "../../drizzle/schema";
import {
  PROPERTY_TYPE_LABELS_ES,
  TX_TYPE_LABELS_ES,
  scoreDemandAgainstPropertyCriteria,
  scoreOfferAgainstDemandCriteria,
  type SmartMatchCriteria,
  type SmartMatchResult,
} from "../../shared/smartStoreMatch";
import { stripExternalBrokerContactsFromText } from "../../shared/antiBypassSanitizer";

export interface PrivateNetworkOfferMatch {
  id: number;
  code: string;
  score: number;
  tier: "match" | "close";
  reasons: string[];
  propertyType: string;
  propertyTypeLabel: string;
  transactionType: string;
  transactionTypeLabel: string;
  zone: string;
  city: string;
  priceLabel: string;
  area: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  garages: number | null;
  daysAgo: number;
  isOpportunityException?: boolean;
}

export interface PrivateNetworkDemandMatch {
  id: number;
  code: string;
  score: number;
  tier: "match" | "close";
  reasons: string[];
  propertyType: string;
  propertyTypeLabel: string;
  transactionType: string;
  transactionTypeLabel: string;
  zone: string;
  city: string;
  budgetLabel: string;
  areaMin: number | null;
  bedroomsMin: number | null;
  bathroomsMin: number | null;
  garagesMin: number | null;
  daysAgo: number;
}

export interface SmartMatchNetworkResponse<T> {
  items: T[];
  exactCount: number;
  closeCount: number;
  totalEvaluated: number;
}

function formatCopLabel(val: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(val);
}

function computeDaysAgo(rawDate: any, nowMs: number): number {
  const dt = rawDate ? new Date(rawDate) : null;
  if (!dt || !Number.isFinite(dt.getTime())) return 0;
  return Math.max(0, Math.min(15, Math.floor((nowMs - dt.getTime()) / 86_400_000)));
}

function cleanPublicZoneLabel(raw: any, fallbackCity: string): string {
  const txt = stripExternalBrokerContactsFromText(String(raw || ""))
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!txt || /^(?:n\/?a|n\/?e|sin\s+definir|colombia)$/i.test(txt)) {
    return fallbackCity || "Colombia";
  }
  return txt.length > 48 ? `${txt.slice(0, 47).trim()}…` : txt;
}

function toPositiveNumber(raw: any): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function buildSafePrivateOfferMatchItem(
  prop: Record<string, any>,
  scoreRes: SmartMatchResult,
  now: Date = new Date(),
): PrivateNetworkOfferMatch {
  const txKey = String(prop.transactionType || "venta").trim();
  const typeKey = String(prop.propertyType || "apartment").trim();
  const isRentOnly = txKey.toLowerCase().includes("arriendo") && !txKey.toLowerCase().includes("venta");
  const salePrice = toPositiveNumber(prop.price);
  const rentPrice = toPositiveNumber(prop.rentPrice);

  let priceLabel = "Consultar precio";
  if (isRentOnly) {
    if (rentPrice) priceLabel = `${formatCopLabel(rentPrice)} / mes`;
    else if (salePrice) priceLabel = `${formatCopLabel(salePrice)} / mes`;
    else priceLabel = "Consultar canon";
  } else if (salePrice) {
    priceLabel = `${formatCopLabel(salePrice)} COP`;
  } else if (rentPrice) {
    priceLabel = `${formatCopLabel(rentPrice)} / mes`;
  }

  const city = cleanPublicZoneLabel(prop.addressCity || prop.city, "Bogotá");
  const zone = cleanPublicZoneLabel(prop.addressNeighborhood || prop.zone || prop.addressLocality, city);
  const refDate = prop.fechaUltimaPublicacion || prop.updatedAt || prop.createdAt;
  const safeReasons = (scoreRes.reasons || [])
    .map((r) => stripExternalBrokerContactsFromText(String(r || "")).trim())
    .filter(Boolean)
    .slice(0, 5);

  return {
    id: Number(prop.id),
    code: `#O${Number(prop.id)}`,
    score: scoreRes.score,
    tier: scoreRes.tier === "match" ? "match" : "close",
    reasons: safeReasons,
    propertyType: typeKey,
    propertyTypeLabel: PROPERTY_TYPE_LABELS_ES[typeKey] || typeKey,
    transactionType: txKey,
    transactionTypeLabel: TX_TYPE_LABELS_ES[txKey] || txKey.replace(/_/g, " "),
    zone,
    city,
    priceLabel,
    area: toPositiveNumber(prop.areaTotal ?? prop.areaConstruida ?? prop.area),
    bedrooms: toPositiveNumber(prop.bedrooms),
    bathrooms: toPositiveNumber(prop.bathrooms),
    garages: toPositiveNumber(prop.garages),
    daysAgo: computeDaysAgo(refDate, now.getTime()),
    ...(scoreRes.isOpportunityException ? { isOpportunityException: true } : {}),
  };
}

export function buildSafePrivateDemandMatchItem(
  req: Record<string, any>,
  scoreRes: SmartMatchResult,
  now: Date = new Date(),
): PrivateNetworkDemandMatch {
  const txKey = String(req.tipoNegocioDeseado || "venta").trim();
  const typeKey = String(req.tipoInmuebleDeseado || "apartment").trim();
  const minB = toPositiveNumber(req.presupuestoMin);
  const maxB = toPositiveNumber(req.presupuestoMax);

  let budgetLabel = "Según sector / abierto";
  if (minB && maxB && maxB > minB) {
    budgetLabel = `${formatCopLabel(minB)} – ${formatCopLabel(maxB)}`;
  } else if (maxB) {
    budgetLabel = `Hasta ${formatCopLabel(maxB)}`;
  } else if (minB) {
    budgetLabel = `Desde ${formatCopLabel(minB)}`;
  }

  const city = cleanPublicZoneLabel(req.addressCity || req.ciudadDeseada, "Bogotá");
  const zone = cleanPublicZoneLabel(req.addressNeighborhood || req.zonaDeseada || req.addressLocality, city);
  const refDate = req.fechaUltimaPublicacion || req.updatedAt || req.createdAt;
  const safeReasons = (scoreRes.reasons || [])
    .map((r) => stripExternalBrokerContactsFromText(String(r || "")).trim())
    .filter(Boolean)
    .slice(0, 5);

  return {
    id: Number(req.id),
    code: `#D${Number(req.id)}`,
    score: scoreRes.score,
    tier: scoreRes.tier === "match" ? "match" : "close",
    reasons: safeReasons,
    propertyType: typeKey,
    propertyTypeLabel: PROPERTY_TYPE_LABELS_ES[typeKey] || typeKey,
    transactionType: txKey,
    transactionTypeLabel: TX_TYPE_LABELS_ES[txKey] || txKey.replace(/_/g, " "),
    zone,
    city,
    budgetLabel,
    areaMin: toPositiveNumber(req.areaMin),
    bedroomsMin: toPositiveNumber(req.habitacionesMin),
    bathroomsMin: toPositiveNumber(req.banosMin),
    garagesMin: toPositiveNumber(req.parqueaderosMin),
    daysAgo: computeDaysAgo(refDate, now.getTime()),
  };
}

export async function searchPrivateOffersNetworkForDemand(
  criteria: SmartMatchCriteria,
  options?: { excludeIds?: number[]; limit?: number },
): Promise<SmartMatchNetworkResponse<PrivateNetworkOfferMatch>> {
  const db = await getDb();
  if (!db) return { items: [], exactCount: 0, closeCount: 0, totalEvaluated: 0 };

  const excludeSet = new Set((options?.excludeIds || []).map(Number).filter(Boolean));
  const limit = Math.max(1, Math.min(30, options?.limit ?? 18));
  const now = new Date();

  const rows = await db
    .select({
      id: properties.id,
      name: properties.name,
      description: properties.description,
      rawText: properties.rawText,
      propertyType: properties.propertyType,
      transactionType: properties.transactionType,
      price: properties.price,
      rentPrice: properties.rentPrice,
      adminFee: properties.adminFee,
      areaTotal: properties.areaTotal,
      bedrooms: properties.bedrooms,
      bathrooms: properties.bathrooms,
      garages: properties.garages,
      stratum: properties.stratum,
      zone: properties.zone,
      city: properties.city,
      addressCity: properties.addressCity,
      addressLocality: properties.addressLocality,
      addressNeighborhood: properties.addressNeighborhood,
      amenities: properties.amenities,
      floorDetail: properties.floorDetail,
      fechaUltimaPublicacion: properties.fechaUltimaPublicacion,
      updatedAt: properties.updatedAt,
      createdAt: properties.createdAt,
    })
    .from(properties)
    .where(
      and(
        eq(properties.available, true),
        sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt}) >= NOW() - INTERVAL '15 days'`,
      ),
    )
    .orderBy(desc(sql`COALESCE(${properties.fechaUltimaPublicacion}, ${properties.updatedAt}, ${properties.createdAt})`))
    .limit(600);

  const exact: PrivateNetworkOfferMatch[] = [];
  const close: PrivateNetworkOfferMatch[] = [];
  let totalEvaluated = 0;

  for (const row of rows) {
    if (excludeSet.has(Number(row.id))) continue;
    totalEvaluated++;
    const scoreRes = scoreOfferAgainstDemandCriteria(row, criteria);
    if (scoreRes.tier === "match") {
      exact.push(buildSafePrivateOfferMatchItem(row, scoreRes, now));
    } else if (scoreRes.tier === "close") {
      close.push(buildSafePrivateOfferMatchItem(row, scoreRes, now));
    }
  }

  exact.sort((a, b) => b.score - a.score || a.daysAgo - b.daysAgo);
  close.sort((a, b) => b.score - a.score || a.daysAgo - b.daysAgo);
  const combined = exact.length > 0 ? [...exact, ...close] : close;

  return {
    items: combined.slice(0, limit),
    exactCount: exact.length,
    closeCount: close.length,
    totalEvaluated,
  };
}

export async function searchPrivateDemandsNetworkForProperty(
  criteria: SmartMatchCriteria,
  options?: { excludeIds?: number[]; limit?: number },
): Promise<SmartMatchNetworkResponse<PrivateNetworkDemandMatch>> {
  const db = await getDb();
  if (!db) return { items: [], exactCount: 0, closeCount: 0, totalEvaluated: 0 };

  const excludeSet = new Set((options?.excludeIds || []).map(Number).filter(Boolean));
  const limit = Math.max(1, Math.min(30, options?.limit ?? 18));
  const now = new Date();

  const rows = await db
    .select({
      id: requirements.id,
      name: requirements.name,
      rawText: requirements.rawText,
      tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
      tipoNegocioDeseado: requirements.tipoNegocioDeseado,
      ciudadDeseada: requirements.ciudadDeseada,
      zonaDeseada: requirements.zonaDeseada,
      addressCity: requirements.addressCity,
      addressLocality: requirements.addressLocality,
      addressNeighborhood: requirements.addressNeighborhood,
      presupuestoMin: requirements.presupuestoMin,
      presupuestoMax: requirements.presupuestoMax,
      adminFeeMax: requirements.adminFeeMax,
      areaMin: requirements.areaMin,
      habitacionesMin: requirements.habitacionesMin,
      banosMin: requirements.banosMin,
      parqueaderosMin: requirements.parqueaderosMin,
      estratoDeseado: requirements.estratoDeseado,
      caracteristicasDeseadas: requirements.caracteristicasDeseadas,
      fechaUltimaPublicacion: requirements.fechaUltimaPublicacion,
      updatedAt: requirements.updatedAt,
      createdAt: requirements.createdAt,
    })
    .from(requirements)
    .where(
      and(
        eq(requirements.status, "active"),
        sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt}) >= NOW() - INTERVAL '15 days'`,
      ),
    )
    .orderBy(desc(sql`COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.updatedAt}, ${requirements.createdAt})`))
    .limit(400);

  const exact: PrivateNetworkDemandMatch[] = [];
  const close: PrivateNetworkDemandMatch[] = [];
  let totalEvaluated = 0;

  for (const row of rows) {
    if (excludeSet.has(Number(row.id))) continue;
    totalEvaluated++;
    const scoreRes = scoreDemandAgainstPropertyCriteria(row, criteria);
    if (scoreRes.tier === "match") {
      exact.push(buildSafePrivateDemandMatchItem(row, scoreRes, now));
    } else if (scoreRes.tier === "close") {
      close.push(buildSafePrivateDemandMatchItem(row, scoreRes, now));
    }
  }

  exact.sort((a, b) => b.score - a.score || a.daysAgo - b.daysAgo);
  close.sort((a, b) => b.score - a.score || a.daysAgo - b.daysAgo);
  const combined = exact.length > 0 ? [...exact, ...close] : close;

  return {
    items: combined.slice(0, limit),
    exactCount: exact.length,
    closeCount: close.length,
    totalEvaluated,
  };
}
