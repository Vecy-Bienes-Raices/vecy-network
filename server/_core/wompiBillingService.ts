import crypto from "crypto";
import { and, desc, eq, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import nodemailer from "nodemailer";
import { ENV } from "./env";
import { getDb } from "../db";
import {
  agencies,
  paymentTransactions,
  userSubscriptions,
  users,
} from "../../drizzle/schema";
import {
  getAddonByCode,
  getPlanByCode,
  getUserEffectiveEntitlements,
  grantUserAddonCredit,
  MAX_MONTHLY_PLAN_PRICE_COP,
  type PlanAddonDefinition,
  type PlanCode,
  type SubscriptionPlanDefinition,
} from "./planEntitlements";

export interface WompiIntegrityInput {
  reference: string;
  amountInCents: number;
  currency?: string;
  expirationTime?: string;
  integritySecret: string;
}

export function generatePaymentReference(
  userId: number,
  planCode: string,
  billingCycle: "monthly" | "annual" = "monthly",
): string {
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `VECY-${userId}-${planCode.toUpperCase()}-${billingCycle === "annual" ? "A" : "M"}-${Date.now()}-${rand}`;
}

export function computeWompiIntegritySignature(input: WompiIntegrityInput): string {
  const currency = input.currency || "COP";
  const exp = input.expirationTime || "";
  const raw = `${input.reference}${input.amountInCents}${currency}${exp}${input.integritySecret}`;
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

function getNestedValue(obj: unknown, dottedPath: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const parts = dottedPath.split(".");
  let current: any = obj;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[part];
  }
  return current;
}

export function computeWompiWebhookChecksum(
  payload: Record<string, any>,
  eventsSecret: string,
): string | null {
  const sig = payload?.signature;
  const properties: unknown = sig?.properties;
  const timestamp = payload?.timestamp;
  if (!Array.isArray(properties) || properties.length === 0 || timestamp == null) {
    return null;
  }

  let concatenated = "";
  for (const prop of properties) {
    if (typeof prop !== "string") return null;
    const val = getNestedValue(payload.data, prop);
    if (val === undefined || val === null) {
      return null;
    }
    concatenated += String(val);
  }
  concatenated += String(timestamp);
  concatenated += eventsSecret;
  return crypto.createHash("sha256").update(concatenated, "utf8").digest("hex");
}

export function verifyWompiWebhookSignature(params: {
  payload: Record<string, any>;
  headerChecksum?: string;
  eventsSecret?: string;
}): { valid: boolean; reason?: string } {
  const secret = (params.eventsSecret ?? ENV.wompiEventsSecret ?? "").trim();
  if (!secret) {
    return { valid: false, reason: "WOMPI_EVENTS_SECRET no configurado" };
  }

  const providedChecksum = String(
    params.headerChecksum || params.payload?.signature?.checksum || "",
  )
    .trim()
    .toLowerCase();

  if (!providedChecksum) {
    return { valid: false, reason: "Checksum de evento Wompi ausente" };
  }

  const expectedChecksum = computeWompiWebhookChecksum(params.payload, secret);
  if (!expectedChecksum) {
    return { valid: false, reason: "Payload sin propiedades/timestamp de firma Wompi" };
  }

  const expectedBuf = Buffer.from(expectedChecksum, "utf8");
  const providedBuf = Buffer.from(providedChecksum, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return { valid: false, reason: "Longitud de checksum inválida" };
  }

  const match = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return match ? { valid: true } : { valid: false, reason: "Firma criptográfica Wompi inválida" };
}

export interface WompiGatewayConfigStatus {
  configured: boolean;
  mode: "production" | "sandbox" | "unconfigured";
  apiBaseUrl: string;
  webhookUrl: string;
  hasPublicKey: boolean;
  hasPrivateKey: boolean;
  hasEventsSecret: boolean;
  hasIntegritySecret: boolean;
  keysConsistent: boolean;
  warnings: string[];
}

export function getWompiGatewayConfigStatus(envOverride?: {
  publicKey?: string;
  privateKey?: string;
  eventsSecret?: string;
  integritySecret?: string;
  sandbox?: boolean;
  publicBaseUrl?: string;
}): WompiGatewayConfigStatus {
  const pub = (envOverride?.publicKey ?? ENV.wompiPublicKey ?? "").trim();
  const prv = (envOverride?.privateKey ?? ENV.wompiPrivateKey ?? "").trim();
  const evt = (envOverride?.eventsSecret ?? ENV.wompiEventsSecret ?? "").trim();
  const intg = (envOverride?.integritySecret ?? ENV.wompiIntegritySecret ?? "").trim();
  const baseUrl = (envOverride?.publicBaseUrl ?? ENV.publicBaseUrl ?? "https://vecygroup.com").replace(/\/$/, "");

  const hasPublicKey = pub.length > 0;
  const hasPrivateKey = prv.length > 0;
  const hasEventsSecret = evt.length > 0;
  const hasIntegritySecret = intg.length > 0;

  let mode: "production" | "sandbox" | "unconfigured" = "unconfigured";
  if (pub.startsWith("pub_prod_")) mode = "production";
  else if (pub.startsWith("pub_test_")) mode = "sandbox";
  else if (hasPublicKey) mode = (envOverride?.sandbox ?? ENV.wompiSandbox) ? "sandbox" : "production";

  const warnings: string[] = [];
  let keysConsistent = true;

  if (mode === "production") {
    if (prv.startsWith("prv_test_")) {
      keysConsistent = false;
      warnings.push("WOMPI_PRIVATE_KEY corresponde a sandbox mientras WOMPI_PUBLIC_KEY es de producción.");
    }
    if (evt.startsWith("test_events_")) {
      keysConsistent = false;
      warnings.push("WOMPI_EVENTS_SECRET corresponde a sandbox mientras WOMPI_PUBLIC_KEY es de producción.");
    }
    if (intg.startsWith("test_integrity_")) {
      keysConsistent = false;
      warnings.push("WOMPI_INTEGRITY_SECRET corresponde a sandbox mientras WOMPI_PUBLIC_KEY es de producción.");
    }
  } else if (mode === "sandbox") {
    if (prv.startsWith("prv_prod_")) {
      keysConsistent = false;
      warnings.push("WOMPI_PRIVATE_KEY corresponde a producción mientras WOMPI_PUBLIC_KEY es de sandbox.");
    }
    if (evt.startsWith("prod_events_")) {
      keysConsistent = false;
      warnings.push("WOMPI_EVENTS_SECRET corresponde a producción mientras WOMPI_PUBLIC_KEY es de sandbox.");
    }
    if (intg.startsWith("prod_integrity_")) {
      keysConsistent = false;
      warnings.push("WOMPI_INTEGRITY_SECRET corresponde a producción mientras WOMPI_PUBLIC_KEY es de sandbox.");
    }
  }

  if (!hasPublicKey) warnings.push("Falta configurar WOMPI_PUBLIC_KEY.");
  if (!hasIntegritySecret) warnings.push("Falta configurar WOMPI_INTEGRITY_SECRET.");
  if (!hasEventsSecret) warnings.push("Falta configurar WOMPI_EVENTS_SECRET para validar webhooks.");
  if (!hasPrivateKey) warnings.push("Falta configurar WOMPI_PRIVATE_KEY para reconciliación activa.");

  const apiBaseUrl =
    mode === "production"
      ? "https://production.wompi.co/v1"
      : "https://sandbox.wompi.co/v1";

  return {
    configured: hasPublicKey && hasIntegritySecret,
    mode,
    apiBaseUrl,
    webhookUrl: `${baseUrl}/api/webhooks/wompi`,
    hasPublicKey,
    hasPrivateKey,
    hasEventsSecret,
    hasIntegritySecret,
    keysConsistent,
    warnings,
  };
}

export interface CheckoutSessionResult {
  activatedImmediately: boolean;
  isSandbox: boolean;
  wompiConfigured: boolean;
  provider: "wompi";
  plan: SubscriptionPlanDefinition;
  billingCycle: "monthly" | "annual";
  reference: string;
  amountCop: number;
  amountInCents: number;
  currency: "COP";
  checkoutUrl: string | null;
  widgetParams: {
    publicKey: string;
    currency: "COP";
    amountInCents: number;
    reference: string;
    signatureIntegrity: string;
    redirectUrl: string;
    customerEmail?: string;
    customerFullName?: string;
  } | null;
}

export async function activateUserSubscriptionPlan(params: {
  userId: number;
  planCode: PlanCode;
  billingCycle: "monthly" | "annual";
  priceCop: number;
  provider?: string;
  providerSubscriptionId?: string | null;
}): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;

  const now = new Date();
  const durationDays = params.billingCycle === "annual" ? 365 : 30;
  const periodEnd = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

  // Cerrar suscripciones activas previas de forma aditiva manteniendo histórico
  await db
    .update(userSubscriptions)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(userSubscriptions.userId, params.userId), eq(userSubscriptions.status, "active")));

  const [ownedAgency] = await db
    .select({ id: agencies.id })
    .from(agencies)
    .where(eq(agencies.ownerUserId, params.userId))
    .limit(1);

  const [insertedSub] = await db
    .insert(userSubscriptions)
    .values({
      userId: params.userId,
      agencyId: ownedAgency?.id ?? null,
      planCode: params.planCode,
      status: "active",
      billingCycle: params.billingCycle,
      priceCop: params.priceCop,
      provider: params.provider || "wompi",
      providerSubscriptionId: params.providerSubscriptionId ?? null,
      currentPeriodStart: now,
      currentPeriodEnd: params.planCode === "free" ? null : periodEnd,
      cancelAtPeriodEnd: false,
    })
    .returning({ id: userSubscriptions.id });

  await db
    .update(users)
    .set({
      planCode: params.planCode,
      subscriptionStatus: "active",
      defaultAgencyId: ownedAgency?.id ?? undefined,
      updatedAt: now,
    })
    .where(eq(users.id, params.userId));

  if (ownedAgency?.id) {
    await db
      .update(agencies)
      .set({ planCode: params.planCode, updatedAt: now })
      .where(eq(agencies.id, ownedAgency.id));
  }

  return insertedSub?.id ?? null;
}

