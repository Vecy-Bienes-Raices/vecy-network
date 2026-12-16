import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createNoopPlaceholderResendCache,
  janiaMatchBot,
  shouldTriggerCiphertextSessionAssert,
} from "../_core/whatsapp-match";

describe("v34.79: Bypass nativo placeholderResendCache para desbloquear retries Signal/SenderKey ($0 COP)", () => {
  it("1. createNoopPlaceholderResendCache devuelve true en .get() y ejecuta set/del/flushAll sin errores", () => {
    const cache = createNoopPlaceholderResendCache();
    expect(cache.get("MSG_ID_123")).toBe(true);
    expect(() => {
      cache.set("MSG_ID_123", false);
      cache.del("MSG_ID_123");
      cache.flushAll();
    }).not.toThrow();
    expect(cache.get("OTRO_MSG_ID")).toBe(true);
  });

  it("2. Simulación de sendRetryRequest estilo Baileys 6.7.19: con bypass evita sendPeerDataOperationMessage (400 bad-request) y sí despacha <receipt type='retry'>", async () => {
    const simulateSendRetryRequest = async (opts: {
      cache: ReturnType<typeof createNoopPlaceholderResendCache> | Map<string, any>;
      retryCount: number;
    }) => {
      let pdoCalled = false;
      let sentRetryReceipt = false;

      const requestPlaceholderResend = async (msgId: string) => {
        if (opts.cache.get(msgId)) {
          return undefined;
        }
        opts.cache.set(msgId, true);
        pdoCalled = true;
        // En producción Baileys 6.7.19 falla con Boom('bad-request', 400) cuando no existe sesión propia
        throw new Error("bad-request");
      };

      if (opts.retryCount === 1) {
        await requestPlaceholderResend("3EB0TESTMSGID");
      }
      sentRetryReceipt = true;
      return { pdoCalled, sentRetryReceipt };
    };

    // Sin bypass (comportamiento original de Baileys 6.7.19) falla antes de enviar el receipt retry
    await expect(
      simulateSendRetryRequest({ cache: new Map<string, any>(), retryCount: 1 }),
    ).rejects.toThrow("bad-request");

    // Con createNoopPlaceholderResendCache evita PDO y despacha el receipt retry
    const res = await simulateSendRetryRequest({
      cache: createNoopPlaceholderResendCache(),
      retryCount: 1,
    });
    expect(res.pdoCalled).toBe(false);
    expect(res.sentRetryReceipt).toBe(true);
  });

  it("3. shouldTriggerCiphertextSessionAssert acepta 'No session record' y 'No session found to decrypt message' con cooldown de 10 min", () => {
    const cooldownMap = new Map<string, number>();
    const t0 = 100_000_000;

    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No session record",
        cooldownMap,
        t0,
      ),
    ).toBe(true);

    // Misma dirección dentro de los 10 min queda bloqueada por cooldown
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No session found to decrypt message",
        cooldownMap,
        t0 + 120_000,
      ),
    ).toBe(false);

    // Otro participante distinto sí entra
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573166569719:0@s.whatsapp.net",
        "No session found to decrypt message",
        cooldownMap,
        t0 + 120_000,
      ),
    ).toBe(true);

    // Un JID de grupo nunca dispara assertSessions
    expect(
      shouldTriggerCiphertextSessionAssert(
        "120363403766418262@g.us",
        "No session record",
        cooldownMap,
        t0,
      ),
    ).toBe(false);
  });

  it("4. Inspección estática y diagnóstico: confirma placeholderResendCache conectado y escudos Infinix/v34.78 intactos", () => {
    const src = fs.readFileSync("server/_core/whatsapp-match.ts", "utf-8");
    const socketStart = src.indexOf("this.sock = makeWASocket({");
    expect(socketStart).toBeGreaterThan(-1);
    const socketBlock = src.slice(socketStart, socketStart + 2500);

    expect(socketBlock).toContain("placeholderResendCache: createNoopPlaceholderResendCache() as any");
    expect(socketBlock).toContain("maxMsgRetryCount: 2");
    expect(socketBlock).toContain("retryRequestDelayMs: 900");
    expect(socketBlock).toContain("filterParticipantsWithOpenSignalSessions");
    expect(src).toContain("shouldAllowGroupReactionOrSticker");

    const diag = janiaMatchBot.getSignalAndPipelineDiagnostics();
    expect(diag.e2eeShield.placeholderResendBypassEnabled).toBe(true);
  });
});
