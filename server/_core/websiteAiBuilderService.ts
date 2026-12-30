import {
  normalizeTemplateStyle,
  type CanonicalVecyTemplateStyle,
} from "../../shared/propertyFichaTemplates";
import { computeContrastRatio, evaluateBrandContrast, pickReadableTextColor } from "../../shared/brandContrast";
import { invokeLLM } from "./llm";
import { isTestEnvironment } from "./geminiKeyManager";

export type WebsiteAiSpecialty =
  | "residencial"
  | "lujo"
  | "arriendos"
  | "comercial"
  | "rural"
  | "inversion";

export type WebsiteAiTone = "cercano" | "ejecutivo" | "lujo" | "moderno";

export type WebsiteAiStylePreference = "auto" | CanonicalVecyTemplateStyle;

export interface WebsiteAiBuilderInput {
  agencyName?: string;
  userName?: string;
  cityOrZones: string;
  specialty: WebsiteAiSpecialty | string;
  stylePreference?: WebsiteAiStylePreference;
  tone?: WebsiteAiTone;
}

export interface WebsiteAiBuilderProposal {
  agencyName: string;
  heroTitle: string;
  slogan: string;
  biography: string;
  templateStyle: CanonicalVecyTemplateStyle;
  primaryColor: string;
  secondaryColor: string;
  suggestedSubdomain: string;
  trustHighlights: string[];
  aiWelcomeMessage: string;
  contrastRatio: number;
  source: "gemini_free" | "deterministic_fallback";
}

interface SpecialtyPreset {
  label: string;
  defaultTemplate: CanonicalVecyTemplateStyle;
  primaryColor: string;
  secondaryColor: string;
  slogan: string;
  heroTitlePrefix: string;
  bioFocus: string;
  highlights: [string, string, string];
  welcomeLead: string;
}

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const SPECIALTY_PRESETS: Record<WebsiteAiSpecialty, SpecialtyPreset> = {
  lujo: {
    label: "Propiedades de lujo y alto perfil",
    defaultTemplate: "vecy-editorial",
    primaryColor: "#d4af37",
    secondaryColor: "#0c0a09",
    slogan: "Colección Exclusiva • Asesoría Patrimonial Privada",
    heroTitlePrefix: "Propiedades exclusivas con respaldo patrimonial en",
    bioFocus: "viviendas premium, penthouses y activos de alto perfil con acompañamiento confidencial de principio a fin",
    highlights: [
      "Asesoría patrimonial confidencial",
      "Fichas PDF con marca propia o neutras",
      "Visitas con identidad verificada",
    ],
    welcomeLead: "cuéntame qué propiedad exclusiva o inversión estás buscando",
  },
  residencial: {
    label: "Vivienda familiar (venta y arriendo)",
    defaultTemplate: "vecy-executive",
    primaryColor: "#d4af37",
    secondaryColor: "#0b0b0e",
    slogan: "Tu Hogar Ideal • Asesoría Clara y Segura",
    heroTitlePrefix: "Encuentra tu próximo hogar con acompañamiento real en",
    bioFocus: "apartamentos y casas familiares, guiando cada paso desde la búsqueda hasta la entrega de llaves",
    highlights: [
      "Acompañamiento real hasta la entrega",
      "Citas seguras en línea",
      "Portafolio propio y red aliada verificada",
    ],
    welcomeLead: "cuéntame qué tipo de apartamento o casa buscas",
  },
  arriendos: {
    label: "Arriendos y administración ágil",
    defaultTemplate: "vecy-minimal",
    primaryColor: "#0f766e",
    secondaryColor: "#0b1220",
    slogan: "Arriendos Ágiles • Citas Verificadas en Línea",
    heroTitlePrefix: "Arrienda rápido y con total tranquilidad en",
    bioFocus: "arrendamientos residenciales y comerciales, con agendamiento ágil, filtros claros y atención cercana",
    highlights: [
      "Respuesta ágil para agendar visitas",
      "Precalificación segura de interesados",
      "Catálogo actualizado en tiempo real",
    ],
    welcomeLead: "dime tu zona y presupuesto mensual para mostrarte opciones",
  },
  comercial: {
    label: "Locales, oficinas y bodegas",
    defaultTemplate: "vecy-executive",
    primaryColor: "#d4af37",
    secondaryColor: "#0b0f19",
    slogan: "Espacios Estratégicos para Crecer tu Negocio",
    heroTitlePrefix: "Conecta tu empresa con el espacio ideal en",
    bioFocus: "locales comerciales, oficinas corporativas y bodegas en corredores estratégicos de alta demanda",
    highlights: [
      "Ubicaciones estratégicas de alto flujo",
      "Fichas técnicas listas para gerencia",
      "Gestión jurídica y de visitas en línea",
    ],
    welcomeLead: "cuéntame cuántos metros y qué zona necesita tu operación",
  },
  rural: {
    label: "Fincas, lotes y casas campestres",
    defaultTemplate: "vecy-editorial",
    primaryColor: "#4ade80",
    secondaryColor: "#0c130e",
    slogan: "Fincas, Lotes y Vida Campestre con Respaldo",
    heroTitlePrefix: "Descubre fincas, lotes y refugios campestres en",
    bioFocus: "fincas, lotes urbanizables o rurales y casas campestres, revisando vocación del suelo y potencial real",
    highlights: [
      "Revisión clara de áreas y vocación",
      "Acompañamiento en campo y trámites",
      "Fichas listas para compartir por WhatsApp",
    ],
    welcomeLead: "cuéntame si buscas finca, lote o casa campestre y en qué sector",
  },
  inversion: {
    label: "Inversión y rentabilidad inmobiliaria",
    defaultTemplate: "vecy-crystal",
    primaryColor: "#38bdf8",
    secondaryColor: "#070b14",
    slogan: "Activos Seleccionados con Criterio de Rentabilidad",
    heroTitlePrefix: "Invierte en finca raíz con datos claros en",
    bioFocus: "oportunidades de inversión inmobiliaria, rentas largas y activos con valorización comprobable",
    highlights: [
      "Criterio financiero y rentabilidad clara",
      "Oportunidades propias y en red aliada",
      "Agendamiento directo con validación",
    ],
    welcomeLead: "cuéntame tu presupuesto y si buscas renta mensual o valorización",
  },
};

