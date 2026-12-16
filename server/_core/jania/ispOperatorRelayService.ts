import crypto from "crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { pendingSessions } from "../../../drizzle/schema";
import { getColombiaDateTimeContext } from "./parsers";
import { isDebtCollectionOrSpamScam } from "./trustedContacts";

export const ISP_RELAY_DEFAULT_TARGET_PHONE = "573166569719";
export const ISP_RELAY_DEFAULT_TARGET_JID = "573166569719@s.whatsapp.net";
export const ISP_RELAY_DEFAULT_UNTIL_ISO = "2027-01-20T23:59:59-05:00";
export const ISP_THREAD_TTL_MS = 35 * 24 * 60 * 60 * 1000;
export const ISP_RELAY_DB_SESSION_KEY = "isp_relay_tigo_movistar_threads_v1";
export const ISP_RELAY_BACKFILL_SESSION_KEY = "isp_relay_tigo_movistar_backfill_2026_12_04_v1";
export const ISP_RELAY_BACKFILL_SINCE_ISO = "2026-12-04T00:00:00-05:00";

export const KNOWN_TIGO_MOVISTAR_PHONES = new Set<string>([
  "573003330000",
  "573009128446",
  "573009120118",
  "573152333333",
  "573164444444",
  "573152330000",
]);

export const ADMIN_EXCLUDED_IDENTIFIERS = new Set<string>([
  "573192919978",
  "573166569719",
  "573188096811",
  "167108705018103",
  "225954035179724",
  "182781141344345",
  "218820279050385",
]);

export type IspDetectionReason =
  | "known_operator_phone"
  | "business_profile_name"
  | "known_isp_thread"
  | "brand_in_content"
  | "isp_field_technician_or_support";

export interface IspRelayConfig {
  enabled: boolean;
  untilIso: string;
  untilMs: number;
  targetJid: string;
  extraPhones: Set<string>;
}

export interface IspDetectionInput {
  senderId: string;
  rawPhone?: string;
  pushName?: string;
  verifiedBizName?: string;
  body?: string;
  fileName?: string;
  isAdmin?: boolean;
  isSelfChat?: boolean;
  now?: Date;
}

export interface IspDetectionResult {
  matched: boolean;
  reason?: IspDetectionReason;
  operatorLabel?: string;
}

export interface IspThreadRecord {
  operatorLabel: string;
  reason: string;
  lastSeenAt: number;
}

export interface IspRelaySendPayload {
  senderId: string;
  rawPhone?: string;
  pushName?: string;
  verifiedBizName?: string;
  body?: string;
  reason?: IspDetectionReason;
  operatorLabel?: string;
  imageBuffer?: string;
  pdfBuffer?: string;
  pdfMimeType?: string;
  pdfFileName?: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  now?: Date;
  sendDirect?: (targetJid: string, content: any, options?: any) => Promise<any>;
  store?: { set: (key: string, value: any) => Promise<any> };
}

const knownIspThreads = new Map<string, IspThreadRecord>();
const recentRelayDedupeMap = new Map<string, number>();
const DEDUPE_WINDOW_MS = 30 * 1000;
const MAX_THREAD_ENTRIES = 200;

function isTestEnv(): boolean {
  return process.env.NODE_ENV === "test";
}

function normalizePhoneDigits(value: string | undefined | null): string {
  if (!value) return "";
  const base = String(value).split("@")[0].split(":")[0].replace(/\D/g, "");
  if (base.length === 10 && base.startsWith("3")) {
    return `57${base}`;
  }
  return base;
}

function normalizeIdentifierKeys(identifiers: Array<string | undefined | null>): string[] {
  const keys = new Set<string>();
  for (const raw of identifiers) {
    const val = String(raw || "").trim();
    if (!val) continue;
    keys.add(val);
    const digits = normalizePhoneDigits(val);
    if (digits) keys.add(digits);
    const rawPart = val.split("@")[0].split(":")[0].replace(/\D/g, "");
    if (rawPart) keys.add(rawPart);
  }
  return Array.from(keys);
}

function isExcludedAdminIdentifier(
  senderId: string,
  rawPhone?: string,
  isAdmin?: boolean,
  isSelfChat?: boolean,
): boolean {
  if (isAdmin || isSelfChat) return true;
  const keys = normalizeIdentifierKeys([senderId, rawPhone]);
  return keys.some((k) => ADMIN_EXCLUDED_IDENTIFIERS.has(k));
}

export function getIspRelayConfig(): IspRelayConfig {
  const enabledFlag = String(process.env.ISP_RELAY_ENABLED ?? "false").trim().toLowerCase();
  const enabled = enabledFlag === "true" || enabledFlag === "1";
  const untilIso = String(process.env.ISP_RELAY_UNTIL_ISO || ISP_RELAY_DEFAULT_UNTIL_ISO).trim();
  const parsedUntil = Date.parse(untilIso);
  const untilMs = Number.isFinite(parsedUntil)
    ? parsedUntil
    : Date.parse(ISP_RELAY_DEFAULT_UNTIL_ISO);

  const rawTarget = String(process.env.ISP_RELAY_TARGET_JID || ISP_RELAY_DEFAULT_TARGET_JID).trim();
  let targetJid = ISP_RELAY_DEFAULT_TARGET_JID;
  if (rawTarget) {
    if (rawTarget.includes("@")) {
      targetJid = rawTarget;
    } else {
      const clean = normalizePhoneDigits(rawTarget) || ISP_RELAY_DEFAULT_TARGET_PHONE;
      targetJid = `${clean}@s.whatsapp.net`;
    }
  }

  const extraPhones = new Set<string>();
  const extraRaw = String(process.env.ISP_RELAY_EXTRA_PHONES || "").trim();
  if (extraRaw) {
    for (const part of extraRaw.split(",")) {
      const norm = normalizePhoneDigits(part);
      if (norm) extraPhones.add(norm);
    }
  }

  return { enabled, untilIso, untilMs, targetJid, extraPhones };
}

