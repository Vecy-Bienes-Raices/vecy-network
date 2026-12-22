import { z } from "zod";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { properties, requirements, propertyMatches, requirementProposals } from "../../drizzle/schema";
import { eq, and, desc } from "drizzle-orm";
import { evaluarMatch, calcularScoreMatch } from "../_core/matching";
import { scrubCompetitorAndContactInfo } from "../_core/urlImportService";
import { scrubPublicRealEstateCopy, stripExternalBrokerContactsFromText } from "../../shared/antiBypassSanitizer";
import { createMatchSignatureRequest, getMatchSignatureRequest } from "../_core/matchSignatureService";
import { VECY_MIN_MATCH_SCORE } from "../../shared/const";

export { VECY_MIN_MATCH_SCORE } from "../../shared/const";

const PRIVATE_PUBLIC_REQ_KEYS = new Set([
  "privateflyerurls",
  "telefono",
  "phone",
  "celular",
  "whatsapp",
  "email",
  "correo",
  "contacto",
  "contact",
  "enlaceorigen",
  "sourceurl",
  "advisorphone",
  "idusuariowhatsapp",
  "nombreusuariowhatsapp",
  "origennombre",
  "userid",
]);

const PRIVATE_EXTRA_KEY_RE =
  /(?:telefono|phone|celular|whatsapp|correo|email|contacto|privateflyer|enlaceorigen|sourceurl)/i;

