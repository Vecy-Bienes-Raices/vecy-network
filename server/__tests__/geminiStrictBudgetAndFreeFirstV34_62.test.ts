import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import axios from "axios";
import {
  clearAllCooldowns,
  estimateGeminiCallCostCop,
  evaluatePaidBudgetAvailability,
  geminiKeyManager,
  getLlmUsageStats,
  hydrateLlmBudgetFromDb,
  isPaidBudgetAvailable,
  persistLlmBudgetToDb,
  recordLlmUsage,
  resetLlmUsageStatsForTests,
} from "../_core/geminiKeyManager";
import { invokeLLM, PAID_SAFE_RESCUE_MODELS, clearUnavailableModelsCache } from "../_core/llm";
import { clearFlyerVisionCacheForTests, extractFlyerVision } from "../_core/jania/vision";
import { getTtsGlobalDailyCap, getTtsUserDailyCap } from "../_core/whatsapp-utils";

describe("Blindaje Financiero Estricto Gemini <= $8.000 COP/mes & Free-First (v34.62 — $0 COP)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllCooldowns();
    clearUnavailableModelsCache();
    clearFlyerVisionCacheForTests();
    resetLlmUsageStatsForTests();
  });

  it("1. Estima costos reales en COP (flash-lite < flash < pro, groundedSearch y fallback conservador)", () => {
    const liteCost = estimateGeminiCallCostCop({
      model: "gemini-3.5-flash-lite",
      promptTokens: 5000,
      outputTokens: 500,
    });
    const flashCost = estimateGeminiCallCostCop({
      model: "gemini-3.5-flash",
      promptTokens: 5000,
      outputTokens: 500,
    });
    const proCost = estimateGeminiCallCostCop({
      model: "gemini-4-carbon",
      promptTokens: 5000,
      outputTokens: 500,
    });
    const searchCost = estimateGeminiCallCostCop({
      model: "gemini-3.5-flash-lite",
      promptTokens: 1000,
      outputTokens: 200,
      groundedSearch: true,
    });
    const fallbackCost = estimateGeminiCallCostCop();

    expect(liteCost).toBeLessThan(flashCost);
    expect(flashCost).toBeLessThan(proCost);
    expect(searchCost).toBeGreaterThan(100);
    expect(fallbackCost).toBe(15);
  });

  it("2. Respeta techos diario ($260 COP), mensual ($8.000 COP), por usuario (2/día) y persiste/hidrata en store", async () => {
    resetLlmUsageStatsForTests();
    const userA = "573001112233@s.whatsapp.net";
    const userB = "573009998877@s.whatsapp.net";

    const initialStats = getLlmUsageStats();
    expect(initialStats.paidDailyCapCop).toBe(260);
    expect(initialStats.paidMonthlyCapCop).toBe(8000);
    expect(initialStats.paidUserDailyCap).toBe(2);

    // Límite por usuario (2 rescates/día)
    recordLlmUsage(true, { model: "gemini-3.5-flash-lite", promptTokens: 4000, outputTokens: 400, userId: userA });
    recordLlmUsage(true, { model: "gemini-3.5-flash-lite", promptTokens: 4000, outputTokens: 400, userId: userA });
    expect(evaluatePaidBudgetAvailability(userA)).toEqual({
      allowed: false,
      reason: "user_daily_cap_exhausted",
    });
    expect(isPaidBudgetAvailable(userB)).toBe(true);

    // Persistencia e hidratación tras reinicio simulado
    const memStore = new Map<string, any>();
    await persistLlmBudgetToDb({
      store: {
        set: async (k, v) => {
          memStore.set(k, v);
        },
      },
    });
    expect(memStore.size).toBe(2);

    resetLlmUsageStatsForTests();
    expect(getLlmUsageStats().tier2PaidCalls).toBe(0);

    await hydrateLlmBudgetFromDb({
      store: {
        get: async (k) => memStore.get(k) ?? null,
      },
    });
    expect(getLlmUsageStats().tier2PaidCalls).toBe(2);
    expect(getLlmUsageStats().monthlyPaidCalls).toBe(2);
    expect(getLlmUsageStats().dailyCostCop).toBeGreaterThan(0);
    expect(getLlmUsageStats().budgetHydratedFromDb).toBe(true);

    // Superar techo diario COP (260 COP) bloquea incluso a otro usuario
    for (let i = 0; i < 20; i++) {
      recordLlmUsage(true, { userId: `other_${i}` }); // 15 COP c/u -> > 260 COP
    }
    expect(evaluatePaidBudgetAvailability(userB)).toEqual({
      allowed: false,
      reason: "daily_budget_exhausted",
    });
  });

  it("3. En producción simulada, invokeLLM agota TODOS los modelos en claves gratuitas antes de usar pago, usa PAID_SAFE_RESCUE_MODELS y elimina googleSearch pago", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVitest = process.env.VITEST;
    const prevWorkerId = process.env.VITEST_WORKER_ID;
    const prevPaid = process.env.GEMINI_PAID_KEY;
    const prevFreeKeys = process.env.GEMINI_FREE_KEYS;

    resetLlmUsageStatsForTests();
    clearAllCooldowns();
    clearUnavailableModelsCache();

    const calledUrls: string[] = [];
    const calledPayloads: any[] = [];

    const postSpy = vi.spyOn(axios, "post").mockImplementation(async (url: string, body: any) => {
      calledUrls.push(url);
      calledPayloads.push(body);
      if (!url.includes("AQ.Ab8RN6Kik_MOCK_PAID_KEY_c7ePwg")) {
        const err: any = new Error("Rate limit 429");
        err.response = { status: 429, data: { error: { message: "Resource exhausted" } } };
        throw err;
      }
      return {
        data: {
          candidates: [{ content: { parts: [{ text: "Respuesta rescatada con flash-lite económico." }] } }],
          usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 300 },
        },
      } as any;
    });

    try {
      process.env.NODE_ENV = "production";
      delete process.env.VITEST;
      delete process.env.VITEST_WORKER_ID;
      process.env.GEMINI_FREE_KEYS = "test_free_key_1,test_free_key_2";
      process.env.GEMINI_PAID_KEY = "AQ.Ab8RN6Kik_MOCK_PAID_KEY_c7ePwg";

      const result = await invokeLLM({
        messages: [
          { role: "system", content: "Eres JanIA" },
          { role: "user", content: "Consulta jurídica compleja sobre sucesión" },
        ],
        highReasoning: true,
        allowPaidFailover: true,
        enableSearch: true,
        userId: "573001234567@s.whatsapp.net",
      });

      expect(result.choices[0].message.content).toContain("Respuesta rescatada");
      expect(postSpy).toHaveBeenCalled();

      // Debe haber probado múltiples modelos gratuitos (no solo el primero) antes de llegar al pago
      const freeCalls = calledUrls.filter((u) => !u.includes("MOCK_PAID_KEY"));
      const paidCalls = calledUrls.filter((u) => u.includes("MOCK_PAID_KEY"));
      expect(freeCalls.length).toBeGreaterThanOrEqual(8);
      expect(paidCalls.length).toBe(1);

      // El rescate pago debe usar el primer modelo seguro económico y SIN googleSearch
      expect(paidCalls[0]).toContain(`/models/${PAID_SAFE_RESCUE_MODELS[0]}:`);
      expect(PAID_SAFE_RESCUE_MODELS).not.toContain("gemini-4-carbon");
      expect(PAID_SAFE_RESCUE_MODELS).not.toContain("gemini-3.8-flash");
      const paidPayload = calledPayloads[calledUrls.length - 1];
      expect(paidPayload.tools).toBeUndefined();

      const stats = getLlmUsageStats();
      expect(stats.tier2PaidCalls).toBe(1);
      expect(stats.dailyCostCop).toBeGreaterThan(0);
      expect(stats.dailyCostCop).toBeLessThan(10);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = prevVitest;
      if (prevWorkerId === undefined) delete process.env.VITEST_WORKER_ID;
      else process.env.VITEST_WORKER_ID = prevWorkerId;
      if (prevPaid === undefined) delete process.env.GEMINI_PAID_KEY;
      else process.env.GEMINI_PAID_KEY = prevPaid;
      if (prevFreeKeys === undefined) delete process.env.GEMINI_FREE_KEYS;
      else process.env.GEMINI_FREE_KEYS = prevFreeKeys;
      resetLlmUsageStatsForTests();
      clearAllCooldowns();
    }
  }, 30000);

  it("4. vision.ts y voiceTranscription.ts operan a $0 COP (sin getPaidKey), y vision deduplica por SHA-256", async () => {
    const visionSrc = fs.readFileSync("server/_core/jania/vision.ts", "utf-8");
    const voiceSrc = fs.readFileSync("server/_core/voiceTranscription.ts", "utf-8");

    expect(visionSrc).not.toContain("getPaidKey");
    expect(voiceSrc).not.toContain("getPaidKey");
    expect(voiceSrc).toContain("isKeyInCooldown");

    clearFlyerVisionCacheForTests();
    const sampleBase64 = Buffer.from("fake-image-payload-for-dedupe-check").toString("base64");
    const postSpy = vi.spyOn(axios, "post").mockResolvedValue({
      data: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    isFlyerOrBanner: false,
                    classification: "CONSULTA_GENERAL",
                    transactionType: "venta",
                    flyerVerbatimText: "",
                  }),
                },
              ],
            },
          },
        ],
      },
    } as any);

    const first = await extractFlyerVision(sampleBase64, "image/jpeg");
    const second = await extractFlyerVision(sampleBase64, "image/jpeg");

    expect(first?.classification).toBe("CONSULTA_GENERAL");
    expect(second?.classification).toBe("CONSULTA_GENERAL");
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toContain("gemini-3.5-flash-lite");
  });

  it("5. propertiesHandler corta fotos ambientales de grupo a $0 COP y TTS usa defaults conservadores", () => {
    const propsSrc = fs.readFileSync("server/_core/jania/handlers/propertiesHandler.ts", "utf-8");
    expect(propsSrc).toContain("isEnvironmentalGroupPhotoOnly");
    expect(propsSrc).toContain("compactGroupExtractionSystemPrompt");
    expect(propsSrc).toContain("allowPaidFailover: (isGroup && !isWebUser) ? false : undefined");

    const prevUserCap = process.env.TTS_USER_DAILY_CAP;
    const prevGlobalCap = process.env.TTS_GLOBAL_DAILY_CAP;
    try {
      delete process.env.TTS_USER_DAILY_CAP;
      delete process.env.TTS_GLOBAL_DAILY_CAP;
      expect(getTtsUserDailyCap()).toBe(3);
      expect(getTtsGlobalDailyCap()).toBe(25);
    } finally {
      if (prevUserCap !== undefined) process.env.TTS_USER_DAILY_CAP = prevUserCap;
      else delete process.env.TTS_USER_DAILY_CAP;
      if (prevGlobalCap !== undefined) process.env.TTS_GLOBAL_DAILY_CAP = prevGlobalCap;
      else delete process.env.TTS_GLOBAL_DAILY_CAP;
    }

    expect(typeof geminiKeyManager.evaluatePaidBudgetAvailability).toBe("function");
  });
});