export function isIspRelayActive(now: Date = new Date()): { active: boolean; config: IspRelayConfig } {
  const config = getIspRelayConfig();
  if (!config.enabled) {
    return { active: false, config };
  }
  const active = now.getTime() <= config.untilMs;
  return { active, config };
}

export function extractWhatsAppBusinessMessageText(rawMsg: any): string {
  if (!rawMsg || typeof rawMsg !== "object") return "";
  const parts: string[] = [];

  const pushUnique = (val: unknown) => {
    const str = typeof val === "string" ? val.trim() : "";
    if (str && !parts.includes(str)) {
      parts.push(str);
    }
  };

  if (rawMsg.templateMessage) {
    const tmpl = rawMsg.templateMessage;
    const hydrated = tmpl.hydratedTemplate || tmpl.hydratedFourRowTemplate;
    if (hydrated) {
      pushUnique(hydrated.hydratedTitleText);
      pushUnique(hydrated.hydratedContentText);
      pushUnique(hydrated.hydratedFooterText);
      if (Array.isArray(hydrated.hydratedButtons)) {
        const btnLabels: string[] = [];
        for (const btn of hydrated.hydratedButtons) {
          const quick = btn?.quickReplyButton?.displayText;
          const urlBtn = btn?.urlButton
            ? `${btn.urlButton.displayText || "Enlace"} (${btn.urlButton.url || ""})`
            : "";
          const callBtn = btn?.callButton
            ? `${btn.callButton.displayText || "Llamar"} (${btn.callButton.phoneNumber || ""})`
            : "";
          const label = quick || urlBtn || callBtn;
          if (label && label.trim()) btnLabels.push(label.trim());
        }
        if (btnLabels.length > 0) {
          pushUnique(`Opciones: ${btnLabels.join(" | ")}`);
        }
      }
    }
  }

  if (rawMsg.interactiveMessage) {
    const inter = rawMsg.interactiveMessage;
    pushUnique(inter.header?.title);
    pushUnique(inter.header?.subtitle);
    pushUnique(inter.body?.text);
    pushUnique(inter.footer?.text);
    const nativeBtns = inter.nativeFlowMessage?.buttons;
    if (Array.isArray(nativeBtns)) {
      const btnLabels: string[] = [];
      for (const b of nativeBtns) {
        let label = b?.name || "";
        let extraUrl = "";
        if (typeof b?.buttonParamsJson === "string" && b.buttonParamsJson.trim()) {
          try {
            const parsed = JSON.parse(b.buttonParamsJson);
            label = parsed?.display_text || parsed?.title || label;
            if (parsed?.url) extraUrl = String(parsed.url);
            if (parsed?.copy_code) extraUrl = `Código: ${parsed.copy_code}`;
          } catch (_) {}
        }
        const formatted = extraUrl ? `${label} (${extraUrl})` : label;
        if (formatted && formatted.trim()) btnLabels.push(formatted.trim());
      }
      if (btnLabels.length > 0) {
        pushUnique(`Botones: ${btnLabels.join(" | ")}`);
      }
    }
  }

  if (rawMsg.buttonsMessage) {
    const bm = rawMsg.buttonsMessage;
    pushUnique(bm.contentText);
    pushUnique(bm.footerText);
    if (Array.isArray(bm.buttons)) {
      const btnLabels = bm.buttons
        .map((b: any) => b?.buttonText?.displayText)
        .filter((x: any) => typeof x === "string" && x.trim());
      if (btnLabels.length > 0) {
        pushUnique(`Opciones: ${btnLabels.join(" | ")}`);
      }
    }
  }

  if (rawMsg.listMessage) {
    const lm = rawMsg.listMessage;
    pushUnique(lm.title);
    pushUnique(lm.description);
    pushUnique(lm.buttonText);
    pushUnique(lm.footerText);
  }

  if (rawMsg.templateButtonReplyMessage) {
    pushUnique(rawMsg.templateButtonReplyMessage.selectedDisplayText);
  }
  if (rawMsg.buttonsResponseMessage) {
    pushUnique(rawMsg.buttonsResponseMessage.selectedDisplayText);
  }
  if (rawMsg.listResponseMessage) {
    pushUnique(rawMsg.listResponseMessage.title);
    pushUnique(rawMsg.listResponseMessage.description);
  }

  return parts.join("\n").trim();
}

function pruneExpiredThreads(nowMs: number): void {
  for (const [k, rec] of knownIspThreads.entries()) {
    if (nowMs - rec.lastSeenAt > ISP_THREAD_TTL_MS) {
      knownIspThreads.delete(k);
    }
  }
  if (knownIspThreads.size > MAX_THREAD_ENTRIES) {
    const sorted = Array.from(knownIspThreads.entries()).sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
    const removeCount = knownIspThreads.size - MAX_THREAD_ENTRIES;
    for (let i = 0; i < removeCount; i++) {
      knownIspThreads.delete(sorted[i][0]);
    }
  }
}

async function persistIspThreadsToDb(options?: {
  store?: { set: (key: string, value: any) => Promise<any> };
}): Promise<void> {
  const serialized: Record<string, IspThreadRecord> = {};
  for (const [k, v] of knownIspThreads.entries()) {
    serialized[k] = v;
  }
  try {
    if (options?.store) {
      await options.store.set(ISP_RELAY_DB_SESSION_KEY, serialized);
      return;
    }
    if (isTestEnv()) return;
    const db = await getDb();
    if (!db) return;
    await db
      .insert(pendingSessions)
      .values({
        jid: ISP_RELAY_DB_SESSION_KEY,
        sessionData: serialized as any,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: serialized as any,
          updatedAt: new Date(),
        },
      });
  } catch (err: any) {
    console.warn("[JANIA-ISP-RELAY] No se pudo persistir caché de hilos ISP:", err?.message || err);
  }
}

