import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "../../drizzle/schema";
import { janIARouter } from "../routers/janIA";
import { agendaRouter } from "../routers/agenda";
import { getAsyncTaskStatus, runHeavyTaskWithFastRace } from "../_core/jania/asyncTaskQueueService";
import { executeJaniaDmTool, setLatestDmPdf } from "../_core/jania/handlers/dmHandler";
import { JaniaMatchBot } from "../_core/whatsapp-match";

const mocks = vi.hoisted(() => ({ llm: vi.fn(), tts: vi.fn() }));

vi.mock("../_core/llm", async importOriginal => ({
  ...await importOriginal<typeof import("../_core/llm")>(),
  invokeLLM: mocks.llm,
}));

vi.mock("../_core/whatsapp-utils", async importOriginal => ({
  ...await importOriginal<typeof import("../_core/whatsapp-utils")>(),
  textToSpeechMedia: mocks.tts,
}));

const identity = (id?: number) => ({ req: {} as any, res: {} as any, user: id ? { id, role: "user" } as User : null });

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("JanIA y Agenda · documentos privados", () => {
  it("solo entrega el radicado, su resultado y su enlace privado a la cuenta titular", async () => {
    let finishReport!: (value: { reportText: string; pdfBuffer: Buffer }) => void;
    const report = new Promise<{ reportText: string; pdfBuffer: Buffer }>(resolve => { finishReport = resolve; });
    const deferred = await runHeavyTaskWithFastRace({
      taskType: "cedula", userId: "web-user-101", channel: "web", queryLabel: "Expediente ficticio",
      fastTimeoutMs: 1, execute: () => report,
    });
    const jobId = deferred.jobId!;
    await expect(janIARouter.createCaller(identity()).getAsyncTaskStatus({ jobId })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const unrelated = janIARouter.createCaller(identity(102));
    expect(await unrelated.getAsyncTaskStatus({ jobId })).toMatchObject({ found: false, job: null });
    finishReport({ reportText: "Resultado exclusivo de cuenta de prueba", pdfBuffer: Buffer.from("%PDF-prueba") });
    await vi.waitFor(async () => {
      const result = await janIARouter.createCaller(identity(101)).getAsyncTaskStatus({ jobId });
      expect(result.job).toMatchObject({ status: "completed", pdfUrl: expect.stringMatching(/^\/api\/janIA\/attachments\/.+\.pdf$/) });
      expect(result.formattedReply).toContain("Resultado exclusivo de cuenta de prueba");
      expect(result.job).not.toHaveProperty("userId");
    });
    expect(await getAsyncTaskStatus(jobId, "web-user-102")).toBeNull();
  });

  it("el canal web decide permisos por la autorización de servidor y Agenda exige autenticación", async () => {
    const result = await executeJaniaDmTool("consultar_matches_o_codigo", { consulta: "#M404" }, "web-admin-12", "Demo", undefined, false, { channel: "web", isAdmin: false });
    expect(result.resultJson).toHaveProperty("contactoMesaCoincidencias");
    await expect(agendaRouter.createCaller(identity()).startVerifyIdentity({ tipoDocumento: "CC", numeroDocumento: "demo" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("un registro por WhatsApp confirma el radicado y reserva el aviso automático para el Grupo 1", async () => {
    const intake = await import("../_core/jania/handlers/propertiesHandler");
    const saved = vi.spyOn(intake, "processWhatsAppMessage").mockResolvedValue({
      classification: "REQUERIMIENTO", savedType: "requirement", response: "", inserted: true, savedId: 401,
    });
    const matching = await import("../_core/matching");
    const scoreLookup = vi.spyOn(matching, "findMatchesForRequirement").mockResolvedValue([{ matchId: 402, score: 95 }]);
    try {
      const args = { textoCompletoPublicacion: "Busco apartamento de 80 m² en Bogotá hasta 480 millones" };
      const dm = await executeJaniaDmTool("registrar_inmueble_o_requerimiento", args, "99000401@lid", "Demo");
      expect(dm.resultJson).toMatchObject({ insertado: true, registroId: expect.stringContaining("REQ-401"), canalAvisosDeMatch: "Grupo 1 Oficial de VECY", matchesEncontrados: [] });
      expect(JSON.stringify(dm.resultJson)).not.toContain("#M402");
      expect(scoreLookup).not.toHaveBeenCalled();

      const web = await executeJaniaDmTool("registrar_inmueble_o_requerimiento", args, "web-user-401", "Demo", undefined, false, { channel: "web", isAdmin: false });
      expect(scoreLookup).toHaveBeenCalledWith(401);
      expect(web.resultJson.matchesEncontrados).toEqual([{ matchCode: "#M402" }]);
    } finally {
      scoreLookup.mockRestore();
      saved.mockRestore();
    }
  });
});

function makeDm(receive: (payload: any) => unknown = () => ({ key: { id: "receipt-demo" } })) {
  const bot = Object.assign(Object.create(JaniaMatchBot.prototype), {
    sock: { sendMessage: vi.fn().mockResolvedValue(undefined) },
    queuedSend: vi.fn(async (_jid, payload) => receive(payload)),
    logToDb: vi.fn().mockResolvedValue(undefined),
    startPresenceLoop: vi.fn(() => vi.fn()),
    userPolitenessTimers: new Map(),
    recentReviewPromptUsers: new Map(),
  });
  const jid = "99014001@lid";
  const sendToJanIA = (message: Record<string, unknown>) => bot.processBufferedDmMessages(
    jid, "Persona ficticia", "", [{ key: { id: "entrada-demo", remoteJid: jid }, message }], false,
  );
  return { bot, jid, sendToJanIA };
}

describe("JanIA · entrega de voz y adjuntos", () => {
  it("envía una nota de voz y su PDF durante el mismo turno", async () => {
    mocks.llm.mockResolvedValue({ choices: [{ message: { content: "Ya preparé el documento solicitado." } }] });
    mocks.tts.mockResolvedValue({ data: Buffer.from("opus-demo").toString("base64") });
    const { bot, jid, sendToJanIA } = makeDm();
    setLatestDmPdf(jid, { pdfBuffer: Buffer.from("pdf-demo"), pdfFileName: "prueba.pdf" });
    await sendToJanIA({ conversation: "Respóndeme con una nota de voz" });
    expect(bot.queuedSend.mock.calls.map(([, payload]: any[]) => payload)).toEqual([
      expect.objectContaining({ ptt: true }),
      expect.objectContaining({ fileName: "prueba.pdf", document: Buffer.from("pdf-demo") }),
    ]);
  });

  it("conserva el PDF si el transporte no confirma el despacho de la voz", async () => {
    mocks.llm.mockResolvedValue({ choices: [{ message: { content: "Preparé el informe solicitado." } }] });
    mocks.tts.mockResolvedValue({ data: Buffer.from("opus-demo").toString("base64") });
    const { bot, jid, sendToJanIA } = makeDm(payload => payload.ptt ? null : { key: { id: "pdf-demo" } });
    setLatestDmPdf(jid, { pdfBuffer: Buffer.from("pdf-demo"), pdfFileName: "prueba.pdf" });
    await sendToJanIA({ conversation: "Respóndeme con una nota de voz" });
    expect(bot.queuedSend.mock.calls[1]?.[1]).toMatchObject({ document: Buffer.from("pdf-demo") });
    expect(bot.logToDb.mock.calls.flat().join(" ")).not.toContain("[Nota de Voz PTT");
  });

  it("pide reenviar un audio ilegible en el mismo chat sin inventar el contenido", async () => {
    const { bot, sendToJanIA } = makeDm();
    await sendToJanIA({ audioMessage: {} });
    expect(bot.queuedSend).toHaveBeenCalledTimes(1);
    expect(bot.queuedSend.mock.calls[0]?.[1]).toContain("No pude leer esa nota de voz");
    expect(mocks.llm).not.toHaveBeenCalled();
  });
});
