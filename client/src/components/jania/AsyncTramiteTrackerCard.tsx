import { downloadJaniaPdf } from "@/lib/authenticatedFetch";
import { toast } from "sonner";
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, CheckCircle2, AlertTriangle, Download, RefreshCw, FileText } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import {
  computeAsyncTaskTrackerState,
  shouldContinueAsyncPolling,
} from '@shared/asyncTramiteTracker';

interface AsyncTramiteTrackerCardProps {
  jobId: string;
  taskType?: string;
}

export const AsyncTramiteTrackerCard: React.FC<AsyncTramiteTrackerCardProps> = ({
  jobId,
  taskType,
}) => {
  const startedAtRef = useRef<number>(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const statusQuery = trpc.janIA.getAsyncTaskStatus.useQuery(
    { jobId },
    {
      enabled: Boolean(jobId),
      refetchOnWindowFocus: false,
      refetchInterval: (query) => {
        const data = query.state.data as any;
        if (data && data.found === false) return false;
        const st = data?.job?.status;
        return shouldContinueAsyncPolling(st, Date.now() - startedAtRef.current);
      },
    },
  );

  const job = (statusQuery.data as any)?.job ?? null;
  const found = (statusQuery.data as any)?.found;
  const tracker = computeAsyncTaskTrackerState({
    job,
    fallbackTaskType: taskType,
    elapsedSeconds,
    found,
  });

  useEffect(() => {
    if (tracker.phase !== 'running') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [tracker.phase]);

  const badgeStyles =
    tracker.phase === 'completed'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : tracker.phase === 'failed' || tracker.phase === 'not_found'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      : 'bg-[#bf953f]/15 text-amber-200 border-amber-500/35';

  return (
    <div className="mt-4 p-4 rounded-2xl bg-zinc-950/90 border border-amber-500/30 shadow-lg space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            {tracker.phase === 'running' ? (
              <Loader2 className="w-4 h-4 text-amber-300 animate-spin" />
            ) : tracker.phase === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">{tracker.serviceLabel}</p>
            <p className="text-[11px] font-mono text-amber-300/90">Radicado {jobId}</p>
          </div>
        </div>

        <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${badgeStyles}`}>
          {tracker.statusBadge}
        </span>
      </div>

      {/* Barra de progreso visual */}
      <div className="space-y-1">
        <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              tracker.phase === 'completed'
                ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                : tracker.phase === 'failed' || tracker.phase === 'not_found'
                ? 'bg-amber-500'
                : 'bg-gradient-to-r from-[#bf953f] to-[#fcf6ba]'
            }`}
            style={{ width: `${tracker.progressPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono">
          <span>
            {tracker.phase === 'running'
              ? `Consultando portal oficial en segundo plano (${elapsedSeconds}s)`
              : tracker.phase === 'completed'
              ? 'Respuesta oficial consolidada'
              : 'Estado actualizado'}
          </span>
          <span>{tracker.progressPct}%</span>
        </div>
      </div>

      {tracker.phase === 'running' && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-zinc-300">
            Esta tarjeta se actualizará automáticamente apenas finalice el portal gubernamental.
          </p>
          <button
            type="button"
            onClick={() => statusQuery.refetch()}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-zinc-200 flex items-center gap-1 shrink-0 transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${statusQuery.isFetching ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      )}

      {tracker.phase === 'completed' && (
        <div className="space-y-3 pt-1">
          {(job?.resultText || (statusQuery.data as any)?.formattedReply) && (
            <div className="text-xs text-zinc-200 bg-black/45 border border-white/10 rounded-xl p-3 whitespace-pre-wrap leading-relaxed">
              {job?.resultText || (statusQuery.data as any)?.formattedReply}
            </div>
          )}

          {tracker.canDownloadPdf && job?.pdfUrl && (
            <div className="flex items-center justify-between gap-3 bg-black/50 border border-amber-500/25 rounded-xl p-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="text-xs text-zinc-200 truncate">
                  {job.pdfFileName || `${jobId}.pdf`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void downloadJaniaPdf(job.pdfUrl!, job.pdfFileName || `${jobId}.pdf`).catch(error => toast.error(error.message))}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#bf953f] to-[#aa771c] text-black text-xs font-bold hover:brightness-110 transition-all flex items-center gap-1.5 shrink-0 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar PDF Oficial</span>
              </button>
            </div>
          )}
        </div>
      )}

      {(tracker.phase === 'failed' || tracker.phase === 'not_found') && (
        <div className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 whitespace-pre-wrap">
          {(statusQuery.data as any)?.formattedReply ||
            job?.errorMessage ||
            'El portal oficial reportó intermitencia al procesar este radicado.'}
        </div>
      )}
    </div>
  );
};
