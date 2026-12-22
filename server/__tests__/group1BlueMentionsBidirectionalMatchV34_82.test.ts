import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  buildGroup1CounterpartMatchAlertPayload,
  buildGroup1MatchAlertPayload,
  dispatchGroup1CounterpartMatchAlertsIfEligible,
  dispatchGroup1MatchAlertIfEligible,
  registerGroup1MatchAlertSender,
  resetGroup1CommunityStateForTests,
  resolveGroupMemberMentionJid,
} from "../_core/jania/group1CommunityService";
import { dispatchPostSaveMatchAndAlert } from "../_core/jania/handlers/propertiesHandler";
import { resolveQuotedForGroup1MatchAlert } from "../_core/whatsapp-match";
import { vrifEvents } from "../_core/events";
import * as group1Audit from "../_core/jania/group1MatchAuditService";

describe("v34.82: Menciones azules @lid/PN, alertas bidireccionales Grupo 1 con citado e invalidación inmediata de Mesa ($0 COP)", () => {
  afterEach(() => {
    resetGroup1CommunityStateForTests();
    vi.restoreAllMocks();
  });

  it("1. Resuelve PN -> @lid y @lid -> PN contra groupMetadata.participants sin colisión con IDs largos", () => {
    const participants = [
      {
        id: "248912345678901@lid",
        phoneNumber: "573121112233@s.whatsapp.net",
      },
      {
        id: "573134445566@s.whatsapp.net",
        lid: "199887766554433@lid",
      },
      {
        id: "999999999999999@lid",
      },
    ];

    // Caso A: publicador llega como PN pero en el grupo figura como @lid
    const resolvedLid = resolveGroupMemberMentionJid("573121112233@s.whatsapp.net", participants);
    expect(resolvedLid).toBe("248912345678901@lid");

    const payloadFromPn = buildGroup1MatchAlertPayload({
      isProperty: true,
      savedRecord: { id: 401, name: "Casa Cedritos", zone: "Cedritos" },
      publisherJid: "573121112233@s.whatsapp.net",
      groupParticipants: participants,
      matches: [
        {
          matchId: 7101,
          score: 92,
          name: "Cliente busca casa",
          zonaDeseada: "Cedritos",
          presupuestoMax: 850000000,
          idUsuarioWhatsapp: "573134445566",
        },
      ],
    });

    expect(payloadFromPn).not.toBeNull();
    expect(payloadFromPn!.mentions).toEqual(["248912345678901@lid"]);
    expect(payloadFromPn!.text).toContain("@248912345678901");
    expect(payloadFromPn!.publisherJid).toBe("248912345678901@lid");
    expect(payloadFromPn!.isCounterpartAlert).toBe(false);

    // Caso B: publicador llega como @lid pero en el grupo figura por PN
    const resolvedPn = resolveGroupMemberMentionJid("199887766554433@lid", participants);
    expect(resolvedPn).toBe("573134445566@s.whatsapp.net");

    // Caso C: LID largo con mismos últimos 10 dígitos de un teléfono NO debe colisionar falsamente
    const fakeCollision = resolveGroupMemberMentionJid("573199999999@s.whatsapp.net", [
      { id: "123453199999999@lid" },
    ]);
    expect(fakeCollision).toBeNull();
  });

  it("2. Formatea tarjeta inmediata con saludo horario oficial Colombia, #M..., % afinidad, zona, precio y cero contactos de contraparte", () => {
    const payload = buildGroup1MatchAlertPayload({
      isProperty: false,
      savedRecord: { id: 505, name: "Busco bodega Fontibón", zonaDeseada: "Fontibón" },
      publisherJid: "573112223344@s.whatsapp.net",
      groupParticipants: [
        { id: "573112223344@s.whatsapp.net" },
        { id: "573187776655@s.whatsapp.net" },
      ],
      matches: [
        {
          matchId: 7201,
          score: 95,
          name: "Bodega industrial llamar al 3187776655 o escribir a secre@inmo.co https://wa.me/573187776655",
          zone: "Fontibón",
          price: 1200000000,
          idUsuarioWhatsapp: "573187776655",
        },
      ],
    });

    expect(payload).not.toBeNull();
    expect(payload!.text).toMatch(/¡(?:Buenos días|Buenas tardes|Buenas noches), @573112223344! 👋🏻/);
    expect(payload!.text).toContain("*#M7201* (95% afinidad)");
    expect(payload!.text).toContain("📍 Fontibón");
    expect(payload!.text).toContain("💰 $1.200.000.000 COP");
    expect(payload!.text).toContain("Contraparte verificada en Red VECY");
    expect(payload!.text).toContain("+57 316 656 9719");
    expect(payload!.text).not.toContain("3187776655");
    expect(payload!.text).not.toContain("secre@inmo.co");
    expect(payload!.text).not.toContain("@573187776655");
  });

  it("3. Alertas bidireccionales al Grupo 1: notifica a miembros G1 cuando entra oferta/demanda externa/DM/Web, respeta tope 3, dedup y anti-auto-match", async () => {
    const groupParticipants = [
      { id: "248912345678901@lid", phoneNumber: "573101110001@s.whatsapp.net" },
      { id: "573101110002@s.whatsapp.net" },
      { id: "573101110003@s.whatsapp.net" },
      { id: "573101110004@s.whatsapp.net" },
    ];

    const sent: Array<{ text: string; mentions: string[]; matchCodes: string[]; isCounterpartAlert?: boolean }> = [];
    registerGroup1MatchAlertSender(async (_groupId, buildPayload) => {
      const built = buildPayload(groupParticipants);
      if (!built) return null;
      sent.push(built);
      return `recibo-demo-${sent.length}`;
    });

    const incomingExternalProperty = {
      id: 8001,
      name: "Apto Chicó Norte contacto 3159990011",
      addressNeighborhood: "Chicó",
      price: "640000000",
      origenId: "120363999999999999@g.us",
      origenNombre: "Grupo Secreto Externo",
      idUsuarioWhatsapp: "573159990011",
      nombreUsuarioWhatsapp: "Captador Externo",
    };

    const matches = [
      // Externo NO miembro G1 -> no se notifica
      { id: 1, matchId: 9001, score: 98, idUsuarioWhatsapp: "573998887766" },
      // Mismo dueño -> auto-match bloqueado
      { id: 2, matchId: 9002, score: 97, idUsuarioWhatsapp: "573159990011" },
      // Miembro G1 #1 (@lid) con 2 matches consolidados en 1 tarjeta
      { id: 3, matchId: 9003, score: 96, idUsuarioWhatsapp: "573101110001", origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      { id: 4, matchId: 9004, score: 90, idUsuarioWhatsapp: "573101110001", origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      // Miembro G1 #2 (ficha publicada efectivamente en Grupo 1)
      { id: 5, matchId: 9005, score: 93, idUsuarioWhatsapp: "573101110002", origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      // Miembro G1 #3 (ficha publicada efectivamente en Grupo 1)
      { id: 6, matchId: 9006, score: 91, idUsuarioWhatsapp: "573101110003", origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      // Miembro G1 #4 -> excede el tope de 3 alertas por ingreso
      { id: 7, matchId: 9007, score: 89, idUsuarioWhatsapp: "573101110004", origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
    ];

    const dispatchedCount = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: incomingExternalProperty,
      matches,
    });

    expect(dispatchedCount).toBe(3);
    expect(sent).toHaveLength(3);

    // Primera alerta: miembro #1 resuelto a @lid con sus 2 códigos consolidados y cero datos de contraparte externa
    expect(sent[0].mentions).toEqual(["248912345678901@lid"]);
    expect(sent[0].matchCodes).toEqual(["#M9003", "#M9004"]);
    expect(sent[0].isCounterpartAlert).toBe(true);
    expect(sent[0].text).toContain("@248912345678901");
    expect(sent[0].text).toContain("nueva Oferta");
    expect(sent[0].text).toContain("tu Demanda vigente");
    expect(sent[0].text).toContain("📍 Chicó");
    expect(sent[0].text).toContain("💰 $640.000.000 COP");
    expect(sent[0].text).not.toContain("3159990011");
    expect(sent[0].text).not.toContain("Captador Externo");
    expect(sent[0].text).not.toContain("Grupo Secreto Externo");

    // Segunda ejecución inmediata con los mismos matchIds -> deduplicada (0 envíos nuevos)
    const duplicateRun = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: incomingExternalProperty,
      matches,
    });
    expect(duplicateRun).toBe(0);

    // Si el ingreso proviene del propio Grupo 1 -> candado anti-bypass bloquea disparo de contraparte
    const group1Blocked = await dispatchGroup1CounterpartMatchAlertsIfEligible({
      isIncomingProperty: true,
      incomingRecord: {
        ...incomingExternalProperty,
        id: 8002,
        origenId: VECY_OFFICIAL_GROUPS.grupo1.id,
      },
      matches: [{ id: 8, matchId: 9099, score: 95, idUsuarioWhatsapp: "573101110002" }],
    });
    expect(group1Blocked).toBe(0);

    // Validación directa de buildGroup1CounterpartMatchAlertPayload con demanda externa vs oferta miembro G1
    const builtDirect = buildGroup1CounterpartMatchAlertPayload({
      isIncomingProperty: false,
      incomingRecord: {
        id: 8100,
        name: "Busco local Chapinero",
        zonaDeseada: "Chapinero",
        presupuestoMax: "450000000",
        idUsuarioWhatsapp: "573150009999",
      },
      memberRecordMatches: [{ id: 9, matchId: 9100, score: 94, origenId: VECY_OFFICIAL_GROUPS.grupo1.id }],
      memberWhatsappId: "573101110001",
      groupParticipants,
    });
    expect(builtDirect).not.toBeNull();
    expect(builtDirect!.text).toContain("nueva Demanda");
    expect(builtDirect!.text).toContain("tu Oferta vigente");
    expect(builtDirect!.mentions).toEqual(["248912345678901@lid"]);
  });

  it("4. Anti-bypass en Grupo 1: dispatchPostSaveMatchAndAlert pasa skipCounterpartGroup1Alert: true y no arroba a ambas puntas", async () => {
    const findPropSpy = vi.fn(async () => [
      { id: 301, matchId: 9501, score: 91, name: "Demanda", idUsuarioWhatsapp: "573134445566" },
    ]);
    const findReqSpy = vi.fn(async () => [
      { id: 302, matchId: 9502, score: 90, name: "Oferta", idUsuarioWhatsapp: "573134445566" },
    ]);
    const alertSpy = vi.fn(async () => true);

    await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: { id: 991, name: "Apto Grupo 1" },
      publisherJid: "573001112233@s.whatsapp.net",
      publisherName: "Agente A",
      deps: {
        findMatchesForProperty: findPropSpy,
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: alertSpy,
      },
    });

    expect(findPropSpy).toHaveBeenCalledWith(991, expect.objectContaining({ skipCounterpartGroup1Alert: true }));
    expect(alertSpy).toHaveBeenCalledTimes(1);

    await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: false,
      savedRecord: { id: 992, name: "Demanda Grupo 1" },
      publisherJid: "573001112233@s.whatsapp.net",
      publisherName: "Agente A",
      deps: {
        findMatchesForProperty: findPropSpy,
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: alertSpy,
      },
    });

    expect(findReqSpy).toHaveBeenCalledWith(992, expect.objectContaining({ skipCounterpartGroup1Alert: true }));
    expect(alertSpy).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("avisa al miembro que republica fuera (oferta=%s) y omite el mismo código desde el recorrido directo", async isProperty => {
    const groupId = VECY_OFFICIAL_GROUPS.grupo1.id;
    const member = "573000001011@s.whatsapp.net";
    const counterpart = "573000001012@s.whatsapp.net";
    const source = vi.spyOn(group1Audit, "hasRecentGroup1Publication").mockResolvedValue(true);
    const audit = vi.spyOn(group1Audit, "recordGroup1MatchAudit").mockResolvedValue(undefined);
    let notifications = 0;
    registerGroup1MatchAlertSender(async (targetId, build) => {
      expect(targetId).toBe(groupId);
      const payload = build([{ id: member }]);
      if (!payload) return null;
      expect(payload.mentions).toEqual([member]);
      expect(payload.matchCodes).toEqual(["#M99001"]);
      expect(payload.text).toContain(isProperty ? "tu Oferta" : "tu Demanda");
      expect(payload.text).not.toContain(counterpart.split("@")[0]);
      expect(payload.text).not.toContain("contacto@ejemplo.test");
      notifications++;
      return "recibo-republicacion-ficticia";
    });
    const record = { id: 9902, idUsuarioWhatsapp: member, origenId: "otro-grupo@g.us", name: "Ficha ficticia" };
    const matches = [
      { matchId: 99001, score: 85.01, idUsuarioWhatsapp: counterpart, name: "Ficha de prueba contacto@ejemplo.test" },
      { matchId: 99003, score: 84.99, idUsuarioWhatsapp: counterpart },
    ];
    expect(await dispatchGroup1CounterpartMatchAlertsIfEligible({ isIncomingProperty: isProperty, incomingRecord: record, matches })).toBe(1);
    expect(source).toHaveBeenCalledWith(isProperty, record);
    expect(await dispatchGroup1MatchAlertIfEligible({ groupId, isProperty, savedRecord: record, matches, publisherJid: member })).toBe(false);
    expect(notifications).toBe(1);
    expect(audit).toHaveBeenCalledWith({ listingId: 9902, kind: isProperty ? "offer" : "requirement", source: "external", matchIds: [99001], sentCount: 1, status: "sent" });
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ status: "duplicate", sentCount: 0 }));
  });

  it("5. Garantiza citado selectivo (!isCounterpartAlert), invalidación inmediata en Mesa de Coincidencias y silencio en batch admin", () => {
    const fakeMsg = { key: { id: "MSG_ORIG_1", remoteJid: VECY_OFFICIAL_GROUPS.grupo1.id } };

    // Alerta inmediata del publicador SÍ cita el mensaje original
    expect(
      resolveQuotedForGroup1MatchAlert(
        { isCounterpartAlert: false, publisherJid: "248912345678901@lid" },
        () => fakeMsg,
      ),
    ).toBe(fakeMsg);

    // Alerta bidireccional de contraparte NO cita mensaje ajeno
    expect(
      resolveQuotedForGroup1MatchAlert(
        { isCounterpartAlert: true, publisherJid: "248912345678901@lid" },
        () => fakeMsg,
      ),
    ).toBeUndefined();

    // Verifica suscripción real en server/routers/janIA.ts a match:created y match:updated
    const janIaRouterSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routers/janIA.ts"),
      "utf-8",
    );
    expect(janIaRouterSrc).toContain('vrifEvents.on("match:created"');
    expect(janIaRouterSrc).toContain('vrifEvents.on("match:updated"');
    expect(janIaRouterSrc).toContain("invalidateAdminMatchesCache()");
    expect(typeof vrifEvents.emit).toBe("function");

    // Verifica citado en registerGroup1MatchAlertSender dentro de whatsapp-match.ts
    const waMatchSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/whatsapp-match.ts"),
      "utf-8",
    );
    expect(waMatchSrc).toContain("resolveQuotedForGroup1MatchAlert");
    expect(waMatchSrc).toContain("...(quotedMsg ? { quoted: quotedMsg } : {})");

    // Verifica que executeMatchEngine(null, null) pasa skipCounterpartGroup1Alert: true
    const matchingSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/matching.ts"),
      "utf-8",
    );
    expect(matchingSrc).toContain("findMatchesForProperty(p.id, { skipCounterpartGroup1Alert: true })");
    expect(matchingSrc).toContain("dispatchGroup1CounterpartMatchAlertsIfEligible");
  });
});
