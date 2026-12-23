import { describe, expect, it } from "vitest";
import { extractFallbackDataFromText } from "../_core/jania/parsers";
import { scoreRows } from "../../client/src/components/admin/AdminMatches";
import { explicarMatch } from "../_core/matching";
import { parseDemandText } from "../_core/demandParserService";
import { buildConsolidatedRequirementText, previewRequirementQuestion } from "../_core/jania/requirementDraftService";
import { getMatchAreaBounds, hasExplicitHalfBath, parseLabeledPropertyAreas, readGarageLayout, readPublishedMatchPrice } from "../../shared/colombianRealEstateParser";

const saleWithoutPrice = "Venta de apartamento en Madrid Cundinamarca. No permutas. 57 m². 3 alcobas, 1 baño terminado. Sorteo de parqueadero cada 6 meses. +57 315 880 20 59. Precio negociable.";
const officeDemand = "BUSCO EN ARRIENDO\nOficinas entre 80 y 150 metros\nPresupuesto 5 mm y 10 mm\nSector: NORTH POINT\nURGENTE PARA VER EL 28 de diciembre.";

describe("Evidencia comercial de una oferta o demanda", () => {
  it("conserva ambos límites de área y presupuesto del mensaje de oficina", () => {
    expect(extractFallbackDataFromText(officeDemand)).toMatchObject({
      propertyType: "office", transactionType: "arriendo", areaMin: 80, areaMax: 150,
      presupuestoMin: 5_000_000, presupuestoMax: 10_000_000,
    });
    expect(getMatchAreaBounds(officeDemand, 150)).toMatchObject({ min: 80, max: 150, isExplicitRange: true });
    expect(readPublishedMatchPrice(officeDemand, "budget")).toBe(10_000_000);
    expect(parseDemandText(officeDemand)).toMatchObject({ areaMin: 80, areaMax: 150, budgetMin: 5_000_000, budgetMax: 10_000_000 });
  });

  it("distingue un rango en pesos de una superficie y el área de terraza de la construida", () => {
    const text = "Busco oficina en arriendo. Terraza entre 20 y 30 m². Área construida entre 80 y 150 metros. Ppto: entre $5.000.000 y $10.000.000.";
    expect(getMatchAreaBounds(text, 150)).toMatchObject({ min: 80, max: 150, isExplicitRange: true });
    expect(readPublishedMatchPrice(text, "budget")).toBe(10_000_000);
    expect(readPublishedMatchPrice("Presupuesto por confirmar. Oficinas entre 80 y 150 metros.", "budget")).toBeUndefined();
  });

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
    price: "870000000", areaTotal: "94", bedrooms: 3, bathrooms: 3, garages: 1, antiguedadAnos: 10,
    idUsuarioWhatsapp: "573000000003", rawText: "Vendo apartamento en Cedritos Bogotá. Área 94 m². Precio $870.000.000. Tres habitaciones y tres baños. Parqueadero comunal.",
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


describe("Cotejo con el presupuesto, metraje y baños publicados", () => {
  it.each([[79, 9_500_000, false], [80, 9_500_000, true], [150, 10_000_000, true], [151, 9_500_000, false], [100, 10_000_001, false]])(
    "coteja %i metros por %i COP contra el rango original de oficina", (area, rent, allowed) => {
      const demand = {
        tipoInmuebleDeseado: "office", tipoNegocioDeseado: "arriendo", ciudadDeseada: "Bogotá", zonaDeseada: "North Point",
        areaMin: "150", presupuestoMax: "5000000", rawText: `${officeDemand}\nPresupuesto con administración incluida.`,
      };
      const property = {
        propertyType: "office", transactionType: "arriendo", city: "Bogotá", zone: "North Point",
        areaTotal: String(area), rentPrice: String(rent),
        rawText: `Arriendo oficina en North Point, Bogotá. Área ${area} m². Canon $${rent.toLocaleString("es-CO")} con administración incluida. Oficina disponible con dos baños, recepción y sala de reuniones.`,
      };
      const result = explicarMatch(demand, property);
      expect(result.score >= 80, result.blockers.join(" | ") || String(result.score)).toBe(allowed);
      const { rows } = scoreRows(demand, property);
      expect(rows.find(r => r.label === "Área Total")?.reqVal).toBe("80 – 150 m²");
      expect(rows.find(r => r.label === "Precio de Arriendo / Canon")).toMatchObject({
        reqVal: "$5.000.000 – $10.000.000", status: rent <= 10_000_000 ? "exact" : "missing",
      });
    },
  );

  const req = {
    id: 106, tipoInmuebleDeseado: "apartment", tipoNegocioDeseado: "venta",
    ciudadDeseada: "Bogotá", zonaDeseada: "Cedritos", presupuestoMax: "950000000", areaMin: "90",
    habitacionesMin: 3, banosMin: 2,
    rawText: "Busco apartamento en compra en Cedritos Bogotá. Presupuesto: $900.000.000. Área 100 m². 3 alcobas, 3 baños.",
  };
  const offer = (price: number, area: number, baths = 3) => ({
    id: 295, propertyType: "apartment", transactionType: "venta", city: "Bogotá", zone: "Cedritos",
    price: "880000000", areaTotal: "101", bedrooms: 3, bathrooms: 4,
    rawText: `Vendo apartamento en Cedritos Bogotá. VENTA $ ${price.toLocaleString("es-CO")}. Área construida: ${area} m². 3 alcobas, ${baths} baños.`,
  });
  const row = (demand: typeof req, property: ReturnType<typeof offer>, label: string) =>
    scoreRows(demand, property).rows.find(r => r.label === label);

  it.each([
    [809_999_999, false], [810_000_000, true], [900_000_000, true], [900_000_001, false],
  ])("verifica el precio publicado %i en ambos motores", (price, allowed) => {
    const property = offer(price, 100);
    const result = explicarMatch(req, property);
    expect(result.score >= 85, result.blockers.join(" | ") || String(result.score)).toBe(allowed);
    expect(row(req, property, "Precio de Venta")?.status).toBe(allowed ? "exact" : "missing");
  });

  it.each([[99.99, false], [100, true], [130, true], [130.01, false]])(
    "verifica el área publicada %d en ambos motores", (area, allowed) => {
      const property = offer(880_000_000, area);
      const result = explicarMatch(req, property);
      expect(result.score >= 85, result.blockers.join(" | ") || String(result.score)).toBe(allowed);
      expect(row(req, property, "Área Total")?.status).toBe(allowed ? "exact" : "missing");
    }
  );

  it.each([[2, "missing"], [3, "exact"], [4, "plus"]] as const)(
    "exige el mínimo de baños publicado, con %d ofrecidos", (count, status) => {
      const property = offer(880_000_000, 100, count);
      const result = explicarMatch(req, property);
      expect(result.score >= 85, result.blockers.join(" | ") || String(result.score)).toBe(status !== "missing");
      expect(row(req, property, "Baños")?.status).toBe(status);
    }
  );

  it("acepta un rango de metraje explícito y rechaza valores superiores", () => {
    const demand = { ...req, rawText: req.rawText.replace("Área 100 m²", "Área de 100 a 120 m²") };
    expect(explicarMatch(demand, offer(880_000_000, 120)).score).toBeGreaterThanOrEqual(85);
    expect(explicarMatch(demand, offer(880_000_000, 120.01)).score).toBe(0);
    expect(row(demand, offer(880_000_000, 120), "Área Total")?.reqVal).toBe("100 – 120 m²");
  });

  it("revisa el canon total y bloquea por monto cuando la nueva administración rebasa el tope", () => {
    const rentReq = { ...req, tipoNegocioDeseado: "arriendo",
      rawText: "Busco apartamento en arriendo en Cedritos Bogotá. Presupuesto máximo: $4.000.000 con administración. Área 100 m². 3 alcobas, 3 baños." };
    const rental = { ...offer(880_000_000, 100), transactionType: "arriendo", rentPrice: "3000000", adminFee: "100000",
      rawText: "Arriendo apartamento en Cedritos Bogotá. Canon $3.800.000 + administración. Administración: $200.000. Área 100 m². 3 alcobas, 3 baños." };
    expect(explicarMatch(rentReq, rental).score).toBeGreaterThanOrEqual(85);
    expect(row(rentReq, rental, "Precio de Arriendo / Canon")?.status).toBe("exact");
    const aboveCap = { ...rental, rawText: rental.rawText.replace("200.000", "200.001") };
    expect(explicarMatch(rentReq, aboveCap).score).toBe(0);
    expect(row(rentReq, aboveCap, "Precio de Arriendo / Canon")?.status).toBe("missing");
    expect(row(rentReq, aboveCap, "Área Total")?.status).toBe("exact");
  });
});
