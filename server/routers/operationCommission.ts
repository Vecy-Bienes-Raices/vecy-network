import { z } from "zod";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { properties } from "../../drizzle/schema";
import { getUserEffectiveEntitlements } from "../_core/planEntitlements";
import {
  buildRentalPlacementEmailContractProposal,
  getOperationCommissionCase,
  listOperationCommissionCases,
  recordDiffusionContribution,
  registerOperationCommissionCase,
  reviewRentalCommissionException,
} from "../_core/operationCommissionService";

const commissionSupportSchema = z.object({
  type: z.enum([
    "contrato_corretaje",
    "mandato_escrito",
    "correo_aceptacion",
    "acuerdo_whatsapp_verificado",
    "sin_soporte",
  ]),
  reference: z.string().max(200).optional(),
  documentUrl: z.string().max(1000).optional(),
  notes: z.string().max(500).optional(),
});

const rentalExceptionSchema = z.object({
  requestedCanons: z.number().min(0.1).max(12),
  justification: z.string().min(3).max(500),
  approvedByAdmin: z.boolean().optional(),
  approvedByName: z.string().max(120).optional(),
  approvedAt: z.string().max(80).optional(),
  ownerAcceptedByEmail: z.boolean().optional(),
  ownerEmail: z.string().email().optional(),
  ownerAcceptedAt: z.string().max(80).optional(),
  ownerEmailEvidenceRef: z.string().max(300).optional(),
});

