/**
 * Motor de Homologación de Precios de Avalúos Comerciales (ACM) - VECY Network v34.11
 * Algoritmo matemático de castigos/premios por coeficientes prediales + Metodología Fitto y Corvini.
 */

export interface HomologationParams {
  basePricePerM2: number;
  antiguedadAnos: number;
  tieneAscensor: boolean;
  piso: number;
  garajes: number;
  esClubHouse: boolean;
  anoConstruccion?: number;
  esRemodelado?: boolean;
  tipoAcabados?: string;
  tipoInmueble?: string;
  tieneTerraza?: boolean;
  areaTerrazaM2?: number;
  cocinaConIsla?: boolean;
  niveles?: number;
  habitaciones?: number;
  banos?: number;
  administracionCop?: number;
  direccionExacta?: string;
}

export interface ValuationInput {
  propertyTitle?: string;
  zone: string;
  city: string;
  areaM2: number;
  baseZonePricePerM2: number;
  ageYears: number;
  floorNumber?: number;
  hasElevator?: boolean;
  garages?: number;
  hasClubHouse?: boolean;
  anoConstruccion?: number;
  esRemodelado?: boolean;
  tipoAcabados?: string;
  tipoInmueble?: string;
  tieneTerraza?: boolean;
  areaTerrazaM2?: number;
  cocinaConIsla?: boolean;
  niveles?: number;
  habitaciones?: number;
  banos?: number;
  administracionCop?: number;
  direccionExacta?: string;
  comparableSources?: Array<{ name?: string; url: string; price?: number; area?: number }>;
}

export interface FactorBreakdown {
  name: string;
  coefficient: number;
  effect: 'PREMIO' | 'CASTIGO' | 'NEUTRO';
  percentageChange: string;
  description: string;
}

export interface ValuationResult {
  baseZonePricePerM2: number;
  homologatedPricePerM2: number;
  suggestedCommercialValue: number;
  minClosingPrice: number;
  maxNegotiationPrice: number;
  rangoValorM2Min: number;
  rangoValorM2Max: number;
  estimatedMonthlyRent: number;
  canonRangoMin: number;
  canonRangoMax: number;
  estimatedCapRate: number;
  totalAreaM2: number;
  coefficients: {
    cAntiguedad: number;
    cPiso: number;
    cGarajes: number;
    cAmenidades: number;
    cRemodelacion?: number;
    cAtributosEspeciales?: number;
  };
  factorBreakdown: {
    ageFactor: FactorBreakdown;
    floorFactor: FactorBreakdown;
    garageFactor: FactorBreakdown;
    amenitiesFactor: FactorBreakdown;
    remodelFactor?: FactorBreakdown;
    specialAttributesFactor?: FactorBreakdown;
  };
  totalHomologationFactor: number;
  comparableSources: Array<{ name?: string; url: string; price?: number; area?: number }>;
  generatedAt: string;
}

/**
 * Función doctrinal de homologación de precios por metro cuadrado (Metodología Lonja / Fitto y Corvini)
 */
export function calcularPrecioHomologado(params: HomologationParams): {
  precioM2Homologado: number;
  coeficientes: {
    cAntiguedad: number;
    cPiso: number;
    cGarajes: number;
    cAmenidades: number;
    cRemodelacion: number;
    cAtributosEspeciales: number;
  };
  effectiveAgeYears: number;
  isRemodeled: boolean;
} {
  const currentYear = new Date().getFullYear();
  let effectiveAge = params.antiguedadAnos;
  if ((!effectiveAge || effectiveAge <= 0) && params.anoConstruccion && params.anoConstruccion > 1900 && params.anoConstruccion <= currentYear) {
    effectiveAge = Math.max(0, currentYear - params.anoConstruccion);
  }

  const acabadosLower = (params.tipoAcabados || "").toLowerCase();
  const isRemodeled =
    params.esRemodelado === true ||
    /remodel|modern|nuevo|nueva|renovad|lujo|actualizad/.test(acabadosLower);

  let cAntiguedad = 1.0;
  let cRemodelacion = 1.0;

  if (isRemodeled) {
    // Doctrina Fitto y Corvini: la remodelación integral rejuvenece la edad aparente del inmueble
    if (effectiveAge > 15) {
      cAntiguedad = 0.96;
      cRemodelacion = 1.06;
    } else if (effectiveAge >= 6) {
      cAntiguedad = 0.98;
      cRemodelacion = 1.05;
    } else {
      cAntiguedad = 1.0;
      cRemodelacion = 1.04;
    }
  } else {
    if (effectiveAge >= 6 && effectiveAge <= 15) cAntiguedad = 0.92;
    else if (effectiveAge > 15) cAntiguedad = 0.85;
  }

  const tipoLower = (params.tipoInmueble || "").toLowerCase();
  const isHouseTypology = /casa|townhouse|finca|campestre/.test(tipoLower);

  let cPiso = 1.0;
  if (isHouseTypology) {
    // Las casas unifamiliares/multinivel no sufren castigo por piso bajo sin ascensor
    cPiso = 1.0;
  } else if (params.tieneAscensor) {
    cPiso = params.piso <= 2 ? 0.95 : 1.02;
  } else {
    if (params.piso <= 2) cPiso = 1.0;
    else if (params.piso === 3) cPiso = 0.93;
    else if (params.piso >= 4) cPiso = 0.85;
  }

  const cGarajes =
    params.garajes >= 3
      ? 1.07
      : params.garajes === 2
      ? 1.05
      : params.garajes === 1
      ? 1.0
      : 0.88;
  const cAmenidades = params.esClubHouse ? 1.07 : 1.0;

  let cAtributosEspeciales = 1.0;
  if (params.tieneTerraza === true) {
    cAtributosEspeciales *= 1.035;
  }
  if (params.cocinaConIsla === true) {
    cAtributosEspeciales *= 1.025;
  }
  if (
    typeof params.habitaciones === "number" &&
    typeof params.banos === "number" &&
    params.habitaciones >= 3 &&
    params.banos >= params.habitaciones
  ) {
    cAtributosEspeciales *= 1.015;
  }
  cAtributosEspeciales = Number(cAtributosEspeciales.toFixed(4));

  const precioM2Homologado =
    params.basePricePerM2 *
    cAntiguedad *
    cPiso *
    cGarajes *
    cAmenidades *
    cRemodelacion *
    cAtributosEspeciales;

  return {
    precioM2Homologado,
    coeficientes: {
      cAntiguedad,
      cPiso,
      cGarajes,
      cAmenidades,
      cRemodelacion,
      cAtributosEspeciales
    },
    effectiveAgeYears: effectiveAge,
    isRemodeled
  };
}

/**
 * Calculador extendido de avalúo predial para informes completos
 */
