import crypto from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { getDb } from "../db";
import {
  bolsaPropertyPromoters,
  bolsaScoringEvents,
  properties,
  users,
} from "../../drizzle/schema";
import {
  BOLSA_MAX_PROMOTERS_PER_PROPERTY,
  BOLSA_REF_PREFIX,
  BOLSA_SCORING_POINTS,
  LEY_527_BOLSA_TERMS_SUMMARY,
  LEY_527_BOLSA_TERMS_VERSION,
  isBolsaRefCode,
  type BolsaScoringEventType,
} from "../../shared/bolsaAgreement";
import { getUserEffectiveEntitlements } from "./planEntitlements";

const ADVISORY_LOCK_NAMESPACE = 704000000;

export interface PropertyBolsaMyEnrollment {
  enrollmentId: number;
  refCode: string;
  sharePath: string;
  pointsTotal: number;
  validClicksCount: number;
  deepInteractionsCount: number;
  scheduledVisitsCount: number;
  termsAcceptedAt: string;
  termsVersion: string;
}

export interface PropertyBolsaSlotsSummary {
  propertyId: number;
  bolsaEnabled: boolean;
  maxPromoters: number;
  activePromotersCount: number;
  slotsRemaining: number;
  isFull: boolean;
  isOwner: boolean;
  myEnrollment: PropertyBolsaMyEnrollment | null;
}

export interface ResolvedBolsaPromoter {
  enrollmentId: number;
  propertyId: number;
  refCode: string;
  promoterUserId: number;
  promoterName: string;
  promoterSubdomain: string | null;
  promoterLogoUrl: string | null;
  promoterThemeConfig: unknown;
  promoterActiveTools: unknown;
  pointsTotal: number;
}

const BOT_UA_PATTERNS = [
  /googlebot/i,
  /bingbot/i,
  /slurp/i,
  /duckduckbot/i,
  /baiduspider/i,
  /yandex/i,
  /semrush/i,
  /ahrefs/i,
  /mj12bot/i,
  /\bcurl\//i,
  /\bwget\//i,
  /python-requests/i,
  /\baxios\//i,
  /node-fetch/i,
  /go-http-client/i,
  /headlesschrome/i,
  /phantomjs/i,
  /facebookexternalhit/i,
  /telegrambot/i,
  /slackbot/i,
];

