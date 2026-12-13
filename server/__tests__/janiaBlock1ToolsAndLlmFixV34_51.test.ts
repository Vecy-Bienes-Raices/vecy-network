import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  normalizeCatalogPropertyType,
  normalizeCatalogTransactionType,
  getCompatibleTransactionTypesForCatalog,
  buildCanonicalPropertyUrl,
  normalizeVecyPublicUrls,
  persistDmAppointmentToAgendaAndCrm,
  isListingWithinFreshnessWindow,
  isPropertyEligibleForPublicCatalog,
  isRequirementEligibleForPublicCatalog,
} from "../_core/jania/catalogAndAgendaHelpers";
import {
  classifyLlmReasoningComplexity,
  isModelMarkedUnavailable,
  markModelUnavailable,
  clearUnavailableModelsCache,
  buildModelExecutionOrder,
  HIGH_REASONING_MODELS,
  MECHANICAL_MODELS,
} from "../_core/llm";
import { humanizeWhatsAppDmText } from "../_core/jania/handlers/dmHandler";
import { sanitizeWebChatResponse } from "../routers/janIA";

describe("JanIA Bloque 1 (v34.51) — Catálogo Real, Agenda Pro en DM, Cascada LLM y URLs vecygroup.com ($0 COP)", () => {
  beforeEach(() => {
    clearUnavailableModelsCache();
  });

  it("1. Mapea español/inglés de inmuebles y negocios al enum exacto de PostgreSQL", () => {
    expect(normalizeCatalogPropertyType("Apartamento")).toBe("apartment");
    expect(normalizeCatalogPropertyType("apto dúplex")).toBe("apartment");
    expect(normalizeCatalogPropertyType("Penthouse")).toBe("apartment");
    expect(normalizeCatalogPropertyType("Casa campestre")).toBe("house");
    expect(normalizeCatalogPropertyType("Local comercial")).toBe("commercial");
    expect(normalizeCatalogPropertyType("Bodega")).toBe("warehouse");
    expect(normalizeCatalogPropertyType("Lote")).toBe("land");
    expect(normalizeCatalogPropertyType("Finca")).toBe("farm");
    expect(normalizeCatalogPropertyType("Oficina")).toBe("office");
    expect(normalizeCatalogPropertyType("Consultorio")).toBe("consultorio");
    expect(normalizeCatalogPropertyType("Cabaña")).toBe("cabin");
    expect(normalizeCatalogPropertyType("")).toBeNull();

    expect(normalizeCatalogTransactionType("comprar")).toBe("venta");
    expect(normalizeCatalogTransactionType("Venta")).toBe("venta");
    expect(normalizeCatalogTransactionType("alquiler")).toBe("arriendo");
    expect(normalizeCatalogTransactionType("Venta o Arriendo")).toBe("venta_o_arriendo");
    expect(normalizeCatalogTransactionType("Arriendo con opción de compra")).toBe(
      "arriendo_con_opcion_de_compra",
    );

    expect(getCompatibleTransactionTypesForCatalog("venta")).toEqual([
      "venta",
      "venta_o_arriendo",
      "venta_permuta",
      "arriendo_con_opcion_de_compra",
    ]);
    expect(getCompatibleTransactionTypesForCatalog("arriendo")).toEqual([
      "arriendo",
      "venta_o_arriendo",
      "arriendo_temporal",
    ]);
    expect(buildCanonicalPropertyUrl(456)).toBe("https://vecygroup.com/property/456");
  });

  it("2. Verifica que consultar_catalogo_inmuebles_vecy usa cast ::text sobre enums y fallback ampliado", () => {
    const dmSrc = fs.readFileSync(
      path.resolve("server/_core/jania/handlers/dmHandler.ts"),
      "utf-8",
    );
    expect(dmSrc).toContain("properties.propertyType}::text");
    expect(dmSrc).toContain("properties.transactionType}::text IN");
    expect(dmSrc).toContain("properties.addressNeighborhood");
    expect(dmSrc).toContain("buildCanonicalPropertyUrl(p.id)");
    expect(dmSrc).toContain("esBusquedaAmpliada");
  });

  it("3. persistDmAppointmentToAgendaAndCrm inserta cita real en solicitudes y registra lead en CRM", async () => {
    const insertedValues: any[] = [];
    const fakeDb: any = {
      select: (fields?: any) => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              if (fields && "agentId" in fields) {
                return [{ id: 101, agentId: 7, agencyId: 2, zone: "Cedritos", city: "Bogotá", transactionType: "venta" }];
              }
              return [{ id: 1, defaultAgencyId: null }];
            },
          }),
          then: (resolve: any) => resolve([{ maxId: 1200 }]),
        }),
      }),
      insert: () => ({
        values: async (val: any) => {
          insertedValues.push(val);
          return [val];
        },
      }),
    };

    const captureLeadMock = vi.fn(async () => ({ lead: { id: 88, email: "ana@test.com" } as any, created: true }));

    const result = await persistDmAppointmentToAgendaAndCrm({
      userId: "573001234567@s.whatsapp.net",
      userName: "Ana Pérez",
      tituloVisita: "Visita Apartamento Cedritos",
      fechaHoraTexto: "2026-12-08 10:30 AM",
      ubicacion: "Cedritos, Bogotá",
      codigoInmueble: "#P101",
      correoCliente: "ana@test.com",
      dbOverride: fakeDb,
      captureLeadFn: captureLeadMock,
    });

    expect(result.persisted).toBe(true);
    expect(result.solicitudId).toBe(1201);
    expect(result.appointmentCode).toBe("VIS-1201");
    expect(result.leadId).toBe(88);
    expect(result.agendaUrl).toContain("https://vecygroup.com/agenda");
    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0].solicitanteCelular).toBe("573001234567");
    expect(insertedValues[0].solicitudId).toBe(1201);
    expect(insertedValues[0].estado).toBe("pendiente_confirmacion");
    expect(captureLeadMock).toHaveBeenCalledTimes(1);
  });

  it("4. llm.ts mantiene modelos intactos, cachea modelos 404, promueve tool_action_intent y no destruye payload.tools", () => {
    expect(HIGH_REASONING_MODELS[0]).toBe("gemini-3.8-flash");
    expect(MECHANICAL_MODELS[0]).toBe("gemini-3.5-flash-lite");

    markModelUnavailable("gemini-modelo-inexistente-404");
    expect(isModelMarkedUnavailable("gemini-modelo-inexistente-404")).toBe(true);
    const ordered = buildModelExecutionOrder(["gemini-modelo-inexistente-404", "gemini-flash-latest"]);
    expect(ordered).toEqual(["gemini-flash-latest"]);

    const greeting = classifyLlmReasoningComplexity("Hola buenos días, muchas gracias", { hasTools: true });
    expect(greeting.highReasoning).toBe(false);

    const catalogIntent = classifyLlmReasoningComplexity("¿Qué apartamentos tienes en Cedritos?", { hasTools: true });
    expect(catalogIntent.highReasoning).toBe(true);
    expect(catalogIntent.reason).toBe("tool_action_intent");

    const llmSrc = fs.readFileSync(path.resolve("server/_core/llm.ts"), "utf-8");
    expect(llmSrc).toContain("const modelPayload: any = { ...payload }");
    expect(llmSrc).toContain("const rescuePayload: any = { ...payload }");
    expect(llmSrc).toContain("delete rescuePayload.tools");
    expect(llmSrc).not.toContain("delete payload.tools");
  });

  it("5. Normaliza URLs públicas hacia https://vecygroup.com en DM y Web sin tocar enlaces externos", () => {
    const sample =
      "Mira nuestro portal https://vecy-bienes-raices.vercel.app/properties, tu consola https://vecy-network.vercel.app/jania, " +
      "agenda en https://vecy-agenda-pro.vercel.app/ y grupo https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6";
    const normalized = normalizeVecyPublicUrls(sample);

    expect(normalized).toContain("https://vecygroup.com/properties");
    expect(normalized).toContain("https://vecygroup.com/jania");
    expect(normalized).toContain("https://vecygroup.com/agenda");
    expect(normalized).toContain("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");
    expect(normalized).not.toContain("vercel.app");

    expect(humanizeWhatsAppDmText("Visita https://vecy-bienes-raices.vercel.app/jania")).toBe(
      "Visita https://vecygroup.com/jania",
    );
    expect(sanitizeWebChatResponse("Agenda en https://vecy-bienes-raices.vercel.app/agenda")).toBe(
      "Agenda en https://vecygroup.com/agenda",
    );
  });

  it("6. Aplica vigencia estricta de 15 días con actualizaciones y privacidad en Ofertas y Demandas", () => {
    const now = Date.UTC(2026, 11, 2, 12, 0, 0);
    const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000);

    expect(
      isListingWithinFreshnessWindow({ createdAt: daysAgo(20), isWebPortalInventory: false, nowMs: now }),
    ).toBe(false);
    expect(
      isListingWithinFreshnessWindow({
        createdAt: daysAgo(25),
        fechaUltimaPublicacion: daysAgo(3),
        isWebPortalInventory: false,
        nowMs: now,
      }),
    ).toBe(true);

    // Oferta de grupo de hace 20 días sin republicar -> excluida
    expect(
      isPropertyEligibleForPublicCatalog(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "whatsapp_group",
          createdAt: daysAgo(20),
        },
        now,
      ),
    ).toBe(false);

    // Oferta de grupo de hace 25 días republicada hace 3 días -> incluida
    expect(
      isPropertyEligibleForPublicCatalog(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "whatsapp_group",
          createdAt: daysAgo(25),
          fechaUltimaPublicacion: daysAgo(3),
        },
        now,
      ),
    ).toBe(true);

    // Inmueble del portal web vigente aunque lleve 40 días, salvo si es privado/agent_only o republishToVecyStore=false
    expect(
      isPropertyEligibleForPublicCatalog(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "public_and_agent",
          origenTipo: "web_admin_unified",
          createdAt: daysAgo(40),
        },
        now,
      ),
    ).toBe(true);
    expect(
      isPropertyEligibleForPublicCatalog(
        {
          available: true,
          republishToVecyStore: true,
          visibilityScope: "private",
          origenTipo: "web_admin_unified",
          createdAt: daysAgo(2),
        },
        now,
      ),
    ).toBe(false);
    expect(
      isPropertyEligibleForPublicCatalog(
        {
          available: true,
          republishToVecyStore: false,
          visibilityScope: "public_and_agent",
          origenTipo: "web_admin_unified",
          createdAt: daysAgo(2),
        },
        now,
      ),
    ).toBe(false);

    // Requerimiento/Demanda: 18 días sin actualizar -> excluido; actualizado hace 2 días -> incluido; oculto -> excluido
    expect(
      isRequirementEligibleForPublicCatalog(
        { status: "active", publishToReqStore: true, createdAt: daysAgo(18) },
        now,
      ),
    ).toBe(false);
    expect(
      isRequirementEligibleForPublicCatalog(
        {
          status: "active",
          publishToReqStore: true,
          createdAt: daysAgo(18),
          fechaUltimaPublicacion: daysAgo(2),
        },
        now,
      ),
    ).toBe(true);
    expect(
      isRequirementEligibleForPublicCatalog(
        { status: "active", publishToReqStore: false, createdAt: daysAgo(1) },
        now,
      ),
    ).toBe(false);

    // Verificación estructural SQL en DM, properties.ts y janIA.ts
    const dmSrc = fs.readFileSync(path.resolve("server/_core/jania/handlers/dmHandler.ts"), "utf-8");
    const propsRouterSrc = fs.readFileSync(path.resolve("server/routers/properties.ts"), "utf-8");
    const janiaRouterSrc = fs.readFileSync(path.resolve("server/routers/janIA.ts"), "utf-8");

    expect(dmSrc).toContain("INTERVAL '15 days'");
    expect(dmSrc).toContain("properties.visibilityScope");
    expect(dmSrc).toContain("requirements.publishToReqStore");
    expect(dmSrc).toContain("totalDemandasEncontradas");
    expect(propsRouterSrc).toContain("storePublicationWithinWindowSql(properties, now)");
    expect(janiaRouterSrc).toContain("storePublicationWithinWindowSql(requirements, now)");
  });
});
