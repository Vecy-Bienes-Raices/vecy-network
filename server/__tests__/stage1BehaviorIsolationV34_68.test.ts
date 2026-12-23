import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TRPCError } from "@trpc/server";

import { getTableName } from "drizzle-orm";

function snakeToCamelKey(name: string): string {
  return name.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function extractEqPredicates(expr: any, out: Array<{ col: string; val: unknown }> = []): Array<{ col: string; val: unknown }> {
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
      extractEqPredicates(ch, out);
    }
  }
  return out;
}

function matchesPredicates(row: Record<string, any>, predicates: Array<{ col: string; val: unknown }>): boolean {
  for (const { col, val } of predicates) {
    const camel = snakeToCamelKey(col);
    const actual = col in row ? row[col] : row[camel];
    if (actual !== val) return false;
  }
  return true;
}

// Base de datos in-memory aislada para probar comportamiento real de routers sin tocar Postgres ni producción
const memDbState = vi.hoisted(() => ({
  properties: [] as any[],
  requirements: [] as any[],
  propertyMatches: [] as any[],
  users: [] as any[],
  userSubscriptions: [] as any[],
  propertyImages: [] as any[],
  requirementProposals: [] as any[],
  conversations: [] as any[],
  messages: [] as any[],
  nextPropId: 1500,
  nextReqId: 5000,
  nextMatchId: 9100,
  nextConvId: 700,
  nextMsgId: 900,
}));

function buildSelectBuilder(tableObj: any, selectedCols?: Record<string, any>) {
  const resolveName = (tbl: any) => {
    try {
      return tbl ? getTableName(tbl) : "";
    } catch {
      return tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
    }
  };

  const getRows = () => {
    const tableName = resolveName(tableObj);
    if (tableName === "properties") return [...memDbState.properties];
    if (tableName === "requirements") return [...memDbState.requirements];
    if (tableName === "propertyMatches") return [...memDbState.propertyMatches];
    if (tableName === "users") return [...memDbState.users];
    if (tableName === "user_subscriptions" || tableName === "userSubscriptions") return [...memDbState.userSubscriptions];
    if (tableName === "propertyImages") return [...memDbState.propertyImages];
    if (tableName === "requirementProposals") return [...memDbState.requirementProposals];
    if (tableName === "conversations") return [...memDbState.conversations];
    if (tableName === "messages") return [...memDbState.messages];
    return [];
  };

  let joinedTables: string[] = [];
  let eqPredicates: Array<{ col: string; val: unknown }> = [];

  const execRows = () => {
    const baseRows = getRows();
    const tableName = resolveName(tableObj);
    if (joinedTables.includes("properties") && joinedTables.includes("requirements")) {
      return memDbState.propertyMatches.map((pm) => ({
        ...pm,
        property: memDbState.properties.find((p) => p.id === pm.propertyId) || memDbState.properties[0] || {},
        requirement: memDbState.requirements.find((r) => r.id === pm.requirementId) || memDbState.requirements[0] || {},
      }));
    }
    const isRejectedPairsQuery =
      tableName === "propertyMatches" &&
      joinedTables.length === 0 &&
      selectedCols &&
      Object.keys(selectedCols).length === 2 &&
      "propertyId" in selectedCols &&
      "requirementId" in selectedCols;

    if (isRejectedPairsQuery) {
      return memDbState.propertyMatches.filter(
        (m) => m.status === "rejected" || m.status === "rechazado",
      );
    }

    if (eqPredicates.length > 0) {
      const colNames = new Set(eqPredicates.map((p) => p.col));
      // Cuando findMatchesForProperty/findMatchesForRequirement consultan solo por status='active' / available=true,
      // o cuando consultamos por id / sessionId / userId / requirementId, evaluamos todos los predicados disponibles.
      return baseRows.filter((row) => matchesPredicates(row, eqPredicates));
    }
    return baseRows;
  };

  const chain: any = {
    from(tbl: any) {
      tableObj = tbl;
      return chain;
    },
    innerJoin(tbl: any) {
      const name = resolveName(tbl);
      if (name) joinedTables.push(name);
      return chain;
    },
    where(expr?: any) {
      if (expr) {
        eqPredicates = extractEqPredicates(expr);
      }
      return chain;
    },
    orderBy() {
      return chain;
    },
    groupBy() {
      return chain;
    },
    limit(n: number) {
      return Promise.resolve(execRows().slice(0, n));
    },
    then(resolve: any, reject: any) {
      return Promise.resolve(execRows()).then(resolve, reject);
    },
  };
  return chain;
}

const mockDb = vi.hoisted(() => ({
  select(cols?: any) {
    return buildSelectBuilder(null, cols);
  },
  insert(tbl: any) {
    let tableName = "";
    try {
      tableName = getTableName(tbl);
    } catch {
      tableName = tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
    }
    return {
      values(vals: any) {
        const list = Array.isArray(vals) ? vals : [vals];
        const insertedRecords = list.map((item) => {
          const nextId =
            tableName === "requirements"
              ? memDbState.nextReqId++
              : tableName === "properties"
                ? memDbState.nextPropId++
                : tableName === "propertyMatches"
                  ? memDbState.nextMatchId++
                  : tableName === "conversations"
                    ? memDbState.nextConvId++
                    : tableName === "messages"
                      ? memDbState.nextMsgId++
                      : Date.now();
          const record = {
            id: nextId,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...(tableName === "properties" ? { available: true } : {}),
            ...item,
          };
          if (tableName === "requirements") {
            memDbState.requirements.push(record);
          } else if (tableName === "properties") {
            memDbState.properties.push(record);
          } else if (tableName === "propertyMatches") {
            memDbState.propertyMatches.push(record);
          } else if (tableName === "conversations") {
            memDbState.conversations.push(record);
          } else if (tableName === "messages") {
            memDbState.messages.push(record);
          }
          return record;
        });
        return {
          returning() {
            return Promise.resolve(insertedRecords);
          },
          onConflictDoNothing() {
            return Promise.resolve(insertedRecords);
          },
          onConflictDoUpdate() {
            return Promise.resolve(insertedRecords);
          },
          then(resolve: any, reject: any) {
            return Promise.resolve(insertedRecords).then(resolve, reject);
          },
        };
      },
    };
  },
  update(tbl: any) {
    let tableName = "";
    try {
      tableName = getTableName(tbl);
    } catch {
      tableName = tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
    }
    return {
      set(vals: any) {
        return {
          where(expr?: any) {
            const preds = expr ? extractEqPredicates(expr) : [];
            let updated: any[] = [];
            const targetList =
              tableName === "users"
                ? memDbState.users
                : tableName === "conversations"
                  ? memDbState.conversations
                  : tableName === "properties"
                    ? memDbState.properties
                    : tableName === "requirements"
                      ? memDbState.requirements
                      : null;
            if (targetList) {
              for (const row of targetList) {
                const shouldUpdate = !expr || (preds.length > 0 && matchesPredicates(row, preds));
                if (shouldUpdate) {
                  Object.assign(row, vals);
                  updated.push(row);
                }
              }
            }
            return {
              returning() {
                return Promise.resolve(updated.length > 0 ? updated : [vals]);
              },
              then(resolve: any, reject: any) {
                return Promise.resolve(updated.length > 0 ? updated : [vals]).then(resolve, reject);
              },
            };
          },
        };
      },
    };
  },
  delete(tbl: any) {
    let tableName = "";
    try {
      tableName = getTableName(tbl);
    } catch {
      tableName = tbl?.[Symbol.for("drizzle:Name")] || tbl?._?.name || "";
    }
    return {
      where(expr?: any) {
        const preds = expr ? extractEqPredicates(expr) : [];
        if (tableName === "messages") {
          memDbState.messages =
            preds.length > 0 ? memDbState.messages.filter((m) => !matchesPredicates(m, preds)) : [];
        } else if (tableName === "conversations") {
          memDbState.conversations =
            preds.length > 0 ? memDbState.conversations.filter((c) => !matchesPredicates(c, preds)) : [];
        }
        return Promise.resolve([]);
      },
    };
  },
}));

vi.mock("../db", () => ({
  getDb: vi.fn(async () => mockDb),
  getRawSql: vi.fn(() => null),
}));

import { appRouter } from "../routers";
import { ADMIN_EMAILS_LIST } from "../../shared/authRouting";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";
import {
  dispatchPostSaveMatchAndAlert,
  processWhatsAppMessage,
} from "../_core/jania/handlers/propertiesHandler";
import {
  buildGroup1MatchAlertPayload,
  registerGroup1MatchAlertSender,
  resetGroup1CommunityStateForTests,
} from "../_core/jania/group1CommunityService";
import * as llmModule from "../_core/llm";
import * as heuristicsModule from "../_core/jania/heuristics";
import * as matchingModule from "../_core/matching";
import * as visionModule from "../_core/jania/vision";
import * as storageModule from "../storage";
import { getActiveRequirementDraft } from "../_core/jania/requirementDraftService";
import { evaluateWebDeterministicSkills } from "../_core/jania/handlers/webChatService";
import {
  savePendingRequirementDraft,
  consumeReopenRequirementModalFlag,
  readPendingRequirementDraft,
  clearPendingRequirementDraft,
  type StorageLike,
} from "../../shared/requirementDraftStorage";
import { normalizeTemplateStyle } from "../../shared/propertyFichaTemplates";
import { invalidatePropertyGetByIdCache } from "../routers/properties";
import { invalidateAdminMatchesCache } from "../routers/janIA";
import { resolveOpenGraphMeta } from "../_core/ogMetaService";
import { getDynamicSitemapXml } from "../_core/seoService";
import {
  formatUserMatchCodesMessage,
  lookupUserMatchesAndFormatReply,
} from "../_core/jania/dmListingAndMatchService";

const fakeReqRes = { req: {} as any, res: {} as any };

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function callerFor(opts: {
  id?: number;
  role?: "user" | "agent" | "admin";
  email?: string;
  phone?: string | null;
} | null) {
  if (!opts) {
    return appRouter.createCaller({ ...fakeReqRes, user: null });
  }
  return appRouter.createCaller({
    ...fakeReqRes,
    user: {
      id: opts.id ?? 303,
      openId: `oid-${opts.id ?? 303}`,
      name: `Ficticio ${opts.role ?? "user"}`,
      email: opts.email ?? "ficticio@ejemplo.co",
      phone: opts.phone === undefined ? "573001112233" : opts.phone,
      role: opts.role ?? "user",
    } as any,
  });
}

async function expectTrpcErrorCode(promise: Promise<unknown>, expectedCode: string) {
  try {
    await promise;
    throw new Error(`Se esperaba TRPCError(${expectedCode}) pero la llamada tuvo éxito`);
  } catch (err: any) {
    expect(err).toBeInstanceOf(TRPCError);
    expect(err.code).toBe(expectedCode);
  }
}

