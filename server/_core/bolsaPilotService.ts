import crypto from "crypto";
import fs from "fs";
import path from "path";
import { pendingSessions } from "../../drizzle/schema";
import { getDb } from "../db";
import { calculateCollaborativeSplit } from "./operationCommissionService";
import {
  getApprovedCleanOfferByPropertyId,
  getCurrentPublicCleanDemand,
  getCurrentPublicCleanOffer,
  getCleanOfferInternalByPropertyId,
  readPilotSnapshot,
  registerOfferRevocationListener,
  reloadCleanListingsFromPersistence,
  VECY_PUBLIC_ONLY_CONTACT,
  type CleanOfferPublicView,
} from "./cleanListingPilotService";

export type EnrollmentStatus = "active" | "revoked";
export type VisitRequestStatus = "recibida_por_vecy" | "confirmada_por_vecy" | "visita_realizada" | "cancelada";
export type ContributionType = "difusion_comprobada" | "cliente_presentado" | "visita_realizada";
export type DocVerificationStatus = "verified" | "pending" | "failed";
export type InventoryOriginType = "propio_vecy" | "aliado";
export type OperationModalityType = "directa" | "colaborativa";

export interface DiffuserEnrollmentRecord {
  enrollmentId: string;
  propertyId: number;
  publicRef: string;
  propertyTitle: string;
  agentId: number;
  agentName: string;
  agentPlanCode: string;
  shareToken: string;
  sharePath: string;
  status: EnrollmentStatus;
  createdAt: string;
  revokedAt?: string;
}

export interface BolsaContributionEvent {
  contributionId: string;
  enrollmentId: string;
  propertyId: number;
  shareToken: string;
  agentId: number;
  type: ContributionType;
  dedupKey?: string;
  credited: boolean;
  notes?: string;
  createdAt: string;
}

export interface BolsaPublicInquiryRecord {
  inquiryId: string;
  propertyId: number;
  enrollmentId: string | null;
  diffuserAgentId: number | null;
  shareToken: string | null;
  sourceChannel: "ficha_compartida" | "llamada_vecy";
  prospectName: string;
  prospectPhone: string;
  prospectEmail?: string;
  prospectFingerprint: string;
  message: string;
  isDuplicateProspect: boolean;
  duplicateOfInquiryId?: string;
  attributionStatus: "credited" | "pending_admin_review" | "resolved_by_admin";
  attributedEnrollmentId?: string | null;
  reviewedBy?: string;
  createdAt: string;
}

