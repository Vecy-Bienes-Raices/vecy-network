/**
 * VECY BIENES RAÍCES — Servicio pasivo de captura y reempaquetado editorial de Meta AI (v35.36.0)
 *
 * Escucha de forma 100 % pasiva (SIN responder ni reaccionar) el reporte diario inmobiliario
 * que Meta AI envía al WhatsApp de JanIA (+57 319 291 9978) a las 8:00 a. m., guarda texto
 * e imagen (aunque lleguen en mensajes separados y en cualquier orden) y los transforma en
 * una publicación ágil y de alto marketing propio de VECY BIENES RAÍCES para las 8:45 a. m.
 *
 * Costo en producción y tests: $0 COP (allowPaidFailover: false y skipLlm en NODE_ENV=test).
 */
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { VECY_OFFICIAL_GROUPS, VECY_SOCIAL_NETWORKS } from "../../../shared/const";
import { getDb } from "../../db";
import { invokeLLM } from "../llm";

export const META_AI_DIGEST_SESSION_KEY = "vecy_meta_ai_daily_digest_v1";
const MAX_STORED_DIGEST_DAYS = 7;
const MIN_IMAGE_BYTES = 5_000;
const MIN_DIGEST_TEXT_CHARS = 180;

export interface CapturedMetaAiDigest {
  dateBogota: string;
  rawText?: string;
  cleanedText?: string;
  imagePath?: string;
  messageIds: string[];
  updatedAt: string;
  consumedAt?: string;
}

interface MetaAiDigestStore {
  digestsByDate: Record<string, CapturedMetaAiDigest>;
}

let memoryStore: MetaAiDigestStore = {
  digestsByDate: {},
};

export function resetMetaAiDigestForTests(): void {
  memoryStore = { digestsByDate: {} };
}

function getBogotaDateStringLocal(d: Date = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
}

/**
 * Identifica exclusivamente a Meta AI.
 * Excluye explícitamente a Virgin Mobile y cuentas de sistema 0@s.whatsapp.net.
 */
export function isMetaAiSender(params: {
  senderId?: string;
  rawPhone?: string;
  pushName?: string;
}): boolean {
  const senderId = String(params.senderId || "").toLowerCase();
  const rawPhone = String(params.rawPhone || "").replace(/\D/g, "");
  const pushName = String(params.pushName || "");

  // Exclusiones explícitas de operadores / sistema
  if (
    senderId.includes("3192510001") ||
    rawPhone === "573192510001" ||
    rawPhone === "3192510001" ||
    senderId.includes("148150702633067") ||
    rawPhone === "148150702633067" ||
    /virgin[\s_-]?mobile/i.test(pushName) ||
    senderId.startsWith("0@")
  ) {
    return false;
  }

  return (
    senderId.includes("@bot") ||
    senderId.includes("13135550002") ||
    rawPhone === "13135550002" ||
    senderId.includes("867051314767696") ||
    rawPhone === "867051314767696" ||
    /meta[\s_-]?ai/i.test(pushName)
  );
}

/**
 * Extrae texto de mensajes de Meta AI contemplando envolturas de bot/edición/streaming
 * (`botInvokeMessage`, `editedMessage`, `protocolMessage.editedMessage`, `richResponseMessage`, etc.).
 */
export function extractMetaAiMessageText(rawMsg: any): string {
  if (!rawMsg || typeof rawMsg !== "object") return "";

  let node: any = rawMsg;
  for (let i = 0; i < 6; i += 1) {
    const next =
      node?.botInvokeMessage?.message ||
      node?.editedMessage?.message ||
      node?.protocolMessage?.editedMessage ||
      node?.ephemeralMessage?.message ||
      node?.documentWithCaptionMessage?.message ||
      node?.viewOnceMessage?.message ||
      node?.viewOnceMessageV2?.message;
    if (!next || typeof next !== "object") break;
    node = next;
  }

  const parts: string[] = [];
  const push = (val: unknown) => {
    if (typeof val === "string" && val.trim()) {
      parts.push(val.trim());
    }
  };

  push(node?.conversation);
  push(node?.extendedTextMessage?.text);
  push(node?.imageMessage?.caption);
  push(node?.documentMessage?.caption);
  push(node?.videoMessage?.caption);

  const rich = node?.richResponseMessage;
  if (rich && typeof rich === "object") {
    push(rich?.text);
    push(rich?.body);
    if (Array.isArray(rich?.submessages)) {
      for (const sub of rich.submessages) {
        if (!sub || typeof sub !== "object") continue;
        push(sub?.messageText);
        push(sub?.text);
        push(sub?.markdown);
        push(sub?.caption);
      }
    }
  }

  push(node?.interactiveMessage?.body?.text);
  push(node?.buttonsMessage?.contentText);
  push(node?.templateMessage?.hydratedTemplate?.hydratedContentText);

  return parts.join("\n").trim();
}

