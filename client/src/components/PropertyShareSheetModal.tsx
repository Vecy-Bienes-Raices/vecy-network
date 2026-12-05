import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Copy,
  ExternalLink,
  EyeOff,
  Palette,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { FaWhatsapp, FaFacebook, FaLinkedin } from 'react-icons/fa';
import { FaXTwitter } from 'react-icons/fa6';
import {
  buildFichaShareMessage,
  buildPropertyShareUrl,
  safeEncodeURIComponent,
  type FichaBrandMode,
} from '../../../shared/propertyFichaTemplates';

interface PropertyShareSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  property: any;
  agentId?: number | null;
  agencyName?: string | null;
  contactPhone?: string | null;
  refToken?: string | null;
  initialMode?: FichaBrandMode;
}

type ShareSheetMode = 'neutral' | 'branded';

const normalizeMode = (mode?: FichaBrandMode): ShareSheetMode =>
  mode === 'branded' ? 'branded' : 'neutral';

const MODE_OPTIONS: Array<{
  id: ShareSheetMode;
  label: string;
  shortDesc: string;
}> = [
  {
    id: 'neutral',
    label: 'Sin Marca (Blanca)',
    shortDesc: 'Cero logos, cero menú y cero datos de contacto (ni tuyos ni de Vecy). Ideal para colegas y difusión libre.',
  },
  {
    id: 'branded',
    label: 'Con Mi Marca',
    shortDesc: 'Incluye tu logo, colores corporativos y tus datos de contacto directos.',
  },
];

