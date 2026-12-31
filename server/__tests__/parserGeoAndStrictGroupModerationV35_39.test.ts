import { describe, it, expect } from "vitest";
import { buscarLugarColombia } from "../_core/colombia-geography";
import { extractIntersectionFromText, resolveIntersectionToBarrio } from "../_core/geography";
import { extractFallbackDataFromText, stripEmptyRentLabelLines } from "../_core/jania/parsers";
import {
  detectAbusiveOrMaliciousContent,
  evaluateGroupMediaModerationDecision,
  evaluateGroupModerationPolicy,
} from "../_core/jania/groupModerationService";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";

describe("v35.39.0 — Extracción geográfica/negocio (#8720 y #8725) y moderación estricta Grupos 1, 2 y 3", () => {
  it("1. Caso real #8720: 'avenida Boyacá con 167' resuelve a Bogotá/Suba/Cantalejo y nunca a Boyacá ni La Catedral", () => {
    const raw8720 =
      "Excelente apto para la venta a una cuadra de la avenida Boyaca con 167, de diez años, exterior, 90 mts, 3 alcobas, 3 baños, estudio, sala comedor con balcón, cocina abierta, zona de lavandería, dos garajes en línea, depósito. Valor $480.000.000. Admón $460.000";

    const lugar = buscarLugarColombia(raw8720);
    expect(lugar?.nombreCanonico).not.toBe("Boyacá");

    const coords = extractIntersectionFromText(raw8720);
    expect(coords).toEqual({ calle: 167, carrera: 72 });

    const geo = resolveIntersectionToBarrio(raw8720);
    expect(geo).toEqual(
      expect.objectContaining({
        barrio: "Cantalejo",
        localidad: "Suba",
        ciudad: "Bogotá, D.C.",
      }),
    );

    const parsed = extractFallbackDataFromText(raw8720);
    expect(parsed.city).toBe("Bogotá, D.C.");
    expect(parsed.zone).toBe("Cantalejo");
    expect(parsed.zone).not.toBe("La Catedral");
    expect(parsed.transactionType).toBe("venta");
    expect(parsed.price).toBe(480_000_000);
  });

  it("2. Protege extractIntersectionFromText contra falsos positivos tipo 'pisos 1 y 2' (La Catedral) y mantiene cruces reales", () => {
    expect(extractIntersectionFromText("Apto 3 alcobas, 2 baños, pisos 1 y 2, garajes 1 y 2")).toBeNull();
    expect(extractIntersectionFromText("Apartamento con 2 alcobas con 3 baños y 1 depósito")).toBeNull();
    expect(extractIntersectionFromText("Calle 127 con Cra 15")).toEqual({ calle: 127, carrera: 15 });
    expect(extractIntersectionFromText("Av. Cali con 80")).toEqual({ calle: 80, carrera: 86 });
    expect(extractIntersectionFromText("Calle 170 con Avenida Boyacá")).toEqual({ calle: 170, carrera: 72 });
  });

  it("3. Caso real #8725: 'Valor arriendo:' vacío no convierte venta en venta_o_arriendo y detecta 'Modelo Norte'", () => {
    const raw8725 =
      "VENTA APTO MODELO NORTE CLUB HOUSE $750.000.000\nCOD: RAFGU\nM2:98\nValor arriendo:\nAdmon: $400.000\nHabitaciones: 3\nBaños: 3\nParqueaderos: 2\nEstrato: 4";

    const stripped = stripEmptyRentLabelLines(raw8725);
    expect(stripped).not.toMatch(/Valor arriendo:/i);
    expect(stripped).toContain("Admon: $400.000");

    const dualReal = "VENTA: $750.000.000\nValor arriendo: $3.200.000\nAdmon: $400.000";
    expect(stripEmptyRentLabelLines(dualReal)).toContain("Valor arriendo: $3.200.000");

    const parsed = extractFallbackDataFromText(raw8725);
    expect(parsed.transactionType).toBe("venta");
    expect(parsed.city).toBe("Bogotá, D.C.");
    expect(parsed.zone).toBe("Modelo Norte");
    expect(parsed.price).toBe(750_000_000);
    expect(parsed.adminFee).toBe(400_000);

    const parsedDual = extractFallbackDataFromText(dualReal);
    expect(parsedDual.transactionType).toBe("venta_o_arriendo");
  });

  it("4. Moderación estricta: elimina y explica groserías, insultos y ataques malintencionados en Grupos 1, 2 y 3", () => {
    const groups = ["grupo1", "grupo2", "grupo3"] as const;
    const abusiveSamples = [
      "este grupo es una mierda",
      "hpta dejen de escribir",
      "malparidos no sirven para nada",
      "VECY es una estafa, no se metan a este grupo, son ladrones",
      "sálganse de este grupo, JanIA no sirve para nada",
      "Vendo packs xxx y chicas prepago",
    ];

    for (const groupKey of groups) {
      for (const sample of abusiveSamples) {
        const decision = evaluateGroupModerationPolicy({
          groupKey,
          text: sample,
          hasVideo: false,
          hasImageOrDoc: false,
          isFounder: false,
          participantJid: "573009998877@s.whatsapp.net",
          fallbackName: "Usuario",
        });
        expect(decision.action, `${groupKey}: ${sample}`).toBe("DELETE_AND_WARN");
        expect(decision.shouldDelete, `${groupKey}: ${sample}`).toBe(true);
        expect(decision.reactionEmoji, `${groupKey}: ${sample}`).toBe("🚫");
        expect(decision.warningMessage, `${groupKey}: ${sample}`).toContain("@573009998877");
        expect(decision.warningMessage, `${groupKey}: ${sample}`).toMatch(/Motivo:/i);
      }
    }

    // Video con grosería en Grupo 1 también se elimina (no se guía ni se conserva)
    const videoProfanity = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "miren esta mierda de grupo",
      hasVideo: true,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "573009998877@s.whatsapp.net",
    });
    expect(videoProfanity.action).toBe("DELETE_AND_WARN");
    expect(videoProfanity.shouldDelete).toBe(true);
  });

  it("5. Anti-falsos positivos en moderación: protege consultas jurídicas sobre estafas y energía prepago", () => {
    expect(
      detectAbusiveOrMaliciousContent("¿Cómo evitar una estafa inmobiliaria o falsa tradición en un CTL?").isAbusive,
    ).toBe(false);
    expect(
      detectAbusiveOrMaliciousContent("Casa en venta en Chía con servicios de energía prepago y medicina prepagada").isAbusive,
    ).toBe(false);

    const legalQueryG2 = evaluateGroupModerationPolicy({
      groupKey: "grupo2",
      text: "¿Cómo evitar una estafa inmobiliaria o falsa tradición en un CTL?",
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(legalQueryG2.action).toBe("ALLOW");
    expect(legalQueryG2.shouldDelete).toBe(false);

    const legitOfferG1 = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "VENDO APTO EN CEDRITOS 90 M2 3 ALCOBAS 2 BAÑOS $480.000.000",
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(legitOfferG1.action).toBe("ALLOW");
    expect(legitOfferG1.shouldDelete).toBe(false);

    // Fundadores siempre protegidos
    const founderMsg = evaluateGroupModerationPolicy({
      groupKey: "grupo2",
      text: "VENDO APTO EN CEDRITOS 90 M2 3 ALCOBAS $480.000.000",
      hasVideo: true,
      hasImageOrDoc: false,
      isFounder: true,
      participantJid: "573166569719@s.whatsapp.net",
    });
    expect(founderMsg.action).toBe("ALLOW");
    expect(founderMsg.shouldDelete).toBe(false);
  });

  it("6. Moderación de tema por grupo: borra y redirige ofertas/demandas en texto en Grupos 2 y 3, pero permite consultas", () => {
    const offerText = "VENDO APTO EN CEDRITOS 90 M2 3 ALCOBAS $480.000.000";
    const demandText = "BUSCO CASA EN ARRIENDO EN CHÍA 3 ALCOBAS PRESUPUESTO $4M";

    for (const groupKey of ["grupo2", "grupo3"] as const) {
      for (const sample of [offerText, demandText]) {
        const res = evaluateGroupModerationPolicy({
          groupKey,
          text: sample,
          hasVideo: false,
          hasImageOrDoc: false,
          isFounder: false,
          participantJid: "573004445566@s.whatsapp.net",
        });
        expect(res.action, `${groupKey}: ${sample}`).toBe("DELETE_AND_REDIRECT_LISTING");
        expect(res.shouldDelete, `${groupKey}: ${sample}`).toBe(true);
        expect(res.warningMessage, `${groupKey}: ${sample}`).toContain(VECY_OFFICIAL_GROUPS.grupo1.name);
        expect(res.warningMessage, `${groupKey}: ${sample}`).toContain(VECY_OFFICIAL_GROUPS[groupKey].name);
      }

      const offTopicVideo = evaluateGroupModerationPolicy({
        groupKey,
        text: "Miren este golazo de ayer jaja",
        hasVideo: true,
        hasImageOrDoc: false,
        isFounder: false,
        participantJid: "573004445566@s.whatsapp.net",
      });
      expect(offTopicVideo.action).toBe("DELETE_AND_WARN");
      expect(offTopicVideo.shouldDelete).toBe(true);
    }

    const realConsultationG2 = evaluateGroupModerationPolicy({
      groupKey: "grupo2",
      text: "¿Cuánto cuesta escriturar este apto en venta en Cedritos de $480M?",
      hasVideo: false,
      hasImageOrDoc: false,
      isFounder: false,
      participantJid: "573004445566@s.whatsapp.net",
    });
    expect(realConsultationG2.action).toBe("ALLOW");
    expect(realConsultationG2.shouldDelete).toBe(false);
  });

  it("7. Imágenes en Grupo 1: borra memes/tarjetas con texto OCR ajeno a inmuebles y protege fotos limpias", () => {
    const memeG1 = evaluateGroupMediaModerationDecision({
      groupKey: "grupo1",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: true,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: "Cuando te despiertas lunes y recuerdas que falta mucho para el viernes, sigue luchando campeón",
      },
      isFounder: false,
      participantJid: "573007776655@s.whatsapp.net",
    });
    expect(memeG1.action).toBe("DELETE_AND_WARN");
    expect(memeG1.shouldDelete).toBe(true);

    const cleanPhotoG1 = evaluateGroupMediaModerationDecision({
      groupKey: "grupo1",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: "",
      },
      isFounder: false,
      participantJid: "573007776655@s.whatsapp.net",
    });
    expect(cleanPhotoG1.action).toBe("ALLOW");
    expect(cleanPhotoG1.shouldDelete).toBe(false);
  });

  it("8. Ventas de artículos ajenos a bienes raíces se eliminan en los 3 grupos oficiales", () => {
    for (const groupKey of ["grupo1", "grupo2", "grupo3"] as const) {
      const res = evaluateGroupModerationPolicy({
        groupKey,
        text: "Vendo nevera Samsung y sofá cama usados en excelente estado",
        hasVideo: false,
        hasImageOrDoc: false,
        isFounder: false,
        participantJid: "573008889900@s.whatsapp.net",
      });
      expect(res.action).toBe("DELETE_AND_WARN");
      expect(res.shouldDelete).toBe(true);
    }
  });
});
