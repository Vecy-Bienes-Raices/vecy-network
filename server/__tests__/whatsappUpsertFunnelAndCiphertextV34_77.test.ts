import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  janiaMatchBot,
  shouldTriggerCiphertextSessionAssert,
} from "../_core/whatsapp-match";

describe("v34.77: Rastreo real CIPHERTEXT, embudo messages.upsert y assertSessions acotado ($0 COP)", () => {
  it("1. shouldTriggerCiphertextSessionAssert dispara solo ante fallo Signal válido y aplica cooldown de 10 min por participante", () => {
    const cooldownMap = new Map<string, number>();
    const t0 = 50_000_000;

    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No session found to decrypt message",
        cooldownMap,
        t0,
      ),
    ).toBe(true);

    // En cooldown durante 10 minutos
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No session found to decrypt message",
        cooldownMap,
        t0 + 60_000,
      ),
    ).toBe(false);

    // Otro participante sí pasa
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573166569719:0@s.whatsapp.net",
        "Bad MAC",
        cooldownMap,
        t0 + 60_000,
      ),
    ).toBe(true);

    // Después de 10 minutos vuelve a permitir
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No matching sessions",
        cooldownMap,
        t0 + 10 * 60 * 1000 + 1,
      ),
    ).toBe(true);

    // Errores no relacionados o JID de grupo no disparan
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573009998877:0@s.whatsapp.net",
        "Message absent from node",
        cooldownMap,
        t0,
      ),
    ).toBe(false);
    expect(
      shouldTriggerCiphertextSessionAssert(
        "120363260108880069@g.us",
        "No session found to decrypt message",
        cooldownMap,
        t0,
      ),
    ).toBe(false);
  });

  it("2. getSignalAndPipelineDiagnostics expone todos los contadores del embudo upsert y trazas recientes", () => {
    const diag = janiaMatchBot.getSignalAndPipelineDiagnostics();
    expect(typeof diag.pipeline.upsertTotalCount).toBe("number");
    expect(typeof diag.pipeline.skippedNoMessageOtherCount).toBe("number");
    expect(typeof diag.pipeline.skippedProtocolOrReactionCount).toBe("number");
    expect(typeof diag.pipeline.skippedEmptyBodyCount).toBe("number");
    expect(typeof diag.pipeline.skippedAgeCount).toBe("number");
    expect(typeof diag.pipeline.skippedOwnOrStatusCount).toBe("number");
    expect(typeof diag.pipeline.enteredGroupListingCount).toBe("number");
    expect(typeof diag.pipeline.enteredDmCount).toBe("number");
    expect(typeof diag.pipeline.ciphertextAssertSessionsCount).toBe("number");
    expect(Array.isArray(diag.pipeline.recentUpsertTraces)).toBe(true);
  });

  it("3. Verifica estáticamente que StubType.CIPHERTEXT se evalúa ANTES de descartar '!msg.message' en messages.upsert", () => {
    const src = fs.readFileSync("server/_core/whatsapp-match.ts", "utf-8");
    const upsertStart = src.indexOf("this.sock.ev.on('messages.upsert'");
    expect(upsertStart).toBeGreaterThan(-1);
    const snippet = src.slice(upsertStart, upsertStart + 3500);
    const stubIdx = snippet.indexOf("StubType.CIPHERTEXT");
    const noMsgIdx = snippet.indexOf("SKIP_NO_MESSAGE");
    expect(stubIdx).toBeGreaterThan(-1);
    expect(noMsgIdx).toBeGreaterThan(-1);
    expect(stubIdx).toBeLessThan(noMsgIdx);
  });
});
