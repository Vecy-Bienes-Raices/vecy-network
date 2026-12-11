import crypto from "crypto";
import { eq, like } from "drizzle-orm";
import { pendingSessions } from "../../drizzle/schema";
import { getDb } from "../db";

export const COLLABORATIVE_SALE_REFERENCE_PCT = 3;
export const DEFAULT_RENTAL_COMMISSION_CANONS = 1;

export const COLLABORATIVE_COMMISSION_SPLIT = {
  captacionPct: 40,
  vecyPct: 10,
  bolsaDifusoresPct: 10,
  colocacionPct: 40,
} as const;

export type OperationType = "venta" | "arriendo";

export type CommissionSupportType =
  | "contrato_corretaje"
  | "mandato_escrito"
  | "correo_aceptacion"
  | "acuerdo_whatsapp_verificado"
  | "sin_soporte";

export interface CommissionSupportEvidence {
  type: CommissionSupportType;
  reference?: string;
  documentUrl?: string;
  notes?: string;
}

export interface RentalCommissionExceptionInput {
  requestedCanons: number;
  justification: string;
  approvedByAdmin?: boolean;
  approvedByName?: string;
  approvedAt?: string;
  ownerAcceptedByEmail?: boolean;
  ownerEmail?: string;
  ownerAcceptedAt?: string;
  ownerEmailEvidenceRef?: string;
}

export interface DiffusionContributionRecord {
  id: string;
  propertyId: number;
  agentId: number;
  agentName?: string;
  referralToken: string;
  channel?: string;
  clicks: number;
  recordedAt: string;
  authorizedForDiffusion: boolean;
}

export interface CollaborativeSplitBreakdown {
  totalCommissionCop: number;
  captacionPct: 40;
  captacionCop: number;
  vecyPct: 10;
  vecyCop: number;
  bolsaDifusoresPct: 10;
  bolsaDifusoresCop: number;
  colocacionPct: 40;
  colocacionCop: number;
}

export interface SaleOperationEvaluationInput {
  propertyId: number;
  propertyTitle?: string;
  agentId: number;
  agentPlanCode: string;
  salePriceCop: number;
  declaredCommissionPercent?: number | null;
  commissionSupport?: CommissionSupportEvidence | null;
  isCollaborative?: boolean;
}

export interface RentalOperationEvaluationInput {
  propertyId: number;
  propertyTitle?: string;
  agentId: number;
  agentPlanCode: string;
  monthlyRentCop: number;
  adminFeeCop?: number | null;
  rentIncludesAdminFee?: boolean;
  contractDurationMonths: number;
  isCollaborative?: boolean;
  ownerName?: string;
  ownerEmail?: string;
  propertyAddressOrRef?: string;
  ownerException?: RentalCommissionExceptionInput | null;
}

export interface SaleCommissionDetails {
  salePriceCop: number;
  referencePercent: number;
  declaredCommissionPercent: number | null;
  commissionSupport: CommissionSupportEvidence;
  totalCommissionCop: number;
}

export interface RentalCommissionDetails {
  monthlyRentCop: number;
  adminFeeCop: number;
  rentIncludesAdminFee: boolean;
  netMonthlyCanonCop: number;
  contractDurationMonths: number;
  baseCanons: number;
  appliedCanons: number;
  duplicatedByDuration: false;
  paymentFrequency: "pago_unico_al_concretarse";
  totalCommissionCop: number;
  ownerException: (RentalCommissionExceptionInput & { exceptionApplied: boolean }) | null;
}

