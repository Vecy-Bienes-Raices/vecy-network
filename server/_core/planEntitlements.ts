import { TRPCError } from "@trpc/server";
import { and, desc, eq, or, isNull, sql } from "drizzle-orm";
import { getDb } from "../db";
import {
  agencies,
  planAddons,
  planEntitlements,
  properties,
  requirements,
  subscriptionPlans,
  usageQuotas,
  userAddonCredits,
  userSubscriptions,
  users,
} from "../../drizzle/schema";

export const MAX_MONTHLY_PLAN_PRICE_COP = 200_000;

export type PlanCode = "free" | "agente_pro" | "inmobiliaria_growth" | "elite_ia";
export type LegalToolType = "ctl_study" | "identity_check" | "valuation";
export type MatchAlertChannel = "group1" | "whatsapp_dm" | "email" | "priority_desk";
export type AddonCreditType = "ai_messages" | "agenda_verifications" | "team_seats";

export interface PlanAddonDefinition {
  code: string;
  name: string;
  description: string;
  priceCop: number;
  billingType: "one_time" | "recurring";
  creditType: AddonCreditType;
  creditAmount: number;
  eligiblePlanCodes: PlanCode[];
  isActive: boolean;
  sortOrder: number;
}

export const DEFAULT_PLAN_ADDONS: PlanAddonDefinition[] = [
  {
    code: "addon_ai_messages_1000",
    name: "+1.000 respuestas para tu Agente IA",
    description: "Se suma al instante a las respuestas disponibles de tu asistente este mes.",
    priceCop: 24900,
    billingType: "one_time",
    creditType: "ai_messages",
    creditAmount: 1000,
    eligiblePlanCodes: ["inmobiliaria_growth", "elite_ia"],
    isActive: true,
    sortOrder: 1,
  },
  {
    code: "addon_agenda_verif_50",
    name: "+50 verificaciones de identidad en Agenda",
    description: "Saldo adicional para validar identidad y antecedentes en tus citas.",
    priceCop: 29900,
    billingType: "one_time",
    creditType: "agenda_verifications",
    creditAmount: 50,
    eligiblePlanCodes: ["agente_pro", "inmobiliaria_growth", "elite_ia"],
    isActive: true,
    sortOrder: 2,
  },
  {
    code: "addon_extra_seat_1",
    name: "+1 colega humano adicional en tu equipo",
    description: "Suma otro asesor humano activo a tu cuenta de inmobiliaria o corporativa.",
    priceCop: 19900,
    billingType: "recurring",
    creditType: "team_seats",
    creditAmount: 1,
    eligiblePlanCodes: ["inmobiliaria_growth", "elite_ia"],
    isActive: true,
    sortOrder: 3,
  },
];

export interface SubscriptionPlanDefinition {
  code: PlanCode;
  name: string;
  description: string;
  monthlyPriceCop: number;
  annualPriceCop: number;
  maxActiveProperties: number;
  maxActiveRequirements: number;
  maxUrlImportsPerMonth: number;
  maxJaniaIngestsMonth: number;
  maxTeamSeats: number;
  customWebsiteEnabled: boolean;
  customDomainEnabled: boolean;
  privateJaniaEnabled: boolean;
  emailCampaignsMonthlyQuota: number;
  maxEmailsPerMonth: number;
  maxAiMessagesMonth: number;
  maxAiAvatarsMonth: number;
  whatsappCloudByoEnabled: boolean;
  maxCtlStudiesMonth: number;
  maxIdentityChecksMonth: number;
  maxAgendaVerificationsMonth: number;
  maxValuationsMonth: number;
  bolsaPromoterLimit: number;
  bolsaOwnPropertiesLimit: number;
  matchAlertChannels: MatchAlertChannel[];
  autoRepublishStore: boolean;
  features: string[];
  sortOrder: number;
  isActive: boolean;
}