export async function createWompiCheckoutSession(params: {
  userId: number;
  email?: string | null;
  name?: string | null;
  planCode: PlanCode;
  billingCycle: "monthly" | "annual";
  redirectPath?: string;
}): Promise<CheckoutSessionResult> {
  const plan = await getPlanByCode(params.planCode);
  if (plan.monthlyPriceCop > MAX_MONTHLY_PLAN_PRICE_COP) {
    throw new Error(`Plan ${plan.code} excede el tope máximo de $200.000 COP/mes`);
  }

  const amountCop =
    params.billingCycle === "annual" ? plan.annualPriceCop : plan.monthlyPriceCop;
  const amountInCents = Math.round(amountCop * 100);
  const reference = generatePaymentReference(params.userId, plan.code, params.billingCycle);

  const gatewayStatus = getWompiGatewayConfigStatus();
  const isSandboxMode = gatewayStatus.mode === "sandbox" || (gatewayStatus.mode === "unconfigured" && ENV.wompiSandbox);

  if (plan.code === "free" || amountInCents <= 0) {
    await activateUserSubscriptionPlan({
      userId: params.userId,
      planCode: "free",
      billingCycle: params.billingCycle,
      priceCop: 0,
      provider: "vecy_free",
    });
    return {
      activatedImmediately: true,
      isSandbox: isSandboxMode,
      wompiConfigured: gatewayStatus.configured,
      provider: "wompi",
      plan,
      billingCycle: params.billingCycle,
      reference,
      amountCop: 0,
      amountInCents: 0,
      currency: "COP",
      checkoutUrl: null,
      widgetParams: null,
    };
  }

  const publicKey = ENV.wompiPublicKey.trim();
  const integritySecret = ENV.wompiIntegritySecret.trim();
  const wompiConfigured = Boolean(publicKey && integritySecret);
  const signatureIntegrity = integritySecret
    ? computeWompiIntegritySignature({
        reference,
        amountInCents,
        currency: "COP",
        integritySecret,
      })
    : "";

  const baseUrl = ENV.publicBaseUrl.replace(/\/$/, "");
  const cleanRedirectPath = params.redirectPath?.startsWith("/") ? params.redirectPath : "/planes";
  const redirectUrl = `${baseUrl}${cleanRedirectPath}?payment_ref=${encodeURIComponent(reference)}`;

  const db = await getDb();
  if (db) {
    await db.insert(paymentTransactions).values({
      userId: params.userId,
      planCode: plan.code,
      provider: "wompi",
      reference,
      amountInCents,
      currency: "COP",
      status: "PENDING",
      integritySignature: signatureIntegrity || null,
    });
  }

  let checkoutUrl: string | null = null;
  if (wompiConfigured) {
    const query = new URLSearchParams({
      "public-key": publicKey,
      currency: "COP",
      "amount-in-cents": String(amountInCents),
      reference,
      "signature:integrity": signatureIntegrity,
      "redirect-url": redirectUrl,
    });
    if (params.email) {
      query.set("customer-data:email", params.email);
    }
    if (params.name) {
      query.set("customer-data:full-name", params.name);
    }
    checkoutUrl = `https://checkout.wompi.co/p/?${query.toString()}`;
  }

  return {
    activatedImmediately: false,
    isSandbox: isSandboxMode,
    wompiConfigured,
    provider: "wompi",
    plan,
    billingCycle: params.billingCycle,
    reference,
    amountCop,
    amountInCents,
    currency: "COP",
    checkoutUrl,
    widgetParams: wompiConfigured
      ? {
          publicKey,
          currency: "COP",
          amountInCents,
          reference,
          signatureIntegrity,
          redirectUrl,
          customerEmail: params.email || undefined,
          customerFullName: params.name || undefined,
        }
      : null,
  };
}

