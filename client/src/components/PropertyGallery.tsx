import { useState, useRef, useEffect, type TouchEvent } from 'react';
import { ChevronLeft, ChevronRight, X, ShieldCheck, Building2, CalendarCheck, MapPin, Expand } from 'lucide-react';
import { filterPublicSafePropertyImages } from '../../../shared/antiBypassSanitizer';

interface PropertyGalleryProps {
  images: string[];
  propertyName: string;
  propertyType?: string;
  zone?: string;
  price?: number;
  refCode?: string;
  onRequestVisit?: () => void;
}

export default function PropertyGallery({
  images: rawImages,
  propertyName,
  propertyType,
  zone,
  price,
  refCode,
  onRequestVisit,
}: PropertyGalleryProps) {
  const safeArray = filterPublicSafePropertyImages(rawImages);
  const rawList = safeArray.map((u) => {
    if (u && typeof u === 'string' && u.includes('/uploads/')) return u.substring(u.indexOf('/uploads/'));
    return String(u);
  });
  const [failedIndices, setFailedIndices] = useState<Record<number, true>>({});
  const validEntries = rawList
    .map((src, idx) => ({ src, idx }))
    .filter((item) => item.src.length > 0 && !failedIndices[item.idx]);
  const images = validEntries.map((item) => item.src);
  const hasRealPhotos = images.length > 0;
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  useEffect(() => {
    if (selectedIndex >= images.length) {
      setSelectedIndex(0);
    }
  }, [images.length, selectedIndex]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isFullscreen && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // Fallback si jsdom/navegador restringido no implementa showModal
        dialog.setAttribute('open', 'true');
      }
    } else if (!isFullscreen && dialog.open) {
      dialog.close();
    }
  }, [isFullscreen]);

  const handleCloseDialog = () => {
    setIsFullscreen(false);
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
    requestAnimationFrame(() => {
      expandButtonRef.current?.focus();
    });
  };

  useEffect(() => {
    if (scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const activeThumbnail = container.children[selectedIndex] as HTMLElement;
      if (activeThumbnail) {
        const scrollLeft = activeThumbnail.offsetLeft - container.offsetWidth / 2 + activeThumbnail.offsetWidth / 2;
        container.scrollTo({ left: scrollLeft, behavior: 'smooth' });
      }
    }
  }, [selectedIndex]);

  const scrollThumbnails = (direction: 'left' | 'right') => {
    if (scrollContainerRef.current) {
      const scrollAmount = 300;
      scrollContainerRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const handlePrevious = () => {
    setSelectedIndex((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  };

  const handleNext = () => {
    setSelectedIndex((prev) => (prev === images.length - 1 ? 0 : prev + 1));
  };

  const swipeHandlers = {
    onTouchStart: (e: TouchEvent<HTMLDivElement>) => {
      touchStartX.current = e.targetTouches[0].clientX;
    },
    onTouchMove: (e: TouchEvent<HTMLDivElement>) => {
      touchEndX.current = e.targetTouches[0].clientX;
    },
    onTouchEnd: () => {
      if (touchStartX.current === null || touchEndX.current === null) return;
      const diff = touchStartX.current - touchEndX.current;
      if (diff > 40) handleNext();
      else if (diff < -40) handlePrevious();
      touchStartX.current = null;
      touchEndX.current = null;
    },
  };

  if (!hasRealPhotos) {
    return (
      <div className="relative w-full min-h-[300px] sm:min-h-[380px] rounded-2xl overflow-hidden border border-[#bf953f]/40 bg-gradient-to-br from-[#14110b] via-[#090909] to-black p-6 sm:p-10 flex flex-col justify-between shadow-[0_0_45px_rgba(191,149,63,0.12)]">
        <div
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(212,175,55,0.45), transparent 55%), radial-gradient(circle at 80% 80%, rgba(191,149,63,0.3), transparent 50%)',
          }}
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#bf953f]/15 border border-[#bf953f]/40 text-[#fcf6ba] text-[10px] sm:text-xs font-black uppercase tracking-widest">
            <ShieldCheck className="w-4 h-4 text-primary" />
            Portafolio Verificado · Galería Privada VECY
          </span>
          {refCode && (
            <span className="text-[11px] font-mono font-bold text-zinc-400 bg-black/60 px-3 py-1 rounded-lg border border-white/10">
              {refCode}
            </span>
          )}
        </div>

        <div className="relative z-10 my-6 space-y-3 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-primary text-xs font-black uppercase tracking-widest">
            <Building2 className="w-4 h-4" />
            <span>{propertyType || 'Activo Inmobiliario'}</span>
            {zone && (
              <>
                <span className="text-zinc-600">•</span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <MapPin className="w-3.5 h-3.5 text-primary" />
                  {zone}
                </span>
              </>
            )}
          </div>
          <h4 className="text-xl sm:text-3xl font-black text-white uppercase tracking-tight leading-snug">
            {propertyName}
          </h4>
          {price && price > 0 && (
            <p className="text-lg sm:text-2xl font-black text-primary">
              ${Number(price).toLocaleString('es-CO')} <span className="text-xs text-zinc-400 font-bold">COP</span>
            </p>
          )}
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            Para proteger la confidencialidad del inmueble y la operación comercial, el dossier fotográfico completo se entrega directamente mediante asesoría verificada de Vecy Bienes Raíces.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Atención oficial protegida · Cero intermediación no autorizada
          </span>
          {onRequestVisit && (
            <button
              type="button"
              onClick={onRequestVisit}
              className="btn-gold px-5 py-3 text-xs font-black uppercase inline-flex items-center gap-2 cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4 text-black" aria-hidden="true" />
              <span>Agendar visita</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const activeEntry = validEntries[selectedIndex] || validEntries[0];
  const hasMultiplePhotos = images.length > 1;

  return (
    <>
      {/* Galería Principal */}
      <div className="space-y-3 sm:space-y-4 min-w-0 w-full max-w-full overflow-hidden">
        {/* Foto de portada / activa a todo el ancho */}
        <div
          className="relative w-full aspect-[4/3] sm:aspect-auto sm:h-96 md:h-[500px] rounded-2xl overflow-hidden group vecy-surface-card select-none touch-pan-y"
          {...swipeHandlers}
        >
          <img
            src={activeEntry?.src}
            alt={hasMultiplePhotos ? `${propertyName} - Vista ${selectedIndex + 1}` : propertyName}
            data-testid="detail-hero-photo"
            onError={() => {
              if (activeEntry) {
                setFailedIndices((prev) => ({ ...prev, [activeEntry.idx]: true }));
                setSelectedIndex(0);
              }
            }}
            className="w-full h-full object-cover"
          />

          <button
            ref={expandButtonRef}
            type="button"
            data-testid="gallery-expand-btn"
            onClick={() => setIsFullscreen(true)}
            className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/80 hover:bg-[var(--vecy-gold)] text-white hover:text-black border border-white/20 text-xs font-bold transition-colors cursor-pointer"
          >
            <Expand className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ampliar foto</span>
          </button>

          {hasMultiplePhotos && (
            <>
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors duration-200 flex items-center justify-between p-2.5 sm:p-4 pointer-events-none">
                <button
                  type="button"
                  onClick={handlePrevious}
                  className="pointer-events-auto bg-black/70 hover:bg-[var(--vecy-gold)] hover:text-black text-white transition-colors duration-200 rounded-full p-2.5 border border-white/20 cursor-pointer"
                  aria-label="Foto anterior"
                >
                  <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="pointer-events-auto bg-black/70 hover:bg-[var(--vecy-gold)] hover:text-black text-white transition-colors duration-200 rounded-full p-2.5 border border-white/20 cursor-pointer"
                  aria-label="Siguiente foto"
                >
                  <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
                </button>
              </div>

              <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 bg-black/80 px-3 sm:px-4 py-1.5 rounded-full text-white text-xs font-semibold border border-white/15">
                {selectedIndex + 1} / {images.length}
              </div>
            </>
          )}
        </div>

        {/* Miniaturas Carousel (solo si hay más de 1 foto aprobada) */}
        {hasMultiplePhotos && (
        <div className="relative flex items-center gap-2 min-w-0 w-full max-w-full">
          <button
            type="button"
            onClick={() => scrollThumbnails('left')}
            aria-label="Desplazar miniaturas a la izquierda"
            className="shrink-0 bg-[var(--vecy-graphite)] hover:bg-[var(--vecy-gold)] hover:text-black transition-colors rounded-full p-2 border border-[color:var(--vecy-border-gold)] z-10 hidden sm:inline-flex cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div
            ref={scrollContainerRef}
            className="flex-1 min-w-0 flex gap-2 sm:gap-3 overflow-x-auto snap-x snap-mandatory py-2 px-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          >
            {validEntries.map((entry, idx) => (
              <button
                type="button"
                key={entry.idx}
                onClick={() => setSelectedIndex(idx)}
                aria-label={`Ver foto ${idx + 1}`}
                aria-current={idx === selectedIndex ? 'true' : undefined}
                className={`relative shrink-0 w-16 h-16 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-xl overflow-hidden transition-colors duration-200 snap-center cursor-pointer ${
                  idx === selectedIndex
                    ? 'ring-2 ring-[var(--vecy-gold)]'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                <img
                  src={entry.src}
                  alt={`Miniatura ${idx + 1}`}
                  onError={() => setFailedIndices((prev) => ({ ...prev, [entry.idx]: true }))}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => scrollThumbnails('right')}
            aria-label="Desplazar miniaturas a la derecha"
            className="shrink-0 bg-[var(--vecy-graphite)] hover:bg-[var(--vecy-gold)] hover:text-black transition-colors rounded-full p-2 border border-[color:var(--vecy-border-gold)] z-10 hidden sm:inline-flex cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        )}
      </div>

      {/* Diálogo nativo modal accesible para vista ampliada */}
      <dialog
        ref={dialogRef}
        aria-labelledby="property-gallery-dialog-title"
        onClose={handleCloseDialog}
        onCancel={(e) => {
          e.preventDefault();
          handleCloseDialog();
        }}
        className="m-auto w-[96vw] max-w-6xl h-[90vh] bg-transparent p-0 border-0 overflow-hidden"
      >
        <div className="relative w-full h-full rounded-2xl bg-[var(--vecy-black)] border border-[color:var(--vecy-border-gold)] p-3 sm:p-5 flex flex-col items-center justify-center">
          <h2 id="property-gallery-dialog-title" className="sr-only">
            Galería de fotos: {propertyName}
          </h2>
          <button
            type="button"
            data-testid="gallery-close-btn"
            onClick={handleCloseDialog}
            className="absolute top-3 right-3 sm:top-4 sm:right-4 bg-[var(--vecy-gold)] text-black p-2.5 rounded-full hover:brightness-105 transition-colors z-20 cursor-pointer"
            aria-label="Cerrar galería"
          >
            <X className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
          </button>

          <div
            className="relative w-full h-full flex items-center justify-center max-w-5xl select-none touch-pan-y"
            {...swipeHandlers}
          >
            {activeEntry && (
              <img
                src={activeEntry.src}
                alt={`${propertyName} - Vista ${selectedIndex + 1}`}
                className="max-w-full max-h-full object-contain rounded-xl"
              />
            )}

            {hasMultiplePhotos && (
              <>
                <button
                  type="button"
                  onClick={handlePrevious}
                  className="absolute left-2 sm:left-4 bg-[var(--vecy-gold)] text-black p-2.5 sm:p-3 rounded-full cursor-pointer"
                  aria-label="Imagen anterior"
                >
                  <ChevronLeft className="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="absolute right-2 sm:right-4 bg-[var(--vecy-gold)] text-black p-2.5 sm:p-3 rounded-full cursor-pointer"
                  aria-label="Imagen siguiente"
                >
                  <ChevronRight className="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
                </button>
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/80 px-5 py-2 rounded-full text-white text-xs sm:text-sm font-semibold border border-white/15">
                  {selectedIndex + 1} / {images.length}
                </div>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
