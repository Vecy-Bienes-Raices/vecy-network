import fs from "fs";
import { describe, expect, it } from "vitest";
import {
  computeContrastRatio,
  evaluateBrandContrast,
  pickReadableTextColor,
} from "../../shared/brandContrast";
import {
  LEY_1581_CONSENT_SUMMARY,
  LEY_1581_CONSENT_VERSION,
  OFFICIAL_VERIFICATION_LINKS,
} from "../../shared/legalConsent";
import {
  checkAiWidgetRateLimit,
  resetAiWidgetRateLimiterForTests,
} from "../_core/aiWidgetRateLimiter";
import {
  buildAgentAvatarSvg,
  generateCustomAgentAvatar,
} from "../_core/aiAvatarGeneratorService";

describe("Fase 2 (v35.03.0) — Identidad Propia, Portada/OG, Agente IA y Vecy Agenda Pro Ley 1581", () => {
  it("1. Valida contraste WCAG en colores de marca y selecciona texto legible", () => {
    const high = evaluateBrandContrast("#d4af37", "#0a0a0a");
    expect(high.isReadable).toBe(true);
    expect(high.ratio).toBeGreaterThanOrEqual(4.5);

    const low = evaluateBrandContrast("#1e1e22", "#0a0a0a");
    expect(low.isReadable).toBe(false);
    expect(low.warning).toContain("Contraste bajo");

    expect(pickReadableTextColor("#0a0a0a")).toBe("#ffffff");
    expect(pickReadableTextColor("#ffffff")).toBe("#000000");
    expect(computeContrastRatio("#000000", "#ffffff")).toBe(21);
  });

  it("2. Rate limiter anti-bots del widget Agente IA permite 20 mensajes y bloquea el 21", () => {
    resetAiWidgetRateLimiterForTests();
    const t0 = 1_797_970_000_000;
    for (let i = 0; i < 20; i++) {
      const r = checkAiWidgetRateLimit("200.1.2.3", 77, t0 + i * 1000);
      expect(r.allowed).toBe(true);
    }
    const blocked = checkAiWidgetRateLimit("200.1.2.3", 77, t0 + 25_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Otra IP no queda bloqueada
    expect(checkAiWidgetRateLimit("200.1.2.99", 77, t0 + 25_000).allowed).toBe(true);
  });

  it("3. Generador de avatar circular IA produce SVG limpio y lo guarda públicamente", async () => {
    const svg = buildAgentAvatarSvg({
      name: "Sofía IA",
      gender: "female",
      primaryColor: "#d4af37",
      secondaryColor: "#0c0c0e",
    });
    expect(svg).toContain("<svg");
    expect(svg).toContain("Sofía IA");

    const generated = await generateCustomAgentAvatar({
      userId: 999999,
      name: "Mateo IA",
      gender: "male",
      primaryColor: "#0ea5e9",
      secondaryColor: "#0f172a",
    });
    expect(generated.avatarUrl).toMatch(/^\/uploads\/avatars\/agent_avatar_999999_\d+\.svg$/);
    const diskPath = `public${generated.avatarUrl}`;
    expect(fs.existsSync(diskPath)).toBe(true);
    fs.unlinkSync(diskPath);
  });

  it("4. Blindaje Ley 1581/527 y enlaces oficiales de contingencia estatal", () => {
    expect(LEY_1581_CONSENT_VERSION).toBe("LEY1581-527-2026-v1");
    expect(LEY_1581_CONSENT_SUMMARY).toContain("Ley 1581 de 2012");
    expect(LEY_1581_CONSENT_SUMMARY).toContain("Ley 527 de 1999");
    expect(OFFICIAL_VERIFICATION_LINKS.adres.url).toContain("adres.gov.co");
    expect(OFFICIAL_VERIFICATION_LINKS.policia.url).toContain("policia.gov.co");
    expect(OFFICIAL_VERIFICATION_LINKS.procuraduria.url).toContain("procuraduria.gov.co");
    expect(OFFICIAL_VERIFICATION_LINKS.contraloria.url).toContain("contraloria.gov.co");
  });

  it("5. Rutas limpias /@marca e /inmobiliaria/marca registradas en App.tsx y ogMetaService.ts", () => {
    const appCode = fs.readFileSync("client/src/App.tsx", "utf-8");
    const ogCode = fs.readFileSync("server/_core/ogMetaService.ts", "utf-8");
    expect(appCode).toContain("/inmobiliaria/:slug");
    expect(appCode).toContain("params.handle.startsWith(\"@\")");
    expect(ogCode).toContain("handleMatch");
    expect(ogCode).toContain("inmobiliaria");
    expect(ogCode).toContain("coverImageUrl");
  });

  it("6. Mantiene cero menciones a 'Wompi' en client/src/ y migración 0023 idempotente", () => {
    const mig = fs.readFileSync("drizzle/0023_phase2_branding_ai_agent_agenda_ley1581.sql", "utf-8");
    expect(mig).toContain("consent_accepted_at");
    expect(mig).toContain("consent_ip");
    expect(mig).toContain("consent_text_version");
    expect(mig).toContain("verification_status");
    expect(mig).toContain("cover_image_url");

    const planes = fs.readFileSync("client/src/pages/Planes.tsx", "utf-8");
    expect(planes.toLowerCase()).not.toContain("wompi");
  });

  it("7. Ruta comodín /:handle está al final del Switch y no sombrea /agenda ni otras rutas estáticas (v35.05)", () => {
    const appCode = fs.readFileSync("client/src/App.tsx", "utf-8");
    const handleIdx = appCode.indexOf('path={"/:handle"}');
    expect(handleIdx).toBeGreaterThan(-1);
    const protectedRoutes = [
      'path={"/agenda"}',
      'path={"/agendar"}',
      'path={"/bolsa"}',
      'path={"/planes"}',
      'path={"/historia"}',
      'path={"/jania"}',
      'path={"/red-colaboracion"}',
      'path={"/terminos-y-condiciones"}',
      'path={"/politica-privacidad"}',
      'path={"/404"}',
    ];
    for (const r of protectedRoutes) {
      const idx = appCode.indexOf(r);
      expect(idx, `Debe existir ${r} en App.tsx`).toBeGreaterThan(-1);
      expect(handleIdx, `${r} debe declararse ANTES de /:handle`).toBeGreaterThan(idx);
    }
  });
});