async function applyVerifiedWompiTransactionStatus(params: {
  db: any;
  existingTx: any;
  txStatus: string;
  providerTransactionId: string | null;
  paymentMethodType: string | null;
  rawPayload: Record<string, any>;
  skipActivateCallForTest?: boolean;
}): Promise<{ newStatus: string; alreadyProcessed: boolean; subscriptionId: number | null }> {
  const { db, existingTx, txStatus, providerTransactionId, paymentMethodType, rawPayload } = params;
  const now = new Date();
  let subscriptionId: number | null = existingTx.subscriptionId ?? null;
  const alreadyProcessed = existingTx.status === "APPROVED" && txStatus === "APPROVED";

  if (txStatus === "APPROVED" && existingTx.status !== "APPROVED") {
    if (!params.skipActivateCallForTest) {
      if ((existingTx as any).itemType === "addon" && (existingTx as any).addonCode) {
        await grantUserAddonCredit({
          userId: existingTx.userId,
          addonCode: String((existingTx as any).addonCode),
          paymentReference: existingTx.reference,
        });
        void sendBillingNotificationEmail({
          userId: existingTx.userId,
          subject: `Comprobante de recarga VECY · ${existingTx.reference}`,
          heading: "Tu recarga ya está activa",
          bodyText: `Recibimos tu pago por $${Math.round(existingTx.amountInCents / 100).toLocaleString("es-CO")} COP (referencia ${existingTx.reference}). El saldo adicional ya quedó sumado a tu cuenta.`,
        });
      } else {
        const billingCycle: "monthly" | "annual" = String(existingTx.reference).includes("-A-") ? "annual" : "monthly";
        subscriptionId = await activateUserSubscriptionPlan({
          userId: existingTx.userId,
          planCode: (existingTx.planCode as PlanCode) || "agente_pro",
          billingCycle,
          priceCop: Math.round(existingTx.amountInCents / 100),
          provider: "wompi",
          providerSubscriptionId: providerTransactionId,
        });
        void sendBillingNotificationEmail({
          userId: existingTx.userId,
          subject: `Comprobante de pago VECY · Plan ${existingTx.planCode}`,
          heading: "Tu plan VECY ya está activo",
          bodyText: `Confirmamos tu pago por $${Math.round(existingTx.amountInCents / 100).toLocaleString("es-CO")} COP (referencia ${existingTx.reference}). Ya puedes usar todas las funciones de tu plan desde tu Panel de Agente.`,
        });
      }
    }
  } else if (
    (txStatus === "DECLINED" || txStatus === "ERROR" || txStatus === "VOIDED") &&
    existingTx.status !== "APPROVED" &&
    (existingTx as any).itemType !== "addon"
  ) {
    // Periodo de gracia de 3 días ante cobro fallido (sin borrar datos del usuario)
    const graceEnd = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    await db
      .update(userSubscriptions)
      .set({
        status: "past_due",
        lastPaymentFailedAt: now,
        gracePeriodEndsAt: graceEnd,
        updatedAt: now,
      })
      .where(
        and(
          eq(userSubscriptions.userId, existingTx.userId),
          eq(userSubscriptions.status, "active"),
          ne(userSubscriptions.planCode, "free"),
        ),
      );
    await db
      .update(users)
      .set({ subscriptionStatus: "past_due", updatedAt: now })
      .where(eq(users.id, existingTx.userId));
    void sendBillingNotificationEmail({
      userId: existingTx.userId,
      subject: "Aviso importante sobre tu renovación VECY",
      heading: "No pudimos confirmar tu pago",
      bodyText: `Tu orden ${existingTx.reference} quedó en estado ${txStatus}. Conservas acceso temporal durante 3 días de gracia y tus datos están intactos. Puedes completar el pago en https://vecygroup.com/planes.`,
    });
  }

  await db
    .update(paymentTransactions)
    .set({
      status: txStatus,
      providerTransactionId,
      paymentMethodType,
      subscriptionId,
      rawWebhookPayload: rawPayload,
      paidAt: txStatus === "APPROVED" ? existingTx.paidAt || now : existingTx.paidAt,
      updatedAt: now,
    })
    .where(eq(paymentTransactions.id, existingTx.id));

  return { newStatus: txStatus, alreadyProcessed, subscriptionId };
}

