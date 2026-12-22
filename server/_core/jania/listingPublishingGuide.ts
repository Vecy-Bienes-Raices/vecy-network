/**
 * Guía pedagógica oficial de JanIA para ayudar a los colegas a publicar
 * ofertas y requerimientos de forma clara y conseguir más coincidencias (v35.00).
 */

export const PUBLISHING_COACH_PRINCIPLES: readonly string[] = [
  "1. Pon arriba el negocio y el tipo exacto (ej: \"VENTA · Apartamento\", \"BUSCO EN ARRIENDO · Casa\"), sin mezclar palabras de venta y arriendo si no aplica a ambos.",
  "2. Escribe siempre ciudad y barrio exacto (evita dejar solo \"norte\", \"Bogotá\" o nombres genéricos).",
  "3. Escribe el precio o presupuesto completo en una línea clara (ej: \"Precio: $850 millones\" o \"Presupuesto máximo: $900 millones\"). Si es una ganga o remate, dilo expresamente (\"Ganga\" / \"Precio de oportunidad\").",
  "4. En arriendo, aclara siempre si la administración va incluida o aparte y su valor mensual (ej: \"Canon $7.000.000 administración incluida (admin $1.300.000)\" o \"Canon $3.800.000 + admin $400.000\").",
  "5. Separa lo obligatorio de lo deseable (ej: \"Indispensable: 3 habitaciones, no primer piso, terraza privada\" vs \"Ojalá: vista verde\") y usa rangos claros si el cliente es flexible (ej: \"Área de 100 a 130 m²\" o \"Mínimo 100 m²\").",
  "6. Deja tu teléfono en una línea aparte con \"WhatsApp:\" y completa lo básico (área, habitaciones, baños, parqueaderos, piso y estrato) para evitar confusiones con cifras de precio.",
];

export function buildFriendlyPublishingCoachReply(params: {
  userName?: string | null;
  kind?: "offer" | "demand" | "both";
}): string {
  const saludo = params.userName?.trim()
    ? `¡Hola, ${params.userName.trim()}!`
    : "¡Hola!";
  const kind = params.kind || "both";

  const tips = PUBLISHING_COACH_PRINCIPLES.map((p) => `• ${p}`).join("\n");

  const offerTemplate =
    `🏠 *Ejemplo rápido de OFERTA*\n` +
    `VENTA · Apartamento · Cedritos, Usaquén, Bogotá\n` +
    `• Precio: $850.000.000 (si aplica, escribe "Precio de oportunidad" o "Ganga")\n` +
    `• Administración: $580.000 / mes (en arriendo aclara si va incluida o aparte)\n` +
    `• Área: 105 m² · Piso 5 exterior\n` +
    `• 3 habitaciones · 3 baños · 2 parqueaderos independientes · Depósito · Estrato 4\n` +
    `• Extras confirmados: Balcón / Terraza privada / Club House / CBS\n` +
    `• WhatsApp: +57 3XX XXX XXXX`;

  const demandTemplate =
    `🔎 *Ejemplo rápido de DEMANDA / BÚSQUEDA*\n` +
    `BUSCO EN COMPRA · Apartamento · Cedritos, Colina o Mazurén, Bogotá\n` +
    `• Presupuesto máximo: $900.000.000 (o "Presupuesto abierto" si no tiene tope)\n` +
    `• Área mínima: 100 m² (o rango exacto: "de 100 a 120 m²")\n` +
    `• Habitaciones: 3 exactas (o "2 a 3 habitaciones")\n` +
    `• Mínimo: 2 baños · 2 parqueaderos\n` +
    `• Obligatorio: No primer piso · Balcón (o "Terraza privada")\n` +
    `• Deseable / opcional: Vista verde, cocina abierta\n` +
    `• WhatsApp: +57 3XX XXX XXXX`;

  const templates =
    kind === "offer"
      ? offerTemplate
      : kind === "demand"
        ? demandTemplate
        : `${offerTemplate}\n\n${demandTemplate}`;

  return (
    `${saludo} Mientras más claro y ordenado publiques, más rápido te encuentro coincidencias reales 🤝\n\n` +
    `📌 *6 tips sencillos para conseguir más matches:*\n${tips}\n\n` +
    `${templates}\n\n` +
    `Si quieres, mándame tu anuncio tal como lo tienes y te lo dejo listo y ordenado para publicar.`
  );
}
