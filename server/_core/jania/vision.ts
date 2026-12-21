/**
 * JanIA Vision - VECY BIENES RAÍCES
 * Lógica de análisis de flyers y visión artificial multimodal ultraligera con Gemini.
 * Versión v33.11 (33.11.0) — Robustez multimodal contra caídas y reintentos adaptativos.
 */
import crypto from "crypto";
import axios from "axios";
import { FlyerVisionResult } from "./types";
import { 
  geminiKeyManager, 
  assertKeyAllowedForExecution 
} from "../geminiKeyManager";

const FLYER_VISION_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_FLYER_VISION_CACHE_ENTRIES = 200;
const flyerVisionCache = new Map<string, { result: FlyerVisionResult; expiresAt: number }>();
let visionRoundRobinOffset = 0;

export function clearFlyerVisionCacheForTests(): void {
  flyerVisionCache.clear();
  visionRoundRobinOffset = 0;
}

function getFlyerVisionCache(hash: string): FlyerVisionResult | null {
  const entry = flyerVisionCache.get(hash);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    flyerVisionCache.delete(hash);
    return null;
  }
  return { ...entry.result };
}

function setFlyerVisionCache(hash: string, result: FlyerVisionResult): void {
  if (flyerVisionCache.size >= MAX_FLYER_VISION_CACHE_ENTRIES) {
    const oldestKey = flyerVisionCache.keys().next().value;
    if (oldestKey) flyerVisionCache.delete(oldestKey);
  }
  flyerVisionCache.set(hash, {
    result: { ...result },
    expiresAt: Date.now() + FLYER_VISION_CACHE_TTL_MS
  });
}

export function detectImageMimeType(base64Data: string, explicitMimeType?: string): string {
  if (explicitMimeType && explicitMimeType.toLowerCase().startsWith("image/")) {
    return explicitMimeType.split(";")[0].trim().toLowerCase();
  }
  const clean = (base64Data || "").trim();
  if (clean.startsWith("iVBORw0KGgo")) return "image/png";
  if (clean.startsWith("UklGR")) return "image/webp";
  if (clean.startsWith("R0lGOD")) return "image/gif";
  return "image/jpeg";
}

export function buildFlyerReactionEmoji(
  classification: FlyerVisionResult["classification"],
  transactionType?: string
): string | undefined {
  if (classification !== "INMUEBLE" && classification !== "REQUERIMIENTO") return undefined;
  const tx = (transactionType || "").toLowerCase();
  const isPermuta = tx.includes("permuta");
  const isRent = tx === "arriendo" || tx === "arriendo_temporal";
  if (classification === "INMUEBLE") {
    return isPermuta ? "🔀" : isRent ? "👌" : "👍";
  }
  return isPermuta ? "🔄" : isRent ? "✏️" : "📝";
}

export function isValidFlyerVisionExtraction(parsed?: Partial<FlyerVisionResult> | null): boolean {
  if (!parsed) return false;
  if (parsed.classification !== "INMUEBLE" && parsed.classification !== "REQUERIMIENTO") return false;
  const verbatimLen = (parsed.flyerVerbatimText || "").trim().length;
  if (verbatimLen >= 10) return true;
  const titleLen = (parsed.title || "").trim().length;
  if (titleLen >= 6 && Boolean(parsed.propertyType || parsed.city || parsed.zone || parsed.price || parsed.rentPrice || parsed.presupuestoMax)) {
    return true;
  }
  const hasSpecs = Boolean(
    parsed.propertyType &&
      (parsed.price || parsed.rentPrice || parsed.presupuestoMax || parsed.area || parsed.bedrooms || parsed.bathrooms || parsed.garages || parsed.contactPhone || parsed.city || parsed.zone)
  );
  return hasSpecs;
}