export async function processWompiWebhookEvent(params: {
  payload: Record<string, any>;
  headerChecksum?: string;
}): Promise<{ ok: boolean; statusCode: number; message: string; newStatus?: string }> {
  const sigCheck = verifyWompiWebhookSignature({
    payload: params.payload,
    headerChecksum: params.headerChecksum,
  });

  if (!sigCheck.valid) {
    return { ok: false, statusCode: 401, message: sigCheck.reason || "Firma inválida" };
  }

  const tx = params.payload?.data?.transaction;
  if (!tx || typeof tx !== "object") {
    return { ok: false, statusCode: 400, message: "Evento Wompi sin data.transaction" };
  }

  const reference = String(tx.reference || "").trim();
  const txStatus = String(tx.status || "").trim().toUpperCase();
  const providerTransactionId = tx.id ? String(tx.id) : null;
  const amountInCents = Number(tx.amount_in_cents || 0);
  const currency = String(tx.currency || "COP").toUpperCase();
  const paymentMethodType = tx.payment_method_type ? String(tx.payment_method_type) : null;

  if (!reference || !txStatus) {
    return { ok: false, statusCode: 400, message: "Referencia o estado de transacción faltante" };
  }

  const db = await getDb();
  if (!db) {
    return { ok: false, statusCode: 500, message: "Base de datos no disponible" };
  }

  const [existingTx] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.reference, reference))
    .orderBy(desc(paymentTransactions.id))
    .limit(1);

  if (!existingTx) {
    return { ok: false, statusCode: 404, message: `Transacción no encontrada: ${reference}` };
  }

  if (currency !== "COP" || amountInCents < existingTx.amountInCents) {
    return {
      ok: false,
      statusCode: 400,
      message: "Monto o moneda inconsistente con el checkout registrado",
    };
  }

  await applyVerifiedWompiTransactionStatus({
    db,
    existingTx,
    txStatus,
    providerTransactionId,
    paymentMethodType,
    rawPayload: params.payload,
  });

  return {
    ok: true,
    statusCode: 200,
    message: `Transacción ${reference} actualizada a ${txStatus}`,
    newStatus: txStatus,
  };
}

