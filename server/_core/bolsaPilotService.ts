import crypto from "crypto";
import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { pendingSessions } from "../../drizzle/schema";
import { getDb } from "../db";
import { calculateCollaborativeSplit } from "./operationCommissionService";
import {
  getApprovedCleanOfferByPropertyId,
  listApprovedCleanDemands,
  registerOfferRevocationListener,
  reloadCleanListingsFromPersistence,
  VECY_PUBLIC_ONLY_CONTACT,
  type CleanOfferPublicView,
} from "./cleanListingPilotService";

export type EnrollmentStatus = "active" | "revoked";
export type VisitRequestStatus = "recibida_por_vecy" | "confirmada_por_vecy" | "visita_realizada" | "cancelada";
export type ContributionType = "difusion_comprobada" | "cliente_presentado" | "visita_realizada";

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
  enrollmentId: string;
  propertyId: number;
  publicRef: string;
  propertyTitle: string;
  shareToken: string;
  diffuserAgentId: number;
  clientName: string;
  clientPhone?: string;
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
  totalCommissionCollectedCop: number;
  bolsaPoolTenPercentCop: number;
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
    propertyId: number;
    publicRef: string;
    clientName: string;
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

  if (process.env.NODE_ENV === "test") return;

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

export async function reloadBolsaPilotStateFromPersistence(): Promise<void> {
  await reloadCleanListingsFromPersistence();
  ENROLLMENTS_BY_ID.clear();
  ENROLLMENTS_BY_TOKEN.clear();
  CONTRIBUTIONS.length = 0;
  INQUIRIES.length = 0;
  VISIT_REQUESTS.clear();
  DEMAND_PROPOSALS.length = 0;
  CLIENT_DEMAND_SUBMISSIONS.length = 0;
  SIMULATIONS.length = 0;

  const localData = readLocalBolsaPersist();
  if (localData) {
    hydrateBolsaFromSnapshot(localData);
    return;
  }

  try {
    const db = await getDb();
    if (!db) return;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, BOLSA_PILOT_DB_KEY))
      .limit(1);
    if (rows[0]?.sessionData) {
      hydrateBolsaFromSnapshot(rows[0].sessionData);
    }
  } catch {
    // ignore
  }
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
  const cleanOffer = getApprovedCleanOfferByPropertyId(params.propertyId);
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

  const cleanOffer = getApprovedCleanOfferByPropertyId(enrollment.propertyId);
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

  const cleanOffer = getApprovedCleanOfferByPropertyId(enrollment.propertyId);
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

export async function requestClientVisitByDiffuser(params: {
  enrollmentId: string;
  diffuserAgentId: number;
  clientName: string;
  clientPhone?: string;
  clientNeeds: string;
  preferredSchedules: string;
  contactMode?: "plataforma" | "llamada_vecy";
}): Promise<DiffuserVisitRequestRecord> {
  const enrollment = ENROLLMENTS_BY_ID.get(params.enrollmentId);
  if (!enrollment || Number(enrollment.agentId) !== Number(params.diffuserAgentId)) {
    throw new Error("No tienes una inscripción válida para solicitar visita en esta ficha.");
  }
  if (enrollment.status !== "active") {
    throw new Error("Tu enlace de difusión fue retirado; no se pueden radicar visitas.");
  }
  const cleanOffer = getApprovedCleanOfferByPropertyId(enrollment.propertyId);
  if (!cleanOffer || cleanOffer.status !== "approved") {
    throw new Error("La ficha ya no se encuentra vigente en la tienda limpia.");
  }

  const nowIso = new Date().toISOString();
  const visitRequestId = `VIS-${enrollment.propertyId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const visitRec: DiffuserVisitRequestRecord = {
    visitRequestId,
    enrollmentId: enrollment.enrollmentId,
    propertyId: enrollment.propertyId,
    publicRef: enrollment.publicRef,
    propertyTitle: enrollment.propertyTitle,
    shareToken: enrollment.shareToken,
    diffuserAgentId: params.diffuserAgentId,
    clientName: params.clientName.trim(),
    clientPhone: params.clientPhone?.trim() || undefined,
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
    notes: `Cliente presentado mediante solicitud ${visitRequestId}`,
    createdAt: nowIso,
  });

  await persistBolsaPilotState();
  return visitRec;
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
        propertyId: v.propertyId,
        publicRef: v.publicRef,
        clientName: v.clientName,
        clientNeeds: v.clientNeeds,
        preferredSchedules: v.preferredSchedules,
        status: v.status,
        confirmedSchedule: v.confirmedSchedule,
        adminPublicNote: v.adminPublicNote,
        // NUNCA expone adminInternalCounterparty, adminInternalMatchCode ni adminInternalAddress
        createdAt: v.createdAt,
      }));

    const latestSim = SIMULATIONS.find((s) => Number(s.propertyId) === Number(enr.propertyId));
    const mySim = latestSim?.participants.find((p) => p.enrollmentId === enr.enrollmentId);

    return {
      enrollmentId: enr.enrollmentId,
      propertyId: enr.propertyId,
      publicRef: enr.publicRef,
      propertyTitle: enr.propertyTitle,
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
  const demand = listApprovedCleanDemands().find((d) => Number(d.requirementId) === Number(params.requirementId));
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

  const simRecord: BolsaTenPercentSimulationRecord = {
    simulationId: `SIM-${params.propertyId}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    propertyId: params.propertyId,
    totalCommissionCollectedCop: split.totalCommissionCop,
    bolsaPoolTenPercentCop: poolCop,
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