export interface DiffuserVisitRequestRecord {
  visitRequestId: string;
  source: "vecy_agenda" | "bolsa_direct";
  agendaSolicitudId?: number;
  enrollmentId: string;
  propertyId: number;
  publicRef: string;
  propertyTitle: string;
  transactionType: string;
  inventoryOrigin: InventoryOriginType;
  operationModality: OperationModalityType;
  shareToken: string;
  diffuserAgentId: number;
  requesterUserId: number;
  requesterName: string;
  requesterRole: "Difusor de la Bolsa";
  requesterDocType?: string;
  requesterDocNumber?: string;
  requesterDocVerificationStatus: DocVerificationStatus;
  clientName: string;
  clientPhone?: string;
  clientDocType?: string;
  clientDocNumber?: string;
  clientDocVerificationStatus: DocVerificationStatus;
  clientNeeds: string;
  preferredSchedules: string;
  contactMode: "plataforma" | "llamada_vecy";
  status: VisitRequestStatus;
  confirmedSchedule?: string;
  adminPublicNote?: string;
  // Campos estrictamente reservados para Administración (nunca se devuelven al difusor)
  adminInternalCounterparty?: string;
  adminInternalMatchCode?: string;
  adminInternalAddress?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrivateDemandOfferProposal {
  proposalId: string;
  requirementId: number;
  demandPublicRef: string;
  proposerAgentId: number;
  proposerName: string;
  offeredPropertyId?: number;
  offeredPropertySummary: string;
  notes: string;
  status: "recibida_mesa_privada";
  internalMatchCode?: string;
  createdAt: string;
}

export interface DiffuserClientDemandSubmission {
  submissionId: string;
  diffuserAgentId: number;
  diffuserName: string;
  clientSummary: string;
  transactionType: string;
  propertyType: string;
  city: string;
  generalZone: string;
  budgetMaxCop: number;
  notes: string;
  mode: "solicitud_privada_intermediacion";
  status: "en_mesa_coincidencias";
  suggestedMatchCodes: string[];
  officialContact: string;
  createdAt: string;
}

export interface BolsaTenPercentSimulationRecord {
  simulationId: string;
  propertyId: number;
  inventoryOrigin: InventoryOriginType;
  operationModality: OperationModalityType;
  appliesToVecyOwnInventoryInBolsa: true;
  totalCommissionCollectedCop: number;
  bolsaPoolTenPercentCop: number;
  split40101040: {
    captacionPercent: 40;
    captacionCop: number;
    captacionBeneficiary: string;
    vecyPlatformPercent: 10;
    vecyPlatformCop: number;
    bolsaDifusoresPercent: 10;
    bolsaDifusoresCop: number;
    colocacionPercent: 40;
    colocacionCop: number;
  };
  totalAccreditedContributions: number;
  participants: Array<{
    agentId: number;
    agentName: string;
    enrollmentId: string;
    shareToken: string;
    difusionComprobadaCount: number;
    clientesPresentadosCount: number;
    visitasRealizadasCount: number;
    creditedInquiriesCount: number;
    simulatedShareCop: number;
  }>;
  simulationOnly: true;
  autoPayoutEnabled: false;
  pointsTablePendingCommercialApproval: true;
  doubleRecognitionPendingCommercialApproval: true;
  createdBy: string;
  createdAt: string;
}

export interface DiffuserParticipationView {
  enrollmentId: string;
  propertyId: number;
  publicRef: string;
  propertyTitle: string;
  approvedPhotos: string[];
  transactionType: string;
  inventoryOrigin: InventoryOriginType;
  shareToken: string;
  sharePath: string;
  status: EnrollmentStatus;
  metrics: {
    difusionComprobada: number;
    clientesPresentados: number;
    visitasRealizadas: number;
    consultasAcreditadas: number;
  };
  visitRequests: Array<{
    visitRequestId: string;
    source: "vecy_agenda" | "bolsa_direct";
    agendaSolicitudId?: number;
    propertyId: number;
    publicRef: string;
    propertyTitle: string;
    transactionType: string;
    inventoryOrigin: InventoryOriginType;
    operationModality: OperationModalityType;
    requesterRole: "Difusor de la Bolsa";
    requesterDocVerificationStatus: DocVerificationStatus;
    clientName: string;
    clientDocVerificationStatus: DocVerificationStatus;
    clientNeeds: string;
    preferredSchedules: string;
    status: VisitRequestStatus;
    confirmedSchedule?: string;
    adminPublicNote?: string;
    createdAt: string;
  }>;
  simulatedBolsaReferenceCop: number;
}

const BOLSA_PILOT_DB_KEY = "bolsa_pilot:state_v1";

const ENROLLMENTS_BY_ID = new Map<string, DiffuserEnrollmentRecord>();
const ENROLLMENTS_BY_TOKEN = new Map<string, string>();
const CONTRIBUTIONS: BolsaContributionEvent[] = [];
const INQUIRIES: BolsaPublicInquiryRecord[] = [];
const VISIT_REQUESTS = new Map<string, DiffuserVisitRequestRecord>();
const DEMAND_PROPOSALS: PrivateDemandOfferProposal[] = [];
const CLIENT_DEMAND_SUBMISSIONS: DiffuserClientDemandSubmission[] = [];
const SIMULATIONS: BolsaTenPercentSimulationRecord[] = [];

function getPersistFilePath(): string | null {
  const custom = String(process.env.VECY_PILOT_PERSIST_FILE || "").trim();
  return custom ? path.resolve(custom) : null;
}

function writeLocalBolsaPersist(snapshot: Record<string, any>): void {
  const p = getPersistFilePath();
  if (!p) return;
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  let prev: Record<string, any> = {};
  if (fs.existsSync(p)) {
    try {
      prev = JSON.parse(fs.readFileSync(p, "utf8")) || {};
    } catch {
      prev = {};
    }
  }
  fs.writeFileSync(p, JSON.stringify({ ...prev, bolsaPilot: snapshot }, null, 2), "utf8");
}

function readLocalBolsaPersist(): Record<string, any> | null {
  const p = getPersistFilePath();
  if (!p || !fs.existsSync(p)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    return raw?.bolsaPilot || null;
  } catch {
    return null;
  }
}

async function persistBolsaPilotState(): Promise<void> {
  const snapshot = {
    enrollments: Array.from(ENROLLMENTS_BY_ID.values()),
    contributions: [...CONTRIBUTIONS],
    inquiries: [...INQUIRIES],
    visitRequests: Array.from(VISIT_REQUESTS.values()),
    demandProposals: [...DEMAND_PROPOSALS],
    clientDemandSubmissions: [...CLIENT_DEMAND_SUBMISSIONS],
    simulations: [...SIMULATIONS],
    updatedAt: new Date().toISOString(),
  };

  writeLocalBolsaPersist(snapshot);

  if (process.env.NODE_ENV === "test" && process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST !== "true") return;

  try {
    const db = await getDb();
    if (!db) return;
    await db
      .insert(pendingSessions)
      .values({
        jid: BOLSA_PILOT_DB_KEY,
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
    // ignore non-fatal DB errors
  }
}

function hydrateBolsaFromSnapshot(data: any): void {
  if (!data || typeof data !== "object") return;
  for (const e of data.enrollments || []) {
    if (e?.enrollmentId && e?.shareToken) {
      ENROLLMENTS_BY_ID.set(e.enrollmentId, e);
      ENROLLMENTS_BY_TOKEN.set(e.shareToken, e.enrollmentId);
    }
  }
  for (const c of data.contributions || []) {
    if (c?.contributionId) CONTRIBUTIONS.push(c);
  }
  for (const inq of data.inquiries || []) {
    if (inq?.inquiryId) INQUIRIES.push(inq);
  }
  for (const vr of data.visitRequests || []) {
    if (vr?.visitRequestId) VISIT_REQUESTS.set(vr.visitRequestId, vr);
  }
  for (const dp of data.demandProposals || []) {
    if (dp?.proposalId) DEMAND_PROPOSALS.push(dp);
  }
  for (const cd of data.clientDemandSubmissions || []) {
    if (cd?.submissionId) CLIENT_DEMAND_SUBMISSIONS.push(cd);
  }
  for (const sim of data.simulations || []) {
    if (sim?.simulationId) SIMULATIONS.push(sim);
  }
}

export async function reloadBolsaPilotStateFromPersistence(requireDatabase = false): Promise<void> {
  const snapshot = await readPilotSnapshot(
    BOLSA_PILOT_DB_KEY,
    requireDatabase ? null : readLocalBolsaPersist(),
    requireDatabase,
  );
  await reloadCleanListingsFromPersistence(requireDatabase);
  ENROLLMENTS_BY_ID.clear();
  ENROLLMENTS_BY_TOKEN.clear();
  CONTRIBUTIONS.length = 0;
  INQUIRIES.length = 0;
  VISIT_REQUESTS.clear();
  DEMAND_PROPOSALS.length = 0;
  CLIENT_DEMAND_SUBMISSIONS.length = 0;
  SIMULATIONS.length = 0;

  hydrateBolsaFromSnapshot(snapshot);
}

export function normalizeProspectFingerprint(
  phone?: string | null,
  email?: string | null,
): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length >= 7) {
    return `tel:${digits.slice(-10)}`;
  }
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (cleanEmail) {
    return `mail:${cleanEmail}`;
  }
  return `anon:${crypto.randomBytes(4).toString("hex")}`;
}

export async function revokeEnrollmentsForProperty(propertyId: number): Promise<number> {
  let count = 0;
  const nowIso = new Date().toISOString();
  for (const enr of ENROLLMENTS_BY_ID.values()) {
    if (Number(enr.propertyId) === Number(propertyId) && enr.status === "active") {
      enr.status = "revoked";
      enr.revokedAt = nowIso;
      count++;
    }
  }
  if (count > 0) {
    await persistBolsaPilotState();
  }
  return count;
}

registerOfferRevocationListener((propertyId) => {
  void revokeEnrollmentsForProperty(propertyId);
});

export async function enrollDiffuserForOffer(params: {
  propertyId: number;
  agentId: number;
  agentName: string;
  agentPlanCode: string;
}): Promise<DiffuserEnrollmentRecord> {
  const cleanOffer = await getCurrentPublicCleanOffer(params.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved" || !cleanOffer.bolsaEnabled) {
    throw new Error(
      "Esta ficha no está aprobada como ficha limpia y habilitada para difusión en la Bolsa.",
    );
  }

  for (const existing of ENROLLMENTS_BY_ID.values()) {
    if (
      Number(existing.propertyId) === Number(params.propertyId) &&
      Number(existing.agentId) === Number(params.agentId) &&
      existing.status === "active"
    ) {
      return existing;
    }
  }

  const enrollmentId = `ENR-${params.propertyId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const shareToken = `vcb_${crypto.randomBytes(6).toString("hex")}`;
  const record: DiffuserEnrollmentRecord = {
    enrollmentId,
    propertyId: params.propertyId,
    publicRef: cleanOffer.publicRef,
    propertyTitle: cleanOffer.title,
    agentId: params.agentId,
    agentName: params.agentName,
    agentPlanCode: params.agentPlanCode || "free",
    shareToken,
    sharePath: `/bolsa/ficha/${shareToken}`,
    status: "active",
    createdAt: new Date().toISOString(),
  };

  ENROLLMENTS_BY_ID.set(enrollmentId, record);
  ENROLLMENTS_BY_TOKEN.set(shareToken, enrollmentId);
  await persistBolsaPilotState();
  return record;
}

export async function resolvePublicBolsaShareLink(params: {
  token: string;
  visitorKey?: string;
  recordViewContribution?: boolean;
}): Promise<{
  shareToken: string;
  offer: CleanOfferPublicView;
  contactChannel: string;
} | null> {
  const cleanToken = String(params.token || "").trim();
  const enrollmentId = ENROLLMENTS_BY_TOKEN.get(cleanToken);
  if (!enrollmentId) return null;

  const enrollment = ENROLLMENTS_BY_ID.get(enrollmentId);
  if (!enrollment || enrollment.status !== "active") {
    return null;
  }

  const cleanOffer = await getCurrentPublicCleanOffer(enrollment.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved" || !cleanOffer.bolsaEnabled) {
    return null;
  }

  if (params.recordViewContribution !== false) {
    const dedupKey = params.visitorKey
      ? `view:${enrollment.enrollmentId}:${params.visitorKey}`
      : undefined;
    const alreadyRecorded = dedupKey
      ? CONTRIBUTIONS.some((c) => c.dedupKey === dedupKey && c.type === "difusion_comprobada")
      : false;

    if (!alreadyRecorded) {
      CONTRIBUTIONS.push({
        contributionId: `CNT-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
        enrollmentId: enrollment.enrollmentId,
        propertyId: enrollment.propertyId,
        shareToken: enrollment.shareToken,
        agentId: enrollment.agentId,
        type: "difusion_comprobada",
        dedupKey,
        credited: true,
        notes: "Apertura validada desde ficha limpia compartida",
        createdAt: new Date().toISOString(),
      });
      await persistBolsaPilotState();
    }
  }

  return {
    shareToken: enrollment.shareToken,
    offer: cleanOffer,
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
  };
}

