import axios from "axios";
import { ENV } from "./env";
import { 
  geminiKeyManager, 
  assertKeyAllowedForExecution, 
  markKeyCooldown, 
  getActiveKey, 
  getFreeKeys, 
  getPaidKey, 
  getAllAvailableKeys,
  isTestEnvironment
} from "./geminiKeyManager";

export type LLMProvider = "google" | "anthropic";

/**
 * Gestor Inteligente de Claves y Modelos de Google Gemini (v33.00)
 * - Nivel 1: Pool Round-Robin Activo de 4 Claves Gratuitas ($0 COP)
 * - Nivel 2: Respaldo de Emergencia de Pago 24/7 (GEMINI_PAID_KEY) solo ante 429 simultáneo en las 4 gratuitas
 * - Retorno Automático: Retorna a Nivel 1 tan pronto expira el cooldown de 60s
 * - Blindaje en Tests: Bloqueo inmutable de GEMINI_PAID_KEY en entorno de pruebas
 * - Cascada de Modelos (gemini-3.5-flash-lite -> gemini-flash-lite-latest -> gemini-3.5-flash -> gemini-flash-latest)
 * - Control de Concurrencia y Cola de Pacing para evitar saturar el RPM
 */

// Aliases para retrocompatibilidad
export const getGeminiKeys = getAllAvailableKeys;
export const getActiveRoundRobinKey = getActiveKey;
export const getActiveFailoverKey = getActiveKey;

// Modelos de alto razonamiento cognitivo (serie 3.8 / 3.5 / 3.1 / 4 Carbon verificados con la API de Vecy APP)
export const HIGH_REASONING_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-4-carbon",
  "gemini-3.1-pro-preview",
];

// Modelos mecánicos secundarios para tareas rápidas de bajo cómputo y mínimo consumo de crédito prepago
export const MECHANICAL_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-3.8-flash",
];

// Modelos ordenados por prioridad de fallback ligero (priorizando modelos Flash-Lite gratuitos de baja latencia)
const FALLBACK_MODELS = MECHANICAL_MODELS;

// Modelos ultra-económicos permitidos en Nivel 2 (Rescate Pago): jamás invocar Pro, Carbon ni 3.8-flash con saldo prepago
export const PAID_SAFE_RESCUE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
];

// Caché en memoria con TTL para evitar reintentos repetidos contra modelos retirados (404)
export const UNAVAILABLE_MODEL_TTL_MS = 60 * 60 * 1000;
const unavailableModelsCache = new Map<string, number>();

export function isModelMarkedUnavailable(model: string, now: number = Date.now()): boolean {
  const expiresAt = unavailableModelsCache.get(model);
  if (!expiresAt) return false;
  if (now >= expiresAt) {
    unavailableModelsCache.delete(model);
    return false;
  }
  return true;
}

export function markModelUnavailable(
  model: string,
  ttlMs: number = UNAVAILABLE_MODEL_TTL_MS,
  now: number = Date.now()
): void {
  if (!model) return;
  unavailableModelsCache.set(model, now + Math.max(1000, ttlMs));
}

export function clearUnavailableModelsCache(): void {
  unavailableModelsCache.clear();
}

export function buildModelExecutionOrder(
  baseModels: string[],
  customModel?: string,
  now: number = Date.now()
): string[] {
  const combined = customModel
    ? [customModel, ...baseModels.filter(m => m !== customModel)]
    : [...baseModels];
  const unique = Array.from(new Set(combined.filter(Boolean)));
  const available = unique.filter(m => !isModelMarkedUnavailable(m, now));
  return available.length > 0 ? available : unique;
}

export interface LlmReasoningClassification {
  highReasoning: boolean;
  allowPaidFailover: boolean;
  reason: string;
}

/**
 * Clasificador determinístico ($0 COP) de complejidad cognitiva para gobernanza de Gemini.
 * Evita desperdiciar modelos de alto razonamiento o la clave de pago en saludos o charla simple,
 * pero eleva a modelos con mejor soporte de tool-calling cuando hay intención operativa de herramientas.
 */
