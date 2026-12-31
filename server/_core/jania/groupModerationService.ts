/**
 * JanIA Group Moderation Service - VECY BIENES RAÍCES (v34.56)
 * Política unificada de moderación para los 3 grupos oficiales de WhatsApp:
 * - Borrado real como administradora (soporte LID + PN en Baileys).
 * - Menciones reales en azul (@<digitos>) y soporte @todos para comunicados generales.
 * - Manejo inteligente de videos publicitarios de inmuebles en Grupo 1 (no borrar si son inmuebles;
 *   orientar si faltan título, características, descripción, contacto o condiciones 50/50 / tercerías).
 * - Eliminación de ipso facto para autopromoción de servicios, marketing, política, ventas ajenas y spam.
 */
import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { checkStrictOffTopic, esMensajeSpamOBasura, hasStrongRealEstateListingSignals } from "./heuristics";

export type OfficialGroupKey = "grupo1" | "grupo2" | "grupo3";

export type GroupModerationAction =
  | "ALLOW"
  | "GUIDE_VIDEO_KEEP"
  | "DELETE_SILENT"
  | "DELETE_AND_WARN"
  | "DELETE_AND_REDIRECT_LISTING"
  | "DELETE_AND_REDIRECT_QUERY";

export interface GroupModerationDecision {
  action: GroupModerationAction;
  shouldDelete: boolean;
  reactionEmoji: string;
  warningMessage?: string;
  reason?: string;
  missingVideoFields?: string[];
}

export interface GroupParticipantLike {
  id?: string;
  lid?: string;
  phoneNumber?: string;
  admin?: string | null;
}

const DEFAULT_BOT_IDENTIFIERS = ["573192919978", "167108705018103"];
const DEFAULT_ADMIN_PHONE_IDENTIFIERS = [
  "3192919978",
  "573192919978",
  "3166569719",
  "573166569719",
  "3188096811",
  "573188096811",
  "3118536968",
  "573118536968",
  "167108705018103",
  "182781141344345",
  "225954035179724",
  "218820279050385",
];

function isOfficialVecyReferenceUrl(textLower: string): boolean {
  return (
    textLower.includes("vecygroup.com") ||
    textLower.includes("vecy-bienes-raices") ||
    textLower.includes("vecybienesraices") ||
    textLower.includes("fzpr8ha78pwi7egrmrfhc6") ||
    textLower.includes("kph8ty80idk5c7pm87r1ae") ||
    textLower.includes("ltismpxgug1fxbvohdjqcm") ||
    textLower.includes("ltismpxgug1fxbvohdjqcm") ||
    textLower.includes("0029vb5iyuycmy0a94zqti1b")
  );
}

function normalizeJidSimple(jid?: string | null): string {
  if (!jid || typeof jid !== "string") return "";
  const trimmed = jid.trim();
  if (!trimmed) return "";
  if (trimmed.includes("@")) {
    const [userPart, domainPart] = trimmed.split("@");
    const cleanUser = userPart.split(":")[0];
    return `${cleanUser}@${domainPart}`;
  }
  return `${trimmed.replace(/\D/g, "")}@s.whatsapp.net`;
}

function extractCoreId(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  return raw.trim().split("@")[0].split(":")[0].toLowerCase();
}

/**
 * Construye una etiqueta @usuario válida para WhatsApp/Baileys que se renderiza en azul
 * cuando `mentionJid` se incluye en el array `mentions` del payload.
 */
export function buildBlueMentionTag(
  participantJid: string,
  fallbackDisplayName?: string,
): { mentionText: string; mentionJid: string; digits: string } {
  const normalizedJid = normalizeJidSimple(participantJid);
  const digits = extractCoreId(normalizedJid).replace(/\D/g, "");
  if (digits.length >= 5) {
    return {
      mentionText: `@${digits}`,
      mentionJid: normalizedJid,
      digits,
    };
  }
  const cleanFallback = String(fallbackDisplayName || "colega").trim() || "colega";
  return {
    mentionText: cleanFallback,
    mentionJid: normalizedJid,
    digits: "",
  };
}

/**
 * Construye el arreglo `mentions` con todos los participantes del grupo (excluyendo a JanIA)
 * para menciones grupales @todos desde cuenta administradora.
 */
export function buildGroupAllMentions(
  participants: GroupParticipantLike[] | undefined,
  botIdentifiers: string[] = [],
): string[] {
  if (!Array.isArray(participants) || participants.length === 0) return [];
  const botSet = new Set<string>(
    [...DEFAULT_BOT_IDENTIFIERS, ...botIdentifiers]
      .map((id) => extractCoreId(id))
      .filter(Boolean),
  );

  const seen = new Set<string>();
  const mentions: string[] = [];

  for (const participant of participants) {
    const rawId = participant?.id || participant?.lid || participant?.phoneNumber || "";
    const normalized = normalizeJidSimple(rawId);
    const core = extractCoreId(normalized);
    const altLidCore = extractCoreId(participant?.lid);
    const altPnCore = extractCoreId(participant?.phoneNumber);
    if (!normalized) continue;
    if (botSet.has(core) || (altLidCore && botSet.has(altLidCore)) || (altPnCore && botSet.has(altPnCore))) {
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      mentions.push(normalized);
    }
  }

  return mentions;
}

/**
 * Verifica si JanIA es administradora del grupo soportando identificadores PN (@s.whatsapp.net)
 * y LID (@lid) en Baileys moderno.
 */
export function isBotGroupAdmin(
  participants: GroupParticipantLike[] | undefined,
  botUser?: { id?: string; lid?: string } | null,
): boolean {
  if (!Array.isArray(participants) || participants.length === 0) return false;
  const botCores = new Set<string>(
    [...DEFAULT_BOT_IDENTIFIERS, botUser?.id || "", botUser?.lid || ""]
      .map((item) => extractCoreId(item))
      .filter(Boolean),
  );

  for (const participant of participants) {
    const isAdminRole = participant?.admin === "admin" || participant?.admin === "superadmin";
    if (!isAdminRole) continue;
    const candidateCores = [
      extractCoreId(participant?.id),
      extractCoreId(participant?.lid),
      extractCoreId(participant?.phoneNumber),
    ].filter(Boolean);
    if (candidateCores.some((core) => botCores.has(core))) {
      return true;
    }
  }

  return false;
}

/**
 * Verifica si el remitente del mensaje es administrador del grupo o línea administrativa oficial
 * (como +573166569719, fundadores Eduardo/Jani o cualquier admin/superadmin de `participants`),
 * garantizando soporte tanto para JID telefónico como para @lid en Baileys.
 */
export function isSenderGroupAdmin(
  participants: GroupParticipantLike[] | undefined,
  ...senderCandidates: Array<string | null | undefined>
): boolean {
  const candidateCores = new Set<string>(
    senderCandidates.map((item) => extractCoreId(item)).filter(Boolean),
  );
  if (candidateCores.size === 0) return false;

  for (const core of Array.from(candidateCores)) {
    const digitsOnly = core.replace(/\D/g, "");
    if (
      DEFAULT_ADMIN_PHONE_IDENTIFIERS.some(
        (adminId) => core === adminId || (digitsOnly.length >= 10 && adminId.endsWith(digitsOnly.slice(-10))),
      )
    ) {
      return true;
    }
  }

  if (!Array.isArray(participants) || participants.length === 0) return false;

  for (const participant of participants) {
    const isAdminRole = participant?.admin === "admin" || participant?.admin === "superadmin";
    if (!isAdminRole) continue;
    const participantCores = [
      extractCoreId(participant?.id),
      extractCoreId(participant?.lid),
      extractCoreId(participant?.phoneNumber),
    ].filter(Boolean);
    if (participantCores.some((pCore) => candidateCores.has(pCore))) {
      return true;
    }
  }

  return false;
}

/**
 * Detecta invitaciones a otros grupos/canales externos, transmisiones Zoom/Meet/Teams/Lives
 * o invitaciones a redes sociales externas en grupos oficiales.
 * Protege enlaces y redes oficiales de VECY BIENES RAÍCES.
 */