/**
 * Extractor visual especializado y ultraligero para Flyers y Afiches Inmobiliarios.
 * Procesa afiches de Oferta o Demanda con Gemini Flash / cascada multi-modelo
 * con reintentos defensivos contra caídas, saturación de red o cuotas.
 */
export async function extractFlyerVision(imageBufferBase64: string, explicitMimeType?: string): Promise<FlyerVisionResult | null> {
  if (!imageBufferBase64 || imageBufferBase64.trim() === '') return null;

  const cleanB64 = imageBufferBase64.replace(/\s+/g, '');
  const isBase64Pattern = /^[A-Za-z0-9+/]+={0,2}$/.test(cleanB64);
  if (!isBase64Pattern || cleanB64.length < 4 || cleanB64.length % 4 !== 0) {
    return {
      isFlyerOrBanner: false,
      classification: "CONSULTA_GENERAL",
      transactionType: "venta",
      flyerVerbatimText: ""
    };
  }

  const imageHash = crypto.createHash("sha256").update(cleanB64).digest("hex");
  const cachedVision = getFlyerVisionCache(imageHash);
  if (cachedVision) {
    console.log(`[JanIA-Vision] ⚡ Caché SHA-256 hit (${imageHash.slice(0, 10)}) — 0ms, $0 COP.`);
    return cachedVision;
  }

  // Blindaje $0 COP: el escáner visual de imágenes/flyers opera EXCLUSIVAMENTE con claves gratuitas
  const freeKeys = geminiKeyManager.getFreeKeys();
  const candidateKeys = freeKeys;

  if (candidateKeys.length === 0) {
    console.warn("[JanIA-Vision] ⚠️ No hay claves gratuitas de Gemini configuradas para análisis visual.");
    return {
      isFlyerOrBanner: false,
      classification: "CONSULTA_GENERAL",
      transactionType: "venta",
      flyerVerbatimText: ""
    };
  }

  // Modelos modernos eco-eficientes: priorizar flash-lite gratuito antes de flash estándar
  const models = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash",
    "gemini-flash-latest",
    "gemini-3.8-flash"
  ];

  const prompt = `Eres la IA experta en comprensión semántica inmobiliaria y extracción multimodal de VECY Bienes Raíces en toda Colombia.
Analiza la imagen enviada a un chat o grupo de WhatsApp (puede ser un flyer diseñado, un afiche, una foto con texto sobreimpreso o una captura de pantalla de un mensaje de WhatsApp, correo o red social).
RAZONA POR INTENCIÓN SEMÁNTICA Y SENTIDO NATURAL DEL LENGUAJE COLOMBIANO (NO dependas de palabras exactas ni exijas obligatoriamente precio, metraje o teléfono).

Determina si la imagen corresponde a:
1. "INMUEBLE" (OFERTA: el autor ofrece, promueve, comercializa o pone disponible una propiedad —aunque sea una captura de chat sin precio ni teléfono— usando cualquier verbo, sustantivo, sinónimo o modismo: vender, venta, vendo, en venta, oferto, ofrezco, disponible, oportunidad, remate, liquidación, arriendo, arrendo, renta, rento, en renta, alquiler, alquilo, canon, permuta, permuto, traspaso, cesión, o simplemente listando características de un inmueble ofertado como casa, apto, aptoestudio, ph, habitaciones, parqueaderos, etc.).
2. "REQUERIMIENTO" (DEMANDA: el autor o un cliente busca o necesita conseguir un inmueble, usando cualquier sinónimo o expresión de necesidad: busco, buscando, solicitud, solicito, requerimiento, requiero, demanda, necesito, necesidad, urgente para cliente, mi cliente quiere/busca/necesita/compra/arrienda, estamos ubicando, me piden, nos piden, inversionista busca, marcas en expansión, etc.).
3. "CONSULTA_GENERAL" (ÚNICAMENTE si es una fotografía ambiental limpia SIN texto comercial —ej. fachada, sala, cocina, piscina, paisaje, persona— o si es un documento jurídico/CTL/contrato, tarjeta navideña/festiva, meme, curso/webinar, política o spam).

REGLAS CRÍTICAS DE CLASIFICACIÓN:
- COMPRENSIÓN DE SINÓNIMOS Y CAPTURAS: Una captura de pantalla de WhatsApp con texto comercial inmobiliario (como "Rento Hermosa casa...", "Oferto lote...", "Solicitud de bodega...", "Necesidad urgente de apto...") ES una publicación inmobiliaria válida: clasifícala como "INMUEBLE" o "REQUERIMIENTO" según su intención y marca isFlyerOrBanner: true aunque no tenga diseño gráfico, precio o teléfono.
- FOTO AMBIENTAL VS TEXTO AJENO: Si es una foto limpia sin texto legible, pon classification: "CONSULTA_GENERAL", isFlyerOrBanner: false y flyerVerbatimText: "". Si contiene texto impreso ajeno a ofertas/demandas (ej. tarjeta de Feliz Navidad/Año Nuevo, publicidad de cursos/marketing, invitación a otro grupo o Zoom, política o religión), pon classification: "CONSULTA_GENERAL", isFlyerOrBanner: false y transcribe ese texto en flyerVerbatimText para moderación.

Si es INMUEBLE o REQUERIMIENTO (exclusivamente si tiene texto sobreimpreso):
- isFlyerOrBanner: boolean (true ÚNICAMENTE si tiene texto publicitario o comercial sobreimpreso con datos, false si es foto limpia ambiental).
- classification: "INMUEBLE" | "REQUERIMIENTO" | "CONSULTA_GENERAL".
- transactionType: "venta" | "arriendo" | "venta_o_arriendo" | "arriendo_temporal" | "arriendo_con_opcion_de_compra" | "permuta" | "venta_permuta" | "aporte".
- propertyType: string (uno de los 19 tipos oficiales VECY: "apartaestudio", "apartamento", "apartamento_duplex", "penthouse", "penthouse_duplex", "bodega", "cabaña", "casa", "casa_campestre", "casa_quinta", "edificio", "finca", "hostal", "hotel", "aparta_hotel", "local", "lote", "oficina", "consultorio", "villa").
- Usa "parking" para un cupo individual negociado por separado y "commercial_parking" para un predio adaptado u operado como estacionamiento comercial. Si el garaje acompaña a otro inmueble, indícalo en garages y conserva el tipo principal. Si la publicación comercial indica capacidad por tipo de vehículo, ingresos por cupos o si se transfiere el predio, el negocio o ambos, conserva la evidencia literal en detalles. Los ingresos mensuales no son el canon del predio ni el precio de venta.
- title: string (título conciso del inmueble o solicitud, ej. "Busco Lotes para Constructores", "Finca en Venta/Permuta en Barichara").
- price: number en COP sin puntos ni comas (ej. 800000000). Si es arriendo puro o no hay precio, poner null.
- rentPrice: number en COP si es arriendo.
- presupuestoMax: number en COP si es REQUERIMIENTO (presupuesto máximo de compra o canon máximo si lo indica).
- presupuestoMin: number en COP si es REQUERIMIENTO con rango mínimo.
- adminFee: number en COP si el flyer menciona valor de administración.
- adminFeeMax: number en COP si el requerimiento establece un tope de administración separado del canon.
- stratum: number (1 a 6 si menciona estrato).
- area: number en metros cuadrados m² (ej. 600, 450; si dice hectáreas multiplica por 10000, si dice fanegadas/plazas multiplica por 6400).
- areaTotal, areaPrivate, areaMin: números en m² cuando se indique explícitamente área total/construida, área privada o área mínima de búsqueda. Conserva por separado los valores distintos.
- bedrooms: number (número de habitaciones o alcobas si aplica).
- bathrooms: number (número de baños si aplica).
- garages: number (número de parqueaderos/garajes si aplica).
- department: string (departamento en Colombia si aparece o se deduce del municipio, ej. "Santander", "Antioquia", "Cundinamarca").
- city: string (ciudad o municipio en cualquier lugar de Colombia, ej. "Bogotá", "Medellín", "Barichara", "Guatapé", "Chía", "Cali", etc.).
- locality: string (localidad, comuna o corregimiento si aparece).
- zone: string (barrio, vereda, caserío, sector o subzonas mencionadas, ej. "Vereda Fagua", "Corregimiento Santa Elena", "Cedritos", "El Poblado", etc.).
- contactPhone: string (teléfono celular de 10 dígitos legible en el flyer, ej. "3112911829" o "573112911829").
- contactName: string (nombre del asesor o inmobiliaria anunciante, ej. "Juan Pablo Tobo", "Inmo Propiedades").
- detalles: array de frases literales, una por característica adicional legible. Conserva cifras, rangos, ausencias, condiciones y si son obligatorias o deseables. Omite datos de contacto en este campo.
- flyerVerbatimText: string (transcripción textual completa y fiel de TODO el texto legible en el flyer).

Devuelve EXCLUSIVAMENTE un JSON válido con esta estructura.`;

  const resolvedMimeType = detectImageMimeType(cleanB64, explicitMimeType);
  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          { inline_data: { mime_type: resolvedMimeType, data: cleanB64 } }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      response_mime_type: "application/json"
    }
  };

  const startIdx = visionRoundRobinOffset % candidateKeys.length;
  visionRoundRobinOffset = (visionRoundRobinOffset + 1) % candidateKeys.length;

  for (const model of models) {
    for (let offset = 0; offset < candidateKeys.length; offset++) {
      const keyIdx = (startIdx + offset) % candidateKeys.length;
      const apiKey = candidateKeys[keyIdx];
      if (geminiKeyManager.isKeyInCooldown(apiKey, model)) continue;
      assertKeyAllowedForExecution(apiKey); // Blindaje inmutable: nunca ejecutar clave de pago en tests
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      try {
        console.log(`[JanIA-Vision] 👁️ Analizando flyer con ${model} (Key Gratis #${keyIdx + 1})...`);
        const response = await axios.post(apiUrl, payload, { timeout: 15000 });
        geminiKeyManager.recordLlmUsage(false, { model });
        const textCandidate = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (textCandidate && typeof textCandidate === "string") {
          let parsed: FlyerVisionResult;
          try {
            parsed = JSON.parse(textCandidate) as FlyerVisionResult;
          } catch (jsonErr) {
            console.warn(`[JanIA-Vision] Error parseando respuesta JSON de ${model}:`, jsonErr);
            continue;
          }

          const isGenuineFlyer = isValidFlyerVisionExtraction(parsed);

          if (parsed && isGenuineFlyer) {
            parsed.isFlyerOrBanner = true;
            // Asignar el emoji doctrinal (Matriz v23.0)
            parsed.reactionEmoji = buildFlyerReactionEmoji(parsed.classification, parsed.transactionType);
            setFlyerVisionCache(imageHash, parsed);
            console.log(`[JanIA-Vision] ✅ Flyer clasificado exitosamente como ${parsed.classification} (${parsed.reactionEmoji}) con ${model}: "${parsed.title || ''}"`);
            return parsed;
          } else {
            console.log(`[JanIA-Vision] ℹ️ Imagen descartada como flyer: Es foto ambiental, meme o sin texto comercial sobreimpreso (${parsed?.classification || 'CONSULTA_GENERAL'}, isFlyer: ${parsed?.isFlyerOrBanner}, texto: ${parsed?.flyerVerbatimText?.length || 0} chars).`);
            const discarded: FlyerVisionResult = parsed
              ? {
                  ...parsed,
                  isFlyerOrBanner: false,
                  classification: "CONSULTA_GENERAL",
                  reactionEmoji: undefined,
                }
              : {
                  isFlyerOrBanner: false,
                  classification: "CONSULTA_GENERAL",
                  transactionType: "venta",
                  flyerVerbatimText: "",
                };
            setFlyerVisionCache(imageHash, discarded);
            return discarded;
          }
        }
      } catch (err: any) {
        const status = err.response?.status;
        if (status === 402 || status === 403) {
          geminiKeyManager.markKeyCooldown(apiKey, 900, `Vision Billing HTTP ${status}`);
        } else if (status === 429 || status === 503) {
          geminiKeyManager.markKeyCooldown(apiKey, 60, `Vision HTTP ${status}`, model);
        }
        console.warn(`[JanIA-Vision] ⚠️ Intento con ${model} (Key Gratis #${keyIdx + 1}) falló (${status || err.message}). Pasando a fallback.`);
        // Si la clave falló por cuota, timeout o red, continuar al siguiente intento sin romper el servidor
        continue;
      }
    }
  }

  console.warn("[JanIA-Vision] ℹ️ Cascada visual agotada o en modo fallback defensivo.");
  return {
    isFlyerOrBanner: false,
    classification: "CONSULTA_GENERAL",
    transactionType: "venta",
    flyerVerbatimText: ""
  };
}

