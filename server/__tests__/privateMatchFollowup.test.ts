import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { conversations, messages, pendingSessions, propertyMatches } from "../../drizzle/schema";
import {
  dispatchDuePrivateMatchNotices, settlePrivateMatchRegistration, withPrivateMatchWebThread,
} from "../_core/jania/privateMatchFollowup";
import { formatPrivateListingReceipt } from "../_core/jania/dmListingAndMatchService";
import { buildListingChannelRedirect, isListingWorkflowQuestion } from "../_core/jania/groupModerationService";

const mocked = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocked.getDb }));

const jid = "573001234567@s.whatsapp.net";
const webOwner = "web-user-17";
const dialect = new PgDialect();

function useMatchDb() {
  const watch = new Map<string, any>();
  const pairs = new Map<number, { id: number; counterpartId: number; score: string }[]>();
  const threads = new Map([[8, "17"], [9, "99"]]);
  const posted: any[] = [];
  let throwOnUpsert = false;
  const db = {
    select: (fields?: object) => ({
      from(table: unknown) {
        let params: unknown[] = [];
        let whereSql = "";
        const query = {
          innerJoin: () => query,
          where(condition: SQL) {
            ({ params, sql: whereSql } = dialect.sqlToQuery(condition));
            return query;
          },
          orderBy: () => query,
          limit: () => query,
          for: () => query,
          then(resolve: (rows: unknown[]) => unknown) {
            if (table === pendingSessions) {
              if (!fields) {
                const row = watch.get(String(params[0]));
                return resolve(row ? [{ sessionData: structuredClone(row) }] : []);
              }
              return resolve([...watch.keys()].map(jid => ({ jid })));
            }
            if (table === conversations) {
              return resolve(threads.get(Number(params[0])) === String(params[1]) ? [{ id: params[0] }] : []);
            }
            expect(table).toBe(propertyMatches);
            expect(whereSql).toContain('"origen_id"');
            expect(whereSql).toContain('"available"');
            expect(params).toContain("85");
            return resolve(pairs.get(Number(params[0])) || []);
          },
        };
        return query;
      },
    }),
    insert: (table: unknown) => ({
      values(value: any) {
        if (table === messages) {
          posted.push(value);
          return Promise.resolve();
        }
        expect(table).toBe(pendingSessions);
        return {
          onConflictDoUpdate: async () => {
            if (throwOnUpsert) throw new Error("Simulated tracking write failure");
            watch.set(value.jid, structuredClone(value.sessionData));
          },
        };
      },
    }),
    update: (table: unknown) => ({
      set(value: any) {
        return {
          where: async (condition: SQL) => {
            if (table === pendingSessions) {
              const { params } = dialect.sqlToQuery(condition);
              watch.set(String(params[0]), value.sessionData);
            }
          },
        };
      },
    }),
    transaction: async (run: (tx: unknown) => Promise<unknown>) => run(db),
  };
  mocked.getDb.mockResolvedValue(db);
  return { watch, pairs, threads, posted, failWatchWrites: () => { throwOnUpsert = true; } };
}

const evaluate = vi.fn(async (options: { onEvaluationCompleted?: (ids: number[]) => void }) => {
  options.onEvaluationCompleted?.([]);
});

