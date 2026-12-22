import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";

const memState = vi.hoisted(() => ({
  users: [] as any[],
  userSubscriptions: [] as any[],
  properties: [] as any[],
  propertyImages: [] as any[],
  propertyPublicationHistory: [] as any[],
  requirements: [] as any[],
  propertyMatches: [] as any[],
  pendingSessions: [] as any[],
  nextId: 1000,
}));

function snakeToCamel(name: string): string {
  return name.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function resolveTblName(tbl: any): string {
  try {
    return getTableName(tbl);
  } catch {
    return "";
  }
}

function evalWhere(expr: any, row: Record<string, any>): boolean {
  if (!expr || typeof expr !== "object") return true;
  const chunks = (expr as any).queryChunks;
  if (!Array.isArray(chunks)) return true;

  // Binary eq: [StringChunk(''), Column, StringChunk(' = '), Param]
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

  // inArray: [StringChunk(''), Column, StringChunk(' in '), Array<[Param...]>] o Param array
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
      ? arg.map((item: any) => {
          if (item && typeof item === "object" && "value" in item) {
            return Array.isArray(item.value) ? item.value[0] : item.value;
          }
          return item;
        })
      : arg && Array.isArray(arg.value)
        ? arg.value
        : [];
    return vals.includes(rowVal);
  }

  // Drizzle wrapping parens: queryChunks = [StringChunk('('), SQL([sub, ' or ', sub]), StringChunk(')')]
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

function getTableList(tblName: string): any[] {
  if (tblName === "users") return memState.users;
  if (tblName === "user_subscriptions" || tblName === "userSubscriptions") return memState.userSubscriptions;
  if (tblName === "properties") return memState.properties;
  if (tblName === "property_images" || tblName === "propertyImages") return memState.propertyImages;
  if (tblName === "property_publication_history" || tblName === "propertyPublicationHistory") {
    return memState.propertyPublicationHistory;
  }
  if (tblName === "requirements") return memState.requirements;
  if (tblName === "property_matches" || tblName === "propertyMatches") return memState.propertyMatches;
  if (tblName === "pending_sessions" || tblName === "pendingSessions") return memState.pendingSessions;
  return [];
}

function buildSelectBuilder(tblName: string, cols: any) {
  let activeWhere: any = null;
  let activeLimit: number | null = null;

  const resolveList = (): any[] => {
    let list = [...getTableList(tblName)];
    if (activeWhere) {
      list = list.filter((r) => evalWhere(activeWhere, r));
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
    innerJoin() {
      return chain;
    },
    limit(n: number) {
      activeLimit = n;
      return chain;
    },
    then(resolve: (val: any) => any, reject?: (err: any) => any) {
      return Promise.resolve().then(resolveList).then(resolve, reject);
    },
  };
  return chain;
}

const mockDb = {
  select(cols?: any) {
    return buildSelectBuilder("", cols);
  },
  insert(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      values(payload: any) {
        const rows = Array.isArray(payload) ? payload : [payload];
        const inserted = rows.map((row) => {
          const id = row.id ?? ++memState.nextId;
          const full = {
            ...row,
            id,
            createdAt: row.createdAt ?? new Date(),
            updatedAt: row.updatedAt ?? new Date(),
          };
          getTableList(tblName).push(full);
          return full;
        });
        return {
          returning() {
            return Promise.resolve(inserted);
          },
          onConflictDoUpdate(cfg: any) {
            const targetList = getTableList(tblName);
            for (const item of inserted) {
              const idx = targetList.findIndex(
                (r, pos) => pos < targetList.length - 1 && item.jid && r.jid === item.jid,
              );
              if (idx >= 0) {
                targetList.pop();
                targetList[idx] = { ...targetList[idx], ...cfg.set };
              }
            }
            return Promise.resolve();
          },
          then(resolve: (v: any) => void) {
            resolve(inserted);
          },
        };
      },
    };
  },
  update(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      set(patch: Record<string, any>) {
        return {
          where(cond: any) {
            const list = getTableList(tblName);
            const updated: any[] = [];
            for (let i = 0; i < list.length; i++) {
              if (evalWhere(cond, list[i])) {
                list[i] = { ...list[i], ...patch };
                updated.push(list[i]);
              }
            }
            return {
              returning() {
                return Promise.resolve(updated);
              },
              then(resolve: (v: any) => void) {
                resolve(updated);
              },
            };
          },
        };
      },
    };
  },
  delete(tbl: any) {
    const tblName = resolveTblName(tbl);
    return {
      where(cond: any) {
        const list = getTableList(tblName);
        for (let i = list.length - 1; i >= 0; i--) {
          if (evalWhere(cond, list[i])) list.splice(i, 1);
        }
        return Promise.resolve();
      },
    };
  },
  execute() {
    return Promise.resolve({ rows: [] });
  },
};