export function isLikelyBotUserAgent(ua?: string | null): boolean {
  const raw = String(ua || "").trim();
  if (!raw) return false;
  if (BOT_UA_PATTERNS.some((re) => re.test(raw))) return true;
  if (/whatsapp\//i.test(raw) && !/mozilla\//i.test(raw)) return true;
  return false;
}

export function computeBolsaTermsHash(
  propertyId: number,
  userId: number,
  version: string = LEY_527_BOLSA_TERMS_VERSION,
): string {
  return crypto
    .createHash("sha256")
    .update(`${version}|${propertyId}|${userId}|${LEY_527_BOLSA_TERMS_SUMMARY}`)
    .digest("hex");
}

export function getBogotaDayKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function buildVisitorFingerprintHash(input: {
  ip?: string | null;
  userAgent?: string | null;
  visitorSessionId?: string | null;
}): string {
  const raw = `${String(input.ip || "noip").trim()}|${String(input.userAgent || "noua").trim()}|${String(input.visitorSessionId || "").trim()}`;
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function buildScoringDedupKey(input: {
  enrollmentId: number;
  eventType: BolsaScoringEventType;
  fingerprintHash?: string | null;
  dayKey?: string | null;
  solicitudId?: number | null;
}): string {
  const basis =
    input.eventType === "scheduled_visit" && input.solicitudId != null
      ? `visit|${input.enrollmentId}|${input.solicitudId}`
      : `${input.eventType}|${input.enrollmentId}|${input.fingerprintHash || "anon"}|${input.dayKey || getBogotaDayKey()}`;
  return crypto.createHash("sha256").update(basis).digest("hex");
}

export function generateBolsaRefCode(propertyId: number): string {
  const rand = crypto.randomBytes(5).toString("hex").toUpperCase();
  return `${BOLSA_REF_PREFIX}${propertyId}-${rand}`;
}

export async function getBolsaSlotsSummaryForProperties(
  propertyIds: number[],
  currentUserId?: number | null,
  dbOverride?: any,
): Promise<Record<number, PropertyBolsaSlotsSummary>> {
  const cleanIds = Array.from(
    new Set(propertyIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)),
  );
  if (cleanIds.length === 0) return {};

  const db = dbOverride ?? (await getDb());
  if (!db) return {};

  try {
    const [propRows, promoterRows] = await Promise.all([
      db
        .select({
          id: properties.id,
          bolsaEnabled: properties.bolsaEnabled,
          agentId: properties.agentId,
        })
        .from(properties)
        .where(inArray(properties.id, cleanIds)),
      db
        .select({
          id: bolsaPropertyPromoters.id,
          propertyId: bolsaPropertyPromoters.propertyId,
          promoterUserId: bolsaPropertyPromoters.promoterUserId,
          refCode: bolsaPropertyPromoters.refCode,
          pointsTotal: bolsaPropertyPromoters.pointsTotal,
          validClicksCount: bolsaPropertyPromoters.validClicksCount,
          deepInteractionsCount: bolsaPropertyPromoters.deepInteractionsCount,
          scheduledVisitsCount: bolsaPropertyPromoters.scheduledVisitsCount,
          termsAcceptedAt: bolsaPropertyPromoters.termsAcceptedAt,
          termsVersion: bolsaPropertyPromoters.termsVersion,
        })
        .from(bolsaPropertyPromoters)
        .where(
          and(
            inArray(bolsaPropertyPromoters.propertyId, cleanIds),
            eq(bolsaPropertyPromoters.status, "active"),
          ),
        ),
    ]);

    const byProp = new Map<number, typeof promoterRows>();
    for (const row of promoterRows || []) {
      const pid = Number(row.propertyId);
      const list = byProp.get(pid) || [];
      list.push(row);
      byProp.set(pid, list);
    }

    const out: Record<number, PropertyBolsaSlotsSummary> = {};
    for (const prop of propRows || []) {
      const pid = Number(prop.id);
      const list = byProp.get(pid) || [];
      const activePromotersCount = list.length;
      const slotsRemaining = Math.max(0, BOLSA_MAX_PROMOTERS_PER_PROPERTY - activePromotersCount);
      const mine =
        currentUserId != null
          ? list.find((r: any) => Number(r.promoterUserId) === Number(currentUserId))
          : undefined;

      out[pid] = {
        propertyId: pid,
        bolsaEnabled: prop.bolsaEnabled !== false,
        maxPromoters: BOLSA_MAX_PROMOTERS_PER_PROPERTY,
        activePromotersCount,
        slotsRemaining,
        isFull: slotsRemaining === 0,
        isOwner:
          currentUserId != null &&
          prop.agentId != null &&
          Number(prop.agentId) === Number(currentUserId),
        myEnrollment: mine
          ? {
              enrollmentId: Number(mine.id),
              refCode: mine.refCode,
              sharePath: `/property/${pid}?ref=${mine.refCode}`,
              pointsTotal: Number(mine.pointsTotal || 0),
              validClicksCount: Number(mine.validClicksCount || 0),
              deepInteractionsCount: Number(mine.deepInteractionsCount || 0),
              scheduledVisitsCount: Number(mine.scheduledVisitsCount || 0),
              termsAcceptedAt:
                mine.termsAcceptedAt instanceof Date
                  ? mine.termsAcceptedAt.toISOString()
                  : String(mine.termsAcceptedAt || ""),
              termsVersion: String(mine.termsVersion || LEY_527_BOLSA_TERMS_VERSION),
            }
          : null,
      };
    }

    return out;
  } catch {
    return {};
  }
}

export async function joinPropertyBolsaAtomic(input: {
  propertyId: number;
  userId: number;
  userRole?: string;
  termsAccepted: boolean;
  ip?: string | null;
  userAgent?: string | null;
  dbOverride?: any;
  entitlementsOverride?: {
    isAdmin: boolean;
    plan: { name: string; bolsaPromoterLimit: number };
  };
}) {
  if (input.termsAccepted !== true) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Debes aceptar electrónicamente las condiciones de reparto (40/10/10/40 · Ley 527 de 1999) antes de recibir tu enlace de Bolsa Colaborativa.",
    });
  }

  const db = input.dbOverride ?? (await getDb());
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible." });
  }

  const ent =
    input.entitlementsOverride ?? (await getUserEffectiveEntitlements(input.userId, input.userRole));

  const runJoin = async (tx: any) => {
    // Bloqueo atómico transaccional por inmueble para impedir sobrecupo concurrente (> 7)
    if (typeof tx.execute === "function") {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_NAMESPACE + Number(input.propertyId)})`,
      );
    }

    const propRows = await tx
      .select({
        id: properties.id,
        name: properties.name,
        agentId: properties.agentId,
        available: properties.available,
        bolsaEnabled: properties.bolsaEnabled,
      })
      .from(properties)
      .where(eq(properties.id, input.propertyId))
      .limit(1);

    const prop = propRows?.[0];
    if (!prop) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Inmueble no encontrado." });
    }
    if (prop.available === false) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Este inmueble ya no está disponible para promoción en Bolsa Colaborativa.",
      });
    }
    if (prop.bolsaEnabled === false) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "El captador aún no ha habilitado este inmueble para la Bolsa Colaborativa.",
      });
    }
    if (prop.agentId != null && Number(prop.agentId) === Number(input.userId)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Ya eres el captador oficial de este inmueble (conservas el 40 % captación en cruces colaborativos).",
      });
    }

    const activeOnPropertyRows = await tx
      .select()
      .from(bolsaPropertyPromoters)
      .where(
        and(
          eq(bolsaPropertyPromoters.propertyId, input.propertyId),
          eq(bolsaPropertyPromoters.status, "active"),
        ),
      );

    const existingMine = (activeOnPropertyRows || []).find(
      (r: any) => Number(r.promoterUserId) === Number(input.userId),
    );
    if (existingMine) {
      const count = activeOnPropertyRows.length;
      return {
        alreadyEnrolled: true,
        enrollment: existingMine,
        sharePath: `/property/${input.propertyId}?ref=${existingMine.refCode}`,
        activePromotersCount: count,
        slotsRemaining: Math.max(0, BOLSA_MAX_PROMOTERS_PER_PROPERTY - count),
        maxPromoters: BOLSA_MAX_PROMOTERS_PER_PROPERTY,
      };
    }

    const activeOnProperty = (activeOnPropertyRows || []).length;
    if (activeOnProperty >= BOLSA_MAX_PROMOTERS_PER_PROPERTY) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "Cupos completos (7/7): este inmueble ya alcanzó el máximo de 7 agentes promotores en la Bolsa Colaborativa.",
      });
    }

    if (!ent.isAdmin) {
      const userActiveRows = await tx
        .select({ id: bolsaPropertyPromoters.id })
        .from(bolsaPropertyPromoters)
        .where(
          and(
            eq(bolsaPropertyPromoters.promoterUserId, input.userId),
            eq(bolsaPropertyPromoters.status, "active"),
          ),
        );
      const userActiveCount = (userActiveRows || []).length;
      if (userActiveCount >= ent.plan.bolsaPromoterLimit) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `Alcanzaste el tope de tu plan (${ent.plan.name}): máximo ${ent.plan.bolsaPromoterLimit} inmuebles como promotor en Bolsa Colaborativa. Mejora tu plan en /planes.`,
        });
      }
    }

    const refCode = generateBolsaRefCode(input.propertyId);
    const termsHashSha256 = computeBolsaTermsHash(
      input.propertyId,
      input.userId,
      LEY_527_BOLSA_TERMS_VERSION,
    );
    const now = new Date();
    const inserted = await tx
      .insert(bolsaPropertyPromoters)
      .values({
        propertyId: input.propertyId,
        promoterUserId: input.userId,
        refCode,
        status: "active",
        pointsTotal: 0,
        validClicksCount: 0,
        deepInteractionsCount: 0,
        scheduledVisitsCount: 0,
        termsAcceptedAt: now,
        termsIp: input.ip ? String(input.ip).slice(0, 64) : null,
        termsUserAgent: input.userAgent ? String(input.userAgent).slice(0, 500) : null,
        termsVersion: LEY_527_BOLSA_TERMS_VERSION,
        termsHashSha256,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const enrollment = inserted?.[0];
    const nextCount = activeOnProperty + 1;
    return {
      alreadyEnrolled: false,
      enrollment,
      sharePath: `/property/${input.propertyId}?ref=${refCode}`,
      activePromotersCount: nextCount,
      slotsRemaining: Math.max(0, BOLSA_MAX_PROMOTERS_PER_PROPERTY - nextCount),
      maxPromoters: BOLSA_MAX_PROMOTERS_PER_PROPERTY,
    };
  };

  if (typeof db.transaction === "function") {
    return await db.transaction(runJoin);
  }
  return await runJoin(db);
}

export async function resolveBolsaPromoterByRefCode(
  refCode: string,
  expectedPropertyId?: number | null,
  dbOverride?: any,
): Promise<ResolvedBolsaPromoter | null> {
  const cleanCode = String(refCode || "").trim();
  if (!isBolsaRefCode(cleanCode)) return null;

  const db = dbOverride ?? (await getDb());
  if (!db) return null;

  try {
    const rows = await db
      .select({
        enrollmentId: bolsaPropertyPromoters.id,
        propertyId: bolsaPropertyPromoters.propertyId,
        refCode: bolsaPropertyPromoters.refCode,
        status: bolsaPropertyPromoters.status,
        promoterUserId: bolsaPropertyPromoters.promoterUserId,
        pointsTotal: bolsaPropertyPromoters.pointsTotal,
        promoterName: users.name,
        promoterSubdomain: users.subdomain,
        promoterLogoUrl: users.customLogoUrl,
        promoterThemeConfig: users.themeConfig,
        promoterActiveTools: users.activeTools,
      })
      .from(bolsaPropertyPromoters)
      .innerJoin(users, eq(users.id, bolsaPropertyPromoters.promoterUserId))
      .where(
        and(
          eq(bolsaPropertyPromoters.refCode, cleanCode),
          eq(bolsaPropertyPromoters.status, "active"),
        ),
      )
      .limit(1);

    const row = rows?.[0];
    if (!row) return null;
    if (
      expectedPropertyId != null &&
      Number(row.propertyId) !== Number(expectedPropertyId)
    ) {
      return null;
    }

    return {
      enrollmentId: Number(row.enrollmentId),
      propertyId: Number(row.propertyId),
      refCode: row.refCode,
      promoterUserId: Number(row.promoterUserId),
      promoterName: row.promoterName || `Agente Promotor #${row.promoterUserId}`,
      promoterSubdomain: row.promoterSubdomain ?? null,
      promoterLogoUrl: row.promoterLogoUrl ?? null,
      promoterThemeConfig: row.promoterThemeConfig ?? null,
      promoterActiveTools: row.promoterActiveTools ?? null,
      pointsTotal: Number(row.pointsTotal || 0),
    };
  } catch {
    return null;
  }
}

