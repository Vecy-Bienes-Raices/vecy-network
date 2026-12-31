import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { getDb } from "../../db";
import {
  VECY_FALLBACK_NEWSLETTER_JID,
  VECY_OFFICIAL_CHANNEL_LINK,
} from "./group1VitrinaCampaignService";

export const LAUNCH_2027_SESSION_KEY = "vecy_launch_2027_campaign_v1";
export const LAUNCH_2027_START_DATE = "2026-12-29";

export type LaunchSlot = "morning" | "evening";
export type LaunchTargetRole = "canal" | "grupo1" | "grupo2" | "grupo3";

export interface Launch2027EpisodeDef {
  episode: number;
  dateStr: string;
  dayLabel: string;
  slot: LaunchSlot;
  timeLabel: string;
  isSpecial?: boolean;
  title: string;
  hookBadge: string;
  imagePath: string;
  imageUrl: string;
  videoPath?: string;
  videoUrl?: string;
  mediaBrief: string;
  channelFullText: string;
  groupPreambleText: string;
  publicSocialCopy: string;
  groupPoll: {
    question: string;
    options: readonly string[];
    selectableCount: 1;
  };
  pollTargets: readonly LaunchTargetRole[];
}

export const LAUNCH_2027_EPISODES: Launch2027EpisodeDef[] = [
  {
    episode: 1,
    dateStr: "2026-12-29",
    dayLabel: "Mar 29 dic",
    slot: "morning",
    timeLabel: "9:00 a. m.",
    title: "¡Barra Mágica de MATCH con JanIA!",
    hookBadge: "MATCH EN SEGUNDOS",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia01-barra-magica.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia01-barra-magica.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia01-barra-magica.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia01-barra-magica.mp4",
    mediaBrief: "Imagen 1080×1080 + Video MP4 corregidos con el texto 'PEGA TU PUBLICACIÓN, LINK O FLYER'.",
    channelFullText: `🏠✨ *EPISODIO 1 — ¡YA LLEGÓ LA BARRA MÁGICA DE MATCH A VECY!*

Deja de perder horas buscando a mano entre cientos de mensajes.
En *vecygroup.com* solo pegas *esa misma publicación que hiciste en los grupos de WhatsApp*, un flyer, un PDF o un enlace… ¡y *JanIA* te muestra el *% MATCH real* entre ofertas y compradores en segundos!

✅ *Tienda de Ofertas (/ofertas):* pega la búsqueda de tu cliente o sube una captura y encuentra inmuebles compatibles (80–100 %).
✅ *Tienda de Demandas (/demandas):* pega la publicación de tu inmueble, un enlace o un PDF/flyer y descubre compradores reales.
✅ *Cero datos expuestos* y respeto total de puntas (*40/20/40* y *40/10/10/40*).

🚀 Pruébala gratis ahora mismo sin registrarte:
👉 https://vecygroup.com/ofertas
👉 https://vecygroup.com/demandas

Y si quieres guardar tus búsquedas o subir tus inmuebles, empieza gratis con tu cuenta en:
👉 https://vecygroup.com/planes

🌆 *Hoy a las 6:00 p. m. (Ep. 2):* Dos Tiendas Vivas y cómo eliminamos los inmuebles «fantasma» con vigencia real de 15 días.`,
    groupPreambleText: `@todos

🏠✨ *¡YA LLEGÓ LA BARRA MÁGICA DE MATCH A VECY!*

Solo pegas *esa misma publicación que hiciste en los grupos de WhatsApp*, un flyer, un PDF o un enlace en https://vecygroup.com/ofertas o https://vecygroup.com/demandas y *JanIA* te muestra el *% MATCH real* en segundos, sin exponer contactos ni saltar puntas.

📖 Lee el detalle completo en nuestro Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos en la encuesta qué quieres probar primero:*`,
    publicSocialCopy: `🏡✨ ¿Buscas tu próximo hogar o quieres vender, arrendar o permutar tu inmueble?

En VECY Bienes Raíces lo hicimos fácil:
🔎 Si estás buscando: cuéntanos con todos los detalles qué inmueble necesitas (zona, área, habitaciones y presupuesto) y nuestra IA JanIA te ayuda a encontrar las mejores opciones reales en segundos.
🔑 Si eres propietario: sube tu inmueble con toda confianza (texto, foto o flyer) y te ayudamos a encontrar al comprador o arrendatario preciso que ya lo está buscando.

Probar el buscador inteligente es GRATIS y sin crear cuenta:
👉 https://vecygroup.com/ofertas
👉 https://vecygroup.com/demandas

¿Prefieres acompañamiento humano? Escríbenos: +57 316 656 9719 🤝`,
    groupPoll: {
      question: "¿Qué vas a probar primero en la Barra Mágica de MATCH? ✨",
      options: [
        "🔎 Pegar la búsqueda de un cliente en /ofertas",
        "🏠 Pegar mi inmueble o PDF en /demandas",
        "📸 Subir una captura o flyer para cruzar",
        "🤝 Quiero ayuda de Eduardo / Jani para empezar",
      ],
      selectableCount: 1,
    },
    pollTargets: ["canal", "grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 2,
    dateStr: "2026-12-29",
    dayLabel: "Mar 29 dic",
    slot: "evening",
    timeLabel: "6:00 p. m.",
    title: "Dos Tiendas Vivas (Ofertas y Demandas) · Solo Publicaciones ≤ 15 Días",
    hookBadge: "VIGENCIA ≤ 15 DÍAS",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia02-dos-tiendas-15-dias.mp4",
    mediaBrief:
      "Imagen 1080×1080 ('DOS TIENDAS VIVAS · OFERTAS Y DEMANDAS REALES · PUBLICACIONES FRESCAS CON VIGENCIA NO MAYOR A 15 DÍAS') + Video MP4 'Tiendas Mágicas con Match'.",
    channelFullText: `🏪⏳ *EPISODIO 2 — DOS TIENDAS VIVAS Y SOLO PUBLICACIONES FRESCAS (MÁXIMO 15 DÍAS)*

¿Te ha pasado que ves un inmueble ideal en un portal o en un chat, llamas, ilusionas a tu cliente… y te responden *«ese apartamento ya se vendió hace meses»* o *«ya se arrendó»*?
¿O que ves un requerimiento de un comprador, te tomas el trabajo de buscar fotos, fichas y enviarle opciones… y te dicen *«gracias, mi cliente ya consiguió lo que buscaba hace semanas»*?

Ese es el mayor desperdicio de tiempo en el sector inmobiliario, y en *VECY Bienes Raíces* lo eliminamos de raíz con *dos tiendas reales trabajando al mismo tiempo*:

1️⃣ *Tienda de Ofertas (/ofertas):*
Aquí encuentras los inmuebles realmente disponibles hoy (apartamentos, casas, bodegas, locales, oficinas, lotes, fincas y más) para venta, arriendo o permuta.

2️⃣ *Tienda de Demandas (/demandas):*
Aquí no publicamos inmuebles, sino *clientes reales que están buscando hoy*, con el tipo de inmueble, la zona, el área y el presupuesto que necesitan. Si tú tienes un inmueble, entras aquí y ves quién ya lo está buscando.

⏳ *Nuestra regla de oro — Solo publicaciones no mayores a 15 días:*
En las tiendas de *VECY* *solo se aceptan y permanecen visibles publicaciones con máximo 15 días de vigencia*.
• Si un inmueble ya se vendió o se arrendó, no se queda meses haciéndote perder tiempo.
• Si un comprador ya encontró lo que buscaba, su búsqueda no sigue circulando como si estuviera activa.
• Si el negocio sigue vigente, su autor la renueva en segundos y continúa visible. Así sabes que todo lo que ves está fresco y disponible hoy.

🎁 *¿Cómo funciona tu cuenta?*
• *Plan Gratis ($0 COP, sin tarjeta):* subes hasta 3 inmuebles o búsquedas al motor privado de *MATCH con JanIA* y recibes avisos de coincidencia en nuestro Grupo Oficial.
• *Planes pagos (desde Plan Profesional):* tus inmuebles y búsquedas además se publican en las *Tiendas públicas web* para toda la red y clientes interesados.

🔎 *Entra gratis ahora mismo (sin crear cuenta) y conoce las dos tiendas:*
👉 Tienda de Ofertas: https://vecygroup.com/ofertas
👉 Tienda de Demandas: https://vecygroup.com/demandas
👉 Crea tu cuenta o mira los planes: https://vecygroup.com/planes

☀️ *Mañana miércoles a las 9:00 a. m. (Ep. 3):* Tu propio Sitio Web personalizable (4 plantillas), CRM «Mis Inmuebles» y tu propio Agente IA 24/7.`,
    groupPreambleText: `@todos

🏪⏳ *EPISODIO 2: DOS TIENDAS VIVAS Y SOLO PUBLICACIONES DE MÁXIMO 15 DÍAS*

En *VECY Bienes Raíces* acabamos con la pérdida de tiempo en anuncios viejos. En *vecygroup.com* trabajan juntas dos tiendas reales:

1️⃣ *Tienda de Ofertas (/ofertas):* inmuebles disponibles hoy para venta, arriendo o permuta.
2️⃣ *Tienda de Demandas (/demandas):* compradores, arrendatarios y colegas que ya tienen un cliente buscando inmueble hoy.

⏳ *Regla de oro (vigencia no mayor a 15 días):*
En nuestras tiendas solo se aceptan y mantienen publicaciones frescas de máximo *15 días*, para que nunca más te encuentres con que el inmueble que querías gestionar *ya se vendió o se arrendó*, ni con un requerimiento donde *el cliente ya encontró lo que buscaba*. Si sigue disponible, se renueva; si no, sale automáticamente.

• *Plan Gratis ($0):* motor privado de MATCH con JanIA + avisos en el Grupo Oficial.
• *Planes pagos:* publicación directa en las Tiendas públicas web.

📖 Lee la guía completa en nuestro Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}
🔎 Explora gratis: https://vecygroup.com/ofertas | https://vecygroup.com/demandas

👇 *Cuéntanos en la encuesta qué te ha hecho perder más tiempo:*`,
    publicSocialCopy: `⏳🏡 ¿Cansado de llamar por inmuebles que ya se vendieron o ya se arrendaron hace meses?

En VECY Bienes Raíces creamos dos tiendas vivas pensadas para ahorrarte tiempo real:
🔹 Tienda de Ofertas: inmuebles realmente disponibles hoy para comprar, arrendar o permutar.
🔹 Tienda de Demandas: personas y familias que nos cuentan exactamente qué están buscando para que los propietarios e inmobiliarios con el inmueble indicado los encuentren rápido.

✅ Nuestra regla de oro: solo aceptamos y mantenemos visibles publicaciones con máximo 15 días de vigencia. Así garantizamos que cada inmueble y cada búsqueda estén frescos y realmente disponibles hoy, sin hacerte perder tiempo con negocios que ya se cerraron.

Entra gratis y pruébalo sin registrarte:
👉 https://vecygroup.com/ofertas
👉 https://vecygroup.com/demandas

¿Quieres publicar tu inmueble o crear tu cuenta gratis?
👉 https://vecygroup.com/planes`,
    groupPoll: {
      question: "¿Qué te ha hecho perder más tiempo en otros portales o chats? ⏳",
      options: [
        "🏠 Llamar por inmuebles que ya se vendieron o arrendaron",
        "📝 Enviar opciones a búsquedas donde el cliente ya compró",
        "🔎 No tener una Tienda de Demandas organizada",
        "🔥 ¡Me encanta la regla de vigencia máxima de 15 días!",
      ],
      selectableCount: 1,
    },
    pollTargets: ["canal", "grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 3,
    dateStr: "2026-12-30",
    dayLabel: "Mié 30 dic",
    slot: "morning",
    timeLabel: "9:00 a. m.",
    title: "Súper Portal + CRM + Tu Propio Sitio Web (4 Plantillas) + Agente IA 24/7",
    hookBadge: "TU OFICINA IA",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia03-web-crm-agente-ia.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia03-web-crm-agente-ia.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia03-web-crm-agente-ia.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia03-web-crm-agente-ia.mp4",
    mediaBrief:
      "Mockup de laptop y celular negro/oro mostrando sitio web propio con burbuja de chat Agente IA y 4 mini-tarjetas de plantillas: 'TU PROPIO SITIO WEB + AGENTE IA' (1080×1080).",
    channelFullText: `🌐🤖 *EPISODIO 3 — TU PROPIO SITIO WEB, CRM Y AGENTE IA 24/7*

En *VECY Bienes Raíces* no solo publicas en las dos tiendas: al entrar a *vecygroup.com* pasas de manejar tu negocio en chats sueltos y hojas de cálculo a tener tu propia oficina inmobiliaria digital en un solo lugar.

Esto es todo lo que incluye tu panel paso a paso:

1️⃣ *Tu propio Sitio Web (vecygroup.com/@tu-marca):*
Elige entre *4 plantillas* profesionales (*Ejecutiva, Autor, Minimal y Cristal*), sube tu logotipo y configura tus colores. Además, con tu cuenta gratis (\$0 COP, sin tarjeta) puedes entrar hoy mismo a tu panel y probar la vista previa interactiva antes de activar un plan.

2️⃣ *Tu propio Agente IA 24/7 (con el nombre que tú elijas):*
Puedes bautizar a tu asistente como quieras y ponerle tu propio avatar (foto PNG propia sin costo o avatar generado con IA). Atiende día y noche únicamente con tu inventario real, resuelve dudas y captura prospectos directamente en tu panel sin inventar precios ni mezclar inmuebles de terceros.

3️⃣ *CRM «Mis Inmuebles» + Fichas PDF en 1 clic:*
Organiza tus ofertas, búsquedas, clientes y estados en un solo tablero. Desde cada inmueble generas fichas PDF listas para enviar:
• *Con Tu Marca:* con tu logo, colores y datos de contacto para tus clientes.
• *Marca Blanca Neutra:* sin tus datos ni teléfonos, para compartir de forma segura con otros colegas.

🔎 *Pruébalo ahora mismo:*
👉 Ver planes y beneficios: https://vecygroup.com/planes
👉 Entrar a mi panel y vista previa: https://vecygroup.com/agent-dashboard

🌆 *Hoy miércoles a las 6:00 p. m. (Ep. 4):* Los Talentos de JanIA 24/7 (Estudios de Títulos, Avalúos ACM, Predial/IDU/RUES y Flyers).`,
    groupPreambleText: `@todos

🌐🤖 *EPISODIO 3: TU PROPIO SITIO WEB, CRM Y AGENTE IA 24/7*

Más que un portal: en *VECY Bienes Raíces* tienes tu propia oficina inmobiliaria digital lista para trabajar contigo todo el día:

• *Tu propio Sitio Web (vecygroup.com/@tu-marca):* con *4 plantillas* (*Ejecutiva, Autor, Minimal y Cristal*), tu logo y tus colores. Incluso con cuenta gratis puedes probar la vista previa en tu panel.
• *Tu propio Agente IA 24/7:* tú eliges el *nombre* y el *avatar* (PNG propio sin costo o IA). Responde solo con tu inventario real y guarda prospectos en tu panel sin inventar precios.
• *CRM «Mis Inmuebles» + Fichas PDF en 1 clic:* *Con Tu Marca* para clientes o *Marca Blanca Neutra* para compartir seguro con colegas.

📖 Lee la guía completa en nuestro Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}
👉 Mira los planes: https://vecygroup.com/planes | Panel: https://vecygroup.com/agent-dashboard

👇 *Cuéntanos en la encuesta cuál herramienta te urge más para crecer en 2027:*`,
    publicSocialCopy: `🏢✨ En VECY Bienes Raíces no solo conectamos inmuebles: equipamos a los asesores e inmobiliarias de Colombia con su propia oficina digital en un solo lugar.

🌐 Tu propio Sitio Web (vecygroup.com/@tu-marca) con 4 plantillas profesionales, tu logo y tus colores.
🤖 Tu propio Agente IA 24/7 con el nombre y avatar que tú elijas, entrenado únicamente con tu inventario real para atender dudas y capturar clientes sin inventar precios.
📊 CRM «Mis Inmuebles» y fichas PDF en 1 clic: Con Tu Marca (para tus clientes) o Marca Blanca Neutra (para compartir con colegas de forma segura).

Conoce los planes o entra gratis a probar la vista previa en tu panel:
👉 https://vecygroup.com/planes
👉 https://vecygroup.com/agent-dashboard`,
    groupPoll: {
      question: "¿Cuál herramienta te urge más para crecer en 2027? 🌐",
      options: [
        "🌐 Mi propio Sitio Web con 4 plantillas",
        "🤖 Mi Agente IA 24/7 con nombre propio",
        "📄 Fichas PDF Con Marca y Marca Blanca",
        "📊 CRM «Mis Inmuebles» todo en uno",
      ],
      selectableCount: 1,
    },
    pollTargets: ["canal", "grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 4,
    dateStr: "2026-12-30",
    dayLabel: "Mié 30 dic",
    slot: "evening",
    timeLabel: "6:00 p. m.",
    title: "Los Talentos de JanIA 24/7 (Títulos, Avalúos ACM, Trámites y Flyers)",
    hookBadge: "TALENTOS JANIA",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia04-talentos-jania.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia04-talentos-jania.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia04-talentos-jania.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia04-talentos-jania.mp4",
    mediaBrief:
      "JanIA rodeada de 4 íconos dorados: documento con lupa (Títulos), gráfica (Avalúo ACM), sello verde (Predial/IDU/RUES) y flyer creativo: 'LOS TALENTOS DE JANIA 24/7' (1080×1080).",
    channelFullText: `🧠⚖️ *EPISODIO 4 — ¡CONOCE TODOS LOS TALENTOS DE JANIA 24/7!*

JanIA no solo hace MATCH entre ofertas y demandas. Hoy es tu mano derecha inmobiliaria en Colombia:

📑 *Estudios jurídicos de documentos:* analiza Certificados de Tradición y Libertad, escrituras, gravámenes, embargos y falsa tradición.
📊 *Avalúos comerciales ACM:* compara y sustenta precios reales de mercado con criterio profesional.
🧾 *Consultas rápidas:* Predial, IDU y RUES.
📝 *Minutas y cartas en PDF membretado:* listas para descargar y firmar.
🎨 *Flyers creativos:* con tus fotos reales del inmueble.

Háblale ahora mismo en nuestro chat web o en el Grupo 2 oficial:
👉 https://vecygroup.com/jania

☀️ *Mañana jueves 31 dic, 9:00 a. m. (Ep. 5):* Vecy Agenda Pro y Blindaje Legal (Leyes 1581 y 527).`,
    groupPreambleText: `@todos

🧠⚖️ *EPISODIO 4: LOS TALENTOS DE JANIA 24/7*

Además del motor de MATCH, *JanIA* te ayuda en segundos con estudios de *Tradición y Libertad*, *avalúos ACM*, consultas de *Predial/IDU/RUES*, *minutas PDF membretadas* y *flyers con tus fotos reales*.

👉 Pruébala en https://vecygroup.com/jania
📖 Lee todo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *¿Cuál talento de JanIA usas o quieres probar primero?*`,
    publicSocialCopy: `🛡️📄 ¿Vas a comprar, vender o arrendar y te preocupan los papeles?

JanIA, la inteligencia artificial de VECY Bienes Raíces, te orienta con claridad sobre certificados de tradición y libertad, avalúos, trámites, impuestos y contratos en Colombia — y siempre con el respaldo humano de Eduardo y Jani (+57 316 656 9719).

Pruébala ahora: https://vecygroup.com/jania`,
    groupPoll: {
      question: "¿Qué talento de JanIA te salva más el día a día? 🧠",
      options: [
        "📑 Estudios de Tradición y Libertad / escrituras",
        "📊 Avalúos comerciales ACM",
        "🧾 Consultas Predial / IDU / RUES",
        "🎨 Flyers y minutas PDF membretadas",
      ],
      selectableCount: 1,
    },
    pollTargets: ["grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 5,
    dateStr: "2026-12-31",
    dayLabel: "Jue 31 dic",
    slot: "morning",
    timeLabel: "9:00 a. m.",
    title: "Vecy Agenda Pro + Blindaje Legal (Leyes 1581 y 527)",
    hookBadge: "VISITAS SEGURAS",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia05-agenda-blindaje-legal.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia05-agenda-blindaje-legal.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia05-agenda-blindaje-legal.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia05-agenda-blindaje-legal.mp4",
    mediaBrief:
      "Escudo dorado junto a smartphone con calendario 'Cita confirmada · Identidad en validación' y check verde: 'VISITAS MÁS SEGURAS · LEY 1581 Y LEY 527' (1080×1080).",
    channelFullText: `🛡️📅 *EPISODIO 5 — VISITAS SEGURAS CON VECY AGENDA PRO*

El mayor miedo del asesor y del propietario es abrirle la puerta a un desconocido o perder una comisión por falta de soporte. En *VECY* cada paso queda blindado:

✅ *Agendamiento profesional (/agenda):* por inmueble, por tienda o por servicio.
✅ *Ley 1581 de 2012:* autorización expresa de tratamiento de datos antes de validar identidad.
✅ *Ley 527 de 1999:* acuerdos y registros electrónicos trazables con sello digital.
✅ *Cero clientes perdidos:* si un portal estatal falla temporalmente, la cita queda guardada en revisión sin bloquear al cliente.

Conoce Vecy Agenda Pro:
👉 https://vecygroup.com/agenda

🎆 *Esta tarde a las 6:00 p. m. (Ep. 6 — ESPECIAL FIN DE AÑO):* Nuestro mensaje especial de despedida 2026 y bienvenida al 2027.`,
    groupPreambleText: `@todos

🛡️📅 *EPISODIO 5: VISITAS SEGURAS + LEY 1581 Y LEY 527*

Agenda tus visitas y asesorías en https://vecygroup.com/agenda con autorización expresa de datos (*Ley 1581*), trazabilidad electrónica (*Ley 527*) y respaldo aunque fallen portales estatales.

📖 Lee el detalle en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos en la encuesta:*`,
    publicSocialCopy: `🔐🏡 Tu seguridad va primero antes de cada visita

En VECY Bienes Raíces cada cita queda agendada y respaldada bajo la Ley 1581 (protección de tus datos personales) y la Ley 527 (trazabilidad electrónica), para que propietarios y compradores visiten con total confianza.

Agenda tu visita o asesoría: https://vecygroup.com/agenda`,
    groupPoll: {
      question: "¿Qué valoras más al coordinar una visita inmobiliaria? 🛡️",
      options: [
        "🔐 Verificación de identidad antes de abrir la puerta",
        "⚖️ Respaldo electrónico Ley 1581 y Ley 527",
        "📅 Calendario ordenado sin perder clientes",
        "🤝 Acompañamiento de VECY en todo el cierre",
      ],
      selectableCount: 1,
    },
    pollTargets: ["grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 6,
    dateStr: "2026-12-31",
    dayLabel: "Jue 31 dic",
    slot: "evening",
    timeLabel: "6:00 p. m.",
    isSpecial: true,
    title: "🎆 ESPECIAL FIN DE AÑO 2026 → 2027: Gracias y Feliz Año Nuevo",
    hookBadge: "ESPECIAL 31 DIC",
    imagePath: "client/public/assets/jania/lanzamiento-2027/especial-31dic-fin-de-ano.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/especial-31dic-fin-de-ano.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/especial-31dic-fin-de-ano.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/especial-31dic-fin-de-ano.mp4",
    mediaBrief:
      "ESPECIAL FIN DE AÑO (1080×1080 + Video MP4): Eduardo, Jani y JanIA brindando con luces doradas sobre Bogotá de noche: '¡GRACIAS 2026! BIENVENIDO 2027 · VECY BIENES RAÍCES'.",
    channelFullText: `🎆🥂 *ESPECIAL FIN DE AÑO — ¡GRACIAS POR CREER EN UN 2026 INOLVIDABLE!*

Hoy cerramos un año de retos, aprendizajes y grandes avances junto a ustedes. De corazón, *Eduardo A. Rivera, Jani Alves y JanIA* queremos darles las gracias a cada colega inmobiliario, propietario, comprador e inversionista que confió en *VECY Bienes Raíces*.

✨ *En 2026 dimos el salto:*
• De chats dispersos a un *Súper Portal con Barra Mágica de MATCH*.
• De procesos lentos a *JanIA 24/7* apoyando análisis, documentos y cruces reales.
• De desconfianza a *reglas claras, trazables y colaborativas*.

🚀 *Lo mejor apenas comienza en 2027:* más negocios cerrados en equipo, más tecnología humana y la red inmobiliaria más inteligente y transparente de Colombia.

Les deseamos una noche llena de paz, salud, familia y prosperidad. *¡Feliz Año Nuevo 2027!* 🥂✨

🌐 https://vecygroup.com
☀️ *Mañana viernes 1 de enero, 9:00 a. m. (Ep. 7):* Bolsa Colaborativa 40/10/10/40.`,
    groupPreambleText: `@todos

🎆🥂 *¡FELIZ AÑO NUEVO 2027 DE PARTE DE EDUARDO, JANI Y JANIA!*

Gracias por ser parte de esta comunidad que está transformando la finca raíz en Colombia. Que este 2027 llegue cargado de salud, paz en sus hogares, alianzas honestas y muchos cierres exitosos.

📖 Lee nuestro mensaje completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos cuál es tu meta principal para este 2027:*`,
    publicSocialCopy: `🎆🥂 ¡Gracias por acompañarnos en 2026 y bienvenido 2027!

En VECY Bienes Raíces celebramos a cada familia que encontró su hogar, a cada propietario que confió en nosotros y a cada colega que apostó por trabajar de forma más transparente y colaborativa.

Que el 2027 nos traiga salud, tranquilidad y nuevos sueños cumplidos.
¡Feliz Año Nuevo! ✨
— Eduardo A. Rivera, Jani Alves y JanIA · https://vecygroup.com`,
    groupPoll: {
      question: "¿Cuál es tu gran meta inmobiliaria para este 2027? 🎆",
      options: [
        "💰 Cerrar el doble de negocios con MATCH IA",
        "🤝 Construir más alianzas limpias 40/10/10/40",
        "🌐 Tener mi propio sitio web y Agente IA",
        "🏡 Comprar o invertir en propiedad raíz",
      ],
      selectableCount: 1,
    },
    pollTargets: ["canal", "grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 7,
    dateStr: "2027-01-01",
    dayLabel: "Vie 1 ene",
    slot: "morning",
    timeLabel: "9:00 a. m.",
    title: "Bolsa Colaborativa 40/10/10/40: Vende en Equipo (Máx. 7 Promotores)",
    hookBadge: "40 / 10 / 10 / 40",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia06-bolsa-40101040.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia06-bolsa-40101040.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia06-bolsa-40101040.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia06-bolsa-40101040.mp4",
    mediaBrief:
      "Gráfico circular limpio estilo vidrio esmerilado negro/oro/verde: '40% Captador · 10% Bolsa (7 promotores) · 10% VECY · 40% Colocador' — 'BOLSA COLABORATIVA' (1080×1080).",
    channelFullText: `🤝💰 *EPISODIO 7 — BOLSA COLABORATIVA 40 / 10 / 10 / 40*

Arrancamos el 2027 vendiendo en equipo. ¿Tienes redes, comunidad o clientes pero pocos inmuebles propios?
En la *Bolsa Colaborativa de VECY* puedes promover inmuebles reales *(máximo 7 colegas promotores por propiedad)*:

• *40 %* para quien capta el inmueble.
• *40 %* para quien trae al comprador final.
• *10 %* para VECY (tecnología, IA y soporte).
• *10 %* repartido por puntos entre los promotores que difundieron el inmueble.
🔥 *¡Y si tú difundes Y además traes al comprador, sumas el 40 % + tu cuota del 10 %!*

Enlace limpio sin datos del captador y aceptación digital *Ley 527*:
👉 https://vecygroup.com/red-colaboracion
👉 https://vecygroup.com/bolsa

🌆 *Hoy a las 6:00 p. m. (Ep. 8 — Cierre):* 8+ años de historia real y los 4 planes claros en español.`,
    groupPreambleText: `@todos

🤝💰 *EPISODIO 7: BOLSA COLABORATIVA 40/10/10/40*

Promueve inmuebles reales (máx. *7 colegas por propiedad*) con enlace limpio sin exponer al captador y gana puntos por difusión. Y si traes al comprador, acumulas *40 % + tu parte del 10 %*.

👉 https://vecygroup.com/bolsa
📖 Lee el detalle en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Vota en la encuesta:*`,
    publicSocialCopy: `🚀🏠 Cuando publicas con un asesor de la red VECY, no dependes de una sola persona: hasta 7 colegas verificados ayudan a promover tu inmueble de forma ordenada, cuidando tus datos y tu privacidad.

Conoce cómo funciona: https://vecygroup.com/red-colaboracion`,
    groupPoll: {
      question: "¿Cómo te gustaría aprovechar la Bolsa Colaborativa 40/10/10/40? 🤝",
      options: [
        "📢 Promover inmuebles y sumar puntos por clics",
        "🏠 Subir mis captaciones para que otros me apoyen",
        "🎯 Traer compradores y ganar el 40 % + cuota",
        "🔥 ¡Usarla de las dos formas en 2027!",
      ],
      selectableCount: 1,
    },
    pollTargets: ["grupo1", "grupo2", "grupo3"],
  },
  {
    episode: 8,
    dateStr: "2027-01-01",
    dayLabel: "Vie 1 ene",
    slot: "evening",
    timeLabel: "6:00 p. m.",
    title: "Quiénes Somos (8+ Años Reales) y Planes Claros en Español",
    hookBadge: "EMPIEZA GRATIS",
    imagePath: "client/public/assets/jania/lanzamiento-2027/dia07-historia-y-planes.jpg",
    imageUrl: "/assets/jania/lanzamiento-2027/dia07-historia-y-planes.jpg",
    videoPath: "client/public/assets/jania/lanzamiento-2027/dia07-historia-y-planes.mp4",
    videoUrl: "/assets/jania/lanzamiento-2027/dia07-historia-y-planes.mp4",
    mediaBrief:
      "Eduardo y Jani / logo VECY + JanIA con línea '2018 → 2026 · 8+ Años' y resumen limpio de 4 planes (Gratis $0, Profesional $69.900, Inmobiliaria $129.900, Corporativo IA $189.900) (1080×1080).",
    channelFullText: `🏛️🌱 *EPISODIO 8 — 8+ AÑOS REALES Y PLANES CLAROS PARA EMPEZAR HOY*

Detrás de *VECY Bienes Raíces* estamos *Eduardo A. Rivera* y *Jani Alves*:
• *100 % digital desde 2018*, compromiso verde (cero papel y cero avisos en ventanas).
• Tecnología propia + *Inteligencia Artificial JanIA 24/7* + respaldo jurídico.

Elige cómo empezar hoy (sin contratos forzosos, cancelas cuando quieras):
🟢 *Plan Gratis ($0):* motor privado de MATCH (3 fichas / 15 días) + 8 cargas IA + Grupo Oficial.
🥇 *Plan Profesional ($69.900/mes):* 20 fichas en Tienda pública web + sitio propio + botón WhatsApp + alertas privadas.
🏢 *Plan Inmobiliaria ($129.900/mes):* hasta 5 colegas + 60 fichas web + Agente IA 24/7 + dominio propio.
👑 *Plan Corporativo IA ($189.900/mes):* hasta 10 colegas + 150 fichas web + marca blanca total.

*(2 meses gratis en pago anual · Pago seguro con PSE, tarjetas y Nequi).*

👉 Empieza hoy mismo: https://vecygroup.com/planes
📖 Nuestra historia: https://vecygroup.com/historia`,
    groupPreambleText: `@todos

🏛️🌱 *EPISODIO 8: 8+ AÑOS DE RESPALDO + PLANES CLAROS EN ESPAÑOL*

Empieza *Gratis ($0)* en el motor privado de MATCH o activa desde *Plan Profesional ($69.900/mes)* tu publicación en la Tienda pública web, tu sitio propio, tu Agente IA y tus alertas privadas.

👉 https://vecygroup.com/planes
📖 Lee el resumen completo en el Canal Oficial 👉 ${VECY_OFFICIAL_CHANNEL_LINK}

👇 *Cuéntanos con qué plan arrancas este 2027:*`,
    publicSocialCopy: `🤝🌱 Respaldo real, 100 % digital y sin vueltas

Más de 8 años ayudando a familias e inversionistas en Colombia con transparencia, cero papel y tecnología que ahorra tiempo.

Conoce nuestra historia y empieza gratis hoy:
👉 https://vecygroup.com/historia
👉 https://vecygroup.com/planes`,
    groupPoll: {
      question: "¿Con qué plan te gustaría arrancar este 2027 en VECY? 🚀",
      options: [
        "🟢 Plan Gratis ($0) para probar MATCH",
        "🥇 Plan Profesional ($69.900/mes)",
        "🏢 Plan Inmobiliaria ($129.900/mes · 5 colegas)",
        "👑 Plan Corporativo IA ($189.900/mes · 10 colegas)",
      ],
      selectableCount: 1,
    },
    pollTargets: ["canal", "grupo1", "grupo2", "grupo3"],
  },
];

export interface Launch2027PersistState {
  enabled: boolean;
  completed: boolean;
  sentEpisodes: Record<
    string,
    {
      sentAt: string;
      results: Array<{ target: string; ok: boolean; detail?: string }>;
    }
  >;
  inFlightEpisodes?: Record<string, string>;
}

const LAUNCH_2027_IN_FLIGHT_TTL_MS = 15 * 60 * 1000;
const launch2027InFlightEpisodes = new Set<number>();

let memoryState: Launch2027PersistState = {
  enabled: true,
  completed: false,
  sentEpisodes: {},
  inFlightEpisodes: {},
};

export function resetLaunch2027ForTests(): void {
  launch2027InFlightEpisodes.clear();
  memoryState = { enabled: true, completed: false, sentEpisodes: {}, inFlightEpisodes: {} };
}

export function getBogotaDateStr(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "12";
  const d = parts.find((p) => p.type === "day")?.value ?? "29";
  return `${y}-${m}-${d}`;
}

export function resolveLaunch2027EpisodeForSlot(
  dateStr: string,
  slot: LaunchSlot,
): number | null {
  const found = LAUNCH_2027_EPISODES.find(
    (ep) => ep.dateStr === dateStr && ep.slot === slot,
  );
  return found ? found.episode : null;
}

export function inspectEpisodeMediaAvailability(ep: Launch2027EpisodeDef): {
  hasImage: boolean;
  hasVideo: boolean;
  mediaReady: boolean;
} {
  const checkFile = (relPath?: string): boolean => {
    if (!relPath) return false;
    try {
      const abs = path.resolve(process.cwd(), relPath);
      if (!fs.existsSync(abs)) return false;
      return fs.statSync(abs).size > 10_000;
    } catch {
      return false;
    }
  };
  const hasImage = checkFile(ep.imagePath);
  const hasVideo = checkFile(ep.videoPath);
  return { hasImage, hasVideo, mediaReady: hasImage || hasVideo };
}

async function loadStateFromDb(): Promise<Launch2027PersistState> {
  if (process.env.NODE_ENV === "test") return memoryState;
  try {
    const db = await getDb();
    if (!db) return memoryState;
    const rows = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, LAUNCH_2027_SESSION_KEY))
      .limit(1);
    const data = rows[0]?.sessionData as Partial<Launch2027PersistState> | undefined;
    if (data && typeof data === "object") {
      memoryState = {
        enabled: data.enabled !== undefined ? Boolean(data.enabled) : true,
        completed: Boolean(data.completed),
        sentEpisodes:
          data.sentEpisodes && typeof data.sentEpisodes === "object" ? data.sentEpisodes : {},
        inFlightEpisodes:
          data.inFlightEpisodes && typeof data.inFlightEpisodes === "object"
            ? data.inFlightEpisodes
            : {},
      };
    }
  } catch {
    // Usar estado en memoria si falla lectura temporal
  }
  return memoryState;
}

async function saveStateToDb(state: Launch2027PersistState): Promise<void> {
  memoryState = state;
  if (process.env.NODE_ENV === "test") return;
  try {
    const db = await getDb();
    if (!db) return;
    const existing = await db
      .select({ jid: pendingSessions.jid })
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, LAUNCH_2027_SESSION_KEY))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(pendingSessions)
        .set({ sessionData: state, updatedAt: new Date() })
        .where(eq(pendingSessions.jid, LAUNCH_2027_SESSION_KEY));
    } else {
      await db.insert(pendingSessions).values({
        jid: LAUNCH_2027_SESSION_KEY,
        sessionData: state,
      });
    }
  } catch {
    // No interrumpir flujo tras envío
  }
}

export async function setLaunch2027Enabled(enabled: boolean): Promise<Launch2027PersistState> {
  const current = await loadStateFromDb();
  const next: Launch2027PersistState = { ...current, enabled };
  await saveStateToDb(next);
  return next;
}

export async function isRoutineBroadcastPausedForLaunch2027Campaign(
  now: Date = new Date(),
): Promise<{ paused: boolean; reason: string }> {
  const state = await loadStateFromDb();
  if (!state.enabled) {
    return { paused: false, reason: "launch_2027_disabled" };
  }
  if (state.completed || Object.keys(state.sentEpisodes).length >= LAUNCH_2027_EPISODES.length) {
    return { paused: false, reason: "launch_2027_completed" };
  }
  if (getBogotaDateStr(now) < LAUNCH_2027_START_DATE) {
    return { paused: false, reason: "before_launch_2027_window" };
  }
  return { paused: true, reason: "paused_during_launch_2027_campaign" };
}

export async function getLaunch2027Status(now: Date = new Date()) {
  const state = await loadStateFromDb();
  const pauseStatus = await isRoutineBroadcastPausedForLaunch2027Campaign(now);
  const episodes = LAUNCH_2027_EPISODES.map((ep) => {
    const media = inspectEpisodeMediaAvailability(ep);
    return {
      episode: ep.episode,
      dateStr: ep.dateStr,
      dayLabel: ep.dayLabel,
      slot: ep.slot,
      timeLabel: ep.timeLabel,
      isSpecial: Boolean(ep.isSpecial),
      title: ep.title,
      hookBadge: ep.hookBadge,
      imagePath: ep.imagePath,
      imageUrl: ep.imageUrl,
      videoPath: ep.videoPath ?? null,
      videoUrl: ep.videoUrl ?? null,
      mediaBrief: ep.mediaBrief,
      hasImage: media.hasImage,
      hasVideo: media.hasVideo,
      mediaReady: media.mediaReady,
      channelFullText: ep.channelFullText,
      groupPreambleText: ep.groupPreambleText,
      publicSocialCopy: ep.publicSocialCopy,
      groupPoll: ep.groupPoll,
      pollTargets: ep.pollTargets,
      sentInfo: state.sentEpisodes[String(ep.episode)] || null,
    };
  });

  return {
    enabled: state.enabled,
    completed: state.completed,
    routineBroadcastsPaused: pauseStatus.paused,
    routinePauseReason: pauseStatus.reason,
    sentCount: Object.keys(state.sentEpisodes).length,
    readyMediaCount: episodes.filter((e) => e.mediaReady).length,
    totalEpisodes: LAUNCH_2027_EPISODES.length,
    episodes,
  };
}

export type Launch2027DispatchSenderFn = (payload: {
  targetRole: LaunchTargetRole;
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

export async function dispatchLaunch2027Episode(
  episodeNumber: number,
  options?: { force?: boolean; customSender?: Launch2027DispatchSenderFn },
): Promise<{
  episode: number;
  skippedAlreadySent: boolean;
  inProgress?: boolean;
  sentAt: string;
  results: Array<{ target: string; ok: boolean; detail?: string }>;
}> {
  const ep = LAUNCH_2027_EPISODES.find((c) => c.episode === episodeNumber);
  if (!ep) {
    throw new Error(`Episodio inválido: ${episodeNumber}. Debe estar entre 1 y ${LAUNCH_2027_EPISODES.length}.`);
  }

  // Capa 1: candado sincrónico en memoria ANTES del primer await
  if (launch2027InFlightEpisodes.has(episodeNumber)) {
    console.warn(`[LAUNCH-2027] ⏭️ Episodio #${episodeNumber} ya está en curso; omitiendo despacho concurrente.`);
    return {
      episode: episodeNumber,
      skippedAlreadySent: true,
      inProgress: true,
      sentAt: new Date().toISOString(),
      results: [],
    };
  }
  launch2027InFlightEpisodes.add(episodeNumber);

  try {
    const episodeKey = String(episodeNumber);
    const state = await loadStateFromDb();
    const existingSent = state.sentEpisodes[episodeKey];
    if (existingSent && !options?.force) {
      return {
        episode: episodeNumber,
        skippedAlreadySent: true,
        sentAt: existingSent.sentAt,
        results: existingSent.results,
      };
    }

    // Capa 2: candado persistido en PostgreSQL contra concurrencia/reinicios (TTL 15 min)
    const inFlightAt = state.inFlightEpisodes?.[episodeKey];
    if (!options?.force && inFlightAt) {
      const ageMs = Date.now() - Date.parse(inFlightAt);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < LAUNCH_2027_IN_FLIGHT_TTL_MS) {
        console.warn(`[LAUNCH-2027] ⏭️ Episodio #${episodeNumber} reclamado en BD (${Math.round(ageMs / 1000)}s atrás); omitiendo duplicado.`);
        return {
          episode: episodeNumber,
          skippedAlreadySent: true,
          inProgress: true,
          sentAt: inFlightAt,
          results: [],
        };
      }
    }

    const media = inspectEpisodeMediaAvailability(ep);
    if (!media.mediaReady && !options?.customSender) {
      throw new Error(
        `Aún falta subir la imagen o video de este episodio (${ep.imagePath}).`,
      );
    }

    if (process.env.NODE_ENV === "test" && !options?.customSender) {
      throw new Error("En NODE_ENV=test debes proporcionar customSender para simular la Campaña 2027.");
    }

    let sender: Launch2027DispatchSenderFn | undefined = options?.customSender;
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
                : { ok: false, detail: result.error || "WhatsApp no confirmó la encuesta del Canal" };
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
              : { ok: false, detail: "WhatsApp no confirmó la encuesta del grupo" };
          }

          const absPath = path.resolve(process.cwd(), payload.mediaPath || ep.imagePath);
          if (!fs.existsSync(absPath)) {
            return { ok: false, detail: `Archivo multimedia no encontrado: ${absPath}` };
          }
          const mediaBuffer = fs.readFileSync(absPath);
          const content =
            payload.kind === "video"
              ? { video: mediaBuffer, mimetype: "video/mp4", caption: payload.caption || "" }
              : { image: mediaBuffer, mimetype: "image/jpeg", caption: payload.caption || "" };

          const sent = await janiaMatchBot.queuedSend(payload.jid, content, {
            allowGroupMessage: payload.targetRole !== "canal",
            mentionAll: Boolean(payload.mentionAll),
          });
          const messageId = sent?.key?.id;
          return messageId
            ? { ok: true, detail: messageId }
            : { ok: false, detail: "WhatsApp no confirmó el despacho multimedia" };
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
      sentEpisodes: state.sentEpisodes,
      inFlightEpisodes: {
        ...(state.inFlightEpisodes || {}),
        [episodeKey]: claimedAtIso,
      },
    });

    const results: Array<{ target: string; ok: boolean; detail?: string }> = [];
    let markedSent = false;
    try {
      const pause = async () => {
        if (!options?.customSender) await sleep(2800);
      };
      const send = sender;

      const hasImgToSend = media.hasImage;
      const hasVidToSend = media.hasVideo;

      const sendEpisodeToTarget = async (
        targetRole: LaunchTargetRole,
        jid: string,
        caption: string,
      ) => {
        const mentionAll = targetRole !== "canal";
        const baseLabel = mentionAll ? `${targetRole}_mensaje` : "canal_oficial";
        let mediaOk = false;

        if (hasImgToSend && hasVidToSend && ep.videoPath) {
          const imgRes = await send({
            targetRole,
            kind: "image",
            jid,
            caption,
            mediaPath: ep.imagePath,
            mentionAll,
          });
          results.push({ target: `${baseLabel}_imagen`, ...imgRes });
          await pause();

          const vidRes = await send({
            targetRole,
            kind: "video",
            jid,
            mediaPath: ep.videoPath,
            mentionAll: false,
          });
          results.push({ target: baseLabel, ...vidRes });
          await pause();
          mediaOk = imgRes.ok && vidRes.ok;
        } else if (hasImgToSend) {
          const imgRes = await send({
            targetRole,
            kind: "image",
            jid,
            caption,
            mediaPath: ep.imagePath,
            mentionAll,
          });
          results.push({ target: baseLabel, ...imgRes });
          await pause();
          mediaOk = imgRes.ok;
        } else if (hasVidToSend && ep.videoPath) {
          const vidRes = await send({
            targetRole,
            kind: "video",
            jid,
            caption,
            mediaPath: ep.videoPath,
            mentionAll,
          });
          results.push({ target: baseLabel, ...vidRes });
          await pause();
          mediaOk = vidRes.ok;
        }

        if (ep.pollTargets.includes(targetRole)) {
          const pollTarget = `${targetRole}_encuesta`;
          if (!mediaOk && hasImgToSend && hasVidToSend) {
            results.push({ target: pollTarget, ok: false, detail: "Falta confirmar el despacho multimedia" });
            return;
          }
          const pollRes = await send({
            targetRole,
            kind: "poll",
            jid,
            poll: {
              question: ep.groupPoll.question,
              options: [...ep.groupPoll.options],
              selectableCount: ep.groupPoll.selectableCount,
            },
          });
          results.push({ target: pollTarget, ...pollRes });
          await pause();
        }
      };

      if ((canalJid && !canalJid.startsWith("canal_oficial@")) || options?.customSender) {
        await sendEpisodeToTarget("canal", canalJid, ep.channelFullText);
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
        await sendEpisodeToTarget(grp.role, grp.jid, ep.groupPreambleText);
      }

      const nowIso = new Date().toISOString();
      const latestState = await loadStateFromDb();
      const nextInFlight = { ...(latestState.inFlightEpisodes || {}) };
      delete nextInFlight[episodeKey];

      if (results.some((r) => r.ok)) {
        const nextSent = {
          ...latestState.sentEpisodes,
          [episodeKey]: { sentAt: nowIso, results },
        };
        const allDone = Object.keys(nextSent).length >= LAUNCH_2027_EPISODES.length;
        await saveStateToDb({
          enabled: latestState.enabled,
          completed: allDone,
          sentEpisodes: nextSent,
          inFlightEpisodes: nextInFlight,
        });
        markedSent = true;
      } else {
        await saveStateToDb({
          ...latestState,
          inFlightEpisodes: nextInFlight,
        });
        markedSent = true;
      }

      return {
        episode: episodeNumber,
        skippedAlreadySent: false,
        sentAt: nowIso,
        results,
      };
    } finally {
      if (!markedSent) {
        const latestState = await loadStateFromDb();
        const nextInFlight = { ...(latestState.inFlightEpisodes || {}) };
        delete nextInFlight[episodeKey];
        await saveStateToDb({
          ...latestState,
          inFlightEpisodes: nextInFlight,
        });
      }
    }
  } finally {
    launch2027InFlightEpisodes.delete(episodeNumber);
  }
}

export async function dispatchScheduledLaunch2027Slot(
  slot: LaunchSlot,
  now: Date = new Date(),
  customSender?: Launch2027DispatchSenderFn,
): Promise<{ executed: boolean; reason?: string; episode?: number }> {
  const state = await loadStateFromDb();
  if (!state.enabled) {
    return { executed: false, reason: "launch_2027_paused" };
  }
  if (state.completed) {
    return { executed: false, reason: "launch_2027_completed" };
  }

  const dateStr = getBogotaDateStr(now);
  const episode = resolveLaunch2027EpisodeForSlot(dateStr, slot);
  if (!episode) {
    return { executed: false, reason: "no_episode_scheduled_today" };
  }

  const ep = LAUNCH_2027_EPISODES.find((e) => e.episode === episode)!;
  const media = inspectEpisodeMediaAvailability(ep);
  if (!media.mediaReady) {
    return { executed: false, reason: "media_pending_upload", episode };
  }

  const res = await dispatchLaunch2027Episode(episode, {
    force: false,
    customSender,
  });
  if (res.skippedAlreadySent) {
    return {
      executed: false,
      reason: res.inProgress ? "already_in_progress" : "already_sent",
      episode,
    };
  }
  return { executed: true, episode };
}
