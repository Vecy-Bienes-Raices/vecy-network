import crypto from "crypto";
import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { pendingSessions, properties, requirements } from "../../drizzle/schema";
import { getDb } from "../db";
import { isWhatsAppFlyerImageUrl, scrubPublicRealEstateCopy } from "../../shared/antiBypassSanitizer";
import {
  filterCurrentStoreSnapshots,
  isGroupOrWhatsAppExtractedRecord,
  isPropertyEnabledForPublicStore,
  isPropertyPubliclyVisible,
  isRequirementPubliclyVisible,
  isVecyDirectCommercialRecord,
  loadPublicVisibilityContext,
  type PublicPropertyCandidate,
  type PublicRequirementCandidate,
  type PublicVisibilityContext,
} from "./publicVisibilityPolicy";
import {
  registerCleanOfferPdfLookup,
  registerMediaAuthorizationChecker,
  type SavedCleanMediaResult,
} from "./cleanMediaVaultService";

export const VECY_PUBLIC_ONLY_CONTACT = "VECY BIENES RAÍCES (+57 316 656 9719)";

export type CleanRecordStatus =
  | "pending_review"
  | "missing_photos"
  | "blocked_contaminated"
  | "approved"
  | "needs_revalidation"
  | "revoked";

export interface CleanlinessInspectionResult {
  clean: boolean;
  findings: string[];
}

export type CleanOfferIntakeChannel = "directo" | "mesa_coincidencias" | "grupo_enlace" | "grupo1_vitrina_auto";

export const OFFICIAL_GROUP1_VITRINA_JID = "120363260108880069@g.us";

export interface CleanOfferPhotoInput {
  url: string;
  mediaId?: string;
  hasWatermark?: boolean;
  hasQrCode?: boolean;
  hasThirdPartyLogo?: boolean;
  hasWhatsappWidget?: boolean;
  hasContactInImage?: boolean;
}

export function isGroupOrDeskCleanLinkOfferEligible(params: {
  intakeChannel?: CleanOfferIntakeChannel | null;
  diffusionAuthorized?: boolean | null;
  sourceUrl?: string | null;
  origenId?: string | null;
}): boolean {
  const ch = params.intakeChannel || "directo";
  if (ch === "grupo1_vitrina_auto") {
    return (
      params.diffusionAuthorized === true &&
      String(params.origenId || "").trim().toLowerCase() === OFFICIAL_GROUP1_VITRINA_JID
    );
  }
  return (
    (ch === "grupo_enlace" || ch === "mesa_coincidencias") &&
    params.diffusionAuthorized === true &&
    Boolean(String(params.sourceUrl || "").trim())
  );
}

export interface OfferCleanlinessInput {
  title: string;
  description?: string | null;
  features?: string[] | null;
  photos?: Array<string | CleanOfferPhotoInput> | null;
  externalUrl?: string | null;
  sourceUrl?: string | null;
  videoUrl?: string | null;
  buttons?: Array<{ label?: string; url?: string; type?: string }> | null;
  hasWatermark?: boolean;
  hasQrCode?: boolean;
  hasThirdPartyLogo?: boolean;
  hasWhatsappWidget?: boolean;
  knownAgentNames?: string[];
  knownOwnerNames?: string[];
}

export interface DemandCleanlinessInput {
  summary: string;
  generalZone?: string | null;
  features?: string[] | null;
  knownPersonNames?: string[];
}

export interface PrivateOfferExpediente {
  propertyId: number;
  originalTitle?: string;
  originalDescription?: string | null;
  ownerName?: string | null;
  ownerPhone?: string | null;
  ownerEmail?: string | null;
  capturingAgentId?: number | null;
  capturingAgentName?: string | null;
  capturingAgentPhone?: string | null;
  exactAddress?: string | null;
  matriculaInmobiliaria?: string | null;
  origenTipo?: string | null;
  origenId?: string | null;
  origenNombre?: string | null;
  externalUrl?: string | null;
  sourceUrl?: string | null;
  rawText?: string | null;
}

export interface CleanOfferPublicView {
  publicRef: string;
  propertyId: number;
  propertyType: string;
  transactionType: string;
  city: string;
  generalZone: string;
  title: string;
  description: string;
  price: string | null;
  rentPrice: string | null;
  currency: string;
  areaTotal: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  garages: number | null;
  stratum: number | null;
  features: string[];
  featureGroups?: { internal: string[]; external: string[] };
  approvedPhotos: string[];
  approvedThumbnails: string[];
  pdfUrl: string;
  publishedAt?: string;
  contactChannel: string;
  inventoryOrigin: "propio_vecy" | "aliado";
  bolsaEnabled: boolean;
  status: CleanRecordStatus;
}

export interface CleanOfferInternalRecord extends CleanOfferPublicView {
  intakeChannel?: CleanOfferIntakeChannel;
  diffusionAuthorized?: boolean;
  allowTextOnlyWithoutPhotos?: boolean;
  galleryComplete?: boolean;
  recoveredPhotosCount?: number;
  declaredGalleryCount?: number | null;
  mediaIds: string[];
  photoFindings?: string[];
  sourceRevisionHash: string;
  findings: string[];
  privateExpediente: PrivateOfferExpediente;
  approvedBy?: string;
  approvedAt?: string;
  revokedAt?: string;
  revokeReason?: string;
  updatedAt: string;
}

export interface PrivateDemandExpediente {
  requirementId: number;
  userId?: number | null;
  requesterName?: string | null;
  requesterPhone?: string | null;
  requesterEmail?: string | null;
  origenTipo?: string | null;
  origenId?: string | null;
  origenNombre?: string | null;
  rawText?: string | null;
  privateAttachments?: string[];
  presentedByDiffuserAgentId?: number | null;
}

export interface CleanDemandPublicView {
  publicRef: string;
  requirementId: number;
  transactionType: string;
  propertyType: string;
  city: string;
  generalZone: string;
  budgetMin: string | null;
  budgetMax: string | null;
  publishedAt?: string;
  areaMin: string | null;
  bedroomsMin: number | null;
  bathroomsMin: number | null;
  garagesMin: number | null;
  summary: string;
  features: string[];
  contactChannel: string;
  ctaLabel: "Tengo un inmueble para esta demanda";
  contactShielded: true;
  status: CleanRecordStatus;
}

export interface CleanDemandInternalRecord extends CleanDemandPublicView {
  sourceRevisionHash: string;
  findings: string[];
  privateExpediente: PrivateDemandExpediente;
  approvedBy?: string;
  approvedAt?: string;
  revokedAt?: string;
  revokeReason?: string;
  updatedAt: string;
}

const CLEAN_LISTINGS_DB_KEY = "bolsa_pilot:clean_listings_v1";
const CLEAN_OFFERS_BY_PROP = new Map<number, CleanOfferInternalRecord>();
const CLEAN_DEMANDS_BY_REQ = new Map<number, CleanDemandInternalRecord>();
const REVOCATION_LISTENERS = new Set<(propertyId: number) => void>();

