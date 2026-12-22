import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  JaniaMatchBot,
  janiaMatchBot,
  shouldAllowGroupReactionOrSticker,
} from "../_core/whatsapp-match";

describe("v34.78: Reacciones y stickers 3D exclusivos para grupos oficiales y DM ($0 COP)", () => {
  it("responde sobre la ficha al llamarla en Grupo 1 y redirige en los Grupos 2 y 3", async () => {
    const bot = new JaniaMatchBot({ isWorkerOnly: true });
    const send = vi.spyOn(bot, "queuedSend").mockResolvedValue(undefined);
    vi.spyOn(bot as any, "logToDb").mockResolvedValue(undefined);
    vi.spyOn(bot as any, "getCachedGroupMetadata").mockResolvedValue({ participants: [] });
    bot.sock = { sendPresenceUpdate: vi.fn().mockResolvedValue(undefined) };
    const publisher = "573000000002@s.whatsapp.net";
    const ask = (group: string, text: string) => (bot as any).handleDirectGroupQuestion({
      key: { remoteJid: group, participant: publisher, id: "listing-question", fromMe: false },
      message: { extendedTextMessage: { text, contextInfo: {
        quotedMessage: { conversation: "Busco apartamento amoblado de dos alcobas en Rosales. Presupuesto de acuerdo al mercado." },
      } } },
    }, group, publisher, text);

    await ask(VECY_OFFICIAL_GROUPS.grupo1.id, "¿Qué le falta a mi requerimiento para que JanIA lo lea?");
    expect(send).not.toHaveBeenCalled();
    await ask(VECY_OFFICIAL_GROUPS.grupo1.id, "@JanIA, ¿qué le falta a mi requerimiento?");
    expect(send).toHaveBeenCalledWith(VECY_OFFICIAL_GROUPS.grupo1.id, expect.stringContaining("compra o para arriendo"), expect.anything());
    for (const group of [VECY_OFFICIAL_GROUPS.grupo2.id, VECY_OFFICIAL_GROUPS.grupo3.id]) {
      await ask(group, "¿Dónde puedo registrar una oferta?");
      expect(send).toHaveBeenCalledWith(group, expect.stringMatching(/Grupo 1[\s\S]*chat web/), expect.anything());
    }
  });

  it("guarda silencio automático en un grupo externo aunque alguien mencione a JanIA", async () => {
    const externalGroup = "120363999888777666@g.us";
    const bot = new JaniaMatchBot({ isWorkerOnly: true });
    const sendMessage = vi.fn().mockResolvedValue({ key: { id: "test-sent" } });
    const sendPresenceUpdate = vi.fn();
    bot.sock = { sendMessage, sendPresenceUpdate };
    bot.isReady = true;
    const inbound = {
      key: { remoteJid: externalGroup, id: "test-inbound", fromMe: false },
      message: { conversation: "@JanIA, ¿me ayudas?" },
    };
    await (bot as any).handleDirectGroupQuestion(
      inbound, externalGroup, "573000000001@s.whatsapp.net", inbound.message.conversation,
    );
    await expect(bot.queuedSend(externalGroup, "Automático", {
      allowGroupMessage: true, allowExternalGroupResponse: true, skipDelay: true,
    })).resolves.toBeUndefined();
    await expect(bot.sendPollToGroup("Prueba", ["Sí", "No"], externalGroup)).resolves.toBe(false);
    await expect(bot.sendLocationPin(externalGroup)).resolves.toBe(false);
    await expect(bot.sendContactCard(externalGroup)).resolves.toBe(false);
    await expect(bot.sendEventMessage(externalGroup, { name: "Prueba", startTime: 1 })).resolves.toBe(false);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(sendPresenceUpdate).not.toHaveBeenCalled();

    await bot.queuedSend(VECY_OFFICIAL_GROUPS.grupo1.id, "Aviso ficticio #M42", { skipDelay: true });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(VECY_OFFICIAL_GROUPS.grupo1.id, expect.objectContaining({
      text: "Aviso ficticio #M42",
    }), expect.anything());

    const manual = await bot.sendAdminInboxMessage(externalGroup, "Mensaje humano ficticio", {
      adminEmail: "admin@example.test",
      activateTakeover: false,
      allowExternalGroup: true,
    });
    expect(manual).toBeTruthy();
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it("1. shouldAllowGroupReactionOrSticker permite los 3 grupos oficiales y DMs privados, y bloquea grupos externos", () => {
    expect(shouldAllowGroupReactionOrSticker(VECY_OFFICIAL_GROUPS.grupo1.id)).toBe(true);
    expect(shouldAllowGroupReactionOrSticker(VECY_OFFICIAL_GROUPS.grupo2.id)).toBe(true);
    expect(shouldAllowGroupReactionOrSticker(VECY_OFFICIAL_GROUPS.grupo3.id)).toBe(true);

    expect(shouldAllowGroupReactionOrSticker("573166569719@s.whatsapp.net")).toBe(true);
    expect(shouldAllowGroupReactionOrSticker("167108705018103@lid")).toBe(true);

    expect(shouldAllowGroupReactionOrSticker("120363999888777666@g.us")).toBe(false);
    expect(shouldAllowGroupReactionOrSticker("")).toBe(false);
  });

  it("2. safeReact omite enviar reacciones a grupos externos sin llamar a sock.sendMessage", async () => {
    const bot: any = janiaMatchBot;
    const prevSock = bot.sock;
    const prevReady = bot.isReady;
    const sendSpy = vi.fn().mockResolvedValue({ key: { id: "react-ok" } });
    bot.sock = { sendMessage: sendSpy };
    bot.isReady = true;

    try {
      await bot.safeReact(
        "120363999888777666@g.us",
        { id: "MSG-EXT-1", remoteJid: "120363999888777666@g.us", fromMe: false },
        "👍",
        "TEST-EXT",
      );
      expect(sendSpy).not.toHaveBeenCalled();

      await bot.safeReact(
        VECY_OFFICIAL_GROUPS.grupo1.id,
        { id: "MSG-OF-1", remoteJid: VECY_OFFICIAL_GROUPS.grupo1.id, fromMe: false },
        "👍",
        "TEST-OF",
      );
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        VECY_OFFICIAL_GROUPS.grupo1.id,
        expect.objectContaining({
          react: expect.objectContaining({ text: "👍" }),
        }),
      );
    } finally {
      bot.sock = prevSock;
      bot.isReady = prevReady;
    }
  });

  it("confirma registros comerciales en Grupo 1 y externos, sin enviar reacciones de moderación fuera", async () => {
    const external = "120363999888777666@g.us";
    const bot = new JaniaMatchBot({ isWorkerOnly: true }) as any;
    const sendMessage = vi.fn().mockResolvedValue({});
    bot.sock = { sendMessage };
    bot.isReady = true;
    bot.MIN_REACTION_INTERVAL_MS = 0;
    const confirm = (chat: string, id: string, result: object) =>
      bot.reactToGroupListing(chat, { id, remoteJid: chat }, result, "TEST");

    await confirm(external, "unparsed", { classification: "INMUEBLE", inserted: false, reactionEmoji: "👍" });
    await confirm(external, "moderation", { classification: "VIOLACION_DE_NORMAS", reactionEmoji: "🚫" });
    expect(sendMessage).not.toHaveBeenCalled();
    await confirm(external, "saved-1", { inserted: true, savedId: 1, savedType: "property", extractedData: { transactionType: "arriendo" } });
    await confirm(VECY_OFFICIAL_GROUPS.grupo1.id, "saved-2", { inserted: true, savedId: 2, savedType: "requirement", extractedData: { transactionType: "venta_permuta" } });
    await confirm(external, "saved-1", { inserted: true, savedId: 1, savedType: "property", extractedData: { transactionType: "arriendo" } });
    expect(sendMessage.mock.calls.map(([chat, message]) => [chat, message.react.text])).toEqual([
      [external, "🗝️"],
      [VECY_OFFICIAL_GROUPS.grupo1.id, "🔁"],
    ]);
  });

  it("3. Verifica que GROUP-STICKER y FAST-REACT exigen isOfficialGroup y preservan DM-STICKER + visión", () => {
    const src = fs.readFileSync("server/_core/whatsapp-match.ts", "utf-8");
    expect(src).toContain("if (isOfficialGroup && groupStickerBuffer && Buffer.isBuffer(groupStickerBuffer))");
    expect(src).toContain("if (isOfficialGroup && fastEmoji && chatId !== this.buzonGroupId && !this.isGroup1ListingChat(chatId))");
    expect(src).toContain("[DM-STICKER]");
    expect(src).toContain("extractFlyerVisionSafely");
  });
});
