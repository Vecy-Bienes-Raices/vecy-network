/**
 * Helpers determinísticos para el catálogo de inmuebles, agendamiento real en Vecy Agenda Pro
 * y normalización de URLs públicas hacia https://vecygroup.com (Bloque 1 — v34.51).
 */
import { eq, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { properties, solicitudes, users } from "../../../drizzle/schema";
import { captureLeadIntoCrm } from "../crmService";
import {
  buildAgendaServiceUrl,
  resolveAgendaServiceFromQuery,
  VECY_CANONICAL_AGENDA_URL,
} from "../../../shared/agendaServices";
import { filterPublicSafePropertyImages } from "../../../shared/antiBypassSanitizer";
import { CATALOG_FRESHNESS_DAYS } from "../publicVisibilityPolicy";
import { getParkingPropertyType } from "../../../shared/colombiaCatalog";

export const VECY_CANONICAL_PUBLIC_ORIGIN = "https://vecygroup.com";
export const VECY_CANONICAL_REQUIREMENTS_URL = "https://vecygroup.com/requerimientos";
export { CATALOG_FRESHNESS_DAYS } from "../publicVisibilityPolicy";

const PROPERTY_TYPE_SYNONYMS: Array<{ enumValue: string; tokens: string[] }> = [
  {
    enumValue: "apartment",
    tokens: [
      "apartment",
      "apartamento",
      "apartamentos",
      "apto",
      "aptos",
      "penthouse",
      "pent house",
      "apartaestudio",
      "aparta estudio",
      "duplex",
      "studio",
    ],
  },
  {
    enumValue: "house",
    tokens: [
      "house",
      "casa",
      "casas",
      "casa campestre",
      "casa quinta",
      "villa",
      "chalet",
    ],
  },
  {
    enumValue: "building",
    tokens: ["building", "edificio", "edificios", "torre"],
  },
  {
    enumValue: "warehouse",
    tokens: ["warehouse", "bodega", "bodegas", "galpon", "nave"],
  },
  {
    enumValue: "farm",
    tokens: ["farm", "finca", "fincas", "hacienda", "parcela"],
  },
  {
    enumValue: "hotel",
    tokens: ["hotel", "hoteles", "hostal", "apartahotel", "aparta hotel"],
  },
  {
    enumValue: "office",
    tokens: ["office", "oficina", "oficinas"],
  },
  {
    enumValue: "land",
    tokens: ["land", "lote", "lotes", "terreno", "terrenos", "predio", "tierra"],
  },
  {
    enumValue: "commercial",
    tokens: ["commercial", "local", "locales", "local comercial", "comercial"],
  },
  {
    enumValue: "loft",
    tokens: ["loft"],
  },
  {
    enumValue: "consultorio",
    tokens: ["consultorio", "consultorios"],
  },
  {
    enumValue: "cabin",
    tokens: ["cabin", "cabana", "cabanas"],
  },
];

function normalizeTokenText(raw?: string | null): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Mapea nombres de inmuebles en español o inglés a los valores exactos de propertyTypeEnum en PostgreSQL.
 */
export function normalizeCatalogPropertyType(raw?: string): string | null {
  const parkingType = getParkingPropertyType(raw);
  if (parkingType) return parkingType;
  const norm = normalizeTokenText(raw);
  if (!norm) return null;

  for (const entry of PROPERTY_TYPE_SYNONYMS) {
    if (entry.tokens.includes(norm)) {
      return entry.enumValue;
    }
  }

  for (const entry of PROPERTY_TYPE_SYNONYMS) {
    if (
      entry.tokens.some(
        (token) =>
          (token.length >= 4 && norm.includes(token)) ||
          (norm.length >= 4 && token.includes(norm)),
      )
    ) {
      return entry.enumValue;
    }
  }

  return null;
}

/**
 * Mapea variantes de negocio en español al enum transactionType de PostgreSQL.
 */
export function normalizeCatalogTransactionType(raw?: string): string | null {
  const norm = normalizeTokenText(raw);
  if (!norm) return null;

  if (
    norm === "venta o arriendo" ||
    norm === "compra o arriendo" ||
    norm === "arriendo o venta" ||
    norm.includes("venta o arriendo")
  ) {
    return "venta_o_arriendo";
  }
  if (
    norm === "arriendo con opcion de compra" ||
    norm.includes("opcion de compra")
  ) {
    return "arriendo_con_opcion_de_compra";
  }
  if (
    norm === "arriendo temporal" ||
    norm.includes("temporal") ||
    norm.includes("vacacional") ||
    norm.includes("renta corta")
  ) {
    return "arriendo_temporal";
  }
  if (norm === "venta permuta" || (norm.includes("venta") && norm.includes("permuta"))) {
    return "venta_permuta";
  }
  if (norm === "permuta" || norm.includes("intercambio") || norm.includes("trueque")) {
    return "permuta";
  }
  if (norm === "aporte") {
    return "aporte";
  }
  if (
    norm === "arriendo" ||
    /\b(?:arrendar|arriendo|alquiler|alquilar|renta|canon)\b/.test(norm)
  ) {
    return "arriendo";
  }
  if (norm === "venta" || /\b(?:venta|vender|compra|comprar)\b/.test(norm)) {
    return "venta";
  }

  return null;
}

/**
 * Retorna los transactionType compatibles para búsquedas en el catálogo.
 */
export function getCompatibleTransactionTypesForCatalog(mappedTx: string | null): string[] {
  if (!mappedTx) return [];
  if (mappedTx === "venta") {
    return ["venta", "venta_o_arriendo", "venta_permuta", "arriendo_con_opcion_de_compra"];
  }
  if (mappedTx === "arriendo") {
    return ["arriendo", "venta_o_arriendo", "arriendo_temporal"];
  }
  return [mappedTx];
}

/**
 * Construye el enlace canónico público de una propiedad en vecygroup.com.
 */
export function buildCanonicalPropertyUrl(propertyId: number): string {
  return `${VECY_CANONICAL_PUBLIC_ORIGIN}/property/${propertyId}`;
}

/**
 * Determina si una propiedad pertenece al inventario propio del portal web (exento de expiración a 15 días de grupos).
 */
export function isWebPortalPropertyOrigin(prop: {
  origenTipo?: string | null;
  canonicalExternalId?: string | null;
}): boolean {
  return (
    prop.origenTipo === "web_admin_unified" ||
    String(prop.canonicalExternalId || "").startsWith("VECY:") ||
    !prop.origenTipo
  );
}

/**
 * Valida si una oferta o demanda se encuentra dentro de la ventana de vigencia doctrinal de 15 días
 * considerando sus actualizaciones/republicaciones más recientes.
 */
export function isListingWithinFreshnessWindow(params: {
  fechaUltimaPublicacion?: Date | string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
  isWebPortalInventory?: boolean;
  maxDays?: number;
  nowMs?: number;
}): boolean {
  if (params.isWebPortalInventory === true) {
    return true;
  }
  const nowMs = params.nowMs ?? Date.now();
  const maxDays = params.maxDays ?? CATALOG_FRESHNESS_DAYS;
  const candidateDates = [params.fechaUltimaPublicacion, params.updatedAt, params.createdAt];
  let latestMs: number | null = null;

  for (const rawDate of candidateDates) {
    if (!rawDate) continue;
    const ms = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
    if (Number.isFinite(ms) && (latestMs === null || ms > latestMs)) {
      latestMs = ms;
    }
  }

  if (latestMs === null) {
    return false;
  }

  const ageDays = Math.max(0, (nowMs - latestMs) / (1000 * 60 * 60 * 24));
  return ageDays <= maxDays;
}

/**
 * Valida elegibilidad de una propiedad para el catálogo público (disponibilidad, privacidad y vigencia 15d).
 */
export function isPropertyEligibleForPublicCatalog(
  prop: {
    available?: boolean | null;
    republishToVecyStore?: boolean | null;
    visibilityScope?: string | null;
    origenTipo?: string | null;
    canonicalExternalId?: string | null;
    fechaUltimaPublicacion?: Date | string | null;
    updatedAt?: Date | string | null;
    createdAt?: Date | string | null;
  },
  nowMs?: number,
): boolean {
  if (prop.available === false) return false;
  if (prop.republishToVecyStore === false) return false;
  if (prop.visibilityScope === "private" || prop.visibilityScope === "agent_only") {
    return false;
  }
  return isListingWithinFreshnessWindow({
    fechaUltimaPublicacion: prop.fechaUltimaPublicacion,
    updatedAt: prop.updatedAt,
    createdAt: prop.createdAt,
    isWebPortalInventory: isWebPortalPropertyOrigin(prop),
    nowMs,
  });
}

/**
 * Opción A — Vitrina Pública de vecygroup.com:
 * Exige elegibilidad pública (disponible, no privado, vigente <= 15d) Y además que pertenezca
 * al portal web propio o cuente con fotografías reales. Ofertas crudas de grupos sin fotos
 * se reservan exclusivamente para la Mesa de Coincidencias (Match 85%-100%).
 */
export function isPropertyEligibleForOpenShowcase(
  prop: {
    available?: boolean | null;
    republishToVecyStore?: boolean | null;
    visibilityScope?: string | null;
    origenTipo?: string | null;
    canonicalExternalId?: string | null;
    fechaUltimaPublicacion?: Date | string | null;
    updatedAt?: Date | string | null;
    createdAt?: Date | string | null;
    images?: unknown;
  },
  nowMs?: number,
): boolean {
  if (!isPropertyEligibleForPublicCatalog(prop, nowMs)) return false;
  if (isWebPortalPropertyOrigin(prop)) return true;
  return filterPublicSafePropertyImages(prop.images).length > 0;
}

/**
 * Valida elegibilidad de un requerimiento (demanda) para el catálogo público (activo, visible y vigencia 15d).
 */
export function isRequirementEligibleForPublicCatalog(
  req: {
    status?: string | null;
    publishToReqStore?: boolean | null;
    fechaUltimaPublicacion?: Date | string | null;
    updatedAt?: Date | string | null;
    createdAt?: Date | string | null;
  },
  nowMs?: number,
): boolean {
  if (req.status && req.status !== "active") return false;
  if (req.publishToReqStore === false) return false;
  return isListingWithinFreshnessWindow({
    fechaUltimaPublicacion: req.fechaUltimaPublicacion,
    updatedAt: req.updatedAt,
    createdAt: req.createdAt,
    isWebPortalInventory: false,
    nowMs,
  });
}

/**
 * Reemplaza dominios legados de Vercel de VECY por https://vecygroup.com manteniendo rutas y parámetros.
 */
export function normalizeVecyPublicUrls(text: string): string {
  if (!text) return text;
  return text
    .replace(/https?:\/\/(?:www\.)?vecy-agenda-pro\.vercel\.app\/?/gi, VECY_CANONICAL_AGENDA_URL)
    .replace(
      /https?:\/\/(?:www\.)?(?:vecy-bienes-raices|vecy-network)\.vercel\.app/gi,
      VECY_CANONICAL_PUBLIC_ORIGIN,
    );
}

export interface PersistDmAppointmentInput {
  userId: string;
  userName: string;
  tituloVisita: string;
  fechaHoraTexto: string;
  ubicacion?: string;
  detalles?: string;
  codigoInmueble?: string;
  servicioSolicitado?: string;
  correoCliente?: string;
  modalidad?: string;
  dbOverride?: any;
  captureLeadFn?: typeof captureLeadIntoCrm;
}

export interface PersistDmAppointmentResult {
  persisted: boolean;
  solicitudId: number | null;
  appointmentCode: string | null;
  leadId: number | null;
  agendaUrl: string;
}

function extractPhoneFromUserId(userId: string): string {
  const clean = String(userId || "").split(":")[0].split("@")[0].replace(/\D/g, "");
  return clean;
}

function parsePropertyIdFromCode(codigo?: string): number | null {
  if (!codigo) return null;
  const m = String(codigo).match(/(\d{1,9})/);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseFechaAndHoraBogota(fechaHoraTexto: string): {
  fechaCitaTexto: string;
  horaCita: string;
} {
  const raw = String(fechaHoraTexto || "").trim();
  if (!raw) {
    return { fechaCitaTexto: "Por confirmar", horaCita: "Por confirmar" };
  }

  // Si viene formato ISO (ej. 2026-12-05T15:00:00 o 2026-12-05 15:00)
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2})/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const fechaCitaTexto = parsed.toLocaleDateString("es-CO", {
        timeZone: "America/Bogota",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      const horaCita = parsed.toLocaleTimeString("es-CO", {
        timeZone: "America/Bogota",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
      return { fechaCitaTexto, horaCita };
    }
  }

  const timeMatch = raw.match(/\b(\d{1,2}(?::\d{2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?|am|pm|horas|hrs)?)\b/i);
  if (timeMatch && /\d/.test(timeMatch[1]) && raw.length > timeMatch[1].length + 2) {
    const horaCita = timeMatch[1].trim();
    const fechaPart = raw.replace(timeMatch[0], "").replace(/^(?:el|para\s+el|a\s+las)\s+/i, "").replace(/[\s,-]+$/g, "").trim();
    return {
      fechaCitaTexto: fechaPart || raw,
      horaCita,
    };
  }

  return { fechaCitaTexto: raw, horaCita: "Por confirmar" };
}

function resolveAgendaPublicUrl(servicioSolicitado?: string, modalidad?: string): string {
  const resolvedSvc = resolveAgendaServiceFromQuery(servicioSolicitado || "visita");
  if (resolvedSvc) {
    return buildAgendaServiceUrl(resolvedSvc.slug, {
      modalidad: modalidad || resolvedSvc.defaultModalidad,
      origin: VECY_CANONICAL_PUBLIC_ORIGIN,
    });
  }
  return VECY_CANONICAL_AGENDA_URL;
}

/**
 * Registra en Vecy Agenda Pro (tabla solicitudes) y en el CRM (leads) una visita o cita agendada desde DM.
 */
export async function persistDmAppointmentToAgendaAndCrm(
  input: PersistDmAppointmentInput,
): Promise<PersistDmAppointmentResult> {
  const agendaUrl = resolveAgendaPublicUrl(input.servicioSolicitado, input.modalidad);
  const db = input.dbOverride ?? (process.env.NODE_ENV === "test" ? null : await getDb());
  if (!db) {
    return {
      persisted: false,
      solicitudId: null,
      appointmentCode: null,
      leadId: null,
      agendaUrl,
    };
  }

  const cleanPhone = extractPhoneFromUserId(input.userId);
  const propertyId = parsePropertyIdFromCode(input.codigoInmueble);
  const { fechaCitaTexto, horaCita } = parseFechaAndHoraBogota(input.fechaHoraTexto);
  const clientName = (input.userName || "").trim() || (cleanPhone ? `Cliente +${cleanPhone.slice(-4)}` : "Cliente WhatsApp");
  const serviceLabel = (input.servicioSolicitado || "").trim() || "Visitar inmueble";
  const modalidadFinal = (input.modalidad || "").trim() || "visita_presencial";

  try {
    let resolvedAgentId: number | null = null;
    let resolvedAgencyId: number | null = null;
    let propertyZone: string | undefined;
    let propertyCity: string | undefined;
    let propertyTx: string | undefined;

    if (propertyId && typeof db.select === "function") {
      try {
        const [propRow] = await db
          .select({
            id: properties.id,
            agentId: properties.agentId,
            agencyId: properties.agencyId,
            zone: properties.zone,
            city: properties.city,
            transactionType: properties.transactionType,
          })
          .from(properties)
          .where(eq(properties.id, propertyId))
          .limit(1);
        if (propRow) {
          resolvedAgentId = propRow.agentId ?? null;
          resolvedAgencyId = propRow.agencyId ?? null;
          propertyZone = propRow.zone ?? undefined;
          propertyCity = propRow.city ?? undefined;
          propertyTx = propRow.transactionType ?? undefined;
        }
      } catch {
        // Ignorar si falla la resolución auxiliar de propiedad
      }
    }

    if (!resolvedAgentId && typeof db.select === "function") {
      try {
        const [adminUser] = await db
          .select({ id: users.id, defaultAgencyId: users.defaultAgencyId })
          .from(users)
          .where(eq(users.role, "admin"))
          .limit(1);
        if (adminUser) {
          resolvedAgentId = adminUser.id;
          resolvedAgencyId = resolvedAgencyId ?? adminUser.defaultAgencyId ?? null;
        }
      } catch {
        // Ignorar si no existe tabla users en contexto mínimo
      }
    }

    const maxRes = await db
      .select({ maxId: sql<number>`COALESCE(MAX(solicitud_id), 0)` })
      .from(solicitudes);
    const nextSolicitudId = Math.max(Number(maxRes?.[0]?.maxId || 0), 1144) + 1;
    const codigoFinal = input.codigoInmueble || (propertyId ? `ID-${propertyId}` : null);

    await db.insert(solicitudes).values({
      id: sql`nextval('solicitudes_id_seq')`,
      solicitudId: nextSolicitudId,
      solicitanteNombre: clientName,
      solicitanteTipoPersona: "Persona Natural",
      solicitantePerfil: "Cliente directo",
      solicitanteEmail: input.correoCliente || null,
      solicitanteCelular: cleanPhone || null,
      servicioSolicitado: serviceLabel,
      nombreInmueble: input.tituloVisita || "Visita Inmobiliaria",
      codigoInmueble: codigoFinal,
      opcionNegocio: propertyTx || "Venta",
      fechaCitaTexto,
      horaCita,
      cantidadPersonas: 1,
      interesadoNombre: clientName,
      direccionInmueble: input.ubicacion || null,
      agentId: resolvedAgentId ? String(resolvedAgentId) : null,
      estado: "pendiente_confirmacion",
      modalidad: modalidadFinal,
      createdAt: new Date(),
    });

    const appointmentCode = `VIS-${nextSolicitudId}`;
    let leadId: number | null = null;

    if (resolvedAgentId) {
      try {
        const captureFn = input.captureLeadFn ?? captureLeadIntoCrm;
        const crmRes = await captureFn({
          agentId: resolvedAgentId,
          agencyId: resolvedAgencyId,
          name: clientName,
          email: input.correoCliente || null,
          phone: cleanPhone || null,
          inquiryType: propertyTx === "arriendo" ? "rent" : "buy",
          propertyId: propertyId ?? null,
          preferredZone: propertyZone ?? input.ubicacion,
          preferredCity: propertyCity,
          message: [input.tituloVisita, input.fechaHoraTexto, input.detalles].filter(Boolean).join(" · "),
          source: "agenda",
          pipelineStage: "visita_agendada",
          temperature: "hot",
          tags: ["whatsapp_dm", "jania_agenda"],
          solicitudId: nextSolicitudId,
          activityTitle: `Cita agendada por JanIA (${appointmentCode})`,
          activityBody: `Servicio: ${serviceLabel} | Fecha: ${fechaCitaTexto} ${horaCita}${input.ubicacion ? ` | Lugar: ${input.ubicacion}` : ""}`,
        });
        leadId = crmRes?.lead?.id ?? null;
      } catch (crmErr: any) {
        console.warn("[JanIA-Agenda] Error no bloqueante registrando lead en CRM:", crmErr?.message);
      }
    }

    return {
      persisted: true,
      solicitudId: nextSolicitudId,
      appointmentCode,
      leadId,
      agendaUrl,
    };
  } catch (err: any) {
    console.warn("[JanIA-Agenda] Error persistiendo cita en Vecy Agenda Pro:", err?.message);
    return {
      persisted: false,
      solicitudId: null,
      appointmentCode: null,
      leadId: null,
      agendaUrl,
    };
  }
}