vi.mock("../db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db")>();
  return {
    ...actual,
    getDb: vi.fn(async () => mockDb),
    getRawSql: vi.fn(() => null),
  };
});

vi.mock("../_core/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../_core/llm")>();
  return {
    ...actual,
    invokeLLM: vi.fn(async () => ({
      choices: [{ message: { content: "{}" } }],
    })),
  };
});

import { appRouter } from "../routers";
import {
  invalidatePropertiesListCache,
  invalidatePropertyGetByIdCache,
} from "../routers/properties";
import {
  resetCleanListingPilotStateForTests,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import { resetCleanMediaVaultForTests } from "../_core/cleanMediaVaultService";
import { enrollDiffuserForOffer, resetBolsaPilotServiceForTests } from "../_core/bolsaPilotService";
import {
  getActiveOfferDraft,
  handleIncrementalOfferDraftTurn,
  isExplicitOfferPublishIntent,
} from "../_core/jania/offerDraftService";
import { evaluateWebDeterministicSkills } from "../_core/jania/handlers/webChatService";
import { getActiveRequirementDraft, previewRequirementQuestion } from "../_core/jania/requirementDraftService";
import { lookupUserMatchesAndFormatReply } from "../_core/jania/dmListingAndMatchService";
import { extractAuthenticatedWebUserId, isAnonymousWebSessionId } from "../_core/jania/handlers/propertiesHandler";
import { runWebAgentToolLoop } from "../_core/jania/webToolsService";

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

describe("Vigencia 15 días, entrevista de ofertas en DM y titularidad en Chat Web (v34.68)", () => {
  it("pide el negocio para una demanda amoblada y conserva las dos alcobas expresadas en letras", async () => {
    const note = "Busco apto amoblado cliente directo para universitarios dos alcobas\nRosales presupuesto de acuerdo al Mercado. Que tienes ??";
    const userId = "web-user-9710";
    const response = await evaluateWebDeterministicSkills({ message: note, userId, hasActiveHistory: false });
    expect(response.replyText).toContain("¿Lo estás buscando para compra o para arriendo?");
    expect(previewRequirementQuestion(note)).toContain("compra o para arriendo");
    expect(await getActiveRequirementDraft(userId)).toMatchObject({
      propertyTypeDb: "apartment", bedroomsExact: 2, askedField: "transactionType", originalSourceText: note,
    });
  });

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    memState.users = [
      {
        id: 1,
        role: "admin",
        name: "Jani Alves",
        email: "jani@ficticio.co",
        phone: "573166569719",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
      {
        id: 42,
        role: "user",
        name: "Camila Torres",
        email: "camila@ficticio.co",
        phone: "573001112233",
        planCode: "inmobiliaria_growth",
        subscriptionStatus: "active",
      },
    ];
    memState.userSubscriptions = [];
    memState.properties = [];
    memState.propertyImages = [];
    memState.propertyPublicationHistory = [];
    memState.requirements = [];
    memState.propertyMatches = [];
    memState.pendingSessions = [];
    memState.nextId = 1000;
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    resetCleanMediaVaultForTests();
    invalidatePropertiesListCache();
    invalidatePropertyGetByIdCache();
  });

  it("1. Regla unificada de 15 días en Ofertas (getById), Demandas y Bolsa (listCleanOffers/listCleanDemands)", async () => {
    const now = new Date("2026-12-12T18:00:00.000Z");
    const freshDate = new Date("2026-12-02T18:00:00.000Z");
    const expiredDate = new Date("2026-11-26T17:59:59.000Z");
    const vecyOrigin = { origenTipo: "web_admin_unified" };
    const media = {
      mediaId: "vcm_fresco1234567890",
      photoUrl: "/api/bolsa/media/vcm_fresco1234567890",
      thumbUrl: "/api/bolsa/media/vcm_fresco1234567890?variant=thumb",
      exifStripped: true,
      mimeType: "image/jpeg",
      bytes: 0,
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(expiredDate);
      await submitOfferForCleanReview({
        propertyId: 9502,
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        generalZone: "Cedritos",
        title: "Apartamento vencido > 15 días",
        description: "Inmueble antiguo para probar vencimiento.",
        inspectionInput: { title: "Apartamento vencido", photos: [media.photoUrl] },
        approvedMedia: [media],
        autoApproveIfCleanByAdmin: "Jani Alves",
        privateExpediente: { propertyId: 9502, capturingAgentId: 1, ...vecyOrigin },
      });
      await submitDemandForCleanReview({
        requirementId: 9602,
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        generalZone: "Cedritos",
        summary: "Demanda vencida > 15 días",
        budgetMax: "500000000",
        autoApproveIfCleanByAdmin: "Jani Alves",
        privateExpediente: { requirementId: 9602, userId: 1, ...vecyOrigin },
      });
      const existingLink = await enrollDiffuserForOffer({
        propertyId: 9502, agentId: 42, agentName: "Agente ficticio", agentPlanCode: "free",
      });

      vi.setSystemTime(freshDate);
      await submitOfferForCleanReview({
        propertyId: 9501,
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        generalZone: "Cedritos",
        title: "Apartamento vigente <= 15 días",
        description: "Inmueble dentro de los 15 días.",
        inspectionInput: { title: "Apartamento vigente", photos: [media.photoUrl] },
        approvedMedia: [media],
        autoApproveIfCleanByAdmin: "Jani Alves",
        privateExpediente: { propertyId: 9501, capturingAgentId: 1, ...vecyOrigin },
      });
      await submitDemandForCleanReview({
        requirementId: 9601,
        propertyType: "apartment",
        transactionType: "venta",
        city: "Bogotá, D.C.",
        generalZone: "Cedritos",
        summary: "Demanda vigente <= 15 días",
        budgetMax: "500000000",
        autoApproveIfCleanByAdmin: "Jani Alves",
        privateExpediente: { requirementId: 9601, userId: 1, ...vecyOrigin },
      });

      vi.setSystemTime(now);
      memState.properties.push(
        {
          id: 9501,
          agentId: 1,
          name: "Apartamento vigente <= 15 días",
          propertyType: "apartment",
          city: "Bogotá, D.C.",
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          ...vecyOrigin,
          fechaUltimaPublicacion: freshDate,
          createdAt: expiredDate,
          updatedAt: freshDate,
        },
        {
          id: 9502,
          agentId: 1,
          name: "Apartamento vencido > 15 días",
          propertyType: "apartment",
          city: "Bogotá, D.C.",
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          ...vecyOrigin,
          fechaUltimaPublicacion: expiredDate,
          createdAt: expiredDate,
          updatedAt: expiredDate,
        },
      );
      memState.requirements.push(
        {
          id: 9601,
          userId: 1,
          name: "Demanda vigente <= 15 días",
          tipoInmuebleDeseado: "apartment",
          status: "active",
          publishToReqStore: true,
          ...vecyOrigin,
          fechaUltimaPublicacion: freshDate,
          createdAt: expiredDate,
          updatedAt: freshDate,
        },
        {
          id: 9602,
          userId: 1,
          name: "Demanda vencida > 15 días",
          tipoInmuebleDeseado: "apartment",
          status: "active",
          publishToReqStore: true,
          ...vecyOrigin,
          fechaUltimaPublicacion: expiredDate,
          createdAt: expiredDate,
          updatedAt: expiredDate,
        },
      );

      const visitor = makeCaller(null);
      const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

      const [bolsaOffers, bolsaDemands, freshDetail] = await Promise.all([
        visitor.bolsaPilot.listCleanOffers(),
        visitor.bolsaPilot.listCleanDemands(),
        visitor.properties.getById({ id: 9501 }),
      ]);
      expect(bolsaOffers.map((o) => o.propertyId)).toEqual([9501]);
      expect(bolsaDemands.map((d) => d.requirementId)).toEqual([9601]);
      expect(freshDetail.id).toBe(9501);

      await expectTrpcCode(visitor.properties.getById({ id: 9502 }), "NOT_FOUND");
      await expectTrpcCode(visitor.bolsaPilot.resolveShareLink({ token: existingLink.shareToken }), "NOT_FOUND");
      const adminExpiredDetail = await admin.properties.getById({ id: 9502 });
      expect(adminExpiredDetail.id).toBe(9502);
    } finally {
      vi.useRealTimers();
    }
  });

  it("2. WhatsApp privado pide datos faltantes uno a uno también para OFERTAS y conserva flujo limpio", async () => {
    const dmUser = "573109990001@s.whatsapp.net";

    // No secuestrar consultas legales/comisiones ni demandas de búsqueda
    expect(isExplicitOfferPublishIntent("¿Cuánto cobran de comisión por vender mi apartamento?")).toBe(false);
    expect(isExplicitOfferPublishIntent("Busco apartamento en venta en Cedritos")).toBe(false);
    expect(isExplicitOfferPublishIntent("Quiero vender mi apartamento")).toBe(true);

    const r1 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "Quiero vender mi apartamento",
    });
    expect(r1).toContain("ciudad o municipio");
    expect((await getActiveOfferDraft(dmUser))?.askedField).toBe("city");

    const r2 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "Bogotá",
    });
    expect(r2).toContain("barrio");

    const r3 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "Cedritos",
    });
    expect(r3).toContain("precio de venta");

    const r4 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "520 millones",
    });
    expect(r4).toContain("área aproximada");

    const r5 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "95 m2",
    });
    expect(r5).toContain("habitaciones");

    const r6 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "3",
    });
    expect(r6).toContain("baños");

    const r7 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "2",
    });
    expect(r7).toContain("parqueaderos");

    const r8 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "1 independiente",
    });
    expect(r8).toContain("así está bien");

    let persistedConsolidatedText = "";
    const r9 = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "así está bien",
      saveOfferFn: async (args) => {
        persistedConsolidatedText = args.text;
        return {
          saved: true,
          savedCode: "PROP-8801",
          matches: [{ matchCode: "#M410", score: 92, summary: "Coincidencia confidencial VECY" }],
          reply: "Oferta PROP-8801 guardada con código #M410. Llama a +57 316 656 9719.",
        };
      },
    });
    expect(persistedConsolidatedText).toContain("Se vende Apartamento");
    expect(persistedConsolidatedText).toContain("Cedritos");
    expect(persistedConsolidatedText).toContain("520.000.000");
    expect(persistedConsolidatedText).toContain("95 m2");
    expect(persistedConsolidatedText).toContain("3 habitaciones");
    expect(r9).toContain("PROP-8801");
    expect(r9).toContain("#M410");
    expect(r9).toContain("316 656 9719");
    expect(await getActiveOfferDraft(dmUser)).toBeNull();

    // Cancelación limpia
    await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "Quiero arrendar una casa en Chía",
    });
    expect(await getActiveOfferDraft(dmUser)).not.toBeNull();
    const cancelled = await handleIncrementalOfferDraftTurn({
      userId: dmUser,
      displayName: "Carlos",
      messageText: "cancelar",
    });
    expect(cancelled).toContain("en pausa");
    expect(await getActiveOfferDraft(dmUser)).toBeNull();
  });

  it("3. Chat web de JanIA vincula ofertas y demandas directamente a la cuenta web del usuario sin crear usuarios fantasma", async () => {
    expect(extractAuthenticatedWebUserId("web-user-42")).toBe(42);
    expect(extractAuthenticatedWebUserId("web-admin-web-user-42")).toBe(42);
    expect(isAnonymousWebSessionId("web-session-abc123")).toBe(true);

    // También verificamos que runWebAgentToolLoop no duplique el prefijo admin
    let seenLoopUserId = "";
    await runWebAgentToolLoop({
      messages: [{ role: "user", content: "Hola" }],
      userId: "web-user-42",
      isAdmin: true,
      invokeLlmFn: async (opts: any) => {
        seenLoopUserId = String(opts.userId || "");
        return { choices: [{ message: { content: "Listo" } }] } as any;
      },
    });
    expect(seenLoopUserId).toBe("web-admin-42");

    const offerRes = await evaluateWebDeterministicSkills({
      message:
        "Vendo apartamento en Cedritos Bogotá, 3 alcobas, 2 baños, 1 garaje, 92 m2 por $490 millones. Info 3214445566",
      userId: "web-user-42",
      userName: "Camila Torres",
      isAdmin: false,
      hasActiveHistory: false,
      allowDirectListingSaveInTest: true,
    });
    expect(offerRes.handled).toBe(true);
    expect(offerRes.replyText).toContain("PROP-");

    const demandRes = await evaluateWebDeterministicSkills({
      message:
        "Busco apartamento en venta en Cedritos Bogotá, mínimo 85 m2, 3 alcobas, 2 baños, presupuesto hasta $520 millones. Contacto 3187778899",
      userId: "web-user-42",
      userName: "Camila Torres",
      isAdmin: false,
      hasActiveHistory: true,
      allowDirectListingSaveInTest: true,
    });
    expect(demandRes.handled).toBe(true);
    expect(demandRes.replyText).toContain("REQ-");

    // No debe haberse creado ningún usuario fantasma wa-web-user-42 ni cambiado la titularidad al teléfono del texto
    expect(memState.users.some((u) => String(u.openId || "").includes("web-user-42"))).toBe(false);
    expect(memState.properties).toHaveLength(1);
    expect(memState.properties[0].agentId).toBe(42);
    expect(memState.properties[0].idUsuarioWhatsapp).toBe("573001112233");
    expect(memState.properties[0].origenTipo).toBe("web_chat_jania");

    expect(memState.requirements).toHaveLength(1);
    expect(memState.requirements[0].userId).toBe(42);
    expect(memState.requirements[0].idUsuarioWhatsapp).toBe("573001112233");
    expect(memState.requirements[0].origenTipo).toBe("web_chat_jania");
    for (const listing of [memState.properties[0], memState.requirements[0]]) {
      expect(Math.abs(Date.now() - new Date(listing.fechaUltimaPublicacion).getTime())).toBeLessThan(60_000);
    }

    // Simulamos una coincidencia para la propiedad de Camila y verificamos consulta desde web-user-42
    memState.propertyMatches.push({
      id: 777,
      propertyId: memState.properties[0].id,
      requirementId: memState.requirements[0].id,
      matchScore: "91",
      status: "pending",
    });

    const matchReply = await lookupUserMatchesAndFormatReply({
      userId: "web-user-42",
      userText: "¿Tengo algún match para mi inmueble?",
      displayName: "Camila",
    });
    expect(matchReply.totalFound).toBe(1);
    expect(matchReply.matches[0].matchCode).toBe("#M777");
    expect(matchReply.reply).toContain("#M777");
    expect(matchReply.reply).toContain("316 656 9719");
    expect(matchReply.reply).not.toContain("3214445566");
    expect(matchReply.reply).not.toContain("3187778899");

    // Sesión anónima tampoco crea usuarios fantasma en tabla users
    await evaluateWebDeterministicSkills({
      message:
        "Vendo casa en Chía Cundinamarca, barrio Mercedes de Calahorra, 3 habitaciones, 2 baños, 1 garaje, 120 m2 por $620 millones",
      userId: "web-session-anon99",
      userName: undefined,
      isAdmin: false,
      hasActiveHistory: false,
      allowDirectListingSaveInTest: true,
    });
    expect(memState.users.some((u) => String(u.openId || "").includes("web-session-anon99"))).toBe(false);
    expect(memState.properties[1].agentId).toBeNull();
    expect(memState.properties[1].idUsuarioWhatsapp).toBe("web-session-anon99");

    memState.users.push({ id: 44, role: "user", name: "Segunda cuenta ficticia" });
    await evaluateWebDeterministicSkills({
      message: "Busco apartamento en venta en Cedritos Bogotá, mínimo 85 m2, 3 alcobas, 2 baños, presupuesto hasta $520 millones. Contacto 3187778899",
      userId: "web-user-44", userName: "Segunda cuenta ficticia", isAdmin: false,
      hasActiveHistory: false, allowDirectListingSaveInTest: true,
    });
    expect(memState.requirements.map((requirement) => requirement.userId)).toEqual([42, 44]);
  });
});
