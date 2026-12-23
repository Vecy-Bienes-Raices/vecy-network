import { VECY_SOCIAL_NETWORKS } from "../../../shared/const";
import type { JanIAResult } from "./types";

const chipPattern = /\bAAA\d{4}[A-Z0-9]{4}\b/gi;
const propertyTaxTopic = /\b(?:predial(?:es)?|impuestos?\s+(?:de\s+(?:un|los)\s+)?predios?|secretar[ií]a\s+de\s+hacienda)\b/i;
const confidentialDocument = /\b(?:c[eé]dula(?:s)?|pasaporte(?:s)?|documento(?:s)?\s+de\s+identidad|escritura(?:s)?|certificado\s+de\s+tradici[oó]n|factura\s+predial|recibo\s+predial)\b/i;
const labeledIdentifier = /(?:\b(?:c[eé]dula(?:\s+de\s+(?:ciudadan[ií]a|extranjer[ií]a))?|c\.?[ce]\.?|dni|ppt|nit|identificaci[oó]n|documento(?:\s+de\s+identidad)?|matr[ií]cula(?:\s+inmobiliaria)?)\s*[:#-]?\s*(?:n[°ºo.]?\s*)?\d[\d.-]{4,}|\bpasaporte\s*[:#-]?\s*(?:n[°ºo.]?\s*)?[a-z]*\d[a-z0-9]{3,})\b/i;

export function requiresHumanPredialReview(text: string): boolean {
  if (new Set(Array.from(text.matchAll(chipPattern), match => match[0].toUpperCase())).size > 1) return true;
  if (!propertyTaxTopic.test(text)) return false;
  return /\b(?:intereses?\s+(?:de\s+)?mora|(?:varios|dos|tres|cuatro|[2-9]\d*)\s+predios|vigencias?\s+(?:vencidas?|atrasadas?|adeudadas?|pendientes?|sin\s+(?:pagar|declarar))|omisiones?|omisos?|sin\s+(?:presentar\s+la\s+declaraci[oó]n|declarar)|sanci[oó]n(?:es)?\s+(?:predial(?:es)?|por\s+(?:omisi[oó]n|extemporaneidad)))\b/i.test(text)
    || new Set(text.match(/\b20[0-3]\d\b/g)).size > 1;
}

export function requestsLiveConsultation(text: string): boolean {
  return /\b(?:hablar|comunicarme|contactar|ati[eé]ndame)\s+con\s+(?:un\s+asesor|una\s+persona|eduardo|jani)\b|\b(?:atenci[oó]n\s+humana|asesor[ií]a\s+personalizada)\b/i.test(text)
    || /\b(?:honorarios|cotizaci[oó]n|cotizar|cu[aá]nto\s+(?:cobra[n]?[s]?|cuesta|vale))\b/i.test(text)
      && /\b(?:consultor[ií]a|asesor[ií]a|servicio\s+(?:predial|jur[ií]dico|tributario)|por\s+(?:revisar|liquidar|hacer\s+(?:el\s+)?estudio)|liquidaci[oó]n\s+(?:predial|de\s+varios\s+predios))\b/i.test(text);
}

export function buildEduardoHandoff(reason: "consultation" | "complex-predial" | "unverified-predial"): string {
  const opening = {
    consultation: "Tu consulta requiere atención personalizada.",
    "complex-predial": "Para revisar la liquidación de cada predio y los periodos pendientes, este caso requiere atención personalizada.",
    "unverified-predial": "No pude obtener una factura oficial en este intento. Eduardo puede revisar el caso contigo.",
  }[reason];
  return `${opening} Puedes escribirle por privado a *Eduardo Rivera* en el WhatsApp de VECY ${VECY_SOCIAL_NETWORKS.whatsappBrokerComercial}. Él te confirmará el alcance y los honorarios, si aplica, antes de iniciar. Por favor, comparte los datos del caso solo en el chat privado.`;
}

export const JANIA_PRIVATE_CONSULTATION_REPLY = `Por privacidad, sigamos en mi chat privado de WhatsApp ${VECY_SOCIAL_NETWORKS.whatsappJanIA}. Allí te indico qué datos necesito. Guarda los códigos CHIP, los números de documento y los archivos personales para ese chat.`;

export const GROUP_CONSULTATION_GUIDANCE = `En el grupo puedes orientar sobre trámites y usar ejemplos ficticios. Las consultas de un predio o titular concreto que necesitan códigos CHIP, documentos, facturas o reportes se atienden por privado en ${VECY_SOCIAL_NETWORKS.whatsappJanIA}. Si hace falta revisión humana o cotizar una consultoría personalizada, remite a Eduardo Rivera en ${VECY_SOCIAL_NETWORKS.whatsappBrokerComercial}. Eduardo confirma el alcance y los honorarios antes de iniciar.`;

export function hasPrivateConsultationIdentifier(text: string): boolean {
  return Boolean(text.match(chipPattern)) || labeledIdentifier.test(text)
    || /^\d(?:[ .-]?\d){4,14}$/.test(text.trim());
}

export function getGroupConsultationRedirect(input: {
  text: string;
  quotedText?: string;
  hasDocument?: boolean;
  hasImage?: boolean;
  identifiersOnly?: boolean;
}): string | undefined {
  const text = input.text.replace(/@\d{7,18}\b|@jan[ií]a\b/gi, " ").trim();
  const context = `${text}\n${input.quotedText || ""}`;
  const hasIdentifiers = hasPrivateConsultationIdentifier(context) || hasPrivateConsultationIdentifier(text);
  if (input.identifiersOnly) return hasIdentifiers ? JANIA_PRIVATE_CONSULTATION_REPLY : undefined;
  if (requiresHumanPredialReview(text)) return buildEduardoHandoff("complex-predial");
  if (requestsLiveConsultation(text)) return buildEduardoHandoff("consultation");

  const documentContext = Boolean(input.hasImage && confidentialDocument.test(context));
  const isFinancialSimulation = /\b(?:simula\w*|cr[eé]dito\s+hipotecario|leasing\s+habitacional|cap\s*rate|roi|rentabilidad|cuota\s+mensual|pre-?liquid\w*|ganancia\s+ocasional|retenci[oó]n(?:\s+en\s+la\s+fuente)?|impuesto\s+de\s+timbre|gastos\s+notariales)\b/i.test(text);
  const asksForPrivateOfficialRecord = /\b(?:descarg\w*|obten\w*|sacar|ver[ií]fic\w*)\s+(?:el\s+|la\s+|mi\s+|tu\s+|un\s+)?(?:predial|factura|certificado|c[eé]dula|antecedentes|paz\s+y\s+salvo)\b/i.test(context);
  if (!hasIdentifiers && !input.hasDocument && !documentContext && isFinancialSimulation && !asksForPrivateOfficialRecord) {
    return undefined;
  }

  const privateWorkflow = /\b(?:ver[ií]fic\w*|consult\w*|descarg\w*|obten\w*|solicit\w*|(?<!pre-)(?<!pre)liquid\w*|revis\w*|anal[ií][sz]\w*|te\s+env[ií]o)\b/i.test(context)
    && /\b(?:predial(?:es)?|chip|c[eé]dula(?:s)?|pasaporte|antecedentes|identidad|adres|bdua|rues|paz\s+y\s+salvo\s+(?:del\s+)?idu|certificado\s+de\s+tradici[oó]n|ctl)\b/i.test(context);
  if (!(hasIdentifiers || privateWorkflow || input.hasDocument || documentContext)) return undefined;

  return JANIA_PRIVATE_CONSULTATION_REPLY;
}

export function groupConsultationRedirectResult(response: string): JanIAResult {
  return { classification: "CONSULTA_GENERAL", response, wantsVoice: false, privateConsultationRedirect: true };
}
