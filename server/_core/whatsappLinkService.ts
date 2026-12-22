import crypto from "crypto";
import { and, desc, eq, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { getDb } from "../db";
import { users, whatsappVerificationOtps } from "../../drizzle/schema";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
const OTP_MAX_ATTEMPTS = 5;

/**
 * Normaliza un número colombiano o internacional a formato E.164 (ej. "+573001234567").
 * Devuelve null si no es un número móvil/WhatsApp válido.
 */
export function normalizePhoneToE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw).split("@")[0].split(":")[0].trim();
  const digits = cleaned.replace(/\D/g, "");
  if (!digits) return null;

  // Celular colombiano local de 10 dígitos (ej. 3001234567)
  if (digits.length === 10 && digits.startsWith("3")) {
    return `+57${digits}`;
  }
  // Colombia con indicativo sin '+' (ej. 573001234567)
  if (digits.length === 12 && digits.startsWith("573")) {
    return `+${digits}`;
  }
  // Otros números internacionales E.164 válidos (8 a 15 dígitos)
  if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")) {
    return `+${digits}`;
  }
  return null;
}

export function hashWhatsappOtp(userId: number, phoneE164: string, code: string): string {
  const pepper = process.env.JWT_SECRET || "vecy-otp-pepper";
  return crypto
    .createHash("sha256")
    .update(`${userId}:${phoneE164}:${code.trim()}:${pepper}`, "utf8")
    .digest("hex");
}

export function generateNumericOtpCode(length: number = 6): string {
  const max = 10 ** length;
  const num = crypto.randomInt(0, max);
  return String(num).padStart(length, "0");
}

export type WhatsappOtpSender = (phoneE164: string, message: string) => Promise<boolean>;

async function defaultSendOtpViaJania(phoneE164: string, message: string): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return true;
  try {
    const { janiaMatchBot } = await import("./whatsapp-match");
    const digits = phoneE164.replace(/\D/g, "");
    const sent = await janiaMatchBot.sendDirectMessage(`${digits}@s.whatsapp.net`, message);
    return Boolean(sent?.key?.id);
  } catch (err: any) {
    console.warn("[WA-OTP] No se pudo enviar OTP vía JanIA:", err?.message || err);
    return false;
  }
}

export async function requestWhatsappLinkOtp(params: {
  userId: number;
  rawPhone: string;
  sendWhatsappFn?: WhatsappOtpSender;
}): Promise<{
  ok: boolean;
  phoneE164?: string;
  delivered?: boolean;
  expiresAt?: Date;
  error?: string;
}> {
  const phoneE164 = normalizePhoneToE164(params.rawPhone);
  if (!phoneE164) {
    return { ok: false, error: "Ingresa un número de WhatsApp válido en formato internacional (ej. +57 300 123 4567)." };
  }

  const db = await getDb();
  if (!db) return { ok: false, error: "Base de datos no disponible." };

  const digits = phoneE164.replace(/\D/g, "");
  // Evitar suplantación: un WhatsApp verificado no puede estar asignado a otra cuenta registrada
  const [alreadyLinked] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        ne(users.id, params.userId),
        isNotNull(users.whatsappVerifiedAt),
        or(eq(users.whatsappPhoneE164, phoneE164), eq(users.phone, digits)),
      ),
    )
    .limit(1);

  if (alreadyLinked) {
    return {
      ok: false,
      error: "Este número de WhatsApp ya está verificado en otra cuenta. Escríbenos si necesitas transferirlo.",
    };
  }

  const code = generateNumericOtpCode(6);
  const codeHash = hashWhatsappOtp(params.userId, phoneE164, code);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await db.insert(whatsappVerificationOtps).values({
    userId: params.userId,
    phoneE164,
    codeHash,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt,
  });

  // Guardamos el teléfono pendiente sin marcarlo como verificado aún
  await db
    .update(users)
    .set({ whatsappPhoneE164: phoneE164, updatedAt: new Date() })
    .where(eq(users.id, params.userId));

  const sender = params.sendWhatsappFn || defaultSendOtpViaJania;
  const msg =
    `🔐 *Código de verificación VECY*\n\n` +
    `Tu código para vincular este WhatsApp a tu cuenta es:\n` +
    `*${code}*\n\n` +
    `Vence en 10 minutos. Si no solicitaste este código, puedes ignorar este mensaje.`;

  const delivered = await sender(phoneE164, msg);
  return { ok: true, phoneE164, delivered, expiresAt };
}

