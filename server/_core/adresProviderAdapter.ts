/**
 * Adaptador Oficial Multi-Proveedor para ADRES / EPS (BDUA Colombia) + Caché Persistente 7 Días (v34.58)
 *
 * Permite consultar afiliación a EPS de forma directa y sin fricción mediante proveedores autorizados
 * (Verifik /v2/co/adres o API corporativa configurable estilo TusDatos/Truora) con caché persistente
 * en PostgreSQL (`pendingSessions`), control diario de presupuesto (`ADRES_API_DAILY_CAP`) y
 * respaldo oficial $0 COP (https://www.adres.gov.co/consulte-su-eps).
 */
import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { pendingSessions } from "../../drizzle/schema";

export const ADRES_OFFICIAL_SELF_CHECK_URL = "https://www.adres.gov.co/consulte-su-eps";
export const DEFAULT_ADRES_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_ADRES_DAILY_CAP = 100;

export type AdresProviderKind = "verifik" | "custom_api" | "portal_estatal_respaldo";

export interface AdresProviderConfig {
  provider: AdresProviderKind;
  configured: boolean;
  endpointLabel: string;
  dailyCap: number;
}

export interface AdresProviderLookupResult {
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
  provider?: AdresProviderKind;
  isExplicitlyNotFound?: boolean;
  isNetworkError?: boolean;
  error?: string;
}

export interface AdresPersistentCacheEntry {
  fullName?: string;
  eps: string;
  estado?: string;
  regimen?: string;
  department?: string;
  municipality?: string;
  source?: string;
  cachedAt: number;
}

export interface AdresUsageStats {
  dateKey: string;
  activeProvider: AdresProviderKind;
  configured: boolean;
  configuredProviders: AdresProviderKind[];
  endpointLabel: string;
  apiCallsToday: number;
  dailyCap: number;
  utilizationPct: number;
  capExhausted: boolean;
  cacheHitsToday: number;
  persistentCacheHitsToday: number;
  fallbackLinkDeliveriesToday: number;
  officialSelfCheckUrl: string;
}

function getBogotaDateKey(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function getAdresCacheTtlMs(): number {
  const customHours = Number(process.env.ADRES_CACHE_TTL_HOURS || "");
  if (Number.isFinite(customHours) && customHours > 0) {
    return customHours * 60 * 60 * 1000;
  }
  return DEFAULT_ADRES_CACHE_TTL_MS;
}

function getConfiguredDailyCap(): number {
  const raw = Number(process.env.ADRES_API_DAILY_CAP || "");
  if (Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  return DEFAULT_ADRES_DAILY_CAP;
}

function getVerifikToken(): string {
  return String(process.env.VERIFIK_API_TOKEN || process.env.VERIFIK_API_KEY || "").trim();
}

function getCustomApiUrl(): string {
  return String(process.env.ADRES_EXTERNAL_API_URL || "").trim();
}

function safeHostnameLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname || "api-externa-adres";
  } catch {
    return "api-externa-adres";
  }
}

let trackedDateKey = getBogotaDateKey();
let apiCallsToday = 0;
let cacheHitsToday = 0;
let persistentCacheHitsToday = 0;
let fallbackLinkDeliveriesToday = 0;

function ensureDailyCounterWindow(): string {
  const today = getBogotaDateKey();
  if (trackedDateKey !== today) {
    trackedDateKey = today;
    apiCallsToday = 0;
    cacheHitsToday = 0;
    persistentCacheHitsToday = 0;
    fallbackLinkDeliveriesToday = 0;
  }
  return today;
}

export function resetAdresUsageStatsForTest(): void {
  trackedDateKey = getBogotaDateKey();
  apiCallsToday = 0;
  cacheHitsToday = 0;
  persistentCacheHitsToday = 0;
  fallbackLinkDeliveriesToday = 0;
}

export function recordAdresCacheHit(): void {
  ensureDailyCounterWindow();
  cacheHitsToday++;
}

export function recordAdresPersistentCacheHit(): void {
  ensureDailyCounterWindow();
  persistentCacheHitsToday++;
}

export function recordAdresFallbackLinkDelivery(): void {
  ensureDailyCounterWindow();
  fallbackLinkDeliveriesToday++;
}

export function getActiveAdresProviderConfig(): AdresProviderConfig {
  const dailyCap = getConfiguredDailyCap();
  if (getVerifikToken()) {
    return {
      provider: "verifik",
      configured: true,
      endpointLabel: "Verifik API (api.verifik.co/v2/co/adres)",
      dailyCap,
    };
  }
  const customUrl = getCustomApiUrl();
  if (customUrl) {
    return {
      provider: "custom_api",
      configured: true,
      endpointLabel: safeHostnameLabel(customUrl),
      dailyCap,
    };
  }
  return {
    provider: "portal_estatal_respaldo",
    configured: false,
    endpointLabel: "Portal Estatal ADRES + Enlace Oficial ($0 COP)",
    dailyCap,
  };
}