const REAL_ESTATE_KEYWORD_PATTERNS: RegExp[] = [
  /vivienda/i,
  /inmobiliari/i,
  /arriendo/i,
  /arrendamiento/i,
  /compraventa/i,
  /hipotec/i,
  /\bsmmlv\b/i,
  /\bvis\b/i,
  /\bipc\b/i,
  /ley\s*820/i,
  /notari/i,
  /corretaje/i,
  /predial/i,
  /metro\s+cuadrado/i,
  /m²/i,
  /aval[uú]o/i,
  /\bacm\b/i,
  /\bdtf\b/i,
  /\bibr\b/i,
  /banrep/i,
  /escritura/i,
  /registro/i,
  /catastr/i,
  /propiedad\s+horizontal/i,
  /c[oó]digo\s+de\s+comercio/i,
  /exclusividad/i,
  /inmueble/i,
];

/**
 * Valida que el texto sea realmente un reporte inmobiliario/jurídico/financiero y no
 * una confirmación administrativa corta de configuración de Meta AI.
 */
export function isRealEstateMetaAiDigest(text: string): boolean {
  const clean = String(text || "").trim();
  if (clean.length < MIN_DIGEST_TEXT_CHARS) return false;

  // Rechazar confirmaciones administrativas de programación de tareas
  if (
    /^s[ií],\s*ya\s+qued[oó]\s+as[ií]/i.test(clean) ||
    /^listo\.\s*te\s+enviar[eé]/i.test(clean) ||
    /¿a\s+qu[eé]\s+hora\s+lo\s+quieres/i.test(clean) ||
    /^perfecto,\s*te\s+armo\s+un\s+resumen/i.test(clean)
  ) {
    return false;
  }

  let hits = 0;
  for (const re of REAL_ESTATE_KEYWORD_PATTERNS) {
    if (re.test(clean)) {
      hits += 1;
      if (hits >= 2) return true;
    }
  }
  return false;
}

const COMPETITOR_BRAND_REGEX =
  /\b(?:wasi(?:\.co)?|qrador(?:\.com)?|metrocuadrado(?:\.com)?|fincara[ií]z(?:\.com\.co)?|ciencuadras(?:\.com)?)\b/gi;

/**
 * Limpia rastros de la interfaz de Meta AI, citas de dominios externos y menciones
 * a marcas competidoras, preservando `vecygroup.com` y portales `.gov.co` oficiales.
 */
