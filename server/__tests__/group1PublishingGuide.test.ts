import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDailyRoutineGuidanceBlock, generateCalendarDailyText, getCalendarTipForDate } from "../_core/cronService";
import { getAllActiveFounderTeachings, SEED_TEACHINGS } from "../_core/jania/founderKnowledgeService";
import { GROUP1_REACTION_LEGEND, GROUP1_REQUIREMENT_GUIDE, OFFICIAL_GROUPS_GUIDE } from "../_core/jania/group1PublishingGuide";
import { handleGroup1DirectMention } from "../_core/jania/group1CommunityService";

const invokeLLM = vi.hoisted(() => vi.fn());
vi.mock("../_core/whatsapp-match", () => ({ janiaMatchBot: {} }));
vi.mock("../_core/llm", async (importOriginal) => ({
  ...await importOriginal<typeof import("../_core/llm")>(),
  invokeLLM,
}));

describe("La guía de publicaciones del Grupo 1", () => {
  const tip = getCalendarTipForDate(new Date("2026-12-20T14:00:00Z"));

  afterEach(() => {
    vi.restoreAllMocks();
    invokeLLM.mockReset();
  });

  it("inserta las seis reacciones en la publicación de los grupos y conserva la introducción de JanIA", async () => {
    const intro = "Hoy te cuento cómo usar cada espacio de nuestra comunidad.";
    invokeLLM.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ captionText: `${intro}\n\n[[GUIA_GRUPOS_VECY]]` }) } }],
    });

    const post = await generateCalendarDailyText(tip, { includeOfficialGroupsGuide: true });
    expect(post.captionText).toContain(intro);
    expect(post.captionText).toContain(OFFICIAL_GROUPS_GUIDE);
    expect(post.captionText).not.toContain("[[GUIA_GRUPOS_VECY]]");
    expect(GROUP1_REACTION_LEGEND).toMatch(/🏷️.*venta[\s\S]*🗝️.*arriendo[\s\S]*🔀.*permuta[\s\S]*🔎.*comprar[\s\S]*📋.*arrendar[\s\S]*🔁.*permuta/i);
    expect(GROUP1_REACTION_LEGEND).not.toMatch(/👍|👌/);
    expect(buildDailyRoutineGuidanceBlock(5)).toContain(GROUP1_REACTION_LEGEND);
  });

  it("usa la explicación completa cuando el modelo omite el espacio reservado para la guía", async () => {
    invokeLLM.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ captionText: "En el Grupo 1 la reacción confirma que tu publicación está en la tienda y anuncia un MATCH para todos los casos.".repeat(2) }) } }],
    });

    const post = await generateCalendarDailyText(tip, { includeOfficialGroupsGuide: true });
    expect(post.captionText).toContain(OFFICIAL_GROUPS_GUIDE);
    expect(post.captionText).toContain("Por ejemplo, «Mi cliente busca comprar apartamento");
    expect(post.captionText).toContain("entrevista a tu cliente");
    expect(post.captionText).toContain("Distingue lo indispensable de lo deseable");
    expect(post.captionText).toContain("te etiqueto en el Grupo 1 con un código #M");
    expect(post.captionText).not.toContain("para todos los casos");
  });

  it("conserva el contenido generado de otros temas sin insertar la guía de grupos", async () => {
    const captionText = "Esta publicación explica cómo escribir una descripción clara de un inmueble para que el lector encuentre la información que busca.";
    invokeLLM.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ captionText }) } }],
    });

    const post = await generateCalendarDailyText(tip);
    expect(post.captionText).toContain(captionText);
    expect(post.captionText).not.toContain(OFFICIAL_GROUPS_GUIDE);
  });

  it("explica cómo publicar un requerimiento al mencionar a JanIA en el Grupo 1", async () => {
    const searchFn = vi.fn();
    const result = await handleGroup1DirectMention({
      text: "@JanIA ¿cómo se publica un requerimiento para encontrar un MATCH?",
      participantJid: "573000000091@s.whatsapp.net",
      searchFn,
    });

    expect(result.intent).toBe("GROUP_RULES_AND_GUIDE");
    expect(result.replyText).toContain(GROUP1_REQUIREMENT_GUIDE);
    expect(searchFn).not.toHaveBeenCalled();
  });

  it("actualiza la memoria existente sin reactivar una instrucción desactivada ni cambiar enseñanzas de usuario", () => {
    const file = path.resolve(process.cwd(), "data/jania_founder_teachings.json");
    const guide = SEED_TEACHINGS.find(seed => seed.id === "seed-guia-participacion-jania-emojis-match-85-v34-41")!;
    const routine = SEED_TEACHINGS.find(seed => seed.id === "seed-rutina-diaria-comunidad-grupos-oficiales-externos-v34-41")!;
    const inventory = SEED_TEACHINGS.find(seed => seed.id === "seed-fuente-inventario-emojis")!;
    const custom = { ...guide, id: "prueba-directiva-personal", directive: "Una directiva personal de prueba" };
    const existing = SEED_TEACHINGS.map(seed => {
      if (seed.id === guide.id) return { ...seed, directive: "Guía anterior: 👍 o 📝" };
      if (seed.id === routine.id) return { ...seed, directive: "Rutina anterior", active: false };
      if (seed.id === inventory.id) return { ...seed, directive: "Leyenda guardada antes del cambio" };
      return seed;
    });
    const { existsSync, readFileSync, writeFileSync } = fs;
    const persist = vi.spyOn(fs, "writeFileSync").mockImplementation((filePath, data, options) => {
      if (filePath !== file) writeFileSync(filePath, data, options);
    });
    vi.spyOn(fs, "existsSync").mockImplementation(filePath => filePath === file || existsSync(filePath));
    vi.spyOn(fs, "readFileSync").mockImplementation((filePath, options) =>
      filePath === file ? JSON.stringify([...existing, custom]) : readFileSync(filePath, options));
    vi.spyOn(fs, "mkdirSync").mockImplementation(() => undefined);

    const active = getAllActiveFounderTeachings();
    expect(active.find(seed => seed.id === guide.id)?.directive).toContain(GROUP1_REACTION_LEGEND);
    expect(active.find(seed => seed.id === inventory.id)?.directive).toContain(GROUP1_REACTION_LEGEND);
    expect(active.find(seed => seed.id === "seed-requisitos-indispensables-cotejo")?.directive).toContain("CBS requiere cuarto de servicio con su propio baño");
    expect(active.find(seed => seed.id === custom.id)).toEqual(custom);
    expect(active.some(seed => seed.id === routine.id)).toBe(false);
    const saved = persist.mock.calls.find(([filePath]) => filePath === file)?.[1];
    expect(JSON.parse(String(saved)).find((seed: typeof routine) => seed.id === routine.id)).toEqual({ ...routine, active: false });
  });
});
