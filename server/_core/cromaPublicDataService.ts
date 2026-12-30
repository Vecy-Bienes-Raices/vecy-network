/**
 * SERVICIO OFICIAL CROMA (FUENTES PÚBLICAS COLOMBIA — CAPA 0) — VECY NETWORK (v35.22.0)
 *
 * Conecta directamente con https://api.croma.run usando Bearer CROMA_API_KEY
 * para consultar con alta estabilidad y sin bloqueos de IP:
 *   1. ADRES / BDUA (Afiliación EPS y nombre oficial)
 *   2. Policía Nacional (Antecedentes judiciales)
 *   3. Procuraduría General — SIRI (Antecedentes disciplinarios)
 *   4. Contraloría General — SIBOR (Responsables fiscales con código de verificación)
 *   5. RUES (Registro Único Empresarial y Social + representantes legales)
 *   6. Supersociedades (Procesos de insolvencia / reorganización — dataset 1 crédito)
 *   7. Rama Judicial (Procesos por radicado, documento o nombre)
 *   8. IGAC Transacciones (Historial catastral/registral por folio de matrícula — dataset 1 crédito)
 *
 * REGLAS DE COSTO Y SEGURIDAD:
 * - Nunca imprime CROMA_API_KEY.
 * - No importa agenda.ts ni whatsapp-match.ts (cero efectos secundarios sobre Baileys).
 * - En NODE_ENV === "test", bloquea red real salvo que se inyecte fetchFn o forceAllowInTest: true.
 * - Caché persistente en PostgreSQL (pendingSessions, prefijo croma_cache:<kind>:<key>).
 * - Tope diario configurable vía CROMA_DAILY_CALL_CAP (default 50; 0 = sin tope).
 * - Degradación limpia: ante 402, 429, 5xx, timeout o tope diario, retorna networkError/null
 *   para que el llamador caiga automáticamente al motor gratuito en Contabo.
 */

import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { pendingSessions } from "../../drizzle/schema";
import {
  cleanAndFormatDocNumber,
  formatRuesDate,
  type RepresentanteLegalInfo,
  type RuesActividadEconomica,
  type RuesCompanyDetail,
} from "./ruesService";

export const DEFAULT_CROMA_BASE_URL = "https://api.croma.run";
export const DEFAULT_CROMA_DAILY_CAP = 50;

const TTL_30_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TTL_7_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const TTL_72_HOURS_MS = 72 * 60 * 60 * 1000;
const TTL_24_HOURS_MS = 24 * 60 * 60 * 1000;

export type CromaCacheKind =
  | "adres"
  | "policia"
  | "procuraduria"
  | "contraloria"
  | "rues"
  | "igac_folio"
  | "insolvencia"
  | "rama_judicial"
  | "bogota_stratum"
  | "metro_proximity"
  | "metro_parcels"
  | "upra_rural"
  | "igac_econ_zones"
  | "igac_veredas";

const CACHE_TTL_BY_KIND: Record<CromaCacheKind, number> = {
  adres: TTL_7_DAYS_MS,
  policia: TTL_7_DAYS_MS,
  procuraduria: TTL_7_DAYS_MS,
  contraloria: TTL_7_DAYS_MS,
  rues: TTL_7_DAYS_MS,
  igac_folio: TTL_7_DAYS_MS,
  insolvencia: TTL_72_HOURS_MS,
  rama_judicial: TTL_24_HOURS_MS,
  bogota_stratum: TTL_30_DAYS_MS,
  metro_proximity: TTL_30_DAYS_MS,
  metro_parcels: TTL_30_DAYS_MS,
  upra_rural: TTL_30_DAYS_MS,
  igac_econ_zones: TTL_30_DAYS_MS,
  igac_veredas: TTL_30_DAYS_MS,
};

export interface CromaCacheStore {
  get: (key: string) => Promise<any>;
  set: (key: string, val: any) => Promise<void>;
}

export interface CromaCallOptions {
  fetchFn?: typeof fetch;
  forceAllowInTest?: boolean;
  store?: CromaCacheStore;
  skipCache?: boolean;
}

export interface CromaUsageStats {
  dateKey: string;
  configured: boolean;
  baseUrl: string;
  callsToday: number;
  dailyCap: number;
  capExhausted: boolean;
  cacheHitsToday: number;
  degradationsToday: number;
}

