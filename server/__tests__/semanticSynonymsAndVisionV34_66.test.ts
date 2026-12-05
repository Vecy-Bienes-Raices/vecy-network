import { describe, expect, it } from "vitest";
import { isValidFlyerVisionExtraction } from "../_core/jania/vision";
import { hasStrongRealEstateListingSignals } from "../_core/jania/heuristics";
import {
  detectListingClassificationFromText,
  evaluateGroupMediaModerationDecision,
  hasNonConsultativeListingText,
} from "../_core/jania/groupModerationService";

describe("v34.66: Comprensión Semántica de Sinónimos en Visión, Ingesta y Moderación ($0 COP)", () => {
  it("1. isValidFlyerVisionExtraction no descarta capturas de chat clasificadas como INMUEBLE/REQUERIMIENTO aunque isFlyerOrBanner sea false o falte precio/teléfono", () => {
    expect(
      isValidFlyerVisionExtraction({
        isFlyerOrBanner: false,
        classification: "INMUEBLE",
        transactionType: "arriendo",
        propertyType: "casa",
        title: "Casa en renta Salitre Greco",
        flyerVerbatimText: "Rento Hermosa casa salitre greco 4 pisos 4 parqueaderos",
      }),
    ).toBe(true);

    expect(
      isValidFlyerVisionExtraction({
        isFlyerOrBanner: false,
        classification: "REQUERIMIENTO",
        transactionType: "venta",
        propertyType: "bodega",
        title: "Solicitud urgente de bodega Fontibón",
        flyerVerbatimText: "",
      }),
    ).toBe(true);

    // Sigue descartando fotos ambientales limpias sin texto comercial
    expect(
      isValidFlyerVisionExtraction({
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        transactionType: "venta",
        flyerVerbatimText: "",
      }),
    ).toBe(false);
  });

  it("2. Reconoce sinónimos cotidianos y modismos de DEMANDA (solicitud, requerimiento, necesidad, me piden, ubicando, cliente quiere)", () => {
    const demandSamples = [
      "Solicitud urgente de bodega en Fontibón 500 m2 con parqueadero",
      "Necesidad de cliente: apartamento 3 alcobas en Cedritos",
      "Demanda activa: mi cliente quiere casa campestre en Chía",
      "Nos piden local comercial en Usaquén para alquilar",
      "Estamos ubicando lote industrial de 2000 metros en Siberia",
    ];

    for (const sample of demandSamples) {
      expect(hasStrongRealEstateListingSignals(sample)).toBe(true);
      expect(hasNonConsultativeListingText(sample)).toBe(true);
      expect(detectListingClassificationFromText(sample)).toBe("REQUERIMIENTO");
    }
  });

  it("3. Reconoce sinónimos de OFERTA (oferto, liquidación, remate, disponible para renta, alquilo, rento) y fichas puramente descriptivas", () => {
    const offerSamples = [
      "Oferto hermosa casa en Salitre 4 pisos 4 parqueaderos 2 aptoestudios",
      "En liquidación apartamento 2 alcobas Chapinero 78 m2",
      "Disponible para renta oficina 80 m2 en El Chicó con 2 garajes",
      "Alquilo local comercial esquinero con 2 baños",
      "Casa en Salitre Greco, 4 pisos, 4 parqueaderos, 3 habitaciones y terraza",
    ];

    for (const sample of offerSamples) {
      expect(hasStrongRealEstateListingSignals(sample)).toBe(true);
      expect(hasNonConsultativeListingText(sample)).toBe(true);
      expect(detectListingClassificationFromText(sample)).toBe("INMUEBLE");
    }
  });

  it("4. Protege consultas jurídicas/tributarias que usen esos mismos sinónimos (no las confunde con anuncios)", () => {
    const legalConsults = [
      "¿Cuál es la comisión en una solicitud de arriendo comercial?",
      "¿Cómo redactor un contrato de renta de casa bajo Ley 820?",
      "Consulta: ¿qué impuesto aplica en una liquidación o venta de apartamento?",
    ];

    for (const q of legalConsults) {
      expect(hasNonConsultativeListingText(q)).toBe(false);
      const dec = evaluateGroupMediaModerationDecision({
        groupKey: "grupo2",
        captionText: q,
        visionResult: { isFlyerOrBanner: false, classification: "CONSULTA_GENERAL", flyerVerbatimText: "" },
        participantJid: "573109998877@s.whatsapp.net",
      });
      expect(dec.action).toBe("ALLOW");
    }
  });
});
