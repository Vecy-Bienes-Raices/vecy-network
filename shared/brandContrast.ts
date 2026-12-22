export interface BrandContrastResult {
  ratio: number;
  level: "AAA" | "AA" | "LOW";
  isReadable: boolean;
  recommendedTextOnPrimary: "#000000" | "#ffffff";
  warning: string | null;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  if (!hex || typeof hex !== "string") return null;
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isFinite(r + g + b) ? [r, g, b] : null;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isFinite(r + g + b) ? [r, g, b] : null;
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

export function computeContrastRatio(colorA: string, colorB: string): number {
  const a = parseHexToRgb(colorA);
  const b = parseHexToRgb(colorB);
  if (!a || !b) return 1;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function pickReadableTextColor(bgHex: string): "#000000" | "#ffffff" {
  const whiteRatio = computeContrastRatio(bgHex, "#ffffff");
  const blackRatio = computeContrastRatio(bgHex, "#000000");
  return blackRatio >= whiteRatio ? "#000000" : "#ffffff";
}

export function evaluateBrandContrast(
  primaryColor: string,
  secondaryColor: string,
): BrandContrastResult {
  const ratio = computeContrastRatio(primaryColor, secondaryColor);
  const recommendedTextOnPrimary = pickReadableTextColor(primaryColor);
  if (ratio >= 7) {
    return { ratio, level: "AAA", isReadable: true, recommendedTextOnPrimary, warning: null };
  }
  if (ratio >= 4.5) {
    return { ratio, level: "AA", isReadable: true, recommendedTextOnPrimary, warning: null };
  }
  return {
    ratio,
    level: "LOW",
    isReadable: false,
    recommendedTextOnPrimary,
    warning: `Contraste bajo (${ratio}:1). Te sugerimos usar un color primario más claro u oscuro respecto al fondo para facilitar la lectura (mínimo recomendado 4.5:1).`,
  };
}