export interface CromaAdresResult {
  success: boolean;
  officialName?: string;
  eps?: string;
  estado?: string;
  regimen?: string;
  department?: string;
  municipality?: string;
  documentType?: string;
  documentNumber?: string;
  source: string;
  isExplicitlyNotFound?: boolean;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaPoliciaResult {
  success: boolean;
  officialName?: string;
  hasAntecedentes?: boolean;
  antecedentesDetalle?: string;
  status?: string;
  message?: string;
  checkedAt?: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaProcuraduriaResult {
  success: boolean;
  officialName?: string;
  documentType?: string;
  documentNumber?: string;
  isRegisteredInSiri?: boolean;
  hasSanctions?: boolean;
  statusText?: string;
  source: string;
  isExplicitlyNotFound?: boolean;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaContraloriaResult {
  success: boolean;
  hasFiscalResponsibility?: boolean;
  verificationCode?: string;
  certifiedAt?: string;
  statusText?: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaInsolvencyResult {
  success: boolean;
  total: number;
  hasActiveInsolvency: boolean;
  results: any[];
  asOf?: string;
  summaryText: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaRamaJudicialResult {
  success: boolean;
  found: boolean;
  total: number;
  cases: any[];
  queryMode: "radicado" | "document" | "entity";
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export interface CromaIgacFolioResult {
  success: boolean;
  found: boolean;
  registrationNumber: string;
  municipality?: string;
  department?: string;
  zone?: string;
  count: number;
  annotations: any[];
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

function getBogotaDateKey(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function getCromaApiKey(): string {
  const raw = String(process.env.CROMA_API_KEY || "").trim();
  if (!raw) return "";
  if (/REEMPLAZA|YOUR_|PLACEHOLDER/i.test(raw)) return "";
  return raw;
}

function getCromaBaseUrl(): string {
  const raw = String(process.env.CROMA_API_BASE_URL || DEFAULT_CROMA_BASE_URL).trim();
  return (raw || DEFAULT_CROMA_BASE_URL).replace(/\/+$/, "");
}

function getConfiguredDailyCap(): number {
  const raw = process.env.CROMA_DAILY_CALL_CAP;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_CROMA_DAILY_CAP;
  }
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 0) return Math.floor(num);
  return DEFAULT_CROMA_DAILY_CAP;
}

let trackedDateKey = getBogotaDateKey();
let callsToday = 0;
let cacheHitsToday = 0;
let degradationsToday = 0;

function ensureDailyWindow(): string {
  const today = getBogotaDateKey();
  if (trackedDateKey !== today) {
    trackedDateKey = today;
    callsToday = 0;
    cacheHitsToday = 0;
    degradationsToday = 0;
  }
  return today;
}

export function resetCromaUsageStatsForTest(): void {
  trackedDateKey = getBogotaDateKey();
  callsToday = 0;
  cacheHitsToday = 0;
  degradationsToday = 0;
}

export function isCromaConfigured(): boolean {
  return Boolean(getCromaApiKey());
}

export function getCromaUsageStats(): CromaUsageStats {
  const dateKey = ensureDailyWindow();
  const dailyCap = getConfiguredDailyCap();
  return {
    dateKey,
    configured: isCromaConfigured(),
    baseUrl: getCromaBaseUrl(),
    callsToday,
    dailyCap,
    capExhausted: dailyCap > 0 && callsToday >= dailyCap,
    cacheHitsToday,
    degradationsToday,
  };
}

function formatTitleCaseLocal(text: string): string {
  if (!text) return "";
  return String(text)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function buildCromaCacheKey(kind: CromaCacheKind, rawKey: string): string {
  const cleanKey = String(rawKey || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_")
    .slice(0, 140);
  return `croma_cache:${kind}:${cleanKey}`;
}

async function readCromaCache<T>(
  kind: CromaCacheKind,
  rawKey: string,
  options?: CromaCallOptions,
): Promise<T | null> {
  if (options?.skipCache) return null;
  const key = buildCromaCacheKey(kind, rawKey);
  const ttlMs = CACHE_TTL_BY_KIND[kind] || TTL_24_HOURS_MS;

  try {
    let stored: any = null;
    if (options?.store) {
      stored = await options.store.get(key);
    } else {
      if (process.env.NODE_ENV === "test") return null;
      const db = await getDb();
      if (!db) return null;
      const rows = await db
        .select({ sessionData: pendingSessions.sessionData })
        .from(pendingSessions)
        .where(eq(pendingSessions.jid, key))
        .limit(1);
      stored = rows[0]?.sessionData ?? null;
    }

    if (!stored || typeof stored !== "object" || !stored.value) return null;
    const cachedAt = Number(stored.cachedAt || 0);
    if (!Number.isFinite(cachedAt) || cachedAt <= 0 || Date.now() - cachedAt >= ttlMs) {
      return null;
    }
    ensureDailyWindow();
    cacheHitsToday++;
    return stored.value as T;
  } catch (err: any) {
    console.warn(`[cromaPublicDataService] Error leyendo caché ${kind}:`, err?.message || err);
    return null;
  }
}

async function writeCromaCache(
  kind: CromaCacheKind,
  rawKey: string,
  value: any,
  options?: CromaCallOptions,
): Promise<void> {
  if (value === undefined || value === null) return;
  const key = buildCromaCacheKey(kind, rawKey);
  const payload = { value, cachedAt: Date.now() };

  try {
    if (options?.store) {
      await options.store.set(key, payload);
      return;
    }
    if (process.env.NODE_ENV === "test") return;
    const db = await getDb();
    if (!db) return;
    await db
      .insert(pendingSessions)
      .values({
        jid: key,
        sessionData: payload as any,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: payload as any,
          updatedAt: new Date(),
        },
      });
  } catch (err: any) {
    console.warn(`[cromaPublicDataService] Error guardando caché ${kind}:`, err?.message || err);
  }
}

interface CromaHttpOutcome<T = any> {
  ok: boolean;
  status?: number;
  json?: T;
  networkError?: boolean;
  error?: string;
}

async function postCromaJson<T = any>(
  path: string,
  body: Record<string, any>,
  timeoutMs: number,
  options?: CromaCallOptions,
): Promise<CromaHttpOutcome<T>> {
  const apiKey = getCromaApiKey();
  if (!apiKey) {
    return { ok: false, networkError: true, error: "CROMA_API_KEY no configurada" };
  }

  if (process.env.NODE_ENV === "test" && !options?.fetchFn && !options?.forceAllowInTest) {
    return { ok: false, networkError: true, error: "Entorno de prueba sin fetchFn inyectado" };
  }

  ensureDailyWindow();
  const dailyCap = getConfiguredDailyCap();
  if (dailyCap > 0 && callsToday >= dailyCap) {
    degradationsToday++;
    console.warn(
      `[cromaPublicDataService] Tope diario Croma alcanzado (${callsToday}/${dailyCap}) en ${path}. Degradando a respaldo.`,
    );
    return { ok: false, status: 429, networkError: true, error: "Tope diario Croma alcanzado" };
  }

  const doFetch = options?.fetchFn ?? fetch;
  const url = `${getCromaBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;

  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 402 || res.status === 429 || res.status >= 500 || !res.ok) {
      degradationsToday++;
      console.warn(`[cromaPublicDataService] Croma ${path} respondió HTTP ${res.status}. Degradando a respaldo.`);
      return {
        ok: false,
        status: res.status,
        networkError: true,
        error:
          res.status === 402
            ? "Cupo mensual de Croma agotado (HTTP 402)"
            : `Intermitencia en Croma (HTTP ${res.status})`,
      };
    }

    callsToday++;
    const json = (await res.json()) as T;
    return { ok: true, status: res.status, json };
  } catch (err: any) {
    degradationsToday++;
    console.warn(`[cromaPublicDataService] Error de red en Croma ${path}:`, err?.message || err);
    return {
      ok: false,
      networkError: true,
      error: `Error temporal consultando Croma: ${err?.message || err}`,
    };
  }
}

function mapDocForCromaAdres(tipoDoc: string): string {
  const t = String(tipoDoc || "cc").toLowerCase().trim();
  if (t === "cc") return "CC";
  if (t === "ce" || t === "cx") return "CE";
  if (t === "ti") return "TI";
  if (t === "pa") return "PA";
  if (t === "pep" || t === "pe") return "PEP";
  if (t === "ppt" || t === "pt") return "PPT";
  if (t === "rc") return "RC";
  return "CC";
}

function mapDocForCromaPolicia(tipoDoc: string): string | null {
  const t = String(tipoDoc || "cc").toLowerCase().trim();
  if (t === "cc" || t.includes("ciudadan")) return "CC";
  if (t === "ce" || t === "cx" || t.includes("extranjer")) return "CE";
  if (t === "pa" || t.includes("pasaporte")) return "PA";
  if (t === "dp" || t === "dpo" || t.includes("origen")) return "DPO";
  return null;
}

function mapDocForCromaProcuraduria(tipoDoc: string): string | null {
  const t = String(tipoDoc || "cc").toLowerCase().trim();
  if (t === "cc") return "CC";
  if (t === "ce" || t === "cx") return "CE";
  if (t === "pep" || t === "pe") return "PEP";
  if (t === "ppt" || t === "pt") return "PPT";
  if (t === "nit") return "NIT";
  return null;
}

function mapDocForCromaContraloria(tipoDoc: string): string | null {
  const t = String(tipoDoc || "cc").toLowerCase().trim();
  if (t === "cc") return "CC";
  if (t === "ce" || t === "cx") return "CE";
  if (t === "ti") return "TI";
  if (t === "pa") return "PA";
  if (t === "pep" || t === "pe") return "PEP";
  if (t === "ppt" || t === "pt") return "PPT";
  return null;
}

function mapDocForCromaRamaJudicial(tipoDoc?: string): string {
  const t = String(tipoDoc || "cc").toLowerCase().trim();
  if (t === "nit") return "NIT";
  if (t === "ce" || t === "cx") return "CE";
  if (t === "pa") return "PA";
  if (t === "ti") return "TI";
  return "CC";
}

// ─── 1. ADRES / BDUA ──────────────────────────────────────────────────────────

export function parseCromaAdresResponse(payload: any, mappedTipo: string, cleanNum: string): CromaAdresResult {
  const source = "ADRES - BDUA (Croma Oficial)";
  const data = payload?.data ?? payload ?? {};

  if (data?.found === false) {
    return {
      success: false,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      isExplicitlyNotFound: true,
      source,
      error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
    };
  }

  const affiliations: any[] = Array.isArray(data?.affiliations) ? data.affiliations : [];
  const activeAff =
    affiliations.find((a) => /\bactiv[oa]\b/i.test(String(a?.status || ""))) || affiliations[0];

  const eps = String(activeAff?.entity || activeAff?.eps || data?.eps || "").trim();
  const officialName = String(data?.full_name || "").trim() || undefined;
  const estado = String(activeAff?.status || "").trim() || undefined;
  const regimen = String(activeAff?.regime || "").trim() || undefined;
  const department = String(data?.department || "").trim() || undefined;
  const municipality = String(data?.municipality || "").trim() || undefined;

  if (eps) {
    return {
      success: true,
      officialName,
      eps,
      estado,
      regimen,
      department,
      municipality,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      source,
    };
  }

  if (data?.found === true && affiliations.length === 0) {
    return {
      success: false,
      officialName,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      isExplicitlyNotFound: true,
      source,
      error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
    };
  }

  return {
    success: false,
    documentType: mappedTipo,
    documentNumber: cleanNum,
    isNetworkError: true,
    source,
    error: "Respuesta incompleta desde ADRES / Croma.",
  };
}

export async function queryCromaAdres(
  tipoDoc: string,
  numDoc: string,
  options?: CromaCallOptions,
): Promise<CromaAdresResult> {
  const mappedTipo = mapDocForCromaAdres(tipoDoc);
  const cleanNum = String(numDoc || "").replace(/\D/g, "");
  const source = "ADRES - BDUA (Croma Oficial)";
  if (!cleanNum) {
    return { success: false, source, error: "Número de documento inválido" };
  }

  const cacheKey = `${mappedTipo}:${cleanNum}`;
  const cached = await readCromaCache<CromaAdresResult>("adres", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/adres/affiliation-status/v1",
    { document_type: mappedTipo, document_number: cleanNum, cache: true },
    30000,
    options,
  );

  if (!outcome.ok) {
    return { success: false, isNetworkError: true, source, error: outcome.error };
  }

  const parsed = parseCromaAdresResponse(outcome.json, mappedTipo, cleanNum);
  if (parsed.success && parsed.eps) {
    await writeCromaCache("adres", cacheKey, parsed, options);
  }
  return parsed;
}

// ─── 2. Policía Nacional ──────────────────────────────────────────────────────

export function parseCromaPoliciaResponse(payload: any): CromaPoliciaResult {
  const source = "Policía Nacional de Colombia (Croma Oficial)";
  const data = payload?.data ?? payload ?? {};
  const status = String(data?.status || "").trim();
  const message = String(data?.message || "").trim();
  const officialName =
    typeof data?.full_name === "string" && data.full_name.trim().length > 0
      ? data.full_name.trim()
      : undefined;

  if (!status && !message && typeof data?.has_records !== "boolean") {
    return {
      success: false,
      isNetworkError: true,
      source,
      error: "Respuesta incompleta desde Policía Nacional / Croma.",
    };
  }

  const hasAntecedentes = Boolean(data?.has_records);
  const shortMessage = hasAntecedentes
    ? "⚠️ Registra asuntos pendientes con las autoridades judiciales ante la Policía Nacional."
    : status || "No tiene asuntos pendientes con las autoridades judiciales.";

  return {
    success: true,
    officialName,
    hasAntecedentes,
    antecedentesDetalle: hasAntecedentes
      ? status || "Registra asuntos pendientes con las autoridades judiciales ante la Policía Nacional"
      : undefined,
    status,
    message: shortMessage,
    checkedAt: data?.checked_at ? String(data.checked_at) : undefined,
    source,
  };
}

export async function queryCromaPolicia(
  tipoDoc: string,
  numDoc: string,
  options?: CromaCallOptions,
): Promise<CromaPoliciaResult> {
  const mappedTipo = mapDocForCromaPolicia(tipoDoc);
  const source = "Policía Nacional de Colombia (Croma Oficial)";
  if (!mappedTipo) {
    return { success: false, source, error: `Tipo de documento ${tipoDoc} no soportado en Policía Nacional` };
  }

  const cleanNum =
    mappedTipo === "PA" || mappedTipo === "DPO"
      ? String(numDoc || "").replace(/[^0-9A-Za-z-]/g, "").toUpperCase()
      : String(numDoc || "").replace(/\D/g, "");
  if (!cleanNum) {
    return { success: false, source, error: "Número de documento inválido" };
  }

  const cacheKey = `${mappedTipo}:${cleanNum}`;
  const cached = await readCromaCache<CromaPoliciaResult>("policia", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/policia/criminal-records/v1",
    { document_type: mappedTipo, document_number: cleanNum, cache: true },
    55000,
    options,
  );

  if (!outcome.ok) {
    return { success: false, isNetworkError: true, source, error: outcome.error };
  }

  const parsed = parseCromaPoliciaResponse(outcome.json);
  if (parsed.success) {
    await writeCromaCache("policia", cacheKey, parsed, options);
  }
  return parsed;
}

// ─── 3. Procuraduría General (SIRI) ───────────────────────────────────────────

export function parseCromaProcuraduriaResponse(
  payload: any,
  mappedTipo: string,
  cleanNum: string,
): CromaProcuraduriaResult {
  const source = "Procuraduría General de la Nación (Croma Oficial)";
  const data = payload?.data ?? payload ?? {};

  if (data?.found === false) {
    return {
      success: false,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      isRegisteredInSiri: false,
      isExplicitlyNotFound: true,
      statusText: "El documento no se encuentra registrado en el sistema de información SIRI de la Procuraduría.",
      source,
    };
  }

  if (data?.found === true || typeof data?.has_records === "boolean" || data?.full_name) {
    const hasSanctions = Boolean(data?.has_records);
    const officialName =
      typeof data?.full_name === "string" && data.full_name.trim().length > 0
        ? data.full_name.trim()
        : undefined;
    return {
      success: true,
      officialName,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      isRegisteredInSiri: true,
      hasSanctions,
      statusText: hasSanctions
        ? "⚠️ Registra sanciones o inhabilidades disciplinarias vigentes ante la Procuraduría General de la Nación (SIRI)."
        : "No registra sanciones ni inhabilidades vigentes ante la Procuraduría General de la Nación.",
      source,
    };
  }

  return {
    success: false,
    documentType: mappedTipo,
    documentNumber: cleanNum,
    isNetworkError: true,
    source,
    error: "Respuesta incompleta desde Procuraduría / Croma.",
  };
}

export async function queryCromaProcuraduria(
  tipoDoc: string,
  numDoc: string,
  options?: CromaCallOptions,
): Promise<CromaProcuraduriaResult> {
  const mappedTipo = mapDocForCromaProcuraduria(tipoDoc);
  const cleanNum = String(numDoc || "").replace(/\D/g, "");
  const source = "Procuraduría General de la Nación (Croma Oficial)";
  if (!mappedTipo || !cleanNum) {
    return { success: false, source, error: "Documento no soportado en Procuraduría" };
  }

  const cacheKey = `${mappedTipo}:${cleanNum}`;
  const cached = await readCromaCache<CromaProcuraduriaResult>("procuraduria", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/procuraduria/disciplinary-records/v1",
    { document_type: mappedTipo, document_number: cleanNum, cache: true },
    55000,
    options,
  );

  if (!outcome.ok) {
    return { success: false, isNetworkError: true, source, error: outcome.error };
  }

  const parsed = parseCromaProcuraduriaResponse(outcome.json, mappedTipo, cleanNum);
  if (parsed.success) {
    await writeCromaCache("procuraduria", cacheKey, parsed, options);
  }
  return parsed;
}

// ─── 4. Contraloría General (SIBOR) ───────────────────────────────────────────

export function parseCromaContraloriaResponse(payload: any): CromaContraloriaResult {
  const source = "Contraloría General de la República (SIBOR - Croma Oficial)";
  const data = payload?.data ?? payload ?? {};

  if (typeof data?.is_fiscal_responsible !== "boolean") {
    return {
      success: false,
      isNetworkError: true,
      source,
      error: "Respuesta incompleta desde Contraloría / Croma.",
    };
  }

  const isResp = Boolean(data.is_fiscal_responsible);
  const verificationCode = data?.verification_code ? String(data.verification_code).trim() : undefined;
  const statusText = isResp
    ? "⚠️ ALERTA FISCAL: Registra reporte activo en el Boletín de Responsables Fiscales (SIBOR) de la Contraloría General de la República."
    : `No registra reporte en el Boletín de Responsables Fiscales (SIBOR) de la Contraloría General de la República${verificationCode ? ` (Cód. verificación: ${verificationCode})` : ""}.`;

  return {
    success: true,
    hasFiscalResponsibility: isResp,
    verificationCode,
    certifiedAt: data?.certified_at ? String(data.certified_at) : undefined,
    statusText,
    source,
  };
}

export async function queryCromaContraloria(
  tipoDoc: string,
  numDoc: string,
  options?: CromaCallOptions,
): Promise<CromaContraloriaResult> {
  const mappedTipo = mapDocForCromaContraloria(tipoDoc);
  const cleanNum = String(numDoc || "").replace(/\D/g, "");
  const source = "Contraloría General de la República (SIBOR - Croma Oficial)";
  if (!mappedTipo || !cleanNum) {
    return { success: false, source, error: "Documento no soportado en Contraloría" };
  }

  const cacheKey = `${mappedTipo}:${cleanNum}`;
  const cached = await readCromaCache<CromaContraloriaResult>("contraloria", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/contraloria/fiscal-records/v1",
    { document_type: mappedTipo, document_number: cleanNum, cache: true },
    30000,
    options,
  );

  if (!outcome.ok) {
    return { success: false, isNetworkError: true, source, error: outcome.error };
  }

  const parsed = parseCromaContraloriaResponse(outcome.json);
  if (parsed.success) {
    await writeCromaCache("contraloria", cacheKey, parsed, options);
  }
  return parsed;
}

// ─── 5. RUES (Confecámaras vía Croma) ─────────────────────────────────────────

export function parseCromaRuesEntityResponse(payload: any): RuesCompanyDetail | null {
  const data = payload?.data ?? payload ?? {};
  const entity = data?.entity;
  if (!data?.found || !entity || !entity?.name) {
    return null;
  }

  const nit = String(entity.nit || data.document_number || "").replace(/\D/g, "");
  const dv = String(entity.verification_digit || "").trim();
  const razonSocial = String(entity.name || "").trim();
  const chamberRaw = String(entity.chamber_name || "BOGOTA").trim();
  const camaraComercio = chamberRaw.toUpperCase() === "BOGOTA" ? "Bogotá D.C." : formatTitleCaseLocal(chamberRaw);
  const categoria = String(entity.registration_category || "SOCIEDAD ó PERSONA JURIDICA PRINCIPAL ó ESAL").trim();
  const orgRaw = String(entity.legal_organization || "Sociedad Comercial").trim();
  const tipoSociedad = formatTitleCaseLocal(String(entity.society_type || "SOCIEDAD COMERCIAL"));
  const estadoMatricula = formatTitleCaseLocal(String(entity.registration_status || "ACTIVA"));

  const actividadesEconomicas: RuesActividadEconomica[] = [];
  for (const act of [entity.primary_activity, entity.secondary_activity, entity.ciiu_3, entity.ciiu_4]) {
    if (act && act.code) {
      actividadesEconomicas.push({
        codigo: String(act.code).trim(),
        descripcion: String(act.description || "").trim(),
      });
    }
  }

  const relatedParties: any[] = Array.isArray(data?.related_parties) ? data.related_parties : [];
  const principales: RepresentanteLegalInfo[] = [];
  const suplentes: RepresentanteLegalInfo[] = [];
  const todos: RepresentanteLegalInfo[] = [];

  for (const rp of relatedParties) {
    const role = String(rp?.role || "Representante Legal").trim();
    const rawDoc = String(rp?.document_number || "").trim();
    const { clean, formatted } = cleanAndFormatDocNumber(rawDoc);
    const isPrincipal =
      /principal|gerente\s+general/i.test(role) && !/suplente|judicial/i.test(role);
    const info: RepresentanteLegalInfo = {
      nombre: formatTitleCaseLocal(String(rp?.name || "").trim()),
      numeroIdentificacion: clean || rawDoc,
      numeroFormateado: formatted || rawDoc,
      tipoDocumento: String(rp?.document_type || "C.C.").toUpperCase() === "CC" ? "C.C." : String(rp?.document_type || "C.C."),
      cargo: role,
      tipoVinculoRaw: role,
      esPrincipal: isPrincipal,
      advertenciaFacultades: isPrincipal
        ? undefined
        : "Facultades restringidas o sujetas a ausencia comprobada del Representante Legal Principal.",
    };
    todos.push(info);
    if (isPrincipal) principales.push(info);
    else suplentes.push(info);
  }

  const primaryPhone = Array.isArray(entity.commercial_phones) && entity.commercial_phones.length > 0
    ? String(entity.commercial_phones[0])
    : undefined;

  return {
    found: true,
    idRm: String(entity.registry_id || `${entity.chamber_code || "04"}${entity.registration_number || ""}`),
    nit,
    dv,
    razonSocial,
    sigla: entity.acronym ? String(entity.acronym).trim() : undefined,
    tipoSociedad,
    organizacionJuridica: orgRaw.includes("SAS")
      ? "Sociedad por Acciones Simplificada (S.A.S.)"
      : formatTitleCaseLocal(orgRaw),
    organizacionJuridicaRaw: orgRaw,
    categoria,
    esSociedadPrincipal: /sociedad|principal/i.test(categoria),
    codigoCamara: String(entity.chamber_code || "04"),
    camaraComercio,
    matricula: String(entity.registration_number || "").replace(/^0+/, "") || String(entity.registration_number || ""),
    estadoMatricula,
    ultimoAnoRenovado: entity.last_renewed_year ? String(entity.last_renewed_year) : undefined,
    fechaMatricula: formatRuesDate(entity.registration_date),
    fechaRenovacion: formatRuesDate(entity.last_renewal_date),
    ciiuPrincipalCodigo: actividadesEconomicas[0]?.codigo,
    ciiuPrincipalDescripcion: actividadesEconomicas[0]?.descripcion,
    actividadesEconomicas,
    representantePrincipal: principales[0] || todos[0],
    representantesPrincipales: principales,
    representantesSuplentes: suplentes,
    todosRepresentantes: todos,
    establecimientos: [],
    direccionComercial: entity.commercial_address ? String(entity.commercial_address).trim() : undefined,
    telefonoComercial: primaryPhone,
    source: "RUES — Confecámaras (Croma Oficial)",
  };
}

export async function queryCromaRues(
  params: { nit?: string; name?: string },
  options?: CromaCallOptions,
): Promise<RuesCompanyDetail | null> {
  const cleanNit = String(params.nit || "").replace(/\D/g, "");
  const cleanName = String(params.name || "").trim();
  if (!cleanNit && !cleanName) return null;

  const cacheKey = cleanNit ? `NIT:${cleanNit}` : `NAME:${cleanName.toUpperCase()}`;
  const cached = await readCromaCache<RuesCompanyDetail>("rues", cacheKey, options);
  if (cached && cached.found) return cached;

  let targetNit = cleanNit;
  if (!targetNit && cleanName) {
    const searchOut = await postCromaJson(
      "/co/rues/entities-by-name/v1",
      { name: cleanName, page: 1, cache: true },
      30000,
      options,
    );
    if (!searchOut.ok) return null;
    const rows: any[] = Array.isArray(searchOut.json?.data?.results)
      ? searchOut.json.data.results
      : Array.isArray(searchOut.json?.data?.entities)
        ? searchOut.json.data.entities
        : [];
    const principal =
      rows.find((r) => r?.nit && /sociedad|principal/i.test(String(r?.category || r?.registration_category || ""))) ||
      rows.find((r) => r?.nit);
    if (!principal?.nit) return null;
    targetNit = String(principal.nit).replace(/\D/g, "");
  }

  if (!targetNit) return null;

  const detailOut = await postCromaJson(
    "/co/rues/entity-by-nit/v1",
    { document_number: targetNit, cache: true },
    30000,
    options,
  );
  if (!detailOut.ok) return null;

  const parsed = parseCromaRuesEntityResponse(detailOut.json);
  if (parsed && parsed.found) {
    await writeCromaCache("rues", cacheKey, parsed, options);
    await writeCromaCache("rues", `NIT:${targetNit}`, parsed, options);
  }
  return parsed;
}

// ─── 6. Supersociedades (Insolvencia / Reorganización) ────────────────────────

export function formatInsolvencyReport(res: {
  queryLabel: string;
  total: number;
  results: any[];
  asOf?: string;
}): string {
  const header = `🏢 *INSOLVENCIA EMPRESARIAL (SUPERSOCIEDADES) — VECY BIENES RAÍCES* 🇨🇴\n\n`;
  if (!res.total || res.results.length === 0) {
    return (
      header +
      `🔎 *Consulta:* ${res.queryLabel}\n` +
      `✅ *Estado:* Sin procesos de insolvencia, reorganización o liquidación reportados en Supersociedades.\n` +
      (res.asOf ? `🗓️ *Fecha corte base oficial:* ${String(res.asOf).slice(0, 10)}\n\n` : "\n") +
      `⚖️ _Fuente: Superintendencia de Sociedades (registro público empresarial)._`
    );
  }

  const lines = res.results.slice(0, 5).map((r: any, idx: number) => {
    const company = r?.company_name || r?.name || r?.razon_social || res.queryLabel;
    const nit = r?.document_number || r?.nit || "N/D";
    const processType = r?.process_type || r?.tipo_proceso || "Insolvencia";
    const status = r?.status || r?.estado || (r?.active ? "ACTIVO" : "REGISTRADO");
    const date = r?.admitted_date || r?.admission_date || r?.fecha_admision || "N/D";
    return `${idx + 1}. *${company}* (NIT ${nit})\n   • Tipo: ${processType} · Estado: ${status} · Admisión: ${date}`;
  });

  return (
    header +
    `🔎 *Consulta:* ${res.queryLabel}\n` +
    `⚠️ *Alerta Patrimonial:* Se encontraron *${res.total}* proceso(s) en Supersociedades:\n\n` +
    lines.join("\n") +
    `\n\n📌 _Recomendación:_ Antes de firmar promesa de compraventa o pagar arras, valida la capacidad legal y el juez del concurso.\n` +
    `⚖️ _Fuente: Superintendencia de Sociedades (registro público empresarial)._`
  );
}

export async function queryCromaSupersociedadesInsolvency(
  params: { nit?: string; query?: string },
  options?: CromaCallOptions,
): Promise<CromaInsolvencyResult> {
  const source = "Supersociedades (Croma Oficial)";
  const cleanNit = String(params.nit || "").replace(/\D/g, "");
  const cleanQuery = String(params.query || "").trim();
  const queryLabel = cleanNit ? `NIT ${cleanNit}` : cleanQuery;

  if (!cleanNit && !cleanQuery) {
    return {
      success: false,
      total: 0,
      hasActiveInsolvency: false,
      results: [],
      summaryText: "Consulta sin NIT ni razón social.",
      formattedReport: "Por favor indícame el NIT o la razón social exacta de la empresa a revisar en Supersociedades.",
      source,
    };
  }

  const cacheKey = cleanNit ? `NIT:${cleanNit}` : `Q:${cleanQuery.toUpperCase()}`;
  const cached = await readCromaCache<CromaInsolvencyResult>("insolvencia", cacheKey, options);
  if (cached) return cached;

  const body: Record<string, any> = { page: 1, per_page: 10 };
  if (cleanNit) body.document_number = cleanNit;
  if (cleanQuery) body.query = cleanQuery;

  const outcome = await postCromaJson(
    "/co/supersociedades/insolvency-processes-search/v1",
    body,
    15000,
    options,
  );

  if (!outcome.ok) {
    return {
      success: false,
      total: 0,
      hasActiveInsolvency: false,
      results: [],
      summaryText: "No disponible temporalmente",
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const data = outcome.json?.data ?? {};
  const results: any[] = Array.isArray(data.results) ? data.results : [];
  const total = Number(data.total ?? results.length);
  const asOf = data.as_of ? String(data.as_of) : undefined;
  const hasActiveInsolvency = total > 0;
  const summaryText = hasActiveInsolvency
    ? `⚠️ Registra ${total} proceso(s) de insolvencia/reorganización en Supersociedades.`
    : "Sin procesos de insolvencia o reorganización registrados.";

  const parsed: CromaInsolvencyResult = {
    success: true,
    total,
    hasActiveInsolvency,
    results,
    asOf,
    summaryText,
    formattedReport: formatInsolvencyReport({ queryLabel, total, results, asOf }),
    source,
  };

  await writeCromaCache("insolvencia", cacheKey, parsed, options);
  return parsed;
}

// ─── 7. Rama Judicial ─────────────────────────────────────────────────────────

export function formatRamaJudicialReport(params: {
  queryLabel: string;
  queryMode: "radicado" | "document" | "entity";
  total: number;
  cases: any[];
}): string {
  const header = `⚖️ *CONSULTA OFICIAL RAMA JUDICIAL — VECY BIENES RAÍCES* 🇨🇴\n\n`;
  if (!params.total || params.cases.length === 0) {
    return (
      header +
      `🔎 *Búsqueda:* ${params.queryLabel}\n` +
      `✅ *Resultado:* No se encontraron procesos judiciales públicos asociados.\n\n` +
      `⚖️ *_Habeas Data (Ley 1581/12):_* Consulta informativa de fuentes públicas de la Rama Judicial. No reemplaza certificación de despacho judicial.`
    );
  }

  const lines = params.cases.slice(0, 5).map((c: any, idx: number) => {
    const rad = c?.registration_number || c?.radicado || c?.llaveProceso || "N/D";
    const court = c?.court || c?.despacho || "Despacho no especificado";
    const kind = c?.case_type || c?.clase || c?.tipo || "";
    const subject = c?.subjects || c?.sujetosProcesales || c?.parties || "";
    const lastDate = c?.last_action_date || c?.fechaUltimaActuacion || c?.updated_at || "";
    const parts = [
      `${idx + 1}. *Radicado:* \`${rad}\``,
      `   • Despacho: ${court}`,
    ];
    if (kind) parts.push(`   • Clase: ${kind}`);
    if (subject) parts.push(`   • Partes: ${String(subject).slice(0, 140)}`);
    if (lastDate) parts.push(`   • Última actuación: ${String(lastDate).slice(0, 10)}`);
    return parts.join("\n");
  });

  const extra =
    params.total > 5 ? `\n\n_Se muestran los primeros 5 de ${params.total} proceso(s) registrados._` : "";

  return (
    header +
    `🔎 *Búsqueda:* ${params.queryLabel}\n` +
    `📌 *Procesos encontrados:* ${params.total}\n\n` +
    lines.join("\n") +
    extra +
    `\n\n⚖️ *_Habeas Data (Ley 1581/12):_* Consulta informativa sobre registros públicos de la Rama Judicial. Para revisión jurídica de riesgo patrimonial o embargos, habla con Eduardo y Jani al +57 316 656 9719.`
  );
}

export async function queryCromaRamaJudicial(
  params: {
    radicado?: string;
    documentNumber?: string;
    documentType?: string;
    name?: string;
    entityType?: "natural" | "juridical";
    activeOnly?: boolean;
  },
  options?: CromaCallOptions,
): Promise<CromaRamaJudicialResult> {
  const source = "Rama Judicial (Croma Oficial)";
  const cleanRad = String(params.radicado || "").replace(/\D/g, "");
  const cleanDoc = String(params.documentNumber || "").replace(/\D/g, "");
  const cleanName = String(params.name || "").trim();

  let queryMode: "radicado" | "document" | "entity";
  let path: string;
  let body: Record<string, any>;
  let queryLabel: string;
  let cacheKey: string;

  if (cleanRad.length >= 18) {
    queryMode = "radicado";
    path = "/co/rama-judicial/cases-by-radicado/v1";
    body = { registration_number: cleanRad, cache: true };
    queryLabel = `Radicado ${cleanRad}`;
    cacheKey = `RAD:${cleanRad}`;
  } else if (cleanDoc.length >= 5) {
    queryMode = "document";
    const docType = mapDocForCromaRamaJudicial(params.documentType);
    path = "/co/rama-judicial/cases-by-document/v1";
    body = { document_type: docType, document_number: cleanDoc, cache: true };
    queryLabel = `${docType} ${cleanDoc}`;
    cacheKey = `DOC:${docType}:${cleanDoc}`;
  } else if (cleanName.length >= 3) {
    queryMode = "entity";
    const entityType = params.entityType || "natural";
    path = "/co/rama-judicial/cases-by-entity/v1";
    body = {
      name: cleanName,
      entity_type: entityType,
      active_only: Boolean(params.activeOnly),
      page: 1,
      cache: true,
    };
    queryLabel = `${cleanName} (${entityType === "juridical" ? "Persona Jurídica" : "Persona Natural"})`;
    cacheKey = `ENT:${entityType}:${cleanName.toUpperCase()}:${params.activeOnly ? "1" : "0"}`;
  } else {
    return {
      success: false,
      found: false,
      total: 0,
      cases: [],
      queryMode: "document",
      formattedReport:
        "Para consultar procesos en la Rama Judicial necesito el *número de radicado (23 dígitos)*, el *número de documento (cédula o NIT)* o el *nombre / razón social* exacto.",
      source,
    };
  }

  const cached = await readCromaCache<CromaRamaJudicialResult>("rama_judicial", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(path, body, 30000, options);
  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      total: 0,
      cases: [],
      queryMode,
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const data = outcome.json?.data ?? {};
  const cases: any[] = Array.isArray(data.cases)
    ? data.cases
    : Array.isArray(data.results)
      ? data.results
      : [];
  const total = Number(data.total ?? cases.length);
  const found = Boolean(data.found ?? total > 0);

  const parsed: CromaRamaJudicialResult = {
    success: true,
    found,
    total,
    cases,
    queryMode,
    formattedReport: formatRamaJudicialReport({ queryLabel, queryMode, total, cases }),
    source,
  };

  await writeCromaCache("rama_judicial", cacheKey, parsed, options);
  return parsed;
}

// ─── 8. IGAC Folio History ────────────────────────────────────────────────────

export function formatIgacFolioReport(params: {
  registrationNumber: string;
  found: boolean;
  municipality?: string;
  department?: string;
  zone?: string;
  count: number;
  annotations: any[];
  asOf?: string;
}): string {
  const header = `🏠 *HISTORIAL CATASTRAL IGAC (FOLIO DE MATRÍCULA) — VECY BIENES RAÍCES* 🇨🇴\n\n`;
  if (!params.found || params.count === 0) {
    return (
      header +
      `📄 *Matrícula consultada:* \`${params.registrationNumber}\`\n` +
      `ℹ️ *Resultado:* No se registran transacciones públicas para este folio en la base histórica del IGAC.\n\n` +
      `📌 _Aclaración importante:_ Esta consulta es un insumo público del IGAC y *no sustituye* el Certificado de Tradición y Libertad (CTL) oficial expedido por la Superintendencia de Notariado y Registro (SNR).`
    );
  }

  const location = [params.municipality, params.department].filter(Boolean).join(", ");
  const lines = params.annotations.slice(0, 6).map((a: any, idx: number) => {
    const act = a?.act_name || a?.act_description || a?.act_code || "Acto registral";
    const date = a?.date || a?.year || "N/D";
    const val = a?.value ? ` · Valor: $${Number(a.value).toLocaleString("es-CO")}` : "";
    return `${idx + 1}. *${act}* (${date})${val}`;
  });

  return (
    header +
    `📄 *Matrícula:* \`${params.registrationNumber}\`\n` +
    (location ? `📍 *Ubicación:* ${location}${params.zone ? ` (${params.zone})` : ""}\n` : "") +
    `📌 *Anotaciones públicas:* ${params.count}\n\n` +
    lines.join("\n") +
    `\n\n📌 _Aclaración importante:_ Este historial público del IGAC es referencial y *no sustituye* el Certificado de Tradición y Libertad (CTL) oficial pago de la SNR (para estudio de títulos completo, indícame el PDF del CTL o habla con Eduardo y Jani al +57 316 656 9719).`
  );
}

export async function queryCromaIgacFolioHistory(
  registrationNumber: string,
  options?: CromaCallOptions,
): Promise<CromaIgacFolioResult> {
  const source = "IGAC Transacciones (Croma Oficial)";
  const cleanFolio = String(registrationNumber || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!cleanFolio || cleanFolio.length < 4) {
    return {
      success: false,
      found: false,
      registrationNumber: cleanFolio,
      count: 0,
      annotations: [],
      formattedReport:
        "Por favor indícame el número de matrícula inmobiliaria completo (por ejemplo `50N-20123456`).",
      source,
    };
  }

  const cached = await readCromaCache<CromaIgacFolioResult>("igac_folio", cleanFolio, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/igac-transactions/folio-history/v1",
    { registration_number: cleanFolio },
    15000,
    options,
  );

  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      registrationNumber: cleanFolio,
      count: 0,
      annotations: [],
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const data = outcome.json?.data ?? {};
  const annotations: any[] = Array.isArray(data.annotations) ? data.annotations : [];
  const count = Number(data.count ?? annotations.length);
  const found = Boolean(data.found && count > 0);
  const municipality = data.municipality ? String(data.municipality) : undefined;
  const department = data.department ? String(data.department) : undefined;
  const zone = data.zone ? String(data.zone) : undefined;
  const asOf = data.as_of ? String(data.as_of) : undefined;

  const parsed: CromaIgacFolioResult = {
    success: true,
    found,
    registrationNumber: String(data.registration_number || cleanFolio),
    municipality,
    department,
    zone,
    count,
    annotations,
    asOf,
    formattedReport: formatIgacFolioReport({
      registrationNumber: String(data.registration_number || cleanFolio),
      found,
      municipality,
      department,
      zone,
      count,
      annotations,
      asOf,
    }),
    source,
  };

  await writeCromaCache("igac_folio", cleanFolio, parsed, options);
  return parsed;
}

// ─── UTILIDAD NUMÉRICA (MEDIANA) ──────────────────────────────────────────────

function computeMedian(values: number[]): number | undefined {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return undefined;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return Math.round(valid[mid]);
  return Math.round((valid[mid - 1] + valid[mid]) / 2);
}

function formatCopLocal(val: number): string {
  return `$${Math.round(val).toLocaleString("es-CO")}`;
}

// ─── 9. Datos Abiertos Bogotá — Estrato Oficial por CHIP ──────────────────────

export interface CromaBogotaStratumResult {
  success: boolean;
  found: boolean;
  chip: string;
  stratum?: number;
  lotCode?: string;
  blockCode?: string;
  sectorCode?: string;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaBogotaStratumResponse(payload: any, cleanChip: string): CromaBogotaStratumResult {
  const source = "Datos Abiertos Bogotá — Estrato Oficial (Croma)";
  const data = payload?.data ?? payload ?? {};
  const unit = data?.unit;
  const rawStratum = unit?.stratum ?? data?.stratum;
  const stratumNum = rawStratum !== undefined && rawStratum !== null && rawStratum !== "" ? Number(rawStratum) : undefined;
  const found = Boolean(data?.found && Number.isFinite(stratumNum));
  const chip = String(data?.chip || unit?.chip || cleanChip).toUpperCase();
  const lotCode = unit?.lot_code ? String(unit.lot_code) : undefined;
  const blockCode = unit?.block_code ? String(unit.block_code) : undefined;
  const sectorCode = unit?.sector_code ? String(unit.sector_code) : undefined;
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  const formattedReport = found
    ? [
        `🏷️ *ESTRATO OFICIAL BOGOTÁ — VECY BIENES RAÍCES* 🇨🇴`,
        ``,
        `• *CHIP:* \`${chip}\``,
        stratumNum === 0
          ? `• *Estrato socioeconómico oficial:* *Estrato 0* _(sin estrato residencial asignado — habitual en predios comerciales, industriales, dotacionales o lotes)_`
          : `• *Estrato socioeconómico oficial:* *Estrato ${stratumNum}*`,
        ...(lotCode ? [`• *Código lote catastral:* \`${lotCode}\``] : []),
        ...(blockCode ? [`• *Manzana catastral:* \`${blockCode}\``] : []),
        ...(asOf ? [`• *Fecha corte oficial:* ${asOf.slice(0, 10)}`] : []),
        ``,
        `⚖️ _Fuente: Datos Abiertos Bogotá (Catastro / Planeación Distrital)._`,
      ].join("\n")
    : `🏷️ *ESTRATO OFICIAL BOGOTÁ — VECY BIENES RAÍCES* 🇨🇴\n\nℹ️ No se encontró estrato socioeconómico registrado para el CHIP \`${chip}\` en Datos Abiertos Bogotá. Verifica que el código CHIP esté escrito correctamente (ej. \`AAA0087JAUZ\`).`;

  return {
    success: true,
    found,
    chip,
    stratum: found ? stratumNum : undefined,
    lotCode,
    blockCode,
    sectorCode,
    asOf,
    formattedReport,
    source,
  };
}

export async function queryCromaBogotaStratum(
  chip: string,
  options?: CromaCallOptions,
): Promise<CromaBogotaStratumResult> {
  const source = "Datos Abiertos Bogotá — Estrato Oficial (Croma)";
  const cleanChip = String(chip || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^AAA[0-9A-Z]{6,12}$/.test(cleanChip)) {
    return {
      success: false,
      found: false,
      chip: cleanChip,
      formattedReport: "Por favor indícame un código CHIP válido de Bogotá (inicia por `AAA`, ej. `AAA0087JAUZ`).",
      source,
    };
  }

  const cached = await readCromaCache<CromaBogotaStratumResult>("bogota_stratum", cleanChip, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/bogota-datos/stratum/v1",
    { chip: cleanChip },
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      chip: cleanChip,
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaBogotaStratumResponse(outcome.json, cleanChip);
  await writeCromaCache("bogota_stratum", cleanChip, parsed, options);
  return parsed;
}

// ─── 10. Metro de Bogotá — Proximidad a Estaciones ────────────────────────────

export interface CromaMetroProximityResult {
  success: boolean;
  nearestStationName?: string;
  nearestStationLine?: number;
  nearestStationStatus?: string;
  distanceMeters?: number;
  stationsWithin1km: number;
  insideInterventionLimit: boolean;
  interventionLimitDistanceMeters?: number;
  hasParcelAffectation: boolean;
  parcelsWithin100m: number;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaMetroProximityResponse(payload: any): CromaMetroProximityResult {
  const source = "Empresa Metro de Bogotá (Croma Oficial)";
  const data = payload?.data ?? payload ?? {};
  const ns = data?.nearest_station;
  const nearestStationName = ns?.name || ns?.common_name ? String(ns.name || ns.common_name) : undefined;
  const nearestStationLine = ns?.line !== undefined ? Number(ns.line) : undefined;
  const nearestStationStatus = ns?.status ? String(ns.status) : undefined;
  const distanceMeters = ns?.distance_m !== undefined ? Math.round(Number(ns.distance_m)) : undefined;
  const stationsWithin1km = Number(data?.stations_within_1km ?? 0);
  const insideInterventionLimit = Boolean(data?.inside_intervention_limit);
  const interventionLimitDistanceMeters =
    data?.intervention_limit_distance_m !== undefined
      ? Math.round(Number(data.intervention_limit_distance_m))
      : undefined;
  const hasParcelAffectation = Boolean(data?.parcel);
  const parcelsWithin100m = Number(data?.parcels_within_100m ?? 0);
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  const lines: string[] = [
    `🚇 *PROXIMIDAD METRO DE BOGOTÁ — VECY BIENES RAÍCES* 🇨🇴`,
    ``,
    ...(nearestStationName
      ? [
          `• *Estación más cercana:* ${nearestStationName}${nearestStationLine ? ` (Línea ${nearestStationLine})` : ""}${nearestStationStatus ? ` — ${nearestStationStatus}` : ""}`,
          `• *Distancia aproximada:* ${distanceMeters !== undefined ? `${distanceMeters.toLocaleString("es-CO")} m` : "N/D"}`,
        ]
      : [`• Sin estación del Metro cercana identificada en las coordenadas dadas.`]),
    `• *Estaciones en radio de 1 km:* ${stationsWithin1km}`,
    insideInterventionLimit
      ? `• ⚠️ *Zona de intervención:* Dentro del límite de intervención del proyecto Metro.`
      : `• *Zona de intervención:* Fuera del límite de intervención${interventionLimitDistanceMeters !== undefined ? ` (a ${interventionLimitDistanceMeters.toLocaleString("es-CO")} m)` : ""}.`,
    hasParcelAffectation
      ? `• ⚠️ *ALERTA PREDIAL:* El punto cae sobre un predio requerido para obra Línea 1 del Metro.`
      : `• ✅ *Predio requerido Línea 1:* Sin afectación predial directa en el punto consultado${parcelsWithin100m > 0 ? ` (${parcelsWithin100m} predio(s) requeridos en 100 m)` : ""}.`,
    ``,
    `⚖️ _Fuente: Empresa Metro de Bogotá (Línea 1 en construcción y Línea 2 en diseño)._`,
  ];

  return {
    success: true,
    nearestStationName,
    nearestStationLine,
    nearestStationStatus,
    distanceMeters,
    stationsWithin1km,
    insideInterventionLimit,
    interventionLimitDistanceMeters,
    hasParcelAffectation,
    parcelsWithin100m,
    asOf,
    formattedReport: lines.join("\n"),
    source,
  };
}

export async function queryCromaMetroBogotaProximity(
  latitude: number,
  longitude: number,
  options?: CromaCallOptions,
): Promise<CromaMetroProximityResult> {
  const source = "Empresa Metro de Bogotá (Croma Oficial)";
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return {
      success: false,
      stationsWithin1km: 0,
      insideInterventionLimit: false,
      hasParcelAffectation: false,
      parcelsWithin100m: 0,
      formattedReport: "Necesito coordenadas válidas de Bogotá (latitud y longitud) para medir la proximidad al Metro.",
      source,
    };
  }

  const latRounded = Number(latitude.toFixed(4));
  const lonRounded = Number(longitude.toFixed(4));
  const cacheKey = `${latRounded}:${lonRounded}`;
  const cached = await readCromaCache<CromaMetroProximityResult>("metro_proximity", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/metro-bogota/proximity/v1",
    { latitude: latRounded, longitude: lonRounded },
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      stationsWithin1km: 0,
      insideInterventionLimit: false,
      hasParcelAffectation: false,
      parcelsWithin100m: 0,
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaMetroProximityResponse(outcome.json);
  await writeCromaCache("metro_proximity", cacheKey, parsed, options);
  return parsed;
}

// ─── 11. Metro de Bogotá — Afectación Predial por CHIP (Línea 1) ──────────────

export interface CromaMetroParcelsResult {
  success: boolean;
  affected: boolean;
  total: number;
  chip: string;
  parcels: Array<{
    id?: string;
    chip?: string;
    address?: string;
    line?: number;
    latitude?: number;
    longitude?: number;
    areaM2?: number;
  }>;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaMetroParcelsResponse(payload: any, cleanChip: string): CromaMetroParcelsResult {
  const source = "Empresa Metro de Bogotá — Afectación Predial L1 (Croma)";
  const data = payload?.data ?? payload ?? {};
  const rawParcels: any[] = Array.isArray(data?.parcels) ? data.parcels : [];
  const total = Number(data?.total ?? rawParcels.length);
  const affected = total > 0 && rawParcels.length > 0;
  const parcels = rawParcels.map((p) => ({
    id: p?.id ? String(p.id) : undefined,
    chip: p?.chip ? String(p.chip) : undefined,
    address: p?.address ? String(p.address) : undefined,
    line: p?.line !== undefined ? Number(p.line) : undefined,
    latitude: p?.latitude !== undefined ? Number(p.latitude) : undefined,
    longitude: p?.longitude !== undefined ? Number(p.longitude) : undefined,
    areaM2: p?.area_m2 !== undefined ? Number(p.area_m2) : undefined,
  }));
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  const formattedReport = affected
    ? [
        `🚇 *PROXIMIDAD METRO DE BOGOTÁ — ALERTA DE AFECTACIÓN PREDIAL* ⚠️`,
        ``,
        `• *CHIP:* \`${cleanChip}\``,
        `• ⚠️ *Estado:* Predio identificado en el listado público de inmuebles requeridos para la *Línea ${parcels[0]?.line || 1} del Metro de Bogotá*.`,
        ...(parcels[0]?.address ? [`• *Dirección registrada:* ${parcels[0].address}`] : []),
        ...(parcels[0]?.areaM2 ? [`• *Área referencial:* ${parcels[0].areaM2.toLocaleString("es-CO")} m²`] : []),
        ``,
        `📌 _Recomendación jurídica:_ Antes de firmar promesa o pagar arras, valida afectaciones y certificados directamente ante la Empresa Metro de Bogotá.`,
      ].join("\n")
    : `🚇 *PROXIMIDAD METRO DE BOGOTÁ — AFECTACIÓN PREDIAL* ✅\n\n• *CHIP:* \`${cleanChip}\`\n• ✅ *Estado:* Sin afectación predial registrada en el listado público de predios requeridos para Línea 1 del Metro de Bogotá.`;

  return {
    success: true,
    affected,
    total,
    chip: cleanChip,
    parcels,
    asOf,
    formattedReport,
    source,
  };
}

export async function queryCromaMetroBogotaParcelsByChip(
  chip: string,
  options?: CromaCallOptions,
): Promise<CromaMetroParcelsResult> {
  const source = "Empresa Metro de Bogotá — Afectación Predial L1 (Croma)";
  const cleanChip = String(chip || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^AAA[0-9A-Z]{6,12}$/.test(cleanChip)) {
    return {
      success: false,
      affected: false,
      total: 0,
      chip: cleanChip,
      parcels: [],
      formattedReport: "Necesito un código CHIP válido de Bogotá (ej. `AAA0011RDTO`) para validar afectación del Metro.",
      source,
    };
  }

  const cached = await readCromaCache<CromaMetroParcelsResult>("metro_parcels", cleanChip, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/metro-bogota/parcels-search/v1",
    { chip: cleanChip, per_page: 5 },
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      affected: false,
      total: 0,
      chip: cleanChip,
      parcels: [],
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaMetroParcelsResponse(outcome.json, cleanChip);
  await writeCromaCache("metro_parcels", cleanChip, parsed, options);
  return parsed;
}

// ─── 12. UPRA — Precios Comerciales de Tierras Rurales ────────────────────────

export interface CromaUpraLandPricesResult {
  success: boolean;
  found: boolean;
  count: number;
  municipalityCode: string;
  municipalityName?: string;
  departmentName?: string;
  valuationYear?: number;
  minCopPerHa?: number;
  maxCopPerHa?: number;
  medianCopPerHa?: number;
  medianCopPerFanegada?: number;
  medianCopPerM2?: number;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaUpraLandPricesResponse(
  payload: any,
  municipalityCode: string,
): CromaUpraLandPricesResult {
  const source = "UPRA — Precios Comerciales Tierras Rurales (Croma)";
  const data = payload?.data ?? payload ?? {};
  const results: any[] = Array.isArray(data?.results) ? data.results : [];
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  if (results.length === 0) {
    return {
      success: true,
      found: false,
      count: 0,
      municipalityCode,
      asOf,
      formattedReport: `🌾 *PRECIOS RURALES UPRA — VECY BIENES RAÍCES* 🇨🇴\n\nℹ️ No se encontraron zonas rurales con precio comercial publicado por UPRA para el municipio DANE \`${municipalityCode}\` (UPRA cubre 18 departamentos priorizados).`,
      source,
    };
  }

  const mins = results.map((r) => Number(r?.min_price_cop_per_ha)).filter((v) => Number.isFinite(v) && v > 0);
  const maxs = results.map((r) => Number(r?.max_price_cop_per_ha)).filter((v) => Number.isFinite(v) && v > 0);
  const mids = results
    .map((r) => {
      const a = Number(r?.min_price_cop_per_ha);
      const b = Number(r?.max_price_cop_per_ha);
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) return (a + b) / 2;
      if (Number.isFinite(a) && a > 0) return a;
      if (Number.isFinite(b) && b > 0) return b;
      return NaN;
    })
    .filter((v) => Number.isFinite(v) && v > 0);

  const minCopPerHa = mins.length > 0 ? Math.min(...mins) : undefined;
  const maxCopPerHa = maxs.length > 0 ? Math.max(...maxs) : undefined;
  const medianCopPerHa = computeMedian(mids);
  const medianCopPerFanegada = medianCopPerHa ? Math.round(medianCopPerHa * 0.64) : undefined;
  const medianCopPerM2 = medianCopPerHa ? Math.round(medianCopPerHa / 10000) : undefined;
  const valuationYears = results.map((r) => Number(r?.valuation_year)).filter((v) => Number.isFinite(v) && v > 1990);
  const valuationYear = valuationYears.length > 0 ? Math.max(...valuationYears) : undefined;
  const municipalityName = results[0]?.municipality ? String(results[0].municipality) : undefined;
  const departmentName = results[0]?.department ? String(results[0].department) : undefined;

  const formattedReport = [
    `🌾 *PRECIOS RURALES UPRA — VECY BIENES RAÍCES* 🇨🇴`,
    ``,
    `• *Municipio:* ${municipalityName || municipalityCode}${departmentName ? `, ${departmentName}` : ""} (DANE \`${municipalityCode}\`)`,
    `• *Zonas analizadas:* ${results.length}${valuationYear ? ` (Año base UPRA: ${valuationYear})` : ""}`,
    ...(medianCopPerHa
      ? [`• *Mediana comercial por Hectárea:* ${formatCopLocal(medianCopPerHa)}/ha`]
      : []),
    ...(medianCopPerFanegada
      ? [`• *Mediana por Fanegada (6.400 m²):* ${formatCopLocal(medianCopPerFanegada)}`]
      : []),
    ...(medianCopPerM2
      ? [`• *Equivalente por m²:* ${formatCopLocal(medianCopPerM2)}/m²`]
      : []),
    ...(minCopPerHa && maxCopPerHa
      ? [`• *Rango observado:* ${formatCopLocal(minCopPerHa)} – ${formatCopLocal(maxCopPerHa)}/ha`]
      : []),
    ``,
    `📌 _Nota técnica:_ Referencia comercial rural oficial de la UPRA. Ajustar por agua, vía pavimentada, topografía y construcciones.`,
  ].join("\n");

  return {
    success: true,
    found: Boolean(medianCopPerHa),
    count: results.length,
    municipalityCode,
    municipalityName,
    departmentName,
    valuationYear,
    minCopPerHa,
    maxCopPerHa,
    medianCopPerHa,
    medianCopPerFanegada,
    medianCopPerM2,
    asOf,
    formattedReport,
    source,
  };
}

export async function queryCromaUpraLandPrices(
  municipalityCode: string,
  options?: CromaCallOptions,
): Promise<CromaUpraLandPricesResult> {
  const source = "UPRA — Precios Comerciales Tierras Rurales (Croma)";
  const cleanCode = String(municipalityCode || "").replace(/\D/g, "");
  if (cleanCode.length !== 5) {
    return {
      success: false,
      found: false,
      count: 0,
      municipalityCode: cleanCode,
      formattedReport: "Necesito un código DANE municipal de 5 dígitos (ej. `73001` para Ibagué) para consultar UPRA.",
      source,
    };
  }

  const cached = await readCromaCache<CromaUpraLandPricesResult>("upra_rural", cleanCode, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/upra/land-prices-search/v1",
    { municipality_code: cleanCode, per_page: 20 },
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      count: 0,
      municipalityCode: cleanCode,
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaUpraLandPricesResponse(outcome.json, cleanCode);
  await writeCromaCache("upra_rural", cleanCode, parsed, options);
  return parsed;
}

// ─── 13. IGAC — Zonas Homogéneas Geoeconómicas ────────────────────────────────

export interface CromaIgacEconomicZonesResult {
  success: boolean;
  found: boolean;
  municipalityCode: string;
  zone: "urban" | "rural";
  count: number;
  medianValuePerM2?: number;
  minValuePerM2?: number;
  maxValuePerM2?: number;
  medianValuePerHa?: number;
  minValuePerHa?: number;
  maxValuePerHa?: number;
  validFrom?: string;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaIgacEconomicZonesResponse(
  payload: any,
  municipalityCode: string,
  zone: "urban" | "rural",
): CromaIgacEconomicZonesResult {
  const source = "IGAC — Zonas Homogéneas Geoeconómicas (Croma)";
  const data = payload?.data ?? payload ?? {};
  const results: any[] = Array.isArray(data?.results) ? data.results : [];
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  const valsPerM2 = results.map((r) => Number(r?.value_per_m2)).filter((v) => Number.isFinite(v) && v > 0);
  const valsPerHa = results.map((r) => Number(r?.value_per_hectare)).filter((v) => Number.isFinite(v) && v > 0);
  const dates = results.map((r) => String(r?.valid_from || "")).filter(Boolean).sort();
  const validFrom = dates.length > 0 ? dates[dates.length - 1] : undefined;

  const found = zone === "urban" ? valsPerM2.length > 0 : valsPerHa.length > 0 || valsPerM2.length > 0;
  const medianValuePerM2 = computeMedian(valsPerM2);
  const minValuePerM2 = valsPerM2.length > 0 ? Math.min(...valsPerM2) : undefined;
  const maxValuePerM2 = valsPerM2.length > 0 ? Math.max(...valsPerM2) : undefined;
  const medianValuePerHa = computeMedian(valsPerHa);
  const minValuePerHa = valsPerHa.length > 0 ? Math.min(...valsPerHa) : undefined;
  const maxValuePerHa = valsPerHa.length > 0 ? Math.max(...valsPerHa) : undefined;

  const formattedReport = found
    ? [
        `🗺️ *ZONAS GEOECONÓMICAS IGAC — VECY BIENES RAÍCES* 🇨🇴`,
        ``,
        `• *Municipio DANE:* \`${municipalityCode}\` · *Zona:* ${zone === "rural" ? "Rural" : "Urbana"}`,
        `• *Zonas analizadas:* ${results.length}${validFrom ? ` (Vigencia: ${validFrom})` : ""}`,
        ...(medianValuePerM2
          ? [
              `• *Mediana catastral de suelo:* ${formatCopLocal(medianValuePerM2)}/m²`,
              `• *Rango catastral:* ${formatCopLocal(minValuePerM2 || medianValuePerM2)} – ${formatCopLocal(maxValuePerM2 || medianValuePerM2)}/m²`,
            ]
          : []),
        ...(medianValuePerHa
          ? [
              `• *Mediana catastral rural:* ${formatCopLocal(medianValuePerHa)}/ha (${formatCopLocal(Math.round(medianValuePerHa * 0.64))}/fanegada)`,
              `• *Rango catastral rural:* ${formatCopLocal(minValuePerHa || medianValuePerHa)} – ${formatCopLocal(maxValuePerHa || medianValuePerHa)}/ha`,
            ]
          : []),
        ``,
        `📌 _Aclaración:_ El valor geoeconómico IGAC corresponde al valor catastral oficial del suelo (útil como piso técnico, suele diferir del precio comercial de venta).`,
      ].join("\n")
    : `🗺️ *ZONAS GEOECONÓMICAS IGAC — VECY BIENES RAÍCES* 🇨🇴\n\nℹ️ No se encontraron zonas geoeconómicas IGAC para el municipio DANE \`${municipalityCode}\` (Bogotá, Medellín, Cali, Barranquilla y Antioquia administran catastro propio fuera de IGAC).`;

  return {
    success: true,
    found,
    municipalityCode,
    zone,
    count: results.length,
    medianValuePerM2,
    minValuePerM2,
    maxValuePerM2,
    medianValuePerHa,
    minValuePerHa,
    maxValuePerHa,
    validFrom,
    asOf,
    formattedReport,
    source,
  };
}

export async function queryCromaIgacEconomicZones(
  municipalityCode: string,
  zone: "urban" | "rural" = "urban",
  options?: CromaCallOptions,
): Promise<CromaIgacEconomicZonesResult> {
  const source = "IGAC — Zonas Homogéneas Geoeconómicas (Croma)";
  const cleanCode = String(municipalityCode || "").replace(/\D/g, "");
  if (cleanCode.length !== 5) {
    return {
      success: false,
      found: false,
      municipalityCode: cleanCode,
      zone,
      count: 0,
      formattedReport: "Necesito un código DANE municipal de 5 dígitos para consultar zonas geoeconómicas IGAC.",
      source,
    };
  }

  const cacheKey = `${cleanCode}:${zone}`;
  const cached = await readCromaCache<CromaIgacEconomicZonesResult>("igac_econ_zones", cacheKey, options);
  if (cached) return cached;

  const outcome = await postCromaJson(
    "/co/igac/economic-zones-search/v1",
    { municipality_code: cleanCode, zone, per_page: 25 },
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      municipalityCode: cleanCode,
      zone,
      count: 0,
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaIgacEconomicZonesResponse(outcome.json, cleanCode, zone);
  await writeCromaCache("igac_econ_zones", cacheKey, parsed, options);
  return parsed;
}

// ─── 14. IGAC — Veredas Rurales ───────────────────────────────────────────────

export interface CromaIgacRuralDistrictsResult {
  success: boolean;
  found: boolean;
  municipalityCode: string;
  total: number;
  veredas: Array<{
    code: string;
    name: string;
    latitude?: number;
    longitude?: number;
  }>;
  asOf?: string;
  formattedReport: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export function parseCromaIgacRuralDistrictsResponse(
  payload: any,
  municipalityCode: string,
): CromaIgacRuralDistrictsResult {
  const source = "IGAC — Veredas Rurales (Croma)";
  const data = payload?.data ?? payload ?? {};
  const results: any[] = Array.isArray(data?.results) ? data.results : [];
  const total = Number(data?.total ?? results.length);
  const veredas = results
    .map((v) => ({
      code: String(v?.code || ""),
      name: String(v?.name || "").trim(),
      latitude: v?.latitude !== undefined ? Number(v.latitude) : undefined,
      longitude: v?.longitude !== undefined ? Number(v.longitude) : undefined,
    }))
    .filter((v) => v.name);
  const asOf = data?.as_of ? String(data.as_of) : undefined;

  const formattedReport = veredas.length > 0
    ? [
        `🌿 *VEREDAS RURALES IGAC — VECY BIENES RAÍCES* 🇨🇴`,
        ``,
        `• *Municipio DANE:* \`${municipalityCode}\` · *Total veredas:* ${total}`,
        ...veredas.slice(0, 15).map((v) => `• ${formatTitleCaseLocal(v.name)} (\`${v.code}\`)`),
      ].join("\n")
    : `🌿 *VEREDAS RURALES IGAC* — No se encontraron veredas para el municipio DANE \`${municipalityCode}\`.`;

  return {
    success: true,
    found: veredas.length > 0,
    municipalityCode,
    total,
    veredas,
    asOf,
    formattedReport,
    source,
  };
}

export async function queryCromaIgacRuralDistricts(
  municipalityCode: string,
  query?: string,
  options?: CromaCallOptions,
): Promise<CromaIgacRuralDistrictsResult> {
  const source = "IGAC — Veredas Rurales (Croma)";
  const cleanCode = String(municipalityCode || "").replace(/\D/g, "");
  if (cleanCode.length !== 5) {
    return {
      success: false,
      found: false,
      municipalityCode: cleanCode,
      total: 0,
      veredas: [],
      formattedReport: "Necesito un código DANE municipal de 5 dígitos para listar veredas rurales IGAC.",
      source,
    };
  }

  const cleanQ = String(query || "").trim();
  const cacheKey = cleanQ ? `${cleanCode}:${cleanQ.toUpperCase()}` : `${cleanCode}:ALL`;
  const cached = await readCromaCache<CromaIgacRuralDistrictsResult>("igac_veredas", cacheKey, options);
  if (cached) return cached;

  const body: Record<string, any> = { municipality_code: cleanCode, per_page: 20 };
  if (cleanQ) body.query = cleanQ;

  const outcome = await postCromaJson(
    "/co/igac/rural-districts-search/v1",
    body,
    15000,
    options,
  );
  if (!outcome.ok) {
    return {
      success: false,
      found: false,
      municipalityCode: cleanCode,
      total: 0,
      veredas: [],
      formattedReport: "",
      source,
      isNetworkError: true,
      error: outcome.error,
    };
  }

  const parsed = parseCromaIgacRuralDistrictsResponse(outcome.json, cleanCode);
  await writeCromaCache("igac_veredas", cacheKey, parsed, options);
  return parsed;
}