const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?\b3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b|\b(?:60\d|tel[eé]fono|fijo|cel|whatsapp)\s*[:.#-]?\s*\d{6,10}\b/i;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const URL_RE = /(?:https?:\/\/|www\.|wa\.me\/|t\.me\/|chat\.whatsapp\.com\/|bit\.ly\/|instagram\.com\/|facebook\.com\/|tiktok\.com\/)/i;
const JID_LID_RE = /\b\d{6,18}@(?:s\.whatsapp\.net|lid|g\.us)\b|\b(?:lid|jid)\s*[:#-]?\s*\d{8,18}\b/i;
const COMPETITOR_RE = /\b(?:wasi|qrador|fincaraiz|finca\s*raiz|metrocuadrado|metro\s*cuadrado|ciencuadras|properati|century\s*21|century21|remax|re\/max|ubicapp|houm|habi)\b/i;
const HANDLE_RE = /(?:^|\s)@[a-z0-9._]{3,30}\b/i;
const WHATSAPP_WIDGET_RE = /\b(?:widget\s*(?:de)?\s*whatsapp|bot[oó]n\s*(?:de)?\s*whatsapp|escr[ií]beme\s+al\s+whatsapp|contactar\s+(?:al|con\s+el)\s+(?:agente|propietario|asesor))\b/i;

const isPhotoFinding = (finding: string) => /^(?:foto |material visual |botón o widget externo)/.test(finding);

function scanTextSignals(text: string, label: string, findings: string[]): void {
  const raw = String(text || "").trim();
  if (!raw) return;
  if (PHONE_RE.test(raw)) findings.push(`${label}: contiene número telefónico o de WhatsApp`);
  if (EMAIL_RE.test(raw)) findings.push(`${label}: contiene correo electrónico`);
  if (URL_RE.test(raw)) findings.push(`${label}: contiene enlace externo o red social`);
  if (JID_LID_RE.test(raw)) findings.push(`${label}: contiene identificador JID/LID`);
  if (COMPETITOR_RE.test(raw)) findings.push(`${label}: menciona marca o portal ajeno`);
  if (HANDLE_RE.test(raw)) findings.push(`${label}: contiene arroba o usuario externo`);
  if (WHATSAPP_WIDGET_RE.test(raw)) findings.push(`${label}: contiene llamado o widget externo de WhatsApp`);
}

function scanPersonalNames(text: string, names: string[] | undefined, label: string, findings: string[]): void {
  const normText = String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!normText || !Array.isArray(names)) return;
  for (const name of names) {
    const clean = String(name || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (clean.length < 4) continue;
    if (normText.includes(clean)) {
      findings.push(`${label}: expone nombre de agente o propietario (${name.trim()})`);
    }
  }
}

export function inspectOfferForCleanliness(input: OfferCleanlinessInput): CleanlinessInspectionResult {
  const findings: string[] = [];

  scanTextSignals(input.title, "título", findings);
  scanTextSignals(input.description || "", "descripción", findings);

  const featuresJoined = Array.isArray(input.features) ? input.features.join(" | ") : "";
  scanTextSignals(featuresJoined, "características", findings);

  const identifyingNames = [
    ...(input.knownAgentNames || []),
    ...(input.knownOwnerNames || []),
  ];
  const combinedCopy = `${input.title} ${input.description || ""} ${featuresJoined}`;
  scanPersonalNames(combinedCopy, identifyingNames, "texto público", findings);

  if (input.hasWatermark) findings.push("material visual con marca de agua");
  if (input.hasQrCode) findings.push("material visual con código QR");
  if (input.hasThirdPartyLogo) findings.push("material visual con logo o marca ajena");
  if (input.hasWhatsappWidget) findings.push("botón o widget externo de WhatsApp");

  if (input.externalUrl && String(input.externalUrl).trim()) {
    findings.push("enlace externo (externalUrl) presente en ficha candidata");
  }
  if (input.sourceUrl && String(input.sourceUrl).trim()) {
    findings.push("enlace de origen (sourceUrl) presente en ficha candidata");
  }
  if (input.videoUrl && URL_RE.test(String(input.videoUrl))) {
    findings.push("video con enlace externo");
  }

  for (const btn of input.buttons || []) {
    const bText = `${btn?.label || ""} ${btn?.url || ""} ${btn?.type || ""}`.trim();
    if (!bText) continue;
    if (URL_RE.test(bText) || PHONE_RE.test(bText) || /whatsapp|wa\.me|tel:/i.test(bText)) {
      findings.push(`botón de contacto externo (${btn?.label || btn?.type || "botón"})`);
    }
  }

  for (const ph of input.photos || []) {
    if (typeof ph === "string") {
      if (isWhatsAppFlyerImageUrl(ph)) {
        findings.push("foto corresponde a flyer de WhatsApp");
      } else if (/^https?:\/\//i.test(ph) && !ph.startsWith("/api/bolsa/media/")) {
        findings.push("foto externa sin copia aprobada en bóveda VECY");
      }
    } else if (ph && typeof ph === "object") {
      if (ph.hasWatermark) findings.push("foto con marca de agua");
      if (ph.hasQrCode) findings.push("foto con código QR");
      if (ph.hasThirdPartyLogo) findings.push("foto con logo o marca ajena");
      if (ph.hasWhatsappWidget) findings.push("foto con widget de WhatsApp");
      if (ph.hasContactInImage) findings.push("foto contiene teléfono, enlace o contacto incrustado");
      if (isWhatsAppFlyerImageUrl(ph.url)) findings.push("foto corresponde a flyer de WhatsApp");
      if (!ph.mediaId && /^https?:\/\//i.test(String(ph.url || ""))) {
        findings.push("foto externa sin copia aprobada en bóveda VECY");
      }
    }
  }

  return {
    clean: findings.length === 0,
    findings: Array.from(new Set(findings)),
  };
}

export function inspectDemandForCleanliness(input: DemandCleanlinessInput): CleanlinessInspectionResult {
  const findings: string[] = [];
  scanTextSignals(input.summary, "resumen", findings);
  scanTextSignals(input.generalZone || "", "zona general", findings);
  const feats = Array.isArray(input.features) ? input.features.join(" | ") : "";
  scanTextSignals(feats, "características", findings);

  const combined = `${input.summary} ${input.generalZone || ""} ${feats}`;
  scanPersonalNames(combined, input.knownPersonNames, "resumen público", findings);

  if (!String(input.summary || "").trim()) {
    findings.push("resumen vacío pendiente de revisión");
  }

  return {
    clean: findings.length === 0,
    findings: Array.from(new Set(findings)),
  };
}

export function computeListingRevisionHash(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload ?? {}))
    .digest("hex")
    .slice(0, 24);
}

export function toPublicCleanOfferPayload(rec: CleanOfferInternalRecord): CleanOfferPublicView {
  return {
    publicRef: rec.publicRef,
    propertyId: rec.propertyId,
    propertyType: rec.propertyType,
    transactionType: rec.transactionType,
    city: rec.city,
    generalZone: rec.generalZone,
    title: rec.title,
    description: rec.description,
    price: rec.price,
    rentPrice: rec.rentPrice,
    currency: rec.currency,
    areaTotal: rec.areaTotal,
    bedrooms: rec.bedrooms,
    bathrooms: rec.bathrooms,
    garages: rec.garages,
    stratum: rec.stratum,
    features: [...rec.features],
    ...(rec.featureGroups && {
      featureGroups: {
        internal: [...rec.featureGroups.internal],
        external: [...rec.featureGroups.external],
      },
    }),
    approvedPhotos: [...rec.approvedPhotos],
    approvedThumbnails: [...rec.approvedThumbnails],
    pdfUrl: rec.pdfUrl,
    publishedAt: rec.publishedAt ?? rec.approvedAt ?? rec.updatedAt,
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
    inventoryOrigin: rec.inventoryOrigin || "aliado",
    bolsaEnabled: rec.bolsaEnabled && rec.status === "approved",
    status: rec.status,
  };
}