/**
 * Envoltorio defensivo universal que garantiza que NUNCA lance una excepción ni retorne null
 */
export async function extractFlyerVisionSafely(imageBufferBase64: string, explicitMimeType?: string): Promise<FlyerVisionResult> {
  try {
    const res = await extractFlyerVision(imageBufferBase64, explicitMimeType);
    if (res) return res;
  } catch (err: any) {
    console.error("[JanIA-Vision-Safe] Excepción capturada en visión segura:", err?.message || err);
  }
  return {
    isFlyerOrBanner: false,
    classification: "CONSULTA_GENERAL",
    transactionType: "venta",
    flyerVerbatimText: ""
  };
}

export interface PropertyPhotoGateResult {
  clean: boolean;
  status: "clean" | "contaminated" | "unverified";
  hasWatermarkOrLogo: boolean;
  hasWindowSignWithPhone: boolean;
  hasQrOrContactOverlay: boolean;
  reasons: string[];
  userMessage: string;
}

const PHOTO_GATE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_PHOTO_GATE_CACHE_ENTRIES = 200;
const propertyPhotoGateCache = new Map<string, { result: PropertyPhotoGateResult; expiresAt: number }>();

export function clearPropertyPhotoGateCacheForTests(): void {
  propertyPhotoGateCache.clear();
}

