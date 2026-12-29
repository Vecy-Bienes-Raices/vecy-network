import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { continueListingClarification, isStandaloneListingLink, reviewListingForClarification } from "../listingClarification";
import { executeIduAssistanceFromWhatsApp, isIduInquiry, hasPendingIduSession } from "../../iduValorizacionService";
import {
  executeIdentityVerificationFromWhatsApp,
  extractAllCedulasForVerification,
  getPendingCedulaSession,
  isExplicitCompanyRuesQuery,
} from "../../identityVerificationService";
import {
  executeNotarialAssistanceFromWhatsApp,
  isExplicitNotarialLiquidationRequest,
} from "../../notarialExpenseService";
import {
  analyzeCtlFromWhatsAppInput,
  hasCtlTextMarkers,
  isExplicitCtlStudyRequest,
} from "../../ctlTitleStudyService";
import {
  analyzePotUrbanNormFromWhatsAppInput,
  isPotUrbanNormRequest,
} from "../../potUrbanNormService";
import {
  analyzeFinancialAndTaxFromWhatsAppInput,
  isFinancialOrTaxSimulationRequest,
} from "../../financialAndTaxRealEstateService";
import {
  analyzeContractOrMinutaFromWhatsAppInput,
  hasContractDraftMarkers,
  isContractMinutaOrAuditRequest,
} from "../../legalContractService";
import {
  analyzePropiedadHorizontalFromWhatsAppInput,
  hasPhDocumentMarkers,
  isPropiedadHorizontalRequest,
} from "../../propiedadHorizontalService";
import { executeEnrichedMarketValuationSurvey } from "../../valuation";
import { auditPropertyListing, buildRealEstateIcp } from "../../realEstateMarketing";
import {
  isExplicitReviewLinkRequest,
  isUserSatisfactionOrFeedbackReply,
  isAssistantAskingSatisfaction,
  buildAutonomousGoogleReviewInvitation,
} from "../../politenessService";
import { isServiceHelpRequest, PREDIAL_HELP_TEXT, CEDULA_HELP_TEXT, executePredialAssistanceFromWhatsApp } from "../../predialService";
import { buildEduardoHandoff, requestsLiveConsultation, requiresHumanPredialReview } from "../consultationHandoff";
import { extractAcmAttributesFromText } from "./dmHandler";
import {
  appendGroupSatisfactionClosing,
  isExplicitGroupAcmRequest,
  isExplicitGroupMarketingAuditRequest,
} from "./consultingHandler";
import { buildSessionOnboardingDirectives } from "./dmOnboardingAndDocsHelper";
import {
  detectUserBusinessRoleFromText,
  setUserBusinessRole,
  persistIntroducedNameInSession,
} from "../sessionManager";
import { resolveNameAndGender } from "../../nameAndGenderResolver";
import { getGreetingByTime, getColombiaDateTimeContext } from "../parsers";
import { extractStickerTagFromReply, getJaniaStickerByKey, selectContextualStickerForDm } from "../stickerService";
import {
  DEFAULT_PUPPETEER_FAST_RACE_MS,
  extractAsyncJobCodeFromText,
  formatAsyncTaskStatusReply,
  getAsyncTaskStatus,
  getOwnedAsyncTaskPdfUrl,
  getLatestAsyncTaskForUser,
  isAsyncJobStatusQuery,
  runHeavyTaskWithFastRace,
} from "../asyncTaskQueueService";
import {
  buildNonRealEstateBoundaryReply,
  checkNonRealEstatePrivateAbuse,
} from "../heuristics";
import {
  isDirectDmPropertyOfferOrCompleteDemand,
  isUserMatchCheckRequest,
  lookupUserMatchesAndFormatReply,
  saveDmListingAndCheckMatches,
} from "../dmListingAndMatchService";
import {
  detectInteractiveTutorialRequest,
  formatInteractiveTutorialReply,
} from "../../../../shared/interactiveTutorialsCatalog";

export interface WebSkillEvaluationResult {
  handled: boolean;
  replyText?: string;
  pdfBuffer?: Buffer;
  pdfFileName?: string;
  pdfUrl?: string;
  imageUrl?: string;
  imageFileName?: string;
  asyncJobId?: string;
  asyncTaskType?: "predial" | "idu" | "cedula" | "empresa";
  stickerKey?: string;
  stickerUrl?: string;
  wantsVoice?: boolean;
}

export const ALLOWED_WEB_UPLOAD_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".pdf",
  ".ogg",
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".webm",
]);

const ALLOWED_WEB_UPLOAD_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/webm",
  "video/webm",
  "application/octet-stream",
]);

export const MAX_WEB_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/**
 * Valida extensión y MIME permitidos para cargas desde el chat web de JanIA.
 */
export function isAllowedWebUploadFile(filename: string, mimetype?: string): boolean {
  const ext = path.extname(String(filename || "")).toLowerCase();
  if (!ALLOWED_WEB_UPLOAD_EXTENSIONS.has(ext)) return false;
  const mime = String(mimetype || "").toLowerCase().split(";")[0].trim();
  if (!mime) return true;
  return ALLOWED_WEB_UPLOAD_MIMES.has(mime);
}

export const PRIVATE_JANIA_ATTACHMENTS_DIR = path.resolve(
  (process.env.NODE_ENV === "test" && process.env.VECY_TEST_PRIVATE_ATTACHMENTS_DIR) || "private/jania-attachments",
);
export const PRIVATE_ATTACHMENT_URL_PREFIX = "/api/janIA/attachments/";
const SAFE_ATTACHMENT_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * Garantiza la existencia del directorio privado (fuera de Express static) para adjuntos de JanIA.
 */
export function getPrivateAttachmentsDir(): string {
  if (!fs.existsSync(PRIVATE_JANIA_ATTACHMENTS_DIR)) {
    fs.mkdirSync(PRIVATE_JANIA_ATTACHMENTS_DIR, { recursive: true });
  }
  return PRIVATE_JANIA_ATTACHMENTS_DIR;
}

/**
 * Persiste los metadatos de titularidad (.meta.json) de un adjunto privado en la bóveda local.
 */
export function writePrivateAttachmentMeta(
  filename: string,
  meta: {
    ownerUserId: string | null;
    sessionId: string | null;
    originalName?: string;
    mimeType?: string;
    ownerOnly?: boolean;
  },
): void {
  const cleanName = String(filename || "").trim();
  if (!cleanName || !SAFE_ATTACHMENT_FILENAME_RE.test(cleanName) || cleanName.includes("..")) {
    throw new Error("Nombre de archivo adjunto inválido");
  }
  const dir = getPrivateAttachmentsDir();
  const metaPath = path.resolve(dir, `${cleanName}.meta.json`);
  if (!metaPath.startsWith(dir + path.sep)) {
    throw new Error("Ruta de metadatos fuera de la bóveda privada");
  }
  fs.writeFileSync(
    metaPath,
    JSON.stringify({
      ownerUserId: meta.ownerUserId ? String(meta.ownerUserId) : null,
      sessionId: meta.sessionId ? String(meta.sessionId) : null,
      originalName: meta.originalName || null,
      mimeType: meta.mimeType || null,
      ownerOnly: meta.ownerOnly === true,
      createdAt: new Date().toISOString(),
    }),
    "utf8",
  );
}

