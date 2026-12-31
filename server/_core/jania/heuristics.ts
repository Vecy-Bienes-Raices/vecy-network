/**
 * JanIA Heuristics - VECY BIENES RAÍCES
 * Detección multi-item, discriminación de spam, filtros anti-ruido, control de horarios y scraping bypass.
 */
import axios from "axios";

export function isOutsideWorkingHours(): boolean {
  // Obtener fecha y hora en la zona horaria de Bogotá, Colombia
  const dateStr = new Date().toLocaleString("en-US", { timeZone: "America/Bogota" });
  const bogotaDate = new Date(dateStr);
  const weekday = bogotaDate.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const hour = bogotaDate.getHours();  // 0-23

  // Horario Laboral:
  // Lunes a Viernes: 8:00 AM a 8:00 PM (20:00)
  // Sábado: 8:00 AM a 6:00 PM (18:00)
  // Domingo: Cerrado (siempre fuera de horario)
  if (weekday === 0) { // Domingo
    return true;
  }
  if (weekday === 6) { // Sábado
    return hour < 8 || hour >= 18;
  }
  // Lunes a Viernes (1-5)
  return hour < 8 || hour >= 20;
}

export function hasStrongRealEstateListingSignals(text: string): boolean {
  if (!text || text.trim() === "") return false;
  const hasRealEstateType =
    /\b(?:apartamentos?|aptos?|aptoestudios?|apartaestudios?|casas?|casa\s*(?:quinta|campestre|lote)|casalotes?|fincas?|finca\s*ra[ií]z|lotes?|bodegas?|parque\s*industrial|local(?:es)?|oficinas?|consultorios?|edificios?|hotel(?:es)?|hostal(?:es)?|caba[ñn]as?|lofts?|penthouses?|ph|d[úu]plex|triplex|inmuebles?|propiedad(?:es)?|predios?|terrenos?|villas?)\b/i.test(
      text
    );
  const hasRealEstateCommercial =
    /\b(?:vent\w*|vend\w*|ofert\w*|ofrezc\w*|ofrec\w*|disponibles?|oportunidad(?:es)?|remate|liquidaci[oó]n|traspaso|cesi[oó]n|compr\w*|arriend\w*|arrend\w*|alquil\w*|rent[ao]\w*|permut\w*|solicitud(?:es)?|solicit\w*|requer\w*|requier\w*|demand\w*|busc\w*|necesit\w*|necesidad(?:es)?|ubicando|cliente\s+(?:quiere|busca|necesita|requiere|compra)|me\s+piden|nos\s+piden|presupuesto|canon|honorarios|comisi[oó]n|estrato|alcobas?|habitaci[oó]n(?:es)?|ba[ñn]os?|garajes?|parqueaderos?|pisos?|terrazas?|m2|mts2?|metros|millones|cr[eé]dito|escritura|declaraci[oó]n\s+de\s+construcci[oó]n|predial|aval[úu]o|ley\s*820)\b/i.test(
      text
    );
  return hasRealEstateType && hasRealEstateCommercial;
}

