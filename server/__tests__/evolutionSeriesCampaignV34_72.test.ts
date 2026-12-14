import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  dispatchEvolutionSeriesChapter,
  dispatchScheduledEvolutionSlot,
  EVOLUTION_SERIES_CHAPTERS,
  getEvolutionSeriesStatus,
  resetEvolutionSeriesForTests,
  resolveChapterForSchedule,
  setEvolutionSeriesEnabled,
} from "../_core/jania/evolutionSeriesCampaignService";

describe("v34.72: Serie Evolutiva VECY en 10 Capítulos (Lunes a Viernes · 10:15 a. m. y 7:15 p. m., $0 COP)", () => {
  beforeEach(() => {
    resetEvolutionSeriesForTests();
  });

  it("1. Todos los 10 archivos multimedia (9 imágenes 1:1 + 1 video MP4) existen físicamente en client/public/assets/jania/serie-evolutiva/", () => {
    expect(EVOLUTION_SERIES_CHAPTERS).toHaveLength(10);
    for (const ch of EVOLUTION_SERIES_CHAPTERS) {
      const abs = path.resolve(process.cwd(), ch.mediaPath);
      expect(fs.existsSync(abs)).toBe(true);
      const stat = fs.statSync(abs);
      expect(stat.size).toBeGreaterThan(50_000);
    }
    expect(EVOLUTION_SERIES_CHAPTERS[9].mediaType).toBe("video");
    expect(EVOLUTION_SERIES_CHAPTERS[9].mediaPath).toContain("cap10-gran-cierre-match.mp4");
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

  it("4. Cap. 10 usa video MP4, entrega encuesta exacta de 4 opciones en Grupo 1 y propaganda en Grupo 2, 3 y Canal; soporta pausa/reanudación", async () => {
    const sent10: any[] = [];
    await dispatchEvolutionSeriesChapter(10, {
      customSender: async (payload) => {
        sent10.push(payload);
        return { ok: true, detail: "sim-video" };
      },
    });

    // 1 canal + G1 video + G1 poll + G2 video + G3 video = 5 entregas
    expect(sent10).toHaveLength(5);
    expect(sent10[0].kind).toBe("video");
    expect(sent10[0].caption).toContain("https://vecygroup.com/planes");

    const g1Msg = sent10.find((s) => s.targetRole === "grupo1" && s.kind === "video");
    expect(g1Msg?.mentionAll).toBe(true);
    expect(g1Msg?.caption).toContain("https://vecygroup.com/planes");
    expect(g1Msg?.caption).toContain("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");

    const g1Poll = sent10.find((s) => s.targetRole === "grupo1" && s.kind === "poll");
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
});