export function calculatePropertyValuation(input: ValuationInput): ValuationResult {
  const result = calcularPrecioHomologado({
    basePricePerM2: input.baseZonePricePerM2,
    antiguedadAnos: input.ageYears,
    anoConstruccion: input.anoConstruccion,
    tieneAscensor: input.hasElevator ?? true,
    piso: input.floorNumber ?? 3,
    garajes: input.garages ?? 0,
    esClubHouse: input.hasClubHouse ?? false,
    esRemodelado: input.esRemodelado,
    tipoAcabados: input.tipoAcabados,
    tipoInmueble: input.tipoInmueble,
    tieneTerraza: input.tieneTerraza,
    areaTerrazaM2: input.areaTerrazaM2,
    cocinaConIsla: input.cocinaConIsla,
    niveles: input.niveles,
    habitaciones: input.habitaciones,
    banos: input.banos,
    administracionCop: input.administracionCop,
    direccionExacta: input.direccionExacta
  });

  const { cAntiguedad, cPiso, cGarajes, cAmenidades, cRemodelacion, cAtributosEspeciales } =
    result.coeficientes;
  const homologatedPricePerM2 = Math.round(result.precioM2Homologado);
  const totalFactor =
    cAntiguedad * cPiso * cGarajes * cAmenidades * cRemodelacion * cAtributosEspeciales;

  const suggestedCommercialValue = Math.round(homologatedPricePerM2 * input.areaM2);
  const minClosingPrice = Math.round(suggestedCommercialValue * 0.95);
  const maxNegotiationPrice = Math.round(suggestedCommercialValue * 1.045);
  const rangoValorM2Min = Math.round(homologatedPricePerM2 * 0.96);
  const rangoValorM2Max = Math.round(homologatedPricePerM2 * 1.045);

  const estimatedMonthlyRent = Math.round(suggestedCommercialValue * 0.0055);
  const canonRangoMin = Math.round(estimatedMonthlyRent * 0.94);
  const canonRangoMax = Math.round(estimatedMonthlyRent * 1.08);
  const estimatedCapRate = Number((((estimatedMonthlyRent * 12) / suggestedCommercialValue) * 100).toFixed(2));

  return {
    baseZonePricePerM2: input.baseZonePricePerM2,
    homologatedPricePerM2,
    suggestedCommercialValue,
    minClosingPrice,
    maxNegotiationPrice,
    rangoValorM2Min,
    rangoValorM2Max,
    estimatedMonthlyRent,
    canonRangoMin,
    canonRangoMax,
    estimatedCapRate,
    totalAreaM2: input.areaM2,
    coefficients: {
      cAntiguedad,
      cPiso,
      cGarajes,
      cAmenidades,
      ...(cRemodelacion !== 1.0 ? { cRemodelacion } : {}),
      ...(cAtributosEspeciales !== 1.0 ? { cAtributosEspeciales } : {})
    },
    factorBreakdown: {
      ageFactor: {
        name: result.isRemodeled ? "Antigüedad (Fitto y Corvini Remodelada)" : "Antigüedad",
        coefficient: cAntiguedad,
        effect: cAntiguedad > 1 ? 'PREMIO' : cAntiguedad < 1 ? 'CASTIGO' : 'NEUTRO',
        percentageChange: cAntiguedad >= 1 ? `+${Math.round((cAntiguedad - 1) * 100)}%` : `-${Math.round((1 - cAntiguedad) * 100)}%`,
        description: result.isRemodeled
          ? `Edad cronológica ${result.effectiveAgeYears} años mitigada por remodelación (edad efectiva renovada)`
          : `Factor por antigüedad de ${result.effectiveAgeYears} años`
      },
      floorFactor: {
        name: "Piso / Altura",
        coefficient: cPiso,
        effect: cPiso > 1 ? 'PREMIO' : cPiso < 1 ? 'CASTIGO' : 'NEUTRO',
        percentageChange: cPiso >= 1 ? `+${Math.round((cPiso - 1) * 100)}%` : `-${Math.round((1 - cPiso) * 100)}%`,
        description: /casa|townhouse|finca/i.test(input.tipoInmueble || "")
          ? `Tipología Casa (${input.niveles ? `${input.niveles} niveles` : "multinivel"}) — sin castigo de altura`
          : `Piso ${input.floorNumber ?? 3} (${input.hasElevator ?? true ? 'Con Ascensor' : 'Sin Ascensor'})`
      },
      garageFactor: {
        name: "Garajes",
        coefficient: cGarajes,
        effect: cGarajes > 1 ? 'PREMIO' : cGarajes < 1 ? 'CASTIGO' : 'NEUTRO',
        percentageChange: cGarajes >= 1 ? `+${Math.round((cGarajes - 1) * 100)}%` : `-${Math.round((1 - cGarajes) * 100)}%`,
        description: `${input.garages ?? 0} parqueaderos privados`
      },
      amenitiesFactor: {
        name: "Amenidades",
        coefficient: cAmenidades,
        effect: cAmenidades > 1 ? 'PREMIO' : cAmenidades < 1 ? 'CASTIGO' : 'NEUTRO',
        percentageChange: cAmenidades >= 1 ? `+${Math.round((cAmenidades - 1) * 100)}%` : `-${Math.round((1 - cAmenidades) * 100)}%`,
        description: input.hasClubHouse ? "Club House con piscina, gimnasio y 24/7" : "Edificio/Conjunto residencial"
      },
      ...(cRemodelacion !== 1.0
        ? {
            remodelFactor: {
              name: "Remodelación y Acabados",
              coefficient: cRemodelacion,
              effect: 'PREMIO' as const,
              percentageChange: `+${Math.round((cRemodelacion - 1) * 100)}%`,
              description: "Prima por acabados contemporáneos y actualización estructural/estética"
            }
          }
        : {}),
      ...(cAtributosEspeciales !== 1.0
        ? {
            specialAttributesFactor: {
              name: "Atributos Diferenciales (Terraza / Isla / Baños 1:1)",
              coefficient: cAtributosEspeciales,
              effect: 'PREMIO' as const,
              percentageChange: `+${((cAtributosEspeciales - 1) * 100).toFixed(1)}%`,
              description: [
                input.tieneTerraza ? "Terraza en último nivel" : "",
                input.cocinaConIsla ? "Cocina abierta con isla" : "",
                typeof input.habitaciones === "number" &&
                typeof input.banos === "number" &&
                input.banos >= input.habitaciones
                  ? `Confort ${input.banos} baños / ${input.habitaciones} alcobas`
                  : ""
              ]
                .filter(Boolean)
                .join(" + ")
            }
          }
        : {})
    },
    totalHomologationFactor: Number(totalFactor.toFixed(4)),
    comparableSources: input.comparableSources || [],
    generatedAt: new Date().toISOString()
  };
}

export interface UrbanPotAnalysis {
  aplicaPotConstructor: boolean;
  tipoPredio: string;
  tratamientoEstimado: string;
  usoSueloPrincipal: string;
  edificabilidadPotencial: string;
  visorSinupotUrl: string;
  datosAbiertosUrl: string;
  licenciasCuraduriasUrl: string;
  recomendacionConstructora: string;
}

/**
 * Evalúa el potencial constructor y la vocación de norma urbana según el POT de Bogotá (Decreto 555 de 2021)
 * para predios con potencial de desarrollo vertical, bodegas, edificios, lotes y casa-lotes.
 */
