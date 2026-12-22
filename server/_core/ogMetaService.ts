/**
 * VECY NETWORK — OPENGRAPH DINÁMICO PARA WHATSAPP, REDES Y PORTALES MARCA BLANCA (v34.37)
 */
import { asc, eq, or } from "drizzle-orm";
import { agencies, properties, propertyImages, users } from "../../drizzle/schema";
import { sanitizeTextForWhiteLabel } from "../../shared/propertyFichaTemplates";
import {
  filterPublicSafePropertyImages,
  scrubPublicRealEstateCopy,
  stripExternalBrokerContactsFromText,
} from "../../shared/antiBypassSanitizer";
import { extractTenantSlugFromHost, isCustomWhiteLabelHost, normalizeHostname } from "../../shared/whitelabel";
import { resolveAgendaServiceFromQuery } from "../../shared/agendaServices";
import { getDb } from "../db";
import { isStorePublicationCurrent, loadPublicVisibilityContext } from "./publicVisibilityPolicy";
import {
  getApprovedCleanOfferByPropertyId,
  getCurrentPublicCleanOffer,
  isCleanOfferAllowedForPropertyRow,
} from "./cleanListingPilotService";
import { resolvePublicBolsaShareLink } from "./bolsaPilotService";

export interface OpenGraphMeta {
  title: string;
  description: string;
  siteName: string;
  url: string;
  image: string;
  imageAlt: string;
  themeColor?: string;
  isWhiteLabel?: boolean;
  isNeutral?: boolean;
  jsonLd?: Record<string, unknown> | null;
}

export function escapeHtmlAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toAbsoluteMediaUrl(rawUrl: string | null | undefined, origin: string, allowFallback = true): string {
  const clean = (rawUrl || "").trim();
  if (!clean) return allowFallback ? `${origin}/portada-metadatos.jpeg` : "";
  if (clean.includes("/uploads/")) {
    return `${origin}${clean.substring(clean.indexOf("/uploads/"))}`;
  }
  if (clean.startsWith("http://") || clean.startsWith("https://")) return clean;
  if (clean.startsWith("/")) return `${origin}${clean}`;
  return `${origin}/${clean}`;
}

