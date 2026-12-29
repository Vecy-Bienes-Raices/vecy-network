import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchEvolutionSeriesChapter,
  dispatchScheduledEvolutionSlot,
  EVOLUTION_SERIES_CHAPTERS,
  getEvolutionSeriesStatus,
  resetEvolutionSeriesForTests,
  resolveChapterForSchedule,
  setEvolutionSeriesEnabled,
  type EvolutionDispatchSenderFn,
} from "../_core/jania/evolutionSeriesCampaignService";

const fakeBot = vi.hoisted(() => ({
  isReady: true,
  sock: {},
  channelNewsletterId: "1234567890@newsletter",
  queuedSend: vi.fn(),
  sendChannelPoll: vi.fn(),
}));

vi.mock("../_core/whatsapp-match", () => ({ janiaMatchBot: fakeBot }));
vi.mock("../db", () => ({ getDb: async () => null }));

describe("v34.72: Serie Evolutiva VECY en 10 Capítulos (Lunes a Viernes · 10:15 a. m. y 7:15 p. m., $0 COP)", () => {
  beforeEach(() => {
    resetEvolutionSeriesForTests();
  });

  it("1. Existen los archivos de los diez capítulos y la imagen de cierre", () => {
    expect(EVOLUTION_SERIES_CHAPTERS).toHaveLength(10);
    for (const ch of EVOLUTION_SERIES_CHAPTERS) {
      const abs = path.resolve(process.cwd(), ch.mediaPath);
      expect(fs.existsSync(abs)).toBe(true);
      const stat = fs.statSync(abs);
      expect(stat.size).toBeGreaterThan(50_000);
    }
    expect(EVOLUTION_SERIES_CHAPTERS[9].mediaType).toBe("video");
    expect(EVOLUTION_SERIES_CHAPTERS[9].mediaPath).toContain("cap10-gran-cierre.mp4");
    const finalImage = EVOLUTION_SERIES_CHAPTERS[9].introImage;
    expect(finalImage?.mediaPath).toContain("cap10-gran-cierre.jpg");
    expect(fs.statSync(path.resolve(process.cwd(), finalImage!.mediaPath)).size).toBeGreaterThan(50_000);
  });

  it("2. resolveChapterForSchedule mapea exactamente Lunes mañana (1) .. Viernes noche (10) y excluye fines de semana", () => {
    expect(resolveChapterForSchedule(1, "morning")).toBe(1);
    expect(resolveChapterForSchedule(1, "evening")).toBe(2);
    expect(resolveChapterForSchedule(2, "morning")).toBe(3);
    expect(resolveChapterForSchedule(2, "evening")).toBe(4);
    expect(resolveChapterForSchedule(3, "morning")).toBe(5);
    expect(resolveChapterForSchedule(3, "evening")).toBe(6);
    expect(resolveChapterForSchedule(4, "morning")).toBe(7);
    expect(resolveChapterForSchedule(4, "evening")).toBe(8);
    expect(resolveChapterForSchedule(5, "morning")).toBe(9);
    expect(resolveChapterForSchedule(5, "evening")).toBe(10);
    expect(resolveChapterForSchedule(6, "morning")).toBeNull();
    expect(resolveChapterForSchedule(0, "evening")).toBeNull();
  });

  it("3. Cap. 1 envía versión completa al Canal sin @todos y preámbulo + @todos + encuesta en Grupos 1, 2 y 3 con idempotencia", async () => {
    const sent: any[] = [];
    const res1 = await dispatchEvolutionSeriesChapter(1, {
      customSender: async (payload) => {
        sent.push(payload);
        return { ok: true, detail: "sim-ok" };
      },
    });

    expect(res1.skippedAlreadySent).toBe(false);
    // 1 canal + (3 grupos * (1 mensaje + 1 encuesta)) = 7 entregas
    expect(sent).toHaveLength(7);
    expect(sent[0].targetRole).toBe("canal");
    expect(sent[0].kind).toBe("image");
    expect(sent[0].mentionAll).toBe(false);
    expect(sent[0].caption).toContain("https://vecygroup.com/historia");

    const groupMsgs = sent.filter((s) => s.targetRole !== "canal" && s.kind === "image");
    expect(groupMsgs).toHaveLength(3);
    for (const gm of groupMsgs) {
      expect(gm.mentionAll).toBe(true);
      expect(gm.caption).toContain("@todos");
    }

    const groupPolls = sent.filter((s) => s.kind === "poll");
    expect(groupPolls).toHaveLength(3);

    // Idempotencia sin force: no vuelve a enviar
    const resDup = await dispatchEvolutionSeriesChapter(1, {
      customSender: async () => ({ ok: true }),
    });
    expect(resDup.skippedAlreadySent).toBe(true);
    expect(sent).toHaveLength(7);
  });

  it("4. Cap. 10 despacha primero los archivos y luego la misma encuesta al Canal y al Grupo 1", async () => {
    const sent10: Parameters<EvolutionDispatchSenderFn>[0][] = [];
    await dispatchEvolutionSeriesChapter(10, {
      customSender: async (payload) => {
        sent10.push(payload);
        return { ok: true, detail: "sim-video" };
      },
    });

    expect(sent10.map(({ targetRole, kind }) => [targetRole, kind])).toEqual([
      ["canal", "image"], ["canal", "video"], ["canal", "poll"],
      ["grupo1", "image"], ["grupo1", "video"], ["grupo1", "poll"],
      ["grupo2", "image"], ["grupo2", "video"],
      ["grupo3", "image"], ["grupo3", "video"],
    ]);
    const chapter = EVOLUTION_SERIES_CHAPTERS[9];
    expect(sent10.filter(({ kind }) => kind === "image").map(({ caption, mentionAll }) => [caption, mentionAll])).toEqual([
      [chapter.channelFullText, false],
      [chapter.perGroupOverride?.grupo1, true],
      [chapter.perGroupOverride?.grupo2, true],
      [chapter.perGroupOverride?.grupo3, true],
    ]);
    for (const video of sent10.filter(({ kind }) => kind === "video")) {
      expect(video.caption).toBeUndefined();
      expect(video.mentionAll).toBe(false);
    }

    const g1Msg = sent10.find((s) => s.targetRole === "grupo1" && s.kind === "image");
    expect(g1Msg?.mentionAll).toBe(true);
    expect(g1Msg?.caption).toContain("https://vecygroup.com/planes");
    expect(g1Msg?.caption).toContain("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");
    expect(g1Msg?.mediaPath).toContain("cap10-gran-cierre.jpg");
    const g1Video = sent10.find((s) => s.targetRole === "grupo1" && s.kind === "video");
    expect(g1Video?.mediaPath).toContain("cap10-gran-cierre.mp4");
    expect(g1Video?.mentionAll).toBe(false);

    const g1Poll = sent10.find((s) => s.targetRole === "grupo1" && s.kind === "poll");
    const channelPoll = sent10.find((s) => s.targetRole === "canal" && s.kind === "poll");
    expect(channelPoll?.poll).toEqual(g1Poll?.poll);
    expect(channelPoll?.poll?.selectableCount).toBe(1);
    expect(g1Poll?.poll?.options).toEqual([
      "✅ Sí, acepto — ¡vamos por más cierres!",
      "🤝 Sí, y ya mismo invito a más colegas",
      "🤔 No lo entiendo, me explican por fa.",
      "🔒 No acepto, mejor excluyanme",
    ]);

    // Pausa detiene crons automáticos
    await setEvolutionSeriesEnabled(false);
    const pausedRes = await dispatchScheduledEvolutionSlot("morning", new Date("2026-12-14T15:15:00Z"));
    expect(pausedRes.executed).toBe(false);
    expect(pausedRes.reason).toBe("series_paused");

    const status = await getEvolutionSeriesStatus();
    expect(status.enabled).toBe(false);
    expect(status.sentCount).toBe(1);
  });

  it.each([
    ["canal", "image", "grupo1"],
    ["canal", "video", "grupo1"],
    ["grupo1", "image", "canal"],
    ["grupo1", "video", "canal"],
  ] as const)("retiene la encuesta en %s si falla %s y la conserva en %s", async (failedRole, failedKind, otherRole) => {
    const sent: Parameters<EvolutionDispatchSenderFn>[0][] = [];
    const result = await dispatchEvolutionSeriesChapter(10, {
      customSender: async (payload) => {
        sent.push(payload);
        return { ok: payload.targetRole !== failedRole || payload.kind !== failedKind };
      },
    });
    expect(sent.filter(({ kind }) => kind === "poll").map(({ targetRole }) => targetRole)).toEqual([otherRole]);
    expect(sent.find(({ kind, targetRole }) => kind === "video" && targetRole === failedRole)?.caption).toBeUndefined();
    expect(result.results).toContainEqual(expect.objectContaining({ target: `${failedRole}_encuesta`, ok: false }));
  });

  it("usa el emisor nativo del Canal tras los archivos y la cola habitual para la encuesta del Grupo 1", async () => {
    vi.useFakeTimers();
    vi.stubEnv("NODE_ENV", "development");
    fakeBot.queuedSend.mockResolvedValue({ key: { id: "despacho-simulado" } });
    fakeBot.sendChannelPoll.mockResolvedValue({ success: true, messageId: "encuesta-canal-simulada" });

    try {
      const pending = dispatchEvolutionSeriesChapter(10);
      await vi.runAllTimersAsync();
      const result = await pending;
      const { question, options, selectableCount } = EVOLUTION_SERIES_CHAPTERS[9].groupPoll;
      expect(fakeBot.sendChannelPoll).toHaveBeenCalledTimes(1);
      expect(fakeBot.sendChannelPoll).toHaveBeenCalledWith(
        question, [...options], selectableCount, fakeBot.channelNewsletterId,
      );
      expect(fakeBot.queuedSend.mock.calls.filter(([, content]) => content.poll)).toHaveLength(1);
      expect(fakeBot.sendChannelPoll.mock.invocationCallOrder[0]).toBeGreaterThan(fakeBot.queuedSend.mock.invocationCallOrder[1]);
      expect(result.results).toContainEqual({ target: "canal_encuesta", ok: true, detail: "encuesta-canal-simulada" });
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
      vi.clearAllMocks();
    }
  });

  it("bloquea despachos concurrentes del mismo capítulo con candado en memoria", async () => {
    const sent: Parameters<EvolutionDispatchSenderFn>[0][] = [];
    const slowSender: EvolutionDispatchSenderFn = async (payload) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      sent.push(payload);
      return { ok: true, detail: `ok-${sent.length}` };
    };

    const [first, second] = await Promise.all([
      dispatchEvolutionSeriesChapter(1, { customSender: slowSender }),
      dispatchEvolutionSeriesChapter(1, { customSender: slowSender }),
    ]);

    const outcomes = [first, second];
    expect(outcomes.filter((r) => !r.skippedAlreadySent)).toHaveLength(1);
    expect(outcomes.filter((r) => r.skippedAlreadySent && r.inProgress)).toHaveLength(1);
    expect(sent).toHaveLength(7);
  });
});
