import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LAUNCH_2027_EPISODES,
  dispatchLaunch2027Episode,
  dispatchScheduledLaunch2027Slot,
  getBogotaDateStr,
  getLaunch2027Status,
  inspectEpisodeMediaAvailability,
  isRoutineBroadcastPausedForLaunch2027Campaign,
  resetLaunch2027ForTests,
  resolveLaunch2027EpisodeForSlot,
  setLaunch2027Enabled,
  type Launch2027DispatchSenderFn,
} from "../_core/jania/launch2027CampaignService";
import {
  resetEvolutionSeriesForTests,
  setEvolutionSeriesEnabled,
} from "../_core/jania/evolutionSeriesCampaignService";
import {
  publishEveningPollNow,
  publishEveningServicesNow,
  publishTodayTipNow,
} from "../_core/cronService";

describe("v35.15.0 — Campaña Lanzamiento VECY 2027 (9:00 a. m. y 6:00 p. m. + Especial 31 Dic)", () => {
  beforeEach(() => {
    resetLaunch2027ForTests();
    resetEvolutionSeriesForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Define 8 episodios (29 dic 2026 al 1 ene 2027) incluyendo el Especial Fin de Año del 31 dic a las 6:00 p. m.", () => {
    expect(LAUNCH_2027_EPISODES).toHaveLength(8);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-29", "morning")).toBe(1);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-29", "evening")).toBe(2);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-30", "morning")).toBe(3);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-30", "evening")).toBe(4);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-31", "morning")).toBe(5);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-31", "evening")).toBe(6);
    expect(resolveLaunch2027EpisodeForSlot("2027-01-01", "morning")).toBe(7);
    expect(resolveLaunch2027EpisodeForSlot("2027-01-01", "evening")).toBe(8);
    expect(resolveLaunch2027EpisodeForSlot("2026-12-28", "morning")).toBeNull();

    const special = LAUNCH_2027_EPISODES.find((e) => e.episode === 6);
    expect(special?.isSpecial).toBe(true);
    expect(special?.imagePath).toContain("especial-31dic-fin-de-ano.jpg");
    expect(getBogotaDateStr(new Date("2026-12-29T14:00:00Z"))).toBe("2026-12-29");
  });

  it("2. Ep. 1, Ep. 2 y Ep. 3 detectan imagen y video reales listos; episodios sin archivo se omiten con media_pending_upload", async () => {
    const ep1 = LAUNCH_2027_EPISODES[0];
    expect(inspectEpisodeMediaAvailability(ep1)).toEqual({
      hasImage: true,
      hasVideo: true,
      mediaReady: true,
    });

    const ep2 = LAUNCH_2027_EPISODES[1];
    expect(inspectEpisodeMediaAvailability(ep2)).toEqual({
      hasImage: true,
      hasVideo: true,
      mediaReady: true,
    });
    expect(ep2.channelFullText).toContain("15 días");
    expect(ep2.channelFullText).toContain("ya se vendió");
    expect(ep2.channelFullText).toContain("ya consiguió");
    expect(ep2.pollTargets).toEqual(["canal", "grupo1", "grupo2", "grupo3"]);

    const ep3 = LAUNCH_2027_EPISODES[2];
    expect(inspectEpisodeMediaAvailability(ep3)).toEqual({
      hasImage: true,
      hasVideo: true,
      mediaReady: true,
    });
    expect(ep3.channelFullText).toContain("4 plantillas");
    expect(ep3.channelFullText).toContain("Agente IA");
    expect(ep3.channelFullText).toContain("CRM");
    expect(ep3.channelFullText).toContain("Marca Blanca Neutra");
    expect(ep3.pollTargets).toEqual(["canal", "grupo1", "grupo2", "grupo3"]);

    const ep4 = LAUNCH_2027_EPISODES[3];
    expect(inspectEpisodeMediaAvailability(ep4).mediaReady).toBe(false);

    // Mié 30 dic 2026 6:00 p. m. Bogotá = 23:00 UTC
    const resEp4 = await dispatchScheduledLaunch2027Slot(
      "evening",
      new Date("2026-12-30T23:00:00Z"),
      async () => ({ ok: true, detail: "no-debe-llamarse" }),
    );
    expect(resEp4).toEqual({ executed: false, reason: "media_pending_upload", episode: 4 });
  });

  it("3. Ep. 1 despacha imagen + video + encuesta al Canal (sin @todos) y Grupos 1, 2 y 3 (con @todos) e idempotencia", async () => {
    const sent: Parameters<Launch2027DispatchSenderFn>[0][] = [];
    const res = await dispatchLaunch2027Episode(1, {
      customSender: async (payload) => {
        sent.push(payload);
        return { ok: true, detail: "ok-sim" };
      },
    });
    expect(res.skippedAlreadySent).toBe(false);
    // 4 destinos * (image + video + poll) = 12 envíos
    expect(sent).toHaveLength(12);

    const canalMsgs = sent.filter((s) => s.targetRole === "canal");
    expect(canalMsgs.map((s) => s.kind)).toEqual(["image", "video", "poll"]);
    expect(canalMsgs[0].mentionAll).toBe(false);

    const groupImages = sent.filter((s) => s.targetRole !== "canal" && s.kind === "image");
    expect(groupImages).toHaveLength(3);
    for (const gm of groupImages) {
      expect(gm.mentionAll).toBe(true);
      expect(gm.caption).toContain("@todos");
    }

    const dup = await dispatchLaunch2027Episode(1, {
      customSender: async () => ({ ok: true }),
    });
    expect(dup.skippedAlreadySent).toBe(true);
    expect(sent).toHaveLength(12);
  });

  it("4. Pausa avisos rutinarios desde 29 dic 2026 (Tips 8:45am, Encuestas y Servicios 6:30pm) y no afecta fechas anteriores", async () => {
    await setEvolutionSeriesEnabled(false); // Igual que en producción (Serie Evolutiva ya completada)
    expect(
      await isRoutineBroadcastPausedForLaunch2027Campaign(new Date("2026-12-21T13:45:00Z")),
    ).toEqual({ paused: false, reason: "before_launch_2027_window" });

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T13:45:00Z")); // Mar 29 dic 8:45 AM Bogotá

    const st = await getLaunch2027Status();
    expect(st.routineBroadcastsPaused).toBe(true);
    expect(await publishTodayTipNow(false)).toEqual({
      skipped: true,
      reason: "paused_during_launch_2027_campaign",
    });
    expect(await publishEveningPollNow(false)).toEqual({
      success: false,
      skipped: true,
      reason: "paused_during_launch_2027_campaign",
    });
    expect(await publishEveningServicesNow(false)).toEqual({
      success: false,
      skipped: true,
      reason: "paused_during_launch_2027_campaign",
    });

    await setLaunch2027Enabled(false);
    expect(await isRoutineBroadcastPausedForLaunch2027Campaign()).toEqual({
      paused: false,
      reason: "launch_2027_disabled",
    });
  });

  it("5. Copys limpios (sin 'pega un WhatsApp' ni 'Wompi') y panel completo visible en AdminBolsaPilot.tsx", () => {
    for (const ep of LAUNCH_2027_EPISODES) {
      const joined = `${ep.title} ${ep.channelFullText} ${ep.groupPreambleText} ${ep.publicSocialCopy}`.toLowerCase();
      expect(joined).not.toContain("pega un whatsapp");
      expect(joined).not.toContain("wompi");
    }

    const uiSrc = fs.readFileSync(
      path.resolve("client/src/components/admin/AdminBolsaPilot.tsx"),
      "utf-8",
    );
    expect(uiSrc).toContain("Campaña Lanzamiento VECY 2027");
    expect(uiSrc).toContain("ESPECIAL 31 DIC");
    expect(uiSrc).toContain("publicSocialCopy");
    expect(uiSrc).toContain("launchDialogRef");
    expect(uiSrc).toContain("Copiar");
  });

  it("6. Blindaje anti-duplicados concurrentes: Promise.all de dos disparos simultáneos envía exactamente 12 mensajes y cronService separa ventanas failsafe", async () => {
    const sent: Parameters<Launch2027DispatchSenderFn>[0][] = [];
    const slowSender: Launch2027DispatchSenderFn = async (payload) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      sent.push(payload);
      return { ok: true, detail: `ok-${sent.length}` };
    };

    const [first, second] = await Promise.all([
      dispatchScheduledLaunch2027Slot("morning", new Date("2026-12-29T14:00:00Z"), slowSender),
      dispatchScheduledLaunch2027Slot("morning", new Date("2026-12-29T14:01:00Z"), slowSender),
    ]);

    const outcomes = [first, second];
    expect(outcomes.filter((r) => r.executed)).toHaveLength(1);
    expect(
      outcomes.filter((r) => !r.executed && r.reason === "already_in_progress"),
    ).toHaveLength(1);
    expect(sent).toHaveLength(12);

    const cronSrc = fs.readFileSync(path.resolve("server/_core/cronService.ts"), "utf-8");
    expect(cronSrc).toContain("cronSchedulerInitialized");
    expect(cronSrc).toContain("hour === 9 && min >= 8 && min <= 25");
    expect(cronSrc).toContain("hour === 18 && min >= 8 && min <= 25");
    expect(cronSrc).toContain("hour === 11 && min >= 36 && min <= 55");
  });
});
