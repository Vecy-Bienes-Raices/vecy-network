import { getDb } from "../db";
import { properties, requirements, propertyMatches } from "../../drizzle/schema";
import { and, eq, sql } from "drizzle-orm";
import { VECY_MIN_MATCH_SCORE } from "../../shared/const";
import {
  explicarMatch,
  extractTrueCityFromText,
  normalizeCanonicalCity,
  checkTransactionCompatibility,
  getRejectedPairsSet,
  isHollowListing,
  MATCH_POLICY_VERSION,
} from "../_core/matching";
import { getMatchAreaBounds } from "../../shared/colombianRealEstateParser";
import { extractFallbackDataFromText } from "../_core/janIA";

/**
 * Cruce masivo nocturno — Motor Doctrinal v28.0
 * Aplica el umbral de la Mesa y las condiciones indispensables del motor.
 * Actualiza los cruces vigentes y retira los inviables o vencidos.
 * NOTA DOCTRINAL: Sin notificaciones a WhatsApp. Los matches se gestionan en /admin.
 */
let isRematchRunning = false;

export async function runNightlyRematch() {
  if (isRematchRunning) {
    console.log("[NIGHTLY-REMATCH] Ya hay una ejecución en curso, saltando...");
    return;
  }
  isRematchRunning = true;
  console.log("[NIGHTLY-REMATCH v31.63] Iniciando cruce masivo doctrinal no bloqueante...");
  const db = await getDb();
  if (!db) {
    console.error("[NIGHTLY-REMATCH] No se pudo conectar a la base de datos.");
    isRematchRunning = false;
    return;
  }

  try {
    // Regla Doctrinal v32.58 / v33.12: Transición automática a 'expired' de requerimientos mayores a 15 días
    await db.execute(sql`UPDATE requirements SET status = 'expired' WHERE status = 'active' AND COALESCE(fecha_ultima_publicacion, "createdAt") < NOW() - INTERVAL '15 days'`);
    await db.execute(sql`DELETE FROM "propertyMatches" WHERE "requirementId" IN (SELECT id FROM requirements WHERE COALESCE(fecha_ultima_publicacion, "createdAt") < NOW() - INTERVAL '15 days') OR "propertyId" IN (SELECT id FROM properties WHERE COALESCE(fecha_ultima_publicacion, "createdAt") < NOW() - INTERVAL '15 days')`);

    const [activeReqs, availProps, existingMatchesRows] = await Promise.all([
      db
        .select()
        .from(requirements)
        .where(
          and(
            eq(requirements.status, "active"),
            sql`COALESCE(fecha_ultima_publicacion, "createdAt") >= NOW() - INTERVAL '15 days'`
          )
        ),
      db
        .select()
        .from(properties)
        .where(
          and(
            eq(properties.available, true),
            sql`COALESCE(fecha_ultima_publicacion, "createdAt") >= NOW() - INTERVAL '15 days'`
          )
        ),
      db
        .select({
          id: propertyMatches.id,
          requirementId: propertyMatches.requirementId,
          propertyId: propertyMatches.propertyId,
          matchScore: propertyMatches.matchScore,
          matchExplanation: propertyMatches.matchExplanation,
        })
        .from(propertyMatches),
    ]);

    const existingMatchesMap = new Map<
      string,
      { id: number; matchScore: string | null; matchExplanation: unknown }
    >();
    for (const row of existingMatchesRows) {
      existingMatchesMap.set(`${row.requirementId}-${row.propertyId}`, {
        id: row.id,
        matchScore: row.matchScore != null ? String(row.matchScore) : null,
        matchExplanation: row.matchExplanation,
      });
    }

    let deletedCount = 0;
    const deleteExistingMatchIfPresent = async (pairKey: string) => {
      const existing = existingMatchesMap.get(pairKey);
      if (!existing) return;
      try {
        await db.delete(propertyMatches).where(eq(propertyMatches.id, existing.id));
        existingMatchesMap.delete(pairKey);
        deletedCount++;
      } catch {}
    };

    console.log(
      `[NIGHTLY-REMATCH] ${activeReqs.length} reqs × ${availProps.length} props = ${
        activeReqs.length * availProps.length
      } pares a evaluar`
    );

    // Enriquecer con fallback igual que scan_all_matches.js
    const enrichedReqs = activeReqs.map((r) => {
      const cleanText = (r.rawText || "").replace(/[\t ]+/g, " ");
      const fb = extractFallbackDataFromText(cleanText);
      const city = extractTrueCityFromText(cleanText || r.name || "", r.ciudadDeseada || "");
      return {
        ...r,
        rawText: cleanText,
        _city: city ? normalizeCanonicalCity(city).toLowerCase() : null,
        presupuestoMax: r.presupuestoMax || fb.presupuestoMax || fb.budget,
        areaMin: r.areaMin || fb.areaMin || fb.area,
        habitacionesMin: r.habitacionesMin || fb.bedroomsMin || fb.bedrooms,
        parqueaderosMin: r.parqueaderosMin || fb.garages,
        zonaDeseada: r.zonaDeseada || fb.zone,
        tipoInmuebleDeseado: r.tipoInmuebleDeseado || fb.propertyType,
        tipoNegocioDeseado: r.tipoNegocioDeseado || fb.transactionType,
      };
    });

    const enrichedProps = availProps.map((p) => {
      const cleanText = (p.rawText || "").replace(/[\t ]+/g, " ");
      const fb = extractFallbackDataFromText(cleanText);
      const city = extractTrueCityFromText(cleanText || p.name || "", p.city || "");
      return {
        ...p,
        rawText: cleanText,
        _city: city ? normalizeCanonicalCity(city).toLowerCase() : null,
        price: p.price || fb.price,
        rentPrice: (p as any).rentPrice || (p as any).rent_price || fb.rentPrice,
        areaTotal: p.areaTotal || fb.area,
        bedrooms: p.bedrooms || fb.bedrooms,
        bathrooms: p.bathrooms || fb.bathrooms,
        garages: p.garages || fb.garages,
        propertyType: p.propertyType || fb.propertyType,
        transactionType: p.transactionType || fb.transactionType,
      };
    });

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const seenPairs = new Set<string>();

    const rejectedPairsSet = await getRejectedPairsSet();
    console.log(`[NIGHTLY-REMATCH v31.4] Pares vetados por feedback humano cargados: ${rejectedPairsSet.size}`);

    const CHUNK_SIZE = 5;
    for (let i = 0; i < enrichedReqs.length; i += CHUNK_SIZE) {
      const chunk = enrichedReqs.slice(i, i + CHUNK_SIZE);

      for (const req of chunk) {
        for (const prop of enrichedProps) {
          const pairKey = `${req.id}-${prop.id}`;
          if (seenPairs.has(pairKey)) continue;

          // Regla Doctrinal (15 Días de Vigencia v32.58/v33.12): Omitir demandas u ofertas de más de 15 días
          const reqRepCount = Number((req as any).republicacionesCount || 0);
          const reqEffectiveDate = (reqRepCount > 0 && (req as any).fechaUltimaPublicacion)
            ? (req as any).fechaUltimaPublicacion
            : ((req as any).fechaUltimaPublicacion || req.createdAt || (req as any).fechaExtraccion);
          const reqAgeDays = reqEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(reqEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
          if (reqAgeDays > 15) {
            skippedCount++;
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          const repCount = Number((prop as any).republicacionesCount || 0);
          const propEffectiveDate = (repCount > 0 && (prop as any).fechaUltimaPublicacion)
            ? (prop as any).fechaUltimaPublicacion
            : ((prop as any).fechaUltimaPublicacion || prop.createdAt);
          const propAgeDays = propEffectiveDate ? Math.max(0, Math.floor((Date.now() - new Date(propEffectiveDate).getTime()) / (1000 * 60 * 60 * 24))) : 0;
          if (propAgeDays > 15) {
            skippedCount++;
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          // Filtro Guardarraíl: si la propiedad en realidad es una demanda infiltrada, jamás emparejar
          const propLower = `${prop.rawText || ''} ${prop.name || ''}`.toLowerCase();
          const isPropActuallyDemand = /\b(?:busco|buscamos|se\s*busca|estoy\s*buscando|estamos\s*buscando|cliente\s*busca|para\s*compra\s*ya|solicito\s*para\s*compra|compro\s*apto|compro\s*casa|necesito\s*apto|requiero\s*apto)\b/i.test(propLower) &&
            !/\b(?:vendo|se\s*vende|ofrezco\s*(?:en\s*venta|en\s*arriendo)|se\s*arrienda|arriendo)\b/i.test(propLower);
          if (isPropActuallyDemand) {
            skippedCount++;
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          // Veto Doctrinal Humano (Tolerancia Cero): si fue descartado previamente, nunca reinsertar
          if (rejectedPairsSet.has(`${prop.id}_${req.id}`)) {
            skippedCount++;
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          // Filtro Doctrinal Anti-Publicaciones Huecas / Frases Sueltas (Doctrina v31.5 / v35.00)
          const propTextWords = String(prop.rawText || "").replace(/__is_sub_message__/gi, "").trim().split(/\s+/).filter(Boolean).length;
          const propCoreSpecs = (Number(prop.price || 0) > 0 || Number((prop as any).rentPrice || 0) > 0 ? 1 : 0)
            + (Number(prop.areaTotal || 0) > 0 ? 1 : 0)
            + (Number(prop.bedrooms || 0) > 0 ? 1 : 0)
            + (Number(prop.bathrooms || 0) > 0 ? 1 : 0);
          if (
            isHollowListing(prop.rawText, prop.name, prop.externalUrl).isHollow ||
            isHollowListing(req.rawText, req.name, req.enlaceOrigen).isHollow ||
            (propTextWords < 12 && propCoreSpecs < 2 && !/https?:\/\/[^\s]+/i.test(`${prop.rawText || ""} ${prop.externalUrl || ""}`))
          ) {
            skippedCount++;
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          // Pre-filtros rápidos (mismos que scan_all_matches, protegiendo rangos de habitaciones y áreas mal extraídas)
          if (req._city && prop._city && req._city !== prop._city) continue;
          const transScore = checkTransactionCompatibility(
            req.tipoNegocioDeseado,
            prop.transactionType
          );
          if (transScore === false) continue;
          const safeReqMinArea = getMatchAreaBounds(req.rawText || "", Number(req.areaMin || 0)).min;
          if (
            safeReqMinArea > 0 &&
            prop.areaTotal &&
            Number(prop.areaTotal) < safeReqMinArea
          )
            continue;
          const hasBedRange = Boolean(
            ((req as any).habitacionesMax && Number((req as any).habitacionesMax) > Number(req.habitacionesMin || 0)) ||
            /\d+\s*(?:a|-|o|hasta)\s*\d+\s*(?:hab|habitaciones|alcoba|alcobas|alc|dormitorio)/i.test(req.rawText || "")
          );
          if (
            !hasBedRange &&
            req.habitacionesMin &&
            prop.bedrooms &&
            Number(prop.bedrooms) !== Number(req.habitacionesMin)
          )
            continue;

          let exp: any;
          try {
            exp = explicarMatch(req, prop);
          } catch {
            exp = null;
          }

          if (!exp || exp.score < VECY_MIN_MATCH_SCORE || exp.blockers.length > 0) {
            skippedCount++;
            // Si el match existía previamente pero ahora es inviable o tiene blockers, purgarlo
            await deleteExistingMatchIfPresent(pairKey);
            continue;
          }

          seenPairs.add(pairKey);

          // UPSERT — inserta o actualiza score + explicación + ipc en O(1) usando existingMatchesMap (cero alertas WhatsApp)
          const existing = existingMatchesMap.get(pairKey);

          if (!existing) {
            const [inserted] = await db
              .insert(propertyMatches)
              .values({
                requirementId: req.id,
                propertyId: prop.id,
                matchScore: exp.score.toFixed(2),
                matchReason: `VECY CORE TS Scoring: ${exp.score.toFixed(2)}/100`,
                matchExplanation: exp,
                ipc: exp.ipc,
                status: "suggested",
                ownerConfirmed: false,
                seekerConfirmed: false,
              })
              .returning({ id: propertyMatches.id });
            existingMatchesMap.set(pairKey, {
              id: inserted.id,
              matchScore: exp.score.toFixed(2),
              matchExplanation: exp,
            });
            insertedCount++;
          } else {
            const storedScore = parseFloat(String(existing.matchScore));
            const storedEngineVersion = (existing.matchExplanation as any)?.engineVersion;
            if (Math.abs(storedScore - exp.score) > 0.01 || storedEngineVersion !== MATCH_POLICY_VERSION) {
              await db
                .update(propertyMatches)
                .set({
                  matchScore: exp.score.toFixed(2),
                  matchReason: `VECY CORE TS Scoring: ${exp.score.toFixed(2)}/100`,
                  matchExplanation: exp,
                  ipc: exp.ipc,
                })
                .where(eq(propertyMatches.id, existing.id));
              existingMatchesMap.set(pairKey, {
                id: existing.id,
                matchScore: exp.score.toFixed(2),
                matchExplanation: exp,
              });
              updatedCount++;
            }
          }
        }
      }

      const pct = Math.min(
        100,
        Math.round(((i + chunk.length) / enrichedReqs.length) * 100)
      );
      console.log(
        `[NIGHTLY-REMATCH ${pct}%] Procesados ${i + chunk.length}/${enrichedReqs.length} reqs | Nuevos: ${insertedCount} | Actualizados: ${updatedCount} | Depurados: ${deletedCount}`
      );
      // 🛡️ Pausa no bloqueante de 40ms cada 5 demandas para proteger el Event Loop de Baileys/Express
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    // Purga final de huérfanos o cruces antiguos que no fueron validados en esta corrida (v35.00)
    for (const [pairKey, row] of existingMatchesMap.entries()) {
      if (!seenPairs.has(pairKey)) {
        try {
          await db.delete(propertyMatches).where(eq(propertyMatches.id, row.id));
          deletedCount++;
        } catch {}
      }
    }

    console.log(
      `[NIGHTLY-REMATCH] ✅ Finalizado. Nuevos: ${insertedCount} | Actualizados: ${updatedCount} | Depurados: ${deletedCount} | Descartados: ${skippedCount}`
    );
  } catch (error: any) {
    console.error(
      "[NIGHTLY-REMATCH] Error durante el cruce masivo nocturno:",
      error.message || error
    );
  } finally {
    isRematchRunning = false;
  }
}

/**
 * Recalcula todos los matches existentes. Si el score cae < 80, los elimina.
 * Operación de mantenimiento, no destructiva por defecto.
 */
export async function recalculateAndCleanupMatches() {
  console.log("[MATCH-CLEANUP] Iniciando recalculo y limpieza de matches en BD...");
  const db = await getDb();
  if (!db) {
    console.error("[MATCH-CLEANUP] No se pudo conectar a la base de datos.");
    return;
  }

  try {
    const allMatches = await db
      .select({
        id: propertyMatches.id,
        propertyId: propertyMatches.propertyId,
        requirementId: propertyMatches.requirementId,
        matchScore: propertyMatches.matchScore,
      })
      .from(propertyMatches);

    const rejectedPairsSet = await getRejectedPairsSet();
    console.log(`[MATCH-CLEANUP] Encontrados ${allMatches.length} registros para evaluar. Pares vetados: ${rejectedPairsSet.size}`);
    let deletedCount = 0;
    let updatedCount = 0;

    for (const m of allMatches) {
      if (rejectedPairsSet.has(`${m.propertyId}_${m.requirementId}`)) {
        await db.delete(propertyMatches).where(eq(propertyMatches.id, m.id));
        deletedCount++;
        continue;
      }
      const [prop] = await db
        .select()
        .from(properties)
        .where(eq(properties.id, m.propertyId))
        .limit(1);
      const [req] = await db
        .select()
        .from(requirements)
        .where(eq(requirements.id, m.requirementId))
        .limit(1);

      if (!prop || !req) {
        await db.delete(propertyMatches).where(eq(propertyMatches.id, m.id));
        deletedCount++;
        continue;
      }

      let exp: any;
      try {
        exp = explicarMatch(req, prop);
      } catch {
        exp = null;
      }

      const newScore = exp ? exp.score : 0;
      const hasBlockers = exp ? exp.blockers.length > 0 : true;

      if (newScore < VECY_MIN_MATCH_SCORE || hasBlockers) {
        await db.delete(propertyMatches).where(eq(propertyMatches.id, m.id));
        deletedCount++;
      } else {
        const storedScore = parseFloat(String(m.matchScore));
        if (Math.abs(storedScore - newScore) > 0.5) {
          await db
            .update(propertyMatches)
            .set({ matchScore: newScore.toFixed(2), matchReason: `Recalculado v28.0: ${newScore.toFixed(0)}/100` })
            .where(eq(propertyMatches.id, m.id));
          updatedCount++;
        }
      }
    }

    console.log(
      `[MATCH-CLEANUP] Limpieza finalizada. Eliminados: ${deletedCount}, Actualizados: ${updatedCount}`
    );
  } catch (error: any) {
    console.error("[MATCH-CLEANUP] Error durante la limpieza:", error.message || error);
  }
}
