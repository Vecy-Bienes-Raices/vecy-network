import { and, eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { VECY_MATCH_ALERT_MIN_SCORE } from "../../shared/const";
import { getDb } from "../db";
import { notificationLogs, properties, propertyMatches, requirements, users } from "../../drizzle/schema";
import { getUserEffectiveEntitlements, type MatchAlertChannel } from "./planEntitlements";
import { normalizePhoneToE164 } from "./whatsappLinkService";

export interface MatchAlertPrefs {
  group1: boolean;
  whatsappDm: boolean;
  email: boolean;
}

export function normalizeMatchAlertPrefs(raw: unknown): MatchAlertPrefs {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    group1: obj.group1 !== false,
    whatsappDm: obj.whatsappDm !== false,
    email: obj.email !== false,
  };
}

/**
 * Resuelve qué canales automáticos de alerta corresponden a un cruce.
 * Regla rectora: entre 80 % y 84,99 % JAMÁS se encolan ni envían alertas automáticas.
 */
export function resolveEligibleMatchAlertChannels(params: {
  score: number;
  planChannels: MatchAlertChannel[];
  userPrefs: MatchAlertPrefs;
  hasVerifiedWhatsapp: boolean;
  hasEmail: boolean;
  isGroup1Member?: boolean;
}): Array<"group1" | "whatsapp_dm" | "email"> {
  if (!Number.isFinite(params.score) || params.score < VECY_MATCH_ALERT_MIN_SCORE) {
    return [];
  }

  const allowedByPlan = new Set(params.planChannels);
  const result: Array<"group1" | "whatsapp_dm" | "email"> = [];

  if (params.isGroup1Member && allowedByPlan.has("group1") && params.userPrefs.group1) {
    result.push("group1");
  }
  if (allowedByPlan.has("whatsapp_dm") && params.userPrefs.whatsappDm && params.hasVerifiedWhatsapp) {
    result.push("whatsapp_dm");
  }
  if (allowedByPlan.has("email") && params.userPrefs.email && params.hasEmail) {
    result.push("email");
  }
  return result;
}

/**
 * Mensaje privado seguro: protege SIEMPRE origen externo y datos personales de la contraparte.
 */
export function buildSafePrivateMatchAlertMessage(params: {
  matchId: number;
  score: number;
  isOfferOwner: boolean;
  zone: string;
  priceLabel: string;
  businessLabel: string;
  matchedChips?: string[];
  panelUrl?: string;
}): string {
  const roleLabel = params.isOfferOwner ? "tu inmueble publicado" : "tu búsqueda activa";
  const pct = Number(params.score).toFixed(2).replace(/\.00$/, "").replace(".", ",");
  const chipsLine =
    params.matchedChips && params.matchedChips.length > 0
      ? `\n✅ *Coincide en:* ${params.matchedChips.slice(0, 6).join(" · ")}`
      : "";
  const url = params.panelUrl || "https://vecygroup.com/agent-dashboard";

  return (
    `🎯 *¡Nueva coincidencia #M${params.matchId} (${pct}%)*\n\n` +
    `Encontramos una opción compatible para ${roleLabel}:\n` +
    `• *Operación:* ${params.businessLabel}\n` +
    `• *Zona:* ${params.zone}\n` +
    `• *Valor:* ${params.priceLabel}${chipsLine}\n` +
    `🔒 *Contraparte verificada en Red VECY* (datos protegidos)\n\n` +
    `Revísala en tu panel: ${url}`
  );
}

export function buildSafeMatchAlertEmailHtml(params: {
  recipientName: string;
  matchId: number;
  score: number;
  isOfferOwner: boolean;
  zone: string;
  priceLabel: string;
  businessLabel: string;
  panelUrl?: string;
}): string {
  const pct = Number(params.score).toFixed(2).replace(/\.00$/, "").replace(".", ",");
  const roleLabel = params.isOfferOwner ? "tu inmueble publicado" : "tu búsqueda activa";
  const url = params.panelUrl || "https://vecygroup.com/agent-dashboard";

  return (
    `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#0c0c0e;color:#f4f4f5;padding:24px;border-radius:12px;border:1px solid #d4af3744">` +
    `<h2 style="color:#d4af37;margin-top:0">Coincidencia #M${params.matchId} · ${pct}%</h2>` +
    `<p>Hola ${params.recipientName || "colega"},</p>` +
    `<p>Encontramos una opción compatible para ${roleLabel}:</p>` +
    `<ul style="line-height:1.8">` +
    `<li><strong>Operación:</strong> ${params.businessLabel}</li>` +
    `<li><strong>Zona:</strong> ${params.zone}</li>` +
    `<li><strong>Valor:</strong> ${params.priceLabel}</li>` +
    `</ul>` +
    `<p style="color:#a1a1aa;font-size:13px">Contraparte verificada en Red VECY. Por seguridad, los datos de contacto y el origen se mantienen protegidos hasta que autoricen el cruce.</p>` +
    `<p style="margin-top:20px"><a href="${url}" style="background:#d4af37;color:#000;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Ver en mi panel</a></p>` +
    `</div>`
  );
}

export interface MultichannelDispatchDeps {
  sendWhatsappDm?: (phoneE164: string, text: string) => Promise<boolean>;
  sendEmail?: (to: string, subject: string, html: string) => Promise<boolean>;
}

async function defaultSendWhatsappDm(phoneE164: string, text: string): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return false;
  try {
    const { janiaMatchBot } = await import("./whatsapp-match");
    const digits = phoneE164.replace(/\D/g, "");
    const sent = await janiaMatchBot.sendDirectMessage(`${digits}@s.whatsapp.net`, text);
    return Boolean(sent?.key?.id);
  } catch {
    return false;
  }
}

