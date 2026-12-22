import { describe, expect, it } from "vitest";
import {
  DICCIONARIO_BOGOTA,
  MAPA_BARRIOS,
  deducirGeografiaTripartita,
  deducirLocalidadesDesdeTexto,
  parseLocalitiesList,
} from "../_core/geography";
import { explicarMatch } from "../_core/matching";
import { extractBuildingOrComplex } from "../../shared/colombianRealEstateParser";
import {
  scoreRows,
  evaluateAdminMatchVisibility,
} from "../../client/src/components/admin/AdminMatches";

describe("v34.93 — Multi-localidad (Suba / Usaquén) y Guillotina Estricta de los Primeros 6 Campos", () => {
  it("1. Clasifica Mazurén, Colina Campestre y Gratamira en Suba (no Usaquén) y deduce múltiples localidades en orden de aparición", () => {
    expect(DICCIONARIO_BOGOTA.usaquen.barrios).not.toContain("Colina Campestre");
    expect(DICCIONARIO_BOGOTA.usaquen.barrios).not.toContain("Mazurén");
    expect(DICCIONARIO_BOGOTA.suba.barrios).toContain("Colina Campestre");
    expect(DICCIONARIO_BOGOTA.suba.barrios).toContain("Mazurén");

    expect(MAPA_BARRIOS["colina campestre"]?.localidad).toBe("Suba");
    expect(MAPA_BARRIOS["mazuren"]?.localidad).toBe("Suba");
    expect(MAPA_BARRIOS["cedritos"]?.localidad).toBe("Usaquén");

    const geoColina = deducirGeografiaTripartita("Colina Campestre", "Bogotá", null, "Apartamento en venta en Colina Campestre");
    expect(geoColina.locality).toBe("Suba");

    const geoMulti = deducirGeografiaTripartita(
      "Colina Campestre",
      "Bogotá",
      null,
      "REQUERIMIENTO COMPRA Apartamento 3 habitaciones mínimo 100mts. Ubicación: Mazuren, colina, cedritos. Presupuesto $900.000.000"
    );
    expect(geoMulti.localities).toEqual(["Suba", "Usaquén"]);

    expect(deducirLocalidadesDesdeTexto("", "Ubicación: Mazuren, colina, cedritos.")).toEqual([
      "Suba",
      "Usaquén",
    ]);
    expect(parseLocalitiesList("Suba / Usaquén")).toEqual(["Suba", "Usaquén"]);
  });

  it("2. Geografía de #M16488 con oferta dentro de presupuesto y metraje: demanda en 'Mazuren, colina, cedritos' vs oferta en Colina (Suba) muestra 'Suba / Usaquén' y 'Coincide' en verde", () => {
    const req16488 = {
      id: 4952,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Colina Campestre",
      addressNeighborhood: "Colina Campestre",
      addressLocality: "Usaquén", // Valor legado erróneo en BD antes de v34.93
      addressCity: "Bogotá, D.C.",
      presupuestoMax: 900_000_000,
      areaMin: 100,
      habitacionesMin: 3,
      brokerName: "Kelly Carvajal - K y C Realtors",
      brokerPhone: "+573007893711",
      rawText: [
        "REQUERIMIENTO COMPRA Apartamento",
        "3 habitaciones",
        "Mínimo 100mts",
        "EXTERIOR",
        "MODERNO",
        "Ubicación",
        "Mazuren, colina, cedritos.",
        "PRESUPUESTO: $900.000.000",
      ].join("\n"),
    };

    const propColina = {
      id: 5353,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      zone: "Colina",
      addressNeighborhood: "",
      addressLocality: "",
      price: 880_000_000,
      adminFee: 670_000,
      areaTotal: 104,
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      garageType: "independiente",
      brokerName: "ELYS REAL ESTATE",
      brokerPhone: "+573013774318",
      rawText: [
        "Colina Xiomara",
        "OFREZCO VENTA APARTAMENTO MODERNO CONJUNTO CLUB HOUSE",
        "104 METROS",
        "3 HABITACIONES",
        "3 BAÑOS",
        "SALA Y COMEDOR CON BALCÓN",
        "1 ESTUDIO",
        "2 GARAJES INDEPENDIENTES",
        "1 DEPÓSITO",
        "VENTA $ 880.000.000",
        "Administración $ 670.000",
      ].join("\n"),
    };

    // 2a. Frontend Mesa de Coincidencias
    const ui = scoreRows(req16488, propColina);
    const locRow = ui.rows.find(r => r.label === "Localidad / Comuna");
    expect(locRow?.propVal).toBe("Suba");
    expect(locRow?.reqVal).toBe("Suba / Usaquén");
    expect(locRow?.status).toBe("exact");

    const complexRow = ui.rows.find(r => r.label === "Condominio / Conjunto / Edificio");
    expect(complexRow?.status).toBe("plus");

    expect(ui.autoScore).toBeGreaterThanOrEqual(85);
    const vis = evaluateAdminMatchVisibility(88.75, ui);
    expect(vis.visible).toBe(true);
    expect(vis.effectiveScore).toBe(88.75);

    // 2b. También coincide si la oferta está en Cedritos (Usaquén)
    const propCedritos = {
      ...propColina,
      id: 7319,
      zone: "Cedritos",
      addressNeighborhood: "Cedritos",
      addressLocality: "Usaquén",
      rawText: propColina.rawText.replace("Colina Xiomara", "Cedritos"),
    };
    const uiCedritos = scoreRows(req16488, propCedritos);
    const locCedritos = uiCedritos.rows.find(r => r.label === "Localidad / Comuna");
    expect(locCedritos?.propVal).toBe("Usaquén");
    expect(locCedritos?.reqVal).toBe("Suba / Usaquén");
    expect(locCedritos?.status).toBe("exact");
    expect(evaluateAdminMatchVisibility(90, uiCedritos).visible).toBe(true);

    // 2c. Backend explicarMatch acepta Suba y Usaquén, pero bloquea Chapinero (0%)
    const backendColina = explicarMatch(req16488, propColina);
    expect(backendColina.score).toBeGreaterThanOrEqual(85);

    const propChapinero = {
      ...propColina,
      id: 9999,
      zone: "El Nogal",
      addressNeighborhood: "El Nogal",
      addressLocality: "Chapinero",
      rawText: propColina.rawText.replace("Colina Xiomara", "El Nogal"),
    };
    const backendChapinero = explicarMatch(req16488, propChapinero);
    expect(backendChapinero.score).toBe(0);
    expect(backendChapinero.blockers.some(b => /Localidad\/Comuna Incompatible/i.test(b))).toBe(true);
  });

  it("3. Guillotina estricta de los primeros 6 campos: jamás muestra en Mesa un match con rojo en los primeros 6 campos ni con edificio exigido sin acreditar", () => {
    const baseReq = {
      id: 7001,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      addressNeighborhood: "Cedritos",
      addressLocality: "Usaquén",
      addressCity: "Bogotá, D.C.",
      presupuestoMax: 700_000_000,
      areaMin: 90,
      habitacionesMin: 3,
      brokerName: "Asesor Comprador",
      brokerPhone: "+573001112233",
      rawText: "Busco apartamento en venta en Cedritos, 3 habitaciones, mínimo 90 m2, presupuesto $700.000.000",
    };

    const baseProp = {
      id: 8001,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      zone: "Cedritos",
      addressNeighborhood: "Cedritos",
      addressLocality: "Usaquén",
      price: 680_000_000,
      areaTotal: 94,
      bedrooms: 3,
      bathrooms: 2,
      garages: 2,
      brokerName: "Asesor Vendedor",
      brokerPhone: "+573114445566",
      rawText: "Vendo apartamento en Cedritos, 94 m2, 3 habitaciones, 2 baños, 2 garajes, valor $680.000.000",
    };

    // Caso A: Falla Tipo de Negocio (Arriendo vs Venta) -> bloqueado aunque BD trajera 88.75
    const uiBadBiz = scoreRows(baseReq, {
      ...baseProp,
      id: 8002,
      transactionType: "arriendo",
      price: 0,
      rentPrice: 4_500_000,
      rawText: "Arriendo apartamento en Cedritos, 94 m2, 3 habitaciones, canon $4.500.000",
    });
    expect(uiBadBiz.autoScore).toBe(0);
    expect(evaluateAdminMatchVisibility(88.75, uiBadBiz).visible).toBe(false);

    // Caso B: Falla Localidad / Comuna (Suba vs Usaquén cuando demanda solo pidió Cedritos) -> bloqueado
    const uiBadLoc = scoreRows(baseReq, {
      ...baseProp,
      id: 8003,
      zone: "Colina Campestre",
      addressNeighborhood: "Colina Campestre",
      addressLocality: "Suba",
      rawText: "Vendo apartamento en Colina Campestre, 94 m2, 3 habitaciones, $680.000.000",
    });
    expect(uiBadLoc.autoScore).toBe(0);
    expect(evaluateAdminMatchVisibility(90, uiBadLoc).visible).toBe(false);

    // Caso C: Campo 4 Condominio — si el demandante exige un edificio específico y la oferta no lo acredita -> Guillotina 0% en backend y Mesa
    const reqEdificio = {
      ...baseReq,
      id: 7002,
      rawText: "Busco apartamento en venta en Cedritos en el edificio Torres del Parque, 3 habitaciones, 90 m2, presupuesto $700.000.000",
    };
    const uiMissingComplex = scoreRows(reqEdificio, baseProp);
    expect(uiMissingComplex.autoScore).toBe(0);
    expect(evaluateAdminMatchVisibility(92, uiMissingComplex).visible).toBe(false);
    expect(explicarMatch(reqEdificio, baseProp).score).toBe(0);

    // Caso D: Campo 4 Condominio — si la oferta sí menciona un conjunto ("Plus ofertado") y la demanda NO lo exige -> PASA
    const propConConjunto = {
      ...baseProp,
      id: 8004,
      rawText: "Vendo apartamento en Cedritos en el conjunto Club House, 94 m2, 3 habitaciones, 2 baños, 2 garajes, $680.000.000",
    };
    const uiPlusComplex = scoreRows(baseReq, propConConjunto);
    expect(uiPlusComplex.rows.find(r => r.label === "Condominio / Conjunto / Edificio")?.status).toBe("plus");
    expect(uiPlusComplex.autoScore).toBeGreaterThanOrEqual(85);
    expect(evaluateAdminMatchVisibility(91.5, uiPlusComplex)).toEqual({
      visible: true,
      effectiveScore: 91.5,
      coreSixOk: true,
    });
  });

  it("4. extractBuildingOrComplex no genera falsos edificios en frases descriptivas ni listas de barrios", () => {
    expect(extractBuildingOrComplex("Buen edificio con buena seguridad en La Cabrera")).toBeNull();
    expect(extractBuildingOrComplex("Apartamento remodelado en edificio clásico de La Cabrera")).toBeNull();
    expect(extractBuildingOrComplex("Zonas: Cabrera, El Nogal, Rosales, El Refugio, Bosque de Pinos")).toBeNull();
    expect(extractBuildingOrComplex("Vendo casa en condominio El Refugio de La Calera")).toBe("El Refugio");
    expect(extractBuildingOrComplex("Busco apto en edificio Torres del Parque")).toBe("Torres del Parque");
  });
});
