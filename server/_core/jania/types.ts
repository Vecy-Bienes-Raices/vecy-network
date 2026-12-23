/**
 * JanIA Types & Schemas - VECY BIENES RAÍCES
 * Módulo central de tipos, interfaces y esquemas para JanIA.
 */

export type PublicationCaptureItem = {
  kind?: "property" | "requirement";
  listingId?: number;
  status: "saved" | "incomplete" | "not_saved" | "ignored" | "error";
  missingCount?: number;
};

export type PublicationCaptureMatch = {
  status: "pending" | "completed" | "deferred" | "not_evaluated" | "error";
  matchIds?: number[];
  group1Alert?: "registered" | "not_sent" | "error";
};

export type PublicationCaptureObserver = (
  kind: "property" | "requirement",
  listingId: number,
  match: PublicationCaptureMatch,
) => void;

export type JanIAResult = {
  classification: "INMUEBLE" | "REQUERIMIENTO" | "CONSULTA_GENERAL" | "RESPUESTA_A_PREGUNTA_IA" | "DATOS_INCOMPLETOS" | "VIOLACION_DE_NORMAS" | "ANALISIS_DE_MERCADO" | "RESPUESTA_A_BURLA" | "SOBRE_VECY";
  extractedData?: any;
  missingFields?: string[];
  listingClarification?: string;
  response: string;      // Respuesta para el grupo (Silencio de Oro si no hay match)
  dmResponse?: string;   // Respuesta para el chat privado (DM)
  mentions?: string[];
  shouldSendDM?: boolean;
  dmShouldReply?: boolean; // Flag para indicar que el DM debe ser un reply
  reactionEmoji?: string;  // Emoji que la IA recomienda para reaccionar al mensaje original
  extraDMs?: { jid: string; message: string; viaMainBot?: boolean }[];
  wantsVoice?: boolean;
  privateConsultationRedirect?: boolean;
  voiceResponse?: string;
  sendReputationHook?: boolean;
  inserted?: boolean;
  savedId?: number;
  savedType?: "property" | "requirement";
  privateMatchUpdate?: import("./privateMatchFollowup").PrivateMatchUpdate;
  captureItems?: PublicationCaptureItem[];
  isFlyerOrBanner?: boolean;
  flyerVerbatimText?: string;
  documentVerbatimText?: string;
  document?: Buffer;
  fileName?: string;
  creativeImageBuffer?: Buffer;
  creativeImageFileName?: string;
  creativeImageCaption?: string;
  stickerKey?: string;
  stickerBuffer?: Buffer;
};

export function describePublicationCapture(result: JanIAResult): PublicationCaptureItem {
  const kind = result.savedType ?? (
    result.classification === "INMUEBLE" ? "property"
      : result.classification === "REQUERIMIENTO" ? "requirement" : undefined
  );
  if (kind && result.inserted && typeof result.savedId === "number" && Number.isInteger(result.savedId) && result.savedId > 0) {
    return { kind, listingId: result.savedId, status: "saved" };
  }
  const missingCount = Array.isArray(result.missingFields) ? result.missingFields.length : undefined;
  if (result.classification === "DATOS_INCOMPLETOS" || missingCount) {
    return { kind, status: "incomplete", missingCount };
  }
  return { kind, status: kind ? "not_saved" : "ignored" };
}

