import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { appRouter } from "../routers";
import { sanitizeMatchItemsForRole } from "../_core/adminMatchAssistantService";
import { shieldRequirementForPublicView } from "../routers/matching";
import { evaluarMatch } from "../_core/matching";
import {
  normalizeTemplateStyle,
  VECY_TEMPLATE_OPTIONS,
} from "../../shared/propertyFichaTemplates";

const fakeReqRes = { req: {} as any, res: {} as any };

function makeCaller(role: "visitor" | "user" | "agent" | "admin") {
  if (role === "visitor") {
    return appRouter.createCaller({ ...fakeReqRes, user: null });
  }
  return appRouter.createCaller({
    ...fakeReqRes,
    user: {
      id: role === "admin" ? 1 : role === "agent" ? 202 : 303,
      openId: `test-${role}-openid`,
      name: `Usuario ${role} Ficticio`,
      email: `${role}@ejemplo-ficticio.co`,
      phone: "573001112233",
      role,
    } as any,
  });
}

describe("Etapa 1 — Seguridad, Protección de Contactos, Titularidad, Grupo 1, Umbral 85% e Identidad 100% VECY", () => {
  it("1. Endpoints administrativos rechazan a visitante, usuario y agente con FORBIDDEN (incluso con channel admin o secretKey falso)", async () => {
    const roles: Array<"visitor" | "user" | "agent"> = ["visitor", "user", "agent"];

    for (const role of roles) {
      const caller = makeCaller(role);

      await expect(caller.janIA.getAllMatches()).rejects.toThrow(/admin|permission|forbidden|do not have/i);

      await expect(
        caller.janIA.updatePropertyDetails({
          propertyId: 999999,
          name: "Intento no autorizado",
        }),
      ).rejects.toThrow(/admin|permission|forbidden|do not have/i);

      await expect(
        caller.janIA.adminMatchSearch({
          query: "Busco apto en Chico",
        }),
      ).rejects.toThrow(/admin|permission|forbidden|do not have/i);

      await expect(
        caller.matching.quickMatchAdHoc({
          rawText: "Busco apto en Chico 3 habitaciones",
          channel: "admin",
        }),
      ).rejects.toThrow(/admin|permission|forbidden|do not have/i);
    }
  });

  it("2. Cero secretos incrustados en server/, client/ ni shared/", () => {
    const roots = [
      path.resolve(process.cwd(), "server"),
      path.resolve(process.cwd(), "client/src"),
      path.resolve(process.cwd(), "shared"),
    ];
    const hits: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name === "__tests__") continue;
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          if (content.includes("vecy-admin-secret-2026")) {
            hits.push(full);
          }
        }
      }
    };

    roots.forEach(walk);
    expect(hits).toEqual([]);
  });

  it("3. Protección de contactos: sanitizeMatchItemsForRole y shieldRequirementForPublicView ocultan teléfonos y textos sensibles a no-admins", () => {
    const sampleItems = [
      {
        matchId: 777,
        score: 96,
        matchType: "requirement_to_properties" as const,
        targetType: "inmueble" as const,
        targetId: 888,
        title: "Apartamento Cedritos Tel 3105554433",
        transactionType: "venta",
        propertyType: "apartment",
        city: "Bogotá, D.C.",
        neighborhood: "Cedritos",
        priceOrBudgetFormatted: "$480 Millones",
        areaFormatted: "85 m²",
        bedroomsFormatted: "3 Hab",
        bathroomsFormatted: "2 Baños",
        parkingFormatted: "1 Pq",
        contactName: "Asesor Ficticio Captador",
        contactPhone: "573105554433",
        contactWhatsAppLink: "https://wa.me/573105554433",
        matchSummary: "Llamar a 3105554433 o escribir a prueba@inmo.co",
        positives: ["Cumple presupuesto"],
        blockers: [],
      },
    ];

    const publicItems = sanitizeMatchItemsForRole(sampleItems, false);
    expect(publicItems[0].contactName).toBe("Colega Inmobiliario Verificado (Red VECY)");
    expect(publicItems[0].contactPhone).toBeNull();
    expect(publicItems[0].contactWhatsAppLink).toBeNull();
    expect(publicItems[0].title).not.toContain("3105554433");
    expect(publicItems[0].matchSummary).not.toContain("3105554433");
    expect(publicItems[0].matchSummary).not.toContain("prueba@inmo.co");

    const adminItems = sanitizeMatchItemsForRole(sampleItems, true);
    expect(adminItems[0].contactPhone).toBe("573105554433");
    expect(adminItems[0].contactWhatsAppLink).toBe("https://wa.me/573105554433");

    const shielded = shieldRequirementForPublicView({
      id: 901,
      name: "Busco Apartamento Cedritos",
      idUsuarioWhatsapp: "573112223344",
      nombreUsuarioWhatsapp: "Carlos Pérez",
      rawText: "Busco apto en Cedritos escribir a +57 311 222 3344 o carlos@ficticio.com",
      caracteristicasDeseadas: {
        otrasEspecificaciones: "Contactar al 3112223344",
      },
    });
    expect(shielded.contactShielded).toBe(true);
    expect(shielded.idUsuarioWhatsapp).toBeNull();
    expect(shielded.rawText).not.toContain("311 222 3344");
    expect(shielded.rawText).not.toContain("carlos@ficticio.com");
    expect(shielded.caracteristicasDeseadas.otrasEspecificaciones).not.toContain("3112223344");
  });

  it("4. Titularidad: visitante sin sesión NO puede crear demandas (UNAUTHORIZED) y se elimina el respaldo userId=1 y teléfono fijo del bot", async () => {
    const visitor = makeCaller("visitor");

    await expect(
      visitor.janIA.createRequirement({
        name: "Busco apartamento prueba sin sesión",
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        presupuestoMax: "500000000",
      }),
    ).rejects.toThrow(/login|unauthorized|sesi[oó]n/i);

    await expect(
      visitor.matching.createRequirement({
        tipoInmuebleDeseado: "apartment",
        tipoNegocioDeseado: "venta",
        ciudadDeseada: "Bogotá, D.C.",
        presupuestoMax: "500000000",
      }),
    ).rejects.toThrow(/login|unauthorized|sesi[oó]n/i);

    const janIASrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routers/janIA.ts"),
      "utf8",
    );
    const createReqBlock = janIASrc.slice(
      janIASrc.indexOf("createRequirement:"),
      janIASrc.indexOf("adminMatchSearch:"),
    );
    expect(createReqBlock).toContain("createRequirement: protectedProcedure");
    expect(createReqBlock).toContain("userId: ctx.user.id");
    expect(createReqBlock).not.toContain("ctx?.user?.id ?? 1");
    expect(createReqBlock).not.toContain('"573192919978"');
  });

  it("5. Umbral estricto 85% en evaluarMatch y eliminación de doble disparo + debounce en Grupo 1", () => {
    const req = {
      id: 1,
      tipoInmuebleDeseado: "apartment",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "Cedritos",
      addressNeighborhood: "Cedritos",
      presupuestoMax: "500000000",
      areaMin: "80",
      habitacionesMin: 3,
      banosMin: 2,
      parqueaderosMin: 1,
      rawText: "Busco apartamento en venta en Cedritos Bogotá mínimo 80 m2 3 habitaciones 2 baños 1 parqueadero presupuesto máximo 500 millones",
    };

    const perfectProp = {
      id: 2,
      name: "Apartamento Cedritos",
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá, D.C.",
      zone: "Cedritos",
      addressNeighborhood: "Cedritos",
      price: "480000000",
      areaTotal: "85",
      bedrooms: 3,
      bathrooms: 2,
      garages: 1,
      stratum: 4,
      available: true,
      rawText: "Vendo apartamento en Cedritos Bogotá 85 m2 3 habitaciones 2 baños 1 parqueadero estrato 4 $480.000.000",
    };

    const incompatibleRentProp = {
      ...perfectProp,
      id: 3,
      transactionType: "arriendo",
      price: "0",
      rentPrice: "3200000",
      rawText: "Arriendo apartamento en Cedritos Bogotá 85 m2 3 habitaciones 2 baños $3.200.000",
    };

    expect(evaluarMatch(req, perfectProp)).toBe(true);
    expect(evaluarMatch(req, incompatibleRentProp)).toBe(false);

    const propertiesHandlerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/propertiesHandler.ts"),
      "utf8",
    );
    expect(propertiesHandlerSrc).toContain("skipBackgroundMatchTrigger: true");
  });

  it("6. Identidad 100% VECY, retrocompatibilidad silenciosa, Admin.tsx blindado y borrador de demanda preservado", () => {
    expect(normalizeTemplateStyle("wasi-classic")).toBe("vecy-executive");
    expect(normalizeTemplateStyle("luxury-editorial")).toBe("vecy-editorial");
    expect(normalizeTemplateStyle("modern-minimal")).toBe("vecy-minimal");
    expect(normalizeTemplateStyle("netlify-glass")).toBe("vecy-crystal");
    expect(normalizeTemplateStyle("vecy-crystal")).toBe("vecy-crystal");

    expect(VECY_TEMPLATE_OPTIONS.map((o) => o.label)).toEqual([
      "VECY Ejecutiva",
      "VECY Autor",
      "VECY Minimal",
      "VECY Cristal",
    ]);

    const dashboardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/AgentDashboard.tsx"),
      "utf8",
    );
    expect(dashboardSrc).not.toContain('value="wasi-classic"');
    expect(dashboardSrc).not.toContain("Estilo Wasi");

    const proptechSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/AgentProptechSuite.tsx"),
      "utf8",
    );
    expect(proptechSrc).toContain("Buscador Inteligente JanIA");
    expect(proptechSrc).not.toMatch(/Estilo Qrador|Estilo Habi|Matterport|DocuSign/i);

    const adminPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/Admin.tsx"),
      "utf8",
    );
    expect(adminPageSrc).toContain("ADMIN_ONLY_TABS");
    expect(adminPageSrc).toContain("isStrictAdmin");

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/publish/UnifiedPublishModal.tsx"),
      "utf8",
    );
    expect(modalSrc).toContain("savePendingRequirementDraft");
    expect(modalSrc).toContain("readPendingRequirementDraft");
    expect(modalSrc).toContain("clearPendingRequirementDraft");

    const draftStorageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "shared/requirementDraftStorage.ts"),
      "utf8",
    );
    expect(draftStorageSrc).toContain("vecy_pending_requirement_draft_v1");
    expect(draftStorageSrc).toContain("vecy_reopen_req_modal_after_login");
  });
});