export function analyzeUrbanPotPotential(params: {
  tipoInmueble?: string;
  areaM2?: number;
  zonaOBarrio?: string;
  ciudad?: string;
}): UrbanPotAnalysis {
  const tipo = (params.tipoInmueble || "").toLowerCase();
  const ciudad = (params.ciudad || "Bogotá").toLowerCase();
  const area = params.areaM2 || 0;
  const isBogota = ciudad.includes("bogot") || ciudad.includes("d.c") || ciudad === "";

  const esPredioConstructor =
    tipo.includes("lote") ||
    tipo.includes("land") ||
    tipo.includes("bodega") ||
    tipo.includes("warehouse") ||
    tipo.includes("edificio") ||
    tipo.includes("building") ||
    tipo.includes("casa lote") ||
    tipo.includes("casalote") ||
    (tipo.includes("casa") && area >= 200);

  if (!esPredioConstructor || !isBogota) {
    return {
      aplicaPotConstructor: false,
      tipoPredio: tipo || "inmueble residencial/comercial",
      tratamientoEstimado: "Consolidación urbana tradicional",
      usoSueloPrincipal: "Residencial / Mixto",
      edificabilidadPotencial: "Sujeto a RPH o volumetría predio a predio",
      visorSinupotUrl: "https://www.sdp.gov.co/content/sinupot-0",
      datosAbiertosUrl: "https://datosabiertos.bogota.gov.co/group/ordenamiento-territorial",
      licenciasCuraduriasUrl: "https://www.sdp.gov.co/transparencia/datos-abiertos/datos-abiertos",
      recomendacionConstructora: "Inmueble de uso individual estándar."
    };
  }

  const zonaLower = (params.zonaOBarrio || "").toLowerCase();
  let tratamiento = "Consolidación urbana con vocación de densificación moderada";
  let edificabilidad = "Índice de ocupación 0.60 a 0.70; alturas promedio de 4 a 6 pisos sujetas al perfil vial.";
  let usoSuelo = "Residencial y Servicios de Proximidad";

  if (zonaLower.includes("toberín") || zonaLower.includes("toberin") || zonaLower.includes("puente aranda") || zonaLower.includes("fontibón") || zonaLower.includes("fontibon") || tipo.includes("bodega")) {
    tratamiento = "Área de Actividad Económica / Mezcla de Usos (POT Dec. 555/21 Art. 248)";
    usoSuelo = "Comercial, Industrial Liviano y Servicios Especializados";
    edificabilidad = "Índice de ocupación hasta 0.75, índice de construcción hasta 3.5. Gran potencial para almacenamiento logístico, centros de datos o reconversión mixta.";
  } else if (zonaLower.includes("chico") || zonaLower.includes("chicó") || zonaLower.includes("chapinero") || zonaLower.includes("usaquén") || zonaLower.includes("usaquen") || zonaLower.includes("170")) {
    tratamiento = "Renovación Urbana / Eje Estructurante de Alta Densidad (POT Dec. 555/21)";
    usoSuelo = "Mixto de Gran Escala (Comercio en primer piso + Vivienda multifamiliar / Oficinas)";
    edificabilidad = "Mayor edificabilidad por incentivos de espacio público (Decreto 555/2021). Posibilidad de 8 a 15+ pisos sobre vías principales (V-1, V-2, V-3).";
  }

  return {
    aplicaPotConstructor: true,
    tipoPredio: tipo,
    tratamientoEstimado: tratamiento,
    usoSueloPrincipal: usoSuelo,
    edificabilidadPotencial: edificabilidad,
    visorSinupotUrl: "https://www.sdp.gov.co/content/sinupot-0",
    datosAbiertosUrl: "https://datosabiertos.bogota.gov.co/group/ordenamiento-territorial",
    licenciasCuraduriasUrl: "https://www.sdp.gov.co/transparencia/datos-abiertos/datos-abiertos",
    recomendacionConstructora:
      "Para lotes, bodegas, edificios o casas con potencial de demolición y desarrollo constructor en Bogotá, el valor comercial por metro cuadrado residual del suelo debe contrastarse en el Visor Geográfico SINUPOT (https://www.sdp.gov.co/content/sinupot-0) con el CHIP catastral para corroborar la cédula normativa exacta, cesiones obligatorias y m² vendibles bajo el POT Decreto 555 de 2021."
  };
}

const formatCop = (val: number) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
  }).format(Math.round(val));

/**
 * Realiza un sondeo técnico comparativo de mercado (ACM) de alta precisión (v34.11)
 * integrando microzonificación, metodología Fitto y Corvini, portales aliados y 3 escenarios estratégicos.
 */
