import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface BolsaOfferMediaProps {
  title: string;
  photos: string[];
  thumbnails?: string[];
  variant: "cover" | "gallery";
  testIdPrefix?: string;
}

export default function BolsaOfferMedia({
  title,
  photos,
  thumbnails,
  variant,
  testIdPrefix = "bolsa-media",
}: BolsaOfferMediaProps) {
  const [failedIndices, setFailedIndices] = useState<Record<number, true>>({});
  const [activePos, setActivePos] = useState(0);

  const validItems = useMemo(
    () =>
      (Array.isArray(photos) ? photos : [])
        .map((src, idx) => ({
          idx,
          src: String(src || "").trim(),
          thumb: String(thumbnails?.[idx] || src || "").trim(),
        }))
        .filter((item) => item.src.length > 0 && !failedIndices[item.idx]),
    [photos, thumbnails, failedIndices],
  );

  // Si ninguna foto carga o no hay fotos aprobadas, oculta el recuadro por completo
  if (validItems.length === 0) {
    return null;
  }

  const safePos = activePos >= validItems.length ? 0 : activePos;
  const activeItem = validItems[safePos] || validItems[0];

  const handleImageError = (originalIndex: number) => {
    setFailedIndices((prev) => {
      if (prev[originalIndex]) return prev;
      return { ...prev, [originalIndex]: true };
    });
    setActivePos(0);
  };

  if (variant === "cover") {
    return (
      <div
        data-testid={`${testIdPrefix}-cover-wrap`}
        className="w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950"
      >
        <img
          src={activeItem.src}
          alt={title}
          data-testid={`${testIdPrefix}-cover`}
          onError={() => handleImageError(activeItem.idx)}
          className="w-full aspect-[16/10] object-cover block"
        />
      </div>
    );
  }

  const hasGallery = validItems.length > 1;

  return (
    <section
      aria-label={`Fotos de ${title}`}
      data-testid={`${testIdPrefix}-gallery`}
      className="w-full space-y-2.5"
    >
      <div className="relative w-full overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        <img
          src={activeItem.src}
          alt={hasGallery ? `${title} (${safePos + 1} de ${validItems.length})` : title}
          data-testid="ficha-hero-photo"
          onError={() => handleImageError(activeItem.idx)}
          className="w-full aspect-[16/10] sm:aspect-[16/9] object-cover block"
        />

        {hasGallery && (
          <>
            <button
              type="button"
              aria-label="Foto anterior"
              data-testid="gallery-prev"
              onClick={() => setActivePos((prev) => (prev - 1 + validItems.length) % validItems.length)}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/80 border border-amber-500/40 text-white flex items-center justify-center cursor-pointer hover:bg-zinc-900"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              aria-label="Foto siguiente"
              data-testid="gallery-next"
              onClick={() => setActivePos((prev) => (prev + 1) % validItems.length)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-zinc-950/80 border border-amber-500/40 text-white flex items-center justify-center cursor-pointer hover:bg-zinc-900"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <span
              data-testid="gallery-counter"
              className="absolute bottom-2.5 right-2.5 rounded-full bg-zinc-950/85 border border-zinc-700 px-2.5 py-1 text-[11px] font-bold text-amber-300"
            >
              {safePos + 1} / {validItems.length}
            </span>
          </>
        )}
      </div>

      {hasGallery && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {validItems.map((item, pos) => (
            <button
              key={item.idx}
              type="button"
              data-testid={`gallery-thumb-${pos}`}
              onClick={() => setActivePos(pos)}
              className={`shrink-0 rounded-xl overflow-hidden border-2 transition cursor-pointer ${
                pos === safePos ? "border-amber-400" : "border-zinc-800 opacity-75 hover:opacity-100"
              }`}
            >
              <img
                src={item.thumb}
                alt={`${title} miniatura ${pos + 1}`}
                onError={() => handleImageError(item.idx)}
                className="w-20 h-14 object-cover block"
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
