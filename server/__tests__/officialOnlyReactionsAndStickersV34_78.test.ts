import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  janiaMatchBot,
  shouldAllowGroupReactionOrSticker,
} from "../_core/whatsapp-match";

describe("v34.78: Reacciones y stickers 3D exclusivos para grupos oficiales y DM ($0 COP)", () => {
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

  it("3. Verifica que GROUP-STICKER y FAST-REACT exigen isOfficialGroup y preservan DM-STICKER + visión", () => {
    const src = fs.readFileSync("server/_core/whatsapp-match.ts", "utf-8");
    expect(src).toContain("if (isOfficialGroup && groupStickerBuffer && Buffer.isBuffer(groupStickerBuffer))");
    expect(src).toContain("if (isOfficialGroup && fastEmoji && chatId !== this.buzonGroupId)");
    expect(src).toContain("[DM-STICKER]");
    expect(src).toContain("extractFlyerVisionSafely");
  });
});
