import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { shouldDirectBypassToolResponse } from "../_core/jania/handlers/dmHandler";
import { selectContextualStickerForDm } from "../_core/jania/stickerService";

describe("v35.34.0 — Reporte RUES completo, bypass sin tope 40 chars, Croma Capa 0, sticker inteligente y salto 503", () => {
  it("1. shouldDirectBypassToolResponse aprueba reportes completos de empresa y cédula sin importar la longitud del mensaje", () => {
    const longCompanyPrompt =
      "Gracias a ti. Ahora averíguame por favor todo sobre esta empresa. Solo tengo el NIT 900.455.950-1";
    expect(longCompanyPrompt.length).toBeGreaterThan(40);
    expect(
      shouldDirectBypassToolResponse(
        "empresa",
        {
          reporteOficial:
            "🛡️ *VERIFICACIÓN OFICIAL DE EMPRESA — VECY BIENES RAÍCES* 🇨🇴\n📋 *Razón Social:* INVERSIONES PRS S A S",
        },
        longCompanyPrompt,
      ),
    ).toBe(true);

    const longCedulaPrompt =
      "Por favor verifícame antecedentes judiciales y EPS de la cédula 79249255 antes de agendar la visita";
    expect(longCedulaPrompt.length).toBeGreaterThan(40);
    expect(
      shouldDirectBypassToolResponse(
        "cedula",
        {
          reporteOficial:
            "🛡️ *VERIFICACIÓN OFICIAL DE IDENTIDAD — VECY BIENES RAÍCES* 🇨🇴\n👤 *Titular:* EDUARDO ARTURO RIVERA",
        },
        longCedulaPrompt,
      ),
    ).toBe(true);
  });

  it("2. selectContextualStickerForDm evita sticker ¡Gracias! en trámites en proceso o nuevas consultas técnicas", () => {
    const userPrompt =
      "Gracias a ti. Ahora averíguame por favor todo sobre esta empresa. Solo tengo el NIT 900.455.950-1";

    expect(
      selectContextualStickerForDm(
        userPrompt,
        "⏳ *CONSULTA OFICIAL EN PROCESO — RADICADO TRM-4TRRKG*",
        "test-sticker-rues-1",
        { bypassCooldown: true },
      ),
    ).toBeNull();

    expect(
      selectContextualStickerForDm(
        userPrompt,
        "🛡️ *VERIFICACIÓN OFICIAL DE EMPRESA — VECY BIENES RAÍCES* 🇨🇴\nINVERSIONES PRS S A S",
        "test-sticker-rues-2",
        { bypassCooldown: true },
      ),
    ).toBeNull();

    const pureThanks = selectContextualStickerForDm(
      "Muchas gracias JanIA, súper útil!",
      "Con mucho gusto, quedo atenta para lo que necesites.",
      "test-sticker-thanks-pure",
      { bypassCooldown: true },
    );
    expect(pureThanks?.key).toMatch(/^gracias_/);
  });

  it("3. Verifica en código que dmHandler preserva rawEmp.reportText, ruesService prioriza Croma y llm salta ante 503", () => {
    const dmSrc = fs.readFileSync(path.resolve("server/_core/jania/handlers/dmHandler.ts"), "utf-8");
    const ruesSrc = fs.readFileSync(path.resolve("server/_core/ruesService.ts"), "utf-8");
    const llmSrc = fs.readFileSync(path.resolve("server/_core/llm.ts"), "utf-8");

    expect(dmSrc).toContain("const baseReport = String(rawEmp?.reportText || \"\").trim()");
    expect(dmSrc).toContain("const isDirectEmpresaReport =");
    expect(ruesSrc).toContain("MOTOR 0 (Capa 0 Croma Oficial");
    expect(ruesSrc).toContain("let cromaAlreadyTried = false");
    expect(llmSrc).toContain("let model503Count = 0");
    expect(llmSrc).toContain("if (model503Count >= 2)");
  });
});
