import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vecy_bolsa_agenda_import_test_"));

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  requirements: [] as any[],
  solicitudes: [] as any[],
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
  select(cols?: any) {
    let tableName = "";
    let eqs: Array<{ col: string; val: unknown }> = [];
    let limitNum: number | undefined;
    let offsetNum: number | undefined;
    const exec = () => {
      let rows: any[] = [];
      if (tableName === "users") rows = [...memState.users];
      if (tableName === "user_subscriptions" || tableName === "userSubscriptions") {
        rows = [...memState.userSubscriptions];
      }
      if (tableName === "properties") rows = [...memState.properties];
      if (tableName === "requirements") rows = [...memState.requirements];
      if (tableName === "solicitudes") rows = [...memState.solicitudes];
      if (tableName === "pendingSessions") rows = [...memState.pendingSessions];

      if (cols && typeof cols === "object" && "maxId" in cols) {
        const maxVal = memState.solicitudes.reduce(
          (acc, s) => Math.max(acc, Number(s.solicitudId || 0)),
          0,
        );
        return [{ maxId: maxVal }];
      }
      if (cols && typeof cols === "object" && "count" in cols) {
        return [{ count: rows.length }];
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
        tableName = resolveTblName(tbl);
        return chain;
      },
      where(cond: any) {
        eqs = extractEq(cond);
        return chain;
      },
      orderBy() {
        return chain;
      },
      limit(n: number) {
        limitNum = n;
        return chain;
      },
      offset(o: number) {
        offsetNum = o;
        return chain;
      },
      then(resolve: (val: any) => void, reject?: (err: any) => void) {
        let rows = exec();
        if (typeof offsetNum === "number" && offsetNum > 0) rows = rows.slice(offsetNum);
        if (typeof limitNum === "number" && limitNum >= 0) rows = rows.slice(0, limitNum);
        return Promise.resolve(rows).then(resolve, reject);
      },
    };
    return chain;
  },
  insert(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      values(vals: any) {
        if (tblName === "solicitudes") {
          const nextPk = memState.solicitudes.length + 1;
          const row = {
            ...vals,
            id: nextPk,
            solicitudId: Number(vals.solicitudId || 1144 + nextPk),
            createdAt: vals.createdAt || new Date(),
          };
          memState.solicitudes.push(row);
          return {
            returning: async () => [row],
            then: (resolve: any) => Promise.resolve([row]).then(resolve),
          };
        }
        if (tblName === "pendingSessions") {
          return {
            onConflictDoUpdate: async () => [],
            returning: async () => [vals],
          };
        }
        return {
          returning: async () => [vals],
          onConflictDoUpdate: async () => [],
        };
      },
    };
  },
  update(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      set(patch: any) {
        return {
          where(cond: any) {
            const eqs = extractEq(cond);
            let targetList: any[] = [];
            if (tblName === "solicitudes") targetList = memState.solicitudes;
            if (tblName === "users") targetList = memState.users;
            const matched = targetList.filter((r) =>
              eqs.every(({ col, val }) => {
                const camel = snakeToCamel(col);
                return (col in r ? r[col] : r[camel]) === val;
              }),
            );
            for (const row of matched) {
              Object.assign(row, patch);
            }
            return {
              returning: async () => matched,
              then: (resolve: any) => Promise.resolve(matched).then(resolve),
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

vi.mock("../_core/emailContractService", () => ({
  sendContractAndConfirmationEmails: vi.fn(async () => ({ sent: false })),
}));

vi.mock("../_core/agendaWhatsAppService", () => ({
  sendAgendaWhatsAppNotifications: vi.fn(async () => ({ sent: false })),
  VECY_BROKER_OFFICIAL_PHONE: "573166569719",
}));

import { appRouter } from "../routers";
import {
  resetCleanListingPilotStateForTests,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import {
  getAdminBolsaDeskSnapshot,
  resetBolsaPilotServiceForTests,
} from "../_core/bolsaPilotService";
import {
  generateCleanOfferPdfBuffer,
  resetCleanMediaVaultForTests,
  stripImageMetadataAndSaveApprovedCopy,
} from "../_core/cleanMediaVaultService";
import { resetDraftImportCounterForTests } from "../_core/authorizedDraftImportService";
import { extractTextSnippetsFromPdfBuffer } from "../_core/ctlTitleStudyService";
import {
  buildBolsaAgendaPath,
  clearPendingBolsaAgendaContext,
  readPendingBolsaAgendaContext,
  savePendingBolsaAgendaContext,
} from "../../shared/bolsaAgendaReturn";
import { injectOpenGraphMeta, resolveOpenGraphMeta } from "../_core/ogMetaService";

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

function makeExifDirtyJpegBase64(): string {
  const out = path.join(tmpRoot, `dirty_${Date.now()}_${Math.random()}.jpg`);
  execFileSync("python3", [
    "-c",
    [
      "import sys",
      "from PIL import Image",
      "im = Image.new('RGB', (320, 240), (18, 22, 28))",
      "exif = im.getexif()",
      "exif[270] = 'GPS Lat 4.7110 / TelPropietario 3001112233 / OrigenSecreto'",
      "im.save(sys.argv[1], format='JPEG', quality=88, exif=exif)",
    ].join("\n"),
    out,
  ]);
  const b64 = fs.readFileSync(out).toString("base64");
  fs.unlinkSync(out);
  return b64;
}

function makeSimplePdfBase64(text: string): string {
  const cleanText = text.replace(/[()\\]/g, " ");
  const stream = `BT /F1 12 Tf 40 740 Td (${cleanText}) Tj ET`;
  const pdfStr =
    "%PDF-1.4\n" +
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n" +
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n" +
    `4 0 obj << /Length ${Buffer.byteLength(stream, "utf8")} >> stream\n${stream}\nendstream endobj\n` +
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n" +
    "xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000410 00000 n \n" +
    "trailer << /Size 6 /Root 1 0 R >>\nstartxref\n480\n%%EOF";
  return Buffer.from(pdfStr, "utf8").toString("base64");
}

function makeMemoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("VECY Agenda protegida, conexión Bolsa ↔ Agenda e importador ampliado (v34.68)", () => {
  beforeEach(() => {
    process.env.VECY_CLEAN_MEDIA_DIR = path.join(tmpRoot, "vault");
    process.env.VECY_PILOT_PERSIST_FILE = path.join(tmpRoot, "persist.json");
    if (fs.existsSync(process.env.VECY_PILOT_PERSIST_FILE)) {
      fs.unlinkSync(process.env.VECY_PILOT_PERSIST_FILE);
    }

    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    resetCleanMediaVaultForTests();
    resetDraftImportCounterForTests();

    memState.users = [
      { id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" },
      { id: 201, role: "agent", name: "Carlos Aliado Recomendado", email: "aliado@ficticio.co" },
      { id: 202, role: "agent", name: "Lucia Difusora Bolsa", email: "lucia@ficticio.co" },
      { id: 203, role: "user", name: "Mateo Visitante Registrado", email: "mateo@ficticio.co" },
    ];
    memState.userSubscriptions = [
      {
        userId: 201,
        planCode: "inmobiliaria_growth",
        status: "active",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    ];
    memState.properties = [
      {
        id: 7101,
        name: "Apartamento Luminoso Cedritos 3 Alcobas",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Cedritos",
        price: "520000000",
        agentId: 201,
        origenTipo: "web_portal_user",
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
      },
      {
        id: 7104,
        name: "Apartamento Propio VECY Parque 93",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Chicó",
        price: "690000000",
        agentId: 1,
        origenTipo: "web_admin_unified",
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
      },
    ];
    memState.requirements = [];
    memState.solicitudes = [];
    memState.pendingSessions = [];
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("RBAC de Agenda: visitante/difusor no pueden listar, editar, cancelar, reagendar ni confirmar; solo Admin", async () => {
    const anon = makeCaller(null);
    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Lucia Difusora Bolsa",
      email: "lucia@ficticio.co",
    });
    const admin = makeCaller({
      id: 1,
      role: "admin",
      name: "Jani Alves",
      email: "jani@ficticio.co",
    });

    await expectTrpcCode(anon.agenda.getAll(), "FORBIDDEN");
    await expectTrpcCode(anon.agenda.getStats(), "FORBIDDEN");
    await expectTrpcCode(anon.agenda.update({ id: 1, solicitanteNombre: "X" }), "FORBIDDEN");
    await expectTrpcCode(anon.agenda.cancelar({ id: 1 }), "FORBIDDEN");
    await expectTrpcCode(
      anon.agenda.reagendar({ id: 1, nuevaFechaTexto: "lunes", nuevaHoraTexto: "10:00 AM" }),
      "FORBIDDEN",
    );
    await expectTrpcCode(anon.agenda.confirmarAsistencia({ id: 1 }), "FORBIDDEN");
    await expectTrpcCode(anon.agenda.getMyRequests(), "UNAUTHORIZED");

    await expectTrpcCode(diffuser.agenda.getAll(), "FORBIDDEN");
    await expectTrpcCode(diffuser.agenda.getStats(), "FORBIDDEN");
    await expectTrpcCode(diffuser.agenda.update({ id: 1, solicitanteNombre: "X" }), "FORBIDDEN");
    await expectTrpcCode(diffuser.agenda.cancelar({ id: 1 }), "FORBIDDEN");
    await expectTrpcCode(
      diffuser.agenda.reagendar({ id: 1, nuevaFechaTexto: "lunes", nuevaHoraTexto: "10:00 AM" }),
      "FORBIDDEN",
    );
    await expectTrpcCode(diffuser.agenda.confirmarAsistencia({ id: 1 }), "FORBIDDEN");

    const adminList = await admin.agenda.getAll();
    const adminStats = await admin.agenda.getStats();
    expect(adminList.total).toBe(0);
    expect(adminStats.total).toBe(0);
  });

  it("Caso 1: Agente con sesión activa abre Agenda desde Bolsa, guarda UNA sola cita y solo Admin confirma", async () => {
    const b64 = makeExifDirtyJpegBase64();
    const media = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(b64, "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });

    await submitOfferForCleanReview({
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Luminoso Cedritos 3 Alcobas",
      description: "Apartamento limpio de prueba en Cedritos.",
      price: "520000000",
      approvedMedia: [media],
      inspectionInput: {
        title: "Apartamento Luminoso Cedritos 3 Alcobas",
        description: "Apartamento limpio de prueba en Cedritos.",
        photos: [{ url: media.photoUrl, mediaId: media.mediaId }],
      },
      privateExpediente: {
        propertyId: 7101,
        capturingAgentId: 201,
        origenTipo: "web_portal_user",
        exactAddress: "Calle 145 # 15-40 Apto 502",
        ownerName: "Propietario Reservado Roberto",
      },
      inventoryOrigin: "aliado",
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Lucia Difusora Bolsa",
      email: "lucia@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const enrollment = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    const ctxAgenda = await diffuser.agenda.getBolsaAgendaContext({
      propertyId: 7101,
      enrollmentId: enrollment.enrollmentId,
    });
    expect(ctxAgenda.assignedRole).toBe("Difusor de la Bolsa");
    expect(ctxAgenda.publicRef).toBe("VCY-OF-7101");
    expect(ctxAgenda.inventoryOrigin).toBe("aliado");
    expect(ctxAgenda.operationModality).toBe("colaborativa");

    // Aunque el cliente intente enviar otro perfil o dirección falsa, el servidor fuerza "Difusor de la Bolsa"
    const created = await diffuser.agenda.create({
      solicitante_nombre: "Lucia Difusora Bolsa",
      solicitante_perfil: "Administrador Supremo",
      solicitante_email: "lucia@ficticio.co",
      solicitante_celular: "573101112233",
      solicitante_tipo_documento: "Cédula de ciudadanía",
      solicitante_numero_documento: "1020304050",
      servicio_solicitado: "Visitar inmueble",
      nombre_inmueble: "Apartamento Luminoso Cedritos 3 Alcobas",
      codigo_inmueble: "VCY-OF-7101",
      opcion_negocio: "Venta",
      fecha_cita_texto: "viernes 18 de diciembre de 2026",
      hora_cita: "03:00 PM",
      interesado_nombre: "Camila Compradora Ficticia",
      interesado_tipo_documento: "Cédula de ciudadanía",
      interesado_documento: "1030405060",
      direccion_inmueble: "Intento de inyección",
      bolsa_enrollment_id: enrollment.enrollmentId,
      bolsa_property_id: 7101,
      bolsa_client_needs: "Compra de apartamento 3 alcobas en Cedritos",
      bolsa_client_phone: "3157778899",
      autorizacion: true,
    });

    expect(created.status).toBe("recibida_por_vecy");
    expect((created as any).assignedRole).toBe("Difusor de la Bolsa");
    expect((created as any).requesterDocVerificationStatus).toBe("pending");
    expect((created as any).clientDocVerificationStatus).toBe("pending");

    // Se guarda UNA sola cita tanto en Agenda como en Bolsa
    expect(memState.solicitudes).toHaveLength(1);
    expect(memState.solicitudes[0].solicitantePerfil).toBe("Difusor de la Bolsa");
    expect(memState.solicitudes[0].direccionInmueble).toBeNull();

    const deskBefore = getAdminBolsaDeskSnapshot();
    expect(deskBefore.visitRequests).toHaveLength(1);
    expect(deskBefore.visitRequests[0].requesterName).toBe("Lucia Difusora Bolsa");
    expect(deskBefore.visitRequests[0].clientName).toBe("Camila Compradora Ficticia");
    expect(deskBefore.visitRequests[0].propertyId).toBe(7101);
    expect(deskBefore.visitRequests[0].publicRef).toBe("VCY-OF-7101");
    expect(deskBefore.visitRequests[0].inventoryOrigin).toBe("aliado");
    expect(deskBefore.visitRequests[0].operationModality).toBe("colaborativa");

    // El difusor NO puede confirmar
    await expectTrpcCode(
      diffuser.bolsaPilot.adminConfirmVisit({
        visitRequestId: (created as any).visitRequestId,
        confirmedSchedule: "Viernes 3:00 PM",
      }),
      "FORBIDDEN",
    );

    // Administración confirma con datos internos reservados
    await admin.bolsaPilot.completeVisitDocumentVerification({
      visitRequestId: (created as any).visitRequestId, confirmReview: true,
    });
    const confirmed = await admin.bolsaPilot.adminConfirmVisit({
      visitRequestId: (created as any).visitRequestId,
      confirmedSchedule: "Viernes 3:00 PM confirmado",
      adminPublicNote: "Cita aprobada por Mesa VECY",
      adminInternalCounterparty: "Propietario Reservado Roberto 3001112233",
      adminInternalMatchCode: "#M7101",
      adminInternalAddress: "Calle 145 # 15-40 Apto 502",
    });
    expect(confirmed.status).toBe("confirmada_por_vecy");

    // El difusor ve el estado en "Mis participaciones" y en "agenda.getMyRequests" SIN datos privados
    const parts = await diffuser.bolsaPilot.getMyParticipations();
    const myReqs = await diffuser.agenda.getMyRequests();
    expect(parts).toHaveLength(1);
    expect(parts[0].visitRequests).toHaveLength(1);
    expect(parts[0].visitRequests[0].status).toBe("confirmada_por_vecy");
    expect(myReqs).toHaveLength(1);

    const leakedCheck = JSON.stringify({ parts, myReqs });
    expect(leakedCheck).not.toContain("1020304050");
    expect(leakedCheck).not.toContain("1030405060");
    expect(leakedCheck).not.toContain("3001112233");
    expect(leakedCheck).not.toContain("Calle 145");
    expect(leakedCheck).not.toContain("#M7101");
  });

  it("Caso 2: Visitante sin sesión conserva el inmueble y regresa tras registrarse para crear la cita en una sola solicitud", async () => {
    const media = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(makeExifDirtyJpegBase64(), "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });
    await submitOfferForCleanReview({
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Luminoso Cedritos 3 Alcobas",
      description: "Apartamento limpio de prueba en Cedritos.",
      price: "520000000",
      approvedMedia: [media],
      inspectionInput: {
        title: "Apartamento Luminoso Cedritos 3 Alcobas",
        description: "Apartamento limpio de prueba en Cedritos.",
        photos: [{ url: media.photoUrl, mediaId: media.mediaId }],
      },
      privateExpediente: { propertyId: 7101, capturingAgentId: 201, origenTipo: "web_portal_user" },
      inventoryOrigin: "aliado",
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const anon = makeCaller(null);
    await expectTrpcCode(anon.agenda.getBolsaAgendaContext({ propertyId: 7101 }), "UNAUTHORIZED");

    // Visitante guarda su contexto local antes de ir a /login?mode=register
    const storage = makeMemoryStorage();
    const expectedPath = buildBolsaAgendaPath({ propertyId: 7101 });
    expect(expectedPath).toBe("/agenda/7101?from=bolsa");

    const savedCtx = savePendingBolsaAgendaContext({ propertyId: 7101 }, storage);
    expect(savedCtx.returnPath).toBe("/agenda/7101?from=bolsa");
    expect(storage.getItem("vecy_login_return_url")).toBe("/agenda/7101?from=bolsa");
    expect(readPendingBolsaAgendaContext(storage)?.propertyId).toBe(7101);

    // El visitante se registra (Mateo #203) y regresa a la misma ruta /agenda/7101?from=bolsa
    const registeredCaller = makeCaller({
      id: 203,
      role: "user",
      name: "Mateo Visitante Registrado",
      email: "mateo@ficticio.co",
    });

    const resolvedCtx = await registeredCaller.agenda.getBolsaAgendaContext({ propertyId: 7101 });
    expect(resolvedCtx.assignedRole).toBe("Difusor de la Bolsa");
    expect(resolvedCtx.propertyId).toBe(7101);
    expect(resolvedCtx.enrollmentId).toMatch(/^ENR-7101-/);

    const created = await registeredCaller.agenda.create({
      solicitante_nombre: "Mateo Visitante Registrado",
      solicitante_email: "mateo@ficticio.co",
      solicitante_celular: "573123456789",
      solicitante_tipo_documento: "Cédula de ciudadanía",
      solicitante_numero_documento: "1050607080",
      interesado_nombre: "Sofia Cliente Referida",
      interesado_tipo_documento: "Cédula de ciudadanía",
      interesado_documento: "1060708090",
      fecha_cita_texto: "sábado 19 de diciembre de 2026",
      hora_cita: "11:00 AM",
      bolsa_enrollment_id: resolvedCtx.enrollmentId,
      bolsa_property_id: 7101,
      autorizacion: true,
    });
    expect(created.status).toBe("recibida_por_vecy");
    expect(memState.solicitudes).toHaveLength(1);

    clearPendingBolsaAgendaContext(storage);
    expect(readPendingBolsaAgendaContext(storage)).toBeNull();
  });

  it("Caso 3: Cliente con verificación documental pendiente bloquea confirmación del servidor hasta completarla", async () => {
    const media = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(makeExifDirtyJpegBase64(), "base64"),
      mimeType: "image/jpeg",
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
    });
    await submitOfferForCleanReview({
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      title: "Apartamento Luminoso Cedritos 3 Alcobas",
      description: "Apartamento limpio de prueba en Cedritos.",
      price: "520000000",
      approvedMedia: [media],
      inspectionInput: {
        title: "Apartamento Luminoso Cedritos 3 Alcobas",
        description: "Apartamento limpio de prueba en Cedritos.",
        photos: [{ url: media.photoUrl, mediaId: media.mediaId }],
      },
      privateExpediente: { propertyId: 7101, capturingAgentId: 201, origenTipo: "web_portal_user" },
      inventoryOrigin: "aliado",
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Lucia Difusora Bolsa",
      email: "lucia@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const enrollment = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 7101 });
    const created = await diffuser.agenda.create({
      solicitante_nombre: "Lucia Difusora Bolsa",
      solicitante_tipo_documento: "Cédula de ciudadanía",
      solicitante_numero_documento: "1020304050",
      interesado_nombre: "Cliente Documento Pendiente",
      interesado_tipo_documento: "Cédula de ciudadanía",
      interesado_documento: "",
      bolsa_defer_client_verification: true,
      fecha_cita_texto: "lunes 21 de diciembre de 2026",
      hora_cita: "02:00 PM",
      bolsa_enrollment_id: enrollment.enrollmentId,
      bolsa_property_id: 7101,
      autorizacion: true,
    });

    expect((created as any).requesterDocVerificationStatus).toBe("pending");
    expect((created as any).clientDocVerificationStatus).toBe("pending");

    // El servidor exige verificación de ambos antes de confirmar
    await expectTrpcCode(
      admin.bolsaPilot.adminConfirmVisit({
        visitRequestId: (created as any).visitRequestId,
        confirmedSchedule: "Lunes 2:00 PM",
      }),
      "PRECONDITION_FAILED",
    );

    // Completar verificación documental del cliente presentado
    const updated = await diffuser.bolsaPilot.completeVisitDocumentVerification({
      visitRequestId: (created as any).visitRequestId,
      clientDocType: "Cédula de ciudadanía",
      clientDocNumber: "1070809010",
    });
    expect(updated.clientDocVerificationStatus).toBe("pending");
    await expectTrpcCode(diffuser.bolsaPilot.completeVisitDocumentVerification({
      visitRequestId: (created as any).visitRequestId, confirmReview: true,
    }), "FORBIDDEN");

    await admin.bolsaPilot.completeVisitDocumentVerification({
      visitRequestId: (created as any).visitRequestId, confirmReview: true,
    });
    const confirmed = await admin.bolsaPilot.adminConfirmVisit({
      visitRequestId: (created as any).visitRequestId,
      confirmedSchedule: "Lunes 2:00 PM confirmado",
    });
    expect(confirmed.status).toBe("confirmada_por_vecy");
  });

  it("Caso 4: Simulación 40/10/10/40 aplica también a inmuebles propios de VECY operados en la Bolsa", async () => {
    const media = await stripImageMetadataAndSaveApprovedCopy({
      sourceBuffer: Buffer.from(makeExifDirtyJpegBase64(), "base64"),
      mimeType: "image/jpeg",
      propertyId: 7104,
      publicRef: "VCY-OF-7104",
    });
    await submitOfferForCleanReview({
      propertyId: 7104,
      publicRef: "VCY-OF-7104",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Chicó",
      title: "Apartamento Propio VECY Parque 93",
      description: "Inmueble propio VECY limpio para difusión en Bolsa.",
      price: "690000000",
      approvedMedia: [media],
      inspectionInput: {
        title: "Apartamento Propio VECY Parque 93",
        description: "Inmueble propio VECY limpio para difusión en Bolsa.",
        photos: [{ url: media.photoUrl, mediaId: media.mediaId }],
      },
      privateExpediente: { propertyId: 7104, capturingAgentId: 1, origenTipo: "web_admin_unified" },
      inventoryOrigin: "propio_vecy",
      autoApproveIfCleanByAdmin: "Jani Alves",
    });

    const diffuser = makeCaller({
      id: 202,
      role: "agent",
      name: "Lucia Difusora Bolsa",
      email: "lucia@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const enr = await diffuser.bolsaPilot.enrollAsDiffuser({ propertyId: 7104 });
    await diffuser.bolsaPilot.resolveShareLink({
      token: enr.shareToken,
      visitorKey: "visitante-7104",
      recordView: true,
    });

    const sim = await admin.bolsaPilot.adminSimulateSettlement({
      propertyId: 7104,
      totalCommissionCollectedCop: 20_000_000,
    });

    expect(sim.inventoryOrigin).toBe("propio_vecy");
    expect(sim.appliesToVecyOwnInventoryInBolsa).toBe(true);
    expect(sim.split40101040.captacionPercent).toBe(40);
    expect(sim.split40101040.captacionCop).toBe(8_000_000);
    expect(sim.split40101040.captacionBeneficiary).toContain("VECY");
    expect(sim.split40101040.vecyPlatformCop).toBe(2_000_000);
    expect(sim.split40101040.bolsaDifusoresCop).toBe(2_000_000);
    expect(sim.split40101040.colocacionCop).toBe(8_000_000);
    expect(sim.participants[0].simulatedShareCop).toBe(2_000_000);
  });

  it("Caso 5: Importador ampliado (enlace compatible, PDF y carga directa) exige autorización de fotos, limpia EXIF y deja sourceUrl/datos privados fuera de ficha y PDF", async () => {
    const aliadoRecomendado = makeCaller({
      id: 201,
      role: "agent",
      name: "Carlos Aliado Recomendado",
      email: "aliado@ficticio.co",
    });
    const diffuserFree = makeCaller({
      id: 202,
      role: "agent",
      name: "Lucia Difusora Bolsa",
      email: "lucia@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });
    const dirtyPhotoB64 = makeExifDirtyJpegBase64();

    // Rechaza si el usuario NO confirma autorización sobre las fotos
    await expectTrpcCode(
      aliadoRecomendado.bolsaPilot.prepareAuthorizedDraft({
        sourceType: "direct_upload",
        photosAuthorized: false,
        photos: [{ base64: dirtyPhotoB64, mimeType: "image/jpeg" }],
        title: "Casa en Chía para probar autorización",
        description: "Casa con jardín amplio.",
      }),
      "BAD_REQUEST",
    );

    // Regla comercial vigente: usuario con plan Gratis no puede falsificar inventoryOrigin="propio_vecy"
    const freeAttempt = await diffuserFree.bolsaPilot.prepareAuthorizedDraft({
      sourceType: "direct_upload",
      inventoryOrigin: "propio_vecy",
      photosAuthorized: true,
      photos: [{ base64: dirtyPhotoB64, mimeType: "image/jpeg" }],
      title: "Casa plan gratis retenida",
      description: "Casa sin plan recomendado queda retenida.",
    });
    expect(freeAttempt.inventoryOrigin).toBe("aliado");
    expect(freeAttempt.status).toBe("blocked_contaminated");
    expect(freeAttempt.publishedPublicly).toBe(false);

    // 5A. Enlace compatible (HTML precargado offline de Wasi sin red externa)
    const secretSourceUrl = "https://info.wasi.co/inmueble/secreto-ficticio-9911";
    const fakeWasiHtml = `
      <html><head>
        <title>Apartamento Usaquén 3 Alcobas — Wasi</title>
        <meta name="description" content="Apartamento de 110 m2, 3 habitaciones, 2 baños, 2 garajes en Usaquén Bogotá. Precio 580000000 COP. Contacto Maria 3109998877" />
        <meta property="og:image" content="https://cdn.wasi.co/terceros/foto_ajena.jpg" />
      </head><body></body></html>
    `;
    const urlDraft = await aliadoRecomendado.bolsaPilot.prepareAuthorizedDraft({
      sourceType: "compatible_url",
      sourceUrl: secretSourceUrl,
      prefetchedHtml: fakeWasiHtml,
      photosAuthorized: true,
      photos: [{ base64: dirtyPhotoB64, mimeType: "image/jpeg" }],
      privateOwnerName: "Propietaria Secreta Elena",
      privateOwnerPhone: "3109998877",
      privateExactAddress: "Carrera 7 # 120-15 Apto 901",
    });
    expect(urlDraft.publishedPublicly).toBe(false);
    expect(urlDraft.status).toBe("pending_review");
    expect(urlDraft.exifStrippedAll).toBe(true);

    // Antes de aprobación admin NO aparece en catálogo público de fichas limpias
    expect(await makeCaller(null).bolsaPilot.listCleanOffers()).toHaveLength(0);

    // Aprobar en Administración con enlace limpio y verificar ficha y PDF
    const approvedUrlOffer = await admin.bolsaPilot.approveCleanOffer({
      propertyId: urlDraft.propertyId,
      cleanTitle: "Apartamento Usaquén 3 Alcobas 110 m2",
      cleanDescription: "Apartamento luminoso con balcón, cocina integral y dos parqueaderos cubiertos.",
      cleanGeneralZone: "Usaquén",
      bolsaEnabled: true,
    });
    const publicOffers = await makeCaller(null).bolsaPilot.listCleanOffers();
    expect(publicOffers).toHaveLength(1);
    // Verificar también si readApprovedMediaAsset lee realmente la portada
    const { readApprovedMediaAsset } = await import("../_core/cleanMediaVaultService");
    const savedCoverAsset = await readApprovedMediaAsset(approvedUrlOffer.mediaIds[0], "full");
    expect(savedCoverAsset).not.toBeNull();

    // La ficha pública y el PDF comparten la misma foto de portada incrustada y 100% identidad VECY
    const pdfBufUrl = await generateCleanOfferPdfBuffer({
      ...publicOffers[0],
      mediaIds: approvedUrlOffer.mediaIds,
    });
    expect(pdfBufUrl.toString("latin1")).toContain("/Subtype /Image");
    const pdfTextUrl = extractTextSnippetsFromPdfBuffer(pdfBufUrl.toString("base64"));
    const pdfWithoutImageMatchesText = extractTextSnippetsFromPdfBuffer(
      (await generateCleanOfferPdfBuffer({ ...publicOffers[0], mediaIds: [] })).toString("base64"),
    );
    expect(pdfWithoutImageMatchesText).toContain("VECY BIENES RAICES");

    const publicCombined = `${JSON.stringify(publicOffers[0])}\n${pdfTextUrl}`;
    expect(publicCombined).not.toContain(secretSourceUrl);
    expect(publicCombined).not.toContain("info.wasi.co");
    expect(publicCombined).not.toContain("cdn.wasi.co");
    expect(publicCombined).not.toContain("3109998877");
    expect(publicCombined).not.toContain("Propietaria Secreta Elena");
    expect(publicCombined).not.toContain("Carrera 7 # 120-15");
    expect(approvedUrlOffer.privateExpediente.sourceUrl).toBe(secretSourceUrl);

    // Verificar que la copia almacenada no conserve EXIF/GPS ni cadena privada
    const enr = await diffuserFree.bolsaPilot.enrollAsDiffuser({ propertyId: urlDraft.propertyId });
    const shared = await makeCaller(null).bolsaPilot.resolveShareLink({ token: enr.shareToken });
    expect(shared.offer.approvedPhotos[0]).toMatch(/^\/api\/bolsa\/media\/vcm_/);
    const savedVaultFile = path.join(
      process.env.VECY_CLEAN_MEDIA_DIR!,
      `${shared.offer.approvedPhotos[0].split("/").pop()}.jpg`,
    );
    const savedFileText = fs.readFileSync(savedVaultFile).toString("latin1");
    expect(savedFileText).not.toContain("OrigenSecreto");
    expect(savedFileText).not.toContain("3001112233");

    // 5B. PDF de origen
    const pdfDraft = await aliadoRecomendado.bolsaPilot.prepareAuthorizedDraft({
      sourceType: "pdf",
      pdfBase64: makeSimplePdfBase64(
        "Casa en venta sector Santa Barbara Bogota 180 m2 4 alcobas 3 banos $920.000.000",
      ),
      photosAuthorized: true,
      photos: [{ base64: dirtyPhotoB64, mimeType: "image/jpeg" }],
      privateOwnerPhone: "3112223344",
      privateExactAddress: "Calle 118 # 14-20",
    });
    expect(pdfDraft.publishedPublicly).toBe(false);
    expect(pdfDraft.status).toBe("pending_review");

    // 5C. Carga directa
    const directDraft = await aliadoRecomendado.bolsaPilot.prepareAuthorizedDraft({
      sourceType: "direct_upload",
      title: "Oficina Moderna Chapinero 85 m2",
      description: "Oficina iluminada en edificio empresarial con salas de juntas.",
      propertyType: "office",
      transactionType: "arriendo",
      city: "Bogotá, D.C.",
      generalZone: "Chapinero",
      rentPrice: "4500000",
      areaTotal: "85",
      photosAuthorized: true,
      photos: [{ base64: dirtyPhotoB64, mimeType: "image/jpeg" }],
      privateOwnerPhone: "3125556677",
      privateExactAddress: "Carrera 11 # 79-22 Piso 6",
    });
    expect(directDraft.publishedPublicly).toBe(false);
    expect(directDraft.status).toBe("pending_review");
    expect(directDraft.exifStrippedAll).toBe(true);

    // Verificar también que getMyParticipations incluye approvedPhotos con la misma portada
    const partsWithPhoto = await diffuserFree.bolsaPilot.getMyParticipations();
    expect(partsWithPhoto[0].approvedPhotos[0]).toBe(publicOffers[0].approvedPhotos[0]);
  });

  it("Caso 6: Ficha sin fotos aprobadas queda como 'missing_photos' (Faltan fotos) y no puede aprobarse ni publicarse", async () => {
    const aliadoRecomendado = makeCaller({
      id: 201,
      role: "agent",
      name: "Carlos Aliado Recomendado",
      email: "aliado@ficticio.co",
    });
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const draftNoPhotos = await aliadoRecomendado.bolsaPilot.prepareAuthorizedDraft({
      sourceType: "direct_upload",
      title: "Apartamento Chicó Sin Fotos Aún",
      description: "Inmueble pendiente de carga fotográfica autorizada.",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Chicó",
      price: "600000000",
      photosAuthorized: true,
      photos: [],
    });

    expect(draftNoPhotos.status).toBe("missing_photos");
    expect(draftNoPhotos.publishedPublicly).toBe(false);
    expect(await makeCaller(null).bolsaPilot.listCleanOffers()).toHaveLength(0);

    const desk = await admin.bolsaPilot.adminListDesk();
    const adminItem = desk.offers.find((o) => o.propertyId === draftNoPhotos.propertyId);
    expect(adminItem?.status).toBe("missing_photos");

    await expectTrpcCode(
      admin.bolsaPilot.approveCleanOffer({
        propertyId: draftNoPhotos.propertyId,
        bolsaEnabled: true,
      }),
      "PRECONDITION_FAILED",
    );
  });

  it("Caso 7: Diseño original VECY recuperado conservando mejoras de Agenda, galería accesible, movimiento reducido e identidad limpia en PDF/OpenGraph", async () => {
    const repoRoot = path.resolve(import.meta.dirname, "../..");
    const readClientFile = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

    const indexCss = readClientFile("client/src/index.css");
    for (const rule of [
      ".vecy-skip-link",
      ":focus-visible",
      "dialog:modal",
      "dialog::backdrop",
      "@media (prefers-reduced-motion: reduce)",
    ]) {
      expect(indexCss).toContain(rule);
    }

    const appTsx = readClientFile("client/src/App.tsx");
    expect(appTsx).toContain('<MotionConfig reducedMotion="user">');

    const scrollRevealTsx = readClientFile("client/src/components/ScrollReveal.tsx");
    expect(scrollRevealTsx).toContain("useReducedMotion");

    const navbarTsx = readClientFile("client/src/components/Navbar.tsx");
    expect(navbarTsx).toContain("vecy-skip-link");
    expect(navbarTsx).toContain('href="#main-content"');
    expect(navbarTsx).toContain("Escape");

    const galleryTsx = readClientFile("client/src/components/PropertyGallery.tsx");
    expect(galleryTsx).toContain("<dialog");
    expect(galleryTsx).toContain("showModal()");
    expect(galleryTsx).toContain('data-testid="gallery-expand-btn"');
    expect(galleryTsx).toContain("Ampliar foto");

    const propertiesTsx = readClientFile("client/src/pages/Properties.tsx");
    expect(propertiesTsx).toContain("TIENDA DE");
    expect(propertiesTsx).toContain("OFERTAS");
    expect(propertiesTsx).toContain('id="main-content"');

    const propertyCardTsx = readClientFile("client/src/components/PropertyCard.tsx");
    const propertyDetailTsx = readClientFile("client/src/pages/PropertyDetail.tsx");
    const bolsaFichaTsx = readClientFile("client/src/pages/BolsaCleanFichaView.tsx");
    const agendaFormJsx = readClientFile("client/src/components/agenda-pro/AgendaForm.jsx");
    const agendaPageTsx = readClientFile("client/src/pages/Agenda.tsx");

    expect(propertyCardTsx).toContain("Agendar visita");
    expect(propertyDetailTsx).toContain("Agendar visita");
    expect(bolsaFichaTsx).toContain("Agendar visita");
    expect(agendaFormJsx).toContain("Agendar visita");
    expect(agendaPageTsx).toContain("authUser={user}");
    expect(agendaPageTsx).toContain('data-testid="agenda-status-pending"');

    const forbiddenBrandsRegex = /\b(?:wasi|qrador|ubicapp|netlify)\b/i;
    for (const src of [propertyCardTsx, propertyDetailTsx, bolsaFichaTsx, galleryTsx, agendaFormJsx, agendaPageTsx]) {
      expect(src).not.toMatch(forbiddenBrandsRegex);
    }

    // Verificar PDF oficial y metadatos OpenGraph públicos limpios
    const pdfBuf = await generateCleanOfferPdfBuffer({
      propertyId: 7101,
      publicRef: "VCY-OF-7101",
      title: "Apartamento Cedritos 3 Alcobas",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos",
      price: "500000000",
      rentPrice: "0",
      areaTotal: "92",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      features: ["Balcón", "Parqueadero"],
      description: "Ficha pública oficial VECY sin contactos externos.",
      coverBuffer: Buffer.from(makeExifDirtyJpegBase64(), "base64"),
      publicShareUrl: "https://vecybienesraices.com/bolsa/ficha/demo",
    });
    const pdfText = extractTextSnippetsFromPdfBuffer(pdfBuf).toLowerCase();
    expect(pdfText).toContain("vcy-of-7101");
    expect(pdfText).not.toMatch(/\b(?:wasi|qrador|ubicapp)\b/i);
    expect(pdfText).not.toContain("3001112233");

    const ogMeta = await resolveOpenGraphMeta({
      host: "vecybienesraices.com",
      pathname: "/ofertas",
      protocol: "https",
    });
    const htmlWithOg = injectOpenGraphMeta(
      `<html><head><title>x</title><meta name="description" content="" /><link rel="canonical" href="" /><meta property="og:url" content="" /><meta property="og:site_name" content="" /><meta property="og:title" content="" /><meta property="og:description" content="" /><meta property="og:image" content="" /></head><body></body></html>`,
      ogMeta,
    );
    expect(htmlWithOg).toContain("VECY BIENES RAÍCES");
    expect(htmlWithOg).not.toMatch(/\b(?:wasi|qrador|ubicapp)\b/i);
  });
});
