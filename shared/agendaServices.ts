export type AgendaModalidadKey = "visita_presencial" | "llamada" | "videollamada";

export interface VecyAgendaServiceDef {
  slug: string;
  label: string;
  defaultCode: string;
  defaultModalidad: AgendaModalidadKey;
  requiresPropertyFields: boolean;
  showBusinessOption: boolean;
  description: string;
}

export const VECY_CANONICAL_AGENDA_URL = "https://vecygroup.com/agenda";

export const VECY_AGENDA_SERVICES: VecyAgendaServiceDef[] = [
  {
    slug: "visita",
    label: "Visitar inmueble",
    defaultCode: "VIS",
    defaultModalidad: "visita_presencial",
    requiresPropertyFields: true,
    showBusinessOption: true,
    description:
      "Agenda presencial o virtual segura para conocer un inmueble con verificación previa de identidad.",
  },
  {
    slug: "consignar",
    label: "Consignar o Comercializar Inmueble (Red 40/20/40)",
    defaultCode: "SRV-CON",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: true,
    description:
      "Comercialización discreta de inmuebles con red de más de 300 asesores y modelo colaborativo 40/20/40.",
  },
  {
    slug: "prestamo",
    label: "Préstamo con Garantía Hipotecaria",
    defaultCode: "SRV-HIP",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Soluciones de liquidez y créditos de libre inversión respaldados con garantía hipotecaria.",
  },
  {
    slug: "juridica",
    label: "Asesoría Jurídica Inmobiliaria Personalizada",
    defaultCode: "SRV-JUR",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Defensa legal inmobiliaria, recuperación pre-jurídica de comisiones, incumplimientos y Hábeas Data.",
  },
  {
    slug: "titulos",
    label: "Estudio de Títulos y Viabilidad Inmobiliaria",
    defaultCode: "SRV-TIT",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Auditoría de tradición de 20 años, gravámenes, embargos y viabilidad jurídica SNR.",
  },
  {
    slug: "notarial",
    label: "Saneamiento Notarial, Sucesiones y Trámites ORIP",
    defaultCode: "SRV-NOT",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Acompañamiento ante Notarías y ORIP en desenglobes, sucesiones y levantamiento de gravámenes.",
  },
  {
    slug: "avaluo",
    label: "Avalúo Comercial y Estudio de Mercado con IA",
    defaultCode: "SRV-AVA",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: true,
    description:
      "Valuación técnica Fitto y Corvini, análisis comparativo de mercado y rentabilidad con JanIA.",
  },
  {
    slug: "contrato",
    label: "Redacción o Auditoría de Contrato / Promesa",
    defaultCode: "SRV-CTR",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Elaboración y revisión blindada de promesas de compraventa, arrendamiento Ley 820 y corretaje.",
  },
  {
    slug: "tributaria",
    label: "Consultoría Tributaria y Notarial DIAN",
    defaultCode: "SRV-DIA",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Planeación de retención en la fuente, ganancia ocasional, timbre y costos de escrituración.",
  },
  {
    slug: "pot-ph",
    label: "Norma Urbana POT y Propiedad Horizontal",
    defaultCode: "SRV-POT",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Evaluación urbanística POT, reglamentos PH Ley 675, vivienda turística RNT y desenglobes.",
  },
  {
    slug: "proptech",
    label: "Soluciones PropTech, Web Inmobiliaria y Automatización IA",
    defaultCode: "SRV-PRO",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Desarrollo de portales marca blanca, tiendas inmobiliarias, CRM e implementación de JanIA privada.",
  },
  {
    slug: "marketing",
    label: "Marketing Digital Inmobiliario con IA",
    defaultCode: "SRV-MKT",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Estrategias de pauta, copywriting de alta conversión y posicionamiento para inmuebles y agencias.",
  },
  {
    slug: "curso-ia",
    label: "Capacitación / Curso de IA Inmobiliaria",
    defaultCode: "SRV-CUR",
    defaultModalidad: "videollamada",
    requiresPropertyFields: false,
    showBusinessOption: false,
    description:
      "Formación práctica en herramientas de Inteligencia Artificial aplicadas al corretaje inmobiliario.",
  },
];

function normalizeAgendaToken(raw?: string | null): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolveAgendaServiceFromQuery(raw?: string | null): VecyAgendaServiceDef | null {
  const token = normalizeAgendaToken(raw);
  if (!token) return null;

  const exactSlug = VECY_AGENDA_SERVICES.find(
    (svc) => normalizeAgendaToken(svc.slug) === token,
  );
  if (exactSlug) return exactSlug;

  const exactLabel = VECY_AGENDA_SERVICES.find(
    (svc) => normalizeAgendaToken(svc.label) === token,
  );
  if (exactLabel) return exactLabel;

  const partialMatch = VECY_AGENDA_SERVICES.find((svc) => {
    const labelNorm = normalizeAgendaToken(svc.label);
    const slugNorm = normalizeAgendaToken(svc.slug);
    return (
      labelNorm.includes(token) ||
      token.includes(slugNorm) ||
      (token.length >= 4 && token.includes(labelNorm))
    );
  });
  return partialMatch || null;
}

export function resolveAgendaModalidadFromQuery(raw?: string | null): AgendaModalidadKey | null {
  const token = normalizeAgendaToken(raw);
  if (!token) return null;
  if (token === "visita presencial" || token === "presencial") return "visita_presencial";
  if (token === "llamada" || token === "telefonica") return "llamada";
  if (token === "videollamada" || token === "virtual" || token === "meet") return "videollamada";
  return null;
}

export function buildAgendaServiceUrl(
  slugOrLabel: string,
  opts?: { modalidad?: AgendaModalidadKey | string; origin?: string },
): string {
  const resolved = resolveAgendaServiceFromQuery(slugOrLabel);
  const serviceParam = resolved ? resolved.slug : String(slugOrLabel || "").trim();
  const params = new URLSearchParams();
  if (serviceParam) {
    params.set("servicio", serviceParam);
  }
  const mod = resolveAgendaModalidadFromQuery(opts?.modalidad) || resolved?.defaultModalidad;
  if (mod) {
    params.set("modalidad", mod);
  }
  const queryStr = params.toString();
  const basePath = queryStr ? `/agenda?${queryStr}` : "/agenda";
  if (opts?.origin) {
    const cleanOrigin = String(opts.origin).trim().replace(/\/+$/, "");
    return `${cleanOrigin}${basePath}`;
  }
  return basePath;
}

export function isPropertyVisitService(serviceLabel?: string | null): boolean {
  const norm = normalizeAgendaToken(serviceLabel);
  if (!norm) return false;
  return norm === "visita" || norm === "visitar inmueble";
}