export async function recordBolsaScoringEvent(input: {
  refCode: string;
  eventType: BolsaScoringEventType;
  ip?: string | null;
  userAgent?: string | null;
  visitorSessionId?: string | null;
  viewerUserId?: number | null;
  solicitudId?: number | null;
  metadata?: Record<string, unknown>;
  dbOverride?: any;
}) {
  if (!isBolsaRefCode(input.refCode)) {
    return { recorded: false, deduplicated: false, pointsAwarded: 0, reason: "invalid_ref" };
  }
  if (input.eventType !== "scheduled_visit" && isLikelyBotUserAgent(input.userAgent)) {
    return { recorded: false, deduplicated: false, pointsAwarded: 0, reason: "bot_filtered" };
  }

  const db = input.dbOverride ?? (await getDb());
  if (!db) {
    return { recorded: false, deduplicated: false, pointsAwarded: 0, reason: "db_unavailable" };
  }

  const resolved = await resolveBolsaPromoterByRefCode(input.refCode, null, db);
  if (!resolved) {
    return { recorded: false, deduplicated: false, pointsAwarded: 0, reason: "ref_not_found" };
  }

  if (
    input.eventType !== "scheduled_visit" &&
    input.viewerUserId != null &&
    Number(input.viewerUserId) === resolved.promoterUserId
  ) {
    return { recorded: false, deduplicated: false, pointsAwarded: 0, reason: "self_click_blocked" };
  }

  const points = BOLSA_SCORING_POINTS[input.eventType];
  const fingerprintHash = buildVisitorFingerprintHash({
    ip: input.ip,
    userAgent: input.userAgent,
    visitorSessionId: input.visitorSessionId,
  });
  const dayKey = getBogotaDayKey();
  const dedupKey = buildScoringDedupKey({
    enrollmentId: resolved.enrollmentId,
    eventType: input.eventType,
    fingerprintHash,
    dayKey,
    solicitudId: input.solicitudId ?? null,
  });

  const insertBuilder = db
    .insert(bolsaScoringEvents)
    .values({
      enrollmentId: resolved.enrollmentId,
      propertyId: resolved.propertyId,
      promoterUserId: resolved.promoterUserId,
      eventType: input.eventType,
      points,
      dedupKey,
      visitorFingerprintHash: fingerprintHash,
      visitorIp: input.ip ? String(input.ip).slice(0, 64) : null,
      visitorUserAgent: input.userAgent ? String(input.userAgent).slice(0, 500) : null,
      solicitudId: input.solicitudId ?? null,
      metadata: input.metadata || {},
    })
    .onConflictDoNothing({ target: bolsaScoringEvents.dedupKey })
    .returning({ id: bolsaScoringEvents.id });

  const inserted = await insertBuilder;
  if (!inserted || inserted.length === 0) {
    return {
      recorded: false,
      deduplicated: true,
      pointsAwarded: 0,
      enrollmentId: resolved.enrollmentId,
      promoterUserId: resolved.promoterUserId,
    };
  }

  const updateFields: Record<string, any> = {
    pointsTotal: sql`${bolsaPropertyPromoters.pointsTotal} + ${points}`,
    updatedAt: new Date(),
  };
  if (input.eventType === "valid_click") {
    updateFields.validClicksCount = sql`${bolsaPropertyPromoters.validClicksCount} + 1`;
  } else if (input.eventType === "deep_interaction") {
    updateFields.deepInteractionsCount = sql`${bolsaPropertyPromoters.deepInteractionsCount} + 1`;
  } else if (input.eventType === "scheduled_visit") {
    updateFields.scheduledVisitsCount = sql`${bolsaPropertyPromoters.scheduledVisitsCount} + 1`;
  }

  await db
    .update(bolsaPropertyPromoters)
    .set(updateFields)
    .where(eq(bolsaPropertyPromoters.id, resolved.enrollmentId));

  await db
    .update(users)
    .set({ vPoints: sql`COALESCE(${users.vPoints}, 0) + ${points}` })
    .where(eq(users.id, resolved.promoterUserId));

  return {
    recorded: true,
    deduplicated: false,
    pointsAwarded: points,
    enrollmentId: resolved.enrollmentId,
    promoterUserId: resolved.promoterUserId,
    propertyId: resolved.propertyId,
  };
}

