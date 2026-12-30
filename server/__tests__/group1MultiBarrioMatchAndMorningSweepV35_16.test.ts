import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { explicarMatch } from "../_core/matching";
import { extractFallbackDataFromText } from "../_core/jania/parsers";
import {
  buildGroup1CounterpartMatchAlertPayload,
  buildMemberListingSummaryLine,
  isQuietNightHourForGroup1Alerts,
} from "../_core/jania/group1CommunityService";
import { resolveQuotedForGroup1MatchAlert } from "../_core/whatsapp-match";
import { shouldDirectBypassToolResponse, synthesizeToolResponseWithGemini } from "../_core/jania/handlers/dmHandler";

describe("v35.16.0 — Guardas multi-barrio, extracción limpia, anti-rebote Grupo 1 y barrido 8:00 a. m.", () => {
  it("1. Caso real #5103 (Santa Bárbara + Virrey) vs #8188 (Santa Bárbara) produce MATCH real >= 90 % sin bloqueos", () => {
    const prop8188: any = {
      id: 8188,
      name: "Inmueble en Bogotá, D.C.",
      propertyType: "apartment",
      transactionType: "arriendo",
      available: true,
      price: "0.00",
      rentPrice: "8500000.00",
      adminFee: null,
      areaTotal: "162.00",
      bedrooms: 3,
      bathrooms: 4,
      garages: 2,
      stratum: null,
      city: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Usaquén",
      addressNeighborhood: "Santa Bárbara",
      zone: "Santa Bárbara",
      origenId: "120363029834368375@g.us",
      idUsuarioWhatsapp: "573013774318",
      rawText:
        "💰(Santa Bárbara Criss)\nARRIENDO APARTAMENTO AMPLIO REMODELADO\n162 METROS\nPISO 7 EXTERIOR\n3 HABITACIONES\n3.5 BAÑOS\n2 GARAJES EN LÍNEA\n1 DEPÓSITO\nCANON $ 8.500.000 con la administración incluida\nMás de 20 años",
    };

    const req5103: any = {
      id: 5103,
      name: "Requerimiento en Bogotá, D.C.",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      status: "active",
      presupuestoMax: "8500000.00",
      areaMin: "150.00",
      habitacionesMin: 3,
      banosMin: 3,
      parqueaderosMin: 2,
      ciudadDeseada: "Bogotá, D.C.",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Usaquén / Chapinero",
      addressNeighborhood: "Santa Bárbara",
      zonaDeseada: "Santa Bárbara",
      origenId: "573212857044-1579708485@g.us",
      idUsuarioWhatsapp: "573128157999",
      rawText:
        "🔴*BUSCO APTO EN ARRIENDO*\nSan Patricio, Santa Bárbara Chicó, Santa Paula multicentro la Carolina Rosales, virrey cabrera Nogal\n150 m 2\nAprox\n2 /3 alcobas,\n3 baños,\n2 parqueaderos,\nPPTO: 8.5 con Admon",
    };

    const res = explicarMatch(req5103, prop8188);
    expect(res.blockers).toEqual([]);
    expect(res.score).toBeGreaterThanOrEqual(90);
  });

  it("2. Preserva bloqueos doctrinales estrictos cuando la demanda pide SOLO uno de los sectores excluyentes", () => {
    const propSantaBarbara: any = {
      id: 1,
      propertyType: "apartment",
      transactionType: "arriendo",
      available: true,
      rentPrice: "8000000",
      areaTotal: "150",
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      addressCity: "Bogotá, D.C.",
      addressNeighborhood: "Santa Bárbara",
      zone: "Santa Bárbara",
      idUsuarioWhatsapp: "573001111111",
      rawText: "Arriendo apartamento en Santa Bárbara, 150 m2, 3 habitaciones, 3 baños, 2 garajes, canon $8.000.000",
    };
    const reqSoloVirrey: any = {
      id: 2,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "arriendo",
      presupuestoMax: "8500000",
      areaMin: "140",
      habitacionesMin: 3,
      banosMin: 3,
      parqueaderosMin: 2,
      ciudadDeseada: "Bogotá, D.C.",
      addressNeighborhood: "El Virrey",
      zonaDeseada: "El Virrey",
      idUsuarioWhatsapp: "573002222222",
      rawText: "Busco apto en arriendo únicamente en Virrey, 140 m2, 3 hab, 3 baños, 2 garajes, presupuesto $8.5M",
    };
    expect(explicarMatch(reqSoloVirrey, propSantaBarbara).score).toBe(0);

    const propChicoNorte: any = {
      ...propSantaBarbara,
      id: 3,
      addressNeighborhood: "Chicó Norte",
      zone: "Chicó Norte",
      rawText: "Arriendo apartamento en Chicó Norte, 150 m2, 3 habitaciones, 3 baños, 2 garajes, canon $8.000.000",
    };
    const reqSoloNavarra: any = {
      ...reqSoloVirrey,
      id: 4,
      addressNeighborhood: "Chicó Navarra",
      zonaDeseada: "Chicó Navarra",
      rawText: "Busco apto en arriendo en Chicó Navarra, 140 m2, 3 hab, 3 baños, 2 garajes, presupuesto $8.5M",
    };
    expect(explicarMatch(reqSoloNavarra, propChicoNorte).score).toBe(0);

    const reqNavarraYChico: any = {
      ...reqSoloVirrey,
      id: 5,
      addressNeighborhood: "Chicó Navarra",
      zonaDeseada: "Chicó Navarra",
      rawText: "Busco apto en arriendo en Santa Paula, Chicó Navarra, Chicó, Nogal, 140 m2, 3 hab, 3 baños, 2 garajes, $8.5M",
    };
    expect(explicarMatch(reqNavarraYChico, propChicoNorte).score).toBeGreaterThanOrEqual(85);
  });

  it("3. Clasifica correctamente apartamentos (#8569/#8415/#8223), emojis de cama y Cantagallo en Bogotá (#4910)", () => {
    const p8569 = extractFallbackDataFromText(
      "Vendo apto en chico reservado Calle 96 carrera 9 B P.H Duplex 132 mts 2 habitaciones bodega interna $1.190.000.000",
    );
    expect(p8569.propertyType).toBe("apartment");

    const p8415 = extractFallbackDataFromText(
      "APARTAMENTO EN VENTA – LA CAROLINA 140 m² 3 habitaciones edificio moderno $1.200.000.000",
    );
    expect(p8415.propertyType).toBe("apartment");

    const p8223 = extractFallbackDataFromText(
      "VENTA APARTAMENTO SANTA BARBARA 1.📐Area 123 5🛌🛌🛌habitaciones $1.500.000.000",
    );
    expect(p8223.propertyType).toBe("apartment");
    expect(p8223.bedrooms).toBe(3);

    const propColina: any = {
      id: 99,
      propertyType: "apartment",
      transactionType: "venta",
      available: true,
      price: "1050000000",
      areaTotal: "145",
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      addressCity: "Bogotá, D.C.",
      addressNeighborhood: "Colina Campestre",
      zone: "Colina Campestre",
      idUsuarioWhatsapp: "573001112233",
      rawText: "Vendo apartamento en Colina Campestre Bogotá, 145 m2, 3 hab, 3 baños, 2 garajes, $1.050M",
    };
    const req4910: any = {
      id: 4910,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      presupuestoMax: "1100000000",
      areaMin: "140",
      habitacionesMin: 3,
      banosMin: 3,
      ciudadDeseada: "Cantagallo",
      addressCity: "Cantagallo",
      addressNeighborhood: "Colina Campestre",
      zonaDeseada: "Colina Campestre",
      idUsuarioWhatsapp: "573004445566",
      rawText: "Apartamento para compra en Colina Campestre, Cantagallo, Cantalejo, zona nor-occidente, 3 hab, 3 baños, 140 metros, $1.100M",
    };
    expect(explicarMatch(req4910, propColina).score).toBeGreaterThanOrEqual(85);
  });

  it("4. Respeta silencio nocturno (22:30–05:00 Bogotá) y conecta barrido 8:00 a. m. + anti-debounce Grupo 1", () => {
    expect(isQuietNightHourForGroup1Alerts(new Date("2026-12-29T05:48:00Z"))).toBe(true);  // 00:48 AM Bogotá
    expect(isQuietNightHourForGroup1Alerts(new Date("2026-12-29T04:00:00Z"))).toBe(true);  // 23:00 PM Bogotá
    expect(isQuietNightHourForGroup1Alerts(new Date("2026-12-29T13:00:00Z"))).toBe(false); // 08:00 AM Bogotá
    expect(isQuietNightHourForGroup1Alerts(new Date("2026-12-29T20:00:00Z"))).toBe(false); // 03:00 PM Bogotá

    const cronSrc = fs.readFileSync(path.resolve("server/_core/cronService.ts"), "utf-8");
    expect(cronSrc).toContain("cron.schedule('30 11 * * *'");
    expect(cronSrc).toContain("dispatchPendingGroup1MatchAlerts");

    const handlerSrc = fs.readFileSync(
      path.resolve("server/_core/jania/handlers/propertiesHandler.ts"),
      "utf-8",
    );
    expect(handlerSrc).toContain("returnExistingOnDebounce: true");
  });

  it("5. Persiste publisherJid real en Grupo 1, enriquece LID↔PN y resuelve @Patty para #M16519", () => {
    const auditSrc = fs.readFileSync(
      path.resolve("server/_core/jania/group1MatchAuditService.ts"),
      "utf-8",
    );
    expect(auditSrc).toContain("publisherJid");
    expect(auditSrc).toContain("publisherName");
    expect(auditSrc).toContain("onConflictDoUpdate");

    const handlerSrc = fs.readFileSync(
      path.resolve("server/_core/jania/handlers/propertiesHandler.ts"),
      "utf-8",
    );
    expect(handlerSrc).toContain("publisherJid: userId,");
    expect(handlerSrc).toContain("publisherName: realName,");
    expect(handlerSrc).toContain("waMessageId: data?._sourceWaMessageId || null,");

    const waSrc = fs.readFileSync(path.resolve("server/_core/whatsapp-match.ts"), "utf-8");
    expect(waSrc).toContain("this.resolvePhoneForLid(idOrLid)");
    expect(waSrc).toContain("this.resolveLidForPhone(p?.phoneNumber || p?.id)");

    const payload = buildGroup1CounterpartMatchAlertPayload({
      isIncomingProperty: true,
      incomingRecord: {
        id: 8188,
        propertyType: "apartment",
        transactionType: "arriendo",
        zone: "Santa Bárbara",
        rentPrice: "8500000",
        idUsuarioWhatsapp: "573013774318",
      },
      memberRecordMatches: [
        {
          id: 5103,
          matchId: 16519,
          score: 97.49,
          origenId: "120363260108880069@g.us",
          tipoInmuebleDeseado: "apartment",
          tipoNegocioDeseado: "arriendo",
        },
      ],
      memberWhatsappId: "247463264915529@lid",
      memberFallbackName: "Patty",
      groupParticipants: [{ id: "247463264915529@lid" }],
    });
    expect(payload).not.toBeNull();
    expect(payload!.mentions).toEqual(["247463264915529@lid"]);
    expect(payload!.text).toContain("@247463264915529");
    expect(payload!.text).toContain("#M16519");
  });

  it("6. v35.21.0: replica ficha propia del miembro en alertas G1, cita mensaje verificado, corta desorden TRM y paraleliza verificación", async () => {
    const summary = buildMemberListingSummaryLine(
      {
        id: 5103,
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "arriendo",
        zonaDeseada: "Santa Bárbara",
        areaMin: "150",
        habitacionesMin: 3,
        banosMin: 3,
        parqueaderosMin: 2,
        presupuestoMax: "8500000",
      },
      false,
    );
    expect(summary).toContain("📌 *Sobre tu Demanda (#D5103):*");
    expect(summary).toContain("Apartamento en Arriendo");
    expect(summary).toContain("Santa Bárbara");
    expect(summary).toContain("≥ 150 m²");
    expect(summary).toContain("hasta $8.500.000 COP");

    const payload = buildGroup1CounterpartMatchAlertPayload({
      isIncomingProperty: true,
      incomingRecord: {
        id: 8188,
        propertyType: "apartment",
        transactionType: "arriendo",
        zone: "Santa Bárbara",
        rentPrice: "8500000",
        idUsuarioWhatsapp: "573013774318",
      },
      memberRecordMatches: [
        {
          id: 5103,
          matchId: 16519,
          score: 97.49,
          origenId: "120363260108880069@g.us",
          tipoInmuebleDeseado: "apartment",
          tipoNegocioDeseado: "arriendo",
          zonaDeseada: "Santa Bárbara",
          areaMin: "150",
          habitacionesMin: 3,
          banosMin: 3,
          parqueaderosMin: 2,
          presupuestoMax: "8500000",
        },
      ],
      memberWhatsappId: "247463264915529@lid",
      memberFallbackName: "Patty",
      groupParticipants: [{ id: "247463264915529@lid" }],
    });
    expect(payload!.text).toContain("📌 *Sobre tu Demanda (#D5103):*");
    expect(payload!.text).toContain("https://vecygroup.com/planes");
    expect(payload!.text).not.toContain("573013774318");

    const verifiedQuote = { key: { id: "WA_ORIG_5103", remoteJid: "120363260108880069@g.us" } };
    expect(
      resolveQuotedForGroup1MatchAlert(
        { isCounterpartAlert: true, publisherJid: "247463264915529@lid", memberQuotedMsg: verifiedQuote },
        () => undefined,
      ),
    ).toBe(verifiedQuote);
    expect(
      resolveQuotedForGroup1MatchAlert(
        { isCounterpartAlert: true, publisherJid: "247463264915529@lid" },
        () => verifiedQuote,
      ),
    ).toBeUndefined();

    const ackMsg = "⏳ *CONSULTA OFICIAL EN PROCESO — RADICADO TRM-TEST12*";
    expect(
      shouldDirectBypassToolResponse("cedula", { enProcesoAsincrono: true, reporteOficial: ackMsg }, "Verificar CC 1019010406"),
    ).toBe(true);
    const directReply = await synthesizeToolResponseWithGemini(
      "test-user-trm",
      "Test",
      "cedula",
      { enProcesoAsincrono: true, jobId: "TRM-TEST12", reporteOficial: ackMsg, exitoso: true },
      "Verificar CC 1019010406",
      false,
      false,
      "Test",
    );
    expect(directReply).toBe(ackMsg);

    const idSrc = fs.readFileSync(path.resolve("server/_core/identityVerificationService.ts"), "utf-8");
    expect(idSrc).toContain("Promise.allSettled([");
    expect(idSrc).toContain("Intermitencia temporal en los portales estatales");
  });

  it("8. v35.30.0: participante LID enriquecido con phoneNumber de advisors resuelve alerta Grupo 1 sin no_recipient", () => {
    const payload = buildGroup1CounterpartMatchAlertPayload({
      isIncomingProperty: false,
      incomingRecord: {
        id: 5155,
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "arriendo",
        zonaDeseada: "Santa Bárbara",
        presupuestoMax: "9000000",
        areaMin: "120",
      },
      memberRecordMatches: [
        {
          id: 8680,
          matchId: 16524,
          score: 88.75,
          propertyType: "apartment",
          transactionType: "arriendo",
          zone: "Santa Bárbara",
          rentPrice: "8500000",
          areaTotal: "100",
        },
      ],
      memberWhatsappId: "573012403562",
      memberFallbackName: "marinaangelicanieto",
      groupParticipants: [
        {
          id: "60692266758247@lid",
          phoneNumber: "573012403562@s.whatsapp.net",
        },
      ],
    });
    expect(payload).not.toBeNull();
    expect(payload!.mentions).toContain("60692266758247@lid");
    expect(payload!.matchCodes).toEqual(["#M16524"]);
    expect(payload!.text).toContain("@60692266758247");
    expect(payload!.text).toContain("Sobre tu Oferta (#O8680)");
  });
});
