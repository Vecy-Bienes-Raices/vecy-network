import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { properties, requirements } from "../../drizzle/schema";
import { getDb } from "../db";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getUserEffectiveEntitlements } from "../_core/planEntitlements";
import {
  approveCleanDemandVersion,
  approveCleanOfferVersion,
  getCleanOfferInternalByPropertyId,
  listAllCleanDemandsForAdmin,
  listAllCleanOffersForAdmin,
  listCurrentPublicCleanDemands,
  listCurrentPublicCleanOffers,
  markOfferModifiedNeedsRevalidation,
  revokeCleanDemandVersion,
  revokeCleanOfferVersion,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import {
  adminConfirmVisitRequest,
  adminMarkVisitCompleted,
  adminResolveDuplicateAttribution,
  completeVisitDocumentVerification,
  enrollDiffuserForOffer,
  getAdminBolsaDeskSnapshot,
  getDiffuserParticipations,
  registerCallInquiryForAdmin,
  requestClientVisitByDiffuser,
  resolvePublicBolsaShareLink,
  simulateBolsaTenPercentSettlement,
  submitDiffuserPrivateClientDemand,
  submitPrivateOfferProposalForDemand,
  submitPublicInquiryFromShareLink,
} from "../_core/bolsaPilotService";
import { completeOfferDraftPhotos, prepareAuthorizedOfferDraft } from "../_core/authorizedDraftImportService";
import {
  getBolsaSlotsSummaryForProperties,
  getPromoterBolsaDashboard,
  joinPropertyBolsaAtomic,
  recordBolsaScoringEvent,
  toggleOwnPropertyBolsaEnabled,
} from "../_core/bolsaPromoterService";
import { calculateBolsaLiquidation } from "../../shared/bolsaAgreement";
import { invalidatePropertiesListCache, invalidatePropertyGetByIdCache } from "./properties";

export const bolsaPilotRouter = router({
  listCleanOffers: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    return await listCurrentPublicCleanOffers({ bolsaOnly: true, db, now: new Date() });
  }),

  listCleanDemands: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    return await listCurrentPublicCleanDemands({ db, now: new Date() });
  }),

  resolveShareLink: publicProcedure
    .input(
      z.object({
        token: z.string().min(4).max(120),
        visitorKey: z.string().max(120).optional(),
        recordView: z.boolean().optional().default(true),
      }),
    )
    .query(async ({ input }) => {
      const resolved = await resolvePublicBolsaShareLink({
        token: input.token,
        visitorKey: input.visitorKey,
        recordViewContribution: input.recordView,
      });
      if (!resolved) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Esta ficha fue retirada o el enlace de difusión no está autorizado.",
        });
      }
      return resolved;
    }),

  submitPublicInquiry: publicProcedure
    .input(
      z.object({
        token: z.string().min(4).max(120),
        prospectName: z.string().min(2).max(140),
        prospectPhone: z.string().min(7).max(40),
        prospectEmail: z.string().email().optional(),
        message: z.string().min(4).max(1000),
      }),
    )
    .mutation(async ({ input }) => {
      try {
        return await submitPublicInquiryFromShareLink(input);
      } catch (err: any) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err?.message || "No fue posible registrar tu consulta.",
        });
      }
    }),

  enrollAsDiffuser: protectedProcedure
    .input(z.object({ propertyId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const entitlements = await getUserEffectiveEntitlements(ctx.user.id, ctx.user.role);
      try {
        return await enrollDiffuserForOffer({
          propertyId: input.propertyId,
          agentId: ctx.user.id,
          agentName: ctx.user.name || `Agente #${ctx.user.id}`,
          agentPlanCode: entitlements.plan.code,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err?.message || "No fue posible inscribirte en esta ficha.",
        });
      }
    }),

  getMyParticipations: protectedProcedure.query(({ ctx }) => {
    return getDiffuserParticipations(ctx.user.id);
  }),

  requestClientVisit: protectedProcedure
    .input(
      z.object({
        enrollmentId: z.string().min(4).max(80),
        clientName: z.string().min(2).max(140),
        clientPhone: z.string().max(40).optional(),
        clientNeeds: z.string().min(4).max(800),
        preferredSchedules: z.string().min(3).max(400),
        contactMode: z.enum(["plataforma", "llamada_vecy"]).optional().default("plataforma"),
        requesterDocType: z.string().max(60).optional(),
        requesterDocNumber: z.string().max(40).optional(),
        clientDocType: z.string().max(60).optional(),
        clientDocNumber: z.string().max(40).optional(),
        deferClientVerification: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await requestClientVisitByDiffuser({
          ...input,
          diffuserAgentId: ctx.user.id,
          source: "bolsa_direct",
          requesterName: ctx.user.name || `Agente #${ctx.user.id}`,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: err?.message || "No fue posible registrar la solicitud de visita.",
        });
      }
    }),

  completeVisitDocumentVerification: protectedProcedure
    .input(
      z.object({
        visitRequestId: z.string().min(4).max(80),
        confirmReview: z.boolean().optional(),
        requesterDocType: z.string().max(60).optional(),
        requesterDocNumber: z.string().max(40).optional(),
        clientDocType: z.string().max(60).optional(),
        clientDocNumber: z.string().max(40).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const visit = await completeVisitDocumentVerification({
          ...input,
          actorUserId: ctx.user.id,
          actorRole: ctx.user.role,
        });
        return {
          visitRequestId: visit.visitRequestId,
          requesterDocVerificationStatus: visit.requesterDocVerificationStatus,
          clientDocVerificationStatus: visit.clientDocVerificationStatus,
        };
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("FORBIDDEN_DOC_UPDATE:")) {
          throw new TRPCError({ code: "FORBIDDEN", message: msg });
        }
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: msg || "No fue posible actualizar la verificación documental.",
        });
      }
    }),

  prepareAuthorizedDraft: protectedProcedure
    .input(
      z.object({
        sourceType: z.enum(["compatible_url", "pdf", "direct_upload"]),
        propertyId: z.number().int().positive().optional(),
        inventoryOrigin: z.enum(["propio_vecy", "aliado"]).optional(),
        intakeChannel: z.enum(["directo", "mesa_coincidencias", "grupo_enlace"]).optional(),
        diffusionAuthorized: z.boolean().optional(),
        photosAuthorized: z.boolean(),
        photos: z
          .array(
            z.object({
              base64: z.string().min(8),
              mimeType: z.string().optional(),
              sourceImageUrl: z.string().max(1000).optional(),
              hasWatermark: z.boolean().optional(),
              hasQrCode: z.boolean().optional(),
              hasThirdPartyLogo: z.boolean().optional(),
              hasContactInImage: z.boolean().optional(),
            }),
          )
          .max(12)
          .optional(),
        prefetchedLinkPhotos: z
          .array(
            z.object({
              base64: z.string().min(8),
              mimeType: z.string().optional(),
              sourceImageUrl: z.string().max(1000).optional(),
              hasWatermark: z.boolean().optional(),
              hasQrCode: z.boolean().optional(),
              hasThirdPartyLogo: z.boolean().optional(),
              hasContactInImage: z.boolean().optional(),
            }),
          )
          .max(12)
          .optional(),
        galleryTotalDeclared: z.number().int().positive().max(100).nullable().optional(),
        sourceUrl: z.string().max(600).optional(),
        prefetchedHtml: z.string().max(300_000).optional(),
        pdfBase64: z.string().max(5_000_000).optional(),
        title: z.string().max(240).optional(),
        description: z.string().max(4000).optional(),
        propertyType: z.string().max(80).optional(),
        transactionType: z.string().max(80).optional(),
        city: z.string().max(120).optional(),
        generalZone: z.string().max(160).optional(),
        price: z.string().nullable().optional(),
        rentPrice: z.string().nullable().optional(),
        areaTotal: z.string().nullable().optional(),
        bedrooms: z.number().int().nonnegative().nullable().optional(),
        bathrooms: z.number().int().nonnegative().nullable().optional(),
        garages: z.number().int().nonnegative().nullable().optional(),
        stratum: z.number().int().nonnegative().nullable().optional(),
        features: z.array(z.string()).max(20).optional(),
        privateOwnerName: z.string().max(160).nullable().optional(),
        privateOwnerPhone: z.string().max(60).nullable().optional(),
        privateOwnerEmail: z.string().max(160).nullable().optional(),
        privateExactAddress: z.string().max(300).nullable().optional(),
        privateGroupId: z.string().max(120).nullable().optional(),
        privateGroupName: z.string().max(160).nullable().optional(),
        privateOriginalMessage: z.string().max(4000).nullable().optional(),
        privateAuthorName: z.string().max(160).nullable().optional(),
        privateAuthorPhone: z.string().max(60).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.role !== "admin" && (
        input.intakeChannel === "mesa_coincidencias" || input.intakeChannel === "grupo_enlace" || input.privateGroupId
      )) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Solo Administración puede importar fichas de la Mesa o de grupos." });
      }
      if (ctx.user.role !== "admin" && input.propertyId !== undefined) {
        const draft = getCleanOfferInternalByPropertyId(input.propertyId);
        const db = draft ? null : await getDb();
        const [property] = db
          ? await db.select({ agentId: properties.agentId }).from(properties).where(eq(properties.id, input.propertyId)).limit(1)
          : [];
        const ownerId = draft ? draft.privateExpediente.capturingAgentId : property?.agentId;
        if (ownerId !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Solo puedes preparar fichas de tus inmuebles." });
        }
      }
      try {
        return await prepareAuthorizedOfferDraft({
          ...input,
          actorUserId: ctx.user.id,
          actorRole: ctx.user.role,
          actorName: ctx.user.name || `Usuario #${ctx.user.id}`,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err?.message || "No fue posible preparar el borrador autorizado.",
        });
      }
    }),

  completeOfferPhotos: protectedProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        photosAuthorized: z.boolean(),
        replaceExisting: z.boolean().optional(),
        photos: z
          .array(
            z.object({
              base64: z.string().min(8),
              mimeType: z.string().optional(),
              hasWatermark: z.boolean().optional(),
              hasQrCode: z.boolean().optional(),
              hasThirdPartyLogo: z.boolean().optional(),
              hasContactInImage: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(12),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await completeOfferDraftPhotos({
          ...input,
          actorUserId: ctx.user.id,
          actorRole: ctx.user.role,
        });
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("FORBIDDEN_PHOTO_COMPLETION:")) {
          throw new TRPCError({ code: "FORBIDDEN", message: msg });
        }
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: msg || "No fue posible completar las fotos del borrador.",
        });
      }
    }),

  submitDemandOfferProposal: protectedProcedure
    .input(
      z.object({
        requirementId: z.number().int().positive(),
        offeredPropertyId: z.number().int().positive().optional(),
        offeredPropertySummary: z.string().min(5).max(500),
        notes: z.string().max(800).default(""),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await submitPrivateOfferProposalForDemand({
          requirementId: input.requirementId,
          proposerAgentId: ctx.user.id,
          proposerName: ctx.user.name || `Agente #${ctx.user.id}`,
          offeredPropertyId: input.offeredPropertyId,
          offeredPropertySummary: input.offeredPropertySummary,
          notes: input.notes,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err?.message || "No fue posible radicar la propuesta privada.",
        });
      }
    }),

  submitClientDemandIntermediation: protectedProcedure
    .input(
      z.object({
        clientSummary: z.string().min(5).max(500),
        transactionType: z.string().min(2).max(60),
        propertyType: z.string().min(2).max(60),
        city: z.string().min(2).max(100),
        generalZone: z.string().min(2).max(120),
        budgetMaxCop: z.number().nonnegative(),
        notes: z.string().max(800).default(""),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return await submitDiffuserPrivateClientDemand({
        diffuserAgentId: ctx.user.id,
        diffuserName: ctx.user.name || `Agente #${ctx.user.id}`,
        ...input,
      });
    }),

  // --- ADMINISTRACIÓN EXCLUSIVA (JANI / EDUARDO) ---
  submitOfferForReview: adminProcedure
    .input(z.any())
    .mutation(async ({ input }) => {
      return await submitOfferForCleanReview(input);
    }),

  approveCleanOffer: adminProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        cleanTitle: z.string().optional(),
        cleanDescription: z.string().optional(),
        cleanFeatures: z.array(z.string()).optional(),
        cleanGeneralZone: z.string().optional(),
        cleanPrice: z.string().nullable().optional(),
        cleanRentPrice: z.string().nullable().optional(),
        bolsaEnabled: z.boolean().optional(),
        confirmGalleryCompleted: z.boolean().optional(),
        allowTextOnlyWithoutPhotos: z.boolean().optional(),
        autoCleanContactsAndBrands: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await approveCleanOfferVersion({
          ...input,
          approvedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
        });
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("MISSING_PHOTOS:") || msg.startsWith("GALLERY_INCOMPLETE:")) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: msg });
        }
        throw new TRPCError({ code: "BAD_REQUEST", message: msg });
      }
    }),

  revokeCleanOffer: adminProcedure
    .input(z.object({ propertyId: z.number().int().positive(), reason: z.string().min(2).max(300) }))
    .mutation(async ({ ctx, input }) => {
      return await revokeCleanOfferVersion({
        propertyId: input.propertyId,
        reason: input.reason,
        revokedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
      });
    }),

  markOfferChanged: adminProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        changedTitle: z.string().optional(),
        changedDescription: z.string().optional(),
        changedPrice: z.string().nullable().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      return await markOfferModifiedNeedsRevalidation(input);
    }),

  submitDemandForReview: adminProcedure
    .input(z.any())
    .mutation(async ({ input }) => {
      return await submitDemandForCleanReview(input);
    }),

  approveCleanDemand: adminProcedure
    .input(
      z.object({
        requirementId: z.number().int().positive(),
        cleanSummary: z.string().optional(),
        cleanGeneralZone: z.string().optional(),
        cleanFeatures: z.array(z.string()).optional(),
        autoCleanContactsAndBrands: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await approveCleanDemandVersion({
          ...input,
          approvedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
        });
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("MISSING_PHOTOS:")) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: msg });
        }
        throw new TRPCError({ code: "BAD_REQUEST", message: msg });
      }
    }),

  revokeCleanDemand: adminProcedure
    .input(z.object({ requirementId: z.number().int().positive(), reason: z.string().min(2).max(300) }))
    .mutation(async ({ ctx, input }) => {
      return await revokeCleanDemandVersion({
        requirementId: input.requirementId,
        reason: input.reason,
        revokedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
      });
    }),

  adminListDesk: adminProcedure.query(() => {
    const offers = listAllCleanOffersForAdmin();
    const demands = listAllCleanDemandsForAdmin();
    const desk = getAdminBolsaDeskSnapshot();

    const exceptionStatuses = new Set(["pending_review", "missing_photos", "blocked_contaminated", "needs_revalidation"]);
    const pendingOffers = offers.filter((o) => exceptionStatuses.has(o.status)).length;
    const pendingDemands = demands.filter((d) => exceptionStatuses.has(d.status)).length;
    const pendingVisitsCount = (desk.visitRequests || []).filter((v) => v.status === "recibida_por_vecy").length;

    return {
      offers,
      demands,
      desk,
      alertsSummary: {
        pendingOffersCount: pendingOffers,
        pendingDemandsCount: pendingDemands,
        pendingExceptionsCount: pendingOffers + pendingDemands,
        pendingVisitsCount,
        totalAlerts: pendingOffers + pendingDemands + pendingVisitsCount,
        autoApprovedOffersCount: offers.filter((o) => o.status === "approved").length,
        autoApprovedDemandsCount: demands.filter((d) => d.status === "approved").length,
      },
    };
  }),

  adminGetVitrinaCampaignStatus: adminProcedure.query(async () => {
    const { getVitrinaCampaignPreviewAndStatus } = await import("../_core/jania/group1VitrinaCampaignService");
    return await getVitrinaCampaignPreviewAndStatus();
  }),

  adminDispatchVitrinaCampaign: adminProcedure
    .input(z.object({ force: z.boolean().optional() }).optional())
    .mutation(async ({ input }) => {
      try {
        const { dispatchVitrinaCampaignToOfficialChannels } = await import(
          "../_core/jania/group1VitrinaCampaignService"
        );
        return await dispatchVitrinaCampaignToOfficialChannels({ force: Boolean(input?.force) });
      } catch (err: any) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: err?.message || "No se pudo enviar la campaña en WhatsApp.",
        });
      }
    }),

  adminGetEvolutionSeriesStatus: adminProcedure.query(async () => {
    const { getEvolutionSeriesStatus } = await import(
      "../_core/jania/evolutionSeriesCampaignService"
    );
    return await getEvolutionSeriesStatus();
  }),

  adminSetEvolutionSeriesEnabled: adminProcedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input }) => {
      const { setEvolutionSeriesEnabled } = await import(
        "../_core/jania/evolutionSeriesCampaignService"
      );
      return await setEvolutionSeriesEnabled(input.enabled);
    }),

  adminDispatchEvolutionChapter: adminProcedure
    .input(z.object({ chapter: z.number().int().min(1).max(10), force: z.boolean().optional() }))
    .mutation(async ({ input }) => {
      try {
        const { dispatchEvolutionSeriesChapter } = await import(
          "../_core/jania/evolutionSeriesCampaignService"
        );
        return await dispatchEvolutionSeriesChapter(input.chapter, {
          force: Boolean(input.force),
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: err?.message || "No se pudo enviar el capítulo en WhatsApp.",
        });
      }
    }),

  adminGetLaunch2027Status: adminProcedure.query(async () => {
    const { getLaunch2027Status } = await import(
      "../_core/jania/launch2027CampaignService"
    );
    return await getLaunch2027Status();
  }),

  adminSetLaunch2027Enabled: adminProcedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input }) => {
      const { setLaunch2027Enabled } = await import(
        "../_core/jania/launch2027CampaignService"
      );
      return await setLaunch2027Enabled(input.enabled);
    }),

  adminDispatchLaunch2027Episode: adminProcedure
    .input(z.object({ episode: z.number().int().min(1).max(8), force: z.boolean().optional() }))
    .mutation(async ({ input }) => {
      try {
        const { dispatchLaunch2027Episode } = await import(
          "../_core/jania/launch2027CampaignService"
        );
        return await dispatchLaunch2027Episode(input.episode, {
          force: Boolean(input.force),
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: err?.message || "No se pudo enviar el episodio en WhatsApp.",
        });
      }
    }),

  adminDispatchPendingGroup1MatchAlerts: adminProcedure
    .input(
      z
        .object({
          forceQuietHours: z.boolean().optional(),
          maxBatches: z.number().int().min(1).max(20).optional(),
        })
        .optional(),
    )
    .mutation(async ({ input }) => {
      const { dispatchPendingGroup1MatchAlerts } = await import(
        "../_core/jania/group1CommunityService"
      );
      return await dispatchPendingGroup1MatchAlerts({
        forceQuietHours: Boolean(input?.forceQuietHours),
        maxBatches: input?.maxBatches ?? 10,
      });
    }),

  adminModerateGroupMessage: adminProcedure
    .input(
      z.object({
        groupKey: z.enum(["grupo1", "grupo2", "grupo3"]),
        messageId: z.string().min(4).max(160),
        participantJid: z.string().min(5).max(160),
        reason: z.string().min(4).max(400),
        fallbackName: z.string().max(120).optional(),
        sendWarning: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const { VECY_OFFICIAL_GROUPS } = await import("../../shared/const");
      const { buildBlueMentionTag, buildDeletedOffTopicWarning } = await import(
        "../_core/jania/groupModerationService"
      );
      const { janiaMatchBot } = await import("../_core/whatsapp-match");

      const chatId = VECY_OFFICIAL_GROUPS[input.groupKey].id;
      const deleted = await janiaMatchBot.deleteGroupMessageAsAdmin(
        chatId,
        {
          remoteJid: chatId,
          fromMe: false,
          id: input.messageId,
          participant: input.participantJid,
        },
        input.participantJid,
        0,
      );

      let warned = false;
      if (input.sendWarning !== false) {
        const warningMessage = buildDeletedOffTopicWarning({
          groupKey: input.groupKey,
          participantJid: input.participantJid,
          reason: input.reason,
          fallbackName: input.fallbackName,
        });
        const mentionJid =
          buildBlueMentionTag(input.participantJid, input.fallbackName).mentionJid ||
          input.participantJid;
        const sent = await janiaMatchBot.queuedSend(chatId, warningMessage, {
          mentions: [mentionJid],
          allowGroupMessage: true,
        });
        warned = Boolean(sent?.key?.id);
      }

      return { ok: deleted || warned, deleted, warned, chatId, messageId: input.messageId };
    }),

  adminConfirmVisit: adminProcedure
    .input(
      z.object({
        visitRequestId: z.string().min(4),
        confirmedSchedule: z.string().min(3).max(300),
        adminPublicNote: z.string().max(400).optional(),
        adminInternalCounterparty: z.string().max(300).optional(),
        adminInternalMatchCode: z.string().max(40).optional(),
        adminInternalAddress: z.string().max(300).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      try {
        return await adminConfirmVisitRequest(input);
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("DOC_VERIFICATION_REQUIRED:")) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: msg });
        }
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: msg || "No fue posible confirmar la solicitud de visita.",
        });
      }
    }),

  adminMarkVisitCompleted: adminProcedure
    .input(z.object({ visitRequestId: z.string().min(4), completionNotes: z.string().optional() }))
    .mutation(async ({ input }) => {
      return await adminMarkVisitCompleted(input);
    }),

  adminRegisterCallInquiry: adminProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        prospectName: z.string().min(2),
        prospectPhone: z.string().min(7),
        prospectEmail: z.string().email().optional(),
        message: z.string().min(2),
        optionalShareToken: z.string().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      return await registerCallInquiryForAdmin(input);
    }),

  adminResolveAttribution: adminProcedure
    .input(
      z.object({
        inquiryId: z.string().min(4),
        winningEnrollmentId: z.string().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return await adminResolveDuplicateAttribution({
        inquiryId: input.inquiryId,
        winningEnrollmentId: input.winningEnrollmentId,
        reviewedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
      });
    }),

  adminSimulateSettlement: adminProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        totalCommissionCollectedCop: z.number().positive(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return await simulateBolsaTenPercentSettlement({
        propertyId: input.propertyId,
        totalCommissionCollectedCop: input.totalCommissionCollectedCop,
        createdByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
      });
    }),

  // --- FASE 3 (v35.04): Bolsa Colaborativa atómica (máx. 7), Vecy Scoring Engine y Ley 527 ---
  getPropertyBolsaStatus: publicProcedure
    .input(z.object({ propertyId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const map = await getBolsaSlotsSummaryForProperties([input.propertyId], ctx.user?.id);
      return map[input.propertyId] ?? null;
    }),

  joinPropertyBolsa: protectedProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        termsAccepted: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const ip =
        String(ctx.req?.headers?.["x-forwarded-for"] || ctx.req?.socket?.remoteAddress || "")
          .split(",")[0]
          .trim()
          .slice(0, 64) || null;
      const userAgent = String(ctx.req?.headers?.["user-agent"] || "").slice(0, 500) || null;

      return await joinPropertyBolsaAtomic({
        propertyId: input.propertyId,
        userId: ctx.user.id,
        userRole: ctx.user.role,
        termsAccepted: input.termsAccepted,
        ip,
        userAgent,
      });
    }),

  trackBolsaScoringEvent: publicProcedure
    .input(
      z.object({
        refCode: z.string().min(4).max(64),
        eventType: z.enum(["valid_click", "deep_interaction"]),
        visitorSessionId: z.string().max(120).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const ip =
        String(ctx.req?.headers?.["x-forwarded-for"] || ctx.req?.socket?.remoteAddress || "")
          .split(",")[0]
          .trim()
          .slice(0, 64) || null;
      const userAgent = String(ctx.req?.headers?.["user-agent"] || "").slice(0, 500) || null;

      return await recordBolsaScoringEvent({
        refCode: input.refCode,
        eventType: input.eventType,
        ip,
        userAgent,
        visitorSessionId: input.visitorSessionId ?? null,
        viewerUserId: ctx.user?.id ?? null,
      });
    }),

  getMyPromoterDashboard: protectedProcedure.query(async ({ ctx }) => {
    return await getPromoterBolsaDashboard(ctx.user.id, ctx.user.role);
  }),

  toggleMyPropertyBolsa: protectedProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        enabled: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const res = await toggleOwnPropertyBolsaEnabled({
        userId: ctx.user.id,
        userRole: ctx.user.role,
        propertyId: input.propertyId,
        enabled: input.enabled,
      });
      invalidatePropertiesListCache();
      invalidatePropertyGetByIdCache(input.propertyId);
      return res;
    }),

  simulateLiquidation40101040: protectedProcedure
    .input(
      z.object({
        salePriceCop: z.number().positive(),
        commissionPct: z.number().positive().max(20).optional().default(3),
        isBolsaOperation: z.boolean(),
        promoters: z
          .array(
            z.object({
              promoterUserId: z.number().int().positive(),
              promoterName: z.string().optional(),
              points: z.number().nonnegative(),
            }),
          )
          .max(7)
          .optional(),
        buyerBroughtByPromoterId: z.number().int().positive().nullable().optional(),
      }),
    )
    .query(({ input }) => {
      return calculateBolsaLiquidation(input);
    }),
});
