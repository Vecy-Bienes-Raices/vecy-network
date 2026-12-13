import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vecy_group_link_demands_test_"));

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  propertyImages: [] as any[],
  requirements: [] as any[],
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
    return getTableName(tbl);
  } catch {
    return "";
  }
}

function buildSelectBuilder(tblName: string, cols: any) {
  let activeWhere: any = null;
  let activeLimit: number | null = null;
  const resolveList = (): any[] => {
    let list: any[] = [];
    if (tblName === "users") list = memState.users;
    else if (tblName === "user_subscriptions") list = memState.userSubscriptions;
    else if (tblName === "properties") list = memState.properties;
    else if (tblName === "property_images") list = memState.propertyImages;
    else if (tblName === "requirements") list = memState.requirements;
    else if (tblName === "pending_sessions") list = memState.pendingSessions;

    if (activeWhere) {
      const eqs = extractEq(activeWhere);
      if (eqs.length > 0) {
        list = list.filter((r) =>
          eqs.every(({ col, val }) => {
            const camel = snakeToCamel(col);
            return (col in r ? r[col] : r[camel]) === val;
          }),
        );
      }
    }
    if (activeLimit !== null) list = list.slice(0, activeLimit);

    if (cols && typeof cols === "object" && Object.keys(cols).length > 0) {
      return list.map((row) => {
        const projected: Record<string, any> = {};
        for (const [k, fieldObj] of Object.entries<any>(cols)) {
          const colName = fieldObj?.name;
          projected[k] = k in row ? row[k] : colName && colName in row ? row[colName] : null;
        }
        return projected;
      });
    }
    return list;
  };

  const chain: any = {
    from(tbl: any) {
      tblName = resolveTblName(tbl);
      return chain;
    },
    where(cond: any) {
      activeWhere = cond;
      return chain;
    },
    orderBy() {
      return chain;
    },
    groupBy() {
      return chain;
    },
    limit(n: number) {
      activeLimit = n;
      return chain;
    },
    then(resolve: (val: any) => void, reject?: (err: any) => void) {
      try {
        resolve(resolveList());
      } catch (e) {
        reject?.(e);
      }
    },
  };
  return chain;
}

