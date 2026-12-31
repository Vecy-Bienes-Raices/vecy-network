import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, like, sql } from "drizzle-orm";
import { pendingSessions, propertyPublicationHistory } from "../../../drizzle/schema";
import { resolveOfficialVecyGroupKey, VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { getDb } from "../../db";

const publicationPrefix = "group1-publication:";
const auditPrefix = "group1-match-audit:";
const dayMs = 86_400_000;

type ListingSource = { id: number; origenId?: string | null; fechaUltimaPublicacion?: Date | null; createdAt?: Date | null };

export type Group1MatchStatus = "no_match" | "no_recipient" | "duplicate" | "in_progress" |
  "unavailable" | "failed" | "sent" | "partial" | "matching_error";

export type Group1MatchAudit = {
  listingId: number;
  kind: "offer" | "requirement";
  source: "group1" | "external";
  status: Group1MatchStatus;
  matchIds: number[];
  sentCount: number;
};

function publicationKey(isProperty: boolean, id: number) {
  return `${publicationPrefix}${isProperty ? "offer" : "requirement"}:${id}`;
}

export async function rememberGroup1Publication(
  isProperty: boolean,
  listing: ListingSource,
  publisher?: {
    publisherJid?: string | null;
    publisherName?: string | null;
    waMessageId?: string | null;
    messageSnippet?: string | null;
  },
): Promise<void> {
  if (resolveOfficialVecyGroupKey(listing.origenId ?? undefined) !== "grupo1" || process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) throw new Error("PostgreSQL no disponible");
    const publishedAt = listing.fechaUltimaPublicacion ?? listing.createdAt ?? new Date();
    const cleanJid = typeof publisher?.publisherJid === "string" ? publisher.publisherJid.trim() : "";
    const cleanName = typeof publisher?.publisherName === "string" ? publisher.publisherName.trim() : "";
    const cleanWaMsgId = typeof publisher?.waMessageId === "string" ? publisher.waMessageId.trim() : "";
    const cleanSnippet = typeof publisher?.messageSnippet === "string" ? publisher.messageSnippet.trim().slice(0, 160) : "";
    const sessionData: Record<string, any> = { groupId: listing.origenId };
    if (cleanJid) sessionData.publisherJid = cleanJid;
    if (cleanName) sessionData.publisherName = cleanName;
    if (cleanWaMsgId) sessionData.waMessageId = cleanWaMsgId;
    if (cleanSnippet) sessionData.messageSnippet = cleanSnippet;
    const jid = `${publicationKey(isProperty, listing.id)}:${publishedAt.toISOString()}`;
    await db
      .insert(pendingSessions)
      .values({ jid, sessionData, updatedAt: publishedAt })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: sql`COALESCE(${pendingSessions.sessionData}, '{}'::jsonb) || ${JSON.stringify(sessionData)}::jsonb`,
          updatedAt: publishedAt,
        },
      });
  } catch {
    console.warn("[Grupo 1] No se pudo conservar la procedencia de una publicación");
  }
}

export async function hasRecentGroup1Publication(isProperty: boolean, listing: ListingSource): Promise<boolean> {
  if (resolveOfficialVecyGroupKey(listing.origenId ?? undefined) === "grupo1") return true;
  if (process.env.NODE_ENV === "test") return false;
  const db = await getDb();
  if (!db) return false;
  const cutoff = new Date(Date.now() - 15 * dayMs);
  const [source] = await db.select({ key: pendingSessions.jid }).from(pendingSessions).where(and(
    like(pendingSessions.jid, `${publicationKey(isProperty, listing.id)}:%`),
    gte(pendingSessions.updatedAt, cutoff),
  )).limit(1);
  if (source) return true;
  if (!isProperty) return false;
  // Las ofertas previas al piloto ya guardaban el nombre oficial en su historial.
  const [legacy] = await db.select({ id: propertyPublicationHistory.id }).from(propertyPublicationHistory).where(and(
    eq(propertyPublicationHistory.propertyId, listing.id),
    eq(propertyPublicationHistory.grupo, VECY_OFFICIAL_GROUPS.grupo1.name),
    gte(propertyPublicationHistory.fecha, cutoff),
  )).limit(1);
  return Boolean(legacy);
}

export async function getRecentGroup1PublicationMeta(
  isProperty: boolean,
  listingId: number,
): Promise<{
  publisherJid?: string;
  publisherName?: string;
  waMessageId?: string;
  messageSnippet?: string;
} | null> {
  if (process.env.NODE_ENV === "test") return null;
  try {
    const db = await getDb();
    if (!db) return null;
    const cutoff = new Date(Date.now() - 15 * dayMs);
    const rows = await db
      .select({ sessionData: pendingSessions.sessionData })
      .from(pendingSessions)
      .where(
        and(
          like(pendingSessions.jid, `${publicationKey(isProperty, listingId)}:%`),
          gte(pendingSessions.updatedAt, cutoff),
        ),
      )
      .orderBy(desc(pendingSessions.updatedAt))
      .limit(5);
    if (rows.length === 0) return null;

    let publisherJid: string | undefined;
    let publisherName: string | undefined;
    let waMessageId: string | undefined;
    let messageSnippet: string | undefined;

    for (const row of rows) {
      const sd =
        row?.sessionData && typeof row.sessionData === "object"
          ? (row.sessionData as Record<string, any>)
          : null;
      if (!sd) continue;
      if (!publisherJid && typeof sd.publisherJid === "string" && sd.publisherJid.trim()) {
        publisherJid = sd.publisherJid.trim();
      }
      if (!publisherName && typeof sd.publisherName === "string" && sd.publisherName.trim()) {
        publisherName = sd.publisherName.trim();
      }
      if (!waMessageId && typeof sd.waMessageId === "string" && sd.waMessageId.trim()) {
        waMessageId = sd.waMessageId.trim();
      }
      if (!messageSnippet && typeof sd.messageSnippet === "string" && sd.messageSnippet.trim()) {
        messageSnippet = sd.messageSnippet.trim();
      }
      if (publisherJid && publisherName && waMessageId && messageSnippet) break;
    }

    if (!publisherJid && !publisherName && !waMessageId && !messageSnippet) return null;
    return { publisherJid, publisherName, waMessageId, messageSnippet };
  } catch {
    return null;
  }
}

export async function recordGroup1MatchAudit(report: Group1MatchAudit): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) throw new Error("PostgreSQL no disponible");
    await db.insert(pendingSessions).values({
      jid: auditPrefix + randomUUID(),
      sessionData: { ...report, matchIds: [...new Set(report.matchIds)].slice(0, 15) },
      updatedAt: new Date(),
    });
  } catch {
    console.warn("[Grupo 1] No se pudo registrar el resultado de una alerta");
  }
}

export async function listRecentGroup1MatchAudits() {
  const db = await getDb();
  if (!db) throw new Error("Historial del Grupo 1 no disponible");
  const rows = await db.select({ key: pendingSessions.jid, data: pendingSessions.sessionData, at: pendingSessions.updatedAt })
    .from(pendingSessions)
    .where(and(like(pendingSessions.jid, `${auditPrefix}%`), gte(pendingSessions.updatedAt, new Date(Date.now() - 30 * dayMs))))
    .orderBy(desc(pendingSessions.updatedAt)).limit(40);
  return rows.map(({ key, data, at }) => {
    const { kind, listingId, source, status, matchIds, sentCount } = data as Group1MatchAudit;
    return { id: key.slice(auditPrefix.length), at, kind, listingId, source, status, matchIds, sentCount };
  });
}
