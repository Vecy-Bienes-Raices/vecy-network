import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  VECY_AGENDA_SERVICES,
  VECY_CANONICAL_AGENDA_URL,
  buildAgendaServiceUrl,
  isPropertyVisitService,
  resolveAgendaModalidadFromQuery,
  resolveAgendaServiceFromQuery,
} from "../../shared/agendaServices";
import { RESERVED_SUBDOMAINS } from "../../shared/whitelabel";
import { CORE_SITEMAP_ROUTES } from "../_core/seoService";
import { resolveOpenGraphMeta } from "../_core/ogMetaService";
import { VECY_VERSION } from "../../shared/const";

const root = path.resolve(import.meta.dirname, "../..");

describe("v34.49 — Vecy Agenda Pro Unificada en vecygroup.com/agenda para Todos los Servicios", () => {
  it("1. Catálogo VECY_AGENDA_SERVICES cubre 13 servicios oficiales y resuelve slugs/nombres/modalidades", () => {
    expect(VECY_CANONICAL_AGENDA_URL).toBe("https://vecygroup.com/agenda");
    expect(VECY_AGENDA_SERVICES).toHaveLength(13);

    const avaluo = resolveAgendaServiceFromQuery("avaluo");
    expect(avaluo?.label).toBe("Avalúo Comercial y Estudio de Mercado con IA");
    expect(avaluo?.defaultCode).toBe("SRV-AVA");
    expect(avaluo?.defaultModalidad).toBe("videollamada");

    const jurByText = resolveAgendaServiceFromQuery("Asesoría Jurídica Inmobiliaria");
    expect(jurByText?.slug).toBe("juridica");

    expect(resolveAgendaModalidadFromQuery("virtual")).toBe("videollamada");
    expect(resolveAgendaModalidadFromQuery("llamada")).toBe("llamada");
    expect(resolveAgendaModalidadFromQuery("visita_presencial")).toBe("visita_presencial");

    expect(buildAgendaServiceUrl("prestamo")).toBe("/agenda?servicio=prestamo&modalidad=videollamada");
    expect(buildAgendaServiceUrl("visita", { origin: VECY_CANONICAL_AGENDA_URL.replace("/agenda", "") })).toBe(
      "https://vecygroup.com/agenda?servicio=visita&modalidad=visita_presencial",
    );

    expect(isPropertyVisitService("Visitar inmueble")).toBe(true);
    expect(isPropertyVisitService("Avalúo Comercial y Estudio de Mercado con IA")).toBe(false);
  });

  it("2. Subdominio reservado 'agenda', sitemap y OpenGraph dinámico para /agenda funcionan correctamente", async () => {
    expect(RESERVED_SUBDOMAINS.has("agenda")).toBe(true);
    expect(CORE_SITEMAP_ROUTES.some((r) => r.path === "/agenda")).toBe(true);

    const og = await resolveOpenGraphMeta({
      host: "vecygroup.com",
      pathname: "/agenda",
      search: "?servicio=avaluo&modalidad=videollamada",
    });
    expect(og.title).toContain("Avalúo Comercial y Estudio de Mercado con IA");
    expect(og.title).toContain("Vecy Agenda Pro");
  });

  it("3. Navbar, Services, AgendaForm, validations, NuestraHistoria, JanIA y vecy-agenda-pro 301 están integrados", () => {
    const navbarSrc = fs.readFileSync(path.resolve(root, "client/src/components/Navbar.tsx"), "utf-8");
    const servicesSrc = fs.readFileSync(path.resolve(root, "client/src/pages/Services.tsx"), "utf-8");
    const formSrc = fs.readFileSync(path.resolve(root, "client/src/components/agenda-pro/AgendaForm.jsx"), "utf-8");
    const valSrc = fs.readFileSync(path.resolve(root, "client/src/components/agenda-pro/validations.js"), "utf-8");
    const historiaSrc = fs.readFileSync(path.resolve(root, "client/src/pages/NuestraHistoria.tsx"), "utf-8");
    const promptsSrc = fs.readFileSync(path.resolve(root, "server/_core/jania/prompts.ts"), "utf-8");
    const dmSrc = fs.readFileSync(path.resolve(root, "server/_core/jania/handlers/dmHandler.ts"), "utf-8");
    const conocSrc = fs.readFileSync(path.resolve(root, "server/_core/jania/prompts/conocimiento_vecy.md"), "utf-8");

    expect(navbarSrc).toContain("{ label: 'AGENDA', href: '/agenda' }");
    expect(servicesSrc).toContain("Agendar Cita Oficial");
    expect(servicesSrc).toContain("AGENDAR CITA EN LÍNEA");
    expect(formSrc).toContain("VECY_AGENDA_SERVICES");
    expect(formSrc).toContain("resolveAgendaServiceFromQuery");
    expect(valSrc).toContain("isPropertyVisit");
    expect(historiaSrc).toContain("https://vecygroup.com/agenda");
    expect(promptsSrc).toContain("https://vecygroup.com/agenda");
    expect(dmSrc).toContain("https://vecygroup.com/agenda");
    expect(conocSrc).toContain("https://vecygroup.com/agenda");

    const legacyVercelPath = path.resolve(root, "../vecy-agenda-pro/vercel.json");
    expect(fs.existsSync(legacyVercelPath)).toBe(true);
    const legacyVercel = JSON.parse(fs.readFileSync(legacyVercelPath, "utf-8"));
    expect(legacyVercel.redirects?.[0]?.destination).toBe("https://vecygroup.com/agenda");
    expect(legacyVercel.redirects?.[0]?.statusCode).toBe(301);

    expect(VECY_VERSION).toMatch(/^v34\.(?:49|[5-9]\d)$/);
  });
});