export function esMensajeSpamOBasura(text: string): { isSpam: boolean; reason: string } {
  if (!text || text.trim() === "") return { isSpam: false, reason: "" };
  const n = text.toLowerCase();

  // 1. Enlaces / Invitaciones a Zoom, Google Meet, Teams, Webinars, Masterclasses, Cursos
  if (
    n.includes("zoom.us") ||
    n.includes("meet.google.com") ||
    n.includes("teams.microsoft.com") ||
    n.includes("webinar") ||
    n.includes("masterclass") ||
    n.includes("capacitacion") ||
    n.includes("capacitación") ||
    n.includes("seminario") ||
    n.includes("taller de ventas") ||
    /\bcurso\s+de\s+(?:ventas|marketing|trading|pauta|inversi[oó]n|redes|coaching|ia|inteligencia\s+artificial|bienes\s+ra[ií]ces|corretaje|broker)\b/i.test(n) ||
    n.includes("congreso de") ||
    n.includes("evento inmobiliario") ||
    n.includes("inmoverso")
  ) {
    return { isSpam: true, reason: "Invitación a evento, Zoom, Meet, webinar o masterclass externa." };
  }

  // 2. Publicidad de Terceros / Marketing No Predial / Pauta en Meta / Software / Cursos / Coaching
  const strictMarketingPatterns = [
    "campaña en meta",
    "campana en meta",
    "campañas en meta",
    "campanas en meta",
    "hacer campañas conmigo",
    "hacer campanas conmigo",
    "campañas conmigo",
    "campanas conmigo",
    "campañas publicitarias",
    "campanas publicitarias",
    "manejo de redes",
    "manejamos tus redes",
    "yo implemento tus campañas",
    "yo implemento tus campanas",
    "implemento tus campañas",
    "implemento tus campanas",
    "implementamos tus campañas",
    "implementamos tus campanas",
    "anuncio en facebook",
    "anuncios en facebook",
    "anuncio en instagram",
    "anuncios en instagram",
    "anuncios en meta",
    "pauta en facebook",
    "pauta en instagram",
    "pauta en redes",
    "pauta en meta",
    "pauta digital",
    "agencia de marketing",
    "agencia digital",
    "agencia de publicidad",
    "servicio de marketing",
    "servicios de marketing",
    "estrategias de marketing",
    "estrategia digital",
    "generar leads",
    "generación de leads",
    "generacion de leads",
    "prospectos calificados",
    "clientes potenciales para tus inmuebles",
    "trafficker",
    "media buyer",
    "funnel de ventas",
    "embudo de ventas",
    "embudos de ventas",
    "software inmobiliario",
    "software crm",
    "crm inmobiliario",
    "venta de software",
    "coaching",
    "red de mercadeo",
    "multinivel",
    "gana dinero desde casa",
    "te regalo una guia",
    "te regalo una guía",
    "te regalo un ebook",
    "te enseño a vender",
    "aprende a vender con pauta",
    "aprende a pautar",
    "curso de pauta"
  ];

  const contextualMarketingPatterns = [
    "marketing inmobiliario",
    "marketing digital"
  ];

  if (
    strictMarketingPatterns.some(pat => n.includes(pat)) ||
    (!hasStrongRealEstateListingSignals(n) && contextualMarketingPatterns.some(pat => n.includes(pat)))
  ) {
    return { isSpam: true, reason: "Publicidad de marketing, pauta en redes, venta de software o coaching no inmobiliario." };
  }

  // 3. Política, Religión o Spam Ideológico
  if (
    /\bvota\s+por\b/i.test(n) ||
    /\bpartido\s+pol[ií]tico\b/i.test(n) ||
    /\bcandidato\s+(?:a\s+la|al|presidencial|pol[ií]tico)\b/i.test(n) ||
    /\belecciones\s+(?:presidenciales|regionales|al\s+congreso)\b/i.test(n) ||
    n.includes("cadena de oracion") ||
    n.includes("cadena de oración") ||
    n.includes("comparte esta cadena")
  ) {
    return { isSpam: true, reason: "Contenido político, ideológico o cadenas de spam." };
  }

  return { isSpam: false, reason: "" };
}

/**
 * Scrapea una URL utilizando APIs especializadas en evasión de bloqueos (Bypass) como ZenRows, ScrapingBee o Firecrawl.
 * Si no hay keys configuradas o fallan, hace fallback al pre-procesador de Jina Reader.
 */
export async function scrapeUrlWithBypass(url: string): Promise<string> {
  const cleanUrl = url.trim();

  // 1. ZENROWS (Bypass Premium)
  const zenrowsKey = process.env.ZENROWS_API_KEY;
  if (zenrowsKey) {
    try {
      console.log(`[Scraper-Bypass] Intentando extraer con ZenRows: ${cleanUrl}`);
      // Usamos js_render=true y premium_proxy=true para evadir Cloudflare/Captchas
      const response = await axios.get("https://api.zenrows.com/v1/", {
        params: {
          key: zenrowsKey,
          url: cleanUrl,
          js_render: "true",
          premium_proxy: "true",
          markdown: "true"
        },
        timeout: 20000
      });
      if (response.status === 200 && response.data) {
        return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      }
    } catch (err: any) {
      console.warn(`[Scraper-Bypass] Error en ZenRows para ${cleanUrl}:`, err.message);
    }
  }

  // 2. SCRAPINGBEE (Bypass Premium)
  const scrapingbeeKey = process.env.SCRAPINGBEE_API_KEY;
  if (scrapingbeeKey) {
    try {
      console.log(`[Scraper-Bypass] Intentando extraer con ScrapingBee: ${cleanUrl}`);
      const response = await axios.get("https://app.scrapingbee.com/api/v1/", {
        params: {
          api_key: scrapingbeeKey,
          url: cleanUrl,
          render_js: "true",
          premium_proxy: "true"
        },
        timeout: 20000
      });
      if (response.status === 200 && response.data) {
        return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      }
    } catch (err: any) {
      console.warn(`[Scraper-Bypass] Error en ScrapingBee para ${cleanUrl}:`, err.message);
    }
  }

  // 3. FIRECRAWL (Bypass Premium)
  const firecrawlKey = process.env.FIRECRAWL_API_KEY;
  if (firecrawlKey) {
    try {
      console.log(`[Scraper-Bypass] Intentando extraer con Firecrawl: ${cleanUrl}`);
      const response = await axios.post("https://api.firecrawl.dev/v1/scrape", {
        url: cleanUrl,
        formats: ["markdown"]
      }, {
        headers: {
          "Authorization": `Bearer ${firecrawlKey}`,
          "Content-Type": "application/json"
        },
        timeout: 20000
      });
      if (response.status === 200 && response.data && response.data.data && response.data.data.markdown) {
        return response.data.data.markdown;
      }
    } catch (err: any) {
      console.warn(`[Scraper-Bypass] Error en Firecrawl para ${cleanUrl}:`, err.message);
    }
  }

  // 4. FALLBACK: Jina Reader (r.jina.ai)
  try {
    console.log(`[Scraper-Bypass] Usando Jina Reader como fallback para: ${cleanUrl}`);
    const jinaUrl = `https://r.jina.ai/${encodeURIComponent(cleanUrl)}`;
    const response = await axios.get(jinaUrl, {
      timeout: 10000,
      headers: {
        "Accept": "text/plain",
        "X-Return-Format": "markdown"
      }
    });
    if (response.status === 200 && response.data) {
      return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
    }
  } catch (error: any) {
    console.warn(`[Scraper-Bypass] Falló el fallback de Jina Reader para ${cleanUrl}:`, error.message);
  }

  return "";
}

