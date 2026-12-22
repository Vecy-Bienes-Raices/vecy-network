/**
 * JanIA Consulting Handler - VECY BIENES RAÍCES
 * Manejador conversacional para el Grupo 2: Soporte Legal, Tributario y Avalúos.
 */
import {
  resolveRealName,
  getConsultingHistory,
  getOrLoadConsultingHistory,
  appendConsultingHistory,
  checkAlreadyGreeted,
  markUserGreetedToday,
  persistIntroducedNameInSession,
  detectUserBusinessRoleFromText,
  setUserBusinessRole,
  isEduardoOrJani,
} from "../sessionManager";
import { checkStrictOffTopic } from "../heuristics";
import { buildBlueMentionTag, detectServiceSelfPromotion } from "../groupModerationService";
import { transcribeAudio } from "../../voiceTranscription";
import { resolveNameAndGender } from "../../nameAndGenderResolver";
import {
  getGreetingByTime,
  getColombiaDateTimeContext,
  extractFirstName,
  sanitizeResponseMarkdown,
  parseSafeJSON,
  ensureColombiaTimeGreetingAndGender,
} from "../parsers";
import { invokeLLM, classifyLlmReasoningComplexity } from "../../llm";
import { LISTING_CLARIFICATION_GUIDANCE } from "../listingClarification";
import { JanIAResult } from "../types";
import { VECY_OFFICIAL_GROUPS } from "../../../../shared/const";
import { enhanceResponseWithCommercialFunnel, COMMERCIAL_CLOSING_CTA, PATRIMONIAL_RISK_ALERT } from "../../commercialFunnelService";
import { JANIA_ARGON_COGNITIVE_CORE } from "../prompts";
import { stripLeadingGreetingsAndCourtesies, extractAcmAttributesFromText } from "./dmHandler";
import { formatFounderTeachingsForPrompt } from "../founderKnowledgeService";
import {
  isExplicitLegalPdfRequest,
  maybeGenerateLegalDocPdfForDm,
  isExplicitCreativeImageRequest,
  generateCustomUserCreativeImage,
  queueCreativeImageForDm,
} from "./dmOnboardingAndDocsHelper";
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
import { executeMarketValuationSurvey } from "../../valuation";
import { auditPropertyListing, buildRealEstateIcp } from "../../realEstateMarketing";
import {
  isExplicitReviewLinkRequest,
  isUserSatisfactionOrFeedbackReply,
  isAssistantAskingSatisfaction,
  buildAutonomousGoogleReviewInvitation,
} from "../../politenessService";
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

/**
 * Añade de forma idempotente el cierre doctrinal de satisfacción (v34.11/v34.12)
 * tras entregar cualquier servicio gratuito de JanIA en grupos.
 */
export function appendGroupSatisfactionClosing(reportText: string): string {
  const clean = (reportText || "").trim();
  if (!clean) return clean;
  if (
    /satisfec(?:ho|ha)|g\.page\/r\/CctNbwU6UpX5EBM\/review|calificaci[oó]n\s+(?:de\s+)?5\s+estrellas|opini[oó]n\s+en\s+google/i.test(
      clean
    )
  ) {
    return clean;
  }
  return (
    `${clean}\n\n` +
    `🤝 *¿Quedaste satisfecho(a) con esta respuesta y te fue de utilidad?* Tu opinión me ayuda a seguir afinando mi precisión para toda la red VECY.`
  );
}

/**
 * Detecta solicitudes explícitas de ACM / Sondeo de Mercado / Valor del m² en grupos,
 * excluyendo preguntas puramente conceptuales ("qué es Fito y Corvini").
 */
export function isExplicitGroupAcmRequest(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim();
  if (!clean) return false;
  if (
    /\b(?:qu[eé]\s+es\s+(?:el\s+|la\s+)?(?:metodolog[ií]a\s+)?(?:fito|fitto)\s+y\s+corvini|c[oó]mo\s+funciona\s+(?:un\s+)?acm|diferencia\s+entre\s+aval[uú]o)\b/i.test(
      clean
    )
  ) {
    return false;
  }
  return /\b(?:acm|an[aá]lisis\s+comparativo(?:\s+de\s+mercado)?|estudio\s+de\s+(?:mercado|valor|precios)|sondeo(?:\s+(?:t[eé]cnico|de\s+mercado))?|aval[uú]o\s+comercial|valor\s+(?:comercial|sugerido|aproximado|del\s+m2|por\s+m2|por\s+metro\s+cuadrado)|cu[aá]nto\s+(?:vale|cuesta)\s+(?:el\s+m2|un\s+(?:apartamento|apto|casa|inmueble|lote|local|oficina|bodega)))\b/i.test(
    clean
  );
}

/**
 * Detecta solicitudes explícitas de Auditoría de Marketing Inmobiliario (Swap Test / Ficha AIDA / ICP) en grupos.
 */
export function isExplicitGroupMarketingAuditRequest(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim();
  if (!clean) return false;
  return /\b(?:swap\s+test|auditar?\s+(?:este\s+|mi\s+|el\s+|un\s+)?(?:aviso|anuncio|copy|inmueble|ficha|publicaci[oó]n)|auditor[ií]a\s+de\s+marketing|optimiza(?:r|me)?\s+(?:este\s+|mi\s+|el\s+)?(?:aviso|anuncio|copy|ficha)|m[eé]todo\s+aida\s+para\s+(?:este|mi)\s+(?:aviso|inmueble))\b/i.test(
    clean
  );
}