export function sanitizeMetaAiRawDigest(rawText: string): string {
  if (!rawText) return "";

  const lines = String(rawText)
    .replace(/\r\n/g, "\n")
    .split("\n");

  const cleanedLines: string[] = [];
  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push("");
      continue;
    }

    // Descartar etiquetas de interfaz o promesas conversacionales de Meta AI
    if (
      /^noticias\s+diarias\s+bienes\s+ra[ií]ces$/i.test(trimmed) ||
      /^diario\s+a\s+las\s+\d{1,2}:\d{2}\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)?$/i.test(trimmed) ||
      /^ver\s+detalles$/i.test(trimmed) ||
      /^ma[ñn]ana\s+sigo\s+con\b/i.test(trimmed) ||
      /^s[ií],\s*ya\s+qued[oó]\s+as[ií]\b/i.test(trimmed) ||
      /^hoy$/i.test(trimmed) ||
      /^ayer$/i.test(trimmed)
    ) {
      continue;
    }

    // Eliminar citas inline de dominios no oficiales (preservar vecygroup.com y *.gov.co)
    line = line.replace(
      /\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com(?:\.co)?|co|org(?:\.co)?|net))\b/gi,
      (match) => {
        const lower = match.toLowerCase();
        if (lower === "vecygroup.com" || lower.endsWith(".vecygroup.com")) {
          return match;
        }
        if (lower.endsWith(".gov.co")) {
          return match;
        }
        return "";
      },
    );

    // Eliminar cualquier marca competidora residual
    line = line.replace(COMPETITOR_BRAND_REGEX, "");

    // Limpiar signos de puntuación huérfanos y espacios múltiples
    line = line
      .replace(/\(\s*\)/g, "")
      .replace(/\[\s*\]/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([.,;:!?])/g, "$1")
      .trim();

    if (line) {
      cleanedLines.push(line);
    }
  }

  return cleanedLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sanitizeFinalMarketingCopy(text: string): string {
  return String(text || "")
    .replace(COMPETITOR_BRAND_REGEX, "otros portales o sistemas")
    .replace(/\bwompi\b/gi, "pago seguro en línea")
    .replace(/whatsapp\s+empresarial/gi, "Marca Blanca Total")
    .replace(/\bVECY\s+NETWORK\b/gi, "VECY BIENES RAÍCES")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function pruneStore(store: MetaAiDigestStore): MetaAiDigestStore {
  const keys = Object.keys(store.digestsByDate).sort();
  if (keys.length <= MAX_STORED_DIGEST_DAYS) return store;
  const keep = new Set(keys.slice(-MAX_STORED_DIGEST_DAYS));
  const next: Record<string, CapturedMetaAiDigest> = {};
  for (const k of keys) {
    if (keep.has(k)) {
      next[k] = store.digestsByDate[k];
    }
  }
  return { digestsByDate: next };
}

async function loadStoreFromDb(): Promise<MetaAiDigestStore> {
  if (process.env.NODE_ENV === "test") return memoryStore;
  try {
    const db = await getDb();
    if (!db) return memoryStore;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, META_AI_DIGEST_SESSION_KEY))
      .limit(1);
    const data = rows[0]?.sessionData as Partial<MetaAiDigestStore> | undefined;
    if (data && data.digestsByDate && typeof data.digestsByDate === "object") {
      memoryStore = { digestsByDate: data.digestsByDate };
    }
  } catch {
    // Mantener respaldo en memoria si falla lectura temporal
  }
  return memoryStore;
}

async function saveStoreToDb(store: MetaAiDigestStore): Promise<void> {
  const pruned = pruneStore(store);
  memoryStore = pruned;
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const existing = await db
      .select({ jid: pendingSessions.jid })
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, META_AI_DIGEST_SESSION_KEY))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(pendingSessions)
        .set({ sessionData: pruned, updatedAt: new Date() })
        .where(eq(pendingSessions.jid, META_AI_DIGEST_SESSION_KEY));
    } else {
      await db.insert(pendingSessions).values({
        jid: META_AI_DIGEST_SESSION_KEY,
        sessionData: pruned,
      });
    }
  } catch {
    // No interrumpir flujo pasivo de Baileys
  }
}

/**
 * Captura pasiva del texto y/o imagen diaria enviada por Meta AI.
 * Funciona tanto si llegan en el mismo mensaje como si llegan en mensajes separados y en cualquier orden.
 */