export function detectExternalInvitationOrSocialPromo(text: string): { isExternalInvite: boolean; reason?: string } {
  if (!text || typeof text !== "string") return { isExternalInvite: false };
  const clean = text.trim();
  if (!clean) return { isExternalInvite: false };

  // Extraer todas las URLs para discriminar si hay alguna ajena a VECY y portales inmobiliarios reales
  const urls = clean.match(/https?:\/\/[^\s)]+|(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/[^\s)]+/gi) || [];
  const externalUrls = urls.filter((u) => !isOfficialVecyReferenceUrl(u.toLowerCase()));
  const textWithoutOfficialVecyUrls = urls.reduce((acc, u) => {
    return isOfficialVecyReferenceUrl(u.toLowerCase()) ? acc.split(u).join(" ") : acc;
  }, clean);

  // 1. Invitaciones a transmisiones por Zoom / Google Meet / Teams / Webex / Lives de terceros
  const hasMeetingPlatformUrl = externalUrls.some((u) =>
    /(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|streamyard\.com|youtube\.com\/live|youtu\.be|fb\.watch|facebook\.com\/.*\/videos|facebook\.com\/.*\/live|instagram\.com\/.*\/live|tiktok\.com\/.*\/live)/i.test(
      u,
    ),
  );
  const hasMeetingInvitePhrase =
    /\b(?:link\s+de\s+(?:zoom|meet|teams|la\s+reuni[oó]n)|sala\s+de\s+zoom|con[eé]ctate\s+(?:al|por)\s+(?:zoom|meet|live)|reuni[oó]n\s+(?:por|en)\s+(?:zoom|meet|google\s+meet)|transmisi[oó]n\s+en\s+vivo|en\s+vivo\s+(?:hoy|por\s+(?:zoom|meet|instagram|facebook|tiktok|youtube))|invitaci[oó]n\s+al\s+(?:live|zoom|meet|webinar)|id\s+de\s+reuni[oó]n\s*[:#]?\s*\d{6,})\b/i.test(
      textWithoutOfficialVecyUrls,
    );
  if (hasMeetingPlatformUrl || hasMeetingInvitePhrase) {
    return {
      isExternalInvite: true,
      reason: "invitaciones a transmisiones, Zoom, Google Meet o eventos externos",
    };
  }

  // 2. Invitaciones a otros grupos o canales externos
  const hasExternalGroupUrl = externalUrls.some((u) =>
    /(?:chat\.whatsapp\.com\/|whatsapp\.com\/channel\/|t\.me\/|telegram\.me\/|discord\.gg\/|discord\.com\/invite\/)/i.test(
      u,
    ),
  );
  const hasExternalGroupInvitePhrase =
    /\b(?:[uú]nete\s+a\s+(?:mi|nuestro|este)\s+(?:grupo|canal|comunidad)|link\s+de\s+(?:mi|nuestro)\s+(?:grupo|canal)|te\s+invito\s+a\s+(?:mi|nuestro)\s+(?:grupo|canal)|canal\s+de\s+telegram|nuevo\s+grupo\s+inmobiliario|otro\s+grupo\s+de\s+whatsapp)\b/i.test(
      textWithoutOfficialVecyUrls,
    );
  if (hasExternalGroupUrl || hasExternalGroupInvitePhrase) {
    return {
      isExternalInvite: true,
      reason: "invitaciones a otros grupos o canales externos",
    };
  }

  // 3. Invitaciones a redes sociales externas (Instagram, Facebook, TikTok, YouTube, LinkedIn, X/Twitter, Linktree)
  // Excluye videos o fichas de portales inmobiliarios legítimos y enlaces oficiales de VECY.
  const hasExternalSocialUrl = externalUrls.some((u) =>
    /(?:instagram\.com\/|facebook\.com\/|fb\.com\/|tiktok\.com\/|youtube\.com\/(?:@|channel\/|c\/|user\/)|linkedin\.com\/(?:in|company)\/|(?:twitter|x)\.com\/|threads\.net\/|kwai\.com\/|linktr\.ee\/)/i.test(
      u,
    ),
  );
  const hasSocialPromoPhrase =
    /\b(?:s[ií]gueme\s+en\s+(?:instagram|facebook|tiktok|youtube|linkedin|redes)|s[ií]guenos\s+en\s+(?:instagram|facebook|tiktok|youtube|nuestras\s+redes)|suscr[ií]bete\s+a\s+(?:mi|nuestro)\s+canal|visita\s+(?:mi|nuestro)\s+perfil\s+de\s+(?:instagram|facebook|tiktok)|dale\s+like\s+y\s+comparte\s+(?:nuestra\s+p[aá]gina|este\s+reel))\b/i.test(
      textWithoutOfficialVecyUrls,
    );
  if (hasExternalSocialUrl || hasSocialPromoPhrase) {
    return {
      isExternalInvite: true,
      reason: "invitaciones a redes sociales externas",
    };
  }

  return { isExternalInvite: false };
}

/**
 * Construye el nodo binario <chatstate> normalizado para WhatsApp/Baileys sin sufijo :device
 * y respetando @lid vs @s.whatsapp.net tanto en DMs como en grupos (addressingMode: 'lid' vs 'pn').
 */
export function buildNormalizedChatStateNode(
  type: "composing" | "recording" | "paused",
  targetJid: string,
  botUser?: { id?: string; lid?: string } | null,
  groupAddressingMode?: "lid" | "pn" | null,
): {
  tag: "chatstate";
  attrs: { from: string; to: string };
  content: Array<{ tag: string; attrs: Record<string, string> }>;
} {
  const botPnJid = normalizeJidSimple(botUser?.id || "573192919978@s.whatsapp.net");
  const botLidJid = normalizeJidSimple(botUser?.lid || "167108705018103@lid");

  let fromJid = botPnJid;
  if (targetJid.endsWith("@lid")) {
    fromJid = botLidJid;
  } else if (targetJid.endsWith("@g.us")) {
    fromJid = groupAddressingMode === "lid" ? botLidJid : botPnJid;
  }

  return {
    tag: "chatstate",
    attrs: {
      from: fromJid,
      to: targetJid,
    },
    content: [
      {
        tag: type === "recording" ? "composing" : type,
        attrs: type === "recording" ? { media: "audio" } : {},
      },
    ],
  };
}

/**
 * Determina el modo de direccionamiento del grupo ('lid' o 'pn') a partir de sus metadatos.
 */
export function detectGroupAddressingMode(metadata: any): "lid" | "pn" {
  if (metadata?.addressingMode === "lid") return "lid";
  if (metadata?.addressingMode === "pn") return "pn";
  const participants = metadata?.participants;
  if (Array.isArray(participants) && participants.length > 0) {
    let lidCount = 0;
    let pnCount = 0;
    for (const p of participants) {
      const id = String(p?.id || "");
      if (id.endsWith("@lid")) lidCount++;
      else if (id.endsWith("@s.whatsapp.net")) pnCount++;
    }
    if (lidCount > pnCount) return "lid";
  }
  return "pn";
}

/**
 * Construye una llave `msg.key` completa para borrar mensajes de otros usuarios en grupo como admin.
 */
export function buildGroupDeleteKey(
  chatId: string,
  msgKey: any,
  fallbackParticipantJid?: string,
): any {
  const remoteJid = normalizeJidSimple(msgKey?.remoteJid || chatId);
  const participant = msgKey?.participant
    ? normalizeJidSimple(msgKey.participant)
    : fallbackParticipantJid
      ? normalizeJidSimple(fallbackParticipantJid)
      : undefined;

  return {
    remoteJid,
    fromMe: false,
    id: msgKey?.id,
    ...(participant ? { participant } : {}),
  };
}

/**
 * Detecta autopromoción de servicios inmobiliarios o de otra índole (marketing, pauta,
 * cursos/webinars para agentes, fotografía/renders/drones, créditos/seguros/remodelación externos,
 * agencia buscando consignaciones, etc.) evitando falsos positivos en ofertas o demandas de inmuebles reales.
 */