/**
 * ═════════════════════════════════════════════════════════════════════════════
 * JANIA — ADDENDUM v9: DETECTOR DE SEGMENTOS MULTI-PUBLICACIÓN DE 5 HEURÍSTICAS
 * ═════════════════════════════════════════════════════════════════════════════
 * Evalúa si un solo mensaje de WhatsApp contiene múltiples publicaciones de inmuebles
 * o múltiples requerimientos para dividirlos en N registros independientes en Supabase.
 */
export function evaluateMultiItemHeuristics(text: string): { isMultiItem: boolean; score: number; signals: string[] } {
  if (!text || text.length < 100) return { isMultiItem: false, score: 0, signals: [] };

  const signals: string[] = [];

  // H1: Encabezados repetidos de bloque (ej. "⬆️🏬ATL", "(🙏🏻)", "🚨VENTA", "🚨ARRIENDO", "🚨BUSCO")
  const h1HeaderMatches = text.match(/(?:[⬆️🏬🚨📌✨⭐👉1️⃣2️⃣3️⃣•]+|(?:\(🙏🏻\))|(?:ATL)|(?:\b(?:VENTA|ARRIENDO|BUSCO|SE VENDE|SE ARRIENDA|COMPRO)\b))/gi) || [];
  const h1RepeatedHeaders = h1HeaderMatches.length >= 3;
  if (h1RepeatedHeaders) signals.push("H1: Encabezados o emojis repetidos (3+)");

  // H2: Reinicio de numeración (ej. aparece "1." o "1️⃣" o "1)" después de un número mayor como 10., 15., 17.)
  let h2NumberReset = false;
  const numMatches = Array.from(text.matchAll(/(?:^|\n)\s*(\d{1,2})[\.\)\️⃣]/g));
  if (numMatches.length >= 2) {
    let maxSeen = 0;
    for (const m of numMatches) {
      const val = parseInt(m[1], 10);
      if (maxSeen >= 5 && val === 1) {
        h2NumberReset = true;
        break;
      }
      if (val > maxSeen) maxSeen = val;
    }
  }
  if (h2NumberReset) signals.push("H2: Reinicio de numeración (1. reaparece tras número > 5)");

  // H3: Múltiples enlaces públicos (2+ https://)
  const urlMatches = text.match(/https?:\/\/[^\s<"']+/gi) || [];
  if (urlMatches.length >= 2) signals.push(`H3: Múltiples URLs públicas (${urlMatches.length} enlaces)`);

  // H4: Repetición del patrón "VENTA/ARRIENDO/BUSCO [TIPO DE INMUEBLE]"
  const h4PatternMatches = text.match(/(?:\b(?:VENTA|SE VENDE|VENDO|ARRIENDO|SE ARRIENDA|BUSCO|COMPRO)\b\s+(?:APARTAMENTO|APTO|CASA|BODEGA|OFICINA|LOTE|PENTHOUSE|DÚPLEX|LOCAL))/gi) || [];
  if (h4PatternMatches.length >= 2) signals.push(`H4: Repetición de patrón de negocio+inmueble (${h4PatternMatches.length} veces)`);

  // H5: Separadores explícitos (---, ___, ===, ***) o reinicio de bloque en mayúsculas
  const h5Separators = /(?:\r?\n){1,}\s*(?:_{3,}|-{3,}|={3,}|\*{3,})\s*(?:\r?\n){1,}/.test(text);
  if (h5Separators) signals.push("H5: Separadores explícitos (---/___)");

  const score = signals.length;
  // Umbral Addendum v9: Se considera multi-item si al menos 2 heurísticas coinciden
  return {
    isMultiItem: score >= 2,
    score,
    signals
  };
}

function isAutonomousListingBlock(block: string): boolean {
  if (!block || block.length < 35) return false;
  const clean = block.toLowerCase().replace(/^[^\wáéíóúñ]+/i, "").trim();

  // 1. Intención de negocio o tipo de inmueble
  const hasIntentOrType = /\b(?:vendo|se vende|venta|arriendo|se arrienda|alquilo|se alquila|alquiler|arrendamiento|busco|se busca|compro|comprador|compradora|compran|requiero|requerimiento|necesito|solicito|permuto|venpermuto|apto|apartamento|casa|lote|bodega|oficina|local|finca|penthouse|dúplex|duplex|edificio|predio|terreno)\b/i.test(clean);
  if (!hasIntentOrType) return false;

  // 2. Datos comerciales o físicos sustantivos (precio, área, habitaciones, o barrio específico)
  const hasPrice = /\$|\b\d{1,3}(?:\.\d{3}){1,2}\b|\bmillones|\bmillon|\bmm\b|\bcanon\b|\bvr\b/i.test(clean);
  const hasSpecs = /\b\d+\s*(?:m2|mts|metros|hab|alcoba|baño|parqueadero|garaje)/i.test(clean);
  const hasLocation = /\b(?:en|barrio|sector|zona|calle|carrera|cra|clle)\s+[a-záéíóúñ]+/i.test(clean);

  return (hasPrice || hasSpecs) && (hasIntentOrType || hasLocation);
}

function isTrailerBlock(block: string): boolean {
  const textNoUrls = block.replace(/https?:\/\/[^\s]+/gi, "").trim();
  if (textNoUrls.length < 35) return true;
  const clean = textNoUrls.toLowerCase().replace(/^[^\wáéíóúñ]+/i, "").trim();

  const isTrailerWord = /^(?:contacto|info|galer[ií]a|fotos?|link|enlace|agendar|agenda|visitas?|escr[ií]beme|ll[aá]mame|whatsapp|asesor|broker|clienta|cliente|directa|directo|hag[aá]mos|hagamos|negocios|privado|inbox|dm)\b/i.test(clean);
  const hasStandaloneListingSpecs = (/\$|\b\d{1,3}(?:\.\d{3}){1,2}\b|\bmillones|\bmm\b/i.test(clean)) &&
    (/\b(?:apto|casa|lote|oficina|bodega|habitaci|alcoba|m2|mts)\b/i.test(clean));

  return isTrailerWord && !hasStandaloneListingSpecs;
}

function cleanAndMergeSubstantiveBlocks(rawList: string[]): string[] {
  const merged: string[] = [];
  for (const b of rawList) {
    const isTrailer = isTrailerBlock(b);
    if (isTrailer && merged.length > 0) {
      merged[merged.length - 1] += `\n\n${b}`;
    } else {
      merged.push(b);
    }
  }
  return merged.filter(b => b.trim().length >= 40);
}

export function splitMultiItemMessage(text: string): string[] {
  if (!text || text.length < 80) return [text];

  // 1. Delimitadores explícitos de corte (guiones largos, asteriscos repetidos, etc.)
  const delimiterSplit = text.split(/(?:\r?\n){1,}\s*(?:_{3,}|-{3,}|={3,}|\*{3,})\s*(?:\r?\n){1,}/);
  if (delimiterSplit.length >= 2) {
    const validBlocks = cleanAndMergeSubstantiveBlocks(delimiterSplit.map(b => b.trim()).filter(b => b.length >= 35));
    // Solo dividir si al menos 2 bloques representan publicaciones inmobiliarias autónomas
    const autonomousCount = validBlocks.filter(b => isAutonomousListingBlock(b)).length;
    if (validBlocks.length >= 2 && autonomousCount >= 2) {
      return validBlocks;
    }
  }

  // 2. Encabezados formales repetidos (Requerimientos, Inmuebles, Clientes, Búsquedas, Ofertas)
  const headerSplitRegex = /(?=(?:^|\n)\s*(?:🚨\s*\*?(?:REQUERIMIENTO|INMUEBLE|OFERTA|DEMANDA)\*?\s*🚨|\*?(?:REQUERIMIENTO|INMUEBLE|OFERTA|DEMANDA)\*?\s*[:\n]|\*?Cliente\*?\s*:\s*[A-ZÁÉÍÓÚÑ]|\*?(?:Cliente|Clienta|Comprador|Compradora|Varios clientes|Tengo cliente)\s+(?:compra|compran|busca|buscan|requiere|necesita|solicita)\b|\b(?:VENDO|SE VENDE|ARRIENDO|SE ARRIENDA|BUSCO|SE BUSCA)\s+(?:APARTAMENTO|APTO|CASA|BODEGA|OFICINA|LOTE|LOCAL|PENTHOUSE|DÚPLEX)\b|(?:^|\n)\s*(?:[1-9][\.\)\️⃣]|\([1-9]\))\s*(?:APARTAMENTO|APTO|CASA|BODEGA|OFICINA|LOTE|LOCAL|VENTA|ARRIENDO|BUSCO|SE VENDE)))/gi;
  const rawBlocks = cleanAndMergeSubstantiveBlocks(text.split(headerSplitRegex).map(b => b.trim()).filter(b => b.length >= 35));
  if (rawBlocks.length >= 2 && rawBlocks.filter(b => isAutonomousListingBlock(b)).length >= 2) {
    return rawBlocks;
  }

  // 3. Fallback por párrafos cuando hay múltiples declaraciones independientes
  const paragraphs = text.split(/(?:\r?\n){2,}/);
  if (paragraphs.length >= 3) {
    const blocks: string[] = [];
    let currentBlock = "";
    for (const p of paragraphs) {
      const cleanP = p.trim();
      if (!cleanP) continue;

      // Sanitizar URLs antes de analizar si es un nuevo item independiente
      const textWithoutUrls = cleanP.replace(/https?:\/\/[^\s]+/gi, "").replace(/[\r\n\t]+/g, " ").trim();

      // Si el párrafo es predominantemente enlaces, contacto o texto corto de referencia, JAMÁS es un nuevo item
      const isContactOrLinkOnly = !textWithoutUrls || textWithoutUrls.length < 35 ||
        /^(?:contacto|info|galer[ií]a|fotos?|m[aá]s\s+info|link|enlace|agendar|visitas?|escr[ií]beme|ll[aá]mame|whatsapp|asesor)\b/i.test(textWithoutUrls);

      const isNewItem = !isContactOrLinkOnly &&
        /(?:SE VENDE|VENDO|SE ARRIENDA|ARRIENDO|APARTAMENTO|APTO|CASA|BUSCO|SOLICITO|ATL|REQUERIMIENTO|CLIENTE|CLIENTA|COMPRADOR|VARIOS CLIENTES)\b/i.test(textWithoutUrls) &&
        (/\$|\b\d{3,}\b|\bm2\b|\bhab\b|\bbaños\b|\balcobas\b|\bmm\b|\bmillon/i.test(textWithoutUrls));

      if (currentBlock && isNewItem) {
        blocks.push(currentBlock.trim());
        currentBlock = cleanP;
      } else {
        currentBlock = currentBlock ? `${currentBlock}\n\n${cleanP}` : cleanP;
      }
    }
    if (currentBlock) blocks.push(currentBlock.trim());
    const validParagraphBlocks = cleanAndMergeSubstantiveBlocks(blocks);
    if (validParagraphBlocks.length >= 2 && validParagraphBlocks.filter(b => isAutonomousListingBlock(b)).length >= 2) {
      return validParagraphBlocks;
    }
  }

  // 4. Detección por saltos de línea simples cuando cada línea representa un requerimiento de cliente independiente
  const clientLines = text.split(/(?:\r?\n)+/).map(l => l.trim()).filter(Boolean);
  if (clientLines.length >= 2) {
    const multiClientItems = clientLines.filter(l =>
      /^(?:\*?(?:cliente|clienta|comprador|compradora|varios\s+clientes|tengo\s+cliente)\s+(?:compra|compran|busca|buscan|requiere|necesita|solicita)|(?:busco|buscan|se\s+busca)\s+(?:apto|apartamento|casa|oficina))\b/i.test(l) &&
      l.length >= 35
    );
    if (multiClientItems.length >= 2 && multiClientItems.length >= clientLines.length * 0.6) {
      return multiClientItems;
    }
  }

  return [text];
}

