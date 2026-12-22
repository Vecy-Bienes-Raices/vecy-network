import { LISTING_REACTIONS } from "./listingReactions";

export const EXTERNAL_GROUP_PARTICIPATION_RULE =
  "En grupos externos, JanIA registra ofertas y demandas elegibles y puede confirmar el registro con un emoji técnico. Guarda silencio en texto y voz, incluso si la mencionan o citan. Los avisos públicos de coincidencias salen únicamente en el Grupo 1 oficial.";

export const GROUP1_REACTION_LEGEND =
  `*Si ofreces un inmueble*\n` +
  `• ${LISTING_REACTIONS.property.sale} Inmueble en venta.\n` +
  `• ${LISTING_REACTIONS.property.rent} Inmueble en arriendo.\n` +
  `• ${LISTING_REACTIONS.property.exchange} Inmueble que se ofrece en permuta o en venta con opción de permuta.\n\n` +
  `*Si buscas un inmueble*\n` +
  `• ${LISTING_REACTIONS.requirement.sale} Búsqueda para comprar.\n` +
  `• ${LISTING_REACTIONS.requirement.rent} Búsqueda para arrendar.\n` +
  `• ${LISTING_REACTIONS.requirement.exchange} Búsqueda con permuta, por ejemplo, para comprar entregando otro inmueble como parte de pago.`;

export const GROUP1_REQUIREMENT_GUIDE =
  `*Antes de publicar un requerimiento, entrevista a tu cliente.* Confirma cuánto puede pagar, si el tope de arriendo incluye administración, qué sectores acepta y para cuándo lo necesita. Distingue lo indispensable de lo deseable. Si importan las alcobas, el ascensor o el parqueadero, indica cuántos o qué tipo. Si pides Club House, terraza privada, balcón en ciertos espacios o cuarto y baño de servicio, escribe esas condiciones completas. Escribe con palabras completas las siglas que puedan prestarse a dudas.\n\n` +
  `Por ejemplo, «Mi cliente busca comprar apartamento en Medellín, Belén o Laureles, hasta $450 millones. Indispensable: mínimo 70 m² y 3 alcobas. Deseable: balcón. Para los próximos tres meses».`;

export const GROUP1_PUBLISHING_GUIDE =
  `*Grupo 1 · Ofertas y Demandas*\n` +
  `Colega, si tienes un inmueble en venta, arriendo o permuta, o tu cliente te encargó buscar uno, publica el aviso en el Grupo 1. Soy JanIA. Comparo las ofertas y las búsquedas de los colegas para que puedan encontrar oportunidades sin revisar grupo por grupo.\n\n` +
  `Mi emoji confirma que registré tu aviso e indica el tipo de negocio. Cuando corresponde avisarte de una coincidencia, te etiqueto en el Grupo 1 con un código #M. Compártelo con el equipo VECY para confirmar disponibilidad y coordinar el siguiente paso.\n\n` +
  `${GROUP1_REACTION_LEGEND}\n\n` +
  `*¿Qué datos poner?* Di si ofreces o buscas, el tipo de inmueble y de negocio, la ciudad, los barrios o sectores, el área y el precio, canon o presupuesto. Si hay permuta, explica qué aceptas o qué puedes entregar.\n\n` +
  GROUP1_REQUIREMENT_GUIDE;

export const OFFICIAL_GROUPS_GUIDE =
  `${GROUP1_PUBLISHING_GUIDE}\n\n` +
  `*Grupo 2 · Consultorio y Tips*\n` +
  `En el Grupo 2 puedes citarme o etiquetarme como @JanIA para plantear una duda inmobiliaria, jurídica, tributaria o de avalúos. Una pregunta corta también sirve para empezar.\n\n` +
  `*Grupo 3 · Proyecto VECY*\n` +
  `En el Grupo 3 conversamos sobre cómo funciona la red, compartimos experiencias y proponemos mejoras.\n\n` +
  `Para que cada colega encuentre lo que necesita, deja las cadenas, la política y la publicidad ajena a finca raíz fuera de estos espacios.`;
