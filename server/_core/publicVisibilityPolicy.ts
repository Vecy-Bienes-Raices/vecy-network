import { inArray, sql } from "drizzle-orm";
import { properties, requirements, users, userSubscriptions } from "../../drizzle/schema";

export const CATALOG_FRESHNESS_DAYS = 15;
const millisecondsPerDay = 24 * 60 * 60 * 1000;

type StorePublicationTable = typeof properties | typeof requirements;
type StorePublicationDates = {
  fechaUltimaPublicacion?: Date | string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
};

function storePublicationCutoff(now: Date): Date {
  return new Date(now.getTime() - CATALOG_FRESHNESS_DAYS * millisecondsPerDay);
}

export function storePublicationDateSql(table: StorePublicationTable) {
  return sql`COALESCE(${table.fechaUltimaPublicacion}, ${table.updatedAt}, ${table.createdAt})`;
}

export function storePublicationWithinWindowSql(table: StorePublicationTable, now: Date) {
  return sql`${storePublicationDateSql(table)} >= ${storePublicationCutoff(now).toISOString()}::timestamp`;
}

export function isStorePublicationCurrent(record: StorePublicationDates, now: Date): boolean {
  const published = record.fechaUltimaPublicacion ?? record.updatedAt ?? record.createdAt;
  return published != null && new Date(published).getTime() >= storePublicationCutoff(now).getTime();
}

export interface FilterStoreSnapshotsOptions<T> {
  visibilityCtx?: PublicVisibilityContext;
  isGroupCleanLinkAuthorized?: (snapshot: T) => boolean;
  getFallbackCandidate?: (snapshot: T) => PublicPropertyCandidate | PublicRequirementCandidate | null;
}

export async function filterCurrentStoreSnapshots<T extends { publishedAt?: string }>(
  db: any,
  table: StorePublicationTable,
  snapshots: T[],
  getId: (snapshot: T) => number,
  now: Date,
  options?: FilterStoreSnapshotsOptions<T>,
): Promise<T[]> {
  if (snapshots.length === 0) return snapshots;

  const visibilityCtx = options?.visibilityCtx ?? await loadPublicVisibilityContext(db, now);

  // Una ficha vinculada conserva la vigencia de su publicación. Una ficha que solo
  // existe en la Bolsa usa la fecha de aprobación que la hizo pública.
  const rows: Array<StorePublicationDates & PublicPropertyCandidate & PublicRequirementCandidate & { id: number }> = await db.select({
    id: table.id,
    fechaUltimaPublicacion: table.fechaUltimaPublicacion,
    updatedAt: table.updatedAt,
    createdAt: table.createdAt,
    ...(table === properties ? {
      available: properties.available,
      republishToVecyStore: properties.republishToVecyStore,
      visibilityScope: properties.visibilityScope,
      agentId: properties.agentId,
      origenTipo: properties.origenTipo,
      origenId: properties.origenId,
      origenNombre: properties.origenNombre,
      canonicalExternalId: properties.canonicalExternalId,
      standByDirectoVecy: properties.standByDirectoVecy,
    } : {
      status: requirements.status,
      publishToReqStore: requirements.publishToReqStore,
      origenTipo: requirements.origenTipo,
      origenId: requirements.origenId,
      origenNombre: requirements.origenNombre,
      userId: requirements.userId,
    }),
  }).from(table).where(inArray(table.id, snapshots.map(getId)));
  const datesById = new Map(rows.map(row => [row.id, row]));
  return snapshots.filter(snapshot => {
    const row = datesById.get(getId(snapshot));
    const hasExplicitRowDates = Boolean(
      row && (row.fechaUltimaPublicacion != null || row.updatedAt != null || row.createdAt != null),
    );
    const isCurrentSnapshot = row
      ? (hasExplicitRowDates
          ? isStorePublicationCurrent(row, now)
          : snapshot.publishedAt != null
            ? isStorePublicationCurrent({ createdAt: snapshot.publishedAt }, now)
            : true)
      : isStorePublicationCurrent({ createdAt: snapshot.publishedAt }, now);

    if (table === properties) {
      const isGroupLinkAllowed = Boolean(options?.isGroupCleanLinkAuthorized?.(snapshot));
      if (row) {
        if (!isPropertyEnabledForPublicStore(row)) return false;
        if (!isCurrentSnapshot) return false;
        if (isGroupLinkAllowed) return true;
        if (isPropertyPubliclyVisible(row, visibilityCtx)) return true;
        if (row.agentId == null && !isGroupOrWhatsAppExtractedRecord(row) && options?.getFallbackCandidate) {
          const fallback = options.getFallbackCandidate(snapshot) as PublicPropertyCandidate | null;
          return fallback ? isPropertyPubliclyVisible(fallback, visibilityCtx) : false;
        }
        return false;
      }

      if ((snapshot as any)?.intakeChannel === "grupo1_vitrina_auto") return false;
      if (!isCurrentSnapshot) return false;
      if (isGroupLinkAllowed) return true;
      if (options?.getFallbackCandidate) {
        const fallback = options.getFallbackCandidate(snapshot) as PublicPropertyCandidate | null;
        return fallback ? isPropertyPubliclyVisible(fallback, visibilityCtx) : false;
      }
      return false;
    }

    if (row) {
      if (!isCurrentSnapshot) return false;
      return isRequirementPubliclyVisible(row, visibilityCtx);
    }

    if (!isCurrentSnapshot) return false;
    if (options?.getFallbackCandidate) {
      const fallback = options.getFallbackCandidate(snapshot) as PublicRequirementCandidate | null;
      return fallback ? isRequirementPubliclyVisible(fallback, visibilityCtx) : false;
    }
    return false;
  });
}

