/**
 * VECY NETWORK — FICHA ULTRA-COMPLETA DE OFERTAS POR DM ("UNA SOLA PREGUNTA A LA VEZ")
 * Acumulador progresivo en sesión (`pendingOfferDraft` en keyFacts) para guiar al usuario
 * turno por turno cuando ofrece un inmueble con datos faltantes, antes de radicar en
 * PostgreSQL y ejecutar el motor de coincidencias (85% - 100%).
 */
import {
  getPropertyCategoryGroup,
  findDepartmentForCity,
  PROPERTY_TYPES_EXACT,
  detectParkingListingType,
  getParkingPropertyType,
  PARKING_PROPERTY_LABELS,
} from "../../../shared/colombiaCatalog";
import { extractFallbackDataFromText } from "./parsers";
import { excludesPropertyExchange, hasConditionalParking, parseArea, parseLabeledPropertyAreas, readGarageLayout } from "../../../shared/colombianRealEstateParser";
import { buscarLugarColombia } from "../colombia-geography";
import { extractAllBarriosFromText } from "../matching";
import { saveDmListingAndCheckMatches } from "./dmListingAndMatchService";
import { getUserPerpetualSession, saveUserPerpetualSession } from "./sessionManager";
import { formatListingClarification, isReferenceToUnreadListingField, type ListingSource } from "./listingClarification";

export type OfferDraftAskedField =
  | "transactionType"
  | "propertyType"
  | "city"
  | "neighborhood"
  | "price"
  | "areaTotal"
  | "bedrooms"
  | "bathrooms"
  | "garages"
  | "extrasAndSpecs";

export interface PendingOfferDraft {
  active: boolean;
  transactionType?:
    | "venta"
    | "arriendo"
    | "venta_o_arriendo"
    | "arriendo_con_opcion_de_compra"
    | "permuta"
    | "venta_permuta";
  propertyTypeExact?: string;
  propertyTypeDb?: string;
  subtype?: string;
  city?: string;
  department?: string;
  locality?: string;
  neighborhood?: string;
  price?: number;
  areaTotal?: number;
  bedrooms?: number;
  bathrooms?: number;
  garages?: number;
  garageType?: string;
  hasAssignedParking?: boolean;
  extrasAndSpecs?: string;
  extrasPrompted?: boolean;
  askedField?: OfferDraftAskedField;
  originalSourceText?: string;
  rawChunks: string[];
  updatedAt: string;
}

const PROPERTY_KEYWORD_MAP: Array<{ regex: RegExp; exact: string; db: string; subtype?: string }> = [
  { regex: /\bpent\s*house\s*d[uú]plex\b/i, exact: "Pent House Dúplex", db: "apartment" },
  { regex: /\bpent\s*house\b|\bpenthouse\b/i, exact: "Pent House", db: "apartment" },
  { regex: /\bapartamento\s*d[uú]plex\b|\bapto\s*d[uú]plex\b/i, exact: "Apartamento Dúplex", db: "apartment" },
  { regex: /\baparta\s*hotel\b|\bapartahotel\b/i, exact: "Aparta Hotel", db: "hotel" },
  { regex: /\baparta\s*estudio\b|\bloft\b|\bstudio\b/i, exact: "Apartaestudio", db: "apartment" },
  { regex: /\bcasa\s*campestre\b/i, exact: "Casa Campestre", db: "house" },
  { regex: /\bcasa\s*quinta\b/i, exact: "Casa Quinta", db: "house" },
  { regex: /\bconsultorio\b/i, exact: "Oficina", db: "consultorio", subtype: "Consultorio Médico / Salud" },
  { regex: /\bapartamento\b|\bapto\b/i, exact: "Apartamento", db: "apartment" },
  { regex: /\bcaba[ñn]a\b/i, exact: "Cabaña", db: "cabin" },
  { regex: /\bvilla\b/i, exact: "Villa", db: "house" },
  { regex: /\bfinca\b|\bhacienda\b/i, exact: "Finca", db: "farm" },
  { regex: /\bcasa\b/i, exact: "Casa", db: "house" },
  { regex: /\blote\b|\bterreno\b|\bpredio\s*rural\b|\btierra\b/i, exact: "Lote / Terreno", db: "land" },
  { regex: /\boficina\b/i, exact: "Oficina", db: "office" },
  { regex: /\blocal\b/i, exact: "Local", db: "commercial" },
  { regex: /\bbodega\b/i, exact: "Bodega", db: "warehouse" },
  { regex: /\bedificio\b/i, exact: "Edificio", db: "building" },
  { regex: /\bhostal\b/i, exact: "Hostal", db: "hotel" },
  { regex: /\bhotel\b/i, exact: "Hotel", db: "hotel" },
];