export async function verifyWhatsappLinkOtp(params: {
  userId: number;
  code: string;
}): Promise<{ ok: boolean; phoneE164?: string; error?: string }> {
  const cleanCode = String(params.code || "").replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    return { ok: false, error: "El código de verificación debe tener 6 dígitos." };
  }

  const db = await getDb();
  if (!db) return { ok: false, error: "Base de datos no disponible." };

  const now = new Date();
  const [otpRow] = await db
    .select()
    .from(whatsappVerificationOtps)
    .where(
      and(
        eq(whatsappVerificationOtps.userId, params.userId),
        isNull(whatsappVerificationOtps.verifiedAt),
        gt(whatsappVerificationOtps.expiresAt, now),
      ),
    )
    .orderBy(desc(whatsappVerificationOtps.id))
    .limit(1);

  if (!otpRow) {
    return { ok: false, error: "No hay un código vigente. Solicita uno nuevo." };
  }

  if (otpRow.attempts >= otpRow.maxAttempts) {
    return { ok: false, error: "Superaste el límite de intentos. Solicita un código nuevo." };
  }

  const expectedHash = hashWhatsappOtp(params.userId, otpRow.phoneE164, cleanCode);
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  const actualBuf = Buffer.from(otpRow.codeHash, "utf8");
  const isValid =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!isValid) {
    await db
      .update(whatsappVerificationOtps)
      .set({ attempts: otpRow.attempts + 1 })
      .where(eq(whatsappVerificationOtps.id, otpRow.id));
    return { ok: false, error: "Código incorrecto. Revisa el mensaje de JanIA e intenta nuevamente." };
  }

  const digits = otpRow.phoneE164.replace(/\D/g, "");
  await db
    .update(whatsappVerificationOtps)
    .set({ verifiedAt: now, attempts: otpRow.attempts + 1 })
    .where(eq(whatsappVerificationOtps.id, otpRow.id));

  const [currentUser] = await db
    .select({ role: users.role, rbacRole: users.rbacRole })
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);

  const nextRbacRole =
    currentUser?.role === "admin" || currentUser?.rbacRole === "SUPERADMIN"
      ? "SUPERADMIN"
      : currentUser?.rbacRole === "AGENCY_ADMIN"
        ? "AGENCY_ADMIN"
        : "AGENT";

  await db
    .update(users)
    .set({
      phone: digits,
      whatsappPhoneE164: otpRow.phoneE164,
      whatsappVerifiedAt: now,
      role: currentUser?.role === "admin" ? "admin" : "agent",
      rbacRole: nextRbacRole,
      updatedAt: now,
    })
    .where(eq(users.id, params.userId));

  return { ok: true, phoneE164: otpRow.phoneE164 };
}

/**
 * Prioriza cuentas registradas (con correo) que hayan verificado o asociado este WhatsApp E.164,
 * antes de recurrir a registros genéricos creados automáticamente desde grupos.
 */
export async function findRegisteredUserByWhatsappPhone(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  rawPhoneOrJid: string,
) {
  const e164 = normalizePhoneToE164(rawPhoneOrJid);
  if (!e164) return null;
  const digits = e164.replace(/\D/g, "");

  // 1. Coincidencia exacta con WhatsApp verificado por OTP
  const [verified] = await db
    .select()
    .from(users)
    .where(
      and(
        isNotNull(users.email),
        isNotNull(users.whatsappVerifiedAt),
        or(eq(users.whatsappPhoneE164, e164), eq(users.phone, digits)),
      ),
    )
    .orderBy(desc(users.whatsappVerifiedAt))
    .limit(1);

  if (verified) return verified;

  // 2. Coincidencia con cuenta registrada que tenga ese teléfono cargado
  const [registered] = await db
    .select()
    .from(users)
    .where(
      and(
        isNotNull(users.email),
        or(eq(users.whatsappPhoneE164, e164), eq(users.phone, digits), eq(users.phone, e164)),
      ),
    )
    .limit(1);

  return registered || null;
}
