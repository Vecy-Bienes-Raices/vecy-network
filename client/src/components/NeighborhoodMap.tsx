import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ShieldCheck } from 'lucide-react';

interface NeighborhoodMapProps {
  lat: number;
  lng: number;
  neighborhood?: string;
  locality?: string;
  city?: string;
  radius?: number;
  className?: string;
  neutralMode?: boolean;
  darkTheme?: boolean;
}

export default function NeighborhoodMap({
  lat,
  lng,
  neighborhood = 'Sector Residencial',
  locality = 'Bogotá',
  city = 'Bogotá',
  radius = 550,
  className = 'h-80 w-full',
  neutralMode = false,
  darkTheme = true,
}: NeighborhoodMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Si ya existe instancia previa, destruirla para evitar fugas de memoria
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    // Coordenadas seguras por defecto (Bogotá Centro-Norte)
    const validLat = (!isNaN(lat) && lat !== 0) ? lat : 4.6980;
    const validLng = (!isNaN(lng) && lng !== 0) ? lng : -74.0540;

    // Desplazamiento determinístico (~120m) para garantizar PRIVACIDAD DOCTRINAL
    // Nunca muestra el punto exacto de la propiedad, solo el cuadrante del barrio
    const hash = (neighborhood + locality).split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const offsetLat = ((hash % 7) - 3) * 0.0008;
    const offsetLng = (((hash * 13) % 7) - 3) * 0.0008;

    const centerLat = validLat + offsetLat;
    const centerLng = validLng + offsetLng;

    // Inicializar mapa de Leaflet
    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    mapInstanceRef.current = map;

    // Capa de mosaicos OpenStreetMap (sin API key requerida, compatible con modo oscuro vía filtro CSS)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      subdomains: ['a', 'b', 'c'],
      maxZoom: 19,
    }).addTo(map);

    const strokeColor = neutralMode && !darkTheme ? '#334155' : '#d4af37';
    const fillColor = neutralMode && !darkTheme ? '#475569' : '#bf953f';

    // Dibujar LÍMITES PERIMETRALES DEL BARRIO
    const perimeterCircle = L.circle([centerLat, centerLng], {
      radius: radius,
      color: strokeColor,
      weight: 2.5,
      opacity: 0.9,
      fillColor: fillColor,
      fillOpacity: 0.16,
      dashArray: '8, 8',
    }).addTo(map);

    // Círculo concéntrico sutil interior
    L.circle([centerLat, centerLng], {
      radius: radius * 0.45,
      color: fillColor,
      weight: 1,
      opacity: 0.5,
      fillColor: fillColor,
      fillOpacity: 0.07,
    }).addTo(map);

    // Tooltip en el perímetro
    const badgeBg = darkTheme ? '#09090b' : '#ffffff';
    const badgeFg = darkTheme ? '#d4af37' : '#1e293b';
    const badgeBorder = darkTheme ? '#bf953f' : '#cbd5e1';
    perimeterCircle.bindTooltip(
      `<div style="font-family: sans-serif; font-size: 11px; font-weight: bold; color: ${badgeFg}; background: ${badgeBg}; padding: 4px 8px; border: 1px solid ${badgeBorder}; border-radius: 6px;">
        📍 Perímetro ${neighborhood}
      </div>`,
      { permanent: false, direction: 'top', className: 'vecy-custom-tooltip' }
    );

    // Ajustar vista a los límites del círculo con padding
    map.fitBounds(perimeterCircle.getBounds(), { padding: [25, 25] });

    // Invalidate size tras montaje en el DOM para evitar tiles grises
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 250);

    return () => {
      clearTimeout(timer);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [lat, lng, neighborhood, locality, radius, neutralMode, darkTheme]);

  const displaySector = neighborhood !== 'Sector Residencial'
    ? `Sector ${neighborhood}`
    : (locality || city || 'Zona de Referencia');

  return (
    <div className={`relative rounded-2xl overflow-hidden border shadow-xl ${darkTheme ? 'border-white/10 bg-zinc-950 shadow-2xl vecy-dark-map-tiles' : 'border-zinc-200 bg-zinc-100'} ${className}`}>
      {/* Contenedor del Mapa Leaflet */}
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      {/* Insignia de Privacidad y Límites Perimetrales */}
      <div className="absolute top-3 left-3 right-3 sm:right-auto z-[400] pointer-events-none">
        <div className={`backdrop-blur-md border px-3.5 py-2 rounded-xl shadow-lg flex items-center gap-2 max-w-md ${darkTheme ? 'bg-black/85 border-[#d4af37]/40 text-white' : 'bg-white/95 border-zinc-300 text-zinc-900'}`}>
          <ShieldCheck className={`w-4 h-4 shrink-0 ${darkTheme ? 'text-[#d4af37]' : 'text-slate-700'}`} />
          <div className="min-w-0">
            <p className={`text-[11px] font-black uppercase tracking-wider truncate ${darkTheme ? 'text-white' : 'text-zinc-900'}`}>
              {displaySector}
            </p>
            <p className={`text-[9px] font-semibold ${darkTheme ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {neutralMode ? 'Ubicación aproximada del sector' : 'Límites perimetrales aproximados • Ubicación exacta reservada'}
            </p>
          </div>
        </div>
      </div>

      {/* Indicador inferior derecho de escala */}
      <div className="absolute bottom-2 right-2 z-[400] pointer-events-none">
        <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border backdrop-blur-sm ${darkTheme ? 'text-[#d4af37]/90 bg-black/80 border-white/10' : 'text-slate-700 bg-white/90 border-zinc-300'}`}>
          Radio ~{radius}m
        </span>
      </div>
    </div>
  );
}
