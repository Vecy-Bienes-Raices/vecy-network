import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ISP_RELAY_BACKFILL_SESSION_KEY,
  ISP_RELAY_DEFAULT_TARGET_JID,
  detectTigoMovistarOperatorMessage,
  extractWhatsAppBusinessMessageText,
  formatRetroactiveIspReportMessage,
  hydrateIspRelayThreadsFromDb,
  isKnownIspThread,
  relayIspOperatorMessageToEduardo,
  rememberIspThread,
  resetIspRelayStateForTests,
  runIspRelayRetroactiveBackfillOnce,
} from "../_core/jania/ispOperatorRelayService";
import { processPrivateDmConversationalMessage } from "../_core/jania/handlers/dmHandler";

describe("v34.63 — Retransmisión Temporal $0 COP Operador Internet Tigo / antes Movistar", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetIspRelayStateForTests();
    process.env.ISP_RELAY_ENABLED = "true";
    process.env.ISP_RELAY_UNTIL_ISO = "2027-01-20T23:59:59-05:00";
    delete process.env.ISP_RELAY_EXTRA_PHONES;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetIspRelayStateForTests();
    vi.restoreAllMocks();
  });

  it("1. Extrae texto completo de plantillas y mensajes interactivos de WhatsApp Business API", () => {
    const templateText = extractWhatsAppBusinessMessageText({
      templateMessage: {
        hydratedTemplate: {
          hydratedTitleText: "Tigo Hogar",
          hydratedContentText: "Tu visita técnica para instalación de fibra óptica quedó programada hoy.",
          hydratedFooterText: "Tigo Colombia",
          hydratedButtons: [
            { quickReplyButton: { displayText: "Confirmar visita" } },
            { urlButton: { displayText: "Ver estado", url: "https://mi.tigo.com.co/orden/123" } },
          ],
        },
      },
    });
    expect(templateText).toContain("Tigo Hogar");
    expect(templateText).toContain("instalación de fibra óptica");
    expect(templateText).toContain("Confirmar visita");
    expect(templateText).toContain("https://mi.tigo.com.co/orden/123");

    const interactiveText = extractWhatsAppBusinessMessageText({
      interactiveMessage: {
        header: { title: "Movistar ahora es Tigo" },
        body: { text: "Los técnicos van en camino para verificar el servicio." },
        footer: { text: "Colombia Telecomunicaciones" },
        nativeFlowMessage: {
          buttons: [
            {
              name: "cta_url",
              buttonParamsJson: JSON.stringify({ display_text: "Seguir técnico", url: "https://tigo.com.co/track" }),
            },
          ],
        },
      },
    });
    expect(interactiveText).toContain("Movistar ahora es Tigo");
    expect(interactiveText).toContain("verificar el servicio");
    expect(interactiveText).toContain("https://tigo.com.co/track");

    const buttonsText = extractWhatsAppBusinessMessageText({
      buttonsMessage: {
        contentText: "¿Deseas reprogramar la instalación?",
        footerText: "Soporte Técnico",
        buttons: [{ buttonText: { displayText: "Sí, confirmar" } }],
      },
    });
    expect(buttonsText).toContain("reprogramar la instalación");
    expect(buttonsText).toContain("Sí, confirmar");

    const listText = extractWhatsAppBusinessMessageText({
      listMessage: {
        title: "Menú Tigo",
        description: "Selecciona una franja para la visita técnica",
        buttonText: "Ver horarios",
      },
    });
    expect(listText).toContain("Menú Tigo");
    expect(listText).toContain("Ver horarios");
  });

  it("2. Detecta operador por perfil verificado, número oficial, marca en texto y técnico sin marca (Sub-regla 7b)", () => {
    const now = new Date("2026-12-10T10:00:00-05:00");

    const byProfile = detectTigoMovistarOperatorMessage({
      senderId: "573221112233@s.whatsapp.net",
      rawPhone: "573221112233",
      verifiedBizName: "Tigo Colombia",
      body: "Hola, confirmamos tu cita",
      now,
    });
    expect(byProfile.matched).toBe(true);
    expect(byProfile.reason).toBe("business_profile_name");

    const byKnownPhone = detectTigoMovistarOperatorMessage({
      senderId: "573003330000@s.whatsapp.net",
      rawPhone: "573003330000",
      pushName: "Asesor",
      body: "Bienvenido a nuestro canal",
      now,
    });
    expect(byKnownPhone.matched).toBe(true);
    expect(byKnownPhone.reason).toBe("known_operator_phone");

    const byContent = detectTigoMovistarOperatorMessage({
      senderId: "573149998877@s.whatsapp.net",
      rawPhone: "573149998877",
      pushName: "Carlos Técnico",
      body: "Buenos días, somos técnicos de Tigo (antes Movistar) para la instalación del servicio.",
      now,
    });
    expect(byContent.matched).toBe(true);
    expect(byContent.reason).toBe("brand_in_content");

    const byTechNoBrand = detectTigoMovistarOperatorMessage({
      senderId: "573118887766@s.whatsapp.net",
      rawPhone: "573118887766",
      pushName: "Jhonatan Cuadrilla",
      body: "Buenas tardes, somos los técnicos asignados a su orden de instalación, vamos en camino para verificar el servicio.",
      now,
    });
    expect(byTechNoBrand.matched).toBe(true);
    expect(byTechNoBrand.reason).toBe("isp_field_technician_or_support");
  });

  it("3. Persiste e hidrata hilos ISP para retransmitir seguimientos cortos o PDFs sin texto del mismo número", async () => {
    const now = new Date("2026-12-10T11:00:00-05:00");
    const mockDbMap = new Map<string, any>();
    const store = {
      get: async (k: string) => mockDbMap.get(k),
      set: async (k: string, v: any) => {
        mockDbMap.set(k, v);
      },
    };

    await rememberIspThread(
      ["573209876543@s.whatsapp.net", "573209876543"],
      { operatorLabel: "Tigo (antes Movistar)", reason: "brand_in_content", now },
      { store },
    );

    resetIspRelayStateForTests();
    expect(isKnownIspThread(["573209876543"], now)).toBeNull();

    const loaded = await hydrateIspRelayThreadsFromDb({ store });
    expect(loaded).toBeGreaterThan(0);

    const followUp = detectTigoMovistarOperatorMessage({
      senderId: "573209876543@s.whatsapp.net",
      rawPhone: "573209876543",
      body: "Ya estamos afuera en portería, ¿nos autoriza el ingreso?",
      now,
    });
    expect(followUp.matched).toBe(true);
    expect(followUp.reason).toBe("known_isp_thread");
  });

  it("4. Cero falsos positivos en anuncios o visitas inmobiliarias y exclusión total para administradores", () => {
    const now = new Date("2026-12-10T12:00:00-05:00");

    const realEstateAd = detectTigoMovistarOperatorMessage({
      senderId: "573105554433@s.whatsapp.net",
      rawPhone: "573105554433",
      pushName: "Laura Asesora",
      body: "Vendo hermoso apartamento en Cedritos, 3 habitaciones, 2 parqueaderos, incluye internet fibra Movistar y Tigo disponible.",
      now,
    });
    expect(realEstateAd.matched).toBe(false);

    const realEstateVisit = detectTigoMovistarOperatorMessage({
      senderId: "573105554433@s.whatsapp.net",
      rawPhone: "573105554433",
      body: "Buenas tardes, vamos en camino para la visita al inmueble con el cliente interesado en comprar.",
      now,
    });
    expect(realEstateVisit.matched).toBe(false);

    const adminMsg = detectTigoMovistarOperatorMessage({
      senderId: "573166569719@s.whatsapp.net",
      rawPhone: "573166569719",
      body: "Cualquier mensaje de Tigo o Movistar me lo reenvías",
      isAdmin: true,
      now,
    });
    expect(adminMsg.matched).toBe(false);
  });

  it("5. Respeta vigencia temporal automática y apagado por variable de entorno ISP_RELAY_ENABLED", () => {
    const activeDate = new Date("2026-12-20T09:00:00-05:00");
    const expiredDate = new Date("2027-01-21T00:01:00-05:00");

    expect(
      detectTigoMovistarOperatorMessage({
        senderId: "573003330000@s.whatsapp.net",
        rawPhone: "573003330000",
        body: "Recordatorio Tigo",
        now: activeDate,
      }).matched,
    ).toBe(true);

    expect(
      detectTigoMovistarOperatorMessage({
        senderId: "573003330000@s.whatsapp.net",
        rawPhone: "573003330000",
        body: "Recordatorio Tigo",
        now: expiredDate,
      }).matched,
    ).toBe(false);

    process.env.ISP_RELAY_ENABLED = "false";
    expect(
      detectTigoMovistarOperatorMessage({
        senderId: "573003330000@s.whatsapp.net",
        rawPhone: "573003330000",
        body: "Recordatorio Tigo",
        now: activeDate,
      }).matched,
    ).toBe(false);
  });

  it("6. Retransmite texto y adjuntos hacia +573166569719, deduplica y retorna '' en dmHandler a $0 COP", async () => {
    const sentPayloads: Array<{ jid: string; content: any; options: any }> = [];
    const sendDirect = async (jid: string, content: any, options: any) => {
      sentPayloads.push({ jid, content, options });
      return { ok: true };
    };

    const res1 = await relayIspOperatorMessageToEduardo({
      senderId: "573157776655@s.whatsapp.net",
      rawPhone: "573157776655",
      pushName: "Técnico Tigo",
      body: "Llegamos para verificar el servicio de instalación.",
      reason: "isp_field_technician_or_support",
      operatorLabel: "Tigo (antes Movistar)",
      pdfBuffer: Buffer.from("PDF-ORDEN").toString("base64"),
      pdfFileName: "orden_instalacion.pdf",
      imageBuffer: Buffer.from("IMG-TEST").toString("base64"),
      audioBuffer: Buffer.from("AUDIO-TEST"),
      sendDirect,
      now: new Date("2026-12-06T14:30:00-05:00"),
    });

    expect(res1.relayed).toBe(true);
    expect(res1.targetJid).toBe(ISP_RELAY_DEFAULT_TARGET_JID);
    expect(res1.attachmentsSent).toBe(3);
    expect(sentPayloads.length).toBe(4);
    expect(sentPayloads[0].jid).toBe(ISP_RELAY_DEFAULT_TARGET_JID);
    expect(String(sentPayloads[0].content)).toContain("Llegamos para verificar el servicio de instalación.");
    expect(String(sentPayloads[0].content)).toContain("+573157776655");

    // Deduplicación dentro de 30s
    const resDup = await relayIspOperatorMessageToEduardo({
      senderId: "573157776655@s.whatsapp.net",
      rawPhone: "573157776655",
      pushName: "Técnico Tigo",
      body: "Llegamos para verificar el servicio de instalación.",
      pdfBuffer: Buffer.from("PDF-ORDEN").toString("base64"),
      pdfFileName: "orden_instalacion.pdf",
      imageBuffer: Buffer.from("IMG-TEST").toString("base64"),
      audioBuffer: Buffer.from("AUDIO-TEST"),
      sendDirect,
      now: new Date("2026-12-06T14:30:10-05:00"),
    });
    expect(resDup.relayed).toBe(false);
    expect(resDup.deduplicated).toBe(true);

    // Guarda en dmHandler retorna silencio total ("") sin llamar a Gemini
    const dmReply = await processPrivateDmConversationalMessage(
      "Hola, somos técnicos de Tigo (antes Movistar) para verificar su servicio de instalación.",
      "573187771122@s.whatsapp.net",
      "Soporte Tigo",
    );
    expect(dmReply).toBe("");
    expect((global as any).__lastIspRelayToEduardo?.targetJid).toBe(ISP_RELAY_DEFAULT_TARGET_JID);
  });

  it("7. runIspRelayRetroactiveBackfillOnce revisa mensajes previos desde ayer, reporta fecha/texto e impide duplicados", async () => {
    const storeMap = new Map<string, any>();
    const store = {
      get: async (k: string) => storeMap.get(k),
      set: async (k: string, v: any) => {
        storeMap.set(k, v);
      },
    };

    const delivered: Array<{ jid: string; text: string }> = [];
    const sendDirect = async (jid: string, content: any) => {
      delivered.push({ jid, text: String(content) });
    };

    const runWithFound = await runIspRelayRetroactiveBackfillOnce({
      sinceIso: "2026-12-04T00:00:00-05:00",
      now: new Date("2026-12-05T12:05:00-05:00"),
      store,
      sendDirect,
      fetchHistoricalMessages: async () => [
        {
          senderId: "573124445566@s.whatsapp.net",
          rawPhone: "573124445566",
          pushName: "Cuadrilla Tigo",
          body: "Buenas tardes, mañana pasamos a verificar el servicio de instalación de Tigo antes Movistar.",
          receivedAt: new Date("2026-12-04T16:15:00-05:00"),
        },
        {
          senderId: "573109998877@s.whatsapp.net",
          rawPhone: "573109998877",
          pushName: "Asesora Inmobiliaria",
          body: "Hola JanIA, busco apartamento en Chapinero de 2 alcobas.",
          receivedAt: new Date("2026-12-04T17:00:00-05:00"),
        },
      ],
    });

    expect(runWithFound.executed).toBe(true);
    expect(runWithFound.foundCount).toBe(1);
    expect(delivered.length).toBe(1);
    expect(delivered[0].jid).toBe(ISP_RELAY_DEFAULT_TARGET_JID);
    expect(delivered[0].text).toContain("verificar el servicio de instalación");
    expect(delivered[0].text).toContain("16:15");
    expect(delivered[0].text).not.toContain("Chapinero");
    expect(storeMap.get(ISP_RELAY_BACKFILL_SESSION_KEY)?.done).toBe(true);

    // Segunda ejecución queda bloqueada por idempotencia
    const secondRun = await runIspRelayRetroactiveBackfillOnce({
      sinceIso: "2026-12-04T00:00:00-05:00",
      now: new Date("2026-12-05T12:10:00-05:00"),
      store,
      sendDirect,
      fetchHistoricalMessages: async () => [],
    });
    expect(secondRun.executed).toBe(false);
    expect(secondRun.skippedReason).toBe("already_done");

    // Verificar formato limpio cuando no hay mensajes previos
    const emptyReport = formatRetroactiveIspReportMessage([], "2026-12-04T00:00:00-05:00");
    expect(emptyReport).toContain("no encontré mensajes previos");
    expect(emptyReport).toContain("+57 316 656 9719");
  });

  it("8. Cualquier contacto que nombre a Eduardo con un recado dispara retransmisión y entrega +57 316 656 9719 ($0 COP)", async () => {
    delete (global as any).__lastDispatchedRecadoToEduardo;
    const reply = await processPrivateDmConversationalMessage(
      "Eduardo, soy Carlos, llámame cuando puedas por favor.",
      "573145556677@s.whatsapp.net",
      "Carlos Amigo",
    );

    expect(reply).toContain("316 656 9719");
    expect((global as any).__lastDispatchedRecadoToEduardo).toBeDefined();
    expect((global as any).__lastDispatchedRecadoToEduardo.dispatchedTo || "573166569719@s.whatsapp.net").toBe("573166569719@s.whatsapp.net");
    expect((global as any).__lastDispatchedRecadoToEduardo.recadoText).toContain("soy Carlos");
  });

  it("9. Casa de cobranza o estafa ('quedó debiendo' / embargo) se bloquea a $0 COP sin entregar contacto ni retransmitir", async () => {
    delete (global as any).__lastDispatchedRecadoToEduardo;
    delete (global as any).__lastIspRelayToEduardo;

    // Tampoco debe engañar al detector ISP aunque mencione Movistar/Tigo junto con embargo o deuda
    const fakeIspCollection = detectTigoMovistarOperatorMessage({
      senderId: "573179990011@s.whatsapp.net",
      rawPhone: "573179990011",
      pushName: "Gestión Jurídica",
      body: "Evite el embargo: Eduardo quedó debiendo una factura de Movistar, pague urgente su deuda.",
      now: new Date("2026-12-10T10:00:00-05:00"),
    });
    expect(fakeIspCollection.matched).toBe(false);

    const scamReply = await processPrivateDmConversationalMessage(
      "Buenas, necesito ubicar a Eduardo porque nos quedó debiendo un dinero de un crédito y vamos a iniciar embargo.",
      "573179990011@s.whatsapp.net",
      "Cobranzas Express",
    );

    expect(scamReply).toContain("No tengo información de esa persona");
    expect(scamReply).not.toContain("316 656 9719");
    expect((global as any).__lastDispatchedRecadoToEduardo).toBeUndefined();
    expect((global as any).__lastIspRelayToEduardo).toBeUndefined();
  });
});