function sanitizeBrandCopy(value: string, maxLen: number): string {
  const cleaned = String(value || "")
    .replace(/\s+/g, " ")
    .replace(/\bwompi\b/gi, "pago seguro")
    .replace(/whatsapp\s+empresarial/gi, "atención por WhatsApp")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trim()}…` : cleaned;
}

export function slugifyAgencySubdomain(name: string): string {
  const base = String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 36);
  return base || "mi-marca-inmobiliaria";
}

function resolveSpecialtyPreset(rawSpecialty: string): { key: WebsiteAiSpecialty; preset: SpecialtyPreset } {
  const norm = String(rawSpecialty || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (norm.includes("luj") || norm.includes("premium") || norm.includes("exclusiv")) {
    return { key: "lujo", preset: SPECIALTY_PRESETS.lujo };
  }
  if (norm.includes("arriend") || norm.includes("renta") || norm.includes("alquiler")) {
    return { key: "arriendos", preset: SPECIALTY_PRESETS.arriendos };
  }
  if (norm.includes("comerc") || norm.includes("bodeg") || norm.includes("oficin") || norm.includes("local")) {
    return { key: "comercial", preset: SPECIALTY_PRESETS.comercial };
  }
  if (norm.includes("rural") || norm.includes("finc") || norm.includes("lote") || norm.includes("campestr")) {
    return { key: "rural", preset: SPECIALTY_PRESETS.rural };
  }
  if (norm.includes("invers") || norm.includes("rentab")) {
    return { key: "inversion", preset: SPECIALTY_PRESETS.inversion };
  }
  return { key: "residencial", preset: SPECIALTY_PRESETS.residencial };
}

function computeEffectiveContrast(
  templateStyle: CanonicalVecyTemplateStyle,
  primaryColor: string,
  secondaryColor: string,
): number {
  if (templateStyle === "vecy-minimal") {
    const lightSurfaceContrast = computeContrastRatio(primaryColor, "#fafafa");
    const buttonTextContrast = computeContrastRatio(
      primaryColor,
      pickReadableTextColor(primaryColor),
    );
    return Math.min(lightSurfaceContrast, buttonTextContrast);
  }
  return evaluateBrandContrast(primaryColor, secondaryColor).ratio;
}

export function buildDeterministicWebsiteProposal(
  input: WebsiteAiBuilderInput,
): WebsiteAiBuilderProposal {
  const { preset } = resolveSpecialtyPreset(input.specialty);
  const zones = sanitizeBrandCopy(input.cityOrZones, 90) || "Colombia";
  const shortZone = zones.split(",")[0].trim() || zones;
  const rawName = sanitizeBrandCopy(input.agencyName || input.userName || "", 80);
  const agencyName = rawName || `Inmobiliaria ${shortZone}`;

  let templateStyle: CanonicalVecyTemplateStyle = preset.defaultTemplate;
  if (input.stylePreference && input.stylePreference !== "auto") {
    templateStyle = normalizeTemplateStyle(input.stylePreference);
  } else if (input.tone === "lujo") {
    templateStyle = "vecy-editorial";
  } else if (input.tone === "moderno") {
    templateStyle = "vecy-crystal";
  } else if (input.tone === "cercano" && preset.defaultTemplate === "vecy-executive") {
    templateStyle = "vecy-minimal";
  }

  let primaryColor = preset.primaryColor;
  const secondaryColor = preset.secondaryColor;
  // Garantizar contraste >= 4.5 también cuando el usuario fuerza la plantilla clara VECY Minimal
  if (templateStyle === "vecy-minimal" && computeContrastRatio(primaryColor, "#fafafa") < 4.5) {
    primaryColor = "#92400e";
  }

  const toneSuffix =
    input.tone === "cercano"
      ? "Atendemos con cercanía, transparencia y respuestas rápidas."
      : input.tone === "lujo"
        ? "Curaduría selectiva y total reserva en cada negociación."
        : input.tone === "moderno"
          ? "Tecnología ágil, fichas digitales claras y visitas coordinadas en línea."
          : "Respaldo profesional, datos verificados y acompañamiento en cada etapa.";

  const heroTitle = sanitizeBrandCopy(`${preset.heroTitlePrefix} ${shortZone}`, 110);
  const slogan = sanitizeBrandCopy(preset.slogan, 100);
  const biography = sanitizeBrandCopy(
    `En ${agencyName} nos especializamos en ${preset.bioFocus} en ${zones}. ${toneSuffix}`,
    420,
  );
  const aiWelcomeMessage = sanitizeBrandCopy(
    `¡Hola! Soy el asistente de ${agencyName}. Conozco nuestro portafolio en ${zones}; ${preset.welcomeLead}.`,
    260,
  );

  return {
    agencyName,
    heroTitle,
    slogan,
    biography,
    templateStyle,
    primaryColor,
    secondaryColor,
    suggestedSubdomain: slugifyAgencySubdomain(agencyName),
    trustHighlights: preset.highlights.map((h) => sanitizeBrandCopy(h, 55)),
    aiWelcomeMessage,
    contrastRatio: computeEffectiveContrast(templateStyle, primaryColor, secondaryColor),
    source: "deterministic_fallback",
  };
}

export function normalizeAndGuardWebsiteProposal(
  raw: Partial<WebsiteAiBuilderProposal> | null | undefined,
  input: WebsiteAiBuilderInput,
  source: "gemini_free" | "deterministic_fallback",
): WebsiteAiBuilderProposal {
  const base = buildDeterministicWebsiteProposal(input);
  if (!raw || typeof raw !== "object") {
    return { ...base, source: "deterministic_fallback" };
  }

  const agencyName = sanitizeBrandCopy(raw.agencyName || base.agencyName, 80) || base.agencyName;
  const heroTitle = sanitizeBrandCopy(raw.heroTitle || base.heroTitle, 120) || base.heroTitle;
  const slogan = sanitizeBrandCopy(raw.slogan || base.slogan, 110) || base.slogan;
  const biography = sanitizeBrandCopy(raw.biography || base.biography, 480) || base.biography;
  const aiWelcomeMessage =
    sanitizeBrandCopy(raw.aiWelcomeMessage || base.aiWelcomeMessage, 280) || base.aiWelcomeMessage;

  const templateStyle =
    input.stylePreference && input.stylePreference !== "auto"
      ? normalizeTemplateStyle(input.stylePreference)
      : normalizeTemplateStyle(raw.templateStyle || base.templateStyle);

  const candidatePrimary =
    typeof raw.primaryColor === "string" && HEX_COLOR_REGEX.test(raw.primaryColor.trim())
      ? raw.primaryColor.trim().toLowerCase()
      : base.primaryColor;
  const candidateSecondary =
    typeof raw.secondaryColor === "string" && HEX_COLOR_REGEX.test(raw.secondaryColor.trim())
      ? raw.secondaryColor.trim().toLowerCase()
      : base.secondaryColor;

  const candidateContrast = computeEffectiveContrast(templateStyle, candidatePrimary, candidateSecondary);
  const useCandidatePalette = candidateContrast >= 4.5;
  const primaryColor = useCandidatePalette ? candidatePrimary : base.primaryColor;
  const secondaryColor = useCandidatePalette ? candidateSecondary : base.secondaryColor;
  const contrastRatio = computeEffectiveContrast(templateStyle, primaryColor, secondaryColor);

  const cleanedHighlights = Array.isArray(raw.trustHighlights)
    ? raw.trustHighlights
        .map((item) => sanitizeBrandCopy(String(item || ""), 65))
        .filter((item) => item.length >= 6)
        .slice(0, 3)
    : [];
  const trustHighlights =
    cleanedHighlights.length === 3 ? cleanedHighlights : base.trustHighlights;

  return {
    agencyName,
    heroTitle,
    slogan,
    biography,
    templateStyle,
    primaryColor,
    secondaryColor,
    suggestedSubdomain: slugifyAgencySubdomain(raw.suggestedSubdomain || agencyName),
    trustHighlights,
    aiWelcomeMessage,
    contrastRatio,
    source,
  };
}

function extractJsonObject(text: string): Record<string, any> | null {
  const cleaned = String(text || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function generateAgentWebsiteProposal(
  input: WebsiteAiBuilderInput,
  options?: { userId?: string },
): Promise<WebsiteAiBuilderProposal> {
  if (isTestEnvironment()) {
    return buildDeterministicWebsiteProposal(input);
  }

  const base = buildDeterministicWebsiteProposal(input);
  try {
    const response = await invokeLLM({
      highReasoning: false,
      allowPaidFailover: false,
      temperature: 0.55,
      userId: options?.userId,
      responseFormat: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Eres JanIA, directora de marca inmobiliaria en Colombia. Responde ÚNICAMENTE con un objeto JSON válido en español colombiano claro, cálido, confiable y sin exageraciones. Prohibido mencionar 'Wompi', 'WhatsApp empresarial' o prometer cosas falsas. Asegúrate de elegir colores hexadecimales con alto contraste legible (>= 4.5:1).",
        },
        {
          role: "user",
          content: JSON.stringify({
            tarea: "Arma la propuesta inicial del sitio web inmobiliario de este agente o inmobiliaria sobre una de las 4 plantillas de VECY.",
            datos: {
              nombreMarcaActual: input.agencyName || input.userName || "",
              ciudadOZonas: input.cityOrZones,
              especialidad: input.specialty,
              tono: input.tone || "ejecutivo",
              plantillaPreferida: input.stylePreference || "auto",
            },
            plantillasDisponibles: [
              "vecy-executive (oscura de lujo con acentos metálicos)",
              "vecy-editorial (estilo galería sofisticada)",
              "vecy-minimal (fondo claro #fafafa, luminosa y limpia)",
              "vecy-crystal (moderna translúcida oscura)",
            ],
            formatoSalida: {
              agencyName: "string corto",
              heroTitle: "titular principal potente de 6 a 12 palabras (máx 100 caracteres)",
              slogan: "subtítulo corto elegante (máx 80 caracteres)",
              biography: "2 frases naturales mencionando ciudad/zonas y especialidad (máx 360 caracteres)",
              templateStyle: "una de las 4 plantillas exactas",
              primaryColor: "#RRGGBB con alto contraste",
              secondaryColor: "#RRGGBB oscuro elegante",
              trustHighlights: ["3 frases cortas reales de máx 45 caracteres cada una"],
              aiWelcomeMessage: "saludo breve del asistente IA del sitio (máx 200 caracteres)",
            },
          }),
        },
      ],
    });

    const content = response?.choices?.[0]?.message?.content || "";
    const parsed = extractJsonObject(content);
    if (!parsed) {
      return base;
    }
    return normalizeAndGuardWebsiteProposal(parsed, input, "gemini_free");
  } catch (err: any) {
    console.warn("[WebsiteAiBuilder] Fallback determinístico $0 COP:", err?.message || err);
    return base;
  }
}