export const RECOMMENDED_PUBLIC_PLAN_CODE = "inmobiliaria_growth" as const;
export const PUBLIC_STORE_ELIGIBLE_PLAN_CODES = new Set<string>([
  "agente_pro",
  RECOMMENDED_PUBLIC_PLAN_CODE,
  "elite_ia",
]);

export interface PublicVisibilityUserRecord {
  id: number;
  role: string | null;
  planCode: string | null;
  subscriptionStatus: string | null;
}

export interface PublicVisibilityContext {
  usersById: Map<number, PublicVisibilityUserRecord>;
  activeRecommendedUserIds: Set<number>;
  usersWithSubHistory: Set<number>;
  now: Date;
}

export interface GroupOriginLike {
  origenTipo?: string | null;
  origenId?: string | null;
  origenNombre?: string | null;
}

export interface PublicPropertyCandidate extends GroupOriginLike {
  agentId?: number | null;
  canonicalExternalId?: string | null;
  standByDirectoVecy?: boolean | null;
  available?: boolean | null;
  republishToVecyStore?: boolean | null;
  visibilityScope?: string | null;
}

export interface PublicRequirementCandidate extends GroupOriginLike {
  userId?: number | null;
  canonicalExternalId?: string | null;
  status?: string | null;
  publishToReqStore?: boolean | null;
}

export function isGroupOrWhatsAppExtractedRecord(record: GroupOriginLike): boolean {
  const origenTipo = String(record.origenTipo || "").trim().toLowerCase();
  const origenId = String(record.origenId || "").trim().toLowerCase();

  if (origenId.endsWith("@g.us") || origenId.includes("@g.us")) {
    return true;
  }

  if (
    origenTipo === "grupo" ||
    origenTipo === "grupo_externo" ||
    origenTipo === "whatsapp_group" ||
    origenTipo === "whatsapp_grupo" ||
    origenTipo.startsWith("grupo_") ||
    origenTipo.startsWith("group") ||
    origenTipo.includes("_group") ||
    origenTipo.includes("grupo")
  ) {
    return true;
  }

  return false;
}

export function isVecyDirectCommercialRecord(
  record: {
    agentId?: number | null;
    userId?: number | null;
    origenTipo?: string | null;
    origenId?: string | null;
    origenNombre?: string | null;
    canonicalExternalId?: string | null;
    standByDirectoVecy?: boolean | null;
  },
  ctx: PublicVisibilityContext,
): boolean {
  if (isGroupOrWhatsAppExtractedRecord(record)) {
    return false;
  }

  if (record.standByDirectoVecy === true) {
    return true;
  }

  const canonical = String(record.canonicalExternalId || "").trim().toUpperCase();
  if (canonical.startsWith("VECY:")) {
    return true;
  }

  const ownerId = record.agentId ?? record.userId ?? null;
  if (typeof ownerId === "number" && ownerId > 0) {
    const owner = ctx.usersById.get(ownerId);
    if (owner && String(owner.role || "").toLowerCase() === "admin") {
      return true;
    }
    return false;
  }

  const origenTipo = String(record.origenTipo || "").trim().toLowerCase();
  if (origenTipo === "web_admin_unified") {
    return true;
  }

  return false;
}

