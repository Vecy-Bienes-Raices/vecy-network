import { describe, expect, it } from "vitest";
import {
  checkFinancialSegmentCoherence,
  checkMatchArea,
  excludesFirstFloor,
  formatRentAdminBreakdown,
  getMatchAreaBounds,
  hasOpportunityPriceSignal,
  parseAdminFee,
  readMatchFloor,
  readPublishedMatchPrice,
  stripInvisibleWhatsAppChars,
} from "../../shared/colombianRealEstateParser";
import { explicarMatch } from "../_core/matching";
import { evaluateAdminMatchVisibility, scoreRows } from "../../client/src/components/admin/AdminMatches";

const baseDemand = {
  id: 9801,
  tipoInmuebleDeseado: "apartment",
  tipoNegocioDeseado: "venta",
  ciudadDeseada: "Bogotá, D.C.",
  zonaDeseada: "Bella Suiza",
  addressNeighborhood: "Bella Suiza",
  addressLocality: "Usaquén",
  presupuestoMax: 900_000_000,
  habitacionesMin: 3,
  parqueaderosMin: 2,
  rawText: [
    "BUSCO APARTAMENTO PARA COMPRA:",
    "* Presupuesto: $900 millones.",
    "* Habitaciones: 3",
    "* Balcón",
    "* Parqueaderos: 2",
    "* Zonas: Bella Suiza.",
    "* No primer piso.",
  ].join("\n"),
};

const baseOffer = {
  id: 9802,
  propertyType: "apartment",
  transactionType: "venta",
  city: "Bogotá, D.C.",
  zone: "Bella Suiza",
  addressNeighborhood: "Bella Suiza",
  addressLocality: "Usaquén",
  price: 875_000_000,
  areaTotal: 126,
  bedrooms: 3,
  bathrooms: 2,
  garages: 2,
  rawText: [
    "*Vendo apartamento*",
    "*Bella Suiza*",
    "- 126 mts",
    "- Piso 5 - Exterior",
    "- 3 habitaciones",
    "- 2 baños",
    "- Balcón",
    "- 2 parqueaderos en línea",
    "*Valor $875.000.000*",
    "Administración $580.000",
  ].join("\n"),
};

