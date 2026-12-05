/**
 * GESTOR INTELIGENTE Y SEGURO DE CLAVES GOOGLE GEMINI — VECY BIENES RAÍCES (v33.00)
 * 
 * Arquitectura de Seguridad y Doble Nivel:
 * 1. NIVEL 1 (Prioridad 100% Gratuita):
 *    - Rota equitativamente en Round-Robin entre las 4 claves gratuitas (GEMINI_FREE_KEYS / GEMINI_FREE_KEY_1..4).
 *    - Rendimiento optimizado (hasta 60 RPM combinadas a costo $0 COP).
 *    - Cooldown individual de 60 segundos por clave ante errores 429 (Rate Limit).
 * 2. NIVEL 2 (Respaldo de Emergencia de Pago 24/7):
 *    - GEMINI_PAID_KEY (Google Cloud Billing) solo se activa si las 4 claves gratuitas devuelven 429 simultáneamente.
 *    - Retorno Automático: Tan pronto una clave gratuita cumple sus 60s de enfriamiento, el flujo retorna a Nivel 1 a costo $0 COP.
 * 3. BLINDAJE INMUTABLE EN ENTORNO DE PRUEBAS (NODE_ENV=test / npm test):
 *    - GEMINI_PAID_KEY queda estrictamente bloqueada / anulada en tests.
 *    - Los tests utilizan exclusivamente el pool gratuito (GEMINI_FREE_KEYS) o mocks.
 *    - Si cualquier test intenta ejecutar peticiones con la clave de pago, arroja una excepción local inmediata sin tráfico externo.
 */

import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { pendingSessions } from "../../drizzle/schema";

export const DEFAULT_USD_TO_COP = 4200;
export const DEFAULT_PAID_DAILY_CAP_COP = 260;
export const DEFAULT_PAID_MONTHLY_CAP_COP = 8000;
export const DEFAULT_PAID_USER_DAILY_CAP = 2;

export interface LlmUsageCostMeta {
  model?: string;
  promptTokens?: number;
  outputTokens?: number;
  thoughtsTokens?: number;
  groundedSearch?: boolean;
  userId?: string;
}

export interface ActiveKeyResult {
  key: string;
  isPaid: boolean;
  tier: 1 | 2;
  index: number;
  paidFailoverBlockedReason?:
    | "policy_disallowed"
    | "daily_budget_exhausted"
    | "monthly_budget_exhausted"
    | "user_daily_cap_exhausted"
    | "test_environment";
}

export interface GetActiveKeyOptions {
  allowPaidFailover?: boolean;
  model?: string;
  userId?: string;
}

export interface LlmUsageStats {
  dateKey: string;
  monthKey: string;
  tier1FreeCalls: number;
  tier2PaidCalls: number;
  paidBudgetBlockedCount: number;
  paidDailyCap: number;
  paidAlertThreshold: number;
  paidBudgetRemaining: number;
  dailyCostCop: number;
  paidDailyCapCop: number;
  monthlyCostCop: number;
  paidMonthlyCapCop: number;
  monthlyPaidCalls: number;
  paidUserDailyCap: number;
  budgetHydratedFromDb: boolean;
  freeOnlyMode: boolean;
}

const keyCooldowns = new Map<string, number>();
const keyModelCooldowns = new Map<string, number>();
let roundRobinFreeIndex = 0;

function getKeyModelCooldownKey(cleanKey: string, model: string): string {
  return `${cleanKey}::${model}`;
}

