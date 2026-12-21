import fs from "fs";
import path from "path";
import QRCode from "qrcode";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { PublicationCaptureItem, PublicationCaptureMatch } from "./jania/types";
import { getDb, getRawSql } from "../db";
import {
  advisors,
  conversations,
  messages as dbMessages,
  properties,
  requirements,
  whatsappInboxChats,
  whatsappInboxMessages,
} from "../../drizzle/schema";
import { resolveOfficialVecyGroupKey, VECY_OFFICIAL_GROUPS } from "../../shared/const";

export type WhatsAppInboxChatType = "official_group" | "external_group" | "dm";
export type WhatsAppInboxDirection = "inbound" | "outbound_bot" | "outbound_admin";
export type WhatsAppInboxMessageType =
  | "text"
  | "image"
  | "audio"
  | "document"
  | "video"
  | "system";
export type WhatsAppInboxFilter = "all" | "official" | "external" | "dm" | "unread";

type PublicationFormat = "text" | "link" | "image" | "pdf" | "document" | "audio" | "video";
export type PublicationProcessing = {
  status: "processing" | "reviewed" | "ignored" | "unavailable" | "error";
  items?: PublicationCaptureItem[];
  combined?: boolean;
  missingAttachments?: number;
};

export function getPublicationFormat(
  messageType: WhatsAppInboxMessageType,
  body: string,
  documentMime?: string | null,
  documentName?: string | null,
): PublicationFormat {
  if (messageType === "document") {
    if (documentMime?.startsWith("image/")) return "image";
    if (documentMime?.split(";")[0] === "application/pdf" || /\.pdf$/i.test(documentName ?? "")) return "pdf";
    return "document";
  }
  if (messageType === "text" || messageType === "system") return /https?:\/\/\S+/i.test(body) ? "link" : "text";
  return messageType;
}

type PublicationUpdate =
  | { processing: PublicationProcessing }
  | { listing: { kind: "property" | "requirement"; id: number }; match: PublicationCaptureMatch };

export async function recordWhatsAppPublicationProgress(
  chatJid: string,
  messageIds: string[],
  update: PublicationUpdate,
): Promise<void> {
  if (!messageIds.length) return;
  const jid = cleanInboxJid(chatJid);
  const key = "processing" in update ? "publicationProcessing" : "publicationMatches";
  const value = "processing" in update ? update.processing : {
    [`${update.listing.kind}:${update.listing.id}`]: update.match,
  };
  const ids = new Set(messageIds);
  for (const message of memoryMessagesByChat.get(jid) ?? []) {
    if (message.direction !== "inbound" || !message.waMessageId || !ids.has(message.waMessageId)) continue;
    message.metadata[key] = key === "publicationMatches" ? { ...message.metadata[key], ...value } : value;
  }

  if (process.env.NODE_ENV === "test" || process.env.VITEST === "true") return;
  const db = await getDb();
  if (!db) return;
  const payload = JSON.stringify(value);
  // Update only the tracked section, preserving metadata written concurrently.
  const metadata = sql`coalesce(${whatsappInboxMessages.metadata}, '{}'::jsonb)`;
  const replacement = key === "publicationMatches"
    ? sql`coalesce(${metadata}->${key}::text, '{}'::jsonb) || ${payload}::jsonb`
    : sql`${payload}::jsonb`;
  await db.update(whatsappInboxMessages)
    .set({ metadata: sql`jsonb_set(${metadata}, array[${key}::text], ${replacement})` })
    .where(and(
      eq(whatsappInboxMessages.chatJid, jid),
      eq(whatsappInboxMessages.direction, "inbound"),
      inArray(whatsappInboxMessages.waMessageId, [...ids]),
    ));
}

export interface WhatsAppInboxChatClassification {
  chatType: WhatsAppInboxChatType;
  officialGroupKey: "grupo1" | "grupo2" | "grupo3" | null;
  isGroup: boolean;
  normalizedPhone: string | null;
}

export interface RecordWhatsAppInboxMessageInput {
  chatJid: string;
  chatTitle?: string | null;
  participantsCount?: number;
  isBlacklisted?: boolean;
  waMessageId?: string | null;
  senderJid?: string | null;
  senderName?: string | null;
  senderPhone?: string | null;
  direction: WhatsAppInboxDirection;
  messageType?: WhatsAppInboxMessageType;
  body: string;
  hasMedia?: boolean;
  quotedText?: string | null;
  sentByAdminEmail?: string | null;
  metadata?: Record<string, any> | null;
  createdAt?: Date;
}

interface MemoryChatRecord {
  jid: string;
  chatType: WhatsAppInboxChatType;
  officialGroupKey: string | null;
  title: string;
  phone: string | null;
  participantsCount: number;
  isBlacklisted: boolean;
  isMutedForBot: boolean;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageSender: string | null;
  lastMessageDirection: WhatsAppInboxDirection;
  lastMessageAt: Date;
  metadata: Record<string, any>;
}

interface MemoryMessageRecord {
  id: number;
  chatJid: string;
  waMessageId: string | null;
  senderJid: string | null;
  senderName: string | null;
  senderPhone: string | null;
  direction: WhatsAppInboxDirection;
  messageType: WhatsAppInboxMessageType;
  body: string;
  hasMedia: boolean;
  quotedText: string | null;
  metadata: Record<string, any>;
  createdAt: Date;
}

const MAX_MEMORY_CHATS = 150;
const MAX_MEMORY_MESSAGES_PER_CHAT = 80;

const memoryChats = new Map<string, MemoryChatRecord>();
const memoryMessagesByChat = new Map<string, MemoryMessageRecord[]>();
let memoryMessageSeq = -1;
let schemaEnsured = false;
let schemaEnsuringPromise: Promise<void> | null = null;

