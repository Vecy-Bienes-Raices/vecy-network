/**
 * PROPERTY CARD - VECY GOLD EDITION
 *
 * Estructura exacta requerida:
 * - Título: "[Tipo de Propiedad], en [Barrio], [Localidad], [Ciudad]"
 * - Precio: Con oferta si aplica
 * - Área, Habitaciones, Baños, Parqueaderos, Antigüedad
 * - Viralización Pro: Botones de compartir con/sin marca
 */

import { useState, useRef } from 'react';
import { 
  MapPin, 
  Heart, 
  Share2, 
  Calendar, 
  ChevronLeft, 
  ChevronRight,
  Building2,
  ShieldCheck
} from 'lucide-react';
import { useLocation } from 'wouter';
import PropertyShareSheetModal from '@/components/PropertyShareSheetModal';
import { buildCardSummaryMetrics, safeEncodeURIComponent } from '../../../shared/propertyFichaTemplates';
import { filterPublicSafePropertyImages } from '../../../shared/antiBypassSanitizer';

// ─── Tipos de propiedad soportados ────────────────────────────────────────────
type PropertyType =
  | 'apartment'
  | 'house'
  | 'loft'
  | 'commercial'
  | 'land'
  | 'building'
  | 'hotel'
  | 'farm'
  | 'warehouse'
  | 'office';

interface PropertyCardProps {
  id: string | number;
  name: string;
  propertyType?: PropertyType;
  transactionType?: string;
  price: string | number;
  priceOffer?: string | number;
  location: string;
  zone?: string;
  neighborhood?: string;
  locality?: string;
  city?: string;
  bedrooms?: number;
  bathrooms?: number;
  area?: string | number;
  parking?: number;
  piso?: string | number;
  yearBuilt?: number;
  image: string;
  gallery?: string[];
  featured?: boolean;
  fichaUrl?: string;
  agentId?: number;
  currentUserId?: number;
  agentName?: string;
  amenities?: any;
  stratum?: number | null;
  description?: string;
  onViewDetails?: () => void;
}

const getTransactionBadge = (type?: string) => {
  if (!type) return { label: 'Venta', className: 'bg-gradient-to-r from-amber-600 to-amber-700 text-white border border-amber-500/40 shadow-lg shadow-amber-950/40' };
  const low = type.toLowerCase();
  // 🟪 Arriendo Temporal / Opción Compra
  if (low.includes('arriendo_con_opcion') || low.includes('opcion_de_compra') || low.includes('arriendo_temporal') || low.includes('temporal')) {
    return { 
      label: low.includes('temporal') ? 'Arriendo Temporal' : 'Opción Compra', 
      className: 'bg-gradient-to-r from-sky-600 to-blue-700 text-white border border-sky-500/40 shadow-lg shadow-sky-950/40' 
    };
  }
  // 🟦 Venta | Permuta / Permuta
  if (low.includes('venta_permuta') || low.includes('permuta') || low.includes('venta_o_arriendo')) {
    return { 
      label: low.includes('venta_permuta') ? 'Venta | Permuta' : (low.includes('permuta') ? 'Permuta' : 'Venta | Arriendo'), 
      className: 'bg-gradient-to-r from-purple-600 to-indigo-700 text-white border border-purple-500/40 shadow-lg shadow-purple-950/40' 
    };
  }
  // 🟩 Arriendo
  if (low.includes('arriendo') || low.includes('rent')) {
    return { 
      label: 'Arriendo', 
      className: 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white border border-emerald-500/40 shadow-lg shadow-emerald-950/40' 
    };
  }
  // 🟧 Venta (Naranja / Ámbar Vibrante Original Aprobado por Eduardo)
  return { 
    label: 'Venta', 
    className: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border border-amber-400/40 shadow-lg shadow-orange-950/40 font-black' 
  };
};

const PROPERTY_TYPE_LABELS: Record<PropertyType | string, string> = {
  apartment: 'Apartamento',
  house: 'Casa',
  loft: 'Loft',
  commercial: 'Local Comercial',
  land: 'Terreno',
  building: 'Edificio',
  hotel: 'Hotel',
  farm: 'Finca',
  warehouse: 'Bodega',
  office: 'Oficina',
  consultorio: 'Consultorio',
  cabin: 'Cabaña',
};

