import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_STORE_ELIGIBLE_PLAN_CODES,
  RECOMMENDED_PUBLIC_PLAN_CODE,
  isPropertyPubliclyVisible,
  isRequirementPubliclyVisible,
  type PublicVisibilityContext,
} from "../_core/publicVisibilityPolicy";
import { DEFAULT_PLAN_CATALOG } from "../_core/planEntitlements";
import { VECY_VERSION } from "../../shared/const";

function buildVisibilityCtx(): PublicVisibilityContext {
  const usersById = new Map([
    [1, { id: 1, role: "admin", planCode: "elite_ia", subscriptionStatus: "active" }],
    [10, { id: 10, role: "agent", planCode: "free", subscriptionStatus: "active" }],
    [20, { id: 20, role: "agent", planCode: "agente_pro", subscriptionStatus: "active" }],
    [30, { id: 30, role: "agent", planCode: "inmobiliaria_growth", subscriptionStatus: "active" }],
    [40, { id: 40, role: "agent", planCode: "elite_ia", subscriptionStatus: "active" }],
  ]);

  return {
    usersById,
    activeRecommendedUserIds: new Set([20, 30, 40]),
    usersWithSubHistory: new Set([10, 20, 30, 40]),
    now: new Date(),
  };
}

describe("v35.14.0 — Opción B (vitrina pública solo planes pagos), copy Barra Mágica, borrador post-login y optimización de activos", () => {
  it("1. PUBLIC_STORE_ELIGIBLE_PLAN_CODES contiene exactamente los 3 planes pagos y excluye free", () => {
    expect(RECOMMENDED_PUBLIC_PLAN_CODE).toBe("inmobiliaria_growth");
    expect([...PUBLIC_STORE_ELIGIBLE_PLAN_CODES].sort()).toEqual([
      "agente_pro",
      "elite_ia",
      "inmobiliaria_growth",
    ]);
    expect(PUBLIC_STORE_ELIGIBLE_PLAN_CODES.has("free")).toBe(false);
  });

  it("2. Visibilidad pública de propiedades y requerimientos cumple Opción B y mantiene grupos externos ocultos", () => {
    const ctx = buildVisibilityCtx();
    const baseProp = {
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
      origenTipo: "web_portal_user",
    };

    // Free queda fuera de la vitrina pública (cruza en privado / Grupo Oficial)
    expect(isPropertyPubliclyVisible({ ...baseProp, agentId: 10 }, ctx)).toBe(false);
    // Los 3 planes pagos activos sí aparecen en la vitrina pública
    expect(isPropertyPubliclyVisible({ ...baseProp, agentId: 20 }, ctx)).toBe(true);
    expect(isPropertyPubliclyVisible({ ...baseProp, agentId: 30 }, ctx)).toBe(true);
    expect(isPropertyPubliclyVisible({ ...baseProp, agentId: 40 }, ctx)).toBe(true);
    // Admin / VECY directo siempre visible
    expect(isPropertyPubliclyVisible({ ...baseProp, agentId: 1 }, ctx)).toBe(true);
    // Grupos externos siempre ocultos incluso para un plan pago
    expect(
      isPropertyPubliclyVisible({ ...baseProp, agentId: 30, origenTipo: "grupo_externo" }, ctx),
    ).toBe(false);
    expect(
      isPropertyPubliclyVisible({ ...baseProp, agentId: 40, origenId: "120363000@g.us" }, ctx),
    ).toBe(false);

    // Requerimientos siguen exactamente la misma regla
    const baseReq = {
      status: "active",
      publishToReqStore: true,
      origenTipo: "web_portal_user",
    };
    expect(isRequirementPubliclyVisible({ ...baseReq, userId: 10 }, ctx)).toBe(false);
    expect(isRequirementPubliclyVisible({ ...baseReq, userId: 20 }, ctx)).toBe(true);
    expect(isRequirementPubliclyVisible({ ...baseReq, userId: 30 }, ctx)).toBe(true);
    expect(isRequirementPubliclyVisible({ ...baseReq, userId: 40 }, ctx)).toBe(true);
    expect(isRequirementPubliclyVisible({ ...baseReq, userId: 1 }, ctx)).toBe(true);
    expect(
      isRequirementPubliclyVisible({ ...baseReq, userId: 20, origenTipo: "whatsapp_group" }, ctx),
    ).toBe(false);
  });

  it("3. DEFAULT_PLAN_CATALOG y Planes.tsx reflejan Opción B en español claro sin mencionar Wompi", () => {
    const freePlan = DEFAULT_PLAN_CATALOG.find((p) => p.code === "free");
    expect(freePlan).toBeDefined();
    expect(freePlan?.autoRepublishStore).toBe(false);
    expect(freePlan?.features.join(" ")).toContain("motor privado de MATCH");

    const planesSrc = fs.readFileSync(path.resolve("client/src/pages/Planes.tsx"), "utf-8");
    expect(planesSrc).toContain("motor privado de MATCH");
    expect(planesSrc).toContain("Tienda pública web");
    expect(planesSrc.toLowerCase()).not.toContain("wompi");
  });

  it("4. SmartMatchSearchBar diferencia compradores/propietarios vs colegas sin decir 'pega un WhatsApp'", () => {
    const src = fs.readFileSync(path.resolve("client/src/components/SmartMatchSearchBar.tsx"), "utf-8");
    expect(src.toLowerCase()).not.toContain("pega un whatsapp");
    expect(src).toContain("publicación de tus grupos de WhatsApp");
    expect(src).toContain("¿Propietario vendiendo, arrendando o permutando?");
    expect(src).toContain("¿Buscas inmueble?");
  });

  it("5. Properties.tsx y RequirementsMarketplace.tsx persisten y restauran vecy_smart_match_pending_publish", () => {
    const propsSrc = fs.readFileSync(path.resolve("client/src/pages/Properties.tsx"), "utf-8");
    const reqsSrc = fs.readFileSync(path.resolve("client/src/pages/RequirementsMarketplace.tsx"), "utf-8");
    expect(propsSrc).toContain("vecy_smart_match_pending_publish");
    expect(propsSrc).toContain("Recuperamos tu búsqueda para publicarla en un clic.");
    expect(reqsSrc).toContain("vecy_smart_match_pending_publish");
    expect(reqsSrc).toContain("Recuperamos los datos de tu inmueble para publicarlo en un clic.");
  });

  it("6. Versión v35.14+, logo optimizado (<200 KB) y dossier archivado (<150 KB) preservando hitos v33.13/v33.14", () => {
    expect(VECY_VERSION).toMatch(/^v35\.(1[4-9]|[2-9]\d)$/);
    const logoSize = fs.statSync(path.resolve("client/public/logo-vecy.png")).size;
    expect(logoSize).toBeLessThan(200_000);

    const dossierPath = path.resolve("VECY_CORE_PROYECTO/documentos_maestros/vecy_network_technical_dossier.md");
    const dossierSize = fs.statSync(dossierPath).size;
    expect(dossierSize).toBeLessThan(150_000);
    const dossier = fs.readFileSync(dossierPath, "utf-8");
    expect(dossier).toContain("v33.13.0");
    expect(dossier).toContain("v33.14.0");

    expect(
      fs.existsSync(path.resolve("VECY_CORE_PROYECTO/documentos_maestros/CAMPAÑA_LANZAMIENTO_7_DIAS_VECY_2027.md")),
    ).toBe(true);
    expect(
      fs.existsSync(path.resolve("client/public/assets/jania/lanzamiento-2027/dia01-barra-magica.jpg")),
    ).toBe(true);
  });
});
