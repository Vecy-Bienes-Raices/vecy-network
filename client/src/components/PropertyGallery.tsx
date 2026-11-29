import { useState, useRef, useEffect, type TouchEvent } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

interface PropertyGalleryProps {
  images: string[];
  propertyName: string;
}

export default function PropertyGallery({ images: rawImages, propertyName }: PropertyGalleryProps) {
  const safeArray = Array.isArray(rawImages) ? rawImages.filter(Boolean) : (typeof rawImages === 'string' ? [rawImages] : []);
  const images = (safeArray.length > 0 ? safeArray : ['https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?w=1200&auto=format&fit=crop&q=80'])
    .map(u => {
      if (u && typeof u === 'string' && u.includes('/uploads/')) return u.substring(u.indexOf('/uploads/'));
      return String(u);
    });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  useEffect(() => {
    if (selectedIndex >= images.length) {
      setSelectedIndex(0);
    }
  }, [images.length, selectedIndex]);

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

  return (
    <>
      {/* Galería Principal */}
      <div className="space-y-3 sm:space-y-4 min-w-0 w-full max-w-full overflow-hidden">
        {/* Imagen Principal */}
        <div
          className="relative w-full aspect-[4/3] sm:aspect-auto sm:h-96 md:h-[500px] rounded-2xl overflow-hidden group cursor-pointer card-float select-none touch-pan-y"
          onClick={() => setIsFullscreen(true)}
          {...swipeHandlers}
        >
          <img
            src={images[selectedIndex]}
            alt={`${propertyName} - Vista ${selectedIndex + 1}`}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
          
          {/* Overlay con controles */}
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-300 flex items-center justify-between p-2.5 sm:p-4">
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePrevious();
              }}
              className="bg-black/50 hover:bg-accent hover:text-black transition-all duration-300 rounded-full p-2 glow-gold"
              aria-label="Foto anterior"
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleNext();
              }}
              className="bg-black/50 hover:bg-accent hover:text-black transition-all duration-300 rounded-full p-2 glow-gold"
              aria-label="Siguiente foto"
            >
              <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>

          {/* Indicador de imagen */}
          <div className="absolute bottom-3 sm:bottom-4 left-1/2 transform -translate-x-1/2 bg-black/70 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full text-white text-xs sm:text-sm font-semibold">
            {selectedIndex + 1} / {images.length}
          </div>
        </div>

        {/* Miniaturas Carousel */}
        <div className="relative flex items-center gap-2 min-w-0 w-full max-w-full">
          {/* Botón Prev Miniaturas */}
          <button 
            onClick={() => scrollThumbnails('left')}
            className="shrink-0 bg-[#1a1410]/80 hover:bg-accent hover:text-black transition-colors rounded-full p-2 border border-accent/20 glow-gold-sm z-10 hidden sm:block"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          {/* Contenedor Scrollable */}
          <div 
            ref={scrollContainerRef}
            className="flex-1 min-w-0 flex gap-2 sm:gap-3 overflow-x-auto snap-x snap-mandatory py-2 px-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          >
            {images.map((image, idx) => (
              <button
                key={idx}
                onClick={() => setSelectedIndex(idx)}
                className={`relative shrink-0 w-16 h-16 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-xl overflow-hidden transition-all duration-300 snap-center ${
                  idx === selectedIndex
                    ? 'ring-2 ring-accent glow-gold scale-105'
                    : 'opacity-60 hover:opacity-100 hover:scale-105'
                }`}
              >
                <img
                  src={image}
                  alt={`Miniatura ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>

          {/* Botón Next Miniaturas */}
          <button 
            onClick={() => scrollThumbnails('right')}
            className="shrink-0 bg-[#1a1410]/80 hover:bg-accent hover:text-black transition-colors rounded-full p-2 border border-accent/20 glow-gold-sm z-10 hidden sm:block"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Modal Fullscreen */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-2 sm:p-4">
          <button
            onClick={() => setIsFullscreen(false)}
            className="absolute top-3 right-3 sm:top-4 sm:right-4 bg-accent text-black p-2 rounded-full hover:scale-110 transition-transform duration-300 glow-gold z-10"
            aria-label="Cerrar galería"
          >
            <X className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>

          <div
            className="relative w-full h-full flex items-center justify-center max-w-6xl select-none touch-pan-y"
            {...swipeHandlers}
          >
            <img
              src={images[selectedIndex]}
              alt={`${propertyName} - Vista ${selectedIndex + 1}`}
              className="max-w-full max-h-full object-contain"
            />

            {/* Controles Fullscreen */}
            <button
              onClick={handlePrevious}
              className="absolute left-2 sm:left-4 bg-accent text-black p-2 sm:p-3 rounded-full hover:scale-110 transition-transform duration-300 glow-gold"
              aria-label="Imagen anterior"
            >
              <ChevronLeft className="w-6 h-6 sm:w-8 sm:h-8" />
            </button>
            <button
              onClick={handleNext}
              className="absolute right-2 sm:right-4 bg-accent text-black p-2 sm:p-3 rounded-full hover:scale-110 transition-transform duration-300 glow-gold"
              aria-label="Imagen siguiente"
            >
              <ChevronRight className="w-6 h-6 sm:w-8 sm:h-8" />
            </button>

            {/* Indicador Fullscreen */}
            <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 bg-black/70 px-6 py-3 rounded-full text-white text-sm font-semibold">
              {selectedIndex + 1} / {images.length}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
