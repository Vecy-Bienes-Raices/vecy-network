import { describe, expect, it } from "vitest";
import {
  detectServiceSelfPromotion,
  evaluateGroupModerationPolicy,
} from "../_core/jania/groupModerationService";
import { esMensajeSpamOBasura } from "../_core/jania/heuristics";

describe("Moderación Grupo 3 y Grupos Oficiales — Publicidad de marketing y campañas (caso Carolina Rodríguez)", () => {
  it("elimina con DELETE_AND_WARN la oferta de campañas/marketing en Grupo 3 aunque llegue por @lid", () => {
    const carolinaMsg =
      "Lo mejor de hacer campañas conmigo es que mi algoritmo está optimizado para atraer clientes de marketing inmobiliario. Escríbeme para cotizar tus campañas.";

    expect(esMensajeSpamOBasura(carolinaMsg).isSpam).toBe(true);
    expect(detectServiceSelfPromotion(carolinaMsg).isSelfPromotion).toBe(true);

    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: carolinaMsg,
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "6206244520102@lid",
      fallbackName: "Carolina Rodríguez",
    });

    expect(decision.action).toBe("DELETE_AND_WARN");
    expect(decision.shouldDelete).toBe(true);
    expect(decision.reactionEmoji).toBe("🚫");
    expect(decision.warningMessage).toBeTruthy();
  });

  it("elimina publicidad sutil enviada desde el LID conocido de Carolina si no es ficha inmobiliaria real", () => {
    const subtlePromo =
      "Hola colegas, tengo cupos abiertos esta semana para potenciar tus ventas y manejar tu estrategia digital.";

    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: subtlePromo,
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "6206244520102@lid",
      fallbackName: "Carolina Rodríguez",
    });

    expect(decision.action).toBe("DELETE_AND_WARN");
    expect(decision.shouldDelete).toBe(true);
    expect(decision.reactionEmoji).toBe("🚫");
  });

  it("NO bloquea preguntas legítimas dirigidas a JanIA pidiendo ideas de marketing para un inmueble", () => {
    const legitimateQuestion =
      "Hola JanIA, ¿cómo me recomiendas mejorar el marketing inmobiliario de un apartamento en Cedritos?";

    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: legitimateQuestion,
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "573001112233@s.whatsapp.net",
      fallbackName: "Colega VECY",
    });

    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
  });

  it("NO bloquea comunicados del fundador en Grupo 3", () => {
    const founderMsg =
      "Colegas, en VECY activamos nuestras nuevas campañas de marketing inmobiliario para los socios.";

    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: founderMsg,
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: true,
      participantJid: "573166569719@s.whatsapp.net",
      fallbackName: "Eduardo Rivera",
    });

    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
  });
});
