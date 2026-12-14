import { describe, expect, it } from "vitest";
import { isNonRealEstateText } from "../_core/matching";
import { esMensajeSpamOBasura } from "../_core/jania/heuristics";
import {
  classifyGroup1NonListingMessage,
  detectWhatsAppAutoReplyMessage,
  evaluateGroupModerationPolicy,
} from "../_core/jania/groupModerationService";

describe("v34.74: Razonamiento de JanIA en grupos y filtro contextual inmobiliario ($0 COP)", () => {
  it("1. No rechaza con 🚫 la ficha real de Santa Bárbara con 'fachada ladrillo' ni el enlace de Wasi", () => {
    const realListingSantaBarbara = `VENDO CASA SANTA BARBARA
ATL
VENTA CASA SANTA BARBARA
1. Area 387m
2. Estrato 6
3. Antigüedad 10
4. 3 niveles
5. habitaciones
6. baños
7. balcones
8. estudio
9. sala comedor
10. cocina
11. zona lavandería
12. parqueaderos
13. Con chimenea, fachada ladrillo, puerta pibotante, pisos en madera, ventanas piso a techo, cada habitación con walking closet y baño, la principal con balcon y bañera, jardineras
14. Con piscina, gimnasio salón social sala cine, parqueaderos visitantes
15. Administración
16. $5.000 millones
17. calle 113 con 1 https://info.wasi.co/casa-venta-santa-barbara-bogota-dc/10489151`;

    expect(isNonRealEstateText(realListingSantaBarbara)).toBe(false);
    expect(esMensajeSpamOBasura(realListingSantaBarbara).isSpam).toBe(false);
  });

  it("2. Protege fichas inmobiliarias reales que mencionan términos constructivos o logísticos", () => {
    expect(
      isNonRealEstateText("Arriendo bodega industrial en Siberia con doble altura, piso en cemento y muelle para tractomulas $28 millones")
    ).toBe(false);
    expect(
      isNonRealEstateText("Vendo finca en Rionegro 3 hectáreas con casa campestre, vía de acceso en recebo y techo con tejas de zinc")
    ).toBe(false);
    expect(
      isNonRealEstateText("Vendo apartamento remodelado en Cedritos 85 m2 con pisos en cemento pulido y 2 baños")
    ).toBe(false);
    expect(
      isNonRealEstateText("Arriendo local comercial esquinero 120 m2 junto a estación de gasolina en Chapinero")
    ).toBe(false);
  });

  it("3. Sigue bloqueando anuncios genuinamente NO inmobiliarios (materiales, maquinaria, préstamos, empleo)", () => {
    expect(isNonRealEstateText("Vendo volqueta doble troque modelo 2020 en excelente estado")).toBe(true);
    expect(isNonRealEstateText("Vendo 500 bultos de cemento y 10.000 ladrillos puestos en obra")).toBe(true);
    expect(isNonRealEstateText("Alquilo retroexcavadora por horas para movimiento de tierra")).toBe(true);
    expect(isNonRealEstateText("Préstamos gota a gota sin fiador desembolso inmediato")).toBe(true);
    expect(isNonRealEstateText("Oferta de empleo se busca conductor con pase C2")).toBe(true);
  });

  it("4. Detecta respuestas automáticas de WhatsApp Business y las elimina silenciosamente sin responder como consulta", () => {
    const autoReplyText =
      "Hola! 👋 gracias por tu mensaje. En este momento me encuentro fuera de mi horario laboral. Revisaré tu mensaje y te responderé tan pronto como me sea posible. Gracias por tu comprensión que tengas un excelente día.";

    const detected = detectWhatsAppAutoReplyMessage(autoReplyText);
    expect(detected.isAutoReply).toBe(true);

    for (const groupKey of ["grupo1", "grupo2", "grupo3"] as const) {
      const decision = evaluateGroupModerationPolicy({
        groupKey,
        text: autoReplyText,
        hasVideo: false,
        hasImageOrDoc: false,
        participantJid: "573001112233@s.whatsapp.net",
      });
      expect(decision.action).toBe("DELETE_SILENT");
      expect(decision.shouldDelete).toBe(true);
      expect(decision.reactionEmoji).toBe("");
      expect(decision.warningMessage).toBeUndefined();
    }
  });

  it("5. No confunde una ficha inmobiliaria real que mencione horario de atención con auto-respuesta", () => {
    const realListingWithHours =
      "Vendo apartamento en Cedritos 92 m2, 3 habitaciones, 2 baños, 2 garajes, $480 millones. Visitas disponibles fuera de horario laboral con cita previa.";
    expect(detectWhatsAppAutoReplyMessage(realListingWithHours).isAutoReply).toBe(false);

    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: realListingWithHours,
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
  });

  it("6. classifyGroup1NonListingMessage distingue auto-respuesta, saludo corto, consulta real y comentario fuera de tema", () => {
    expect(
      classifyGroup1NonListingMessage(
        "Hola! gracias por tu mensaje. En este momento me encuentro fuera de mi horario laboral."
      )
    ).toBe("AUTO_REPLY");
    expect(classifyGroup1NonListingMessage("Muchas gracias colega, seguimos en contacto 🙏")).toBe(
      "SOCIAL_OR_SHORT_COMMENT"
    );
    expect(
      classifyGroup1NonListingMessage("¿Alguien sabe cómo calcular la retención en la fuente en una venta de casa?")
    ).toBe("REAL_CONSULTATION");
    expect(
      classifyGroup1NonListingMessage(
        "Opino que el mercado esta semana va a estar movido pero deberíamos hablar mejor del calendario del próximo mes en el sector"
      )
    ).toBe("OFF_TOPIC_COMMENT");
  });
});
