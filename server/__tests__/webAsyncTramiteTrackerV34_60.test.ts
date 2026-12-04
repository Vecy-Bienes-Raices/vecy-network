import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ASYNC_TRAMITE_MAX_POLL_DURATION_MS,
  ASYNC_TRAMITE_POLL_INTERVAL_MS,
  computeAsyncTaskTrackerState,
  extractTramiteJobCode,
  getTramiteServiceLabel,
  shouldContinueAsyncPolling,
} from "../../shared/asyncTramiteTracker";

describe("VECY v34.60 — Seguimiento Automático de Trámites TRM-... en el Chat Web ($0 COP)", () => {
  it("1. extractTramiteJobCode extrae códigos TRM-XXXXXX en mayúsculas y retorna null si no hay", () => {
    expect(extractTramiteJobCode("Tu trámite quedó radicado con código trm-ab12cd en segundo plano.")).toBe("TRM-AB12CD");
    expect(extractTramiteJobCode("Hola JanIA, ¿cómo vas?")).toBeNull();
    expect(extractTramiteJobCode(undefined)).toBeNull();
  });

  it("2. computeAsyncTaskTrackerState modela correctamente running, completed (con/sin PDF), failed y not_found", () => {
    const running = computeAsyncTaskTrackerState({
      job: { status: "running", taskType: "predial" },
      elapsedSeconds: 10,
    });
    expect(running.phase).toBe("running");
    expect(running.progressPct).toBeGreaterThanOrEqual(18);
    expect(running.progressPct).toBeLessThanOrEqual(92);
    expect(running.serviceLabel).toBe("Impuesto Predial Bogotá");
    expect(running.canDownloadPdf).toBe(false);

    const completedWithPdf = computeAsyncTaskTrackerState({
      job: { status: "completed", taskType: "idu", pdfUrl: "/uploads/jania-docs/idu.pdf" },
      elapsedSeconds: 25,
    });
    expect(completedWithPdf.phase).toBe("completed");
    expect(completedWithPdf.progressPct).toBe(100);
    expect(completedWithPdf.statusBadge).toBe("TRÁMITE LISTO");
    expect(completedWithPdf.canDownloadPdf).toBe(true);

    const failed = computeAsyncTaskTrackerState({
      job: { status: "failed", taskType: "cedula", errorMessage: "Timeout portal" },
    });
    expect(failed.phase).toBe("failed");
    expect(failed.canDownloadPdf).toBe(false);

    const notFound = computeAsyncTaskTrackerState({
      job: null,
      fallbackTaskType: "empresa",
      found: false,
    });
    expect(notFound.phase).toBe("not_found");
    expect(notFound.serviceLabel).toBe("Consulta Empresarial RUES / NIT");
  });

  it("3. shouldContinueAsyncPolling consulta cada 4s en running y se detiene al completar, fallar o vencer 5 min", () => {
    expect(shouldContinueAsyncPolling("running", 12000)).toBe(ASYNC_TRAMITE_POLL_INTERVAL_MS);
    expect(shouldContinueAsyncPolling(undefined, 0)).toBe(4000);
    expect(shouldContinueAsyncPolling("completed", 12000)).toBe(false);
    expect(shouldContinueAsyncPolling("failed", 12000)).toBe(false);
    expect(shouldContinueAsyncPolling("running", ASYNC_TRAMITE_MAX_POLL_DURATION_MS)).toBe(false);
  });

  it("4. getTramiteServiceLabel entrega etiquetas oficiales por tipo de trámite", () => {
    expect(getTramiteServiceLabel("predial")).toBe("Impuesto Predial Bogotá");
    expect(getTramiteServiceLabel("idu")).toBe("Paz y Salvo IDU Valorización");
    expect(getTramiteServiceLabel("cedula")).toBe("Verificación de Identidad y Antecedentes");
    expect(getTramiteServiceLabel("empresa")).toBe("Consulta Empresarial RUES / NIT");
    expect(getTramiteServiceLabel(null)).toBe("Trámite Oficial VECY");
  });

  it("5. Auditoría estática de propagación en webChatService.ts, janIA.ts, AsyncTramiteTrackerCard.tsx y JanIAConsole.tsx", () => {
    const webChatSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/webChatService.ts"),
      "utf-8",
    );
    expect(webChatSrc).toContain("asyncJobId?: string");
    expect(webChatSrc).toContain("asyncJobId: predialRace.jobId");
    expect(webChatSrc).toContain("asyncJobId: iduRace.jobId");

    const routerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routers/janIA.ts"),
      "utf-8",
    );
    expect(routerSrc).toContain("responseMetadata.asyncJobId = asyncJobId");
    expect(routerSrc).toContain("asyncJobId,");

    const cardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/components/jania/AsyncTramiteTrackerCard.tsx"),
      "utf-8",
    );
    expect(cardSrc).toContain("trpc.janIA.getAsyncTaskStatus.useQuery");
    expect(cardSrc).toContain("Descargar PDF Oficial");

    const consoleSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/JanIAConsole.tsx"),
      "utf-8",
    );
    expect(consoleSrc).toContain("AsyncTramiteTrackerCard");
    expect(consoleSrc).toContain("message.asyncJobId");
  });
});