export async function toggleOwnPropertyBolsaEnabled(input: {
  userId: number;
  userRole?: string;
  propertyId: number;
  enabled: boolean;
  dbOverride?: any;
  entitlementsOverride?: {
    isAdmin: boolean;
    plan: { name: string; bolsaOwnPropertiesLimit: number };
  };
}) {
  const db = input.dbOverride ?? (await getDb());
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible." });
  }

  const propRows = await db
    .select({
      id: properties.id,
      agentId: properties.agentId,
      bolsaEnabled: properties.bolsaEnabled,
    })
    .from(properties)
    .where(eq(properties.id, input.propertyId))
    .limit(1);

  const prop = propRows?.[0];
  if (!prop) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Inmueble no encontrado." });
  }

  const isAdmin = input.userRole === "admin";
  if (!isAdmin && Number(prop.agentId) !== Number(input.userId)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Solo el captador propietario puede habilitar o pausar la Bolsa de este inmueble.",
    });
  }

  if (input.enabled) {
    const ent =
      input.entitlementsOverride ?? (await getUserEffectiveEntitlements(input.userId, input.userRole));
    if (!ent.isAdmin) {
      if (ent.plan.bolsaOwnPropertiesLimit <= 0) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Tu plan actual (Vecy Semilla) permite ser promotor en hasta 5 inmuebles, pero no subir inmuebles propios a la Bolsa Colaborativa. Mejora a Vecy Agente Pro en /planes.",
        });
      }
      const enabledRows = await db
        .select({ id: properties.id })
        .from(properties)
        .where(
          and(
            eq(properties.agentId, input.userId),
            eq(properties.available, true),
            eq(properties.bolsaEnabled, true),
            ne(properties.id, input.propertyId),
          ),
        );
      if ((enabledRows || []).length >= ent.plan.bolsaOwnPropertiesLimit) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `Alcanzaste el límite de tu plan (${ent.plan.name}): máximo ${ent.plan.bolsaOwnPropertiesLimit} inmuebles propios activos en Bolsa Colaborativa.`,
        });
      }
    }
  }

  await db
    .update(properties)
    .set({ bolsaEnabled: input.enabled, updatedAt: new Date() })
    .where(eq(properties.id, input.propertyId));

  return {
    propertyId: input.propertyId,
    bolsaEnabled: input.enabled,
  };
}

