import React, { useEffect, useId, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ShieldCheck, CheckCircle2, Ban, CalendarCheck, Coins, Send, Bot, AlertTriangle, Play, Pause, Film, Eye, X, ExternalLink, Copy, Sparkles, ImagePlus } from "lucide-react";

function statusBadgeInfo(status: string) {
  if (status === "missing_photos") {
    return { label: "Faltan fotos", cls: "bg-amber-500/20 text-amber-300 border-amber-500/40" };
  }
  if (status === "approved") {
    return { label: "Aprobada", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" };
  }
  if (status === "blocked_contaminated") {
    return { label: "Bloqueada", cls: "bg-red-500/20 text-red-300 border-red-500/40" };
  }
  if (status === "revoked") {
    return { label: "Retirada", cls: "bg-zinc-800 text-zinc-400 border-zinc-700" };
  }
  return { label: "En revisión", cls: "bg-zinc-800 text-zinc-300 border-zinc-700" };
}

export default function AdminBolsaPilot() {
  const utils = trpc.useUtils();
  const deskQuery = trpc.bolsaPilot.adminListDesk.useQuery();
  const campaignQuery = trpc.bolsaPilot.adminGetVitrinaCampaignStatus.useQuery();
  const evolutionSeriesQuery = trpc.bolsaPilot.adminGetEvolutionSeriesStatus.useQuery();
  const launch2027Query = trpc.bolsaPilot.adminGetLaunch2027Status.useQuery();
  const [showCampaignPreview, setShowCampaignPreview] = useState(false);
  const [simCommission, setSimCommission] = useState<string>("15000000");
  const [sourceUrl, setSourceUrl] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [textOnlyPropertyId, setTextOnlyPropertyId] = useState<number | null>(null);
  const [previewChapterNumber, setPreviewChapterNumber] = useState<number | null>(null);
  const [previewLaunchEpisodeNumber, setPreviewLaunchEpisodeNumber] = useState<number | null>(null);
  const previewDialogRef = useRef<HTMLDialogElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewTitleId = useId();
  const launchDialogRef = useRef<HTMLDialogElement | null>(null);
  const launchVideoRef = useRef<HTMLVideoElement | null>(null);
  const launchTitleId = useId();
  const previewChapter =
    evolutionSeriesQuery.data?.chapters.find((c) => c.chapter === previewChapterNumber) ?? null;
  const previewLaunchEpisode =
    launch2027Query.data?.episodes.find((e) => e.episode === previewLaunchEpisodeNumber) ?? null;

  const closeLaunchPreview = () => {
    if (launchVideoRef.current) launchVideoRef.current.pause();
    if (launchDialogRef.current?.open) launchDialogRef.current.close();
    setPreviewLaunchEpisodeNumber(null);
  };

  useEffect(() => {
    const dialog = launchDialogRef.current;
    if (!dialog) return;
    if (previewLaunchEpisodeNumber !== null) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      if (launchVideoRef.current) launchVideoRef.current.pause();
      dialog.close();
    }
  }, [previewLaunchEpisodeNumber]);

  useEffect(() => {
    const dialog = launchDialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutsideRect = (ev: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom;
    };
    const onPointerDown = (ev: PointerEvent) => {
      pressedOutside = dialog.open && isOutsideRect(ev);
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (pressedOutside && dialog.open && isOutsideRect(ev)) dialog.close();
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const copyLaunchText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Copiado: ${label}`);
    } catch {
      toast.error("No se pudo copiar el texto al portapapeles.");
    }
  };

  const closeChapterPreview = () => {
    if (previewVideoRef.current) previewVideoRef.current.pause();
    if (previewDialogRef.current?.open) previewDialogRef.current.close();
    setPreviewChapterNumber(null);
  };

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewChapterNumber !== null) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      if (previewVideoRef.current) previewVideoRef.current.pause();
      dialog.close();
    }
  }, [previewChapterNumber]);

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement === "undefined" || "closedBy" in HTMLDialogElement.prototype) {
      return;
    }
    let pressedOutside = false;
    const isOutsideRect = (ev: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        ev.clientX < rect.left ||
        ev.clientX > rect.right ||
        ev.clientY < rect.top ||
        ev.clientY > rect.bottom
      );
    };
    const onPointerDown = (ev: PointerEvent) => {
      pressedOutside = dialog.open && isOutsideRect(ev);
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (pressedOutside && dialog.open && isOutsideRect(ev)) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const prepareDraft = trpc.bolsaPilot.prepareAuthorizedDraft.useMutation({
    onSuccess: (draft) => {
      toast.success(`${draft.publicRef} guardada para revisión`);
      setSourceUrl("");
      setAuthorized(false);
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const approveOffer = trpc.bolsaPilot.approveCleanOffer.useMutation({
    onSuccess: () => {
      setTextOnlyPropertyId(null);
      toast.success("Ficha limpia aprobada");
      void utils.bolsaPilot.adminListDesk.invalidate();
      void utils.properties.listCatalog.invalidate();
      void utils.properties.getById.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const revokeOffer = trpc.bolsaPilot.revokeCleanOffer.useMutation({
    onSuccess: () => {
      toast.success("Ficha y enlaces de difusión revocados");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const confirmVisit = trpc.bolsaPilot.adminConfirmVisit.useMutation({
    onSuccess: () => {
      toast.success("Cita confirmada por Administración");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const confirmDocumentReview = trpc.bolsaPilot.completeVisitDocumentVerification.useMutation({
    onSuccess: () => {
      toast.success("Cotejo documental registrado");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const markVisitDone = trpc.bolsaPilot.adminMarkVisitCompleted.useMutation({
    onSuccess: () => {
      toast.success("Visita marcada como realizada");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const simulateSettlement = trpc.bolsaPilot.adminSimulateSettlement.useMutation({
    onSuccess: (sim) => {
      toast.success(
        `Simulación 10% guardada: $${sim.bolsaPoolTenPercentCop.toLocaleString("es-CO")} COP`,
      );
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const approveDemand = trpc.bolsaPilot.approveCleanDemand.useMutation({
    onSuccess: () => {
      toast.success("Demanda limpia aprobada");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const revokeDemand = trpc.bolsaPilot.revokeCleanDemand.useMutation({
    onSuccess: () => {
      toast.success("Demanda retirada de la vitrina pública");
      void utils.bolsaPilot.adminListDesk.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const dispatchCampaign = trpc.bolsaPilot.adminDispatchVitrinaCampaign.useMutation({
    onSuccess: (res) => {
      if (res.skippedAlreadySent) {
        toast.info("Este comunicado ya fue enviado anteriormente.");
      } else {
        const sentOk = res.results.filter((r) => r.ok).length;
        toast.success(`Campaña despachada (${sentOk}/${res.results.length} envíos exitosos).`);
      }
      void utils.bolsaPilot.adminGetVitrinaCampaignStatus.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const toggleSeriesEnabled = trpc.bolsaPilot.adminSetEvolutionSeriesEnabled.useMutation({
    onSuccess: (st) => {
      toast.success(st.enabled ? "Serie Evolutiva ACTIVADA (10:15 a. m. y 7:15 p. m.)" : "Serie Evolutiva PAUSADA");
      void utils.bolsaPilot.adminGetEvolutionSeriesStatus.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const dispatchSeriesChapter = trpc.bolsaPilot.adminDispatchEvolutionChapter.useMutation({
    onSuccess: (res) => {
      if (res.skippedAlreadySent) {
        toast.info(`El Capítulo ${res.chapter} ya fue enviado antes.`);
      } else {
        const okCount = res.results.filter((r) => r.ok).length;
        toast.success(`Capítulo ${res.chapter} enviado (${okCount}/${res.results.length} entregas).`);
      }
      void utils.bolsaPilot.adminGetEvolutionSeriesStatus.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const toggleLaunch2027Enabled = trpc.bolsaPilot.adminSetLaunch2027Enabled.useMutation({
    onSuccess: (st) => {
      toast.success(
        st.enabled
          ? "Campaña Lanzamiento 2027 ACTIVADA (9:00 a. m. y 6:00 p. m.)"
          : "Campaña Lanzamiento 2027 PAUSADA",
      );
      void utils.bolsaPilot.adminGetLaunch2027Status.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const dispatchLaunch2027Episode = trpc.bolsaPilot.adminDispatchLaunch2027Episode.useMutation({
    onSuccess: (res) => {
      if (res.skippedAlreadySent) {
        toast.info(`El Episodio ${res.episode} ya fue enviado anteriormente.`);
      } else {
        const okCount = res.results.filter((r) => r.ok).length;
        toast.success(`Episodio ${res.episode} enviado (${okCount}/${res.results.length} entregas).`);
      }
      void utils.bolsaPilot.adminGetLaunch2027Status.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const data = deskQuery.data;
  if (!data) {
    return (
      <div className="p-6 text-sm text-zinc-400">
        Cargando mesa privada del Piloto Bolsa Colaborativa...
      </div>
    );
  }

  const alertsSummary = data.alertsSummary || {
    pendingExceptionsCount: 0,
    pendingVisitsCount: 0,
    totalAlerts: 0,
    autoApprovedOffersCount: 0,
    autoApprovedDemandsCount: 0,
  };
  const campaignData = campaignQuery.data;
  const previewMedia = previewChapter && (
    <div className="min-w-0 space-y-2">
      {previewChapter.mediaType === "video" ? (
        <video
          ref={previewVideoRef}
          key={previewChapter.publicUrl}
          src={previewChapter.publicUrl}
          aria-label={`Video del capítulo ${previewChapter.chapter}`}
          controls
          playsInline
          preload="metadata"
          className="w-full max-h-[52vh] rounded-xl border border-[#d4af37]/30 bg-black object-contain"
        />
      ) : (
        <img
          src={previewChapter.publicUrl}
          alt={previewChapter.title}
          className="w-full max-h-[52vh] rounded-xl border border-[#d4af37]/30 bg-black object-contain"
        />
      )}
      <div className="flex justify-end">
        <a
          href={previewChapter.publicUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs font-bold text-[#d4af37] hover:underline inline-flex items-center gap-1"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          {previewChapter.mediaType === "video" ? "Abrir video" : "Abrir imagen"}
        </a>
      </div>
    </div>
  );
  const previewPoll = previewChapter && (
    <div className="rounded-xl bg-zinc-900/70 border border-[#d4af37]/30 p-3 space-y-2 text-xs">
      <div className="font-bold text-[#d4af37]">
        {previewChapter.pollTargets?.includes("canal")
          ? "Encuesta en el Canal Oficial y el Grupo 1"
          : previewChapter.chapter === 10
            ? "Encuesta Oficial Grupo 1 (4 opciones)"
            : "Encuesta en Grupos 1, 2 y 3"}
      </div>
      <p className="font-bold text-white">{previewChapter.groupPoll.question}</p>
      <ol className="space-y-1 text-zinc-300 list-decimal list-inside">
        {previewChapter.groupPoll.options.map((opt) => (
          <li key={opt}>{opt}</li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="rounded-2xl border border-[#d4af37]/30 bg-[#0a0a0f]/74 backdrop-blur-md p-4 space-y-3 shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
            <ShieldCheck className="w-4 h-4" />
            <span>Portero Automático JanIA y Bolsa Colaborativa (Solo Jani y Eduardo)</span>
          </div>
          {alertsSummary.totalAlerts > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
              <AlertTriangle className="w-3.5 h-3.5" />
              {alertsSummary.totalAlerts} alerta(s) requieren revisión
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-400">
          JanIA revisa y aprueba automáticamente Ofertas, Demandas y fotos de usuarios registrados y ofertas limpias del Grupo 1. Aquí solo atiendes excepciones, citas pendientes o comunicados.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
          <div className="rounded-xl bg-[#0a0a0f]/68 border border-emerald-500/25 p-2.5">
            <div className="text-zinc-400 text-[10px] uppercase">Ofertas Auto-Aprobadas</div>
            <div className="text-emerald-400 font-black text-base flex items-center gap-1"><Bot className="w-3.5 h-3.5" /> {alertsSummary.autoApprovedOffersCount}</div>
          </div>
          <div className="rounded-xl bg-[#0a0a0f]/68 border border-emerald-500/25 p-2.5">
            <div className="text-zinc-400 text-[10px] uppercase">Demandas Auto-Aprobadas</div>
            <div className="text-emerald-400 font-black text-base flex items-center gap-1"><Bot className="w-3.5 h-3.5" /> {alertsSummary.autoApprovedDemandsCount}</div>
          </div>
          <div className="rounded-xl bg-[#0a0a0f]/68 border border-[#d4af37]/25 p-2.5">
            <div className="text-zinc-400 text-[10px] uppercase">Excepciones Pendientes</div>
            <div className="text-[#f5d77f] font-black text-base">{alertsSummary.pendingExceptionsCount}</div>
          </div>
          <div className="rounded-xl bg-[#0a0a0f]/68 border border-[#d4af37]/25 p-2.5">
            <div className="text-zinc-400 text-[10px] uppercase">Citas por Confirmar</div>
            <div className="text-[#f5d77f] font-black text-base">{alertsSummary.pendingVisitsCount}</div>
          </div>
        </div>
      </div>

      {/* 🚀 Campaña Lanzamiento VECY 2027 — 9:00 a. m. y 6:00 p. m. (Incl. Especial 31 Dic) */}
      {launch2027Query.data && (
        <section className="rounded-2xl border border-emerald-500/35 bg-[#0a0a0f]/74 backdrop-blur-md p-4 space-y-4 shadow-[0_0_25px_rgba(16,185,129,0.08)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#d4af37]" />
                Campaña Lanzamiento VECY 2027 — 9:00 a. m. y 6:00 p. m. (Incl. Especial 31 Dic)
              </h3>
              <p className="text-xs text-zinc-300 mt-0.5">
                Enviados: <strong className="text-white">{launch2027Query.data.sentCount} / {launch2027Query.data.totalEpisodes}</strong> · Multimedia lista: <strong className="text-emerald-300">{launch2027Query.data.readyMediaCount} / {launch2027Query.data.totalEpisodes}</strong> · Canal Oficial + Grupos 1, 2 y 3 (encuesta + @todos).
              </p>
              <p className="text-[11px] text-amber-300 mt-1">
                {launch2027Query.data.enabled && !launch2027Query.data.completed
                  ? "Avisos rutinarios convencionales (Tips 8:45 a. m., Encuestas y Servicios 6:30 p. m.) pausados automáticamente durante esta campaña."
                  : "Los avisos rutinarios convencionales pueden reanudarse cuando la campaña esté pausada o completada."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  launch2027Query.data.completed
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : launch2027Query.data.enabled
                      ? "bg-emerald-500/15 text-emerald-200 border-emerald-500/35"
                      : "bg-zinc-800 text-zinc-400 border-zinc-700"
                }`}
              >
                {launch2027Query.data.completed
                  ? "Completada"
                  : launch2027Query.data.enabled
                    ? "Activa (9am / 6pm)"
                    : "Pausada"}
              </span>
              <button
                type="button"
                disabled={toggleLaunch2027Enabled.isPending}
                onClick={() =>
                  toggleLaunch2027Enabled.mutate({ enabled: !launch2027Query.data!.enabled })
                }
                className="px-3 py-1.5 rounded-xl border border-white/15 bg-zinc-950 text-xs font-bold text-white inline-flex items-center gap-1.5 hover:border-[#d4af37]/60 cursor-pointer disabled:opacity-50"
              >
                {launch2027Query.data.enabled ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-400" /> Pausar Campaña
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-400" /> Activar Campaña
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {launch2027Query.data.episodes.map((ep) => {
              const isSent = Boolean(ep.sentInfo);
              const badgeCls = isSent
                ? "bg-emerald-500/20 text-emerald-300"
                : ep.mediaReady
                  ? "bg-emerald-500/15 text-emerald-200 border border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-200 border border-amber-500/30";
              const badgeText = isSent
                ? "Enviado"
                : ep.mediaReady
                  ? "Lista (automática)"
                  : "Falta subir imagen";

              return (
                <div
                  key={ep.episode}
                  className={`rounded-xl border p-3 flex items-center gap-3 ${
                    ep.isSpecial
                      ? "border-[#d4af37]/60 bg-gradient-to-br from-[#d4af37]/12 to-[#0a0a0f]/72 backdrop-blur-sm"
                      : "border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-sm"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewLaunchEpisodeNumber(ep.episode)}
                    aria-label={`Ver contenido del Episodio ${ep.episode}`}
                    className="group relative rounded-lg shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#d4af37]"
                  >
                    {ep.hasImage ? (
                      <div className="relative">
                        <img
                          src={ep.imageUrl}
                          alt={ep.title}
                          className="w-16 h-16 rounded-lg object-cover border border-zinc-800 group-hover:border-[#d4af37] transition-colors"
                        />
                        {ep.hasVideo && (
                          <span className="absolute -bottom-1 -right-1 px-1 py-0.5 rounded bg-black/90 border border-[#d4af37]/60 text-[8px] font-black text-[#fcf6ba]">
                            IMG+VID
                          </span>
                        )}
                      </div>
                    ) : ep.hasVideo ? (
                      <div className="w-16 h-16 rounded-lg bg-[#d4af37]/15 border border-[#d4af37]/40 flex flex-col items-center justify-center text-[#d4af37]">
                        <Film className="w-5 h-5" />
                        <span className="text-[9px] font-black mt-0.5">VIDEO MP4</span>
                      </div>
                    ) : (
                      <div className="w-16 h-16 rounded-lg bg-amber-500/10 border border-dashed border-amber-500/40 flex flex-col items-center justify-center text-amber-300">
                        <ImagePlus className="w-5 h-5" />
                        <span className="text-[8px] font-black mt-0.5 text-center leading-tight">
                          POR SUBIR
                        </span>
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-mono font-bold text-[#d4af37]">Ep. {ep.episode}</span>
                      <span className="text-zinc-400">· {ep.dayLabel} {ep.timeLabel}</span>
                      {ep.isSpecial && (
                        <span className="px-1.5 py-0.5 rounded bg-[#d4af37]/20 text-[#fcf6ba] text-[9px] font-black">
                          ESPECIAL 31 DIC
                        </span>
                      )}
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}`}>
                        {badgeText}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-white line-clamp-2">{ep.title}</p>
                    <p className="text-[10px] text-zinc-400 line-clamp-1">
                      Gancho: <span className="text-zinc-200 font-semibold">{ep.hookBadge}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <button
                        type="button"
                        onClick={() => setPreviewLaunchEpisodeNumber(ep.episode)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/15 hover:border-[#d4af37]/50 text-zinc-100 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-[#d4af37]" />
                        Ver contenido
                      </button>
                      <button
                        type="button"
                        disabled={!ep.mediaReady || dispatchLaunch2027Episode.isPending}
                        title={
                          ep.mediaReady
                            ? "Enviar este episodio ahora por Canal y Grupos 1, 2 y 3"
                            : "Sube primero la imagen o video de este episodio"
                        }
                        onClick={() => {
                          const msg = isSent
                            ? `¿Reenviar el Episodio ${ep.episode} (${ep.title}) a Canal y Grupos 1, 2 y 3?`
                            : `¿Enviar ahora mismo el Episodio ${ep.episode} (${ep.title}) a Canal y Grupos 1, 2 y 3?`;
                          if (confirm(msg)) {
                            dispatchLaunch2027Episode.mutate({ episode: ep.episode, force: isSent });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#d4af37]/15 hover:bg-[#d4af37]/25 border border-[#d4af37]/40 text-[#fcf6ba] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Send className="w-3 h-3" />
                        {isSent ? "Reenviar" : "Enviar ahora"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <dialog
            ref={launchDialogRef}
            {...({ closedby: "any" } as any)}
            aria-labelledby={launchTitleId}
            onClose={() => {
              if (launchVideoRef.current) launchVideoRef.current.pause();
              setPreviewLaunchEpisodeNumber(null);
            }}
            className="vecy-native-modal vecy-modal-shell w-[min(96vw,960px)] max-h-[90dvh] p-0 overflow-hidden"
          >
            {previewLaunchEpisode && (
              <>
                <div className="border-b border-zinc-800 px-4 py-3 flex items-start justify-between gap-3 bg-zinc-900/70 shrink-0">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-mono font-bold text-[#d4af37]">Ep. {previewLaunchEpisode.episode}</span>
                      <span className="text-zinc-400">· {previewLaunchEpisode.dayLabel} · {previewLaunchEpisode.timeLabel}</span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[#fcf6ba] text-[10px] font-bold">
                        {previewLaunchEpisode.hookBadge}
                      </span>
                    </div>
                    <h2 id={launchTitleId} className="text-base sm:text-lg font-black text-white mt-1">
                      {previewLaunchEpisode.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    autoFocus
                    onClick={closeLaunchPreview}
                    aria-label="Cerrar vista previa de lanzamiento"
                    className="p-2 rounded-xl border border-white/15 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="overflow-y-auto p-4 sm:p-5 space-y-5 max-h-[calc(90vh-76px)]">
                  {/* Multimedia o Brief Pendiente */}
                  {previewLaunchEpisode.mediaReady ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {previewLaunchEpisode.hasImage && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Imagen (1080×1080)</div>
                          <img
                            src={previewLaunchEpisode.imageUrl}
                            alt={previewLaunchEpisode.title}
                            className="w-full rounded-xl border border-zinc-800 object-cover max-h-[420px]"
                          />
                        </div>
                      )}
                      {previewLaunchEpisode.hasVideo && previewLaunchEpisode.videoUrl && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Video MP4</div>
                          <video
                            ref={launchVideoRef}
                            key={previewLaunchEpisode.videoUrl}
                            src={previewLaunchEpisode.videoUrl}
                            controls
                            playsInline
                            className="w-full rounded-xl border border-zinc-800 bg-black max-h-[420px]"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-amber-500/45 bg-amber-950/20 p-4 space-y-1.5">
                      <div className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <ImagePlus className="w-4 h-4" /> Imagen / Video por subir
                      </div>
                      <p className="text-xs text-zinc-200 leading-relaxed">{previewLaunchEpisode.mediaBrief}</p>
                      <p className="text-[11px] font-mono text-zinc-400 break-all">
                        Ruta imagen: {previewLaunchEpisode.imagePath}
                      </p>
                      {previewLaunchEpisode.videoPath && (
                        <p className="text-[11px] font-mono text-zinc-400 break-all">
                          Ruta video (opcional): {previewLaunchEpisode.videoPath}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Textos completos + Copiar */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-[#d4af37]">Canal Oficial (Colegas)</span>
                        <button
                          type="button"
                          onClick={() => void copyLaunchText("Canal Oficial", previewLaunchEpisode.channelFullText)}
                          className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" /> Copiar
                        </button>
                      </div>
                      <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-sans leading-relaxed">
                        {previewLaunchEpisode.channelFullText}
                      </pre>
                    </div>

                    <div className="space-y-4">
                      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black uppercase tracking-wider text-emerald-300">Grupos 1, 2 y 3 (@todos)</span>
                          <button
                            type="button"
                            onClick={() => void copyLaunchText("Grupos 1, 2 y 3", previewLaunchEpisode.groupPreambleText)}
                            className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" /> Copiar
                          </button>
                        </div>
                        <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-sans leading-relaxed">
                          {previewLaunchEpisode.groupPreambleText}
                        </pre>
                      </div>

                      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-black uppercase tracking-wider text-sky-300">Redes / Compradores y Propietarios</span>
                          <button
                            type="button"
                            onClick={() => void copyLaunchText("Copy Redes / Público", previewLaunchEpisode.publicSocialCopy)}
                            className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" /> Copiar
                          </button>
                        </div>
                        <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-sans leading-relaxed">
                          {previewLaunchEpisode.publicSocialCopy}
                        </pre>
                      </div>
                    </div>
                  </div>

                  {/* Gancho / Encuesta Interactiva */}
                  <div className="rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/5 p-3.5 space-y-2">
                    <div className="text-[11px] font-black uppercase tracking-wider text-[#fcf6ba]">
                      Gancho / Encuesta interactiva ({previewLaunchEpisode.pollTargets.join(" · ")})
                    </div>
                    <p className="text-xs font-bold text-white">{previewLaunchEpisode.groupPoll.question}</p>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-zinc-200">
                      {previewLaunchEpisode.groupPoll.options.map((opt) => (
                        <li key={opt} className="rounded-lg bg-zinc-950/70 border border-white/10 px-2.5 py-1.5">
                          {opt}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </>
            )}
          </dialog>
        </section>
      )}

      {/* Serie Evolutiva VECY — 10 Capítulos (Lunes a Viernes · 10:15 a. m. y 7:15 p. m.) */}
      {evolutionSeriesQuery.data && (
        <section className="rounded-2xl border border-[#d4af37]/30 bg-[#0a0a0f]/74 backdrop-blur-md p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#d4af37]" />
                Serie Evolutiva VECY — 10 Capítulos (Lunes a Viernes · 10:15 a. m. y 7:15 p. m.)
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Progreso: <strong className="text-white">{evolutionSeriesQuery.data.sentCount} / {evolutionSeriesQuery.data.totalChapters}</strong> capítulos publicados · Canal Oficial (completo) + Grupos 1, 2 y 3 (resumen + @todos + encuesta).
              </p>
              {evolutionSeriesQuery.data.routineBroadcastsPaused && (
                <p className="text-[11px] text-amber-300 mt-1">
                  Avisos rutinarios (8:45 a. m. y 6:30 p. m.) pausados automáticamente hasta finalizar el Cap. 10 del viernes.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                  evolutionSeriesQuery.data.completed
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : evolutionSeriesQuery.data.enabled
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                      : "bg-zinc-800 text-zinc-400 border-zinc-700"
                }`}
              >
                {evolutionSeriesQuery.data.completed
                  ? "Serie Completada"
                  : evolutionSeriesQuery.data.enabled
                    ? "Activa (Automática)"
                    : "Pausada"}
              </span>
              <button
                type="button"
                disabled={toggleSeriesEnabled.isPending}
                onClick={() =>
                  toggleSeriesEnabled.mutate({ enabled: !evolutionSeriesQuery.data!.enabled })
                }
                className="px-3 py-1.5 rounded-xl border border-white/15 bg-zinc-950 text-xs font-bold text-white inline-flex items-center gap-1.5 hover:border-[#d4af37]/60 cursor-pointer disabled:opacity-50"
              >
                {evolutionSeriesQuery.data.enabled ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-400" /> Pausar Serie
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-400" /> Activar Serie
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {evolutionSeriesQuery.data.chapters.map((ch) => {
              const isSent = Boolean(ch.sentInfo);
              return (
                <div
                  key={ch.chapter}
                  className="rounded-xl border border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-sm p-3 flex items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewChapterNumber(ch.chapter)}
                    aria-label={`Ver contenido del Capítulo ${ch.chapter}`}
                    title="Abrir imagen/video en grande y textos completos"
                    className="group relative rounded-lg shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#d4af37]"
                  >
                    {ch.mediaType === "video" && !ch.introImageUrl ? (
                      <div className="w-16 h-16 rounded-lg bg-[#d4af37]/15 border border-[#d4af37]/40 group-hover:border-[#d4af37] flex flex-col items-center justify-center text-[#d4af37] transition-colors">
                        <Film className="w-5 h-5" />
                        <span className="text-[9px] font-black mt-0.5">VIDEO MP4</span>
                      </div>
                    ) : (
                      <img
                        src={ch.introImageUrl ?? ch.publicUrl}
                        alt={ch.title}
                        className="w-16 h-16 rounded-lg object-cover border border-zinc-800 group-hover:border-[#d4af37] transition-colors"
                      />
                    )}
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-mono font-bold text-[#d4af37]">Cap. {ch.chapter}</span>
                      <span className="text-zinc-400">· {ch.dayLabel} {ch.timeLabel}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isSent
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {isSent ? "Enviado" : "Programado"}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-white line-clamp-2">{ch.title}</p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <button
                        type="button"
                        onClick={() => setPreviewChapterNumber(ch.chapter)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/15 hover:border-[#d4af37]/50 text-zinc-100 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-[#d4af37]" />
                        Ver contenido
                      </button>
                      <button
                        type="button"
                        disabled={dispatchSeriesChapter.isPending}
                        onClick={() => {
                          const msg = isSent
                            ? `¿Reenviar el Capítulo ${ch.chapter} (${ch.title}) a Canal y Grupos 1, 2 y 3?`
                            : `¿Enviar ahora mismo el Capítulo ${ch.chapter} (${ch.title}) a Canal y Grupos 1, 2 y 3?`;
                          if (confirm(msg)) {
                            dispatchSeriesChapter.mutate({ chapter: ch.chapter, force: isSent });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#d4af37]/15 hover:bg-[#d4af37]/25 border border-[#d4af37]/40 text-[#fcf6ba] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3 h-3" />
                        {isSent ? "Reenviar capítulo" : "Enviar ahora"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <dialog
            ref={previewDialogRef}
            {...({ closedby: "any" } as any)}
            aria-labelledby={previewTitleId}
            onClose={() => {
              if (previewVideoRef.current) previewVideoRef.current.pause();
              setPreviewChapterNumber(null);
            }}
            className="vecy-native-modal vecy-modal-shell w-[min(96vw,960px)] max-h-[90dvh] p-0 overflow-hidden"
          >
            {previewChapter && (
              <>
                <div className="border-b border-zinc-800 px-4 py-3 flex items-start justify-between gap-3 bg-zinc-900/70 shrink-0">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-mono font-bold text-[#d4af37]">Cap. {previewChapter.chapter}</span>
                      <span className="text-zinc-400">· {previewChapter.dayLabel} · {previewChapter.timeLabel}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          previewChapter.sentInfo
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {previewChapter.sentInfo ? "Enviado" : "Programado"}
                      </span>
                    </div>
                    <h1 id={previewTitleId} className="text-base sm:text-lg font-black text-white mt-1">
                      {previewChapter.title}
                    </h1>
                  </div>
                  <button
                    type="button"
                    autoFocus
                    onClick={closeChapterPreview}
                    aria-label="Cerrar vista previa"
                    className="p-2 rounded-xl border border-white/15 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="overflow-y-auto p-4 space-y-4 [overflow-wrap:anywhere]">
                  <div
                    role={previewChapter.introImageUrl ? "group" : undefined}
                    aria-label={previewChapter.introImageUrl ? "Imagen con descripción por destino" : undefined}
                    className="space-y-4"
                  >
                    {previewChapter.introImageUrl ? (
                      <a
                        href={previewChapter.introImageUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Abrir imagen del capítulo en tamaño completo"
                        className="block rounded-xl focus-visible:outline-2 focus-visible:outline-[#d4af37]"
                      >
                        <img
                          src={previewChapter.introImageUrl}
                          alt={previewChapter.title}
                          className="w-full max-h-[52vh] rounded-xl border border-[#d4af37]/30 bg-black object-contain"
                        />
                      </a>
                    ) : previewMedia}

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 space-y-2">
                        <div className="font-bold text-[#d4af37]">Canal Oficial VECY — Texto completo</div>
                        <pre className="whitespace-pre-wrap font-sans text-zinc-200 leading-relaxed">
                          {previewChapter.channelFullText}
                        </pre>
                      </div>

                      <div className="space-y-3">
                        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 space-y-2">
                          <div className="font-bold text-[#d4af37]">
                            {previewChapter.perGroupOverride
                              ? "Grupos Oficiales 1, 2 y 3 (Mensajes por grupo + @todos)"
                              : "Grupos Oficiales 1, 2 y 3 — Preámbulo + @todos"}
                          </div>
                          {previewChapter.perGroupOverride ? (
                            <div className="space-y-3">
                              {(["grupo1", "grupo2", "grupo3"] as const).map((grpKey, idx) => {
                                const overrideText = previewChapter.perGroupOverride?.[grpKey];
                                if (!overrideText) return null;
                                return (
                                  <div key={grpKey} className="rounded-lg bg-zinc-950/80 border border-zinc-800 p-2.5 space-y-1">
                                    <div className="text-[11px] font-bold text-amber-300">Grupo {idx + 1}</div>
                                    <pre className="whitespace-pre-wrap font-sans text-zinc-200 leading-relaxed">
                                      {overrideText}
                                    </pre>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <pre className="whitespace-pre-wrap font-sans text-zinc-200 leading-relaxed">
                              {previewChapter.groupPreambleText}
                            </pre>
                          )}
                        </div>

                        {!previewChapter.introImageUrl && previewPoll}
                      </div>
                    </div>
                  </div>
                  {previewChapter.introImageUrl && (
                    <>
                      {previewMedia}
                      {previewPoll}
                    </>
                  )}
                </div>

                <div className="border-t border-zinc-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-zinc-900/70 shrink-0">
                  <button
                    type="button"
                    onClick={closeChapterPreview}
                    className="px-3.5 py-2 rounded-xl border border-white/15 bg-zinc-950 text-xs font-bold text-zinc-200 hover:text-white cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    disabled={dispatchSeriesChapter.isPending}
                    onClick={() => {
                      const isSent = Boolean(previewChapter.sentInfo);
                      const msg = isSent
                        ? `¿Reenviar el Capítulo ${previewChapter.chapter} (${previewChapter.title}) a Canal y Grupos 1, 2 y 3?`
                        : `¿Enviar ahora mismo el Capítulo ${previewChapter.chapter} (${previewChapter.title}) a Canal y Grupos 1, 2 y 3?`;
                      if (confirm(msg)) {
                        dispatchSeriesChapter.mutate({ chapter: previewChapter.chapter, force: isSent });
                      }
                    }}
                    className="btn-gold px-4 py-2 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {dispatchSeriesChapter.isPending
                      ? "Enviando..."
                      : previewChapter.sentInfo
                        ? "Reenviar capítulo"
                        : "Enviar ahora"}
                  </button>
                </div>
              </>
            )}
          </dialog>
        </section>
      )}

      {/* Comunicado + Encuesta Grupo 1 y Difusión en Grupo 2, 3 y Canal */}
      <section className="rounded-2xl border border-[#d4af37]/30 bg-[#0a0a0f]/74 backdrop-blur-md p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Send className="w-4 h-4 text-[#d4af37]" />
              Comunicado y Encuesta Oficial Grupo 1 + Difusión (Grupo 2, 3 y Canal)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {campaignData?.sent
                ? `Enviado el ${new Date(campaignData.sentAt || "").toLocaleString("es-CO")}`
                : "Listo para enviar a los grupos oficiales y Canal de WhatsApp con 1 clic."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCampaignPreview((p) => !p)}
              className="px-3 py-2 rounded-xl border border-white/15 bg-zinc-950 text-xs font-semibold text-zinc-200 hover:text-white cursor-pointer"
            >
              {showCampaignPreview ? "Ocultar vista previa" : "Ver textos y encuesta"}
            </button>
            <button
              type="button"
              disabled={dispatchCampaign.isPending}
              onClick={() => {
                const msg = campaignData?.sent
                  ? "¿Volver a enviar este comunicado + encuesta a Grupo 1, 2, 3 y Canal?"
                  : "¿Enviar ahora el comunicado + encuesta al Grupo 1 y la propaganda al Grupo 2, 3 y Canal?";
                if (confirm(msg)) {
                  dispatchCampaign.mutate({ force: Boolean(campaignData?.sent) });
                }
              }}
              className="btn-gold px-4 py-2 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {dispatchCampaign.isPending
                ? "Enviando a WhatsApp..."
                : campaignData?.sent
                  ? "Reenviar Campaña"
                  : "Enviar Comunicado y Encuesta Ahora"}
            </button>
          </div>
        </div>
        {showCampaignPreview && campaignData?.preview && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
            <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-2">
              <div className="font-bold text-[#d4af37]">Grupo 1 — Comunicado + Encuesta (4 opciones)</div>
              <pre className="whitespace-pre-wrap font-sans text-zinc-300 leading-relaxed">{campaignData.preview.grupo1Text}</pre>
              <div className="border-t border-zinc-800 pt-2 text-zinc-200">
                <p className="font-bold">{campaignData.preview.grupo1Poll.question}</p>
                <ul className="mt-1 space-y-0.5 text-zinc-400">
                  {campaignData.preview.grupo1Poll.options.map((opt) => (
                    <li key={opt}>• {opt}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-1">
                <div className="font-bold text-[#d4af37]">Grupo 2 — Propaganda</div>
                <pre className="whitespace-pre-wrap font-sans text-zinc-300 leading-relaxed">{campaignData.preview.grupo2Text}</pre>
              </div>
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-1">
                <div className="font-bold text-[#d4af37]">Grupo 3 y Canal Oficial — Propaganda</div>
                <pre className="whitespace-pre-wrap font-sans text-zinc-300 leading-relaxed">{campaignData.preview.grupo3Text}</pre>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">
          1. Fichas candidatas / aprobadas ({data.offers.length})
        </h3>
        <form
          className="rounded-xl border border-[#d4af37]/22 bg-[#0a0a0f]/68 backdrop-blur-md p-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!authorized || !sourceUrl.trim() || prepareDraft.isPending) return;
            prepareDraft.mutate({
              sourceType: "compatible_url",
              intakeChannel: "mesa_coincidencias",
              inventoryOrigin: "aliado",
              sourceUrl: sourceUrl.trim(),
              photosAuthorized: true,
              diffusionAuthorized: true,
            });
          }}
        >
          <label className="block text-xs font-bold text-zinc-200">
            Enlace de la ficha
            <input
              type="url"
              required
              maxLength={600}
              value={sourceUrl}
              onChange={(event) => setSourceUrl(event.target.value)}
              className="mt-1.5 block min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white"
            />
          </label>
          <label className="flex items-start gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              required
              checked={authorized}
              onChange={(event) => setAuthorized(event.target.checked)}
              className="accent-primary"
            />
            Tengo autorización para republicar la ficha y sus fotos.
          </label>
          <button
            type="submit"
            disabled={!authorized || !sourceUrl.trim() || prepareDraft.isPending}
            className="btn-gold min-h-11 px-4 text-xs font-bold disabled:opacity-40"
          >
            {prepareDraft.isPending ? "Importando…" : "Importar ficha"}
          </button>
        </form>
        {data.offers.map((o) => {
          const badge = statusBadgeInfo(o.status);
          const canConfirmTextOnly = o.status === "missing_photos" && o.mediaIds.length === 0;
          const textOnlyConfirmed = canConfirmTextOnly && textOnlyPropertyId === o.propertyId;
          return (
          <div
            key={o.propertyId}
            className="rounded-xl border border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-amber-300">
                <span>{o.publicRef}</span>
                <span
                  data-testid={
                    o.status === "missing_photos"
                      ? `offer-status-missing-photos-${o.propertyId}`
                      : `offer-status-${o.propertyId}`
                  }
                  className={`px-2 py-0.5 rounded-full border font-sans font-bold text-[11px] ${badge.cls}`}
                >
                  {badge.label}
                </span>
              </div>
              <div className="font-bold text-white text-sm">{o.title}</div>
              {o.featureGroups && (
                <div className="text-xs text-zinc-300 space-y-1">
                  {o.featureGroups.internal.length > 0 && (
                    <p><strong>Internas</strong> · {o.featureGroups.internal.join(" · ")}</p>
                  )}
                  {o.featureGroups.external.length > 0 && (
                    <p><strong>Externas</strong> · {o.featureGroups.external.join(" · ")}</p>
                  )}
                </div>
              )}
              {(o.privateExpediente?.origenNombre || o.privateExpediente?.sourceUrl) && (
                <div className="text-[11px] text-zinc-400 break-all">
                  Expediente privado (origen):{" "}
                  {[o.privateExpediente?.origenNombre, o.privateExpediente?.sourceUrl]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
              {o.privateExpediente?.sourceUrl && /^https:\/\//i.test(o.privateExpediente.sourceUrl) && (
                <a href={o.privateExpediente.sourceUrl} target="_blank" rel="noreferrer" className="inline-block text-xs text-primary underline">
                  Revisar ficha de origen
                </a>
              )}
              {o.findings.length > 0 && (
                <div className="text-xs text-red-300">Hallazgos: {o.findings.join(" | ")}</div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {canConfirmTextOnly && (
                <label className="flex w-full items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={textOnlyConfirmed}
                    onChange={(event) => setTextOnlyPropertyId(event.target.checked ? o.propertyId : null)}
                    className="accent-primary"
                  />
                  Publicar sin fotos
                </label>
              )}
              <button
                type="button"
                disabled={approveOffer.isPending || (o.mediaIds.length === 0 && !textOnlyConfirmed)}
                onClick={() => approveOffer.mutate({
                  propertyId: o.propertyId,
                  bolsaEnabled: true,
                  allowTextOnlyWithoutPhotos: textOnlyConfirmed || undefined,
                })}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
              </button>
              <button
                type="button"
                onClick={() =>
                  revokeOffer.mutate({ propertyId: o.propertyId, reason: "Retiro administrativo" })
                }
                className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" /> Retirar
              </button>
              <button
                type="button"
                onClick={() =>
                  simulateSettlement.mutate({
                    propertyId: o.propertyId,
                    totalCommissionCollectedCop: Number(simCommission || 15000000),
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" /> Simular 40/10/10/40
              </button>
            </div>
          </div>
          );
        })}
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span>Comisión simulada de negocio (COP):</span>
          <input
            value={simCommission}
            onChange={(e) => setSimCommission(e.target.value)}
            className="rounded bg-zinc-900 border border-zinc-700 px-2 py-1 text-white w-36"
          />
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">
          2. Demandas candidatas / aprobadas ({(data.demands || []).length})
        </h3>
        {(data.demands || []).length === 0 ? (
          <p className="text-xs text-zinc-500">Sin demandas pendientes ni registradas aún en la vitrina limpia.</p>
        ) : (
          (data.demands || []).map((d: any) => {
            const badge = statusBadgeInfo(d.status);
            return (
              <div
                key={d.requirementId}
                className="rounded-xl border border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-amber-300">
                    <span>{d.publicRef}</span>
                    <span className={`px-2 py-0.5 rounded-full border font-sans font-bold text-[11px] ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="font-bold text-white text-sm">{d.summary}</div>
                  <div className="text-xs text-zinc-400">
                    {d.city} · {d.generalZone} · Presupuesto: {d.budgetMax ? `$${Number(d.budgetMax).toLocaleString("es-CO")}` : "A convenir"}
                  </div>
                  {Array.isArray(d.findings) && d.findings.length > 0 && (
                    <div className="text-xs text-red-300">Hallazgos: {d.findings.join(" | ")}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={approveDemand.isPending}
                    onClick={() =>
                      approveDemand.mutate({
                        requirementId: d.requirementId,
                        autoCleanContactsAndBrands: true,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      revokeDemand.mutate({ requirementId: d.requirementId, reason: "Retiro administrativo" })
                    }
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" /> Retirar
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">
          3. Solicitudes de visita de difusores ({data.desk.visitRequests.length})
        </h3>
        {data.desk.visitRequests.map((vr) => (
          <div
            key={vr.visitRequestId}
            className="rounded-xl border border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-md p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1 text-xs">
              <div className="text-amber-300 font-mono">
                {vr.visitRequestId} · Agenda #{vr.agendaSolicitudId ?? "—"} · {vr.status}
              </div>
              <div className="text-white font-bold">
                Solicitante: {vr.requesterName} ({vr.requesterRole || "Difusor de la Bolsa"}) → Cliente:{" "}
                {vr.clientName} ({vr.clientPhone || "Vía llamada VECY"})
              </div>
              <div className="text-zinc-300">
                Inmueble #{vr.propertyId} · {vr.publicRef} · {vr.propertyTitle} ({vr.transactionType})
              </div>
              <div className="text-zinc-400">
                Origen: {vr.inventoryOrigin === "propio_vecy" ? "Propio VECY" : "Aliado"} · Modalidad:{" "}
                {vr.operationModality === "colaborativa" ? "Colaborativa (40/10/10/40)" : "Directa"} · Horarios:{" "}
                {vr.preferredSchedules}
              </div>
              <div className="text-zinc-400">
                Docs Solicitante:{" "}
                <strong className={vr.requesterDocVerificationStatus === "verified" ? "text-emerald-400" : "text-amber-300"}>
                  {vr.requesterDocVerificationStatus}
                </strong>{" "}
                · Docs Cliente:{" "}
                <strong className={vr.clientDocVerificationStatus === "verified" ? "text-emerald-400" : "text-amber-300"}>
                  {vr.clientDocVerificationStatus}
                </strong>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(vr.requesterDocVerificationStatus !== "verified" || vr.clientDocVerificationStatus !== "verified") && (
                <button
                  type="button"
                  disabled={confirmDocumentReview.isPending}
                  onClick={() => {
                    if (window.confirm("¿Cotejaste los documentos del solicitante y del cliente?")) {
                      confirmDocumentReview.mutate({ visitRequestId: vr.visitRequestId, confirmReview: true });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-200 text-xs font-bold disabled:opacity-40"
                >
                  Registrar cotejo
                </button>
              )}
              <button
                type="button"
                disabled={
                  vr.requesterDocVerificationStatus !== "verified" ||
                  vr.clientDocVerificationStatus !== "verified"
                }
                onClick={() =>
                  confirmVisit.mutate({
                    visitRequestId: vr.visitRequestId,
                    confirmedSchedule: vr.preferredSchedules,
                    adminPublicNote: "Cita confirmada por Mesa VECY",
                  })
                }
                className="btn-gold px-3 py-1.5 text-xs gap-1 min-h-[36px] disabled:opacity-40"
              >
                <CalendarCheck className="w-3.5 h-3.5" /> Confirmar cita
              </button>
              <button
                type="button"
                onClick={() =>
                  markVisitDone.mutate({
                    visitRequestId: vr.visitRequestId,
                    completionNotes: "Visita realizada y verificada",
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold cursor-pointer"
              >
                Marcar realizada
              </button>
            </div>
          </div>
        ))}
      </section>

      {data.desk.simulations.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider">
            3. Simulaciones 40 / 10 / 10 / 40 ({data.desk.simulations.length})
          </h3>
          {data.desk.simulations.map((sim) => (
            <div
              key={sim.simulationId}
              className="rounded-xl border border-[#d4af37]/20 bg-[#0a0a0f]/68 backdrop-blur-md p-4 space-y-1 text-xs"
            >
              <div className="font-mono text-amber-300">
                {sim.simulationId} · Propiedad #{sim.propertyId} ·{" "}
                {sim.inventoryOrigin === "propio_vecy" ? "Inventario propio VECY" : "Inmueble aliado"}
              </div>
              {sim.split40101040 && (
                <div className="text-zinc-300">
                  40% {sim.split40101040.captacionBeneficiary} (${sim.split40101040.captacionCop.toLocaleString("es-CO")}) ·
                  10% VECY (${sim.split40101040.vecyPlatformCop.toLocaleString("es-CO")}) ·
                  10% Bolsa (${sim.split40101040.bolsaDifusoresCop.toLocaleString("es-CO")}) ·
                  40% Colocación (${sim.split40101040.colocacionCop.toLocaleString("es-CO")})
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