export async function verifyWompiTransactionAndReconcile(params: {
  userId: number;
  reference?: string | null;
  transactionId?: string | null;
  fetchImpl?: typeof fetch;
  dbOverride?: any;
  envOverride?: Parameters<typeof getWompiGatewayConfigStatus>[0];
  onActivateHook?: (tx: any) => Promise<void>;
}): Promise<{
  found: boolean;
  status: string;
  alreadyProcessed: boolean;
  reference?: string;
  planCode?: string;
  itemType?: string;
  addonCode?: string | null;
  amountCop?: number;
  message: string;
}> {
  const db = params.dbOverride ?? (await getDb());
  if (!db) {
    return {
      found: false,
      status: "ERROR",
      alreadyProcessed: false,
      message: "Servicio de base de datos temporalmente no disponible.",
    };
  }

  const cleanRef = (params.reference || "").trim();
  const cleanTxId = (params.transactionId || "").trim();
  if (!cleanRef && !cleanTxId) {
    return {
      found: false,
      status: "NOT_FOUND",
      alreadyProcessed: false,
      message: "Falta la referencia o el identificador de la transacción.",
    };
  }

  const whereClause = cleanRef
    ? and(eq(paymentTransactions.userId, params.userId), eq(paymentTransactions.reference, cleanRef))
    : and(eq(paymentTransactions.userId, params.userId), eq(paymentTransactions.providerTransactionId, cleanTxId));

  const rows = await db
    .select()
    .from(paymentTransactions)
    .where(whereClause)
    .orderBy(desc(paymentTransactions.id))
    .limit(1);

  const existingTx = rows?.[0];
  if (!existingTx) {
    return {
      found: false,
      status: "NOT_FOUND",
      alreadyProcessed: false,
      message: "No encontramos esa orden de pago en tu cuenta.",
    };
  }

  const amountCop = Math.round(Number(existingTx.amountInCents || 0) / 100);
  if (existingTx.status === "APPROVED") {
    return {
      found: true,
      status: "APPROVED",
      alreadyProcessed: true,
      reference: existingTx.reference,
      planCode: existingTx.planCode,
      itemType: (existingTx as any).itemType || "plan",
      addonCode: (existingTx as any).addonCode ?? null,
      amountCop,
      message: "¡Pago confirmado! Tu plan o recarga ya está activo.",
    };
  }

  const gateway = getWompiGatewayConfigStatus(params.envOverride);
  if (cleanTxId && gateway.configured) {
    const fetchFn = params.fetchImpl ?? fetch;
    const privateKey = (params.envOverride?.privateKey ?? ENV.wompiPrivateKey ?? "").trim();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (privateKey) {
      headers.Authorization = `Bearer ${privateKey}`;
    }

    try {
      const resp = await fetchFn(`${gateway.apiBaseUrl}/transactions/${encodeURIComponent(cleanTxId)}`, {
        method: "GET",
        headers,
      });
      if (resp.ok) {
        const json: any = await resp.json();
        const remoteTx = json?.data;
        if (!remoteTx || typeof remoteTx !== "object") {
          return {
            found: true,
            status: existingTx.status,
            alreadyProcessed: false,
            reference: existingTx.reference,
            planCode: existingTx.planCode,
            itemType: (existingTx as any).itemType || "plan",
            addonCode: (existingTx as any).addonCode ?? null,
            amountCop,
            message: "Tu pago sigue en confirmación bancaria.",
          };
        }

        const remoteRef = String(remoteTx.reference || "").trim();
        const remoteCurrency = String(remoteTx.currency || "").toUpperCase();
        const remoteAmount = Number(remoteTx.amount_in_cents || 0);
        const remoteStatus = String(remoteTx.status || "PENDING").trim().toUpperCase();

        if (
          remoteRef !== existingTx.reference ||
          remoteCurrency !== "COP" ||
          remoteAmount < Number(existingTx.amountInCents)
        ) {
          return {
            found: true,
            status: "MISMATCH",
            alreadyProcessed: false,
            reference: existingTx.reference,
            amountCop,
            message: "Los datos recibidos no coinciden con la orden registrada en tu cuenta.",
          };
        }

        if (params.onActivateHook && remoteStatus === "APPROVED" && existingTx.status !== "APPROVED") {
          await params.onActivateHook(existingTx);
        }

        await applyVerifiedWompiTransactionStatus({
          db,
          existingTx,
          txStatus: remoteStatus,
          providerTransactionId: remoteTx.id ? String(remoteTx.id) : cleanTxId,
          paymentMethodType: remoteTx.payment_method_type ? String(remoteTx.payment_method_type) : null,
          rawPayload: json,
          skipActivateCallForTest: Boolean(params.onActivateHook),
        });

        return {
          found: true,
          status: remoteStatus,
          alreadyProcessed: false,
          reference: existingTx.reference,
          planCode: existingTx.planCode,
          itemType: (existingTx as any).itemType || "plan",
          addonCode: (existingTx as any).addonCode ?? null,
          amountCop,
          message:
            remoteStatus === "APPROVED"
              ? "¡Pago confirmado! Tu plan o recarga ya está activo."
              : remoteStatus === "PENDING"
                ? "Tu pago está en confirmación bancaria. Te avisaremos apenas se apruebe."
                : "El pago no pudo completarse. Puedes intentarlo nuevamente con otro método.",
        };
      }
    } catch (err: any) {
      console.warn("[PAYMENT-VERIFY] No se pudo consultar estado remoto:", err?.message || err);
    }
  }

  return {
    found: true,
    status: existingTx.status,
    alreadyProcessed: false,
    reference: existingTx.reference,
    planCode: existingTx.planCode,
    itemType: (existingTx as any).itemType || "plan",
    addonCode: (existingTx as any).addonCode ?? null,
    amountCop,
    message:
      existingTx.status === "PENDING"
        ? "Tu pago está en confirmación bancaria. Te avisaremos apenas se apruebe."
        : "El pago no pudo completarse. Puedes intentarlo nuevamente con otro método.",
  };
}

