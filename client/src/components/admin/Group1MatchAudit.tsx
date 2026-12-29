import { useState } from "react";
import { trpc } from "@/lib/trpc";

const statusLabels = {
  no_match: "Sin coincidencia elegible",
  no_recipient: "Sin destinatario verificable",
  duplicate: "Ya anunciado",
  in_progress: "Cruce o aviso en curso o diferido",
  unavailable: "Emisor no disponible",
  failed: "Despacho fallido",
  sent: "Enviado a WhatsApp",
  partial: "Envío parcial",
  matching_error: "Falló el cruce",
};

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota",
});

export default function Group1MatchAudit() {
  const [expanded, setExpanded] = useState(false);
  const results = trpc.janIA.getGroup1MatchAudit.useQuery(undefined, {
    enabled: expanded,
    refetchInterval: expanded ? 30_000 : false,
  });

  return (
    <details className="mb-6 rounded-2xl border border-[#d4af37]/22 bg-[#0a0a0f]/74 backdrop-blur-md p-4" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold text-white">Alertas del Grupo 1</summary>
      {expanded && (
        <div className="mt-3 space-y-3 text-sm">
          {results.isLoading && <p role="status" className="text-zinc-300">Cargando alertas…</p>}
          {results.isError && <p role="status" className="text-red-300">No se pudo cargar el historial.</p>}
          {results.data?.length === 0 && <p className="text-zinc-300">No hay registros de los últimos 30 días.</p>}
          {!!results.data?.length && (
            <ul className="divide-y divide-white/10">
              {results.data.map(entry => (
                <li key={entry.id} className="grid gap-1 py-2 sm:grid-cols-[auto_1fr] sm:gap-x-4">
                  <time dateTime={new Date(entry.at).toISOString()} className="text-zinc-400">{dateFormat.format(new Date(entry.at))}</time>
                  <div className="min-w-0">
                    <span className="font-semibold text-white">{statusLabels[entry.status]}</span>
                    <p className="break-words text-zinc-300">
                      {entry.kind === "offer" ? "Oferta" : "Demanda"} #{entry.listingId}
                      {entry.source === "group1" ? " · Grupo 1" : " · Otro canal"}
                      {entry.sentCount > 0 && ` · ${entry.sentCount} ${entry.sentCount === 1 ? "envío" : "envíos"}`}
                      {entry.matchIds.length > 0 && ` · ${entry.matchIds.map(id => `#M${id}`).join(", ")}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}
