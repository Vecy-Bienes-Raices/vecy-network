import { describe, expect, it } from "vitest";
import {
  evaluateGroupModerationPolicy,
  hasExplicitAdminInvocationForJanIA,
  isAdminBroadcastOrThirdPersonJanIAMessage,
  isOfficialVecyNotice,
  shouldRespondToGroupAdminMessage,
} from "../_core/jania/groupModerationService";
import { processCirculoMessage } from "../_core/jania/handlers/circuloHandler";
import { processConsultingMessage } from "../_core/jania/handlers/consultingHandler";
import { MSG_COMUNICADO_MATCH_NETWORK, MSG_COMUNICADO_MATCH_CIRCULO } from "../_core/jania/prompts";

describe("v34.67: Silencio Absoluto ante Publicaciones/Comunicados de Admins y Fundadores en Grupos ($0 COP)", () => {
  it.each(["grupo1", "grupo2", "grupo3"] as const)("permite el comunicado de pruebas de un administrador en %s", groupKey => {
    const text = groupKey === "grupo1" ? MSG_COMUNICADO_MATCH_NETWORK : MSG_COMUNICADO_MATCH_CIRCULO;
    expect(evaluateGroupModerationPolicy({
      groupKey, text, isFounder: true, hasVideo: false, hasImageOrDoc: false,
      participantJid: "99000222@lid",
    })).toMatchObject({ action: "ALLOW", shouldDelete: false });
    expect(shouldRespondToGroupAdminMessage({ text })).toBe(false);
    expect(isOfficialVecyNotice(text, true)).toBe(true);
    expect(isOfficialVecyNotice(text, false)).toBe(false);
    expect(isOfficialVecyNotice("Vendo apartamento en Cedritos", true)).toBe(false);
    expect(text).not.toMatch(/te escribirá.*privado|contacto directo del otro/i);
  });

  it("1. Caso exacto de las capturas (comunicado de Eduardo con @all hablando de JanIA en 3ra persona): silencio absoluto incluso si @all incluye a JanIA en mentionedJid", () => {
    const adminBroadcast = `@all Hola colega, ¿cómo vas? 👋
Te comparto una invitación directa para cerrar negocios inmobiliarios sin perder tiempo.

Seguramente te ha pasado en otros grupos que publicas entre venta de cursos, publicidad de terceros, enlaces a otros grupos y cadenas, y cuando haces una pregunta o pides intervención de un administrador nadie contesta. Por eso consolidamos un espacio 100% enfocado en negocios reales y con administradora con IA 24/7 siempre atenta: 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴.

¿Por qué te conviene estar aquí?
• 🤖 Atención 24/7 por JanIA: Ingreso rápido, bienvenida organizada con reglamento y respuesta al instante cada vez que la etiquetas con @JanIA (incluso si viste un inmueble y no recuerdas cuál era, le preguntas y te entrega el código exacto).`;

    expect(isAdminBroadcastOrThirdPersonJanIAMessage(adminBroadcast, 50)).toBe(true);
    expect(
      shouldRespondToGroupAdminMessage({
        text: adminBroadcast,
        isQuotingBot: false,
        isBotInMentionedJids: true,
        mentionedJidCount: 50,
      }),
    ).toBe(false);
  });

  it("2. Comunicados o avisos normales de administradores sin citar ni pedirle acción a JanIA -> silencio absoluto", () => {
    expect(
      shouldRespondToGroupAdminMessage({
        text: "Colegas, hoy tenemos reunión de seguimiento a las 5pm.",
        isQuotingBot: false,
        isBotInMentionedJids: false,
        mentionedJidCount: 0,
      }),
    ).toBe(false);

    expect(
      shouldRespondToGroupAdminMessage({
        text: "@todos Bienvenidos a este canal oficial de VECY BIENES RAÍCES.",
        isQuotingBot: false,
        isBotInMentionedJids: true,
        mentionedJidCount: 25,
      }),
    ).toBe(false);
  });

  it("3. Cuando un admin SÍ cita, menciona individualmente o le pide actuar a JanIA -> sí responde", () => {
    expect(
      hasExplicitAdminInvocationForJanIA({
        text: "@JanIA por favor responde esta consulta de la colega",
      }),
    ).toBe(true);

    expect(
      shouldRespondToGroupAdminMessage({
        text: "JanIA, explícale a todos cómo funciona el 40/20/40",
        isQuotingBot: false,
      }),
    ).toBe(true);

    expect(
      shouldRespondToGroupAdminMessage({
        text: "Excelente aporte, revisa esto también",
        isQuotingBot: true,
      }),
    ).toBe(true);

    expect(
      shouldRespondToGroupAdminMessage({
        text: "@573192919978 ayúdale con el cálculo notarial",
        isQuotingBot: false,
        isBotInMentionedJids: true,
        mentionedJidCount: 1,
      }),
    ).toBe(true);
  });

  it("4. processCirculoMessage y processConsultingMessage NUNCA moderan ni eliminan mensajes de fundadores/admins (Eduardo / Jani / 3166569719)", async () => {
    const textWithForbiddenWords =
      "@all Hola colega, en otros grupos permiten venta de cursos, apuestas y spam, aquí no.";

    const circuloRes = await processCirculoMessage(
      textWithForbiddenWords,
      "573166569719@s.whatsapp.net",
      "Vecy Bienes Raíces",
    );
    expect(circuloRes.classification).not.toBe("VIOLACION_DE_NORMAS");
    expect(circuloRes.response).not.toContain("MENSAJE ELIMINADO");

    const consultingRes = await processConsultingMessage(
      textWithForbiddenWords,
      "573166569719@s.whatsapp.net",
      "Vecy Bienes Raíces",
    );
    expect(consultingRes.classification).not.toBe("VIOLACION_DE_NORMAS");
    expect(consultingRes.response).not.toContain("MENSAJE ELIMINADO");
  });
});
