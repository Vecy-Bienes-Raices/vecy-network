import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vecy_bolsa_pilot_test_"));

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  propertyImages: [] as any[],
  requirements: [] as any[],
  propertyMatches: [] as any[],
  referralLinks: [] as any[],
  usageQuotas: [] as any[],
  clientLedger: [] as any[],
  leads: [] as any[],
  pendingSessions: [] as any[],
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

function resolveTblName(tbl: any): string {
  try {
    return tbl ? getTableName(tbl) : "";
  } catch {
    return tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
  }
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
      if (tableName === "propertyImages") rows = [...memState.propertyImages];
      if (tableName === "requirements") rows = [...memState.requirements];
      if (tableName === "propertyMatches") rows = [...memState.propertyMatches];
      if (tableName === "referralLinks") rows = [...memState.referralLinks];
      if (tableName === "usage_quotas" || tableName === "usageQuotas") rows = [...memState.usageQuotas];
      if (tableName === "clientLedger") rows = [...memState.clientLedger];
      if (tableName === "leads") rows = [...memState.leads];
      if (tableName === "pendingSessions") rows = [...memState.pendingSessions];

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
        tableName = resolveTblName(tbl);
        return chain;
      },
      where(expr: any) {
        eqs = extractEq(expr);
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
        const inserted = list.map((item, idx) => ({ id: Date.now() + idx, ...item }));
        if (tableName === "clientLedger") memState.clientLedger.push(...inserted);
        if (tableName === "leads") memState.leads.push(...inserted);
        if (tableName === "pendingSessions") {
          for (const rec of inserted) {
            const existingIdx = memState.pendingSessions.findIndex((p) => p.jid === rec.jid);
            if (existingIdx >= 0) memState.pendingSessions[existingIdx] = rec;
            else memState.pendingSessions.push(rec);
          }
        }
        return {
          returning: () => Promise.resolve(inserted),
          onConflictDoUpdate: () => Promise.resolve(inserted),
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
          where() {
            void tableName;
            void vals;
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
import { lookupUserMatchesAndFormatReply } from "../_core/jania/dmListingAndMatchService";

// JPEG real 64x64 con tag EXIF embebido "EXIF_PROPIETARIO_SECRETO" para comprobar stripping real con Pillow
const SAMPLE_JPEG_WITH_EXIF_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA8RXhpZgAATU0AKgAAAAgAAQEOAAIAAAAZAAAAGgAAAABFWElGX1BST1BJRVRBUklPX1NFQ1JFVE8AAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAEAAQAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOhooor4w9kKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//9k=";

const fakeReqRes = { req: {} as any, res: {} as any };

function makeCaller(
  user: {
    id: number;
    role: "user" | "agent" | "admin";
    name: string;
    email: string;
  } | null,
) {
  if (!user) return appRouter.createCaller({ ...fakeReqRes, user: null });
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

async function withControlledHttpServer(fn: (baseUrl: string) => Promise<void>) {
  const app = express();
  registerBolsaMediaAndPdfRoutes(app);
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
  });
  try {
    const addr = server.address() as any;
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Piloto Bolsa Colaborativa — 5 casos ficticios obligatorios ($0 COP)", () => {
  const persistFile = path.join(tmpRoot, "pilot_restart_state.json");
  const vaultDir = path.join(tmpRoot, "clean_vault");

  beforeEach(() => {
    process.env.VECY_CLEAN_MEDIA_DIR = vaultDir;
    process.env.VECY_PILOT_PERSIST_FILE = persistFile;
    if (fs.existsSync(persistFile)) fs.unlinkSync(persistFile);

    resetCleanMediaVaultForTests();
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    invalidatePropertyGetByIdCache();

    const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    memState.users = [
      {
        id: 1,
        name: "Jani Alves",
        email: "jani@ficticio.co",
        phone: "573166569719",
        role: "admin",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 201,
        name: "Agente Recomendado",
        email: "rec@ficticio.co",
        phone: "573001110201",
        role: "agent",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 202,
        name: "Difusor Gratis Uno",
        email: "difusor1@ficticio.co",
        phone: "573001110202",
        role: "agent",
        planCode: "free",
        subscriptionStatus: "inactive",
      },
      {
        id: 203,
        name: "Difusor Gratis Dos",
        email: "difusor2@ficticio.co",
        phone: "573001110203",
        role: "agent",
        planCode: "free",
        subscriptionStatus: "inactive",
      },
    ];
    memState.userSubscriptions = [
      { id: 1, userId: 201, planCode: "inmobiliaria_growth", status: "active", currentPeriodEnd: futureDate },
    ];
    memState.properties = [
      {
        id: 7101,
        agentId: 201,
        name: "Apartamento Limpio Cedritos 3 Alcobas",
        description: "Luminoso apartamento con balcón y parqueadero cubierto.",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Cedritos",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Cedritos",
        price: "500000000",
        areaTotal: "92",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        stratum: 4,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: "public_and_agent",
        origenTipo: "web_portal_user",
        images: [],
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
      {
        id: 7102,
        agentId: 201,
        name: "Apartamento Con QR y Marca de Agua — Wasi",
        description: "Contactar al agente Carlos al 3109998877 o https://wa.me/573109998877",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Chicó",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Chicó",
        price: "650000000",
        areaTotal: "98",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        stratum: 5,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: "public_and_agent",
        origenTipo: "web_portal_user",
        images: ["https://cdn.externo.co/foto-con-watermark.jpg"],
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
    ];
    memState.propertyImages = [];
    memState.requirements = [
      {
        id: 7201,
        userId: 201,
        name: "Busco Apartamento 3 alcobas en Cedritos",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Cedritos",
        presupuestoMax: "550000000",
        areaMin: "85",
        habitacionesMin: 3,
        banosMin: 2,
        parqueaderosMin: 1,
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_portal_user",
        idUsuarioWhatsapp: "573001110201",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
      {
        id: 7202,
        userId: 201,
        name: "Busco apartamento con teléfono personal 3128887766",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Usaquén",
        presupuestoMax: "600000000",
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_portal_user",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
      {
        id: 7203,
        userId: 201,
        name: "Busco apartamento limpio captado en Grupo 1",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos",
        presupuestoMax: "520000000",
        status: "active",
        publishToReqStore: true,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
        idUsuarioWhatsapp: "573001110201@s.whatsapp.net",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
    ];
    memState.propertyMatches = [
      {
        id: 7301,
        propertyId: 7101,
        requirementId: 7203,
        matchScore: "92.00",
        status: "pending",
        createdAt: new Date(),
      },
    ];
    memState.referralLinks = [
      { id: 1, propertyId: 7101, agentId: 202, token: "vcy_legacy_7101", clicks: 0 },
      { id: 2, propertyId: 7102, agentId: 201, token: "vcy_legacy_7102", clicks: 0 },
    ];
  });

  afterAll(() => {
    delete process.env.VECY_CLEAN_MEDIA_DIR;
    delete process.env.VECY_PILOT_PERSIST_FILE;
    if (fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("rechaza una imagen ilegible sin registrar el original ni su miniatura", async () => {
    await expect(stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from("imagen ficticia ilegible"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    })).rejects.toThrow("No fue posible limpiar la foto");
    expect(fs.readdirSync(vaultDir)).toEqual([]);
  });

  it("Caso 1: Oferta limpia aprobada (sin EXIF + PDF VECY) aparece y admite difusión; oferta con watermark/QR/enlace queda bloqueada en tienda, PDF, OG y enlaces antiguos", async () => {
    const savedMedia = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(SAMPLE_JPEG_WITH_EXIF_B64, "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });
    expect(savedMedia.exifStripped).toBe(true);
    expect(savedMedia.photoUrl).toMatch(/^\/api\/bolsa\/media\/vcm_[a-f0-9]{16}$/);

    const cleanRec = await submitOfferForCleanReview({
      propertyId: 7101,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Limpio Cedritos 3 Alcobas",
      description: "Luminoso apartamento con balcón y parqueadero cubierto.",
      price: "500000000",
      areaTotal: "92",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      stratum: 4,
      features: ["Balcón", "Parqueadero cubierto"],
      inspectionInput: {
        title: "Apartamento Limpio Cedritos 3 Alcobas",
        description: "Luminoso apartamento con balcón y parqueadero cubierto.",
        photos: [{ url: savedMedia.photoUrl, mediaId: savedMedia.mediaId }],
      },
      approvedMedia: [savedMedia],
      privateExpediente: {
        propertyId: 7101,
        ownerName: "Roberto Propietario",
        ownerPhone: "573109990001",
        capturingAgentId: 201,
        capturingAgentName: "Agente Recomendado",
        exactAddress: "Calle 140 # 12-30 Apto 402",
        origenTipo: "web_portal_user",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(cleanRec.status).toBe("approved");

    const dirtyRec = await submitOfferForCleanReview({
      propertyId: 7102,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Chicó",
      title: "Apartamento Con QR y Marca de Agua — Wasi",
      description: "Contactar al agente Carlos al 3109998877 o https://wa.me/573109998877",
      price: "650000000",
      inspectionInput: {
        title: "Apartamento Con QR y Marca de Agua — Wasi",
        description: "Contactar al agente Carlos al 3109998877 o https://wa.me/573109998877",
        hasWatermark: true,
        hasQrCode: true,
        externalUrl: "https://wasi.co/inmueble-externo",
        knownAgentNames: ["Carlos"],
      },
      privateExpediente: {
        propertyId: 7102,
        capturingAgentId: 201,
        capturingAgentName: "Carlos",
        origenTipo: "web_portal_user",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(dirtyRec.status).toBe("blocked_contaminated");
    expect(dirtyRec.bolsaEnabled).toBe(false);
    expect(dirtyRec.findings.length).toBeGreaterThanOrEqual(4);

    const visitor = makeCaller(null);
    const diffuserFree = makeCaller({
      id: 202,
      role: "agent",
      name: "Difusor Gratis Uno",
      email: "difusor1@ficticio.co",
    });

    // Tienda pública y Bolsa muestran solo 7101 (y nunca exponen expediente privado)
    const publicOffers = await visitor.properties.list({ limit: 50 });
    expect(publicOffers.map((p: any) => p.id)).toEqual([7101]);

    const bolsaOffers = await visitor.bolsaPilot.listCleanOffers();
    expect(bolsaOffers).toHaveLength(1);
    expect(bolsaOffers[0].publicRef).toBe("VCY-OF-7101");
    expect(bolsaOffers[0].contactChannel).toContain("316 656 9719");
    expect("privateExpediente" in bolsaOffers[0]).toBe(false);
    expect("agentId" in bolsaOffers[0]).toBe(false);

    // 7102 queda bloqueada en /ficha/:id, OG y enlaces antiguos (/p/:token, affiliates.resolveToken)
    await expectTrpcCode(visitor.properties.getById({ id: 7102 }), "NOT_FOUND");
    await expectTrpcCode(visitor.leads.resolveStealthLink({ token: "vcy_legacy_7102" }), "NOT_FOUND");
    expect(await visitor.affiliates.resolveToken({ token: "vcy_legacy_7102" })).toBeNull();

    const ogDirty = await resolveOpenGraphMeta({ pathname: "/property/7102", origin: "https://vecygroup.com" });
    expect(ogDirty.title).toBe("Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia");

    // 7101 funciona con enlaces antiguos SIN filtrar email/teléfono del difusor
    const legacyRes = await visitor.affiliates.resolveToken({ token: "vcy_legacy_7101" });
    expect(legacyRes).not.toBeNull();
    expect("email" in (legacyRes?.agent || {})).toBe(false);
    expect("phone" in (legacyRes?.agent || {})).toBe(false);

    // PDF y medios HTTP servidos por VECY: 7101 responde 200 PDF/JPEG; 7102 responde 404
    await withControlledHttpServer(async (baseUrl) => {
      const pdfOk = await fetch(`${baseUrl}${cleanRec.pdfUrl}`);
      expect(pdfOk.status).toBe(200);
      expect(pdfOk.headers.get("content-type")).toContain("application/pdf");

      const pdfBlocked = await fetch(`${baseUrl}/api/bolsa/ficha/VCY-OF-7102/pdf`);
      expect(pdfBlocked.status).toBe(404);

      const imgOk = await fetch(`${baseUrl}${savedMedia.photoUrl}`);
      expect(imgOk.status).toBe(200);
      const imgBytes = Buffer.from(await imgOk.arrayBuffer());
      expect(imgBytes.toString("latin1")).not.toContain("EXIF_PROPIETARIO_SECRETO");
      const thumbOk = await fetch(`${baseUrl}${savedMedia.thumbUrl}`);
      expect(thumbOk.status).toBe(200);
    });

    // Difusor en plan gratis puede inscribirse en 7101, pero no en 7102
    const enrolled = await diffuserFree.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    expect(enrolled.status).toBe("active");
    await expectTrpcCode(diffuserFree.bolsaPilot.enrollAsDiffuser({ propertyId: 7102 }), "BAD_REQUEST");
  });

  it("Caso 2: Demanda limpia aparece en público; demanda con datos personales queda en revisión; demanda de grupo queda solo en Administración; propuestas y JanIA #M... intactos", async () => {
    const cleanDem = await submitDemandForCleanReview({
      requirementId: 7201,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      budgetMax: "550000000",
      areaMin: "85",
      bedroomsMin: 3,
      summary: "Busco apartamento de 3 alcobas en venta en Cedritos, Bogotá.",
      features: ["3 alcobas", "2 baños", "1 garaje"],
      privateExpediente: {
        requirementId: 7201,
        userId: 201,
        requesterName: "Sofía Compradora",
        requesterPhone: "573001110201",
        origenTipo: "web_portal_user",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(cleanDem.status).toBe("approved");

    const dirtyDem = await submitDemandForCleanReview({
      requirementId: 7202,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Usaquén",
      budgetMax: "600000000",
      summary: "Busco apartamento en Usaquén, contactar a María al 3128887766 o maria@correo.co",
      knownPersonNames: ["María"],
      privateExpediente: {
        requirementId: 7202,
        userId: 201,
        requesterName: "María",
        requesterPhone: "3128887766",
        origenTipo: "web_portal_user",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(dirtyDem.status).toBe("blocked_contaminated");

    const groupDem = await submitDemandForCleanReview({
      requirementId: 7203,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      budgetMax: "520000000",
      summary: "Busco apartamento limpio en Cedritos con 3 alcobas.",
      privateExpediente: {
        requirementId: 7203,
        userId: 201,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });
    expect(groupDem.status).toBe("blocked_contaminated");

    const visitor = makeCaller(null);
    const adminCaller = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const diffuserCaller = makeCaller({
      id: 202,
      role: "agent",
      name: "Difusor Gratis Uno",
      email: "difusor1@ficticio.co",
    });

    // Solo la demanda limpia (7201) sale en público
    const pubDemands = await visitor.bolsaPilot.listCleanDemands();
    expect(pubDemands.map((d) => d.requirementId)).toEqual([7201]);
    const marketReqs = await visitor.janIA.listActiveRequirements({ limit: 50 });
    expect(marketReqs.map((r: any) => r.id)).toEqual([7201]);

    // Administración sí ve todas en la mesa privada
    const adminDesk = await adminCaller.bolsaPilot.adminListDesk();
    expect(adminDesk.demands.map((d) => d.requirementId).sort()).toEqual([7201, 7202, 7203]);

    // Botón «Tengo un inmueble para esta demanda» registra propuesta privada para VECY
    const proposalRes = await diffuserCaller.bolsaPilot.submitDemandOfferProposal({
      requirementId: 7201,
      offeredPropertyId: 7101,
      offeredPropertySummary: "Apartamento 3 alcobas en Cedritos disponible",
      notes: "Propuesta de prueba",
    });
    expect(proposalRes.status).toBe("recibida_mesa_privada");
    expect(proposalRes.officialContact).toContain("316 656 9719");

    // Requerimiento presentado por un difusor para su cliente entra como solicitud privada de intermediación
    const clientReq = await diffuserCaller.bolsaPilot.submitClientDemandIntermediation({
      clientSummary: "Cliente inversionista busca apartamento en Cedritos 3 alcobas",
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      budgetMaxCop: 530_000_000,
      notes: "Cliente directo del difusor",
    });
    expect(clientReq.mode).toBe("solicitud_privada_intermediacion");
    expect(clientReq.status).toBe("en_mesa_coincidencias");

    // JanIA conserva el recorrido de solo códigos #M... y teléfono oficial VECY sobre cruces en mesa privada
    const janiaReply = await lookupUserMatchesAndFormatReply({
      userId: "573001110201@s.whatsapp.net",
      userText: "¿Tengo algún match?",
      displayName: "Sofía",
    });
    expect(janiaReply.reply).toContain("*#M7301*");
    expect(janiaReply.reply).toContain("316 656 9719");
  });

  it("Caso 3: Difusor presenta cliente y pide visita ('Recibida por VECY'); solo Administración confirma la cita y reserva contraparte", async () => {
    const savedMedia = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(SAMPLE_JPEG_WITH_EXIF_B64, "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });

    await submitOfferForCleanReview({
      propertyId: 7101,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Limpio Cedritos",
      description: "Excelente iluminación natural.",
      price: "500000000",
      approvedMedia: [savedMedia],
      inspectionInput: {
        title: "Apartamento Limpio Cedritos",
        description: "Excelente iluminación natural.",
        photos: [{ url: savedMedia.photoUrl, mediaId: savedMedia.mediaId }],
      },
      privateExpediente: { propertyId: 7101, capturingAgentId: 201, origenTipo: "web_portal_user" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Difusor Gratis Uno",
      email: "difusor1@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const enr = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    const visitReq = await diffuser.bolsaPilot.requestClientVisit({
      enrollmentId: enr.enrollmentId,
      clientName: "Camila Prospecto",
      clientPhone: "3157778899",
      clientNeeds: "Apartamento 3 alcobas en Cedritos con balcón",
      preferredSchedules: "Jueves 4:00 PM o Sábado 10:00 AM",
      requesterDocType: "Cédula de ciudadanía",
      requesterDocNumber: "1020304050",
      clientDocType: "Cédula de ciudadanía",
      clientDocNumber: "1030405060",
    });
    expect(visitReq.status).toBe("recibida_por_vecy");

    // El difusor NO puede confirmar la cita ni acceder al escritorio de administración
    await expectTrpcCode(
      diffuser.bolsaPilot.adminConfirmVisit({
        visitRequestId: visitReq.visitRequestId,
        confirmedSchedule: "Jueves 4:00 PM",
      }),
      "FORBIDDEN",
    );
    await expectTrpcCode(diffuser.bolsaPilot.adminListDesk(), "FORBIDDEN");

    // Administración confirma la cita con datos de contraparte reservados solo para Admin
    await admin.bolsaPilot.completeVisitDocumentVerification({
      visitRequestId: visitReq.visitRequestId, confirmReview: true,
    });
    const confirmed = await admin.bolsaPilot.adminConfirmVisit({
      visitRequestId: visitReq.visitRequestId,
      confirmedSchedule: "Jueves 4:00 PM confirmado",
      adminPublicNote: "Cita aprobada y coordinada por Eduardo Rivera",
      adminInternalCounterparty: "Propietario Roberto 3109990001",
      adminInternalMatchCode: "#M7301",
      adminInternalAddress: "Calle 140 # 12-30 Apto 402",
    });
    expect(confirmed.status).toBe("confirmada_por_vecy");

    await admin.bolsaPilot.adminMarkVisitCompleted({
      visitRequestId: visitReq.visitRequestId,
      completionNotes: "Visita realizada con éxito",
    });

    // El difusor ve sus aportes separados y el estado final, SIN datos de contraparte ni match interno
    const myParts = await diffuser.bolsaPilot.getMyParticipations();
    expect(myParts).toHaveLength(1);
    expect(myParts[0].metrics.clientesPresentados).toBe(1);
    expect(myParts[0].metrics.visitasRealizadas).toBe(1);
    expect(myParts[0].visitRequests[0].status).toBe("visita_realizada");
    const serialized = JSON.stringify(myParts);
    expect(serialized).not.toContain("3109990001");
    expect(serialized).not.toContain("Calle 140");
    expect(serialized).not.toContain("#M7301");
  });

  it("Caso 4: Un enlace retirado deja de mostrar la ficha, bloquea consultas, OG, /p/:token, medios, miniaturas y PDF", async () => {
    memState.properties = [memState.properties[0]];
    const media = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(SAMPLE_JPEG_WITH_EXIF_B64, "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });

    const cleanRec = await submitOfferForCleanReview({
      propertyId: 7101,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Limpio Cedritos",
      description: "Vista exterior con balcón.",
      price: "500000000",
      inspectionInput: {
        title: "Apartamento Limpio Cedritos",
        description: "Vista exterior con balcón.",
        photos: [{ url: media.photoUrl, mediaId: media.mediaId }],
      },
      approvedMedia: [media],
      privateExpediente: { propertyId: 7101, capturingAgentId: 201, origenTipo: "web_portal_user" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Difusor Gratis Uno",
      email: "difusor1@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const visitor = makeCaller(null);

    const enr = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    const beforeVisit = await visitor.bolsaPilot.resolveShareLink({ token: enr.shareToken });
    expect(beforeVisit.offer.publicRef).toBe("VCY-OF-7101");

    // Retirar la ficha desde Administración
    await admin.bolsaPilot.revokeCleanOffer({
      propertyId: 7101,
      reason: "Inmueble reservado / retirado de circulación",
    });

    // Enlace compartido, consultas, tiendas, enlace antiguo y OG quedan bloqueados inmediatamente
    await expectTrpcCode(visitor.bolsaPilot.resolveShareLink({ token: enr.shareToken }), "NOT_FOUND");
    await expectTrpcCode(
      visitor.bolsaPilot.submitPublicInquiry({
        token: enr.shareToken,
        prospectName: "Pedro",
        prospectPhone: "3120001122",
        message: "Quiero ver el inmueble",
      }),
      "BAD_REQUEST",
    );
    expect(await visitor.properties.list({ limit: 50 })).toHaveLength(0);
    expect(await visitor.bolsaPilot.listCleanOffers()).toHaveLength(0);
    await expectTrpcCode(visitor.leads.resolveStealthLink({ token: "vcy_legacy_7101" }), "NOT_FOUND");
    expect(await visitor.affiliates.resolveToken({ token: "vcy_legacy_7101" })).toBeNull();
    const ogAfter = await resolveOpenGraphMeta({ pathname: "/property/7101", origin: "https://vecygroup.com" });
    expect(ogAfter.title).toBe("Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia");

    // HTTP de imagen completa, miniatura y PDF responden 404 con Cache-Control: no-store
    await withControlledHttpServer(async (baseUrl) => {
      const rImg = await fetch(`${baseUrl}${media.photoUrl}`);
      expect(rImg.status).toBe(404);
      expect(rImg.headers.get("cache-control")).toContain("no-store");

      const rThumb = await fetch(`${baseUrl}${media.thumbUrl}`);
      expect(rThumb.status).toBe(404);

      const rPdf = await fetch(`${baseUrl}${cleanRec.pdfUrl}`);
      expect(rPdf.status).toBe(404);
    });
  });

  it("Caso 5: Dos difusores promueven el mismo inmueble, consulta duplicada se acredita una sola vez y la simulación del 10 % sobrevive al reinicio persistente", async () => {
    const savedMedia = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(SAMPLE_JPEG_WITH_EXIF_B64, "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });

    await submitOfferForCleanReview({
      propertyId: 7101,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Limpio Cedritos",
      description: "Venta directa VECY.",
      price: "500000000",
      approvedMedia: [savedMedia],
      inspectionInput: {
        title: "Apartamento Limpio Cedritos",
        description: "Venta directa VECY.",
        photos: [{ url: savedMedia.photoUrl, mediaId: savedMedia.mediaId }],
      },
      privateExpediente: { propertyId: 7101, capturingAgentId: 201, origenTipo: "web_portal_user" },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const dif1 = makeCaller({ id: 202, role: "agent", name: "Difusor 1", email: "d1@ficticio.co" });
    const dif2 = makeCaller({ id: 203, role: "agent", name: "Difusor 2", email: "d2@ficticio.co" });
    const visitor = makeCaller(null);
    const admin = makeCaller({ id: 1, role: "admin", name: "Eduardo Rivera", email: "ed@ficticio.co" });

    // Ambos difusores se inscriben en el mismo inmueble
    const enr1 = await dif1.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    const enr2 = await dif2.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    expect(enr1.shareToken).not.toBe(enr2.shareToken);

    // Visitas comprobadas de difusión
    await visitor.bolsaPilot.resolveShareLink({ token: enr1.shareToken, visitorKey: "v-1" });
    await visitor.bolsaPilot.resolveShareLink({ token: enr2.shareToken, visitorKey: "v-2" });

    // La misma persona (3145550000) llega primero por Difusor 1 y luego también por Difusor 2 y por llamada
    const firstInq = await visitor.bolsaPilot.submitPublicInquiry({
      token: enr1.shareToken,
      prospectName: "Carlos Prospecto",
      prospectPhone: "3145550000",
      message: "Me interesa",
    });
    expect(firstInq.isDuplicateProspect).toBe(false);

    const dupInqLink2 = await visitor.bolsaPilot.submitPublicInquiry({
      token: enr2.shareToken,
      prospectName: "Carlos Prospecto",
      prospectPhone: "+57 314 555 0000",
      message: "Pregunto de nuevo por otro enlace",
    });
    expect(dupInqLink2.isDuplicateProspect).toBe(true);

    const dupCall = await admin.bolsaPilot.adminRegisterCallInquiry({
      propertyId: 7101,
      prospectName: "Carlos Prospecto",
      prospectPhone: "3145550000",
      message: "Llamó al +57 316 656 9719",
      optionalShareToken: enr2.shareToken,
    });
    expect(dupCall.isDuplicateProspect).toBe(true);
    expect(dupCall.attributionStatus).toBe("pending_admin_review");

    // La consulta duplicada se acredita una sola vez (solo Difusor 1 suma consulta acreditada)
    const p1Before = await dif1.bolsaPilot.getMyParticipations();
    const p2Before = await dif2.bolsaPilot.getMyParticipations();
    expect(p1Before[0].metrics.consultasAcreditadas).toBe(1);
    expect(p2Before[0].metrics.consultasAcreditadas).toBe(0);

    // Simulación del 10 % de $15.000.000 = $1.500.000 COP sin pagos automáticos
    const sim = await admin.bolsaPilot.adminSimulateSettlement({
      propertyId: 7101,
      totalCommissionCollectedCop: 15_000_000,
    });
    expect(sim.bolsaPoolTenPercentCop).toBe(1_500_000);
    expect(sim.simulationOnly).toBe(true);
    expect(sim.autoPayoutEnabled).toBe(false);

    // Simular reinicio completo limpiando RAM y recargando desde persistencia
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    await reloadBolsaPilotStateFromPersistence();

    const deskAfterRestart = await admin.bolsaPilot.adminListDesk();
    expect(deskAfterRestart.desk.simulations).toHaveLength(1);
    expect(deskAfterRestart.desk.simulations[0].simulationId).toBe(sim.simulationId);
    expect(deskAfterRestart.desk.simulations[0].bolsaPoolTenPercentCop).toBe(1_500_000);
    expect(deskAfterRestart.desk.inquiries).toHaveLength(3);

    const snapshot = JSON.parse(fs.readFileSync(persistFile, "utf8"));
    memState.pendingSessions = [
      { jid: "bolsa_pilot:state_v1", sessionData: snapshot.bolsaPilot },
      { jid: "bolsa_pilot:clean_listings_v1", sessionData: snapshot.cleanListings },
    ];
    fs.writeFileSync(persistFile, JSON.stringify({ bolsaPilot: {}, cleanListings: {} }));
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    await reloadBolsaPilotStateFromPersistence(true);

    const deskFromDatabase = await admin.bolsaPilot.adminListDesk();
    expect(deskFromDatabase.offers.some((offer) => offer.propertyId === 7101)).toBe(true);
    expect(deskFromDatabase.desk.inquiries).toHaveLength(3);
    expect(deskFromDatabase.desk.simulations[0].simulationId).toBe(sim.simulationId);
    const persistedParticipation = await dif1.bolsaPilot.getMyParticipations();
    expect(persistedParticipation[0].shareToken).toBe(enr1.shareToken);

    vi.spyOn(mockDb, "select").mockImplementationOnce(() => {
      throw new Error("PostgreSQL simulado no disponible");
    });
    await expect(reloadBolsaPilotStateFromPersistence(true)).rejects.toThrow("PostgreSQL simulado no disponible");
    const deskAfterFailedRead = await admin.bolsaPilot.adminListDesk();
    expect(deskAfterFailedRead.desk.inquiries).toHaveLength(3);
  });
});
