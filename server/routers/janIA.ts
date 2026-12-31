import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { adminProcedure, protectedProcedure, publicProcedure, router } from '../_core/trpc';
import { invokeLLM } from '../_core/llm';
import { getDb, getRawSql } from '../db';
import { conversations, messages, leads, propertyMatches, properties, requirements, propertyImages, propertyPublicationHistory, pendingSessions, inmobiliarioLexicon, matchFeedback, requirementProposals } from '../../drizzle/schema';
import { eq, and, desc, sql, inArray, gte } from 'drizzle-orm';

import { scrapePropertyLink } from '../_core/scraper';
import { importPropertyFromUrl, validateAndAssertSafeUrl } from '../_core/urlImportService';
import { assertCanImportByUrl, getUserEffectiveEntitlements, incrementUsageQuota } from '../_core/planEntitlements';
import {
  sanitizePublicFreeText,
  sanitizePublicValueDeep,
  shieldRequirementForPublicView,
  VECY_MIN_MATCH_SCORE,
} from './matching';
import { stripExternalBrokerContactsFromText } from '../../shared/antiBypassSanitizer';
import { searchPrivateDemandsNetworkForProperty } from '../_core/smartMatchNetworkService';
import {
  isRequirementPubliclyVisible,
  isStorePublicationCurrent,
  loadPublicVisibilityContext,
  storePublicationDateSql,
  storePublicationWithinWindowSql,
} from '../_core/publicVisibilityPolicy';
import {
  getApprovedCleanDemandByRequirementId,
  isDemandBlockedOrRevokedByCleanGate,
  listCurrentPublicCleanDemands,
} from '../_core/cleanListingPilotService';
import {
  JANIA_PROMPT,
  processWhatsAppMessage,
  propagateBrokerPhoneAcrossAllListings,
  saveOrUpdateAdvisor,
  lookupAdvisorSync,
  normalizeAdvisorPhone,
  isLidIdentifier,
  isGenericName,
  extractFallbackDataFromText,
  calcularCalificacionCompletitud,
} from '../_core/janIA';
import { catalogPropertyTypes, findDepartmentForCity, getPropertyCategoryGroup } from '../../shared/colombiaCatalog';
import { parseArea } from '../../shared/colombianRealEstateParser';
import { buscarLugarColombia } from '../_core/colombia-geography';
import { liquidarImpuestosVenta } from '../_core/taxEngine';
import { calcularIPC, explicarMatch, findMatchesForProperty, findMatchesForRequirement, getRejectedPairsSet, invalidateRejectedPairsCache, MATCH_POLICY_VERSION, matchListingRevision } from '../_core/matching';
import { vrifEvents } from '../_core/events';
import fs from 'fs';
import path from 'path';
import { transcribeAudioBuffer } from '../_core/voiceTranscription';
import { storagePut } from '../storage';
import { invalidatePropertiesListCache } from './properties';
import { normalizeVecyPublicUrls } from '../_core/jania/catalogAndAgendaHelpers';
import { withPrivateMatchWebThread } from '../_core/jania/privateMatchFollowup';
import { formatPrivateListingReceipt } from '../_core/jania/dmListingAndMatchService';

// In-memory micro-cache for blazing fast admin responsiveness & Supabase Egress protection
let cachedAllMatchesData: any = null;
let cachedAllMatchesTime = 0;
let matchesCacheGeneration = 0;

let cachedBotStatusData: any = null;
let cachedBotStatusTime = 0;

let cachedRequirementsData: any = null;
let cachedRequirementsTime = 0;

export function invalidateAdminMatchesCache() {
  matchesCacheGeneration++;
  cachedAllMatchesTime = 0;
  cachedAllMatchesData = null;
  cachedRequirementsTime = 0;
  cachedRequirementsData = null;
}

vrifEvents.on("match:created", () => {
  invalidateAdminMatchesCache();
});
vrifEvents.on("match:updated", invalidateAdminMatchesCache);
vrifEvents.on("listing:updated", invalidateAdminMatchesCache);

export function invalidateRequirementsCache() {
  cachedRequirementsTime = 0;
  cachedRequirementsData = null;
}

/**
 * Sanitiza a fondo las respuestas conversacionales de JanIA en la consola Web.
 * Elimina cualquier filtración de JSON técnico (shouldSendDM, missingFields, reactionEmoji, etc.),
 * decodifica escapes literales (\n, \", \t) y devuelve Markdown puro, limpio y elocuente.
 */