export function detectServiceSelfPromotion(text: string): { isSelfPromotion: boolean; reason?: string } {
  if (!text || typeof text !== "string") return { isSelfPromotion: false };
  const clean = text.trim();
  if (!clean) return { isSelfPromotion: false };

  const concreteListingOperation =
    /\b(?:vendo|se\s+vende|arriendo|se\s+arrienda|alquilo|se\s+alquila|busco|requiero|compro|permuto|se\s+permuta)\s+(?:un|una|este|esta|lindo|hermoso|espectacular|amplio|amplia)?\s*(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|penthouse|apartaestudio|caba[ñn]a)\b/i.test(
      clean,
    );

  // Primero: patrones inequívocos de autopromoción de servicios / marketing / consultoría externa
  const explicitServicePromoRules: Array<{ regex: RegExp; reason: string }> = [
    {
      regex:
        /\b(?:ofrezco\s+(?:mis\s+)?servicios|ofrecemos\s+servicios\s+de|prestamos\s+servicios\s+de|portafolio\s+de\s+servicios|contrat[aá](?:nos|me)\s+para)\b/i,
      reason: "autopromoción o oferta comercial de servicios",
    },
    {
      regex:
        /\b(?:consigna\s+(?:tu|su)\s+inmueble\s+conmigo|te\s+ayudo\s+a\s+vender\s+(?:tu|su)\s+(?:casa|apto|apartamento|finca|inmueble|propiedad)|vendemos\s+(?:tu|su)\s+inmueble\s+en\s+\d+\s+d[ií]as|somos\s+tu\s+mejor\s+aliado\s+para\s+vender|publica\s+tus\s+inmuebles\s+en\s+(?:nuestra|mi)\s+(?:plataforma|red|app|portal))\b/i,
      reason: "autopromoción de captación o servicios inmobiliarios",
    },
    {
      regex:
        /\b(?:agencia\s+de\s+marketing|marketing\s+inmobiliario|marketing\s+digital|servicios?\s+de\s+marketing|hacer\s+campa[ñn]as\s+conmigo|campa[ñn]as\s+(?:conmigo|publicitarias|de\s+marketing|en\s+meta)|implemento\s+tus\s+campa[ñn]as|manejo\s+de\s+redes|manejamos\s+tus\s+redes|mi\s+algoritmo\s+est[aá]|pauta\s+(?:en\s+)?(?:meta|facebook|instagram|tiktok|google)|tr[aá]fico\s+pago|trafficker|media\s+buyer|generamos\s+leads|generaci[oó]n\s+de\s+leads|prospectos\s+calificados|conseguimos\s+clientes\s+potenciales|dise[ñn]o\s+(?:de\s+)?(?:flyers?|videos?|renders?|recorridos?\s+virtuales?)|fotograf[ií]a\s+y\s+video\s+(?:con\s+dron|inmobiliari[ao])|community\s+manager|embudo\s+de\s+ventas|funnel\s+inmobiliario|crm\s+inmobiliario)\b/i,
      reason: "publicidad de servicios de marketing, campañas, diseño, leads o software",
    },
    {
      regex:
        /\b(?:tramitamos\s+(?:tu|su)\s+cr[eé]dito|pr[eé]stamos?\s+(?:inmediatos?|f[aá]ciles?|sobre\s+hipoteca|por\s+libranza|sin\s+codeudor)|cr[eé]ditos\s+de\s+libre\s+inversi[oó]n|seguros?\s+de\s+(?:vida|arrendamiento|todo\s+riesgo)|p[oó]lizas?\s+de\s+cumplimiento|servicios\s+de\s+(?:mudanza|acarreo|remodelaci[oó]n|pintura|plomer[ií]a|aseo|fumigaci[oó]n)|hacemos\s+aval[uú]os\s+certificados\s+(?:cont[aá]ct|escr[ií]b))\b/i,
      reason: "promoción de servicios financieros, seguros, mudanzas o afines no autorizados",
    },
    {
      regex:
        /\b(?:curso\s+para\s+(?:agentes|asesores|brokers)|capacitaci[oó]n\s+inmobiliaria|mentor[ií]a\s+(?:para\s+)?inmobiliari[ao]s?|masterclass|webinar|taller\s+de\s+cierre|entrenamiento\s+en\s+ventas|cupos\s+limitados\s+inscr[ií]bete)\b/i,
      reason: "promoción de cursos, mentorías, talleres o eventos externos",
    },
    {
      regex:
        /\b(?:oportunidad\s+de\s+negocio|[uú]nete\s+a\s+mi\s+equipo|trabaja\s+con\s+nosotros\s+como\s+asociado|reclutamos\s+asesores|importamos\s+y\s+vendemos|venta\s+de\s+(?:veh[ií]culos|carros|motos|maquinaria|ropa|tecnolog[ií]a|suplementos))\b/i,
      reason: "promoción comercial, reclutamiento o ventas ajenas al canal",
    },
  ];

  for (const rule of explicitServicePromoRules) {
    if (rule.regex.test(clean)) {
      // No castigar consultas genuinas dirigidas a JanIA pidiendo asesoría (sin autopromoción ni pauta propia)
      const isDirectQuestionToJania =
        /^\s*(?:¡?\s*(?:hola|buen(?:os|as)\s+(?:d[ií]as|tardes|noches))\s*,?\s*)?@?jania\b/i.test(clean) &&
        /(?:\?|\b(?:c[oó]mo|dame|ay[uú]dame|qu[eé]\s+opinas|recomiendas|ideas?)\b)/i.test(clean) &&
        !/\b(?:ofrezco|ofrecemos|prestamos|conmigo|implemento|manejamos|contrat[aá]|inscr[ií]bete|cupos|precio\s+de\s+oferta)\b/i.test(
          clean,
        );
      if (isDirectQuestionToJania) {
        return { isSelfPromotion: false };
      }
      // Si simultáneamente es una ficha inmobiliaria real con precio/área (no agencia de marketing/curso), permitirla
      const isHardNonListing = /agencia\s+de\s+marketing|pauta|tr[aá]fico\s+pago|masterclass|webinar|curso|mentor[ií]a|community\s+manager|crm\s+inmobiliario|hacer\s+campa[ñn]as\s+conmigo|implemento\s+tus\s+campa[ñn]as/i.test(
        clean,
      );
      if (!isHardNonListing && concreteListingOperation && hasStrongRealEstateListingSignals(clean)) {
        return { isSelfPromotion: false };
      }
      return { isSelfPromotion: true, reason: rule.reason };
    }
  }

  return { isSelfPromotion: false };
}

/**
 * Detecta saludos festivos, tarjetas navideñas, de fin de año, cumpleaños o cadenas
 * de reflexión ajenas al foco inmobiliario, protegiendo ofertas/demandas reales.
 */
export function detectFestiveGreetingOrChainCard(text: string): { isFestive: boolean; reason?: string } {
  if (!text || typeof text !== "string") return { isFestive: false };
  const clean = text.trim();
  if (!clean) return { isFestive: false };
  if (hasStrongRealEstateListingSignals(clean)) return { isFestive: false };

  const hasFestiveGreeting =
    /\b(?:feliz\s+(?:navidad|nochebuena|a[ñn]o(?:\s+(?:nuevo|20\d{2}))?|fin\s+de\s+a[ñn]o|pr[oó]spero\s+a[ñn]o|inicio\s+de\s+a[ñn]o|d[ií]a\s+(?:de\s+(?:la\s+madre|las\s+madres|la\s+mujer|el\s+hombre|padre|amor\s+y\s+amistad|velitas|reyes|brujas)|festivo)|cumplea[ñn]os|semana\s+santa|pascua)|felices\s+fiestas|pr[oó]spero\s+(?:a[ñn]o(?:\s+(?:nuevo|20\d{2}))?|20\d{2})|(?:bendecido|maravilloso|venturoso|exitoso|excelente)\s+(?:a[ñn]o(?:\s+(?:nuevo|20\d{2}))?|fin\s+de\s+a[ñn]o|20\d{2})|que\s+en\s+este\s+(?:nuevo\s+)?a[ñn]o\s+20\d{2}|bienvenido\s+(?:el\s+)?(?:a[ñn]o\s+)?20\d{2}|(?:la\s+)?sagrada\s+familia|ni[ñn]o\s+dios|virgen\s+mar[ií]a|dios\s+(?:te|les|nos)\s+bendiga|habite\s+en\s+(?:tu|su|sus|nuestros?)\s+hogar(?:es)?|bendiciones\s+para\s+(?:tu|su|sus|todos\s+sus)\s+(?:hogar|hogares|familias?)|salud,\s+paz(?:\s+y|,)\s+prosperidad|novena\s+de\s+aguinaldos|tarjetas?\s+(?:navide[ñn]as?|de\s+festejo|de\s+navidad|de\s+a[ñn]o\s+nuevo)|mensaje\s+navide[ñn]o|cadena\s+de\s+oraci[oó]n|reenv[ií]a\s+esta\s+(?:oraci[oó]n|cadena|bendici[oó]n)\s+a\s+\d+)\b/i.test(
      clean,
    );

  if (hasFestiveGreeting) {
    return {
      isFestive: true,
      reason: "saludos festivos, tarjetas de Navidad/Año Nuevo, mensajes religiosos o cadenas ajenas al grupo",
    };
  }

  return { isFestive: false };
}

function getGroupIdentityExplanation(groupKey: OfficialGroupKey): {
  groupTitle: string;
  purpose: string;
  howJaniaWorks: string;
} {
  if (groupKey === "grupo1") {
    return {
      groupTitle: VECY_OFFICIAL_GROUPS.grupo1.name,
      purpose:
        "exclusivo para publicar únicamente *OFERTAS🏷️ y DEMANDAS📝 de venta, compra, arriendo, permuta o arriendo con opción de compra* de inmuebles reales en Colombia (prohibidas invitaciones a otros grupos, canales, Zoom/Meet, redes sociales, tarjetas festivas o servicios ajenos).",
      howJaniaWorks:
        "En este grupo *JanIA* opera automatizada 24/7 leyendo cada oferta y demanda con IA para registrarla en `https://vecygroup.com` (vigencia 15 días), reaccionar con el emoji de negocio, responder cuando la etiquetan con *@JanIA* y cruzarla en nuestra *Mesa de Coincidencias (Match 85%–100%)* etiquetando el código *#M...* en el grupo.",
    };
  }
  if (groupKey === "grupo2") {
    return {
      groupTitle: VECY_OFFICIAL_GROUPS.grupo2.name,
      purpose:
        "dedicado exclusivamente a *consultas jurídicas, tributarias, notariales, avalúos, estudios de títulos (CTL), normas urbanas (POT) y tips reales de corretaje inmobiliario*.",
      howJaniaWorks:
        "Aquí *JanIA* responde públicamente en texto o audio con base jurídica colombiana (Ley 820, Ley 675, DIAN, Predial, IDU, avalúos y cálculos notariales), manteniendo el canal libre de spam y publicidad.",
    };
  }
  return {
    groupTitle: VECY_OFFICIAL_GROUPS.grupo3.name,
    purpose:
      "enfocado en el *Proyecto VECY BIENES RAÍCES*, su modelo colaborativo, uso de la plataforma `https://vecygroup.com`, planes, soporte tecnológico PropTech y foros inmobiliarios.",
    howJaniaWorks:
      "Aquí *JanIA* orienta a brókers, agentes y propietarios sobre cómo usar las herramientas de la plataforma, fichas marca blanca, agenda unificada y automatizaciones del ecosistema VECY.",
  };
}

export function buildDeletedOffTopicWarning(params: {
  groupKey: OfficialGroupKey;
  participantJid: string;
  reason: string;
  fallbackName?: string;
}): string {
  const { mentionText } = buildBlueMentionTag(params.participantJid, params.fallbackName);
  const info = getGroupIdentityExplanation(params.groupKey);

  return (
    `🚫 *MENSAJE ELIMINADO — MODERACIÓN VECY BIENES RAÍCES* 🚫\n\n` +
    `Hola ${mentionText} 👋🏻, como administradora del grupo acabo de *eliminar de inmediato* tu publicación.\n\n` +
    `📌 *Motivo:* No se permite *${params.reason}* en este canal.\n\n` +
    `🏠 *¿De qué trata este grupo (${info.groupTitle})?*\n` +
    `Es un espacio ${info.purpose}\n\n` +
    `🤖 *¿Cómo funciona JanIA aquí?*\n` +
    `${info.howJaniaWorks}\n\n` +
    `🙏 Gracias por respetar las normas de nuestra comunidad inmobiliaria. Si necesitas publicar inmuebles hazlo en *${VECY_OFFICIAL_GROUPS.grupo1.name}* (${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}) o si tienes dudas sobre el sector pregúntame en *${VECY_OFFICIAL_GROUPS.grupo2.name}* (${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}).`
  );
}

