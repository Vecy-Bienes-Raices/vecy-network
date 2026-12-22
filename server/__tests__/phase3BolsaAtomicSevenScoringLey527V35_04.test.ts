import { describe, expect, it } from "vitest";
import {
  BOLSA_MAX_PROMOTERS_PER_PROPERTY,
  BOLSA_SCORING_POINTS,
  LEY_527_BOLSA_TERMS_VERSION,
  calculateBolsaLiquidation,
  isBolsaRefCode,
} from "../../shared/bolsaAgreement";
import {
  isLikelyBotUserAgent,
  joinPropertyBolsaAtomic,
  recordBolsaScoringEvent,
  toggleOwnPropertyBolsaEnabled,
} from "../_core/bolsaPromoterService";
import {
  bolsaPropertyPromoters,
  bolsaScoringEvents,
  properties,
  users,
} from "../../drizzle/schema";

function createInMemoryBolsaDb(initialProperties: Array<any>, initialPromoters: Array<any> = []) {
  const props = initialProperties.map((p) => ({ ...p }));
  const promoters = initialPromoters.map((p) => ({ ...p }));
  const events: Array<any> = [];
  const userPoints = new Map<number, number>();
  let nextPromoterId = promoters.length + 1;
  let nextEventId = 1;

  const extractEqFilters = (cond: any): Record<string, any> => {
    const out: Record<string, any> = {};
    const visit = (node: any) => {
      if (!node) return;
      const chunks = node.queryChunks;
      if (Array.isArray(chunks)) {
        // Detectar patrón eq(col, val) o and(...)
        let colName: string | null = null;
        for (const c of chunks) {
          if (c && typeof c === "object" && "name" in c && typeof c.name === "string" && !("queryChunks" in c)) {
            colName = c.name;
          } else if (c && typeof c === "object" && "value" in c && colName && !Array.isArray(c.value)) {
            out[colName] = c.value;
            colName = null;
          } else if (c && typeof c === "object" && "queryChunks" in c) {
            visit(c);
          }
        }
      }
    };
    visit(cond);
    return out;
  };

  const makeSelectChain = (rowsSource: () => any[]) => {
    let tableRef: any = null;
    let joined = false;
    let filterFn: (row: any) => boolean = () => true;
    const chain: any = {
      from(tbl: any) {
        tableRef = tbl;
        return chain;
      },
      innerJoin() {
        joined = true;
        return chain;
      },
      where(cond: any) {
        const filters = extractEqFilters(cond);
        filterFn = (row: any) => {
          for (const [k, v] of Object.entries(filters)) {
            if (k === "id" && row.id !== v) return false;
            if (k === "property_id" && row.propertyId !== v) return false;
            if (k === "promoter_user_id" && row.promoterUserId !== v) return false;
            if (k === "agentId" && row.agentId !== v) return false;
            if (k === "status" && row.status !== v) return false;
            if (k === "ref_code" && row.refCode !== v) return false;
            if (k === "available" && row.available !== v) return false;
            if (k === "bolsa_enabled" && row.bolsaEnabled !== v) return false;
          }
          return true;
        };
        return chain;
      },
      limit(n: number) {
        return Promise.resolve(resolve().slice(0, n));
      },
      then(resolveFn: any, rejectFn: any) {
        return Promise.resolve(resolve()).then(resolveFn, rejectFn);
      },
    };
    const resolve = () => {
      if (tableRef === properties) return props.filter(filterFn);
      if (tableRef === bolsaPropertyPromoters) {
        const list = promoters.filter(filterFn);
        if (joined) {
          return list.map((r) => ({
            enrollmentId: r.id,
            propertyId: r.propertyId,
            refCode: r.refCode,
            status: r.status,
            promoterUserId: r.promoterUserId,
            pointsTotal: r.pointsTotal,
            promoterName: `Promotor ${r.promoterUserId}`,
            promoterSubdomain: null,
            promoterLogoUrl: null,
            promoterThemeConfig: null,
            promoterActiveTools: null,
          }));
        }
        return list;
      }
      return rowsSource().filter(filterFn);
    };
    return chain;
  };

  const tx: any = {
    async execute() {
      return { rows: [] };
    },
    select() {
      return makeSelectChain(() => []);
    },
    insert(tbl: any) {
      return {
        values(vals: any) {
          const doInsert = () => {
            if (tbl === bolsaPropertyPromoters) {
              const row = { id: nextPromoterId++, ...vals };
              promoters.push(row);
              return [row];
            }
            if (tbl === bolsaScoringEvents) {
              if (events.some((e) => e.dedupKey === vals.dedupKey)) {
                return [];
              }
              const row = { id: nextEventId++, ...vals };
              events.push(row);
              return [row];
            }
            return [];
          };
          const chain: any = {
            onConflictDoNothing() {
              return chain;
            },
            returning() {
              return Promise.resolve(doInsert());
            },
            then(res: any, rej: any) {
              return Promise.resolve(doInsert()).then(res, rej);
            },
          };
          return chain;
        },
      };
    },
    update(tbl: any) {
      return {
        set(vals: any) {
          return {
            async where(cond: any) {
              const filters = extractEqFilters(cond);
              if (tbl === bolsaPropertyPromoters) {
                const row = promoters.find((p) => p.id === filters.id);
                if (row) {
                  if (vals.pointsTotal) {
                    const inc = vals.pointsTotal.queryChunks?.find((c: any) => typeof c === "number" || (c && typeof c.value === "number"));
                    const amt = typeof inc === "number" ? inc : Number(inc?.value || 0);
                    row.pointsTotal += amt;
                  }
                  if (vals.validClicksCount) row.validClicksCount += 1;
                  if (vals.deepInteractionsCount) row.deepInteractionsCount += 1;
                  if (vals.scheduledVisitsCount) row.scheduledVisitsCount += 1;
                }
              } else if (tbl === properties) {
                const row = props.find((p) => p.id === filters.id);
                if (row && "bolsaEnabled" in vals) {
                  row.bolsaEnabled = vals.bolsaEnabled;
                }
              } else if (tbl === users) {
                const uid = filters.id;
                userPoints.set(uid, (userPoints.get(uid) || 0) + 1);
              }
            },
          };
        },
      };
    },
    async transaction(fn: any) {
      return await fn(tx);
    },
  };

  return { db: tx, props, promoters, events };
}

