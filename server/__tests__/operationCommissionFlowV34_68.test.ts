import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  usageQuotas: [] as any[],
}));

function snakeToCamel(name: string): string {
  return name.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function extractEq(expr: any, out: Array<{ col: string; val: unknown }> = []) {
  if (!expr || typeof expr !== "object") return out;
  const chunks = (expr as any).queryChunks;
  if (!Array.isArray(chunks)) return out;
  if (
    chunks.length === 5 &&
    chunks[1]?.name &&
    Array.isArray(chunks[2]?.value) &&
    chunks[2].value[0] === " = " &&
    chunks[3] &&
    "value" in chunks[3]
  ) {
    out.push({ col: String(chunks[1].name), val: chunks[3].value });
    return out;
  }
  for (const ch of chunks) {
    if (ch && typeof ch === "object" && Array.isArray((ch as any).queryChunks)) {
      extractEq(ch, out);
    }
  }
  return out;
}

const mockDb = vi.hoisted(() => ({
  select() {
    let tableName = "";
    let eqs: Array<{ col: string; val: unknown }> = [];
    const exec = () => {
      let rows: any[] = [];
      if (tableName === "users") rows = [...memState.users];
      if (tableName === "user_subscriptions" || tableName === "userSubscriptions") {
        rows = [...memState.userSubscriptions];
      }
      if (tableName === "properties") rows = [...memState.properties];
      if (tableName === "usage_quotas" || tableName === "usageQuotas") {
        rows = [...memState.usageQuotas];
      }
      if (eqs.length > 0) {
        return rows.filter((row) =>
          eqs.every(({ col, val }) => {
            const camel = snakeToCamel(col);
            const actual = col in row ? row[col] : row[camel];
            return actual === val;
          }),
        );
      }
      return rows;
    };
    const chain: any = {
      from(tbl: any) {
        try {
          tableName = tbl ? getTableName(tbl) : "";
        } catch {
          tableName = tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
        }
        return chain;
      },
      where(expr: any) {
        eqs = extractEq(expr);
        return chain;
      },
      orderBy() {
        return chain;
      },
      limit(n: number) {
        return Promise.resolve(exec().slice(0, n));
      },
      then(res: any, rej: any) {
        return Promise.resolve(exec()).then(res, rej);
      },
    };
    return chain;
  },
}));

vi.mock("../db", () => ({
  getDb: vi.fn(async () => mockDb),
  getRawSql: vi.fn(() => null),
}));

import { appRouter } from "../routers";
import {
  buildRentalPlacementEmailContractProposal,
  calculateCollaborativeSplit,
  evaluateRentalCommissionOperation,
  evaluateSaleCommissionOperation,
  resetOperationCommissionStateForTests,
} from "../_core/operationCommissionService";
import {
  isPropertyPubliclyVisible,
  loadPublicVisibilityContext,
} from "../_core/publicVisibilityPolicy";

const fakeReqRes = { req: {} as any, res: {} as any };

function makeCaller(user: {
  id: number;
  role: "user" | "agent" | "admin";
  name: string;
  email: string;
} | null) {
  if (!user) {
    return appRouter.createCaller({ ...fakeReqRes, user: null });
  }
  return appRouter.createCaller({
    ...fakeReqRes,
    user: {
      ...user,
      openId: `oid-${user.id}`,
      phone: "573001112233",
    } as any,
  });
}

async function expectTrpcCode(promise: Promise<unknown>, code: string) {
  try {
    await promise;
    throw new Error(`Se esperaba TRPCError(${code})`);
  } catch (err: any) {
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe(code);
  }
}

describe("Flujo de comisión por operación (venta 3%, arriendo 1 canon sin admon, Bolsa 40/10/10/40) y ajuste de plantillas", () => {
  beforeEach(() => {
    resetOperationCommissionStateForTests();
    const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    memState.users = [
      {
        id: 100,
        name: "Jani Alves",
        email: "jani@ficticio.co",
        role: "admin",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 201,
        name: "Agente Gratuito Ficticio",
        email: "free@ficticio.co",
        role: "agent",
        planCode: "free",
        subscriptionStatus: "inactive",
      },
      {
        id: 202,
        name: "Agente Recomendado Ficticio",
        email: "growth@ficticio.co",
        role: "agent",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 203,
        name: "Agente Difusor Ficticio",
        email: "difusor@ficticio.co",
        role: "agent",
        planCode: "free",
        subscriptionStatus: "inactive",
      },
    ];

    memState.userSubscriptions = [
      {
        id: 1,
        userId: 202,
        planCode: "inmobiliaria_growth",
        status: "active",
        currentPeriodEnd: futureDate,
      },
    ];

    memState.properties = [
      {
        id: 8101,
        agentId: 201,
        name: "Apartamento Venta Cedritos Plan Free",
        propertyType: "apartment",
        transactionType: "venta",
        price: "500000000",
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: "public_and_agent",
        origenTipo: "web_portal_user",
      },
      {
        id: 8102,
        agentId: 202,
        name: "Apartamento Arriendo Chicó Plan Recomendado",
        propertyType: "apartment",
        transactionType: "arriendo",
        price: "0",
        rentPrice: "2000000",
        adminFee: "400000",
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: "public_and_agent",
        origenTipo: "web_portal_user",
      },
      {
        id: 8103,
        agentId: 202,
        name: "Casa Privada No Difundible",
        propertyType: "house",
        transactionType: "venta",
        price: "800000000",
        available: true,
        republishToVecyStore: false,
        aceptaTerceria: false,
        visibilityScope: "private",
        origenTipo: "web_portal_user",
      },
    ];
  });

  it("1. Venta al 3 % con soporte pactado: calcula $15.000.000 y desglose 40/10/10/40; aplica a cualquier plan (incluido free) sin alterar visibilidad pública", async () => {
    const freeCaller = makeCaller({
      id: 201,
      role: "agent",
      name: "Agente Gratuito Ficticio",
      email: "free@ficticio.co",
    });
    const diffuserCaller = makeCaller({
      id: 203,
      role: "agent",
      name: "Agente Difusor Ficticio",
      email: "difusor@ficticio.co",
    });
    const adminCaller = makeCaller({
      id: 100,
      role: "admin",
      name: "Jani Alves",
      email: "jani@ficticio.co",
    });

    // Venta ficticia de $500.000.000 al 3 % con contrato de corretaje por un agente en plan free
    const saleCase = await freeCaller.operationCommission.registerOperation({
      operationType: "venta",
      propertyId: 8101,
      salePriceCop: 500_000_000,
      declaredCommissionPercent: 3,
      commissionSupport: {
        type: "contrato_corretaje",
        reference: "CC-FICT-001",
        notes: "Pactado por escrito con propietario ficticio antes de activar colaboración",
      },
      isCollaborative: true,
    });

    expect(saleCase.operationType).toBe("venta");
    expect(saleCase.agentPlanCode).toBe("free");
    expect(saleCase.status).toBe("eligible_collaborative");
    expect(saleCase.requiresManualReview).toBe(false);
    expect(saleCase.payoutPromised).toBe(true);
    expect(saleCase.settlementStatus).toBe("pending_admin_review");
    expect(saleCase.saleDetails?.totalCommissionCop).toBe(15_000_000);
    expect(saleCase.collaborativeSplit).toEqual({
      totalCommissionCop: 15_000_000,
      captacionPct: 40,
      captacionCop: 6_000_000,
      vecyPct: 10,
      vecyCop: 1_500_000,
      bolsaDifusoresPct: 10,
      bolsaDifusoresCop: 1_500_000,
      colocacionPct: 40,
      colocacionCop: 6_000_000,
    });

    // Registrar aporte de difusión en ficha autorizada con enlace rastreable
    const withDiffusion = await diffuserCaller.operationCommission.recordDiffusionContribution({
      operationId: saleCase.operationId,
      propertyId: 8101,
      referralToken: "vcy_ref_ficticio_01",
      channel: "whatsapp_marca_blanca",
      clicks: 14,
    });
    expect(withDiffusion.diffusionContributions).toHaveLength(1);
    expect(withDiffusion.diffusionContributions[0].referralToken).toBe("vcy_ref_ficticio_01");
    expect(withDiffusion.settlementStatus).toBe("pending_admin_review");

    // Ficha no autorizada para difusión (aceptaTerceria=false / private) es rechazada
    await expectTrpcCode(
      diffuserCaller.operationCommission.recordDiffusionContribution({
        operationId: saleCase.operationId,
        propertyId: 8103,
        referralToken: "vcy_ref_no_autorizado",
      }),
      "FORBIDDEN",
    );

    // Confirmar que registrar comisión por operación NO altera la regla de visibilidad pública de la tienda:
    // la ficha 8101 (plan free) sigue oculta al público, y la 8102 (inmobiliaria_growth activo) sigue visible.
    const visCtx = await loadPublicVisibilityContext(mockDb);
    expect(isPropertyPubliclyVisible(memState.properties[0], visCtx)).toBe(false);
    expect(isPropertyPubliclyVisible(memState.properties[1], visCtx)).toBe(true);

    const adminCases = await adminCaller.operationCommission.listCases();
    expect(adminCases.some((c) => c.operationId === saleCase.operationId)).toBe(true);
  });

  it("2. Venta por debajo del 3 % o sin pacto/soporte: pasa a revisión manual de Jani o Eduardo sin prometer reparto en ningún plan", () => {
    const under3Free = evaluateSaleCommissionOperation({
      propertyId: 8101,
      agentId: 201,
      agentPlanCode: "free",
      salePriceCop: 500_000_000,
      declaredCommissionPercent: 2,
      commissionSupport: {
        type: "mandato_escrito",
        reference: "MAND-FICT-002",
      },
      isCollaborative: true,
    });

    expect(under3Free.status).toBe("pending_admin_review");
    expect(under3Free.requiresManualReview).toBe(true);
    expect(under3Free.payoutPromised).toBe(false);
    expect(under3Free.manualReviewReasons.join(" ")).toContain("inferior");
    expect(under3Free.collaborativeSplit).toEqual(calculateCollaborativeSplit(10_000_000));

    const noAgreementGrowth = evaluateSaleCommissionOperation({
      propertyId: 8102,
      agentId: 202,
      agentPlanCode: "inmobiliaria_growth",
      salePriceCop: 500_000_000,
      declaredCommissionPercent: null,
      commissionSupport: { type: "sin_soporte" },
      isCollaborative: true,
    });

    expect(noAgreementGrowth.status).toBe("pending_admin_review");
    expect(noAgreementGrowth.requiresManualReview).toBe(true);
    expect(noAgreementGrowth.payoutPromised).toBe(false);
    expect(noAgreementGrowth.manualReviewReasons.join(" ")).toContain("Sin pacto o soporte");

    const declaredNoEvidence = evaluateSaleCommissionOperation({
      propertyId: 8102,
      agentId: 202,
      agentPlanCode: "inmobiliaria_growth",
      salePriceCop: 500_000_000,
      declaredCommissionPercent: 3,
      commissionSupport: { type: "sin_soporte" },
      isCollaborative: true,
    });
    expect(declaredNoEvidence.status).toBe("pending_admin_review");
    expect(declaredNoEvidence.requiresManualReview).toBe(true);
    expect(declaredNoEvidence.payoutPromised).toBe(false);
  });

  it("3. Dos arriendos con el mismo canon ($2.000.000 + $400.000 admon) y duraciones distintas (12 vs 36 meses) producen 1 solo canon ($2.000.000), y maneja excepciones aprobadas + aceptadas por correo", async () => {
    const rental12m = evaluateRentalCommissionOperation({
      propertyId: 8102,
      agentId: 202,
      agentPlanCode: "inmobiliaria_growth",
      monthlyRentCop: 2_000_000,
      adminFeeCop: 400_000,
      rentIncludesAdminFee: false,
      contractDurationMonths: 12,
      isCollaborative: true,
    });

    const rental36m = evaluateRentalCommissionOperation({
      propertyId: 8102,
      agentId: 202,
      agentPlanCode: "inmobiliaria_growth",
      monthlyRentCop: 2_000_000,
      adminFeeCop: 400_000,
      rentIncludesAdminFee: false,
      contractDurationMonths: 36,
      isCollaborative: true,
    });

    // Mismo canon neto sin administración, misma comisión (pago único) aunque uno sea de 12 meses y otro de 36 meses
    expect(rental12m.rentalDetails?.netMonthlyCanonCop).toBe(2_000_000);
    expect(rental36m.rentalDetails?.netMonthlyCanonCop).toBe(2_000_000);
    expect(rental12m.rentalDetails?.appliedCanons).toBe(1);
    expect(rental36m.rentalDetails?.appliedCanons).toBe(1);
    expect(rental12m.rentalDetails?.duplicatedByDuration).toBe(false);
    expect(rental36m.rentalDetails?.duplicatedByDuration).toBe(false);
    expect(rental12m.rentalDetails?.totalCommissionCop).toBe(2_000_000);
    expect(rental36m.rentalDetails?.totalCommissionCop).toBe(2_000_000);
    expect(rental12m.collaborativeSplit).toEqual({
      totalCommissionCop: 2_000_000,
      captacionPct: 40,
      captacionCop: 800_000,
      vecyPct: 10,
      vecyCop: 200_000,
      bolsaDifusoresPct: 10,
      bolsaDifusoresCop: 200_000,
      colocacionPct: 40,
      colocacionCop: 800_000,
    });
    expect(rental36m.collaborativeSplit).toEqual(rental12m.collaborativeSplit);

    // Si el valor publicado incluye administración ($2.400.000 con $400.000 de admon), descuenta admon y base = $2.000.000
    const includedAdmin = evaluateRentalCommissionOperation({
      propertyId: 8102,
      agentId: 202,
      agentPlanCode: "inmobiliaria_growth",
      monthlyRentCop: 2_400_000,
      adminFeeCop: 400_000,
      rentIncludesAdminFee: true,
      contractDurationMonths: 36,
      isCollaborative: true,
    });
    expect(includedAdmin.rentalDetails?.netMonthlyCanonCop).toBe(2_000_000);
    expect(includedAdmin.rentalDetails?.totalCommissionCop).toBe(2_000_000);

    // Excepción de arriendo enviada por agente NO puede auto-aprobarse
    const growthCaller = makeCaller({
      id: 202,
      role: "agent",
      name: "Agente Recomendado Ficticio",
      email: "growth@ficticio.co",
    });
    const adminCaller = makeCaller({
      id: 100,
      role: "admin",
      name: "Jani Alves",
      email: "jani@ficticio.co",
    });

    const attemptedBypass = await growthCaller.operationCommission.registerOperation({
      operationType: "arriendo",
      propertyId: 8102,
      monthlyRentCop: 2_000_000,
      adminFeeCop: 400_000,
      rentIncludesAdminFee: false,
      contractDurationMonths: 36,
      isCollaborative: true,
      ownerName: "Propietario Ficticio",
      ownerEmail: "propietario@ficticio.co",
      ownerException: {
        requestedCanons: 2,
        justification: "Acuerdo especial corporativo",
        approvedByAdmin: true,
        ownerAcceptedByEmail: true,
      },
    });
    expect(attemptedBypass.status).toBe("pending_admin_review");
    expect(attemptedBypass.requiresManualReview).toBe(true);
    expect(attemptedBypass.rentalDetails?.ownerException?.exceptionApplied).toBe(false);
    expect(attemptedBypass.rentalDetails?.appliedCanons).toBe(1);
    expect(attemptedBypass.rentalDetails?.totalCommissionCop).toBe(2_000_000);

    // Solo el administrador aprueba junto con la aceptación por correo del propietario
    const approvedException = await adminCaller.operationCommission.reviewRentalException({
      operationId: attemptedBypass.operationId,
      requestedCanons: 2,
      justification: "Caso especial comercial validado con propietario previo a la gestión",
      approvedByAdmin: true,
      ownerAcceptedByEmail: true,
      ownerEmail: "propietario@ficticio.co",
      ownerEmailEvidenceRef: "MAIL-ACUSE-FICT-2026",
    });
    expect(approvedException.status).toBe("eligible_collaborative");
    expect(approvedException.requiresManualReview).toBe(false);
    expect(approvedException.rentalDetails?.ownerException?.exceptionApplied).toBe(true);
    expect(approvedException.rentalDetails?.appliedCanons).toBe(2);
    expect(approvedException.rentalDetails?.totalCommissionCop).toBe(4_000_000);
    expect(approvedException.settlementStatus).toBe("pending_admin_review");
  });

  it("4. Propuesta de contrato de colocación en arriendo por correo, limpieza de 'comisión de ley' en plantillas y control RBAC en tRPC", async () => {
    const visitorCaller = makeCaller(null);
    const agentCaller = makeCaller({
      id: 202,
      role: "agent",
      name: "Agente Recomendado Ficticio",
      email: "growth@ficticio.co",
    });

    // Permisos RBAC del nuevo router
    await expectTrpcCode(
      visitorCaller.operationCommission.previewRentalPlacementContract({
        ownerName: "Visitante",
        propertyTitle: "Apto Prueba",
        monthlyRentCop: 2_000_000,
        adminFeeCop: 400_000,
        contractDurationMonths: 36,
      }),
      "UNAUTHORIZED",
    );
    await expectTrpcCode(agentCaller.operationCommission.listCases(), "FORBIDDEN");
    await expectTrpcCode(
      agentCaller.operationCommission.reviewRentalException({
        operationId: "OP-A-8102-TEST",
        requestedCanons: 2,
        justification: "No autorizado",
        approvedByAdmin: true,
        ownerAcceptedByEmail: true,
      }),
      "FORBIDDEN",
    );

    const preview = await agentCaller.operationCommission.previewRentalPlacementContract({
      ownerName: "Ana María Restrepo (Ficticia)",
      ownerEmail: "anamaria@ficticio.co",
      propertyTitle: "Apartamento Chicó 302",
      propertyAddressOrRef: "Calle 94 # 14-20, Bogotá",
      monthlyRentCop: 2_000_000,
      adminFeeCop: 400_000,
      rentIncludesAdminFee: false,
      contractDurationMonths: 36,
      isCollaborative: true,
    });

    expect(preview.previewOnly).toBe(true);
    expect(preview.autoChargeEnabled).toBe(false);
    expect(preview.summary.netMonthlyCanonCop).toBe(2_000_000);
    expect(preview.summary.adminFeeCop).toBe(400_000);
    expect(preview.summary.appliedCanons).toBe(1);
    expect(preview.summary.totalCommissionCop).toBe(2_000_000);
    expect(preview.textBody).toContain("$2.000.000 COP");
    expect(preview.textBody).toContain("$400.000 COP");
    expect(preview.textBody).toContain("36 meses");
    expect(preview.textBody).toContain("pago único");
    expect(preview.textBody).toContain("no duplica");
    expect(preview.textBody).toContain("Punta captadora (40 %): $800.000 COP");
    expect(preview.textBody).toContain("VECY plataforma e infraestructura (10 %): $200.000 COP");
    expect(preview.textBody).toContain("Bolsa de agentes difusores (10 %): $200.000 COP");
    expect(preview.textBody).toContain("Punta colocadora (40 %): $800.000 COP");
    expect(preview.textBody).toContain("Ley 820 de 2003, art. 28");
    expect(preview.textBody.toLowerCase()).toContain("comisión pactada");
    expect(preview.textBody.toLowerCase()).not.toContain("comisión de ley");

    const proposal = buildRentalPlacementEmailContractProposal({
      ownerName: "Ana María Restrepo (Ficticia)",
      propertyTitle: "Apartamento Chicó 302",
      monthlyRentCop: 2_000_000,
      adminFeeCop: 400_000,
      contractDurationMonths: 24,
      isCollaborative: true,
    });
    expect(proposal.summary.totalCommissionCop).toBe(2_000_000);

    // Verificar que las plantillas actualizadas no contengan "comisión de ley" ni "3% de ley"
    const filesToCheck = [
      "server/_core/matchSignatureService.ts",
      "server/_core/emailContractService.ts",
      "server/_core/jania/legalDocumentPdfService.ts",
      "server/_core/jania/handlers/dmOnboardingAndDocsHelper.ts",
      "server/_core/jania/handlers/dmHandler.ts",
      "server/_core/jania/founderKnowledgeService.ts",
    ];
    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8").toLowerCase();
      expect(content).not.toContain("comisión de ley");
      expect(content).not.toContain("comision de ley");
      expect(content).not.toContain("3% de ley");
      expect(content).not.toContain("3 % de ley");
    }
    const sigSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/matchSignatureService.ts"),
      "utf8",
    );
    expect(sigSrc).toContain("comisión pactada");
  });
});
