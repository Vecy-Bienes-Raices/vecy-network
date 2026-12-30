import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  buildDeterministicWebsiteProposal,
  generateAgentWebsiteProposal,
  normalizeAndGuardWebsiteProposal,
  slugifyAgencySubdomain,
} from "../_core/websiteAiBuilderService";

describe("v35.33.0 — Armar mi sitio con JanIA ($0 COP) y Foto de Portada editorial en Hero", () => {
  it("1. Generación determinística $0 COP para las 6 especialidades con contraste >= 4.5:1", async () => {
    const specialties = ["residencial", "lujo", "arriendos", "comercial", "rural", "inversion"];
    for (const specialty of specialties) {
      const res = await generateAgentWebsiteProposal({
        agencyName: "Alianza Norte Inmobiliaria",
        cityOrZones: "Bogotá, Cedritos y Colina",
        specialty,
        stylePreference: "auto",
        tone: "ejecutivo",
      });
      expect(res.source).toBe("deterministic_fallback");
      expect(res.agencyName).toBe("Alianza Norte Inmobiliaria");
      expect(res.heroTitle.length).toBeGreaterThan(10);
      expect(res.slogan.length).toBeGreaterThan(10);
      expect(res.biography).toContain("Bogotá");
      expect(res.trustHighlights).toHaveLength(3);
      expect(res.contrastRatio).toBeGreaterThanOrEqual(4.5);
      expect(res.suggestedSubdomain).toBe("alianza-norte-inmobiliaria");
      expect(["vecy-executive", "vecy-editorial", "vecy-minimal", "vecy-crystal"]).toContain(
        res.templateStyle,
      );
    }

    const minimalForced = buildDeterministicWebsiteProposal({
      cityOrZones: "Medellín, El Poblado",
      specialty: "lujo",
      stylePreference: "vecy-minimal",
      tone: "lujo",
    });
    expect(minimalForced.templateStyle).toBe("vecy-minimal");
    expect(minimalForced.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(slugifyAgencySubdomain("Gestión & Élite Bogotá")).toBe("gestion-elite-bogota");
  });

  it("2. Guardarraíl de contraste y limpieza de términos prohibidos en normalizeAndGuardWebsiteProposal", () => {
    const guarded = normalizeAndGuardWebsiteProposal(
      {
        agencyName: "Casa Viva",
        heroTitle: "Paga con Wompi y WhatsApp empresarial hoy",
        primaryColor: "#222222",
        secondaryColor: "#111111",
        trustHighlights: ["Solo", "Dos"],
      },
      {
        cityOrZones: "Cali",
        specialty: "residencial",
        stylePreference: "auto",
      },
      "gemini_free",
    );
    expect(guarded.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(guarded.primaryColor).not.toBe("#222222");
    expect(guarded.heroTitle.toLowerCase()).not.toContain("wompi");
    expect(guarded.heroTitle.toLowerCase()).not.toContain("whatsapp empresarial");
    expect(guarded.trustHighlights).toHaveLength(3);
  });

  it("3. Integración completa en index.ts, agent.ts, AgentDashboard.tsx y AgentMicrosite.tsx", () => {
    const indexSrc = fs.readFileSync(path.resolve("server/_core/index.ts"), "utf-8");
    const agentRouterSrc = fs.readFileSync(path.resolve("server/routers/agent.ts"), "utf-8");
    const dashboardSrc = fs.readFileSync(path.resolve("client/src/pages/AgentDashboard.tsx"), "utf-8");
    const micrositeSrc = fs.readFileSync(path.resolve("client/src/pages/AgentMicrosite.tsx"), "utf-8");
    const serviceSrc = fs.readFileSync(path.resolve("server/_core/websiteAiBuilderService.ts"), "utf-8");

    expect(indexSrc).toContain('uploadPurpose === "hero_banner"');
    expect(agentRouterSrc).toContain("generateSiteProposalWithJania");
    expect(agentRouterSrc).toContain("heroBannerUrl");
    expect(agentRouterSrc).toContain("heroTitle");
    expect(agentRouterSrc).toContain("trustHighlights");
    expect(serviceSrc).toContain("allowPaidFailover: false");
    expect(dashboardSrc).toContain('data-testid="btn-jania-site-builder"');
    expect(dashboardSrc).toContain('data-testid="btn-run-jania-site-builder"');
    expect(dashboardSrc).toContain("Armar mi sitio con JanIA en 15 segundos");
    expect(dashboardSrc).toContain("Subir Portada");
    expect(dashboardSrc).toContain("purpose=hero_banner");
    expect(micrositeSrc).toContain("hasHeroBanner");
    expect(micrositeSrc).toContain("heroUseDarkText");
    expect(micrositeSrc).toContain("trustHighlights");
  });
});