export type PrivateAttachmentAuthResult =
  | {
      authorized: true;
      statusCode: 200;
      filePath: string;
      ext: string;
      normalizedUrl: string;
      sizeBytes: number;
      ownerUserId: string | null;
    }
  | {
      authorized: false;
      statusCode: 400 | 401 | 403 | 404;
      reason: "invalid_url" | "not_found" | "missing_meta" | "unauthenticated" | "forbidden";
    };

/**
 * Autoriza acceso a un adjunto privado (/api/janIA/attachments/<archivo>) verificando ruta, existencia,
 * archivo de metadatos (.meta.json fail-closed) y titularidad del usuario o sesión anónima.
 */
export function authorizePrivateAttachmentAccess(params: {
  fileUrl: string;
  user?: { id: number | string; role?: string | null } | null;
  sessionId?: string | null;
}): PrivateAttachmentAuthResult {
  const raw = String(params.fileUrl || "").trim();
  if (
    !raw ||
    !raw.startsWith(PRIVATE_ATTACHMENT_URL_PREFIX) ||
    /^(?:https?:)?\/\//i.test(raw) ||
    raw.includes("://") ||
    raw.includes("\\") ||
    raw.includes("\0")
  ) {
    return { authorized: false, statusCode: 400, reason: "invalid_url" };
  }

  const withoutQuery = raw.split(/[?#]/)[0];
  const rawFile = withoutQuery.slice(PRIVATE_ATTACHMENT_URL_PREFIX.length);
  if (
    !rawFile ||
    rawFile.includes("/") ||
    rawFile.includes("..") ||
    rawFile.endsWith(".meta.json") ||
    !SAFE_ATTACHMENT_FILENAME_RE.test(rawFile)
  ) {
    return { authorized: false, statusCode: 400, reason: "invalid_url" };
  }

  const ext = path.extname(rawFile).toLowerCase();
  if (!ALLOWED_WEB_UPLOAD_EXTENSIONS.has(ext)) {
    return { authorized: false, statusCode: 400, reason: "invalid_url" };
  }

  const dir = PRIVATE_JANIA_ATTACHMENTS_DIR;
  const filePath = path.resolve(dir, rawFile);
  if (!filePath.startsWith(dir + path.sep)) {
    return { authorized: false, statusCode: 400, reason: "invalid_url" };
  }

  if (!fs.existsSync(filePath)) {
    return { authorized: false, statusCode: 404, reason: "not_found" };
  }

  let sizeBytes = 0;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_WEB_ATTACHMENT_BYTES) {
      return { authorized: false, statusCode: 400, reason: "invalid_url" };
    }
    sizeBytes = stat.size;
  } catch {
    return { authorized: false, statusCode: 404, reason: "not_found" };
  }

  const metaPath = path.resolve(dir, `${rawFile}.meta.json`);
  if (!metaPath.startsWith(dir + path.sep) || !fs.existsSync(metaPath)) {
    return { authorized: false, statusCode: 403, reason: "missing_meta" };
  }

  let meta: { ownerUserId?: string | null; sessionId?: string | null; ownerOnly?: boolean };
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    return { authorized: false, statusCode: 403, reason: "missing_meta" };
  }

  const ownerUserId = meta?.ownerUserId != null ? String(meta.ownerUserId) : null;
  const metaSessionId = meta?.sessionId != null ? String(meta.sessionId) : null;
  const normalizedUrl = `${PRIVATE_ATTACHMENT_URL_PREFIX}${rawFile}`;

  if (!meta?.ownerOnly && params.user && String(params.user.role || "").toLowerCase() === "admin") {
    return { authorized: true, statusCode: 200, filePath, ext, normalizedUrl, sizeBytes, ownerUserId };
  }

  if (ownerUserId != null) {
    if (!params.user) {
      return { authorized: false, statusCode: 401, reason: "unauthenticated" };
    }
    if (String(params.user.id) !== ownerUserId) {
      return { authorized: false, statusCode: 403, reason: "forbidden" };
    }
    return { authorized: true, statusCode: 200, filePath, ext, normalizedUrl, sizeBytes, ownerUserId };
  }

  if (metaSessionId && params.sessionId && String(params.sessionId) === metaSessionId) {
    return { authorized: true, statusCode: 200, filePath, ext, normalizedUrl, sizeBytes, ownerUserId: null };
  }

  return { authorized: false, statusCode: 403, reason: "forbidden" };
}

/**
 * Resuelve de forma segura un adjunto subido a /uploads/... verificando ruta local,
 * ausencia de path-traversal/URLs externas, extensión permitida y tamaño ≤ 25 MB.
 */
export function resolveSafeUploadedAttachmentPath(fileUrl: string): {
  filePath: string;
  ext: string;
  normalizedUrl: string;
  sizeBytes: number;
} | null {
  const raw = String(fileUrl || "").trim();
  if (!raw || !raw.startsWith("/uploads/")) return null;
  if (/^(?:https?:)?\/\//i.test(raw) || raw.includes("://") || raw.includes("\\") || raw.includes("\0")) {
    return null;
  }
  const relRaw = raw.replace(/^\/+uploads\/+/, "");
  if (!relRaw || relRaw.includes("..")) return null;

  const uploadsRoot = path.resolve(process.cwd(), "public/uploads");
  const resolved = path.resolve(uploadsRoot, relRaw);
  if (!resolved.startsWith(uploadsRoot + path.sep)) return null;
  if (resolved.startsWith(path.join(uploadsRoot, "jania-docs") + path.sep)) return null;

  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_WEB_UPLOAD_EXTENSIONS.has(ext)) return null;
  if (!fs.existsSync(resolved)) return null;

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return null;
    if (stat.size <= 0 || stat.size > MAX_WEB_ATTACHMENT_BYTES) return null;
    const relNormalized = path.relative(uploadsRoot, resolved).split(path.sep).join("/");
    return {
      filePath: resolved,
      ext,
      normalizedUrl: `/uploads/${relNormalized}`,
      sizeBytes: stat.size,
    };
  } catch {
    return null;
  }
}

/**
 * Resuelve de forma segura una ruta local subida al servidor (/uploads/...) evitando path-traversal.
 */