export const DEFAULT_PLAN_CATALOG: SubscriptionPlanDefinition[] = [
  {
    code: "free",
    name: "Plan Gratis",
    description:
      "Para empezar sin costo con tu cuenta personal, cruzar negocios en privado y probar VECY.",
    monthlyPriceCop: 0,
    annualPriceCop: 0,
    maxActiveProperties: 5,
    maxActiveRequirements: 5,
    maxUrlImportsPerMonth: 8,
    maxJaniaIngestsMonth: 8,
    maxTeamSeats: 1,
    customWebsiteEnabled: false,
    customDomainEnabled: false,
    privateJaniaEnabled: false,
    emailCampaignsMonthlyQuota: 0,
    maxEmailsPerMonth: 0,
    maxAiMessagesMonth: 0,
    maxAiAvatarsMonth: 0,
    whatsappCloudByoEnabled: false,
    maxCtlStudiesMonth: 0,
    maxIdentityChecksMonth: 0,
    maxAgendaVerificationsMonth: 0,
    maxValuationsMonth: 5,
    bolsaPromoterLimit: 5,
    bolsaOwnPropertiesLimit: 0,
    matchAlertChannels: ["group1"],
    autoRepublishStore: false,
    features: [
      "Para 1 persona (tu cuenta personal)",
      "Hasta 5 inmuebles o búsquedas en el motor privado de MATCH (15 días)",
      "8 cargas automáticas al mes con JanIA (texto, foto o enlace)",
      "Bolsa Colaborativa: difunde hasta 5 inmuebles y gana",
      "Avisos de coincidencias (MATCH) en el Grupo Oficial",
      "Agenda básica de visitas",
    ],
    sortOrder: 1,
    isActive: true,
  },
  {
    code: "agente_pro",
    name: "Plan Profesional",
    description:
      "Para 1 asesor independiente con visibilidad en Tienda Pública, sitio web propio y botón directo a tu WhatsApp.",
    monthlyPriceCop: 69900,
    annualPriceCop: 699000,
    maxActiveProperties: 40,
    maxActiveRequirements: 40,
    maxUrlImportsPerMonth: 50,
    maxJaniaIngestsMonth: 50,
    maxTeamSeats: 1,
    customWebsiteEnabled: true,
    customDomainEnabled: false,
    privateJaniaEnabled: false,
    emailCampaignsMonthlyQuota: 100,
    maxEmailsPerMonth: 100,
    maxAiMessagesMonth: 0,
    maxAiAvatarsMonth: 0,
    whatsappCloudByoEnabled: false,
    maxCtlStudiesMonth: 5,
    maxIdentityChecksMonth: 25,
    maxAgendaVerificationsMonth: 25,
    maxValuationsMonth: 30,
    bolsaPromoterLimit: 20,
    bolsaOwnPropertiesLimit: 10,
    matchAlertChannels: ["group1", "whatsapp_dm", "email"],
    autoRepublishStore: true,
    features: [
      "Para 1 asesor independiente",
      "Hasta 40 inmuebles o búsquedas en Tienda pública web (15 días)",
      "50 cargas automáticas al mes con JanIA",
      "Tu sitio web en vecygroup.com/@tu-marca (4 plantillas, tu logo y colores)",
      "Botón flotante directo a tu WhatsApp (tipo Wasi · sin Agente IA)",
      "25 verificaciones de identidad en Agenda al mes",
      "5 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa: sube 10 inmuebles propios y difunde 20",
      "Avisos privados de MATCH por WhatsApp, correo y Grupo Oficial",
    ],
    sortOrder: 2,
    isActive: true,
  },
  {
    code: "inmobiliaria_growth",
    name: "Plan Inmobiliaria",
    description:
      "El favorito: hasta 5 colegas, tu propio dominio .com/.co y Agente IA 24/7 (solo $25.980/colega).",
    monthlyPriceCop: 129900,
    annualPriceCop: 1299000,
    maxActiveProperties: 150,
    maxActiveRequirements: 150,
    maxUrlImportsPerMonth: 150,
    maxJaniaIngestsMonth: 150,
    maxTeamSeats: 5,
    customWebsiteEnabled: true,
    customDomainEnabled: true,
    privateJaniaEnabled: true,
    emailCampaignsMonthlyQuota: 500,
    maxEmailsPerMonth: 500,
    maxAiMessagesMonth: 1500,
    maxAiAvatarsMonth: 5,
    whatsappCloudByoEnabled: false,
    maxCtlStudiesMonth: 25,
    maxIdentityChecksMonth: 60,
    maxAgendaVerificationsMonth: 60,
    maxValuationsMonth: 120,
    bolsaPromoterLimit: 50,
    bolsaOwnPropertiesLimit: 35,
    matchAlertChannels: ["group1", "whatsapp_dm", "email"],
    autoRepublishStore: true,
    features: [
      "Hasta 5 colegas humanos ($25.980/mes por asesor)",
      "Tu propio Agente IA 24/7 con nombre y avatar libres (1.500 respuestas/mes + 5 avatares IA)",
      "Sitio web corporativo con tu propio dominio (.com / .co)",
      "Hasta 150 inmuebles o búsquedas en Tienda pública web",
      "150 cargas automáticas al mes con JanIA",
      "60 verificaciones de identidad en Agenda al mes",
      "25 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa: sube 35 inmuebles propios y difunde 50",
      "Alertas de MATCH para todo tu equipo + 500 correos certificados/mes",
    ],
    sortOrder: 3,
    isActive: true,
  },
  {
    code: "elite_ia",
    name: "Plan Corporativo IA",
    description:
      "Marca blanca total (0 % rastro VECY) y máxima capacidad para equipos de hasta 10 colegas ($18.990/colega).",
    monthlyPriceCop: 189900,
    annualPriceCop: 1899000,
    maxActiveProperties: 350,
    maxActiveRequirements: 350,
    maxUrlImportsPerMonth: 250,
    maxJaniaIngestsMonth: 250,
    maxTeamSeats: 10,
    customWebsiteEnabled: true,
    customDomainEnabled: true,
    privateJaniaEnabled: true,
    emailCampaignsMonthlyQuota: 1500,
    maxEmailsPerMonth: 1500,
    maxAiMessagesMonth: 2500,
    maxAiAvatarsMonth: 10,
    whatsappCloudByoEnabled: true,
    maxCtlStudiesMonth: 100,
    maxIdentityChecksMonth: 100,
    maxAgendaVerificationsMonth: 100,
    maxValuationsMonth: 500,
    bolsaPromoterLimit: 100,
    bolsaOwnPropertiesLimit: 100,
    matchAlertChannels: ["group1", "whatsapp_dm", "email", "priority_desk"],
    autoRepublishStore: true,
    features: [
      "Marca blanca total (0 % rastro VECY en web y fichas PDF) + tu propio dominio (.com / .co)",
      "Hasta 10 colegas humanos ($18.990/mes por asesor)",
      "Agente IA de alta capacidad (2.500 respuestas/mes + 10 avatares IA)",
      "Hasta 350 inmuebles o búsquedas en Tienda pública web",
      "250 cargas automáticas al mes con JanIA",
      "100 verificaciones de identidad en Agenda al mes",
      "100 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa máxima: sube 100 propios y difunde 100",
      "Prioridad en Mesa de Coincidencias (MATCH) + 1.500 correos certificados/mes",
    ],
    sortOrder: 4,
    isActive: true,
  },
];

