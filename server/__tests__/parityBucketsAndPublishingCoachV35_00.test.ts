import { describe, expect, it } from "vitest";
import {
  isPhoneNumberLikePrice,
  readPublishedMatchPrice,
} from "../../shared/colombianRealEstateParser";
import { checkRequiredFeatures } from "../../shared/matchRequiredFeatures";
import { explicarMatch, isHollowListing } from "../_core/matching";
import {
  evaluateAdminMatchVisibility,
  resolveMatchBusinessBucket,
  scoreRows,
} from "../../client/src/components/admin/AdminMatches";
import {
  PUBLISHING_COACH_PRINCIPLES,
  buildFriendlyPublishingCoachReply,
} from "../_core/jania/listingPublishingGuide";
import { SEED_TEACHINGS } from "../_core/jania/founderKnowledgeService";

describe("v35.00.0 — Paridad exacta BD↔Pantalla, botones sin doble conteo y JanIA Maestra de Publicación", () => {
  it("1. Lee 'PV: $850 MM' en servidor y pantalla (caso #16500 Cedritos)", () => {
    const rawOffer =
      "Vendo Lindo Apartamento Esquinero\nCedritos\n105 m2, 3 habitaciones, 2.5 baños, 2 garajes independientes, estrato 4.\nPV: $850 MM\nAdmin: $805.000";
    expect(readPublishedMatchPrice(rawOffer, "sale")).toBe(850_000_000);

    const req = {
      id: 4952,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Colina Campestre",
      addressNeighborhood: "Mazuren, colina, cedritos",
      presupuestoMax: 900_000_000,
      areaMin: 100,
      habitacionesMin: 3,
      rawText:
        "REQUERIMIENTO *COMPRA*\nApartamento\n3 habitaciones\nMínimo 100mts\nUbicación\nMazuren, colina, cedritos.\n*PRESUPUESTO:*\n$900.000.000",
    };
    const prop = {
      id: 7400,
      propertyType: "building",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      addressNeighborhood: "Cedritos",
      price: 0,
      areaTotal: 105,
      bedrooms: 3,
      bathrooms: 2.5,
      garages: 2,
      adminFee: 805_000,
      rawText: rawOffer,
    };
    const res = explicarMatch(req, prop);
    expect(res.score).toBeGreaterThanOrEqual(85);
    const computed = scoreRows(req, prop);
    expect(computed.rows.find((r) => r.label === "Precio de Venta")?.propVal).toBe("$850.000.000");
    expect(evaluateAdminMatchVisibility(res.score, computed).visible).toBe(true);
  });

  it("2. Lee 'Presupuesto maaximo 10 con adm incluida' como $10.000.000 y bloquea arriendos de $16M+ y $23M+", () => {
    const reqRaw =
      "Busco apartamento en arriendo\nRosales, Cabrera, nogal\nPresupuesto maaximo 10 con adm incluida\n3hb\nminimo 170mts\nCBS";
    expect(readPublishedMatchPrice(reqRaw, "budget")).toBe(10_000_000);

    const req = {
      id: 4975,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Chicó Norte",
      presupuestoMax: null,
      areaMin: 170,
      habitacionesMin: 3,
      rawText: reqRaw,
    };
    const prop16M = {
      id: 6084,
      propertyType: "apartment",
      transactionType: "venta_o_arriendo",
      city: "Bogotá, D.C.",
      zone: "La Cabrera",
      price: 0,
      rentPrice: 13_450_000,
      adminFee: 2_550_000,
      areaTotal: 270,
      bedrooms: 3,
      bathrooms: 3,
      rawText:
        "Ofrezco *ARRIENDO* Apartamento *CABRERA*:\n- *Precio: $16.000.000= + Administración $2.550.000=*\n- 270 M2\n- 3 Alcobas\n- CBS",
    };
    expect(explicarMatch(req, prop16M).score).toBe(0);
    expect(scoreRows(req, prop16M).rows.find((r) => r.label === "Precio de Arriendo / Canon")?.status).toBe("missing");
  });

  it("3. Desambigua apartamentos guardados como 'land' y bloquea cruce contra lote comercial", () => {
    const reqLand = {
      id: 4944,
      tipoInmuebleDeseado: "land",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      rawText: "Busco lote comercial en Cedritos Bogotá con uso de suelo retail sobre vía principal con alto flujo peatonal y vehicular.",
    };
    const propMisclassifiedApt = {
      id: 6658,
      propertyType: "land",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      price: 428_000_000,
      areaTotal: 67,
      bedrooms: 3,
      bathrooms: 2,
      garages: 2,
      rawText: "SE VENDE APTO EN CEDRITOS 67.69MTS $ 428.000.000 3 HABITACIONES 2 baños 2 garajes estrato 4 piso 5 exterior",
    };
    expect(explicarMatch(reqLand, propMisclassifiedApt).score).toBe(0);
    expect(scoreRows(reqLand, propMisclassifiedApt).rows.find((r) => r.label === "Tipo de Inmueble")?.status).toBe("missing");
  });

  it("4. Descarta prefijos de celular truncados (315835000 desde '315 835 7229') como presupuesto", () => {
    const rawWithPhone = "Busco lote en Cedritos.\nWhatsApp: 315 835 7229\nPresupuesto sujeto a ubicación.";
    expect(isPhoneNumberLikePrice(315_835_000, rawWithPhone)).toBe(true);
    expect(isPhoneNumberLikePrice(315_835_000, "Presupuesto $315.835.000 en Cedritos")).toBe(false);
    expect(isPhoneNumberLikePrice(900_000_000, rawWithPhone)).toBe(false);
  });

  it("5. Terraza comunal NO satisface una demanda que exige 'TERRAZA SÍ O SÍ!'", () => {
    const checks = checkRequiredFeatures(
      { rawText: "Busco apto en Chicó. Mínimo 150 m2. *TERRAZA SÍ O SÍ!*" },
      { rawText: "Vendo apto 310 m2 en Chicó. Espectacular terraza comunal con BBQ." }
    );
    const outdoor = checks.find((c) => c.label.includes("Balcón / Terraza"));
    expect(outdoor?.matches).toBe(false);
  });

  it("6. resolveMatchBusinessBucket clasifica cada pareja en un único botón sin doble conteo", () => {
    const dualProp = { transactionType: "venta_o_arriendo", rawText: "Venta o arriendo apto en Chicó" };
    const buyReq = { tipoNegocioDeseado: "venta", rawText: "Busco para compra apartamento" };
    const rentReq = { tipoNegocioDeseado: "arriendo", rawText: "Busco apartamento en arriendo" };
    const permReq = { tipoNegocioDeseado: "permuta", rawText: "Busco permuta apartamento" };
    const mislabeledRentReq = {
      tipoNegocioDeseado: "venta",
      rawText: "Sectores Rosales. Presupuesto maaximo 10 con adm incluida. 3hb",
    };

    expect(resolveMatchBusinessBucket(dualProp, buyReq)).toBe("venta");
    expect(resolveMatchBusinessBucket(dualProp, rentReq)).toBe("arriendo");
    expect(resolveMatchBusinessBucket(dualProp, permReq)).toBe("permuta");
    expect(resolveMatchBusinessBucket(dualProp, mislabeledRentReq)).toBe("arriendo");
  });

  it("7. Guía pedagógica de JanIA y FOUNDER_KNOWLEDGE incluyen las 6 pautas claras de publicación", () => {
    expect(PUBLISHING_COACH_PRINCIPLES).toHaveLength(6);
    const reply = buildFriendlyPublishingCoachReply({ userName: "Eduardo", kind: "both" });
    expect(reply).toContain("Eduardo");
    expect(reply).toContain("Ganga");
    expect(reply).toContain("administración");
    expect(reply).toContain("No primer piso");
    expect(reply).toContain("WhatsApp:");
    expect(reply).toContain("te lo dejo listo");

    const seed = SEED_TEACHINGS.find((k) => k.id === "seed-pedagogia-publicacion-matches-v35-00");
    expect(seed?.active).toBe(true);
    expect(seed?.directive).toContain("6 hábitos");
  });

  it("8. v35.01.0: filtro anti-huecas estricto solo para matching (preserva ingesta y bloquea #16511)", () => {
    expect(isHollowListing("En Renta, magnifica casa en conjunto Cerrado").isHollow).toBe(false);
    const shortSubMsg = "Venta Lote con Casa en Cedritos\nAPTO PARA CONSTRUCCIÓN\n__is_sub_message__";
    expect(isHollowListing(shortSubMsg, null, null, { strictForMatching: true }).isHollow).toBe(true);

    const req = {
      id: 4944,
      tipoInmuebleDeseado: "land",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      rawText: "Busco lote comercial en Cedritos Bogotá con uso de suelo retail sobre vía principal con alto flujo peatonal y vehicular.",
    };
    const propCorrupt = {
      id: 4235,
      propertyType: "land",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "N/E",
      price: 490_000_000,
      areaTotal: 76,
      bathrooms: 2,
      rawText: shortSubMsg,
      description: "Venta Lote Campestre Pavas al Amanecer - Envigado. Área: 2.688 m2. Valor venta: $490 millones.",
    };
    expect(explicarMatch(req, propCorrupt).score).toBe(0);
  });
});