function cleanInboxJid(rawJid: string): string {
  const trimmed = String(rawJid || "").trim();
  if (!trimmed) return "";
  if (trimmed.includes("@c.us")) {
    return trimmed.replace("@c.us", "@s.whatsapp.net");
  }
  if (trimmed.includes("@")) {
    const [userPart, domainPart] = trimmed.split("@");
    const cleanUser = userPart.split(":")[0];
    return `${cleanUser}@${domainPart}`;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return trimmed;
  const normalized = digits.length === 10 && digits.startsWith("3") ? `57${digits}` : digits;
  return `${normalized}@s.whatsapp.net`;
}

export function extractNormalizedPhoneFromJid(jidOrPhone?: string | null): string | null {
  if (!jidOrPhone) return null;
  const str = String(jidOrPhone).trim();
  if (!str || str.endsWith("@g.us") || str.endsWith("@newsletter") || str.includes("status@broadcast")) {
    return null;
  }
  if (str.endsWith("@lid")) {
    return null;
  }
  let digits = str.split("@")[0].split(":")[0].replace(/\D/g, "");
  if (!digits || digits.length < 7 || digits.length > 15) return null;
  if (digits.length === 10 && digits.startsWith("3")) {
    digits = `57${digits}`;
  }
  return digits;
}

export function classifyWhatsAppChatJid(
  jid: string,
  title?: string | null,
): WhatsAppInboxChatClassification {
  const cleaned = cleanInboxJid(jid);
  const isGroup = cleaned.endsWith("@g.us");
  if (isGroup) {
    const officialGroupKey = resolveOfficialVecyGroupKey(cleaned, title || undefined);
    return {
      chatType: officialGroupKey ? "official_group" : "external_group",
      officialGroupKey,
      isGroup: true,
      normalizedPhone: null,
    };
  }
  return {
    chatType: "dm",
    officialGroupKey: null,
    isGroup: false,
    normalizedPhone: extractNormalizedPhoneFromJid(cleaned),
  };
}

export function buildInboxMessagePreview(body: string, messageType?: string): string {
  const normalized = String(body || "")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized) {
    return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
  }
  switch (messageType) {
    case "image":
      return "[Imagen]";
    case "audio":
      return "[Nota de Voz]";
    case "document":
      return "[Documento]";
    case "video":
      return "[Video]";
    default:
      return "[Mensaje]";
  }
}

export function assertExternalGroupSendAllowed(
  chatType: string,
  confirmExternalGroup?: boolean,
): void {
  if (chatType === "external_group" && confirmExternalGroup !== true) {
    throw new Error(
      "Envío bloqueado por seguridad anti-ban: este es un grupo externo en Modo Ingesta Fantasma. Marca la confirmación explícita antes de escribir.",
    );
  }
}

export function normalizeInboundChatTitle(
  jid: string,
  title?: string | null,
  phone?: string | null,
): string {
  const cleanTitle = String(title || "").trim();
  if (cleanTitle && cleanTitle !== jid && !/^57?\d{7,15}$/.test(cleanTitle.replace(/\D/g, ""))) {
    return cleanTitle.slice(0, 250);
  }
  const resolvedPhone = phone || extractNormalizedPhoneFromJid(jid);
  if (resolvedPhone) {
    return `+${resolvedPhone}`;
  }
  if (cleanTitle) return cleanTitle.slice(0, 250);
  return jid.split("@")[0] || jid;
}

export async function ensureWhatsAppInboxSchema(): Promise<void> {
  if (schemaEnsured) return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST === "true") {
    return;
  }
  if (schemaEnsuringPromise) {
    return schemaEnsuringPromise;
  }

  schemaEnsuringPromise = (async () => {
    try {
      await getDb();
      const rawSql = getRawSql();
      if (!rawSql) return;

      await rawSql`
        CREATE TABLE IF NOT EXISTS "whatsapp_inbox_chats" (
          "jid" varchar(255) PRIMARY KEY,
          "chat_type" varchar(20) NOT NULL DEFAULT 'dm',
          "official_group_key" varchar(20),
          "title" varchar(255) NOT NULL,
          "phone" varchar(50),
          "participants_count" integer NOT NULL DEFAULT 0,
          "is_blacklisted" boolean NOT NULL DEFAULT false,
          "is_muted_for_bot" boolean NOT NULL DEFAULT false,
          "unread_count" integer NOT NULL DEFAULT 0,
          "last_message_preview" text,
          "last_message_sender" varchar(255),
          "last_message_direction" varchar(20) NOT NULL DEFAULT 'inbound',
          "last_message_at" timestamp NOT NULL DEFAULT now(),
          "metadata" jsonb DEFAULT '{}'::jsonb,
          "created_at" timestamp NOT NULL DEFAULT now(),
          "updated_at" timestamp NOT NULL DEFAULT now()
        )
      `;
      await rawSql`
        CREATE INDEX IF NOT EXISTS "idx_wa_inbox_chats_type"
        ON "whatsapp_inbox_chats" ("chat_type")
      `;
      await rawSql`
        CREATE INDEX IF NOT EXISTS "idx_wa_inbox_chats_last_msg"
        ON "whatsapp_inbox_chats" ("last_message_at" DESC)
      `;

      await rawSql`
        CREATE TABLE IF NOT EXISTS "whatsapp_inbox_messages" (
          "id" serial PRIMARY KEY,
          "chat_jid" varchar(255) NOT NULL,
          "wa_message_id" varchar(255),
          "sender_jid" varchar(255),
          "sender_name" varchar(255),
          "sender_phone" varchar(50),
          "direction" varchar(20) NOT NULL DEFAULT 'inbound',
          "message_type" varchar(30) NOT NULL DEFAULT 'text',
          "body" text NOT NULL,
          "has_media" boolean NOT NULL DEFAULT false,
          "quoted_text" text,
          "metadata" jsonb DEFAULT '{}'::jsonb,
          "created_at" timestamp NOT NULL DEFAULT now()
        )
      `;
      await rawSql`
        CREATE INDEX IF NOT EXISTS "idx_wa_inbox_messages_chat_created"
        ON "whatsapp_inbox_messages" ("chat_jid", "created_at" DESC)
      `;
      await rawSql`
        CREATE INDEX IF NOT EXISTS "idx_wa_inbox_messages_created"
        ON "whatsapp_inbox_messages" ("created_at" DESC)
      `;
      await rawSql`
        CREATE UNIQUE INDEX IF NOT EXISTS "uq_wa_inbox_messages_wa_id"
        ON "whatsapp_inbox_messages" ("wa_message_id")
        WHERE "wa_message_id" IS NOT NULL
      `;

      schemaEnsured = true;
    } catch (err: any) {
      console.warn("[WhatsAppInbox] Error asegurando DDL idempotente:", err?.message || err);
    } finally {
      schemaEnsuringPromise = null;
    }
  })();

  return schemaEnsuringPromise;
}

