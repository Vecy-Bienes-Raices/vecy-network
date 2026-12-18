import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getEvolutionSeriesStatus,
  resetEvolutionSeriesForTests,
} from "../_core/jania/evolutionSeriesCampaignService";

describe("v34.83: Vista previa completa de los 10 capítulos en Portero IA y Bolsa ($0 COP)", () => {
  beforeEach(() => {
    resetEvolutionSeriesForTests();
  });

  it("1. getEvolutionSeriesStatus expone textos completos de Canal y Grupos, encuesta, perGroupOverride y media para los 10 capítulos", async () => {
    const status = await getEvolutionSeriesStatus();
    expect(status.totalChapters).toBe(10);
    expect(status.chapters).toHaveLength(10);

    for (const ch of status.chapters) {
      expect(typeof ch.channelFullText).toBe("string");
      expect(ch.channelFullText.length).toBeGreaterThan(80);
      expect(typeof ch.groupPreambleText).toBe("string");
      expect(ch.groupPreambleText.length).toBeGreaterThan(50);
      expect(ch.groupPoll).toBeTruthy();
      expect(typeof ch.groupPoll.question).toBe("string");
      expect(ch.groupPoll.options.length).toBeGreaterThanOrEqual(4);
      expect(ch.publicUrl).toMatch(/^\/assets\/jania\/serie-evolutiva\//);
    }

    const cap5 = status.chapters.find((c) => c.chapter === 5);
    expect(cap5?.mediaType).toBe("image");
    expect(cap5?.introImageUrl).toBeNull();
    expect(cap5?.pollTargets).toEqual(["grupo1", "grupo2", "grupo3"]);
    expect(cap5?.channelFullText).toContain("TIENDA DE DEMANDAS");
    expect(cap5?.groupPreambleText).toContain("CAPÍTULO 5");

    const cap10 = status.chapters.find((c) => c.chapter === 10);
    expect(cap10?.mediaType).toBe("video");
    expect(cap10?.publicUrl).toContain("cap10-gran-cierre.mp4");
    expect(cap10?.introImageUrl).toContain("cap10-gran-cierre.jpg");
    expect(cap10?.pollTargets).toEqual(["canal", "grupo1"]);
    expect(cap10?.perGroupOverride?.grupo1).toContain("vecygroup.com/planes");
    expect(cap10?.perGroupOverride?.grupo2).toBeTruthy();
    expect(cap10?.perGroupOverride?.grupo3).toBeTruthy();
  });

  it("2. AdminBolsaPilot incorpora botón Ver contenido y modal <dialog> nativo con imagen/video en grande", () => {
    const uiPath = path.resolve(process.cwd(), "client/src/components/admin/AdminBolsaPilot.tsx");
    const uiSrc = fs.readFileSync(uiPath, "utf-8");

    expect(uiSrc).toContain("Ver contenido");
    expect(uiSrc).toContain("vecy-native-modal");
    expect(uiSrc).toContain("showModal()");
    expect(uiSrc).toContain("closedby");
    expect(uiSrc).toContain('"closedBy" in HTMLDialogElement.prototype');
    expect(uiSrc).toContain("<video");
    expect(uiSrc).toContain("controls");
    expect(uiSrc).toContain("previewChapter.channelFullText");
    expect(uiSrc).toContain("previewChapter.groupPreambleText");
    expect(uiSrc).toContain("previewChapter.perGroupOverride");
    expect(uiSrc).toContain("previewChapter.groupPoll");
  });
});
