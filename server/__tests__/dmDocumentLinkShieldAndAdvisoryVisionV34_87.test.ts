import { describe, expect, it } from "vitest";
import { sanitizeFakeDocumentLinksInDmReply } from "../_core/jania/handlers/dmHandler";
import { shouldSkipCommercialFlyerVisionInDm } from "../_core/whatsapp-match";

describe("v34.87 — Blindaje anti-enlaces /documentos rotos y ahorro de visión comercial en fotos de asesoría DM", () => {
  it("1. Elimina enlaces falsos /documentos/DOC-VECY-... preservando el texto útil de la respuesta", () => {
    const rawReply =
      "¡Excelente, Luz! Ya tomé nota exacta de los datos: el NIT del *Conjunto Campestre El Imperio* (809010359-6).\n\n" +
      "👉 Minuta_Legal_Inmobiliaria_VECY_DOC-VECY-968725-2026.pdf: https://vecygroup.com/documentos/DOC-VECY-968725-2026\n\n" +
      "📄 *Descarga tu documento aquí:* [Minuta_Legal_Inmobiliaria_VECY_DOC-VECY-968725-2026.pdf](https://vecy-bienes-raices.vercel.app/documentos/DOC-VECY-968725-2026)\n\n" +
      "Con este documento tienen todo el blindaje para radicarlo hoy mismo.";

    const cleaned = sanitizeFakeDocumentLinksInDmReply(rawReply, { hasAttachedPdf: false });
    expect(cleaned).not.toContain("/documentos/");
    expect(cleaned).not.toContain("DOC-VECY-968725-2026");
    expect(cleaned).toContain("NIT del *Conjunto Campestre El Imperio* (809010359-6)");
    expect(cleaned).toContain("tienen todo el blindaje para radicarlo hoy mismo");
  });

  it("2. Conserva intactos los enlaces oficiales reales de VECY (Agenda, Planes, AND y Google Reviews)", () => {
    const officialReply =
      "Puedes agendar en https://vecygroup.com/agenda, revisar planes en https://vecygroup.com/planes, " +
      "firmar en https://autenticaciondigital.and.gov.co/ y calificarnos en https://g.page/r/CctNbwU6UpX5EBM/review.";

    const cleaned = sanitizeFakeDocumentLinksInDmReply(officialReply);
    expect(cleaned).toBe(officialReply);
  });

  it("3. Salta extractFlyerVisionSafely en fotos DM sin caption cuando vienen dentro de asesoría/soporte (caso talanquera PH)", () => {
    const shouldSkip = shouldSkipCommercialFlyerVisionInDm({
      body: "",
      recentHistoryText:
        "Si, argumentan daño interno en el rotor automático de la talanquera pero no partió el asta. Adjunto foto para que analices bajo propiedad horizontal Ley 675.",
    });
    expect(shouldSkip).toBe(true);
  });

  it("4. Mantiene activo extractFlyerVisionSafely para flyers comerciales inmobiliarios en DM", () => {
    const flyerWithCaption = shouldSkipCommercialFlyerVisionInDm({
      body: "Vendo apartamento en Cedritos 3 habitaciones, te envío foto del flyer comercial",
      recentHistoryText: "Hola JanIA, te paso este inmueble",
    });
    expect(flyerWithCaption).toBe(false);

    const flyerWithoutContext = shouldSkipCommercialFlyerVisionInDm({
      body: "",
      recentHistoryText: "Hola JanIA, buenas tardes",
    });
    expect(flyerWithoutContext).toBe(false);
  });
});