describe("Fase 3 (v35.04) — Bolsa Colaborativa 40/10/10/40, tope atómico 7, Scoring Engine y Ley 527", () => {
  it("calcula liquidación directa 40/20/40 y con Bolsa 40/10/10/40 (con acumulación 40% + cuota 10%)", () => {
    const direct = calculateBolsaLiquidation({
      salePriceCop: 500_000_000,
      commissionPct: 3,
      isBolsaOperation: false,
    });
    expect(direct.mode).toBe("direct_40_20_40");
    expect(direct.totalCommissionCop).toBe(15_000_000);
    expect(direct.captadorCop).toBe(6_000_000);
    expect(direct.vecyCop).toBe(3_000_000);
    expect(direct.bolsaCop).toBe(0);
    expect(direct.colocadorCop).toBe(6_000_000);

    const withBolsa = calculateBolsaLiquidation({
      salePriceCop: 500_000_000,
      commissionPct: 3,
      isBolsaOperation: true,
      promoters: [
        { promoterUserId: 10, promoterName: "Ana", points: 10 },
        { promoterUserId: 20, promoterName: "Beto", points: 20 },
        { promoterUserId: 30, promoterName: "Clara", points: 70 },
      ],
      buyerBroughtByPromoterId: 20,
    });
    expect(withBolsa.mode).toBe("bolsa_40_10_10_40");
    expect(withBolsa.captadorCop).toBe(6_000_000);
    expect(withBolsa.vecyCop).toBe(1_500_000);
    expect(withBolsa.bolsaCop).toBe(1_500_000);
    expect(withBolsa.colocadorCop).toBe(6_000_000);

    const ana = withBolsa.promotersBreakdown.find((p) => p.promoterUserId === 10)!;
    const beto = withBolsa.promotersBreakdown.find((p) => p.promoterUserId === 20)!;
    const clara = withBolsa.promotersBreakdown.find((p) => p.promoterUserId === 30)!;
    expect(ana.bolsaShareCop).toBe(150_000);
    expect(beto.bolsaShareCop).toBe(300_000);
    expect(beto.broughtBuyer).toBe(true);
    expect(beto.colocadorCop).toBe(6_000_000);
    expect(beto.totalPayoutCop).toBe(6_300_000);
    expect(clara.bolsaShareCop).toBe(1_050_000);

    const sumBolsa = withBolsa.promotersBreakdown.reduce((acc, p) => acc + p.bolsaShareCop, 0);
    expect(sumBolsa).toBe(withBolsa.bolsaCop);
    expect(withBolsa.captadorCop + withBolsa.vecyCop + withBolsa.bolsaCop + withBolsa.colocadorCop).toBe(
      withBolsa.totalCommissionCop,
    );
  });

  it("permite del 1.º al 7.º promotor con trazabilidad Ley 527 y bloquea estrictamente al 8.º", async () => {
    const { db, promoters } = createInMemoryBolsaDb([
      { id: 101, name: "Apto Cedritos", agentId: 999, available: true, bolsaEnabled: true },
    ]);

    // Rechaza si no acepta Ley 527
    await expect(
      joinPropertyBolsaAtomic({
        propertyId: 101,
        userId: 1,
        termsAccepted: false,
        dbOverride: db,
        entitlementsOverride: { isAdmin: false, plan: { name: "Agente Pro", bolsaPromoterLimit: 20 } },
      }),
    ).rejects.toThrow(/Ley 527/i);

    // Rechaza auto-postulación del captador
    await expect(
      joinPropertyBolsaAtomic({
        propertyId: 101,
        userId: 999,
        termsAccepted: true,
        dbOverride: db,
        entitlementsOverride: { isAdmin: false, plan: { name: "Agente Pro", bolsaPromoterLimit: 20 } },
      }),
    ).rejects.toThrow(/captador oficial/i);

    // Inscribe exactamente 7 agentes
    let firstRef = "";
    for (let u = 1; u <= BOLSA_MAX_PROMOTERS_PER_PROPERTY; u++) {
      const res = await joinPropertyBolsaAtomic({
        propertyId: 101,
        userId: u,
        termsAccepted: true,
        ip: `186.154.0.${u}`,
        userAgent: "Mozilla/5.0 Chrome/134",
        dbOverride: db,
        entitlementsOverride: { isAdmin: false, plan: { name: "Agente Pro", bolsaPromoterLimit: 20 } },
      });
      if (u === 1) firstRef = res.enrollment.refCode;
      expect(isBolsaRefCode(res.enrollment.refCode)).toBe(true);
      expect(res.enrollment.termsVersion).toBe(LEY_527_BOLSA_TERMS_VERSION);
      expect(res.enrollment.termsHashSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(res.enrollment.termsIp).toBe(`186.154.0.${u}`);
      expect(res.slotsRemaining).toBe(BOLSA_MAX_PROMOTERS_PER_PROPERTY - u);
    }
    expect(promoters.length).toBe(7);

    // Re-inscripción idempotente del agente #1 no consume otro cupo
    const again = await joinPropertyBolsaAtomic({
      propertyId: 101,
      userId: 1,
      termsAccepted: true,
      dbOverride: db,
      entitlementsOverride: { isAdmin: false, plan: { name: "Agente Pro", bolsaPromoterLimit: 20 } },
    });
    expect(again.alreadyEnrolled).toBe(true);
    expect(again.enrollment.refCode).toBe(firstRef);
    expect(promoters.length).toBe(7);

    // El 8.º agente queda bloqueado estrictamente
    await expect(
      joinPropertyBolsaAtomic({
        propertyId: 101,
        userId: 8,
        termsAccepted: true,
        dbOverride: db,
        entitlementsOverride: { isAdmin: false, plan: { name: "Agente Pro", bolsaPromoterLimit: 20 } },
      }),
    ).rejects.toThrow(/Cupos completos \(7\/7\)/i);
  });

  it("respeta las cuotas del plan Semilla (0 propios en Bolsa, tope de promotor)", async () => {
    const { db, props } = createInMemoryBolsaDb([
      { id: 201, name: "Casa Propia", agentId: 50, available: true, bolsaEnabled: false },
      { id: 202, name: "Oferta Externa", agentId: 99, available: true, bolsaEnabled: true },
    ]);

    await expect(
      toggleOwnPropertyBolsaEnabled({
        userId: 50,
        propertyId: 201,
        enabled: true,
        dbOverride: db,
        entitlementsOverride: { isAdmin: false, plan: { name: "Vecy Semilla", bolsaOwnPropertiesLimit: 0 } },
      }),
    ).rejects.toThrow(/Vecy Semilla/i);
    expect(props[0].bolsaEnabled).toBe(false);

    const enabledRes = await toggleOwnPropertyBolsaEnabled({
      userId: 50,
      propertyId: 201,
      enabled: true,
      dbOverride: db,
      entitlementsOverride: { isAdmin: false, plan: { name: "Vecy Agente Pro", bolsaOwnPropertiesLimit: 10 } },
    });
    expect(enabledRes.bolsaEnabled).toBe(true);
    expect(props[0].bolsaEnabled).toBe(true);
  });

  it("Vecy Scoring Engine suma +1/+3/+10, deduplica, bloquea auto-clics y filtra bots", async () => {
    expect(isLikelyBotUserAgent("Googlebot/2.1")).toBe(true);
    expect(isLikelyBotUserAgent("curl/8.5.0")).toBe(true);
    expect(isLikelyBotUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/134.0 Mobile Safari/537.36")).toBe(false);

    const { db, promoters, events } = createInMemoryBolsaDb(
      [{ id: 301, name: "Apto Chico", agentId: 10, available: true, bolsaEnabled: true }],
      [
        {
          id: 1,
          propertyId: 301,
          promoterUserId: 77,
          refCode: "VP-301-ABCDE12345",
          status: "active",
          pointsTotal: 0,
          validClicksCount: 0,
          deepInteractionsCount: 0,
          scheduledVisitsCount: 0,
        },
      ],
    );

    // Bot bloqueado
    const botRes = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "valid_click",
      ip: "1.1.1.1",
      userAgent: "Googlebot/2.1",
      dbOverride: db,
    });
    expect(botRes.recorded).toBe(false);
    expect(botRes.reason).toBe("bot_filtered");

    // Auto-clic bloqueado
    const selfRes = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "valid_click",
      ip: "190.10.20.30",
      userAgent: "Mozilla/5.0 Chrome/134",
      viewerUserId: 77,
      dbOverride: db,
    });
    expect(selfRes.recorded).toBe(false);
    expect(selfRes.reason).toBe("self_click_blocked");

    // Clic válido (+1) y deduplicación del repetido
    const click1 = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "valid_click",
      ip: "181.50.10.20",
      userAgent: "Mozilla/5.0 Chrome/134",
      visitorSessionId: "sess-1",
      dbOverride: db,
    });
    const click2 = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "valid_click",
      ip: "181.50.10.20",
      userAgent: "Mozilla/5.0 Chrome/134",
      visitorSessionId: "sess-1",
      dbOverride: db,
    });
    expect(click1.recorded).toBe(true);
    expect(click1.pointsAwarded).toBe(BOLSA_SCORING_POINTS.valid_click);
    expect(click2.recorded).toBe(false);
    expect(click2.deduplicated).toBe(true);

    // Interacción profunda (+3)
    const deep = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "deep_interaction",
      ip: "181.50.10.20",
      userAgent: "Mozilla/5.0 Chrome/134",
      visitorSessionId: "sess-1",
      dbOverride: db,
    });
    expect(deep.recorded).toBe(true);
    expect(deep.pointsAwarded).toBe(BOLSA_SCORING_POINTS.deep_interaction);

    // Visita agendada (+10) y deduplicación por solicitudId
    const visit1 = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "scheduled_visit",
      solicitudId: 2501,
      dbOverride: db,
    });
    const visitDup = await recordBolsaScoringEvent({
      refCode: "VP-301-ABCDE12345",
      eventType: "scheduled_visit",
      solicitudId: 2501,
      dbOverride: db,
    });
    expect(visit1.recorded).toBe(true);
    expect(visit1.pointsAwarded).toBe(BOLSA_SCORING_POINTS.scheduled_visit);
    expect(visitDup.deduplicated).toBe(true);

    expect(events.length).toBe(3);
    expect(promoters[0].validClicksCount).toBe(1);
    expect(promoters[0].deepInteractionsCount).toBe(1);
    expect(promoters[0].scheduledVisitsCount).toBe(1);
  });
});