export function generateAddonPaymentReference(userId: number, addonCode: string): string {
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `VECY-ADDON-${userId}-${addonCode.toUpperCase()}-${Date.now()}-${rand}`;
}

export async function createAddonCheckoutSession(params: {
  userId: number;
  role?: string;
  email?: string | null;
  name?: string | null;
  addonCode: string;
  redirectPath?: string;
}): Promise<{
  wompiConfigured: boolean;
  isSandbox: boolean;
  addon: PlanAddonDefinition;
  reference: string;
  amountCop: number;
  amountInCents: number;
  currency: "COP";
  checkoutUrl: string | null;
}> {
  const addon = await getAddonByCode(params.addonCode);
  if (!addon || !addon.isActive) {
    throw new Error("Paquete de recarga no disponible.");
  }

  const ent = await getUserEffectiveEntitlements(params.userId, params.role);
  if (!ent.isAdmin && !addon.eligiblePlanCodes.includes(ent.plan.code)) {
    throw new Error(
      `Este paquete aplica únicamente para los planes: ${addon.eligiblePlanCodes.join(", ")}.`,
    );
  }

  const amountCop = addon.priceCop;
  const amountInCents = Math.round(amountCop * 100);
  const reference = generateAddonPaymentReference(params.userId, addon.code);

  const publicKey = ENV.wompiPublicKey.trim();
  const integritySecret = ENV.wompiIntegritySecret.trim();
  const wompiConfigured = Boolean(publicKey && integritySecret);
  const signatureIntegrity = integritySecret
    ? computeWompiIntegritySignature({
        reference,
        amountInCents,
        currency: "COP",
        integritySecret,
      })
    : "";

  const baseUrl = ENV.publicBaseUrl.replace(/\/$/, "");
  const cleanRedirectPath = params.redirectPath?.startsWith("/") ? params.redirectPath : "/planes";
  const redirectUrl = `${baseUrl}${cleanRedirectPath}?addon_ref=${encodeURIComponent(reference)}`;

  const db = await getDb();
  if (db) {
    await db.insert(paymentTransactions).values({
      userId: params.userId,
      planCode: ent.plan.code,
      itemType: "addon",
      addonCode: addon.code,
      provider: "wompi",
      reference,
      amountInCents,
      currency: "COP",
      status: "PENDING",
      integritySignature: signatureIntegrity || null,
    });
  }

  let checkoutUrl: string | null = null;
  if (wompiConfigured) {
    const query = new URLSearchParams({
      "public-key": publicKey,
      currency: "COP",
      "amount-in-cents": String(amountInCents),
      reference,
      "signature:integrity": signatureIntegrity,
      "redirect-url": redirectUrl,
    });
    if (params.email) query.set("customer-data:email", params.email);
    if (params.name) query.set("customer-data:full-name", params.name);
    checkoutUrl = `https://checkout.wompi.co/p/?${query.toString()}`;
  }

  const addonGateway = getWompiGatewayConfigStatus();
  return {
    wompiConfigured,
    isSandbox: addonGateway.mode === "sandbox" || (addonGateway.mode === "unconfigured" && ENV.wompiSandbox),
    addon,
    reference,
    amountCop,
    amountInCents,
    currency: "COP",
    checkoutUrl,
  };
}