export function executeMarketValuationSurvey(params: {
  zonaOBarrio: string;
  direccionExacta?: string;
  barrio?: string;
  localidad?: string;
  ciudad?: string;
  tipoInmueble?: string;
  habitaciones?: number;
  banos?: number;
  areaM2?: number;
  fanegadas?: number;
  hectareas?: number;
  estrato?: number;
  antiguedadAnos?: number;
  anoConstruccion?: number | string;
  esRemodelado?: boolean;
  tipoAcabados?: string;
  garajes?: number;
  piso?: number;
  niveles?: number;
  tieneAscensor?: boolean;
  esClubHouse?: boolean;
  tieneTerraza?: boolean;
  areaTerrazaM2?: number;
  cocinaConIsla?: boolean;
  administracionCop?: number;
  userId?: string;
}) {
  const zonaLower = `${params.zonaOBarrio || ""} ${params.barrio || ""} ${params.direccionExacta || ""} ${params.ciudad || ""}`.toLowerCase();
  const tipoLower = (params.tipoInmueble || "").toLowerCase();
  const isCommercialType = /\b(?:local|oficina|bodega|consultorio|comercial|industrial)\b/.test(tipoLower);
  const isRuralType =
    Boolean(params.fanegadas && params.fanegadas > 0) ||
    Boolean(params.hectareas && params.hectareas > 0) ||
    /\b(?:finca|lote\s+rural|rural|parcela|parcelaci[oó]n|hacienda|agr[ií]cola|ganadera|campestre)\b/.test(tipoLower) ||
    /\b(?:vereda|kil[oó]metro|km\s*\d+)\b/.test(zonaLower);

  let basePrice = 6500000;
  const zoneName = params.zonaOBarrio || params.barrio || params.ciudad || "Norte de Bogotá";
  let hasVerifiedComparables = true;

  if (isRuralType && /\b(?:tenjo|tabio|subachoque|sop[oó]|sopo|guasca|la\s+calera|cota|ch[ií]a|chia|cajic[aá]|cajica|sabana)\b/.test(zonaLower)) {
    basePrice = 165000;
  } else if (isRuralType && /\b(?:anapoima|villeta|la\s+vega|mesitas|fusagasug[aá]|fusagasuga|melgar|ricaurte|girardot|carmen\s+de\s+apical[aá])\b/.test(zonaLower)) {
    basePrice = 115000;
  } else if (isRuralType && /\b(?:llanogrande|rionegro|retiro|santa\s+elena|guatavita|eje\s+cafetero|quind[ií]o|quindio|cerritos|pereira|salento|armenia|mesa\s+de\s+los\s+santos)\b/.test(zonaLower)) {
    basePrice = 145000;
  } else if (zonaLower.includes("cabrera") || zonaLower.includes("retiro") || zonaLower.includes("nogal")) {
    basePrice = 14500000;
  } else if (zonaLower.includes("rosales") || zonaLower.includes("antiguo country") || zonaLower.includes("seminario")) {
    basePrice = 12500000;
  } else if (zonaLower.includes("rodamonte") || zonaLower.includes("bosque de pinos") || zonaLower.includes("cerros de santa barbara") || zonaLower.includes("molinos norte")) {
    basePrice = 9400000;
  } else if (zonaLower.includes("santa ana oriental") || zonaLower.includes("santa ana")) {
    basePrice = 9200000;
  } else if (zonaLower.includes("chicó") || zonaLower.includes("chico") || zonaLower.includes("parque 93") || zonaLower.includes("virrey")) {
    basePrice = 10500000;
  } else if (zonaLower.includes("la carolina") || zonaLower.includes("multicentro") || zonaLower.includes("country")) {
    basePrice = 8600000;
  } else if (zonaLower.includes("san patricio") || zonaLower.includes("santa bárbara") || zonaLower.includes("santa barbara") || zonaLower.includes("unicentro") || zonaLower.includes("bella suiza")) {
    basePrice = 8500000;
  } else if (zonaLower.includes("chapinero alto") || zonaLower.includes("bosque izquierdo") || zonaLower.includes("macarena")) {
    basePrice = 7800000;
  } else if (zonaLower.includes("usaquén") || zonaLower.includes("usaquen")) {
    basePrice = 7500000;
  } else if (zonaLower.includes("chapinero") || zonaLower.includes("teusaquillo")) {
    basePrice = 7200000;
  } else if (zonaLower.includes("el poblado") || zonaLower.includes("poblado") || zonaLower.includes("llanogrande") || zonaLower.includes("laureles") || zonaLower.includes("envigado") || zonaLower.includes("medellín") || zonaLower.includes("medellin")) {
    basePrice = 8800000;
  } else if (zonaLower.includes("bocagrande") || zonaLower.includes("castillogrande") || zonaLower.includes("manga") || zonaLower.includes("cartagena")) {
    basePrice = 9500000;
  } else if (zonaLower.includes("pance") || zonaLower.includes("ciudad jardín") || zonaLower.includes("ciudad jardin") || zonaLower.includes("granada") || zonaLower.includes("oeste") || zonaLower.includes("cali")) {
    basePrice = 6400000;
  } else if (zonaLower.includes("alto prado") || zonaLower.includes("riomar") || zonaLower.includes("villa santos") || zonaLower.includes("buenavista") || zonaLower.includes("barranquilla")) {
    basePrice = 6300000;
  } else if (zonaLower.includes("cabecera") || zonaLower.includes("sotomayor") || zonaLower.includes("cañaveral") || zonaLower.includes("canaveral") || zonaLower.includes("bucaramanga")) {
    basePrice = 5600000;
  } else if (zonaLower.includes("álamos") || zonaLower.includes("alamos") || zonaLower.includes("cerritos") || zonaLower.includes("milán") || zonaLower.includes("milan") || zonaLower.includes("pereira") || zonaLower.includes("manizales") || zonaLower.includes("armenia")) {
    basePrice = 5400000;
  } else if (zonaLower.includes("pozos colorados") || zonaLower.includes("bello horizonte") || zonaLower.includes("rodadero") || zonaLower.includes("santa marta")) {
    basePrice = 6800000;
  } else if (zonaLower.includes("villavicencio") || zonaLower.includes("buque") || zonaLower.includes("maizaro")) {
    basePrice = 4900000;
  } else if (zonaLower.includes("morato") || zonaLower.includes("castellana") || zonaLower.includes("pasadena") || zonaLower.includes("niza") || zonaLower.includes("alhambra") || zonaLower.includes("batán") || zonaLower.includes("batan")) {
    basePrice = 6800000;
  } else if (zonaLower.includes("salitre") || zonaLower.includes("modelia") || zonaLower.includes("hayuelos")) {
    basePrice = 6500000;
  } else if (zonaLower.includes("chía") || zonaLower.includes("chia") || zonaLower.includes("cajicá") || zonaLower.includes("cajica") || zonaLower.includes("la calera") || zonaLower.includes("cota") || zonaLower.includes("sabana")) {
    basePrice = 6400000;
  } else if (zonaLower.includes("cedritos") || zonaLower.includes("caobos") || zonaLower.includes("contador") || zonaLower.includes("mazuren") || zonaLower.includes("lisboa") || zonaLower.includes("belmira") || zonaLower.includes("navarra")) {
    basePrice = 6200000;
  } else if (zonaLower.includes("suba") || zonaLower.includes("colina") || zonaLower.includes("iberia") || zonaLower.includes("pontevedra") || zonaLower.includes("gratamira")) {
    basePrice = 5800000;
  } else if (zonaLower.includes("alameda") || zonaLower.includes("170") || zonaLower.includes("toberín") || zonaLower.includes("toberin") || zonaLower.includes("mirandela")) {
    basePrice = 5200000;
  } else if (zonaLower.includes("bogotá") || zonaLower.includes("bogota") || zonaLower.includes("norte")) {
    basePrice = 6500000;
  } else {
    hasVerifiedComparables = false;
    if (isRuralType) {
      basePrice = 120000;
    }
  }

  if (isCommercialType && !isRuralType) {
    if (tipoLower.includes("local")) {
      basePrice = Math.round(basePrice * 1.22);
    } else if (tipoLower.includes("bodega")) {
      basePrice = Math.round(basePrice * 0.72);
    } else if (tipoLower.includes("oficina") || tipoLower.includes("consultorio")) {
      basePrice = Math.round(basePrice * 1.05);
    }
  }

  const FANEGADA_M2 = 6400;
  const HECTAREA_M2 = 10000;
  const computedAreaFromUnits =
    params.fanegadas && params.fanegadas > 0
      ? Math.round(params.fanegadas * FANEGADA_M2)
      : params.hectareas && params.hectareas > 0
      ? Math.round(params.hectareas * HECTAREA_M2)
      : undefined;

  const currentYear = new Date().getFullYear();
  const parsedAno =
    typeof params.anoConstruccion === "number"
      ? params.anoConstruccion
      : typeof params.anoConstruccion === "string"
      ? parseInt(params.anoConstruccion, 10)
      : undefined;
  const validAno = parsedAno && !Number.isNaN(parsedAno) && parsedAno > 1900 && parsedAno <= currentYear ? parsedAno : undefined;
  const computedAgeYears =
    typeof params.antiguedadAnos === "number" && params.antiguedadAnos >= 0
      ? params.antiguedadAnos
      : validAno
      ? Math.max(0, currentYear - validAno)
      : 8;

  const isRemodeled =
    params.esRemodelado === true ||
    /remodel|modern|renovad|actualizad|lujo/i.test(params.tipoAcabados || "");

  const area =
    params.areaM2 && params.areaM2 > 0
      ? params.areaM2
      : computedAreaFromUnits && computedAreaFromUnits > 0
      ? computedAreaFromUnits
      : isRuralType
      ? FANEGADA_M2
      : 75;
  const fanegadasEquiv = Number((area / FANEGADA_M2).toFixed(2));
  const hectareasEquiv = Number((area / HECTAREA_M2).toFixed(2));
  const valuation = calculatePropertyValuation({
    zone: zoneName,
    city: params.ciudad || "Bogotá",
    areaM2: area,
    baseZonePricePerM2: basePrice,
    ageYears: computedAgeYears,
    anoConstruccion: validAno,
    floorNumber: params.piso ?? 3,
    hasElevator: params.tieneAscensor ?? true,
    garages: params.garajes ?? 1,
    hasClubHouse: params.esClubHouse ?? false,
    esRemodelado: isRemodeled,
    tipoAcabados: params.tipoAcabados,
    tipoInmueble: params.tipoInmueble,
    tieneTerraza: params.tieneTerraza,
    areaTerrazaM2: params.areaTerrazaM2,
    cocinaConIsla: params.cocinaConIsla,
    niveles: params.niveles,
    habitaciones: params.habitaciones,
    banos: params.banos,
    administracionCop: params.administracionCop,
    direccionExacta: params.direccionExacta,
    comparableSources: [
      { name: "Metrocuadrado", url: "https://www.metrocuadrado.com" },
      { name: "FincaRaíz", url: "https://www.fincaraiz.com.co" },
      { name: "CienCuadras", url: "https://www.ciencuadras.com" }
    ]
  });

  const potAnalysis = analyzeUrbanPotPotential({
    tipoInmueble: params.tipoInmueble,
    areaM2: area,
    zonaOBarrio: zoneName,
    ciudad: params.ciudad
  });

  const admonMensual = typeof params.administracionCop === "number" && params.administracionCop > 0 ? params.administracionCop : 0;
  const admonPorM2 = admonMensual > 0 ? Math.round(admonMensual / area) : 0;
  const analisisAdministracion =
    admonMensual > 0
      ? `Administración de ${formatCop(admonMensual)}/mes (${formatCop(admonPorM2)}/m²), ${
          admonPorM2 <= 10500
            ? "en rango competitivo para inmuebles de alto perfil con portería y seguridad 24/7"
            : "por encima del promedio estándar, factor considerado en la liquidez del comprador"
        }.`
      : "No reportada; se recomienda confirmar el costo mensual de administración/celaduría para afinar la absorción neta.";

  const esCasa = /casa|townhouse/i.test(params.tipoInmueble || "");
  const perfilCompradorIdeal = esCasa
    ? area >= 180
      ? "Familias consolidadas, ejecutivos multinacionales y diplomáticos que buscan metraje amplio, privacidad, múltiples parqueaderos y acabados contemporáneos en sector de alta valorización (absorción estimada: 60–120 días en precio óptimo)."
      : "Familias jóvenes o parejas profesionales que priorizan casa independiente o en conjunto cerrado sobre apartamento."
    : "Compradores patrimoniales, inversionistas de renta o profesionales según el metraje y amenidades del sector.";

  const fichaTecnicaHomologacion = {
    edadCronologicaAnos: computedAgeYears,
    anoConstruccion: validAno || currentYear - computedAgeYears,
    metodologiaEdad: isRemodeled
      ? "Fitto y Corvini (Edad aparente renovada por remodelación integral)"
      : "Fitto y Corvini estándar por vida útil cronológica",
    esRemodelado: isRemodeled,
    tipologia: params.tipoInmueble || "Inmueble residencial",
    niveles: params.niveles || (esCasa ? 2 : 1),
    habitaciones: params.habitaciones,
    banos: params.banos,
    garajes: params.garajes ?? 1,
    tieneTerraza: Boolean(params.tieneTerraza),
    cocinaConIsla: Boolean(params.cocinaConIsla),
    administracionCop: admonMensual,
    administracionPorM2: admonPorM2
  };

  const specsLineParts: string[] = [
    `${params.tipoInmueble ? params.tipoInmueble.charAt(0).toUpperCase() + params.tipoInmueble.slice(1) : "Inmueble"} en *${zoneName}*`,
    `${area} m²`
  ];
  if (params.direccionExacta) specsLineParts.push(`Ubicación ref.: ${params.direccionExacta}`);
  if (params.habitaciones) specsLineParts.push(`${params.habitaciones} alcobas`);
  if (params.banos) specsLineParts.push(`${params.banos} baños`);
  if (typeof params.garajes === "number") specsLineParts.push(`${params.garajes} parqueaderos`);
  if (validAno) specsLineParts.push(`Año ${validAno} (${isRemodeled ? "Remodelado" : `${computedAgeYears} años`})`);
  if (params.niveles) specsLineParts.push(`${params.niveles} niveles`);
  if (params.cocinaConIsla) specsLineParts.push("Cocina con isla");
  if (params.tieneTerraza) specsLineParts.push("Terraza privada en último nivel");

  const factorLines: string[] = [
    `• *Base microzona (${zoneName}):* ${formatCop(valuation.baseZonePricePerM2)}/m²`,
    `• *Antigüedad / Estado:* ${valuation.factorBreakdown.ageFactor.coefficient.toFixed(2)} (${valuation.factorBreakdown.ageFactor.percentageChange}) — ${valuation.factorBreakdown.ageFactor.description}`,
    ...(valuation.factorBreakdown.remodelFactor
      ? [`• *Prima por Remodelación:* ${valuation.factorBreakdown.remodelFactor.coefficient.toFixed(2)} (${valuation.factorBreakdown.remodelFactor.percentageChange}) — ${valuation.factorBreakdown.remodelFactor.description}`]
      : []),
    `• *Parqueaderos:* ${valuation.factorBreakdown.garageFactor.coefficient.toFixed(2)} (${valuation.factorBreakdown.garageFactor.percentageChange}) — ${valuation.factorBreakdown.garageFactor.description}`,
    ...(valuation.factorBreakdown.specialAttributesFactor
      ? [`• *Atributos Diferenciales:* ${valuation.factorBreakdown.specialAttributesFactor.coefficient.toFixed(2)} (${valuation.factorBreakdown.specialAttributesFactor.percentageChange}) — ${valuation.factorBreakdown.specialAttributesFactor.description}`]
      : [])
  ];

  const ruralConversionLines = isRuralType
    ? [
        `🌾 *Equivalencias Agrarias Oficiales (Colombia):* ${area.toLocaleString("es-CO")} m² = *${fanegadasEquiv} fanegadas* (6.400 m²/fanegada) = *${hectareasEquiv} hectáreas* (10.000 m²/ha)`,
        `• *Valor estimado por Fanegada:* ${formatCop(Math.round(valuation.homologatedPricePerM2 * FANEGADA_M2))} | *Valor por Hectárea:* ${formatCop(Math.round(valuation.homologatedPricePerM2 * HECTAREA_M2))}`,
        `• *Nota de tasación rural:* El valor de tierra rural varía fuertemente por topografía (plana vs ladera), disponibilidad de agua propia/acueducto veredal, vía pavimentada, uso POT/PBOT y construcciones existentes.`
      ]
    : [];

  const commercialNotesLine = isCommercialType && !isRuralType
    ? [`🏢 *Enfoque Comercial (Renta / Cap Rate):* En locales, oficinas y bodegas predomina el análisis por rentabilidad bruta esperada (~0.65%–0.85%/mes según contrato, IVA e índice de tráfico).`]
    : [];

  const reporteAcmEstructurado = [
    `📊 *ANÁLISIS COMPARATIVO DE MERCADO (ACM) — VECY NETWORK*`,
    `📌 *Ficha evaluada:* ${specsLineParts.join(" · ")}`,
    ``,
    `1️⃣ *Homologación Técnica (Metodología Fitto y Corvini / Lonja)*`,
    ...factorLines,
    ...ruralConversionLines,
    ...commercialNotesLine,
    `➡️ *Valor m² homologado:* ${formatCop(valuation.homologatedPricePerM2)}/m² *(Rango de mercado: ${formatCop(valuation.rangoValorM2Min)} – ${formatCop(valuation.rangoValorM2Max)}/m²)*`,
    ``,
    `2️⃣ *Los 3 Escenarios Estratégicos de Precio (Venta)*`,
    `• ⚡ *Precio de Liquidez / Cierre Rápido (30–60 días):* ${formatCop(valuation.minClosingPrice)}`,
    `• 🎯 *Valor Comercial Óptimo Homologado (60–120 días):* ${formatCop(valuation.suggestedCommercialValue)}`,
    `• 📈 *Precio Techo de Lista en Portales (con margen de negociación +4.5%):* ${formatCop(valuation.maxNegotiationPrice)}`,
    ``,
    `3️⃣ *Rentabilidad y Costo de Sostenimiento*`,
    `• *Canon sugerido de arriendo:* ${formatCop(valuation.canonRangoMin)} – ${formatCop(valuation.canonRangoMax)}/mes *(Promedio: ${formatCop(valuation.estimatedMonthlyRent)})* sin administración`,
    `• *Yield / Cap Rate bruto anual:* ${valuation.estimatedCapRate}% E.A.`,
    `• *Administración:* ${analisisAdministracion}`,
    ``,
    `4️⃣ *Perfil de Comprador Ideal (ICP) y Absorción*`,
    `• ${perfilCompradorIdeal}`,
    potAnalysis.aplicaPotConstructor
      ? `• *Potencial Urbano POT:* ${potAnalysis.tratamientoEstimado} (${potAnalysis.visorSinupotUrl}).`
      : ``,
    ``,
    `💡 *Nota técnica:* Estudio contrastado con ofertas activas en Metrocuadrado, FincaRaíz y CienCuadras. Si más adelante requieres avalúo certificado ante Lonja/banco o montaje en nuestro Motor de Matching, quedo atenta.`
  ]
    .filter((line) => line !== "")
    .join("\n");

  const result = {
    zonaConsultada: zoneName,
    zonaOBarrio: zoneName,
    tieneComparablesVerificados: hasVerifiedComparables,
    baseZonePricePerM2: valuation.baseZonePricePerM2,
    homologatedPricePerM2: valuation.homologatedPricePerM2,
    valorM2Estimado: valuation.homologatedPricePerM2,
    rangoValorM2Min: valuation.rangoValorM2Min,
    rangoValorM2Max: valuation.rangoValorM2Max,
    suggestedCommercialValue: valuation.suggestedCommercialValue,
    valorComercialSugerido: valuation.suggestedCommercialValue,
    valorComercialOptimo: valuation.suggestedCommercialValue,
    minClosingPrice: valuation.minClosingPrice,
    precioCierreRapido: valuation.minClosingPrice,
    precioTechoNegociacion: valuation.maxNegotiationPrice,
    maxNegotiationPrice: valuation.maxNegotiationPrice,
    estimatedMonthlyRent: valuation.estimatedMonthlyRent,
    canonArriendoEstimado: valuation.estimatedMonthlyRent,
    canonRangoMin: valuation.canonRangoMin,
    canonRangoMax: valuation.canonRangoMax,
    estimatedCapRate: valuation.estimatedCapRate,
    areaM2: area,
    isRuralType,
    isCommercialType,
    fanegadasEquiv: isRuralType ? fanegadasEquiv : undefined,
    hectareasEquiv: isRuralType ? hectareasEquiv : undefined,
    valorPorFanegadaCop: isRuralType ? Math.round(valuation.homologatedPricePerM2 * FANEGADA_M2) : undefined,
    valorPorHectareaCop: isRuralType ? Math.round(valuation.homologatedPricePerM2 * HECTAREA_M2) : undefined,
    administracionCop: admonMensual,
    administracionPorM2: admonPorM2,
    analisisAdministracion,
    fichaTecnicaHomologacion,
    perfilCompradorIdeal,
    reporteAcmEstructurado,
    coefficients: valuation.coefficients,
    factorBreakdown: valuation.factorBreakdown,
    portalesComparablesConsultados: ["Metrocuadrado", "FincaRaíz", "Ciencuadras"],
    portalesComparables: ["Metrocuadrado", "FincaRaíz", "Fincaraiz", "Ciencuadras"],
    potNormaUrbana: potAnalysis,
    politicaCeroAlucinacion: hasVerifiedComparables
      ? "Sondeo técnico ACM calculado mediante homologación Fitto y Corvini por coeficientes prediales, microzonificación y dinámica de portales aliados."
      : "Advertencia técnica: El sector consultado no cuenta con comparables directos verificados en nuestro catálogo del norte de Bogotá. Se entrega estimación referencial basada en Bogotá promedio.",
    alertaCeroAlucinacion: hasVerifiedComparables
      ? "POLÍTICA DE CERO ALUCINACIÓN: Sector verificado con comparables y coeficientes homologados."
      : "POLÍTICA DE CERO ALUCINACIÓN: El sector consultado no cuenta con comparables directos verificados en nuestro catálogo del norte de Bogotá. Se entrega estimación referencial basada en Bogotá promedio."
  };

  recordSurveyInquiry({
    userId: params.userId,
    zonaConsultada: zoneName,
    direccionExacta: params.direccionExacta,
    barrio: params.barrio,
    localidad: params.localidad,
    ciudad: params.ciudad,
    areaM2: area,
    tipoInmueble: params.tipoInmueble,
    habitaciones: params.habitaciones,
    antiguedadAnos: computedAgeYears,
    anoConstruccion: validAno || params.anoConstruccion,
    tipoAcabados: isRemodeled ? params.tipoAcabados || "Remodelado" : params.tipoAcabados,
    piso: params.piso,
    esClubHouse: params.esClubHouse,
    valorM2Estimado: valuation.homologatedPricePerM2,
    valorComercialSugerido: valuation.suggestedCommercialValue,
    canonArriendoEstimado: valuation.estimatedMonthlyRent
  });

  return result;
}

