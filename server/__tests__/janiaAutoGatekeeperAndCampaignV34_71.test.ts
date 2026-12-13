import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  clearPropertyPhotoGateCacheForTests,
  inspectPropertyPhotoForCleanGate,
} from "../_core/jania/vision";
import {
  autoApproveRegisteredDemandInCleanStore,
  autoApproveRegisteredOfferInCleanStore,
  evaluateAndCleanDemandTextForAutoGate,
  evaluateAndCleanOfferTextForAutoGate,
  isGroup1PublisherOptedOut,
  markGroup1PublisherOptOut,
  resetGroup1OptOutForTests,
  VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE,
} from "../_core/jania/autoGatekeeperService";
import {
  CHANNEL_PROMO_TEXT,
  dispatchVitrinaCampaignToOfficialChannels,
  getVitrinaCampaignPreviewAndStatus,
  GROUP1_VITRINA_ANNOUNCEMENT_TEXT,
  GROUP1_VITRINA_POLL,
  GROUP2_PROMO_TEXT,
  GROUP3_PROMO_TEXT,
  resetVitrinaCampaignForTests,
} from "../_core/jania/group1VitrinaCampaignService";
import {
  getApprovedCleanDemandByRequirementId,
  getApprovedCleanOfferByPropertyId,
  resetCleanListingPilotStateForTests,
} from "../_core/cleanListingPilotService";

const { memUsers, memProps, memReqs } = vi.hoisted(() => ({
  memUsers: [
    {
      id: 1,
      role: "admin",
      name: "Eduardo Rivera",
      email: "eduardo@vecygroup.com",
      planCode: "inmobiliaria_growth",
      subscriptionStatus: "active",
    },
    {
      id: 55,
      role: "agent",
      name: "Agente Recomendado",
      email: "agente@ficticio.co",
      planCode: "inmobiliaria_growth",
      subscriptionStatus: "active",
    },
  ] as any[],
  memProps: [] as any[],
  memReqs: [] as any[],
}));

vi.mock("../db", () => ({
  getDb: vi.fn(async () => ({
    select: () => ({
      from: (tbl: any) => {
        let name = "";
        try {
          name = getTableName(tbl);
        } catch {
          name = "";
        }
        const pickRows = () =>
          name === "users"
            ? memUsers
            : name === "properties"
              ? memProps
              : name === "requirements"
                ? memReqs
                : [];
        const q: any = {
          where: () => q,
          limit: async () => pickRows(),
          then: (cb: any) => Promise.resolve(pickRows()).then(cb),
        };
        return q;
      },
    }),
    insert: () => ({ values: async () => [] }),
    update: () => ({ set: () => ({ where: async () => [] }) }),
  })),
}));