export async function rememberIspThread(
  identifiers: Array<string | undefined | null>,
  meta: { operatorLabel?: string; reason?: string; now?: Date },
  options?: { store?: { set: (key: string, value: any) => Promise<any> } },
): Promise<void> {
  const nowMs = (meta.now || new Date()).getTime();
  const keys = normalizeIdentifierKeys(identifiers);
  if (keys.length === 0) return;

  pruneExpiredThreads(nowMs);
  const record: IspThreadRecord = {
    operatorLabel: meta.operatorLabel || "Tigo / antes Movistar",
    reason: meta.reason || "detected",
    lastSeenAt: nowMs,
  };
  for (const key of keys) {
    if (!ADMIN_EXCLUDED_IDENTIFIERS.has(key)) {
      knownIspThreads.set(key, record);
    }
  }
  await persistIspThreadsToDb(options);
}

export function isKnownIspThread(
  identifiers: Array<string | undefined | null>,
  now: Date = new Date(),
): IspThreadRecord | null {
  const nowMs = now.getTime();
  pruneExpiredThreads(nowMs);
  const keys = normalizeIdentifierKeys(identifiers);
  for (const key of keys) {
    const rec = knownIspThreads.get(key);
    if (rec && nowMs - rec.lastSeenAt <= ISP_THREAD_TTL_MS) {
      return rec;
    }
  }
  return null;
}

export async function hydrateIspRelayThreadsFromDb(options?: {
  store?: { get: (key: string) => Promise<any> };
}): Promise<number> {
  try {
    let data: any = null;
    if (options?.store) {
      data = await options.store.get(ISP_RELAY_DB_SESSION_KEY);
    } else {
      if (isTestEnv()) return 0;
      const db = await getDb();
      if (!db) return 0;
      const rows = await db
        .select()
        .from(pendingSessions)
        .where(eq(pendingSessions.jid, ISP_RELAY_DB_SESSION_KEY))
        .limit(1);
      data = rows?.[0]?.sessionData || null;
    }

    if (!data || typeof data !== "object") return 0;
    const nowMs = Date.now();
    let loaded = 0;
    for (const [key, val] of Object.entries(data)) {
      const rec = val as IspThreadRecord;
      if (
        rec &&
        typeof rec.lastSeenAt === "number" &&
        nowMs - rec.lastSeenAt <= ISP_THREAD_TTL_MS &&
        !ADMIN_EXCLUDED_IDENTIFIERS.has(key)
      ) {
        knownIspThreads.set(key, {
          operatorLabel: rec.operatorLabel || "Tigo / antes Movistar",
          reason: rec.reason || "hydrated",
          lastSeenAt: rec.lastSeenAt,
        });
        loaded++;
      }
    }
    return loaded;
  } catch (err: any) {
    console.warn("[JANIA-ISP-RELAY] Error hidratando hilos ISP desde BD:", err?.message || err);
    return 0;
  }
}

export function resetIspRelayStateForTests(): void {
  knownIspThreads.clear();
  recentRelayDedupeMap.clear();
  if (typeof global !== "undefined") {
    delete (global as any).__lastIspRelayToEduardo;
    delete (global as any).__ispRelayHistoryForTests;
  }
}

