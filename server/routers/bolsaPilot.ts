import { z } from "zod";
import { TRPCError } from "@trpc/server";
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

export const bolsaPilotRouter = router({
  listCleanOffers: publicProcedure.query(() => {
    return listApprovedCleanOffers();
  }),

  listCleanDemands: publicProcedure.query(() => {
    return listApprovedCleanDemands();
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
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await requestClientVisitByDiffuser({
          ...input,
          diffuserAgentId: ctx.user.id,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: err?.message || "No fue posible registrar la solicitud de visita.",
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
        bolsaEnabled: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await approveCleanOfferVersion({
          ...input,
          approvedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
        });
      } catch (err: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: err?.message });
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
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await approveCleanDemandVersion({
          ...input,
          approvedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
        });
      } catch (err: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: err?.message });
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
      return await adminConfirmVisitRequest(input);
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
