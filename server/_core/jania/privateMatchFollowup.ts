import { AsyncLocalStorage } from "node:async_hooks";
import { and, asc, eq, gte, inArray, like, sql } from "drizzle-orm";
import { conversations, messages, pendingSessions, properties, propertyMatches, requirements } from "../../../drizzle/schema";
import { getDb } from "../../db";
import type { FindMatchesOptions } from "../matching";

const SESSION_PREFIX = "jania:private-match:";
const LISTING_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
const webThread = new AsyncLocalStorage<{ userId: string; conversationId: number }>();
type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Reader = Pick<Db, "select">;
type Writer = Reader & Pick<Db, "insert" | "update">;
type Side = "property" | "requirement";
type MatchPair = { id: number; counterpartId: number; score: string | null };
type Destination = { channel: "whatsapp"; jid: string } | { channel: "web"; conversationId: number };
type Followup = {
  actor: string;
  side: Side;
  listingId: number;
  destination: Destination;
  reportedCounterparts: number[];
  expiresAt: string;
};

export type PrivateMatchUpdate = {
  matches: { matchCode: string; score: number }[];
  evaluated: boolean;
  tracking: boolean;
  eligible?: boolean;
};

export function withPrivateMatchWebThread<T>(userId: string, conversationId: number, task: () => T): T {
  return webThread.run({ userId, conversationId }, task);
}

function getDestination(actor: string): Destination | undefined {
  if (/^\d{7,16}@(s\.whatsapp\.net|lid)$/.test(actor)) return { channel: "whatsapp", jid: actor };
  const thread = webThread.getStore();
  if (thread?.userId === actor && thread.conversationId > 0 && /^web-user-\d+$/.test(actor)) {
    return { channel: "web", conversationId: thread.conversationId };
  }
}

async function readEligiblePairs(db: Reader, side: Side, listingId: number, actor: string, now: Date): Promise<MatchPair[]> {
  const listing = side === "property" ? properties : requirements;
  const linkedId = side === "property" ? propertyMatches.propertyId : propertyMatches.requirementId;
  const counterpartId = side === "property" ? propertyMatches.requirementId : propertyMatches.propertyId;
  const cutoff = new Date(now.getTime() - LISTING_WINDOW_MS);
  return db.select({ id: propertyMatches.id, counterpartId, score: propertyMatches.matchScore })
    .from(propertyMatches)
    .innerJoin(properties, eq(properties.id, propertyMatches.propertyId))
    .innerJoin(requirements, eq(requirements.id, propertyMatches.requirementId))
    .where(and(
      eq(linkedId, listingId), eq(listing.origenId, actor),
      inArray(propertyMatches.status, ["suggested", "interested", "viewed"]),
      gte(propertyMatches.matchScore, "85"), eq(requirements.status, "active"),
      eq(properties.available, true),
      sql`coalesce(${properties.fechaUltimaPublicacion}, ${properties.createdAt}) >= ${cutoff.toISOString()}::timestamptz`,
      sql`coalesce(${requirements.fechaUltimaPublicacion}, ${requirements.createdAt}) >= ${cutoff.toISOString()}::timestamptz`,
    ))
    .orderBy(sql`${propertyMatches.matchScore} desc`, propertyMatches.id);
}

export async function settlePrivateMatchRegistration(input: {
  actor: string; side: Side; listingId: number;
  evaluate: (options: FindMatchesOptions) => Promise<unknown>;
}): Promise<PrivateMatchUpdate> {
  const { actor, side, listingId, evaluate } = input;
  let evaluated = false;
  let result: PrivateMatchUpdate = { matches: [], evaluated: false, tracking: false };
  try {
    await evaluate({ onEvaluationCompleted: () => { evaluated = true; } });
    const db = await getDb();
    if (!db) return result;
    const now = new Date();
    const matches = await readEligiblePairs(db, side, listingId, actor, now);
    const initial = getUnreportedMatchPairs(matches, []);
    result = { matches: initial.map(pair => ({ matchCode: `#M${pair.id}`, score: Number(pair.score) })), evaluated, tracking: false };
    const destination = getDestination(actor);
    if (!destination) return result;
    const targetKey = destination.channel === "web" ? destination.conversationId : destination.jid;
    const key = `${SESSION_PREFIX}${side}:${listingId}:${targetKey}`;
    const data: Followup = {
      actor, side, listingId, destination,
      reportedCounterparts: initial.map(pair => pair.counterpartId),
      expiresAt: new Date(now.getTime() + LISTING_WINDOW_MS).toISOString(),
    };
    await db.insert(pendingSessions).values({ jid: key, sessionData: data, updatedAt: now })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          updatedAt: now,
          sessionData: sql`jsonb_set(${JSON.stringify(data)}::jsonb, '{reportedCounterparts}',
            coalesce(${pendingSessions.sessionData}->'reportedCounterparts', '[]'::jsonb) || ${JSON.stringify(data.reportedCounterparts)}::jsonb)`,
        },
      });
    return { ...result, tracking: true };
  } catch (error) {
    console.warn("[JanIA] No se pudo confirmar el seguimiento privado de coincidencias.", error);
    return result;
  }
}

