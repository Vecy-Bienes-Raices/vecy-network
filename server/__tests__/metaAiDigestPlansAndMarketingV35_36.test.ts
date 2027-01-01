import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PLAN_CATALOG } from "../_core/planEntitlements";
import { buildCompactDmSystemPrompt } from "../_core/jania/promptRagService";
import { SEED_TEACHINGS } from "../_core/jania/founderKnowledgeService";
import {
  buildVecyMarketingPostFromMetaAiDigest,
  captureIncomingMetaAiDigest,
  extractMetaAiMessageText,
  getCapturedMetaAiDigestForDate,
  isMetaAiSender,
  isRealEstateMetaAiDigest,
  resetMetaAiDigestForTests,
  sanitizeMetaAiRawDigest,
} from "../_core/jania/metaAiDailyDigestService";
import {
  buildGroup1EngagementReminderMessage,
  publishEveningPollNow,
  ROUTINE_EVENING_POLLS_ENABLED,
} from "../_core/cronService";
import { setEvolutionSeriesEnabled } from "../_core/jania/evolutionSeriesCampaignService";
import { setLaunch2027Enabled } from "../_core/jania/launch2027CampaignService";
import { buildVariedGroupTeaser } from "../_core/jania/editorialContentEngine";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";

const TEST_IMG_DIR = "/tmp/vecy-test-meta-ai-v35-36";

