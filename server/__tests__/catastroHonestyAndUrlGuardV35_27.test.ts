import { describe, expect, it, vi } from "vitest";
import {
  CATASTRO_BOGOTA_EN_LINEA_URL,
  CATASTRO_BOGOTA_PORTAL_URL,
  GOV_CO_FALLBACK_URL,
  IGAC_PORTAL_URL,
  SDH_OFICINA_VIRTUAL_URL,
  SNR_CERTIFICADOS_URL,
  sanitizeOfficialGovUrls,
} from "../_core/jania/officialGovUrlGuard";
import { sanitizeResponseMarkdown } from "../_core/jania/parsers";
import {
  buildBogotaCadastralInformativeReport,
  decodeBogotaEconomicDestination,
  queryBogotaIdecaCadastralByChip,
} from "../_core/bogotaCatastroPublicService";
import { parseCromaBogotaStratumResponse } from "../_core/cromaPublicDataService";
import {
  executeJaniaDmTool,
  shouldDirectBypassToolResponse,
} from "../_core/jania/handlers/dmHandler";
import {
  buildCompactDmSystemPrompt,
  buildCompactWebSystemPrompt,
} from "../_core/jania/promptRagService";
import {
  executePredialAssistanceFromWhatsApp,
  extractChipAndCedulaForPredial,
} from "../_core/predialService";