async function sendBillingNotificationEmail(params: {
  userId: number;
  subject: string;
  heading: string;
  bodyText: string;
}): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return false;
  const gmailUser = (process.env.GMAIL_USER || "").trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || "").trim();
  if (!gmailUser || !gmailPass) return false;

  try {
    const db = await getDb();
    if (!db) return false;
    const [u] = await db
      .select({ email: users.email, name: users.name })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1);
    if (!u?.email || !u.email.includes("@")) return false;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailPass },
    });
    await transporter.sendMail({
      from: `"VECY Bienes Raíces" <${gmailUser}>`,
      to: u.email,
      subject: params.subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#0c0c0e;color:#f4f4f5;padding:24px;border-radius:12px;border:1px solid #d4af3744"><h2 style="color:#d4af37;margin-top:0">${params.heading}</h2><p>Hola ${u.name || "colega"},</p><p style="line-height:1.6">${params.bodyText}</p><p style="margin-top:20px"><a href="https://vecygroup.com/planes" style="background:#d4af37;color:#000;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Ver mi plan</a></p></div>`,
    });
    return true;
  } catch (err: any) {
    console.warn("[BILLING-EMAIL] No se pudo enviar aviso:", err?.message || err);
    return false;
  }
}

export function evaluateSubscriptionLifecycleAction(sub: {
  planCode: string;
  status: string;
  currentPeriodEnd: Date | string | null;
  gracePeriodEndsAt?: Date | string | null;
  renewalReminderSentAt?: Date | string | null;
}, now: Date = new Date()): "none" | "send_renewal_reminder" | "downgrade_to_free" {
  if (!sub || sub.planCode === "free") return "none";
  const nowMs = now.getTime();
  const periodEndMs = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : null;
  const graceEndMs = sub.gracePeriodEndsAt ? new Date(sub.gracePeriodEndsAt).getTime() : null;

  if (sub.status === "past_due") {
    if (graceEndMs && graceEndMs < nowMs) return "downgrade_to_free";
    return "none";
  }
  if (sub.status === "active" && periodEndMs !== null) {
    if (periodEndMs < nowMs && (!graceEndMs || graceEndMs < nowMs)) {
      return "downgrade_to_free";
    }
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    if (periodEndMs - nowMs <= threeDaysMs && periodEndMs >= nowMs && !sub.renewalReminderSentAt) {
      return "send_renewal_reminder";
    }
  }
  return "none";
}