export function sanitizePublicFreeText(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  // Limpiar enlaces directos wa.me / t.me / chat.whatsapp.com e identificadores JID/LID antes y después
  let cleaned = raw
    .replace(/\b\d{6,18}@(?:s\.whatsapp\.net|lid|g\.us)\b/gi, " ")
    .replace(/\b(?:lid|jid)\s*[:#-]?\s*\d{8,18}\b/gi, " ")
    .replace(/\b(?:wa\.me|t\.me|chat\.whatsapp\.com)(?:\/[^\s)]*)?/gi, " ");
  cleaned = scrubCompetitorAndContactInfo(cleaned);
  cleaned = stripExternalBrokerContactsFromText(cleaned);
  cleaned = cleaned
    .replace(/\b\d{6,18}@(?:s\.whatsapp\.net|lid|g\.us)\b/gi, " ")
    .replace(/\b(?:lid|jid)\s*[:#-]?\s*\d{8,18}\b/gi, " ")
    .replace(/\b(?:wa\.me|t\.me|chat\.whatsapp\.com)(?:\/[^\s)]*)?/gi, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/(?<!\$)\+\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}\b/g, " ")
    .replace(/\b(?:tel(?:[eé]fono)?(?:\s*fijo)?|fijo|pbx|llamar|contacto)\s*[:.#-]?\s*\d{3}[\s.-]?\d{4}\b/gi, " ")
    .replace(/(?<!\$)\b(?:\+?57[\s.-]?)?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b(?!(?:\s*(?:m2|m²|cop|millones|mm)\b))/gi, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
  return cleaned;
}

export function sanitizePublicValueDeep(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth >= 6) return null;
  if (typeof value === "string") {
    return sanitizePublicFreeText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePublicValueDeep(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PRIVATE_PUBLIC_REQ_KEYS.has(k.toLowerCase()) || PRIVATE_EXTRA_KEY_RE.test(k)) continue;
      out[k] = sanitizePublicValueDeep(v, depth + 1);
    }
    return out;
  }
  return value;
}

export const ALLOWED_PUBLIC_REQUIREMENT_CHARACTERISTICS = new Set([
  "tipoExacto",
  "subtipo",
  "departamento",
  "vereda",
  "corregimiento",
  "unidadAreaOriginal",
  "areaMax",
  "areaConstruidaMin",
  "areaLoteMin",
  "areaTerraza",
  "areaBalcon",
  "antiguedadMax",
  "piso",
  "pisoMinimo",
  "pisoAscensor",
  "interiorExterior",
  "topografia",
  "usoSuelo",
  "tipoGaraje",
  "deposito",
  "depositos",
  "cocina",
  "kitchenType",
  "balcon",
  "balconTerraza",
  "terraza",
  "estudio",
  "cbs",
  "cuartoBanoServicio",
  "ascensor",
  "vigilancia24h",
  "seguridad",
  "gimnasio",
  "piscina",
  "salonComunal",
  "zonaInfantil",
  "mascotas",
  "amoblado",
  "carro_electrico",
  "adminFeeIncluded",
  "formaPago",
  "serviciosLicencia",
  "habilitacionSalud",
  "salaJuntasRecepcion",
  "especificacionIndustrial",
  "gives",
  "wants",
  "otrasEspecificaciones",
]);

/**
 * Filtra y sanea `caracteristicasDeseadas` mediante lista blanca estricta:
 * conserva solo características inmobiliarias autorizadas y descarta metadatos privados u objetos anidados.
 */
export function sanitizePublicRequirementCharacteristics(
  raw: unknown,
  knownNames: string[] = [],
): Record<string, string | number | boolean | string[]> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_PUBLIC_REQUIREMENT_CHARACTERISTICS.has(k)) continue;
    if (v === null || v === undefined) continue;

    if (typeof v === "string") {
      const cleaned = sanitizePublicFreeText(scrubPublicRealEstateCopy(v, { knownNames }));
      if (cleaned) out[k] = cleaned;
      continue;
    }

    if (typeof v === "number") {
      if (Number.isFinite(v)) out[k] = v;
      continue;
    }

    if (typeof v === "boolean") {
      out[k] = v;
      continue;
    }

    if (Array.isArray(v)) {
      const safeArr = v
        .filter((item): item is string => typeof item === "string")
        .map((item) => sanitizePublicFreeText(scrubPublicRealEstateCopy(item, { knownNames })))
        .filter(Boolean);
      if (safeArr.length > 0) out[k] = safeArr;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

function maskAdvisorDisplayName(_rawName?: string | null): string {
  return "Asesor Verificado VECY";
}

/**
 * Protege la privacidad y antielusión de los requerimientos expuestos en la Tienda de Demandas (/demandas):
 * elimina teléfonos, correos, enlaces directos y datos personales manteniendo intacta la ficha técnica.
 */
export function shieldRequirementForPublicView<T extends Record<string, any>>(
  req: T
): Omit<T, "contactShielded" | "idUsuarioWhatsapp" | "nombreUsuarioWhatsapp"> & {
  contactShielded: true;
  idUsuarioWhatsapp: null;
  nombreUsuarioWhatsapp: string;
} {
  const knownNames = typeof req.nombreUsuarioWhatsapp === "string" ? [req.nombreUsuarioWhatsapp] : [];
  const cleanText = (value: string) => sanitizePublicFreeText(scrubPublicRealEstateCopy(value, { knownNames }));
  const extras = sanitizePublicRequirementCharacteristics(req.caracteristicasDeseadas, knownNames);
  const cleanName = typeof req.name === "string" ? cleanText(req.name) : "";
  const fallbackName = `Requerimiento ${req.tipoInmuebleDeseado || "inmueble"}`.trim();

  return {
    ...req,
    userId: null,
    idUsuarioWhatsapp: null,
    enlaceOrigen: null,
    origenNombre: null,
    nombreUsuarioWhatsapp: maskAdvisorDisplayName(req.nombreUsuarioWhatsapp || req.origenNombre),
    name: cleanName || fallbackName,
    ciudadDeseada: typeof req.ciudadDeseada === "string" ? cleanText(req.ciudadDeseada) : req.ciudadDeseada,
    addressCity: typeof req.addressCity === "string" ? cleanText(req.addressCity) : req.addressCity,
    zonaDeseada: typeof req.zonaDeseada === "string" ? cleanText(req.zonaDeseada) : req.zonaDeseada,
    addressNeighborhood: typeof req.addressNeighborhood === "string" ? cleanText(req.addressNeighborhood) : req.addressNeighborhood,
    addressLocality: typeof req.addressLocality === "string" ? cleanText(req.addressLocality) : req.addressLocality,
    rawText: typeof req.rawText === "string" ? cleanText(req.rawText) : req.rawText,
    anonymizedPublicSummary:
      typeof req.anonymizedPublicSummary === "string"
        ? cleanText(req.anonymizedPublicSummary)
        : req.anonymizedPublicSummary,
    caracteristicasDeseadas: extras,
    contactShielded: true as const,
  };
}

export function evaluateProposalCompatibility(requirement: any, property: any): {
  score: number;
  qualifiesHighMatch: boolean;
} {
  const hasStructuredReq = Boolean(requirement?.name || requirement?.presupuestoMax || requirement?.ciudadDeseada);
  const reqSector = requirement?.zonaDeseada || requirement?.addressNeighborhood || "";
  const reqCity = requirement?.ciudadDeseada || "";
  const reqBudget = requirement?.presupuestoMax ? `$${requirement.presupuestoMax}` : "";
  const reqForMatch =
    String(requirement?.rawText || "").trim() || !hasStructuredReq
      ? requirement
      : {
          ...requirement,
          rawText: [
            requirement?.name || `Requerimiento de ${requirement?.tipoInmuebleDeseado || "inmueble"}`,
            requirement?.tipoNegocioDeseado ? `en ${requirement.tipoNegocioDeseado}` : "",
            reqSector ? `sector ${reqSector}` : "",
            reqCity ? `ciudad ${reqCity}` : "",
            reqBudget ? `presupuesto máximo ${reqBudget}` : "",
            requirement?.areaMin ? `área mínima ${requirement.areaMin} m2` : "",
            requirement?.habitacionesMin ? `${requirement.habitacionesMin} habitaciones` : "",
            requirement?.banosMin ? `${requirement.banosMin} baños` : "",
            requirement?.parqueaderosMin ? `${requirement.parqueaderosMin} parqueaderos` : "",
          ]
            .filter(Boolean)
            .join(", "),
        };

  const hasStructuredProp = Boolean(property?.description || property?.name || property?.price || property?.city);
  const propSector = property?.addressNeighborhood || property?.zone || "";
  const propCity = property?.city || property?.addressCity || "";
  const propPrice = property?.price || property?.rentPrice ? `$${property.price || property.rentPrice}` : "";
  const propForMatch =
    String(property?.rawText || "").trim() || !hasStructuredProp
      ? property
      : {
          ...property,
          rawText: [
            property?.name || `Inmueble ${property?.propertyType || ""}`,
            property?.transactionType ? `en ${property.transactionType}` : "",
            propSector ? `sector ${propSector}` : "",
            propCity ? `ciudad ${propCity}` : "",
            propPrice ? `valor ${propPrice}` : "",
            property?.areaTotal ? `área ${property.areaTotal} m2` : "",
            property?.bedrooms ? `${property.bedrooms} habitaciones` : "",
            property?.bathrooms ? `${property.bathrooms} baños` : "",
            property?.garages ? `${property.garages} parqueaderos` : "",
            property?.description || "",
          ]
            .filter(Boolean)
            .join(", "),
        };

  const rawScore = Number(calcularScoreMatch(reqForMatch, propForMatch) || 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore * 100) / 100));
  return {
    score,
    qualifiesHighMatch: score >= VECY_MIN_MATCH_SCORE,
  };
}

