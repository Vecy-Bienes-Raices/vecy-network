import { describe, expect, it } from "vitest";
import { extractFallbackDataFromText } from "../_core/jania/parsers";
import { explicarMatch } from "../_core/matching";
import { buildConsolidatedRequirementText, previewRequirementQuestion } from "../_core/jania/requirementDraftService";
import { hasExplicitHalfBath, parseLabeledPropertyAreas, readGarageLayout } from "../../shared/colombianRealEstateParser";

const saleWithoutPrice = "Venta de apartamento en Madrid Cundinamarca. No permutas. 57 m². 3 alcobas, 1 baño terminado. Sorteo de parqueadero cada 6 meses. +57 315 880 20 59. Precio negociable.";

describe("Evidencia comercial de una oferta o demanda", () => {
  it("conserva una venta sin precio ni garaje garantizado cuando el anuncio pone el contacto bajo la etiqueta de precio", () => {
    expect(extractFallbackDataFromText(saleWithoutPrice)).toMatchObject({
      transactionType: "venta",
      price: 0,
      bathrooms: 1,
      garages: 0,
    });
  });

  it("separa construido y terreno y no convierte la rentabilidad anunciada en precio", () => {
    const text = "Casa rentando en Bogotá, El Luján. TERRENO: 143 m² CONSTRUIDO: 400 m². Incorpora dos garajes. Rentabilidad: $6M/mes. Valor de venta: $1.030.000.000.";
    expect(parseLabeledPropertyAreas(text).areaTotal).toBe(400);
    expect(extractFallbackDataFromText(text)).toMatchObject({ transactionType: "venta", price: 1_030_000_000, areaTotal: 400, rentPrice: null });
  });

  it("usa el tipo y estrato publicados en la ficha y conserva el medio baño como dato aparte", () => {
    const text = "Contacte al asesor: Ejemplo Finca Raíz. Venta Apartamento en Rosales. Tipo de inmueble: Apartamento. Área construida: 186 m². Estrato: 6. Baños: 3. Baño medio: Sí. Zona de lavandería independiente.";
    expect(extractFallbackDataFromText(text)).toMatchObject({ propertyType: "apartment", stratum: 6, bathrooms: 3, garageType: null });
    expect(hasExplicitHalfBath(text)).toBe(true);
    expect(readGarageLayout("dos garajes independientes")).toBe("independiente");
    expect(extractFallbackDataFromText("Apartamento en Tocancipá. Parqueadero comunal.")).toMatchObject({ garages: 0 });
  });

  it("reconoce tres baños privados solicitados y acepta el metraje explícitamente flexible en la entrevista", () => {
    const request = "Busco apartamento para compra en Bogotá, Cedritos. Presupuesto $900 millones. Tres habitaciones cada una con baño. Área flexible.";
    expect(extractFallbackDataFromText(request).bathrooms).toBe(3);
    expect(previewRequirementQuestion(request)).toBeUndefined();
    expect(buildConsolidatedRequirementText({ active: true, areaFlexible: true, rawChunks: [], updatedAt: "" })).toContain("Área flexible");
  });
});

describe("Compatibilidad con condiciones indispensables", () => {
  const demand = {
    city: "Bogotá", zonaDeseada: "Cedritos", propertyType: "apartment", transactionType: "venta",
    presupuestoMax: "900000000", areaMin: "90", habitacionesMin: 3, banosMin: 3,
    idUsuarioWhatsapp: "573000000002", rawText: "Busco apartamento en venta en Cedritos Bogotá hasta $900.000.000. Mínimo 90 m². Tres habitaciones, tres baños.",
  };
  const offer = {
    city: "Bogotá", zone: "Cedritos", propertyType: "apartment", transactionType: "venta",
    price: "870000000", areaTotal: "105", bedrooms: 3, bathrooms: 3, garages: 1, antiguedadAnos: 10,
    idUsuarioWhatsapp: "573000000003", rawText: "Vendo apartamento en Cedritos Bogotá. Área 105 m². Precio $870.000.000. Tres habitaciones y tres baños. Parqueadero comunal.",
  };

  it("bloquea un MATCH que necesita parqueadero cuando sólo se conoce el régimen comunal y señala lo que falta", () => {
    const result = explicarMatch({ ...demand, parqueaderosMin: 1 }, offer);
    expect(result.score).toBe(0);
    expect(result.reviewQuestion).toMatchObject({ side: "offer", question: expect.stringContaining("exclusiva") });
  });

  it("distingue los baños privados del total de baños", () => {
    const result = explicarMatch({ ...demand, rawText: demand.rawText + " Cada habitación con baño." }, offer);
    expect(result.score).toBe(0);
    expect(result.reviewQuestion?.question).toContain("baño privado");
  });

  it("descarta un apartamento usado cuando el cliente exige estrenar", () => {
    const result = explicarMatch({ ...demand, rawText: demand.rawText + " Debe ser para estrenar." }, offer);
    expect(result.score).toBe(0);
    expect(result.blockers.join(" ")).toContain("exige estrenar");
  });

  it("pide evidencia de primer uso cuando el anuncio sólo menciona un nuevo precio", () => {
    const result = explicarMatch({ ...demand, rawText: demand.rawText + " Debe ser para estrenar." }, {
      ...offer, antiguedadAnos: 0, rawText: offer.rawText + " Nuevo precio de oferta.",
    });
    expect(result.score).toBe(0);
    expect(result.reviewQuestion?.question).toContain("ya ha sido ocupado");
  });

  it("respeta el área flexible y sólo pregunta cuando el cliente no se pronunció", () => {
    const withoutArea = {
      ...demand, areaMin: undefined, rawText: demand.rawText.replace("Mínimo 90 m². ", ""),
    };
    const pending = explicarMatch(withoutArea, offer);
    const flexible = explicarMatch({ ...withoutArea, rawText: withoutArea.rawText + " Área flexible." }, offer);
    expect(pending.reviewQuestion).toMatchObject({ side: "demand", question: expect.stringContaining("metraje") });
    expect(flexible.reviewQuestion).toBeUndefined();
    expect(flexible.missingFields).not.toContain("Área Total (Demanda)");
    expect(flexible.score).toBeGreaterThan(pending.score);
  });
});