export async function captureIncomingMetaAiDigest(params: {
  dateBogota?: string;
  text?: string;
  imageBuffer?: Buffer | null;
  messageId?: string;
  persistDirOverride?: string;
}): Promise<{
  captured: boolean;
  hasText: boolean;
  hasImage: boolean;
  imagePath?: string;
  reason: string;
}> {
  const dateBogota = params.dateBogota || getBogotaDateStringLocal();
  const rawText = String(params.text || "").trim();
  const hasValidText = isRealEstateMetaAiDigest(rawText);
  const hasValidImage = Boolean(params.imageBuffer && params.imageBuffer.length >= MIN_IMAGE_BYTES);

  if (!hasValidText && !hasValidImage) {
    return {
      captured: false,
      hasText: false,
      hasImage: false,
      reason: rawText ? "text_not_real_estate_digest" : "empty_payload",
    };
  }

  const store = await loadStoreFromDb();
  const prev = store.digestsByDate[dateBogota];
  const next: CapturedMetaAiDigest = {
    dateBogota,
    rawText: prev?.rawText,
    cleanedText: prev?.cleanedText,
    imagePath: prev?.imagePath,
    messageIds: Array.isArray(prev?.messageIds) ? [...prev.messageIds] : [],
    updatedAt: new Date().toISOString(),
    consumedAt: prev?.consumedAt,
  };

  let changed = false;

  if (hasValidText) {
    const cleaned = sanitizeMetaAiRawDigest(rawText);
    if (cleaned.length >= 120 && (!next.cleanedText || cleaned.length >= next.cleanedText.length)) {
      next.rawText = rawText;
      next.cleanedText = cleaned;
      changed = true;
    }
  }

  if (hasValidImage && params.imageBuffer) {
    try {
      const targetDir =
        params.persistDirOverride ||
        (process.env.NODE_ENV === "test"
          ? "/tmp/vecy-test-meta-ai"
          : path.resolve(process.cwd(), "client/public/assets/broadcast"));
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      const targetFile = path.join(targetDir, `meta_ai_digest_${dateBogota}.jpg`);
      fs.writeFileSync(targetFile, params.imageBuffer);
      next.imagePath = targetFile;
      changed = true;
    } catch (err: any) {
      return {
        captured: false,
        hasText: Boolean(next.cleanedText),
        hasImage: Boolean(next.imagePath),
        imagePath: next.imagePath,
        reason: `image_write_error:${err?.message || "unknown"}`,
      };
    }
  }

  if (params.messageId && !next.messageIds.includes(params.messageId)) {
    next.messageIds.push(params.messageId);
  }

  if (changed) {
    store.digestsByDate[dateBogota] = next;
    await saveStoreToDb(store);
  }

  return {
    captured: changed,
    hasText: Boolean(next.cleanedText),
    hasImage: Boolean(next.imagePath),
    imagePath: next.imagePath,
    reason: changed ? "captured" : "kept_longer_existing_text",
  };
}

export async function getCapturedMetaAiDigestForDate(
  dateBogota: string,
): Promise<CapturedMetaAiDigest | null> {
  const store = await loadStoreFromDb();
  return store.digestsByDate[dateBogota] || null;
}

export async function markMetaAiDigestConsumed(dateBogota: string): Promise<void> {
  const store = await loadStoreFromDb();
  const entry = store.digestsByDate[dateBogota];
  if (!entry) return;
  entry.consumedAt = new Date().toISOString();
  store.digestsByDate[dateBogota] = entry;
  await saveStoreToDb(store);
}

interface MarketingRotationBlock {
  key: string;
  channelFooter: string;
  groupFooter: string;
  teaserQuestion: string;
}