export async function submitPublicInquiryFromShareLink(params: {
  token: string;
  prospectName: string;
  prospectPhone: string;
  prospectEmail?: string;
  message: string;
}): Promise<{
  inquiryId: string;
  receivedByVecy: true;
  contactChannel: string;
  isDuplicateProspect: boolean;
}> {
  const cleanToken = String(params.token || "").trim();
  const enrollmentId = ENROLLMENTS_BY_TOKEN.get(cleanToken);
  const enrollment = enrollmentId ? ENROLLMENTS_BY_ID.get(enrollmentId) : undefined;
  if (!enrollment || enrollment.status !== "active") {
    throw new Error("ENLACE_REVOCADO: Este enlace fue retirado o expiró.");
  }

  const cleanOffer = await getCurrentPublicCleanOffer(enrollment.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved") {
    throw new Error("ENLACE_REVOCADO: La ficha fue retirada o está en revisión.");
  }

  const fingerprint = normalizeProspectFingerprint(params.prospectPhone, params.prospectEmail);
  const existingSameProspect = INQUIRIES.find(
    (inq) =>
      Number(inq.propertyId) === Number(enrollment.propertyId) &&
      inq.prospectFingerprint === fingerprint,
  );

  const isDuplicateProspect = Boolean(existingSameProspect);
  const inquiryRecord: BolsaPublicInquiryRecord = {
    inquiryId: `INQ-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    propertyId: enrollment.propertyId,
    enrollmentId: enrollment.enrollmentId,
    diffuserAgentId: enrollment.agentId,
    shareToken: enrollment.shareToken,
    sourceChannel: "ficha_compartida",
    prospectName: params.prospectName.trim(),
    prospectPhone: params.prospectPhone.trim(),
    prospectEmail: params.prospectEmail?.trim() || undefined,
    prospectFingerprint: fingerprint,
    message: params.message.trim(),
    isDuplicateProspect,
    duplicateOfInquiryId: existingSameProspect?.inquiryId,
    attributionStatus: isDuplicateProspect ? "pending_admin_review" : "credited",
    attributedEnrollmentId: isDuplicateProspect
      ? existingSameProspect?.attributedEnrollmentId ?? existingSameProspect?.enrollmentId ?? null
      : enrollment.enrollmentId,
    createdAt: new Date().toISOString(),
  };

  INQUIRIES.push(inquiryRecord);
  await persistBolsaPilotState();

  return {
    inquiryId: inquiryRecord.inquiryId,
    receivedByVecy: true,
    contactChannel: VECY_PUBLIC_ONLY_CONTACT,
    isDuplicateProspect,
  };
}

export async function registerCallInquiryForAdmin(params: {
  propertyId: number;
  prospectName: string;
  prospectPhone: string;
  prospectEmail?: string;
  message: string;
  optionalShareToken?: string;
}): Promise<BolsaPublicInquiryRecord> {
  const fingerprint = normalizeProspectFingerprint(params.prospectPhone, params.prospectEmail);
  const existingSameProspect = INQUIRIES.find(
    (inq) =>
      Number(inq.propertyId) === Number(params.propertyId) &&
      inq.prospectFingerprint === fingerprint,
  );

  const optEnrId = params.optionalShareToken
    ? ENROLLMENTS_BY_TOKEN.get(params.optionalShareToken)
    : undefined;
  const optEnr = optEnrId ? ENROLLMENTS_BY_ID.get(optEnrId) : undefined;
  const isDuplicateProspect = Boolean(existingSameProspect);

  const rec: BolsaPublicInquiryRecord = {
    inquiryId: `INQ-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    propertyId: params.propertyId,
    enrollmentId: optEnr?.enrollmentId || null,
    diffuserAgentId: optEnr?.agentId || null,
    shareToken: optEnr?.shareToken || null,
    sourceChannel: "llamada_vecy",
    prospectName: params.prospectName.trim(),
    prospectPhone: params.prospectPhone.trim(),
    prospectEmail: params.prospectEmail?.trim() || undefined,
    prospectFingerprint: fingerprint,
    message: params.message.trim(),
    isDuplicateProspect,
    duplicateOfInquiryId: existingSameProspect?.inquiryId,
    attributionStatus: isDuplicateProspect ? "pending_admin_review" : "credited",
    attributedEnrollmentId: existingSameProspect?.attributedEnrollmentId ?? optEnr?.enrollmentId ?? null,
    createdAt: new Date().toISOString(),
  };

  INQUIRIES.push(rec);
  await persistBolsaPilotState();
  return rec;
}

