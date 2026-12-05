/**
 * VECY NETWORK — BIBLIOTECA OFICIAL DE TUTORIALES INTERACTIVOS PASO A PASO ($0 COP — v34.61)
 * Módulo isomórfico compartido entre WhatsApp DM, Grupo 2 Consultorio y Chat Web (vecygroup.com/jania).
 */

export type InteractiveTutorialId =
  | "firma_electronica"
  | "ctl_snr"
  | "chip_ideca"
  | "predial_idu"
  | "marca_blanca_flyers"
  | "publicar_match"
  | "indice_tutoriales";

export interface InteractiveTutorialItem {
  id: Exclude<InteractiveTutorialId, "indice_tutoriales">;
  shortLabel: string;
  title: string;
  summary: string;
  officialLinks: string[];
  steps: string[];
  tip: string;
  promptTrigger: string;
}

export const INTERACTIVE_TUTORIALS_CATALOG: InteractiveTutorialItem[] = [
  {
    id: "firma_electronica",
    shortLabel: "Firma Electrónica AND",
    title: "Firma Electrónica Gratuita Oficial (AND — Decreto 620/2020 y Ley 527/1999)",
    summary:
      "Firma contratos de arrendamiento, promesas de compraventa, corretaje o cartas legales gratis y con plena validez probatoria en Colombia.",
    officialLinks: ["https://autenticaciondigital.and.gov.co/"],
    steps: [
      "Ingresa a la plataforma oficial gratuita de la Agencia Nacional Digital: https://autenticaciondigital.and.gov.co/",
      "Inicia sesión o regístrate con tus datos personales y selecciona la opción 'Firmar documento electrónicamente'.",
      "Escribe el asunto y el motivo de la firma (ej. Contrato de Arrendamiento o Promesa de Compraventa).",
      "Carga tu archivo PDF (máximo 10 MB y sin contraseña de apertura).",
      "Confirma con el código OTP enviado a tu correo o celular y descarga el PDF firmado antes de 15 días (también puedes validar firmas de terceros allí mismo).",
    ],
    tip: "Si necesitas primero la minuta lista en PDF para firmarla, pídemela aquí mismo y te la genero en segundos.",
    promptTrigger: "Tutorial paso a paso de firma electrónica gratuita en Autenticación Digital",
  },
  {
    id: "ctl_snr",
    shortLabel: "Descargar CTL (SNR)",
    title: "Cómo Descargar el Certificado de Tradición y Libertad (CTL) en Línea (SNR)",
    summary:
      "Obtén el historial jurídico actualizado del inmueble para revisar propietarios, hipotecas, embargos y falsa tradición.",
    officialLinks: ["https://certificados.supernotariado.gov.co/"],
    steps: [
      "Ingresa al portal oficial de la Superintendencia de Notariado y Registro: https://certificados.supernotariado.gov.co/",
      "Selecciona 'Certificado de Tradición' e indica el Círculo Registral (ciudad/oficina de registro) y el Número de Matrícula Inmobiliaria.",
      "Verifica los datos previos de identificación del predio antes de pagar.",
      "Realiza el pago en línea por PSE o tarjeta débito/crédito con la tarifa oficial vigente.",
      "Descarga de inmediato el archivo PDF oficial (PIN y código de verificación incluidos).",
    ],
    tip: "Apenas descargues el PDF del CTL, envíamelo por este mismo chat para realizarte el Estudio de Títulos SNR (10 a 20 años) al instante.",
    promptTrigger: "Tutorial paso a paso de cómo descargar el CTL Certificado de Tradición en línea en SNR",
  },
  {
    id: "chip_ideca",
    shortLabel: "Consultar CHIP (IDECA)",
    title: "Cómo Consultar el Código CHIP Catastral en IDECA / Catastro Bogotá",
    summary:
      "Encuentra el código CHIP (ej. AAA0123ABCD) usando la dirección o matrícula para consultar Predial, IDU y norma urbana.",
    officialLinks: [
      "https://mapas.bogota.gov.co/",
      "https://catastroenlinea.catastrobogota.gov.co/",
    ],
    steps: [
      "Ingresa a Mapas Bogotá (IDECA): https://mapas.bogota.gov.co/ o a Catastro en Línea: https://catastroenlinea.catastrobogota.gov.co/",
      "Usa el buscador superior escribiendo la dirección oficial exacta del inmueble (ej. KR 14A # 127 - 65) o la matrícula inmobiliaria.",
      "Haz clic sobre el predio en el mapa y abre la ficha catastral / información del lote o unidad.",
      "Copia el código CHIP de 11 caracteres alfanuméricos que inicia por AAA (ejemplo: AAA0045XYZW).",
      "Si estás en propiedad horizontal (edificio o conjunto), confirma que corresponda a tu apartamento/garaje/depósito específico.",
    ],
    tip: "Con ese CHIP AAA... y la cédula o NIT del propietario, escríbeme 'Predial CHIP AAA...' o 'IDU CHIP AAA...' y consulto por ti.",
    promptTrigger: "Tutorial paso a paso de cómo consultar el código CHIP catastral en IDECA Bogotá",
  },
  {
    id: "predial_idu",
    shortLabel: "Predial e IDU Bogotá",
    title: "Guía de Impuesto Predial Bogotá (SHD) y Paz y Salvo IDU Valorización",
    summary:
      "Consulta el estado de pago del Predial en la Secretaría de Hacienda y verifica valorizaciones vigentes ante el IDU.",
    officialLinks: [
      "https://oficinavirtual.shd.gov.co/",
      "https://www.idu.gov.co/",
    ],
    steps: [
      "Ten a la mano el código CHIP del inmueble (AAA...) y el número de cédula o NIT del propietario.",
      "Para el Impuesto Predial Bogotá, puedes ingresar a la Oficina Virtual SHD (https://oficinavirtual.shd.gov.co/) o enviarme directamente aquí: 'Predial CHIP [código] cédula [número]'.",
      "Para el Certificado de Paz y Salvo de Valorización IDU, ingresa al portal del IDU (https://www.idu.gov.co/) o escríbeme: 'IDU CHIP [código]'.",
      "En el Chat Web (vecygroup.com/jania), si el portal estatal tarda más de 8 segundos recibirás un radicado TRM-... con barra de progreso automática y botón de descarga PDF apenas termine.",
      "Verifica que ambos documentos estén al día antes de firmar promesa de compraventa o escritura en notaría.",
    ],
    tip: "Recuerda que también atiendo consultas de predial e IDU desde WhatsApp (+57 319 291 9978) sin costo adicional.",
    promptTrigger: "Tutorial paso a paso de cómo sacar el Predial y Paz y Salvo IDU en Bogotá",
  },
  {
    id: "marca_blanca_flyers",
    shortLabel: "Marca Blanca y Flyers",
    title: "Cómo Usar Fichas Marca Blanca Cero Rastro, Brochure A4 y Flyers con 1–4 Fotos Reales",
    summary:
      "Comparte fichas limpias con tus clientes sin exponer teléfonos de otras puntas y crea flyers HD 1080×1080 con tus propias fotos.",
    officialLinks: ["https://vecygroup.com/", "https://vecygroup.com/jania"],
    steps: [
      "Abre cualquier inmueble en https://vecygroup.com/ y usa 'Compartir Ficha Marca Blanca' (/ficha/:id?mode=neutral) para enviar a tu cliente un enlace limpio Cero Rastro.",
      "Desde la misma ficha técnica puedes descargar o imprimir el Brochure Técnico A4 PDF Ejecutivo listo para presentar en reuniones o WhatsApp.",
      "Para crear un flyer publicitario con fotos reales del inmueble, sube de 1 a 4 fotos en nuestro WhatsApp (+57 319 291 9978) o con el botón '+' del Chat Web.",
      "Envía las fotos junto con titular, barrio/ciudad, área, habitaciones/baños y precio (ej. 'Hazme un flyer de este apto en Cedritos 95 m² 3 alcobas $480M').",
      "Si lo necesitas con tu propia marca y teléfono (cero referencias a VECY), añade 'en marca blanca para [Tu Inmobiliaria] contacto [tu celular]'.",
    ],
    tip: "Todas las piezas creativas 1080×1080 se generan a $0 COP en segundos y quedan listas para publicar en Instagram, WhatsApp o Facebook.",
    promptTrigger: "Tutorial paso a paso de cómo usar fichas marca blanca, brochure A4 y flyers con fotos reales",
  },
  {
    id: "publicar_match",
    shortLabel: "Publicar y MATCH #M...",
    title: "Cómo Publicar para Activar el Motor MATCH (85%–100%) y Gestionar Códigos #M...",
    summary:
      "Aprende qué exige nuestro algoritmo de cruce exacto, dónde publicar ofertas/demandas y cómo conectar puntas con los códigos #M...",
    officialLinks: [
      "https://vecygroup.com/",
      "https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6",
      "https://wa.me/573166569719",
    ],
    steps: [
      "Publica por nuestro portal (https://vecygroup.com/), por el Grupo 1 Oficial (https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6) o directamente aquí en chat privado.",
      "Incluye siempre los datos obligatorios de nuestro motor: tipo de negocio (venta/arriendo/permuta/opción de compra), tipo de inmueble, ciudad y barrio exacto, precio o presupuesto máximo, área total y especificaciones físicas.",
      "Ten presente las reglas del algoritmo MATCH (85%–100%): las alcobas deben coincidir 1=1 (salvo rango explícito), el área ofertada debe ser >= a la mínima buscada, y baños/garajes >= al mínimo solicitado (vigencia 15 días + actualizaciones).",
      "Cuando exista cruce >= 85%, JanIA te entregará únicamente los códigos confidenciales del MATCH (#M...) sin revelar teléfonos ni contactos externos para proteger ambas puntas.",
      "Para gestionar tus códigos #M... y concretar visita/cierre, escribe o llama a Jani Alves o Eduardo Rivera al +57 316 656 9719 dándoles esos códigos para ubicarlos en la Bandeja de Coincidencias y hacer la conexión segura.",
    ],
    tip: "En operaciones colaborativas VECY opera el esquema 40/20/40 (40% captador, 40% colocador, 20% mesa VECY), y también puedes elegir 50/50.",
    promptTrigger: "Tutorial paso a paso de cómo publicar bien para activar el Match y gestionar los códigos #M",
  },
];

