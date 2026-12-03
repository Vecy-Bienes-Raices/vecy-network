import { describe, expect, it } from "vitest";
import fs from "fs";
import {
  buildNonRealEstateBoundaryReply,
  checkNonRealEstatePrivateAbuse,
  checkStrictOffTopic,
} from "../_core/jania/heuristics";
import { isUserSatisfactionOrFeedbackReply } from "../_core/politenessService";
import {
  buildCompleteVecyAndJaniaGuide,
  buildVariedGroupTeaser,
  EDITORIAL_TOPICS_LIBRARY,
  selectNonRepeatingEditorialTopic,
  selectWeeklyServicesSpotlight,
} from "../_core/jania/editorialContentEngine";
import { getLlmUsageStats } from "../_core/geminiKeyManager";
import { classifyLlmReasoningComplexity } from "../_core/llm";

describe("Guardarraíl Anti-Abuso, Editorial Sin Repeticiones y Control de Gasto Gemini (v34.55 — $0 COP)", () => {
  it("1. Bloquea consultas de carbón/FOB/commodities y off-topic a $0 COP sin afectar inmuebles reales", () => {
    const carbonLoi = checkNonRealEstatePrivateAbuse(
      "Ya me llegó la LOI blanda de intención de compra de carbón térmico 10.500 BTU, léela con cuidado y dime qué le falta",
    );
    expect(carbonLoi.isOffTopic).toBe(true);
    expect(carbonLoi.reason).toContain("carbón");

    const carbonFollowUp = checkNonRealEstatePrivateAbuse("Es FOB puesto en puerto de Santa Marta", {
      recentHistoryText: "Ya revisé la LOI de compra de carbón térmico y sus toneladas métricas.",
    });
    expect(carbonFollowUp.isOffTopic).toBe(true);

    const boundary = buildNonRealEstateBoundaryReply(carbonLoi.reason, "Miguel");
    expect(boundary).toContain("EXCLUSIVAMENTE");
    expect(boundary).toContain("https://vecygroup.com");

    // Inmuebles reales (incluso en Santa Marta o Mesa de los Santos) JAMÁS deben bloquearse
    expect(checkStrictOffTopic("Vendo bodega 500 m2 en Santa Marta $1.800 millones").isOffTopic).toBe(false);
    expect(checkStrictOffTopic("Busco finca en venta en Mesa de los Santos 3 hectáreas").isOffTopic).toBe(false);
    expect(
      checkNonRealEstatePrivateAbuse("Necesito apartamento en arriendo en Cedritos 3 alcobas").isOffTopic,
    ).toBe(false);
  });

  it("2. Corrige el falso positivo 'No me gusta...' en isUserSatisfactionOrFeedbackReply", () => {
    const complaint = isUserSatisfactionOrFeedbackReply(
      "No me gusta que se esté duplicando lo que te envío y tu respuesta",
      true,
    );
    expect(complaint.isSatisfied).toBe(false);

    const followComplaint = isUserSatisfactionOrFeedbackReply(
      "¿Qué está pasando por qué siguen duplicando los mensajes?",
      true,
    );
    expect(followComplaint.isSatisfied).toBe(false);

    const positive = isUserSatisfactionOrFeedbackReply("¡Excelente servicio, me gustó muchísimo!", true);
    expect(positive.isSatisfied).toBe(true);
  });

  it("3. Motor editorial evita repeticiones (60 días), cubre pilares clave y rota los viernes con vecygroup.com", () => {
    const first = selectNonRepeatingEditorialTopic([], new Date("2026-12-02T14:00:00Z"));
    const second = selectNonRepeatingEditorialTopic([first.topicTitle], new Date("2026-12-02T14:00:00Z"));
    expect(second.key).not.toBe(first.key);

    const pillars = new Set(EDITORIAL_TOPICS_LIBRARY.map((t) => t.pillar));
    expect(pillars.has("matching_publicacion")).toBe(true);
    expect(pillars.has("tecnica_juridica")).toBe(true);
    expect(pillars.has("ventas_negociacion")).toBe(true);
    expect(pillars.has("marketing_proptech")).toBe(true);
    expect(pillars.has("tutorial_tramites")).toBe(true);
    expect(pillars.has("reglas_grupos")).toBe(true);
    expect(pillars.has("ecosistema_vecy")).toBe(true);

    const teaser = buildVariedGroupTeaser({
      topicTitle: first.topicTitle,
      teaserQuestion: first.teaserQuestion,
      channelUrl: "https://whatsapp.com/channel/0029Vb5iYUYCMY0A94zqti1b",
      dayOfYear: 336,
    });
    expect(teaser).toContain("https://vecygroup.com");

    const friday1 = selectWeeklyServicesSpotlight([], new Date("2026-12-04T23:00:00Z"));
    const friday2 = selectWeeklyServicesSpotlight([friday1.topicTitle], new Date("2026-12-04T23:00:00Z"));
    expect(friday2.key).not.toBe(friday1.key);
    expect(friday1.channelBody).not.toContain("vercel.app");

    const guide = buildCompleteVecyAndJaniaGuide("web");
    expect(guide).toContain("https://vecygroup.com/ofertas");
    expect(guide).toContain("40/20/40");
    expect(guide).toContain("85%–100%");
  });

  it("4. Control estricto de gasto Gemini: cap diario 30, modo FREE_ONLY=0 y allowPaidFailover=false en tools/crons", () => {
    const prevCap = process.env.GEMINI_PAID_DAILY_CAP;
    const prevFree = process.env.GEMINI_FREE_ONLY_MODE;
    try {
      delete process.env.GEMINI_PAID_DAILY_CAP;
      delete process.env.GEMINI_FREE_ONLY_MODE;
      expect(getLlmUsageStats().paidDailyCap).toBe(30);

      process.env.GEMINI_FREE_ONLY_MODE = "true";
      expect(getLlmUsageStats().paidDailyCap).toBe(0);
    } finally {
      if (prevCap !== undefined) process.env.GEMINI_PAID_DAILY_CAP = prevCap;
      else delete process.env.GEMINI_PAID_DAILY_CAP;
      if (prevFree !== undefined) process.env.GEMINI_FREE_ONLY_MODE = prevFree;
      else delete process.env.GEMINI_FREE_ONLY_MODE;
    }

    const toolClass = classifyLlmReasoningComplexity("¿Qué apartamentos tienes en Cedritos?", { hasTools: true });
    expect(toolClass.highReasoning).toBe(true);
    expect(toolClass.allowPaidFailover).toBe(false);

    const longSearchClass = classifyLlmReasoningComplexity("Noticias recientes del mercado de vivienda en Bogotá", {
      enableSearch: true,
    });
    expect(longSearchClass.allowPaidFailover).toBe(false);
  });

  it("5. Verifica integración del guardarraíl en DM/Web/Prompts y cron sin vercel.app ni paid failover", () => {
    const dmSrc = fs.readFileSync("server/_core/jania/handlers/dmHandler.ts", "utf-8");
    const webChatSrc = fs.readFileSync("server/_core/jania/handlers/webChatService.ts", "utf-8");
    const ragSrc = fs.readFileSync("server/_core/jania/promptRagService.ts", "utf-8");
    const cronSrc = fs.readFileSync("server/_core/cronService.ts", "utf-8");

    expect(dmSrc).toContain("checkNonRealEstatePrivateAbuse");
    expect(webChatSrc).toContain("checkNonRealEstatePrivateAbuse");
    expect(ragSrc).toContain("SOLO BIENES RAÍCES");
    expect(ragSrc).toContain("ECOSISTEMA VECYGROUP.COM, REGLAS Y JANIA");
    expect(cronSrc).toContain("selectNonRepeatingEditorialTopic");
    expect(cronSrc).toContain("selectWeeklyServicesSpotlight");
    expect(cronSrc).toContain("allowPaidFailover: false");
    expect(cronSrc).not.toContain("vecy-bienes-raices.vercel.app/jania");
  });
});
