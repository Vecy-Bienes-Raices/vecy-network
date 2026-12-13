import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { scrubPublicRealEstateCopy } from "../../../shared/antiBypassSanitizer";
import {
  approveCleanDemandVersion,
  approveCleanOfferVersion,
  inspectDemandForCleanliness,
  inspectOfferForCleanliness,
  OFFICIAL_GROUP1_VITRINA_JID,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
  type CleanOfferIntakeChannel,
} from "../cleanListingPilotService";

export const VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE =
  "JanIA protegió tu publicación: detectamos datos de contacto, enlaces o marcas externas en el texto. Recuerda que al registrarte en VECY aceptaste retirarlos para publicar en la tienda; los quitamos automáticamente de la ficha pública y tu publicación ya quedó activa.";

const GROUP1_OPTOUT_SESSION_KEY = "group1_vitrina_optout_jids_v1";
const excludedGroup1Jids = new Set<string>();
let optOutHydrated = false;

function normalizeJidKey(jid: string | null | undefined): string {
  return String(jid || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+@/, "@");
}

async function ensureOptOutHydrated(): Promise<void> {
  if (optOutHydrated) return;
  optOutHydrated = true;
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, GROUP1_OPTOUT_SESSION_KEY))
      .limit(1);
    const data = rows[0]?.sessionData as any;
    if (data && Array.isArray(data.jids)) {
      for (const j of data.jids) {
        const clean = normalizeJidKey(j);
        if (clean) excludedGroup1Jids.add(clean);
      }
    }
  } catch {
    // No bloquear por fallo temporal de lectura
  }
}

async function persistOptOutList(): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const sessionData = {
      updatedAt: new Date().toISOString(),
      jids: Array.from(excludedGroup1Jids),
    };
    const existing = await db
      .select({ jid: pendingSessions.jid })
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, GROUP1_OPTOUT_SESSION_KEY))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(pendingSessions)
        .set({ sessionData, updatedAt: new Date() })
        .where(eq(pendingSessions.jid, GROUP1_OPTOUT_SESSION_KEY));
    } else {
      await db.insert(pendingSessions).values({
        jid: GROUP1_OPTOUT_SESSION_KEY,
        sessionData,
      });
    }
  } catch {
    // No bloquear por fallo de persistencia
  }
}

export async function isGroup1PublisherOptedOut(jid?: string | null): Promise<boolean> {
  await ensureOptOutHydrated();
  const clean = normalizeJidKey(jid);
  return clean ? excludedGroup1Jids.has(clean) : false;
}

export async function markGroup1PublisherOptOut(jid: string): Promise<void> {
  await ensureOptOutHydrated();
  const clean = normalizeJidKey(jid);
  if (!clean) return;
  excludedGroup1Jids.add(clean);
  await persistOptOutList();
}

export function resetGroup1OptOutForTests(): void {
  excludedGroup1Jids.clear();
  optOutHydrated = true;
}

export function evaluateAndCleanOfferTextForAutoGate(params: {
  title: string;
  description?: string | null;
  location?: string | null;
  features?: string[];
  knownAgentNames?: string[];
  knownOwnerNames?: string[];
}) {
  const inspection = inspectOfferForCleanliness({
    title: params.title,
    description: params.description,
    features: params.features,
    knownAgentNames: params.knownAgentNames,
    knownOwnerNames: params.knownOwnerNames,
  });

  const knownNames = [...(params.knownAgentNames || []), ...(params.knownOwnerNames || [])];
  const rawTitle = String(params.title || "").trim();
  const rawDesc = String(params.description || "").trim();
  const rawLoc = String(params.location || "").trim();

  const cleanedTitle = scrubPublicRealEstateCopy(rawTitle, { knownNames }).trim() || rawTitle;
  const cleanedDescription = scrubPublicRealEstateCopy(rawDesc, { knownNames }).trim();
  const cleanedLocation = scrubPublicRealEstateCopy(rawLoc, { knownNames }).trim();

  const contactRemoved =
    !inspection.clean ||
    cleanedTitle !== rawTitle ||
    cleanedDescription !== rawDesc ||
    cleanedLocation !== rawLoc;

  return {
    cleanedTitle,
    cleanedDescription,
    cleanedLocation,
    contactRemoved,
    findings: inspection.findings,
    noticeForUser: contactRemoved ? VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE : null,
  };
}