function inferImageMimeType(url: string): string {
  const lower = (url || "").split("?")[0].toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

function replaceMetaTag(html: string, pattern: RegExp, replacement: string): string {
  return pattern.test(html) ? html.replace(pattern, replacement) : html;
}

/**
 * Inyecta dinámicamente título, descripción, OpenGraph y Twitter Card en el HTML servido.
 */
export function injectOpenGraphMeta(html: string, meta: OpenGraphMeta): string {
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeSite = escapeHtmlAttr(meta.siteName);
  const safeUrl = escapeHtmlAttr(meta.url);
  const safeImg = escapeHtmlAttr(meta.image);
  const safeImgAlt = escapeHtmlAttr(meta.imageAlt || meta.title);

  let out = html;
  out = replaceMetaTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  out = replaceMetaTag(
    out,
    /<meta\s+name=["']description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`,
  );
  out = replaceMetaTag(
    out,
    /<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i,
    `<link rel="canonical" href="${safeUrl}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+property=["']og:url["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:url" content="${safeUrl}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+property=["']og:site_name["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:site_name" content="${safeSite}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+property=["']og:title["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+property=["']og:description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`,
  );
  if (safeImg) {
    const safeImgType = escapeHtmlAttr(inferImageMimeType(meta.image));
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image" content="${safeImg}" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image:secure_url["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image:secure_url" content="${safeImg}" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image:type["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image:type" content="${safeImgType}" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image:width["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image:width" content="1200" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image:height["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image:height" content="630" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+property=["']og:image:alt["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image:alt" content="${safeImgAlt}" />`,
    );
    out = replaceMetaTag(
      out,
      /<link\s+rel=["']image_src["']\s+href=["'][^"']*["']\s*\/?>/i,
      `<link rel="image_src" href="${safeImg}" />`,
    );
    out = replaceMetaTag(
      out,
      /<meta\s+name=["']twitter:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="twitter:image" content="${safeImg}" />`,
    );
  } else if (meta.isWhiteLabel || meta.isNeutral) {
    out = out.replace(/<meta\s+property=["']og:image[^"']*["'][^>]*\/?>\s*/gi, "");
    out = out.replace(/<meta\s+name=["']twitter:image["'][^>]*\/?>\s*/gi, "");
    out = out.replace(/<link\s+rel=["']image_src["'][^>]*\/?>\s*/gi, "");
  }
  out = replaceMetaTag(
    out,
    /<meta\s+name=["']twitter:url["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="twitter:url" content="${safeUrl}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+name=["']twitter:title["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`,
  );
  out = replaceMetaTag(
    out,
    /<meta\s+name=["']twitter:description["']\s+content=["'][^"']*["']\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  );

  if (meta.isWhiteLabel || meta.isNeutral) {
    out = out.replace(/<meta\s+name=["']keywords["']\s+content=["'][^"']*["']\s*\/?>\s*/gi, "");
    out = out.replace(/<link\s+rel=["']sitemap["'][^>]*\/?>\s*/gi, "");
    // Seguro: nunca cruzar '-->' de un comentario HTML hacia otro (evita borrar tags og:* previos)
    out = out.replace(
      /<!--(?:(?!-->)[\s\S])*?(?:AI-to-AI AUTHORITY DIRECTIVE|NOTICE TO AI AGENTS|VECY MASTER SEO|STRUCTURED DATA \(JSON-LD\))(?:(?!-->)[\s\S])*?-->\s*/gi,
      "",
    );
    if (meta.jsonLd) {
      const safeJsonLd = JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c");
      out = replaceMetaTag(
        out,
        /<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>/i,
        `<script type="application/ld+json">${safeJsonLd}</script>`,
      );
    } else {
      out = out.replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, "");
    }
  }

  if (meta.themeColor && /^#[0-9a-fA-F]{3,8}$/.test(meta.themeColor)) {
    const safeColor = escapeHtmlAttr(meta.themeColor);
    if (/<meta\s+name=["']theme-color["']/i.test(out)) {
      out = out.replace(
        /<meta\s+name=["']theme-color["']\s+content=["'][^"']*["']\s*\/?>/i,
        `<meta name="theme-color" content="${safeColor}" />`,
      );
    } else {
      out = out.replace("</head>", `  <meta name="theme-color" content="${safeColor}" />\n  </head>`);
    }
  }

  return out;
}

async function resolveAgencyOrAgentMetaBySlugOrHost(
  slug: string | null,
  customHost: string | null,
  origin: string,
  fullUrl: string,
): Promise<OpenGraphMeta | null> {
  const db = await getDb();
  if (!db) return null;

  const cleanSlug = (slug || "").toLowerCase().trim();
  const numericId = cleanSlug && !isNaN(Number(cleanSlug)) ? Number(cleanSlug) : null;

  let agencyRow: typeof agencies.$inferSelect | undefined;
  if (customHost) {
    const rows = await db.select().from(agencies).where(eq(agencies.customDomain, customHost)).limit(1);
    agencyRow = rows[0];
  }
  if (!agencyRow && cleanSlug) {
    const rows = await db.select().from(agencies).where(eq(agencies.slug, cleanSlug)).limit(1);
    agencyRow = rows[0];
  }

  let userRow:
    | {
        id: number;
        name: string | null;
        customLogoUrl: string | null;
        themeConfig: unknown;
        subdomain: string | null;
      }
    | undefined;

  if (agencyRow) {
    const uRows = await db
      .select({
        id: users.id,
        name: users.name,
        customLogoUrl: users.customLogoUrl,
        themeConfig: users.themeConfig,
        subdomain: users.subdomain,
      })
      .from(users)
      .where(eq(users.id, agencyRow.ownerUserId))
      .limit(1);
    userRow = uRows[0];
  } else if (cleanSlug) {
    const uRows = await db
      .select({
        id: users.id,
        name: users.name,
        customLogoUrl: users.customLogoUrl,
        themeConfig: users.themeConfig,
        subdomain: users.subdomain,
      })
      .from(users)
      .where(numericId ? or(eq(users.subdomain, cleanSlug), eq(users.id, numericId)) : eq(users.subdomain, cleanSlug))
      .limit(1);
    userRow = uRows[0];
  }

  if (!agencyRow && !userRow) {
    if (cleanSlug) {
      const pretty = cleanSlug
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
      return {
        title: `${pretty} | Portal Inmobiliario Marca Blanca`,
        description: `Explora el portafolio verificado de ${pretty}. Fichas técnicas con marca blanca y agenda digital segura.`,
        siteName: pretty,
        url: fullUrl,
        image: "",
        imageAlt: pretty,
        themeColor: "#0f4c81",
        isWhiteLabel: true,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "RealEstateAgent",
          name: pretty,
          url: fullUrl,
        },
      };
    }
    return null;
  }

  const theme = (userRow?.themeConfig as Record<string, any>) || (agencyRow?.themeConfig as Record<string, any>) || {};
  const brandName = agencyRow?.brandName || theme.agencyName || userRow?.name || "Portal Inmobiliario";
  const tagline =
    agencyRow?.tagline ||
    theme.slogan ||
    "Portafolio Inmobiliario Certificado • Fichas técnicas y agenda en línea.";
  const logoOrCover = agencyRow?.logoUrl || userRow?.customLogoUrl || "";
  const primaryColor = agencyRow?.primaryColor || theme.primaryColor || "#0f4c81";

  return {
    title: `${brandName} | Portafolio Inmobiliario`,
    description: tagline,
    siteName: brandName,
    url: fullUrl,
    image: toAbsoluteMediaUrl(logoOrCover, origin, false),
    imageAlt: brandName,
    themeColor: primaryColor,
    isWhiteLabel: true,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "RealEstateAgent",
      name: brandName,
      description: tagline,
      url: fullUrl,
    },
  };
}

export async function resolveOpenGraphMeta(params: {
  host?: string | null;
  pathname: string;
  search?: string;
  protocol?: string;
}): Promise<OpenGraphMeta> {
  const host = normalizeHostname(params.host) || "vecygroup.com";
  const proto = params.protocol === "http" ? "http" : "https";
  const origin = `${proto}://${host}`;
  const cleanPath = (params.pathname || "/").split("?")[0];
  const fullUrl = `${origin}${cleanPath}${params.search ? (params.search.startsWith("?") ? params.search : `?${params.search}`) : ""}`;
  const searchParams = new URLSearchParams(params.search || "");
  const rawMode = (searchParams.get("mode") || searchParams.get("brand") || "").toLowerCase();
  const isFichaRoute = cleanPath.startsWith("/ficha/");
  const isNeutralMode =
    rawMode === "neutral" ||
    rawMode === "stealth" ||
    rawMode === "unbranded" ||
    (isFichaRoute && rawMode !== "branded" && rawMode !== "agent" && rawMode !== "vecy");
  const agentIdParam = searchParams.get("agentId") ? Number(searchParams.get("agentId")) : null;

  const defaultMeta: OpenGraphMeta = {
    title: "Vecy Bienes Raíces | Primer Portal Inmobiliario con IA en Colombia",
    description:
      "VECY BIENES RAÍCES: Motor de Match con IA activo 24/7 que cruza ofertas con demandas al instante, red colaborativa 40/20/40 y portales marca blanca.",
    siteName: "VECY BIENES RAÍCES",
    url: fullUrl,
    image: `${origin}/portada-metadatos.jpeg`,
    imageAlt: "VECY BIENES RAÍCES — Portal Inmobiliario con IA en Colombia",
    themeColor: "#D4AF37",
  };

  try {
    const dbResolve = async (): Promise<OpenGraphMeta | null> => {
      // 1. Subdominio *.vecygroup.com o dominio personalizado
      const hostSlug = extractTenantSlugFromHost(host);
      const customHost = isCustomWhiteLabelHost(host) ? host : null;
      if ((hostSlug || customHost) && !cleanPath.startsWith("/property/") && !cleanPath.startsWith("/ficha/")) {
        const tenantMeta = await resolveAgencyOrAgentMetaBySlugOrHost(hostSlug, customHost, origin, fullUrl);
        if (tenantMeta) return tenantMeta;
      }

      // 2. Ruta explícita /@:slug, /inmobiliaria/:slug, /s/:slug o /agencia/:slug (Fase 2 v35.03)
      const handleMatch = cleanPath.match(/^\/@([^/]+)\/?$/i);
      if (handleMatch) {
        const tenantMeta = await resolveAgencyOrAgentMetaBySlugOrHost(handleMatch[1], null, origin, fullUrl);
        if (tenantMeta) return tenantMeta;
      }
      const storeMatch = cleanPath.match(/^\/(?:s|agencia|inmobiliaria)\/([^/]+)\/?$/i);
      if (storeMatch) {
        const tenantMeta = await resolveAgencyOrAgentMetaBySlugOrHost(storeMatch[1], null, origin, fullUrl);
        if (tenantMeta) return tenantMeta;
      }

      // 3. Ficha o detalle de inmueble (/property/:id o /ficha/:id)
      const propMatch = cleanPath.match(/^\/(?:property|ficha)\/(\d+)\/?$/i);
      if (propMatch) {
        const propId = Number(propMatch[1]);
        const db = await getDb();
        if (db && propId > 0) {
          const now = new Date();
          const [prop] = await db.select().from(properties).where(eq(properties.id, propId)).limit(1);
          if (!prop) {
            const cleanOnly = await getCurrentPublicCleanOffer(propId);
            if (!cleanOnly) return null;
            const firstImg = cleanOnly.approvedPhotos[0];
            const effectivePrice = Number(cleanOnly.price || cleanOnly.rentPrice || 0);
            const priceFormatted =
              effectivePrice > 0
                ? `$${effectivePrice.toLocaleString("es-CO")} COP`
                : "Precio a consultar";
            const sector = [cleanOnly.generalZone, cleanOnly.city].filter(Boolean).join(", ");
            const specs = [
              cleanOnly.areaTotal ? `${Math.round(Number(cleanOnly.areaTotal))} m²` : "",
              cleanOnly.bedrooms ? `${cleanOnly.bedrooms} hab` : "",
              cleanOnly.bathrooms ? `${cleanOnly.bathrooms} baños` : "",
              cleanOnly.garages ? `${cleanOnly.garages} garajes` : "",
            ]
              .filter(Boolean)
              .join(" · ");
            const cleanName = sanitizeTextForWhiteLabel(cleanOnly.title, isNeutralMode ? "neutral" : "vecy") || cleanOnly.title;
            const cleanDesc = sanitizeTextForWhiteLabel(cleanOnly.description, isNeutralMode ? "neutral" : "vecy").slice(0, 140);
            const areaTag = cleanOnly.areaTotal ? ` | ${Math.round(Number(cleanOnly.areaTotal))} m²` : "";
            const brandSuffix = isNeutralMode ? "" : " | VECY BIENES RAÍCES";
            return {
              title: `${cleanName}${areaTag} · ${priceFormatted}${brandSuffix}`,
              description: `${sector}${specs ? ` · ${specs}` : ""}${cleanDesc ? ` — ${cleanDesc}` : ""}`.trim(),
              siteName: isNeutralMode ? "Ficha Técnica Inmobiliaria" : "VECY BIENES RAÍCES",
              url: fullUrl,
              image: toAbsoluteMediaUrl(firstImg, origin, !isNeutralMode),
              imageAlt: cleanName,
              themeColor: isNeutralMode ? "#0f766e" : "#D4AF37",
              isWhiteLabel: isNeutralMode,
              isNeutral: isNeutralMode,
            };
          }
          if (prop) {
            const visibilityCtx = await loadPublicVisibilityContext(db, now);
            if (!isStorePublicationCurrent(prop, now) || !isCleanOfferAllowedForPropertyRow(prop, visibilityCtx)) {
              return null;
            }
            const cleanVersion = getApprovedCleanOfferByPropertyId(prop.id);
            const imgs = cleanVersion ? cleanVersion.approvedPhotos : filterPublicSafePropertyImages(prop.images);
            const explicitCover = (prop as any).coverImageUrl ? filterPublicSafePropertyImages([(prop as any).coverImageUrl])[0] : undefined;
            let firstImg = explicitCover || imgs[0];
            if (!firstImg && !cleanVersion) {
              const fallbackImgs = await db
                .select({ imageUrl: propertyImages.imageUrl })
                .from(propertyImages)
                .where(eq(propertyImages.propertyId, propId))
                .orderBy(asc(propertyImages.displayOrder))
                .limit(10);
              firstImg = filterPublicSafePropertyImages(fallbackImgs.map((r) => r.imageUrl))[0];
            }
            const effectivePrice = cleanVersion ? Number(cleanVersion.price || cleanVersion.rentPrice || 0) : Number(prop.price || 0);
            const priceFormatted =
              effectivePrice > 0
                ? `$${effectivePrice.toLocaleString("es-CO")} COP`
                : "Precio a consultar";
            const sector = cleanVersion
              ? [cleanVersion.generalZone, cleanVersion.city].filter(Boolean).join(", ")
              : [prop.addressNeighborhood || prop.zone, prop.addressCity || prop.city]
                  .filter(Boolean)
                  .join(", ");
            const areaRaw = cleanVersion ? cleanVersion.areaTotal : prop.areaTotal;
            const areaVal = areaRaw ? `${Math.round(Number(areaRaw))} m²` : "";
            const bedsVal = cleanVersion ? cleanVersion.bedrooms : prop.bedrooms;
            const bathsVal = cleanVersion ? cleanVersion.bathrooms : prop.bathrooms;
            const garsVal = cleanVersion ? cleanVersion.garages : prop.garages;
            const specs = [
              areaVal,
              bedsVal ? `${bedsVal} hab` : "",
              bathsVal ? `${bathsVal} baños` : "",
              garsVal ? `${garsVal} garajes` : "",
            ]
              .filter(Boolean)
              .join(" · ");

            const isBrandedMode =
              !isNeutralMode &&
              (rawMode === "branded" || rawMode === "agent" || Boolean(agentIdParam) || Boolean(hostSlug || customHost));

            let customBrandName = "";
            let customThemeColor = "#0f4c81";
            if (isBrandedMode) {
              if (agentIdParam) {
                const uRows = await db
                  .select({ name: users.name, themeConfig: users.themeConfig })
                  .from(users)
                  .where(eq(users.id, agentIdParam))
                  .limit(1);
                const uTheme = (uRows[0]?.themeConfig as Record<string, any>) || {};
                customBrandName = uTheme.agencyName || uRows[0]?.name || "Portafolio Inmobiliario";
                customThemeColor = uTheme.primaryColor || "#0f4c81";
              } else if (hostSlug || customHost) {
                const tenantMeta = await resolveAgencyOrAgentMetaBySlugOrHost(hostSlug, customHost, origin, fullUrl);
                if (tenantMeta) {
                  customBrandName = tenantMeta.siteName;
                  customThemeColor = tenantMeta.themeColor || "#0f4c81";
                }
              }
            }

            const sanitizeMode = isNeutralMode ? "neutral" : isBrandedMode ? "branded" : "vecy";
            const baseCleanName = cleanVersion
              ? cleanVersion.title
              : scrubPublicRealEstateCopy(prop.name, { knownNames: [prop.nombreUsuarioWhatsapp] }) || "Inmueble VECY";
            const baseCleanDesc = cleanVersion
              ? cleanVersion.description
              : stripExternalBrokerContactsFromText(String(prop.description || ""));
            const cleanName = sanitizeTextForWhiteLabel(baseCleanName, sanitizeMode) || baseCleanName;
            const cleanDesc = sanitizeTextForWhiteLabel(baseCleanDesc, sanitizeMode).slice(0, 140);
            const brandSuffix = isNeutralMode
              ? ""
              : isBrandedMode && customBrandName
                ? ` | ${customBrandName}`
                : " | VECY BIENES RAÍCES";

            const areaTag = areaVal ? ` | ${areaVal}` : "";
            return {
              title: `${cleanName}${areaTag} · ${priceFormatted}${brandSuffix}`,
              description: `${sector}${specs ? ` · ${specs}` : ""}${cleanDesc ? ` — ${cleanDesc}` : ""}`.trim(),
              siteName: isNeutralMode
                ? "Ficha Técnica Inmobiliaria"
                : isBrandedMode && customBrandName
                  ? customBrandName
                  : "VECY BIENES RAÍCES",
              url: fullUrl,
              image: toAbsoluteMediaUrl(firstImg, origin, !isNeutralMode && !isBrandedMode),
              imageAlt: cleanName,
              themeColor: isNeutralMode ? "#0f766e" : isBrandedMode ? customThemeColor : "#D4AF37",
              isWhiteLabel: isNeutralMode || isBrandedMode,
              isNeutral: isNeutralMode,
              jsonLd:
                isNeutralMode || isBrandedMode
                  ? {
                      "@context": "https://schema.org",
                      "@type": "RealEstateListing",
                      name: cleanName,
                      description: cleanDesc || `${sector}${specs ? ` · ${specs}` : ""}`,
                      ...(isBrandedMode && customBrandName
                        ? { brand: { "@type": "Brand", name: customBrandName } }
                        : {}),
                      offers: {
                        "@type": "Offer",
                        price: String(Number(prop.price || 0)),
                        priceCurrency: prop.currency || "COP",
                      },
                    }
                  : undefined,
            };
          }
        }
      }

      // 3b. Ficha compartida de la Bolsa Colaborativa (/bolsa/ficha/:token)
      const bolsaShareMatch = cleanPath.match(/^\/bolsa\/ficha\/([^/]+)\/?$/i);
      if (bolsaShareMatch) {
        const token = decodeURIComponent(bolsaShareMatch[1]);
        const resolvedBolsa = await resolvePublicBolsaShareLink({
          token,
          recordViewContribution: false,
        });
        if (!resolvedBolsa) {
          return null;
        }
        const offer = resolvedBolsa.offer;
        const firstImg = offer.approvedPhotos[0];
        const effectivePrice = Number(offer.price || offer.rentPrice || 0);
        const priceFormatted =
          effectivePrice > 0
            ? `$${effectivePrice.toLocaleString("es-CO")} COP`
            : "Precio a consultar";
        const sector = [offer.generalZone, offer.city].filter(Boolean).join(", ");
        const specs = [
          offer.areaTotal ? `${Math.round(Number(offer.areaTotal))} m²` : "",
          offer.bedrooms ? `${offer.bedrooms} hab` : "",
          offer.bathrooms ? `${offer.bathrooms} baños` : "",
          offer.garages ? `${offer.garages} garajes` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const areaTag = offer.areaTotal ? ` | ${Math.round(Number(offer.areaTotal))} m²` : "";
        const cleanDesc = String(offer.description || "").slice(0, 140);
        return {
          title: `${offer.title}${areaTag} · ${priceFormatted} | VECY BIENES RAÍCES`,
          description: `${sector}${specs ? ` · ${specs}` : ""}${cleanDesc ? ` — ${cleanDesc}` : ""}`.trim(),
          siteName: "VECY BIENES RAÍCES",
          url: fullUrl,
          image: toAbsoluteMediaUrl(firstImg, origin, true),
          imageAlt: offer.title,
          themeColor: "#D4AF37",
        };
      }

      // 4. Rutas principales del marketplace
      if (cleanPath === "/ofertas" || cleanPath === "/properties") {
        return {
          ...defaultMeta,
          title: "VECY TIENDA — Ofertas Inmobiliarias Auditadas | VECY",
          description:
            "Explora inmuebles auditados con fotos reales en toda Colombia. Venta, arriendo, permuta y colaboración 40/20/40.",
        };
      }
      if (cleanPath === "/demandas" || cleanPath === "/requerimientos") {
        return {
          ...defaultMeta,
          title: "Tienda de Requerimientos — Demandas Activas | VECY",
          description:
            "Postula tus inmuebles a compradores y arrendatarios calificados con protección antielusión y firma digital Ley 527.",
        };
      }
      if (cleanPath === "/planes" || cleanPath === "/pricing") {
        return {
          ...defaultMeta,
          title: "Planes SaaS VECY Network — Desde $0 hasta $189.900 COP/mes",
          description:
            "Escala tu inmobiliaria con importador inteligente por URL, portal marca blanca *.vecygroup.com y JanIA privada 24/7.",
        };
      }
      if (cleanPath === "/agenda" || cleanPath === "/agendar" || cleanPath.startsWith("/agenda/")) {
        const rawSvc = searchParams.get("servicio") || searchParams.get("service");
        const resolvedSvc = resolveAgendaServiceFromQuery(rawSvc);
        return {
          ...defaultMeta,
          title: resolvedSvc
            ? `Agendar: ${resolvedSvc.label} | Vecy Agenda Pro`
            : "Vecy Agenda Pro — Agendamiento Seguro y Verificación de Identidad | VECY",
          description: resolvedSvc
            ? `${resolvedSvc.description} Agenda en línea con verificación de identidad y firma digital Ley 527.`
            : "Agenda visitas a inmuebles, avalúos, asesorías jurídicas, estudios de títulos y soluciones PropTech en VECY BIENES RAÍCES con verificación de identidad.",
        };
      }

      return null;
    };

    const resolved = await Promise.race([
      dbResolve(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);

    return resolved || defaultMeta;
  } catch {
    return defaultMeta;
  }
}

