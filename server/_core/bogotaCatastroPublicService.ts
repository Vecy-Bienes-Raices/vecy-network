/**
 * Servicio Público Gratuito IDECA / Catastro Bogotá — Ficha Catastral Informativa (v35.27.0)
 *
 * Consulta los endpoints ArcGIS REST oficiales y abiertos de IDECA:
 * - `catastro/lote/MapServer/3` (datos alfanuméricos del predio por CHIP)
 * - `catastro/construccion/MapServer/0` (número de pisos y altura si hay código de lote)
 * - `catastro/usopredominante/MapServer/0` (uso predominante de manzana)
 *
 * REGLA DE HONESTIDAD:
 * Esta consulta genera una *Ficha Catastral Informativa* con datos públicos abiertos y
 * NO sustituye el *Certificado Catastral oficial con firma digital* expedido por la UAECD.
 */

import {
  CATASTRO_BOGOTA_EN_LINEA_URL,
  CATASTRO_BOGOTA_PORTAL_URL,
} from "./jania/officialGovUrlGuard";
import type {
  CromaBogotaStratumResult,
  CromaMetroParcelsResult,
  CromaMetroProximityResult,
} from "./cromaPublicDataService";

const IDECA_AGOL_LOTE_URL =
  "https://services1.arcgis.com/J5ltM0ovtzXUbp7B/ArcGIS/rest/services/lote/FeatureServer";
const IDECA_BASE_URL = "https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services";

export interface BogotaIdecaCadastralResult {
  success: boolean;
  found: boolean;
  chip: string;
  cedulaCatastral?: string;
  nupre?: string;
  direccionOficial?: string;
  direccionSecundaria?: string;
  barrioCatastral?: string;
  codigoLote?: string;
  codigoManzana?: string;
  areaTerrenoM2?: number;
  areaConstruidaM2?: number;
  vetustez?: number;
  anioActualizacion?: number;
  regimenPropiedad?: "Propiedad Horizontal (PH)" | "No Propiedad Horizontal (NPH)";
  estratoIdeca?: number;
  destinoCodigo?: string;
  destinoDescripcion?: string;
  usoCodigo?: string;
  pisosExistentes?: number;
  usoPredominanteManzana?: string;
  source: string;
  isNetworkError?: boolean;
  error?: string;
}

export interface BogotaIdecaQueryOptions {
  fetchFn?: typeof fetch;
  enableLive?: boolean;
  timeoutMs?: number;
}

const DESTINATION_LABELS: Record<string, string> = {
  "01": "Residencial / Habitacional",
  "1": "Residencial / Habitacional",
  "03": "Industrial",
  "3": "Industrial",
  "04": "Dotacional público",
  "4": "Dotacional público",
  "05": "Dotacional privado",
  "5": "Dotacional privado",
  "06": "Minero",
  "6": "Minero",
  "08": "Agropecuario",
  "8": "Agropecuario",
  "19": "Parqueaderos",
  "21": "Comercial puntual",
  "22": "Comercio en corredor comercial",
  "23": "Comercio en centro comercial",
  "24": "Otros usos no habitacionales",
  "60": "Lote urbanizable no urbanizado",
  "61": "Lote urbanizado no construido",
  "62": "Lote no urbanizable",
  "63": "Lote en proceso de construcción",
  "64": "Lote de uso público",
  "65": "Lote de protección ambiental",
  "66": "Lote con construcción provisional",
};

export function decodeBogotaEconomicDestination(code?: string): string {
  const clean = String(code ?? "").trim();
  if (!clean) return "";
  if (DESTINATION_LABELS[clean]) return DESTINATION_LABELS[clean];
  const padded = clean.padStart(2, "0");
  if (DESTINATION_LABELS[padded]) return DESTINATION_LABELS[padded];
  return `Destino catastral código ${clean}`;
}