/**
 * Evalúa un mensaje con video enviado en Grupo 1:
 * - Si el texto es spam, política, marketing o autopromoción de servicios -> DELETE_AND_WARN.
 * - Si NO es off-topic (ej. video publicitario de finca/inmueble con o sin texto): JAMÁS se borra ni se confunde
 *   con consulta jurídica. Si trae la ficha completa (título, características, descripción, contacto y condiciones
 *   de tercerías o 50/50) -> ALLOW. Si falta algo (como el caption "@todos") -> GUIDE_VIDEO_KEEP citando con @ azul.
 */
export function analyzeGroup1VideoListing(params: {
  text: string;
  participantJid: string;
  senderHadRecentListing?: boolean;
  fallbackName?: string;
}): GroupModerationDecision {
  const rawText = String(params.text || "").trim();
  const textWithoutAtAll = rawText.replace(/@todos\b|@all\b/gi, "").trim();

  const offTopic = checkStrictOffTopic(textWithoutAtAll);
  if (offTopic.isOffTopic) {
    const reason = offTopic.reason || "contenido ajeno al sector inmobiliario";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: "grupo1",
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  const externalInvite = detectExternalInvitationOrSocialPromo(textWithoutAtAll);
  if (externalInvite.isExternalInvite) {
    const reason = externalInvite.reason || "invitaciones a canales, eventos o redes sociales externas";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: "grupo1",
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  const selfPromo = detectServiceSelfPromotion(textWithoutAtAll);
  if (selfPromo.isSelfPromotion) {
    const reason = selfPromo.reason || "autopromoción o publicidad de servicios";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: "grupo1",
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  // Verificar los 5 requisitos obligatorios para aceptar videos publicitarios en Grupo 1 con máxima efectividad
  const hasTitle =
    /\b(?:se\s+)?(?:vende|vendo|arrienda|arriendo|permuta|permuto|ofrezco)\b.*\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|penthouse|apartaestudio|caba[ñn]a|predio|terreno|inmueble)\b/i.test(
      textWithoutAtAll,
    ) ||
    /^[A-ZÁÉÍÓÚÑ0-9\s🏠🏡🏢🌾📍⭐✨-]{12,}$/m.test(textWithoutAtAll);

  const hasCharacteristics =
    /\b(?:\d+[\.,]?\d*\s*(?:m2|m²|mts2?|metros|ha|hect[aá]reas?|fanegadas?|alcobas?|habitaciones?|ba[ñn]os?|garajes?|parqueaderos?)|estrato\s*\d)\b/i.test(
      textWithoutAtAll,
    ) &&
    /(?:\$\s*\d|\d+\s*(?:millones?|mil\s+millones?|m\b)|valor|precio|canon)/i.test(textWithoutAtAll);

  const hasDescription = textWithoutAtAll.length >= 45;

  const hasContactInfo =
    /(?:\+?57\s*)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}|\b(?:contacto|whatsapp|cel|celular|tel[eé]fono|llamar|escribir\s+al)\b/i.test(
      textWithoutAtAll,
    );

  const hasCommissionTerms =
    /\b(?:tercer[ií]as?|50\s*\/\s*50|50\s*y\s*50|comisi[oó]n\s*(?:compartida|del\s+\d+%|directa)|compart[eo]\s+comisi[oó]n|colegaje|solo\s+directo|no\s+tercer[ií]as?)\b/i.test(
      textWithoutAtAll,
    );

  const missingVideoFields: string[] = [];
  if (!hasTitle) missingVideoFields.push("título claro del inmueble");
  if (!hasCharacteristics) missingVideoFields.push("características técnicas completas (ubicación, área, precio/canon, alcobas/baños/parqueaderos)");
  if (!hasDescription) missingVideoFields.push("descripción comercial del inmueble");
  if (!hasContactInfo) missingVideoFields.push("datos de contacto");
  if (!hasCommissionTerms) missingVideoFields.push("condiciones de colegaje (indicar si acepta tercerías o solo 50/50)");

  if (missingVideoFields.length === 0) {
    return {
      action: "ALLOW",
      shouldDelete: false,
      reactionEmoji: "👍",
      missingVideoFields: [],
    };
  }

  const { mentionText } = buildBlueMentionTag(params.participantJid, params.fallbackName);
  const complementNote = params.senderHadRecentListing
    ? `Vi que acabas de compartir un afiche/flyer hace un instante; si este video corresponde al mismo inmueble, recuerda pegarle la ficha escrita completa al texto del grupo para que no quede incompleto en la galería. `
    : "";

  const warningMessage =
    `🎬 *GUÍA PARA VIDEOS PUBLICITARIOS EN VECY* 🎬\n\n` +
    `Hola ${mentionText} 👋🏻, *SÍ aceptamos y NO eliminamos videos publicitarios de inmuebles* (incluso si fueron creados con IA) aquí en *${VECY_OFFICIAL_GROUPS.grupo1.name}*. ${complementNote}✨\n\n` +
    `Sin embargo, para que nuestro motor de Inteligencia Artificial *JanIA* pueda leer tu oferta y cruzarla automáticamente en nuestra *Mesa de Coincidencias (Match 85%–100%)* con clientes reales, todo video debe ir acompañado en el texto de los siguientes datos completos:\n` +
    `1️⃣ *Título del inmueble* (ej. Finca en venta en Subachoque / Apto en Cedritos).\n` +
    `2️⃣ *Todas las características* (ciudad/municipio, sector, área exacta, precio o canon, estrato, habitaciones, baños y parqueaderos).\n` +
    `3️⃣ *Descripción completa* del inmueble y sus beneficios.\n` +
    `4️⃣ *Datos de contacto* claros.\n` +
    `5️⃣ *Condiciones de negociación/comisión:* aclarar expresamente si *acepta tercerías* o si trabaja *solo 50/50*.\n\n` +
    `📌 *Lo que faltó en el texto de tu video:* ${missingVideoFields.join(", ")}.\n` +
    `👉 Por favor responde citando tu video (o vuelve a pegar abajo la ficha escrita completa) para dejarlo indexado de inmediato. 🤝🏠`;

  return {
    action: "GUIDE_VIDEO_KEEP",
    shouldDelete: false,
    reactionEmoji: "🎬",
    missingVideoFields,
    warningMessage,
  };
}

const WHATSAPP_AUTO_REPLY_PATTERNS: RegExp[] = [
  /fuera de (?:mi |nuestro )?horario(?:s)? (?:laboral|de atencion|de oficina)/i,
  /en este momento (?:no me encuentro|no puedo responder|no podemos atender|no estamos disponibles|me encuentro fuera)/i,
  /gracias por (?:tu mensaje|comunicarte|escribirnos|contactarnos|escribir).{0,120}(?:revisare|respondere|responderemos|atenderemos|tan pronto|posible|horario|en breve|momento|disponible)/i,
  /(?:mensaje|respuesta) automatic[ao]/i,
  /tan pronto como (?:me |nos )?sea posible.{0,80}(?:respond|atend|comunic|revis)/i,
  /thank you for (?:your message|contacting).{0,120}(?:away|out of office|as soon as possible|business hours)/i,
  /\b(?:currently away|out of office|outside (?:my|our) business hours)\b/i,
];

/**
 * Detecta respuestas automáticas de ausencia o bienvenida de WhatsApp Business
 * (p. ej. "En este momento me encuentro fuera de mi horario laboral...") para
 * eliminarlas en silencio de los grupos oficiales sin responder como consulta.
 */
export function detectWhatsAppAutoReplyMessage(text: string): {
  isAutoReply: boolean;
  reason?: string;
} {
  if (!text || typeof text !== "string" || text.trim().length < 10) {
    return { isAutoReply: false };
  }
  if (hasStrongRealEstateListingSignals(text)) {
    return { isAutoReply: false };
  }
  const normalized = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (WHATSAPP_AUTO_REPLY_PATTERNS.some((re) => re.test(normalized))) {
    return {
      isAutoReply: true,
      reason: "respuesta automática de ausencia/saludo de WhatsApp Business",
    };
  }
  return { isAutoReply: false };
}

/**
 * Detecta groserías, vulgaridades, insultos personales, ataques malintencionados/difamación
 * contra la comunidad/VECY/JanIA o contenido sexual/ilegal en los 3 grupos oficiales.
 * Protege consultas técnico-jurídicas legítimas sobre fraude o falsa tradición.
 */
export function detectAbusiveOrMaliciousContent(text: string): {
  isAbusive: boolean;
  category?: "profanity" | "malicious_attack" | "inappropriate";
  reason?: string;
} {
  if (!text || typeof text !== "string") return { isAbusive: false };
  const clean = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length < 2) return { isAbusive: false };

  // Regla A — Groserías, vulgaridades e insultos explícitos (se aplican SIEMPRE, incluso con ?)
  const profanityRe =
    /\b(?:hijueputa|hijuemadre|hpta?s?|catrehijueputa|malparid[oa]s?|gonorreas?|carechimba|caremonda|careverga|comemierda|comepinga|mamaguevo|maric[oó]n(?:es|a|as)?|maricon(?:es|a|as)?|pirobo|pirobos|perra\s+hp|puta\s+madre|hijo\s+de\s+puta|hijos\s+de\s+puta|put[oa]s?\s+(?:grupo|bot|mierda|estafa|todos)|cabron(?:es)?|pendej[oa]s?|imbecil(?:es)?|idiotas?|estupid[oa]s?|culer[oa]s?|verga|valen?\s+verga|me\s+importa\s+un\s+culo|vayanse\s+a\s+la\s+mierda|coman?\s+mierda|mierda\s+de\s+(?:grupo|bot|sistema|pagina)|este\s+grupo\s+(?:es\s+)?una\s+mierda|una\s+mierda|ptm|ctm|hdp)\b/i;
  if (profanityRe.test(clean)) {
    return {
      isAbusive: true,
      category: "profanity",
      reason: "groserías, lenguaje vulgar o insultos que faltan al respeto a la comunidad",
    };
  }

  // Guardia anti-falso positivo para consultas técnico-jurídicas legítimas
  const isTechnicalLegalQuestion =
    /[¿?]|\b(?:como\s+(?:evito|evitar|denuncio|denunciar|detecto|detectar|procedo)|consulta|asesoria|ley\s+820|ley\s+675|ctl|tradicion\s+y\s+libertad|falsa\s+tradicion|promesa\s+de\s+compraventa|arrendatario|inquilino)\b/i.test(
      clean,
    );

  // Regla B — Comentarios malintencionados, difamación o sabotaje contra el grupo, VECY, JanIA o colegas
  if (!isTechnicalLegalQuestion) {
    const maliciousForwardRe =
      /\b(?:(?:este|ese|el)\s+grupo|vecy|jania|el\s+bot|los\s+admin(?:istradores)?)\b[^\n]{0,50}\b(?:estafa|estafadores?|robo|ladrones?|ratas?|basura|porqueria|no\s+sirve\s+para\s+nada|inservible|puro\s+humo|fraude|engano|farsa|mentira|spam|fastidio|hartera)\b/i;
    const maliciousReverseRe =
      /\b(?:basura|porqueria|estafa|fraude|mierda|ladrones?|ratas?)\s+de\s+(?:grupo|vecy|jania|bot|portal|plataforma|pagina)\b/i;
    const maliciousSabotageRe =
      /\b(?:salganse\s+de\s+este\s+grupo|no\s+(?:se\s+metan|entren|paguen|confien)\s+(?:a|en)\s+(?:este\s+grupo|vecy)|aqui\s+(?:solo\s+)?(?:estafan|roban|enganan|pierden\s+el\s+tiempo)|dejen\s+de\s+estafar|son\s+unos?\s+(?:ladrones?|estafadores?|ratas?|sinverguenzas?|descarados?))\b/i;

    if (
      maliciousForwardRe.test(clean) ||
      maliciousReverseRe.test(clean) ||
      maliciousSabotageRe.test(clean)
    ) {
      return {
        isAbusive: true,
        category: "malicious_attack",
        reason: "comentarios malintencionados, ataques o difamación contra la comunidad y sus miembros",
      };
    }
  }

  // Regla C — Contenido sexual, pornográfico, drogas o violento inapropiado
  const cleanWithoutLegitPrepaid = clean
    .replace(/\bmedicina\s+prepagada\b/gi, " ")
    .replace(/\b(?:energia|gas|agua|servicio(?:s)?|celular|sim|plan)\s+prepago\b/gi, " ");
  const inappropriateRe =
    /\b(?:porno|pornografia|onlyfans|packs?\s+(?:de\s+fotos|calientes|xxx)|nudes|sexting|servicios?\s+sexuales?|escorts?|chicas?\s+prepago|mujeres?\s+prepago|webcam\s+erotic|xxx|venta\s+de\s+(?:drogas?|marihuana|cocaina|tusi|armas?\s+de\s+fuego))\b/i;
  if (inappropriateRe.test(cleanWithoutLegitPrepaid)) {
    return {
      isAbusive: true,
      category: "inappropriate",
      reason: "contenido inapropiado, sexual o ilegal prohibido en la comunidad",
    };
  }

  return { isAbusive: false };
}