function getBogotaDateKey(): string {
  return new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function getBogotaMonthKey(): string {
  return getBogotaDateKey().slice(0, 7);
}

function isFreeOnlyMode(): boolean {
  return String(process.env.GEMINI_FREE_ONLY_MODE || "").toLowerCase() === "true";
}

function getUsdToCopRate(): number {
  const raw = Number(process.env.GEMINI_USD_TO_COP);
  if (process.env.GEMINI_USD_TO_COP !== undefined && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return DEFAULT_USD_TO_COP;
}

function getPaidDailyCap(): number {
  if (isFreeOnlyMode()) {
    return 0;
  }
  const raw = Number(process.env.GEMINI_PAID_DAILY_CAP);
  if (process.env.GEMINI_PAID_DAILY_CAP !== undefined && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  return 30;
}

export function getPaidDailyCapCop(): number {
  if (isFreeOnlyMode()) return 0;
  const raw = Number(process.env.GEMINI_PAID_DAILY_CAP_COP);
  if (process.env.GEMINI_PAID_DAILY_CAP_COP !== undefined && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw * 100) / 100;
  }
  return DEFAULT_PAID_DAILY_CAP_COP;
}

export function getPaidMonthlyCapCop(): number {
  if (isFreeOnlyMode()) return 0;
  const raw = Number(process.env.GEMINI_PAID_MONTHLY_CAP_COP);
  if (process.env.GEMINI_PAID_MONTHLY_CAP_COP !== undefined && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw * 100) / 100;
  }
  return DEFAULT_PAID_MONTHLY_CAP_COP;
}

export function getPaidUserDailyCap(): number {
  if (isFreeOnlyMode()) return 0;
  const raw = Number(process.env.GEMINI_PAID_USER_DAILY_CAP);
  if (process.env.GEMINI_PAID_USER_DAILY_CAP !== undefined && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  return DEFAULT_PAID_USER_DAILY_CAP;
}

export function estimateGeminiCallCostCop(meta?: LlmUsageCostMeta): number {
  const usdToCop = getUsdToCopRate();
  const promptTokens = Number(meta?.promptTokens || 0);
  const outputTokens = Number(meta?.outputTokens || 0);
  const thoughtsTokens = Number(meta?.thoughtsTokens || 0);
  const groundedSearch = meta?.groundedSearch === true;

  if (
    (!Number.isFinite(promptTokens) || promptTokens <= 0) &&
    (!Number.isFinite(outputTokens) || outputTokens <= 0) &&
    (!Number.isFinite(thoughtsTokens) || thoughtsTokens <= 0) &&
    !groundedSearch
  ) {
    return 15;
  }

  const modelLower = String(meta?.model || "").toLowerCase();
  let inputPer1M = 0.30;
  let outputPer1M = 2.50;
  if (modelLower.includes("lite")) {
    inputPer1M = 0.10;
    outputPer1M = 0.40;
  } else if (modelLower.includes("pro") || modelLower.includes("carbon")) {
    inputPer1M = 1.25;
    outputPer1M = 10.0;
  }

  const inputUsd = (Math.max(0, promptTokens) / 1_000_000) * inputPer1M;
  const outputUsd = ((Math.max(0, outputTokens) + Math.max(0, thoughtsTokens)) / 1_000_000) * outputPer1M;
  const searchUsd = groundedSearch ? 0.035 : 0;
  const totalCop = (inputUsd + outputUsd + searchUsd) * usdToCop;
  return Math.round(totalCop * 100) / 100;
}

function getPaidAlertThreshold(cap: number): number {
  const raw = Number(process.env.GEMINI_PAID_ALERT_THRESHOLD);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return cap > 0 ? Math.max(1, Math.floor(cap * 0.7)) : 0;
}

let usageTelemetry = {
  dateKey: getBogotaDateKey(),
  monthKey: getBogotaMonthKey(),
  tier1FreeCalls: 0,
  tier2PaidCalls: 0,
  paidBudgetBlockedCount: 0,
  alertEmittedForDate: "",
  dailyCostCop: 0,
  monthlyCostCop: 0,
  monthlyPaidCalls: 0,
  perUserPaidCalls: new Map<string, number>(),
  budgetHydratedFromDb: false,
};

function ensureTelemetryDateWindow(): void {
  const today = getBogotaDateKey();
  const currentMonth = getBogotaMonthKey();
  if (usageTelemetry.monthKey !== currentMonth) {
    usageTelemetry.monthKey = currentMonth;
    usageTelemetry.monthlyCostCop = 0;
    usageTelemetry.monthlyPaidCalls = 0;
  }
  if (usageTelemetry.dateKey !== today) {
    usageTelemetry.dateKey = today;
    usageTelemetry.tier1FreeCalls = 0;
    usageTelemetry.tier2PaidCalls = 0;
    usageTelemetry.paidBudgetBlockedCount = 0;
    usageTelemetry.alertEmittedForDate = "";
    usageTelemetry.dailyCostCop = 0;
    usageTelemetry.perUserPaidCalls.clear();
  }
}

export function evaluatePaidBudgetAvailability(userId?: string): {
  allowed: boolean;
  reason?: ActiveKeyResult["paidFailoverBlockedReason"];
} {
  ensureTelemetryDateWindow();
  const cap = getPaidDailyCap();
  const dailyCapCop = getPaidDailyCapCop();
  const monthlyCapCop = getPaidMonthlyCapCop();
  const userCap = getPaidUserDailyCap();

  if (isFreeOnlyMode() || cap <= 0 || dailyCapCop <= 0 || monthlyCapCop <= 0) {
    return { allowed: false, reason: "daily_budget_exhausted" };
  }
  if (usageTelemetry.tier2PaidCalls >= cap || usageTelemetry.dailyCostCop >= dailyCapCop) {
    return { allowed: false, reason: "daily_budget_exhausted" };
  }
  if (usageTelemetry.monthlyCostCop >= monthlyCapCop) {
    return { allowed: false, reason: "monthly_budget_exhausted" };
  }
  if (userId) {
    const normUser = String(userId).trim();
    if (normUser && userCap > 0 && (usageTelemetry.perUserPaidCalls.get(normUser) || 0) >= userCap) {
      return { allowed: false, reason: "user_daily_cap_exhausted" };
    }
  }
  return { allowed: true };
}

export function isPaidBudgetAvailable(userId?: string): boolean {
  return evaluatePaidBudgetAvailability(userId).allowed;
}

export async function persistLlmBudgetToDb(options?: {
  store?: { set: (key: string, val: any) => Promise<void> };
}): Promise<void> {
  ensureTelemetryDateWindow();
  const dayKey = `gemini_budget_day:${usageTelemetry.dateKey}`;
  const monthKey = `gemini_budget_month:${usageTelemetry.monthKey}`;
  const dayPayload = {
    dateKey: usageTelemetry.dateKey,
    tier1FreeCalls: usageTelemetry.tier1FreeCalls,
    tier2PaidCalls: usageTelemetry.tier2PaidCalls,
    dailyCostCop: usageTelemetry.dailyCostCop,
    updatedAt: Date.now(),
  };
  const monthPayload = {
    monthKey: usageTelemetry.monthKey,
    monthlyPaidCalls: usageTelemetry.monthlyPaidCalls,
    monthlyCostCop: usageTelemetry.monthlyCostCop,
    updatedAt: Date.now(),
  };

  try {
    if (options?.store) {
      await options.store.set(dayKey, dayPayload);
      await options.store.set(monthKey, monthPayload);
      return;
    }
    if (isTestEnvironment()) return;
    const db = await getDb();
    if (!db) return;
    for (const [jid, payload] of [
      [dayKey, dayPayload],
      [monthKey, monthPayload],
    ] as const) {
      await db
        .insert(pendingSessions)
        .values({
          jid,
          sessionData: payload as any,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: pendingSessions.jid,
          set: {
            sessionData: payload as any,
            updatedAt: new Date(),
          },
        });
    }
  } catch (err: any) {
    console.warn("[JanIA-GeminiManager] Error persistiendo presupuesto Gemini en BD:", err?.message || err);
  }
}

export async function hydrateLlmBudgetFromDb(options?: {
  store?: { get: (key: string) => Promise<any> };
}): Promise<void> {
  ensureTelemetryDateWindow();
  const dayKey = `gemini_budget_day:${usageTelemetry.dateKey}`;
  const monthKey = `gemini_budget_month:${usageTelemetry.monthKey}`;

  try {
    let dayData: any = null;
    let monthData: any = null;
    if (options?.store) {
      dayData = await options.store.get(dayKey);
      monthData = await options.store.get(monthKey);
    } else {
      if (isTestEnvironment()) return;
      const db = await getDb();
      if (!db) return;
      const [dayRows, monthRows] = await Promise.all([
        db
          .select({ sessionData: pendingSessions.sessionData })
          .from(pendingSessions)
          .where(eq(pendingSessions.jid, dayKey))
          .limit(1),
        db
          .select({ sessionData: pendingSessions.sessionData })
          .from(pendingSessions)
          .where(eq(pendingSessions.jid, monthKey))
          .limit(1),
      ]);
      dayData = dayRows[0]?.sessionData ?? null;
      monthData = monthRows[0]?.sessionData ?? null;
    }

    if (dayData && typeof dayData === "object") {
      if (Number.isFinite(Number(dayData.tier1FreeCalls))) {
        usageTelemetry.tier1FreeCalls = Math.max(usageTelemetry.tier1FreeCalls, Number(dayData.tier1FreeCalls));
      }
      if (Number.isFinite(Number(dayData.tier2PaidCalls))) {
        usageTelemetry.tier2PaidCalls = Math.max(usageTelemetry.tier2PaidCalls, Number(dayData.tier2PaidCalls));
      }
      if (Number.isFinite(Number(dayData.dailyCostCop))) {
        usageTelemetry.dailyCostCop = Math.max(usageTelemetry.dailyCostCop, Number(dayData.dailyCostCop));
      }
    }

    if (monthData && typeof monthData === "object") {
      if (Number.isFinite(Number(monthData.monthlyPaidCalls))) {
        usageTelemetry.monthlyPaidCalls = Math.max(usageTelemetry.monthlyPaidCalls, Number(monthData.monthlyPaidCalls));
      }
      if (Number.isFinite(Number(monthData.monthlyCostCop))) {
        usageTelemetry.monthlyCostCop = Math.max(usageTelemetry.monthlyCostCop, Number(monthData.monthlyCostCop));
      }
    }

    usageTelemetry.budgetHydratedFromDb = true;
  } catch (err: any) {
    console.warn("[JanIA-GeminiManager] Error hidratando presupuesto Gemini desde BD:", err?.message || err);
  }
}

export function recordLlmUsage(isPaid: boolean, meta?: LlmUsageCostMeta): number {
  ensureTelemetryDateWindow();
  if (!isPaid) {
    usageTelemetry.tier1FreeCalls += 1;
    return 0;
  }
  const costCop = estimateGeminiCallCostCop(meta);
  usageTelemetry.tier2PaidCalls += 1;
  usageTelemetry.monthlyPaidCalls += 1;
  usageTelemetry.dailyCostCop = Math.round((usageTelemetry.dailyCostCop + costCop) * 100) / 100;
  usageTelemetry.monthlyCostCop = Math.round((usageTelemetry.monthlyCostCop + costCop) * 100) / 100;

  if (meta?.userId) {
    const normUser = String(meta.userId).trim();
    if (normUser) {
      usageTelemetry.perUserPaidCalls.set(normUser, (usageTelemetry.perUserPaidCalls.get(normUser) || 0) + 1);
    }
  }

  const cap = getPaidDailyCap();
  const threshold = getPaidAlertThreshold(cap);
  const dailyCapCop = getPaidDailyCapCop();
  const monthlyCapCop = getPaidMonthlyCapCop();
  const dailyCostThresholdReached = dailyCapCop > 0 && usageTelemetry.dailyCostCop >= dailyCapCop * 0.7;
  const monthlyCostThresholdReached = monthlyCapCop > 0 && usageTelemetry.monthlyCostCop >= monthlyCapCop * 0.7;
  const callsThresholdReached = threshold > 0 && usageTelemetry.tier2PaidCalls >= threshold;

  if (
    (callsThresholdReached || dailyCostThresholdReached || monthlyCostThresholdReached) &&
    usageTelemetry.alertEmittedForDate !== usageTelemetry.dateKey
  ) {
    usageTelemetry.alertEmittedForDate = usageTelemetry.dateKey;
    console.warn(
      `[JanIA-GeminiManager] ⚠️ ALERTA PRESUPUESTO PAGO: ${usageTelemetry.tier2PaidCalls}/${cap} llamadas | $${usageTelemetry.dailyCostCop}/${dailyCapCop} COP hoy | $${usageTelemetry.monthlyCostCop}/${monthlyCapCop} COP mes (${usageTelemetry.dateKey}).`
    );
  }
  if (!isTestEnvironment()) {
    void persistLlmBudgetToDb();
    if (callsThresholdReached || dailyCostThresholdReached || monthlyCostThresholdReached) {
      void import("./telemetryAndAlertsService")
        .then((m) => m.evaluateAndDispatchCostAlerts())
        .catch(() => {});
    }
  }
  return costCop;
}

export function getLlmUsageStats(): LlmUsageStats {
  ensureTelemetryDateWindow();
  const cap = getPaidDailyCap();
  return {
    dateKey: usageTelemetry.dateKey,
    monthKey: usageTelemetry.monthKey,
    tier1FreeCalls: usageTelemetry.tier1FreeCalls,
    tier2PaidCalls: usageTelemetry.tier2PaidCalls,
    paidBudgetBlockedCount: usageTelemetry.paidBudgetBlockedCount,
    paidDailyCap: cap,
    paidAlertThreshold: getPaidAlertThreshold(cap),
    paidBudgetRemaining: Math.max(0, cap - usageTelemetry.tier2PaidCalls),
    dailyCostCop: usageTelemetry.dailyCostCop,
    paidDailyCapCop: getPaidDailyCapCop(),
    monthlyCostCop: usageTelemetry.monthlyCostCop,
    paidMonthlyCapCop: getPaidMonthlyCapCop(),
    monthlyPaidCalls: usageTelemetry.monthlyPaidCalls,
    paidUserDailyCap: getPaidUserDailyCap(),
    budgetHydratedFromDb: usageTelemetry.budgetHydratedFromDb,
    freeOnlyMode: isFreeOnlyMode(),
  };
}

export function resetLlmUsageStatsForTests(): void {
  usageTelemetry = {
    dateKey: getBogotaDateKey(),
    monthKey: getBogotaMonthKey(),
    tier1FreeCalls: 0,
    tier2PaidCalls: 0,
    paidBudgetBlockedCount: 0,
    alertEmittedForDate: "",
    dailyCostCop: 0,
    monthlyCostCop: 0,
    monthlyPaidCalls: 0,
    perUserPaidCalls: new Map<string, number>(),
    budgetHydratedFromDb: false,
  };
}

/**
 * Sanitiza cualquier valor de clave eliminando comillas envolventes o espacios accidentales.
 */
export function sanitizeKey(k: string = ""): string {
  if (!k) return "";
  return k.replace(/^["']|["']$/g, "").trim();
}

/**
 * Detecta si el entorno actual corresponde a la ejecución de pruebas automatizadas.
 */
export function isTestEnvironment(): boolean {
  return (
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true" ||
    typeof process.env.VITEST_WORKER_ID !== "undefined"
  );
}

/**
 * Determina si una clave específica corresponde a la clave de pago de Google Cloud Billing.
 */
export function isPaidKey(k: string): boolean {
  if (!k) return false;
  const clean = sanitizeKey(k);
  if (!clean) return false;

  // 1. Clave explícitamente configurada en GEMINI_PAID_KEY
  const envPaid = sanitizeKey(process.env.GEMINI_PAID_KEY || "");
  if (envPaid && clean === envPaid) return true;

  // 2. Firma oficial de la clave de pago Vecy APP Google Cloud Billing
  if (clean.startsWith("AQ.Ab8RN6Kik") && clean.endsWith("c7ePwg")) return true;

  return false;
}

/**
 * Retorna la clave de pago (Nivel 2) si está configurada y el entorno no es de pruebas.
 * En entorno de pruebas (npm test / NODE_ENV=test) SIEMPRE retorna null.
 */
export function getPaidKey(): string | null {
  // Blindaje inmutable: Vetada y anulada al 100% en pruebas
  if (isTestEnvironment()) {
    return null;
  }

  const explicitPaid = sanitizeKey(process.env.GEMINI_PAID_KEY || "");
  if (explicitPaid) return explicitPaid;

  // Fallback a clave conocida de Google Cloud Billing si está en GEMINI_API_KEY o GEMINI_API_KEY_1
  const key1 = sanitizeKey(process.env.GEMINI_API_KEY_1 || process.env.GEMINI_API_KEY || "");
  if (key1 && isPaidKey(key1)) return key1;

  // Fallback en lista GEMINI_API_KEYS
  const multi = (process.env.GEMINI_API_KEYS || "").split(",").map(sanitizeKey).filter(Boolean);
  const found = multi.find(k => isPaidKey(k));
  if (found) return found;

  return null;
}

/**
 * Retorna exclusivamente el pool de claves gratuitas (Nivel 1).
 * Garantiza que NINGUNA clave de pago forme parte de esta lista.
 */
export function getFreeKeys(): string[] {
  const keysSet = new Set<string>();

  // 1. Claves explícitas en GEMINI_FREE_KEYS
  const freeMulti = (process.env.GEMINI_FREE_KEYS || "").split(",").map(sanitizeKey).filter(Boolean);
  freeMulti.forEach(k => {
    if (!isPaidKey(k)) keysSet.add(k);
  });

  // 2. Claves individuales GEMINI_FREE_KEY_1..10
  for (let i = 1; i <= 10; i++) {
    const k = sanitizeKey(process.env[`GEMINI_FREE_KEY_${i}`] || "");
    if (k && !isPaidKey(k)) keysSet.add(k);
  }

  // 3. Claves numeradas tradicionales GEMINI_API_KEY_2..10 (las claves 2..5 son gratuitas en producción)
  for (let i = 2; i <= 10; i++) {
    const k = sanitizeKey(process.env[`GEMINI_API_KEY_${i}`] || "");
    if (k && !isPaidKey(k)) keysSet.add(k);
  }

  // 4. Claves desde GEMINI_API_KEYS que no correspondan a la clave de pago
  const allMulti = (process.env.GEMINI_API_KEYS || "").split(",").map(sanitizeKey).filter(Boolean);
  allMulti.forEach(k => {
    if (!isPaidKey(k)) keysSet.add(k);
  });

  // 5. Clave de respaldo GEMINI_BACKUP_KEY si no es de pago
  if (process.env.GEMINI_BACKUP_KEY) {
    const k = sanitizeKey(process.env.GEMINI_BACKUP_KEY);
    if (k && !isPaidKey(k)) keysSet.add(k);
  }

  // 6. GEMINI_API_KEY_1 o GEMINI_API_KEY únicamente si NO es de pago
  if (process.env.GEMINI_API_KEY_1) {
    const k = sanitizeKey(process.env.GEMINI_API_KEY_1);
    if (k && !isPaidKey(k)) keysSet.add(k);
  }
  if (process.env.GEMINI_API_KEY) {
    const k = sanitizeKey(process.env.GEMINI_API_KEY);
    if (k && !isPaidKey(k)) keysSet.add(k);
  }

  return Array.from(keysSet);
}

/**
 * Barrera estricta de seguridad: Lanza una excepción si se intenta invocar la clave de pago en tests.
 */
export function assertKeyAllowedForExecution(key: string): void {
  if (isTestEnvironment() && isPaidKey(key)) {
    throw new Error("🚨 [SEGURIDAD TEST]: Intento de invocar la clave de pago GEMINI_PAID_KEY en entorno de pruebas bloqueado estrictamente.");
  }
}

/**
 * Registra un periodo de enfriamiento (cooldown) para una clave tras un error 429, 503 o saturación.
 * Si se especifica `model`, el enfriamiento aplica únicamente al par `(clave, modelo)` para no bloquear otros modelos sanos.
 */
export function markKeyCooldown(
  key: string,
  seconds: number = 60,
  reason: string = "Rate Limit (429)",
  model?: string
): void {
  const clean = sanitizeKey(key);
  if (!clean) return;
  const expiresAt = Date.now() + seconds * 1000;
  if (model) {
    keyModelCooldowns.set(getKeyModelCooldownKey(clean, model), expiresAt);
  } else {
    keyCooldowns.set(clean, expiresAt);
  }
  const isPaid = isPaidKey(clean);
  const keyLabel = isPaid ? "Nivel 2 Pago 🚨" : "Nivel 1 Gratis";
  const modelTag = model ? ` [${model}]` : "";
  console.warn(`[JanIA-GeminiManager] 🛡️ Clave Gemini ${keyLabel}${modelTag} (...${clean.slice(-6)}) en cooldown por ${seconds}s debido a ${reason}.`);
}

/**
 * Verifica si una clave (u opcionalmente el par clave + modelo) se encuentra actualmente en periodo de enfriamiento.
 */
export function isKeyInCooldown(key: string, model?: string): boolean {
  const clean = sanitizeKey(key);
  if (!clean) return false;
  const now = Date.now();
  const globalCd = keyCooldowns.get(clean) || 0;
  if (now < globalCd) return true;
  if (model) {
    const modelCd = keyModelCooldowns.get(getKeyModelCooldownKey(clean, model)) || 0;
    if (now < modelCd) return true;
  }
  return false;
}

/**
 * Limpia el estado de cooldowns en memoria (útil para pruebas unitarias).
 */
export function clearAllCooldowns(): void {
  keyCooldowns.clear();
  keyModelCooldowns.clear();
}

export function getNextFreeKey(model?: string): { key: string; index: number } | null {
  const freeKeys = getFreeKeys();
  if (freeKeys.length === 0) return null;

  const availableFree: { key: string; index: number }[] = [];
  for (let i = 0; i < freeKeys.length; i++) {
    const k = freeKeys[i];
    if (!isKeyInCooldown(k, model)) {
      availableFree.push({ key: k, index: i + 1 });
    }
  }
  if (availableFree.length === 0) return null;

  const chosen = availableFree[roundRobinFreeIndex % availableFree.length];
  roundRobinFreeIndex = (roundRobinFreeIndex + 1) % availableFree.length;
  return chosen;
}

/**
 * Obtiene la siguiente clave activa respetando la jerarquía Nivel 1 -> Nivel 2 -> Retorno Automático.
 */
export function getActiveKey(options?: GetActiveKeyOptions): ActiveKeyResult {
  const freeKeys = getFreeKeys();
  const allowPaidFailover = options?.allowPaidFailover !== false;
  const model = options?.model;

  // NIVEL 1 (Prioridad 100% Gratuita): Rotación Round-Robin entre claves gratuitas activas
  const chosenFree = getNextFreeKey(model);
  if (chosenFree) {
    return {
      key: chosenFree.key,
      isPaid: false,
      tier: 1,
      index: chosenFree.index
    };
  }

  // Si todas las claves gratuitas están en cooldown (429 simultáneo en las 4):
  if (isTestEnvironment()) {
    throw new Error("🚨 [SEGURIDAD TEST]: Todas las claves gratuitas están en cooldown y la clave de pago GEMINI_PAID_KEY está estrictamente vetada en entorno de pruebas.");
  }

  // NIVEL 2 (Respaldo de Emergencia de Pago en Producción — con gobernanza financiera COP/usuario):
  const paidKey = getPaidKey();
  let blockedReason: ActiveKeyResult["paidFailoverBlockedReason"];
  if (paidKey) {
    const budgetEval = evaluatePaidBudgetAvailability(options?.userId);
    if (!allowPaidFailover) {
      ensureTelemetryDateWindow();
      usageTelemetry.paidBudgetBlockedCount += 1;
      blockedReason = "policy_disallowed";
    } else if (!budgetEval.allowed) {
      ensureTelemetryDateWindow();
      usageTelemetry.paidBudgetBlockedCount += 1;
      blockedReason = budgetEval.reason || "daily_budget_exhausted";
      console.warn(
        `[JanIA-GeminiManager] 🛡️ Presupuesto pago bloqueado (${blockedReason}): ${usageTelemetry.tier2PaidCalls}/${getPaidDailyCap()} llamadas | $${usageTelemetry.dailyCostCop}/${getPaidDailyCapCop()} COP hoy | $${usageTelemetry.monthlyCostCop}/${getPaidMonthlyCapCop()} COP mes.`
      );
    } else {
      if (!isKeyInCooldown(paidKey, model)) {
        console.warn("[JanIA-GeminiManager] 🚨 Nivel 2 de Emergencia: Todas las claves gratuitas (4/4) en cooldown. Activando GEMINI_PAID_KEY como respaldo...");
        return {
          key: paidKey,
          isPaid: true,
          tier: 2,
          index: 99
        };
      }
    }
  }

  // Retorno Automático / Rotación circular continua entre las claves gratuitas cuando todo está saturado
  if (freeKeys.length === 0) {
    throw new Error("No hay ninguna clave de Gemini configurada en el entorno.");
  }

  const chosenFallbackIdx = roundRobinFreeIndex % freeKeys.length;
  roundRobinFreeIndex = (roundRobinFreeIndex + 1) % freeKeys.length;
  const bestKey = freeKeys[chosenFallbackIdx];
  const bestIdx = chosenFallbackIdx + 1;

  return {
    key: bestKey,
    isPaid: false,
    tier: 1,
    index: bestIdx,
    ...(blockedReason ? { paidFailoverBlockedReason: blockedReason } : {})
  };
}

/**
 * Retorna todas las claves disponibles (gratuitas y, si aplica en producción, la de pago).
 */
export function getAllAvailableKeys(): string[] {
  const free = getFreeKeys();
  const paid = getPaidKey();
  return paid ? [...free, paid] : free;
}

/**
 * Gestor singleton centralizado.
 */
export const geminiKeyManager = {
  sanitizeKey,
  isTestEnvironment,
  isPaidKey,
  getPaidKey,
  getFreeKeys,
  getNextFreeKey,
  assertKeyAllowedForExecution,
  markKeyCooldown,
  isKeyInCooldown,
  clearAllCooldowns,
  getActiveKey,
  getAllAvailableKeys,
  isPaidBudgetAvailable,
  evaluatePaidBudgetAvailability,
  estimateGeminiCallCostCop,
  getPaidDailyCapCop,
  getPaidMonthlyCapCop,
  getPaidUserDailyCap,
  hydrateLlmBudgetFromDb,
  persistLlmBudgetToDb,
  recordLlmUsage,
  getLlmUsageStats,
  resetLlmUsageStatsForTests
};
