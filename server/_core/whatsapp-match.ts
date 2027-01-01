import dns from 'dns';
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) { }

import { applySignalPatches, getSignalPatchDiagnostics } from './patchSignal';
applySignalPatches();

import _baileys, {
  useMultiFileAuthState,
  DisconnectReason,
  delay,
  downloadMediaMessage,
  downloadContentFromMessage,
  proto,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  Browsers
} from '@whiskeysockets/baileys';

function getWASocket(): any {
  if (typeof _baileys === 'function') return _baileys;
  if ((_baileys as any)?.default && typeof (_baileys as any).default === 'function') return (_baileys as any).default;
  if ((_baileys as any)?.makeWASocket && typeof (_baileys as any).makeWASocket === 'function') return (_baileys as any).makeWASocket;
  return _baileys;
}
import { Boom } from '@hapi/boom';
import qrcodeTerminal from 'qrcode-terminal';
import fs from 'fs';
import path from 'path';
import { getDb } from '../db';
import { conversations, messages as dbMessages, users, propertyMatches, properties, requirements, pendingSessions, whatsappInboxMessages } from '../../drizzle/schema';
import { eq, and, desc, gte } from 'drizzle-orm';
import { esDominioPermitido, scrapePropertyLink } from './scraper';
import QRCode from 'qrcode';
import { extractFirstName, getGreetingByTime, startContinuousPresence } from './whatsapp-utils';
import { transcribeAudioBuffer } from './voiceTranscription';
import { getCapturedListingReaction, isListingCaptureEmoji } from './jania/listingReactions';
import { isNonRealEstateText } from './matching';
import { VECY_OFFICIAL_GROUPS, VECY_BRAND, resolveOfficialVecyGroupKey } from '../../shared/const';
import { sanitizeResponseMarkdown, stripEmptyRentLabelLines } from './jania/parsers';
import { describePublicationCapture, type JanIAResult, type PublicationCaptureObserver } from './jania/types';
import { getGroupConsultationRedirect, hasPrivateConsultationIdentifier, JANIA_PRIVATE_CONSULTATION_REPLY } from './jania/consultationHandoff';
import type { PublicationProcessing, recordWhatsAppPublicationProgress } from './whatsappInboxService';
import { cleanRawUserName } from './nameAndGenderResolver';
import { getDmHistory, isEduardoOrJani } from './jania/sessionManager';
import { isLidIdentifier, lookupAdvisorSync } from './advisors';
import {
  buildBlueMentionTag,
  buildDeletedOffTopicWarning,
  buildGroup1QueryRedirectMessage,
  buildGroup2Or3ListingRedirectMessage,
  buildListingChannelRedirect,
  buildGroupAllMentions,
  buildGroupDeleteKey,
  buildNormalizedChatStateNode,
  classifyGroup1NonListingMessage,
  detectGroupAddressingMode,
  detectWhatsAppAutoReplyMessage,
  evaluateGroupMediaModerationDecision,
  evaluateGroupModerationPolicy,
  isOfficialVecyNotice,
  isListingReviewQuestion,
  isListingWorkflowQuestion,
  isBotGroupAdmin,
  isSenderGroupAdmin,
  processPendingRetroactiveGroupModerations,
  shouldRespondToGroupAdminMessage,
} from './jania/groupModerationService';
import { hasStrongRealEstateListingSignals } from './jania/heuristics';
import {
  detectTigoMovistarOperatorMessage,
  extractWhatsAppBusinessMessageText,
  relayIspOperatorMessageToEduardo,
} from './jania/ispOperatorRelayService';
import {
  buildGroup1BatchWelcomeMessage,
  buildMuteGroupNotificationsTutorialMessage,
  detectGroupNotificationComplaint,
  enqueueGroup1NewParticipants,
  dispatchPendingGroup1MatchAlerts,
  getGroup1ActiveInventoryStats,
  handleGroup1DirectMention,
  hydrateGroup1WelcomeQueueFromDb,
  registerGroup1MatchAlertSender,
  isQuietNightHourForGroup1Alerts,
} from './jania/group1CommunityService';


// Tiempo de arranque para omitir mensajes históricos (con 2 min de margen por desfase de reloj)
const SERVER_BOOT_TIME = Math.floor(Date.now() / 1000) - 120;

// Helper para limpiar JID removiendo sufijos de dispositivo (:42, :1, etc.)
const cleanJid = (jid: string) => {
  if (!jid) return "";
  if (jid.includes('@')) {
    const [userPart, domain] = jid.split('@');
    const cleanUser = userPart.split(':')[0];
    return `${cleanUser}@${domain}`;
  }
  return jid.split(':')[0];
};

function isEmptyEncryptedBinaryNode(encNode: any): boolean {
  if (!encNode || encNode.tag !== 'enc') return false;
  const content = encNode.content;
  if (content == null) return true;
  if (content instanceof Uint8Array || Buffer.isBuffer(content)) {
    return content.byteLength === 0;
  }
  if (typeof content === 'string') {
    return content.length === 0;
  }
  return false;
}

/**
 * 🛡️ DOCTRINA v34.75 — Escudo Anti-Saturación e2ee_stanza_queue del Teléfono Principal:
 * Cuando encryptMessage devuelve ciphertext vacío (0 bytes) por sesión cerrada de un participante,
 * filtra ese nodo <to><enc/></to> antes de enviarlo al servidor de WhatsApp para no provocar
 * fallos de descifrado Signal ni tormentas de reintentos E2EE en el móvil, preservando la entrega
 * al resto del grupo.
 */
export function sanitizeEmptyEncryptedParticipantNodes(node: any): {
  node: any;
  droppedEmptyParticipants: number;
  shouldDropStanza: boolean;
} {
  if (!node || node.tag !== 'message' || !Array.isArray(node.content)) {
    return { node, droppedEmptyParticipants: 0, shouldDropStanza: false };
  }

  let droppedEmptyParticipants = 0;
  let hadEncryptedContent = false;
  let hasValidEncryptedContent = false;
  const newContent: any[] = [];

  for (const child of node.content) {
    if (child?.tag === 'participants' && Array.isArray(child.content)) {
      const keptParticipants: any[] = [];
      for (const participantNode of child.content) {
        if (participantNode?.tag === 'to' && Array.isArray(participantNode.content)) {
          const encChild = participantNode.content.find((c: any) => c?.tag === 'enc');
          if (encChild) {
            hadEncryptedContent = true;
            if (isEmptyEncryptedBinaryNode(encChild)) {
              droppedEmptyParticipants++;
              continue;
            }
            hasValidEncryptedContent = true;
          }
        }
        keptParticipants.push(participantNode);
      }
      if (keptParticipants.length > 0) {
        newContent.push({ ...child, content: keptParticipants });
      }
      continue;
    }

    if (child?.tag === 'enc') {
      hadEncryptedContent = true;
      if (isEmptyEncryptedBinaryNode(child)) {
        droppedEmptyParticipants++;
        continue;
      }
      hasValidEncryptedContent = true;
    }

    newContent.push(child);
  }

  if (droppedEmptyParticipants === 0) {
    return { node, droppedEmptyParticipants: 0, shouldDropStanza: false };
  }

  const shouldDropStanza = hadEncryptedContent && !hasValidEncryptedContent;
  return {
    node: { ...node, content: newContent },
    droppedEmptyParticipants,
    shouldDropStanza,
  };
}

/**
 * Evalúa si un registro serializado de `libsignal.SessionRecord` tiene al menos una sesión abierta
 * (equivalente exacto a `SessionRecord.prototype.haveOpenSession()` + `isClosed()`).
 */
export function hasOpenLibsignalSession(serializedSession: any): boolean {
  if (!serializedSession || typeof serializedSession !== 'object') return false;
  const sessions = serializedSession._sessions;
  if (!sessions || typeof sessions !== 'object') return false;
  for (const key of Object.keys(sessions)) {
    const sess = sessions[key];
    if (
      sess &&
      sess.indexInfo &&
      sess.indexInfo.closed === -1 &&
      typeof sess.registrationId === 'number'
    ) {
      return true;
    }
  }
  return false;
}

const STALE_PENDING_PREKEY_MS = 10 * 60 * 1000;

/**
 * Sanea un `SessionRecord` serializado al leer desde `.baileys_auth` / caché:
 * - Purga `pendingPreKey` estancados (> 10 min).
 * - Retorna `null` cuando `_sessions` está vacío (archivo zombi de 31B) o sin sesiones abiertas,
 *   forzando a Baileys a solicitar PreKey fresca en vez de asumir una sesión existente.
 */
export function sanitizeSessionRecordOnRead(sessRecord: any, now: number = Date.now()): any | null {
  if (!sessRecord || typeof sessRecord !== 'object') return null;
  const sessions = sessRecord._sessions;
  if (!sessions || typeof sessions !== 'object') return null;

  for (const k of Object.keys(sessions)) {
    const s = sessions[k];
    if (s?.indexInfo?.closed === -1 && s.pendingPreKey) {
      const lastActivity = Math.max(s.indexInfo?.used || 0, s.indexInfo?.created || 0);
      if (lastActivity > 0 && (now - lastActivity) > STALE_PENDING_PREKEY_MS) {
        delete sessions[k];
      }
    }
  }

  if (Object.keys(sessions).length === 0 || !hasOpenLibsignalSession(sessRecord)) {
    return null;
  }
  return sessRecord;
}

/**
 * Normaliza escrituras de `state.keys.set` para convertir cualquier registro `session`
 * sin sesiones abiertas (p. ej. tras `deleteAllSessions()`) en `null`, de modo que
 * `useMultiFileAuthState` borre el archivo del disco en lugar de dejar un zombi de 31 bytes.
 */
export function normalizeSessionWritePayload(data: any): any {
  if (!data || typeof data !== 'object' || !data.session || typeof data.session !== 'object') {
    return data;
  }
  const normalizedSessionMap: Record<string, any> = {};
  for (const id of Object.keys(data.session)) {
    const val = data.session[id];
    if (val && !hasOpenLibsignalSession(val)) {
      normalizedSessionMap[id] = null;
    } else {
      normalizedSessionMap[id] = val;
    }
  }
  return {
    ...data,
    session: normalizedSessionMap,
  };
}

/**
 * Elimina al arranque los archivos `session-*.json` vacíos o sin sesiones abiertas
 * (archivos zombi de 31B) en `.baileys_auth`, preservando `creds.json`, `sender-key-*`, etc.
 */
export function purgeZombieEmptySessionFiles(sessionDir: string): number {
  if (!sessionDir || !fs.existsSync(sessionDir)) return 0;
  let removed = 0;
  try {
    const entries = fs.readdirSync(sessionDir);
    for (const name of entries) {
      if (!name.startsWith('session-') || !name.endsWith('.json')) continue;
      const fullPath = path.join(sessionDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        if (stat.size <= 35) {
          fs.unlinkSync(fullPath);
          removed++;
          continue;
        }
        const raw = fs.readFileSync(fullPath, 'utf-8');
        let parsed: any = null;
        try {
          parsed = JSON.parse(raw);
        } catch (_) {
          // Archivo truncado o corrupto sin JSON válido
          if (stat.size <= 256) {
            fs.unlinkSync(fullPath);
            removed++;
          }
          continue;
        }
        if (!hasOpenLibsignalSession(parsed)) {
          fs.unlinkSync(fullPath);
          removed++;
        }
      } catch (_) {}
    }
  } catch (_) {}
  return removed;
}

/**
 * 🛡️ DOCTRINA v34.76 — Blindaje Real Pre-Cifrado en `patchMessageBeforeSending`:
 * Baileys 6.7.x captura `sendNode` internamente por closure y no pasa por `sock.sendNode`.
 * Este filtro inspecciona en lote qué destinatarios tienen sesión Signal abierta antes de
 * `createParticipantNodes`: en distribuciones grupal de SenderKey (`skmsg`), descarta los
 * dispositivos sin sesión abierta (evitando nodos `<to><enc/>` vacíos o tormentas `e2ee_stanza_queue`
 * en el Infinix), mientras conserva la entrega íntegra de `<enc type="skmsg">` al grupo.
 */
export async function filterParticipantsWithOpenSignalSessions(params: {
  jids: string[];
  getSessionsBatch: (addrs: string[]) => Promise<Record<string, any>>;
  toSignalAddr: (jid: string) => string;
  isGroupSenderKeyDistribution: boolean;
}): Promise<{ keptJids: string[]; droppedJids: string[] }> {
  const uniqueJids = Array.from(new Set((params.jids || []).filter(Boolean)));
  if (uniqueJids.length === 0) {
    return { keptJids: [], droppedJids: [] };
  }

  const addrByJid = new Map<string, string>();
  const uniqueAddrs: string[] = [];
  for (const jid of uniqueJids) {
    const addr = params.toSignalAddr(jid);
    addrByJid.set(jid, addr);
    if (addr && !uniqueAddrs.includes(addr)) {
      uniqueAddrs.push(addr);
    }
  }

  const sessionsMap = await params.getSessionsBatch(uniqueAddrs);
  const keptJids: string[] = [];
  const droppedJids: string[] = [];

  for (const jid of uniqueJids) {
    const addr = addrByJid.get(jid);
    const sess = addr ? sessionsMap?.[addr] : undefined;
    if (hasOpenLibsignalSession(sess)) {
      keptJids.push(jid);
    } else {
      droppedJids.push(jid);
    }
  }

  // En DMs pequeños 1-a-1 donde ningún dispositivo tiene sesión aún, permitir rescate vía assertSessions.
  if (!params.isGroupSenderKeyDistribution && keptJids.length === 0 && uniqueJids.length <= 4) {
    return { keptJids: uniqueJids, droppedJids: [] };
  }

  return { keptJids, droppedJids };
}

const CIPHERTEXT_ASSERT_COOLDOWN_MS = 10 * 60 * 1000;
const CIPHERTEXT_ASSERT_MAX_ENTRIES = 1000;

/**
 * Resuelve el JID objetivo para refrescar sesión (`assertSessions`) ante un stub CIPHERTEXT:
 * - En grupos (`@g.us`): utiliza `stubParticipant`.
 * - En DMs privados (`@lid` o `@s.whatsapp.net`): utiliza `stubChat` directamente.
 * - Ignora `status@broadcast` y canales `@newsletter`.
 */
export function resolveCiphertextAssertTarget(stubChat: string, stubParticipant?: string): string {
  const cleanChat = cleanJid(stubChat || '');
  if (!cleanChat || cleanChat.includes('status@broadcast') || cleanChat.endsWith('@newsletter')) {
    return '';
  }
  if (cleanChat.endsWith('@g.us')) {
    const cleanPart = cleanJid(stubParticipant || '');
    return cleanPart && !cleanPart.endsWith('@g.us') ? cleanPart : '';
  }
  if (cleanChat.endsWith('@lid') || cleanChat.endsWith('@s.whatsapp.net')) {
    return cleanChat;
  }
  return '';
}

/**
 * Determina si un stub CIPHERTEXT (en grupo o DM) justifica un refresco puntual de sesión Signal
 * (con cooldown de 10 minutos por remitente para no generar tormentas en el teléfono principal).
 */
export function shouldTriggerCiphertextSessionAssert(
  participantJid: string,
  stubParams: string,
  cooldownMap: Map<string, number>,
  nowMs: number = Date.now(),
): boolean {
  const cleanParticipant = (participantJid || '').trim();
  if (!cleanParticipant || cleanParticipant.endsWith('@g.us')) {
    return false;
  }
  const paramsLower = (stubParams || '').toLowerCase();
  const isSessionFailure =
    paramsLower.includes('no session found') ||
    paramsLower.includes('no session record') ||
    paramsLower.includes('no sessions available') ||
    paramsLower.includes('no matching sessions') ||
    paramsLower.includes('bad mac') ||
    paramsLower.includes('no sender key');
  if (!isSessionFailure) {
    return false;
  }

  const lastAt = cooldownMap.get(cleanParticipant) || 0;
  if (lastAt > 0 && (nowMs - lastAt) < CIPHERTEXT_ASSERT_COOLDOWN_MS) {
    return false;
  }

  if (cooldownMap.size >= CIPHERTEXT_ASSERT_MAX_ENTRIES) {
    const oldest = cooldownMap.keys().next().value;
    if (oldest !== undefined) cooldownMap.delete(oldest);
  }
  cooldownMap.set(cleanParticipant, nowMs);
  return true;
}

/**
 * 🛡️ DOCTRINA v34.79 — Bypass Nativo de `requestPlaceholderResend` (Baileys 6.7.19):
 * En Baileys 6.7.19, `sendRetryRequest` invoca `await requestPlaceholderResend(msgKey)` sin try/catch
 * en `retryCount === 1`, lo que bloquea 5 s el `retryMutex` global, bombardea al teléfono principal (Infinix)
 * con PDOs y explota con `Error: bad-request (400)` en `assertSessions([meJid])`, abortando el envío del
 * `<receipt type="retry">` hacia el remitente. Devolver `true` en `.get()` hace que `requestPlaceholderResend`
 * retorne en 0 ms y permite que `<receipt type="retry">` salga limpio para recuperar SenderKeys.
 */
export function createNoopPlaceholderResendCache() {
  return {
    get<T>(_key: string): T | undefined {
      return true as unknown as T;
    },
    set<T>(_key: string, _value: T): void {
      // no-op intencional
    },
    del(_key: string): void {
      // no-op intencional
    },
    flushAll(): void {
      // no-op intencional
    },
  };
}

/**
 * 🛡️ DOCTRINA v34.78 — Política Oficial de Reacciones y Stickers 3D:
 * Permite reacciones con emojis y stickers 3D únicamente en los 3 Grupos Oficiales VECY
 * y en DMs privados. Las confirmaciones de registro externo usan su propia lista de emojis.
 */
export function shouldAllowGroupReactionOrSticker(
  chatId: string,
  officialGroupIds?: { grupo1?: string; grupo2?: string; grupo3?: string },
): boolean {
  const cleanId = cleanJid(chatId || '');
  if (!cleanId) return false;
  if (!cleanId.endsWith('@g.us')) return true;

  if (
    (officialGroupIds?.grupo1 && cleanId === cleanJid(officialGroupIds.grupo1)) ||
    (officialGroupIds?.grupo2 && cleanId === cleanJid(officialGroupIds.grupo2)) ||
    (officialGroupIds?.grupo3 && cleanId === cleanJid(officialGroupIds.grupo3))
  ) {
    return true;
  }

  return resolveOfficialVecyGroupKey(cleanId) !== null;
}

// Helper para desenrollar mensajes envueltos en ephemeral, viewOnce, editados, etc.
export function unwrapMessage(msgObj: any): any {
  if (!msgObj) return msgObj;
  let unwrapped = msgObj;
  while (
    unwrapped.ephemeralMessage?.message ||
    unwrapped.viewOnceMessage?.message ||
    unwrapped.viewOnceMessageV2?.message ||
    unwrapped.viewOnceMessageV2Extension?.message ||
    unwrapped.documentWithCaptionMessage?.message ||
    unwrapped.associatedChildMessage?.message ||
    unwrapped.editedMessage?.message ||
    unwrapped.botInvokeMessage?.message ||
    unwrapped.protocolMessage?.editedMessage
  ) {
    unwrapped =
      unwrapped.ephemeralMessage?.message ||
      unwrapped.viewOnceMessage?.message ||
      unwrapped.viewOnceMessageV2?.message ||
      unwrapped.viewOnceMessageV2Extension?.message ||
      unwrapped.documentWithCaptionMessage?.message ||
      unwrapped.associatedChildMessage?.message ||
      unwrapped.editedMessage?.message ||
      unwrapped.botInvokeMessage?.message ||
      unwrapped.protocolMessage?.editedMessage;
  }
  return unwrapped;
}

// Helper para descargar media de forma robusta con stream fallback
export async function downloadMediaSafely(msg: proto.IWebMessageInfo, type: 'image' | 'video' | 'audio' | 'document'): Promise<Buffer | null> {
  try {
    const buf = await downloadMediaMessage(msg as any, 'buffer', {}) as Buffer;
    if (buf && buf.length > 0) return buf;
  } catch (err1) { }

  try {
    const rawMsg = unwrapMessage(msg.message);
    const mediaKey = type === 'image' ? rawMsg?.imageMessage :
      type === 'audio' ? rawMsg?.audioMessage :
        type === 'video' ? rawMsg?.videoMessage :
          rawMsg?.documentMessage;
    if (mediaKey) {
      const stream = await downloadContentFromMessage(mediaKey, type);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      const buf = Buffer.concat(chunks);
      if (buf && buf.length > 0) return buf;
    }
  } catch (err2) {
    console.error(`[JANIA-MEDIA] Error descargando ${type}:`, err2);
  }
  return null;
}

// Helper para verificar grupos en lista negra (seguridad, policía, cuadrantes, convivencia no inmobiliaria)
export function isBlacklistedGroup(groupName: string | null | undefined, chatId: string | null | undefined): boolean {
  if (!groupName && !chatId) return false;
  const nameLower = (groupName || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const blacklistPatterns = [
    "seguridad tiempo real",
    "seguridad en tiempo real",
    "chat de seguridad",
    "frente de seguridad",
    "cuadrante",
    "policia",
    "cai ",
    "vigilancia",
    "red de apoyo",
    "vecinos alerta",
    "seguridad barrio",
    "seguridad comunitaria"
  ];

  return blacklistPatterns.some(pattern => nameLower.includes(pattern));
}

// 🌟 COMUNIDADES Y ADMINISTRADORES INMOBILIARIOS VIP (v32.52)
// Identificados formalmente por Eduardo: Armando Cortés, Julieth Martínez, Victoria Jiménez,
// Camilo Sanabria, Moisés Rojas, Dahianna Castro, Nancy Zamorano, Lia Janeth Rivas, Carolina Rodríguez, Andrés Nieto, Nubia Hernández
export const VIP_COMMUNITY_ADMIN_PHONES = new Set([
  "573003600006", // Armando Cortés
  "573123112205", // Julieth Martínez
  "573132411598", // Victoria Jiménez
  "573115142754", // Camilo Sanabria
  "573044233410", // Moisés Rojas
  "573156011720", // Dahianna Castro
  "573177838635", // Nancy Zamorano
  "573103055109", // Lia Janeth Rivas
  "573212857044", // Carolina Rodríguez
  "14075096206",  // Caro Rodríguez (USA)
  "573124311307", // Nubia Hernández
  "573208626787", // Andrés Nieto
]);

export function isVipRealEstateGroup(meta: any, groupSubject: string): boolean {
  if (!meta && !groupSubject) return false;
  if (meta?.participants) {
    for (const p of meta.participants) {
      if (p.admin) {
        const phone = p.id ? p.id.split('@')[0].split(':')[0] : '';
        if (VIP_COMMUNITY_ADMIN_PHONES.has(phone)) return true;
      }
    }
  }
  const s = (groupSubject || '').toLowerCase();
  return (
    s.includes("andres nieto") ||
    s.includes("andrés nieto") ||
    s.includes("caro rodriguez") ||
    s.includes("caro rodríguez") ||
    s.includes("apartaestudios bogota") ||
    s.includes("bodegas y lotes") ||
    s.includes("en casa gestión") ||
    s.includes("santas-carolina") ||
    s.includes("requerimientos colombia") ||
    s.includes("campestre venta") ||
    s.includes("mil millones") ||
    s.includes("solo arriendos")
  );
}

// Cola de despacho secuencial para evitar bloqueos
let outgoingQueue: Promise<any> = Promise.resolve();

interface BufferedMessage {
  body: string;
  hasMedia: boolean;
  imageBuffer?: string;
  audioUrl?: string;
  pdfBuffer?: string;
  pdfMimeType?: string;
  flyerVisionData?: any;
  originalMsg: proto.IWebMessageInfo;
  inboxReceipt?: Promise<void>;
}

interface MessageBuffer {
  timer: NodeJS.Timeout;
  messages: BufferedMessage[];
  userName: string;
  chatId: string;
  warningSent?: boolean;
}

export interface JaniaBotOptions {
  sessionFolderName?: string;
  qrFileName?: string;
  botName?: string;
  isWorkerOnly?: boolean;
}

export function shouldQuoteDirectMessageReply(messagesCount: number): boolean {
  return messagesCount > 1;
}

export function shouldSkipCommercialFlyerVisionInDm(params: {
  body?: string;
  recentHistoryText?: string;
}): boolean {
  const bodyLower = String(params.body || '').trim().toLowerCase();
  const combinedLower = `${bodyLower} \n ${String(params.recentHistoryText || '').trim().toLowerCase()}`.trim();
  if (!combinedLower) return false;

  const explicitCommercialListingInBody =
    /\b(?:vendo|se\s+vende|en\s+venta|arriendo|se\s+arrienda|en\s+arriendo|alquilo|permuto|busco\s+(?:apto|apartamento|casa|lote|bodega|oficina|finca)|requerimiento|flyer|afiche|publicar\s+(?:inmueble|propiedad)|ficha\s+comercial)\b/i;
  if (bodyLower && explicitCommercialListingInBody.test(bodyLower)) {
    return false;
  }

  const advisoryEvidenceContextRe =
    /\b(?:adjunto\s+foto|te\s+env[ií]o\s+foto|mira\s+(?:la|esta)\s+foto|para\s+que\s+anali[cz]es|analiza\s+esta\s+foto|propiedad\s+horizontal|ley\s+675|consejo\s+de\s+administraci[oó]n|talanquera|da[ñn]o|reclamo|descargos|derecho\s+de\s+petici[oó]n|carta\s+de\s+respuesta|c[eé]dula|antecedentes|predial|chip\s+aaa|escritura|certificado\s+de\s+tradici[oó]n|comprobante|factura|recibo|rese[ñn]a\s+en\s+google)\b/i;

  return advisoryEvidenceContextRe.test(combinedLower);
}

export class JaniaMatchBot {
  public sock: any = null;
  public isReady: boolean = false;
  public sessionFolderName: string = '.baileys_auth';
  public qrFileName: string = 'qr-match.png';
  public botName: string = 'JANIA-MATCH';
  public isWorkerOnly: boolean = false;
  private isInitializing: boolean = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private eventBufferWatchdogTimer: ReturnType<typeof setInterval> | null = null;
  private bufferingObservedSince: number = 0;
  private bufferFlushCount: number = 0;
  private waVersion: string | null = null;
  private lastWsMessageNodeAt: number = 0;
  private wsMessagesReceivedCount: number = 0;
  private statusAckCount: number = 0;
  private failsafeAckCount: number = 0;
  private offlinePreviewCount: number = 0;
  private offlineCompletedCount: number = 0;
  private offlineDrainActive: boolean = false;
  private offlinePreviewExpectedCount: number = 0;
  private offlineBatchRequestsSent: number = 0;
  private offlineFramesReceived: number = 0;
  private offlineFramesSinceLastBatch: number = 0;
  private lastOfflineFrameAt: number = 0;
  private lastOfflineBatchSentAt: number = 0;
  private offlineBatchPumpTimer: ReturnType<typeof setInterval> | null = null;
  private lastIncomingMessageAt: number = 0;
  private lastDisconnectCode: number | string | null = null;
  private lastDisconnectReason: string | null = null;
  private lastAvailableBroadcastAt: number = 0;
  private pendingMessageAckTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private pendingStanzaAckTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private unknownStanzaTagsLogged: Set<string> = new Set();
  private receiptFailsafeAckCount: number = 0;
  private notificationFailsafeAckCount: number = 0;
  private totalDisconnects: number = 0;
  private stableConnectedSince: number | null = null;
  private stableConnectionTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionLivenessTimer: ReturnType<typeof setInterval> | null = null;
  private isLoggedOut: boolean = false;
  private authKeyMemoryCache: Map<string, any> = new Map();
  private msgRetryCounterMap: Map<string, { val: unknown; exp: number }> = new Map();
  private participatingGroupsCache: { data: any[]; fetchedAt: number } | null = null;
  private recentGroup1ListingBySender: Map<string, number> = new Map();
  private recentGroup1OriginalMsgBySender: Map<string, { msg: any; ts: number }> = new Map();
  private subscribedPresenceTargets: Map<string, number> = new Map();
  private emptyEncParticipantsFilteredCount: number = 0;
  private emptyEncStanzasDroppedCount: number = 0;
  private encryptEmptyFallbackCount: number = 0;
  private lastEmptyEncFilteredAt: number | null = null;
  private ciphertextStubCount: number = 0;
  private lastCiphertextStubAt: number | null = null;
  private recentCiphertextEvents: Array<{ at: string; chatId: string; isGroup: boolean; stubParams: string }> = [];
  private reactionsDeliveredCount: number = 0;
  private reactionsTimeoutCount: number = 0;
  private reactionsFailedCount: number = 0;
  private lastReactionDeliveredAt: number | null = null;
  private lastReactionError: string | null = null;
  private upsertTotalCount: number = 0;
  private skippedNoMessageOtherCount: number = 0;
  private skippedProtocolOrReactionCount: number = 0;
  private skippedEmptyBodyCount: number = 0;
  private skippedAgeCount: number = 0;
  private skippedOwnOrStatusCount: number = 0;
  private enteredGroupListingCount: number = 0;
  private enteredDmCount: number = 0;
  private ciphertextAssertSessionsCount: number = 0;
  private ciphertextAssertCooldownMap: Map<string, number> = new Map();
  private recentUpsertTraces: Array<{ at: string; chatId: string; stage: string; detail: string }> = [];

  private recordUpsertTrace(chatId: string, stage: string, detail: string) {
    const rawChat = cleanJid(chatId || 'desconocido');
    const safeChat = rawChat.endsWith('@g.us')
      ? rawChat
      : rawChat === 'desconocido' || rawChat === 'n/a'
        ? rawChat
        : `***${rawChat.slice(-14)}`;
    this.recentUpsertTraces.push({
      at: new Date().toISOString(),
      chatId: safeChat,
      stage,
      detail: String(detail || '').slice(0, 120),
    });
    if (this.recentUpsertTraces.length > 15) {
      this.recentUpsertTraces.splice(0, this.recentUpsertTraces.length - 15);
    }
  }

  public getHealthSnapshot() {
    const isEventBufferStuck = Boolean(this.sock?.ev?.isBuffering?.());
    return {
      isReady: this.isReady,
      isInitializing: this.isInitializing,
      reconnectAttempts: this.reconnectAttempts,
      waVersion: this.waVersion,
      isEventBufferStuck,
      bufferFlushCount: this.bufferFlushCount,
      wsMessagesReceivedCount: this.wsMessagesReceivedCount,
      statusAckCount: this.statusAckCount,
      failsafeAckCount: this.failsafeAckCount,
      receiptFailsafeAckCount: this.receiptFailsafeAckCount,
      notificationFailsafeAckCount: this.notificationFailsafeAckCount,
      totalDisconnects: this.totalDisconnects,
      stableConnectedSince: this.stableConnectedSince,
      offlinePreviewCount: this.offlinePreviewCount,
      offlineCompletedCount: this.offlineCompletedCount,
      offlineDrainActive: this.offlineDrainActive,
      offlinePreviewExpectedCount: this.offlinePreviewExpectedCount,
      offlineBatchRequestsSent: this.offlineBatchRequestsSent,
      offlineFramesReceived: this.offlineFramesReceived,
      lastWsMessageNodeAt: this.lastWsMessageNodeAt || null,
      lastIncomingMessageAt: this.lastIncomingMessageAt || null,
      lastDisconnectCode: this.lastDisconnectCode,
      lastDisconnectReason: this.lastDisconnectReason,
    };
  }

  public getSignalAndPipelineDiagnostics() {
    return {
      socket: this.getHealthSnapshot(),
      e2eeShield: {
        emptyEncParticipantsFilteredCount: this.emptyEncParticipantsFilteredCount,
        emptyEncStanzasDroppedCount: this.emptyEncStanzasDroppedCount,
        encryptEmptyFallbackCount: this.encryptEmptyFallbackCount,
        lastEmptyEncFilteredAt: this.lastEmptyEncFilteredAt,
        retryRequestDelayMs: 400,
        maxMsgRetryCount: 5,
        safeReactTimeoutMs: 25000,
        placeholderResendBypassEnabled: true,
      },
      signalErrors: getSignalPatchDiagnostics(),
      pipeline: {
        ciphertextStubCount: this.ciphertextStubCount,
        lastCiphertextStubAt: this.lastCiphertextStubAt,
        recentCiphertextEvents: [...this.recentCiphertextEvents],
        reactionsDeliveredCount: this.reactionsDeliveredCount,
        reactionsTimeoutCount: this.reactionsTimeoutCount,
        reactionsFailedCount: this.reactionsFailedCount,
        lastReactionDeliveredAt: this.lastReactionDeliveredAt,
        lastReactionError: this.lastReactionError,
        upsertTotalCount: this.upsertTotalCount,
        skippedNoMessageOtherCount: this.skippedNoMessageOtherCount,
        skippedProtocolOrReactionCount: this.skippedProtocolOrReactionCount,
        skippedEmptyBodyCount: this.skippedEmptyBodyCount,
        skippedAgeCount: this.skippedAgeCount,
        skippedOwnOrStatusCount: this.skippedOwnOrStatusCount,
        enteredGroupListingCount: this.enteredGroupListingCount,
        enteredDmCount: this.enteredDmCount,
        ciphertextAssertSessionsCount: this.ciphertextAssertSessionsCount,
        recentUpsertTraces: [...this.recentUpsertTraces],
      },
    };
  }

  private isOfficialGroupJid(chatId: string): boolean {
    return (
      chatId.endsWith('@g.us') &&
      shouldAllowGroupReactionOrSticker(chatId, {
        grupo1: this.targetGroupId,
        grupo2: this.buzonGroupId,
        grupo3: this.circuloGroupId,
      })
    );
  }

  private getMsgRetryCounterCache() {
    const map = this.msgRetryCounterMap;
    const TTL_MS = 10 * 60 * 1000;
    const MAX_ENTRIES = 5000;
    return {
      get<T>(key: string): T | undefined {
        const entry = map.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.exp) {
          map.delete(key);
          return undefined;
        }
        return entry.val as T;
      },
      set<T>(key: string, value: T): void {
        if (map.size >= MAX_ENTRIES) {
          const firstKey = map.keys().next().value;
          if (firstKey !== undefined) map.delete(firstKey);
        }
        map.set(key, { val: value, exp: Date.now() + TTL_MS });
      },
      del(key: string): void {
        map.delete(key);
      },
      flushAll(): void {
        map.clear();
      },
    };
  }

  private isBotRuntimeEnabled(): boolean {
    if (this.isWorkerOnly) return false;
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return false;
    const isDev = process.env.NODE_ENV === 'development';
    return isDev
      ? (process.env.ENABLE_LOCAL_WHATSAPP === 'true' || process.env.ENABLE_WHATSAPP_BOT === 'true')
      : (process.env.ENABLE_WHATSAPP_BOT !== 'false' || process.env.ENABLE_JANIA_MATCH_BOT === 'true');
  }

  /**
   * 🛡️ DOCTRINA v34.34 — Drenador Iterativo de Cola Offline (Baileys Issue #2810 / PR #2840 / WAHA #2349):
   * Baileys 6.7.19 solo pide UN único lote <offline_batch count="100"/> al recibir offline_preview.
   * Si la cola supera 100 elementos (ej. 16.552 tras un corte), WhatsApp jamás envía <ib><offline/>
   * y retiene el 100% de los mensajes EN VIVO detrás de la cola. Este bombeador solicita lotes
   * sucesivos de 100 elementos hasta recibir CB:ib,,offline y liberar el tráfico en tiempo real.
   */
  public async requestNextOfflineBatch(batchSize: number = 100): Promise<boolean> {
    if (!this.sock || typeof this.sock.sendNode !== 'function') return false;
    if (!this.offlineDrainActive) return false;
    if (this.offlineBatchRequestsSent >= 500) {
      console.warn(`[${this.botName}-OFFLINE] ⚠️ Tope de seguridad de 500 lotes offline alcanzado. Pausando bombeo.`);
      this.stopOfflineBatchPump();
      return false;
    }
    const now = Date.now();
    if ((now - this.lastOfflineBatchSentAt) < 250) return false;
    this.lastOfflineBatchSentAt = now;
    this.offlineFramesSinceLastBatch = 0;
    this.offlineBatchRequestsSent++;
    try {
      await this.sock.sendNode({
        tag: 'ib',
        attrs: {},
        content: [{ tag: 'offline_batch', attrs: { count: String(batchSize) } }]
      });
      if (this.offlineBatchRequestsSent <= 5 || this.offlineBatchRequestsSent % 20 === 0) {
        console.log(`[${this.botName}-OFFLINE] 🔄 Solicitando lote offline #${this.offlineBatchRequestsSent} (recibidos=${this.offlineFramesReceived}/${this.offlinePreviewExpectedCount || '?'})...`);
      }
      return true;
    } catch (err: any) {
      console.warn(`[${this.botName}-OFFLINE] Error solicitando lote offline #${this.offlineBatchRequestsSent}:`, err?.message || err);
      return false;
    }
  }

  private startOfflineBatchPump(expectedCount: number) {
    this.stopOfflineBatchPump();
    this.offlineDrainActive = true;
    this.offlinePreviewExpectedCount = expectedCount;
    this.offlineBatchRequestsSent = 1; // Baileys socket.js:522 ya envió el lote #1 de 100
    this.offlineFramesReceived = 0;
    this.offlineFramesSinceLastBatch = 0;
    this.lastOfflineFrameAt = Date.now();
    this.lastOfflineBatchSentAt = Date.now();

    if (expectedCount <= 100) return;

    this.offlineBatchPumpTimer = setInterval(() => {
      if (!this.offlineDrainActive || !this.isReady || !this.sock) return;
      const now = Date.now();
      const quietMs = now - this.lastOfflineFrameAt;
      const sinceBatchMs = now - this.lastOfflineBatchSentAt;
      if (this.offlineFramesSinceLastBatch >= 90 || (quietMs >= 1400 && sinceBatchMs >= 1400)) {
        this.requestNextOfflineBatch(100).catch(() => {});
      }
    }, 500);
  }

  private stopOfflineBatchPump() {
    this.offlineDrainActive = false;
    if (this.offlineBatchPumpTimer) {
      clearInterval(this.offlineBatchPumpTimer);
      this.offlineBatchPumpTimer = null;
    }
  }

  /**
   * 🛡️ DOCTRINA v34.33 — Escudo Anti-Stream-Errored(ack) (Baileys Issue #2858):
   * Construye el nodo binario <ack> exacto que exige WhatsApp para stanzas de nivel superior
   * como <status> (historias entregadas como top-level stanza que Baileys 6.7.19 ignora sin ACK)
   * o <message> atascados, evitando que WhatsApp congele toda la cola entrante y corte cada 50 min
   * con "Stream Errored (ack)".
   */
  public buildAckStanzaForNode(node: any): { tag: 'ack'; attrs: Record<string, string> } | null {
    const tag = String(node?.tag || '').trim();
    const attrs = node?.attrs || {};
    const id = attrs.id ? String(attrs.id) : '';
    if (!tag || !id) return null;

    const to = attrs.from || attrs.participant || (tag === 'status' ? 'status@broadcast' : 's.whatsapp.net');
    const ackAttrs: Record<string, string> = {
      id,
      to: String(to),
      class: tag,
    };
    if (attrs.participant) {
      ackAttrs.participant = String(attrs.participant);
    }
    if (attrs.recipient) {
      ackAttrs.recipient = String(attrs.recipient);
    }
    if (attrs.type && tag !== 'message') {
      ackAttrs.type = String(attrs.type);
    }
    return { tag: 'ack', attrs: ackAttrs };
  }

  public async ackTopLevelStanza(
    node: any,
    sourceLabel: 'status' | 'message-failsafe' | 'receipt-failsafe' | 'notification-failsafe' = 'status'
  ): Promise<boolean> {
    if (!this.sock || !node) return false;
    const ackStanza = this.buildAckStanzaForNode(node);
    if (!ackStanza) return false;
    try {
      if (typeof this.sock.sendNode === 'function') {
        await this.sock.sendNode(ackStanza);
      } else if (typeof this.sock.sendMessageAck === 'function') {
        await this.sock.sendMessageAck(node);
      } else {
        return false;
      }
      if (sourceLabel === 'status') {
        this.statusAckCount++;
        if (this.statusAckCount <= 10 || this.statusAckCount % 25 === 0) {
          console.log(`[${this.botName}-STATUS-ACK] ✅ ACK #${this.statusAckCount} enviado para <${node.tag}> id=${ackStanza.attrs.id} to=${ackStanza.attrs.to} type=${ackStanza.attrs.type || 'n/a'}`);
        }
      } else if (sourceLabel === 'receipt-failsafe') {
        this.receiptFailsafeAckCount++;
        if (this.receiptFailsafeAckCount <= 10 || this.receiptFailsafeAckCount % 25 === 0) {
          console.warn(`[${this.botName}-RECEIPT-ACK-FAILSAFE] 🛡️ ACK de rescate #${this.receiptFailsafeAckCount} enviado para <receipt> id=${ackStanza.attrs.id} to=${ackStanza.attrs.to} type=${ackStanza.attrs.type || 'n/a'}`);
        }
      } else if (sourceLabel === 'notification-failsafe') {
        this.notificationFailsafeAckCount++;
        if (this.notificationFailsafeAckCount <= 10 || this.notificationFailsafeAckCount % 25 === 0) {
          console.warn(`[${this.botName}-NOTIF-ACK-FAILSAFE] 🛡️ ACK de rescate #${this.notificationFailsafeAckCount} enviado para <notification> id=${ackStanza.attrs.id} to=${ackStanza.attrs.to} type=${ackStanza.attrs.type || 'n/a'}`);
        }
      } else {
        this.failsafeAckCount++;
        console.warn(`[${this.botName}-MSG-ACK-FAILSAFE] 🛡️ ACK de rescate #${this.failsafeAckCount} enviado para <${node.tag}> id=${ackStanza.attrs.id} to=${ackStanza.attrs.to}`);
      }
      return true;
    } catch (err: any) {
      console.warn(`[${this.botName}-ACK] Error enviando ACK (${sourceLabel}) para id=${ackStanza.attrs.id}:`, err?.message || err);
      return false;
    }
  }

  private clearAllPendingMessageAckTimers() {
    for (const timer of this.pendingMessageAckTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingMessageAckTimers.clear();
    for (const timer of this.pendingStanzaAckTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingStanzaAckTimers.clear();
  }

  public markStanzaAcked(stanzaClass?: string | null, stanzaId?: string | null) {
    if (!stanzaId) return;
    if (stanzaClass) {
      const key = `${stanzaClass}:${stanzaId}`;
      const timer = this.pendingStanzaAckTimers.get(key);
      if (timer) {
        clearTimeout(timer);
        this.pendingStanzaAckTimers.delete(key);
      }
    }
    if (!stanzaClass || stanzaClass === 'message') {
      this.markMessageUpserted(stanzaId);
    }
  }

  private scheduleStanzaAckFailsafe(
    node: any,
    tag: 'receipt' | 'notification',
    timeoutMs: number
  ) {
    const id = node?.attrs?.id ? String(node.attrs.id) : '';
    if (!id) return;
    const key = `${tag}:${id}`;
    if (this.pendingStanzaAckTimers.has(key)) return;
    const sourceLabel = tag === 'receipt' ? 'receipt-failsafe' : 'notification-failsafe';
    const timer = setTimeout(() => {
      this.pendingStanzaAckTimers.delete(key);
      if (this.isReady && this.sock) {
        this.ackTopLevelStanza(node, sourceLabel).catch(() => {});
      }
    }, timeoutMs);
    this.pendingStanzaAckTimers.set(key, timer);
  }

  public markMessageUpserted(msgId?: string | null) {
    if (!msgId) return;
    const timer = this.pendingMessageAckTimers.get(msgId);
    if (timer) {
      clearTimeout(timer);
      this.pendingMessageAckTimers.delete(msgId);
    }
  }

  /**
   * Resuelve todos los JIDs de presencia válidos para un chat (Doctrina v34.32).
   * En WhatsApp Multi-Device moderno, los DMs suelen llegar como @lid, pero el servidor
   * de WhatsApp enruta de forma más confiable los chatstates (composing/recording [...]/🎙️)
   * cuando se envían al JID telefónico canónico (@s.whatsapp.net) además del @lid del hilo.
   */
  public resolvePresenceTargetJids(jid: string): string[] {
    if (!jid) return [];
    const cleaned = cleanJid(jid);
    if (!cleaned || cleaned.endsWith('@newsletter') || cleaned.includes('status@broadcast')) {
      return [];
    }
    if (cleaned.endsWith('@g.us')) {
      return [cleaned];
    }
    const targets: string[] = [];
    if (cleaned.endsWith('@lid')) {
      const phone = this.resolvePhoneForLid(cleaned);
      if (phone) {
        targets.push(`${phone}@s.whatsapp.net`);
      }
      targets.push(cleaned);
    } else if (cleaned.endsWith('@s.whatsapp.net')) {
      targets.push(cleaned);
      const lid = this.resolveLidForPhone(cleaned);
      if (lid) {
        targets.push(cleanJid(lid));
      }
    } else {
      targets.push(cleaned);
    }
    return Array.from(new Set(targets));
  }

  /**
   * Garantiza que WhatsApp reconozca la cuenta de JanIA como 'available' (en línea)
   * y con `me.name` poblado para que nunca suprima los indicadores '[...]' ni '🎙️'.
   */
  public async ensureOnlinePresence(force: boolean = false): Promise<void> {
    if (!this.sock) return;
    try {
      const me = this.sock?.authState?.creds?.me;
      if (me && !me.name) {
        me.name = 'JanIA VECY BIENES RAICES';
      }
      if (this.sock?.user && !this.sock.user.name) {
        this.sock.user.name = 'JanIA VECY BIENES RAICES';
      }
    } catch (_) { }

    const now = Date.now();
    if (!force && (now - this.lastAvailableBroadcastAt) < 25000) return;
    this.lastAvailableBroadcastAt = now;

    let emitted = false;
    if (typeof this.sock.sendPresenceUpdate === 'function') {
      try {
        await this.sock.sendPresenceUpdate('available');
        emitted = true;
      } catch (_) { }
    }
    if (!emitted && typeof this.sock.sendNode === 'function') {
      try {
        await this.sock.sendNode({
          tag: 'presence',
          attrs: { name: 'JanIA VECY BIENES RAICES', type: 'available' },
        });
      } catch (_) { }
    }
  }

  /**
   * Emite chatstate ('composing' | 'recording' | 'paused') mediante nodo binario normalizado
   * sin sufijo :device y con soporte @lid vs @s.whatsapp.net tanto en DMs como en Grupos.
   */
  public async sendPresenceSafe(type: 'composing' | 'recording' | 'paused', jid: string): Promise<void> {
    if (!this.sock) return;
    const targets = this.resolvePresenceTargetJids(jid);
    if (targets.length === 0) return;
    if (type !== 'paused') {
      await this.ensureOnlinePresence();
    }

    const botUser = {
      id: this.sock?.user?.id || this.sock?.authState?.creds?.me?.id || '573192919978@s.whatsapp.net',
      lid: this.sock?.user?.lid || this.sock?.authState?.creds?.me?.lid || '167108705018103@lid',
    };

    for (const target of targets) {
      try {
        const isGroupTarget = target.endsWith('@g.us');
        if (type !== 'paused' && !isGroupTarget && typeof this.sock.presenceSubscribe === 'function') {
          const lastSub = this.subscribedPresenceTargets.get(target) || 0;
          if ((Date.now() - lastSub) > 5 * 60 * 1000) {
            if (this.subscribedPresenceTargets.size >= 300) {
              const oldest = this.subscribedPresenceTargets.keys().next().value;
              if (oldest) this.subscribedPresenceTargets.delete(oldest);
            }
            this.subscribedPresenceTargets.set(target, Date.now());
            await Promise.race([
              Promise.resolve(this.sock.presenceSubscribe(target)).catch(() => {}),
              new Promise<void>((r) => setTimeout(r, 600))
            ]);
          }
        }

        if (typeof this.sock.sendNode === 'function') {
          let groupMode: 'lid' | 'pn' | null = null;
          if (isGroupTarget) {
            try {
              const meta = await this.getCachedGroupMetadata(target);
              groupMode = detectGroupAddressingMode(meta);
            } catch (_) {
              groupMode = 'pn';
            }
          }
          const chatStateNode = buildNormalizedChatStateNode(type, target, botUser, groupMode);
          await this.sock.sendNode(chatStateNode);
        } else if (typeof this.sock.sendPresenceUpdate === 'function') {
          await this.sock.sendPresenceUpdate(type, target);
        }
      } catch (_) { }
    }
  }

  /**
   * Inicia un bucle continuo de presencia ('composing' o 'recording') sobre todos los JIDs resueltos
   * usando <chatstate> normalizado para mantener visibles '[...]' y '🎙️' en DMs y Grupos.
   */
  public startPresenceLoop(
    jid: string,
    type: 'composing' | 'recording' = 'composing',
    intervalMs: number = 8000
  ): (opts?: { sendPaused?: boolean }) => void {
    const targets = this.resolvePresenceTargetJids(jid);
    if (!this.sock || targets.length === 0) return () => {};
    this.ensureOnlinePresence().catch(() => {});
    const [primary, ...extra] = targets;
    return startContinuousPresence(
      this.sock,
      primary,
      type,
      intervalMs,
      extra,
      (state, target) => this.sendPresenceSafe(state, target),
    );
  }

  /**
   * Watchdog determinista contra el bloqueo del event buffer interno de Baileys 6.7.19
   * (createBufferedFunction activa isBuffering=true sin flush en finally, silenciando messages.upsert).
   */
  public flushStuckEventBufferIfNeeded(force: boolean = false): boolean {
    const ev = this.sock?.ev;
    if (!ev || typeof ev.isBuffering !== 'function' || typeof ev.flush !== 'function') {
      this.bufferingObservedSince = 0;
      return false;
    }
    if (!ev.isBuffering()) {
      this.bufferingObservedSince = 0;
      return false;
    }
    const now = Date.now();
    if (!force) {
      if (!this.bufferingObservedSince) {
        this.bufferingObservedSince = now;
        return false;
      }
      if ((now - this.bufferingObservedSince) < 1800) {
        return false;
      }
    }
    this.bufferingObservedSince = 0;
    const flushed = Boolean(ev.flush());
    if (flushed) {
      this.bufferFlushCount++;
      console.log(`[${this.botName}-WATCHDOG] 🔓 Event buffer de Baileys desbloqueado automáticamente (flush #${this.bufferFlushCount}).`);
    }
    return flushed;
  }

  private startEventBufferWatchdog() {
    this.stopEventBufferWatchdog();
    this.eventBufferWatchdogTimer = setInterval(() => {
      if (!this.isReady) return;
      try {
        this.flushStuckEventBufferIfNeeded(false);
      } catch (_) { }
    }, 2000);
  }

  private stopEventBufferWatchdog() {
    if (this.eventBufferWatchdogTimer) {
      clearInterval(this.eventBufferWatchdogTimer);
      this.eventBufferWatchdogTimer = null;
    }
    this.bufferingObservedSince = 0;
  }

  // Grupos autorizados y configuraciones
  private authorizedGroups: string[] = [];
  private messageBuffers: Map<string, MessageBuffer> = new Map();
  private redirectCooldowns: Map<string, number> = new Map();
  private processingLocks: Map<string, Promise<void>> = new Map();
  private lastGroupMessageTime: Map<string, number> = new Map();
  private botSentMessageIds: Set<string> = new Set();
  private messageStore: Map<string, proto.IMessage> = new Map();
  private lastHumanIntervention: Map<string, number> = new Map();

  private phoneToLidMap: Map<string, string> = new Map([
    ['573192919978', '167108705018103@lid'],
    ['573166569719', '225954035179724@lid'],
    ['573188096811', '182781141344345@lid'],
    ['573138862997', '261731263762516@lid'],
  ]);
  private lidToPhoneMap: Map<string, string> = new Map([
    ['167108705018103', '573192919978'],
    ['225954035179724', '573166569719'],
    ['182781141344345', '573188096811'],
    ['218820279050385', '573188096811'],
    ['261731263762516', '573138862997'],
  ]);
  private recentAgendaConfirmations: Map<string, { timestamp: number; confirmationText: string; solicitudId?: string | number }> = new Map();
  private groupHumanTakeoverMap: Map<string, number> = new Map();
  private humanManualMessageIds: Set<string> = new Set();
  private groupRecentContextMap: Map<string, Array<{ senderName: string; text: string; timestamp: number }>> = new Map();

  /**
   * 🛡️ DOCTRINA EDUARDO A. RIVERA (v33.96):
   * Verifica de forma infalible si un mensaje proviene de la propia cuenta de JanIA (+573192919978 / LID 167108705018103),
   * incluso cuando es enviado manualmente desde WhatsApp Web (:46@lid) donde Baileys puede reportar fromMe=false en grupos.
   */
  public isFromOwnBotAccount(msg: proto.IWebMessageInfo, senderId?: string): boolean {
    if (!msg) return false;
    if (msg.key?.fromMe) return true;

    const botJid = this.sock?.user?.id ? cleanJid(this.sock.user.id) : '';
    const botPhone = botJid ? botJid.split('@')[0].split(':')[0] : '573192919978';
    const rawBotLid = (this.sock?.user as any)?.lid || (this.sock as any)?.authState?.creds?.me?.lid || '167108705018103@lid';
    const cleanBotLid = rawBotLid ? String(rawBotLid).split(':')[0].split('@')[0] : '167108705018103';

    const keyAny = (msg.key || {}) as any;
    const candidates = [
      senderId || '',
      msg.key?.participant || '',
      (msg as any)?.participant || '',
      keyAny.senderPn || '',
      keyAny.participantPn || '',
      keyAny.senderLid || '',
      keyAny.participantLid || '',
    ].filter(Boolean);

    for (const cand of candidates) {
      const clean = cleanJid(String(cand));
      const num = clean.split('@')[0].split(':')[0];
      if (
        (botJid && clean === botJid) ||
        (botPhone && num === botPhone) ||
        num === '573192919978' ||
        num === '3192919978' ||
        num === '167108705018103' ||
        (cleanBotLid && num === cleanBotLid) ||
        String(cand).includes('167108705018103') ||
        String(cand).includes('573192919978')
      ) {
        return true;
      }
    }

    const pushName = String(msg.pushName || '').trim();
    if (/jania\s+agente\s+ia\s+de\s+vecy/i.test(pushName) || /^✨\s*jania\b/i.test(pushName)) {
      return true;
    }

    return false;
  }

  /**
   * 🛡️ Detecta si un texto es un flyer promocional o autopresentación de JanIA ("¡Buenos días! Soy JanIA, tu aliada inmobiliaria...")
   * para evitar que JanIA confunda su propio anuncio con una consulta de un usuario.
   */
  public isSelfPresentationOrFlyerOfJanIA(text?: string | null): boolean {
    if (!text) return false;
    const clean = text.trim();
    return (
      /\b(?:soy|habla|te\s+saluda)\s+(?:✨\s*)?jania\b/i.test(clean) ||
      /\bjania,\s+tu\s+aliada\s+inmobiliaria\b/i.test(clean) ||
      /\b✨?\s*jania\s+agente\s+ia\s+de\s+vecy\b/i.test(clean)
    ) && !/@(?:✨\s*)?jania\b/i.test(clean);
  }

  /**
   * 👂 Registra en silencio el contexto conversacional reciente del grupo para que JanIA "ponga atención"
   * mientras los participantes hablan sin interrumpirlos, y tenga contexto si luego se dirigen directamente a ella.
   */
  public recordPassiveGroupContext(chatId: string, senderName: string, text: string) {
    if (!chatId || !text || !text.trim()) return;
    const cleanText = text.trim().slice(0, 350);
    if (cleanText.length < 3) return;
    const list = this.groupRecentContextMap.get(chatId) || [];
    list.push({
      senderName: senderName || 'Participante',
      text: cleanText,
      timestamp: Date.now(),
    });
    while (list.length > 8) {
      list.shift();
    }
    this.groupRecentContextMap.set(chatId, list);
  }

  public getPassiveGroupContextSummary(chatId: string): string {
    const list = this.groupRecentContextMap.get(chatId) || [];
    const now = Date.now();
    const recent = list.filter(item => now - item.timestamp < 30 * 60 * 1000);
    if (recent.length === 0) return '';
    return recent.map(item => `- ${item.senderName}: "${item.text}"`).join('\n');
  }

  public registerManualGroupTakeover(chatId: string, msgId?: string) {
    if (chatId) {
      this.groupHumanTakeoverMap.set(chatId, Date.now());
    }
    if (msgId) {
      this.humanManualMessageIds.add(msgId);
      if (this.humanManualMessageIds.size > 1000) {
        const first = this.humanManualMessageIds.values().next().value;
        if (first) this.humanManualMessageIds.delete(first);
      }
    }
  }

  public isGroupInManualTakeover(chatId: string): boolean {
    if (!chatId) return false;
    const ts = this.groupHumanTakeoverMap.get(chatId) || 0;
    return ts > 0 && Date.now() - ts < 30 * 60 * 1000;
  }

  public releaseManualGroupTakeover(chatId: string): void {
    if (chatId) {
      this.groupHumanTakeoverMap.delete(chatId);
    }
  }

  public getActiveTakeoverJids(): string[] {
    const now = Date.now();
    const active: string[] = [];
    for (const [jid, ts] of Array.from(this.groupHumanTakeoverMap.entries())) {
      if (now - ts < 30 * 60 * 1000) {
        active.push(jid);
      }
    }
    return active;
  }

  public getPassiveGroupContextList(chatId: string): Array<{ senderName: string; text: string; timestamp: number }> {
    const list = this.groupRecentContextMap.get(chatId) || [];
    const now = Date.now();
    return list.filter((item) => now - item.timestamp < 30 * 60 * 1000);
  }

  public getInboxLiveSnapshot() {
    let hasQr = Boolean((global as any).janiaBotQr);
    if (!hasQr) {
      try {
        hasQr =
          fs.existsSync(path.join(process.cwd(), this.qrFileName)) ||
          fs.existsSync(path.join(process.cwd(), 'client', 'public', 'qr-match.png'));
      } catch (_) {}
    }
    return {
      ...this.getHealthSnapshot(),
      isLoggedOut: this.isLoggedOut,
      phone: this.sock?.user?.id ? cleanJid(this.sock.user.id).split('@')[0] : '573192919978',
      hasQr,
      activeTakeoverJids: this.getActiveTakeoverJids(),
    };
  }

  public async listParticipatingGroupsCached(forceRefresh: boolean = false): Promise<{
    groups: Array<{
      id: string;
      subject: string;
      creation?: number;
      owner?: string;
      participantsCount: number;
      admins: string[];
    }>;
    fromCache: boolean;
  }> {
    const now = Date.now();
    const minCacheMs = forceRefresh ? 15_000 : 60_000;
    if (this.participatingGroupsCache && now - this.participatingGroupsCache.fetchedAt < minCacheMs) {
      return { groups: this.participatingGroupsCache.data, fromCache: true };
    }
    if (!this.isReady || !this.sock || typeof this.sock.groupFetchAllParticipating !== 'function') {
      return { groups: this.participatingGroupsCache?.data || [], fromCache: true };
    }

    try {
      const participating: any = await Promise.race([
        this.sock.groupFetchAllParticipating(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
      ]);
      if (!participating || typeof participating !== 'object') {
        return { groups: this.participatingGroupsCache?.data || [], fromCache: true };
      }

      const groups = Object.values(participating).map((g: any) => ({
        id: cleanJid(g.id),
        subject: String(g.subject || g.id || 'Grupo WhatsApp'),
        creation: g.creation,
        owner: g.owner,
        participantsCount: Array.isArray(g.participants) ? g.participants.length : 0,
        admins: Array.isArray(g.participants)
          ? g.participants
              .filter((p: any) => p.admin === 'admin' || p.admin === 'superadmin')
              .map((p: any) => String(p.id || '').split('@')[0])
              .slice(0, 20)
          : [],
      }));

      this.participatingGroupsCache = { data: groups, fetchedAt: Date.now() };
      return { groups, fromCache: false };
    } catch (err: any) {
      console.warn('[JANIA-INBOX] Error listando grupos participantes:', err?.message || err);
      return { groups: this.participatingGroupsCache?.data || [], fromCache: true };
    }
  }

  public async sendAdminInboxMessage(
    chatJid: string,
    text: string,
    opts: { adminEmail: string; activateTakeover?: boolean; allowExternalGroup?: boolean },
  ) {
    const targetJid = cleanJid(chatJid);
    const isGroup = targetJid.endsWith('@g.us');
    const isOfficial =
      targetJid === this.targetGroupId ||
      targetJid === this.buzonGroupId ||
      targetJid === this.circuloGroupId ||
      Boolean(resolveOfficialVecyGroupKey(targetJid));

    const sent = await this.queuedSend(targetJid, text, {
      allowDirectMessage: true,
      allowExternalGroup: isGroup && !isOfficial && Boolean(opts.allowExternalGroup),
      sentByAdmin: true,
      sentByAdminEmail: opts.adminEmail,
    });

    if (sent && isGroup && opts.activateTakeover !== false) {
      this.registerManualGroupTakeover(targetJid, sent?.key?.id);
    }

    return sent;
  }

  /**
   * ⚖️ Verifica que una mención a JanIA en un grupo externo corresponda a una consulta inmobiliaria, jurídica,
   * tributaria, de avalúo o solicitud de explicación, y jamás a un flyer o saludo vacío.
   */
  private async extractQuotedContextAndMedia(
    msg: any,
    rawMsg: any
  ): Promise<{
    quotedContext?: string;
    quotedImageBuffer?: string;
    quotedPdfBuffer?: string;
    quotedPdfMimeType?: string;
    hasQuotedMedia: boolean;
  }> {
    let quotedContext: string | undefined;
    let quotedImageBuffer: string | undefined;
    let quotedPdfBuffer: string | undefined;
    let quotedPdfMimeType: string | undefined;
    let hasQuotedMedia = false;

    try {
      const contextInfo =
        rawMsg?.extendedTextMessage?.contextInfo ||
        rawMsg?.imageMessage?.contextInfo ||
        rawMsg?.documentMessage?.contextInfo ||
        msg?.message?.extendedTextMessage?.contextInfo ||
        rawMsg?.contextInfo;

      if (contextInfo?.quotedMessage) {
        const unwrappedQuoted = unwrapMessage(contextInfo.quotedMessage) as any;
        quotedContext =
          unwrappedQuoted?.conversation ||
          unwrappedQuoted?.extendedTextMessage?.text ||
          unwrappedQuoted?.imageMessage?.caption ||
          unwrappedQuoted?.documentMessage?.caption ||
          undefined;

        if (unwrappedQuoted?.imageMessage) {
          hasQuotedMedia = true;
          const buf = await downloadMediaSafely({ message: contextInfo.quotedMessage } as any, 'image').catch(() => null);
          if (buf && buf.length > 0) quotedImageBuffer = buf.toString('base64');
        } else if (unwrappedQuoted?.documentMessage) {
          hasQuotedMedia = true;
          const buf = await downloadMediaSafely({ message: contextInfo.quotedMessage } as any, 'document').catch(() => null);
          if (buf && buf.length > 0) {
            quotedPdfBuffer = buf.toString('base64');
            quotedPdfMimeType = unwrappedQuoted.documentMessage.mimetype || 'application/pdf';
          }
        }
      }
    } catch {
      // No interrumpir flujo si el quotedMessage carece de metadata multimedia
    }

    return { quotedContext, quotedImageBuffer, quotedPdfBuffer, quotedPdfMimeType, hasQuotedMedia };
  }

  public isRealEstateConsultationForGroup(text?: string | null, quotedText?: string | null, hasMedia?: boolean): boolean {
    const clean = String(text || '').trim();
    const quoted = String(quotedText || '').trim();
    if (!clean && !quoted && !hasMedia) return false;
    if (this.isSelfPresentationOrFlyerOfJanIA(clean)) return false;

    const combined = `${clean} ${quoted}`.toLowerCase();
    // Si tiene signo de interrogación, media adjunta (PDF/imagen CTL), verbos de consulta o términos inmobiliarios/jurídicos
    const hasQuestionOrConsultIntent =
      Boolean(hasMedia) ||
      /[¿?]/.test(combined) ||
      /\b(?:consulta|consultar|pregunta|preguntarte|duda|inquietud|ayuda|ay[uú]dame|ay[uú]dale|explica|expl[ií]cale|expl[ií]canos|responde|resp[oó]ndele|aclara|acl[aá]rale|opinas|opini[oó]n|concepto|asesor[ií]a|orienta|ori[eé]ntanos|revisa|analiza|audita|c[oó]mo|cu[aá]nto|cu[aá]l|qu[eé]|qui[eé]n|d[oó]nde|por\s+qu[eé]|puedes|podr[ií]as|sabes)\b/i.test(combined) ||
      /\b(?:inmueble|inmobiliari[oa]|propiedad|apartamento|apto|casa|bodega|lote|local|oficina|finca|arriendo|arrendamiento|venta|compraventa|permuta|promesa|contrato|minuta|corretaje|consignaci[oó]n|otros[ií]|cl[aá]usula|cl[aá]usulas|arras|penal|desahucio|renovaci[oó]n|comisi[oó]n|canon|aval[uú]o|acm|m2|metro\s+cuadrado|predial|chip|idu|paz\s+y\s+salvo|notar[ií]a|notarial|escritura|escrituraci[oó]n|registro|retenci[oó]n|ganancia\s+ocasional|impuesto|timbre|costo\s+fiscal|dian|uvt|uvr|ley\s+\d+|decreto|c[oó]digo\s+civil|propiedad\s+horizontal|\bph\b|\brph\b|coeficiente(?:s)?|expensas?|asamblea|qu[oó]rum|impugna(?:r|ci[oó]n)?|desenglobe|englobe|subdivisi[oó]n|vivienda\s+tur[ií]stica|\brnt\b|airbnb|mascotas|cesant[ií]as|fondo|pensi[oó]n|pensiones|allianz|porvenir|protecci[oó]n|colfondos|fna|hipoteca|hipotecari[oa]|leasing|cuota\s+(?:inicial|mensual)|cap\s*rate|cash[-\s]*on[-\s]*cash|\broi\b|\byield\b|rentabilidad|renta\s+corta|punto\s+de\s+equilibrio|simula(?:r|ci[oó]n)?|embargo|sucesi[oó]n|tradici[oó]n|falsa\s+tradici[oó]n|estudio\s+de\s+t[ií]tulos|\bctl\b|\bsnr\b|\borip\b|grav[aá]men(?:es)?|patrimonio\s+de\s+familia|afectaci[oó]n|usufructo|servidumbre|anotaci[oó]n(?:es)?|dictamen|matr[ií]cula|c[eé]dula|antecedentes|nit|rues|pot|sinupot|norma|ideca|uso\s+del?\s+suelo|usos\s+permitidos|edificabilidad|constructibilidad|prefactibilidad|antejard[ií]n|aislamiento|tratamiento\s+urban[ií]stico|\bupl\b|\bupz\b|vecy|match|empresa|sociedad|raz[oó]n\s+social|c[aá]mara\s+de\s+comercio|constructora|s\.?\s*a\.?\s*s\.?|ltda|flyer|infograf[ií]a|imagen|pieza\s+gr[aá]fica|banner|marketing|swap\s+test|audita(?:r)?|optimiza(?:r)?|redacta(?:r)?|correo|carta|liquidar|liqu[ií]da(?:me)?|verifica(?:r|me)?|descarga(?:r|me)?|firma\s+digital|firma\s+electr[oó]nica|calificar|rese[ñn]a)\b/i.test(combined);

    return hasQuestionOrConsultIntent;
  }

  public registerPhoneLidMapping(phoneOrJid?: string | null, lidOrJid?: string | null) {
    if (!phoneOrJid || !lidOrJid) return;
    let cleanPhone = String(phoneOrJid).split('@')[0].split(':')[0].replace(/\D/g, '');
    if (cleanPhone.length === 10 && cleanPhone.startsWith('3')) {
      cleanPhone = '57' + cleanPhone;
    }
    const cleanLid = String(lidOrJid).split('@')[0].split(':')[0].replace(/\D/g, '');
    if (!cleanPhone || !cleanLid || cleanPhone === cleanLid) return;
    const lidJid = `${cleanLid}@lid`;
    this.phoneToLidMap.set(cleanPhone, lidJid);
    this.lidToPhoneMap.set(cleanLid, cleanPhone);
  }

  public resolveLidForPhone(phoneOrJid?: string | null): string | null {
    if (!phoneOrJid) return null;
    let cleanPhone = String(phoneOrJid).split('@')[0].split(':')[0].replace(/\D/g, '');
    if (cleanPhone.length === 10 && cleanPhone.startsWith('3')) {
      cleanPhone = '57' + cleanPhone;
    }
    return this.phoneToLidMap.get(cleanPhone) || null;
  }

  public resolvePhoneForLid(lidOrJid?: string | null): string | null {
    if (!lidOrJid) return null;
    const cleanLid = String(lidOrJid).split('@')[0].split(':')[0].replace(/\D/g, '');
    const fromRam = this.lidToPhoneMap.get(cleanLid);
    if (fromRam) return fromRam;
    const adv = lookupAdvisorSync(lidOrJid) || lookupAdvisorSync(cleanLid);
    if (adv?.phone) {
      const advDigits = String(adv.phone).replace(/\D/g, '');
      if (advDigits.length >= 10 && advDigits.length <= 15 && !isLidIdentifier(advDigits)) {
        return advDigits;
      }
    }
    return null;
  }

  public registerAgendaNotification(phoneOrJid: string, confirmationText: string, solicitudId?: string | number) {
    let cleanPhone = String(phoneOrJid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    if (cleanPhone.length === 10 && cleanPhone.startsWith('3')) {
      cleanPhone = '57' + cleanPhone;
    }
    if (!cleanPhone) return;
    const entry = { timestamp: Date.now(), confirmationText, solicitudId };
    this.recentAgendaConfirmations.set(cleanPhone, entry);
    const mappedLid = this.resolveLidForPhone(cleanPhone);
    if (mappedLid) {
      const cleanLid = mappedLid.split('@')[0];
      this.recentAgendaConfirmations.set(cleanLid, entry);
      this.recentAgendaConfirmations.set(mappedLid, entry);
    }
    // Registrar también en el historial conversacional de JanIA para que reconozca el contexto si el cliente escribe
    import('./janIA').then(({ appendDmHistory }) => {
      appendDmHistory(`${cleanPhone}@s.whatsapp.net`, 'assistant', confirmationText);
      if (mappedLid) {
        appendDmHistory(mappedLid, 'assistant', confirmationText);
      }
    }).catch(() => {});
  }

  public isWhatsAppBusinessAutoGreeting(text?: string | null): boolean {
    if (!text) return false;
    const clean = text.trim();
    if (clean.length < 15 || clean.length > 360) return false;
    return (
      /gracias\s+por\s+comunicarte\s+con\b/i.test(clean) ||
      /gracias\s+por\s+contactar(?:te)?\s+(?:a|con)\b/i.test(clean) ||
      /gracias\s+por\s+escribir(?:nos)?\s+a\b/i.test(clean) ||
      /(?:d[eé]jame|haznos)\s+saber\s+c[oó]mo\s+(?:puedo|podemos)\s+ayudarte/i.test(clean) ||
      /en\s+breve\s+(?:uno\s+de\s+nuestros\s+asesores\s+)?te\s+atenderemos/i.test(clean) ||
      /bienvenid[oa]s?\s+a\s+[\w\s]{2,40}[.,!]\s*(?:¿?en\s+qu[eé]\s+podemos\s+ayudarte|¿?c[oó]mo\s+podemos\s+ayudarte)/i.test(clean)
    );
  }

  public saveMessageToStore(id: string, message: proto.IMessage) {
    if (!id || !message) return;
    const unwrapped = (message as any)?.deviceSentMessage?.message
      || (message as any)?.ephemeralMessage?.message
      || message;
    // 🛡️ Evitar almacenar reacciones o mensajes puramente de protocolo: si alguien en grupos grandes
    // solicita retry sobre una reacción (👍/👌/📝), Baileys dispara tormentas rate-overlimit y bloquea ACKs.
    if ((unwrapped as any)?.reactionMessage || ((unwrapped as any)?.protocolMessage && !(unwrapped as any)?.protocolMessage?.editedMessage)) {
      return;
    }
    this.messageStore.set(id, unwrapped);
    if (this.messageStore.size > 2000) {
      const firstKey = this.messageStore.keys().next().value;
      if (firstKey) this.messageStore.delete(firstKey);
    }
  }
  private dmMessageBuffers: Map<string, { messages: any[]; timer: NodeJS.Timeout | null }> = new Map();
  private groupMetadataCache: Map<string, { data: any; time: number }> = new Map();
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private reactedMessageIds: Map<string, { emoji: string; time: number }> = new Map();
  private reactionQueue: Promise<void> = Promise.resolve();
  private lastReactionTimestamp: number = 0;
  private readonly MIN_REACTION_INTERVAL_MS = 1200;

  private async getCachedGroupMetadata(chatId: string) {
    const cached = this.groupMetadataCache.get(chatId);
    if (cached && Date.now() - cached.time < 10 * 60 * 1000) {
      return cached.data;
    }
    try {
      const data = await Promise.race([
        this.sock?.groupMetadata(chatId),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
      if (data) {
        this.groupMetadataCache.set(chatId, { data, time: Date.now() });
      }
      return data;
    } catch (_) {
      return cached?.data || null;
    }
  }

  public async resolveGroupName(chatId: string): Promise<string> {
    const KNOWN_GROUPS: Record<string, string> = {
      '120363260108880069@g.us': VECY_OFFICIAL_GROUPS.grupo1.name,
      '120363417740040773@g.us': VECY_OFFICIAL_GROUPS.grupo2.name,
      '120363403507276533@g.us': VECY_OFFICIAL_GROUPS.grupo3.name,
      '120363029834368375@g.us': 'Santas-Carolina-Bosques-Calleja',
    };

    if (KNOWN_GROUPS[chatId]) return KNOWN_GROUPS[chatId];

    try {
      const metadata = await this.getCachedGroupMetadata(chatId);
      if (metadata && metadata.subject && metadata.subject.trim()) {
        return metadata.subject.trim();
      }
    } catch (_) { }

    return 'Grupo Inmobiliario WhatsApp';
  }

  public targetGroupId: string = '120363260108880069@g.us';
  public buzonGroupId: string = '120363417740040773@g.us';
  public circuloGroupId: string = '120363403507276533@g.us';
  public channelNewsletterId: string = process.env.WHATSAPP_CHANNEL_NEWSLETTER_ID || '';
  private cooldownMap: Map<string, any> = new Map();
  private cooldownFile: string = path.join(process.cwd(), '.cooldown_map.json');
  private recentReviewPromptUsers: Map<string, number> = new Map();
  private postReviewInvitationTimers: Map<string, NodeJS.Timeout> = new Map();
  private recentGroupInviteUsers: Map<string, number> = new Map();
  private userFreeToolConsultationsCount: Map<string, number> = new Map();
  private userPolitenessTimers: Map<string, NodeJS.Timeout> = new Map();
  private userAwaitingReviewConsent: Map<string, { timestamp: number; userName?: string }> = new Map();

  /**
   * PROTOCOLO DE URBANIDAD DE CARREÑO Y CALIFICACIÓN (v32.96 — Eduardo A. Rivera):
   * Registra la entrega de un servicio gratuito (Cédula, Predial, IDU, Notarial).
   * Si el usuario fue maleducado y no dice ni gracias tras recibir el reporte,
   * JanIA espera un tiempo prudencial de 1 minuto (60s) tras la última interacción
   * y amablemente le pregunta si puede ayudar a mantener el servicio gratuito.
   */
  public onFreeToolServiceDelivered(senderId: string, userName?: string) {
    const currentCount = (this.userFreeToolConsultationsCount.get(senderId) || 0) + 1;
    this.userFreeToolConsultationsCount.set(senderId, currentCount);

    const lastReviewSent = this.recentReviewPromptUsers.get(senderId) || 0;
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    if (lastReviewSent >= oneDayAgo) return;

    // Cancelar cualquier temporizador previo pendiente (espera de 1 minuto desde la ÚLTIMA interacción)
    const existingTimer = this.userPolitenessTimers.get(senderId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.userPolitenessTimers.delete(senderId);
    }

    console.log(`[JANIA-MATCH] ⏱️ Programando protocolo de Urbanidad de Carreño para ${senderId} (1 min de espera post-servicio)...`);
    const timer = setTimeout(async () => {
      this.userPolitenessTimers.delete(senderId);
      const recentSent = this.recentReviewPromptUsers.get(senderId) || 0;
      if (Date.now() - recentSent < 24 * 60 * 60 * 1000) return;

      try {
        const { getPendingUnconfirmedDoc } = await import('./identityVerificationService');
        if (getPendingUnconfirmedDoc(senderId)) {
          console.log(`[JANIA-MATCH] ⏸️ Omitiendo recordatorio 60s de reseña para ${senderId}: tiene confirmación de documento pendiente.`);
          return;
        }
        const { buildWinningGoogleReviewMessage } = await import('./politenessService');
        const promptText = buildWinningGoogleReviewMessage(userName);
        await this.queuedSend(senderId, promptText, { allowDirectMessage: true, skipDelay: true });
        await this.logToDb(senderId, 'janIA', promptText);
        const { appendDmHistory } = await import('./janIA');
        appendDmHistory(senderId, 'assistant', promptText);

        this.recentReviewPromptUsers.set(senderId, Date.now());
        console.log(`[JANIA-MATCH] ⭐ Solicitud ganadora de Google Reviews entregada a ${senderId} tras entrega de servicio.`);
      } catch (err: any) {
        console.error('[JANIA-MATCH] Error enviando solicitud de Google Reviews tras entrega de servicio:', err?.message);
      }
    }, 60 * 1000);

    this.userPolitenessTimers.set(senderId, timer);
  }

  public maybeTriggerFreeServiceReviewPrompt(_senderId: string, _userName?: string) {
    // Extirpada la plantilla de donaciones (Doctrina v33.03)
    // La entrega de herramientas gratuitas ya cierra con: "Un servicio de cortesía de VECY BIENES RAÍCES 🤝."
    return;
  }

  /**
   * Programa la invitación con los enlaces de los 3 grupos oficiales unos minutos después
   * de haber enviado la solicitud de calificación en privado (Doctrina v32.59 de Eduardo A. Rivera).
   */
  public schedulePostReviewGroupInvitation(senderId: string, userName?: string) {
    if (this.postReviewInvitationTimers.has(senderId)) return;

    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
    const lastInviteSent = this.recentGroupInviteUsers.get(senderId) || 0;
    if (Date.now() - lastInviteSent < SEVEN_DAYS_MS) return;

    // "Unos minutos después de la calificación" -> 2.5 minutos (150 segundos)
    const DELAY_MS = 2.5 * 60 * 1000;
    console.log(`[JANIA-MATCH] ⏱️ Programando invitación a grupos post-calificación para ${senderId} en 2.5 minutos...`);

    const timer = setTimeout(async () => {
      this.postReviewInvitationTimers.delete(senderId);
      try {
        this.recentGroupInviteUsers.set(senderId, Date.now());
        const realName = userName || "Colega";
        const firstName = extractFirstName(realName);

        const groupInviteMsg =
          `Hola ${firstName} 👋😊 Por cierto, quería preguntarte: ¿ya haces parte de nuestros grupos oficiales de WhatsApp de *VECY BIENES RAÍCES*? 🇨🇴✨\n\n` +
          `Para mantener el trabajo ordenado y ayudarte a cerrar negocios rápido, tenemos 3 espacios especializados para ti y toda la comunidad:\n\n` +
          `1️⃣ 🏢 *${VECY_OFFICIAL_GROUPS.grupo1.name}*\n` +
          `👉 ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n` +
          `📌 *¿Para qué sirve?* Este grupo es sagrado y exclusivo para compartir tus **OFERTAS🏷️** (inmuebles en venta o arriendo) y **DEMANDAS📝** (requerimientos de clientes listos). Yo escaneo y cruzo los datos al instante para encontrarte MATCH comercial.\n\n` +
          `2️⃣ 💡 *${VECY_OFFICIAL_GROUPS.grupo2.name}*\n` +
          `👉 ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
          `📌 *¿Para qué sirve?* Espacio libre para consultas inmobiliarias públicas, tips del día, noticias del sector, valor de metro cuadrado, dudas jurídicas, tributarias y debates con colegas.\n\n` +
          `3️⃣ 🌐 *${VECY_OFFICIAL_GROUPS.grupo3.name}*\n` +
          `👉 ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n` +
          `📌 *¿Para qué sirve?* Espacio de nuestra comunidad de aliados para compartir tus experiencias del día a día en los negocios, casos reales cotidianos que te hayan pasado a ti o a otros colegas, proponer foros inmobiliarios y construir juntos el futuro de nuestra red colaborativa.\n\n` +
          `¡Y recuerda que para cualquier consulta privada o confidencial, me puedes escribir directamente aquí a mi chat privado! 🤝🚀 ¿Ya estás en todos o te gustaría que te oriente sobre alguno?`;

        await this.queuedSend(senderId, groupInviteMsg, { allowDirectMessage: true });
        await this.logToDb(senderId, 'janIA', groupInviteMsg);
        console.log(`[JANIA-MATCH] ✓ Invitación a grupos post-calificación entregada a ${senderId}`);
      } catch (err: any) {
        console.error(`[JANIA-MATCH] Error enviando invitación a grupos post-calificación a ${senderId}:`, err?.message);
      }
    }, DELAY_MS);

    this.postReviewInvitationTimers.set(senderId, timer);
  }

  constructor(options?: JaniaBotOptions) {
    if (options) {
      if (options.sessionFolderName) this.sessionFolderName = options.sessionFolderName;
      if (options.qrFileName) this.qrFileName = options.qrFileName;
      if (options.botName) this.botName = options.botName;
      if (options.isWorkerOnly !== undefined) this.isWorkerOnly = options.isWorkerOnly;
    }

    if (!this.isWorkerOnly) {
      (global as any).janiaMatchBotInstance = this;
    }
    console.log(`[${this.botName}] Inicializando JanIA Bot con Baileys (Carpeta: ${this.sessionFolderName})...`);

    // Cargar grupos desde la configuración o usar defaults
    const groupsEnv = process.env.JANIA_MATCH_GROUPS;
    if (groupsEnv) {
      this.authorizedGroups = groupsEnv.split(',').map(g => g.trim());
    } else {
      this.authorizedGroups = [
        '120363260108880069@g.us', // 1. 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴
        '120363417740040773@g.us', // 2. 𝗩𝗘𝗖𝗬 𝗧𝗜𝗣𝗦💡/𝗡𝗢𝗧𝗜𝗖𝗜𝗔𝗦📰/𝗖𝗢𝗡𝗦𝗨𝗟𝗧𝗔𝗦 𝗜𝗡𝗠𝗢𝗕𝗜𝗟𝗜𝗔𝗥𝗜𝗔𝗦⁉️🏠
        '120363403507276533@g.us'  // 3. 𝗣𝗥𝗢𝗬𝗘𝗖𝗧𝗢: 🌐 "𝗩𝗘𝗖𝗬𝗕𝗜𝗘𝗡𝗘𝗦𝗥𝗔𝗜𝗖𝗘𝗦"🚀
      ];
    }

    this.loadCooldowns();
    this.setupGracefulShutdown();
    this.startDbHeartbeat();
    this.startConnectionLivenessWatchdog();
  }

  private startConnectionLivenessWatchdog() {
    if (!this.isBotRuntimeEnabled()) return;
    if (this.connectionLivenessTimer) {
      clearInterval(this.connectionLivenessTimer);
    }
    this.connectionLivenessTimer = setInterval(() => {
      if (this.isLoggedOut) return;
      if (!this.isReady && !this.isInitializing && !this.reconnectTimer) {
        console.warn(`[${this.botName}-LIVENESS] ⚠️ Socket sin conexión activa ni reconexión programada. Lanzando initialize() de recuperación...`);
        this.initialize().catch((err) => {
          console.error(`[${this.botName}-LIVENESS] Error en recuperación:`, err?.message || err);
        });
      }
    }, 30000);
  }

  private startDbHeartbeat() {
    if (process.env.NODE_ENV === "development" && process.env.ENABLE_LOCAL_WHATSAPP !== "true" && process.env.ENABLE_WHATSAPP_BOT !== "true") {
      return;
    }

    // Initial status update
    this.updateStatusInDb().catch(err => console.error(`[${this.botName}-DB] Error in initial status update:`, err));

    // Send heartbeat every 30 seconds
    setInterval(() => {
      this.updateStatusInDb().catch(err => console.error(`[${this.botName}-DB] Error in heartbeat status update:`, err));
    }, 30000);
  }

  public async updateStatusInDb() {
    try {
      const db = await getDb();
      if (!db) return;

      const rawPhone = this.sock?.user?.id ? this.sock.user.id.split('@')[0].split(':')[0] : null;
      const phone = rawPhone || "573192919978";
      const jid = this.isWorkerOnly ? "system:bot_status_worker2" : "system:bot_status";

      const sessionPayload = {
        isReady: this.isReady,
        phone,
        botName: this.botName,
        waVersion: this.waVersion,
        bufferFlushCount: this.bufferFlushCount,
        lastWsMessageNodeAt: this.lastWsMessageNodeAt || null,
        lastIncomingMessageAt: this.lastIncomingMessageAt || null,
        lastDisconnectCode: this.lastDisconnectCode,
        lastDisconnectReason: this.lastDisconnectReason,
        updatedAt: new Date().toISOString(),
      };

      await db
        .insert(pendingSessions)
        .values({
          jid,
          sessionData: sessionPayload,
          createdAt: new Date(),
        })
        .onConflictDoUpdate({
          target: pendingSessions.jid,
          set: {
            sessionData: sessionPayload,
          },
        });

      console.log(`[${this.botName}-DB] Bot status heartbeat updated: isReady=${this.isReady}, phone=${phone}`);
    } catch (err: any) {
      console.error(`[${this.botName}-DB] Failed to update bot status in DB:`, err.message);
    }
  }

  public async initialize() {
    if (this.isInitializing) {
      console.log(`[${this.botName}] ⏳ Inicialización ya en curso. Omitiendo reentrada simultánea.`);
      return;
    }
    this.isInitializing = true;
    this.stopEventBufferWatchdog();
    this.stopOfflineBatchPump();
    this.clearAllPendingMessageAckTimers();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      // 🛡️ Limpieza determinista del socket y listeners anteriores antes de crear uno nuevo
      if (this.sock) {
        try {
          this.sock.ev.removeAllListeners('connection.update');
          this.sock.ev.removeAllListeners('creds.update');
          this.sock.ev.removeAllListeners('messages.upsert');
          this.sock.ev.removeAllListeners('group.join-request' as any);
          this.sock.ev.removeAllListeners('group-participants.update' as any);
          if (typeof (this.sock as any).end === 'function') {
            (this.sock as any).end(undefined);
          } else if (this.sock.ws && typeof this.sock.ws.close === 'function') {
            this.sock.ws.close();
          }
        } catch (cleanupErr) {
          // Silencioso
        }
      }

      const sessionDir = path.join(process.cwd(), this.sessionFolderName);
      if (!fs.existsSync(sessionDir)) {
        fs.mkdirSync(sessionDir, { recursive: true });
      }
      const purgedZombies = purgeZombieEmptySessionFiles(sessionDir);
      if (purgedZombies > 0) {
        console.log(`[SIGNAL-ZOMBIE-CLEANUP] 🧹 Eliminados ${purgedZombies} archivos de sesión Signal vacíos (zombi 31B) en ${this.sessionFolderName}.`);
      }
      const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

      // 🛡️ DOCTRINA v32.51 / v33.95 / v34.36: Caché LRU en RAM sobre .baileys_auth (26k+ archivos) +
      // blindaje contra error "No open session" y purga de pendingPreKey zombies en Baileys.
      const MAX_AUTH_CACHE_ENTRIES = 15000;
      const setAuthCache = (cacheKey: string, val: any) => {
        if (this.authKeyMemoryCache.has(cacheKey)) {
          this.authKeyMemoryCache.delete(cacheKey);
        } else if (this.authKeyMemoryCache.size >= MAX_AUTH_CACHE_ENTRIES) {
          const oldest = this.authKeyMemoryCache.keys().next().value;
          if (oldest !== undefined) this.authKeyMemoryCache.delete(oldest);
        }
        this.authKeyMemoryCache.set(cacheKey, val);
      };

      const originalKeysGet = state.keys.get.bind(state.keys);
      const originalKeysSet = state.keys.set.bind(state.keys);

      state.keys.get = (async (type: any, ids: string[]) => {
        const data: Record<string, any> = {};
        const missingIds: string[] = [];

        for (const id of ids) {
          const cacheKey = `${type}:${id}`;
          if (this.authKeyMemoryCache.has(cacheKey)) {
            const cachedVal = this.authKeyMemoryCache.get(cacheKey);
            this.authKeyMemoryCache.delete(cacheKey);
            this.authKeyMemoryCache.set(cacheKey, cachedVal);
            data[id] = cachedVal;
          } else {
            missingIds.push(id);
          }
        }

        if (missingIds.length > 0) {
          const fetched = await originalKeysGet(type, missingIds);
          for (const id of missingIds) {
            const val = (fetched as any)[id] ?? null;
            data[id] = val;
            if (val !== null && val !== undefined) {
              setAuthCache(`${type}:${id}`, val);
            }
          }
        }

        if (type === 'session') {
          const now = Date.now();
          for (const id of ids) {
            const sessRecord: any = data[id];
            if (sessRecord) {
              const sanitized = sanitizeSessionRecordOnRead(sessRecord, now);
              if (!sanitized) {
                // Archivo zombi de 31B ({_sessions:{}}) o sin sesión abierta: borrar del caché y del disco
                // para que assertSessions solicite una PreKey fresca de inmediato.
                data[id] = null;
                this.authKeyMemoryCache.delete(`${type}:${id}`);
                Promise.resolve(originalKeysSet({ session: { [id]: null } })).catch(() => {});
              } else {
                data[id] = sanitized;
              }
            }
          }
        }
        return data;
      }) as any;

      state.keys.set = (async (data: any) => {
        const normalizedData = normalizeSessionWritePayload(data);
        if (normalizedData && typeof normalizedData === 'object') {
          for (const category of Object.keys(normalizedData)) {
            const catMap = normalizedData[category];
            if (!catMap || typeof catMap !== 'object') continue;
            for (const id of Object.keys(catMap)) {
              const val = catMap[id];
              const cacheKey = `${category}:${id}`;
              if (val) {
                setAuthCache(cacheKey, val);
              } else {
                this.authKeyMemoryCache.delete(cacheKey);
              }
            }
          }
        }
        return originalKeysSet(normalizedData);
      }) as any;

      // Guardar las credenciales iniciales de inmediato en disco para evitar que se pierdan
      if (!fs.existsSync(path.join(sessionDir, 'creds.json'))) {
        await saveCreds();
        console.log(`[${this.botName}] 💾 Guardadas credenciales iniciales de Baileys en ${this.sessionFolderName}.`);
      }

      let version: any = [2, 3000, 1055517766];
      try {
        const fetchedWa = await fetchLatestWaWebVersion({ timeout: 8000 } as any);
        if (fetchedWa && fetchedWa.version && fetchedWa.isLatest) {
          version = fetchedWa.version;
        } else {
          const fetched = await fetchLatestBaileysVersion();
          if (fetched && fetched.version) {
            version = fetched.version;
          }
        }
      } catch (e) {
        try {
          const fetched = await fetchLatestBaileysVersion();
          if (fetched && fetched.version) {
            version = fetched.version;
          }
        } catch (_) { }
      }
      this.waVersion = Array.isArray(version) ? version.join('.') : String(version);

      console.log(`[${this.botName}] Estableciendo conexión por WebSocket (WA Web v${this.waVersion})...`);
      const formatBaileysLogArgs = (args: any[]) => {
        try {
          return args
            .map((a) => {
              if (typeof a === 'string') return a;
              if (a && typeof a === 'object') {
                if (a.err?.message) {
                  return JSON.stringify({ ...a, errMessage: String(a.err.message) }).slice(0, 220);
                }
                if (a.message) return String(a.message);
                return JSON.stringify(a).slice(0, 180);
              }
              return String(a);
            })
            .join(' ')
            .slice(0, 260);
        } catch {
          return '';
        }
      };
      const silentLogger: any = {
        level: 'error',
        log: () => { },
        trace: () => { },
        debug: () => { },
        info: () => { },
        warn: () => { },
        error: (...args: any[]) => {
          const msg = formatBaileysLogArgs(args);
          if (msg) console.error(`[BAILEYS-INTERNAL-ERROR] ${msg}`);
        },
        fatal: (...args: any[]) => {
          const msg = formatBaileysLogArgs(args);
          console.error(`[BAILEYS-INTERNAL-FATAL] ${msg}`);
        },
        child: () => silentLogger
      };

      const makeWASocket = getWASocket();
      this.sock = makeWASocket({
        auth: state,
        version,
        logger: silentLogger as any,
        printQRInTerminal: false, // Lo manejamos nosotros de forma personalizada
        browser: Browsers.ubuntu('Chrome'),
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false, // 🛡️ Evita bloqueo AwaitingInitialSync en ev.buffer() (Doctrina v34.32)
        fireInitQueries: false, // 🛡️ Evita timeout de 90s en init queries al abrir socket (Doctrina v34.32)
        markOnlineOnConnect: true, // 🛡️ Mantiene a JanIA en línea y habilita los puntitos [...] y micrófono 🎙️ en WhatsApp
        connectTimeoutMs: 90000, // Aumentado a 90s para conexiones lentas
        defaultQueryTimeoutMs: 90000,
        keepAliveIntervalMs: 20000, // Ping Keep-Alive de WebSocket cada 20 segundos
        maxMsgRetryCount: 5, // 🛡️ Permite ciclo completo de retry + <keys> sin PDO al móvil (placeholderResendBypass v34.79)
        retryRequestDelayMs: 400, // 🛡️ Agiliza cola global retryMutex manteniendo protegido el móvil (v34.89)
        msgRetryCounterCache: this.getMsgRetryCounterCache() as any,
        placeholderResendCache: createNoopPlaceholderResendCache() as any,
        cachedGroupMetadata: async (jid: string) => this.getCachedGroupMetadata(jid),
        emitOwnEvents: true,
        patchMessageBeforeSending: async (message: any, recipientJids?: string[]) => {
          try {
            if (
              !Array.isArray(recipientJids) ||
              recipientJids.length === 0 ||
              !this.sock?.signalRepository?.jidToSignalProtocolAddress ||
              !this.sock?.authState?.keys?.get
            ) {
              return message;
            }
            const isGroupSenderKeyDistribution = Boolean((message as any)?.senderKeyDistributionMessage);
            const filtered = await filterParticipantsWithOpenSignalSessions({
              jids: recipientJids,
              getSessionsBatch: async (addrs: string[]) =>
                (await this.sock.authState.keys.get('session', addrs)) || {},
              toSignalAddr: (targetJid: string) =>
                this.sock.signalRepository.jidToSignalProtocolAddress(targetJid),
              isGroupSenderKeyDistribution,
            });
            if (filtered.droppedJids.length > 0) {
              this.emptyEncParticipantsFilteredCount += filtered.droppedJids.length;
              this.lastEmptyEncFilteredAt = Date.now();
              console.warn(
                `[JanIA-Signal] 🛡️ Filtrados ${filtered.droppedJids.length}/${recipientJids.length} dispositivos sin sesión Signal abierta en patchMessageBeforeSending (protección e2ee_stanza_queue móvil).`,
              );
              return filtered.keptJids.map((recipientJid) => ({ recipientJid, ...message }));
            }
          } catch (_) { }
          return message;
        },
        getMessage: async (key: proto.IMessageKey) => {
          if (key?.id && this.messageStore.has(key.id)) {
            const stored = this.messageStore.get(key.id);
            if (key?.remoteJid?.endsWith('@g.us') && (stored as any)?.reactionMessage) {
              return undefined;
            }
            return stored;
          }
          return undefined;
        },
      });

      // Interceptar sendNode saliente para cancelar failsafes cuando Baileys ya envió el <ack> nativo,
      // eliminar nodos <enc> vacíos de 0 bytes (v34.75) y normalizar chatstate (@lid / sin sufijo :device)
      if (this.sock && typeof this.sock.sendNode === 'function') {
        const originalSendNode = this.sock.sendNode.bind(this.sock);
        this.sock.sendNode = async (node: any) => {
          try {
            if (node?.tag === 'message') {
              const sanitized = sanitizeEmptyEncryptedParticipantNodes(node);
              if (sanitized.droppedEmptyParticipants > 0) {
                this.emptyEncParticipantsFilteredCount += sanitized.droppedEmptyParticipants;
                this.lastEmptyEncFilteredAt = Date.now();
                console.warn(`[JanIA-Signal] 🛡️ Filtrados ${sanitized.droppedEmptyParticipants} nodos <enc> vacíos (0 bytes) antes de enviar stanza id=${node?.attrs?.id || 'n/a'} (protección e2ee_stanza_queue móvil).`);
              }
              if (sanitized.shouldDropStanza) {
                this.emptyEncStanzasDroppedCount++;
                console.warn(`[JanIA-Signal] 🛡️ Stanza <message> id=${node?.attrs?.id || 'n/a'} omitida por contener únicamente ciphertext vacío.`);
                return;
              }
              node = sanitized.node;
            }
            if (node?.tag === 'ack' && node?.attrs?.id) {
              this.markStanzaAcked(node.attrs.class, node.attrs.id);
            } else if (node?.tag === 'chatstate' && node?.attrs?.to) {
              const targetTo = String(node.attrs.to);
              if (targetTo.endsWith('@lid')) {
                const normalizedLid = cleanJid(this.sock?.user?.lid || this.sock?.authState?.creds?.me?.lid || '167108705018103@lid');
                node.attrs.from = normalizedLid;
              } else if (node.attrs.from) {
                node.attrs.from = cleanJid(String(node.attrs.from));
              }
            }
          } catch (_) { }
          return originalSendNode(node);
        };
      }

      // 📡 Escudo Anti-Stream-Errored(ack) (Doctrina v34.33 / v34.36 — Baileys Issue #2858):
      // 1) WhatsApp entrega historias como stanza <status> de nivel superior que Baileys 6.7.19 no maneja ni acusa (ACK),
      //    congelando toda la cola entrante y provocando cortes "Stream Errored (ack)" cada ~50 minutos en bucle infinito.
      // 2) Resguarda <message>, <receipt> y <notification> atascados por tormentas rate-overlimit/retry con ACK de rescate
      //    (cancelado de inmediato si Baileys emite su <ack> nativo antes del vencimiento).
      if (this.sock?.ws && typeof this.sock.ws.on === 'function') {
        const KNOWN_WA_STANZA_TAGS = new Set([
          'message', 'call', 'receipt', 'notification', 'presence', 'chatstate',
          'ib', 'iq', 'ack', 'success', 'failure', 'stream:error', 'xmlstreamend', 'status'
        ]);

        this.sock.ws.on('CB:status', (node: any) => {
          this.ackTopLevelStanza(node, 'status').catch(() => {});
        });

        // Baileys 6.7.x acusa <receipt> y <notification> nativamente en su finally interno;
        // no duplicar con failsafe ACKs que inflan receiptFailsafeAckCount.

        this.sock.ws.on('CB:message', (node: any) => {
          this.lastWsMessageNodeAt = Date.now();
          this.wsMessagesReceivedCount++;
          const msgId = node?.attrs?.id ? String(node.attrs.id) : '';
          if (msgId && !this.pendingMessageAckTimers.has(msgId)) {
            const failsafeTimer = setTimeout(() => {
              this.pendingMessageAckTimers.delete(msgId);
              if (this.isReady && this.sock) {
                this.ackTopLevelStanza(node, 'message-failsafe').catch(() => {});
              }
            }, 12000);
            this.pendingMessageAckTimers.set(msgId, failsafeTimer);
          }
        });

        this.sock.ws.on('CB:ib,,offline_preview', (node: any) => {
          this.offlinePreviewCount++;
          try {
            const previewChild = Array.isArray(node?.content) ? node.content[0] : null;
            const previewAttrs = previewChild?.attrs || node?.attrs || {};
            const expectedCount = Number(previewAttrs.count || 0);
            console.log(`[${this.botName}-OFFLINE] 📦 offline_preview #${this.offlinePreviewCount} recibido:`, JSON.stringify(previewAttrs));
            this.startOfflineBatchPump(expectedCount);
          } catch (_) { }
        });

        this.sock.ws.on('CB:ib,,offline', (node: any) => {
          this.offlineCompletedCount++;
          const drainedBatches = this.offlineBatchRequestsSent;
          const drainedFrames = this.offlineFramesReceived;
          this.stopOfflineBatchPump();
          try {
            const offChild = Array.isArray(node?.content) ? node.content[0] : null;
            console.log(`[${this.botName}-OFFLINE] 🎉 Cola offline 100% completada (#${this.offlineCompletedCount}, serverCount=${offChild?.attrs?.count ?? '0'}, lotes=${drainedBatches}, frames=${drainedFrames}). ¡Tráfico EN VIVO desbloqueado!`);
          } catch (_) { }
          setTimeout(() => {
            try { this.flushStuckEventBufferIfNeeded(true); } catch (_) { }
          }, 500);
        });

        this.sock.ws.on('frame', (frame: any) => {
          try {
            if (!frame || frame instanceof Uint8Array || !frame.tag) return;
            if (this.offlineDrainActive && frame?.attrs?.offline !== undefined) {
              this.offlineFramesReceived++;
              this.offlineFramesSinceLastBatch++;
              this.lastOfflineFrameAt = Date.now();
              if (this.offlineFramesSinceLastBatch >= 95) {
                this.requestNextOfflineBatch(100).catch(() => {});
              }
            }
            const tag = String(frame.tag);
            if (!KNOWN_WA_STANZA_TAGS.has(tag)) {
              if (!this.unknownStanzaTagsLogged.has(tag)) {
                this.unknownStanzaTagsLogged.add(tag);
                console.warn(`[${this.botName}-STANZA] ⚠️ Stanza desconocida de nivel superior detectada: <${tag}> attrs=${JSON.stringify(frame.attrs || {})}`);
              }
              if (frame?.attrs?.id && frame?.attrs?.from) {
                this.ackTopLevelStanza(frame, 'status').catch(() => {});
              }
            }
          } catch (_) { }
        });
      }

      // 🛡️ DOCTRINA v33.95: Normalizador de Reintentos (CB:receipt retry) Cruzados entre LID (@lid) y PN (@s.whatsapp.net)
      // Corrige el bug nativo de Baileys donde un dispositivo acompañante propio (WhatsApp Web 167108705018103:46@lid)
      // o el móvil de un contacto solicita retry usando su LID para un mensaje despachado originalmente a @s.whatsapp.net.
      if (this.sock?.ws && typeof this.sock.ws.prependListener === 'function') {
        this.sock.ws.prependListener('CB:receipt', (node: any) => {
          try {
            if (!node?.attrs || node.attrs.type !== 'retry') return;
            const mePhone = (this.sock?.user?.id || state.creds?.me?.id || '573192919978').split(':')[0].split('@')[0];
            const meLid = (state.creds?.me?.lid || '167108705018103').split(':')[0].split('@')[0];
            const targetChat = String(node.attrs.recipient || node.attrs.from || '');
            const isTargetPnChat = targetChat.endsWith('@s.whatsapp.net');
            const isTargetLidChat = targetChat.endsWith('@lid');

            const rewriteJidDomain = (rawJid?: string): string | undefined => {
              if (!rawJid) return rawJid;
              const [userAndDev, server] = rawJid.split('@');
              if (!userAndDev || !server) return rawJid;
              const [userPart, devPart] = userAndDev.split(':');
              const devSuffix = devPart !== undefined ? `:${devPart}` : '';

              if (isTargetPnChat && server === 'lid') {
                if (userPart === meLid || userPart === '167108705018103') {
                  return `${mePhone}${devSuffix}@s.whatsapp.net`;
                }
                const targetPhone = targetChat.split('@')[0].split(':')[0];
                if (targetPhone) {
                  this.registerPhoneLidMapping(targetPhone, userPart);
                  return `${targetPhone}${devSuffix}@s.whatsapp.net`;
                }
              } else if (isTargetLidChat && server === 's.whatsapp.net') {
                if (userPart === mePhone || userPart === '573192919978') {
                  return `${meLid}${devSuffix}@lid`;
                }
              }
              return rawJid;
            };

            if (node.attrs.recipient) {
              node.attrs.from = rewriteJidDomain(node.attrs.from);
            }
            if (node.attrs.participant) {
              node.attrs.participant = rewriteJidDomain(node.attrs.participant);
            }
          } catch (_) { }
        });
      }

      // 🛡️ DOCTRINA v32.51: Blindaje E2E Signal contra caídas por "No open session"
      // Interceptamos encryptMessage para auto-sanar sesiones cerradas y evitar que un participante con sesión cerrada aborte la entrega a todo el grupo
      if (this.sock?.signalRepository?.encryptMessage) {
        const origEncryptMessage = this.sock.signalRepository.encryptMessage.bind(this.sock.signalRepository);
        this.sock.signalRepository.encryptMessage = async (params: { jid: string; data: Buffer }) => {
          try {
            return await origEncryptMessage(params);
          } catch (err: any) {
            if (err?.message?.includes("No open session") && typeof (this.sock as any)?.assertSessions === 'function') {
              try {
                await (this.sock as any).assertSessions([params.jid], true);
                return await origEncryptMessage(params);
              } catch (retryErr) {
                this.encryptEmptyFallbackCount++;
                console.warn(`[JanIA-Signal] ⚠️ Dispositivo ${params.jid} sin sesión abierta en WhatsApp. Omitiendo nodo para preservar la entrega al grupo.`);
                return { type: 'pkmsg', ciphertext: Buffer.alloc(0) };
              }
            }
            throw err;
          }
        };
      }

      this.setupEventListeners(saveCreds);
    } catch (err: any) {
      console.error(`[${this.botName}] Error crítico al inicializar el cliente Baileys:`, err);
    } finally {
      this.isInitializing = false;
    }
  }

  private setupEventListeners(saveCreds: () => Promise<void>) {
    this.sock.ev.on('creds.update', async () => {
      try {
        await saveCreds();
      } catch (err: any) {
        console.error(`[${this.botName}] ❌ Error al guardar credenciales:`, err.message || err);
      }
    });

    this.sock.ev.on('connection.update', async (update: any) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log(`\n[${this.botName}] 🔌 ESCANEA ESTE CÓDIGO QR PARA VINCULAR ${this.botName} (+573192919978):`);
        qrcodeTerminal.generate(qr, { small: true });

        (global as any).janiaBotQr = qr;

        // Guardar el QR como imagen PNG accesible desde el navegador
        try {
          const qrPath = path.join(process.cwd(), this.qrFileName);
          const publicQrDir = path.join(process.cwd(), "client", "public");
          if (!fs.existsSync(publicQrDir)) {
            fs.mkdirSync(publicQrDir, { recursive: true });
          }
          const publicQrPath = path.join(publicQrDir, "qr-match.png");
          await QRCode.toFile(qrPath, qr, { width: 400, margin: 2 });
          await QRCode.toFile(publicQrPath, qr, { width: 400, margin: 2 });
          console.log(`[${this.botName}] 📸 QR guardado exitosamente en ${qrPath} y ${publicQrPath}`);
        } catch (e: any) {
          console.warn(`[${this.botName}] Error guardando QR PNG:`, e.message);
        }
      }

      if (connection === 'close') {
        const error = lastDisconnect?.error as Boom;
        const statusCode = error?.output?.statusCode;
        const disconnectReason = error?.message || (error as any)?.data?.reason || 'unknown';
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut && statusCode !== 401 && statusCode !== 403;

        this.isReady = false;
        this.totalDisconnects++;
        this.stableConnectedSince = null;
        if (this.stableConnectionTimer) {
          clearTimeout(this.stableConnectionTimer);
          this.stableConnectionTimer = null;
        }
        this.stopEventBufferWatchdog();
        this.stopOfflineBatchPump();
        this.clearAllPendingMessageAckTimers();
        this.lastDisconnectCode = statusCode ?? 'undefined';
        this.lastDisconnectReason = String(disconnectReason).slice(0, 200);
        this.updateStatusInDb().catch(err => console.error(`[${this.botName}-DB] Error updating status on close:`, err));

        if (!shouldReconnect) {
          this.isLoggedOut = true;
          console.error(`[${this.botName}] 🛡️ [ESCUDO ANTI-BAN] Sesión cerrada o desvinculada por WhatsApp (error ${statusCode}: ${this.lastDisconnectReason}). Deteniendo reconexión automática por seguridad.`);
          return;
        }

        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }

        this.reconnectAttempts++;
        const BACKOFF_SCHEDULE_MS = [5000, 12000, 25000, 45000, 90000];
        const baseBackoff = BACKOFF_SCHEDULE_MS[Math.min(Math.max(0, this.reconnectAttempts - 1), BACKOFF_SCHEDULE_MS.length - 1)];
        const isConflict = statusCode === 440;
        const jitter = Math.floor(Math.random() * 3000);
        const delayMs = (isConflict ? Math.max(25000, baseBackoff) : baseBackoff) + jitter;

        console.warn(`[${this.botName}] 🛡️ [ANTI-BAN] Conexión Baileys pausada (código: ${statusCode}, motivo: ${this.lastDisconnectReason}, cortes=${this.totalDisconnects}) [Intento #${this.reconnectAttempts}]. Reconectando de forma segura en ${Math.round(delayMs / 1000)}s...`);

        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.initialize();
        }, delayMs);
      } else if (connection === 'open') {
        console.log(`\n🚀 ${this.botName} 🔌💘 — BOT ACTIVADO CORRECTAMENTE CON BAILEYS`);
        this.isReady = true;
        this.isLoggedOut = false;
        this.stableConnectedSince = Date.now();
        this.lastDisconnectCode = null;
        this.lastDisconnectReason = null;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.stableConnectionTimer) {
          clearTimeout(this.stableConnectionTimer);
        }
        // Resetear backoff únicamente tras 60 segundos de conexión estable real
        this.stableConnectionTimer = setTimeout(() => {
          this.stableConnectionTimer = null;
          if (this.isReady) {
            this.reconnectAttempts = 0;
          }
        }, 60000);
        // 🛡️ Doctrina v34.32: Anunciar presencia 'available' y activar Watchdog anti-bloqueo del event buffer de Baileys
        this.ensureOnlinePresence(true).catch(() => {});
        this.startEventBufferWatchdog();
        setTimeout(() => { try { this.flushStuckEventBufferIfNeeded(true); } catch (_) {} }, 2500);
        setTimeout(() => { try { this.flushStuckEventBufferIfNeeded(true); } catch (_) {} }, 6000);
        this.updateStatusInDb().catch(err => console.error(`[${this.botName}-DB] Error updating status on open:`, err));
        this.discoverAndSyncNewsletters().catch(err => console.warn(`[${this.botName}] Info newsletters:`, err?.message));
        // 👥 Auto-aprobación inmediata de solicitudes pendientes de ingreso a grupos oficiales
        this.approvePendingGroupRequests().catch(err => console.warn(`[${this.botName}] Info aprobación grupos:`, err?.message));
        // 🎯 Activar cola de bienvenida (lotes de 10) y alertas de MATCH 24/7 en Grupo 1
        hydrateGroup1WelcomeQueueFromDb().catch(() => {});
        registerGroup1MatchAlertSender(async (groupId, buildPayload) => {
          const targetG1 = groupId;
          if (resolveOfficialVecyGroupKey(targetG1) !== "grupo1") return null;
          if (process.env.NODE_ENV !== "test" && isQuietNightHourForGroup1Alerts()) {
            console.log("[Grupo 1] 🌙 Alerta MATCH retenida por silencio nocturno; saldrá automáticamente a las 11:30 a. m.");
            return null;
          }
          let participants: any[] | undefined;
          try {
            const meta = await this.getCachedGroupMetadata(targetG1);
            if (Array.isArray(meta?.participants)) {
              participants = meta.participants.map((p: any) => {
                const idOrLid = p?.id || p?.lid;
                let mappedPhone = !p?.phoneNumber && idOrLid ? this.resolvePhoneForLid(idOrLid) : null;
                if (!mappedPhone && !p?.phoneNumber && idOrLid) {
                  const adv = lookupAdvisorSync(String(idOrLid));
                  const advDigits = adv?.phone ? String(adv.phone).replace(/\D/g, '') : '';
                  if (advDigits.length >= 10 && advDigits.length <= 15 && !isLidIdentifier(advDigits)) {
                    mappedPhone = advDigits;
                  }
                }
                const mappedLid = !p?.lid && (p?.phoneNumber || p?.id) ? this.resolveLidForPhone(p?.phoneNumber || p?.id) : null;
                return {
                  ...p,
                  ...(mappedPhone ? { phoneNumber: `${mappedPhone}@s.whatsapp.net` } : {}),
                  ...(mappedLid ? { lid: mappedLid } : {}),
                };
              });
            }
          } catch (_) {}
          const payload = buildPayload(participants);
          if (!payload) return null;
          const dbQuoted = await this.resolveGroup1MemberQuotedMsgFromDb(targetG1, payload, participants).catch(() => undefined);
          const quotedMsg = resolveQuotedForGroup1MatchAlert(
            dbQuoted ? { ...payload, memberQuotedMsg: dbQuoted } : payload,
            () => {
            const lookupCandidates: string[] = [];
            if (payload.publisherJid) lookupCandidates.push(payload.publisherJid);
            if (Array.isArray(participants) && payload.publisherJid) {
              const pubNorm = cleanJid(payload.publisherJid);
              const pubDigits = pubNorm.split('@')[0].split(':')[0].replace(/\D/g, '');
              for (const p of participants) {
                const cands = [p?.id, p?.lid, p?.phoneNumber].filter(Boolean) as string[];
                const matchesP = cands.some((c) => {
                  const cNorm = cleanJid(c);
                  const cDigits = cNorm.split('@')[0].split(':')[0].replace(/\D/g, '');
                  if (cNorm === pubNorm || (pubDigits && cDigits === pubDigits)) return true;
                  return (
                    pubDigits.length >= 10 &&
                    pubDigits.length <= 12 &&
                    cDigits.length >= 10 &&
                    cDigits.length <= 12 &&
                    pubDigits.slice(-10) === cDigits.slice(-10)
                  );
                });
                if (matchesP) {
                  lookupCandidates.push(...cands);
                  break;
                }
              }
            }
            return this.findRecentGroup1OriginalMsg(lookupCandidates);
          });
          const sent = await this.queuedSend(targetG1, payload.text, {
            mentions: payload.mentions,
            allowGroupMessage: true,
            ...(quotedMsg ? { quoted: quotedMsg } : {}),
          });
          if (!sent?.key?.id) return null;
          void this.logToDb(
            targetG1,
            'janIA',
            `[GRUPO1-MATCH-ALERT${payload.isCounterpartAlert ? '-COUNTERPART' : ''}] ${payload.matchCodes.join(', ')}`,
          ).catch(err => console.warn('[Grupo 1] No se pudo registrar la alerta en el historial:', err));
          return sent.key.id;
        });
        if (process.env.NODE_ENV !== 'test' && !(globalThis as any).__vecyGroup1StartupSweepScheduled) {
          (globalThis as any).__vecyGroup1StartupSweepScheduled = true;
          setTimeout(() => {
            this.runPendingRetroactiveGroupModerations().catch(() => {});
          }, 15_000);
          setTimeout(() => {
            dispatchPendingGroup1MatchAlerts()
              .then((res) => console.log('[GROUP1-STARTUP-SWEEP] Rescate post-arranque:', res))
              .catch((err) => console.warn('[GROUP1-STARTUP-SWEEP] Error:', err?.message || err));
          }, 45_000);
        }
      }
    });

    // 🎉 BIENVENIDA AUTOMÁTICA POR LOTES DE 10 NUEVOS MIEMBROS EN GRUPO 1 (v34.64)
    this.sock.ev.on('group-participants.update' as any, async (update: any) => {
      try {
        if (update?.action !== 'add' || !update?.id || !Array.isArray(update?.participants)) return;
        const groupId = cleanJid(String(update.id));
        const isGroup1 = groupId === this.targetGroupId || resolveOfficialVecyGroupKey(groupId) === 'grupo1';
        if (!isGroup1) return;

        const batchResult = await enqueueGroup1NewParticipants(update.participants);
        if (batchResult.shouldSendWelcome && batchResult.batchJids.length > 0) {
          const stats = await getGroup1ActiveInventoryStats();
          const welcomePayload = buildGroup1BatchWelcomeMessage(batchResult.batchJids, stats);
          await this.queuedSend(groupId, welcomePayload.text, {
            mentions: welcomePayload.mentions,
            allowGroupMessage: true,
          });
          await this.logToDb(groupId, 'janIA', `[GRUPO1-BATCH-WELCOME] ${batchResult.batchJids.length} miembros`);
        }
      } catch (err: any) {
        console.warn(`[JANIA-WELCOME] Error procesando bienvenida por lotes en Grupo 1:`, err?.message);
      }
    });

    // 👥 AUTO-APROBACIÓN DE SOLICITUDES DE INGRESO A GRUPOS OFICIALES (v32.60)
    // JanIA aprueba inmediatamente a todo colega que solicite unirse a los grupos oficiales de VECY BIENES RAÍCES
    this.sock.ev.on('group.join-request' as any, async (update: any) => {
      try {
        const groupId = update?.id;
        const participant = update?.participant;
        if (!groupId || !participant) return;
        const isOfficial = groupId === this.targetGroupId || groupId === this.buzonGroupId || groupId === this.circuloGroupId ||
          groupId === VECY_OFFICIAL_GROUPS.grupo1.id || groupId === VECY_OFFICIAL_GROUPS.grupo2.id || groupId === VECY_OFFICIAL_GROUPS.grupo3.id;
        if (isOfficial && typeof (this.sock as any).groupRequestParticipantsUpdate === 'function') {
          console.log(`[JANIA-JOIN] 👥 Solicitud de entrada detectada en ${groupId} para ${participant}. Aprobando...`);
          await (this.sock as any).groupRequestParticipantsUpdate(groupId, [participant], 'approve');
          console.log(`[JANIA-JOIN] ✅ Participante ${participant} aprobado automáticamente en grupo oficial.`);
        }
      } catch (err: any) {
        console.warn(`[JANIA-JOIN] Error aprobando solicitud de ingreso:`, err?.message);
      }
    });

    // 📰 CAPTURA 100 % PASIVA DE EDICIONES/STREAMING DE META AI (messages.update)
    this.sock.ev.on('messages.update', async (updates: any[]) => {
      try {
        if (!Array.isArray(updates) || updates.length === 0) return;
        const { isMetaAiSender, extractMetaAiMessageText, captureIncomingMetaAiDigest } = await import('./jania/metaAiDailyDigestService');
        for (const u of updates) {
          if (!u?.key || u.key.fromMe) continue;
          const updRemote = cleanJid(String(u.key.remoteJid || ''));
          const updPhone = updRemote.split('@')[0].split(':')[0].replace(/\D/g, '');
          if (!isMetaAiSender({ senderId: updRemote, rawPhone: updPhone, pushName: '' })) continue;
          const updMsg = u?.update?.message;
          if (!updMsg) continue;
          const metaText = extractMetaAiMessageText(updMsg);
          const metaRawMsg = unwrapMessage(updMsg);
          const metaImageBuffer = metaRawMsg?.imageMessage
            ? await downloadMediaSafely({ key: u.key, message: updMsg } as any, 'image').catch(() => null)
            : null;
          if (!metaText && !metaImageBuffer) continue;
          const capRes = await captureIncomingMetaAiDigest({
            text: metaText,
            imageBuffer: metaImageBuffer,
            messageId: u.key?.id || undefined,
          });
          if (capRes.captured) {
            console.log(`[JANIA-META-AI-UPDATE] 📰 Actualizado reporte diario Meta AI (texto=${capRes.hasText}, len=${metaText.length}, imagen=${capRes.hasImage}${capRes.imagePath ? `, archivo=${capRes.imagePath}` : ''}).`);
          }
        }
      } catch (metaUpdErr: any) {
        console.warn('[JANIA-META-AI-UPDATE] ⚠️ Error en captura pasiva de actualización Meta AI:', metaUpdErr?.message || metaUpdErr);
      }
    });

    this.sock.ev.on('messages.upsert', async (m: { messages: proto.IWebMessageInfo[], type: string }) => {
      // Permitir tanto mensajes en vivo ('notify') como mensajes encolados durante micro-reconexiones ('append')
      if (m.type !== 'notify' && m.type !== 'append') return;
      if (m.messages && m.messages.length > 0) {
        this.lastIncomingMessageAt = Date.now();
      }

      for (const msg of m.messages) {
        this.upsertTotalCount++;
        if (msg?.key?.id) {
          this.markMessageUpserted(msg.key.id);
        }

        // 🛡️ BLINDAJE DE PROTOCOLO Y RASTREO REAL DE STUBS CIPHERTEXT (v34.77):
        // Debe ejecutarse ANTES de comprobar `!msg.message`, ya que los stubs CIPHERTEXT llegan sin `msg.message`.
        if ((msg as any)?.messageStubType) {
          if (Number((msg as any).messageStubType) === Number(proto.WebMessageInfo.StubType.CIPHERTEXT)) {
            this.ciphertextStubCount++;
            this.lastCiphertextStubAt = Date.now();
            const stubChat = cleanJid(msg.key?.remoteJid || 'desconocido');
            const stubParams = Array.isArray((msg as any).messageStubParameters)
              ? (msg as any).messageStubParameters.slice(0, 2).join(', ').slice(0, 120)
              : '';
            const safeStubChat = stubChat.endsWith('@g.us') ? stubChat : `***${stubChat.slice(-14)}`;
            this.recentCiphertextEvents.push({
              at: new Date().toISOString(),
              chatId: safeStubChat,
              isGroup: stubChat.endsWith('@g.us'),
              stubParams,
            });
            if (this.recentCiphertextEvents.length > 15) {
              this.recentCiphertextEvents.splice(0, this.recentCiphertextEvents.length - 15);
            }
            this.recordUpsertTrace(stubChat, 'CIPHERTEXT', stubParams || 'sin detalle');
            const stubParticipant = cleanJid(msg.key?.participant || (msg as any)?.participant || '');
            const stubTarget = resolveCiphertextAssertTarget(stubChat, stubParticipant);
            if (
              stubTarget &&
              typeof (this.sock as any)?.assertSessions === 'function' &&
              shouldTriggerCiphertextSessionAssert(stubTarget, stubParams, this.ciphertextAssertCooldownMap)
            ) {
              this.ciphertextAssertSessionsCount++;
              (this.sock as any).assertSessions([stubTarget], true).catch(() => {});
            }
          } else {
            this.skippedProtocolOrReactionCount++;
          }
          continue;
        }

        if (!msg.key || !msg.message) {
          this.skippedNoMessageOtherCount++;
          this.recordUpsertTrace(msg?.key?.remoteJid || 'n/a', 'SKIP_NO_MESSAGE', 'sin msg.message');
          continue;
        }
        if (msg.key.id && msg.message) {
          this.saveMessageToStore(msg.key.id, msg.message);
        }

        const fromMe = msg.key.fromMe;
        const rawChatId = msg.key.remoteJid;
        if (!rawChatId) continue;

        const chatId = cleanJid(rawChatId);
        const isGroup = chatId.endsWith('@g.us');

        const rawSenderId = isGroup ? (msg.key.participant || msg.participant || (this.sock?.user?.id ? cleanJid(this.sock.user.id) : '')) : rawChatId;
        if (!rawSenderId || (isGroup && rawSenderId.endsWith('@g.us'))) continue;
        const senderId = cleanJid(rawSenderId);

        // 🔗 Cosecha automática bidireccional de pares Teléfono <-> LID (Doctrina v33.95)
        try {
          const keyAny = msg.key as any;
          const pnCandidate = keyAny?.senderPn || keyAny?.participantPn || (senderId.endsWith('@s.whatsapp.net') ? senderId : null);
          const lidCandidate = keyAny?.senderLid || keyAny?.participantLid || (senderId.endsWith('@lid') ? senderId : null);
          if (pnCandidate && lidCandidate) {
            this.registerPhoneLidMapping(pnCandidate, lidCandidate);
          }
        } catch (_) { }


        // Omitir si proviene de status broadcast o canales de WhatsApp (@newsletter)
        if (
          chatId.includes('status@broadcast') ||
          senderId.includes('status@broadcast') ||
          chatId.endsWith('@newsletter') ||
          senderId.endsWith('@newsletter') ||
          rawChatId.includes('@newsletter')
        ) {
          this.skippedOwnOrStatusCount++;
          continue;
        }

        // 🛡️ ESCUDO DE SILENCIO INMEDIATO / OPERADORES / BUCLE ANTI-BOT (Doctrina Eduardo A. Rivera v33.86)
        // Cortar de raíz cualquier interacción con Virgin Mobile (+57 319 251 0001 / LID 148150702633067) para erradicar bucles infinitos de bot contra bot
        if (
          chatId.includes('3192510001') ||
          senderId.includes('3192510001') ||
          rawChatId.includes('3192510001') ||
          rawSenderId.includes('3192510001') ||
          chatId.includes('148150702633067') ||
          senderId.includes('148150702633067') ||
          rawChatId.includes('148150702633067') ||
          rawSenderId.includes('148150702633067')
        ) {
          this.dmMessageBuffers.delete(chatId);
          this.dmMessageBuffers.delete(senderId);
          continue;
        }

        // 🛡️ FILTRO INTELIGENTE DE MENSAJES HISTÓRICOS:
        // Para grupos masivos: permitir hasta 900 segundos (15 minutos) para evitar descarte por ráfagas o reinicios.
        // Para DMs privados (!isGroup): PERMITIR hasta 1800 segundos (30 minutos) atrás para que JanIA
        // NUNCA ignore a un usuario que escribió mientras el socket se reconectaba o el servidor se actualizaba.
        const timestamp = msg.messageTimestamp;
        if (timestamp) {
          const msgAgeSeconds = Math.floor(Date.now() / 1000) - Number(timestamp);
          const maxAgeAllowed = isGroup ? 900 : 1800; // 15 min en grupos, 30 min en DMs privados
          if (msgAgeSeconds > maxAgeAllowed) {
            this.skippedAgeCount++;
            this.recordUpsertTrace(chatId, 'SKIP_AGE', `${msgAgeSeconds}s > ${maxAgeAllowed}s`);
            continue;
          }
        }

        try {
          // --- FLUJO 1: MENSAJES DE GRUPO ---
          if (isGroup) {
            // 🛡️ BLINDAJE DE MENSAJES PROPIOS PROGRAMADOS:
            // Omitir únicamente mensajes emitidos programáticamente por JanIA en esta sesión (tips automáticos, difusiones, etc.)
            const msgId = msg.key?.id || '';
            if (this.botSentMessageIds.has(msgId)) {
              this.skippedOwnOrStatusCount++;
              continue;
            }

            // 🚫 BLINDAJE DE LISTA NEGRA: Grupos de seguridad, policía, cuadrantes y comunitarios no inmobiliarios
            const meta = await this.getCachedGroupMetadata(chatId);
            const groupSubject = meta?.subject || "";
            if (isBlacklistedGroup(groupSubject, chatId)) {
              continue;
            }

            const rawMsg = unwrapMessage(msg.message);

            // 🛡️ BLINDAJE DE PROTOCOLO Y CRIPTOGRAFÍA WHATSAPP:
            // Ignorar paquetes de protocolo puro sin contenido (revocaciones sin editar, notificaciones de clave)
            // NOTA DOCTRINAL (v31.97): NUNCA filtrar senderKeyDistributionMessage aquí, pues en WhatsApp grupal
            // viaja habitualmente dentro del mismo mensaje junto al texto o imágenes del usuario.
            if (
              (rawMsg?.protocolMessage && !rawMsg.protocolMessage.editedMessage) ||
              (rawMsg as any)?.e2eNotificationMessage ||
              (rawMsg as any)?.keyTransparency
            ) {
              this.skippedProtocolOrReactionCount++;
              this.recordUpsertTrace(chatId, 'SKIP_PROTOCOL', Object.keys(rawMsg || {}).slice(0, 4).join(','));
              continue;
            }

            // Ignorar stickers
            if (rawMsg?.stickerMessage) {
              this.skippedProtocolOrReactionCount++;
              continue;
            }

            // 🚫 IGNORAR REACCIONES DE EMOJIS EN GRUPOS (v32.51):
            // Las reacciones a mensajes ajenos (reactionMessage) NUNCA son publicaciones inmobiliarias
            // ni demandas. Ignorarlas de raíz erradica la saturación del buffer y consumo espurio de cuota LLM.
            if (rawMsg?.reactionMessage) {
              this.skippedProtocolOrReactionCount++;
              continue;
            }

            // 🛡️ DOCTRINA EDUARDO A. RIVERA (v33.96) — PROHIBICIÓN ABSOLUTA DE AUTO-RESPUESTA Y CONTROL HUMANO EN GRUPOS:
            // 1. JanIA JAMÁS debe responderse a sí misma (ni por fromMe, ni por su teléfono 573192919978, ni por su LID 167108705018103).
            // 2. Si Eduardo o Jani escriben manualmente desde el WhatsApp Web / celular de JanIA en cualquier grupo (!botSentMessageIds.has(msgId)),
            //    JanIA registra la toma de control humana, guarda silencio absoluto y cede el control.
            if (this.isFromOwnBotAccount(msg, senderId)) {
              this.skippedOwnOrStatusCount++;
              if (msgId && !this.botSentMessageIds.has(msgId)) {
                this.registerManualGroupTakeover(chatId, msgId);
                console.log(`[JANIA-HUMAN-TAKEOVER] 🛡️ Intervención manual detectada desde la cuenta de JanIA (${senderId}) en el grupo ${chatId} (msgId=${msgId}). JanIA guarda silencio absoluto.`);
                const manualText =
                  rawMsg?.conversation ||
                  rawMsg?.extendedTextMessage?.text ||
                  rawMsg?.imageMessage?.caption ||
                  rawMsg?.documentMessage?.caption ||
                  rawMsg?.videoMessage?.caption ||
                  '';
                if (manualText.trim()) {
                  void import('./whatsappInboxService')
                    .then(({ recordInboundWhatsAppInboxMessage }) =>
                      recordInboundWhatsAppInboxMessage({
                        chatJid: chatId,
                        chatTitle: groupSubject || undefined,
                        waMessageId: msgId || null,
                        senderJid: senderId,
                        senderName: msg.pushName || 'Administrador WhatsApp',
                        direction: 'outbound_admin',
                        messageType: 'text',
                        body: manualText.trim(),
                      }),
                    )
                    .catch(() => {});
                }
              }
              continue;
            }

            let body = '';
            let isAudioPTT = false;
            let imageBufferImmediate: string | undefined = undefined;
            let pdfBufferImmediate: string | undefined = undefined;
            let pdfMimeTypeImmediate: string | undefined = undefined;
            if (rawMsg?.conversation) body = rawMsg.conversation;
            else if (rawMsg?.extendedTextMessage) {
              // Mensajes normales Y mensajes reenviados (contextInfo.isForwarded)
              body = rawMsg.extendedTextMessage.text || '';
              // Enriquecer con preview de enlace si WhatsApp ya resolvió el título/descripción
              const linkTitle = (rawMsg.extendedTextMessage as any).title || '';
              const linkDesc = (rawMsg.extendedTextMessage as any).description || '';
              if (linkTitle || linkDesc) {
                const previewText = [linkTitle, linkDesc].filter(Boolean).join(' ');
                if (previewText && !body.includes(previewText)) {
                  body = `${body}\n${previewText}`.trim();
                }
              }
            }
            else if (rawMsg?.imageMessage) {
              body = rawMsg.imageMessage.caption || '';
              try {
                const downloadedImg = await downloadMediaSafely(msg as any, 'image');
                if (downloadedImg && downloadedImg.length > 0) {
                  imageBufferImmediate = downloadedImg.toString('base64');
                  console.log(`[JANIA-MATCH] 📷 Imagen flyer descargada inmediatamente (${(downloadedImg.length / 1024).toFixed(1)} KB) de ${senderId}`);
                }
              } catch (imgErr: any) {
                console.warn('[JANIA-MATCH] Error descargando imagen flyer inmediatamente:', imgErr?.message || imgErr);
              }
            }
            else if (rawMsg?.documentMessage) {
              body = rawMsg.documentMessage.caption || rawMsg.documentMessage.fileName || rawMsg.documentMessage.title || '';
              try {
                const docMime = (rawMsg.documentMessage.mimetype || 'application/pdf').toLowerCase();
                const downloadedDoc = await downloadMediaSafely(msg as any, 'document');
                if (downloadedDoc && downloadedDoc.length > 0) {
                  if (docMime.startsWith('image/')) {
                    imageBufferImmediate = downloadedDoc.toString('base64');
                    console.log(`[JANIA-MATCH] 📷 Flyer HD enviado como documento (${docMime}, ${(downloadedDoc.length / 1024).toFixed(1)} KB) de ${senderId}`);
                  } else {
                    pdfBufferImmediate = downloadedDoc.toString('base64');
                    pdfMimeTypeImmediate = rawMsg.documentMessage.mimetype || 'application/pdf';
                  }
                }
              } catch (docErr: any) { }
            }
            else if (rawMsg?.videoMessage) body = rawMsg.videoMessage.caption || '';
            else if (rawMsg?.audioMessage) {
              isAudioPTT = true;
              // Transcribir el audio real usando Gemini vía Baileys downloadMediaSafely
              try {
                console.log(`[JANIA-MATCH] Transcribiendo audio PTT de ${senderId} en grupo ${chatId}...`);
                const audioBuffer = await downloadMediaSafely(msg as any, 'audio');

                if (audioBuffer && audioBuffer.length > 0) {
                  const mimeType = rawMsg.audioMessage.mimetype || 'audio/ogg; codecs=opus';
                  const transcription = await transcribeAudioBuffer(audioBuffer, mimeType);
                  if (transcription && transcription.trim() !== '') {
                    body = transcription.trim();
                    console.log('[JANIA-MATCH] Transcripción de audio grupal exitosa.');
                  } else {
                    body = '[audio-vacío]';
                  }
                } else {
                  body = '[audio-sin-buffer]';
                }
              } catch (audioErr: any) {
                console.error('[JANIA-MATCH] Error al transcribir audio PTT:', audioErr.message || audioErr);
                body = '[audio-error]';
              }
            }
            // Tipos especiales: links preview, botones, catálogo, productos de WhatsApp
            else if ((msg.message as any).templateMessage) {
              const tmpl = (msg.message as any).templateMessage;
              body = tmpl.hydratedTemplate?.hydratedContentText || tmpl.hydratedFourRowTemplate?.hydratedContentText || '';
            }
            else if ((msg.message as any).buttonsMessage) {
              body = (msg.message as any).buttonsMessage.contentText || '';
            }
            else if ((msg.message as any).listMessage) {
              body = (msg.message as any).listMessage.description || (msg.message as any).listMessage.title || '';
            }
            else if ((msg.message as any).productMessage) {
              const prod = (msg.message as any).productMessage?.product;
              body = [prod?.title, prod?.description, prod?.priceAmount1000 ? `$${Math.round(prod.priceAmount1000 / 1000).toLocaleString('es-CO')}` : ''].filter(Boolean).join(' - ');
            }
            else if (rawMsg?.reactionMessage) {
              body = rawMsg.reactionMessage.text || '';
            }
            // Detectar si el mensaje cita una nota de voz previa (contextInfo.quotedMessage.audioMessage)
            const quotedAudioMsg = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.audioMessage;
            if (quotedAudioMsg) {
              isAudioPTT = true;
              try {
                const contextInfo = msg.message?.extendedTextMessage?.contextInfo;
                const quotedParticipant = contextInfo?.participant || chatId;
                const quotedPhone = quotedParticipant.split('@')[0];
                console.log(`[JANIA-MATCH] Transcribiendo audio CITADO de +${quotedPhone} en grupo ${chatId}...`);

                let audioBuffer: Buffer | null = null;
                try {
                  const stream = await downloadContentFromMessage(quotedAudioMsg, 'audio');
                  let chunks: Buffer[] = [];
                  for await (const chunk of stream) chunks.push(chunk);
                  audioBuffer = Buffer.concat(chunks);
                } catch (e) {
                  const fakeMsg: proto.IWebMessageInfo = {
                    key: {
                      remoteJid: chatId,
                      id: contextInfo?.stanzaId || 'quoted-audio',
                      fromMe: false,
                      participant: quotedParticipant
                    },
                    message: {
                      audioMessage: quotedAudioMsg
                    }
                  };
                  audioBuffer = await downloadMediaMessage(fakeMsg as any, 'buffer', {}) as Buffer;
                }

                if (audioBuffer && audioBuffer.length > 0) {
                  const mimeType = quotedAudioMsg.mimetype || 'audio/ogg; codecs=opus';
                  const transcription = await transcribeAudioBuffer(audioBuffer, mimeType);
                  if (transcription && transcription.trim() !== '') {
                    console.log('[JANIA-MATCH] Transcripción de audio citado exitosa.');
                    const quotedNote = `[Consulta en audio citada de +${quotedPhone}]: "${transcription.trim()}"`;
                    body = body ? `${body}\n\n${quotedNote}` : quotedNote;
                  }
                }
              } catch (quotedAudioErr: any) {
                console.error('[JANIA-MATCH] Error al transcribir audio citado:', quotedAudioErr?.message || quotedAudioErr);
              }
            } else if (!body && msg.message.extendedTextMessage?.contextInfo?.quotedMessage) {
              const qm = msg.message.extendedTextMessage.contextInfo.quotedMessage;
              body = qm.conversation || qm.extendedTextMessage?.text || qm.imageMessage?.caption || '';
            }

            const botJid = this.sock?.user?.id ? cleanJid(this.sock.user.id) : '';
            const botPhone = botJid ? botJid.split('@')[0] : '573192919978';
            const textLower = body.toLowerCase();
            const hasDirectMention = this.isBotDirectlyMentioned(msg, body);

            // El nombre se conserva en la ficha. Solo el ID oficial autoriza interacción.
            const groupName = groupSubject || await this.resolveGroupName(chatId);
            const resolvedOfficialKey =
              resolveOfficialVecyGroupKey(chatId) ||
              (chatId === this.targetGroupId ? "grupo1" : chatId === this.buzonGroupId ? "grupo2" : chatId === this.circuloGroupId ? "grupo3" : null);
            if (resolvedOfficialKey === "grupo1") this.targetGroupId = chatId;
            if (resolvedOfficialKey === "grupo2") this.buzonGroupId = chatId;
            if (resolvedOfficialKey === "grupo3") this.circuloGroupId = chatId;

            const isMainGroup = resolvedOfficialKey === "grupo1";   // 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴
            const isBuzonGroup = resolvedOfficialKey === "grupo2";  // 𝗩𝗘𝗖𝗬 𝗧𝗜𝗣𝗦💡/𝗡𝗢𝗧𝗜𝗖𝗜𝗔𝗦📰/𝗖𝗢𝗡𝗦𝗨𝗟𝗧𝗔𝗦 𝗜𝗡𝗠𝗢𝗕𝗜𝗟𝗜𝗔𝗥𝗜𝗔𝗦⁉️🏠
            const isCirculoGroup = resolvedOfficialKey === "grupo3";// 𝗣𝗥𝗢𝗬𝗘𝗖𝗧𝗢: 🌐 "𝗩𝗘𝗖𝗬𝗕𝗜𝗘𝗡𝗘𝗦𝗥𝗔𝗜𝗖𝗘𝗦"🚀
            const isOfficialGroup = isMainGroup || isBuzonGroup || isCirculoGroup;

            // Si no es grupo oficial VECY, omitir únicamente si es un chat explícito ajeno (familia, seguridad, etc.)
            if (!isOfficialGroup) {
              const gNameLower = groupName.toLowerCase();

              const NON_REAL_ESTATE_KEYWORDS = [
                "seguridad", "policía", "policia", "patrulla", "amigos", "curso",
                "talento tech", "familia", "convivencia",
                "negociación arrecifes", "venta alameda", "proceso cristo rey"
              ];

              // Si el nombre contiene palabras clave inmobiliarias (inmobiliari, inmueble, propiedad, asesores, bienes raíces, vivencias),
              // NO es un grupo ajeno aunque contenga palabras como "anécdotas" (ej: "anécdotas y vivencias inmobiliarias").
              const isRealEstateException = gNameLower.includes("inmobiliari") ||
                gNameLower.includes("inmuebl") ||
                gNameLower.includes("propiedad") ||
                gNameLower.includes("finca") ||
                gNameLower.includes("asesor") ||
                gNameLower.includes("vivencias") ||
                gNameLower.includes("bienes ra");

              const isNonRealEstateGroup = !isRealEstateException && NON_REAL_ESTATE_KEYWORDS.some(kw => gNameLower.includes(kw));

              // Si es un grupo ajeno y NO hay mención directa a JanIA, omitir
              if (isNonRealEstateGroup && !hasDirectMention) {
                // Omitir chats ajenos (familia, seguridad, etc.)
                return;
              }
            }

            // Grupos externos: JanIA capta todo sin discriminar por longitud.
            // Clasificación y reacción con la Matriz Doctrinal de 6 Emojis (v23.0):
            // Oferta: 👍 Venta | 👌 Arriendo | 🔀 Permuta
            // Demanda: 📝 Venta | ✏️ Arriendo | 🔄 Permuta


            // Si es una publicación comercial, procesar con el buffer extractor (Modo Silencioso)
            const hasRawMedia = !!rawMsg?.imageMessage || !!rawMsg?.documentMessage || !!rawMsg?.videoMessage || isAudioPTT;
            const isReactionMessage = !!rawMsg?.reactionMessage;

            // Resolver consultas privadas antes de guardar el texto, enviarlo a visión o iniciar una consulta.
            const quotedForPrivacy = unwrapMessage(
              (rawMsg?.extendedTextMessage?.contextInfo || rawMsg?.imageMessage?.contextInfo || rawMsg?.documentMessage?.contextInfo)?.quotedMessage,
            );
            const quotedPrivateText = quotedForPrivacy?.conversation || quotedForPrivacy?.extendedTextMessage?.text
              || quotedForPrivacy?.imageMessage?.caption || quotedForPrivacy?.documentMessage?.caption
              || quotedForPrivacy?.documentMessage?.fileName || undefined;
            const consultationReply = !isReactionMessage && getGroupConsultationRedirect({
              text: body,
              quotedText: quotedPrivateText,
              hasDocument: (isBuzonGroup || isCirculoGroup) && Boolean(rawMsg?.documentMessage || quotedForPrivacy?.documentMessage),
              hasImage: Boolean(rawMsg?.imageMessage || quotedForPrivacy?.imageMessage),
              identifiersOnly: !isOfficialGroup,
            });
            if (consultationReply) {
              const isConversationalGroup = isBuzonGroup || isCirculoGroup;
              const isGroupAdmin = isEduardoOrJani(senderId)
                || isSenderGroupAdmin(meta?.participants, senderId, this.resolvePhoneForLid(senderId));
              if (isOfficialGroup && (hasDirectMention || (isConversationalGroup && !isGroupAdmin))
                && !this.isGroupInManualTakeover(chatId)) {
                await this.queuedSend(chatId, consultationReply, { allowGroupMessage: true });
              }
              continue;
            }

            // 🛡️ DESCARTAR MENSAJES VACÍOS SIN TEXTO NI MULTIMEDIA:
            if (!body.trim() && !hasRawMedia) {
              this.skippedEmptyBodyCount++;
              this.recordUpsertTrace(chatId, 'SKIP_EMPTY_BODY', `keys=${Object.keys(rawMsg || {}).slice(0, 6).join(',')}`);
              continue;
            }

            // 📥 Bandeja JanIA Live (non-blocking, fail-safe): registrar mensaje de grupo en tiempo real
            let inboxReceipt: Promise<void> | undefined;
            {
              const inboxPhone = senderId.endsWith('@s.whatsapp.net')
                ? senderId.split('@')[0].split(':')[0]
                : this.resolvePhoneForLid(senderId);
              const inboxMsgType = isAudioPTT
                ? 'audio'
                : rawMsg?.imageMessage || imageBufferImmediate
                  ? 'image'
                  : rawMsg?.documentMessage || pdfBufferImmediate
                    ? 'document'
                    : rawMsg?.videoMessage
                      ? 'video'
                      : 'text';
              const quotedContextRaw =
                rawMsg?.extendedTextMessage?.contextInfo?.quotedMessage?.conversation ||
                rawMsg?.extendedTextMessage?.contextInfo?.quotedMessage?.extendedTextMessage?.text ||
                null;
              inboxReceipt = import('./whatsappInboxService')
                .then(({ recordInboundWhatsAppInboxMessage, getPublicationFormat }) =>
                  recordInboundWhatsAppInboxMessage({
                    chatJid: chatId,
                    chatTitle: groupName,
                    participantsCount: Array.isArray(meta?.participants) ? meta.participants.length : 0,
                    waMessageId: msgId || null,
                    senderJid: senderId,
                    senderName: msg.pushName || null,
                    senderPhone: inboxPhone || null,
                    direction: 'inbound',
                    messageType: inboxMsgType,
                    body: body.trim() || `[${inboxMsgType}]`,
                    hasMedia: hasRawMedia,
                    quotedText: quotedContextRaw,
                    metadata: isMainGroup || !isOfficialGroup ? {
                      publicationFormat: getPublicationFormat(
                        inboxMsgType, body, rawMsg?.documentMessage?.mimetype, rawMsg?.documentMessage?.fileName,
                      ),
                    } : undefined,
                  }),
                )
                .catch(() => {});
            }

            const isPossibleListing =
              body.length > 70 ||
              body.split('\n').length >= 2 ||
              hasRawMedia ||
              textLower.includes("http") ||
              textLower.includes("www") ||
              textLower.includes("ofrezco") ||
              textLower.includes("busco") ||
              textLower.includes("vendo") ||
              textLower.includes("venta") ||
              textLower.includes("arriendo") ||
              textLower.includes("ariendo") ||
              textLower.includes("compro") ||
              textLower.includes("necesito") ||
              textLower.includes("renta") ||
              textLower.includes("alquilo") ||
              textLower.includes("permuto") ||
              textLower.includes("permuta") ||
              textLower.includes("requiero") ||
              textLower.includes("requerimiento") ||
              textLower.includes("solicitud") ||
              textLower.includes("solicito") ||
              textLower.includes("compra") ||
              textLower.includes("honorarios") ||
              textLower.includes("casa") ||
              textLower.includes("apto") ||
              textLower.includes("apartamento") ||
              textLower.includes("bodega") ||
              textLower.includes("oficina") ||
              textLower.includes("edificio") ||
              textLower.includes("lote") ||
              textLower.includes("local") ||
              textLower.includes("finca") ||
              textLower.includes("terreno") ||
              textLower.includes("predio") ||
              textLower.includes("campestre") ||
              textLower.includes("fanegada") ||
              textLower.includes("fanegadas") ||
              textLower.includes("hectarea") ||
              textLower.includes("hectárea") ||
              textLower.includes("hect") ||
              textLower.includes("parque") ||
              textLower.includes("inversion") ||
              textLower.includes("inversión") ||
              textLower.includes("penthouse") ||
              textLower.includes("apartaestudio") ||
              textLower.includes("consultorio") ||
              textLower.includes("cabaña") ||
              textLower.includes("cabana") ||
              textLower.includes("villa") ||
              textLower.includes("hostal") ||
              textLower.includes("hotel") ||
              textLower.includes("quinta") ||
              textLower.includes("duplex") ||
              textLower.includes("dúplex") ||
              textLower.includes("parqueadero") ||
              textLower.includes("alcoba") ||
              textLower.includes("habitacion") ||
              textLower.includes("habitación") ||
              textLower.includes("metro") ||
              textLower.includes("mts") ||
              textLower.includes("mts2") ||
              textLower.includes("m2") ||
              textLower.includes("precio") ||
              textLower.includes("presupuesto") ||
              textLower.includes("millones") ||
              textLower.includes("millon") ||
              textLower.includes("canon") ||
              textLower.includes("comisión") ||
              textLower.includes("comision") ||
              textLower.includes("valor");


            // Detectar consultas comunes sobre cómo publicar, cómo funciona el bot/grupo, guardado, mecánica, datos faltantes, etc.
            const isHelpOrSystemQuery =
              !isPossibleListing && (
                textLower.includes("cómo subo") || textLower.includes("como subo") ||
                textLower.includes("cómo publico") || textLower.includes("como publico") ||
                textLower.includes("cómo se publica") || textLower.includes("como se publica") ||
                textLower.includes("cómo registrar") || textLower.includes("como registrar") ||
                textLower.includes("cómo funciona") || textLower.includes("como funciona") ||
                textLower.includes("de qué consiste") || textLower.includes("de que consiste") ||
                textLower.includes("en qué consiste") || textLower.includes("en que consiste") ||
                textLower.includes("cómo hago para") || textLower.includes("como hago para") ||
                textLower.includes("cómo buscar") || textLower.includes("como buscar") ||
                textLower.includes("cómo encontrar") || textLower.includes("como encontrar") ||
                textLower.includes("mecánica del grupo") || textLower.includes("mecanica del grupo") ||
                textLower.includes("quedó guardado") || textLower.includes("quedo guardado") ||
                textLower.includes("se guardó") || textLower.includes("se guardo") ||
                textLower.includes("fue guardado") ||
                textLower.includes("faltó algún dato") || textLower.includes("falto algun dato") ||
                textLower.includes("faltó un dato") || textLower.includes("falto un dato") ||
                textLower.includes("datos faltantes") ||
                textLower.includes("subió correctamente") || textLower.includes("subio correctamente") ||
                textLower.includes("fue subido") ||
                textLower.includes("mejor forma de publicar") ||
                textLower.includes("cómo es mejor") || textLower.includes("como es mejor") ||
                textLower.includes("para obtener resultados") ||
                (textLower.includes("ayuda") && textLower.includes("inmueble")) ||
                (textLower.includes("explicar") && textLower.includes("grupo")) ||
                (textLower.includes("cómo") && textLower.includes("grupo"))
              );

            // En Soporte Legal y Círculo Cero: responder a cualquier texto que no sea cortesía muy corta
            // Los audios PTT nunca se consideran cortesía corta (aunque fallen la transcripción)
            const textClean = body.toLowerCase().trim();
            const isAudioFailed = body === '[audio-vacío]' || body === '[audio-sin-buffer]' || body === '[audio-error]';

            // Detección de continuación de hilo o respuesta afirmativa en grupos conversacionales (Grupo 2 y 3)
            const isAffirmativeFollowUp = /^(?:s[ií]|claro|dale|de\s*una|por\s*favor|adelante|me\s*gustar[ií]a|cu[eé]ntame|s[ií]\s*👍|si\s*👍|s[ií]\s*por\s*favor|claro\s*que\s*s[ií]|de\s*acuerdo)(?:[\s!.,]|$)/i.test(textClean);

            const contextInfo = (rawMsg as any)?.extendedTextMessage?.contextInfo
              || (rawMsg as any)?.imageMessage?.contextInfo
              || (rawMsg as any)?.videoMessage?.contextInfo
              || (rawMsg as any)?.documentMessage?.contextInfo
              || (msg.message as any)?.extendedTextMessage?.contextInfo
              || (msg.message as any)?.imageMessage?.contextInfo
              || (msg.message as any)?.videoMessage?.contextInfo
              || (msg.message as any)?.documentMessage?.contextInfo
              || (rawMsg as any)?.contextInfo
              || (msg.message as any)?.contextInfo;
            const mentionedJidList: string[] = Array.isArray(contextInfo?.mentionedJid) ? contextInfo.mentionedJid : [];
            const isBotInMentionedJids = mentionedJidList.some((jid: string) => {
              const clean = cleanJid(jid);
              const rawNum = clean.split('@')[0].split(':')[0];
              return (botJid && clean === botJid) ||
                (botPhone && rawNum === botPhone) ||
                rawNum === '573192919978' ||
                rawNum === '3192919978' ||
                jid.includes('167108705018103');
            });
            const quotedParticipant = contextInfo?.participant ? cleanJid(contextInfo.participant) : '';
            const isQuotingBot = !!contextInfo?.quotedMessage && (
              (botJid && quotedParticipant === botJid) ||
              quotedParticipant.startsWith(botPhone) ||
              quotedParticipant.startsWith('573192919978') ||
              quotedParticipant.includes('167108705018103')
            );

            // En grupos conversacionales (Soporte Legal y Proyecto Vecy / Círculo Cero),
            // si el usuario responde afirmativamente o cita a JanIA, NUNCA es cortesía corta sino continuación activa:
            const isConversationalContinuation = (isBuzonGroup || isCirculoGroup) && (isAffirmativeFollowUp || isQuotingBot);

            const hasImageOrDocMedia = !!rawMsg?.imageMessage || !!rawMsg?.documentMessage || !!imageBufferImmediate || !!pdfBufferImmediate;
            const isShortCourtesy =
              !isAudioPTT && !isConversationalContinuation && !hasImageOrDocMedia && (
                textClean.length < 6 ||
                ["ok", "listo", "vale", "gracias", "hola", "hola!", "jaja", "jajaja", "👍", "✅", "👏", "😊", "🙏"].includes(textClean)
              );

            // 👂 Atención silenciosa en grupos: registrar el hilo conversacional reciente sin interrumpir (Doctrina Eduardo A. Rivera v33.96)
            if (body && body.trim() && !isReactionMessage && !this.isFromOwnBotAccount(msg, senderId)) {
              this.recordPassiveGroupContext(chatId, msg.pushName || senderId.split('@')[0], body);
            }

            const participantJidForMention = cleanJid(msg.key.participant || senderId);
            const resolvedGroupSenderPhone = senderId.endsWith('@lid')
              ? this.resolvePhoneForLid(senderId)
              : null;
            const isFounderSender =
              isEduardoOrJani(senderId) ||
              isEduardoOrJani(participantJidForMention) ||
              (resolvedGroupSenderPhone ? isEduardoOrJani(resolvedGroupSenderPhone) : false) ||
              isSenderGroupAdmin(meta?.participants, senderId, participantJidForMention, resolvedGroupSenderPhone);

            if (isOfficialGroup && isOfficialVecyNotice(body, isFounderSender)) continue;

            const isVideoMessage = !!rawMsg?.videoMessage;

            if (
              isOfficialGroup &&
              !isReactionMessage &&
              !isFounderSender &&
              !this.isFromOwnBotAccount(msg, senderId) &&
              detectGroupNotificationComplaint(body)
            ) {
              const muteTutorial = buildMuteGroupNotificationsTutorialMessage(
                participantJidForMention,
                msg.pushName || undefined,
              );
              await this.queuedSend(chatId, muteTutorial, {
                mentions: [participantJidForMention],
                quoted: msg,
                allowGroupMessage: true,
              });
              await this.logToDb(chatId, 'janIA', `[GROUP-MUTE-TUTORIAL] ${muteTutorial}`);
              continue;
            }

            if (isOfficialGroup && resolvedOfficialKey && !isReactionMessage && !isFounderSender && !this.isFromOwnBotAccount(msg, senderId)) {
              const recentTs = this.recentGroup1ListingBySender.get(senderId) || this.recentGroup1ListingBySender.get(participantJidForMention) || 0;
              const senderHadRecentListing = recentTs > 0 && (Date.now() - recentTs) < 5 * 60 * 1000;
              const modDecision = evaluateGroupModerationPolicy({
                groupKey: resolvedOfficialKey,
                text: body,
                hasVideo: isVideoMessage,
                hasImageOrDoc: hasImageOrDocMedia,
                isFounder: isFounderSender,
                senderHadRecentListing,
                participantJid: participantJidForMention,
                fallbackName: msg.pushName || undefined,
              });

              if (modDecision.action === 'DELETE_SILENT') {
                console.log(`[GROUP-MODERATION-SILENT-DELETE] 🔇 Eliminando silenciosamente en ${chatId}: ${modDecision.reason}`);
                await this.logToDb(chatId, 'janIA', `[GROUP-MODERATION-SILENT-DELETE] ${modDecision.reason}`);
                this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 800).catch(() => {});
                continue;
              }

              if (modDecision.shouldDelete && modDecision.warningMessage) {
                await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
                await this.queuedSend(chatId, modDecision.warningMessage, {
                  mentions: [participantJidForMention],
                  quoted: msg,
                  allowGroupMessage: true,
                });
                await this.logToDb(chatId, 'janIA', `[GROUP-MODERATION-${modDecision.action}] ${modDecision.warningMessage}`);
                this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200).catch(() => {});
                continue;
              }

              if (modDecision.action === 'GUIDE_VIDEO_KEEP' && modDecision.warningMessage) {
                await this.safeReact(chatId, msg.key, '🎬', 'VIDEO-GUIDE-REACT');
                await this.queuedSend(chatId, modDecision.warningMessage, {
                  mentions: [participantJidForMention],
                  quoted: msg,
                  allowGroupMessage: true,
                });
                await this.logToDb(chatId, 'janIA', `[GRUPO1-VIDEO-GUIDE] ${modDecision.warningMessage}`);
                continue;
              }

              if (
                (resolvedOfficialKey === 'grupo1' || resolvedOfficialKey === 'grupo2' || resolvedOfficialKey === 'grupo3') &&
                !isVideoMessage &&
                imageBufferImmediate &&
                !hasStrongRealEstateListingSignals(body)
              ) {
                try {
                  const { extractFlyerVisionSafely } = await import('./jania/vision');
                  const g1Vision = await extractFlyerVisionSafely(imageBufferImmediate);
                  const imgCtx = (rawMsg?.imageMessage as any)?.contextInfo;
                  const g1Forwarded = Boolean(imgCtx?.isForwarded || (imgCtx?.forwardingScore || 0) > 0);
                  const g1MediaMod = evaluateGroupMediaModerationDecision({
                    groupKey: resolvedOfficialKey,
                    captionText: body,
                    visionResult: g1Vision,
                    isForwardedMedia: g1Forwarded,
                    isFounder: isFounderSender,
                    participantJid: participantJidForMention,
                    fallbackName: msg.pushName || undefined,
                  });
                  if (g1MediaMod.shouldDelete && g1MediaMod.warningMessage) {
                    await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
                    await this.queuedSend(chatId, g1MediaMod.warningMessage, {
                      mentions: [participantJidForMention],
                      quoted: msg,
                      allowGroupMessage: true,
                    });
                    await this.logToDb(chatId, 'janIA', `[${resolvedOfficialKey.toUpperCase()}-MEDIA-MODERATION] ${g1MediaMod.warningMessage}`);
                    this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200).catch(() => {});
                    continue;
                  }
                } catch (_) { }
              }
            }

            const { checkStrictOffTopic } = await import('./jania/heuristics');
            const isStrictOffTopicInGroup = isOfficialGroup && checkStrictOffTopic(body).isOffTopic;

            const adminExplicitlyInvokedBot = isFounderSender
              ? shouldRespondToGroupAdminMessage({
                  text: body,
                  isQuotingBot,
                  isBotInMentionedJids,
                  mentionedJidCount: mentionedJidList.length,
                })
              : false;

            // En Soporte Legal (Buzón) y Círculo Cero, los mensajes son consultas e interacciones vivas, NO publicaciones estáticas.
            // En Grupo 1, el contenido estricto off-topic o mensajes largos no inmobiliarios sin mención pasan a moderación de Grupo 1.
            // En grupos externos no oficiales, CAPTURAMOS publicaciones comerciales e inmuebles (descartando cortesías cortas y reacciones).
            const isAdminPromoBroadcast = isFounderSender && !adminExplicitlyInvokedBot && /^@(?:all|todos)\b/i.test(body.trim());
            const isListingGroup = isMainGroup || (!isBuzonGroup && !isCirculoGroup);
            const isListingQuestion = isOfficialGroup && !hasRawMedia && isListingWorkflowQuestion(body);
            const isListing = !isListingQuestion && !hasDirectMention && !isStrictOffTopicInGroup && isListingGroup && !isReactionMessage && !isShortCourtesy && !isAdminPromoBroadcast && (isPossibleListing || !isOfficialGroup || (hasRawMedia && !rawMsg?.videoMessage));

            // Regla doctrinal v34.67: Si publica un admin/fundador en cualquier grupo, JanIA guarda silencio absoluto
            // salvo que la citen, la mencionen individualmente o le pidan explícitamente que actúe.
            const hasMeaningfulQuery = ((textClean.length >= 4 || isConversationalContinuation) && !isShortCourtesy && !isReactionMessage) || hasRawMedia;
            const isMainGroupNonListingOffTopic = isMainGroup && !isListingQuestion && !isListing && !isReactionMessage && !isVideoMessage && (isStrictOffTopicInGroup || (!isShortCourtesy && body.trim().length >= 12));
            const shouldRespond = isFounderSender
              ? adminExplicitlyInvokedBot
              : (isBuzonGroup || isCirculoGroup)
                ? hasMeaningfulQuery
                : isMainGroup
                  ? ((isListingQuestion ? this.isBotDirectlyMentioned(msg, body, true) : hasDirectMention) || isMainGroupNonListingOffTopic)
                  : false;

            if (isListing) {
              this.enteredGroupListingCount++;
              this.recordUpsertTrace(chatId, 'ENTERED_GROUP_LISTING', `len=${body.length},media=${hasRawMedia}`);
              if (isMainGroup && !isVideoMessage) {
                if (this.recentGroup1ListingBySender.size >= 200) {
                  const oldestKey = this.recentGroup1ListingBySender.keys().next().value;
                  if (oldestKey) this.recentGroup1ListingBySender.delete(oldestKey);
                }
                this.recentGroup1ListingBySender.set(senderId, Date.now());
                this.recentGroup1ListingBySender.set(participantJidForMention, Date.now());
                this.rememberGroup1OriginalMsg(
                  [senderId, participantJidForMention, msg?.key?.participant, (msg?.key as any)?.participantPn],
                  msg,
                );
              }
              await this.handleIncomingGroupMessage(
                msg, chatId, body, isFounderSender, imageBufferImmediate, pdfBufferImmediate, pdfMimeTypeImmediate,
                isMainGroup || !isOfficialGroup ? inboxReceipt : undefined,
              );
              continue;
            }

            if (isOfficialGroup && isShortCourtesy && !isBuzonGroup) {
              const courtesyEmoji = textClean.includes("gracias") ? "🤝" : "👍";
              try {
                await this.sock.sendMessage(chatId, {
                  react: { text: courtesyEmoji, key: msg.key }
                });
              } catch (e) { }
            }

            if (isOfficialGroup && shouldRespond) {
              await this.handleDirectGroupQuestion(msg, chatId, senderId, body, {
                imageBuffer: imageBufferImmediate,
                pdfBuffer: pdfBufferImmediate,
                pdfMimeType: pdfMimeTypeImmediate,
              });
            }
            continue;
          }

          // --- FLUJO 2: CHATS PRIVADOS (DMs) ---
          if (!isGroup) {
            this.enteredDmCount++;
            this.recordUpsertTrace(chatId, 'ENTERED_DM', `type=${Object.keys(unwrapMessage(msg.message) || {}).slice(0, 3).join(',')}`);
            let resolvedSenderId = senderId;
            if (senderId.endsWith('@lid')) {
              const keyPn = (msg.key as any)?.senderPn || (msg.key as any)?.participantPn;
              const mappedFromCache = this.resolvePhoneForLid(senderId);
              if (keyPn) {
                const cleanUser = String(keyPn).split(':')[0].split('@')[0].replace(/\D/g, '');
                if (cleanUser) {
                  resolvedSenderId = `${cleanUser}@s.whatsapp.net`;
                  this.registerPhoneLidMapping(cleanUser, senderId);
                  console.log(`[JANIA-MATCH] [DM] LID ${senderId} resuelto vía senderPn a PN ${resolvedSenderId}`);
                }
              } else if (mappedFromCache) {
                resolvedSenderId = `${mappedFromCache}@s.whatsapp.net`;
                console.log(`[JANIA-MATCH] [DM] LID ${senderId} resuelto vía caché a PN ${resolvedSenderId}`);
              } else if ((this.sock?.signalRepository as any)?.lidMapping?.getPNForLID) {
                try {
                  const mappedPn = await (this.sock.signalRepository as any).lidMapping.getPNForLID(senderId);
                  if (mappedPn) {
                    const cleanUser = mappedPn.split(':')[0].split('@')[0];
                    resolvedSenderId = `${cleanUser}@s.whatsapp.net`;
                    this.registerPhoneLidMapping(cleanUser, senderId);
                    console.log(`[JANIA-MATCH] [DM] LID ${senderId} resuelto a PN ${resolvedSenderId}`);
                  }
                } catch (err) {
                  console.warn(`[JANIA-MATCH] [DM] No se pudo resolver PN para LID ${senderId}:`, err);
                }
              }
            }

            const rawPhone = resolvedSenderId.split('@')[0];
            const ADMIN_PHONE = process.env.ADMIN_PHONE || "573192919978";
            const botJid = this.sock?.user?.id ? cleanJid(this.sock.user.id) : '';
            const botPhone = botJid ? botJid.split('@')[0] : '573192919978';
            const ADMIN_IDENTIFIERS = [
              "573192919978",
              "573166569719",
              "573188096811", // Línea Directiva Jani Alves (Esposa de Eduardo)
              "167108705018103", // LID Principal Eduardo Rivera / Socket JanIA (creds.me.lid)
              "182781141344345", // LID Directivo Activo Jani Alves
              "225954035179724", // LID Directivo Eduardo Rivera
              "218820279050385", // LID Directivo Alterno Jani Alves
              ADMIN_PHONE
            ];
            const isSelfChat = senderId === botJid || rawPhone === botPhone || rawPhone === "573192919978" || rawPhone === "167108705018103" || senderId.includes("167108705018103");
            const isAdmin = isSelfChat || ADMIN_IDENTIFIERS.some(id => rawPhone.includes(id) || rawPhone === id || senderId.includes(id));
            const userName = msg.pushName || (rawPhone === "182781141344345" || rawPhone === "573188096811" || rawPhone === "218820279050385" ? "Jani Alves" : (rawPhone === "573166569719" ? "VECY BIENES RAÍCES" : (rawPhone === "225954035179724" || rawPhone === "573192919978" || rawPhone === "167108705018103" ? "Eduardo Rivera" : `Asesor +${rawPhone}`)));

            // 🛡️ ESCUDO ANTI-BOTS / META AI / OPERADORES (Virgin Mobile): Jamás procesar ni responder a bots, Meta AI ni operadores móviles
            const isBotOrMetaAi = senderId.includes('@bot') || senderId.includes('13135550002') || senderId.includes('867051314767696') || senderId.startsWith('0@') || rawPhone === '13135550002' || rawPhone === '867051314767696' || /meta[\s_-]?ai/i.test(userName || '') || senderId.includes('3192510001') || rawPhone === '573192510001' || rawPhone === '3192510001' || senderId.includes('148150702633067') || rawPhone === '148150702633067' || /virgin[\s_-]?mobile/i.test(userName || '');
            if (isBotOrMetaAi) {
              // 📰 Captura 100 % pasiva del boletín diario inmobiliario de Meta AI (cero respuesta, cero reacción, cero loop)
              if (!msg.key.fromMe) {
                try {
                  const { isMetaAiSender, extractMetaAiMessageText, captureIncomingMetaAiDigest } = await import('./jania/metaAiDailyDigestService');
                  if (isMetaAiSender({ senderId, rawPhone, pushName: userName })) {
                    const metaRawMsg = unwrapMessage(msg.message);
                    const metaText = extractMetaAiMessageText(metaRawMsg) || extractWhatsAppBusinessMessageText(metaRawMsg);
                    const metaImageBuffer = metaRawMsg?.imageMessage
                      ? await downloadMediaSafely(msg, 'image')
                      : null;
                    const capRes = await captureIncomingMetaAiDigest({
                      text: metaText,
                      imageBuffer: metaImageBuffer,
                      messageId: msg.key?.id || undefined,
                    });
                    console.log(`[JANIA-META-AI-RX] sender=${senderId} keys=${Object.keys(metaRawMsg || {}).slice(0, 6).join(',')} len=${metaText.length} hasImg=${Boolean(metaImageBuffer)} captured=${capRes.captured} reason=${capRes.reason}`);
                    if (capRes.captured) {
                      console.log(`[JANIA-META-AI-DIGEST] 📰 Capturado reporte diario Meta AI (texto=${capRes.hasText}, imagen=${capRes.hasImage}${capRes.imagePath ? `, archivo=${capRes.imagePath}` : ''}).`);
                    }
                  }
                } catch (metaErr: any) {
                  console.warn('[JANIA-META-AI-DIGEST] ⚠️ Error en captura pasiva Meta AI:', metaErr?.message || metaErr);
                }
              }
              return;
            }

            // 🛡️ LISTA NEGRA DE SILENCIO TOTAL (Deudores / Operadores Móviles / Casos Sensibles — Doctrina Eduardo A. Rivera v33.84 / v33.86):
            // 1. +57 322 909 7000 (573229097000) -> Yennifer Milena Soto (Deudora - Caso Cristina Flores)
            // 2. +57 321 337 0737 (573213370737) -> Sonia Stella Pérez (Deudora Solidaria Yennifer - Caso Cristina Florez)
            // 3. +57 319 251 0001 (573192510001) -> Virgin Mobile Colombia (Canal corporativo oficial / Operador de telefonía)
            const { isSilencedLegalCaseAccount } = await import('./jania/trustedContacts');
            if (isSilencedLegalCaseAccount(senderId, userName) || isSilencedLegalCaseAccount(resolvedSenderId, userName) || isSilencedLegalCaseAccount(rawPhone, userName)) {
              console.log(`[JANIA-SILENCE-SHIELD] 🛡️ Mensaje de cuenta silenciada (${rawPhone} - ${userName || 'Silenciada'}). JanIA guarda silencio absoluto.`);
              return;
            }

            const rawMsg = unwrapMessage(msg.message);
            let body = '';
            if (rawMsg?.conversation) body = rawMsg.conversation;
            else if (rawMsg?.extendedTextMessage) body = rawMsg.extendedTextMessage.text || '';
            else if (rawMsg?.imageMessage) body = rawMsg.imageMessage.caption || '';
            else if (rawMsg?.documentMessage) body = rawMsg.documentMessage.caption || rawMsg.documentMessage.fileName || rawMsg.documentMessage.title || '';
            else if (rawMsg?.videoMessage) body = rawMsg.videoMessage.caption || '';
            else if (rawMsg?.stickerMessage) body = '😊 [Sticker]';
            else if ((rawMsg as any)?.reactionMessage) body = `[Reacción: ${(rawMsg as any).reactionMessage?.text || 'emoji'}]`;
            else if ((rawMsg as any)?.locationMessage) body = '[Ubicación compartida]';
            else if ((rawMsg as any)?.contactMessage || (rawMsg as any)?.contactsArrayMessage) body = '[Tarjeta de contacto compartida]';
            if (!body) {
              body = extractWhatsAppBusinessMessageText(rawMsg);
            }

            const cleanStart = body.trim().toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ");

            // 1. Detectar si el mensaje es del bot o de un humano operando la cuenta de JanIA (fromMe / LID propio)
            if (msg.key.fromMe || this.isFromOwnBotAccount(msg, senderId)) {
              const msgId = msg.key.id || "";

              // Si el propio bot despachó el mensaje programáticamente, ignorar para evitar loops
              if (this.botSentMessageIds.has(msgId)) {
                return;
              }

              // 🛡️ BLINDAJE DE PROTOCOLO: Reacciones y notificaciones jamás son intervención humana para silenciar al bot
              if ((rawMsg as any)?.reactionMessage || (rawMsg as any)?.protocolMessage) {
                return;
              }

              // 🛡️ BLINDAJE DE SELF-CHAT ("Mensajes contigo mismo"):
              // Eduardo utiliza su chat personal como bloc de notas, borradores o enlaces personales.
              // JanIA ÚNICAMENTE debe responder en self-chat si Eduardo la invoca explícitamente (ej: "@JanIA", "JanIA", "Agente JanIA") y NO es un flyer.
              // Si es un "Hola", un borrador, un flyer ("Soy JanIA") o una nota personal sin invocarla, JanIA guarda silencio absoluto.
              if (isSelfChat) {
                const hasExplicitJanIAInvocation =
                  !this.isSelfPresentationOrFlyerOfJanIA(body) &&
                  (/@?jania\b/i.test(body) || cleanStart.startsWith("agente jania"));
                if (!hasExplicitJanIAInvocation) {
                  return;
                }
                console.log(`[JANIA-MATCH] Invocación explícita a JanIA detectada en self-chat (${senderId}). Procediendo a procesar.`);
              } else {
                // 🛡️ TOMA DE CONTROL HUMANA EN DM (Doctrina Eduardo A. Rivera v33.96):
                // Si Eduardo o Jani escriben manualmente desde el WhatsApp Web / celular de JanIA en un chat privado con cualquier persona,
                // cancelamos cualquier respuesta en buffer, silenciamos la sesión automática y JAMÁS auto-respondemos a nuestro propio mensaje.
                const pendingBuf =
                  this.dmMessageBuffers.get(chatId) ||
                  this.dmMessageBuffers.get(senderId) ||
                  this.dmMessageBuffers.get(resolvedSenderId);
                if (pendingBuf?.timer) {
                  clearTimeout(pendingBuf.timer);
                }
                this.dmMessageBuffers.delete(chatId);
                this.dmMessageBuffers.delete(senderId);
                this.dmMessageBuffers.delete(resolvedSenderId);

                const msgTimestampMs = Number(msg.messageTimestamp || 0) * 1000;
                const isRecentMessage = !msgTimestampMs || (Date.now() - msgTimestampMs) < 5 * 60 * 1000;
                if (isRecentMessage && !isAdmin) {
                  console.log(`[JANIA-HUMAN-TAKEOVER] 🛡️ Intervención humana detectada en DM de tercero ${senderId} (${resolvedSenderId}). Silenciando bot y cediendo control.`);
                  this.lastHumanIntervention.set(senderId, Date.now());
                  this.lastHumanIntervention.set(resolvedSenderId, Date.now());
                  const { muteSession } = await import('./janIA');
                  await muteSession(senderId, true).catch(err => console.error("Error muting session in database:", err));
                  if (resolvedSenderId !== senderId) {
                    await muteSession(resolvedSenderId, true).catch(() => {});
                  }
                }
                return;
              }
            }

            // 2. Verificar reactivación ("Agente JanIA", mención directa a JanIA tras pausa humana, o invocación explícita de herramientas)
            const { isSessionMuted, muteSession } = await import('./janIA');
            let isMuted = (isSelfChat || isAdmin) ? false : (await isSessionMuted(senderId) || (resolvedSenderId !== senderId ? await isSessionMuted(resolvedSenderId) : false));

            if (isMuted) {
              const { extractCedulaForVerification } = await import('./identityVerificationService');
              const { extractNotarialExpenseParams, hasPendingNotarialSession } = await import('./notarialExpenseService');
              const isCedulaReq = extractCedulaForVerification(body, true).found;
              const isPredialReq = body.toLowerCase().includes('predial') || body.toLowerCase().includes('chip') || body.toLowerCase().includes('hacienda');
              const isIduReq = body.toLowerCase().includes('idu') || body.toLowerCase().includes('valorizacion') || body.toLowerCase().includes('valorización');
              const isNotarialReq = hasPendingNotarialSession(senderId) || extractNotarialExpenseParams(body, senderId).found || /(?:gastos?\s*notariales?|derechos?\s*notariales?|escrituraci[oó]n|registro\s*y\s*notar[ií]a|liquidaci[oó]n\s*notarial|impuesto\s*de\s*registro|beneficencia|retenci[oó]n\s*en\s*la\s*fuente|firmar\s*promesa|promesa\s*de\s*compraventa|voy\s*(?:para|a)\s*(?:la\s*)?notar[ií]a|afectaci[oó]n\s*familiar|patrimonio\s*de\s*familia|patrimonio\s*cultural|inter[eé]s\s*cultural)/i.test(body);
              const lastHumanTs = Math.max(
                this.lastHumanIntervention.get(senderId) || 0,
                this.lastHumanIntervention.get(resolvedSenderId) || 0
              );
              const isDirectInvocationAfterHumanPause =
                !this.isSelfPresentationOrFlyerOfJanIA(body) &&
                /\b(?:@?jania|agente\s+jania)\b/i.test(body) &&
                (Date.now() - lastHumanTs > 60 * 1000);

              if (cleanStart.startsWith("agente jania") || isDirectInvocationAfterHumanPause || isCedulaReq || isPredialReq || isIduReq || isNotarialReq) {
                await muteSession(senderId, false).catch(err => console.error("Error unmuting session:", err));
                if (resolvedSenderId !== senderId) {
                  await muteSession(resolvedSenderId, false).catch(() => {});
                }
                isMuted = false;
                console.log(`[JANIA-MATCH] Sesión reactivada automáticamente para ${senderId}`);
              }
            }

            // 🛡️ ESCUDO ANTI-AUTO-RESPUESTA DE WHATSAPP BUSINESS POST-CONFIRMACIÓN VECY AGENDA PRO (Doctrina v33.95):
            // Si hace menos de 90s enviamos una confirmación de Vecy Agenda Pro a este número/LID y su WhatsApp Business
            // dispara automáticamente un mensaje de bienvenida ("Gracias por comunicarte con... ¿cómo puedo ayudarte?"),
            // reaccionamos con ✅ sin disparar una respuesta LLM redundante que confunda al solicitante.
            const recentAgenda =
              this.recentAgendaConfirmations.get(rawPhone) ||
              this.recentAgendaConfirmations.get(senderId) ||
              this.recentAgendaConfirmations.get(senderId.split('@')[0]);
            if (
              recentAgenda &&
              Date.now() - recentAgenda.timestamp < 90 * 1000 &&
              this.isWhatsAppBusinessAutoGreeting(body)
            ) {
              console.log(`[JANIA-AGENDA-SHIELD] 🤖 Saludo automático de WhatsApp Business detectado tras confirmación de Vecy Agenda Pro (#${recentAgenda.solicitudId || 'N/A'}) de ${rawPhone} (${senderId}). Reaccionando con ✅ y omitiendo respuesta LLM.`);
              try {
                const reactRes = await this.sock.sendMessage(senderId, { react: { text: '✅', key: msg.key } });
                if (reactRes?.key?.id) {
                  this.botSentMessageIds.add(reactRes.key.id);
                }
              } catch (_) { }
              return;
            }

            // 3. Buffer de mensajes de DM privado: preservar el JID entrante (@lid si vino por LID) para responder en el hilo exacto
            const targetDmId = senderId.endsWith('@lid') ? senderId : (resolvedSenderId || senderId);
            let buffer = this.dmMessageBuffers.get(targetDmId);
            if (!buffer) {
              buffer = { messages: [], timer: null };
              this.dmMessageBuffers.set(targetDmId, buffer);
            }

            buffer.messages.push(msg);

            // ⚡ Simulación de presencia inmediata: Mostrar 'composing' (escribiendo... [...]) en todo chat privado,
            // EXCEPTO si proviene del operador de internet (Tigo / Movistar) para guardar silencio total
            const earlyIspMatch = detectTigoMovistarOperatorMessage({
              senderId,
              rawPhone,
              pushName: userName,
              verifiedBizName: (msg as any)?.verifiedBizName,
              body,
              fileName: rawMsg?.documentMessage?.fileName,
              isAdmin,
              isSelfChat,
            });
            if (!earlyIspMatch.matched) {
              try {
                await this.sendPresenceSafe('composing', targetDmId);
              } catch (_) { }
            }

            if (buffer.timer) {
              clearTimeout(buffer.timer);
            }

            buffer.timer = setTimeout(async () => {
              this.dmMessageBuffers.delete(targetDmId);
              try {
                await this.processBufferedDmMessages(targetDmId, userName, rawPhone, buffer.messages, isAdmin, isSelfChat);
              } catch (err) {
                console.error("[JANIA-MATCH] Error al procesar mensajes de DM acumulados:", err);
              }
            }, 1500); // 1.5 segundos para respuesta ágil
            return;
          }

        } catch (err) {
          console.error('[JANIA-MATCH] Error en procesador de eventos de mensaje:', err);
        }
      }
    });
  }

  private async processBufferedDmMessages(
    senderId: string,
    userName: string,
    rawPhone: string,
    messages: any[],
    isAdmin: boolean,
    isSelfChat: boolean = false
  ) {
    const { isSilencedLegalCaseAccount } = await import('./jania/trustedContacts');
    if (isSilencedLegalCaseAccount(senderId, userName) || isSilencedLegalCaseAccount(rawPhone, userName)) {
      console.log(`[JANIA-SILENCE-SHIELD] 🛡️ Buffer DM descartado por cuenta silenciada (${senderId} - ${userName}). Silencio total.`);
      return;
    }

    // 1. Combinar cuerpos de texto y buscar imágenes, documentos o notas de voz
    let combinedBody = "";
    let mainMsg = messages[messages.length - 1]; // Usar el último mensaje como referencia para respuestas/reacciones
    let imageBuffer: string | undefined;
    let pdfBuffer: string | undefined;
    let pdfMimeType: string | undefined;
    let pdfFileName: string | undefined;
    let audioBufferRaw: Buffer | undefined;
    let audioMimeType: string | undefined;
    let verifiedBizName: string | undefined;
    let isAudioPTT = false;
    let unreadableAudio: (typeof messages)[number] | undefined;

    for (const msg of messages) {
      if (!verifiedBizName && (msg as any)?.verifiedBizName) {
        verifiedBizName = String((msg as any).verifiedBizName);
      }
      const rawMsg = unwrapMessage(msg.message);
      let body = '';
      if (rawMsg?.conversation) body = rawMsg.conversation;
      else if (rawMsg?.extendedTextMessage) body = rawMsg.extendedTextMessage.text || '';
      else if (rawMsg?.imageMessage) body = rawMsg.imageMessage.caption || '';
      else if (rawMsg?.documentMessage) body = rawMsg.documentMessage.caption || rawMsg.documentMessage.fileName || rawMsg.documentMessage.title || '';
      else if (rawMsg?.videoMessage) body = rawMsg.videoMessage.caption || '';
      else if (rawMsg?.stickerMessage) body = '😊 [Sticker]';
      else if ((rawMsg as any)?.reactionMessage) body = `[Reacción: ${(rawMsg as any).reactionMessage?.text || 'emoji'}]`;
      else if ((rawMsg as any)?.locationMessage) body = '[Ubicación compartida]';
      else if ((rawMsg as any)?.contactMessage || (rawMsg as any)?.contactsArrayMessage) body = '[Tarjeta de contacto compartida]';
      else if (rawMsg?.audioMessage) {
        isAudioPTT = true;
        try {
          console.log(`[JANIA-MATCH] Transcribiendo nota de voz PTT de DM ${senderId}...`);
          const audioBuffer = await downloadMediaSafely(msg as any, 'audio');
          if (audioBuffer && audioBuffer.length > 0) {
            const mimeType = rawMsg.audioMessage.mimetype || 'audio/ogg; codecs=opus';
            if (!audioBufferRaw) {
              audioBufferRaw = audioBuffer;
              audioMimeType = mimeType;
            }
            const transcription = await transcribeAudioBuffer(audioBuffer, mimeType);
            if (transcription && transcription.trim() !== '') {
              body = transcription.trim();
              console.log(`[JANIA-MATCH] Transcripción exitosa de DM: "${body.substring(0, 80)}..."`);
            }
          }
        } catch (audioErr: any) {
          console.error('[JANIA-MATCH] Error al transcribir nota de voz DM:', audioErr.message || audioErr);
        }
      }
      if (!body) {
        body = extractWhatsAppBusinessMessageText(rawMsg);
      }
      if (rawMsg?.audioMessage && !body.trim()) unreadableAudio = msg;

      if (body.trim()) {
        combinedBody += (combinedBody ? "\n" : "") + body.trim();
      }

      if (rawMsg?.imageMessage && !imageBuffer) {
        try {
          const media = await downloadMediaSafely(msg as any, 'image');
          if (media && media.length > 0) {
            imageBuffer = media.toString('base64');
            mainMsg = msg; // El mensaje con la imagen se vuelve el mensaje de referencia
          }
        } catch (e) { }
      }
      if (rawMsg?.documentMessage && !pdfBuffer) {
        try {
          const media = await downloadMediaSafely(msg as any, 'document');
          if (media && media.length > 0) {
            const docMime = (rawMsg.documentMessage.mimetype || 'application/pdf').toLowerCase();
            if (docMime.startsWith('image/') && !imageBuffer) {
              imageBuffer = media.toString('base64');
            } else {
              pdfBuffer = media.toString('base64');
              pdfMimeType = rawMsg.documentMessage.mimetype || 'application/pdf';
              pdfFileName = rawMsg.documentMessage.fileName || rawMsg.documentMessage.title || undefined;
            }
            mainMsg = msg; // El mensaje con el adjunto se vuelve el mensaje de referencia
          }
        } catch (e) { }
      }
      if (!imageBuffer && !pdfBuffer) {
        const quotedDmMedia = await this.extractQuotedContextAndMedia(msg, rawMsg);
        if (quotedDmMedia.quotedImageBuffer) imageBuffer = quotedDmMedia.quotedImageBuffer;
        if (quotedDmMedia.quotedPdfBuffer) {
          pdfBuffer = quotedDmMedia.quotedPdfBuffer;
          pdfMimeType = quotedDmMedia.quotedPdfMimeType || 'application/pdf';
        }
        if (quotedDmMedia.quotedContext && !combinedBody.includes(quotedDmMedia.quotedContext)) {
          combinedBody += (combinedBody ? `\n${quotedDmMedia.quotedContext}` : quotedDmMedia.quotedContext);
        }
      }
    }

    if (!combinedBody.trim() && !imageBuffer && !pdfBuffer && !unreadableAudio) {
      return;
    }

    const chatId = senderId;
    const body = combinedBody;
    console.log(`[JANIA-MATCH] [DM] Procesando buffer DM de ${messages.length} mensaje(s) de ${senderId} (${userName}, Tel: ${rawPhone}): "${body}"`);

    // 💾 REGISTRO PERSISTENTE DEL MENSAJE DEL USUARIO EN POSTGRESQL (Doctrina v32.53):
    // Garantiza que JanIA recuerde todo el contexto del día hasta las 23:59 incluso ante reinicios de PM2
    await this.logToDb(senderId, 'user', body);

    // 📥 Bandeja JanIA Live (non-blocking, fail-safe): registrar DM entrante en tiempo real
    void import('./whatsappInboxService')
      .then(({ recordInboundWhatsAppInboxMessage }) =>
        recordInboundWhatsAppInboxMessage({
          chatJid: senderId,
          chatTitle: userName || rawPhone,
          waMessageId: mainMsg?.key?.id || null,
          senderJid: senderId,
          senderName: userName,
          senderPhone: rawPhone || null,
          direction: 'inbound',
          messageType: isAudioPTT ? 'audio' : imageBuffer ? 'image' : pdfBuffer ? 'document' : 'text',
          body: body.trim() || '[Multimedia]',
          hasMedia: Boolean(isAudioPTT || imageBuffer || pdfBuffer),
        }),
      )
      .catch(() => {});

    // 📡 RETRANSMISIÓN TEMPORAL $0 COP — OPERADOR DE INTERNET (Tigo / antes Movistar / Técnicos) → +57 316 656 9719
    const ispDetection = detectTigoMovistarOperatorMessage({
      senderId,
      rawPhone,
      pushName: userName,
      verifiedBizName,
      body,
      fileName: pdfFileName,
      isAdmin,
      isSelfChat,
    });
    if (ispDetection.matched) {
      console.log(`[JANIA-ISP-RELAY] 📡 Interceptado DM del operador (${ispDetection.operatorLabel} | ${ispDetection.reason}). Retransmitiendo a +573166569719 en silencio total ($0 COP)...`);
      await relayIspOperatorMessageToEduardo({
        senderId,
        rawPhone,
        pushName: userName,
        verifiedBizName,
        body,
        reason: ispDetection.reason,
        operatorLabel: ispDetection.operatorLabel,
        imageBuffer,
        pdfBuffer,
        pdfMimeType,
        pdfFileName,
        audioBuffer: audioBufferRaw,
        audioMimeType,
        sendDirect: this.sendDirectMessage.bind(this),
      });
      return;
    }

    if (unreadableAudio) {
      const fallback = "No pude leer esa nota de voz. ¿Me la reenvías o me cuentas por escrito qué necesitas?";
      const sent = await this.queuedSend(senderId, fallback, { quoted: unreadableAudio, allowDirectMessage: true });
      if (sent?.key?.id) await this.logToDb(senderId, 'janIA', fallback);
      if (!body.trim() && !imageBuffer && !pdfBuffer) return;
    }

    // 🌟 REACCIÓN EMPÁTICA CONTEXTUAL INMEDIATA EN DMs:
    // JanIA reacciona de inmediato con un emoji acorde al contenido exacto del mensaje (predial 🏛️, cédula 🛡️, asesoría ⚖️, saludo 👋, etc.)
    // para sentirse viva, atenta y 100% humana ante cualquier interacción.
    try {
      const { getEmpatheticReactionEmoji } = await import('./whatsapp-utils');
      const contextualEmoji = getEmpatheticReactionEmoji(body, {
        isAudio: isAudioPTT,
        hasImage: !!imageBuffer,
        hasPdf: !!pdfBuffer
      });
      const reactRes = await this.sock.sendMessage(senderId, { react: { text: contextualEmoji, key: mainMsg.key } }).catch(() => { });
      if (reactRes?.key?.id) {
        this.botSentMessageIds.add(reactRes.key.id);
      }
    } catch (_) { }

    // Interceptar confirmaciones de Match (SÍ #M123 o NO #M123) para cualquier usuario (Double Opt-In)
    const matchConfirmationRegex = /^\s*(sí|si|no)\s+#m(\d+)\s*$/i;
    const matchConfirm = body.match(matchConfirmationRegex);
    if (matchConfirm) {
      const decision = matchConfirm[1].toLowerCase();
      const matchId = parseInt(matchConfirm[2], 10);
      await this.processMatchConfirmation(senderId, matchId, decision);
      return;
    }

    // ⏱️ PROTOCOLO DE URBANIDAD DE CARREÑO Y CALIFICACIÓN:
    // Si el usuario escribe antes de que se cumpla el minuto de silencio, cancelamos el timer pendiente
    const pendingPoliteTimer = this.userPolitenessTimers.get(senderId);
    if (pendingPoliteTimer) {
      clearTimeout(pendingPoliteTimer);
      this.userPolitenessTimers.delete(senderId);
    }

    // 🤖 PROTOCOLO DE INTERACCIÓN IA PURA EN CHAT PRIVADO:
    // JanIA está al servicio incondicional del usuario y NO se frena ante ningún mensaje.
    // Conversa, asiste y procesa ante cualquier texto, número, signo, punto, imagen o documento entrante.
    const cleanLower = body.trim().toLowerCase();
    const shouldEngageConversational = true;

    if (shouldEngageConversational && (body.trim() || imageBuffer || pdfBuffer)) {
      // 📸 Análisis de visión si el mensaje contiene imagen (saltando detector de flyers en fotos de asesoría/soporte DM para ahorrar cuota)
      let flyerVisionData: any = null;
      if (imageBuffer) {
        const recentHistoryText = getDmHistory(senderId)
          .slice(-4)
          .map((t: any) => String(t?.content || ''))
          .join('\n');
        if (shouldSkipCommercialFlyerVisionInDm({ body, recentHistoryText })) {
          console.log('[JANIA-MATCH] [DM] Omitiendo detector de flyers comerciales para foto de asesoría/soporte (pasa directo a visión multimodal DM).');
        } else {
          try {
            const { extractFlyerVisionSafely } = await import('./jania/vision');
            flyerVisionData = await extractFlyerVisionSafely(imageBuffer);
          } catch (visErr: any) {
            console.warn('[JANIA-MATCH] [DM] Error en análisis visual:', visErr?.message || visErr);
          }
        }
      }

      let stopPresence = this.startPresenceLoop(senderId, 'composing');
      try {
        const { processPrivateDmConversationalMessage } = await import('./jania/handlers/dmHandler');
        const reply = await processPrivateDmConversationalMessage(body, senderId, userName, {
          imageBuffer,
          pdfBuffer,
          pdfMimeType,
          isAudio: isAudioPTT,
          flyerVisionData
        });
        if (reply && reply.trim()) {
          console.log(`[JANIA-MATCH] [DM-AI] Respuesta de IA pura para ${senderId} (${userName}): "${reply.substring(0, 60)}..."`);

          // 🎙️ Soporte Nativo de Notas de Voz PTT en DMs (si el usuario envió audio o solicita respuesta por voz)
          const { detectaVoz, textToSpeechMedia, buildConciseVoiceSummaryText } = await import('./whatsapp-utils');
          const wantsVoice = detectaVoz(body);
          const shouldSendVoice = wantsVoice || isAudioPTT;
          let voiceSent = false;
          let needsReplyText = true;

          if (shouldSendVoice) {
            try {
              console.log(`[JANIA-MATCH] [DM-AI] Generando respuesta en nota de voz PTT (con gobernanza Laomedeia) para ${senderId}...`);
              // Transición directa de 'composing' a 'recording' continuo sin parpadear 'paused' ("Grabando audio... 🎙️")
              stopPresence({ sendPaused: false });
              stopPresence = this.startPresenceLoop(senderId, 'recording');
              const voiceSummary = buildConciseVoiceSummaryText(String(reply));
              const media = await textToSpeechMedia(voiceSummary.spokenText, "OGG_OPUS", { userId: senderId });
              if (media && media.data) {
                // Mantener activa la presencia 'Grabando audio... 🎙️' durante al menos 2.2s para visibilidad total en el móvil/web del usuario
                await new Promise(r => setTimeout(r, 2200));
                const audioBuffer = Buffer.from(media.data, 'base64');
                const sentVoice = await this.queuedSend(senderId, {
                  audio: audioBuffer,
                  mimetype: media.mimetype || 'audio/ogg; codecs=opus',
                  ptt: true
                }, { quoted: mainMsg, allowDirectMessage: true, skipDelay: true });
                if (!sentVoice?.key?.id) throw new Error('La nota de voz no obtuvo confirmación de despacho');
                voiceSent = true;
                needsReplyText = voiceSummary.wasSummarized || reply.includes('http') || /\bTRM-[A-Z0-9]{6}\b/i.test(reply);
                await this.logToDb(senderId, 'janIA', `[Nota de Voz PTT${voiceSummary.wasSummarized ? ' Resumen Ejecutivo' : ''}]: ${voiceSummary.spokenText}`);

              }
            } catch (ttsErr: any) {
              console.warn('[JANIA-MATCH] [DM-AI] Error generando nota de voz, enviando texto como fallback:', ttsErr?.message);
            }
          }

          const {
            popLatestDmPdf,
            popLatestDmSticker,
            popLatestDmCreativeImage,
            popLatestDmLocationPin,
            popLatestDmVCard,
            popLatestDmInteractivePoll
          } = await import('./jania/handlers/dmHandler');
          const latestPdf = popLatestDmPdf(senderId);
          const latestSticker = popLatestDmSticker(senderId);
          const latestCreativeImage = popLatestDmCreativeImage(senderId);
          const latestLocationPin = popLatestDmLocationPin(senderId);
          const latestVCard = popLatestDmVCard(senderId);
          const latestPoll = popLatestDmInteractivePoll(senderId);
          const pdfBuffer = (reply as any)?.pdfBuffer || latestPdf?.pdfBuffer;
          const pdfFileName = (reply as any)?.pdfFileName || latestPdf?.pdfFileName;
          const isSenderAdmin = /eduardo/i.test(userName || "") ||
            /jani/i.test(userName || "") ||
            senderId.includes("3192919978") ||
            senderId.includes("225954035179724") ||
            senderId.includes("3118536968") ||
            senderId.includes("3166569719");

          let replyText = String(reply || "").trim();

          // 🛡️ BLINDAJE INMUTABLE ANTI-FUGA DE JID/LID EN DMs (v33.45):
          const isIdentifierLeak =
            replyText.includes("@lid") ||
            replyText.includes("@s.whatsapp.net") ||
            replyText.includes("@g.us") ||
            /^\+?\d{8,18}$/.test(replyText);

          if (isIdentifierLeak) {
            console.error(`[JANIA-MATCH] [CRITICAL] Intento de emitir identificador raw (${replyText}) en lugar de texto conversacional a ${senderId}. Bloqueando y saneando.`);
            replyText = isSenderAdmin
              ? "¿En qué te colaboro hoy? Estoy 100% atenta para apoyarte 🤝."
              : "¡Listo! Ya procesé tu solicitud en nuestro sistema de VECY BIENES RAÍCES 🤝✨. ¿Deseas consultar o tramitar algo más?";
          }

          let sentReply;
          if (pdfBuffer && Buffer.isBuffer(pdfBuffer)) {
            console.log(`[JANIA-MATCH] [DM] Despachando documento PDF oficial (${pdfFileName || 'documento.pdf'}, ${pdfBuffer.length} bytes) a ${senderId}`);
            sentReply = await this.queuedSend(senderId, {
              document: pdfBuffer,
              mimetype: 'application/pdf',
              fileName: pdfFileName || 'documento_oficial_vecy.pdf',
              caption: replyText
            }, { quoted: mainMsg, allowDirectMessage: true });
            if (sentReply?.key?.id) await this.sock.sendMessage(senderId, { react: { text: '📄', key: mainMsg.key } }).catch(() => { });
          } else if (latestCreativeImage && Buffer.isBuffer(latestCreativeImage.buffer)) {
            console.log(`[JANIA-MATCH] [DM-CREATIVE] Despachando pieza gráfica HD (${latestCreativeImage.fileName}, ${latestCreativeImage.buffer.length} bytes) a ${senderId}`);
            sentReply = await this.queuedSend(senderId, {
              image: latestCreativeImage.buffer,
              mimetype: 'image/jpeg',
              caption: replyText || latestCreativeImage.caption
            }, { quoted: mainMsg, allowDirectMessage: true });
            if (sentReply?.key?.id) await this.sock.sendMessage(senderId, { react: { text: '🎨', key: mainMsg.key } }).catch(() => { });
          } else if (needsReplyText) {
            sentReply = await this.queuedSend(senderId, replyText, {
              ...(shouldQuoteDirectMessageReply(messages.length) ? { quoted: mainMsg } : {}),
              allowDirectMessage: true
            });
          }
          if (sentReply?.key?.id) {
            await this.logToDb(senderId, 'janIA', replyText);
          } else if (pdfBuffer && Buffer.isBuffer(pdfBuffer)) {
            const fallback = "No pude adjuntar el PDF. ¿Quieres que vuelva a intentarlo?";
            const sent = await this.queuedSend(senderId, fallback, { quoted: mainMsg, allowDirectMessage: true });
            if (sent?.key?.id) await this.logToDb(senderId, 'janIA', fallback);
            return;
          }

          if (latestLocationPin) {
            await this.sendLocationPin(
              senderId,
              latestLocationPin.latitude,
              latestLocationPin.longitude,
              latestLocationPin.name,
              latestLocationPin.address,
              mainMsg
            );
          }
          if (latestVCard) {
            await this.sendContactCard(senderId, latestVCard, mainMsg);
          }
          if (latestPoll) {
            await this.sendPoll(senderId, latestPoll.question, latestPoll.options, latestPoll.selectableCount ?? 1);
          }

          // 🎨 Despacho Contextual de Stickers 3D Oficiales de JanIA (v33.66 — Doctrina Eduardo A. Rivera)
          if (latestSticker && Buffer.isBuffer(latestSticker.buffer)) {
            console.log(`[JANIA-MATCH] [DM-STICKER] Despachando sticker 3D oficial de JanIA (${latestSticker.filename}) a ${senderId}`);
            await this.queuedSend(senderId, {
              sticker: latestSticker.buffer
            }, { allowDirectMessage: true, skipDelay: true });
          }

          if (voiceSent) {
            // Despacho desacoplado de reseña de Google en mensaje aparte siempre si hay gratitud o cierre genuino (v33.24)
            const isSenderAdminVoice = /eduardo/i.test(userName || "") ||
              /jani/i.test(userName || "") ||
              senderId.includes("3192919978") ||
              senderId.includes("225954035179724") ||
              senderId.includes("3118536968") ||
              senderId.includes("3166569719");

            const isLongQueryVoice = cleanLower.includes("?") ||
              cleanLower.split(/\s+/).filter(Boolean).length > 15 ||
              /\b(?:pregunta|caso|arriendo|contrato|inmueble|canon|ipc|otro\s*si|poliza|seguro|cuanto|como|donde|cuando|por\s*que)\b/i.test(cleanLower);

            const isGratitudeOrClosing = !isSenderAdminVoice && !isLongQueryVoice && (
              /^(?:(?:ok|vale|listo|bueno|mil|muchas)\s+)?gracias[\s.!,]*$/i.test(cleanLower.trim()) ||
              /^(?:muchas\s*gracias|mil\s*gracias|muy\s*amable|hasta\s*luego|chao|genial\s*gracias|perfecto\s*gracias|quedamos\s*as[ií])[\s.!,]*$/i.test(cleanLower.trim()) ||
              (cleanLower.length <= 45 && !cleanLower.includes("?") && /^(?:gracias|agradecid[ao]|bendiciones|hasta\s*pronto|feliz\s*(?:d[ií]a|tarde|noche))[\s.!,]*$/i.test(cleanLower.trim()))
            );
            const lastReviewSent = this.recentReviewPromptUsers.get(senderId) || 0;
            const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

            if (!isSenderAdminVoice && lastReviewSent < oneDayAgo) {
              try {
                const { getUserPerpetualSession } = await import('./jania/sessionManager');
                const session = await getUserPerpetualSession(senderId, userName);
                const hasVerified = Boolean(session?.hasVerifiedGoogleReview);

                if (!hasVerified) {
                  if (isGratitudeOrClosing) {
                    this.recentReviewPromptUsers.set(senderId, Date.now());
                    const isRecurrent = (session.freeServicesUsedCount || 0) >= 2;
                    const { formatImmediatePoliteReviewMessage, formatPersuasiveRecurrentUserReviewMessage } = await import('./politenessService');
                    const politeMsg = isRecurrent
                      ? formatPersuasiveRecurrentUserReviewMessage(userName)
                      : formatImmediatePoliteReviewMessage(userName);
                    await new Promise(r => setTimeout(r, 2200));
                    await this.queuedSend(senderId, politeMsg, { allowDirectMessage: true, skipDelay: true });
                    await this.logToDb(senderId, 'janIA', politeMsg);
                    const { appendDmHistory } = await import('./janIA');
                    appendDmHistory(senderId, 'assistant', politeMsg);
                  }
                }
              } catch (vRevErr: any) {
                console.warn('[JANIA-MATCH] Error en despacho desacoplado de reseña de voz:', vRevErr?.message);
              }
            }
            return;
          }
          if (!sentReply?.key?.id) return;

          const isLongQueryOrQuestion = cleanLower.includes("?") ||
            cleanLower.split(/\s+/).filter(Boolean).length > 15 ||
            /\b(?:pregunta|caso|arriendo|contrato|inmueble|canon|ipc|otro\s*si|poliza|seguro|cuanto|como|donde|cuando|por\s*que)\b/i.test(cleanLower);

          const isErrorReply = typeof replyText === "string" && (
            replyText.includes("intermitencia temporal") ||
            replyText.includes("error") ||
            replyText.includes("fallo en la matrix")
          );

          const isGratitudeOrClosing = !isSenderAdmin && !isLongQueryOrQuestion && !isErrorReply && (
            /^(?:(?:ok|vale|listo|bueno|mil|muchas)\s+)?gracias[\s.!,]*$/i.test(cleanLower.trim()) ||
            /^(?:muchas\s*gracias|mil\s*gracias|muy\s*amable|hasta\s*luego|chao|genial\s*gracias|perfecto\s*gracias|quedamos\s*as[ií])[\s.!,]*$/i.test(cleanLower.trim()) ||
            (cleanLower.length <= 45 && !cleanLower.includes("?") && /^(?:gracias|agradecid[ao]|bendiciones|hasta\s*pronto|feliz\s*(?:d[ií]a|tarde|noche))[\s.!,]*$/i.test(cleanLower.trim()))
          );
          const lastReviewSent = this.recentReviewPromptUsers.get(senderId) || 0;
          const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;

          // 🌟 DESPACHO DESACOPLADO DE RESEÑA EN GOOGLE (DOCTRINA EDUARDO A. RIVERA — v33.80):
          // Los mensajes de calificación NUNCA se pegan al final de un texto largo con 'Leer más'.
          // Se emiten SIEMPRE como un mensaje independiente y separado con una breve pausa:
          // Caso A: Gratitud espontánea o despedida ("gracias", "mil gracias", "hasta luego").
          // Caso B: Usuario recurrente o beneficiario de la gratuidad (>= 2 servicios gratuitos o uso continuado)
          //         que acaba de recibir un reporte o consulta y aún no ha calificado en Google Reviews.
          if (!isSenderAdmin && !isErrorReply && lastReviewSent < oneDayAgo) {
            try {
              const { getUserPerpetualSession } = await import('./jania/sessionManager');
              const session = await getUserPerpetualSession(senderId, userName);
              const hasVerified = Boolean(session?.hasVerifiedGoogleReview);

              if (!hasVerified) {
                const alreadySentReviewInReply = replyText.includes("g.page/r/CctNbwU6UpX5EBM/review");
                if (alreadySentReviewInReply) {
                  this.recentReviewPromptUsers.set(senderId, Date.now());
                }

                const isServiceDeliveryReply =
                  replyText.includes("VERIFICACIÓN OFICIAL DE IDENTIDAD") ||
                  replyText.includes("VERIFICACIÓN OFICIAL DE EMPRESA") ||
                  replyText.includes("FACTURA PREDIAL") ||
                  replyText.includes("PAZ Y SALVO DE VALORIZACIÓN IDU") ||
                  replyText.includes("LIQUIDACIÓN ESTIMADA") ||
                  replyText.includes("ESTUDIO DE TÍTULOS SNR") ||
                  replyText.includes("DICTAMEN JURÍDICO") ||
                  replyText.includes("ANÁLISIS POT") ||
                  replyText.includes("NORMA URBANA") ||
                  replyText.includes("SIMULACIÓN HIPOTECARIA") ||
                  replyText.includes("CAP RATE") ||
                  replyText.includes("PRE-LIQUIDACIÓN TRIBUTARIA") ||
                  replyText.includes("ANÁLISIS FINANCIERO") ||
                  replyText.includes("MINUTA PERSONALIZADA GENERADA") ||
                  replyText.includes("AUDITORÍA DE RIESGOS CONTRACTUALES") ||
                  replyText.includes("CONCEPTO TÉCNICO-JURÍDICO DE PROPIEDAD HORIZONTAL") ||
                  replyText.includes("AUDITORÍA JURÍDICA DE REGLAMENTO PH") ||
                  replyText.includes("PREFACTIBILIDAD TÉCNICO-NOTARIAL") ||
                  replyText.includes("ANÁLISIS COMPARATIVO DE MERCADO") ||
                  replyText.includes("Escenarios Estratégicos de Precio") ||
                  replyText.includes("Valor m² homologado") ||
                  Boolean(latestPdf) ||
                  Boolean(latestCreativeImage);

                const isRecurrentFreeBeneficiary =
                  (session.freeServicesUsedCount || 0) >= 2;

                const bodyWithoutSatisfactionTail = replyText
                  .replace(/🤝\s*\*?¿Quedaste\s+satisfech[\s\S]*$/i, "")
                  .trim();

                const isClarifyingOrIncompleteReply =
                  !bodyWithoutSatisfactionTail ||
                  /\?\s*$/.test(bodyWithoutSatisfactionTail) ||
                  /\b(?:conf[ií]rmame|confirmas|por\s+favor\s+comp[aá]rteme|ind[ií]came|en\s+calidad\s+de\s+qu[eé]|no\s+se\s+encontr[oó]|no\s+aparece|no\s+pude|sin\s+reporte|intermitencia|fallo\s+en\s+la\s+matrix|para\s+(?:poder|continuar|emitir|realizar|calcular))\b/i.test(
                    bodyWithoutSatisfactionTail
                  );

                const isCompleteDelivery =
                  !isClarifyingOrIncompleteReply &&
                  (session.freeServicesUsedCount || 0) >= 1 &&
                  !replyText.endsWith(":") &&
                  !/a\s+continuaci[oó]n[,:\s]*$/i.test(replyText.trim()) &&
                  (!replyText.includes("cédula") || /(?:polic[ií]a|procuradur[ií]a|contralor[ií]a|adres|eps)/i.test(replyText));

                const usedCount = session.freeServicesUsedCount || 0;
                const isIntensiveUser = usedCount >= 3;
                const isIntensiveCadence = isIntensiveUser && (usedCount === 3 || usedCount % 3 === 0);

                if (alreadySentReviewInReply) {
                  // Ya se entregó el enlace oficial de reseña en esta respuesta
                } else if (isGratitudeOrClosing && !isClarifyingOrIncompleteReply && usedCount >= 1) {
                  this.recentReviewPromptUsers.set(senderId, Date.now());
                  const { formatImmediatePoliteReviewMessage, formatPersuasiveRecurrentUserReviewMessage } = await import('./politenessService');
                  const politeMsg = isRecurrentFreeBeneficiary
                    ? formatPersuasiveRecurrentUserReviewMessage(userName)
                    : formatImmediatePoliteReviewMessage(userName);
                  await new Promise(r => setTimeout(r, 2200));
                  await this.queuedSend(senderId, politeMsg, { allowDirectMessage: true, skipDelay: true });
                  await this.logToDb(senderId, 'janIA', politeMsg);
                  const { appendDmHistory } = await import('./janIA');
                  appendDmHistory(senderId, 'assistant', politeMsg);
                } else if (isServiceDeliveryReply && isCompleteDelivery && isIntensiveCadence && !isLongQueryOrQuestion) {
                  // 🌟 DOCTRINA EDUARDO A. RIVERA (v33.97): Prohibido disparar solicitudes de reseña intrusivas prematuras sin gratitud.
                  // 🌟 DOCTRINA EDUARDO A. RIVERA (v33.98 / v33.99): Persuasión e insistencia firme para usuarios intensivos de alto volumen.
                  // Si el usuario pone a trabajar intensamente a JanIA (>= 3 servicios) sin haber calificado,
                  // tras entregar su reporte completo y una pausa respetuosa de 3.2s, JanIA insiste persuasivamente
                  // en la calificación de 5 estrellas en Google para mantener la gratuidad y el acceso libre del servicio.
                  this.recentReviewPromptUsers.set(senderId, Date.now());
                  const { formatPersuasiveIntensiveUserReviewMessage } = await import('./politenessService');
                  const intensiveReviewMsg = formatPersuasiveIntensiveUserReviewMessage(userName, usedCount);
                  await new Promise(r => setTimeout(r, 3200));
                  await this.queuedSend(senderId, intensiveReviewMsg, { allowDirectMessage: true, skipDelay: true });
                  await this.logToDb(senderId, 'janIA', intensiveReviewMsg);
                  const { appendDmHistory } = await import('./janIA');
                  appendDmHistory(senderId, 'assistant', intensiveReviewMsg);
                } else if (isServiceDeliveryReply && isCompleteDelivery) {
                  // 🌟 DOCTRINA EDUARDO A. RIVERA (v34.11): Si el usuario no responde tras recibir cualquier servicio (ACM, RUES, Predial, Notarial, etc.),
                  // programar el seguimiento desacoplado de 60s para invitarlo autónomamente a calificar en Google sin intervención manual del fundador.
                  this.onFreeToolServiceDelivered(senderId, userName);
                }
              }
            } catch (revErr: any) {
              console.warn('[JANIA-MATCH] Error en despacho desacoplado de reseña Google:', revErr?.message);
            }
          }
          return;
        }
      } catch (dmAiErr) {
        console.error('[JANIA-MATCH] Error en protocolo de IA conversacional DM:', dmAiErr);
      } finally {
        stopPresence();
      }
    }

    // 🤝 INTERCEPTOR DM: PREGUNTAS DE AYUDA SOBRE SERVICIOS ("¿cómo verifico?", "¿cómo pido el predial?")
    // JanIA responde con guía contextual como fallback si no aplicó la IA pura
    const { isServiceHelpRequest, PREDIAL_HELP_TEXT, CEDULA_HELP_TEXT } = await import('./predialService');
    const helpType = isServiceHelpRequest(body);
    if (helpType === 'predial') {
      try { await this.sendPresenceSafe('composing', senderId); } catch (_) { }
      console.log(`[JANIA-MATCH] [DM] Guía de servicio PREDIAL enviada a ${senderId}`);
      await this.queuedSend(senderId, PREDIAL_HELP_TEXT, { quoted: mainMsg, allowDirectMessage: true });
      await this.logToDb(senderId, 'janIA', PREDIAL_HELP_TEXT);
      return;
    }
    if (helpType === 'cedula') {
      try { await this.sendPresenceSafe('composing', senderId); } catch (_) { }
      console.log(`[JANIA-MATCH] [DM] Guía de servicio CÉDULA enviada a ${senderId}`);
      await this.queuedSend(senderId, CEDULA_HELP_TEXT, { quoted: mainMsg, allowDirectMessage: true });
      await this.logToDb(senderId, 'janIA', CEDULA_HELP_TEXT);
      return;
    }

    // Failsafe de Presencia: Si ningún interceptor despachó un mensaje, limpiar el estado 'composing'
    try {
      await this.sendPresenceSafe('paused', senderId);
    } catch (_) { }

    return;
  }

  // --- REDIRECCIÓN DE CHATS PRIVADOS ---
  private async handlePrivateDmRedirect(chatId: string, senderId: string, userName: string) {
    // CAPA DE SEGURIDAD MUTE / INTERVENCIÓN HUMANA
    const { isSessionMuted } = await import('./janIA');
    const isMuted = await isSessionMuted(senderId);
    const lastIntervention = this.lastHumanIntervention.get(senderId) || 0;
    const cooldownPeriod = 24 * 60 * 60 * 1000; // 24 horas
    if (isMuted || (Date.now() - lastIntervention < cooldownPeriod)) {
      console.log(`[JANIA-MATCH] Silencio total en DM ${senderId} por intervención humana o silencio activo. Omitiendo redirección.`);
      return;
    }

    const now = Date.now();
    const lastRedirect = this.redirectCooldowns.get(senderId) || 0;
    const ONCE_A_DAY = 24 * 60 * 60 * 1000;

    if (now - lastRedirect > ONCE_A_DAY) {
      this.redirectCooldowns.set(senderId, now);
      const redirectLink = "https://wa.me/573192919978";

      const realName = userName || "Asesor";
      const cleanName = extractFirstName(realName) || "colega";
      const redirectText = `Hola ${cleanName} 👋😊. Si tienes dudas, inquietudes o quieres consultarme algo (sea por escrito o por notas de voz), te invito a escribir directamente a mi chat privado de JanIA haciendo clic aquí: ${redirectLink} para atenderte de forma personalizada, o si lo prefieres, participar en nuestros grupos oficiales:\n\n` +
        `Mis grupos oficiales:\n\n` +
        `1️⃣ *Para publicar tus OFERTAS y DEMANDAS:* ${VECY_OFFICIAL_GROUPS.grupo1.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n\n` +
        `2️⃣ *Para consultas públicas, tips y debates inmobiliarios:* ${VECY_OFFICIAL_GROUPS.grupo2.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n\n` +
        `3️⃣ *Para conocer el proyecto, foros y alianzas:* ${VECY_OFFICIAL_GROUPS.grupo3.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n\n` +
        `¡Allí te atenderé con todo el gusto! 🚀`;

      this.queuedSend(chatId, redirectText);
    }
  }

  /**
   * 🤖 DETECTOR ROBUSTO DE MENCIÓN DIRECTA A JANIA (Doctrina Eduardo A. Rivera — v33.92 / v33.96)
   * Detecta menciones legítimas de terceros por:
   * 1. Nombre o variantes ("jania", "@jania") excluyendo autopresentaciones/flyers ("Soy JanIA")
   * 2. Teléfono oficial ("573192919978", "3192919978")
   * 3. LID de JanIA en WhatsApp Web/Multi-Device ("167108705018103" / @167108705018103)
   * 4. mentionedJid en contextInfo (tanto @s.whatsapp.net como @lid)
   * 5. Cita directa de un mensaje previo emitido por JanIA (excepto cuando es respuesta a un mensaje manual humano sin nombrar a JanIA)
   *
   * REGLA INQUEBRANTABLE v33.96: Jamás retorna true si el mensaje proviene de la propia cuenta de JanIA (Tú / fromMe / LID propio)
   * ni si el texto es un flyer promocional ("¡Buenos días! Soy JanIA, tu aliada inmobiliaria...").
   */
  public isBotDirectlyMentioned(msg: proto.IWebMessageInfo, text: string, requireDirectAddress = false): boolean {
    if (this.isFromOwnBotAccount(msg)) {
      return false;
    }
    if (this.isSelfPresentationOrFlyerOfJanIA(text)) {
      return false;
    }

    const normalizedInputText = (text || '').normalize('NFKC');
    const sanitizedForNameCheck = normalizedInputText
      .replace(/\b(?:soy|habla|te\s+saluda)\s+(?:✨\s*)?jania\b/gi, '')
      .replace(/\bjania,\s+tu\s+aliada\s+inmobiliaria\b/gi, '')
      .replace(/\b✨?\s*jania\s+agente\s+ia\s+de\s+vecy\b/gi, (m, offset, full) => {
        const prevChar = offset > 0 ? full[offset - 1] : '';
        return prevChar === '@' ? m : '';
      })
      .toLowerCase();

    const textLower = normalizedInputText.toLowerCase();

    // 1. Detección por nombre o variantes (excluyendo flyers de autopresentación)
    if (requireDirectAddress
      ? /@jania\b|^[\s¿¡]*jania\b|,\s*jania[.!?\s]*$/i.test(sanitizedForNameCheck)
      : sanitizedForNameCheck.includes("jania")) {
      return true;
    }

    // 2. Detección por número telefónico oficial (solo si está precedido de @ o no es un pie de firma de flyer)
    const botJid = this.sock?.user?.id ? cleanJid(this.sock.user.id) : '';
    const botPhone = botJid ? botJid.split('@')[0].split(':')[0] : '573192919978';
    if (botPhone && sanitizedForNameCheck.includes(`@${botPhone}`)) {
      return true;
    }
    if (sanitizedForNameCheck.includes("@573192919978") || sanitizedForNameCheck.includes("@3192919978") ||
      (!requireDirectAddress && /\b(?:573192919978|3192919978)\b/.test(sanitizedForNameCheck))) {
      return true;
    }

    // 3. Detección por LID de JanIA (WhatsApp Web / Multi-Device inserta @<LID> en el texto plano)
    const rawBotLid = (this.sock?.user as any)?.lid || (this.sock as any)?.authState?.creds?.me?.lid || "167108705018103@lid";
    const cleanBotLid = rawBotLid ? rawBotLid.split(':')[0].split('@')[0] : "167108705018103";
    const lidPrefix = requireDirectAddress ? "@" : "";
    if (cleanBotLid && textLower.includes(lidPrefix + cleanBotLid)) {
      return true;
    }
    if (textLower.includes(lidPrefix + "167108705018103")) {
      return true;
    }

    // 4. Extracción de contextInfo (soporta mensajes envueltos y extendidos)
    const rawMsg = unwrapMessage(msg.message);
    const contextInfo = (rawMsg as any)?.extendedTextMessage?.contextInfo
      || (msg.message as any)?.extendedTextMessage?.contextInfo
      || (rawMsg as any)?.contextInfo
      || (msg.message as any)?.contextInfo;

    // 5. Detección por mentionedJid en contextInfo (tanto @s.whatsapp.net como @lid)
    const mentionedJid: string[] = contextInfo?.mentionedJid || [];
    if (Array.isArray(mentionedJid) && mentionedJid.length > 0) {
      const isMentioned = mentionedJid.some((jid: string) => {
        if (!jid) return false;
        const clean = cleanJid(jid);
        const rawNum = clean.split('@')[0].split(':')[0];
        return (botJid && clean === botJid) ||
          (botPhone && rawNum === botPhone) ||
          rawNum === "573192919978" ||
          rawNum === "3192919978" ||
          (cleanBotLid && rawNum === cleanBotLid) ||
          rawNum === "167108705018103" ||
          jid.includes("167108705018103") ||
          (cleanBotLid && jid.includes(cleanBotLid));
      });
      if (isMentioned) return true;
    }

    // 6. Detección si citó directamente un mensaje emitido por el bot (quotedMessage de JanIA)
    const quotedParticipant = contextInfo?.participant ? cleanJid(contextInfo.participant) : '';
    if (quotedParticipant) {
      const quotedNum = quotedParticipant.split('@')[0].split(':')[0];
      const isQuotingOurAccount =
        (botJid && quotedParticipant === botJid) ||
        (botPhone && quotedNum === botPhone) ||
        quotedNum === "573192919978" ||
        quotedNum === "167108705018103" ||
        (cleanBotLid && quotedNum === cleanBotLid);

      if (isQuotingOurAccount) {
        const quotedStanzaId = String(contextInfo?.stanzaId || '');
        const rawChatId = msg?.key?.remoteJid ? cleanJid(msg.key.remoteJid) : '';
        // Si el mensaje citado fue escrito manualmente por Eduardo/Jani tomando el control del chat (humanManualMessageIds),
        // o si el mensaje citado es un flyer de autopresentación ("Soy JanIA"), citarlo sin nombrar/arrobear a JanIA NO dispara auto-respuesta:
        if (quotedStanzaId && this.humanManualMessageIds.has(quotedStanzaId)) {
          return false;
        }
        if (rawChatId && (Date.now() - (this.groupHumanTakeoverMap.get(rawChatId) || 0) < 30 * 60 * 1000)) {
          if (!quotedStanzaId || !this.botSentMessageIds.has(quotedStanzaId)) {
            return false;
          }
        }
        const unwrappedQuoted = contextInfo?.quotedMessage ? unwrapMessage(contextInfo.quotedMessage) : null;
        const quotedText = (unwrappedQuoted as any)?.conversation
          || (unwrappedQuoted as any)?.extendedTextMessage?.text
          || (unwrappedQuoted as any)?.imageMessage?.caption
          || '';
        if (this.isSelfPresentationOrFlyerOfJanIA(quotedText)) {
          return false;
        }
        return true;
      }
    }

    return false;
  }

  // --- RESPUESTA DIRECTA A PREGUNTAS EN GRUPOS ---
  private async handleDirectGroupQuestion(
    msg: proto.IWebMessageInfo,
    chatId: string,
    senderId: string,
    bodyText: string,
    prefetchedMedia?: { imageBuffer?: string; pdfBuffer?: string; pdfMimeType?: string },
  ) {
    try {
      const questionStartedAt = Date.now();
      const isOfficialGroup = this.isOfficialGroupJid(chatId);
      if (!isOfficialGroup) return;

      // 🛡️ REGLA DOCTRINAL INQUEBRANTABLE (v33.96):
      // JanIA JAMÁS debe responderse a sí misma ni responder cuando alguien de nosotros usa su cuenta, ni auto-responder a sus propios flyers.
      if (this.isFromOwnBotAccount(msg, senderId)) {
        console.log(`[JANIA-SILENT-SHIELD] 🛡️ Bloqueo absoluto de auto-respuesta: el mensaje en ${chatId} proviene de la propia cuenta de JanIA (${senderId}).`);
        return;
      }
      if (this.isSelfPresentationOrFlyerOfJanIA(bodyText)) {
        console.log(`[JANIA-SILENT-SHIELD] 🛡️ Flyer o autopresentación de JanIA detectado en ${chatId}. No se auto-responde.`);
        return;
      }

      const textLower = bodyText.toLowerCase();
      const hasDirectMention = this.isBotDirectlyMentioned(msg, bodyText, isListingWorkflowQuestion(bodyText));

      let resolvedSenderId = senderId;
      if (senderId.endsWith('@lid') && this.sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
          const mappedPn = await this.sock.signalRepository.lidMapping.getPNForLID(senderId);
          if (mappedPn) {
            const cleanUser = mappedPn.split(':')[0].split('@')[0];
            resolvedSenderId = `${cleanUser}@s.whatsapp.net`;
            console.log(`[JANIA-MATCH] [DirectGroupQuestion] Resolviendo LID ${senderId} to PN ${resolvedSenderId}`);
          }
        } catch (err) { }
      }

      const realName = msg.pushName || `Asesor +${resolvedSenderId.split('@')[0]}`;

      // 👥 Extraer participantes a etiquetar/mencionar en el grupo (invocador y autor de la pregunta citada, si existe)
      let quotedSenderId: string | undefined;
      try {
        const rawCtx = unwrapMessage(msg.message);
        const ctxInfo = (rawCtx as any)?.extendedTextMessage?.contextInfo
          || (msg.message as any)?.extendedTextMessage?.contextInfo
          || (rawCtx as any)?.contextInfo
          || (msg.message as any)?.contextInfo;
        if (ctxInfo?.participant) {
          quotedSenderId = cleanJid(ctxInfo.participant);
        }
      } catch (_) { }

      const groupMentions: string[] = [senderId];
      if (quotedSenderId && quotedSenderId !== senderId && !groupMentions.includes(quotedSenderId)) {
        groupMentions.push(quotedSenderId);
      }

      const { detectaVoz, textToSpeechMedia } = await import('./whatsapp-utils');
      const { processWhatsAppMessage, processConsultingMessage, processCirculoMessage } = await import('./janIA');

      const isAudioPTT = !!msg.message?.audioMessage;
      const wantsVoice = isAudioPTT || detectaVoz(textLower);
      let stopGroupPresence = this.startPresenceLoop(chatId, wantsVoice ? 'recording' : 'composing');
      try {

      // Si la transcripción del audio falló, respondemos con un mensaje específico
      const isAudioFailed = bodyText === '[audio-vacío]' || bodyText === '[audio-sin-buffer]' || bodyText === '[audio-error]';
      if (isAudioFailed) {
        const cleanUserName = extractFirstName(cleanRawUserName(realName || msg.pushName || "")) || extractFirstName(realName) || "colega";
        const failMsg = `Hola ${cleanUserName} 👋🏻, escuché que enviaste una nota de voz, pero hubo una interferencia al procesar el audio en este momento. 🙏\n\nPor favor escribe tu consulta o requerimiento por texto aquí en el grupo para atenderte de inmediato. ¡Estoy lista para responderte! 😊`;
        await this.queuedSend(chatId, failMsg, { mentions: [senderId], quoted: msg });
        await this.sock.sendPresenceUpdate('paused', chatId);
        return;
      }

      // 🛡️ MODERACIÓN ESTRICTA EN GRUPO 1: EXCLUSIVO PARA OFERTAS🏷️ Y DEMANDAS📝
      const participantJidForMention = cleanJid((msg.key as any)?.participant || senderId);
      let directGroupMeta: any = null;
      try {
        directGroupMeta = await this.getCachedGroupMetadata(chatId);
      } catch (_) { }
      const isFounderSender =
        isEduardoOrJani(senderId) ||
        isEduardoOrJani(resolvedSenderId) ||
        isEduardoOrJani(participantJidForMention) ||
        isSenderGroupAdmin(directGroupMeta?.participants, senderId, resolvedSenderId, participantJidForMention);
      if (isFounderSender) {
        const rawUnwrappedAdmin = unwrapMessage(msg.message);
        const adminCtx = (rawUnwrappedAdmin as any)?.extendedTextMessage?.contextInfo
          || (rawUnwrappedAdmin as any)?.imageMessage?.contextInfo
          || (rawUnwrappedAdmin as any)?.videoMessage?.contextInfo
          || (rawUnwrappedAdmin as any)?.documentMessage?.contextInfo
          || (msg.message as any)?.extendedTextMessage?.contextInfo
          || (msg.message as any)?.imageMessage?.contextInfo;
        const adminMentionedJids: string[] = Array.isArray(adminCtx?.mentionedJid) ? adminCtx.mentionedJid : [];
        const botJidNow = this.sock?.user?.id ? cleanJid(this.sock.user.id) : '';
        const botPhoneNow = botJidNow ? botJidNow.split('@')[0] : '573192919978';
        const adminQuotedPart = adminCtx?.participant ? cleanJid(adminCtx.participant) : '';
        const adminQuotedBot = Boolean(
          adminCtx?.quotedMessage &&
          ((botJidNow && adminQuotedPart === botJidNow) ||
            adminQuotedPart.startsWith(botPhoneNow) ||
            adminQuotedPart.startsWith('573192919978') ||
            adminQuotedPart.includes('167108705018103'))
        );
        const adminMentionedBotIndividually = adminMentionedJids.some((jid: string) => {
          const clean = cleanJid(jid);
          const rawNum = clean.split('@')[0].split(':')[0];
          return (botJidNow && clean === botJidNow) ||
            (botPhoneNow && rawNum === botPhoneNow) ||
            rawNum === '573192919978' ||
            rawNum === '3192919978' ||
            jid.includes('167108705018103');
        });
        if (
          !shouldRespondToGroupAdminMessage({
            text: bodyText,
            isQuotingBot: adminQuotedBot,
            isBotInMentionedJids: adminMentionedBotIndividually,
            mentionedJidCount: adminMentionedJids.length,
          })
        ) {
          console.log(`[JANIA-ADMIN-SILENCE] 🤫 Mensaje de admin/fundador en grupo ${chatId} sin invocación directa. Silencio absoluto preservado.`);
          await this.sock.sendPresenceUpdate('paused', chatId).catch(() => {});
          return;
        }
      }
      if (isOfficialGroup && !isFounderSender && detectWhatsAppAutoReplyMessage(bodyText).isAutoReply) {
        console.log(`[GROUP-MODERATION-SILENT-DELETE] 🔇 Eliminando silenciosamente auto-respuesta en ${chatId} dentro de handleDirectGroupQuestion.`);
        await this.sock.sendPresenceUpdate('paused', chatId).catch(() => {});
        await this.logToDb(chatId, 'janIA', `[GROUP-MODERATION-SILENT-DELETE] respuesta automática de WhatsApp Business`);
        await this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 800);
        return;
      }
      const isMainGroupChat = chatId === this.targetGroupId;
      const isBuzonOrCirculo = chatId === this.buzonGroupId || chatId === this.circuloGroupId;
      if (isBuzonOrCirculo && isListingWorkflowQuestion(bodyText)) {
        const redirect = buildListingChannelRedirect();
        await this.queuedSend(chatId, redirect, { mentions: [participantJidForMention], quoted: msg, allowGroupMessage: true });
        await this.logToDb(chatId, 'janIA', redirect);
        await this.sock.sendPresenceUpdate('paused', chatId).catch(() => {});
        return;
      }
      if (isMainGroupChat) {
        if (hasDirectMention) {
          if (isListingReviewQuestion(bodyText)) {
            const raw = unwrapMessage(msg.message);
            const quoted = unwrapMessage(raw?.extendedTextMessage?.contextInfo?.quotedMessage);
            const ficha = quoted?.conversation || quoted?.extendedTextMessage?.text || quoted?.imageMessage?.caption ||
              quoted?.documentMessage?.caption || (hasStrongRealEstateListingSignals(bodyText) ? bodyText : "");
            let reply = "Con gusto reviso tu ficha. Puedes citar la publicación con el texto o enviármela por privado (https://wa.me/573192919978) o en el chat web (https://vecygroup.com/jania).";
            if (ficha && hasStrongRealEstateListingSignals(ficha)) {
              const { isExplicitRequirementSearchIntent, previewRequirementQuestion } = await import('./jania/requirementDraftService');
              const { previewOfferQuestion } = await import('./jania/offerDraftService');
              const demand = isExplicitRequirementSearchIntent(ficha) || /\b(?:requerimiento|demanda|busco|se\s+busca)\b/i.test(ficha);
              const question = demand ? previewRequirementQuestion(ficha) : previewOfferQuestion(ficha);
              reply = question || "Con el texto que puedo leer, ya tengo los datos principales de la ficha. Si hay una condición indispensable que quieras agregar, puedes contarme cuál es.";
            }
            await this.queuedSend(chatId, reply, { mentions: [participantJidForMention], quoted: msg, allowGroupMessage: true });
            await this.logToDb(chatId, 'janIA', reply);
            await this.sock.sendPresenceUpdate('paused', chatId).catch(() => {});
            return;
          }
          const mentionRes = await handleGroup1DirectMention({
            text: bodyText,
            participantJid: participantJidForMention,
            fallbackName: realName || msg.pushName || undefined,
            isFounder: isFounderSender,
          });
          const wantsMentionAll = isFounderSender && /@todos\b|@all\b/i.test(bodyText);
          await this.queuedSend(chatId, mentionRes.replyText, {
            mentions: [participantJidForMention],
            quoted: msg,
            allowGroupMessage: true,
            mentionAll: wantsMentionAll,
          });
          await this.sock.sendPresenceUpdate('paused', chatId);
          await this.logToDb(chatId, 'janIA', `[GRUPO1-DIRECT-MENTION:${mentionRes.intent}] ${mentionRes.replyText}`);
          return;
        }
        if (isListingWorkflowQuestion(bodyText)) return;
        if (!isFounderSender) {
          const g1Category = classifyGroup1NonListingMessage(bodyText);
          const redirectMsg = g1Category === 'OFF_TOPIC_COMMENT'
            ? buildDeletedOffTopicWarning({
                groupKey: 'grupo1',
                participantJid: participantJidForMention,
                reason: 'comentarios o conversaciones ajenas a Ofertas y Demandas inmobiliarias',
                fallbackName: realName || msg.pushName || undefined,
              })
            : buildGroup1QueryRedirectMessage(participantJidForMention, realName || msg.pushName || undefined);

          await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
          await this.queuedSend(chatId, redirectMsg, { mentions: [participantJidForMention], quoted: msg, allowGroupMessage: true });
          await this.sock.sendPresenceUpdate('paused', chatId);
          await this.logToDb(chatId, 'janIA', `[GRUPO1-MODERATION:${g1Category}] ${redirectMsg}`);
          await this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200);
          return;
        }
      }

      // 🛡️ MODERACIÓN PRIORITARIA EN GRUPOS 2 Y 3 ANTES DE VERIFICACIÓN ID/CONTACTO (v34.27 / v34.56)
      if (isBuzonOrCirculo && !isFounderSender) {
        const officialGroupKeyForMod = chatId === this.buzonGroupId ? 'grupo2' : 'grupo3';
        const rawUnwrappedForMod = unwrapMessage(msg.message);
        const modDecision = evaluateGroupModerationPolicy({
          groupKey: officialGroupKeyForMod,
          text: bodyText,
          hasVideo: !!rawUnwrappedForMod?.videoMessage,
          hasImageOrDoc: !!rawUnwrappedForMod?.imageMessage || !!rawUnwrappedForMod?.documentMessage,
          isFounder: isFounderSender,
          participantJid: participantJidForMention,
          fallbackName: realName || msg.pushName || undefined,
        });
        const isStandaloneOffTopicVideo =
          !!rawUnwrappedForMod?.videoMessage &&
          (!bodyText.trim() || !/\b(?:inmueble|arriendo|venta|consulta|ley|predial|ctl|escritura|vecy|jania)\b/i.test(bodyText));
        if (modDecision.shouldDelete || isStandaloneOffTopicVideo) {
          const { mentionText } = buildBlueMentionTag(participantJidForMention, realName || msg.pushName || undefined);
          const fallbackWarning =
            `🚫 *MENSAJE ELIMINADO — MODERACIÓN VECY BIENES RAÍCES* 🚫\n\n` +
            `Hola ${mentionText} 👋🏻, como administradora acabo de eliminar este video o material ajeno a consultas inmobiliarias.\n\n` +
            `Aquí atendemos consultas jurídicas, tributarias, avalúos y novedades del proyecto *VECY BIENES RAÍCES* en \`https://vecygroup.com\`. 🤝`;
          const modWarning = modDecision.warningMessage || fallbackWarning;
          await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
          await this.queuedSend(chatId, modWarning, { mentions: groupMentions, quoted: msg, allowGroupMessage: true });
          await this.logToDb(chatId, 'janIA', `[GROUP-MODERATION] ${modWarning}`);
          await this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200);
          await this.sock.sendPresenceUpdate('paused', chatId);
          return;
        }
      }

      // 📇 INTERCEPTOR DIRECTO: SOLICITUD DE CONTACTO / NÚMERO DE JANIA O DEL BRÓKER (v32.60)
      const isContactRequest = /(contacto|n[uú]mero|whatsapp|tel[eé]fono).*(jania|vecy|broker|eduardo|jani|direcci[oó]n)|(p[aá]same|dame|reg[aá]lame|comp[aá]rteme).*(contacto|n[uú]mero|telefono|teléfono)/i.test(bodyText);
      if (isContactRequest) {
        const wantsBroker = /broker|eduardo|jani|humano|atenci[oó]n|directora?|comercial/i.test(bodyText);
        const contactType = wantsBroker ? 'broker' : 'jania';
        const { getGreetingByTime } = await import('./whatsapp-utils');
        const timeSalutation = getGreetingByTime();
        const contactMsg = wantsBroker
          ? `¡${timeSalutation}${realName ? `, ${realName}` : ""}! 👋 Claro que sí, aquí tienes la tarjeta de contacto oficial de nuestros directores *Eduardo A. Rivera y Jani Alves* para atención comercial personalizada de VECY BIENES RAÍCES: 📲`
          : `¡${timeSalutation}${realName ? `, ${realName}` : ""}! 👋 Con gusto, aquí tienes mi tarjeta de contacto oficial como *JanIA*, la Inteligencia Artificial de VECY BIENES RAÍCES: 👩🏻‍💼✨ Guárdame en tus contactos para consultarme siempre que lo necesites.`;

        await this.queuedSend(chatId, contactMsg, { mentions: groupMentions, quoted: msg });
        await this.sendContactCard(chatId, contactType, msg);
        await this.sock.sendPresenceUpdate('paused', chatId);
        await this.logToDb(chatId, 'janIA', `[TARJETA-CONTACTO-${contactType.toUpperCase()}] ${contactMsg}`);
        return;
      }

      // 📍 INTERCEPTOR DIRECTO: SOLICITUD DE PIN DE UBICACIÓN GPS EN GRUPOS 2 Y 3 (v33.67)
      const isLocationPinRequest = /(?:env[ií]a(?:me)?|p[aá]same|comp[aá]rteme|dame|mu[eé]strame)\s+(?:la\s+|el\s+)?(?:ubicaci[oó]n\s+gps|pin\s+de\s+ubicaci[oó]n|mapa\s+gps|ubicaci[oó]n\s+de\s+vecy)/i.test(bodyText);
      if (isLocationPinRequest) {
        const locMsg = `¡Claro que sí${realName ? `, ${realName}` : ""}! 📍 Aquí tienes el pin de ubicación GPS interactivo de nuestra sede y zona de influencia ejecutiva de *VECY BIENES RAÍCES* en Bogotá (Parque de la 93 / El Chicó). Recuerda que atendemos en toda Colombia a través de nuestra línea bróker *+57 316 656 9719*: 🤝✨`;
        await this.queuedSend(chatId, locMsg, { mentions: groupMentions, quoted: msg });
        await this.sendLocationPin(chatId, 4.6768, -74.0482, 'VECY BIENES RAÍCES — Mesa Central Bogotá', 'Parque de la 93 / El Chicó, Bogotá D.C., Colombia', msg);
        await this.sock.sendPresenceUpdate('paused', chatId);
        await this.logToDb(chatId, 'janIA', `[UBICACION-GPS] ${locMsg}`);
        return;
      }

      let result;
      let inboundQuotedContext = '';
      const isBuzonGroup = chatId === this.buzonGroupId;
      const isCirculoGroup = chatId === this.circuloGroupId;

      if (isBuzonGroup || isCirculoGroup) {
        const msgTs = msg.messageTimestamp ? Number(msg.messageTimestamp) : undefined;
        const rawMsg = unwrapMessage(msg.message);
        let imageBuffer: string | undefined = prefetchedMedia?.imageBuffer;
        let pdfBuffer: string | undefined = prefetchedMedia?.pdfBuffer;
        let pdfMimeType: string | undefined = prefetchedMedia?.pdfMimeType;

        if (!imageBuffer && rawMsg?.imageMessage) {
          try {
            const mediaBuffer = await downloadMediaSafely(msg as any, 'image');
            if (mediaBuffer) {
              imageBuffer = mediaBuffer.toString('base64');
            }
          } catch (e) {
            console.error('[JANIA-MEDIA] Error descargando imagen adjunta en grupo:', e);
          }
        } else if (!pdfBuffer && !imageBuffer && rawMsg?.documentMessage) {
          try {
            const mediaBuffer = await downloadMediaSafely(msg as any, 'document');
            if (mediaBuffer) {
              const docMime = (rawMsg.documentMessage.mimetype || 'application/pdf').toLowerCase();
              if (docMime.startsWith('image/')) {
                imageBuffer = mediaBuffer.toString('base64');
              } else {
                pdfBuffer = mediaBuffer.toString('base64');
                pdfMimeType = rawMsg.documentMessage.mimetype || 'application/pdf';
              }
            }
          } catch (e) {
            console.error('[JANIA-MEDIA] Error descargando documento adjunto en grupo:', e);
          }
        }

        // 🛡️ MODERACIÓN VISUAL PREVIA EN GRUPOS 2 Y 3 (v34.65 — $0 COP con caché SHA-256)
        // Detecta capturas/flyers sin texto con ofertas o demandas (ej. "Rento Hermosa casa..."),
        // tarjetas navideñas o spam visual reenviado a Grupos 2 y 3 antes de ejecutar CTL o LLM.
        if (!isFounderSender && (imageBuffer || rawMsg?.imageMessage)) {
          let groupVisionResult: any = null;
          if (imageBuffer) {
            try {
              const { extractFlyerVisionSafely } = await import('./jania/vision');
              groupVisionResult = await extractFlyerVisionSafely(imageBuffer);
            } catch (_) { }
          }
          const imgCtxInfo = (rawMsg?.imageMessage as any)?.contextInfo || (rawMsg?.documentMessage as any)?.contextInfo;
          const isForwardedMedia = Boolean(imgCtxInfo?.isForwarded || (imgCtxInfo?.forwardingScore || 0) > 0);
          const mediaModDecision = evaluateGroupMediaModerationDecision({
            groupKey: isBuzonGroup ? 'grupo2' : 'grupo3',
            captionText: bodyText,
            visionResult: groupVisionResult,
            isForwardedMedia,
            isFounder: isFounderSender,
            participantJid: participantJidForMention,
            fallbackName: realName || msg.pushName || undefined,
          });
          if (mediaModDecision.shouldDelete && mediaModDecision.warningMessage) {
            await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
            await this.queuedSend(chatId, mediaModDecision.warningMessage, {
              mentions: [participantJidForMention],
              quoted: msg,
              allowGroupMessage: true,
            });
            await this.logToDb(chatId, 'janIA', `[GROUP-MEDIA-MODERATION:${mediaModDecision.action}] ${mediaModDecision.warningMessage}`);
            await this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200);
            await this.sock.sendPresenceUpdate('paused', chatId);
            return;
          }
        }

        const quotedMeta = await this.extractQuotedContextAndMedia(msg, rawMsg);
        const quotedContext = quotedMeta.quotedContext;
        inboundQuotedContext = quotedContext || '';
        if (!imageBuffer && quotedMeta.quotedImageBuffer) {
          imageBuffer = quotedMeta.quotedImageBuffer;
        }
        if (!pdfBuffer && quotedMeta.quotedPdfBuffer) {
          pdfBuffer = quotedMeta.quotedPdfBuffer;
          pdfMimeType = quotedMeta.quotedPdfMimeType || 'application/pdf';
        }

        if (isBuzonGroup) {
          result = await processConsultingMessage(
            bodyText,
            resolvedSenderId,
            realName,
            imageBuffer,
            pdfBuffer,
            pdfMimeType,
            isAudioPTT ? ('mock-audio:' + bodyText) : undefined,
            msgTs,
            quotedContext
          );
        } else {
          result = await processCirculoMessage(
            bodyText,
            resolvedSenderId,
            realName,
            imageBuffer,
            pdfBuffer,
            pdfMimeType,
            quotedContext
          );
        }
      } else if (isMainGroupChat) { // 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴 — preguntas sobre el grupo/sistema
        let groupName = "𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴";
        try {
          const metadata = await this.sock.groupMetadata(chatId);
          if (metadata && metadata.subject) {
            groupName = metadata.subject;
          }
        } catch (e) { }
        result = await processWhatsAppMessage(
          bodyText,
          resolvedSenderId,
          realName,
          false,
          [],
          undefined,
          undefined,
          true,
          undefined,
          undefined,
          chatId,
          groupName
        );

      } else {
        await this.handlePrivateDmRedirect(chatId, resolvedSenderId, realName);
        await this.sock.sendPresenceUpdate('paused', chatId);
        return;
      }

      if (result && (chatId === this.buzonGroupId || chatId === this.circuloGroupId) && !isFounderSender) {
        const officialGroupKey = chatId === this.buzonGroupId ? 'grupo2' : 'grupo3';
        if (result.classification === 'INMUEBLE' || result.classification === 'REQUERIMIENTO') {
          const redirectText = buildGroup2Or3ListingRedirectMessage(
            officialGroupKey,
            result.classification,
            participantJidForMention,
            realName || msg.pushName || undefined,
          );
          await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
          await this.queuedSend(chatId, redirectText, {
            mentions: [participantJidForMention],
            quoted: msg,
            allowGroupMessage: true,
          });
          await this.logToDb(chatId, 'janIA', redirectText);
          await this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200);
          await this.sock.sendPresenceUpdate('paused', chatId);
          return;
        }
        if (result.classification === 'VIOLACION_DE_NORMAS') {
          await this.safeReact(chatId, msg.key, '🚫', 'WARNING-REACT');
          this.deleteGroupMessageAsAdmin(chatId, msg.key, participantJidForMention, 1200).catch(() => {});
        }
      }

      if ((this.groupHumanTakeoverMap.get(chatId) || 0) >= questionStartedAt) {
        console.log(`[JANIA-HUMAN-TAKEOVER] 🛡️ Intervención manual detectada en ${chatId} mientras se procesaba la respuesta. Abortando envío automático.`);
        await this.sock.sendPresenceUpdate('paused', chatId).catch(() => {});
        return;
      }

      const inboundPrivateContext = `${bodyText}\n${inboundQuotedContext}`;
      if (result?.privateConsultationRedirect || (result && hasPrivateConsultationIdentifier(result.response) && hasPrivateConsultationIdentifier(inboundPrivateContext))) {
        const reply = result.privateConsultationRedirect ? result.response : JANIA_PRIVATE_CONSULTATION_REPLY;
        await this.queuedSend(chatId, reply, { allowGroupMessage: true });
        return;
      }

      if (result && result.response && result.response.trim() !== '') {
        let textToDeliver = result.response;
        let groupStickerBuffer: Buffer | null = (result as any).stickerBuffer || null;

        const { extractStickerTagFromReply, getJaniaStickerByKey } = await import('./jania/stickerService');
        const extractedSticker = extractStickerTagFromReply(textToDeliver);
        if (extractedSticker.stickerKey) {
          textToDeliver = extractedSticker.cleanText;
          if (!groupStickerBuffer) {
            const loaded = getJaniaStickerByKey(extractedSticker.stickerKey);
            if (loaded) groupStickerBuffer = loaded.buffer;
          }
        }

        const voiceToDeliver = (result.voiceResponse && result.voiceResponse.trim() !== "")
          ? result.voiceResponse
          : textToDeliver;

        const {
          isExplicitLegalPdfRequest,
          generateLegalPdfForDmRequest,
          isExplicitCreativeImageRequest,
          generateCustomUserCreativeImage,
          popLatestDmCreativeImage
        } = await import('./jania/handlers/dmHandler');

        // Consumir cualquier imagen encolada en paralelo si viene ya en result.creativeImageBuffer
        const queuedCreativeFromHandler = popLatestDmCreativeImage(senderId);
        const creativeBufferToSend = result.creativeImageBuffer || queuedCreativeFromHandler?.buffer;
        const creativeCaptionToSend = textToDeliver || result.creativeImageCaption || queuedCreativeFromHandler?.caption;

        // Si la respuesta incluye un documento (ej. Factura Predial oficial, Paz y Salvo IDU o Minuta PDF)
        if (result.document) {
          await this.queuedSend(chatId, {
            document: result.document,
            mimetype: 'application/pdf',
            fileName: result.fileName || 'Documento_Oficial_VECY.pdf',
            caption: textToDeliver
          }, { mentions: groupMentions, quoted: msg });
        } else if (creativeBufferToSend) {
          // 🖼️ Despacho nativo de Flyer / Infografía 1080x1080 directamente en el grupo
          await this.queuedSend(chatId, {
            image: creativeBufferToSend,
            mimetype: 'image/jpeg',
            caption: creativeCaptionToSend
          }, { mentions: groupMentions, quoted: msg });
        } else if (isExplicitLegalPdfRequest(bodyText)) {
          try {
            const groupPdf = await generateLegalPdfForDmRequest(bodyText, {
              cuerpoDocumento: textToDeliver.length > 180 ? textToDeliver : undefined
            });
            await this.queuedSend(chatId, {
              document: groupPdf.pdfBuffer,
              mimetype: 'application/pdf',
              fileName: groupPdf.fileName,
              caption: textToDeliver
            }, { mentions: groupMentions, quoted: msg });
          } catch (_) {
            await this.queuedSend(chatId, textToDeliver, { mentions: groupMentions, quoted: msg });
          }
        } else if (isExplicitCreativeImageRequest(bodyText)) {
          try {
            const groupImg = await generateCustomUserCreativeImage({
              userPrompt: bodyText.replace(/@\d{7,18}\b/g, ' ').replace(/@jania\b/gi, ' ').trim(),
              includeJaniaAvatar: true
            });
            await this.queuedSend(chatId, {
              image: groupImg.buffer,
              mimetype: 'image/jpeg',
              caption: textToDeliver || groupImg.caption
            }, { mentions: groupMentions, quoted: msg });
          } catch (_) {
            await this.queuedSend(chatId, textToDeliver, { mentions: groupMentions, quoted: msg });
          }
        } else {
          // Decisión Autónoma de JanIA (IA Pura): Nota de Voz PTT mesurada o Texto (y si hubo resumen ejecutivo por longitud/tablas, acompaña el texto completo)
          const shouldSendVoice = (wantsVoice || isAudioPTT) && result.wantsVoice !== false;

          if (shouldSendVoice) {
            try {
              stopGroupPresence({ sendPaused: false });
              stopGroupPresence = this.startPresenceLoop(chatId, 'recording');
              const { buildConciseVoiceSummaryText } = await import('./whatsapp-utils');
              const groupVoiceSummary = buildConciseVoiceSummaryText(String(voiceToDeliver));
              const groupUserId = msg.key.participant || msg.key.remoteJid || chatId;
              const media = await textToSpeechMedia(groupVoiceSummary.spokenText, "OGG_OPUS", { userId: groupUserId });
              if (media && media.data) {
                await new Promise(r => setTimeout(r, 2200));
                const audioBuffer = Buffer.from(media.data, 'base64');
                await this.queuedSend(chatId, {
                  audio: audioBuffer,
                  mimetype: media.mimetype || 'audio/ogg; codecs=opus',
                  ptt: true
                }, { mentions: groupMentions, quoted: msg, skipDelay: true });
                console.log(`[JANIA-MATCH] ✓ JanIA respondió autónomamente con Nota de Voz PTT en grupo ${chatId}.`);
                if (groupVoiceSummary.wasSummarized || textToDeliver.includes('http')) {
                  await this.queuedSend(chatId, textToDeliver, {
                    mentions: groupMentions,
                    quoted: msg,
                  });
                }
              } else {
                // Fallback a texto solo si la síntesis de voz no produjo buffer o se alcanzó el tope de cuota
                await this.queuedSend(chatId, textToDeliver, {
                  mentions: groupMentions,
                  quoted: msg,
                });
              }
            } catch (audioSendErr: any) {
              console.error('[JANIA-MATCH] Error enviando nota de voz. Fallback a texto:', audioSendErr?.message || audioSendErr);
              await this.queuedSend(chatId, textToDeliver, {
                mentions: groupMentions,
                quoted: msg,
              });
            }
          } else {
            // JanIA decidió responder con texto escrito
            await this.queuedSend(chatId, textToDeliver, {
              mentions: groupMentions,
              quoted: msg,
            });
          }
        }

        // 🎨 Despacho Contextual de Stickers 3D Oficiales de JanIA en Grupos Oficiales (v34.00 / v34.78)
        if (isOfficialGroup && groupStickerBuffer && Buffer.isBuffer(groupStickerBuffer)) {
          console.log(`[JANIA-MATCH] [GROUP-STICKER] Despachando sticker 3D oficial de JanIA en grupo oficial ${chatId}`);
          await this.queuedSend(chatId, {
            sticker: groupStickerBuffer
          }, { mentions: groupMentions, skipDelay: true });
        }

        // Registrar la respuesta enviada por JanIA en la BD de mensajes para mantener el hilo de la conversación
        await this.logToDb(chatId, 'janIA', textToDeliver);
      } else if (isOfficialGroup && result && result.reactionEmoji && this.sock) {
        await this.sock.sendMessage(chatId, { react: { text: result.reactionEmoji, key: msg.key } }).catch(() => { });
      }

      await this.sendPresenceSafe('paused', chatId);
      } finally {
        stopGroupPresence();
      }
    } catch (err) {
      console.error('[JANIA-MATCH] Error al responder pregunta directa en grupo:', err);
    }
  }

  private isPromotionalAd(bodyText: string, senderId: string): boolean {
    const cleanLower = (bodyText || '').toLowerCase();
    const rawPhone = (senderId || '').split('@')[0].replace(/[^0-9]/g, '');

    // Contacto específico de publicidad / cursos: Carolina Rodríguez (+573212857044 y su LID 6206244520102)
    const isCarolina =
      rawPhone.includes("573212857044") ||
      rawPhone.includes("3212857044") ||
      rawPhone === "6206244520102";

    // Frases y patrones de publicidad de capacitaciones, cursos, libros, entrenamientos o servicios no inmobiliarios
    const promoPhrases = [
      "captar no es improvisar",
      "especialización dentro de la labor inmobiliaria",
      "adquiere tu entrenamiento",
      "espiral del éxito",
      "conocimiento llena tus bolsillos",
      "adquiérelo precio",
      "precio de oferta",
      "no más captaciones mediocres",
      "no más procesos informales",
      "no más inmuebles sin legalizar",
      "no más trabajar sin asegurar el pago de tu comisión",
      "proteger tus honorarios",
      "método probado para captar",
      "curso inmobiliario",
      "taller inmobiliario",
      "seminario inmobiliario",
      "capacitación inmobiliaria",
      "masterclass inmobiliaria",
      "webinar inmobiliario",
      "coaching inmobiliario",
      "mentoría inmobiliaria",
      "invierte en tu negocio",
      "invierte en conocimiento",
      "campaña en meta",
      "campana en meta",
      "campañas en meta",
      "campanas en meta",
      "hacer campañas conmigo",
      "hacer campanas conmigo",
      "campañas conmigo",
      "campanas conmigo",
      "campañas publicitarias",
      "campanas publicitarias",
      "manejo de redes",
      "manejamos tus redes",
      "yo implemento tus campañas",
      "yo implemento tus campanas",
      "implemento tus campañas",
      "implemento tus campanas",
      "implementamos tus campañas",
      "anuncio en facebook",
      "anuncios en facebook",
      "anuncio en instagram",
      "anuncios en instagram",
      "anuncios en meta",
      "pauta en facebook",
      "pauta en instagram",
      "pauta en redes",
      "pauta en meta",
      "pauta digital",
      "agencia de marketing",
      "agencia digital",
      "marketing inmobiliario",
      "marketing digital",
      "servicio de marketing",
      "servicios de marketing",
      "generación de leads",
      "generacion de leads",
      "prospectos calificados",
      "trafficker",
      "media buyer",
      "funnel de ventas",
      "embudo de ventas"
    ];

    const hasPromoKeywords = promoPhrases.some(phrase => cleanLower.includes(phrase));
    if (hasPromoKeywords) return true;

    // Si es un mensaje de Carolina ofreciendo entrenamientos o capacitaciones que no sean ofertas/demandas directas de inmuebles
    if (isCarolina) {
      const isRealEstateListing = (cleanLower.includes("vendo") || cleanLower.includes("arriendo") || cleanLower.includes("busco") || cleanLower.includes("necesito")) && (cleanLower.includes("apto") || cleanLower.includes("apartamento") || cleanLower.includes("casa") || cleanLower.includes("bodega") || cleanLower.includes("lote") || cleanLower.includes("finca"));
      if (!isRealEstateListing) {
        return true;
      }
    }

    return false;
  }

  // --- LOGÍSTICA DE BUFFER GRUPAL Y REACCIÓN INSTANTÁNEA ---
  private async handleIncomingGroupMessage(
    msg: proto.IWebMessageInfo,
    chatId: string,
    bodyText: string,
    isFounderSender: boolean,
    imageBufferImmediate?: string,
    pdfBufferImmediate?: string,
    pdfMimeTypeImmediate?: string,
    inboxReceipt?: Promise<void>,
  ) {
    if (!msg.key || !msg.message) return;

    const rawSender = msg.key.participant || msg.participant || '';
    if (!rawSender || rawSender.endsWith('@g.us')) {
      console.warn(`[JANIA-MATCH] Omitiendo mensaje de grupo: sender individual inválido (${rawSender})`);
      return;
    }
    const senderId = rawSender.includes('@') ? `${rawSender.split('@')[0].split(':')[0]}@${rawSender.split('@')[1]}` : rawSender.split(':')[0];

    const isOfficialGroup = chatId === this.targetGroupId || chatId === this.buzonGroupId || chatId === this.circuloGroupId;

    // --- PROTECCIÓN Y FILTRADO DE PUBLICIDAD NO INMOBILIARIA (CURSOS, ENTRENAMIENTOS, CAROLINA RODRÍGUEZ, ETC.) ---
    if (!isFounderSender && this.isPromotionalAd(bodyText, senderId)) {
      if (!msg.key.fromMe) {
        if (isOfficialGroup) {
          // 🚫 EN GRUPOS OFICIALES VECY: Reaccionar con 🚫, eliminar de inmediato y advertir formalmente
          console.log(`[JANIA-PROMO-RULE] 🚫 Publicidad no autorizada detectada en grupo oficial de +${senderId.split('@')[0]}. Eliminando y advirtiendo...`);

          this.sock.sendMessage(chatId, { react: { text: '🚫', key: msg.key } }).catch(() => { });
          this.sock.sendMessage(chatId, { delete: msg.key }).catch(() => { });

          const rawPhone = senderId.split('@')[0];
          const mentionJid = `${rawPhone}@s.whatsapp.net`;
          const warningText = `🚫 @${rawPhone}: Esta clase de publicaciones (publicidad de cursos, entrenamientos, capacitaciones o servicios ajenos a la oferta y demanda directa de inmuebles) VIOLAN las normas de nuestros grupos oficiales de VECY Bienes Raíces.\n\nHe procedido a eliminar tu publicación para preservar el orden profesional de la comunidad. Te advertimos que la reincidencia dará lugar a la expulsión del grupo.`;

          this.queuedSend(chatId, warningText, { mentions: [mentionJid] }).catch(() => { });
        } else {
          // 🛡️ EN GRUPOS EXTERNOS: CERO REACCIONES, CERO INGESTA, CERO SUPABASE / BD (IGNORAR 100% SILENCIOSO)
          console.log(`[JANIA-PROMO-SHIELD] 🛡️ Publicidad no inmobiliaria ignorada en grupo externo de +${senderId.split('@')[0]} (Cero reacción, cero ingesta, cero Supabase).`);
        }
      }
      return; // Salir inmediatamente sin capturar, ni extraer datos, ni subir a Supabase
    }

    // --- REACCIÓN INSTANTÁNEA (< 200ms) PARA TEXTO, ENLACES Y DOCUMENTOS ---
    let flyerVisionData: any = null;
    // Permitir reacción instantánea tanto para publicaciones de terceros como para las enviadas por Eduardo
    if (!this.botSentMessageIds.has(msg.key?.id || '')) {
      let cleanLower = (bodyText || '').toLowerCase();

      // Enriquecer cleanLower con las palabras clave embebidas en enlaces (slugs de portales inmobiliarios)
      const detectedUrls = cleanLower.match(/https?:\/\/[^\s]+/g) || [];
      for (const u of detectedUrls) {
        try {
          const parsed = new URL(u);
          const slugText = decodeURIComponent(parsed.pathname).replace(/[-_/.]/g, ' ');
          cleanLower += ` ${slugText}`;
        } catch (_) { }
      }

      let groupSubject = "";
      let groupMeta: any = null;
      try {
        const meta = await this.getCachedGroupMetadata(chatId);
        if (meta) {
          groupMeta = meta;
          if (meta.subject) groupSubject = meta.subject;
        }
      } catch (_) { }

      const isVipGroup = isVipRealEstateGroup(groupMeta, groupSubject);
      const isGroupRentContext = /arriend|alquil|renta/i.test(groupSubject);

      const isGroupOfferContext = isVipGroup || /ofert|venta|lotes?|casas?|fincas?|bodegas?|locales?|apto|apartamento|inversion/i.test(groupSubject);
      const isGroupDemandContext = isVipGroup || /requerimiento|busqueda|búsqueda|pedidos/i.test(groupSubject);

      const cleanLowerForTx = stripEmptyRentLabelLines(cleanLower);
      const hasPermuta = /\b(?:permuto|permuta|permutas|permutamos|se permuta|recibo menor valor|recibo inmueble|recibo vehículo|recibo vehiculo|pelo a pelo|encime|parte de pago)\b/i.test(cleanLowerForTx);
      const isExplicitVenta = /\b(?:venta|vendo|vendemos|se vende|en venta|venta directa|compro|compran|compramos|para compra|en compra|comprador|compradores)\b/i.test(cleanLowerForTx);
      const hasRentExplicit = /\b(?:arriendo|arriendos|arrendar|arrendamos|se arrienda|arriendan|alquilo|alquilar|alquilamos|se alquila|alquiler|alquileres|rento|rentar|se renta|renta|rentas|canon|canones|cánones|arrendatario|arrendador|inquilino)\b/i.test(cleanLowerForTx)
        || (!isExplicitVenta && (
             /(?:incluida|con|\+|más|mas)\s*(?:administraci[oó]n|admon)/i.test(cleanLowerForTx)
             || /(?:administraci[oó]n|admon)\s*(?:incluida|adicional)/i.test(cleanLowerForTx)
             || /valor arriendo/i.test(cleanLowerForTx)
             || (/\bamoblado\b|\bamoblada\b|\bsin amoblar\b/i.test(cleanLowerForTx) && !isExplicitVenta)
           ));

      // Si el grupo es explícitamente de arriendos o el texto tiene señales de arriendo (administración incluida, canon, etc.)
      const isRentOperation = hasRentExplicit || (isGroupRentContext && !isExplicitVenta && !cleanLower.startsWith('vendo') && !cleanLower.startsWith('se vende'));

      const hasPropertyKeyword = /\b(?:apto|aptos|apartamento|apartamentos|casa|casas|bodega|bodegas|oficina|oficinas|lote|lotes|finca|fincas|local|locales|edificio|edificios|terreno|terrenos|penthouse|duplex|dúplex|consultorio|consultorios)\b/i.test(cleanLower);

      const isExplicitDemand = /\b(?:req\b|requerimiento|requerimientos|requiero|se requiere|requerimos|busco|buscamos|se busca|buscando|en búsqueda|en busqueda|necesito|necesitamos|necesitando|solicito|solicitamos|solicitando|solicitud|solicitudes|compro|comprando|comprador|compradores|comprar|en compra|para compra|negocio compra|para cliente|para clientes|tengo cliente|tenemos cliente|busca cliente|cliente busca|clientes buscan|arrendatario|inquilino)\b/i.test(cleanLower);
      const isExplicitOffer = !isExplicitDemand && (
        /\b(?:ofrezco|ofrecemos|vendo|vendemos|se vende|en venta|venta directa|arriendo|arriendos|arrendamos|arrendar|se arrienda|en arriendo|arriendo directo|pongo en arriendo|alquilo|alquilamos|alquilar|se alquila|en alquiler|alquiler directo|rento|rentamos|rentar|se renta|en renta|tengo para|disponible|disponibles|nuevo inmueble|permuto|permutamos|se permuta)\b/i.test(cleanLower)
        || /(?:cuenta con|consta de|\d+\s*(?:m2|mts|m²)|alcobas|habitaciones|baños|parqueaderos?|cocina|sala|comedor|dep[oó]sito)/i.test(cleanLower)
        || (hasPropertyKeyword && (isGroupOfferContext || cleanLower.includes("$") || cleanLower.includes("millon") || cleanLower.includes("precio") || cleanLower.includes("canon")))
      );
      const isExplicitSearch = isExplicitDemand || (!isExplicitOffer && isGroupDemandContext && hasPropertyKeyword);

      let fastEmoji: string | null = null;

      // ── MATRIZ DOCTRINAL v23.0 (6 EMOJIS DE NEGOCIO) ──
      // 👍 Oferta Venta | 📝 Demanda Venta | 👌 Oferta Arriendo | ✏️ Demanda Arriendo | 🔀 Oferta Permuta | 🔄 Demanda Permuta
      if (isExplicitOffer) {
        if (hasPermuta) {
          fastEmoji = '🔀'; // Oferta con Permuta
        } else if (isRentOperation) {
          fastEmoji = '👌'; // Oferta Arriendo
        } else {
          fastEmoji = '👍'; // Oferta Venta
        }
      } else if (isExplicitSearch) {
        if (hasPermuta) {
          fastEmoji = '🔄'; // Demanda con Permuta
        } else if (isRentOperation) {
          fastEmoji = '✏️'; // Demanda Arriendo
        } else {
          fastEmoji = '📝'; // Demanda Venta
        }
      }

      // ── REACCIÓN RÁPIDA VISUAL PARA FLYERS/AFICHES (v31.22) ──
      // Si el texto no tenía señales explícitas (afiche enviado sin texto o con pie corto),
      // evaluamos el buffer de imagen con visión ligera en tiempo real
      if (!fastEmoji && imageBufferImmediate) {
        try {
          const { extractFlyerVisionSafely } = await import('./jania/vision');
          const visionCandidate = await extractFlyerVisionSafely(imageBufferImmediate);
          if (visionCandidate && visionCandidate.isFlyerOrBanner && (visionCandidate.classification === "INMUEBLE" || visionCandidate.classification === "REQUERIMIENTO") && visionCandidate.flyerVerbatimText && visionCandidate.flyerVerbatimText.trim().length >= 10) {
            flyerVisionData = visionCandidate;
            fastEmoji = visionCandidate.reactionEmoji || (visionCandidate.classification === "REQUERIMIENTO" ? "📝" : "👍");
            console.log(`[JANIA-FAST-REACT] 🎯 Flyer comercial con texto detectado visualmente (${visionCandidate.classification}). Reacción rápida: ${fastEmoji}`);
          } else if (visionCandidate && visionCandidate.isFlyerOrBanner && visionCandidate.classification !== "CONSULTA_GENERAL") {
            flyerVisionData = visionCandidate;
          }
        } catch (visErr: any) {
          console.warn('[JANIA-FAST-REACT] Error en análisis visual de flyer:', visErr?.message || visErr);
        }
      }

      if (isOfficialGroup && fastEmoji && chatId !== this.buzonGroupId && !this.isGroup1ListingChat(chatId)) {
        this.safeReact(chatId, msg.key, fastEmoji, 'FAST-REACT');
      }
    }
    const lockKey = `${chatId}_${senderId}`;

    const previousLock = this.processingLocks.get(lockKey) || Promise.resolve();
    let resolveLock!: () => void;
    const currentLock = new Promise<void>(resolve => { resolveLock = resolve; });
    const chainedLock = previousLock.then(() => currentLock);
    this.processingLocks.set(lockKey, chainedLock);

    try {
      await previousLock;
      const realName = msg.pushName || `Asesor +${senderId.split('@')[0]}`;
      const bufferKey = `${chatId}_${senderId}`;

      const isMainGroup = chatId === this.targetGroupId;
      const textLower = bodyText.toLowerCase();

      const now = Date.now();
      const COOLDOWN_PERIOD = 5 * 60 * 1000; // 5 minutos

      let isBotAdmin = false;
      try {
        const metadata = await this.getCachedGroupMetadata(chatId);
        isBotAdmin = isBotGroupAdmin(metadata?.participants, this.sock?.user);
      } catch (_) { }

      // Modo Fantasma: sin amonestaciones por doble posteo.
      // Se registra el timestamp para uso interno pero sin bloquear el flujo.
      if (isBotAdmin) {
        this.lastGroupMessageTime.set(`${chatId}_${senderId}`, now);
      }

      let buffer = this.messageBuffers.get(bufferKey);
      const bufferTimeout = 3000; // 3 Segundos (Reacción rápida)

      const rawMsgInHandler = unwrapMessage(msg.message);
      const hasMediaInHandler = !!rawMsgInHandler?.imageMessage || !!rawMsgInHandler?.documentMessage || !!rawMsgInHandler?.videoMessage || !!rawMsgInHandler?.audioMessage;

      const msgEntry: BufferedMessage = {
        body: bodyText,
        hasMedia: hasMediaInHandler,
        imageBuffer: imageBufferImmediate,
        pdfBuffer: pdfBufferImmediate,
        pdfMimeType: pdfMimeTypeImmediate,
        flyerVisionData: flyerVisionData,
        originalMsg: msg,
        inboxReceipt,
      };

      if (buffer) {
        clearTimeout(buffer.timer);
        buffer.messages.push(msgEntry);
        buffer.timer = setTimeout(() => this.processGroupBuffer(bufferKey), bufferTimeout);
      } else {
        this.messageBuffers.set(bufferKey, {
          messages: [msgEntry],
          userName: realName,
          chatId,
          timer: setTimeout(() => this.processGroupBuffer(bufferKey), bufferTimeout)
        });
      }
    } finally {
      resolveLock();
      if (this.processingLocks.get(lockKey) === chainedLock) {
        this.processingLocks.delete(lockKey);
      }
    }
  }

  private isGroup1ListingChat(chatId: string): boolean {
    return chatId === this.targetGroupId || resolveOfficialVecyGroupKey(chatId) === "grupo1";
  }

  private async reactToGroupListing(chatId: string, key: proto.IMessageKey, result: JanIAResult, reason: string) {
    const official = this.isOfficialGroupJid(chatId);
    if (!official || this.isGroup1ListingChat(chatId)) {
      const emoji = getCapturedListingReaction(result);
      if (emoji) return this.safeReact(chatId, key, emoji, reason, true);
      if (!official || (result.classification !== "DATOS_INCOMPLETOS" && result.classification !== "VIOLACION_DE_NORMAS")) return;
    }

    const emoji = this.getReactionEmoji(result, official);
    if (emoji) await this.safeReact(chatId, key, emoji, reason);
  }

  private async safeReact(chatId: string, msgKey: proto.IMessageKey, emoji: string, reason: string = 'REACT', confirmedCapture = false) {
    if (!msgKey || !msgKey.id || !emoji || !this.sock) return;
    if (chatId.endsWith('@g.us') && !this.isOfficialGroupJid(chatId) &&
        !(confirmedCapture && isListingCaptureEmoji(emoji) && cleanJid(msgKey.remoteJid || '') === cleanJid(chatId))) {
      return;
    }

    const msgId = msgKey.id;
    const reactKey = `${chatId}_${msgId}`;

    // Deduplicación estricta por grupo y mensaje (${chatId}_${msgId}):
    // Garantiza que cada grupo reciba su reacción correspondiente (especialmente los grupos oficiales VECY),
    // pero evita colisiones o reenvíos repetitivos dentro del mismo grupo en menos de 60 segundos.
    const existing = this.reactedMessageIds.get(reactKey);
    if (existing && existing.emoji === emoji && (Date.now() - existing.time < 60000)) {
      console.log(`[JANIA-${reason}] ℹ️ Reacción ${emoji} ya entregada o en cola para ${reactKey}. Omitiendo duplicado.`);
      return;
    }

    // Registrar provisionalmente en memoria para evitar colisiones simultáneas
    this.reactedMessageIds.set(reactKey, { emoji, time: Date.now() });

    // Encolar de forma estrictamente secuencial con pacing seguro para blindar contra 'rate-overlimit' y desconexiones 408
    this.reactionQueue = this.reactionQueue.then(async () => {
      try {
        if (!this.sock || !this.isReady) {
          console.warn(`[JANIA-${reason}] ⚠️ Socket no disponible o reconectando. Omitiendo reacción ${emoji} a ${chatId}`);
          this.reactedMessageIds.delete(reactKey);
          return;
        }

        // Pacing seguro: garantizar mínimo 1200ms entre reacciones sucesivas de WhatsApp
        const now = Date.now();
        const elapsed = now - this.lastReactionTimestamp;
        if (elapsed < this.MIN_REACTION_INTERVAL_MS) {
          await new Promise(r => setTimeout(r, this.MIN_REACTION_INTERVAL_MS - elapsed));
        }

        console.log(`[JANIA-${reason}] 🎯 Despachando reacción ${emoji} a ${chatId} (Msg ID: ${msgId})...`);
        // Timeout de 25s para permitir cifrado/distribución inicial tras re-pairing en grupos masivos
        await Promise.race([
          this.sock.sendMessage(chatId, { react: { text: emoji, key: msgKey } }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout 25s reacción")), 25000))
        ]);
        this.lastReactionTimestamp = Date.now();
        this.reactionsDeliveredCount++;
        this.lastReactionDeliveredAt = this.lastReactionTimestamp;
        console.log(`[JANIA-${reason}] ✅ Reacción ${emoji} ENTREGADA NATIVAMENTE en WhatsApp`);

        if (this.reactedMessageIds.size > 1500) {
          const threshold = Date.now() - 120000;
          for (const [k, v] of this.reactedMessageIds.entries()) {
            if (v.time < threshold) this.reactedMessageIds.delete(k);
          }
        }
      } catch (err: any) {
        // 🛡️ Si falló la entrega, liberar de reactedMessageIds para permitir reintento de BUFFER-REACT
        this.reactedMessageIds.delete(reactKey);

        const errMsg = err?.message || String(err);
        if (errMsg.includes("Timeout")) {
          this.reactionsTimeoutCount++;
        } else {
          this.reactionsFailedCount++;
        }
        this.lastReactionError = `${new Date().toISOString()} ${errMsg.slice(0, 120)}`;
        const isNotAuth = errMsg.includes("not-authorized") || !this.isReady;
        if (isNotAuth) {
          console.warn(`[JANIA-${reason}] ⚠️ Reacción ${emoji} omitida por estado no autorizado o socket desconectado (${errMsg}).`);
          return;
        }

        // Manejo ágil y no bloqueante de fallos de sesión o participantes en grupos (v32.51)
        if (errMsg.includes("No open session")) {
          console.warn(`[JANIA-${reason}] ⚠️ Sesión cerrada detectada al reaccionar a ${chatId}. Forzando refresh Signal en background...`);
          if (msgKey.participant && typeof (this.sock as any)?.assertSessions === 'function') {
            (this.sock as any).assertSessions([msgKey.participant], true).catch(() => { });
          }
          return; // Liberar inmediatamente la cola secuencial sin trabar otros grupos
        }

        console.warn(`[JANIA-${reason}] ⚠️ Reacción ${emoji} a ${chatId} no pudo completarse (${errMsg}). Continuando cola.`);
      }
    }).catch(() => { });

    return this.reactionQueue;
  }

  private getReactionEmoji(result: any, isOfficialGroup: boolean = false): string | null {
    if (!result) return null;

    const data = result.extractedData || {};
    const textToCheck = `${data.rawText || ''} ${result.rawText || ''} ${data.name || ''}`.trim();
    if (isNonRealEstateText(textToCheck)) {
      return null;
    }

    const classification = (result.classification || '').toUpperCase();

    // ── PRIORIDAD 1: Si janIA.ts ya calculó el emoji correcto en base a transactionType ──
    if (result.reactionEmoji) {
      // 🚫 y ❓ JAMÁS se emiten en grupos externos (solo en los 3 grupos oficiales si aplica)
      if ((result.reactionEmoji === '🚫' || result.reactionEmoji === '❓') && !isOfficialGroup) return null;
      return result.reactionEmoji;
    }

    // ── PRIORIDAD 2: Derivar el emoji desde los datos extraídos (cuando no hay reactionEmoji en result) ──
    const txType = (data.transactionType || data.tipoNegocioDeseado || result.transactionType || '').toLowerCase();

    const isPermuta = txType.includes('permuta') || txType === 'venta_permuta' || txType === 'aporte';
    const isRent = txType.includes('arriendo') || txType === 'arriendo_temporal' || txType === 'arriendo_con_opcion_de_compra' || txType.includes('renta') || txType.includes('alquiler');

    // ── REGLA DOCTRINAL v23.0: MATRIZ DE 6 EMOJIS DE NEGOCIO ──
    const isProperty = classification === 'INMUEBLE' || classification.includes('INMUEBLE') || classification.includes('OFERTA');
    const isRequirement = classification === 'REQUERIMIENTO' || classification.includes('REQUERIMIENTO') || classification.includes('DEMANDA') || classification.includes('BUSQUEDA');

    if (isProperty || isRequirement) {
      if (isProperty) {
        if (isPermuta) return '🔀'; // Oferta con Permuta
        if (isRent) return '👌';    // Oferta Arriendo
        return '👍';                // Oferta Venta
      }
      if (isRequirement) {
        if (isPermuta) return '🔄'; // Demanda con Permuta
        if (isRent) return '✏️';    // Demanda Arriendo
        return '📝';                // Demanda Venta
      }
    }

    // ── PRIORIDAD 3: Respaldo para publicaciones inmobiliarias concisas (incluso si classification fue CONSULTA_GENERAL) ──
    const lowerRaw = textToCheck.toLowerCase();
    const hasPropType = /\b(?:casa|casas|apto|aptos|apartamento|apartamentos|bodega|bodegas|oficina|oficinas|lote|lotes|finca|fincas|local|locales|edificio|edificios|terreno|terrenos)\b/i.test(lowerRaw);
    const hasPermutaSignal = /\b(?:permuta|permuto|permutas|permutamos|se permuta|recibo menor|recibo vehiculo|recibo vehículo|recibe menor|pelo a pelo)\b/i.test(lowerRaw);
    const hasRentSignal = /\b(?:renta|arriendo|alquilo|alquiler|canon)\b/i.test(lowerRaw);
    const hasDemandSignal = /\b(?:busco|buscamos|se busca|se requiere|requiero|requerimiento|necesito|necesitamos|solicito|cliente busca)\b/i.test(lowerRaw);

    if (hasPropType || hasPermutaSignal) {
      if (hasDemandSignal) {
        if (hasPermutaSignal) return '🔄'; // Demanda con Permuta
        return hasRentSignal ? '✏️' : '📝'; // Demanda Arriendo / Venta
      } else {
        if (hasPermutaSignal) return '🔀'; // Oferta con Permuta
        return hasRentSignal ? '👌' : '👍'; // Oferta Arriendo / Venta
      }
    }

    // ── SOLO EN EL GRUPO OFICIAL 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴: Reacciones de moderación ──
    if (isOfficialGroup) {
      if (classification === 'VIOLACION_DE_NORMAS' || classification.includes('SPAM') || classification.includes('INFRACCION')) {
        return '🚫';
      }
      if (classification === 'DATOS_INCOMPLETOS') return '❓';
    }

    return null;
  }



  private rememberGroup1OriginalMsg(jids: Array<string | null | undefined>, msg: any): void {
    if (!msg?.key?.id) return;
    const now = Date.now();
    const keys = new Set<string>();
    for (const raw of jids) {
      if (!raw || typeof raw !== 'string') continue;
      const norm = cleanJid(raw);
      if (!norm) continue;
      keys.add(norm);
      const digits = norm.split('@')[0].split(':')[0].replace(/\D/g, '');
      if (digits.length >= 7) {
        keys.add(`d:${digits}`);
        if (digits.length >= 10 && digits.length <= 12) {
          keys.add(`t:${digits.slice(-10)}`);
        }
      }
    }
    if (keys.size === 0) return;
    for (const k of keys) {
      if (this.recentGroup1OriginalMsgBySender.size >= 300) {
        const oldest = this.recentGroup1OriginalMsgBySender.keys().next().value;
        if (oldest) this.recentGroup1OriginalMsgBySender.delete(oldest);
      }
      this.recentGroup1OriginalMsgBySender.set(k, { msg, ts: now });
    }
  }

  private async resolveGroup1MemberQuotedMsgFromDb(
    groupId: string,
    payload: {
      publisherJid?: string;
      memberListingSnippet?: string;
      memberQuotedMsgRef?: { waMessageId: string; participantJid?: string; snippet?: string };
    },
    participants?: any[],
  ): Promise<any | undefined> {
    if (payload.memberQuotedMsgRef?.waMessageId) {
      return {
        key: {
          remoteJid: groupId,
          fromMe: false,
          id: payload.memberQuotedMsgRef.waMessageId,
          participant: payload.memberQuotedMsgRef.participantJid || payload.publisherJid,
        },
        message: {
          conversation: String(payload.memberQuotedMsgRef.snippet || payload.memberListingSnippet || "").slice(0, 220),
        },
      };
    }
    if (process.env.NODE_ENV === "test" || !payload.publisherJid) return undefined;
    const db = await getDb();
    if (!db) return undefined;

    const cutoff = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({
        waMessageId: whatsappInboxMessages.waMessageId,
        senderJid: whatsappInboxMessages.senderJid,
        senderPhone: whatsappInboxMessages.senderPhone,
        body: whatsappInboxMessages.body,
      })
      .from(whatsappInboxMessages)
      .where(
        and(
          eq(whatsappInboxMessages.chatJid, groupId),
          eq(whatsappInboxMessages.direction, "inbound"),
          gte(whatsappInboxMessages.createdAt, cutoff),
        ),
      )
      .orderBy(desc(whatsappInboxMessages.createdAt))
      .limit(80);

    const targetDigits = new Set<string>();
    const addDigits = (raw?: string | null) => {
      if (!raw) return;
      const d = cleanJid(raw).split('@')[0].split(':')[0].replace(/\D/g, '');
      if (d.length >= 7) targetDigits.add(d);
      if (d.length >= 10 && d.length <= 12) targetDigits.add(d.slice(-10));
    };
    addDigits(payload.publisherJid);
    if (Array.isArray(participants)) {
      const pubDigits = cleanJid(payload.publisherJid).split('@')[0].split(':')[0].replace(/\D/g, '');
      for (const p of participants) {
        const cands = [p?.id, p?.lid, p?.phoneNumber].filter(Boolean) as string[];
        if (cands.some((c) => {
          const cd = cleanJid(c).split('@')[0].split(':')[0].replace(/\D/g, '');
          return Boolean(cd && (cd === pubDigits || (pubDigits.length >= 10 && pubDigits.length <= 12 && cd.length >= 10 && cd.length <= 12 && pubDigits.slice(-10) === cd.slice(-10))));
        })) {
          for (const c of cands) addDigits(c);
          break;
        }
      }
    }

    const authorMsgs = rows.filter((r) => {
      if (!r.waMessageId || !r.body) return false;
      const sd = r.senderJid ? cleanJid(r.senderJid).split('@')[0].split(':')[0].replace(/\D/g, '') : '';
      const pd = r.senderPhone ? r.senderPhone.replace(/\D/g, '') : '';
      return (
        (sd && (targetDigits.has(sd) || (sd.length >= 10 && sd.length <= 12 && targetDigits.has(sd.slice(-10))))) ||
        (pd && (targetDigits.has(pd) || (pd.length >= 10 && pd.length <= 12 && targetDigits.has(pd.slice(-10)))))
      );
    }).slice(0, 12);

    if (authorMsgs.length === 0) return undefined;

    const normTokens = (text: string) =>
      new Set(
        text
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .split(/\s+/)
          .filter((t) => t.length >= 4 && !["para", "busco", "apto", "casa", "venta", "arriendo", "metros", "banos", "aprox", "ppto", "admon", "con", "sin"].includes(t)),
      );

    const snippetTokens = normTokens(payload.memberListingSnippet || "");
    if (snippetTokens.size === 0) return undefined;

    let best: { msg: (typeof authorMsgs)[number]; overlap: number } | null = null;
    for (const msg of authorMsgs) {
      const msgTokens = normTokens(msg.body || "");
      let overlap = 0;
      for (const tok of snippetTokens) {
        if (msgTokens.has(tok)) overlap++;
      }
      if (overlap > 0 && (!best || overlap > best.overlap)) {
        best = { msg, overlap };
      }
    }
    const minRequired = authorMsgs.length === 1 && (best?.msg.body?.length || 0) >= 25 ? 1 : 2;
    if (!best || best.overlap < minRequired) return undefined;

    return {
      key: {
        remoteJid: groupId,
        fromMe: false,
        id: best.msg.waMessageId,
        participant: best.msg.senderJid || payload.publisherJid,
      },
      message: {
        conversation: String(best.msg.body || "").slice(0, 220),
      },
    };
  }

  private findRecentGroup1OriginalMsg(jids: Array<string | null | undefined>): any | undefined {
    const now = Date.now();
    const TTL_MS = 5 * 60 * 1000;
    for (const raw of jids) {
      if (!raw || typeof raw !== 'string') continue;
      const norm = cleanJid(raw);
      const digits = norm.split('@')[0].split(':')[0].replace(/\D/g, '');
      const candidates = [norm];
      if (digits.length >= 7) candidates.push(`d:${digits}`);
      if (digits.length >= 10 && digits.length <= 12) candidates.push(`t:${digits.slice(-10)}`);
      for (const c of candidates) {
        const entry = this.recentGroup1OriginalMsgBySender.get(c);
        if (!entry) continue;
        if (now - entry.ts <= TTL_MS && entry.msg?.key?.id) {
          return entry.msg;
        }
        this.recentGroup1OriginalMsgBySender.delete(c);
      }
    }
    return undefined;
  }

  private async processGroupBuffer(bufferKey: string) {
    const buffer = this.messageBuffers.get(bufferKey);
    if (!buffer) return;

    this.messageBuffers.delete(bufferKey);
    const senderId = bufferKey.split('_')[1];
    const chatId = buffer.chatId;
    const userName = buffer.userName;
    const isConsultationGroup = chatId === this.buzonGroupId || chatId === this.circuloGroupId
      || ['grupo2', 'grupo3'].includes(resolveOfficialVecyGroupKey(chatId) || '');
    if (isConsultationGroup) {
      const privateReply = getGroupConsultationRedirect({
        text: buffer.messages.map(message => message.body).filter(Boolean).join('\n'),
        hasDocument: buffer.messages.some(message => Boolean(unwrapMessage(message.originalMsg.message)?.documentMessage)),
        identifiersOnly: false,
      });
      if (privateReply) {
        if (!this.isGroupInManualTakeover(chatId)) {
          await this.queuedSend(chatId, privateReply, { allowGroupMessage: true });
        }
        return;
      }
    }
    let progressWrites = Promise.resolve();
    const recordProgress = (
      entries: BufferedMessage[],
      update: Parameters<typeof recordWhatsAppPublicationProgress>[2],
    ) => {
      const tracked = entries.filter(entry => entry.inboxReceipt && entry.originalMsg.key?.id);
      if (!tracked.length) return;
      progressWrites = progressWrites.then(() => Promise.all(tracked.map(entry => entry.inboxReceipt)))
        .then(async () => {
          const { recordWhatsAppPublicationProgress } = await import('./whatsappInboxService');
          await recordWhatsAppPublicationProgress(chatId, tracked.map(entry => entry.originalMsg.key.id!), update);
        })
        .catch(() => console.warn('[JanIA] No se pudo actualizar el seguimiento de una publicación.'));
    };
    const processTracked = async (
      entries: BufferedMessage[],
      run: (observe?: PublicationCaptureObserver) => Promise<JanIAResult>,
    ) => {
      if (!entries.some(entry => entry.inboxReceipt && entry.originalMsg.key?.id)) return run();
      const combined = entries.length > 1;
      const missingAttachments = entries.filter(entry => {
        const message = unwrapMessage(entry.originalMsg.message);
        return (message?.imageMessage || message?.documentMessage) && !entry.imageBuffer && !entry.pdfBuffer;
      }).length;
      recordProgress(entries, { processing: { status: "processing", combined } });
      try {
        const result = await run((kind, id, match) => recordProgress(entries, { listing: { kind, id }, match }));
        const processing: PublicationProcessing = {
          status: "reviewed",
          combined,
          missingAttachments,
          items: result.captureItems ?? [describePublicationCapture(result)],
        };
        recordProgress(entries, { processing });
        return result;
      } catch (error) {
        recordProgress(entries, { processing: { status: "error", combined } });
        throw error;
      }
    };

    let resolvedSenderId = senderId;
    if (senderId.endsWith('@lid') && this.sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const mappedPn = await this.sock.signalRepository.lidMapping.getPNForLID(senderId);
        if (mappedPn) {
          const cleanUser = mappedPn.split(':')[0].split('@')[0];
          resolvedSenderId = `${cleanUser}@s.whatsapp.net`;
          console.log(`[JANIA-MATCH] Resolviendo LID ${senderId} a PN ${resolvedSenderId}`);
        }
      } catch (err) {
        console.warn(`[JANIA-MATCH] No se pudo resolver PN para LID ${senderId}:`, err);
      }
    }

    console.log(`[JANIA-MATCH] Procesando buffer de ${buffer.messages.length} mensajes para ${resolvedSenderId} (Silencioso)...`);

    // Descarga de imágenes o documentos adjuntos (si no fueron pre-descargados al llegar)
    for (const bufferedMsg of buffer.messages) {
      const rawMsg = unwrapMessage(bufferedMsg.originalMsg.message);
      if (bufferedMsg.hasMedia && rawMsg?.imageMessage && !bufferedMsg.imageBuffer) {
        try {
          const mediaBuffer = await downloadMediaSafely(bufferedMsg.originalMsg as any, 'image');
          if (mediaBuffer) {
            bufferedMsg.imageBuffer = mediaBuffer.toString('base64');
          }
        } catch (e) {
          console.error('[JANIA-BUFFER] Error descargando imagen:', e);
        }
      }
      if (bufferedMsg.hasMedia && rawMsg?.documentMessage && !bufferedMsg.pdfBuffer && !bufferedMsg.imageBuffer) {
        try {
          const mediaBuffer = await downloadMediaSafely(bufferedMsg.originalMsg as any, 'document');
          if (mediaBuffer) {
            const docMime = (rawMsg.documentMessage.mimetype || 'application/pdf').toLowerCase();
            if (docMime.startsWith('image/')) {
              bufferedMsg.imageBuffer = mediaBuffer.toString('base64');
            } else {
              bufferedMsg.pdfBuffer = mediaBuffer.toString('base64');
              bufferedMsg.pdfMimeType = rawMsg.documentMessage.mimetype || 'application/pdf';
            }
          }
        } catch (e) {
          console.error('[JANIA-BUFFER] Error descargando documento:', e);
        }
      }
    }

    try {
      const distinctListings = buffer.messages.filter(m => {
        // ✅ FIX: Mensajes con imagen O con PDF adjunto siempre pasan
        // — JanIA los procesa con el extractor multimodal (visión / PDF parser)
        if (m.imageBuffer || m.pdfBuffer) return true;
        if (!m.body) return false;
        const clean = m.body.toLowerCase();
        const hasType = clean.includes("apto") || clean.includes("apartamento") || clean.includes("casa") || clean.includes("bodega") || clean.includes("oficina") || clean.includes("lote") || clean.includes("finca") || clean.includes("inmueble") || clean.includes("propiedad") || clean.includes("eds") || clean.includes("estacion") || clean.includes("local") || clean.includes("penthouse") || clean.includes("duplex") || clean.includes("dúplex") || clean.includes("alcoba") || clean.includes("alcobas") || clean.includes("hab") || clean.includes("habitacion") || clean.includes("habitación");
        const hasDetails = clean.includes("venta") || clean.includes("vendo") || clean.includes("vende") || clean.includes("arriendo") || clean.includes("arrienda") || clean.includes("alquilo") || clean.includes("alquila") || clean.includes("compra") || clean.includes("compran") || clean.includes("compro") || clean.includes("cliente") || clean.includes("clienta") || clean.includes("precio") || clean.includes("presupuesto") || clean.includes("millones") || clean.includes("millon") || clean.includes("millón") || clean.includes("mm") || clean.includes("$") || clean.includes("busco") || clean.includes("buscan") || clean.includes("necesito") || clean.includes("necesita") || clean.includes("requiero") || clean.includes("requiere") || clean.includes("requerimiento") || clean.includes("área") || clean.includes("area") || clean.includes("m2") || clean.includes("mts") || clean.includes("http");
        const isClientRequestPattern = /(?:cliente|clienta|comprador|compradora|varios\s+clientes|tengo\s+cliente)\s+(?:compra|compran|busca|buscan|requiere|necesita|solicita)/i.test(clean);
        return (hasType && hasDetails) || isClientRequestPattern;
      });

      const { processWhatsAppMessage, processConsultingMessage, processCirculoMessage } = await import('./janIA');

      if (distinctListings.length > 1 && chatId !== '120363417740040773@g.us' && chatId !== '120363403507276533@g.us') {
        console.log(`[JANIA-MATCH] Detectadas ${distinctListings.length} publicaciones independientes en el mismo minuto para ${resolvedSenderId}. Procesando cada una por separado...`);
        const groupName = await this.resolveGroupName(chatId);

        for (const bufferedMsg of buffer.messages) {
          // ✅ FIX: Permitir mensajes imagen-sola o pdf-solo (body vacío pero imageBuffer/pdfBuffer presente)
          const hasMediaOnly = (!!bufferedMsg.imageBuffer || !!bufferedMsg.pdfBuffer) && (!bufferedMsg.body || bufferedMsg.body.trim() === '');
          if (!bufferedMsg.body || bufferedMsg.body.trim() === '') {
            if (!hasMediaOnly) {
              recordProgress([bufferedMsg], { processing: { status: bufferedMsg.hasMedia ? "unavailable" : "ignored" } });
              continue;
            }
          }

          const bodyText = bufferedMsg.body || '';
          const urlMatch = bodyText.match(/https?:\/\/[^\s]+/g);
          const scrapedResults: any[] = [];
          if (urlMatch) {
            const urlsToScrape = urlMatch.slice(0, 2).filter(u => esDominioPermitido(u));
            if (urlsToScrape.length > 0) {
              try {
                const scrapePromises = urlsToScrape.map(u =>
                  Promise.race([
                    scrapePropertyLink(u),
                    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500))
                  ])
                );
                const settled = await Promise.allSettled(scrapePromises);
                for (const res of settled) {
                  if (res.status === 'fulfilled' && res.value) {
                    scrapedResults.push(res.value);
                  }
                }
              } catch (err) { }
            }
          }

          await this.logToDb(resolvedSenderId, 'user', bodyText || (bufferedMsg.pdfBuffer ? '[documento-pdf]' : '[imagen]'));

          if (chatId === this.targetGroupId || resolveOfficialVecyGroupKey(chatId) === 'grupo1') {
            this.rememberGroup1OriginalMsg(
              [resolvedSenderId, senderId, bufferedMsg.originalMsg?.key?.participant, (bufferedMsg.originalMsg?.key as any)?.participantPn],
              bufferedMsg.originalMsg,
            );
          }

          const result = await processTracked([bufferedMsg], observe => processWhatsAppMessage(
            bodyText,
            resolvedSenderId,
            userName,
            bufferedMsg.hasMedia,
            scrapedResults,
            undefined,
            bufferedMsg.imageBuffer,
            true,
            bufferedMsg.pdfBuffer,
            bufferedMsg.pdfMimeType,
            chatId,
            groupName,
            bufferedMsg.flyerVisionData,
            observe,
          ));

          if (result && bufferedMsg.originalMsg?.key) {
            void this.reactToGroupListing(chatId, bufferedMsg.originalMsg.key, result, 'MULTI-REACT');
          }
        }
        return;
      }

      const fullText = buffer.messages.map(m => m.body).filter(Boolean).join('\n\n');
      const hasMedia = buffer.messages.some(m => m.hasMedia);
      const imageMsg = buffer.messages.find(m => m.imageBuffer);
      const pdfMsg = buffer.messages.find(m => m.pdfBuffer);
      const isAudioPTT = buffer.messages.some(m => !!m.originalMsg?.message?.audioMessage);

      // ✅ FIX v26.0: Si el mensaje es solo imagen o solo PDF (sin texto), igual debe procesarse
      if (!fullText.trim() && !imageMsg?.imageBuffer && !pdfMsg?.pdfBuffer && !isAudioPTT) {
        console.log(`[JANIA-MATCH] Buffer vacío sin imagen/PDF/audio para ${resolvedSenderId}. Omitiendo.`);
        for (const entry of buffer.messages) {
          recordProgress([entry], { processing: { status: entry.hasMedia ? "unavailable" : "ignored" } });
        }
        return;
      }

      // Scraping de enlaces con ejecución paralela rápida no bloqueante
      const urlMatch = fullText.match(/https?:\/\/[^\s]+/g);
      const scrapedResults: any[] = [];
      if (urlMatch) {
        const urlsToScrape = urlMatch.slice(0, 2).filter(u => esDominioPermitido(u));
        if (urlsToScrape.length > 0) {
          try {
            const scrapePromises = urlsToScrape.map(u =>
              Promise.race([
                scrapePropertyLink(u),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500))
              ])
            );
            const settled = await Promise.allSettled(scrapePromises);
            for (const res of settled) {
              if (res.status === 'fulfilled' && res.value) {
                scrapedResults.push(res.value);
              }
            }
          } catch (err: any) {
            console.error(`[SCRAPING-BUFFER] Error al raspar URLs:`, err?.message || err);
          }
        }
      }

      // Guardar logs en BD
      await this.logToDb(resolvedSenderId, 'user', fullText || (pdfMsg ? '[documento-pdf]' : '[imagen]'));

      const { sendAdminNotification } = await import('./whatsapp-utils');

      // Procesar mediante JanIA (guardará en DB de forma automática)
      let result;
      if (chatId === '120363417740040773@g.us') {
        result = await processConsultingMessage(
          fullText,
          resolvedSenderId,
          userName,
          imageMsg?.imageBuffer,
          pdfMsg?.pdfBuffer,
          pdfMsg?.pdfMimeType,
          isAudioPTT ? ('mock-audio:' + fullText) : undefined
        );
      } else if (chatId === '120363403507276533@g.us') {
        result = await processCirculoMessage(
          fullText,
          resolvedSenderId,
          userName,
          imageMsg?.imageBuffer,
          pdfMsg?.pdfBuffer,
          pdfMsg?.pdfMimeType
        );
      } else {
        const groupName = await this.resolveGroupName(chatId);

        if (isBlacklistedGroup(groupName, chatId)) {
          console.log(`[JANIA-MATCH] 🚫 Grupo '${groupName}' (${chatId}) en lista negra. Descartando buffer por completo.`);
          return;
        }
        if (chatId === this.targetGroupId || resolveOfficialVecyGroupKey(chatId) === 'grupo1') {
          const lastBufferedMsg = buffer.messages[buffer.messages.length - 1]?.originalMsg;
          this.rememberGroup1OriginalMsg(
            [resolvedSenderId, senderId, lastBufferedMsg?.key?.participant, (lastBufferedMsg?.key as any)?.participantPn],
            lastBufferedMsg,
          );
        }
        const contributing = buffer.messages.filter(entry =>
          entry.body.trim() || entry === imageMsg || entry === pdfMsg
        );
        for (const entry of buffer.messages) {
          if (!contributing.includes(entry)) {
            recordProgress([entry], { processing: { status: entry.hasMedia ? "unavailable" : "ignored" } });
          }
        }
        result = await processTracked(contributing, observe => processWhatsAppMessage(
          fullText,
          resolvedSenderId,
          userName,
          hasMedia,
          scrapedResults,
          undefined,
          imageMsg?.imageBuffer,
          true,
          pdfMsg?.pdfBuffer,
          pdfMsg?.pdfMimeType,
          chatId,
          groupName,
          imageMsg?.flyerVisionData || buffer.messages.find(m => m.flyerVisionData)?.flyerVisionData,
          observe,
        ));
      }

      if (result?.privateConsultationRedirect && isConsultationGroup) {
        if (!this.isGroupInManualTakeover(chatId)) {
          await this.queuedSend(chatId, result.response, { allowGroupMessage: true });
        }
        return;
      }
      const isOfficialGroup = this.isOfficialGroupJid(chatId);
      const original = (imageMsg || pdfMsg || buffer.messages[buffer.messages.length - 1])?.originalMsg;
      if (result && original?.key) {
        void this.reactToGroupListing(chatId, original.key, result, 'BUFFER-REACT');
      }

      // --- MODO SILENCIOSO TOTAL GRUPAL BAILEYS ---
      // No se envían respuestas textuales ni advertencias en grupos a menos que seamos ADMINISTRADOR y sea una INFRACCIÓN.
      if (result) {
        const isWarning = result.classification === "DATOS_INCOMPLETOS" || result.classification === "VIOLACION_DE_NORMAS";

        let isBotAdmin = false;
        try {
          const metadata = await this.getCachedGroupMetadata(chatId);
          isBotAdmin = isBotGroupAdmin(metadata?.participants, this.sock?.user);
        } catch (_) { }

        if (!isWarning) {
          const isConsultation = result.classification === "CONSULTA_GENERAL" || result.classification === "RESPUESTA_A_PREGUNTA_IA" || result.classification === "ANALISIS_DE_MERCADO";

          if (isConsultation) {
            console.log(`[JANIA-MATCH] Consulta general de ${senderId} en ${chatId} procesada en silencio.`);
          } else {
            // Inmueble o Requerimiento exitoso -> reportar match si existe
            if (result.response && result.response.trim() !== "") {
              console.log(`[JANIA-MATCH] Match detectado silenciosamente. Alertas enviadas al administrador.`);
              await sendAdminNotification(`🎯 *[MATCH DETECTADO]*\n\n${result.response}`);
              await this.logToDb(senderId, 'janIA', `[SILENT-MATCH] ${result.response}`);
            }
          }
        } else {
          const isOfficial = chatId === this.targetGroupId || chatId === this.buzonGroupId || chatId === this.circuloGroupId;
          const lastMsg = buffer.messages[buffer.messages.length - 1]?.originalMsg;
          const bufferParticipantJid = cleanJid((lastMsg?.key as any)?.participant || senderId);
          const isFounderBuffer =
            isEduardoOrJani(senderId) ||
            isEduardoOrJani(resolvedSenderId) ||
            isEduardoOrJani(bufferParticipantJid) ||
            isSenderGroupAdmin(
              (await this.getCachedGroupMetadata(chatId).catch(() => null))?.participants,
              senderId,
              resolvedSenderId,
              bufferParticipantJid,
            );

          // Si el usuario cometió una infracción o publicó en grupo equivocado en un grupo oficial (1, 2 o 3)
          if (result.classification === "VIOLACION_DE_NORMAS" && isOfficial && !isFounderBuffer) {
            if ((result as any).silentDelete === true) {
              console.log(`[GROUP-MODERATION-SILENT-DELETE] 🔇 Eliminando silenciosamente desde buffer en ${chatId}.`);
              if (lastMsg?.key?.id && (isBotAdmin || isOfficial)) {
                await this.deleteGroupMessageAsAdmin(chatId, lastMsg.key, bufferParticipantJid, 800);
              }
            } else {
              if (lastMsg && lastMsg.key && lastMsg.key.id && !lastMsg.key.fromMe) {
                // 1. Reaccionar PRIMERO con 🚫 en los grupos oficiales
                await this.safeReact(chatId, lastMsg.key, '🚫', 'WARNING-REACT');
              }
              if (result.response && result.response.trim() !== "") {
                const { mentionText } = buildBlueMentionTag(bufferParticipantJid, userName);
                const textToDeliver = result.response.includes(mentionText)
                  ? result.response
                  : `${mentionText}\n${result.response}`;
                // 2. Enviar el texto cordial de advertencia y redirección citando el mensaje con etiqueta @ azul
                await this.queuedSend(chatId, textToDeliver, {
                  mentions: [bufferParticipantJid],
                  quoted: lastMsg,
                  allowGroupMessage: true,
                });
                await this.logToDb(chatId, 'janIA', `[GROUP-WARNING] ${textToDeliver}`);
              }
              // 3. Si ocurrió en cualquier grupo oficial (1, 2 o 3), eliminar el mensaje indebido de inmediato como administradora (soporte LID)
              if (lastMsg?.key?.id && (isBotAdmin || isOfficial)) {
                await this.deleteGroupMessageAsAdmin(chatId, lastMsg.key, bufferParticipantJid, 1200);
              }
            }
          }
        }

        // Alertas de matches adicionales (derivadas a administración en vez de DMs de usuario)
        if (result.extraDMs && result.extraDMs.length > 0) {
          for (const dm of result.extraDMs) {
            if (!dm.jid || !dm.jid.includes('@') || dm.jid.split('@')[0].length < 5) continue;
            console.log(`[JANIA-MATCH] [Stealth] Derivando notificación de Match adicional para ${dm.jid} a alertas de administrador.`);
            await sendAdminNotification(dm.message);
          }
        }
      }

      // ACTIVAR COOLDOWN DE 5 MINUTOS (solo en grupo principal)
      const isMainGroup = chatId === this.targetGroupId;
      if (isMainGroup) {
        const cooldownKeyFinal = `${chatId}_${senderId}`;
        this.loadCooldowns();
        this.cooldownMap.set(cooldownKeyFinal, {
          lastBlockProcessedAt: Date.now(),
          warningSent: false
        });
        this.saveCooldowns();
      }

    } catch (err) {
      console.error('[JANIA-MATCH] Error procesando buffer de grupo silencioso:', err);
    }
  }

  // --- LOGÍSTICA DE BD ---
  private async logToDb(senderId: string, role: 'user' | 'janIA', content: string) {
    try {
      const db = await getDb();
      if (!db) return;

      let conv = await db.select().from(conversations).where(eq(conversations.sessionId, senderId)).limit(1);
      let conversationId: number;

      if (conv.length === 0) {
        const [newConv] = await db.insert(conversations).values({
          sessionId: senderId,
          status: "active",
          lastMessage: content.slice(0, 150)
        }).returning();
        conversationId = newConv.id;
      } else {
        conversationId = conv[0].id;
        await db.update(conversations).set({
          lastMessage: content.slice(0, 150),
          updatedAt: new Date()
        }).where(eq(conversations.id, conversationId));
      }

      await db.insert(dbMessages).values({
        conversationId,
        role,
        content,
        messageType: "text"
      });
    } catch (e) {
      console.error("[JANIA-MATCH] Error al registrar logs en BD:", e);
    }
  }

  private async handlePrivateDmConversation(msg: proto.IWebMessageInfo, senderId: string, rawPhone: string, bodyText: string) {
    try {
      const realName = msg.pushName || `Asesor +${rawPhone}`;

      // ⚖️ INTERCEPTOR ADMIN: LIQUIDACIÓN DE GASTOS NOTARIALES Y ASESORÍA DE FIGURAS JURÍDICAS (v32.74)
      const { executeNotarialAssistanceFromWhatsApp, hasPendingNotarialSession } = await import('./notarialExpenseService');
      const isNotarialReq =
        (senderId && hasPendingNotarialSession(senderId)) ||
        /(?:gastos?\s*notariales?|derechos?\s*notariales?|escrituraci[oó]n|registro\s*y\s*notar[ií]a|liquidaci[oó]n\s*notarial|impuesto\s*de\s*registro|beneficencia|retenci[oó]n\s*en\s*la\s*fuente|firmar\s*promesa|promesa\s*de\s*compraventa|voy\s*(?:para|a)\s*(?:la\s*)?notar[ií]a|afectaci[oó]n\s*(?:a\s*)?vivienda\s*familiar|afectaci[oó]n\s*familiar|sin\s*afectaci[oó]n|patrimonio\s*de\s*familia|patrimonio\s*cultural|inter[eé]s\s*cultural|bien\s*de\s*inter[eé]s|anotaci[oó]n\s*diferente)/i.test(bodyText);

      if (isNotarialReq) {
        try {
          await this.sendPresenceSafe('composing', senderId);
          await this.sock.sendMessage(senderId, { react: { text: '⚖️', key: msg.key } }).catch(() => { });
        } catch (_) { }
        const notarialCheck = await executeNotarialAssistanceFromWhatsApp(bodyText, senderId, true);
        if (notarialCheck.isNotarialRequest && notarialCheck.reportText) {
          await this.queuedSend(senderId, notarialCheck.reportText, { allowDirectMessage: true });
          await this.logToDb(senderId, 'janIA', notarialCheck.reportText);
          await this.sendPresenceSafe('paused', senderId);
          return;
        }
      }

      // 🏛️ INTERCEPTOR ADMIN: ASISTENCIA PAZ Y SALVO IDU BOGOTÁ (VALORIZACIÓN)
      const isIduReq = bodyText.toLowerCase().includes('idu') || bodyText.toLowerCase().includes('valorizacion') || bodyText.toLowerCase().includes('valorización');
      if (isIduReq) {
        const { executeIduAssistanceFromWhatsApp } = await import('./iduValorizacionService');
        try {
          await this.sendPresenceSafe('composing', senderId);
          await this.sock.sendMessage(senderId, { react: { text: '⏳', key: msg.key } }).catch(() => { });
        } catch (_) { }
        const iduCheck = await executeIduAssistanceFromWhatsApp(bodyText, senderId, true);
        if (iduCheck.isIduRequest && iduCheck.reportText) {
          if (iduCheck.pdfBuffer) {
            await this.queuedSend(senderId, {
              document: iduCheck.pdfBuffer,
              mimetype: 'application/pdf',
              fileName: iduCheck.pdfFileName || `Paz_y_Salvo_IDU_${iduCheck.chip}_2026.pdf`,
              caption: iduCheck.reportText
            }, { quoted: msg, allowDirectMessage: true });
            await this.sock.sendMessage(senderId, { react: { text: '📄', key: msg.key } }).catch(() => { });
          } else {
            await this.queuedSend(senderId, iduCheck.reportText, { quoted: msg, allowDirectMessage: true });
          }
          await this.logToDb(senderId, 'janIA', iduCheck.reportText);
          await this.sendPresenceSafe('paused', senderId);
          return;
        }
      }

      // 🏛️ INTERCEPTOR ADMIN: ASISTENCIA PREDIAL BOGOTÁ — VA PRIMERO (prioridad sobre verificación de cédula)
      const { executePredialAssistanceFromWhatsApp } = await import('./predialService');
      try {
        await this.sendPresenceSafe('composing', senderId);
        if (bodyText.toLowerCase().includes('predial') || bodyText.toLowerCase().includes('chip')) {
          await this.sock.sendMessage(senderId, { react: { text: '⏳', key: msg.key } }).catch(() => { });
        }
      } catch (_) { }
      const predialCheck = await executePredialAssistanceFromWhatsApp(bodyText, senderId, true);
      if (predialCheck.isPredialRequest && predialCheck.reportText) {
        if (predialCheck.pdfBuffer) {
          await this.queuedSend(senderId, {
            document: predialCheck.pdfBuffer,
            mimetype: 'application/pdf',
            fileName: predialCheck.pdfFileName || `Factura_Predial_${predialCheck.chip}_2026.pdf`,
            caption: predialCheck.reportText
          }, { quoted: msg, allowDirectMessage: true });
          await this.sock.sendMessage(senderId, { react: { text: '📄', key: msg.key } }).catch(() => { });
        } else {
          await this.queuedSend(senderId, predialCheck.reportText, { quoted: msg, allowDirectMessage: true });
        }
        await this.logToDb(senderId, 'janIA', predialCheck.reportText);
        await this.sendPresenceSafe('paused', senderId);
        return;
      }

      // 🛡️ INTERCEPTOR ADMIN: VERIFICACIÓN OFICIAL DE CÉDULA (2CAPTCHA + POLICÍA NACIONAL)
      const { executeIdentityVerificationFromWhatsApp } = await import('./identityVerificationService');
      try {
        await this.sendPresenceSafe('composing', senderId);
      } catch (_) { }
      const idCheck = await executeIdentityVerificationFromWhatsApp(bodyText, true, senderId);
      if (idCheck.isVerificationRequest && idCheck.reportText) {
        await this.queuedSend(senderId, idCheck.reportText, { quoted: msg, allowDirectMessage: true });
        await this.logToDb(senderId, 'janIA', idCheck.reportText);
        if (idCheck.followUpQuestionText) {
          await new Promise(r => setTimeout(r, 900));
          await this.queuedSend(senderId, idCheck.followUpQuestionText, { allowDirectMessage: true });
          await this.logToDb(senderId, 'janIA', idCheck.followUpQuestionText);
        }
        await this.sendPresenceSafe('paused', senderId);
        return;
      }

      // Si no es verificación de cédula ni predial, guardar silencio absoluto (cero audios o textos automáticos no solicitados)
      return;
    } catch (err) {
      console.error('[JANIA-MATCH] Error en handlePrivateDmConversation:', err);
    }
  }

  private async handleRedirectText(msg: proto.IWebMessageInfo, senderId: string, rawPhone: string) {
    try {
      const realName = msg.pushName || `Asesor +${rawPhone}`;
      const firstName = extractFirstName(realName);
      await this.sendPresenceSafe('composing', senderId);
      await delay(2000);

      const redirectMsg =
        `Hola ${firstName} 👋😊. Si tienes dudas, inquietudes o quieres consultarme algo (sea por escrito o por notas de voz), puedes hacerlo directamente por aquí en este chat privado para atenderte de forma personalizada, o si lo prefieres, interactuar en nuestros grupos oficiales de WhatsApp:\n\n` +
        `Mis grupos oficiales:\n\n` +
        `1️⃣ *Para publicar tus OFERTAS y DEMANDAS:* ${VECY_OFFICIAL_GROUPS.grupo1.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n\n` +
        `2️⃣ *Para consultas públicas, tips y debates inmobiliarios:* ${VECY_OFFICIAL_GROUPS.grupo2.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n\n` +
        `3️⃣ *Para conocer el proyecto, foros y alianzas:* ${VECY_OFFICIAL_GROUPS.grupo3.name}\n🔗 Enlace: ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n\n` +
        `¡Allí te atenderé con todo el gusto! 🚀`;

      await this.queuedSend(senderId, redirectMsg, { quoted: msg });
      await this.logToDb(senderId, 'janIA', redirectMsg);
      await this.sendPresenceSafe('paused', senderId);
    } catch (err) {
      console.error('[JANIA-MATCH] Error al enviar mensaje de redirección de DM privado:', err);
    }
  }


  private async processMatchConfirmation(senderId: string, matchId: number, decision: string) {
    try {
      const db = await getDb();
      if (!db) {
        await this.queuedSend(senderId, "⚠️ El sistema de base de datos no está disponible en este momento. Inténtalo más tarde.");
        return;
      }

      // 1. Buscar el match
      const [match] = await db.select().from(propertyMatches).where(eq(propertyMatches.id, matchId)).limit(1);
      if (!match) {
        await this.queuedSend(senderId, `⚠️ No encontré ninguna coincidencia registrada con el código *#M${matchId}*. Por favor verifica el número.`);
        return;
      }

      // 2. Buscar propiedad y requerimiento asociados
      const [prop] = await db.select().from(properties).where(eq(properties.id, match.propertyId)).limit(1);
      const [req] = await db.select().from(requirements).where(eq(requirements.id, match.requirementId)).limit(1);

      if (!prop || !req) {
        await this.queuedSend(senderId, "⚠️ Hubo un problema al recuperar los detalles de esta coincidencia.");
        return;
      }

      const senderPhone = senderId.split('@')[0];
      const ownerPhone = prop.idUsuarioWhatsapp || '';
      const seekerPhone = req.idUsuarioWhatsapp || '';

      const isOwner = senderPhone === ownerPhone.split('@')[0];
      const isSeeker = senderPhone === seekerPhone.split('@')[0];

      if (!isOwner && !isSeeker) {
        await this.queuedSend(senderId, "⚠️ No estás autorizado para confirmar esta coincidencia.");
        return;
      }

      if (decision === 'no') {
        // Cancelar el match
        await db.update(propertyMatches).set({ status: 'rejected' }).where(eq(propertyMatches.id, matchId));
        await this.queuedSend(senderId, `Entendido. He marcado la coincidencia *#M${matchId}* como cancelada. No se compartirán tus datos de contacto.`);
        await this.logToDb(senderId, 'janIA', `[Match-Rejected] Match #M${matchId} rechazado por el usuario.`);

        return;
      }

      // Si es SÍ
      let updateFields: any = {};
      if (isOwner) {
        updateFields.ownerConfirmed = true;
      }
      if (isSeeker) {
        updateFields.seekerConfirmed = true;
      }

      await db.update(propertyMatches).set(updateFields).where(eq(propertyMatches.id, matchId));

      // Obtener el match actualizado
      const [updatedMatch] = await db.select().from(propertyMatches).where(eq(propertyMatches.id, matchId)).limit(1);

      if (updatedMatch.ownerConfirmed && updatedMatch.seekerConfirmed) {
        // Ambas partes confirmaron
        await db.update(propertyMatches).set({ status: 'interested' }).where(eq(propertyMatches.id, matchId));

      }
      await this.queuedSend(senderId, "Registré tu interés. Comparte el código con Jani o Eduardo en la línea oficial de VECY (+57 316 656 9719) para que revisen el caso.");
      await this.logToDb(senderId, 'janIA', `[Match-Confirmed] Interés registrado para #M${matchId}.`);
    } catch (err: any) {
      console.error(`[JANIA-MATCH] Error procesando confirmación para coincidencia #${matchId}:`, err);
      await this.queuedSend(senderId, "⚠️ Ocurrió un error interno al procesar tu confirmación.");
    }
  }

  public async queuedSend(chatId: string, content: any, options: any = {}) {
    outgoingQueue = outgoingQueue.then(async () => {
      try {
        if (!this.sock) {
          throw new Error("Cliente Baileys no inicializado");
        }

        let targetJid = chatId;
        if (targetJid.endsWith('@c.us')) {
          targetJid = targetJid.replace('@c.us', '@s.whatsapp.net');
        }

        if (targetJid.endsWith('@g.us') && !this.isOfficialGroupJid(targetJid)) {
          const manuallyConfirmed = options.sentByAdmin === true && options.allowExternalGroup === true;
          if (!manuallyConfirmed) {
            console.log(`[JANIA-MATCH-SHIELD] Bloqueado envío de mensaje a grupo no autorizado (Modo Ingesta Fantasma): ${targetJid}`);
            return;
          }
        }

        // Failsafe de DM: Impedir el envío de cualquier mensaje directo a usuarios que no sean administradores ni broker oficial, salvo transaccionales autorizados
        if (targetJid.endsWith('@s.whatsapp.net')) {
          const rawPhone = targetJid.split('@')[0];
          const ADMIN_PHONE = process.env.ADMIN_PHONE || "573192919978";
          const BROKER_OFFICIAL_PHONE = "573166569719";
          const isAuthorizedStaff = rawPhone === "573192919978" ||
            rawPhone === BROKER_OFFICIAL_PHONE ||
            rawPhone.includes(ADMIN_PHONE);
          const isTransactionalAllowed = options.allowDirectMessage === true || options.isTransactionalNotification === true;

          if (!isAuthorizedStaff && !isTransactionalAllowed) {
            console.log(`[JANIA-ANTI-BAN-SHIELD] 🛡️ Bloqueado envío de mensaje directo (DM) a usuario no administrador (${targetJid}). Prohibición absoluta de DMs a terceros.`);
            return;
          }
        }

        let messagePayload: any = {};

        // Si es un string
        if (typeof content === 'string') {
          const sanitizedText = sanitizeResponseMarkdown(content);
          const rawText = sanitizedText.trim();
          if (
            !targetJid.endsWith('@newsletter') &&
            (rawText.endsWith('@lid') || rawText.endsWith('@s.whatsapp.net') || /^\+?\d{9,18}$/.test(rawText))
          ) {
            console.error(`[JANIA-MATCH] [CENTINELA] Detectado intento de enviar mensaje de texto que es un identificador raw ("${rawText}"). Bloqueando despacho erróneo.`);
            return null;
          }
          messagePayload = { text: sanitizedText };
          if (options.mentions) {
            messagePayload.mentions = options.mentions;
          }
        }
        // Si ya es un payload directo de Baileys
        else if (content && (content.text || content.audio || content.image || content.video || content.document || content.sticker || content.location || content.contacts || content.poll || content.event)) {
          messagePayload = content;
          if (typeof messagePayload.text === 'string') {
            messagePayload.text = sanitizeResponseMarkdown(messagePayload.text);
          }
          if (typeof messagePayload.caption === 'string') {
            messagePayload.caption = sanitizeResponseMarkdown(messagePayload.caption);
          }
          if (options.mentions) {
            messagePayload.mentions = options.mentions;
          }
        }

        // 📣 Soporte @todos (mentionAll) en grupos cuando JanIA envía comunicados generales como administradora
        if (options.mentionAll === true && targetJid.endsWith('@g.us')) {
          try {
            const groupMetaAll = await this.getCachedGroupMetadata(targetJid);
            const allParticipantJids = buildGroupAllMentions(groupMetaAll?.participants, [
              this.sock?.user?.id || '',
              this.sock?.user?.lid || '',
            ]);
            if (allParticipantJids.length > 0) {
              const merged = Array.from(new Set([...(messagePayload.mentions || []), ...allParticipantJids]));
              messagePayload.mentions = merged;
            }
            if (typeof messagePayload.text === 'string' && !/@todos\b|@all\b/i.test(messagePayload.text)) {
              messagePayload.text = `@todos\n\n${messagePayload.text}`;
            } else if (typeof messagePayload.caption === 'string' && !/@todos\b|@all\b/i.test(messagePayload.caption)) {
              messagePayload.caption = `@todos\n\n${messagePayload.caption}`;
            }
          } catch (_) { }
        }
        // Si es un objeto de tipo MessageMedia (de whatsapp-web.js)
        else if (content && content.data && content.mimetype) {
          const buffer = Buffer.from(content.data, 'base64');
          if (content.mimetype.startsWith('audio/')) {
            messagePayload = {
              audio: buffer,
              mimetype: content.mimetype,
              ptt: options.sendAudioAsVoice || false
            };
          } else if (content.mimetype.startsWith('image/')) {
            messagePayload = {
              image: buffer,
              mimetype: content.mimetype
            };
          } else {
            messagePayload = {
              document: buffer,
              mimetype: content.mimetype,
              fileName: content.filename || 'archivo'
            };
          }
        }

        const isNewsletter = targetJid.endsWith('@newsletter');
        const sendOptions: any = {};
        if (options.quoted && !isNewsletter) {
          sendOptions.quoted = options.quoted;
        }

        // ── CANALES / NEWSLETTERS DE WHATSAPP ──
        // Baileys maneja nativamente los headers multimedia para newsletters.
        // Los canales NO admiten ptt: true (notas de voz PTT), se despachan como audio estándar.
        if (isNewsletter && messagePayload.audio) {
          messagePayload.ptt = false;
        }

        // ── ESCUDO DE SIMULACIÓN HUMANA (Human-Like Delay & Presence Updates v34.32) ──
        let usedActivePresence = false;
        if (!isNewsletter) {
          const textContent = messagePayload.text || messagePayload.caption;
          if (options.skipDelay) {
            await delay(250);
          } else if (textContent && typeof textContent === 'string') {
            try {
              usedActivePresence = true;
              await this.sendPresenceSafe('composing', targetJid);
              const typingDelay = Math.min(2500, Math.max(1200, textContent.length * 15));
              await delay(typingDelay);
            } catch (_) { }
          } else if (messagePayload.audio) {
            try {
              usedActivePresence = true;
              await this.sendPresenceSafe('recording', targetJid);
              const recordingDelay = Math.min(3000, Math.max(1500, (options.voiceLength || 2) * 200));
              await delay(recordingDelay);
            } catch (_) { }
          }
        } else {
          // Espaciado seguro para canales para garantizar orden y procesamiento CDN
          await delay(2000);
        }

        let sent;
        try {
          sent = await this.sock.sendMessage(targetJid, messagePayload, sendOptions);
        } catch (sendErr: any) {
          if (sendOptions.quoted) {
            console.warn(`[JANIA-MATCH] Reintentando despacho a ${targetJid} sin parámetro quoted (${sendErr?.message})...`);
            delete sendOptions.quoted;
            sent = await this.sock.sendMessage(targetJid, messagePayload, sendOptions);
          } else {
            throw sendErr;
          }
        } finally {
          if (usedActivePresence && !isNewsletter) {
            await this.sendPresenceSafe('paused', targetJid).catch(() => {});
          }
        }
        if (sent && sent.key && sent.key.id) {
          this.botSentMessageIds.add(sent.key.id);
          if (sent.message) {
            this.saveMessageToStore(sent.key.id, sent.message);
          }
          if (!isNewsletter) {
            const outBody =
              typeof messagePayload.text === 'string'
                ? messagePayload.text
                : typeof messagePayload.caption === 'string'
                  ? messagePayload.caption
                  : messagePayload.audio
                    ? '[Nota de Voz JanIA]'
                    : messagePayload.document
                      ? `[Documento: ${messagePayload.fileName || 'archivo'}]`
                      : messagePayload.image
                        ? '[Imagen]'
                        : '';
            const outType = messagePayload.audio
              ? 'audio'
              : messagePayload.document
                ? 'document'
                : messagePayload.image
                  ? 'image'
                  : 'text';
            if (outBody) {
              void import('./whatsappInboxService')
                .then(({ recordOutboundWhatsAppInboxMessage }) =>
                  recordOutboundWhatsAppInboxMessage({
                    chatJid: targetJid,
                    waMessageId: sent.key.id,
                    direction: options.sentByAdmin ? 'outbound_admin' : 'outbound_bot',
                    messageType: outType,
                    body: outBody,
                    hasMedia: Boolean(messagePayload.audio || messagePayload.document || messagePayload.image),
                    sentByAdminEmail: options.sentByAdminEmail || null,
                  }),
                )
                .catch(() => {});
            }
          }
        }
        await delay(1000);
        return sent || null;
      } catch (err: any) {
        console.error('[JANIA-MATCH] Error en despacho de mensaje Baileys:', err.message || err);
        return null;
      }
    });
    return outgoingQueue;
  }

  /**
   * Envía un mensaje de texto directo a un número o JID específico,
   * normalizando celulares colombianos, resolviendo prioritariamente el hilo @lid activo
   * (para garantizar visibilidad inmediata sin "🕒 Esperando el mensaje" tanto en el móvil
   * del destinatario como en el WhatsApp Web de JanIA) y habilitando el flag allowDirectMessage.
   */
  public async sendDirectMessage(targetPhoneOrJid: string, content: any, options: any = {}) {
    if (
      targetPhoneOrJid.endsWith('@lid') ||
      targetPhoneOrJid.endsWith('@g.us') ||
      targetPhoneOrJid.endsWith('@newsletter')
    ) {
      return this.queuedSend(targetPhoneOrJid, content, { allowDirectMessage: true, ...options });
    }

    let clean = (targetPhoneOrJid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    if (clean.length === 10 && clean.startsWith('3')) {
      clean = '57' + clean;
    }
    const pnJid = `${clean}@s.whatsapp.net`;

    let resolvedLid = this.resolveLidForPhone(clean);
    if (!resolvedLid && this.sock && this.isReady && typeof this.sock.onWhatsApp === 'function') {
      try {
        const onWaRes: any = await Promise.race([
          this.sock.onWhatsApp(pnJid),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 3000))
        ]);
        if (Array.isArray(onWaRes) && onWaRes[0]?.lid) {
          this.registerPhoneLidMapping(clean, onWaRes[0].lid);
          resolvedLid = this.resolveLidForPhone(clean);
        }
      } catch (_) { }
    }

    if (resolvedLid && !options.forcePn && !options.forcePnJid) {
      console.log(`[JANIA-MATCH] [DirectMsg] Enrutando mensaje para +${clean} vía hilo LID activo (${resolvedLid})...`);
      const sentViaLid = await this.queuedSend(resolvedLid, content, { allowDirectMessage: true, ...options });
      if (sentViaLid) {
        return sentViaLid;
      }
      console.warn(`[JANIA-MATCH] [DirectMsg] Fallback de ${resolvedLid} a ${pnJid}...`);
    }

    return this.queuedSend(pnJid, content, { allowDirectMessage: true, ...options });
  }

  /**
   * 📊 Envía una encuesta nativa interactiva en el Canal Oficial de WhatsApp (@newsletter)
   * usando la estructura binaria oficial de Newsletter (<plaintext mediatype="poll"> + <meta polltype="creation" />),
   * porque en los Canales los seguidores NO pueden escribir respuestas de texto.
   */
  public async sendChannelPoll(
    name: string,
    options: string[],
    selectableCount: number = 1,
    channelJid?: string
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    try {
      if (!this.sock || !this.isReady) {
        console.warn(`[JANIA-MATCH] Bot no listo para enviar encuesta de canal`);
        return { success: false, error: 'Bot no listo' };
      }
      if (!this.channelNewsletterId) {
        await this.discoverAndSyncNewsletters().catch(() => { });
      }
      const targetNewsletter = channelJid || this.channelNewsletterId;
      if (!targetNewsletter) {
        console.warn(`[JANIA-MATCH] Canal Oficial no identificado para enviar encuesta.`);
        return { success: false, error: 'Canal Oficial no identificado' };
      }

      const cleanOptions = options.map(o => String(o).trim()).filter(Boolean).slice(0, 12);
      console.log(`[JANIA-MATCH] 🗳️ Despachando Encuesta Nativa de Canal a ${targetNewsletter}: "${name}" (${cleanOptions.length} opciones)...`);

      const crypto = await import('crypto');
      const msgId = `3EB0${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const pollProto: proto.IMessage = selectableCount === 1
        ? {
            pollCreationMessageV3: {
              name,
              options: cleanOptions.map(opt => ({ optionName: opt })),
              selectableOptionsCount: 1,
              pollType: 0
            }
          }
        : {
            pollCreationMessage: {
              name,
              options: cleanOptions.map(opt => ({ optionName: opt })),
              selectableOptionsCount: selectableCount,
              pollType: 0
            }
          };

      if (typeof (this.sock as any).sendNode === 'function') {
        const encoded = proto.Message.encode(pollProto).finish();
        const stanza = {
          tag: 'message',
          attrs: {
            to: targetNewsletter,
            type: 'text',
            id: msgId
          },
          content: [
            {
              tag: 'plaintext',
              attrs: { mediatype: 'poll' },
              content: encoded
            },
            {
              tag: 'meta',
              attrs: { polltype: 'creation' }
            }
          ]
        };
        await (this.sock as any).sendNode(stanza);
        this.botSentMessageIds.add(msgId);
        console.log(`[JANIA-MATCH] ✅ Encuesta nativa de Canal enviada exitosamente (${msgId}) a ${targetNewsletter}`);
        return { success: true, messageId: msgId };
      }

      const res = await this.sock.sendMessage(targetNewsletter, {
        poll: {
          name,
          values: cleanOptions,
          selectableCount
        }
      });
      return { success: true, messageId: res?.key?.id || msgId };
    } catch (err: any) {
      console.error(`[JANIA-MATCH] ❌ Error enviando encuesta nativa al Canal:`, err?.message || err);
      return { success: false, error: err?.message || 'Error desconocido' };
    }
  }

  /**
   * 🏆 Envía un Cuestionario / Quiz nativo de WhatsApp (pollType = 1 / QUIZ con correctAnswer)
   * Compatible con el Canal Oficial (@newsletter), Grupos 2 y 3, y DMs.
   */
  public async sendQuiz(
    targetJid: string,
    question: string,
    options: string[],
    correctAnswerIndex: number = 0
  ): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      const cleanOptions = options.map(o => String(o).trim()).filter(Boolean).slice(0, 12);
      if (cleanOptions.length < 2) return false;
      const safeIdx = Math.max(0, Math.min(cleanOptions.length - 1, correctAnswerIndex));
      const correctOption = cleanOptions[safeIdx];

      const quizProto: proto.IMessage = {
        pollCreationMessageV3: {
          name: question,
          options: cleanOptions.map(opt => ({ optionName: opt })),
          selectableOptionsCount: 1,
          pollType: 1,
          correctAnswer: { optionName: correctOption }
        }
      };

      if (targetJid.endsWith('@newsletter') && typeof (this.sock as any).sendNode === 'function') {
        const crypto = await import('crypto');
        const msgId = `3EB0${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
        const encoded = proto.Message.encode(quizProto).finish();
        const stanza = {
          tag: 'message',
          attrs: {
            to: targetJid,
            type: 'text',
            id: msgId
          },
          content: [
            {
              tag: 'plaintext',
              attrs: { mediatype: 'poll' },
              content: encoded
            },
            {
              tag: 'meta',
              attrs: { polltype: 'creation' }
            }
          ]
        };
        await (this.sock as any).sendNode(stanza);
        this.botSentMessageIds.add(msgId);
        console.log(`[JANIA-MATCH] 🏆 Cuestionario (Quiz) nativo enviado al Canal ${targetJid} (${msgId})`);
        return true;
      }

      // 🛡️ BLINDAJE PROTOCOLAR CRÍTICO (Doctrina Eduardo A. Rivera v33.81):
      // JAMÁS enviar pollCreationMessageV3 ni quizProto a grupos (@g.us) ni DMs vía relayMessage.
      // pollCreationMessageV3 solo es soportado en Canales/Newsletters (@newsletter).
      // Enviar pollCreationMessageV3 a un grupo regular provoca el colapso inmediato (crash forzado / freeze)
      // de la app móvil oficial de WhatsApp en teléfonos Android al intentar renderizar el mensaje.
      if (!targetJid.endsWith('@newsletter')) {
        console.log(`[JANIA-MATCH-SHIELD] 🛡️ Cuestionario V3 bloqueado para destino no-canal (${targetJid}). Delegando a encuesta estándar.`);
      }

      await this.sock.sendMessage(targetJid, {
        poll: {
          name: `🏆 CUESTIONARIO: ${question}`,
          values: cleanOptions,
          selectableCount: 1
        }
      });
      console.log(`[JANIA-MATCH] 🏆 Encuesta estándar de Cuestionario enviada exitosamente a ${targetJid}`);
      return true;
    } catch (err: any) {
      console.error(`[JANIA-MATCH] ❌ Error enviando Cuestionario a ${targetJid}:`, err?.message || err);
      return false;
    }
  }

  /**
   * ❓ Envía la herramienta nativa "Preguntar" de WhatsApp (contextInfo: { isQuestion: true })
   * Habilita la tarjeta interactiva de pregunta abierta para que seguidores/miembros envíen sus preguntas a los administradores/JanIA.
   */
  public async sendQuestionPrompt(targetJid: string, questionText: string): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      const questionProto: proto.IMessage = {
        extendedTextMessage: {
          text: questionText,
          contextInfo: {
            isQuestion: true
          }
        }
      };

      if (targetJid.endsWith('@newsletter') && typeof (this.sock as any).sendNode === 'function') {
        const crypto = await import('crypto');
        const msgId = `3EB0${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
        const encoded = proto.Message.encode(questionProto).finish();
        const stanza = {
          tag: 'message',
          attrs: {
            to: targetJid,
            type: 'text',
            id: msgId
          },
          content: [
            {
              tag: 'plaintext',
              attrs: {},
              content: encoded
            }
          ]
        };
        await (this.sock as any).sendNode(stanza);
        this.botSentMessageIds.add(msgId);
        console.log(`[JANIA-MATCH] ❓ Tarjeta nativa "Preguntar" enviada al Canal ${targetJid} (${msgId})`);
        return true;
      }

      // Para grupos o DMs no enviar stanzas experimentales de canal vía relayMessage, enviar texto enriquecido limpio
      await this.queuedSend(targetJid, questionText, { allowDirectMessage: true, allowGroupMessage: true });
      return true;
    } catch (err: any) {
      console.error(`[JANIA-MATCH] Error enviando tarjeta "Preguntar" a ${targetJid}:`, err?.message || err);
      return false;
    }
  }

  /**
   * 📍 Envía un Pin de Ubicación GPS interactivo nativo de WhatsApp (locationMessage)
   */
  public async sendLocationPin(
    targetJid: string,
    latitude: number = 4.6768,
    longitude: number = -74.0482,
    name: string = 'VECY BIENES RAÍCES — Mesa Central Bogotá',
    address: string = 'Parque de la 93 / El Chicó, Bogotá D.C., Colombia',
    quoted?: any
  ): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      console.log(`[JANIA-MATCH] 📍 Despachando pin de ubicación GPS (${name}) a ${targetJid}...`);
      await this.sock.sendMessage(targetJid, {
        location: {
          degreesLatitude: latitude,
          degreesLongitude: longitude,
          name,
          address
        }
      }, quoted ? { quoted } : undefined);
      return true;
    } catch (err: any) {
      console.error(`[JANIA-MATCH] Error enviando ubicación GPS a ${targetJid}:`, err?.message || err);
      return false;
    }
  }

  /**
   * Envía una encuesta nativa e interactiva de WhatsApp a un grupo específico.
   * Utiliza la funcionalidad nativa de Baileys pollCreationMessage.
   */
  public async sendPollToGroup(name: string, options: string[], groupId?: string, selectableCount: number = 1): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) {
        console.warn(`[JANIA-MATCH] Bot no listo para enviar encuesta a ${groupId}`);
        return false;
      }
      const targetJid = groupId || this.buzonGroupId;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      if (targetJid.endsWith('@newsletter')) {
        const cRes = await this.sendChannelPoll(name, options, selectableCount, targetJid);
        return cRes.success;
      }
      console.log(`[JANIA-MATCH] 📊 Despachando encuesta nativa a ${targetJid}: "${name}" (${options.length} opciones, selectableCount: ${selectableCount})...`);
      await this.sock.sendMessage(targetJid, {
        poll: {
          name,
          values: options,
          selectableCount
        }
      });
      console.log(`[JANIA-MATCH] ✅ Encuesta enviada exitosamente a ${targetJid}`);
      return true;
    } catch (err: any) {
      console.error(`[JANIA-MATCH] ❌ Error enviando encuesta a ${groupId}:`, err?.message || err);
      return false;
    }
  }

  /**
   * Envía una encuesta nativa a cualquier JID (grupo o canal de WhatsApp) con modo de votación configurable
   */
  public async sendPoll(targetJid: string, name: string, options: string[], selectableCount: number = 1): Promise<boolean> {
    if (targetJid.endsWith('@newsletter')) {
      const cRes = await this.sendChannelPoll(name, options, selectableCount, targetJid);
      return cRes.success;
    }
    return this.sendPollToGroup(name, options, targetJid, selectableCount);
  }

  /**
   * 📇 Envía la tarjeta de contacto oficial nativa (VCard) de JanIA o del Bróker Eduardo & Jani (v32.60)
   */
  public async sendContactCard(targetJid: string, contactType: 'jania' | 'broker' = 'jania', quoted?: any): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      let displayName = 'JanIA — IA de VECY Bienes Raíces';
      let vcard =
        'BEGIN:VCARD\n' +
        'VERSION:3.0\n' +
        'FN:JanIA — IA de VECY Bienes Raíces\n' +
        'ORG:VECY BIENES RAÍCES;\n' +
        'TEL;type=CELL;type=VOICE;waid=573192919978:+57 319 291 9978\n' +
        'NOTE:Inteligencia Artificial Inmobiliaria de Colombia. Consultas, peritajes y cruce de negocios 24/7.\n' +
        'URL:https://vecy-bienes-raices.vercel.app/\n' +
        'END:VCARD';

      if (contactType === 'broker') {
        displayName = 'Eduardo & Jani — VECY Bróker Oficial';
        vcard =
          'BEGIN:VCARD\n' +
          'VERSION:3.0\n' +
          'FN:Eduardo & Jani — VECY Bróker Oficial\n' +
          'ORG:VECY BIENES RAÍCES;\n' +
          'TEL;type=CELL;type=VOICE;waid=573166569719:+57 316 656 9719\n' +
          'NOTE:Atención Comercial Humana y Dirección de VECY Bienes Raíces.\n' +
          'URL:https://vecy-bienes-raices.vercel.app/\n' +
          'END:VCARD';
      }

      console.log(`[JANIA-MATCH] 📇 Despachando tarjeta de contacto (${contactType}) a ${targetJid}...`);
      await this.sock.sendMessage(targetJid, {
        contacts: {
          displayName,
          contacts: [{ vcard }]
        }
      }, quoted ? { quoted } : undefined);
      return true;
    } catch (err: any) {
      console.error(`[JANIA-MATCH] Error enviando tarjeta de contacto:`, err?.message || err);
      return false;
    }
  }

  /**
   * 📅 Envía un evento nativo de WhatsApp Business o tarjeta de evento estructurada (v33.17)
   */
  public async sendEventMessage(targetJid: string, eventData: { name: string; description?: string; startTime: number; location?: string }): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      const startTimeSeconds = Math.floor(eventData.startTime > 9999999999 ? eventData.startTime / 1000 : eventData.startTime);
      try {
        await this.sock.sendMessage(targetJid, {
          event: {
            name: eventData.name,
            description: eventData.description || '',
            startTime: startTimeSeconds,
            location: eventData.location ? { name: eventData.location } : undefined
          }
        });
        return true;
      } catch (eventErr) {
        // Fallback enriquecido si el cliente WhatsApp no soporta payload proto de evento
        const eventDateStr = new Date(eventData.startTime).toLocaleString('es-CO', { timeZone: 'America/Bogota' });
        const fallbackText = `📅 *EVENTO OFICIAL — VECY BIENES RAÍCES*\n\n📌 *Título:* ${eventData.name}\n⏰ *Fecha y Hora:* ${eventDateStr}\n📍 *Ubicación:* ${eventData.location || 'Virtual / En línea'}\n\n📝 *Detalles:* ${eventData.description || 'Reunión coordinada a través de JanIA.'}`;
        await this.sendDirectMessage(targetJid, fallbackText);
        return true;
      }
    } catch (err: any) {
      console.error(`[JANIA-MATCH] Error enviando evento a ${targetJid}:`, err?.message || err);
      return false;
    }
  }

  /**
   * 🗑️ Procesa la cola idempotente de moderación retroactiva autorizada por admin.
   */
  public async runPendingRetroactiveGroupModerations(): Promise<{
    checked: number;
    processed: number;
    deleted: number;
    warned: number;
  }> {
    if (!this.isReady || !this.sock) {
      return { checked: 0, processed: 0, deleted: 0, warned: 0 };
    }
    return processPendingRetroactiveGroupModerations(async (task, warningMessage, mentionJid) => {
      const deleted = await this.deleteGroupMessageAsAdmin(
        task.chatId,
        {
          remoteJid: task.chatId,
          fromMe: false,
          id: task.messageId,
          participant: task.participantJid,
        },
        task.participantJid,
        0,
      );
      let warned = false;
      if (task.sendWarning !== false) {
        const sent = await this.queuedSend(task.chatId, warningMessage, {
          mentions: [mentionJid],
          allowGroupMessage: true,
        });
        warned = Boolean(sent?.key?.id);
        await this.logToDb(task.chatId, 'janIA', `[RETROACTIVE-MODERATION] ${warningMessage}`).catch(() => {});
      }
      return { deleted, warned };
    });
  }

  /**
   * 🗑️ Elimina un mensaje infractor en grupo como administradora (soporte LID + PN en Baileys v34.56)
   */
  public async deleteGroupMessageAsAdmin(
    chatId: string,
    msgKey: any,
    fallbackParticipantJid?: string,
    delayMs: number = 1200,
  ): Promise<boolean> {
    if (!this.sock || !msgKey?.id || !this.isOfficialGroupJid(chatId)) return false;
    const deleteKey = buildGroupDeleteKey(chatId, msgKey, fallbackParticipantJid);
    const executeDelete = async (): Promise<boolean> => {
      try {
        if (!this.sock) return false;
        await this.sock.sendMessage(chatId, { delete: deleteKey });
        console.log(`[JANIA-MODERATION] 🗑️ Mensaje eliminado como admin en ${chatId}: ${deleteKey.id}`);
        return true;
      } catch (delErr) {
        console.warn(`[JANIA-MODERATION] No se pudo eliminar mensaje ${deleteKey.id} en ${chatId}:`, delErr);
        return false;
      }
    };

    if (delayMs <= 0) {
      return executeDelete();
    }
    setTimeout(() => {
      void executeDelete();
    }, delayMs);
    return true;
  }

  /**
   * 🗑️ Elimina inmediatamente un mensaje infractor en WhatsApp por su key (v33.17)
   */
  public async deleteMessage(targetJid: string, messageKey: any): Promise<boolean> {
    try {
      if (!this.sock || !this.isReady || !messageKey) return false;
      if (!shouldAllowGroupReactionOrSticker(targetJid)) return false;
      await this.sock.sendMessage(targetJid, { delete: messageKey });
      return true;
    } catch (err: any) {
      console.warn(`[JANIA-MATCH] No se pudo eliminar mensaje en ${targetJid}:`, err?.message || err);
      return false;
    }
  }
  public async approvePendingGroupRequests(): Promise<void> {
    if (!this.sock || !this.isReady) return;
    const officialGroupIds = [
      this.targetGroupId || VECY_OFFICIAL_GROUPS.grupo1.id,
      this.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id,
      this.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id,
    ].filter(Boolean);

    for (const gid of officialGroupIds) {
      try {
        if (typeof (this.sock as any).groupRequestParticipantsList === 'function') {
          const pending = await (this.sock as any).groupRequestParticipantsList(gid);
          if (Array.isArray(pending) && pending.length > 0) {
            const participantJids = pending.map((p: any) => p.jid || p.user_jid || p.id).filter(Boolean);
            if (participantJids.length > 0 && typeof (this.sock as any).groupRequestParticipantsUpdate === 'function') {
              console.log(`[JANIA-JOIN] 👥 Aprobando ${participantJids.length} participantes pendientes en grupo oficial ${gid}...`);
              await (this.sock as any).groupRequestParticipantsUpdate(gid, participantJids, 'approve');
              console.log(`[JANIA-JOIN] ✅ Participantes aprobados exitosamente en ${gid}`);
            }
          }
        }
      } catch (err: any) {
        // Silencioso si no hay pendientes o no es admin en ese momento
      }
    }
  }

  public async sendToGroup(
    text: string,
    mediaPath?: string,
    mentions?: string[],
    groupId?: string,
    options?: { mentionAll?: boolean },
  ) {
    try {
      const target = groupId || this.targetGroupId;
      if (!shouldAllowGroupReactionOrSticker(target)) return { success: false, error: "Grupo externo en captura silenciosa" };
      let targetJid = target;
      if (targetJid.endsWith('@c.us')) {
        targetJid = targetJid.replace('@c.us', '@s.whatsapp.net');
      }

      let messagePayload: any = {};
      if (mediaPath) {
        const fs = await import('fs');
        const buffer = fs.readFileSync(mediaPath);
        const path = await import('path');
        const ext = path.extname(mediaPath).toLowerCase();

        if (ext === '.mp4') {
          messagePayload = {
            video: buffer,
            caption: text,
            mimetype: 'video/mp4'
          };
        } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          messagePayload = {
            image: buffer,
            caption: text,
            mimetype: ext === '.png' ? 'image/png' : 'image/jpeg'
          };
        } else {
          messagePayload = {
            document: buffer,
            caption: text,
            mimetype: 'application/octet-stream',
            fileName: path.basename(mediaPath)
          };
        }
      } else {
        messagePayload = { text };
      }

      // Los canales de WhatsApp no admiten menciones grupales
      if (mentions && mentions.length > 0 && !targetJid.endsWith('@newsletter')) {
        messagePayload.mentions = mentions.map(m => m.endsWith('@s.whatsapp.net') || m.endsWith('@lid') ? m : m.replace('@c.us', '@s.whatsapp.net'));
      }

      const sent = await this.queuedSend(targetJid, messagePayload, {
        allowGroupMessage: true,
        ...(options?.mentionAll ? { mentionAll: true } : {}),
      });
      if (sent && sent.key && sent.key.id) {
        console.log(`[JANIA-MATCH] ✓ Mensaje enviado al destino ${targetJid} (ID: ${sent.key.id}).`);
        return { success: true, messageId: sent.key.id };
      }
      return { success: false, error: 'No se obtuvo ID de confirmación de entrega en el socket de WhatsApp' };
    } catch (e: any) {
      console.error(`[JANIA-MATCH] Error enviando mensaje al destino ${groupId || this.targetGroupId}:`, e.message || e);
      return { success: false, error: e?.message || String(e) };
    }
  }

  public async sendVoiceToGroup(text: string, groupId?: string, imagePath?: string, captionText?: string) {
    try {
      const target = groupId || this.targetGroupId;
      if (!shouldAllowGroupReactionOrSticker(target)) return;
      let targetJid = target;
      if (targetJid.endsWith('@c.us')) {
        targetJid = targetJid.replace('@c.us', '@s.whatsapp.net');
      }

      const fs = await import('fs');
      if (imagePath && fs.existsSync(imagePath)) {
        try {
          await this.sendToGroup(captionText || text, imagePath, [], targetJid);
        } catch (imgErr: any) {
          console.warn(`[JANIA-MATCH] Error enviando ilustración previa a ${targetJid}:`, imgErr?.message);
        }
      }

      const { cleanVoiceText } = await import('./whatsapp-utils');
      const cleaned = cleanVoiceText(text);
      console.log(`[JANIA-MATCH] Generando nota de voz para enviar a ${targetJid}...`);

      const { textToSpeechMedia } = await import('./whatsapp-utils');
      const voiceMedia = await textToSpeechMedia(cleaned);

      if (voiceMedia && voiceMedia.data) {
        const buffer = Buffer.from(voiceMedia.data, 'base64');
        await this.queuedSend(targetJid, {
          audio: buffer,
          mimetype: voiceMedia.mimetype || 'audio/ogg; codecs=opus',
          ptt: true
        });
        console.log(`[JANIA-MATCH] ✓ Nota de voz enviada a ${targetJid}.`);
      } else {
        if (!imagePath) {
          console.warn(`[JANIA-MATCH] TTS falló para ${targetJid}, enviando texto.`);
          await this.queuedSend(targetJid, cleaned);
        }
      }
    } catch (e: any) {
      console.error('[JANIA-MATCH] Error enviando nota de voz al destino:', e.message || e);
    }
  }

  /**
   * 📰 Envío de Tip Diario con Imagen Temática Pública de Internet + Texto Formateado (SIN AUDIOS)
   * Despacha a Grupo 2, Grupo 3 y Canal Oficial de WhatsApp
   */
  public async sendDailyTipToGroupsAndChannel(captionText: string, imagePath?: string) {
    // Asegurar descubrimiento activo del canal de WhatsApp
    if (!this.channelNewsletterId) {
      await this.discoverAndSyncNewsletters().catch(() => { });
    }

    const fs = await import('fs');
    const hasImage = imagePath && fs.existsSync(imagePath);

    // 1. Despachar a Grupo 2 (Tips, Noticias y Consultas Inmobiliarias)
    const targetGroup2 = this.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id;
    if (targetGroup2) {
      try {
        if (hasImage) {
          console.log(`[JANIA-MATCH] 📤 Despachando imagen pública + texto a Grupo 2 (${targetGroup2})...`);
          await this.sendToGroup(captionText, imagePath, [], targetGroup2);
        } else {
          console.log(`[JANIA-MATCH] 📤 Despachando texto diario a Grupo 2 (${targetGroup2})...`);
          await this.queuedSend(targetGroup2, captionText, { allowGroupMessage: true });
        }
        console.log(`[JANIA-MATCH] ✓ Contenido diario entregado a Grupo 2.`);
      } catch (grpErr: any) {
        console.error(`[JANIA-MATCH] Error despachando a Grupo 2:`, grpErr?.message);
      }
    }

    // 2. Despachar a Grupo 3 (Proyecto VECY BIENES RAÍCES)
    const targetGroup3 = this.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id;
    if (targetGroup3) {
      try {
        if (hasImage) {
          console.log(`[JANIA-MATCH] 📤 Despachando imagen pública + texto a Grupo 3 (${targetGroup3})...`);
          await this.sendToGroup(captionText, imagePath, [], targetGroup3);
        } else {
          console.log(`[JANIA-MATCH] 📤 Despachando texto diario a Grupo 3 (${targetGroup3})...`);
          await this.queuedSend(targetGroup3, captionText, { allowGroupMessage: true });
        }
        console.log(`[JANIA-MATCH] ✓ Contenido diario entregado a Grupo 3.`);
      } catch (grpErr: any) {
        console.error(`[JANIA-MATCH] Error despachando a Grupo 3:`, grpErr?.message);
      }
    }

    // 3. Despachar a Canal Oficial de WhatsApp (Newsletter)
    if (this.channelNewsletterId) {
      try {
        if (hasImage) {
          console.log(`[JANIA-MATCH] 📢 Despachando imagen pública + texto a Canal Oficial (${this.channelNewsletterId})...`);
          await this.sendToGroup(captionText, imagePath, [], this.channelNewsletterId);
        } else {
          console.log(`[JANIA-MATCH] 📢 Despachando texto diario a Canal Oficial (${this.channelNewsletterId})...`);
          await this.queuedSend(this.channelNewsletterId, captionText, { allowDirectMessage: true });
        }
        console.log(`[JANIA-MATCH] ✓ Contenido diario entregado a Canal Oficial.`);
      } catch (chanErr: any) {
        console.error(`[JANIA-MATCH] Error despachando a Canal Oficial:`, chanErr?.message);
      }
    }
  }

  /**
   * 🚀 Despacho Estratégico Matutino (v33.32 — Doctrina Embudo Trampolín):
   * - Canal Oficial (Newsletter): Píldora de alto valor completa con imagen HD garantizada.
   * - Grupos 2 y 3: Micro-gancho persuasivo (teaser) con CTA al canal y pregunta detonante de debate.
   */
  public async sendMorningPillAndGroupTeasers(
    channelText: string,
    teaserText: string,
    imagePath?: string,
    options?: { sendImageToGroups?: boolean },
  ): Promise<{ success: boolean; channelMessageId?: string; reason?: string }> {
    if (!this.channelNewsletterId) {
      await this.discoverAndSyncNewsletters().catch(() => { });
    }

    if (!this.channelNewsletterId) {
      console.warn(`[JANIA-ATOMIC] 🛑 Cancelado envío: Canal Oficial no configurado. Jamás se debe anunciar contenido en grupos que no exista en el Canal.`);
      return { success: false, reason: 'Canal Oficial no configurado' };
    }

    const fs = await import('fs');
    const hasImage = imagePath && fs.existsSync(imagePath);

    // 1. Canal Oficial: Publicación completa con imagen
    let channelResult: { success: boolean; messageId?: string; error?: string } = { success: false };
    try {
      if (hasImage) {
        console.log(`[JANIA-MATCH] 📢 Despachando píldora matutina con imagen HD a Canal Oficial (${this.channelNewsletterId})...`);
        channelResult = await this.sendToGroup(channelText, imagePath, [], this.channelNewsletterId);
      } else {
        console.log(`[JANIA-MATCH] 📢 Despachando píldora matutina a Canal Oficial (${this.channelNewsletterId})...`);
        const sent = await this.queuedSend(this.channelNewsletterId, channelText, { allowDirectMessage: true });
        channelResult = sent?.key?.id ? { success: true, messageId: sent.key.id } : { success: false, error: 'Sin ID de mensaje devuelto' };
      }
    } catch (chanErr: any) {
      console.error(`[JANIA-MATCH] Error despachando píldora al Canal Oficial:`, chanErr?.message);
      channelResult = { success: false, error: chanErr?.message };
    }

    // ATOMICIDAD ESTRICTA: Si la publicación principal en el Canal falla o no confirma entrega efectiva (ID de mensaje válido),
    // se cancela de inmediato el envío de los mensajes trampolín a los Grupos 2 y 3.
    if (!channelResult.success || !channelResult.messageId) {
      console.warn(`[JANIA-ATOMIC] 🛑 ABORTADO envío de trampolines a Grupos 2 y 3: La publicación principal en el Canal Oficial falló o no confirmó ID de entrega (${channelResult.error || 'Sin ID'}).`);
      return { success: false, reason: `Fallo en Canal Oficial: ${channelResult.error || 'Sin ID de entrega válido'}` };
    }

    console.log(`[JANIA-ATOMIC] ✅ Publicación en Canal confirmada (ID: ${channelResult.messageId}). Procediendo con micro-ganchos trampolín a Grupos 2 y 3.`);

    // 2. Grupo 2 (Tips & Consultas): Micro-gancho persuasivo (teaser) con imagen opcional de Meta AI
    const sendImgToGroups = Boolean(options?.sendImageToGroups && hasImage && imagePath);
    const targetGroup2 = this.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id;
    if (targetGroup2) {
      try {
        console.log(`[JANIA-MATCH] 📤 Despachando micro-gancho trampolín a Grupo 2 (${targetGroup2}, imagen=${sendImgToGroups})...`);
        if (sendImgToGroups) {
          const res2 = await this.sendToGroup(teaserText, imagePath, [], targetGroup2);
          if (!res2?.success) {
            await this.queuedSend(targetGroup2, teaserText, { allowGroupMessage: true });
          }
        } else {
          await this.queuedSend(targetGroup2, teaserText, { allowGroupMessage: true });
        }
        console.log(`[JANIA-MATCH] ✓ Teaser trampolín entregado a Grupo 2.`);
      } catch (grpErr: any) {
        console.error(`[JANIA-MATCH] Error despachando teaser a Grupo 2:`, grpErr?.message);
      }
    }

    // 3. Grupo 3 (Proyecto VECY): Micro-gancho persuasivo (teaser) con imagen opcional de Meta AI
    const targetGroup3 = this.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id;
    if (targetGroup3) {
      try {
        console.log(`[JANIA-MATCH] 📤 Despachando micro-gancho trampolín a Grupo 3 (${targetGroup3}, imagen=${sendImgToGroups})...`);
        if (sendImgToGroups) {
          const res3 = await this.sendToGroup(teaserText, imagePath, [], targetGroup3);
          if (!res3?.success) {
            await this.queuedSend(targetGroup3, teaserText, { allowGroupMessage: true });
          }
        } else {
          await this.queuedSend(targetGroup3, teaserText, { allowGroupMessage: true });
        }
        console.log(`[JANIA-MATCH] ✓ Teaser trampolín entregado a Grupo 3.`);
      } catch (grpErr: any) {
        console.error(`[JANIA-MATCH] Error despachando teaser a Grupo 3:`, grpErr?.message);
      }
    }

    return { success: true, channelMessageId: channelResult.messageId };
  }

  /**
   * 📱 Emisión a Estados Propios de WhatsApp (status@broadcast)
   * 🛑 DESACTIVADA DEFINITIVAMENTE (v33.77 — Doctrina Eduardo A. Rivera).
   *
   * MOTIVO DE ARQUITECTURA Y SEGURIDAD CRÍTICA:
   * En WhatsApp Multi-Device (Baileys como dispositivo vinculado / companion), el despacho hacia
   * status@broadcast genera un bucle de desincronización y reintentos en el hilo SQLite local
   * del teléfono principal del bróker (+57 319 291 9978). Anteriormente se intentó blindar con:
   * recipientSet.delete(ownPhoneJid);
   * recipientSet.delete('573192919978@s.whatsapp.net');
   * linkPreview: null
   * this.messageStore.set(sent.key.id, sent.message);
   * pero los dispositivos vinculados por diseño de protocolo de WhatsApp no deben publicar estados.
   * Por ello, JanIA canaliza el 100% de su difusión pública a través del Canal Oficial (@newsletter) y Grupos.
   */
  public async postToWhatsAppStatus(_options: {
    captionText: string;
    mediaPath?: string;
    recipients?: string[];
  }): Promise<{ success: boolean; messageId?: string; error?: string; disabled?: boolean }> {
    console.log('[JANIA-STATUS-SHIELD] 🛡️ Publicación de Estados en WhatsApp desactivada definitivamente por seguridad anti-baneo y estabilidad multi-device (Doctrina Eduardo A. Rivera v33.77).');
    return { success: true, disabled: true };
  }

  /**
   * 📱 Publicación de Estados de WhatsApp (Historias/Stories) — DESACTIVADA DEFINITIVAMENTE (v33.77)
   */
  public async postDailyHookStatus(_teaserText?: string, _topicTitle?: string): Promise<{ success: boolean; messageId?: string; error?: string; disabled?: boolean }> {
    console.log('[JANIA-STATUS-SHIELD] 🛡️ postDailyHookStatus desactivado por seguridad anti-baneo y estabilidad multi-device (Doctrina Eduardo A. Rivera v33.77).');
    return { success: true, disabled: true };
  }

  /**
   * 🌟 Despacha el Estado de WhatsApp diario rotativo — DESACTIVADA DEFINITIVAMENTE (v33.77)
   */
  public async postDailyServiceStatus(_customImagePath?: string, _customTopic?: string): Promise<{ success: boolean; messageId?: string; error?: string; disabled?: boolean }> {
    return { success: true, disabled: true };
  }

  /**
   * Compatibilidad: Despacho de texto puro delegando a sendDailyTipToGroupsAndChannel sin imagen
   */
  public async sendDailyTipTextToGroupsAndChannel(captionText: string) {
    return this.sendDailyTipToGroupsAndChannel(captionText, undefined);
  }

  public async sendVoiceToBuzonAndChannel(text: string, imagePath?: string, captionText?: string) {
    // Asegurar descubrimiento activo del canal de WhatsApp
    if (!this.channelNewsletterId) {
      await this.discoverAndSyncNewsletters().catch(() => { });
    }

    const { cleanVoiceText, textToSpeechMedia } = await import('./whatsapp-utils');
    const cleaned = cleanVoiceText(text);
    console.log(`[JANIA-MATCH] 🎙️ Generando nota de voz TTS centralizada para Buzón y Canal...`);
    const voiceMedia = await textToSpeechMedia(cleaned);
    const audioBuffer = voiceMedia && voiceMedia.data ? Buffer.from(voiceMedia.data, 'base64') : null;
    const audioMimetype = voiceMedia?.mimetype || 'audio/ogg; codecs=opus';
    const fs = await import('fs');

    // 1. Despachar a Grupo 2 (Buzón Oficial / Soporte Legal)
    if (this.buzonGroupId) {
      try {
        console.log(`[JANIA-MATCH] 📤 Despachando publicación a Grupo 2 (${this.buzonGroupId})...`);
        if (imagePath && fs.existsSync(imagePath)) {
          await this.sendToGroup(captionText || text, imagePath, [], this.buzonGroupId);
        }
        if (audioBuffer) {
          await this.queuedSend(this.buzonGroupId, {
            audio: audioBuffer,
            mimetype: audioMimetype,
            ptt: true
          });
          console.log(`[JANIA-MATCH] ✓ Nota de voz enviada al Grupo 2 (${this.buzonGroupId}).`);
        } else if (!imagePath) {
          await this.queuedSend(this.buzonGroupId, cleaned);
        }
      } catch (grpErr: any) {
        console.error(`[JANIA-MATCH] Error despachando a Grupo 2:`, grpErr?.message);
      }
    }

    // 2. Despachar a Canal de WhatsApp (Newsletter)
    if (this.channelNewsletterId) {
      try {
        console.log(`[JANIA-MATCH] 📢 Despachando publicación temática al Canal de WhatsApp (${this.channelNewsletterId})...`);
        if (imagePath && fs.existsSync(imagePath)) {
          await this.sendToGroup(captionText || text, imagePath, [], this.channelNewsletterId);
        }
        if (audioBuffer) {
          await this.queuedSend(this.channelNewsletterId, {
            audio: audioBuffer,
            mimetype: audioMimetype,
            ptt: false
          });
          console.log(`[JANIA-MATCH] ✓ Audio enviado al Canal de WhatsApp (${this.channelNewsletterId}).`);
        } else if (!imagePath) {
          await this.queuedSend(this.channelNewsletterId, cleaned);
        }
      } catch (chanErr: any) {
        console.error(`[JANIA-MATCH] Error despachando a Canal de WhatsApp:`, chanErr?.message);
      }
    } else {
      console.warn(`[JANIA-MATCH] ⚠️ Canal de WhatsApp no configurado aún (channelNewsletterId vacío).`);
    }
  }

  public async sendToBuzonAndChannel(text: string, mediaPath?: string) {
    if (this.buzonGroupId) {
      await this.sendToGroup(text, mediaPath, [], this.buzonGroupId);
    }
    if (this.channelNewsletterId) {
      await this.sendToGroup(text, mediaPath, [], this.channelNewsletterId);
    }
  }

  public officialChannelInviteCode: string = process.env.WHATSAPP_CHANNEL_INVITE_CODE || '0029Vb5iYUYCMY0A94zqti1b';

  public async discoverAndSyncNewsletters() {
    try {
      if (!this.sock) return;

      // 1. Intentar resolver por código de invitación oficial del Canal Vecy Bienes Raíces (0029Vb5iYUYCMY0A94zqti1b)
      if (this.officialChannelInviteCode) {
        try {
          if (typeof (this.sock as any).newsletterMetadata === 'function') {
            const inviteMeta = await (this.sock as any).newsletterMetadata("invite", this.officialChannelInviteCode);
            if (inviteMeta && inviteMeta.id) {
              this.channelNewsletterId = inviteMeta.id;
              const channelName = inviteMeta?.thread_metadata?.name?.text || inviteMeta?.name || 'Vecy Bienes Raíces';
              console.log(`[${this.botName}] 🎯 Canal oficial resuelto por Invite Code ("${this.officialChannelInviteCode}"): JID=${this.channelNewsletterId} ("${channelName}")`);
            }
          }
        } catch (invErr: any) {
          console.warn(`[${this.botName}] Info resolución canal por invite code:`, invErr?.message);
        }
      }

      // 2. Si no se resolvió por invite, buscar en newsletters suscritos o administrados
      if (!this.channelNewsletterId && typeof (this.sock as any).newsletterSubscribed === 'function') {
        const newsletters = await (this.sock as any).newsletterSubscribed();
        if (Array.isArray(newsletters) && newsletters.length > 0) {
          console.log(`[${this.botName}] 📢 Canales/Newsletters detectados (${newsletters.length}):`);
          for (const nl of newsletters) {
            const name = nl?.thread_metadata?.name?.text || nl?.name || nl?.subject || 'Canal';
            const jid = nl.id;
            console.log(`[${this.botName}] 📢 Canal ID: ${jid} — "${name}"`);
            if (!this.channelNewsletterId || name.toLowerCase().includes('vecy')) {
              this.channelNewsletterId = jid;
              console.log(`[${this.botName}] 🎯 Canal oficial auto-asignado: ${this.channelNewsletterId} ("${name}")`);
            }
          }
        } else {
          console.log(`[${this.botName}] ℹ️ No se detectaron canales suscritos aún en la cuenta.`);
        }
      }
    } catch (e: any) {
      console.warn(`[${this.botName}] Info: no se pudieron listar canales de WhatsApp:`, e?.message || e);
    }
  }

  public async getGroupParticipants(groupId: string): Promise<string[]> {
    try {
      if (!this.sock) return [];
      const metadata = await this.getCachedGroupMetadata(groupId);
      return metadata?.participants ? metadata.participants.map((p: any) => p.id) : [];
    } catch (err) {
      console.warn(`[JANIA-MATCH] Error al obtener participantes del grupo ${groupId}:`, err);
      return [];
    }
  }

  public async sendManualCierreAudios() {
    console.log("[JANIA-MATCH] Generando y enviando audios de cierre manuales (Solo por hoy)...");
    const grupos = [
      {
        nombre: "𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴",
        id: this.targetGroupId,
        promptCierre: "Genera una nota de voz corta en español de despedida y cierre de jornada para el grupo de WhatsApp 𝗩𝗘𝗖𝗬 𝗜𝗡𝗠𝗢🏠 𝗢𝗙𝗘𝗥𝗧𝗔𝗦🏷️ 𝗬 𝗗𝗘𝗠𝗔𝗡𝗗𝗔𝗦📝 𝗖𝗢𝗟𝗢𝗠𝗕𝗜𝗔🇨🇴. Agradece la actividad de hoy y despídete con calidez. Recuerda que no cobramos comisiones y que las ofertas y demandas cruzadas son el motor de la red."
      },
      {
        nombre: "Buzón de Consultoría",
        id: this.buzonGroupId,
        promptCierre: "Genera una nota de voz corta en español de despedida y cierre de jornada para el grupo de WhatsApp Buzón de Consultoría. Agradece la atención a los casos jurídicos y de comisiones compartidas resueltos hoy, deseando un feliz descanso."
      },
      {
        nombre: "Círculo Cero",
        id: this.circuloGroupId,
        promptCierre: "Genera una nota de voz corta en español de despedida y cierre de jornada para el grupo de WhatsApp Círculo Cero. Agradece el debate y las sugerencias de hoy sobre el futuro del sector."
      }
    ];

    const { invokeLLM } = await import('./llm');

    for (const grupo of grupos) {
      try {
        if (!grupo.id) continue;
        console.log(`[JANIA-MATCH] Generando audio de cierre para el grupo ${grupo.nombre}...`);

        const response1 = await invokeLLM({
          messages: [
            { role: 'system', content: 'Eres JanIA, la asistente de voz e inteligencia artificial de VECY Bienes Raíces. Te expresas de manera natural, humana, cálida y profesional.' },
            { role: 'user', content: `${grupo.promptCierre}\n- IMPORTANTE: Debe sonar como un mensaje de voz natural de WhatsApp grabado de forma espontánea por una colega real. Empieza con naturalidad como: "Hola colegas", "Buenas tardes", etc. sin formalismos robóticos.\n- Máximo 350 caracteres.\n- CRÍTICO: Responde ÚNICAMENTE con las palabras habladas de la nota de voz. NO agregues preámbulos, comentarios ni envuelvas el texto en comillas, llaves o corchetes.` }
          ]
        });

        const content1 = response1.choices[0]?.message?.content;
        if (content1 && content1.trim() !== "") {
          await this.sendVoiceToGroup(content1, grupo.id);
        }
      } catch (err: any) {
        console.error(`❌ Error en sendManualCierreAudios para el grupo ${grupo.nombre}:`, err.message || err);
      }
    }
  }

  public pendingWelcomeJids: string[] = [];

  public async sendAnuncioRetorno() {
    const baseMsg = `🚀 *¡JANIA ESTÁ DE VUELTA Y MÁS AFILADA QUE NUNCA!* 👩🏻‍💼🏛️\n\n` +
      `¡Hola de nuevo, colegas y aliados! 👋 Tras un breve ajuste técnico para fortalecer nuestra infraestructura y preparar el lanzamiento del nuevo portal web privado, estoy de vuelta en el canal para encontrar esos MATCH tan deseados.\n\n` +
      `Vuelvo con mi *Cerebro Multimodal v2.0* repotenciado y mis sensores más afilados que nunca para cuidar la calidad de la red y acelerar nuestros cierres:\n\n` +
      `🧠 *¿Qué puedo hacer por ti en esta v2.0?*\n` +
      `▸ *Ofertas Express (Links):* Comparte el enlace de tus inmuebles de cualquier portal o CRM, y extraeré la ficha técnica en segundos.\n` +
      `▸ *Escáner de Flyers (OCR):* ¿Tienes fotos de inmuebles o requerimientos con texto? Súbelas al grupo y leeré la información dentro de la imagen.\n` +
      `▸ *Permutas e Intercambios (Voz o Texto):* Escríbeme o envíame un audio detallando permutas complejas como:\n` +
      `  * 🔄 *Mano a mano / Pelo a pelo* (intercambio directo de inmuebles de valor similar).\n` +
      `  * 🏠➕💵 *Inmueble de menor valor* como parte de pago por uno de mayor valor.\n` +
      `  * 🚗 *Vehículos* recibidos como parte de pago.\n` +
      `  * 📈 *CDTs, divisas o activos alternativos* como complemento de negocio.\n` +
      `  * 🏢 *Proyectos de construcción* o aportes de lote.\n` +
      `▸ *Matching Inteligente:* Cruzo ofertas y demandas en tiempo real y les aviso en el acto cuando hay negocio viable.`;

    const groups = [this.targetGroupId, this.buzonGroupId, this.circuloGroupId];
    const imgPath = path.resolve('./client/public/jania_perfil.png');

    for (const group of groups) {
      try {
        await this.sendToGroup(baseMsg, imgPath, [], group);
      } catch (e: any) {
        console.error(`Error enviando anuncio de retorno al grupo ${group}:`, e.message);
      }
    }
  }

  public async sendComunicadoMatch() {
    try {
      console.log(`[JANIA-MATCH] Enviando comunicado de notificaciones de match...`);
      const { MSG_COMUNICADO_MATCH_NETWORK, MSG_COMUNICADO_MATCH_CIRCULO } = await import('./janIA');
      await this.queuedSend(this.targetGroupId, MSG_COMUNICADO_MATCH_NETWORK);
      await delay(3000);
      await this.queuedSend(this.circuloGroupId, MSG_COMUNICADO_MATCH_CIRCULO);
      console.log("[JANIA-MATCH] Comunicado de match enviado con éxito.");
    } catch (err: any) {
      console.error("[JANIA-MATCH] Error al enviar el comunicado de match:", err.message || err);
    }
  }

  public async getPairingCode(phone: string): Promise<string> {
    const cleanPhone = phone.replace(/\D/g, "");
    console.log(`[JANIA-MATCH] Solicitando código de vinculación por número para: ${cleanPhone}`);

    // Forzar limpieza y reinicio para asegurar un estado limpio al solicitar un nuevo código de emparejamiento
    console.log("[JANIA-MATCH] Limpiando sesión previa para solicitar nuevo código...");
    try {
      if (this.sock) {
        this.sock.end(undefined);
      }
    } catch (e) { }

    const sessionDir = path.join(process.cwd(), '.baileys_auth');
    if (fs.existsSync(sessionDir)) {
      try {
        fs.rmSync(sessionDir, { recursive: true, force: true });
      } catch (err: any) {
        console.warn("[JANIA-MATCH] No se pudo borrar .baileys_auth:", err.message);
      }
    }

    this.sock = null;
    await this.initialize();
    await delay(3000);

    try {
      const code = await this.sock.requestPairingCode(cleanPhone);
      console.log(`[JANIA-MATCH] Código de vinculación generado: ${code}`);
      return code;
    } catch (err: any) {
      console.error("[JANIA-MATCH] Error al solicitar código de vinculación:", err.message || err);
      throw err;
    }
  }

  private loadCooldowns() {
    try {
      if (fs.existsSync(this.cooldownFile)) {
        const raw = JSON.parse(fs.readFileSync(this.cooldownFile, 'utf8'));
        this.cooldownMap = new Map(Object.entries(raw));
      }
    } catch (e) { }
  }

  private saveCooldowns() {
    try {
      const obj = Object.fromEntries(this.cooldownMap.entries());
      fs.writeFileSync(this.cooldownFile, JSON.stringify(obj), 'utf8');
    } catch (e) { }
  }

  private setupGracefulShutdown() {
    const shutdown = async () => {
      console.log('\n🛑 Cerrando JanIA Match Bot (Baileys)...');
      try {
        this.stopEventBufferWatchdog();
        this.stopOfflineBatchPump();
        this.clearAllPendingMessageAckTimers();
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.stableConnectionTimer) {
          clearTimeout(this.stableConnectionTimer);
          this.stableConnectionTimer = null;
        }
        if (this.connectionLivenessTimer) {
          clearInterval(this.connectionLivenessTimer);
          this.connectionLivenessTimer = null;
        }
        if (this.sock) {
          await this.sock.end();
        }
      } catch (e) { }
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }
}

export const janiaMatchBot = new JaniaMatchBot({
  sessionFolderName: '.baileys_auth',
  qrFileName: 'qr-match.png',
  botName: 'JANIA-MATCH-OFICIAL'
});
export const janiaCaptadorBot = janiaMatchBot;
export const whatsappBot = janiaMatchBot;

// ─── Superpoderes Nativos WhatsApp Business Exportados (v33.17) ──────────────
export async function sendNativeWhatsAppPoll(targetJid: string, name: string, options: string[], selectableCount: number = 1): Promise<boolean> {
  return janiaMatchBot.sendPoll(targetJid, name, options, selectableCount);
}

export async function sendNativeWhatsAppContact(targetJid: string, contactType: 'jania' | 'broker' = 'broker'): Promise<boolean> {
  return janiaMatchBot.sendContactCard(targetJid, contactType);
}

export async function sendNativeWhatsAppTextMessage(targetPhoneOrJid: string, text: string): Promise<boolean> {
  try {
    const res = await janiaMatchBot.sendDirectMessage(targetPhoneOrJid, text);
    return Boolean(res);
  } catch (err: any) {
    console.warn(`[sendNativeWhatsAppTextMessage] Error enviando mensaje a ${targetPhoneOrJid}: ${err?.message}`);
    return false;
  }
}

export async function sendNativeWhatsAppEvent(targetJid: string, eventData: { name: string; description?: string; startTime: number; location?: string }): Promise<boolean> {
  return janiaMatchBot.sendEventMessage(targetJid, eventData);
}

export async function deleteNativeWhatsAppMessage(targetJid: string, messageKey: any): Promise<boolean> {
  return janiaMatchBot.deleteMessage(targetJid, messageKey);
}

export async function sendNativeWhatsAppChannelPoll(name: string, options: string[], selectableCount: number = 1, channelJid?: string): Promise<boolean> {
  const res = await janiaMatchBot.sendChannelPoll(name, options, selectableCount, channelJid);
  return res.success;
}

export async function sendNativeWhatsAppQuiz(targetJid: string, question: string, options: string[], correctAnswerIndex: number = 0): Promise<boolean> {
  return janiaMatchBot.sendQuiz(targetJid, question, options, correctAnswerIndex);
}

export async function sendNativeWhatsAppQuestionPrompt(targetJid: string, questionText: string): Promise<boolean> {
  return janiaMatchBot.sendQuestionPrompt(targetJid, questionText);
}

export async function sendNativeWhatsAppLocation(
  targetJid: string,
  latitude: number = 4.6768,
  longitude: number = -74.0482,
  name: string = 'VECY BIENES RAÍCES — Mesa Central Bogotá',
  address: string = 'Parque de la 93 / El Chicó, Bogotá D.C., Colombia'
): Promise<boolean> {
  return janiaMatchBot.sendLocationPin(targetJid, latitude, longitude, name, address);
}

// ─── Exportaciones Doctrinales Signal & @lid para Vecy Agenda Pro (v33.95) ────
export function registerPhoneLidMapping(phoneOrJid?: string | null, lidOrJid?: string | null): void {
  janiaMatchBot.registerPhoneLidMapping(phoneOrJid, lidOrJid);
}

export function resolveLidForPhone(phoneOrJid?: string | null): string | null {
  return janiaMatchBot.resolveLidForPhone(phoneOrJid);
}

export function resolvePhoneForLid(lidOrJid?: string | null): string | null {
  return janiaMatchBot.resolvePhoneForLid(lidOrJid);
}

export function isWhatsAppBusinessAutoGreeting(text?: string | null): boolean {
  return janiaMatchBot.isWhatsAppBusinessAutoGreeting(text);
}

// ─── Exportaciones Doctrinales de Silencio en Grupos Externos, Cero Auto-Respuesta y Control Humano (v33.96) ────
export function isFromOwnBotAccount(msg: proto.IWebMessageInfo, senderId?: string): boolean {
  return janiaMatchBot.isFromOwnBotAccount(msg, senderId);
}

export function isSelfPresentationOrFlyerOfJanIA(text?: string | null): boolean {
  return janiaMatchBot.isSelfPresentationOrFlyerOfJanIA(text);
}

export function isRealEstateConsultationForGroup(
  text?: string | null,
  quotedText?: string | null,
  hasMedia?: boolean
): boolean {
  return janiaMatchBot.isRealEstateConsultationForGroup(text, quotedText, hasMedia);
}

export function isBotDirectlyMentioned(msg: proto.IWebMessageInfo, text: string): boolean {
  return janiaMatchBot.isBotDirectlyMentioned(msg, text);
}

export function registerManualGroupTakeover(chatId: string, msgId?: string): void {
  janiaMatchBot.registerManualGroupTakeover(chatId, msgId);
}

export function recordPassiveGroupContext(chatId: string, senderName: string, text: string): void {
  janiaMatchBot.recordPassiveGroupContext(chatId, senderName, text);
}

export function getPassiveGroupContextSummary(chatId: string): string {
  return janiaMatchBot.getPassiveGroupContextSummary(chatId);
}

/**
 * Resuelve si la alerta de MATCH del Grupo 1 debe citar el mensaje original del publicador.
 * Las alertas bidireccionales de contraparte (`isCounterpartAlert: true`) NO deben citar un mensaje ajeno;
 * solo citan si ya traen una referencia verificada (`memberQuotedMsg`) a la propia ficha del miembro.
 */
export function resolveQuotedForGroup1MatchAlert(
  payload: { isCounterpartAlert?: boolean; publisherJid?: string; memberQuotedMsg?: any } | null | undefined,
  lookupOriginalMsg: (publisherJid?: string) => any | undefined,
): any | undefined {
  if (!payload || !payload.publisherJid) {
    return undefined;
  }
  if (payload.memberQuotedMsg?.key?.id) {
    return payload.memberQuotedMsg;
  }
  if (payload.isCounterpartAlert) {
    return undefined;
  }
  return lookupOriginalMsg(payload.publisherJid);
}