describe("v35.27.0 — Honestidad catastral, IDECA Bogotá y guardarraíl anti-URLs .gov.co falsas", () => {
  it("1. sanitizeOfficialGovUrls y sanitizeResponseMarkdown corrigen subdominios .gov.co inventados preservando puntuación y URLs válidas", () => {
    const rawHallucination =
      "Ingresa a Catastro Virtual: 👉 https://catastrovirtual.catastrobogota.gov.co. " +
      "También en https://mi-predial-falso.shd.gov.co, o https://cert-fake.supernotariado.gov.co! " +
      "O https://portal-inventado.igac.gov.co y https://inventado.mininventado.gov.co. " +
      "Conserva https://catastroenlinea.catastrobogota.gov.co/cel, https://www.catastrobogota.gov.co, " +
      "https://vecygroup.com/planes y https://wa.me/573166569719.";

    const guarded = sanitizeOfficialGovUrls(rawHallucination);
    expect(guarded).not.toContain("catastrovirtual.catastrobogota.gov.co");
    expect(guarded).toContain(`${CATASTRO_BOGOTA_EN_LINEA_URL}.`);
    expect(guarded).toContain(`${SDH_OFICINA_VIRTUAL_URL},`);
    expect(guarded).toContain(`${SNR_CERTIFICADOS_URL}!`);
    expect(guarded).toContain(IGAC_PORTAL_URL);
    expect(guarded).toContain(`${GOV_CO_FALLBACK_URL}.`);
    expect(guarded).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(guarded).toContain(CATASTRO_BOGOTA_PORTAL_URL);
    expect(guarded).toContain("https://vecygroup.com/planes");
    expect(guarded).toContain("https://wa.me/573166569719");

    const mdGuarded = sanitizeResponseMarkdown(
      "Revisa tu certificado en **Catastro**: https://catastrovirtual.catastrobogota.gov.co",
    );
    expect(mdGuarded).not.toContain("catastrovirtual.catastrobogota.gov.co");
    expect(mdGuarded).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(mdGuarded).toContain("*Catastro*");
  });

  it("2. queryBogotaIdecaCadastralByChip usa AGOL oficial (sin geobloqueo), parsea NUPRE/NPH/estratoIdeca y hace fallback a serviciosgis", async () => {
    const disabledInTest = await queryBogotaIdecaCadastralByChip("AAA0058EEXS");
    expect(disabledInTest.success).toBe(false);
    expect(disabledInTest.found).toBe(false);

    const mockFetchAgol = vi.fn(async (url: any) => {
      const u = String(url);
      if (u.includes("services1.arcgis.com") && u.includes("lote/FeatureServer/3")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                attributes: {
                  PRECHIP: "AAA0058EEXS",
                  PRECEDCATA: "SB U 106 51 28",
                  PRENUPRE: "110010154110100170008000000000",
                  PREDIRECC: "DG 115A 70B 08",
                  PREDSI: "DG 115A 70B 04",
                  PRENBARRIO: "POTOSI",
                  PREATERRE: 304.8,
                  PREACONST: 443.58,
                  BARMANPRE: "005401017008",
                  PRECDESTIN: "21",
                  PRECUSO: "020",
                  PREVETUSTZ: 1970,
                  PREVACTUAL: 2024,
                  PREUSOPH: "N",
                  PREUSONPH: "S",
                  PRECLASE: "N",
                },
              },
            ],
          }),
        } as any;
      }
      if (u.includes("services1.arcgis.com") && u.includes("lote/FeatureServer/1")) {
        return {
          ok: true,
          json: async () => ({
            features: [{ attributes: { ESOCHIP: "AAA0058EEXS", ESOESTRATO: 0, ESOCLOTE: "005401017008" } }],
          }),
        } as any;
      }
      return { ok: false, json: async () => null } as any;
    });

    const ideca = await queryBogotaIdecaCadastralByChip("aaa0058eexs", {
      fetchFn: mockFetchAgol as any,
    });

    expect(mockFetchAgol).toHaveBeenCalledTimes(2);
    expect(ideca.success).toBe(true);
    expect(ideca.found).toBe(true);
    expect(ideca.direccionOficial).toBe("DG 115A 70B 08");
    expect(ideca.direccionSecundaria).toBe("DG 115A 70B 04");
    expect(ideca.barrioCatastral).toBe("POTOSI");
    expect(ideca.cedulaCatastral).toBe("SB U 106 51 28");
    expect(ideca.nupre).toBe("110010154110100170008000000000");
    expect(ideca.areaTerrenoM2).toBe(304.8);
    expect(ideca.areaConstruidaM2).toBe(443.58);
    expect(ideca.vetustez).toBe(1970);
    expect(ideca.anioActualizacion).toBe(2024);
    expect(ideca.regimenPropiedad).toBe("No Propiedad Horizontal (NPH)");
    expect(ideca.estratoIdeca).toBe(0);
    expect(ideca.destinoDescripcion).toBe("Comercial puntual");
    expect(decodeBogotaEconomicDestination("01")).toBe("Residencial / Habitacional");
    expect(decodeBogotaEconomicDestination("99")).toBe("Destino catastral código 99");

    // Fallback a serviciosgis cuando AGOL falla
    const mockFetchFallback = vi.fn(async (url: any) => {
      const u = String(url);
      if (u.includes("services1.arcgis.com")) {
        return { ok: false, json: async () => null } as any;
      }
      if (u.includes("catastro/lote/MapServer/3")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                attributes: {
                  PRECHIP: "AAA0058EEXS",
                  PRECEDCATA: "SB U 106 51 28",
                  PREDIRECC: "DG 115A 70B 08",
                  PRENBARRIO: "POTOSI",
                  PREATERRE: 304.8,
                  PREACONST: 443.58,
                  BARMANPRE: "005401017008",
                  PRECDESTIN: "21",
                  PREVETUSTZ: 1970,
                },
              },
            ],
          }),
        } as any;
      }
      if (u.includes("catastro/construccion/MapServer/0")) {
        return {
          ok: true,
          json: async () => ({ features: [{ attributes: { CONNPISOS: 2, CONALTURA: 6 } }] }),
        } as any;
      }
      if (u.includes("catastro/usopredominante/MapServer/0")) {
        return {
          ok: true,
          json: async () => ({ features: [{ attributes: { GRUPOUSOECON: "RESIDENCIAL" } }] }),
        } as any;
      }
      return { ok: false, json: async () => null } as any;
    });

    const idecaFallback = await queryBogotaIdecaCadastralByChip("AAA0058EEXS", {
      fetchFn: mockFetchFallback as any,
    });
    expect(idecaFallback.found).toBe(true);
    expect(idecaFallback.pisosExistentes).toBe(2);
    expect(idecaFallback.usoPredominanteManzana).toBe("RESIDENCIAL");
  });

  it("3. buildBogotaCadastralInformativeReport y Estrato 0 explican honestamente el alcance y solo usan URLs verificadas", () => {
    const stratumZero = parseCromaBogotaStratumResponse(
      {
        data: {
          found: true,
          chip: "AAA0058EEXS",
          as_of: "2026-12-13T00:00:00Z",
          unit: {
            chip: "AAA0058EEXS",
            stratum: 0,
            lot_code: "005401017008",
            block_code: "005401017",
          },
        },
      },
      "AAA0058EEXS",
    );
    expect(stratumZero.formattedReport).toContain("Estrato 0");
    expect(stratumZero.formattedReport).toContain("sin estrato residencial asignado");

    const stratumSix = parseCromaBogotaStratumResponse(
      {
        data: {
          found: true,
          chip: "AAA0087JAUZ",
          unit: { chip: "AAA0087JAUZ", stratum: 6 },
        },
      },
      "AAA0087JAUZ",
    );
    expect(stratumSix.formattedReport).toContain("*Estrato 6*");
    expect(stratumSix.formattedReport).not.toContain("sin estrato residencial");

    const report = buildBogotaCadastralInformativeReport({
      chip: "AAA0058EEXS",
      ideca: {
        success: true,
        found: true,
        chip: "AAA0058EEXS",
        direccionOficial: "DG 115A 70B 08",
        direccionSecundaria: "DG 115A 70B 04",
        barrioCatastral: "POTOSI",
        cedulaCatastral: "SB U 106 51 28",
        nupre: "110010154110100170008000000000",
        codigoLote: "005401017008",
        codigoManzana: "005401017",
        areaTerrenoM2: 304.8,
        areaConstruidaM2: 443.58,
        vetustez: 1970,
        anioActualizacion: 2024,
        regimenPropiedad: "No Propiedad Horizontal (NPH)",
        estratoIdeca: 0,
        pisosExistentes: 2,
        destinoCodigo: "21",
        destinoDescripcion: "Comercial puntual",
        usoPredominanteManzana: "RESIDENCIAL",
        source: "IDECA",
      },
      stratum: null,
      metro: {
        success: true,
        stationsWithin1km: 0,
        insideInterventionLimit: false,
        hasParcelAffectation: false,
        parcelsWithin100m: 0,
        formattedReport: "🚇 *PROXIMIDAD METRO DE BOGOTÁ*\n• Sin afectación predial.",
        source: "Metro",
      },
    });

    expect(report).toContain("FICHA CATASTRAL INFORMATIVA BOGOTÁ");
    expect(report).toContain("DG 115A 70B 08");
    expect(report).toContain("DG 115A 70B 04");
    expect(report).toContain("110010154110100170008000000000");
    expect(report).toContain("No Propiedad Horizontal (NPH)");
    expect(report).toContain("POTOSI");
    expect(report).toContain("Comercial puntual");
    expect(report).toContain("sin estrato residencial asignado");
    expect(report).toContain("NO sustituye el Certificado Catastral oficial");
    expect(report).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(report).toContain(CATASTRO_BOGOTA_PORTAL_URL);
    expect(report).toContain("CHIP + cédula o NIT del propietario");
    expect(report).not.toContain("catastrovirtual");
  });

  it("4. executeJaniaDmTool ficha_catastral_bogota funciona sin Croma y activa bypass directo", async () => {
    const res = await executeJaniaDmTool(
      "consultar_procesos_judiciales_y_catastro",
      { tipoConsulta: "ficha_catastral_bogota", chip: "AAA0058EEXS" },
      "573160001111@s.whatsapp.net",
      "Eduardo",
      "Necesito el certificado catastral de AAA0058EEXS",
      true,
    );

    expect(res.toolType).toBe("consulta_publica_judicial_catastro");
    expect(res.resultJson.tipoConsulta).toBe("ficha_catastral_bogota");
    expect(res.resultJson.reporteOficial).toContain("FICHA CATASTRAL INFORMATIVA BOGOTÁ");
    expect(res.resultJson.reporteOficial).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(res.resultJson.reporteOficial).not.toContain("catastrovirtual");

    expect(
      shouldDirectBypassToolResponse(
        "consulta_publica_judicial_catastro",
        res.resultJson,
        "AAA0058EEXS",
      ),
    ).toBe(true);
  });

  it("5. prompts DM y Web incluyen honestidad desde el primer turno y URLs oficiales verificadas", () => {
    const dmPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "12:30 p. m.",
      timeOfDay: "tarde",
      timeSalutation: "Buenas tardes",
      isOngoingChat: false,
      isFirstTimeUser: false,
      displayName: "Eduardo",
      userGender: "M",
      userMessage: "¿Puedes ayudarme con un certificado catastral?",
      isEduardo: true,
    });
    expect(dmPrompt).toContain("DESDE EL PRIMER MENSAJE");
    expect(dmPrompt).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(dmPrompt).toContain("ficha_catastral_bogota");
    expect(dmPrompt).toContain("PROHIBIDO inventar subdominios .gov.co");

    const webPrompt = buildCompactWebSystemPrompt({
      liveStats: "",
      userContextInstruction: "",
      userMessage: "Necesito el certificado catastral de un predio",
    });
    expect(webPrompt).toContain("DESDE EL PRIMER MENSAJE");
    expect(webPrompt).toContain(CATASTRO_BOGOTA_EN_LINEA_URL);
    expect(webPrompt).toContain("PROHIBIDO inventar subdominios .gov.co");
  });

  it("6. extractChipAndCedulaForPredial detecta NIT corporativo 9 dígitos sin DV (8903002794 -> 890300279) sin afectar cédulas", () => {
    const rawNoKeyword = extractChipAndCedulaForPredial("AAA0058EEXS 8903002794");
    expect(rawNoKeyword.tipoDoc).toBe("NIT");
    expect(rawNoKeyword.nit).toBe("890300279");

    const withKeyword = extractChipAndCedulaForPredial(
      "Predial AAA0058EEXS: el propietario es el banco de Occidente y creo que este es su NIT: 8903002794",
    );
    expect(withKeyword.tipoDoc).toBe("NIT");
    expect(withKeyword.nit).toBe("890300279");

    const cc10 = extractChipAndCedulaForPredial("AAA0058EEXS 1019010406");
    expect(cc10.tipoDoc).toBe("CC");
    expect(cc10.cedula).toBe("1019010406");

    const cc8 = extractChipAndCedulaForPredial("AAA0058EEXS 79123456");
    expect(cc8.tipoDoc).toBe("CC");
    expect(cc8.cedula).toBe("79123456");
  });

  it("7. executePredialAssistanceFromWhatsApp evita auto-handoff a Eduardo cuando isFounder=true y lo mantiene para externos", async () => {
    const founderRes = await executePredialAssistanceFromWhatsApp(
      "AAA0058EEXS NIT 890300279",
      "573166569719@s.whatsapp.net",
      true,
      { skipDownload: true, isFounder: true },
    );
    expect(founderRes.handoffRequired).toBe(true);
    expect(founderRes.reportText).not.toContain("Eduardo puede revisar");
    expect(founderRes.reportText).not.toContain("honorarios");
    expect(founderRes.reportText).not.toContain("wa.me/573166569719");
    expect(founderRes.reportText).toContain("sin el dígito de verificación");

    const externalRes = await executePredialAssistanceFromWhatsApp(
      "AAA0058EEXS NIT 890300279",
      "573001112233@s.whatsapp.net",
      true,
      { skipDownload: true },
    );
    expect(externalRes.handoffRequired).toBe(true);
    expect(externalRes.reportText).toContain("Eduardo puede revisar");
    expect(externalRes.reportText).toContain("honorarios");
  });

  it("8. executeJaniaDmTool consultar_factura_predial_bogota preserva NIT 9 dígitos sin auto-handoff a Eduardo", async () => {
    const res = await executeJaniaDmTool(
      "consultar_factura_predial_bogota",
      { chip: "AAA0058EEXS", documentoTitular: "8903002794" },
      "573166569719@s.whatsapp.net",
      "Eduardo",
      "El propietario es el banco de Occidente y creo que este es su NIT: 8903002794",
      false,
    );
    expect(res.toolType).toBe("predial");
    expect(res.resultJson.reporteOficial).toContain("sin el dígito de verificación");
    expect(res.resultJson.reporteOficial).not.toContain("Eduardo puede revisar");
    expect(res.resultJson.reporteOficial).not.toContain("wa.me/573166569719");
  });
});