export function classifyLlmReasoningComplexity(
  text: string,
  options?: {
    hasImage?: boolean;
    hasPdf?: boolean;
    hasTools?: boolean;
    enableSearch?: boolean;
    forceHighReasoning?: boolean;
  }
): LlmReasoningClassification {
  if (options?.forceHighReasoning) {
    return { highReasoning: true, allowPaidFailover: true, reason: "forced_high_reasoning" };
  }
  if (options?.hasImage || options?.hasPdf) {
    return { highReasoning: true, allowPaidFailover: true, reason: "multimodal_attachment" };
  }
  const normalized = String(text || "").trim();
  const isComplexDomain = /\b(juridic[oa]|legal|ley\s+\d+|c[oó]digo\s+(?:civil|comercio|general)|estatuto\s+tributario|notarial|escritura|contrato|minuta|cl[aá]usula|promesa|tutela|demanda|embargo|sucesi[oó]n|falsa\s+tradici[oó]n|tradici[oó]n\s+y\s+libertad|ctl|estudio\s+de\s+t[ií]tulos|pot|norma\s+urbana|sinupot|ideca|tributari[oa]|ganancia\s+ocasional|retenci[oó]n\s+en\s+la\s+fuente|timbre|hipotec|leasing|cap\s*rate|roi|tasa\s+de\s+inter[eé]s|propiedad\s+horizontal|rph|asamblea|coeficiente|aval[uú]o|peritaje|fiduci|sagrilaft|sarlaft|extinci[oó]n\s+de\s+dominio|comparativo|acm|sondeo\s+de\s+mercado|desenglobe|englobe)\b/i.test(normalized);
  if (isComplexDomain) {
    return { highReasoning: true, allowPaidFailover: true, reason: "complex_domain_query" };
  }
  if (options?.hasTools) {
    const hasOperationalToolIntent = /\b(cat[aá]logo|apartamentos?|aptos?|casas?|locales?|oficinas?|bodegas?|lotes?|fincas?|penthouses?|inmuebles?|disponibles?|mu[eé]strame|qu[eé]\s+(?:tienes|tienen|hay)|busco|necesito|requiero|registrar|publicar|subir|radicar|agendar|agenda|cita|visita|c[eé]dula|antecedentes|adres|eps|nit|rues|empresa|predial|chip|idu|paz\s+y\s+salvo|notar[ií]a|gastos\s+notariales|escritura|liquidar|sondeo|acm|aval[uú]o|cu[aá]nto\s+vale|match|#?[mpr]\d+|minuta|contrato|pdf|flyer|imagen|banner|pot|sinupot|propiedad\s+horizontal|https?:\/\/)\b/i.test(normalized);
    if (hasOperationalToolIntent) {
      return { highReasoning: true, allowPaidFailover: false, reason: "tool_action_intent" };
    }
  }
  if (options?.enableSearch || normalized.length > 260) {
    return { highReasoning: true, allowPaidFailover: false, reason: "long_or_search_query" };
  }
  return { highReasoning: false, allowPaidFailover: false, reason: "lightweight_conversational" };
}

export function selectGeminiModelsForTask(highReasoning: boolean): string[] {
  return highReasoning ? [...HIGH_REASONING_MODELS] : [...MECHANICAL_MODELS];
}

// Semáforo de concurrencia y pacing para no disparar llamadas simultáneas
let lastCallTimestamp = 0;
const MIN_CALL_INTERVAL_MS = 600; // Mínimo 600ms entre llamadas a Google

async function paceRequest() {
  const now = Date.now();
  const elapsed = now - lastCallTimestamp;
  if (elapsed < MIN_CALL_INTERVAL_MS) {
    await new Promise(r => setTimeout(r, MIN_CALL_INTERVAL_MS - elapsed));
  }
  lastCallTimestamp = Date.now();
}

/**
 * Invocación genérica a modelos de IA.
 */
export async function invokeLLM({ 
  messages, 
  responseFormat, 
  provider = "google",
  model,
  highReasoning = false,
  allowPaidFailover,
  userId,
  imageBuffer,
  pdfBuffer,
  pdfMimeType,
  enableSearch = false,
  tools,
  temperature
}: { 
  messages: any[], 
  responseFormat?: any, 
  provider?: LLMProvider,
  model?: string,
  highReasoning?: boolean,
  allowPaidFailover?: boolean,
  userId?: string,
  imageBuffer?: string, 
  pdfBuffer?: string, 
  pdfMimeType?: string, 
  enableSearch?: boolean,
  tools?: any[],
  temperature?: number
}): Promise<{ choices: { message: { content: string; functionCall?: any; modelParts?: any[] } }[] }> {
  if (provider === "anthropic") {
    return await invokeClaude(messages, responseFormat) as any;
  }
  return await invokeGemini(messages, responseFormat, model, imageBuffer, pdfBuffer, pdfMimeType, enableSearch, tools, highReasoning, temperature, allowPaidFailover, userId);
}

export const MAX_AGENT_TOOL_STEPS = 3;

/**
 * Serializa mensajes de conversación (incluyendo turnos multi-herramienta functionCall/functionResponse)
 * al formato exacto `contents` de la API Gemini v1beta.
 */
export function buildGeminiContentsFromMessages(
  userMessages: any[],
  options?: {
    imageBuffer?: string;
    pdfBuffer?: string;
    pdfMimeType?: string;
    flattenToolsToText?: boolean;
    ensureThoughtSignature?: boolean;
  }
): any[] {
  let lastTextUserIdx = -1;
  for (let i = userMessages.length - 1; i >= 0; i--) {
    const msg = userMessages[i];
    if (msg && msg.role !== "assistant" && msg.role !== "tool" && !msg.functionResponse) {
      lastTextUserIdx = i;
      break;
    }
  }

  return userMessages.map((m, idx) => {
    if (options?.flattenToolsToText) {
      if (m && (m.role === "tool" || m.functionResponse)) {
        const rawText =
          typeof m.content === "string" && m.content.trim()
            ? m.content
            : JSON.stringify(m.functionResponse ?? {});
        return {
          role: "user",
          parts: [
            {
              text: `[Resultado de herramienta ${String(m.name || "tool")}]: ${rawText}`,
            },
          ],
        };
      }
      if (m && m.role === "assistant" && (m.functionCall || (Array.isArray(m.modelParts) && m.modelParts.length > 0))) {
        const fnName = m.functionCall?.name || m.modelParts?.find((p: any) => p?.functionCall)?.functionCall?.name || "tool";
        return {
          role: "model",
          parts: [{ text: `[Consulta interna de herramienta: ${String(fnName)}]` }],
        };
      }
    }

    if (m && (m.role === "tool" || m.functionResponse)) {
      const responsePayload =
        m.functionResponse && typeof m.functionResponse === "object"
          ? m.functionResponse
          : { result: m.content ?? "" };
      return {
        role: "user",
        parts: [
          {
            functionResponse: {
              name: String(m.name || "tool"),
              response: responsePayload
            }
          }
        ]
      };
    }

    if (m && m.role === "assistant" && Array.isArray(m.modelParts) && m.modelParts.length > 0) {
      const safeParts = m.modelParts.map((p: any) => {
        if (p && p.functionCall && !p.thoughtSignature && !p.thought_signature && options?.ensureThoughtSignature) {
          return { ...p, thoughtSignature: "skip_thought_signature_validator" };
        }
        return p;
      });
      return {
        role: "model",
        parts: safeParts
      };
    }

    if (m && m.role === "assistant" && m.functionCall) {
      const fnParts: any[] = [];
      if (typeof m.content === "string" && m.content.trim() !== "") {
        fnParts.push({ text: m.content });
      }
      const sig =
        m.functionCall.thoughtSignature ||
        m.functionCall.thought_signature ||
        m.thoughtSignature ||
        (options?.ensureThoughtSignature ? "skip_thought_signature_validator" : undefined);
      fnParts.push({
        functionCall: {
          name: String(m.functionCall.name),
          args: m.functionCall.args ?? m.functionCall.arguments ?? {}
        },
        ...(sig ? { thoughtSignature: sig } : {})
      });
      return {
        role: "model",
        parts: fnParts
      };
    }

    const parts: any[] = [{ text: String(m?.content ?? "") }];
    if (idx === lastTextUserIdx) {
      if (options?.imageBuffer) {
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: options.imageBuffer
          }
        });
      }
      if (options?.pdfBuffer) {
        parts.push({
          inlineData: {
            mimeType: options.pdfMimeType || "application/pdf",
            data: options.pdfBuffer
          }
        });
      }
    }

    return {
      role: m?.role === "assistant" ? "model" : "user",
      parts
    };
  });
}