function pushMemoryMessage(input: RecordWhatsAppInboxMessageInput) {
  const jid = cleanInboxJid(input.chatJid);
  if (!jid) return;

  const classification = classifyWhatsAppChatJid(jid, input.chatTitle);
  const msgType = input.messageType || "text";
  const body = String(input.body || "").trim() || buildInboxMessagePreview("", msgType);
  const preview = buildInboxMessagePreview(body, msgType);
  const createdAt = input.createdAt || new Date();
  const resolvedPhone =
    input.senderPhone ||
    classification.normalizedPhone ||
    extractNormalizedPhoneFromJid(input.senderJid);

  const existing = memoryChats.get(jid);
  const resolvedTitle =
    existing?.title && existing.chatType !== "dm" && !input.chatTitle
      ? existing.title
      : normalizeInboundChatTitle(jid, input.chatTitle || existing?.title, resolvedPhone);

  const nextChat: MemoryChatRecord = {
    jid,
    chatType: classification.chatType,
    officialGroupKey: classification.officialGroupKey,
    title: resolvedTitle,
    phone: existing?.phone || classification.normalizedPhone || resolvedPhone || null,
    participantsCount: input.participantsCount || existing?.participantsCount || 0,
    isBlacklisted: input.isBlacklisted ?? existing?.isBlacklisted ?? false,
    isMutedForBot: existing?.isMutedForBot ?? false,
    unreadCount:
      input.direction === "inbound"
        ? (existing?.unreadCount || 0) + 1
        : existing?.unreadCount || 0,
    lastMessagePreview: preview,
    lastMessageSender:
      input.senderName ||
      (input.direction === "outbound_bot"
        ? "JanIA"
        : input.direction === "outbound_admin"
          ? input.sentByAdminEmail || "Administrador"
          : resolvedPhone
            ? `+${resolvedPhone}`
            : null),
    lastMessageDirection: input.direction,
    lastMessageAt: createdAt,
    metadata: { ...(existing?.metadata || {}), ...(input.metadata || {}) },
  };

  memoryChats.delete(jid);
  memoryChats.set(jid, nextChat);
  if (memoryChats.size > MAX_MEMORY_CHATS) {
    const oldestKey = memoryChats.keys().next().value;
    if (oldestKey) memoryChats.delete(oldestKey);
  }

  const list = memoryMessagesByChat.get(jid) || [];
  if (input.waMessageId && list.some((m) => m.waMessageId === input.waMessageId)) {
    return;
  }

  list.push({
    id: memoryMessageSeq--,
    chatJid: jid,
    waMessageId: input.waMessageId || null,
    senderJid: input.senderJid ? cleanInboxJid(input.senderJid) : null,
    senderName: input.senderName || null,
    senderPhone: resolvedPhone || null,
    direction: input.direction,
    messageType: msgType,
    body,
    hasMedia: Boolean(input.hasMedia),
    quotedText: input.quotedText || null,
    metadata: {
      ...(input.metadata || {}),
      ...(input.sentByAdminEmail ? { sentByAdminEmail: input.sentByAdminEmail } : {}),
    },
    createdAt,
  });

  while (list.length > MAX_MEMORY_MESSAGES_PER_CHAT) {
    list.shift();
  }
  memoryMessagesByChat.set(jid, list);
}

async function persistInboxMessage(input: RecordWhatsAppInboxMessageInput): Promise<void> {
  const jid = cleanInboxJid(input.chatJid);
  if (!jid || jid.endsWith("@newsletter") || jid.includes("status@broadcast")) {
    return;
  }

  pushMemoryMessage(input);

  if (process.env.NODE_ENV === "test" || process.env.VITEST === "true") {
    return;
  }

  try {
    await ensureWhatsAppInboxSchema();
    const db = await getDb();
    if (!db) return;

    const classification = classifyWhatsAppChatJid(jid, input.chatTitle);
    const msgType = input.messageType || "text";
    const body = String(input.body || "").trim() || buildInboxMessagePreview("", msgType);
    const preview = buildInboxMessagePreview(body, msgType);
    const now = input.createdAt || new Date();
    const phone = classification.normalizedPhone || input.senderPhone || null;
    const title = normalizeInboundChatTitle(jid, input.chatTitle, phone);
    const senderLabel =
      input.senderName ||
      (input.direction === "outbound_bot"
        ? "JanIA"
        : input.direction === "outbound_admin"
          ? input.sentByAdminEmail || "Administrador"
          : phone
            ? `+${phone}`
            : null);

    await db
      .insert(whatsappInboxChats)
      .values({
        jid,
        chatType: classification.chatType,
        officialGroupKey: classification.officialGroupKey,
        title,
        phone,
        participantsCount: input.participantsCount || 0,
        isBlacklisted: Boolean(input.isBlacklisted),
        unreadCount: input.direction === "inbound" ? 1 : 0,
        lastMessagePreview: preview,
        lastMessageSender: senderLabel,
        lastMessageDirection: input.direction,
        lastMessageAt: now,
        metadata: input.metadata || {},
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: whatsappInboxChats.jid,
        set: {
          chatType: classification.chatType,
          officialGroupKey: classification.officialGroupKey,
          title:
            input.chatTitle && input.chatTitle.trim()
              ? sql`${title}`
              : sql`COALESCE(NULLIF(${whatsappInboxChats.title}, ''), ${title})`,
          phone: phone ? sql`COALESCE(${whatsappInboxChats.phone}, ${phone})` : sql`${whatsappInboxChats.phone}`,
          participantsCount:
            input.participantsCount && input.participantsCount > 0
              ? input.participantsCount
              : sql`${whatsappInboxChats.participantsCount}`,
          unreadCount:
            input.direction === "inbound"
              ? sql`${whatsappInboxChats.unreadCount} + 1`
              : sql`${whatsappInboxChats.unreadCount}`,
          lastMessagePreview: preview,
          lastMessageSender: senderLabel,
          lastMessageDirection: input.direction,
          lastMessageAt: now,
          updatedAt: now,
        },
      });

    const insertPayload = {
      chatJid: jid,
      waMessageId: input.waMessageId || null,
      senderJid: input.senderJid ? cleanInboxJid(input.senderJid) : null,
      senderName: input.senderName || null,
      senderPhone: input.senderPhone || phone,
      direction: input.direction,
      messageType: msgType,
      body,
      hasMedia: Boolean(input.hasMedia),
      quotedText: input.quotedText ? String(input.quotedText).slice(0, 600) : null,
      metadata: {
        ...(input.metadata || {}),
        ...(input.sentByAdminEmail ? { sentByAdminEmail: input.sentByAdminEmail } : {}),
      },
      createdAt: now,
    };

    if (input.waMessageId) {
      await db.insert(whatsappInboxMessages).values(insertPayload).onConflictDoNothing();
    } else {
      await db.insert(whatsappInboxMessages).values(insertPayload);
    }
  } catch (err: any) {
    console.warn("[WhatsAppInbox] Error no bloqueante guardando mensaje:", err?.message || err);
  }
}

