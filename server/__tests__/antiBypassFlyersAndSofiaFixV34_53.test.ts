import { describe, expect, it } from "vitest";
import fs from "fs";
import {
  extractPrivateFlyerUrls,
  filterPublicSafePropertyImages,
  isWhatsAppFlyerImageUrl,
  sanitizePropertyForPublicResponse,
  sanitizePublicPropertyDescription,
  stripExternalBrokerContactsFromText,
} from "../../shared/antiBypassSanitizer";
import { isPropertyEligibleForOpenShowcase } from "../_core/jania/catalogAndAgendaHelpers";
import { buildFlyerBreakdownText } from "../_core/jania/parsers";

describe("Blindaje Anti-Bypass Flyers, Contactos Externos y Sofía IA (v34.53 — $0 COP)", () => {
  it("1. Detecta y excluye flyers de WhatsApp (wa_ y req_wa_) en imágenes públicas", () => {
    const dirtyImages = [
      "/uploads/flyers/wa_1764712345_573112911829.jpg",
      "https://vecygroup.com/uploads/flyers/req_wa_1764712999_573100000000.jpg",
      "/uploads/properties/fachada_limpia_1.jpg",
      "https://vecygroup.com/uploads/properties/interior_2.webp",
    ];

    expect(isWhatsAppFlyerImageUrl(dirtyImages[0])).toBe(true);
    expect(isWhatsAppFlyerImageUrl(dirtyImages[1])).toBe(true);
    expect(isWhatsAppFlyerImageUrl(dirtyImages[2])).toBe(false);

    const safe = filterPublicSafePropertyImages(dirtyImages);
    expect(safe).toEqual([
      "/uploads/properties/fachada_limpia_1.jpg",
      "https://vecygroup.com/uploads/properties/interior_2.webp",
    ]);

    const privateVault = extractPrivateFlyerUrls(dirtyImages, {
      privateFlyerUrls: ["flyers/wa_previo.jpg"],
    });
    expect(privateVault).toHaveLength(3);
    expect(privateVault).toContain("flyers/wa_previo.jpg");
  });

  it("2. Limpia teléfonos, brókers e inmobiliarias externas en el caso real #7797 sin dañar especificaciones", () => {
    const raw7797 = [
      "INMO PROPIEDADES VENDO CONSULTORIO ODONTOLÓGICO Consultorio 1 Consultorio 2 2 Consultorios (Salas de Consulta) Se vende a puerta cerrada (Equipos de Odontología completos) 25 m² 1 Garaje Zona de recepción Edificio con parqueadero público Ascensor Zona de Coworking Zona de Cafetería en último piso Piso Alto Ubicado en la 9 con 103 $450 MILLONES BROKER: JUAN PABLO TOBO INMO PROPIEDADES 311 291 1829 (Se vende a puerta cerrada (Equipos de Odontología completos))",
      "",
      "📋 Ficha Técnica Extraída de Flyer / Banner:",
      "• 💰 Precio/Presupuesto: $450.000.000",
      "• 📐 Área: 25 m²",
      "• 🛏️ 2 Habitaciones",
      "• 🚿 1 Baños",
      "• 🚗 1 Parqueaderos",
      "• 📍 Sector: Cra 9 con 103",
      "• 🏙️ Ciudad: Bogotá, D.C.",
      "• 📞 Contacto Broker: 451218629",
    ].join("\n");

    const cleaned = stripExternalBrokerContactsFromText(raw7797);
    expect(cleaned).not.toMatch(/INMO\s+PROPIEDADES/i);
    expect(cleaned).not.toMatch(/JUAN\s+PABLO\s+TOBO/i);
    expect(cleaned).not.toContain("311 291 1829");
    expect(cleaned).not.toContain("451218629");
    expect(cleaned).not.toMatch(/Contacto\s+Broker/i);
    expect(cleaned).not.toMatch(/Flyer\s*\/\s*Banner/i);

    expect(cleaned).toContain("2 Consultorios");
    expect(cleaned).toContain("25 m²");
    expect(cleaned).toContain("$450.000.000");
    expect(cleaned).toContain("Cra 9 con 103");

    const fallbackDesc = sanitizePublicPropertyDescription("BROKER: JUAN PABLO 3112911829", {
      zone: "Usaquén",
      city: "Bogotá",
      areaTotal: 25,
    });
    expect(fallbackDesc).toContain("Vecy Bienes Raíces");
    expect(fallbackDesc).not.toContain("3112911829");
  });

  it("3. Blinda respuesta pública y preserva bóveda privada + rawText únicamente para /admin", () => {
    const dbRow = {
      id: 7797,
      name: "VENDO CONSULTORIO ODONTOLÓGICO 311 291 1829",
      description: "Consultorio 25 m2 en la 9 con 103. Contacto Broker: 3112911829",
      rawText: "BROKER: JUAN PABLO TOBO 311 291 1829",
      idUsuarioWhatsapp: "573112911829",
      nombreUsuarioWhatsapp: "Juan Pablo Tobo",
      enlaceOrigen: "/uploads/flyers/wa_17647_573112911829.jpg",
      images: ["/uploads/flyers/wa_17647_573112911829.jpg"],
      imagesList: [{ id: 1, imageUrl: "/uploads/flyers/wa_17647_573112911829.jpg" }],
      amenities: {
        caracteristicasInternas: ["Ascensor"],
        privateFlyerUrls: ["/uploads/flyers/wa_17647_573112911829.jpg"],
      },
    };

    const pub = sanitizePropertyForPublicResponse(dbRow, { isAdmin: false });
    expect(pub.images).toEqual([]);
    expect(pub.imagesList).toEqual([]);
    expect(pub.rawText).toBeNull();
    expect(pub.idUsuarioWhatsapp).toBeNull();
    expect(pub.nombreUsuarioWhatsapp).toBeNull();
    expect(pub.enlaceOrigen).toBeNull();
    expect((pub.amenities as any).privateFlyerUrls).toBeUndefined();
    expect(pub.description).not.toContain("3112911829");
    expect(pub.name).not.toContain("311 291 1829");
    expect((pub as any).hasPrivateFlyerVault).toBe(true);

    const admin = sanitizePropertyForPublicResponse(dbRow, { isAdmin: true });
    expect(admin.rawText).toContain("JUAN PABLO TOBO");
    expect(admin.idUsuarioWhatsapp).toBe("573112911829");
    expect((admin as any).privateFlyerUrls).toContain("/uploads/flyers/wa_17647_573112911829.jpg");
  });

  it("4. Opción A rechaza inmuebles de grupo cuya única imagen es un flyer WhatsApp", () => {
    expect(
      isPropertyEligibleForOpenShowcase({
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
        origenTipo: "whatsapp_group",
        createdAt: new Date(),
        images: ["/uploads/flyers/wa_17647_573112911829.jpg"],
      }),
    ).toBe(false);

    expect(
      isPropertyEligibleForOpenShowcase({
        available: true,
        republishToVecyStore: true,
        visibilityScope: "public_and_agent",
        origenTipo: "whatsapp_group",
        createdAt: new Date(),
        images: ["/uploads/properties/foto_fachada.jpg"],
      }),
    ).toBe(true);
  });

  it("5. Verifica supresión de Sofía IA en portal oficial, portada neutra y blindaje en parsers/API/OG", () => {
    const propDetailSrc = fs.readFileSync("client/src/pages/PropertyDetail.tsx", "utf-8");
    const widgetSrc = fs.readFileSync("client/src/components/AgentProToolsWidget.tsx", "utf-8");
    const gallerySrc = fs.readFileSync("client/src/components/PropertyGallery.tsx", "utf-8");
    const cardSrc = fs.readFileSync("client/src/components/PropertyCard.tsx", "utf-8");
    const propsRouterSrc = fs.readFileSync("server/routers/properties.ts", "utf-8");
    const ogSrc = fs.readFileSync("server/_core/ogMetaService.ts", "utf-8");
    const handlerSrc = fs.readFileSync("server/_core/jania/handlers/propertiesHandler.ts", "utf-8");

    expect(propDetailSrc).toContain("hideFloatingAiWidget={true}");
    expect(propDetailSrc).not.toContain("property.rawText");
    expect(widgetSrc).toContain("hideFloatingAiWidget");
    expect(gallerySrc).toContain("Galería Privada VECY");
    expect(cardSrc).toContain("Fotos Bajo Solicitud");
    expect(propsRouterSrc).toContain("sanitizePropertyForPublicResponse");
    expect(ogSrc).toContain("stripExternalBrokerContactsFromText");
    expect(ogSrc).toContain("filterPublicSafePropertyImages");
    expect(handlerSrc).toContain("privateFlyerUrls");

    const flyerText = buildFlyerBreakdownText({
      price: 450000000,
      area: 25,
      zone: "Cra 9 con 103",
      city: "Bogotá, D.C.",
      contactPhone: "3112911829",
    });
    expect(flyerText).not.toContain("3112911829");
    expect(flyerText).not.toContain("Contacto Broker");
  });
});