export function isExplicitOfferPublishIntent(text: string): boolean {
  const clean = (text || "").trim();
  if (!clean || clean.length < 8) return false;
  const low = clean.toLowerCase();

  if (
    /(?:cu[aá]nto\s+cobran|comisi[oó]n|40\/20\/40|50\/50|retenci[oó]n|notarial|predial|idu|rues|nit|c[eé]dula|antecedentes|adres|cr[eé]dito|leasing|cap\s*rate|ley\s*675|retroventa|cat[aá]logo|hay\s+match|coincidencias?|c[oó]digos?\s+(?:del\s+|de\s+)?match)/i.test(
      low,
    )
  ) {
    return false;
  }

  if (
    /\b(?:busco|estoy\s+buscando|and[oa]\s+buscando|necesito|requiero|requerimiento|compro|compramos|cliente\s+busca)\b/i.test(
      low,
    )
  ) {
    return false;
  }

  const hasOfferVerb =
    /\b(?:vendo|se\s+vende|quiero\s+(?:vender|arrendar|alquilar|permutar|publicar|subir|registrar|consignar)|tengo\s+(?:en\s+|para\s+)?(?:venta|arriendo|permuta)|arriendo|se\s+arrienda|alquilo|se\s+alquila|permuto|se\s+permuta|ofrezco|consigno)\b/i.test(
      low,
    );
  const hasType = Boolean(detectParkingListingType(low)) || PROPERTY_KEYWORD_MAP.some((p) => p.regex.test(low));
  const hasGenericPropertyIntent =
    /\b(?:quiero\s+(?:vender|arrendar|publicar|subir|consignar)|tengo\s+(?:un|una|mi)\s+(?:inmueble|propiedad))\b/i.test(
      low,
    );

  return (hasOfferVerb && hasType) || hasGenericPropertyIntent;
}

export async function getActiveOfferDraft(userId: string): Promise<PendingOfferDraft | null> {
  const sess = await getUserPerpetualSession(userId);
  const draft = sess.keyFacts?.pendingOfferDraft as PendingOfferDraft | undefined;
  if (draft && draft.active) return draft;
  return null;
}

export async function saveOfferDraft(userId: string, draft: PendingOfferDraft | null): Promise<void> {
  const sess = await getUserPerpetualSession(userId);
  sess.keyFacts = sess.keyFacts || {};
  if (!draft) {
    delete sess.keyFacts.pendingOfferDraft;
  } else {
    sess.keyFacts.pendingOfferDraft = draft;
  }
  await saveUserPerpetualSession(sess);
}

function findDraftPropertyType(text: string) {
  const parkingType = detectParkingListingType(text);
  return parkingType
    ? { exact: PARKING_PROPERTY_LABELS[parkingType], db: parkingType, subtype: undefined }
    : PROPERTY_KEYWORD_MAP.find(type => type.regex.test(text));
}