export function resolveSafeUploadedWebPhotoPath(fileUrl: string): string | null {
  const raw = String(fileUrl || "").trim();
  if (!raw || !raw.startsWith("/uploads/")) return null;
  const rel = raw.replace(/^\/+uploads\/+/, "");
  if (!rel || rel.includes("\0")) return null;
  const uploadsRoot = path.resolve(process.cwd(), "public/uploads");
  const resolved = path.resolve(uploadsRoot, rel);
  if (!resolved.startsWith(uploadsRoot + path.sep)) return null;
  if (resolved.startsWith(path.join(uploadsRoot, "jania-docs") + path.sep)) return null;
  if (!/\.(?:jpe?g|png|webp|gif)$/i.test(resolved)) return null;
  if (!fs.existsSync(resolved)) return null;
  try {
    if (!fs.statSync(resolved).isFile()) return null;
  } catch {
    return null;
  }
  return resolved;
}

/**
 * Persiste en disco (public/uploads/jania-media) cualquier imagen creativa generada
 * en la consulta web para previsualizarla y descargarla desde el navegador.
 */
export function persistWebGeneratedImage(imgBuffer?: Buffer | null, imgFileName?: string): string | undefined {
  if (!imgBuffer || imgBuffer.length === 0) return undefined;
  const safeBase = (imgFileName || "Diseno_VECY.png").replace(/[^a-zA-Z0-9._-]/g, "_");
  if (process.env.NODE_ENV === "test") {
    return `/uploads/jania-media/${safeBase}`;
  }
  try {
    const mediaDir = path.resolve(process.cwd(), "public/uploads/jania-media");
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }
    const finalName = `${Date.now()}_${safeBase}`;
    fs.writeFileSync(path.join(mediaDir, finalName), imgBuffer);
    return `/uploads/jania-media/${finalName}`;
  } catch (err: any) {
    console.warn("[WebChatService] No se pudo guardar imagen creativa en disco:", err?.message);
    return undefined;
  }
}

export function getJaniaWebAccountId(userId: string): string | undefined {
  return /^web-(?:user|admin)-(\d+)$/.exec(userId)?.[1];
}

export function persistJaniaPrivatePdf(
  pdfBuffer: Buffer | null | undefined,
  pdfFileName: string | undefined,
  ownerUserId: string | undefined,
): string | undefined {
  if (!pdfBuffer?.length || !ownerUserId || pdfBuffer.length > MAX_WEB_ATTACHMENT_BYTES) return undefined;
  const filename = `${randomUUID()}.pdf`;
  if (process.env.NODE_ENV === "test") return `${PRIVATE_ATTACHMENT_URL_PREFIX}${filename}`;
  let diskPath: string | undefined;
  try {
    diskPath = path.join(getPrivateAttachmentsDir(), filename);
    fs.writeFileSync(diskPath, pdfBuffer, { flag: "wx", mode: 0o600 });
    writePrivateAttachmentMeta(filename, {
      ownerUserId,
      sessionId: null,
      originalName: pdfFileName,
      mimeType: "application/pdf",
      ownerOnly: true,
    });
    return `${PRIVATE_ATTACHMENT_URL_PREFIX}${filename}`;
  } catch (err: any) {
    if (diskPath) {
      try { fs.unlinkSync(diskPath); } catch {}
    }
    console.warn("[WebChatService] No se pudo guardar PDF generado en disco:", err?.message);
    return undefined;
  }
}

export function persistWebGeneratedPdf(
  pdfBuffer: Buffer | null | undefined,
  pdfFileName: string | undefined,
  userId: string,
): string | undefined {
  return persistJaniaPrivatePdf(pdfBuffer, pdfFileName, getJaniaWebAccountId(userId));
}

/**
 * Extrae y limpia cualquier tag [STICKER:clave] para la consola web, devolviendo la ruta pública .webp.
 */
export function resolveWebStickerFromReply(
  userMessage: string,
  assistantReply: string,
  userId: string
): { cleanText: string; stickerKey?: string; stickerUrl?: string } {
  const extracted = extractStickerTagFromReply(assistantReply || "");
  if (extracted.stickerKey) {
    const loaded = getJaniaStickerByKey(extracted.stickerKey);
    if (loaded) {
      return {
        cleanText: extracted.cleanText,
        stickerKey: loaded.key,
        stickerUrl: `/assets/stickers/${loaded.filename}`,
      };
    }
  }
  const contextual = selectContextualStickerForDm(userMessage, extracted.cleanText, userId);
  if (contextual) {
    return {
      cleanText: extracted.cleanText,
      stickerKey: contextual.key,
      stickerUrl: `/assets/stickers/${contextual.filename}`,
    };
  }
  return { cleanText: extracted.cleanText };
}

/**
 * Detecta con rigor si el mensaje web es realmente una ficha cruda de publicación comercial
 * (evitando secuestrar consultas legales, financieras, de valoración, de marketing o preguntas sobre cómo publicar/hacer match).
 */
export function detectRawWebListingPost(message: string): { isRawListing: boolean; isRequirement: boolean } {
  const raw = (message || "").trim();
  if (!raw) return { isRawListing: false, isRequirement: false };
  const lower = raw.toLowerCase();

  // Nunca interceptar preguntas, consultas técnicas o explicaciones de VECY/MATCH
  const listingText = raw.replace(/\s*¿?\s*qu[eé]\s+tienes(?:\s+disponible)?\s*\?+\s*$/i, "");
  const hasConsultationIntent =
    /[?¿]/.test(listingText) ||
    /\b(?:c[oó]mo|cu[aá]nto|cu[aá]l|qu[eé]\s+(?:es|son|vale|cuesta|riesgos?|pros|contras|norma)|expl[ií]ca(?:me)?|ens[eé][nñ]a(?:me)?|cu[eé]nta(?:me)?|redacta|hazme|calcula|simula|liquida|audita|revisa|analiza|sondeo|aval[uú]o|acm|minuta|contrato|retroventa|leasing|hipoteca|cap\s*rate|roi|reglamento|propiedad\s+horizontal|chip|predial|idu|rues|pot|sinupot|noticias?|copy|marketing|dinosaurios|40\/20\/40|80\/20|registr(?:ar|o)|publicar|funciona\s+el\s+match)\b/i.test(
      raw
    );
  if (hasConsultationIntent) {
    return { isRawListing: false, isRequirement: false };
  }

  const hasTradeVerb = /\b(?:vendo|se\s+vende|arriendo|se\s+arrienda|alquilo|busco|necesito|ofrezco|requiero|permuto)\b/i.test(lower);
  const hasPropertyType = /\b(?:apto|apartamento|casa|lote|local|bodega|oficina|finca|penthouse|apartaestudio)\b/i.test(lower);
  const hasCommercialDetails =
    /(?:\$|millones|canon|m2|m²|metros|alcobas|habitaciones|ba[nñ]os|parqueaderos?|garajes?|estrato)/i.test(lower);

  const isRequirement = /\b(?:busco|necesito|requiero)\b/i.test(lower);
  return {
    isRawListing: hasTradeVerb && hasPropertyType && hasCommercialDetails,
    isRequirement,
  };
}

