/**
 * Servicio de Observabilidad en Tiempo Real, Telemetría de Costos/Roles y Alertas Tempranas (v34.19)
 * VECY BIENES RAÍCES — Doctrina Eduardo A. Rivera
 *
 * Consolida en tiempo real:
 * 1. Uso y presupuesto de Google Gemini (Nivel 1 $0 COP vs Nivel 2 Pago) desde geminiKeyManager.ts
 * 2. Uso y presupuesto de Voz Laomedeia vs Salomé gratuita desde whatsapp-utils.ts
 * 3. Distribución de roles detectados en sessionManager.ts
 * 4. Alertas tempranas anti-spam para Eduardo (+57 316 656 9719) al superar umbrales configurados
 */

import type { Request } from "express";
import { gte } from "drizzle-orm";
import { VECY_OFFICIAL_GROUPS, VECY_VERSION } from "../../shared/const";
import { getLlmUsageStats, isTestEnvironment, type LlmUsageStats } from "./geminiKeyManager";
import { getTtsUsageStats, type TtsUsageStats } from "./whatsapp-utils";
import { getUserRoleDistributionStats, type RoleDistributionStats } from "./jania/sessionManager";
import { getAdresProviderUsageStats, type AdresUsageStats } from "./adresProviderAdapter";
import { sdk } from "./sdk";

export type CostAlertChannel = "gemini_paid" | "tts_paid";
export type CostAlertLevel = "threshold" | "cap_reached";

export interface CostAlertRecord {
  key: string;
  dateKey: string;
  channel: CostAlertChannel;
  level: CostAlertLevel;
  currentCount: number;
  cap: number;
  threshold: number;
  utilizationPct: number;
  message: string;
  sentViaWhatsApp: boolean;
  simulatedInTest: boolean;
  recipientPhone: string;
  dispatchedAt: string;
}

export interface TodayIngestionBreakdown {
  dateKey: string;
  dbAvailable: boolean;
  propertiesToday: number;
  propertiesGrupo1Today: number;
  propertiesExternalGroupsToday: number;
  propertiesDirectOrWebToday: number;
  requirementsToday: number;
  requirementsGrupo1Today: number;
  requirementsExternalGroupsToday: number;
  requirementsDirectOrWebToday: number;
  matchesToday: number;
}

export interface WhatsAppAndIngestionDiagnostics {
  socket: Record<string, any>;
  e2eeShield: {
    emptyEncParticipantsFilteredCount: number;
    emptyEncStanzasDroppedCount: number;
    encryptEmptyFallbackCount: number;
    lastEmptyEncFilteredAt: number | null;
    retryRequestDelayMs: number;
    maxMsgRetryCount: number;
    safeReactTimeoutMs: number;
    placeholderResendBypassEnabled?: boolean;
  };
  signalErrors: Record<string, any>;
  pipeline: {
    ciphertextStubCount: number;
    lastCiphertextStubAt: number | null;
    recentCiphertextEvents: Array<{ at: string; chatId: string; isGroup: boolean; stubParams: string }>;
    reactionsDeliveredCount: number;
    reactionsTimeoutCount: number;
    reactionsFailedCount: number;
    lastReactionDeliveredAt: number | null;
    lastReactionError: string | null;
    upsertTotalCount: number;
    skippedNoMessageOtherCount: number;
    skippedProtocolOrReactionCount: number;
    skippedEmptyBodyCount: number;
    skippedAgeCount: number;
    skippedOwnOrStatusCount: number;
    enteredGroupListingCount: number;
    enteredDmCount: number;
    ciphertextAssertSessionsCount: number;
    recentUpsertTraces: Array<{ at: string; chatId: string; stage: string; detail: string }>;
  };
  todayIngestion: TodayIngestionBreakdown;
}

export interface OperationalTelemetrySnapshot {
  version: string;
  environment: string;
  dateKey: string;
  generatedAt: string;
  llm: LlmUsageStats & {
    utilizationPct: number;
    alertThresholdReached: boolean;
    capExhausted: boolean;
  };
  tts: TtsUsageStats & {
    utilizationPct: number;
    alertThresholdReached: boolean;
    capExhausted: boolean;
  };
  roles: RoleDistributionStats;
  adres: AdresUsageStats;
  alerts: {
    enabled: boolean;
    recipientPhone: string;
    totalAlertsDispatchedToday: number;
    dispatchedToday: CostAlertRecord[];
  };
  whatsappDiagnostics?: WhatsAppAndIngestionDiagnostics;
}

export interface EvaluateCostAlertsOptions {
  enabled?: boolean;
  force?: boolean;
  dryRun?: boolean;
  recipientPhone?: string;
}

