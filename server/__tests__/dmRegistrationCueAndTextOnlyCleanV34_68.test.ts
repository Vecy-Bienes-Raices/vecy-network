import { beforeEach, describe, expect, it, vi } from "vitest";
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
  nextId: 2000,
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
            ? Array.isArray(item.value)
              ? item.value[0]
              : item.value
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
          then(resolve: (v: any) => any) {
            return Promise.resolve(inserted).then(resolve);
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
              then(resolve: (v: any) => any) {
                return Promise.resolve(updated).then(resolve);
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
  getCleanOfferInternalByPropertyId,
  listAllCleanDemandsForAdmin,
  resetCleanListingPilotStateForTests,
  submitDemandForCleanReview,
  submitOfferForCleanReview,
} from "../_core/cleanListingPilotService";
import { resetCleanMediaVaultForTests } from "../_core/cleanMediaVaultService";
import { resetBolsaPilotServiceForTests } from "../_core/bolsaPilotService";
import { saveDmListingAndCheckMatches } from "../_core/jania/dmListingAndMatchService";
import { evaluateWebDeterministicSkills } from "../_core/jania/handlers/webChatService";

function makeCaller(user: { id: number; role: string; name: string; email: string } | null) {
  return appRouter.createCaller({
    req: {} as any,
    res: {} as any,
    user: user as any,
  });
}

describe("Cuña de registro DM, ofertas solo texto y auto-limpieza pública (v34.68)", () => {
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
        loginMethod: "email",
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
    memState.nextId = 2000;
    resetCleanListingPilotStateForTests();
    resetBolsaPilotServiceForTests();
    resetCleanMediaVaultForTests();
    invalidatePropertiesListCache();
    invalidatePropertyGetByIdCache();
  });

  it("1. En DM privado, tras registrar sin cuenta web, JanIA invita a registrarse con beneficios y planes (sin bloquear); si ya es cuenta web, no repite la cuña", async () => {
    const waUser = "573155550199@s.whatsapp.net";
    const dmRes = await saveDmListingAndCheckMatches({
      text: "Vendo apartamento en Cedritos Bogotá, 3 alcobas, 2 baños, 1 garaje, 92 m2 por $480 millones.",
      userId: waUser,
      userName: "Carlos Méndez",
      displayName: "Carlos",
    });

    expect(dmRes.saved).toBe(true);
    expect(dmRes.savedCode).toMatch(/^PROP-/);
    expect(dmRes.matches).toEqual([]);
    expect(dmRes.reply).toContain("te enviaré el código por este mismo chat");
    expect(dmRes.reply).not.toContain("#M");
    expect(dmRes.reply).toContain("login?mode=register");
    expect(dmRes.reply).toContain("/planes");
    expect(dmRes.reply).toContain("página web personalizable");
    expect(dmRes.reply).toContain("CRM");
    expect(dmRes.reply).toContain("Consulta qué planes incluyen");

    // Usuario ya autenticado desde la web: no repite cuña de registro
    const webRes = await evaluateWebDeterministicSkills({
      message: "Vendo casa en el barrio Mercedes de Calahorra, Chía, Cundinamarca. 3 habitaciones, 2 baños, 1 garaje, 140 m2. Precio $680 millones.",
      userId: "web-user-42",
      userName: "Camila Torres",
      isAdmin: false,
      hasActiveHistory: false,
      allowDirectListingSaveInTest: true,
    });
    expect(webRes.handled).toBe(true);
    expect(webRes.replyText).toContain("PROP-");
    expect(webRes.replyText).not.toContain("login?mode=register");
  });

  it("2. Oferta de solo texto (sin fotos) con contactos, nombre y marcas se auto-limpia y sale pública en Ofertas sin filtrar datos privados", async () => {
    const visitor = makeCaller(null);
    const admin = makeCaller({ id: 1, role: "admin", name: "Jani Alves", email: "jani@ficticio.co" });

    const record = await admin.bolsaPilot.submitOfferForReview({
      propertyId: 9801,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      generalZone: "Cedritos - Wasi",
      title: "Apartamento luminoso Wasi Mateo López 3158889900",
      description:
        "Hermoso apartamento 92 m2 en Cedritos, 3 alcobas, 2 baños. Contacto Mateo López cel 3158889900 correo mateo@externo.co o escríbeme al WhatsApp en Fincaraíz",
      price: "495000000",
      areaTotal: "92",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      features: ["Balcón amplio", "Contacto 3158889900", "Publicado en Wasi"],
      allowTextOnlyWithoutPhotos: true,
      autoCleanContactsAndBrands: true,
      autoApproveIfCleanByAdmin: "Jani Alves",
      inspectionInput: {
        title: "Apartamento luminoso Wasi Mateo López 3158889900",
        description: "Contacto Mateo López 3158889900",
        sourceUrl: "https://wasi.ejemplo/ficha-9801",
      },
      privateExpediente: {
        propertyId: 9801,
        capturingAgentId: 1,
        capturingAgentName: "Mateo López",
        capturingAgentPhone: "573158889900",
        origenTipo: "web_admin_unified",
        sourceUrl: "https://wasi.ejemplo/ficha-9801",
      },
    });

    expect(record.status).toBe("approved");
    expect(record.approvedPhotos).toEqual([]);
    expect(record.allowTextOnlyWithoutPhotos).toBe(true);

    memState.properties.push({
      id: 9801, agentId: 1, name: "Apartamento base ficticio", city: "Bogotá, D.C.",
      origenTipo: "web_admin_unified", available: true, republishToVecyStore: true,
      visibilityScope: "public_and_agent", createdAt: new Date(),
      images: ["https://privado.example/imagen-sin-revision.jpg"],
      amenities: { notaPrivada: "Expediente reservado" },
    });
    memState.propertyImages.push({ propertyId: 9801, imageUrl: "https://privado.example/miniatura-sin-revision.jpg" });

    const [catalog, detail, bolsaOffers] = await Promise.all([
      visitor.properties.listCatalog({}),
      visitor.properties.getById({ id: 9801 }),
      visitor.bolsaPilot.listCleanOffers(),
    ]);

    expect(catalog.items.map((i: any) => i.id)).toContain(9801);
    expect(detail.id).toBe(9801);
    expect(detail.images).toEqual([]);
    expect(detail.imagesList).toEqual([]);
    expect(bolsaOffers.map((o) => o.propertyId)).toContain(9801);
    const otherUser = makeCaller({ id: 42, role: "agent", name: "Otra cuenta ficticia", email: "otra@example.test" });
    await expect(otherUser.bolsaPilot.prepareAuthorizedDraft({
      propertyId: 9801, sourceType: "direct_upload", photosAuthorized: false,
      title: "Otro borrador ficticio", description: "Descripción de prueba.",
    })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const publicJson = JSON.stringify({ catalog, detail, bolsaOffers });
    for (const secret of ["3158889900", "mateo@externo.co", "Mateo López", "Wasi", "Fincaraíz", "wasi.ejemplo", "privado.example", "Expediente reservado"]) {
      expect(publicJson).not.toContain(secret);
    }

    // Administración sigue viendo el expediente privado intacto
    const internal = getCleanOfferInternalByPropertyId(9801);
    expect(internal?.privateExpediente.capturingAgentName).toBe("Mateo López");
    expect(internal?.privateExpediente.capturingAgentPhone).toBe("573158889900");
    expect(internal?.privateExpediente.sourceUrl).toBe("https://wasi.ejemplo/ficha-9801");

    // Una imagen contaminada con marca de agua sigue bloqueándose aunque autoCleanContactsAndBrands esté activo
    const dirtyPhotoRecord = await submitOfferForCleanReview({
      propertyId: 9802,
      propertyType: "house",
      transactionType: "venta",
      city: "Chía",
      generalZone: "Sindamanoy",
      title: "Casa limpia de texto",
      description: "Casa campestre con lote amplio.",
      autoCleanContactsAndBrands: true,
      autoApproveIfCleanByAdmin: "Jani Alves",
      inspectionInput: {
        title: "Casa limpia de texto",
        photos: [{ url: "/api/bolsa/media/dirty", hasWatermark: true }],
      },
      privateExpediente: { propertyId: 9802, capturingAgentId: 1, origenTipo: "web_admin_unified" },
    });
    expect(dirtyPhotoRecord.status).toBe("blocked_contaminated");
    await expect(admin.bolsaPilot.approveCleanOffer({
      propertyId: 9802, allowTextOnlyWithoutPhotos: true, autoCleanContactsAndBrands: true,
    })).rejects.toThrow(/Reemplaza las fotos señaladas/i);
  });

  it("3. Demandas con contactos, nombres y marcas se auto-limpian en /demandas y Bolsa; grupos permanecen privados", async () => {
    const visitor = makeCaller(null);

    memState.requirements.push({
      id: 9901,
      userId: 1,
      name: "Busco casa en Chía para Lucía Gómez tel 3207776655 correo lucia@cliente.co vista en Metrocuadrado",
      tipoInmuebleDeseado: "house",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Chía",
      zonaDeseada: "Sindamanoy",
      presupuestoMax: "750000000",
      caracteristicasDeseadas: { otrasEspecificaciones: "Jardín amplio para Lucia Gomez" },
      status: "active",
      publishToReqStore: true,
      origenTipo: "web_admin_unified",
      nombreUsuarioWhatsapp: "Lucía Gómez",
      idUsuarioWhatsapp: "573207776655",
      fechaUltimaPublicacion: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const cleanDemand = await submitDemandForCleanReview({
      requirementId: 9902,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Rosales - Fincaraíz",
      budgetMax: "950000000",
      summary: "Cliente busca apartamento 3 alcobas en Rosales. Llamar a Lucía Gómez 3207776655 en Metrocuadrado",
      features: ["Vista exterior", "Llamar 3207776655", "Wasi"],
      autoCleanContactsAndBrands: true,
      autoApproveIfCleanByAdmin: "Jani Alves",
      privateExpediente: {
        requirementId: 9902,
        userId: 1,
        requesterName: "Lucía Gómez",
        requesterPhone: "573207776655",
        origenTipo: "web_admin_unified",
      },
    });
    expect(cleanDemand.status).toBe("approved");

    // Demanda extraída de grupo WhatsApp sigue reservada para Administración
    const groupDemand = await submitDemandForCleanReview({
      requirementId: 9903,
      transactionType: "venta",
      propertyType: "apartment",
      city: "Bogotá, D.C.",
      generalZone: "Chicó",
      budgetMax: "800000000",
      summary: "Busco apartamento Chicó",
      autoCleanContactsAndBrands: true,
      autoApproveIfCleanByAdmin: "Jani Alves",
      privateExpediente: {
        requirementId: 9903,
        origenTipo: "grupo",
        origenId: "120363260108880069@g.us",
      },
    });
    expect(groupDemand.status).toBe("blocked_contaminated");

    const [publicDemands, bolsaDemands] = await Promise.all([
      visitor.janIA.listActiveRequirements({}),
      visitor.bolsaPilot.listCleanDemands(),
    ]);

    expect(publicDemands.map((d: any) => d.id)).toContain(9901);
    expect(bolsaDemands.map((d) => d.requirementId)).toEqual([9902]);

    const payload = JSON.stringify({ publicDemands, bolsaDemands });
    for (const secret of ["3207776655", "lucia@cliente.co", "Lucía Gómez", "Lucia Gomez", "Metrocuadrado", "Fincaraíz", "Wasi"]) {
      expect(payload).not.toContain(secret);
    }
    expect(payload).toContain("Jardín amplio");

    const adminDemands = listAllCleanDemandsForAdmin();
    const internal9902 = adminDemands.find((d) => d.requirementId === 9902);
    expect(internal9902?.privateExpediente.requesterName).toBe("Lucía Gómez");
    expect(internal9902?.privateExpediente.requesterPhone).toBe("573207776655");
  });
});
