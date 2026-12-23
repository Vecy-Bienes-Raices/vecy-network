import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getWompiGatewayConfigStatus,
  verifyWompiTransactionAndReconcile,
} from "../_core/wompiBillingService";

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function createFakeBillingDb(initialTx: any) {
  const rows = [{ ...initialTx }];
  return {
    rows,
    select() {
      const chain: any = {
        from() { return chain; },
        where() { return chain; },
        orderBy() { return chain; },
        limit() { return Promise.resolve(rows); },
      };
      return chain;
    },
    update() {
      return {
        set(vals: any) {
          return {
            where() {
              Object.assign(rows[0], vals);
              return Promise.resolve([rows[0]]);
            },
          };
        },
      };
    },
  };
}

describe("Fase 4 (v35.06.0) — Wompi config check, retorno instantáneo idempotente y 0 marcas en UI", () => {
  it("detecta production vs sandbox por prefijo y alerta mezcla de llaves", () => {
    const prod = getWompiGatewayConfigStatus({
      publicKey: "pub_prod_abc123",
      privateKey: "prv_prod_xyz",
      eventsSecret: "prod_events_123",
      integritySecret: "prod_integrity_456",
      publicBaseUrl: "https://vecygroup.com",
    });
    expect(prod.configured).toBe(true);
    expect(prod.mode).toBe("production");
    expect(prod.keysConsistent).toBe(true);
    expect(prod.apiBaseUrl).toBe("https://production.wompi.co/v1");
    expect(prod.webhookUrl).toBe("https://vecygroup.com/api/webhooks/wompi");

    const sandbox = getWompiGatewayConfigStatus({
      publicKey: "pub_test_abc123",
      privateKey: "prv_test_xyz",
      eventsSecret: "test_events_123",
      integritySecret: "test_integrity_456",
    });
    expect(sandbox.configured).toBe(true);
    expect(sandbox.mode).toBe("sandbox");
    expect(sandbox.keysConsistent).toBe(true);
    expect(sandbox.apiBaseUrl).toBe("https://sandbox.wompi.co/v1");

    const mixed = getWompiGatewayConfigStatus({
      publicKey: "pub_prod_abc123",
      privateKey: "prv_test_wrong",
      eventsSecret: "prod_events_123",
      integritySecret: "test_integrity_wrong",
    });
    expect(mixed.keysConsistent).toBe(false);
    expect(mixed.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it("reconcilia pago APPROVED al volver del checkout y es idempotente en reintentos", async () => {
    const fakeDb = createFakeBillingDb({
      id: 1,
      userId: 42,
      planCode: "agente_pro",
      itemType: "plan",
      addonCode: null,
      reference: "VECY-42-AGENTE_PRO-M-1234",
      amountInCents: 6990000,
      currency: "COP",
      status: "PENDING",
      subscriptionId: null,
      paidAt: null,
    });

    let activatedCount = 0;
    const mockFetch = (async () => ({
      ok: true,
      json: async () => ({
        data: {
          id: "12345-tx-wompi",
          reference: "VECY-42-AGENTE_PRO-M-1234",
          currency: "COP",
          amount_in_cents: 6990000,
          status: "APPROVED",
          payment_method_type: "PSE",
        },
      }),
    })) as unknown as typeof fetch;

    const first = await verifyWompiTransactionAndReconcile({
      userId: 42,
      reference: "VECY-42-AGENTE_PRO-M-1234",
      transactionId: "12345-tx-wompi",
      fetchImpl: mockFetch,
      dbOverride: fakeDb,
      envOverride: {
        publicKey: "pub_test_123",
        privateKey: "prv_test_456",
        eventsSecret: "test_events_789",
        integritySecret: "test_integrity_000",
      },
      onActivateHook: async () => {
        activatedCount++;
      },
    });
    expect(first.found).toBe(true);
    expect(first.status).toBe("APPROVED");
    expect(first.alreadyProcessed).toBe(false);
    expect(activatedCount).toBe(1);
    expect(fakeDb.rows[0].status).toBe("APPROVED");

    const second = await verifyWompiTransactionAndReconcile({
      userId: 42,
      reference: "VECY-42-AGENTE_PRO-M-1234",
      transactionId: "12345-tx-wompi",
      fetchImpl: mockFetch,
      dbOverride: fakeDb,
      envOverride: {
        publicKey: "pub_test_123",
        integritySecret: "test_integrity_000",
      },
    });
    expect(second.status).toBe("APPROVED");
    expect(second.alreadyProcessed).toBe(true);
    expect(activatedCount).toBe(1);
  });

  it("rechaza respuesta remota si referencia o monto no coinciden", async () => {
    const fakeDb = createFakeBillingDb({
      id: 2,
      userId: 42,
      planCode: "agente_pro",
      itemType: "plan",
      addonCode: null,
      reference: "VECY-42-AGENTE_PRO-M-9999",
      amountInCents: 6990000,
      currency: "COP",
      status: "PENDING",
      subscriptionId: null,
      paidAt: null,
    });

    const badFetch = (async () => ({
      ok: true,
      json: async () => ({
        data: {
          id: "99999-tx",
          reference: "VECY-42-AGENTE_PRO-M-9999",
          currency: "COP",
          amount_in_cents: 100000, // monto adulterado menor al esperado
          status: "APPROVED",
        },
      }),
    })) as unknown as typeof fetch;

    const res = await verifyWompiTransactionAndReconcile({
      userId: 42,
      reference: "VECY-42-AGENTE_PRO-M-9999",
      transactionId: "99999-tx",
      fetchImpl: badFetch,
      dbOverride: fakeDb,
      envOverride: {
        publicKey: "pub_test_123",
        integritySecret: "test_integrity_000",
      },
    });
    expect(res.status).toBe("MISMATCH");
    expect(fakeDb.rows[0].status).toBe("PENDING");
  });

  it("audita que existan exactamente 0 menciones a 'wompi' en client/src/", () => {
    const files = walkFiles("client/src");
    const hits: string[] = [];
    for (const file of files) {
      if (!/\.(ts|tsx|js|jsx|css|html)$/.test(file)) continue;
      const content = fs.readFileSync(file, "utf-8");
      if (/wompi/i.test(content)) hits.push(file);
    }
    expect(hits).toEqual([]);
  });

  it("verifica blindaje visual de Login/Registro, autofill oscuro y fluidez de NetworkBackground (v35.07)", () => {
    const loginSrc = fs.readFileSync("client/src/pages/Login.tsx", "utf-8");
    const cssSrc = fs.readFileSync("client/src/index.css", "utf-8");
    const bgSrc = fs.readFileSync("client/src/components/NetworkBackground.tsx", "utf-8");

    expect(loginSrc).toContain("bg-[#0d0d10]");
    expect(loginSrc).toContain('autoComplete="username"');
    expect(loginSrc).toContain("current-password");
    expect(loginSrc).toContain("new-password");
    expect(loginSrc).not.toContain("panel-card p-8 border border-white/10 shadow-2xl backdrop-blur-md");

    expect(cssSrc).toContain("color-scheme: dark;");
    expect(cssSrc).toContain(":is(:autofill, :-webkit-autofill)");
    expect(cssSrc).toContain("background-image: none;");

    expect(bgSrc).toContain("prefers-reduced-motion");
    expect(bgSrc).toContain("contentvisibilityautostatechange");
    expect(bgSrc).toContain("IntersectionObserver");
    expect(bgSrc).toContain("FRAME_INTERVAL");
    expect(bgSrc).not.toContain("contentVisibility: 'auto'");
    expect(bgSrc).toContain("speedScale");
    expect(bgSrc).toContain("const dt =");
    expect(bgSrc).toContain("bursts.push");
    expect(bgSrc).toContain("sparkAccumulator");
    expect(bgSrc).not.toMatch(/if\s*\(!prefersReducedMotion\)\s*\{\s*spark/);
  });

  it("verifica sitio gratis de alto contraste, 4 plantillas con vista previa y Agente IA de nombre libre (v35.09)", () => {
    const agentRouterSrc = fs.readFileSync("server/routers/agent.ts", "utf-8");
    const micrositeSrc = fs.readFileSync("client/src/pages/AgentMicrosite.tsx", "utf-8");
    const dashboardSrc = fs.readFileSync("client/src/pages/AgentDashboard.tsx", "utf-8");

    expect(agentRouterSrc).not.toContain('"#0f4c81"');
    expect(agentRouterSrc).toContain("isFreeStandardSite");
    expect(agentRouterSrc).toContain("contactOnly");

    expect(micrositeSrc).toContain("pickReadableTextColor");
    expect(micrositeSrc).toContain("heroAccentColor");
    expect(micrositeSrc).toContain("aiWidgetEnabled");

    expect(dashboardSrc).toContain("Elige tu Plantilla Web (4 diseños profesionales disponibles)");
    expect(dashboardSrc).toContain("Vista Previa en Vivo");
    expect(dashboardSrc).toContain("Ponle el nombre que tú quieras a tu Agente IA (100 % libre)");
    expect(dashboardSrc).toContain("Modo Vista Previa Interactiva — Plan Vecy Semilla (Gratis)");
    expect(dashboardSrc).toContain("Personalizar Sitio (4 Plantillas)");
    expect(dashboardSrc).toContain("Configurar Agente IA");
  });
});
