/**
 * VECY NETWORK — LÓGICA ISOMÓRFICA DE SEGUIMIENTO DE TRÁMITES TRM-... (v34.60)
 * Compartido entre servidor (webChatService / janIA router) y cliente (AsyncTramiteTrackerCard).
 */

export const ASYNC_TRAMITE_POLL_INTERVAL_MS = 4000;
export const ASYNC_TRAMITE_MAX_POLL_DURATION_MS = 5 * 60 * 1000;
export const TRAMITE_CODE_PATTERN = /\b(TRM-[A-Z0-9]{6})\b/i;

export function extractTramiteJobCode(text?: string | null): string | null {
  if (!text || typeof text !== "string") return null;
  const match = text.match(TRAMITE_CODE_PATTERN);
  return match && match[1] ? match[1].toUpperCase() : null;
}

export function getTramiteServiceLabel(taskType?: string | null): string {
  switch (taskType) {
    case "predial":
      return "Impuesto Predial Bogotá";
    case "idu":
      return "Paz y Salvo IDU Valorización";
    case "cedula":
      return "Verificación de Identidad y Antecedentes";
    case "empresa":
      return "Consulta Empresarial RUES / NIT";
    default:
      return "Trámite Oficial VECY";
  }
}

export function shouldContinueAsyncPolling(
  status?: string | null,
  elapsedMs?: number,
): number | false {
  if (status === "completed" || status === "failed") {
    return false;
  }
  if (typeof elapsedMs === "number" && elapsedMs >= ASYNC_TRAMITE_MAX_POLL_DURATION_MS) {
    return false;
  }
  return ASYNC_TRAMITE_POLL_INTERVAL_MS;
}

export interface AsyncTaskTrackerState {
  phase: "running" | "completed" | "failed" | "not_found";
  progressPct: number;
  serviceLabel: string;
  statusBadge: string;
  canDownloadPdf: boolean;
}

export function computeAsyncTaskTrackerState(params: {
  job?: {
    status?: string;
    taskType?: string;
    queryLabel?: string;
    pdfUrl?: string;
    pdfFileName?: string;
    resultText?: string;
    errorMessage?: string;
    createdAt?: number;
  } | null;
  fallbackTaskType?: string;
  elapsedSeconds?: number;
  found?: boolean;
}): AsyncTaskTrackerState {
  const { job, fallbackTaskType, elapsedSeconds = 0, found } = params;
  const serviceLabel = getTramiteServiceLabel(job?.taskType || fallbackTaskType);

  if (found === false && !job) {
    return {
      phase: "not_found",
      progressPct: 100,
      serviceLabel,
      statusBadge: "NO ENCONTRADO",
      canDownloadPdf: false,
    };
  }

  if (job?.status === "completed") {
    return {
      phase: "completed",
      progressPct: 100,
      serviceLabel,
      statusBadge: "TRÁMITE LISTO",
      canDownloadPdf: Boolean(job.pdfUrl),
    };
  }

  if (job?.status === "failed") {
    return {
      phase: "failed",
      progressPct: 100,
      serviceLabel,
      statusBadge: "NOVEDAD EN PORTAL",
      canDownloadPdf: false,
    };
  }

  const progressPct = Math.min(92, Math.max(18, Math.round(18 + elapsedSeconds * 1.4)));
  return {
    phase: "running",
    progressPct,
    serviceLabel,
    statusBadge: "EN PROCESO",
    canDownloadPdf: false,
  };
}
