import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  getDisplayPropertyRefCode,
  matchesPropertyAdminSearch,
} from "../../shared/propertyAdminSearch";

const state = vi.hoisted(() => ({
  properties: [] as any[],
  propertyMatches: [] as any[],
  shares: [] as any[],
  notificationLogs: [] as any[],
  matchFeedback: [] as any[],
  clientLedger: [] as any[],
  leads: [] as any[],
  referralLinks: [] as any[],
  propertyImages: [] as any[],
  propertyPublicationHistory: [] as any[],
  requirementProposals: [] as any[],
  ops: [] as string[],
}));

function tblName(tbl: any): string {
  try {
    return getTableName(tbl);
  } catch {
    return String(tbl?._?.name || "unknown");
  }
}

function getBucket(name: string): any[] {
  const map: Record<string, any[]> = {
    properties: state.properties,
    propertyMatches: state.propertyMatches,
    shares: state.shares,
    notificationLogs: state.notificationLogs,
    matchFeedback: state.matchFeedback,
    match_feedback: state.matchFeedback,
    clientLedger: state.clientLedger,
    leads: state.leads,
    referralLinks: state.referralLinks,
    propertyImages: state.propertyImages,
    propertyPublicationHistory: state.propertyPublicationHistory,
    property_publication_history: state.propertyPublicationHistory,
    requirementProposals: state.requirementProposals,
    requirement_proposals: state.requirementProposals,
  };
  return map[name] || [];
}

function snakeToCamel(col: string): string {
  return col.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function collectParamValues(node: any, out: any[] = []): any[] {
  if (node == null) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectParamValues(item, out);
    return out;
  }
  if (typeof node === "object") {
    if ("value" in node && !Array.isArray(node.value) && typeof node.value !== "object") {
      out.push(node.value);
    } else if ("value" in node && Array.isArray(node.value) && node.encoder) {
      for (const v of node.value) out.push(v);
    } else if (Array.isArray(node.queryChunks)) {
      collectParamValues(node.queryChunks, out);
    }
  }
  return out;
}

function extractEq(expr: any): { col?: string; val?: any } {
  const chunks = expr?.queryChunks;
  if (!Array.isArray(chunks)) return {};
  if (
    chunks.length === 5 &&
    chunks[1]?.name &&
    Array.isArray(chunks[2]?.value) &&
    chunks[2].value[0] === " = " &&
    chunks[3] &&
    "value" in chunks[3]
  ) {
    return { col: String(chunks[1].name), val: chunks[3].value };
  }
  return {};
}

function extractIn(expr: any): { col?: string; vals?: any[] } {
  const chunks = expr?.queryChunks;
  if (!Array.isArray(chunks)) return {};
  const hasIn = chunks.some(
    (c: any) => Array.isArray(c?.value) && String(c.value[0] || "").toLowerCase().includes(" in "),
  );
  const colChunk = chunks.find((c: any) => c && typeof c === "object" && "name" in c && c.table);
  if (hasIn && colChunk?.name) {
    const vals = collectParamValues(chunks.slice(chunks.indexOf(colChunk) + 1));
    return { col: String(colChunk.name), vals };
  }
  return {};
}

function readRowCol(row: Record<string, any>, col: string): any {
  const camel = snakeToCamel(col);
  return col in row ? row[col] : row[camel];
}

function matchRow(row: Record<string, any>, expr: any): boolean {
  const { col, val } = extractEq(expr);
  if (col) return readRowCol(row, col) === val;
  const inClause = extractIn(expr);
  if (inClause.col && inClause.vals) {
    return inClause.vals.includes(readRowCol(row, inClause.col));
  }
  return true;
}

