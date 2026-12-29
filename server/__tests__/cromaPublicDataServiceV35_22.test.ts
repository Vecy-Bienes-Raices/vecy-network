import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getCromaUsageStats,
  isCromaConfigured,
  parseCromaAdresResponse,
  parseCromaContraloriaResponse,
  parseCromaPoliciaResponse,
  parseCromaProcuraduriaResponse,
  parseCromaRuesEntityResponse,
  queryCromaAdres,
  queryCromaContraloria,
  queryCromaIgacFolioHistory,
  queryCromaPolicia,
  queryCromaProcuraduria,
  queryCromaRamaJudicial,
  queryCromaRues,
  queryCromaSupersociedadesInsolvency,
  resetCromaUsageStatsForTest,
  type CromaCacheStore,
} from "../_core/cromaPublicDataService";
import {
  executeJaniaDmTool,
  JANIA_DM_TOOLS,
  shouldDirectBypassToolResponse,
} from "../_core/jania/handlers/dmHandler";
import { getJaniaWebTools } from "../_core/jania/webToolsService";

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

function mockJsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Croma Public Data Service (v35.22.0)", () => {
  const originalKey = process.env.CROMA_API_KEY;
  const originalCap = process.env.CROMA_DAILY_CALL_CAP;

  beforeEach(() => {
    resetCromaUsageStatsForTest();
    process.env.CROMA_API_KEY = "croma_test_dummy_key_for_unit_tests";
    process.env.CROMA_DAILY_CALL_CAP = "50";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = originalKey;
    if (originalCap === undefined) delete process.env.CROMA_DAILY_CALL_CAP;
    else process.env.CROMA_DAILY_CALL_CAP = originalCap;
    resetCromaUsageStatsForTest();
  });

  it("ignora placeholders y detecta correctamente CROMA_API_KEY válida", () => {
    delete process.env.CROMA_API_KEY;
    expect(isCromaConfigured()).toBe(false);
    process.env.CROMA_API_KEY = "REEMPLAZA_AQUI_CON_TU_CLAVE_CROMA";
    expect(isCromaConfigured()).toBe(false);
    process.env.CROMA_API_KEY = "croma_live_test_token_123";
    expect(isCromaConfigured()).toBe(true);
  });

  it("bloquea red real en NODE_ENV=test cuando no se inyecta fetchFn", async () => {
    const res = await queryCromaAdres("cc", "1019010406");
    expect(res.success).toBe(false);
    expect(res.isNetworkError).toBe(true);
    expect(getCromaUsageStats().callsToday).toBe(0);
  });

  it("parsea las respuestas reales de ADRES, Policía (full_name null), Procuraduría y Contraloría SIBOR", () => {
    const adres = parseCromaAdresResponse(
      {
        data: {
          found: true,
          document_type: "CC",
          document_number: "1019010406",
          full_name: "LAURA JULIANA OROZCO HERNANDEZ",
          department: "BOGOTA D.C.",
          municipality: "BOGOTA D.C.",
          affiliations: [
            {
              status: "ACTIVO",
              entity: "CAJA DE COMPENSACIÓN FAMILIAR COMPENSAR",
              regime: "CONTRIBUTIVO",
            },
          ],
        },
      },
      "CC",
      "1019010406",
    );
    expect(adres.success).toBe(true);
    expect(adres.officialName).toBe("LAURA JULIANA OROZCO HERNANDEZ");
    expect(adres.eps).toBe("CAJA DE COMPENSACIÓN FAMILIAR COMPENSAR");
    expect(adres.estado).toBe("ACTIVO");
    expect(adres.regimen).toBe("CONTRIBUTIVO");

    const policia = parseCromaPoliciaResponse({
      data: {
        document_type: "CC",
        document_number: "1019010406",
        full_name: null,
        has_records: false,
        status: "NO TIENE ASUNTOS PENDIENTES CON LAS AUTORIDADES JUDICIALES",
        message: "La Policía Nacional de Colombia informa...",
        checked_at: "02:32:02 PM 29/12/2026",
      },
    });
    expect(policia.success).toBe(true);
    expect(policia.officialName).toBeUndefined();
    expect(policia.hasAntecedentes).toBe(false);
    expect(policia.message).toContain("NO TIENE ASUNTOS PENDIENTES");

    const pgn = parseCromaProcuraduriaResponse(
      {
        data: {
          found: true,
          document_type: "CC",
          document_number: "1019010406",
          full_name: "LAURA JULIANA OROZCO HERNANDEZ",
          has_records: false,
          status: "El ciudadano no presenta antecedentes",
          records: [],
        },
      },
      "CC",
      "1019010406",
    );
    expect(pgn.success).toBe(true);
    expect(pgn.officialName).toBe("LAURA JULIANA OROZCO HERNANDEZ");
    expect(pgn.hasSanctions).toBe(false);

    const cgrClean = parseCromaContraloriaResponse({
      data: {
        found: true,
        is_fiscal_responsible: false,
        verification_code: "1019010406261229143131",
        certified_at: "2026-12-29T14:31:31",
      },
    });
    expect(cgrClean.success).toBe(true);
    expect(cgrClean.hasFiscalResponsibility).toBe(false);
    expect(cgrClean.statusText).toContain("1019010406261229143131");

    const cgrFlagged = parseCromaContraloriaResponse({
      data: {
        found: true,
        is_fiscal_responsible: true,
        verification_code: "999",
      },
    });
    expect(cgrFlagged.success).toBe(true);
    expect(cgrFlagged.hasFiscalResponsibility).toBe(true);
    expect(cgrFlagged.statusText).toContain("ALERTA FISCAL");
  });

  it("parsea RUES real con related_parties diferenciando Principal vs Suplente", () => {
    const rues = parseCromaRuesEntityResponse({
      data: {
        found: true,
        document_number: "900788832",
        entity: {
          registry_id: "40002517719",
          nit: "900788832",
          verification_digit: "8",
          name: "TRANSPORTES GONZALEZ DIAZ TG&D SAS",
          chamber_code: "04",
          chamber_name: "BOGOTA",
          registration_number: "2517719",
          registration_status: "ACTIVA",
          registration_category: "SOCIEDAD ó PERSONA JURIDICA PRINCIPAL ó ESAL",
          legal_organization: "SOCIEDADES POR ACCIONES SIMPLIFICADAS SAS",
          society_type: "SOCIEDAD COMERCIAL",
          registration_date: "2014-11-10",
          last_renewal_date: "2026-04-08",
          last_renewed_year: "2026",
          primary_activity: { code: "4923", description: "Transporte de carga por carretera" },
          commercial_phones: ["3001234567"],
        },
        related_parties: [
          {
            document_type: "CC",
            document_number: "46375136",
            name: "SANDRA MILENA DIAZ MONDRAGON",
            role: "Representante Legal - Principal",
          },
          {
            document_type: "CC",
            document_number: "12345678",
            name: "JUAN PEREZ",
            role: "Representante Legal - Suplente",
          },
        ],
      },
    });

    expect(rues?.found).toBe(true);
    expect(rues?.razonSocial).toBe("TRANSPORTES GONZALEZ DIAZ TG&D SAS");
    expect(rues?.representantePrincipal?.nombre).toBe("Sandra Milena Diaz Mondragon");
    expect(rues?.representantePrincipal?.esPrincipal).toBe(true);
    expect(rues?.representantesSuplentes).toHaveLength(1);
    expect(rues?.representantesSuplentes[0]?.esPrincipal).toBe(false);
  });

  it("reutiliza caché persistente sin gastar créditos ni llamadas extra", async () => {
    const store = createMemoryStore();
    const fetchFn = vi.fn().mockImplementation(async () =>
      mockJsonResponse({
        data: {
          found: true,
          full_name: "LAURA JULIANA OROZCO HERNANDEZ",
          affiliations: [{ status: "ACTIVO", entity: "COMPENSAR", regime: "CONTRIBUTIVO" }],
        },
      }),
    );

    const first = await queryCromaAdres("CC", "1019010406", { fetchFn, store });
    const second = await queryCromaAdres("CC", "1019010406", { fetchFn, store });

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(getCromaUsageStats().callsToday).toBe(1);
    expect(getCromaUsageStats().cacheHitsToday).toBe(1);
  });

  it("respeta CROMA_DAILY_CALL_CAP y degrada limpiamente ante HTTP 402 y 502", async () => {
    process.env.CROMA_DAILY_CALL_CAP = "1";
    const fetch402 = vi.fn().mockResolvedValue(mockJsonResponse({ error: { message: "quota" } }, 402));
    const r402 = await queryCromaContraloria("CC", "1019010406", { fetchFn: fetch402 });
    expect(r402.success).toBe(false);
    expect(r402.isNetworkError).toBe(true);
    expect(getCromaUsageStats().callsToday).toBe(0);

    const fetch502 = vi.fn().mockResolvedValue(mockJsonResponse({ error: { message: "upstream" } }, 502));
    const r502 = await queryCromaProcuraduria("CC", "1019010406", { fetchFn: fetch502 });
    expect(r502.success).toBe(false);
    expect(r502.isNetworkError).toBe(true);

    const fetchOk = vi.fn().mockResolvedValue(
      mockJsonResponse({
        data: { has_records: false, status: "NO TIENE ASUNTOS PENDIENTES CON LAS AUTORIDADES JUDICIALES" },
      }),
    );
    const ok1 = await queryCromaPolicia("CC", "1019010406", { fetchFn: fetchOk });
    expect(ok1.success).toBe(true);
    expect(getCromaUsageStats().capExhausted).toBe(true);

    const blocked2 = await queryCromaPolicia("CC", "99999999", { fetchFn: fetchOk });
    expect(blocked2.success).toBe(false);
    expect(blocked2.isNetworkError).toBe(true);
    expect(fetchOk).toHaveBeenCalledTimes(1);
  });

  it("consulta Rama Judicial, Supersociedades Insolvencia, IGAC Folio y RUES por nombre", async () => {
    const fetchFn = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/co/rama-judicial/cases-by-radicado/v1")) {
        return mockJsonResponse({
          data: {
            found: true,
            total: 1,
            cases: [{ registration_number: "11001310300120240012300", court: "Juzgado 1 Civil del Circuito" }],
          },
        });
      }
      if (url.includes("/co/rama-judicial/cases-by-document/v1")) {
        return mockJsonResponse({ data: { found: false, total: 0, cases: [] } });
      }
      if (url.includes("/co/rama-judicial/cases-by-entity/v1")) {
        return mockJsonResponse({
          data: { found: true, total: 1, cases: [{ registration_number: "11001", court: "Juzgado 2" }] },
        });
      }
      if (url.includes("/co/supersociedades/insolvency-processes-search/v1")) {
        return mockJsonResponse({
          data: {
            as_of: "2026-12-28T10:00:00Z",
            total: 1,
            results: [{ company_name: "DEMO SAS", document_number: "900111222", process_type: "Reorganización" }],
          },
        });
      }
      if (url.includes("/co/igac-transactions/folio-history/v1")) {
        return mockJsonResponse({
          data: {
            found: true,
            registration_number: "50N-20123456",
            municipality: "BOGOTA",
            department: "CUNDINAMARCA",
            count: 1,
            annotations: [{ act_name: "COMPRAVENTA", date: "2025-02-10", value: 450000000 }],
          },
        });
      }
      if (url.includes("/co/rues/entities-by-name/v1")) {
        return mockJsonResponse({
          data: {
            results: [{ nit: "900788832", category: "SOCIEDAD ó PERSONA JURIDICA PRINCIPAL ó ESAL" }],
          },
        });
      }
      if (url.includes("/co/rues/entity-by-nit/v1")) {
        return mockJsonResponse({
          data: {
            found: true,
            document_number: "900788832",
            entity: { nit: "900788832", name: "DEMO EMPRESA SAS", registration_status: "ACTIVA" },
            related_parties: [],
          },
        });
      }
      return mockJsonResponse({}, 404);
    });

    const rad = await queryCromaRamaJudicial({ radicado: "11001310300120240012300" }, { fetchFn });
    expect(rad.success).toBe(true);
    expect(rad.queryMode).toBe("radicado");
    expect(rad.formattedReport).toContain("CONSULTA OFICIAL RAMA JUDICIAL");

    const doc = await queryCromaRamaJudicial({ documentNumber: "1019010406" }, { fetchFn });
    expect(doc.success).toBe(true);
    expect(doc.found).toBe(false);

    const ent = await queryCromaRamaJudicial({ name: "DEMO SAS", entityType: "juridical" }, { fetchFn });
    expect(ent.success).toBe(true);
    expect(ent.queryMode).toBe("entity");

    const ins = await queryCromaSupersociedadesInsolvency({ nit: "900111222" }, { fetchFn });
    expect(ins.success).toBe(true);
    expect(ins.hasActiveInsolvency).toBe(true);
    expect(ins.formattedReport).toContain("INSOLVENCIA EMPRESARIAL");

    const igac = await queryCromaIgacFolioHistory("50N-20123456", { fetchFn });
    expect(igac.success).toBe(true);
    expect(igac.found).toBe(true);
    expect(igac.formattedReport).toContain("HISTORIAL CATASTRAL IGAC");
    expect(igac.formattedReport).toContain("$450.000.000");

    const ruesByName = await queryCromaRues({ name: "DEMO EMPRESA" }, { fetchFn });
    expect(ruesByName?.found).toBe(true);
    expect(ruesByName?.nit).toBe("900788832");
  });

  it("expone consultar_procesos_judiciales_y_catastro en DM + Web, activa bypass directo y bloquea LIDs", async () => {
    const dmToolNames = JANIA_DM_TOOLS[0].functionDeclarations.map((d: any) => d.name);
    const webToolNames = getJaniaWebTools()[0].functionDeclarations.map((d: any) => d.name);
    expect(dmToolNames).toContain("consultar_procesos_judiciales_y_catastro");
    expect(webToolNames).toContain("consultar_procesos_judiciales_y_catastro");

    expect(
      shouldDirectBypassToolResponse(
        "consulta_publica_judicial_catastro",
        { reporteOficial: "⚖️ *CONSULTA OFICIAL RAMA JUDICIAL — VECY*" },
        "Consulta el radicado",
      ),
    ).toBe(true);

    const lidGuard = await executeJaniaDmTool(
      "consultar_procesos_judiciales_y_catastro",
      { tipoConsulta: "rama_judicial", numeroDocumento: "247463264915529" },
      "247463264915529@lid",
      "Usuario",
      "consulta judicial",
      false,
    );
    expect(lidGuard.toolType).toBe("consulta_publica_judicial_catastro");
    expect(lidGuard.resultJson.exitoso).toBe(false);
  });
});
