import path from "path";
import fs from "fs";
import os from "os";
import { execSync } from "child_process";
import { createSign } from "crypto";
import { isTestEnvironment } from "./geminiKeyManager";

// ── Lista de nombres colombianos comunes para extractFirstName ──
const COMMON_FIRST_NAMES = new Set([
  "juan", "maria", "maría", "carlos", "ana", "luis", "jorge", "pedro",
  "jose", "josé", "andres", "andrés", "camilo", "diana", "laura", "paula",
  "andrea", "claudia", "martha", "marta", "sandra", "monica", "mónica", "patricia",
  "gloria", "esperanza", "blanca", "luz", "mercedes", "rosalba", "carmen", "rosa",
  "diego", "felipe", "santiago", "alejandro", "nicolas", "nicolás", "david", "daniel",
  "sergio", "mario", "fernando", "alberto", "roberto", "eduardo", "ricardo", "hugo",
  "oscar", "óscar", "edgar", "edgardo", "wilson", "jhon", "john", "fredy", "freddy",
  "alexander", "vladimir", "alvaro", "álvaro", "harold", "henry", "walter", "william",
  "edison", "yeison", "jeison", "brayan", "bryan", "kevin", "steven", "esteban",
  "stiven", "edwin", "eddu", "edward", "edgar", "angie", "karen", "jessica", "yessica",
  "katherine", "catherine", "vanessa", "stefania", "estefania", "estefanía", "daniela",
  "valentina", "sofia", "sofía", "isabella", "gabriela", "mariana", "catalina", "nicolle",
  "nicole", "juliana", "alejandra", "lisa", "carolina", "natalia", "nathalia", "veronica",
  "verónica", "adriana", "liliana", "viviana", "pilar", "rocio", "rocío", "soraya",
  "johanna", "yudy", "judy", "tatiana", "mateo", "sebastian", "sebastián", "cristian",
  "gustavo", "hernando", "humberto", "jaime", "mauricio", "cesar", "césar", "nelson",
  "ruben", "rubén", "ivan", "iván", "olga", "stella", "estela",
  "consuelo", "marina", "mery", "dary", "myriam", "miriam", "marcela", "sonia",
  "astrid", "gladys", "nohora", "raquel", "karen", "mabel", "belen", "belén",
  "rosario", "socorro", "fabiola", "dora", "lucero", "yamile", "leidy", "leidys",
  "yeimy", "ingrid", "katherine", "catherine", "stefany", "stephanie", "jeannette",
  "jeanette", "janeth", "janet", "jenny", "jennifer"
]);

// Mapas y conjuntos para el Motor Inteligente de Nombres y Apodos Colombianos
const NICKNAMES_MAP: Record<string, string> = {
  "cristina": "Kristy",
  "cristi": "Kristy",
  "kristina": "Kristy",
  "catalina": "Kata",
  "catalyna": "Kata",
  "guillermo": "Memo",
  "maria fernanda": "Mafe",
  "maría fernanda": "Mafe",
  "maria paula": "Mapau",
  "maría paula": "Mapau",
  "maria jose": "Majo",
  "maría josé": "Majo",
  "juan esteban": "Juanes",
  "alejandro": "Alejo",
  "francisco": "Pacho",
  "eduardo": "Eddu",
  "isabela": "Isa",
  "isabella": "Isa",
  "victoria": "Vicky",
  "beatriz": "Betty",
  "carolina": "Caro",
  "gabriela": "Gaby",
  "santiago": "Santi",
  "sebastian": "Seba",
  "sebastián": "Seba",
  "felipe": "Pipe",
  "ignacio": "Nacho",
  "jose manuel": "Josema",
  "josé manuel": "Josema"
};

const SONOROUS_COMPOUND_BLOCKS = new Set([
  // Femeninos Clásicos
  "maria jose", "maría josé",
  "maria camila", "maría camila",
  "dulce maria", "dulce maría",
  "ana sofia", "ana sofía",
  "juana valentina",
  "maria alejandra", "maría alejandra",
  "sara sofia", "sara sofía",
  "laura camila",
  "maria paula", "maría paula",
  "luisa fernanda",
  "ana maria", "ana maría",
  "maria angel", "maría ángel", "maría angel",
  // Femeninos Modernos
  "maria antonella", "maría antonella",
  "elena sofia", "elena sofía",
  "emily valentina",
  "mia isabella", "mía isabella",
  "antonella sofia", "antonella sofía",
  // Masculinos Clásicos
  "juan jose", "juan josé",
  "juan david",
  "juan pablo",
  "carlos andres", "carlos andrés",
  "jose luis", "josé luis",
  "luis fernando",
  "miguel angel", "miguel ángel",
  "juan esteban",
  "andres felipe", "andrés felipe",
  "jorge eliecer", "jorge eliécer",
  "juan manuel",
  "julio cesar", "julio césar",
  // Masculinos Modernos
  "thiago andres", "thiago andrés",
  "ian gael",
  "maximiliano david",
  "dylan santiago",
  "samuel david"
]);

const NON_SONOROUS_FILLERS = new Set([
  "milena", "patricia", "elena", "marcela", "andrea", "alberto", "alfonso",
  "ivan", "iván", "adolfo", "antonio", "humberto", "enrique", "arturo", "armando",
  "bernardo", "marina"
]);

const CONNECTORS = new Set(["de", "del", "la", "las", "los", "el", "van", "von", "y", "di"]);

/**
 * Motor de Inteligencia PLN para Nombres y Apodos Colombianos.
 * Clasifica entre apodos del argot popular, nombres compuestos sonoros y truncamiento de rellenos no sonoros.
 */
