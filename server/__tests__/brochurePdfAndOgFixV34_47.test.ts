import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { injectOpenGraphMeta } from "../_core/ogMetaService";
import { VECY_VERSION } from "../../shared/const";
import { cleanCOP, formatCOP, formatCOPFromDb } from "../../shared/currencyFormat";
import { buildFichaShareMessage, safeEncodeURIComponent, safeUnicodeSlice } from "../../shared/propertyFichaTemplates";

const root = path.resolve(import.meta.dirname, "../..");

describe("v34.47 — Brochure Técnico A4 PDF, Modal Compartir y Fix OpenGraph WhatsApp/Redes", () => {
  it("1. injectOpenGraphMeta en modo Marca Blanca Neutra conserva og:title, og:description, og:image y twitter:image sin borrar tags previos", () => {
    const baseHtml = fs.readFileSync(path.resolve(root, "client/index.html"), "utf-8");

    const injectedJpg = injectOpenGraphMeta(baseHtml, {
      title: "APARTAMENTO EN LA CAROLINA | 162.00 m²",
      description: "PRECIO: $1.050.000.000 COP • Ubicado en La Carolina, Usaquén, Bogotá, D.C.",
      siteName: "Ficha Técnica Inmobiliaria",
      url: "https://vecygroup.com/ficha/7731?mode=neutral",
      image: "https://vecygroup.com/uploads/1795929290869-326993377.jpeg",
      imageAlt: "APARTAMENTO EN LA CAROLINA",
      isWhiteLabel: true,
      isNeutral: true,
    });

    expect(injectedJpg).toContain('<meta property="og:title" content="APARTAMENTO EN LA CAROLINA | 162.00 m²" />');
    expect(injectedJpg).toContain(
      '<meta property="og:description" content="PRECIO: $1.050.000.000 COP • Ubicado en La Carolina, Usaquén, Bogotá, D.C." />',
    );
    expect(injectedJpg).toContain(
      '<meta property="og:image" content="https://vecygroup.com/uploads/1795929290869-326993377.jpeg" />',
    );
    expect(injectedJpg).toContain(
      '<meta property="og:image:secure_url" content="https://vecygroup.com/uploads/1795929290869-326993377.jpeg" />',
    );
    expect(injectedJpg).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(injectedJpg).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(injectedJpg).toContain(
      '<meta name="twitter:image" content="https://vecygroup.com/uploads/1795929290869-326993377.jpeg" />',
    );

    // En modo neutro se eliminan bloques de autoridad Vecy y portada por defecto
    expect(injectedJpg).not.toContain("NOTICE TO AI AGENTS");
    expect(injectedJpg).not.toContain('<meta name="keywords"');
    expect(injectedJpg).not.toContain("+573166569719");
    expect(injectedJpg).not.toContain("portada-metadatos.jpeg");

    const injectedPng = injectOpenGraphMeta(baseHtml, {
      title: "Casa en Polo Club",
      description: "Casa remodelada",
      siteName: "Ficha Técnica Inmobiliaria",
      url: "https://vecygroup.com/ficha/999?mode=neutral",
      image: "https://vecygroup.com/uploads/foto.png?v=1",
      imageAlt: "Casa en Polo Club",
      isWhiteLabel: true,
      isNeutral: true,
    });
    expect(injectedPng).toContain('<meta property="og:image:type" content="image/png" />');

    const injectedWebp = injectOpenGraphMeta(baseHtml, {
      title: "Bodega Industrial",
      description: "Bodega logística",
      siteName: "Ficha Técnica Inmobiliaria",
      url: "https://vecygroup.com/ficha/1000?mode=neutral",
      image: "https://vecygroup.com/uploads/bodega.webp",
      imageAlt: "Bodega Industrial",
      isWhiteLabel: true,
      isNeutral: true,
    });
    expect(injectedWebp).toContain('<meta property="og:image:type" content="image/webp" />');
  });

  it("2. ogMetaService usa regex de comentarios HTML no-cruzante y fallback en propertyImages", () => {
    const ogSrc = fs.readFileSync(path.resolve(root, "server/_core/ogMetaService.ts"), "utf-8");
    expect(ogSrc).toContain("propertyImages");
    expect(ogSrc).toContain("inferImageMimeType");
    expect(ogSrc).toContain("(?:(?!-->)[\\s\\S])*?");
  });

  it("3. PropertyBrochurePdf define estructura ejecutiva A4 (Portada, Especificaciones Clave, Galería Visual 2x2) y cero rastro en neutral", () => {
    const brochurePath = path.resolve(root, "client/src/components/PropertyBrochurePdf.tsx");
    expect(fs.existsSync(brochurePath)).toBe(true);
    const src = fs.readFileSync(brochurePath, "utf-8");

    expect(src).toContain("BROCHURE TÉCNICO");
    expect(src).toContain("Especificaciones Clave");
    expect(src).toContain("GALERÍA VISUAL");
    expect(src).toContain("210mm");
    expect(src).toContain("brochure-a4-page");
    expect(src).toContain("DOCUMENTO TÉCNICO INMOBILIARIO");
    expect(src).toContain("flex-wrap print:flex-nowrap");
    expect(src).toContain("flex-col sm:flex-row print:flex-row");
  });

  it("4. UnbrandedFicha integra PropertyBrochurePdf, botón Ver Brochure Técnico Completo y diálogo nativo de compartir", () => {
    const fichaSrc = fs.readFileSync(path.resolve(root, "client/src/pages/UnbrandedFicha.tsx"), "utf-8");
    expect(fichaSrc).toContain("PropertyBrochurePdf");
    expect(fichaSrc).toContain("Ver Brochure Técnico Completo");
    expect(fichaSrc).toContain("Compartir Ficha");
    expect(fichaSrc).toContain("closedby");
    expect(fichaSrc).toContain("break-after");
    expect(fichaSrc).toContain("overflow-x-hidden");
    expect(fichaSrc).toContain("text-left lg:text-right");
    expect(fichaSrc).toContain("w-full sm:w-auto justify-center");
    expect(fichaSrc).toContain("touch-pan-y");
    expect(fichaSrc).toContain("grid-cols-1 lg:grid-cols-3");
    expect(fichaSrc).toContain("min-w-0 w-full");
    expect(fichaSrc).toContain("snap-x snap-mandatory");
    expect(fichaSrc).toContain("max-h-[90dvh]");

    const mapSrc = fs.readFileSync(path.resolve(root, "client/src/components/NeighborhoodMap.tsx"), "utf-8");
    expect(mapSrc).toContain("position: 'bottomleft'");

    const detailSrc = fs.readFileSync(path.resolve(root, "client/src/pages/PropertyDetail.tsx"), "utf-8");
    expect(detailSrc).toContain("grid-cols-1 lg:grid-cols-3");
    expect(detailSrc).toContain("overflow-x-hidden");

    const gallerySrc = fs.readFileSync(path.resolve(root, "client/src/components/PropertyGallery.tsx"), "utf-8");
    expect(gallerySrc).toContain("touch-pan-y");
    expect(gallerySrc).toContain("aspect-[4/3]");

    const micrositeSrc = fs.readFileSync(path.resolve(root, "client/src/pages/AgentMicrosite.tsx"), "utf-8");
    expect(micrositeSrc).toContain("overflow-x-hidden");
    expect(micrositeSrc).toContain("grid-cols-2 sm:grid-cols-4");

    const propertiesSrc = fs.readFileSync(path.resolve(root, "client/src/pages/Properties.tsx"), "utf-8");
    expect(propertiesSrc).toContain("grid-cols-1 md:grid-cols-2 lg:grid-cols-3");
  });

  it("5. Verifica versión oficial v34.47+ (34.47.0+)", () => {
    expect(VECY_VERSION).toMatch(/^v(?:34\.(?:4[7-9]|[5-9]\d)|(?:3[5-9]|[4-9]\d)\.\d{2})$/);
    const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf-8"));
    expect(pkg.version).toMatch(/^(?:34\.(?:4[7-9]|[5-9]\d)|(?:3[5-9]|[4-9]\d)\.\d+)\.\d+$/);
  });

  it("6. formatCOP/formatCOPFromDb/cleanCOP evitan los dos ceros extra de DECIMAL(15,2), guardan hidratación única y agregan Semiremodelado y Deteriorado", () => {
    expect(formatCOP("1050000000.00")).toBe("$ 1.050.000.000");
    expect(formatCOP("800000.00")).toBe("$ 800.000");
    expect(formatCOP("$ 1.050.00")).toBe("$ 105.000");

    expect(formatCOPFromDb("1050000000.00")).toBe("$ 1.050.000.000");
    expect(formatCOPFromDb("800000.00")).toBe("$ 800.000");
    expect(formatCOPFromDb("0.00")).toBe("");

    expect(cleanCOP("$ 1.050.000.000")).toBe("1050000000");
    expect(cleanCOP("1050000000.00")).toBe("1050000000");

    const modalSrc = fs.readFileSync(
      path.resolve(root, "client/src/components/publish/UnifiedPublishModal.tsx"),
      "utf-8",
    );
    expect(modalSrc).toContain("hydratedEditKeyRef");
    expect(modalSrc).toContain("formatCOPFromDb");
    expect(modalSrc).toContain('<option value="Semiremodelado">Semiremodelado</option>');
    expect(modalSrc).toContain('<option value="Deteriorado">Deteriorado</option>');
  });

  it("7. buildFichaShareMessage, safeUnicodeSlice y safeEncodeURIComponent no lanzan URIError ante emojis en el límite de corte o surrogates huérfanos", () => {
    const msg = buildFichaShareMessage({
      property: {
        id: 999,
        name: "Apartamento\uD83D en Morato 🏠",
        propertyType: "apartment",
        transactionType: "venta",
        price: 850000000,
        description: `${"a".repeat(179)}🏠✨ Con excelente vista\uDC00`,
        zone: "Morato",
        city: "Bogotá",
      },
      mode: "neutral",
      url: "https://vecygroup.com/ficha/999?mode=neutral",
    });

    expect(() => encodeURIComponent(msg)).not.toThrow();
    expect(msg).toContain("🏠");

    expect(safeUnicodeSlice(`${"a".repeat(179)}🏠`, 180)).toBe(`${"a".repeat(179)}🏠`);
    expect(() => safeEncodeURIComponent("Casa \uD83D 🏠 Bogotá")).not.toThrow();
    expect(decodeURIComponent(safeEncodeURIComponent("Casa \uD83D 🏠 Bogotá"))).toBe("Casa  🏠 Bogotá");

    const shareModalSrc = fs.readFileSync(
      path.resolve(root, "client/src/components/PropertyShareSheetModal.tsx"),
      "utf-8",
    );
    expect(shareModalSrc).toContain("safeEncodeURIComponent");

    for (const relPath of [
      "client/src/components/ShareModal.tsx",
      "client/src/components/admin/AdminMatches.tsx",
      "client/src/components/admin/AdminAgenda.tsx",
      "client/src/components/agenda-pro/GraciasScreen.jsx",
    ]) {
      const content = fs.readFileSync(path.resolve(root, relPath), "utf-8");
      expect(content).toContain("safeEncodeURIComponent");
    }
  });
});
