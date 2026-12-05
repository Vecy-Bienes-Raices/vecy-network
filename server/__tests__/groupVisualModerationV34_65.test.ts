import { describe, expect, it } from "vitest";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  detectListingClassificationFromText,
  evaluateGroupMediaModerationDecision,
  hasNonConsultativeListingText,
} from "../_core/jania/groupModerationService";

describe("v34.65: Moderación Visual Real en Grupos 1, 2 y 3 para Imágenes/Capturas sin Texto ($0 COP)", () => {
  it("1. Caso exacto de la captura (Luisa Fernanda en Grupo 2): captura sin texto con 'Rento Hermosa casa salitre greco...' -> borra y redirige a Grupo 1", () => {
    const ocrSample =
      "Rento Hermosa casa salitre greco 4 pisos 4 parqueaderos 1 piso 2 aptoestudios 2 piso 3 habitaciones con clóset iluminación natural baño privado star de TV";

    expect(hasNonConsultativeListingText(ocrSample)).toBe(true);
    expect(detectListingClassificationFromText(ocrSample)).toBe("INMUEBLE");

    const decision = evaluateGroupMediaModerationDecision({
      groupKey: "grupo2",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: true,
        classification: "INMUEBLE",
        title: "Rento casa salitre greco",
        flyerVerbatimText: ocrSample,
      },
      isForwardedMedia: true,
      participantJid: "573145556677@s.whatsapp.net",
      fallbackName: "Luisa Fernanda",
    });

    expect(decision.action).toBe("DELETE_AND_REDIRECT_LISTING");
    expect(decision.shouldDelete).toBe(true);
    expect(decision.reactionEmoji).toBe("🚫");
    expect(decision.warningMessage).toContain("@573145556677");
    expect(decision.warningMessage).toContain(VECY_OFFICIAL_GROUPS.grupo1.inviteLink);
  });

  it("2. Respaldo anti-ceguera: si reenvían una imagen sin caption a Grupo 2/3 y visión falla (null), igualmente modera y redirige a Grupo 1", () => {
    const decision = evaluateGroupMediaModerationDecision({
      groupKey: "grupo2",
      captionText: "",
      visionResult: null,
      isForwardedMedia: true,
      participantJid: "573145556677@s.whatsapp.net",
      fallbackName: "Luisa Fernanda",
    });

    expect(decision.action).toBe("DELETE_AND_REDIRECT_LISTING");
    expect(decision.shouldDelete).toBe(true);
    expect(decision.warningMessage).toContain(VECY_OFFICIAL_GROUPS.grupo1.inviteLink);
  });

  it("3. Protege consultas legítimas con foto adjunta (CTL, contrato, avalúo/auditoría) en Grupo 2", () => {
    expect(
      hasNonConsultativeListingText("¿Cómo audito este arriendo de casa según Ley 820?"),
    ).toBe(false);

    const decision = evaluateGroupMediaModerationDecision({
      groupKey: "grupo2",
      captionText: "@JanIA por favor revisa esta cláusula del contrato de arriendo en la foto",
      visionResult: {
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: "Cláusula quinta canon de arrendamiento casa en Salitre",
      },
      isForwardedMedia: false,
      participantJid: "573109998877@s.whatsapp.net",
    });

    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
  });

  it("4. Elimina tarjetas navideñas o publicidad de cursos en imagen sin caption tanto en Grupo 1 como en Grupo 2", () => {
    const festiveG1 = evaluateGroupMediaModerationDecision({
      groupKey: "grupo1",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: "Feliz Navidad y Próspero Año Nuevo te desea nuestra familia",
      },
      participantJid: "573112223344@s.whatsapp.net",
    });
    expect(festiveG1.action).toBe("DELETE_AND_WARN");
    expect(festiveG1.shouldDelete).toBe(true);

    const courseG2 = evaluateGroupMediaModerationDecision({
      groupKey: "grupo2",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: "Masterclass de marketing inmobiliario cupos limitados inscríbete",
      },
      participantJid: "573112223344@s.whatsapp.net",
    });
    expect(courseG2.action).toBe("DELETE_AND_WARN");
    expect(courseG2.shouldDelete).toBe(true);
  });

  it("5. Exime siempre a fundadores y administradores del grupo", () => {
    const adminDecision = evaluateGroupMediaModerationDecision({
      groupKey: "grupo2",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: true,
        classification: "INMUEBLE",
        flyerVerbatimText: "Rento casa salitre",
      },
      isForwardedMedia: true,
      isFounder: true,
      participantJid: "573166569719@s.whatsapp.net",
    });
    expect(adminDecision.action).toBe("ALLOW");
    expect(adminDecision.shouldDelete).toBe(false);
  });
});