const STRONG_REAL_ESTATE_MARKERS_RE =
  /\b(?:apartamento|apto|casa|finca|lote|bodega|oficina|local\s+comercial|habitaciones|alcobas|parqueaderos?|arriendo|canon|en\s+venta|vendo|compro|busco\s+(?:apto|apartamento|casa)|predial|chip\s+aaa|escritura|notar[ií]a|aval[uú]o|corretaje|match|#m\d+|inmueble)\b/i;

const EXPLICIT_TELECOM_SERVICE_MARKERS_RE =
  /\b(?:factura|cuenta\s+contrato|visita\s+t[eé]cnica|orden\s+de\s+servicio|t[eé]cnico|instalaci[oó]n|traslado|migraci[oó]n|fusi[oó]n|pqr|radicado|soporte\s+t[eé]cnico|m[oó]dem|router|decodificador|ont\b|plan\s+hogar|servicio\s+de\s+internet|tu\s+servicio|pago\s+oportuno|suspensi[oó]n|reconexi[oó]n|c[oó]digo\s+de\s+verificaci[oó]n|atenci[oó]n\s+al\s+cliente|asesor\s+(?:de\s+)?(?:tigo|movistar)|bienvenido\s+a\s+(?:tigo|movistar)|gracias\s+por\s+(?:contactar|escribir)\s+a\s+(?:tigo|movistar))\b/i;

const BRAND_IN_PROFILE_RE =
  /\b(?:tigo|movistar|mi\s*tigo|mi\s*movistar|colombia\s+telecomunicaciones|telef[oó]nica|millicom|une\s+epm|epm\s+telecomunicaciones)\b/i;

const BRAND_IN_CONTENT_RE =
  /(?:\b(?:tigo|movistar|mi\s*tigo|mi\s*movistar|tigo\s*une|colombia\s+telecomunicaciones|telef[oó]nica\s+colombia)\b|tigo\.com\.co|movistar\.co)/i;

const FIELD_TECH_VISIT_OR_SUPPORT_RE =
  /\b(?:visita\s+t[eé]cnica|t[eé]cnico\s+de\s+(?:internet|fibra|instalaci[oó]n|redes)|orden\s+de\s+(?:servicio|instalaci[oó]n|trabajo)|instalaci[oó]n\s+de\s+(?:internet|fibra)|soporte\s+t[eé]cnico|reparaci[oó]n\s+de\s+(?:internet|fibra|servicio)|falla\s+masiva|traslado\s+de\s+(?:internet|servicio)|migraci[oó]n\s+(?:de\s+)?(?:internet|fibra|hogar|operador)|agendamiento\s+de\s+visita\s+t[eé]cnica)\b/i;

const TELECOM_EQUIPMENT_OR_SERVICE_RE =
  /\b(?:fibra\s+[oó]ptica|internet\s+hogar|servicio\s+de\s+internet|m[oó]dem|router|ont\b|cablem[oó]dem|decodificador|velocidad\s+de\s+(?:internet|megas)|wifi\s+hogar|cuenta\s+contrato|operador\s+de\s+internet)\b/i;

const REAL_ESTATE_VISIT_GUARD_RE =
  /\b(?:visita\s+al\s+(?:inmueble|apto|apartamento|predio|edificio|proyecto)|ver\s+el\s+(?:apto|apartamento|inmueble|predio)|cliente\s+(?:comprador|interesado)|interesado\s+en\s+(?:comprar|arrendar))\b/i;

const TECHNICIAN_ROLE_RE =
  /\b(?:t[eé]cnic[oa]s?|instalador(?:es)?|cuadrilla|visita\s+t[eé]cnica|orden\s+de\s+(?:instalaci[oó]n|servicio|trabajo)|soporte\s+t[eé]cnico)\b/i;

const INSTALL_OR_VERIFY_SERVICE_RE =
  /\b(?:instalaci[oó]n|instalar|verificar\s+(?:el\s+)?servicio|verificaci[oó]n\s+(?:del\s+)?servicio|revisar\s+(?:el\s+)?servicio|revisi[oó]n\s+(?:del\s+)?servicio|activar\s+(?:el\s+)?servicio|activaci[oó]n\s+(?:del\s+)?servicio|restablecer\s+(?:el\s+)?servicio|servicio\s+de\s+instalaci[oó]n|confirmar\s+(?:la\s+)?(?:visita|instalaci[oó]n)|voy\s+en\s+camino|vamos\s+en\s+camino|en\s+porter[ií]a)\b/i;

const REAL_ESTATE_PROFILE_GUARD_RE =
  /\b(?:inmobiliari[oa]s?|bienes\s+ra[ií]ces|finca\s+ra[ií]z|corredor(?:a)?\s+inmobiliari[oa]|br[oó]ker|asesor(?:a)?\s+inmobiliari[oa])\b/i;

const LEGAL_PH_OR_JANIA_GUARD_RE =
  /\b(?:propiedad\s+horizontal|consejo\s+de\s+administraci[oó]n|copropietari[oa]s?|propietari[oa]s?|asamblea\s+de\s+copropietarios|ley\s+675|derecho\s+de\s+petici[oó]n|jania)\b/i;

function inferOperatorLabel(textToInspect: string): string {
  const lower = textToInspect.toLowerCase();
  const hasTigo = /\btigo\b|millicom|une/i.test(lower);
  const hasMovistar = /\bmovistar\b|colombia\s+telecomunicaciones|telef[oó]nica/i.test(lower);
  if (hasTigo && hasMovistar) return "Tigo / Movistar";
  if (hasTigo) return "Tigo (antes Movistar)";
  if (hasMovistar) return "Movistar (ahora Tigo)";
  return "Operador de Internet (Tigo / antes Movistar)";
}

export function detectTigoMovistarOperatorMessage(input: IspDetectionInput): IspDetectionResult {
  const now = input.now || new Date();
  const { active, config } = isIspRelayActive(now);
  if (!active) {
    return { matched: false };
  }

  if (isExcludedAdminIdentifier(input.senderId, input.rawPhone, input.isAdmin, input.isSelfChat)) {
    return { matched: false };
  }

  const phoneCandidates = normalizeIdentifierKeys([input.senderId, input.rawPhone]);
  const isKnownPhone = phoneCandidates.some(
    (p) => KNOWN_TIGO_MOVISTAR_PHONES.has(p) || config.extraPhones.has(p),
  );
  if (isKnownPhone) {
    const labelSource = [input.verifiedBizName, input.pushName, input.body].filter(Boolean).join(" ");
    return {
      matched: true,
      reason: "known_operator_phone",
      operatorLabel: inferOperatorLabel(labelSource),
    };
  }

  const profileText = [input.verifiedBizName, input.pushName].filter(Boolean).join(" ").trim();
  if (profileText && (BRAND_IN_PROFILE_RE.test(profileText) || (/^\s*une\s*$/i.test(profileText) && TELECOM_EQUIPMENT_OR_SERVICE_RE.test(input.body || "")))) {
    return {
      matched: true,
      reason: "business_profile_name",
      operatorLabel: inferOperatorLabel(profileText),
    };
  }

  const knownThread = isKnownIspThread([input.senderId, input.rawPhone], now);
  if (knownThread) {
    return {
      matched: true,
      reason: "known_isp_thread",
      operatorLabel: knownThread.operatorLabel,
    };
  }

  const contentText = [input.body, input.fileName].filter(Boolean).join(" \n ").trim();
  if (!contentText) {
    return { matched: false };
  }

  // Escudo anti-cobranza/estafa: jamás retransmitir casas de cobranza o estafas externas como si fueran técnicos/servicio del operador
  if (isDebtCollectionOrSpamScam(contentText, profileText)) {
    return { matched: false };
  }

  const hasRealEstateMarkers = STRONG_REAL_ESTATE_MARKERS_RE.test(contentText);
  const hasExplicitTelecomMarkers = EXPLICIT_TELECOM_SERVICE_MARKERS_RE.test(contentText);
  const hasRealEstateOrPhGuard =
    REAL_ESTATE_PROFILE_GUARD_RE.test(profileText) || LEGAL_PH_OR_JANIA_GUARD_RE.test(contentText);

  if (BRAND_IN_CONTENT_RE.test(contentText)) {
    if ((hasRealEstateMarkers || hasRealEstateOrPhGuard) && !hasExplicitTelecomMarkers) {
      return { matched: false };
    }
    return {
      matched: true,
      reason: "brand_in_content",
      operatorLabel: inferOperatorLabel(contentText),
    };
  }

  if (
    !hasRealEstateMarkers &&
    !hasRealEstateOrPhGuard &&
    FIELD_TECH_VISIT_OR_SUPPORT_RE.test(contentText) &&
    TELECOM_EQUIPMENT_OR_SERVICE_RE.test(contentText)
  ) {
    return {
      matched: true,
      reason: "isp_field_technician_or_support",
      operatorLabel: "Técnico / Soporte Internet Hogar (Tigo / Movistar)",
    };
  }

  if (
    !hasRealEstateMarkers &&
    !hasRealEstateOrPhGuard &&
    !REAL_ESTATE_VISIT_GUARD_RE.test(contentText) &&
    TECHNICIAN_ROLE_RE.test(contentText) &&
    INSTALL_OR_VERIFY_SERVICE_RE.test(contentText)
  ) {
    return {
      matched: true,
      reason: "isp_field_technician_or_support",
      operatorLabel: "Técnicos de Instalación / Verificación (Tigo / antes Movistar)",
    };
  }

  return { matched: false };
}

function getReasonHumanLabel(reason?: IspDetectionReason): string {
  switch (reason) {
    case "known_operator_phone":
      return "Línea oficial del operador";
    case "business_profile_name":
      return "Perfil verificado / nombre comercial Tigo-Movistar";
    case "known_isp_thread":
      return "Hilo previo identificado del operador de internet";
    case "brand_in_content":
      return "Mención oficial Tigo / Movistar / Colombia Telecomunicaciones en mensaje o documento";
    case "isp_field_technician_or_support":
      return "Técnico de campo / soporte de servicio de internet";
    default:
      return "Operador de internet";
  }
}

export function buildIspOperatorRelayMessage(payload: {
  senderId: string;
  rawPhone?: string;
  pushName?: string;
  verifiedBizName?: string;
  body?: string;
  reason?: IspDetectionReason;
  operatorLabel?: string;
  hasImage?: boolean;
  hasPdf?: boolean;
  pdfFileName?: string;
  hasAudio?: boolean;
  now?: Date;
}): string {
  const colCtx = getColombiaDateTimeContext(payload.now || new Date());
  const hourStr = String(colCtx.hour).padStart(2, "0");
  const minStr = String(colCtx.minute).padStart(2, "0");
  const fechaColombia = `${colCtx.weekdayCapitalized}, ${colCtx.dayOfMonth} de ${colCtx.monthName} de ${colCtx.year} - ${hourStr}:${minStr} (hora Colombia)`;

  const cleanPhone = normalizePhoneDigits(payload.rawPhone || payload.senderId);
  const looksLikePhone = /^57\d{10}$/.test(cleanPhone) || /^\d{10,13}$/.test(cleanPhone);
  const senderDisplay = looksLikePhone
    ? `+${cleanPhone} (https://wa.me/${cleanPhone})`
    : payload.senderId;

  const profileName =
    [payload.verifiedBizName, payload.pushName].find((x) => x && x.trim()) ||
    "Remitente sin nombre comercial";

  const attachments: string[] = [];
  if (payload.hasPdf) {
    attachments.push(`📄 Documento PDF${payload.pdfFileName ? ` (${payload.pdfFileName})` : ""}`);
  }
  if (payload.hasImage) {
    attachments.push("🖼️ Imagen / Captura");
  }
  if (payload.hasAudio) {
    attachments.push("🎙️ Nota de voz / Audio");
  }

  const rawBody = (payload.body || "").trim();
  const bodySnippet =
    rawBody.length > 3500
      ? `${rawBody.slice(0, 3500)}\n...[mensaje truncado por longitud]`
      : rawBody || "[Mensaje multimedia sin texto]";

  return (
    `📡 *JanIA — Retransmisión Operador de Internet (${payload.operatorLabel || "Tigo / antes Movistar"})*\n\n` +
    `Eduardo, llegó este mensaje a la línea de JanIA (+57 319 291 9978) y te lo retransmito al instante a $0 COP (en silencio total hacia el remitente):\n\n` +
    `🏢 *Operador / Perfil:* ${profileName}\n` +
    `📲 *Remitente:* ${senderDisplay}\n` +
    `🕒 *Recibido:* ${fechaColombia}\n` +
    `🔎 *Criterio:* ${getReasonHumanLabel(payload.reason)}\n` +
    (attachments.length > 0 ? `📎 *Adjuntos reenviados:* ${attachments.join(" | ")}\n` : "") +
    `\n💬 *Contenido recibido:*\n` +
    `"${bodySnippet}"\n\n` +
    `🔇 *Estado frente al operador:* JanIA guardó silencio absoluto (sin respuesta automática ni consumo de IA).`
  );
}

function buildDedupeFingerprint(payload: IspRelaySendPayload): string {
  const senderKey = normalizePhoneDigits(payload.rawPhone || payload.senderId) || payload.senderId;
  const hash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        senderKey,
        body: (payload.body || "").trim(),
        hasImg: Boolean(payload.imageBuffer),
        hasPdf: Boolean(payload.pdfBuffer),
        hasAudio: Boolean(payload.audioBuffer?.length),
        pdfName: payload.pdfFileName || "",
      }),
    )
    .digest("hex")
    .slice(0, 20);
  return `${senderKey}:${hash}`;
}