export function extractFirstName(fullName: string): string {
  if (!fullName) return "";
  let clean = fullName.trim();
  if (!clean) return "";

  // WhatsApp format: si contiene tilde (~), extraer lo que está después del tilde:
  const tildeMatch = clean.match(/~\s*([^~]+)$/);
  if (tildeMatch && tildeMatch[1].trim().length >= 2) {
    clean = tildeMatch[1].trim();
  }

  // Limpiar handles que empiezan con @ seguidos de espacio (ej: "@arq.adrypynto Adriana Pinto")
  clean = clean.replace(/^@[\w\.-]+\s+/i, "");

  // Limpiar prefijos comerciales, corporativos o de agencia al inicio (Doctrina Eduardo A. Rivera v33.89)
  // Ej: "Servicios inmobiliarios virtuales Luz Gonzalez" -> "Luz Gonzalez", "Inmobiliaria Carlos" -> "Carlos"
  const businessPrefixRegex = /^(?:(?:servicios?|virtuales?|inmobiliarios?|inmobiliarias?|inmobiliaria|integrales?|legales?|soluciones?|gestiones?|asesor[ií]as?|consultor[ií]a|consultores?|grupo|bienes\s+ra[ií]ces|finca\s+ra[ií]z|propiedades|multiservicios|tr[aá]mites)\s*)+/i;
  const withoutBusinessPrefix = clean.replace(businessPrefixRegex, "").trim();
  if (withoutBusinessPrefix.length >= 2) {
    clean = withoutBusinessPrefix;
  }

  // Limpiar sufijos gremiales y comerciales al final (inmo, realtor, broker, asesor, correo, etc.)
  const guildSuffixRegex = /\b(inmo|inmobiliaria|inmobiliario|inmobiliarias|realtor|broker|asesor|asesora|asesores|agente|agentes|bienes\s+ra[ií]ces|finca\s+ra[ií]z|consultor|consultora|propiedades|ventas|arriendos|alquileres|independiente|correo|contact|contacto|abogado|abogada|arquitecto|arquitecta|constructora|seguros|lotes)\b.*$/i;
  const withoutGuild = clean.replace(guildSuffixRegex, "").trim();
  if (withoutGuild.length >= 2) {
    clean = withoutGuild;
  }

  // Si es un número telefónico o contiene indicativos numéricos sin letras, retornar vacío
  if (/^\+?[\d\s-]{6,}$/.test(clean) || /^[\d\s\+\-\(\)]+$/.test(clean)) return "";

  // Evasión y limpieza de emails
  if (clean.includes("@")) {
    clean = clean.split("@")[0];
  }

  // Quitar números aislados
  clean = clean.replace(/[0-9]/g, "");
  if (!clean.trim()) return "";

  const words = clean.split(/\s+/).map(w => w.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ]/g, "")).filter(w => w.length > 0);
  if (words.length === 0) return "";

  const TITLE_PREFIXES = new Set([
    "arq", "arqa", "arquitecto", "arquitecta",
    "ing", "inga", "ingeniero", "ingeniera",
    "dr", "dra", "doctor", "doctora",
    "abg", "abga", "abog", "aboga", "abogado", "abogada",
    "lic", "lica", "licenciado", "licenciada",
    "econ", "economista", "cont", "cp", "contador", "contadora",
    "prof", "profesor", "profesora",
    "asesor", "asesora", "agente", "broker", "realtor",
    "servicios", "virtuales", "soluciones", "gestiones", "multiservicios"
  ]);

  // Filtrar títulos profesionales y conectores iniciales (ej. "Arq Adriana Pinto", "De la Rosa")
  let nameWords = words;
  while (nameWords.length > 1 && TITLE_PREFIXES.has(nameWords[0].toLowerCase())) {
    nameWords.shift();
  }
  while (nameWords.length > 0 && CONNECTORS.has(nameWords[0].toLowerCase())) {
    nameWords.shift();
  }
  if (nameWords.length === 0) return "";

  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

  // Caso 1: Verificar combinación de 2 palabras contra Apodos o Bloques Sonoros
  if (nameWords.length >= 2) {
    const twoWordKey = `${nameWords[0].toLowerCase()} ${nameWords[1].toLowerCase()}`;

    // Ver si la combinación completa de 2 palabras tiene apodo (ej. "Juan Esteban" -> "Juanes", "María Fernanda" -> "Mafe")
    if (NICKNAMES_MAP[twoWordKey]) {
      return NICKNAMES_MAP[twoWordKey];
    }

    // Ver si es un bloque compuesto sonoro oficial (ej. "Juan Pablo", "Ana María", "María Camila")
    if (SONOROUS_COMPOUND_BLOCKS.has(twoWordKey)) {
      return `${cap(nameWords[0])} ${cap(nameWords[1])}`;
    }

    // Ver si el segundo nombre es un relleno NO sonoro (ej. "Luz Marina" -> "Luz", "Claudia Patricia" -> "Claudia")
    const secondWordLower = nameWords[1].toLowerCase();
    if (NON_SONOROUS_FILLERS.has(secondWordLower)) {
      const firstWordLower = nameWords[0].toLowerCase();
      if (NICKNAMES_MAP[firstWordLower]) {
        return NICKNAMES_MAP[firstWordLower];
      }
      return cap(nameWords[0]);
    }
  }

  // Caso 2: Verificar palabra única (o primera palabra limpia) contra mapa de apodos
  const firstWordLower = nameWords[0].toLowerCase();
  const candidate = NICKNAMES_MAP[firstWordLower] ? NICKNAMES_MAP[firstWordLower] : cap(nameWords[0]);

  // Filtro anti-iniciales en nombres (Regla Doctrinal v33.4.1):
  // Si el nombre extraído tiene <= 3 caracteres y NO está en COMMON_FIRST_NAMES ni en NICKNAMES_MAP
  // o carece de vocales normales (ej. "Atb", "Jmr", "Xyz"), retorna "" para vocativo neutro.
  if (candidate.length <= 3) {
    const candLower = candidate.toLowerCase();
    const isCommon = COMMON_FIRST_NAMES.has(candLower);
    const isNicknameKey = !!NICKNAMES_MAP[candLower];
    const isNicknameVal = Object.values(NICKNAMES_MAP).some(v => v.toLowerCase() === candLower);
    const hasVowels = /[aeiouáéíóú]/i.test(candidate);
    if ((!isCommon && !isNicknameKey && !isNicknameVal) || !hasVowels) {
      return "";
    }
  }

  return candidate;
}

/**
 * Devuelve un saludo contextual según la hora exacta en Colombia (America/Bogota, UTC-5).
 * Horario Oficial Bogotá (Doctrina v34.35):
 * - Buenos días: 05:00 AM - 11:59 AM (5 a 11)
 * - Buenas tardes: 12:00 PM - 06:59 PM (12 a 18)
 * - Buenas noches: 07:00 PM - 04:59 AM (19 a 4)
 */
export function getGreetingByTime(date?: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    hour: "numeric",
    hour12: false,
  }).formatToParts(date || new Date());
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;

  if (hour >= 5 && hour < 12) {
    return "Buenos días";
  }
  if (hour >= 12 && hour < 19) {
    return "Buenas tardes";
  }
  return "Buenas noches";
}

/**
 * Genera el saludo horario oficial de Bogotá con formato indivisible '¡${saludo}, ${nombre}! 👋' o '¡${saludo}! 👋'
 */
export function buildTimeSalutation(name?: string, date?: Date): string {
  const greeting = getGreetingByTime(date);
  const cleanName = name?.trim();
  return cleanName ? `¡${greeting}, ${cleanName}! 👋` : `¡${greeting}! 👋`;
}

/**
 * Detecta si el texto del usuario solicita explícitamente una respuesta por voz u audio.
 */