export const operationCommissionRouter = router({
  registerOperation: protectedProcedure
    .input(
      z.discriminatedUnion("operationType", [
        z.object({
          operationType: z.literal("venta"),
          propertyId: z.number().int().positive(),
          propertyTitle: z.string().max(250).optional(),
          salePriceCop: z.number().positive(),
          declaredCommissionPercent: z.number().min(0).max(50).nullable().optional(),
          commissionSupport: commissionSupportSchema.nullable().optional(),
          isCollaborative: z.boolean().optional().default(true),
        }),
        z.object({
          operationType: z.literal("arriendo"),
          propertyId: z.number().int().positive(),
          propertyTitle: z.string().max(250).optional(),
          monthlyRentCop: z.number().positive(),
          adminFeeCop: z.number().min(0).nullable().optional(),
          rentIncludesAdminFee: z.boolean().optional().default(false),
          contractDurationMonths: z.number().int().min(1).max(240).default(12),
          isCollaborative: z.boolean().optional().default(true),
          ownerName: z.string().max(160).optional(),
          ownerEmail: z.string().email().optional(),
          ownerException: rentalExceptionSchema.nullable().optional(),
        }),
      ]),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });
      }

      const [prop] = await db
        .select()
        .from(properties)
        .where(eq(properties.id, input.propertyId))
        .limit(1);

      if (!prop) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Inmueble no encontrado" });
      }

      const isAdmin = ctx.user.role === "admin";
      const isOwnerAgent = prop.agentId != null && Number(prop.agentId) === Number(ctx.user.id);
      if (!isAdmin && !isOwnerAgent && prop.aceptaTerceria === false) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No tienes autorización para registrar operación sobre este inmueble.",
        });
      }

      // Se consulta el plan solo para trazabilidad: el flujo aplica a cualquier plan, incluido free.
      const entitlements = await getUserEffectiveEntitlements(ctx.user.id, ctx.user.role);
      const safeTitle = input.propertyTitle || prop.name;

      // Seguridad: si un no-admin envía flags de aprobación admin en arriendo, se ignoran
      // para que únicamente Jani o Eduardo puedan aprobar excepciones mediante reviewRentalException.
      if (input.operationType === "arriendo") {
        const sanitizedException = input.ownerException
          ? {
              ...input.ownerException,
              approvedByAdmin: isAdmin ? Boolean(input.ownerException.approvedByAdmin) : false,
              approvedByName: isAdmin ? input.ownerException.approvedByName : undefined,
              approvedAt: isAdmin ? input.ownerException.approvedAt : undefined,
            }
          : null;

        return await registerOperationCommissionCase({
          operationType: "arriendo",
          propertyId: input.propertyId,
          propertyTitle: safeTitle,
          agentId: ctx.user.id,
          agentPlanCode: entitlements.plan.code,
          monthlyRentCop: input.monthlyRentCop,
          adminFeeCop: input.adminFeeCop ?? 0,
          rentIncludesAdminFee: input.rentIncludesAdminFee,
          contractDurationMonths: input.contractDurationMonths,
          isCollaborative: input.isCollaborative,
          ownerName: input.ownerName,
          ownerEmail: input.ownerEmail,
          ownerException: sanitizedException,
        });
      }

      return await registerOperationCommissionCase({
        operationType: "venta",
        propertyId: input.propertyId,
        propertyTitle: safeTitle,
        agentId: ctx.user.id,
        agentPlanCode: entitlements.plan.code,
        salePriceCop: input.salePriceCop,
        declaredCommissionPercent: input.declaredCommissionPercent ?? null,
        commissionSupport: input.commissionSupport ?? null,
        isCollaborative: input.isCollaborative,
      });
    }),

  recordDiffusionContribution: protectedProcedure
    .input(
      z.object({
        operationId: z.string().min(4).max(80),
        propertyId: z.number().int().positive(),
        referralToken: z.string().min(3).max(200),
        channel: z.string().max(60).optional(),
        clicks: z.number().int().min(0).max(1_000_000).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });
      }

      const [prop] = await db
        .select()
        .from(properties)
        .where(eq(properties.id, input.propertyId))
        .limit(1);

      if (!prop) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Inmueble no encontrado" });
      }

      const authorizedForDiffusion =
        prop.aceptaTerceria !== false && prop.visibilityScope !== "private";

      try {
        return await recordDiffusionContribution({
          operationId: input.operationId,
          propertyId: input.propertyId,
          agentId: ctx.user.id,
          agentName: ctx.user.name || undefined,
          referralToken: input.referralToken,
          channel: input.channel,
          clicks: input.clicks,
          authorizedForDiffusion,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: authorizedForDiffusion ? "BAD_REQUEST" : "FORBIDDEN",
          message: err?.message || "No fue posible registrar el aporte de difusión.",
        });
      }
    }),

  previewRentalPlacementContract: protectedProcedure
    .input(
      z.object({
        ownerName: z.string().min(2).max(160),
        ownerEmail: z.string().email().optional(),
        propertyTitle: z.string().min(2).max(250),
        propertyAddressOrRef: z.string().max(250).optional(),
        monthlyRentCop: z.number().positive(),
        adminFeeCop: z.number().min(0).nullable().optional(),
        rentIncludesAdminFee: z.boolean().optional().default(false),
        contractDurationMonths: z.number().int().min(1).max(240).default(12),
        isCollaborative: z.boolean().optional().default(true),
        ownerException: rentalExceptionSchema.nullable().optional(),
      }),
    )
    .query(({ ctx, input }) => {
      const isAdmin = ctx.user.role === "admin";
      const sanitizedException = input.ownerException
        ? {
            ...input.ownerException,
            approvedByAdmin: isAdmin ? Boolean(input.ownerException.approvedByAdmin) : false,
          }
        : null;

      return {
        ...buildRentalPlacementEmailContractProposal({
          ownerName: input.ownerName,
          ownerEmail: input.ownerEmail,
          propertyTitle: input.propertyTitle,
          propertyAddressOrRef: input.propertyAddressOrRef,
          monthlyRentCop: input.monthlyRentCop,
          adminFeeCop: input.adminFeeCop ?? 0,
          rentIncludesAdminFee: input.rentIncludesAdminFee,
          contractDurationMonths: input.contractDurationMonths,
          isCollaborative: input.isCollaborative,
          ownerException: sanitizedException,
        }),
        previewOnly: true as const,
        autoChargeEnabled: false as const,
      };
    }),

  reviewRentalException: adminProcedure
    .input(
      z.object({
        operationId: z.string().min(4).max(80),
        requestedCanons: z.number().min(0.1).max(12),
        justification: z.string().min(3).max(500),
        approvedByAdmin: z.boolean(),
        ownerAcceptedByEmail: z.boolean(),
        ownerEmail: z.string().email().optional(),
        ownerEmailEvidenceRef: z.string().max(300).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await reviewRentalCommissionException({
          operationId: input.operationId,
          requestedCanons: input.requestedCanons,
          justification: input.justification,
          approvedByAdmin: input.approvedByAdmin,
          approvedByName: ctx.user.name || "Jani Alves / Eduardo Rivera",
          ownerAcceptedByEmail: input.ownerAcceptedByEmail,
          ownerEmail: input.ownerEmail,
          ownerEmailEvidenceRef: input.ownerEmailEvidenceRef,
        });
      } catch (err: any) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err?.message || "No fue posible revisar la excepción de arriendo.",
        });
      }
    }),

  listCases: adminProcedure.query(async () => {
    return await listOperationCommissionCases();
  }),

  getCaseById: adminProcedure
    .input(z.object({ operationId: z.string().min(4).max(80) }))
    .query(async ({ input }) => {
      const found = await getOperationCommissionCase(input.operationId);
      if (!found) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Expediente no encontrado" });
      }
      return found;
    }),
});