export async function recordInboundWhatsAppInboxMessage(
  input: Omit<RecordWhatsAppInboxMessageInput, "direction"> & {
    direction?: WhatsAppInboxDirection;
  },
): Promise<void> {
  await persistInboxMessage({
    ...input,
    direction: input.direction || "inbound",
  });
}

export async function recordOutboundWhatsAppInboxMessage(
  input: Omit<RecordWhatsAppInboxMessageInput, "direction"> & {
    direction?: "outbound_bot" | "outbound_admin";
  },
): Promise<void> {
  await persistInboxMessage({
    ...input,
    direction: input.direction || "outbound_bot",
  });
}

export async function syncParticipatingGroupsFromBot(forceRefresh = false): Promise<{
  synced: number;
  officialCount: number;
  externalCount: number;
  fromCache: boolean;
}> {
  const { janiaMatchBot, isBlacklistedGroup } = await import("./whatsapp-match");
  const { groups, fromCache } = await janiaMatchBot.listParticipatingGroupsCached(forceRefresh);

  if (groups.length === 0) {
    return { synced: 0, officialCount: 0, externalCount: 0, fromCache };
  }

  let officialCount = 0;
  let externalCount = 0;

  await ensureWhatsAppInboxSchema();
  const db = await getDb();

  for (const g of groups) {
    const jid = cleanInboxJid(g.id);
    if (!jid) continue;
    const title = String(g.subject || jid).trim().slice(0, 250);
    const classification = classifyWhatsAppChatJid(jid, title);
    const blacklisted = isBlacklistedGroup(title, jid);
    if (classification.chatType === "official_group") officialCount++;
    else externalCount++;

    const officialMeta =
      classification.officialGroupKey === "grupo1"
        ? { inviteLink: VECY_OFFICIAL_GROUPS.grupo1.inviteLink }
        : classification.officialGroupKey === "grupo2"
          ? { inviteLink: VECY_OFFICIAL_GROUPS.grupo2.inviteLink }
          : classification.officialGroupKey === "grupo3"
            ? { inviteLink: VECY_OFFICIAL_GROUPS.grupo3.inviteLink }
            : {};

    const metadataPayload = {
      admins: Array.isArray(g.admins) ? g.admins : [],
      creation: g.creation || null,
      owner: g.owner || null,
      ...officialMeta,
    };

    const existingMem = memoryChats.get(jid);
    memoryChats.set(jid, {
      jid,
      chatType: classification.chatType,
      officialGroupKey: classification.officialGroupKey,
      title,
      phone: null,
      participantsCount: Number(g.participantsCount || 0),
      isBlacklisted: blacklisted,
      isMutedForBot: existingMem?.isMutedForBot ?? false,
      unreadCount: existingMem?.unreadCount ?? 0,
      lastMessagePreview: existingMem?.lastMessagePreview ?? null,
      lastMessageSender: existingMem?.lastMessageSender ?? null,
      lastMessageDirection: existingMem?.lastMessageDirection ?? "inbound",
      lastMessageAt: existingMem?.lastMessageAt ?? new Date(0),
      metadata: { ...(existingMem?.metadata || {}), ...metadataPayload },
    });

    if (db && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
      try {
        await db
          .insert(whatsappInboxChats)
          .values({
            jid,
            chatType: classification.chatType,
            officialGroupKey: classification.officialGroupKey,
            title,
            participantsCount: Number(g.participantsCount || 0),
            isBlacklisted: blacklisted,
            lastMessageAt: new Date(0),
            metadata: metadataPayload,
          })
          .onConflictDoUpdate({
            target: whatsappInboxChats.jid,
            set: {
              chatType: classification.chatType,
              officialGroupKey: classification.officialGroupKey,
              title,
              participantsCount: Number(g.participantsCount || 0),
              isBlacklisted: blacklisted,
              metadata: metadataPayload,
              updatedAt: new Date(),
            },
          });
      } catch (err: any) {
        console.warn(`[WhatsAppInbox] Error upsert grupo ${jid}:`, err?.message);
      }
    }
  }

  return {
    synced: groups.length,
    officialCount,
    externalCount,
    fromCache,
  };
}

