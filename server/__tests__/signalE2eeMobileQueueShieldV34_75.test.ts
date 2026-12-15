import { beforeEach, describe, expect, it } from "vitest";
import {
  resetSignalRepairCooldownsForTests,
  shouldPurgeSignalSessionOnError,
} from "../_core/patchSignal";
import { sanitizeEmptyEncryptedParticipantNodes } from "../_core/whatsapp-match";

describe("v34.75: Escudo anti-saturación e2ee_stanza_queue del teléfono principal ($0 COP)", () => {
  beforeEach(() => {
    resetSignalRepairCooldownsForTests();
  });

  it("1. Filtra nodos <to><enc> con ciphertext vacío (0 bytes) preservando la entrega al resto del grupo", () => {
    const groupStanza = {
      tag: "message",
      attrs: { id: "MSG-GROUP-1", to: "120363260108880069@g.us", type: "text" },
      content: [
        {
          tag: "participants",
          attrs: {},
          content: [
            {
              tag: "to",
              attrs: { jid: "573192919978:0@s.whatsapp.net" },
              content: [{ tag: "enc", attrs: { v: "2", type: "pkmsg" }, content: Buffer.alloc(0) }],
            },
            {
              tag: "to",
              attrs: { jid: "573166569719:0@s.whatsapp.net" },
              content: [{ tag: "enc", attrs: { v: "2", type: "msg" }, content: Buffer.from([1, 2, 3]) }],
            },
          ],
        },
        { tag: "enc", attrs: { v: "2", type: "skmsg" }, content: Buffer.from([9, 8, 7]) },
      ],
    };

    const res = sanitizeEmptyEncryptedParticipantNodes(groupStanza);
    expect(res.droppedEmptyParticipants).toBe(1);
    expect(res.shouldDropStanza).toBe(false);
    const participants = res.node.content.find((c: any) => c.tag === "participants");
    expect(participants.content).toHaveLength(1);
    expect(participants.content[0].attrs.jid).toBe("573166569719:0@s.whatsapp.net");
  });

  it("2. Descarta la stanza completa si todos sus nodos <enc> están vacíos (evita inyectar pkmsg corrupto al móvil)", () => {
    const brokenDmStanza = {
      tag: "message",
      attrs: { id: "MSG-DM-1", to: "573192919978@s.whatsapp.net", type: "text" },
      content: [
        {
          tag: "participants",
          attrs: {},
          content: [
            {
              tag: "to",
              attrs: { jid: "573192919978:0@s.whatsapp.net" },
              content: [{ tag: "enc", attrs: { v: "2", type: "pkmsg" }, content: Buffer.alloc(0) }],
            },
          ],
        },
      ],
    };

    const res = sanitizeEmptyEncryptedParticipantNodes(brokenDmStanza);
    expect(res.droppedEmptyParticipants).toBe(1);
    expect(res.shouldDropStanza).toBe(true);
  });

  it("3. No altera stanzas válidas con ciphertext real ni nodos que no son <message>", () => {
    const validStanza = {
      tag: "message",
      attrs: { id: "MSG-OK", to: "573166569719@s.whatsapp.net" },
      content: [{ tag: "enc", attrs: { v: "2", type: "msg" }, content: Buffer.from("cipher") }],
    };
    const res = sanitizeEmptyEncryptedParticipantNodes(validStanza);
    expect(res.droppedEmptyParticipants).toBe(0);
    expect(res.shouldDropStanza).toBe(false);
    expect(res.node).toBe(validStanza);
  });

  it("4. patchSignal jamás purga sesiones por 'Key used already' (duplicado normal)", () => {
    const decision = shouldPurgeSignalSessionOnError("Key used already", "573192919978.0", 1_000_000);
    expect(decision.shouldPurge).toBe(false);
    expect(decision.reason).toBe("duplicate_key_session_healthy");
  });

  it("5. patchSignal aplica cooldown de 5 minutos por dirección Signal ante Bad MAC / No matching sessions", () => {
    const t0 = 10_000_000;
    const first = shouldPurgeSignalSessionOnError("Bad MAC", "573192919978.0", t0);
    expect(first.shouldPurge).toBe(true);

    const secondImmediate = shouldPurgeSignalSessionOnError("Bad MAC", "573192919978.0", t0 + 30_000);
    expect(secondImmediate.shouldPurge).toBe(false);
    expect(secondImmediate.reason).toBe("cooldown_active");

    const otherPeer = shouldPurgeSignalSessionOnError("No matching sessions", "573166569719.0", t0 + 30_000);
    expect(otherPeer.shouldPurge).toBe(true);

    const afterCooldown = shouldPurgeSignalSessionOnError("Bad MAC", "573192919978.0", t0 + 5 * 60 * 1000 + 1);
    expect(afterCooldown.shouldPurge).toBe(true);
  });
});