export function isExternalAdresProviderConfigured(): boolean {
  return getActiveAdresProviderConfig().configured;
}

export function getAdresProviderUsageStats(): AdresUsageStats {
  const dateKey = ensureDailyCounterWindow();
  const cfg = getActiveAdresProviderConfig();
  const configuredProviders: AdresProviderKind[] = [];
  if (getVerifikToken()) configuredProviders.push("verifik");
  if (getCustomApiUrl()) configuredProviders.push("custom_api");
  if (configuredProviders.length === 0) configuredProviders.push("portal_estatal_respaldo");

  const utilizationPct =
    cfg.dailyCap > 0 ? Math.round((apiCallsToday / cfg.dailyCap) * 1000) / 10 : apiCallsToday > 0 ? 100 : 0;

  return {
    dateKey,
    activeProvider: cfg.provider,
    configured: cfg.configured,
    configuredProviders,
    endpointLabel: cfg.endpointLabel,
    apiCallsToday,
    dailyCap: cfg.dailyCap,
    utilizationPct,
    capExhausted: cfg.dailyCap > 0 && apiCallsToday >= cfg.dailyCap,
    cacheHitsToday,
    persistentCacheHitsToday,
    fallbackLinkDeliveriesToday,
    officialSelfCheckUrl: ADRES_OFFICIAL_SELF_CHECK_URL,
  };
}

/**
 * Normaliza la respuesta JSON oficial de Verifik (/v2/co/adres).
 */
export function parseVerifikAdresResponse(
  payload: any,
  mappedTipo: string,
  cleanNum: string,
): AdresProviderLookupResult {
  const data = payload?.data ?? payload ?? {};
  const source = "ADRES - API Oficial Verifik (BDUA)";

  const fullNameRaw =
    data.fullName ||
    [data.firstName, data.middleName, data.lastName, data.secondLastName].filter(Boolean).join(" ") ||
    [data.firstName, data.lastName].filter(Boolean).join(" ") ||
    "";
  const officialName = fullNameRaw.trim() || undefined;
  const department = typeof data.department === "string" ? data.department.trim() || undefined : undefined;
  const municipality =
    typeof (data.municipality || data.city) === "string"
      ? String(data.municipality || data.city).trim() || undefined
      : undefined;

  const affiliations = Array.isArray(data.affiliations) ? data.affiliations : [];
  if (affiliations.length > 0) {
    const activeAff =
      affiliations.find((a: any) => /\bactiv[oa]\b/i.test(String(a?.status || a?.estado || ""))) || affiliations[0];
    const eps = String(activeAff?.entity || activeAff?.eps || activeAff?.entidad || "").trim();
    const estado = String(activeAff?.status || activeAff?.estado || "").trim() || undefined;
    const regimen = String(activeAff?.regime || activeAff?.regimen || "").trim() || undefined;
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
        provider: "verifik",
        source,
      };
    }
  }

  const directEps = String(data.eps || data.entity || data.entidad || "").trim();
  if (directEps) {
    return {
      success: true,
      officialName,
      eps: directEps,
      estado: String(data.status || data.estado || "").trim() || undefined,
      regimen: String(data.regime || data.regimen || "").trim() || undefined,
      department,
      municipality,
      documentType: mappedTipo,
      documentNumber: cleanNum,
      provider: "verifik",
      source,
    };
  }

  const msg = String(payload?.message || data?.message || "");
  if (
    affiliations.length === 0 ||
    /not\s*found|no\s*encontrad|sin\s*registro|no\s*afiliad/i.test(msg)
  ) {
    return {
      success: false,
      isExplicitlyNotFound: true,
      provider: "verifik",
      source,
      error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
    };
  }

  return {
    success: false,
    isNetworkError: true,
    provider: "verifik",
    source,
    error: "Consulta diferida por respuesta incompleta desde API Verifik / ADRES.",
  };
}

/**
 * Normaliza respuestas REST genéricas estilo TusDatos, Truora o pasarela corporativa BDUA.
 */
