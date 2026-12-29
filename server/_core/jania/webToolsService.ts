/**
 * VECY NETWORK — EJECUTOR DE HERRAMIENTAS EN EL CHAT WEB (Bloque 3 — v34.54)
 *
 * Conecta el Chat Web de vecygroup.com con las herramientas reales de JanIA
 * (catálogo SQL, agendamiento real en Vecy Agenda Pro, liquidación notarial, ACM,
 * minutas PDF, POT, CTL, PH, marketing y consulta de trámites asíncronos TRM-...),
 * usando bucle multi-herramienta de hasta MAX_AGENT_TOOL_STEPS pasos.
 */
import { invokeLLM, MAX_AGENT_TOOL_STEPS } from "../llm";
import {
  JANIA_DM_TOOLS,
  executeJaniaDmTool,
  popLatestDmPdf,
  shouldDirectBypassToolResponse,
  type JaniaDmToolType,
} from "./handlers/dmHandler";
import { persistWebGeneratedImage, persistWebGeneratedPdf } from "./handlers/webChatService";
import { popLatestDmCreativeImage } from "./creativeStudioImageService";
import { sanitizeMatchPublicText } from "./dmListingAndMatchService";
import {
  formatAsyncTaskStatusReply,
  getAsyncTaskStatus,
  getOwnedAsyncTaskPdfUrl,
  getLatestAsyncTaskForUser,
} from "./asyncTaskQueueService";

export const JANIA_WEB_TOOL_NAMES = new Set<string>([
  "consultar_catalogo_inmuebles_vecy",
  "enviar_evento_visita_inmobiliaria",
  "liquidar_gastos_notariales_y_registro",
  "sondeo_mercado_inmobiliario",
  "generar_documento_legal_pdf",
  "simular_financiero_inversion_y_tributos",
  "generar_o_auditar_minuta_contractual",
  "consultar_propiedad_horizontal",
  "analizar_norma_urbana_pot",
  "realizar_estudio_titulos_snr",
  "auditar_o_redactar_marketing_inmobiliario",
  "navegar_o_buscar_web",
  "consultar_estado_tramite_asincrono",
  "registrar_inmueble_o_requerimiento",
  "consultar_matches_o_codigo",
  "generar_imagen_creativa_whatsapp",
  "consultar_procesos_judiciales_y_catastro",
]);

const ASYNC_STATUS_TOOL_DECLARATION = {
  name: "consultar_estado_tramite_asincrono",
  description:
    "Consulta el estado y resultado de un trámite oficial pesado iniciado en segundo plano mediante su código de radicado TRM-XXXXXX (o el último trámite del usuario en la sesión).",
  parameters: {
    type: "OBJECT",
    properties: {
      jobId: {
        type: "STRING",
        description: "Código de radicado (ej. TRM-AB12CD). Opcional si pregunta por su último trámite.",
      },
    },
  },
};

export function getJaniaWebTools(): Array<{ functionDeclarations: any[] }> {
  const baseDecls: any[] = Array.isArray(JANIA_DM_TOOLS?.[0]?.functionDeclarations)
    ? JANIA_DM_TOOLS[0].functionDeclarations
    : [];
  const filtered: any[] = baseDecls.filter((decl: any) => decl?.name && JANIA_WEB_TOOL_NAMES.has(decl.name));
  if (!filtered.some((d: any) => d?.name === "consultar_estado_tramite_asincrono")) {
    filtered.push(ASYNC_STATUS_TOOL_DECLARATION);
  }
  return [{ functionDeclarations: filtered }];
}

export interface WebAgentLoopParams {
  messages: Array<any>;
  userMessage: string;
  userId: string;
  userName?: string;
  isAdmin?: boolean;
  highReasoning: boolean;
  allowPaidFailover: boolean;
  enableSearch: boolean;
  invokeLlmFn?: typeof invokeLLM;
  executeToolFn?: typeof executeJaniaDmTool;
}

export interface WebAgentLoopResult {
  replyText: string;
  pdfUrl?: string;
  pdfFileName?: string;
  imageUrl?: string;
  imageFileName?: string;
  toolsUsed: string[];
}