export async function adminResolveDuplicateAttribution(params: {
  inquiryId: string;
  winningEnrollmentId: string | null;
  reviewedByName: string;
}): Promise<BolsaPublicInquiryRecord> {
  const target = INQUIRIES.find((i) => i.inquiryId === params.inquiryId);
  if (!target) {
    throw new Error(`Consulta no encontrada: ${params.inquiryId}`);
  }
  target.attributionStatus = "resolved_by_admin";
  target.attributedEnrollmentId = params.winningEnrollmentId;
  target.reviewedBy = params.reviewedByName;
  await persistBolsaPilotState();
  return target;
}

function isRepetitiveOrSequentialDigits(cleanDigits: string): boolean {
  if (cleanDigits.length < 5) return true;
  if (/^(\d)\1+$/.test(cleanDigits)) return true;
  const asc = "01234567890123456789";
  const desc = "98765432109876543210";
  if (cleanDigits.length >= 6 && (asc.includes(cleanDigits) || desc.includes(cleanDigits))) {
    return true;
  }
  return false;
}

export function evaluateAgendaDocumentVerification(params: {
  docType?: string | null;
  docNumber?: string | null;
  fullName?: string | null;
  deferVerification?: boolean;
  hasVerifiedIdentity?: boolean;
}): {
  verified: boolean;
  status: DocVerificationStatus;
  reason?: string;
} {
  if (params.deferVerification) {
    return {
      verified: false,
      status: "pending",
      reason: "Verificación documental pendiente de completar en VECY Agenda.",
    };
  }

  const rawDoc = String(params.docNumber || "").trim();
  if (!rawDoc) {
    return {
      verified: false,
      status: "pending",
      reason: "Falta número de documento para validar identidad en Agenda.",
    };
  }

  const validDocument = params.hasVerifiedIdentity
    ? { verified: true, status: "verified" as const }
    : { verified: false, status: "pending" as const, reason: "Formato válido. Pendiente de cotejo de identidad." };
  const docTypeLower = String(params.docType || "Cédula de ciudadanía").toLowerCase();
  const cleanDigits = rawDoc.replace(/\D/g, "");
  const cleanAlnum = rawDoc.replace(/[^0-9a-zA-Z]/g, "");

  if (docTypeLower.includes("pasaporte") || docTypeLower === "pa") {
    if (cleanAlnum.length < 5 || cleanAlnum.length > 16 || /^(\w)\1+$/.test(cleanAlnum)) {
      return {
        verified: false,
        status: "failed",
        reason: "Número de pasaporte inválido para verificación documental.",
      };
    }
    return validDocument;
  }

  if (docTypeLower.includes("extranjer") || docTypeLower === "ce" || docTypeLower === "cx") {
    if (cleanDigits.length < 4 || cleanDigits.length > 7 || isRepetitiveOrSequentialDigits(cleanDigits)) {
      return {
        verified: false,
        status: "failed",
        reason: "Número de cédula de extranjería inválido para Colombia (4 a 7 dígitos).",
      };
    }
    return validDocument;
  }

  if (docTypeLower.includes("nit") || docTypeLower.includes("rut")) {
    const base = rawDoc.includes("-") ? rawDoc.split("-")[0].replace(/\D/g, "") : cleanDigits;
    if (base.length < 8 || base.length > 10 || isRepetitiveOrSequentialDigits(base)) {
      return {
        verified: false,
        status: "failed",
        reason: "NIT / RUT inválido para verificación documental.",
      };
    }
    return validDocument;
  }

  // Cédula de ciudadanía por defecto
  if (
    cleanDigits.length < 6 ||
    cleanDigits.length > 10 ||
    cleanDigits.length === 9 ||
    (cleanDigits.length === 10 && !cleanDigits.startsWith("1")) ||
    isRepetitiveOrSequentialDigits(cleanDigits)
  ) {
    return {
      verified: false,
      status: "failed",
      reason: "Número de Cédula de Ciudadanía inválido para verificación documental.",
    };
  }

  return validDocument;
}

export function getBolsaEnrollmentForAgent(params: {
  agentId: number;
  propertyId?: number;
  enrollmentId?: string;
}): DiffuserEnrollmentRecord | null {
  if (params.enrollmentId) {
    const rec = ENROLLMENTS_BY_ID.get(params.enrollmentId);
    if (!rec) return null;
    if (Number(rec.agentId) !== Number(params.agentId)) return null;
    if (params.propertyId && Number(rec.propertyId) !== Number(params.propertyId)) return null;
    if (rec.status !== "active") return null;
    return rec;
  }

  if (params.propertyId) {
    for (const rec of ENROLLMENTS_BY_ID.values()) {
      if (
        Number(rec.agentId) === Number(params.agentId) &&
        Number(rec.propertyId) === Number(params.propertyId) &&
        rec.status === "active"
      ) {
        return rec;
      }
    }
  }
  return null;
}