function mergeMessageIntoOfferDraft(draft: PendingOfferDraft, text: string): PendingOfferDraft {
  const clean = text.trim();
  const low = clean.toLowerCase();
  const next: PendingOfferDraft = {
    ...draft,
    active: true,
    rawChunks: [...(draft.rawChunks || []), clean],
    updatedAt: new Date().toISOString(),
  };

  if (draft.askedField === "transactionType") {
    if (!excludesPropertyExchange(low) && /\bventa\s*(?:y|\/)?\s*permuta\b/i.test(low)) next.transactionType = "venta_permuta";
    else if (/\b(?:venta\s*o\s*arriendo|ambos|cualquiera\s+de\s+los\s+dos)\b/i.test(low)) {
      next.transactionType = "venta_o_arriendo";
    } else if (/\bopci[oó]n\s+de\s+compra\b/i.test(low)) {
      next.transactionType = "arriendo_con_opcion_de_compra";
    } else if (!excludesPropertyExchange(low) && /\bpermuta\b/i.test(low)) {
      next.transactionType = "permuta";
    } else if (/\b(?:arriendo|alquiler|arrendar|alquilar)\b/i.test(low)) {
      next.transactionType = "arriendo";
    } else if (/\b(?:venta|vender)\b/i.test(low)) {
      next.transactionType = "venta";
    }
  } else if (draft.askedField === "propertyType") {
    const matchedType = findDraftPropertyType(clean);
    if (matchedType) {
      next.propertyTypeExact = matchedType.exact;
      next.propertyTypeDb = matchedType.db;
      if (matchedType.subtype) next.subtype = matchedType.subtype;
    } else if (clean.length <= 40) {
      const exactFromList = PROPERTY_TYPES_EXACT.find((t) => t.toLowerCase() === low);
      if (exactFromList) next.propertyTypeExact = exactFromList;
    }
  } else if (draft.askedField === "city" && clean.length <= 60) {
    const geo = buscarLugarColombia(clean);
    if (geo && geo.nombreCanonico) {
      next.city = geo.nombreCanonico;
      next.department = geo.departamento || findDepartmentForCity(geo.nombreCanonico) || undefined;
    } else {
      next.city = clean.replace(/^(?:en\s+|ciudad\s*:?\s*)/i, "").trim();
      const dep = findDepartmentForCity(next.city);
      if (dep) next.department = dep;
    }
  } else if (draft.askedField === "neighborhood" && clean.length <= 120) {
    const nClean = clean.replace(/^(?:en\s+|barrio\s*:?\s*|sector\s*:?\s*|vereda\s*:?\s*)/i, "").trim();
    if (nClean) next.neighborhood = nClean;
  } else if (draft.askedField === "areaTotal") {
    const areaParsed = parseArea(clean);
    if (areaParsed && areaParsed > 0) {
      next.areaTotal = areaParsed;
    } else {
      const bareNum = parseFloat(clean.replace(/,/g, ".").replace(/[^\d.]/g, ""));
      if (!isNaN(bareNum) && bareNum > 5) next.areaTotal = bareNum;
    }
  } else if (draft.askedField === "bedrooms") {
    const m = clean.match(/(\d{1,2})/);
    if (m) next.bedrooms = parseInt(m[1], 10);
  } else if (draft.askedField === "bathrooms") {
    const m = clean.match(/(\d{1,2})/);
    if (m) next.bathrooms = parseInt(m[1], 10);
  } else if (draft.askedField === "garages") {
    const conditional = Boolean(next.originalSourceText && hasConditionalParking(next.originalSourceText));
    if (/\b(?:no\s+tiene|ninguno|sin\s+(?:garaje|parqueadero)|cero)\b/i.test(low) || (conditional && /^no[.!]?$/i.test(low))) {
      next.garages = 0;
    } else {
      const m = clean.match(/(\d{1,2})/);
      if (m) next.garages = parseInt(m[1], 10);
      else if (/\b(?:independiente|lineal|cubierto)\b/i.test(low)) next.garages = 1;
      if (conditional && Number(next.garages) > 0) next.hasAssignedParking = true;
    }
    if (/independiente/i.test(low)) next.garageType = "Independientes";
    else if (/lineal/i.test(low)) next.garageType = "Lineales";
  } else if (draft.askedField === "extrasAndSpecs") {
    next.extrasPrompted = true;
    if (!/^(?:no|ningun[oa]?|nada|as[ií]\s+est[aá]\s+bien|todo\s+bien|listo|eso\s+es\s+todo)\b/i.test(low)) {
      next.extrasAndSpecs = clean;
    } else {
      next.extrasAndSpecs = "Sin detalles adicionales";
    }
  }

  if (!next.transactionType) {
    if (!excludesPropertyExchange(low) && /\bventa\s*(?:y|\/)?\s*permuta\b/i.test(low)) next.transactionType = "venta_permuta";
    else if (/\b(?:venta\s*o\s*arriendo)\b/i.test(low)) next.transactionType = "venta_o_arriendo";
    else if (/\bopci[oó]n\s+de\s+compra\b/i.test(low)) next.transactionType = "arriendo_con_opcion_de_compra";
    else if (!excludesPropertyExchange(low) && /\bpermuta\b/i.test(low)) next.transactionType = "permuta";
    else if (/\b(?:arriendo|arrendar|alquilo|se\s+arrienda|se\s+alquila|en\s+arriendo)\b/i.test(low)) {
      next.transactionType = "arriendo";
    } else if (/\b(?:vender|vendo|se\s+vende|en\s+venta|venta)\b/i.test(low)) {
      next.transactionType = "venta";
    }
  }

  if (!next.propertyTypeDb) {
    const matched = findDraftPropertyType(clean);
    if (matched) {
      next.propertyTypeExact = matched.exact;
      next.propertyTypeDb = matched.db;
      if (matched.subtype) next.subtype = matched.subtype;
    }
  }

  if (!next.city) {
    const geo = buscarLugarColombia(clean);
    if (geo && geo.nombreCanonico) {
      next.city = geo.nombreCanonico;
      next.department = geo.departamento || findDepartmentForCity(geo.nombreCanonico) || undefined;
    }
  }

  if (!next.neighborhood) {
    const barriosFound = extractAllBarriosFromText(clean).filter(
      (b) => b.toLowerCase() !== (next.city || "").toLowerCase(),
    );
    if (barriosFound.length > 0) {
      next.neighborhood = barriosFound.join(", ");
    } else {
      const barM = clean.match(
        /(?:barrio|sector|vereda|zona)\s+(?:de\s+|en\s+)?([A-Za-zÁÉÍÓÚáéíóúÑñ0-9\s,]{3,45}?)(?:,|\.|;|$|\s+(?:en|con|de\s+\d|por))/i,
      );
      if (barM && barM[1]) {
        const candidate = barM[1].trim();
        if (candidate.toLowerCase() !== (next.city || "").toLowerCase()) {
          next.neighborhood = candidate;
        }
      }
    }
  }

  if (!next.price) {
    const extracted = extractFallbackDataFromText(clean);
    const priceParsed = next.transactionType?.startsWith("arriendo") ? extracted.rentPrice || extracted.price : extracted.price;
    if (priceParsed && priceParsed >= 300_000) {
      next.price = priceParsed;
    } else if (draft.askedField === "price" && /^\$?[\d.,]+$/.test(clean)) {
      const numOnly = parseFloat(clean.replace(/\./g, "").replace(",", "."));
      if (!isNaN(numOnly) && numOnly > 0) {
        next.price = numOnly < 10_000 ? numOnly * 1_000_000 : numOnly;
      }
    }
  }

  if (!next.areaTotal) {
    const aParsed = parseLabeledPropertyAreas(clean).areaTotal ?? parseArea(clean);
    if (aParsed && aParsed > 0) next.areaTotal = aParsed;
  }

  if (next.bedrooms === undefined) {
    const bedM = clean.match(/(\d{1,2})\s*(?:alcobas?|hab(?:s|itaciones|itaci[oó]n)?|dormitorios?)\b/i);
    if (bedM) next.bedrooms = parseInt(bedM[1], 10);
  }

  if (next.bathrooms === undefined) {
    const bathM = clean.match(/(\d{1,2})\s*(?:ba[ñn]os?|wc)\b/i);
    if (bathM) next.bathrooms = parseInt(bathM[1], 10);
  }

  if (next.garages === undefined && !hasConditionalParking(clean)) {
    const garM = clean.match(/(\d{1,2})\s*(?:parqueaderos?|garajes?)\b/i);
    if (garM) next.garages = parseInt(garM[1], 10);
    next.garageType ||= readGarageLayout(clean) || undefined;
  }

  return next;
}