export const janiaResultSchema = {
  type: "OBJECT",
  properties: {
    classification: {
      type: "STRING",
      enum: [
        "INMUEBLE",
        "REQUERIMIENTO",
        "CONSULTA_GENERAL",
        "RESPUESTA_A_PREGUNTA_IA",
        "DATOS_INCOMPLETOS",
        "VIOLACION_DE_NORMAS",
        "ANALISIS_DE_MERCADO",
        "RESPUESTA_A_BURLA",
        "SOBRE_VECY"
      ]
    },
    response: { type: "STRING" },
    dmResponse: { type: "STRING" },
    shouldSendDM: { type: "BOOLEAN" },
    dmShouldReply: { type: "BOOLEAN" },
    reactionEmoji: { type: "STRING" },
    wantsVoice: { type: "BOOLEAN" },
    voiceResponse: { type: "STRING" },
    isFlyerOrBanner: { type: "BOOLEAN" },
    flyerVerbatimText: { type: "STRING" },
    documentVerbatimText: { type: "STRING" },
    missingFields: {
      type: "ARRAY",
      items: { type: "STRING" }
    },
    extractedData: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        isFlyerOrBanner: { type: "BOOLEAN" },
        flyerVerbatimText: { type: "STRING" },
        gives: {
          type: "OBJECT",
          properties: {
            item: { type: "STRING" },
            details: { type: "STRING" }
          }
        },
        wants: {
          type: "OBJECT",
          properties: {
            item: { type: "STRING" },
            details: { type: "STRING" }
          }
        },
        price: { type: "NUMBER" },
        rentPrice: { type: "NUMBER" },
        presupuestoMin: { type: "NUMBER" },
        presupuestoMax: { type: "NUMBER" },
        adminFeeMax: { type: "NUMBER" },
        zone: { type: "STRING" },
        city: { type: "STRING" },
        addressLocality: { type: "STRING" },
        propertyType: {
          type: "STRING",
          enum: [
            "apartment", "house", "building", "warehouse", "office", "farm",
            "land", "commercial", "loft", "consultorio", "cabin", "hotel", "parking", "commercial_parking"
          ]
        },
        transactionType: {
          type: "STRING",
          enum: [
            "venta", "arriendo", "venta_o_arriendo", "arriendo_temporal",
            "arriendo_con_opcion_de_compra", "permuta", "venta_permuta", "aporte"
          ]
        },
        transactionTypes: {
          type: "ARRAY",
          items: { type: "STRING" }
        },
        area: { type: "NUMBER" },
        areaTotal: { type: "NUMBER" },
        areaPrivate: { type: "NUMBER" },
        areaMin: { type: "NUMBER" },
        bedrooms: { type: "NUMBER" },
        habitacionesMin: { type: "NUMBER" },
        bathrooms: { type: "NUMBER" },
        banosMin: { type: "NUMBER" },
        garages: { type: "NUMBER" },
        parqueaderosMin: { type: "NUMBER" },
        garageType: { type: "STRING" },
        stratum: { type: "NUMBER" },
        estratoDeseado: { type: "ARRAY", items: { type: "NUMBER" } },
        adminFee: { type: "NUMBER" },
        description: { type: "STRING" },
        detalles: { type: "ARRAY", items: { type: "STRING" } },
        contactPhone: { type: "STRING" },
        contactName: { type: "STRING" },
        yearBuilt: { type: "NUMBER" },
        antiguedadAnos: { type: "NUMBER" },
        isCollaborativePool: { type: "BOOLEAN" },
        interiorExterior: {
          type: "STRING",
          enum: ["interior", "exterior", "NA"]
        },
        cuartoBanoServicio: {
          type: "STRING",
          enum: ["Si", "No", "NA"]
        },
        cocina: {
          type: "STRING",
          enum: ["cerrada", "abierta", "americana", "NA"]
        },
        lavanderiaIndependiente: {
          type: "STRING",
          enum: ["Si", "No", "NA"]
        },
        tipoPisos: {
          type: "ARRAY",
          items: { type: "STRING" }
        },
        depositos: { type: "NUMBER" },
        comisiones: { type: "STRING" },
        antiguedad: {
          type: "STRING",
          enum: ["nuevo", "1-5", "5-10", "10+", "NA"]
        },
        floorDetail: { type: "STRING" }
      }
    }
  },
  required: ["classification", "response"]
};

export interface CanonicalBarrioItem {
  canonical: string;
  lower: string;
  city?: string;
}

export interface FlyerVisionResult {
  isFlyerOrBanner: boolean;
  classification: "INMUEBLE" | "REQUERIMIENTO" | "CONSULTA_GENERAL";
  transactionType:
    | "venta"
    | "arriendo"
    | "venta_o_arriendo"
    | "arriendo_temporal"
    | "arriendo_con_opcion_de_compra"
    | "permuta"
    | "venta_permuta"
    | "aporte";
  propertyType?: string;
  title?: string;
  price?: number;
  rentPrice?: number;
  presupuestoMax?: number;
  presupuestoMin?: number;
  adminFee?: number;
  stratum?: number;
  area?: number;
  areaTotal?: number;
  areaPrivate?: number;
  areaMin?: number;
  adminFeeMax?: number;
  detalles?: string[];
  bedrooms?: number;
  bathrooms?: number;
  garages?: number;
  department?: string;
  city?: string;
  locality?: string;
  zone?: string;
  contactPhone?: string;
  contactName?: string;
  flyerVerbatimText?: string;
  reactionEmoji?: string;
}

export interface ConsultingTurn {
  role: "user" | "assistant";
  content: string;
  ts: number;
}

export interface DmTurn {
  role: "user" | "assistant";
  content: string;
  ts: number;
}