export async function runWebAgentToolLoop(params: WebAgentLoopParams): Promise<WebAgentLoopResult> {
  const callLlm = params.invokeLlmFn ?? invokeLLM;
  const runTool = params.executeToolFn ?? executeJaniaDmTool;
  const rawUid = String(params.userId || "").trim();
  const webUserMatch = /^web-(?:admin-web-user-|user-|admin-)(\d+)$/i.exec(rawUid);
  const effectiveUserId = params.isAdmin
    ? webUserMatch
      ? `web-admin-${webUserMatch[1]}`
      : rawUid.startsWith("web-admin-")
        ? rawUid
        : `web-admin-${rawUid}`
    : params.userId;

  // Regla Gemini: googleSearch (enableSearch) no puede combinarse con functionDeclarations.
  const webTools = params.enableSearch ? undefined : getJaniaWebTools();
  const workingMessages: Array<any> = [...params.messages];
  const toolsUsed: string[] = [];
  const calledToolSignatures = new Set<string>();

  let pdfUrl: string | undefined;
  let pdfFileName: string | undefined;
  let imageUrl: string | undefined;
  let imageFileName: string | undefined;
  let lastToolResult: { toolType: string; resultJson: Record<string, any> } | null = null;

  let firstRes: any;
  try {
    firstRes = await callLlm({
      messages: workingMessages,
      ...(webTools ? { tools: webTools } : {}),
      highReasoning: params.highReasoning,
      allowPaidFailover: params.allowPaidFailover,
      userId: effectiveUserId,
      enableSearch: params.enableSearch,
    });
  } catch (toolErr: any) {
    console.warn(
      "[webToolsService] Error invocando LLM con herramientas web, reintentando sin tools:",
      toolErr?.message || toolErr,
    );
    firstRes = await callLlm({
      messages: workingMessages,
      highReasoning: params.highReasoning,
      allowPaidFailover: params.allowPaidFailover,
      userId: effectiveUserId,
      enableSearch: params.enableSearch,
    });
  }

  for (let step = 0; step < MAX_AGENT_TOOL_STEPS; step++) {
    let currentRes = firstRes;
    if (step > 0) {
      try {
        currentRes = await callLlm({
          messages: workingMessages,
          ...(webTools ? { tools: webTools } : {}),
          highReasoning: true,
          allowPaidFailover: params.allowPaidFailover,
          userId: effectiveUserId,
          enableSearch: params.enableSearch,
        });
      } catch {
        currentRes = await callLlm({
          messages: workingMessages,
          highReasoning: params.highReasoning,
          allowPaidFailover: params.allowPaidFailover,
          userId: effectiveUserId,
          enableSearch: params.enableSearch,
        });
      }
    }

    const fnCall = currentRes?.choices?.[0]?.message?.functionCall;
    if (!fnCall || !fnCall.name) {
      const content = String(currentRes?.choices?.[0]?.message?.content || "").trim();
      if (content) {
        return { replyText: content, pdfUrl, pdfFileName, imageUrl, imageFileName, toolsUsed };
      }
      break;
    }

    let fnArgs: Record<string, any> = fnCall.arguments ?? fnCall.args ?? {};
    if (typeof fnArgs === "string") {
      try {
        fnArgs = JSON.parse(fnArgs);
      } catch {
        fnArgs = {};
      }
    }

    const toolSig = `${fnCall.name}:${JSON.stringify(fnArgs)}`;
    if (calledToolSignatures.has(toolSig)) {
      console.warn(`[webToolsService] 🛡️ Anti-loop: se bloqueó llamada repetida a ${fnCall.name}`);
      break;
    }
    calledToolSignatures.add(toolSig);

    toolsUsed.push(fnCall.name);

    let toolExec: { toolType: JaniaDmToolType | string; resultJson: Record<string, any> };
    try {
      if (fnCall.name === "consultar_estado_tramite_asincrono") {
        const requestedId = fnArgs.jobId ? String(fnArgs.jobId).trim().toUpperCase() : "";
        const job = requestedId
          ? await getAsyncTaskStatus(requestedId, params.userId)
          : await getLatestAsyncTaskForUser(params.userId);
        toolExec = {
          toolType: "consulta_tramite_asincrono",
          resultJson: {
            solicitud: "consultar_estado_tramite_asincrono",
            encontrado: Boolean(job),
            estado: job?.status || "not_found",
            jobId: job?.jobId || requestedId || null,
            reporteOficial: formatAsyncTaskStatusReply(job, requestedId || undefined),
            pdfUrl: getOwnedAsyncTaskPdfUrl(job),
          },
        };
      } else if (JANIA_WEB_TOOL_NAMES.has(fnCall.name)) {
        toolExec = await runTool(
          fnCall.name,
          fnArgs,
          effectiveUserId,
          params.userName || "Visitante Web",
          params.userMessage,
          false,
          { channel: "web", isAdmin: params.isAdmin === true },
        );
      } else {
        toolExec = {
          toolType: "consulta_web",
          resultJson: {
            error: `Herramienta '${fnCall.name}' no habilitada en el canal web.`,
          },
        };
      }
    } catch (toolErr: any) {
      console.warn(`[webToolsService] 🛡️ Error controlado en herramienta ${fnCall.name}:`, toolErr?.message || toolErr);
      toolExec = {
        toolType: "consulta_web",
        resultJson: {
          exitoso: false,
          error: "Intermitencia temporal ejecutando la consulta.",
          reporteOficial:
            "Tuve una intermitencia temporal procesando esa consulta. Intenta nuevamente en unos segundos o precisa tu solicitud 🤝.",
        },
      };
    }

    lastToolResult = toolExec;

    const latestPdf = popLatestDmPdf(effectiveUserId) || popLatestDmPdf(params.userId);
    if (latestPdf?.pdfBuffer) {
      pdfFileName = latestPdf.pdfFileName;
      pdfUrl = persistWebGeneratedPdf(latestPdf.pdfBuffer, latestPdf.pdfFileName, params.userId);
    } else if (typeof toolExec.resultJson?.pdfUrl === "string" && toolExec.resultJson.pdfUrl) {
      pdfUrl = toolExec.resultJson.pdfUrl;
    }

    const latestCreative = popLatestDmCreativeImage(effectiveUserId) || popLatestDmCreativeImage(params.userId);
    if (latestCreative?.buffer) {
      imageFileName = latestCreative.fileName;
      imageUrl = persistWebGeneratedImage(latestCreative.buffer, latestCreative.fileName);
    }

    // Doble capa anti-bypass en web para match / registro cuando no es admin
    if (!params.isAdmin && (toolExec.toolType === "match" || toolExec.toolType === "registro_inmueble")) {
      if (typeof toolExec.resultJson?.reporteOficial === "string") {
        toolExec.resultJson.reporteOficial =
          sanitizeMatchPublicText(toolExec.resultJson.reporteOficial) || toolExec.resultJson.reporteOficial;
      }
    }

    if (
      toolExec.toolType === "sondeo" &&
      !toolExec.resultJson?.omitted &&
      typeof toolExec.resultJson?.reporteAcmEstructurado === "string" &&
      toolExec.resultJson.reporteAcmEstructurado.trim().length > 0
    ) {
      return {
        replyText: toolExec.resultJson.reporteAcmEstructurado.trim(),
        pdfUrl,
        pdfFileName,
        imageUrl,
        imageFileName,
        toolsUsed,
      };
    }

    if (
      typeof toolExec.resultJson?.reporteOficial === "string" &&
      toolExec.resultJson.reporteOficial.trim().length > 0 &&
      (fnCall.name === "consultar_estado_tramite_asincrono" ||
        toolExec.toolType === "match" ||
        toolExec.toolType === "registro_inmueble" ||
        shouldDirectBypassToolResponse(
          toolExec.toolType as JaniaDmToolType,
          toolExec.resultJson,
          params.userMessage,
        ))
    ) {
      const baseReport = toolExec.resultJson.reporteOficial.trim();
      const safeBaseReport =
        !params.isAdmin && (toolExec.toolType === "match" || toolExec.toolType === "registro_inmueble")
          ? sanitizeMatchPublicText(baseReport) || baseReport
          : baseReport;
      const withPdf =
        pdfUrl && !safeBaseReport.includes(pdfUrl)
          ? `${safeBaseReport}\n\n📥 *Descargar documento PDF:* ${pdfUrl}`
          : safeBaseReport;
      return { replyText: withPdf, pdfUrl, pdfFileName, imageUrl, imageFileName, toolsUsed };
    }

    if (imageUrl && !String(toolExec.resultJson?.reporteOficial || "").trim()) {
      return {
        replyText:
          `🎨 *¡Listo${params.userName ? `, ${params.userName}` : ""}!* Diseñé tu pieza gráfica inmobiliaria HD (*1080×1080*) en nuestro Estudio Creativo VECY.\n\n` +
          `✨ Ya puedes previsualizarla y descargarla justo debajo de este mensaje.`,
        pdfUrl,
        pdfFileName,
        imageUrl,
        imageFileName,
        toolsUsed,
      };
    }

    workingMessages.push(
      {
        role: "assistant",
        content: "",
        functionCall: {
          name: fnCall.name,
          args: fnArgs,
          ...(fnCall.thoughtSignature ? { thoughtSignature: fnCall.thoughtSignature } : {}),
        },
        ...(currentRes?.choices?.[0]?.message?.modelParts
          ? { modelParts: currentRes.choices[0].message.modelParts }
          : {}),
      },
      {
        role: "tool",
        name: fnCall.name,
        content: JSON.stringify(toolExec.resultJson),
        functionResponse: {
          toolType: toolExec.toolType,
          ...toolExec.resultJson,
        },
      },
    );

    if (step === MAX_AGENT_TOOL_STEPS - 1) {
      const finalSummaryRes = await callLlm({
        messages: [
          ...workingMessages,
          {
            role: "user",
            content:
              "Con base en los resultados obtenidos de las herramientas ejecutadas, redacta la respuesta final clara y directa en español para el usuario.",
          },
        ],
        highReasoning: params.highReasoning,
        allowPaidFailover: params.allowPaidFailover,
        userId: effectiveUserId,
      });
      const finalContent = String(finalSummaryRes?.choices?.[0]?.message?.content || "").trim();
      if (finalContent) {
        const withPdf =
          pdfUrl && !finalContent.includes(pdfUrl)
            ? `${finalContent}\n\n📥 *Descargar documento PDF:* ${pdfUrl}`
            : finalContent;
        return { replyText: withPdf, pdfUrl, pdfFileName, imageUrl, imageFileName, toolsUsed };
      }
    }
  }

  if (lastToolResult?.resultJson?.reporteOficial) {
    return {
      replyText: String(lastToolResult.resultJson.reporteOficial),
      pdfUrl,
      pdfFileName,
      imageUrl,
      imageFileName,
      toolsUsed,
    };
  }

  if (
    lastToolResult?.toolType === "sondeo" &&
    !lastToolResult?.resultJson?.omitted &&
    lastToolResult?.resultJson?.reporteAcmEstructurado
  ) {
    return {
      replyText: String(lastToolResult.resultJson.reporteAcmEstructurado),
      pdfUrl,
      pdfFileName,
      imageUrl,
      imageFileName,
      toolsUsed,
    };
  }

  // Paraguas anti-silencio: un único reintento conversacional limpio sin tools
  try {
    const rescueRes = await callLlm({
      messages: workingMessages,
      highReasoning: false,
      allowPaidFailover: params.allowPaidFailover,
      userId: effectiveUserId,
    });
    const rescueText = String(rescueRes?.choices?.[0]?.message?.content || "").trim();
    if (rescueText) {
      return { replyText: rescueText, pdfUrl, pdfFileName, imageUrl, imageFileName, toolsUsed };
    }
  } catch {
    // Fallback controlado debajo
  }

  return {
    replyText:
      "Estoy aquí para ayudarte, pero en este instante se presentó una intermitencia temporal al procesar tu consulta. ¿Me confirmas brevemente el dato principal (ciudad, barrio, CHIP, cédula o radicado) para responderte de inmediato? 🤝",
    pdfUrl,
    pdfFileName,
    imageUrl,
    imageFileName,
    toolsUsed,
  };
}
