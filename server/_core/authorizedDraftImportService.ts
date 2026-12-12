import crypto from "crypto";
import { extractTextSnippetsFromPdfBuffer } from "./ctlTitleStudyService";
import {
  extractPropertyFromHtml,
  importPropertyFromUrl,
  normalizeImportedPropertyType,
  normalizeImportedTransactionType,
  scrubCompetitorAndContactInfo,
} from "./urlImportService";
import {
  stripImageMetadataAndSaveApprovedCopy,
  type SavedCleanMediaResult,
} from "./cleanMediaVaultService";
import {
  submitOfferForCleanReview,
  type CleanRecordStatus,
} from "./cleanListingPilotService";

export type AuthorizedDraftSourceType = "compatible_url" | "pdf" | "direct_upload";

export interface AuthorizedPhotoUploadInput {
  base64: string;
  mimeType?: string;
  hasWatermark?: boolean;
  hasQrCode?: boolean;
  hasThirdPartyLogo?: boolean;
}

export interface PrepareAuthorizedDraftInput {
  sourceType: AuthorizedDraftSourceType;
  actorUserId: number;
  actorRole?: string | null;
  actorName?: string | null;
  propertyId?: number;
  inventoryOrigin?: "propio_vecy" | "aliado";
  photosAuthorized: boolean;
  photos?: AuthorizedPhotoUploadInput[];
  // Entrada compatible_url
  sourceUrl?: string;
  prefetchedHtml?: string;
  // Entrada pdf
  pdfBase64?: string;
  // Entrada direct_upload (y sobreescrituras opcionales limpias)
  title?: string;
  description?: string;
  propertyType?: string;
  transactionType?: string;
  city?: string;
  generalZone?: string;
  price?: string | null;
  rentPrice?: string | null;
  areaTotal?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  garages?: number | null;
  stratum?: number | null;
  features?: string[];
  // Datos estrictamente privados (nunca publicados en ficha ni PDF)
  privateOwnerName?: string | null;
  privateOwnerPhone?: string | null;
  privateOwnerEmail?: string | null;
  privateExactAddress?: string | null;
}

export interface PrepareAuthorizedDraftResult {
  propertyId: number;
  publicRef: string;
  sourceType: AuthorizedDraftSourceType;
  inventoryOrigin: "propio_vecy" | "aliado";
  status: CleanRecordStatus;
  findings: string[];
  mediaCount: number;
  exifStrippedAll: boolean;
  readyForAdminApproval: boolean;
  publishedPublicly: false;
  title: string;
  generalZone: string;
  city: string;
}

let NEXT_DRAFT_PROPERTY_ID = 880100;

function allocateDraftPropertyId(explicit?: number): number {
  if (explicit && Number.isFinite(explicit) && explicit > 0) {
    return Math.round(explicit);
  }
  NEXT_DRAFT_PROPERTY_ID += 1;
  return NEXT_DRAFT_PROPERTY_ID;
}

function parsePdfDraftText(rawText: string) {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  const isRent = /\barriendo|arrendamiento|canon|renta\b/i.test(clean);
  const transactionType = isRent ? "arriendo" : "venta";
  const normPropType = normalizeImportedPropertyType(clean).propertyType || "apartment";
  const propertyType = normPropType;

  const priceMatch =
    clean.match(/\$\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{6,12})/i) ||
    clean.match(/(\d+(?:[.,]\d+)?)\s*(millones|mll|mm)/i);
  let price: string | null = null;
  if (priceMatch) {
    if (priceMatch[2]) {
      const base = Number(priceMatch[1].replace(",", "."));
      if (Number.isFinite(base) && base > 0) {
        price = String(Math.round(base * 1_000_000));
      }
    } else {
      const digits = priceMatch[1].replace(/\D/g, "");
      if (digits.length >= 6) price = digits;
    }
  }

  const areaMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mts2|metros)/i);
  const bedsMatch = clean.match(/(\d+)\s*(?:alcoba|alcobas|habitacion|habitaciones|hab)/i);
  const bathsMatch = clean.match(/(\d+)\s*(?:bano|banos|baño|baños)/i);
  const garMatch = clean.match(/(\d+)\s*(?:garaje|garajes|parqueadero|parqueaderos)/i);

  const city =
    /\bmedell[ií]n\b/i.test(clean)
      ? "Medellín"
      : /\bcali\b/i.test(clean)
        ? "Cali"
        : /\bbarranquilla\b/i.test(clean)
          ? "Barranquilla"
          : /\brionegro\b/i.test(clean)
            ? "Rionegro"
            : "Bogotá, D.C.";

  const zoneMatch = clean.match(/(?:sector|barrio|zona)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ\s]{3,35})/i);
  const generalZone = zoneMatch ? zoneMatch[1].trim() : "Zona residencial";

    const scrubbed = scrubCompetitorAndContactInfo(clean)
      .replace(/\$?\s*[0-9]{1,3}(?:[.,][0-9]{3})+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const title = scrubbed.slice(0, 82).trim() || `Inmueble en ${city}`;

    return {
      title,
      description: scrubbed.slice(0, 480) || `${propertyType} en ${transactionType} en ${city}`,
    propertyType,
    transactionType,
    city,
    generalZone,
    price: isRent ? null : price,
    rentPrice: isRent ? price : null,
    areaTotal: areaMatch ? areaMatch[1].replace(",", ".") : null,
    bedrooms: bedsMatch ? Number(bedsMatch[1]) : null,
    bathrooms: bathsMatch ? Number(bathsMatch[1]) : null,
    garages: garMatch ? Number(garMatch[1]) : null,
  };
}

