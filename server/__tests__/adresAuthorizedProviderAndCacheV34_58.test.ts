import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ADRES_OFFICIAL_SELF_CHECK_URL,
  getActiveAdresProviderConfig,
  getAdresProviderUsageStats,
  getPersistentAdresCache,
  parseGenericExternalAdresResponse,
  parseVerifikAdresResponse,
  queryAdresViaAuthorizedProvider,
  resetAdresUsageStatsForTest,
  setPersistentAdresCache,
} from "../_core/adresProviderAdapter";
import { getOperationalTelemetrySnapshot } from "../_core/telemetryAndAlertsService";

const ENV_KEYS = [
  "VERIFIK_API_TOKEN",
  "VERIFIK_API_KEY",
  "ADRES_EXTERNAL_API_URL",
  "ADRES_EXTERNAL_API_KEY",
  "ADRES_EXTERNAL_API_AUTH_HEADER",
  "ADRES_EXTERNAL_API_AUTH_PREFIX",
  "ADRES_API_DAILY_CAP",
  "ADRES_CACHE_TTL_HOURS",
] as const;

const savedEnv: Record<string, string | undefined> = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetAdresUsageStatsForTest();
});

describe("VECY v34.58 — ADRES / EPS sin Fricción (Adaptador Autorizado + Caché Persistente 7d, $0 COP)", () => {
  it("1. parseVerifikAdresResponse prioriza afiliación ACTIVO y detecta not found limpio", () => {
    const parsed = parseVerifikAdresResponse(
      {
        data: {
          firstName: "CAMILA",
          lastName: "RODRIGUEZ",
          department: "CUNDINAMARCA",
          municipality: "BOGOTA",
          affiliations: [
            { entity: "FAMISANAR", status: "RETIRADO", regime: "SUBSIDIADO" },
            { entity: "EPS SANITAS", status: "ACTIVO", regime: "CONTRIBUTIVO" },
          ],
        },
      },
      "CC",
      "1020304050",
    );

    expect(parsed.success).toBe(true);
    expect(parsed.officialName).toBe("CAMILA RODRIGUEZ");
    expect(parsed.eps).toBe("EPS SANITAS");
    expect(parsed.estado).toBe("ACTIVO");
    expect(parsed.regimen).toBe("CONTRIBUTIVO");
    expect(parsed.provider).toBe("verifik");

    const empty = parseVerifikAdresResponse({ data: { affiliations: [] } }, "CC", "99999999");
    expect(empty.success).toBe(false);
    expect(empty.isExplicitlyNotFound).toBe(true);
  });

  it("2. queryAdresViaAuthorizedProvider ejecuta Verifik con Bearer token y respeta tope diario", async () => {
    process.env.VERIFIK_API_TOKEN = "secret-verifik-token-123";
    process.env.ADRES_API_DAILY_CAP = "1";

    let calledUrl = "";
    let authHeader = "";
    const mockFetch: any = async (url: string, init: any) => {
      calledUrl = url;
      authHeader = init?.headers?.Authorization || "";
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            fullName: "EDUARDO RIVERA",
            affiliations: [{ entity: "COMPENSAR EPS", status: "ACTIVO", regime: "CONTRIBUTIVO" }],
          },
        }),
      };
    };

    const res1 = await queryAdresViaAuthorizedProvider("CC", "80111222", { fetchFn: mockFetch });
    expect(res1?.success).toBe(true);
    expect(res1?.eps).toBe("COMPENSAR EPS");
    expect(calledUrl).toContain("https://api.verifik.co/v2/co/adres");
    expect(calledUrl).toContain("documentType=CC");
    expect(calledUrl).toContain("documentNumber=80111222");
    expect(authHeader).toBe("Bearer secret-verifik-token-123");

    // Segunda llamada con tope diario=1 debe degradar sin invocar fetch
    let secondFetchCalled = false;
    const res2 = await queryAdresViaAuthorizedProvider("CC", "80333444", {
      fetchFn: (async () => {
        secondFetchCalled = true;
        return {} as any;
      }) as any,
    });
    expect(secondFetchCalled).toBe(false);
    expect(res2).toBeNull();
  });

  it("3. queryAdresViaAuthorizedProvider soporta API externa genérica (TusDatos/Truora) con cabecera custom", async () => {
    delete process.env.VERIFIK_API_TOKEN;
    process.env.ADRES_EXTERNAL_API_URL = "https://api.tusdatos-mock.co/v2/adres";
    process.env.ADRES_EXTERNAL_API_KEY = "td-secret-key-xyz";
    process.env.ADRES_EXTERNAL_API_AUTH_HEADER = "x-api-key";

    let seenApiKeyHeader = "";
    const mockFetch: any = async (_url: string, init: any) => {
      seenApiKeyHeader = init?.headers?.["x-api-key"] || "";
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            adres: {
              nombre_completo: "JANI ALVES",
              entidad: "SURA EPS",
              estado: "ACTIVO",
              regimen: "CONTRIBUTIVO",
            },
          },
        }),
      };
    };

    const res = await queryAdresViaAuthorizedProvider("CC", "52999888", { fetchFn: mockFetch });
    expect(seenApiKeyHeader).toBe("td-secret-key-xyz");
    expect(res?.success).toBe(true);
    expect(res?.eps).toBe("SURA EPS");
    expect(res?.officialName).toBe("JANI ALVES");

    const parsedDirect = parseGenericExternalAdresResponse({ notFound: true }, "CC", "111");
    expect(parsedDirect.isExplicitlyNotFound).toBe(true);
  });

  it("4. Caché persistente 7d guarda, recupera, respeta expiración TTL e incrementa métricas", async () => {
    const memoryBacking = new Map<string, any>();
    const store = {
      get: async (key: string) => memoryBacking.get(key),
      set: async (key: string, val: any) => {
        memoryBacking.set(key, val);
      },
    };

    await setPersistentAdresCache(
      "CC",
      "10102020",
      {
        fullName: "LAURA GOMEZ",
        eps: "Nueva EPS",
        estado: "ACTIVO",
        regimen: "CONTRIBUTIVO",
      },
      { store },
    );

    const hit = await getPersistentAdresCache("CC", "10102020", { store });
    expect(hit?.eps).toBe("Nueva EPS");
    expect(getAdresProviderUsageStats().persistentCacheHitsToday).toBe(1);

    // Expirada (> 7 días)
    await setPersistentAdresCache(
      "CC",
      "10102020",
      {
        eps: "Nueva EPS",
        cachedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
      },
      { store },
    );
    const expired = await getPersistentAdresCache("CC", "10102020", { store });
    expect(expired).toBeNull();
  });

  it("5. Seguridad: telemetría jamás filtra tokens ni claves de proveedores ADRES", async () => {
    process.env.VERIFIK_API_TOKEN = "TOP_SECRET_VERIFIK_99999";
    process.env.ADRES_EXTERNAL_API_KEY = "TOP_SECRET_CUSTOM_88888";

    const cfg = getActiveAdresProviderConfig();
    const snapshot = await getOperationalTelemetrySnapshot();
    const serialized = JSON.stringify({ cfg, snapshot });

    expect(serialized).not.toContain("TOP_SECRET_VERIFIK_99999");
    expect(serialized).not.toContain("TOP_SECRET_CUSTOM_88888");
    expect(snapshot.adres.configured).toBe(true);
    expect(snapshot.adres.officialSelfCheckUrl).toBe(ADRES_OFFICIAL_SELF_CHECK_URL);
  });

  it("6. Auditoría estática de integración en identityVerificationService.ts y AdminTelemetry.tsx", () => {
    const identitySrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/identityVerificationService.ts"),
      "utf-8",
    );
    expect(identitySrc).toContain("queryAdresViaAuthorizedProvider");
    expect(identitySrc).toContain("getPersistentAdresCache");
    expect(identitySrc).toContain("setPersistentAdresCache");
    expect(identitySrc).toContain("ADRES_OFFICIAL_SELF_CHECK_URL");

    const adminTelemetrySrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/admin/AdminTelemetry.tsx"),
      "utf-8",
    );
    expect(adminTelemetrySrc).toContain("Estado ADRES / EPS (BDUA)");
    expect(adminTelemetrySrc).toContain("API AUTORIZADA ACTIVA");
    expect(adminTelemetrySrc).toContain("MODO RESPALDO $0 COP");
  });
});
