import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveNameAndGender } from "../_core/nameAndGenderResolver";
import {
  enforceGenderConcordance,
  fixNamedVocativeGenderMismatches,
} from "../_core/jania/parsers";
import { buildCompactDmSystemPrompt } from "../_core/jania/promptRagService";

describe("v34.81: Detección, razonamiento y concordancia gramatical de género M/F/N ($0 COP)", () => {
  it("1. Corrige el caso real de producción ('mi estimada Eduardo' -> 'mi estimado Eduardo') e incluso con género neutro N", () => {
    const rawFromProd = "¡Jajaja, qué ocurrencia, mi estimada Eduardo! 🙈 Menos mal por aquí sí estamos despiertos.";
    expect(enforceGenderConcordance(rawFromProd, "M")).toBe(
      "¡Jajaja, qué ocurrencia, mi estimado Eduardo! 🙈 Menos mal por aquí sí estamos despiertos.",
    );

    // Incluso si el perfil de WhatsApp era genérico (gender = "N"), fixNamedVocativeGenderMismatches repara por nombre propio
    expect(enforceGenderConcordance("Qué ocurrencia, mi estimada Eduardo y querido Jani!", "N")).toBe(
      "Qué ocurrencia, mi estimado Eduardo y querida Jani!",
    );
    expect(fixNamedVocativeGenderMismatches("Estimado Jani, Bienvenida Carlos, amiga Diego, amigo Diana")).toBe(
      "Estimada Jani, Bienvenida Carlos, amigo Diego, amiga Diana",
    );
  });

  it("2. Protege la primera persona femenina de JanIA mientras ajusta trato dirigido al usuario", () => {
    const replyToEduardo =
      "¡Claro, mi estimada Eduardo! Estoy atenta y lista para ayudarte; quedas registrada en VECY. Un abrazo, tu amiga.";
    const fixedEduardo = enforceGenderConcordance(replyToEduardo, "M");
    expect(fixedEduardo).toContain("mi estimado Eduardo");
    expect(fixedEduardo).toContain("Estoy atenta y lista");
    expect(fixedEduardo).toContain("quedas registrado");

    const replyToJani =
      "¡Bienvenido, estimado Jani! Estoy lista para apoyarte; quedas registrado hoy.";
    const fixedJani = enforceGenderConcordance(replyToJani, "F");
    expect(fixedJani).toContain("Bienvenida");
    expect(fixedJani).toContain("estimada Jani");
    expect(fixedJani).toContain("Estoy lista");
    expect(fixedJani).toContain("quedas registrada");
  });

  it("3. Resuelve correctamente nombres masculinos y femeninos frecuentes en Colombia y preserva retrocompatibilidad", () => {
    for (const maleName of ["Eduardo", "Jhonny", "Ferney", "Harvey", "Elías", "Matías", "Carlos Alberto"]) {
      const r = resolveNameAndGender(maleName);
      expect(r.gender).toBe("M");
      expect(r.isFemale).toBe(false);
      expect(r.courtesyWord).toBe("estimado");
    }

    for (const femaleName of ["Jani", "Marisol", "Maribel", "Liseth", "Jazmín", "Noemí", "Jeannette", "Astrid", "Ana María"]) {
      const r = resolveNameAndGender(femaleName);
      expect(r.gender).toBe("F");
      expect(r.isFemale).toBe(true);
      expect(r.courtesyWord).toBe("estimada");
    }

    // Retrocompatibilidad exacta Suite 85 para saludos genéricos / perfil corporativo
    const corporate = resolveNameAndGender("Vecy Bienes Raíces");
    expect(corporate.gender).toBe("N");
    expect(corporate.displayName).toBe("colega");

    const genericHola = resolveNameAndGender("Hola");
    expect(genericHola.displayName).toBe("colega");
    expect(genericHola.genderTerm).toBe("estimada colega");
  });

  it("4. buildCompactDmSystemPrompt exige trato MASCULINO para Eduardo, FEMENINO para Jani y NEUTRO para N", () => {
    const eduPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "miércoles 16 de diciembre, 00:29",
      timeOfDay: "Noche",
      timeSalutation: "Buenas noches",
      isOngoingChat: true,
      isFirstTimeUser: false,
      displayName: "Eduardo",
      userGender: "M",
      courtesyWord: "estimado",
      userMessage: "Dime, bróker",
      isEduardo: true,
    });
    expect(eduPrompt).toContain("MASCULINO");
    expect(eduPrompt).toContain("estimado Eduardo");

    const janiPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "miércoles 16 de diciembre, 00:29",
      timeOfDay: "Noche",
      timeSalutation: "Buenas noches",
      isOngoingChat: true,
      isFirstTimeUser: false,
      displayName: "Jani",
      userGender: "F",
      courtesyWord: "estimada",
      userMessage: "Hola",
      isJani: true,
    });
    expect(janiPrompt).toContain("FEMENINO");
    expect(janiPrompt).toContain("estimada Jani");

    const neutralPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "miércoles 16 de diciembre, 00:29",
      timeOfDay: "Noche",
      timeSalutation: "Buenas noches",
      isOngoingChat: false,
      isFirstTimeUser: true,
      displayName: "",
      userGender: "N",
      courtesyWord: "estimada",
      userMessage: "Hola info",
    });
    expect(neutralPrompt).toContain("NEUTRO/NO DETERMINADO");
  });

  it("5. Inspección estática: dmHandler recalcula nameInfo para Eduardo/Jani/trustedContact y webChatService usa tri-estado F/M/N", () => {
    const dmSrc = fs.readFileSync("server/_core/jania/handlers/dmHandler.ts", "utf-8");
    const webSrc = fs.readFileSync("server/_core/jania/handlers/webChatService.ts", "utf-8");

    expect(dmSrc).toContain('nameInfo = resolveNameAndGender("Eduardo", timeSalutation)');
    expect(dmSrc).toContain('nameInfo = resolveNameAndGender("Jani", timeSalutation)');
    expect(dmSrc).toContain('nameInfo.gender === "F"');
    expect(dmSrc).toContain('nameInfo.gender === "M"');
    expect(dmSrc).toContain("NEUTRO / NO CONFIRMADO");

    expect(webSrc).toContain('nameInfo.gender === "F"');
    expect(webSrc).toContain('nameInfo.gender === "M"');
    expect(webSrc).toContain("Neutro / aún no confirmado");
  });
});