export function getPeriodKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? String(date.getUTCFullYear());
  const month = parts.find((p) => p.type === "month")?.value ?? String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function normalizeFeaturesJson(raw: unknown, fallback: string[]): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item));
  }
  return fallback;
}

function normalizeAlertChannels(raw: unknown, fallback: MatchAlertChannel[]): MatchAlertChannel[] {
  if (Array.isArray(raw)) {
    const valid = raw
      .map((item) => String(item))
      .filter((c): c is MatchAlertChannel =>
        c === "group1" || c === "whatsapp_dm" || c === "email" || c === "priority_desk",
      );
    if (valid.length > 0) return valid;
  }
  return fallback;
}

export async function listSubscriptionPlans(): Promise<SubscriptionPlanDefinition[]> {
  try {
    const db = await getDb();
    if (!db) return DEFAULT_PLAN_CATALOG;

    try {
      const entRows = await db
        .select()
        .from(planEntitlements)
        .where(eq(planEntitlements.isActive, true))
        .orderBy(planEntitlements.sortOrder);

      if (entRows && entRows.length > 0) {
        return entRows.map((row) => {
          const code = (row.planCode as PlanCode) || "free";
          const fallback = DEFAULT_PLAN_CATALOG.find((p) => p.code === code) ?? DEFAULT_PLAN_CATALOG[0];
          return {
            code,
            name: row.name,
            description: row.description ?? fallback.description,
            monthlyPriceCop: Math.min(row.monthlyPriceCop, MAX_MONTHLY_PLAN_PRICE_COP),
            annualPriceCop: row.annualPriceCop,
            maxActiveProperties: row.maxActiveListings,
            maxActiveRequirements: row.maxActiveListings,
            maxUrlImportsPerMonth: row.maxJaniaIngestsMonth,
            maxJaniaIngestsMonth: row.maxJaniaIngestsMonth,
            maxTeamSeats: row.maxTeamSeats,
            customWebsiteEnabled: row.customWebsiteEnabled,
            customDomainEnabled: row.customDomainEnabled,
            privateJaniaEnabled: row.maxAiAgentMessagesMonth > 0,
            emailCampaignsMonthlyQuota: row.maxEmailsMonth,
            maxEmailsPerMonth: row.maxEmailsMonth,
            maxAiMessagesMonth: row.maxAiAgentMessagesMonth,
            maxAiAvatarsMonth: row.maxAiAvatarsMonth,
            whatsappCloudByoEnabled: row.whatsappCloudByoEnabled,
            maxCtlStudiesMonth: row.maxCtlStudiesMonth,
            maxIdentityChecksMonth: row.maxAgendaVerificationsMonth,
            maxAgendaVerificationsMonth: row.maxAgendaVerificationsMonth,
            maxValuationsMonth: row.maxValuationsMonth,
            bolsaPromoterLimit: row.bolsaPromoterLimit,
            bolsaOwnPropertiesLimit: row.bolsaOwnPropertiesLimit,
            matchAlertChannels: normalizeAlertChannels(row.matchAlertChannels, fallback.matchAlertChannels),
            autoRepublishStore: fallback.autoRepublishStore,
            features: normalizeFeaturesJson(row.featuresJson, fallback.features),
            sortOrder: row.sortOrder,
            isActive: row.isActive,
          };
        });
      }
    } catch {
      // Fallback limpio si la migración 0022 aún no se ha aplicado en un entorno de prueba
    }

    const rows = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(subscriptionPlans.sortOrder);

    if (!rows || rows.length === 0) {
      return DEFAULT_PLAN_CATALOG;
    }

    return rows.map((row) => {
      const code = (row.code as PlanCode) || "free";
      const fallback = DEFAULT_PLAN_CATALOG.find((p) => p.code === code) ?? DEFAULT_PLAN_CATALOG[0];
      return {
        code,
        name: row.name,
        description: row.description ?? fallback.description,
        monthlyPriceCop: Math.min(row.monthlyPriceCop, MAX_MONTHLY_PLAN_PRICE_COP),
        annualPriceCop: row.annualPriceCop,
        maxActiveProperties: row.maxActiveProperties > 0 ? row.maxActiveProperties : fallback.maxActiveProperties,
        maxActiveRequirements: row.maxActiveRequirements > 0 ? row.maxActiveRequirements : fallback.maxActiveRequirements,
        maxUrlImportsPerMonth: row.maxUrlImportsPerMonth > 0 ? row.maxUrlImportsPerMonth : fallback.maxUrlImportsPerMonth,
        maxJaniaIngestsMonth: row.maxUrlImportsPerMonth > 0 ? row.maxUrlImportsPerMonth : fallback.maxJaniaIngestsMonth,
        maxTeamSeats: row.maxTeamSeats,
        customWebsiteEnabled: fallback.customWebsiteEnabled,
        customDomainEnabled: fallback.customDomainEnabled,
        privateJaniaEnabled: fallback.privateJaniaEnabled,
        emailCampaignsMonthlyQuota: row.emailCampaignsMonthlyQuota,
        maxEmailsPerMonth: row.emailCampaignsMonthlyQuota,
        maxAiMessagesMonth: fallback.maxAiMessagesMonth,
        maxAiAvatarsMonth: fallback.maxAiAvatarsMonth,
        whatsappCloudByoEnabled:
          typeof (row as any).whatsappCloudByoEnabled === "boolean"
            ? (row as any).whatsappCloudByoEnabled
            : fallback.whatsappCloudByoEnabled,
        maxCtlStudiesMonth:
          typeof (row as any).maxCtlStudiesMonth === "number"
            ? (row as any).maxCtlStudiesMonth
            : fallback.maxCtlStudiesMonth,
        maxIdentityChecksMonth: fallback.maxIdentityChecksMonth,
        maxAgendaVerificationsMonth: fallback.maxAgendaVerificationsMonth,
        maxValuationsMonth:
          typeof (row as any).maxValuationsMonth === "number"
            ? (row as any).maxValuationsMonth
            : fallback.maxValuationsMonth,
        bolsaPromoterLimit: fallback.bolsaPromoterLimit,
        bolsaOwnPropertiesLimit: fallback.bolsaOwnPropertiesLimit,
        matchAlertChannels: fallback.matchAlertChannels,
        autoRepublishStore: row.autoRepublishStore,
        features: normalizeFeaturesJson(row.featuresJson, fallback.features),
        sortOrder: row.sortOrder,
        isActive: row.isActive,
      };
    });
  } catch {
    return DEFAULT_PLAN_CATALOG;
  }
}