export async function relayIspOperatorMessageToEduardo(
  payload: IspRelaySendPayload,
): Promise<{
  relayed: boolean;
  deduplicated?: boolean;
  targetJid: string;
  messageText: string;
  attachmentsSent: number;
  error?: string;
}> {
  const { active, config } = isIspRelayActive(payload.now || new Date());
  if (!active) {
    return {
      relayed: false,
      targetJid: config.targetJid,
      messageText: "",
      attachmentsSent: 0,
      error: "ISP relay expirado o deshabilitado",
    };
  }

  const nowMs = (payload.now || new Date()).getTime();
  for (const [k, ts] of recentRelayDedupeMap.entries()) {
    if (nowMs - ts > DEDUPE_WINDOW_MS) {
      recentRelayDedupeMap.delete(k);
    }
  }

  const dedupeKey = buildDedupeFingerprint(payload);
  const previousTs = recentRelayDedupeMap.get(dedupeKey);
  if (previousTs && nowMs - previousTs <= DEDUPE_WINDOW_MS) {
    return {
      relayed: false,
      deduplicated: true,
      targetJid: config.targetJid,
      messageText: "",
      attachmentsSent: 0,
    };
  }
  recentRelayDedupeMap.set(dedupeKey, nowMs);

  await rememberIspThread(
    [payload.senderId, payload.rawPhone],
    {
      operatorLabel: payload.operatorLabel || "Tigo / antes Movistar",
      reason: payload.reason || "detected",
      now: payload.now || new Date(),
    },
    payload.store ? { store: payload.store } : undefined,
  );

  const messageText = buildIspOperatorRelayMessage({
    senderId: payload.senderId,
    rawPhone: payload.rawPhone,
    pushName: payload.pushName,
    verifiedBizName: payload.verifiedBizName,
    body: payload.body,
    reason: payload.reason,
    operatorLabel: payload.operatorLabel,
    hasImage: Boolean(payload.imageBuffer),
    hasPdf: Boolean(payload.pdfBuffer),
    pdfFileName: payload.pdfFileName,
    hasAudio: Boolean(payload.audioBuffer && payload.audioBuffer.length > 0),
    now: payload.now,
  });

  if (isTestEnv() && !payload.sendDirect) {
    const record = {
      senderId: payload.senderId,
      rawPhone: payload.rawPhone,
      targetJid: config.targetJid,
      messageText,
      hasImage: Boolean(payload.imageBuffer),
      hasPdf: Boolean(payload.pdfBuffer),
      hasAudio: Boolean(payload.audioBuffer && payload.audioBuffer.length > 0),
      timestamp: nowMs,
    };
    (global as any).__lastIspRelayToEduardo = record;
    const historyList = Array.isArray((global as any).__ispRelayHistoryForTests)
      ? (global as any).__ispRelayHistoryForTests
      : [];
    historyList.push(record);
    (global as any).__ispRelayHistoryForTests = historyList;
    return {
      relayed: true,
      targetJid: config.targetJid,
      messageText,
      attachmentsSent:
        Number(Boolean(payload.imageBuffer)) +
        Number(Boolean(payload.pdfBuffer)) +
        Number(Boolean(payload.audioBuffer?.length)),
    };
  }

  let sendFn = payload.sendDirect;
  if (!sendFn) {
    const { janiaMatchBot } = await import("../whatsapp-match");
    if (janiaMatchBot && typeof janiaMatchBot.sendDirectMessage === "function") {
      sendFn = janiaMatchBot.sendDirectMessage.bind(janiaMatchBot);
    }
  }

  if (!sendFn) {
    return {
      relayed: false,
      targetJid: config.targetJid,
      messageText,
      attachmentsSent: 0,
      error: "Socket WhatsApp no disponible para retransmisión",
    };
  }

  const sendOpts = {
    allowDirectMessage: true,
    isTransactionalNotification: true,
  };

  let attachmentsSent = 0;
  try {
    await sendFn(config.targetJid, messageText, sendOpts);

    if (payload.imageBuffer) {
      const imgBuf = Buffer.from(payload.imageBuffer, "base64");
      await sendFn(
        config.targetJid,
        {
          image: imgBuf,
          caption: `🖼️ Imagen reenviada de ${payload.operatorLabel || "Tigo / Movistar"}`,
        },
        sendOpts,
      );
      attachmentsSent++;
    }

    if (payload.pdfBuffer) {
      const docBuf = Buffer.from(payload.pdfBuffer, "base64");
      await sendFn(
        config.targetJid,
        {
          document: docBuf,
          mimetype: payload.pdfMimeType || "application/pdf",
          fileName: payload.pdfFileName || "documento_tigo_movistar.pdf",
          caption: `📄 Documento reenviado de ${payload.operatorLabel || "Tigo / Movistar"}`,
        },
        sendOpts,
      );
      attachmentsSent++;
    }

    if (payload.audioBuffer && payload.audioBuffer.length > 0) {
      await sendFn(
        config.targetJid,
        {
          audio: payload.audioBuffer,
          mimetype: payload.audioMimeType || "audio/ogg; codecs=opus",
          ptt: false,
        },
        sendOpts,
      );
      attachmentsSent++;
    }

    console.log(
      `[JANIA-ISP-RELAY] ✅ Mensaje del operador (${payload.operatorLabel}) retransmitido a ${config.targetJid} (adjuntos: ${attachmentsSent}).`,
    );

    return {
      relayed: true,
      targetJid: config.targetJid,
      messageText,
      attachmentsSent,
    };
  } catch (err: any) {
    console.error("[JANIA-ISP-RELAY] ❌ Error retransmitiendo mensaje del operador:", err?.message || err);
    return {
      relayed: false,
      targetJid: config.targetJid,
      messageText,
      attachmentsSent,
      error: err?.message || String(err),
    };
  }
}


