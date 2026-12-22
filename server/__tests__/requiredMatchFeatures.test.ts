import { describe, expect, it } from "vitest";
import { scoreRows, evaluateAdminMatchVisibility } from "../../client/src/components/admin/AdminMatches";
import { explicarMatch } from "../_core/matching";
import { checkRequiredFeatures } from "../../shared/matchRequiredFeatures";
import { checkFinancialSegmentCoherence } from "../../shared/colombianRealEstateParser";

const demand = {
  tipoInmuebleDeseado: "apartment", tipoNegocioDeseado: "venta",
  ciudadDeseada: "Bogotá", zonaDeseada: "Cedritos", addressNeighborhood: "Cedritos",
  presupuestoMax: 900_000_000, areaMin: 100, habitacionesMin: 3, banosMin: 3,
  rawText: "Busco apartamento para compra en Cedritos Bogotá. Presupuesto $900 millones. Área 100 m². 3 alcobas, 3 baños.",
};
const offer = {
  propertyType: "apartment", transactionType: "venta", city: "Bogotá", zone: "Cedritos", addressNeighborhood: "Cedritos",
  price: 880_000_000, areaTotal: 104, bedrooms: 3, bathrooms: 3, garages: 2,
  rawText: "Vendo apartamento en Cedritos Bogotá. Precio $880 millones. Área 104 m². 3 alcobas, 3 baños, 2 garajes.",
};

describe("Condiciones indispensables de Eduardo en el motor y en la Mesa", () => {
  it.each([[79.99, false], [80, true], [84.99, true], [100, true]])(
    "muestra una ficha que cumple las reglas con %s de afinidad",
    (score, visible) => {
      expect(evaluateAdminMatchVisibility(score, scoreRows(demand, offer)).visible).toBe(visible);
    },
  );

  it("usa el piso financiero del 95 % y respeta el tope, dentro del rango de afinidad de la Mesa", () => {
    const budgetMax = 900_000_000;
    for (const [offeredPrice, passes] of [[854_999_999, false], [855_000_000, true], [900_000_000, true], [900_000_001, false]] as const) {
      expect(checkFinancialSegmentCoherence({ budgetMax, offeredPrice }).isCompatible).toBe(passes);
    }
  });

  it.each(["tercer piso en adelante", "piso 3 en adelante", "mínimo piso 3"])(
    "exige %s tanto en el motor como en la Mesa",
    floorRequirement => {
      const req = { ...demand, rawText: `${demand.rawText} ${floorRequirement}.` };
      const tooLow = { ...offer, rawText: `${offer.rawText} Piso 2.`, floorDetail: "Piso 2" };
      const suitable = { ...offer, rawText: `${offer.rawText} Cuarto piso.`, floorDetail: "Piso 4" };
      expect(explicarMatch(req, tooLow).score).toBe(0);
      const rejected = scoreRows(req, tooLow);
      expect(rejected.rows.find(row => row.label === "Piso / Nivel")?.status).toBe("missing");
      expect(evaluateAdminMatchVisibility(94.99, rejected).visible).toBe(false);
      const accepted = explicarMatch(req, suitable);
      expect(accepted.score).toBeGreaterThanOrEqual(80);
      expect(evaluateAdminMatchVisibility(accepted.score, scoreRows(req, suitable)).visible).toBe(true);
    },
  );

  it.each([
    ["Club House", "Debe estar en conjunto con Club House.", "Piscina y gimnasio.", "Conjunto Club House."],
    ["Espacio Exterior (Balcón / Terraza)", "Con terraza privada.", "Terraza comunal de 25 m².", "Terraza privada de 25 m²."],
    ["Espacio Exterior (Balcón / Terraza)", "Con terraza privada.", "Terraza de 25 m².", "Terraza de uso exclusivo de 25 m²."],
    ["Espacio Exterior (Balcón / Terraza)", "Balcones en cada habitación y zona social.", "Tiene balcón.", "Balcones en cada habitación y balcón en la zona social."],
    ["Espacio Exterior (Balcón / Terraza)", "Balcones en cada habitación y zona social.", "Balcones en cada habitación. Zona social independiente.", "Balcón en cada habitación y en la zona social."],
    ["Espacio Exterior (Balcón / Terraza)", "Necesita 2 balcones.", "Tiene balcón.", "Tiene dos balcones."],
    ["Espacio Exterior (Balcón / Terraza)", "Terraza privada de al menos 25 m².", "Terraza privada.", "Terraza privada de 27 m²."],
    ["Cuarto de Servicio (CBS)", "Con cuarto y baño de servicio (CBS).", "Cuarto de servicio. Alcoba principal con baño.", "Cuarto de servicio con su baño."],
    ["Cuarto de Servicio (CBS)", "Con CBS.", "Solo baño de servicio.", "Cuenta con CBS."],
    ["Cuarto de Servicio (CBS)", "Con CBS.", "Cuarto de servicio y baño social.", "Cuarto y baño de servicio."],
    ["Cuarto de Servicio (CBS)", "Con CBS.", "CBS sin baño.", "Con cuarto y baño de servicio."],
    ["Estrato", "Estrato 5 o 6.", "Estrato 4.", "Estrato 6."],
    ["Ascensor", "Ascensor indispensable.", "Acceso por escaleras.", "Tiene ascensor."],
  ])("bloquea %s cuando la oferta no acredita lo exigido", (label, wanted, failing, eligible) => {
    const req = { ...demand, rawText: demand.rawText + " " + wanted };
    const prop = { ...offer, rawText: offer.rawText + " " + failing };
    const result = explicarMatch(req, prop);
    expect(result.score, `Demanda: ${wanted}. Oferta: ${failing}`).toBe(0);
    expect(result.blockers.join(" ")).toContain(label === "Estrato" ? "Estrato" : label);
    const computed = scoreRows(req, prop);
    expect(computed.rows.find(row => row.label === label)?.status).toBe("missing");
    expect(evaluateAdminMatchVisibility(99, computed).visible).toBe(false);
    const compatibleOffer = { ...offer, rawText: offer.rawText + " " + eligible };
    const compatible = explicarMatch(req, compatibleOffer);
    expect(compatible.score, compatible.blockers.join(" ")).toBeGreaterThanOrEqual(85);
    expect(scoreRows(req, compatibleOffer).rows.find(row => row.label === label)?.status).toBe("exact");
  });

  it("acepta alternativas explícitas y mantiene las preferencias como tales", () => {
    expect(checkRequiredFeatures({ rawText: "Con balcón o terraza." }, { rawText: "Tiene balcón." })[0]?.matches).toBe(true);
    const req = { ...demand, rawText: demand.rawText + " Deseable: terraza privada. Ojalá Club House." };
    expect(explicarMatch(req, offer).score).toBeGreaterThanOrEqual(85);
    expect(checkRequiredFeatures(req, offer)).toEqual([]);
  });

  it("bloquea habitaciones distintas y estrato sin publicar cuando la demanda lo fija", () => {
    const different = { ...offer, rawText: offer.rawText.replace("3 alcobas", "4 alcobas") };
    expect(explicarMatch(demand, different).score).toBe(0);
    expect(scoreRows(demand, different).rows.find(row => row.label === "Habitaciones")?.status).toBe("missing");
    const withStratum = { ...demand, rawText: demand.rawText + " Estrato 5." };
    expect(explicarMatch(withStratum, offer).reviewQuestion?.question).toContain("estrato");
    expect(evaluateAdminMatchVisibility(99, scoreRows(withStratum, offer)).visible).toBe(false);
  });
});
