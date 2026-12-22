import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkFinancialSegmentCoherence, isIndividualParkingBudgetType } from "../../shared/colombianRealEstateParser";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import { explicarMatch } from "../_core/matching";
import {
  buildGroup1CounterpartMatchAlertPayload,
  buildGroup1MatchAlertPayload,
  dispatchGroup1CounterpartMatchAlertsIfEligible,
  dispatchGroup1MatchAlertIfEligible,
  registerGroup1MatchAlertSender,
  resetGroup1CommunityStateForTests,
} from "../_core/jania/group1CommunityService";

describe("v34.91 — Regla de presupuesto en parqueaderos, privacidad unificada Grupo 1 (3 sentidos) y blindaje RLS 0021 ($0 COP)", () => {
  afterEach(() => {
    resetGroup1CommunityStateForTests();
  });

  it("1. Presupuesto en cupo individual de parqueadero: respeta el tope máximo ($40M vs $45M y arriendo $250k vs $300k), mantiene rango explícito y conserva piso 90% en vivienda/comercial", () => {
    expect(isIndividualParkingBudgetType("parking")).toBe(true);
    expect(isIndividualParkingBudgetType("commercial_parking")).toBe(false);
    expect(isIndividualParkingBudgetType("apartment")).toBe(false);

    const demandParking = {
      tipoInmuebleDeseado: "parking",
      tipoNegocioDeseado: "venta",
      rawText: "Busco un parqueadero para compra en Cedritos, Bogotá. Presupuesto máximo $45.000.000. Mínimo 15 m².",
      ciudadDeseada: "Bogotá",
      zonaDeseada: "Cedritos",
      presupuestoMax: "45000000",
      areaMin: "15",
      idUsuarioWhatsapp: "573000000301",
    };

    const offer42M = {
      propertyType: "parking",
      transactionType: "venta",
      rawText: "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $42.000.000. Área construida 15 m².",
      city: "Bogotá",
      zone: "Cedritos",
      price: "42000000",
      areaTotal: "15",
      idUsuarioWhatsapp: "573000000302",
    };

    const offer40M = {
      ...offer42M,
      price: "40000000",
      rawText: "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $40.000.000. Área construida 15 m².",
    };

    const offer25M = {
      ...offer42M,
      price: "25000000",
      rawText: "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $25.000.000. Área construida 15 m².",
    };

    const offerAbsurd15M = {
      ...offer42M,
      price: "15000000",
      rawText: "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $15.000.000. Área construida 15 m².",
    };

    // Caso reportado en auditoría: tope $45M acepta $42M y también $40M (88.9%) y $25M (55.6%)
    expect(explicarMatch(demandParking, offer42M).score).toBe(100);
    expect(explicarMatch(demandParking, offer40M).score).toBe(100);
    expect(explicarMatch(demandParking, offer25M).score).toBeGreaterThanOrEqual(85);
    // Protección anti-error (< 50% del tope) sigue activa
    expect(explicarMatch(demandParking, offerAbsurd15M).score).toBe(0);

    // Si el comprador sí exige un rango mínimo explícito ("entre $42M y $45M"), el piso se respeta
    const demandWithExplicitRange = {
      ...demandParking,
      presupuestoMin: "42000000",
      rawText: "Busco un parqueadero para compra en Cedritos, Bogotá. Presupuesto entre $42.000.000 y $45.000.000. Mínimo 15 m².",
    };
    const offer35M = {
      ...offer42M,
      price: "35000000",
      rawText: "Vendo garaje cubierto en Cedritos, Bogotá. Precio de venta $35.000.000. Área construida 15 m².",
    };
    expect(explicarMatch(demandWithExplicitRange, offer35M).score).toBe(0);

    // Arriendo de garaje: tope $300.000 acepta canon de $250.000 (83.3%)
    const rentDemandParking = {
      tipoInmuebleDeseado: "parking",
      tipoNegocioDeseado: "arriendo",
      rawText: "Busco un parqueadero en arriendo en Cedritos, Bogotá. Presupuesto máximo $300.000 mensuales. Mínimo 15 m².",
      ciudadDeseada: "Bogotá",
      zonaDeseada: "Cedritos",
      presupuestoMax: "300000",
      areaMin: "15",
      idUsuarioWhatsapp: "573000000303",
    };
    const rentOffer250k = {
      propertyType: "parking",
      transactionType: "arriendo",
      rawText: "Arriendo garaje cubierto en Cedritos, Bogotá. Canon $250.000 mensuales. Área 15 m².",
      city: "Bogotá",
      zone: "Cedritos",
      rentPrice: "250000",
      price: "250000",
      areaTotal: "15",
      idUsuarioWhatsapp: "573000000304",
    };
    expect(explicarMatch(rentDemandParking, rentOffer250k).score).toBeGreaterThanOrEqual(85);

    // Paridad exacta en checkFinancialSegmentCoherence (servidor y AdminMatches)
    expect(checkFinancialSegmentCoherence({
      budgetMax: 45_000_000,
      offeredPrice: 40_000_000,
      isSale: true,
      propertyType: "parking",
    }).isCompatible).toBe(true);

    // Doctrina 90% intacta para vivienda y parqueadero comercial
    expect(checkFinancialSegmentCoherence({
      budgetMax: 1_700_000_000,
      offeredPrice: 1_500_000_000,
      isSale: true,
      propertyType: "apartment",
    }).isCompatible).toBe(false);

    expect(checkFinancialSegmentCoherence({
      budgetMax: 1_000_000_000,
      offeredPrice: 800_000_000,
      isSale: true,
      propertyType: "commercial_parking",
    }).isCompatible).toBe(false);
  });

  it("2. Privacidad unificada de alertas en Grupo 1 en los 3 sentidos de cruce: muestra #M..., %, zona y precio sin filtrar título, edificio, contacto ni grupo de la contraparte", async () => {
    const groupParticipants = [
      { id: "248912345678901@lid", phoneNumber: "573101110001@s.whatsapp.net" },
      { id: "573101110002@s.whatsapp.net" },
    ];

    const dispatched: Array<{ text: string; mentions: string[]; matchCodes: string[] }> = [];
    registerGroup1MatchAlertSender(async (_groupId, buildPayload) => {
      const built = buildPayload(groupParticipants);
      if (!built) return null;
      dispatched.push(built);
      return `msg-sim-${dispatched.length}`;
    });

    // Sentido 1: Grupo 1 <-> Grupo 1 (solo se arroba al publicador entrante, sin título ni datos de la contraparte)
    const sentG1ToG1 = await dispatchGroup1MatchAlertIfEligible({
      groupId: VECY_OFFICIAL_GROUPS.grupo1.id,
      isProperty: true,
      savedRecord: { id: 501, name: "Garaje Cedritos 15m2", zone: "Cedritos" },
      publisherJid: "573101110001@s.whatsapp.net",
      matches: [
        {
          matchId: 9801,
          score: 96,
          name: "Edificio Torre Secreta Piso 9 Inmobiliaria Alfa tel 3159998877",
          zonaDeseada: "Cedritos",
          presupuestoMax: 45_000_000,
          idUsuarioWhatsapp: "573101110002",
        },
      ],
    });
    expect(sentG1ToG1).toBe(true);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].mentions).toEqual(["248912345678901@lid"]);
    expect(dispatched[0].text).toContain("*#M9801* (96% afinidad)");
    expect(dispatched[0].text).toContain("📍 Cedritos · 💰 $45.000.000 COP · 🔒 Contraparte verificada en Red VECY");
    expect(dispatched[0].text).not.toContain("Edificio Torre Secreta");
    expect(dispatched[0].text).not.toContain("Inmobiliaria Alfa");
    expect(dispatched[0].text).not.toContain("3159998877");
    expect(dispatched[0].text).not.toContain("573101110002");

    // Sentido 2: Grupo 1 <-> Grupo externo (publica miembro G1 y cruza con contraparte externa)
    const payloadG1ToExt = buildGroup1MatchAlertPayload({
      isProperty: false,
      savedRecord: { id: 502, name: "Busco garaje Cedritos", zonaDeseada: "Cedritos" },
      publisherJid: "573101110002@s.whatsapp.net",
      groupParticipants,
      matches: [
        {
          matchId: 9802,
          score: 93,
          name: "Conjunto Mirador del Norte Exclusiva Grupo Externo VIP",
          zone: "Cedritos",
          price: 40_000_000,
          idUsuarioWhatsapp: "573189990000",
          origenNombre: "Grupo Externo VIP",
        },
      ],
    });
    expect(payloadG1ToExt).not.toBeNull();
    expect(payloadG1ToExt!.text).toContain("*#M9802* (93% afinidad)");
    expect(payloadG1ToExt!.text).toContain("📍 Cedritos · 💰 $40.000.000 COP · 🔒 Contraparte verificada en Red VECY");
    expect(payloadG1ToExt!.text).not.toContain("Conjunto Mirador del Norte");
    expect(payloadG1ToExt!.text).not.toContain("Grupo Externo VIP");
    expect(payloadG1ToExt!.text).not.toContain("573189990000");

    // Sentido 3: Externo / DM / Web -> Miembro Grupo 1 (alerta bidireccional al miembro G1)
    const sentExtToG1 = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: {
        id: 503,
        name: "Edificio Montecarlo Exclusivo Pedro Perez 3145556677",
        addressNeighborhood: "Cedritos",
        price: "40000000",
        origenId: "120363888888888888@g.us",
        origenNombre: "Grupo Externo Privado Caro",
        idUsuarioWhatsapp: "573145556677",
      },
      matches: [
        {
          id: 701,
          matchId: 9803,
          score: 94,
          idUsuarioWhatsapp: "573101110001",
          origenId: VECY_OFFICIAL_GROUPS.grupo1.id,
        },
      ],
    });
    expect(sentExtToG1).toBe(1);
    expect(dispatched).toHaveLength(2);
    expect(dispatched[1].mentions).toEqual(["248912345678901@lid"]);
    expect(dispatched[1].text).toContain("*#M9803* (94% afinidad)");
    expect(dispatched[1].text).toContain("📍 Cedritos · 💰 $40.000.000 COP · 🔒 Contraparte verificada en Red VECY");
    expect(dispatched[1].text).not.toContain("Edificio Montecarlo");
    expect(dispatched[1].text).not.toContain("Pedro Perez");
    expect(dispatched[1].text).not.toContain("3145556677");
    expect(dispatched[1].text).not.toContain("Grupo Externo Privado Caro");

    // Verificación directa del constructor bidireccional
    const directBidirectional = buildGroup1CounterpartMatchAlertPayload({
      isIncomingProperty: false,
      incomingRecord: {
        id: 504,
        name: "Cliente VIP Inmobiliaria Omega busca local en Chapinero",
        zonaDeseada: "Chapinero",
        presupuestoMax: "480000000",
        idUsuarioWhatsapp: "573151112233",
      },
      memberRecordMatches: [{ id: 702, matchId: 9804, score: 91, origenId: VECY_OFFICIAL_GROUPS.grupo1.id }],
      memberWhatsappId: "573101110002",
      groupParticipants,
    });
    expect(directBidirectional).not.toBeNull();
    expect(directBidirectional!.text).toContain("*#M9804* (91% afinidad)");
    expect(directBidirectional!.text).toContain("📍 Chapinero · 💰 $480.000.000 COP · 🔒 Contraparte verificada en Red VECY");
    expect(directBidirectional!.text).not.toContain("Inmobiliaria Omega");
    expect(directBidirectional!.text).not.toContain("573151112233");
  });

  it("3. Migración 0021_rls_public_tables_hardening.sql está registrada en el journal, excluye tablas PostGIS, limpia políticas abiertas y protege profiles por auth.uid()", () => {
    const sqlPath = path.resolve(process.cwd(), "drizzle/0021_rls_public_tables_hardening.sql");
    const journalPath = path.resolve(process.cwd(), "drizzle/meta/_journal.json");

    expect(fs.existsSync(sqlPath)).toBe(true);
    const sqlContent = fs.readFileSync(sqlPath, "utf8");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));

    expect(journal.entries.some((e: any) => e.tag === "0021_rls_public_tables_hardening")).toBe(true);
    expect(sqlContent).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sqlContent).toContain("'spatial_ref_sys'");
    expect(sqlContent).toContain("'allow_all_policy'");
    expect(sqlContent).toContain("'vecy_unrestricted_access'");
    expect(sqlContent).toContain("Acceso total %");
    expect(sqlContent).toContain("service_role_all_%");
    expect(sqlContent).toContain("rls_vecy_profiles_own_select");
    expect(sqlContent).toContain("id = auth.uid()");
    expect(sqlContent).toContain("rls_vecy_deny_client_roles");
  });
});