describe("Coincidencias de fichas registradas en privado", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("confirma un cotejo sin resultados, avisa por WhatsApp cuando aparece un cruce y no repite la contraparte", async () => {
    const { pairs } = useMatchDb();
    const update = await settlePrivateMatchRegistration({ actor: jid, side: "requirement", listingId: 11, evaluate });
    expect(update).toMatchObject({ evaluated: true, tracking: true, matches: [] });
    expect(formatPrivateListingReceipt({
      savedRecordCode: "REQ-11", savedKind: "demand", privateUpdate: update,
    })).toMatch(/Por ahora no encontré coincidencias[\s\S]*este mismo chat/);
    const send = vi.fn().mockResolvedValue(true);

    await dispatchDuePrivateMatchNotices(send);
    expect(send).not.toHaveBeenCalled();
    pairs.set(11, [{ id: 301, counterpartId: 49, score: "93" }]);
    await dispatchDuePrivateMatchNotices(send);
    pairs.set(11, [{ id: 302, counterpartId: 49, score: "95" }]);
    await dispatchDuePrivateMatchNotices(send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(jid, expect.stringMatching(/REQ-11.*#M301/));
  });

  it("conserva un envío fallido para reintento y omite los códigos ya incluidos en el comprobante", async () => {
    const { pairs, watch } = useMatchDb();
    pairs.set(12, [{ id: 300, counterpartId: 53, score: "91" }]);
    const update = await settlePrivateMatchRegistration({ actor: jid, side: "property", listingId: 12, evaluate });
    expect(update.matches).toEqual([{ matchCode: "#M300", score: 91 }]);
    const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    pairs.set(12, [
      { id: 300, counterpartId: 53, score: "91" },
      { id: 303, counterpartId: 54, score: "90" },
    ]);

    await dispatchDuePrivateMatchNotices(send);
    expect([...watch.values()][0].reportedCounterparts).toEqual([53]);
    await dispatchDuePrivateMatchNotices(send);
    await dispatchDuePrivateMatchNotices(send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([, text]) => text.includes("#M303") && !text.includes("#M300"))).toBe(true);
  });

  it("escribe el aviso únicamente en la conversación web del titular", async () => {
    const { pairs, threads, posted } = useMatchDb();
    const input = { actor: webOwner, side: "property" as const, listingId: 14, evaluate };
    expect((await settlePrivateMatchRegistration(input)).tracking).toBe(false);
    await withPrivateMatchWebThread(webOwner, 8, () => settlePrivateMatchRegistration(input));
    await withPrivateMatchWebThread(webOwner, 9, () => settlePrivateMatchRegistration(input));
    const send = vi.fn();
    pairs.set(14, [{ id: 360, counterpartId: 65, score: "96" }]);

    await dispatchDuePrivateMatchNotices(send);
    expect(posted).toEqual([expect.objectContaining({ conversationId: 8, content: expect.stringContaining("#M360") })]);
    expect(send).not.toHaveBeenCalled();
    threads.delete(8);
    pairs.set(14, [{ id: 361, counterpartId: 66, score: "97" }]);
    await dispatchDuePrivateMatchNotices(send);
    expect(posted).toHaveLength(1);
  });

  it("conserva el resultado inmediato aunque falle la escritura del seguimiento", async () => {
    const { pairs, failWatchWrites } = useMatchDb();
    pairs.set(11, [{ id: 300, counterpartId: 53, score: "91" }]);
    failWatchWrites();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const update = await settlePrivateMatchRegistration({ actor: jid, side: "requirement", listingId: 11, evaluate });
      expect(update).toEqual({ evaluated: true, tracking: false, matches: [{ matchCode: "#M300", score: 91 }] });
    } finally {
      warn.mockRestore();
    }
  });

  it("detecta ayuda sobre fichas y MATCH sin confundir una oferta o una consulta judicial", () => {
    expect(isListingWorkflowQuestion("¿Qué le falta a mi requerimiento?")).toBe(true);
    expect(isListingWorkflowQuestion("¿Ya salió algún MATCH?")).toBe(true);
    expect(isListingWorkflowQuestion("¿Dónde puedo registrar mi oferta?")).toBe(true);
    expect(isListingWorkflowQuestion("Vendo apartamento de 3 alcobas en Cedritos")).toBe(false);
    expect(isListingWorkflowQuestion("¿Cómo registro una demanda judicial?")).toBe(false);
    expect(buildListingChannelRedirect()).toMatch(/Grupo 1[\s\S]*wa\.me[\s\S]*vecygroup\.com\/jania/);
  });
});
