import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { getDb } from "../../db";
import {
  CHANNEL_PROMO_TEXT,
  GROUP1_VITRINA_ANNOUNCEMENT_TEXT,
  GROUP1_VITRINA_POLL,
  GROUP2_PROMO_TEXT,
  GROUP3_PROMO_TEXT,
  VECY_FALLBACK_NEWSLETTER_JID,
  VECY_OFFICIAL_CHANNEL_LINK,
} from "./group1VitrinaCampaignService";

const EVOLUTION_SERIES_SESSION_KEY = "vecy_evolution_series_10_v1";

export type SeriesSlot = "morning" | "evening";
type EvolutionTargetRole = "canal" | "grupo1" | "grupo2" | "grupo3";

function getChapterPollTargets(chapter: number): readonly EvolutionTargetRole[] {
  return chapter === 10 ? ["canal", "grupo1"] : ["grupo1", "grupo2", "grupo3"];
}

export interface EvolutionChapterDef {
  chapter: number;
  dayOfWeek: 1 | 2 | 3 | 4 | 5;
  dayLabel: string;
  slot: SeriesSlot;
  timeLabel: string;
  title: string;
  mediaType: "image" | "video";
  mediaPath: string;
  publicUrl: string;
  introImage?: { mediaPath: string; publicUrl: string };
  channelFullText: string;
  groupPreambleText: string;
  groupPoll: {
    question: string;
    options: readonly string[];
    selectableCount: 1;
  };
  perGroupOverride?: {
    grupo1?: string;
    grupo2?: string;
    grupo3?: string;
  };
}