export default function PropertyCard({
  id,
  name,
  propertyType = 'apartment',
  transactionType,
  price,
  priceOffer,
  location,
  zone,
  neighborhood,
  locality,
  city = 'Bogotá',
  bedrooms = 0,
  bathrooms = 0,
  area = 0,
  parking = 0,
  piso,
  yearBuilt,
  image,
  gallery = [],
  featured = false,
  agentId,
  currentUserId,
  agentName,
  amenities,
  stratum,
  description,
  onViewDetails,
}: PropertyCardProps) {
  const [isFavorite, setIsFavorite] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [, navigate] = useLocation();

  // 📱 Referencias para Detección de Gestos Táctiles (Swipe en Celulares)
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diff = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 40; // Umbral táctil cómodo en píxeles

    if (diff > minSwipeDistance) {
      // Deslizó hacia la izquierda -> Siguiente foto
      e.stopPropagation();
      setImgError(false);
      setCurrentImageIndex(prev => prev === images.length - 1 ? 0 : prev + 1);
    } else if (diff < -minSwipeDistance) {
      // Deslizó hacia la derecha -> Foto anterior
      e.stopPropagation();
      setImgError(false);
      setCurrentImageIndex(prev => prev === 0 ? images.length - 1 : prev - 1);
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  const formatImageUrl = (u: string | null | undefined): string => {
    if (!u) return '';
    if (u.includes('/uploads/')) {
      return u.substring(u.indexOf('/uploads/'));
    }
    return u;
  };

  const safePool = filterPublicSafePropertyImages(gallery && gallery.length > 0 ? gallery : [image]);
  const rawImageList: string[] = safePool.map(formatImageUrl).filter(Boolean);
  const [failedImages, setFailedImages] = useState<Record<number, true>>({});
  const validEntries = rawImageList
    .map((src, idx) => ({ src, idx }))
    .filter((item) => !failedImages[item.idx]);
  const images = validEntries.map((v) => v.src);
  const hasRealPhotos = validEntries.length > 0 && !imgError;
  const activeEntry = validEntries[currentImageIndex] || validEntries[0];
  const displayImage = activeEntry?.src || '';

  // ─── Desambiguación Doctrinal de Barrio, Localidad y Ciudad ───────────────────
  const propertyLabel = PROPERTY_TYPE_LABELS[propertyType as PropertyType] || 'Inmueble';

  // Limpiar texto de barrio evitando frases de scraping largas (ej: "Santa Paula Venta y Arriendo...")
  const cleanNeighborhood = (text?: string | null): string | null => {
    if (!text) return null;
    let clean = text.split(',')[0].split(';')[0].trim();
    clean = clean.replace(/\b(venta|arriendo|varios barrios|bogot[aá]|colombia|urbano)\b/gi, '').trim();
    return clean.length > 1 && clean.length < 35 ? clean : null;
  };

  let rawNeighborhood = cleanNeighborhood(neighborhood) || cleanNeighborhood(zone) || null;
  let rawLocality = locality?.trim() || null;
  let rawCity = city?.trim() || 'Bogotá';

  // Si la localidad dice "Cali Urbano" o similar y la ciudad es Bogotá, sanearla
  if (rawLocality && rawLocality.toLowerCase().includes('cali') && rawCity.toLowerCase().includes('bogot')) {
    rawLocality = null;
  }

  // Si el barrio no está definido, intentar extraerlo del name (ej: "Apartamento en Santa Paula", "Casa en Morato")
  if (!rawNeighborhood && name) {
    const matchBarrio = name.match(/en\s+([A-Za-zÁÉÍÓÚáéíóúñÑ\s]+?)(?:\s+(?:para|de|con|bogot|colombia|$))/i);
    if (matchBarrio && matchBarrio[1]) {
      const extracted = cleanNeighborhood(matchBarrio[1]);
      if (extracted && extracted.toLowerCase() !== 'bogota' && extracted.toLowerCase() !== 'bogotá') {
        rawNeighborhood = extracted;
      }
    }
  }

  // Regla Anti-Redundancia: Si barrio y localidad son idénticos (ej. ambos "Usaquén")
  let displayNeighborhood = rawNeighborhood;
  let displayLocality = rawLocality;

  if (displayNeighborhood && displayLocality && displayNeighborhood.toLowerCase() === displayLocality.toLowerCase()) {
    displayLocality = null;
  }

  // Título oficial estricto: [TIPO DE INMUEBLE] EN [BARRIO]
  const formattedTitle = displayNeighborhood 
    ? `${propertyLabel} en ${displayNeighborhood}`
    : (displayLocality 
        ? `${propertyLabel} en ${displayLocality}`
        : `${propertyLabel} en ${rawCity}`);

  // Ubicación oficial: [Localidad], [Ciudad]
  const locationText = displayLocality 
    ? `${displayLocality}, ${rawCity}`
    : rawCity;

  const badge = getTransactionBadge(transactionType);

  const formatPriceNumber = (p: string | number) => {
    const num = Number(p || 0);
    return num.toLocaleString('es-CO');
  };

  return (
    <article
      data-testid={`property-card-${id}`}
      className="vecy-surface-card group overflow-hidden p-0 flex flex-col h-full bg-gradient-to-b from-[var(--vecy-graphite)] to-[var(--vecy-black)]"
    >
      {/* ── Portada 4:3 (con respaldo a otra foto válida si falla; si ninguna carga, oculta el recuadro roto) ── */}
      {hasRealPhotos && (
      <div 
        className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--vecy-black)] select-none touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <img 
          src={displayImage} 
          alt={formattedTitle} 
          className="w-full h-full object-cover object-center transition-opacity duration-200" 
          onError={() => {
            if (activeEntry) {
              setFailedImages((prev) => ({ ...prev, [activeEntry.idx]: true }));
              setCurrentImageIndex(0);
            } else {
              setImgError(true);
            }
          }} 
        />
        
        {/* Etiqueta de Negocio */}
        <div className="absolute top-0 right-0 z-10 pointer-events-none">
          <span className={`px-3.5 py-1.5 rounded-bl-2xl text-[11px] font-black uppercase tracking-wider ${badge.className}`}>
            {badge.label}
          </span>
        </div>

        {featured && (
          <div className="absolute top-3 left-3 bg-[var(--vecy-gold)] text-[var(--vecy-black)] px-2.5 py-1 rounded-md font-bold text-[10px] uppercase tracking-widest z-10 shadow-md">
            Destacado
          </div>
        )}

        <div className="absolute bottom-3 right-3 flex gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 z-10">
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsFavorite(!isFavorite); }}
            aria-label={isFavorite ? "Quitar de favoritos" : "Guardar en favoritos"}
            aria-pressed={isFavorite}
            className="bg-black/75 text-white p-2 rounded-lg hover:bg-[var(--vecy-gold)] hover:text-black transition-colors cursor-pointer"
          >
            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>

        {images.length > 1 && (
          <>
            <div className="absolute top-3 left-3 bg-black/75 px-2.5 py-0.5 rounded-full text-[10px] font-bold text-zinc-200 border border-white/15 z-10">
              {currentImageIndex + 1} / {images.length}
            </div>

            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 bg-black/65 px-2.5 py-1 rounded-full border border-white/15 pointer-events-auto">
              {images.slice(0, 5).map((_, i) => (
                <button
                  type="button"
                  key={i}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setImgError(false);
                    setCurrentImageIndex(i);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                    currentImageIndex === i ? 'w-4 bg-[var(--vecy-gold)]' : 'w-1.5 bg-white/40 hover:bg-white/70'
                  }`}
                  aria-label={`Ver foto ${i + 1}`}
                />
              ))}
              {images.length > 5 && (
                <span className="text-[9px] font-bold text-zinc-300 pl-0.5">+{images.length - 5}</span>
              )}
            </div>

            <button 
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setImgError(false); setCurrentImageIndex(prev => prev === 0 ? images.length - 1 : prev - 1); }} 
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/75 hover:bg-[var(--vecy-gold)] hover:text-black text-white p-2 rounded-full transition-colors z-10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
              aria-label="Foto anterior"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button 
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setImgError(false); setCurrentImageIndex(prev => prev === images.length - 1 ? 0 : prev + 1); }} 
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/75 hover:bg-[var(--vecy-gold)] hover:text-black text-white p-2 rounded-full transition-colors z-10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
              aria-label="Siguiente foto"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      )}

      {/* ── Contenido Estructurado ── */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between min-w-0">
        <div>
          {!hasRealPhotos && (
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${badge.className}`}>
                {badge.label}
              </span>
              <span className="text-[11px] font-mono text-[var(--vecy-ink-muted)]">
                Fotos Bajo Solicitud · Ref. #P{id}
              </span>
            </div>
          )}

          {/* Precio */}
          <div className="flex flex-wrap items-baseline gap-1.5 mb-2">
            {Number(price) > 0 ? (
              <>
                <span className="text-xl sm:text-2xl font-black text-[var(--vecy-gold)]">$</span>
                <span className="text-xl sm:text-2xl font-black text-[var(--vecy-ink)] tracking-tight break-words">
                  {formatPriceNumber(price)}
                </span>
                <span className="text-[10px] text-[var(--vecy-ink-muted)] font-bold uppercase tracking-wider ml-1">COP</span>
              </>
            ) : (
              <span className="text-lg sm:text-xl font-black text-[var(--vecy-gold)] uppercase tracking-wider">
                Consultar Precio
              </span>
            )}
          </div>

          <div className="border-b border-white/10 mb-3" />

          {/* Título breve */}
          <h3 className="text-sm sm:text-base font-bold text-[var(--vecy-ink)] uppercase tracking-tight mb-1.5">
            <button
              type="button"
              onClick={() => (onViewDetails ? onViewDetails() : navigate(`/property/${id}`))}
              className="text-left w-full line-clamp-1 hover:text-[var(--vecy-gold)] transition-colors cursor-pointer"
              title={formattedTitle}
            >
              {formattedTitle}
            </button>
          </h3>

          {/* Símbolo Dorado de Ubicación: [Localidad], [Ciudad] */}
          <div className="flex items-center gap-1.5 text-zinc-300 text-xs font-semibold uppercase tracking-wider mb-2">
            <MapPin size={13} className="text-primary shrink-0" />
            <span className="truncate">
              {locationText}
            </span>
          </div>

          <div className="border-b border-white/10 my-3" />

          {/* Grilla de 4 Especificaciones adaptadas a la categoría del inmueble */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center pt-1 pb-3">
            {buildCardSummaryMetrics({
              propertyType,
              transactionType,
              areaTotal: area,
              bedrooms,
              bathrooms,
              garages: parking,
              floorDetail: piso,
              stratum,
              zone: rawNeighborhood || zone,
              city: rawCity,
              amenities,
            }).map((metric, idx) => (
              <div key={idx} className="min-w-0">
                <p className="text-[10px] text-zinc-400 font-semibold uppercase tracking-wider truncate">{metric.label}</p>
                <p className="text-xs sm:text-sm font-black text-white mt-0.5 truncate" title={metric.value}>{metric.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Botonera unificada de tarjeta */}
        <div className="space-y-2 mt-auto pt-3 border-t border-white/10">
          <div className="grid grid-cols-2 gap-2">
            <button 
              type="button"
              data-testid={`card-agendar-visita-${id}`}
              className="btn-gold !px-2.5 sm:!px-3 text-xs min-h-[44px] py-2 font-black flex items-center justify-center gap-1.5 cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                const code = `ID-BOG-${(zone || locality || 'VECY').slice(0, 3).toUpperCase()}-${id}`;
                navigate(`/agenda/${id}?nombre=${safeEncodeURIComponent(formattedTitle || name)}&codigo=${safeEncodeURIComponent(code)}`);
              }}
            >
              <Calendar size={14} className="text-black shrink-0" aria-hidden="true" />
              <span>Agendar visita</span>
            </button>
            <button 
              type="button"
              data-testid={`card-ver-ficha-${id}`}
              className="btn-gold-outline !px-2.5 sm:!px-3 text-xs min-h-[44px] py-2 font-bold flex items-center justify-center cursor-pointer" 
              onClick={() => (onViewDetails ? onViewDetails() : navigate(`/property/${id}`))}
            >
              Ver ficha
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShareSheetOpen(true);
            }}
            className="w-full min-h-[40px] py-2 px-3 rounded-xl bg-[var(--vecy-black)] hover:bg-[var(--vecy-graphite-elevated)] border border-[color:var(--vecy-border-gold)] hover:border-[color:var(--vecy-border-gold-strong)] text-[var(--vecy-gold)] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Compartir</span>
          </button>
        </div>
      </div>

      <PropertyShareSheetModal
        isOpen={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        property={{
          id,
          name: formattedTitle || name,
          propertyType,
          transactionType,
          price,
          areaTotal: area,
          bedrooms,
          bathrooms,
          garages: parking,
          floorDetail: piso,
          stratum,
          zone: rawNeighborhood || zone,
          addressCity: rawCity,
          description,
          amenities,
        }}
        agentId={currentUserId || agentId}
        agencyName={agentName}
        initialMode="neutral"
      />
    </article>
  );
}
