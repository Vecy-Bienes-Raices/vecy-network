import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  matchesAdminMatchCodeSearch,
  scoreRows,
} from "../../client/src/components/admin/AdminMatches";

const diegoCabreraProp = {
  id: 6084,
  name: "Inmueble en Bogotá, D.C.",
  propertyType: "apartment",
  transactionType: "venta_o_arriendo",
  city: "Bogotá, D.C.",
  addressCity: "Bogotá, D.C.",
  addressLocality: "Chapinero",
  zone: "La Cabrera",
  addressNeighborhood: "La Cabrera",
  price: "0",
  rentPrice: "13450000",
  adminFee: "2550000",
  areaTotal: "270",
  bedrooms: 3,
  bathrooms: 3,
  garages: 3,
  rawText:
    "3- Ofrezco *ARRIENDO* Apartamento *CABRERA*: - *Precio: $16.000.000= + Administración $2.550.000=* - 270 M2 - Piso 7 Exterior Esquinero - Estudio - 3 Alcobas - 3 baños - 3 Garajes",
};

describe("v34.84: Paridad Mesa de Coincidencias ↔ WhatsApp (Arriendos, 50/50, Chicó y buscador #M...)", () => {
  it("1. Caso real #M16454: NO confunde comisión '*50/50 - MACLAG*' en arriendo con Venta 50% / Permuta 50%", () => {
    const req16454 = {
      id: 2035,
      name: "Requerimiento Arriendo Calles 76 a 92 Cra 7 a 13",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      ciudadDeseada: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Chapinero",
      zonaDeseada: "La Cabrera",
      addressNeighborhood: "La Cabrera",
      presupuestoMax: "16000000",
      areaMin: "260",
      habitacionesMin: 3,
      rawText:
        "*REQUERIMIENTO ARRIENDO*\n*Solo aqui:* Calles 76 a 92 Carreras 7 a 13\nAprox. 260 mt2\n3 alcobas\n*50/50 - MACLAG*\n$16 millones\nAdministración incluida",
    };

    const res = scoreRows(req16454, diegoCabreraProp);
    const negRow = res.rows.find((r) => r.label === "Tipo de Negocio");
    expect(negRow?.reqVal).toBe("Arriendo");
    expect(negRow?.reqVal).not.toContain("Permuta");
    expect(res.autoScore).toBeGreaterThanOrEqual(85);

    // Una permuta real con 50/50 SÍ debe seguir detectándose como permuta
    const reqPermutaReal = {
      ...req16454,
      id: 2999,
      tipoNegocioDeseado: "venta_permuta",
      rawText: "Permuto apartamento en La Cabrera 220 m2 3 alcobas 50/50",
    };
    const resPermuta = scoreRows(reqPermutaReal, diegoCabreraProp);
    const negPermutaRow = resPermuta.rows.find((r) => r.label === "Tipo de Negocio");
    expect(negPermutaRow?.reqVal).toContain("Permuta");
  });

  it("2. Caso real #M16453: suma canon + administración ($13.45M + $2.55M = $16M) frente a presupuesto con admin y bloquea si excede el tope", () => {
    const req16453 = {
      id: 4293,
      name: "Requerimiento en Bogotá, D.C.",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      ciudadDeseada: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Chapinero",
      zonaDeseada: "La Cabrera",
      addressNeighborhood: "La Cabrera",
      presupuestoMax: "16000000",
      habitacionesMin: 3,
      rawText:
        "Busco en ARRIENDO apartamento\nLa Cabrera, Nogal, Chicó Reservado.\n3 habitaciones\nPresupuesto 16 millones con admin",
    };

    const res = scoreRows(req16453, diegoCabreraProp);
    const rentRow = res.rows.find((r) => r.label === "Precio de Arriendo / Canon");
    const areaRow = res.rows.find((r) => r.label === "Área Total");
    const adminRow = res.rows.find((r) => r.label === "Valor admin");

    expect(rentRow?.status).toBe("exact");
    expect(rentRow?.propVal).not.toContain("Inferior al piso financiero");
    expect(areaRow?.status).not.toBe("missing");
    expect(areaRow?.propVal).not.toContain("Área reducida");
    expect(adminRow?.status).toBe("exact");
    expect(res.autoScore).toBeGreaterThanOrEqual(85);

    // Si canon + administración excede el presupuesto ($16.01M vs $16M), SÍ debe bloquear
    const propOverBudget = {
      ...diegoCabreraProp,
      id: 6085,
      rentPrice: "13450000",
      adminFee: "2560000",
      rawText: diegoCabreraProp.rawText.replace("2.550.000", "2.560.000"),
    };
    const resOver = scoreRows(req16453, propOverBudget);
    const rentOverRow = resOver.rows.find((r) => r.label === "Precio de Arriendo / Canon");
    const adminOverRow = resOver.rows.find((r) => r.label === "Valor admin");
    expect(rentOverRow?.status).toBe("missing");
    expect(adminOverRow?.status).toBe("missing");
    expect(resOver.autoScore).toBe(0);
  });

  it("3. Caso real #M16455: reconoce arriendo cuando hay presupuesto mensual con 'incluida admón' aunque BD haya heredado 'venta'", () => {
    const req16455 = {
      id: 3662,
      name: "Requerimiento en Bogotá, D.C.",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Chapinero",
      zonaDeseada: "La Cabrera",
      addressNeighborhood: "La Cabrera",
      presupuestoMax: "16000000",
      areaMin: "260",
      habitacionesMin: 3,
      rawText:
        "Busco apartamento en La Cabrera o Rosales, 3 alcobas, estudio, 260mts mínimo, Presupuesto máximo 16Millones incluida admón",
    };

    const res = scoreRows(req16455, diegoCabreraProp);
    const negRow = res.rows.find((r) => r.label === "Tipo de Negocio");
    expect(negRow?.reqVal).toBe("Arriendo");
    expect(negRow?.status).toBe("exact");
    expect(res.autoScore).toBeGreaterThanOrEqual(85);
  });

  it("4. Permite barrio padre 'Chicó' contra sub-sector 'Chicó Norte', conservando bloqueos doctrinales ('Chicó Navarra' y sub-calificadores opuestos)", () => {
    const baseSaleProp = {
      id: 2790,
      name: "Apartamento Chicó Norte",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Chapinero",
      zone: "Chicó Norte",
      addressNeighborhood: "Chicó Norte",
      price: "1500000000",
      areaTotal: "167",
      bedrooms: 2,
      bathrooms: 3,
      garages: 2,
      rawText: "Vendo apartamento en Chicó Norte 167 m2 2 alcobas $1.500.000.000",
    };

    const reqChicoPadre = {
      id: 4759,
      name: "Busco apto Chicó",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Chapinero",
      zonaDeseada: "Chicó",
      addressNeighborhood: "Chicó",
      presupuestoMax: "1500000000",
      habitacionesMin: 2,
      rawText: "Busco apartamento en venta en Chicó de 2 alcobas hasta $1.500 millones",
    };

    // Chicó (padre) vs Chicó Norte -> coincide
    const resPadre = scoreRows(reqChicoPadre, baseSaleProp);
    const barrioPadreRow = resPadre.rows.find((r) => r.label === "Barrio / Vereda / Caserío");
    expect(barrioPadreRow?.status).toBe("exact");
    expect(resPadre.autoScore).toBeGreaterThanOrEqual(85);

    // Chicó (Chapinero) vs Chicó Navarra (Usaquén) -> sigue bloqueado 0%
    const propNavarra = {
      ...baseSaleProp,
      id: 2791,
      zone: "Chicó Navarra",
      addressNeighborhood: "Chicó Navarra",
      addressLocality: "Usaquén",
      rawText: "Vendo apartamento en Chicó Navarra 167 m2 2 alcobas $1.500.000.000",
    };
    expect(scoreRows(reqChicoPadre, propNavarra).autoScore).toBe(0);

    // Chicó Reservado vs Chicó Norte (dos sub-calificadores distintos) -> sigue bloqueado 0%
    const reqReservado = {
      ...reqChicoPadre,
      id: 4760,
      zonaDeseada: "Chicó Reservado",
      addressNeighborhood: "Chicó Reservado",
      rawText: "Busco apartamento en venta en Chicó Reservado de 2 alcobas hasta $1.500 millones",
    };
    expect(scoreRows(reqReservado, baseSaleProp).autoScore).toBe(0);
  });

  it("5. Buscador de Mesa de Coincidencias reconoce '#M16454', 'M16454' y '#m16453' sin ocultarlos por pestaña activa", () => {
    expect(matchesAdminMatchCodeSearch("#M16454", 16454)).toEqual({ isExactCodeQuery: true, matches: true });
    expect(matchesAdminMatchCodeSearch("M16454", 16454)).toEqual({ isExactCodeQuery: true, matches: true });
    expect(matchesAdminMatchCodeSearch(" #m 16453 ", 16453)).toEqual({ isExactCodeQuery: true, matches: true });
    expect(matchesAdminMatchCodeSearch("#M16454", 16455)).toEqual({ isExactCodeQuery: true, matches: false });
    expect(matchesAdminMatchCodeSearch("Cabrera", 16454)).toEqual({ isExactCodeQuery: false, matches: false });

    const uiSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/admin/AdminMatches.tsx"),
      "utf-8",
    );
    expect(uiSrc).toContain("const matchIdStr = `#m${match.id} m${match.id} #${match.id} ${match.id}`;");
    expect(uiSrc).toContain("if (codeQuery.isExactCodeQuery) {");
  });
});