export async function resolveOrCreateBolsaAgendaContext(params: {
  userId: number;
  userName: string;
  userEmail?: string | null;
  userPlanCode: string;
  propertyId: number;
  enrollmentId?: string;
}): Promise<{
  assignedRole: "Difusor de la Bolsa";
  enrollmentId: string;
  propertyId: number;
  publicRef: string;
  propertyTitle: string;
  transactionType: string;
  inventoryOrigin: InventoryOriginType;
  operationModality: OperationModalityType;
  requesterName: string;
  requesterEmail: string | null;
}> {
  const cleanOffer = await getCurrentPublicCleanOffer(params.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved" || !cleanOffer.bolsaEnabled) {
    const err = new Error("INMUEBLE_NO_HABILITADO: La ficha no está aprobada para difusión en la Bolsa.");
    throw err;
  }

  let enrollment: DiffuserEnrollmentRecord | null = null;
  if (params.enrollmentId) {
    const raw = ENROLLMENTS_BY_ID.get(params.enrollmentId);
    if (!raw || Number(raw.agentId) !== Number(params.userId) || Number(raw.propertyId) !== Number(params.propertyId)) {
      throw new Error("ENROLLMENT_FORBIDDEN: No cuentas con una inscripción de difusor autorizada para este enlace.");
    }
    if (raw.status !== "active") {
      throw new Error("ENROLLMENT_FORBIDDEN: Esta participación de difusión fue retirada.");
    }
    enrollment = raw;
  } else {
    enrollment = getBolsaEnrollmentForAgent({
      agentId: params.userId,
      propertyId: params.propertyId,
    });
    if (!enrollment) {
      enrollment = await enrollDiffuserForOffer({
        propertyId: params.propertyId,
        agentId: params.userId,
        agentName: params.userName,
        agentPlanCode: params.userPlanCode || "free",
      });
    }
  }

  return {
    assignedRole: "Difusor de la Bolsa",
    enrollmentId: enrollment.enrollmentId,
    propertyId: cleanOffer.propertyId,
    publicRef: cleanOffer.publicRef,
    propertyTitle: cleanOffer.title,
    transactionType: cleanOffer.transactionType,
    inventoryOrigin: cleanOffer.inventoryOrigin || "aliado",
    operationModality: "colaborativa",
    requesterName: params.userName,
    requesterEmail: params.userEmail ?? null,
  };
}

let NEXT_MEMORY_AGENDA_SOLICITUD_ID = 900001;

export function allocateLocalAgendaSolicitudId(): number {
  NEXT_MEMORY_AGENDA_SOLICITUD_ID += 1;
  return NEXT_MEMORY_AGENDA_SOLICITUD_ID;
}

export async function requestClientVisitByDiffuser(params: {
  enrollmentId: string;
  diffuserAgentId: number;
  clientName: string;
  clientPhone?: string;
  clientNeeds: string;
  preferredSchedules: string;
  contactMode?: "plataforma" | "llamada_vecy";
  source?: "vecy_agenda" | "bolsa_direct";
  agendaSolicitudId?: number;
  requesterName?: string;
  requesterDocType?: string;
  requesterDocNumber?: string;
  requesterDocVerificationStatus?: DocVerificationStatus;
  clientDocType?: string;
  clientDocNumber?: string;
  clientDocVerificationStatus?: DocVerificationStatus;
  deferRequesterVerification?: boolean;
  deferClientVerification?: boolean;
  transactionType?: string;
  inventoryOrigin?: InventoryOriginType;
  operationModality?: OperationModalityType;
}): Promise<DiffuserVisitRequestRecord> {
  const enrollment = ENROLLMENTS_BY_ID.get(params.enrollmentId);
  if (!enrollment || Number(enrollment.agentId) !== Number(params.diffuserAgentId)) {
    throw new Error("No tienes una inscripción válida para solicitar visita en esta ficha.");
  }
  if (enrollment.status !== "active") {
    throw new Error("Tu enlace de difusión fue retirado; no se pueden radicar visitas.");
  }
  const cleanOffer = await getCurrentPublicCleanOffer(enrollment.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved") {
    throw new Error("La ficha ya no se encuentra vigente en la tienda limpia.");
  }

  // Idempotencia: evitar citas duplicadas para un mismo agendaSolicitudId
  if (params.agendaSolicitudId) {
    for (const existing of VISIT_REQUESTS.values()) {
      if (existing.agendaSolicitudId === params.agendaSolicitudId) {
        return existing;
      }
    }
  }

  const reqDocEval = params.requesterDocVerificationStatus
    ? { status: params.requesterDocVerificationStatus }
    : evaluateAgendaDocumentVerification({
        docType: params.requesterDocType,
        docNumber: params.requesterDocNumber,
        fullName: params.requesterName || enrollment.agentName,
        deferVerification: params.deferRequesterVerification,
      });

  const cliDocEval = params.clientDocVerificationStatus
    ? { status: params.clientDocVerificationStatus }
    : evaluateAgendaDocumentVerification({
        docType: params.clientDocType,
        docNumber: params.clientDocNumber,
        fullName: params.clientName,
        deferVerification: params.deferClientVerification,
      });

  const nowIso = new Date().toISOString();
  const visitRequestId = `VIS-${enrollment.propertyId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const agendaId = params.agendaSolicitudId ?? allocateLocalAgendaSolicitudId();

  const visitRec: DiffuserVisitRequestRecord = {
    visitRequestId,
    source: params.source || "vecy_agenda",
    agendaSolicitudId: agendaId,
    enrollmentId: enrollment.enrollmentId,
    propertyId: enrollment.propertyId,
    publicRef: enrollment.publicRef,
    propertyTitle: enrollment.propertyTitle,
    transactionType: params.transactionType || cleanOffer.transactionType,
    inventoryOrigin: params.inventoryOrigin || cleanOffer.inventoryOrigin || "aliado",
    operationModality: params.operationModality || "colaborativa",
    shareToken: enrollment.shareToken,
    diffuserAgentId: params.diffuserAgentId,
    requesterUserId: params.diffuserAgentId,
    requesterName: (params.requesterName || enrollment.agentName).trim(),
    requesterRole: "Difusor de la Bolsa",
    requesterDocType: params.requesterDocType?.trim() || undefined,
    requesterDocNumber: params.requesterDocNumber?.trim() || undefined,
    requesterDocVerificationStatus: reqDocEval.status,
    clientName: params.clientName.trim(),
    clientPhone: params.clientPhone?.trim() || undefined,
    clientDocType: params.clientDocType?.trim() || undefined,
    clientDocNumber: params.clientDocNumber?.trim() || undefined,
    clientDocVerificationStatus: cliDocEval.status,
    clientNeeds: params.clientNeeds.trim(),
    preferredSchedules: params.preferredSchedules.trim(),
    contactMode: params.contactMode || "plataforma",
    status: "recibida_por_vecy",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  VISIT_REQUESTS.set(visitRequestId, visitRec);
  CONTRIBUTIONS.push({
    contributionId: `CNT-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    enrollmentId: enrollment.enrollmentId,
    propertyId: enrollment.propertyId,
    shareToken: enrollment.shareToken,
    agentId: enrollment.agentId,
    type: "cliente_presentado",
    dedupKey: `client:${visitRequestId}`,
    credited: true,
    notes: `Cliente presentado mediante ${visitRec.source === "vecy_agenda" ? "VECY Agenda" : "Bolsa"} (${visitRequestId})`,
    createdAt: nowIso,
  });

  await persistBolsaPilotState();
  return visitRec;
}