describe("v34.98.0 — Corredor 90-100 %, Ganga sin límite, Área +30 %/sin techo, No primer piso y desglose Arriendo+Admin", () => {
  it("1. Corredor 90–100 % y columna BUSCADO limpia (solo el presupuesto real de la demanda)", () => {
    const offer90 = { ...baseOffer, price: 810_000_000, rawText: baseOffer.rawText.replace("875.000.000", "810.000.000") };
    const offerBelow90 = { ...baseOffer, price: 809_999_999, rawText: baseOffer.rawText.replace("875.000.000", "809.999.999") };

    expect(explicarMatch(baseDemand, offer90).score).toBeGreaterThanOrEqual(80);
    expect(explicarMatch(baseDemand, offerBelow90).score).toBe(0);

    const rows = scoreRows(baseDemand, baseOffer).rows;
    const priceRow = rows.find(r => r.label === "Precio de Venta");
    expect(priceRow?.reqVal).toBe("$900.000.000");
    expect(priceRow?.reqVal).not.toContain("–");
    expect(priceRow?.status).toBe("exact");

    const rangeDemand = {
      ...baseDemand,
      presupuestoMin: 850_000_000,
      presupuestoMax: 900_000_000,
    };
    const rangeRow = scoreRows(rangeDemand, baseOffer).rows.find(r => r.label === "Precio de Venta");
    expect(rangeRow?.reqVal).toBe("$850.000.000 – $900.000.000");
  });

  it("2. Ganga / Precio de oportunidad sin límite hacia abajo (respeta tope máximo, rango explícito y resto de filtros)", () => {
    expect(hasOpportunityPriceSignal("GANGA: apartamento para remodelar")).toBe(true);
    expect(hasOpportunityPriceSignal("Precio de oportunidad, vendo urgente")).toBe(true);
    expect(hasOpportunityPriceSignal("Súper oferta especial por debajo del avalúo")).toBe(true);
    expect(hasOpportunityPriceSignal("Espero tener la oportunidad de hablar con usted")).toBe(false);

    const bargain = checkFinancialSegmentCoherence({
      budgetMax: 900_000_000,
      offeredPrice: 450_000_000,
      offerRawText: "GANGA vendo apartamento en Bella Suiza",
    });
    expect(bargain.isCompatible).toBe(true);
    expect(bargain.isOpportunityMatch).toBe(true);

    // Jamás supera el presupuesto máximo ni con ganga
    expect(checkFinancialSegmentCoherence({
      budgetMax: 900_000_000,
      offeredPrice: 900_000_001,
      offerRawText: "GANGA vendo apartamento",
    }).isCompatible).toBe(false);

    // Si el cliente declaró un mínimo explícito, se respeta ese rango
    expect(checkFinancialSegmentCoherence({
      budgetMax: 900_000_000,
      budgetMin: 850_000_000,
      offeredPrice: 600_000_000,
      offerRawText: "GANGA vendo apartamento",
    }).isCompatible).toBe(false);

    // Paridad motor + Mesa
    const bargainOffer = {
      ...baseOffer,
      price: 550_000_000,
      rawText: `🔥 GANGA / PRECIO DE OPORTUNIDAD\n${baseOffer.rawText.replace("875.000.000", "550.000.000")}`,
    };
    const res = explicarMatch(baseDemand, bargainOffer);
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(res.positives.some(p => p.includes("Oportunidad / Ganga"))).toBe(true);
    const computed = scoreRows(baseDemand, bargainOffer);
    const priceRow = computed.rows.find(r => r.label === "Precio de Venta");
    expect(priceRow?.status).toBe("exact");
    expect(priceRow?.propVal).toContain("Precio de oportunidad");
    expect(evaluateAdminMatchVisibility(res.score, computed).visible).toBe(true);
  });

  it("3. Área: +30 % con presupuesto, sin techo con presupuesto abierto, rango literal y anti-confusión $700M", () => {
    const withBudget = getMatchAreaBounds("Mínimo 100 m²", 100, { hasBudget: true });
    expect(withBudget).toEqual({ min: 100, max: 130, isExplicitRange: false, isUnbounded: false });
    expect(checkMatchArea(130, withBudget)).toBeUndefined();
    expect(checkMatchArea(130.01, withBudget)).toContain("superior al máximo admisible");
    expect(checkMatchArea(99.99, withBudget)).toContain("inferior al mínimo exigido");

    const openBudget = getMatchAreaBounds("Mínimo 100 m²", 100, { hasBudget: false });
    expect(openBudget).toEqual({ min: 100, max: 0, isExplicitRange: false, isUnbounded: true });
    expect(checkMatchArea(400, openBudget)).toBeUndefined();
    expect(checkMatchArea(99, openBudget)).toContain("inferior al mínimo exigido");

    const explicitRange = getMatchAreaBounds("Área de 100 a 120 m²", 100, { hasBudget: false });
    expect(explicitRange).toEqual({ min: 100, max: 120, isExplicitRange: true, isUnbounded: false });
    expect(checkMatchArea(121, explicitRange)).toContain("superior al máximo admisible");

    // Etiqueta limpia en Mesa
    const areaDemand = { ...baseDemand, areaMin: 100, rawText: `${baseDemand.rawText}\n* Área: mínimo 100 m²` };
    const areaRow = scoreRows(areaDemand, baseOffer).rows.find(r => r.label === "Área Total");
    expect(areaRow?.reqVal).toBe("≥ 100 m²");
    expect(areaRow?.status).toBe("exact");

    // Guardia anti-confusión "$700M" -> 700 m²
    const falseArea = getMatchAreaBounds("💰 Hasta $700M\nApartamento con terraza", 700, { hasBudget: true });
    expect(falseArea.min).toBe(0);
    expect(falseArea.max).toBe(0);
  });

  it("4. 'No primer piso' bloquea Piso 1 y muestra 'No primer piso (≥ Piso 2)' → Coincide en verde en Piso 5", () => {
    expect(excludesFirstFloor("* No primer piso.")).toBe(true);
    expect(readMatchFloor("* No primer piso.")).toBeNull();

    const floor1Offer = { ...baseOffer, rawText: baseOffer.rawText.replace("Piso 5", "Primer piso") };
    const rejected = explicarMatch(baseDemand, floor1Offer);
    expect(rejected.score).toBe(0);
    expect(rejected.blockers.join(" ")).toContain("No primer piso");
    expect(scoreRows(baseDemand, floor1Offer).rows.find(r => r.label === "Piso / Nivel")?.status).toBe("missing");

    const accepted = explicarMatch(baseDemand, baseOffer);
    expect(accepted.score).toBeGreaterThanOrEqual(80);
    expect(accepted.positives.some(p => p.includes("No primer piso"))).toBe(true);
    const floorRow = scoreRows(baseDemand, baseOffer).rows.find(r => r.label === "Piso / Nivel");
    expect(floorRow?.reqVal).toBe("No primer piso (≥ Piso 2)");
    expect(floorRow?.status).toBe("exact");
  });

  it("5. parseAdminFee no cruza saltos de línea, limpia U+2060 y desglosa arriendo con administración incluida", () => {
    // Bug real #M16462: antes devolvía 875_000_000
    expect(parseAdminFee(baseOffer.rawText)).toEqual({
      fee: 580_000,
      isIncluded: false,
      requiresInquiry: false,
    });
    const adminRow = scoreRows(baseDemand, baseOffer).rows.find(r => r.label === "Valor admin");
    expect(adminRow?.propVal).toBe("$580.000 / mes");

    // Limpieza de caracteres invisibles U+2060 de WhatsApp
    expect(stripInvisibleWhatsAppChars("$6.400.000.\u2060000")).toBe("$6.400.000.000");
    expect(readPublishedMatchPrice("Precio de venta: $6.400.000.\u2060000", "sale")).toBe(6_400_000_000);

    // Desglose arriendo con administración incluida + valor mensual explícito
    const breakdown = formatRentAdminBreakdown({
      canon: 7_000_000,
      adminFee: 1_300_000,
      isIncluded: true,
    });
    expect(breakdown.totalRent).toBe(7_000_000);
    expect(breakdown.netCanon).toBe(5_700_000);
    expect(breakdown.rentOfferedLabel).toBe("$7.000.000 total (canon $5.700.000 + admin $1.300.000 incluida)");
    expect(breakdown.adminOfferedLabel).toBe("$1.300.000 / mes (incluida en el canon)");

    const rentDemand = {
      ...baseDemand,
      tipoNegocioDeseado: "arriendo",
      presupuestoMax: 7_000_000,
      rawText: "Busco apartamento en arriendo en Bella Suiza Bogotá. Presupuesto máximo: $7.000.000 con administración incluida. 3 habitaciones. 2 baños. 2 parqueaderos. Balcón. No primer piso.",
    };
    const rentOffer = {
      ...baseOffer,
      transactionType: "arriendo",
      price: 0,
      rentPrice: 7_000_000,
      adminFee: 1_300_000,
      rawText: [
        "Arriendo apartamento en Bella Suiza Bogotá.",
        "Canon $7.000.000 (administración incluida)",
        "Administración: $1.300.000",
        "126 m2 · Piso 5 · 3 habitaciones · 2 baños · 2 garajes · Balcón",
      ].join("\n"),
    };
    const rentRes = explicarMatch(rentDemand, rentOffer);
    expect(rentRes.score).toBeGreaterThanOrEqual(80);
    expect(rentRes.positives.some(p => p.includes("$5.700.000") && p.includes("$1.300.000"))).toBe(true);
    const rentRows = scoreRows(rentDemand, rentOffer).rows;
    expect(rentRows.find(r => r.label === "Precio de Arriendo / Canon")?.propVal).toBe("$7.000.000 total (canon $5.700.000 + admin $1.300.000 incluida)");
    expect(rentRows.find(r => r.label === "Valor admin")?.propVal).toBe("$1.300.000 / mes (incluida en el canon)");
  });
});
