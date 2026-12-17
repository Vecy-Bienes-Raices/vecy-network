import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  formatUserMatchCodesMessage,
  sanitizeMatchPublicText,
} from "../_core/jania/dmListingAndMatchService";
import {
  JANIA_WEB_TOOL_NAMES,
  getJaniaWebTools,
} from "../_core/jania/webToolsService";
import {
  buildWebChatLlmContext,
  persistWebGeneratedImage,
} from "../_core/jania/handlers/webChatService";

describe("VECY v34.57 — Paridad WhatsApp ↔ Chat Web, Blindaje MATCH (#M...) y Respaldo ADRES ($0 COP)", () => {
  it("sanitizeMatchPublicText elimina teléfonos externos, wa.me de terceros y correos externos, conservando líneas VECY, precios COP y saltos de línea", () => {
    const raw =
      "Apartamento en Cedritos 3105551234 o +57 315 888 9999.\n\n" +
      "Contacto externo https://wa.me/573105551234 y agente@inmobiliaria.com.\n" +
      "Valor: $450.000.000 COP — Oficial: +57 316 656 9719 (https://wa.me/573166569719).";

    const clean = sanitizeMatchPublicText(raw);

    expect(clean).not.toContain("3105551234");
    expect(clean).not.toContain("315 888 9999");
    expect(clean).not.toContain("wa.me/573105551234");
    expect(clean).not.toContain("agente@inmobiliaria.com");
    expect(clean).toContain("$450.000.000 COP");
    expect(clean).toContain("316 656 9719");
    expect(clean).toContain("https://wa.me/573166569719");
    expect(clean).toContain("\n\n");
  });

  it("formatUserMatchCodesMessage entrega códigos #M..., oculta teléfonos/correos inyectados, explica para qué sirven y cómo gestionarlos con Eduardo o Jani al 3166569719", () => {
    const reply = formatUserMatchCodesMessage({
      displayName: "Carlos",
      savedRecordCode: "REQ-910",
      savedKind: "demand",
      matches: [
        {
          matchCode: "#M404",
          score: 94,
          summary: "Apartamento Cedritos llamar 3124567890 o broker@externo.co",
          zone: "Cedritos",
          priceLabel: "$450.000.000 COP",
        },
      ],
    });

    expect(reply).toContain("*#M404*");
    expect(reply).not.toContain("*94%*");
    expect(reply).not.toContain("$450.000.000 COP");
    expect(reply).not.toContain("Cedritos");
    expect(reply).not.toContain("3124567890");
    expect(reply).not.toContain("broker@externo.co");
    expect(reply).toContain("¿Para qué sirven estos códigos del MATCH?");
    expect(reply).toContain("¿Cómo gestionarlos paso a paso");
    expect(reply).toContain("Jani Alves o Eduardo Rivera");
    expect(reply).toContain("+57 316 656 9719");
    expect(reply).toContain("Bandeja de Coincidencias");
  });

  it("JANIA_WEB_TOOL_NAMES y getJaniaWebTools incluyen registro, consulta de códigos MATCH y Estudio Creativo", () => {
    expect(JANIA_WEB_TOOL_NAMES.has("registrar_inmueble_o_requerimiento")).toBe(true);
    expect(JANIA_WEB_TOOL_NAMES.has("consultar_matches_o_codigo")).toBe(true);
    expect(JANIA_WEB_TOOL_NAMES.has("generar_imagen_creativa_whatsapp")).toBe(true);

    const declNames = getJaniaWebTools()[0].functionDeclarations.map((d: any) => d.name);
    expect(declNames).toContain("registrar_inmueble_o_requerimiento");
    expect(declNames).toContain("consultar_matches_o_codigo");
    expect(declNames).toContain("generar_imagen_creativa_whatsapp");
  });

  it("buildWebChatLlmContext expone gender (F/M/N) y timeGreeting oficial de Colombia", async () => {
    const ctxF = await buildWebChatLlmContext({
      message: "Hola, soy Camila y busco apartamento",
      userId: "web-test-camila-v34-57",
      registeredName: "Camila",
      hasPreviousMessages: false,
    });
    expect(ctxF.gender).toBe("F");
    expect(ctxF.resolvedDisplayName).toBe("Camila");
    expect(["Buenos días", "Buenas tardes", "Buenas noches"]).toContain(ctxF.timeGreeting);

    const ctxN = await buildWebChatLlmContext({
      message: "Hola, consulto desde una cuenta nueva",
      userId: "web-test-neutro-v34-57",
      registeredName: null,
      hasPreviousMessages: false,
    });
    expect(["F", "M", "N"]).toContain(ctxN.gender);
    expect(["Buenos días", "Buenas tardes", "Buenas noches"]).toContain(ctxN.timeGreeting);
  });

  it("persistWebGeneratedImage retorna ruta segura en /uploads/jania-media/ y undefined ante buffer vacío", () => {
    expect(persistWebGeneratedImage(undefined, "x.png")).toBeUndefined();
    expect(persistWebGeneratedImage(Buffer.alloc(0), "x.png")).toBeUndefined();
    const url = persistWebGeneratedImage(Buffer.from("png-mock"), "Flyer Subachoque!.png");
    expect(url).toBe("/uploads/jania-media/Flyer_Subachoque_.png");
  });

  it("Auditoría estática de blindaje en janIA.ts, dmHandler.ts, JanIAConsole.tsx e identityVerificationService.ts", () => {
    const janIaRouterSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routers/janIA.ts"),
      "utf-8",
    );
    expect(janIaRouterSrc).toContain("lookupUserMatchesAndFormatReply");
    expect(janIaRouterSrc).toContain("matches: []");
    expect(janIaRouterSrc).toContain("ensureColombiaTimeGreetingAndGender");
    expect(janIaRouterSrc).toContain("imageUrl: generatedImageUrl");

    const dmHandlerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/dmHandler.ts"),
      "utf-8",
    );
    const matchCaseStart = dmHandlerSrc.indexOf('case "consultar_matches_o_codigo":');
    const matchCaseEnd = dmHandlerSrc.indexOf('case "registrar_inmueble_o_requerimiento":');
    const matchCaseSnippet = dmHandlerSrc.slice(matchCaseStart, matchCaseEnd);
    expect(matchCaseSnippet).not.toContain("/eduardo/i.test(_userName");
    expect(matchCaseSnippet).not.toContain("/jani/i.test(_userName");
    expect(matchCaseSnippet).toContain('caller?.channel === "web" ? caller.isAdmin');
    expect(matchCaseSnippet).not.toContain("uid.includes");

    const consoleSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/JanIAConsole.tsx"),
      "utf-8",
    );
    expect(consoleSrc).toContain("message.imageUrl");
    expect(consoleSrc).toContain("Descargar Imagen");

    const identitySrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/identityVerificationService.ts"),
      "utf-8",
    );
    expect(identitySrc).toContain("https://www.adres.gov.co/consulte-su-eps");
  });
});