function getMarketingRotationBlock(dayOfYear: number): MarketingRotationBlock {
  const idx = Math.abs(dayOfYear || 0) % 4;
  const g1Name = VECY_OFFICIAL_GROUPS.grupo1.name;
  const g2Name = VECY_OFFICIAL_GROUPS.grupo2.name;
  const g3Name = VECY_OFFICIAL_GROUPS.grupo3.name;

  switch (idx) {
    case 0:
      return {
        key: "portal_match_comunidad",
        channelFooter:
          `🚀 *¿CANSADO DE PERDER NEGOCIOS ENTRE CIENTOS DE CHATS?*\n` +
          `Regístrate gratis hoy en nuestro *Súper Portal Inmobiliario con CRM integrado («Mis Inmuebles») y Búsquedas y Cruces Inteligentes con MATCH efectivo (85 % a 100 %)*.\n\n` +
          `🎯 *Así funciona:* publicas tu *inmueble (Oferta)* o el *requerimiento (Demanda)* de tu cliente —de cualquier tipo y de cualquier ciudad de Colombia— y *JanIA* lo cruza 24/7 no solo contra nuestra red viva (≤ 15 días), sino *también rastreando inmuebles y requerimientos en grupos externos*. Cuando detecta un cruce compatible, te etiqueta personalmente con un código *#M...* en *${g1Name}* (protegiendo siempre tu punta bajo *40/20/40*).\n\n` +
          `• *Regístrate gratis en el Súper Portal + CRM:* https://vecygroup.com\n` +
          `• *Barra Mágica (Ofertas / Demandas):* https://vecygroup.com/ofertas | https://vecygroup.com/demandas\n` +
          `• *Únete a ${g1Name}:* ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}`,
        groupFooter:
          `🚀 *Deja de buscar negocios a mano:* regístrate gratis en nuestro *Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo* 👉 https://vecygroup.com\n` +
          `🎯 *JanIA también rastrea grupos externos* y avisa personalmente con código *#M...* a quienes publican en *${g1Name}*:\n` +
          `👉 ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}`,
        teaserQuestion: "¿Ya tienes hoy un inmueble sin comprador o un requerimiento urgente para probar el MATCH efectivo?",
      };
    case 1:
      return {
        key: "planes_portal_crm",
        channelFooter:
          `💼 *UN SOLO LUGAR, TODO TU NEGOCIO: SÚPER PORTAL + CRM + MATCH EFECTIVO*\n` +
          `Deja de pagar herramientas regadas. Regístrate gratis hoy y escala cuando quieras:\n` +
          `• *Plan Gratis ($0):* 3 fichas en motor privado de MATCH (15 días) + CRM básico + 8 cargas IA/mes.\n` +
          `• *Plan Profesional ($69.900/mes):* 20 fichas en Tienda pública web + sitio propio en vecygroup.com/@tu-marca (4 plantillas) + botón flotante directo a tu WhatsApp + 25 verificaciones en Agenda + 5 estudios jurídicos/mes.\n` +
          `• *Plan Inmobiliaria ($129.900/mes · Más elegido):* 60 fichas públicas + hasta *5 colegas ($25.980/c.u.)* + *Agente IA 24/7* + dominio propio (.com/.co) + 60 verificaciones.\n` +
          `• *Plan Corporativo IA ($189.900/mes):* 150 fichas públicas + hasta *10 colegas ($18.990/c.u.)* + *Marca Blanca Total (0 % rastro VECY)* + prioridad en Mesa MATCH.\n\n` +
          `👉 *Crea tu cuenta gratis y compara planes:* https://vecygroup.com/planes`,
        groupFooter:
          `💼 *Súper Portal + CRM integrado + Búsquedas y Cruces Inteligentes con MATCH efectivo:* arranca *Gratis ($0 · 3 fichas)* o escala desde *$69.900/mes (20 fichas + web propia)* y *$129.900/mes (60 fichas + 5 colegas + Agente IA 24/7 + dominio .com/.co)*.\n` +
          `👉 *Regístrate gratis aquí:* https://vecygroup.com/planes`,
        teaserQuestion: "¿Qué valoras más hoy: CRM + sitio web propio, Agente IA 24/7 o cruces MATCH efectivos?",
      };
    case 2:
      return {
        key: "poder_jania_real",
        channelFooter:
          `🤖 *LO QUE JANIA SÍ HACE HOY POR TI 24/7 (+57 319 291 9978)*\n` +
          `• *Factura Predial Bogotá* (CHIP + cédula o NIT del titular) y *Ficha Catastral Informativa IDECA + Estrato + Metro L1*.\n` +
          `• *Paz y Salvo IDU* y *Verificación de identidad/antecedentes* (ADRES, Procuraduría, Contraloría y Policía).\n` +
          `• *Empresas RUES / NIT + insolvencia Supersociedades* y *Estudio de Títulos CTL en PDF*.\n` +
          `• *Avalúos ACM con comparables reales + UPRA/IGAC*, *Norma Urbana POT Bogotá*, *Minutas y liquidaciones notariales* y *Fichas Marca Blanca PDF*.\n\n` +
          `🚀 *Regístrate gratis en nuestro Súper Portal con CRM integrado y MATCH efectivo:* https://vecygroup.com\n` +
          `📲 Escríbele directo a JanIA: https://wa.me/573192919978`,
        groupFooter:
          `🤖 *Verifica antes de mostrar o cerrar con JanIA* (Predial Bogotá, Ficha Catastral IDECA, IDU, ADRES/Antecedentes, RUES, CTL, ACM real, POT y minutas PDF) y *regístrate gratis en nuestro Súper Portal con CRM integrado y MATCH efectivo*.\n` +
          `👉 https://vecygroup.com | 📲 https://wa.me/573192919978`,
        teaserQuestion: "¿Cuál de estas herramientas de JanIA te ahorraría más horas esta semana?",
      };
    default:
      return {
        key: "red_abierta_comunidades",
        channelFooter:
          `🤝 *RED ABIERTA VECY — AQUÍ NO PROHIBIMOS ALIANZAS*\n` +
          `Regístrate gratis en nuestro *Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo* (*https://vecygroup.com*). Haz negocio con colegas de adentro y de afuera: en *cruce directo (40/20/40)* cada punta recibe su 40 %, y en *Bolsa Colaborativa (40/10/10/40)*, *VECY solo retiene el 10 %* y entrega el otro *10 %* a los colegas difusores.\n\n` +
          `• *${g1Name}:* ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n` +
          `• *${g2Name}:* ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
          `• *${g3Name}:* ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}`,
        groupFooter:
          `🤝 *Red 100 % abierta + Súper Portal con CRM integrado y MATCH efectivo:* en Bolsa Colaborativa *VECY solo retiene el 10 %* (el otro 10 % es para colegas difusores).\n` +
          `👉 *Regístrate gratis hoy:* https://vecygroup.com/planes`,
        teaserQuestion: "¿Prefieres cerrar solo o multiplicar cierres en red abierta con MATCH efectivo?",
      };
  }
}