// Alias para retrocompatibilidad
export const splitMultiPropertyMessage = splitMultiItemMessage;

export function checkStrictOffTopic(text: string): { isOffTopic: boolean; reason?: string } {
  if (!text || text.trim() === '') return { isOffTopic: false };
  const clean = text.toLowerCase();

  // 1. Invitación a grupos o canales externos de WhatsApp / Telegram
  if (clean.includes('chat.whatsapp.com/') || clean.includes('whatsapp.com/channel/') || /\b(?:t\.me|telegram\.me)\//i.test(clean)) {
    const isOfficialVecyLink =
      clean.includes('fzpr8ha78pwi7egrmrfhc6') ||
      clean.includes('kph8ty80idk5c7pm87r1ae') ||
      clean.includes('ltismpxgug1fxbvohdjqcm') ||
      clean.includes('ltismpxgug1fxbvohdjqcm') ||
      clean.includes('0029vb5iyuycmy0a94zqti1b');
    if (!isOfficialVecyLink) {
      return { isOffTopic: true, reason: 'enlaces de invitación a grupos o canales externos' };
    }
  }

  // 2. Política partidista / Proselitismo (blindado contra topónimos como Rafael Uribe Uribe, Mesa de los Santos, Parque Jaime Duque, Ecopetrol y apellidos en fichas reales)
  const textForPolitics = clean
    .replace(
      /\b(?:rafael\s+uribe(?:\s+uribe)?|localidad\s+(?:de\s+)?rafael\s+uribe(?:\s+uribe)?|barrio\s+uribe(?:\s+uribe)?|sector\s+uribe|municipio\s+(?:de\s+)?uribe|uribe\s*[-,]?\s*meta|av(?:enida|\.)?\s+(?:rafael\s+)?uribe|mesa\s+de\s+los\s+santos|los\s+santos|eduardo\s+santos|todos\s+los\s+santos|parque\s+jaime\s+duque|jaime\s+duque|ecopetrol|petrobras|petroqu[ií]mic\w*|petroler\w*|petr[oó]leo)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  const explicitProselitismRegex =
    /\b(?:vota\s+por|votemos\s+por|partido\s+pol[ií]tico|campa[ñn]a\s+pol[ií]tica|candidato\s+a\s+la\s+alcald[ií]a|candidato\s+al\s+concejo|candidato\s+presidencial|elecciones\s+presidenciales|consulta\s+popular|plebiscito|proselitismo|uribista|petrista|izquierdista|derechista|fuera\s+petro|abajo\s+petro|viva\s+petro|viva\s+uribe)\b/i;

  if (explicitProselitismRegex.test(textForPolitics)) {
    return { isOffTopic: true, reason: 'temas políticos o proselitismo' };
  }

  if (!hasStrongRealEstateListingSignals(clean)) {
    const politicalLeaderFullNameRegex =
      /\b(?:gustavo\s+petro|[aá]lvaro\s+uribe|iv[aá]n\s+duque|juan\s+manuel\s+santos|rodolfo\s+hern[aá]ndez|fico\s+guti[eé]rrez|claudia\s+l[oó]pez)\b/i;
    const surnameInPoliticalContext =
      /\b(?:petro|uribe|duque|santos)\b/i.test(textForPolitics) &&
      /\b(?:presidente|expresidente|gobierno|congreso|senado|c[aá]mara\s+de\s+representantes|pol[ií]tic[ao]s?|votaciones|votar|voto|elecciones|reforma|corrupci[oó]n|izquierda|derecha|marcha|paro\s+nacional|ministro)\b/i.test(
        textForPolitics
      );
    const pureElectoralDebateRegex =
      /\b(?:votaciones|c[aá]mara\s+de\s+representantes|senado\s+de\s+la\s+rep[úu]blica)\b/i;

    if (
      politicalLeaderFullNameRegex.test(textForPolitics) ||
      surnameInPoliticalContext ||
      pureElectoralDebateRegex.test(textForPolitics)
    ) {
      return { isOffTopic: true, reason: 'temas políticos o proselitismo' };
    }
  }

  // 3. Religión / Cadenas de oración
  const religiousKeywords = [
    'cadena de oración', 'cadena de oracion', 'reenvía este mensaje a 10', 'reenvia este mensaje a 10',
    'si amas a dios comparte', 'salmo del día', 'versículo del día', 'evangelio de hoy', 'culto de sanación'
  ];
  if (religiousKeywords.some(kw => clean.includes(kw))) {
    return { isOffTopic: true, reason: 'cadenas religiosas o cultos' };
  }

  // 4. Esquemas piramidales / Cursos de trading / Cripto spam / Apuestas / Catálogos / Ventas ajenas a bienes raíces
  const spamKeywords = [
    'gana dinero desde casa', 'trabaja 2 horas al día', 'trading automático', 'bot de trading',
    'inversión forex', 'libertad financiera con binance', 'curso de trading', 'ingresos pasivos en dólares',
    'esquema multinivel', 'red de mercadeo', 'inversión con rentabilidad del 20%', 'venta de cursos',
    'betplay', 'apuestas deportivas', 'casino online', 'gran rifa', 'compra tu boleta para la rifa',
    'catálogo natura', 'catalogo natura', 'catálogo yanbal', 'catalogo yanbal', 'herbalife', 'omnilife'
  ];
  if (spamKeywords.some(kw => clean.includes(kw))) {
    return { isOffTopic: true, reason: 'publicidad no autorizada, apuestas, venta de cursos o spam' };
  }

  // 4.1 Invitación a canales, transmisiones Zoom/Meet o redes sociales externas (protegiendo redes y enlaces oficiales VECY)
  const isOfficialVecyDomainOrHandle =
    clean.includes('vecybienesraices') ||
    clean.includes('vecygroup.com') ||
    clean.includes('fzpr8ha78pwi7egrmrfhc6') ||
    clean.includes('kph8ty80idk5c7pm87r1ae') ||
    clean.includes('ltismpxgug1fxbvohdjqcm') ||
    clean.includes('ltismpxgug1fxbvohdjqcm') ||
    clean.includes('0029vb5iyuycmy0a94zqti1b');

  if (
    /\b(?:discord\.gg|discord\.com\/invite)\//i.test(clean) ||
    /\b(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|streamyard\.com)\//i.test(clean) ||
    /\b(?:transmisi[oó]n\s+en\s+vivo|link\s+de\s+(?:zoom|meet|teams)|sala\s+de\s+zoom|reuni[oó]n\s+por\s+(?:zoom|meet)|[uú]nete\s+a\s+(?:mi|nuestro)\s+(?:grupo|canal)|te\s+invito\s+a\s+(?:mi|nuestro)\s+(?:grupo|canal))\b/i.test(clean)
  ) {
    return { isOffTopic: true, reason: 'invitaciones a otros grupos, canales o transmisiones Zoom/Meet externas' };
  }

  if (
    !isOfficialVecyDomainOrHandle &&
    (/(?:instagram\.com\/|facebook\.com\/|fb\.com\/|tiktok\.com\/|youtube\.com\/(?:@|channel\/|c\/)|linkedin\.com\/(?:in|company)\/|threads\.net\/|kwai\.com\/|linktr\.ee\/)/i.test(clean) ||
      /\b(?:s[ií]gueme\s+en\s+(?:instagram|facebook|tiktok|youtube|redes)|s[ií]guenos\s+en\s+(?:instagram|facebook|tiktok|youtube|nuestras\s+redes)|suscr[ií]bete\s+a\s+(?:mi|nuestro)\s+canal)\b/i.test(clean))
  ) {
    return { isOffTopic: true, reason: 'invitaciones a redes sociales externas' };
  }

  const hasRealEstateAnchor = /\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|hotel|caba[ñn]a|loft|apartaestudio|penthouse|inmueble|propiedad|predio|terreno|arriendo|venta|permuta|canon|m2|metro|inmobiliari[ao]?|vecy|jania|predial|chip|idu|aval[uú]o|acm|pot|sinupot|ley\s*820|ley\s*675|propiedad\s+horizontal|tradici[oó]n\s+y\s+libertad|ctl|promesa\s+de\s+compraventa|escritura|corretaje|hipotec|leasing\s+habitacional)\b/i.test(clean);
  if (
    !hasRealEstateAnchor &&
    /\b(?:vendo\s+(?:ropa|zapatos|tenis|perfumes|celulares|iphone|samsung|moto|carro|camioneta|empanadas|tamales|nevera|lavadora|sof[aá]|muebles?|comedor|cama|colch[oó]n|televisor|tv|computador|port[aá]til|bicicleta|perro|gato|cachorros?|boletas?)|catalogo\s+de\s+ropa|recargas\s+de\s+diamantes|adopci[oó]n\s+de\s+(?:perros?|gatos?|mascotas?)|rifa\s+de|vaki\.co|ay[uú]danos\s+con\s+una\s+donaci[oó]n|se\s+necesita\s+(?:conductor|domiciliario|mesero|cocinero|cajero|vigilante|empleada\s+dom[eé]stica))\b/i.test(clean)
  ) {
    return { isOffTopic: true, reason: 'comercio, donaciones o anuncios ajenos al sector inmobiliario' };
  }

  if (
    !hasRealEstateAnchor &&
    !hasStrongRealEstateListingSignals(clean) &&
    clean.length >= 25 &&
    /\b(?:hor[oó]scopo\s+(?:de\s+hoy|diario|semanal)|polla\s+deportiva|quiniela\s+deportiva|pron[oó]stico(?:s)?\s+(?:de\s+f[uú]tbol|deportivos?)|chiste\s+(?:del\s+d[ií]a|buen[ií]simo)|condolencias\s+a\s+la\s+familia|en\s+paz\s+descanse|descansa\s+en\s+paz|misa\s+de\s+exequias|velaci[oó]n\s+en\s+la\s+funeraria)\b/i.test(clean)
  ) {
    return { isOffTopic: true, reason: 'cadenas de entretenimiento, notas personales o mensajes ajenos al sector inmobiliario' };
  }

  // 4.2 Autopromoción explícita de servicios externos / marketing digital cuando no describe un inmueble en oferta o demanda
  if (
    !hasStrongRealEstateListingSignals(clean) &&
    /\b(?:agencia\s+de\s+marketing|community\s+manager|tr[aá]fico\s+pago|pauta\s+(?:en\s+)?(?:meta|facebook|instagram|tiktok)|generamos\s+leads|ofrezco\s+mis\s+servicios\s+de|prestamos\s+servicios\s+de\s+(?:dise[ñn]o|marketing|pauta|publicidad|remodelaci[oó]n|mudanza|seguros)|pr[eé]stamos?\s+(?:por\s+libranza|sin\s+codeudor|gota\s+a\s+gota))\b/i.test(clean)
  ) {
    return { isOffTopic: true, reason: 'autopromoción de servicios, marketing o publicidad externa' };
  }

  // 5. Commodities, minería, comercio exterior (carbón/FOB/CIF) y tareas o consultas ajenas a bienes raíces
  if (!hasStrongRealEstateListingSignals(clean) && !hasRealEstateAnchor) {
    const commodityOrMiningRegex =
      /\b(?:carb[oó]n(?:\s+(?:t[eé]rmico|metal[uú]rgico|tipo\s+[a-z0-9]|mineral|coque))?|loi\s+(?:de\s+)?(?:compra\s+de\s+)?carb[oó]n|toneladas?\s+m[eé]tricas?|puesto\s+en\s+(?:puerto|despacho)|boca\s+de\s+mina|\bfob\b|\bcif\b|\bbtu\b|kilocalor[ií]as|cenizas?\s*(?:y|,)?\s*humedad|lingotes?\s+de\s+oro|oro\s+en\s+barras|concentrado\s+de\s+cobre|exportaci[oó]n\s+de\s+(?:carb[oó]n|caf[eé]|petr[oó]leo|az[uú]car|oro)|mineral\s+de\s+hierro)\b/i;
    if (commodityOrMiningRegex.test(clean)) {
      return {
        isOffTopic: true,
        reason: 'comercio de carbón, minería, commodities o exportación ajeno a bienes raíces',
      };
    }

    const nonRealEstateServiceRegex =
      /\b(?:receta\s+de\s+(?:cocina|torta|arroz)|tarea\s+de\s+(?:matem[aá]ticas|historia|biolog[ií]a|qu[ií]mica|f[ií]sica|ingl[eé]s)|c[oó]digo\s+en\s+(?:python|javascript|java|c\+\+|php)|macro\s+de\s+excel|diagn[oó]stico\s+m[eé]dico|qu[eé]\s+medicamento\s+tomo)\b/i;
    if (nonRealEstateServiceRegex.test(clean)) {
      return {
        isOffTopic: true,
        reason: 'consulta académica, médica o técnica ajena al sector inmobiliario',
      };
    }
  }

  return { isOffTopic: false };
}

