import type { JanIAResult } from "./types";

export const LISTING_REACTIONS = {
  property: { sale: "🏷️", rent: "🗝️", exchange: "🔀" },
  requirement: { sale: "🔎", rent: "📋", exchange: "🔁" },
} as const;

const CAPTURE_EMOJIS = new Set<string>([
  ...Object.values(LISTING_REACTIONS.property),
  ...Object.values(LISTING_REACTIONS.requirement),
]);

export function isListingCaptureEmoji(emoji: string): boolean {
  return CAPTURE_EMOJIS.has(emoji);
}

export function getCapturedListingReaction(result: JanIAResult): string | undefined {
  const kind = result.savedType;
  if (!result.inserted || !result.savedId || !kind) return undefined;
  if (result.captureItems && result.captureItems.length > 1) return undefined;
  const type = String(result.extractedData?.transactionType || result.extractedData?.tipoNegocioDeseado || "").toLowerCase();
  const legacy = result.reactionEmoji;
  if (/permuta|aporte/.test(type) || (!type && (legacy === "🔀" || legacy === "🔄"))) return LISTING_REACTIONS[kind].exchange;
  if (/arriend|alquil|renta/.test(type) || (!type && (legacy === "👌" || legacy === "✏️"))) return LISTING_REACTIONS[kind].rent;
  if (/vent|compra/.test(type) || (!type && (legacy === "👍" || legacy === "📝"))) return LISTING_REACTIONS[kind].sale;
  return undefined;
}