function makeFakeDb() {
  const api: any = {
    select: () => ({
      from: (tbl: any) => {
        const name = tblName(tbl);
        return {
          where: (expr: any) => {
            const rows = getBucket(name).filter((r) => matchRow(r, expr));
            const res: any = Promise.resolve(rows);
            res.limit = (n: number) => Promise.resolve(rows.slice(0, n));
            return res;
          },
        };
      },
    }),
    update: (tbl: any) => {
      const name = tblName(tbl);
      return {
        set: (patch: Record<string, any>) => ({
          where: async (expr: any) => {
            state.ops.push(`update:${name}`);
            const rows = getBucket(name);
            for (const row of rows) {
              if (matchRow(row, expr)) {
                Object.assign(row, patch);
              }
            }
            return [];
          },
        }),
      };
    },
    delete: (tbl: any) => {
      const name = tblName(tbl);
      return {
        where: async (expr: any) => {
          state.ops.push(`delete:${name}`);
          // Simular restricción FK real de PostgreSQL si intentan borrar properties con hijos vivos
          if (name === "properties") {
            const { val } = extractEq(expr);
            const hasChildren =
              state.propertyMatches.some((r) => r.propertyId === val) ||
              state.shares.some((r) => r.propertyId === val) ||
              state.referralLinks.some((r) => r.propertyId === val) ||
              state.clientLedger.some((r) => r.propertyId === val) ||
              state.propertyImages.some((r) => r.propertyId === val) ||
              state.propertyPublicationHistory.some((r) => r.propertyId === val) ||
              state.requirementProposals.some((r) => r.property_id === val || r.propertyId === val) ||
              state.leads.some((r) => r.propertyId === val) ||
              state.matchFeedback.some((r) => r.property_id === val || r.propertyId === val);
            if (hasChildren) {
              throw new Error(`Failed query: delete from "properties" where "properties"."id" = $1 params: ${val}`);
            }
          }
          if (name === "propertyMatches") {
            const { val } = extractEq(expr);
            const matchIds = state.propertyMatches.filter((r) => r.propertyId === val).map((r) => r.id);
            const hasSubRefs =
              state.notificationLogs.some((n) => matchIds.includes(n.matchId)) ||
              state.matchFeedback.some((f) => matchIds.includes(f.matchId ?? f.match_id));
            if (hasSubRefs) {
              throw new Error("FK violation on propertyMatches");
            }
          }
          if (name === "shares") {
            const { val } = extractEq(expr);
            const shareIds = state.shares.filter((r) => r.propertyId === val).map((r) => r.id);
            if (state.clientLedger.some((l) => shareIds.includes(l.shareId))) {
              throw new Error("FK violation on shares");
            }
          }

          const bucket = getBucket(name);
          const kept = bucket.filter((r) => !matchRow(r, expr));
          bucket.length = 0;
          bucket.push(...kept);
          return [];
        },
      };
    },
    transaction: async (fn: (tx: any) => Promise<void>) => {
      state.ops.push("transaction:begin");
      await fn(api);
      state.ops.push("transaction:commit");
    },
  };
  return api;
}

const revokeMock = vi.fn(async () => null);

vi.mock("../db", () => ({
  getDb: vi.fn(async () => makeFakeDb()),
}));

vi.mock("../_core/cleanListingPilotService", async () => {
  const actual = await vi.importActual<any>("../_core/cleanListingPilotService");
  return {
    ...actual,
    revokeCleanOfferVersion: (...args: any[]) => revokeMock(...args),
  };
});

import { appRouter } from "../routers";
import { deletePropertyWithDependencies } from "../routers/properties";

function seedProperty7731(agentId = 202) {
  state.properties = [{ id: 7731, name: "Apartamento en La Carolina", agentId, zone: "La Carolina", city: "Bogotá" }];
  state.propertyMatches = [{ id: 501, propertyId: 7731, requirementId: 88 }];
  state.shares = [{ id: 601, propertyId: 7731, userId: 202 }];
  state.notificationLogs = [{ id: 701, matchId: 501, brokerPhone: "573000000000" }];
  state.matchFeedback = [{ id: 801, propertyId: 7731, matchId: 501 }];
  state.clientLedger = [{ id: 901, propertyId: 7731, shareId: 601 }];
  state.leads = [{ id: 1001, propertyId: 7731, name: "Lead Ficticio" }];
  state.referralLinks = [{ id: 1101, propertyId: 7731, agentId: 202 }];
  state.propertyImages = [{ id: 1201, propertyId: 7731, imageUrl: "/img.jpg" }];
  state.propertyPublicationHistory = [{ id: 1301, propertyId: 7731 }];
  state.requirementProposals = [{ id: 1401, propertyId: 7731 }];
  state.ops = [];
}

