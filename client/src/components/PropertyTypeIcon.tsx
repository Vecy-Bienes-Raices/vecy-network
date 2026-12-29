import React from 'react';

export type VisualPropertyKind =
  | 'apartment'
  | 'building'
  | 'hotel'
  | 'house'
  | 'country_house'
  | 'farm'
  | 'office'
  | 'consultorio'
  | 'warehouse'
  | 'land'
  | 'commercial'
  | 'parking'
  | 'commercial_parking';

export function resolveVisualPropertyKind(
  propertyType?: string | null,
  title?: string | null,
): VisualPropertyKind {
  const rawType = String(propertyType || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const rawTitle = String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const combined = `${rawType} ${rawTitle}`.trim();

  if (rawType === 'commercial_parking' || /parqueadero\s+comercial|estacionamiento\s+comercial|patio\s+(?:de\s+)?tractomulas|tractocamion/.test(combined)) {
    return 'commercial_parking';
  }
  if (rawType === 'parking' || /\b(?:garaje|parqueadero)\b/.test(rawType)) {
    return 'parking';
  }
  if (rawType === 'consultorio' || /\bconsultorio\b/.test(combined)) {
    return 'consultorio';
  }
  if (rawType === 'hotel' || /\b(?:hotel|hostal|apartahotel|aparta\s*hotel)\b/.test(combined)) {
    return 'hotel';
  }
  if (/\bcasa\s+campestre\b|\bcaba[ñn]a\b|\bcabin\b|\bquinta\b|\bvilla\s+campestre\b/.test(combined) || rawType === 'cabin') {
    return 'country_house';
  }
  if (rawType === 'farm' || /\b(?:finca|hacienda|parcela\s+rural)\b/.test(combined)) {
    return 'farm';
  }
  if (rawType === 'warehouse' || /\b(?:bodega|galp[oó]n|nave\s+industrial)\b/.test(combined)) {
    return 'warehouse';
  }
  if (rawType === 'land' || /\b(?:lote|terreno)\b/.test(combined)) {
    return 'land';
  }
  if (rawType === 'office' || /\boficina\b/.test(combined)) {
    return 'office';
  }
  if (rawType === 'commercial' || /\blocal\b/.test(combined)) {
    return 'commercial';
  }
  if (rawType === 'building' || /\bedificio\b/.test(combined)) {
    return 'building';
  }
  if (rawType === 'house' || /\bcasa\b/.test(rawType)) {
    return 'house';
  }
  return 'apartment';
}

interface PropertyTypeIconProps {
  propertyType?: string | null;
  title?: string | null;
  className?: string;
}

export function PropertyTypeIcon({
  propertyType,
  title,
  className = 'w-10 h-10',
}: PropertyTypeIconProps) {
  const kind = resolveVisualPropertyKind(propertyType, title);

  const svgProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true as const,
  };

  switch (kind) {
    case 'apartment':
      // Torre residencial única con balcones y acceso
      return (
        <svg {...svgProps}>
          <rect x="6" y="2.5" width="12" height="19" rx="1.2" />
          <path d="M3 21.5h18" />
          <path d="M9 6h2M13 6h2M9 9.5h2M13 9.5h2M9 13h2M13 13h2" />
          <path d="M10.5 21.5v-4.2a1.5 1.5 0 0 1 3 0v4.2" />
          <path d="M6 10.5h12" strokeOpacity="0.35" />
        </svg>
      );

    case 'building':
      // Conjunto de tres edificios / torres de distinta altura
      return (
        <svg {...svgProps}>
          <path d="M2 21.5h20" />
          <path d="M3.5 21.5V10.5h4.5v11" />
          <path d="M8 21.5V3.5h8v18" />
          <path d="M16 21.5V8.5h4.5v13" />
          <path d="M10.5 7h1M13.5 7h1M10.5 10.5h1M13.5 10.5h1M10.5 14h1M13.5 14h1" />
          <path d="M5 13.5h1.5M5 17h1.5M17.5 12h1.5M17.5 15.5h1.5" />
        </svg>
      );

    case 'hotel':
      // Edificio hotelero con estrella superior y marquesina de entrada
      return (
        <svg {...svgProps}>
          <path d="M12 2.2l.8 1.6 1.7.25-1.25 1.2.3 1.7L12 6.1l-1.55.85.3-1.7-1.25-1.2 1.7-.25L12 2.2z" />
          <path d="M5 21.5V9a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v12.5" />
          <path d="M3 21.5h18" />
          <path d="M8.5 11.5h1.5M14 11.5h1.5M8.5 14.8h1.5M14 14.8h1.5" />
          <path d="M8.5 18.2h7" />
          <path d="M10.2 21.5v-3.3h3.6v3.3" />
        </svg>
      );

    case 'house':
      // Casa tradicional con techo a dos aguas, puerta y ventana
      return (
        <svg {...svgProps}>
          <path d="M3 11.2 12 3.5l9 7.7" />
          <path d="M5.5 9.2V21h13V9.2" />
          <path d="M2.5 21h19" />
          <path d="M9.8 21v-5.5h4.4V21" />
          <rect x="8.2" y="10.5" width="2.4" height="2.4" rx="0.4" />
          <rect x="13.4" y="10.5" width="2.4" height="2.4" rx="0.4" />
        </svg>
      );

    case 'country_house':
      // Casa de campo con arbolito y cerca lateral
      return (
        <svg {...svgProps}>
          <path d="M2 21h20" />
          <path d="M2.8 11.5 8.5 6.8l5.7 4.7" />
          <path d="M4.5 10.2V21h8V10.2" />
          <path d="M7.3 21v-4.2h2.4V21" />
          <circle cx="18.2" cy="10.5" r="2.7" />
          <path d="M18.2 13.2V21" />
          <path d="M13 17.2h8.8M13 19.3h8.8" strokeOpacity="0.8" />
          <path d="M14.8 16v5M21 16v5" strokeOpacity="0.8" />
        </svg>
      );

    case 'farm':
      // Finca / Hacienda con colina suave, casa rural, árbol y cerca
      return (
        <svg {...svgProps}>
          <path d="M2 20.5h20" />
          <path d="M2.5 15.8c3.2-2.6 6.4-2.6 9.5-.8" />
          <path d="M11.2 11.2 15.8 7.5l4.7 3.7" />
          <path d="M12.5 10.2V20.5h6.7V10.2" />
          <path d="M14.7 20.5v-3.8h2.3v3.8" />
          <circle cx="6.2" cy="9.2" r="2.4" />
          <path d="M6.2 11.6V15" />
          <path d="M2.8 17.6h8.2M2.8 19.2h8.2" />
          <path d="M4 16.5v4M7.2 16.5v4M10.2 16.5v4" />
        </svg>
      );

    case 'office':
      // Escritorio ejecutivo con monitor y lámpara
      return (
        <svg {...svgProps}>
          <rect x="6" y="4.5" width="12" height="7.5" rx="1.1" />
          <path d="M12 12v3M9.5 15h5" />
          <path d="M2.8 15h18.4" />
          <path d="M4.2 15v6M19.8 15v6" />
          <path d="M15.8 15v3.5h4V15" />
          <path d="M4.2 18.2h6.8" strokeOpacity="0.55" />
        </svg>
      );

    case 'consultorio':
      // Consultorio clínico con cruz médica
      return (
        <svg {...svgProps}>
          <rect x="4" y="5" width="16" height="16" rx="1.8" />
          <path d="M2.5 21h19" />
          <path d="M12 8.2v6.2M8.9 11.3h6.2" />
          <path d="M9.6 21v-3.6h4.8V21" />
          <path d="M9 5V3.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V5" />
        </svg>
      );

    case 'warehouse':
      // Bodega industrial con techo amplio y portón enrollable
      return (
        <svg {...svgProps}>
          <path d="M2.5 21h19" />
          <path d="M3.5 21V9.5L12 4.5l8.5 5V21" />
          <rect x="7" y="12.2" width="10" height="8.8" rx="0.6" />
          <path d="M7 14.8h10M7 17.2h10M7 19.3h10" />
          <path d="M9.8 9h4.4" strokeOpacity="0.7" />
        </svg>
      );

    case 'land':
      // Terreno / Lote cercado con estacas
      return (
        <svg {...svgProps}>
          <path d="M3 16.5 8.5 6.5h7L21 16.5" />
          <path d="M3 16.5h18" />
          <path d="M3 12v8M9 12v8M15 12v8M21 12v8" />
          <path d="M3 14.2h18M3 18h18" />
        </svg>
      );

    case 'commercial':
      // Local comercial con toldo y vitrina
      return (
        <svg {...svgProps}>
          <path d="M3.5 9.5 5.2 4.5h13.6l1.7 5" />
          <path d="M3.5 9.5a2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0" />
          <path d="M4.5 11.4V21h15v-9.6" />
          <path d="M2.5 21h19" />
          <rect x="7.5" y="14" width="5" height="4" rx="0.4" />
          <path d="M14.5 21v-6.5h3V21" />
        </svg>
      );

    case 'parking':
      // Garaje individual techado con vehículo
      return (
        <svg {...svgProps}>
          <path d="M2.5 20.5h19" />
          <path d="M3.5 20.5V8.5L12 4.2l8.5 4.3v12" />
          <path d="M7.2 16.8v-2.1l1.2-2.2h7.2l1.2 2.2v2.1" />
          <path d="M6.8 16.8h10.4v2H6.8z" />
          <circle cx="9.1" cy="18.8" r="1" />
          <circle cx="14.9" cy="18.8" r="1" />
        </svg>
      );

    case 'commercial_parking':
      // Parqueadero comercial con señal P y estructura de pisos
      return (
        <svg {...svgProps}>
          <rect x="4" y="3.5" width="16" height="17" rx="2" />
          <path d="M2.5 20.5h19" />
          <path d="M9.8 15.8V7.8h3.1a2.3 2.3 0 0 1 0 4.6H9.8" />
          <path d="M7.2 17.8h9.6" strokeOpacity="0.6" />
        </svg>
      );
  }
}