export function parseGenericExternalAdresResponse(
  payload: any,
  mappedTipo: string,
  cleanNum: string,
): AdresProviderLookupResult {
  const root = payload?.data?.adres ?? payload?.adres ?? payload?.data ?? payload ?? {};
  const source = "ADRES - API Autorizada BDUA";

  const affiliations = Array.isArray(root?.affiliations) ? root.affiliations : [];
  const chosenAff =
    affiliations.find((a: any) => /\bactiv[oa]\b/i.test(String(a?.status || a?.estado || ""))) || affiliations[0];

  const eps = String(
    chosenAff?.entity ||
      chosenAff?.eps ||
      chosenAff?.entidad ||
      root?.eps ||
      root?.entidad ||
      root?.entity ||
      root?.nombre_eps ||
      "",
  ).trim();

  const estado =
    String(chosenAff?.status || chosenAff?.estado || root?.estado || root?.status || "").trim() || undefined;
  const regimen =
    String(chosenAff?.regime || chosenAff?.regimen || root?.regimen || root?.regime || "").trim() || undefined;
  const officialName =
    String(
      root?.fullName ||
        root?.nombre_completo ||
        root?.nombre ||
        [root?.firstName, root?.lastName].filter(Boolean).join(" ") ||
        "",
    ).trim() || undefined;
  const department = String(root?.departamento || root?.department || "").trim() || undefined;
  const municipality = String(root?.municipio || root?.municipality || root?.city || "").trim() || undefined;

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
      provider: "custom_api",
      source,
    };
  }

  const msg = String(payload?.message || root?.message || "");
  if (
    payload?.notFound === true ||
    root?.notFound === true ||
    (Array.isArray(root?.affiliations) && affiliations.length === 0) ||
    /not\s*found|no\s*encontrad|sin\s*registro|no\s*afiliad/i.test(msg)
  ) {
    return {
      success: false,
      isExplicitlyNotFound: true,
      provider: "custom_api",
      source,
      error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
    };
  }

  return {
    success: false,
    isNetworkError: true,
    provider: "custom_api",
    source,
    error: "Consulta diferida por respuesta incompleta de la API externa ADRES.",
  };
}

/**
 * Ejecuta consulta HTTP contra el proveedor oficial ADRES configurado (Capa 0 sin CAPTCHA).
 */
export async function queryAdresViaAuthorizedProvider(
  mappedTipo: string,
  cleanNum: string,
  options?: { fetchFn?: typeof fetch; forceAllowInTest?: boolean },
): Promise<AdresProviderLookupResult | null> {
  const cfg = getActiveAdresProviderConfig();
  if (!cfg.configured) return null;

  if (process.env.NODE_ENV === "test" && !options?.fetchFn && !options?.forceAllowInTest) {
    return null;
  }

  ensureDailyCounterWindow();
  if (cfg.dailyCap > 0 && apiCallsToday >= cfg.dailyCap) {
    console.warn(`[adresProviderAdapter] Tope diario ADRES alcanzado (${apiCallsToday}/${cfg.dailyCap}). Degradando a respaldo.`);
    return null;
  }

  const doFetch = options?.fetchFn ?? fetch;

  try {
    if (cfg.provider === "verifik") {
      const token = getVerifikToken();
      const url = `https://api.verifik.co/v2/co/adres?documentType=${encodeURIComponent(mappedTipo)}&documentNumber=${encodeURIComponent(cleanNum)}`;
      const res = await doFetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(10000),
      });
      apiCallsToday++;

      if (res.status === 404) {
        return {
          success: false,
          isExplicitlyNotFound: true,
          provider: "verifik",
          source: "ADRES - API Oficial Verifik (BDUA)",
          error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
        };
      }
      if (!res.ok) {
        return {
          success: false,
          isNetworkError: true,
          provider: "verifik",
          source: "ADRES - API Oficial Verifik (BDUA)",
          error: `Consulta diferida por intermitencia en API autorizada ADRES (HTTP ${res.status}).`,
        };
      }
      const json = await res.json();
      return parseVerifikAdresResponse(json, mappedTipo, cleanNum);
    }

    if (cfg.provider === "custom_api") {
      const rawUrl = getCustomApiUrl();
      let finalUrl = rawUrl;
      if (rawUrl.includes("{documentType}") || rawUrl.includes("{documentNumber}")) {
        finalUrl = rawUrl
          .replace(/\{documentType\}/g, encodeURIComponent(mappedTipo))
          .replace(/\{documentNumber\}/g, encodeURIComponent(cleanNum));
      } else {
        const sep = rawUrl.includes("?") ? "&" : "?";
        finalUrl = `${rawUrl}${sep}documentType=${encodeURIComponent(mappedTipo)}&documentNumber=${encodeURIComponent(cleanNum)}`;
      }

      const headers: Record<string, string> = { Accept: "application/json" };
      const apiKey = String(process.env.ADRES_EXTERNAL_API_KEY || "").trim();
      if (apiKey) {
        const authHeader = String(process.env.ADRES_EXTERNAL_API_AUTH_HEADER || "Authorization").trim();
        const defaultPrefix = authHeader.toLowerCase() === "authorization" ? "Bearer " : "";
        const prefix =
          process.env.ADRES_EXTERNAL_API_AUTH_PREFIX !== undefined
            ? String(process.env.ADRES_EXTERNAL_API_AUTH_PREFIX)
            : defaultPrefix;
        headers[authHeader] = `${prefix}${apiKey}`;
      }

      const res = await doFetch(finalUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });
      apiCallsToday++;

      if (res.status === 404) {
        return {
          success: false,
          isExplicitlyNotFound: true,
          provider: "custom_api",
          source: "ADRES - API Autorizada BDUA",
          error: "Sin registro activo de afiliación en la Base de Datos Única de Afiliados (BDUA).",
        };
      }
      if (!res.ok) {
        return {
          success: false,
          isNetworkError: true,
          provider: "custom_api",
          source: "ADRES - API Autorizada BDUA",
          error: `Consulta diferida por intermitencia en API externa ADRES (HTTP ${res.status}).`,
        };
      }
      const json = await res.json();
      return parseGenericExternalAdresResponse(json, mappedTipo, cleanNum);
    }
  } catch (err: any) {
    return {
      success: false,
      isNetworkError: true,
      provider: cfg.provider,
      source: cfg.endpointLabel,
      error: `Error temporal consultando API autorizada ADRES: ${err?.message || err}`,
    };
  }

  return null;
}

