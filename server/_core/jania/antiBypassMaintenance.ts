/**
 * VECY NETWORK — SANEAMIENTO ANTI-BYPASS EN POSTGRESQL (v34.53)
 *
 * Mueve flyers de WhatsApp (flyers/wa_...) desde properties.images / propertyImages
 * hacia la bóveda privada amenities.privateFlyerUrls y limpia contactos/brókers externos
 * de properties.description y properties.name sin tocar rawText ni idUsuarioWhatsapp.
 */
import { eq, inArray, or, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { properties, propertyImages } from "../../../drizzle/schema";
import {
  extractPrivateFlyerUrls,
  filterPublicSafePropertyImages,
  isWhatsAppFlyerImageUrl,
  stripExternalBrokerContactsFromText,
} from "../../../shared/antiBypassSanitizer";

export interface AntiBypassCleanupResult {
  scanned: number;
  cleanedFlyers: number;
  cleanedDescriptions: number;
  movedImageRows: number;
  dryRun: boolean;
}

let startupSanitizeTriggered = false;

export async function sanitizeExistingCatalogAntiBypass(options?: {
  dryRun?: boolean;
  dbOverride?: any;
}): Promise<AntiBypassCleanupResult> {
  const dryRun = options?.dryRun === true;
  const db = options?.dbOverride ?? (await getDb());
  if (!db) {
    return { scanned: 0, cleanedFlyers: 0, cleanedDescriptions: 0, movedImageRows: 0, dryRun };
  }

  let flyerImageRows: Array<{ id: number; propertyId: number; imageUrl: string }> = [];
  try {
    flyerImageRows = await db
      .select({
        id: propertyImages.id,
        propertyId: propertyImages.propertyId,
        imageUrl: propertyImages.imageUrl,
      })
      .from(propertyImages)
      .where(sql`${propertyImages.imageUrl} ILIKE '%flyers/wa_%'`);
  } catch {
    flyerImageRows = [];
  }

  const flyerPropIdsFromTable = Array.from(new Set(flyerImageRows.map((r) => r.propertyId)));

  const candidateProps = await db
    .select({
      id: properties.id,
      name: properties.name,
      description: properties.description,
      images: properties.images,
      amenities: properties.amenities,
    })
    .from(properties)
    .where(
      or(
        sql`${properties.images}::text ILIKE '%flyers/wa_%'`,
        sql`${properties.description} ILIKE '%Contacto Broker%'`,
        sql`${properties.description} ILIKE '%Contacto Bróker%'`,
        sql`${properties.description} ILIKE '%Ficha Técnica Extraída%'`,
        sql`${properties.description} ILIKE '%INMO PROPIEDADES%'`,
        sql`${properties.description} ~* '(?:\\+?57[\\s.-]*)?(?:3\\d{2}|60\\d)[\\s.-]*\\d{3}[\\s.-]*\\d{4}'`,
        sql`${properties.name} ~* '(?:\\+?57[\\s.-]*)?(?:3\\d{2}|60\\d)[\\s.-]*\\d{3}[\\s.-]*\\d{4}'`,
        ...(flyerPropIdsFromTable.length > 0 ? [inArray(properties.id, flyerPropIdsFromTable)] : []),
      ),
    );

  let cleanedFlyers = 0;
  let cleanedDescriptions = 0;

  for (const prop of candidateProps) {
    const tableFlyers = flyerImageRows
      .filter((r) => r.propertyId === prop.id)
      .map((r) => r.imageUrl)
      .filter((u) => isWhatsAppFlyerImageUrl(u));

    const existingVault = extractPrivateFlyerUrls(prop.images, prop.amenities);
    const mergedVault = Array.from(new Set([...existingVault, ...tableFlyers]));
    const cleanImages = filterPublicSafePropertyImages(prop.images);
    const prevImagesList = Array.isArray(prop.images) ? prop.images : [];
    const hadFlyerInImages = prevImagesList.some((u: unknown) => isWhatsAppFlyerImageUrl(u));

    const prevName = String(prop.name || "");
    const nextName = stripExternalBrokerContactsFromText(prevName) || prevName;
    const prevDesc = String(prop.description || "");
    const nextDesc = prevDesc ? stripExternalBrokerContactsFromText(prevDesc) : "";

    const nameChanged = nextName !== prevName;
    const descChanged = prevDesc !== "" && nextDesc !== prevDesc;
    const imagesChanged = hadFlyerInImages;
    const vaultNeedsUpdate =
      mergedVault.length > 0 &&
      JSON.stringify(
        prop.amenities && typeof prop.amenities === "object" && !Array.isArray(prop.amenities)
          ? (prop.amenities as Record<string, unknown>).privateFlyerUrls || []
          : [],
      ) !== JSON.stringify(mergedVault);

    if (!nameChanged && !descChanged && !imagesChanged && !vaultNeedsUpdate) {
      continue;
    }

    if (imagesChanged || tableFlyers.length > 0) cleanedFlyers += 1;
    if (descChanged || nameChanged) cleanedDescriptions += 1;

    if (!dryRun) {
      const nextAmenities =
        prop.amenities && typeof prop.amenities === "object" && !Array.isArray(prop.amenities)
          ? { ...(prop.amenities as Record<string, unknown>) }
          : {};
      if (mergedVault.length > 0) {
        nextAmenities.privateFlyerUrls = mergedVault;
      }

      await db
        .update(properties)
        .set({
          ...(nameChanged ? { name: nextName } : {}),
          ...(descChanged ? { description: nextDesc || null } : {}),
          ...(imagesChanged ? { images: cleanImages.length > 0 ? cleanImages : null } : {}),
          ...(vaultNeedsUpdate ? { amenities: nextAmenities } : {}),
          updatedAt: new Date(),
        })
        .where(eq(properties.id, prop.id));
    }
  }

  let movedImageRows = flyerImageRows.length;
  if (!dryRun && flyerImageRows.length > 0) {
    try {
      const ids = flyerImageRows.map((r) => r.id);
      await db.delete(propertyImages).where(inArray(propertyImages.id, ids));
    } catch {
      movedImageRows = 0;
    }
  }

  if (!dryRun && (cleanedFlyers > 0 || cleanedDescriptions > 0 || movedImageRows > 0)) {
    try {
      const { invalidatePropertiesListCache, invalidatePropertyGetByIdCache } = await import(
        "../../routers/properties"
      );
      invalidatePropertiesListCache();
      invalidatePropertyGetByIdCache();
    } catch {
      // No bloquear si el router aún no se ha cargado
    }
  }

  return {
    scanned: candidateProps.length,
    cleanedFlyers,
    cleanedDescriptions,
    movedImageRows,
    dryRun,
  };
}

/**
 * Ejecuta la limpieza anti-bypass una sola vez al arrancar el servidor en producción/desarrollo.
 */
export async function ensureAntiBypassCatalogSanitizedOnce(): Promise<AntiBypassCleanupResult | null> {
  if (process.env.NODE_ENV === "test") return null;
  if (startupSanitizeTriggered) return null;
  startupSanitizeTriggered = true;

  try {
    const res = await sanitizeExistingCatalogAntiBypass({ dryRun: false });
    if (res.cleanedFlyers > 0 || res.cleanedDescriptions > 0 || res.movedImageRows > 0) {
      console.log(
        `[AntiBypass-Sanitize] ✅ Limpieza ejecutada: ${res.cleanedFlyers} flyers movidos a bóveda privada, ${res.cleanedDescriptions} descripciones sanitizadas, ${res.movedImageRows} filas de propertyImages depuradas (escaneados: ${res.scanned}).`,
      );
    }
    return res;
  } catch (err: any) {
    console.warn("[AntiBypass-Sanitize] ⚠️ Omitida limpieza inicial:", err?.message || err);
    return null;
  }
}
