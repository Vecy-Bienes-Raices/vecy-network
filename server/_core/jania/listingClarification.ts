import { esDominioPermitido } from "../scraper";

export type ListingSource = "text" | "link" | "pdf" | "image";

export function isStandaloneListingLink(text: string): boolean {
  const url = text.trim();
  return /^https?:\/\/[^\s]+$/i.test(url) && esDominioPermitido(url);
}

export const LISTING_CLARIFICATION_GUIDANCE =
  "Antes de pedir datos de una oferta o un requerimiento, revisa el mensaje, el material legible y lo que la persona ya confirmó. Menciona solo datos respaldados. Si el enlace, el PDF o la imagen no permite comprobar un dato, explica que quizá figura en el material y que no pudiste confirmarlo. Pide un solo dato concreto por turno, empezando por el más útil para el cotejo. Si hay dos valores incompatibles o una sigla que cambia el resultado, pide una confirmación puntual. Distingue las condiciones indispensables de las preferencias. Cuando sea oportuno, enseña en una frase breve y amable cómo escribir ese dato claro la próxima vez para conseguir más coincidencias (barrio exacto, precio/ganga, administración incluida o aparte con su valor en arriendos, obligatorio vs deseable y teléfono en línea aparte). Pide datos por WhatsApp privado, chat web o si te llaman directamente en el Grupo 1. En los grupos 2 y 3, indica dónde revisar o registrar la ficha. En grupos externos conserva el silencio. Confirma el registro y los códigos de MATCH según lo que devolvió el sistema. Anuncia avisos posteriores por el mismo chat privado si el seguimiento está activo.";

const sourceLabel = { text: "el mensaje", link: "el enlace", pdf: "el PDF", image: "la imagen" };

export function formatListingClarification(input: {
  question: string;
  source?: ListingSource;
  facts?: string[];
  repeated?: boolean;
}): string {
  const { question, source, facts = [], repeated } = input;
  if (repeated) return `Con esa respuesta todavía no pude confirmar el dato. ${question}`;
  if (!source) return question;

  const recap = facts.filter(Boolean).slice(0, 3).join(" · ");
  const acknowledgment = recap ? `Ya pude identificar ${recap}. ` : "Gracias por compartir la ficha. ";
  const limitation = source === "text"
    ? "Quiero confirmar un dato para hacer bien el cotejo."
    : `Puede que el dato ya figure en ${sourceLabel[source]}, pero no pude confirmarlo con lo que logré leer. Gracias por ayudarme a revisarlo.`;
  return `${acknowledgment}${limitation}\n\n${question}`;
}

export function isReferenceToUnreadListingField(text: string): boolean {
  return !/\d/.test(text) && /\b(?:ya\s+(?:est[aá]|sale|lo\s+(?:mand[eé]|envi[eé])|te\s+lo\s+(?:mand[eé]|envi[eé]))|est[aá]\s+en\s+(?:el|la|mi)\s+(?:archivo|pdf|imagen|flyer|enlace|texto|mensaje))\b/i.test(text);
}

export async function reviewListingForClarification(input: {
  kind: "offer" | "demand";
  userId: string;
  userName?: string;
  messageText: string;
  source: ListingSource;
}): Promise<string | null> {
  const params = { ...input, reviewSource: input.source };
  if (input.kind === "demand") {
    const { handleIncrementalRequirementDraftTurn } = await import("./requirementDraftService");
    return handleIncrementalRequirementDraftTurn(params);
  }
  const { handleIncrementalOfferDraftTurn } = await import("./offerDraftService");
  return handleIncrementalOfferDraftTurn(params);
}

export async function continueListingClarification(input: {
  userId: string;
  userName?: string;
  displayName?: string;
  messageText: string;
  isFounder?: boolean;
}): Promise<string | null> {
  const [requirements, offers] = await Promise.all([import("./requirementDraftService"), import("./offerDraftService")]);
  const [demand, offer] = await Promise.all([
    requirements.getActiveRequirementDraft(input.userId),
    offers.getActiveOfferDraft(input.userId),
  ]);
  if (/^(?:qu[eé]\s+significa|c[oó]mo\s+(?!ser[ií]a)|me\s+explicas)\b/i.test(input.messageText.trim())) return null;
  if (demand && (!offer || demand.updatedAt >= offer.updatedAt)) return requirements.handleIncrementalRequirementDraftTurn(input);
  return offer ? offers.handleIncrementalOfferDraftTurn(input) : null;
}