export function detectaVoz(text: string): boolean {
  if (!text) return false;
  const t = text.toLowerCase();
  return (
    t.includes("nota de voz") ||
    t.includes("mensaje de voz") ||
    t.includes("envíame un audio") ||
    t.includes("enviame un audio") ||
    t.includes("respóndeme por audio") ||
    t.includes("respondeme por audio") ||
    t.includes("mándame un audio") ||
    t.includes("mandame un audio") ||
    t.includes("por audio") ||
    t.includes("en audio") ||
    t.includes("con voz")
  );
}

/**
 * Limpia el texto generado dinámicamente por la IA para audios,
 * eliminando preámbulos, explicaciones y envolturas como llaves {{...}} o corchetes [...].
 */
export function cleanVoiceText(text: string): string {
  if (!text) return "";

  let cleaned = text.trim();

  // 1. Quitar llaves dobles o simples que a veces envuelve el LLM (como {{...}} o [...])
  cleaned = cleaned.replace(/^\{\{[\s\S]*?\}\}/g, "").trim();
  cleaned = cleaned.replace(/^\[[\s\S]*?\]/g, "").trim();
  cleaned = cleaned.replace(/^\{\s*|\s*\}$/g, "").trim();
  cleaned = cleaned.replace(/^"|"$/g, "").trim(); // Quitar comillas externas

  // 2. Eliminar preámbulos típicos en español del LLM
  const preambulos = [
    /^(aquí\s+tienes|aqui\s+tienes|aquí\s+está|aqui\s+esta|aquí\s+te\s+presento|esta\s+es|este\s+es)\s+(la\s+propuesta|el\s+guión|el\s+guion|la\s+nota\s+de\s+voz|el\s+mensaje|la\s+redacción|la\s+redaccion|el\s+texto)[^:]*:\s*/i,
    /^claro\s*,\s*(aquí\s+tienes|aquí\s+está|te\s+comparto)[^:]*:\s*/i,
    /^(propuesta\s+de\s+(guión|guion|nota|mensaje|audio|texto)[^:]*):\s*/i,
    /^(guión\s+de\s+voz|guion\s+de\s+voz|nota\s+de\s+voz|mensaje\s+de\s+voz|guión\s+de\s+audio|guion\s+de\s+audio|guión|guion)\s*:\s*/i,
  ];

  for (const regex of preambulos) {
    cleaned = cleaned.replace(regex, "");
  }

  cleaned = cleaned.replace(/^:\s*/, "").trim();
  cleaned = cleaned.replace(/^"|"$/g, "").trim();

  // 3. Normalización Fonética para Síntesis de Voz (Español Colombiano Natural y Humano)
  // Garantiza que "Vecy" suene "Vesi" (como vecino) y no "Vici" en inglés
  cleaned = cleaned
    .replace(/\bVecy\b/gi, "Vesi")
    .replace(/\bVECY\b/g, "Vesi")
    .replace(/\bJanIA\b/gi, "Yanía")
    .replace(/\bJanIa\b/gi, "Yanía")
    .replace(/\bjania\b/gi, "Yanía")
    .replace(/\bm²\b/gi, "metros cuadrados")
    .replace(/\bm2\b/gi, "metros cuadrados")
    .replace(/\bUVT\b/gi, "U-V-T")
    .replace(/\bDIAN\b/gi, "Dian")
    .replace(/\bSINUPOT\b/gi, "Sinu-pot")
    .replace(/\bIDU\b/gi, "I-D-U")
    .replace(/\bPOT\b/g, "P-O-T")
    .replace(/\bAdmon\b/gi, "Administración")
    .replace(/\badmon\b/gi, "administración")
    .replace(/\bApto\b/gi, "Apartamento")
    .replace(/\bapto\b/gi, "apartamento")
    .replace(/\bHab\b/gi, "Habitaciones")
    .replace(/\bhab\b/gi, "habitaciones")
    // Siglas, entes y marcos legales colombianos (Doctrina v33.91)
    .replace(/\bC\.C\.|\bc\.c\.|\bCC\b/g, "cédula")
    .replace(/\bNIT\b/gi, "Nit")
    .replace(/\bRUES\b/gi, "Rues")
    .replace(/\bSARLAFT\b/gi, "Sarlaft")
    .replace(/\bSIRECI\b/gi, "Sireci")
    .replace(/\bSIRI\b/gi, "Siri")
    .replace(/\bBDUA\b/gi, "B-D-U-A")
    .replace(/\bEPS\b/gi, "E-P-S")
    .replace(/\bPDF\b/gi, "P-D-F")
    .replace(/\bQR\b/gi, "Q-R")
    .replace(/\bACM\b/g, "A-C-M")
    .replace(/\bCHIP\b/gi, "Chip")
    .replace(/\bLey\s*820(?:\s+de\s+2003)?\b/gi, "Ley ochocientos veinte")
    .replace(/\bLey\s*1581(?:\s+de\s+2012)?\b/gi, "Ley quince ochenta y uno")
    .replace(/\bIA\b/g, "inteligencia artificial")
    // Precios, porcentajes y cifras colombianas para lectura fonética sin "punto"
    .replace(/(?<!\d)\$0(?:\s*COP)?\b|(?<!\d)0\s*COP\b/gi, "cero pesos")
    .replace(/\$\s*(\d{1,4})\.000\.000(?:\s*(?:COP|pesos))?\b/gi, "$1 millones de pesos")
    .replace(/\$\s*(\d{1,4})\.000(?:\s*(?:COP|pesos))?\b/gi, "$1 mil pesos")
    .replace(/\b(\d{1,3})\.(\d{3})\.(\d{3})\b/g, "$1$2$3")
    .replace(/\b(\d{1,3})\.(\d{3})\b/g, "$1$2")
    .replace(/\bCOP\b/g, "pesos")
    .replace(/(\d+)\s*%/g, "$1 por ciento")
    .replace(/40\/20\/40/g, "cuarenta, veinte, cuarenta");

  // 4. Tratamiento Fonético Natural de Enlaces URLs (Doctrina v32.30)
  // En lugar de deletrear "h-t-t-p-s dos puntos barra barra...", se expresa con fluidez
  // Se procesa antes de los teléfonos para que las URLs tipo wa.me/573166569719 no colisionen
  cleaned = cleaned
    .replace(/(?:enlace\s+que\s+te\s+dejo\s+a\s+continuaci[oó]n[\s.:]*)(?:https?:\/\/[^\s)]+)/gi, "enlace que te dejo a continuación.")
    .replace(/(?:o\s+en\s+|en\s+|o\s+)?https?:\/\/[^\s)]+/gi, "o en el enlace que te dejo a continuación")
    .replace(/:\s*o en el enlace que te dejo a continuación/gi, ": en el enlace que te dejo a continuación")
    .replace(/(?:o\s+en\s+el\s+enlace\s+que\s+te\s+dejo\s+a\s+continuaci[oó]n\s*){2,}/gi, "o en el enlace que te dejo a continuación");

  // 5. Pronunciación Fonética Natural de Números Telefónicos Colombianos (Doctrina v32.30)
  // En audio los números no se deletrean como dígitos aislados sino con cadencia natural:
  // Línea Bróker Oficial (+57 316 656 9719 / Eduardo y Jani):
  cleaned = cleaned.replace(/(?:\+57\s*)?316[\s\-.]?656[\s\-.]?9719\b/g, "tres dieciséis, seis cincuenta y seis, noventa y siete, diecinueve");
  // Línea JanIA Bot (+57 319 291 9978):
  cleaned = cleaned.replace(/(?:\+57\s*)?319[\s\-.]?291[\s\-.]?9978\b/g, "tres diecinueve, dos noventa y uno, noventa y nueve, setenta y ocho");
  // Línea Directiva Jani Alves (+57 318 809 6811):
  cleaned = cleaned.replace(/(?:\+57\s*)?318[\s\-.]?809[\s\-.]?6811\b/g, "tres dieciocho, ocho cero nueve, sesenta y ocho, once");

  // 6. Limpieza de Viñetas, Formato Markdown y Emojis para Audio Limpio y Fluido
  cleaned = cleaned
    .replace(/^[\s•\-\*]+\s*/gm, "") // Viñetas al inicio de línea
    .replace(/[•]/g, "")
    .replace(/\s*\|\s*/g, ", ") // Evitar lectura literal de tuberías (|) en TTS
    .replace(/\*([^*]+)\*/g, "$1") // negrita *texto* -> texto
    .replace(/_([^_]+)_/g, "$1")   // cursiva _texto_ -> texto
    .replace(/~([^~]+)~/g, "$1")   // tachado ~texto~ -> texto
    .replace(/`([^`]+)`/g, "$1")   // código `texto` -> texto
    .replace(/[#*~`]/g, "")        // símbolos sueltos de markdown
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, "") // emojis
    .replace(/,\s*,+/g, ",");

  return cleaned.replace(/\s+/g, " ").trim();
}

