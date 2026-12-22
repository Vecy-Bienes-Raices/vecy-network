import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { isPropertyEligibleForOpenShowcase } from "../_core/jania/catalogAndAgendaHelpers";
import {
  tokenizeQueryForRag,
  selectRelevantFounderTeachings,
  formatRelevantFounderTeachingsForPrompt,
  selectRelevantDoctrineModules,
  buildCompactDmSystemPrompt,
  buildCompactWebSystemPrompt,
} from "../_core/jania/promptRagService";
import { buildGeminiContentsFromMessages, MAX_AGENT_TOOL_STEPS } from "../_core/llm";

describe("JanIA Bloque 2 (v34.52) — Opción A Vitrina, RAG Dinámico (~90% menos tokens) y Bucle Multi-Herramienta ($0 COP)", () => {
  it("1. Opción A: isPropertyEligibleForOpenShowcase acepta portal web y ofertas con fotos, y excluye ofertas crudas de grupos sin fotos", () => {
    const now = Date.UTC(2026, 11, 2, 12, 0, 0);
    const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000);

    expect(
      isPropertyEligibleForOpenShowcase(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "web_admin_unified",
          createdAt: twoDaysAgo,
          images: [],
        },
        now,
      ),
    ).toBe(true);

    expect(
      isPropertyEligibleForOpenShowcase(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "whatsapp_group",
          createdAt: twoDaysAgo,
          images: ["https://cdn.vecygroup.com/foto1.jpg"],
        },
        now,
      ),
    ).toBe(true);

    // Oferta cruda de grupo sin fotos -> reservada exclusivamente para la Mesa de Coincidencias (85%-100%)
    expect(
      isPropertyEligibleForOpenShowcase(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "whatsapp_group",
          createdAt: twoDaysAgo,
          images: [],
        },
        now,
      ),
    ).toBe(false);
  });

  it("2. RAG Dinámico ($0 COP): selecciona máximo 5 directivas relevantes por consulta y solo 2 núcleo en saludos", () => {
    const tokens = tokenizeQueryForRag("Necesito sacar el predial con código CHIP y paz y salvo IDU en Bogotá");
    expect(tokens).toContain("predial");
    expect(tokens).toContain("chip");
    expect(tokens).toContain("idu");

    const predialTeachings = selectRelevantFounderTeachings("Factura predial CHIP AAA0123 y paz y salvo IDU");
    expect(predialTeachings.length).toBeGreaterThan(0);
    expect(predialTeachings.length).toBeLessThanOrEqual(5);

    const greetingTeachings = selectRelevantFounderTeachings("Hola buenos días");
    expect(greetingTeachings.length).toBeLessThanOrEqual(2);

    const formatted = formatRelevantFounderTeachingsForPrompt("comisión 40/20/40 y match");
    expect(formatted.length).toBeGreaterThan(0);
    expect(formatted.length).toBeLessThanOrEqual(4500);

    const legalDoctrine = selectRelevantDoctrineModules("¿Cómo funciona el pacto de retroventa y la promesa?");
    expect(legalDoctrine).toContain("Retroventa");
  });

  it("3. Prompts compactos DM y Web reducen tamaño en >85% (<12.000 chars), usan vecygroup.com y evitan contradicción JSON", () => {
    const dmPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "2 de diciembre de 2026, 4:00 p. m.",
      timeOfDay: "tarde",
      timeSalutation: "Buenas tardes",
      isOngoingChat: false,
      isFirstTimeUser: true,
      displayName: "Camila",
      userMessage: "Qué apartamentos tienes en venta en Cedritos?",
    });
    expect(dmPrompt.length).toBeLessThan(12000);
    expect(dmPrompt).toContain("https://vecygroup.com/");
    expect(dmPrompt).toContain("Buenas tardes");
    expect(dmPrompt).toContain("Camila");
    expect(dmPrompt).toContain("Usa un solo término para la misma idea");

    const webPrompt = buildCompactWebSystemPrompt({
      liveStats: "Total inmuebles: 100",
      userContextInstruction: "Usuario registrado: Eduardo",
      userMessage: "Quiero agendar un estudio de títulos CTL",
    });
    expect(webPrompt.length).toBeLessThan(12000);
    expect(webPrompt).toContain("https://vecygroup.com/");
    expect(webPrompt).toContain("PROHIBIDO emitir objetos JSON");
    expect(webPrompt).toContain("Usa un solo término para la misma idea");
    expect(webPrompt).not.toContain("FORMATO ESTRICTO DE SALIDA EN JSON");
  });

  it("4. llm.ts serializa multi-paso functionCall -> functionResponse adjuntando media al último mensaje de usuario con texto", () => {
    expect(MAX_AGENT_TOOL_STEPS).toBe(3);

    const contents = buildGeminiContentsFromMessages(
      [
        { role: "user", content: "Busca apartamentos en Cedritos y calcula notaría" },
        {
          role: "assistant",
          content: "",
          functionCall: { name: "consultar_catalogo_inmuebles_vecy", args: { tipoInmueble: "apartamento", zona: "Cedritos" } },
        },
        {
          role: "tool",
          name: "consultar_catalogo_inmuebles_vecy",
          content: "{}",
          functionResponse: { totalEncontrados: 1 },
        },
      ],
      { imageBuffer: "BASE64_IMG" },
    );

    expect(contents).toHaveLength(3);
    expect(contents[0].role).toBe("user");
    expect(contents[0].parts).toEqual([
      { text: "Busca apartamentos en Cedritos y calcula notaría" },
      { inlineData: { mimeType: "image/jpeg", data: "BASE64_IMG" } },
    ]);
    expect(contents[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: {
            name: "consultar_catalogo_inmuebles_vecy",
            args: { tipoInmueble: "apartamento", zona: "Cedritos" },
          },
        },
      ],
    });
    expect(contents[2]).toEqual({
      role: "user",
      parts: [
        {
          functionResponse: {
            name: "consultar_catalogo_inmuebles_vecy",
            response: { totalEncontrados: 1 },
          },
        },
      ],
    });
  });

  it("5. Verificación estructural en dmHandler.ts y janIA.ts del bucle multi-tool, historial en síntesis y prompt RAG", () => {
    const dmSrc = fs.readFileSync(path.resolve("server/_core/jania/handlers/dmHandler.ts"), "utf-8");
    const janiaRouterSrc = fs.readFileSync(path.resolve("server/routers/janIA.ts"), "utf-8");

    expect(dmSrc).toContain("buildCompactDmSystemPrompt");
    expect(dmSrc).toContain("MAX_AGENT_TOOL_STEPS");
    expect(dmSrc).toContain("shouldDirectBypassToolResponse");
    expect(dmSrc).toContain("vitrina_publica_vecygroup");
    expect(dmSrc).toContain("recentHistory?: Array");
    expect(janiaRouterSrc).toContain("buildCompactWebSystemPrompt");
  });
});