export async function listPlanAddons(): Promise<PlanAddonDefinition[]> {
  try {
    const db = await getDb();
    if (!db) return DEFAULT_PLAN_ADDONS;
    const rows = await db
      .select()
      .from(planAddons)
      .where(eq(planAddons.isActive, true))
      .orderBy(planAddons.sortOrder);
    if (!rows || rows.length === 0) return DEFAULT_PLAN_ADDONS;
    return rows.map((row) => ({
      code: row.code,
      name: row.name,
      description: row.description ?? "",
      priceCop: row.priceCop,
      billingType: row.billingType === "recurring" ? "recurring" : "one_time",
      creditType: row.creditType as AddonCreditType,
      creditAmount: row.creditAmount,
      eligiblePlanCodes: Array.isArray(row.eligiblePlanCodes)
        ? (row.eligiblePlanCodes.map(String) as PlanCode[])
        : [],
      isActive: row.isActive,
      sortOrder: row.sortOrder,
    }));
  } catch {
    return DEFAULT_PLAN_ADDONS;
  }
}

export async function getAddonByCode(code: string): Promise<PlanAddonDefinition | null> {
  const addons = await listPlanAddons();
  return addons.find((a) => a.code === code) ?? null;
}

export async function grantUserAddonCredit(params: {
  userId: number;
  addonCode: string;
  paymentReference: string;
}): Promise<boolean> {
  const addon = await getAddonByCode(params.addonCode);
  if (!addon) return false;
  const db = await getDb();
  if (!db) return false;
  const periodKey = addon.billingType === "recurring" ? null : getPeriodKey();
  await db
    .insert(userAddonCredits)
    .values({
      userId: params.userId,
      addonCode: addon.code,
      creditType: addon.creditType,
      creditAmount: addon.creditAmount,
      periodKey,
      paymentReference: params.paymentReference,
      status: "active",
    })
    .onConflictDoNothing({ target: userAddonCredits.paymentReference });
  return true;
}

export async function getPlanByCode(code: string): Promise<SubscriptionPlanDefinition> {
  const catalog = await listSubscriptionPlans();
  return catalog.find((p) => p.code === code) ?? catalog[0] ?? DEFAULT_PLAN_CATALOG[0];
}

export interface UserEntitlementsSnapshot {
  userId: number;
  isAdmin: boolean;
  plan: SubscriptionPlanDefinition;
  subscriptionStatus: string;
  periodKey: string;
  addonCredits: {
    aiMessages: number;
    agendaVerifications: number;
    teamSeats: number;
  };
  effectiveLimits: {
    maxAiMessagesMonth: number;
    maxAgendaVerificationsMonth: number;
    maxTeamSeats: number;
    maxJaniaIngestsMonth: number;
    maxAiAvatarsMonth: number;
  };
  usage: {
    activeProperties: number;
    activeRequirements: number;
    urlImportsUsed: number;
    janiaIngestsUsed: number;
    emailCampaignsUsed: number;
    privateJaniaMessagesUsed: number;
    aiMessagesUsed: number;
    aiAvatarsUsed: number;
    ctlStudiesUsed: number;
    identityChecksUsed: number;
    agendaVerificationsUsed: number;
    valuationsUsed: number;
  };
  defaultAgencyId: number | null;
}