export async function completeVisitDocumentVerification(params: {
  visitRequestId: string;
  actorUserId: number;
  actorRole: string;
  confirmReview?: boolean;
  requesterDocType?: string;
  requesterDocNumber?: string;
  clientDocType?: string;
  clientDocNumber?: string;
}): Promise<DiffuserVisitRequestRecord> {
  const current = VISIT_REQUESTS.get(params.visitRequestId);
  if (!current) {
    throw new Error(`Solicitud de visita no encontrada: ${params.visitRequestId}`);
  }
  const isAdmin = String(params.actorRole || "").toLowerCase() === "admin";
  if (!isAdmin && (params.confirmReview || Number(current.diffuserAgentId) !== Number(params.actorUserId))) {
    throw new Error("FORBIDDEN_DOC_UPDATE: No tienes permiso para actualizar los documentos de esta solicitud.");
  }

  if (params.confirmReview) {
    const requester = evaluateAgendaDocumentVerification({
      docType: current.requesterDocType, docNumber: current.requesterDocNumber, hasVerifiedIdentity: true,
    });
    const client = evaluateAgendaDocumentVerification({
      docType: current.clientDocType, docNumber: current.clientDocNumber, hasVerifiedIdentity: true,
    });
    if (!requester.verified || !client.verified) {
      throw new Error("Se requieren los dos documentos con formato válido para registrar el cotejo.");
    }
    current.requesterDocVerificationStatus = requester.status;
    current.clientDocVerificationStatus = client.status;
  } else if (params.requesterDocNumber !== undefined) {
    current.requesterDocType = params.requesterDocType || current.requesterDocType || "Cédula de ciudadanía";
    current.requesterDocNumber = params.requesterDocNumber.trim();
    const res = evaluateAgendaDocumentVerification({
      docType: current.requesterDocType,
      docNumber: current.requesterDocNumber,
      fullName: current.requesterName,
    });
    current.requesterDocVerificationStatus = res.status;
  }

  if (!params.confirmReview && params.clientDocNumber !== undefined) {
    current.clientDocType = params.clientDocType || current.clientDocType || "Cédula de ciudadanía";
    current.clientDocNumber = params.clientDocNumber.trim();
    const res = evaluateAgendaDocumentVerification({
      docType: current.clientDocType,
      docNumber: current.clientDocNumber,
      fullName: current.clientName,
    });
    current.clientDocVerificationStatus = res.status;
  }

  current.updatedAt = new Date().toISOString();
  await persistBolsaPilotState();
  return current;
}

export async function adminConfirmVisitRequest(params: {
  visitRequestId: string;
  confirmedSchedule: string;
  adminPublicNote?: string;
  adminInternalCounterparty?: string;
  adminInternalMatchCode?: string;
  adminInternalAddress?: string;
}): Promise<DiffuserVisitRequestRecord> {
  const current = VISIT_REQUESTS.get(params.visitRequestId);
  if (!current) {
    throw new Error(`Solicitud de visita no encontrada: ${params.visitRequestId}`);
  }

  const missingParts: string[] = [];
  if (current.requesterDocVerificationStatus !== "verified") {
    missingParts.push(`solicitante (${current.requesterDocVerificationStatus})`);
  }
  if (current.clientDocVerificationStatus !== "verified") {
    missingParts.push(`cliente presentado (${current.clientDocVerificationStatus})`);
  }
  if (missingParts.length > 0) {
    throw new Error(
      `DOC_VERIFICATION_REQUIRED: No se puede confirmar la cita hasta completar la verificación documental de ${missingParts.join(" y ")}.`,
    );
  }

  current.status = "confirmada_por_vecy";
  current.confirmedSchedule = params.confirmedSchedule.trim();
  current.adminPublicNote = params.adminPublicNote?.trim() || undefined;
  current.adminInternalCounterparty = params.adminInternalCounterparty?.trim() || undefined;
  current.adminInternalMatchCode = params.adminInternalMatchCode?.trim() || undefined;
  current.adminInternalAddress = params.adminInternalAddress?.trim() || undefined;
  current.updatedAt = new Date().toISOString();

  await persistBolsaPilotState();
  return current;
}