export const matchingRouter = router({
  /**
   * Buscar matches para un inmueble específico (Oferta -> Demanda)
   */
  findMatchesForProperty: adminProcedure
    .input(z.object({ propertyId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database unavailable");

      const property = await db.select().from(properties).where(eq(properties.id, input.propertyId)).limit(1);
      if (property.length === 0) throw new Error("Propiedad no encontrada");

      const p = property[0];

      // Buscar requerimientos activos que coincidan estrictamente
      const activeReqs = await db.select().from(requirements).where(eq(requirements.status, 'active'));

      const matches = activeReqs
        .map(r => ({
          requirementId: r.id,
          score: calcularScoreMatch(r, p)
        }))
        .filter(m => m.score >= VECY_MIN_MATCH_SCORE);

      return matches.slice(0, 10);
    }),

  /**
   * Registrar un requerimiento y buscar matches inmediatos (requiere sesión verificada)
   */
  createRequirement: protectedProcedure
    .input(z.object({
      tipoInmuebleDeseado: z.enum([
        "apartment", "house", "building", "warehouse", "farm", "hotel", 
        "office", "land", "commercial", "loft", "consultorio", "cabin", "parking", "commercial_parking"
      ]),
      tipoNegocioDeseado: z.enum([
        "venta", "arriendo", "venta_o_arriendo", "arriendo_temporal",
        "arriendo_con_opcion_de_compra", "permuta", "venta_permuta", "aporte"
      ]),
      ciudadDeseada: z.string().default("Bogotá"),
      zonaDeseada: z.string().optional(),
      presupuestoMax: z.string(),
      habitacionesMin: z.number().optional(),
      banosMin: z.number().optional(),
      garajes: z.number().optional(),
      interiorExterior: z.enum(["interior", "exterior"]).optional(),
      pisoDeseado: z.number().optional(),
      idUsuarioWhatsapp: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database unavailable");

      const effectivePhone =
        ctx.user.role === 'admin'
          ? (input.idUsuarioWhatsapp?.trim() || (ctx.user as any).phone?.trim() || null)
          : ((ctx.user as any).phone?.trim() || null);

      const {
        evaluateAndCleanDemandTextForAutoGate,
        autoApproveRegisteredDemandInCleanStore,
      } = await import("../_core/jania/autoGatekeeperService");
      const rawTitle = `Busco ${input.tipoInmuebleDeseado} en ${input.tipoNegocioDeseado} en ${input.zonaDeseada || input.ciudadDeseada}`;
      const gate = evaluateAndCleanDemandTextForAutoGate({
        title: rawTitle,
        notes: input.zonaDeseada || "",
        knownPersonNames: ctx.user.name ? [ctx.user.name] : [],
      });

      const newReq = await db.insert(requirements).values({
        userId: ctx.user.id,
        name: gate.cleanedTitle,
        tipoInmuebleDeseado: input.tipoInmuebleDeseado,
        tipoNegocioDeseado: input.tipoNegocioDeseado,
        ciudadDeseada: input.ciudadDeseada,
        zonaDeseada: input.zonaDeseada,
        presupuestoMax: input.presupuestoMax,
        presupuestoMin: "0",
        habitacionesMin: input.habitacionesMin || null,
        banosMin: input.banosMin || null,
        parqueaderosMin: input.garajes || null,
        status: "active",
        nombreUsuarioWhatsapp: ctx.user.name || null,
        idUsuarioWhatsapp: effectivePhone,
        origenTipo: ctx.user.role === "admin" ? "web_admin_unified" : "web_portal_user",
        caracteristicasDeseadas: {
          ...(input.interiorExterior ? { interiorExterior: input.interiorExterior } : {}),
          ...(input.pisoDeseado !== undefined ? { pisoDeseado: input.pisoDeseado } : {})
        }
      }).returning();

      const reqId = newReq[0].id;
      const req = newReq[0];

      try {
        await autoApproveRegisteredDemandInCleanStore({
          requirementId: reqId,
          transactionType: req.tipoNegocioDeseado,
          propertyType: req.tipoInmuebleDeseado,
          city: req.ciudadDeseada,
          generalZone: req.zonaDeseada || req.ciudadDeseada,
          budgetMin: req.presupuestoMin,
          budgetMax: req.presupuestoMax,
          bedroomsMin: req.habitacionesMin,
          bathroomsMin: req.banosMin,
          garagesMin: req.parqueaderosMin,
          summary: gate.cleanedTitle,
          userId: ctx.user.id,
          requesterName: ctx.user.name || null,
          requesterPhone: effectivePhone,
          origenTipo: req.origenTipo,
        });
      } catch (gateErr: any) {
        console.warn("[matching.createRequirement] Aviso en Portero Automático:", gateErr?.message || gateErr);
      }

      // Buscar todos los inmuebles disponibles
      const activeProps = await db.select().from(properties).where(eq(properties.available, true));

      // Filtrar usando el motor de decisión estricto
      const matches = activeProps
        .map(p => ({
          propertyId: p.id,
          score: calcularScoreMatch(req, p)
        }))
        .filter(m => m.score >= VECY_MIN_MATCH_SCORE);

      // Guardar matches encontrados
      for (const m of matches) {
        await db.insert(propertyMatches).values({
          requirementId: reqId,
          propertyId: m.propertyId,
          matchScore: m.score.toFixed(2),
          status: 'suggested'
        }).onConflictDoNothing();
      }

      return {
        requirementId: reqId,
        matchesFound: matches.length,
        gatekeeperNotice: gate.noticeForUser,
        gatekeeperContactRemoved: gate.contactRemoved,
      };
    }),

  /**
   * Cruce Ad-Hoc instantáneo de requerimiento u oferta en texto crudo (solo administradores)
   */
  quickMatchAdHoc: adminProcedure
    .input(z.object({
      rawText: z.string(),
      channel: z.enum(['admin', 'public']).default('admin'),
    }))
    .mutation(async ({ input }) => {
      const { executeAdHocMatch } = await import("../_core/matchAdHocService");
      return await executeAdHocMatch(input.rawText, input.channel);
    }),

  /**
   * Postular un inmueble propio a un requerimiento activo de la Tienda de Demandas (/demandas).
   * Mantiene contacto blindado (contactShielded) y exige acuerdo digital Ley 527 cuando aplica.
   */
  proposePropertyToRequirement: protectedProcedure
    .input(z.object({
      requirementId: z.number().int().positive(),
      propertyId: z.number().int().positive(),
      message: z.string().max(1000).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const [reqRow] = await db
        .select()
        .from(requirements)
        .where(eq(requirements.id, input.requirementId))
        .limit(1);
      if (!reqRow) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Requerimiento no encontrado." });
      }
      if (reqRow.status !== "active") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Este requerimiento ya no está activo." });
      }

      const [propRow] = await db
        .select()
        .from(properties)
        .where(eq(properties.id, input.propertyId))
        .limit(1);
      if (!propRow) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Inmueble no encontrado." });
      }
      if (ctx.user.role !== "admin" && propRow.agentId !== ctx.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Solo puedes postular inmuebles publicados bajo tu cuenta.",
        });
      }
      if (propRow.available === false) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "El inmueble seleccionado no está disponible." });
      }

      const { score, qualifiesHighMatch } = evaluateProposalCompatibility(reqRow, propRow);
      const isSameOwner = reqRow.userId === ctx.user.id;
      const agreementRequired = ctx.user.role !== "admin" && !isSameOwner;

      let signatureToken: string | null = null;
      let signatureUrl: string | null = null;
      let initialStatus = "submitted";
      let contactUnlocked = !agreementRequired;

      if (agreementRequired) {
        const sig = await createMatchSignatureRequest({
          userJid: ctx.user.phone || ctx.user.email || `web-user-${ctx.user.id}`,
          userName: ctx.user.name || undefined,
          userRole: "agente_inmobiliario",
          requirementId: reqRow.id,
          requirementTitle: reqRow.name || `Requerimiento #R${reqRow.id}`,
          matches: [
            {
              matchCode: `#R${reqRow.id}-P${propRow.id}`,
              propertyCode: propRow.externalListingId || `PROP-${propRow.id}`,
              propertyId: propRow.id,
              score: Math.round(score),
              tipoInmueble: String(propRow.propertyType || "Inmueble"),
              zona: propRow.addressNeighborhood || propRow.zone || "Colombia",
              ciudad: propRow.addressCity || propRow.city || "Colombia",
              precioOCanon: `$${Number(propRow.price || 0).toLocaleString("es-CO")} COP`,
              area: propRow.areaTotal ? `${propRow.areaTotal} m²` : undefined,
            },
          ],
        });
        signatureToken = sig.token;
        signatureUrl = `/firma-match/${sig.token}`;
        initialStatus = "pending_signature";
        contactUnlocked = false;
      }

      const cleanMessage = input.message ? scrubCompetitorAndContactInfo(input.message).slice(0, 800) : null;

      const [proposal] = await db
        .insert(requirementProposals)
        .values({
          requirementId: reqRow.id,
          propertyId: propRow.id,
          proposingUserId: ctx.user.id,
          matchScore: score.toFixed(2),
          message: cleanMessage,
          status: initialStatus,
          agreementRequired,
          signatureToken,
          agreementSignedAt: agreementRequired ? null : new Date(),
          contactUnlocked,
          metadata: {
            qualifiesHighMatch,
            propertyName: propRow.name,
            propertyCode: propRow.externalListingId || `PROP-${propRow.id}`,
            proposerName: ctx.user.name || "Agente VECY",
          },
        })
        .onConflictDoUpdate({
          target: [requirementProposals.requirementId, requirementProposals.propertyId, requirementProposals.proposingUserId],
          set: {
            matchScore: score.toFixed(2),
            message: cleanMessage,
            status: initialStatus,
            agreementRequired,
            signatureToken: signatureToken ?? undefined,
            contactUnlocked,
            updatedAt: new Date(),
          },
        })
        .returning();

      if (qualifiesHighMatch) {
        await db
          .insert(propertyMatches)
          .values({
            requirementId: reqRow.id,
            propertyId: propRow.id,
            matchScore: score.toFixed(2),
            matchReason: `Postulación directa desde Tienda de Demandas (${Math.round(score)}% afinidad)`,
            status: "suggested",
          })
          .onConflictDoNothing();
      }

      return {
        proposal,
        matchScore: score,
        qualifiesHighMatch,
        agreementRequired,
        signatureToken,
        signatureUrl,
        contactShielded: true as const,
      };
    }),

  listMyProposals: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

    const rows = await db
      .select({
        proposal: requirementProposals,
        propertyName: properties.name,
        propertyCode: properties.externalListingId,
        requirementName: requirements.name,
        requirementZone: requirements.addressNeighborhood,
        requirementCity: requirements.ciudadDeseada,
      })
      .from(requirementProposals)
      .innerJoin(properties, eq(requirementProposals.propertyId, properties.id))
      .innerJoin(requirements, eq(requirementProposals.requirementId, requirements.id))
      .where(eq(requirementProposals.proposingUserId, ctx.user.id))
      .orderBy(desc(requirementProposals.updatedAt));

    for (const row of rows) {
      if (row.proposal.status === "pending_signature" && row.proposal.signatureToken) {
        const sigRec = await getMatchSignatureRequest(row.proposal.signatureToken);
        if (sigRec?.status === "signed") {
          await db
            .update(requirementProposals)
            .set({
              status: "submitted",
              agreementSignedAt: sigRec.signedAt ? new Date(sigRec.signedAt) : new Date(),
              contactUnlocked: true,
              updatedAt: new Date(),
            })
            .where(eq(requirementProposals.id, row.proposal.id));
          row.proposal.status = "submitted";
          row.proposal.contactUnlocked = true;
        }
      }
    }

    return rows;
  }),

  listIncomingProposals: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

    const query = db
      .select({
        proposal: requirementProposals,
        propertyName: properties.name,
        propertyCode: properties.externalListingId,
        requirementName: requirements.name,
        requirementOwnerId: requirements.userId,
      })
      .from(requirementProposals)
      .innerJoin(properties, eq(requirementProposals.propertyId, properties.id))
      .innerJoin(requirements, eq(requirementProposals.requirementId, requirements.id));

    const rows =
      ctx.user.role === "admin"
        ? await query.orderBy(desc(requirementProposals.createdAt))
        : await query.where(eq(requirements.userId, ctx.user.id)).orderBy(desc(requirementProposals.createdAt));

    return rows;
  }),

  confirmProposalSignature: protectedProcedure
    .input(z.object({ proposalId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const [proposal] = await db
        .select()
        .from(requirementProposals)
        .where(eq(requirementProposals.id, input.proposalId))
        .limit(1);

      if (!proposal) throw new TRPCError({ code: "NOT_FOUND", message: "Postulación no encontrada." });
      if (ctx.user.role !== "admin" && proposal.proposingUserId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      if (proposal.agreementRequired && proposal.signatureToken) {
        const sigRec = await getMatchSignatureRequest(proposal.signatureToken);
        if (!sigRec || sigRec.status !== "signed") {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Debes completar primero la firma digital del acuerdo colaborativo.",
          });
        }
      }

      const [updated] = await db
        .update(requirementProposals)
        .set({
          status: "submitted",
          agreementSignedAt: proposal.agreementSignedAt ?? new Date(),
          contactUnlocked: true,
          updatedAt: new Date(),
        })
        .where(eq(requirementProposals.id, proposal.id))
        .returning();

      return updated;
    }),
});