export interface HistoricalDmCandidate {
  senderId: string;
  rawPhone?: string;
  pushName?: string;
  verifiedBizName?: string;
  body: string;
  receivedAt: Date;
  source?: "whatsapp_inbox_messages" | "messages" | "pending_sessions";
}

export interface DetectedRetroactiveIspMessage extends HistoricalDmCandidate {
  reason?: IspDetectionReason;
  operatorLabel?: string;
}

export function formatRetroactiveIspReportMessage(
  foundMessages: DetectedRetroactiveIspMessage[],
  sinceIso: string = ISP_RELAY_BACKFILL_SINCE_ISO,
  now: Date = new Date(),
): string {
  const sinceDate = new Date(sinceIso);
  const sinceCtx = getColombiaDateTimeContext(Number.isFinite(sinceDate.getTime()) ? sinceDate : now);
  const sinceLabel = `${sinceCtx.weekdayCapitalized} ${sinceCtx.dayOfMonth} de ${sinceCtx.monthName} de ${sinceCtx.year}`;

  if (foundMessages.length === 0) {
    return (
      `📡 *JanIA — Revisión de Mensajes Tigo / antes Movistar (desde ${sinceLabel})*\n\n` +
      `Eduardo, revisé el historial registrado en la línea de JanIA (+57 319 291 9978) desde ayer (${sinceLabel}) hasta este momento y *no encontré mensajes previos* del operador Tigo (antes Movistar) ni de técnicos de instalación/verificación.\n\n` +
      `✅ A partir de este instante queda activa la retransmisión automática 24/7 a $0 COP (vigente hasta el 20 de enero de 2027) para reenviarte de inmediato al +57 316 656 9719 cualquier mensaje o adjunto que llegue de ellos, guardando silencio total frente al remitente.`
    );
  }

  const lines = foundMessages.slice(0, 15).map((item, idx) => {
    const colCtx = getColombiaDateTimeContext(item.receivedAt);
    const hh = String(colCtx.hour).padStart(2, "0");
    const mm = String(colCtx.minute).padStart(2, "0");
    const fechaStr = `${colCtx.weekdayCapitalized} ${colCtx.dayOfMonth} de ${colCtx.monthName} ${colCtx.year}, ${hh}:${mm} (hora Colombia)`;
    const cleanPhone = normalizePhoneDigits(item.rawPhone || item.senderId);
    const looksLikePhone = /^57\d{10}$/.test(cleanPhone) || /^\d{10,13}$/.test(cleanPhone);
    const senderDisp = looksLikePhone
      ? `+${cleanPhone} (https://wa.me/${cleanPhone})`
      : item.senderId;
    const profileDisp = [item.verifiedBizName, item.pushName].find((x) => x && x.trim()) || "Sin nombre";
    const snippet = item.body.trim().length > 900
      ? `${item.body.trim().slice(0, 900)}...`
      : item.body.trim();

    return (
      `*${idx + 1}. ${item.operatorLabel || "Tigo / antes Movistar"}*\n` +
      `🕒 *Cuándo lo enviaron:* ${fechaStr}\n` +
      `🏢 *Perfil / Nombre:* ${profileDisp}\n` +
      `📲 *Número / ID:* ${senderDisp}\n` +
      `💬 *Mensaje:* "${snippet}"`
    );
  });

  return (
    `📡 *JanIA — Mensajes Previos Encontrados de Tigo / antes Movistar (desde ${sinceLabel})*\n\n` +
    `Eduardo, revisé el historial recibido en la línea de JanIA (+57 319 291 9978) y encontré *${foundMessages.length}* mensaje(s) del operador o técnicos de instalación:\n\n` +
    `${lines.join("\n\n")}\n\n` +
    `✅ Además, la retransmisión automática en tiempo real a $0 COP ya quedó activa hasta el 20 de enero de 2027 para reenviarte aquí (+57 316 656 9719) cualquier nuevo mensaje que llegue hoy o en los próximos días.`
  );
}