export async function getWhatsAppInboxOverview() {
  const { janiaMatchBot } = await import("./whatsapp-match");
  const live = janiaMatchBot.getInboxLiveSnapshot();

  let totalGroups = 0;
  let officialGroups = 0;
  let externalGroups = 0;
  let totalDms = 0;
  let totalUnread = 0;
  let messagesTodayBogota = 0;

  await ensureWhatsAppInboxSchema();
  const rawSql = getRawSql();

  if (rawSql && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    try {
      const [counts] = await rawSql`
        SELECT
          COUNT(*) FILTER (WHERE chat_type IN ('official_group', 'external_group'))::int AS total_groups,
          COUNT(*) FILTER (WHERE chat_type = 'official_group')::int AS official_groups,
          COUNT(*) FILTER (WHERE chat_type = 'external_group')::int AS external_groups,
          COUNT(*) FILTER (WHERE chat_type = 'dm')::int AS total_dms,
          COALESCE(SUM(unread_count), 0)::int AS total_unread,
          (
            SELECT COUNT(*)::int
            FROM whatsapp_inbox_messages
            WHERE DATE(created_at AT TIME ZONE 'America/Bogota') = (NOW() AT TIME ZONE 'America/Bogota')::date
          ) AS messages_today
        FROM whatsapp_inbox_chats
      `;
      if (counts) {
        totalGroups = Number(counts.total_groups || 0);
        officialGroups = Number(counts.official_groups || 0);
        externalGroups = Number(counts.external_groups || 0);
        totalDms = Number(counts.total_dms || 0);
        totalUnread = Number(counts.total_unread || 0);
        messagesTodayBogota = Number(counts.messages_today || 0);
      }
    } catch (err: any) {
      console.warn("[WhatsAppInbox] Error leyendo métricas overview:", err?.message);
    }
  }

  if (totalGroups === 0 && memoryChats.size > 0) {
    for (const chat of Array.from(memoryChats.values())) {
      if (chat.chatType === "official_group") {
        totalGroups++;
        officialGroups++;
      } else if (chat.chatType === "external_group") {
        totalGroups++;
        externalGroups++;
      } else {
        totalDms++;
      }
      totalUnread += chat.unreadCount || 0;
    }
  }

  return {
    live,
    stats: {
      totalGroups,
      officialGroups,
      externalGroups,
      totalDms,
      totalUnread,
      messagesTodayBogota,
      activeTakeoversCount: live.activeTakeoverJids.length,
    },
    baileysSessionReminder:
      "Recuerda: WhatsApp Multi-Device exige actividad periódica o revinculación preventiva si desconectas el teléfono principal más de 14 días. Monitorea aquí tu sesión en vivo sin esperar cortes.",
  };
}

