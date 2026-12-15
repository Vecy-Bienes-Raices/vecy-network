import { beforeEach, describe, expect, it } from "vitest";
import {
  getSignalPatchDiagnostics,
  resetSignalRepairCooldownsForTests,
  shouldPurgeSignalSessionOnError,
} from "../_core/patchSignal";
import {
  filterParticipantsWithOpenSignalSessions,
  hasOpenLibsignalSession,
  janiaMatchBot,
} from "../_core/whatsapp-match";
import { getWhatsAppAndIngestionDiagnostics } from "../_core/telemetryAndAlertsService";

describe("v34.76: Capa real Baileys Signal pre-cifrado, safeReact y diagnóstico admin ($0 COP)", () => {
  beforeEach(() => {
    resetSignalRepairCooldownsForTests();
  });

  it("1. hasOpenLibsignalSession reconoce únicamente sesiones Signal abiertas y válidas", () => {
    expect(
      hasOpenLibsignalSession({
        _sessions: {
          "session-open": {
            indexInfo: { closed: -1 },
            registrationId: 123456,
          },
        },
      }),
    ).toBe(true);

    expect(
      hasOpenLibsignalSession({
        _sessions: {
          "session-closed": {
            indexInfo: { closed: 1797300000000 },
            registrationId: 123456,
          },
        },
      }),
    ).toBe(false);

    expect(hasOpenLibsignalSession({ _sessions: {} })).toBe(false);
    expect(hasOpenLibsignalSession(undefined)).toBe(false);
  });

  it("2. filterParticipantsWithOpenSignalSessions filtra dispositivos sin sesión abierta en SenderKey grupal y protege DMs", async () => {
    const mockSessions: Record<string, any> = {
      "573166569719.0": {
        _sessions: { s1: { indexInfo: { closed: -1 }, registrationId: 9876 } },
      },
      "573001112233.0": {
        _sessions: { s2: { indexInfo: { closed: 999999 }, registrationId: 4321 } },
      },
    };

    const groupResult = await filterParticipantsWithOpenSignalSessions({
      jids: [
        "573166569719:0@s.whatsapp.net",
        "573001112233:0@s.whatsapp.net",
        "573009998877:0@s.whatsapp.net",
      ],
      getSessionsBatch: async () => mockSessions,
      toSignalAddr: (jid) => `${jid.split("@")[0].replace(":", ".")}`,
      isGroupSenderKeyDistribution: true,
    });

    expect(groupResult.keptJids).toEqual(["573166569719:0@s.whatsapp.net"]);
    expect(groupResult.droppedJids).toEqual([
      "573001112233:0@s.whatsapp.net",
      "573009998877:0@s.whatsapp.net",
    ]);

    const allClosedGroup = await filterParticipantsWithOpenSignalSessions({
      jids: ["573009998877:0@s.whatsapp.net"],
      getSessionsBatch: async () => ({}),
      toSignalAddr: (jid) => `${jid.split("@")[0].replace(":", ".")}`,
      isGroupSenderKeyDistribution: true,
    });
    expect(allClosedGroup.keptJids).toEqual([]);
    expect(allClosedGroup.droppedJids).toEqual(["573009998877:0@s.whatsapp.net"]);

    const newDm = await filterParticipantsWithOpenSignalSessions({
      jids: ["573009998877:0@s.whatsapp.net"],
      getSessionsBatch: async () => ({}),
      toSignalAddr: (jid) => `${jid.split("@")[0].replace(":", ".")}`,
      isGroupSenderKeyDistribution: false,
    });
    expect(newDm.keptJids).toEqual(["573009998877:0@s.whatsapp.net"]);
    expect(newDm.droppedJids).toEqual([]);
  });

  it("3. getSignalPatchDiagnostics contabiliza errores Signal y enmascara direcciones sin filtrar teléfonos", () => {
    shouldPurgeSignalSessionOnError("Bad MAC", "573192919978.0", 5_000_000);
    shouldPurgeSignalSessionOnError("Bad MAC", "573192919978.0", 5_010_000);
    shouldPurgeSignalSessionOnError("Key used already", "573166569719.0", 5_020_000);
    shouldPurgeSignalSessionOnError("No matching sessions", "573001234567.0", 5_030_000);

    const diag = getSignalPatchDiagnostics();
    expect(diag.badMacCount).toBe(2);
    expect(diag.noMatchingSessionsCount).toBe(1);
    expect(diag.keyUsedAlreadyCount).toBe(1);
    expect(diag.purgedSessionsCount).toBe(2);
    expect(diag.cooldownSuppressedCount).toBe(1);
    expect(diag.recentEvents.length).toBe(4);
    expect(diag.recentEvents[0].addrSuffix).not.toContain("573192919978");
    expect(diag.recentEvents[0].addrSuffix).toContain("***");
  });

  it("4. janiaMatchBot y getWhatsAppAndIngestionDiagnostics exponen parámetros seguros y conteos de hoy", async () => {
    const botDiag = janiaMatchBot.getSignalAndPipelineDiagnostics();
    expect(botDiag.e2eeShield.retryRequestDelayMs).toBe(900);
    expect(botDiag.e2eeShield.maxMsgRetryCount).toBe(2);
    expect(botDiag.e2eeShield.safeReactTimeoutMs).toBe(25000);
    expect(typeof botDiag.pipeline.ciphertextStubCount).toBe("number");
    expect(typeof botDiag.pipeline.reactionsDeliveredCount).toBe("number");

    const fullDiag = await getWhatsAppAndIngestionDiagnostics();
    expect(fullDiag.todayIngestion).toBeDefined();
    expect(fullDiag.todayIngestion.dateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof fullDiag.todayIngestion.propertiesToday).toBe("number");
    expect(typeof fullDiag.todayIngestion.requirementsToday).toBe("number");
    expect(typeof fullDiag.todayIngestion.matchesToday).toBe("number");
  });
});