/**
 * Invocación a Google Gemini con cascada de modelos, rotación de claves y retry inteligente
 */
async function invokeGemini(
  messages: any[], 
  responseFormat?: any, 
  customModel?: string,
  imageBuffer?: string, 
  pdfBuffer?: string, 
  pdfMimeType?: string, 
  enableSearch?: boolean,
  tools?: any[],
  highReasoning: boolean = false,
  temperature?: number,
  allowPaidFailover?: boolean,
  userId?: string
) {
  const effectiveAllowPaid =
    allowPaidFailover !== undefined
      ? allowPaidFailover
      : Boolean(highReasoning || imageBuffer || pdfBuffer);
  const baseModelList = highReasoning ? HIGH_REASONING_MODELS : FALLBACK_MODELS;
  const modelsToTry = buildModelExecutionOrder(baseModelList, customModel);
  const freeKeys = getFreeKeys();

  const systemMessage = messages.find(m => m.role === "system");
  const userMessages = messages.filter(m => m.role !== "system");

  const canUseSearch = !!enableSearch && !imageBuffer && !pdfBuffer;
  const willSendTools = Boolean((tools && tools.length > 0) || canUseSearch);
  const hasToolHistory = userMessages.some(
    (m) => m && (m.role === "tool" || m.functionCall || m.functionResponse || m.modelParts)
  );

  const contents = buildGeminiContentsFromMessages(userMessages, {
    imageBuffer,
    pdfBuffer,
    pdfMimeType,
    ensureThoughtSignature: true,
    flattenToolsToText: hasToolHistory && !willSendTools
  });

  const payload: any = {
    contents,
    systemInstruction: systemMessage ? { parts: [{ text: systemMessage.content }] } : undefined,
    generationConfig: {
      temperature: temperature !== undefined
        ? temperature
        : ((responseFormat?.type === "json_object" && !canUseSearch) ? 0.2 : (highReasoning ? 0.25 : 0.7)),
      topP: 0.95,
      topK: 40,
      maxOutputTokens: 4096,
      responseMimeType: (responseFormat?.type === "json_object" && !canUseSearch) ? "application/json" : "text/plain",
      responseSchema: (responseFormat?.type === "json_object" && !canUseSearch) ? responseFormat?.schema : undefined,
    }
  };

  if (tools && tools.length > 0) {
    payload.tools = tools;
  } else if (canUseSearch) {
    payload.tools = [{ googleSearch: {} }];
  }

  const hasConfiguredTools = Boolean(payload.tools && payload.tools.length > 0);
  let lastError: any = null;
  const inTest = isTestEnvironment();
  const targetModels = inTest ? modelsToTry.slice(0, 1) : modelsToTry;
  const freeAttemptsPerModel = inTest ? 1 : Math.max(freeKeys.length, 1);

  const parseGeminiSuccessResponse = (response: any) => {
    if (response.data?.candidates && response.data.candidates[0]) {
      const parts: any[] = response.data.candidates[0].content?.parts || [];
      const fnCallPart = parts.find((p: any) => p && p.functionCall);
      if (fnCallPart && fnCallPart.functionCall) {
        const rawFn = fnCallPart.functionCall;
        const thoughtSignature = fnCallPart.thoughtSignature ?? fnCallPart.thought_signature;
        let normalizedArgs = rawFn.args ?? rawFn.arguments ?? {};
        if (typeof normalizedArgs === "string") {
          try {
            normalizedArgs = JSON.parse(normalizedArgs);
          } catch (_) {
            normalizedArgs = {};
          }
        }
        const normalizedFnCall = {
          ...rawFn,
          args: normalizedArgs,
          arguments: normalizedArgs,
          ...(thoughtSignature ? { thoughtSignature } : {})
        };
        return {
          choices: [{
            message: {
              content: JSON.stringify({ functionCall: normalizedFnCall }),
              functionCall: normalizedFnCall,
              modelParts: parts
            }
          }]
        };
      }
      // 🛡️ BLINDAJE MULTI-PART (v33.97): Concatenar todas las partes de texto de Gemini para evitar cortes abruptos
      const textParts = parts
        .filter((p: any) => p && typeof p.text === "string" && !p.thought)
        .map((p: any) => p.text);
      const text = textParts.join("").trim();
      if (text !== "") {
        return { choices: [{ message: { content: text } }] };
      }
    }
    return null;
  };

  // FASE 1 (100% Pool Gratuito — $0 COP): agotar TODOS los modelos y claves gratuitas antes de tocar Nivel 2 Pago
  for (const currentModel of targetModels) {
    let modelUnavailable = false;
    let model503Count = 0;
    const keysTriedThisModel = new Set<string>();
    const modelPayload: any = { ...payload };
    for (let keyAttempt = 0; keyAttempt < freeAttemptsPerModel; keyAttempt++) {
      if (modelUnavailable) break;
      const activeKeyInfo = geminiKeyManager.getActiveKey({
        allowPaidFailover: false,
        model: currentModel,
        userId
      });
      const activeKey = activeKeyInfo.key;
      if (keysTriedThisModel.has(activeKey)) break;
      keysTriedThisModel.add(activeKey);
      const keyNum = activeKeyInfo.index;
      const tierTag = `Nivel 1 Gratis #${keyNum}`;

      assertKeyAllowedForExecution(activeKey);

      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${activeKey}`;

      for (let attempt = 1; attempt <= 1; attempt++) {
        try {
          if (!inTest) await paceRequest();
          console.log(`[JanIA-LLM] Ejecutando IA con ${currentModel} (${tierTag}: ...${activeKey.slice(-6)})...`);

          const response = await axios.post(apiUrl, modelPayload, { timeout: inTest ? 600 : 25000 });
          const parsedOk = parseGeminiSuccessResponse(response);
          if (parsedOk) {
            geminiKeyManager.recordLlmUsage(false, { model: currentModel, userId });
            return parsedOk;
          }

          console.warn(`[JanIA-LLM] Respuesta vacía de ${currentModel}. Reintentando...`);
          await new Promise(r => setTimeout(r, 1000));
        } catch (error: any) {
          lastError = error;
          const status = error.response?.status;
          const errorMsg = error.response?.data?.error?.message || error.message;

          if (status === 404 || /no longer available|not found for API version|is not found/i.test(String(errorMsg || ""))) {
            console.warn(`[JanIA-LLM] Modelo ${currentModel} no disponible (${errorMsg}). Conmutando inmediatamente al siguiente modelo.`);
            markModelUnavailable(currentModel);
            modelUnavailable = true;
            break;
          }

          if (status === 400 && modelPayload.tools && !/API key not valid|API_KEY_INVALID/i.test(String(errorMsg || ""))) {
            console.warn(`[JanIA-LLM] ⚠️ Error 400 con herramientas en ${currentModel} (${errorMsg}). Probando siguiente modelo manteniendo tools intactas...`);
            modelUnavailable = true;
            break;
          }

          if (status === 402 || (status !== 429 && /prepayment credits are depleted|credit balance is too low|insufficient funds/i.test(String(errorMsg || "")))) {
            geminiKeyManager.markKeyCooldown(activeKey, 900, "Depleted Billing Credits (402)");
            break;
          }

          if (status === 403 || /billing account|outstanding balance|permission denied|issues with your billing/i.test(String(errorMsg || ""))) {
            geminiKeyManager.markKeyCooldown(activeKey, 900, `Billing/Forbidden (403): ${errorMsg}`);
            break;
          }

          if (status === 429) {
            if (/per day limit|daily.*quota|limit:\s*20/i.test(String(errorMsg || ""))) {
              console.warn(`[JanIA-LLM] ⚠️ Modelo ${currentModel} agotó su cuota diaria en free tier (${errorMsg}). Conmutando al siguiente modelo sin penalizar las demás llamadas.`);
              modelUnavailable = true;
              break;
            }
            geminiKeyManager.markKeyCooldown(activeKey, 60, "Rate Limit / Saturación de Modelo (429)", currentModel);
            break;
          }

          if (status === 503) {
            model503Count += 1;
            geminiKeyManager.markKeyCooldown(activeKey, 45, "Google Server Saturation (503 UNAVAILABLE)", currentModel);
            if (model503Count >= 2) {
              console.warn(`[JanIA-LLM] ⚠️ Modelo ${currentModel} saturado en Google (503 x${model503Count}). Saltando al siguiente modelo sano de inmediato.`);
              modelUnavailable = true;
            }
            break;
          }

          if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
            geminiKeyManager.markKeyCooldown(activeKey, 60, "Timeout > 25s", currentModel);
            console.warn(`[JanIA-LLM] ⏱️ Timeout de 25s excedido en Clave (${tierTag}) para ${currentModel}. Conmutando a siguiente clave/modelo de inmediato.`);
            break;
          }

          if (status === 500 || status === 502) {
            console.warn(`[JanIA-LLM] Error ${status} de Google. Reintentando en 1s...`);
            await new Promise(r => setTimeout(r, 1000));
            continue;
          }

          console.error(`[JanIA-LLM] Error en ${currentModel} (Clave #${keyNum}):`, errorMsg);
          break;
        }
      }
    }
  }

  // FASE 2 (Respaldo de Emergencia Pago — SOLO si TODO el pool gratuito falló y el presupuesto COP/usuario está disponible)
  if (!inTest && effectiveAllowPaid) {
    const paidKey = getPaidKey();
    if (paidKey && geminiKeyManager.isPaidBudgetAvailable(userId)) {
      const paidPayload: any = { ...payload };
      if (Array.isArray(paidPayload.tools)) {
        // Blindaje anti-grounding pago: nunca cobrar $35 USD/1000 por googleSearch en clave de pago
        const filteredTools = paidPayload.tools.filter((t: any) => !(t && typeof t === "object" && "googleSearch" in t));
        if (filteredTools.length > 0) {
          paidPayload.tools = filteredTools;
        } else {
          delete paidPayload.tools;
        }
      }

      const paidModels = buildModelExecutionOrder(PAID_SAFE_RESCUE_MODELS);
      for (const paidModel of paidModels) {
        if (!geminiKeyManager.isPaidBudgetAvailable(userId)) break;
        if (geminiKeyManager.isKeyInCooldown(paidKey, paidModel)) continue;
        assertKeyAllowedForExecution(paidKey);

        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${paidModel}:generateContent?key=${paidKey}`;
        try {
          await paceRequest();
          console.warn(`[JanIA-LLM] 🚨 Rescate Nivel 2 Pago con ${paidModel} (...${paidKey.slice(-6)}) tras agotar pool gratuito...`);
          const response = await axios.post(apiUrl, paidPayload, { timeout: 25000 });
          const parsedOk = parseGeminiSuccessResponse(response);
          if (parsedOk) {
            const usage = response.data?.usageMetadata;
            geminiKeyManager.recordLlmUsage(true, {
              model: paidModel,
              promptTokens: usage?.promptTokenCount,
              outputTokens: usage?.candidatesTokenCount,
              thoughtsTokens: usage?.thoughtsTokenCount,
              groundedSearch: false,
              userId
            });
            return parsedOk;
          }
        } catch (error: any) {
          lastError = error;
          const status = error.response?.status;
          const errorMsg = error.response?.data?.error?.message || error.message;

          if (status === 404 || /no longer available|not found for API version|is not found/i.test(String(errorMsg || ""))) {
            markModelUnavailable(paidModel);
            continue;
          }
          if (status === 400 && paidPayload.tools && !/API key not valid|API_KEY_INVALID/i.test(String(errorMsg || ""))) {
            continue;
          }
          if (status === 402 || (status !== 429 && /prepayment credits are depleted|credit balance is too low|insufficient funds/i.test(String(errorMsg || "")))) {
            geminiKeyManager.markKeyCooldown(paidKey, 900, "Depleted Billing Credits (402)");
            break;
          }
          if (status === 403 || /billing account|outstanding balance|permission denied|issues with your billing/i.test(String(errorMsg || ""))) {
            geminiKeyManager.markKeyCooldown(paidKey, 900, `Billing/Forbidden (403): ${errorMsg}`);
            break;
          }
          if (status === 429) {
            geminiKeyManager.markKeyCooldown(paidKey, 60, "Rate Limit Pago (429)", paidModel);
            continue;
          }
          if (status === 503) {
            geminiKeyManager.markKeyCooldown(paidKey, 45, "Google Server Saturation Pago (503)", paidModel);
            continue;
          }
          if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
            geminiKeyManager.markKeyCooldown(paidKey, 60, "Timeout Pago > 25s", paidModel);
            continue;
          }
          console.error(`[JanIA-LLM] Error en rescate pago ${paidModel}:`, errorMsg);
        }
      }
    }
  }

  // Si todos los modelos fallaron con tools, intento final de rescate sin tools rotando modelos sanos de alta disponibilidad
  if (hasConfiguredTools && !inTest) {
    console.warn("[JanIA-LLM] 🛡️ Intento final de rescate: ejecutando sin herramientas sobre modelos sanos...");
    const rescuePayload: any = { ...payload };
    rescuePayload.contents = buildGeminiContentsFromMessages(userMessages, {
      imageBuffer,
      pdfBuffer,
      pdfMimeType,
      flattenToolsToText: true
    });
    delete rescuePayload.tools;
    const rescueModels = buildModelExecutionOrder([
      "gemini-flash-latest",
      "gemini-flash-lite-latest",
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite"
    ]);
    for (const rescueModel of rescueModels) {
      try {
        const rescueKeyInfo = geminiKeyManager.getActiveKey({
          allowPaidFailover: false,
          model: rescueModel
        });
        const rescueUrl = `https://generativelanguage.googleapis.com/v1beta/models/${rescueModel}:generateContent?key=${rescueKeyInfo.key}`;
        const rescueRes = await axios.post(rescueUrl, rescuePayload, { timeout: inTest ? 600 : 15000 });
        const parts: any[] = rescueRes.data?.candidates?.[0]?.content?.parts || [];
        const text = parts
          .filter((p: any) => p && typeof p.text === "string" && !p.thought)
          .map((p: any) => p.text)
          .join("")
          .trim();
        if (text) {
          return { choices: [{ message: { content: text } }] };
        }
      } catch (rescueErr: any) {
        console.warn(`[JanIA-LLM] Intento de rescate (${rescueModel}) falló:`, rescueErr?.message);
      }
    }
  }

  console.error("[Gemini Cascade Exhausted]: Todos los modelos y claves de Gemini fallaron:", lastError?.message || lastError);
  throw lastError || new Error("No fue posible obtener respuesta de ningún modelo de Gemini");
}

/**
 * Placeholder para Anthropic Claude
 */
async function invokeClaude(messages: any[], responseFormat?: any) {
  console.log("[JanIA-LLM] Intentando procesar con Claude (Anthropic)...");
  throw new Error("El proveedor Anthropic está preparado en código pero requiere API KEY y activación financiera.");
}
