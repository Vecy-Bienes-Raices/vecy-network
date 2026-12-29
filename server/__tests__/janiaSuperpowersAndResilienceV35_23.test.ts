import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCromaUsageStats,
  queryCromaBogotaStratum,
  queryCromaIgacEconomicZones,
  queryCromaIgacRuralDistricts,
  queryCromaMetroBogotaParcelsByChip,
  queryCromaMetroBogotaProximity,
  queryCromaUpraLandPrices,
  resetCromaUsageStatsForTest,
  type CromaCacheStore,
} from "../_core/cromaPublicDataService";
import {
  executeEnrichedMarketValuationSurvey,
  executeMarketValuationSurvey,
} from "../_core/valuation";
import {
  executeJaniaDmTool,
  JANIA_DM_TOOLS,
  shouldDirectBypassToolResponse,
} from "../_core/jania/handlers/dmHandler";
import { runWebAgentToolLoop } from "../_core/jania/webToolsService";

function createMemoryStore(): CromaCacheStore & { map: Map<string, any> } {
  const map = new Map<string, any>();
  return {
    map,
    async get(key: string) {
      return map.get(key) ?? null;
    },
    async set(key: string, val: any) {
      map.set(key, val);
    },
  };
}

function mockJson(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("v35.23.0 — Superpoderes Croma Fase 2 + Resiliencia Anti-Loop/Anti-Silencio", () => {
  const originalKey = process.env.CROMA_API_KEY;
  const originalCap = process.env.CROMA_DAILY_CALL_CAP;

  beforeEach(() => {
    resetCromaUsageStatsForTest();
    process.env.CROMA_API_KEY = "croma_test_dummy_key_v35_23";
    process.env.CROMA_DAILY_CALL_CAP = "50";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = originalKey;
    if (originalCap === undefined) delete process.env.CROMA_DAILY_CALL_CAP;
    else process.env.CROMA_DAILY_CALL_CAP = originalCap;
    resetCromaUsageStatsForTest();
  });

  it("1. Parsea y cachea los 6 nuevos conectores Croma (Estrato CHIP, Metro, UPRA, IGAC)", async () => {
    const store = createMemoryStore();
    const fetchFn = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/co/bogota-datos/stratum/v1")) {
        return mockJson({
          data: {
            as_of: "2026-12-15T10:13:33Z",
            found: true,
            chip: "AAA0087JAUZ",
            unit: { chip: "AAA0087JAUZ", lot_code: "008104037039", block_code: "008104037", stratum: 2 },
          },
        });
      }
      if (url.includes("/co/metro-bogota/proximity/v1")) {
        return mockJson({
          data: {
            nearest_station: { name: "Estación 16- Calle 72", line: 1, status: "Construcción", distance_m: 1277 },
            stations_within_1km: 0,
            inside_intervention_limit: false,
            intervention_limit_distance_m: 766,
            parcel: null,
            parcels_within_100m: 0,
          },
        });
      }
      if (url.includes("/co/metro-bogota/parcels-search/v1")) {
        return mockJson({
          data: {
            total: 1,
            parcels: [{ id: "1001", chip: "AAA0011RDTO", address: "CL 1 24 09", line: 1, area_m2: 162 }],
          },
        });
      }
      if (url.includes("/co/upra/land-prices-search/v1")) {
        return mockJson({
          data: {
            results: [
              { municipality: "Ibagué", department: "Tolima", valuation_year: 2017, min_price_cop_per_ha: 100000000, max_price_cop_per_ha: 120000000 },
              { municipality: "Ibagué", department: "Tolima", valuation_year: 2017, min_price_cop_per_ha: 80000000, max_price_cop_per_ha: 100000000 },
            ],
          },
        });
      }
      if (url.includes("/co/igac/economic-zones-search/v1")) {
        return mockJson({
          data: {
            results: [
              { value_per_m2: 1689450, valid_from: "2026-01-01" },
              { value_per_m2: 1900000, valid_from: "2026-01-01" },
            ],
          },
        });
      }
      if (url.includes("/co/igac/rural-districts-search/v1")) {
        return mockJson({
          data: {
            total: 30,
            results: [{ code: "25377000000000001", name: "MARQUEZ", latitude: 4.7932, longitude: -73.9818 }],
          },
        });
      }
      return mockJson({}, 404);
    });

    const strat1 = await queryCromaBogotaStratum("aaa0087jauz", { fetchFn, store });
    const strat2 = await queryCromaBogotaStratum("AAA0087JAUZ", { fetchFn, store });
    expect(strat1.found).toBe(true);
    expect(strat1.stratum).toBe(2);
    expect(strat2.stratum).toBe(2);
    expect(getCromaUsageStats().cacheHitsToday).toBe(1);

    const prox = await queryCromaMetroBogotaProximity(4.6682, -74.0531, { fetchFn, store });
    expect(prox.success).toBe(true);
    expect(prox.nearestStationName).toContain("Calle 72");
    expect(prox.distanceMeters).toBe(1277);

    const parcel = await queryCromaMetroBogotaParcelsByChip("AAA0011RDTO", { fetchFn, store });
    expect(parcel.affected).toBe(true);
    expect(parcel.formattedReport).toContain("ALERTA DE AFECTACIÓN PREDIAL");

    const upra = await queryCromaUpraLandPrices("73001", { fetchFn, store });
    expect(upra.found).toBe(true);
    expect(upra.medianCopPerHa).toBe(100000000);
    expect(upra.medianCopPerFanegada).toBe(64000000);

    const igac = await queryCromaIgacEconomicZones("17013", "urban", { fetchFn, store });
    expect(igac.found).toBe(true);
    expect(igac.medianValuePerM2).toBe(1794725);

    const veredas = await queryCromaIgacRuralDistricts("25377", undefined, { fetchFn, store });
    expect(veredas.found).toBe(true);
    expect(veredas.veredas[0]?.name).toBe("MARQUEZ");
  });

  it("2. Degrada limpiamente ante HTTP 402/502 sin lanzar excepciones", async () => {
    const fetch402 = vi.fn().mockResolvedValue(mockJson({ error: "quota" }, 402));
    const strat = await queryCromaBogotaStratum("AAA0087JAUZ", { fetchFn: fetch402 });
    expect(strat.success).toBe(false);
    expect(strat.isNetworkError).toBe(true);

    const fetch502 = vi.fn().mockResolvedValue(mockJson({ error: "down" }, 502));
    const upra = await queryCromaUpraLandPrices("73001", { fetchFn: fetch502 });
    expect(upra.success).toBe(false);
    expect(upra.isNetworkError).toBe(true);
  });

  it("3. executeEnrichedMarketValuationSurvey calibra con comparables VECY y anexa respaldo oficial sin romper versión sincrónica", async () => {
    const syncBase = executeMarketValuationSurvey({
      zonaOBarrio: "Cedritos",
      ciudad: "Bogotá",
      areaM2: 80,
      tipoInmueble: "apartamento",
    });
    expect(syncBase.baseZonePricePerM2).toBe(6200000);

    const fetchFn = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/co/bogota-datos/stratum/v1")) {
        return mockJson({ data: { found: true, chip: "AAA0087JAUZ", unit: { stratum: 4 } } });
      }
      if (url.includes("/co/metro-bogota/parcels-search/v1")) {
        return mockJson({ data: { total: 0, parcels: [] } });
      }
      if (url.includes("/co/metro-bogota/proximity/v1")) {
        return mockJson({
          data: { nearest_station: { name: "Estación Calle 72", line: 1, status: "Construcción", distance_m: 900 }, stations_within_1km: 1 },
        });
      }
      return mockJson({}, 404);
    });

    const enriched = await executeEnrichedMarketValuationSurvey({
      zonaOBarrio: "Cedritos",
      ciudad: "Bogotá",
      areaM2: 80,
      tipoInmueble: "apartamento",
      chip: "AAA0087JAUZ",
      latitude: 4.6682,
      longitude: -74.0531,
      vecysComparablesOverride: [
        { price: 640000000, areaM2: 80 }, // 8M/m2
        { price: 720000000, areaM2: 90 }, // 8M/m2
        { price: 600000000, areaM2: 75 }, // 8M/m2
      ],
      cromaCallOptions: { fetchFn },
    });

    expect(enriched.enrichmentMeta.vecyComparableCount).toBe(3);
    expect(enriched.enrichmentMeta.vecyMedianM2).toBe(8000000);
    // 60% de 8M + 40% de 6.2M = 7.28M
    expect(enriched.baseZonePricePerM2).toBe(7280000);
    expect(enriched.enrichmentMeta.officialStratum).toBe(4);
    expect(enriched.enrichmentMeta.metroAffected).toBe(false);
    expect(enriched.reporteAcmEstructurado).toContain("Respaldo Oficial Verificado en Tiempo Real");
    expect(enriched.reporteAcmEstructurado).toContain("Estrato 4");
  });

  it("4. runWebAgentToolLoop aplica anti-loop, tolera excepciones en tools, hace bypass directo de ACM y nunca queda mudo", async () => {
    // 4a. Anti-loop: LLM repite la misma tool
    const loopLlm = vi.fn().mockImplementation(async () => ({
      choices: [{ message: { functionCall: { name: "consultar_catalogo_inmuebles_vecy", args: { city: "Bogotá" } } } }],
    }));
    const loopTool = vi.fn().mockResolvedValue({
      toolType: "catalogo_inmuebles",
      resultJson: { reporteOficial: "Resultado real del catálogo VECY" },
    });
    const rLoop = await runWebAgentToolLoop({
      messages: [{ role: "user", content: "Busca apto" }],
      userMessage: "Busca apto",
      userId: "web-user-1",
      highReasoning: false,
      allowPaidFailover: false,
      enableSearch: false,
      invokeLlmFn: loopLlm as any,
      executeToolFn: loopTool as any,
    });
    expect(loopTool).toHaveBeenCalledTimes(1);
    expect(rLoop.replyText).toContain("Resultado real del catálogo VECY");

    // 4b. Tool que lanza excepción -> no tumba el chat
    const crashTool = vi.fn().mockRejectedValue(new Error("boom"));
    const rescueLlm = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [{ message: { functionCall: { name: "consultar_catalogo_inmuebles_vecy", args: { city: "Cali" } } } }],
      })
      .mockResolvedValueOnce({ choices: [{ message: { content: "" } }] });
    const rCrash = await runWebAgentToolLoop({
      messages: [{ role: "user", content: "Hola" }],
      userMessage: "Hola",
      userId: "web-user-2",
      highReasoning: false,
      allowPaidFailover: false,
      enableSearch: false,
      invokeLlmFn: rescueLlm as any,
      executeToolFn: crashTool as any,
    });
    expect(rCrash.replyText.length).toBeGreaterThan(20);

    // 4c. Bypass directo de sondeo ACM
    const acmLlm = vi.fn().mockResolvedValue({
      choices: [{ message: { functionCall: { name: "sondeo_mercado_inmobiliario", args: { zonaOBarrio: "Chicó" } } } }],
    });
    const acmTool = vi.fn().mockResolvedValue({
      toolType: "sondeo",
      resultJson: { omitted: false, reporteAcmEstructurado: "📊 *ANÁLISIS COMPARATIVO DE MERCADO (ACM)* Exacto" },
    });
    const rAcm = await runWebAgentToolLoop({
      messages: [{ role: "user", content: "ACM Chicó" }],
      userMessage: "ACM Chicó",
      userId: "web-user-3",
      highReasoning: false,
      allowPaidFailover: false,
      enableSearch: false,
      invokeLlmFn: acmLlm as any,
      executeToolFn: acmTool as any,
    });
    expect(rAcm.replyText).toContain("ANÁLISIS COMPARATIVO DE MERCADO");
  });

  it("5. DM tools exponen nuevos modos Croma, bypass directo de sondeo/estrato/metro/UPRA/IGAC y anti-LID", async () => {
    const toolDecl = JANIA_DM_TOOLS[0].functionDeclarations.find(
      (d: any) => d.name === "consultar_procesos_judiciales_y_catastro",
    );
    expect(toolDecl).toBeDefined();
    expect(toolDecl.parameters.properties.chip).toBeDefined();
    expect(toolDecl.parameters.properties.municipio).toBeDefined();

    expect(
      shouldDirectBypassToolResponse(
        "sondeo",
        { omitted: false, reporteAcmEstructurado: "📊 *ACM*" },
        "dame un ACM",
      ),
    ).toBe(true);
    expect(
      shouldDirectBypassToolResponse(
        "consulta_publica_judicial_catastro",
        { reporteOficial: "🏷️ *ESTRATO OFICIAL BOGOTÁ*" },
        "estrato CHIP AAA0087JAUZ",
      ),
    ).toBe(true);
    expect(
      shouldDirectBypassToolResponse(
        "consulta_publica_judicial_catastro",
        { reporteOficial: "🚇 *PROXIMIDAD METRO DE BOGOTÁ*" },
        "metro",
      ),
    ).toBe(true);

    const lidCheck = await executeJaniaDmTool(
      "consultar_procesos_judiciales_y_catastro",
      { tipoConsulta: "rama_judicial", numeroDocumento: "247463264915529" },
      "247463264915529@lid",
      "Usuario",
      "consulta",
      false,
    );
    expect(lidCheck.resultJson.exitoso).toBe(false);
  });
});
