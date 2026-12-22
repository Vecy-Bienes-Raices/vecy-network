import { describe, expect, it } from "vitest";
import { catalogPropertyTypes, commercialParkingScope, detectParkingListingType, getPropertyCategoryGroup, LAND_CATALOG_FILTER, PARKING_PROPERTY_LABEL } from "../../shared/colombiaCatalog";
import { parseColombianCurrency } from "../../shared/colombianRealEstateParser";
import { buildCardSummaryMetrics, resolveFichaCategory } from "../../shared/propertyFichaTemplates";
import { extractFallbackDataFromText } from "../_core/jania/parsers";
import { explicarMatch } from "../_core/matching";
import { normalizeImportedPropertyType } from "../_core/urlImportService";
import { parsePropertyDeterministically } from "../routers/properties";

describe("Parqueaderos independientes en Ofertas y Demandas", () => {
  const sale = "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $43.000.000. Área construida 15 m².";
  const search = "Busco un parqueadero para compra en Cedritos, Bogotá. Presupuesto máximo $45.000.000. Mínimo 15 m².";
  const home = "Vendo apartamento en Cedritos, Bogotá.\nGaraje cubierto y depósito. Precio $450.000.000.";

  it("agrupa parqueaderos bajo lotes y permite filtrar cada tipo por separado", () => {
    expect(catalogPropertyTypes(LAND_CATALOG_FILTER)).toEqual(["land", "parking", "commercial_parking"]);
    expect(catalogPropertyTypes("land")).toEqual(["land"]);
    expect(catalogPropertyTypes("parking")).toEqual(["parking"]);
    expect(getPropertyCategoryGroup("parking")).toBe("land");
  });

  it("interpreta garaje y parqueadero como el mismo tipo cuando se negocian por separado", () => {
    expect(extractFallbackDataFromText(sale).propertyType).toBe("parking");
    expect(extractFallbackDataFromText(search)).toMatchObject({ tipoInmuebleDeseado: "parking", presupuestoMax: 45_000_000 });
    expect(parsePropertyDeterministically(sale)).toMatchObject({ propertyType: "parking", propertyTypeExact: PARKING_PROPERTY_LABEL });
    expect(normalizeImportedPropertyType("Estacionamiento").propertyType).toBe("parking");
    expect(normalizeImportedPropertyType(undefined, "Venta de parqueadero en edificio de oficinas").propertyType).toBe("parking");
  });

  it("conserva el garaje incluido en una vivienda como característica", () => {
    expect(extractFallbackDataFromText(home).propertyType).toBe("apartment");
    expect(parsePropertyDeterministically(home).propertyType).toBe("apartment");
    expect(normalizeImportedPropertyType("Apartamento", home).propertyType).toBe("apartment");
    expect(detectParkingListingType("Vendo casa cerca de un parqueadero comercial.")).toBeUndefined();
  });

  it("detecta un estacionamiento comercial por su actividad y distingue un terreno por adecuar", () => {
    const operating = "Vendo terreno adaptado como parqueadero para tractocamiones y buses. Solo el predio. Capacidad para 28 vehículos. Ingresos mensuales: $18.000.000. Precio de venta: $920.000.000.";
    expect(getPropertyCategoryGroup("commercial_parking")).toBe("commercial_warehouse");
    expect(extractFallbackDataFromText(operating)).toMatchObject({ propertyType: "commercial_parking", transactionType: "venta", price: 920_000_000, rentPrice: null });
    expect(commercialParkingScope(operating)).toBe("property");
    expect(commercialParkingScope("Se ofrece el predio y el negocio.")).toBe("both");
    expect(commercialParkingScope("Solo la operación del parqueadero, sin el terreno.")).toBe("business");
    expect(extractFallbackDataFromText("Busco lote para adecuar como parqueadero de buses en Bogotá.").propertyType).toBe("land");
    expect(detectParkingListingType("Arriendo un cupo de parqueadero para tractocamión en un patio de flota.")).toBe("parking");
  });

  it("muestra los datos de un parqueadero en su propia ficha", () => {
    expect(resolveFichaCategory("parking")).toBe("parking");
    expect(buildCardSummaryMetrics({ propertyType: "parking", garages: 1 })).toContainEqual({ label: "Cupos", value: "1" });
  });

  it("permite un cruce de parqueaderos y bloquea una demanda de terreno con los mismos valores", () => {
    const offer = { propertyType: "parking", transactionType: "venta", rawText: sale, city: "Bogotá", zone: "Cedritos",
      price: "43000000", areaTotal: "15", idUsuarioWhatsapp: "573000000101" };
    const demand = { tipoInmuebleDeseado: "parking", tipoNegocioDeseado: "venta", rawText: search, ciudadDeseada: "Bogotá",
      zonaDeseada: "Cedritos", presupuestoMax: "45000000", areaMin: "15", idUsuarioWhatsapp: "573000000102" };
    expect(explicarMatch(demand, offer).score).toBeGreaterThanOrEqual(85);
    const incompatible = explicarMatch({ ...demand, tipoInmuebleDeseado: "land", rawText: search.replace("un parqueadero", "un lote") }, offer);
    expect(incompatible.score).toBe(0);
    expect(incompatible.blockers.join(" ")).toContain("tipo de parqueadero");
    const commercial = explicarMatch(demand, { ...offer, propertyType: "commercial_parking" });
    expect(commercial.score).toBe(0);
    expect(commercial.blockers.join(" ")).toContain("tipo de parqueadero");
  });

  it("P0-1: extrae canon bajo de garajes en cifra completa, '250 mil', con administración y no confunde solo administración con canon", () => {
    const full = "Arriendo un garaje en Cedritos, Bogotá. Canon $250.000 mensuales";
    expect(extractFallbackDataFromText(full)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
      price: 250_000,
    });
    expect(parsePropertyDeterministically(full)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: "250000",
    });
    expect(parseColombianCurrency("$250.000")).toBe(250_000);

    const milCanon = "Arriendo un garaje en Cedritos, Bogotá. Canon 250 mil mensuales";
    expect(extractFallbackDataFromText(milCanon)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
    });
    expect(parsePropertyDeterministically(milCanon)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: "250000",
    });

    const implicitMil = "Arriendo garaje en Cedritos, Bogotá. $250 mil mensuales";
    expect(extractFallbackDataFromText(implicitMil)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
    });

    const withIncludedAdmin = "Arriendo garaje en Cedritos, Bogotá. Canon $250.000 con administración incluida";
    expect(extractFallbackDataFromText(withIncludedAdmin)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
      adminFee: null,
    });

    const withExtraAdmin = "Arriendo garaje en Cedritos, Bogotá. Canon $250.000 + administración $60.000";
    expect(extractFallbackDataFromText(withExtraAdmin)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
      adminFee: 60_000,
    });

    const withMilAdmin = "Arriendo garaje en Cedritos, Bogotá. Canon 250 mil + administración 50 mil";
    expect(extractFallbackDataFromText(withMilAdmin)).toMatchObject({
      propertyType: "parking",
      transactionType: "arriendo",
      rentPrice: 250_000,
      adminFee: 50_000,
    });

    for (const onlyAdmin of [
      "Arriendo garaje en Cedritos, Bogotá. Administración $120.000",
      "Arriendo garaje en Cedritos, Bogotá. Administración 120 mil",
      "Arriendo garaje en Cedritos, Bogotá. $120.000 de administración",
    ]) {
      expect(extractFallbackDataFromText(onlyAdmin)).toMatchObject({
        propertyType: "parking",
        transactionType: "arriendo",
        adminFee: 120_000,
        rentPrice: null,
        price: 0,
      });
      const det = parsePropertyDeterministically(onlyAdmin);
      expect(det.propertyType).toBe("parking");
      expect(det.adminFee).toBe("120000");
      expect(det.rentPrice).toBeUndefined();
      expect(det.price).toBe("0");
    }
  });

  it("P0-2: clasifica instalaciones con capacidad para múltiples vehículos como commercial_parking y preserva un solo cupo como parking", () => {
    const heavyFleet = "Vendo parqueadero para 30 tractocamiones en Bogotá, con acceso independiente";
    expect(detectParkingListingType(heavyFleet)).toBe("commercial_parking");
    expect(extractFallbackDataFromText(heavyFleet).propertyType).toBe("commercial_parking");
    expect(parsePropertyDeterministically(heavyFleet).propertyType).toBe("commercial_parking");
    expect(normalizeImportedPropertyType(undefined, heavyFleet).propertyType).toBe("commercial_parking");

    expect(detectParkingListingType("Vendo parqueadero para 25 carros en Chapinero")).toBe("commercial_parking");
    expect(detectParkingListingType("Arriendo un cupo de parqueadero para tractocamión en un patio de flota.")).toBe("parking");
    expect(detectParkingListingType("Vendo un parqueadero para tractocamión en Bogotá.")).toBe("parking");
    expect(detectParkingListingType("Vendo garaje para 2 carros en Cedritos.")).toBe("parking");
  });

  it("P0-3: reconoce encabezados habituales de parqueadero sin reclasificar viviendas que mencionan garaje como amenidad", () => {
    const header = "En arriendo: parqueadero cubierto en Cedritos, Bogotá";
    expect(detectParkingListingType(header)).toBe("parking");
    expect(extractFallbackDataFromText(header).propertyType).toBe("parking");
    expect(parsePropertyDeterministically(header).propertyType).toBe("parking");
    expect(normalizeImportedPropertyType(undefined, header).propertyType).toBe("parking");

    expect(detectParkingListingType("Se arrienda: garaje independiente en Cedritos")).toBe("parking");
    expect(detectParkingListingType("En venta - parqueadero en Chicó")).toBe("parking");
    expect(detectParkingListingType("En arriendo:\nParqueadero cubierto en Cedritos")).toBe("parking");

    const aptHeader = "En arriendo: apartamento en Cedritos con parqueadero cubierto";
    expect(detectParkingListingType(aptHeader)).toBeUndefined();
    expect(extractFallbackDataFromText(aptHeader).propertyType).toBe("apartment");

    const aptExtraLine = "Vendo apartamento en Cedritos.\nEn arriendo: parqueadero adicional opcional.";
    expect(detectParkingListingType(aptExtraLine)).toBeUndefined();
    expect(extractFallbackDataFromText(aptExtraLine).propertyType).toBe("apartment");

    const houseNearby = "Vendo casa cerca de un parqueadero comercial.";
    expect(detectParkingListingType(houseNearby)).toBeUndefined();
    expect(extractFallbackDataFromText(houseNearby).propertyType).toBe("house");
  });

  it("P0-4: normaliza variantes ortográficas y cláusulas de alcance en commercialParkingScope y evita preguntar si ya existe evidencia", () => {
    const withAccent = "Ofrezco parqueadero comercial. Sólo el predio";
    expect(detectParkingListingType(withAccent)).toBe("commercial_parking");
    expect(commercialParkingScope(withAccent)).toBe("property");
    expect(commercialParkingScope("Parqueadero comercial en venta. Únicamente el terreno.")).toBe("property");
    expect(commercialParkingScope("Parqueadero comercial en venta, sin la operación.")).toBe("property");

    expect(commercialParkingScope("Parqueadero comercial en Bogotá. Se vende con la operación.")).toBe("both");
    expect(commercialParkingScope("Se ofrece el predio y el negocio.")).toBe("both");

    expect(commercialParkingScope("Vendo los derechos del negocio del parqueadero comercial.")).toBe("business");
    expect(commercialParkingScope("Parqueadero comercial en operación, no incluye el terreno.")).toBe("business");
    expect(commercialParkingScope("Parqueadero comercial operando, excluye el predio.")).toBe("business");
    expect(commercialParkingScope("Parqueadero comercial acreditado, el terreno es arrendado.")).toBe("business");

    expect(commercialParkingScope("Vendo parqueadero comercial para 30 carros en Bogotá.")).toBeUndefined();

    const commercialDemand = {
      tipoInmuebleDeseado: "commercial_parking",
      tipoNegocioDeseado: "venta",
      rawText: "Busco parqueadero comercial para compra en Cedritos, Bogotá. Solo el predio. Presupuesto máximo $950.000.000. Mínimo 400 m².",
      ciudadDeseada: "Bogotá",
      zonaDeseada: "Cedritos",
      presupuestoMax: "950000000",
      areaMin: "400",
      idUsuarioWhatsapp: "573000000201",
    };
    const commercialOfferWithAccent = {
      propertyType: "commercial_parking",
      transactionType: "venta",
      rawText: "Ofrezco parqueadero comercial en Cedritos, Bogotá. Sólo el predio. Área 414 m². Precio $920.000.000.",
      city: "Bogotá",
      zone: "Cedritos",
      price: "920000000",
      areaTotal: "414",
      idUsuarioWhatsapp: "573000000202",
    };
    const matched = explicarMatch(commercialDemand, commercialOfferWithAccent);
    expect(matched.score).toBeGreaterThanOrEqual(85);
    expect(matched.reviewQuestion).toBeUndefined();

    const incompleteOffer = {
      ...commercialOfferWithAccent,
      rawText: "Ofrezco parqueadero comercial en Cedritos, Bogotá. Área 414 m². Precio $920.000.000.",
    };
    const needsScope = explicarMatch(commercialDemand, incompleteOffer);
    expect(needsScope.score).toBe(0);
    expect(needsScope.reviewQuestion?.question).toContain("solo el predio");
  });
});
