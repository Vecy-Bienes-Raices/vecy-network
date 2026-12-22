import { describe, expect, it, vi, afterEach } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  readPublishedMatchPrice,
  parseAdminFee,
} from "../../shared/colombianRealEstateParser";
import { getCapturedListingReaction } from "../_core/jania/listingReactions";
import {
  parseVerifikAdresResponse,
  parseGenericExternalAdresResponse,
} from "../_core/adresProviderAdapter";
import { formatCompactIdentityVerificationReport } from "../_core/identityVerificationService";
import {
  dispatchGroup1CounterpartMatchAlertsIfEligible,
  registerGroup1MatchAlertSender,
} from "../_core/jania/group1CommunityService";
import { explicarMatch } from "../_core/matching";
import { scoreRows, evaluateAdminMatchVisibility } from "../../client/src/components/admin/AdminMatches";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("v34.97.0 — Continuación del informe de Codex y anomalías empíricas 15d ($0 COP)", () => {
  it("1. Alertas Grupo 1: un cruce Externo <-> Externo NO alerta en Grupo 1 aunque el autor sea miembro; Externo <-> Grupo 1 SÍ alerta", async () => {
    const dispatched: Array<{ targetId: string; mentions: string[]; matchCodes: string[] }> = [];
    registerGroup1MatchAlertSender(async (targetId, build) => {
      const payload = build([
        { id: "573101110001@s.whatsapp.net" },
        { id: "573102220002@s.whatsapp.net" },
      ]);
      if (!payload) return null;
      dispatched.push({
        targetId,
        mentions: payload.mentions,
        matchCodes: payload.matchCodes,
      });
      return `msg-${dispatched.length}`;
    });

    const incomingExternal = {
      id: 9701,
      propertyType: "apartment",
      transactionType: "venta",
      price: "850000000",
      addressNeighborhood: "Cedritos",
      origenId: "120363777777777777@g.us",
      idUsuarioWhatsapp: "573159990011",
    };

    // Caso A: Contraparte también de grupo externo, aunque su autor pertenezca al Grupo 1 -> 0 envíos
    const sentExternalExternal = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: incomingExternal,
      matches: [
        {
          id: 9702,
          matchId: 97001,
          score: 92,
          idUsuarioWhatsapp: "573101110001",
          origenId: "120363888888888888@g.us",
        },
      ],
    });
    expect(sentExternalExternal).toBe(0);
    expect(dispatched).toHaveLength(0);

    // Caso B: Contraparte publicada efectivamente en Grupo 1 -> 1 envío
    const sentExternalToG1 = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: { ...incomingExternal, id: 9703 },
      matches: [
        {
          id: 9704,
          matchId: 97002,
          score: 92,
          idUsuarioWhatsapp: "573102220002",
          origenId: VECY_OFFICIAL_GROUPS.grupo1.id,
        },
      ],
    });
    expect(sentExternalToG1).toBe(1);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].matchCodes).toEqual(["#M97002"]);
  });

  it("2. Canon con administración incluida en oferta dual y presupuesto 'Hasta $2.500M' sin confundir celular ni valor astronómico", () => {
    const dualOfferRaw = [
      "APARTAMENTO EN VENTA O ARRIENDO EN ROSALES",
      "VENTA: $1.200.000.000",
      "ARRIENDO: 7 MILLONES (incluida admon)",
      "Administración: $820.000",
      "120 m2, 3 habitaciones, 3 baños, 2 garajes",
    ].join("\n");

    expect(readPublishedMatchPrice(dualOfferRaw, "rent")).toBe(7_000_000);
    expect(parseAdminFee(dualOfferRaw).isIncluded).toBe(true);

    const reqRent = {
      id: 9710,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      presupuestoMax: 7_000_000,
      areaMin: 115,
      habitacionesMin: 3,
      banosMin: 2,
      rawText: "Busco apartamento en arriendo en Rosales, 3 habitaciones, 2 baños, 115 m2, presupuesto $7 millones con administración incluida.",
    };
    const propDual = {
      id: 9711,
      propertyType: "apartment",
      transactionType: "venta_o_arriendo",
      city: "Bogotá, D.C.",
      zone: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      price: 1_200_000_000,
      rentPrice: 7_000_000,
      adminFee: 820_000,
      areaTotal: 120,
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      rawText: dualOfferRaw,
    };
    const rentRes = explicarMatch(reqRent, propDual);
    expect(rentRes.score).toBeGreaterThanOrEqual(80);
    expect(rentRes.blockers).toEqual([]);

    // Presupuesto "Hasta $2.500M" con celular 321 343 7683 en el texto (caso req #4713)
    const reqCapRaw = [
      "BUSCAMOS PARA CLIENTE COMPRA",
      "Apartamento de aprox. 250 m² en Rosales",
      "Hasta $2.500M",
      "321 343 7683 Serenità Living",
    ].join("\n");
    expect(readPublishedMatchPrice(reqCapRaw, "budget")).toBe(2_500_000_000);
    // No confundir "hasta 120 m2" ni "hasta la 95" con presupuesto
    expect(readPublishedMatchPrice("Busco apto hasta 120 m2, hasta la calle 95", "budget")).toBeUndefined();

    // Rescate ante presupuestoMax corrupto en BD (teléfono multiplicado o 900.000.000.000)
    const reqCorruptBudget = {
      id: 4713,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      presupuestoMax: 321_343_000, // corrupto por celular
      areaMin: 250,
      habitacionesMin: 3,
      rawText: "Busco apto compra en Rosales, 3 habitaciones, 250 m2. Hasta $2.500M. Cel 321 343 7683",
    };
    const propHigh = {
      id: 9712,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      price: 2_450_000_000,
      areaTotal: 255,
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      rawText: "Vendo apartamento en Rosales, 255 m2, 3 habitaciones, 3 baños, 2 garajes, precio $2.450 millones.",
    };
    expect(explicarMatch(reqCorruptBudget, propHigh).score).toBeGreaterThanOrEqual(80);
    expect(
      explicarMatch({ ...reqCorruptBudget, presupuestoMax: 900_000_000_000 }, propHigh).score
    ).toBeGreaterThanOrEqual(80);
  });

  it("3. getCapturedListingReaction devuelve 🏷️ para venta_o_arriendo, 🗝️ para arriendo puro y 🔀 para permuta", () => {
    const base = {
      inserted: true,
      savedId: 123,
      savedType: "property" as const,
      classification: "INMUEBLE" as const,
      shouldSendDM: false,
      replyText: "",
    };
    expect(
      getCapturedListingReaction({ ...base, extractedData: { transactionType: "venta_o_arriendo" } })
    ).toBe("🏷️");
    expect(
      getCapturedListingReaction({ ...base, savedType: "requirement", extractedData: { tipoNegocioDeseado: "venta_o_arriendo" } })
    ).toBe("🔎");
    expect(
      getCapturedListingReaction({ ...base, extractedData: { transactionType: "arriendo" } })
    ).toBe("🗝️");
    expect(
      getCapturedListingReaction({ ...base, extractedData: { transactionType: "venta_permuta" } })
    ).toBe("🔀");
  });

  it("4. ADRES: prioriza afiliación ACTIVA ignorando INACTIVA/INACTIVO y muestra mensaje limpio cuando queda pendiente", () => {
    const verifik = parseVerifikAdresResponse(
      {
        data: {
          fullName: "ANA PRUEBA",
          affiliations: [
            { entity: "EPS Vieja", status: "INACTIVO", regime: "CONTRIBUTIVO" },
            { entity: "EPS Actual", status: "ACTIVO", regime: "CONTRIBUTIVO" },
          ],
        },
      },
      "CC",
      "1010101010"
    );
    expect(verifik.success).toBe(true);
    expect(verifik.eps).toBe("EPS Actual");
    expect(verifik.estado).toBe("ACTIVO");

    const generic = parseGenericExternalAdresResponse(
      {
        data: {
          affiliations: [
            { entity: "Salud Inactiva", status: "INACTIVA", regime: "SUBSIDIADO" },
            { entity: "Salud Activa", status: "ACTIVA", regime: "CONTRIBUTIVO" },
          ],
        },
      },
      "CC",
      "1010101010"
    );
    expect(generic.success).toBe(true);
    expect(generic.eps).toBe("Salud Activa");
    expect(generic.estado).toBe("ACTIVA");

    const report = formatCompactIdentityVerificationReport({
      tipoDoc: "cc",
      cedula: "1010101010",
      officialName: "ANA PRUEBA",
      success: true,
      adresStatus: "Consulta diferida por intermitencia temporal en el servidor estatal de ADRES / BDUA.",
    });
    expect(report).toContain(
      "En este intento quedó pendiente verificar la afiliación correspondiente al número de documento consultado. Puedes consultarlo directamente en ADRES: https://www.adres.gov.co/consulte-su-eps"
    );
    expect(report).not.toContain("intermitencia temporal");
  });

  it("5. Desambigua apartamentos mal guardados como 'building' (Qrador/Wasi) y sigue bloqueando edificios completos reales", () => {
    const reqApt = {
      id: 9720,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      presupuestoMax: 1_250_000_000,
      areaMin: 120,
      habitacionesMin: 3,
      rawText: "Busco apartamento en venta en Rosales, 3 habitaciones, mínimo 120 m2, presupuesto $1.250 millones.",
    };
    const propQradorApt = {
      id: 9721,
      propertyType: "building",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Rosales",
      addressNeighborhood: "Rosales",
      addressLocality: "Chapinero",
      price: 1_220_000_000,
      areaTotal: 124,
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      rawText: "https://qrador.com/p/apartamento-rosales-bogota-99999 Apartamento en venta en Rosales, 124 m2, 3 habitaciones, 3 baños, 2 garajes, $1.220 millones.",
    };
    const aptRes = explicarMatch(reqApt, propQradorApt);
    expect(aptRes.score).toBeGreaterThanOrEqual(80);
    const uiApt = scoreRows(reqApt, propQradorApt);
    expect(evaluateAdminMatchVisibility(aptRes.score, uiApt).visible).toBe(true);

    const propWholeBuilding = {
      ...propQradorApt,
      id: 9722,
      rawText: "Vendo edificio completo comercial y residencial en Rosales, 124 m2, 3 habitaciones, $1.220 millones.",
    };
    expect(explicarMatch(reqApt, propWholeBuilding).score).toBe(0);
    expect(evaluateAdminMatchVisibility(90, scoreRows(reqApt, propWholeBuilding)).visible).toBe(false);
  });
});
