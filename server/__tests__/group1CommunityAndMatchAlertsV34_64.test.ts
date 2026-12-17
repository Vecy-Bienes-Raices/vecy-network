import { afterEach, describe, expect, it, vi } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import { evaluateGroupModerationPolicy } from "../_core/jania/groupModerationService";
import {
  GROUP1_WELCOME_BATCH_SIZE,
  buildGroup1BatchWelcomeMessage,
  buildGroup1MatchAlertPayload,
  buildMuteGroupNotificationsTutorialMessage,
  classifyGroup1DirectMentionIntent,
  detectGroupNotificationComplaint,
  dispatchGroup1MatchAlertIfEligible,
  enqueueGroup1NewParticipants,
  formatGroup1SearchResults,
  handleGroup1DirectMention,
  registerGroup1MatchAlertSender,
  resetGroup1CommunityStateForTests,
} from "../_core/jania/group1CommunityService";

describe("v34.64: Grupo 1 24/7 — Enlaces nuevos, Alertas MATCH, Buscador @JanIA, Bienvenida x10 y Tutorial Silenciar ($0 COP)", () => {
  afterEach(() => {
    resetGroup1CommunityStateForTests();
  });

  it("permite reintentar una alerta sin recibo y omite el tercer intento después del despacho", async () => {
    const send = vi.fn()
      .mockImplementationOnce(async (_groupId, buildPayload) => { buildPayload(); return null; })
      .mockImplementationOnce(async (_groupId, buildPayload) => buildPayload() ? "recibo-demo" : null);
    registerGroup1MatchAlertSender(send);
    const input = {
      groupId: VECY_OFFICIAL_GROUPS.grupo1.id,
      isProperty: true,
      savedRecord: { id: 4497, name: "Oferta ficticia" },
      matches: [{ matchId: 6491, score: 85, name: "Requerimiento ficticio" }],
      publisherJid: "99901@lid",
    };
    expect(await dispatchGroup1MatchAlertIfEligible(input)).toBe(false);
    expect(await dispatchGroup1MatchAlertIfEligible(input)).toBe(true);
    expect(await dispatchGroup1MatchAlertIfEligible(input)).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("reserva el mismo código mientras dos publicaciones activan el aviso al mismo tiempo", async () => {
    let releaseSend!: () => void;
    let reportStarted!: () => void;
    const sending = new Promise<void>(resolve => { reportStarted = resolve; });
    const blocked = new Promise<void>(resolve => { releaseSend = resolve; });
    const sender = vi.fn(async (_group, makePayload) => {
      expect(makePayload()?.matchCodes).toEqual(["#M99008"]);
      reportStarted();
      await blocked;
      return "recibo-ficticio";
    });
    registerGroup1MatchAlertSender(sender);
    const input = {
      groupId: VECY_OFFICIAL_GROUPS.grupo1.id,
      matches: [{ matchId: 99008, score: 85 }],
      publisherJid: "997711@lid",
    };
    const fromDemand = dispatchGroup1MatchAlertIfEligible({ ...input, isProperty: false, savedRecord: { id: 901 } });
    await sending;
    try {
      expect(await dispatchGroup1MatchAlertIfEligible({ ...input, isProperty: true, savedRecord: { id: 902 } })).toBe(false);
    } finally {
      releaseSend();
    }
    expect(await fromDemand).toBe(true);
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it("1. Verifica los 3 enlaces oficiales nuevos y permite compartirlos en moderación mientras borra enlaces externos", () => {
    expect(VECY_OFFICIAL_GROUPS.grupo1.inviteLink).toBe("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");
    expect(VECY_OFFICIAL_GROUPS.grupo2.inviteLink).toBe("https://chat.whatsapp.com/KpH8Ty80idk5C7PM87R1ae");
    expect(VECY_OFFICIAL_GROUPS.grupo3.inviteLink).toBe("https://chat.whatsapp.com/LtismPxGug1FxBvOHdjQCM");

    const allowOfficialLink = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Comparte con colegas este enlace oficial https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(allowOfficialLink.shouldDelete).toBe(false);

    const blockExternalLink = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Únete a mi nuevo grupo inmobiliario https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(blockExternalLink.action).toBe("DELETE_AND_WARN");
    expect(blockExternalLink.shouldDelete).toBe(true);
  });

  it("2. Elimina tarjetas festivas, saludos navideños o de fin de año sin afectar ofertas inmobiliarias reales", () => {
    const festive = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Feliz Navidad y Próspero Año Nuevo colegas, muchas bendiciones en esta nochebuena",
      hasVideo: false,
      hasImageOrDoc: true,
      participantJid: "573002223344@s.whatsapp.net",
    });
    expect(festive.action).toBe("DELETE_AND_WARN");
    expect(festive.shouldDelete).toBe(true);

    const realListing = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "SE VENDE APARTAMENTO EN CEDRITOS Bogotá 85 m2 3 alcobas 2 baños garaje $480.000.000 negociables.",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573002223344@s.whatsapp.net",
    });
    expect(realListing.action).toBe("ALLOW");
    expect(realListing.shouldDelete).toBe(false);
  });

  it("3. Detecta quejas de volumen de notificaciones y entrega tutorial de silenciar (Android/iPhone) sin falsos positivos", () => {
    expect(detectGroupNotificationComplaint("A esta hora escribiendo, muchos mensajes y me saturan el celular")).toBe(true);
    expect(detectGroupNotificationComplaint("Cómo silencio las notificaciones de este grupo?")).toBe(true);
    expect(detectGroupNotificationComplaint("Arriendo apartamento en Chapinero 2 alcobas $2.500.000")).toBe(false);

    const tutorial = buildMuteGroupNotificationsTutorialMessage("573105556677@s.whatsapp.net", "Carlos");
    expect(tutorial).toContain("@573105556677");
    expect(tutorial).toContain("Android");
    expect(tutorial).toContain("iPhone");
    expect(tutorial).toContain("Siempre");
    expect(tutorial).toContain("24/7");
  });

  it("4. Responde menciones @JanIA en Grupo 1: comisiones 40/20/40 vs 50/50 directos, buscador blindado y redirección cordial", async () => {
    expect(classifyGroup1DirectMentionIntent("@JanIA cómo manejan la comisión 40/20/40 y directos?")).toBe("COMMISSION_RULES");
    expect(classifyGroup1DirectMentionIntent("@JanIA no recuerdo un apartamento en Cedritos de 480 millones")).toBe("SEARCH_LISTING");
    expect(classifyGroup1DirectMentionIntent("@JanIA qué es el código de match?")).toBe("MATCH_EXPLANATION");

    const commissionRes = await handleGroup1DirectMention({
      text: "@JanIA cómo funciona la comisión en propiedades directas vs alianzas?",
      participantJid: "573112223344@s.whatsapp.net",
    });
    expect(commissionRes.shouldDeleteUserMessage).toBe(false);
    expect(commissionRes.replyText).toContain("40 / 20 / 40");
    expect(commissionRes.replyText).toContain("50 / 50");
    expect(commissionRes.replyText).toContain("https://vecygroup.com/terminos-y-condiciones");

    const searchFormatted = formatGroup1SearchResults(
      [
        {
          kind: "OFERTA",
          code: "#O501",
          id: 501,
          title: "Apartamento Cedritos 85m2",
          propertyType: "apartment",
          transactionType: "venta",
          location: "Cedritos, Bogotá",
          priceLabel: "$480.000.000 COP",
          summary: "Lindo apto en Cedritos contacto 3109998877 correo agente@externo.com",
        },
      ],
      "apto en cedritos",
      "573112223344@s.whatsapp.net",
    );
    expect(searchFormatted).toContain("#O501");
    expect(searchFormatted).toContain("+57 316 656 9719");
    expect(searchFormatted).not.toContain("3109998877");
    expect(searchFormatted).not.toContain("agente@externo.com");

    const searchRes = await handleGroup1DirectMention({
      text: "@JanIA búscame un apartamento en Cedritos",
      participantJid: "573112223344@s.whatsapp.net",
      searchFn: async () => [
        {
          kind: "OFERTA",
          code: "#O777",
          id: 777,
          title: "Apartamento Cedritos",
          propertyType: "apartment",
          transactionType: "venta",
          location: "Cedritos, Bogotá",
          priceLabel: "$480.000.000 COP",
          summary: "3 alcobas, 2 baños",
        },
      ],
    });
    expect(searchRes.intent).toBe("SEARCH_LISTING");
    expect(searchRes.replyText).toContain("#O777");
    expect(searchRes.shouldDeleteUserMessage).toBe(false);

    const legalRedirectRes = await handleGroup1DirectMention({
      text: "@JanIA cómo calculo la retención en la fuente de una escritura?",
      participantJid: "573112223344@s.whatsapp.net",
    });
    expect(legalRedirectRes.intent).toBe("REDIRECT_OTHER_QUERY");
    expect(legalRedirectRes.shouldDeleteUserMessage).toBe(false);
    expect(legalRedirectRes.replyText).toContain(VECY_OFFICIAL_GROUPS.grupo2.inviteLink);
  });

  it("5. Consolida alertas MATCH (>=85%) en 1 tarjeta con códigos #M..., menciones azules seguras y cero teléfonos externos", async () => {
    const payload = buildGroup1MatchAlertPayload({
      isProperty: true,
      savedRecord: { id: 901, name: "Apto en Cedritos 3 alcobas", zone: "Cedritos" },
      publisherJid: "573121112233@s.whatsapp.net",
      groupParticipants: [
        { id: "573121112233@s.whatsapp.net" },
        { id: "573134445566@s.whatsapp.net" },
      ],
      matches: [
        {
          matchId: 8801,
          score: 94,
          name: "Cliente busca apto Cedritos llamar a 3158889900",
          zonaDeseada: "Cedritos",
          presupuestoMax: 500000000,
          idUsuarioWhatsapp: "573134445566",
        },
        {
          matchId: 8802,
          score: 88,
          name: "Inversionista norte WhatsApp wa.me/573187776655",
          zonaDeseada: "Usaquén",
          presupuestoMax: 520000000,
          idUsuarioWhatsapp: "573187776655", // Externo, no está en Grupo 1
        },
        {
          matchId: 8803,
          score: 79, // Debajo de 85%, debe filtrarse
          name: "No debe salir",
          idUsuarioWhatsapp: "573000000000",
        },
      ],
    });

    expect(payload).not.toBeNull();
    expect(payload!.matchCodes).toEqual(["#M8801", "#M8802"]);
    expect(payload!.text).toContain("@573121112233");
    expect(payload!.text).not.toContain("@573134445566");
    expect(payload!.text).not.toContain("573134445566");
    expect(payload!.text).toContain("Contraparte verificada en Red VECY");
    expect(payload!.text).not.toContain("@573187776655");
    expect(payload!.text).not.toContain("3158889900");
    expect(payload!.text).not.toContain("573187776655");
    expect(payload!.text).toContain("+57 316 656 9719");
    expect(payload!.text).toContain("40/20/40");
    expect(payload!.text).toContain("50/50");
    expect(payload!.mentions).toContain("573121112233@s.whatsapp.net");
    expect(payload!.mentions).not.toContain("573134445566@s.whatsapp.net");

    let dispatchedCount = 0;
    registerGroup1MatchAlertSender(async (_groupId, buildPayload) => {
      dispatchedCount++;
      return buildPayload() ? "recibo-ficticio-1" : null;
    });
    const first = await dispatchGroup1MatchAlertIfEligible({
      groupId: VECY_OFFICIAL_GROUPS.grupo1.id,
      isProperty: true,
      savedRecord: { id: 901, name: "Apto" },
      matches: [{ matchId: 8801, score: 94, name: "Req", idUsuarioWhatsapp: "573134445566" }],
      publisherJid: "573121112233@s.whatsapp.net",
    });
    const duplicate = await dispatchGroup1MatchAlertIfEligible({
      groupId: VECY_OFFICIAL_GROUPS.grupo1.id,
      isProperty: true,
      savedRecord: { id: 901, name: "Apto" },
      matches: [{ matchId: 8801, score: 94, name: "Req", idUsuarioWhatsapp: "573134445566" }],
      publisherJid: "573121112233@s.whatsapp.net",
    });
    expect(first).toBe(true);
    expect(duplicate).toBe(false);
    expect(dispatchedCount).toBe(1);
  });

  it("6. Acumula ingresos en Grupo 1 y dispara bienvenida consolidada al completar exactamente 10 nuevos miembros", async () => {
    expect(GROUP1_WELCOME_BATCH_SIZE).toBe(10);

    // 9 miembros + 1 duplicado + cuenta del bot -> NO debe disparar aún
    const firstNine = [
      "573001000001@s.whatsapp.net",
      "573001000002@s.whatsapp.net",
      "573001000003@s.whatsapp.net",
      "573001000004@s.whatsapp.net",
      "573001000005@s.whatsapp.net",
      "573001000006@s.whatsapp.net",
      "573001000007@s.whatsapp.net",
      "573001000008@s.whatsapp.net",
      "573001000009@s.whatsapp.net",
      "573001000001@s.whatsapp.net", // duplicado
      "573192919978@s.whatsapp.net", // bot
    ];
    const r1 = await enqueueGroup1NewParticipants(firstNine);
    expect(r1.shouldSendWelcome).toBe(false);
    expect(r1.pendingCount).toBe(9);

    // Ingresa el #10
    const r2 = await enqueueGroup1NewParticipants(["573001000010@s.whatsapp.net"]);
    expect(r2.shouldSendWelcome).toBe(true);
    expect(r2.batchJids).toHaveLength(10);
    expect(r2.pendingCount).toBe(0);

    const welcome = buildGroup1BatchWelcomeMessage(r2.batchJids, {
      activeOffersCount: 42,
      activeRequirementsCount: 19,
    });
    expect(welcome.mentions).toHaveLength(10);
    expect(welcome.text).toContain("@573001000001");
    expect(welcome.text).toContain("@573001000010");
    expect(welcome.text).toContain("42 Ofertas");
    expect(welcome.text).toContain("19 Demandas");
    expect(welcome.text).toContain("https://vecygroup.com/ofertas");
    expect(welcome.text).toContain("https://vecygroup.com/demandas");
    expect(welcome.text).toContain("40 / 20 / 40");
    expect(welcome.text).toContain("50 / 50");
  });
});
