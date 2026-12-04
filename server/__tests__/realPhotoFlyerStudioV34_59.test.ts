import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  addUserRealPropertyPhoto,
  clearUserRealPropertyPhotos,
  detectWhiteLabelFlyerIntent,
  extractPropertyFlyerSpecs,
  generateCustomUserCreativeImage,
  getUserRealPropertyPhotos,
} from "../_core/jania/creativeStudioImageService";
import { resolveSafeUploadedWebPhotoPath } from "../_core/jania/handlers/webChatService";

const createdFilesToCleanup: string[] = [];
const TEST_USER_ID = "573009998877@s.whatsapp.net";

function makeSyntheticPhotoBuffer(rgb: [number, number, number]): Buffer {
  const py = `
import sys, base64
from io import BytesIO
from PIL import Image
r, g, b = map(int, sys.argv[1:4])
im = Image.new("RGB", (640, 480), (r, g, b))
buf = BytesIO()
im.save(buf, "JPEG", quality=85)
sys.stdout.write(base64.b64encode(buf.getvalue()).decode("ascii"))
`;
  const b64 = execFileSync("python3", ["-c", py, String(rgb[0]), String(rgb[1]), String(rgb[2])], {
    encoding: "utf-8",
  });
  return Buffer.from(b64, "base64");
}

function getJpegDimensions(filePath: string): { width: number; height: number } {
  const out = execFileSync(
    "python3",
    ["-c", 'import sys, json; from PIL import Image; im = Image.open(sys.argv[1]); print(json.dumps({"width": im.width, "height": im.height}))', filePath],
    { encoding: "utf-8" },
  );
  return JSON.parse(out.trim());
}

afterEach(() => {
  clearUserRealPropertyPhotos(TEST_USER_ID);
  for (const p of createdFilesToCleanup.splice(0, createdFilesToCleanup.length)) {
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }
});

describe("VECY v34.59 — Flyers con 1 a 4 Fotos Reales del Inmueble y Modo Marca Blanca ($0 COP)", () => {
  it("1. generateCustomUserCreativeImage genera flyer HD 1080x1080 con 1 foto real y con 4 fotos reales", async () => {
    const p1 = makeSyntheticPhotoBuffer([180, 90, 40]);
    const p2 = makeSyntheticPhotoBuffer([40, 120, 180]);
    const p3 = makeSyntheticPhotoBuffer([60, 160, 90]);
    const p4 = makeSyntheticPhotoBuffer([140, 70, 160]);

    const res1 = await generateCustomUserCreativeImage({
      userPrompt: "Hazme un flyer apartamento en venta Cedritos $480.000.000 COP 95 m2 3 alcobas 2 baños 1 garaje estrato 4",
      userPhotoBuffers: [p1],
    });
    createdFilesToCleanup.push(res1.filePath);
    expect(res1.usedRealPhotoCount).toBe(1);
    expect(res1.brandMode).toBe("vecy");
    expect(res1.buffer.length).toBeGreaterThan(5000);
    expect(getJpegDimensions(res1.filePath)).toEqual({ width: 1080, height: 1080 });

    const res4 = await generateCustomUserCreativeImage({
      userPrompt: "Crea un flyer casa en Chía 180 m2 3 alcobas 3 baños 2 garajes $790.000.000 COP",
      userPhotoBuffers: [p1, p2, p3, p4],
    });
    createdFilesToCleanup.push(res4.filePath);
    expect(res4.usedRealPhotoCount).toBe(4);
    expect(res4.caption).toContain("4 foto(s) del inmueble");
    expect(getJpegDimensions(res4.filePath)).toEqual({ width: 1080, height: 1080 });
  });

  it("2. Modo Marca Blanca (detectWhiteLabelFlyerIntent + generateCustomUserCreativeImage) omite marcas/teléfonos de VECY", async () => {
    const prompt = "Hazme un flyer marca blanca para Inmobiliaria Andes contacto 3104445566 apartamento Chico 120 m2 $850 millones";
    const wl = detectWhiteLabelFlyerIntent(prompt);
    expect(wl.brandMode).toBe("whitelabel");
    expect(wl.brandName).toBe("Inmobiliaria Andes");
    expect(wl.contactPhone).toBe("+57 310 444 5566");

    const p1 = makeSyntheticPhotoBuffer([30, 90, 140]);
    const res = await generateCustomUserCreativeImage({
      userPrompt: prompt,
      userPhotoBuffers: [p1],
      brandMode: wl.brandMode,
      brandName: wl.brandName,
      contactPhone: wl.contactPhone,
    });
    createdFilesToCleanup.push(res.filePath);

    expect(res.brandMode).toBe("whitelabel");
    expect(res.caption).toContain("MARCA BLANCA");
    expect(res.caption).toContain("Inmobiliaria Andes");
    expect(res.caption).not.toContain("VECY");
    expect(res.caption).not.toContain("316 656 9719");
    expect(getJpegDimensions(res.filePath)).toEqual({ width: 1080, height: 1080 });
  });

  it("3. Bandeja por usuario acumula máximo 4 fotos recientes y limpia correctamente", () => {
    const b = makeSyntheticPhotoBuffer([100, 100, 100]);
    for (let i = 1; i <= 5; i++) {
      const tray = addUserRealPropertyPhoto(TEST_USER_ID, b, `foto_${i}`);
      expect(tray.maxPhotos).toBe(4);
    }
    const stored = getUserRealPropertyPhotos(TEST_USER_ID);
    expect(stored.length).toBe(4);
    clearUserRealPropertyPhotos(TEST_USER_ID);
    expect(getUserRealPropertyPhotos(TEST_USER_ID)).toEqual([]);
  });

  it("4. extractPropertyFlyerSpecs extrae atributos clave y resolveSafeUploadedWebPhotoPath bloquea path traversal", () => {
    const specs = extractPropertyFlyerSpecs(
      "Apartamento 115 m2 con 3 alcobas, 2 baños, 2 garajes en estrato 5",
    );
    expect(specs).toEqual(["115 m²", "3 Alcobas", "2 Baños", "2 Garajes", "Estrato 5"]);

    expect(resolveSafeUploadedWebPhotoPath("/uploads/../../etc/passwd")).toBeNull();
    expect(resolveSafeUploadedWebPhotoPath("https://evil.com/photo.jpg")).toBeNull();
    expect(resolveSafeUploadedWebPhotoPath("/uploads/no_existe_v34_59.jpg")).toBeNull();
  });

  it("5. Auditoría estática en dmHandler.ts, webChatService.ts, janIA.ts y JanIAConsole.tsx", () => {
    const dmSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/dmHandler.ts"),
      "utf-8",
    );
    expect(dmSrc).toContain("addUserRealPropertyPhoto");
    expect(dmSrc).toContain("getUserRealPropertyPhotos");
    expect(dmSrc).toContain("marcaBlanca");

    const webSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/webChatService.ts"),
      "utf-8",
    );
    expect(webSrc).toContain("getUserRealPropertyPhotos");
    expect(webSrc).toContain("detectWhiteLabelFlyerIntent");

    const routerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/routers/janIA.ts"),
      "utf-8",
    );
    expect(routerSrc).toContain("photoUrls");
    expect(routerSrc).toContain("resolveSafeUploadedWebPhotoPath");

    const consoleSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/JanIAConsole.tsx"),
      "utf-8",
    );
    expect(consoleSrc).toContain("multiple");
    expect(consoleSrc).toContain("photoUrls: uploadedUrls");
  });
});