export function evaluateAndCleanDemandTextForAutoGate(params: {
  title: string;
  rawText?: string | null;
  notes?: string | null;
  knownPersonNames?: string[];
}) {
  const rawTitle = String(params.title || "").trim();
  const rawNotes = String(params.notes || params.rawText || "").trim();

  const inspectionTitle = inspectDemandForCleanliness({
    summary: rawTitle,
    knownPersonNames: params.knownPersonNames,
  });
  const inspectionNotes = inspectDemandForCleanliness({
    summary: rawNotes,
    knownPersonNames: params.knownPersonNames,
  });

  const cleanedTitle = scrubPublicRealEstateCopy(rawTitle, {
    knownNames: params.knownPersonNames,
  }).trim() || rawTitle;
  const cleanedSummary = scrubPublicRealEstateCopy(rawNotes, {
    knownNames: params.knownPersonNames,
  }).trim();

  const findings = Array.from(new Set([...inspectionTitle.findings, ...inspectionNotes.findings]));
  const contactRemoved =
    findings.length > 0 ||
    cleanedTitle !== rawTitle ||
    cleanedSummary !== rawNotes;

  return {
    cleanedTitle,
    cleanedSummary,
    contactRemoved,
    findings,
    noticeForUser: contactRemoved ? VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE : null,
  };
}

export async function autoApproveRegisteredOfferInCleanStore(params: {
  propertyId: number;
  propertyType: string;
  transactionType: string;
  city: string;
  generalZone: string;
  title: string;
  description?: string | null;
  price?: string | null;
  rentPrice?: string | null;
  areaTotal?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  garages?: number | null;
  stratum?: number | null;
  features?: string[];
  agentId?: number | null;
  agentName?: string | null;
  agentPhone?: string | null;
  origenTipo?: string | null;
  origenId?: string | null;
  origenNombre?: string | null;
  sourceUrl?: string | null;
  rawText?: string | null;
  groupJid?: string | null;
  publisherJid?: string | null;
  originChannel?: "web" | "dm_whatsapp" | "grupo_whatsapp";
  inventoryOrigin?: "propio_vecy" | "aliado";
  photos?: Array<string | { url: string; hasWatermark?: boolean; hasQrCode?: boolean; hasThirdPartyLogo?: boolean; hasWhatsappWidget?: boolean; hasContactInImage?: boolean }>;
}): Promise<{ autoApproved: boolean; reason?: string; status?: string; publicRef?: string }> {
  const isGroupChannel = params.originChannel === "grupo_whatsapp";
  const resolvedGroup = String(params.groupJid || params.origenId || "").trim().toLowerCase();

  if (isGroupChannel) {
    if (resolvedGroup !== OFFICIAL_GROUP1_VITRINA_JID) {
      return { autoApproved: false, reason: "external_group_private" };
    }
    if (await isGroup1PublisherOptedOut(params.publisherJid)) {
      return { autoApproved: false, reason: "group1_publisher_opted_out" };
    }
    const hasPrice = Number(params.price || 0) > 0 || Number(params.rentPrice || 0) > 0;
    const hasLocation = Boolean(String(params.generalZone || params.city || "").trim());
    const hasTitle = String(params.title || "").trim().length >= 6;
    if (!hasPrice || !hasLocation || !hasTitle) {
      return { autoApproved: false, reason: "group1_incomplete_data" };
    }
  }

  const intakeChannel: CleanOfferIntakeChannel = isGroupChannel ? "grupo1_vitrina_auto" : "directo";
  const approvedByName = isGroupChannel
    ? "JanIA (Portero Automático Grupo 1)"
    : "JanIA (Portero Automático)";

  try {
    const submitted = await submitOfferForCleanReview({
      propertyId: params.propertyId,
      propertyType: params.propertyType || "apartment",
      transactionType: params.transactionType || "venta",
      city: params.city || "Bogotá",
      generalZone: params.generalZone || params.city || "Bogotá",
      title: params.title,
      description: params.description || params.rawText || params.title,
      price: params.price ?? null,
      rentPrice: params.rentPrice ?? null,
      areaTotal: params.areaTotal ?? null,
      bedrooms: params.bedrooms ?? null,
      bathrooms: params.bathrooms ?? null,
      garages: params.garages ?? null,
      stratum: params.stratum ?? null,
      features: params.features || [],
      inspectionInput: {
        title: params.title,
        description: params.description || params.rawText || "",
        features: params.features || [],
        photos: params.photos || [],
        knownAgentNames: params.agentName ? [params.agentName] : [],
      },
      privateExpediente: {
        propertyId: params.propertyId,
        originalTitle: params.title,
        originalDescription: params.description || params.rawText || "",
        capturingAgentId: params.agentId ?? null,
        capturingAgentName: params.agentName ?? null,
        capturingAgentPhone: params.agentPhone ?? null,
        origenTipo: params.origenTipo ?? (isGroupChannel ? "grupo_whatsapp" : "web_admin_unified"),
        origenId: params.origenId ?? (isGroupChannel ? OFFICIAL_GROUP1_VITRINA_JID : null),
        origenNombre: params.origenNombre ?? null,
        sourceUrl: params.sourceUrl ?? null,
        rawText: params.rawText ?? null,
      },
      inventoryOrigin: params.inventoryOrigin ?? (isGroupChannel ? "aliado" : "propio_vecy"),
      intakeChannel,
      diffusionAuthorized: true,
      allowTextOnlyWithoutPhotos: true,
      autoCleanContactsAndBrands: true,
      bolsaEnabled: true,
    });

    if (submitted.status === "blocked_contaminated") {
      return {
        autoApproved: false,
        reason: submitted.findings.join("; ") || "blocked_contaminated",
        status: submitted.status,
        publicRef: submitted.publicRef,
      };
    }

    const approved = await approveCleanOfferVersion({
      propertyId: params.propertyId,
      approvedByName,
      bolsaEnabled: true,
      allowTextOnlyWithoutPhotos: true,
      autoCleanContactsAndBrands: true,
    });
    return {
      autoApproved: approved.status === "approved",
      status: approved.status,
      publicRef: approved.publicRef,
    };
  } catch (err: any) {
    return {
      autoApproved: false,
      reason: err?.message || "auto_approve_skipped",
    };
  }
}