describe("v34.70: Borrado seguro con FKs, búsqueda por ID/código y Mis Inmuebles ($0 COP)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seedProperty7731(202);
  });

  it("1. deletePropertyWithDependencies limpia referencias de 1er/2do nivel antes de borrar properties sin violar FKs", async () => {
    await deletePropertyWithDependencies(makeFakeDb(), 7731);

    expect(state.properties).toHaveLength(0);
    expect(state.propertyMatches).toHaveLength(0);
    expect(state.shares).toHaveLength(0);
    expect(state.clientLedger).toHaveLength(0);
    expect(state.referralLinks).toHaveLength(0);
    expect(state.propertyImages).toHaveLength(0);
    expect(state.propertyPublicationHistory).toHaveLength(0);
    expect(state.requirementProposals).toHaveLength(0);
    // Conserva leads y matchFeedback desvinculados (FK null)
    expect(state.leads[0].propertyId).toBeNull();
    expect(state.matchFeedback[0].propertyId).toBeNull();
    expect(state.matchFeedback[0].matchId).toBeNull();
    expect(state.notificationLogs[0].matchId).toBeNull();
    expect(state.ops[0]).toBe("transaction:begin");
    expect(state.ops[state.ops.length - 2]).toBe("delete:properties");
    expect(state.ops[state.ops.length - 1]).toBe("transaction:commit");
  });

  it("2. properties.delete respeta RBAC (bloquea tercero, permite titular y admin) y revoca ficha limpia", async () => {
    const reqRes = { req: {} as any, res: {} as any };

    const intruder = appRouter.createCaller({
      ...reqRes,
      user: { id: 999, role: "agent", name: "Otro Agente", email: "otro@test.co" } as any,
    });
    await expect(intruder.properties.delete({ id: 7731 })).rejects.toThrow(/permisos|forbidden/i);
    expect(state.properties).toHaveLength(1);

    const owner = appRouter.createCaller({
      ...reqRes,
      user: { id: 202, role: "agent", name: "Titular", email: "titular@test.co" } as any,
    });
    const resOwner = await owner.properties.delete({ id: 7731 });
    expect(resOwner.success).toBe(true);
    expect(state.properties).toHaveLength(0);
    expect(revokeMock).toHaveBeenCalledWith(expect.objectContaining({ propertyId: 7731 }));

    // Re-sembrar y validar eliminación por admin
    seedProperty7731(202);
    const admin = appRouter.createCaller({
      ...reqRes,
      user: { id: 1, role: "admin", name: "Admin VECY", email: "admin@test.co" } as any,
    });
    const resAdmin = await admin.properties.delete({ id: 7731 });
    expect(resAdmin.success).toBe(true);
    expect(state.properties).toHaveLength(0);
  });

  it("3. matchesPropertyAdminSearch encuentra por ID, código ID-BOG-LA 01, VECY:ID-..., nombre, barrio y matrícula", () => {
    const prop = {
      id: 7731,
      name: "Apartamento en La Carolina",
      location: "Carrera 14 A # 127 - 65",
      zone: "La Carolina",
      city: "Bogotá",
      addressCity: "Bogotá",
      addressNeighborhood: "La Carolina",
      matriculaInmobiliaria: "50N-20114455",
      canonicalExternalId: null,
    };

    expect(matchesPropertyAdminSearch(prop, "7731")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "#7731")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "ID #7731")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "#O7731")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "PROP-7731")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "ID-BOG-LA 01")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "ID-BOG-LA-01")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "La Carolina")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "50N-20114455")).toBe(true);
    expect(matchesPropertyAdminSearch(prop, "9999")).toBe(false);
    expect(matchesPropertyAdminSearch(prop, "ID-MED-POB01")).toBe(false);

    expect(getDisplayPropertyRefCode(prop)).toBe("ID-BOG-LAC");
    expect(
      getDisplayPropertyRefCode({ ...prop, canonicalExternalId: "VECY:ID-BOG-CHI04" }),
    ).toBe("ID-BOG-CHI04");
  });
});
