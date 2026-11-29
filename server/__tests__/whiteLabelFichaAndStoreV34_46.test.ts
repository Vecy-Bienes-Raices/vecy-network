import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildCardSummaryMetrics,
  buildCategorySpecs,
  buildFichaShareMessage,
  buildPropertyShareUrl,
  getFichaCategoryConfig,
  resolveFichaCategory,
  sanitizeTextForWhiteLabel,
} from "../../shared/propertyFichaTemplates";
import {
  isStrictNeutralFichaRoute,
  isWhiteLabelOrCleanRoute,
} from "../../shared/whitelabel";
import { injectOpenGraphMeta } from "../_core/ogMetaService";
import { VECY_VERSION } from "../../shared/const";

describe("v34.46 — Fichas Técnicas por Categoría, Marca Blanca Real 100% Cero Rastro y Tienda Wasi", () => {
  it("1. Clasifica correctamente las 8 categorías y 19 tipologías inmobiliarias", () => {
    expect(resolveFichaCategory("apartment", "Apartamento")).toBe("apartment");
    expect(resolveFichaCategory("loft", "Pent House Dúplex")).toBe("apartment");
    expect(resolveFichaCategory("house", "Casa Campestre")).toBe("house");
    expect(resolveFichaCategory("cabin", "Villa")).toBe("house");
    expect(resolveFichaCategory("warehouse", "Bodega")).toBe("warehouse");
    expect(resolveFichaCategory("land", "Lote / Terreno")).toBe("land");
    expect(resolveFichaCategory("farm", "Finca")).toBe("farm");
    expect(resolveFichaCategory("office", "Consultorio")).toBe("office");
    expect(resolveFichaCategory("commercial", "Local")).toBe("commercial");
    expect(resolveFichaCategory("building", "Hotel")).toBe("building_hotel");

    expect(getFichaCategoryConfig("land").showAdminFee).toBe(false);
    expect(getFichaCategoryConfig("warehouse").specsTitle).toContain("Industriales");
  });

  it("2. Construye especificaciones y KPIs por categoría sin mezclar campos residenciales en Lotes/Bodegas/Oficinas", () => {
    const landSpecs = buildCategorySpecs({
      propertyType: "land",
      transactionType: "venta",
      areaTotal: 1500,
      price: 900000000,
      bedrooms: 0,
      bathrooms: 0,
      zone: "Chía",
      city: "Chía",
      amenities: { usage: "Residencial / Mixto", frente: "30 m", fondo: "50 m" },
    });
    const landLabels = landSpecs.map((s) => s.label);
    expect(landLabels).toContain("Área del Terreno");
    expect(landLabels).toContain("Uso de Suelo");
    expect(landLabels).not.toContain("Habitaciones");
    expect(landLabels).not.toContain("Cocina");

    const landKpis = buildCardSummaryMetrics({
      propertyType: "land",
      transactionType: "venta",
      areaTotal: 1500,
      zone: "Chía",
      amenities: { usage: "Industrial" },
    });
    expect(landKpis.map((k) => k.label)).toEqual(["Área", "Uso Suelo", "Ciudad", "Negocio"]);

    const warehouseSpecs = buildCategorySpecs({
      propertyType: "warehouse",
      transactionType: "arriendo",
      areaTotal: 800,
      bathrooms: 3,
      garages: 6,
      amenities: { height: "11 m", power: "150 KVA", docks: "2" },
    });
    expect(warehouseSpecs.map((s) => s.label)).toEqual(
      expect.arrayContaining(["Altura Libre", "Capacidad KVA", "Muelles de Carga"]),
    );
    expect(warehouseSpecs.map((s) => s.label)).not.toContain("Habitaciones");

    const officeKpis = buildCardSummaryMetrics({
      propertyType: "office",
      areaTotal: 120,
      bedrooms: 4,
      bathrooms: 2,
      garages: 2,
    });
    expect(officeKpis.map((k) => k.label)).toEqual(["Área", "Espacios", "Baños", "Garajes"]);
  });

  it("3. Sanitiza teléfonos, correos, URLs y menciones a Vecy/JanIA/portales en modo Marca Blanca", () => {
    const dirty =
      "Hermoso apartamento en Chicó. Contacto directo +57 316 656 9719 o 3102223344, escribe a asesor@vecy.co o visita https://vecygroup.com y www.wasi.co/123 @vecybienesraices.";
    const cleanNeutral = sanitizeTextForWhiteLabel(dirty, "neutral");
    expect(cleanNeutral).not.toContain("316");
    expect(cleanNeutral).not.toContain("3102223344");
    expect(cleanNeutral).not.toContain("@vecy");
    expect(cleanNeutral.toLowerCase()).not.toContain("vecy");
    expect(cleanNeutral.toLowerCase()).not.toContain("wasi");
    expect(cleanNeutral).not.toContain("https://");
    expect(cleanNeutral).toContain("Hermoso apartamento en Chicó");

    const vecyPreserved = sanitizeTextForWhiteLabel(dirty, "vecy");
    expect(vecyPreserved).toContain("vecygroup.com");
  });

  it("4. Genera enlaces y mensajes de compartir sin rastro de agente/Vecy/studio en modo neutral", () => {
    const neutralUrl = buildPropertyShareUrl({
      origin: "https://vecygroup.com",
      propertyId: 42,
      mode: "neutral",
      agentId: 99,
      refToken: "vcy_abc123",
      studio: false,
    });
    expect(neutralUrl).toBe("https://vecygroup.com/ficha/42?mode=neutral&ref=vcy_abc123");
    expect(neutralUrl).not.toContain("agentId");
    expect(neutralUrl).not.toContain("studio");

    const brandedUrl = buildPropertyShareUrl({
      origin: "https://vecygroup.com",
      propertyId: 42,
      mode: "branded",
      agentId: 99,
      templateStyle: "netlify-glass",
    });
    expect(brandedUrl).toContain("mode=branded");
    expect(brandedUrl).toContain("agentId=99");
    expect(brandedUrl).toContain("tpl=netlify-glass");

    const msg = buildFichaShareMessage({
      property: {
        id: 42,
        name: "Apartamento San Patricio Vecy",
        propertyType: "apartment",
        transactionType: "venta",
        price: 2000000000,
        areaTotal: 243,
        bedrooms: 5,
        bathrooms: 5,
        garages: 3,
        zone: "San Patricio",
        city: "Bogotá",
        description: "Espectacular vista. Contacto +57 316 656 9719 Vecy Bienes Raíces.",
      },
      mode: "neutral",
      url: neutralUrl,
      agencyName: "Inmo Prueba",
      contactPhone: "3001112233",
    });
    const msgWithoutUrl = msg.replace(neutralUrl, "").toLowerCase();
    expect(msgWithoutUrl).not.toContain("vecy");
    expect(msg).not.toContain("316");
    expect(msg).not.toContain("Inmo Prueba");
    expect(msg).not.toContain("3001112233");
    expect(msg).toContain(neutralUrl);
  });

  it("5. Detecta rutas limpias/marca blanca para suprimir widgets flotantes globales e inyecta OpenGraph sin rastro Vecy", () => {
    expect(isWhiteLabelOrCleanRoute("/ficha/42", "?mode=neutral", "vecygroup.com")).toBe(true);
    expect(isWhiteLabelOrCleanRoute("/p/token123", "", "vecygroup.com")).toBe(true);
    expect(isWhiteLabelOrCleanRoute("/s/inmo-alfa", "", "vecygroup.com")).toBe(true);
    expect(isWhiteLabelOrCleanRoute("/property/42", "?mode=stealth", "vecygroup.com")).toBe(true);
    expect(isWhiteLabelOrCleanRoute("/", "", "inmo-alfa.vecygroup.com")).toBe(true);
    expect(isWhiteLabelOrCleanRoute("/ofertas", "", "vecygroup.com")).toBe(false);

    expect(isStrictNeutralFichaRoute("/ficha/42", "")).toBe(true);
    expect(isStrictNeutralFichaRoute("/ficha/42", "?mode=neutral")).toBe(true);
    expect(isStrictNeutralFichaRoute("/ficha/42", "?mode=branded&agentId=1")).toBe(false);
    expect(isStrictNeutralFichaRoute("/property/42", "?mode=stealth")).toBe(true);

    const baseHtml = fs.readFileSync(path.resolve(process.cwd(), "client/index.html"), "utf-8");
    const neutralHtml = injectOpenGraphMeta(baseHtml, {
      title: "Apartamento en San Patricio · $2.000.000.000 COP",
      description: "San Patricio, Bogotá · 243 m² · 5 hab · 5 baños",
      siteName: "Ficha Técnica Inmobiliaria",
      url: "https://vecygroup.com/ficha/42?mode=neutral",
      image: "",
      imageAlt: "Apartamento en San Patricio",
      themeColor: "#0f766e",
      isWhiteLabel: true,
      isNeutral: true,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "RealEstateListing",
        name: "Apartamento en San Patricio",
      },
    });
    const neutralHtmlWithoutCanonical = neutralHtml.replaceAll("https://vecygroup.com/ficha/42?mode=neutral", "");
    expect(neutralHtmlWithoutCanonical.toLowerCase()).not.toContain("vecy");
    expect(neutralHtml).not.toContain("+573166569719");
    expect(neutralHtml).not.toContain("portada-metadatos.jpeg");
    expect(neutralHtml).not.toContain("NOTICE TO AI AGENTS");
  });

  it("6. Verifica integración en frontend/backend y gobernanza v34.46 (34.46.0)", () => {
    const root = process.cwd();
    const janiaBtn = fs.readFileSync(path.resolve(root, "client/src/components/JanIAFloatingButton.tsx"), "utf-8");
    expect(janiaBtn).toContain("isWhiteLabelOrCleanRoute");

    const propDetail = fs.readFileSync(path.resolve(root, "client/src/pages/PropertyDetail.tsx"), "utf-8");
    expect(propDetail).toContain("overrideMode=\"neutral\"");
    expect(propDetail).toContain("PropertyShareSheetModal");
    expect(propDetail).toContain("buildCategorySpecs");

    const propCard = fs.readFileSync(path.resolve(root, "client/src/components/PropertyCard.tsx"), "utf-8");
    expect(propCard).toContain("PropertyShareSheetModal");
    expect(propCard).toContain("buildCardSummaryMetrics");
    expect(propCard).not.toContain("?mode=stealth&ref=");

    const microsite = fs.readFileSync(path.resolve(root, "client/src/pages/AgentMicrosite.tsx"), "utf-8");
    expect(microsite).not.toContain("+57 316 6569719");
    expect(microsite).not.toContain("Tecnología Vecy Network");
    expect(microsite).toContain("PropertyShareSheetModal");

    const affiliates = fs.readFileSync(path.resolve(root, "server/routers/affiliates.ts"), "utf-8");
    expect(affiliates).toContain("/ficha/${input.propertyId}?mode=neutral");

    const modalSrc = fs.readFileSync(path.resolve(root, "client/src/components/PropertyShareSheetModal.tsx"), "utf-8");
    expect(modalSrc).toContain("closedby");
    expect(modalSrc).toContain("showModal()");

    const fichaSrc = fs.readFileSync(path.resolve(root, "client/src/pages/UnbrandedFicha.tsx"), "utf-8");
    expect(fichaSrc).toContain("isStudioMode");
    expect(fichaSrc).toContain('fetchPriority="high"');
    expect(fichaSrc).toContain("dark-luxury");

    const mapSrc = fs.readFileSync(path.resolve(root, "client/src/components/NeighborhoodMap.tsx"), "utf-8");
    expect(mapSrc).toContain("tile.openstreetmap.org");
    expect(mapSrc).not.toContain("basemaps.cartocdn.com");

    expect(VECY_VERSION).toMatch(/^v34\.(?:4[6-9]|[5-9]\d)$/);
    const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf-8"));
    expect(pkg.version).toMatch(/^34\.(?:4[6-9]|[5-9]\d)\.\d+$/);
  });
});
