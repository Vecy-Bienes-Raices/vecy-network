/**
 * VECY NETWORK — COLA ASÍNCRONA DE TRÁMITES PUPPETEER (Bloque 3 — v34.54)
 *
 * Compite la ejecución pesada (Predial, IDU, Antecedentes Policía/Procuraduría/Contraloría, RUES)
 * contra un presupuesto de respuesta rápida (`DEFAULT_PUPPETEER_FAST_RACE_MS`):
 *  - Si responde rápido: entrega inmediata en el mismo turno (cero fricción).
 *  - Si excede el límite: devuelve de inmediato un radicado `TRM-XXXXXX`, continúa en segundo plano,
 *    persiste el resultado en PostgreSQL (`pending_sessions`) y notifica/permite consulta por código.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb } from "../../db";
import { pendingSessions } from "../../../drizzle/schema";
import { authorizePrivateAttachmentAccess, getJaniaWebAccountId, persistJaniaPrivatePdf } from "./handlers/webChatService";

export type AsyncTaskType = "predial" | "idu" | "cedula" | "empresa";
export type AsyncTaskStatus = "running" | "completed" | "failed";
export type AsyncTaskChannel = "whatsapp" | "web";

export interface AsyncTaskRecord {
  jobId: string;
  taskType: AsyncTaskType;
  userId: string;
  channel: AsyncTaskChannel;
  queryLabel: string;
  status: AsyncTaskStatus;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  resultText?: string;
  pdfUrl?: string;
  pdfFileName?: string;
  errorMessage?: string;
}

export const DEFAULT_PUPPETEER_FAST_RACE_MS = 8500;
export const MAX_IN_MEMORY_ASYNC_JOBS = 300;
export const ASYNC_JOB_CODE_REGEX = /\b(TRM-[A-Z0-9]{6})\b/i;

const asyncJobsMap = new Map<string, AsyncTaskRecord>();
const userLatestJobIdMap = new Map<string, string>();

const TASK_TYPE_LABELS: Record<AsyncTaskType, string> = {
  predial: "Impuesto Predial Bogotá",
  idu: "Paz y Salvo IDU Valorización",
  cedula: "Verificación de Identidad y Antecedentes",
  empresa: "Consulta Empresarial RUES / NIT",
};

function setBoundedJobEntry(jobId: string, record: AsyncTaskRecord): void {
  if (asyncJobsMap.has(jobId)) {
    asyncJobsMap.delete(jobId);
  }
  asyncJobsMap.set(jobId, record);
  while (asyncJobsMap.size > MAX_IN_MEMORY_ASYNC_JOBS) {
    const oldestKey = asyncJobsMap.keys().next().value;
    if (!oldestKey) break;
    asyncJobsMap.delete(oldestKey);
  }

  if (record.userId) {
    if (userLatestJobIdMap.has(record.userId)) {
      userLatestJobIdMap.delete(record.userId);
    }
    userLatestJobIdMap.set(record.userId, jobId);
    while (userLatestJobIdMap.size > MAX_IN_MEMORY_ASYNC_JOBS) {
      const oldestUser = userLatestJobIdMap.keys().next().value;
      if (!oldestUser) break;
      userLatestJobIdMap.delete(oldestUser);
    }
  }
}

export function generateAsyncJobCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `TRM-${suffix}`;
}

export function extractAsyncJobCodeFromText(text: string): string | null {
  const match = String(text || "").match(ASYNC_JOB_CODE_REGEX);
  return match && match[1] ? match[1].toUpperCase() : null;
}

export function isAsyncJobStatusQuery(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (ASYNC_JOB_CODE_REGEX.test(raw)) return true;
  return /\b(?:estado\s+(?:de\s+)?(?:mi\s+)?tr[aá]mite|ya\s+sali[oó]\s+(?:el\s+|mi\s+)?(?:predial|idu|certificado|antecedentes|c[eé]dula|rues|tr[aá]mite)|c[oó]mo\s+va\s+(?:mi\s+)?(?:predial|idu|tr[aá]mite|verificaci[oó]n))\b/i.test(
    raw,
  );
}

async function persistAsyncJobToDb(record: AsyncTaskRecord, dbOverride?: any): Promise<void> {
  if (process.env.NODE_ENV === "test" && !dbOverride) return;
  try {
    const db = dbOverride ?? (await getDb());
    if (!db) return;
    const key = `async_job:${record.jobId}`;
    await db
      .insert(pendingSessions)
      .values({
        jid: key,
        sessionData: record,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingSessions.jid,
        set: {
          sessionData: record,
          updatedAt: new Date(),
        },
      });
  } catch (err: any) {
    console.warn("[AsyncTaskQueue] Error persistiendo job en PostgreSQL:", err?.message || err);
  }
}

export async function getAsyncTaskStatus(
  jobId: string,
  ownerId: string,
  dbOverride?: any,
): Promise<AsyncTaskRecord | null> {
  const cleanCode = String(jobId || "").trim().toUpperCase();
  if (!ownerId || !/^TRM-[A-Z0-9]{6}$/.test(cleanCode)) return null;

  const inMem = asyncJobsMap.get(cleanCode);
  if (inMem) return inMem.userId === ownerId ? inMem : null;

  if (process.env.NODE_ENV === "test" && !dbOverride) return null;

  try {
    const db = dbOverride ?? (await getDb());
    if (!db) return null;
    const [row] = await db
      .select()
      .from(pendingSessions)
      .where(eq(pendingSessions.jid, `async_job:${cleanCode}`))
      .limit(1);
    if (row && row.sessionData && typeof row.sessionData === "object") {
      const rec = row.sessionData as AsyncTaskRecord;
      if (rec.userId !== ownerId) return null;
      setBoundedJobEntry(cleanCode, rec);
      return rec;
    }
  } catch (err: any) {
    console.warn("[AsyncTaskQueue] Error consultando job en PostgreSQL:", err?.message || err);
  }
  return null;
}

export function isAsyncJobAlreadySettled(jobId: string): boolean {
  const clean = String(jobId || "").trim().toUpperCase();
  const rec = asyncJobsMap.get(clean);
  return Boolean(rec && (rec.status === "completed" || rec.status === "failed"));
}

export async function getLatestAsyncTaskForUser(userId: string): Promise<AsyncTaskRecord | null> {
  const latestId = userLatestJobIdMap.get(userId);
  if (!latestId) return null;
  return getAsyncTaskStatus(latestId, userId);
}

export const LEGACY_JANIA_PDF_PREFIX = "/uploads/jania-docs/";

export function getOwnedAsyncTaskPdfUrl(job: AsyncTaskRecord | null): string | undefined {
  if (job?.channel !== "web" || !job.pdfUrl) return undefined;
  return job.pdfUrl.startsWith(LEGACY_JANIA_PDF_PREFIX)
    ? `/api/janIA/tramites/${job.jobId}/pdf`
    : job.pdfUrl;
}

export function resolveOwnedAsyncTaskPdf(job: AsyncTaskRecord): string | undefined {
  if (!job.pdfUrl) return undefined;
  if (job.pdfUrl.startsWith(LEGACY_JANIA_PDF_PREFIX)) {
    const filename = job.pdfUrl.slice(LEGACY_JANIA_PDF_PREFIX.length);
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.pdf$/i.test(filename) || filename.includes("..")) return undefined;
    return path.resolve("public/uploads/jania-docs", filename);
  }
  const ownerId = job.channel === "web" ? getJaniaWebAccountId(job.userId) : job.userId;
  if (!ownerId) return undefined;
  const file = authorizePrivateAttachmentAccess({ fileUrl: job.pdfUrl, user: { id: ownerId } });
  return file.authorized ? file.filePath : undefined;
}

export function formatAsyncTaskStatusReply(job: AsyncTaskRecord | null, requestedCode?: string): string {
  if (!job) {
    return requestedCode
      ? `No encontré un trámite activo o reciente con el radicado *${requestedCode}*. Si deseas iniciar una nueva consulta de Predial, IDU o Antecedentes, envíame el CHIP o documento aquí mismo.`
      : "No tienes trámites recientes en proceso en este chat. Envía un CHIP o número de documento cuando necesites una nueva consulta oficial.";
  }

  const label = TASK_TYPE_LABELS[job.taskType] || "Trámite Oficial";

  if (job.status === "running") {
    return (
      `⏳ *TRÁMITE EN PROCESO OFICIAL (${job.jobId})*\n` +
      `• *Servicio:* ${label}\n` +
      `• *Referencia:* ${job.queryLabel}\n\n` +
      `El portal gubernamental continúa procesando la solicitud en segundo plano. Apenas termine te entregaré el resultado aquí mismo; también puedes consultarme en un momento enviando *${job.jobId}*.`
    );
  }

  if (job.status === "failed") {
    return (
      `⚠️ *TRÁMITE NO COMPLETADO (${job.jobId})*\n` +
      `• *Servicio:* ${label}\n` +
      `• *Referencia:* ${job.queryLabel}\n` +
      `• *Detalle:* ${job.errorMessage || "El portal oficial no respondió a tiempo."}\n\n` +
      `Por favor intenta reenviar la consulta en unos minutos o escribe a nuestra línea bróker +57 316 656 9719.`
    );
  }

  const baseResult =
    job.resultText && job.resultText.trim().length > 0
      ? job.resultText.trim()
      : `✅ Trámite *${job.jobId}* (${label}) completado con éxito.`;

  const pdfUrl = getOwnedAsyncTaskPdfUrl(job);
  return pdfUrl && !baseResult.includes(pdfUrl)
    ? `${baseResult}\n\n📥 *Descargar documento PDF:* ${pdfUrl}`
    : baseResult;
}

export async function deliverCompletedAsyncJobToWhatsApp(
  userId: string,
  record: AsyncTaskRecord,
  pdfBuffer?: Buffer,
): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  if (!userId || userId !== record.userId || record.channel !== "whatsapp" || userId.startsWith("web-")) return;

  try {
    const { janiaMatchBot } = await import("../whatsapp-match");
    const msg = formatAsyncTaskStatusReply(record);
    if (record.status === "completed" && pdfBuffer?.length) {
      const sent = await janiaMatchBot.sendDirectMessage(userId, {
        document: pdfBuffer, mimetype: "application/pdf", fileName: record.pdfFileName || "Documento_VECY.pdf", caption: msg,
      });
      if (sent?.key?.id) return;
      await janiaMatchBot.sendDirectMessage(userId, `${msg}\n\nNo pude adjuntar el PDF. Puedes volver a solicitarlo con el radicado ${record.jobId}.`);
    } else {
      await janiaMatchBot.sendDirectMessage(userId, msg);
    }
  } catch (err: any) {
    console.warn(`[AsyncTaskQueue] No se pudo entregar ${record.jobId} por WhatsApp:`, err?.message || err);
  }
}

export interface FastRaceTaskResult<T> {
  deferred: boolean;
  result?: T;
  jobId?: string;
  ackMessage?: string;
  record?: AsyncTaskRecord;
}

/**
 * Ejecuta un trámite pesado permitiendo entrega inmediata si responde rápido
 * o despacho asíncrono con radicado `TRM-XXXXXX` si excede `fastTimeoutMs`.
 */
