import React, { useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ShieldCheck, CheckCircle2, Ban, CalendarCheck, Coins } from "lucide-react";

export default function AdminBolsaPilot() {
  const utils = trpc.useUtils();
  const deskQuery = trpc.bolsaPilot.adminListDesk.useQuery();
  const [simCommission, setSimCommission] = useState<string>("15000000");

  const approveOffer = trpc.bolsaPilot.approveCleanOffer.useMutation({
    onSuccess: () => {
      toast.success("Ficha limpia aprobada");
      void utils.bolsaPilot.adminListDesk.invalidate();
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
        {data.offers.map((o) => (
          <div
            key={o.propertyId}
            className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1">
              <div className="text-xs font-mono text-amber-300">
                {o.publicRef} · Estado: {o.status}
              </div>
              <div className="font-bold text-white text-sm">{o.title}</div>
              {o.findings.length > 0 && (
                <div className="text-xs text-red-300">Hallazgos: {o.findings.join(" | ")}</div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => approveOffer.mutate({ propertyId: o.propertyId, bolsaEnabled: true })}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
              </button>
              <button
                type="button"
                onClick={() =>
                  revokeOffer.mutate({ propertyId: o.propertyId, reason: "Retiro administrativo" })
                }
                className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-bold inline-flex items-center gap-1"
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
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold inline-flex items-center gap-1"
              >
                <Coins className="w-3.5 h-3.5" /> Simular 10%
              </button>
            </div>
          </div>
        ))}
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
                {vr.visitRequestId} · {vr.status}
              </div>
              <div className="text-white font-bold">
                Cliente: {vr.clientName} ({vr.clientPhone || "Vía llamada VECY"})
              </div>
              <div className="text-zinc-400">
                Inmueble: {vr.publicRef} · Horarios: {vr.preferredSchedules}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  confirmVisit.mutate({
                    visitRequestId: vr.visitRequestId,
                    confirmedSchedule: vr.preferredSchedules,
                    adminPublicNote: "Cita confirmada por Mesa VECY",
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold inline-flex items-center gap-1"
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
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold"
              >
                Marcar realizada
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