async function fetchHistoricalDmCandidatesFromDb(sinceDate: Date): Promise<HistoricalDmCandidate[]> {
  const candidates: HistoricalDmCandidate[] = [];
  if (isTestEnv()) return candidates;

  const db = await getDb();
  if (!db) return candidates;

  // 1) Tabla whatsapp_inbox_messages (si existe en el esquema desplegado)
  try {
    const res: any = await db.execute(sql`
      SELECT chat_jid, sender_jid, sender_name, sender_phone, body, created_at
      FROM whatsapp_inbox_messages
      WHERE created_at >= ${sinceDate}
        AND chat_jid NOT LIKE '%@g.us'
        AND direction = 'inbound'
      ORDER BY created_at ASC
      LIMIT 300
    `);
    const rows = Array.isArray(res) ? res : (res?.rows ?? []);
    for (const r of rows) {
      if (!r?.body) continue;
      candidates.push({
        senderId: String(r.sender_jid || r.chat_jid || ""),
        rawPhone: r.sender_phone ? String(r.sender_phone) : undefined,
        pushName: r.sender_name ? String(r.sender_name) : undefined,
        body: String(r.body),
        receivedAt: r.created_at ? new Date(r.created_at) : new Date(),
        source: "whatsapp_inbox_messages",
      });
    }
  } catch (_) {}

  // 2) Tabla messages + conversations
  try {
    const res: any = await db.execute(sql`
      SELECT c."sessionId" AS session_id, m.content AS body, m."createdAt" AS created_at
      FROM messages m
      JOIN conversations c ON c.id = m."conversationId"
      WHERE m."createdAt" >= ${sinceDate}
        AND c."sessionId" NOT LIKE '%@g.us'
        AND m.role = 'user'
      ORDER BY m."createdAt" ASC
      LIMIT 300
    `);
    const rows = Array.isArray(res) ? res : (res?.rows ?? []);
    for (const r of rows) {
      if (!r?.body) continue;
      candidates.push({
        senderId: String(r.session_id || ""),
        rawPhone: String(r.session_id || ""),
        body: String(r.body),
        receivedAt: r.created_at ? new Date(r.created_at) : new Date(),
        source: "messages",
      });
    }
  } catch (_) {}

  // 3) Tabla pendingSessions (dm_history:*)
  try {
    const res: any = await db.execute(sql`
      SELECT jid, "sessionData" AS session_data, "updatedAt" AS updated_at
      FROM "pendingSessions"
      WHERE "updatedAt" >= ${sinceDate}
        AND jid LIKE 'dm_history:%'
      ORDER BY "updatedAt" ASC
      LIMIT 200
    `);
    const rows = Array.isArray(res) ? res : (res?.rows ?? []);
    const sinceMs = sinceDate.getTime();
    for (const r of rows) {
      const rawJid = String(r.jid || "").replace(/^dm_history:/, "");
      const historyArr = Array.isArray(r.session_data) ? r.session_data : [];
      for (const turn of historyArr) {
        if (turn?.role !== "user" || !turn?.content) continue;
        const tsMs = typeof turn.ts === "number" ? turn.ts : new Date(r.updated_at || Date.now()).getTime();
        if (tsMs < sinceMs) continue;
        candidates.push({
          senderId: rawJid,
          rawPhone: rawJid,
          body: String(turn.content),
          receivedAt: new Date(tsMs),
          source: "pending_sessions",
        });
      }
    }
  } catch (_) {}

  return candidates;
}