describe("Etapa 1 — Pruebas Reales de Comportamiento Aislado ($0 COP, BD simulada y emisor simulado)", () => {
  beforeEach(() => {
    memDbState.nextConvId = 700;
    memDbState.nextMsgId = 900;
    memDbState.conversations = [
      {
        id: 701,
        userId: "303",
        sessionId: "sess-user-303",
        status: "active",
        lastMessage: "Presupuesto confidencial $500M",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 702,
        userId: "999",
        sessionId: "sess-user-999",
        status: "active",
        lastMessage: "Sesión de cuenta B",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    memDbState.messages = [
      {
        id: 901,
        conversationId: 701,
        role: "user",
        content: "Busco apartamento en Cedritos con $500M privados",
        messageType: "text",
        createdAt: new Date(),
      },
    ];
    memDbState.users = [
      {
        id: 202,
        name: "Agente Ficticio",
        email: "agente@ficticio.co",
        phone: "573001112233",
        role: "agent",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
        subdomain: "inmo-ficticia",
        customLogoUrl: null,
        themeConfig: {},
        activeTools: { qradorSmartSearch: { enabled: true, allowCollaborativeNetwork: true } },
      },
      {
        id: 777,
        name: "Titular Demanda 201",
        email: "titular777@ficticio.co",
        phone: "573009997777",
        role: "user",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
    ];
    memDbState.userSubscriptions = [];
    invalidatePropertyGetByIdCache();
    invalidateAdminMatchesCache();
    memDbState.properties = [
      {
        id: 101,
        agentId: 202,
        origenTipo: "web_portal_user",
        name: "Apartamento Cedritos Contacto 573109998861",
        description: "Escribir a contacto-secreto@ficticio.co",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Cedritos",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Cedritos",
        price: "480000000",
        rentPrice: null,
        areaTotal: "83",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        available: true,
        idUsuarioWhatsapp: "573109998861",
        nombreUsuarioWhatsapp: "Captador Secreto",
        rawText: "Vendo apto en Cedritos 83 m2 3 hab 2 baños, 1 garaje, balcón, cocina integral $480M tel 573109998861",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
    ];
    memDbState.requirements = [
      {
        id: 201,
        userId: 777,
        name: "Busco Apto Cedritos llamar 573109998877",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos · tel 311 222 3344",
        addressCity: "Bogotá, D.C.",
        addressLocality: "Usaquén",
        addressNeighborhood: "Cedritos wa.me/573112223344",
        presupuestoMin: "0",
        presupuestoMax: "500000000",
        areaMin: "80",
        habitacionesMin: 3,
        banosMin: 2,
        parqueaderosMin: 1,
        adminFeeMax: null,
        estratoDeseado: null,
        amobladoDeseado: false,
        caracteristicasDeseadas: {
          tipoExacto: "Apartamento",
          departamento: "Bogotá, D.C.",
          vereda: null,
          balconTerraza: "Con balcón",
          cocina: "Integral",
          otrasEspecificaciones: "Vista exterior, piso alto. WhatsApp https://wa.me/573109998877 o contacto-secreto@ficticio.co intl +1 305 555 0199",
          metadataInterna: { crmLeadId: "crm-secreto-99", comision: "privada" },
          notasLibres: "Llamar a 311 222 3344 o tel fijo 601 234 5678 / PBX 456 7890 o escribir a secreto@broker.co",
          contacto: "573109998877",
          anidado: { observaciones: "Directo al +57 310 999 8877 o t.me/brokersecreto jid 167108705018103@lid 573109998877@s.whatsapp.net" },
          lista: ["Info con 573112223344", "Piso alto con balcón"],
          privateFlyerUrls: ["https://ejemplo.co/flyer-secreto.jpg"],
        },
        rawText: "Busco apto en Cedritos Bogotá. 80 m², 3 alcobas, 2 baños y 1 garaje. Presupuesto $500M. contacto-secreto@ficticio.co tel +57 310 999 8877 lid 167108705018103",
        calificacion: "oro",
        status: "active",
        publishToReqStore: true,
        idUsuarioWhatsapp: "573109998877",
        nombreUsuarioWhatsapp: "Carlos Secreto",
        origenTipo: "web_portal_user",
        origenId: "portal-web-201",
        origenNombre: "Portal Web Ficticio",
        enlaceOrigen: "https://ejemplo.co/enlace-privado",
        anonymizedPublicSummary: "Contacto 573109998877",
        createdAt: new Date(),
        fechaUltimaPublicacion: new Date(),
      },
    ];
    memDbState.propertyMatches = [
      {
        id: 301,
        propertyId: 101,
        requirementId: 201,
        matchScore: "96.00",
        matchReason: "Coincidencia exacta · contactar a 573109998877 o correo@externo.co",
        matchExplanation: {
          positives: ["Cumple zona, área y presupuesto · broker@externo.co"],
          blockers: [],
          telefonoInterno: "573109998877",
        },
        status: "suggested",
        ownerConfirmed: false,
        seekerConfirmed: false,
        createdAt: new Date(),
      },
    ];
    memDbState.propertyImages = [];
    memDbState.requirementProposals = [];
  });

  afterEach(() => {
    registerGroup1MatchAlertSender(null);
    resetGroup1CommunityStateForTests();
    vi.restoreAllMocks();
    try {
      const testUploadPath = path.resolve(process.cwd(), "public/uploads/_test_stage1_safe.png");
      if (fs.existsSync(testUploadPath)) fs.unlinkSync(testUploadPath);
      const privateDir = path.resolve(process.cwd(), "private/jania-attachments");
      if (fs.existsSync(privateDir)) {
        for (const f of fs.readdirSync(privateDir)) {
          if (f.startsWith("_test_")) {
            fs.unlinkSync(path.join(privateDir, f));
          }
        }
      }
    } catch {}
  });

  it("1. Permisos y privacidad con caché caliente: todas las rutas admin devuelven FORBIDDEN a no-admins (incluido email listado sin rol admin) y /demandas no filtra contactos", async () => {
    const admin = callerFor({ id: 1, role: "admin", email: ADMIN_EMAILS_LIST[0] || "admin@vecygroup.com" });
    // Calentar cachés en RAM de getAllMatches y getAllRequirements
    const warmMatches = await admin.janIA.getAllMatches();
    const warmReqs = await admin.janIA.getAllRequirements();
    expect(await admin.janIA.getGroup1MatchAudit()).toEqual([]);
    expect(warmMatches.length).toBeGreaterThan(0);
    expect(warmReqs.length).toBeGreaterThan(0);

    const forbiddenCallers = [
      callerFor(null), // visitante
      callerFor({ id: 303, role: "user", email: "comprador@ejemplo.co" }),
      callerFor({ id: 202, role: "agent", email: "agente@ejemplo.co" }),
      // Cuenta en lista de correos pero cuyo rol real de servidor NO es admin
      callerFor({ id: 404, role: "user", email: ADMIN_EMAILS_LIST[0] || "eddu@vecy.co" }),
    ];

    for (const caller of forbiddenCallers) {
      await expectTrpcErrorCode(caller.janIA.getGroup1MatchAudit(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.getAllMatches(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.getAllRequirements(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.getAllConversations(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.getQrCode(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.updatePropertyDetails({ propertyId: 101, name: "Hack" }), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.updateRequirementDetails({ requirementId: 201, name: "Hack" }), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.recalculateMatchForPair({ propertyId: 101, requirementId: 201 }), "FORBIDDEN");
      await expectTrpcErrorCode(
        caller.janIA.recordMatchFeedback({ matchId: 301, propertyId: 101, requirementId: 201, action: "rechazado" }),
        "FORBIDDEN",
      );
      await expectTrpcErrorCode(
        caller.janIA.updatePropertyCommercialStatus({ propertyId: 101, status: "VENDIDO" }),
        "FORBIDDEN",
      );
      await expectTrpcErrorCode(caller.janIA.saveAdvisorContact({ phone: "573001112233", name: "X" }), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.adminMatchSearch({ query: "#M301" }), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.triggerDailyTip(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.triggerWeeklyReport(), "FORBIDDEN");
      await expectTrpcErrorCode(caller.janIA.triggerIdentityAndPredialAnnouncement({}), "FORBIDDEN");
      await expectTrpcErrorCode(
        caller.janIA.learnNewLexiconTerm({ terminoColoquial: "x", categoria: "y", conceptoCanonico: "z" }),
        "FORBIDDEN",
      );
      await expectTrpcErrorCode(
        caller.matching.quickMatchAdHoc({ rawText: "Busco apto en Cedritos", channel: "admin" }),
        "FORBIDDEN",
      );
    }

    // Verificar respuesta completa JSON de la consulta pública /demandas (listActiveRequirements)
    const visitor = callerFor(null);
    const publicReqs = await visitor.janIA.listActiveRequirements({ limit: 50 });
    expect(publicReqs.length).toBe(1);
    const serialized = JSON.stringify(publicReqs);
    expect(serialized).not.toContain("573109998877");
    expect(serialized).not.toContain("310 999 8877");
    expect(serialized).not.toContain("311 222 3344");
    expect(serialized).not.toContain("573112223344");
    expect(serialized).not.toContain("305 555 0199");
    expect(serialized).not.toContain("234 5678");
    expect(serialized).not.toContain("456 7890");
    expect(serialized).not.toContain("167108705018103");
    expect(serialized).not.toContain("@lid");
    expect(serialized).not.toContain("@s.whatsapp.net");
    expect(serialized).not.toContain("contacto-secreto@ficticio.co");
    expect(serialized).not.toContain("secreto@broker.co");
    expect(serialized).not.toContain("wa.me");
    expect(serialized).not.toContain("t.me/");
    expect(serialized).not.toContain("flyer-secreto.jpg");
    expect(serialized).not.toContain("privateFlyerUrls");
    expect(serialized).not.toContain("enlace-privado");
    // Solo campos inmobiliarios públicos necesarios (sin claves internas ni rawText)
    expect("userId" in publicReqs[0]).toBe(false);
    expect("idUsuarioWhatsapp" in publicReqs[0]).toBe(false);
    expect("enlaceOrigen" in publicReqs[0]).toBe(false);
    expect("origenNombre" in publicReqs[0]).toBe(false);
    expect("origenTipo" in publicReqs[0]).toBe(false);
    expect("origenId" in publicReqs[0]).toBe(false);
    expect("rawText" in publicReqs[0]).toBe(false);
    expect("publishToReqStore" in publicReqs[0]).toBe(false);
    expect("anonymizedPublicSummary" in publicReqs[0]).toBe(false);
    expect("calificacion" in publicReqs[0]).toBe(false);
    // Lista blanca estricta: excluye metadatos privados y claves no autorizadas, pero preserva características y filtros útiles
    expect(publicReqs[0].presupuestoMax).toBe("500000000");
    expect((publicReqs[0].caracteristicasDeseadas as any)?.tipoExacto).toBe("Apartamento");
    expect((publicReqs[0].caracteristicasDeseadas as any)?.departamento).toBe("Bogotá, D.C.");
    expect((publicReqs[0].caracteristicasDeseadas as any)?.balconTerraza).toBe("Con balcón");
    expect((publicReqs[0].caracteristicasDeseadas as any)?.cocina).toBe("Integral");
    expect((publicReqs[0].caracteristicasDeseadas as any)?.otrasEspecificaciones).toContain("Vista exterior, piso alto");
    expect("metadataInterna" in (publicReqs[0].caracteristicasDeseadas as any)).toBe(false);
    expect("notasLibres" in (publicReqs[0].caracteristicasDeseadas as any)).toBe(false);
    expect("contacto" in (publicReqs[0].caracteristicasDeseadas as any)).toBe(false);
    expect("anidado" in (publicReqs[0].caracteristicasDeseadas as any)).toBe(false);
    expect("lista" in (publicReqs[0].caracteristicasDeseadas as any)).toBe(false);
    expect(serialized).not.toContain("metadataInterna");
    expect(serialized).not.toContain("crm-secreto-99");
    expect(publicReqs[0].contactShielded).toBe(true);

    // Filtros útiles intactos sobre datos autorizados, y búsqueda ciega a metadatos privados omitidos
    const byTypeAndCity = await visitor.janIA.listActiveRequirements({
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá",
      search: "Cedritos",
      limit: 50,
    });
    expect(byTypeAndCity).toHaveLength(1);
    const byFeature = await visitor.janIA.listActiveRequirements({ search: "balcon", limit: 50 });
    expect(byFeature).toHaveLength(1);
    const byPrivateLeak = await visitor.janIA.listActiveRequirements({ search: "crm-secreto-99", limit: 50 });
    expect(byPrivateLeak).toHaveLength(0);
    const byPrivatePhone = await visitor.janIA.listActiveRequirements({ search: "311 222 3344", limit: 50 });
    expect(byPrivatePhone).toHaveLength(0);
  });

  it("2. Titularidad real persistida en ambos createRequirement (sin suplantar teléfono) y ciclo completo del borrador de login", async () => {
    const visitor = callerFor(null);
    await expectTrpcErrorCode(
      visitor.janIA.createRequirement({
        name: "Sin sesión",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        presupuestoMax: "500000000",
      }),
      "UNAUTHORIZED",
    );
    await expectTrpcErrorCode(
      visitor.matching.createRequirement({
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        presupuestoMax: "500000000",
      }),
      "UNAUTHORIZED",
    );
    expect(memDbState.requirements.length).toBe(1); // 0 inserciones de visitante

    // Usuario común SIN teléfono en su perfil intentando inyectar teléfono del formulario
    const userNoPhone = callerFor({ id: 303, role: "user", phone: null });
    const reqNoPhone = await userNoPhone.janIA.createRequirement({
      name: "Busco casa Cedritos usuario sin tel",
      tipoInmuebleDeseado: "house",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      presupuestoMax: "650000000",
      idUsuarioWhatsapp: "573999888777",
    });
    expect(reqNoPhone.userId).toBe(303);
    expect(reqNoPhone.idUsuarioWhatsapp).toBeNull();

    // Usuario común CON teléfono intentando inyectar otro teléfono vía matching.createRequirement
    const userWithPhone = callerFor({ id: 304, role: "user", phone: "573001112233" });
    const reqMatchingRes = await userWithPhone.matching.createRequirement({
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      presupuestoMax: "520000000",
      idUsuarioWhatsapp: "573999888777",
    });
    const insertedMatchingReq = memDbState.requirements.find((r) => r.id === reqMatchingRes.requirementId);
    expect(insertedMatchingReq.userId).toBe(304);
    expect(insertedMatchingReq.idUsuarioWhatsapp).toBe("573001112233");

    // Admin radicando demanda asistida sí puede registrar teléfono del solicitante
    const admin = callerFor({ id: 1, role: "admin", phone: "573166569719" });
    const reqAdmin = await admin.janIA.createRequirement({
      name: "Demanda asistida por admin",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      presupuestoMax: "700000000",
      idUsuarioWhatsapp: "573154443322",
    });
    expect(reqAdmin.userId).toBe(1);
    expect(reqAdmin.idUsuarioWhatsapp).toBe("573154443322");

    // Ciclo completo del borrador de login: guardar -> reabrir al volver -> restaurar -> publicar 1 vez y limpiar
    const storage = makeMemoryStorage();
    savePendingRequirementDraft(storage, {
      reqName: "Busco apto Chicó 90m2",
      reqPresupuestoMax: "650000000",
      reqCity: "Bogotá, D.C.",
      reqNeighborhood: "Chicó",
    });
    expect(consumeReopenRequirementModalFlag(storage)).toBe(true);
    expect(consumeReopenRequirementModalFlag(storage)).toBe(false);
    const restored = readPendingRequirementDraft(storage);
    expect(restored?.reqName).toBe("Busco apto Chicó 90m2");
    expect(restored?.reqPresupuestoMax).toBe("650000000");

    clearPendingRequirementDraft(storage);
    expect(readPendingRequirementDraft(storage)).toBeNull();
    expect(consumeReopenRequirementModalFlag(storage)).toBe(false);
  });

  it("3. Alertas de Grupo 1 con emisor simulado: 1 solo cruce, 1 sola alerta #M sin teléfonos, fallback y manejo de fallo", async () => {
    const mockMatches = [
      {
        id: 201,
        matchId: 888,
        score: 92,
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos",
        presupuestoMax: "500000000",
        idUsuarioWhatsapp: "573109998877",
      },
    ];

    const findPropSpy = vi.fn(async () => mockMatches);
    const findReqSpy = vi.fn(async () => [
      { ...mockMatches[0], id: 101, matchId: 889, score: 88, propertyType: "apartment", transactionType: "venta", price: "480000000" },
    ]);
    const alertSpy = vi.fn(async () => true);

    // 3.1 Ruta oferta (normal / fallback unificados) -> 1 cruce, 1 alerta
    const propRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: memDbState.properties[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
      deps: {
        findMatchesForProperty: findPropSpy,
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: alertSpy,
      },
    });
    expect(propRes).toEqual({ mode: "group1", matchesCount: 1, alertAttempted: true, alertSent: true });
    expect(findPropSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);

    // Verificar payload real de Grupo 1: incluye código #M888 y NO expone teléfono externo
    const payload = buildGroup1MatchAlertPayload({
      isProperty: true,
      savedRecord: memDbState.properties[0],
      matches: mockMatches,
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
    });
    expect(payload).not.toBeNull();
    expect(payload!.text).toContain("#M888");
    expect(payload!.text).not.toContain("573109998877");
    expect(payload!.text).toContain("+57 316 656 9719");

    // 3.2 Ruta demanda -> 1 cruce, 1 alerta
    findReqSpy.mockClear();
    alertSpy.mockClear();
    const reqRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: false,
      savedRecord: memDbState.requirements[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "Carlos Comprador",
      deps: {
        findMatchesForProperty: findPropSpy,
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: alertSpy,
      },
    });
    expect(reqRes).toEqual({ mode: "group1", matchesCount: 1, alertAttempted: true, alertSent: true });
    expect(findReqSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);

    // 3.3 Frontera exacta 84.99% / 85.00% / 85.01% en alertas Grupo 1
    const belowThresholdRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: memDbState.properties[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
      deps: {
        findMatchesForProperty: vi.fn(async () => [{ id: 201, matchId: 890, score: 84.99 }]),
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: vi.fn(async () => true),
      },
    });
    expect(belowThresholdRes).toEqual({ mode: "group1", matchesCount: 0, alertAttempted: false });

    const exactThresholdAlertSpy = vi.fn(async () => true);
    const exactThresholdRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: memDbState.properties[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
      deps: {
        findMatchesForProperty: vi.fn(async () => [{ id: 201, matchId: 891, score: 85.0 }]),
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: exactThresholdAlertSpy,
      },
    });
    expect(exactThresholdRes).toEqual({ mode: "group1", matchesCount: 1, alertAttempted: true, alertSent: true });
    expect(exactThresholdAlertSpy).toHaveBeenCalledTimes(1);

    const aboveThresholdAlertSpy = vi.fn(async () => true);
    const aboveThresholdRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: memDbState.properties[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
      deps: {
        findMatchesForProperty: vi.fn(async () => [{ id: 201, matchId: 892, score: 85.01 }]),
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: aboveThresholdAlertSpy,
      },
    });
    expect(aboveThresholdRes).toEqual({ mode: "group1", matchesCount: 1, alertAttempted: true, alertSent: true });
    expect(aboveThresholdAlertSpy).toHaveBeenCalledTimes(1);

    // 3.4 Fallo del emisor capturado sin romper ingesta
    const failedAlertRes = await dispatchPostSaveMatchAndAlert({
      isGroup: true,
      groupJid: VECY_OFFICIAL_GROUPS.grupo1.id,
      groupName: VECY_OFFICIAL_GROUPS.grupo1.name,
      isProperty: true,
      savedRecord: memDbState.properties[0],
      publisherJid: "573005556677@s.whatsapp.net",
      publisherName: "María Agente",
      deps: {
        findMatchesForProperty: findPropSpy,
        findMatchesForRequirement: findReqSpy,
        dispatchGroup1MatchAlert: vi.fn(async () => {
          throw new Error("Socket simulado caído");
        }),
      },
    });
    expect(failedAlertRes.alertAttempted).toBe(true);
    expect(failedAlertRes.alertError).toContain("Socket simulado caído");
  });

  it("4. Aplica el piso de la Mesa al buscador rápido privado del administrador", async () => {
    const { executeAdHocMatch } = await import("../_core/matchAdHocService");

    // Caso A: coincide y se presenta con el piso configurado para el administrador.
    const directRes = await executeAdHocMatch(
      "Busco apartamento en venta en Cedritos Bogotá mínimo 80 m2 3 habitaciones 2 baños 1 garaje hasta $500 millones",
      "admin",
    );
    expect(directRes.minMatchThreshold).toBe(80);
    expect(directRes.hasDirectMatch).toBe(true);
    expect(directRes.matches[0].score).toBeGreaterThanOrEqual(80);
    expect(directRes.matches[0].matchCategory).toBe("direct_match");
    expect(directRes.formattedText).toContain("Score ≥ 80%");

    // Caso B: una oferta con incompatibilidades se presenta como alternativa.
    memDbState.properties = [
      {
        ...memDbState.properties[0],
        id: 199,
        areaTotal: "60", // diferente al mínimo 80m2 => bloquea / baja puntaje
        bedrooms: 2,
        price: "550000000",
      },
    ];
    const altRes = await executeAdHocMatch(
      "Busco apartamento en venta en Cedritos Bogotá mínimo 80 m2 3 habitaciones 2 baños 1 garaje hasta $500 millones",
      "admin",
    );
    expect(altRes.hasDirectMatch).toBe(false);
    expect(altRes.formattedText).toContain("Opciones Alternativas (< 80%)");
    if (altRes.matches.length > 0) {
      expect(altRes.matches[0].matchCategory).toBe("alternative");
    }

    // Consistencia de plantillas: guardar alias heredados con updateBrandConfig normaliza al valor VECY canónico
    const agent = callerFor({ id: 202, role: "agent" });
    await agent.agent.updateBrandConfig({
      themeConfig: { templateStyle: "wasi-classic" },
      activeTools: { qradorSmartSearch: { enabled: true, allowCollaborativeNetwork: true } },
    });
    expect(memDbState.users[0].themeConfig.templateStyle).toBe("vecy-executive");
    expect(memDbState.users[0].activeTools.janiaSemanticSearch).toEqual({
      enabled: true,
      allowCollaborativeNetwork: true,
    });
    expect(memDbState.users[0].activeTools.qradorSmartSearch).toBeUndefined();

    await agent.agent.updateBrandConfig({
      themeConfig: { templateStyle: "netlify-glass" },
    });
    expect(memDbState.users[0].themeConfig.templateStyle).toBe("vecy-crystal");

    // Verificar que UnbrandedFicha usa normalizeTemplateStyle y VECY_TEMPLATE_OPTIONS sin dark-luxury en selector
    const fichaSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/UnbrandedFicha.tsx"),
      "utf8",
    );
    expect(fichaSrc).toContain("normalizeTemplateStyle");
    expect(fichaSrc).toContain("VECY_TEMPLATE_OPTIONS");
    expect(fichaSrc).not.toContain('<option value="dark-luxury">');
    expect(normalizeTemplateStyle("dark-luxury")).toBe("vecy-editorial");
  });

  it("5. Permisos y sanitización de janIA.getPropertyMatches: visitante/tercero bloqueados, titular sin teléfonos y admin completo", async () => {
    const visitor = callerFor(null);
    await expectTrpcErrorCode(visitor.janIA.getPropertyMatches({ requirementId: 201 }), "UNAUTHORIZED");

    const otherUser = callerFor({ id: 999, role: "user", email: "otro@ejemplo.co" });
    await expectTrpcErrorCode(otherUser.janIA.getPropertyMatches({ requirementId: 201 }), "FORBIDDEN");

    // El titular real (userId: 777 en memDbState.requirements[0]) puede consultar su propio match sin exposición de teléfonos/correos
    const owner = callerFor({ id: 777, role: "user", email: "titular@ejemplo.co" });
    const ownerMatches = await owner.janIA.getPropertyMatches({ requirementId: 201 });
    expect(ownerMatches.length).toBe(1);
    const ownerSerialized = JSON.stringify(ownerMatches);
    expect(ownerSerialized).not.toContain("573109998877");
    expect(ownerSerialized).not.toContain("correo@externo.co");
    expect(ownerSerialized).not.toContain("broker@externo.co");
    expect(ownerSerialized).not.toContain("telefonoInterno");

    // Administrador conserva acceso completo
    const admin = callerFor({ id: 1, role: "admin", email: ADMIN_EMAILS_LIST[0] || "admin@vecygroup.com" });
    const adminMatches = await admin.janIA.getPropertyMatches({ requirementId: 201 });
    expect(adminMatches.length).toBe(1);
    expect(adminMatches[0].matchScore).toBe("96.00");
  });

  it("6. Titularidad en conversaciones (getUserConversations, getConversationMessages, deleteConversation y guarda en chat)", async () => {
    const visitor = callerFor(null);
    await expectTrpcErrorCode(visitor.janIA.getUserConversations(), "UNAUTHORIZED");
    await expectTrpcErrorCode(visitor.janIA.getConversationMessages({ sessionId: "sess-user-303" }), "UNAUTHORIZED");
    await expectTrpcErrorCode(visitor.janIA.deleteConversation({ sessionId: "sess-user-303" }), "UNAUTHORIZED");

    // Usuario ajeno no puede leer, eliminar ni escribir sobre la sesión de 303
    const intruder = callerFor({ id: 999, role: "user", email: "intruso@ejemplo.co" });
    await expectTrpcErrorCode(intruder.janIA.getConversationMessages({ sessionId: "sess-user-303" }), "FORBIDDEN");
    await expectTrpcErrorCode(intruder.janIA.deleteConversation({ sessionId: "sess-user-303" }), "FORBIDDEN");
    await expectTrpcErrorCode(
      intruder.janIA.chat({ sessionId: "sess-user-303", message: "Intentando secuestrar sesión" }),
      "FORBIDDEN",
    );
    expect(memDbState.conversations.find((c) => c.id === 701)).toBeDefined();
    expect(memDbState.messages.length).toBe(1);

    // Visitante tampoco puede reutilizar un sessionId ya vinculado a una cuenta registrada
    await expectTrpcErrorCode(
      visitor.janIA.chat({ sessionId: "sess-user-303", message: "Intento anónimo" }),
      "FORBIDDEN",
    );

    // Admin sí puede leer la conversación para soporte, y el titular real puede listar, leer y eliminar la suya
    const admin = callerFor({ id: 1, role: "admin", email: ADMIN_EMAILS_LIST[0] || "admin@vecygroup.com" });
    const adminMsgs = await admin.janIA.getConversationMessages({ sessionId: "sess-user-303" });
    expect(adminMsgs.length).toBe(1);

    const owner = callerFor({ id: 303, role: "user", email: "titular303@ejemplo.co" });
    const ownerConvs = await owner.janIA.getUserConversations();
    expect(ownerConvs.length).toBe(1);
    expect(ownerConvs[0].sessionId).toBe("sess-user-303");

    const ownerMsgs = await owner.janIA.getConversationMessages({ sessionId: "sess-user-303" });
    expect(ownerMsgs.length).toBe(1);

    const delRes = await owner.janIA.deleteConversation({ sessionId: "sess-user-303" });
    expect(delRes.success).toBe(true);
    expect(memDbState.conversations.find((c) => c.id === 701)).toBeUndefined();
    expect(memDbState.conversations.find((c) => c.id === 702)).toBeDefined();
    expect(memDbState.messages.length).toBe(0);
  });

  it("7. Grupo 1: menciones sin teléfono de contraparte y las 4 rutas completas de alerta (normal/respaldo oferta y demanda) con emisor simulado", async () => {
    const sentPayloads: Array<{ groupId: string; text: string; mentions: string[]; matchCodes: string[] }> = [];
    const participants = [
      { id: "573005556677@s.whatsapp.net" },
      { id: "573134445566@s.whatsapp.net" },
    ];
    const bindSender = () => {
      registerGroup1MatchAlertSender(async (groupId, buildPayload) => {
        const built = buildPayload(participants);
        if (built) {
          sentPayloads.push({ groupId, ...built });
          return `match-demo-${sentPayloads.length}`;
        }
        return null;
      });
    };
    bindSender();

    const invokeLlmSpy = vi.spyOn(llmModule, "invokeLLM").mockRejectedValue(new Error("LLM offline simulado"));

    const matchingPartnerProp = {
      id: 101,
      name: "Apto Cedritos 90m2 3 hab · WhatsApp 573134445566",
      description: "Apartamento luminoso en Cedritos",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      addressCity: "Bogotá, D.C.",
      addressNeighborhood: "Cedritos",
      price: "480000000",
      rentPrice: null,
      areaTotal: "90",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      available: true,
      idUsuarioWhatsapp: "573134445566",
      nombreUsuarioWhatsapp: "Captador Contraparte",
      rawText: "Vendo apto Cedritos 90m2 3 hab 2 baños 1 garaje $480M tel 573134445566",
      createdAt: new Date(),
      fechaUltimaPublicacion: new Date(),
    };

    const matchingPartnerReq = {
      id: 201,
      userId: 777,
      name: "Busco apto Cedritos 90m2 · tel 573134445566",
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      addressCity: "Bogotá, D.C.",
      addressLocality: "Usaquén",
      addressNeighborhood: "Cedritos",
      presupuestoMin: "0",
      presupuestoMax: "500000000",
      areaMin: "90",
      habitacionesMin: 3,
      banosMin: 2,
      parqueaderosMin: 1,
      status: "active",
      idUsuarioWhatsapp: "573134445566",
      nombreUsuarioWhatsapp: "Buscador Contraparte",
      rawText: "Busco apartamento en compra en Cedritos Bogotá 90 m2 3 alcobas 2 baños 1 garaje hasta $500 millones",
      createdAt: new Date(),
      fechaUltimaPublicacion: new Date(),
    };

    const flushSetImmediate = async () => {
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setTimeout(r, 80));
    };

    // Ruta 1: Oferta normal vía processWhatsAppMessage (Fast-Path $0 COP -> motor TS real -> alerta Grupo 1)
    memDbState.properties = [];
    memDbState.requirements = [
      { ...matchingPartnerReq, origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      { ...matchingPartnerReq, id: 202, idUsuarioWhatsapp: "573000000046", origenId: "120363000000004200@g.us" },
    ];
    memDbState.propertyMatches = [];
    const observeCapture = vi.fn();
    const rNormalOffer = await processWhatsAppMessage(
      "VENDO apartamento en Cedritos Bogotá 90 m2 3 alcobas 2 baños 1 garaje $480 millones",
      "573005556677@s.whatsapp.net",
      "María Agente",
      false,
      [],
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id,
      VECY_OFFICIAL_GROUPS.grupo1.name,
      undefined,
      observeCapture,
    );
    await flushSetImmediate();
    expect(rNormalOffer.inserted).toBe(true);
    expect(observeCapture).toHaveBeenNthCalledWith(1, "property", rNormalOffer.savedId, { status: "pending" });
    expect(memDbState.propertyMatches.map(match => match.requirementId)).toEqual([201, 202]);
    const mixedOfferMatchIds = memDbState.propertyMatches.map(match => match.id);
    expect(observeCapture).toHaveBeenLastCalledWith("property", rNormalOffer.savedId, expect.objectContaining({
      status: "completed",
      matchIds: mixedOfferMatchIds,
    }));
    expect(sentPayloads[0].matchCodes).toEqual(mixedOfferMatchIds.map(id => `#M${id}`));
    expect(invokeLlmSpy).not.toHaveBeenCalled();

    // Ruta 2: Demanda normal vía processWhatsAppMessage (Fast-Path $0 COP -> motor TS real -> alerta Grupo 1)
    memDbState.properties = [
      { ...matchingPartnerProp, origenId: VECY_OFFICIAL_GROUPS.grupo1.id },
      { ...matchingPartnerProp, id: 102, idUsuarioWhatsapp: "573000000046", origenId: "120363000000004200@g.us" },
    ];
    memDbState.requirements = [];
    memDbState.propertyMatches = [];
    const rNormalDemand = await processWhatsAppMessage(
      "BUSCO apartamento en compra en Cedritos Bogotá 90 m2 3 alcobas 2 baños 1 garaje presupuesto $500 millones",
      "573005556677@s.whatsapp.net",
      "María Agente",
      false,
      [],
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id,
      VECY_OFFICIAL_GROUPS.grupo1.name,
    );
    await flushSetImmediate();
    expect(rNormalDemand.inserted).toBe(true);
    expect(memDbState.propertyMatches.map(match => match.propertyId)).toEqual([101, 102]);
    expect(sentPayloads[1].matchCodes).toEqual(memDbState.propertyMatches.map(match => `#M${match.id}`));
    expect(invokeLlmSpy).not.toHaveBeenCalled();

    // Ruta 3: Oferta respaldo vía processWhatsAppMessage (salta Fast-Path -> LLM falla -> bloque catch -> motor TS real -> alerta Grupo 1)
    resetGroup1CommunityStateForTests();
    bindSender();
    memDbState.properties = [];
    memDbState.requirements = [{ ...matchingPartnerReq }];
    memDbState.propertyMatches = [];
    const rFallbackOffer = await processWhatsAppMessage(
      "OFREZCO duplex en Cedritos Bogotá 90 m2 3 alcobas 2 baños 1 garaje $480 millones",
      "573005556677@s.whatsapp.net",
      "María Agente",
      false,
      [],
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id,
      VECY_OFFICIAL_GROUPS.grupo1.name,
    );
    await flushSetImmediate();
    expect(rFallbackOffer.inserted).toBe(true);
    expect(invokeLlmSpy).toHaveBeenCalledTimes(1);

    // Ruta 4: Demanda elegible por vía de respaldo (punta a punta desde entrada hasta emisor simulado, SIN activar manualmente ni llamar despachador aparte)
    resetGroup1CommunityStateForTests();
    bindSender();
    memDbState.properties = [{ ...matchingPartnerProp }];
    memDbState.requirements = [];
    memDbState.propertyMatches = [];
    const debounceLogMessages: string[] = [];
    const origConsoleLog = console.log;
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: any[]) => {
      const line = args.map((a) => String(a)).join(" ");
      if (line.includes("[MATCHING-DEBOUNCE]")) {
        debounceLogMessages.push(line);
      }
      return origConsoleLog.apply(console, args);
    });

    const rFallbackDemand = await processWhatsAppMessage(
      "Me piden duplex para adquirir en Cedritos Bogotá 90 m2 3 alcobas 2 baños 1 garaje presupuesto $500 millones",
      "573005556677@s.whatsapp.net",
      "María Agente",
      false,
      [],
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id,
      VECY_OFFICIAL_GROUPS.grupo1.name,
    );
    await flushSetImmediate();
    logSpy.mockRestore();

    expect(rFallbackDemand.inserted).toBe(true);
    expect(invokeLlmSpy).toHaveBeenCalledTimes(2);
    expect(memDbState.requirements.length).toBe(1);
    expect(memDbState.requirements[0].status).toBe("active");
    expect(memDbState.requirements[0].presupuestoMax).toBe("500000000");
    expect(memDbState.propertyMatches.length).toBe(1);
    expect(Number(memDbState.propertyMatches[0].matchScore)).toBeGreaterThanOrEqual(85);
    expect(debounceLogMessages).toHaveLength(0);

    // Las 4 rutas deben haber emitido 4 alertas consolidadas #M... con mención azul solo al publicador y cero teléfonos de contraparte
    expect(sentPayloads).toHaveLength(4);
    for (const sent of sentPayloads) {
      expect(sent.groupId).toBe(VECY_OFFICIAL_GROUPS.grupo1.id);
      expect(sent.matchCodes.length).toBeGreaterThanOrEqual(1);
      expect(sent.text).toContain("@573005556677");
      expect(sent.text).toContain("Contraparte verificada en Red VECY");
      expect(sent.text).not.toContain("573134445566");
      expect(sent.text).not.toContain("@573134445566");
      expect(sent.text).toContain("+57 316 656 9719");
      expect(sent.mentions).toEqual(["573005556677@s.whatsapp.net"]);
    }
  });

  it("devuelve el seguimiento de todas las fichas de un mensaje compuesto", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const observeCapture = vi.fn();
    const result = await processWhatsAppMessage(
      "VENDO apartamento en Chapinero Bogotá 90 m2 3 alcobas 2 baños 1 garaje $480 millones\n\n---\n\nVENDO casa en Cedritos Bogotá 130 m2 4 alcobas 3 baños 2 garajes $850 millones",
      "573000000017@s.whatsapp.net", "Captador ficticio", false, [],
      undefined, undefined, true, undefined, undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id, VECY_OFFICIAL_GROUPS.grupo1.name, undefined, observeCapture,
    );
    expect(memDbState.properties).toHaveLength(2);
    const ids = memDbState.properties.map(property => property.id);
    expect(result.captureItems).toEqual(ids.map(listingId => ({
      kind: "property", status: "saved", listingId,
    })));
    await vi.waitFor(() => {
      for (const id of ids) {
        expect(observeCapture).toHaveBeenCalledWith("property", id, {
          status: "completed", matchIds: [],
        });
      }
    });
  });

  it("separa ofertas del mismo asesor y sector cuando las referencias del portal son distintas", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    vi.spyOn(heuristicsModule, "scrapeUrlWithBypass").mockResolvedValue("");

    const publish = (listingId: string, price: string, area: number, extras: string = "6 Baños\n3 Garajes") => processWhatsAppMessage(
      `Vendo casa en Yerbabuena, Sopó.\nPrecio de venta: $${price}\n${area} M2\n4 Alcobas\n${extras}\nhttps://info.wasi.co/casa-venta-yerbabuena-sopo/${listingId}?shared=whatsapp`,
      "573000000013@s.whatsapp.net",
      "Captador ficticio",
      false,
      [],
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id,
      VECY_OFFICIAL_GROUPS.grupo1.name,
    );

    const first = await publish("90002011", "3.800.000.000", 2000);
    const second = await publish("90002012", "2.500.000.000", 2055);
    const repeated = await publish("90002011", "3.750.000.000", 1950, "5 Baños");
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(first.savedId).toBeDefined();
    expect(second.savedId).toBeDefined();
    expect(first.savedId).not.toBe(second.savedId);
    expect(repeated.savedId).toBe(first.savedId);
    expect(memDbState.properties).toHaveLength(2);
    expect(memDbState.properties).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.savedId, canonicalExternalId: "WASI:90002011", price: "3750000000", areaTotal: "1950", bathrooms: 5, garages: null, republicacionesCount: 1 }),
      expect.objectContaining({ id: second.savedId, canonicalExternalId: "WASI:90002012", price: "2500000000", republicacionesCount: 0 }),
    ]));
  });

  it("guarda la ficha de un enlace con sus características y conserva el enlace original", async () => {
    const groupId = "120363000000004200@g.us";
    memDbState.properties = [{
      id: 741, name: "Propiedad anterior", rawText: "Venta de bodega en Cota.",
      propertyType: "warehouse", idUsuarioWhatsapp: "573000000042", origenId: groupId,
      available: true, createdAt: new Date(),
    }];
    memDbState.requirements = [];
    const url = "https://info.wasi.co/casa-venta-yerbabuena-sopo/90002510";
    const listingText = "Vendo casa en Yerbabuena, Sopó. Precio de venta: $850 millones. Área privada 140 m², área total 160 m², 3 alcobas, 2 baños, 2 garajes. Tiene calefacción por piso radiante.";
    vi.spyOn(heuristicsModule, "scrapeUrlWithBypass").mockResolvedValue(listingText);

    const result = await processWhatsAppMessage(
      url, "573000000042@s.whatsapp.net", "Captador ficticio", false, [],
      undefined, undefined, true, undefined, undefined,
      groupId, "Grupo externo ficticio",
    );

    expect(result.savedId).toBeDefined();
    expect(memDbState.properties).toEqual([
      expect.objectContaining({ id: 741, rawText: "Venta de bodega en Cota." }),
      expect.objectContaining({
        id: result.savedId,
        rawText: expect.stringContaining("calefacción por piso radiante"),
        externalUrl: url,
        price: "850000000",
        areaTotal: "160",
        areaPrivate: "140",
        bedrooms: 3,
      }),
    ]);
  });

  it("mantiene dos demandas escritas del mismo asesor y barrio cuando cambian los criterios", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const publish = (criteria: string) => processWhatsAppMessage(
      `Busco apartamento en compra en Cedritos Bogotá ${criteria}`,
      "573000000045@s.whatsapp.net", "Colega ficticio", false, [],
      undefined, undefined, true, undefined, undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id, VECY_OFFICIAL_GROUPS.grupo1.name,
    );

    const first = await publish("85 m² 2 alcobas 2 baños 1 garaje hasta $550 millones");
    const second = await publish("120 m² 3 alcobas 3 baños 2 garajes hasta $920 millones");
    expect(first.savedId).toBeDefined();
    expect(second.savedId).toBeDefined();
    expect(second.savedId).not.toBe(first.savedId);
    expect(memDbState.requirements).toEqual([
      expect.objectContaining({ id: first.savedId, presupuestoMax: "550000000", habitacionesMin: 2 }),
      expect.objectContaining({ id: second.savedId, presupuestoMax: "920000000", habitacionesMin: 3 }),
    ]);
  });

  it.each([
    ["ruta directa", "BUSCO EN ARRIENDO\nOficinas entre", false],
    ["ruta de respaldo", "Me piden dúplex en arriendo. Área entre", true],
  ] as const)("conserva el ID de una demanda de arriendo incompleta en la %s", async (_route, start, useFallback) => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const observeCapture = vi.fn();
    const source = `${start} 80 y 150 metros\nPresupuesto 5 mm y 10 mm\nSector: NORTH POINT\nURGENTE PARA VER EL 28 de diciembre.`;
    const invokeLlm = vi.spyOn(llmModule, "invokeLLM").mockRejectedValue(new Error("Proveedor simulado no disponible"));
    const result = await processWhatsAppMessage(
      source, "573000000045@s.whatsapp.net", "Colega ficticio", false, [],
      undefined, undefined, true, undefined, undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id, VECY_OFFICIAL_GROUPS.grupo1.name, undefined, observeCapture,
    );

    expect(memDbState.requirements).toEqual([expect.objectContaining({
      rawText: source, areaMin: "80", presupuestoMin: "5000000", presupuestoMax: "10000000",
      caracteristicasDeseadas: expect.objectContaining({ areaMax: 150 }), status: "expired",
    })]);
    expect(result).toMatchObject({
      inserted: false, missingFields: ["Aclaración de cuota de administración"],
      captureItems: [{ kind: "requirement", listingId: memDbState.requirements[0].id, status: "incomplete", missingCount: 1 }],
    });
    expect(observeCapture).not.toHaveBeenCalled();
    expect(invokeLlm).toHaveBeenCalledTimes(Number(useFallback));
  });

  it.each([
    { classification: "INMUEBLE", text: "Vendo casa en Cedritos, Bogotá por $840 millones. Área 150 m², 3 habitaciones, 2 baños y 1 garaje.", detail: "Incluye aspiración central." },
    { classification: "REQUERIMIENTO", text: "Busco casa en Cedritos, Bogotá para compra hasta $860 millones. Área mínima 140 m², 3 habitaciones, 2 baños y 1 garaje.", detail: "Se aceptan mascotas de raza grande." },
  ] as const)("registra el flyer de $classification junto con las condiciones del texto adjunto", async ({ classification, text, detail }) => {
    memDbState.properties = [];
    memDbState.requirements = [];
    vi.spyOn(storageModule, "storagePut").mockResolvedValue({ key: "test/flyer.jpg", url: "/test/flyer.jpg" });

    const result = await processWhatsAppMessage(
      detail, "573000000043@s.whatsapp.net", "Colega ficticio", true, [],
      undefined, "Zmx5ZXI=", true, undefined, undefined,
      VECY_OFFICIAL_GROUPS.grupo1.id, VECY_OFFICIAL_GROUPS.grupo1.name,
      {
        classification, transactionType: "venta", propertyType: "house", isFlyerOrBanner: true,
        flyerVerbatimText: text, detalles: ["Garaje con acceso cubierto."], city: "Bogotá", zone: "Cedritos",
        area: 150, areaMin: 140, areaPrivate: 120, bedrooms: 3, bathrooms: 2, garages: 1,
        ...(classification === "INMUEBLE" ? { price: 840000000 } : { presupuestoMax: 860000000 }),
      },
    );
    const isOffer = classification === "INMUEBLE";
    const rows = isOffer ? memDbState.properties : memDbState.requirements;
    expect(result.savedId).toBeDefined();
    expect(rows).toEqual([expect.objectContaining({
      id: result.savedId,
      [isOffer ? "amenities" : "caracteristicasDeseadas"]: expect.objectContaining({
        detalles: ["Garaje con acceso cubierto."],
        privateFlyerUrls: ["/test/flyer.jpg"],
      }),
    })]);
    expect(rows[0].rawText).toContain(detail);
    expect(rows[0].rawText).toContain(text);
    expect(Number(rows[0][isOffer ? "areaPrivate" : "areaMin"])).toBe(isOffer ? 120 : 140);
  });

  it("guarda una oferta PDF sin texto adjunto y omite un PDF vacío de datos inmobiliarios", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const pdf = "JVBERi0xLjQ=";
    const documentText = "Vendo apartamento en Cedritos, Bogotá. Precio: $880 millones. Área total 105 m², área privada 94 m². 3 alcobas, 2 baños, 2 garajes. Ventanas termoacústicas.";
    vi.spyOn(storageModule, "storagePut").mockResolvedValue({ key: "test/ficha.pdf", url: "/test/ficha.pdf" });
    const llm = vi.spyOn(llmModule, "invokeLLM")
      .mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({
        classification: "INMUEBLE", response: "", documentVerbatimText: documentText,
        extractedData: {
          propertyType: "apartment", transactionType: "venta", city: "Bogotá", zone: "Cedritos",
          price: 880000000, areaTotal: 105, areaPrivate: 94, detalles: ["Ventanas termoacústicas."],
        },
      }) } }] } as any)
      .mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({
        classification: "INMUEBLE", response: "", extractedData: {},
      }) } }] } as any);
    const publishPdf = () => processWhatsAppMessage(
      "", "573000000044@s.whatsapp.net", "Captador ficticio", true, [],
      undefined, undefined, true, pdf, "application/pdf",
      "120363000000004200@g.us", "Grupo externo ficticio",
    );

    const result = await publishPdf();
    expect(llm).toHaveBeenCalledWith(expect.objectContaining({ pdfBuffer: pdf, pdfMimeType: "application/pdf" }));
    expect(result.savedId).toBeDefined();
    expect(memDbState.properties).toEqual([expect.objectContaining({
      id: result.savedId, rawText: documentText, areaTotal: "105", enlaceOrigen: "/test/ficha.pdf",
      amenities: expect.objectContaining({ detalles: ["Ventanas termoacústicas."] }),
    })]);
    expect(Number(memDbState.properties[0].areaPrivate)).toBe(94);

    const emptyResult = await publishPdf();
    expect(emptyResult.savedId).toBeUndefined();
    expect(memDbState.properties).toHaveLength(1);
    expect(memDbState.requirements).toHaveLength(0);
  });

  it("reemplaza el requerimiento con el documento actualizado del mismo asesor", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const url = "/test/requerimiento-vigente.pdf";
    vi.spyOn(storageModule, "storagePut").mockResolvedValue({ key: "test/requerimiento-vigente.pdf", url });
    const llm = vi.spyOn(llmModule, "invokeLLM");
    const publish = (budget: number, area: number, extras = "") => {
      const rawText = `Busco apartamento para compra en Cedritos Bogotá. Presupuesto: $${budget.toLocaleString("es-CO")}. Mínimo ${area} m². 3 alcobas. ${extras}`;
      llm.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({
        classification: "REQUERIMIENTO", response: "", documentVerbatimText: rawText,
        extractedData: {
          propertyType: "apartment", transactionType: "venta", city: "Bogotá", zone: "Cedritos",
          presupuestoMax: budget, area, bedrooms: 3, ...(extras ? { bathrooms: 3 } : {}),
        },
      }) } }] } as any);
      return processWhatsAppMessage(
        "", "573000000054@s.whatsapp.net", "Colega ficticio", true, [], undefined, undefined,
        true, "JVBERi0xLjQ=", "application/pdf", "120363000000004200@g.us", "Grupo externo ficticio",
      );
    };

    const first = await publish(580_000_000, 92, "3 baños. Ascensor indispensable.");
    const updated = await publish(620_000_000, 97);
    expect(first.savedId).toBeDefined();
    expect(updated.savedId).toBe(first.savedId);
    expect(memDbState.requirements).toHaveLength(1);
    expect(memDbState.requirements[0]).toMatchObject({
      id: first.savedId, presupuestoMax: "620000000", areaMin: "97", banosMin: null,
      rawText: expect.stringContaining("Mínimo 97 m²"), republicacionesCount: 1,
    });
    expect(memDbState.requirements[0].rawText).not.toContain("Ascensor");
  });

  it("pide un solo dato de un PDF parcial y retoma la revisión en la conversación web", async () => {
    const userId = "web-session-revision-pdf-ficticio";
    memDbState.properties = [];
    memDbState.requirements = [];
    const documentText = "Busco apartamento para compra en Cedritos, Bogotá. Presupuesto hasta $580 millones. 3 alcobas. Ascensor indispensable.";
    vi.spyOn(llmModule, "invokeLLM").mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({
      classification: "REQUERIMIENTO", response: "", documentVerbatimText: documentText,
      extractedData: { propertyType: "apartment", transactionType: "venta", city: "Bogotá", zone: "Cedritos", presupuestoMax: 580000000, bedrooms: 3 },
    }) } }] } as any);

    const result = await processWhatsAppMessage(
      "", userId, "Colega ficticio", true, [], undefined, undefined, false,
      "JVBERi0xLjQ=", "application/pdf", undefined, undefined, undefined, undefined, { reviewBeforeSave: true },
    );
    expect(result.listingClarification).toContain("en el PDF");
    expect(result.listingClarification).toContain("Cedritos");
    expect(result.listingClarification).toContain("área mínima");
    expect(result.listingClarification?.match(/¿/g)).toHaveLength(1);
    expect(result.savedId).toBeUndefined();
    expect(memDbState.requirements).toHaveLength(0);

    const reply = await evaluateWebDeterministicSkills({ userId, message: "Ya está en el PDF", hasActiveHistory: false });
    expect(reply.replyText).toContain("confirmes ese dato");
    expect((await getActiveRequirementDraft(userId))?.areaMin).toBeUndefined();

    const next = await evaluateWebDeterministicSkills({ userId, message: "Mínimo 95 m²", hasActiveHistory: true });
    expect(next.replyText).toContain("otra condición indispensable");
    expect(next.replyText).not.toContain("ascensor");
    expect(next.replyText?.match(/¿/g)).toHaveLength(1);
    expect(await getActiveRequirementDraft(userId)).toMatchObject({ areaMin: 95, budgetMax: 580000000, originalSourceText: expect.stringContaining("Ascensor indispensable") });

    await evaluateWebDeterministicSkills({ userId, message: "Así está bien", hasActiveHistory: true });
    expect(memDbState.requirements).toEqual([expect.objectContaining({
      areaMin: "95", presupuestoMax: "580000000", rawText: expect.stringContaining("Ascensor indispensable"),
    })]);
  });

  it("pide el texto de un enlace ilegible en privado sin asociarlo a otro inmueble", async () => {
    vi.spyOn(heuristicsModule, "scrapeUrlWithBypass").mockResolvedValue("");
    const result = await processWhatsAppMessage(
      "https://info.wasi.co/casa-venta-cedritos/90002019", "573000000049@s.whatsapp.net", "Colega ficticio", false, [],
      undefined, undefined, false, undefined, undefined, undefined, undefined, undefined, undefined, { reviewBeforeSave: true },
    );
    expect(result.listingClarification).toContain("No pude leer la ficha desde ese enlace");
    expect(result.listingClarification?.match(/¿/g)).toHaveLength(1);
    expect(result.inserted).toBe(false);
  });

  it("reconoce los datos del flyer y pide el precio solo en el chat privado", async () => {
    memDbState.properties = [];
    memDbState.requirements = [];
    const flyer = {
      isFlyerOrBanner: true, classification: "INMUEBLE" as const,
      transactionType: "venta" as const, propertyType: "apartment",
      city: "Bogotá", zone: "Cedritos", area: 108, bedrooms: 3,
      flyerVerbatimText: "Vendo apartamento en Cedritos, Bogotá. Área 108 m². 3 alcobas. Con balcón.",
    };
    const privateResult = await processWhatsAppMessage(
      "", "573000000052@s.whatsapp.net", "Colega ficticio", true, [], undefined, "Zmx5ZXI=", false,
      undefined, undefined, undefined, undefined, flyer, undefined, { reviewBeforeSave: true },
    );
    expect(privateResult.listingClarification).toContain("en la imagen");
    expect(privateResult.listingClarification).toContain("Cedritos");
    expect(privateResult.listingClarification).toContain("precio de venta");
    expect(privateResult.listingClarification?.match(/¿/g)).toHaveLength(1);
    expect(memDbState.properties).toHaveLength(0);

    vi.spyOn(storageModule, "storagePut").mockResolvedValue({ key: "test/flyer.jpg", url: "/test/flyer.jpg" });
    const groupResult = await processWhatsAppMessage(
      "", "573000000053@s.whatsapp.net", "Colega ficticio", true, [], undefined, "Zmx5ZXI=", true,
      undefined, undefined, "120363000000004200@g.us", "Grupo externo ficticio", flyer, undefined, { reviewBeforeSave: true },
    );
    expect(groupResult.listingClarification).toBeUndefined();
    expect(groupResult.response).toBe("");
    expect(groupResult.shouldSendDM).toBe(false);
  });

  it("8. Adjuntos privados de JanIA con dos cuentas ficticias: protege acceso al archivo, analyzeFile y chat.photoUrls", async () => {
    const {
      getPrivateAttachmentsDir,
      writePrivateAttachmentMeta,
      authorizePrivateAttachmentAccess,
      isAllowedWebUploadFile,
    } = await import("../_core/jania/handlers/webChatService");

    const privateDir = getPrivateAttachmentsDir();
    const png1x1 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );

    // Adjunto privado de Cuenta A (id: 303), adjunto sin metadatos (fail-closed) y adjunto anónimo (sess-anon-a)
    fs.writeFileSync(path.join(privateDir, "_test_owner_a.png"), png1x1);
    writePrivateAttachmentMeta("_test_owner_a.png", {
      ownerUserId: "303",
      sessionId: "sess-user-303",
      originalName: "escritura.png",
      mimeType: "image/png",
    });

    fs.writeFileSync(path.join(privateDir, "_test_no_meta.png"), png1x1);

    fs.writeFileSync(path.join(privateDir, "_test_anon_a.png"), png1x1);
    writePrivateAttachmentMeta("_test_anon_a.png", {
      ownerUserId: null,
      sessionId: "sess-anon-a",
      originalName: "plano.png",
      mimeType: "image/png",
    });

    expect(isAllowedWebUploadFile("foto.png", "image/png")).toBe(true);
    expect(isAllowedWebUploadFile("ficha.pdf", "application/pdf")).toBe(true);
    expect(isAllowedWebUploadFile("payload.html", "text/html")).toBe(false);
    expect(isAllowedWebUploadFile("malware.sh", "application/x-sh")).toBe(false);

    // 1. Autorización directa del archivo privado (misma función que GET /api/janIA/attachments/:filename)
    const ownerUser = { id: 303, role: "user" };
    const accountBUser = { id: 999, role: "user" };
    const adminUser = { id: 1, role: "admin" };

    expect(
      authorizePrivateAttachmentAccess({
        fileUrl: "/api/janIA/attachments/_test_owner_a.png",
        user: ownerUser,
        sessionId: "sess-user-303",
      }).authorized,
    ).toBe(true);
    expect(
      authorizePrivateAttachmentAccess({
        fileUrl: "/api/janIA/attachments/_test_owner_a.png",
        user: adminUser,
      }).authorized,
    ).toBe(true);

    const accBDenied = authorizePrivateAttachmentAccess({
      fileUrl: "/api/janIA/attachments/_test_owner_a.png",
      user: accountBUser,
      sessionId: "sess-user-999",
    });
    expect(accBDenied.authorized).toBe(false);
    if (!accBDenied.authorized) {
      expect(accBDenied.statusCode).toBe(403);
      expect(accBDenied.reason).toBe("forbidden");
    }

    const visitorDenied = authorizePrivateAttachmentAccess({
      fileUrl: "/api/janIA/attachments/_test_owner_a.png",
      user: null,
      sessionId: "sess-user-303",
    });
    expect(visitorDenied.authorized).toBe(false);
    if (!visitorDenied.authorized) {
      expect(visitorDenied.statusCode).toBe(401);
      expect(visitorDenied.reason).toBe("unauthenticated");
    }

    const missingMetaDenied = authorizePrivateAttachmentAccess({
      fileUrl: "/api/janIA/attachments/_test_no_meta.png",
      user: ownerUser,
    });
    expect(missingMetaDenied.authorized).toBe(false);
    if (!missingMetaDenied.authorized) {
      expect(missingMetaDenied.statusCode).toBe(403);
      expect(missingMetaDenied.reason).toBe("missing_meta");
    }

    expect(
      authorizePrivateAttachmentAccess({
        fileUrl: "/api/janIA/attachments/_test_anon_a.png",
        user: null,
        sessionId: "sess-anon-a",
      }).authorized,
    ).toBe(true);
    expect(
      authorizePrivateAttachmentAccess({
        fileUrl: "/api/janIA/attachments/_test_anon_a.png",
        user: accountBUser,
        sessionId: "sess-user-999",
      }).authorized,
    ).toBe(false);

    // 2. Autorización en endpoints tRPC con dos cuentas ficticias (Cuenta A id=303 vs Cuenta B id=999)
    const visitor = callerFor(null);
    const accountB = callerFor({ id: 999, role: "user", email: "cuentab@ejemplo.co" });
    const accountA = callerFor({ id: 303, role: "user", email: "cuentaa@ejemplo.co" });

    // Cuenta B NO puede acceder al adjunto privado de Cuenta A ni desde SU PROPIA conversación (sess-user-999)
    await expectTrpcErrorCode(
      accountB.janIA.analyzeFile({
        sessionId: "sess-user-999",
        fileUrl: "/api/janIA/attachments/_test_owner_a.png",
        fileType: "image/png",
      }),
      "FORBIDDEN",
    );
    // Cuenta B NO puede usar el adjunto privado de Cuenta A en chat.photoUrls
    await expectTrpcErrorCode(
      accountB.janIA.chat({
        sessionId: "sess-user-999",
        message: "Usa la foto privada ajena",
        photoUrls: ["/api/janIA/attachments/_test_owner_a.png"],
      }),
      "FORBIDDEN",
    );
    // Cuenta B y Visitante NO pueden adjuntar en la conversación de Cuenta A (sess-user-303)
    await expectTrpcErrorCode(
      accountB.janIA.analyzeFile({
        sessionId: "sess-user-303",
        fileUrl: "/api/janIA/attachments/_test_owner_a.png",
        fileType: "image/png",
      }),
      "FORBIDDEN",
    );
    await expectTrpcErrorCode(
      visitor.janIA.analyzeFile({
        sessionId: "sess-anon-nueva-sin-dueno",
        fileUrl: "/api/janIA/attachments/_test_owner_a.png",
        fileType: "image/png",
      }),
      "UNAUTHORIZED",
    );
    expect(memDbState.messages.length).toBe(1);

    // Rutas externas, SSRF y path traversal bloqueadas
    await expectTrpcErrorCode(
      accountA.janIA.analyzeFile({
        sessionId: "sess-user-303",
        fileUrl: "http://169.254.169.254/latest/meta-data/",
        fileType: "image/png",
      }),
      "BAD_REQUEST",
    );
    await expectTrpcErrorCode(
      accountA.janIA.analyzeFile({
        sessionId: "sess-user-303",
        fileUrl: "/api/janIA/attachments/../../package.json",
        fileType: "application/json",
      }),
      "BAD_REQUEST",
    );

    // 3. Flujo legítimo de Cuenta A con su propio adjunto privado y de Visitante con su adjunto anónimo
    vi.spyOn(visionModule, "extractFlyerVisionSafely").mockResolvedValue(null);
    vi.spyOn(llmModule, "invokeLLM").mockRejectedValue(new Error("LLM offline simulado"));

    const ownerOk = await accountA.janIA.analyzeFile({
      sessionId: "sess-user-303",
      fileUrl: "/api/janIA/attachments/_test_owner_a.png",
      fileType: "image/png",
    });
    expect(typeof ownerOk.analysis).toBe("string");
    expect(memDbState.messages.length).toBe(3);
    expect(memDbState.messages[1].metadata?.attachments).toEqual(["/api/janIA/attachments/_test_owner_a.png"]);

    const anonOk = await visitor.janIA.analyzeFile({
      sessionId: "sess-anon-a",
      fileUrl: "/api/janIA/attachments/_test_anon_a.png",
      fileType: "image/png",
    });
    expect(typeof anonOk.analysis).toBe("string");
  });

  it("9. Regla de visibilidad pública VECY + Plan Recomendado (inmobiliaria_growth) y modo solo códigos #M... de JanIA con 4 tipos ficticios", async () => {
    const now = new Date();
    const futureDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const pastDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

    // 4 cuentas ficticias:
    // - 900: Administrador / Oficial VECY
    // - 901: Agente con plan Recomendado (inmobiliaria_growth) ACTIVO
    // - 902: Agente con plan básico (agente_pro), SIN Recomendado
    // - 903: Agente con suscripción Recomendado VENCIDA
    memDbState.users = [
      {
        id: 900,
        name: "Admin VECY Ficticio",
        email: ADMIN_EMAILS_LIST[0] || "admin-ficticio@vecy.co",
        phone: "573166569719",
        role: "admin",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 901,
        name: "Agente Recomendado Ficticio",
        email: "recomendado@ficticio.co",
        phone: "573001009901",
        role: "agent",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
        subdomain: "aliado-recomendado",
        themeConfig: {},
        activeTools: { qradorSmartSearch: { enabled: true, allowCollaborativeNetwork: true } },
      },
      {
        id: 902,
        name: "Agente Pro Sin Recomendado",
        email: "sinrecomendado@ficticio.co",
        phone: "573001009902",
        role: "agent",
        planCode: "agente_pro",
        subscriptionStatus: "active",
        subdomain: "aliado-sin-rec",
        themeConfig: {},
      },
      {
        id: 903,
        name: "Propietario Recomendado Vencido",
        email: "vencido@ficticio.co",
        phone: "573001009903",
        role: "user",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "expired",
      },
    ];

    memDbState.userSubscriptions = [
      {
        id: 1,
        userId: 901,
        planCode: "inmobiliaria_growth",
        status: "active",
        currentPeriodEnd: futureDate,
      },
      {
        id: 2,
        userId: 902,
        planCode: "agente_pro",
        status: "active",
        currentPeriodEnd: futureDate,
      },
      {
        id: 3,
        userId: 903,
        planCode: "inmobiliaria_growth",
        status: "expired",
        currentPeriodEnd: pastDate,
      },
    ];

    // 4 tipos de oferta ficticios (+ 1 vencida):
    // 9101: De Grupo 1 / externo (aunque el autor 901 tenga Recomendado, SIEMPRE oculta al público)
    // 9102: Propia de VECY (admin 900 / VECY:)
    // 9103: Directa de agente 901 con Recomendado activo
    // 9104: Directa de agente 902 con agente_pro (SIN Recomendado)
    // 9105: Directa de usuario 903 con Recomendado vencido
    memDbState.properties = [
      {
        id: 9101,
        agentId: 901,
        name: "Apartamento Grupo Privado Chicó",
        description: "Captado de grupo externo Tel 573119991101",
        rawText: "Vendo apartamento en Chicó Bogotá. Área 92 m², 3 alcobas, 2 baños, 1 garaje. Precio: $620 millones.",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Chicó",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Chicó",
        price: "620000000",
        areaTotal: "92",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: null,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
        origenNombre: "Grupo Inmobiliario Ficticio",
        idUsuarioWhatsapp: "573119991101@s.whatsapp.net",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9102,
        agentId: 900,
        name: "Casa Oficial VECY Rosales",
        description: "Comercializada directamente por VECY",
        propertyType: "house",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Rosales",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Rosales",
        price: "980000000",
        areaTotal: "180",
        bedrooms: 3,
        bathrooms: 3,
        garages: 2,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: null,
        origenTipo: "web_admin_unified",
        canonicalExternalId: "VECY:PROP-9102",
        standByDirectoVecy: true,
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9103,
        agentId: 901,
        name: "Apartamento Recomendado Growth Cedritos",
        description: "Publicación directa de aliado con plan Recomendado activo",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Cedritos",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Cedritos",
        price: "540000000",
        areaTotal: "88",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: null,
        origenTipo: "web_portal_user",
        idUsuarioWhatsapp: "573001009901",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9104,
        agentId: 902,
        name: "Apartamento Plan Pro Sin Recomendado",
        description: "Publicación directa sin plan inmobiliaria_growth",
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Santa Bárbara",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Santa Bárbara",
        price: "590000000",
        areaTotal: "90",
        bedrooms: 3,
        bathrooms: 2,
        garages: 1,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: null,
        origenTipo: "web_admin_unified",
        idUsuarioWhatsapp: "573001009902",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9105,
        agentId: 903,
        name: "Casa Recomendado Vencido Usaquén",
        description: "Suscripción expirada",
        propertyType: "house",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        zone: "Usaquén",
        addressCity: "Bogotá, D.C.",
        addressNeighborhood: "Usaquén",
        price: "720000000",
        areaTotal: "140",
        bedrooms: 3,
        bathrooms: 3,
        garages: 2,
        available: true,
        republishToVecyStore: true,
        aceptaTerceria: true,
        visibilityScope: null,
        origenTipo: "web_portal_user",
        idUsuarioWhatsapp: "573001009903",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
    ];

    // 4 tipos de demanda ficticios:
    // 9201: De grupo WhatsApp (oculta en /demandas)
    // 9202: Propia de VECY (visible en /demandas)
    // 9203: Directa de agente 901 con Recomendado activo (visible en /demandas)
    // 9204: Directa de usuario 902 sin plan Recomendado (oculta en /demandas)
    memDbState.requirements = [
      {
        id: 9201,
        userId: 901,
        name: "Demanda de Grupo Chicó",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Chicó",
        presupuestoMax: "650000000",
        areaMin: "85",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        origenTipo: "whatsapp_group",
        origenId: "120363260108880069@g.us",
        idUsuarioWhatsapp: "573128889201",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9202,
        userId: 900,
        name: "Demanda Directa VECY Chicó",
        rawText: "Busco compra de apartamento en Chicó Bogotá. Presupuesto: $650 millones. Área mínima 90 m². 3 alcobas.",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Chicó",
        presupuestoMax: "650000000",
        areaMin: "90",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_admin_unified",
        canonicalExternalId: "VECY:REQ-9202",
        idUsuarioWhatsapp: "573166569719",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9203,
        userId: 901,
        name: "Demanda Aliado Recomendado Cedritos",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Cedritos",
        presupuestoMax: "580000000",
        areaMin: "80",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_portal_user",
        idUsuarioWhatsapp: "573001009901",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
      {
        id: 9204,
        userId: 902,
        name: "Demanda Sin Plan Recomendado",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        zonaDeseada: "Santa Bárbara",
        presupuestoMax: "600000000",
        areaMin: "85",
        habitacionesMin: 3,
        status: "active",
        publishToReqStore: true,
        origenTipo: "web_portal_user",
        idUsuarioWhatsapp: "573001009902",
        createdAt: now,
        fechaUltimaPublicacion: now,
      },
    ];

    // Match verificado entre oferta PRIVADA de grupo (9101) y demanda VECY (9202)
    memDbState.propertyMatches = [
      {
        id: 9301,
        propertyId: 9101,
        requirementId: 9202,
        matchScore: "93",
        status: "pending",
        createdAt: now,
      },
    ];

    invalidatePropertyGetByIdCache();
    const visitor = callerFor(null);
    const agentWithoutPlan = callerFor({ id: 902, role: "agent", email: "sinrecomendado@ficticio.co" });
    const agentWithPlan = callerFor({ id: 901, role: "agent", email: "recomendado@ficticio.co" });
    const adminCaller = callerFor({
      id: 900,
      role: "admin",
      email: ADMIN_EMAILS_LIST[0] || "admin-ficticio@vecy.co",
    });

    // A. Qué ve el VISITANTE en /ofertas, fichas, micrositios, OG y sitemap
    const publicList = await visitor.properties.list({ limit: 50 });
    expect(publicList.map((p: any) => p.id).sort()).toEqual([9102, 9103]);

    const publicCatalog = await visitor.properties.listCatalog({ page: 1, pageSize: 12 });
    expect(publicCatalog.total).toBe(2);
    expect(publicCatalog.items.map((p: any) => p.id).sort()).toEqual([9102, 9103]);

    // Fichas individuales (getById): públicas solo VECY (9102) y Recomendado activo (9103);
    // grupo (9101), sin plan (9104) y vencido (9105) devuelven NOT_FOUND al visitante
    await expectTrpcErrorCode(visitor.properties.getById({ id: 9101 }), "NOT_FOUND");
    await expectTrpcErrorCode(visitor.properties.getById({ id: 9104 }), "NOT_FOUND");
    await expectTrpcErrorCode(visitor.properties.getById({ id: 9105 }), "NOT_FOUND");
    const pubVecyDetail = await visitor.properties.getById({ id: 9102 });
    expect(pubVecyDetail.id).toBe(9102);
    const pubRecDetail = await visitor.properties.getById({ id: 9103 });
    expect(pubRecDetail.id).toBe(9103);

    // Dueño sin plan NO ve publicación de grupo de otro ni propia si vino de grupo;
    // pero sí ve su ficha directa propia (9104), mientras otro agente (901) no la ve
    await expectTrpcErrorCode(agentWithPlan.properties.getById({ id: 9101 }), "NOT_FOUND");
    await expectTrpcErrorCode(agentWithPlan.properties.getById({ id: 9104 }), "NOT_FOUND");
    const ownNoPlan = await agentWithoutPlan.properties.getById({ id: 9104 });
    expect(ownNoPlan.id).toBe(9104);

    // Enlaces públicos OpenGraph y Sitemap solo exponen 9102 y 9103 (9101/9104/9105 caen al meta genérico sin filtrar datos del inmueble)
    const og9101 = await resolveOpenGraphMeta({ pathname: "/property/9101", origin: "https://vecygroup.com" });
    const og9104 = await resolveOpenGraphMeta({ pathname: "/ficha/9104", origin: "https://vecygroup.com" });
    const og9105 = await resolveOpenGraphMeta({ pathname: "/property/9105", origin: "https://vecygroup.com" });
    expect(og9101.title).toBe("Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia");
    expect(og9101.title).not.toContain("Grupo Privado");
    expect(og9104.title).toBe("Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia");
    expect(og9104.title).not.toContain("Plan Pro");
    expect(og9105.title).toBe("Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia");
    expect(og9105.title).not.toContain("Vencido");

    const og9102 = await resolveOpenGraphMeta({ pathname: "/property/9102", origin: "https://vecygroup.com" });
    const og9103 = await resolveOpenGraphMeta({ pathname: "/ficha/9103", origin: "https://vecygroup.com" });
    expect(og9102.title).toContain("Casa Oficial VECY Rosales");
    expect(og9103.title).toContain("Apartamento Recomendado Growth Cedritos");

    const sitemapXml = await getDynamicSitemapXml("https://vecygroup.com");
    expect(sitemapXml).toContain("/property/9102");
    expect(sitemapXml).toContain("/property/9103");
    expect(sitemapXml).not.toContain("/property/9101");
    expect(sitemapXml).not.toContain("/property/9104");
    expect(sitemapXml).not.toContain("/property/9105");

    // Micrositio y curador de agente respetan la política de visibilidad
    const storeRes = await visitor.agent.getStoreBySubdomain({ slug: "aliado-recomendado" });
    const storePropIds = storeRes.properties.map((p: any) => p.id);
    expect(storePropIds).toContain(9102);
    expect(storePropIds).toContain(9103);
    expect(storePropIds).not.toContain(9101);
    expect(storePropIds).not.toContain(9104);
    expect(storePropIds).not.toContain(9105);

    const curatorRes = await visitor.agent.semanticCuratorSearch({
      query: "apartamento en bogota 3 habitaciones",
      includeNetwork: true,
    });
    const curatedIds = curatorRes.curatedProperties.map((c: any) => c.property.id);
    expect(curatedIds).not.toContain(9101);
    expect(curatedIds).not.toContain(9104);
    expect(curatedIds).not.toContain(9105);

    // Tienda de demandas (/demandas): solo propia VECY (9202) y Recomendado activo (9203)
    const publicReqs = await visitor.janIA.listActiveRequirements({ limit: 50 });
    expect(publicReqs.map((r: any) => r.id).sort()).toEqual([9202, 9203]);

    // Endpoint matching.findMatchesForProperty restringido a admin
    await expectTrpcErrorCode(visitor.matching.findMatchesForProperty({ propertyId: 9101 }), "FORBIDDEN");
    await expectTrpcErrorCode(agentWithPlan.matching.findMatchesForProperty({ propertyId: 9101 }), "FORBIDDEN");

    // B. Qué ve el ADMINISTRADOR: accede completo incluso a publicaciones de grupo y sin plan
    invalidateAdminMatchesCache();
    const adminGroupDetail = await adminCaller.properties.getById({ id: 9101 });
    expect(adminGroupDetail.id).toBe(9101);
    expect(adminGroupDetail.origenTipo).toBe("grupo");
    const adminReqs = await adminCaller.janIA.getAllRequirements();
    expect(adminReqs.map((r: any) => r.id).sort()).toEqual([9201, 9202, 9203, 9204]);
    const adminMatches = await adminCaller.janIA.getAllMatches();
    expect(
      adminMatches.some((m: any) => m.id === 9301 && m.property?.id === 9101 && m.requirement?.id === 9202),
    ).toBe(true);

    // C. Qué devuelve JanIA: cruza inventario público + privado (9101 grupo <-> 9202 VECY),
    // pero entrega SOLO código #M... y teléfono oficial +57 316 656 9719 (sin detalle, zona, precio ni %)
    const janiaWithMatch = await lookupUserMatchesAndFormatReply({
      userId: "573119991101@s.whatsapp.net",
      userText: "¿Tengo algún match para mi apartamento?",
      displayName: "Sofía",
    });
    expect(janiaWithMatch.totalFound).toBe(1);
    expect(janiaWithMatch.reply).toContain("*#M9301*");
    expect(janiaWithMatch.reply).toContain("316 656 9719");
    expect(janiaWithMatch.reply).toContain("Jani Alves o Eduardo Rivera");
    expect(janiaWithMatch.reply).not.toContain("93%");
    expect(janiaWithMatch.reply).not.toContain("Chicó");
    expect(janiaWithMatch.reply).not.toContain("620");
    expect(janiaWithMatch.reply).not.toContain("650");
    expect(janiaWithMatch.reply).not.toContain("Apartamento");
    expect(janiaWithMatch.reply).not.toContain("PROP-");
    expect(janiaWithMatch.reply).not.toContain("REQ-");

    const currentOffer = memDbState.properties.find(property => property.id === 9101)!;
    currentOffer.rawText = currentOffer.rawText.replace("$620 millones", "$660 millones");
    currentOffer.updatedAt = new Date(now.getTime() + 1);
    const { vrifEvents } = await import("../_core/events");
    vrifEvents.emit("listing:updated");
    const matchesAfterRepublication = await adminCaller.janIA.getAllMatches();
    expect(matchesAfterRepublication.some(match => match.id === 9301)).toBe(false);

    // Y si NO hay coincidencias, lo informa claramente sin fabricar códigos PROP-/REQ- ni #M...
    memDbState.propertyMatches = [];
    vi.spyOn(matchingModule, "findMatchesForProperty").mockResolvedValue([]);
    vi.spyOn(matchingModule, "findMatchesForRequirement").mockResolvedValue([]);
    const janiaWithoutMatch = await lookupUserMatchesAndFormatReply({
      userId: "web-user-902",
      userText: "¿Hay coincidencias para mi apartamento?",
      displayName: "Carlos",
    });
    expect(janiaWithoutMatch.totalFound).toBe(0);
    expect(janiaWithoutMatch.reply.toLowerCase()).toContain("no encontré coincidencias");
    expect(janiaWithoutMatch.reply).toContain("316 656 9719");
    expect(janiaWithoutMatch.reply).not.toContain("#M");
    expect(janiaWithoutMatch.reply).not.toContain("PROP-");
    expect(janiaWithoutMatch.reply).not.toContain("REQ-");

    const zeroMatchSavedReply = formatUserMatchCodesMessage({
      matches: [],
      displayName: "Carlos",
      savedRecordCode: "REQ-9204",
      savedKind: "demand",
      privateUpdate: { evaluated: true, tracking: true, matches: [] },
    });
    expect(zeroMatchSavedReply).toContain("REQ-9204");
    expect(zeroMatchSavedReply).toContain("no encontré coincidencias vigentes");
    expect(zeroMatchSavedReply).toContain("por este mismo chat");
  });
});