function buildPhotoGateRejectionMessage(flags: {
  hasWatermarkOrLogo: boolean;
  hasWindowSignWithPhone: boolean;
  hasQrOrContactOverlay: boolean;
  reasons: string[];
}): string {
  const details: string[] = [];
  if (flags.hasWindowSignWithPhone) {
    details.push("un letrero físico en ventana/balcón/fachada con número telefónico o aviso comercial");
  }
  if (flags.hasWatermarkOrLogo) {
    details.push("una marca de agua o logo de otra inmobiliaria/portal");
  }
  if (flags.hasQrOrContactOverlay) {
    details.push("teléfonos, enlaces, redes sociales o códigos QR visibles");
  }
  const detailText =
    details.length > 0
      ? details.join(" y ")
      : flags.reasons.join(", ") || "elementos de contacto externo";
  return `Foto rechazada por JanIA: detectamos ${detailText}. Retira el aviso, recorta la imagen o sube una foto limpia para proteger la publicación en VECY.`;
}

/**
 * Portero Visual de Fotos ($0 COP — pool gratuito Gemini + caché SHA-256).
 * Detecta marcas de agua, logos ajenos, códigos QR, teléfonos impresos y letreros
 * físicos pegados en ventanas/balcones/rejas/fachadas con números visibles.
 */