export function toPublicCleanDemandPayload(rec: CleanDemandInternalRecord): CleanDemandPublicView {
  return {
    publicRef: rec.publicRef,
    requirementId: rec.requirementId,
    transactionType: rec.transactionType,
    propertyType: rec.propertyType,
    city: rec.city,
    generalZone: rec.generalZone,
    budgetMin: rec.budgetMin,
    budgetMax: rec.budgetMax,
    publishedAt: rec.publishedAt ?? rec.approvedAt ?? rec.updatedAt,
    areaMin: rec.areaMin,
    bedroomsMin: rec.bedroomsMin,
    bathroomsMin: rec.bathroomsMin,
    garagesMin: rec.garagesMin,
    summary: rec.summary,
    features: [...rec.features],
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
    ctaLabel: "Tengo un inmueble para esta demanda",
    contactShielded: true,
    status: rec.status,
  };
}

export function registerOfferRevocationListener(fn: (propertyId: number) => void): void {
  REVOCATION_LISTENERS.add(fn);
}

function notifyPropertyAccessRevoked(propertyId: number): void {
  for (const fn of REVOCATION_LISTENERS) {
    try {
      fn(propertyId);
    } catch {
      // ignore listener error
    }
  }
}

function getPersistFilePath(): string | null {
  const custom = String(process.env.VECY_PILOT_PERSIST_FILE || "").trim();
  return custom ? path.resolve(custom) : null;
}

function readLocalPersistEnvelope(): Record<string, any> {
  const p = getPersistFilePath();
  if (!p || !fs.existsSync(p)) return {};
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeLocalPersistEnvelope(patch: Record<string, any>): void {
  const p = getPersistFilePath();
  if (!p) return;
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const prev = readLocalPersistEnvelope();
  fs.writeFileSync(p, JSON.stringify({ ...prev, ...patch }, null, 2), "utf8");
}

async function persistCleanListingsState(): Promise<void> {
  const snapshot = {
    offers: Array.from(CLEAN_OFFERS_BY_PROP.values()),
    demands: Array.from(CLEAN_DEMANDS_BY_REQ.values()),
    updatedAt: new Date().toISOString(),
  };

  writeLocalPersistEnvelope({ cleanListings: snapshot });

  if (process.env.NODE_ENV === "test" && process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST !== "true") return;

  try {
    const db = await getDb();
    if (!db) return;
    await db
      .insert(pendingSessions)
      .values({
        jid: CLEAN_LISTINGS_DB_KEY,
        sessionData: snapshot,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: snapshot,
          updatedAt: new Date(),
        },
      });
  } catch {
    // non-fatal persistence fallback
  }
}

export async function readPilotSnapshot(
  key: string,
  localSnapshot: Record<string, any> | null,
  requireDatabase: boolean,
): Promise<Record<string, any> | null> {
  if (localSnapshot && !requireDatabase) return localSnapshot;

  try {
    const db = await getDb();
    if (!db) {
      if (requireDatabase) throw new Error("La base de datos de la Bolsa no está disponible.");
      return null;
    }
    const [row] = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, key))
      .limit(1);
    return (row?.sessionData as Record<string, any> | undefined) ?? null;
  } catch (error) {
    if (requireDatabase) throw error;
    return null;
  }
}