function hasAnyRealEstateVocabulary(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  return /\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|hotel|caba[ñn]a|loft|penthouse|parqueadero|garaje|inmueble|propiedad|predio|terreno|venta|vendo|arriendo|alquiler|renta|permuta|canon|m2|m²|mts|metros|alcobas?|habitaci[oó]n|ba[ñn]os?|estrato|millones|vecy|jania|inmobiliari[ao]?|bienes\s+ra[ií]ces|corretaje|hipotec|aval[uú]o|ctl)\b/i.test(
    text,
  );
}

/**
 * Política unificada de moderación previa para Grupo 1, Grupo 2 y Grupo 3.
 * Protege a los fundadores (Eduardo y Jani), elimina de ipso facto groserías, ataques malintencionados,
 * spam, política, marketing y autopromoción de servicios en todos los grupos oficiales, redirige ofertas/demandas
 * en texto/imagen fuera de Grupo 1, y orienta los videos publicitarios de inmuebles en Grupo 1 sin borrarlos.
 */
export function isOfficialVecyNotice(text: string, isAuthorizedSender: boolean): boolean {
  if (!isAuthorizedSender) return false;
  const heading = text.trimStart().split(/\r?\n/, 1)[0];
  return /^(?:📌\s*)?\*?comunicado vecy\*?$/i.test(heading.trim());
}