export async function getUserEffectiveEntitlements(
  userId: number,
  role?: string,
): Promise<UserEntitlementsSnapshot> {
  const periodKey = getPeriodKey();
  const isAdmin = role === "admin";
  const db = await getDb();

  if (!db) {
    const fallbackPlan = await getPlanByCode(isAdmin ? "elite_ia" : "free");
    return {
      userId,
      isAdmin,
      plan: fallbackPlan,
      subscriptionStatus: "active",
      periodKey,
      addonCredits: { aiMessages: 0, agendaVerifications: 0, teamSeats: 0 },
      effectiveLimits: {
        maxAiMessagesMonth: fallbackPlan.maxAiMessagesMonth,
        maxAgendaVerificationsMonth: fallbackPlan.maxAgendaVerificationsMonth,
        maxTeamSeats: fallbackPlan.maxTeamSeats,
        maxJaniaIngestsMonth: fallbackPlan.maxJaniaIngestsMonth,
        maxAiAvatarsMonth: fallbackPlan.maxAiAvatarsMonth,
      },
      usage: {
        activeProperties: 0,
        activeRequirements: 0,
        urlImportsUsed: 0,
        janiaIngestsUsed: 0,
        emailCampaignsUsed: 0,
        privateJaniaMessagesUsed: 0,
        aiMessagesUsed: 0,
        aiAvatarsUsed: 0,
        ctlStudiesUsed: 0,
        identityChecksUsed: 0,
        agendaVerificationsUsed: 0,
        valuationsUsed: 0,
      },
      defaultAgencyId: null,
    };
  }

  const [userRow] = await db
    .select({
      id: users.id,
      role: users.role,
      planCode: users.planCode,
      subscriptionStatus: users.subscriptionStatus,
      defaultAgencyId: users.defaultAgencyId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const effectiveIsAdmin = isAdmin || userRow?.role === "admin";

  const [activeSub] = await db
    .select()
    .from(userSubscriptions)
    .where(and(eq(userSubscriptions.userId, userId), or(eq(userSubscriptions.status, "active"), eq(userSubscriptions.status, "past_due"))))
    .orderBy(desc(userSubscriptions.id))
    .limit(1);

  const now = new Date();
  const subInGrace =
    activeSub?.status === "past_due" &&
    activeSub.gracePeriodEndsAt &&
    new Date(activeSub.gracePeriodEndsAt).getTime() >= now.getTime();
  const subIsValid =
    Boolean(activeSub) &&
    ((activeSub!.status === "active" &&
      (!activeSub!.currentPeriodEnd || new Date(activeSub!.currentPeriodEnd).getTime() >= now.getTime())) ||
      Boolean(subInGrace));

  const resolvedPlanCode = effectiveIsAdmin
    ? "elite_ia"
    : subIsValid
      ? activeSub!.planCode
      : userRow?.planCode || "free";

  const plan = await getPlanByCode(resolvedPlanCode);

  const [propCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(properties)
    .where(and(eq(properties.agentId, userId), eq(properties.available, true)));

  const [reqCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(requirements)
    .where(and(eq(requirements.userId, userId), eq(requirements.status, "active")));

  const [quotaRow] = await db
    .select()
    .from(usageQuotas)
    .where(and(eq(usageQuotas.userId, userId), eq(usageQuotas.periodKey, periodKey)))
    .limit(1);

  const addonCredits = { aiMessages: 0, agendaVerifications: 0, teamSeats: 0 };
  try {
    const creditRows = await db
      .select({
        creditType: userAddonCredits.creditType,
        creditAmount: userAddonCredits.creditAmount,
      })
      .from(userAddonCredits)
      .where(
        and(
          eq(userAddonCredits.userId, userId),
          eq(userAddonCredits.status, "active"),
          or(eq(userAddonCredits.periodKey, periodKey), isNull(userAddonCredits.periodKey)),
        ),
      );
    for (const c of creditRows) {
      if (c.creditType === "ai_messages") addonCredits.aiMessages += Number(c.creditAmount || 0);
      else if (c.creditType === "agenda_verifications") addonCredits.agendaVerifications += Number(c.creditAmount || 0);
      else if (c.creditType === "team_seats") addonCredits.teamSeats += Number(c.creditAmount || 0);
    }
  } catch {
    // Tolerante antes de aplicar migración 0022
  }

  let defaultAgencyId = userRow?.defaultAgencyId ?? null;
  if (!defaultAgencyId) {
    const [ownedAgency] = await db
      .select({ id: agencies.id })
      .from(agencies)
      .where(eq(agencies.ownerUserId, userId))
      .limit(1);
    defaultAgencyId = ownedAgency?.id ?? null;
  }

  const janiaIngestsUsed = Math.max(
    (quotaRow as any)?.janiaIngestsUsed ?? 0,
    quotaRow?.urlImportsUsed ?? 0,
  );
  const agendaVerificationsUsed = Math.max(
    (quotaRow as any)?.agendaVerificationsUsed ?? 0,
    quotaRow?.identityChecksUsed ?? 0,
  );

  return {
    userId,
    isAdmin: effectiveIsAdmin,
    plan,
    subscriptionStatus: effectiveIsAdmin ? "active" : userRow?.subscriptionStatus || "active",
    periodKey,
    addonCredits,
    effectiveLimits: {
      maxAiMessagesMonth: plan.maxAiMessagesMonth + addonCredits.aiMessages,
      maxAgendaVerificationsMonth: plan.maxAgendaVerificationsMonth + addonCredits.agendaVerifications,
      maxTeamSeats: plan.maxTeamSeats + addonCredits.teamSeats,
      maxJaniaIngestsMonth: plan.maxJaniaIngestsMonth,
      maxAiAvatarsMonth: plan.maxAiAvatarsMonth,
    },
    usage: {
      activeProperties: propCountRow?.count ?? 0,
      activeRequirements: reqCountRow?.count ?? 0,
      urlImportsUsed: quotaRow?.urlImportsUsed ?? 0,
      janiaIngestsUsed,
      emailCampaignsUsed: quotaRow?.emailCampaignsUsed ?? 0,
      privateJaniaMessagesUsed: quotaRow?.privateJaniaMessagesUsed ?? 0,
      aiMessagesUsed: Math.max(
        quotaRow?.aiMessagesUsed ?? 0,
        quotaRow?.privateJaniaMessagesUsed ?? 0,
      ),
      aiAvatarsUsed: (quotaRow as any)?.aiAvatarsUsed ?? 0,
      ctlStudiesUsed: quotaRow?.ctlStudiesUsed ?? 0,
      identityChecksUsed: quotaRow?.identityChecksUsed ?? 0,
      agendaVerificationsUsed,
      valuationsUsed: quotaRow?.valuationsUsed ?? 0,
    },
    defaultAgencyId,
  };
}

export async function assertCanCreateProperty(userId: number, role?: string): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  if (ent.isAdmin || ent.plan.maxActiveProperties < 0) {
    return ent;
  }
  if (ent.usage.activeProperties >= ent.plan.maxActiveProperties) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Alcanzaste el límite de ${ent.plan.maxActiveProperties} inmuebles activos de tu plan ${ent.plan.name}. Mejora tu plan en /planes para publicar sin límites.`,
    });
  }
  return ent;
}

export async function assertCanCreateRequirement(userId: number, role?: string): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  if (ent.isAdmin || ent.plan.maxActiveRequirements < 0) {
    return ent;
  }
  if (ent.usage.activeRequirements >= ent.plan.maxActiveRequirements) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Alcanzaste el límite de ${ent.plan.maxActiveRequirements} requerimientos activos de tu plan ${ent.plan.name}. Mejora tu plan en /planes para continuar.`,
    });
  }
  return ent;
}