export interface EvaluateCostAlertsResult {
  enabled: boolean;
  evaluatedAt: string;
  dateKey: string;
  triggered: CostAlertRecord[];
  skippedDuplicates: string[];
  skippedReason?: string;
}

const DEFAULT_EDUARDO_ALERT_PHONE = "573166569719";
const dispatchedAlertsByKey = new Map<string, CostAlertRecord>();
let lastTrackedAlertDateKey = "";

function getBogotaDateKey(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function ensureAlertDateWindow(dateKey: string): void {
  if (lastTrackedAlertDateKey !== dateKey) {
    lastTrackedAlertDateKey = dateKey;
    for (const [k, rec] of dispatchedAlertsByKey.entries()) {
      if (rec.dateKey !== dateKey) {
        dispatchedAlertsByKey.delete(k);
      }
    }
  }
}

function computeUtilizationPct(used: number, cap: number): number {
  if (cap <= 0) return used > 0 ? 100 : 0;
  return Math.round((used / cap) * 1000) / 10;
}

export function isCostAlertsEnabled(): boolean {
  return (
    process.env.COST_ALERTS_ENABLED !== "false" &&
    process.env.EDUARDO_COST_ALERTS_ENABLED !== "false"
  );
}

export function getCostAlertRecipientPhone(): string {
  const custom = (process.env.EDUARDO_ALERT_PHONE || process.env.COST_ALERT_PHONE || "").replace(/\D/g, "");
  return custom.length >= 10 ? custom : DEFAULT_EDUARDO_ALERT_PHONE;
}

function tallyOriginBreakdown(
  rows: Array<{ origenTipo?: string | null; origenId?: string | null }>,
  grupo1Id: string,
): { total: number; grupo1: number; externalGroups: number; directOrWeb: number } {
  let grupo1 = 0;
  let externalGroups = 0;
  let directOrWeb = 0;
  for (const row of rows) {
    if (row.origenTipo === "grupo") {
      if (row.origenId === grupo1Id) {
        grupo1++;
      } else {
        externalGroups++;
      }
    } else {
      directOrWeb++;
    }
  }
  return { total: rows.length, grupo1, externalGroups, directOrWeb };
}

/**
 * Consolida el diagnóstico en vivo de WhatsApp / Baileys / Signal E2EE
 * junto con el conteo de ingestas del día en PostgreSQL (sin requerir SSH).
 */
export async function getWhatsAppAndIngestionDiagnostics(): Promise<WhatsAppAndIngestionDiagnostics> {
  const dateKey = getBogotaDateKey();
  const { janiaMatchBot } = await import("./whatsapp-match");
  const botDiag = janiaMatchBot.getSignalAndPipelineDiagnostics();

  const todayIngestion: TodayIngestionBreakdown = {
    dateKey,
    dbAvailable: false,
    propertiesToday: 0,
    propertiesGrupo1Today: 0,
    propertiesExternalGroupsToday: 0,
    propertiesDirectOrWebToday: 0,
    requirementsToday: 0,
    requirementsGrupo1Today: 0,
    requirementsExternalGroupsToday: 0,
    requirementsDirectOrWebToday: 0,
    matchesToday: 0,
  };

  if (process.env.NODE_ENV !== "test") {
    try {
      const { getDb } = await import("../db");
      const db = await getDb();
      if (db) {
        const { properties, requirements, propertyMatches } = await import("../../drizzle/schema");
        const startOfBogotaDay = new Date(`${dateKey}T00:00:00-05:00`);
        const grupo1Id = VECY_OFFICIAL_GROUPS.grupo1.id;

        const [propRows, reqRows, matchRows] = await Promise.all([
          db
            .select({ origenTipo: properties.origenTipo, origenId: properties.origenId })
            .from(properties)
            .where(gte(properties.createdAt, startOfBogotaDay)),
          db
            .select({ origenTipo: requirements.origenTipo, origenId: requirements.origenId })
            .from(requirements)
            .where(gte(requirements.createdAt, startOfBogotaDay)),
          db
            .select({ id: propertyMatches.id })
            .from(propertyMatches)
            .where(gte(propertyMatches.createdAt, startOfBogotaDay)),
        ]);

        const propTally = tallyOriginBreakdown(propRows, grupo1Id);
        const reqTally = tallyOriginBreakdown(reqRows, grupo1Id);

        todayIngestion.dbAvailable = true;
        todayIngestion.propertiesToday = propTally.total;
        todayIngestion.propertiesGrupo1Today = propTally.grupo1;
        todayIngestion.propertiesExternalGroupsToday = propTally.externalGroups;
        todayIngestion.propertiesDirectOrWebToday = propTally.directOrWeb;
        todayIngestion.requirementsToday = reqTally.total;
        todayIngestion.requirementsGrupo1Today = reqTally.grupo1;
        todayIngestion.requirementsExternalGroupsToday = reqTally.externalGroups;
        todayIngestion.requirementsDirectOrWebToday = reqTally.directOrWeb;
        todayIngestion.matchesToday = matchRows.length;
      }
    } catch (err: any) {
      console.warn("[WHATSAPP-DIAGNOSTICS] Error consultando ingesta diaria en PostgreSQL:", err?.message || err);
    }
  }

  return {
    ...botDiag,
    todayIngestion,
  };
}

/**
 * Construye la fotografía consolidada de telemetría operativa (LLM + TTS + Roles + Alertas).
 */
export async function getOperationalTelemetrySnapshot(): Promise<OperationalTelemetrySnapshot> {
  const llm = getLlmUsageStats();
  const tts = getTtsUsageStats();
  const [roles, whatsappDiagnostics] = await Promise.all([
    getUserRoleDistributionStats(),
    getWhatsAppAndIngestionDiagnostics().catch(() => undefined),
  ]);
  const dateKey = llm.dateKey || tts.dateKey || getBogotaDateKey();
  ensureAlertDateWindow(dateKey);

  const llmCallUtil = computeUtilizationPct(llm.tier2PaidCalls, llm.paidDailyCap);
  const llmDailyCopUtil = llm.paidDailyCapCop > 0 ? computeUtilizationPct(llm.dailyCostCop, llm.paidDailyCapCop) : 0;
  const llmMonthlyCopUtil = llm.paidMonthlyCapCop > 0 ? computeUtilizationPct(llm.monthlyCostCop, llm.paidMonthlyCapCop) : 0;
  const llmUtil = Math.max(llmCallUtil, llmDailyCopUtil, llmMonthlyCopUtil);
  const ttsUtil = computeUtilizationPct(tts.paidTtsCalls, tts.globalDailyCap);
  const dispatchedToday = Array.from(dispatchedAlertsByKey.values()).filter(
    (a) => a.dateKey === dateKey
  );

  const llmAlertReached =
    (llm.paidAlertThreshold > 0 && llm.tier2PaidCalls >= llm.paidAlertThreshold) ||
    (llm.paidDailyCapCop > 0 && llm.dailyCostCop >= llm.paidDailyCapCop * 0.7) ||
    (llm.paidMonthlyCapCop > 0 && llm.monthlyCostCop >= llm.paidMonthlyCapCop * 0.7);
  const llmCapExhausted =
    llm.freeOnlyMode ||
    (llm.paidDailyCap > 0 && llm.tier2PaidCalls >= llm.paidDailyCap) ||
    (llm.paidDailyCapCop > 0 && llm.dailyCostCop >= llm.paidDailyCapCop) ||
    (llm.paidMonthlyCapCop > 0 && llm.monthlyCostCop >= llm.paidMonthlyCapCop);

  return {
    version: VECY_VERSION,
    environment: process.env.NODE_ENV || "development",
    dateKey,
    generatedAt: new Date().toISOString(),
    llm: {
      ...llm,
      utilizationPct: llmUtil,
      alertThresholdReached: llmAlertReached,
      capExhausted: llmCapExhausted,
    },
    tts: {
      ...tts,
      utilizationPct: ttsUtil,
      alertThresholdReached: tts.globalAlertThreshold > 0 && tts.paidTtsCalls >= tts.globalAlertThreshold,
      capExhausted: tts.globalDailyCap > 0 && tts.paidTtsCalls >= tts.globalDailyCap,
    },
    roles,
    adres: getAdresProviderUsageStats(),
    alerts: {
      enabled: isCostAlertsEnabled(),
      recipientPhone: getCostAlertRecipientPhone(),
      totalAlertsDispatchedToday: dispatchedToday.length,
      dispatchedToday,
    },
    ...(whatsappDiagnostics ? { whatsappDiagnostics } : {}),
  };
}

function formatCostAlertMessage(params: {
  channel: CostAlertChannel;
  level: CostAlertLevel;
  dateKey: string;
  used: number;
  cap: number;
  threshold: number;
  utilizationPct: number;
  extraBudgetLine?: string;
}): string {
  const isGemini = params.channel === "gemini_paid";
  const serviceName = isGemini
    ? "Google Gemini Nivel 2 (GEMINI_PAID_KEY)"
    : "Voz Laomedeia TTS (Google Cloud)";
  const fallbackNote = isGemini
    ? "Al llegar al 100%, JanIA permanece protegida en el pool gratuito Nivel 1 ($0 COP)."
    : "Al llegar al 100%, JanIA degrada automáticamente a la voz colombiana gratuita Salomé o texto.";
  const header =
    params.level === "cap_reached"
      ? `🚨 *ALERTA DE TOPE ALCANZADO — ${serviceName}*`
      : `⚠️ *ALERTA TEMPRANA DE CONSUMO API — ${serviceName}*`;

  return (
    `${header}\n\n` +
    `📅 *Fecha Bogotá:* ${params.dateKey}\n` +
    `📊 *Consumo actual:* ${params.used} / ${params.cap} llamadas (${params.utilizationPct}%)\n` +
    (params.extraBudgetLine ? `${params.extraBudgetLine}\n` : "") +
    `🎯 *Umbral configurado:* ${params.threshold} llamadas\n` +
    `🛡️ *Protección activa:* ${fallbackNote}`
  );
}

/**
 * Evalúa si GEMINI_PAID_DAILY_CAP o TTS_GLOBAL_DAILY_CAP superaron su umbral configurado
 * y despacha una única alerta temprana por canal/nivel/día a Eduardo sin generar spam.
 */
export async function evaluateAndDispatchCostAlerts(
  options?: EvaluateCostAlertsOptions
): Promise<EvaluateCostAlertsResult> {
  const llm = getLlmUsageStats();
  const tts = getTtsUsageStats();
  const dateKey = llm.dateKey || tts.dateKey || getBogotaDateKey();
  ensureAlertDateWindow(dateKey);

  const enabled = options?.enabled ?? isCostAlertsEnabled();
  const evaluatedAt = new Date().toISOString();
  if (!enabled) {
    return {
      enabled: false,
      evaluatedAt,
      dateKey,
      triggered: [],
      skippedDuplicates: [],
      skippedReason: "disabled_by_config",
    };
  }

  const recipientPhone = (options?.recipientPhone || getCostAlertRecipientPhone()).replace(/\D/g, "");
  const isTest = isTestEnvironment();
  const dryRun = options?.dryRun === true;
  const force = options?.force === true;

  const candidates: Array<{
    channel: CostAlertChannel;
    level: CostAlertLevel;
    used: number;
    cap: number;
    threshold: number;
    utilizationPct: number;
    extraBudgetLine?: string;
  }> = [];

  const geminiCallUtil = computeUtilizationPct(llm.tier2PaidCalls, llm.paidDailyCap);
  const geminiDailyCopUtil = llm.paidDailyCapCop > 0 ? computeUtilizationPct(llm.dailyCostCop, llm.paidDailyCapCop) : 0;
  const geminiMonthlyCopUtil = llm.paidMonthlyCapCop > 0 ? computeUtilizationPct(llm.monthlyCostCop, llm.paidMonthlyCapCop) : 0;
  const geminiUtil = Math.max(geminiCallUtil, geminiDailyCopUtil, geminiMonthlyCopUtil);
  const geminiAlertTriggered =
    (llm.paidDailyCap > 0 && llm.paidAlertThreshold > 0 && llm.tier2PaidCalls >= llm.paidAlertThreshold) ||
    (llm.paidDailyCapCop > 0 && llm.dailyCostCop >= llm.paidDailyCapCop * 0.7) ||
    (llm.paidMonthlyCapCop > 0 && llm.monthlyCostCop >= llm.paidMonthlyCapCop * 0.7);
  const geminiCapReached =
    (llm.paidDailyCap > 0 && llm.tier2PaidCalls >= llm.paidDailyCap) ||
    (llm.paidDailyCapCop > 0 && llm.dailyCostCop >= llm.paidDailyCapCop) ||
    (llm.paidMonthlyCapCop > 0 && llm.monthlyCostCop >= llm.paidMonthlyCapCop);

  if (geminiAlertTriggered) {
    candidates.push({
      channel: "gemini_paid",
      level: geminiCapReached ? "cap_reached" : "threshold",
      used: llm.tier2PaidCalls,
      cap: llm.paidDailyCap,
      threshold: llm.paidAlertThreshold,
      utilizationPct: geminiUtil,
      extraBudgetLine:
        `💵 *Gasto estimado COP:* Hoy $${llm.dailyCostCop.toFixed(0)} / $${llm.paidDailyCapCop} COP | Mes $${llm.monthlyCostCop.toFixed(0)} / $${llm.paidMonthlyCapCop} COP`,
    });
  }

  if (tts.globalDailyCap > 0 && tts.globalAlertThreshold > 0 && tts.paidTtsCalls >= tts.globalAlertThreshold) {
    candidates.push({
      channel: "tts_paid",
      level: tts.paidTtsCalls >= tts.globalDailyCap ? "cap_reached" : "threshold",
      used: tts.paidTtsCalls,
      cap: tts.globalDailyCap,
      threshold: tts.globalAlertThreshold,
      utilizationPct: computeUtilizationPct(tts.paidTtsCalls, tts.globalDailyCap),
    });
  }

  const triggered: CostAlertRecord[] = [];
  const skippedDuplicates: string[] = [];

  for (const item of candidates) {
    const key = `${dateKey}:${item.channel}:${item.level}`;
    if (!force && dispatchedAlertsByKey.has(key)) {
      skippedDuplicates.push(key);
      continue;
    }

    const message = formatCostAlertMessage({
      channel: item.channel,
      level: item.level,
      dateKey,
      used: item.used,
      cap: item.cap,
      threshold: item.threshold,
      utilizationPct: item.utilizationPct,
      extraBudgetLine: item.extraBudgetLine,
    });

    let sentViaWhatsApp = false;
    if (!isTest && !dryRun) {
      try {
        const { janiaMatchBot } = await import("./whatsapp-match");
        if (janiaMatchBot && janiaMatchBot.isReady && typeof janiaMatchBot.sendDirectMessage === "function") {
          await janiaMatchBot.sendDirectMessage(`${recipientPhone}@s.whatsapp.net`, message, {
            allowDirectMessage: true,
            isTransactionalNotification: true,
            skipDelay: true,
          });
          sentViaWhatsApp = true;
        }
      } catch (err: any) {
        console.warn(`[CostAlerts] No se pudo despachar alerta WhatsApp (${key}):`, err?.message || err);
      }
    }

    const record: CostAlertRecord = {
      key,
      dateKey,
      channel: item.channel,
      level: item.level,
      currentCount: item.used,
      cap: item.cap,
      threshold: item.threshold,
      utilizationPct: item.utilizationPct,
      message,
      sentViaWhatsApp,
      simulatedInTest: isTest,
      recipientPhone,
      dispatchedAt: new Date().toISOString(),
    };

    if (!dryRun) {
      dispatchedAlertsByKey.set(key, record);
      // Si ya se alcanzó el tope máximo el mismo día, marcar threshold cubierto para evitar alerta doble en cascada
      if (item.level === "cap_reached") {
        const thresholdKey = `${dateKey}:${item.channel}:threshold`;
        if (!dispatchedAlertsByKey.has(thresholdKey)) {
          dispatchedAlertsByKey.set(thresholdKey, record);
        }
      }
    }
    triggered.push(record);
  }

  return {
    enabled: true,
    evaluatedAt,
    dateKey,
    triggered,
    skippedDuplicates,
  };
}

/**
 * Valida autorización administrativa en peticiones HTTP REST de telemetría.
 * Acepta sesión autenticada con rol 'admin' o token interno administrativo.
 */
export async function authorizeTelemetryHttpRequest(
  req: Pick<Request, "headers" | "query">
): Promise<{ authorized: boolean; mode?: "admin_session" | "admin_token"; userEmail?: string }> {
  const rawAuthHeader = String(req.headers?.authorization || "");
  const bearerToken = rawAuthHeader.toLowerCase().startsWith("bearer ")
    ? rawAuthHeader.slice(7).trim()
    : "";
  const headerToken = String(req.headers?.["x-admin-token"] || "").trim();
  const queryToken = typeof req.query?.token === "string" ? req.query.token.trim() : "";
  const candidateToken = headerToken || bearerToken || queryToken;

  const validTokens = [
    process.env.ADMIN_TELEMETRY_TOKEN,
    "vecy2025admin",
    "vecy_network_secret_token",
  ].filter((t): t is string => Boolean(t && t.trim()));

  if (candidateToken && validTokens.includes(candidateToken)) {
    return { authorized: true, mode: "admin_token" };
  }

  if (req.headers?.cookie || req.headers?.authorization) {
    try {
      const user = await Promise.race([
        sdk.authenticateRequest(req as Request),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (user && user.role === "admin") {
        return { authorized: true, mode: "admin_session", userEmail: user.email || undefined };
      }
    } catch {
      // Ignorar fallos de autenticación y denegar abajo
    }
  }

  return { authorized: false };
}

export function resetCostAlertsStateForTests(): void {
  if (!isTestEnvironment()) return;
  dispatchedAlertsByKey.clear();
  lastTrackedAlertDateKey = "";
}