export function getNextMissingOfferQuestion(
  draft: PendingOfferDraft,
  displayName?: string,
): { field: OfferDraftAskedField; question: string } | null {
  const nameTag = displayName ? `, ${displayName}` : "";
  const catGroup = getPropertyCategoryGroup(draft.propertyTypeDb || draft.propertyTypeExact || "apartment");

  if (!draft.transactionType) {
    return {
      field: "transactionType",
      question: `¡Con gusto${nameTag}! ¿Tu inmueble lo ofreces para venta, arriendo, permuta o venta y arriendo?`,
    };
  }
  if (!draft.propertyTypeDb) {
    return {
      field: "propertyType",
      question: `Perfecto${nameTag}. ¿Qué tipo de inmueble deseas publicar (apartamento, casa, lote, oficina, local, bodega o finca)?`,
    };
  }
  if (!draft.city) {
    return {
      field: "city",
      question: `¡Anotado${nameTag}! ¿En qué ciudad o municipio de Colombia está ubicado ese ${draft.propertyTypeExact || "inmueble"}?`,
    };
  }
  if (!draft.neighborhood) {
    return {
      field: "neighborhood",
      question: `Súper, ${draft.city}. ¿En qué barrio, sector o vereda queda ubicado?`,
    };
  }
  if (!draft.price) {
    const isRent =
      draft.transactionType === "arriendo" || draft.transactionType === "arriendo_con_opcion_de_compra";
    return {
      field: "price",
      question: isRent
        ? `¿Cuál es el canon mensual de arriendo en pesos?`
        : `¿Cuál es el precio de venta en pesos?`,
    };
  }
  if (!draft.areaTotal && draft.propertyTypeDb !== "parking") {
    const unitHint = catGroup === "land" || catGroup === "rural_farm" ? " (m², fanegadas o hectáreas)" : " en m²";
    return {
      field: "areaTotal",
      question: `¿Cuál es el área aproximada del inmueble${unitHint}?`,
    };
  }
  if ((catGroup === "residential" || catGroup === "rural_farm") && draft.bedrooms === undefined) {
    return {
      field: "bedrooms",
      question: `¿Cuántas habitaciones tiene?`,
    };
  }
  if (catGroup !== "land" && !getParkingPropertyType(draft.propertyTypeDb) && draft.bathrooms === undefined) {
    return {
      field: "bathrooms",
      question: `¿Cuántos baños tiene?`,
    };
  }
  if (catGroup !== "land" && !getParkingPropertyType(draft.propertyTypeDb) && draft.garages === undefined) {
    if (draft.originalSourceText && hasConditionalParking(draft.originalSourceText)) {
      return { field: "garages", question: "Vi que el parqueadero es comunal o por sorteo. ¿Cuántos cupos tiene asignados exclusivamente este inmueble? Puedes decir «ninguno»." };
    }
    return {
      field: "garages",
      question: `¿Cuántos parqueaderos tiene? Puedes decir 0 si no tiene.`,
    };
  }
  if (!draft.extrasPrompted) {
    return {
      field: "extrasAndSpecs",
      question: draft.originalSourceText
        ? '¿Quieres agregar algún detalle que aún no hayamos revisado? Si la ficha ya está bien, dime «así está bien».'
        : `Por último, ¿deseas agregar administración, estrato, antigüedad o algún detalle clave del inmueble? Si no, dime *"así está bien"*.`,
    };
  }

  return null;
}

