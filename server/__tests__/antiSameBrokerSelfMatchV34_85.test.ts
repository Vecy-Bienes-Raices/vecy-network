import { describe, expect, it } from "vitest";
import { detectSameBrokerOrAgencySelfMatch } from "../../shared/antiSelfMatch";
import { explicarMatch } from "../_core/matching";
import { scoreRows } from "../../client/src/components/admin/AdminMatches";

const basePropSantiago = {
  id: 8239,
  name: "Inmueble en Bogotá, D.C.",
  propertyType: "apartment",
  transactionType: "arriendo",
  city: "Bogotá, D.C.",
  addressCity: "Bogotá, D.C.",
  addressLocality: "Chapinero",
  zone: "El Nogal",
  addressNeighborhood: "El Nogal",
  price: "0",
  rentPrice: "10400000",
  adminFee: "1500000",
  areaTotal: "200",
  bedrooms: 3,
  bathrooms: 3,
  garages: 1,
  idUsuarioWhatsapp: "573213437683",
  nombreUsuarioWhatsapp: "Santiago Heins",
  rawText:
    "ARRIENDO AMOBLADO EL NOGAL (Calle 79 con 10) 200 m2 3 habitaciones $10.400.000 + admin $1.500.000 Compartimos comisión 321 343 7683 Serenità Living",
};

const baseReqSantiago = {
  id: 4074,
  name: "Requerimiento en Bogotá, D.C.",
  tipoInmuebleDeseado: "apartment",
  tipoNegocioDeseado: "arriendo",
  ciudadDeseada: "Bogotá, D.C.",
  addressCity: "Bogotá, D.C.",
  addressLocality: "Chapinero",
  zonaDeseada: "El Nogal",
  addressNeighborhood: "El Nogal",
  presupuestoMax: "12000000",
  habitacionesMin: 3,
  idUsuarioWhatsapp: "573133863176",
  nombreUsuarioWhatsapp: "Santiago Heins",
  rawText:
    "*14*NUEVO REQUERIMIENTO NATI* *PRIORIDAD ALTA* En *@serenitaliving* estamos buscando apartamento en *ARRIENDO* 3 habitaciones El Nogal La Cabrera Chicó Máximo $12 millones con administración incluida.",
};

describe("v34.85: Bloqueo Anti-Auto-Match por mismo asesor o misma inmobiliaria ($0 COP)", () => {
  it("1. Caso real #M16444: bloquea en 0% cuando Oferta y Demanda pertenecen al mismo asesor (Santiago Heins) aunque use dos teléfonos distintos", () => {
    const check = detectSameBrokerOrAgencySelfMatch(baseReqSantiago, basePropSantiago);
    expect(check.isSelfMatch).toBe(true);
    expect(check.reason).toContain("mismo asesor");

    const uiResult = scoreRows(baseReqSantiago, basePropSantiago);
    expect(uiResult.autoScore).toBe(0);

    const backendResult = explicarMatch(baseReqSantiago, basePropSantiago);
    expect(backendResult.score).toBe(0);
    expect(backendResult.blockers.some((b) => b.includes("mismo asesor"))).toBe(true);
  });

  it("2. Bloquea por misma inmobiliaria (@handle compartido) incluso si los nombres de usuario difieren", () => {
    const propOtraAsesora = {
      ...basePropSantiago,
      id: 8240,
      nombreUsuarioWhatsapp: "Laura Gómez",
    };
    const reqOtraAsesora = {
      ...baseReqSantiago,
      id: 4075,
      nombreUsuarioWhatsapp: "Nati Pérez",
    };

    const check = detectSameBrokerOrAgencySelfMatch(reqOtraAsesora, propOtraAsesora);
    expect(check.isSelfMatch).toBe(true);
    expect(check.reason).toContain("misma inmobiliaria");
    expect(scoreRows(reqOtraAsesora, propOtraAsesora).autoScore).toBe(0);
    expect(explicarMatch(reqOtraAsesora, propOtraAsesora).score).toBe(0);
  });

  it("3. Permite coincidir normalmente a asesores distintos y no bloquea nombres genéricos ('Asesor' vs 'Asesor')", () => {
    const propDiego = {
      ...basePropSantiago,
      id: 6084,
      nombreUsuarioWhatsapp: "Diego Gómez",
      rawText: "Ofrezco ARRIENDO Apartamento El Nogal 200 m2 3 habitaciones $10.400.000 + admin $1.500.000",
    };
    const reqMarcela = {
      ...baseReqSantiago,
      id: 4293,
      nombreUsuarioWhatsapp: "Marcela Forero",
      rawText: "Busco apartamento en ARRIENDO El Nogal 3 habitaciones Máximo $12 millones con administración incluida",
    };

    expect(detectSameBrokerOrAgencySelfMatch(reqMarcela, propDiego).isSelfMatch).toBe(false);
    expect(scoreRows(reqMarcela, propDiego).autoScore).toBeGreaterThanOrEqual(85);
    expect(explicarMatch(reqMarcela, propDiego).score).toBeGreaterThanOrEqual(85);

    const genericProp = { ...propDiego, nombreUsuarioWhatsapp: "Asesor VECY" };
    const genericReq = { ...reqMarcela, nombreUsuarioWhatsapp: "Asesor VECY" };
    expect(detectSameBrokerOrAgencySelfMatch(genericReq, genericProp).isSelfMatch).toBe(false);
  });
});