export async function adminMarkVisitCompleted(params: {
  visitRequestId: string;
  completionNotes?: string;
}): Promise<DiffuserVisitRequestRecord> {
  const current = VISIT_REQUESTS.get(params.visitRequestId);
  if (!current) {
    throw new Error(`Solicitud de visita no encontrada: ${params.visitRequestId}`);
  }
  const nowIso = new Date().toISOString();
  current.status = "visita_realizada";
  current.adminPublicNote = params.completionNotes?.trim() || current.adminPublicNote;
  current.updatedAt = nowIso;

  const alreadyCounted = CONTRIBUTIONS.some(
    (c) => c.type === "visita_realizada" && c.dedupKey === `visit_done:${current.visitRequestId}`,
  );
  if (!alreadyCounted) {
    CONTRIBUTIONS.push({
      contributionId: `CNT-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
      enrollmentId: current.enrollmentId,
      propertyId: current.propertyId,
      shareToken: current.shareToken,
      agentId: current.diffuserAgentId,
      type: "visita_realizada",
      dedupKey: `visit_done:${current.visitRequestId}`,
      credited: true,
      notes: "Visita confirmada y efectivamente realizada",
      createdAt: nowIso,
    });
  }

  await persistBolsaPilotState();
  return current;
}

export function getDiffuserParticipations(agentId: number): DiffuserParticipationView[] {
  const myEnrollments = Array.from(ENROLLMENTS_BY_ID.values()).filter(
    (e) => Number(e.agentId) === Number(agentId),
  );

  return myEnrollments.map((enr) => {
    const enrContributions = CONTRIBUTIONS.filter((c) => c.enrollmentId === enr.enrollmentId && c.credited);
    const difusionComprobada = enrContributions.filter((c) => c.type === "difusion_comprobada").length;
    const clientesPresentados = enrContributions.filter((c) => c.type === "cliente_presentado").length;
    const visitasRealizadas = enrContributions.filter((c) => c.type === "visita_realizada").length;

    const consultasAcreditadas = INQUIRIES.filter(
      (inq) =>
        inq.attributedEnrollmentId === enr.enrollmentId &&
        !inq.isDuplicateProspect,
    ).length;

    const myVisits = Array.from(VISIT_REQUESTS.values())
      .filter((v) => v.enrollmentId === enr.enrollmentId)
      .map((v) => ({
        visitRequestId: v.visitRequestId,
        source: v.source || "vecy_agenda",
        agendaSolicitudId: v.agendaSolicitudId,
        propertyId: v.propertyId,
        publicRef: v.publicRef,
        propertyTitle: v.propertyTitle,
        transactionType: v.transactionType || "venta",
        inventoryOrigin: v.inventoryOrigin || "aliado",
        operationModality: v.operationModality || "colaborativa",
        requesterRole: v.requesterRole || ("Difusor de la Bolsa" as const),
        requesterDocVerificationStatus: v.requesterDocVerificationStatus || "pending",
        clientName: v.clientName,
        clientDocVerificationStatus: v.clientDocVerificationStatus || "pending",
        clientNeeds: v.clientNeeds,
        preferredSchedules: v.preferredSchedules,
        status: v.status,
        confirmedSchedule: v.confirmedSchedule,
        adminPublicNote: v.adminPublicNote,
        // NUNCA expone números de documento, adminInternalCounterparty, adminInternalMatchCode ni adminInternalAddress
        createdAt: v.createdAt,
      }));

    const latestSim = SIMULATIONS.find((s) => Number(s.propertyId) === Number(enr.propertyId));
    const mySim = latestSim?.participants.find((p) => p.enrollmentId === enr.enrollmentId);
    const offerView = getApprovedCleanOfferByPropertyId(enr.propertyId);

    return {
      enrollmentId: enr.enrollmentId,
      propertyId: enr.propertyId,
      publicRef: enr.publicRef,
      propertyTitle: enr.propertyTitle,
      approvedPhotos: [...(offerView?.approvedPhotos || [])],
      transactionType: offerView?.transactionType || "venta",
      inventoryOrigin: offerView?.inventoryOrigin || "aliado",
      shareToken: enr.shareToken,
      sharePath: enr.sharePath,
      status: enr.status,
      metrics: {
        difusionComprobada,
        clientesPresentados,
        visitasRealizadas,
        consultasAcreditadas,
      },
      visitRequests: myVisits,
      simulatedBolsaReferenceCop: mySim?.simulatedShareCop ?? 0,
    };
  });
}

export async function submitPrivateOfferProposalForDemand(params: {
  requirementId: number;
  proposerAgentId: number;
  proposerName: string;
  offeredPropertyId?: number;
  offeredPropertySummary: string;
  notes: string;
  internalMatchCode?: string;
}): Promise<{
  proposalId: string;
  demandPublicRef: string;
  status: "recibida_mesa_privada";
  officialContact: string;
  matchCode?: string;
}> {
  const demand = await getCurrentPublicCleanDemand(params.requirementId);
  if (!demand) {
    throw new Error("Esta demanda no está habilitada en el tablero público limpio.");
  }

  const rec: PrivateDemandOfferProposal = {
    proposalId: `PRP-${params.requirementId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    requirementId: params.requirementId,
    demandPublicRef: demand.publicRef,
    proposerAgentId: params.proposerAgentId,
    proposerName: params.proposerName,
    offeredPropertyId: params.offeredPropertyId,
    offeredPropertySummary: params.offeredPropertySummary.trim(),
    notes: params.notes.trim(),
    status: "recibida_mesa_privada",
    internalMatchCode: params.internalMatchCode,
    createdAt: new Date().toISOString(),
  };

  DEMAND_PROPOSALS.push(rec);
  await persistBolsaPilotState();

  return {
    proposalId: rec.proposalId,
    demandPublicRef: demand.publicRef,
    status: "recibida_mesa_privada",
    officialContact: VECY_PUBLIC_ONLY_CONTACT,
    matchCode: params.internalMatchCode,
  };
}

export async function submitDiffuserPrivateClientDemand(params: {
  diffuserAgentId: number;
  diffuserName: string;
  clientSummary: string;
  transactionType: string;
  propertyType: string;
  city: string;
  generalZone: string;
  budgetMaxCop: number;
  notes: string;
  suggestedMatchCodes?: string[];
}): Promise<DiffuserClientDemandSubmission> {
  const rec: DiffuserClientDemandSubmission = {
    submissionId: `INT-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    diffuserAgentId: params.diffuserAgentId,
    diffuserName: params.diffuserName,
    clientSummary: params.clientSummary.trim(),
    transactionType: params.transactionType,
    propertyType: params.propertyType,
    city: params.city,
    generalZone: params.generalZone,
    budgetMaxCop: Math.max(0, Math.round(Number(params.budgetMaxCop || 0))),
    notes: params.notes.trim(),
    mode: "solicitud_privada_intermediacion",
    status: "en_mesa_coincidencias",
    suggestedMatchCodes: (params.suggestedMatchCodes || []).filter((c) => /^#M\d+$/i.test(c)),
    officialContact: VECY_PUBLIC_ONLY_CONTACT,
    createdAt: new Date().toISOString(),
  };

  CLIENT_DEMAND_SUBMISSIONS.push(rec);
  await persistBolsaPilotState();
  return rec;
}

export async function simulateBolsaTenPercentSettlement(params: {
  propertyId: number;
  totalCommissionCollectedCop: number;
  createdByName: string;
}): Promise<BolsaTenPercentSimulationRecord> {
  const split = calculateCollaborativeSplit(params.totalCommissionCollectedCop);
  const poolCop = split.bolsaDifusoresCop; // Exactamente 10 % de la comisión efectivamente cobrada

  const propEnrollments = Array.from(ENROLLMENTS_BY_ID.values()).filter(
    (e) => Number(e.propertyId) === Number(params.propertyId),
  );

  const scoredParticipants = propEnrollments.map((enr) => {
    const enrContribs = CONTRIBUTIONS.filter(
      (c) => c.enrollmentId === enr.enrollmentId && c.credited,
    );
    const difCount = enrContribs.filter((c) => c.type === "difusion_comprobada").length;
    const cliCount = enrContribs.filter((c) => c.type === "cliente_presentado").length;
    const visCount = enrContribs.filter((c) => c.type === "visita_realizada").length;

    // Solo cuentan consultas NO duplicadas (o resueltas explícitamente a favor de este enrollmentId)
    const uniqueInqCount = INQUIRIES.filter(
      (inq) =>
        Number(inq.propertyId) === Number(params.propertyId) &&
        inq.attributedEnrollmentId === enr.enrollmentId &&
        (!inq.isDuplicateProspect || inq.attributionStatus === "resolved_by_admin"),
    ).length;

    // Ponderación referencial en simulación (pendiente aprobación comercial de tabla de puntos)
    const weight = difCount + uniqueInqCount * 2 + cliCount * 3 + visCount * 5;
    return {
      enr,
      difCount,
      cliCount,
      visCount,
      uniqueInqCount,
      weight,
    };
  });

  const totalWeight = scoredParticipants.reduce((acc, p) => acc + p.weight, 0);
  let remainingPool = poolCop;

  const participants = scoredParticipants.map((p, idx) => {
    let shareCop = 0;
    if (totalWeight > 0 && p.weight > 0) {
      if (idx === scoredParticipants.length - 1) {
        shareCop = Math.max(0, remainingPool);
      } else {
        shareCop = Math.round((poolCop * p.weight) / totalWeight);
        remainingPool = Math.max(0, remainingPool - shareCop);
      }
    }
    return {
      agentId: p.enr.agentId,
      agentName: p.enr.agentName,
      enrollmentId: p.enr.enrollmentId,
      shareToken: p.enr.shareToken,
      difusionComprobadaCount: p.difCount,
      clientesPresentadosCount: p.cliCount,
      visitasRealizadasCount: p.visCount,
      creditedInquiriesCount: p.uniqueInqCount,
      simulatedShareCop: shareCop,
    };
  });

  const cleanRec = getCleanOfferInternalByPropertyId(params.propertyId);
  const inventoryOrigin: InventoryOriginType = cleanRec?.inventoryOrigin || "aliado";

  const simRecord: BolsaTenPercentSimulationRecord = {
    simulationId: `SIM-${params.propertyId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    propertyId: params.propertyId,
    inventoryOrigin,
    operationModality: "colaborativa",
    appliesToVecyOwnInventoryInBolsa: true,
    totalCommissionCollectedCop: split.totalCommissionCop,
    bolsaPoolTenPercentCop: poolCop,
    split40101040: {
      captacionPercent: 40,
      captacionCop: split.captacionCop,
      captacionBeneficiary: inventoryOrigin === "propio_vecy" ? "VECY (inventario propio)" : "Punta captadora",
      vecyPlatformPercent: 10,
      vecyPlatformCop: split.vecyCop,
      bolsaDifusoresPercent: 10,
      bolsaDifusoresCop: split.bolsaDifusoresCop,
      colocacionPercent: 40,
      colocacionCop: split.colocacionCop,
    },
    totalAccreditedContributions: scoredParticipants.reduce(
      (acc, p) => acc + p.difCount + p.cliCount + p.visCount + p.uniqueInqCount,
      0,
    ),
    participants,
    simulationOnly: true,
    autoPayoutEnabled: false,
    pointsTablePendingCommercialApproval: true,
    doubleRecognitionPendingCommercialApproval: true,
    createdBy: params.createdByName,
    createdAt: new Date().toISOString(),
  };

  SIMULATIONS.unshift(simRecord);
  await persistBolsaPilotState();
  return simRecord;
}

export function getAdminBolsaDeskSnapshot() {
  return {
    enrollments: Array.from(ENROLLMENTS_BY_ID.values()),
    contributions: [...CONTRIBUTIONS],
    inquiries: [...INQUIRIES],
    visitRequests: Array.from(VISIT_REQUESTS.values()),
    demandProposals: [...DEMAND_PROPOSALS],
    clientDemandSubmissions: [...CLIENT_DEMAND_SUBMISSIONS],
    simulations: [...SIMULATIONS],
  };
}

export function resetBolsaPilotServiceForTests(): void {
  ENROLLMENTS_BY_ID.clear();
  ENROLLMENTS_BY_TOKEN.clear();
  CONTRIBUTIONS.length = 0;
  INQUIRIES.length = 0;
  VISIT_REQUESTS.clear();
  DEMAND_PROPOSALS.length = 0;
  CLIENT_DEMAND_SUBMISSIONS.length = 0;
  SIMULATIONS.length = 0;
}