/**
 * Guardarraíl anti-abuso para canales conversacionales (DM WhatsApp y Chat Web) a costo $0 COP:
 * bloquea temas ajenos al sector inmobiliario incluso si el usuario insiste en turnos cortos
 * tras haber introducido carbón, minería o comercio exterior en los mensajes previos.
 */
export function checkNonRealEstatePrivateAbuse(
  text: string,
  options?: { recentHistoryText?: string },
): { isOffTopic: boolean; reason?: string } {
  const direct = checkStrictOffTopic(text);
  if (direct.isOffTopic) return direct;

  const clean = String(text || "").trim();
  const hasRealEstateAnchor =
    /\b(?:apartamento|apto|casa|finca|lote|bodega|local|oficina|consultorio|edificio|hotel|inmueble|propiedad|predio|terreno|arriendo|venta|permuta|canon|m2|metro|inmobiliari[ao]?|vecy|jania|predial|chip|idu|aval[uú]o|acm|pot|ctl|promesa|escritura|corretaje|hipotec)\b/i.test(
      clean,
    );
  if (hasRealEstateAnchor) {
    return { isOffTopic: false };
  }

  const recent = String(options?.recentHistoryText || "").trim();
  if (!recent) return { isOffTopic: false };

  const recentHadCommodityOrOffTopic =
    /\b(?:carb[oó]n|toneladas?\s+m[eé]tricas?|\bfob\b|\bcif\b|\bbtu\b|boca\s+de\s+mina|loi.*carb[oó]n|comercio\s+de\s+carb[oó]n|solo\s+bienes\s+ra[ií]ces)\b/i.test(
      recent,
    );
  const isShortFollowUpOrDoc =
    clean.length <= 220 &&
    (/^(?:s[ií]|ok|dale|claro|es\s+fob|puesto\s+en|puerto\s+de|de\s+nuevo|porfa|lee|rev[ií]sala)/i.test(clean) ||
      /\[(?:Documento|Fotograf[ií]a)/i.test(clean) ||
      /\b(?:puerto|buque|tonelada|mineral|loi|intenci[oó]n\s+de\s+compra|comprador|vendedor)\b/i.test(clean));

  if (recentHadCommodityOrOffTopic && isShortFollowUpOrDoc) {
    return {
      isOffTopic: true,
      reason: 'seguimiento sobre carbón, minería o comercio exterior ajeno a bienes raíces',
    };
  }

  return { isOffTopic: false };
}

/**
 * Respuesta breve, cordial y firme ($0 COP) cuando alguien intenta usar a JanIA fuera de Bienes Raíces.
 */
export function buildNonRealEstateBoundaryReply(reason?: string, userName?: string): string {
  const firstName = String(userName || "").trim().split(/\s+/)[0];
  const greeting = firstName && !/^\d+$/.test(firstName) ? `Hola, ${firstName}. ` : "";
  const detail = reason ? ` (${reason})` : "";

  return (
    `${greeting}Con mucho respeto te aclaro que *JanIA* y el ecosistema *VECY BIENES RAÍCES* atendemos EXCLUSIVAMENTE asuntos del *sector inmobiliario en Colombia* 🏠🇨🇴; no redactamos ni auditamos contratos o trámites ajenos a finca raíz${detail}.\n\n` +
    `Con todo gusto te ayudo de inmediato si necesitas publicar o buscar inmuebles, revisar un Certificado de Tradición y Libertad (CTL), liquidar Predial/IDU, calcular un estudio de mercado (ACM), proyectar gastos notariales o redactar contratos inmobiliarios en 👉 https://vecygroup.com 🤝✨.`
  );
}