/**
 * Detecta con precisión si el mensaje solicita uno de los tutoriales paso a paso o el menú general.
 * Evita secuestrar consultas reales que ya incluyen CHIP, matrícula/CTL, cédula, radicado TRM o diseño de flyer.
 */
export function detectInteractiveTutorialRequest(text: string): InteractiveTutorialId | null {
  const raw = String(text || "").trim();
  if (!raw || raw.length < 6) return null;
  const lower = raw.toLowerCase();

  // Guardas anti-secuestro de trámites reales o generación directa de piezas/documentos
  if (/\bAAA\d{4}[A-Z0-9]{2,5}\b/i.test(raw)) return null;
  if (/\bTRM-[A-Z0-9]{6}\b/i.test(raw)) return null;
  if (/anotaci[oó]n\s*#|folio\s+de\s+matr[ií]cula\s*[:#]?\s*\d{2,3}-\d{4,}/i.test(raw)) return null;
  if (/\b\d{7,11}\b/.test(raw) && /\b(?:c[eé]dula|cc|ce|nit|predial|idu|antecedentes|adres|rues)\b/i.test(lower)) {
    return null;
  }
  if (
    /\b(?:crea(?:me)?|dise[ñn]a(?:me)?|genera(?:me)?|hazme|elabora(?:me)?|ármame)\s+(?:una?\s+)?(?:imagen|flyer|flayer|banner|post|infograf[ií]a|minuta|contrato|carta)\b/i.test(
      lower,
    )
  ) {
    return null;
  }

  const hasExplicitTutorialMenu =
    /\b(?:ver\s+(?:los\s+)?tutoriales|qu[eé]\s+tutoriales|lista\s+de\s+tutoriales|biblioteca\s+de\s+tutoriales|gu[ií]as\s+paso\s+a\s+paso|tutoriales\s+(?:disponibles|de\s+vecy|paso\s+a\s+paso)|^tutoriales$)\b/i.test(
      lower,
    );

  const hasGuideIntent =
    hasExplicitTutorialMenu ||
    /\b(?:tutorial(?:es)?|gu[ií]a(?:\s+paso\s+a\s+paso)?|paso\s+a\s+paso|ens[eé][ñn]a(?:me)?|expl[ií]ca(?:me)?\s+c[oó]mo|c[oó]mo\s+(?:se\s+)?(?:hace|hago|saco|sacar|descargo|descargar|consulto|consultar|obtengo|obtener|busco|buscar|encuentro|encontrar|firmo|firmar|publico|publicar|uso|usar|activo|activar|gestiono|gestionar)|d[oó]nde\s+(?:se\s+)?(?:saca|saco|descarga|descargo|consulta|consulto|busca|busco|encuentra|encuentro|firma|firmo))\b/i.test(
      lower,
    );

  if (!hasGuideIntent) return null;

  if (/\b(?:firma\s+electr[oó]nica|autenticaci[oó]n\s+digital|firmar\s+(?:un\s+)?(?:pdf|documento|contrato)\s+electr[oó]nicamente)\b/i.test(lower)) {
    return "firma_electronica";
  }
  if (/\b(?:ctl|certificado\s+de\s+tradici[oó]n(?:\s+y\s+libertad)?|supernotariado|snr)\b/i.test(lower)) {
    return "ctl_snr";
  }
  if (/\b(?:chip(?:\s+catastral)?|ideca|catastro\s+(?:bogot[aá]|en\s+l[ií]nea))\b/i.test(lower)) {
    return "chip_ideca";
  }
  if (/\b(?:predial|shd|oficina\s+virtual\s+shd|valorizaci[oó]n|paz\s+y\s+salvo\s+idu|idu)\b/i.test(lower)) {
    return "predial_idu";
  }
  if (/\b(?:marca\s+blanca|cero\s+rastro|brochure\s*a4|flyer(?:s)?\s+(?:con\s+)?fotos\s+reales|ficha\s+neutra)\b/i.test(lower)) {
    return "marca_blanca_flyers";
  }
  if (/\b(?:publicar|activar\s+(?:el\s+)?match|motor\s+match|c[oó]digos?\s+(?:del\s+|de\s+)?match|#m|40\/20\/40)\b/i.test(lower)) {
    return "publicar_match";
  }
  if (hasExplicitTutorialMenu) {
    return "indice_tutoriales";
  }

  return null;
}

/**
 * Formatea un tutorial específico (o el índice completo de 6 guías) listo para WhatsApp y Chat Web.
 */
export function formatInteractiveTutorialReply(
  id: InteractiveTutorialId,
  displayName?: string,
): string {
  const saludoNombre = displayName ? `, ${displayName}` : "";

  if (id === "indice_tutoriales") {
    const listLines = INTERACTIVE_TUTORIALS_CATALOG.map(
      (item, idx) => `${idx + 1}️⃣ *${item.shortLabel}:* ${item.summary}\n   💬 Escríbeme: _"${item.promptTrigger}"_`,
    );
    return (
      `📚 *BIBLIOTECA DE TUTORIALES PASO A PASO VECY (${INTERACTIVE_TUTORIALS_CATALOG.length} Guías Oficiales)*\n\n` +
      `¡Con gusto${saludoNombre}! Aquí tienes las guías prácticas que más usan nuestros colegas y clientes:\n\n` +
      `${listLines.join("\n\n")}\n\n` +
      `✨ Dime el nombre o número de la guía que necesitas y te entrego el paso a paso completo al instante.`
    );
  }

  const item = INTERACTIVE_TUTORIALS_CATALOG.find((t) => t.id === id) || INTERACTIVE_TUTORIALS_CATALOG[0];
  const stepsFormatted = item.steps.map((step, i) => `${i + 1}. ${step}`).join("\n");
  const linksFormatted = item.officialLinks.map((u) => `🔗 ${u}`).join("\n");

  return (
    `📘 *TUTORIAL VECY: ${item.title}*\n` +
    `${item.summary}\n\n` +
    `🧭 *Paso a paso:*\n` +
    `${stepsFormatted}\n\n` +
    `🌐 *Enlaces oficiales:*\n` +
    `${linksFormatted}\n\n` +
    `💡 *Consejo de JanIA${saludoNombre}:* ${item.tip}\n` +
    `📲 ¿Necesitas acompañamiento comercial o validación personalizada? Escríbele a *Jani Alves o Eduardo Rivera* al *+57 316 656 9719*.`
  );
}