describe("v35.36.0 — Cupos 3/20/60/150, captura pasiva Meta AI, marketing propio y Grupo 1", () => {
  beforeEach(() => {
    resetMetaAiDigestForTests();
    if (fs.existsSync(TEST_IMG_DIR)) {
      fs.rmSync(TEST_IMG_DIR, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(TEST_IMG_DIR)) {
      fs.rmSync(TEST_IMG_DIR, { recursive: true, force: true });
    }
  });

  it("1. Cupos 3/20/60/150 sincronizados en catálogo, UI, promptRAG y doctrina; cero Wasi/Wompi/WhatsApp empresarial", () => {
    const byCode = Object.fromEntries(DEFAULT_PLAN_CATALOG.map((p) => [p.code, p]));
    expect(byCode.free.maxActiveProperties).toBe(3);
    expect(byCode.free.maxActiveRequirements).toBe(3);
    expect(byCode.agente_pro.maxActiveProperties).toBe(20);
    expect(byCode.agente_pro.maxActiveRequirements).toBe(20);
    expect(byCode.inmobiliaria_growth.maxActiveProperties).toBe(60);
    expect(byCode.inmobiliaria_growth.maxActiveRequirements).toBe(60);
    expect(byCode.elite_ia.maxActiveProperties).toBe(150);
    expect(byCode.elite_ia.maxActiveRequirements).toBe(150);

    const planesSrc = fs.readFileSync(path.resolve("client/src/pages/Planes.tsx"), "utf-8");
    expect(planesSrc).toContain("Hasta 3 inmuebles o búsquedas en el motor privado de MATCH");
    expect(planesSrc).toContain("Hasta 20 inmuebles o búsquedas en Tienda pública web");
    expect(planesSrc).toContain("Hasta 60 inmuebles o búsquedas en Tienda pública web");
    expect(planesSrc).toContain("Hasta 150 inmuebles o búsquedas en Tienda pública web");
    expect(planesSrc).not.toMatch(/wasi|wompi|whatsapp\s+empresarial/i);

    const salesPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "10:00 a. m.",
      timeOfDay: "mañana",
      timeSalutation: "Buenos días",
      isOngoingChat: false,
      isFirstTimeUser: true,
      displayName: "Laura",
      userGender: "F",
      userMessage: "Quiero saber precios de los planes de VECY",
    });
    expect(salesPrompt).toContain("hasta 3 fichas");
    expect(salesPrompt).toContain("20 fichas");
    expect(salesPrompt).toContain("60 fichas");
    expect(salesPrompt).toContain("150 fichas");

    const seed = SEED_TEACHINGS.find(
      (t) => t.id === "seed-planes-efecto-senuelo-venta-consultiva-v35-31",
    );
    expect(seed?.directive).toContain("3 fichas");
    expect(seed?.directive).toContain("20 fichas");
    expect(seed?.directive).toContain("60 fichas");
    expect(seed?.directive).toContain("150 fichas");
    expect(seed?.directive).not.toMatch(/\bwasi\b/i);
  });

  it("2. isMetaAiSender acepta únicamente Meta AI y excluye Virgin Mobile y teléfonos normales", () => {
    expect(isMetaAiSender({ senderId: "13135550002@s.whatsapp.net", rawPhone: "13135550002" })).toBe(true);
    expect(isMetaAiSender({ senderId: "13135550002@bot", pushName: "Meta AI" })).toBe(true);
    expect(isMetaAiSender({ senderId: "9999@s.whatsapp.net", pushName: "Meta AI" })).toBe(true);

    expect(isMetaAiSender({ senderId: "573192510001@s.whatsapp.net", rawPhone: "573192510001", pushName: "Virgin Mobile" })).toBe(false);
    expect(isMetaAiSender({ senderId: "148150702633067@lid", rawPhone: "148150702633067" })).toBe(false);
    expect(isMetaAiSender({ senderId: "0@s.whatsapp.net", rawPhone: "0" })).toBe(false);
    expect(isMetaAiSender({ senderId: "573166569719@s.whatsapp.net", rawPhone: "573166569719", pushName: "Eduardo" })).toBe(false);
  });

  it("3. Valida reportes inmobiliarios reales de Meta AI y rechaza confirmaciones administrativas cortas", () => {
    expect(isRealEstateMetaAiDigest("Sí, ya quedó así. Desde mañana viernes 1 de enero a las 8:00 a.m., cada reporte vendrá con imagen.")).toBe(false);
    expect(isRealEstateMetaAiDigest("Hola, ¿a qué hora lo quieres recibir cada día?")).toBe(false);

    const realDigest = `Hoy:
Desde mañana desaparecen la DTF y los créditos hipotecarios atados a ella pasan a la IBR a 3 meses.
• Código de Comercio art. 1340: corredor es intermediario independiente.
• Ley 820 de 2003: reajuste de arriendo de vivienda urbana cada 12 meses.
• Exclusividad y cláusula de protección en corretaje. galvisgiraldo.com colombiamove.com
Mañana sigo con avalúos y ACM en Colombia.
Noticias diarias bienes raíces
Diario a las 8:00 a.m.
Ver detalles`;

    expect(isRealEstateMetaAiDigest(realDigest)).toBe(true);

    const cleaned = sanitizeMetaAiRawDigest(realDigest);
    expect(cleaned).toContain("IBR a 3 meses");
    expect(cleaned).toContain("Ley 820 de 2003");
    expect(cleaned).not.toContain("galvisgiraldo.com");
    expect(cleaned).not.toContain("colombiamove.com");
    expect(cleaned).not.toContain("Ver detalles");
    expect(cleaned).not.toContain("Mañana sigo con");
    expect(cleaned).not.toContain("Noticias diarias bienes raíces");
  });

  it("4. Fusiona texto e imagen en mensajes separados (en cualquier orden) y conserva el texto más completo", async () => {
    const shortDigest =
      "Reporte inmobiliario: las tasas hipotecarias y la IBR a 3 meses impactan créditos de vivienda, cánones de arriendo bajo Ley 820 y contratos de corretaje comercial en Colombia durante 2027.";
    const longDigest =
      shortDigest +
      " Además, el Código de Comercio art. 1340 y art. 1341 definen los honorarios del corredor en compraventa, escrituración y registro notarial con base clara.";

    const first = await captureIncomingMetaAiDigest({
      dateBogota: "2027-01-01",
      text: shortDigest,
      messageId: "MSG-1",
      persistDirOverride: TEST_IMG_DIR,
    });
    expect(first.captured).toBe(true);
    expect(first.hasText).toBe(true);
    expect(first.hasImage).toBe(false);

    const fakeJpg = Buffer.alloc(6500, 0xab);
    const second = await captureIncomingMetaAiDigest({
      dateBogota: "2027-01-01",
      imageBuffer: fakeJpg,
      messageId: "MSG-2",
      persistDirOverride: TEST_IMG_DIR,
    });
    expect(second.captured).toBe(true);
    expect(second.hasText).toBe(true);
    expect(second.hasImage).toBe(true);
    expect(second.imagePath && fs.existsSync(second.imagePath)).toBe(true);

    const third = await captureIncomingMetaAiDigest({
      dateBogota: "2027-01-01",
      text: longDigest,
      messageId: "MSG-3",
      persistDirOverride: TEST_IMG_DIR,
    });
    expect(third.captured).toBe(true);

    const saved = await getCapturedMetaAiDigestForDate("2027-01-01");
    expect(saved?.cleanedText).toContain("art. 1341");
    expect(saved?.imagePath).toBeTruthy();
    expect(saved?.messageIds).toEqual(["MSG-1", "MSG-2", "MSG-3"]);

    const post = await buildVecyMarketingPostFromMetaAiDigest({
      digest: saved!,
      dateBogota: "2027-01-01",
      dayOfYear: 4, // variante 0: portal_match_comunidad
      skipLlm: true,
    });
    expect(post.usedMetaAiImage).toBe(true);
    expect(post.imagePath).toBe(saved?.imagePath);
    expect(post.channelCaption).toContain(VECY_OFFICIAL_GROUPS.grupo1.name);
    expect(post.channelCaption).toContain("Canal Oficial de VECY BIENES RAÍCES");
    expect(post.channelCaption).toContain("Súper Portal");
    expect(post.channelCaption).toContain("CRM");
    expect(post.channelCaption).toContain("MATCH efectivo");
    expect(post.channelCaption).not.toMatch(/\bGrupo\s*[123]\b/i);
    expect(post.channelCaption).not.toMatch(/wasi|qrador|metrocuadrado|fincara[ií]z|ciencuadras|wompi|whatsapp\s+empresarial/i);
    expect(post.groupBroadcastText).toContain(VECY_OFFICIAL_GROUPS.grupo1.name);
    expect(post.groupBroadcastText).not.toMatch(/\bGrupo\s*[123]\b/i);

    for (let d = 0; d < 4; d++) {
      const p = await buildVecyMarketingPostFromMetaAiDigest({
        digest: saved!,
        dateBogota: "2027-01-01",
        dayOfYear: d,
        skipLlm: true,
      });
      expect(p.channelCaption).not.toMatch(/\bGrupo\s*[123]\b/i);
      expect(p.groupBroadcastText).not.toMatch(/\bGrupo\s*[123]\b/i);
      expect(p.channelCaption).toMatch(/Súper Portal.*CRM|CRM.*MATCH/i);
    }
  });

  it("5. Recordatorio periódico en comunidad de Ofertas y Demandas: 4 variantes sin @todos, sin 'Grupo 1/2/3' y con títulos oficiales", () => {
    for (let i = 0; i < 4; i++) {
      const msg = buildGroup1EngagementReminderMessage(i);
      expect(msg).not.toMatch(/@todos\b|@all\b/i);
      expect(msg).not.toMatch(/\bGrupo\s*[123]\b/i);
      expect(msg).not.toMatch(/wasi|qrador|metrocuadrado|fincara[ií]z|ciencuadras|wompi|whatsapp\s+empresarial/i);
      expect(msg).toContain(VECY_OFFICIAL_GROUPS.grupo1.name);
      expect(msg).toMatch(/Súper Portal.*CRM/i);
      expect(msg).toMatch(/inmuebles?\s*\(Oferta|inmueble\s*\(Oferta/i);
      expect(msg).toMatch(/requerimientos?\s*\(Demanda|requerimiento\s*\(Demanda/i);
    }
    expect(buildGroup1EngagementReminderMessage(0)).toContain("cualquier ciudad de Colombia");
    expect(buildGroup1EngagementReminderMessage(0)).toContain("grupos externos");
    expect(buildGroup1EngagementReminderMessage(1)).toContain("IDECA");
    expect(buildGroup1EngagementReminderMessage(3)).toContain("150 fichas");

    for (let d = 0; d < 6; d++) {
      const teaser = buildVariedGroupTeaser({
        topicTitle: "Tasas Hipotecarias",
        teaserQuestion: "¿Qué opinas?",
        channelUrl: "https://whatsapp.com/channel/0029Vb5iYUYCMY0A94zqti1b",
        dayOfYear: d,
      });
      expect(teaser).not.toMatch(/\bGrupo\s*[123]\b/i);
      expect(teaser).toContain("Canal Oficial de VECY BIENES RAÍCES");
      expect(teaser).toMatch(/Súper Portal.*CRM/i);
      expect(teaser).toContain("MATCH efectivo");
    }
  });

  it("6. .markdownlint.json existe y es JSON válido con default=false y MD042=true", () => {
    const mlPath = path.resolve(".markdownlint.json");
    expect(fs.existsSync(mlPath)).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(mlPath, "utf-8"));
    expect(parsed.default).toBe(false);
    expect(parsed.MD042).toBe(true);
  });

  it("7. Encuestas vespertinas automáticas quedan detenidas por instrucción de Eduardo", async () => {
    await setEvolutionSeriesEnabled(false);
    await setLaunch2027Enabled(false);
    expect(ROUTINE_EVENING_POLLS_ENABLED).toBe(false);
    const res = await publishEveningPollNow(false);
    expect(res).toEqual({
      success: false,
      skipped: true,
      disabled: true,
      reason: "polls_paused_by_founder",
    });
  });

  it("8. extractMetaAiMessageText lee richResponseMessage/editedMessage e isMetaAiSender detecta 867051314767696@bot", () => {
    expect(isMetaAiSender({ senderId: "867051314767696@bot", rawPhone: "867051314767696" })).toBe(true);
    expect(isMetaAiSender({ senderId: "573192510001@s.whatsapp.net", rawPhone: "573192510001", pushName: "Virgin Mobile" })).toBe(false);
    expect(isMetaAiSender({ senderId: "0@s.whatsapp.net", rawPhone: "0" })).toBe(false);

    const richWrapped = {
      botInvokeMessage: {
        message: {
          richResponseMessage: {
            submessages: [
              { messageText: "Tasas hipotecarias y DTF/IBR hoy en Colombia." },
              { markdown: "Reajuste de arriendo según Ley 820 de 2003." },
            ],
          },
        },
      },
    };
    expect(extractMetaAiMessageText(richWrapped)).toContain("DTF/IBR");
    expect(extractMetaAiMessageText(richWrapped)).toContain("Ley 820 de 2003");

    const editedWrapped = {
      protocolMessage: {
        editedMessage: {
          extendedTextMessage: {
            text: "Panorama completo de avalúos ACM y corretaje art. 1340.",
          },
        },
      },
    };
    expect(extractMetaAiMessageText(editedWrapped)).toContain("art. 1340");
  });
});