/**
 * Ejecuta en paridad 100% con WhatsApp todos los Skills determinísticos de JanIA ($0 COP) para el canal Web.
 */
export async function evaluateWebDeterministicSkills(params: {
  message: string;
  userId: string;
  userName?: string;
  isAdmin?: boolean;
  hasActiveHistory: boolean;
  lastAssistantText?: string;
  formatRawListingGuide?: (args: { userName?: string; isRequirement: boolean }) => string;
  allowDirectListingSaveInTest?: boolean;
}): Promise<WebSkillEvaluationResult> {
  const { message, userId, userName, isAdmin, hasActiveHistory, lastAssistantText, formatRawListingGuide } = params;
  const clean = (message || "").trim();
  if (!clean) return { handled: false };
  if (requiresHumanPredialReview(clean)) return { handled: true, replyText: buildEduardoHandoff("complex-predial") };
  if (requestsLiveConsultation(clean)) return { handled: true, replyText: buildEduardoHandoff("consultation") };

  // 0. Seguimiento instantáneo de trámites asíncronos (radicado TRM-XXXXXX)
  const requestedJobCode = extractAsyncJobCodeFromText(clean);
  if (requestedJobCode || isAsyncJobStatusQuery(clean)) {
    const job = requestedJobCode
      ? await getAsyncTaskStatus(requestedJobCode, userId)
      : await getLatestAsyncTaskForUser(userId);
    if (requestedJobCode || job) {
      return {
        handled: true,
        replyText: formatAsyncTaskStatusReply(job, requestedJobCode || undefined),
        pdfUrl: getOwnedAsyncTaskPdfUrl(job),
        pdfFileName: job?.pdfFileName,
        asyncJobId: job?.jobId,
        asyncTaskType: job?.taskType,
        stickerKey: "ok",
        stickerUrl: "/assets/stickers/jania_ok.webp",
      };
    }
  }

  // 0.5 Guardarraíl estricto Solo Bienes Raíces ($0 COP antes del LLM)
  const nonRealEstateWeb = checkNonRealEstatePrivateAbuse(clean, {
    recentHistoryText: lastAssistantText,
  });
  if (nonRealEstateWeb.isOffTopic) {
    return {
      handled: true,
      replyText: buildNonRealEstateBoundaryReply(nonRealEstateWeb.reason, userName),
      stickerKey: "ok",
      stickerUrl: "/assets/stickers/jania_ok.webp",
    };
  }

  // 1. Guías rápidas Predial / Cédula
  const helpType = isServiceHelpRequest(clean);
  if (helpType === "predial") {
    return { handled: true, replyText: PREDIAL_HELP_TEXT, stickerKey: "ok", stickerUrl: "/assets/stickers/jania_ok.webp" };
  }
  if (helpType === "cedula") {
    return { handled: true, replyText: CEDULA_HELP_TEXT, stickerKey: "ok", stickerUrl: "/assets/stickers/jania_ok.webp" };
  }

  // 1.5 Biblioteca de Tutoriales Interactivos Paso a Paso ($0 COP)
  const tutorialId = !hasCtlTextMarkers(clean) ? detectInteractiveTutorialRequest(clean) : null;
  if (tutorialId) {
    return {
      handled: true,
      replyText: formatInteractiveTutorialReply(tutorialId, userName),
      stickerKey: "ok",
      stickerUrl: "/assets/stickers/jania_ok.webp",
    };
  }

  // 2. Satisfacción / Reseña Google
  const isReviewReq = isExplicitReviewLinkRequest(clean);
  const isOtherToolRequest =
    isIduInquiry(clean) ||
    hasPendingIduSession(userId) ||
    isExplicitCompanyRuesQuery(clean) ||
    isExplicitNotarialLiquidationRequest(clean, userId) ||
    isExplicitGroupAcmRequest(clean) ||
    isExplicitGroupMarketingAuditRequest(clean) ||
    isExplicitCtlStudyRequest(clean) ||
    hasCtlTextMarkers(clean) ||
    isPotUrbanNormRequest(clean) ||
    isFinancialOrTaxSimulationRequest(clean) ||
    isContractMinutaOrAuditRequest(clean, false) ||
    hasContractDraftMarkers(clean) ||
    isPropiedadHorizontalRequest(clean, false) ||
    hasPhDocumentMarkers(clean) ||
    extractAllCedulasForVerification(clean, false).length > 0;

  const satFeedback = isUserSatisfactionOrFeedbackReply(clean, hasActiveHistory, {
    isSatisfactionPromptActive: isAssistantAskingSatisfaction(lastAssistantText),
  });
  if (
    isReviewReq ||
    (!isOtherToolRequest &&
      satFeedback.isSatisfied &&
      (hasActiveHistory ||
        /\b(?:me\s+(?:ha(?:n)?\s+)?gust|me\s+(?:ha(?:n)?\s+)?encant|qued[eé]\s+(?:muy\s+)?satisfech|s[uú]per\s+(?:bien|completo|[uú]til))\b/i.test(clean)))
  ) {
    const invite = buildAutonomousGoogleReviewInvitation(userName, {
      isDirectLinkRequest: isReviewReq,
      constructiveTopic: satFeedback.constructiveTopic,
      isConstructiveFeedback: satFeedback.hasConstructiveSuggestion,
    });
    return {
      handled: true,
      replyText: invite,
      stickerKey: "gracias_ternura",
      stickerUrl: "/assets/stickers/jania_gracias_ternura.webp",
    };
  }

  // 3. Skill 2: Estudio de Títulos SNR (CTL)
  if (hasCtlTextMarkers(clean) || isExplicitCtlStudyRequest(clean)) {
    const ctlCheck = await analyzeCtlFromWhatsAppInput({
      text: clean,
      requesterName: userName,
    });
    if (ctlCheck.isCtlDocument && ctlCheck.report) {
      const pdfUrl = persistWebGeneratedPdf(ctlCheck.pdfBuffer, ctlCheck.pdfFileName, userId);
      const reply = appendGroupSatisfactionClosing(ctlCheck.report.whatsappSummary) +
        (pdfUrl ? `\n\n📥 *Descargar Estudio de Títulos PDF:* ${pdfUrl}` : "");
      return {
        handled: true,
        replyText: reply,
        pdfBuffer: ctlCheck.pdfBuffer,
        pdfFileName: ctlCheck.pdfFileName,
        pdfUrl,
        stickerKey: "mmm",
        stickerUrl: "/assets/stickers/jania_mmm.webp",
      };
    }
    if (ctlCheck.needsMediaGuidance && ctlCheck.responseText) {
      return { handled: true, replyText: ctlCheck.responseText, stickerKey: "ok", stickerUrl: "/assets/stickers/jania_ok.webp" };
    }
  }

  // 4. Skill 3: POT & Norma Urbana Bogotá (SINUPOT / IDECA)
  if (isPotUrbanNormRequest(clean)) {
    const potCheck = await analyzePotUrbanNormFromWhatsAppInput({
      text: clean,
      requesterName: userName,
    });
    if (potCheck.isPotRequest && potCheck.report) {
      const pdfUrl = persistWebGeneratedPdf(potCheck.pdfBuffer, potCheck.pdfFileName, userId);
      const reply = appendGroupSatisfactionClosing(potCheck.responseText) +
        (pdfUrl ? `\n\n📥 *Descargar Concepto POT PDF:* ${pdfUrl}` : "");
      return {
        handled: true,
        replyText: reply,
        pdfBuffer: potCheck.pdfBuffer,
        pdfFileName: potCheck.pdfFileName,
        pdfUrl,
        stickerKey: "mmm",
        stickerUrl: "/assets/stickers/jania_mmm.webp",
      };
    }
    if (potCheck.needsPredioGuidance && potCheck.responseText) {
      return { handled: true, replyText: potCheck.responseText, stickerKey: "ok", stickerUrl: "/assets/stickers/jania_ok.webp" };
    }
  }

  // 5. Skill 4: Simulador Financiero, Hipotecario vs Leasing, Cap Rate / ROI y Tributación
  if (isFinancialOrTaxSimulationRequest(clean)) {
    const finCheck = await analyzeFinancialAndTaxFromWhatsAppInput({
      text: clean,
      requesterName: userName,
      generatePdf: true,
    });
    if (finCheck.isFinancialTaxRequest && finCheck.report) {
      const pdfUrl = persistWebGeneratedPdf(finCheck.pdfBuffer, finCheck.pdfFileName, userId);
      const reply = appendGroupSatisfactionClosing(finCheck.responseText) +
        (pdfUrl ? `\n\n📥 *Descargar Ficha Financiera / Tributaria PDF:* ${pdfUrl}` : "");
      return {
        handled: true,
        replyText: reply,
        pdfBuffer: finCheck.pdfBuffer,
        pdfFileName: finCheck.pdfFileName,
        pdfUrl,
        stickerKey: "mmm",
        stickerUrl: "/assets/stickers/jania_mmm.webp",
      };
    }
    if (finCheck.needsDataGuidance && finCheck.responseText) {
      return { handled: true, replyText: finCheck.responseText, stickerKey: "ok", stickerUrl: "/assets/stickers/jania_ok.webp" };
    }
  }

  // 6. Skill 5: Minutas Jurídicas Personalizadas y Auditoría Contractual
  if (isContractMinutaOrAuditRequest(clean, false) || hasContractDraftMarkers(clean)) {
    const contractCheck = await analyzeContractOrMinutaFromWhatsAppInput({
      text: clean,
      requesterName: userName,
    });
    if (contractCheck.handled && contractCheck.whatsappReply) {
      const pdfBuffer = contractCheck.pdfResult?.pdfBuffer;
      const pdfFileName = contractCheck.pdfResult?.fileName;
      const pdfUrl = persistWebGeneratedPdf(pdfBuffer, pdfFileName, userId);
      const baseText =
        contractCheck.mode === "guidance"
          ? contractCheck.whatsappReply
          : appendGroupSatisfactionClosing(contractCheck.whatsappReply);
      const reply = pdfUrl ? `${baseText}\n\n📥 *Descargar Minuta / Auditoría PDF:* ${pdfUrl}` : baseText;
      return {
        handled: true,
        replyText: reply,
        pdfBuffer,
        pdfFileName,
        pdfUrl,
        stickerKey: "ok",
        stickerUrl: "/assets/stickers/jania_ok.webp",
      };
    }
  }

  // 7. Skill 6: Propiedad Horizontal (Ley 675), RPH / Actas y RNT / Airbnb
  if (isPropiedadHorizontalRequest(clean, false) || hasPhDocumentMarkers(clean)) {
    const phCheck = await analyzePropiedadHorizontalFromWhatsAppInput({
      text: clean,
      requesterName: userName,
    });
    if (phCheck.handled && phCheck.whatsappReply) {
      const pdfBuffer = phCheck.pdfResult?.pdfBuffer;
      const pdfFileName = phCheck.pdfResult?.fileName;
      const pdfUrl = persistWebGeneratedPdf(pdfBuffer, pdfFileName, userId);
      const baseText =
        phCheck.mode === "guidance"
          ? phCheck.whatsappReply
          : appendGroupSatisfactionClosing(phCheck.whatsappReply);
      const reply = pdfUrl ? `${baseText}\n\n📥 *Descargar Concepto PH PDF:* ${pdfUrl}` : baseText;
      return {
        handled: true,
        replyText: reply,
        pdfBuffer,
        pdfFileName,
        pdfUrl,
        stickerKey: "mmm",
        stickerUrl: "/assets/stickers/jania_mmm.webp",
      };
    }
  }

  // 8. IDU Paz y Salvo Valorización Bogotá
  if (isIduInquiry(clean) || hasPendingIduSession(userId)) {
    if (!getJaniaWebAccountId(userId)) return { handled: true, replyText: "Inicia sesión para consultar y recibir tu certificado IDU en privado." };
    let iduCheck: any;
    if (process.env.NODE_ENV !== "test") {
      const iduRace = await runHeavyTaskWithFastRace({
        taskType: "idu",
        userId,
        channel: "web",
        queryLabel: clean.slice(0, 80),
        fastTimeoutMs: DEFAULT_PUPPETEER_FAST_RACE_MS,
        execute: () => executeIduAssistanceFromWhatsApp(clean, userId, true),
      });
      if (iduRace.deferred) {
        return {
          handled: true,
          replyText: iduRace.ackMessage,
          asyncJobId: iduRace.jobId,
          asyncTaskType: "idu",
          stickerKey: "ok",
          stickerUrl: "/assets/stickers/jania_ok.webp",
        };
      }
      iduCheck = iduRace.result;
    } else {
      iduCheck = await executeIduAssistanceFromWhatsApp(clean, userId, true);
    }
    if (iduCheck?.isIduRequest && iduCheck?.reportText) {
      const pdfUrl = persistWebGeneratedPdf(iduCheck.pdfBuffer, iduCheck.pdfFileName, userId);
      const reply = appendGroupSatisfactionClosing(iduCheck.reportText) +
        (pdfUrl ? `\n\n📥 *Descargar Certificado IDU PDF:* ${pdfUrl}` : "");
      return {
        handled: true,
        replyText: reply,
        pdfBuffer: iduCheck.pdfBuffer,
        pdfFileName: iduCheck.pdfFileName,
        pdfUrl,
        stickerKey: "ok",
        stickerUrl: "/assets/stickers/jania_ok.webp",
      };
    }
  }

  // 9. Predial Bogotá (CHIP + Cédula/NIT)
  const looksLikePredialQuery = /\b(?:chip|predial|impuesto\s+predial|shd|hacienda|aaa\d{4})\b/i.test(clean);
  if (looksLikePredialQuery && !getJaniaWebAccountId(userId)) {
    return { handled: true, replyText: "Inicia sesión para consultar y recibir tu factura predial en privado." };
  }
  let predialCheck: any;
  if (process.env.NODE_ENV !== "test" && looksLikePredialQuery) {
    const predialRace = await runHeavyTaskWithFastRace({
      taskType: "predial",
      userId,
      channel: "web",
      queryLabel: clean.slice(0, 80),
      fastTimeoutMs: DEFAULT_PUPPETEER_FAST_RACE_MS,
      execute: () => executePredialAssistanceFromWhatsApp(clean, userId, true),
    });
    if (predialRace.deferred) {
      return {
        handled: true,
        replyText: predialRace.ackMessage,
        asyncJobId: predialRace.jobId,
        asyncTaskType: "predial",
        stickerKey: "ok",
        stickerUrl: "/assets/stickers/jania_ok.webp",
      };
    }
    predialCheck = predialRace.result;
  } else {
    predialCheck = await executePredialAssistanceFromWhatsApp(clean, userId, true);
  }
  if (predialCheck?.isPredialRequest && predialCheck?.reportText) {
    if (predialCheck.handoffRequired) return { handled: true, replyText: predialCheck.reportText };
    const pdfUrl = persistWebGeneratedPdf(predialCheck.pdfBuffer, predialCheck.pdfFileName, userId);
    const reply = appendGroupSatisfactionClosing(predialCheck.reportText) +
      (pdfUrl ? `\n\n📥 *Descargar Factura Predial PDF:* ${pdfUrl}` : "");
    return {
      handled: true,
      replyText: reply,
      pdfBuffer: predialCheck.pdfBuffer,
      pdfFileName: predialCheck.pdfFileName,
      pdfUrl,
      stickerKey: "ok",
      stickerUrl: "/assets/stickers/jania_ok.webp",
    };
  }

  // 10. Verificación de Identidad (CC/CE) y RUES Empresas
  const idItems = extractAllCedulasForVerification(clean, false);
  if (idItems.length > 0 || isExplicitCompanyRuesQuery(clean) || Boolean(getPendingCedulaSession(userId))) {
    if (!getJaniaWebAccountId(userId)) return { handled: true, replyText: "Inicia sesión para hacer esta consulta y mantener el resultado en privado." };
    let idCheck: any;
    if (process.env.NODE_ENV !== "test") {
      const idRace = await runHeavyTaskWithFastRace({
        taskType: isExplicitCompanyRuesQuery(clean) ? "empresa" : "cedula",
        userId,
        channel: "web",
        queryLabel: clean.slice(0, 80),
        fastTimeoutMs: DEFAULT_PUPPETEER_FAST_RACE_MS,
        execute: () =>
          executeIdentityVerificationFromWhatsApp(
            clean,
            true,
            userId,
            idItems.length > 0 ? idItems : undefined
          ),
      });
      if (idRace.deferred) {
        return {
          handled: true,
          replyText: idRace.ackMessage,
          asyncJobId: idRace.jobId,
          asyncTaskType: isExplicitCompanyRuesQuery(clean) ? "empresa" : "cedula",
          stickerKey: "ok",
          stickerUrl: "/assets/stickers/jania_ok.webp",
        };
      }
      idCheck = idRace.result;
    } else {
      idCheck = await executeIdentityVerificationFromWhatsApp(
        clean,
        true,
        userId,
        idItems.length > 0 ? idItems : undefined
      );
    }
    if (idCheck?.isVerificationRequest && idCheck?.reportText) {
      return {
        handled: true,
        replyText: appendGroupSatisfactionClosing(idCheck.reportText),
        stickerKey: "ok",
        stickerUrl: "/assets/stickers/jania_ok.webp",
      };
    }
  }

  // 11. Liquidación Notarial y Registro
  if (isExplicitNotarialLiquidationRequest(clean, userId)) {
    const notarialCheck = await executeNotarialAssistanceFromWhatsApp(clean, userId, true);
    if (notarialCheck.isNotarialRequest && notarialCheck.reportText) {
      return {
        handled: true,
        replyText: appendGroupSatisfactionClosing(notarialCheck.reportText),
        stickerKey: "mmm",
        stickerUrl: "/assets/stickers/jania_mmm.webp",
      };
    }
  }

  // 12. Sondeo Técnico de Mercado / ACM (Urbano, Comercial y Rural Fanegadas/Hectáreas)
  if (isExplicitGroupAcmRequest(clean)) {
    const extracted = extractAcmAttributesFromText(clean);
    if (extracted.zonaOBarrio || extracted.ciudad || extracted.areaM2 || extracted.fanegadas || extracted.hectareas) {
      const acm = await executeEnrichedMarketValuationSurvey({
        zonaOBarrio: extracted.zonaOBarrio || extracted.ciudad || "Chicó",
        ciudad: extracted.ciudad,
        direccionExacta: extracted.direccionExacta,
        tipoInmueble: extracted.tipoInmueble || "apartamento",
        areaM2: extracted.areaM2 ?? 75,
        fanegadas: extracted.fanegadas,
        hectareas: extracted.hectareas,
        estrato: extracted.estrato ?? 5,
        antiguedadAnos: extracted.antiguedadAnos,
        anoConstruccion: extracted.anoConstruccion,
        esRemodelado: extracted.esRemodelado,
        tipoAcabados: extracted.esRemodelado ? "Remodelado" : undefined,
        habitaciones: extracted.habitaciones,
        banos: extracted.banos,
        garajes: extracted.garajes ?? 1,
        administracionCop: extracted.administracionCop,
        tieneTerraza: extracted.tieneTerraza,
        cocinaConIsla: extracted.cocinaConIsla,
        niveles: extracted.niveles,
        rawText: clean,
        userId,
      });
      if (acm?.reporteAcmEstructurado) {
        return {
          handled: true,
          replyText: appendGroupSatisfactionClosing(acm.reporteAcmEstructurado),
          stickerKey: "mmm",
          stickerUrl: "/assets/stickers/jania_mmm.webp",
        };
      }
    }
  }

  // 13. Auditoría de Marketing Inmobiliario (Swap Test + Score /100 + AIDA + ICP)
  if (isExplicitGroupMarketingAuditRequest(clean)) {
    const colonIdx = clean.indexOf(":");
    const listingCopy = colonIdx !== -1 && clean.slice(colonIdx + 1).trim().length >= 15
      ? clean.slice(colonIdx + 1).trim()
      : clean;
    const extractedMeta = extractAcmAttributesFromText(listingCopy);
    const audit = auditPropertyListing(listingCopy);
    const icp = buildRealEstateIcp(
      extractedMeta.tipoInmueble || "apartamento",
      /\barriendo\b/i.test(listingCopy) ? "arriendo" : "venta",
      extractedMeta.zonaOBarrio || extractedMeta.ciudad || "Bogotá",
      0,
      listingCopy
    );
    const mktReport =
      `🎯 *AUDITORÍA DE MARKETING INMOBILIARIO DE ALTO RENDIMIENTO (VECY MATCH)* 🇨🇴\n\n` +
      `• *Puntuación Global:* *${audit.score}/100* ${audit.score >= 80 ? "🌟 (Alta conversión)" : audit.score >= 60 ? "⚠️ (Mejorable)" : "🚨 (Baja diferenciación)"}\n` +
      `• *Swap Test / Clichés:* ${audit.oportunidadesMejora.slice(0, 3).join("; ") || "Excelente originalidad y diferenciación sin clichés"}\n` +
      `• *Fortalezas Clave:* ${audit.fortalezas.slice(0, 3).join("; ") || "Datos técnicos claros"}\n` +
      `• *Perfil de Comprador Ideal (ICP):* ${icp.arquetipo} (${icp.nivelIngresosEstrato})\n\n` +
      `📝 *FICHA TÉCNICA SUGERIDA OPTIMIZADA (MÉTODO AIDA):*\n${audit.fichaOptimizadaSugerida}\n\n` +
      `💡 *Consejo de JanIA:* Publica con barrio exacto, metraje real, alcobas y presupuesto definido para activar nuestro Algoritmo de MATCH (85%-100%).`;
    return {
      handled: true,
      replyText: appendGroupSatisfactionClosing(mktReport),
      stickerKey: "gracias_brillo",
      stickerUrl: "/assets/stickers/jania_gracias_brillo.webp",
    };
  }

  // 13.7 Estudio Creativo Web (flyer / banner / imagen promocional HD 1080x1080 a $0 COP con 1-4 fotos reales y Marca Blanca)
  if (process.env.NODE_ENV !== "test") {
    const {
      isExplicitCreativeImageRequest,
      generateCustomUserCreativeImage,
      getUserRealPropertyPhotos,
      detectWhiteLabelFlyerIntent,
    } = await import("../creativeStudioImageService");
    if (isExplicitCreativeImageRequest(clean)) {
      try {
        const userPhotos = getUserRealPropertyPhotos(userId);
        const wlIntent = detectWhiteLabelFlyerIntent(clean);
        const creativeRes = await generateCustomUserCreativeImage({
          userPrompt: clean,
          title: clean.slice(0, 80),
          userPhotoPaths: userPhotos,
          brandMode: wlIntent.brandMode,
          brandName: wlIntent.brandName,
          contactPhone: wlIntent.contactPhone,
        });
        if (creativeRes?.buffer) {
          const imageUrl = persistWebGeneratedImage(creativeRes.buffer, creativeRes.fileName);
          if (imageUrl) {
            const realNote =
              creativeRes.usedRealPhotoCount && creativeRes.usedRealPhotoCount > 0
                ? `\n📸 Integré *${creativeRes.usedRealPhotoCount} foto(s) real(es)* de tu inmueble.`
                : "";
            const styleNote =
              creativeRes.brandMode === "whitelabel"
                ? `\n🏷️ *Estilo:* Marca Blanca Cero Rastro${wlIntent.brandName ? ` (${wlIntent.brandName})` : ""}.`
                : "";
            return {
              handled: true,
              replyText:
                `🎨 *¡Listo${userName ? `, ${userName}` : ""}!* Diseñé tu pieza gráfica inmobiliaria HD (*1080×1080*) en nuestro Estudio Creativo.${realNote}${styleNote}\n\n` +
                `✨ Ya puedes previsualizarla y descargarla justo debajo de este mensaje para publicarla en WhatsApp, Instagram o Facebook.`,
              imageUrl,
              imageFileName: creativeRes.fileName,
              stickerKey: "gracias_brillo",
              stickerUrl: "/assets/stickers/jania_gracias_brillo.webp",
            };
          }
        }
      } catch (imgErr: any) {
        console.warn("[WebChatService] Error generando pieza creativa en Web:", imgErr?.message);
      }
    }
  }

  // 13.8 Consulta segura de códigos MATCH (#M...) para usuarios no-admin (0% contactos externos)
  if (!isAdmin && isUserMatchCheckRequest(clean)) {
    const matchLookup = await lookupUserMatchesAndFormatReply({
      userId,
      userText: clean,
      displayName: userName,
    });
    return {
      handled: true,
      replyText: matchLookup.reply,
      stickerKey: matchLookup.totalFound > 0 ? "gracias_alegre" : "ok",
      stickerUrl: matchLookup.totalFound > 0 ? "/assets/stickers/jania_gracias_alegre.webp" : "/assets/stickers/jania_ok.webp",
    };
  }

  // 13.9 Guardado directo de Oferta o Demanda completa en Chat Web hacia PostgreSQL + Match >= 85%
  const draftReply = await continueListingClarification({
    userId, userName, displayName: userName, messageText: clean,
  });
  if (draftReply) return { handled: true, replyText: draftReply };

  if (process.env.NODE_ENV !== "test" || params.allowDirectListingSaveInTest) {
    const dmSaveCheck = isDirectDmPropertyOfferOrCompleteDemand(clean, false);
    if (dmSaveCheck.shouldSave || isStandaloneListingLink(clean)) {
      const saveRes = await saveDmListingAndCheckMatches({
        text: clean,
        userId,
        userName,
        displayName: userName,
        reviewBeforeSave: true,
      }).catch(() => ({ saved: false, matches: [] as any[], reply: undefined }));
      if (saveRes.reply) {
        return {
          handled: true,
          replyText: saveRes.reply,
          stickerKey: saveRes.matches.length > 0 ? "gracias_brillo" : "ok",
          stickerUrl: saveRes.matches.length > 0 ? "/assets/stickers/jania_gracias_brillo.webp" : "/assets/stickers/jania_ok.webp",
        };
      }
    }
  }

  // 14. Ficha cruda de publicación comercial en Web -> Orientación amable con plantilla completa para el Match
  const rawListingCheck = detectRawWebListingPost(clean);
  if (rawListingCheck.isRawListing) {
    const isReq = rawListingCheck.isRequirement;
    const reply = await reviewListingForClarification({
      kind: isReq ? "demand" : "offer", userId, userName, messageText: clean, source: "text",
    });
    if (reply) return { handled: true, replyText: reply };
    const guideReply = formatRawListingGuide
      ? formatRawListingGuide({ userName, isRequirement: isReq })
      : `¡Hola${userName ? `, ${userName}` : ""}! 🏡 Con gusto recibo tu ${isReq ? "requerimiento de búsqueda" : "inmueble en oferta"} y puedo ayudarte a revisar qué datos necesita la ficha para buscar coincidencias.\n\n` +
        `Puedes presentar la ficha desde tu cuenta gratuita en nuestro portal (https://vecygroup.com/) o enviarlo en nuestro:\n\n` +
        `👉 *Grupo 1 Oficial: 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴*\n` +
        `🔗 https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6\n\n` +
        `📌 *Plantilla de referencia. Completa los datos que apliquen a tu ficha*\n` +
        (isReq
          ? `📝 *REQUERIMIENTO INMOBILIARIO VECY*\n• Negocio: [Compra o Arriendo]\n• Inmueble: [Apartamento / Casa / Local / Finca]\n• Ciudad y Barrio(s): [Ej. Bogotá: Cedritos, Colina]\n• Presupuesto Máximo: [En COP — en arriendo aclara si es con administración incluida o aparte]\n• Área Mínima o Rango: [En m² o fanegadas/hectáreas]\n• Alcobas exactas (o rango), Baños y Parqueaderos mínimos: [Ej. 3 alcobas, 2 baños, 1 garaje independiente]\n• Obligatorio: [Ej. no primer piso, terraza privada, ascensor, estrato]\n• Deseable / opcional: [Ej. vista verde, cocina abierta]\n• WhatsApp (en línea aparte): [+57 3XX XXX XXXX]`
          : `🏠 *OFERTA INMOBILIARIA VECY*\n• Negocio: [Venta, Arriendo o Permuta]\n• Inmueble: [Apartamento / Casa / Local / Finca]\n• Ciudad y Barrio exacto: [Ej. Bogotá: Santa Bárbara]\n• Precio Venta / Canon Arriendo: [En COP — si es ganga o remate, escríbelo]\n• Administración mensual: [Valor exacto y si va incluida en el canon o aparte]\n• Área Total y Privada: [En m², o fanegadas/hectáreas si es rural]\n• Alcobas, Baños, Parqueaderos (independiente/lineal) y Depósito:\n• Estrato, Antigüedad, Piso y terraza/balcón (aclarar si es privada o comunal):\n• WhatsApp (en línea aparte): [+57 3XX XXX XXXX]`);
    return {
      handled: true,
      replyText: guideReply,
      stickerKey: "ok",
      stickerUrl: "/assets/stickers/jania_ok.webp",
    };
  }

  return { handled: false };
}

