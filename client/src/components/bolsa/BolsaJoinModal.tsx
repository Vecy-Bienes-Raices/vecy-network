import React, { useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { CheckCircle2, Copy, ShieldCheck, Share2, Users, X, ExternalLink, AlertCircle } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  BOLSA_MAX_PROMOTERS_PER_PROPERTY,
  LEY_527_BOLSA_TERMS_SUMMARY,
  LEY_527_BOLSA_TERMS_VERSION,
} from "../../../../shared/bolsaAgreement";

export interface BolsaStatusSummary {
  propertyId: number;
  bolsaEnabled: boolean;
  maxPromoters: number;
  activePromotersCount: number;
  slotsRemaining: number;
  isFull: boolean;
  isOwner: boolean;
  myEnrollment: {
    enrollmentId: number;
    refCode: string;
    sharePath: string;
    pointsTotal: number;
    validClicksCount: number;
    deepInteractionsCount: number;
    scheduledVisitsCount: number;
    termsAcceptedAt: string;
    termsVersion: string;
  } | null;
}

interface BolsaJoinModalProps {
  isOpen: boolean;
  onClose: () => void;
  propertyId: number;
  propertyTitle: string;
  initialStatus?: BolsaStatusSummary | null;
  onJoined?: () => void;
}

export default function BolsaJoinModal({
  isOpen,
  onClose,
  propertyId,
  propertyTitle,
  initialStatus,
  onJoined,
}: BolsaJoinModalProps) {
  const [, navigate] = useLocation();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [joinedRefCode, setJoinedRefCode] = useState<string | null>(
    initialStatus?.myEnrollment?.refCode || null,
  );
  const [slotsRemaining, setSlotsRemaining] = useState<number>(
    initialStatus?.slotsRemaining ?? BOLSA_MAX_PROMOTERS_PER_PROPERTY,
  );
  const [activeCount, setActiveCount] = useState<number>(
    initialStatus?.activePromotersCount ?? 0,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const utils = trpc.useUtils();
  const statusQuery = trpc.bolsaPilot.getPropertyBolsaStatus.useQuery(
    { propertyId },
    { enabled: isOpen && propertyId > 0 },
  );

  const joinMutation = trpc.bolsaPilot.joinPropertyBolsa.useMutation({
    onSuccess: (res) => {
      setErrorMsg(null);
      setJoinedRefCode(res.enrollment?.refCode || null);
      setSlotsRemaining(res.slotsRemaining);
      setActiveCount(res.activePromotersCount);
      void utils.bolsaPilot.getPropertyBolsaStatus.invalidate({ propertyId });
      void utils.properties.listCatalog.invalidate();
      void utils.properties.getById.invalidate({ id: propertyId });
      void utils.bolsaPilot.getMyPromoterDashboard.invalidate();
      toast.success(
        res.alreadyEnrolled
          ? "Ya estabas inscrito en la Bolsa de este inmueble"
          : "¡Bienvenido a la Bolsa Colaborativa! Ya tienes tu enlace limpio.",
      );
      onJoined?.();
    },
    onError: (err) => {
      setErrorMsg(err.message || "No fue posible completar tu inscripción en la Bolsa.");
    },
  });

  useEffect(() => {
    const live = statusQuery.data || initialStatus;
    if (live) {
      setSlotsRemaining(live.slotsRemaining);
      setActiveCount(live.activePromotersCount);
      if (live.myEnrollment?.refCode) {
        setJoinedRefCode(live.myEnrollment.refCode);
      }
    }
  }, [statusQuery.data, initialStatus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      setErrorMsg(null);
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
      dialog.returnValue = "";
      onClose();
    };

    dialog.addEventListener("close", handleClose);

    // Fallback para navegadores sin closedby="any" (ej. Safari)
    let cleanupOutside: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
    };
  }, [onClose]);

  const maxPromoters = statusQuery.data?.maxPromoters ?? initialStatus?.maxPromoters ?? BOLSA_MAX_PROMOTERS_PER_PROPERTY;
  const isFull = slotsRemaining <= 0 && !joinedRefCode;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://vecygroup.com";
  const shareUrl = joinedRefCode ? `${origin}/property/${propertyId}?ref=${joinedRefCode}` : "";

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Enlace rastreable copiado", { description: shareUrl });
    } catch {
      toast.info("Copia este enlace", { description: shareUrl });
    }
  };

  const handleShareWhatsApp = () => {
    if (!shareUrl) return;
    const msg = encodeURIComponent(
      `Mira esta oportunidad verificada en Vecy Network: ${propertyTitle}\n${shareUrl}`,
    );
    window.open(`https://wa.me/?text=${msg}`, "_blank", "noopener,noreferrer");
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as any)}
      aria-labelledby={titleId}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-3xl border border-amber-500/40 bg-zinc-950 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/80 backdrop:backdrop-blur-sm backdrop:overflow-hidden"
      style={{ overscrollBehavior: "contain" }}
    >
      <div className="p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Bolsa Colaborativa · 40/10/10/40</span>
            </div>
            <h1 id={titleId} className="text-lg sm:text-xl font-black text-white leading-snug">
              {joinedRefCode ? "Tu enlace de promoción está activo" : "Unirme a la bolsa de este inmueble"}
            </h1>
            <p className="text-xs text-zinc-400 line-clamp-2">{propertyTitle}</p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Cerrar ventana"
            className="shrink-0 rounded-xl border border-white/10 bg-zinc-900 p-2 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-zinc-900/80 px-4 py-3 text-xs">
          <span className="inline-flex items-center gap-2 font-bold text-zinc-200">
            <Users className="w-4 h-4 text-amber-400" />
            Cupos en este inmueble
          </span>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-black ${
              isFull
                ? "bg-red-500/15 text-red-300 border border-red-500/30"
                : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
            }`}
          >
            {isFull ? `Cupos completos (${maxPromoters}/${maxPromoters})` : `${slotsRemaining} de ${maxPromoters} cupos disponibles`}
          </span>
        </div>

        {!joinedRefCode ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-2.5">
                <div className="text-base font-black text-amber-400">+1 pt</div>
                <div className="text-zinc-400">Clic válido</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-2.5">
                <div className="text-base font-black text-amber-400">+3 pts</div>
                <div className="text-zinc-400">Interacción</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-2.5">
                <div className="text-base font-black text-emerald-400">+10 pts</div>
                <div className="text-zinc-400">Visita agendada</div>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/25 bg-black/50 p-3.5 text-[11px] text-zinc-300 space-y-1.5 leading-relaxed">
              <p className="font-bold text-amber-300">Reglas claras de comisión (base 3 %):</p>
              <p>• <strong>Cruce directo sin bolsa:</strong> 40 % captador · 20 % VECY · 40 % colocador.</p>
              <p>• <strong>Con Bolsa Colaborativa:</strong> 40 % captador · 10 % VECY · 10 % repartido por puntos entre hasta 7 promotores · 40 % colocador.</p>
              <p>• <strong>Bonus si traes al comprador:</strong> acumulas el 40 % de colocador + tu cuota proporcional del 10 %.</p>
            </div>

            <label className="flex items-start gap-2.5 rounded-2xl border border-white/15 bg-zinc-900/70 p-3.5 text-[11px] text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-amber-500 shrink-0"
                data-testid="bolsa-ley527-checkbox"
              />
              <span className="leading-relaxed">
                {LEY_527_BOLSA_TERMS_SUMMARY}{" "}
                <span className="text-zinc-500 font-mono block mt-1">
                  Versión electrónica: {LEY_527_BOLSA_TERMS_VERSION}
                </span>
              </span>
            </label>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="sm:w-1/3 min-h-[44px] rounded-xl border border-white/15 bg-zinc-900 px-4 py-2.5 text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!termsAccepted || isFull || joinMutation.isPending}
                onClick={() => joinMutation.mutate({ propertyId, termsAccepted })}
                data-testid="bolsa-accept-join-btn"
                className="flex-1 min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider px-4 py-2.5 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>
                  {joinMutation.isPending
                    ? "Generando enlace..."
                    : isFull
                      ? "Cupos completos (7/7)"
                      : "Aceptar y generar mi enlace"}
                </span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <div className="space-y-1">
                <p className="font-bold text-emerald-300">Protección del captador y atribución activas</p>
                <p className="text-[11px] leading-relaxed">
                  Quien abra tu enlace verá la ficha limpia <strong>sin teléfono ni contacto del captador original</strong>. Toda visita o clic válido suma puntos automáticamente a tu tablero ({activeCount}/{maxPromoters} promotores activos).
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-zinc-400">
                Tu enlace rastreable único
              </label>
              <div className="rounded-xl border border-amber-500/30 bg-black p-3 font-mono text-xs text-amber-300 break-all">
                {shareUrl}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider px-4 py-2.5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Copy className="w-4 h-4 shrink-0" />
                <span>Copiar enlace</span>
              </button>
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider px-4 py-2.5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Enviar por WhatsApp</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                dialogRef.current?.close();
                navigate("/bolsa?tab=participaciones");
              }}
              className="w-full min-h-[40px] rounded-xl border border-white/15 bg-zinc-900 hover:bg-zinc-800 text-xs font-bold text-zinc-200 px-4 py-2 flex items-center justify-center gap-2 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
              <span>Ver mis puntos en el Tablero Bolsa</span>
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