function sanitizeChipLiteral(chip: string): string {
  return String(chip || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function fetchIdecaJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function queryBogotaIdecaCadastralByChip(
  chip: string,
  options?: BogotaIdecaQueryOptions,
): Promise<BogotaIdecaCadastralResult> {
  const source = "IDECA / Catastro Distrital Bogotá (ArcGIS Oficial)";
  const cleanChip = sanitizeChipLiteral(chip);

  if (!/^AAA[0-9A-Z]{6,12}$/.test(cleanChip)) {
    return {
      success: false,
      found: false,
      chip: cleanChip,
      source,
      error: "CHIP inválido. En Bogotá inicia por AAA (ej. AAA0058EEXS).",
    };
  }

  const allowLive =
    typeof options?.fetchFn === "function"
      ? true
      : options?.enableLive ?? process.env.NODE_ENV !== "test";

  if (!allowLive) {
    return {
      success: false,
      found: false,
      chip: cleanChip,
      source,
      error: "Consulta IDECA en vivo deshabilitada en entorno de pruebas.",
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 7000;

  // Fuente primaria: Espejo oficial IDECA / Catastro Bogotá en ArcGIS Online (sin geobloqueo)
  const agolPredioUrl =
    `${IDECA_AGOL_LOTE_URL}/3/query` +
    `?where=${encodeURIComponent(`PRECHIP='${cleanChip}'`)}` +
    `&outFields=PRECHIP,PRECEDCATA,PRENUPRE,PREDIRECC,PREDSI,PRENBARRIO,PREATERRE,PREACONST,BARMANPRE,PRECDESTIN,PRECUSO,PREVETUSTZ,PREVACTUAL,PREUSOPH,PREUSONPH,PRECLASE&f=json`;
  const agolEstratoUrl =
    `${IDECA_AGOL_LOTE_URL}/1/query` +
    `?where=${encodeURIComponent(`ESOCHIP='${cleanChip}'`)}` +
    `&outFields=ESOCHIP,ESOESTRATO,ESOCLOTE&f=json`;

  let [predioData, estratoData] = await Promise.all([
    fetchIdecaJsonWithTimeout(agolPredioUrl, fetchImpl, timeoutMs),
    fetchIdecaJsonWithTimeout(agolEstratoUrl, fetchImpl, Math.min(timeoutMs, 5000)),
  ]);

  let usedLegacyFallback = false;
  if (!predioData) {
    // Fallback automático al servicio directo serviciosgis.catastrobogota.gov.co
    const legacyPredioUrl =
      `${IDECA_BASE_URL}/catastro/lote/MapServer/3/query` +
      `?where=${encodeURIComponent(`PRECHIP='${cleanChip}'`)}` +
      `&outFields=PRECHIP,PRECEDCATA,PREDIRECC,PRENBARRIO,PREATERRE,PREACONST,BARMANPRE,PRECDESTIN,PRECUSO,PREVETUSTZ&f=json`;
    predioData = await fetchIdecaJsonWithTimeout(legacyPredioUrl, fetchImpl, Math.min(timeoutMs, 5000));
    usedLegacyFallback = Boolean(predioData);
  }

  const rawEstrato = estratoData?.features?.[0]?.attributes?.ESOESTRATO;
  const estratoIdeca =
    rawEstrato !== undefined &&
    rawEstrato !== null &&
    rawEstrato !== "" &&
    Number.isFinite(Number(rawEstrato)) &&
    Number(rawEstrato) >= 0 &&
    Number(rawEstrato) <= 6
      ? Number(rawEstrato)
      : undefined;

  if (!predioData) {
    return {
      success: false,
      found: false,
      chip: cleanChip,
      estratoIdeca,
      source,
      isNetworkError: true,
      error: "No fue posible conectar con el servicio público de IDECA en este momento.",
    };
  }

  const attr = predioData?.features?.[0]?.attributes;
  if (!attr) {
    return {
      success: true,
      found: false,
      chip: cleanChip,
      estratoIdeca,
      source,
    };
  }

  const lotCode = attr.BARMANPRE ? String(attr.BARMANPRE).trim() : undefined;
  const blockCode = lotCode && lotCode.length >= 9 ? lotCode.slice(0, 9) : undefined;
  const destinoCodigo = attr.PRECDESTIN !== undefined && attr.PRECDESTIN !== null
    ? String(attr.PRECDESTIN).trim()
    : undefined;
  const direccionOficial = attr.PREDIRECC ? String(attr.PREDIRECC).trim() : undefined;
  const rawDireccionSecundaria = attr.PREDSI ? String(attr.PREDSI).trim() : undefined;
  const direccionSecundaria =
    rawDireccionSecundaria && rawDireccionSecundaria !== direccionOficial
      ? rawDireccionSecundaria
      : undefined;

  let regimenPropiedad: BogotaIdecaCadastralResult["regimenPropiedad"];
  const phFlag = String(attr.PREUSOPH || "").trim().toUpperCase();
  const nphFlag = String(attr.PREUSONPH || "").trim().toUpperCase();
  const claseFlag = String(attr.PRECLASE || "").trim().toUpperCase();
  if (phFlag === "S" && nphFlag !== "S") {
    regimenPropiedad = "Propiedad Horizontal (PH)";
  } else if (nphFlag === "S") {
    regimenPropiedad = "No Propiedad Horizontal (NPH)";
  } else if (claseFlag === "P") {
    regimenPropiedad = "Propiedad Horizontal (PH)";
  } else if (claseFlag === "N") {
    regimenPropiedad = "No Propiedad Horizontal (NPH)";
  }

  let pisosExistentes: number | undefined;
  let usoPredominanteManzana: string | undefined;

  if (usedLegacyFallback && lotCode) {
    const safeLot = sanitizeChipLiteral(lotCode);
    const safeManzana = blockCode ? sanitizeChipLiteral(blockCode) : "";
    const [constrData, usoData] = await Promise.all([
      fetchIdecaJsonWithTimeout(
        `${IDECA_BASE_URL}/catastro/construccion/MapServer/0/query` +
          `?where=${encodeURIComponent(`LOTECODIGO='${safeLot}'`)}` +
          `&outFields=CONNPISOS,CONALTURA&returnGeometry=false&f=json`,
        fetchImpl,
        3500,
      ),
      safeManzana
        ? fetchIdecaJsonWithTimeout(
            `${IDECA_BASE_URL}/catastro/usopredominante/MapServer/0/query` +
              `?where=${encodeURIComponent(`MANCODIGO='${safeManzana}'`)}` +
              `&outFields=GRUPOUSOECON&returnGeometry=false&resultRecordCount=3&f=json`,
            fetchImpl,
            3500,
          )
        : Promise.resolve(null),
    ]);

    if (Array.isArray(constrData?.features) && constrData.features.length > 0) {
      const maxFloors = Math.max(
        ...constrData.features.map((f: any) => Number(f?.attributes?.CONNPISOS || 0)),
      );
      if (Number.isFinite(maxFloors) && maxFloors > 0) {
        pisosExistentes = maxFloors;
      }
    }

    const rawUso = usoData?.features?.[0]?.attributes?.GRUPOUSOECON;
    if (rawUso) {
      usoPredominanteManzana = String(rawUso).trim();
    }
  }

  return {
    success: true,
    found: true,
    chip: String(attr.PRECHIP || cleanChip).trim().toUpperCase(),
    cedulaCatastral: attr.PRECEDCATA ? String(attr.PRECEDCATA).trim() : undefined,
    nupre: attr.PRENUPRE ? String(attr.PRENUPRE).trim() : undefined,
    direccionOficial,
    direccionSecundaria,
    barrioCatastral: attr.PRENBARRIO ? String(attr.PRENBARRIO).trim() : undefined,
    codigoLote: lotCode,
    codigoManzana: blockCode,
    areaTerrenoM2: typeof attr.PREATERRE === "number" && attr.PREATERRE > 0 ? attr.PREATERRE : undefined,
    areaConstruidaM2: typeof attr.PREACONST === "number" && attr.PREACONST > 0 ? attr.PREACONST : undefined,
    vetustez: typeof attr.PREVETUSTZ === "number" && attr.PREVETUSTZ > 1800 ? attr.PREVETUSTZ : undefined,
    anioActualizacion:
      typeof attr.PREVACTUAL === "number" && attr.PREVACTUAL > 1990 ? attr.PREVACTUAL : undefined,
    regimenPropiedad,
    estratoIdeca,
    destinoCodigo,
    destinoDescripcion: destinoCodigo ? decodeBogotaEconomicDestination(destinoCodigo) : undefined,
    usoCodigo: attr.PRECUSO !== undefined && attr.PRECUSO !== null ? String(attr.PRECUSO).trim() : undefined,
    pisosExistentes,
    usoPredominanteManzana,
    source,
  };
}

export interface BuildBogotaCadastralReportParams {
  chip: string;
  ideca?: BogotaIdecaCadastralResult | null;
  stratum?: CromaBogotaStratumResult | null;
  metro?: CromaMetroParcelsResult | CromaMetroProximityResult | null;
}

export function buildBogotaCadastralInformativeReport(
  params: BuildBogotaCadastralReportParams,
): string {
  const cleanChip = sanitizeChipLiteral(params.chip) || String(params.chip || "").trim().toUpperCase();
  const ideca = params.ideca;
  const stratum = params.stratum;
  const metro = params.metro;

  const lines: string[] = [
    `🏛️ *FICHA CATASTRAL INFORMATIVA BOGOTÁ — VECY BIENES RAÍCES* 🇨🇴`,
    ``,
    `• *CHIP:* \`${ideca?.chip || cleanChip}\``,
  ];

  if (ideca?.found) {
    if (ideca.direccionOficial) lines.push(`• *Dirección oficial:* ${ideca.direccionOficial}`);
    if (ideca.direccionSecundaria) lines.push(`• *Dirección secundaria:* ${ideca.direccionSecundaria}`);
    if (ideca.barrioCatastral) lines.push(`• *Barrio catastral:* ${ideca.barrioCatastral}`);
    if (ideca.cedulaCatastral) lines.push(`• *Cédula catastral:* \`${ideca.cedulaCatastral}\``);
    if (ideca.nupre) lines.push(`• *Número Predial Nacional (NUPRE):* \`${ideca.nupre}\``);
    if (ideca.codigoLote) lines.push(`• *Código lote catastral:* \`${ideca.codigoLote}\``);
    if (ideca.codigoManzana) lines.push(`• *Manzana catastral:* \`${ideca.codigoManzana}\``);
    if (ideca.areaTerrenoM2 !== undefined) {
      lines.push(`• *Área de terreno:* ${ideca.areaTerrenoM2.toLocaleString("es-CO")} m²`);
    }
    if (ideca.areaConstruidaM2 !== undefined) {
      lines.push(`• *Área construida:* ${ideca.areaConstruidaM2.toLocaleString("es-CO")} m²`);
    }
    if (ideca.vetustez !== undefined) {
      lines.push(`• *Año de construcción (vetustez):* ${ideca.vetustez}`);
    }
    if (ideca.anioActualizacion !== undefined) {
      lines.push(`• *Última actualización catastral:* ${ideca.anioActualizacion}`);
    }
    if (ideca.regimenPropiedad) {
      lines.push(`• *Régimen:* ${ideca.regimenPropiedad}`);
    }
    if (ideca.pisosExistentes !== undefined) {
      lines.push(`• *Pisos construidos:* ${ideca.pisosExistentes}`);
    }
    if (ideca.destinoDescripcion) {
      lines.push(
        `• *Destino económico:* ${ideca.destinoDescripcion}${ideca.destinoCodigo ? ` (código ${ideca.destinoCodigo})` : ""}`,
      );
    }
    if (ideca.usoPredominanteManzana) {
      lines.push(`• *Uso predominante de manzana:* ${ideca.usoPredominanteManzana}`);
    }
  } else if (ideca?.isNetworkError) {
    lines.push(
      `• _Datos alfanuméricos públicos (IDECA) temporalmente no disponibles; intenta de nuevo en unos minutos._`,
    );
  } else if (ideca && !ideca.found && ideca.success) {
    lines.push(`• _No se encontraron registros públicos abiertos para este CHIP en IDECA._`);
  }

  const effectiveStratum =
    stratum?.found && stratum.stratum !== undefined
      ? stratum.stratum
      : ideca?.estratoIdeca;
  if (effectiveStratum !== undefined) {
    lines.push(``);
    lines.push(`🏷️ *ESTRATO SOCIOECONÓMICO OFICIAL*`);
    if (effectiveStratum === 0) {
      lines.push(
        `• *Estrato 0* _(sin estrato residencial asignado — habitual en predios comerciales, industriales, dotacionales o lotes)_`,
      );
    } else {
      lines.push(`• *Estrato ${effectiveStratum}*`);
    }
    if (stratum?.found && stratum.asOf) {
      lines.push(`• *Fecha corte oficial:* ${stratum.asOf.slice(0, 10)}`);
    }
  }

  if (metro?.success && metro.formattedReport) {
    lines.push(``);
    lines.push(metro.formattedReport);
  }

  lines.push(
    ``,
    `⚖️ *ACLARACIÓN IMPORTANTE — CERTIFICADO CATASTRAL OFICIAL*`,
    `Esta es una *Ficha Catastral Informativa* armada con datos públicos abiertos (IDECA / Datos Abiertos Bogotá). *NO sustituye el Certificado Catastral oficial con firma digital de la UAECD*, que exige validación directa del propietario por reserva de datos.`,
    ``,
    `Para descargar el Certificado Catastral oficial en PDF usa únicamente los canales verificados:`,
    `• *Propietarios (gratis en línea — Catastro en Línea):* 👉 ${CATASTRO_BOGOTA_EN_LINEA_URL}`,
    `• *Portal oficial Catastro Bogotá (asistente Catia / terceros):* 👉 ${CATASTRO_BOGOTA_PORTAL_URL}`,
    ``,
    `📌 *Lo que SÍ puedo generarte aquí mismo:*`,
    `• *Concepto Preliminar de Norma Urbana / POT en PDF* (con este mismo CHIP).`,
    `• *Factura del Impuesto Predial Bogotá en PDF* (requiere *CHIP + cédula o NIT del propietario*).`,
  );

  return lines.join("\n");
}
