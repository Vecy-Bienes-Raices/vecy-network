import { describe, expect, it } from "vitest";
import { getGroupConsultationRedirect, requiresHumanPredialReview } from "../_core/jania/consultationHandoff";
import { processConsultingMessage } from "../_core/jania/handlers/consultingHandler";
import { processCirculoMessage } from "../_core/jania/handlers/circuloHandler";
import { executePredialAssistanceFromWhatsApp, hasPendingPredialSession } from "../_core/predialService";
import { processPrivateDmConversationalMessage } from "../_core/jania/handlers/dmHandler";
import { VECY_SOCIAL_NETWORKS } from "../../shared/const";

const chatId = "consulta-privada-de-prueba";
const chip = "AAA9999ZZZZ";
const document = "100.200.300";
const privateLink = VECY_SOCIAL_NETWORKS.whatsappJanIA;
const brokerLink = VECY_SOCIAL_NETWORKS.whatsappBrokerComercial;

describe("Privacidad de las consultas de JanIA en WhatsApp", () => {
  it.each([processConsultingMessage, processCirculoMessage])("redirige antes de consultar o devolver datos en el grupo", async (handler) => {
    const result = await handler(`Consulta predial ${chip} cédula ${document}`, chatId);
    expect(result).toMatchObject({ classification: "CONSULTA_GENERAL", privateConsultationRedirect: true });
    expect(result.response).toContain(privateLink);
    expect(result.response).not.toContain(chip);
    expect(result.response).not.toContain(document);
    expect(result.document).toBeUndefined();
    expect(hasPendingPredialSession(chatId)).toBe(false);
  });

  it("cubre un dato pegado solo, un mensaje citado y un PDF del consultorio", () => {
    expect(getGroupConsultationRedirect({ text: document })).toContain(privateLink);
    expect(getGroupConsultationRedirect({ text: "Sí, consulta", quotedText: `Predio ${chip}` })).toContain(privateLink);
    expect(getGroupConsultationRedirect({ text: "Te lo adjunto", hasDocument: true })).toContain(privateLink);
    expect(getGroupConsultationRedirect({ text: "Adjunto cédula", hasImage: true })).toContain(privateLink);
  });

  it("permite orientación general y evita tratar un precio o una mención como documento", () => {
    expect(getGroupConsultationRedirect({ text: "¿Qué es el impuesto predial?" })).toBeUndefined();
    expect(getGroupConsultationRedirect({ text: "@573192919978 Vendo apartamento por $900.000.000" })).toBeUndefined();
    expect(getGroupConsultationRedirect({ text: "¿Cómo consulto el predial?", identifiersOnly: true })).toBeUndefined();
  });

  it("dirige varios predios y vigencias a Eduardo antes de una consulta automática", async () => {
    const text = `Liquida el predial e intereses de mora de ${chip} y AAA9998ZZZZ para 2023 y 2025`;
    expect(requiresHumanPredialReview(text)).toBe(true);
    const group = await processConsultingMessage(text, chatId);
    const privateReply = await processPrivateDmConversationalMessage(text, chatId);
    for (const reply of [group.response, privateReply]) {
      expect(reply).toContain(brokerLink);
      expect(reply).toContain("honorarios");
      expect(reply).not.toContain(chip);
    }
  });

  it("distingue un dato pendiente de una factura que no se pudo obtener", async () => {
    const pending = await executePredialAssistanceFromWhatsApp(`Predial ${chip}`, chatId, true);
    expect(pending.reportText).toContain("Cédula o NIT del propietario");
    expect(pending.handoffRequired).toBeUndefined();
    const failed = await executePredialAssistanceFromWhatsApp(`Cédula ${document}`, chatId, true, { skipDownload: true });
    expect(failed.handoffRequired).toBe(true);
    expect(failed.reportText).toContain(brokerLink);
    expect(failed.reportText).not.toContain(document);
    expect(failed.pdfBuffer).toBeUndefined();
  });

  it("no bloquea simulaciones financieras/hipotecarias ni pre-liquidaciones sin identificadores privados", async () => {
    const finQuery =
      "Hola JanIA, simula crédito hipotecario vs leasing habitacional y Cap Rate para apartamento de $520 millones a 20 años, canon mensual $3.4 millones, admon $450 mil, predial $3 millones, y pre-liquida retención y ganancia ocasional si se vende luego con costo fiscal de $350 millones por 4 años de posesión";
    expect(getGroupConsultationRedirect({ text: finQuery })).toBeUndefined();
    const groupRes = await processConsultingMessage(`@JanIA ${finQuery}`, `${chatId}-fin`, "Camila Bróker");
    expect(groupRes.privateConsultationRedirect).not.toBe(true);
    expect(groupRes.response).toMatch(/SIMULACIÓN HIPOTECARIA|CAP RATE|PRE-LIQUIDACIÓN TRIBUTARIA/i);
  });

  it("protege Grupo 1 y grupos externos en processGroupBuffer para no descartar ofertas con matrícula/CHIP/NIT", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const whatsappSource = readFileSync(resolve(process.cwd(), "server/_core/whatsapp-match.ts"), "utf8");
    const match = whatsappSource.match(/if \(isConsultationGroup\) \{\s*const privateReply = getGroupConsultationRedirect\(/);
    expect(match).not.toBeNull();
    expect(whatsappSource).toContain("hasPrivateConsultationIdentifier(result.response) && hasPrivateConsultationIdentifier(inboundPrivateContext)");
  });

  it("preserva la nota útil de NIT sin dígito verificador junto al handoff de Eduardo sin exponer el documento", async () => {
    const nitDoc = "890300279";
    const failedNit = await executePredialAssistanceFromWhatsApp(
      `JanIA, predial: CHIP AAA0058EEXS y NIT ${nitDoc}`,
      `${chatId}-nit`,
      true,
      { skipDownload: true }
    );
    expect(failedNit.handoffRequired).toBe(true);
    expect(failedNit.reportText).toContain(brokerLink);
    expect(failedNit.reportText).toContain("sin el dígito de verificación");
    expect(failedNit.reportText).toContain("1 de enero de 2026");
    expect(failedNit.reportText).not.toContain(nitDoc);
  });
});
