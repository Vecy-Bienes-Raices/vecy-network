import express, { type Express, type Request } from "express";
import path from "node:path";
import { getAsyncTaskStatus, resolveOwnedAsyncTaskPdf } from "./asyncTaskQueueService";

type AuthenticateDocumentRequest = (req: Request) => Promise<{ id: number } | null>;

export function registerJaniaDocumentRoutes(
  app: Express,
  uploadsDir: string,
  authenticate: AuthenticateDocumentRequest,
) {
  app.use("/uploads", (req, res, next) => {
    try {
      const relativePath = path.posix.normalize(`/${decodeURIComponent(req.path).replace(/\\/g, "/")}`);
      if (/^\/jania-docs(?:\/|$)/i.test(relativePath)) {
        return res.status(404).set("Cache-Control", "private, no-store").end();
      }
    } catch {
      return res.sendStatus(400);
    }
    next();
  }, express.static(uploadsDir));

  app.get("/api/janIA/tramites/:jobId/pdf", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const user = await authenticate(req).catch(() => null);
    if (!user) return res.sendStatus(401);
    const job = await getAsyncTaskStatus(req.params.jobId, `web-user-${user.id}`);
    const filePath = job && resolveOwnedAsyncTaskPdf(job);
    if (!filePath) return res.sendStatus(404);
    res.set("X-Content-Type-Options", "nosniff");
    return res.sendFile(filePath);
  });
}