export function previewOfferQuestion(text: string): string | undefined {
  const draft = mergeMessageIntoOfferDraft({ active: true, rawChunks: [], updatedAt: "" }, text);
  const next = getNextMissingOfferQuestion(draft);
  return next?.field === "extrasAndSpecs" ? undefined : next?.question;
}

export function buildConsolidatedOfferText(draft: PendingOfferDraft): string {
  const txVerb =
    draft.transactionType === "arriendo"
      ? "Se arrienda"
      : draft.transactionType === "permuta"
        ? "Se permuta"
        : draft.transactionType === "venta_o_arriendo"
          ? "En venta o arriendo"
          : draft.transactionType === "venta_permuta"
            ? "En venta o permuta"
            : "Se vende";
  const parts: string[] = [
    `${txVerb} ${draft.propertyTypeExact || "Inmueble"}${draft.subtype ? ` (${draft.subtype})` : ""}`,
    `en ${draft.neighborhood || ""}${draft.neighborhood && draft.city ? ", " : ""}${draft.city || ""}${draft.department ? ` (${draft.department})` : ""}`,
  ];
  if (draft.price) {
    const priceLabel = draft.transactionType === "arriendo" ? "Canon mensual" : "Precio";
    parts.push(`${priceLabel}: $${Number(draft.price).toLocaleString("es-CO")} COP`);
  }
  if (draft.areaTotal) parts.push(`Área: ${draft.areaTotal} m2`);
  if (draft.bedrooms !== undefined) parts.push(`${draft.bedrooms} habitaciones`);
  if (draft.bathrooms !== undefined) parts.push(`${draft.bathrooms} baños`);
  if (draft.garages !== undefined) {
    parts.push(`${draft.garages} parqueaderos${draft.hasAssignedParking ? " asignados" : ""}${draft.garageType ? ` (${draft.garageType})` : ""}`);
  }
  if (draft.extrasAndSpecs && draft.extrasAndSpecs !== "Sin detalles adicionales") {
    parts.push(`Detalles adicionales: ${draft.extrasAndSpecs}`);
  }
  return parts.filter(Boolean).join(". ") + "." +
    (draft.originalSourceText ? `\n\nPublicación original recibida:\n${draft.originalSourceText}` : "");
}