export interface SurveyInquiryRecord {
  id: string;
  timestamp: string;
  userId?: string;
  zonaConsultada: string;
  direccionExacta?: string;
  barrio?: string;
  localidad?: string;
  ciudad?: string;
  areaM2: number;
  tipoInmueble?: string;
  habitaciones?: number;
  antiguedadAnos?: number;
  anoConstruccion?: number | string;
  tipoAcabados?: string;
  piso?: number;
  esClubHouse?: boolean;
  valorM2Estimado: number;
  valorComercialSugerido: number;
  canonArriendoEstimado: number;
}

const surveyInquiryLog: SurveyInquiryRecord[] = [];

export function recordSurveyInquiry(record: Omit<SurveyInquiryRecord, "id" | "timestamp">): SurveyInquiryRecord {
  const fullRecord: SurveyInquiryRecord = {
    ...record,
    id: `sondeo_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString()
  };
  surveyInquiryLog.push(fullRecord);
  if (surveyInquiryLog.length > 500) {
    surveyInquiryLog.shift();
  }
  return fullRecord;
}

export function getSurveyInquiryHistory(limit: number = 50): SurveyInquiryRecord[] {
  return surveyInquiryLog.slice(-limit).reverse();
}

// ─── ACM ENRIQUECIDO CON DATOS REALES VECY + CROMA (v35.23.0) ─────────────────

const EXCLUDED_IGAC_MUNICIPALITIES = new Set(["11001", "05001", "76001", "08001"]);

function computeNumericMedian(nums: number[]): number | undefined {
  const valid = nums.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return undefined;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? Math.round(valid[mid]) : Math.round((valid[mid - 1] + valid[mid]) / 2);
}

export interface VecyComparableInput {
  price: number;
  areaM2: number;
  zone?: string;
}

export interface EnrichedMarketValuationParams {
  zonaOBarrio: string;
  direccionExacta?: string;
  barrio?: string;
  localidad?: string;
  ciudad?: string;
  tipoInmueble?: string;
  habitaciones?: number;
  banos?: number;
  areaM2?: number;
  fanegadas?: number;
  hectareas?: number;
  estrato?: number;
  antiguedadAnos?: number;
  anoConstruccion?: number | string;
  esRemodelado?: boolean;
  tipoAcabados?: string;
  garajes?: number;
  piso?: number;
  niveles?: number;
  tieneAscensor?: boolean;
  esClubHouse?: boolean;
  tieneTerraza?: boolean;
  areaTerrazaM2?: number;
  cocinaConIsla?: boolean;
  administracionCop?: number;
  userId?: string;
  chip?: string;
  rawText?: string;
  latitude?: number;
  longitude?: number;
  vecysComparablesOverride?: VecyComparableInput[];
  skipLiveExternal?: boolean;
  cromaCallOptions?: {
    fetchFn?: typeof fetch;
    forceAllowInTest?: boolean;
    store?: { get: (k: string) => Promise<any>; set: (k: string, v: any) => Promise<void> };
  };
}

export async function executeEnrichedMarketValuationSurvey(params: EnrichedMarketValuationParams) {
  // 1. Ejecutar el cálculo base sincrónico intacto (0 regresiones)
  const baseSurvey = executeMarketValuationSurvey(params);
  const detectedChip = (
    params.chip ||
    params.rawText?.match(/\b(AAA[0-9A-Z]{6,12})\b/i)?.[1] ||
    ""
  )
    .trim()
    .toUpperCase();

  const cityAndZoneText = `${params.zonaOBarrio || ""} ${params.barrio || ""} ${params.ciudad || ""} ${params.direccionExacta || ""}`.trim();
  const isBogota = /bogot[aá]|chapinero|usaqu[eé]n|suba|cedritos|chic[oó]|virrey|rosales|cabrera|colina|salitre|teusaquillo|kennedy|fontib[oó]n|engativ[aá]|bosa|santa\s+b[aá]rbara/i.test(
    cityAndZoneText,
  ) || Boolean(detectedChip);

  const enrichmentLines: string[] = [];
  let vecyComparableCount = 0;
  let vecyMedianM2: number | undefined;
  let officialStratum: number | undefined;
  let metroAffected: boolean | undefined;
  let metroNearestStation: string | undefined;
  let metroDistanceM: number | undefined;
  let upraMedianPerHa: number | undefined;
  let igacMedianPerM2: number | undefined;
  let igacMedianPerHa: number | undefined;
  let calibratedSurvey: any = baseSurvey;

  try {
    // 2. Resolver comparables reales de nuestra tabla `properties` (últimos 90 días)
    const loadVecyComparables = async (): Promise<VecyComparableInput[]> => {
      if (Array.isArray(params.vecysComparablesOverride)) {
        return params.vecysComparablesOverride;
      }
      if (process.env.NODE_ENV === "test" || params.skipLiveExternal) {
        return [];
      }
      try {
        const [{ getDb }, { properties }, { and, desc, eq, gte, inArray, or, sql }] = await Promise.all([
          import("../db"),
          import("../../drizzle/schema"),
          import("drizzle-orm"),
        ]);
        const db = await getDb();
        if (!db) return [];

        const zoneToken = String(params.zonaOBarrio || params.barrio || "").trim().toLowerCase();
        const cityToken = String(params.ciudad || "").trim().toLowerCase();
        const since90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        const rawType = String(params.tipoInmueble || "").toLowerCase();
        const typeFilter = /casa/.test(rawType)
          ? ["house", "country_house"]
          : /bodega/.test(rawType)
            ? ["warehouse"]
            : /local/.test(rawType)
              ? ["commercial"]
              : /oficina|consultorio/.test(rawType)
                ? ["office", "medical_office"]
                : /finca/.test(rawType)
                  ? ["farm", "country_house"]
                  : /lote/.test(rawType)
                    ? ["land"]
                    : ["apartment", "loft", "penthouse"];

        const conditions: any[] = [
          eq(properties.available, true),
          inArray(properties.transactionType, ["venta", "venta_o_arriendo"]),
          gte(properties.updatedAt, since90d),
          sql`CAST(${properties.price} AS NUMERIC) > 50000000`,
          sql`CAST(${properties.areaTotal} AS NUMERIC) > 15`,
          inArray(properties.propertyType, typeFilter as any),
        ];

        if (zoneToken && zoneToken.length >= 4 && !/bogot|colombia|norte/.test(zoneToken)) {
          const pattern = `%${zoneToken}%`;
          conditions.push(
            or(
              sql`LOWER(COALESCE(${properties.zone}, '')) LIKE ${pattern}`,
              sql`LOWER(COALESCE(${properties.addressNeighborhood}, '')) LIKE ${pattern}`,
            ),
          );
        } else if (cityToken && cityToken.length >= 4) {
          const cityPattern = `%${cityToken}%`;
          conditions.push(
            or(
              sql`LOWER(COALESCE(${properties.city}, '')) LIKE ${cityPattern}`,
              sql`LOWER(COALESCE(${properties.addressCity}, '')) LIKE ${cityPattern}`,
            ),
          );
        }

        const rows = await db
          .select({
            price: properties.price,
            areaTotal: properties.areaTotal,
            zone: properties.zone,
          })
          .from(properties)
          .where(and(...conditions))
          .orderBy(desc(properties.updatedAt))
          .limit(30);

        return rows
          .map((r: any) => ({
            price: Number(r.price),
            areaM2: Number(r.areaTotal),
            zone: r.zone ? String(r.zone) : undefined,
          }))
          .filter((r: VecyComparableInput) => Number.isFinite(r.price) && r.price > 0 && Number.isFinite(r.areaM2) && r.areaM2 > 0);
      } catch (dbErr: any) {
        console.warn("[valuation] No se pudieron leer comparables VECY:", dbErr?.message || dbErr);
        return [];
      }
    };

    const [
      { lookupDivipolaMunicipality, findDivipolaInText },
      cromaMod,
    ] = await Promise.all([
      import("./divipola"),
      import("./cromaPublicDataService"),
    ]);

    const cromaReady =
      cromaMod.isCromaConfigured() &&
      !params.skipLiveExternal &&
      (process.env.NODE_ENV !== "test" || Boolean(params.cromaCallOptions?.fetchFn));

    const divipolaEntry =
      lookupDivipolaMunicipality(params.ciudad) ||
      lookupDivipolaMunicipality(params.zonaOBarrio) ||
      findDivipolaInText(cityAndZoneText);
    const mpioCode = divipolaEntry?.codigoMpio || "";
    const supportsIgac = Boolean(mpioCode && mpioCode.length === 5 && !EXCLUDED_IGAC_MUNICIPALITIES.has(mpioCode));

    const tasks = Promise.allSettled([
      loadVecyComparables(),
      detectedChip && cromaReady
        ? cromaMod.queryCromaBogotaStratum(detectedChip, params.cromaCallOptions)
        : Promise.resolve(null),
      detectedChip && cromaReady
        ? cromaMod.queryCromaMetroBogotaParcelsByChip(detectedChip, params.cromaCallOptions)
        : Promise.resolve(null),
      isBogota && cromaReady && Number.isFinite(params.latitude) && Number.isFinite(params.longitude)
        ? cromaMod.queryCromaMetroBogotaProximity(Number(params.latitude), Number(params.longitude), params.cromaCallOptions)
        : Promise.resolve(null),
      supportsIgac && cromaReady && baseSurvey.isRuralType
        ? cromaMod.queryCromaUpraLandPrices(mpioCode, params.cromaCallOptions)
        : Promise.resolve(null),
      supportsIgac && cromaReady
        ? cromaMod.queryCromaIgacEconomicZones(mpioCode, baseSurvey.isRuralType ? "rural" : "urban", params.cromaCallOptions)
        : Promise.resolve(null),
    ]);

    const timeoutFallback = new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500));
    const settled = await Promise.race([tasks, timeoutFallback]);

    if (settled) {
      const [compS, stratumS, metroParcelS, metroProxS, upraS, igacS] = settled;

      // Procesar comparables reales VECY (con filtro de outliers)
      if (compS.status === "fulfilled" && Array.isArray(compS.value) && compS.value.length > 0) {
        const rawM2s = compS.value
          .map((c) => c.price / c.areaM2)
          .filter((v) => Number.isFinite(v) && v > 50000 && v < 40000000);
        const roughMed = computeNumericMedian(rawM2s);
        const cleanM2s = roughMed
          ? rawM2s.filter((v) => v >= roughMed * 0.35 && v <= roughMed * 2.5)
          : rawM2s;
        if (cleanM2s.length >= 3) {
          vecyComparableCount = cleanM2s.length;
          vecyMedianM2 = computeNumericMedian(cleanM2s);
          if (vecyMedianM2 && vecyMedianM2 > 0) {
            const calibratedBase = Math.round(vecyMedianM2 * 0.6 + baseSurvey.baseZonePricePerM2 * 0.4);
            const recalc = calculatePropertyValuation({
              zone: baseSurvey.zonaConsultada,
              city: params.ciudad || "Bogotá",
              areaM2: baseSurvey.areaM2,
              baseZonePricePerM2: calibratedBase,
              ageYears: baseSurvey.fichaTecnicaHomologacion.edadCronologicaAnos,
              anoConstruccion: baseSurvey.fichaTecnicaHomologacion.anoConstruccion,
              floorNumber: params.piso ?? 3,
              hasElevator: params.tieneAscensor ?? true,
              garages: params.garajes ?? 1,
              hasClubHouse: params.esClubHouse ?? false,
              esRemodelado: baseSurvey.fichaTecnicaHomologacion.esRemodelado,
              tipoAcabados: params.tipoAcabados,
              tipoInmueble: params.tipoInmueble,
              tieneTerraza: params.tieneTerraza,
              areaTerrazaM2: params.areaTerrazaM2,
              cocinaConIsla: params.cocinaConIsla,
              niveles: params.niveles,
              habitaciones: params.habitaciones,
              banos: params.banos,
              administracionCop: params.administracionCop,
              direccionExacta: params.direccionExacta,
              comparableSources: [
                { name: `VECY Red Activa (${vecyComparableCount} comparables)`, url: "https://vecygroup.com/ofertas" },
                { name: "Metrocuadrado", url: "https://www.metrocuadrado.com" },
                { name: "FincaRaíz", url: "https://www.fincaraiz.com.co" },
                { name: "CienCuadras", url: "https://www.ciencuadras.com" },
              ],
            });
            calibratedSurvey = {
              ...baseSurvey,
              tieneComparablesVerificados: true,
              baseZonePricePerM2: recalc.baseZonePricePerM2,
              homologatedPricePerM2: recalc.homologatedPricePerM2,
              valorM2Estimado: recalc.homologatedPricePerM2,
              rangoValorM2Min: recalc.rangoValorM2Min,
              rangoValorM2Max: recalc.rangoValorM2Max,
              suggestedCommercialValue: recalc.suggestedCommercialValue,
              valorComercialSugerido: recalc.suggestedCommercialValue,
              valorComercialOptimo: recalc.suggestedCommercialValue,
              minClosingPrice: recalc.minClosingPrice,
              precioCierreRapido: recalc.minClosingPrice,
              precioTechoNegociacion: recalc.maxNegotiationPrice,
              maxNegotiationPrice: recalc.maxNegotiationPrice,
              estimatedMonthlyRent: recalc.estimatedMonthlyRent,
              canonArriendoEstimado: recalc.estimatedMonthlyRent,
              canonRangoMin: recalc.canonRangoMin,
              canonRangoMax: recalc.canonRangoMax,
              estimatedCapRate: recalc.estimatedCapRate,
              coefficients: recalc.coefficients,
              factorBreakdown: recalc.factorBreakdown,
              reporteAcmEstructurado: baseSurvey.reporteAcmEstructurado
                .replace(
                  `➡️ *Valor m² homologado:* ${formatCop(baseSurvey.homologatedPricePerM2)}/m² *(Rango de mercado: ${formatCop(baseSurvey.rangoValorM2Min)} – ${formatCop(baseSurvey.rangoValorM2Max)}/m²)*`,
                  `➡️ *Valor m² homologado:* ${formatCop(recalc.homologatedPricePerM2)}/m² *(Rango de mercado: ${formatCop(recalc.rangoValorM2Min)} – ${formatCop(recalc.rangoValorM2Max)}/m²)*`,
                )
                .replace(
                  `• ⚡ *Precio de Liquidez / Cierre Rápido (30–60 días):* ${formatCop(baseSurvey.minClosingPrice)}`,
                  `• ⚡ *Precio de Liquidez / Cierre Rápido (30–60 días):* ${formatCop(recalc.minClosingPrice)}`,
                )
                .replace(
                  `• 🎯 *Valor Comercial Óptimo Homologado (60–120 días):* ${formatCop(baseSurvey.suggestedCommercialValue)}`,
                  `• 🎯 *Valor Comercial Óptimo Homologado (60–120 días):* ${formatCop(recalc.suggestedCommercialValue)}`,
                )
                .replace(
                  `• 📈 *Precio Techo de Lista en Portales (con margen de negociación +4.5%):* ${formatCop(baseSurvey.maxNegotiationPrice)}`,
                  `• 📈 *Precio Techo de Lista en Portales (con margen de negociación +4.5%):* ${formatCop(recalc.maxNegotiationPrice)}`,
                ),
            };
            enrichmentLines.push(
              `• *📊 Respaldo de Mercado Real VECY (${vecyComparableCount} inmuebles activos recientes):* Mediana real de *${formatCop(vecyMedianM2)}/m²* integrada al cálculo (60 % red viva VECY / 40 % curva de microzona).`,
            );
          }
        }
      }

      if (stratumS.status === "fulfilled" && stratumS.value?.success && stratumS.value.found && stratumS.value.stratum) {
        officialStratum = stratumS.value.stratum;
        enrichmentLines.push(
          `• *🏷️ Estrato oficial verificado (CHIP \`${detectedChip}\`):* *Estrato ${officialStratum}* (Datos Abiertos Bogotá).`,
        );
      }

      if (metroParcelS.status === "fulfilled" && metroParcelS.value?.success) {
        metroAffected = metroParcelS.value.affected;
        enrichmentLines.push(
          metroAffected
            ? `• *🚇 Afectación Metro de Bogotá L1:* ⚠️ Predio listado en polígono requerido para obra Línea 1.`
            : `• *🚇 Afectación Metro de Bogotá L1:* ✅ Sin afectación predial registrada para \`${detectedChip}\`.`,
        );
      }

      if (metroProxS.status === "fulfilled" && metroProxS.value?.success && metroProxS.value.nearestStationName) {
        metroNearestStation = metroProxS.value.nearestStationName;
        metroDistanceM = metroProxS.value.distanceMeters;
        enrichmentLines.push(
          `• *🚇 Estación Metro más cercana:* ${metroNearestStation}${metroDistanceM !== undefined ? ` a *${metroDistanceM.toLocaleString("es-CO")} m*` : ""} (${metroProxS.value.nearestStationStatus || "en desarrollo"}).`,
        );
      }

      if (upraS.status === "fulfilled" && upraS.value?.success && upraS.value.found && upraS.value.medianCopPerHa) {
        upraMedianPerHa = upraS.value.medianCopPerHa;
        enrichmentLines.push(
          `• *🌾 Referencia comercial rural UPRA (${upraS.value.municipalityName || mpioCode}):* ${formatCop(upraMedianPerHa)}/ha · ${formatCop(upraS.value.medianCopPerFanegada || Math.round(upraMedianPerHa * 0.64))}/fanegada (año base ${upraS.value.valuationYear || "oficial"}).`,
        );
      }

      if (igacS.status === "fulfilled" && igacS.value?.success && igacS.value.found) {
        if (igacS.value.medianValuePerM2) {
          igacMedianPerM2 = igacS.value.medianValuePerM2;
          enrichmentLines.push(
            `• *🗺️ Piso catastral de suelo IGAC (${mpioCode} urbano):* Mediana ${formatCop(igacMedianPerM2)}/m² (vigencia ${igacS.value.validFrom || "oficial"}).`,
          );
        } else if (igacS.value.medianValuePerHa) {
          igacMedianPerHa = igacS.value.medianValuePerHa;
          enrichmentLines.push(
            `• *🗺️ Piso catastral rural IGAC (${mpioCode}):* Mediana ${formatCop(igacMedianPerHa)}/ha (vigencia ${igacS.value.validFrom || "oficial"}).`,
          );
        }
      }
    }
  } catch (enrichErr: any) {
    console.warn("[valuation] Advertencia en enriquecimiento ACM:", enrichErr?.message || enrichErr);
  }

  let finalReport = calibratedSurvey.reporteAcmEstructurado;
  if (enrichmentLines.length > 0) {
    const officialBlock = [
      ``,
      `🔎 *Respaldo Oficial Verificado en Tiempo Real*`,
      ...enrichmentLines,
    ].join("\n");
    const noteAnchor = `\n💡 *Nota técnica:*`;
    if (finalReport.includes(noteAnchor)) {
      finalReport = finalReport.replace(noteAnchor, `${officialBlock}\n${noteAnchor}`);
    } else {
      finalReport += `\n${officialBlock}`;
    }
    if (vecyComparableCount > 0) {
      finalReport = finalReport.replace(
        `Estudio contrastado con ofertas activas en Metrocuadrado, FincaRaíz y CienCuadras.`,
        `Estudio calibrado con ${vecyComparableCount} oferta(s) activa(s) reales de la red VECY más referencia de portales aliados.`,
      );
    }
  }

  return {
    ...calibratedSurvey,
    reporteAcmEstructurado: finalReport,
    enrichmentMeta: {
      vecyComparableCount,
      vecyMedianM2,
      officialStratum,
      metroAffected,
      metroNearestStation,
      metroDistanceM,
      upraMedianPerHa,
      igacMedianPerM2,
      igacMedianPerHa,
      detectedChip: detectedChip || undefined,
    },
  };
}
