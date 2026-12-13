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
  mediaIds?: string[];
  coverImageBuffer?: Buffer | null;
}

export type MediaAuthorizationChecker = (mediaId: string) => boolean | Promise<boolean>;
export type CleanOfferPdfLookup = (
  publicRef: string,
) => Promise<{ publicRef: string; offer: CleanOfferPdfInput; isCurrent: boolean } | null>;

let registeredAuthChecker: MediaAuthorizationChecker | null = null;
let registeredCleanOfferPdfLookup: CleanOfferPdfLookup | null = null;
const MEDIA_REGISTRY = new Map<string, { fullPath: string; thumbPath: string; mimeType: string; propertyId: number }>();

export function registerMediaAuthorizationChecker(checker: MediaAuthorizationChecker): void {
  registeredAuthChecker = checker;
}

export function registerCleanOfferPdfLookup(lookup: CleanOfferPdfLookup): void {
  registeredCleanOfferPdfLookup = lookup;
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
    if (!fs.existsSync(fullPath) || !fs.existsSync(thumbPath)) {
      throw new Error("No se generaron la copia limpia y su miniatura.");
    }
  } catch {
    fs.rmSync(fullPath, { force: true });
    fs.rmSync(thumbPath, { force: true });
    throw new Error("No fue posible limpiar la foto. Adjunta una copia nueva para publicar.");
  } finally {
    if (fs.existsSync(tmpSrc)) {
      try {
        fs.unlinkSync(tmpSrc);
      } catch {
        // ignore
      }
    }
  }

  hydrateVaultIndexFromDisk();
  MEDIA_REGISTRY.set(mediaId, {
    fullPath,
    thumbPath,
    mimeType: "image/jpeg",
    propertyId: params.propertyId,
  });
  persistVaultIndex();

  return {
    mediaId,
    photoUrl: `/api/bolsa/media/${mediaId}`,
    thumbUrl: `/api/bolsa/media/${mediaId}?variant=thumb`,
    exifStripped: true,
    mimeType: "image/jpeg",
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

  if (!(await checker(cleanId))) {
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
  const contentWidth = 595.28 - margin * 2;
  let y = 795;

  page.drawText("VECY BIENES RAICES — FICHA COMERCIAL", {
    x: margin,
    y,
    size: 13,
    font: bold,
    color: gold,
  });
  y -= 18;
  page.drawText(`Referencia: ${asciiSafe(offer.publicRef)}`, {
    x: margin,
    y,
    size: 10,
    font: bold,
    color: dark,
  });
  y -= 12;
  page.drawLine({ start: { x: margin, y }, end: { x: 547, y }, thickness: 1, color: gold });
  y -= 14;

  // Incrustar la misma foto de portada aprobada (cuando exista y sea válida)
  let coverBuffer: Buffer | null = offer.coverImageBuffer || null;
  if (!coverBuffer && Array.isArray(offer.mediaIds)) {
    for (const mId of offer.mediaIds) {
      const asset = await readApprovedMediaAsset(mId, "full");
      if (asset?.buffer && asset.buffer.length > 0) {
        coverBuffer = asset.buffer;
        break;
      }
    }
  }

  if (coverBuffer && coverBuffer.length > 0) {
    try {
      let embeddedImage: any = null;
      const isPng =
        coverBuffer.length >= 8 &&
        coverBuffer[0] === 0x89 &&
        coverBuffer[1] === 0x50 &&
        coverBuffer[2] === 0x4e &&
        coverBuffer[3] === 0x47;
      if (isPng) {
        embeddedImage = await pdfDoc.embedPng(coverBuffer);
      } else {
        try {
          embeddedImage = await pdfDoc.embedJpg(coverBuffer);
        } catch {
          // pdf-lib 1.17 falla leyendo algunos SOF en JPEG minimalistas/re-codificados: convertir a PNG limpio vía Pillow
          try {
            const tmpIn = path.join(getCleanMediaVaultDir(), `.tmp_pdf_in_${crypto.randomBytes(4).toString("hex")}`);
            const tmpOut = `${tmpIn}.png`;
            fs.writeFileSync(tmpIn, coverBuffer);
            await execFileAsync(
              "python3",
              ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], format='PNG')", tmpIn, tmpOut],
              { timeout: 6000 },
            );
            const pngBuf = fs.existsSync(tmpOut) ? fs.readFileSync(tmpOut) : null;
            if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
            if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
            if (pngBuf && pngBuf.length > 0) {
              embeddedImage = await pdfDoc.embedPng(pngBuf);
            }
          } catch {
            embeddedImage = null;
          }
        }
      }
      if (embeddedImage) {
        const dims = embeddedImage.scale(1);
        const rawRatio = dims.width > 0 ? dims.height / dims.width : 0.6;
        const drawHeight = Math.min(220, Math.max(120, Math.round(contentWidth * rawRatio)));
        page.drawImage(embeddedImage, {
          x: margin,
          y: y - drawHeight,
          width: contentWidth,
          height: drawHeight,
        });
        y -= drawHeight + 18;
      }
    } catch {
      // Si la portada falla al decodificarse, se omite por completo sin dibujar recuadro vacío
    }
  }

  page.drawText(asciiSafe(offer.title).slice(0, 85), {
    x: margin,
    y,
    size: 15,
    font: bold,
    color: dark,
  });
  y -= 20;

  const isRent = String(offer.transactionType || "").toLowerCase().includes("arriendo");
  const rawAmt = isRent && Number(offer.rentPrice || 0) > 0 ? offer.rentPrice : offer.price;
  const formattedPrice =
    rawAmt && Number(rawAmt) > 0
      ? `$${Math.round(Number(rawAmt)).toLocaleString("es-CO")} ${offer.currency || "COP"}`
      : "Consultar con VECY";

  const rows = [
    `Tipo / Modalidad: ${asciiSafe(offer.propertyType)} en ${asciiSafe(offer.transactionType)}`,
    `Ubicacion General: ${asciiSafe(offer.city)} — ${asciiSafe(offer.generalZone)}`,
    `Valor Referencia: ${formattedPrice}`,
    `Especificaciones: Area ${asciiSafe(offer.areaTotal || "N/E")} m2 | Alcobas ${offer.bedrooms ?? "N/E"} | Banos ${offer.bathrooms ?? "N/E"} | Garajes ${offer.garages ?? "N/E"} | Estrato ${offer.stratum ?? "N/E"}`,
  ];

  for (const line of rows) {
    page.drawText(line.slice(0, 95), { x: margin, y, size: 10.5, font, color: dark });
    y -= 16;
  }

  y -= 6;
  page.drawText("Descripcion:", { x: margin, y, size: 11, font: bold, color: dark });
  y -= 15;

  const words = asciiSafe(offer.description).split(" ");
  let currentLine = "";
  for (const w of words) {
    if ((currentLine + " " + w).trim().length > 88) {
      page.drawText(currentLine.trim(), { x: margin, y, size: 10, font, color: muted });
      y -= 13;
      currentLine = w;
      if (y < 120) break;
    } else {
      currentLine = (currentLine + " " + w).trim();
    }
  }
  if (currentLine.trim() && y >= 120) {
    page.drawText(currentLine.trim(), { x: margin, y, size: 10, font, color: muted });
    y -= 16;
  }

  if (Array.isArray(offer.features) && offer.features.length > 0 && y >= 105) {
    page.drawText("Caracteristicas:", { x: margin, y, size: 11, font: bold, color: dark });
    y -= 14;
    page.drawText(asciiSafe(offer.features.join(" · ")).slice(0, 92), {
      x: margin,
      y,
      size: 10,
      font,
      color: muted,
    });
  }

  page.drawLine({ start: { x: margin, y: 82 }, end: { x: 547, y: 82 }, thickness: 0.75, color: gold });
  page.drawText("Contacto autorizado: VECY BIENES RAICES (+57 316 656 9719)", {
    x: margin,
    y: 65,
    size: 9.5,
    font: bold,
    color: dark,
  });
  page.drawText("Ficha comercial VECY. Gestion exclusiva por nuestros canales oficiales.", {
    x: margin,
    y: 50,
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
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");

      let lookup = registeredCleanOfferPdfLookup;
      if (!lookup) {
        const { getApprovedCleanOfferInternalByPublicRef, isCurrentPublicCleanOffer, toPublicCleanOfferPayload } = await import(
          "./cleanListingPilotService"
        );
        lookup = async (ref: string) => {
          const internalOffer = getApprovedCleanOfferInternalByPublicRef(ref);
          if (!internalOffer) return null;
          const offer = toPublicCleanOfferPayload(internalOffer);
          const isCurrent = await isCurrentPublicCleanOffer(offer);
          return {
            publicRef: internalOffer.publicRef,
            offer: { ...offer, mediaIds: internalOffer.mediaIds },
            isCurrent,
          };
        };
      }

      const resolved = await lookup(publicRef);
      if (!resolved || !resolved.isCurrent) {
        return res.status(404).json({ error: "Ficha PDF retirada o pendiente de aprobación" });
      }
      const pdfBuffer = await generateCleanOfferPdfBuffer(resolved.offer);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="Ficha_VECY_${resolved.publicRef}.pdf"`);
      return res.status(200).send(pdfBuffer);
    } catch {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "Ficha PDF no disponible" });
    }
  });
}
