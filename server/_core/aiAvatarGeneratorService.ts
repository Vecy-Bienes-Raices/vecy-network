import fs from "fs";
import path from "path";

function escapeXml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getInitials(name: string): string {
  const clean = String(name || "IA").replace(/\bIA\b/gi, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "IA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function buildAgentAvatarSvg(params: {
  name: string;
  gender?: "female" | "male";
  primaryColor?: string;
  secondaryColor?: string;
}): string {
  const primary = /^#[0-9a-fA-F]{6}$/.test(params.primaryColor || "") ? params.primaryColor! : "#d4af37";
  const secondary = /^#[0-9a-fA-F]{6}$/.test(params.secondaryColor || "") ? params.secondaryColor! : "#0c0c0e";
  const initials = escapeXml(getInitials(params.name));
  const label = escapeXml((params.name || "Agente IA").slice(0, 18));
  const accentShift = params.gender === "male" ? "#38bdf8" : "#f5d77f";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="32%" cy="28%" r="75%">
      <stop offset="0%" stop-color="${primary}" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="${secondary}" stop-opacity="0.98"/>
      <stop offset="100%" stop-color="#050507"/>
    </radialGradient>
    <linearGradient id="ring" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${primary}"/>
      <stop offset="50%" stop-color="${accentShift}"/>
      <stop offset="100%" stop-color="${primary}"/>
    </linearGradient>
    <clipPath id="circ">
      <circle cx="256" cy="256" r="244"/>
    </clipPath>
  </defs>
  <g clip-path="url(#circ)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <circle cx="256" cy="196" r="88" fill="${primary}" fill-opacity="0.22"/>
    <circle cx="256" cy="190" r="64" fill="#18181b" stroke="${primary}" stroke-width="5"/>
    <path d="M126 420 C126 322 184 282 256 282 C328 282 386 322 386 420 Z" fill="#18181b" stroke="${primary}" stroke-width="5"/>
    <text x="256" y="210" text-anchor="middle" font-family="Arial, sans-serif" font-size="60" font-weight="800" fill="${primary}">${initials}</text>
    <rect x="128" y="392" width="256" height="44" rx="22" fill="${secondary}" fill-opacity="0.88" stroke="${primary}" stroke-opacity="0.65" stroke-width="2"/>
    <text x="256" y="421" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#ffffff">${label}</text>
  </g>
  <circle cx="256" cy="256" r="244" fill="none" stroke="url(#ring)" stroke-width="14"/>
</svg>`;
}

export async function generateCustomAgentAvatar(params: {
  userId: number;
  name: string;
  gender?: "female" | "male";
  primaryColor?: string;
  secondaryColor?: string;
}): Promise<{ avatarUrl: string; filename: string; mimeType: string }> {
  const svg = buildAgentAvatarSvg(params);
  const avatarsDir = path.resolve(process.cwd(), "public/uploads/avatars");
  if (!fs.existsSync(avatarsDir)) {
    fs.mkdirSync(avatarsDir, { recursive: true });
  }
  const filename = `agent_avatar_${params.userId}_${Date.now()}.svg`;
  const fullPath = path.join(avatarsDir, filename);
  fs.writeFileSync(fullPath, svg, "utf-8");
  return {
    avatarUrl: `/uploads/avatars/${filename}`,
    filename,
    mimeType: "image/svg+xml",
  };
}