export async function autoApproveRegisteredDemandInCleanStore(params: {
  requirementId: number;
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
  userId?: number | null;
  requesterName?: string | null;
  requesterPhone?: string | null;
  origenTipo?: string | null;
  origenId?: string | null;
  origenNombre?: string | null;
  rawText?: string | null;
}): Promise<{ autoApproved: boolean; reason?: string; status?: string; publicRef?: string }> {
  try {
    const submitted = await submitDemandForCleanReview({
      requirementId: params.requirementId,
      transactionType: params.transactionType || "venta",
      propertyType: params.propertyType || "apartment",
      city: params.city || "Bogotá",
      generalZone: params.generalZone || params.city || "Bogotá",
      budgetMin: params.budgetMin ?? null,
      budgetMax: params.budgetMax ?? null,
      areaMin: params.areaMin ?? null,
      bedroomsMin: params.bedroomsMin ?? null,
      bathroomsMin: params.bathroomsMin ?? null,
      garagesMin: params.garagesMin ?? null,
      summary: params.summary,
      features: params.features || [],
      knownPersonNames: params.requesterName ? [params.requesterName] : [],
      privateExpediente: {
        requirementId: params.requirementId,
        userId: params.userId ?? null,
        requesterName: params.requesterName ?? null,
        requesterPhone: params.requesterPhone ?? null,
        origenTipo: params.origenTipo ?? "web_admin_unified",
        origenId: params.origenId ?? null,
        origenNombre: params.origenNombre ?? null,
        rawText: params.rawText ?? params.summary,
      },
      autoCleanContactsAndBrands: true,
    });

    if (submitted.status === "blocked_contaminated") {
      return {
        autoApproved: false,
        reason: submitted.findings.join("; ") || "blocked_contaminated",
        status: submitted.status,
        publicRef: submitted.publicRef,
      };
    }

    const approved = await approveCleanDemandVersion({
      requirementId: params.requirementId,
      approvedByName: "JanIA (Portero Automático)",
      autoCleanContactsAndBrands: true,
    });
    return {
      autoApproved: approved.status === "approved",
      status: approved.status,
      publicRef: approved.publicRef,
    };
  } catch (err: any) {
    return {
      autoApproved: false,
      reason: err?.message || "auto_approve_skipped",
    };
  }
}