export async function prepareAuthorizedOfferDraft(
  input: PrepareAuthorizedDraftInput,
): Promise<PrepareAuthorizedDraftResult> {
  const photos = Array.isArray(input.photos) ? input.photos : [];
  if (photos.length > 0 && input.photosAuthorized !== true) {
    throw new Error(
      "Debes confirmar autorización expresa sobre las fotos antes de preparar el borrador.",
    );
  }

  const propertyId = allocateDraftPropertyId(input.propertyId);
  const publicRef = `VCY-OF-${propertyId}`;

  let extractedTitle = input.title?.trim() || "";
  let extractedDescription = input.description?.trim() || "";
  let propertyType = normalizeImportedPropertyType(input.propertyType || "apartment").propertyType;
  let transactionType = normalizeImportedTransactionType(input.transactionType || "venta");
  let city = input.city?.trim() || "Bogotá, D.C.";
  let generalZone = input.generalZone?.trim() || "Zona general";
  let price: string | null = input.price ?? null;
  let rentPrice: string | null = input.rentPrice ?? null;
  let areaTotal: string | null = input.areaTotal ?? null;
  let bedrooms: number | null = input.bedrooms ?? null;
  let bathrooms: number | null = input.bathrooms ?? null;
  let garages: number | null = input.garages ?? null;
  const stratum: number | null = input.stratum ?? null;
  let features: string[] = Array.isArray(input.features) ? [...input.features] : [];

  let sourcePortal: string | null = null;
  let privateSourceUrl: string | null = input.sourceUrl?.trim() || null;
  let privateRawText = "";

  if (input.sourceType === "compatible_url") {
    const cleanUrl = String(input.sourceUrl || "").trim();
    if (!cleanUrl) {
      throw new Error("Debes suministrar el enlace compatible de origen para importar el borrador.");
    }
    const importRes = input.prefetchedHtml
      ? extractPropertyFromHtml(input.prefetchedHtml, cleanUrl, 200)
      : await importPropertyFromUrl(cleanUrl);

    if (!importRes.success || !importRes.data) {
      throw new Error(importRes.message || "No fue posible extraer datos del enlace suministrado.");
    }

    const d = importRes.data;
    sourcePortal = importRes.portal;
    privateSourceUrl = cleanUrl;
    privateRawText = `${d.name}\n${d.description}`.trim();

    extractedTitle = extractedTitle || scrubCompetitorAndContactInfo(d.name);
    extractedDescription = extractedDescription || scrubCompetitorAndContactInfo(d.description);
    propertyType = input.propertyType ? propertyType : d.propertyType || "apartment";
    transactionType = input.transactionType ? transactionType : d.transactionType || "venta";
    city = input.city?.trim() || d.city || "Bogotá, D.C.";
    generalZone = input.generalZone?.trim() || d.zone || d.addressNeighborhood || "Zona general";
    price = input.price ?? (d.price && d.price !== "0" ? d.price : null);
    rentPrice = input.rentPrice ?? (d.rentPrice && d.rentPrice !== "0" ? d.rentPrice : null);
    areaTotal = input.areaTotal ?? (d.areaTotal || null);
    bedrooms = input.bedrooms ?? d.bedrooms;
    bathrooms = input.bathrooms ?? d.bathrooms;
    garages = input.garages ?? d.garages;
    if (features.length === 0) {
      features = [...(d.selectedInternas || []), ...(d.selectedExternas || [])].slice(0, 8);
    }
  } else if (input.sourceType === "pdf") {
    const cleanPdfB64 = String(input.pdfBase64 || "").trim();
    if (!cleanPdfB64) {
      throw new Error("Debes adjuntar el archivo PDF para preparar el borrador.");
    }
    const snippetText = extractTextSnippetsFromPdfBuffer(cleanPdfB64);
    const fallbackUtf8 = Buffer.from(cleanPdfB64, "base64").toString("utf8").replace(/[^\x20-\x7EÁÉÍÓÚáéíóúÑñ\n]/g, " ");
    privateRawText = (snippetText || fallbackUtf8).trim();
    const parsed = parsePdfDraftText(privateRawText);

    extractedTitle = extractedTitle || parsed.title;
    extractedDescription = extractedDescription || parsed.description;
    propertyType = input.propertyType ? propertyType : parsed.propertyType;
    transactionType = input.transactionType ? transactionType : parsed.transactionType;
    city = input.city?.trim() || parsed.city;
    generalZone = input.generalZone?.trim() || parsed.generalZone;
    price = input.price ?? parsed.price;
    rentPrice = input.rentPrice ?? parsed.rentPrice;
    areaTotal = input.areaTotal ?? parsed.areaTotal;
    bedrooms = input.bedrooms ?? parsed.bedrooms;
    bathrooms = input.bathrooms ?? parsed.bathrooms;
    garages = input.garages ?? parsed.garages;
  } else {
    if (!extractedTitle || !extractedDescription) {
      throw new Error("Para carga directa debes indicar título y descripción del borrador.");
    }
    privateRawText = `${extractedTitle}\n${extractedDescription}`.trim();
  }

  // Procesar copias limpias en bóveda controlada por VECY (eliminando EXIF/GPS)
  const approvedMedia: SavedCleanMediaResult[] = [];
  const inspectionPhotos: Array<{
    url: string;
    mediaId: string;
    hasWatermark?: boolean;
    hasQrCode?: boolean;
    hasThirdPartyLogo?: boolean;
  }> = [];

  for (const photo of photos) {
    const buf = Buffer.from(String(photo.base64 || "").replace(/^data:image\/[a-zA-Z+]+;base64,/, ""), "base64");
    if (buf.length === 0) continue;
    const saved = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: buf,
      mimeType: photo.mimeType || "image/jpeg",
      propertyId,
      publicRef,
    });
    approvedMedia.push(saved);
    inspectionPhotos.push({
      url: saved.photoUrl,
      mediaId: saved.mediaId,
      hasWatermark: photo.hasWatermark,
      hasQrCode: photo.hasQrCode,
      hasThirdPartyLogo: photo.hasThirdPartyLogo,
    });
  }

  const scrubbedTitle = scrubCompetitorAndContactInfo(extractedTitle || `Inmueble ${publicRef}`);
  const scrubbedDescription = scrubCompetitorAndContactInfo(
    extractedDescription || "Inmueble preparado para revisión de ficha limpia en VECY.",
  )
    .replace(/\b(?:3\d{2}[\s.-]?\d{3}[\s.-]?\d{4})\b/g, "")
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "")
    .replace(/\b(?:wasi|qrador|fincaraiz|finca\s*raiz|metrocuadrado|metro\s*cuadrado|ciencuadras|properati|century\s*21|century21|remax|re\/max|ubicapp|houm|habi)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  const isActorAdmin = String(input.actorRole || "").toLowerCase() === "admin";
  const inventoryOrigin: "propio_vecy" | "aliado" = isActorAdmin
    ? input.inventoryOrigin || "propio_vecy"
    : "aliado";
  const origenTipo = inventoryOrigin === "propio_vecy" ? "web_admin_unified" : "web_portal_user";

  const cleanFeatures = features
    .map((f) => scrubCompetitorAndContactInfo(f))
    .filter(Boolean);

  const finalTitle = scrubbedTitle
    .replace(/\b(?:wasi|qrador|fincaraiz|finca\s*raiz|metrocuadrado|metro\s*cuadrado|ciencuadras|properati|century\s*21|century21|remax|re\/max|ubicapp|houm|habi)\b/gi, "")
    .replace(/\s*[—–-]\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  // El borrador SIEMPRE queda en revisión privada (sin autoApproveIfCleanByAdmin)
  const record = await submitOfferForCleanReview({
    propertyId,
    publicRef,
    propertyType,
    transactionType,
    city,
    generalZone,
    title: finalTitle,
    description: scrubbedDescription,
    price,
    rentPrice,
    areaTotal,
    bedrooms,
    bathrooms,
    garages,
    stratum,
    features: cleanFeatures,
    inspectionInput: {
      title: finalTitle,
      description: scrubbedDescription,
      features: cleanFeatures,
      photos: inspectionPhotos,
      knownOwnerNames: input.privateOwnerName ? [input.privateOwnerName] : [],
    },
    approvedMedia,
    inventoryOrigin,
    privateExpediente: {
      propertyId,
      capturingAgentId: input.actorUserId,
      ownerName: input.privateOwnerName ?? null,
      ownerPhone: input.privateOwnerPhone ?? null,
      ownerEmail: input.privateOwnerEmail ?? null,
      exactAddress: input.privateExactAddress ?? null,
      origenTipo,
      origenNombre: sourcePortal || input.actorName || null,
      externalUrl: null,
      sourceUrl: privateSourceUrl,
      rawText: privateRawText || null,
    },
    bolsaEnabled: true,
  });

  return {
    propertyId: record.propertyId,
    publicRef: record.publicRef,
    sourceType: input.sourceType,
    inventoryOrigin: record.inventoryOrigin,
    status: record.status,
    findings: [...record.findings],
    mediaCount: approvedMedia.length,
    exifStrippedAll: approvedMedia.every((m) => m.exifStripped),
    readyForAdminApproval: record.status === "pending_review",
    publishedPublicly: false,
    title: record.title,
    generalZone: record.generalZone,
    city: record.city,
  };
}

export function resetDraftImportCounterForTests(): void {
  NEXT_DRAFT_PROPERTY_ID = 880100;
}