export const EVOLUTION_SERIES_CHAPTERS: EvolutionChapterDef[] = [
  {
    chapter: 1,
    dayOfWeek: 1,
    dayLabel: "Lunes",
    slot: "morning",
    timeLabel: "10:15 a. m.",
    title: "El Armagedón Evolutivo: ¿Dinosaurios Inmobiliarios?",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap01-armagedon-evolutivo.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap01-armagedon-evolutivo.jpg",
    channelFullText: `🦖⚡ *CAPÍTULO 1 — EL ARMAGEDÓN EVOLUTIVO: ¿DINOSAURIOS INMOBILIARIOS?*

Durante décadas, el sector inmobiliario colombiano ha dependido de portales y CRMs tradicionales que cobran sumas altas por hacer siempre lo mismo: subir fichas a mano, esperar en listas saturadas de spam y buscar manualmente en cientos de mensajes sin ayuda de Inteligencia Artificial.

Hoy iniciamos una serie especial de *10 capítulos* (mañana y noche, de lunes a viernes) para contarte *pasito a pasito* quiénes somos y por qué llega *VECY — La Evolución Inevitable* 🚀

✅ *Qué cambia con VECY frente al modelo antiguo:*
• Adiós a los buscadores ciegos y desactualizados: entra la *Inteligencia Artificial JanIA*.
• Adiós a ocultar información y saltar puntas: llegan las reglas claras y trazables.
• Adiós a pagar caro sin resultados: llega un ecosistema colaborativo vivo 24/7.

📖 Lee nuestra historia completa aquí: https://vecygroup.com/historia
🌙 *Hoy a las 7:15 p. m.* te contamos el *Capítulo 2*: los 8 años reales detrás de este proyecto.`,
    groupPreambleText: `@todos

🦖⚡ *CAPÍTULO 1: EL ARMAGEDÓN EVOLUTIVO INMOBILIARIO*

¿Hasta cuándo pagar fortunas en portales y CRMs antiguos con buscadores manuales ciegos, anuncios viejos y cero Inteligencia Artificial? 🚀

Desde hoy y hasta el viernes te vamos a contar *pasito a pasito* en *10 capítulos* cómo funciona *VECY — La Evolución Inevitable* y cómo puedes cerrar más negocios con *JanIA (IA)* 24/7.

📖 Lee el capítulo completo en nuestro Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}
🌐 Historia VECY: https://vecygroup.com/historia

👇 *Cuéntanos en la encuesta qué te frena más hoy:*`,
    groupPoll: {
      question: "¿Qué te frena más hoy en los portales y CRMs de siempre? 👇",
      options: [
        "💸 Portales caros que traen pocos cierres",
        "⏳ Buscar cruces a mano entre tantos chats",
        "⚠️ Informalidad o miedo a que salten mi punta",
        "🚀 Quiero conocer cómo lo resuelve VECY",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 2,
    dayOfWeek: 1,
    dayLabel: "Lunes",
    slot: "evening",
    timeLabel: "7:15 p. m.",
    title: "8+ Años de Historia Real (2018–2026) y Compromiso Verde",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap02-historia-8-anos.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap02-historia-8-anos.jpg",
    channelFullText: `🏛️🌱 *CAPÍTULO 2 — 8+ AÑOS DE HISTORIA REAL (2018–2026) Y COMPROMISO VERDE*

Continuamos nuestra historia (Cap. 2/10). *VECY BIENES RAÍCES*, fundado por *Eduardo A. Rivera* y *Jani Alves*, no apareció de la nada ayer:

• *2018 — El origen 100 % digital:* Fuimos pioneros en formularios web automatizados de captación y peritaje cuando casi todo dependía del papel presencial.
• *2020 — Cero interrupciones:* En plena pandemia seguimos operando al 100 % con recorridos y agendamientos virtuales.
• *2022 — Blindaje probatorio:* Institucionalizamos el correo electrónico certificado y los mensajes de datos bajo el Código de Comercio y la *Ley 527 de 1999*.
• *2024–2026 — Era JanIA y Súper Portal:* Llega la IA inmobiliaria conectada a WhatsApp y la web.

🌱 *Compromiso Verde:* Cero desperdicio de papel y *cero avisos físicos contaminando ventanas y fachadas*.

📖 Mira la línea de tiempo completa: https://vecygroup.com/historia
☀️ *Mañana martes 10:15 a. m. (Cap. 3):* Conoce a *JanIA*, la IA que lidera este ecosistema.`,
    groupPreambleText: `@todos

🏛️🌱 *CAPÍTULO 2: NO APARECIMOS AYER (8+ AÑOS EVOLUCIONANDO)*

Detrás de *VECY* están *Eduardo Rivera y Jani Alves*, operando 100 % digital desde *2018* (antes, durante y después de pandemia), con blindaje legal *Ley 527* desde 2022 y compromiso *Cero Papel / Cero Avisos en ventanas*.

📖 Lee la historia completa en nuestro Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}
🌐 https://vecygroup.com/historia

👇 *Vota abajo antes del Capítulo 3 mañana a las 10:15 a. m.:*`,
    groupPoll: {
      question: "¿Ya conocías los 8+ años de trayectoria real de VECY? 🏛️",
      options: [
        "🔥 No sabía todo eso, qué respaldo tan serio",
        "🤝 Ya conozco a Eduardo y Jani y confío en la red",
        "🌱 Me encanta lo de Cero Papel y Cero Avisos",
        "👀 Sigo atento al Capítulo 3 mañana",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 3,
    dayOfWeek: 2,
    dayLabel: "Martes",
    slot: "morning",
    timeLabel: "10:15 a. m.",
    title: "Nace JanIA 24/7: El Único Grupo Liderado por IA",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap03-nace-jania-247.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap03-nace-jania-247.jpg",
    channelFullText: `🤖✨ *CAPÍTULO 3 — NACE JANIA 24/7: TU LÍDER INMOBILIARIA CON IA*

¿Por qué nuestro *Grupo 1 de Ofertas y Demandas* es único en Colombia? Porque es el *único grupo administrado y liderado por JanIA*, nuestra agente inteligente especializada en finca raíz 🇨🇴.

⚙️ *Qué hace JanIA por ti las 24 horas:*
1️⃣ Lee e interpreta automáticamente textos, PDFs, enlaces e imágenes/flyers de inmuebles y requerimientos.
2️⃣ Organiza cada publicación por ciudad, barrio, vereda, área, habitaciones, parqueaderos, precio y modalidad (venta, arriendo, permuta).
3️⃣ Responde consultas jurídicas, tributarias y de avalúos en nuestro *Grupo 2* y en el chat web 👉 https://vecygroup.com/jania

🌙 *Esta noche a las 7:15 p. m. (Cap. 4):* Te mostramos cómo funciona el *MATCH (\`#M…\`)* para que los negocios te busquen a ti.`,
    groupPreambleText: `@todos

🤖✨ *CAPÍTULO 3: EL ÚNICO GRUPO LIDERADO POR INTELIGENCIA ARTIFICIAL*

¿Sabías que *JanIA* (agente IA de VECY) administra este ecosistema 24/7? Lee ofertas, demandas, flyers y fotos al instante, responde consultas en el Grupo 2 y trabaja contigo también en https://vecygroup.com/jania.

📖 Lee el Capítulo 3 completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos si ya hablaste con JanIA:*`,
    groupPoll: {
      question: "¿Ya interactuaste con JanIA en WhatsApp o en vecygroup.com/jania? 🤖",
      options: [
        "🚀 ¡Sí! Ya la probé y me parece brutal",
        "✨ Todavía no, quiero aprender a sacarle jugo",
        "🎯 Quiero que cruce mis inmuebles y clientes",
        "💬 Tengo preguntas sobre cómo usarla",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 4,
    dayOfWeek: 2,
    dayLabel: "Martes",
    slot: "evening",
    timeLabel: "7:15 p. m.",
    title: "Así Funciona el MATCH (#M… · ≥ 85 % Afinidad)",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap04-asi-funciona-el-match.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap04-asi-funciona-el-match.jpg",
    channelFullText: `🎯⚡ *CAPÍTULO 4 — ADIÓS BÚSQUEDAS MANUALES: ASÍ FUNCIONA EL MATCH (\`#M…\`)*

En los portales y grupos tradicionales tienes que leer cientos de mensajes a ver si algo coincide con tu cliente. En *VECY* eso murió.

🔍 *Cómo trabaja el Motor de MATCH de JanIA:*
• Compara cada Oferta contra cada Demanda evaluando ubicación, tipo de negocio (sin mezclar arriendos puros con opción de compra), presupuesto, área mínima, habitaciones exactas, baños, garajes y antigüedad.
• Solo cuando la afinidad real es *≥ 85 %*, JanIA genera el cruce y entrega un *código confidencial \`#M…\`*.
• 🔒 *Cero fuga de datos:* nadie ve el teléfono del colega ni del cliente; con tu código \`#M…\` contactas a *Eduardo o Jani al +57 316 656 9719* para coordinar visita y cierre protegido.

☀️ *Mañana miércoles 10:15 a. m. (Cap. 5):* Descubre por qué tenemos *Tienda de Ofertas Y Tienda de Demandas* con vigencia real de 15 días.`,
    groupPreambleText: `@todos

🎯⚡ *CAPÍTULO 4: ASÍ FUNCIONA EL MATCH (\`#M…\` ≥ 85 % AFINIDAD)*

Olvídate de buscar a mano en cientos de chats. *JanIA* cruza cada oferta con cada demanda y, cuando superan el *85 %* de compatibilidad real, entrega códigos confidenciales *#M…* sin exponer contactos de ninguna punta.

📖 Lee el detalle completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *¿Te gustaría recibir códigos #M… para tus cierres?*`,
    groupPoll: {
      question: "¿Qué es lo que más valoras del sistema de MATCH con códigos #M…? 🎯",
      options: [
        "⚡ Ahorrar horas encontrando cruces ≥ 85 %",
        "🔒 Que no regalen los datos de mi cliente",
        "🤝 Acompañamiento real de VECY al cerrar",
        "🚀 Quiero subir mi inventario ya para cruzarlo",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 5,
    dayOfWeek: 3,
    dayLabel: "Miércoles",
    slot: "morning",
    timeLabel: "10:15 a. m.",
    title: "No Solo Ofertas… ¡También Tienda de Demandas!",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap05-tienda-ofertas-demandas.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap05-tienda-ofertas-demandas.jpg",
    channelFullText: `🏪📝 *CAPÍTULO 5 — NO SOLO OFERTAS… ¡TAMBIÉN TIENDA DE DEMANDAS!*

Casi todos los portales del mundo muestran solo propiedades en venta o arriendo. En *vecygroup.com* tienes *dos vitrinas vivas*:

1️⃣ *Tienda de Ofertas (/ofertas):* inmuebles limpios, ordenados y sin marcas ajenas.
2️⃣ *Tienda de Demandas (/demandas):* clientes compradores e inversionistas reales buscando inmueble, con su presupuesto, zona y características — listos para que postules una propiedad que ya tengas.

⏳ *Cero inmuebles «fantasma»:* En VECY todas las publicaciones públicas tienen *vigencia real de 15 días*. Si no se renuevan o actualizan, salen automáticamente de la vitrina para no hacerte perder tiempo llamando por inmuebles vendidos hace 8 meses.

🌙 *Esta noche a las 7:15 p. m. (Cap. 6):* Explicamos con plastilina las comisiones *40/20/40* y *80/20*.`,
    groupPreambleText: `@todos

🏪📝 *CAPÍTULO 5: ¡DOS TIENDAS REALES + CERO INMUEBLES FANTASMA!*

En *vecygroup.com* no solo hay *Tienda de Ofertas*, también tenemos *Tienda de Demandas* para ver qué buscan compradores e inversionistas reales, y todo con *vigencia real de 15 días* (cero anuncios viejos vendidos hace meses).

📖 Lee el Capítulo 5 completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Vota en la encuesta:*`,
    groupPoll: {
      question: "¿Qué te ayuda a vender más rápido en un portal? 🏪",
      options: [
        "📝 Ver la Tienda de Demandas con clientes buscando",
        "⏳ Saber que toda oferta está vigente (≤ 15 días)",
        "🏠 Subir mis Ofertas sin anuncios fantasma",
        "🔥 Las dos tiendas trabajando al tiempo",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 6,
    dayOfWeek: 3,
    dayLabel: "Miércoles",
    slot: "evening",
    timeLabel: "7:15 p. m.",
    title: "Comisiones Justas y Blindadas: 40/20/40 y 80/20",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap06-comisiones-402040-8020.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap06-comisiones-402040-8020.jpg",
    channelFullText: `💰🤝 *CAPÍTULO 6 — COMISIONES JUSTAS Y BLINDADAS: 40/20/40 Y 80/20*

En *VECY* las cuentas son claras desde el minuto uno para que nadie pierda su trabajo:

🤝 *1. Alianza en Red / Bolsa Colaborativa (40 / 20 / 40):*
• *40 %* para la Punta Captadora (quien aporta el inmueble).
• *10 %* para VECY (infraestructura, IA 24/7, contratos y coordinación).
• *10 %* para la Bolsa Colaborativa de agentes difusores que comparten fichas limpias.
• *40 %* para la Punta Colocadora (quien aporta al cliente comprador o arrendatario).
*(Y si es propiedad directa de VECY sin aliado externo: 50 / 50 con el colega que trae al cliente).*

🚀 *2. Captación Directa con Tecnología VECY (80 / 20):*
• Tienes *5 días de gracia a $0 COP* por si ya tenías tu cliente previo.
• Después, *80 %* para ti y *20 %* para VECY por toda la plataforma e IA.

☀️ *Mañana jueves 10:15 a. m. (Cap. 7):* *Blindaje Total* — Ley 527, Vecy Agenda y el Portero Automático IA.`,
    groupPreambleText: `@todos

💰🤝 *CAPÍTULO 6: REGLAS CLARAS DE COMISIÓN (40/20/40 Y 80/20)*

Aquí nadie trabaja a ciegas:
• En red colaborativa: *40 % Captador · 10 % VECY · 10 % Bolsa Difusores · 40 % Colocador*.
• En captación directa con nuestra tecnología: *80 % para ti / 20 % VECY* (y *5 días de gracia a $0 COP*).

📖 Mira el desglose completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Vota abajo:*`,
    groupPoll: {
      question: "¿Cuál esquema de VECY se adapta mejor a tu forma de trabajar? 💰",
      options: [
        "🤝 Alianza 40/20/40 para compartir y cerrar más",
        "🚀 Directo 80/20 con 5 días de gracia a $0 COP",
        "📢 Ganar el 10 % difundiendo en la Bolsa",
        "🔥 Quiero combinar todas según cada negocio",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 7,
    dayOfWeek: 4,
    dayLabel: "Jueves",
    slot: "morning",
    timeLabel: "10:15 a. m.",
    title: "Blindaje Total: Ley 527 · Vecy Agenda · Portero IA",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap07-blindaje-total.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap07-blindaje-total.jpg",
    channelFullText: `🛡️⚖️ *CAPÍTULO 7 — BLINDAJE TOTAL: LEY 527 · VECY AGENDA · PORTERO IA*

El mayor miedo de cualquier colega es que le «salten la punta» o llevar un desconocido inseguro a una cita. En *VECY* blindamos cada paso:

1️⃣ *Portero Automático de JanIA (Texto + Visión):* Cuando alguien sube una Oferta o Demanda al portal, JanIA retira teléfonos/enlaces del texto público y *analiza cada foto con Visión IA* para rechazar marcas de agua, QR o *letreros pegados en ventanas con número telefónico*.
2️⃣ *Vecy Agenda Pro (/agenda):* Validación de identidad antes de confirmar visitas para seguridad tuya y del propietario.
3️⃣ *Contratos digitales Ley 527 de 1999:* Acuerdos trazables con Código Único de Validación (CUV), sello criptográfico SHA-256 y QR inmutable.

🌙 *Esta noche a las 7:15 p. m. (Cap. 8):* Tu propia web inmobiliaria, CRM «Mis Inmuebles» y fichas PDF.`,
    groupPreambleText: `@todos

🛡️⚖️ *CAPÍTULO 7: BLINDAJE LEGAL Y TÉCNICO CONTRA BYPASS*

En VECY protegemos tu negocio de verdad:
• *Portero IA JanIA:* limpia contactos del texto y rechaza fotos con marcas de agua o letreros con teléfono en ventanas.
• *Vecy Agenda:* citas con verificación de identidad.
• *Contratos Ley 527:* QR y sello SHA-256 inmutable.

📖 Lee el Capítulo 7 completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos en la encuesta:*`,
    groupPoll: {
      question: "¿Alguna vez perdiste una comisión porque se saltaron tu punta? 🛡️",
      options: [
        "😠 Sí, varias veces por falta de respaldo",
        "😬 Una vez y desde ahí me cuido muchísimo",
        "🛡️ Me encanta este blindaje con Portero IA y Agenda",
        "✅ Por suerte no, pero quiero trabajar blindado",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 8,
    dayOfWeek: 4,
    dayLabel: "Jueves",
    slot: "evening",
    timeLabel: "7:15 p. m.",
    title: "Tu Propia Web Inmobiliaria, CRM y Fichas PDF",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap08-tu-propia-web-crm.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap08-tu-propia-web-crm.jpg",
    channelFullText: `🌐📄 *CAPÍTULO 8 — TU PROPIA WEB INMOBILIARIA, CRM Y FICHAS PDF*

Al registrarte en *vecygroup.com/planes*, pasas de trabajar en chats sueltos a tener tu propia oficina digital lista para celular y computador:

• *Panel «Mis Inmuebles»:* sube, edita, pausa o elimina tus propiedades en segundos, con búsqueda por ID o código.
• *Fichas PDF en 1 clic:* descárgalas **Con Tu Marca** (tu logo y colores) o en **Marca Blanca Neutra** (cero datos para enviar a colegas con tranquilidad).
• *Tu propio Micrositio Web:* personalizable con tus plantillas VECY y enlace sensor para medir intereses reales.
• *CRM y Agente IA:* sigue tus clientes y oportunidades sin pagar software adicional costoso.

👉 Mira todo en: https://vecygroup.com/planes
☀️ *Mañana viernes 10:15 a. m. (Cap. 9):* Cómo se conectan los 3 Grupos y el Canal antes del gran anuncio de la noche.`,
    groupPreambleText: `@todos

🌐📄 *CAPÍTULO 8: TU PROPIA WEB + CRM «MIS INMUEBLES» + FICHAS PDF*

Regístrate gratis o elige tu plan en https://vecygroup.com/planes y obtén tu panel propio, micrositio personalizable y fichas PDF *Con Tu Marca* o *Marca Blanca Neutra* para trabajar seguro con colegas.

📖 Lee el Capítulo 8 completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *¿Cuál herramienta te urge más tener hoy?*`,
    groupPoll: {
      question: "¿Qué herramienta de VECY te sirve más para tu día a día? 🌐",
      options: [
        "🌐 Mi propio Micrositio Web con mi marca",
        "📄 Fichas PDF Con Marca y Marca Blanca Neutra",
        "📊 CRM «Mis Inmuebles» con gestión por ID",
        "🔥 ¡Todo el paquete! Ya voy a mirar los planes",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 9,
    dayOfWeek: 5,
    dayLabel: "Viernes",
    slot: "morning",
    timeLabel: "10:15 a. m.",
    title: "Toda la Comunidad Conectada: 3 Grupos + Canal Oficial",
    mediaType: "image",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap09-comunidad-conectada.jpg",
    publicUrl: "/assets/jania/serie-evolutiva/cap09-comunidad-conectada.jpg",
    channelFullText: `🤝🌐 *CAPÍTULO 9 — TODA LA COMUNIDAD CONECTADA (Y ATENTOS A ESTA NOCHE)*

Para que saques el máximo provecho a *VECY*, así funciona nuestra comunidad completa en WhatsApp:

1️⃣ *Grupo 1 (Ofertas y Demandas):* único grupo liderado 24/7 por *JanIA* para publicar inmuebles y requerimientos limpios y recibir alertas de *MATCH (\`#M…\`)*.
   👉 ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}
2️⃣ *Grupo 2 (Tips, Noticias y Consultas con JanIA):* dudas legales, tributarias y de avalúos al instante.
   👉 ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}
3️⃣ *Grupo 3 (Proyecto VECY Network):* debate, comunidad y avances de nuestro Súper Portal.
   👉 ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}
4️⃣ *Canal Oficial VECY:* noticias, guías y novedades sin ruido de chat.
   👉 ${VECY_OFFICIAL_CHANNEL_LINK}

🌙 *Hoy a las 7:15 p. m. (Cap. 10 — GRAN CIERRE):* Te traemos el video y el anuncio oficial + encuesta del Grupo 1. ¡No te lo pierdas!`,
    groupPreambleText: `@todos

🤝🌐 *CAPÍTULO 9: ¡CONÉCTATE A TODO EL ECOSISTEMA VECY!*

Muchos colegas solo están en un grupo y se pierden el resto de herramientas gratuitas:
• *Grupo 1 (Ofertas/Demandas con JanIA):* ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}
• *Grupo 2 (Legal/Tributario/Avalúos):* ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}
• *Grupo 3 (Proyecto VECY):* ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}
• *Canal Oficial:* ${VECY_OFFICIAL_CHANNEL_LINK}
• *Planes y registro:* https://vecygroup.com/planes

👇 *Esta noche a las 7:15 p. m. lanzamos el Gran Cierre + Encuesta oficial del Grupo 1:*`,
    groupPoll: {
      question: "¿Ya estás en nuestros 3 grupos oficiales y siguiendo el Canal VECY? 🤝",
      options: [
        "✅ Sí, ya estoy en todo el ecosistema",
        "📲 Me acabo de unir gracias a este aviso",
        "🔔 Voy a seguir el Canal Oficial ahora mismo",
        "⏳ Listo para el Gran Cierre de esta noche",
      ],
      selectableCount: 1,
    },
  },
  {
    chapter: 10,
    dayOfWeek: 5,
    dayLabel: "Viernes",
    slot: "evening",
    timeLabel: "7:15 p. m.",
    title: "GRAN CIERRE: Vitrina Automática Grupo 1 (15 días gratis) + Encuesta",
    mediaType: "video",
    mediaPath: "client/public/assets/jania/serie-evolutiva/cap10-gran-cierre.mp4",
    publicUrl: "/assets/jania/serie-evolutiva/cap10-gran-cierre.mp4",
    introImage: {
      mediaPath: "client/public/assets/jania/serie-evolutiva/cap10-gran-cierre.jpg",
      publicUrl: "/assets/jania/serie-evolutiva/cap10-gran-cierre.jpg",
    },
    channelFullText: CHANNEL_PROMO_TEXT,
    groupPreambleText: `@todos\n\n${GROUP1_VITRINA_ANNOUNCEMENT_TEXT}`,
    perGroupOverride: {
      grupo1: `@todos\n\n${GROUP1_VITRINA_ANNOUNCEMENT_TEXT}`,
      grupo2: `@todos\n\n${GROUP2_PROMO_TEXT}`,
      grupo3: `@todos\n\n${GROUP3_PROMO_TEXT}`,
    },
    groupPoll: {
      question: GROUP1_VITRINA_POLL.question,
      options: GROUP1_VITRINA_POLL.options,
      selectableCount: 1,
    },
  },
];

export interface EvolutionSeriesPersistState {
  enabled: boolean;
  completed: boolean;
  sentChapters: Record<
    string,
    {
      sentAt: string;
      results: Array<{ target: string; ok: boolean; detail?: string }>;
    }
  >;
  inFlightChapters?: Record<string, string>;
}

const EVOLUTION_IN_FLIGHT_TTL_MS = 15 * 60 * 1000;
const evolutionInFlightChapters = new Set<number>();

let memoryState: EvolutionSeriesPersistState = {
  enabled: true,
  completed: false,
  sentChapters: {},
  inFlightChapters: {},
};

export function resetEvolutionSeriesForTests(): void {
  evolutionInFlightChapters.clear();
  memoryState = { enabled: true, completed: false, sentChapters: {}, inFlightChapters: {} };
}

async function loadStateFromDb(): Promise<EvolutionSeriesPersistState> {
  if (process.env.NODE_ENV === "test") return memoryState;
  try {
    const db = await getDb();
    if (!db) return memoryState;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, EVOLUTION_SERIES_SESSION_KEY))
      .limit(1);
    const data = rows[0]?.sessionData as Partial<EvolutionSeriesPersistState> | undefined;
    if (data && typeof data === "object") {
      memoryState = {
        enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
        completed: Boolean(data.completed),
        sentChapters:
          data.sentChapters && typeof data.sentChapters === "object" ? data.sentChapters : {},
        inFlightChapters:
          data.inFlightChapters && typeof data.inFlightChapters === "object"
            ? data.inFlightChapters
            : {},
      };
    }
  } catch {
    // Usar estado en memoria si falla lectura temporal
  }
  return memoryState;
}

async function saveStateToDb(state: EvolutionSeriesPersistState): Promise<void> {
  memoryState = state;
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const existing = await db
      .select({ jid: pendingSessions.jid })
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, EVOLUTION_SERIES_SESSION_KEY))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(pendingSessions)
        .set({ sessionData: state, updatedAt: new Date() })
        .where(eq(pendingSessions.jid, EVOLUTION_SERIES_SESSION_KEY));
    } else {
      await db.insert(pendingSessions).values({
        jid: EVOLUTION_SERIES_SESSION_KEY,
        sessionData: state,
      });
    }
  } catch {
    // No interrumpir flujo tras envío
  }
}

export function resolveChapterForSchedule(
  dayOfWeek: number,
  slot: SeriesSlot,
): number | null {
  const found = EVOLUTION_SERIES_CHAPTERS.find(
    (c) => c.dayOfWeek === dayOfWeek && c.slot === slot,
  );
  return found ? found.chapter : null;
}

export function getBogotaScheduleParts(now: Date = new Date()): {
  dayOfWeek: number;
  hour: number;
  minute: number;
} {
  const bogota = new Date(now.toLocaleString("en-US", { timeZone: "America/Bogota" }));
  return {
    dayOfWeek: bogota.getDay(),
    hour: bogota.getHours(),
    minute: bogota.getMinutes(),
  };
}

export async function setEvolutionSeriesEnabled(enabled: boolean): Promise<EvolutionSeriesPersistState> {
  const current = await loadStateFromDb();
  const next: EvolutionSeriesPersistState = {
    ...current,
    enabled,
  };
  await saveStateToDb(next);
  return next;
}

export async function isRoutineBroadcastPausedForEvolutionSeries(
  now: Date = new Date(),
): Promise<{ paused: boolean; reason: string }> {
  const state = await loadStateFromDb();
  if (!state.enabled) {
    return { paused: false, reason: "series_disabled" };
  }
  if (state.completed || Boolean(state.sentChapters["10"])) {
    return { paused: false, reason: "series_completed" };
  }
  const { dayOfWeek } = getBogotaScheduleParts(now);
  if (dayOfWeek < 1 || dayOfWeek > 5) {
    return { paused: false, reason: "weekend_routine_allowed" };
  }
  return { paused: true, reason: "paused_during_evolution_series_week" };
}

export async function getEvolutionSeriesStatus() {
  const state = await loadStateFromDb();
  const pauseStatus = await isRoutineBroadcastPausedForEvolutionSeries();
  return {
    enabled: state.enabled,
    completed: state.completed,
    routineBroadcastsPaused: pauseStatus.paused,
    sentCount: Object.keys(state.sentChapters).length,
    totalChapters: EVOLUTION_SERIES_CHAPTERS.length,
    chapters: EVOLUTION_SERIES_CHAPTERS.map((ch) => ({
      chapter: ch.chapter,
      dayLabel: ch.dayLabel,
      slot: ch.slot,
      timeLabel: ch.timeLabel,
      title: ch.title,
      mediaType: ch.mediaType,
      publicUrl: ch.publicUrl,
      introImageUrl: ch.introImage?.publicUrl ?? null,
      channelFullText: ch.channelFullText,
      groupPreambleText: ch.groupPreambleText,
      perGroupOverride: ch.perGroupOverride ?? null,
      groupPoll: ch.groupPoll,
      pollTargets: getChapterPollTargets(ch.chapter),
      sentInfo: state.sentChapters[String(ch.chapter)] || null,
    })),
  };
}

export type EvolutionDispatchSenderFn = (payload: {
  targetRole: EvolutionTargetRole;
  kind: "image" | "video" | "poll";
  jid: string;
  caption?: string;
  mediaPath?: string;
  mentionAll?: boolean;
  poll?: { question: string; options: string[]; selectableCount: number };
}) => Promise<{ ok: boolean; detail?: string }>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchEvolutionSeriesChapter(
  chapterNumber: number,
  options?: { force?: boolean; customSender?: EvolutionDispatchSenderFn },
): Promise<{
  chapter: number;
  skippedAlreadySent: boolean;
  inProgress?: boolean;
  sentAt: string;
  results: Array<{ target: string; ok: boolean; detail?: string }>;
}> {
  const chapterDef = EVOLUTION_SERIES_CHAPTERS.find((c) => c.chapter === chapterNumber);
  if (!chapterDef) {
    throw new Error(`Capítulo inválido: ${chapterNumber}. Debe estar entre 1 y 10.`);
  }

  // Capa 1: candado sincrónico en memoria ANTES del primer await
  if (evolutionInFlightChapters.has(chapterNumber)) {
    console.warn(`[EVOLUTION-SERIES] ⏭️ Capítulo #${chapterNumber} ya está en curso; omitiendo despacho concurrente.`);
    return {
      chapter: chapterNumber,
      skippedAlreadySent: true,
      inProgress: true,
      sentAt: new Date().toISOString(),
      results: [],
    };
  }
  evolutionInFlightChapters.add(chapterNumber);

  try {
    const chapterKey = String(chapterNumber);
    const state = await loadStateFromDb();
    const existingSent = state.sentChapters[chapterKey];
    if (existingSent && !options?.force) {
      return {
        chapter: chapterNumber,
        skippedAlreadySent: true,
        sentAt: existingSent.sentAt,
        results: existingSent.results,
      };
    }

    // Capa 2: candado persistido en PostgreSQL contra concurrencia/reinicios (TTL 15 min)
    const inFlightAt = state.inFlightChapters?.[chapterKey];
    if (!options?.force && inFlightAt) {
      const ageMs = Date.now() - Date.parse(inFlightAt);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < EVOLUTION_IN_FLIGHT_TTL_MS) {
        console.warn(`[EVOLUTION-SERIES] ⏭️ Capítulo #${chapterNumber} reclamado en BD (${Math.round(ageMs / 1000)}s atrás); omitiendo duplicado.`);
        return {
          chapter: chapterNumber,
          skippedAlreadySent: true,
          inProgress: true,
          sentAt: inFlightAt,
          results: [],
        };
      }
    }

    if (process.env.NODE_ENV === "test" && !options?.customSender) {
      throw new Error("En NODE_ENV=test debes proporcionar customSender para simular la Serie Evolutiva.");
    }

    let sender: EvolutionDispatchSenderFn | undefined = options?.customSender;
    let canalJid = VECY_FALLBACK_NEWSLETTER_JID;

    if (!sender) {
      const { janiaMatchBot } = await import("../whatsapp-match");
      if (!janiaMatchBot?.isReady || !janiaMatchBot?.sock) {
        throw new Error("El socket de WhatsApp (Baileys) no está conectado en este momento.");
      }
      canalJid = String((janiaMatchBot as any).channelNewsletterId || VECY_FALLBACK_NEWSLETTER_JID);

      sender = async (payload) => {
        try {
          if (payload.kind === "poll" && payload.poll) {
            if (payload.targetRole === "canal") {
              const result = await janiaMatchBot.sendChannelPoll(
                payload.poll.question,
                payload.poll.options,
                payload.poll.selectableCount,
                payload.jid,
              );
              return result.success && result.messageId
                ? { ok: true, detail: result.messageId }
                : { ok: false, detail: result.error || "WhatsApp no confirmó el despacho de la encuesta del Canal" };
            }
            const sent = await janiaMatchBot.queuedSend(
              payload.jid,
              {
                poll: {
                  name: payload.poll.question,
                  values: payload.poll.options,
                  selectableCount: payload.poll.selectableCount,
                },
              },
              { allowGroupMessage: true },
            );
            const messageId = sent?.key?.id;
            return messageId
              ? { ok: true, detail: messageId }
              : { ok: false, detail: "WhatsApp no confirmó el despacho de la encuesta" };
          }

          const absPath = path.resolve(process.cwd(), payload.mediaPath || chapterDef.mediaPath);
          if (!fs.existsSync(absPath)) {
            return { ok: false, detail: `Archivo multimedia no encontrado: ${absPath}` };
          }
          const mediaBuffer = fs.readFileSync(absPath);

          const content =
            payload.kind === "video"
              ? {
                  video: mediaBuffer,
                  mimetype: "video/mp4",
                  caption: payload.caption || "",
                }
              : {
                  image: mediaBuffer,
                  mimetype: "image/jpeg",
                  caption: payload.caption || "",
                };

          const sent = await janiaMatchBot.queuedSend(payload.jid, content, {
            allowGroupMessage: payload.targetRole !== "canal",
            mentionAll: Boolean(payload.mentionAll),
          });
          const messageId = sent?.key?.id;
          return messageId
            ? { ok: true, detail: messageId }
            : { ok: false, detail: "WhatsApp no confirmó el despacho del archivo" };
        } catch (err: any) {
          return { ok: false, detail: err?.message || "dispatch_error" };
        }
      };
    }

    // Reclamar en BD ANTES de enviar el primer mensaje
    const claimedAtIso = new Date().toISOString();
    await saveStateToDb({
      enabled: state.enabled,
      completed: state.completed,
      sentChapters: state.sentChapters,
      inFlightChapters: {
        ...(state.inFlightChapters || {}),
        [chapterKey]: claimedAtIso,
      },
    });

    const results: Array<{ target: string; ok: boolean; detail?: string }> = [];
    let markedSent = false;
    try {
      const pause = async () => {
        if (!options?.customSender) await sleep(2800);
      };

      const send = sender;
      const pollTargets = getChapterPollTargets(chapterNumber);
      const sendChapterMedia = async (
        targetRole: EvolutionTargetRole,
        jid: string,
        caption: string,
      ) => {
        const mentionAll = targetRole !== "canal";
        const target = mentionAll ? `${targetRole}_mensaje` : "canal_oficial";
        let introOk = true;
        if (chapterDef.introImage) {
          const intro = await send({
            targetRole,
            kind: "image",
            jid,
            caption,
            mediaPath: chapterDef.introImage.mediaPath,
            mentionAll,
          });
          introOk = intro.ok;
          results.push({ target: `${target}_imagen`, ...intro });
          await pause();
        }
        const media = await send({
          targetRole,
          kind: chapterDef.mediaType,
          jid,
          caption: chapterDef.introImage ? undefined : caption,
          mediaPath: chapterDef.mediaPath,
          mentionAll: mentionAll && !chapterDef.introImage,
        });
        results.push({ target, ...media });
        await pause();
        return introOk && media.ok;
      };

      const sendChapterPoll = async (targetRole: EvolutionTargetRole, jid: string, mediaOk: boolean) => {
        if (!pollTargets.includes(targetRole)) return;

        const target = `${targetRole}_encuesta`;
        if (chapterDef.introImage && !mediaOk) {
          results.push({ target, ok: false, detail: "Falta confirmar el despacho de la imagen o el video" });
          return;
        }

        const pollRes = await send({
          targetRole,
          kind: "poll",
          jid,
          poll: {
            question: chapterDef.groupPoll.question,
            options: [...chapterDef.groupPoll.options],
            selectableCount: chapterDef.groupPoll.selectableCount,
          },
        });
        results.push({ target, ...pollRes });
        await pause();
      };

      if ((canalJid && !canalJid.startsWith("canal_oficial@")) || options?.customSender) {
        const mediaOk = await sendChapterMedia("canal", canalJid, chapterDef.channelFullText);
        await sendChapterPoll("canal", canalJid, mediaOk);
      } else {
        results.push({
          target: "canal_oficial",
          ok: false,
          detail: "WHATSAPP_CHANNEL_NEWSLETTER_ID no configurado en el bot",
        });
      }

      const groupTargets: Array<{ role: "grupo1" | "grupo2" | "grupo3"; jid: string }> = [
        { role: "grupo1", jid: VECY_OFFICIAL_GROUPS.grupo1.id },
        { role: "grupo2", jid: VECY_OFFICIAL_GROUPS.grupo2.id },
        { role: "grupo3", jid: VECY_OFFICIAL_GROUPS.grupo3.id },
      ];

      for (const grp of groupTargets) {
        const caption = chapterDef.perGroupOverride?.[grp.role] || chapterDef.groupPreambleText;
        const mediaOk = await sendChapterMedia(grp.role, grp.jid, caption);
        await sendChapterPoll(grp.role, grp.jid, mediaOk);
      }

      const nowIso = new Date().toISOString();
      const latestState = await loadStateFromDb();
      const nextInFlight = { ...(latestState.inFlightChapters || {}) };
      delete nextInFlight[chapterKey];
      const anyOk = results.some((r) => r.ok);

      if (anyOk) {
        const nextSent = {
          ...latestState.sentChapters,
          [chapterKey]: { sentAt: nowIso, results },
        };
        const allDone = Object.keys(nextSent).length >= EVOLUTION_SERIES_CHAPTERS.length;
        await saveStateToDb({
          enabled: latestState.enabled,
          completed: allDone,
          sentChapters: nextSent,
          inFlightChapters: nextInFlight,
        });
        markedSent = true;
      } else {
        await saveStateToDb({
          ...latestState,
          inFlightChapters: nextInFlight,
        });
        markedSent = true;
      }

      return {
        chapter: chapterNumber,
        skippedAlreadySent: false,
        sentAt: nowIso,
        results,
      };
    } finally {
      if (!markedSent) {
        const latestState = await loadStateFromDb();
        const nextInFlight = { ...(latestState.inFlightChapters || {}) };
        delete nextInFlight[chapterKey];
        await saveStateToDb({
          ...latestState,
          inFlightChapters: nextInFlight,
        });
      }
    }
  } finally {
    evolutionInFlightChapters.delete(chapterNumber);
  }
}

export async function dispatchScheduledEvolutionSlot(
  slot: SeriesSlot,
  now: Date = new Date(),
  customSender?: EvolutionDispatchSenderFn,
): Promise<{ executed: boolean; reason?: string; chapter?: number }> {
  const state = await loadStateFromDb();
  if (!state.enabled) {
    return { executed: false, reason: "series_paused" };
  }
  if (state.completed) {
    return { executed: false, reason: "series_completed" };
  }

  const { dayOfWeek } = getBogotaScheduleParts(now);
  const chapter = resolveChapterForSchedule(dayOfWeek, slot);
  if (!chapter) {
    return { executed: false, reason: "weekend_no_chapter" };
  }

  const res = await dispatchEvolutionSeriesChapter(chapter, {
    force: false,
    customSender,
  });
  if (res.skippedAlreadySent) {
    return {
      executed: false,
      reason: res.inProgress ? "already_in_progress" : "already_sent",
      chapter,
    };
  }
  return { executed: true, chapter };
}