export async function listWhatsAppInboxChats(input?: {
  filter?: WhatsAppInboxFilter;
  search?: string;
  limit?: number;
}) {
  const filter: WhatsAppInboxFilter = input?.filter || "all";
  const search = String(input?.search || "").trim().toLowerCase();
  const limit = Math.min(250, Math.max(10, input?.limit || 150));

  const { janiaMatchBot } = await import("./whatsapp-match");
  await ensureWhatsAppInboxSchema();
  const db = await getDb();
  const rawSql = getRawSql();

  const chatMap = new Map<
    string,
    {
      jid: string;
      chatType: WhatsAppInboxChatType;
      officialGroupKey: string | null;
      title: string;
      phone: string | null;
      participantsCount: number;
      isBlacklisted: boolean;
      isMutedForBot: boolean;
      unreadCount: number;
      lastMessagePreview: string | null;
      lastMessageSender: string | null;
      lastMessageDirection: string;
      lastMessageAt: Date;
      inHumanTakeover: boolean;
      propertiesCount: number;
      requirementsCount: number;
      metadata: Record<string, any>;
    }
  >();

  if (db && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    let rows = await db
      .select()
      .from(whatsappInboxChats)
      .orderBy(desc(whatsappInboxChats.lastMessageAt))
      .limit(400);

    const hasAnyGroups = rows.some(
      (r) => r.chatType === "official_group" || r.chatType === "external_group",
    );
    if (!hasAnyGroups && janiaMatchBot.isReady) {
      try {
        await syncParticipatingGroupsFromBot(false);
        rows = await db
          .select()
          .from(whatsappInboxChats)
          .orderBy(desc(whatsappInboxChats.lastMessageAt))
          .limit(400);
      } catch (_) {}
    }

    for (const r of rows) {
      chatMap.set(r.jid, {
        jid: r.jid,
        chatType: (r.chatType as WhatsAppInboxChatType) || "dm",
        officialGroupKey: r.officialGroupKey || null,
        title: r.title,
        phone: r.phone || null,
        participantsCount: r.participantsCount || 0,
        isBlacklisted: Boolean(r.isBlacklisted),
        isMutedForBot: Boolean(r.isMutedForBot),
        unreadCount: r.unreadCount || 0,
        lastMessagePreview: r.lastMessagePreview || null,
        lastMessageSender: r.lastMessageSender || null,
        lastMessageDirection: r.lastMessageDirection || "inbound",
        lastMessageAt: r.lastMessageAt ? new Date(r.lastMessageAt) : new Date(0),
        inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(r.jid),
        propertiesCount: 0,
        requirementsCount: 0,
        metadata: (r.metadata as Record<string, any>) || {},
      });
    }

    // Merge legacy WhatsApp conversations (DMs/grupos logueados antes de v34.48)
    if (rawSql) {
      try {
        const legacyRows = await rawSql`
          SELECT "sessionId", "lastMessage", "updatedAt"
          FROM conversations
          WHERE "sessionId" LIKE '%@g.us'
             OR "sessionId" LIKE '%@s.whatsapp.net'
             OR "sessionId" LIKE '%@lid'
          ORDER BY "updatedAt" DESC
          LIMIT 120
        `;
        for (const lr of legacyRows) {
          const cleaned = cleanInboxJid(lr.sessionId);
          if (!cleaned || chatMap.has(cleaned)) continue;
          const cls = classifyWhatsAppChatJid(cleaned);
          chatMap.set(cleaned, {
            jid: cleaned,
            chatType: cls.chatType,
            officialGroupKey: cls.officialGroupKey,
            title: normalizeInboundChatTitle(cleaned, null, cls.normalizedPhone),
            phone: cls.normalizedPhone,
            participantsCount: 0,
            isBlacklisted: false,
            isMutedForBot: false,
            unreadCount: 0,
            lastMessagePreview: lr.lastMessage ? buildInboxMessagePreview(lr.lastMessage) : null,
            lastMessageSender: null,
            lastMessageDirection: "inbound",
            lastMessageAt: lr.updatedAt ? new Date(lr.updatedAt) : new Date(0),
            inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(cleaned),
            propertiesCount: 0,
            requirementsCount: 0,
            metadata: { legacyConversation: true },
          });
        }
      } catch (_) {}
    }
  }

  // Merge in-memory live buffer
  for (const [jid, mem] of Array.from(memoryChats.entries())) {
    const existing = chatMap.get(jid);
    if (!existing || mem.lastMessageAt.getTime() > existing.lastMessageAt.getTime()) {
      chatMap.set(jid, {
        ...(existing || {
          propertiesCount: 0,
          requirementsCount: 0,
        }),
        ...mem,
        inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(jid),
      });
    }
  }

  // Enrich DM names from advisors & capture counts per group from properties/requirements
  if (db && rawSql && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    try {
      const [propCounts, reqCounts, advisorRows] = await Promise.all([
        rawSql`
          SELECT origen_id AS "origenId", origen_nombre AS "origenNombre", COUNT(*)::int AS cnt
          FROM properties
          WHERE origen_id IS NOT NULL OR origen_nombre IS NOT NULL
          GROUP BY origen_id, origen_nombre
        `,
        rawSql`
          SELECT origen_id AS "origenId", origen_nombre AS "origenNombre", COUNT(*)::int AS cnt
          FROM requirements
          WHERE origen_id IS NOT NULL OR origen_nombre IS NOT NULL
          GROUP BY origen_id, origen_nombre
        `,
        db
          .select({ name: advisors.name, normalizedPhone: advisors.normalizedPhone })
          .from(advisors)
          .limit(500),
      ]);

      const propById = new Map<string, number>();
      const propByName = new Map<string, number>();
      for (const p of propCounts) {
        if (p.origenId) propById.set(String(p.origenId), (propById.get(String(p.origenId)) || 0) + Number(p.cnt || 0));
        if (p.origenNombre) {
          const key = String(p.origenNombre).trim().toLowerCase();
          propByName.set(key, (propByName.get(key) || 0) + Number(p.cnt || 0));
        }
      }

      const reqById = new Map<string, number>();
      const reqByName = new Map<string, number>();
      for (const r of reqCounts) {
        if (r.origenId) reqById.set(String(r.origenId), (reqById.get(String(r.origenId)) || 0) + Number(r.cnt || 0));
        if (r.origenNombre) {
          const key = String(r.origenNombre).trim().toLowerCase();
          reqByName.set(key, (reqByName.get(key) || 0) + Number(r.cnt || 0));
        }
      }

      const advisorByPhone = new Map<string, string>();
      for (const a of advisorRows) {
        if (a.normalizedPhone && a.name) {
          advisorByPhone.set(a.normalizedPhone.replace(/\D/g, ""), a.name);
        }
      }

      for (const chat of Array.from(chatMap.values())) {
        if (chat.chatType === "dm" && chat.phone) {
          const advName = advisorByPhone.get(chat.phone.replace(/\D/g, ""));
          if (advName && (chat.title.startsWith("+") || /^\d+$/.test(chat.title))) {
            chat.title = advName;
          }
        }
        const titleKey = chat.title.trim().toLowerCase();
        chat.propertiesCount = propById.get(chat.jid) || propByName.get(titleKey) || 0;
        chat.requirementsCount = reqById.get(chat.jid) || reqByName.get(titleKey) || 0;
      }
    } catch (err: any) {
      console.warn("[WhatsAppInbox] Error enriqueciendo conteos:", err?.message);
    }
  }

  let items = Array.from(chatMap.values());

  if (filter === "official") {
    items = items.filter((c) => c.chatType === "official_group");
  } else if (filter === "external") {
    items = items.filter((c) => c.chatType === "external_group");
  } else if (filter === "dm") {
    items = items.filter((c) => c.chatType === "dm");
  } else if (filter === "unread") {
    items = items.filter((c) => c.unreadCount > 0);
  }

  if (search) {
    items = items.filter(
      (c) =>
        c.title.toLowerCase().includes(search) ||
        c.jid.toLowerCase().includes(search) ||
        (c.phone && c.phone.toLowerCase().includes(search)) ||
        (c.lastMessagePreview && c.lastMessagePreview.toLowerCase().includes(search)),
    );
  }

  const officialOrder: Record<string, number> = { grupo1: 1, grupo2: 2, grupo3: 3 };
  items.sort((a, b) => {
    const timeDiff = b.lastMessageAt.getTime() - a.lastMessageAt.getTime();
    if (timeDiff !== 0) return timeDiff;
    const oa = a.officialGroupKey ? officialOrder[a.officialGroupKey] || 9 : 99;
    const ob = b.officialGroupKey ? officialOrder[b.officialGroupKey] || 9 : 99;
    if (oa !== ob) return oa - ob;
    return (b.propertiesCount + b.requirementsCount) - (a.propertiesCount + a.requirementsCount);
  });

  return items.slice(0, limit);
}

