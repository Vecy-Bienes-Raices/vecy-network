-- Migración Aditiva 0019: Bandeja JanIA (WhatsApp Live) en /admin
-- VECY Network v34.48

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
);

CREATE INDEX IF NOT EXISTS "idx_wa_inbox_chats_type"
  ON "whatsapp_inbox_chats" ("chat_type");

CREATE INDEX IF NOT EXISTS "idx_wa_inbox_chats_last_msg"
  ON "whatsapp_inbox_chats" ("last_message_at" DESC);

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
);

CREATE INDEX IF NOT EXISTS "idx_wa_inbox_messages_chat_created"
  ON "whatsapp_inbox_messages" ("chat_jid", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_wa_inbox_messages_created"
  ON "whatsapp_inbox_messages" ("created_at" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_wa_inbox_messages_wa_id"
  ON "whatsapp_inbox_messages" ("wa_message_id")
  WHERE "wa_message_id" IS NOT NULL;