describe("v34.71: Portero Automático JanIA (Texto + Visión de Letreros), Auto-aprobación y Campaña Grupo 1 ($0 COP)", () => {
  beforeEach(() => {
    resetCleanListingPilotStateForTests();
    clearPropertyPhotoGateCacheForTests();
    resetGroup1OptOutForTests();
    resetVitrinaCampaignForTests();
    memProps.length = 0;
    memReqs.length = 0;
  });

  it("1. Portero de Texto limpia contactos en Ofertas/Demandas y entrega aviso Airbnb/MercadoLibre", () => {
    const offerGate = evaluateAndCleanOfferTextForAutoGate({
      title: "Apartamento en Chicó Norte",
      description: "Hermoso apto remodelado, llamar al 310 555 8899 o escribir a asesor@inmoexterna.co",
      location: "Chicó Norte",
    });

    expect(offerGate.contactRemoved).toBe(true);
    expect(offerGate.cleanedDescription).not.toContain("310");
    expect(offerGate.cleanedDescription).not.toContain("inmoexterna");
    expect(offerGate.noticeForUser).toBe(VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE);

    const demandGate = evaluateAndCleanDemandTextForAutoGate({
      title: "Busco bodega en Fontibón",
      rawText: "Urgente para cliente, contactar por wa.me/573124445566",
    });
    expect(demandGate.contactRemoved).toBe(true);
    expect(demandGate.cleanedSummary).not.toContain("3124445566");
    expect(demandGate.noticeForUser).toBe(VECY_GATEKEEPER_CONTACT_REMOVED_NOTICE);
  });

  it("2. Portero Visual de Fotos detecta marcas de agua, QR y letreros en ventanas con número telefónico", async () => {
    // 1x1 PNG base64 válido
    const validImgB64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    const rejectedWindowSign = await inspectPropertyPhotoForCleanGate(validImgB64, "image/png", async () => ({
      hasWatermarkOrLogo: false,
      hasWindowSignWithPhone: true,
      hasQrOrContactOverlay: false,
      reasons: ["letrero SE VENDE en ventana con celular 3112223344"],
    }));
    expect(rejectedWindowSign.clean).toBe(false);
    expect(rejectedWindowSign.status).toBe("contaminated");
    expect(rejectedWindowSign.hasWindowSignWithPhone).toBe(true);
    expect(rejectedWindowSign.userMessage.toLowerCase()).toContain("ventana");

    // Limpiar caché para probar foto distinta con analizador distinto sobre el mismo buffer de prueba
    clearPropertyPhotoGateCacheForTests();
    const rejectedWatermark = await inspectPropertyPhotoForCleanGate(validImgB64, "image/png", async () => ({
      hasWatermarkOrLogo: true,
      hasWindowSignWithPhone: false,
      hasQrOrContactOverlay: false,
      reasons: ["logo de portal externo en esquina"],
    }));
    expect(rejectedWatermark.clean).toBe(false);
    expect(rejectedWatermark.hasWatermarkOrLogo).toBe(true);

    clearPropertyPhotoGateCacheForTests();
    const cleanPhoto = await inspectPropertyPhotoForCleanGate(validImgB64, "image/png", async () => ({
      hasWatermarkOrLogo: false,
      hasWindowSignWithPhone: false,
      hasQrOrContactOverlay: false,
      reasons: [],
    }));
    expect(cleanPhoto.clean).toBe(true);
    expect(cleanPhoto.status).toBe("clean");
  });

  it("3. Auto-aprobación automática: usuarios registrados (Oferta+Demanda) y Grupo 1 oficial vs bloqueo grupos externos/opt-out", async () => {
    memProps.push({
      id: 9501,
      agentId: 55,
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
      origenTipo: "web_admin_unified",
      createdAt: new Date(),
    });
    const offerRes = await autoApproveRegisteredOfferInCleanStore({
      propertyId: 9501,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Cedritos",
      title: "Apartamento en Cedritos",
      description: "Amplio apartamento en Cedritos de 95 m2. Contacto 3101112233",
      price: "480000000",
      agentId: 55,
      agentName: "Agente Recomendado",
      originChannel: "web",
      inventoryOrigin: "aliado",
    });
    expect(offerRes.autoApproved).toBe(true);
    const approvedOffer = getApprovedCleanOfferByPropertyId(9501);
    expect(approvedOffer?.description).not.toContain("3101112233");

    memReqs.push({
      id: 9601,
      userId: 55,
      status: "active",
      publishToReqStore: true,
      origenTipo: "web_portal_user",
      createdAt: new Date(),
    });
    const demandRes = await autoApproveRegisteredDemandInCleanStore({
      requirementId: 9601,
      transactionType: "venta",
      propertyType: "house",
      city: "Medellín",
      generalZone: "El Poblado",
      budgetMax: "1200000000",
      summary: "Busco casa en El Poblado para inversionista. Llamar 3209998877",
      userId: 55,
      requesterName: "Agente Recomendado",
      origenTipo: "web_portal_user",
    });
    expect(demandRes.autoApproved).toBe(true);
    const approvedDemand = getApprovedCleanDemandByRequirementId(9601);
    expect(approvedDemand?.summary).not.toContain("3209998877");

    // Grupo 1 oficial auto-aprueba oferta limpia
    memProps.push({
      id: 9502,
      agentId: null,
      available: true,
      republishToVecyStore: true,
      visibilityScope: "public_and_agent",
      origenTipo: "grupo_whatsapp",
      origenId: "120363260108880069@g.us",
      createdAt: new Date(),
    });
    const g1Offer = await autoApproveRegisteredOfferInCleanStore({
      propertyId: 9502,
      propertyType: "house",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Colina Campestre",
      title: "Casa en Colina Campestre",
      description: "Casa de 180 m2 en Colina Campestre $920M",
      price: "920000000",
      groupJid: "120363260108880069@g.us",
      publisherJid: "573001234567@s.whatsapp.net",
      originChannel: "grupo_whatsapp",
    });
    expect(g1Offer.autoApproved).toBe(true);

    // Grupo externo siempre queda bloqueado en privado
    const extOffer = await autoApproveRegisteredOfferInCleanStore({
      propertyId: 9503,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Rosales",
      title: "Apartamento en Rosales",
      price: "850000000",
      groupJid: "120363999999999999@g.us",
      publisherJid: "573009998877@s.whatsapp.net",
      originChannel: "grupo_whatsapp",
    });
    expect(extOffer.autoApproved).toBe(false);
    expect(extOffer.reason).toBe("external_group_private");

    // Opt-out voluntario en Grupo 1 (opción 4 de la encuesta) excluye al remitente
    await markGroup1PublisherOptOut("573007776655@s.whatsapp.net");
    expect(await isGroup1PublisherOptedOut("573007776655@s.whatsapp.net")).toBe(true);
    const optedOutOffer = await autoApproveRegisteredOfferInCleanStore({
      propertyId: 9504,
      propertyType: "apartment",
      transactionType: "venta",
      city: "Bogotá",
      generalZone: "Niza",
      title: "Apartamento en Niza",
      price: "550000000",
      groupJid: "120363260108880069@g.us",
      publisherJid: "573007776655@s.whatsapp.net",
      originChannel: "grupo_whatsapp",
    });
    expect(optedOutOffer.autoApproved).toBe(false);
    expect(optedOutOffer.reason).toBe("group1_publisher_opted_out");
  });

  it("4. Comunicado, encuesta de 4 opciones exactas para Grupo 1 y propaganda Grupo 2, Grupo 3 y Canal con idempotencia", async () => {
    expect(GROUP1_VITRINA_ANNOUNCEMENT_TEXT).toContain("https://vecygroup.com/planes");
    expect(GROUP1_VITRINA_ANNOUNCEMENT_TEXT).toContain("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");
    expect(GROUP1_VITRINA_POLL.options).toEqual([
      "✅ Sí, acepto — ¡vamos por más cierres!",
      "🤝 Sí, y ya mismo invito a más colegas",
      "🤔 No lo entiendo, me explican por fa.",
      "🔒 No acepto, mejor excluyanme",
    ]);
    expect(GROUP2_PROMO_TEXT).toContain("https://vecygroup.com/planes");
    expect(GROUP3_PROMO_TEXT).toContain("https://vecygroup.com/planes");
    expect(CHANNEL_PROMO_TEXT).toContain("https://vecygroup.com/planes");

    const sentLog: any[] = [];
    const dispatch1 = await dispatchVitrinaCampaignToOfficialChannels({
      customSender: async (payload) => {
        sentLog.push(payload);
        return { ok: true, detail: "mock-ok" };
      },
    });
    expect(dispatch1.skippedAlreadySent).toBe(false);
    expect(sentLog).toHaveLength(5); // 1 texto G1 + 1 encuesta G1 + G2 + G3 + Canal
    expect(sentLog[1].kind).toBe("poll");
    expect(sentLog[1].options).toHaveLength(4);

    const status = await getVitrinaCampaignPreviewAndStatus();
    expect(status.sent).toBe(true);

    // Segundo llamado sin force evita reenvío duplicado
    const dispatch2 = await dispatchVitrinaCampaignToOfficialChannels({
      customSender: async () => ({ ok: true }),
    });
    expect(dispatch2.skippedAlreadySent).toBe(true);
    expect(sentLog).toHaveLength(5);
  });
});