export async function getWhatsAppInboxThread(input: { chatJid: string; limit?: number }) {
  const jid = cleanInboxJid(input.chatJid);
  const limit = Math.min(200, Math.max(10, input.limit || 80));
  const { janiaMatchBot } = await import("./whatsapp-match");

  await ensureWhatsAppInboxSchema();
  const db = await getDb();

  let chat: MemoryChatRecord | null = memoryChats.get(jid) || null;
  const msgList: Array<{
    id: number;
    chatJid: string;
    waMessageId: string | null;
    senderJid: string | null;
    senderName: string | null;
    senderPhone: string | null;
    direction: WhatsAppInboxDirection;
    messageType: string;
    body: string;
    hasMedia: boolean;
    quotedText: string | null;
    metadata: Record<string, any>;
    createdAt: Date;
  }> = [];

  if (db && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    // Mark unread as read
    try {
      await db
        .update(whatsappInboxChats)
        .set({ unreadCount: 0, updatedAt: new Date() })
        .where(eq(whatsappInboxChats.jid, jid));
    } catch (_) {}

    const [chatRow] = await db
      .select()
      .from(whatsappInboxChats)
      .where(eq(whatsappInboxChats.jid, jid))
      .limit(1);

    if (chatRow) {
      chat = {
        jid: chatRow.jid,
        chatType: (chatRow.chatType as WhatsAppInboxChatType) || "dm",
        officialGroupKey: chatRow.officialGroupKey || null,
        title: chatRow.title,
        phone: chatRow.phone || null,
        participantsCount: chatRow.participantsCount || 0,
        isBlacklisted: Boolean(chatRow.isBlacklisted),
        isMutedForBot: Boolean(chatRow.isMutedForBot),
        unreadCount: 0,
        lastMessagePreview: chatRow.lastMessagePreview || null,
        lastMessageSender: chatRow.lastMessageSender || null,
        lastMessageDirection: (chatRow.lastMessageDirection as WhatsAppInboxDirection) || "inbound",
        lastMessageAt: chatRow.lastMessageAt ? new Date(chatRow.lastMessageAt) : new Date(0),
        metadata: (chatRow.metadata as Record<string, any>) || {},
      };
    }

    const dbRows = await db
      .select()
      .from(whatsappInboxMessages)
      .where(eq(whatsappInboxMessages.chatJid, jid))
      .orderBy(desc(whatsappInboxMessages.createdAt))
      .limit(limit);

    for (const m of dbRows) {
      msgList.push({
        id: m.id,
        chatJid: m.chatJid,
        waMessageId: m.waMessageId || null,
        senderJid: m.senderJid || null,
        senderName: m.senderName || null,
        senderPhone: m.senderPhone || null,
        direction: (m.direction as WhatsAppInboxDirection) || "inbound",
        messageType: m.messageType || "text",
        body: m.body,
        hasMedia: Boolean(m.hasMedia),
        quotedText: m.quotedText || null,
        metadata: (m.metadata as Record<string, any>) || {},
        createdAt: m.createdAt ? new Date(m.createdAt) : new Date(),
      });
    }

    // Legacy fallback from conversations/messages if whatsapp_inbox_messages has few records
    if (msgList.length < limit) {
      try {
        const [legacyConv] = await db
          .select()
          .from(conversations)
          .where(eq(conversations.sessionId, jid))
          .limit(1);

        if (legacyConv) {
          const legacyMsgs = await db
            .select()
            .from(dbMessages)
            .where(eq(dbMessages.conversationId, legacyConv.id))
            .orderBy(desc(dbMessages.createdAt))
            .limit(Math.max(10, limit - msgList.length));

          for (const lm of legacyMsgs) {
            const existsAlready = msgList.some(
              (existing) =>
                existing.body === lm.content &&
                Math.abs(existing.createdAt.getTime() - new Date(lm.createdAt).getTime()) < 5000,
            );
            if (!existsAlready) {
              msgList.push({
                id: -100000 - lm.id,
                chatJid: jid,
                waMessageId: null,
                senderJid: lm.role === "user" ? jid : null,
                senderName: lm.role === "user" ? chat?.title || null : "JanIA",
                senderPhone: chat?.phone || null,
                direction: lm.role === "user" ? "inbound" : "outbound_bot",
                messageType: lm.messageType || "text",
                body: lm.content,
                hasMedia: lm.messageType !== "text",
                quotedText: null,
                metadata: { legacyMessage: true },
                createdAt: lm.createdAt ? new Date(lm.createdAt) : new Date(),
              });
            }
          }
        }
      } catch (_) {}
    }
  }

  // Merge memory messages
  const memMsgs = memoryMessagesByChat.get(jid) || [];
  for (const mm of memMsgs) {
    const dup = msgList.some(
      (existing) =>
        (mm.waMessageId && existing.waMessageId === mm.waMessageId) ||
        (existing.body === mm.body &&
          Math.abs(existing.createdAt.getTime() - mm.createdAt.getTime()) < 4000),
    );
    if (!dup) {
      msgList.push(mm);
    }
  }

  msgList.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  if (!chat) {
    const cls = classifyWhatsAppChatJid(jid);
    chat = {
      jid,
      chatType: cls.chatType,
      officialGroupKey: cls.officialGroupKey,
      title: normalizeInboundChatTitle(jid, null, cls.normalizedPhone),
      phone: cls.normalizedPhone,
      participantsCount: 0,
      isBlacklisted: false,
      isMutedForBot: false,
      unreadCount: 0,
      lastMessagePreview: null,
      lastMessageSender: null,
      lastMessageDirection: "inbound",
      lastMessageAt: new Date(0),
      metadata: {},
    };
  } else {
    chat.unreadCount = 0;
  }

  const memChat = memoryChats.get(jid);
  if (memChat) {
    memChat.unreadCount = 0;
  }

  // Load captured Ofertas & Demandas from this group/user
  let capturedProperties: Array<any> = [];
  let capturedRequirements: Array<any> = [];

  if (db && process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    try {
      const matchConditionProp =
        chat.chatType === "dm" && chat.phone
          ? eq(properties.idUsuarioWhatsapp, chat.phone)
          : or(eq(properties.origenId, jid), eq(properties.origenNombre, chat.title));

      capturedProperties = await db
        .select({
          id: properties.id,
          name: properties.name,
          propertyType: properties.propertyType,
          transactionType: properties.transactionType,
          price: properties.price,
          city: properties.city,
          zone: properties.zone,
          areaTotal: properties.areaTotal,
          bedrooms: properties.bedrooms,
          bathrooms: properties.bathrooms,
          calificacion: properties.calificacion,
          nombreUsuarioWhatsapp: properties.nombreUsuarioWhatsapp,
          idUsuarioWhatsapp: properties.idUsuarioWhatsapp,
          rawText: properties.rawText,
          createdAt: properties.createdAt,
        })
        .from(properties)
        .where(matchConditionProp)
        .orderBy(desc(properties.createdAt))
        .limit(25);

      const matchConditionReq =
        chat.chatType === "dm" && chat.phone
          ? eq(requirements.idUsuarioWhatsapp, chat.phone)
          : or(eq(requirements.origenId, jid), eq(requirements.origenNombre, chat.title));

      capturedRequirements = await db
        .select({
          id: requirements.id,
          name: requirements.name,
          tipoInmuebleDeseado: requirements.tipoInmuebleDeseado,
          tipoNegocioDeseado: requirements.tipoNegocioDeseado,
          ciudadDeseada: requirements.ciudadDeseada,
          zonaDeseada: requirements.zonaDeseada,
          presupuestoMax: requirements.presupuestoMax,
          areaMin: requirements.areaMin,
          habitacionesMin: requirements.habitacionesMin,
          calificacion: requirements.calificacion,
          nombreUsuarioWhatsapp: requirements.nombreUsuarioWhatsapp,
          idUsuarioWhatsapp: requirements.idUsuarioWhatsapp,
          rawText: requirements.rawText,
          createdAt: requirements.createdAt,
        })
        .from(requirements)
        .where(matchConditionReq)
        .orderBy(desc(requirements.createdAt))
        .limit(25);
    } catch (err: any) {
      console.warn("[WhatsAppInbox] Error consultando capturas de grupo:", err?.message);
    }
  }

  return {
    chat: {
      ...chat,
      inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(jid),
    },
    messages: msgList.slice(-limit).map(message => ({
      ...message,
      publicationFormat: message.metadata.publicationFormat as PublicationFormat | undefined,
      publicationProcessing: message.metadata.publicationProcessing as PublicationProcessing | undefined,
      publicationMatches: message.metadata.publicationMatches as Record<string, PublicationCaptureMatch> | undefined,
    })),
    passiveContext: janiaMatchBot.getPassiveGroupContextList(jid),
    capturedProperties,
    capturedRequirements,
  };
}