/**
 * Procesa un turno conversacional de ficha progresiva de oferta por DM ("1 pregunta a la vez").
 * Retorna string de respuesta si interceptó el flujo, o null si no aplica.
 */
export async function handleIncrementalOfferDraftTurn(params: {
  userId: string;
  userName?: string;
  displayName?: string;
  messageText: string;
  isFounder?: boolean;
  reviewSource?: ListingSource;
  saveOfferFn?: typeof saveDmListingAndCheckMatches;
}): Promise<string | null> {
  const clean = (params.messageText || "").trim();
  const low = clean.toLowerCase();
  const existingDraft = params.reviewSource ? null : await getActiveOfferDraft(params.userId);

  if (existingDraft) {
    if (isReferenceToUnreadListingField(clean)) {
      const next = getNextMissingOfferQuestion(existingDraft, params.displayName);
      if (next) return `Puede que ya esté en lo que me enviaste. Solo necesito que me confirmes ese dato. ${next.question}`;
    }
    if (/^(?:cancelar|salir|ya\s+no|olv[ií]dalo|dejar\s+as[ií]|no\s+quiero\s+seguir)\b/i.test(low)) {
      await saveOfferDraft(params.userId, null);
      return `¡Listo${params.displayName ? `, ${params.displayName}` : ""}! Dejamos el registro de ese inmueble en pausa. Cuando quieras retomarlo, me cuentas.`;
    }
    if (/^\d{7,12}$/.test(clean) && existingDraft.askedField !== "price" && existingDraft.askedField !== "areaTotal") {
      return null;
    }
  } else {
    if (!params.reviewSource && !isExplicitOfferPublishIntent(clean)) {
      return null;
    }
  }

  const baseDraft: PendingOfferDraft = existingDraft || {
    active: true,
    originalSourceText: params.reviewSource ? clean : undefined,
    rawChunks: [],
    updatedAt: new Date().toISOString(),
  };

  const updated = mergeMessageIntoOfferDraft(baseDraft, clean);
  const nextMissing = getNextMissingOfferQuestion(updated, params.displayName);
  if (params.reviewSource && (!nextMissing || nextMissing.field === "extrasAndSpecs")) return null;

  if (nextMissing) {
    updated.askedField = nextMissing.field;
    await saveOfferDraft(params.userId, updated);
    return formatListingClarification({
      question: nextMissing.question,
      source: params.reviewSource || (!existingDraft ? "text" : undefined),
      facts: [updated.propertyTypeExact || "", [updated.neighborhood, updated.city].filter(Boolean).join(", "),
        updated.price ? `$${updated.price.toLocaleString("es-CO")} COP` : ""],
      repeated: existingDraft?.askedField === nextMissing.field,
    });
  }

  const consolidatedText = buildConsolidatedOfferText(updated);

  try {
    const persistOffer = params.saveOfferFn ?? saveDmListingAndCheckMatches;
    const savedRes = await persistOffer({
      text: consolidatedText,
      userId: params.userId,
      userName: params.userName || params.displayName,
      displayName: params.displayName || params.userName,
      singleListing: true,
    });

    if (savedRes.saved && savedRes.reply) {
      await saveOfferDraft(params.userId, null);
      return savedRes.reply;
    }
  } catch (err: any) {
    console.warn("[offerDraftService] Error radicando oferta por DM:", err?.message);
  }

  updated.askedField = undefined;
  await saveOfferDraft(params.userId, updated);
  return "Conservé los datos como borrador. Todavía no tengo confirmación del registro. Si quieres que lo intente de nuevo, responde «reintentar».";
}
