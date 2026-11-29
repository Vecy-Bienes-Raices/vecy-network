import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  assertExternalGroupSendAllowed,
  buildInboxMessagePreview,
  classifyWhatsAppChatJid,
  normalizeInboundChatTitle,
} from "../_core/whatsappInboxService";
import { whatsappInboxRouter } from "../routers/whatsappInbox";
import { janiaMatchBot } from "../_core/whatsapp-match";
import { VECY_OFFICIAL_GROUPS, VECY_VERSION } from "../../shared/const";

const root = path.resolve(import.meta.dirname, "../..");

describe("v34.48 — Bandeja JanIA (WhatsApp Live) en /admin", () => {
  it("1. classifyWhatsAppChatJid distingue grupos oficiales VECY, grupos externos y DMs", () => {
    const g1 = classifyWhatsAppChatJid(VECY_OFFICIAL_GROUPS.grupo1.id, VECY_OFFICIAL_GROUPS.grupo1.name);
    expect(g1.chatType).toBe("official_group");
    expect(g1.officialGroupKey).toBe("grupo1");
    expect(g1.isGroup).toBe(true);
    expect(g1.normalizedPhone).toBeNull();

    const ext = classifyWhatsAppChatJid("120363999999999999@g.us", "Inmobiliarios Bogotá Norte");
    expect(ext.chatType).toBe("external_group");
    expect(ext.officialGroupKey).toBeNull();
    expect(ext.isGroup).toBe(true);

    const dm = classifyWhatsAppChatJid("3166569719@c.us");
    expect(dm.chatType).toBe("dm");
    expect(dm.isGroup).toBe(false);
    expect(dm.normalizedPhone).toBe("573166569719");
  });

  it("2. buildInboxMessagePreview y assertExternalGroupSendAllowed protegen Modo Ingesta Fantasma", () => {
    expect(buildInboxMessagePreview("", "audio")).toBe("[Nota de Voz]");
    expect(buildInboxMessagePreview("", "image")).toBe("[Imagen]");
    expect(buildInboxMessagePreview("   Hola   mundo   ", "text")).toBe("Hola mundo");
    expect(buildInboxMessagePreview("a".repeat(250), "text").length).toBe(180);

    expect(() => assertExternalGroupSendAllowed("external_group", false)).toThrow(
      /grupo externo/i,
    );
    expect(() => assertExternalGroupSendAllowed("external_group", undefined)).toThrow(
      /grupo externo/i,
    );
    expect(() => assertExternalGroupSendAllowed("external_group", true)).not.toThrow();
    expect(() => assertExternalGroupSendAllowed("official_group", false)).not.toThrow();
    expect(() => assertExternalGroupSendAllowed("dm", false)).not.toThrow();

    expect(normalizeInboundChatTitle("573166569719@s.whatsapp.net", null, "573166569719")).toBe(
      "+573166569719",
    );
  });

  it("3. whatsappInboxRouter rechaza acceso no-admin o sin autenticación (RBAC estricto)", async () => {
    const anonCaller = whatsappInboxRouter.createCaller({
      user: null,
      req: {} as any,
      res: {} as any,
    });
    await expect(anonCaller.getStatus()).rejects.toThrow();
    await expect(anonCaller.listChats()).rejects.toThrow();

    const agentCaller = whatsappInboxRouter.createCaller({
      user: {
        id: 99,
        openId: "agent-99",
        name: "Agente Prueba",
        email: "agente@vecygroup.com",
        role: "agent",
      } as any,
      req: {} as any,
      res: {} as any,
    });
    await expect(agentCaller.getStatus()).rejects.toThrow();
    await expect(
      agentCaller.sendMessage({ chatJid: "573166569719@s.whatsapp.net", text: "Hola" }),
    ).rejects.toThrow();
  });

  it("4. JaniaMatchBot expone Control Humano y snapshot Baileys para la Bandeja Live", () => {
    const testGroup = "120363888888888888@g.us";
    janiaMatchBot.releaseManualGroupTakeover(testGroup);
    expect(janiaMatchBot.isGroupInManualTakeover(testGroup)).toBe(false);

    janiaMatchBot.registerManualGroupTakeover(testGroup, "TEST-MSG-3448");
    expect(janiaMatchBot.isGroupInManualTakeover(testGroup)).toBe(true);
    expect(janiaMatchBot.getActiveTakeoverJids()).toContain(testGroup);

    janiaMatchBot.releaseManualGroupTakeover(testGroup);
    expect(janiaMatchBot.isGroupInManualTakeover(testGroup)).toBe(false);

    const snap = janiaMatchBot.getInboxLiveSnapshot();
    expect(snap).toHaveProperty("isReady");
    expect(snap).toHaveProperty("isLoggedOut");
    expect(snap).toHaveProperty("activeTakeoverJids");
    expect(snap).toHaveProperty("phone");
  });

  it("5. Migración 0019, esquema Drizzle, UI AdminWhatsAppInbox y Admin.tsx están cableados correctamente", () => {
    const sqlPath = path.resolve(root, "drizzle/0019_whatsapp_live_inbox.sql");
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sqlSrc = fs.readFileSync(sqlPath, "utf-8");
    expect(sqlSrc).toContain("whatsapp_inbox_chats");
    expect(sqlSrc).toContain("whatsapp_inbox_messages");

    const schemaSrc = fs.readFileSync(path.resolve(root, "drizzle/schema.ts"), "utf-8");
    expect(schemaSrc).toContain("export const whatsappInboxChats");
    expect(schemaSrc).toContain("export const whatsappInboxMessages");

    const uiSrc = fs.readFileSync(
      path.resolve(root, "client/src/components/admin/AdminWhatsAppInbox.tsx"),
      "utf-8",
    );
    expect(uiSrc).toContain('closedby="any"');
    expect(uiSrc).toContain("focusgroup");
    expect(uiSrc).toContain("vecy-inbox-scroller");
    expect(uiSrc).toContain("Confirmar envío manual");
    expect(uiSrc).toContain("formatColombiaDate");

    const adminSrc = fs.readFileSync(path.resolve(root, "client/src/pages/Admin.tsx"), "utf-8");
    expect(adminSrc).toContain("whatsapp_inbox");
    expect(adminSrc).toContain("Bandeja JanIA");
    expect(adminSrc).toContain("AdminWhatsAppInbox");

    expect(VECY_VERSION).toMatch(/^v34\.(?:4[8-9]|[5-9]\d)$/);
  });
});