export async function processSubscriptionLifecycleJobs(now: Date = new Date()): Promise<{
  remindersSent: number;
  downgradedToFree: number;
}> {
  const db = await getDb();
  if (!db) return { remindersSent: 0, downgradedToFree: 0 };

  const candidates = await db
    .select()
    .from(userSubscriptions)
    .where(
      and(
        ne(userSubscriptions.planCode, "free"),
        or(eq(userSubscriptions.status, "active"), eq(userSubscriptions.status, "past_due")),
        or(
          isNotNull(userSubscriptions.currentPeriodEnd),
          isNotNull(userSubscriptions.gracePeriodEndsAt),
        ),
      ),
    );

  let remindersSent = 0;
  let downgradedToFree = 0;

  for (const sub of candidates) {
    const action = evaluateSubscriptionLifecycleAction(sub, now);
    if (action === "send_renewal_reminder") {
      await db
        .update(userSubscriptions)
        .set({ renewalReminderSentAt: now, updatedAt: now })
        .where(eq(userSubscriptions.id, sub.id));
      void sendBillingNotificationEmail({
        userId: sub.userId,
        subject: "Tu plan VECY vence pronto",
        heading: "Recordatorio de renovación",
        bodyText: `Tu plan ${sub.planCode} está próximo a renovarse. Para mantener tu sitio web propio, Agente IA y alertas privadas sin interrupciones, confirma tu renovación en tu cuenta.`,
      });
      remindersSent++;
    } else if (action === "downgrade_to_free") {
      // Descenso limpio al plan gratuito SIN borrar propiedades, requerimientos, leads ni configuración
      await db
        .update(userSubscriptions)
        .set({ status: "expired", updatedAt: now })
        .where(eq(userSubscriptions.id, sub.id));
      await db
        .update(users)
        .set({ planCode: "free", subscriptionStatus: "active", updatedAt: now })
        .where(eq(users.id, sub.userId));
      if (sub.agencyId) {
        await db
          .update(agencies)
          .set({ planCode: "free", updatedAt: now })
          .where(eq(agencies.id, sub.agencyId));
      }
      void sendBillingNotificationEmail({
        userId: sub.userId,
        subject: "Tu cuenta pasó al plan Vecy Semilla (Gratis)",
        heading: "Tus datos siguen intactos",
        bodyText:
          "El ciclo de tu plan pago finalizó y tu cuenta bajó automáticamente a Vecy Semilla (Gratis). Todas tus fichas, clientes y configuraciones se conservan guardadas; puedes reactivar tu plan en cualquier momento.",
      });
      downgradedToFree++;
    }
  }

  return { remindersSent, downgradedToFree };
}