/**
 * Construye el contexto conversacional web unificado: memoria de nombre/género/rol persistente,
 * detección de noticias/actualidad para grounding web en vivo, e instrucciones de stickers y honestidad.
 */
export async function buildWebChatLlmContext(params: {
  message: string;
  userId: string;
  registeredName?: string | null;
  hasPreviousMessages: boolean;
}): Promise<{
  resolvedDisplayName: string;
  isFemale: boolean;
  gender: "F" | "M" | "N";
  timeGreeting: string;
  userContextInstruction: string;
  onboardingDirectivesBlock: string;
  needsLiveSearch: boolean;
}> {
  const { message, userId, registeredName, hasPreviousMessages } = params;
  const detectedRole = detectUserBusinessRoleFromText(message);
  if (detectedRole) {
    await setUserBusinessRole(userId, detectedRole, { sourceText: message }).catch(() => {});
  }

  const persisted = await persistIntroducedNameInSession(
    userId,
    message,
    registeredName || undefined
  );

  const timeGreeting = getGreetingByTime();
  const colDateTime = getColombiaDateTimeContext();
  const rawCandidate = persisted.effectiveRawName || registeredName || "";
  const nameInfo = resolveNameAndGender(rawCandidate, timeGreeting);
  const resolvedDisplayName =
    nameInfo.displayName && nameInfo.displayName !== "colega" ? nameInfo.displayName : "";

  const isRegistered = Boolean(registeredName);
  const onboarding = await buildSessionOnboardingDirectives(userId);
  const onboardingDirectivesBlock = [
    onboarding.contextRoleDirective,
    onboarding.context402040Directive,
    onboarding.contextOwnerDirective,
  ]
    .filter(Boolean)
    .join("\n");

  const genderLabel =
    nameInfo.gender === "F"
      ? "Femenino (usa trato femenino: estimada, bienvenida)"
      : nameInfo.gender === "M"
        ? "Masculino (usa trato masculino: estimado, bienvenido)"
        : "Neutro / aún no confirmado (no asumas género masculino ni femenino)";

  const userContextInstruction = isRegistered
    ? `\n\n[INFORMACIÓN DEL USUARIO EN SESIÓN WEB]:\n- Estado: REGISTRADO EN VECY BIENES RAÍCES ✅\n- Nombre resuelto: "${resolvedDisplayName || registeredName}" (Género gramatical detectado: ${genderLabel})\n- Hoy en Bogotá: ${colDateTime.fullFormatted} (${timeGreeting})\n- Conversación en curso: ${hasPreviousMessages ? "SÍ (no repitas saludos iniciales ni el nombre en cada frase)" : "NO (primer turno: saluda con calidez por su nombre)"}\n`
    : `\n\n[INFORMACIÓN DEL VISITANTE WEB]:\n- Estado: ${resolvedDisplayName ? `IDENTIFICADO EN CHAT COMO "${resolvedDisplayName}" ✅` : "VISITANTE AÚN SIN NOMBRE EN EL CHAT"}\n- Género gramatical detectado: ${genderLabel}\n- Hoy en Bogotá: ${colDateTime.fullFormatted} (${timeGreeting})\n- Conversación en curso: ${hasPreviousMessages ? "SÍ (mantén la continuidad sin repetir saludos)" : "NO (primer mensaje)"}\n- INSTRUCCIÓN:\n  1. ${resolvedDisplayName ? `Ya sabes que se llama "${resolvedDisplayName}"; trátalo(a) de tú con ese nombre de forma orgánica sin volver a preguntarle cómo se llama.` : `Si aún no conoces su nombre, saluda con calidez ("${timeGreeting}") y pregunta brevemente con quién tienes el gusto de hablar para llamarlo(a) por su nombre y adaptar tu género gramatical.`}\n  2. Invítalo(a) con sutileza cuando aporte valor a registrarse gratis en https://vecygroup.com/ (KYC Ultra-Light) para guardar historial y publicar ilimitadamente.\n`;

  const needsLiveSearch = /\b(?:noticias?|actualidad|hoy|2025|2026|tendencias?|tasas?\s+de\s+inter[eé]s|banrep|banco\s+de\s+la\s+rep[uú]blica|d[oó]lar|trm|uvt|salario\s+m[ií]nimo|dane|camacol|fedelonjas|inflaci[oó]n|ipc|mercado\s+mundial|global)\b/i.test(
    message
  );

  return {
    resolvedDisplayName,
    isFemale: nameInfo.isFemale,
    gender: nameInfo.gender,
    timeGreeting,
    userContextInstruction,
    onboardingDirectivesBlock,
    needsLiveSearch,
  };
}
