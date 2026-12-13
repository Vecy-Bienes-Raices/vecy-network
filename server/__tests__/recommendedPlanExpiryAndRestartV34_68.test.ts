import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { getTableName } from "drizzle-orm";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vecy_rec_plan_expiry_test_"));

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  propertyImages: [] as any[],
  requirements: [] as any[],
  requirementProposals: [] as any[],
  propertyMatches: [] as any[],
  referralLinks: [] as any[],
  usageQuotas: [] as any[],
  clientLedger: [] as any[],
  leads: [] as any[],
  pendingSessions: [] as any[],
  solicitudes: [] as any[],
  nextId: 100,
}));

function snakeToCamel(name: string): string {
  return name.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function resolveTblName(tbl: any): string {
  try {
    return tbl ? getTableName(tbl) : "";
  } catch {
    return tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
  }
}

function evalWhere(expr: any, row: Record<string, any>): boolean {
  if (!expr || typeof expr !== "object") return true;
  const chunks = (expr as any).queryChunks;
  if (!Array.isArray(chunks)) return true;

  if (
    chunks.length === 5 &&
    chunks[1]?.name &&
    Array.isArray(chunks[2]?.value) &&
    chunks[2].value[0] === " = " &&
    chunks[3] &&
    "value" in chunks[3]
  ) {
    const col = String(chunks[1].name);
    const camel = snakeToCamel(col);
    const rowVal = col in row ? row[col] : row[camel];
    return rowVal === chunks[3].value;
  }

  if (
    chunks.length >= 4 &&
    chunks[1]?.name &&
    Array.isArray(chunks[2]?.value) &&
    String(chunks[2].value[0] || "").includes(" in ")
  ) {
    const col = String(chunks[1].name);
    const camel = snakeToCamel(col);
    const rowVal = col in row ? row[col] : row[camel];
    const arg = chunks[3];
    const vals: any[] = Array.isArray(arg)
      ? arg.map((item: any) =>
          item && typeof item === "object" && "value" in item
            ? (Array.isArray(item.value) ? item.value[0] : item.value)
            : item,
        )
      : arg && Array.isArray(arg.value)
        ? arg.value
        : [];
    return vals.includes(rowVal);
  }

  const unwrapped =
    chunks.length === 3 && Array.isArray(chunks[1]?.queryChunks)
      ? (chunks[1].queryChunks as any[])
      : chunks;
  const sqlText = unwrapped
    .filter((c: any) => Array.isArray(c?.value))
    .map((c: any) => c.value.join(""))
    .join(" ");
  const subExprs = unwrapped.filter((c: any) => c && typeof c === "object" && Array.isArray(c.queryChunks));
  if (subExprs.length === 0) return true;
  if (/\bor\b/i.test(sqlText) && !/\band\b/i.test(sqlText)) {
    return subExprs.some((sub: any) => evalWhere(sub, row));
  }
  return subExprs.every((sub: any) => evalWhere(sub, row));
}

function getTableList(tableName: string): any[] {
  if (tableName === "users") return memState.users;
  if (tableName === "user_subscriptions" || tableName === "userSubscriptions") return memState.userSubscriptions;
  if (tableName === "properties") return memState.properties;
  if (tableName === "property_images" || tableName === "propertyImages") return memState.propertyImages;
  if (tableName === "requirements") return memState.requirements;
  if (tableName === "requirement_proposals" || tableName === "requirementProposals") return memState.requirementProposals;
  if (tableName === "property_matches" || tableName === "propertyMatches") return memState.propertyMatches;
  if (tableName === "referral_links" || tableName === "referralLinks") return memState.referralLinks;
  if (tableName === "usage_quotas" || tableName === "usageQuotas") return memState.usageQuotas;
  if (tableName === "client_ledger" || tableName === "clientLedger") return memState.clientLedger;
  if (tableName === "leads") return memState.leads;
  if (tableName === "pending_sessions" || tableName === "pendingSessions") return memState.pendingSessions;
  if (tableName === "solicitudes") return memState.solicitudes;
  return [];
}

const mockDb = vi.hoisted(() => ({
  select() {
    let tableName = "";
    let whereExpr: any = null;
    const exec = () => {
      const rows = [...getTableList(tableName)];
      return whereExpr ? rows.filter((row) => evalWhere(whereExpr, row)) : rows;
    };
    const chain: any = {
      from(tbl: any) {
        tableName = resolveTblName(tbl);
        return chain;
      },
      where(expr: any) {
        whereExpr = expr;
        return chain;
      },
      orderBy() {
        return chain;
      },
      groupBy() {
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
  insert(tbl: any) {
    const tableName = resolveTblName(tbl);
    return {
      values(vals: any) {
        const list = Array.isArray(vals) ? vals : [vals];
        const target = getTableList(tableName);
        const inserted = list.map((item) => ({ id: item.id ?? ++memState.nextId, ...item }));

        if (tableName === "pending_sessions" || tableName === "pendingSessions") {
          for (const rec of inserted) {
            const idx = target.findIndex((p) => p.jid === rec.jid);
            if (idx >= 0) target[idx] = rec;
            else target.push(rec);
          }
        } else {
          target.push(...inserted);
        }

        return {
          returning: () => Promise.resolve(inserted),
          onConflictDoUpdate: (cfg?: any) => {
            if ((tableName === "pending_sessions" || tableName === "pendingSessions") && cfg?.set) {
              for (const rec of inserted) {
                const idx = target.findIndex((p) => p.jid === rec.jid);
                if (idx >= 0) target[idx] = { ...target[idx], ...cfg.set };
              }
            }
            return Promise.resolve(inserted);
          },
          then: (res: any, rej: any) => Promise.resolve(inserted).then(res, rej),
        };
      },
    };
  },
  update(tbl: any) {
    const tableName = resolveTblName(tbl);
    return {
      set(vals: any) {
        return {
          where(expr: any) {
            const target = getTableList(tableName);
            for (let i = 0; i < target.length; i++) {
              if (!expr || evalWhere(expr, target[i])) {
                target[i] = { ...target[i], ...vals };
              }
            }
            return {
              returning: () => Promise.resolve([]),
              then: (res: any, rej: any) => Promise.resolve([]).then(res, rej),
            };
          },
        };
      },
    };
  },
}));

vi.mock("../db", () => ({
  getDb: vi.fn(async () => mockDb),
  getRawSql: vi.fn(() => null),
}));

import { appRouter } from "../routers";
import { invalidatePropertyGetByIdCache } from "../routers/properties";
import { resolveOpenGraphMeta } from "../_core/ogMetaService";
import {
  registerBolsaMediaAndPdfRoutes,
  resetCleanMediaVaultForTests,
  stripImageMetadataAndSaveApprovedCopy,
} from "../_core/cleanMediaVaultService";
import {
  resetCleanListingPilotStateForTests,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import {
  reloadBolsaPilotStateFromPersistence,
  resetBolsaPilotServiceForTests,
} from "../_core/bolsaPilotService";

const SAMPLE_JPEG_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA8RXhpZgAATU0AKgAAAAgAAQEOAAIAAAAZAAAAGgAAAABFWElGX1BST1BJRVRBUklPX1NFQ1JFVE8AAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAEAAQAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOhooor4w9kKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//9k=";

const fakeReqRes = { req: {} as any, res: {} as any };

function makeCaller(user: { id: number; role: "admin" | "agent" | "user"; name: string; email: string } | null) {
  return appRouter.createCaller({
    ...fakeReqRes,
    user: user ? { ...user, openId: `oidc-${user.id}` } : null,
  } as any);
}

describe("Etapa 1 — Cierre de Plan Recomendado en todos los accesos públicos, renovación y reinicio", () => {
  let httpServer: http.Server | null = null;
  let baseUrl = "";
  const prevVaultDir = process.env.VECY_CLEAN_MEDIA_DIR;
  const prevPersistDbInTest = process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST;

  beforeEach(async () => {
    process.env.VECY_CLEAN_MEDIA_DIR = path.join(tmpRoot, `vault_${Date.now()}_${Math.random().toString(16).slice(2)}`);
    process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST = "true";

    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    resetCleanMediaVaultForTests();
    invalidatePropertyGetByIdCache();

    memState.pendingSessions = [];
    memState.leads = [];
    memState.clientLedger = [];
    memState.solicitudes = [];
    memState.requirementProposals = [];
    memState.propertyImages = [];
    memState.usageQuotas = [];
    memState.referralLinks = [];

    const now = new Date();
    const futureDate = new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000);
    const publishedRecently = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

    memState.users = [
      { id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co", planCode: "inmobiliaria_growth", subscriptionStatus: "active" },
      { id: 301, role: "agent", name: "Agente Aliado Activo", email: "aliado@ficticio.co", planCode: "inmobiliaria_growth", subscriptionStatus: "active" },
      { id: 302, role: "agent", name: "Agente Difusor Ficticio", email: "difusor@ficticio.co", planCode: "free", subscriptionStatus: "active" },
    ];

    memState.userSubscriptions = [
      { id: 1, userId: 301, planCode: "inmobiliaria_growth", status: "active", currentPeriodEnd: futureDate },
      { id: 2, userId: 302, planCode: "free", status: "active", currentPeriodEnd: futureDate },
    ];

    memState.properties = [
      {
        id: 8101,
        agentId: 301,
        name: "Apartamento Aliado Recomendado Chapinero",
        description: "Apartamento luminoso en Chapinero Alto con balcón.",
        propertyType: "apartment",
        transactionType: "venta",
        price: "610000000",
        city: "Bogotá",
        addressCity: "Bogotá",
        zone: "Chapinero Alto",
        addressNeighborhood: "Chapinero Alto",
        areaTotal: "95",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
        standByDirectoVecy: false,
        origenTipo: "web_agent",
        createdAt: publishedRecently,
        updatedAt: publishedRecently,
        fechaUltimaPublicacion: publishedRecently,
      },
      {
        id: 8102,
        agentId: 1,
        name: "Casa Propia VECY Santa Bárbara",
        description: "Casa institucional comercializada directamente por VECY.",
        propertyType: "house",
        transactionType: "venta",
        price: "1100000000",
        city: "Bogotá",
        addressCity: "Bogotá",
        zone: "Santa Bárbara",
        addressNeighborhood: "Santa Bárbara",
        areaTotal: "210",
        bedrooms: 4,
        bathrooms: 4,
        garages: 2,
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
        standByDirectoVecy: true,
        origenTipo: "web_admin_unified",
        createdAt: publishedRecently,
        updatedAt: publishedRecently,
        fechaUltimaPublicacion: publishedRecently,
      },
      {
        id: 8103,
        agentId: null,
        name: "Oficina Enlace Grupo Autorizada Salitre",
        description: "Oficina limpia extraída por enlace de grupo autorizado.",
        propertyType: "office",
        transactionType: "venta",
        price: "490000000",
        city: "Bogotá",
        addressCity: "Bogotá",
        zone: "Salitre",
        addressNeighborhood: "Salitre",
        areaTotal: "80",
        bedrooms: 0,
        bathrooms: 2,
        garages: 2,
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
        standByDirectoVecy: false,
        origenTipo: "grupo",
        origenId: "1203630000001@g.us",
        sourceUrl: "https://ejemplo-ficticio.co/oficina-8103",
        createdAt: publishedRecently,
        updatedAt: publishedRecently,
        fechaUltimaPublicacion: publishedRecently,
      },
    ];

    memState.requirements = [
      {
        id: 8201,
        userId: 301,
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá",
        zonaDeseada: "Usaquén",
        presupuestoMax: "700000000",
        areaMin: "90",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_portal",
        createdAt: publishedRecently,
        updatedAt: publishedRecently,
        fechaUltimaPublicacion: publishedRecently,
      },
      {
        id: 8202,
        userId: 301,
        tipoInmuebleDeseado: "house",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá",
        zonaDeseada: "Cedritos",
        presupuestoMax: "950000000",
        status: "active",
        publishToReqStore: true,
        origenTipo: "grupo",
        origenId: "1203630000001@g.us",
        createdAt: publishedRecently,
        updatedAt: publishedRecently,
        fechaUltimaPublicacion: publishedRecently,
      },
    ];

    memState.referralLinks = [
      { id: 1, token: "stl_aliado_8101", agentId: 301, propertyId: 8101, clicks: 0 },
    ];

    const app = express();
    registerBolsaMediaAndPdfRoutes(app);
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, "127.0.0.1", () => {
        const addr = httpServer!.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
    if (prevVaultDir === undefined) delete process.env.VECY_CLEAN_MEDIA_DIR;
    else process.env.VECY_CLEAN_MEDIA_DIR = prevVaultDir;
    if (prevPersistDbInTest === undefined) delete process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST;
    else process.env.VECY_ENABLE_PILOT_DB_PERSIST_IN_TEST = prevPersistDbInTest;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("bloquea todos los accesos públicos cuando vence el plan Recomendado antes de 15 días, preserva excepciones e historial, restaura al renovar dentro de 15 días y sobrevive reinicio", async () => {
    const adminCaller = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const visitor = makeCaller(null);
    const diffuser = makeCaller({ id: 302, role: "agent", name: "Agente Difusor Ficticio", email: "difusor@ficticio.co" });

    // Subir fotos limpias para la oferta del aliado (8101), propia VECY (8102) y grupo autorizado (8103)
    const sampleBuf = Buffer.from(SAMPLE_JPEG_B64, "base64");
    const media8101 = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: sampleBuf,
      mimeType: "image/jpeg",
      propertyId: 8101,
      publicRef: "VCY-OF-8101",
    });
    const media8102 = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: sampleBuf,
      mimeType: "image/jpeg",
      propertyId: 8102,
      publicRef: "VCY-OF-8102",
    });
    const media8103 = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: sampleBuf,
      mimeType: "image/jpeg",
      propertyId: 8103,
      publicRef: "VCY-OF-8103",
    });

    // Registrar y aprobar fichas limpias (aliado 8101, propia VECY 8102, grupo autorizado 8103, demanda aliado 8201, demanda grupo 8202)
    const rec8101 = await submitOfferForCleanReview({
      propertyId: 8101,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Chapinero Alto",
      title: "Apartamento Aliado Recomendado Chapinero",
      description: "Apartamento limpio de aliado con plan Recomendado activo.",
      price: "610000000",
      areaTotal: "95",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      approvedMedia: [media8101],
      inspectionInput: { title: "Apartamento Aliado Recomendado Chapinero", description: "Apartamento limpio en Chapinero Alto." },
      privateExpediente: { propertyId: 8101, capturingAgentId: 301, origenTipo: "web_agent", ownerPhone: "+573001112233" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(rec8101.status).toBe("approved");

    await submitOfferForCleanReview({
      propertyId: 8102,
      propertyType: "house",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Santa Bárbara",
      title: "Casa Propia VECY Santa Bárbara",
      description: "Casa institucional VECY limpia.",
      price: "1100000000",
      approvedMedia: [media8102],
      inspectionInput: { title: "Casa Propia VECY Santa Bárbara", description: "Casa institucional VECY limpia." },
      privateExpediente: { propertyId: 8102, capturingAgentId: 1, origenTipo: "web_admin_unified" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const rec8103 = await submitOfferForCleanReview({
      propertyId: 8103,
      propertyType: "office",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Salitre",
      title: "Oficina Enlace Grupo Autorizada Salitre",
      description: "Oficina de grupo autorizada para difusión limpia.",
      price: "490000000",
      intakeChannel: "grupo_enlace",
      diffusionAuthorized: true,
      approvedMedia: [media8103],
      inspectionInput: {
        title: "Oficina Enlace Grupo Autorizada Salitre",
        description: "Oficina limpia.",
      },
      privateExpediente: {
        propertyId: 8103,
        origenTipo: "grupo",
        origenId: "1203630000001@g.us",
        sourceUrl: "https://ejemplo-ficticio.co/oficina-8103",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(rec8103.status).toBe("approved");

    const dem8201 = await submitDemandForCleanReview({
      requirementId: 8201,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá",
      generalZone: "Usaquén",
      budgetMax: "700000000",
      areaMin: "90",
      bedroomsMin: 3,
      summary: "Busco apartamento de 3 alcobas en Usaquén hasta $700M.",
      privateExpediente: { requirementId: 8201, userId: 301, origenTipo: "web_portal", requesterPhone: "+573004445566" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(dem8201.status).toBe("approved");

    const demGrupo8202 = await submitDemandForCleanReview({
      requirementId: 8202,
      transactionType: "venta",
      propertyType: "house",
      city: "Bogotá",
      generalZone: "Cedritos",
      budgetMax: "950000000",
      summary: "Busco casa en Cedritos para cliente.",
      privateExpediente: { requirementId: 8202, userId: 301, origenTipo: "grupo", origenId: "1203630000001@g.us" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(demGrupo8202.status).toBe("blocked_contaminated");

    // === 1. PLAN RECOMENDADO ACTIVO: todos los canales públicos funcionan ===
    const enrollment = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 8101 });
    expect(enrollment.shareToken).toMatch(/^vcb_/);

    // Registrar una visita previa cuando el plan estaba activo para probar preservación de historial
    const prevVisit = await diffuser.bolsaPilot.requestClientVisit({
      enrollmentId: enrollment.enrollmentId,
      clientName: "Cliente Previo Ficticio",
      clientNeeds: "Apartamento Chapinero",
      preferredSchedules: "Jueves 3 PM",
      deferClientVerification: true,
      deferRequesterVerification: true,
    });
    expect(prevVisit.status).toBe("recibida_por_vecy");

    expect((await visitor.properties.list()).map((p: any) => p.id)).toEqual(expect.arrayContaining([8101, 8102, 8103]));
    expect((await visitor.properties.listCatalog()).items.map((p: any) => p.id)).toEqual(expect.arrayContaining([8101, 8102, 8103]));
    expect((await visitor.properties.getById({ id: 8101 })).id).toBe(8101);
    expect((await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id)).toContain(8201);
    expect((await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id)).not.toContain(8202);
    expect((await visitor.bolsaPilot.listCleanOffers()).map((o) => o.propertyId)).toEqual(expect.arrayContaining([8101, 8102, 8103]));
    expect((await visitor.bolsaPilot.listCleanDemands()).map((d) => d.requirementId)).toEqual([8201]);

    const sharedActive = await visitor.bolsaPilot.resolveShareLink({ token: enrollment.shareToken });
    expect(sharedActive.offer.propertyId).toBe(8101);

    const mediaActive = await fetch(`${baseUrl}${media8101.photoUrl}`);
    expect(mediaActive.status).toBe(200);
    const pdfActive = await fetch(`${baseUrl}/api/bolsa/ficha/${encodeURIComponent(rec8101.publicRef)}/pdf`);
    expect(pdfActive.status).toBe(200);

    const ogPropActive = await resolveOpenGraphMeta({ pathname: "/property/8101" });
    expect(ogPropActive.title).toContain("Apartamento Aliado Recomendado Chapinero");
    const ogBolsaActive = await resolveOpenGraphMeta({ pathname: enrollment.sharePath });
    expect(ogBolsaActive.title).toContain("Apartamento Aliado Recomendado Chapinero");

    const stealthActive = await visitor.leads.resolveStealthLink({ token: "stl_aliado_8101" });
    expect(stealthActive.property.id).toBe(8101);

    // === 2. VENCE EL PLAN RECOMENDADO ANTES DE LOS 15 DÍAS ===
    const pastDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    memState.userSubscriptions[0].status = "expired";
    memState.userSubscriptions[0].currentPeriodEnd = pastDate;
    memState.users[1].subscriptionStatus = "expired";
    invalidatePropertyGetByIdCache();

    // Desaparece de Ofertas, Demandas y Bolsa
    const ofertasAfterExpiry = (await visitor.properties.list()).map((p: any) => p.id);
    expect(ofertasAfterExpiry).not.toContain(8101);
    expect(ofertasAfterExpiry).toEqual(expect.arrayContaining([8102, 8103]));

    const catalogAfterExpiry = (await visitor.properties.listCatalog()).items.map((p: any) => p.id);
    expect(catalogAfterExpiry).not.toContain(8101);
    expect(catalogAfterExpiry).toEqual(expect.arrayContaining([8102, 8103]));

    const demandasAfterExpiry = (await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id);
    expect(demandasAfterExpiry).not.toContain(8201);
    expect(demandasAfterExpiry).not.toContain(8202);

    const bolsaOffersAfterExpiry = (await visitor.bolsaPilot.listCleanOffers()).map((o) => o.propertyId);
    expect(bolsaOffersAfterExpiry).not.toContain(8101);
    expect(bolsaOffersAfterExpiry).toEqual(expect.arrayContaining([8102, 8103]));

    expect(await visitor.bolsaPilot.listCleanDemands()).toHaveLength(0);

    // Queda inaccesible desde ficha directa, enlace compartido, fotos, PDF, OG, stealth link y nuevas visitas
    await expect(visitor.properties.getById({ id: 8101 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(visitor.bolsaPilot.resolveShareLink({ token: enrollment.shareToken })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      visitor.bolsaPilot.submitPublicInquiry({
        token: enrollment.shareToken,
        prospectName: "Visitante Tarde",
        prospectPhone: "3005556677",
        message: "Quisiera ver el apartamento.",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const mediaExpired = await fetch(`${baseUrl}${media8101.photoUrl}`);
    expect(mediaExpired.status).toBe(404);
    expect(mediaExpired.headers.get("cache-control")).toBe("no-store");

    const pdfExpired = await fetch(`${baseUrl}/api/bolsa/ficha/${encodeURIComponent(rec8101.publicRef)}/pdf`);
    expect(pdfExpired.status).toBe(404);
    expect(pdfExpired.headers.get("cache-control")).toBe("no-store");

    const ogPropExpired = await resolveOpenGraphMeta({ pathname: "/property/8101" });
    expect(ogPropExpired.title).toContain("Vecy Bienes Raíces");
    expect(ogPropExpired.title).not.toContain("Chapinero");
    const ogFichaExpired = await resolveOpenGraphMeta({ pathname: "/ficha/8101" });
    expect(ogFichaExpired.title).not.toContain("Chapinero");
    const ogBolsaExpired = await resolveOpenGraphMeta({ pathname: enrollment.sharePath });
    expect(ogBolsaExpired.title).not.toContain("Chapinero");

    await expect(visitor.leads.resolveStealthLink({ token: "stl_aliado_8101" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      visitor.leads.submitStealthLead({
        token: "stl_aliado_8101",
        name: "Lead Bloqueado",
        documentNumber: "10203040",
        email: "lead@ficticio.co",
        phone: "3005556677",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      diffuser.bolsaPilot.requestClientVisit({
        enrollmentId: enrollment.enrollmentId,
        clientName: "Cliente Bloqueado",
        clientNeeds: "Apartamento",
        preferredSchedules: "Viernes 10 AM",
        deferClientVerification: true,
        deferRequesterVerification: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(diffuser.agenda.getBolsaAgendaContext({ propertyId: 8101 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      diffuser.agenda.create({
        solicitante_nombre: "Agente Difusor Ficticio",
        bolsa_property_id: 8101,
        bolsa_enrollment_id: enrollment.enrollmentId,
        interesado_nombre: "Cliente Bloqueado Agenda",
        fecha_cita_texto: "Mañana",
        hora_cita: "10:00",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      visitor.agenda.create({
        servicio_solicitado: "Visitar inmueble",
        codigo_inmueble: rec8101.publicRef,
        solicitante_nombre: "Visitante Bloqueado",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      diffuser.bolsaPilot.submitDemandOfferProposal({
        requirementId: 8201,
        offeredPropertySummary: "Apartamento disponible en Usaquén",
        notes: "Propuesta tardía",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Excepciones VECY propia (8102) y grupo autorizado (8103) siguen activas y accesibles
    expect((await visitor.properties.getById({ id: 8102 })).id).toBe(8102);
    expect((await visitor.properties.getById({ id: 8103 })).id).toBe(8103);
    expect((await fetch(`${baseUrl}${media8102.photoUrl}`)).status).toBe(200);
    expect((await fetch(`${baseUrl}${media8103.photoUrl}`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/bolsa/ficha/VCY-OF-8103/pdf`)).status).toBe(200);

    // Administración y el historial del difusor siguen intactos
    const adminProp = await adminCaller.properties.getById({ id: 8101 });
    expect(adminProp.id).toBe(8101);
    const adminDesk = await adminCaller.bolsaPilot.adminListDesk();
    expect(adminDesk.offers.some((o) => o.propertyId === 8101)).toBe(true);
    expect(adminDesk.demands.some((d) => d.requirementId === 8201)).toBe(true);
    expect(adminDesk.demands.some((d) => d.requirementId === 8202)).toBe(true);
    expect(adminDesk.desk.visitRequests.some((v) => v.visitRequestId === prevVisit.visitRequestId)).toBe(true);

    const myParts = await diffuser.bolsaPilot.getMyParticipations();
    expect(myParts).toHaveLength(1);
    expect(myParts[0].visitRequests[0].visitRequestId).toBe(prevVisit.visitRequestId);

    // === 3. REINICIO SIMULADO DEL SERVIDOR CON PLAN VENCIDO ===
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    await reloadBolsaPilotStateFromPersistence(true);

    // Tras reiniciar con plan aún vencido, el historial reaparece en Admin pero la ficha sigue bloqueada en público
    const adminDeskAfterRestart = await adminCaller.bolsaPilot.adminListDesk();
    expect(adminDeskAfterRestart.desk.enrollments.some((e) => e.enrollmentId === enrollment.enrollmentId)).toBe(true);
    expect(adminDeskAfterRestart.desk.visitRequests.some((v) => v.visitRequestId === prevVisit.visitRequestId)).toBe(true);
    expect((await visitor.bolsaPilot.listCleanOffers()).map((o) => o.propertyId)).not.toContain(8101);
    await expect(visitor.bolsaPilot.resolveShareLink({ token: enrollment.shareToken })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await fetch(`${baseUrl}${media8101.photoUrl}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/bolsa/ficha/${encodeURIComponent(rec8101.publicRef)}/pdf`)).status).toBe(404);

    // === 4. RENOVACIÓN DEL PLAN RECOMENDADO DENTRO DE LOS 15 DÍAS ===
    const renewedEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    memState.userSubscriptions[0].status = "active";
    memState.userSubscriptions[0].currentPeriodEnd = renewedEnd;
    memState.users[1].subscriptionStatus = "active";
    invalidatePropertyGetByIdCache();

    expect((await visitor.properties.list()).map((p: any) => p.id)).toContain(8101);
    expect((await visitor.properties.getById({ id: 8101 })).id).toBe(8101);
    expect((await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id)).toContain(8201);
    expect((await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id)).not.toContain(8202);
    expect((await visitor.bolsaPilot.listCleanOffers()).map((o) => o.propertyId)).toContain(8101);
    expect((await visitor.bolsaPilot.listCleanDemands()).map((d) => d.requirementId)).toContain(8201);
    expect((await visitor.bolsaPilot.resolveShareLink({ token: enrollment.shareToken })).offer.propertyId).toBe(8101);
    expect((await fetch(`${baseUrl}${media8101.photoUrl}`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/bolsa/ficha/${encodeURIComponent(rec8101.publicRef)}/pdf`)).status).toBe(200);
    expect((await resolveOpenGraphMeta({ pathname: enrollment.sharePath })).title).toContain("Apartamento Aliado Recomendado Chapinero");
    expect((await diffuser.agenda.getBolsaAgendaContext({ propertyId: 8101 })).propertyId).toBe(8101);

    // === 5. RENOVACIÓN VIGENTE PERO DESPUÉS DE VENCER LOS 15 DÍAS ===
    const seventeenDaysAgo = new Date(Date.now() - 17 * 24 * 60 * 60 * 1000);
    memState.properties[0].fechaUltimaPublicacion = seventeenDaysAgo;
    memState.properties[0].updatedAt = seventeenDaysAgo;
    memState.properties[0].createdAt = seventeenDaysAgo;
    memState.requirements[0].fechaUltimaPublicacion = seventeenDaysAgo;
    memState.requirements[0].updatedAt = seventeenDaysAgo;
    memState.requirements[0].createdAt = seventeenDaysAgo;
    invalidatePropertyGetByIdCache();

    expect((await visitor.properties.list()).map((p: any) => p.id)).not.toContain(8101);
    await expect(visitor.properties.getById({ id: 8101 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await visitor.janIA.listActiveRequirements({})).map((r: any) => r.id)).not.toContain(8201);
    expect((await visitor.bolsaPilot.listCleanOffers()).map((o) => o.propertyId)).not.toContain(8101);
    expect(await visitor.bolsaPilot.listCleanDemands()).toHaveLength(0);
    await expect(visitor.bolsaPilot.resolveShareLink({ token: enrollment.shareToken })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await fetch(`${baseUrl}${media8101.photoUrl}`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/bolsa/ficha/${encodeURIComponent(rec8101.publicRef)}/pdf`)).status).toBe(404);
    expect((await resolveOpenGraphMeta({ pathname: enrollment.sharePath })).title).not.toContain("Chapinero");
  });
});
