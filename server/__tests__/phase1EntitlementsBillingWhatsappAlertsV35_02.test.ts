import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAN_ADDONS,
  DEFAULT_PLAN_CATALOG,
  MAX_MONTHLY_PLAN_PRICE_COP,
  checkQuotaLimit,
} from "../_core/planEntitlements";
import {
  computeWompiIntegritySignature,
  evaluateSubscriptionLifecycleAction,
  generateAddonPaymentReference,
  verifyWompiWebhookSignature,
} from "../_core/wompiBillingService";
import {
  hasMinimumRbacRole,
  resolveCanonicalRbacRole,
} from "../_core/rbac";
import {
  generateNumericOtpCode,
  hashWhatsappOtp,
  normalizePhoneToE164,
} from "../_core/whatsappLinkService";
import {
  buildSafeMatchAlertEmailHtml,
  buildSafePrivateMatchAlertMessage,
  resolveEligibleMatchAlertChannels,
} from "../_core/matchMultichannelAlertService";
import { explicarMatch } from "../_core/matching";

describe("Fase 1 (v35.02.0) — plan_entitlements, recargas, Wompi, RBAC, WhatsApp OTP, alertas multicanal y #16469", () => {
  it("1. Matriz exacta de plan_entitlements (cero cuotas -1 sin techo) y precios <= $200.000 COP", async () => {
    const byCode = Object.fromEntries(DEFAULT_PLAN_CATALOG.map((p) => [p.code, p]));
    expect(DEFAULT_PLAN_CATALOG).toHaveLength(4);
    for (const p of DEFAULT_PLAN_CATALOG) {
      expect(p.monthlyPriceCop).toBeLessThanOrEqual(MAX_MONTHLY_PLAN_PRICE_COP);
      expect(p.maxActiveProperties).toBeGreaterThan(0);
      expect(p.maxJaniaIngestsMonth).toBeGreaterThan(0);
      expect(p.maxTeamSeats).toBeGreaterThan(0);
      expect(p.maxAiMessagesMonth).toBeGreaterThanOrEqual(0);
      expect(p.maxAiAvatarsMonth).toBeGreaterThanOrEqual(0);
      expect(p.maxAgendaVerificationsMonth).toBeGreaterThanOrEqual(0);
    }

    expect(byCode.free.maxActiveProperties).toBe(5);
    expect(byCode.free.maxJaniaIngestsMonth).toBe(8);
    expect(byCode.free.customWebsiteEnabled).toBe(false);
    expect(byCode.free.matchAlertChannels).toEqual(["group1"]);

    expect(byCode.agente_pro.monthlyPriceCop).toBe(69900);
    expect(byCode.agente_pro.annualPriceCop).toBe(699000);
    expect(byCode.agente_pro.maxActiveProperties).toBe(40);
    expect(byCode.agente_pro.maxJaniaIngestsMonth).toBe(50);
    expect(byCode.agente_pro.maxAiMessagesMonth).toBe(0);
    expect(byCode.agente_pro.maxAiAvatarsMonth).toBe(0);
    expect(byCode.agente_pro.privateJaniaEnabled).toBe(false);
    expect(byCode.agente_pro.customDomainEnabled).toBe(false);
    expect(byCode.agente_pro.maxAgendaVerificationsMonth).toBe(25);
    expect(byCode.agente_pro.bolsaPromoterLimit).toBe(20);
    expect(byCode.agente_pro.bolsaOwnPropertiesLimit).toBe(10);

    expect(byCode.inmobiliaria_growth.monthlyPriceCop).toBe(129900);
    expect(byCode.inmobiliaria_growth.maxTeamSeats).toBe(5);
    expect(byCode.inmobiliaria_growth.maxActiveProperties).toBe(150);
    expect(byCode.inmobiliaria_growth.maxAiMessagesMonth).toBe(1500);
    expect(byCode.inmobiliaria_growth.maxAiAvatarsMonth).toBe(5);
    expect(byCode.inmobiliaria_growth.maxAgendaVerificationsMonth).toBe(60);

    expect(byCode.elite_ia.monthlyPriceCop).toBe(189900);
    expect(byCode.elite_ia.maxTeamSeats).toBe(10);
    expect(byCode.elite_ia.maxActiveProperties).toBe(350);
    expect(byCode.elite_ia.maxJaniaIngestsMonth).toBe(250);
    expect(byCode.elite_ia.maxAiMessagesMonth).toBe(2500);
    expect(byCode.elite_ia.maxAiAvatarsMonth).toBe(10);
    expect(byCode.elite_ia.maxAgendaVerificationsMonth).toBe(100);
    expect(byCode.elite_ia.bolsaPromoterLimit).toBe(100);
    expect(byCode.elite_ia.bolsaOwnPropertiesLimit).toBe(100);

    expect(DEFAULT_PLAN_ADDONS).toHaveLength(3);
    expect(DEFAULT_PLAN_ADDONS.find((a) => a.code === "addon_ai_messages_1000")?.priceCop).toBe(24900);
    expect(DEFAULT_PLAN_ADDONS.find((a) => a.code === "addon_agenda_verif_50")?.priceCop).toBe(29900);
    expect(DEFAULT_PLAN_ADDONS.find((a) => a.code === "addon_extra_seat_1")?.priceCop).toBe(19900);

    expect(checkQuotaLimit({ isAdmin: false, label: "mensajes IA", limit: 500, used: 499 }).allowed).toBe(true);
    expect(checkQuotaLimit({ isAdmin: false, label: "mensajes IA", limit: 500, used: 500 }).allowed).toBe(false);

    // v35.31.0: cero "WhatsApp empresarial", cero "Wompi", botón flotante WhatsApp tipo Wasi y playbook consultivo
    const planesSrc = fs.readFileSync(path.resolve("client/src/pages/Planes.tsx"), "utf-8");
    const micrositeSrc = fs.readFileSync(path.resolve("client/src/pages/AgentMicrosite.tsx"), "utf-8");
    const { buildCompactDmSystemPrompt } = await import("../_core/jania/promptRagService");
    expect(planesSrc).not.toMatch(/whatsapp\s+empresarial/i);
    expect(planesSrc).not.toMatch(/wompi/i);
    expect(JSON.stringify(DEFAULT_PLAN_CATALOG)).not.toMatch(/whatsapp\s+empresarial/i);
    expect(micrositeSrc).toContain("microsite-whatsapp-float");
    const salesPrompt = buildCompactDmSystemPrompt({
      colombiaTimeFormatted: "02:30 p. m.",
      timeOfDay: "tarde",
      timeSalutation: "Buenas tardes",
      isOngoingChat: false,
      isFirstTimeUser: true,
      displayName: "Camila",
      userGender: "F",
      userMessage: "¿Cuáles son los planes y precios de VECY?",
    });
    expect(salesPrompt).toContain("$69.900");
    expect(salesPrompt).toContain("$129.900");
    expect(salesPrompt).toContain("SIN Agente IA");
    expect(salesPrompt).toContain("Efecto Señuelo");
    expect(salesPrompt).toContain("https://vecygroup.com/demandas");
    expect(salesPrompt).toContain("https://vecygroup.com/ofertas");
    expect(salesPrompt).toContain("inmueble (Oferta)");
    expect(salesPrompt).toContain("requerimiento (Demanda)");
    expect(salesPrompt).toMatch(/JAMÁS digas 'pega un enlace'/i);
    expect(salesPrompt).toMatch(/PROHIBIDO prometer que JanIA diseña/i);

    // v35.32.0: blindaje real de AgentMicrosite.tsx y claridad de Barra Mágica
    const smartBarSrc = fs.readFileSync(path.resolve("client/src/components/SmartMatchSearchBar.tsx"), "utf-8");
    expect(micrositeSrc).not.toContain("images.unsplash.com");
    expect(micrositeSrc).not.toContain("portafolio inmobiliario en VECY");
    expect(micrositeSrc).toContain("PropertyTypeIcon");
    expect(micrositeSrc).toContain("Fotos pendientes");
    expect(micrositeSrc).toContain("rentPrice");
    expect(micrositeSrc).toContain("https://vecygroup.com/@");
    expect(micrositeSrc).toContain('id="contacto-agencia"');
    expect(micrositeSrc).toContain("wa.me/${normalizedWhatsappDigits}");
    expect(smartBarSrc).toContain("portal o CRM inmobiliario");
    expect(smartBarSrc).toContain("requerimiento");
    expect(smartBarSrc).not.toMatch(/\bwasi\b/i);
    expect(planesSrc).not.toMatch(/\bwasi\b/i);
    expect(micrositeSrc).not.toMatch(/\bwasi\b/i);
    expect(JSON.stringify(DEFAULT_PLAN_CATALOG)).not.toMatch(/\bwasi\b/i);
    expect(salesPrompt).toContain("portal o CRM inmobiliario");
    expect(salesPrompt).not.toContain("tipo Wasi");
  });

  it("2. Wompi: firma SHA-256 de add-on, recordatorio de renovación, gracia 3d y downgrade limpio a free", async () => {
    const ref = generateAddonPaymentReference(42, "addon_ai_messages_1000");
    expect(ref.startsWith("VECY-ADDON-42-ADDON_AI_MESSAGES_1000-")).toBe(true);

    const sig = computeWompiIntegritySignature({
      reference: ref,
      amountInCents: 2490000,
      currency: "COP",
      integritySecret: "secret_test",
    });
    expect(sig).toMatch(/^[a-f0-9]{64}$/);

    const crypto = await import("crypto");
    const ts = 1797967200;
    const payload = {
      event: "transaction.updated",
      data: {
        transaction: {
          id: "tx-123",
          reference: ref,
          status: "APPROVED",
          amount_in_cents: 2490000,
          currency: "COP",
        },
      },
      timestamp: ts,
      signature: {
        properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"],
        checksum: "",
      },
    };
    payload.signature.checksum = crypto
      .createHash("sha256")
      .update(`tx-123APPROVED2490000${ts}ev_secret`, "utf8")
      .digest("hex");
    expect(verifyWompiWebhookSignature({ payload, eventsSecret: "ev_secret" }).valid).toBe(true);

    const now = new Date("2026-12-22T12:00:00Z");
    const inTwoDays = new Date("2026-12-24T12:00:00Z");
    const yesterday = new Date("2026-12-21T12:00:00Z");
    const inOneDay = new Date("2026-12-23T12:00:00Z");

    expect(
      evaluateSubscriptionLifecycleAction(
        { planCode: "agente_pro", status: "active", currentPeriodEnd: inTwoDays },
        now,
      ),
    ).toBe("send_renewal_reminder");

    expect(
      evaluateSubscriptionLifecycleAction(
        { planCode: "agente_pro", status: "past_due", currentPeriodEnd: yesterday, gracePeriodEndsAt: inOneDay },
        now,
      ),
    ).toBe("none");

    expect(
      evaluateSubscriptionLifecycleAction(
        { planCode: "agente_pro", status: "past_due", currentPeriodEnd: yesterday, gracePeriodEndsAt: yesterday },
        now,
      ),
    ).toBe("downgrade_to_free");
  });

  it("3. Cero menciones a 'Wompi' en client/src/ (incluyendo botones y textos de /planes)", () => {
    const planesCode = fs.readFileSync("client/src/pages/Planes.tsx", "utf-8");
    expect(planesCode.toLowerCase()).not.toContain("wompi");
    expect(planesCode).toContain("Empezar gratis");
    expect(planesCode).toContain("Elegir este plan");
    expect(planesCode).toContain("Continuar al pago");
    expect(planesCode).toContain("Revisar mi ficha");
    expect(planesCode).toContain("PSE");
    expect(planesCode).toContain("Nequi");
  });

  it("4. RBAC canónico (USER/AGENT/AGENCY_ADMIN/SUPERADMIN) y WhatsApp E.164 OTP", () => {
    expect(resolveCanonicalRbacRole({ role: "admin" })).toBe("SUPERADMIN");
    expect(resolveCanonicalRbacRole({ role: "agent" }, { isAgencyAdmin: true })).toBe("AGENCY_ADMIN");
    expect(resolveCanonicalRbacRole({ role: "agent" })).toBe("AGENT");
    expect(resolveCanonicalRbacRole({ role: "user" })).toBe("USER");
    expect(hasMinimumRbacRole("AGENCY_ADMIN", "AGENT")).toBe(true);
    expect(hasMinimumRbacRole("USER", "AGENT")).toBe(false);

    expect(normalizePhoneToE164("300 123 4567")).toBe("+573001234567");
    expect(normalizePhoneToE164("+57 316-656-9719")).toBe("+573166569719");
    expect(normalizePhoneToE164("573192919978@s.whatsapp.net")).toBe("+573192919978");
    expect(normalizePhoneToE164("123")).toBeNull();

    const code = generateNumericOtpCode(6);
    expect(code).toMatch(/^\d{6}$/);
    const h1 = hashWhatsappOtp(10, "+573001234567", code);
    const h2 = hashWhatsappOtp(10, "+573001234567", code);
    expect(h1).toBe(h2);
    expect(hashWhatsappOtp(10, "+573001234567", "000000")).not.toBe(
      code === "000000" ? hashWhatsappOtp(10, "+573001234567", "111111") : h1,
    );
  });

  it("5. Alertas multicanal: bloqueadas entre 80 % y 84,99 % y sin exponer origen ni contactos externos", () => {
    expect(
      resolveEligibleMatchAlertChannels({
        score: 84.99,
        planChannels: ["group1", "whatsapp_dm", "email"],
        userPrefs: { group1: true, whatsappDm: true, email: true },
        hasVerifiedWhatsapp: true,
        hasEmail: true,
        isGroup1Member: true,
      }),
    ).toEqual([]);

    expect(
      resolveEligibleMatchAlertChannels({
        score: 85,
        planChannels: ["group1"],
        userPrefs: { group1: true, whatsappDm: true, email: true },
        hasVerifiedWhatsapp: true,
        hasEmail: true,
        isGroup1Member: true,
      }),
    ).toEqual(["group1"]);

    expect(
      resolveEligibleMatchAlertChannels({
        score: 91.24,
        planChannels: ["group1", "whatsapp_dm", "email"],
        userPrefs: { group1: true, whatsappDm: true, email: true },
        hasVerifiedWhatsapp: true,
        hasEmail: true,
        isGroup1Member: true,
      }),
    ).toEqual(["group1", "whatsapp_dm", "email"]);

    const dmMsg = buildSafePrivateMatchAlertMessage({
      matchId: 16469,
      score: 93.74,
      isOfferOwner: false,
      zone: "La Cabrera",
      priceLabel: "$6.400.000.000",
      businessLabel: "VENTA",
      matchedChips: ["Apartamento", "3 habs", "La Cabrera"],
    });
    expect(dmMsg).toContain("#M16469");
    expect(dmMsg).toContain("93,74%");
    expect(dmMsg).toContain("datos protegidos");
    expect(dmMsg).not.toMatch(/\+?57\s*3\d{9}/);

    const html = buildSafeMatchAlertEmailHtml({
      recipientName: "Eduardo",
      matchId: 16469,
      score: 93.74,
      isOfferOwner: false,
      zone: "La Cabrera",
      priceLabel: "$6.400.000.000",
      businessLabel: "VENTA",
    });
    expect(html).toContain("#M16469");
    expect(html).toContain("datos de contacto y el origen se mantienen protegidos");
  });

  it("6. Caso histórico #16469 ('3Alcobas' pegado vs BD bedrooms=4) califica >= 85 % en el motor", () => {
    const prop = {
      id: 1378,
      propertyType: "building",
      transactionType: "venta_o_arriendo",
      city: "Bogotá",
      zone: "La Cabrera",
      addressNeighborhood: "La Cabrera",
      price: 6_900_000_000,
      areaTotal: 329.57,
      bedrooms: 4,
      bathrooms: 4,
      garages: 4,
      stratum: 6,
      rawText:
        "Apartamento en Venta en La Cabrera:\n- Precio de venta: $6.400.000.000\n- 329.57 M2\n- 3Alcobas\n- 4 Baños\n- 4 Garajes\n- Estrato: 6\nhttps://info.wasi.co/apartamento-venta-la-cabrera-bogota-dc/10163647",
    };
    const req = {
      id: 4912,
      tipoInmuebleDeseado: "building",
      tipoNegocioDeseado: "venta",
      ciudadDeseada: "Bogotá, D.C.",
      zonaDeseada: "La Cabrera",
      areaMin: 250,
      habitacionesMin: 3,
      parqueaderosMin: 3,
      rawText:
        "*BUSCO APTO VENTA*\n• Moderno e iluminado.\n• 250 m2\n• 3 alcobas\n• Mínimo 3 parqueaderos.\n• Sectores: Abajo de la 7ma arriba de la 11 entre calle 80 hasta 94.\n• Tiempo de Construido máximo 15 años.\n• Buen edificio con buena seguridad.\n• Presupuesto de acuerdo al sector.",
    };
    const res = explicarMatch(req, prop);
    expect(res.score).toBeGreaterThanOrEqual(85);
    expect(res.blockers).toHaveLength(0);
  });
});