export async function getPromoterBolsaDashboard(userId: number, userRole?: string) {
  const db = await getDb();
  const ent = await getUserEffectiveEntitlements(userId, userRole);

  if (!db) {
    return {
      quotas: {
        planCode: ent.plan.code,
        planName: ent.plan.name,
        promoterLimit: ent.isAdmin ? -1 : ent.plan.bolsaPromoterLimit,
        promoterUsed: 0,
        ownPropertiesLimit: ent.isAdmin ? -1 : ent.plan.bolsaOwnPropertiesLimit,
        ownPropertiesUsed: 0,
      },
      items: [],
      recentEvents: [],
    };
  }

  const [myRows, ownBolsaRows, recentEventRows] = await Promise.all([
    db
      .select({
        enrollmentId: bolsaPropertyPromoters.id,
        propertyId: bolsaPropertyPromoters.propertyId,
        refCode: bolsaPropertyPromoters.refCode,
        status: bolsaPropertyPromoters.status,
        pointsTotal: bolsaPropertyPromoters.pointsTotal,
        validClicksCount: bolsaPropertyPromoters.validClicksCount,
        deepInteractionsCount: bolsaPropertyPromoters.deepInteractionsCount,
        scheduledVisitsCount: bolsaPropertyPromoters.scheduledVisitsCount,
        termsAcceptedAt: bolsaPropertyPromoters.termsAcceptedAt,
        termsVersion: bolsaPropertyPromoters.termsVersion,
        propertyName: properties.name,
        propertyZone: properties.zone,
        propertyCity: properties.city,
        propertyPrice: properties.price,
        propertyTransactionType: properties.transactionType,
        propertyType: properties.propertyType,
        propertyAvailable: properties.available,
        propertyBolsaEnabled: properties.bolsaEnabled,
      })
      .from(bolsaPropertyPromoters)
      .innerJoin(properties, eq(properties.id, bolsaPropertyPromoters.propertyId))
      .where(eq(bolsaPropertyPromoters.promoterUserId, userId))
      .orderBy(desc(bolsaPropertyPromoters.createdAt)),
    db
      .select({ id: properties.id })
      .from(properties)
      .where(
        and(
          eq(properties.agentId, userId),
          eq(properties.available, true),
          eq(properties.bolsaEnabled, true),
        ),
      ),
    db
      .select({
        id: bolsaScoringEvents.id,
        propertyId: bolsaScoringEvents.propertyId,
        eventType: bolsaScoringEvents.eventType,
        points: bolsaScoringEvents.points,
        createdAt: bolsaScoringEvents.createdAt,
      })
      .from(bolsaScoringEvents)
      .where(eq(bolsaScoringEvents.promoterUserId, userId))
      .orderBy(desc(bolsaScoringEvents.createdAt))
      .limit(20),
  ]);

  const propIds = Array.from(new Set((myRows || []).map((r) => Number(r.propertyId))));
  let propTotals = new Map<number, { count: number; pointsSum: number }>();

  if (propIds.length > 0) {
    const peerRows = await db
      .select({
        propertyId: bolsaPropertyPromoters.propertyId,
        pointsTotal: bolsaPropertyPromoters.pointsTotal,
      })
      .from(bolsaPropertyPromoters)
      .where(
        and(
          inArray(bolsaPropertyPromoters.propertyId, propIds),
          eq(bolsaPropertyPromoters.status, "active"),
        ),
      );
    for (const peer of peerRows || []) {
      const pid = Number(peer.propertyId);
      const curr = propTotals.get(pid) || { count: 0, pointsSum: 0 };
      curr.count += 1;
      curr.pointsSum += Number(peer.pointsTotal || 0);
      propTotals.set(pid, curr);
    }
  }

  const items = (myRows || []).map((row) => {
    const totals = propTotals.get(Number(row.propertyId)) || { count: 1, pointsSum: Number(row.pointsTotal || 0) };
    const myPoints = Number(row.pointsTotal || 0);
    const estimatedShareOfTenPct =
      totals.pointsSum > 0
        ? Number(((myPoints / totals.pointsSum) * 100).toFixed(2))
        : Number((100 / Math.max(1, totals.count)).toFixed(2));
    return {
      enrollmentId: Number(row.enrollmentId),
      propertyId: Number(row.propertyId),
      refCode: row.refCode,
      sharePath: `/property/${row.propertyId}?ref=${row.refCode}`,
      status: row.status,
      pointsTotal: myPoints,
      validClicksCount: Number(row.validClicksCount || 0),
      deepInteractionsCount: Number(row.deepInteractionsCount || 0),
      scheduledVisitsCount: Number(row.scheduledVisitsCount || 0),
      termsAcceptedAt:
        row.termsAcceptedAt instanceof Date
          ? row.termsAcceptedAt.toISOString()
          : String(row.termsAcceptedAt || ""),
      termsVersion: row.termsVersion,
      propertyTitle: row.propertyName,
      propertyZone: row.propertyZone,
      propertyCity: row.propertyCity || "Bogotá",
      propertyPrice: Number(row.propertyPrice || 0),
      propertyTransactionType: row.propertyTransactionType,
      propertyType: row.propertyType,
      activePromotersCount: totals.count,
      slotsRemaining: Math.max(0, BOLSA_MAX_PROMOTERS_PER_PROPERTY - totals.count),
      maxPromoters: BOLSA_MAX_PROMOTERS_PER_PROPERTY,
      propertyTotalPoints: totals.pointsSum,
      estimatedShareOfTenPct,
    };
  });

  const activeMine = items.filter((i) => i.status === "active").length;

  return {
    quotas: {
      planCode: ent.plan.code,
      planName: ent.plan.name,
      promoterLimit: ent.isAdmin ? -1 : ent.plan.bolsaPromoterLimit,
      promoterUsed: activeMine,
      ownPropertiesLimit: ent.isAdmin ? -1 : ent.plan.bolsaOwnPropertiesLimit,
      ownPropertiesUsed: (ownBolsaRows || []).length,
    },
    items,
    recentEvents: (recentEventRows || []).map((ev) => ({
      id: Number(ev.id),
      propertyId: Number(ev.propertyId),
      eventType: ev.eventType,
      points: Number(ev.points),
      createdAt: ev.createdAt instanceof Date ? ev.createdAt.toISOString() : String(ev.createdAt),
    })),
  };
}