export function getUnreportedMatchPairs(matches: MatchPair[], reported: number[]): MatchPair[] {
  const seen = new Set(reported);
  return matches.filter(pair => {
    if (seen.has(pair.counterpartId)) return false;
    seen.add(pair.counterpartId);
    return true;
  }).slice(0, 5);
}

function noticeText(followup: Followup, matches: MatchPair[]): string {
  const code = `${followup.side === "property" ? "PROP" : "REQ"}-${followup.listingId}`;
  return `Encontré ${matches.length === 1 ? "una coincidencia nueva" : "nuevas coincidencias"} para tu ficha *${code}*. ${matches.map(match => `*#M${match.id}*`).join(", ")}. Comparte el código con el equipo VECY para revisar disponibilidad y coordinar el siguiente paso.`;
}

async function writeWebNotice(tx: Writer, followup: Followup, conversationId: number, text: string): Promise<boolean> {
  const owner = /^web-user-(\d+)$/.exec(followup.actor)?.[1];
  if (!owner) return false;
  const [thread] = await tx.select({ id: conversations.id }).from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.userId, owner))).limit(1).for("update");
  if (!thread) return false;
  await tx.insert(messages).values({
    conversationId, content: text, role: "janIA", messageType: "text",
    metadata: { privateMatchNotice: true },
  });
  await tx.update(conversations).set({ updatedAt: new Date(), lastMessage: text }).where(eq(conversations.id, conversationId));
  return true;
}

export async function dispatchDuePrivateMatchNotices(
  sendWhatsApp: (jid: string, text: string) => Promise<boolean>,
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const now = new Date();
  const rows = await db.select({ jid: pendingSessions.jid }).from(pendingSessions)
    .where(and(like(pendingSessions.jid, `${SESSION_PREFIX}%`),
      sql`${pendingSessions.sessionData}->>'expiresAt' > ${now.toISOString()}`))
    .orderBy(asc(pendingSessions.updatedAt)).limit(40);
  for (const { jid } of rows) {
    try {
      await db.transaction(async tx => {
        const [row] = await tx.select().from(pendingSessions).where(eq(pendingSessions.jid, jid))
          .for("update", { skipLocked: true });
        const data = row?.sessionData as Followup | undefined;
        if (!data || data.expiresAt <= now.toISOString()) return;
        const pairs = await readEligiblePairs(tx, data.side, data.listingId, data.actor, now);
        const pending = getUnreportedMatchPairs(pairs, data.reportedCounterparts);
        if (pending.length > 0) {
          const text = noticeText(data, pending);
          const dest = data.destination;
          const sent = dest.channel === "web"
            ? await writeWebNotice(tx, data, dest.conversationId, text)
            : dest.jid === data.actor && /^\d{7,16}@(s\.whatsapp\.net|lid)$/.test(dest.jid) && await sendWhatsApp(dest.jid, text);
          if (sent) data.reportedCounterparts = [...new Set([...data.reportedCounterparts, ...pending.map(match => match.counterpartId)])];
        }
        await tx.update(pendingSessions).set({ sessionData: data, updatedAt: new Date() }).where(eq(pendingSessions.jid, jid));
      });
    } catch (error) {
      console.warn("[JanIA] El aviso privado quedó pendiente para la próxima revisión.", error);
    }
  }
}