export default function PropertyShareSheetModal({
  isOpen,
  onClose,
  property,
  agentId,
  agencyName,
  contactPhone,
  refToken,
  initialMode = 'neutral',
}: PropertyShareSheetModalProps) {
  const [selectedMode, setSelectedMode] = useState<ShareSheetMode>(() => normalizeMode(initialMode));
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (isOpen) {
      setSelectedMode(normalizeMode(initialMode));
    }
  }, [isOpen, initialMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (isOpen) onClose();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback para navegadores sin soporte nativo de closedby="any" (ej. Safari)
    let cleanupOutside: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (cleanupOutside) cleanupOutside();
    };
  }, [isOpen, onClose]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vecygroup.com';
  const propertyId = property?.id || property?.numericId || 0;

  const cleanShareUrl = useMemo(() => {
    return buildPropertyShareUrl({
      origin,
      propertyId,
      mode: selectedMode,
      agentId: selectedMode === 'branded' ? agentId : undefined,
      refToken: refToken || undefined,
      studio: false,
    });
  }, [origin, propertyId, selectedMode, agentId, refToken]);

  const studioUrl = useMemo(() => {
    return buildPropertyShareUrl({
      origin,
      propertyId,
      mode: selectedMode,
      agentId: selectedMode === 'branded' ? agentId : undefined,
      refToken: refToken || undefined,
      studio: true,
    });
  }, [origin, propertyId, selectedMode, agentId, refToken]);

  const richMessage = useMemo(() => {
    if (!isOpen) return '';
    return buildFichaShareMessage({
      property,
      mode: selectedMode,
      url: cleanShareUrl,
      agencyName: agencyName || undefined,
      contactPhone: contactPhone || undefined,
    });
  }, [isOpen, property, selectedMode, cleanShareUrl, agencyName, contactPhone]);

  const copyToClipboard = async (value: string, kind: 'url' | 'text') => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    if (kind === 'url') {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2200);
    } else {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2200);
    }
  };

  const activeMeta = MODE_OPTIONS.find((m) => m.id === selectedMode) || MODE_OPTIONS[0];
  const encodedUrl = safeEncodeURIComponent(cleanShareUrl);
  const encodedWhatsapp = safeEncodeURIComponent(richMessage);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as any)}
      aria-labelledby={titleId}
      className="vecy-native-modal m-auto w-[calc(100%-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl border border-[#d4af37]/35 bg-gradient-to-br from-[#0f0f0f] via-[#070707] to-[#000000] p-0 text-[#f0f0f0] shadow-[0_0_50px_rgba(191,149,63,0.18),inset_0_1px_0_rgba(252,246,186,0.12)]"
    >
      <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-4 border-b border-[#bf953f]/20 pb-4">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base sm:text-lg font-black uppercase tracking-wider text-[#d4af37]">
              Compartir Ficha del Inmueble
            </h1>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {property?.name || `Inmueble #${propertyId}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="p-2 rounded-xl bg-[#121212] hover:bg-[#1c1c1c] border border-[#bf953f]/25 hover:border-[#d4af37]/60 text-zinc-300 hover:text-[#fcf6ba] transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector de 2 Modos Negro/Oro */}
        <div className="grid grid-cols-2 gap-2 bg-[#050505] p-1.5 rounded-2xl border border-[#bf953f]/25">
          {MODE_OPTIONS.map((opt) => {
            const active = selectedMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedMode(opt.id)}
                className={`px-3 py-2.5 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-b from-[#f3d27a] via-[#d4af37] to-[#a87c1e] text-[#0a0a0a] shadow-[0_2px_12px_rgba(212,175,55,0.35)]'
                    : 'text-zinc-400 hover:text-[#fcf6ba] hover:bg-[#141414]'
                }`}
              >
                {opt.id === 'neutral' ? (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Palette className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="leading-tight text-center">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Explicación clara del modo elegido */}
        <div className="rounded-2xl border border-[#bf953f]/30 bg-[#0d0b07] px-4 py-3 text-xs leading-relaxed text-[#f3e5b8]">
          {activeMeta.shortDesc}
        </div>

        {/* Preview del enlace limpio */}
        <div className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block">
            Enlace directo listo para compartir
          </span>
          <div className="px-3.5 py-2.5 rounded-xl bg-[#050505] border border-[#bf953f]/20 font-mono text-[11px] text-zinc-300 break-all">
            {cleanShareUrl}
          </div>
        </div>

        {/* Botones principales de copia y WhatsApp */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => copyToClipboard(cleanShareUrl, 'url')}
            className="btn-gold w-full !py-3 !px-4 text-xs tracking-wider flex items-center justify-center gap-2"
          >
            {copiedUrl ? <CheckCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedUrl ? '¡Enlace Copiado!' : 'Copiar Enlace'}</span>
          </button>

          <a
            href={`https://api.whatsapp.com/send?text=${encodedWhatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-[#0a0a0a] hover:bg-[#141414] border border-[#d4af37]/50 hover:border-[#d4af37] text-[#fcf6ba] shadow-[0_0_18px_rgba(191,149,63,0.15)] flex items-center justify-center gap-2 transition-all"
          >
            <FaWhatsapp className="w-4 h-4 text-[#d4af37]" />
            <span>Enviar por WhatsApp</span>
          </a>
        </div>

        {/* Copiar texto completo + Abrir + Personalizar PDF */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => copyToClipboard(richMessage, 'text')}
            className="py-2.5 px-3 rounded-xl bg-[#0c0c0c] hover:bg-[#161616] border border-[#bf953f]/25 hover:border-[#d4af37]/55 text-zinc-200 hover:text-[#fcf6ba] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedText ? <CheckCheck className="w-3.5 h-3.5 text-[#d4af37]" /> : <Copy className="w-3.5 h-3.5 text-[#d4af37]" />}
            <span>{copiedText ? 'Texto Copiado' : 'Copiar Texto'}</span>
          </button>

          <a
            href={cleanShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-[#0c0c0c] hover:bg-[#161616] border border-[#bf953f]/25 hover:border-[#d4af37]/55 text-zinc-200 hover:text-[#fcf6ba] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#d4af37]" />
            <span>Abrir Ficha</span>
          </a>

          <a
            href={studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-[#0c0c0c] hover:bg-[#161616] border border-[#bf953f]/25 hover:border-[#d4af37]/55 text-zinc-200 hover:text-[#fcf6ba] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#d4af37]" />
            <span>Editar / PDF</span>
          </a>
        </div>

        {/* Redes sociales rápidas */}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#bf953f]/20">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-500">
            Redes:
          </span>
          <div className="flex items-center gap-2">
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-[#0c0c0c] hover:bg-[#181818] text-zinc-300 hover:text-[#d4af37] border border-[#bf953f]/20 hover:border-[#d4af37]/50 transition-colors"
              aria-label="Compartir en Facebook"
            >
              <FaFacebook className="w-4 h-4" />
            </a>
            <a
              href={`https://twitter.com/intent/tweet?url=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-[#0c0c0c] hover:bg-[#181818] text-zinc-300 hover:text-[#d4af37] border border-[#bf953f]/20 hover:border-[#d4af37]/50 transition-colors"
              aria-label="Compartir en X"
            >
              <FaXTwitter className="w-4 h-4" />
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-[#0c0c0c] hover:bg-[#181818] text-zinc-300 hover:text-[#d4af37] border border-[#bf953f]/20 hover:border-[#d4af37]/50 transition-colors"
              aria-label="Compartir en LinkedIn"
            >
              <FaLinkedin className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>
    </dialog>
  );
}
