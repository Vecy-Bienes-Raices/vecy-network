import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { properties, requirements } from "../../drizzle/schema";
import { getDb } from "../db";
import {
  filterCurrentStoreSnapshots,
  isStorePublicationCurrent,
} from "../_core/publicVisibilityPolicy";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getUserEffectiveEntitlements } from "../_core/planEntitlements";
import {
  approveCleanDemandVersion,
  approveCleanOfferVersion,
  listAllCleanDemandsForAdmin,
  listAllCleanOffersForAdmin,
  listApprovedCleanDemands,
  listApprovedCleanOffers,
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

export const bolsaPilotRouter = router({
  listCleanOffers: publicProcedure.query(async () => {
    const snapshots = listApprovedCleanOffers();
    const now = new Date();
    try {
      const db = await getDb();
      if (db) {
        return await filterCurrentStoreSnapshots(db, properties, snapshots, (item) => item.propertyId, now);
      }
    } catch {
      // Fallback seguro a la fecha propia de publicación del snapshot cuando la BD no está disponible
    }
    return snapshots.filter((item) => isStorePublicationCurrent({ createdAt: item.publishedAt }, now));
  }),

  listCleanDemands: publicProcedure.query(async () => {
    const snapshots = listApprovedCleanDemands();
    const now = new Date();
    try {
      const db = await getDb();
      if (db) {
        return await filterCurrentStoreSnapshots(db, requirements, snapshots, (item) => item.requirementId, now);
      }
    } catch {
      // Fallback seguro a la fecha propia de publicación del snapshot cuando la BD no está disponible
    }
    return snapshots.filter((item) => isStorePublicationCurrent({ createdAt: item.publishedAt }, now));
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
        requesterDocType: z.string().max(60).optional(),
        requesterDocNumber: z.string().max(40).optional(),
        clientDocType: z.string().max(60).optional(),
        clientDocNumber: z.string().max(40).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await completeVisitDocumentVerification({
          ...input,
          actorUserId: ctx.user.id,
          actorRole: ctx.user.role,
        });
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
    return {
      offers: listAllCleanOffersForAdmin(),
      demands: listAllCleanDemandsForAdmin(),
      desk: getAdminBolsaDeskSnapshot(),
    };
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
});