const mockDb = vi.hoisted(() => ({
  select(cols?: any) {
    return buildSelectBuilder("", cols);
  },
  insert(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      values(vals: any) {
        const row = { ...vals };
        if (tblName === "pending_sessions") {
          memState.pendingSessions.push(row);
        }
        return {
          onConflictDoUpdate() {
            return Promise.resolve([row]);
          },
          returning: async () => [row],
          then: (resolve: any) => Promise.resolve([row]).then(resolve),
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
import {
  invalidatePropertiesListCache,
  invalidatePropertyGetByIdCache,
} from "../routers/properties";
import {
  approveCleanOfferVersion,
  reloadCleanListingsFromPersistence,
  resetCleanListingPilotStateForTests,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import {
  generateCleanOfferPdfBuffer,
  resetCleanMediaVaultForTests,
  stripImageMetadataAndSaveApprovedCopy,
} from "../_core/cleanMediaVaultService";
import {
  prepareAuthorizedOfferDraft,
  resetDraftImportCounterForTests,
} from "../_core/authorizedDraftImportService";
import { resetBolsaPilotServiceForTests } from "../_core/bolsaPilotService";
import { extractTextSnippetsFromPdfBuffer } from "../_core/ctlTitleStudyService";
import { injectOpenGraphMeta, resolveOpenGraphMeta } from "../_core/ogMetaService";
import { extractPropertyFromHtml } from "../_core/urlImportService";

function makeCaller(user: { id: number; role: string; name: string; email: string } | null) {
  return appRouter.createCaller({
    req: {} as any,
    res: {} as any,
    user: user as any,
  });
}

async function expectTrpcCode(promise: Promise<unknown>, code: TRPCError["code"]) {
  try {
    await promise;
    throw new Error(`Se esperaba TRPCError ${code}, pero la llamada tuvo éxito`);
  } catch (err: any) {
    expect(err?.code).toBe(code);
  }
}

function makeExifDirtyJpegBuffer(colorRgb: [number, number, number] = [212, 175, 55]): Buffer {
  const out = path.join(tmpRoot, `dirty_${Date.now()}_${Math.random()}.jpg`);
  execFileSync("python3", [
    "-c",
    [
      "import sys",
      "from PIL import Image",
      "r, g, b = int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])",
      "im = Image.new('RGB', (400, 300), (r, g, b))",
      "exif = im.getexif()",
      "exif[270] = 'AutorGrupo Camargo Tel 3158889900 https://portal-externo.test/inm/55'",
      "im.save(sys.argv[1], format='JPEG', quality=88, exif=exif)",
    ].join("\n"),
    out,
    String(colorRgb[0]),
    String(colorRgb[1]),
    String(colorRgb[2]),
  ]);
  const buf = fs.readFileSync(out);
  fs.unlinkSync(out);
  return buf;
}

describe("Ofertas limpias por enlace de grupo y Demandas públicas sin anunciante (v34.68)", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.VECY_CLEAN_MEDIA_DIR = path.join(tmpRoot, "vault");
    memState.users = [
      { id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co", planCode: "inmobiliaria_growth", subscriptionStatus: "active" },
      { id: 201, role: "agent", name: "Mateo Agente Grupo", email: "mateo@ficticio.co", planCode: "free", subscriptionStatus: "inactive" },
      { id: 202, role: "user", name: "Andrea Anunciante Privada", email: "andrea@ficticio.co", planCode: "free", subscriptionStatus: "inactive" },
    ];
    memState.userSubscriptions = [];
    memState.properties = [];
    memState.propertyImages = [];
    memState.requirements = [];
    memState.pendingSessions = [];
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    resetCleanMediaVaultForTests();
    resetDraftImportCounterForTests();
    invalidatePropertiesListCache();
    invalidatePropertyGetByIdCache();
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("Ofertas y Demandas aplican los mismos 15 días incluso con fichas limpias aprobadas", async () => {
    const now = new Date("2026-12-12T16:00:00.000Z");
    const boundary = new Date("2026-11-27T16:00:00.000Z");
    const expired = new Date(boundary.getTime() - 1);
    const vecyOrigin = { origenTipo: "web_admin_unified" };

    const approveSnapshots = async (propertyId: number, requirementId: number) => {
      const media = {
        mediaId: "vcm_0123456789abcdef",
        photoUrl: "/api/bolsa/media/vcm_0123456789abcdef",
        thumbUrl: "/api/bolsa/media/vcm_0123456789abcdef?variant=thumb",
        exifStripped: true,
        mimeType: "image/jpeg",
        bytes: 0,
      };
      const property = await submitOfferForCleanReview({
        propertyId, propertyType: "house", transactionType: "venta", city: "Chía", generalZone: "Zona rural",
        title: "Casa ficticia con jardín", description: "Casa rural de tres habitaciones.",
        inspectionInput: { title: "Casa ficticia con jardín", photos: [media.photoUrl] },
        approvedMedia: [media], autoApproveIfCleanByAdmin: "Administración de prueba",
        privateExpediente: { propertyId, capturingAgentId: 1, ...vecyOrigin },
      });
      const demand = await submitDemandForCleanReview({
        requirementId, propertyType: "house", transactionType: "venta", city: "Chía", generalZone: "Zona rural",
        summary: "Casa con jardín", budgetMax: "500000000", autoApproveIfCleanByAdmin: "Administración de prueba",
        privateExpediente: { requirementId, userId: 1, ...vecyOrigin },
      });
      expect([property.status, demand.status]).toEqual(["approved", "approved"]);
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(expired);
      await approveSnapshots(9305, 9405);

      vi.setSystemTime(now);
      const publicationDates = [now, boundary, expired, now];
      publicationDates.forEach((published, index) => {
        const dates = { fechaUltimaPublicacion: published, updatedAt: now, createdAt: expired };
        memState.properties.push({
          id: 9301 + index, agentId: 1, name: "Casa ficticia", propertyType: "house", city: "Chía",
          available: true, republishToVecyStore: true, visibilityScope: "public_and_agent",
          ...vecyOrigin, ...dates,
        });
        memState.requirements.push({
          id: 9401 + index, userId: 1, name: "Demanda ficticia", tipoInmuebleDeseado: "house",
          status: "active", publishToReqStore: true, ...vecyOrigin, ...dates,
        });
      });
      // Aprobar una copia hoy no renueva un registro que ya tiene fecha de publicación propia.
      await approveSnapshots(9303, 9403);
      await approveSnapshots(9306, 9406);
      const admin = makeCaller({ id: 1, role: "admin", name: "Administración de prueba", email: "admin@example.test" });
      await admin.bolsaPilot.approveCleanOffer({ propertyId: 9305 });
      await admin.bolsaPilot.approveCleanDemand({ requirementId: 9405 });

      const visitor = makeCaller(null);
      const [catalog, offers, demands] = await Promise.all([
        visitor.properties.listCatalog({}), visitor.properties.list({}), visitor.janIA.listActiveRequirements({}),
      ]);
      expect(catalog.items.map(item => item.id)).toEqual([9301, 9302, 9304, 9306]);
      expect(offers.map(item => item.id)).toEqual([9301, 9302, 9304, 9306]);
      expect(demands.map(item => item.id)).toEqual([9401, 9402, 9404, 9406]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("conserva las características del enlace en la ficha aprobada y después de recargarla", async () => {
    const sourceUrl = "https://fichas.example/FICTICIA?contacto=0";
    const internal = [
      "Baño auxiliar", "Balcón", "Chimenea", "Cocina tradicional", "Comedor auxiliar", "Depósito",
      "Estudio", "Sala de estar", "Cuarto de herramientas", "Vista panorámica", "Zona de lavandería",
    ];
    const external = ["Pesebrera", "Parqueadero de visitantes", "Senderos ecológicos", "Zona BBQ", "Zonas verdes"];
    const attachment = "https://fotos.example/portada.jpg";
    const privateEmail = "origen@example.test";
    const html = `<script>window.__FICHA__ = ${JSON.stringify({
      asesor: { email: privateEmail },
      inmueble: {
        titulo: "Finca ficticia para pruebas",
        descripcion: "Finca ganadera con piscina en una zona rural.",
        tipo_inmueble: "Finca",
        tipo_negocio: "Venta",
        precios: { venta: 3500000000 },
        areas: { lote: 280000, construida: 300 },
        detalles: { habitaciones: 8, banos: 9, parqueaderos: 1 },
        ubicacion: { ciudad: "La Cumbre", departamento: "Valle del Cauca" },
        caracteristicas: {
          internas: [...internal, "Chimenea", { texto: "Objeto inválido" }],
          externas: [...external, `Contacto: ${privateEmail}`, "WhatsApp 3158889900"],
        },
        imagenes: [{ url: attachment, orden: 1 }],
      },
    })};</script>`;
    const publicImport = extractPropertyFromHtml(html, sourceUrl);
    expect(publicImport.data).toMatchObject({
      propertyType: "farm", price: "3500000000", areaTotal: "280000", areaConstruida: "300",
      selectedInternas: internal, selectedExternas: external, images: [],
    });

    vi.stubEnv("VECY_PILOT_PERSIST_FILE", path.join(tmpRoot, "feature-groups.json"));
    try {
      const image = makeExifDirtyJpegBuffer();
      const fetchImageBuffer = vi.fn(async () => ({ buffer: image, mimeType: "image/jpeg" }));
      const input = {
        sourceType: "compatible_url",
        actorUserId: 1,
        actorRole: "admin",
        actorName: "Administración ficticia",
        intakeChannel: "mesa_coincidencias",
        inventoryOrigin: "aliado",
        diffusionAuthorized: true,
        photosAuthorized: true,
        sourceUrl,
        prefetchedHtml: html,
        fetchImageBuffer,
      } as const;
      const draft = await prepareAuthorizedOfferDraft(input);
      const { propertyId } = draft;
      expect(draft).toMatchObject({ status: "pending_review", galleryComplete: true, recoveredPhotosCount: 1 });
      expect(fetchImageBuffer).toHaveBeenCalledTimes(1);
      expect(fetchImageBuffer).toHaveBeenCalledWith(attachment);
      const visitor = makeCaller(null);
      const agent = makeCaller({ id: 201, role: "agent", name: "Agente ficticio", email: "agente@example.test" });
      await expectTrpcCode(agent.bolsaPilot.prepareAuthorizedDraft({
        sourceType: "compatible_url", intakeChannel: "mesa_coincidencias", photosAuthorized: true, sourceUrl,
      }), "FORBIDDEN");
      await expectTrpcCode(visitor.properties.getById({ id: propertyId }), "NOT_FOUND");
      const admin = makeCaller({ id: 1, role: "admin", name: "Administración ficticia", email: "admin@example.test" });
      await admin.bolsaPilot.approveCleanOffer({ propertyId });
      resetDraftImportCounterForTests();
      await reloadCleanListingsFromPersistence();
      expect((await prepareAuthorizedOfferDraft(input)).propertyId).not.toBe(propertyId);

      const detail = await visitor.properties.getById({ id: propertyId });
      const catalog = await visitor.properties.listCatalog({});
      const offer = (await visitor.bolsaPilot.listCleanOffers()).find(offer => offer.propertyId === propertyId);
      const amenities = { caracteristicasInternas: internal, caracteristicasExternas: external };
      expect(detail.amenities).toMatchObject(amenities);
      expect(catalog.items.find(item => item.id === propertyId)?.amenities).toMatchObject(amenities);
      expect(offer).toMatchObject({ featureGroups: { internal, external }, features: [...internal, ...external] });
      const payload = JSON.stringify({ detail, catalog, offer });
      for (const privateValue of [privateEmail, "3158889900", sourceUrl, attachment]) {
        expect(payload).not.toContain(privateValue);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("1. Oferta llegada de grupo por enlace limpio: recupera fotos del enlace, aprueba y oculta origen/grupo/autor/contactos", async () => {
    const cleanImgBuf = makeExifDirtyJpegBuffer([30, 60, 90]);
    const cleanHtml = `
      <html>
        <head>
          <meta property="og:title" content="Apartamento en venta en Rosales, Bogotá — Wasi" />
          <meta property="og:description" content="140 m2, 3 alcobas, 3 baños, 2 garajes. Valor $980.000.000. Escribir a Mateo al 3158889900." />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Apartment",
              "name": "Apartamento en Rosales 140 m2",
              "description": "Amplio apartamento exterior con terraza, chimenea y cocina abierta. Contacto 3158889900.",
              "numberOfRooms": 3,
              "numberOfBathroomsTotal": 3,
              "floorSize": { "value": 140 },
              "images": [
                "https://cdn-portal.example/fotos/rosales-sala.jpg",
                "https://cdn-portal.example/fotos/rosales-terraza.jpg"
              ],
              "offers": { "price": 980000000, "priceCurrency": "COP" }
            }
          </script>
        </head>
        <body><h1>Apartamento Rosales</h1></body>
      </html>
    `;

    const draft = await prepareAuthorizedOfferDraft({
      sourceType: "compatible_url",
      actorUserId: 1,
      actorRole: "admin",
      actorName: "Jani Alves",
      propertyId: 9101,
      intakeChannel: "grupo_enlace",
      diffusionAuthorized: true,
      photosAuthorized: true,
      sourceUrl: "https://wasi.co/inmueble/apartamento-rosales-9101",
      prefetchedHtml: cleanHtml,
      fetchImageBuffer: async () => ({ buffer: cleanImgBuf, mimeType: "image/jpeg" }),
      privateGroupId: "120363260108880069@g.us",
      privateGroupName: "Grupo 1 Colegas VECY",
      privateOriginalMessage: "Hola colegas vendo apto en Rosales llamar a Mateo Camargo 3158889900 https://wasi.co/inmueble/apartamento-rosales-9101",
      privateAuthorName: "Mateo Camargo",
      privateAuthorPhone: "573158889900",
    });

    expect(draft.intakeChannel).toBe("grupo_enlace");
    expect(draft.recoveredPhotosCount).toBe(2);
    expect(draft.galleryComplete).toBe(true);
    expect(draft.exifStrippedAll).toBe(true);
    expect(draft.publishedPublicly).toBe(false);

    // Simular que la fila también existe en PostgreSQL con origenTipo = 'grupo'
    memState.properties.push({
      id: 9101,
      name: "Mensaje crudo grupo Mateo 3158889900",
      description: "Llamar a Mateo Camargo 3158889900 https://wasi.co/inmueble/apartamento-rosales-9101",
      propertyType: "apartment",
      transactionType: "venta",
      price: "980000000",
      rentPrice: null,
      city: "Bogotá, D.C.",
      zone: "Rosales",
      addressCity: "Bogotá, D.C.",
      addressNeighborhood: "Rosales",
      areaTotal: "140",
      bedrooms: 3,
      bathrooms: 3,
      garages: 2,
      images: ["https://cdn-portal.example/fotos/rosales-sala.jpg"],
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
      origenTipo: "grupo",
      origenId: "120363260108880069@g.us",
      origenNombre: "Grupo 1 Colegas VECY",
      sourceUrl: "https://wasi.co/inmueble/apartamento-rosales-9101",
      externalUrl: "https://wasi.co/inmueble/apartamento-rosales-9101",
      agentId: 201,
      createdAt: new Date(),
      fechaUltimaPublicacion: new Date(),
    });

    // Mientras esté pendiente de aprobación NO aparece al público
    const anon = makeCaller(null);
    const catalogBefore = await anon.properties.listCatalog({});
    expect(catalogBefore.items.map((i: any) => i.id)).not.toContain(9101);
    await expectTrpcCode(anon.properties.getById({ id: 9101 }), "NOT_FOUND");

    // Administración aprueba la versión limpia
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const approved = await admin.bolsaPilot.approveCleanOffer({
      propertyId: 9101,
      bolsaEnabled: true,
    });
    expect(approved.status).toBe("approved");

    // Visitante la ve en /ofertas, /property/9101, Bolsa, PDF y OpenGraph SIN origen/grupo/autor/contactos
    const catalogAfter = await anon.properties.listCatalog({});
    const item9101 = catalogAfter.items.find((i: any) => i.id === 9101);
    expect(item9101).toBeDefined();
    expect(item9101.images).toHaveLength(2);
    expect(item9101.images.every((u: string) => u.startsWith("/api/bolsa/media/"))).toBe(true);

    const detail9101 = await anon.properties.getById({ id: 9101 });
    expect(detail9101.amenities?.fichaTecnicaPdfUrl).toBe("/api/bolsa/ficha/VCY-OF-9101/pdf");

    const og = await resolveOpenGraphMeta({
      host: "vecybienesraices.com",
      pathname: "/property/9101",
      protocol: "https",
    });
    const htmlOg = injectOpenGraphMeta(
      `<html><head><title>x</title><meta name="description" content="" /><link rel="canonical" href="" /><meta property="og:url" content="" /><meta property="og:site_name" content="" /><meta property="og:title" content="" /><meta property="og:description" content="" /><meta property="og:image" content="" /></head><body></body></html>`,
      og,
    );

    const pdfBuf = await generateCleanOfferPdfBuffer({
      propertyId: 9101,
      publicRef: approved.publicRef,
      title: approved.title,
      transactionType: approved.transactionType,
      city: approved.city,
      generalZone: approved.generalZone,
      price: approved.price,
      rentPrice: approved.rentPrice,
      areaTotal: approved.areaTotal,
      bedrooms: approved.bedrooms,
      bathrooms: approved.bathrooms,
      garages: approved.garages,
      features: approved.features,
      description: approved.description,
      coverBuffer: cleanImgBuf,
      publicShareUrl: "https://vecybienesraices.com/bolsa/ficha/demo",
    });
    const pdfText = extractTextSnippetsFromPdfBuffer(pdfBuf);

    const combinedPublic = JSON.stringify({ catalogAfter, detail9101, og, htmlOg, pdfText });
    expect(combinedPublic).not.toContain("3158889900");
    expect(combinedPublic).not.toContain("Mateo Camargo");
    expect(combinedPublic).not.toContain("120363260108880069@g.us");
    expect(combinedPublic).not.toContain("Grupo 1 Colegas");
    expect(combinedPublic).not.toContain("wasi.co");
    expect(combinedPublic).not.toContain("Hola colegas vendo apto");
  });

  it("2. Oferta cruda de grupo SIN enlace limpio autorizado sigue bloqueada para el público y en aprobación", async () => {
    const cleanMedia = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: makeExifDirtyJpegBuffer(),
      mimeType: "image/jpeg",
      propertyId: 9102,
      publicRef: "VCY-OF-9102",
    });

    const rawGroup = await submitOfferForCleanReview({
      propertyId: 9102,
      publicRef: "VCY-OF-9102",
      propertyType: "house",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Suba",
      title: "Casa en Suba",
      description: "Publicación de grupo sin enlace autorizado.",
      price: "420000000",
      approvedMedia: [cleanMedia],
      inspectionInput: {
        title: "Casa en Suba",
        description: "Publicación de grupo sin enlace autorizado.",
        photos: [{ url: cleanMedia.photoUrl, mediaId: cleanMedia.mediaId }],
      },
      privateExpediente: {
        propertyId: 9102,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
      },
    });
    expect(rawGroup.status).toBe("blocked_contaminated");

    memState.properties.push({
      id: 9102,
      name: "Casa en Suba",
      propertyType: "house",
      transactionType: "venta",
      price: "420000000",
      city: "Bogotá, D.C.",
      zone: "Suba",
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
      origenTipo: "grupo",
      origenId: "120363260108880069@g.us",
      createdAt: new Date(),
      fechaUltimaPublicacion: new Date(),
    });

    const anon = makeCaller(null);
    const catalog = await anon.properties.listCatalog({});
    expect(catalog.items.map((i: any) => i.id)).not.toContain(9102);
    await expectTrpcCode(anon.properties.getById({ id: 9102 }), "NOT_FOUND");

    await expect(
      approveCleanOfferVersion({ propertyId: 9102, approvedByName: "Jani Alves" }),
    ).rejects.toThrow(/reservadas para Administración/i);
  });

  it("3. Enlace con galería parcial (1 de 4 fotos) queda en revisión y exige completar fotos antes de publicar en Ofertas", async () => {
    const partialHtml = `
      <html><head>
        <meta property="og:title" content="Apartamento en Chicó Norte 110 m2 en venta" />
        <meta property="og:description" content="Excelente apartamento con vista panorámica, acabados modernos, balcón amplio, 3 alcobas, 2 baños y garaje doble en Chicó Norte, Bogotá." />
      </head><body>
        <h1>Apartamento en Chicó Norte 110 m2 — $850.000.000</h1>
        <span class="price">$850.000.000</span>
        <p>Excelente vista panorámica, sala comedor con chimenea, cocina integral y acabados modernos en Chicó Norte, Bogotá. 4 fotos disponibles. Ver más fotos en el portal completo.</p>
        <img src="https://cdn-portal.example/fotos/chico-1.jpg" alt="Sala principal" />
      </body></html>
    `;
    const draft = await prepareAuthorizedOfferDraft({
      sourceType: "compatible_url",
      actorUserId: 1,
      actorRole: "admin",
      propertyId: 9103,
      intakeChannel: "grupo_enlace",
      diffusionAuthorized: true,
      photosAuthorized: true,
      sourceUrl: "https://portal-aliado.example/chico-9103",
      prefetchedHtml: partialHtml,
      fetchImageBuffer: async () => ({ buffer: makeExifDirtyJpegBuffer([50, 90, 120]), mimeType: "image/jpeg" }),
      privateGroupId: "120363260108880069@g.us",
    });

    expect(draft.mediaCount).toBe(1);
    expect(draft.declaredGalleryCount).toBe(4);
    expect(draft.galleryComplete).toBe(false);
    expect(draft.status).toBe("pending_review");

    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    await expectTrpcCode(
      admin.bolsaPilot.approveCleanOffer({ propertyId: 9103, bolsaEnabled: true }),
      "PRECONDITION_FAILED",
    );

    // Completar las fotos restantes limpia y habilita la aprobación
    const completed = await admin.bolsaPilot.completeOfferPhotos({
      propertyId: 9103,
      photosAuthorized: true,
      photos: [
        { base64: makeExifDirtyJpegBuffer([60, 100, 130]).toString("base64"), mimeType: "image/jpeg" },
        { base64: makeExifDirtyJpegBuffer([70, 110, 140]).toString("base64"), mimeType: "image/jpeg" },
        { base64: makeExifDirtyJpegBuffer([80, 120, 150]).toString("base64"), mimeType: "image/jpeg" },
      ],
    });
    expect(completed.mediaCount).toBe(4);
    expect(completed.galleryComplete).toBe(true);

    const approved = await admin.bolsaPilot.approveCleanOffer({ propertyId: 9103, bolsaEnabled: true });
    expect(approved.status).toBe("approved");
    expect(approved.approvedPhotos).toHaveLength(4);
  });

  it("4. Imagen contaminada con marca de agua o contacto bloquea publicación hasta reemplazarla por fotos limpias", async () => {
    const draft = await prepareAuthorizedOfferDraft({
      sourceType: "compatible_url",
      actorUserId: 1,
      actorRole: "admin",
      propertyId: 9104,
      intakeChannel: "mesa_coincidencias",
      diffusionAuthorized: true,
      photosAuthorized: true,
      sourceUrl: "https://portal-aliado.example/cedritos-9104",
      prefetchedHtml: `<html><head><meta property="og:title" content="Apartamento Cedritos 95 m2 en venta" /><meta property="og:description" content="Apartamento luminoso de 95 m2 con 3 alcobas, 2 baños y parqueadero cubierto en Cedritos, Bogotá." /></head><body><h1>Apartamento Cedritos 95 m2</h1><span class="price">$540.000.000</span><p>Apartamento luminoso de 95 m2 en venta por $540.000.000 en Cedritos, Bogotá, con excelente iluminación natural y zonas comunes.</p></body></html>`,
      prefetchedLinkPhotos: [
        {
          base64: makeExifDirtyJpegBuffer().toString("base64"),
          mimeType: "image/jpeg",
          hasWatermark: true,
          hasContactInImage: true,
        },
      ],
    });

    expect(draft.status).toBe("blocked_contaminated");
    const anon = makeCaller(null);
    expect((await anon.properties.listCatalog({})).items.map((i: any) => i.id)).not.toContain(9104);

    // Reemplazar la foto contaminada por dos fotos limpias
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const replaced = await admin.bolsaPilot.completeOfferPhotos({
      propertyId: 9104,
      photosAuthorized: true,
      replaceExisting: true,
      photos: [
        { base64: makeExifDirtyJpegBuffer([10, 90, 60]).toString("base64"), mimeType: "image/jpeg" },
        { base64: makeExifDirtyJpegBuffer([20, 110, 80]).toString("base64"), mimeType: "image/jpeg" },
      ],
    });
    expect(replaced.status).toBe("pending_review");

    const approved = await admin.bolsaPilot.approveCleanOffer({ propertyId: 9104, bolsaEnabled: true });
    expect(approved.status).toBe("approved");
    const catalog = await anon.properties.listCatalog({});
    expect(catalog.items.map((i: any) => i.id)).toContain(9104);
  });

  it("5. Demandas públicas: dos autorizadas visibles en /demandas y Bolsa sin anunciante; demanda de grupo (aun con enlace) queda privada", async () => {
    await submitDemandForCleanReview({
      requirementId: 9201,
      publicRef: "VCY-DM-9201",
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      budgetMin: "450000000",
      budgetMax: "580000000",
      areaMin: "90",
      bedroomsMin: 3,
      summary: "Busco apartamento de 3 alcobas en Cedritos con balcón y parqueadero.",
      features: ["3 alcobas", "2 baños", "1 garaje"],
      privateExpediente: {
        requirementId: 9201,
        userId: 1,
        requesterName: "Andrea Anunciante Privada",
        requesterPhone: "573124445566",
        origenTipo: "web_admin_unified",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    await submitDemandForCleanReview({
      requirementId: 9202,
      publicRef: "VCY-DM-9202",
      transactionType: "arriendo",
      propertyType: "house",
      city: "Chía",
      generalZone: "La Balsa",
      budgetMax: "4500000",
      areaMin: "160",
      bedroomsMin: 3,
      summary: "Busco casa en arriendo en sector La Balsa, 3 alcobas y jardín.",
      features: ["3 alcobas", "Jardín", "2 garajes"],
      privateExpediente: {
        requirementId: 9202,
        userId: 1,
        requesterName: "Roberto Solicitante Secreto",
        requesterPhone: "573147778899",
        origenTipo: "web_admin_unified",
      },
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    // Demanda recolectada en grupo (sin excepción en Demandas, reservada a Administración)
    const groupReq = await submitDemandForCleanReview({
      requirementId: 9203,
      publicRef: "VCY-DM-9203",
      transactionType: "venta",
      propertyType: "apartment",
      city: "Medellín",
      generalZone: "El Poblado",
      budgetMax: "950000000",
      summary: "Demanda grupo Poblado con enlace https://wasi.co/demanda/9203",
      privateExpediente: {
        requirementId: 9203,
        userId: 1,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
        requesterName: "Julian Grupo Privado",
        requesterPhone: "573189990011",
      },
    });
    expect(groupReq.status).toBe("blocked_contaminated");

    memState.requirements.push(
      {
        id: 9201,
        name: "Busco apto Cedritos llamar 3124445566",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos",
        presupuestoMax: "580000000",
        areaMin: "90",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        userId: 1,
        idUsuarioWhatsapp: "573124445566",
        nombreUsuarioWhatsapp: "Andrea Anunciante Privada",
        origenTipo: "web_admin_unified",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
      {
        id: 9203,
        name: "Demanda grupo Poblado",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Medellín",
        zonaDeseada: "El Poblado",
        presupuestoMax: "950000000",
        status: "active",
        publishToReqStore: true,
        userId: 201,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
    );

    const anon = makeCaller(null);
    const activeReqs = await anon.janIA.listActiveRequirements({});
    const bolsaDemands = await anon.bolsaPilot.listCleanDemands();

    expect(activeReqs.map((r: any) => r.id)).toContain(9201);
    expect(activeReqs.map((r: any) => r.id)).toContain(9202);
    expect(activeReqs.map((r: any) => r.id)).not.toContain(9203);

    expect(bolsaDemands.map((d: any) => d.requirementId)).toContain(9201);
    expect(bolsaDemands.map((d: any) => d.requirementId)).toContain(9202);
    expect(bolsaDemands.map((d: any) => d.requirementId)).not.toContain(9203);

    const serializedPublic = JSON.stringify({ activeReqs, bolsaDemands });
    expect(serializedPublic).toContain("Cedritos");
    expect(serializedPublic).toContain("580000000");
    expect(serializedPublic).toContain("La Balsa");
    expect(serializedPublic).toContain("4500000");
    expect(serializedPublic).not.toContain("Andrea Anunciante");
    expect(serializedPublic).not.toContain("Roberto Solicitante");
    expect(serializedPublic).not.toContain("Julian Grupo");
    expect(serializedPublic).not.toContain("573124445566");
    expect(serializedPublic).not.toContain("3124445566");
    expect(serializedPublic).not.toContain("El Poblado");
  });
});
