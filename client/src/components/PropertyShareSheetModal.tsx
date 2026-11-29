import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Copy,
  ExternalLink,
  EyeOff,
  Palette,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { FaWhatsapp, FaFacebook, FaLinkedin } from 'react-icons/fa';
import { FaXTwitter } from 'react-icons/fa6';
import {
  buildFichaShareMessage,
  buildPropertyShareUrl,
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

const MODE_OPTIONS: Array<{
  id: FichaBrandMode;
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
    shortDesc: 'Incluye tu logo, colores corporativos y tus datos de contacto directos (estilo Wasi).',
  },
  {
    id: 'vecy',
    label: 'Oficial Vecy',
    shortDesc: 'Enlace con respaldo oficial del portal y agenda verificada.',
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
  const [selectedMode, setSelectedMode] = useState<FichaBrandMode>(initialMode);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (isOpen) {
      setSelectedMode(initialMode);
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
    return buildFichaShareMessage({
      property,
      mode: selectedMode,
      url: cleanShareUrl,
      agencyName: agencyName || undefined,
      contactPhone: contactPhone || undefined,
    });
  }, [property, selectedMode, cleanShareUrl, agencyName, contactPhone]);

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
  const encodedUrl = encodeURIComponent(cleanShareUrl);
  const encodedWhatsapp = encodeURIComponent(richMessage);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as any)}
      aria-labelledby={titleId}
      className="vecy-native-modal m-auto w-[calc(100%-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl border border-amber-500/30 bg-zinc-950 p-0 text-white shadow-2xl"
    >
      <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base sm:text-lg font-black uppercase tracking-wider text-amber-400">
              Compartir Ficha del Inmueble
            </h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {property?.name || `Inmueble #${propertyId}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector de 3 Modos estilo Wasi */}
        <div className="grid grid-cols-3 gap-1.5 bg-black/70 p-1.5 rounded-2xl border border-white/10">
          {MODE_OPTIONS.map((opt) => {
            const active = selectedMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedMode(opt.id)}
                className={`px-2 py-2.5 rounded-xl text-[10px] sm:text-[11px] font-black uppercase tracking-wide flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                  active
                    ? opt.id === 'neutral'
                      ? 'bg-zinc-100 text-zinc-950 shadow-md'
                      : opt.id === 'branded'
                        ? 'bg-sky-600 text-white shadow-md'
                        : 'bg-amber-500 text-black shadow-md'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
              >
                {opt.id === 'neutral' && <EyeOff className="w-3.5 h-3.5" />}
                {opt.id === 'branded' && <Palette className="w-3.5 h-3.5" />}
                {opt.id === 'vecy' && <Sparkles className="w-3.5 h-3.5" />}
                <span className="leading-tight text-center">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Explicación clara del modo elegido */}
        <div
          className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
            selectedMode === 'neutral'
              ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
              : selectedMode === 'branded'
                ? 'bg-sky-950/40 border-sky-500/30 text-sky-200'
                : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
          }`}
        >
          {activeMeta.shortDesc}
        </div>

        {/* Preview del enlace limpio */}
        <div className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400 block">
            Enlace directo listo para compartir
          </span>
          <div className="px-3.5 py-2.5 rounded-xl bg-black/80 border border-white/10 font-mono text-[11px] text-zinc-300 break-all">
            {cleanShareUrl}
          </div>
        </div>

        {/* Botones principales de copia y WhatsApp */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => copyToClipboard(cleanShareUrl, 'url')}
            className="w-full py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-black flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {copiedUrl ? <CheckCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedUrl ? '¡Enlace Copiado!' : 'Copiar Enlace'}</span>
          </button>

          <a
            href={`https://api.whatsapp.com/send?text=${encodedWhatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-2 transition-all"
          >
            <FaWhatsapp className="w-4 h-4" />
            <span>Enviar por WhatsApp</span>
          </a>
        </div>

        {/* Copiar texto completo + Abrir + Personalizar PDF */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => copyToClipboard(richMessage, 'text')}
            className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedText ? <CheckCheck className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedText ? 'Texto Copiado' : 'Copiar Texto'}</span>
          </button>

          <a
            href={cleanShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-[11px] font-bold flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir Ficha</span>
          </a>

          <a
            href={studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-amber-300 text-[11px] font-bold flex items-center justify-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Editar / PDF</span>
          </a>
        </div>

        {/* Redes sociales rápidas */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          <span className="text-[10px] uppercase tracking-wider font-bold text-zinc-500">
            Redes:
          </span>
          <div className="flex items-center gap-2">
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-[#1877F2]/15 hover:bg-[#1877F2]/30 text-[#1877F2] border border-[#1877F2]/30"
              aria-label="Compartir en Facebook"
            >
              <FaFacebook className="w-4 h-4" />
            </a>
            <a
              href={`https://twitter.com/intent/tweet?url=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15"
              aria-label="Compartir en X"
            >
              <FaXTwitter className="w-4 h-4" />
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-[#0A66C2]/15 hover:bg-[#0A66C2]/30 text-[#0A66C2] border border-[#0A66C2]/30"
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