function buildDeterministicHeadlineAndSummary(cleanedText: string): {
  topicTitle: string;
  bodyDigest: string;
} {
  const lines = cleanedText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const firstLine = (lines[0] || "Pulso Inmobiliario y Legal de Hoy en Colombia")
    .replace(/^[•*\-–—#\s]+/, "")
    .slice(0, 72)
    .trim();

  const condensed = lines
    .slice(0, 14)
    .join("\n")
    .slice(0, 1300)
    .trim();

  const groupBullets = lines
    .slice(0, 6)
    .map((l) => (l.length > 140 ? `${l.slice(0, 137).trim()}…` : l))
    .join("\n")
    .slice(0, 600)
    .trim();

  return {
    topicTitle: firstLine || "Pulso Inmobiliario y Legal de Hoy en Colombia",
    bodyDigest: condensed || groupBullets,
  };
}

/**
 * Convierte el reporte crudo diario de Meta AI en una publicación profesional de alto
 * marketing con marca VECY BIENES RAÍCES (Canal Oficial + versión ágil Grupos 2 y 3).
 */
export async function buildVecyMarketingPostFromMetaAiDigest(params: {
  digest: CapturedMetaAiDigest;
  dateBogota: string;
  dayOfYear?: number;
  skipLlm?: boolean;
}): Promise<{
  topicTitle: string;
  channelCaption: string;
  groupBroadcastText: string;
  imagePath?: string;
  usedMetaAiImage: boolean;
}> {
  const cleanedSource = sanitizeMetaAiRawDigest(
    params.digest.cleanedText || params.digest.rawText || "",
  );
  const rotation = getMarketingRotationBlock(params.dayOfYear ?? 0);
  const fallback = buildDeterministicHeadlineAndSummary(cleanedSource);

  let topicTitle = fallback.topicTitle;
  let channelBody = fallback.bodyDigest;
  let groupSummary = fallback.bodyDigest.split("\n").slice(0, 5).join("\n").slice(0, 480).trim();

  const shouldUseLlm =
    !params.skipLlm &&
    process.env.NODE_ENV !== "test" &&
    cleanedSource.length >= 120;

  if (shouldUseLlm) {
    try {
      const response = await invokeLLM({
        messages: [
          {
            role: "system",
            content:
              `Eres JanIA, editora y estratega comercial de VECY BIENES RAÍCES en Colombia (https://vecygroup.com). ` +
              `Convierte el boletín base en una publicación de WhatsApp súper clara, escaneable, persuasiva y con gancho real de lectura para asesores, propietarios e inversionistas. ` +
              `REGLAS ESTRICTAS: ` +
              `1) Conserva los datos duros reales del boletín (no inventes cifras nuevas). ` +
              `2) PROHIBIDO mencionar a Meta AI, blogs externos o marcas competidoras (Wasi, Qrador, Metrocuadrado, Fincaraíz, Ciencuadras). ` +
              `3) Marca exclusiva: VECY BIENES RAÍCES (jamás "VECY Network"). ` +
              `4) Usa lenguaje sencillo colombiano, párrafos cortos, viñetas con emojis sobrios y un gancho real que invite a registrarse gratis en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo (https://vecygroup.com). ` +
              `5) PROHIBIDO escribir "Grupo 1", "Grupo 2" o "Grupo 3"; usa siempre los nombres oficiales de cada comunidad y llama al canal "Canal Oficial de VECY BIENES RAÍCES". ` +
              `Responde estrictamente en JSON: {"topicTitle":"título llamativo máx 68 chars","channelBody":"resumen editorial completo para el Canal Oficial de VECY BIENES RAÍCES (máx 1100 chars)","groupSummary":"gancho corto con 3 puntos clave para nuestras comunidades (máx 420 chars)"}`,
          },
          {
            role: "user",
            content: `Fecha Bogotá: ${params.dateBogota}\n\nBoletín base sanitizado:\n${cleanedSource.slice(0, 3500)}`,
          },
        ],
        responseFormat: { type: "json_object" },
        temperature: 0.65,
        allowPaidFailover: false,
      });

      const rawContent = (response as any)?.choices?.[0]?.message?.content?.trim();
      if (rawContent) {
        const parsed = JSON.parse(rawContent);
        if (typeof parsed.topicTitle === "string" && parsed.topicTitle.trim().length >= 8) {
          topicTitle = parsed.topicTitle.trim().slice(0, 80);
        }
        if (typeof parsed.channelBody === "string" && parsed.channelBody.trim().length >= 100) {
          channelBody = parsed.channelBody.trim();
        }
        if (typeof parsed.groupSummary === "string" && parsed.groupSummary.trim().length >= 50) {
          groupSummary = parsed.groupSummary.trim();
        }
      }
    } catch {
      // Fallback determinístico ya preparado a $0 COP
    }
  }

  const imageExists = Boolean(
    params.digest.imagePath &&
      fs.existsSync(params.digest.imagePath) &&
      fs.statSync(params.digest.imagePath).size >= MIN_IMAGE_BYTES,
  );

  const channelCaption = sanitizeFinalMarketingCopy(
    `📰 *${topicTitle.toUpperCase()}* 🇨🇴\n\n` +
      `${channelBody}\n\n` +
      `${rotation.channelFooter}\n\n` +
      `👉 *Sigue el Canal Oficial de VECY BIENES RAÍCES:* ${VECY_SOCIAL_NETWORKS.whatsappChannel}\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`,
  );

  const groupBroadcastText = sanitizeFinalMarketingCopy(
    `📰 *HOY EN EL SECTOR: ${topicTitle}* 🇨🇴\n\n` +
      `${groupSummary}\n\n` +
      `${rotation.groupFooter}\n\n` +
      `👉 *Lectura completa en el Canal Oficial de VECY BIENES RAÍCES:* ${VECY_SOCIAL_NETWORKS.whatsappChannel}\n\n` +
      `💬 ${rotation.teaserQuestion}`,
  );

  return {
    topicTitle: sanitizeFinalMarketingCopy(topicTitle),
    channelCaption,
    groupBroadcastText,
    imagePath: imageExists ? params.digest.imagePath : undefined,
    usedMetaAiImage: imageExists,
  };
}