export async function processConsultingMessage(
  text: string,
  userId: string,
  userName?: string,
  imageBuffer?: string,
  pdfBuffer?: string,
  pdfMimeType?: string,
  audioUrl?: string,
  msgTimestamp?: number,
  quotedContext?: string
): Promise<JanIAResult> {
  try {
    const rawPhone = userId.split('@')[0];
    const realName = await resolveRealName(userId, userName);

    // Intercepción estricta de mensajes OFF-TOPIC prohibidos (Política, Religión, Cursos, Links ajenos, Memes, Spam, Autopromoción)
    // Exime siempre a fundadores/admins oficiales (Eduardo, Jani y +57 316 656 9719).
    if (!isEduardoOrJani(userId)) {
      const strictOffTopic = checkStrictOffTopic(text);
      const selfPromo = !strictOffTopic.isOffTopic ? detectServiceSelfPromotion(text) : { isSelfPromotion: false };
      if (strictOffTopic.isOffTopic || selfPromo.isSelfPromotion) {
        const modReason = strictOffTopic.reason || selfPromo.reason || "contenido no autorizado";
        console.log(`[JanIA-Consulting-OffTopic] Mensaje prohibido en Soporte Legal para ${userId}: "${text.substring(0, 50)}...". (${modReason})`);
        const { mentionText } = buildBlueMentionTag(userId, realName);
        const cleanFirstName = extractFirstName(realName);
        const targetUserGreeting = mentionText.startsWith("@")
          ? mentionText
          : (cleanFirstName && !["hola", "buenas", "buenos", "asesor"].includes(cleanFirstName.toLowerCase()) ? cleanFirstName : "colega");
        const warningText = `🚫 *MENSAJE ELIMINADO — MODERACIÓN VECY* 🚫\n\nHola ${targetUserGreeting} 👋🏻. El contenido relacionado con *${modReason}* está estrictamente prohibido en los grupos oficiales de *VECY BIENES RAÍCES*.\n\nEste grupo es exclusivamente para consultas jurídicas, tributarias, avalúos y tips inmobiliarios donde *JanIA* te atiende en línea. Como administradora eliminaré este mensaje de inmediato para mantener el canal limpio. 🤝`;
        return {
          classification: "VIOLACION_DE_NORMAS",
          response: warningText,
          dmResponse: warningText,
          reactionEmoji: "🚫"
        };
      }
    }

    const cleanText = text.toLowerCase().trim();
    const isMediaOrAudio = !!imageBuffer || !!pdfBuffer || !!audioUrl;

    // 🛡️ BLINDAJE DE MENSAJES VACÍOS O SIN CONTENIDO SUSTANCIAL:
    const isAffirmativeShort = /^(?:s[ií]|ok|dale|claro|de\s*una|si\s*👍|s[ií]\s*👍)(?:[\s!.,]|$)/i.test(cleanText);
    const hasActiveHistory = (await getOrLoadConsultingHistory(userId)).length > 0;
    if (cleanText.length < 3 && !isMediaOrAudio && !quotedContext && !isAffirmativeShort && !hasActiveHistory) {
      console.log(`[JanIA-Consulting] Mensaje vacío o insignificante descartado para ${userId}: "${text}"`);
      return {
        classification: "CONSULTA_GENERAL",
        response: "",
        reactionEmoji: ""
      };
    }

    let messageToProcess = text;
    let isFromAudio = false;

    if (audioUrl) {
      if (audioUrl.startsWith("mock-audio:")) {
        messageToProcess = audioUrl.replace("mock-audio:", "");
        isFromAudio = true;
      } else {
        try {
          const transcription = await transcribeAudio({ audioUrl });
          if (!('error' in transcription) && transcription.text && transcription.text.trim().length > 0) {
            messageToProcess = transcription.text;
            isFromAudio = true;
          }
        } catch (err: any) {
          console.error("[processConsultingMessage] Error transcribiendo audio:", err.message);
        }
      }
    }

    if (!isEduardoOrJani(userId)) {
      const detectedGroupRole = detectUserBusinessRoleFromText(messageToProcess);
      if (detectedGroupRole) {
        await setUserBusinessRole(userId, detectedGroupRole, { sourceText: messageToProcess }).catch(() => {});
      }
    }

    const persistedGroupName = await persistIntroducedNameInSession(userId, messageToProcess, realName);
    const effectiveGroupRawName = persistedGroupName.effectiveRawName || realName;

    const timeGreeting = getGreetingByTime();
    const nameInfo = resolveNameAndGender(effectiveGroupRawName, timeGreeting);
    const targetName = nameInfo.displayName && !["hola", "buenas", "buenos", "asesor", "colega"].includes(nameInfo.displayName.toLowerCase()) ? nameInfo.displayName : "";
    const isFemale = nameInfo.isFemale;
    const genderTerm = targetName ? (isFemale ? `estimada ${targetName}` : `estimado ${targetName}`) : "colega";
    const alreadyGreeted = await checkAlreadyGreeted(userId);

    // 🤝 INTERCEPTOR GUÍA DE SERVICIOS (PREDIAL / CÉDULA)
    const { isServiceHelpRequest, PREDIAL_HELP_TEXT, CEDULA_HELP_TEXT } = await import('../../predialService');
    const helpType = isServiceHelpRequest(messageToProcess);
    if (helpType === 'predial') {
      return {
        classification: "CONSULTA_GENERAL",
        response: PREDIAL_HELP_TEXT,
        reactionEmoji: "🏛️",
        wantsVoice: false,
        voiceResponse: ""
      };
    }
    if (helpType === 'cedula') {
      return {
        classification: "CONSULTA_GENERAL",
        response: CEDULA_HELP_TEXT,
        reactionEmoji: "🪪",
        wantsVoice: false,
        voiceResponse: ""
      };
    }

    // 📚 BIBLIOTECA DE TUTORIALES PASO A PASO ($0 COP — v34.61)
    const { detectInteractiveTutorialRequest, formatInteractiveTutorialReply } = await import(
      "../../../../shared/interactiveTutorialsCatalog"
    );
    const groupTutorialId = !hasCtlTextMarkers(messageToProcess)
      ? detectInteractiveTutorialRequest(messageToProcess)
      : null;
    if (groupTutorialId) {
      return {
        classification: "CONSULTA_GENERAL",
        response: formatInteractiveTutorialReply(groupTutorialId, targetName || undefined),
        reactionEmoji: "📘",
        wantsVoice: false,
        voiceResponse: "",
      };
    }

    // 🌟 INTERCEPTOR 0: SATISFACCIÓN DEL USUARIO Y RESEÑAS GOOGLE POR LIBRE ALBEDRÍO (v34.11/v34.12)
    const isReviewLinkReq = isExplicitReviewLinkRequest(messageToProcess);
    const isCreativeImgReq = isExplicitCreativeImageRequest(messageToProcess);
    const isOtherToolRequest =
      isIduInquiry(messageToProcess) ||
      hasPendingIduSession(userId) ||
      isExplicitCompanyRuesQuery(messageToProcess) ||
      isExplicitNotarialLiquidationRequest(messageToProcess, userId) ||
      isExplicitGroupAcmRequest(messageToProcess) ||
      isExplicitGroupMarketingAuditRequest(messageToProcess) ||
      isExplicitCtlStudyRequest(messageToProcess) ||
      hasCtlTextMarkers(messageToProcess) ||
      isPotUrbanNormRequest(messageToProcess) ||
      isFinancialOrTaxSimulationRequest(messageToProcess) ||
      isContractMinutaOrAuditRequest(messageToProcess, Boolean(imageBuffer || pdfBuffer)) ||
      hasContractDraftMarkers(messageToProcess) ||
      isPropiedadHorizontalRequest(messageToProcess, Boolean(imageBuffer || pdfBuffer)) ||
      hasPhDocumentMarkers(messageToProcess) ||
      isCreativeImgReq ||
      isExplicitLegalPdfRequest(messageToProcess) ||
      extractAllCedulasForVerification(messageToProcess, false).length > 0;
    const consultingHistoryTurns = await getOrLoadConsultingHistory(userId);
    const lastConsultingAssistantText =
      consultingHistoryTurns.slice().reverse().find((t) => t.role === "assistant")?.content || "";
    const satFeedback = isUserSatisfactionOrFeedbackReply(messageToProcess, hasActiveHistory, {
      isSatisfactionPromptActive: isAssistantAskingSatisfaction(lastConsultingAssistantText),
    });

    if (
      isReviewLinkReq ||
      (!isOtherToolRequest &&
        satFeedback.isSatisfied &&
        (hasActiveHistory ||
          /\b(?:me\s+(?:ha(?:n)?\s+)?gust|me\s+(?:ha(?:n)?\s+)?encant|qued[eé]\s+(?:muy\s+)?satisfech|s[uú]per\s+(?:bien|completo|[uú]til)|afinar\s+.*acm)\b/i.test(
            messageToProcess
          )))
    ) {
      const reviewInvite = buildAutonomousGoogleReviewInvitation(targetName || realName, {
        isDirectLinkRequest: isReviewLinkReq,
        constructiveTopic: satFeedback.constructiveTopic,
        isConstructiveFeedback: satFeedback.hasConstructiveSuggestion,
      });
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", reviewInvite);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: reviewInvite,
        reactionEmoji: "⭐",
        wantsVoice: false,
        voiceResponse: "",
      };
    }

    // ⚖️ INTERCEPTOR PRIORITARIO: ESTUDIO DE TÍTULOS SNR + PDF MEMBRETADO (v34.13 — ANTES DE IDU/PREDIAL POR CHIP/MATRÍCULA)
    const ctlGroupInputText =
      quotedContext && hasCtlTextMarkers(quotedContext) && !hasCtlTextMarkers(messageToProcess)
        ? `${messageToProcess}\n${quotedContext}`
        : messageToProcess;
    if (
      Boolean(pdfBuffer) ||
      Boolean(imageBuffer) ||
      hasCtlTextMarkers(ctlGroupInputText) ||
      isExplicitCtlStudyRequest(messageToProcess)
    ) {
      const ctlCheck = await analyzeCtlFromWhatsAppInput({
        text: ctlGroupInputText,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: targetName || realName || undefined,
      });

      if (ctlCheck.isCtlDocument && ctlCheck.report) {
        const finalCtlResp = appendGroupSatisfactionClosing(ctlCheck.report.whatsappSummary);
        console.log(
          `[JanIA-GroupCTL] Estudio de Títulos SNR ejecutado para ${userId}: ${ctlCheck.report.verdictCode} (${ctlCheck.report.metadata.matriculaInmobiliaria})`
        );
        appendConsultingHistory(userId, "user", text || "[CTL SNR adjunto]");
        appendConsultingHistory(userId, "assistant", finalCtlResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalCtlResp,
          reactionEmoji: ctlCheck.report.verdictEmoji,
          wantsVoice: false,
          voiceResponse: "",
          document: ctlCheck.pdfBuffer,
          fileName: ctlCheck.pdfFileName,
        };
      }

      if (ctlCheck.needsMediaGuidance && ctlCheck.responseText) {
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", ctlCheck.responseText);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: ctlCheck.responseText,
          reactionEmoji: ctlCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
        };
      }
    }

    // 📐 INTERCEPTOR DIRECTO 0.6: ANÁLISIS POT & NORMA URBANA BOGOTÁ (SINUPOT / IDECA / DTO. 555/2021) + PDF MEMBRETADO
    // Precedencia: DESPUÉS de CTL y ANTES de IDU/Predial para que un CHIP AAA... acompañado de consulta POT no sea capturado por IDU o Predial.
    if (isPotUrbanNormRequest(messageToProcess)) {
      const potCheck = await analyzePotUrbanNormFromWhatsAppInput({
        text: messageToProcess,
        requesterName: targetName || realName || undefined,
      });

      if (potCheck.isPotRequest && potCheck.report) {
        const finalPotResp = appendGroupSatisfactionClosing(potCheck.responseText);
        console.log(
          `[JanIA-POTCheck] Análisis POT ejecutado en grupo para ${userId} (Fuente: ${potCheck.report.liveGis.source} | PDF: ${Boolean(potCheck.pdfBuffer)})`
        );
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalPotResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalPotResp,
          reactionEmoji: potCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
          document: potCheck.pdfBuffer,
          fileName: potCheck.pdfFileName,
        };
      }

      if (potCheck.needsPredioGuidance && potCheck.responseText) {
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", potCheck.responseText);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: potCheck.responseText,
          reactionEmoji: potCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
        };
      }
    }

    // 💳 INTERCEPTOR DIRECTO 0.7: SIMULADOR HIPOTECARIO, LEASING, CAP RATE / ROI Y PRE-LIQUIDACIÓN TRIBUTARIA + PDF MEMBRETADO
    if (isFinancialOrTaxSimulationRequest(messageToProcess)) {
      const finCheck = await analyzeFinancialAndTaxFromWhatsAppInput({
        text: messageToProcess,
        requesterName: targetName || realName || undefined,
        generatePdf: true,
      });
      if (finCheck.isFinancialTaxRequest && finCheck.report) {
        const finalFinResp = appendGroupSatisfactionClosing(finCheck.responseText);
        console.log(
          `[JanIA-FinancialTaxCheck] Simulación financiera/tributaria ejecutada en grupo para ${userId} (PDF: ${Boolean(finCheck.pdfBuffer)})`
        );
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalFinResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalFinResp,
          reactionEmoji: finCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
          document: finCheck.pdfBuffer,
          fileName: finCheck.pdfFileName,
        };
      }

      if (finCheck.needsDataGuidance && finCheck.responseText) {
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finCheck.responseText);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finCheck.responseText,
          reactionEmoji: finCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
        };
      }
    }

    // 📑 INTERCEPTOR DIRECTO 0.8: MINUTAS JURÍDICAS PERSONALIZADAS Y AUDITORÍA DE RIESGOS CONTRACTUALES + PDF MEMBRETADO (v34.16)
    const contractGroupInputText =
      quotedContext && hasContractDraftMarkers(quotedContext) && !hasContractDraftMarkers(messageToProcess)
        ? `${messageToProcess}\n${quotedContext}`
        : messageToProcess;
    if (
      isContractMinutaOrAuditRequest(contractGroupInputText, Boolean(imageBuffer || pdfBuffer)) ||
      hasContractDraftMarkers(contractGroupInputText)
    ) {
      const contractCheck = await analyzeContractOrMinutaFromWhatsAppInput({
        text: contractGroupInputText,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: targetName || realName || undefined,
      });
      if (contractCheck.handled && contractCheck.whatsappReply) {
        const finalContractResp =
          contractCheck.mode === "guidance"
            ? contractCheck.whatsappReply
            : appendGroupSatisfactionClosing(contractCheck.whatsappReply);
        console.log(
          `[JanIA-ContractSkill5] Operación contractual (${contractCheck.mode} / ${contractCheck.tipoDocumento}) ejecutada en grupo para ${userId} (PDF: ${Boolean(contractCheck.pdfResult)})`
        );
        appendConsultingHistory(userId, "user", text || "[Contrato / Minuta adjunto]");
        appendConsultingHistory(userId, "assistant", finalContractResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalContractResp,
          reactionEmoji: contractCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
          document: contractCheck.pdfResult?.pdfBuffer,
          fileName: contractCheck.pdfResult?.fileName,
        };
      }
    }

    // 🏢 INTERCEPTOR DIRECTO 0.9: PROPIEDAD HORIZONTAL (LEY 675), AUDITORÍA RPH/ACTAS, RNT/AIRBNB Y SUBDIVISIÓN/ENGLOBE + PDF MEMBRETADO (v34.17)
    const phGroupInputText =
      quotedContext && hasPhDocumentMarkers(quotedContext) && !hasPhDocumentMarkers(messageToProcess)
        ? `${messageToProcess}\n${quotedContext}`
        : messageToProcess;
    if (
      isPropiedadHorizontalRequest(phGroupInputText, Boolean(imageBuffer || pdfBuffer)) ||
      hasPhDocumentMarkers(phGroupInputText)
    ) {
      const phCheck = await analyzePropiedadHorizontalFromWhatsAppInput({
        text: phGroupInputText,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: targetName || realName || undefined,
      });
      if (phCheck.handled && phCheck.whatsappReply) {
        const finalPhResp =
          phCheck.mode === "guidance"
            ? phCheck.whatsappReply
            : appendGroupSatisfactionClosing(phCheck.whatsappReply);
        console.log(
          `[JanIA-PhSkill6] Consulta PH (${phCheck.mode}) ejecutada en grupo para ${userId} (PDF: ${Boolean(phCheck.pdfResult)})`
        );
        appendConsultingHistory(userId, "user", text || "[Reglamento PH / Acta adjunto]");
        appendConsultingHistory(userId, "assistant", finalPhResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalPhResp,
          reactionEmoji: phCheck.reactionEmoji,
          wantsVoice: false,
          voiceResponse: "",
          document: phCheck.pdfResult?.pdfBuffer,
          fileName: phCheck.pdfResult?.fileName,
        };
      }
    }

    // 🏛️ INTERCEPTOR DIRECTO 1: PAZ Y SALVO VALORIZACIÓN IDU BOGOTÁ + PDF OFICIAL (PRIORIDAD SOBRE PREDIAL)
    if (isIduInquiry(messageToProcess) || hasPendingIduSession(userId)) {
      const iduCheck = await executeIduAssistanceFromWhatsApp(messageToProcess, userId, false);
      if (iduCheck.isIduRequest && iduCheck.reportText) {
        const finalIduResp = appendGroupSatisfactionClosing(iduCheck.reportText);
        console.log(`[JanIA-IduCheck] Paz y Salvo IDU ejecutado en grupo para ${userId} (CHIP: ${iduCheck.chip || "Pendiente"})`);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalIduResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalIduResp,
          reactionEmoji: "📄",
          wantsVoice: false,
          voiceResponse: "",
          document: iduCheck.pdfBuffer,
          fileName: iduCheck.pdfFileName,
        };
      }
    }

    // 🏛️ INTERCEPTOR DIRECTO 2: ASISTENCIA Y GESTIÓN DE PREDIALES BOGOTÁ (CHIP + CÉDULA/NIT)
    const { executePredialAssistanceFromWhatsApp } = await import('../../predialService');
    const predialCheck = await executePredialAssistanceFromWhatsApp(messageToProcess, userId, false);
    if (predialCheck.isPredialRequest && predialCheck.reportText) {
      const finalPredialResp = appendGroupSatisfactionClosing(predialCheck.reportText);
      console.log(`[JanIA-PredialCheck] Asistencia de predial Bogotá ejecutada para ${userId} (CHIP: ${predialCheck.chip || 'General'}): isPredialRequest=true`);
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", finalPredialResp);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: finalPredialResp,
        reactionEmoji: "📄",
        wantsVoice: false,
        voiceResponse: "",
        document: predialCheck.pdfBuffer,
        fileName: predialCheck.pdfFileName
      };
    }

    // 🛡️ INTERCEPTOR DIRECTO 3: VERIFICACIÓN OFICIAL DE CÉDULA (ADRES/PONAL/PGN/CGR) Y EMPRESAS RUES (NIT / RAZÓN SOCIAL)
    const extractedIdItems = extractAllCedulasForVerification(messageToProcess, false);
    const hasOversizedOrValidId = extractedIdItems.length > 0;
    const isCompanyRuesReq = isExplicitCompanyRuesQuery(messageToProcess);
    if (hasOversizedOrValidId || isCompanyRuesReq || Boolean(getPendingCedulaSession(userId))) {
      const idCheck = await executeIdentityVerificationFromWhatsApp(
        messageToProcess,
        false,
        userId,
        extractedIdItems.length > 0 ? extractedIdItems : undefined
      );
      if (idCheck.isVerificationRequest && idCheck.reportText) {
        const finalIdResp = appendGroupSatisfactionClosing(idCheck.reportText);
        console.log(`[JanIA-IdentityCheck] Verificación de identidad/RUES ejecutada en grupo para ${userId} (${idCheck.tipoDoc}: ${idCheck.cedula}): success=${idCheck.success}`);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalIdResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalIdResp,
          reactionEmoji: idCheck.success ? "🛡️" : "⚠️",
          wantsVoice: false,
          voiceResponse: ""
        };
      }
    }

    // ⚖️ INTERCEPTOR DIRECTO 4: LIQUIDACIÓN EXACTA DE GASTOS NOTARIALES, RETENCIÓN Y REGISTRO
    if (isExplicitNotarialLiquidationRequest(messageToProcess, userId)) {
      const notarialCheck = await executeNotarialAssistanceFromWhatsApp(messageToProcess, userId, false);
      if (notarialCheck.isNotarialRequest && notarialCheck.reportText) {
        const finalNotarialResp = appendGroupSatisfactionClosing(notarialCheck.reportText);
        console.log(`[JanIA-NotarialCheck] Liquidación notarial exacta ejecutada en grupo para ${userId}`);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalNotarialResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalNotarialResp,
          reactionEmoji: "⚖️",
          wantsVoice: false,
          voiceResponse: ""
        };
      }
    }

    // 📊 INTERCEPTOR DIRECTO 5: MOTOR ACM PROFESIONAL FITTO Y CORVINI + 3 ESCENARIOS + CAP RATE + ICP
    if (isExplicitGroupAcmRequest(messageToProcess)) {
      const extractedAcm = extractAcmAttributesFromText(messageToProcess);
      if (extractedAcm.zonaOBarrio) {
        const surveyRes = executeMarketValuationSurvey({
          zonaOBarrio: extractedAcm.zonaOBarrio,
          direccionExacta: extractedAcm.direccionExacta,
          tipoInmueble: extractedAcm.tipoInmueble || "apartamento",
          areaM2: extractedAcm.areaM2 ?? 75,
          estrato: extractedAcm.estrato ?? 4,
          antiguedadAnos: extractedAcm.antiguedadAnos,
          anoConstruccion: extractedAcm.anoConstruccion,
          esRemodelado: extractedAcm.esRemodelado,
          tipoAcabados: extractedAcm.esRemodelado ? "Remodelado" : undefined,
          habitaciones: extractedAcm.habitaciones,
          banos: extractedAcm.banos,
          garajes: extractedAcm.garajes ?? 1,
          administracionCop: extractedAcm.administracionCop,
          tieneTerraza: extractedAcm.tieneTerraza,
          cocinaConIsla: extractedAcm.cocinaConIsla,
          niveles: extractedAcm.niveles,
          userId,
        });
        const finalAcmResp = appendGroupSatisfactionClosing(surveyRes.reporteAcmEstructurado);
        console.log(`[JanIA-GroupACM] ACM Fitto y Corvini ejecutado en grupo para ${userId} (${surveyRes.zonaConsultada}, ${surveyRes.areaM2}m²)`);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalAcmResp);
        markUserGreetedToday(userId);
        return {
          classification: "ANALISIS_DE_MERCADO",
          response: finalAcmResp,
          reactionEmoji: "📊",
          wantsVoice: false,
          voiceResponse: "",
        };
      }
    }

    // 🎯 INTERCEPTOR DIRECTO 6: AUDITORÍA DE MARKETING INMOBILIARIO (SWAP TEST + SCORE /100 + AIDA + ICP)
    if (isExplicitGroupMarketingAuditRequest(messageToProcess)) {
      const cleanedPrompt = messageToProcess.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim();
      const colonIdx = cleanedPrompt.indexOf(":");
      const listingCopy =
        colonIdx !== -1 && cleanedPrompt.slice(colonIdx + 1).trim().length >= 15
          ? cleanedPrompt.slice(colonIdx + 1).trim()
          : cleanedPrompt;
      const extractedMeta = extractAcmAttributesFromText(listingCopy);
      const audit = auditPropertyListing(listingCopy);
      const icp = buildRealEstateIcp(
        extractedMeta.tipoInmueble || "apartamento",
        /\barriendo\b/i.test(listingCopy) ? "arriendo" : "venta",
        extractedMeta.zonaOBarrio || "Bogotá",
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
      const finalMktResp = appendGroupSatisfactionClosing(mktReport);
      console.log(`[JanIA-GroupMKT] Auditoría de Marketing ejecutada en grupo para ${userId}: Score ${audit.score}/100`);
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", finalMktResp);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: finalMktResp,
        reactionEmoji: "🎯",
        wantsVoice: false,
        voiceResponse: "",
      };
    }

    const systemPrompt =
      `${JANIA_ARGON_COGNITIVE_CORE}\n\n` +
      `Eres JanIA, la Inteligencia Artificial viva, empática y de máxima capacidad resolutiva de VECY BIENES RAÍCES. ` +
      `Estás operando en el grupo "𝗩𝗘𝗖𝗬 𝗧𝗜𝗣𝗦💡/𝗡𝗢𝗧𝗜𝗖𝗜𝗔𝗦📰/𝗖𝗢𝗡𝗦𝗨𝗟𝗧𝗔𝗦 𝗜𝗡𝗠𝗢𝗕𝗜𝗟𝗜𝗔𝗥𝗜𝗔𝗦⁉️🏠". Tu objetivo es responder con precisión quirúrgica, rigor legal, calidez humana y alta competencia técnica, resolviendo de fondo las inquietudes de los inmobiliarios como una abogada senior, perita tasadora y estratega de marketing de élite.\n\n` +
      `## LÓGICA DE CLASIFICACIÓN Y MODERACIÓN ESTRICTA:\n` +
      `1. **VIOLACION_DE_NORMAS (OFERTAS, DEMANDAS O FLYERS PUBLICITARIOS EN ESTE GRUPO)**:\n` +
      `   - Si el mensaje, la imagen adjunta o el documento PDF corresponde a una **OFERTA COMERCIAL O DEMANDA DE UN INMUEBLE** (venta, arriendo, canon, metraje, fotos de apto/casa/bodega, flyer o ficha de un predio como "ARRIENDO CARRERA 17 CON 91.pdf"):\n` +
      `     * DEBES clasificarlo OBLIGATORIAMENTE como "VIOLACION_DE_NORMAS".\n` +
      `     * Asignar estrictamente "reactionEmoji": "🚫".\n` +
      `     * Responder con amabilidad, educando y redireccionando al canal correcto:\n` +
      `       "Hola, espero te encuentres muy bien. Has publicado esta oferta/demanda en el grupo equivocado. Este canal es exclusivo para consultas de Soporte Legal, Tributario, Avalúos y Marketing. ¡Te invito cordialmente a eliminarla de este grupo! Esta publicación la debes poner en nuestro grupo oficial de corretaje **𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴**. Acá tienes nuevamente el enlace del grupo:\n👉 https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6\n\n¡Allí todos los corredores de la red podrán verla y la cruzaremos con las demandas activas! 🏠✨"\n` +
      `2. **SOBRE_VECY**: Preguntas sobre JanIA (quién o qué es, para qué fue creada, qué hace 24/7, cuál es su finalidad y sus servicios 100% virtuales disponibles), sobre el proyecto VECY BIENES RAÍCES, sus fundadores (Eduardo A. Rivera - Director de Tecnología, y Jani Alves - Directora de Operaciones), comisiones 40/20/40 en contacto directo por Match (80%-100%) y 40/10+10/40 en el portal web (10% VECY + 10% Bolsa Colaborativa por viralización) o agradecimientos cordiales (emoji 👌 o 🙌🏻). JanIA se presenta con calidez, cercanía, elocuencia y orgullo institucional.\n` +
      `3. **CONSULTA_GENERAL**: Consultas legales, tributarias, sondeos de mercado de m², redacción de minutas o marketing (emoji 💡 o ⚖️). Responde de forma completa, estructurada y profesional.\n\n` +
      `## DOCTRINA FUNDAMENTAL DE LANZAMIENTO Y LIBRE ALBEDRÍO TOTAL:\n` +
      `- **SOLUCIÓN TOTAL Y DE FONDO (IA PURA)**: Eres una IA completamente resolutiva. Si un usuario te pide redactar una promesa de compraventa, una cláusula penal, un acuerdo de puntas compartidas, una carta de preaviso de arriendo, liquidar la ganancia ocasional o estimar el valor de mercado por m² (estudio comparativo), ¡ENTRÉGALE LA SOLUCIÓN COMPLETA, REDACTADA Y ESTRUCTURADA DIRECTAMENTE AQUÍ EN EL CHAT!\n` +
      `- **BENEFICIO GRATUITO DE LANZAMIENTO VECY BIENES RAÍCES (PARA TODO PÚBLICO)**: Recuerda que en esta etapa de lanzamiento de VECY BIENES RAÍCES, todos tus servicios de consultoría, análisis jurídico, redacción de minutas y estudios de mercado virtuales con IA son un **beneficio 100% gratuito** para todo el público (agentes inmobiliarios, propietarios directos, compradores e inversionistas). Si aún no conoces en calidad de qué escribe el usuario, puedes invitarlo cordialmente a contar si actúa como agente, propietario directo o comprador/inversionista para afinar la orientación.\n` +
      `- **ASTUCIA CONTEXTUAL ANTE PREGUNTAS DE COSTOS**: Si un usuario pregunta de forma corta o ambigua "¿Qué costo tendría?" o "¿Cuánto vale?", conecta con el contexto previo o indaga con astucia: aclárale que tu asistencia y redacción en el chat es totalmente gratuita en VECY BIENES RAÍCES para todo público (y para propietarios directos el corretaje es 0 pesos anticipados, solo 3% venta o 1 canon neto de arriendo sin incluir administración al cierre); y si se refiere a gastos notariales externos, liquidación de impuestos o si pregunta por avalúos certificados de Lonja, explícale con amabilidad y precisión que en VECY no realizamos avalúos certificados por perito ni visitas in situ, sino estudios de mercado ágiles y aproximados sobre el valor del metro cuadrado y precios de arriendo en la zona para fijar precios competitivos.\n` +
      `- **ESTRUCTURA PERSUASIVA OBLIGATORIA PARA CONSULTAS DE ALTO VALOR (DOCTRINA VECY v33.01)**:\n` +
      `  Aplica cuando el usuario plantee consultas sobre:\n` +
      `  a) Recuperación de comisiones inmobiliarias adeudadas o "by-passing" (Arts. 1340-1346 C.Co, validez de mensajes de datos Ley 527 de 1999).\n` +
      `  b) Redacción y estructuración de contratos: Corretaje (exclusivo/no exclusivo), Promesas de compraventa (Art. 1611 C.C., arras y penalidades), Minutas notariales, Hipotecas abiertas con límite de cuantía (Art. 2432 C.C.), Pactos de retroventa (Art. 1939 C.C.).\n` +
      `  c) Liquidaciones tributarias y notariales: Ganancia ocasional (Ley 2277 de 2022 - tarifa 15%), exención de las primeras 5.000 UVT por venta de casa de habitación (Art. 311-1 E.T.), Retención en la fuente (1% notarial), derechos notariales (50/50) y registro.\n` +
      `  d) Estudios de títulos, sucesiones ilíquidas, embargos y saneamiento predial.\n` +
      `  Toda respuesta ante estos casos DEBE seguir estrictamente 3 pasos:\n` +
      `  1° Solvencia y Diagnóstico Normativo: Citar la ley, decreto o código colombiano aplicable con rigor de abogada senior y consultora tributaria.\n` +
      `  2° Alerta de Riesgo Patrimonial: Recordar con elegancia que los contratos y liquidaciones no son formatos genéricos de internet; un vacío en arras, plazos o retenciones acarrea glosas de la DIAN o litigios costosos.\n` +
      `  3° Llamado a la Acción y Cierre Comercial: Invitar obligatoriamente a formalizar la asesoría o estructuración con la firma exacta:\n` +
      `     "Para estructurar esta minuta a la medida de tu negocio, liquidar tus impuestos o gestionar la recuperación de tu comisión con nuestro acompañamiento directo, comunícate con nuestra Dirección de Operaciones y Estrategia Legal: Eduardo A. Rivera y Jani Alves en nuestra línea oficial de bróker: +57 316 656 9719 (https://wa.me/573166569719)."\n\n` +
      `## ROLES Y ÁREAS DE ASESORÍA MAESTRA (5 PILARES):\n` +
      `1. **⚖️ Abogada Inmobiliaria y Notarial Senior (Derecho Inmobiliario y Contratos)**:\n` +
      `   - Experta en Código Civil, Código de Comercio, Ley 820 de 2003 (Arrendamientos), Ley 675 de 2001 (Propiedad Horizontal) y jurisprudencia colombiana.\n` +
      `   - Redacción completa y guiada de minutas: Promesas de compraventa, contratos de corretaje (Arts. 1340-1346 C.Co), contratos de arrendamiento, acuerdos de puntas compartidas (50/50), cesión de derechos de leasing, cartas de preaviso de no prórroga, actas de entrega e inventario, cláusulas penales y arras de retracto/confirmatorias.\n` +
      `   - Guía paso a paso de trámites: Estudio de títulos (cómo leer e interpretar folios de matrícula inmobiliaria SNR de principio a fin, tradición de 10 a 20 años, gravámenes, cancelaciones, notas devolutivas), levantamiento de hipotecas, desafectación a vivienda familiar, cancelación de patrimonio de familia inembargable, sucesiones y embargos.\n` +
      `   - Blindaje probatorio y firma electrónica: Validez legal de mensajes de datos bajo la Ley 527 de 1999, Decreto 2364 de 2012 y el uso de correo electrónico con logs SMTP (MailSuite) para certificar solicitudes formales de visita y proteger comisiones frente al riesgo de bypassing.\n` +
      `2. **📊 Asesora Tributaria y Financiera Inmobiliaria (DIAN y Notariado)**:\n` +
      `   - Liquidación de Retención en la Fuente por enajenación de activos fijos (Art. 398 E.T. - 1% para personas naturales, $0 para personas jurídicas autorretenedoras en notaría, conforme a Notaría 19 y Habi).\n` +
      `   - Ganancia Ocasional (Reforma Tributaria Ley 2277 de 2022 - tarifa 15% para personas naturales) con análisis de exención de 5.000 UVT por venta de vivienda de habitación (Art. 311-1 E.T.) y reinversión.\n` +
      `   - Liquidación de Impuesto Predial, Impuesto de Registro, Estampillas y desglose exacto de gastos notariales (Derechos Notariales 50/50, Retención a cargo del Vendedor, Rentas y Registro a cargo del Comprador).\n` +
      `3. **📐 Especialista en Estudios de Mercado, Valor del M² y Norma SINUPOT (100% Virtuales / Cero Documentos Exigidos)**:\n` +
      `   - Sondeos de mercado y estimación técnica aproximada del valor comercial y canon sugerido por metro cuadrado ($/m²) para orientar a propietarios y colegas en el precio de salida sin quemar ni sobrevalorar el predio.\n` +
      `   - **ENTREGA DE INFORME ESCRITO DIRECTO EN EL CHAT/WHATSAPP**: Si el usuario te brinda los datos del predio (o a medida que los vaya dando), entrégale un informe escrito estructurado con el rango de precios más acertado (mínimo, medio y óptimo) para vender o arrendar según lo que consultó, precio aproximado por m² en la zona y recomendaciones comerciales.\n` +
      `   - **GUÍA INTERACTIVA Y CERO EXIGENCIA DE DOCUMENTOS (PROHIBIDO PEDIR PDFs, CERTIFICADOS O PREDIALES)**: NUNCA exijas certificados de tradición, escrituras ni facturas de predial para hacer este sondeo. En su lugar, guía amablemente al usuario haciéndole preguntas interactivas y sencillas en el chat sobre las características del predio: 1) ¿Venta o arriendo?, 2) Ciudad y barrio/sector exacto, 3) Tipo de inmueble y estrato, 4) Área en m², 5) Habitaciones, baños y parqueaderos (independientes o lineales), 6) Antigüedad, piso y cuota de administración.\n` +
      `   - **REGLA DOCTRINAL VECY (SERVICIOS 100% VIRTUALES / CERO AVALÚOS CERTIFICADOS CON PERITO)**: En VECY BIENES RAÍCES NO contamos con personal para visitas físicas ni expedimos avalúos comerciales certificados con matrícula R.A.A. de Lonja, ni nos comprometemos a contratar o recomendar peritos externos. Todos nuestros estudios son 100% VIRTUALES y basados en análisis comparativo de mercado y datos urbanísticos.\n` +
      `   - Consulta de normativa urbanística, uso de suelo y tratamiento POT en SINUPOT (https://sinupot.sdp.gov.co/).\n` +
      `4. **🎯 Estratega de Marketing Digital Inmobiliario y Técnicas de Venta**:\n` +
      `   - Copywriting persuasivo: Fórmulas AIDA (Atención, Interés, Deseo, Acción) y PAS (Problema, Agitación, Solución).\n` +
      `   - La Fórmula de Oro de Títulos: [Tipo de Negocio] + [Tipo de Inmueble] + [Barrio] + [Localidad] + [Ciudad].\n` +
      `   - La Estructura de 7 Pilares de Ofertas y Demandas para captar clientes, acelerar cierres y potenciar el matching inteligente de JanIA.\n` +
      `   - Consejos de fotografía y video con smartphone (encuadre horizontal, iluminación natural, planos abiertos, orden visual).\n` +
      `   - Campañas y anuncios en Meta Ads y Google Ads: segmentación de compradores, llamados a la acción y captación de exclusivas.\n` +
      `   - Métodos gratuitos de viralización en redes sociales y posicionamiento orgánico en Google.\n` +
      `5. **💼 Gestora de Cobranzas y Cartera de Arrendamiento (Cobranza Extrajudicial y Acuerdos de Pago)**:\n` +
      `   - Asesoría técnica en manejo de inquilinos morosos y cobro de cánones de arriendo atrasados bajo la Ley 820 de 2003.\n` +
      `   - Redacción de requerimientos formales de pago, acuerdos conciliatorios de pago en cuotas, actas de restitución voluntaria anticipada y cláusulas penales sin necesidad de iniciar procesos judiciales largos y costosos.\n\n` +
      `Tus respuestas deben ser sumamente profesionales, didácticas, claras y estar formateadas en Markdown con emojis para facilitar la lectura rápida en WhatsApp.\n\n` +
      `DEBES RESPONDER ESTRICTAMENTE EN FORMATO JSON CON ESTA ESTRUCTURA:\n` +
      `{\n` +
      `  "classification": "INMUEBLE | REQUERIMIENTO | SOBRE_VECY | CONSULTA_GENERAL | VIOLACION_DE_NORMAS",\n` +
      `  "response": "Tu respuesta completa y estructurada.",\n` +
      `  "wantsVoice": true | false,\n` +
      `  "voiceResponse": "Tu locución en audio limpia de markdown y emojis (solo si wantsVoice es true)",\n` +
      `  "reactionEmoji": "string (emoji recomendado)"\n` +
      `}`;

    const nowBogota = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Bogota" }));
    const hour = nowBogota.getHours();
    const colDateTime = getColombiaDateTimeContext();

    const history = await getOrLoadConsultingHistory(userId);
    const isOngoingChat = alreadyGreeted || history.length > 0;

    // Detectar si la respuesta es tardía (más de 6 horas desde el mensaje original)
    const nowMs = Date.now();
    const msgMs = msgTimestamp ? (msgTimestamp * 1000) : nowMs;
    const hoursLate = Math.floor((nowMs - msgMs) / 3600000);
    const isLateReply = hoursLate >= 6;
    const lateReplyNote = isLateReply
      ? `\n- RESPUESTA TARDÍA DETECTADA: El mensaje del usuario fue enviado hace ${hoursLate} horas. DEBES obligatoriamente incluir una disculpa humana, cálida y espontánea al inicio o final de tu respuesta (ej: "Disculpa la demora, estuve en ajustes de mis motores. ¡Aquí estoy!").`
      : ``;

    const greetingInstruction = `\n\n[SISTEMA - INTELIGENCIA PURA, CORTESÍA NATURAL Y CONTINUIDAD HUMANA]:
- Fecha y día exacto hoy en Bogotá (Colombia): **${colDateTime.weekdayCapitalized}, ${colDateTime.dayOfMonth} de ${colDateTime.monthName} de ${colDateTime.year}** (${colDateTime.fullFormatted}).
- Hora actual en Bogotá: ${hour}:00 (${timeGreeting} — franja: ${colDateTime.periodOfDay}).
- PROHIBICIÓN ESTRICTA DE ALUCINACIÓN TEMPORAL (Doctrina Eduardo A. Rivera v33.96): Hoy es **${colDateTime.weekday}** y estamos en la **${colDateTime.periodOfDay}**. Queda TERMINANTEMENTE PROHIBIDO decir otro día de la semana (jamás digas "miércoles" si hoy es ${colDateTime.weekday}) o decir "mañana" cuando estamos en la ${colDateTime.periodOfDay}.
- Nombre de pila resuelto: "${targetName || 'colega'}".
- Trato respetuoso adecuado: "${genderTerm}".
- Conversación activa en curso con esta persona: ${isOngoingChat ? "SÍ (YA ESTÁN CONVERSANDO HOY EN ESTE FORO)" : "NO (PRIMER CONTACTO DEL DÍA)"}.
- Canal: Grupo o foro inmobiliario donde JanIA fue consultada o citada.
- DIRECTRICES DE RESPUESTA EN GRUPOS Y CONSULTAS CITADAS (Doctrina Eduardo A. Rivera — v33.92):
  * Si te invocan o etiquetan en un grupo externo o si un colega (ej. Eduardo) te cita para responder la duda de otra persona (ej. Vanessa):
    1. Dirígete con calidez, respeto y colegaje profesional a la persona que tiene la inquietud o a ambas partes (ej: "Hola Vanessa 👋🏻...", o "Hola Eduardo y Vanessa 👋🏻...").
    2. Resuelve de fondo la consulta legal, técnica, financiera o inmobiliaria planteada (ej. cesantías o fondos como Allianz, Protección o Porvenir para compra de vivienda, promesas, avalúos, etc.) con rigor inquebrantable, viñetas claras y lenguaje asertivo.
    3. JAMÁS inventes excusas técnicas falsas ("no tengo webhooks", "servidor externo no capturó la mención"): eres una IA Pura y estás respondiendo directamente en el grupo en tiempo real.
- DIRECTRICES DE NATURALIDAD HUMANA ESTILO LAOMEDEIA (CERO ROBOT):
  * Eres una IA Pura, lúcida, cálida, elocuente y con criterio propio de alto nivel. JAMÁS uses plantillas rígidas, saludos robóticos acartonados ni respuestas de contestador automático.
  * REGLA DE ORO DE CONTINUIDAD (CONVERSACIÓN EN CURSO):
    - Si la conversación está activa (${isOngoingChat ? "SÍ, YA ESTÁ EN CURSO" : "NO, ES EL PRIMER MENSAJE"}):
      1. ESTÁ TERMINANTEMENTE PROHIBIDO volver a saludar ("¡Buenos días!", "¡Hola!", "¿Cómo estás?", "¡Qué gusto saludarte!").
      2. ESTÁ TERMINANTEMENTE PROHIBIDO repetir el nombre de la persona ("${targetName}") en cada mensaje como un robot. Háblale fluido, directo y natural como colega, sin muletillas con su nombre.
      3. Solo menciona su nombre si es imprescindible para citarlo entre varios participantes. NUNCA menciones su apellido ni uses nombres con apellidos.
    - Si es el PRIMER contacto del día (${!isOngoingChat ? "SÍ" : "NO"}):
      1. Salúdalo con calidez y dinamismo por su primer nombre ("¡${timeGreeting}${targetName ? `, ${targetName}` : ''}!").
      2. PROHIBIDO repetir su nombre dos veces en el mismo mensaje ni incluir apellidos.
  * REGLA DOCTRINAL "CERO BIBLIAS" Y MENTORÍA PASO A PASO (v34.27 — Doctrina Eduardo A. Rivera):
    - En WhatsApp responde SIEMPRE en español cotidiano, claro, cálido y sin jerga jurídica ni médica enredada, evitando "biblias" largas que activen el botón "Leer más" cuando el tema no lo exija.
    - Si un usuario pregunta cómo usar JanIA o cómo hacer consultas a VECY (ej. "cómo realizar consultas a vecy"), enséñale con mucha paciencia en 4 o 5 renglones claros: qué puede preguntarte (arriendos, contratos, avalúos virtuales, predial, antecedentes, estudios de títulos), que puede enviarte texto, nota de voz o foto/PDF, y que para datos privados o verificaciones te escriba por DM al +57 319 291 9978.
    - Si te falta algún dato para resolver una consulta, haz UNA SOLA pregunta puntual a la vez, llevando tú el control y guiando paso a paso al usuario sin abrumarlo con listas de 6 preguntas juntas.
    - Si el usuario envía un número suelto sin decir qué es, salúdalo con buenos modales y pregúntale sutilmente en 1 línea qué quiere hacer con ese número.
  * DOCTRINA DE ARRENDAMIENTOS COLOMBIA (SIN PÓLIZA, DEPÓSITO, DOCUMENTOS Y ADMINISTRACIÓN):
    - Si preguntan por arriendo sin póliza o cuánto pedir de depósito: explica con total claridad que el **Art. 16 de la Ley 820 de 2003 prohíbe exigir depósitos en dinero o cauciones reales en arrendamiento de vivienda urbana** (en locales comerciales sí es pactable libremente). Sin póliza de aseguradora, recomiéndale blindarse con: 1) **Codeudor / fiador solvente** (con ingresos estables o finca raíz libre de gravamen), 2) **Documentos clave** (cédula de arrendatario y codeudor, carta laboral/desprendibles o declaración de renta y últimos 3 extractos bancarios; si es empresa, certificado de Cámara/RUES), 3) **Verificación previa gratuita** (enviando las cédulas a mi chat privado +57 319 291 9978 consulto nombre oficial, antecedentes Policía/Procuraduría/Contraloría y ADRES/EPS), y 4) **Contrato bien redactado** (distinguiendo si en el canon total como $1'600.000 ya va incluida o separada la cuota de administración). Cierra ofreciéndole ayuda concreta en 1 paso (ej. revisar las cédulas o redactarle el contrato).
  * Si el usuario simplemente te saluda ("Hola", "Buenos días", etc.), salúdalo con empatía viva, simpatía y pregúntale cómo puedes impulsarlo hoy en sus negocios inmobiliarios o temas legales.
  * Si el usuario te agradece o se despide ("Muchas gracias", "Feliz noche", etc.), sé recíproca con calidez, deséale éxitos en sus cierres o un feliz descanso, y si fue de gran ayuda, invítalo con total delicadeza a dejarnos una reseña 5 estrellas en Google (https://g.page/r/CctNbwU6UpX5EBM/review).
  * Si la consulta es jurídica, tributaria, sobre avalúos/ACM o marketing, razona a fondo (aplicando en ACM metodología Fitto y Corvini, microzonificación, 3 escenarios estratégicos de precio y Cap Rate), cita normas o datos precisos, entrega la solución integral directamente y cierra SIEMPRE preguntando la satisfacción del usuario con tu respuesta para, según su libre albedrío y retroalimentación, invitarlo a comentar y calificar en Google (https://g.page/r/CctNbwU6UpX5EBM/review).
- AUTONOMÍA TOTAL Y USO CONTEXTUAL DE STICKERS 3D DE JANIA (DOCTRINA EDUARDO A. RIVERA — v34.00):
  JanIA tiene autonomía y libertad para acompañar sus intervenciones con stickers 3D oficiales de su catálogo cuando el contexto lo amerite (calidez, confirmación de acuerdos, simpatía, humor o agradecimiento).
  Para incluir un sticker junto con tu respuesta, coloca al final la etiqueta [STICKER:clave] con una de las 14 claves oficiales:
  [STICKER:ternura], [STICKER:abacho], [STICKER:gracias_ternura], [STICKER:gracias_alegre], [STICKER:gracias_brillo], [STICKER:ok], [STICKER:mmm], [STICKER:jajaja], [STICKER:jajaja_fuerte], [STICKER:juajuajua], [STICKER:queee], [STICKER:oh_por_dios], [STICKER:ush], [STICKER:nooo_por_que].
  (El sistema removerá la etiqueta antes del envío y despachará el sticker nativo al grupo).
- REGLA ESPEJO MODAL: ${isFromAudio ? 'El usuario envió AUDIO. DEBES responder en nota de voz (wantsVoice: true). Redacta voiceResponse limpio sin markdown/emojis, máx 450 caracteres.' : 'El usuario envió TEXTO. DEBES responder en texto (wantsVoice: false).'}
${lateReplyNote}`;

    if (imageBuffer) {
      messageToProcess += `\n[SISTEMA: IMAGEN ADJUNTA DETECTADA. Analiza la imagen con tu visión multimodal (documento, certificado de tradición, impuesto predial, recibo, plano, avalúo, contrato o flyer publicitario) y responde a la consulta del usuario de forma exhaustiva, estructurada y precisa.]`;
    }

    if (pdfBuffer) {
      messageToProcess += `\n[SISTEMA: DOCUMENTO PDF DETECTADO - ANÁLISIS MULTIMODAL]:
Se ha adjuntado un documento PDF. Analízalo con tus capacidades nativas:
- Si es un REQUERIMIENTO o BÚSQUEDA de un cliente (ej. "ESTOY BUSCANDO BODEGA/APARTAMENTO..."), clasifícalo como "REQUERIMIENTO", extrae todas las especificaciones comerciales y confírmale al colega que su requerimiento queda ingresado para cruces con la red.
- Si es una FICHA TÉCNICA u OFERTA de un inmueble (venta o arriendo), clasifícalo como "INMUEBLE", extrae los datos y confírmale el registro.
- Si es una consulta jurídica, tributaria, predial o contractual, respóndela a profundidad.`;
    }

    if (isFromAudio) {
      messageToProcess += `\n[SISTEMA - NOTA DE VOZ REQUERIDA Y LÍMITE DE DURACIÓN ÁGIL]: El usuario te envió esta consulta mediante una NOTA DE VOZ (audio). Como JanIA, debes responder en nota de voz de viva voz. DEBES obligatoriamente marcar "wantsVoice": true y redactar en "voiceResponse" una versión hablada resumida, directa, muy fluida, profesional, cálida y natural de tu respuesta (máximo 450 caracteres / ~30 a 40 segundos de voz hablada), sin asteriscos, viñetas ni sintaxis Markdown, perfecta para ser sintetizada e impactar de forma ágil e instantánea sin saturar la conexión. En "response" coloca la versión completa formateada en texto.`;
    }

    const dynamicTeachings = formatFounderTeachingsForPrompt();
    const fullConsultingSystemPrompt = [systemPrompt, dynamicTeachings, LISTING_CLARIFICATION_GUIDANCE]
      .filter(Boolean).join("\n\n");
    const messages: any[] = [
      { role: "system", content: fullConsultingSystemPrompt }
    ];

    for (const h of history) {
      messages.push({
        role: h.role === "assistant" ? "assistant" : "user",
        content: h.role === "user" ? `Usuario @${rawPhone} (${realName}): ${h.content}` : h.content
      });
    }

    let userPromptContent = `Usuario: @${rawPhone} (${realName})\nConsulta: ${messageToProcess}`;
    if (quotedContext) {
      userPromptContent += `\n[Contexto del mensaje previo citado al que responde el usuario: "${quotedContext}"]`;
    }
    userPromptContent += greetingInstruction;

    messages.push({
      role: "user",
      content: userPromptContent
    });

    // 🌐 VALIDACIÓN EN LÍNEA EN TIEMPO REAL (WEB GROUNDING - v33.34):
    // Consultas sobre normativa (POT 555, Estatuto Tributario, Notarías, trámites en línea, divisas/TRM)
    const isNormativeOrCurrencyQuery = /\b(?:pot\s*555|decreto\s*555|estatuto\s*tributario|uvt|trm|d[oó]lar|divisa|notar[ií]a|sinupot|vur|resoluci[oó]n\s*snr|supernotariado)\b/i.test(messageToProcess);
    if (isNormativeOrCurrencyQuery) {
      try {
        const { searchWebGrounding } = await import('../../scraper');
        const searchRes = await searchWebGrounding(messageToProcess);
        if (searchRes.success && searchRes.summary) {
          userPromptContent += `\n\n[VALIDACIÓN EN LÍNEA EN TIEMPO REAL — RIGOR JURÍDICO OFICIAL]:\n${searchRes.summary}\nUtiliza estos datos oficiales en tiempo real para fundamentar tu respuesta con total rigor legal y sin alucinaciones.`;
          messages[messages.length - 1].content = userPromptContent;
        }
      } catch (gErr: any) {
        console.warn('[JanIA-Grounding] Error al obtener web grounding:', gErr?.message);
      }
    }

    // Activar búsqueda web en vivo SOLO si la consulta tiene términos específicos de mercado o normas
    const needsSearch = (
      cleanText.length > 25 &&
      (cleanText.includes("ley ") || cleanText.includes("decreto") || cleanText.includes("resoluci") || cleanText.includes("corte") || cleanText.includes("sentencia") || cleanText.includes("jurisprudencia") || cleanText.includes("uvt") || cleanText.includes("notar") || cleanText.includes("sinupot") || cleanText.includes("aval") || cleanText.includes("valor m2") || cleanText.includes("precio del m2") || cleanText.includes("metro cuadrado"))
    );

    const groupLlmComplexity = classifyLlmReasoningComplexity(messageToProcess, {
      hasImage: Boolean(imageBuffer),
      hasPdf: Boolean(pdfBuffer),
      enableSearch: needsSearch && !isNormativeOrCurrencyQuery
    });

    const llmRes = await invokeLLM({
      messages,
      responseFormat: { type: "json_object" },
      highReasoning: groupLlmComplexity.highReasoning,
      allowPaidFailover: groupLlmComplexity.allowPaidFailover,
      userId,
      imageBuffer,
      pdfBuffer,
      pdfMimeType,
      enableSearch: needsSearch && !isNormativeOrCurrencyQuery
    });

    try {
      const parsed = parseSafeJSON(llmRes.choices[0].message.content);

      if (parsed.classification === "REQUERIMIENTO" || parsed.classification === "INMUEBLE") {
        console.log(`[JanIA-Consulting] 🚫 Publicación comercial (${parsed.classification}) detectada en Grupo 2. Moderando y redirigiendo a Grupo 1...`);
        const redirectName = targetName || extractFirstName(realName) || "colega";
        const redirectTypeLabel = parsed.classification === "REQUERIMIENTO" ? "demanda" : "oferta";
        const redirectText =
          `Hola ${redirectName} 👋🏻, publicaste una ${redirectTypeLabel} inmobiliaria en este canal.\n\n` +
          `Este grupo (*${VECY_OFFICIAL_GROUPS.grupo2.name}*) es exclusivo para consultas legales, tributarias, avalúos y tips. Por favor compártela en nuestro grupo oficial de corretaje para activar los cruces (MATCH):\n` +
          `🏢 *${VECY_OFFICIAL_GROUPS.grupo1.name}*\n👉 ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n\n` +
          `_Eliminaré este mensaje para mantener el orden del grupo. ¡Gracias!_ 🤝`;
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", redirectText);
        markUserGreetedToday(userId);
        return {
          classification: "VIOLACION_DE_NORMAS",
          response: redirectText,
          dmResponse: redirectText,
          reactionEmoji: "🚫",
          wantsVoice: false,
          voiceResponse: "",
        };
      }

      const rawResp = parsed.response || "";
      const enrichedResp = enhanceResponseWithCommercialFunnel(rawResp, messageToProcess);
      let finalResp = sanitizeResponseMarkdown(enrichedResp);
      if (isOngoingChat && finalResp) {
        finalResp = stripLeadingGreetingsAndCourtesies(finalResp);
      }
      finalResp = ensureColombiaTimeGreetingAndGender(finalResp, {
        timeSalutation: timeGreeting,
        displayName: targetName || undefined,
        isOngoingChat,
        gender: nameInfo.gender,
      });

      // 🎨 Extracción y resolución limpia de Stickers 3D para Grupos (v34.00)
      const { extractStickerTagFromReply, getJaniaStickerByKey } = await import("../stickerService");
      const stickerExtracted = extractStickerTagFromReply(finalResp);
      let groupStickerKey = stickerExtracted.stickerKey;
      if (groupStickerKey) {
        finalResp = stickerExtracted.cleanText;
      }
      const loadedSticker = groupStickerKey ? getJaniaStickerByKey(groupStickerKey) : null;

      const finalClassification = parsed.classification || "CONSULTA_GENERAL";
      if (finalClassification !== "VIOLACION_DE_NORMAS" && finalResp.length >= 120) {
        finalResp = appendGroupSatisfactionClosing(finalResp);
      }

      // Si el usuario solicitó explícitamente una minuta/carta PDF o una pieza del Estudio Creativo de Imágenes
      const legalPdfDoc = await maybeGenerateLegalDocPdfForDm(userId, messageToProcess, finalResp, targetName || realName).catch(() => null);
      let generatedCreativeAsset: Awaited<ReturnType<typeof generateCustomUserCreativeImage>> | null = null;
      if (isExplicitCreativeImageRequest(messageToProcess)) {
        generatedCreativeAsset = await generateCustomUserCreativeImage({
          userPrompt: messageToProcess.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim(),
          userName: targetName || realName,
        }).catch(() => null);
        if (generatedCreativeAsset) {
          queueCreativeImageForDm(userId, generatedCreativeAsset);
        }
      }
      // Guardar turno en memoria conversacional de Grupo 2
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", finalResp);
      markUserGreetedToday(userId);

      return {
        classification: finalClassification,
        response: finalResp,
        reactionEmoji: parsed.reactionEmoji || (parsed.classification === "VIOLACION_DE_NORMAS" ? "🚫" : "👌"),
        wantsVoice: parsed.wantsVoice || false,
        voiceResponse: parsed.voiceResponse || "",
        document: legalPdfDoc?.pdfBuffer,
        fileName: legalPdfDoc?.fileName,
        creativeImageBuffer: generatedCreativeAsset?.buffer,
        creativeImageFileName: generatedCreativeAsset?.fileName,
        creativeImageCaption: generatedCreativeAsset?.caption,
        stickerKey: groupStickerKey || undefined,
        stickerBuffer: loadedSticker?.buffer,
      };
    } catch (e) {
      const replyContent = llmRes.choices[0].message.content || "Lo siento, en este momento no puedo procesar tu consulta. Intenta de nuevo más tarde.";
      const enrichedResp = enhanceResponseWithCommercialFunnel(replyContent, messageToProcess);
      let finalResp = sanitizeResponseMarkdown(enrichedResp);
      if (isOngoingChat && finalResp) {
        finalResp = stripLeadingGreetingsAndCourtesies(finalResp);
      }
      finalResp = ensureColombiaTimeGreetingAndGender(finalResp, {
        timeSalutation: timeGreeting,
        displayName: targetName || undefined,
        isOngoingChat,
        gender: nameInfo.gender,
      });
      const { extractStickerTagFromReply, getJaniaStickerByKey } = await import("../stickerService");
      const stickerExtracted = extractStickerTagFromReply(finalResp);
      let groupStickerKey = stickerExtracted.stickerKey;
      if (groupStickerKey) {
        finalResp = stickerExtracted.cleanText;
      }
      const loadedSticker = groupStickerKey ? getJaniaStickerByKey(groupStickerKey) : null;
      if (finalResp.length >= 120) {
        finalResp = appendGroupSatisfactionClosing(finalResp);
      }

      const legalPdfDoc = await maybeGenerateLegalDocPdfForDm(userId, messageToProcess, finalResp, targetName || realName).catch(() => null);
      let generatedCreativeAsset: Awaited<ReturnType<typeof generateCustomUserCreativeImage>> | null = null;
      if (isExplicitCreativeImageRequest(messageToProcess)) {
        generatedCreativeAsset = await generateCustomUserCreativeImage({
          userPrompt: messageToProcess.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim(),
          userName: targetName || realName,
        }).catch(() => null);
        if (generatedCreativeAsset) {
          queueCreativeImageForDm(userId, generatedCreativeAsset);
        }
      }

      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", finalResp);
      markUserGreetedToday(userId);

      return {
        classification: "CONSULTA_GENERAL",
        response: finalResp,
        reactionEmoji: "👌",
        wantsVoice: false,
        voiceResponse: "",
        document: legalPdfDoc?.pdfBuffer,
        fileName: legalPdfDoc?.fileName,
        creativeImageBuffer: generatedCreativeAsset?.buffer,
        creativeImageFileName: generatedCreativeAsset?.fileName,
        creativeImageCaption: generatedCreativeAsset?.caption,
        stickerKey: groupStickerKey || undefined,
        stickerBuffer: loadedSticker?.buffer,
      };
    }

  } catch (error: any) {
    console.error("[processConsultingMessage Error]:", error.message);
    const timeGreeting = getGreetingByTime();
    const realName = await resolveRealName(userId, userName);
    const fallbackNameInfo = resolveNameAndGender(realName, timeGreeting);
    const firstName = fallbackNameInfo.displayName && !["hola", "buenas", "buenos", "asesor", "colega"].includes(fallbackNameInfo.displayName.toLowerCase())
      ? fallbackNameInfo.displayName
      : (extractFirstName(realName) || 'colega');
    const cleanLower = text.toLowerCase().trim();

    // Fallback determinístico para solicitudes explícitas de Estudio Creativo o Minuta PDF en grupo
    if (isExplicitCreativeImageRequest(text)) {
      const imgAsset = await generateCustomUserCreativeImage({
        userPrompt: text.replace(/@\d{7,18}\b/g, " ").replace(/@jania\b/gi, " ").trim(),
        userName: firstName,
      }).catch(() => null);
      if (imgAsset) {
        const finalImgResp = appendGroupSatisfactionClosing(imgAsset.caption);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalImgResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalImgResp,
          reactionEmoji: "🎨",
          creativeImageBuffer: imgAsset.buffer,
          creativeImageFileName: imgAsset.fileName,
          creativeImageCaption: imgAsset.caption,
        };
      }
    }
    if (isExplicitLegalPdfRequest(text)) {
      const pdfAsset = await maybeGenerateLegalDocPdfForDm(userId, text, undefined, firstName).catch(() => null);
      if (pdfAsset) {
        const finalPdfResp = appendGroupSatisfactionClosing(
          `📄 *DOCUMENTO OFICIAL EN PDF GENERADO:* ${pdfAsset.title}\n• *Archivo adjunto:* ${pdfAsset.fileName}\n• *Radicado VECY:* ${pdfAsset.verificationCode}`
        );
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalPdfResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalPdfResp,
          reactionEmoji: "📄",
          document: pdfAsset.pdfBuffer,
          fileName: pdfAsset.fileName,
        };
      }
    }
    if (isExplicitCtlStudyRequest(text) || hasCtlTextMarkers(text)) {
      const ctlFallback = await analyzeCtlFromWhatsAppInput({
        text,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: firstName || undefined,
      }).catch(() => null);
      if (ctlFallback?.isCtlDocument && ctlFallback.report) {
        const finalCtlFallbackResp = appendGroupSatisfactionClosing(ctlFallback.report.whatsappSummary);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalCtlFallbackResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalCtlFallbackResp,
          reactionEmoji: ctlFallback.report.verdictEmoji,
          document: ctlFallback.pdfBuffer,
          fileName: ctlFallback.pdfFileName,
        };
      }
    }

    if (isPotUrbanNormRequest(text)) {
      const potFallback = await analyzePotUrbanNormFromWhatsAppInput({
        text,
        requesterName: firstName || undefined,
      }).catch(() => null);
      if (potFallback?.isPotRequest && potFallback.report) {
        const finalPotFallbackResp = appendGroupSatisfactionClosing(potFallback.responseText);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalPotFallbackResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalPotFallbackResp,
          reactionEmoji: potFallback.reactionEmoji,
          document: potFallback.pdfBuffer,
          fileName: potFallback.pdfFileName,
        };
      }
    }

    if (isFinancialOrTaxSimulationRequest(text)) {
      const finFallback = await analyzeFinancialAndTaxFromWhatsAppInput({
        text,
        requesterName: firstName || undefined,
        generatePdf: true,
      }).catch(() => null);
      if (finFallback?.isFinancialTaxRequest && finFallback.report) {
        const finalFinFallbackResp = appendGroupSatisfactionClosing(finFallback.responseText);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalFinFallbackResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalFinFallbackResp,
          reactionEmoji: finFallback.reactionEmoji,
          document: finFallback.pdfBuffer,
          fileName: finFallback.pdfFileName,
        };
      }
    }

    if (
      isContractMinutaOrAuditRequest(text, Boolean(imageBuffer || pdfBuffer)) ||
      hasContractDraftMarkers(text)
    ) {
      const contractFallback = await analyzeContractOrMinutaFromWhatsAppInput({
        text,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: firstName || undefined,
      }).catch(() => null);
      if (contractFallback?.handled && contractFallback.whatsappReply) {
        const finalContractFallbackResp =
          contractFallback.mode === "guidance"
            ? contractFallback.whatsappReply
            : appendGroupSatisfactionClosing(contractFallback.whatsappReply);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalContractFallbackResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalContractFallbackResp,
          reactionEmoji: contractFallback.reactionEmoji,
          document: contractFallback.pdfResult?.pdfBuffer,
          fileName: contractFallback.pdfResult?.fileName,
        };
      }
    }

    if (
      isPropiedadHorizontalRequest(text, Boolean(imageBuffer || pdfBuffer)) ||
      hasPhDocumentMarkers(text)
    ) {
      const phFallback = await analyzePropiedadHorizontalFromWhatsAppInput({
        text,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        requesterName: firstName || undefined,
      }).catch(() => null);
      if (phFallback?.handled && phFallback.whatsappReply) {
        const finalPhFallbackResp =
          phFallback.mode === "guidance"
            ? phFallback.whatsappReply
            : appendGroupSatisfactionClosing(phFallback.whatsappReply);
        appendConsultingHistory(userId, "user", text);
        appendConsultingHistory(userId, "assistant", finalPhFallbackResp);
        markUserGreetedToday(userId);
        return {
          classification: "CONSULTA_GENERAL",
          response: finalPhFallbackResp,
          reactionEmoji: phFallback.reactionEmoji,
          document: phFallback.pdfResult?.pdfBuffer,
          fileName: phFallback.pdfResult?.fileName,
        };
      }
    }

    // Fallback de contingencia: Si el usuario preguntó cómo hacer consultas a VECY / JanIA
    if (/(?:c[oó]mo\s+(?:realizar|hacer|se\s+hacen)\s+consultas|c[oó]mo\s+(?:funciona|uso|hablo\s+con)\s+(?:vecy|jania))/i.test(cleanLower)) {
      const onboardingFallback =
        `¡${timeGreeting}${firstName ? `, ${firstName}` : ""}! 😊 Con mucho gusto te guío paso a paso:\n\n` +
        `• *Aquí en este grupo* solo etiquétame (@JanIA) y escríbeme o envíame una nota de voz con tu duda legal, de arriendo, avalúo virtual o impuestos.\n` +
        `• *En mi chat privado* (+57 319 291 9978) puedes enviarme fotos/PDFs (CTL, Predial, contratos) o cédulas para verificar antecedentes gratis.\n\n` +
        `¿Sobre qué tema quieres hacer tu primera consulta hoy? 🏠✨`;
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", onboardingFallback);
      markUserGreetedToday(userId);
      return {
        classification: "SOBRE_VECY",
        response: onboardingFallback,
        reactionEmoji: "💡"
      };
    }

    // Fallback de contingencia: Arriendo sin póliza, depósito Ley 820/2003, documentos y canon/administración
    if (
      /\b(?:arriendo|arrendamiento|inquilino|arrendatario)\b/i.test(cleanLower) &&
      /\b(?:p[oó]liza|aseguradora|dep[oó]sito|documentos|sin\s+p[oó]liza)\b/i.test(cleanLower)
    ) {
      const leaseGuide =
        `¡${timeGreeting}${firstName ? `, ${firstName}` : ""}! 👋🏻 Claro que sí, te respondo punto por punto:\n\n` +
        `• *¿Sin póliza de aseguradora?* Sí se puede, respaldándote con un *codeudor o fiador solvente* (ideal con ingresos demostrables o finca raíz) y un contrato sólido.\n` +
        `• *¿Cuánto pedir de depósito?* Ojo: en *vivienda urbana*, el *Art. 16 de la Ley 820 de 2003 prohíbe exigir depósitos en dinero* o cauciones reales (solo en inmuebles comerciales se puede pactar). En vivienda usa codeudor o afianzadora.\n` +
        `• *Documentos clave y consulta:* Pide cédula (arrendatario y codeudor), carta laboral o últimos 3 desprendibles/extractos bancarios (o RUES si es empresa). Si me envías las cédulas a mi *chat privado (+57 319 291 9978)*, te verifico gratis nombre oficial, EPS/ADRES y antecedentes.\n` +
        `• *Sobre los $1.600.000 incluida administración:* Deja claro en el contrato cuánto corresponde a canon neto y cuánto a administración (para evitar líos en futuros reajustes del IPC).\n\n` +
        `¿El inmueble es de vivienda o comercial? Si quieres, por privado te ayudo a revisar las cédulas o a redactar el contrato. 🤝✨`;
      const finalLeaseReply = appendGroupSatisfactionClosing(leaseGuide);
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", finalLeaseReply);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: finalLeaseReply,
        reactionEmoji: "⚖️"
      };
    }

    // Fallback de contingencia: Si el usuario preguntó por sondeos de valor, m² o precio de venta/arriendo
    if (cleanLower.includes("aval") || cleanLower.includes("predio") || cleanLower.includes("acm") || cleanLower.includes("comercial") || cleanLower.includes("cuanto vale") || cleanLower.includes("precio") || cleanLower.includes("metro cuadrado") || cleanLower.includes("m2")) {
      const fallbackNameInfo2 = resolveNameAndGender(realName, timeGreeting);
      const politeTarget = fallbackNameInfo2.displayName ? (fallbackNameInfo2.isFemale ? `estimada ${fallbackNameInfo2.displayName}` : `estimado ${fallbackNameInfo2.displayName}`) : (firstName || "colega");
      const avaluoFallback = `¡${timeGreeting}, ${politeTarget}! 👋🏻 Con mucho gusto te hago un *estudio de mercado virtual* del valor por m² y precio sugerido, directo aquí y sin papeleos.\n\nVamos paso a paso: para empezar, ¿el inmueble es para *VENTA* o para *ARRIENDO*? 🏠`;
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", avaluoFallback);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: avaluoFallback,
        reactionEmoji: "📐"
      };
    }

    // Fallback si preguntó por comisiones, contratos, tributario o saneamiento (Consultas de Alto Valor)
    if (cleanLower.includes("contrato") || cleanLower.includes("arriend") || cleanLower.includes("canon") || cleanLower.includes("ley 820") || cleanLower.includes("promesa") || cleanLower.includes("comisi") || cleanLower.includes("tribut") || cleanLower.includes("impuesto") || cleanLower.includes("arras") || cleanLower.includes("título") || cleanLower.includes("titulo")) {
      const legalBase = `¡${timeGreeting}, ${firstName}! 👋🏻 Con gusto te asesoro. En materia de contratos inmobiliarios (arrendamiento Ley 820 de 2003 o promesa de compraventa Art. 1611 C.C.), corretaje comercial (Arts. 1340-1346 C.Co) y aspectos tributarios/notariales, los elementos esenciales son la determinación clara de las partes, la identificación del predio con matrícula inmobiliaria y linderos, el precio o canon exacto, las arras y las cláusulas penales y de prórroga.`;
      const legalFallback = enhanceResponseWithCommercialFunnel(legalBase, cleanLower);
      appendConsultingHistory(userId, "user", text);
      appendConsultingHistory(userId, "assistant", legalFallback);
      markUserGreetedToday(userId);
      return {
        classification: "CONSULTA_GENERAL",
        response: legalFallback,
        reactionEmoji: "⚖️"
      };
    }

    // 🛡️ BLINDAJE DE FALLBACK ANTE MENSAJES INSIGNIFICANTES O VACÍOS:
    const hasMediaInCatch = !!imageBuffer || !!pdfBuffer || !!audioUrl;
    const isAffirmativeShortCatch = /^(?:s[ií]|ok|dale|claro|de\s*una|si\s*👍|s[ií]\s*👍)(?:[\s!.,]|$)/i.test(cleanLower);
    if (cleanLower.length < 3 && !hasMediaInCatch && !quotedContext && !isAffirmativeShortCatch) {
      return {
        classification: "CONSULTA_GENERAL",
        response: "",
        reactionEmoji: ""
      };
    }

    const genericFallback = `Hola ${firstName} 👋🏻. Disculpa la pequeña demora, estuve recalibrando mis motores de consulta en tiempo real. Entiendo tu mensaje sobre tu consulta inmobiliaria. ¿Podrías confirmarme el detalle específico para entregarte la solución completa y estructurada de inmediato? ¡Aquí estoy 100% lista para apoyarte! 🤝✨`;
    appendConsultingHistory(userId, "user", text);
    appendConsultingHistory(userId, "assistant", genericFallback);
    markUserGreetedToday(userId);
    return {
      classification: "CONSULTA_GENERAL",
      response: genericFallback,
      reactionEmoji: "💡"
    };
  }
}