export function hasRecommendedActivePlan(
  userId: number | null | undefined,
  ctx: PublicVisibilityContext,
): boolean {
  if (typeof userId !== "number" || !Number.isFinite(userId) || userId <= 0) {
    return false;
  }

  if (ctx.activeRecommendedUserIds.has(userId)) {
    return true;
  }

  // Si existen registros formales en userSubscriptions para este usuario y ninguno está activo/vigente,
  // no respaldar con el campo cached de users.
  if (ctx.usersWithSubHistory.has(userId)) {
    return false;
  }

  const user = ctx.usersById.get(userId);
  if (!user) return false;

  const planCode = String(user.planCode || "").trim().toLowerCase();
  const subStatus = String(user.subscriptionStatus || "").trim().toLowerCase();
  return PUBLIC_STORE_ELIGIBLE_PLAN_CODES.has(planCode) && subStatus === "active";
}

export function isPropertyEnabledForPublicStore(prop: PublicPropertyCandidate): boolean {
  return prop.available !== false && prop.republishToVecyStore !== false &&
    prop.visibilityScope !== "private" && prop.visibilityScope !== "agent_only";
}

export function isPropertyPubliclyVisible(
  prop: PublicPropertyCandidate,
  ctx: PublicVisibilityContext,
): boolean {
  if (!isPropertyEnabledForPublicStore(prop)) return false;
  if (isGroupOrWhatsAppExtractedRecord(prop)) return false;

  if (isVecyDirectCommercialRecord(prop, ctx)) return true;
  if (hasRecommendedActivePlan(prop.agentId ?? null, ctx)) return true;

  return false;
}

export function isRequirementPubliclyVisible(
  req: PublicRequirementCandidate,
  ctx: PublicVisibilityContext,
): boolean {
  if (req.status && req.status !== "active") return false;
  if (req.publishToReqStore === false) return false;
  if (isGroupOrWhatsAppExtractedRecord(req)) return false;

  if (isVecyDirectCommercialRecord(req, ctx)) return true;
  if (hasRecommendedActivePlan(req.userId ?? null, ctx)) return true;

  return false;
}

export async function loadPublicVisibilityContext(
  db: any,
  now: Date = new Date(),
): Promise<PublicVisibilityContext> {
  const usersById = new Map<number, PublicVisibilityUserRecord>();
  const activeRecommendedUserIds = new Set<number>();
  const usersWithSubHistory = new Set<number>();

  if (!db) {
    return { usersById, activeRecommendedUserIds, usersWithSubHistory, now };
  }

  try {
    const userRows = await db
      .select({
        id: users.id,
        role: users.role,
        planCode: users.planCode,
        subscriptionStatus: users.subscriptionStatus,
      })
      .from(users);

    for (const u of Array.isArray(userRows) ? userRows : []) {
      const id = Number(u?.id);
      if (!Number.isFinite(id) || id <= 0) continue;
      usersById.set(id, {
        id,
        role: u.role ?? null,
        planCode: u.planCode ?? null,
        subscriptionStatus: u.subscriptionStatus ?? null,
      });
    }
  } catch {
    // Fail-closed: mapa vacío
  }

  try {
    const subRows = await db
      .select({
        userId: userSubscriptions.userId,
        planCode: userSubscriptions.planCode,
        status: userSubscriptions.status,
        currentPeriodEnd: userSubscriptions.currentPeriodEnd,
      })
      .from(userSubscriptions);

    for (const sub of Array.isArray(subRows) ? subRows : []) {
      const uid = Number(sub?.userId);
      if (!Number.isFinite(uid) || uid <= 0) continue;
      usersWithSubHistory.add(uid);

      const status = String(sub.status || "").trim().toLowerCase();
      const planCode = String(sub.planCode || "").trim().toLowerCase();
      if (status !== "active" || !PUBLIC_STORE_ELIGIBLE_PLAN_CODES.has(planCode)) {
        continue;
      }

      if (sub.currentPeriodEnd) {
        const endDate = new Date(sub.currentPeriodEnd);
        if (!Number.isNaN(endDate.getTime()) && endDate.getTime() < now.getTime()) {
          continue;
        }
      }

      activeRecommendedUserIds.add(uid);
    }
  } catch {
    // Fail-closed: set vacío
  }

  return { usersById, activeRecommendedUserIds, usersWithSubHistory, now };
}

export async function isPropertyPubliclyVisibleInDb(
  db: any,
  prop: PublicPropertyCandidate,
  now: Date = new Date(),
): Promise<boolean> {
  const ctx = await loadPublicVisibilityContext(db, now);
  return isPropertyPubliclyVisible(prop, ctx);
}
