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
  ShieldCheck,
  Users
} from 'lucide-react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import PropertyShareSheetModal from '@/components/PropertyShareSheetModal';
import BolsaJoinModal, { type BolsaStatusSummary } from '@/components/bolsa/BolsaJoinModal';
import { PropertyTypeIcon, resolveVisualPropertyKind } from '@/components/PropertyTypeIcon';
import { buildCardSummaryMetrics, safeEncodeURIComponent } from '../../../shared/propertyFichaTemplates';
import { filterPublicSafePropertyImages } from '../../../shared/antiBypassSanitizer';

// ─── Tipos de propiedad soportados ────────────────────────────────────────────
type PropertyType =
  | 'apartment'
  | 'house'
  | 'loft'
  | 'commercial'
  | 'land'
  | 'parking'
  | 'commercial_parking'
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
  bolsaStatus?: BolsaStatusSummary | null;
  onViewDetails?: () => void;
}

const getTransactionBadge = (type?: string) => {
  if (!type) return { label: 'Venta', className: 'bg-gradient-to-r from-amber-600 to-amber-700 text-white border border-amber-500/40 shadow-lg shadow-amber-950/40' };
  const low = type.toLowerCase();
  // 🟪 Arriendo Temporal / Opción Compra
  if (low.includes('arriendo_con_opcion') || low.includes('opcion_de_compra') || low.includes('arriendo_temporal') || low.includes('temporal')) {
    return { 
      label: low.includes('temporal') ? 'Arriendo Temporal' : 'Arriendo con opción de compra', 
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
  parking: 'Parqueadero / Garaje individual',
  commercial_parking: 'Parqueadero comercial',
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
  bolsaStatus,
  onViewDetails,
}: PropertyCardProps) {
  const [isFavorite, setIsFavorite] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [bolsaModalOpen, setBolsaModalOpen] = useState(false);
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
  const images: string[] = safePool
    .map(formatImageUrl)
    .filter((u) => Boolean(u) && !u.includes('photo-1486406146926-c627a92ad1ab'));
  const validEntries = images
    .map((src, idx) => ({ src, idx }))
    .filter((entry) => !failedImages[entry.idx]);
  const activeEntry = validEntries[currentImageIndex] || validEntries[0] || null;
  const hasRealPhotos = Boolean(activeEntry) && !imgError;
  const displayImage = activeEntry ? activeEntry.src : '';

  // ─── Desambiguación Doctrinal de Barrio, Localidad y Ciudad ───────────────────
  const visualKind = resolveVisualPropertyKind(propertyType, name);
  const propertyLabel =
    visualKind === 'country_house'
      ? 'Casa Campestre'
      : PROPERTY_TYPE_LABELS[propertyType as PropertyType] || 'Inmueble';

  // Limpiar texto de barrio evitando frases de scraping largas o valores basura (N/E, N/A)
  const cleanNeighborhood = (text?: string | null): string | null => {
    if (!text) return null;
    let clean = text.split(',')[0].split(';')[0].trim();
    clean = clean.replace(/\b(venta|arriendo|varios barrios|bogot[aá]|colombia|urbano)\b/gi, '').trim();
    if (/^(n\/?e|n\/?a|sin\s+definir|no\s+especifica\w*|sin\s+especificar|ninguno|-+)$/i.test(clean)) return null;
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
    <div className="vecy-card-apple group overflow-hidden hover:glow-gold transition-all duration-500 p-0 flex flex-col h-full bg-gradient-to-b from-[#0e0e0e] via-[#080808] to-[#000000] backdrop-blur-2xl border border-[#bf953f]/30 rounded-3xl shadow-[0_0_40px_rgba(191,149,63,0.12)] hover:border-[#d4af37]/65 hover:shadow-[0_0_55px_rgba(212,175,55,0.22)]">
      {/* ── Imagen / Carousel Táctil en Formato 4:3 Natural (No Panorámico) ── */}
      <div 
        className="relative aspect-[4/3] w-full overflow-hidden bg-white/5 select-none touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {hasRealPhotos ? (
          <img 
            src={displayImage} 
            alt={formattedTitle} 
            className="w-full h-full object-cover object-center group-hover:scale-105 transition-all duration-500" 
            onError={() => {
              if (activeEntry) {
                setFailedImages((prev) => ({ ...prev, [activeEntry.idx]: true }));
                setCurrentImageIndex(0);
              } else {
                setImgError(true);
              }
            }} 
          />
        ) : (
          <div
            onClick={() => (onViewDetails ? onViewDetails() : navigate(`/property/${id}`))}
            className="w-full h-full bg-[#0a0a0e]/85 p-6 flex flex-col items-center justify-center text-center gap-3 cursor-pointer border-b border-white/10"
          >
            <div className="w-20 h-20 rounded-2xl bg-white/[0.04] border border-[#d4af37]/40 shadow-[0_0_24px_rgba(212,175,55,0.14)] flex items-center justify-center text-[#f5d77f]">
              <PropertyTypeIcon propertyType={propertyType} title={name} className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-black uppercase tracking-[0.16em] text-white">
                Fotos pendientes
              </p>
              <p className="text-xs text-zinc-300">
                Solicita galería actualizada
              </p>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
              {propertyLabel} · #{id}
            </span>
          </div>
        )}
        
        {/* 🏷️ Etiqueta de Negocio sobre la Foto (Estilo Wix Eduardo) */}
        <div className="absolute top-0 right-0 z-10 pointer-events-none">
          <span className={`px-4 py-1.5 rounded-bl-2xl text-[11px] font-black uppercase tracking-wider ${badge.className}`}>
            {badge.label}
          </span>
        </div>

        {featured && (
          <div className="absolute top-3 left-3 bg-accent text-accent-foreground px-2.5 py-1 rounded-md font-bold text-[9px] uppercase tracking-widest z-10 shadow-md">
            Destacado
          </div>
        )}

        <div className="absolute bottom-3 right-3 flex gap-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-300 z-10">
          <button type="button" aria-label={isFavorite ? "Quitar de favoritos" : "Guardar en favoritos"} aria-pressed={isFavorite} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsFavorite(!isFavorite); }} className="bg-black/70 backdrop-blur p-2 rounded-lg hover:bg-accent hover:text-accent-foreground transition-all cursor-pointer">
            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>

        {images.length > 1 && (
          <>
            {/* Contador Compacto */}
            <div className="absolute top-3 left-3 bg-black/70 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[9px] font-black text-zinc-300 border border-white/10 z-10">
              {currentImageIndex + 1} / {images.length}
            </div>

            {/* 📱 Indicadores de Fotos Táctiles (Dots Táctiles Estilo Móvil) */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 bg-black/60 backdrop-blur-md px-2.5 py-1 rounded-full border border-white/10 pointer-events-auto">
              {images.slice(0, 5).map((_, i) => (
                <button
                  key={i}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setImgError(false);
                    setCurrentImageIndex(i);
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    currentImageIndex === i ? 'w-4 bg-primary' : 'w-1.5 bg-white/40 hover:bg-white/70'
                  }`}
                  aria-label={`Ver foto ${i + 1}`}
                />
              ))}
              {images.length > 5 && (
                <span className="text-[8px] font-black text-zinc-400 pl-0.5">+{images.length - 5}</span>
              )}
            </div>

            {/* Flechas de Navegación (Visibles en hover desktop y táctiles) */}
            <button 
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setImgError(false); setCurrentImageIndex(prev => prev === 0 ? images.length - 1 : prev - 1); }} 
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/70 hover:bg-accent text-white p-2 rounded-full transition-all z-10 opacity-0 group-hover:opacity-100 active:scale-90 cursor-pointer"
              aria-label="Foto anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <button 
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setImgError(false); setCurrentImageIndex(prev => prev === images.length - 1 ? 0 : prev + 1); }} 
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/70 hover:bg-accent text-white p-2 rounded-full transition-all z-10 opacity-0 group-hover:opacity-100 active:scale-90 cursor-pointer"
              aria-label="Siguiente foto"
            >
              <ChevronRight size={16} />
            </button>
          </>
        )}
      </div>

      {/* ── Contenido Estructurado Fiel a Wix Eduardo ── */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between min-w-0">
        <div>
          {/* Precio Gold Luxury Sobrio y Distinguido */}
          <div className="flex flex-wrap items-baseline gap-1.5 mb-2">
            {Number(price) > 0 ? (
              <>
                <span className="text-xl sm:text-3xl font-black text-primary">$</span>
                <span className="text-xl sm:text-3xl font-black text-white tracking-tight break-words">
                  {formatPriceNumber(price)}
                </span>
                <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider ml-1">COP</span>
              </>
            ) : (
              <span className="text-lg sm:text-xl font-black text-primary uppercase tracking-wider">
                Consultar Precio
              </span>
            )}
          </div>

          <div className="border-b border-white/10 mb-3" />

          {/* Título Concreto: [TIPO DE INMUEBLE] EN [BARRIO] */}
          <h3 
            className="text-sm sm:text-base font-black text-white uppercase tracking-tight line-clamp-1 hover:text-primary transition-colors cursor-pointer mb-1.5"
            onClick={() => navigate(`/property/${id}`)}
            title={formattedTitle}
          >
            {formattedTitle}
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

        {/* Botonera de Tarjeta Ergonómica Táctil + Compartir Ficha Negro/Oro */}
        <div className="space-y-2 mt-auto pt-3 border-t border-white/5">
          <div className="grid grid-cols-2 gap-2">
            <button 
              type="button"
              data-testid={`card-agendar-visita-${id}`}
              className="btn-gold !px-2.5 sm:!px-4 text-[10px] min-h-[42px] py-2 tracking-wide whitespace-nowrap font-black uppercase flex items-center justify-center gap-1.5 touch-manipulation cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                const code = `ID-BOG-${(zone || locality || 'VECY').slice(0, 3).toUpperCase()}-${id}`;
                navigate(`/agenda/${id}?nombre=${safeEncodeURIComponent(formattedTitle || name)}&codigo=${safeEncodeURIComponent(code)}`);
              }}
              title="Agendar visita oficial para este inmueble"
            >
              <Calendar size={14} className="text-black shrink-0" aria-hidden="true" /> Agendar visita
            </button>
            <button 
              type="button"
              data-testid={`card-ver-ficha-${id}`}
              className="btn-gold-outline !px-2.5 sm:!px-4 text-[10px] min-h-[42px] py-2 tracking-wide whitespace-nowrap font-black uppercase flex items-center justify-center active:scale-95 touch-manipulation transition-all cursor-pointer" 
              onClick={() => (onViewDetails ? onViewDetails() : navigate(`/property/${id}`))}
            >
              Ver Detalles
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShareSheetOpen(true);
            }}
            className="w-full min-h-[38px] py-2 px-3 rounded-xl bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/35 hover:border-[#d4af37]/75 text-[#d4af37] hover:text-[#fcf6ba] text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer"
            title="Compartir ficha Sin Marca o Con Mi Marca"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Compartir Ficha</span>
          </button>

          {bolsaStatus?.bolsaEnabled && !bolsaStatus.isOwner && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold px-1">
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Users className="w-3 h-3 text-[#d4af37]" />
                  Bolsa 40/10/10/40
                </span>
                <span className={bolsaStatus.isFull && !bolsaStatus.myEnrollment ? "text-red-300" : "text-emerald-400"}>
                  {bolsaStatus.isFull && !bolsaStatus.myEnrollment
                    ? `Cupos completos (${bolsaStatus.maxPromoters}/${bolsaStatus.maxPromoters})`
                    : `${bolsaStatus.slotsRemaining} de ${bolsaStatus.maxPromoters} cupos disponibles`}
                </span>
              </div>
              <button
                type="button"
                data-testid={`card-bolsa-join-${id}`}
                disabled={bolsaStatus.isFull && !bolsaStatus.myEnrollment}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!currentUserId) {
                    toast.info('Inicia sesión o regístrate gratis para unirte a la Bolsa Colaborativa.');
                    navigate('/login?redirect=/ofertas');
                    return;
                  }
                  setBolsaModalOpen(true);
                }}
                className="w-full min-h-[38px] py-2 px-3 rounded-xl bg-white/[0.04] hover:bg-[#d4af37]/15 border border-[#d4af37]/45 text-[#fcf6ba] hover:text-white text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {bolsaStatus.myEnrollment
                    ? `Mi enlace Bolsa (${bolsaStatus.myEnrollment.pointsTotal} pts)`
                    : bolsaStatus.isFull
                      ? 'Bolsa llena (7/7)'
                      : 'Promocionar y ganar puntos'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {bolsaModalOpen && (
        <BolsaJoinModal
          isOpen={bolsaModalOpen}
          onClose={() => setBolsaModalOpen(false)}
          propertyId={Number(id)}
          propertyTitle={formattedTitle || name}
          initialStatus={bolsaStatus}
        />
      )}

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
    </div>
  );
}
