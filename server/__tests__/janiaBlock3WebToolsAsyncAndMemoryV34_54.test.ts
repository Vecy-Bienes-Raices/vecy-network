import { describe, expect, it } from "vitest";
import fs from "fs";
import { getJaniaWebTools, runWebAgentToolLoop } from "../_core/jania/webToolsService";
import {
  extractAsyncJobCodeFromText,
  formatAsyncTaskStatusReply,
  getAsyncTaskStatus,
  isAsyncJobStatusQuery,
  runHeavyTaskWithFastRace,
} from "../_core/jania/asyncTaskQueueService";
import {
  appendCirculoHistory,
  appendConsultingHistory,
  getCirculoHistory,
  getConsultingHistory,
  getUserPerpetualSession,
  saveUserPerpetualSession,
} from "../_core/jania/sessionManager";

describe("JanIA Bloque 3 — Herramientas Chat Web, Trámites Puppeteer Asíncronos y Memoria PG (v34.54 — $0 COP)", () => {
  it("1. Expone herramientas Web seguras y ejecuta bucle multi-herramienta determinístico", async () => {
    const tools = getJaniaWebTools();
    const names = tools[0].functionDeclarations.map((d: any) => d.name);

    expect(names).toContain("consultar_catalogo_inmuebles_vecy");
    expect(names).toContain("enviar_evento_visita_inmobiliaria");
    expect(names).toContain("liquidar_gastos_notariales_y_registro");
    expect(names).toContain("consultar_estado_tramite_asincrono");
    expect(names).not.toContain("enviar_encuesta_interactiva");
    expect(names).not.toContain("enviar_ubicacion_mapa_gps");

    let callIndex = 0;
    const seenPayloads: any[] = [];
    const loopRes = await runWebAgentToolLoop({
      messages: [
        { role: "system", content: "Eres JanIA" },
        { role: "user", content: "¿Qué apartamentos tienes en Cedritos?" },
      ],
      userMessage: "¿Qué apartamentos tienes en Cedritos?",
      userId: "web-user-test-54",
      userName: "Eduardo",
      highReasoning: true,
      allowPaidFailover: false,
      enableSearch: false,
      invokeLlmFn: async (payload: any) => {
        seenPayloads.push(payload);
        callIndex += 1;
        if (callIndex === 1) {
          return {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "",
                  functionCall: {
                    name: "consultar_catalogo_inmuebles_vecy",
                    args: { tipoInmueble: "apartamento", zona: "Cedritos" },
                  },
                },
              },
            ],
          } as any;
        }
        return {
          choices: [
            {
              message: {
                role: "assistant",
                content: "Encontré 2 apartamentos vigentes en Cedritos en https://vecygroup.com/ofertas.",
              },
            },
          ],
        } as any;
      },
      executeToolFn: async (toolName: string) => ({
        toolType: "catalogo_inmuebles",
        resultJson: {
          solicitud: toolName,
          totalEncontrados: 2,
          inmuebles: [{ codigo: "#P101", titulo: "Apartamento en Cedritos" }],
        },
      }),
    });

    expect(loopRes.toolsUsed).toEqual(["consultar_catalogo_inmuebles_vecy"]);
    expect(loopRes.replyText).toContain("https://vecygroup.com/ofertas");
    expect(seenPayloads[0].tools).toBeDefined();
    expect(seenPayloads[1].messages.some((m: any) => m.role === "tool")).toBe(true);

    // Con enableSearch: true nunca mezcla googleSearch con functionDeclarations
    let searchPayload: any = null;
    await runWebAgentToolLoop({
      messages: [{ role: "user", content: "Noticias tasas BanRep 2026" }],
      userMessage: "Noticias tasas BanRep 2026",
      userId: "web-user-test-54",
      highReasoning: false,
      allowPaidFailover: false,
      enableSearch: true,
      invokeLlmFn: async (p: any) => {
        searchPayload = p;
        return { choices: [{ message: { role: "assistant", content: "Resumen BanRep" } }] } as any;
      },
    });
    expect(searchPayload.tools).toBeUndefined();
    expect(searchPayload.enableSearch).toBe(true);
  });

  it("2. Ejecuta runHeavyTaskWithFastRace en modo rápido y en modo asíncrono diferido con radicado TRM-...", async () => {
    // Camino rápido (responde antes del límite)
    const fast = await runHeavyTaskWithFastRace({
      taskType: "predial",
      userId: "web-user-fast-54",
      channel: "web",
      queryLabel: "AAA0001AAAA",
      fastTimeoutMs: 200,
      execute: async () => ({ reportText: "Factura Predial Lista AAA0001AAAA" }),
    });
    expect(fast.deferred).toBe(false);
    expect(fast.result?.reportText).toContain("AAA0001AAAA");

    // Camino diferido (supera timeout corto, devuelve radicado inmediato y completa en background)
    let bgCompletedJobId = "";
    const slow = await runHeavyTaskWithFastRace({
      taskType: "idu",
      userId: "web-user-slow-54",
      channel: "web",
      queryLabel: "AAA0099BBBB",
      fastTimeoutMs: 25,
      execute: async () => {
        await new Promise((r) => setTimeout(r, 90));
        return { reportText: "Paz y Salvo IDU emitido para AAA0099BBBB" };
      },
      onBackgroundComplete: async (rec) => {
        bgCompletedJobId = rec.jobId;
      },
    });

    expect(slow.deferred).toBe(true);
    expect(slow.jobId).toMatch(/^TRM-[A-Z0-9]{6}$/);
    expect(slow.ackMessage).toContain(slow.jobId!);
    expect(extractAsyncJobCodeFromText(`estado ${slow.jobId}`)).toBe(slow.jobId);
    expect(isAsyncJobStatusQuery(`¿Cómo va mi trámite ${slow.jobId}?`)).toBe(true);

    await new Promise((r) => setTimeout(r, 140));
    expect(bgCompletedJobId).toBe(slow.jobId);

    const status = await getAsyncTaskStatus(slow.jobId!, "web-user-slow-54");
    expect(status?.status).toBe("completed");
    expect(status?.resultText).toContain("Paz y Salvo IDU emitido");
    expect(formatAsyncTaskStatusReply(status)).toContain("AAA0099BBBB");
  });

  it("3. Elimina fs.writeFileSync de sessionManager y unifica historiales de grupos + límites en RAM", async () => {
    const sessionMgrSrc = fs.readFileSync("server/_core/jania/sessionManager.ts", "utf-8");
    expect(sessionMgrSrc).not.toContain("fs.writeFileSync");
    expect(sessionMgrSrc).toContain("scheduleAsyncDiskBackup");
    expect(sessionMgrSrc).toContain("getOrLoadConsultingHistory");
    expect(sessionMgrSrc).toContain("getOrLoadCirculoHistory");
    expect(sessionMgrSrc).toContain("persistGroupHistoryToDb");
    expect(sessionMgrSrc).toContain("setBoundedMapEntry");

    const uid = "test-group-user-v34-54";
    appendConsultingHistory(uid, "user", "Consulta tributaria 1");
    appendConsultingHistory(uid, "assistant", "Respuesta técnica 1");
    expect(getConsultingHistory(uid).length).toBeGreaterThanOrEqual(2);

    appendCirculoHistory(uid, "user", "Opinión modelo 40/20/40");
    expect(getCirculoHistory(uid).length).toBeGreaterThanOrEqual(1);

    const sess = await getUserPerpetualSession(uid, "Carlos Test");
    sess.name = "Carlos Test";
    await saveUserPerpetualSession(sess);
    const reloaded = await getUserPerpetualSession(uid);
    expect(reloaded.name).toBe("Carlos Test");
  });

  it("4. Verifica integración de herramientas web, cola asíncrona e historiales en handlers y router", () => {
    const janIaRouterSrc = fs.readFileSync("server/routers/janIA.ts", "utf-8");
    const dmSrc = fs.readFileSync("server/_core/jania/handlers/dmHandler.ts", "utf-8");
    const webChatSrc = fs.readFileSync("server/_core/jania/handlers/webChatService.ts", "utf-8");
    const consultingSrc = fs.readFileSync("server/_core/jania/handlers/consultingHandler.ts", "utf-8");
    const circuloSrc = fs.readFileSync("server/_core/jania/handlers/circuloHandler.ts", "utf-8");

    expect(janIaRouterSrc).toContain("runWebAgentToolLoop");
    expect(janIaRouterSrc).toContain("getAsyncTaskStatus");
    expect(dmSrc).toContain("runHeavyTaskWithFastRace");
    expect(dmSrc).toContain("extractAsyncJobCodeFromText");
    expect(webChatSrc).toContain("runHeavyTaskWithFastRace");
    expect(webChatSrc).toContain("extractAsyncJobCodeFromText");
    expect(consultingSrc).toContain("getOrLoadConsultingHistory");
    expect(circuloSrc).toContain("getOrLoadCirculoHistory");
  });
});
