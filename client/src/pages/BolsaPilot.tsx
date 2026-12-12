import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Share2, CalendarCheck, Building2, Target, Copy, ExternalLink, ShieldCheck } from "lucide-react";
import BolsaOfferMedia from "@/components/bolsa/BolsaOfferMedia";
import { VecyStatusBadge } from "@/components/ui/VecyDesignPrimitives";
import {
  buildBolsaAgendaPath,
  savePendingBolsaAgendaContext,
} from "../../../shared/bolsaAgendaReturn";

type PilotTab = "fichas" | "participaciones" | "demandas";

function formatMoney(val: string | null | undefined): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return "Consultar con VECY";
  return `$${Math.round(num).toLocaleString("es-CO")} COP`;
}

export default function BolsaPilot() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [activeTab, setActiveTab] = useState<PilotTab>(() => {
    if (typeof window !== "undefined") {
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (tabParam === "participaciones" || tabParam === "demandas" || tabParam === "fichas") {
        return tabParam;
      }
    }
    return "fichas";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam === "participaciones" || tabParam === "demandas" || tabParam === "fichas") {
      setActiveTab(tabParam);
    }
  }, []);

  const [proposalDemandId, setProposalDemandId] = useState<number | null>(null);
  const [offeredPropertySummary, setOfferedPropertySummary] = useState("");
  const [proposalNotes, setProposalNotes] = useState("");

  const [clientDemandSummary, setClientDemandSummary] = useState("");
  const [clientDemandZone, setClientDemandZone] = useState("");
  const [clientDemandBudget, setClientDemandBudget] = useState("");

  const utils = trpc.useUtils();
  const offersQuery = trpc.bolsaPilot.listCleanOffers.useQuery();
  const demandsQuery = trpc.bolsaPilot.listCleanDemands.useQuery();
  const participationsQuery = trpc.bolsaPilot.getMyParticipations.useQuery(undefined, {
    enabled: Boolean(user),
  });

  const enrollMutation = trpc.bolsaPilot.enrollAsDiffuser.useMutation({
    onSuccess: () => {
      toast.success("Inscripción guardada", {
        description: "Ya tienes tu enlace propio de VECY para compartir esta ficha limpia.",
      });
      void utils.bolsaPilot.getMyParticipations.invalidate();
      setActiveTab("participaciones");
    },
    onError: (err) => toast.error(err.message),
  });

  const handleOpenAgendaFromBolsa = (propertyId: number, enrollmentId?: string | null) => {
    savePendingBolsaAgendaContext({ propertyId, enrollmentId });
    navigate(buildBolsaAgendaPath({ propertyId, enrollmentId }));
  };

  const proposeMutation = trpc.bolsaPilot.submitDemandOfferProposal.useMutation({
    onSuccess: () => {
      toast.success("Propuesta privada radicada en VECY");
      setProposalDemandId(null);
      setOfferedPropertySummary("");
      setProposalNotes("");
    },
    onError: (err) => toast.error(err.message),
  });

  const clientDemandMutation = trpc.bolsaPilot.submitClientDemandIntermediation.useMutation({
    onSuccess: (res) => {
      toast.success("Solicitud privada de intermediación radicada", {
        description: `Radicado ${res.submissionId} en Mesa de Coincidencias.`,
      });
      setClientDemandSummary("");
      setClientDemandZone("");
      setClientDemandBudget("");
    },
    onError: (err) => toast.error(err.message),
  });

  const offers = offersQuery.data || [];
  const demands = demandsQuery.data || [];
  const participations = participationsQuery.data || [];

  const handleCopyShareLink = async (sharePath: string) => {
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${sharePath}` : sharePath;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      toast.success("Enlace copiado", { description: fullUrl });
    } catch {
      toast.info("Comparte este enlace", { description: fullUrl });
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 overflow-x-hidden">
      <Navbar />

      <main className="w-full max-w-4xl mx-auto px-3 sm:px-6 pt-24 pb-16 space-y-6">
        <header className="rounded-2xl border border-amber-500/30 bg-zinc-900/90 p-4 sm:p-6 space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-wider font-bold text-amber-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Bolsa Colaborativa VECY</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-white leading-tight">
            Fichas y seguimiento
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            Comparte fichas aprobadas de VECY y sigue tus visitas desde un solo lugar.
          </p>
        </header>

        <nav className="grid grid-cols-3 gap-2" aria-label="Secciones de la Bolsa VECY">
          <button
            type="button"
            data-testid="tab-bolsa-fichas"
            onClick={() => setActiveTab("fichas")}
            className={`min-h-[44px] rounded-xl px-2 py-2 text-xs sm:text-sm font-bold border transition ${
              activeTab === "fichas"
                ? "bg-amber-500 text-zinc-950 border-amber-400"
                : "bg-zinc-900 text-zinc-300 border-zinc-800"
            }`}
          >
            Fichas ({offers.length})
          </button>
          <button
            type="button"
            data-testid="tab-bolsa-participaciones"
            onClick={() => setActiveTab("participaciones")}
            className={`min-h-[44px] rounded-xl px-2 py-2 text-xs sm:text-sm font-bold border transition ${
              activeTab === "participaciones"
                ? "bg-amber-500 text-zinc-950 border-amber-400"
                : "bg-zinc-900 text-zinc-300 border-zinc-800"
            }`}
          >
            Mis participaciones ({participations.length})
          </button>
          <button
            type="button"
            data-testid="tab-bolsa-demandas"
            onClick={() => setActiveTab("demandas")}
            className={`min-h-[44px] rounded-xl px-2 py-2 text-xs sm:text-sm font-bold border transition ${
              activeTab === "demandas"
                ? "bg-amber-500 text-zinc-950 border-amber-400"
                : "bg-zinc-900 text-zinc-300 border-zinc-800"
            }`}
          >
            Demandas ({demands.length})
          </button>
        </nav>

        {activeTab === "fichas" && (
          <section className="space-y-4">
            {offers.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-center text-sm text-zinc-400">
                No hay fichas limpias aprobadas para difusión en este momento.
              </div>
            ) : (
              offers.map((offer) => (
                <article
                  key={offer.publicRef}
                  data-testid={`bolsa-offer-${offer.propertyId}`}
                  className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 space-y-3"
                >
                  <BolsaOfferMedia
                    title={offer.title}
                    photos={offer.approvedPhotos}
                    thumbnails={offer.approvedThumbnails}
                    variant="cover"
                    testIdPrefix={`bolsa-card-${offer.propertyId}`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono px-2 py-1 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30">
                      {offer.publicRef}
                    </span>
                    <span className="text-xs text-zinc-400">
                      {offer.city} · {offer.generalZone}
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-white break-words">
                    {offer.title}
                  </h2>
                  <p className="text-sm font-extrabold text-amber-400">
                    {formatMoney(offer.transactionType.includes("arriendo") && offer.rentPrice ? offer.rentPrice : offer.price)}
                  </p>
                  <p className="text-xs sm:text-sm text-zinc-300 break-words">
                    {offer.description}
                  </p>
                  <div className="flex flex-wrap gap-2 text-xs text-zinc-400">
                    {offer.areaTotal && <span>{offer.areaTotal} m²</span>}
                    {offer.bedrooms != null && <span>{offer.bedrooms} alcobas</span>}
                    {offer.bathrooms != null && <span>{offer.bathrooms} baños</span>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid={`enroll-offer-${offer.propertyId}`}
                      onClick={() => enrollMutation.mutate({ propertyId: offer.propertyId })}
                      disabled={!user || enrollMutation.isPending}
                      className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-sm px-4 py-2.5 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span>{user ? "Participar" : "Iniciar sesión"}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`open-agenda-offer-${offer.propertyId}`}
                      onClick={() => handleOpenAgendaFromBolsa(offer.propertyId)}
                      className="w-full min-h-[44px] rounded-xl border border-amber-500/40 bg-zinc-950 hover:bg-zinc-900 text-amber-300 font-bold text-sm px-4 py-2.5 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CalendarCheck className="w-4 h-4 shrink-0" />
                      <span>Agendar visita</span>
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        )}

        {activeTab === "participaciones" && (
          <section className="space-y-4">
            {!user ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-center text-sm text-zinc-300">
                Inicia sesión para consultar «Mis participaciones», enlaces y solicitudes de visita.
              </div>
            ) : participations.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-center text-sm text-zinc-400">
                Aún no estás inscrito en ninguna ficha. Elige una en la pestaña «Fichas».
              </div>
            ) : (
              participations.map((part) => (
                <article
                  key={part.enrollmentId}
                  data-testid={`participation-${part.propertyId}`}
                  className="rounded-2xl border border-zinc-800 bg-zinc-900/85 p-4 space-y-3"
                >
                  <BolsaOfferMedia
                    title={part.propertyTitle}
                    photos={part.approvedPhotos || []}
                    variant="cover"
                    testIdPrefix={`part-card-${part.propertyId}`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono text-amber-300">{part.publicRef}</span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        part.status === "active"
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-red-500/15 text-red-300 border border-red-500/30"
                      }`}
                    >
                      {part.status === "active" ? "Activo" : "Retirado"}
                    </span>
                  </div>

                  <h2 className="text-base font-bold text-white break-words">{part.propertyTitle}</h2>

                  <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-zinc-300 break-all">
                    {part.sharePath}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg bg-zinc-950 p-2 border border-zinc-800">
                      <div className="text-sm font-black text-white">{part.metrics.difusionComprobada}</div>
                      <div className="text-[11px] text-zinc-400">Difusión</div>
                    </div>
                    <div className="rounded-lg bg-zinc-950 p-2 border border-zinc-800">
                      <div className="text-sm font-black text-white">{part.metrics.clientesPresentados}</div>
                      <div className="text-[11px] text-zinc-400">Clientes</div>
                    </div>
                    <div className="rounded-lg bg-zinc-950 p-2 border border-zinc-800">
                      <div className="text-sm font-black text-white">{part.metrics.visitasRealizadas}</div>
                      <div className="text-[11px] text-zinc-400">Visitas</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid={`share-link-btn-${part.propertyId}`}
                      onClick={() => handleCopyShareLink(part.sharePath)}
                      disabled={part.status !== "active"}
                      className="w-full min-h-[44px] rounded-xl border border-amber-500/40 bg-zinc-950 text-amber-300 font-bold text-xs px-3 py-2 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Copy className="w-4 h-4 shrink-0" />
                      <span>Copiar enlace</span>
                    </button>

                    <a
                      href={part.sharePath}
                      data-testid={`open-share-link-${part.propertyId}`}
                      className="w-full min-h-[44px] rounded-xl border border-zinc-700 bg-zinc-950 text-zinc-200 font-bold text-xs px-3 py-2 flex items-center justify-center gap-2"
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      <span>Ver ficha</span>
                    </a>
                  </div>

                  <button
                    type="button"
                    data-testid={`request-visit-btn-${part.propertyId}`}
                    onClick={() => handleOpenAgendaFromBolsa(part.propertyId, part.enrollmentId)}
                    disabled={part.status !== "active"}
                    className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-sm px-4 py-2 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <CalendarCheck className="w-4 h-4 shrink-0" />
                    <span>Agendar visita</span>
                  </button>

                  {part.visitRequests.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-zinc-800">
                      <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                        Tus solicitudes en VECY Agenda
                      </p>
                      {part.visitRequests.map((vr) => (
                        <div
                          key={vr.visitRequestId}
                          data-testid={`visit-status-${vr.visitRequestId}`}
                          className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong className="text-white">{vr.clientName}</strong>
                            <VecyStatusBadge
                              status={
                                vr.status === "confirmada_por_vecy" || vr.status === "visita_realizada"
                                  ? "confirmed"
                                  : vr.status === "cancelada"
                                    ? "cancelled"
                                    : "pending"
                              }
                              label={
                                vr.status === "recibida_por_vecy"
                                  ? "Recibida por VECY"
                                  : vr.status === "confirmada_por_vecy"
                                    ? "Confirmada por VECY"
                                    : vr.status === "visita_realizada"
                                      ? "Visita realizada"
                                      : vr.status === "cancelada"
                                        ? "Cancelada"
                                        : vr.status
                              }
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-400">
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-amber-300">
                              {vr.requesterRole || "Difusor de la Bolsa"}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                              {vr.operationModality === "colaborativa" ? "Colaborativa" : "Directa"}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                              {vr.inventoryOrigin === "propio_vecy" ? "Inventario propio VECY" : "Inmueble de aliado"}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                              {vr.requesterDocVerificationStatus === "verified" && vr.clientDocVerificationStatus === "verified"
                                ? "Documentos verificados"
                                : "Verificación documental pendiente"}
                            </span>
                          </div>
                          <p className="text-zinc-400">
                            Inmueble: {vr.publicRef} · {vr.propertyTitle} ({vr.transactionType})
                          </p>
                          <p className="text-zinc-400">Necesidad: {vr.clientNeeds}</p>
                          <p className="text-zinc-400">Horario: {vr.confirmedSchedule || vr.preferredSchedules}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
        )}

        {activeTab === "demandas" && (
          <section className="space-y-4">
            {demands.map((dem) => (
              <article
                key={dem.publicRef}
                data-testid={`bolsa-demand-${dem.requirementId}`}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-amber-300">{dem.publicRef}</span>
                  <span className="text-xs text-zinc-400">
                    {dem.city} · {dem.generalZone}
                  </span>
                </div>
                <p className="text-sm font-bold text-white break-words">{dem.summary}</p>
                <p className="text-xs text-amber-400">
                  Presupuesto máx.: {formatMoney(dem.budgetMax)} · Único canal: {dem.contactChannel}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setProposalDemandId(proposalDemandId === dem.requirementId ? null : dem.requirementId)
                  }
                  disabled={!user}
                  className="w-full min-h-[44px] rounded-xl bg-amber-500 text-zinc-950 font-black text-xs sm:text-sm px-4 py-2 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>Proponer inmueble</span>
                </button>
                {proposalDemandId === dem.requirementId && (
                  <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-2">
                    <input
                      value={offeredPropertySummary}
                      onChange={(e) => setOfferedPropertySummary(e.target.value)}
                      placeholder="Resumen del inmueble (ej. Apto 3 hab Cedritos)"
                      className="w-full min-h-[44px] rounded-lg bg-zinc-900 border border-zinc-700 px-3 text-sm text-white"
                    />
                    <input
                      value={proposalNotes}
                      onChange={(e) => setProposalNotes(e.target.value)}
                      placeholder="Notas para VECY"
                      className="w-full min-h-[44px] rounded-lg bg-zinc-900 border border-zinc-700 px-3 text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        proposeMutation.mutate({
                          requirementId: dem.requirementId,
                          offeredPropertySummary,
                          notes: proposalNotes,
                        })
                      }
                      className="w-full min-h-[44px] rounded-lg bg-emerald-500 text-zinc-950 font-bold text-sm px-3 py-2 cursor-pointer"
                    >
                      Enviar propuesta
                    </button>
                  </div>
                )}
              </article>
            ))}

            {user && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Target className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Requerimiento de cliente</span>
                </div>
                <input
                  value={clientDemandSummary}
                  onChange={(e) => setClientDemandSummary(e.target.value)}
                  placeholder="Qué busca tu cliente"
                  className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={clientDemandZone}
                    onChange={(e) => setClientDemandZone(e.target.value)}
                    placeholder="Ciudad o zona"
                    className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
                  />
                  <input
                    value={clientDemandBudget}
                    onChange={(e) => setClientDemandBudget(e.target.value)}
                    placeholder="Presupuesto máx. COP"
                    type="number"
                    className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    clientDemandMutation.mutate({
                      clientSummary: clientDemandSummary,
                      transactionType: "venta",
                      propertyType: "apartment",
                      city: "Bogotá",
                      generalZone: clientDemandZone || "Zona general",
                      budgetMaxCop: Number(clientDemandBudget || 0),
                      notes: "Enviado desde Bolsa VECY",
                    })
                  }
                  className="w-full min-h-[44px] rounded-xl border border-amber-500/40 bg-zinc-950 text-amber-300 font-bold text-sm px-4 py-2 cursor-pointer"
                >
                  Enviar a Mesa VECY
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