export function buildPersistentAdresCacheKey(mappedTipo: string, cleanNum: string): string {
  return `adres_cache:${String(mappedTipo || "CC").toUpperCase()}:${String(cleanNum || "").replace(/\D/g, "")}`;
}

export async function getPersistentAdresCache(
  mappedTipo: string,
  cleanNum: string,
  options?: { store?: { get: (key: string) => Promise<any> } },
): Promise<AdresPersistentCacheEntry | null> {
  const key = buildPersistentAdresCacheKey(mappedTipo, cleanNum);
  const ttlMs = getAdresCacheTtlMs();

  try {
    let rawEntry: any = null;
    if (options?.store) {
      rawEntry = await options.store.get(key);
    } else {
      if (process.env.NODE_ENV === "test") return null;
      const db = await getDb();
      if (!db) return null;
      const rows = await db
        .select({ sessionData: pendingSessions.sessionData })
        .from(pendingSessions)
        .where(eq(pendingSessions.jid, key))
        .limit(1);
      rawEntry = rows[0]?.sessionData ?? null;
    }

    if (!rawEntry || typeof rawEntry !== "object" || !rawEntry.eps) {
      return null;
    }
    const cachedAt = Number(rawEntry.cachedAt || 0);
    if (!Number.isFinite(cachedAt) || cachedAt <= 0 || Date.now() - cachedAt >= ttlMs) {
      return null;
    }

    recordAdresPersistentCacheHit();
    return {
      fullName: rawEntry.fullName ? String(rawEntry.fullName) : undefined,
      eps: String(rawEntry.eps),
      estado: rawEntry.estado ? String(rawEntry.estado) : undefined,
      regimen: rawEntry.regimen ? String(rawEntry.regimen) : undefined,
      department: rawEntry.department ? String(rawEntry.department) : undefined,
      municipality: rawEntry.municipality ? String(rawEntry.municipality) : undefined,
      source: rawEntry.source ? String(rawEntry.source) : undefined,
      cachedAt,
    };
  } catch (err: any) {
    console.warn("[adresProviderAdapter] Error leyendo caché persistente ADRES:", err?.message || err);
    return null;
  }
}

export async function setPersistentAdresCache(
  mappedTipo: string,
  cleanNum: string,
  entry: Omit<AdresPersistentCacheEntry, "cachedAt"> & { cachedAt?: number },
  options?: { store?: { set: (key: string, val: AdresPersistentCacheEntry) => Promise<void> } },
): Promise<void> {
  if (!entry?.eps) return;
  const key = buildPersistentAdresCacheKey(mappedTipo, cleanNum);
  const payload: AdresPersistentCacheEntry = {
    fullName: entry.fullName,
    eps: entry.eps,
    estado: entry.estado,
    regimen: entry.regimen,
    department: entry.department,
    municipality: entry.municipality,
    source: entry.source,
    cachedAt: entry.cachedAt ?? Date.now(),
  };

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
    console.warn("[adresProviderAdapter] Error guardando caché persistente ADRES:", err?.message || err);
  }
}
