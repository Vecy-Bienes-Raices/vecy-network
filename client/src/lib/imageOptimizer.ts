function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Optimiza fotos de inmuebles en navegador (redimensiona a máx 1600px,
 * remueve metadatos EXIF/GPS al re-dibujar en Canvas y exporta WebP o JPEG).
 */
export async function optimizePropertyPhoto(file: File, maxDim: number = 1600): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    return file;
  }
  try {
    const img = await loadImageFromFile(file);
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const webpBlob = await canvasToBlob(canvas, "image/webp", 0.84);
    const blob = webpBlob && webpBlob.type === "image/webp"
      ? webpBlob
      : await canvasToBlob(canvas, "image/jpeg", 0.85);
    if (!blob) return file;

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const baseName = (file.name || "foto").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.${ext}`, { type: blob.type, lastModified: Date.now() });
  } catch {
    return file;
  }
}

/**
 * Recorta una imagen propia a avatar circular transparente en PNG (gratis e ilimitado).
 */
export async function cropCircularPngAvatar(file: File, size: number = 512): Promise<File> {
  const img = await loadImageFromFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo procesar la imagen en este navegador.");

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
  ctx.restore();

  const blob = await canvasToBlob(canvas, "image/png");
  if (!blob) throw new Error("No se pudo generar el avatar circular PNG.");
  const baseName = (file.name || "avatar").replace(/\.[^.]+$/, "");
  return new File([blob], `${baseName}-circular.png`, { type: "image/png", lastModified: Date.now() });
}