export async function runHeavyTaskWithFastRace<
  T extends { reportText?: string; pdfBuffer?: Buffer; pdfFileName?: string }
>(params: {
  taskType: AsyncTaskType;
  userId: string;
  channel: AsyncTaskChannel;
  queryLabel: string;
  fastTimeoutMs?: number;
  dbOverride?: any;
  execute: () => Promise<T>;
  onBackgroundComplete?: (record: AsyncTaskRecord, rawResult?: T) => Promise<void>;
}): Promise<FastRaceTaskResult<T>> {
  const timeoutMs = params.fastTimeoutMs ?? DEFAULT_PUPPETEER_FAST_RACE_MS;
  const taskPromise = Promise.resolve().then(() => params.execute());

  let timerHandle: ReturnType<typeof setTimeout> | undefined;
  const raceWinner = await Promise.race<{ kind: "done"; value: T } | { kind: "timeout" }>([
    taskPromise.then((value) => ({ kind: "done" as const, value })),
    new Promise<{ kind: "timeout" }>((resolve) => {
      timerHandle = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
    }),
  ]);

  if (timerHandle) {
    clearTimeout(timerHandle);
  }

  if (raceWinner.kind === "done") {
    return { deferred: false, result: raceWinner.value };
  }

  const jobId = generateAsyncJobCode();
  const now = Date.now();
  const deferredAt = now;
  const label = TASK_TYPE_LABELS[params.taskType] || "Trámite Oficial";

  const initialRecord: AsyncTaskRecord = {
    jobId,
    taskType: params.taskType,
    userId: params.userId,
    channel: params.channel,
    queryLabel: params.queryLabel,
    status: "running",
    createdAt: now,
    updatedAt: now,
  };
  setBoundedJobEntry(jobId, initialRecord);
  await persistAsyncJobToDb(initialRecord, params.dbOverride);

  const ensureAckSentFirst = async () => {
    if (process.env.NODE_ENV === "test") return;
    const elapsed = Date.now() - deferredAt;
    if (elapsed < 1500) {
      await new Promise((r) => setTimeout(r, 1500 - elapsed));
    }
  };

  void taskPromise
    .then(async (rawResult) => {
      const pdfUrl = rawResult?.pdfBuffer
        ? persistJaniaPrivatePdf(rawResult.pdfBuffer, rawResult.pdfFileName,
          params.channel === "web" ? getJaniaWebAccountId(params.userId) : params.userId)
        : undefined;
      const completedRecord: AsyncTaskRecord = {
        ...initialRecord,
        status: "completed",
        updatedAt: Date.now(),
        completedAt: Date.now(),
        resultText: rawResult?.reportText || `Trámite ${jobId} completado.`,
        pdfUrl,
        pdfFileName: rawResult?.pdfFileName,
      };
      setBoundedJobEntry(jobId, completedRecord);
      await persistAsyncJobToDb(completedRecord, params.dbOverride);
      if (params.onBackgroundComplete) {
        await ensureAckSentFirst();
        await params.onBackgroundComplete(completedRecord, rawResult);
      }
    })
    .catch(async (err: any) => {
      const failedRecord: AsyncTaskRecord = {
        ...initialRecord,
        status: "failed",
        updatedAt: Date.now(),
        completedAt: Date.now(),
        errorMessage: err?.message || "Error consultando portal oficial",
      };
      setBoundedJobEntry(jobId, failedRecord);
      await persistAsyncJobToDb(failedRecord, params.dbOverride);
      if (params.onBackgroundComplete) {
        await ensureAckSentFirst();
        await params.onBackgroundComplete(failedRecord);
      }
    });

  const ackMessage =
    `⏳ *CONSULTA OFICIAL EN PROCESO — RADICADO ${jobId}*\n` +
    `• *Trámite:* ${label}\n` +
    `• *Referencia:* ${params.queryLabel}\n\n` +
    `El portal oficial está tardando más de lo normal. Para no hacerte esperar, dejé tu consulta corriendo en segundo plano: apenas quede lista ${params.channel === "whatsapp" ? "te envío el resultado por este chat" : `puedes consultarme diciendo *"estado ${jobId}"*`} 🤝✨.`;

  return {
    deferred: true,
    jobId,
    ackMessage,
    record: initialRecord,
  };
}