export async function assertCanImportByUrl(userId: number, role?: string): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  if (ent.isAdmin || ent.plan.maxUrlImportsPerMonth < 0) {
    return ent;
  }
  if (ent.usage.urlImportsUsed >= ent.plan.maxUrlImportsPerMonth) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Consumiste tus ${ent.plan.maxUrlImportsPerMonth} importaciones por URL de ${ent.periodKey} en el plan ${ent.plan.name}. Mejora tu plan en /planes para ampliar tu cuota.`,
    });
  }
  return ent;
}

export function checkEmailQuotaLimit(params: {
  isAdmin: boolean;
  maxEmailsPerMonth: number;
  used: number;
  requestedCount?: number;
}): { allowed: boolean; remaining: number; reason?: string } {
  const requested = Math.max(1, params.requestedCount ?? 1);
  if (params.isAdmin || params.maxEmailsPerMonth < 0) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  if (params.maxEmailsPerMonth === 0) {
    return {
      allowed: false,
      remaining: 0,
      reason: "Tu plan actual no incluye envíos de correo automatizado CRM. Mejora tu plan en /planes para activar correos IA.",
    };
  }
  const remaining = Math.max(0, params.maxEmailsPerMonth - Math.max(0, params.used));
  if (remaining < requested) {
    return {
      allowed: false,
      remaining,
      reason: `Alcanzaste tu cuota mensual de ${params.maxEmailsPerMonth} correos CRM (${params.used}/${params.maxEmailsPerMonth} usados). Mejora tu plan en /planes.`,
    };
  }
  return { allowed: true, remaining };
}

export async function assertCanSendEmail(
  userId: number,
  role?: string,
  requestedCount: number = 1,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkEmailQuotaLimit({
    isAdmin: ent.isAdmin,
    maxEmailsPerMonth: ent.plan.maxEmailsPerMonth ?? ent.plan.emailCampaignsMonthlyQuota,
    used: ent.usage.emailCampaignsUsed,
    requestedCount,
  });
  if (!check.allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: check.reason || "Cuota mensual de correos CRM agotada.",
    });
  }
  return ent;
}

export async function getEmailQuotaSummary(userId: number, role?: string) {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const maxEmailsPerMonth = ent.isAdmin
    ? -1
    : (ent.plan.maxEmailsPerMonth ?? ent.plan.emailCampaignsMonthlyQuota);
  const used = ent.usage.emailCampaignsUsed;
  const remaining =
    maxEmailsPerMonth < 0 ? -1 : Math.max(0, maxEmailsPerMonth - used);
  return {
    planCode: ent.plan.code,
    planName: ent.plan.name,
    isAdmin: ent.isAdmin,
    periodKey: ent.periodKey,
    maxEmailsPerMonth,
    used,
    remaining,
    canSend: ent.isAdmin || maxEmailsPerMonth < 0 || remaining > 0,
  };
}

export function checkAiMessageQuotaLimit(params: {
  isAdmin: boolean;
  privateJaniaEnabled: boolean;
  maxAiMessagesMonth: number;
  used: number;
  requestedCount?: number;
}): { allowed: boolean; remaining: number; reason?: string } {
  const requested = Math.max(1, params.requestedCount ?? 1);
  if (params.isAdmin) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  if (!params.privateJaniaEnabled || params.maxAiMessagesMonth === 0) {
    return {
      allowed: false,
      remaining: 0,
      reason:
        "Tu plan actual no incluye Agente JanIA Privado. Actualiza a Vecy Inmobiliaria Growth o Élite IA en /planes.",
    };
  }
  if (params.maxAiMessagesMonth < 0) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  const remaining = Math.max(0, params.maxAiMessagesMonth - Math.max(0, params.used));
  if (remaining < requested) {
    return {
      allowed: false,
      remaining,
      reason: `Alcanzaste tu cuota mensual de ${params.maxAiMessagesMonth} mensajes IA (${params.used}/${params.maxAiMessagesMonth} usados). Mejora tu plan en /planes.`,
    };
  }
  return { allowed: true, remaining };
}

export async function assertCanUsePrivateJania(
  userId: number,
  role?: string,
  requestedCount: number = 1,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkAiMessageQuotaLimit({
    isAdmin: ent.isAdmin,
    privateJaniaEnabled: ent.plan.privateJaniaEnabled,
    maxAiMessagesMonth: ent.plan.maxAiMessagesMonth,
    used: ent.usage.aiMessagesUsed,
    requestedCount,
  });
  if (!check.allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: check.reason || "Cuota mensual de mensajes IA agotada.",
    });
  }
  return ent;
}

export async function assertCanConfigureWhatsAppCloudByo(
  userId: number,
  role?: string,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  if (ent.isAdmin || ent.plan.whatsappCloudByoEnabled) {
    return ent;
  }
  throw new TRPCError({
    code: "FORBIDDEN",
    message: `La conexión de WhatsApp Cloud API con número propio (BYO-Number) es exclusiva del plan Vecy Élite IA. Tu plan actual es ${ent.plan.name}.`,
  });
}

export function checkLegalToolQuotaLimit(params: {
  isAdmin: boolean;
  toolType: LegalToolType;
  maxAllowed: number;
  used: number;
  requestedCount?: number;
}): { allowed: boolean; remaining: number; reason?: string } {
  const requested = Math.max(1, params.requestedCount ?? 1);
  const labels: Record<LegalToolType, string> = {
    ctl_study: "Estudios de Títulos SNR/CTL",
    identity_check: "Verificaciones de Identidad y Antecedentes",
    valuation: "Avalúos Comerciales ACM",
  };
  if (params.isAdmin || params.maxAllowed < 0) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  if (params.maxAllowed === 0) {
    return {
      allowed: false,
      remaining: 0,
      reason: `Tu plan actual no incluye ${labels[params.toolType]} en la Suite Legal SaaS. Mejora tu plan en /planes.`,
    };
  }
  const remaining = Math.max(0, params.maxAllowed - Math.max(0, params.used));
  if (remaining < requested) {
    return {
      allowed: false,
      remaining,
      reason: `Alcanzaste tu cuota mensual de ${params.maxAllowed} ${labels[params.toolType]} (${params.used}/${params.maxAllowed} usados). Mejora tu plan en /planes.`,
    };
  }
  return { allowed: true, remaining };
}

export async function assertCanUseLegalTool(
  userId: number,
  toolType: LegalToolType,
  role?: string,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const maxAllowed =
    toolType === "ctl_study"
      ? ent.plan.maxCtlStudiesMonth
      : toolType === "identity_check"
        ? ent.plan.maxIdentityChecksMonth
        : ent.plan.maxValuationsMonth;
  const used =
    toolType === "ctl_study"
      ? ent.usage.ctlStudiesUsed
      : toolType === "identity_check"
        ? ent.usage.identityChecksUsed
        : ent.usage.valuationsUsed;

  const check = checkLegalToolQuotaLimit({
    isAdmin: ent.isAdmin,
    toolType,
    maxAllowed,
    used,
  });
  if (!check.allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: check.reason || "Cuota mensual de Suite Legal agotada.",
    });
  }
  return ent;
}

export async function getAiAndLegalQuotasSummary(userId: number, role?: string) {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const aiLimit = ent.isAdmin ? -1 : ent.plan.privateJaniaEnabled ? ent.plan.maxAiMessagesMonth : 0;
  const ctlLimit = ent.isAdmin ? -1 : ent.plan.maxCtlStudiesMonth;
  const idLimit = ent.isAdmin ? -1 : ent.plan.maxIdentityChecksMonth;
  const valLimit = ent.isAdmin ? -1 : ent.plan.maxValuationsMonth;

  const computeRemaining = (limit: number, used: number) =>
    limit < 0 ? -1 : Math.max(0, limit - used);

  return {
    planCode: ent.plan.code,
    planName: ent.plan.name,
    isAdmin: ent.isAdmin,
    periodKey: ent.periodKey,
    privateJaniaEnabled: ent.isAdmin || ent.plan.privateJaniaEnabled,
    whatsappCloudByoEnabled: ent.isAdmin || ent.plan.whatsappCloudByoEnabled,
    aiMessages: {
      limit: aiLimit,
      used: ent.usage.aiMessagesUsed,
      remaining: computeRemaining(aiLimit, ent.usage.aiMessagesUsed),
    },
    ctlStudies: {
      limit: ctlLimit,
      used: ent.usage.ctlStudiesUsed,
      remaining: computeRemaining(ctlLimit, ent.usage.ctlStudiesUsed),
    },
    identityChecks: {
      limit: idLimit,
      used: ent.usage.identityChecksUsed,
      remaining: computeRemaining(idLimit, ent.usage.identityChecksUsed),
    },
    valuations: {
      limit: valLimit,
      used: ent.usage.valuationsUsed,
      remaining: computeRemaining(valLimit, ent.usage.valuationsUsed),
    },
  };
}

export function checkQuotaLimit(params: {
  isAdmin: boolean;
  label: string;
  limit: number;
  used: number;
  requestedCount?: number;
  upgradeHint?: string;
}): { allowed: boolean; remaining: number; reason?: string } {
  const requested = Math.max(1, params.requestedCount ?? 1);
  if (params.isAdmin) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY };
  }
  if (params.limit <= 0) {
    return {
      allowed: false,
      remaining: 0,
      reason: `Tu plan actual no incluye ${params.label}. ${params.upgradeHint || "Mejora tu plan en /planes."}`,
    };
  }
  const remaining = Math.max(0, params.limit - Math.max(0, params.used));
  if (remaining < requested) {
    return {
      allowed: false,
      remaining,
      reason: `Alcanzaste el 100 % de tu cuota mensual de ${params.label} (${params.used}/${params.limit}). ${params.upgradeHint || "Adquiere una recarga o mejora tu plan en /planes."}`,
    };
  }
  return { allowed: true, remaining };
}

export async function assertCanUseJaniaIngest(
  userId: number,
  role?: string,
  requestedCount: number = 1,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkQuotaLimit({
    isAdmin: ent.isAdmin,
    label: "ingestas IA con JanIA",
    limit: ent.effectiveLimits.maxJaniaIngestsMonth,
    used: ent.usage.janiaIngestsUsed,
    requestedCount,
    upgradeHint: "Mejora tu plan en /planes para ampliar tus ingestas mensuales.",
  });
  if (!check.allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: check.reason || "Cuota de ingestas IA agotada." });
  }
  return ent;
}

export async function assertCanGenerateAiAvatar(
  userId: number,
  role?: string,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkQuotaLimit({
    isAdmin: ent.isAdmin,
    label: "avatares generados con IA",
    limit: ent.effectiveLimits.maxAiAvatarsMonth,
    used: ent.usage.aiAvatarsUsed,
    upgradeHint: "Puedes subir tu imagen PNG propia sin costo o mejorar tu plan en /planes.",
  });
  if (!check.allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: check.reason || "Cuota de avatares IA agotada." });
  }
  return ent;
}

export async function assertCanRunAgendaVerification(
  userId: number,
  role?: string,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkQuotaLimit({
    isAdmin: ent.isAdmin,
    label: "verificaciones Vecy Agenda Pro",
    limit: ent.effectiveLimits.maxAgendaVerificationsMonth,
    used: ent.usage.agendaVerificationsUsed,
    upgradeHint: "Recarga +50 verificaciones por $29.900 o mejora tu plan en /planes.",
  });
  if (!check.allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: check.reason || "Cuota de verificaciones agotada." });
  }
  return ent;
}

export async function assertCanUseAiAgentMessage(
  userId: number,
  role?: string,
  requestedCount: number = 1,
): Promise<UserEntitlementsSnapshot> {
  const ent = await getUserEffectiveEntitlements(userId, role);
  const check = checkQuotaLimit({
    isAdmin: ent.isAdmin,
    label: "mensajes de Agente IA propio",
    limit: ent.effectiveLimits.maxAiMessagesMonth,
    used: ent.usage.aiMessagesUsed,
    requestedCount,
    upgradeHint: "Recarga +1.000 mensajes por $24.900 o mejora tu plan en /planes.",
  });
  if (!check.allowed) {
    throw new TRPCError({ code: "FORBIDDEN", message: check.reason || "Cuota de mensajes IA agotada." });
  }
  return ent;
}

export async function incrementUsageQuota(
  userId: number,
  field:
    | "urlImportsUsed"
    | "janiaIngestsUsed"
    | "emailCampaignsUsed"
    | "privateJaniaMessagesUsed"
    | "aiMessagesUsed"
    | "aiAvatarsUsed"
    | "ctlStudiesUsed"
    | "identityChecksUsed"
    | "agendaVerificationsUsed"
    | "valuationsUsed",
  amount: number = 1,
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const periodKey = getPeriodKey();
  const isAiField = field === "privateJaniaMessagesUsed" || field === "aiMessagesUsed";
  const isIngestField = field === "urlImportsUsed" || field === "janiaIngestsUsed";
  const isVerificationField = field === "identityChecksUsed" || field === "agendaVerificationsUsed";

  const existing = await db
    .select()
    .from(usageQuotas)
    .where(and(eq(usageQuotas.userId, userId), eq(usageQuotas.periodKey, periodKey)))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(usageQuotas).values({
      userId,
      periodKey,
      urlImportsUsed: isIngestField ? amount : 0,
      janiaIngestsUsed: isIngestField ? amount : 0,
      emailCampaignsUsed: field === "emailCampaignsUsed" ? amount : 0,
      privateJaniaMessagesUsed: isAiField ? amount : 0,
      aiMessagesUsed: isAiField ? amount : 0,
      aiAvatarsUsed: field === "aiAvatarsUsed" ? amount : 0,
      ctlStudiesUsed: field === "ctlStudiesUsed" ? amount : 0,
      identityChecksUsed: isVerificationField ? amount : 0,
      agendaVerificationsUsed: isVerificationField ? amount : 0,
      valuationsUsed: field === "valuationsUsed" ? amount : 0,
    });
    return;
  }

  const current = existing[0];
  const nextAiCount = isAiField
    ? Math.max(current.aiMessagesUsed, current.privateJaniaMessagesUsed) + amount
    : current.aiMessagesUsed;
  const nextPrivateJaniaCount = isAiField
    ? Math.max(current.aiMessagesUsed, current.privateJaniaMessagesUsed) + amount
    : current.privateJaniaMessagesUsed;
  const nextIngests = isIngestField
    ? Math.max((current as any).janiaIngestsUsed ?? 0, current.urlImportsUsed) + amount
    : Math.max((current as any).janiaIngestsUsed ?? 0, current.urlImportsUsed);
  const nextVerifications = isVerificationField
    ? Math.max((current as any).agendaVerificationsUsed ?? 0, current.identityChecksUsed) + amount
    : Math.max((current as any).agendaVerificationsUsed ?? 0, current.identityChecksUsed);

  await db
    .update(usageQuotas)
    .set({
      urlImportsUsed: isIngestField ? current.urlImportsUsed + amount : current.urlImportsUsed,
      janiaIngestsUsed: nextIngests,
      emailCampaignsUsed:
        field === "emailCampaignsUsed" ? current.emailCampaignsUsed + amount : current.emailCampaignsUsed,
      privateJaniaMessagesUsed: nextPrivateJaniaCount,
      aiMessagesUsed: nextAiCount,
      aiAvatarsUsed:
        field === "aiAvatarsUsed" ? ((current as any).aiAvatarsUsed ?? 0) + amount : ((current as any).aiAvatarsUsed ?? 0),
      ctlStudiesUsed:
        field === "ctlStudiesUsed" ? current.ctlStudiesUsed + amount : current.ctlStudiesUsed,
      identityChecksUsed: isVerificationField ? current.identityChecksUsed + amount : current.identityChecksUsed,
      agendaVerificationsUsed: nextVerifications,
      valuationsUsed:
        field === "valuationsUsed" ? current.valuationsUsed + amount : current.valuationsUsed,
      updatedAt: new Date(),
    })
    .where(eq(usageQuotas.id, current.id));
}

export const incrementUsageCounter = incrementUsageQuota;
