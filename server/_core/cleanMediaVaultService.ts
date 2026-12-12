import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

const execFileAsync = promisify(execFile);

export interface SavedCleanMediaResult {
  mediaId: string;
  photoUrl: string;
  thumbUrl: string;
  exifStripped: boolean;
  mimeType: string;
}

export interface CleanOfferPdfInput {
  publicRef: string;
  propertyType: string;
  transactionType: string;
  city: string;
  generalZone: string;
  title: string;
  description: string;
  price?: string | null;
  rentPrice?: string | null;
  currency?: string | null;
  areaTotal?: string | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  garages?: number | null;
  stratum?: number | null;
  features?: string[];
}

export type MediaAuthorizationChecker = (mediaId: string) => boolean;

let registeredAuthChecker: MediaAuthorizationChecker | null = null;
const MEDIA_REGISTRY = new Map<string, { fullPath: string; thumbPath: string; mimeType: string; propertyId: number }>();

export function registerMediaAuthorizationChecker(checker: MediaAuthorizationChecker): void {
  registeredAuthChecker = checker;
}

export function getCleanMediaVaultDir(): string {
  const custom = String(process.env.VECY_CLEAN_MEDIA_DIR || "").trim();
  const dir = custom ? path.resolve(custom) : path.resolve(process.cwd(), "private_clean_media");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getVaultIndexPath(): string {
  return path.join(getCleanMediaVaultDir(), "media_index.json");
}

function persistVaultIndex(): void {
  try {
    const obj: Record<string, { fullPath: string; thumbPath: string; mimeType: string; propertyId: number }> = {};
    for (const [k, v] of MEDIA_REGISTRY.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(getVaultIndexPath(), JSON.stringify(obj, null, 2), "utf8");
  } catch {
    // ignore index write errors
  }
}

function hydrateVaultIndexFromDisk(): void {
  const idxPath = getVaultIndexPath();
  if (!fs.existsSync(idxPath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(idxPath, "utf8")) as Record<
      string,
      { fullPath: string; thumbPath: string; mimeType: string; propertyId: number }
    >;
    for (const [k, v] of Object.entries(parsed || {})) {
      if (v && v.fullPath && v.thumbPath) {
        MEDIA_REGISTRY.set(k, v);
      }
    }
  } catch {
    // ignore corrupt index
  }
}

/**
 * Genera una copia aprobada sin metadatos EXIF/GPS y su miniatura dentro de la bóveda controlada por VECY,
 * bajo un identificador opaco (sin rutas ni nombres del origen).
 */
export async function stripImageMetadataAndSaveApprovedCopy(params: {
  sourceBuffer: Buffer;
  mimeType?: string;
  propertyId: number;
  publicRef: string;
}): Promise<SavedCleanMediaResult> {
  const vaultDir = getCleanMediaVaultDir();
  const mediaId = `vcm_${crypto.randomBytes(8).toString("hex")}`;
  const fullPath = path.join(vaultDir, `${mediaId}.jpg`);
  const thumbPath = path.join(vaultDir, `${mediaId}_thumb.jpg`);

  const tmpSrc = path.join(vaultDir, `.tmp_${mediaId}`);
  fs.writeFileSync(tmpSrc, params.sourceBuffer);

  let exifStripped = false;
  try {
    const pyScript = [
      "import sys",
      "from PIL import Image",
      "src, dst_full, dst_thumb = sys.argv[1], sys.argv[2], sys.argv[3]",
      "with Image.open(src) as im:",
      "    clean = im.convert('RGB')",
      "    clean.save(dst_full, format='JPEG', quality=88)",
      "    thumb = clean.copy()",
      "    thumb.thumbnail((480, 480))",
      "    thumb.save(dst_thumb, format='JPEG', quality=82)",
    ].join("\n");
    await execFileAsync("python3", ["-c", pyScript, tmpSrc, fullPath, thumbPath], {
      timeout: 8000,
    });
    exifStripped = fs.existsSync(fullPath) && fs.existsSync(thumbPath);
  } catch {
    exifStripped = false;
  } finally {
    if (fs.existsSync(tmpSrc)) {
      try {
        fs.unlinkSync(tmpSrc);
      } catch {
        // ignore
      }
    }
  }

  if (!exifStripped) {
    fs.writeFileSync(fullPath, params.sourceBuffer);
    fs.writeFileSync(thumbPath, params.sourceBuffer);
  }

  MEDIA_REGISTRY.set(mediaId, {
    fullPath,
    thumbPath,
    mimeType: exifStripped ? "image/jpeg" : params.mimeType || "image/jpeg",
    propertyId: params.propertyId,
  });
  persistVaultIndex();

  return {
    mediaId,
    photoUrl: `/api/bolsa/media/${mediaId}`,
    thumbUrl: `/api/bolsa/media/${mediaId}?variant=thumb`,
    exifStripped,
    mimeType: exifStripped ? "image/jpeg" : params.mimeType || "image/jpeg",
  };
}

export async function readApprovedMediaAsset(
  mediaId: string,
  variant: "full" | "thumb" = "full",
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const cleanId = String(mediaId || "").trim();
  if (!/^vcm_[a-f0-9]{16}$/i.test(cleanId)) {
    return null;
  }

  if (!MEDIA_REGISTRY.has(cleanId)) {
    hydrateVaultIndexFromDisk();
  }

  let checker = registeredAuthChecker;
  if (!checker) {
    const mod = await import("./cleanListingPilotService");
    checker = mod.isMediaIdAuthorized;
  }

  if (!checker(cleanId)) {
    return null;
  }

  const entry = MEDIA_REGISTRY.get(cleanId);
  if (!entry) return null;

  const targetPath = variant === "thumb" ? entry.thumbPath : entry.fullPath;
  if (!fs.existsSync(targetPath)) {
    return null;
  }

  return {
    buffer: fs.readFileSync(targetPath),
    mimeType: entry.mimeType || "image/jpeg",
  };
}

export function resetCleanMediaVaultForTests(): void {
  MEDIA_REGISTRY.clear();
  const custom = String(process.env.VECY_CLEAN_MEDIA_DIR || "").trim();
  if (custom && fs.existsSync(custom)) {
    try {
      fs.rmSync(custom, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

function asciiSafe(text: string): string {
  return String(text || "")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Genera el PDF limpio de una oferta de la Bolsa Colaborativa usando únicamente
 * campos aprobados y VECY BIENES RAÍCES (+57 316 656 9719) como único canal de contacto.
 */
export async function generateCleanOfferPdfBuffer(offer: CleanOfferPdfInput): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const gold = rgb(0.75, 0.58, 0.25);
  const dark = rgb(0.1, 0.1, 0.12);
  const muted = rgb(0.38, 0.38, 0.42);
  const margin = 48;
  let y = 790;

  page.drawText("VECY BIENES RAICES — FICHA LIMPIA BOLSA COLABORATIVA", {
    x: margin,
    y,
    size: 13,
    font: bold,
    color: gold,
  });
  y -= 20;
  page.drawText(`Referencia Publica: ${asciiSafe(offer.publicRef)}`, {
    x: margin,
    y,
    size: 10,
    font: bold,
    color: dark,
  });
  y -= 16;
  page.drawLine({ start: { x: margin, y }, end: { x: 547, y }, thickness: 1, color: gold });
  y -= 24;

  page.drawText(asciiSafe(offer.title).slice(0, 85), {
    x: margin,
    y,
    size: 15,
    font: bold,
    color: dark,
  });
  y -= 22;

  const isRent = String(offer.transactionType || "").toLowerCase().includes("arriendo");
  const rawAmt = isRent && Number(offer.rentPrice || 0) > 0 ? offer.rentPrice : offer.price;
  const formattedPrice =
    rawAmt && Number(rawAmt) > 0
      ? `$${Math.round(Number(rawAmt)).toLocaleString("es-CO")} ${offer.currency || "COP"}`
      : "Consultar con Mesa VECY";

  const rows = [
    `Tipo / Modalidad: ${asciiSafe(offer.propertyType)} en ${asciiSafe(offer.transactionType)}`,
    `Ubicacion General: ${asciiSafe(offer.city)} — ${asciiSafe(offer.generalZone)}`,
    `Valor Referencia: ${formattedPrice}`,
    `Especificaciones: Area ${asciiSafe(offer.areaTotal || "N/E")} m2 | Alcobas ${offer.bedrooms ?? "N/E"} | Banos ${offer.bathrooms ?? "N/E"} | Garajes ${offer.garages ?? "N/E"} | Estrato ${offer.stratum ?? "N/E"}`,
  ];

  for (const line of rows) {
    page.drawText(line.slice(0, 95), { x: margin, y, size: 10.5, font, color: dark });
    y -= 18;
  }

  y -= 8;
  page.drawText("Descripcion Aprobada:", { x: margin, y, size: 11, font: bold, color: dark });
  y -= 16;

  const words = asciiSafe(offer.description).split(" ");
  let currentLine = "";
  for (const w of words) {
    if ((currentLine + " " + w).trim().length > 88) {
      page.drawText(currentLine.trim(), { x: margin, y, size: 10, font, color: muted });
      y -= 14;
      currentLine = w;
      if (y < 140) break;
    } else {
      currentLine = (currentLine + " " + w).trim();
    }
  }
  if (currentLine.trim() && y >= 140) {
    page.drawText(currentLine.trim(), { x: margin, y, size: 10, font, color: muted });
    y -= 18;
  }

  if (Array.isArray(offer.features) && offer.features.length > 0 && y >= 120) {
    page.drawText("Caracteristicas:", { x: margin, y, size: 11, font: bold, color: dark });
    y -= 15;
    page.drawText(asciiSafe(offer.features.join(" · ")).slice(0, 92), {
      x: margin,
      y,
      size: 10,
      font,
      color: muted,
    });
  }

  page.drawLine({ start: { x: margin, y: 88 }, end: { x: 547, y: 88 }, thickness: 0.75, color: gold });
  page.drawText("Unico Canal Autorizado de Contacto y Visitas: VECY BIENES RAICES (+57 316 656 9719)", {
    x: margin,
    y: 70,
    size: 9.5,
    font: bold,
    color: dark,
  });
  page.drawText("Ficha limpia de circulacion controlada. Prohibido el contacto directo o puenteo comercial.", {
    x: margin,
    y: 55,
    size: 8.5,
    font,
    color: muted,
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

/**
 * Monta en Express los endpoints controlados por VECY para medios aprobados (foto y miniatura)
 * y PDF limpio de la Bolsa Colaborativa. Si la ficha fue retirada o revocada, responden 404 no-store.
 */
export function registerBolsaMediaAndPdfRoutes(app: any): void {
  app.get("/api/bolsa/media/:mediaId", async (req: any, res: any) => {
    try {
      const mediaId = String(req.params?.mediaId || "").trim();
      const variant = req.query?.variant === "thumb" ? "thumb" : "full";
      const asset = await readApprovedMediaAsset(mediaId, variant);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (!asset) {
        return res.status(404).json({ error: "Imagen retirada o no autorizada" });
      }
      res.setHeader("Content-Type", asset.mimeType || "image/jpeg");
      return res.status(200).send(asset.buffer);
    } catch {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Imagen no disponible" });
    }
  });

  app.get("/api/bolsa/ficha/:publicRef/pdf", async (req: any, res: any) => {
    try {
      const publicRef = decodeURIComponent(String(req.params?.publicRef || "").trim());
      const { getApprovedCleanOfferByPublicRef } = await import("./cleanListingPilotService");
      const cleanOffer = getApprovedCleanOfferByPublicRef(publicRef);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (!cleanOffer) {
        return res.status(404).json({ error: "Ficha PDF retirada o pendiente de aprobación" });
      }
      const pdfBuffer = await generateCleanOfferPdfBuffer(cleanOffer);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="Ficha_Limpia_${cleanOffer.publicRef}.pdf"`);
      return res.status(200).send(pdfBuffer);
    } catch {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Ficha PDF no disponible" });
    }
  });
}