export async function inspectPropertyPhotoForCleanGate(
  imageBufferBase64: string,
  explicitMimeType?: string,
  customAnalyzer?: (cleanB64: string, mimeType: string) => Promise<{
    hasWatermarkOrLogo?: boolean;
    hasWindowSignWithPhone?: boolean;
    hasQrOrContactOverlay?: boolean;
    reasons?: string[];
  } | null>,
): Promise<PropertyPhotoGateResult> {
  const cleanB64 = String(imageBufferBase64 || "").replace(/\s+/g, "");
  if (!cleanB64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanB64) || cleanB64.length % 4 !== 0) {
    return {
      clean: false,
      status: "contaminated",
      hasWatermarkOrLogo: false,
      hasWindowSignWithPhone: false,
      hasQrOrContactOverlay: false,
      reasons: ["imagen ilegible o formato inválido"],
      userMessage: "Foto rechazada por JanIA: el archivo no es una imagen legible. Sube un JPG, PNG o WEBP válido.",
    };
  }

  const imageHash = crypto.createHash("sha256").update(cleanB64).digest("hex");
  const cached = propertyPhotoGateCache.get(imageHash);
  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.result, reasons: [...cached.result.reasons] };
  }

  const resolvedMime = detectImageMimeType(cleanB64, explicitMimeType);

  const finalize = (parsed: {
    hasWatermarkOrLogo?: boolean;
    hasWindowSignWithPhone?: boolean;
    hasQrOrContactOverlay?: boolean;
    reasons?: string[];
  }): PropertyPhotoGateResult => {
    const hasWatermarkOrLogo = Boolean(parsed.hasWatermarkOrLogo);
    const hasWindowSignWithPhone = Boolean(parsed.hasWindowSignWithPhone);
    const hasQrOrContactOverlay = Boolean(parsed.hasQrOrContactOverlay);
    const reasons = Array.isArray(parsed.reasons)
      ? parsed.reasons.map((r) => String(r).trim()).filter(Boolean)
      : [];
    const contaminated = hasWatermarkOrLogo || hasWindowSignWithPhone || hasQrOrContactOverlay;
    const out: PropertyPhotoGateResult = contaminated
      ? {
          clean: false,
          status: "contaminated",
          hasWatermarkOrLogo,
          hasWindowSignWithPhone,
          hasQrOrContactOverlay,
          reasons: reasons.length > 0 ? reasons : ["elemento de contacto detectado en imagen"],
          userMessage: buildPhotoGateRejectionMessage({
            hasWatermarkOrLogo,
            hasWindowSignWithPhone,
            hasQrOrContactOverlay,
            reasons,
          }),
        }
      : {
          clean: true,
          status: "clean",
          hasWatermarkOrLogo: false,
          hasWindowSignWithPhone: false,
          hasQrOrContactOverlay: false,
          reasons: [],
          userMessage: "Foto verificada y limpia por JanIA.",
        };

    if (propertyPhotoGateCache.size >= MAX_PHOTO_GATE_CACHE_ENTRIES) {
      const oldest = propertyPhotoGateCache.keys().next().value;
      if (oldest) propertyPhotoGateCache.delete(oldest);
    }
    propertyPhotoGateCache.set(imageHash, {
      result: { ...out, reasons: [...out.reasons] },
      expiresAt: Date.now() + PHOTO_GATE_CACHE_TTL_MS,
    });
    return out;
  };

  if (customAnalyzer) {
    try {
      const customRes = await customAnalyzer(cleanB64, resolvedMime);
      if (customRes) return finalize(customRes);
    } catch {
      // Fallback defensivo debajo
    }
  }

  if (process.env.NODE_ENV === "test") {
    return {
      clean: true,
      status: "unverified",
      hasWatermarkOrLogo: false,
      hasWindowSignWithPhone: false,
      hasQrOrContactOverlay: false,
      reasons: [],
      userMessage: "Foto aceptada en modo pruebas sin consumo de red.",
    };
  }

  const freeKeys = geminiKeyManager.getFreeKeys();
  if (freeKeys.length === 0) {
    return {
      clean: true,
      status: "unverified",
      hasWatermarkOrLogo: false,
      hasWindowSignWithPhone: false,
      hasQrOrContactOverlay: false,
      reasons: [],
      userMessage: "Foto subida (verificación visual en espera de cuota gratuita).",
    };
  }

  const gatePrompt = `Eres el Portero Visual de Seguridad de VECY Bienes Raíces Colombia.
Inspecciona minuciosamente esta fotografía de un inmueble para detectar si expone contactos directos o marcas ajenas antes de publicarla en la tienda pública.

Revisa con mucho detalle TODA la imagen (esquinas, centro, vidrios, balcones, rejas, fachadas, puertas y zonas semitransparentes):
1. "hasWatermarkOrLogo": true si hay marca de agua digital, logotipo, sello o texto de otro portal inmobiliario o inmobiliaria (ej: FincaRaíz, Metrocuadrado, Ciencuadras, Properati, Wasi, Remax, Century21, etc.) en cualquier parte de la foto.
2. "hasWindowSignWithPhone": true si en la escena real aparece un LETRERO, AVISO, PENDÓN, CARTEL o CALCOMANÍA de "SE VENDE", "SE ARRIENDA", "FOR SALE", etc., pegado en una ventana, balcón, reja, puerta o fachada donde sea legible un número de teléfono, celular, WhatsApp o nombre de inmobiliaria/agente. (Si es un letrero genérico ilegible o placa de nomenclatura urbana como "Cra 15 # 120", pon false).
3. "hasQrOrContactOverlay": true si hay texto sobreimpreso o pegado con teléfono, WhatsApp, correo electrónico, @usuario, página web o código QR.
4. "reasons": arreglo breve en español describiendo exactamente qué encontraste (vacío [] si está limpia).

Devuelve EXCLUSIVAMENTE un JSON válido:
{"hasWatermarkOrLogo": boolean, "hasWindowSignWithPhone": boolean, "hasQrOrContactOverlay": boolean, "reasons": string[]}`;

  const models = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash",
  ];
  const payload = {
    contents: [
      {
        parts: [
          { text: gatePrompt },
          { inline_data: { mime_type: resolvedMime, data: cleanB64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.05,
      response_mime_type: "application/json",
    },
  };

  const startIdx = visionRoundRobinOffset % freeKeys.length;
  visionRoundRobinOffset = (visionRoundRobinOffset + 1) % freeKeys.length;

  for (const model of models) {
    for (let offset = 0; offset < freeKeys.length; offset++) {
      const apiKey = freeKeys[(startIdx + offset) % freeKeys.length];
      if (geminiKeyManager.isKeyInCooldown(apiKey, model)) continue;
      assertKeyAllowedForExecution(apiKey);
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      try {
        const response = await axios.post(apiUrl, payload, { timeout: 12000 });
        geminiKeyManager.recordLlmUsage(false, { model });
        const textCandidate = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (textCandidate && typeof textCandidate === "string") {
          const parsed = JSON.parse(textCandidate);
          return finalize(parsed);
        }
      } catch (err: any) {
        const status = err.response?.status;
        if (status === 402 || status === 403) {
          geminiKeyManager.markKeyCooldown(apiKey, 900, `PhotoGate HTTP ${status}`);
        } else if (status === 429 || status === 503) {
          geminiKeyManager.markKeyCooldown(apiKey, 60, `PhotoGate HTTP ${status}`, model);
        }
        continue;
      }
    }
  }

  return {
    clean: true,
    status: "unverified",
    hasWatermarkOrLogo: false,
    hasWindowSignWithPhone: false,
    hasQrOrContactOverlay: false,
    reasons: [],
    userMessage: "Foto subida (verificación visual en espera de disponibilidad).",
  };
}