export function autoSanitizeOfferCopyForPublic(params: {
  title: string;
  description?: string | null;
  generalZone?: string | null;
  features?: string[] | null;
  featureGroups?: CleanOfferPublicView["featureGroups"];
  propertyType?: string | null;
  transactionType?: string | null;
  city?: string | null;
  knownNames?: Array<string | null | undefined>;
}) {
  const known = (params.knownNames || []).filter((n): n is string => Boolean(n && String(n).trim()));
  const fallbackTitle = [
    params.propertyType || "Inmueble",
    params.transactionType ? `en ${params.transactionType.replace(/_/g, " ")}` : "",
    params.generalZone || params.city ? `en ${params.generalZone || params.city}` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  const title = scrubPublicRealEstateCopy(params.title, { knownNames: known }) || fallbackTitle || "Inmueble VECY";
  const description =
    scrubPublicRealEstateCopy(params.description || "", { knownNames: known }) ||
    `Inmueble disponible en ${params.generalZone || params.city || "Colombia"}. Gestión exclusiva VECY.`;
  const generalZone =
    scrubPublicRealEstateCopy(params.generalZone || "", { knownNames: known }) ||
    params.city ||
    "Sector verificado";

  const cleanFeatureList = (items?: string[] | null): string[] =>
    [...new Set(
      (items || [])
        .map((item) => scrubPublicRealEstateCopy(item, { knownNames: known }))
        .filter((item) => item.length > 0),
    )];

  const featureGroups = params.featureGroups
    ? {
        internal: cleanFeatureList(params.featureGroups.internal),
        external: cleanFeatureList(params.featureGroups.external),
      }
    : undefined;
  const features = cleanFeatureList([
    ...(params.features || []),
    ...(featureGroups?.internal || []),
    ...(featureGroups?.external || []),
  ]);

  return { title, description, generalZone, features, featureGroups };
}

export function autoSanitizeDemandCopyForPublic(params: {
  summary: string;
  generalZone?: string | null;
  features?: string[] | null;
  propertyType?: string | null;
  transactionType?: string | null;
  city?: string | null;
  knownNames?: Array<string | null | undefined>;
}) {
  const known = (params.knownNames || []).filter((n): n is string => Boolean(n && String(n).trim()));
  const fallbackSummary = [
    `Busco ${params.propertyType || "inmueble"}`,
    params.transactionType ? `en ${params.transactionType.replace(/_/g, " ")}` : "",
    params.generalZone || params.city ? `en ${params.generalZone || params.city}` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  const summary =
    scrubPublicRealEstateCopy(params.summary, { knownNames: known }) ||
    fallbackSummary ||
    "Requerimiento verificado VECY";
  const generalZone =
    scrubPublicRealEstateCopy(params.generalZone || "", { knownNames: known }) ||
    params.city ||
    "Zona por confirmar";
  const features = [...new Set(
    (params.features || [])
      .map((item) => scrubPublicRealEstateCopy(item, { knownNames: known }))
      .filter((item) => item.length > 0),
  )];
  return { summary, generalZone, features };
}

export async function reloadCleanListingsFromPersistence(requireDatabase = false): Promise<void> {
  const data = await readPilotSnapshot(
    CLEAN_LISTINGS_DB_KEY,
    requireDatabase ? null : readLocalPersistEnvelope().cleanListings ?? null,
    requireDatabase,
  );
  CLEAN_OFFERS_BY_PROP.clear();
  CLEAN_DEMANDS_BY_REQ.clear();
  for (const offer of data?.offers || []) {
    if (offer?.propertyId) CLEAN_OFFERS_BY_PROP.set(Number(offer.propertyId), offer);
  }
  for (const demand of data?.demands || []) {
    if (demand?.requirementId) CLEAN_DEMANDS_BY_REQ.set(Number(demand.requirementId), demand);
  }
}

export async function submitOfferForCleanReview(params: {
  propertyId: number;
  publicRef?: string;
  propertyType: string;
  transactionType: string;
  city: string;
  generalZone: string;
  title: string;
  description: string;
  price?: string | null;
  rentPrice?: string | null;
  currency?: string;
  areaTotal?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  garages?: number | null;
  stratum?: number | null;
  features?: string[];
  featureGroups?: CleanOfferPublicView["featureGroups"];
  inspectionInput: OfferCleanlinessInput;
  approvedMedia?: SavedCleanMediaResult[];
  privateExpediente: PrivateOfferExpediente;
  inventoryOrigin?: "propio_vecy" | "aliado";
  intakeChannel?: CleanOfferIntakeChannel;
  diffusionAuthorized?: boolean;
  allowTextOnlyWithoutPhotos?: boolean;
  autoCleanContactsAndBrands?: boolean;
  galleryComplete?: boolean;
  recoveredPhotosCount?: number;
  declaredGalleryCount?: number | null;
  autoApproveIfCleanByAdmin?: string;
  bolsaEnabled?: boolean;
}): Promise<CleanOfferInternalRecord> {
  const db = await getDb();
  const visCtx = await loadPublicVisibilityContext(db);

  const isGroup = isGroupOrWhatsAppExtractedRecord({
    origenTipo: params.privateExpediente.origenTipo,
    origenId: params.privateExpediente.origenId,
    origenNombre: params.privateExpediente.origenNombre,
  });

  const cleanLinkEligible = isGroupOrDeskCleanLinkOfferEligible({
    intakeChannel: params.intakeChannel,
    diffusionAuthorized: params.diffusionAuthorized,
    origenId: params.privateExpediente.origenId,
    sourceUrl:
      params.privateExpediente.sourceUrl ||
      params.privateExpediente.externalUrl ||
      params.inspectionInput.sourceUrl,
  });

  const eligibleCommercial = isPropertyPubliclyVisible(
    {
      agentId: params.privateExpediente.capturingAgentId ?? null,
      origenTipo: params.privateExpediente.origenTipo ?? null,
      origenId: params.privateExpediente.origenId ?? null,
      origenNombre: params.privateExpediente.origenNombre ?? null,
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
    },
    visCtx,
  );

  const knownNamesForOffer = [
    params.privateExpediente.capturingAgentName,
    params.privateExpediente.ownerName,
    ...(params.inspectionInput.knownAgentNames || []),
    ...(params.inspectionInput.knownOwnerNames || []),
  ];

  const rawFeatureGroups = params.featureGroups && {
    internal: [...params.featureGroups.internal],
    external: [...params.featureGroups.external],
  };
  const sanitizedCopy = params.autoCleanContactsAndBrands
    ? autoSanitizeOfferCopyForPublic({
        title: params.title,
        description: params.description,
        generalZone: params.generalZone,
        features: params.features,
        featureGroups: rawFeatureGroups,
        propertyType: params.propertyType,
        transactionType: params.transactionType,
        city: params.city,
        knownNames: knownNamesForOffer,
      })
    : null;

  const featureGroups = sanitizedCopy ? sanitizedCopy.featureGroups : rawFeatureGroups;
  const effectiveTitle = sanitizedCopy ? sanitizedCopy.title : params.title;
  const effectiveDescription = sanitizedCopy ? sanitizedCopy.description : params.description;
  const effectiveGeneralZone = sanitizedCopy ? sanitizedCopy.generalZone : params.generalZone;
  const features = sanitizedCopy
    ? sanitizedCopy.features
    : [...new Set([
        ...(params.features || []),
        ...(featureGroups?.internal || []),
        ...(featureGroups?.external || []),
      ])];
  const inspection = inspectOfferForCleanliness({
    ...params.inspectionInput,
    title: sanitizedCopy
      ? scrubPublicRealEstateCopy(params.inspectionInput.title, { knownNames: knownNamesForOffer }) || effectiveTitle
      : params.inspectionInput.title,
    description: sanitizedCopy
      ? scrubPublicRealEstateCopy(params.inspectionInput.description, { knownNames: knownNamesForOffer }) || effectiveDescription
      : params.inspectionInput.description,
    externalUrl: sanitizedCopy ? null : params.inspectionInput.externalUrl,
    sourceUrl: sanitizedCopy ? null : params.inspectionInput.sourceUrl,
    videoUrl: sanitizedCopy ? null : params.inspectionInput.videoUrl,
    buttons: sanitizedCopy ? [] : params.inspectionInput.buttons,
    features: sanitizedCopy
      ? features
      : [...new Set([...features, ...(params.inspectionInput.features || [])])],
  });
  const findings = [...inspection.findings];

  if (isGroup && !cleanLinkEligible) {
    findings.push("origen de Grupo 1 o grupo externo reservado exclusivamente para Administración");
  } else if (!isGroup && !eligibleCommercial && !cleanLinkEligible) {
    findings.push("publicación no pertenece a inventario propio VECY ni a cuenta con plan Recomendado activo");
  }

  const publicRef = params.publicRef || `VCY-OF-${params.propertyId}`;
  const mediaList = Array.isArray(params.approvedMedia) ? params.approvedMedia : [];
  const sourceRevisionHash = computeListingRevisionHash({
    title: effectiveTitle,
    description: effectiveDescription,
    price: params.price,
    rentPrice: params.rentPrice,
    generalZone: effectiveGeneralZone,
    features,
    featureGroups,
    mediaIds: mediaList.map((m) => m.mediaId),
  });

  const allowTextOnlyWithoutPhotos = params.allowTextOnlyWithoutPhotos === true;
  const missingPhotos = mediaList.length === 0 && !allowTextOnlyWithoutPhotos;
  if (missingPhotos && findings.length === 0) {
    findings.push("Faltan fotos aprobadas");
  }

  const galleryComplete = allowTextOnlyWithoutPhotos ? true : params.galleryComplete !== false;
  if (!galleryComplete && !missingPhotos) {
    findings.push("Galería parcial recuperada del enlace: completa las fotos antes de publicar");
  }

  const isOnlyPartialGallery =
    !missingPhotos &&
    !galleryComplete &&
    findings.length === 1 &&
    findings[0].startsWith("Galería parcial recuperada");

  let status: CleanRecordStatus =
    findings.length > 0
      ? missingPhotos && findings.length === 1 && findings[0] === "Faltan fotos aprobadas"
        ? "missing_photos"
        : isOnlyPartialGallery
          ? "pending_review"
          : "blocked_contaminated"
      : params.autoApproveIfCleanByAdmin
        ? "approved"
        : "pending_review";

  const inferredInventoryOrigin: "propio_vecy" | "aliado" =
    params.inventoryOrigin ||
    (isVecyDirectCommercialRecord(
      {
        agentId: params.privateExpediente.capturingAgentId ?? null,
        origenTipo: params.privateExpediente.origenTipo ?? null,
        origenId: params.privateExpediente.origenId ?? null,
        origenNombre: params.privateExpediente.origenNombre ?? null,
      },
      visCtx,
    )
      ? "propio_vecy"
      : "aliado");

  const nowIso = new Date().toISOString();
  const previous = CLEAN_OFFERS_BY_PROP.get(params.propertyId);
  const record: CleanOfferInternalRecord = {
    publicRef,
    propertyId: params.propertyId,
    propertyType: params.propertyType,
    transactionType: params.transactionType,
    city: params.city,
    generalZone: effectiveGeneralZone,
    title: effectiveTitle,
    description: effectiveDescription,
    price: params.price ?? null,
    rentPrice: params.rentPrice ?? null,
    currency: params.currency || "COP",
    areaTotal: params.areaTotal ?? null,
    bedrooms: params.bedrooms ?? null,
    bathrooms: params.bathrooms ?? null,
    garages: params.garages ?? null,
    stratum: params.stratum ?? null,
    features,
    ...(featureGroups && { featureGroups }),
    approvedPhotos: mediaList.map((m) => m.photoUrl),
    approvedThumbnails: mediaList.map((m) => m.thumbUrl),
    mediaIds: mediaList.map((m) => m.mediaId),
    photoFindings: findings.filter(isPhotoFinding),
    intakeChannel: params.intakeChannel || "directo",
    diffusionAuthorized: params.diffusionAuthorized === true,
    allowTextOnlyWithoutPhotos,
    galleryComplete,
    recoveredPhotosCount: params.recoveredPhotosCount ?? mediaList.length,
    declaredGalleryCount: params.declaredGalleryCount ?? null,
    pdfUrl: `/api/bolsa/ficha/${encodeURIComponent(publicRef)}/pdf`,
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
    inventoryOrigin: inferredInventoryOrigin,
    bolsaEnabled: status === "approved" && params.bolsaEnabled !== false,
    status,
    sourceRevisionHash,
    findings,
    privateExpediente: params.privateExpediente,
    approvedBy: status === "approved" ? params.autoApproveIfCleanByAdmin : undefined,
    approvedAt: status === "approved" ? nowIso : undefined,
    publishedAt: previous?.publishedAt ?? previous?.approvedAt ?? (status === "approved" ? nowIso : undefined),
    updatedAt: nowIso,
  };

  CLEAN_OFFERS_BY_PROP.set(params.propertyId, record);
  if (status !== "approved") {
    notifyPropertyAccessRevoked(params.propertyId);
  }
  await persistCleanListingsState();
  return record;
}

export async function approveCleanOfferVersion(params: {
  propertyId: number;
  approvedByName: string;
  cleanTitle?: string;
  cleanDescription?: string;
  cleanFeatures?: string[];
  cleanGeneralZone?: string;
  cleanPrice?: string | null;
  cleanRentPrice?: string | null;
  approvedMedia?: SavedCleanMediaResult[];
  bolsaEnabled?: boolean;
  confirmGalleryCompleted?: boolean;
  allowTextOnlyWithoutPhotos?: boolean;
  autoCleanContactsAndBrands?: boolean;
}): Promise<CleanOfferInternalRecord> {
  const current = CLEAN_OFFERS_BY_PROP.get(params.propertyId);
  if (!current) {
    throw new Error(`No existe ficha en revisión para la propiedad #${params.propertyId}`);
  }

  const isGroup = isGroupOrWhatsAppExtractedRecord({
    origenTipo: current.privateExpediente.origenTipo,
    origenId: current.privateExpediente.origenId,
    origenNombre: current.privateExpediente.origenNombre,
  });

  const cleanLinkEligible = isGroupOrDeskCleanLinkOfferEligible({
    intakeChannel: current.intakeChannel,
    diffusionAuthorized: current.diffusionAuthorized,
    origenId: current.privateExpediente.origenId,
    sourceUrl: current.privateExpediente.sourceUrl || current.privateExpediente.externalUrl,
  });

  if (isGroup && !cleanLinkEligible) {
    throw new Error("Las publicaciones extraídas de grupos permanecen reservadas para Administración.");
  }

  const db = await getDb();
  const visCtx = await loadPublicVisibilityContext(db);
  const eligibleCommercial = isPropertyPubliclyVisible(
    {
      agentId: current.privateExpediente.capturingAgentId ?? null,
      origenTipo: current.privateExpediente.origenTipo ?? null,
      origenId: current.privateExpediente.origenId ?? null,
      origenNombre: current.privateExpediente.origenNombre ?? null,
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
    },
    visCtx,
  );
  if (!eligibleCommercial && !cleanLinkEligible) {
    throw new Error("Solo se aprueban fichas de inventario VECY o cuentas con plan Recomendado activo.");
  }

  const retainedPhotoFindings = params.approvedMedia
    ? []
    : current.photoFindings ?? current.findings.filter(isPhotoFinding);
  if (retainedPhotoFindings.length > 0) {
    throw new Error(`Reemplaza las fotos señaladas antes de aprobar: ${retainedPhotoFindings.join("; ")}`);
  }

  if (
    current.galleryComplete === false &&
    !params.confirmGalleryCompleted &&
    !(params.approvedMedia && params.approvedMedia.length > 0)
  ) {
    throw new Error(
      "GALLERY_INCOMPLETE: El enlace entregó una galería parcial; completa o confirma las fotos limpias antes de aprobar.",
    );
  }

  const knownOfferNames = [
    current.privateExpediente.capturingAgentName,
    current.privateExpediente.ownerName,
  ];
  const rawTitle = params.cleanTitle ?? current.title;
  const rawDescription = params.cleanDescription ?? current.description;
  const rawFeatures = params.cleanFeatures ?? current.features;
  const rawZone = params.cleanGeneralZone ?? current.generalZone;
  const autoCleaned = params.autoCleanContactsAndBrands
    ? autoSanitizeOfferCopyForPublic({
        title: rawTitle,
        description: rawDescription,
        generalZone: rawZone,
        features: rawFeatures,
        featureGroups: current.featureGroups,
        propertyType: current.propertyType,
        transactionType: current.transactionType,
        city: current.city,
        knownNames: knownOfferNames,
      })
    : null;

  const nextTitle = autoCleaned ? autoCleaned.title : rawTitle;
  const nextDescription = autoCleaned ? autoCleaned.description : rawDescription;
  const nextFeatures = autoCleaned ? autoCleaned.features : rawFeatures;
  const featureGroups = autoCleaned
    ? autoCleaned.featureGroups
    : current.featureGroups && {
        internal: current.featureGroups.internal.filter(feature => nextFeatures.includes(feature)),
        external: current.featureGroups.external.filter(feature => nextFeatures.includes(feature)),
      };
  const nextZone = autoCleaned ? autoCleaned.generalZone : rawZone;
  const nextPrice = params.cleanPrice !== undefined ? params.cleanPrice : current.price;
  const nextRentPrice = params.cleanRentPrice !== undefined ? params.cleanRentPrice : current.rentPrice;
  const nextMediaIds = params.approvedMedia
    ? params.approvedMedia.map((m) => m.mediaId)
    : current.mediaIds;
  const allowTextOnly =
    params.allowTextOnlyWithoutPhotos === true || current.allowTextOnlyWithoutPhotos === true;

  if (nextMediaIds.length === 0 && !allowTextOnly) {
    const missingRec: CleanOfferInternalRecord = {
      ...current,
      status: "missing_photos",
      bolsaEnabled: false,
      findings: ["Faltan fotos aprobadas"],
      updatedAt: new Date().toISOString(),
    };
    CLEAN_OFFERS_BY_PROP.set(params.propertyId, missingRec);
    notifyPropertyAccessRevoked(params.propertyId);
    await persistCleanListingsState();
    throw new Error("MISSING_PHOTOS: Faltan fotos aprobadas para publicar esta ficha en la Bolsa.");
  }

  const recheck = inspectOfferForCleanliness({
    title: nextTitle,
    description: nextDescription,
    features: nextFeatures,
    photos: params.approvedMedia
      ? params.approvedMedia.map((m) => ({ url: m.photoUrl, mediaId: m.mediaId }))
      : current.approvedPhotos.map((u, idx) => ({ url: u, mediaId: current.mediaIds[idx] })),
    knownAgentNames: current.privateExpediente.capturingAgentName
      ? [current.privateExpediente.capturingAgentName]
      : [],
    knownOwnerNames: current.privateExpediente.ownerName
      ? [current.privateExpediente.ownerName]
      : [],
  });

  if (!recheck.clean) {
    const blocked: CleanOfferInternalRecord = {
      ...current,
      status: "blocked_contaminated",
      bolsaEnabled: false,
      findings: recheck.findings,
      updatedAt: new Date().toISOString(),
    };
    CLEAN_OFFERS_BY_PROP.set(params.propertyId, blocked);
    notifyPropertyAccessRevoked(params.propertyId);
    await persistCleanListingsState();
    throw new Error(`No se puede aprobar la ficha hasta limpiar: ${recheck.findings.join("; ")}`);
  }

  const nowIso = new Date().toISOString();
  const nextRecord: CleanOfferInternalRecord = {
    ...current,
    title: nextTitle,
    description: nextDescription,
    features: [...nextFeatures],
    ...(featureGroups && { featureGroups }),
    generalZone: nextZone,
    price: nextPrice,
    rentPrice: nextRentPrice,
    galleryComplete: true,
    approvedPhotos: params.approvedMedia
      ? params.approvedMedia.map((m) => m.photoUrl)
      : current.approvedPhotos,
    approvedThumbnails: params.approvedMedia
      ? params.approvedMedia.map((m) => m.thumbUrl)
      : current.approvedThumbnails,
    mediaIds: nextMediaIds,
    photoFindings: [],
    allowTextOnlyWithoutPhotos: allowTextOnly,
    status: "approved",
    bolsaEnabled: params.bolsaEnabled !== false,
    findings: [],
    sourceRevisionHash: computeListingRevisionHash({
      title: nextTitle,
      description: nextDescription,
      price: nextPrice,
      rentPrice: nextRentPrice,
      generalZone: nextZone,
      features: nextFeatures,
      featureGroups,
      mediaIds: nextMediaIds,
    }),
    approvedBy: params.approvedByName,
    approvedAt: nowIso,
    publishedAt: current.publishedAt ?? current.approvedAt ?? nowIso,
    revokedAt: undefined,
    revokeReason: undefined,
    updatedAt: nowIso,
  };

  CLEAN_OFFERS_BY_PROP.set(params.propertyId, nextRecord);
  await persistCleanListingsState();
  return nextRecord;
}

export async function markOfferModifiedNeedsRevalidation(params: {
  propertyId: number;
  changedTitle?: string;
  changedDescription?: string;
  changedPrice?: string | null;
}): Promise<CleanOfferInternalRecord | null> {
  const current = CLEAN_OFFERS_BY_PROP.get(params.propertyId);
  if (!current) return null;

  const newHash = computeListingRevisionHash({
    title: params.changedTitle ?? current.title,
    description: params.changedDescription ?? current.description,
    price: params.changedPrice !== undefined ? params.changedPrice : current.price,
    rentPrice: current.rentPrice,
    generalZone: current.generalZone,
    features: current.features,
    featureGroups: current.featureGroups,
    mediaIds: current.mediaIds,
  });

  const nextRecord: CleanOfferInternalRecord = {
    ...current,
    title: params.changedTitle ?? current.title,
    description: params.changedDescription ?? current.description,
    price: params.changedPrice !== undefined ? params.changedPrice : current.price,
    sourceRevisionHash: newHash,
    status: "needs_revalidation",
    bolsaEnabled: false,
    findings: ["ficha modificada posterior a su aprobación; requiere revalidación administrativa"],
    updatedAt: new Date().toISOString(),
  };

  CLEAN_OFFERS_BY_PROP.set(params.propertyId, nextRecord);
  notifyPropertyAccessRevoked(params.propertyId);
  await persistCleanListingsState();
  return nextRecord;
}

export async function revokeCleanOfferVersion(params: {
  propertyId: number;
  reason: string;
  revokedByName: string;
}): Promise<CleanOfferInternalRecord | null> {
  const current = CLEAN_OFFERS_BY_PROP.get(params.propertyId);
  if (!current) return null;

  const nowIso = new Date().toISOString();
  const nextRecord: CleanOfferInternalRecord = {
    ...current,
    status: "revoked",
    bolsaEnabled: false,
    revokedAt: nowIso,
    revokeReason: `${params.reason} (por ${params.revokedByName})`,
    updatedAt: nowIso,
  };

  CLEAN_OFFERS_BY_PROP.set(params.propertyId, nextRecord);
  notifyPropertyAccessRevoked(params.propertyId);
  await persistCleanListingsState();
  return nextRecord;
}

export async function submitDemandForCleanReview(params: {
  requirementId: number;
  publicRef?: string;
  transactionType: string;
  propertyType: string;
  city: string;
  generalZone: string;
  budgetMin?: string | null;
  budgetMax?: string | null;
  areaMin?: string | null;
  bedroomsMin?: number | null;
  bathroomsMin?: number | null;
  garagesMin?: number | null;
  summary: string;
  features?: string[];
  knownPersonNames?: string[];
  privateExpediente: PrivateDemandExpediente;
  autoApproveIfCleanByAdmin?: string;
  autoCleanContactsAndBrands?: boolean;
}): Promise<CleanDemandInternalRecord> {
  const db = await getDb();
  const visCtx = await loadPublicVisibilityContext(db);

  const isGroup = isGroupOrWhatsAppExtractedRecord({
    origenTipo: params.privateExpediente.origenTipo,
    origenId: params.privateExpediente.origenId,
    origenNombre: params.privateExpediente.origenNombre,
  });

  const eligibleCommercial = isRequirementPubliclyVisible(
    {
      userId: params.privateExpediente.userId ?? null,
      origenTipo: params.privateExpediente.origenTipo ?? null,
      origenId: params.privateExpediente.origenId ?? null,
      origenNombre: params.privateExpediente.origenNombre ?? null,
      status: "active",
      publishToReqStore: true,
    },
    visCtx,
  );

  const knownDemandNames = [
    ...(params.knownPersonNames || []),
    params.privateExpediente.requesterName,
  ];
  const cleanedDemand = params.autoCleanContactsAndBrands
    ? autoSanitizeDemandCopyForPublic({
        summary: params.summary,
        generalZone: params.generalZone,
        features: params.features,
        propertyType: params.propertyType,
        transactionType: params.transactionType,
        city: params.city,
        knownNames: knownDemandNames,
      })
    : null;
  const effectiveSummary = cleanedDemand ? cleanedDemand.summary : params.summary;
  const effectiveDemandZone = cleanedDemand ? cleanedDemand.generalZone : params.generalZone;
  const effectiveDemandFeatures = cleanedDemand ? cleanedDemand.features : (params.features || []);

  const inspection = inspectDemandForCleanliness({
    summary: effectiveSummary,
    generalZone: effectiveDemandZone,
    features: effectiveDemandFeatures,
    knownPersonNames: knownDemandNames.filter((n): n is string => Boolean(n && String(n).trim())),
  });

  const findings = [...inspection.findings];
  if (isGroup) {
    findings.push("demanda extraída de grupo WhatsApp reservada exclusivamente para Administración");
  } else if (!eligibleCommercial) {
    findings.push("demanda no pertenece a inventario VECY ni a cuenta con plan Recomendado activo");
  }

  const status: CleanRecordStatus =
    findings.length > 0
      ? "blocked_contaminated"
      : params.autoApproveIfCleanByAdmin
        ? "approved"
        : "pending_review";

  const nowIso = new Date().toISOString();
  const previous = CLEAN_DEMANDS_BY_REQ.get(params.requirementId);
  const record: CleanDemandInternalRecord = {
    publicRef: params.publicRef || `VCY-DM-${params.requirementId}`,
    requirementId: params.requirementId,
    transactionType: params.transactionType,
    propertyType: params.propertyType,
    city: params.city,
    generalZone: effectiveDemandZone,
    budgetMin: params.budgetMin ?? null,
    budgetMax: params.budgetMax ?? null,
    areaMin: params.areaMin ?? null,
    bedroomsMin: params.bedroomsMin ?? null,
    bathroomsMin: params.bathroomsMin ?? null,
    garagesMin: params.garagesMin ?? null,
    summary: effectiveSummary,
    features: [...effectiveDemandFeatures],
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
    ctaLabel: "Tengo un inmueble para esta demanda",
    contactShielded: true,
    status,
    sourceRevisionHash: computeListingRevisionHash({
      summary: effectiveSummary,
      generalZone: effectiveDemandZone,
      budgetMax: params.budgetMax,
      features: effectiveDemandFeatures,
    }),
    findings,
    privateExpediente: params.privateExpediente,
    approvedBy: status === "approved" ? params.autoApproveIfCleanByAdmin : undefined,
    approvedAt: status === "approved" ? nowIso : undefined,
    publishedAt: previous?.publishedAt ?? previous?.approvedAt ?? (status === "approved" ? nowIso : undefined),
    updatedAt: nowIso,
  };

  CLEAN_DEMANDS_BY_REQ.set(params.requirementId, record);
  await persistCleanListingsState();
  return record;
}

export async function approveCleanDemandVersion(params: {
  requirementId: number;
  approvedByName: string;
  cleanSummary?: string;
  cleanGeneralZone?: string;
  cleanFeatures?: string[];
  autoCleanContactsAndBrands?: boolean;
}): Promise<CleanDemandInternalRecord> {
  const current = CLEAN_DEMANDS_BY_REQ.get(params.requirementId);
  if (!current) {
    throw new Error(`No existe demanda en revisión #${params.requirementId}`);
  }

  if (
    isGroupOrWhatsAppExtractedRecord({
      origenTipo: current.privateExpediente.origenTipo,
      origenId: current.privateExpediente.origenId,
      origenNombre: current.privateExpediente.origenNombre,
    })
  ) {
    throw new Error("Las demandas recolectadas en grupos permanecen reservadas para Administración.");
  }

  const db = await getDb();
  const visCtx = await loadPublicVisibilityContext(db);
  if (!isRequirementPubliclyVisible(buildCleanDemandFallbackCandidate(current), visCtx)) {
    throw new Error("Solo se aprueban demandas de inventario VECY o cuentas con plan Recomendado activo.");
  }

  const knownRequesterNames = current.privateExpediente.requesterName
    ? [current.privateExpediente.requesterName]
    : [];
  const rawSummary = params.cleanSummary ?? current.summary;
  const rawDemandZone = params.cleanGeneralZone ?? current.generalZone;
  const rawDemandFeatures = params.cleanFeatures ?? current.features;
  const cleanedDemand = params.autoCleanContactsAndBrands
    ? autoSanitizeDemandCopyForPublic({
        summary: rawSummary,
        generalZone: rawDemandZone,
        features: rawDemandFeatures,
        propertyType: current.propertyType,
        transactionType: current.transactionType,
        city: current.city,
        knownNames: knownRequesterNames,
      })
    : null;

  const nextSummary = cleanedDemand ? cleanedDemand.summary : rawSummary;
  const nextZone = cleanedDemand ? cleanedDemand.generalZone : rawDemandZone;
  const nextFeatures = cleanedDemand ? cleanedDemand.features : rawDemandFeatures;

  const recheck = inspectDemandForCleanliness({
    summary: nextSummary,
    generalZone: nextZone,
    features: nextFeatures,
    knownPersonNames: knownRequesterNames,
  });

  if (!recheck.clean) {
    const blocked: CleanDemandInternalRecord = {
      ...current,
      status: "blocked_contaminated",
      findings: recheck.findings,
      updatedAt: new Date().toISOString(),
    };
    CLEAN_DEMANDS_BY_REQ.set(params.requirementId, blocked);
    await persistCleanListingsState();
    throw new Error(`Demanda contiene datos sensibles pendientes de limpiar: ${recheck.findings.join("; ")}`);
  }

  const nowIso = new Date().toISOString();
  const approved: CleanDemandInternalRecord = {
    ...current,
    summary: nextSummary,
    generalZone: nextZone,
    features: [...nextFeatures],
    status: "approved",
    findings: [],
    approvedBy: params.approvedByName,
    approvedAt: nowIso,
    publishedAt: current.publishedAt ?? current.approvedAt ?? nowIso,
    revokedAt: undefined,
    revokeReason: undefined,
    updatedAt: nowIso,
  };

  CLEAN_DEMANDS_BY_REQ.set(params.requirementId, approved);
  await persistCleanListingsState();
  return approved;
}

export async function revokeCleanDemandVersion(params: {
  requirementId: number;
  reason: string;
  revokedByName: string;
}): Promise<CleanDemandInternalRecord | null> {
  const current = CLEAN_DEMANDS_BY_REQ.get(params.requirementId);
  if (!current) return null;
  const nowIso = new Date().toISOString();
  const next: CleanDemandInternalRecord = {
    ...current,
    status: "revoked",
    revokedAt: nowIso,
    revokeReason: `${params.reason} (por ${params.revokedByName})`,
    updatedAt: nowIso,
  };
  CLEAN_DEMANDS_BY_REQ.set(params.requirementId, next);
  await persistCleanListingsState();
  return next;
}

export function isOfferBlockedOrRevokedByCleanGate(propertyId: number): boolean {
  const rec = CLEAN_OFFERS_BY_PROP.get(Number(propertyId));
  if (!rec) return false;
  return rec.status !== "approved";
}

export function isDemandBlockedOrRevokedByCleanGate(requirementId: number): boolean {
  const rec = CLEAN_DEMANDS_BY_REQ.get(Number(requirementId));
  if (!rec) return false;
  return rec.status !== "approved";
}

export function getApprovedCleanOfferByPropertyId(propertyId: number): CleanOfferPublicView | null {
  const rec = CLEAN_OFFERS_BY_PROP.get(Number(propertyId));
  if (!rec || rec.status !== "approved") return null;
  return toPublicCleanOfferPayload(rec);
}

export function getCleanOfferInternalByPropertyId(propertyId: number): CleanOfferInternalRecord | null {
  return CLEAN_OFFERS_BY_PROP.get(Number(propertyId)) || null;
}

export function getApprovedCleanOfferByPublicRef(publicRef: string): CleanOfferPublicView | null {
  const cleanRef = String(publicRef || "").trim();
  for (const rec of CLEAN_OFFERS_BY_PROP.values()) {
    if (rec.publicRef === cleanRef && rec.status === "approved") {
      return toPublicCleanOfferPayload(rec);
    }
  }
  return null;
}

export function getApprovedCleanOfferInternalByPublicRef(publicRef: string): CleanOfferInternalRecord | null {
  const cleanRef = String(publicRef || "").trim();
  for (const rec of CLEAN_OFFERS_BY_PROP.values()) {
    if (rec.publicRef === cleanRef && rec.status === "approved") {
      return rec;
    }
  }
  return null;
}

export function isApprovedCleanOfferGroupLinkException(rec: CleanOfferInternalRecord): boolean {
  return isGroupOrDeskCleanLinkOfferEligible({
    intakeChannel: rec.intakeChannel,
    diffusionAuthorized: rec.diffusionAuthorized,
    origenId: rec.privateExpediente.origenId,
    sourceUrl: rec.privateExpediente.sourceUrl || rec.privateExpediente.externalUrl,
  });
}

function buildCleanOfferFallbackCandidate(
  rec: CleanOfferInternalRecord,
  visibilityCtx: PublicVisibilityContext,
): PublicPropertyCandidate {
  const capturingAgentId = rec.privateExpediente.capturingAgentId ?? null;
  const ownerRecord = capturingAgentId ? visibilityCtx.usersById.get(capturingAgentId) : undefined;
  const isNonAdminOwner = Boolean(
    capturingAgentId && (!ownerRecord || String(ownerRecord.role || "").toLowerCase() !== "admin"),
  );
  const isVecyOwnWithoutExternalOwner =
    rec.inventoryOrigin === "propio_vecy" &&
    !isNonAdminOwner &&
    !isGroupOrWhatsAppExtractedRecord(rec.privateExpediente);

  return {
    agentId: capturingAgentId,
    origenTipo: rec.privateExpediente.origenTipo ?? null,
    origenId: rec.privateExpediente.origenId ?? null,
    origenNombre: rec.privateExpediente.origenNombre ?? null,
    standByDirectoVecy: isVecyOwnWithoutExternalOwner,
    available: true,
    republishToVecyStore: true,
    visibilityScope: "public_and_agent",
  };
}

function buildCleanDemandFallbackCandidate(rec: CleanDemandInternalRecord): PublicRequirementCandidate {
  return {
    userId: rec.privateExpediente.userId ?? null,
    origenTipo: rec.privateExpediente.origenTipo ?? null,
    origenId: rec.privateExpediente.origenId ?? null,
    origenNombre: rec.privateExpediente.origenNombre ?? null,
    status: "active",
    publishToReqStore: true,
  };
}

export function isCleanOfferAllowedForPropertyRow(
  item: PublicPropertyCandidate & { id: number },
  visibilityCtx: PublicVisibilityContext,
): boolean {
  if (isOfferBlockedOrRevokedByCleanGate(Number(item.id))) return false;
  if (!isPropertyEnabledForPublicStore(item)) return false;

  const rec = CLEAN_OFFERS_BY_PROP.get(Number(item.id));
  if (rec && rec.status === "approved") {
    if (isApprovedCleanOfferGroupLinkException(rec)) return true;
    if (isPropertyPubliclyVisible(item, visibilityCtx)) return true;
    if (item.agentId == null && !isGroupOrWhatsAppExtractedRecord(item)) {
      return isPropertyPubliclyVisible(buildCleanOfferFallbackCandidate(rec, visibilityCtx), visibilityCtx);
    }
    return false;
  }

  return isPropertyPubliclyVisible(item, visibilityCtx);
}

export function listApprovedCleanOffers(): CleanOfferPublicView[] {
  return Array.from(CLEAN_OFFERS_BY_PROP.values())
    .filter((rec) => rec.status === "approved" && rec.bolsaEnabled)
    .map(toPublicCleanOfferPayload);
}

export function listApprovedCleanDemands(): CleanDemandPublicView[] {
  return Array.from(CLEAN_DEMANDS_BY_REQ.values())
    .filter((rec) => rec.status === "approved")
    .map(toPublicCleanDemandPayload);
}

export async function listCurrentPublicCleanOffers(options?: {
  bolsaOnly?: boolean;
  db?: any;
  visibilityCtx?: PublicVisibilityContext;
  now?: Date;
}): Promise<CleanOfferPublicView[]> {
  const db = options?.db ?? await getDb();
  if (!db) return [];
  const now = options?.now ?? new Date();
  const visibilityCtx = options?.visibilityCtx ?? await loadPublicVisibilityContext(db, now);
  const candidates = Array.from(CLEAN_OFFERS_BY_PROP.values()).filter(
    (rec) => rec.status === "approved" && (!options?.bolsaOnly || rec.bolsaEnabled),
  );
  const current = await filterCurrentStoreSnapshots(
    db,
    properties,
    candidates,
    (rec) => rec.propertyId,
    now,
    {
      visibilityCtx,
      isGroupCleanLinkAuthorized: isApprovedCleanOfferGroupLinkException,
      getFallbackCandidate: (rec) => buildCleanOfferFallbackCandidate(rec, visibilityCtx),
    },
  );
  return current.map(toPublicCleanOfferPayload);
}

export async function listCurrentPublicCleanDemands(options?: {
  db?: any;
  visibilityCtx?: PublicVisibilityContext;
  now?: Date;
}): Promise<CleanDemandPublicView[]> {
  const db = options?.db ?? await getDb();
  if (!db) return [];
  const now = options?.now ?? new Date();
  const visibilityCtx = options?.visibilityCtx ?? await loadPublicVisibilityContext(db, now);
  const candidates = Array.from(CLEAN_DEMANDS_BY_REQ.values()).filter(
    (rec) => rec.status === "approved",
  );
  const current = await filterCurrentStoreSnapshots(
    db,
    requirements,
    candidates,
    (rec) => rec.requirementId,
    now,
    {
      visibilityCtx,
      getFallbackCandidate: buildCleanDemandFallbackCandidate,
    },
  );
  return current.map(toPublicCleanDemandPayload);
}

export function getApprovedCleanDemandByRequirementId(requirementId: number): CleanDemandPublicView | null {
  const rec = CLEAN_DEMANDS_BY_REQ.get(Number(requirementId));
  if (!rec || rec.status !== "approved") return null;
  return toPublicCleanDemandPayload(rec);
}

export async function isCurrentPublicCleanOffer(
  offer: CleanOfferPublicView,
  options?: { db?: any; visibilityCtx?: PublicVisibilityContext; now?: Date },
): Promise<boolean> {
  const rec = CLEAN_OFFERS_BY_PROP.get(Number(offer.propertyId));
  if (!rec || rec.status !== "approved") return false;
  const db = options?.db ?? await getDb();
  if (!db) return false;
  const now = options?.now ?? new Date();
  const visibilityCtx = options?.visibilityCtx ?? await loadPublicVisibilityContext(db, now);
  const current = await filterCurrentStoreSnapshots(
    db,
    properties,
    [rec],
    (row) => row.propertyId,
    now,
    {
      visibilityCtx,
      isGroupCleanLinkAuthorized: isApprovedCleanOfferGroupLinkException,
      getFallbackCandidate: (r) => buildCleanOfferFallbackCandidate(r, visibilityCtx),
    },
  );
  return current.length > 0;
}

export async function getCurrentPublicCleanOffer(propertyId: number): Promise<CleanOfferPublicView | null> {
  const offer = getApprovedCleanOfferByPropertyId(propertyId);
  return offer && await isCurrentPublicCleanOffer(offer) ? offer : null;
}

export async function getCurrentPublicCleanDemand(requirementId: number): Promise<CleanDemandPublicView | null> {
  const rec = CLEAN_DEMANDS_BY_REQ.get(Number(requirementId));
  if (!rec || rec.status !== "approved") return null;
  const db = await getDb();
  if (!db) return null;
  const now = new Date();
  const visibilityCtx = await loadPublicVisibilityContext(db, now);
  const [current] = await filterCurrentStoreSnapshots(
    db,
    requirements,
    [rec],
    (row) => row.requirementId,
    now,
    {
      visibilityCtx,
      getFallbackCandidate: buildCleanDemandFallbackCandidate,
    },
  );
  return current ? toPublicCleanDemandPayload(current) : null;
}

export function listAllCleanOffersForAdmin(): CleanOfferInternalRecord[] {
  return Array.from(CLEAN_OFFERS_BY_PROP.values());
}

export function listAllCleanDemandsForAdmin(): CleanDemandInternalRecord[] {
  return Array.from(CLEAN_DEMANDS_BY_REQ.values());
}

export async function isMediaIdAuthorized(mediaId: string): Promise<boolean> {
  const cleanId = String(mediaId || "").trim();
  if (!cleanId) return false;
  for (const rec of CLEAN_OFFERS_BY_PROP.values()) {
    if (rec.status === "approved" && rec.mediaIds.includes(cleanId) && await isCurrentPublicCleanOffer(toPublicCleanOfferPayload(rec))) {
      return true;
    }
  }
  return false;
}

export function resetCleanListingPilotStateForTests(): void {
  CLEAN_OFFERS_BY_PROP.clear();
  CLEAN_DEMANDS_BY_REQ.clear();
}

registerMediaAuthorizationChecker(isMediaIdAuthorized);
registerCleanOfferPdfLookup(async (publicRef: string) => {
  const internalOffer = getApprovedCleanOfferInternalByPublicRef(publicRef);
  if (!internalOffer) return null;
  const offer = toPublicCleanOfferPayload(internalOffer);
  const isCurrent = await isCurrentPublicCleanOffer(offer);
  return {
    publicRef: internalOffer.publicRef,
    offer: { ...offer, mediaIds: internalOffer.mediaIds },
    isCurrent,
  };
});