/**
 * Divide un texto en bloques razonables para síntesis de voz en Google Translate TTS.
 */
function splitTextIntoVoiceChunks(text: string, maxLen = 180): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  const chunks: string[] = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    if ((currentChunk + ' ' + sentence).trim().length <= maxLen) {
      currentChunk = (currentChunk + ' ' + sentence).trim();
    } else {
      if (currentChunk) chunks.push(currentChunk);
      if (sentence.length > maxLen) {
        const words = sentence.split(' ');
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxLen) {
            sub = (sub + ' ' + w).trim();
          } else {
            chunks.push(sub);
            sub = w;
          }
        }
        if (sub) currentChunk = sub;
        else currentChunk = '';
      } else {
        currentChunk = sentence.trim();
      }
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  return chunks;
}

/**
 * Fallback a la API libre de Google Translate TTS para generar audio en MP3.
 */
async function fetchGttsAudioBuffer(text: string): Promise<Buffer | null> {
  try {
    const chunks = splitTextIntoVoiceChunks(text);
    const audioBuffers: Buffer[] = [];
    for (const chunk of chunks) {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=es-CO&client=tw-ob`;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        audioBuffers.push(Buffer.from(arr));
      }
    }
    if (audioBuffers.length > 0) {
      return Buffer.concat(audioBuffers);
    }
  } catch (err: any) {
    console.error("[TTS-Fallback-GTTS] Error sintetizando audio libre:", err.message || err);
  }
  return null;
}

/**
 * Síntesis de voz neuronal ultra-realista con entonación humana y modulación natural (Salomé - es-CO o Dalia - es-MX).
 * Por defecto utiliza es-CO-SalomeNeural (acento colombiano femenino nativo, cálido y ejecutivo a ritmo natural +0%).
 */
async function fetchNeuralVoiceBuffer(text: string, voiceName = "es-CO-SalomeNeural", rate = "+0%"): Promise<Buffer | null> {
  try {
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate, pitch: "+0Hz" });

    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => {
        if (chunks.length > 0) resolve(Buffer.concat(chunks));
        else resolve(null);
      }, 20000);

      audioStream.on("data", (chunk: any) => chunks.push(Buffer.from(chunk)));
      audioStream.on("end", () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      audioStream.on("error", (err: any) => {
        clearTimeout(timer);
        console.warn(`[TTS-Neural] Error en stream de voz ${voiceName}:`, err?.message || err);
        if (chunks.length > 0) resolve(Buffer.concat(chunks));
        else resolve(null);
      });
    });
  } catch (err: any) {
    console.warn(`[TTS-Neural] Error al inicializar síntesis neuronal (${voiceName}):`, err?.message || err);
    return null;
  }
}

let cachedVertexToken: { token: string; expiresAt: number } | null = null;
let googleCloudBillingBlockedUntil: number = 0;

function base64url(str: string): string {
  return Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Obtiene o refresca un Access Token OAuth2 para Vertex AI / Google Cloud TTS usando la Cuenta de Servicio.
 */
async function getVertexAIAccessToken(): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedVertexToken && cachedVertexToken.expiresAt > now + 300) {
    return cachedVertexToken.token;
  }

  try {
    const credPath = path.join(process.cwd(), "server", "_core", "google-service-account.json");
    if (!fs.existsSync(credPath)) {
      return null;
    }

    const sa = JSON.parse(fs.readFileSync(credPath, "utf8"));
    if (!sa.client_email || !sa.private_key) {
      return null;
    }

    const header = { alg: "RS256", typ: "JWT" };
    const claim = {
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: sa.token_uri || "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now
    };

    const encodedHeader = base64url(JSON.stringify(header));
    const encodedClaim = base64url(JSON.stringify(claim));
    const signInput = `${encodedHeader}.${encodedClaim}`;

    const signer = createSign("RSA-SHA256");
    signer.update(signInput);
    const signature = signer.sign(sa.private_key, "base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const jwt = `${signInput}.${signature}`;

    const res = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`
    });

    const tokenData = await res.json();
    if (tokenData.access_token) {
      cachedVertexToken = {
        token: tokenData.access_token,
        expiresAt: now + (tokenData.expires_in || 3600)
      };
      return tokenData.access_token;
    }
  } catch (err: any) {
    console.warn("[TTS-Vertex] Error al generar token OAuth2 de cuenta de servicio:", err?.message || err);
  }

  return null;
}

/**
 * Convierte un buffer de audio (MP3 o WebM) a formato nativo WhatsApp OGG Opus usando FFmpeg.
 */
