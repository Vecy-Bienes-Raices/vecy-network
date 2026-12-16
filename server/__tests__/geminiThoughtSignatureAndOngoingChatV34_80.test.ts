import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGeminiContentsFromMessages } from "../_core/llm";
import { getBogotaDateKey } from "../_core/jania/sessionManager";
import { shouldTriggerCiphertextSessionAssert } from "../_core/whatsapp-match";

describe("v34.80: Fix Gemini thought_signature multi-tool, fin saludos repetidos en fallback y fecha Bogotá ($0 COP)", () => {
  it("1. buildGeminiContentsFromMessages conserva thoughtSignature/modelParts cuando existen, inyecta skip_thought_signature_validator si ensureThoughtSignature=true y preserva contrato retrocompatible", () => {
    const withRealSignature = buildGeminiContentsFromMessages(
      [
        { role: "user", content: "Verifica Multiproyectos S.A.S." },
        {
          role: "assistant",
          content: "",
          functionCall: {
            name: "consultar_empresa_o_nit",
            args: { query: "Multiproyectos S.A.S." },
            thoughtSignature: "SIG_REAL_GEMINI_XYZ",
          },
          modelParts: [
            {
              functionCall: {
                name: "consultar_empresa_o_nit",
                args: { query: "Multiproyectos S.A.S." },
              },
              thoughtSignature: "SIG_REAL_GEMINI_XYZ",
            },
          ],
        },
        {
          role: "tool",
          name: "consultar_empresa_o_nit",
          content: "{}",
          functionResponse: { ok: true },
        },
      ],
      { ensureThoughtSignature: true },
    );

    expect(withRealSignature[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: {
            name: "consultar_empresa_o_nit",
            args: { query: "Multiproyectos S.A.S." },
          },
          thoughtSignature: "SIG_REAL_GEMINI_XYZ",
        },
      ],
    });

    // Fallback seguro cuando falta thoughtSignature en modo con herramientas
    const injectedFallback = buildGeminiContentsFromMessages(
      [
        {
          role: "assistant",
          content: "",
          functionCall: { name: "consultar_catalogo_inmuebles_vecy", args: { zona: "Chicó" } },
        },
      ],
      { ensureThoughtSignature: true },
    );
    expect(injectedFallback[0].parts[0].thoughtSignature).toBe("skip_thought_signature_validator");

    // Retrocompatibilidad por defecto (sin ensureThoughtSignature)
    const legacyDefault = buildGeminiContentsFromMessages([
      {
        role: "assistant",
        content: "",
        functionCall: { name: "consultar_catalogo_inmuebles_vecy", args: { zona: "Chicó" } },
      },
    ]);
    expect(legacyDefault[0].parts[0].thoughtSignature).toBeUndefined();
  });

  it("2. flattenToolsToText=true aplana turnos functionCall/functionResponse para rescates sin tools sin disparar HTTP 400", () => {
    const flattened = buildGeminiContentsFromMessages(
      [
        { role: "user", content: "Verifica Multiproyectos S.A.S." },
        {
          role: "assistant",
          content: "",
          functionCall: { name: "consultar_empresa_o_nit", args: { query: "Multiproyectos S.A.S." } },
          modelParts: [
            {
              functionCall: { name: "consultar_empresa_o_nit", args: { query: "Multiproyectos S.A.S." } },
              thoughtSignature: "SIG_REAL",
            },
          ],
        },
        {
          role: "tool",
          name: "consultar_empresa_o_nit",
          content: JSON.stringify({ estado: "ACTIVA", nit: "900123456" }),
          functionResponse: { estado: "ACTIVA", nit: "900123456" },
        },
      ],
      { flattenToolsToText: true },
    );

    expect(flattened).toHaveLength(3);
    for (const turn of flattened) {
      for (const part of turn.parts) {
        expect(part.functionCall).toBeUndefined();
        expect(part.functionResponse).toBeUndefined();
        expect(typeof part.text).toBe("string");
      }
    }
    expect(flattened[1].parts[0].text).toContain("consultar_empresa_o_nit");
    expect(flattened[2].parts[0].text).toContain("ACTIVA");
  });

  it("3. getBogotaDateKey mantiene el calendario oficial de Colombia (America/Bogota) en horario nocturno", () => {
    // 2026-12-15 23:08 hora Bogotá = 2026-12-16 04:08 UTC (en UTC ya sería día 16, en Bogotá sigue siendo 15)
    const nightBogota = new Date("2026-12-16T04:08:00.000Z");
    expect(getBogotaDateKey(nightBogota)).toBe("2026-12-15");
  });

  it("4. Inspección estática: propagación de thoughtSignature/modelParts y fin de saludos repetidos en catch de dmHandler", () => {
    const llmSrc = fs.readFileSync("server/_core/llm.ts", "utf-8");
    const dmSrc = fs.readFileSync("server/_core/jania/handlers/dmHandler.ts", "utf-8");
    const webSrc = fs.readFileSync("server/_core/jania/webToolsService.ts", "utf-8");

    expect(llmSrc).toContain("thoughtSignature");
    expect(llmSrc).toContain("modelParts: parts");
    expect(llmSrc).toContain("flattenToolsToText: true");

    expect(dmSrc).toContain("fnCall.thoughtSignature");
    expect(dmSrc).toContain("modelParts");
    expect(dmSrc).toContain("if (lastToolExecution)");
    expect(dmSrc).toContain("const welcomeMsg = isOngoingChat");
    expect(dmSrc).toContain("const fallback = isOngoingChat");

    expect(webSrc).toContain("fnCall.thoughtSignature");
    expect(webSrc).toContain("modelParts");
  });

  it("5. shouldTriggerCiphertextSessionAssert cubre también 'No sessions available' con cooldown de 10 min", () => {
    const map = new Map<string, number>();
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No sessions available",
        map,
        10_000_000,
      ),
    ).toBe(true);
    expect(
      shouldTriggerCiphertextSessionAssert(
        "573001112233:0@s.whatsapp.net",
        "No sessions available",
        map,
        10_060_000,
      ),
    ).toBe(false);
  });
});