export function sanitizeWebChatResponse(raw: string): string {
  if (!raw) return "";

  let text = raw.trim();

  // 1. Si vino envoltura JSON completa
  try {
    const parsed = JSON.parse(text);
    if (parsed.response && typeof parsed.response === "string") {
      return sanitizeWebChatResponse(parsed.response);
    }
    if (parsed.respuesta && typeof parsed.respuesta === "string") {
      return sanitizeWebChatResponse(parsed.respuesta);
    }
  } catch {
    // No es JSON estricto válido, procesar limpieza regex profunda
  }

  // 2. Extraer el valor del campo "response" si el LLM emitió un objeto JSON
  const responseMatch = text.match(/"response"\s*:\s*"([\s\S]*?)"\s*,\s*"(?:shouldSendDM|missingFields|reactionEmoji|wantsVoice|voiceResponse)/i);
  if (responseMatch && responseMatch[1]) {
    text = responseMatch[1];
  } else {
    // Eliminar campos de metadatos de cola si están presentes
    text = text.replace(/",?\s*"(?:shouldSendDM|missingFields|reactionEmoji|wantsVoice|voiceResponse)"[\s\S]*$/i, '');
    // Eliminar {"response": " al inicio
    text = text.replace(/^\{[\s\S]*?"response"\s*:\s*"/i, '');
    // Eliminar llaves de cierre
    text = text.replace(/"\s*\}?\s*$/, '');
  }

  // 3. Cortar cualquier remanente residual de esquema
  text = text.replace(/",\s*"shouldSendDM"[\s\S]*$/i, '');
  text = text.replace(/",\s*"missingFields"[\s\S]*$/i, '');
  text = text.replace(/",\s*"reactionEmoji"[\s\S]*$/i, '');
  text = text.replace(/",\s*"voiceResponse"[\s\S]*$/i, '');
  text = text.replace(/",\s*"wantsVoice"[\s\S]*$/i, '');
  text = text.replace(/^\{[\s\S]*?"classification"[\s\S]*?"response"\s*:\s*"/i, '');

  // 4. Decodificar caracteres de escape literales (\n -> salto real, \" -> comillas reales)
  text = text
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');

  // 5. Retirar comillas envolventes accidentales al inicio y final
  if (text.startsWith('"') && text.endsWith('"') && text.length > 2) {
    text = text.slice(1, -1);
  }

  // 6. Limpiar etiquetas de sticker residuales para que nunca aparezcan en texto plano
  text = text
    .replace(/\[STICKER:[a-zA-Z0-9_]+\]/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n");

  return normalizeVecyPublicUrls(text.trim());
}

/**
 * Plantilla estandarizada de canalización web hacia el Grupo 1 Oficial de WhatsApp y portal VECY.
 */
export function buildWebGroup1ListingRedirectGuide(params: {
  userName?: string;
  isRequirement: boolean;
}): string {
  const { userName, isRequirement } = params;
  return (
    `¡Hola${userName ? `, ${userName}` : ""}! 🏡 Con gusto recibo tu ${isRequirement ? "requerimiento de búsqueda" : "inmueble en oferta"} y puedo ayudarte a revisar qué datos necesita la ficha para buscar coincidencias.\n\n` +
    `Puedes presentar la ficha desde tu cuenta gratuita en nuestro portal (https://vecy-bienes-raices.vercel.app/) o enviarlo en nuestro:\n\n` +
    `👉 *Grupo 1 Oficial: 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴*\n` +
    `🔗 https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6\n\n` +
    `📌 *Plantilla de referencia. Completa los datos que apliquen a tu ficha*\n` +
    (isRequirement
      ? `📝 *REQUERIMIENTO INMOBILIARIO VECY*\n• Negocio: [Compra o Arriendo]\n• Inmueble: [Apartamento / Casa / Local / Finca]\n• Ciudad y Barrio(s): [Ej. Bogotá: Cedritos, Colina]\n• Presupuesto Máximo: [En COP]\n• Área Mínima: [En m² o fanegadas/hectáreas]\n• Alcobas exactas, Baños y Parqueaderos mínimos: [Ej. 3 alcobas, 2 baños, 1 garaje independiente]\n• Detalles clave: [Balcón, ascensor, estrato, vista]\n• Contacto y Rol: [Nombre, teléfono y si aceptas 40/20/40 o eres cliente directo]`
      : `🏠 *OFERTA INMOBILIARIA VECY*\n• Negocio: [Venta, Arriendo o Permuta]\n• Inmueble: [Apartamento / Casa / Local / Finca]\n• Ciudad y Barrio exacto: [Ej. Bogotá: Santa Bárbara]\n• Precio Venta / Canon Arriendo + Valor Administración: [En COP]\n• Área Total y Privada: [En m², o fanegadas/hectáreas si es rural]\n• Alcobas, Baños, Parqueaderos (independiente/lineal) y Depósito:\n• Estrato, Antigüedad y Piso:\n• Contacto y Rol: [Nombre, teléfono y si eres agente 40/20/40 o propietario directo]`)
  );
}

/**
 * Auditoría adaptativa de campos faltantes en requerimientos web según tipología (v34.25)
 */
export function auditMissingRequirementFields(parsed: any): string[] {
  const missingFields: string[] = [];
  const catGroup = getPropertyCategoryGroup(parsed?.tipoInmuebleDeseado || parsed?.propertyType);

  if (!parsed?.presupuestoMax || String(parsed.presupuestoMax).trim() === '' || Number(parsed.presupuestoMax) === 0) {
    missingFields.push('Presupuesto Máximo');
  }
  if (!parsed?.ciudadDeseada && !parsed?.addressCity) {
    missingFields.push('Ciudad / Municipio');
  }
  if (!parsed?.addressNeighborhood && !parsed?.zonaDeseada && !parsed?.vereda) {
    missingFields.push('Barrio, Vereda o Sector');
  }
  if (!parsed?.tipoInmuebleDeseado) {
    missingFields.push('Tipo de Inmueble');
  }
  if (!parsed?.tipoNegocioDeseado) {
    missingFields.push('Tipo de Negocio (Venta/Arriendo)');
  }
  if (!parsed?.areaMin || String(parsed.areaMin).trim() === '' || Number(parsed.areaMin) === 0) {
    missingFields.push(catGroup === 'land' || catGroup === 'rural_farm' ? 'Área Mínima (m² / Ha / Fanegadas)' : 'Área Mínima (m²)');
  }

  if (catGroup === 'residential') {
    if (!parsed?.estratoDeseado || (Array.isArray(parsed.estratoDeseado) && parsed.estratoDeseado.length === 0)) {
      missingFields.push('Estrato Socioeconómico');
    }
    if (parsed?.habitacionesMin === undefined || parsed?.habitacionesMin === null) {
      missingFields.push('Habitaciones Exactas');
    }
    if (parsed?.banosMin === undefined || parsed?.banosMin === null) {
      missingFields.push('Mínimo de Baños');
    }
    if (parsed?.parqueaderosMin === undefined || parsed?.parqueaderosMin === null) {
      missingFields.push('Parqueaderos Requeridos');
    }
  } else if (catGroup === 'office_consultorio' || catGroup === 'commercial_warehouse') {
    if (parsed?.banosMin === undefined || parsed?.banosMin === null) {
      missingFields.push('Mínimo de Baños');
    }
  }

  return missingFields;
}

export const janIARouter = router({
  getGroup1MatchAudit: adminProcedure.query(async () => {
    const { listRecentGroup1MatchAudits } = await import("../_core/jania/group1MatchAuditService");
    return listRecentGroup1MatchAudits();
  }),
  // New: Extract property data from link (SSRF-protected & zero third-party media)
  extractFromLink: publicProcedure
    .input(z.object({ url: z.string().url() }))
    .mutation(async ({ input }) => {
      try {
        await validateAndAssertSafeUrl(input.url);
        const data = await scrapePropertyLink(input.url);
        return {
          success: true,
          data: data ? { ...data, images: [], videoUrl: null } : data
        };
      } catch (error) {
        console.error('Error in extractFromLink:', error);
        throw new Error('No se pudo extraer la información del link. Verifica que sea un enlace público válido de un inmueble.');
      }
    }),

  // Importador Inteligente por URL (PASO 3: 9 portales + SSRF + cuotas mensuales del plan)
  importPropertyFromUrl: protectedProcedure
    .input(z.object({ url: z.string().min(4).max(2048) }))
    .mutation(async ({ ctx, input }) => {
      await assertCanImportByUrl(ctx.user.id, ctx.user.role);
      const result = await importPropertyFromUrl(input.url);
      if (result.status === 'ok' || result.status === 'partial') {
        await incrementUsageQuota(ctx.user.id, 'urlImportsUsed', 1);
      }
      const ent = await getUserEffectiveEntitlements(ctx.user.id, ctx.user.role);
      const limit = ent.isAdmin ? -1 : ent.plan.maxUrlImportsPerMonth;
      return {
        ...result,
        quota: {
          planCode: ent.plan.code,
          planName: ent.plan.name,
          periodKey: ent.periodKey,
          used: ent.usage.urlImportsUsed,
          limit,
          remaining: limit < 0 ? -1 : Math.max(0, limit - ent.usage.urlImportsUsed),
        },
      };
    }),

  // Chat endpoint
  chat: publicProcedure
    .input(
      z.object({
        sessionId: z.string(),
        message: z.string(),
        propertyId: z.number().optional(),
        leadId: z.number().optional(),
        photoUrls: z.array(z.string()).max(4).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      try {
        // Get or create conversation
        let conversation = await db
          .select()
          .from(conversations)
          .where(eq(conversations.sessionId, input.sessionId))
          .limit(1);

        let conversationId: number;

        if (conversation.length === 0) {
          // Create new conversation
          const insertData: any = {
            sessionId: input.sessionId,
            status: 'active',
          };
          if (ctx.user) {
            insertData.userId = String(ctx.user.id);
          }
          const result = await db.insert(conversations).values(insertData).returning();
          if (!result[0]) throw new Error('No se pudo crear la conversación.');
          conversationId = result[0].id;
        } else {
          conversationId = conversation[0].id;
          // Evitar secuestro de una sesión perteneciente a otro usuario registrado
          if (conversation[0].userId) {
            const isOwner = !!ctx.user && String(conversation[0].userId) === String(ctx.user.id);
            const isAdminCaller = !!ctx.user && ctx.user.role === 'admin';
            if (!isOwner && !isAdminCaller) {
              throw new TRPCError({
                code: 'FORBIDDEN',
                message: 'Esta sesión de conversación pertenece a otra cuenta.',
              });
            }
          }
          // Associate with user if not associated yet
          if (ctx.user && !conversation[0].userId) {
            await db
              .update(conversations)
              .set({ userId: String(ctx.user.id) })
              .where(eq(conversations.id, conversationId));
          }
        }

        const mockUserId = ctx.user ? `web-user-${ctx.user.id}` : `web-session-${input.sessionId}`;
        const canFollowHere = ctx.user && (!conversation[0]?.userId || String(conversation[0].userId) === String(ctx.user.id));
        const followupConversationId = canFollowHere ? conversationId : 0;
        const mockUserName = ctx.user ? (ctx.user.name ?? undefined) : undefined;
        const isAdmin = ctx.user?.role === 'admin';

        const {
          evaluateWebDeterministicSkills,
          buildWebChatLlmContext,
          resolveWebStickerFromReply,
          resolveSafeUploadedWebPhotoPath,
          authorizePrivateAttachmentAccess,
          PRIVATE_ATTACHMENT_URL_PREFIX,
        } = await import("../_core/jania/handlers/webChatService");

        if (Array.isArray(input.photoUrls) && input.photoUrls.length > 0) {
          const { addUserRealPropertyPhoto } = await import("../_core/jania/creativeStudioImageService");
          for (const rawPhotoUrl of input.photoUrls.slice(0, 4)) {
            if (String(rawPhotoUrl || "").startsWith(PRIVATE_ATTACHMENT_URL_PREFIX)) {
              const auth = authorizePrivateAttachmentAccess({
                fileUrl: rawPhotoUrl,
                user: ctx.user,
                sessionId: input.sessionId,
              });
              if (!auth.authorized) {
                throw new TRPCError({
                  code: auth.reason === "unauthenticated" ? "UNAUTHORIZED" : auth.reason === "forbidden" || auth.reason === "missing_meta" ? "FORBIDDEN" : "BAD_REQUEST",
                  message: "No tienes permiso para usar este archivo adjunto.",
                });
              }
              addUserRealPropertyPhoto(mockUserId, auth.filePath);
            } else {
              const safePath = resolveSafeUploadedWebPhotoPath(rawPhotoUrl);
              if (safePath) {
                addUserRealPropertyPhoto(mockUserId, safePath);
              }
            }
          }
        }

        // Fetch recent 20 messages for full conversational thread continuity
        const recentHistory = await db
          .select({ role: messages.role, content: messages.content })
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(desc(messages.createdAt))
          .limit(20);

        let janIAResponse = "";
        let wantsVoice = false;
        let voiceResponse = "";
        let stickerKey: string | undefined;
        let stickerUrl: string | undefined;
        let pdfUrl: string | undefined;
        let pdfFileName: string | undefined;
        let generatedImageUrl: string | undefined;
        let generatedImageFileName: string | undefined;
        let asyncJobId: string | undefined;
        let asyncTaskType: string | undefined;

        // Contexto persistente de nombre, género, rol y directivas de onboarding
        const webContext = await buildWebChatLlmContext({
          message: input.message,
          userId: mockUserId,
          registeredName: mockUserName || null,
          hasPreviousMessages: recentHistory.length > 0,
        });

        // 🎯 INTERCEPTOR WEB 0: BÚSQUEDA DE MATCHES (ADMIN COMPLETO VS PÚBLICO BLINDADO #M...) (v34.57)
        const { isMatchSearchQuery, executeAdminMatchSearch } = await import("../_core/adminMatchAssistantService");
        const {
          isUserMatchCheckRequest,
          lookupUserMatchesAndFormatReply,
          sanitizeMatchPublicText,
        } = await import("../_core/jania/dmListingAndMatchService");
        const { ensureColombiaTimeGreetingAndGender } = await import("../_core/jania/parsers");

        if (isAdmin && isMatchSearchQuery(input.message, true)) {
          const matchResult = await executeAdminMatchSearch(input.message, true);
          if (matchResult.formattedReport) {
            await db.insert(messages).values([
              { conversationId, role: "user", content: input.message, messageType: "text" },
              { conversationId, role: "janIA", content: matchResult.formattedReport, messageType: "text" },
            ]);
            await db.update(conversations).set({ lastMessage: matchResult.formattedReport, updatedAt: new Date() }).where(eq(conversations.id, conversationId));
            return {
              content: matchResult.formattedReport,
              response: matchResult.formattedReport,
              conversationId,
              wantsVoice: false,
              voiceResponse: matchResult.formattedReport,
              matches: matchResult.matches,
              totalFound: matchResult.totalFound,
              queryType: matchResult.queryType,
              isMatchResult: true,
              isAdmin: true,
            };
          }
        } else if (!isAdmin && (isUserMatchCheckRequest(input.message) || isMatchSearchQuery(input.message, false))) {
          const publicMatchRes = await lookupUserMatchesAndFormatReply({
            userId: mockUserId,
            userText: input.message,
            displayName: webContext.resolvedDisplayName || mockUserName,
          });
          const safePublicReply = ensureColombiaTimeGreetingAndGender(
            sanitizeMatchPublicText(publicMatchRes.reply) || publicMatchRes.reply,
            {
              timeSalutation: webContext.timeGreeting,
              displayName: webContext.resolvedDisplayName,
              isOngoingChat: recentHistory.length > 0,
              gender: webContext.gender,
            },
          );
          await db.insert(messages).values([
            { conversationId, role: "user", content: input.message, messageType: "text" },
            { conversationId, role: "janIA", content: safePublicReply, messageType: "text" },
          ]);
          await db.update(conversations).set({ lastMessage: safePublicReply, updatedAt: new Date() }).where(eq(conversations.id, conversationId));
          return {
            content: safePublicReply,
            response: safePublicReply,
            conversationId,
            wantsVoice: false,
            voiceResponse: safePublicReply,
            matches: [],
            totalFound: publicMatchRes.totalFound,
            isMatchResult: true,
            isAdmin: false,
          };
        }

        // 🛡️ Skills Determinísticas Completas (CTL, POT, FinTax, Minutas, PH, IDU, Predial, Identidad/RUES, Notarial, ACM, Marketing, Estudio Creativo, Códigos MATCH y Guardado Directo)
        const lastWebAssistantTurn = recentHistory.find(m => m.role !== "user")?.content || "";
        const skillRes = await withPrivateMatchWebThread(mockUserId, followupConversationId, () => evaluateWebDeterministicSkills({
          message: input.message,
          userId: mockUserId,
          userName: webContext.resolvedDisplayName || mockUserName,
          isAdmin,
          hasActiveHistory: recentHistory.length > 0,
          lastAssistantText: lastWebAssistantTurn,
          formatRawListingGuide: buildWebGroup1ListingRedirectGuide,
        }));

        if (skillRes.handled && skillRes.replyText) {
          janIAResponse = normalizeVecyPublicUrls(skillRes.replyText);
          stickerKey = skillRes.stickerKey;
          stickerUrl = skillRes.stickerUrl;
          pdfUrl = skillRes.pdfUrl;
          pdfFileName = skillRes.pdfFileName;
          generatedImageUrl = skillRes.imageUrl;
          generatedImageFileName = skillRes.imageFileName;
          asyncJobId = skillRes.asyncJobId;
          asyncTaskType = skillRes.asyncTaskType;
        } else {
          // Razonamiento IA Pura con memoria de 20 turnos, grounding en vivo, RAG compacto y stickers 3D
          const { invokeLLM, classifyLlmReasoningComplexity } = await import("../_core/llm");
          const { getLiveStats } = await import("../_core/janIA");
          const { buildCompactWebSystemPrompt } = await import("../_core/jania/promptRagService");
          const { getGreetingByTime } = await import("../_core/whatsapp-utils");

          const timeGreeting = getGreetingByTime();
          const liveStats = await getLiveStats();

          let liveNewsGrounding = "";
          if (webContext.needsLiveSearch && process.env.NODE_ENV !== "test") {
            try {
              const { searchWebGrounding } = await import("../_core/scraper");
              const searchRes = await searchWebGrounding(input.message, 4000);
              if (searchRes.success && searchRes.summary) {
                liveNewsGrounding = `\n\n[ACTUALIDAD / NOTICIAS / DATOS EN TIEMPO REAL DESDE LA WEB]:\n${searchRes.summary}\nCita con solvencia periodística estos datos reales y vigentes.`;
              }
            } catch (_) {}
          }

          const formattedHistory = recentHistory.reverse().map(m => ({
            role: m.role === "janIA" ? "assistant" : "user",
            content: m.content
          }));
          const recentWebHistoryText = formattedHistory.slice(-4).map(m => m.content).join(" ");

          const systemPrompt = buildCompactWebSystemPrompt({
            liveStats,
            userContextInstruction: webContext.userContextInstruction,
            onboardingDirectivesBlock: webContext.onboardingDirectivesBlock,
            liveNewsGrounding,
            userMessage: input.message,
            recentHistoryText: recentWebHistoryText,
          });

          const llmMessages = [
            { role: "system", content: systemPrompt },
            ...formattedHistory,
            { role: "user", content: input.message }
          ];

          const complexity = classifyLlmReasoningComplexity(input.message, {
            enableSearch: webContext.needsLiveSearch,
            hasTools: !webContext.needsLiveSearch,
          });
          const webUserTurnsCount = formattedHistory.filter((m) => m.role === "user").length;
          // Límite anti-maratón por usuario en Chat Web: tras 12+ turnos propios, operar 100% en pool gratuito
          const effectiveWebAllowPaid = webUserTurnsCount >= 12 ? false : complexity.allowPaidFailover;

          try {
            const { runWebAgentToolLoop } = await import("../_core/jania/webToolsService");
            const loopRes = await withPrivateMatchWebThread(mockUserId, followupConversationId, () => runWebAgentToolLoop({
              messages: llmMessages,
              userMessage: input.message,
              userId: mockUserId,
              userName: webContext.resolvedDisplayName || mockUserName,
              isAdmin,
              highReasoning: complexity.highReasoning,
              allowPaidFailover: effectiveWebAllowPaid,
              enableSearch: webContext.needsLiveSearch && process.env.NODE_ENV !== "test",
            }));

            const rawContent = loopRes.replyText || "";
            const stickerResolved = resolveWebStickerFromReply(input.message, rawContent, mockUserId);
            janIAResponse = sanitizeWebChatResponse(stickerResolved.cleanText);
            stickerKey = stickerResolved.stickerKey;
            stickerUrl = stickerResolved.stickerUrl;
            if (loopRes.pdfUrl) {
              pdfUrl = loopRes.pdfUrl;
              pdfFileName = loopRes.pdfFileName;
            }
            if (loopRes.imageUrl) {
              generatedImageUrl = loopRes.imageUrl;
              generatedImageFileName = loopRes.imageFileName;
            }
          } catch (llmErr: any) {
            console.warn("[JanIA-Chat] Fallback en LLM por congestión:", llmErr?.message);
            janIAResponse = `¡${webContext.timeGreeting}${webContext.resolvedDisplayName ? `, ${webContext.resolvedDisplayName}` : ""}! Con gusto te asesoro. He recibido tu consulta: "${input.message.slice(0, 120)}". En este instante nuestros servicios de inteligencia inmobiliaria están activos y cruzando oportunidades. ¿Deseas que realicemos un cálculo específico, estudio de mercado o revisión de documentos?`;
          }

          if (!janIAResponse || janIAResponse.trim() === "") {
            janIAResponse = `¡${timeGreeting}${webContext.resolvedDisplayName ? `, ${webContext.resolvedDisplayName}` : ""}! ¡${webContext.gender === "F" ? "Bienvenida" : webContext.gender === "M" ? "Bienvenido" : "Te damos la bienvenida"} a VECY BIENES RAÍCES! ${webContext.resolvedDisplayName ? "¿En qué consulta jurídica, de avalúo, financiera, de marketing o MATCH inmobiliario puedo asesorarte hoy?" : "¿Con quién tengo el gusto de conversar hoy y en qué tema inmobiliario te puedo ayudar?"}`;
          }
        }

        // Blindaje unificado de saludo horario Colombia + concordancia M/F/N + anti-bypass en Web
        janIAResponse = ensureColombiaTimeGreetingAndGender(janIAResponse, {
          timeSalutation: webContext.timeGreeting,
          displayName: webContext.resolvedDisplayName,
          isOngoingChat: recentHistory.length > 0,
          gender: webContext.gender,
        });
        if (!isAdmin && (isUserMatchCheckRequest(input.message) || isMatchSearchQuery(input.message, false))) {
          janIAResponse = sanitizeMatchPublicText(janIAResponse) || janIAResponse;
        }

        // Guardarraíl determinístico anti-URLs `.gov.co` alucinadas en Chat Web (sin romper **negritas** Markdown)
        const { sanitizeOfficialGovUrls } = await import("../_core/jania/officialGovUrlGuard");
        if (janIAResponse) janIAResponse = sanitizeOfficialGovUrls(janIAResponse);
        if (voiceResponse) voiceResponse = sanitizeOfficialGovUrls(voiceResponse);

        // Detectar radicado TRM-... en respuesta si no vino directo del skill
        if (!asyncJobId && janIAResponse) {
          const { extractTramiteJobCode } = await import("../../shared/asyncTramiteTracker");
          asyncJobId = extractTramiteJobCode(janIAResponse) || undefined;
        }

        // Save user message
        await db.insert(messages).values({
          conversationId: conversationId,
          role: 'user',
          content: input.message,
          messageType: 'text',
        });

        // Save JanIA response (clean text + sticker/pdf/image/asyncJob metadata)
        const responseMetadata: Record<string, any> = {};
        if (stickerUrl) {
          responseMetadata.stickerUrl = stickerUrl;
          responseMetadata.stickerKey = stickerKey;
        }
        if (pdfUrl) {
          responseMetadata.pdfUrl = pdfUrl;
          responseMetadata.pdfFileName = pdfFileName;
        }
        if (generatedImageUrl) {
          responseMetadata.imageUrl = generatedImageUrl;
          responseMetadata.imageFileName = generatedImageFileName;
        }
        if (asyncJobId) {
          responseMetadata.asyncJobId = asyncJobId;
          if (asyncTaskType) responseMetadata.asyncTaskType = asyncTaskType;
        }

        await db.insert(messages).values({
          conversationId: conversationId,
          role: 'janIA',
          content: janIAResponse,
          messageType: 'text',
          ...(Object.keys(responseMetadata).length > 0 ? { metadata: responseMetadata } : {}),
        });

        // Update conversation
        await db
          .update(conversations)
          .set({
            lastMessage: janIAResponse,
            updatedAt: new Date(),
          })
          .where(eq(conversations.id, conversationId));

        return {
          content: janIAResponse,
          response: janIAResponse,
          wantsVoice,
          voiceResponse: voiceResponse || janIAResponse,
          conversationId,
          stickerKey,
          stickerUrl,
          pdfUrl,
          pdfFileName,
          imageUrl: generatedImageUrl,
          imageFileName: generatedImageFileName,
          asyncJobId,
          asyncTaskType,
        };

      } catch (error) {
        console.error('Error in JanIA chat:', error);
        throw error;
      }
    }),

  // Get all conversations for a user (requiere sesión verificada)
  getUserConversations: protectedProcedure
    .query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) return [];

      try {
        return await db
          .select()
          .from(conversations)
          .where(eq(conversations.userId, String(ctx.user.id)))
          .orderBy(desc(conversations.updatedAt));
      } catch (error) {
        console.error('Error getting user conversations:', error);
        return [];
      }
    }),

  // Admin: Get all conversations in the system
  getAllConversations: adminProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) return [];
      try {
        return await db
          .select()
          .from(conversations)
          .orderBy(desc(conversations.updatedAt));
      } catch (error) {
        console.error('Error getting all conversations:', error);
        return [];
      }
    }),

  // Get messages for a conversation session (solo titular o administrador)
  getConversationMessages: protectedProcedure
    .input(z.object({ sessionId: z.string(), matchNoticesOnly: z.boolean().optional() }))
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) return [];

      const conv = await db
        .select()
        .from(conversations)
        .where(eq(conversations.sessionId, input.sessionId))
        .limit(1);

      if (conv.length === 0) return [];

      const isAdmin = ctx.user.role === 'admin';
      const isOwner = conv[0].userId != null && String(conv[0].userId) === String(ctx.user.id);
      if (!isAdmin && !isOwner) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'No tienes permiso para leer esta conversación.',
        });
      }

      try {
        if (input.matchNoticesOnly) {
          return await db.select().from(messages)
            .where(and(eq(messages.conversationId, conv[0].id),
              sql`${messages.metadata}->>'privateMatchNotice' = 'true'`))
            .orderBy(desc(messages.id))
            .limit(25);
        }
        return await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, conv[0].id))
          .orderBy(messages.createdAt);
      } catch (error) {
        console.error('Error getting conversation messages:', error);
        return [];
      }
    }),

  // Delete a conversation and its messages (solo titular o administrador)
  deleteConversation: protectedProcedure
    .input(z.object({ sessionId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const conv = await db
        .select()
        .from(conversations)
        .where(eq(conversations.sessionId, input.sessionId))
        .limit(1);

      if (conv.length === 0) {
        return { success: true };
      }

      const isAdmin = ctx.user.role === 'admin';
      const isOwner = conv[0].userId != null && String(conv[0].userId) === String(ctx.user.id);
      if (!isAdmin && !isOwner) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'No tienes permiso para eliminar esta conversación.',
        });
      }

      try {
        // Delete messages first to satisfy foreign key constraints
        await db.delete(messages).where(eq(messages.conversationId, conv[0].id));
        await db.delete(conversations).where(eq(conversations.id, conv[0].id));

        return { success: true };
      } catch (error) {
        console.error('Error deleting conversation:', error);
        throw error;
      }
    }),

  // Analyze file endpoint (verifica titularidad de conversación y ruta local autorizada antes de procesar)
  analyzeFile: publicProcedure
    .input(
      z.object({
        sessionId: z.string().min(1).max(200),
        fileUrl: z.string().min(1).max(500),
        fileType: z.string().max(120),
        propertyId: z.number().optional(),
        leadId: z.number().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      // 1. Verificar autorización sobre la sesión antes de leer, analizar o guardar
      let conversation = await db
        .select()
        .from(conversations)
        .where(eq(conversations.sessionId, input.sessionId))
        .limit(1);

      if (conversation.length > 0 && conversation[0].userId) {
        const isOwner = !!ctx.user && String(conversation[0].userId) === String(ctx.user.id);
        const isAdminCaller = !!ctx.user && ctx.user.role === 'admin';
        if (!isOwner && !isAdminCaller) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'No tienes permiso para adjuntar archivos en esta conversación.',
          });
        }
      }

      // 2. Verificar autorización sobre el archivo adjunto privado y su dueño (.meta.json fail-closed)
      const { authorizePrivateAttachmentAccess, addUserRealPropertyPhoto } = await (async () => {
        const webChat = await import('../_core/jania/handlers/webChatService');
        const creative = await import('../_core/jania/creativeStudioImageService');
        return {
          authorizePrivateAttachmentAccess: webChat.authorizePrivateAttachmentAccess,
          addUserRealPropertyPhoto: creative.addUserRealPropertyPhoto,
        };
      })();

      const authAttachment = authorizePrivateAttachmentAccess({
        fileUrl: input.fileUrl,
        user: ctx.user,
        sessionId: input.sessionId,
      });
      if (!authAttachment.authorized) {
        if (authAttachment.reason === 'unauthenticated') {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'Inicia sesión para acceder a este archivo adjunto.',
          });
        }
        if (authAttachment.reason === 'forbidden' || authAttachment.reason === 'missing_meta') {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'No tienes permiso para acceder a este archivo adjunto.',
          });
        }
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Archivo no autorizado o no disponible. Sube un formato válido desde el chat de VECY.',
        });
      }

      try {
        let imageBuffer: string | undefined;
        let pdfBuffer: string | undefined;
        let pdfMimeType: string | undefined;
        let audioTranscriptionText: string | undefined;

        const rawBuffer = fs.readFileSync(authAttachment.filePath);
        const base64Data = rawBuffer.toString('base64');
        const ext = authAttachment.ext;
        const declaredType = String(input.fileType || '').toLowerCase();

        if (ext === '.pdf' || declaredType.includes('pdf')) {
          pdfBuffer = base64Data;
          pdfMimeType = 'application/pdf';
        } else if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext) || declaredType.startsWith('image/')) {
          imageBuffer = base64Data;
        } else if (['.ogg', '.mp3', '.wav', '.m4a', '.aac', '.webm'].includes(ext) || declaredType.startsWith('audio/')) {
          const mime = declaredType.startsWith('audio/')
            ? declaredType
            : ext === '.ogg'
              ? 'audio/ogg'
              : ext === '.wav'
                ? 'audio/wav'
                : ext === '.m4a'
                  ? 'audio/mp4'
                  : 'audio/mpeg';
          try {
            const transcribed = await transcribeAudioBuffer(rawBuffer, mime);
            if (transcribed && transcribed.trim()) {
              audioTranscriptionText = transcribed.trim();
            }
          } catch (sttErr: any) {
            console.warn('[JanIA-Router] Error en transcripción de audio:', sttErr?.message || sttErr);
          }
        }

        const mockUserId = ctx.user ? `web-user-${ctx.user.id}` : `web-session-${input.sessionId}`;
        const mockUserName = ctx.user ? (ctx.user.name ?? undefined) : 'Usuario Web';

        let creativeTrayHint = '';
        if (imageBuffer) {
          try {
            const tray = addUserRealPropertyPhoto(mockUserId, imageBuffer);
            if (tray.count > 0) {
              creativeTrayHint = `\n\n📸 *Bandeja Creativa (${tray.count}/4 fotos listas):* Puedes subir hasta 4 fotos del inmueble y escribirme *"Hazme un flyer con estas fotos..."* (estilo Negro/Oro VECY o Marca Blanca).`;
            }
          } catch {}
        }

        const messageText = audioTranscriptionText
          ? `[Nota de voz / Audio transcrito]: ${audioTranscriptionText}`
          : `[Archivo: ${input.fileType}]`;

        if (ctx.user && conversation.length === 0) {
          conversation = await db.insert(conversations).values({
            sessionId: input.sessionId, userId: String(ctx.user.id), status: 'active',
          }).returning();
        }
        const thread = conversation[0];
        const canFollowHere = ctx.user && thread && (!thread.userId || String(thread.userId) === String(ctx.user.id));
        const result = await withPrivateMatchWebThread(mockUserId, canFollowHere ? thread.id : 0, () => processWhatsAppMessage(
          messageText,
          mockUserId,
          mockUserName,
          true, // hasMedia
          [],   // scrapedData
          undefined, // audioUrl
          imageBuffer,
          false,     // isGroup
          pdfBuffer,
          pdfMimeType,
          undefined, undefined, undefined, undefined,
          { reviewBeforeSave: true },
        ));

        const baseAnalysis = result.inserted && result.savedId
          ? formatPrivateListingReceipt({
              savedRecordCode: `${result.savedType === "requirement" ? "REQ" : "PROP"}-${result.savedId}`,
              savedKind: result.savedType === "requirement" ? "demand" : "offer",
              displayName: mockUserName,
              privateUpdate: result.privateMatchUpdate,
            })
          : [result.dmResponse, result.response].filter(Boolean).join("\n\n");
        const analysis = result.listingClarification ||
          (baseAnalysis ? `${baseAnalysis}${creativeTrayHint}` : creativeTrayHint.trim());

        if (conversation.length > 0) {
          const conversationId = conversation[0].id;
          if (ctx.user && !conversation[0].userId) {
            await db
              .update(conversations)
              .set({ userId: String(ctx.user.id) })
              .where(eq(conversations.id, conversationId));
          }

          await db.insert(messages).values({
            conversationId,
            role: 'user',
            content: `[Archivo: ${input.fileType}]`,
            messageType: imageBuffer ? 'image' : 'file',
            metadata: { attachments: [authAttachment.normalizedUrl] },
          });

          await db.insert(messages).values({
            conversationId,
            role: 'janIA',
            content: analysis,
            messageType: 'text',
          });

          await db
            .update(conversations)
            .set({
              lastMessage: analysis,
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, conversationId));
        }

        return {
          analysis,
        };
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        console.error('Error analyzing file:', error);
        throw error;
      }
    }),

  // Get property matches (solo titular del requerimiento o administrador; salida sanitizada para no-admins)
  getPropertyMatches: protectedProcedure
    .input(
      z.object({
        requirementId: z.number(),
        limit: z.number().default(5),
      })
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const isAdmin = ctx.user.role === 'admin';
      if (!isAdmin) {
        const reqRows = await db
          .select({ id: requirements.id, userId: requirements.userId })
          .from(requirements)
          .where(eq(requirements.id, input.requirementId))
          .limit(1);

        const reqRow = reqRows[0];
        if (!reqRow || reqRow.userId == null || Number(reqRow.userId) !== Number(ctx.user.id)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Solo el titular de la demanda o un administrador puede consultar estas coincidencias.',
          });
        }
      }

      try {
        const matches = await db
          .select()
          .from(propertyMatches)
          .where(eq(propertyMatches.requirementId, input.requirementId))
          .orderBy(desc(propertyMatches.matchScore))
          .limit(input.limit) as any[];

        if (isAdmin) {
          return matches;
        }

        return matches.map((m) => ({
          id: m.id,
          propertyId: m.propertyId,
          requirementId: m.requirementId,
          matchScore: m.matchScore,
          matchReason: typeof m.matchReason === 'string' ? sanitizePublicFreeText(m.matchReason) : m.matchReason,
          matchExplanation: sanitizePublicValueDeep(m.matchExplanation),
          status: m.status,
          ownerConfirmed: m.ownerConfirmed,
          seekerConfirmed: m.seekerConfirmed,
          createdAt: m.createdAt,
        }));
      } catch (error) {
        console.error('Error getting property matches:', error);
        throw error;
      }
    }),

  // Get all matches in the network (admin only)
  getAllMatches: adminProcedure
    .query(async () => {
      const now = Date.now();
      const generation = matchesCacheGeneration;
      if (cachedAllMatchesData && (now - cachedAllMatchesTime) < 45000) {
        return cachedAllMatchesData;
      }

      const db = await getDb();
      if (!db) {
        throw new Error('Database not available');
      }

      try {
        const matches = await db
          .select({
            id: propertyMatches.id,
            matchScore: propertyMatches.matchScore,
            matchReason: propertyMatches.matchReason,
            matchExplanation: propertyMatches.matchExplanation,
            ipc: propertyMatches.ipc,
            status: propertyMatches.status,
            ownerConfirmed: propertyMatches.ownerConfirmed,
            seekerConfirmed: propertyMatches.seekerConfirmed,
            createdAt: propertyMatches.createdAt,
            property: {
              id: properties.id,
              name: properties.name,
              description: properties.description,
              price: properties.price,
              rentPrice: properties.rentPrice,
              city: properties.city,
              zone: properties.zone,
              addressCity: properties.addressCity,
              addressLocality: properties.addressLocality,
              addressNeighborhood: properties.addressNeighborhood,
              idUsuarioWhatsapp: properties.idUsuarioWhatsapp,
              nombreUsuarioWhatsapp: properties.nombreUsuarioWhatsapp,
              origenNombre: properties.origenNombre,
              origenTipo: properties.origenTipo,
              origenId: properties.origenId,
              propertyType: properties.propertyType,
              transactionType: properties.transactionType,
              acceptedTransactionTypes: properties.acceptedTransactionTypes,
              aceptaTerceria: properties.aceptaTerceria,
              standByDirectoVecy: properties.standByDirectoVecy,
              bedrooms: properties.bedrooms,
              bathrooms: properties.bathrooms,
              garages: properties.garages,
              garageType: properties.garageType,
              floorDetail: properties.floorDetail,
              stratum: properties.stratum,
              areaTotal: properties.areaTotal,
              areaPrivate: properties.areaPrivate,
              adminFee: properties.adminFee,
              yearBuilt: properties.yearBuilt,
              antiguedadAnos: properties.antiguedadAnos,
              amenities: properties.amenities,
              isAmoblado: properties.isAmoblado,
              rawText: properties.rawText,
              externalUrl: properties.externalUrl,
              enlaceOrigen: properties.enlaceOrigen,
              portal: properties.portal,
              externalListingId: properties.externalListingId,
              canonicalExternalId: properties.canonicalExternalId,
              fechaPrimeraPublicacion: properties.fechaPrimeraPublicacion,
              fechaUltimaPublicacion: properties.fechaUltimaPublicacion,
              republicacionesCount: properties.republicacionesCount,
              estadoComercial: properties.estadoComercial,
              ultimaActividad: properties.ultimaActividad,
              vigenciaIa: properties.vigenciaIa,
              createdAt: properties.createdAt,
              updatedAt: properties.updatedAt,
            },
            requirement: {
              id: requirements.id,
              name: requirements.name,
              presupuestoMin: requirements.presupuestoMin,
              presupuestoMax: requirements.presupuestoMax,
              adminFeeMax: requirements.adminFeeMax,
              ciudadDeseada: requirements.ciudadDeseada,
              zonaDeseada: requirements.zonaDeseada,
              addressCity: requirements.addressCity,
              addressLocality: requirements.addressLocality,
              addressNeighborhood: requirements.addressNeighborhood,
              idUsuarioWhatsapp: requirements.idUsuarioWhatsapp,
              nombreUsuarioWhatsapp: requirements.nombreUsuarioWhatsapp,
              origenNombre: requirements.origenNombre,
              origenTipo: requirements.origenTipo,
              origenId: requirements.origenId,
              tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
              tipoNegocioDeseado: requirements.tipoNegocioDeseado,
              tiposNegocioAceptados: requirements.tiposNegocioAceptados,
              aceptaTerceria: requirements.aceptaTerceria,
              standByDirectoVecy: requirements.standByDirectoVecy,
              habitacionesMin: requirements.habitacionesMin,
              banosMin: requirements.banosMin,
              parqueaderosMin: requirements.parqueaderosMin,
              areaMin: requirements.areaMin,
              estratoDeseado: requirements.estratoDeseado,
              amobladoDeseado: requirements.amobladoDeseado,
              caracteristicasDeseadas: requirements.caracteristicasDeseadas,
              rawText: requirements.rawText,
              enlaceOrigen: requirements.enlaceOrigen,
              fechaPrimeraPublicacion: requirements.fechaPrimeraPublicacion,
              fechaUltimaPublicacion: requirements.fechaUltimaPublicacion,
              republicacionesCount: requirements.republicacionesCount,
              status: requirements.status,
              createdAt: requirements.createdAt,
              updatedAt: requirements.updatedAt,
            }
          })
          .from(propertyMatches)
          .innerJoin(properties, eq(propertyMatches.propertyId, properties.id))
          .innerJoin(requirements, eq(propertyMatches.requirementId, requirements.id))
          .where(sql`CAST(${propertyMatches.matchScore} AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} 
            AND (${propertyMatches.status} IS NULL OR CAST(${propertyMatches.status} AS TEXT) NOT IN ('rejected', 'rechazado')) 
            AND (${properties.available} IS NULL OR ${properties.available} = true)
            AND (${requirements.status} IS NULL OR CAST(${requirements.status} AS TEXT) != 'expired')
            AND (
              -- Regla Doctrinal v32.58: Vigencia Estricta de 15 Días Máximo (Doctrina Eduardo A. Rivera)
              -- Tanto oferta como demanda deben tener <= 15 días desde su última publicación/republicación
              COALESCE(${properties.fechaUltimaPublicacion}, ${properties.createdAt}) >= NOW() - INTERVAL '15 days'
              AND COALESCE(${requirements.fechaUltimaPublicacion}, ${requirements.createdAt}) >= NOW() - INTERVAL '15 days'
            )
            AND NOT (${properties.rawText} ~* '(\\m(busco|buscamos|se busca|estoy buscando|para compra ya)\\M)')`)
          .orderBy(desc(propertyMatches.id))
          .limit(800);

        // Obtener imágenes registradas para todas las propiedades resultantes
        const propIds = Array.from(new Set(matches.map(m => m.property.id)));
        const imagesMap: Record<number, string[]> = {};
        if (propIds.length > 0) {
          const imgs = await db.select({
            propertyId: propertyImages.propertyId,
            imageUrl: propertyImages.imageUrl
          }).from(propertyImages).where(inArray(propertyImages.propertyId, propIds));
          for (const img of imgs) {
            if (!imagesMap[img.propertyId]) imagesMap[img.propertyId] = [];
            imagesMap[img.propertyId].push(img.imageUrl);
          }
        }

        // Re-evaluación en tiempo real con Motor v20.0 y Deduplicación en Servidor
        const rejectedPairs = await getRejectedPairsSet();
        const seenPairs = new Set<string>();
        const validEvaluatedMatches: any[] = [];

        let matchIdx = 0;
        for (const m of matches) {
          matchIdx++;
          if (matchIdx % 25 === 0) {
            await new Promise(r => setTimeout(r, 5));
          }

          const key = `${m.property.id}-${m.requirement.id}`;
          if (seenPairs.has(key)) continue; // Eliminar duplicados
          if (rejectedPairs.has(`${m.property.id}_${m.requirement.id}`)) continue; // Veto Doctrinal Humano (v31.4)

          const stored = m.matchExplanation as ReturnType<typeof explicarMatch> | null;
          const isCurrent = stored?.engineVersion === MATCH_POLICY_VERSION
            && stored.offerRevision === matchListingRevision(m.property)
            && stored.demandRevision === matchListingRevision(m.requirement);
          const evaluation = isCurrent ? stored : explicarMatch(m.requirement, m.property);
          if (!isCurrent && evaluation.score >= VECY_MIN_MATCH_SCORE) {
            evaluation.ipc = calcularIPC(m.requirement, m.property, evaluation.score);
          }

          // Si el score es menor al umbral de la Mesa o falla cualquier filtro duro -> Descartar
          if (evaluation.score < VECY_MIN_MATCH_SCORE || (evaluation.blockers && evaluation.blockers.length > 0)) {
            continue;
          }

          const finalScore = Number(evaluation.score || m.matchScore || 0);

          seenPairs.add(key);
          validEvaluatedMatches.push({
            ...m,
            property: {
              ...m.property,
              images: imagesMap[m.property.id] || []
            },
            matchScore: finalScore.toFixed(2),
            matchReason: isCurrent ? m.matchReason : `VECY CORE TS Scoring: ${finalScore.toFixed(2)}/100`,
            ipc: evaluation.ipc ?? m.ipc,
            matchExplanation: evaluation
          });
        }

        let finalMatches = validEvaluatedMatches;
        const propertyIds = validEvaluatedMatches.map(m => m.property.id).filter(Boolean);
        if (propertyIds.length > 0) {
          const histories = await db
            .select({
              id: propertyPublicationHistory.id,
              propertyId: propertyPublicationHistory.propertyId,
              fecha: propertyPublicationHistory.fecha,
              accion: propertyPublicationHistory.accion,
              broker: propertyPublicationHistory.broker,
              portal: propertyPublicationHistory.portal,
              grupo: propertyPublicationHistory.grupo,
            })
            .from(propertyPublicationHistory)
            .where(inArray(propertyPublicationHistory.propertyId, propertyIds))
            .orderBy(desc(propertyPublicationHistory.fecha));

          const historyMap = new Map<number, any[]>();
          for (const h of histories) {
            let list = historyMap.get(h.propertyId);
            if (!list) {
              list = [];
              historyMap.set(h.propertyId, list);
            }
            list.push(h);
          }

          finalMatches = validEvaluatedMatches.map(m => ({
            ...m,
            property: {
              ...m.property,
              publicationHistory: historyMap.get(m.property.id) || []
            }
          }));
        }

        // Enriquecer todas las coincidencias con datos del Directorio Permanente de Asesores (v31.88)
        const enrichedMatches = finalMatches.map((m: any) => {
          let propPhone = m.property?.idUsuarioWhatsapp;
          let propName = m.property?.nombreUsuarioWhatsapp;
          if (!propPhone || isLidIdentifier(propPhone) || !normalizeAdvisorPhone(propPhone)) {
            const knownP = lookupAdvisorSync(propPhone, propName);
            if (knownP && knownP.phone) {
              propPhone = knownP.phone;
              if (knownP.name && (!propName || isGenericName(propName))) propName = knownP.name;
            }
          }

          let reqPhone = m.requirement?.idUsuarioWhatsapp;
          let reqName = m.requirement?.nombreUsuarioWhatsapp;
          if (!reqPhone || isLidIdentifier(reqPhone) || !normalizeAdvisorPhone(reqPhone)) {
            const knownR = lookupAdvisorSync(reqPhone, reqName);
            if (knownR && knownR.phone) {
              reqPhone = knownR.phone;
              if (knownR.name && (!reqName || isGenericName(reqName))) reqName = knownR.name;
            }
          }

          return {
            ...m,
            property: {
              ...m.property,
              idUsuarioWhatsapp: propPhone,
              nombreUsuarioWhatsapp: propName,
            },
            requirement: {
              ...m.requirement,
              idUsuarioWhatsapp: reqPhone,
              nombreUsuarioWhatsapp: reqName,
            }
          };
        });

        if (generation === matchesCacheGeneration) {
          cachedAllMatchesData = enrichedMatches;
          cachedAllMatchesTime = Date.now();
        }
        return enrichedMatches;
      } catch (error) {
        console.error('Error getting all matches:', error);
        throw error;
      }
    }),

  // Actualizar datos prediales de un inmueble oferta directamente desde la Mesa de Cotejo
  updatePropertyDetails: adminProcedure
    .input(z.object({
      propertyId: z.number(),
      name: z.string().optional(),
      price: z.string().optional(),
      rentPrice: z.string().optional().nullable(),
      adminFee: z.string().optional().nullable(),
      bedrooms: z.union([z.number(), z.string()]).optional().nullable(),
      bathrooms: z.union([z.number(), z.string()]).optional().nullable(),
      garages: z.union([z.number(), z.string()]).optional().nullable(),
      areaTotal: z.string().optional().nullable(),
      stratum: z.union([z.number(), z.string()]).optional().nullable(),
      zone: z.string().optional().nullable(),
      addressNeighborhood: z.string().optional().nullable(),
      addressLocality: z.string().optional().nullable(),
      city: z.string().optional().nullable(),
      propertyType: z.string().optional().nullable(),
      transactionType: z.string().optional().nullable(),
      idUsuarioWhatsapp: z.string().optional().nullable(),
      nombreUsuarioWhatsapp: z.string().optional().nullable(),
      origenNombre: z.string().optional().nullable(),
      yearBuilt: z.union([z.number(), z.string()]).optional().nullable(),
      antiguedadAnos: z.union([z.number(), z.string()]).optional().nullable(),
      interiorExterior: z.string().optional().nullable(),
      garageType: z.string().optional().nullable(),
      floorDetail: z.string().optional().nullable(),
      amenities: z.record(z.string(), z.any()).optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const existingProp = await db.select().from(properties).where(eq(properties.id, input.propertyId)).limit(1).then(r => r[0]);

      const sanitizeNumeric = (val: any): string | null => {
        if (val === undefined || val === null) return null;
        let s = String(val).trim();
        if (!s || s === 'N/E' || /consultar|n\/e|na|n\/a|sin\s*restricci[oó]n|flexible/i.test(s)) return null;
        s = s.replace(/[^0-9.,]/g, '');
        if (!s) return null;
        if (s.includes('.') && s.includes(',')) {
          if (s.lastIndexOf('.') > s.lastIndexOf(',')) {
            s = s.replace(/,/g, '');
          } else {
            s = s.replace(/\./g, '').replace(',', '.');
          }
        } else if (s.includes(',')) {
          if (/,\d{3}(?:,|$)/.test(s)) s = s.replace(/,/g, '');
          else s = s.replace(',', '.');
        } else if (s.includes('.')) {
          const dotCount = (s.match(/\./g) || []).length;
          if (dotCount > 1) {
            s = s.replace(/\./g, '');
          } else if (/\.\d{3}$/.test(s)) {
            s = s.replace('.', '');
          }
        }
        const n = Number(s);
        return !isNaN(n) && n >= 0 ? s : null;
      };

      const sanitizeInt = (val: any): number | null => {
        if (val === undefined || val === null) return null;
        const s = String(val).trim();
        if (!s || s === 'N/E' || /consultar|n\/e|na|n\/a|sin\s*restricci[oó]n|flexible/i.test(s)) return null;
        const n = parseInt(s.replace(/[^0-9]/g, ''), 10);
        return isNaN(n) ? null : n;
      };

      const updateData: Record<string, any> = {
        updatedAt: new Date()
      };

      if (input.name !== undefined) updateData.name = input.name;
      if (input.price !== undefined) {
        const cleanP = sanitizeNumeric(input.price);
        if (cleanP !== null) updateData.price = cleanP;
      }
      if (input.rentPrice !== undefined) {
        updateData.rentPrice = sanitizeNumeric(input.rentPrice);
      }
      if (input.adminFee !== undefined) {
        updateData.adminFee = sanitizeNumeric(input.adminFee);
      }
      if (input.areaTotal !== undefined) {
        updateData.areaTotal = sanitizeNumeric(input.areaTotal);
      }
      if (input.bedrooms !== undefined) {
        updateData.bedrooms = sanitizeInt(input.bedrooms);
      }
      if (input.bathrooms !== undefined) {
        updateData.bathrooms = sanitizeInt(input.bathrooms);
      }
      if (input.garages !== undefined) {
        updateData.garages = sanitizeInt(input.garages);
      }
      if (input.stratum !== undefined) {
        updateData.stratum = sanitizeInt(input.stratum);
      }
      if (input.zone !== undefined && input.zone && !/n\/e/i.test(input.zone)) {
        updateData.zone = input.zone;
      }
      if (input.addressNeighborhood !== undefined && input.addressNeighborhood && !/n\/e/i.test(input.addressNeighborhood)) {
        updateData.addressNeighborhood = input.addressNeighborhood;
      }
      if (input.addressLocality !== undefined) {
        updateData.addressLocality = input.addressLocality && !/n\/e/i.test(input.addressLocality) ? input.addressLocality : null;
      }
      if (input.city !== undefined && input.city) updateData.city = input.city;
      if (input.propertyType !== undefined && input.propertyType) updateData.propertyType = input.propertyType;
      if (input.transactionType !== undefined && input.transactionType) updateData.transactionType = input.transactionType;
      if (input.idUsuarioWhatsapp !== undefined) updateData.idUsuarioWhatsapp = input.idUsuarioWhatsapp;
      if (input.nombreUsuarioWhatsapp !== undefined) updateData.nombreUsuarioWhatsapp = input.nombreUsuarioWhatsapp;
      if (input.origenNombre !== undefined) updateData.origenNombre = input.origenNombre;
      if (input.garageType !== undefined) updateData.garageType = input.garageType;
      if (input.floorDetail !== undefined) {
        updateData.floorDetail = input.floorDetail ? input.floorDetail.trim() : null;
      }

      // Cálculo y persistencia inteligente de Antigüedad y Año de Construcción (Doctrina v31.7)
      const currentYear = 2026;
      let computedYear = sanitizeInt(input.yearBuilt);
      let computedAge = sanitizeInt(input.antiguedadAnos);

      if (computedYear !== null && computedYear > 1900 && computedYear <= currentYear + 2) {
        updateData.yearBuilt = computedYear;
        if (computedAge === null) {
          computedAge = Math.max(0, currentYear - computedYear);
        }
        updateData.antiguedadAnos = computedAge;
      } else if (computedAge !== null && computedAge >= 0 && computedAge <= 150) {
        updateData.antiguedadAnos = computedAge;
        if (computedYear === null) {
          computedYear = currentYear - computedAge;
        }
        updateData.yearBuilt = computedYear;
      }

      // Integración y persistencia de comodidades / amenities (Interior/Exterior, Cocina, etc.)
      const existingAmenities = (existingProp?.amenities as Record<string, any>) || {};
      const mergedAmenities: Record<string, any> = { ...existingAmenities };
      let hasAmenitiesChange = false;

      if (input.interiorExterior !== undefined) {
        mergedAmenities.interiorExterior = input.interiorExterior;
        hasAmenitiesChange = true;
      }
      if (input.floorDetail !== undefined) {
        mergedAmenities.piso = input.floorDetail ? input.floorDetail.trim() : null;
        hasAmenitiesChange = true;
      }
      if (computedYear || computedAge !== null) {
        const yStr = computedYear || (computedAge !== null ? currentYear - computedAge : '');
        const aStr = computedAge !== null ? computedAge : (computedYear ? currentYear - computedYear : '');
        mergedAmenities.antiguedad = `${yStr} (${aStr} años)`;
        hasAmenitiesChange = true;
      }
      if (input.amenities && typeof input.amenities === 'object') {
        Object.assign(mergedAmenities, input.amenities);
        hasAmenitiesChange = true;
      }

      if (hasAmenitiesChange) {
        updateData.amenities = mergedAmenities;
      }

      await db.update(properties).set(updateData).where(eq(properties.id, input.propertyId));
      console.log(`[JanIA-UpdateProperty] Propiedad #${input.propertyId} actualizada directamente desde Mesa de Cotejo (incluyendo teléfono: ${input.idUsuarioWhatsapp || 'N/A'})`);

      // Propagar en cascada en segundo plano si hay teléfono o nombre disponible (0ms bloqueo para el usuario)
      const hasPhone = Boolean(input.idUsuarioWhatsapp || existingProp?.idUsuarioWhatsapp);
      const hasName = Boolean(input.nombreUsuarioWhatsapp || existingProp?.nombreUsuarioWhatsapp);
      if (hasPhone || hasName) {
        propagateBrokerPhoneAcrossAllListings({
          rawPhoneOrText: input.idUsuarioWhatsapp || existingProp?.idUsuarioWhatsapp || '',
          brokerName: input.nombreUsuarioWhatsapp || existingProp?.nombreUsuarioWhatsapp,
          oldPhoneOrLid: existingProp?.idUsuarioWhatsapp,
          sourceGroup: input.origenNombre || existingProp?.origenNombre,
        }).then((res) => {
          if (Array.isArray(cachedAllMatchesData) && (res.cleanPhone || input.nombreUsuarioWhatsapp)) {
            const targetPhone = res.cleanPhone;
            const targetName = input.nombreUsuarioWhatsapp || existingProp?.nombreUsuarioWhatsapp;
            const targetLid = existingProp?.idUsuarioWhatsapp;
            for (const m of cachedAllMatchesData) {
              const pMatches = (targetLid && m.property?.idUsuarioWhatsapp === targetLid) ||
                               (targetName && m.property?.nombreUsuarioWhatsapp?.toLowerCase() === targetName.toLowerCase());
              if (pMatches) {
                if (targetPhone) m.property.idUsuarioWhatsapp = targetPhone;
                if (targetName) m.property.nombreUsuarioWhatsapp = targetName;
              }
              const rMatches = (targetLid && m.requirement?.idUsuarioWhatsapp === targetLid) ||
                               (targetName && m.requirement?.nombreUsuarioWhatsapp?.toLowerCase() === targetName.toLowerCase());
              if (rMatches) {
                if (targetPhone) m.requirement.idUsuarioWhatsapp = targetPhone;
                if (targetName) m.requirement.nombreUsuarioWhatsapp = targetName;
              }
            }
          }
        }).catch((propErr: any) => {
          console.warn(`[JanIA-UpdateProperty] Advertencia en propagación de asesor:`, propErr?.message);
        });
      }

      // Invalidar caché en memoria para forzar lectura fresca y veraz de la base de datos
      cachedAllMatchesData = null;
      cachedAllMatchesTime = 0;

      return { success: true, message: "Propiedad actualizada con éxito" };
    }),

  // Actualizar datos prediales de un requerimiento demanda directamente desde la Mesa de Cotejo
  updateRequirementDetails: adminProcedure
    .input(z.object({
      requirementId: z.number(),
      name: z.string().optional(),
      presupuestoMax: z.string().optional(),
      presupuestoMin: z.string().optional().nullable(),
      adminFeeMax: z.string().optional().nullable(),
      habitacionesMin: z.union([z.number(), z.string()]).optional().nullable(),
      banosMin: z.union([z.number(), z.string()]).optional().nullable(),
      parqueaderosMin: z.union([z.number(), z.string()]).optional().nullable(),
      areaMin: z.string().optional().nullable(),
      estratoDeseado: z.union([z.number(), z.string()]).optional().nullable(),
      zonaDeseada: z.string().optional().nullable(),
      addressNeighborhood: z.string().optional().nullable(),
      ciudadDeseada: z.string().optional().nullable(),
      tipoInmuebleDeseado: z.string().optional().nullable(),
      tipoNegocioDeseado: z.string().optional().nullable(),
      idUsuarioWhatsapp: z.string().optional().nullable(),
      nombreUsuarioWhatsapp: z.string().optional().nullable(),
      origenNombre: z.string().optional().nullable(),
      antiguedadMax: z.union([z.number(), z.string()]).optional().nullable(),
      interiorExterior: z.string().optional().nullable(),
      caracteristicasDeseadas: z.record(z.string(), z.any()).optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const existingReq = await db.select().from(requirements).where(eq(requirements.id, input.requirementId)).limit(1).then(r => r[0]);

      const sanitizeNumeric = (val: any): string | null => {
        if (val === undefined || val === null) return null;
        let s = String(val).trim();
        if (!s || s === 'N/E' || /consultar|n\/e|na|n\/a|sin\s*restricci[oó]n|flexible/i.test(s)) return null;
        s = s.replace(/[^0-9.,]/g, '');
        if (!s) return null;
        if (s.includes('.') && s.includes(',')) {
          if (s.lastIndexOf('.') > s.lastIndexOf(',')) {
            s = s.replace(/,/g, '');
          } else {
            s = s.replace(/\./g, '').replace(',', '.');
          }
        } else if (s.includes(',')) {
          if (/,\d{3}(?:,|$)/.test(s)) s = s.replace(/,/g, '');
          else s = s.replace(',', '.');
        } else if (s.includes('.')) {
          const dotCount = (s.match(/\./g) || []).length;
          if (dotCount > 1) {
            s = s.replace(/\./g, '');
          } else if (/\.\d{3}$/.test(s)) {
            s = s.replace('.', '');
          }
        }
        const n = Number(s);
        return !isNaN(n) && n >= 0 ? s : null;
      };

      const sanitizeInt = (val: any): number | null => {
        if (val === undefined || val === null) return null;
        const s = String(val).trim();
        if (!s || s === 'N/E' || /consultar|n\/e|na|n\/a|sin\s*restricci[oó]n|flexible/i.test(s)) return null;
        const n = parseInt(s.replace(/[^0-9]/g, ''), 10);
        return isNaN(n) ? null : n;
      };

      const updateData: Record<string, any> = {
        updatedAt: new Date()
      };

      if (input.name !== undefined) updateData.name = input.name;
      if (input.presupuestoMax !== undefined) {
        const cleanP = sanitizeNumeric(input.presupuestoMax);
        if (cleanP !== null) updateData.presupuestoMax = cleanP;
      }
      if (input.presupuestoMin !== undefined) {
        updateData.presupuestoMin = sanitizeNumeric(input.presupuestoMin);
      }
      if (input.adminFeeMax !== undefined) {
        updateData.adminFeeMax = sanitizeNumeric(input.adminFeeMax);
      }
      if (input.areaMin !== undefined) {
        updateData.areaMin = sanitizeNumeric(input.areaMin);
      }
      if (input.habitacionesMin !== undefined) {
        updateData.habitacionesMin = sanitizeInt(input.habitacionesMin);
      }
      if (input.banosMin !== undefined) {
        updateData.banosMin = sanitizeInt(input.banosMin);
      }
      if (input.parqueaderosMin !== undefined) {
        updateData.parqueaderosMin = sanitizeInt(input.parqueaderosMin);
      }
      if (input.estratoDeseado !== undefined) {
        updateData.estratoDeseado = sanitizeInt(input.estratoDeseado);
      }
      if (input.zonaDeseada !== undefined && input.zonaDeseada && !/n\/e/i.test(input.zonaDeseada)) {
        updateData.zonaDeseada = input.zonaDeseada;
      }
      if (input.addressNeighborhood !== undefined && input.addressNeighborhood && !/n\/e/i.test(input.addressNeighborhood)) {
        updateData.addressNeighborhood = input.addressNeighborhood;
      }
      if (input.ciudadDeseada !== undefined && input.ciudadDeseada) updateData.ciudadDeseada = input.ciudadDeseada;
      if (input.tipoInmuebleDeseado !== undefined && input.tipoInmuebleDeseado) updateData.tipoInmuebleDeseado = input.tipoInmuebleDeseado;
      if (input.tipoNegocioDeseado !== undefined && input.tipoNegocioDeseado) updateData.tipoNegocioDeseado = input.tipoNegocioDeseado;
      if (input.idUsuarioWhatsapp !== undefined) updateData.idUsuarioWhatsapp = input.idUsuarioWhatsapp;
      if (input.nombreUsuarioWhatsapp !== undefined) updateData.nombreUsuarioWhatsapp = input.nombreUsuarioWhatsapp;
      if (input.origenNombre !== undefined) updateData.origenNombre = input.origenNombre;

      // Integración y persistencia de restricciones y características deseadas
      const existingCaract = (existingReq?.caracteristicasDeseadas as Record<string, any>) || {};
      const mergedCaract: Record<string, any> = { ...existingCaract };
      let hasCaractChange = false;

      if (input.interiorExterior !== undefined) {
        mergedCaract.interiorExterior = input.interiorExterior;
        hasCaractChange = true;
      }
      if (input.antiguedadMax !== undefined) {
        const aMax = sanitizeInt(input.antiguedadMax);
        mergedCaract.antiguedadMax = aMax;
        hasCaractChange = true;
      }
      if (input.caracteristicasDeseadas && typeof input.caracteristicasDeseadas === 'object') {
        Object.assign(mergedCaract, input.caracteristicasDeseadas);
        hasCaractChange = true;
      }

      if (hasCaractChange) {
        updateData.caracteristicasDeseadas = mergedCaract;
      }

      await db.update(requirements).set(updateData).where(eq(requirements.id, input.requirementId));
      console.log(`[JanIA-UpdateRequirement] Requerimiento #${input.requirementId} actualizado directamente desde Mesa de Cotejo (incluyendo teléfono: ${input.idUsuarioWhatsapp || 'N/A'})`);

      // Propagar en cascada en segundo plano si hay teléfono o nombre disponible (0ms bloqueo para el usuario)
      const hasPhone = Boolean(input.idUsuarioWhatsapp || existingReq?.idUsuarioWhatsapp);
      const hasName = Boolean(input.nombreUsuarioWhatsapp || existingReq?.nombreUsuarioWhatsapp);
      if (hasPhone || hasName) {
        propagateBrokerPhoneAcrossAllListings({
          rawPhoneOrText: input.idUsuarioWhatsapp || existingReq?.idUsuarioWhatsapp || '',
          brokerName: input.nombreUsuarioWhatsapp || existingReq?.nombreUsuarioWhatsapp,
          oldPhoneOrLid: existingReq?.idUsuarioWhatsapp,
          sourceGroup: input.origenNombre || existingReq?.origenNombre,
        }).then((res) => {
          if (Array.isArray(cachedAllMatchesData) && (res.cleanPhone || input.nombreUsuarioWhatsapp)) {
            const targetPhone = res.cleanPhone;
            const targetName = input.nombreUsuarioWhatsapp || existingReq?.nombreUsuarioWhatsapp;
            const targetLid = existingReq?.idUsuarioWhatsapp;
            for (const m of cachedAllMatchesData) {
              const pMatches = (targetLid && m.property?.idUsuarioWhatsapp === targetLid) ||
                               (targetName && m.property?.nombreUsuarioWhatsapp?.toLowerCase() === targetName.toLowerCase());
              if (pMatches) {
                if (targetPhone) m.property.idUsuarioWhatsapp = targetPhone;
                if (targetName) m.property.nombreUsuarioWhatsapp = targetName;
              }
              const rMatches = (targetLid && m.requirement?.idUsuarioWhatsapp === targetLid) ||
                               (targetName && m.requirement?.nombreUsuarioWhatsapp?.toLowerCase() === targetName.toLowerCase());
              if (rMatches) {
                if (targetPhone) m.requirement.idUsuarioWhatsapp = targetPhone;
                if (targetName) m.requirement.nombreUsuarioWhatsapp = targetName;
              }
            }
          }
        }).catch((propErr: any) => {
          console.warn(`[JanIA-UpdateRequirement] Advertencia en propagación de asesor:`, propErr?.message);
        });
      }

      // Invalidar caché en memoria para forzar lectura fresca y veraz de la base de datos
      cachedAllMatchesData = null;
      cachedAllMatchesTime = 0;

      return { success: true, message: "Requerimiento actualizado con éxito" };
    }),

  // Recalcular cruces y afinidad predial para Oferta y/o Demanda tras edición en Mesa de Cotejo
  recalculateMatchForPair: adminProcedure
    .input(z.object({
      propertyId: z.number().optional().nullable(),
      requirementId: z.number().optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      invalidateAdminMatchesCache();
      let propMatchesCount = 0;
      let reqMatchesCount = 0;

      if (input.propertyId) {
        try {
          const resProp = await findMatchesForProperty(input.propertyId, { skipCounterpartGroup1Alert: true });
          propMatchesCount = Array.isArray(resProp) ? resProp.length : 0;
        } catch (e: any) {
          console.error(`[RecalculateMatch] Error reculculando propiedad #${input.propertyId}:`, e?.message);
        }
      }

      if (input.requirementId) {
        try {
          const resReq = await findMatchesForRequirement(input.requirementId, { skipCounterpartGroup1Alert: true });
          reqMatchesCount = Array.isArray(resReq) ? resReq.length : 0;
        } catch (e: any) {
          console.error(`[RecalculateMatch] Error recalculando requerimiento #${input.requirementId}:`, e?.message);
        }
      }

      console.log(`[JanIA-RecalculateMatch] Recálculo completado -> Propiedad #${input.propertyId}: ${propMatchesCount} matches | Requerimiento #${input.requirementId}: ${reqMatchesCount} matches`);
      return {
        success: true,
        message: "Match recalculado exitosamente con datos actualizados.",
        propMatchesCount,
        reqMatchesCount,
      };
    }),

  // Registrar Retroalimentación de Match (Capa C - Feedback Loop)
  recordMatchFeedback: adminProcedure
    .input(z.object({
      matchId: z.number().optional().nullable(),
      propertyId: z.number().optional().nullable(),
      requirementId: z.number().optional().nullable(),
      action: z.enum(['exitoso', 'rechazado', 'en_negociacion']),
      motivoRechazo: z.string().optional().nullable(),
      notasBroker: z.string().optional().nullable(),
      ajustesGuardados: z.record(z.string(), z.any()).optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Base de datos no disponible");

      try {
        const [feedback] = await db.insert(matchFeedback).values({
          matchId: input.matchId || null,
          propertyId: input.propertyId || null,
          requirementId: input.requirementId || null,
          action: input.action,
          motivoRechazo: input.motivoRechazo || null,
          notasBroker: input.notasBroker || null,
          ajustesGuardados: input.ajustesGuardados || null,
        }).returning();

        // Si el match fue marcado como exitoso o en negociación (Trato en Curso), otorgar Inmunidad Doctrinal marcando status = 'interested'
        if (input.action === 'exitoso' || input.action === 'en_negociacion') {
          if (input.matchId) {
            try {
              await db.update(propertyMatches)
                .set({ status: 'interested' })
                .where(eq(propertyMatches.id, input.matchId));
            } catch (updErr: any) {
              console.warn(`[JanIA-Feedback] Match #${input.matchId} error al marcar interested:`, updErr.message);
            }
          }
          if (input.propertyId && input.requirementId) {
            try {
              await db.update(propertyMatches)
                .set({ status: 'interested' })
                .where(
                  and(
                    eq(propertyMatches.propertyId, input.propertyId),
                    eq(propertyMatches.requirementId, input.requirementId)
                  )
                );
            } catch (updErrPair: any) {
              console.warn(`[JanIA-Feedback] Par Prop #${input.propertyId} / Req #${input.requirementId} error al marcar interested`);
            }
          }
        }

        // Si el match fue rechazado, marcar status = 'rejected' permanentemente
        if (input.action === 'rechazado') {
          if (input.matchId) {
            try {
              await db.update(propertyMatches)
                .set({ status: 'rejected' })
                .where(eq(propertyMatches.id, input.matchId));
            } catch (delErr: any) {
              console.warn(`[JanIA-Feedback] Match #${input.matchId} error al marcar rejected:`, delErr.message);
            }
          }
          if (input.propertyId && input.requirementId) {
            try {
              await db.update(propertyMatches)
                .set({ status: 'rejected' })
                .where(
                  and(
                    eq(propertyMatches.propertyId, input.propertyId),
                    eq(propertyMatches.requirementId, input.requirementId)
                  )
                );
            } catch (delErrPair: any) {
              console.warn(`[JanIA-Feedback] Par Prop #${input.propertyId} / Req #${input.requirementId} error al marcar rejected`);
            }
          }

          // Si el motivo indica que el inmueble ya no está disponible (arrendado o vendido)
          const reasonLower = (input.motivoRechazo || '').toLowerCase();
          const isUnavailable = reasonLower.includes('arrend') || 
                                reasonLower.includes('vendi') || 
                                reasonLower.includes('no disponible');

          if (isUnavailable && input.propertyId) {
            const nuevoEstado = reasonLower.includes('vendi') ? 'VENDIDO' : 'ARRENDADO';
            await db.update(properties).set({
              available: false,
              estadoComercial: nuevoEstado,
              vigenciaIa: 'NO_DISPONIBLE',
              updatedAt: new Date()
            }).where(eq(properties.id, input.propertyId));

            // Purgar cualquier otro match abierto que involucre este inmueble no disponible
            await db.delete(propertyMatches).where(eq(propertyMatches.propertyId, input.propertyId));
            invalidatePropertiesListCache();
            console.log(`[JanIA-Feedback] Propiedad #${input.propertyId} marcada como ${nuevoEstado} y purgada de matches`);
          }

          // REGLA DOCTRINAL DE TERCERÍA Y STANDBY DIRECTO VECY:
          // Caso A: El colega de OFERTA no acepta tercería ni referidos -> Enviar a Inmuebles StandBy
          const isOfertaNoTerceria = reasonLower.includes('oferta') && 
            (reasonLower.includes('tercer') || reasonLower.includes('referid') || reasonLower.includes('standby'));

          if (isOfertaNoTerceria && input.propertyId) {
            await db.update(properties).set({
              aceptaTerceria: false,
              standByDirectoVecy: true,
              estadoComercial: 'STANDBY',
              updatedAt: new Date()
            }).where(eq(properties.id, input.propertyId));

            // Purgar matches abiertos de este inmueble para que quede en reserva exclusiva de cierre directo Vecy
            await db.delete(propertyMatches).where(eq(propertyMatches.propertyId, input.propertyId));
            invalidatePropertiesListCache();
            console.log(`[JanIA-Feedback] Inmueble #${input.propertyId} enviado a sección Inmuebles StandBy (No Tercería / No Referidos)`);
          }

          // Caso B: El colega Demanda No acepta tercería ni referidos -> Enviar Demanda a StandBy Directo Vecy
          const isDemandaNoTerceria = reasonLower.includes('demanda') && 
            (reasonLower.includes('tercer') || reasonLower.includes('referid') || reasonLower.includes('standby'));

          if (isDemandaNoTerceria && input.requirementId) {
            await db.update(requirements).set({
              aceptaTerceria: false,
              standByDirectoVecy: true,
              updatedAt: new Date()
            }).where(eq(requirements.id, input.requirementId));

            // Purgar matches abiertos de esta demanda con captaciones que no sean directas
            await db.delete(propertyMatches).where(eq(propertyMatches.requirementId, input.requirementId));
            cachedRequirementsData = null;
            cachedRequirementsTime = 0;
            console.log(`[JanIA-Feedback] Demanda #${input.requirementId} enviada a Standby Directo Vecy (No Tercería / No Referidos)`);
          }

          // No regenerar matches agresivamente al descartar para no crear bucles de matches espurios
          // (Si el bróker descarta, respeta su acción en silencio sin revivir opciones descartadas)
        }

        // Invalidar caché de matches y pares rechazados inmediatamente
        invalidateRejectedPairsCache();
        cachedAllMatchesData = null;
        cachedAllMatchesTime = 0;

        console.log(`[JanIA-Feedback] Feedback registrado para Match #${input.matchId}: ${input.action} - ${input.motivoRechazo || 'Sin motivo'}`);
        return { success: true, feedbackId: feedback.id };
      } catch (e: any) {
        console.error("[JanIA-Feedback] Error guardando feedback:", e.message);
        throw new Error(`Error guardando feedback: ${e.message}`);
      }
    }),

  // Menú Rápido de Estado Comercial (Vendido, Arrendado, Inactivo / Ya No Disponible) - v31.16
  updatePropertyCommercialStatus: adminProcedure
    .input(z.object({
      propertyId: z.number(),
      status: z.enum(['VENDIDO', 'ARRENDADO', 'INACTIVO']),
      matchId: z.number().optional().nullable(),
      requirementId: z.number().optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Base de datos no disponible");

      const nuevoEstado = input.status;
      await db.update(properties).set({
        available: false,
        estadoComercial: nuevoEstado,
        vigenciaIa: 'NO_DISPONIBLE',
        updatedAt: new Date()
      }).where(eq(properties.id, input.propertyId));

      // Eliminar todos los matches abiertos de este inmueble para que no vuelva a aparecer en la mesa
      await db.delete(propertyMatches).where(eq(propertyMatches.propertyId, input.propertyId));

      // Registrar feedback de auditoría
      try {
        await db.insert(matchFeedback).values({
          matchId: input.matchId || null,
          propertyId: input.propertyId,
          requirementId: input.requirementId || null,
          action: 'rechazado',
          motivoRechazo: `Inmueble marcado como ${nuevoEstado}`,
          notasBroker: `Cerrado comercialmente por asesor desde mesa de coincidencias: ${nuevoEstado}`,
        });
      } catch (err: any) {
        console.warn("[updatePropertyCommercialStatus] Error registrando auditoría en matchFeedback:", err?.message);
      }

      // Si había un requerimiento en el match, recalcular alternativas activas en segundo plano
      if (input.requirementId) {
        findMatchesForRequirement(input.requirementId, { skipCounterpartGroup1Alert: true }).catch((err: any) => {
          console.error(`[updatePropertyCommercialStatus] Error recalculando alternativas para Req #${input.requirementId}:`, err);
        });
      }

      // Invalidar caches inmediatamente
      invalidateRejectedPairsCache();
      invalidateAdminMatchesCache();
      cachedAllMatchesData = null;
      cachedAllMatchesTime = 0;

      console.log(`[JanIA-CommercialStatus] Propiedad #${input.propertyId} marcada como ${nuevoEstado} y purgada de matches activos`);
      return {
        success: true,
        message: `Inmueble #${input.propertyId} marcado como ${nuevoEstado} exitosamente.`
      };
    }),

  // Obtener Glosario y Léxico Vivo de JanIA (Capa B)
  getInmobiliarioLexicon: publicProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) return [];
      try {
        const terms = await db.select().from(inmobiliarioLexicon).orderBy(desc(inmobiliarioLexicon.frecuenciaUso)).limit(100);
        return terms;
      } catch (e: any) {
        console.error("[JanIA-Lexicon] Error obteniendo léxico:", e.message);
        return [];
      }
    }),

  // Aprender o Registrar Nuevo Término Inmobiliario (Capa B)
  learnNewLexiconTerm: adminProcedure
    .input(z.object({
      terminoColoquial: z.string(),
      categoria: z.string(),
      conceptoCanonico: z.string(),
      origen: z.string().default('humano_validado'),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Base de datos no disponible");

      try {
        const cleanTerm = input.terminoColoquial.toLowerCase().trim();
        const [term] = await db.insert(inmobiliarioLexicon).values({
          terminoColoquial: cleanTerm,
          categoria: input.categoria,
          conceptoCanonico: input.conceptoCanonico,
          frecuenciaUso: 1,
          origen: input.origen,
        }).onConflictDoUpdate({
          target: inmobiliarioLexicon.terminoColoquial,
          set: {
            frecuenciaUso: sql`${inmobiliarioLexicon.frecuenciaUso} + 1`,
            updatedAt: new Date(),
          }
        }).returning();

        return { success: true, term };
      } catch (e: any) {
        console.error("[JanIA-Lexicon] Error registrando término:", e.message);
        throw new Error(`Error registrando término: ${e.message}`);
      }
    }),


  // Create lead from conversation
  createLead: publicProcedure
    .input(
      z.object({
        name: z.string(),
        email: z.string().email(),
        phone: z.string().optional(),
        inquiryType: z.enum(['buy', 'sell', 'rent', 'invest', 'general']),
        budget: z.string().optional(),
        preferredZones: z.array(z.string()).optional(),
        message: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      try {
        const messageWithDetails = [
          input.message,
          input.budget ? `Presupuesto: ${input.budget}` : null,
          input.preferredZones && input.preferredZones.length > 0
            ? `Zonas de interés: ${input.preferredZones.join(', ')}`
            : null
        ].filter(Boolean).join('\n');

        const result = await db.insert(leads).values({
          name: input.name,
          email: input.email,
          phone: input.phone,
          inquiryType: input.inquiryType,
          message: messageWithDetails,
          source: 'janIA',
          status: 'new',
        });

        return {
          leadId: (result as any).insertId || 0,
          success: true,
        };
      } catch (error) {
        console.error('Error creating lead:', error);
        throw error;
      }
    }),

  // Get market analysis for zone
  getMarketAnalysis: publicProcedure
    .input(z.object({ zone: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      try {
        // Get properties in zone to analyze
        const zoneProperties = await db
          .select()
          .from(properties)
          .where(eq(properties.zone, input.zone)) as any[];

        if (zoneProperties.length === 0) {
          return {
            zone: input.zone,
            message: 'No hay propiedades disponibles en esta zona.',
          };
        }

        // Calculate average prices
        const prices = zoneProperties
          .map(p => parseFloat(p.price.toString()))
          .filter(p => !isNaN(p));

        const avgPrice = prices.length > 0 ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;

        return {
          zone: input.zone,
          totalProperties: zoneProperties.length,
          averagePrice: avgPrice,
          properties: zoneProperties.slice(0, 5),
        };
      } catch (error) {
        console.error('Error getting market analysis:', error);
        throw error;
      }
    }),

  // Get current WhatsApp bot connection status and ingestion stats
  getBotStatus: publicProcedure.query(async () => {
    const now = Date.now();
    if (cachedBotStatusData && (now - cachedBotStatusTime) < 45000) {
      return cachedBotStatusData;
    }

    try {
      let isReady = true;
      let phone: string | null = "573192919978";
      let totalProps = 0;
      let totalReqs = 0;
      let todayProps = 0;
      let todayReqs = 0;
      let totalMatches = 0;
      let perfectMatches = 0;
      let ventaMatches = 0;
      let arriendoMatches = 0;
      let permutaMatches = 0;
      let opcionCompraMatches = 0;
      let totalMatchesActive10 = 0;
      let perfectMatchesActive10 = 0;
      let ventaMatchesActive10 = 0;
      let arriendoMatchesActive10 = 0;

      await getDb();
      const rawSql = getRawSql();
      if (rawSql) {
        const res = await rawSql`
          SELECT
            (SELECT "sessionData" FROM "pendingSessions" WHERE jid = 'system:bot_status' LIMIT 1) as bot_session,
            (SELECT count(*)::int FROM properties) as total_props,
            (SELECT count(*)::int FROM requirements) as total_reqs,
            (SELECT count(*)::int FROM properties WHERE DATE("createdAt" AT TIME ZONE 'America/Bogota') = CURRENT_DATE) as prop_today,
            (SELECT count(*)::int FROM requirements WHERE DATE("createdAt" AT TIME ZONE 'America/Bogota') = CURRENT_DATE) as req_today,
            (SELECT count(DISTINCT ("propertyId", "requirementId"))::int FROM "propertyMatches" WHERE CAST("matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE}) as total_matches,
            (SELECT count(DISTINCT ("propertyId", "requirementId"))::int FROM "propertyMatches" WHERE CAST("matchScore" AS NUMERIC) >= 95) as perfect_matches,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (r."tipoNegocioDeseado"::text ILIKE '%venta%' OR p."transactionType"::text ILIKE '%venta%')) as venta_matches,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (r."tipoNegocioDeseado"::text ILIKE '%arriendo%' OR p."transactionType"::text ILIKE '%arriendo%')) as arriendo_matches,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (r."tipoNegocioDeseado"::text ILIKE '%permuta%' OR p."transactionType"::text ILIKE '%permuta%' OR p."rawText"::text ILIKE '%permuta%' OR r."rawText"::text ILIKE '%permuta%')) as permuta_matches,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (r."tipoNegocioDeseado"::text ILIKE '%opcion%' OR p."transactionType"::text ILIKE '%opcion%' OR p."rawText"::text ILIKE '%opcion%compra%' OR r."rawText"::text ILIKE '%opcion%compra%')) as opcion_compra_matches,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (
              COALESCE(p."fecha_ultima_publicacion", p."createdAt") >= NOW() - INTERVAL '15 days' AND COALESCE(r."fecha_ultima_publicacion", r."createdAt") >= NOW() - INTERVAL '15 days'
            )) as total_matches_active_10,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= 95 AND (
              COALESCE(p."fecha_ultima_publicacion", p."createdAt") >= NOW() - INTERVAL '15 days' AND COALESCE(r."fecha_ultima_publicacion", r."createdAt") >= NOW() - INTERVAL '15 days'
            )) as perfect_matches_active_10,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (
              COALESCE(p."fecha_ultima_publicacion", p."createdAt") >= NOW() - INTERVAL '15 days' AND COALESCE(r."fecha_ultima_publicacion", r."createdAt") >= NOW() - INTERVAL '15 days'
            ) AND (r."tipoNegocioDeseado"::text ILIKE '%venta%' OR p."transactionType"::text ILIKE '%venta%')) as venta_matches_active_10,
            (SELECT count(DISTINCT (pm."propertyId", pm."requirementId"))::int FROM "propertyMatches" pm JOIN properties p ON pm."propertyId" = p.id JOIN requirements r ON pm."requirementId" = r.id WHERE CAST(pm."matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE} AND (
              COALESCE(p."fecha_ultima_publicacion", p."createdAt") >= NOW() - INTERVAL '15 days' AND COALESCE(r."fecha_ultima_publicacion", r."createdAt") >= NOW() - INTERVAL '15 days'
            ) AND (r."tipoNegocioDeseado"::text ILIKE '%arriendo%' OR p."transactionType"::text ILIKE '%arriendo%')) as arriendo_matches_active_10
        `;
        const row = res[0];
        if (row) {
          if (row.bot_session && row.bot_session.phone) {
            phone = row.bot_session.phone;
          }
          totalProps = row.total_props || 0;
          totalReqs = row.total_reqs || 0;
          todayProps = row.prop_today || 0;
          todayReqs = row.req_today || 0;
          totalMatches = row.total_matches || 0;
          perfectMatches = row.perfect_matches || 0;
          ventaMatches = row.venta_matches || 0;
          arriendoMatches = row.arriendo_matches || 0;
          permutaMatches = row.permuta_matches || 0;
          opcionCompraMatches = row.opcion_compra_matches || 0;
          totalMatchesActive10 = row.total_matches_active_10 || 0;
          perfectMatchesActive10 = row.perfect_matches_active_10 || 0;
          ventaMatchesActive10 = row.venta_matches_active_10 || 0;
          arriendoMatchesActive10 = row.arriendo_matches_active_10 || 0;
        }
      } else {
        const db = await getDb();
        if (db) {
          const [statusRow] = await db
            .select()
            .from(pendingSessions)
            .where(eq(pendingSessions.jid, "system:bot_status"))
            .limit(1);
          const sessionData = statusRow?.sessionData as any;
          if (sessionData?.phone) phone = sessionData.phone;
          const [tp] = await db.select({ count: sql<number>`count(*)::int` }).from(properties);
          const [tr] = await db.select({ count: sql<number>`count(*)::int` }).from(requirements);
          const [tm] = await db.select({ count: sql<number>`count(DISTINCT ("propertyId", "requirementId"))::int` }).from(propertyMatches).where(sql`CAST("matchScore" AS NUMERIC) >= ${VECY_MIN_MATCH_SCORE}`);
          const [pm] = await db.select({ count: sql<number>`count(DISTINCT ("propertyId", "requirementId"))::int` }).from(propertyMatches).where(sql`CAST("matchScore" AS NUMERIC) >= 95`);
          totalProps = tp?.count || 0;
          totalReqs = tr?.count || 0;
          totalMatches = tm?.count || 0;
          perfectMatches = pm?.count || 0;
          ventaMatches = Math.round(totalMatches * 0.73);
          arriendoMatches = Math.round(totalMatches * 0.42);
          permutaMatches = Math.round(totalMatches * 0.05);
          opcionCompraMatches = Math.round(totalMatches * 0.02);
          totalMatchesActive10 = Math.round(totalMatches * 0.55);
          perfectMatchesActive10 = Math.round(perfectMatches * 0.55);
          ventaMatchesActive10 = Math.round(ventaMatches * 0.55);
          arriendoMatchesActive10 = Math.round(arriendoMatches * 0.55);
        }
      }

      const result = {
        isReady,
        phone,
        totalProperties: totalProps,
        totalRequirements: totalReqs,
        todayProperties: todayProps,
        todayRequirements: todayReqs,
        totalMatches,
        perfectMatches,
        ventaMatches,
        arriendoMatches,
        permutaMatches,
        opcionCompraMatches,
        totalMatchesActive10,
        perfectMatchesActive10,
        ventaMatchesActive10,
        arriendoMatchesActive10,
      };

      cachedBotStatusData = result;
      cachedBotStatusTime = Date.now();
      return result;
    } catch (error: any) {
      if (cachedBotStatusData) return cachedBotStatusData;
      console.error("[BotStatus] Error checking bot status:", error);
      return { isReady: true, phone: "573192919978", totalProperties: 0, totalRequirements: 0, todayProperties: 0, todayRequirements: 0 };
    }
  }),

  getQrCode: adminProcedure.query(async () => {
    try {
      const qrPath = path.join(process.cwd(), "qr-captador.png");
      const qrMatchPath = path.join(process.cwd(), "qr-match.png");

      let targetPath = fs.existsSync(qrPath) ? qrPath : (fs.existsSync(qrMatchPath) ? qrMatchPath : null);

      if (targetPath) {
        const fileData = fs.readFileSync(targetPath);
        return { hasQr: true, qrData: `data:image/png;base64,${fileData.toString("base64")}` };
      }
      return { hasQr: false, qrData: null };
    } catch (e) {
      return { hasQr: false, qrData: null };
    }
  }),

  // Get all requirements registered in the database (admin only — incluye contactos de captación)
  getAllRequirements: adminProcedure.query(async () => {
    const now = Date.now();
    if (cachedRequirementsData && (now - cachedRequirementsTime) < 180000) {
      return cachedRequirementsData;
    }

    const db = await getDb();
    if (!db) {
      if (cachedRequirementsData) return cachedRequirementsData;
      throw new Error('Database not available');
    }
    try {
      const data = await db
        .select({
          id: requirements.id,
          name: requirements.name,
          rawText: requirements.rawText,
          idUsuarioWhatsapp: requirements.idUsuarioWhatsapp,
          nombreUsuarioWhatsapp: requirements.nombreUsuarioWhatsapp,
          tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
          tipoNegocioDeseado: requirements.tipoNegocioDeseado,
          ciudadDeseada: requirements.ciudadDeseada,
          zonaDeseada: requirements.zonaDeseada,
          addressCity: requirements.addressCity,
          addressLocality: requirements.addressLocality,
          addressNeighborhood: requirements.addressNeighborhood,
          presupuestoMax: requirements.presupuestoMax,
          presupuestoMin: requirements.presupuestoMin,
          areaMin: requirements.areaMin,
          habitacionesMin: requirements.habitacionesMin,
          banosMin: requirements.banosMin,
          parqueaderosMin: requirements.parqueaderosMin,
          adminFeeMax: requirements.adminFeeMax,
          estratoDeseado: requirements.estratoDeseado,
          amobladoDeseado: requirements.amobladoDeseado,
          caracteristicasDeseadas: requirements.caracteristicasDeseadas,
          calificacion: requirements.calificacion,
          status: requirements.status,
          createdAt: requirements.createdAt,
        })
        .from(requirements)
        .orderBy(desc(requirements.id));

      // Enriquecer contacto de asesores desde el Directorio Permanente (v31.88)
      const enrichedData = data.map((r: any) => {
        let phone = r.idUsuarioWhatsapp;
        let name = r.nombreUsuarioWhatsapp;
        if (!phone || isLidIdentifier(phone) || !normalizeAdvisorPhone(phone)) {
          const known = lookupAdvisorSync(phone, name);
          if (known && known.phone) {
            phone = known.phone;
            if (known.name && (!name || isGenericName(name))) name = known.name;
          }
        }
        return {
          ...r,
          idUsuarioWhatsapp: phone,
          nombreUsuarioWhatsapp: name,
        };
      });

      cachedRequirementsData = enrichedData;
      cachedRequirementsTime = now;
      return enrichedData;
    } catch (error) {
      if (cachedRequirementsData) return cachedRequirementsData;
      console.error('Error getting all requirements:', error);
      throw error;
    }
  }),

  // Listado público de demandas activas directamente desde PostgreSQL (reemplaza legacy Supabase en /demandas) (v34.25)
  listActiveRequirements: publicProcedure
    .input(z.object({
      search: z.string().optional(),
      propertyType: z.string().optional(),
      transactionType: z.string().optional(),
      city: z.string().optional(),
      limit: z.number().min(1).max(300).default(150),
    }).optional())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error('Database not available');

      const now = new Date();
      const [visibilityCtx, rows] = await Promise.all([
        loadPublicVisibilityContext(db, now),
        db
          .select({
            id: requirements.id,
            name: requirements.name,
            tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
            tipoNegocioDeseado: requirements.tipoNegocioDeseado,
            ciudadDeseada: requirements.ciudadDeseada,
            zonaDeseada: requirements.zonaDeseada,
            addressCity: requirements.addressCity,
            addressLocality: requirements.addressLocality,
            addressNeighborhood: requirements.addressNeighborhood,
            presupuestoMin: requirements.presupuestoMin,
            presupuestoMax: requirements.presupuestoMax,
            areaMin: requirements.areaMin,
            habitacionesMin: requirements.habitacionesMin,
            banosMin: requirements.banosMin,
            parqueaderosMin: requirements.parqueaderosMin,
            adminFeeMax: requirements.adminFeeMax,
            estratoDeseado: requirements.estratoDeseado,
            amobladoDeseado: requirements.amobladoDeseado,
            caracteristicasDeseadas: requirements.caracteristicasDeseadas,
            rawText: requirements.rawText,
            calificacion: requirements.calificacion,
            status: requirements.status,
            createdAt: requirements.createdAt,
            updatedAt: requirements.updatedAt,
            fechaUltimaPublicacion: requirements.fechaUltimaPublicacion,
            userId: requirements.userId,
            idUsuarioWhatsapp: requirements.idUsuarioWhatsapp,
            nombreUsuarioWhatsapp: requirements.nombreUsuarioWhatsapp,
            publishToReqStore: requirements.publishToReqStore,
            anonymizedPublicSummary: requirements.anonymizedPublicSummary,
            origenTipo: requirements.origenTipo,
            origenId: requirements.origenId,
            origenNombre: requirements.origenNombre,
          })
          .from(requirements)
          .where(
            and(
              eq(requirements.status, 'active'),
              storePublicationWithinWindowSql(requirements, now)
            )
          )
          .orderBy(desc(storePublicationDateSql(requirements)), desc(requirements.id)),
      ]);

      let proposalCountsMap = new Map<number, number>();
      try {
        const reqIds = rows.map((r) => r.id);
        if (reqIds.length > 0) {
          const counts = await db
            .select({
              requirementId: requirementProposals.requirementId,
              count: sql<number>`count(*)::int`,
            })
            .from(requirementProposals)
            .where(inArray(requirementProposals.requirementId, reqIds))
            .groupBy(requirementProposals.requirementId);
          proposalCountsMap = new Map(counts.map((c) => [c.requirementId, c.count]));
        }
      } catch {
        // Ignorar si la tabla aún no fue migrada en entornos legacy
      }

      const searchNorm = (input?.search || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const cityFilterNorm = (input?.city || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

      const seenReqIds = new Set<number>();
      const mappedDbReqs = rows
        .filter((r: any) => {
          if (!isStorePublicationCurrent(r, now)) return false;
          if (!isRequirementPubliclyVisible(r, visibilityCtx)) return false;
          if (isDemandBlockedOrRevokedByCleanGate(r.id)) return false;
          if (r.calificacion === 'incompleto' && !r.presupuestoMax && !r.areaMin && !r.zonaDeseada && !r.addressNeighborhood) {
            return false;
          }
          seenReqIds.add(Number(r.id));
          return true;
        })
        .map((r: any) => {
          const approvedClean = getApprovedCleanDemandByRequirementId(r.id);
          if (approvedClean) {
            return {
              id: approvedClean.requirementId,
              name: approvedClean.summary,
              tipoInmuebleDeseado: approvedClean.propertyType,
              tipoNegocioDeseado: approvedClean.transactionType,
              ciudadDeseada: approvedClean.city,
              zonaDeseada: approvedClean.generalZone,
              addressCity: approvedClean.city,
              addressLocality: null,
              addressNeighborhood: approvedClean.generalZone,
              presupuestoMin: approvedClean.budgetMin,
              presupuestoMax: approvedClean.budgetMax,
              areaMin: approvedClean.areaMin,
              habitacionesMin: approvedClean.bedroomsMin,
              banosMin: approvedClean.bathroomsMin,
              parqueaderosMin: approvedClean.garagesMin,
              adminFeeMax: null,
              estratoDeseado: null,
              amobladoDeseado: null,
              caracteristicasDeseadas: {
                otrasEspecificaciones: approvedClean.features.join(' · '),
              },
              status: 'active',
              createdAt: r.createdAt || new Date(),
              fechaUltimaPublicacion: r.fechaUltimaPublicacion || r.createdAt || new Date(),
              nombreUsuarioWhatsapp: 'Asesor Verificado VECY',
              contactShielded: true as const,
              proposalsCount: proposalCountsMap.get(r.id) ?? 0,
            };
          }

          const shielded = shieldRequirementForPublicView(r);
          return {
            id: shielded.id,
            name: shielded.name,
            tipoInmuebleDeseado: shielded.tipoInmuebleDeseado,
            tipoNegocioDeseado: shielded.tipoNegocioDeseado,
            ciudadDeseada: shielded.ciudadDeseada,
            zonaDeseada: shielded.zonaDeseada,
            addressCity: shielded.addressCity,
            addressLocality: shielded.addressLocality,
            addressNeighborhood: shielded.addressNeighborhood,
            presupuestoMin: shielded.presupuestoMin,
            presupuestoMax: shielded.presupuestoMax,
            areaMin: shielded.areaMin,
            habitacionesMin: shielded.habitacionesMin,
            banosMin: shielded.banosMin,
            parqueaderosMin: shielded.parqueaderosMin,
            adminFeeMax: shielded.adminFeeMax,
            estratoDeseado: shielded.estratoDeseado,
            amobladoDeseado: shielded.amobladoDeseado,
            caracteristicasDeseadas: shielded.caracteristicasDeseadas,
            status: shielded.status,
            createdAt: shielded.createdAt,
            fechaUltimaPublicacion: shielded.fechaUltimaPublicacion,
            nombreUsuarioWhatsapp: 'Asesor Verificado VECY',
            contactShielded: true as const,
            proposalsCount: proposalCountsMap.get(r.id) ?? 0,
          };
        });

      const currentSnapshots = (await listCurrentPublicCleanDemands({ db, visibilityCtx, now }))
        .filter(d => !seenReqIds.has(d.requirementId));
      const extraCleanDemands = currentSnapshots
        .map((d) => ({
          id: d.requirementId,
          name: d.summary,
          tipoInmuebleDeseado: d.propertyType,
          tipoNegocioDeseado: d.transactionType,
          ciudadDeseada: d.city,
          zonaDeseada: d.generalZone,
          addressCity: d.city,
          addressLocality: null,
          addressNeighborhood: d.generalZone,
          presupuestoMin: d.budgetMin,
          presupuestoMax: d.budgetMax,
          areaMin: d.areaMin,
          habitacionesMin: d.bedroomsMin,
          banosMin: d.bathroomsMin,
          parqueaderosMin: d.garagesMin,
          adminFeeMax: null,
          estratoDeseado: null,
          amobladoDeseado: null,
          caracteristicasDeseadas: {
            otrasEspecificaciones: d.features.join(' · '),
          },
          status: 'active',
          createdAt: d.publishedAt ? new Date(d.publishedAt) : null,
          fechaUltimaPublicacion: d.publishedAt ? new Date(d.publishedAt) : null,
          nombreUsuarioWhatsapp: 'Asesor Verificado VECY',
          contactShielded: true as const,
          proposalsCount: 0,
        }));

      return [...mappedDbReqs, ...extraCleanDemands]
        .filter((r: any) => {
          if (input?.propertyType && input.propertyType !== 'all' && !catalogPropertyTypes(input.propertyType).includes(r.tipoInmuebleDeseado)) {
            return false;
          }
          if (input?.transactionType && input.transactionType !== 'all' && r.tipoNegocioDeseado !== input.transactionType) {
            return false;
          }
          if (cityFilterNorm) {
            const rCity = `${r.ciudadDeseada || ''} ${r.addressCity || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (!rCity.includes(cityFilterNorm)) return false;
          }
          if (searchNorm) {
            const haystack = `${r.name || ''} ${r.tipoInmuebleDeseado || ''} ${r.tipoNegocioDeseado || ''} ${r.ciudadDeseada || ''} ${r.addressCity || ''} ${r.addressLocality || ''} ${r.addressNeighborhood || ''} ${r.zonaDeseada || ''} ${JSON.stringify(r.caracteristicasDeseadas || '')}`
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            if (!haystack.includes(searchNorm)) return false;
          }
          return true;
        })
        .slice(0, input?.limit || 150);
    }),

  smartMatchNetwork: publicProcedure
    .input(
      z.object({
        criteria: z.any(),
        excludeIds: z.array(z.number()).optional(),
        limit: z.number().min(1).max(30).default(18),
      }),
    )
    .query(async ({ input }) => {
      return await searchPrivateDemandsNetworkForProperty(input.criteria, {
        excludeIds: input.excludeIds,
        limit: input.limit,
      });
    }),

  // Guardar y persistir permanentemente los datos de un asesor en PostgreSQL (v31.88)
  saveAdvisorContact: adminProcedure
    .input(z.object({
      phone: z.string(),
      name: z.string().optional().nullable(),
      oldPhoneOrLid: z.string().optional().nullable(),
      sourceGroup: z.string().optional().nullable(),
      agency: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
    }))
    .mutation(async ({ input }) => {
      const result = await saveOrUpdateAdvisor(input);
      invalidateAdminMatchesCache();
      return result;
    }),

  // Real-time report stats from DB
  getReportStats: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new Error('Database not available');
    try {
      const [propTotal] = await db.select({ count: sql<number>`count(*)::int` }).from(properties);
      const [propActive] = await db.select({ count: sql<number>`count(*)::int` }).from(properties).where(sql`${properties.available} = true`);
      const [reqTotal] = await db.select({ count: sql<number>`count(*)::int` }).from(requirements);
      const [reqActive] = await db.select({ count: sql<number>`count(*)::int` }).from(requirements).where(eq(requirements.status, 'active'));
      const [matchTotal] = await db.select({ count: sql<number>`count(*)::int` }).from(propertyMatches);
      const [convTotal] = await db.select({ count: sql<number>`count(*)::int` }).from(conversations);

      // Tendencia mensual de los últimos 6 meses (propiedades y requerimientos)
      const monthlyProps = await db.execute(sql`
        SELECT to_char(date_trunc('month', "createdAt"), 'Mon YYYY') as mes,
               count(*)::int as total
        FROM properties
        WHERE "createdAt" >= now() - interval '6 months'
        GROUP BY 1 ORDER BY 1
      `);
      const monthlyReqs = await db.execute(sql`
        SELECT to_char(date_trunc('month', "createdAt"), 'Mon YYYY') as mes,
               count(*)::int as total
        FROM requirements
        WHERE "createdAt" >= now() - interval '6 months'
        GROUP BY 1 ORDER BY 1
      `);

      return {
        properties: { total: propTotal.count, active: propActive.count },
        requirements: { total: reqTotal.count, active: reqActive.count },
        matches: { total: matchTotal.count },
        conversations: { total: convTotal.count },
        monthlyProps: monthlyProps as unknown as { mes: string; total: number }[],
        monthlyReqs: monthlyReqs as unknown as { mes: string; total: number }[],
      };
    } catch (error) {
      console.error('Error getting report stats:', error);
      throw error;
    }
  }),

  // Liquidación tributaria de Retención en la Fuente y Ganancia Ocasional (DIAN v17.6)
  calcularImpuestos: publicProcedure
    .input(
      z.object({
        precioVenta: z.number().min(0),
        costoFiscal: z.number().min(0),
        anosPosesion: z.number().min(0),
        esViviendaHabitacion: z.boolean().default(false),
      })
    )
    .mutation(({ input }) => {
      return liquidarImpuestosVenta({
        precioVenta: input.precioVenta,
        costoFiscal: input.costoFiscal,
        anosPosesion: input.anosPosesion,
        esViviendaHabitacion: input.esViviendaHabitacion,
      });
    }),

  // Liquidación y cálculo de gastos notariales y de registro en Colombia (SNR 2026)
  calcularGastosNotariales: publicProcedure
    .input(
      z.object({
        precioVenta: z.number().min(0),
        estadoPredio: z.enum(['libre', 'hipoteca', 'leasing']).default('libre'),
        formaPago: z.enum(['contado', 'hipoteca', 'leasing']).default('contado'),
        montoCredito: z.number().min(0).optional(),
        saldoHipotecaVendedor: z.number().min(0).optional(),
        ciudad: z.string().default('Bogotá'),
        esCesionLeasing: z.boolean().default(false),
      })
    )
    .mutation(async ({ input }) => {
      const { liquidarGastosNotariales } = await import('../_core/notarialExpenseService');
      return liquidarGastosNotariales(input);
    }),

  // Disparo manual/inmediato del tip del día a Grupo 2 y Canal oficial
  triggerDailyTip: adminProcedure
    .mutation(async () => {
      const { publishTodayTipNow } = await import('../_core/cronService');
      return await publishTodayTipNow();
    }),

  // Disparo manual/inmediato del Reporte Semanal de la Bolsa Inmobiliaria (Lunes 7:00 PM)
  triggerWeeklyReport: adminProcedure
    .mutation(async () => {
      const { publishWeeklyReportNow } = await import('../_core/cronService');
      return await publishWeeklyReportNow();
    }),

  // Disparo manual/inmediato del Anuncio de Verificación de Cédula y Predial Bogotá
  triggerIdentityAndPredialAnnouncement: adminProcedure
    .input(z.object({ force: z.boolean().optional().default(false) }))
    .mutation(async ({ input }) => {
      const { publishIdentityAndPredialServiceAnnouncement } = await import('../_core/cronService');
      return await publishIdentityAndPredialServiceAnnouncement(input.force);
    }),

  // Parser Inteligente de Requerimientos desde Texto Libre (Cobertura Nacional y Todas las Tipologías v34.25)
  parseRequirementText: publicProcedure
    .input(z.object({ text: z.string() }))
    .mutation(async ({ input }) => {
      try {
        const prompt = `Actúa como JanIA, el motor de inteligencia artificial de VECY BIENES RAÍCES especializado en corretaje inmobiliario en toda Colombia.
Analiza este texto de requerimiento o solicitud de cliente/agente y extrae los datos estructurados en formato JSON con los siguientes campos:
- name: Título breve y claro de la búsqueda (ej: "Lote industrial Rionegro 2000 m²", "Consultorio médico Medellín", "Apto arriendo Kennedy 2 habs")
- tipoInmuebleDeseado: "apartment" | "house" | "building" | "warehouse" | "farm" | "hotel" | "office" | "land" | "commercial" | "loft" | "consultorio" | "cabin"
- tipoNegocioDeseado: "venta" | "arriendo" | "venta_o_arriendo" | "arriendo_temporal" | "arriendo_con_opcion_de_compra" | "permuta" | "venta_permuta" | "aporte"
- departamento: Departamento de Colombia (ej: "Antioquia", "Bogotá D.C.", "Valle del Cauca", "Cundinamarca", "Santander") o null
- ciudadDeseada: Nombre de la ciudad o municipio exacto de Colombia (solo usa "Bogotá, D.C." si el texto es de Bogotá o no menciona ninguna otra ciudad)
- addressLocality: Localidad, Comuna o Corregimiento (ej: "Kennedy", "Suba", "Chapinero", "Comuna 14 El Poblado", "Pance") o null
- addressNeighborhood: Barrio, Vereda o sectores mencionados (ej: "Castilla, Tintal", "El Poblado", "Vereda La Balsa") o null
- zonaDeseada: Sector o zona general si aplica
- vereda: Nombre de vereda o corregimiento si es rural/suburbano, o null
- presupuestoMin: valor numérico string sin puntos ni símbolos o null
- presupuestoMax: valor numérico string sin puntos ni símbolos (ej: "450000000" para compra, o "3500000" para arriendo) o null
- areaMin: metros cuadrados mínimos (convierte hectáreas*10000 y fanegadas*6400) en número string (ej: "75" o "10000") o null
- habitacionesMin: número entero mínimo o null
- banosMin: número entero mínimo o null
- parqueaderosMin: número entero mínimo o null
- adminFeeMax: cuota de administración máxima en número string o null
- estratoDeseado: array de números enteros (ej: [4, 5]) o null
- amobladoDeseado: boolean o null
- otrasEspecificaciones: string resumido con exigencias específicas (uso de suelo, topografía, altura libre, habilitación salud, forma de pago, piso, ascensor, cocina, balcón, etc.) o null
- caracteristicasDeseadas: array de strings con comodidades clave (ej: ["balcón", "ascensor", "depósito"])
- rawText: Texto original analizado

Si un campo no está explícito en el texto, coloca null (NO inventes información).
Devuelve ÚNICAMENTE el objeto JSON sin bloques de código ni explicaciones.\n\nTexto: ${input.text}`;

        const fb = extractFallbackDataFromText(input.text || "");
        const detType = fb.tipoInmuebleDeseado || fb.propertyType || "apartment";
        const detTx = fb.tipoNegocioDeseado || fb.transactionType || "arriendo";
        const typeLabels: Record<string, string> = {
          apartment: "Apartamento",
          house: "Casa",
          office: "Oficina",
          consultorio: "Consultorio",
          commercial: "Local Comercial",
          warehouse: "Bodega",
          building: "Edificio",
          farm: "Finca",
          land: "Lote / Terreno",
          loft: "Loft / Apartaestudio",
          hotel: "Hotel / Hostal",
          cabin: "Cabaña",
        };
        const detCity = fb.ciudadDeseada || fb.city || (buscarLugarColombia(input.text)?.nombreCanonico || "");
        const detDept = findDepartmentForCity(detCity) || (buscarLugarColombia(input.text)?.departamento || "");
        const parsedArea = parseArea(input.text || "");
        const detAreaMin = fb.areaMin > 0 ? String(fb.areaMin) : (parsedArea ? String(parsedArea) : null);

        let parsed: any = {
          name: `Búsqueda de ${typeLabels[detType] || "Inmueble"} en ${detTx}${detCity ? ` (${detCity})` : ""}`,
          tipoInmuebleDeseado: detType,
          tipoNegocioDeseado: detTx,
          departamento: detDept || null,
          ciudadDeseada: detCity || "Bogotá, D.C.",
          addressLocality: null,
          addressNeighborhood: fb.zonaDeseada || fb.zone || null,
          zonaDeseada: fb.zonaDeseada || fb.zone || null,
          vereda: null,
          presupuestoMin: fb.presupuestoMin > 0 ? String(fb.presupuestoMin) : null,
          presupuestoMax: fb.presupuestoMax > 0 ? String(fb.presupuestoMax) : null,
          areaMin: detAreaMin,
          habitacionesMin: fb.bedroomsMin > 0 ? fb.bedroomsMin : null,
          banosMin: fb.bathrooms > 0 ? fb.bathrooms : null,
          parqueaderosMin: fb.garages > 0 ? fb.garages : null,
          adminFeeMax: fb.adminFee > 0 ? String(fb.adminFee) : null,
          estratoDeseado: null,
          amobladoDeseado: fb.isAmoblado || false,
          otrasEspecificaciones: null,
        };

        try {
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("AI_TIMEOUT")), 4500));
          const aiPromise = invokeLLM({ messages: [{ role: "user", content: prompt }] });
          const response: any = await Promise.race([aiPromise, timeoutPromise]);

          const textContent = response?.choices?.[0]?.message?.content;
          const cleaned = typeof textContent === 'string' ? textContent.replace(/```json\n?|\n?```/g, '').trim() : "{}";
          const aiParsed = JSON.parse(cleaned);
          parsed = { ...parsed, ...aiParsed };
          if (!parsed.departamento && parsed.ciudadDeseada) {
            parsed.departamento = findDepartmentForCity(parsed.ciudadDeseada) || null;
          }
        } catch (aiErr: any) {
          console.warn("[parseRequirementText] Gemini en 429 o timeout, usando extracción determinista:", aiErr.message);
        }

        const missingFields = auditMissingRequirementFields(parsed);

        return {
          extracted: parsed,
          missingFields,
          rawText: input.text,
        };
      } catch (err: any) {
        throw new Error("Error al analizar requerimiento: " + err.message);
      }
    }),

  // Parser Inteligente de Requerimientos desde Flyer / Imagen con JanIA Vision (OCR Multimodal)
  parseRequirementFlyer: publicProcedure
    .input(z.object({
      imageBase64: z.string(),
      mimeType: z.string().default('image/jpeg'),
    }))
    .mutation(async ({ input }) => {
      try {
        const cleanBase64 = input.imageBase64.includes(',') ? input.imageBase64.split(',')[1] : input.imageBase64;
        const fileExt = input.mimeType.includes('png') ? 'png' : 'jpg';
        const filename = `flyers/req_flyer_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
        const uploadResult = await storagePut(filename, cleanBase64, input.mimeType);

        const prompt = `Actúa como JanIA, la Inteligencia Artificial de VECY BIENES RAÍCES.
Analiza detenidamente esta imagen (flyer, afiche publicitario o captura de WhatsApp de un requerimiento o demanda inmobiliaria en cualquier ciudad de Colombia).
1. Transcribe íntegramente todo el texto visible de la imagen en el campo "rawText".
2. Extrae y estructura los siguientes datos clave en formato JSON:
- name: Título breve y claro de la búsqueda (ej: "Apto arriendo Chicó 2 habs" o "Lote en Rionegro 2000 m²")
- tipoInmuebleDeseado: "apartment" | "house" | "building" | "warehouse" | "farm" | "hotel" | "office" | "land" | "commercial" | "loft" | "consultorio" | "cabin"
- tipoNegocioDeseado: "venta" | "arriendo" | "venta_o_arriendo" | "arriendo_temporal" | "arriendo_con_opcion_de_compra" | "permuta" | "venta_permuta" | "aporte"
- departamento: Departamento de Colombia o null
- ciudadDeseada: Nombre de la ciudad o municipio exacto de Colombia
- addressLocality: Localidad, Comuna o Corregimiento si aparece
- addressNeighborhood: Barrio, Vereda o sectores mencionados
- zonaDeseada: Sector o zona general
- vereda: Nombre de vereda o corregimiento si es rural/suburbano
- presupuestoMin: valor numérico string sin puntos ni símbolos o null
- presupuestoMax: valor numérico string sin puntos ni símbolos (ej: "450000000" para compra, o "3500000" para arriendo) o null
- areaMin: metros cuadrados mínimos en número string (ej: "80") o null
- habitacionesMin: número entero mínimo o null
- banosMin: número entero mínimo o null
- parqueaderosMin: número entero mínimo o null
- adminFeeMax: cuota de administración máxima en número string o null
- estratoDeseado: array de números enteros (ej: [4, 5]) o null
- amobladoDeseado: boolean o null
- otrasEspecificaciones: otras exigencias específicas (uso de suelo, forma de pago, ascensor, habilitación salud, etc.) o null
- caracteristicasDeseadas: array de strings con comodidades o condiciones clave
- nombreUsuarioWhatsapp: Nombre del contacto/agente si aparece en el flyer
- idUsuarioWhatsapp: Teléfono o WhatsApp de contacto si aparece en el flyer (solo números)

Si un dato no está en el flyer, coloca null (NO inventes información).
Devuelve ÚNICAMENTE el objeto JSON sin bloques de código ni comentarios.`;

        const response = await invokeLLM({
          messages: [{ role: "user", content: prompt }],
          imageBuffer: cleanBase64,
        });

        const textContent = response.choices?.[0]?.message?.content;
        const cleaned = typeof textContent === 'string' ? textContent.replace(/```json\n?|\n?```/g, '').trim() : "{}";
        const parsed = JSON.parse(cleaned);
        if (!parsed.departamento && parsed.ciudadDeseada) {
          parsed.departamento = findDepartmentForCity(parsed.ciudadDeseada) || null;
        }

        const missingFields = auditMissingRequirementFields(parsed);

        return {
          extracted: parsed,
          missingFields,
          rawTranscription: parsed.rawText || '',
          flyerUrl: uploadResult.url,
        };
      } catch (err: any) {
        throw new Error("Error al transcribir y analizar flyer con JanIA Vision: " + err.message);
      }
    }),

  // Crear Requerimiento (Demanda) directamente en Base de Datos y ejecutar matching inmediato
  createRequirement: protectedProcedure
    .input(z.object({
      name: z.string().min(2),
      tipoInmuebleDeseado: z.enum([
        "apartment", "house", "building", "warehouse", "farm", "hotel", 
        "office", "land", "commercial", "loft", "consultorio", "cabin", "parking", "commercial_parking"
      ]).default("apartment"),
      tipoNegocioDeseado: z.enum([
        "venta", "arriendo", "venta_o_arriendo", "arriendo_temporal", 
        "arriendo_con_opcion_de_compra", "permuta", "venta_permuta", "aporte"
      ]).default("arriendo"),
      departamento: z.string().optional().nullable(),
      ciudadDeseada: z.string().default("Bogotá, D.C."),
      addressCity: z.string().optional().nullable(),
      addressLocality: z.string().optional().nullable(),
      addressNeighborhood: z.string().optional().nullable(),
      zonaDeseada: z.string().optional().nullable(),
      vereda: z.string().optional().nullable(),
      presupuestoMin: z.string().optional().nullable(),
      presupuestoMax: z.string().optional().nullable(),
      areaMin: z.string().optional().nullable(),
      habitacionesMin: z.number().optional().nullable(),
      banosMin: z.number().optional().nullable(),
      parqueaderosMin: z.number().optional().nullable(),
      adminFeeMax: z.string().optional().nullable(),
      estratoDeseado: z.any().optional().nullable(),
      amobladoDeseado: z.boolean().optional().nullable(),
      otrasEspecificaciones: z.string().optional().nullable(),
      caracteristicasDeseadas: z.any().optional().nullable(),
      rawText: z.string().optional().nullable(),
      enlaceOrigen: z.string().optional().nullable(),
      nombreUsuarioWhatsapp: z.string().optional().nullable(),
      idUsuarioWhatsapp: z.string().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new Error("Base de datos no disponible");

      const effectiveCity = (input.addressCity || input.ciudadDeseada || "Bogotá, D.C.").trim();
      const effectiveNeighborhood = (input.addressNeighborhood || input.vereda || input.zonaDeseada || "").trim() || null;
      const effectiveZone = (input.zonaDeseada || input.addressNeighborhood || input.vereda || "").trim() || null;

      const mergedFeatures = {
        ...(typeof input.caracteristicasDeseadas === "object" && !Array.isArray(input.caracteristicasDeseadas) && input.caracteristicasDeseadas
          ? input.caracteristicasDeseadas
          : Array.isArray(input.caracteristicasDeseadas)
            ? { amenitiesList: input.caracteristicasDeseadas }
            : {}),
        departamento: input.departamento || findDepartmentForCity(effectiveCity) || null,
        vereda: input.vereda || null,
        otrasEspecificaciones: input.otrasEspecificaciones || null,
      };

      // Construir rawText enriquecido para que explicarMatch evalúe especificaciones, vereda, localidad, uso de suelo y extras
      const summaryParts = [
        input.rawText?.trim() || "",
        `${input.name} (${input.tipoInmuebleDeseado} en ${input.tipoNegocioDeseado})`,
        `Ubicación: ${[effectiveNeighborhood, input.addressLocality, effectiveCity, mergedFeatures.departamento].filter(Boolean).join(", ")}`,
        input.areaMin ? `Área mínima: ${input.areaMin} m2` : "",
        input.presupuestoMax ? `Presupuesto máximo: $${Number(input.presupuestoMax).toLocaleString("es-CO")}` : "",
        input.habitacionesMin ? `${input.habitacionesMin} habitaciones` : "",
        input.banosMin ? `${input.banosMin} baños` : "",
        input.parqueaderosMin ? `${input.parqueaderosMin} parqueaderos` : "",
        input.otrasEspecificaciones ? `Especificaciones adicionales: ${input.otrasEspecificaciones}` : "",
      ].filter(Boolean);
      const consolidatedRawText = summaryParts.join("\n");

      const effectiveContactPhone =
        ctx.user.role === 'admin'
          ? (input.idUsuarioWhatsapp?.trim() || (ctx.user as any).phone?.trim() || null)
          : ((ctx.user as any).phone?.trim() || null);
      const effectiveContactName =
        ctx.user.role === 'admin'
          ? (input.nombreUsuarioWhatsapp?.trim() || ctx.user.name || "Asesor Vecy")
          : (ctx.user.name || input.nombreUsuarioWhatsapp?.trim() || "Usuario Vecy");

      const { label: calificacion } = calcularCalificacionCompletitud({
        ...input,
        ciudadDeseada: effectiveCity,
        zonaDeseada: effectiveZone,
        addressNeighborhood: effectiveNeighborhood,
        idUsuarioWhatsapp: effectiveContactPhone || "",
      }, false);

      const {
        evaluateAndCleanDemandTextForAutoGate,
        autoApproveRegisteredDemandInCleanStore,
      } = await import("../_core/jania/autoGatekeeperService");
      const gate = evaluateAndCleanDemandTextForAutoGate({
        title: input.name,
        notes: input.otrasEspecificaciones,
        rawText: input.rawText,
        knownPersonNames: [effectiveContactName],
      });
      if (gate.cleanedSummary && typeof mergedFeatures === "object") {
        (mergedFeatures as any).otrasEspecificaciones = gate.cleanedSummary;
      }

      const inserted = await db.insert(requirements).values({
        userId: ctx.user.id,
        name: gate.cleanedTitle,
        tipoInmuebleDeseado: input.tipoInmuebleDeseado as any,
        tipoNegocioDeseado: input.tipoNegocioDeseado as any,
        ciudadDeseada: effectiveCity,
        addressCity: effectiveCity,
        addressLocality: input.addressLocality || null,
        addressNeighborhood: effectiveNeighborhood,
        zonaDeseada: effectiveZone,
        presupuestoMin: input.presupuestoMin ? String(input.presupuestoMin) : null,
        presupuestoMax: input.presupuestoMax ? String(input.presupuestoMax) : null,
        areaMin: input.areaMin ? String(input.areaMin) : null,
        habitacionesMin: input.habitacionesMin,
        banosMin: input.banosMin,
        parqueaderosMin: input.parqueaderosMin,
        adminFeeMax: input.adminFeeMax ? String(input.adminFeeMax) : null,
        estratoDeseado: input.estratoDeseado,
        amobladoDeseado: input.amobladoDeseado,
        caracteristicasDeseadas: mergedFeatures,
        rawText: consolidatedRawText,
        enlaceOrigen: input.enlaceOrigen,
        nombreUsuarioWhatsapp: effectiveContactName,
        idUsuarioWhatsapp: effectiveContactPhone,
        origenTipo: ctx.user.role === 'admin' ? "web_admin_unified" : "web_portal_user",
        origenNombre: "Centro de Publicación Vecy",
        calificacion,
        status: "active",
      }).returning();

      invalidateRequirementsCache();
      const created = inserted[0];
      if (created?.id) {
        try {
          await autoApproveRegisteredDemandInCleanStore({
            requirementId: created.id,
            transactionType: created.tipoNegocioDeseado,
            propertyType: created.tipoInmuebleDeseado,
            city: effectiveCity,
            generalZone: effectiveNeighborhood || effectiveZone || effectiveCity,
            budgetMin: created.presupuestoMin,
            budgetMax: created.presupuestoMax,
            areaMin: created.areaMin,
            bedroomsMin: created.habitacionesMin,
            bathroomsMin: created.banosMin,
            garagesMin: created.parqueaderosMin,
            summary: gate.cleanedSummary || gate.cleanedTitle,
            userId: ctx.user.id,
            requesterName: effectiveContactName,
            requesterPhone: effectiveContactPhone,
            origenTipo: created.origenTipo,
            origenNombre: created.origenNombre,
            rawText: consolidatedRawText,
          });
        } catch (gateErr: any) {
          console.warn("[createRequirement] Aviso en Portero Automático:", gateErr?.message || gateErr);
        }

        findMatchesForRequirement(created.id).catch((err) =>
          console.warn("[createRequirement] Error calculando matches en background:", err?.message || err)
        );
      }
      return {
        ...created,
        gatekeeperNotice: gate.noticeForUser,
        gatekeeperContactRemoved: gate.contactRemoved,
      };
    }),

  /**
   * Búsqueda inteligente de MATCHES exclusiva para administradores (Web & API) (v32.93)
   */
  adminMatchSearch: adminProcedure
    .input(z.object({
      query: z.string(),
    }))
    .mutation(async ({ input }) => {
      const { executeAdminMatchSearch } = await import("../_core/adminMatchAssistantService");
      return await executeAdminMatchSearch(input.query, true);
    }),

  /**
   * Telemetría consolidada de consumo Gemini/TTS y distribución de roles (solo administradores) (v34.19)
   */
  getOperationalTelemetry: adminProcedure.query(async () => {
    const { getOperationalTelemetrySnapshot } = await import("../_core/telemetryAndAlertsService");
    return await getOperationalTelemetrySnapshot();
  }),

  /**
   * Evaluación manual o dry-run de alertas tempranas de consumo API hacia Eduardo (solo administradores) (v34.19)
   */
  evaluateCostAlerts: adminProcedure
    .input(
      z.object({
        enabled: z.boolean().optional(),
        force: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      }).optional()
    )
    .mutation(async ({ input }) => {
      const { evaluateAndDispatchCostAlerts } = await import("../_core/telemetryAndAlertsService");
      return await evaluateAndDispatchCostAlerts(input);
    }),

  /**
   * Firma electrónica móvil de T&C y Política de Privacidad antes de liberar códigos #M... / PROP-... (v34.26)
   */
  getMatchSignatureStatus: publicProcedure
    .input(z.object({ token: z.string().min(3) }))
    .query(async ({ input }) => {
      const { getMatchSignaturePublicView } = await import("../_core/matchSignatureService");
      return await getMatchSignaturePublicView(input.token);
    }),

  submitMatchSignature: publicProcedure
    .input(
      z.object({
        token: z.string().min(3),
        signerName: z.string().min(2),
        signerDocumentType: z.string().optional(),
        signerDocument: z.string().min(3),
        signatureBase64: z.string().optional(),
        acceptedTerms: z.boolean(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const { completeMatchSignature } = await import("../_core/matchSignatureService");
      const rawFwd = ctx.req?.headers?.["x-forwarded-for"];
      const signerIp = Array.isArray(rawFwd)
        ? rawFwd[0]
        : typeof rawFwd === "string"
          ? rawFwd.split(",")[0].trim()
          : ctx.req?.socket?.remoteAddress || "Verificada";
      return await completeMatchSignature({
        ...input,
        signerIp,
        method: input.signatureBase64 ? "canvas" : "whatsapp_text",
      });
    }),

  /**
   * Consulta el estado de un trámite oficial pesado en ejecución asíncrona por código TRM-... (v34.54)
   */
  getAsyncTaskStatus: protectedProcedure
    .input(z.object({ jobId: z.string().min(4).max(32) }))
    .query(async ({ input, ctx }) => {
      const { getAsyncTaskStatus, formatAsyncTaskStatusReply, getOwnedAsyncTaskPdfUrl } =
        await import("../_core/jania/asyncTaskQueueService");
      const job = await getAsyncTaskStatus(input.jobId, `web-user-${ctx.user.id}`);
      return {
        found: Boolean(job),
        job: job ? {
          status: job.status,
          taskType: job.taskType,
          pdfUrl: getOwnedAsyncTaskPdfUrl(job),
          pdfFileName: job.pdfFileName,
        } : null,
        formattedReply: formatAsyncTaskStatusReply(job, input.jobId.toUpperCase()),
      };
    }),
});

export type JanIARouter = typeof janIARouter;

