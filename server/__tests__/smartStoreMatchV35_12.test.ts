import { describe, expect, it } from "vitest";
import {
  buildDeterministicCriteriaFromText,
  checkSmartTransactionCompatibility,
  formatCriteriaChips,
  isSmartMatchPrompt,
  looksLikeUrl,
  normalizeAiParsedToCriteria,
  scoreDemandAgainstPropertyCriteria,
  scoreOfferAgainstDemandCriteria,
} from "../../shared/smartStoreMatch";

describe("smartStoreMatch — Barra Mágica de MATCH en Tiendas (v35.12)", () => {
  it("detecta URLs y prompts estructurados vs búsquedas cortas", () => {
    expect(looksLikeUrl("https://www.fincaraiz.com.co/apartamento/123")).toBe(true);
    expect(looksLikeUrl("www.metrocuadrado.com/inmueble/99")).toBe(true);
    expect(looksLikeUrl("Cedritos")).toBe(false);

    expect(isSmartMatchPrompt("Cedritos")).toBe(false);
    expect(isSmartMatchPrompt("Busco apartamento 3 hab en Colina hasta $550M")).toBe(true);
    expect(isSmartMatchPrompt("https://wasi.co/inmueble/12345")).toBe(true);
  });

  it("hace MATCH real >= 85% entre requerimiento pegado y oferta compatible", () => {
    const demand = buildDeterministicCriteriaFromText(
      "Busco apartamento en venta 3 hab en Colina o Cedritos hasta $600 millones, mín 85 m², 2 baños, 2 garajes, no primer piso",
      "demand",
    );
    expect(demand.propertyType).toBe("apartment");
    expect(demand.transactionType).toBe("venta");
    expect(demand.bedroomsMin).toBe(3);
    expect(demand.excludesFirstFloor).toBe(true);

    const chips = formatCriteriaChips(demand).map((c) => c.label);
    expect(chips.some((c) => /no primer piso/i.test(c))).toBe(true);

    const offer = {
      id: 1,
      title: "Apartamento en Colina Campestre",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Colina",
      price: 570_000_000,
      areaTotal: 95,
      bedrooms: 3,
      bathrooms: 2,
      garages: 2,
      floor: 4,
      description: "Lindo apto en piso 4 con balcón.",
    };

    const res = scoreOfferAgainstDemandCriteria(offer, demand);
    expect(res.score).toBeGreaterThanOrEqual(85);
    expect(res.tier).toBe("match");
  });

  it("bloquea con 0% arriendo puro vs arriendo con opción de compra y piso 1 cuando se excluye", () => {
    expect(checkSmartTransactionCompatibility("arriendo", "arriendo_con_opcion_de_compra")).toBe(false);
    expect(checkSmartTransactionCompatibility("arriendo_con_opcion_de_compra", "arriendo")).toBe(false);
    expect(checkSmartTransactionCompatibility("arriendo", "venta")).toBe(false);
    expect(checkSmartTransactionCompatibility("venta_o_arriendo", "arriendo")).toBe(true);

    const demand = buildDeterministicCriteriaFromText(
      "Busco apto en venta 3 hab en Cedritos hasta $500M, no primer piso",
      "demand",
    );
    const firstFloorOffer = {
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      price: 480_000_000,
      bedrooms: 3,
      floor: 1,
      description: "Ubicado en primer piso exterior.",
    };
    const res = scoreOfferAgainstDemandCriteria(firstFloorOffer, demand);
    expect(res.score).toBe(0);
    expect(res.tier).toBe("none");
  });

  it("aplica excepción Ganga / Precio de oportunidad por debajo del 90%", () => {
    const demand = buildDeterministicCriteriaFromText(
      "Busco apartamento en venta 3 hab en Cedritos hasta $600 millones, mín 80 m²",
      "demand",
    );
    const normalLow = {
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      price: 450_000_000,
      areaTotal: 85,
      bedrooms: 3,
      description: "Apartamento luminoso.",
    };
    expect(scoreOfferAgainstDemandCriteria(normalLow, demand).score).toBe(0);

    const bargainOffer = {
      ...normalLow,
      description: "GANGA precio de oportunidad por debajo del avalúo, venta urgente.",
    };
    const bargainRes = scoreOfferAgainstDemandCriteria(bargainOffer, demand);
    expect(bargainRes.tier).toBe("match");
    expect(bargainRes.isOpportunityException).toBe(true);
  });

  it("bloquea área insuficiente o habitaciones distintas y evalúa inmueble pegado contra demanda", () => {
    const prop = buildDeterministicCriteriaFromText(
      "Vendo apto 95 m² en Cedritos, 3 hab, 2 baños, 2 garajes, $520 millones",
      "property",
    );
    const goodDemand = {
      id: 10,
      name: "Apto venta Cedritos",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      presupuestoMax: "550000000",
      areaMin: "85",
      habitacionesMin: 3,
      banosMin: 2,
      parqueaderosMin: 1,
      rawText: "Busco apto en Cedritos 3 hab mín 85 m2 hasta $550M",
    };
    const goodRes = scoreDemandAgainstPropertyCriteria(goodDemand, prop);
    expect(goodRes.score).toBeGreaterThanOrEqual(85);
    expect(goodRes.tier).toBe("match");

    const wrongBedsDemand = { ...goodDemand, habitacionesMin: 2 };
    expect(scoreDemandAgainstPropertyCriteria(wrongBedsDemand, prop).score).toBe(0);

    const biggerAreaDemand = { ...goodDemand, areaMin: "120", rawText: "mín 120 m2" };
    expect(scoreDemandAgainstPropertyCriteria(biggerAreaDemand, prop).score).toBe(0);
  });

  it("regresión v35.13: no confunde '95 m²' con '$95M' ni lee 'oportunidad' desde ai.description de Gemini", () => {
    const userText = "Vendo apto 95 m² en Cedritos, 3 hab, 2 baños, 2 garajes, $550 millones";
    const det = buildDeterministicCriteriaFromText(userText, "property");
    expect(det.priceMax).toBe(550_000_000);
    expect(det.areaMin).toBe(95);
    expect(det.isOpportunityPrice).toBe(false);

    const realParseTextPayload = {
      name: "Apartamento en Cedritos",
      propertyType: "apartment",
      transactionType: "venta",
      price: "550000000",
      areaTotal: "95",
      bedrooms: 3,
      bathrooms: 2,
      garages: 2,
      city: "Bogotá, D.C.",
      addressLocality: "Usaquén",
      addressNeighborhood: "Cedritos",
      description:
        "Excelente apartamento en venta ubicado en el sector de Cedritos. Cuenta con un área construida de 95 m², 3 habitaciones, 2 baños y 2 parqueaderos. Gran oportunidad de inversión.",
    };

    const criteria = normalizeAiParsedToCriteria(realParseTextPayload, "property", userText, "Texto");
    expect(criteria.priceMax).toBe(550_000_000);
    expect(criteria.areaMin).toBe(95);
    expect(criteria.isOpportunityPrice).toBe(false);
  });
});