async function defaultSendEmail(to: string, subject: string, html: string): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return false;
  const gmailUser = (process.env.GMAIL_USER || "").trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || "").trim();
  if (!gmailUser || !gmailPass) return false;
  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailPass },
    });
    await transporter.sendMail({
      from: `"VECY Bienes Raíces" <${gmailUser}>`,
      to,
      subject,
      html,
    });
    return true;
  } catch {
    return false;
  }
}

function formatCopLabel(val: unknown): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return "A convenir";
  return `$${Math.round(num).toLocaleString("es-CO")}`;
}

export async function dispatchRegisteredAgentMatchAlerts(
  matchId: number,
  deps?: MultichannelDispatchDeps,
): Promise<{ skipped?: string; sentWhatsapp: number; sentEmail: number }> {
  const db = await getDb();
  if (!db) return { skipped: "db_unavailable", sentWhatsapp: 0, sentEmail: 0 };

  const [match] = await db
    .select()
    .from(propertyMatches)
    .where(eq(propertyMatches.id, matchId))
    .limit(1);

  if (!match) return { skipped: "match_not_found", sentWhatsapp: 0, sentEmail: 0 };
  const score = Number(match.matchScore || 0);
  if (!Number.isFinite(score) || score < VECY_MATCH_ALERT_MIN_SCORE) {
    return { skipped: "below_85_alert_threshold", sentWhatsapp: 0, sentEmail: 0 };
  }

  const [prop] = await db.select().from(properties).where(eq(properties.id, match.propertyId)).limit(1);
  const [req] = await db.select().from(requirements).where(eq(requirements.id, match.requirementId)).limit(1);
  if (!prop || !req) return { skipped: "missing_records", sentWhatsapp: 0, sentEmail: 0 };

  const sendWa = deps?.sendWhatsappDm || defaultSendWhatsappDm;
  const sendMail = deps?.sendEmail || defaultSendEmail;
  const recipients: Array<{ userId: number; isOfferOwner: boolean }> = [];
  if (prop.agentId) recipients.push({ userId: prop.agentId, isOfferOwner: true });
  if (req.userId && req.userId !== prop.agentId) recipients.push({ userId: req.userId, isOfferOwner: false });

  const businessLabel = String(req.tipoNegocioDeseado || prop.transactionType || "Negocio").toUpperCase();
  const zone = prop.addressNeighborhood || prop.zone || req.zonaDeseada || prop.city || "Colombia";
  const priceLabel = businessLabel.includes("ARRIENDO")
    ? formatCopLabel(prop.rentPrice || prop.price)
    : formatCopLabel(prop.price || req.presupuestoMax);

  let sentWhatsapp = 0;
  let sentEmail = 0;

  for (const recipient of recipients) {
    const [u] = await db.select().from(users).where(eq(users.id, recipient.userId)).limit(1);
    // Solo cuentas registradas reales (con correo) reciben alertas privadas multicanal
    if (!u || !u.email) continue;

    const ent = await getUserEffectiveEntitlements(u.id, u.role);
    const prefs = normalizeMatchAlertPrefs((u as any).matchAlertPrefs);
    const verifiedPhone = (u as any).whatsappVerifiedAt
      ? normalizePhoneToE164((u as any).whatsappPhoneE164 || u.phone)
      : null;

    const channels = resolveEligibleMatchAlertChannels({
      score,
      planChannels: ent.plan.matchAlertChannels,
      userPrefs: prefs,
      hasVerifiedWhatsapp: Boolean(verifiedPhone),
      hasEmail: Boolean(u.email),
      isGroup1Member: false, // Grupo 1 se gestiona en group1CommunityService
    });

    for (const ch of channels) {
      const logChannel = ch === "whatsapp_dm" ? "whatsapp_private" : ch;
      const existing = await db
        .select({ id: notificationLogs.id })
        .from(notificationLogs)
        .where(
          and(
            eq(notificationLogs.matchId, matchId),
            eq(notificationLogs.brokerId, u.id),
            eq(notificationLogs.channel, logChannel),
          ),
        )
        .limit(1);
      if (existing.length > 0) continue;

      if (ch === "whatsapp_dm" && verifiedPhone) {
        const text = buildSafePrivateMatchAlertMessage({
          matchId,
          score,
          isOfferOwner: recipient.isOfferOwner,
          zone,
          priceLabel,
          businessLabel,
        });
        const ok = await sendWa(verifiedPhone, text);
        await db.insert(notificationLogs).values({
          matchId,
          brokerId: u.id,
          brokerPhone: verifiedPhone,
          channel: logChannel,
          status: ok ? "sent" : "failed",
          triggerSource: "multichannel_v35_02",
          sentAt: ok ? new Date() : null,
        });
        if (ok) sentWhatsapp++;
      } else if (ch === "email" && u.email) {
        const html = buildSafeMatchAlertEmailHtml({
          recipientName: u.name || "colega",
          matchId,
          score,
          isOfferOwner: recipient.isOfferOwner,
          zone,
          priceLabel,
          businessLabel,
        });
        const ok = await sendMail(
          u.email,
          `Nueva coincidencia #M${matchId} (${Math.round(score)}%) en Red VECY`,
          html,
        );
        await db.insert(notificationLogs).values({
          matchId,
          brokerId: u.id,
          brokerPhone: u.email,
          channel: logChannel,
          status: ok ? "sent" : "failed",
          triggerSource: "multichannel_v35_02",
          sentAt: ok ? new Date() : null,
        });
        if (ok) sentEmail++;
      }
    }
  }

  return { sentWhatsapp, sentEmail };
}