export function evaluateGroupModerationPolicy(params: {
  groupKey: OfficialGroupKey;
  text: string;
  hasVideo: boolean;
  hasImageOrDoc: boolean;
  isFounder?: boolean;
  senderHadRecentListing?: boolean;
  participantJid: string;
  fallbackName?: string;
}): GroupModerationDecision {
  if (params.isFounder) {
    return {
      action: "ALLOW",
      shouldDelete: false,
      reactionEmoji: "",
    };
  }

  const rawText = String(params.text || "").trim();
  const textWithoutAtAll = rawText.replace(/@todos\b|@all\b/gi, "").trim();

  // Paso 1: groserías, ataques malintencionados y contenido inapropiado (se bloquean SIEMPRE, incluso con video)
  const abusive = detectAbusiveOrMaliciousContent(textWithoutAtAll);
  if (abusive.isAbusive) {
    const reason = abusive.reason || "lenguaje vulgar, ataques o contenido inapropiado";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  // Paso 2: videos publicitarios en Grupo 1 (se orientan si son inmuebles; se borran si son spam)
  if (params.groupKey === "grupo1" && params.hasVideo) {
    return analyzeGroup1VideoListing({
      text: rawText,
      participantJid: params.participantJid,
      senderHadRecentListing: params.senderHadRecentListing,
      fallbackName: params.fallbackName,
    });
  }

  const autoReply = detectWhatsAppAutoReplyMessage(textWithoutAtAll);
  if (autoReply.isAutoReply) {
    return {
      action: "DELETE_SILENT",
      shouldDelete: true,
      reactionEmoji: "",
      reason: autoReply.reason,
    };
  }

  const strictOffTopic = checkStrictOffTopic(textWithoutAtAll);
  if (strictOffTopic.isOffTopic) {
    const reason = strictOffTopic.reason || "contenido no permitido ajeno al sector inmobiliario";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  const externalInvite = detectExternalInvitationOrSocialPromo(textWithoutAtAll);
  if (externalInvite.isExternalInvite) {
    const reason = externalInvite.reason || "invitaciones a canales, transmisiones o redes sociales externas";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  const selfPromo = detectServiceSelfPromotion(textWithoutAtAll);
  if (selfPromo.isSelfPromotion) {
    const reason = selfPromo.reason || "autopromoción o publicidad de servicios no autorizada";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  // Respaldo unificado: todo mensaje clasificado como spam/marketing/cursos por heuristics.ts
  // también debe eliminarse en los 3 Grupos Oficiales (Grupo 1, 2 y 3) antes de pasar a handlers o stickers.
  const isDirectJaniaQuestion =
    /^\s*(?:¡?\s*(?:hola|buen(?:os|as)\s+(?:d[ií]as|tardes|noches))\s*,?\s*)?@?jania\b/i.test(textWithoutAtAll) &&
    /(?:\?|\b(?:c[oó]mo|dame|ay[uú]dame|recomiendas|ideas?)\b)/i.test(textWithoutAtAll) &&
    !/\b(?:conmigo|ofrezco|ofrecemos|implemento|manejamos|inscr[ií]bete|cupos|precio\s+de\s+oferta)\b/i.test(
      textWithoutAtAll,
    );
  const heuristicSpam = esMensajeSpamOBasura(textWithoutAtAll);
  if (heuristicSpam.isSpam && !isDirectJaniaQuestion) {
    const reason = heuristicSpam.reason || "publicidad de marketing, cursos o servicios externos no autorizados";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  // Reincidentes conocidos de publicidad/marketing externos (incluyendo su WhatsApp LID verificado)
  const rawParticipantDigits = String(params.participantJid || "").split("@")[0].replace(/\D/g, "");
  const isKnownPromoRecidivist =
    rawParticipantDigits.includes("573212857044") ||
    rawParticipantDigits.includes("3212857044") ||
    rawParticipantDigits === "6206244520102";
  if (
    isKnownPromoRecidivist &&
    textWithoutAtAll.length >= 15 &&
    !hasStrongRealEstateListingSignals(textWithoutAtAll)
  ) {
    const reason = "publicidad o promoción de servicios de marketing/cursos no autorizada";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  const festive = detectFestiveGreetingOrChainCard(textWithoutAtAll);
  if (festive.isFestive) {
    const reason = festive.reason || "saludos festivos, tarjetas navideñas o cadenas ajenas al canal";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  // Paso 4: ofertas o demandas en TEXTO dentro de Grupo 2 o Grupo 3 -> eliminar y redirigir a Grupo 1
  if (
    (params.groupKey === "grupo2" || params.groupKey === "grupo3") &&
    textWithoutAtAll &&
    !isListingWorkflowQuestion(textWithoutAtAll) &&
    hasNonConsultativeListingText(textWithoutAtAll)
  ) {
    const inferredClass = detectListingClassificationFromText(textWithoutAtAll) || "INMUEBLE";
    return {
      action: "DELETE_AND_REDIRECT_LISTING",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason: "publicación de oferta o demanda inmobiliaria en un grupo reservado para otro tema",
      warningMessage: buildGroup2Or3ListingRedirectMessage(
        params.groupKey,
        inferredClass,
        params.participantJid,
        params.fallbackName,
      ),
    };
  }

  // Paso 5: videos ajenos a consultas o al proyecto dentro de Grupo 2 o Grupo 3
  if ((params.groupKey === "grupo2" || params.groupKey === "grupo3") && params.hasVideo) {
    const hasTopicSignal =
      Boolean(textWithoutAtAll) &&
      /\b(?:inmueble|arriendo|venta|consulta|ley|predial|ctl|escritura|aval[uú]o|acm|vecy|jania|pot|corretaje|hipotec|notar[ií]a)\b/i.test(
        textWithoutAtAll,
      );
    if (!hasTopicSignal) {
      const reason = "videos o material multimedia ajeno a la temática de este grupo";
      return {
        action: "DELETE_AND_WARN",
        shouldDelete: true,
        reactionEmoji: "🚫",
        reason,
        warningMessage: buildDeletedOffTopicWarning({
          groupKey: params.groupKey,
          participantJid: params.participantJid,
          reason,
          fallbackName: params.fallbackName,
        }),
      };
    }
  }

  return {
    action: "ALLOW",
    shouldDelete: false,
    reactionEmoji: "",
  };
}

/**
 * Mensaje de redirección con etiqueta @ azul cuando alguien publica una consulta o charla
 * real (no un inmueble ni video) en el Grupo 1 (solo Ofertas y Demandas).
 */
export function buildGroup1QueryRedirectMessage(
  participantJid: string,
  fallbackName?: string,
): string {
  const { mentionText } = buildBlueMentionTag(participantJid, fallbackName);
  const info = getGroupIdentityExplanation("grupo1");
  return (
    `⚠️ *AVISO DE MODERACIÓN — VECY BIENES RAÍCES* ⚠️\n\n` +
    `Hola ${mentionText} 👋🏻, este canal (*${info.groupTitle}*) es ${info.purpose}\n\n` +
    `🤖 ${info.howJaniaWorks}\n\n` +
    `Para consultas jurídicas, avalúos, trámites o preguntas sobre el proyecto sin saturar el canal de negocios, traslada tu mensaje a:\n` +
    `💡 *${VECY_OFFICIAL_GROUPS.grupo2.name}:* ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
    `🚀 *${VECY_OFFICIAL_GROUPS.grupo3.name}:* ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n` +
    `📲 *Chat privado JanIA:* https://wa.me/573192919978\n\n` +
    `_Procederé a eliminar este mensaje de ${info.groupTitle} para conservar el canal limpio. ¡Gracias por apoyarnos!_ 🤝✨`
  );
}

/**
 * Mensaje de redirección con etiqueta @ azul cuando alguien publica una oferta o demanda
 * en Grupo 2 o Grupo 3 en lugar del Grupo 1.
 */
export function buildGroup2Or3ListingRedirectMessage(
  groupKey: "grupo2" | "grupo3",
  classification: "INMUEBLE" | "REQUERIMIENTO",
  participantJid: string,
  fallbackName?: string,
): string {
  const { mentionText } = buildBlueMentionTag(participantJid, fallbackName);
  const itemLabel = classification === "INMUEBLE" ? "tu oferta" : "tu requerimiento";
  const groupTitle = VECY_OFFICIAL_GROUPS[groupKey].name;
  const subject = groupKey === "grupo2" ? "consultas inmobiliarias" : "conversaciones sobre el proyecto VECY";
  return `Hola ${mentionText}, gracias por compartir ${itemLabel}. Reservamos *${groupTitle}* para ${subject}, por lo que procederé a eliminar este mensaje para mantener el orden del grupo.\n\n${buildListingChannelRedirect()}`;
}

export function buildListingChannelRedirect(): string {
  return `Para publicar ofertas o requerimientos en un grupo, tenemos el *Grupo 1 de VECY (${VECY_OFFICIAL_GROUPS.grupo1.name})*. ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n\n` +
    `Si prefieres que revisemos y registremos tu ficha en privado, escríbeme por *WhatsApp* (https://wa.me/573192919978) o en el *chat web de JanIA* (https://vecygroup.com/jania). Allí revisamos los datos y las coincidencias de tu ficha.`;
}

export function isListingReviewQuestion(text: string): boolean {
  return /\b(?:qu[eé]\s+(?:datos?\s+)?(?:le\s+)?faltan?|qu[eé]\s+datos\s+necesitas|(?:revisa|verifica|completa|ay[uú]dame\s+a\s+revisar)(?:me)?\s+(?:mi|esta|este|la|el))\b[^\n]{0,65}\b(?:ficha|oferta|demanda|requerimiento|inmueble|publicaci[oó]n)\b/i.test(text);
}

export function isListingWorkflowQuestion(text: string): boolean {
  if (/\bdemanda\s+judicial\b/i.test(text)) return false;
  return isListingReviewQuestion(text) ||
    /\b(?:c[oó]mo|d[oó]nde|puedo)\b[^\n]{0,55}\b(?:public[ao]\w*|registr\w*|sub[oi]\w*|radic\w*)\b[^\n]{0,55}\b(?:oferta|demanda|requerimiento|inmueble|ficha)\b/i.test(text) ||
    /\b(?:hay|tengo|sali[oó]|salieron|encontraste|consulta(?:r)?)(?=\s)[^\n]{0,65}\b(?:match(?:es)?|coincidencias?)\b|^\s*#m\d+\s*[?¿.!]*\s*$/i.test(text);
}

const CONSULTATIVE_TECHNICAL_TERMS_RE =
  /\b(?:consulta|pregunt|duda|ley\s+820|ley\s+675|impuesto|retenci[oó]n|escritura|notar[ií]a|ctl|certificado\s+de\s+tradici[oó]n|matr[ií]cula\s+inmobiliaria|predial|idu|aval[uú]o|valor\s+(?:del\s+)?m2|cu[aá]nto\s+vale|sondeo|acm|contrato|minuta|cl[aá]usula|promesa\s+de|demanda\s+judicial|embargo|sucesi[oó]n|audita|revisa|analiza|swap\s+test|c[oó]mo\s+(?:hago|calculo|redacto|verifico))\b/i;

const CONSULTATIVE_QUESTION_SIGNALS_RE = new RegExp(
  `[¿?]|${CONSULTATIVE_TECHNICAL_TERMS_RE.source}`,
  "i",
);

const SOCIAL_OR_SHORT_INTERACTION_RE =
  /^(?:(?:hola|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|feliz\s+(?:d[ií]a|tarde|noche|semana)|saludos|gracias|muchas\s+gracias|mil\s+gracias|excelente|genial|s[uú]per|super|perfecto|ok(?:ay)?|listo|de\s+una|bien|aprobado|votado|bendiciones|me\s+interesa|te\s+escribo\s+al\s+interno|info(?:\s+(?:al\s+interno|por\s+favor))?|env[ií]ame\s+info|sigue\s+disponible\??|est[aá]\s+disponible\??|ya\s+se\s+vendi[oó]\??|compartimos|50\s*\/\s*50|colegaje|dale|claro|totalmente|as[ií]\s+es|de\s+acuerdo)[\s!.,;?🙏👍🤝👏🎉✨🔥💯👌😊]*)+$/i;

const CONSULTATIVE_QUESTION_INTENT_RE =
  /\b(?:c[oó]mo|cu[aá]nto|cu[aá]l(?:es)?|d[oó]nde|por\s+qu[eé]|qu[eé]\s+pasa|se\s+puede|es\s+legal|necesito\s+saber|alguien\s+sabe|qui[eé]n\s+sabe|me\s+ayudan|asesor[ií]a|recomiendan)\b/i;

export type Group1NonListingCategory =
  | "AUTO_REPLY"
  | "REAL_CONSULTATION"
  | "SOCIAL_OR_SHORT_COMMENT"
  | "OFF_TOPIC_COMMENT";

/**
 * Clasifica un mensaje de Grupo 1 que NO es oferta ni demanda para responder
 * coherentemente según su naturaleza real (evitando tratar respuestas automáticas
 * o comentarios cotidianos como si fueran "consultas jurídicas o de avalúo").
 */
export function classifyGroup1NonListingMessage(text: string): Group1NonListingCategory {
  if (detectWhatsAppAutoReplyMessage(text).isAutoReply) {
    return "AUTO_REPLY";
  }

  const stripped = String(text || "")
    .replace(/@todos\b|@all\b|@\d{5,18}\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  if (stripped.length < 6) {
    return "SOCIAL_OR_SHORT_COMMENT";
  }

  const hasTechnicalTerm = CONSULTATIVE_TECHNICAL_TERMS_RE.test(stripped);
  if (
    stripped.length <= 90 &&
    !hasTechnicalTerm &&
    SOCIAL_OR_SHORT_INTERACTION_RE.test(stripped)
  ) {
    return "SOCIAL_OR_SHORT_COMMENT";
  }

  const hasQuestionMark = /[¿?]/.test(stripped);
  if (hasTechnicalTerm || (hasQuestionMark && CONSULTATIVE_QUESTION_INTENT_RE.test(stripped))) {
    return "REAL_CONSULTATION";
  }

  // Solo emojis o signos de puntuación sin palabras reales
  const alphaWords = stripped.replace(/[^\p{L}\p{N}]/gu, "");
  if (alphaWords.length < 4 || (stripped.length <= 55 && !hasQuestionMark)) {
    return "SOCIAL_OR_SHORT_COMMENT";
  }

  return "OFF_TOPIC_COMMENT";
}

const DEMAND_INTENT_FAMILY_RE =
  /\b(?:busc(?:o|a|amos|ando)|se\s+busca|requier(?:o|e|en|imos)|requerimientos?|solicitud(?:es)?|solicit(?:o|a|amos|an)|demanda(?:\s+(?:activa|urgente|de|para|inmobiliaria))?|necesit(?:o|a|amos|an)|necesidad(?:\s+(?:de|urgente|inmobiliaria))?|me\s+piden|nos\s+piden|cliente\s+(?:quiere|busca|necesita|requiere|compra|arrienda)|estamos\s+ubicando|ubicando\s+(?:casa|apto|apartamento|bodega|lote|local|oficina|finca|inmueble)|marcas?\s+en\s+expansi[oó]n|compro|compramos|quiero\s+(?:comprar|arrendar|rentar|alquilar))\b/i;

const OFFER_INTENT_FAMILY_RE =
  /\b(?:rent(?:o|a|amos|an|ar)|en\s+renta|se\s+renta|arriend(?:o|a|an)|arrendamos|se\s+arrienda|alquil(?:o|a|amos|an|ar|er)|se\s+alquila|vend(?:o|e|emos|en|er)|en\s+venta|se\s+vende|ofert(?:o|a|amos|an)|en\s+oferta|ofrezc(?:o|emos)|ofrec(?:e|en|emos)|disponible\s+(?:para|en)?\s*(?:venta|arriendo|renta|alquiler|permuta)?|oportunidad\s+de\s+(?:inversi[oó]n|negocio|compra)|en\s+remate|en\s+liquidaci[oó]n|permut(?:o|a|amos|an)|se\s+permuta|traspaso|cesi[oó]n)\b/i;

const PROPERTY_TYPE_FAMILY_RE =
  /\b(?:casa|casas|casa\s*(?:quinta|campestre)|casalote|apto|aptos|aptoestudios?|apartaestudios?|apartamento|apartamentos|finca|fincas|lote|lotes|bodega|bodegas|local|locales|oficina|oficinas|consultorio|consultorios|edificio|edificios|penthouse|ph|hotel|hostal|caba[ñn]a|terreno|predio|inmueble|propiedad)\b/i;

const PROPERTY_DETAIL_FAMILY_RE =
  /\b(?:habitaci[oó]n|habitaciones|alcobas?|ba[ñn]os?|parqueaderos?|garajes?|pisos?|terrazas?|balc[oó]n|balcones|cl[oó]set|cocina|sala|comedor|canon|millones|estrato|m2|mts2?|metros|fanegadas?|hect[aá]reas?)\b/i;

/**
 * Determina si un texto u OCR extraído de una imagen corresponde a un anuncio comercial
 * de oferta o demanda inmobiliaria (ej. "Rento Hermosa casa salitre greco...", "Solicitud de bodega...",
 * "Oferto apto...", "Necesidad urgente de lote...") y NO a una consulta jurídica, tributaria o de avalúo.
 */
export function hasNonConsultativeListingText(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();
  if (!clean) return false;
  if (CONSULTATIVE_QUESTION_SIGNALS_RE.test(clean)) return false;

  const hasTxIntent = OFFER_INTENT_FAMILY_RE.test(clean) || DEMAND_INTENT_FAMILY_RE.test(clean);
  const hasType = PROPERTY_TYPE_FAMILY_RE.test(clean);
  const detailMatches = clean.match(new RegExp(PROPERTY_DETAIL_FAMILY_RE.source, "gi")) || [];
  const hasAnyDetail = detailMatches.length >= 1;
  const hasRichDescriptiveListing = hasType && detailMatches.length >= 2;

  return (hasTxIntent && (hasType || hasAnyDetail)) || hasRichDescriptiveListing;
}

/**
 * Clasifica si un texto/OCR de anuncio corresponde a REQUERIMIENTO (demanda) o INMUEBLE (oferta)
 * reconociendo todas las familias de sinónimos en español colombiano.
 */
export function detectListingClassificationFromText(text: string): "INMUEBLE" | "REQUERIMIENTO" | null {
  if (!text || typeof text !== "string") return null;
  const clean = text.trim();
  if (!clean) return null;
  if (DEMAND_INTENT_FAMILY_RE.test(clean)) {
    return "REQUERIMIENTO";
  }
  if (OFFER_INTENT_FAMILY_RE.test(clean)) {
    return "INMUEBLE";
  }
  if (PROPERTY_TYPE_FAMILY_RE.test(clean) && PROPERTY_DETAIL_FAMILY_RE.test(clean)) {
    return "INMUEBLE";
  }
  return null;
}

/**
 * Moderación visual determinista para imágenes, capturas de WhatsApp o flyers sin texto en Grupos 1, 2 y 3.
 * - En Grupo 2 y 3: detecta ofertas/demandas en imagen/captura (por visión o por reenvío sin consulta),
 *   redirecciona al Grupo 1 con mención azul y elimina el mensaje; también elimina tarjetas festivas/spam en imagen.
 * - En Grupo 1: elimina ipso facto imágenes sin texto que contengan tarjetas festivas, cursos, marketing o spam.
 */
export function evaluateGroupMediaModerationDecision(params: {
  groupKey: OfficialGroupKey;
  captionText?: string;
  visionResult?: {
    isFlyerOrBanner?: boolean;
    classification?: string;
    flyerVerbatimText?: string;
    title?: string;
  } | null;
  isForwardedMedia?: boolean;
  isFounder?: boolean;
  participantJid: string;
  fallbackName?: string;
}): GroupModerationDecision {
  if (params.isFounder) {
    return {
      action: "ALLOW",
      shouldDelete: false,
      reactionEmoji: "",
    };
  }

  const captionClean = String(params.captionText || "").trim();
  const ocrText = [params.visionResult?.title, params.visionResult?.flyerVerbatimText]
    .filter((v) => typeof v === "string" && v.trim().length > 0)
    .join(" ")
    .trim();
  const combinedText = [captionClean, ocrText].filter(Boolean).join("\n").trim();

  // Primero (en los 3 grupos): groserías, ataques malintencionados o contenido inapropiado en texto o OCR
  const abusiveMedia = detectAbusiveOrMaliciousContent(combinedText);
  if (abusiveMedia.isAbusive) {
    const reason = abusiveMedia.reason || "lenguaje vulgar, ataques o contenido inapropiado";
    return {
      action: "DELETE_AND_WARN",
      shouldDelete: true,
      reactionEmoji: "🚫",
      reason,
      warningMessage: buildDeletedOffTopicWarning({
        groupKey: params.groupKey,
        participantJid: params.participantJid,
        reason,
        fallbackName: params.fallbackName,
      }),
    };
  }

  if (params.groupKey === "grupo2" || params.groupKey === "grupo3") {
    const captionIsConsultation = Boolean(captionClean && CONSULTATIVE_QUESTION_SIGNALS_RE.test(captionClean));
    const visionClassification = params.visionResult?.classification;

    if (!captionIsConsultation && (visionClassification === "INMUEBLE" || visionClassification === "REQUERIMIENTO")) {
      return {
        action: "DELETE_AND_REDIRECT_LISTING",
        shouldDelete: true,
        reactionEmoji: "🚫",
        reason: "publicación de oferta o demanda inmobiliaria en grupo de consultas/proyecto",
        warningMessage: buildGroup2Or3ListingRedirectMessage(
          params.groupKey,
          visionClassification,
          params.participantJid,
          params.fallbackName,
        ),
      };
    }

    if (!captionIsConsultation && hasNonConsultativeListingText(ocrText || combinedText)) {
      const inferredClass = detectListingClassificationFromText(combinedText) || "INMUEBLE";
      return {
        action: "DELETE_AND_REDIRECT_LISTING",
        shouldDelete: true,
        reactionEmoji: "🚫",
        reason: "publicación de oferta o demanda inmobiliaria en grupo de consultas/proyecto",
        warningMessage: buildGroup2Or3ListingRedirectMessage(
          params.groupKey,
          inferredClass,
          params.participantJid,
          params.fallbackName,
        ),
      };
    }

    if (ocrText) {
      const ocrMod = evaluateGroupModerationPolicy({
        groupKey: params.groupKey,
        text: ocrText,
        hasVideo: false,
        hasImageOrDoc: true,
        isFounder: false,
        participantJid: params.participantJid,
        fallbackName: params.fallbackName,
      });
      if (ocrMod.shouldDelete) {
        return ocrMod;
      }
    }

    // Respaldo anti-ceguera: si alguien reenvía una imagen sin texto y sin OCR legible (p. ej. descarga o cuota visual fallida)
    if (!captionClean && params.isForwardedMedia === true && !ocrText) {
      return {
        action: "DELETE_AND_REDIRECT_LISTING",
        shouldDelete: true,
        reactionEmoji: "🚫",
        reason: "imagen reenviada sin consulta en grupo especializado de consultas/proyecto",
        warningMessage: buildGroup2Or3ListingRedirectMessage(
          params.groupKey,
          "INMUEBLE",
          params.participantJid,
          params.fallbackName,
        ),
      };
    }

    return {
      action: "ALLOW",
      shouldDelete: false,
      reactionEmoji: "",
    };
  }

  // Grupo 1: si la imagen NO es oferta ni demanda, validar si el OCR revela tarjeta navideña, curso, marketing, spam
  // o cualquier meme/comunicado con texto sustantivo ajeno a bienes raíces (respetando fotos limpias sin texto OCR).
  const visionClassG1 = params.visionResult?.classification;
  if (visionClassG1 !== "INMUEBLE" && visionClassG1 !== "REQUERIMIENTO" && ocrText) {
    const ocrModG1 = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: ocrText,
      hasVideo: false,
      hasImageOrDoc: true,
      isFounder: false,
      participantJid: params.participantJid,
      fallbackName: params.fallbackName,
    });
    if (ocrModG1.shouldDelete) {
      return ocrModG1;
    }
    const compactOcrLen = ocrText.replace(/\s+/g, " ").trim().length;
    if (
      compactOcrLen >= 25 &&
      !hasAnyRealEstateVocabulary(combinedText) &&
      !hasStrongRealEstateListingSignals(combinedText)
    ) {
      const reason = "imágenes, memes, tarjetas o comunicados con texto ajeno a Ofertas y Demandas inmobiliarias";
      return {
        action: "DELETE_AND_WARN",
        shouldDelete: true,
        reactionEmoji: "🚫",
        reason,
        warningMessage: buildDeletedOffTopicWarning({
          groupKey: "grupo1",
          participantJid: params.participantJid,
          reason,
          fallbackName: params.fallbackName,
        }),
      };
    }
  }

  return {
    action: "ALLOW",
    shouldDelete: false,
    reactionEmoji: "",
  };
}

const DIRECT_VOCATIVE_JANIA_RE = /^(?:¡?\s*(?:hola|buen(?:os|as)\s+(?:d[ií]as|tardes|noches))\s*,?\s*)?@?(?:jania|573192919978|3192919978|167108705018103)\b[\s,!.:?-]/i;

/**
 * Detecta comunicados institucionales, difusiones con @all/@todos o textos promocionales
 * enviados por administradores/fundadores que hablan de JanIA en tercera persona.
 */
export function isAdminBroadcastOrThirdPersonJanIAMessage(
  text: string,
  mentionedJidCount = 0,
): boolean {
  const clean = String(text || "").normalize("NFKC").trim();
  if (!clean) return false;

  if (DIRECT_VOCATIVE_JANIA_RE.test(clean)) {
    return false;
  }

  const startsWithGroupAll = /^@(?:all|todos)\b/i.test(clean);
  if (startsWithGroupAll || mentionedJidCount >= 5) {
    return true;
  }

  return /\b(?:hola\s+colega|te\s+comparto\s+una\s+invitaci[oó]n|[uú]nete\s+(?:aqu[ií]|hoy\s+a)|conoce\s+a\s+jania|atenci[oó]n\s+24\/7\s+por\s+jania|administrada?\s+24\/7\s+por|administradora\s+con\s+ia|cada\s+vez\s+que\s+la\s+etiquetas\s+con\s+@?jania|etiquet(?:a|ar|es)\s+a\s+@?jania|soy\s+jania|jania\s+agente\s+ia\s+de\s+vecy)\b/i.test(
    clean,
  );
}

/**
 * Determina si un administrador/fundador invocó explícitamente a JanIA para que actúe
 * (citándola, mencionándola individualmente o dándole una instrucción/consulta directa).
 */
export function hasExplicitAdminInvocationForJanIA(params: {
  text: string;
  isQuotingBot?: boolean;
  isBotInMentionedJids?: boolean;
  mentionedJidCount?: number;
}): boolean {
  if (params.isQuotingBot === true) return true;

  const clean = String(params.text || "").normalize("NFKC").trim();
  const count = Number(params.mentionedJidCount || 0);

  if (
    params.isBotInMentionedJids === true &&
    count > 0 &&
    count < 5 &&
    !isAdminBroadcastOrThirdPersonJanIAMessage(clean, count)
  ) {
    return true;
  }

  if (!clean) return false;

  if (DIRECT_VOCATIVE_JANIA_RE.test(clean)) {
    return true;
  }

  // Limpiar referencias explicativas en tercera persona antes de evaluar orden directa
  const withoutThirdPersonRefs = clean
    .replace(/\b(?:etiquetas?\s+con|etiquetar\s+a|etiqueta\s+a|por|de|con|sobre)\s+@?(?:✨\s*)?jania\b/gi, " ")
    .replace(/\b@?jania\s+(?:te\s+(?:notifica|etiqueta|responde|entrega|da|ayuda|explica|busca|atiende)|cruza|clasifica|les\s+(?:explica|ayuda|da)|opera|administra|es\s+(?:nuestra|la))\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return /\b@?(?:jania|573192919978|3192919978|167108705018103)\b[\s,:;-]+(?:por\s+favor\s+)?(?:responde\w*|contesta\w*|ay[uú]d\w*|expl[ií]c\w*|aclar\w*|calcul\w*|busc\w*|revis\w*|analiz\w*|audit\w*|dime|dinos|cu[eé]nta\w*|salud\w*|atiend\w*|act[uú]a|intervi\w*|puedes|podr[ií]as|qu[eé]\s+opinas|haz\w*|genera\w*|redacta\w*|verifica\w*|comparte\w*|env[ií]a\w*|mira|por\s+favor)/i.test(
    withoutThirdPersonRefs,
  );
}

/**
 * Regla doctrinal de silencio para administradores/fundadores en grupos:
 * JanIA guarda silencio absoluto cuando Eduardo, Jani o cualquier administrador publica
 * en un grupo, a menos que la citen, la mencionen individualmente o le pidan actuar.
 */
export function shouldRespondToGroupAdminMessage(params: {
  text: string;
  isQuotingBot?: boolean;
  isBotInMentionedJids?: boolean;
  mentionedJidCount?: number;
}): boolean {
  if (params.isQuotingBot === true) return true;

  const clean = String(params.text || "").normalize("NFKC").trim();
  if (isAdminBroadcastOrThirdPersonJanIAMessage(clean, params.mentionedJidCount || 0)) {
    return false;
  }

  return hasExplicitAdminInvocationForJanIA(params);
}

export const RETROACTIVE_GROUP_MODERATION_SESSION_KEY = "group_retroactive_moderation_queue_v1";

export interface RetroactiveGroupModerationTask {
  id: string;
  groupKey: OfficialGroupKey;
  chatId: string;
  messageId: string;
  participantJid: string;
  fallbackName?: string;
  reason: string;
  sendWarning?: boolean;
  processedAt?: string;
  result?: { deleted: boolean; warned: boolean; error?: string };
}

let retroactiveModerationInFlight = false;

/**
 * Cola idempotente persistida en PostgreSQL (`pendingSessions`) para ejecutar eliminaciones
 * retroactivas autorizadas por el administrador con aviso explicativo y mención azul.
 */
export async function processPendingRetroactiveGroupModerations(
  executor: (
    task: RetroactiveGroupModerationTask,
    warningMessage: string,
    mentionJid: string,
  ) => Promise<{ deleted: boolean; warned: boolean; error?: string }>,
): Promise<{ checked: number; processed: number; deleted: number; warned: number }> {
  if (process.env.NODE_ENV === "test") {
    return { checked: 0, processed: 0, deleted: 0, warned: 0 };
  }
  if (retroactiveModerationInFlight) {
    return { checked: 0, processed: 0, deleted: 0, warned: 0 };
  }
  retroactiveModerationInFlight = true;

  let checked = 0;
  let processed = 0;
  let deleted = 0;
  let warned = 0;

  try {
    const db = await getDb();
    if (!db) return { checked: 0, processed: 0, deleted: 0, warned: 0 };

    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, RETROACTIVE_GROUP_MODERATION_SESSION_KEY))
      .limit(1);

    const data = rows[0]?.sessionData as { tasks?: RetroactiveGroupModerationTask[] } | undefined;
    const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
    checked = tasks.length;
    if (checked === 0) return { checked: 0, processed: 0, deleted: 0, warned: 0 };

    let mutated = false;
    for (const task of tasks) {
      if (!task || task.processedAt || !task.chatId || !task.messageId || !task.participantJid) {
        continue;
      }
      const warningMessage = buildDeletedOffTopicWarning({
        groupKey: task.groupKey,
        participantJid: task.participantJid,
        reason: task.reason,
        fallbackName: task.fallbackName,
      });
      const mentionJid =
        buildBlueMentionTag(task.participantJid, task.fallbackName).mentionJid || task.participantJid;

      try {
        const res = await executor(task, warningMessage, mentionJid);
        task.processedAt = new Date().toISOString();
        task.result = res;
        processed++;
        if (res.deleted) deleted++;
        if (res.warned) warned++;
      } catch (execErr: any) {
        task.processedAt = new Date().toISOString();
        task.result = {
          deleted: false,
          warned: false,
          error: String(execErr?.message || execErr),
        };
        processed++;
      }

      mutated = true;
      await db
        .update(pendingSessions)
        .set({ sessionData: { tasks }, updatedAt: new Date() })
        .where(eq(pendingSessions.jid, RETROACTIVE_GROUP_MODERATION_SESSION_KEY));
    }

    if (mutated) {
      console.log(
        `[RETROACTIVE-MODERATION] ✅ Cola procesada: checked=${checked}, processed=${processed}, deleted=${deleted}, warned=${warned}`,
      );
    }
  } catch (err: any) {
    console.warn("[RETROACTIVE-MODERATION] ⚠️ Error procesando cola:", err?.message || err);
  } finally {
    retroactiveModerationInFlight = false;
  }

  return { checked, processed, deleted, warned };
}