function convertAudioToOggOpus(inputBuffer: Buffer): Buffer {
  try {
    const tmpDir = os.tmpdir();
    const uniqueId = `tts_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const tmpIn = path.join(tmpDir, `${uniqueId}_in.mp3`);
    const tmpOut = path.join(tmpDir, `${uniqueId}_out.ogg`);

    fs.writeFileSync(tmpIn, inputBuffer);
    execSync(`ffmpeg -y -i "${tmpIn}" -c:a libopus -b:a 32k -vbr on -compression_level 10 -vn "${tmpOut}"`, { stdio: 'ignore' });
    
    if (fs.existsSync(tmpOut)) {
      const oggBuf = fs.readFileSync(tmpOut);
      try { fs.unlinkSync(tmpIn); } catch (_) {}
      try { fs.unlinkSync(tmpOut); } catch (_) {}
      if (oggBuf && oggBuf.length > 0) {
        return oggBuf;
      }
    }
  } catch (err: any) {
    console.warn('[TTS-FFmpeg] No se pudo convertir a OGG Opus, usando audio original:', err?.message || err);
  }
  return inputBuffer;
}

export interface VoiceSummaryResult {
  spokenText: string;
  wasSummarized: boolean;
  originalCleanLength: number;
}

export interface TtsGuardrailDecision {
  allowed: boolean;
  reason?: "test_environment" | "user_daily_cap" | "global_daily_cap" | "policy_disabled";
  userCount: number;
  globalCount: number;
  userCap: number;
  globalCap: number;
}

export interface TtsUsageStats {
  dateKey: string;
  paidTtsCalls: number;
  paidTtsChars: number;
  freeFallbackCalls: number;
  blockedByQuotaCount: number;
  globalDailyCap: number;
  globalAlertThreshold: number;
  globalBudgetRemaining: number;
  userDailyCap: number;
  maxCharsPerAudio: number;
  activeUsersCount: number;
}

function getBogotaTtsDateKey(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function getTtsPaidMaxChars(): number {
  const raw = Number(process.env.TTS_PAID_MAX_CHARS);
  if (Number.isFinite(raw) && raw >= 120) return Math.floor(raw);
  return 480;
}

export function getTtsUserDailyCap(): number {
  const raw = Number(process.env.TTS_USER_DAILY_CAP);
  if (Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return 6;
}

export function getTtsGlobalDailyCap(): number {
  const raw = Number(process.env.TTS_GLOBAL_DAILY_CAP);
  if (Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return 120;
}

export function getTtsAlertThreshold(cap: number = getTtsGlobalDailyCap()): number {
  const raw = Number(process.env.TTS_ALERT_THRESHOLD);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return cap > 0 ? Math.max(1, Math.floor(cap * 0.7)) : 0;
}

let ttsTelemetry = {
  dateKey: getBogotaTtsDateKey(),
  paidTtsCalls: 0,
  paidTtsChars: 0,
  freeFallbackCalls: 0,
  blockedByQuotaCount: 0,
  perUserCounts: new Map<string, number>(),
};

function ensureTtsDateWindow(): void {
  const today = getBogotaTtsDateKey();
  if (ttsTelemetry.dateKey !== today) {
    ttsTelemetry = {
      dateKey: today,
      paidTtsCalls: 0,
      paidTtsChars: 0,
      freeFallbackCalls: 0,
      blockedByQuotaCount: 0,
      perUserCounts: new Map<string, number>(),
    };
  }
}

export function evaluatePaidTtsGuardrail(
  userId?: string,
  options?: { allowPaidTts?: boolean; ignoreTestEnv?: boolean }
): TtsGuardrailDecision {
  ensureTtsDateWindow();
  const userCap = getTtsUserDailyCap();
  const globalCap = getTtsGlobalDailyCap();
  const normUser = (userId || "__anonymous__").trim();
  const userCount = ttsTelemetry.perUserCounts.get(normUser) || 0;
  const globalCount = ttsTelemetry.paidTtsCalls;

  if (!options?.ignoreTestEnv && isTestEnvironment()) {
    return { allowed: false, reason: "test_environment", userCount, globalCount, userCap, globalCap };
  }
  if (options?.allowPaidTts === false) {
    return { allowed: false, reason: "policy_disabled", userCount, globalCount, userCap, globalCap };
  }
  if (globalCap === 0 || globalCount >= globalCap) {
    return { allowed: false, reason: "global_daily_cap", userCount, globalCount, userCap, globalCap };
  }
  if (userCap === 0 || userCount >= userCap) {
    return { allowed: false, reason: "user_daily_cap", userCount, globalCount, userCap, globalCap };
  }
  return { allowed: true, userCount, globalCount, userCap, globalCap };
}

export function recordPaidTtsUsage(userId: string | undefined, chars: number): void {
  ensureTtsDateWindow();
  const normUser = (userId || "__anonymous__").trim();
  ttsTelemetry.paidTtsCalls += 1;
  ttsTelemetry.paidTtsChars += Math.max(0, Math.floor(chars));
  ttsTelemetry.perUserCounts.set(normUser, (ttsTelemetry.perUserCounts.get(normUser) || 0) + 1);

  if (!isTestEnvironment()) {
    const cap = getTtsGlobalDailyCap();
    const threshold = getTtsAlertThreshold(cap);
    if (threshold > 0 && ttsTelemetry.paidTtsCalls >= threshold) {
      void import("./telemetryAndAlertsService")
        .then((m) => m.evaluateAndDispatchCostAlerts())
        .catch(() => {});
    }
  }
}

export function getTtsUsageStats(): TtsUsageStats {
  ensureTtsDateWindow();
  const globalDailyCap = getTtsGlobalDailyCap();
  return {
    dateKey: ttsTelemetry.dateKey,
    paidTtsCalls: ttsTelemetry.paidTtsCalls,
    paidTtsChars: ttsTelemetry.paidTtsChars,
    freeFallbackCalls: ttsTelemetry.freeFallbackCalls,
    blockedByQuotaCount: ttsTelemetry.blockedByQuotaCount,
    globalDailyCap,
    globalAlertThreshold: getTtsAlertThreshold(globalDailyCap),
    globalBudgetRemaining: Math.max(0, globalDailyCap - ttsTelemetry.paidTtsCalls),
    userDailyCap: getTtsUserDailyCap(),
    maxCharsPerAudio: getTtsPaidMaxChars(),
    activeUsersCount: ttsTelemetry.perUserCounts.size,
  };
}

export function resetTtsUsageStatsForTests(): void {
  ttsTelemetry = {
    dateKey: getBogotaTtsDateKey(),
    paidTtsCalls: 0,
    paidTtsChars: 0,
    freeFallbackCalls: 0,
    blockedByQuotaCount: 0,
    perUserCounts: new Map<string, number>(),
  };
}

/**
 * Resume respuestas extensas, con tablas Markdown, listados largos o URLs a un resumen ejecutivo cálido
 * apto para nota de voz Laomedeia sin desperdiciar caracteres de TTS pago.
 */
export function buildConciseVoiceSummaryText(
  text: string,
  maxChars: number = getTtsPaidMaxChars()
): VoiceSummaryResult {
  const raw = String(text || "");
  const hasMarkdownTable = /\|[^\n]+\|/.test(raw);
  const urlMatches = raw.match(/https?:\/\/\S+/gi) || [];
  const rawLines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const hasDenseStructure = hasMarkdownTable || urlMatches.length >= 2 || rawLines.length > 7;

  // Filtrar líneas meramente tabulares/separadores antes de cleanVoiceText para evitar lectura robótica de tablas
  const nonTableRaw = raw
    .split(/\r?\n/)
    .filter(line => {
      const trimmed = line.trim();
      if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) return false;
      if ((trimmed.match(/\|/g) || []).length >= 3) return false;
      return true;
    })
    .join("\n");

  const cleaned = cleanVoiceText(nonTableRaw || raw);
  const originalCleanLength = cleanVoiceText(raw).length || cleaned.length;

  if (!cleaned) {
    return { spokenText: "", wasSummarized: false, originalCleanLength: 0 };
  }

  if (cleaned.length <= maxChars && !hasDenseStructure) {
    return { spokenText: cleaned, wasSummarized: false, originalCleanLength };
  }

  // Extraer oraciones clave y cerrar con invitación a leer el detalle completo en texto/PDF
  const suffix = " Te dejé todo el detalle completo por escrito aquí en el chat.";
  const budget = Math.max(120, maxChars - suffix.length);
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean);

  let collected = "";
  for (const sentence of sentences) {
    const candidate = collected ? `${collected} ${sentence}` : sentence;
    if (candidate.length <= budget) {
      collected = candidate;
    } else if (!collected) {
      const sliced = sentence.slice(0, budget).replace(/\s+\S*$/, "").trim();
      collected = sliced.endsWith(".") ? sliced : `${sliced}.`;
      break;
    } else {
      break;
    }
  }

  if (!collected) {
    const sliced = cleaned.slice(0, budget).replace(/\s+\S*$/, "").trim();
    collected = sliced.endsWith(".") ? sliced : `${sliced}.`;
  }

  const spokenText = (collected.length + suffix.length <= maxChars)
    ? `${collected}${suffix}`
    : collected.slice(0, maxChars).trim();

  return {
    spokenText,
    wasSummarized: true,
    originalCleanLength,
  };
}

/**
 * Genera un buffer de audio sintetizado con voz humana ultra-realista, fluida y con cadencia colombiana.
 * Aplica gobernanza mesurada sobre Gemini 3.1 Flash TTS (Laomedeia) y bloquea llamadas pagas en tests.
 */
export async function textToSpeechMedia(
  text: string,
  format: "OGG_OPUS" | "MP3" = "OGG_OPUS",
  options?: { userId?: string; maxChars?: number; allowPaidTts?: boolean }
): Promise<any> {
  const { spokenText: cleaned, wasSummarized, originalCleanLength } = buildConciseVoiceSummaryText(
    text,
    options?.maxChars ?? getTtsPaidMaxChars()
  );
  if (!cleaned) return null;

  // 🛡️ BLINDAJE $0 COP EN TESTS: Jamás invocar TTS pago ni tráfico de red externo bajo NODE_ENV=test
  if (isTestEnvironment()) {
    return null;
  }

  const guardrail = evaluatePaidTtsGuardrail(options?.userId, { allowPaidTts: options?.allowPaidTts });
  if (!guardrail.allowed && guardrail.reason !== "policy_disabled") {
    ensureTtsDateWindow();
    ttsTelemetry.blockedByQuotaCount += 1;
    console.warn(
      `[TTS-Media] 🛡️ Guardrail TTS pago (${guardrail.reason}): usuario ${guardrail.userCount}/${guardrail.userCap}, global ${guardrail.globalCount}/${guardrail.globalCap}. Degradando a voz neuronal gratuita.`
    );
  }
  if (wasSummarized) {
    console.log(
      `[TTS-Media] ✂️ Resumen ejecutivo para voz aplicado: ${originalCleanLength} → ${cleaned.length} chars.`
    );
  }

  // 1. Motor Oficial Prioritario: Gemini 3.1 Flash TTS (Preview) — Voz Femenina Cálida Laomedeia (es-us)
  // Solo se activa si la cuota diaria (usuario + global) está disponible y la cuenta de facturación está activa.
  if (guardrail.allowed && Date.now() >= googleCloudBillingBlockedUntil) {
    try {
      const accessToken = await getVertexAIAccessToken();
      if (accessToken) {
        // Intento 1: Gemini 3.1 Flash TTS (Preview) — Voz Laomedeia Femenina Oficial de JanIA
        try {
          const response = await fetch("https://texttospeech.googleapis.com/v1beta1/text:synthesize", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${accessToken}`
            },
            body: JSON.stringify({
              input: {
                prompt: "Read aloud in a warm, welcoming tone.",
                text: cleaned
              },
              voice: {
                languageCode: "es-us",
                modelName: "gemini-3.1-flash-tts-preview",
                name: "Laomedeia"
              },
              audioConfig: {
                audioEncoding: format === "OGG_OPUS" ? "OGG_OPUS" : "MP3",
                speakingRate: 1.0,
                pitch: 0.0
              }
            })
          });

          if (response.ok) {
            const data = await response.json();
            if (data.audioContent) {
              recordPaidTtsUsage(options?.userId, cleaned.length);
              console.log(`[TTS-Media] ✓ Gemini 3.1 Flash TTS (Laomedeia Femenina) — ${cleaned.length} chars → audio generado.`);
              const buffer = Buffer.from(data.audioContent, "base64");
              return {
                mimetype: format === "OGG_OPUS" ? "audio/ogg; codecs=opus" : "audio/mp3",
                data: buffer.toString("base64"),
                buffer
              };
            }
          } else {
            const errText = await response.text();
            console.warn(`[TTS-Media] Gemini 3.1 Flash TTS error ${response.status}: ${errText.substring(0, 200)}`);
            if (response.status === 403 && (errText.includes("billing account") || errText.includes("PERMISSION_DENIED"))) {
              googleCloudBillingBlockedUntil = Date.now() + 60 * 60 * 1000;
              console.warn("[TTS-Media] 🛡️ Google Cloud TTS en suspensión temporal (1h) por facturación pendiente. Activando voz neuronal colombiana Salomé de inmediato.");
            }
          }
        } catch (geminiErr: any) {
          console.warn("[TTS-Media] Gemini 3.1 Flash TTS no disponible:", geminiErr?.message || geminiErr);
        }

        // Intento 2: Google Cloud Neural2 Femenina (es-US-Neural2-A) solo si no hay bloqueo de facturación
        if (Date.now() >= googleCloudBillingBlockedUntil) {
          try {
            const response = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${accessToken}`
              },
              body: JSON.stringify({
                input: { text: cleaned },
                voice: {
                  languageCode: "es-US",
                  name: "es-US-Neural2-A"
                },
                audioConfig: {
                  audioEncoding: format === "OGG_OPUS" ? "OGG_OPUS" : "MP3",
                  speakingRate: 1.04,
                  pitch: 0.5
                }
              })
            });

            if (response.ok) {
              const data = await response.json();
              if (data.audioContent) {
                recordPaidTtsUsage(options?.userId, cleaned.length);
                console.log(`[TTS-Media] ✓ Google Cloud Neural2-A Femenina — ${cleaned.length} chars → audio generado.`);
                const buffer = Buffer.from(data.audioContent, "base64");
                return {
                  mimetype: format === "OGG_OPUS" ? "audio/ogg; codecs=opus" : "audio/mp3",
                  data: buffer.toString("base64"),
                  buffer
                };
              }
            } else {
              const errText = await response.text();
              if (response.status === 403 && (errText.includes("billing account") || errText.includes("PERMISSION_DENIED"))) {
                googleCloudBillingBlockedUntil = Date.now() + 60 * 60 * 1000;
              }
            }
          } catch (neuralErr: any) {
            console.warn("[TTS-Media] Google Cloud Neural2-A no disponible:", neuralErr?.message || neuralErr);
          }
        }
      }
    } catch (err: any) {
      console.warn("[TTS-Media] Google Cloud TTS OAuth2 no disponible:", err?.message || err);
    }
  }

  // 2. Motor Neuronal Humano Oficial de Respaldo: Salomé (es-CO-SalomeNeural) — $0 COP
  // Voz nativa colombiana femenina, cálida, empática, ejecutiva y transcodificada a WhatsApp OGG Opus (< 1s).
  ensureTtsDateWindow();
  ttsTelemetry.freeFallbackCalls += 1;
  try {
    console.log(`[TTS-Media] 🎙️ Sintetizando con voz neuronal colombiana (Salomé es-CO-SalomeNeural) — ${cleaned.length} caracteres...`);
    const salomeBuffer = await fetchNeuralVoiceBuffer(cleaned, "es-CO-SalomeNeural", "+0%");
    if (salomeBuffer && salomeBuffer.length > 0) {
      console.log(`[TTS-Media] ✓ Audio generado con voz humana colombiana de Salomé (${salomeBuffer.length} bytes, es-CO-SalomeNeural).`);
      const finalBuffer = format === "OGG_OPUS" ? convertAudioToOggOpus(salomeBuffer) : salomeBuffer;
      return {
        mimetype: format === "OGG_OPUS" ? "audio/ogg; codecs=opus" : "audio/mp3",
        data: finalBuffer.toString("base64"),
        buffer: finalBuffer
      };
    }
  } catch (salomeErr: any) {
    console.warn("[TTS-Media] Síntesis con Salomé falló, probando Dalia:", salomeErr?.message || salomeErr);
  }

  // 3. Respaldo Neuronal Secundario: Dalia (es-MX-DaliaNeural)
  try {
    console.log(`[TTS-Media] 🎙️ Probando voz neuronal secundaria (Dalia es-MX) — ${cleaned.length} caracteres...`);
    const daliaBuffer = await fetchNeuralVoiceBuffer(cleaned, "es-MX-DaliaNeural", "+0%");
    if (daliaBuffer && daliaBuffer.length > 0) {
      console.log(`[TTS-Media] ✓ Audio generado con voz humana de Dalia (${daliaBuffer.length} bytes).`);
      const finalBuffer = format === "OGG_OPUS" ? convertAudioToOggOpus(daliaBuffer) : daliaBuffer;
      return {
        mimetype: format === "OGG_OPUS" ? "audio/ogg; codecs=opus" : "audio/mp3",
        data: finalBuffer.toString("base64"),
        buffer: finalBuffer
      };
    }
  } catch (err: any) {
    console.warn("[TTS-Media] Respaldo Dalia falló, recurriendo a contingencia GTTS:", err?.message || err);
  }

  // 4. Último recurso de contingencia: Google Translate TTS libre
  console.log("[TTS-Media] Sintetizando audio usando contingencia Google Translate TTS (es-CO)...");
  const gttsBuffer = await fetchGttsAudioBuffer(cleaned);
  if (gttsBuffer && gttsBuffer.length > 0) {
    const finalBuffer = format === "OGG_OPUS" ? convertAudioToOggOpus(gttsBuffer) : gttsBuffer;
    return {
      mimetype: format === "OGG_OPUS" ? "audio/ogg; codecs=opus" : "audio/mp3",
      data: finalBuffer.toString("base64"),
      buffer: finalBuffer
    };
  }

  return null;
}

/**
 * Envía una notificación al administrador (Desactivado para WhatsApp, solo registra en consola/logs).
 */
export async function sendAdminNotification(text: string): Promise<void> {
  console.log(`[WHATSAPP-UTILS] [Notificación Admin (WhatsApp Omitido)]: ${text}`);
}

/**
 * Determina una reacción con emoji contextual, empática y afín al mensaje del usuario en WhatsApp.
 * Diseñada para que JanIA transmita calidez humana inmediata al recibir cualquier consulta o mensaje.
 */
export function getEmpatheticReactionEmoji(
  text: string,
  options?: { isAudio?: boolean; hasImage?: boolean; hasPdf?: boolean }
): string {
  if (options?.isAudio) {
    return '🎧';
  }

  const clean = (text || '').trim().toLowerCase();

  // 1. Predial / Impuesto Predial / Hacienda / CHIP / Factura / IDU / Valorización (Doctrina v32.34/v32.72: Reacción fija e inmediata con documento 📄)
  if (clean.includes('predial') || clean.includes('chip') || clean.includes('hacienda') || clean.includes('impuesto') || clean.includes('idu') || clean.includes('valorizaci')) {
    return '📄';
  }

  // 2. Liquidación Notarial / Escrituración / Gastos Notariales / Promesa de Compraventa / Figuras Jurídicas (Doctrina v32.74: ⚖️)
  if (
    clean.includes('notari') || clean.includes('escrituraci') ||
    clean.includes('promesa') || clean.includes('gastos notariales') ||
    clean.includes('afectaci') || clean.includes('patrimonio') || clean.includes('interés cultural') || clean.includes('interes cultural')
  ) {
    return '⚖️';
  }

  // 3. Cédula / Documento / Verificación / Antecedentes / Policía Nacional
  if (
    clean.includes('cédula') || clean.includes('cedula') ||
    clean.includes('antecedente') || clean.includes('policía') ||
    clean.includes('policia') || clean.includes('verificar') ||
    clean.includes('verificacion') || clean.includes('identidad')
  ) {
    return '🛡️';
  }

  // 3. Documento PDF adjunto o mención de PDF
  if (options?.hasPdf || clean.includes('.pdf') || clean.includes('pdf')) {
    return '📄';
  }

  // 4. Imagen o foto adjunta (flyer, fachada, etc.)
  if (options?.hasImage || clean.includes('foto') || clean.includes('imagen')) {
    return '📸';
  }

  // 5. Agradecimiento / Gratitud
  if (
    clean.includes('gracias') || clean.includes('agradecid') ||
    clean.includes('muy amable') || clean.includes('mil gracias') ||
    clean.includes('muchas gracias') || clean.includes('bendicion') || clean.includes('bendición')
  ) {
    return '🙏';
  }

  // 6. Felicitación / Elogio / Entusiasmo
  if (
    clean.includes('excelente') || clean.includes('genial') ||
    clean.includes('felicitaciones') || clean.includes('super') ||
    clean.includes('súper') || clean.includes('maravill') ||
    clean.includes('me encanta') || clean.includes('perfecto')
  ) {
    return '❤️';
  }

  // 7. Asesoría Jurídica / Legal / Contratos / Estudio de Títulos / Comisiones pendientes / Ley 820 / Ley 675 / Arras / Hábeas Data / Protección de Datos
  if (
    clean.includes('contrato') || clean.includes('ley 820') ||
    clean.includes('ley 675') || clean.includes('arras') ||
    clean.includes('promesa') || clean.includes('escritura') ||
    clean.includes('notar') || clean.includes('estudio de título') ||
    clean.includes('estudio de titulo') || clean.includes('comision') ||
    clean.includes('comisión') || clean.includes('jurídic') ||
    clean.includes('juridic') || clean.includes('abogad') ||
    clean.includes('habeas data') || clean.includes('hábeas data') ||
    clean.includes('proteccion de datos') || clean.includes('protección de datos') ||
    clean.includes('ley 1581') || clean.includes('privacidad')
  ) {
    return '⚖️';
  }

  // 8. Avalúo Comercial / Peritaje / ACM
  if (
    clean.includes('avalúo') || clean.includes('avaluo') ||
    clean.includes('peritaje') || clean.includes('acm') ||
    clean.includes('cuanto vale') || clean.includes('cuánto vale') ||
    clean.includes('precio de mercado')
  ) {
    return '📊';
  }

  // 9. Requerimiento / Demanda / Búsqueda activa ("busco", "necesito cliente", etc.)
  if (
    clean.startsWith('busco') || clean.includes('busco ') ||
    clean.includes('buscando') || clean.includes('necesito ') ||
    clean.includes('requiero') || clean.includes('cliente busca') ||
    clean.includes('presupuesto') || clean.includes('comprador')
  ) {
    return '🔎';
  }

  // 10. Oferta inmobiliaria (apto, casa, lote, arriendo, venta, local, bodega, etc.)
  if (
    clean.includes('vendo') || clean.includes('arriendo') ||
    clean.includes('apartamento') || clean.includes('casa') ||
    clean.includes('apto') || clean.includes('lote') ||
    clean.includes('inmueble') || clean.includes('bodega') ||
    clean.includes('finca') || clean.includes('oficina')
  ) {
    return '🏡';
  }

  // 11. Bolsa Inmobiliaria Colaborativa / Matching / Alianza 40/20/40 / Red
  if (
    clean.includes('bolsa') || clean.includes('matching') ||
    clean.includes('alianza') || clean.includes('red') ||
    clean.includes('40/20/40') || clean.includes('50/50') ||
    clean.includes('colega') || clean.includes('punta')
  ) {
    return '🤝';
  }

  // 12. Canal de WhatsApp / Enlaces
  if (clean.includes('canal') || clean.includes('grupo') || clean.includes('comunidad')) {
    return '📢';
  }

  // 13. Saludos iniciales
  if (
    /^(hola|buen[ao]s?\s*(d[ií]as?|tardes?|noches?)?|saludos?|buenas?|que\s*mas|qu[eé]\s*m[aá]s|hola\s*jania)\b/i.test(clean)
  ) {
    return '👋';
  }

  // 14. Despedida
  if (/^(chao|adi[oó]s|hasta\s*luego|hasta\s*pronto|nos\s*vemos|quedamos\s*as[ií])\b/i.test(clean)) {
    return '👋';
  }

  // 15. Pregunta o inquietud
  if (clean.includes('?') || clean.includes('¿') || clean.startsWith('como') || clean.startsWith('cómo')) {
    return '💡';
  }

  // Emoji empático por defecto
  return '✨';
}

/**
 * Inicia una presencia continua ('composing' o 'recording') con refresco periódico
 * para que en WhatsApp Web y móvil nunca desaparezcan los puntitos bailarines (...) o el micrófono (🎙️)
 * mientras JanIA procesa consultas de larga duración (2Captcha, Hacienda, Puppeteer, Gemini, TTS).
 * Soporta JIDs adicionales (ej. par @s.whatsapp.net + @lid) y transición limpia composing -> recording
 * mediante stop({ sendPaused: false }).
 */
export function startContinuousPresence(
  sock: any,
  jid: string,
  type: 'composing' | 'recording' = 'composing',
  intervalMs: number = 3500,
  extraJids: string[] = [],
  customEmitter?: (state: 'composing' | 'recording' | 'paused', target: string) => void | Promise<void>
): (opts?: { sendPaused?: boolean }) => void {
  if (!sock || !jid) return () => {};
  const targets = Array.from(new Set([jid, ...(extraJids || [])].filter(Boolean)));
  let isAlive = true;

  const emitAll = (state: 'composing' | 'recording' | 'paused', includeSubscribe: boolean) => {
    for (const target of targets) {
      try {
        if (customEmitter) {
          Promise.resolve(customEmitter(state, target)).catch(() => {});
          continue;
        }
        if (includeSubscribe && !target.endsWith('@g.us')) {
          sock.presenceSubscribe?.(target)?.catch?.(() => {});
        }
        sock.sendPresenceUpdate?.(state, target)?.catch?.(() => {});
      } catch (_) {}
    }
  };

  emitAll(type, true);

  const timer = setInterval(() => {
    if (!isAlive) return;
    emitAll(type, false);
  }, intervalMs);

  return (opts?: { sendPaused?: boolean }) => {
    if (!isAlive) return;
    isAlive = false;
    clearInterval(timer);
    if (opts?.sendPaused === false) return;
    emitAll('paused', false);
  };
}