export async function runIspRelayRetroactiveBackfillOnce(options?: {
  sinceIso?: string;
  now?: Date;
  store?: { get: (key: string) => Promise<any>; set: (key: string, value: any) => Promise<any> };
  fetchHistoricalMessages?: () => Promise<HistoricalDmCandidate[]>;
  sendDirect?: (targetJid: string, content: any, options?: any) => Promise<any>;
  waitForSocketReady?: () => Promise<boolean>;
}): Promise<{
  executed: boolean;
  skippedReason?: "inactive" | "already_done" | "socket_not_ready" | "send_failed";
  foundCount: number;
  reportText?: string;
}> {
  const now = options?.now || new Date();
  const { active, config } = isIspRelayActive(now);
  if (!active) {
    return { executed: false, skippedReason: "inactive", foundCount: 0 };
  }

  const sinceIso = options?.sinceIso || ISP_RELAY_BACKFILL_SINCE_ISO;
  const parsedSince = new Date(sinceIso);
  const sinceDate = Number.isFinite(parsedSince.getTime())
    ? parsedSince
    : new Date(ISP_RELAY_BACKFILL_SINCE_ISO);

  // Verificar idempotencia
  try {
    let existingState: any = null;
    if (options?.store) {
      existingState = await options.store.get(ISP_RELAY_BACKFILL_SESSION_KEY);
    } else if (!isTestEnv()) {
      const db = await getDb();
      if (db) {
        const rows = await db
          .select()
          .from(pendingSessions)
          .where(eq(pendingSessions.jid, ISP_RELAY_BACKFILL_SESSION_KEY))
          .limit(1);
        existingState = rows?.[0]?.sessionData || null;
      }
    }
    if (existingState?.done === true) {
      return { executed: false, skippedReason: "already_done", foundCount: Number(existingState.foundCount || 0) };
    }
  } catch (_) {}

  const candidates = options?.fetchHistoricalMessages
    ? await options.fetchHistoricalMessages()
    : await fetchHistoricalDmCandidatesFromDb(sinceDate);

  const seenKeys = new Set<string>();
  const matchedMessages: DetectedRetroactiveIspMessage[] = [];

  for (const cand of candidates) {
    if (!cand?.body || cand.receivedAt.getTime() < sinceDate.getTime()) continue;
    const detection = detectTigoMovistarOperatorMessage({
      senderId: cand.senderId,
      rawPhone: cand.rawPhone,
      pushName: cand.pushName,
      verifiedBizName: cand.verifiedBizName,
      body: cand.body,
      now,
    });
    if (!detection.matched) continue;

    const senderNorm = normalizePhoneDigits(cand.rawPhone || cand.senderId) || cand.senderId;
    const minuteBucket = Math.floor(cand.receivedAt.getTime() / 60000);
    const dedupeSig = `${senderNorm}|${minuteBucket}|${cand.body.trim().slice(0, 120)}`;
    if (seenKeys.has(dedupeSig)) continue;
    seenKeys.add(dedupeSig);

    matchedMessages.push({
      ...cand,
      reason: detection.reason,
      operatorLabel: detection.operatorLabel,
    });
  }

  matchedMessages.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());

  for (const item of matchedMessages) {
    await rememberIspThread(
      [item.senderId, item.rawPhone],
      {
        operatorLabel: item.operatorLabel,
        reason: item.reason || "retroactive_backfill",
        now,
      },
      options?.store ? { store: options.store } : undefined,
    );
  }

  const reportText = formatRetroactiveIspReportMessage(matchedMessages, sinceIso, now);

  let sendFn = options?.sendDirect;
  if (!sendFn && !isTestEnv()) {
    const ready = options?.waitForSocketReady
      ? await options.waitForSocketReady()
      : await (async () => {
          for (let i = 0; i < 24; i++) {
            try {
              const { janiaMatchBot } = await import("../whatsapp-match");
              if (janiaMatchBot?.isReady && janiaMatchBot?.sock) {
                return true;
              }
            } catch (_) {}
            await new Promise((r) => setTimeout(r, 5000));
          }
          return false;
        })();

    if (!ready) {
      return { executed: false, skippedReason: "socket_not_ready", foundCount: matchedMessages.length, reportText };
    }

    const { janiaMatchBot } = await import("../whatsapp-match");
    if (janiaMatchBot && typeof janiaMatchBot.sendDirectMessage === "function") {
      sendFn = janiaMatchBot.sendDirectMessage.bind(janiaMatchBot);
    }
  }

  if (isTestEnv() && !sendFn) {
    (global as any).__lastIspRetroactiveReportToEduardo = {
      targetJid: config.targetJid,
      foundCount: matchedMessages.length,
      reportText,
    };
  } else if (sendFn) {
    try {
      await sendFn(config.targetJid, reportText, {
        allowDirectMessage: true,
        isTransactionalNotification: true,
      });
    } catch (err: any) {
      console.warn("[JANIA-ISP-RELAY] Error enviando reporte retroactivo:", err?.message || err);
      return { executed: false, skippedReason: "send_failed", foundCount: matchedMessages.length, reportText };
    }
  } else {
    return { executed: false, skippedReason: "socket_not_ready", foundCount: matchedMessages.length, reportText };
  }

  const donePayload = {
    done: true,
    checkedAt: now.toISOString(),
    sinceIso,
    foundCount: matchedMessages.length,
  };
  try {
    if (options?.store) {
      await options.store.set(ISP_RELAY_BACKFILL_SESSION_KEY, donePayload);
    } else if (!isTestEnv()) {
      const db = await getDb();
      if (db) {
        await db
          .insert(pendingSessions)
          .values({
            jid: ISP_RELAY_BACKFILL_SESSION_KEY,
            sessionData: donePayload as any,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: pendingSessions.jid,
            set: {
              sessionData: donePayload as any,
              updatedAt: new Date(),
            },
          });
      }
    }
  } catch (err: any) {
    console.warn("[JANIA-ISP-RELAY] Error marcando backfill completado en BD:", err?.message || err);
  }

  return {
    executed: true,
    foundCount: matchedMessages.length,
    reportText,
  };
}
