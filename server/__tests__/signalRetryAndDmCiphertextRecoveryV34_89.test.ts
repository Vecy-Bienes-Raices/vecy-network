import { describe, expect, it } from "vitest";
import {
  janiaMatchBot,
  resolveCiphertextAssertTarget,
  shouldTriggerCiphertextSessionAssert,
} from "../_core/whatsapp-match";

describe("v34.89 — Recuperación Signal completa (maxMsgRetryCount=5) y assertSessions en DMs CIPHERTEXT", () => {
  it("1. resolveCiphertextAssertTarget resuelve DM privado (@lid y PN), participante en grupos e ignora status/newsletter", () => {
    expect(resolveCiphertextAssertTarget("225309773279462@lid", "")).toBe("225309773279462@lid");
    expect(resolveCiphertextAssertTarget("573057001765@s.whatsapp.net", "")).toBe("573057001765@s.whatsapp.net");
    expect(
      resolveCiphertextAssertTarget("120363260108880069@g.us", "225309773279462@lid"),
    ).toBe("225309773279462@lid");
    expect(resolveCiphertextAssertTarget("status@broadcast", "225309773279462@lid")).toBe("");
    expect(resolveCiphertextAssertTarget("120363399889853806@newsletter", "")).toBe("");
  });

  it("2. shouldTriggerCiphertextSessionAssert activa recuperación en DM CIPHERTEXT y respeta cooldown de 10 minutos", () => {
    const cooldownMap = new Map<string, number>();
    const t0 = 1_797_450_000_000;
    const dmTarget = resolveCiphertextAssertTarget("225309773279462@lid");

    expect(
      shouldTriggerCiphertextSessionAssert(dmTarget, "No session record", cooldownMap, t0),
    ).toBe(true);
    expect(
      shouldTriggerCiphertextSessionAssert(dmTarget, "No session found to decrypt message", cooldownMap, t0 + 10_000),
    ).toBe(false);
    expect(
      shouldTriggerCiphertextSessionAssert(dmTarget, "No session record", cooldownMap, t0 + 11 * 60 * 1000),
    ).toBe(true);
  });

  it("3. janiaMatchBot expone maxMsgRetryCount=5, retryRequestDelayMs=400 y placeholderResendBypassEnabled=true", () => {
    const diag = janiaMatchBot.getSignalAndPipelineDiagnostics();
    expect(diag.e2eeShield.maxMsgRetryCount).toBe(5);
    expect(diag.e2eeShield.retryRequestDelayMs).toBe(400);
    expect(diag.e2eeShield.placeholderResendBypassEnabled).toBe(true);
  });
});
