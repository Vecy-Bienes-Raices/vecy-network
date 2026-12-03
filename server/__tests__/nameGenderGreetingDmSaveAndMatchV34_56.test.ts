import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { resolveNameAndGender, isGenericOrNumericName } from "../_core/nameAndGenderResolver";
import {
  enforceGenderConcordance,
  ensureColombiaTimeGreetingAndGender,
  getGreetingByTime,
} from "../_core/jania/parsers";
import { buildCompactDmSystemPrompt } from "../_core/jania/promptRagService";
import {
  formatUserMatchCodesMessage,
  isDirectDmPropertyOfferOrCompleteDemand,
  isUserMatchCheckRequest,
} from "../_core/jania/dmListingAndMatchService";

describe("Nombre + Género M/F, Saludo Horario Colombia, Guardado DM y Códigos MATCH (v34.56)", () => {
  it("1. resolveNameAndGender identifica correctamente nombres femeninos sin '-a', diminutivos, excepciones masculinas en '-a' y cuentas comerciales neutras", () => {
    const jani = resolveNameAndGender("Jani Alves");
    expect(jani.displayName).toBe("Jani");
    expect(jani.isFemale).toBe(true);
    expect(jani.gender).toBe("F");

    const lincy = resolveNameAndGender("Lincy Hoyos");
    expect(lincy.displayName).toBe("Lincy");
    expect(lincy.gender).toBe("F");

    const joshua = resolveNameAndGender("Joshua Martínez");
    expect(joshua.displayName).toBe("Joshua");
    expect(joshua.isFemale).toBe(false);
    expect(joshua.gender).toBe("M");

    const comercial = resolveNameAndGender("MERCADO OFERTA PROMOCION");
    expect(isGenericOrNumericName("MERCADO OFERTA PROMOCION")).toBe(true);
    expect(comercial.gender).toBe("N");
    expect(comercial.displayName).toBe("");
  });

  it("2. Saludo horario oficial de Colombia (mañana/tarde/noche) reemplaza 'Hola' genérico y NO repite saludo si isOngoingChat=true", () => {
    // 08:30 AM Bogotá = 13:30 UTC
    expect(getGreetingByTime(new Date("2026-12-02T13:30:00Z"))).toBe("Buenos días");
    // 15:00 PM Bogotá = 20:00 UTC
    expect(getGreetingByTime(new Date("2026-12-02T20:00:00Z"))).toBe("Buenas tardes");
    // 21:00 PM Bogotá = 02:00 UTC día siguiente
    expect(getGreetingByTime(new Date("2026-12-03T02:00:00Z"))).toBe("Buenas noches");

    const fixedMorning = ensureColombiaTimeGreetingAndGender("¡Hola, María! Bienvenido a Vecy.", {
      timeSalutation: "Buenos días",
      displayName: "María",
      isOngoingChat: false,
      gender: "F",
    });
    expect(fixedMorning).toContain("¡Buenos días, María! 👋");
    expect(fixedMorning).toContain("Bienvenida a Vecy.");

    const ongoingReply = ensureColombiaTimeGreetingAndGender("Perfecto, estimado Carlos, ya quedas registrada.", {
      timeSalutation: "Buenas noches",
      displayName: "Carlos",
      isOngoingChat: true,
      gender: "M",
    });
    expect(ongoingReply).not.toMatch(/^¡Buenas noches/);
    expect(ongoingReply).toContain("estimado Carlos");
    expect(ongoingReply).toContain("quedas registrado");
  });

  it("3. enforceGenderConcordance respeta el género M/F del usuario sin alterar el femenino propio de JanIA ('estoy lista', 'quedo atenta')", () => {
    const fFixed = enforceGenderConcordance(
      "Estimado Carlos, bienvenido. Estoy lista y quedo atenta para ayudarte; ya quedas registrado.",
      "F",
    );
    expect(fFixed).toContain("Estimada Carlos, bienvenida.");
    expect(fFixed).toContain("Estoy lista y quedo atenta");
    expect(fFixed).toContain("quedas registrada");

    const mFixed = enforceGenderConcordance(
      "Estimada María, bienvenida. Quedo atenta para apoyarte; te dejo verificada.",
      "M",
    );
    expect(mFixed).toContain("Estimado María, bienvenido.");
    expect(mFixed).toContain("Quedo atenta");
    expect(mFixed).toContain("te dejo verificado");
  });

  it("4. buildCompactDmSystemPrompt inyecta género del usuario y regla obligatoria de saludo horario", () => {
    const promptF = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "miércoles, 2 de diciembre de 2026, 20:30",
      timeOfDay: "noche",
      timeSalutation: "Buenas noches",
      isOngoingChat: false,
      isFirstTimeUser: true,
      displayName: "Adriana",
      userGender: "F",
      userMessage: "Hola JanIA",
    });
    expect(promptF).toContain("FEMENINO");
    expect(promptF).toContain("¡Buenas noches, Adriana! 👋");
    expect(promptF).toContain("+57 316 656 9719");
  });

  it("5. isDirectDmPropertyOfferOrCompleteDemand detecta ofertas y demandas completas en DM sin falsos positivos en consultas legales/ACM/catálogo", () => {
    expect(
      isDirectDmPropertyOfferOrCompleteDemand(
        "Vendo apartamento en Cedritos Bogotá, 90 m2, 3 alcobas, 2 baños, valor $480 millones, comparto 50/50",
      ),
    ).toEqual({ shouldSave: true, kind: "offer" });

    expect(
      isDirectDmPropertyOfferOrCompleteDemand(
        "Ofrezco casa en arriendo con opción de compra en Chía, 180 m2, canon $4.2 millones",
      ),
    ).toEqual({ shouldSave: true, kind: "offer" });

    expect(
      isDirectDmPropertyOfferOrCompleteDemand(
        "Busco apartamento en venta en Chapinero Bogotá, mínimo 80 m2, 2 alcobas, presupuesto hasta $520 millones",
      ),
    ).toEqual({ shouldSave: true, kind: "demand" });

    // No deben guardarse como inmueble consultas legales, avalúos, catálogo ni preguntas de matches
    expect(
      isDirectDmPropertyOfferOrCompleteDemand("¿Cuánto vale el avalúo o m2 de un apartamento en Cedritos de 90 m2?").shouldSave,
    ).toBe(false);
    expect(
      isDirectDmPropertyOfferOrCompleteDemand("Necesito una minuta de contrato de arrendamiento Ley 820 para apartamento en Bogotá").shouldSave,
    ).toBe(false);
    expect(
      isDirectDmPropertyOfferOrCompleteDemand("¿Tienes algún apartamento en venta en Cedritos?").shouldSave,
    ).toBe(false);
    expect(
      isDirectDmPropertyOfferOrCompleteDemand("¿Hay algún match o coincidencia para mi apartamento en Cedritos?").shouldSave,
    ).toBe(false);
  });

  it("6. isUserMatchCheckRequest y formatUserMatchCodesMessage entregan códigos #M..., cero teléfonos de contrapartes y remiten a Jani o Eduardo al +57 316 656 9719", () => {
    expect(isUserMatchCheckRequest("Hola JanIA, ¿hay coincidencias o match para mi inmueble?")).toBe(true);
    expect(isUserMatchCheckRequest("Muéstrame qué códigos del match tengo activos")).toBe(true);
    expect(isUserMatchCheckRequest("Necesito liquidar gastos notariales")).toBe(false);

    const msg = formatUserMatchCodesMessage({
      displayName: "Adriana",
      savedRecordCode: "PROP-7890",
      savedKind: "offer",
      matches: [
        {
          matchCode: "#M15801",
          score: 94,
          summary: "Demanda de apartamento (venta)",
          zone: "Cedritos, Bogotá",
          priceLabel: "$480.000.000 COP",
        },
        {
          matchCode: "#M15802",
          score: 88,
          summary: "Demanda de apartamento (venta)",
          zone: "Santa Bárbara, Bogotá",
        },
      ],
    });

    expect(msg).toContain("PROP-7890");
    expect(msg).toContain("#M15801");
    expect(msg).toContain("#M15802");
    expect(msg).toContain("Jani Alves o Eduardo Rivera");
    expect(msg).toContain("+57 316 656 9719");
    expect(msg).toContain("Bandeja de Coincidencias");
  });

  it("7. Verificación estática del cableado en dmHandler.ts, consultingHandler.ts y circuloHandler.ts", () => {
    const dmSrc = fs.readFileSync(path.join(process.cwd(), "server/_core/jania/handlers/dmHandler.ts"), "utf-8");
    const g2Src = fs.readFileSync(path.join(process.cwd(), "server/_core/jania/handlers/consultingHandler.ts"), "utf-8");
    const g3Src = fs.readFileSync(path.join(process.cwd(), "server/_core/jania/handlers/circuloHandler.ts"), "utf-8");

    expect(dmSrc).toContain("ensureColombiaTimeGreetingAndGender");
    expect(dmSrc).toContain("saveDmListingAndCheckMatches");
    expect(dmSrc).toContain("lookupUserMatchesAndFormatReply");
    expect(dmSrc).toContain("userGender: nameInfo.gender");
    expect(g2Src).toContain("ensureColombiaTimeGreetingAndGender");
    expect(g3Src).toContain("ensureColombiaTimeGreetingAndGender");
  });
});