export interface OperationCommissionCase {
  operationId: string;
  operationType: OperationType;
  propertyId: number;
  propertyTitle: string;
  agentId: number;
  agentPlanCode: string;
  isCollaborative: boolean;
  status: "eligible_collaborative" | "pending_admin_review";
  requiresManualReview: boolean;
  manualReviewReasons: string[];
  payoutPromised: boolean;
  settlementStatus: "pending_admin_review";
  saleDetails?: SaleCommissionDetails;
  rentalDetails?: RentalCommissionDetails;
  collaborativeSplit: CollaborativeSplitBreakdown | null;
  diffusionContributions: DiffusionContributionRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface RentalPlacementContractProposalInput {
  ownerName: string;
  ownerEmail?: string;
  propertyTitle: string;
  propertyAddressOrRef?: string;
  monthlyRentCop: number;
  adminFeeCop?: number | null;
  rentIncludesAdminFee?: boolean;
  contractDurationMonths: number;
  isCollaborative?: boolean;
  ownerException?: RentalCommissionExceptionInput | null;
}

export interface RentalPlacementContractProposal {
  subject: string;
  textBody: string;
  htmlBody: string;
  summary: {
    netMonthlyCanonCop: number;
    adminFeeCop: number;
    contractDurationMonths: number;
    appliedCanons: number;
    totalCommissionCop: number;
    exceptionApplied: boolean;
    paymentFrequency: "pago_unico_al_concretarse";
    collaborativeSplit: CollaborativeSplitBreakdown | null;
  };
}

const MEMORY_OPERATION_CASES = new Map<string, OperationCommissionCase>();
const PENDING_SESSION_PREFIX = "op_commission:";

function formatCop(amount: number): string {
  return `$${Math.round(amount).toLocaleString("es-CO")} COP`;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Calcula el reparto colaborativo oficial 40 / 20 / 40 con el bloque central dividido
 * en 10 % VECY y 10 % Bolsa de agentes difusores sobre la comisión total pactada.
 */
export function calculateCollaborativeSplit(totalCommissionCop: number): CollaborativeSplitBreakdown {
  const safeTotal = Math.max(0, Math.round(Number(totalCommissionCop || 0)));
  const captacionCop = Math.round(safeTotal * (COLLABORATIVE_COMMISSION_SPLIT.captacionPct / 100));
  const vecyCop = Math.round(safeTotal * (COLLABORATIVE_COMMISSION_SPLIT.vecyPct / 100));
  const bolsaDifusoresCop = Math.round(
    safeTotal * (COLLABORATIVE_COMMISSION_SPLIT.bolsaDifusoresPct / 100),
  );
  // Ajustar diferencia mínima de redondeo en la punta colocadora para conservar suma exacta
  const colocacionCop = Math.max(0, safeTotal - captacionCop - vecyCop - bolsaDifusoresCop);

  return {
    totalCommissionCop: safeTotal,
    captacionPct: COLLABORATIVE_COMMISSION_SPLIT.captacionPct,
    captacionCop,
    vecyPct: COLLABORATIVE_COMMISSION_SPLIT.vecyPct,
    vecyCop,
    bolsaDifusoresPct: COLLABORATIVE_COMMISSION_SPLIT.bolsaDifusoresPct,
    bolsaDifusoresCop,
    colocacionPct: COLLABORATIVE_COMMISSION_SPLIT.colocacionPct,
    colocacionCop,
  };
}

/**
 * Evalúa la comisión declarada para una operación de VENTA por operación (separada del plan SaaS).
 * Aplica a cualquier plan (incluido free). El 3 % es la referencia colaborativa;
 * porcentajes inferiores o sin pacto/soporte pasan a revisión manual de Jani o Eduardo.
 */
export function evaluateSaleCommissionOperation(
  input: SaleOperationEvaluationInput,
): OperationCommissionCase {
  const nowIso = new Date().toISOString();
  const isCollaborative = input.isCollaborative !== false;
  const salePriceCop = Math.max(0, Math.round(Number(input.salePriceCop || 0)));
  const rawPct =
    input.declaredCommissionPercent === undefined || input.declaredCommissionPercent === null
      ? null
      : Number(input.declaredCommissionPercent);
  const declaredCommissionPercent =
    rawPct !== null && Number.isFinite(rawPct) && rawPct > 0 ? rawPct : null;

  const support: CommissionSupportEvidence = input.commissionSupport
    ? {
        type: input.commissionSupport.type,
        reference: input.commissionSupport.reference?.trim() || undefined,
        documentUrl: input.commissionSupport.documentUrl?.trim() || undefined,
        notes: input.commissionSupport.notes?.trim() || undefined,
      }
    : { type: "sin_soporte" };

  const hasValidSupport =
    support.type !== "sin_soporte" &&
    Boolean(support.reference || support.documentUrl || support.notes);

  const manualReviewReasons: string[] = [];

  if (declaredCommissionPercent === null || !hasValidSupport) {
    manualReviewReasons.push(
      "Sin pacto o soporte documentado con el cliente vendedor; pasa a revisión de Jani o Eduardo antes de prometer reparto.",
    );
  } else if (declaredCommissionPercent < COLLABORATIVE_SALE_REFERENCE_PCT) {
    manualReviewReasons.push(
      `Comisión pactada (${declaredCommissionPercent}%) inferior a la referencia colaborativa del ${COLLABORATIVE_SALE_REFERENCE_PCT}%; requiere revisión manual de Jani o Eduardo antes de prometer reparto.`,
    );
  }

  const requiresManualReview = manualReviewReasons.length > 0;
  const totalCommissionCop =
    declaredCommissionPercent !== null
      ? Math.round(salePriceCop * (declaredCommissionPercent / 100))
      : 0;

  return {
    operationId: `OP-V-${input.propertyId}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    operationType: "venta",
    propertyId: input.propertyId,
    propertyTitle: input.propertyTitle?.trim() || `Inmueble #${input.propertyId}`,
    agentId: input.agentId,
    agentPlanCode: String(input.agentPlanCode || "free"),
    isCollaborative,
    status: requiresManualReview ? "pending_admin_review" : "eligible_collaborative",
    requiresManualReview,
    manualReviewReasons,
    payoutPromised: !requiresManualReview && isCollaborative,
    settlementStatus: "pending_admin_review",
    saleDetails: {
      salePriceCop,
      referencePercent: COLLABORATIVE_SALE_REFERENCE_PCT,
      declaredCommissionPercent,
      commissionSupport: support,
      totalCommissionCop,
    },
    collaborativeSplit: isCollaborative ? calculateCollaborativeSplit(totalCommissionCop) : null,
    diffusionContributions: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Evalúa la comisión de ARRIENDO: 1 canon mensual neto (sin administración), pago único al concretarse.
 * Jamás duplica por duración (12, 24, 36+ meses = 1 canon), salvo excepción aprobada por Jani/Eduardo
 * y aceptada expresamente por correo por el propietario.
 */
export function evaluateRentalCommissionOperation(
  input: RentalOperationEvaluationInput,
): OperationCommissionCase {
  const nowIso = new Date().toISOString();
  const isCollaborative = input.isCollaborative !== false;
  const monthlyRentCop = Math.max(0, Math.round(Number(input.monthlyRentCop || 0)));
  const adminFeeCop = Math.max(0, Math.round(Number(input.adminFeeCop || 0)));
  const rentIncludesAdminFee = Boolean(input.rentIncludesAdminFee);
  const contractDurationMonths = Math.max(1, Math.round(Number(input.contractDurationMonths || 12)));

  const netMonthlyCanonCop = rentIncludesAdminFee
    ? Math.max(0, monthlyRentCop - adminFeeCop)
    : monthlyRentCop;

  const manualReviewReasons: string[] = [];
  let appliedCanons = DEFAULT_RENTAL_COMMISSION_CANONS;
  let exceptionRecord: RentalCommissionDetails["ownerException"] = null;

  if (input.ownerException && Number(input.ownerException.requestedCanons) !== 1) {
    const reqCanons = Number(input.ownerException.requestedCanons);
    const validReq = Number.isFinite(reqCanons) && reqCanons > 0 ? reqCanons : DEFAULT_RENTAL_COMMISSION_CANONS;
    const approvedByAdmin = Boolean(input.ownerException.approvedByAdmin);
    const ownerAcceptedByEmail = Boolean(input.ownerException.ownerAcceptedByEmail);
    const exceptionApplied = approvedByAdmin && ownerAcceptedByEmail;

    if (exceptionApplied) {
      appliedCanons = validReq;
    } else {
      if (!approvedByAdmin) {
        manualReviewReasons.push(
          "La excepción de arriendo aún requiere aprobación expresa de Jani o Eduardo.",
        );
      }
      if (!ownerAcceptedByEmail) {
        manualReviewReasons.push(
          "La excepción de arriendo aún requiere aceptación previa por correo electrónico del propietario.",
        );
      }
    }

    exceptionRecord = {
      ...input.ownerException,
      requestedCanons: validReq,
      exceptionApplied,
    };
  }

  const requiresManualReview = manualReviewReasons.length > 0;
  const totalCommissionCop = Math.round(netMonthlyCanonCop * appliedCanons);

  return {
    operationId: `OP-A-${input.propertyId}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    operationType: "arriendo",
    propertyId: input.propertyId,
    propertyTitle: input.propertyTitle?.trim() || `Inmueble #${input.propertyId}`,
    agentId: input.agentId,
    agentPlanCode: String(input.agentPlanCode || "free"),
    isCollaborative,
    status: requiresManualReview ? "pending_admin_review" : "eligible_collaborative",
    requiresManualReview,
    manualReviewReasons,
    payoutPromised: !requiresManualReview && isCollaborative,
    settlementStatus: "pending_admin_review",
    rentalDetails: {
      monthlyRentCop,
      adminFeeCop,
      rentIncludesAdminFee,
      netMonthlyCanonCop,
      contractDurationMonths,
      baseCanons: DEFAULT_RENTAL_COMMISSION_CANONS,
      appliedCanons,
      duplicatedByDuration: false,
      paymentFrequency: "pago_unico_al_concretarse",
      totalCommissionCop,
      ownerException: exceptionRecord,
    },
    collaborativeSplit: isCollaborative ? calculateCollaborativeSplit(totalCommissionCop) : null,
    diffusionContributions: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Construye la propuesta formal del contrato de colocación en arriendo para envío/aceptación por correo.
 * Usa siempre el concepto de «comisión pactada» y nunca «comisión de ley».
 */
export function buildRentalPlacementEmailContractProposal(
  params: RentalPlacementContractProposalInput,
): RentalPlacementContractProposal {
  const evalCase = evaluateRentalCommissionOperation({
    propertyId: 0,
    propertyTitle: params.propertyTitle,
    agentId: 0,
    agentPlanCode: "free",
    monthlyRentCop: params.monthlyRentCop,
    adminFeeCop: params.adminFeeCop,
    rentIncludesAdminFee: params.rentIncludesAdminFee,
    contractDurationMonths: params.contractDurationMonths,
    isCollaborative: params.isCollaborative,
    ownerName: params.ownerName,
    ownerEmail: params.ownerEmail,
    propertyAddressOrRef: params.propertyAddressOrRef,
    ownerException: params.ownerException,
  });

  const rd = evalCase.rentalDetails!;
  const exceptionApplied = Boolean(rd.ownerException?.exceptionApplied);
  const split = evalCase.collaborativeSplit;

  const subject = `Propuesta de Contrato de Colocación en Arrendamiento — ${params.propertyTitle} | VECY BIENES RAÍCES`;

  const exceptionText = exceptionApplied
    ? `• Excepción pactada y autorizada: ${rd.appliedCanons} cánones netos sobre ${formatCop(rd.netMonthlyCanonCop)} = ${formatCop(rd.totalCommissionCop)} (aprobada por ${rd.ownerException?.approvedByName || "Jani Alves / Eduardo Rivera"} y aceptada por el propietario vía correo ${rd.ownerException?.ownerEmail || params.ownerEmail || "registrado"}).`
    : "• Regla general sin excepción: 1 canon mensual neto sin incluir cuota de administración, cualquiera que sea la duración del contrato de arrendamiento (12, 24, 36 o más meses no duplican automáticamente la comisión). Cualquier condición especial requiere aprobación de Jani o Eduardo y aceptación expresa del propietario por correo antes de iniciar la gestión.";

  const splitLinesText = split
    ? [
        "",
        "4. DESGLOSE COLABORATIVO DE LA COMISIÓN PACTADA (CUANDO PARTICIPE RED VECY):",
        `• Punta captadora (40 %): ${formatCop(split.captacionCop)}`,
        `• VECY plataforma e infraestructura (10 %): ${formatCop(split.vecyCop)}`,
        `• Bolsa de agentes difusores (10 %): ${formatCop(split.bolsaDifusoresCop)}`,
        `• Punta colocadora (40 %): ${formatCop(split.colocacionCop)}`,
        "• Nota de liquidación: cualquier participación de difusión y la liquidación final quedan sujetas a revisión de Jani o Eduardo una vez cerrado el negocio y cobrada la comisión.",
      ].join("\n")
    : "";

  const textBody = [
    `Estimado(a) ${params.ownerName || "Propietario(a)"},`,
    "",
    "Te compartimos para revisión previa la propuesta de Contrato de Colocación en Arrendamiento de VECY BIENES RAÍCES (Arts. 1340–1346 del Código de Comercio y Ley 527 de 1999):",
    "",
    "1. INMUEBLE Y CONDICIONES BASE:",
    `• Inmueble / Referencia: ${params.propertyTitle}${params.propertyAddressOrRef ? ` (${params.propertyAddressOrRef})` : ""}`,
    `• Canon mensual pactado (sin cuota de administración): ${formatCop(rd.netMonthlyCanonCop)}`,
    `• Cuota de administración PH (excluida de la base de comisión): ${formatCop(rd.adminFeeCop)}`,
    `• Plazo estimado del contrato de arrendamiento: ${rd.contractDurationMonths} meses`,
    "",
    "2. COMISIÓN PACTADA POR COLOCACIÓN (PAGO ÚNICO AL CONCRETARSE):",
    `• Valor de la comisión pactada: ${formatCop(rd.totalCommissionCop)} (${rd.appliedCanons} canon mensual neto sin administración).`,
    "• Oportunidad de pago: pago único cuando se concrete formalmente el contrato de arrendamiento con un arrendatario presentado por VECY o su red.",
    "• Cero costos anticipados: publicar y promocionar el inmueble no genera cobro anticipado ni mensualidad para el propietario.",
    exceptionText,
    "",
    "3. MARCO OPERATIVO Y NORMATIVO:",
    "• En vivienda urbana, cuando aplique habitualidad en administración o intermediación ante la autoridad local (Ley 820 de 2003, art. 28), se verificará previamente la matrícula o habilitación correspondiente.",
    splitLinesText,
    "",
    "Para aceptar esta propuesta o resolver inquietudes antes de iniciar gestión, responde este correo indicando 'ACEPTO LA COMISIÓN PACTADA' o comunícate con Eduardo Rivera o Jani Alves al +57 316 656 9719.",
    "",
    "Atentamente,",
    "VECY BIENES RAÍCES — Mesa Central (+57 316 656 9719)",
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  const splitHtml = split
    ? `
      <h3>4. Desglose colaborativo de la comisión pactada</h3>
      <ul>
        <li><strong>Punta captadora (40 %):</strong> ${escapeHtml(formatCop(split.captacionCop))}</li>
        <li><strong>VECY (10 %):</strong> ${escapeHtml(formatCop(split.vecyCop))}</li>
        <li><strong>Bolsa de agentes difusores (10 %):</strong> ${escapeHtml(formatCop(split.bolsaDifusoresCop))}</li>
        <li><strong>Punta colocadora (40 %):</strong> ${escapeHtml(formatCop(split.colocacionCop))}</li>
      </ul>
      <p><em>La liquidación final y los aportes de difusión quedan bajo revisión de Jani o Eduardo al concretarse el negocio y cobrarse la comisión.</em></p>
    `
    : "";

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #18181b; max-width: 680px; line-height: 1.55;">
      <h2 style="color: #926f24; margin-bottom: 8px;">Propuesta de Contrato de Colocación en Arrendamiento — VECY BIENES RAÍCES</h2>
      <p>Estimado(a) <strong>${escapeHtml(params.ownerName || "Propietario(a)")}</strong>,</p>
      <p>Presentamos para su revisión y aceptación previa por correo electrónico los términos de corretaje (Arts. 1340–1346 del Código de Comercio):</p>
      <ul>
        <li><strong>Inmueble:</strong> ${escapeHtml(params.propertyTitle)}${params.propertyAddressOrRef ? ` (${escapeHtml(params.propertyAddressOrRef)})` : ""}</li>
        <li><strong>Canon mensual neto (base de comisión):</strong> ${escapeHtml(formatCop(rd.netMonthlyCanonCop))}</li>
        <li><strong>Cuota de administración PH (excluida):</strong> ${escapeHtml(formatCop(rd.adminFeeCop))}</li>
        <li><strong>Duración estimada del arrendamiento:</strong> ${rd.contractDurationMonths} meses (la duración no duplica la comisión)</li>
        <li><strong>Comisión pactada (pago único al concretarse):</strong> ${escapeHtml(formatCop(rd.totalCommissionCop))} (${rd.appliedCanons} canon neto sin administración)</li>
      </ul>
      <p>${escapeHtml(exceptionText)}</p>
      <p><small>Nota normativa: para intermediación o administración habitual en vivienda urbana, validar matrícula de arrendador ante la autoridad local cuando aplique (Ley 820 de 2003, art. 28).</small></p>
      ${splitHtml}
      <p>Para confirmar antes de iniciar la gestión, responda este correo con <strong>«ACEPTO LA COMISIÓN PACTADA»</strong> o comuníquese con Eduardo Rivera o Jani Alves al <strong>+57 316 656 9719</strong>.</p>
    </div>
  `.trim();

  return {
    subject,
    textBody,
    htmlBody,
    summary: {
      netMonthlyCanonCop: rd.netMonthlyCanonCop,
      adminFeeCop: rd.adminFeeCop,
      contractDurationMonths: rd.contractDurationMonths,
      appliedCanons: rd.appliedCanons,
      totalCommissionCop: rd.totalCommissionCop,
      exceptionApplied,
      paymentFrequency: "pago_unico_al_concretarse",
      collaborativeSplit: split,
    },
  };
}

async function persistOperationCase(record: OperationCommissionCase): Promise<void> {
  MEMORY_OPERATION_CASES.set(record.operationId, record);
  if (process.env.NODE_ENV === "test") return;

  try {
    const db = await getDb();
    if (!db) return;
    const jid = `${PENDING_SESSION_PREFIX}${record.operationId}`;
    await db
      .insert(pendingSessions)
      .values({
        jid,
        sessionData: record,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: record,
          updatedAt: new Date(),
        },
      });
  } catch (err: any) {
    console.warn("[OperationCommission] Error persistiendo expediente:", err?.message);
  }
}

export async function registerOperationCommissionCase(
  input:
    | ({ operationType: "venta" } & SaleOperationEvaluationInput)
    | ({ operationType: "arriendo" } & RentalOperationEvaluationInput),
): Promise<OperationCommissionCase> {
  const evaluated =
    input.operationType === "venta"
      ? evaluateSaleCommissionOperation(input)
      : evaluateRentalCommissionOperation(input);

  await persistOperationCase(evaluated);
  return evaluated;
}

export async function getOperationCommissionCase(
  operationId: string,
): Promise<OperationCommissionCase | null> {
  const cleanId = String(operationId || "").trim();
  if (!cleanId) return null;

  const fromMem = MEMORY_OPERATION_CASES.get(cleanId);
  if (fromMem) return fromMem;

  if (process.env.NODE_ENV === "test") return null;

  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, `${PENDING_SESSION_PREFIX}${cleanId}`))
      .limit(1);
    const data = rows[0]?.sessionData as OperationCommissionCase | undefined;
    if (data && data.operationId) {
      MEMORY_OPERATION_CASES.set(data.operationId, data);
      return data;
    }
  } catch {
    // fallback silencioso
  }
  return null;
}

export async function listOperationCommissionCases(): Promise<OperationCommissionCase[]> {
  if (process.env.NODE_ENV !== "test") {
    try {
      const db = await getDb();
      if (db) {
        const rows = await db
          .select()
          .from(pendingSessions)
          .where(like(pendingSessions.jid, `${PENDING_SESSION_PREFIX}%`));
        for (const r of rows) {
          const rec = r.sessionData as OperationCommissionCase | undefined;
          if (rec?.operationId) {
            MEMORY_OPERATION_CASES.set(rec.operationId, rec);
          }
        }
      }
    } catch {
      // mantener datos en memoria si la BD no responde
    }
  }

  return Array.from(MEMORY_OPERATION_CASES.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

/**
 * Registra un aporte de difusión sobre una ficha autorizada con su enlace rastreable.
 * Mantiene la liquidación de la Bolsa (10 %) bajo revisión manual de Jani o Eduardo.
 */
export async function recordDiffusionContribution(params: {
  operationId: string;
  propertyId: number;
  agentId: number;
  agentName?: string;
  referralToken: string;
  channel?: string;
  clicks?: number;
  authorizedForDiffusion: boolean;
}): Promise<OperationCommissionCase> {
  if (!params.authorizedForDiffusion) {
    throw new Error("La ficha no está autorizada para difusión colaborativa en la Bolsa.");
  }
  const cleanToken = String(params.referralToken || "").trim();
  if (!cleanToken) {
    throw new Error("Se requiere un enlace o token rastreable para acreditar la difusión.");
  }

  const current = await getOperationCommissionCase(params.operationId);
  if (!current) {
    throw new Error(`Operación no encontrada: ${params.operationId}`);
  }
  if (Number(current.propertyId) !== Number(params.propertyId)) {
    throw new Error("El inmueble del aporte de difusión no coincide con la operación.");
  }

  const nowIso = new Date().toISOString();
  const nextRecord: OperationCommissionCase = {
    ...current,
    settlementStatus: "pending_admin_review",
    diffusionContributions: [
      ...current.diffusionContributions,
      {
        id: `DIF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        propertyId: params.propertyId,
        agentId: params.agentId,
        agentName: params.agentName?.trim() || undefined,
        referralToken: cleanToken,
        channel: params.channel?.trim() || "marca_blanca",
        clicks: Math.max(0, Math.round(Number(params.clicks ?? 0))),
        recordedAt: nowIso,
        authorizedForDiffusion: true,
      },
    ],
    updatedAt: nowIso,
  };

  await persistOperationCase(nextRecord);
  return nextRecord;
}

/**
 * Registra la revisión administrativa (Jani o Eduardo) y la aceptación por correo
 * del propietario para una excepción en arriendo.
 */
export async function reviewRentalCommissionException(params: {
  operationId: string;
  requestedCanons: number;
  justification: string;
  approvedByAdmin: boolean;
  approvedByName: string;
  ownerAcceptedByEmail: boolean;
  ownerEmail?: string;
  ownerEmailEvidenceRef?: string;
}): Promise<OperationCommissionCase> {
  const current = await getOperationCommissionCase(params.operationId);
  if (!current || current.operationType !== "arriendo" || !current.rentalDetails) {
    throw new Error("Solo se puede revisar excepción sobre una operación de arriendo existente.");
  }

  const rd = current.rentalDetails;
  const reEvaluated = evaluateRentalCommissionOperation({
    propertyId: current.propertyId,
    propertyTitle: current.propertyTitle,
    agentId: current.agentId,
    agentPlanCode: current.agentPlanCode,
    monthlyRentCop: rd.monthlyRentCop,
    adminFeeCop: rd.adminFeeCop,
    rentIncludesAdminFee: rd.rentIncludesAdminFee,
    contractDurationMonths: rd.contractDurationMonths,
    isCollaborative: current.isCollaborative,
    ownerException: {
      requestedCanons: params.requestedCanons,
      justification: params.justification,
      approvedByAdmin: params.approvedByAdmin,
      approvedByName: params.approvedByName,
      approvedAt: params.approvedByAdmin ? new Date().toISOString() : undefined,
      ownerAcceptedByEmail: params.ownerAcceptedByEmail,
      ownerEmail: params.ownerEmail,
      ownerAcceptedAt: params.ownerAcceptedByEmail ? new Date().toISOString() : undefined,
      ownerEmailEvidenceRef: params.ownerEmailEvidenceRef,
    },
  });

  const merged: OperationCommissionCase = {
    ...reEvaluated,
    operationId: current.operationId,
    diffusionContributions: current.diffusionContributions,
    createdAt: current.createdAt,
  };

  await persistOperationCase(merged);
  return merged;
}

export function resetOperationCommissionStateForTests(): void {
  MEMORY_OPERATION_CASES.clear();
}
