import React, { useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ShieldCheck, CheckCircle2, Ban, CalendarCheck, Coins } from "lucide-react";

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
  const [simCommission, setSimCommission] = useState<string>("15000000");
  const [sourceUrl, setSourceUrl] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [textOnlyPropertyId, setTextOnlyPropertyId] = useState<number | null>(null);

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

  const data = deskQuery.data;
  if (!data) {
    return (
      <div className="p-6 text-sm text-zinc-400">
        Cargando mesa privada del Piloto Bolsa Colaborativa...
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="rounded-2xl border border-amber-500/30 bg-zinc-900 p-4 space-y-1">
        <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
          <ShieldCheck className="w-4 h-4" />
          <span>Mesa Privada — Piloto Bolsa Colaborativa (Solo Jani y Eduardo)</span>
        </div>
        <p className="text-xs text-zinc-400">
          Revisión de fichas limpias, citas de difusores, atribución única y simulación del 10 % sin cobros reales.
        </p>
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">
          1. Fichas candidatas / aprobadas ({data.offers.length})
        </h3>
        <form
          className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3"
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
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
          2. Solicitudes de visita de difusores ({data.desk.visitRequests.length})
        </h3>
        {data.desk.visitRequests.map((vr) => (
          <div
            key={vr.visitRequestId}
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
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
              className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-1 text-xs"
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
