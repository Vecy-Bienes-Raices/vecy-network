import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  buildSafePrivateDemandMatchItem,
  buildSafePrivateOfferMatchItem,
} from "../_core/smartMatchNetworkService";
import { DEFAULT_PLAN_CATALOG } from "../_core/planEntitlements";
import { SEED_TEACHINGS } from "../_core/jania/founderKnowledgeService";

describe("v35.35.0 — Cero menciones a Wasi en UI/planes, Barra Mágica Red Viva blindada y Grupo 1 tiempo real", () => {
  it("1. Cero menciones visibles a 'Wasi' en Planes, Dashboard, Barra Mágica, Micrositio, planes y semilla comercial", () => {
    const filesToCheck = [
      "client/src/pages/Planes.tsx",
      "client/src/pages/AgentDashboard.tsx",
      "client/src/components/SmartMatchSearchBar.tsx",
      "client/src/pages/AgentMicrosite.tsx",
      "client/src/pages/Home.tsx",
      "client/src/pages/Services.tsx",
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(rel), "utf-8");
      expect(content, rel).not.toMatch(/\bwasi\b/i);
    }
    expect(JSON.stringify(DEFAULT_PLAN_CATALOG)).not.toMatch(/\bwasi\b/i);

    const salesSeed = SEED_TEACHINGS.find(
      (t) => t.id === "seed-planes-efecto-senuelo-venta-consultiva-v35-31",
    );
    expect(salesSeed).toBeTruthy();
    expect(salesSeed!.directive).not.toMatch(/\bwasi\b/i);
    expect(salesSeed!.rawText).not.toMatch(/\bwasi\b/i);
  });

  it("2. Proyecciones de Red Privada VECY (<= 15 días) entregan códigos #O/#D sin filtrar contactos ni origen", () => {
    const offerItem = buildSafePrivateOfferMatchItem(
      {
        id: 8718,
        propertyType: "apartment",
        transactionType: "arriendo",
        price: "0",
        rentPrice: "6500000",
        areaTotal: "110",
        bedrooms: 3,
        bathrooms: 3,
        garages: 2,
        addressNeighborhood: "El Chicó",
        addressCity: "Bogotá",
        idUsuarioWhatsapp: "573001112233@s.whatsapp.net",
        nombreUsuarioWhatsapp: "Inmobiliaria Secreta",
        origenNombre: "Grupo Externo Privado",
        rawText: "Arriendo apto llamar 3001112233",
        createdAt: new Date(Date.now() - 2 * 86_400_000),
      },
      { score: 92, tier: "match", reasons: ["Apartamento", "Arriendo", "El Chicó"] },
    );
    expect(offerItem.code).toBe("#O8718");
    expect(offerItem.priceLabel).toContain("/ mes");
    const offerJson = JSON.stringify(offerItem);
    expect(offerJson).not.toContain("3001112233");
    expect(offerJson).not.toContain("Inmobiliaria Secreta");
    expect(offerJson).not.toContain("Grupo Externo Privado");
    expect(offerJson).not.toContain("rawText");

    const demandItem = buildSafePrivateDemandMatchItem(
      {
        id: 5154,
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        presupuestoMax: "850000000",
        areaMin: "95",
        habitacionesMin: 3,
        banosMin: 2,
        parqueaderosMin: 2,
        addressNeighborhood: "Cedritos",
        addressCity: "Bogotá",
        idUsuarioWhatsapp: "573119998877@s.whatsapp.net",
        nombreUsuarioWhatsapp: "Broker Externo",
        origenNombre: "Otro Grupo",
        rawText: "Busco apto contactar 3119998877",
        createdAt: new Date(Date.now() - 1 * 86_400_000),
      },
      { score: 90, tier: "match", reasons: ["Apartamento", "Venta", "Cedritos"] },
    );
    expect(demandItem.code).toBe("#D5154");
    expect(demandItem.budgetLabel).toContain("Hasta");
    const demandJson = JSON.stringify(demandItem);
    expect(demandJson).not.toContain("3119998877");
    expect(demandJson).not.toContain("Broker Externo");
    expect(demandJson).not.toContain("Otro Grupo");
  });

  it("3. Verifica conexión en routers, páginas públicas y alertas bidireccionales del Grupo 1", () => {
    const propsRouter = fs.readFileSync(path.resolve("server/routers/properties.ts"), "utf-8");
    const janiaRouter = fs.readFileSync(path.resolve("server/routers/janIA.ts"), "utf-8");
    const propsPage = fs.readFileSync(path.resolve("client/src/pages/Properties.tsx"), "utf-8");
    const reqsPage = fs.readFileSync(path.resolve("client/src/pages/RequirementsMarketplace.tsx"), "utf-8");
    const g1Audit = fs.readFileSync(path.resolve("server/_core/jania/group1MatchAuditService.ts"), "utf-8");
    const g1Service = fs.readFileSync(path.resolve("server/_core/jania/group1CommunityService.ts"), "utf-8");
    const cronSrc = fs.readFileSync(path.resolve("server/_core/cronService.ts"), "utf-8");

    expect(propsRouter).toContain("smartMatchNetwork");
    expect(janiaRouter).toContain("smartMatchNetwork");
    expect(propsPage).toContain("trpc.properties.smartMatchNetwork.useQuery");
    expect(reqsPage).toContain("trpc.janIA.smartMatchNetwork.useQuery");
    expect(g1Audit).toContain("export async function getRecentGroup1PublicationMeta");
    expect(g1Service).toContain("getRecentGroup1PublicationMeta(!isIncomingProperty");
    expect(cronSrc).toContain("cron.schedule('30 11 * * *'");
    expect(cronSrc).toContain("cron.schedule('30 14 * * *'");
    expect(cronSrc).toContain("cron.schedule('30 17 * * *'");
    expect(cronSrc).toContain("cron.schedule('30 19 * * *'");
  });
});