export async function sendWhatsAppInboxAdminMessage(input: {
  chatJid: string;
  text: string;
  adminEmail: string;
  activateTakeover?: boolean;
  confirmExternalGroup?: boolean;
}) {
  const jid = cleanInboxJid(input.chatJid);
  const text = String(input.text || "").trim();
  if (!text) {
    throw new Error("El mensaje no puede estar vacío.");
  }
  if (text.length > 4000) {
    throw new Error("El mensaje supera el máximo permitido de 4000 caracteres.");
  }

  const existingTitle = memoryChats.get(jid)?.title || null;
  const classification = classifyWhatsAppChatJid(jid, existingTitle);
  assertExternalGroupSendAllowed(classification.chatType, input.confirmExternalGroup);

  const { janiaMatchBot } = await import("./whatsapp-match");
  if (!janiaMatchBot.isReady || !janiaMatchBot.sock) {
    throw new Error(
      "La sesión de Baileys no está conectada en este momento. Revisa el modal 'Sesión Baileys & QR' para reconectar.",
    );
  }

  const sent = await janiaMatchBot.sendAdminInboxMessage(jid, text, {
    adminEmail: input.adminEmail,
    activateTakeover: input.activateTakeover !== false,
    allowExternalGroup: Boolean(input.confirmExternalGroup),
  });

  if (!sent) {
    throw new Error("No se pudo despachar el mensaje por WhatsApp. Verifica los logs de Baileys.");
  }

  const waMessageId = sent?.key?.id || null;
  const sentAt = new Date();

  await recordOutboundWhatsAppInboxMessage({
    chatJid: jid,
    chatTitle: existingTitle,
    waMessageId,
    direction: "outbound_admin",
    messageType: "text",
    body: text,
    sentByAdminEmail: input.adminEmail,
    createdAt: sentAt,
  });

  return {
    success: true,
    waMessageId,
    sentAt,
    inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(jid),
  };
}

export async function toggleWhatsAppInboxTakeover(input: {
  chatJid: string;
  paused: boolean;
}) {
  const jid = cleanInboxJid(input.chatJid);
  const { janiaMatchBot } = await import("./whatsapp-match");
  if (input.paused) {
    janiaMatchBot.registerManualGroupTakeover(jid);
  } else {
    janiaMatchBot.releaseManualGroupTakeover(jid);
  }
  return {
    chatJid: jid,
    inHumanTakeover: janiaMatchBot.isGroupInManualTakeover(jid),
  };
}

export async function getWhatsAppInboxPairingInfo() {
  const { janiaMatchBot } = await import("./whatsapp-match");
  const live = janiaMatchBot.getInboxLiveSnapshot();

  let qrDataUrl: string | null = null;
  try {
    const rawQr = (global as any).janiaBotQr as string | undefined;
    if (rawQr) {
      qrDataUrl = await QRCode.toDataURL(rawQr, { width: 320, margin: 2 });
    } else {
      const candidates = [
        path.join(process.cwd(), janiaMatchBot.qrFileName || "qr-match.png"),
        path.join(process.cwd(), "client", "public", "qr-match.png"),
        path.join(process.cwd(), "dist", "qr-match.png"),
      ];
      for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
          const buf = fs.readFileSync(filePath);
          qrDataUrl = `data:image/png;base64,${buf.toString("base64")}`;
          break;
        }
      }
    }
  } catch (_) {}

  return {
    live,
    hasQr: Boolean(qrDataUrl),
    qrDataUrl,
  };
}

export async function refreshWhatsAppInboxQr(confirmReconnect = false) {
  const { janiaMatchBot } = await import("./whatsapp-match");
  if (janiaMatchBot.isReady && !confirmReconnect) {
    throw new Error(
      "Baileys ya está conectado y activo. Marca la confirmación explícita si realmente deseas reinicializar la sesión para generar un QR nuevo.",
    );
  }
  await janiaMatchBot.initialize();
  await new Promise((resolve) => setTimeout(resolve, 3500));
  return getWhatsAppInboxPairingInfo();
}

export async function requestWhatsAppInboxPairingCode(
  phone: string,
  confirmReconnect = false,
) {
  const { janiaMatchBot } = await import("./whatsapp-match");
  if (janiaMatchBot.isReady && !confirmReconnect) {
    throw new Error(
      "Baileys ya está conectado y activo. Marca la confirmación explícita antes de solicitar un nuevo código de vinculación.",
    );
  }
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (cleanPhone.length < 10) {
    throw new Error("Ingresa un número válido con código de país (ej: 573192919978).");
  }
  const code = await janiaMatchBot.getPairingCode(cleanPhone);
  return {
    ok: true,
    phone: cleanPhone,
    code,
  };
}
