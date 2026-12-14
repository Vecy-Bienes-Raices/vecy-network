import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchEvolutionSeriesChapter,
  getEvolutionSeriesStatus,
  isRoutineBroadcastPausedForEvolutionSeries,
  resetEvolutionSeriesForTests,
  setEvolutionSeriesEnabled,
} from "../_core/jania/evolutionSeriesCampaignService";
import {
  publishEveningPollNow,
  publishEveningServicesNow,
  publishTodayTipNow,
} from "../_core/cronService";

describe("v34.73: Pausa automática de avisos rutinarios durante la Serie Evolutiva VECY ($0 COP)", () => {
  beforeEach(() => {
    resetEvolutionSeriesForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Pausa avisos rutinarios de martes a viernes hora Bogotá mientras la Serie esté activa y Cap. 10 siga pendiente", async () => {
    // Martes 15 dic 2026 8:45 AM Bogotá = 13:45 UTC
    const marMorning = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-15T13:45:00Z"));
    expect(marMorning).toEqual({ paused: true, reason: "paused_during_evolution_series_week" });

    // Miércoles 16 dic 2026 8:45 AM Bogotá = 13:45 UTC
    const mieMorning = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-16T13:45:00Z"));
    expect(mieMorning).toEqual({ paused: true, reason: "paused_during_evolution_series_week" });

    // Jueves 17 dic 2026 6:30 PM Bogotá = 23:30 UTC
    const jueEvening = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-17T23:30:00Z"));
    expect(jueEvening).toEqual({ paused: true, reason: "paused_during_evolution_series_week" });

    // Viernes 18 dic 2026 6:30 PM Bogotá = 23:30 UTC
    const vieEvening = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-18T23:30:00Z"));
    expect(vieEvening).toEqual({ paused: true, reason: "paused_during_evolution_series_week" });
  });

  it("2. Reactiva avisos rutinarios en fin de semana (sábado 8:45 AM y domingo 8:45 AM Bogotá)", async () => {
    // Sábado 19 dic 2026 8:45 AM Bogotá = 13:45 UTC
    const satMorning = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-19T13:45:00Z"));
    expect(satMorning).toEqual({ paused: false, reason: "weekend_routine_allowed" });

    // Domingo 20 dic 2026 8:45 AM Bogotá = 13:45 UTC
    const sunMorning = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-20T13:45:00Z"));
    expect(sunMorning).toEqual({ paused: false, reason: "weekend_routine_allowed" });
  });

  it("3. Reactiva avisos rutinarios automáticamente incluso entre semana apenas finaliza el Capítulo 10", async () => {
    await dispatchEvolutionSeriesChapter(10, {
      customSender: async () => ({ ok: true, detail: "sim-cap10" }),
    });

    // Lunes siguiente 21 dic 2026 8:45 AM Bogotá = 13:45 UTC
    const nextMonday = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-21T13:45:00Z"));
    expect(nextMonday).toEqual({ paused: false, reason: "series_completed" });

    const status = await getEvolutionSeriesStatus();
    expect(status.routineBroadcastsPaused).toBe(false);
  });

  it("4. Libera avisos rutinarios si el administrador pausa manualmente la Serie Evolutiva", async () => {
    await setEvolutionSeriesEnabled(false);

    const pausedSeriesCheck = await isRoutineBroadcastPausedForEvolutionSeries(new Date("2026-12-15T13:45:00Z"));
    expect(pausedSeriesCheck).toEqual({ paused: false, reason: "series_disabled" });
  });

  it("5. publishTodayTipNow(false), publishEveningPollNow(false) y publishEveningServicesNow(false) se omiten a $0 COP en martes 8:45 AM Bogotá", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T13:45:00Z"));

    const status = await getEvolutionSeriesStatus();
    expect(status.routineBroadcastsPaused).toBe(true);

    const tipRes = await publishTodayTipNow(false);
    expect(tipRes).toEqual({ skipped: true, reason: "paused_during_evolution_series_week" });

    const pollRes = await publishEveningPollNow(false);
    expect(pollRes).toEqual({ success: false, skipped: true, reason: "paused_during_evolution_series_week" });

    const servicesRes = await publishEveningServicesNow(false);
    expect(servicesRes).toEqual({ success: false, skipped: true, reason: "paused_during_evolution_series_week" });
  });
});
