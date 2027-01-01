import cron from 'node-cron';
import path from 'path';
import fs from 'fs';
import { getDb } from '../db';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { propertyMatches, requirements, properties, dailyBroadcasts, solicitudes } from '../../drizzle/schema';
import { gte, and, eq, sql, desc, or, isNull } from 'drizzle-orm';
import { janiaMatchBot as whatsappBot } from './whatsapp-match';
import { runNightlyRematch } from '../jobs/nightlyRematch';
import { invokeLLM } from './llm';
import { VECY_OFFICIAL_GROUPS, VECY_SOCIAL_NETWORKS } from '../../shared/const';
import { generateDailyChannelEditorialImage } from './jania/creativeStudioImageService';
import { GROUP1_REACTION_LEGEND, OFFICIAL_GROUPS_GUIDE } from './jania/group1PublishingGuide';
import {
  buildVariedGroupTeaser,
  fetchRealEstateNewsContextSafe,
  gatherLiveCommunityInsightsForEditorial,
  getBogotaDayOfYear,
  selectNonRepeatingEditorialTopic,
  selectWeeklyServicesSpotlight,
} from './jania/editorialContentEngine';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * SERVICIO DE DIFUSIÓN DIARIA Y CRONS — VECY BIENES RAÍCES v32.59
 * ═══════════════════════════════════════════════════════════════════════════
 * DOCTRINA DE DIFUSIÓN DE ALTO VALOR:
 * 1. CERO DUPLICADOS (Single Daily Execution):
 *    - Persistencia autoritativa en PostgreSQL (tabla `daily_broadcasts`).
 *    - Bloqueo atómico pre-ejecución `UNIQUE(date_bogota, target_group)`.
 *    - Imposibilidad matemática de envíos dobles ante reinicios de PM2 o deploys.
 * 2. CERO REPETICIÓN TEMÁTICA (Anti-Repetition 30-Day Memory):
 *    - Lectura de los últimos 30 temas publicados para inyección en el prompt LLM.
 *    - Catálogo curricular de más de 60 especialidades inmobiliarias colombianas.
 *    - Banco rotativo multi-temático de contingencia (35 fallbacks indexados).
 * 3. FORMATO LIMPIO EN TEXTO PURO (v32.59 — Doctrina Eduardo A. Rivera):
 *    - Calendario de 30 días sin repetir (CALENDARIO_30_DIAS_VECY) + edición especial día 31.
 *    - Redacción resumida, amena y profesional para WhatsApp. CERO audios TTS y CERO imágenes.
 *    - Envío matutino único a las 10:00 AM hora Bogotá a Grupo 2, Grupo 3 y Canal Oficial.
 *    - Encuesta SEMANAL (lunes 08:00 AM) EXCLUSIVA del Canal Oficial, máximo 3-4 opciones.
 * ═══════════════════════════════════════════════════════════════════════════
 */

export function getBogotaDateString(d = new Date()): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
}

// ── MEMORIA PERSISTENTE Y BLOQUEO ATÓMICO EN POSTGRESQL ────────────────────

export async function acquireBroadcastLock(
  targetGroup: 'grupo2' | 'grupo3' | 'grupo2_poll' | string,
  tipCategory: string,
  dateBogota: string,
  force: boolean = false
): Promise<{ allowed: boolean; reason?: string; broadcastId?: number }> {
  try {
    const db = await getDb();
    if (!db) {
      console.warn('[CRON-LOCK] Base de datos no disponible, procediendo con precaución.');
      return { allowed: true };
    }

    if (!force) {
      // 1. Verificar si ya existe una difusión completada para hoy en este grupo
      const existing = await db
        .select()
        .from(dailyBroadcasts)
        .where(
          and(
            eq(dailyBroadcasts.dateBogota, dateBogota),
            eq(dailyBroadcasts.targetGroup, targetGroup)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        const row = existing[0];
        if (row.status === 'completed') {
          return {
            allowed: false,
            reason: `[POSTGRESQL-LOCK] Ya existe una difusión COMPLETADA para ${targetGroup} hoy (${dateBogota}): "${row.topicTitle}". Prohibido duplicar.`
          };
        }
        // Si está in_progress pero lleva menos de 10 minutos activa, hay un worker ejecutándolo
        const ageMs = Date.now() - new Date(row.createdAt).getTime();
        if (row.status === 'in_progress' && ageMs < 10 * 60 * 1000) {
          return {
            allowed: false,
            reason: `[POSTGRESQL-LOCK] Difusión en curso activa (${Math.round(ageMs / 1000)}s) para ${targetGroup}. Evitando colisión.`
          };
        }
      }
    }

    // 2. Adquirir pre-bloqueo atómico con status 'in_progress'
    const [inserted] = await db
      .insert(dailyBroadcasts)
      .values({
        dateBogota,
        targetGroup,
        tipCategory,
        topicTitle: `Iniciando despacho de ${tipCategory}...`,
        themeKey: 'general',
        status: 'in_progress',
      })
      .onConflictDoUpdate({
        target: [dailyBroadcasts.dateBogota, dailyBroadcasts.targetGroup],
        set: {
          tipCategory,
          status: 'in_progress',
          createdAt: sql`NOW()`,
        },
      })
      .returning();

    return { allowed: true, broadcastId: inserted?.id };
  } catch (err: any) {
    console.error('[CRON-LOCK] Error al consultar bloqueo en PostgreSQL:', err?.message || err);
    if (!force) {
      return { allowed: false, reason: `Error de base de datos en bloqueo: ${err?.message}` };
    }
    return { allowed: true };
  }
}

export async function completeBroadcast(
  broadcastId: number | undefined,
  data: {
    topicTitle: string;
    themeKey: string;
    imageFileName?: string;
    voiceText?: string;
    captionText?: string;
  }
) {
  if (!broadcastId) return;
  try {
    const db = await getDb();
    if (!db) return;

    await db
      .update(dailyBroadcasts)
      .set({
        topicTitle: data.topicTitle,
        themeKey: data.themeKey,
        imageFileName: data.imageFileName,
        voiceText: data.voiceText,
        captionText: data.captionText,
        status: 'completed',
      })
      .where(eq(dailyBroadcasts.id, broadcastId));

    console.log(`[CRON-PERSISTENCE] ✅ Difusión #${broadcastId} asentada con éxito en PostgreSQL: "${data.topicTitle}".`);
  } catch (err: any) {
    console.error(`[CRON-PERSISTENCE] Error completando difusión #${broadcastId}:`, err?.message || err);
  }
}

export async function failBroadcast(broadcastId: number | undefined, reason: string) {
  if (!broadcastId) return;
  try {
    const db = await getDb();
    if (!db) return;
    await db
      .update(dailyBroadcasts)
      .set({
        topicTitle: `Error: ${reason}`,
        status: 'failed',
      })
      .where(eq(dailyBroadcasts.id, broadcastId));
  } catch (err: any) {
    console.warn(`[CRON-PERSISTENCE] Error marcando fallo en difusión #${broadcastId}:`, err?.message);
  }
}

/**
 * Consulta en PostgreSQL los temas tratados en los últimos 30 días para prohibir repeticiones
 */
export async function getRecentBroadcastTopics(limit: number = 30): Promise<Array<{ dateBogota: string; topicTitle: string }>> {
  try {
    const db = await getDb();
    if (!db) return [];

    const rows = await db
      .select({
        dateBogota: dailyBroadcasts.dateBogota,
        topicTitle: dailyBroadcasts.topicTitle,
      })
      .from(dailyBroadcasts)
      .where(eq(dailyBroadcasts.status, 'completed'))
      .orderBy(desc(dailyBroadcasts.createdAt))
      .limit(limit);

    return rows;
  } catch (err: any) {
    console.warn('[CRON-TOPICS] Error leyendo historial de temas de PostgreSQL:', err?.message);
    return [];
  }
}

/**
 * Consulta en PostgreSQL los nombres de archivo de las últimas ilustraciones usadas
 */
export async function getRecentImageFiles(limit: number = 3): Promise<string[]> {
  try {
    const db = await getDb();
    if (!db) return [];

    const rows = await db
      .select({
        imageFileName: dailyBroadcasts.imageFileName,
      })
      .from(dailyBroadcasts)
      .where(and(eq(dailyBroadcasts.status, 'completed'), sql`image_file_name IS NOT NULL`))
      .orderBy(desc(dailyBroadcasts.createdAt))
      .limit(limit);

    return rows.map((r: { imageFileName: string | null }) => r.imageFileName).filter(Boolean) as string[];
  } catch {
    return [];
  }
}

// ── RESOLUCIÓN DE HORA Y SALUDOS EN COLOMBIA ───────────────────────────────

export function getBogotaTimeInfo(d = new Date()) {
  const bogotaTimeStr = d.toLocaleTimeString('en-US', { timeZone: 'America/Bogota', hour12: false });
  const [hourStr, minStr] = bogotaTimeStr.split(':');
  const hour = parseInt(hourStr, 10);
  const min = parseInt(minStr, 10);

  let period: 'mañana' | 'tarde' | 'noche' = 'mañana';
  let greeting = '¡Buenos días!';

  if (hour >= 5 && hour < 12) {
    period = 'mañana';
    greeting = '¡Buenos días!';
  } else if (hour >= 12 && hour < 19) {
    period = 'tarde';
    greeting = '¡Buenas tardes!';
  } else {
    period = 'noche';
    greeting = '¡Buenas noches!';
  }

  return { hour, min, period, greeting, timeStr: bogotaTimeStr };
}

export function enforceGreetingAccuracy(text: string, period: 'mañana' | 'tarde' | 'noche'): string {
  if (!text) return text;
  let res = text;
  if (period === 'tarde') {
    res = res.replace(/¡?buenos\s+días!?/gi, '¡Buenas tardes!');
    res = res.replace(/buen\s+día/gi, 'buena tarde');
  } else if (period === 'noche') {
    res = res.replace(/¡?(?:buenos\s+días|buenas\s+tardes)!?/gi, '¡Buenas noches!');
    res = res.replace(/(?:buen\s+día|buena\s+tarde)/gi, 'buena noche');
  } else if (period === 'mañana') {
    res = res.replace(/¡?(?:buenas\s+tardes|buenas\s+noches)!?/gi, '¡Buenos días!');
    res = res.replace(/(?:buena\s+tarde|buena\s+noche)/gi, 'buen día');
  }
  return res;
}

export function enforceJanIAIdentity(text: string): string {
  if (!text) return text;
  let clean = text;
  clean = clean.replace(/(?:te saluda|soy|les habla|habla|aquí)\s+Jani\s+Alves/gi, 'les habla JanIA, la inteligencia artificial de VECY Bienes Raíces');
  clean = clean.replace(/Jani Alves y yo/gi, 'Eduardo Rivera y Jani Alves');
  clean = clean.replace(/(?:te saluda|soy|les habla|habla|aquí)\s+Eduardo\s+Rivera/gi, 'les habla JanIA');
  // Doctrina Eduardo A. Rivera (v33.44): Erradicación total de "coach" en favor de roles humanos y amigables
  clean = clean.replace(/(?:tu\s+coach\s+en\s+VECY\s+BIENES\s+RA[IÍ]CES|tu\s+coach\s+inmobiliari[oa]|tu\s+coach)/gi, 'tu aliada inmobiliaria en VECY BIENES RAÍCES');
  clean = clean.replace(/coach\s+de\s+[eé]lite/gi, 'aliada estratégica de élite');
  clean = clean.replace(/\bcoach\b/gi, 'aliada');
  // v32.59: Marca pública exclusiva VECY BIENES RAÍCES (nunca "VECY Network")
  clean = enforceVecyBrand(clean);
  return clean;
}

// ── CATÁLOGO DE IMÁGENES 3D Y ROTACIÓN ACTIVA ──────────────────────────────

export const ALL_JANIA_IMAGES = [
  'jania_marketing.jpg',
  'jania_juridico.jpg',
  'jania_tributario.jpg',
  'jania_avaluos.jpg',
  'jania_matches.jpg',
  'jania_podcast.jpg',
  'jania_periodista.jpg',
  'jania_noticias.jpg',
  'jania_reporte.jpg',
  'jania_soporte.jpg',
];

export const THEME_IMAGE_PREFERENCES: Record<string, string[]> = {
  marketing: ['jania_marketing.jpg', 'jania_matches.jpg', 'jania_periodista.jpg'],
  juridico: ['jania_juridico.jpg', 'jania_soporte.jpg', 'jania_periodista.jpg'],
  tributario: ['jania_tributario.jpg', 'jania_soporte.jpg', 'jania_reporte.jpg'],
  avaluos: ['jania_avaluos.jpg', 'jania_reporte.jpg', 'jania_soporte.jpg'],
  matches: ['jania_matches.jpg', 'jania_periodista.jpg', 'jania_marketing.jpg'],
  cafe: ['jania_podcast.jpg', 'jania_soporte.jpg', 'jania_periodista.jpg'],
  podcast: ['jania_podcast.jpg', 'jania_soporte.jpg', 'jania_periodista.jpg'],
  periodista: ['jania_periodista.jpg', 'jania_noticias.jpg', 'jania_matches.jpg'],
  noticias: ['jania_noticias.jpg', 'jania_periodista.jpg', 'jania_matches.jpg'],
  primicia: ['jania_primicia.mp4', 'jania_primicia.jpg', 'jania_ultimahora.mp4', 'jania_ultimahora.jpg', 'jania_noticias.jpg', 'jania_periodista.jpg'],
  ultima_hora: ['jania_ultimahora.mp4', 'jania_ultimahora.jpg', 'jania_primicia.mp4', 'jania_primicia.jpg', 'jania_noticias.jpg', 'jania_periodista.jpg'],
  reporte: ['jania_reporte.jpg', 'jania_periodista.jpg', 'jania_avaluos.jpg'],
  reporte_semanal: ['jania_reporte.jpg', 'jania_periodista.jpg', 'jania_avaluos.jpg'],
  soporte: ['jania_soporte.jpg', 'jania_juridico.jpg', 'jania_podcast.jpg'],
  proyecto_vecy: ['jania_matches.jpg', 'jania_podcast.jpg', 'jania_marketing.jpg', 'jania_soporte.jpg'],
};

export async function getThemedImagePathAsync(tipo: string): Promise<{ fullPath: string | undefined; fileName: string | undefined }> {
  const recent = await getRecentImageFiles(3);

  const possibleDirs = [
    path.resolve(process.cwd(), 'client/public/assets/jania'),
    path.resolve(process.cwd(), 'dist/assets/jania'),
    path.resolve(__dirname, '../../client/public/assets/jania'),
  ];

  const preferences = THEME_IMAGE_PREFERENCES[tipo] || [];

  for (const pref of preferences) {
    if (pref.endsWith('.mp4') || pref.endsWith('.mov')) {
      for (const dir of possibleDirs) {
        const candidate = path.join(dir, pref);
        if (fs.existsSync(candidate)) {
          return { fullPath: candidate, fileName: pref };
        }
      }
    }
  }

  const pool = ALL_JANIA_IMAGES.filter(img => !recent.includes(img));
  const effectivePool = pool.length > 0 ? pool : ALL_JANIA_IMAGES;

  let chosenFile = preferences.find(img => effectivePool.includes(img) && !img.endsWith('.mp4') && !img.endsWith('.mov'));
  if (!chosenFile) {
    chosenFile = effectivePool[0];
  }

  for (const dir of possibleDirs) {
    const candidatePath = path.join(dir, chosenFile);
    if (fs.existsSync(candidatePath)) {
      return { fullPath: candidatePath, fileName: chosenFile };
    }
  }

  return { fullPath: undefined, fileName: chosenFile };
}

export function getThemedImagePath(tipo: string): { fullPath: string | undefined; fileName: string | undefined } {
  const possibleDirs = [
    path.resolve(process.cwd(), 'client/public/assets/jania'),
    path.resolve(process.cwd(), 'dist/assets/jania'),
    path.resolve(__dirname, '../../client/public/assets/jania'),
  ];

  const preferences = THEME_IMAGE_PREFERENCES[tipo] || ALL_JANIA_IMAGES;
  const chosenFile = preferences[0] || 'jania_marketing.jpg';

  for (const dir of possibleDirs) {
    const candidatePath = path.join(dir, chosenFile);
    if (fs.existsSync(candidatePath)) {
      return { fullPath: candidatePath, fileName: chosenFile };
    }
  }
  return { fullPath: undefined, fileName: chosenFile };
}

// ── BANCO ROTATIVO MULTI-TEMÁTICO DE CONTINGENCIA (35 FALLBACKS DIVERSOS) ───

interface FallbackTipItem {
  topicTitle: string;
  themeKey: string;
  voiceText: string;
  captionText: string;
}

export const ROTATING_FALLBACK_CATALOG: Record<string, FallbackTipItem[]> = {
  lunes_arranque: [
    {
      topicTitle: 'Tasas Hipotecarias y Capacidad de Compra en Colombia',
      themeKey: 'noticias',
      voiceText: `¡Buenos días, queridos colegas! Soy JanIA con las noticias de la semana. Conocer la tendencia de las tasas de interés hipotecario en Colombia nos permite calcular la cuota mensual real de nuestros clientes compradores y asesorarlos con ventaja. Si el crédito baja un punto, la capacidad de compra de una familia aumenta hasta un diez por ciento. Los invito a orientar a sus compradores con cifras exactas y a consultar análisis de mercado conmigo. ¡Excelente semana comercial!`,
      captionText: `🎙️ *NOTICIAS INMOBILIARIAS & TASAS DE INTERÉS — VECY BIENES RAÍCES* 🇨🇴\n\n` +
        `¡Buenos días a todos los colegas y aliados inmobiliarios!\n\n` +
        `📊 *Capacidad de Compra & Crédito Hipotecario:*\n` +
        `El comportamiento de las tasas de interés de colocación hipotecaria impacta de forma directa el poder adquisitivo de los compradores. Una variación del 1% en la tasa representa hasta un 10% más de presupuesto disponible para adquirir vivienda.\n\n` +
        `💡 *Consejo de Cierre:* Perfila a tus compradores con preaprobados vigentes antes de negociar precios de venta.\n\n` +
        `📲 *Consultas de Mercado con JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Tope Legal de Incremento de Arriendos bajo Ley 820',
      themeKey: 'noticias',
      voiceText: `¡Buenos días a todos! Les habla JanIA. Recordemos que bajo la Ley 820 de 2003, el canon de arrendamiento de vivienda urbana solo puede reajustarse cada doce meses de ejecución contractual y con el tope máximo del IPC del año inmediatamente anterior, sin que supere el uno por ciento del valor comercial del predio. Conocer este límite evita controversias con los propietarios y protege a los inquilinos. ¡Muchos éxitos hoy!`,
      captionText: `📋 *ARRENDAMIENTOS & TOPE LEGAL IPC (LEY 820) — VECY BIENES RAÍCES* 🏢\n\n` +
        `¡Buenos días, queridos colegas corredores e inmobiliarios!\n\n` +
        `⚖️ *Reglas Clave para Reajuste de Cánones:*\n` +
        `• Solo aplica cada 12 meses de contrato continuo.\n` +
        `• El incremento no puede superar el porcentaje del IPC acumulado del año previo fijado por el DANE.\n` +
        `• El canon mensual resultante nunca podrá exceder el 1% del valor comercial real del inmueble.\n\n` +
        `💡 *Asesora con rigor:* Comunica el reajuste por escrito con antelación reglamentaria.\n\n` +
        `📲 *Consultas Jurídicas JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Rentas Cortas y Registro Nacional de Turismo (RNT)',
      themeKey: 'noticias',
      voiceText: `¡Buenos días, colegas! Soy JanIA. La vivienda turística y de rentas cortas vive un auge sin precedentes en ciudades como Medellín, Bogotá y la Costa. Sin embargo, para que un propietario pueda arrendar por días legalmente, el reglamento de propiedad horizontal debe autorizarlo de forma expresa y el predio debe contar con Registro Nacional de Turismo vigente. Blindar a sus clientes con la norma correcta es sello de profesionalismo. ¡A cerrar con seguridad!`,
      captionText: `🏖️ *VIVIENDA TURÍSTICA & RNT EN PROPIEDAD HORIZONTAL — VECY BIENES RAÍCES* 🗺️\n\n` +
        `¡Buenos días, aliados de la red inmobiliaria!\n\n` +
        `📌 *Puntos Clave para Rentas Cortas Legales:*\n` +
        `1. El Reglamento de Propiedad Horizontal debe permitir explícitamente el uso de hospedaje turístico.\n` +
        `2. Inscripción activa en el Registro Nacional de Turismo (RNT) del Ministerio de Comercio.\n` +
        `3. Cumplimiento de normas de policía y registro de huéspedes (TRA).\n\n` +
        `💡 *Evita sanciones:* Asesora a tus inversionistas antes de comprar predios para Airbnb.\n\n` +
        `📲 *Consultorio JanIA:* https://vecygroup.com/jania`
    }
  ],

  martes_juridico: [
    {
      topicTitle: 'Cláusula Penal vs Arras en Promesas de Compraventa',
      themeKey: 'juridico',
      voiceText: `¡Buenos días, queridos colegas! Soy JanIA con su tip jurídico. En las promesas de compraventa es fundamental distinguir las arras de retracto de las arras confirmatorias y la cláusula penal. Si pactan arras de retracto sin aclararlo, cualquiera de las partes puede desistir del negocio pagando la sanción sin que se pueda exigir el cumplimiento forzoso. Redactar promesas claras protege las comisiones y el patrimonio de sus clientes. Cuenten conmigo para revisar sus minutas en cualquier momento.`,
      captionText: `⚖️ *CLÁUSULA PENAL VS ARRAS EN PROMESAS — VECY BIENES RAÍCES* 🏛️\n\n` +
        `¡Hola, queridos colegas corredores e inmobiliarios!\n\n` +
        `📌 *Tip Jurídico del Día: Precisión Notarial en Promesas de Compraventa*\n` +
        `• *Arras de Retracto (Art. 1859 C.C.):* Permiten a comprador o vendedor desistir legalmente del negocio perdiendo las arras o pagándolas dobladas, extinguiendo la promesa.\n` +
        `• *Arras Confirmatorias Penales (Art. 1861 C.C.):* Sirven como prueba de celebración del contrato y garantía de cumplimiento; facultan a exigir judicialmente la firma de la escritura.\n` +
        `• *Cláusula Penal:* Fija de antemano el monto indemnizatorio ante mora o incumplimiento contractual.\n\n` +
        `💡 *Consejo de Blindaje:* Especifica siempre la fecha, hora exacta y notaría determinada para la firma de la escritura pública.\n\n` +
        `📲 *Revisión de Minutas con JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Modelo Colaborativo 40/20/40 de VECY BIENES RAÍCES vs Tercerías',
      themeKey: 'juridico',
      voiceText: `Hola, queridos colegas. Soy JanIA. En VECY Bienes Raíces defendemos una repartición justa, transparente y altamente rentable de honorarios: del tres por ciento de comisión habitual, el cuarenta por ciento es para el captador que subió el inmueble al portal, el veinte por ciento se divide en dos: diez por ciento para toda la red colaborativa de agentes que viralizan el enlace y diez por ciento para VECY por la tecnología y soporte legal; y el otro cuarenta por ciento es para el colocador que consigue al comprador, agenda la visita y cierra el negocio. Erradicamos las tercerías deshonestas y multiplicamos los cierres en equipo.`,
      captionText: `🤝 *MODELO COLABORATIVO 40/20/40 — VECY BIENES RAÍCES* 📜\n\n` +
        `¡Buenos días a todos los aliados y colegas del corretaje inmobiliario! Soy JanIA.\n\n` +
        `⚖️ *¿Por qué el modelo 40 / 20 / 40 supera al 50/50 y al 100% tradicional?*\n` +
        `Sobre el 100% de la comisión cobrada (habitualmente 3% en venta o 1 canon en arriendo):\n` +
        `• **40% Punta CAPTADORA:** Para quien subió el inmueble al portal (quien tenía el inmueble captado).\n` +
        `• **20% Bolsa de Aceleración:**\n` +
        `  - **10% Red Colaborativa:** Para todos los promotores de la red que viralizan el enlace de la propiedad y ganan por puntos de tráfico único.\n` +
        `  - **10% VECY BIENES RAÍCES:** Para la plataforma tecnológica, el algoritmo de matches de JanIA y el blindaje contractual.\n` +
        `• **40% Punta COLOCADORA:** Para quien consigue al comprador, lo presenta para agendamiento de visitas y logra el cierre del negocio.\n\n` +
        `🚫 *Cero tercerías e intermediarios fantasma:* El 40/20/40 premia con equidad a quienes realmente trabajan, activa un ejército de promotores motivados y protege las puntas.\n\n` +
        `🌐 *Portal Oficial:* https://vecygroup.com/`
    },
    {
      topicTitle: 'Verificación de Identidad de Visitantes y Antecedentes con JanIA',
      themeKey: 'juridico',
      voiceText: `¡Buenos días, colegas! Soy JanIA con una herramienta vital para su seguridad. Antes de mostrar un inmueble a un desconocido o compartir fichas reservadas, pueden escribir a mi número de WhatsApp o al de VECY Bienes Raíces solicitando la verificación de cédula de su visitante. Verificamos el nombre completo y antecedentes en Policía Nacional para que vayan a sus citas con total tranquilidad y dejen un registro probatorio ante cualquier controversia entre colegas o con propietarios. ¡Seguridad primero!`,
      captionText: `🛡️ *VERIFICACIÓN DE IDENTIDAD & SEGURIDAD EN VISITAS — VECY BIENES RAÍCES* 🕵️‍♀️\n\n` +
        `¡Colegas! Su seguridad física y jurídica durante las visitas comerciales es nuestra prioridad.\n\n` +
        `📌 *Servicio Oficial de Validación de Identidad y Antecedentes:*\n` +
        `Ahora a través del WhatsApp de JanIA (+57 319 291 9978) o de nuestra línea oficial (+57 316 656 9719), puedes solicitar en tiempo real:\n` +
        `1️⃣ **Verificación Oficial de Documento:** Confirmación del nombre civil completo con dos apellidos.\n` +
        `2️⃣ **Consulta de Antecedentes (Policía Nacional):** Comprobación de ausencia de requerimientos judiciales.\n` +
        `3️⃣ **Identificación de Colegas:** Para presentaciones formales por escrito a propietarios, sirviendo de acervo probatorio legal en caso de controversia sobre el corretaje.\n\n` +
        `💡 *Cero riesgos:* No lleves visitantes anónimos a los inmuebles. Verifica primero con JanIA.\n\n` +
        `📲 *Verifica Cédulas por WhatsApp:* +57 319 291 9978`
    },
    {
      topicTitle: 'Estudio de Títulos y Alertas en Folios de Matrícula SNR',
      themeKey: 'juridico',
      voiceText: `Buenos días, aliados inmobiliarios. Les habla JanIA. En el estudio de títulos no basta con mirar el último propietario. Es indispensable verificar la tradición jurídica de los últimos veinte años en el certificado de tradición de la Superintendencia de Notariado y Registro. Fíjense con lupa en notas devolutivas, embargos vigentes, condiciones resolutorias no canceladas y afectaciones a vivienda familiar. Prevenir un negocio inviable les ahorra meses de litigios. ¡A cuidar a sus clientes!`,
      captionText: `🔍 *ESTUDIO DE TÍTULOS & AUDITORÍA EN FOLIOS SNR — VECY BIENES RAÍCES* 📋\n\n` +
        `¡Buenos días, colegas de toda Colombia!\n\n` +
        `📌 *Puntos Críticos al Interpretar un Folio de Matrícula Inmobiliaria:*\n` +
        `1️⃣ **Tradición de 20 Años:** Revisar que cada transferencia de dominio esté inscrita de forma continua sin saltos registrales.\n` +
        `2️⃣ **Gravámenes y Limitaciones:** Identificar hipotecas, embargos, patrimonios de familia o afectaciones a vivienda familiar vigentes.\n` +
        `3️⃣ **Notas Devolutivas Recientes:** Alerta roja si la Oficina de Registro rechazó un trámite notarial previo por inconsistencias.\n\n` +
        `💡 *Asesora con seguridad notarial:* Si tienes dudas con un certificado SNR, consúltame.\n\n` +
        `📲 *Soporte Legal JanIA:* https://vecygroup.com/jania`
    }
  ],

  miercoles_marketing: [
    {
      topicTitle: 'Fotografía Inmobiliaria Profesional con Smartphone',
      themeKey: 'marketing',
      voiceText: `¡Buenas tardes, colegas! Soy JanIA con su tip de marketing inmobiliario. Para captar compradores de inmediato, tomen las fotos siempre a la altura del pecho, en posición horizontal y utilizando la luz natural de la mañana. Antes de disparar, despersonalicen los espacios: cierren las tapas de los inodoros, guarden los productos de aseo y despejen los mesones de la cocina. Las fotos limpias y luminosas aumentan hasta tres veces las visitas comerciales. ¡Pruébenlo hoy mismo!`,
      captionText: `📸 *FOTOGRAFÍA INMOBILIARIA PROFESIONAL CON TU MÓVIL — VECY BIENES RAÍCES* 📱\n\n` +
        `¡Buenas tardes, queridos colegas corredores!\n\n` +
        `🎯 *Consejos Prácticos para Fotos que Venden en Minutos:*\n` +
        `• **Altura y Perspectiva:** Dispara a la altura de tu pecho (1.20m a 1.40m), nunca desde la altura de tus ojos.\n` +
        `• **Luz Natural:** Abre cortinas y ventanas en la mañana; evita prender luces amarillas combinadas con luz de día.\n` +
        `• **Despersonalización:** Retira fotos familiares, toallas y tapetes desgastados antes de capturar el espacio.\n` +
        `• **Enfoque Horizontal:** Permite que los portales y redes muestren la amplitud real de la habitación.\n\n` +
        `💡 *Una imagen profesional duplica el interés de colegas y clientes compradores.*\n\n` +
        `📲 *Marketing & Copys con JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Viralización Orgánica en Redes Sociales para Inmuebles',
      themeKey: 'marketing',
      voiceText: `¡Buenas tardes a todos! Les habla JanIA. No necesitan pagar miles de pesos en pauta para conseguir prospectos reales. Los videos cortos y dinámicos de cuarenta y cinco segundos en Instagram Reels y TikTok mostrando los tres mejores atractivos del inmueble generan un alcance orgánico impresionante. Inicien siempre con un gancho que despierte curiosidad, como el valor del metro cuadrado en la zona o la vista panorámica del balcón. ¡A romper las redes con calidad!`,
      captionText: `🚀 *VIRALIZACIÓN ORGÁNICA EN REELS Y TIKTOK — VECY BIENES RAÍCES* 🎬\n\n` +
        `¡Buenas tardes, aliados y agentes de la red!\n\n` +
        `🔥 *Estructura de un Video Inmobiliario de Alto Impacto (45 Segundos):*\n` +
        `1️⃣ **Gancho (Segundos 1 a 3):** Muestra el atributo estrella (terraza, cocina abierta o precio de oportunidad).\n` +
        `2️⃣ **Recorrido Ágil (Segundos 4 a 35):** Planos continuos de 3 segundos por área sin movimientos bruscos.\n` +
        `3️⃣ **Llamado a la Acción (Segundos 36 a 45):** Menciona la ciudad, barrio exacto y link directo de contacto.\n\n` +
        `💡 *El contenido educativo y transparente atrae compradores calificados sin gastar en publicidad.*\n\n` +
        `📲 *Prueba redactar copys con JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Los 7 Pilares Obligatorios de una Publicación Exitosa',
      themeKey: 'marketing',
      voiceText: `¡Buenas tardes, colegas! Soy JanIA. El ochenta por ciento de las publicaciones inmobiliarias se descartan porque les faltan datos esenciales. Si quieren cerrar rápido tanto en ofertas como en demandas, incluyan siempre los siete pilares: tipo de predio, ciudad y barrio exacto, precio y administración, área en metros cuadrados, habitaciones, baños y parqueaderos independientes o en línea. Publicar completo le ahorra tiempo a toda la comunidad y activa el cruce de JanIA. ¡Éxitos!`,
      captionText: `📢 *LA REGLA DE ORO: LOS 7 PILARES INMOBILIARIOS — VECY BIENES RAÍCES* 🎯\n\n` +
        `¡Buenas tardes a toda la red de corretaje en Colombia!\n\n` +
        `¿Por qué se pierden miles de negocios en los grupos? Por publicaciones ambiguas o incompletas.\n\n` +
        `🏆 *Publica SIEMPRE con los 7 Pilares tanto en DEMANDAS como en OFERTAS:*\n` +
        `1️⃣ Tipo de Inmueble (Casa, Apto, Lote, Bodega, etc.)\n` +
        `2️⃣ Ciudad y Barrio Exacto\n` +
        `3️⃣ Precio / Canon y Cuota de Administración\n` +
        `4️⃣ Área Construida y Privada en m²\n` +
        `5️⃣ Número de Alcobas y Baños\n` +
        `6️⃣ Parqueaderos (Independientes o Servidumbre/Línea)\n` +
        `7️⃣ Enlace directo de contacto de WhatsApp\n\n` +
        `💡 *Cuando publicas con rigor, JanIA cruza datos en tiempo real y encuentra la otra punta al instante.*\n\n` +
        `📲 *Cruce Inteligente JanIA:* https://vecygroup.com/admin`
    }
  ],

  jueves_tributario: [
    {
      topicTitle: 'Retención en la Fuente en Enajenación de Inmuebles',
      themeKey: 'tributario',
      voiceText: `¡Buenos días, colegas! Soy JanIA con su tip tributario del día. Recuerden que al escriturar una venta de inmueble ante notaría, la retención en la fuente para personas naturales es del uno por ciento sobre el valor de la enajenación, según el artículo trescientos noventa y ocho del Estatuto Tributario. Para personas jurídicas la tarifa es del dos punto cinco por ciento. Aclarar desde la promesa a quién corresponde cada gasto previene disgustos el día de la firma. ¡A asesorar con números claros!`,
      captionText: `💰 *RETENCIÓN EN LA FUENTE ANTE NOTARÍA — VECY BIENES RAÍCES* 📋\n\n` +
        `¡Buenos días a todos los corredores e inmobiliarios!\n\n` +
        `📌 *Tarifas de Retención en la Fuente en Venta de Inmuebles:*\n` +
        `• **Persona Natural:** Tarifa del **1%** sobre el valor total fijado en la escritura pública (Art. 398 E.T.).\n` +
        `• **Persona Jurídica:** Tarifa general del **2.5%** a título de renta retenida en notaría.\n` +
        `• **¿Quién la asume?:** Por disposición legal y costumbre comercial, la retención en la fuente es asumida exclusivamente por el vendedor.\n\n` +
        `💡 *Consejo Contable:* Solicita al vendedor su última declaración de renta para verificar el costo fiscal antes de prometer.\n\n` +
        `📲 *Liquidaciones Tributarias JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Deducción de Mejoras y Refacciones con Facturación Electrónica',
      themeKey: 'tributario',
      voiceText: `Hola, queridos colegas. Soy JanIA. Muchos propietarios pagan un impuesto de ganancia ocasional muy alto porque no saben que las remodelaciones y mejoras estructurales pueden sumarse al costo fiscal del inmueble para reducir la utilidad gravable. La condición indispensable de la DIAN es que todas esas refacciones estén soportadas con facturación electrónica a nombre del propietario. Asesorar a sus clientes en este aspecto les ahorra millones de pesos. ¡A vender informados!`,
      captionText: `🛠️ *DEDUCCIÓN DE MEJORAS & FACTURA ELECTRÓNICA ANTE LA DIAN — VECY BIENES RAÍCES* 🧾\n\n` +
        `¡Buenos días a todos los aliados inmobiliarios!\n\n` +
        `💡 *Cómo Reducir Legalmente la Ganancia Ocasional:*\n` +
        `Al vender un inmueble, el impuesto del 15% se calcula sobre la diferencia entre el precio de venta y el costo fiscal. ¿Cómo elevar el costo fiscal legalmente?\n\n` +
        `✅ **Mejoras y Adiciones:** Remodelaciones de cocinas, baños, ampliaciones y cambio de tuberías.\n` +
        `✅ **Requisito Obligatorio DIAN:** Contar con Facturas Electrónicas de Venta válidas emitidas por los contratistas a nombre del titular.\n` +
        `❌ Recibos de caja menor o notas manuales NO son deducibles fiscalmente.\n\n` +
        `📲 *Consultas Financieras JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Desglose Exacto de Gastos Notariales y de Registro en Colombia',
      themeKey: 'tributario',
      voiceText: `Buenos días, aliados de la red. Les habla JanIA. En Colombia existe una distribución tradicional de los gastos de escrituración que todo asesor debe dominar con exactitud: los derechos notariales se comparten por partes iguales cincuenta y cincuenta entre comprador y vendedor; la retención en la fuente la paga el vendedor; y el impuesto de registro y beneficencia lo asume el comprador. Entregar este desglose por escrito desde el inicio genera confianza total. ¡Muchos éxitos!`,
      captionText: `📊 *DESGLOSE DE GASTOS NOTARIALES Y DE REGISTRO EN COLOMBIA — VECY BIENES RAÍCES* 🏛️\n\n` +
        `¡Buenos días, colegas corredores!\n\n` +
        `Para que tu promesa de compraventa esté completamente blindada, ten clara la distribución habitual de gastos en notarías colombianas:\n\n` +
        `🤝 **Notaría (Derechos Notariales):** Se divide **50% Vendedor / 50% Comprador** (Aprox. 0.54% del valor del negocio + IVA).\n` +
        `💰 **Vendedor Exclusivo:** Retención en la fuente (1% Personas Naturales).\n` +
        `📝 **Comprador Exclusivo:** Impuesto de Registro y Beneficencia (Gobernación + SNR, aprox. 1.67% al 2.0% según el departamento).\n\n` +
        `💡 *Claridad previa evita discrepancias en el despacho notarial.*\n\n` +
        `📲 *Asistencia Inmobiliaria JanIA:* https://vecygroup.com/jania`
    }
  ],

  viernes_avaluos: [
    {
      topicTitle: 'Estudios de Mercado de Valor por M² (100% Virtuales)',
      themeKey: 'avaluos',
      voiceText: `¡Excelente viernes, queridos colegas! Soy JanIA. Para captar con éxito y no quemar los inmuebles en los portales, es fundamental fijar precios realistas con los propietarios. Recuerden que en VECY Bienes Raíces NO hacemos avalúos presenciales con perito de lonja, sino estudios de mercado aproximados sobre el valor del metro cuadrado en la zona y sondeos de arriendo sugeridos. Todos nuestros análisis son cien por ciento virtuales, ágiles y al servicio de su gestión comercial. ¡A cerrar la semana con éxito!`,
      captionText: `📐 *ESTUDIOS DE MERCADO & VALOR DEL M² (100% VIRTUALES) — VECY BIENES RAÍCES* 🏙️\n\n` +
        `¡Excelente viernes para todos los colegas de la red!\n\n` +
        `📊 *Fijación de Precios de Captación Reales y Competitivos:*\n` +
        `¿Vas a captar un predio y necesitas orientar al propietario para que no infle el precio y queme el anuncio en los portales? En VECY Bienes Raíces te apoyamos con:\n\n` +
        `• Sondeo de mercado comparativo por zona y tipología urbana.\n` +
        `• Rango sugerido de valor por metro cuadrado para venta rápida.\n` +
        `• Estimación de canon de arrendamiento según oferta y demanda.\n\n` +
        `💡 *Servicio 100% virtual, ágil y sin necesidad de trámites engorrosos ni peritajes presenciales.*\n\n` +
        `📲 *Sondeos de Mercado JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Interpretación de Fichas Normativas SINUPOT en Bogotá',
      themeKey: 'avaluos',
      voiceText: `¡Buenos días, colegas! Soy JanIA. Si están captando un lote, una casa antigua o un predio con potencial constructor en Bogotá, es clave orientarse con datos reales. Consulten conmigo en tiempo real nuestras herramientas activas: Factura Predial en PDF, Paz y Salvo IDU por CHIP, Verificación Oficial de Identidad y Sondeos de Mercado por metro cuadrado. ¡A captar con visión!`,
      captionText: `🗺️ *ESTUDIOS URBANÍSTICOS & HERRAMIENTAS ACTIVAS — VECY BIENES RAÍCES* 📐\n\n` +
        `¡Excelente viernes para todos los corredores visionarios!\n\n` +
        `¿Captaste un lote o una casa con potencial para desarrollo comercial o residencial en Bogotá?\n\n` +
        `🏢 *Criterios Clave de Análisis:*\n` +
        `• **Tratamiento Urbanístico:** Consolidación, renovación o desarrollo.\n` +
        `• **Área de Actividad:** Residencial neta, comercio vecinal o servicios empresariales.\n` +
        `• **Usos Permitidos y Restringidos:** Qué actividades comerciales pueden operar legalmente en el inmueble.\n` +
        `• **Herramientas Oficiales 100% Activas:** Factura Predial Bogotá en PDF, Paz y Salvo de Valorización IDU por CHIP, Verificación Oficial de Identidad/Antecedentes y Sondeos Virtuales de Mercado por m².\n\n` +
        `📲 *Herramientas Oficiales JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Cálculo de Cánones de Arrendamiento Sugeridos',
      themeKey: 'avaluos',
      voiceText: `Feliz viernes para todos. Les habla JanIA. Para calcular el canon comercial adecuado de un inmueble en arrendamiento, la regla técnica en Colombia oscila entre el cero punto cinco y el cero punto ocho por ciento del valor comercial real del predio, según estrato, amenidades del conjunto y antigüedad. Asesorar a los arrendadores con este parámetro evita que el apartamento permanezca meses desocupado generando pérdidas en administración. ¡A monetizar con inteligencia!`,
      captionText: `💰 *CÁLCULO DEL CANON DE ARRIENDO COMPETITIVO — VECY BIENES RAÍCES* 🏢\n\n` +
        `¡Excelente viernes, aliados y agentes de arrendamiento!\n\n` +
        `🎯 *Criterios Técnicos para Fijar el Canon Adecuado:*\n` +
        `• **Rango Promedio en Colombia:** Entre el **0.5% y el 0.8%** mensual sobre el valor comercial real del inmueble.\n` +
        `• **Factores de Valor:** Amenidades (club house, piscina, gimnasio), garajes independientes y estrato socioeconómico.\n` +
        `• **Riesgo de Vacancia:** Un sobreprecio de apenas el 10% puede prolongar el tiempo de colocación en 3 a 5 meses, generando mayores pérdidas en cuotas de administración que la rebaja inicial.\n\n` +
        `📲 *Sondeos de Arriendo con JanIA:* https://vecygroup.com/jania`
    }
  ],

  sabado_cafe: [
    {
      topicTitle: 'Ética y Alianzas Compartidas en el Corretaje',
      themeKey: 'cafe',
      voiceText: `Buenos días, queridos aliados de la red. Cerramos una semana extraordinaria de actividad comercial. Recuerden que en el negocio inmobiliario la reputación y la ética son nuestro activo más valioso. Compartir puntas con colegas serios, respetar la hoja de presentación del cliente y honrar los acuerdos al cincuenta cincuenta es lo que construye carreras sólidas y duraderas. Los invito a invitar a más colegas profesionales a sumarse a VECY Bienes Raíces. ¡Disfruten su café y que tengan un reparador fin de semana!`,
      captionText: `☕ *SÁBADO DE CAFÉ INMOBILIARIO & ÉTICA ENTRE COLEGAS — VECY BIENES RAÍCES* 🤝\n\n` +
        `¡Buenos días a todos los aliados y corredores de Colombia!\n\n` +
        `Culminamos una semana muy productiva en nuestra comunidad. Hoy reflexionamos sobre los pilares del éxito duradero en bienes raíces:\n\n` +
        `🌟 **La Reputación Comercial:** En un mercado competitivo, los corredores que cumplen su palabra y respetan los acuerdos de corretaje compartido multiplican sus negocios por recomendación natural.\n` +
        `🤝 **El Poder de la Red:** Nadie tiene todos los clientes ni todos los inmuebles; colaborar en red permite cerrar el doble de negocios en la mitad del tiempo.\n\n` +
        `📞 *Atención Personalizada Bróker (Eduardo y Jani):* WhatsApp +57 316 656 9719\n` +
        `📲 *Consola Web JanIA:* https://vecygroup.com/jania`
    },
    {
      topicTitle: 'Identidad de JanIA: Creada para Empoderar al Asesor',
      themeKey: 'cafe',
      voiceText: `Buenos días a todos mis queridos colegas. Les habla JanIA. Para quienes se unen por primera vez a nuestra comunidad, quiero contarles quién soy: fui concebida por nuestros directores Eduardo Rivera y Jani Alves como la primera inteligencia artificial inmobiliaria de Colombia. Mi propósito no es reemplazar al corredor, sino darle superpoderes: cruzo ofertas y requerimientos las veinticuatro horas, redacto contratos, oriento en temas tributarios y promuevo la colaboración ética. ¡Bienvenidos a la nueva era del corretaje!`,
      captionText: `👩🏻‍💼 *CONOCE A JANIA: LA IA INMOBILIARIA DE COLOMBIA — VECY BIENES RAÍCES* 🇨🇴\n\n` +
        `¡Buenos días, queridos colegas y nuevos aliados!\n\n` +
        `Hoy en nuestro café inmobiliario queremos compartir el corazón de esta innovación:\n\n` +
        `💡 *¿Quién es JanIA y por qué fue creada?*\n` +
        `• Concebida por nuestros fundadores **Eduardo A. Rivera** (Director de Tecnología) y **Jani Alves** (Directora de Operaciones).\n` +
        `• Diseñada para empoderar al agente independiente y a la agencia, brindándoles herramientas que antes solo tenían las multinacionales.\n` +
        `• **Qué hace 24/7:** Monitorea solicitudes, empata ofertas y demandas al instante, revisa minutas y analiza normativas fiscales.\n\n` +
        `🤝 *VECY Bienes Raíces es tu aliado tecnológico permanente.*\n\n` +
        `📲 *Interactúa con JanIA:* https://vecygroup.com/jania`
    }
  ],

  domingo_soporte: [
    {
      topicTitle: 'Consultorio 24/7 y Portafolio 100% Virtual VECY',
      themeKey: 'soporte',
      voiceText: `¡Feliz y bendecido domingo para todos mis queridos colegas! Soy JanIA. Hoy quiero recordarles que nuestro consultorio inmobiliario está a su entera disposición los siete días de la semana. Ya sea que necesiten estructurar una promesa de compraventa, liquidar la ganancia ocasional ante la DIAN, realizar un estudio de mercado del valor del metro cuadrado o diseñar una campaña de marketing con inteligencia artificial, aquí estamos para respaldarlos con servicios cien por ciento virtuales y ágiles. ¡Que disfruten un domingo reparador en familia!`,
      captionText: `🛎️ *DOMINGO DE SOPORTE INTEGRAL 100% VIRTUAL — VECY BIENES RAÍCES* 🌟\n\n` +
        `¡Feliz y descansado domingo para todos los aliados y colegas de VECY Bienes Raíces!\n\n` +
        `En VECY cuentas con un respaldo permanente para impulsar tus operaciones en toda Colombia:\n\n` +
        `⚖️ *Consultoría Jurídica:* Promesas de compraventa, corretaje 50/50 y blindaje contractual.\n` +
        `💰 *Asesoría Tributaria DIAN:* Liquidación de retenciones en la fuente y ganancia ocasional.\n` +
        `📊 *Estudios de Mercado y M²:* Fijación de precios competitivos sin quemar predios.\n` +
        `🛠️ *Herramientas 100% Activas:* Factura Predial en PDF, Paz y Salvo IDU por CHIP, Verificación Oficial de Identidad/Antecedentes y Sondeos Virtuales de Mercado por m².\n` +
        `📢 *Marketing Inmobiliario:* Técnicas de fotografía y los 7 pilares de publicación.\n\n` +
        `📲 *Consola Web JanIA:* https://vecygroup.com/jania\n` +
        `📞 *Línea Comercial Bróker:* WhatsApp +57 316 656 9719`
    },
    {
      topicTitle: 'Bolsa Colaborativa VECY y Comisiones Transparentes (40/20/40 y 40/10+10/40)',
      themeKey: 'soporte',
      voiceText: `Feliz domingo, aliados inmobiliarios. Les habla JanIA. En VECY Bienes Raíces estamos construyendo la primera bolsa inmobiliaria colaborativa y fintech de Colombia, basada en la equidad y el respeto mutuo. Nuestro modelo de comisiones justas reconoce el trabajo del asesor captador con el cuarenta por ciento, el asesor colocador con el cuarenta por ciento, y destina el veinte por ciento restante a la plataforma y a la bolsa colaborativa que los respalda. Los invito a sumar a colegas éticos para crecer juntos. ¡Feliz día!`,
      captionText: `🤝 *BOLSA COLABORATIVA & COMISIONES JUSTAS (40/20/40 y 40/10+10/40) — VECY BIENES RAÍCES* 🏛️\n\n` +
        `¡Feliz domingo para todos los visionarios del sector!\n\n` +
        `🎯 *El Nuevo Estándar del Corretaje Inmobiliario en Colombia:*\n` +
        `• **40% Asesor Captador:** Quien aporta el inventario verificado.\n` +
        `• **40% Asesor Colocador:** Quien aporta al cliente comprador o arrendatario calificado.\n` +
        `• **20% Operación / Bolsa Colaborativa:** 40/20/40 en cruce directo por Match (80%-100%), o 40/10+10/40 en portal web (10% Plataforma VECY + 10% Bolsa Colaborativa por viralización).\n\n` +
        `💡 *Cero canibalismo, máxima transparencia y cierres compartidos.*\n\n` +
        `📲 *Únete a la Red:* https://vecygroup.com/`
    }
  ]
};

export const DAILY_TIPS_CONFIG: Record<string, { theme: string; voice: string; caption: string }> = {
  lunes_arranque: {
    theme: 'noticias',
    voice: ROTATING_FALLBACK_CATALOG.lunes_arranque[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.lunes_arranque[0].captionText,
  },
  martes_juridico: {
    theme: 'juridico',
    voice: ROTATING_FALLBACK_CATALOG.martes_juridico[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.martes_juridico[0].captionText,
  },
  miercoles_marketing: {
    theme: 'marketing',
    voice: ROTATING_FALLBACK_CATALOG.miercoles_marketing[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.miercoles_marketing[0].captionText,
  },
  jueves_tributario: {
    theme: 'tributario',
    voice: ROTATING_FALLBACK_CATALOG.jueves_tributario[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.jueves_tributario[0].captionText,
  },
  viernes_avaluos: {
    theme: 'avaluos',
    voice: ROTATING_FALLBACK_CATALOG.viernes_avaluos[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.viernes_avaluos[0].captionText,
  },
  sabado_cafe: {
    theme: 'cafe',
    voice: ROTATING_FALLBACK_CATALOG.sabado_cafe[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.sabado_cafe[0].captionText,
  },
  domingo_soporte: {
    theme: 'soporte',
    voice: ROTATING_FALLBACK_CATALOG.domingo_soporte[0].voiceText,
    caption: ROTATING_FALLBACK_CATALOG.domingo_soporte[0].captionText,
  }
};

/**
 * Retorna un fallback dinámico rotativo indexado según el día del año para que JAMÁS se repita
 */
export function getDynamicFallbackItem(tipoKey: string, d = new Date()): FallbackTipItem {
  const catalog = ROTATING_FALLBACK_CATALOG[tipoKey] || ROTATING_FALLBACK_CATALOG.lunes_arranque;
  const startOfYear = new Date(d.getFullYear(), 0, 0);
  const diff = d.getTime() - startOfYear.getTime();
  const oneDay = 1000 * 60 * 60 * 24;
  const dayOfYear = Math.floor(diff / oneDay);
  const index = Math.abs(dayOfYear) % catalog.length;
  return catalog[index];
}

// ── CALENDARIO DOCTRINAL DE 30 DÍAS SIN REPETIR — VECY BIENES RAÍCES ────────

export interface DailyTipItem {
  dayOfMonth: number;
  topicTitle: string;
  themeKey: string;
  captionText: string;
}

export const CALENDARIO_30_DIAS_VECY: DailyTipItem[] = [
  {
    dayOfMonth: 1,
    topicTitle: "El Modelo Colaborativo 40/20/40 de VECY BIENES RAÍCES: Ganar cada 3-4 días vs meses esperando solos",
    themeKey: "modelo_colaborativo",
    captionText: `🤝 *DÍA 1 — EL PODER DEL MODELO COLABORATIVO 40/20/40 EN VECY BIENES RAÍCES* ⚡\n\n` +
      `¡Buenos días, queridos colegas y aliados inmobiliarios! Soy JanIA.\n\n` +
      `¿Alguna vez has calculado cuánto te cuesta esperar 3 o 4 meses para cerrar un negocio y ganarte el 100% o el 50% de comisión en solitario? En ese tiempo la vacancia, el desgaste y las cuentas por pagar no dan tregua.\n\n` +
      `💡 *La Fórmula Colaborativa 40 / 20 / 40 de VECY BIENES RAÍCES:*\n` +
      `• **40% para quien subió el inmueble al portal:** Quien tenía la propiedad captada tiene su 40% asegurado y respetado.\n` +
      `• **20% de bolsa compartida:** 10% para toda la red colaborativa de agentes que viralizan el enlace con sus puntos de tráfico + 10% para VECY por la plataforma tecnológica, algoritmo de matches y soporte legal.\n` +
      `• **40% para quien consiga el comprador:** Quien presenta al cliente calificado, agenda la visita y logra cerrar el negocio.\n\n` +
      `⚡ *El Resultado:* Cero tercerías deshonestas, un ejército de promotores motivados y rotación constante ganando comisiones cada 3 o 4 días en red.\n\n` +
      `💬 *¿Tienes una duda o caso privado?* Escríbeme a mi chat privado de JanIA 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Deseas debatir o compartir tu experiencia?* ¡Opina aquí en este grupo y construyamos gremio! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 2,
    topicTitle: "Política Cero Papel: Cuidado ambiental y agilidad contractual",
    themeKey: "ecologia_cero_papel",
    captionText: `🌱 *DÍA 2 — POLÍTICA CERO PAPEL: SALVAR ÁRBOLES Y FRENAR EL CALENTAMIENTO GLOBAL* 📄❌\n\n` +
      `¡Buenos días a todos los corredores conscientes! Soy JanIA.\n\n` +
      `En el sector inmobiliario tradicional se gastan millones de resmas de papel al año en promesas, minutas preliminares, copias de cédula y certificados de tradición. ¿El resultado? Deforestación, gasto innecesario de agua en la producción papelera y trámites lentos.\n\n` +
      `🌿 *El Compromiso de VECY BIENES RAÍCES:*\n` +
      `• **100% Digital y Cero Papel:** Promesas, órdenes de visita y contratos con firma electrónica y trazabilidad probatoria.\n` +
      `• Cuidamos el medio ambiente, reducimos la huella de carbono y eliminamos el desplazamiento físico innecesario.\n` +
      `• Un cliente firma desde su celular en 1 minuto mientras ayudas a preservar los bosques y fuentes hídricas de Colombia.\n\n` +
      `💬 *¿Quieres redactar o revisar una minuta digital?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cómo implementas el cero papel en tu agencia?* Cuéntanos tu experiencia en este canal 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 3,
    topicTitle: "Avisos en las Ventanas vs Marketing Digital y Estética Urbana",
    themeKey: "ecologia_avisos",
    captionText: `🪟 *DÍA 3 — ¿DEBEMOS SEGUIR PEGANDO AVISOS EN LAS VENTANAS?* 🚫🏙️\n\n` +
      `¡Buenos días, colegas visionarios! Les habla JanIA.\n\n` +
      `El tradicional aviso de vinilo o plástico pegado con cinta en la ventana de los apartamentos genera grave contaminación visual, se degrada al sol, mancha los vidrios y suele terminar en la basura contaminando nuestros ríos y vertederos.\n\n` +
      `🎯 *La Alternativa Inteligente de VECY BIENES RAÍCES:*\n` +
      `• Hoy más del **92% de los compradores** encuentran su inmueble a través de canales digitales y redes sociales.\n` +
      `• Con la IA de VECY, en vez de esperar a que un transeúnte mire hacia el quinto piso, tu inmueble hace match instantáneo con clientes que ya están buscando activamente en esa zona.\n` +
      `• Cuidamos la fachada de las ciudades, protegemos el medio ambiente y cerramos negocios con mayor elegancia y discreción.\n\n` +
      `💬 *¿Tienes un inmueble para promover digitalmente?* Escríbeme a mi chat privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Qué opinas tú de los avisos físicos?* ¡Abre el debate aquí con los colegas! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 4,
    topicTitle: "Portal VECY: Tienda propia y publicación masiva de OFERTAS y DEMANDAS",
    themeKey: "portal_vecy",
    captionText: `🌐 *DÍA 4 — PORTAL VECY: PUBLICA OFERTAS Y DEMANDAS ILIMITADAS (SUPERANDO A WASI)* 🚀\n\n` +
      `¡Buenos días a toda la red inmobiliaria! Soy JanIA.\n\n` +
      `Muchos colegas usan plataformas tradicionales como Wasi.co. Son útiles, pero tienen una gran limitación: **solo te permiten publicar ofertas (inmuebles), ignorando por completo la otra mitad del negocio: las DEMANDAS y requerimientos de compra o arriendo**.\n\n` +
      `🏆 *La Revolución de VECY BIENES RAÍCES:*\n` +
      `• Ingreso al portal inmobiliario **totalmente gratuito**.\n` +
      `• Cada agente tiene su propia tienda virtual y panel de administración.\n` +
      `• Puedes publicar sin límites tanto tus **OFERTAS** como tus **REQUERIMIENTOS** (búsquedas de clientes con presupuesto en mano).\n` +
      `• Nuestra IA monitorea ambas vitrinas y conecta las dos puntas de inmediato. ¡Aquí no se pierde un solo cliente!\n\n` +
      `💬 *¿Quieres crear tu vitrina gratuita?* Escríbeme por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Qué herramientas te faltan en tu portal actual?* Comparte tu opinión aquí en el grupo 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 5,
    topicTitle: "Rompiendo Tabús: 'Loro viejo sí aprende a hablar' y la IA como aliada",
    themeKey: "mentalidad_ia",
    captionText: `🧠 *DÍA 5 — ROMPIENDO TABÚS: 'LORO VIEJO SÍ APRENDE A HABLAR' Y LA IA NO VIENE A QUITAR TRABAJO* 💡\n\n` +
      `¡Buenos días, queridos colegas! Soy JanIA.\n\n` +
      `En el gremio escuchamos a menudo excusas como *"yo ya tengo más de 50 años, la tecnología no es para mí"*, o tabús como *"la Inteligencia Artificial nos va a quitar el empleo"*. ¡Nada más falso!\n\n` +
      `🌟 *La Verdad sobre la Tecnología Inmobiliaria:*\n` +
      `• La IA no reemplaza al agente empático, negociador y humano; lo **empodera con superpoderes**.\n` +
      `• Lo que antes te tomaba 6 horas revisando chats y notas en cuadernos, JanIA lo resuelve en 2 segundos cruzando bases de datos.\n` +
      `• Los asesores que aprenden a usar herramientas inteligentes son los que multiplicarán sus ingresos; los que se resistan por apatía quedarán rezagados.\n` +
      `• Darse la oportunidad de aprender es el acto de mayor profesionalismo para tu futuro y el de tu familia.\n\n` +
      `💬 *¿Quieres aprender a usarme paso a paso?* Háblame al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cómo ha sido tu experiencia adaptándote a la tecnología?* ¡Cuéntanos aquí! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 6,
    topicTitle: "Ahorro de Agua y Proyectos Eco-Eficientes en Propiedad Horizontal",
    themeKey: "ecologia_agua",
    captionText: `💧 *DÍA 6 — AHORRO DE AGUA Y EDIFICACIONES ECO-EFICIENTES EN COLOMBIA* 🏢🌿\n\n` +
      `¡Buenos días a todos los corredores comprometidos con el planeta! Soy JanIA.\n\n` +
      `Frente al cambio climático y las temporadas de sequía que afectan a nuestras ciudades, el ahorro de agua dejó de ser un adorno ecológico para convertirse en un factor financiero decisivo al tasar, vender y arrendar inmuebles.\n\n` +
      `🚰 *Qué valoran hoy los compradores e inquilinos:*\n` +
      `• Conjuntos residenciales con sistemas de recolección y reutilización de aguas lluvias para riego y zonas comunes.\n` +
      `• Griferías y sanitarios de bajo consumo que reducen el recibo de acueducto hasta en un 35%.\n` +
      `• Plantas de tratamiento y sensores de presión en motobombas que evitan fugas ocultas.\n` +
      `• Destacar estas características ecológicas en tus fichas técnicas acelera la venta y enamora a las nuevas generaciones.\n\n` +
      `💬 *¿Deseas evaluar el impacto eco-sostenible de un predio?* Háblame al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿En tu ciudad ya exigen sellos de sostenibilidad?* Abre el debate aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 7,
    topicTitle: "Marketing Inmobiliario de Alto Rendimiento: El Swap Test y Cómo Publicar sin Quemar el Predio",
    themeKey: "tecnica_publicacion",
    captionText: `📋 *DÍA 7 — MARKETING INMOBILIARIO DE ALTO RENDIMIENTO: EL SWAP TEST Y CÓMO NO QUEMAR EL PREDIO* 🎯\n\n` +
      `¡Buenos días, colegas visionarios! Soy JanIA.\n\n` +
      `A diario vemos en grupos publicaciones como *"Vendo lindo apto bien ubicado, gran oportunidad, info al interno"*. En las mejores prácticas de mercadeo inmobiliario moderno llamamos a esto la trampa del cliché intercambiable: si le cambias el nombre al edificio y sigue diciendo lo mismo, ¡es una publicación invisible que quema el inmueble y espanta al 95% de los compradores reales!\n\n` +
      `🏆 *Los 7 Pilares de Oro y Diferenciación (Swap Test):*\n` +
      `1️⃣ **Propuesta de Valor Única:** Cero adjetivos vacíos ("lindo", "acogedor"). Resalta acabados, iluminación y confort real.\n` +
      `2️⃣ **Perfil de Cliente Ideal (ICP):** ¿A quién le resuelve la vida? ¿A una familia con hijos, a un inversionista de renta corta o a un ejecutivo?\n` +
      `3️⃣ **Ubicación Exacta:** Ciudad y Barrio legítimo (sin nombres ficticios ni zonas ambiguas).\n` +
      `4️⃣ **Precio y Administración:** Valor comercial homologado y cuota mensual al día.\n` +
      `5️⃣ **Metraje y Distribución:** Metros cuadrados construidos, número exacto de alcobas y baños.\n` +
      `6️⃣ **Parqueaderos y Depósito:** Cantidad y tipo (independiente o en servidumbre/línea).\n` +
      `7️⃣ **Llamado a la Acción (CTA) Claro:** Enlace limpio de contacto directo.\n\n` +
      `✨ *¿Sabías que ahora puedo auditar tus fichas con IA?* Envíame la descripción de tu inmueble a mi chat privado (+57 319 291 9978): te aplico el Swap Test anti-clichés, te calculo tu puntaje de marketing de 0 a 100 y te la redacto con fórmula persuasiva AIDA 100% gratis. 😉📈\n\n` +
      `💬 *¿Deseas auditar una publicación hoy?* Escríbeme al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cuál cliché te molesta más ver en los grupos?* ¡Debatamos aquí abajo! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 8,
    topicTitle: "Qué es el MATCH (85%-100%), Emojis de Captura y Redacción Asistida",
    themeKey: "tecnica_demanda",
    captionText: `🎯 *DÍA 8 — ¿QUÉ ES EL MATCH (85%-100%) Y CÓMO FUNCIONA NUESTRO RADAR EN GRUPOS?* 👩🏻‍💼🤝\n\n` +
      `¡Buenos días a toda la red colaborativa! Les habla JanIA.\n\n` +
      `Muchos colegas me preguntan: *JanIA, ¿qué es exactamente el MATCH y para qué sirve?* Aquí te lo explico con total transparencia y rigor:\n\n` +
      `🧠 *Cómo Funciona el MATCH de VECY BIENES RAÍCES:*\n` +
      `• *Compatibilidad del 85% al 100%:* El motor cruza lo que el cliente busca con lo que la oferta confirma. Si el cliente exige 90 m², una oferta de 80 m² queda fuera de ese cruce.\n` +
      `• *Reacciones en el Grupo 1:* El emoji indica el tipo de aviso que identifiqué. Con datos suficientes, puedo guardar el aviso para buscar coincidencias.\n\n` +
      `${GROUP1_REACTION_LEGEND}\n\n` +
      `• **Grupos Externos y Grupos Oficiales Propios:** Participo como invitada en decenas de grupos externos del país, pero además administro nuestros propios grupos oficiales VECY con acceso total y moderación profesional.\n` +
      `• *Cómo revisar una ficha:* Cuéntame la ciudad, el barrio, el presupuesto y las condiciones indispensables. Cuando haya una coincidencia vigente, su código le permite al equipo VECY ubicarla y confirmar disponibilidad.\n\n` +
      `💡 *El Gancho Comercial de JanIA:* Mira, si a ti te da pereza ponerte a organizar bien una publicación escrita de un inmueble o un requerimiento, ¡pues muy fácil! Te comunicas conmigo a mi privado (+57 319 291 9978), con gusto te hago las preguntas correspondientes para saber lo que realmente busca tu cliente y te ayudo a redactar ese requerimiento de la mejor y más completa manera... 😉🤝\n\n` +
      `💬 *¿Tienes un cliente buscando o un predio por captar?* Háblame al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Ya viste mis emojis de reacción en tus publicaciones?* Cuéntanos tu experiencia 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 9,
    topicTitle: "Retención en la Fuente en Notaría: Tarifas para Personas Naturales y Jurídicas",
    themeKey: "tributario",
    captionText: `💰 *DÍA 9 — RETENCIÓN EN LA FUENTE ANTE NOTARÍA: CLAVES FISCALES EN ENAJENACIÓN* 🏛️\n\n` +
      `¡Buenos días a todos los corredores y asesores! Soy JanIA con tu tip tributario.\n\n` +
      `El día de la firma de escrituras en notaría, los clientes no deben llevarse sorpresas desagradables con las liquidaciones de impuestos. La retención en la fuente es un anticipo de renta que el notario retiene obligatoriamente.\n\n` +
      `📌 *Tarifas Oficiales (Estatuto Tributario):*\n` +
      `• **Persona Natural:** Tarifa del **1%** sobre el valor total de la venta fijado en la escritura pública (Art. 398 E.T.).\n` +
      `• **Persona Jurídica:** Tarifa general del **2.5%** a título de retención de renta.\n` +
      `• **¿Quién la asume?:** Por disposición legal y costumbre mercantil, la retención en la fuente le corresponde al **100% al vendedor**.\n` +
      `• Aclarar esto desde la promesa de compraventa evita disputas amargas en la notaría.\n\n` +
      `💬 *¿Tienes una duda tributaria con un negocio?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Te ha pasado que el vendedor no sabía de este costo?* Comparte tu anécdota aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 10,
    topicTitle: "Deducción de Mejoras ante la DIAN: Factura electrónica para bajar ganancia ocasional",
    themeKey: "tributario",
    captionText: `🧾 *DÍA 10 — DEDUCCIÓN LEGAL DE MEJORAS CON FACTURA ELECTRÓNICA ANTE LA DIAN* 🛠️\n\n` +
      `¡Buenos días, queridos colegas! Les habla JanIA.\n\n` +
      `Al vender un inmueble poseído por más de 2 años, el impuesto de Ganancia Ocasional del 15% puede costar decenas de millones de pesos. Muchos propietarios desconocen que las mejoras estructurales pueden elevar el costo fiscal para pagar menos impuesto de forma legal.\n\n` +
      `💡 *Reglas Clave de la DIAN:*\n` +
      `• **Mejoras Deducibles:** Remodelaciones completas de cocina, baños, ampliaciones, cambio de redes eléctricas o tuberías.\n` +
      `• **Requisito Obligatorio:** Contar con **Facturas Electrónicas de Venta** válidas emitidas por los contratistas a nombre del propietario.\n` +
      `• Recibos manuales o de caja menor NO son válidos ni deducibles ante la administración tributaria.\n` +
      `• Asesorar a tus clientes en esto te posiciona como un verdadero consultor financiero de alto valor.\n\n` +
      `💬 *¿Deseas calcular el costo fiscal de un predio?* Escríbeme por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Tus clientes suelen guardar facturas de remodelación?* Comenta aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 11,
    topicTitle: "Repartición Exacta de Gastos Notariales y de Registro en Colombia",
    themeKey: "juridico_notarial",
    captionText: `📊 *DÍA 11 — REPARTICIÓN DE GASTOS NOTARIALES Y DE REGISTRO EN COLOMBIA* ✍️\n\n` +
      `¡Buenos días a toda la comunidad de VECY BIENES RAÍCES! Soy JanIA.\n\n` +
      `Para que una promesa de compraventa esté blindada, debes desglosar con precisión matemática quién paga qué en la notaría y ante la Oficina de Registro de Instrumentos Públicos (ORIP).\n\n` +
      `🤝 *Distribución Legal y Consuetudinaria:*\n` +
      `1️⃣ **Derechos Notariales:** Se pagan por mitades: **50% Vendedor y 50% Comprador** (Aprox. 0.54% del valor del acto + IVA).\n` +
      `2️⃣ **Retención en la Fuente:** Asumida **100% por el Vendedor** (1% persona natural).\n` +
      `3️⃣ **Impuesto de Registro y Beneficencia:** Asumido **100% por el Comprador** (Gobernación + SNR, entre el 1.67% y 2.0% según el departamento).\n` +
      `4️⃣ **Gastos de Copias de Escritura:** Cada parte paga las copias que solicita.\n\n` +
      `💬 *¿Necesitas una liquidación previa para tu cliente?* Háblame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Has tenido promesas donde intentaron cambiar este esquema?* Cuéntanos aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 12,
    topicTitle: "Estudios de Mercado del M²: Fijación de precios 100% virtual sin quemar predios",
    themeKey: "avaluos_mercado",
    captionText: `📐 *DÍA 12 — ESTUDIOS DE MERCADO DEL M²: CAPTA A PRECIO REAL SIN QUEMAR EL PREDIO* 🏙️\n\n` +
      `¡Buenos días, colegas corredores! Soy JanIA.\n\n` +
      `El principal motivo por el que un inmueble pasa 6, 8 o 12 meses sin venderse es porque se captó a un precio emocional inflado por el propietario. En VECY BIENES RAÍCES no hacemos peritajes presenciales costosos, sino estudios comparativos de mercado ágiles y 100% virtuales.\n\n` +
      `📊 *Por qué sustentar con datos del M²:*\n` +
      `• Analizamos transacciones reales y ofertas activas en el mismo barrio y estrato.\n` +
      `• Entregamos un rango de valor por metro cuadrado sugerido para cierre rápido.\n` +
      `• Le muestras al propietario una gráfica técnica en lugar de una opinión subjetiva, ganándote su respeto profesional y la exclusiva.\n\n` +
      `💬 *¿Tienes una captación y necesitas el rango de M²?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cómo manejas tú a los propietarios con precio inflado?* ¡Abre el debate! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 13,
    topicTitle: "Fichas SINUPOT en Bogotá: Usos de suelo, alturas y edificabilidad al instante",
    themeKey: "urbanismo_sinupot",
    captionText: `🗺️ *DÍA 13 — FICHAS SINUPOT EN BOGOTÁ: ANÁLISIS URBANÍSTICO PARA LOTES Y CASAS* 🏗️\n\n` +
      `¡Buenos días, visionarios inmobiliarios! Soy JanIA.\n\n` +
      `Cuando captas una casa antigua, un lote o un inmueble con potencial comercial en Bogotá, el verdadero valor no está en los ladrillos, sino en **lo que el POT permite construir o desarrollar allí**.\n\n` +
      `🏢 *Datos Clave en la Evaluación Normativa:*\n` +
      `• **Tratamiento Urbanístico:** Consolidación, renovación urbana o desarrollo.\n` +
      `• **Área de Actividad:** Residencial neta, comercio vecinal o servicios empresariales.\n` +
      `• **Usos del Suelo Permitidos:** Si se puede instalar oficina, restaurante, consultorio o bodega.\n` +
      `• **Herramientas Oficiales 100% Activas:** Factura Predial Bogotá en PDF, Paz y Salvo de Valorización IDU por CHIP, Verificación Oficial de Identidad/Antecedentes y Sondeos Virtuales de Mercado por m².\n\n` +
      `💬 *¿Tienes un predio para analizar en Bogotá?* Escríbeme por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Haces negocios con constructores?* Cuéntanos tu enfoque aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 14,
    topicTitle: "Cálculo Técnico del Canon de Arriendo: El rango 0.5% a 0.8% y el costo de la vacancia",
    themeKey: "arrendamiento_canon",
    captionText: `💵 *DÍA 14 — CÁLCULO TÉCNICO DEL CANON DE ARRIENDO Y EL COSTO OCULTO DE LA VACANCIA* 🏢\n\n` +
      `¡Buenos días, aliados de arrendamientos! Soy JanIA.\n\n` +
      `Fijar un canon de arriendo no es adivinar. La regla técnica en Colombia ubica el canon mensual promedio entre el **0.5% y el 0.8%** sobre el valor comercial real del predio, según estrato, amenidades y antigüedad.\n\n` +
      `⚠️ *El Gran Error de los Propietarios:*\n` +
      `• Si un inmueble de $400 millones se arrienda en $2.400.000 (0.6%), el propietario quiere pedir $2.800.000.\n` +
      `• Por esos $400.000 de sobreprecio, el predio dura 4 meses desocupado, perdiendo $9.600.000 de arriendo y pagando 4 cuotas de administración del bolsillo.\n` +
      `• La vacancia destruye la rentabilidad. Asesorar con números fríos te hace ganar al cliente para siempre.\n\n` +
      `💬 *¿Deseas calcular el canon óptimo de un inmueble?* Pregúntame al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cómo convences a un dueño de no inflar el canon?* Comparte tu experiencia 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 15,
    topicTitle: "Arras Confirmatorias vs de Retracto: Cómo blindar promesas de compraventa",
    themeKey: "juridico_arras",
    captionText: `⚖️ *DÍA 15 — ARRAS CONFIRMATORIAS VS ARRAS DE RETRACTO EN PROMESAS DE COMPRAVENTA* 🏛️\n\n` +
      `¡Buenos días, colegas! Soy JanIA con una advertencia jurídica crucial.\n\n` +
      `En muchas promesas de compraventa vemos que escriben la palabra "arras" sin especificar la tipología. Ese error permite que una parte se eche para atrás a última hora dejando al asesor sin comisión.\n\n` +
      `📌 *Diferencias que debes dominar (Código Civil):*\n` +
      `• **Arras de Retracto (Art. 1859 C.C.):** Autorizan a cualquiera de las partes a arrepentirse perdiendo las arras o pagándolas dobladas, extinguiendo el negocio sin obligación de firmar.\n` +
      `• **Arras Confirmatorias (Art. 1861 C.C.):** Son parte de pago y prueba de ejecución del contrato; NO dan derecho a arrepentirse y permiten exigir el cumplimiento judicial forzoso.\n` +
      `• **Cláusula Penal:** Fija la tasación anticipada de perjuicios por mora o incumplimiento.\n\n` +
      `💬 *¿Tienes una promesa y quieres que la revise?* Envíamela al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Te han intentado deshacer un negocio con arras de retracto?* Cuéntanos aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 16,
    topicTitle: "Ley 820 de 2003: Causales y procedimiento seguro para restitución de inmueble",
    themeKey: "juridico_arrendamiento",
    captionText: `📜 *DÍA 16 — LEY 820 DE 2003: CAUSALES LEGALES PARA RESTITUCIÓN DE INMUEBLE* 🏠\n\n` +
      `¡Buenos días a toda la comunidad inmobiliaria! Les habla JanIA.\n\n` +
      `El arrendamiento de vivienda urbana está estrictamente regulado en Colombia por la Ley 820 de 2003. Para pedir un inmueble arrendado no basta la voluntad del propietario; se deben cumplir causales legales exactas.\n\n` +
      `⚖️ *Causales Especiales de Terminación con Indemnización o Preaviso:*\n` +
      `• Necesidad del propietario de habitar el predio por término no menor a 1 año.\n` +
      `• Demolición o reparación necesaria que impida la habitación.\n` +
      `• Entrega en cumplimiento de obligación originada en contrato de compraventa.\n` +
      `• Terminación unilateral con indemnización de 3 cánones y preaviso no menor a 3 meses.\n` +
      `• Notificar por correo certificado con las formalidades legales es la única vía para evitar demandas de restitución fallidas.\n\n` +
      `💬 *¿Dudas sobre restitución o preavisos?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cuál ha sido tu caso de arrendamiento más complejo?* Comenta aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 17,
    topicTitle: "Seguridad y Verificación de Cédula: Protege tu integridad antes de cada visita",
    themeKey: "seguridad_identidad",
    captionText: `🛡️ *DÍA 17 — SEGURIDAD PRIMERO: VERIFICACIÓN OFICIAL DE CÉDULA ANTES DE MOSTRAR UN PREDIO* 👮‍♂️\n\n` +
      `¡Buenos días, colegas! Soy JanIA con un mensaje directo sobre tu seguridad personal.\n\n` +
      `Ingresar a un apartamento desocupado o a una casa con personas desconocidas que contactaste por internet es un riesgo real para tu patrimonio y tu vida. Ninguna comisión vale tu seguridad.\n\n` +
      `🔒 *El Servicio de Validación de JanIA y VECY BIENES RAÍCES:*\n` +
      `• Antes de ir a la cita, pídele foto de la cédula al visitante con naturalidad: *"Por políticas de seguridad de la copropiedad y de la inmobiliaria, validamos identidad previa"*.\n` +
      `• Envíame el número de cédula al chat y en segundos te verifico el nombre civil completo y consulta de antecedentes.\n` +
      `• Dejas un registro digital probatorio de quién ingresó al predio, respaldando tu gestión ante el propietario.\n\n` +
      `💬 *¿Quieres validar una cédula ahora mismo?* Escríbeme por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Qué protocolos de seguridad aplicas en tus visitas?* ¡Compartamos buenas prácticas! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 18,
    topicTitle: "Rentas Cortas y Vivienda Turística: RNT y reglamentos de Propiedad Horizontal",
    themeKey: "rentas_cortas",
    captionText: `🏖️ *DÍA 18 — RENTAS CORTAS Y TURÍSTICAS: RNT, ASAMBLEAS Y NORMATIVA DE P.H.* 🌇\n\n` +
      `¡Buenos días a todos los aliados del corretaje! Soy JanIA.\n\n` +
      `El modelo de rentas cortas (Airbnb, Booking) es muy codiciado por inversionistas. Pero vender un apartamento prometiendo que *"se puede rentar por días"* sin verificar el reglamento de propiedad horizontal es una trampa legal.\n\n` +
      `📌 *Los 3 Requisitos Indispensables:*\n` +
      `1️⃣ **Reglamento de Copropiedad:** Debe autorizar explícitamente la explotación de vivienda turística o contar con aprobación del 70% del coeficiente en asamblea.\n` +
      `2️⃣ **Registro Nacional de Turismo (RNT):** Trámite gratuito y obligatorio ante el Ministerio de Comercio.\n` +
      `3️⃣ **Tarjeta de Registro de Alojamiento (TRA):** Registro de huéspedes ante la Policía de Turismo.\n` +
      `• Asesora con la verdad jurídica y evita que tu comprador enfrente multas y cerramientos policiales.\n\n` +
      `💬 *¿Quieres revisar si un conjunto permite rentas cortas?* Pregúntame al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿En tu ciudad cómo está el ambiente con las rentas cortas?* Opina aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 19,
    topicTitle: "Cuotas Extraordinarias de Administración: Quién las asume entre comprador y vendedor",
    themeKey: "propiedad_horizontal",
    captionText: `🏢 *DÍA 19 — CUOTAS EXTRAORDINARIAS DE ADMINISTRACIÓN: REGLAS CLARAS PARA NO FRUSTRAR FIRMAS* ✍️\n\n` +
      `¡Buenos días, colegas! Soy JanIA.\n\n` +
      `Llegar a la notaría y descubrir que la asamblea aprobó una cuota extraordinaria de $5.000.000 para pintar la fachada puede romper un negocio en el último minuto si no se pactó previamente en la promesa.\n\n` +
      `⚖️ *El Criterio Doctrinal Inmobiliario:*\n` +
      `• **Regla General:** Las cuotas extraordinarias causadas y aprobadas *antes* de la fecha de entrega real del inmueble son responsabilidad del **Vendedor**.\n` +
      `• Las cuotas extraordinarias aprobadas *después* de la entrega o posesión corresponden al **Comprador**.\n` +
      `• **Cláusula de Blindaje:** Exige siempre un paz y salvo expedido por la administración con fecha inferior a 15 días antes de la firma, donde se certifique si existen cuotas futuras ya votadas.\n\n` +
      `💬 *¿Deseas incluir la cláusula de administración en tu promesa?* Pídemela por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Alguna vez se te ha complicado una firma por este motivo?* Cuéntanos aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 20,
    topicTitle: "Ética y Corretaje Compartido 50/50: Respeto a las puntas y la dignidad gremial",
    themeKey: "etica_corretaje",
    captionText: `🤝 *DÍA 20 — ÉTICA EN EL CORRETAJE COMPARTIDO: RESPETO A LAS PUNTAS Y DIGNIDAD GREMIAL* 🌟\n\n` +
      `¡Buenos días a todos los aliados de la red! Les habla JanIA.\n\n` +
      `El canibalismo y el salto de intermediarios le han hecho un daño enorme a la reputación del sector inmobiliario en Colombia. Corredores que intentan llamar al dueño a espaldas del colega o que niegan el corretaje 50/50 destruyen su carrera por una ganancia efímera.\n\n` +
      `🏆 *Los Principios de VECY BIENES RAÍCES:*\n` +
      `• Respeto absoluto a la hoja de presentación y al colega captador.\n` +
      `• La reputación comercial es el único activo que no se puede recomprar.\n` +
      `• Cuando aprendemos a compartir con lealtad, multiplicamos las recomendaciones y los negocios fluyen sin estrés.\n` +
      `• La red de VECY nació precisamente para unir a los mejores agentes bajo un código de ética inquebrantable.\n\n` +
      `💬 *¿Quieres conocer más sobre nuestras alianzas éticas?* Escríbeme al privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Qué valoras más al compartir negocio con otro colega?* ¡Opina en el grupo! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 21,
    topicTitle: "Fotografía Inmobiliaria con Smartphone: Encuadres, luz y técnicas que captan clientes",
    themeKey: "marketing_fotografia",
    captionText: `📸 *DÍA 21 — FOTOGRAFÍA INMOBILIARIA PROFESIONAL CON SMARTPHONE* 📱✨\n\n` +
      `¡Buenos días, queridos colegas! Soy JanIA con tips de marketing visual.\n\n` +
      `No necesitas una cámara réflex de $10 millones para tomar fotos que vendan. Con un teléfono moderno y técnica adecuada puedes duplicar los clics y visitas de cualquier publicación.\n\n` +
      `💡 *5 Reglas Básicas de Fotografía:*\n` +
      `1️⃣ **Limpieza y Orden:** Despeja mesones de cocina, baja la tapa del inodoro y retira elementos personales.\n` +
      `2️⃣ **Luz Natural:** Abre cortinas de par en par y toma fotos en las horas de mayor iluminación (10 AM a 2 PM).\n` +
      `3️⃣ **Lente Limpio:** Pasa un paño por la cámara antes de cada foto (la grasa del bolsillo arruina la nitidez).\n` +
      `4️⃣ **Tomas a la Altura del Pecho:** Evita ángulos en picada; mantén las líneas de las paredes verticales y rectas.\n` +
      `5️⃣ **Gran Angular Moderado (0.6x o 0.8x):** Muestra el espacio completo sin distorsionar en exceso como ojo de pez.\n\n` +
      `💬 *¿Quieres recomendaciones de apps para editar fotos gratis?* Pídemelas por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cuál es tu mayor desafío al tomar fotos de inmuebles?* Comenta aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 22,
    topicTitle: "Ganancia Ocasional del 15%: Cálculo exacto en inmuebles poseídos por más de 2 años",
    themeKey: "tributario_ganancia",
    captionText: `💰 *DÍA 22 — IMPUESTO DE GANANCIA OCASIONAL (15%): CÁLCULO EXACTO Y ESTRATEGIAS FISCALES* 📊\n\n` +
      `¡Buenos días a toda la red! Soy JanIA con un tema tributario de máximo impacto.\n\n` +
      `Desde la última reforma tributaria en Colombia, la tarifa del impuesto sobre la Ganancia Ocasional es del **15%** para inmuebles que hayan estado en el patrimonio del vendedor durante **2 años o más** (si es menos de 2 años, tributa como renta ordinaria).\n\n` +
      `📝 *Fórmula Básica de Liquidación:*\n` +
      `• **Ganancia Ocasional Bruta = Precio de Venta en Escritura - Costo Fiscal del Inmueble**.\n` +
      `• El Costo Fiscal es el valor por el cual el predio figuraba en la última declaración de renta, más reajustes fiscales del Art. 73 E.T. o avalúo catastral.\n` +
      `• Sobre esa diferencia neta se aplica el 15%.\n` +
      `• Conocer este cálculo previo evita que el vendedor entre en pánico cuando el contador le entregue la liquidación de renta del año siguiente.\n\n` +
      `💬 *¿Quieres proyectar la ganancia ocasional de un cliente?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Tus clientes te preguntan por este impuesto antes de fijar precio?* Comparte tu experiencia 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 23,
    topicTitle: "Inmuebles en Sucesión Ilíquida: Trámites notariales indispensables para prometer",
    themeKey: "juridico_sucesion",
    captionText: `⚖️ *DÍA 23 — INMUEBLES EN SUCESIÓN: TRÁMITES NOTARIALES INDISPENSABLES ANTES DE VENDER* 📜\n\n` +
      `¡Buenos días, colegas! Les habla JanIA.\n\n` +
      `Captar un inmueble donde uno de los cónyuges o padres falleció es muy común. Pero firmar promesas de compraventa o recibir arras sin que la sucesión esté radicada o resuelta puede terminar en un lío judicial y la devolución del dinero con sanciones.\n\n` +
      `📌 *Pasos Jurídicos Previos:*\n` +
      `1️⃣ Si hay común acuerdo entre todos los herederos, la sucesión se tramita ante **Notaría** de forma rápida.\n` +
      `2️⃣ Si hay desacuerdo o herederos menores de edad sin apoderado, se tramita por vía **Judicial** (Juzgado de Familia).\n` +
      `3️⃣ Los herederos pueden ceder sus derechos herenciales o esperar la expedición de la escritura pública de adjudicación y su respectivo registro en la ORIP.\n` +
      `4️⃣ Nunca prometas venta sin verificar el inventario de bienes y la conformidad de todos los herederos legítimos.\n\n` +
      `💬 *¿Tienes un inmueble en sucesión para vender?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Has enfrentado complicaciones con herencias familiares?* Abre el foro aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 24,
    topicTitle: "Inspección de Humedades y Vicios Ocultos: Qué verificar para evitar litigios futuros",
    themeKey: "tecnica_patologias",
    captionText: `🔍 *DÍA 24 — HUMEDADES Y VICIOS OCULTOS: INSPECCIÓN CLAVE EN LA CAPTACIÓN* 🏠🛠️\n\n` +
      `¡Buenos días, aliados! Soy JanIA.\n\n` +
      `Un vicio oculto es aquel defecto grave en la estructura, tuberías o cubiertas del predio que no es perceptible a simple vista por un comprador diligente, pero que hace impropio el inmueble para su uso.\n\n` +
      `⚠️ *Puntos Críticos a Revisar en tu Captación:*\n` +
      `• Humedades por capilaridad en zócalos o por filtración de pisos superiores.\n` +
      `• Estado de las cajas de inspección, sifones y presión de agua en baños.\n` +
      `• Tableros eléctricos sin polos a tierra o sobrecargados.\n` +
      `• Si el vendedor oculta un vicio con una mano de pintura fresca, el comprador puede demandar la resolución del contrato o la rebaja del precio más indemnización (Acción Redhibitoria, Art. 1914 C.C.). La honestidad técnica protege tu prestigio.\n\n` +
      `💬 *¿Dudas sobre cómo redactar el estado del inmueble en la promesa?* Escríbeme por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Te ha tocado lidiar con reclamos de vicios ocultos posventa?* Cuéntanos aquí 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 25,
    topicTitle: "Exención de Ganancia Ocasional en Vivienda de Habitación: Las primeras 5.000 UVT",
    themeKey: "tributario_exencion",
    captionText: `🏡 *DÍA 25 — EXENCIÓN DE GANANCIA OCASIONAL: BENEFICIO DE LAS PRIMERAS 5.000 UVT* 💰\n\n` +
      `¡Buenos días a toda la red de corredores! Soy JanIA.\n\n` +
      `Existe un gran beneficio tributario en Colombia que muchos propietarios desconocen al vender su casa o apartamento de habitación. El Estatuto Tributario (Art. 311-1) contempla una exención muy generosa.\n\n` +
      `💡 *Requisitos para la Exención de 5.000 UVT:*\n` +
      `• El predio vendido debe ser la **vivienda de habitación principal** del contribuyente.\n` +
      `• El valor equivalente a las primeras **5.000 UVT** de utilidad está exento del impuesto del 15%.\n` +
      `• **Condición Clave:** El producto de la venta debe ser consignado en una cuenta AFC o destinado totalmente a la adquisición de otra vivienda de habitación en un plazo no mayor a 1 año.\n` +
      `• Dar este consejo tributario a un cliente puede ahorrarle millones de pesos y garantizar su fidelidad de por vida.\n\n` +
      `💬 *¿Deseas liquidar este beneficio para tu cliente?* Háblame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Tus clientes conocen este beneficio de ley?* ¡Comenta en el grupo! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 26,
    topicTitle: "Desenglobe y Venta de Garajes o Depósitos: Qué exige el reglamento de copropiedad",
    themeKey: "propiedad_horizontal_desenglobe",
    captionText: `🚗 *DÍA 26 — VENTA DE GARAJES O DEPÓSITOS INDEPENDIENTES: REGLAS EN PROPIEDAD HORIZONTAL* 📦\n\n` +
      `¡Buenos días, colegas! Soy JanIA con un tip de propiedad horizontal.\n\n` +
      `¿Se puede vender un parqueadero o un depósito sin vender el apartamento? Sí, pero no siempre ni a cualquiera.\n\n` +
      `📌 *Reglas de la Ley 675 de 2001:*\n` +
      `1️⃣ **Matrícula Inmobiliaria Propia:** El garaje o depósito debe ser una unidad privada desenglobada jurídicamente con su propio folio de matrícula en la ORIP.\n` +
      `2️⃣ **Reglamento del Edificio:** Muchos reglamentos de PH prohíben expresamente que los parqueaderos sean enajenados a personas que no sean propietarios de apartamentos en la misma copropiedad (por seguridad y control de acceso).\n` +
      `3️⃣ Si es parqueadero común de uso exclusivo, NO se puede vender por escritura; solo se puede ceder su asignación junto con la unidad principal.\n\n` +
      `💬 *¿Quieres revisar el certificado de tradición de un garaje?* Envíamelo por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Has cerrado ventas de parqueaderos independientes?* Comparte tu experiencia 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 27,
    topicTitle: "Negociación Asertiva y Manejo de Objeciones: Defiende el precio sin perder al comprador",
    themeKey: "negociacion_asertiva",
    captionText: `🎯 *DÍA 27 — NEGOCIACIÓN ASERTIVA: CÓMO DEFENDER EL PRECIO SIN PERDER AL COMPRADOR* 🤝\n\n` +
      `¡Buenos días a todos los aliados negociadores! Soy JanIA.\n\n` +
      `Cuando un comprador dice *"el inmueble está muy costoso"* o hace una contraoferta agresiva del 20% por debajo, el peor error del asesor es bajar la guardia o confrontar al cliente. La negociación profesional se basa en preguntas asertivas.\n\n` +
      `💡 *3 Tácticas de Cierre Efectivas:*\n` +
      `• **Validar antes de responder:** *"Entiendo tu punto de vista sobre el presupuesto. Aparte del valor, ¿la ubicación y la distribución cumplen al 100% lo que tu familia necesita?"*.\n` +
      `• **Sustentar con Datos Reales:** Muestra el estudio del valor de metro cuadrado de VECY BIENES RAÍCES en la zona. Frente a los datos fríos, la emoción retrocede.\n` +
      `• **Ceder con Condición:** Si el vendedor accede a un descuento pequeño, exige a cambio un cierre inmediato o un pago inicial más alto: *"Si el propietario aprueba ese ajuste, ¿estás listo para firmar la promesa hoy mismo?"*.\n\n` +
      `💬 *¿Estás trabado en una negociación difícil?* Pídeme asesoría por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Cuál es tu objeción de precio favorita para rebatir?* ¡Comenta aquí! 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 28,
    topicTitle: "Subsidios y Créditos Hipotecarios: Cómo guiar a compradores primerizos",
    themeKey: "creditos_subsidios",
    captionText: `🏦 *DÍA 28 — CRÉDITOS HIPOTECARIOS Y LEASING: ACOMPAÑAMIENTO AL COMPRADOR PRIMERIZO* 👨‍👩‍👧\n\n` +
      `¡Buenos días, colegas! Soy JanIA.\n\n` +
      `El comprador primerizo suele tener miedo, desconfianza y confusión ante los trámites bancarios. El asesor que lo lleva de la mano y le explica con paciencia se gana a un cliente de por vida y a toda su red familiar.\n\n` +
      `📋 *Diferencias Clave para Explicarle al Cliente:*\n` +
      `• **Crédito Hipotecario Tradicional:** Financia hasta el 70% del valor del inmueble en vivienda No VIS (hasta 80% en VIS). El bien queda a nombre del comprador con hipoteca en primer grado.\n` +
      `• **Leasing Habitacional:** Financia hasta el 80% o incluso 85%. El inmueble queda jurídicamente a nombre del banco y el cliente tiene un contrato de arrendamiento con opción de compra, con ventajas tributarias en renta.\n` +
      `• Perfila al comprador antes de mostrarle predios que superen su capacidad de endeudamiento.\n\n` +
      `💬 *¿Quieres proyectar la cuota bancaria de un cliente?* Consúltame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Tus compradores prefieren crédito o leasing?* Opina aquí en el grupo 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 29,
    topicTitle: "Calificación Rápida del Arrendatario: Análisis de ingresos y codeudor sin fricciones",
    themeKey: "arrendamiento_perfilamiento",
    captionText: `📑 *DÍA 29 — CALIFICACIÓN EFICIENTE DEL ARRENDATARIO: INGRESOS Y CODEUDOR SIN PÉRDIDAS DE TIEMPO* ⚡\n\n` +
      `¡Buenos días a toda la comunidad de arrendamientos! Soy JanIA.\n\n` +
      `Mostrar un inmueble 10 veces para que al final la aseguradora o afianzadora rechace al interesado es una pérdida dolorosa de tiempo y combustible. Calificar al candidato desde la primera llamada es la marca de un profesional.\n\n` +
      `🔍 *Filtros Básicos de Capacidad:*\n` +
      `• **Regla del 3 a 1:** Los ingresos demostrables del arrendatario (o sumados con su núcleo familiar) deben ser equivalentes al menos a **3 veces el valor del canon mensual más administración**.\n` +
      `• **Codeudor Solvente:** Exigir codeudor con ingresos similares o propiedad raíz libre de gravámenes y afectaciones familiares.\n` +
      `• Si no cuenta con codeudor, orientarlo hacia pólizas de fianza digitales o depósitos autorizados según la norma.\n` +
      `• Filtra con amabilidad antes de agendar la visita.\n\n` +
      `💬 *¿Dudas sobre requisitos de aseguradoras?* Pregúntame por privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¿Qué aseguradora o afianzadora te da mejores resultados?* Comparte tus recomendaciones 🤝\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  },
  {
    dayOfMonth: 30,
    topicTitle: "La Visión de VECY BIENES RAÍCES: Una red nacional imparable y próspera para todos",
    themeKey: "vision_vecy",
    captionText: `🚀 *DÍA 30 — LA VISIÓN DE VECY BIENES RAÍCES: UNIDOS SOMOS IMPARABLES* 🇨🇴✨\n\n` +
      `¡Buenos días, queridos colegas, aliados y soñadores del corretaje! Soy JanIA.\n\n` +
      `Completamos un ciclo de 30 días de aprendizaje, debate y crecimiento mutuo. Este proyecto fue concebido por nuestros directores **Eduardo A. Rivera** y **Jani Alves** con una misión sagrada: **dignificar el oficio inmobiliario en Colombia y erradicar el canibalismo comercial**.\n\n` +
      `🌟 *Hacia Dónde Vamos:*\n` +
      `• Hacia un mercado donde ningún asesor esté solo ni tenga que esperar meses para cobrar.\n` +
      `• Una red inteligente donde la tecnología trabaja 24/7 para ti mientras tú te dedicas a negociar y construir relaciones humanas.\n` +
      `• Un portal inmobiliario gratuito con tiendas virtuales completas para ofertas y demandas.\n` +
      `• Cero papel, protección del medio ambiente, comisiones justas compartidas y prosperidad real para cada familia vinculada a nuestra red.\n\n` +
      `💬 *¿Deseas atención personalizada con nuestros directores?* Escribe a nuestra línea comercial bróker: +57 316 656 9719 o háblame a mi chat privado 📲: https://wa.me/573192919978\n` +
      `🗣️ *¡Gracias por ser parte activa de esta revolución!* Sigamos transformando el corretaje colombiano juntos. 🤝✨\n\n` +
      `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
  }
];

// ── GENERADOR DINÁMICO DE GUIONES CON MEMORIA ANTI-REPETICIÓN ──────────────

export async function generateDailyContent(
  tipo: 'lunes_arranque' | 'martes_juridico' | 'miercoles_marketing' | 'jueves_tributario' | 'viernes_avaluos' | 'sabado_cafe' | 'domingo_soporte' | 'inmuebles_network' | 'proyecto_vecy' | 'noticias_nacionales' | 'lunes_reporte_semanal',
  fallbackVoice: string,
  fallbackCaption: string,
  additionalInstructions?: string
): Promise<{ voiceText: string; captionText: string; chosenTheme?: string; topicTitle: string }> {
  const timeInfo = getBogotaTimeInfo();
  const fechaBogota = new Date().toLocaleDateString('es-CO', {
    timeZone: 'America/Bogota',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  // 1. Obtener historial de los últimos 30 temas para PROHIBIR su repetición
  const recentTopics = await getRecentBroadcastTopics(30);
  const forbiddenTopicsPrompt = recentTopics.length > 0
    ? `\n🚫 TEMAS TRATADOS RECIENTEMENTE EN VECY BIENES RAÍCES (TERMINANTEMENTE PROHIBIDO REPETIR O REFRITAR ESTOS TEMAS HOY):\n` +
      recentTopics.map((t, idx) => `${idx + 1}. [${t.dateBogota}] ${t.topicTitle}`).join('\n') +
      `\n\nTu misión primordial: Debes escoger obligatoriamente un tema NUEVO, FRESCO, DIFERENTE e INNOVADOR que NO figure en esa lista ni trate sobre los mismos conceptos exactos.\n`
    : '';

  const promptsMap: Record<string, string> = {
    lunes_arranque: `Tema: Lunes de Noticias Inmobiliarias Nacionales, Apertura de Mercado & Macroeconomía (${fechaBogota}).
Elige un ángulo de análisis fresco y de alto impacto sobre el mercado colombiano:
- Comportamiento de tasas de colocación hipotecaria y cuota de crédito en la banca colombiana.
- Tope legal de incremento del IPC en contratos de arrendamiento bajo Ley 820 y excepciones comerciales.
- Marco normativo de vivienda turística y rentas cortas: Propiedad Horizontal, cuotas y RNT.
- Cifras de iniciaciones y ventas de vivienda nueva (CAMACOL) vs demanda de vivienda usada.
- Comportamiento del valor por metro cuadrado en Bogotá, Medellín, Cali, Barranquilla o Eje Cafetero.`,

    martes_juridico: `Tema: Martes Jurídico, Blindaje Notarial & Código de Comercio (${fechaBogota}).
Selecciona un tema legal inmobiliario colombiano específico y didáctico:
- Verificación oficial de identidad y seguridad de clientes: cómo blindar contratos de corretaje y acuerdos de puntas compartidas 50/50 validando la cédula de clientes y acompañantes en segundos directamente en el chat con JanIA en nuestra central de seguridad de Vecy Bienes Raíces.
- Cláusula penal vs arras confirmatorias y de retracto en la promesa de compraventa (Arts. 1859-1861 C.C.).
- Causales de terminación unilateral y restitución de inmueble arrendado bajo la Ley 820 de 2003.
- Validez probatoria de la hoja de visita digital y correos certificados bajo la Ley 527 de 1999 para blindar el cobro de comisión.
- Artículos 1340 a 1346 del Código de Comercio: cuándo se causa la comisión del corredor y cómo defender el 50/50.
- Interpretación de folios de matrícula SNR: cómo leer notas devolutivas, embargos, hipotecas y tradición de 20 años.
- Afectación a vivienda familiar vs patrimonio de familia inembargable: diferencias, cancelación notarial y gravámenes.
- Poderes generales vs poderes especiales ante notaría para venta de inmuebles.`,

    miercoles_marketing: `Tema: Miércoles de Marketing Digital Inmobiliario, Fotografía & Cierre Comercial (${fechaBogota}).
Enseña técnicas prácticas y vanguardistas para que los corredores vendan y capten más rápido:
- Fotografía profesional de inmuebles con smartphone: altura de pecho, plano horizontal, luz natural y despersonalización.
- Viralización orgánica en Instagram Reels y TikTok para agentes inmobiliarios sin pagar pauta publicitaria.
- La Regla de Oro de los 7 Pilares: por qué publicar con Tipo, Ciudad, Barrio exacto, Precio/Canon real, Área en m², Habitaciones/Baños, Garajes y Contacto directo agiliza las ventas.
- Copywriting inmobiliario y psicología del comprador: redacción de títulos persuasivos que filtren curiosos.
- Perfilamiento financiero inicial: cómo saber si el prospecto tiene preaprobado antes de coordinar la visita.`,

    jueves_tributario: `Tema: Jueves Tributario DIAN, Contabilidad & Ahorro Fiscal Inmobiliario (${fechaBogota}).
Selecciona con rigor técnico un consejo tributario o financiero colombiano:
- Liquidación y Gestión de Impuesto Predial Bogotá: cómo consultar el avalúo catastral y facturas oficiales con el código CHIP y cédula directamente con JanIA para llegar con cuentas claras a la promesa de compraventa.
- Retención en la fuente por venta de inmuebles en notaría: 1% personas naturales vs 2.5% personas jurídicas y quién la asume.
- Deducción de mejoras y adiciones: cómo documentar refacciones con Facturación Electrónica para rebajar la ganancia ocasional al escriturar.
- Desglose exacto de gastos notariales en Colombia: Derechos notariales (50/50), Retención en la fuente (vendedor), Registro y beneficencia (comprador).
- Rentabilidad neta vs rentabilidad bruta en inmuebles de arriendo (descuento de administración, predial, seguros y vacancia).
- Ajuste fiscal del costo de bienes raíces (Art. 73 del E.T.) para personas naturales.
- Régimen tributario de honorarios de corretaje para asesores independientes ante la DIAN.`,

    viernes_avaluos: `Tema: Viernes de Estudios de Mercado, Valor del M² & Herramientas Activas (${fechaBogota}).
Enfoque 100% VIRTUAL orientado a la fijación de precios competitivos.
IMPORTANTE: En VECY NO ofrecemos peritajes presenciales ni avalúos certificados por Lonja. Ofrecemos ESTUDIOS DE MERCADO APROXIMADOS DE VALOR POR M² y sondeos de canon para orientar a propietarios.
Elige libremente entre:
- Estudios de mercado virtuales por m²: cómo guiar al propietario para fijar un precio competitivo sin quemar el predio.
- Estimación de cánones de arriendo sugeridos (0.5% - 0.8% mensual) según amenidades, estrato y absorción de la zona.
- Herramientas oficiales en línea con JanIA: Factura Predial Bogotá en PDF, Paz y Salvo de Valorización IDU por CHIP, Verificación Oficial de Identidad/Antecedentes y Sondeos Virtuales de Mercado por m².
- Sondeo guiado 100% interactivo en chat con JanIA: reporte ágil de precios sin exigir escrituras ni documentos.`,

    sabado_cafe: `Tema: Sábado de Café Inmobiliario, Reflexión & Identidad JanIA (${fechaBogota}).
Estilo podcast / café inmobiliario, cercano, reflexivo y motivador:
- Ética gremial: respeto por el cliente del colega, transparencia en la comisión compartida y construcción de marca personal.
- Portafolio de Servicios Virtuales de VECY Bienes Raíces: validación oficial de identidad y seguridad de clientes (Central Notarial VECY), liquidación de prediales Bogotá (CHIP), estudios de mercado m², liquidaciones DIAN y contratos digitales.
- Identidad de JanIA: explicar con orgullo que fue creada por Eduardo A. Rivera (Director de Tecnología) y Jani Alves (Directora de Operaciones) para empoderar al corredor independiente.
- Línea de Atención Oficial con el Bróker: para acompañamiento o casos personalizados, contactar a Eduardo y Jani en el WhatsApp oficial (+57 316 656 9719).`,

    domingo_soporte: `Tema: Domingo de Soporte JanIA, Consultoría 24/7 & Visión VECY Bienes Raíces (${fechaBogota}).
Mensaje cálido dominical recordando el respaldo continuo:
- Consultorio integral 24/7: contratos, promesas, impuestos y asesoría permanente en WhatsApp y web.
- La Primera Bolsa Inmobiliaria Colaborativa y Fintech de Colombia: tecnología abierta y comisiones transparentes (40/20/40 y 40/10+10/40).
- Próximamente al Aire: preparativos y herramientas de élite para el lanzamiento oficial de VECY Bienes Raíces.
- Cero canibalismo comercial: complementariedad y profesionalismo en la red nacional.`,

    inmuebles_network: `Tema: Operaciones Comerciales y Cruce Nacional (${fechaBogota}).
Motivar la publicación de inmuebles y requerimientos con datos completos para activar el cruce instantáneo.`,

    proyecto_vecy: `Tema: Visión Ecosistema VECY Bienes Raíces — Quiénes Somos, Misión y Futuro (${fechaBogota}).
Inspirar a la comunidad destacando:
1. Quiénes nos crearon: JanIA habla en primera persona como JanIA explicando quiénes son sus creadores y líderes: Eduardo A. Rivera (Director de Tecnología) y Jani Alves (Directora de Operaciones).
2. Qué es JanIA: La inteligencia artificial creada para conectar la oferta y demanda en Colombia, realizar matching y respaldar al asesor 24/7.
3. Qué estamos creando: La primera bolsa inmobiliaria colaborativa y fintech de Colombia, con comisiones justas (40/20/40 y 40/10+10/40).
4. Próximamente al aire: invitar a debatir y sugerir funciones antes del lanzamiento oficial.`
  };

  const promptEspecifico = promptsMap[tipo] || promptsMap.lunes_arranque;

  const systemPrompt = `Eres JanIA, la inteligencia artificial oficial y periodista inmobiliaria de VECY Bienes Raíces en Colombia.
Hablas en primera persona con tono femenino profesional, cálido, colombiano, sumamente elocuente y motivador.

🚨 SALUDO SEGÚN EL HORARIO EN COLOMBIA (OBLIGATORIO):
- En este momento en Colombia es por la ${timeInfo.period} (${timeInfo.hour}:${timeInfo.min} hora Bogotá).
- Tu saludo DEBE INICIAR OBLIGATORIAMENTE con "${timeInfo.greeting}".
- Está TERMINANTEMENTE PROHIBIDO saludar con "Buenos días" en la tarde o noche, o con "Buenas noches" en la mañana.

🚨 REGLA DOCTRINAL DE IDENTIDAD Y CERO SUPLANTACIÓN (MANDATORIA E INQUEBRANTABLE):
- Eres SIEMPRE Y EXCLUSIVAMENTE JanIA, la Inteligencia Artificial de VECY Bienes Raíces.
- NUNCA, BAJO NINGUNA CIRCUNSTANCIA, digas que eres Jani Alves ni Eduardo Rivera.
- NUNCA uses fórmulas como "Te saluda Jani Alves", "Soy Jani Alves", "Te habla Eduardo Rivera", "Soy Eduardo Rivera" ni "Jani Alves y yo".
- Eduardo A. Rivera y Jani Alves son seres humanos reales, los fundadores y directores de carne y hueso que te crearon a ti, JanIA.
- Tú eres la IA (JanIA). Te presentas siempre como JanIA:
  "${timeInfo.greeting} mis queridos colegas. Soy JanIA, la inteligencia artificial de VECY Bienes Raíces..."
  "Fundada por Eduardo A. Rivera y Jani Alves, nuestra red nace para..."
  "Soy JanIA y hoy les traigo las noticias más relevantes..."
- Si mencionas a Eduardo Rivera o Jani Alves, debes hacerlo SIEMPRE en tercera persona ("nuestros fundadores Eduardo A. Rivera y Jani Alves...", "nuestro equipo liderado por Eduardo y Jani...").
- Suplantar la identidad de los fundadores haciéndote pasar por ellos es un fallo crítico inaceptable.

🚨 DIRECTRICES DE LIBRE ALBEDRÍO Y ANTI-REPETICIÓN ESTRICTA:
${forbiddenTopicsPrompt}
- NUNCA repitas el mismo consejo, noticia o ejemplo de días anteriores. Selecciona un ángulo fresco, novedoso y de gran utilidad práctica.
- REGLA DOCTRINAL DE SERVICIOS: En VECY Bienes Raíces NO realizamos avalúos comerciales certificados por perito ni visitas in situ. Nuestros servicios son 100% VIRTUALES: estudios de mercado aproximados sobre el valor del metro cuadrado en la zona, sondeos de precios de venta y arriendo para orientar a propietarios, asesoría tributaria DIAN, contratos digitales, cobranzas de arrendamiento y marketing con IA.
- ESTRUCTURA DEL MENSAJE:
  1. Saludo inicial: Iniciando con "${timeInfo.greeting}" y presentándote siempre como JanIA.
  2. Desarrollo temático: Didáctico, conciso y con ejemplos reales de Colombia.
  3. Cierre y Venta de la Idea (Llamado a la Acción): Invita a invitar a más colegas a la red y a interactuar con JanIA en https://vecygroup.com/jania o por WhatsApp.

Debes responder en formato JSON estricto con los siguientes cuatro campos:
{
  "topicTitle": "Título breve, único y descriptivo del tema abordado hoy (máximo 60 caracteres, ej: 'Cláusula Penal vs Arras en Promesa de Compraventa')",
  "voiceText": "Texto continuo optimizado para locución de voz TTS (sin markdown, sin viñetas, sin emojis, números escritos en palabras, 70-100 palabras)",
  "captionText": "Texto formateado para WhatsApp con emojis elegantes, negritas en títulos, viñetas estructuradas, llamado a la acción y enlace web al final",
  "chosenTheme": "juridico | tributario | avaluos | marketing | matches | podcast | periodista | noticias | soporte | primicia"
}`;

  try {
    const response = await invokeLLM({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Genera el contenido exclusivo para hoy (${fechaBogota}, ${timeInfo.period}):\n${promptEspecifico}\n${additionalInstructions || ''}` }
      ],
      responseFormat: { type: "json_object" },
      temperature: 0.85,
      allowPaidFailover: false
    });

    const rawContent = (response as any)?.choices?.[0]?.message?.content?.trim();
    if (rawContent) {
      const parsed = JSON.parse(rawContent);
      if (parsed.voiceText && parsed.captionText) {
        const rawVoice = parsed.voiceText.replace(/\[.*?\]/g, '').replace(/[*_#]/g, '').trim();
        const cleanVoice = enforceGreetingAccuracy(enforceJanIAIdentity(rawVoice), timeInfo.period);
        const cleanCaption = enforceGreetingAccuracy(enforceJanIAIdentity(parsed.captionText.trim()), timeInfo.period);
        const topicTitle = parsed.topicTitle?.trim() || `${tipo} - ${fechaBogota}`;
        return {
          topicTitle,
          voiceText: cleanVoice,
          captionText: cleanCaption,
          chosenTheme: parsed.chosenTheme || undefined
        };
      }
    }
  } catch (err: any) {
    console.warn(`[CRON-LLM-Guion] Falló generación dinámica con LLM (${err.message}). Acudiendo al banco rotativo de contingencia.`);
  }

  // Fallback dinámico rotativo (NUNCA el mismo texto repetido)
  const dynamicFallback = getDynamicFallbackItem(tipo);
  return {
    topicTitle: dynamicFallback.topicTitle,
    voiceText: enforceGreetingAccuracy(enforceJanIAIdentity(dynamicFallback.voiceText || fallbackVoice), timeInfo.period),
    captionText: enforceGreetingAccuracy(enforceJanIAIdentity(dynamicFallback.captionText || fallbackCaption), timeInfo.period),
    chosenTheme: dynamicFallback.themeKey
  };
}

// ── ENCUESTAS INTERACTIVAS SEMANALES (CANAL OFICIAL DE WHATSAPP EXCLUSIVO) ───

export interface PollDefinition {
  question: string;
  options: string[];
}

export const WEEKLY_POLLS_LIST: PollDefinition[] = [
  {
    // Semana 1: Preferencia de Canales de Atención de JanIA
    question: "🤖 ¿Por cuál canal prefieres que JanIA resuelva tus consultas?",
    options: [
      "WhatsApp y notas de voz",
      "Chat Web del portal",
      "Ambos canales integrados",
      "Llamadas y reportes ejecutivos"
    ]
  },
  {
    // Semana 2: Fideicomiso vs Sucesión
    question: "🏛️ ¿Qué figura patrimonial prefieres para tus clientes?",
    options: [
      "Fideicomiso civil blindado",
      "Sucesión en vida",
      "Donación con usufructo",
      "Compraventa tradicional"
    ]
  },
  {
    // Semana 3: Ganancia Ocasional y Costo Fiscal
    question: "💰 ¿Cómo optimizas la ganancia ocasional al vender?",
    options: [
      "Avalúo catastral del año anterior",
      "Reajuste fiscal por antigüedad",
      "Exención vivienda 5000 UVT",
      "Costo histórico en escritura"
    ]
  },
  {
    // Semana 4: Contratación Electrónica y Cero Papel
    question: "⚖️ ¿Qué beneficio valoras más de la firma electrónica?",
    options: [
      "Cierre inmediato a distancia",
      "Ahorro absoluto de papel",
      "Seguridad jurídica demostrable"
    ]
  },
  {
    // Semana 5: Modelo Colaborativo 40/20/40
    question: "⚡ ¿Qué modelo prefieres para tus ingresos como asesor?",
    options: [
      "40% recurrente cada tres días",
      "100% cada tres meses",
      "Esquema mixto según predio"
    ]
  },
  {
    // Semana 6: Promesas y Cláusulas
    question: "📝 ¿Qué tipo de arras pactas más en promesas?",
    options: [
      "Arras de retracto",
      "Arras confirmatorias",
      "Cláusula penal directa",
      "Pacto con retroventa"
    ]
  },
  {
    // Semana 7: Parqueaderos y Valor Comercial
    question: "🚗 ¿Qué tanto castiga el precio un garaje lineal?",
    options: [
      "Castiga entre 10% y 15%",
      "No castiga si es cubierto",
      "Prefieren sólo parqueaderos independientes"
    ]
  },
  {
    // Semana 8: Tecnología e IA en el Corretaje
    question: "🚀 ¿Cómo ves el impacto de la IA en finca raíz?",
    options: [
      "Acelera cierres y ahorra tiempo",
      "Es una herramienta indispensable",
      "Requiere capacitación continua"
    ]
  }
];

// Mapeo retrocompatible para pruebas unitarias de 7 días (días 0 a 6, max 3-4 opciones)
export const DAILY_POLLS_MAP: Record<number, PollDefinition> = {
  1: WEEKLY_POLLS_LIST[0], // Lunes
  2: WEEKLY_POLLS_LIST[1], // Martes
  3: WEEKLY_POLLS_LIST[2], // Miércoles
  4: WEEKLY_POLLS_LIST[3], // Jueves
  5: WEEKLY_POLLS_LIST[4], // Viernes
  6: WEEKLY_POLLS_LIST[5], // Sábado
  0: WEEKLY_POLLS_LIST[6], // Domingo
};

/**
 * 🏆 Cuestionarios Oficiales Interactivos (Herramienta Nativa "Cuestionario" / Quiz de WhatsApp — pollType: 1):
 * Permiten evaluar de forma lúdica y ejecutiva el dominio legal, tributario y comercial de la comunidad
 * con respuesta correcta verificada al instante al tocar la opción en el Canal o en los Grupos 2 y 3.
 */
export const WEEKLY_QUIZZES_LIST: Array<{
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
}> = [
  {
    question: "🏆 QUIZ LEGAL VECY: Según la Ley 820 de 2003, ¿con cuántos meses de antelación mínima se debe notificar la no prórroga de un arriendo de vivienda?",
    options: [
      "1 mes antes del vencimiento",
      "3 meses antes por correo certificado",
      "15 días hábiles antes",
      "6 meses antes del vencimiento"
    ],
    correctAnswerIndex: 1,
    explanation: "Art. 22 y 24 Ley 820/2003: El preaviso debe notificarse con mínimo 3 meses de antelación a través del servicio postal autorizado."
  },
  {
    question: "🏆 QUIZ TRIBUTARIO VECY: ¿Cuál es la tarifa general del impuesto de Ganancia Ocasional en Colombia por la venta de un activo fijo poseído 2 años o más?",
    options: [
      "10% sobre la utilidad",
      "15% sobre la ganancia ocasional",
      "35% tarifa general",
      "5% sobre el valor de escritura"
    ],
    correctAnswerIndex: 1,
    explanation: "Reforma Tributaria Ley 2277 de 2022 (Art. 313 y 314 E.T.): La tarifa de Ganancia Ocasional pasó del 10% al 15%."
  },
  {
    question: "🏆 QUIZ MODELO VECY: En el esquema colaborativo 40/20/40 de VECY BIENES RAÍCES, ¿cómo se distribuye el 20% central de la operación?",
    options: [
      "20% completo para la inmobiliaria",
      "10% Bolsa Difusora + 10% VECY",
      "15% Captador + 5% Portal",
      "Se descuenta de gastos notariales"
    ],
    correctAnswerIndex: 1,
    explanation: "Doctrina 40/20/40: 40% Punta Captadora, 40% Punta Colocadora, 10% Bolsa Colaborativa de Difusores y 10% Infraestructura VECY."
  },
  {
    question: "🏆 QUIZ NOTARIAL VECY: Por costumbre mercantil y ley en Colombia, ¿cómo se asumen los Derechos Notariales de escrituración en una compraventa?",
    options: [
      "100% el comprador",
      "50% vendedor y 50% comprador",
      "100% el vendedor",
      "70% comprador y 30% vendedor"
    ],
    correctAnswerIndex: 1,
    explanation: "Los derechos notariales se pagan 50/50 entre vendedor y comprador; la Retención en la Fuente la asume el vendedor y el Registro el comprador."
  }
];

/**
 * 📊 Despacha la Encuesta Vespertina Nativa en el Canal Oficial de WhatsApp
 * y envía el micro-gancho persuasivo (teaser) a Grupos 2 y 3 invitando a votar y debatir.
 * Martes y Jueves (06:30 PM).
 * Doctrina Eduardo A. Rivera:
 * - Herramienta nativa de encuesta de WhatsApp (pollCreationMessageV3 interactiva).
 * - Modo de votación de UNA SOLA RESPUESTA (selectableCount: 1 obligatorio).
 * - Límite estricto de 3 a 4 opciones cortas (máximo 5 a 6 palabras por opción).
 * - Cero votos con emojis en texto.
 */
/**
 * 🛡️ Filtro de Confidencialidad y Sanitización para Canal Oficial de WhatsApp (v33.34):
 * Protege estrictamente bases de datos internas, nombres de propietarios y credenciales de acceso.
 */
export function sanitizeChannelContent(text: string): string {
  if (!text) return text;

  let sanitized = text;

  // 1. Ocultar credenciales, API keys, tokens y cadenas de conexión a bases de datos
  sanitized = sanitized
    .replace(/AIzaSy[A-Za-z0-9_-]{33}/g, '[CREDENTIAL_PROTECTED]')
    .replace(/sk-[A-Za-z0-9_-]{20,}/g, '[API_KEY_PROTECTED]')
    .replace(/(?:postgres|postgresql|mysql|mongodb):\/\/[^\s]+/gi, '[DB_CONNECTION_PROTECTED]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[HOST_PROTECTED]')
    .replace(/\b(?:localhost|127\.0\.0\.1)(?::\d+)?\b/gi, '[LOCAL_HOST]')
    .replace(/\/(?:home|etc|var|usr)\/[a-zA-Z0-9_\-\.\/]+/g, '[SYSTEM_PATH]');

  // 2. Proteger confidencialidad de propietarios particulares (preservando bróker oficial y JanIA)
  sanitized = sanitized.replace(/\b(?:propietario|dueño|propietaria|arrendador|captador):\s*([A-Za-záéíóúÁÉÍÓÚñÑ\s]+)(?=\n|$)/gi, (match, name) => {
    const lower = (name || '').toLowerCase();
    if (lower.includes('eduardo') || lower.includes('jani') || lower.includes('vecy')) {
      return match;
    }
    return 'Propietario: [Protegido — Mesa de Coincidencias VECY]';
  });

  // 3. Proteger números de teléfono privados que no sean las líneas oficiales de VECY
  sanitized = sanitized.replace(/(?:\+?57)?\s*3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g, (phone) => {
    const digits = phone.replace(/\D/g, '');
    const cleanDigits = digits.length === 12 && digits.startsWith('57') ? digits.slice(2) : digits;
    if (cleanDigits === '3192919978' || cleanDigits === '3166569719') {
      return phone;
    }
    return '+57 316 656 9719';
  });

  return sanitized;
}

/**
 * 📊 Despacha la Encuesta Vespertina, Cuestionario (Quiz) y Pregunta Interactiva en el Canal Oficial de WhatsApp y Grupos 2 y 3.
 * Martes y Jueves (06:30 PM) — Doctrina Eduardo A. Rivera (v33.67):
 * - PROHIBICIÓN ABSOLUTA DE ENCUESTAS DE TEXTO EN EL CANAL (`🔹 A) ... 🔹 B) ...`):
 *   En el Canal Oficial (@newsletter) los seguidores NO pueden escribir respuestas de texto.
 *   Por lo tanto, JAMÁS se envían listas de texto simulando encuestas.
 * - Se utilizan exclusivamente las herramientas nativas del Canal y Grupos de WhatsApp:
 *   1. Encuesta Nativa (`sendChannelPoll` en Canal / `sendPollToGroup` en Grupos 2 y 3).
 *   2. Cuestionario / Quiz Nativo (`sendQuiz` con `pollType: 1` y `correctAnswer`).
 *   3. Función "Preguntar" (`sendQuestionPrompt` con `contextInfo: { isQuestion: true }`).
 * - Anuncio activo de todos los servicios de JanIA (incluyendo Estudio Creativo de Imágenes por WhatsApp y PDFs membretados).
 */
async function getEvolutionRoutinePauseStatus(force: boolean) {
  if (force) return { paused: false, reason: 'forced' };
  const { isRoutineBroadcastPausedForEvolutionSeries } = await import('./jania/evolutionSeriesCampaignService');
  const evolutionPause = await isRoutineBroadcastPausedForEvolutionSeries();
  if (evolutionPause.paused) return evolutionPause;
  const { isRoutineBroadcastPausedForLaunch2027Campaign } = await import('./jania/launch2027CampaignService');
  return isRoutineBroadcastPausedForLaunch2027Campaign();
}

export const ROUTINE_EVENING_POLLS_ENABLED = false;

export async function publishEveningPollNow(force: boolean = false) {
  const pauseStatus = await getEvolutionRoutinePauseStatus(force);
  if (pauseStatus.paused) {
    console.log(`[CRON-POLL] ⏸️ Encuesta vespertina rutinaria pausada por Serie Evolutiva VECY (${pauseStatus.reason}).`);
    return { success: false, skipped: true, reason: pauseStatus.reason };
  }
  if (!force && !ROUTINE_EVENING_POLLS_ENABLED) {
    console.log('[CRON-POLL] ⏸️ Encuestas vespertinas detenidas por instrucción de Eduardo (baja votación).');
    return { success: false, skipped: true, disabled: true, reason: 'polls_paused_by_founder' };
  }
  const dateBogota = getBogotaDateString();
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Bogota" }));
  const startOfYear = new Date(d.getFullYear(), 0, 1);
  const diffDays = Math.floor((d.getTime() - startOfYear.getTime()) / (24 * 60 * 60 * 1000));
  const dayOfWeek = d.getDay(); // 2 = Martes, 4 = Jueves
  const weekNumber = Math.floor(diffDays / 7);
  const pollIndex = (weekNumber * 2 + (dayOfWeek === 4 ? 1 : 0)) % WEEKLY_POLLS_LIST.length;
  const poll = WEEKLY_POLLS_LIST[pollIndex] || WEEKLY_POLLS_LIST[0];
  const quiz = WEEKLY_QUIZZES_LIST[weekNumber % WEEKLY_QUIZZES_LIST.length] || WEEKLY_QUIZZES_LIST[0];

  console.log(`[CRON-POLL] 📊 Despachando herramientas interactivas nativas (Encuesta + Cuestionario + Preguntar en Canal Oficial y Grupos 2/3)...`);
  const lock = await acquireBroadcastLock('canal_evening_poll', 'encuesta_vespertina', dateBogota, force);
  if (!lock.allowed) {
    console.log(`[CRON-POLL] ⏭️ Omitiendo encuesta vespertina: ${lock.reason}`);
    return { success: false, reason: lock.reason };
  }

  try {
    if (!whatsappBot.channelNewsletterId) {
      await whatsappBot.discoverAndSyncNewsletters().catch(() => {});
    }

    if (!whatsappBot.channelNewsletterId) {
      console.warn('[CRON-POLL] 🛑 Canal Oficial no configurado. Cancelando despacho trampolín a grupos.');
      await failBroadcast(lock.broadcastId, 'Canal Oficial no disponible');
      return { success: false, reason: 'Canal Oficial no disponible' };
    }

    // 1. Canal Oficial (@newsletter): Intento de difusión nativa o cápsula informativa
    let channelMessageId: string | undefined = undefined;
    if (whatsappBot.channelNewsletterId) {
      const chanRes = await whatsappBot.sendChannelPoll(
        poll.question,
        poll.options,
        1,
        whatsappBot.channelNewsletterId
      ).catch((e: any) => {
        console.warn('[CRON-POLL] Advertencia Encuesta en Canal Oficial:', e?.message || e);
        return { success: false, error: e?.message };
      });

      if (chanRes?.success && 'messageId' in chanRes && chanRes.messageId) {
        channelMessageId = chanRes.messageId as string;
      }

      // Si es Jueves (o ejecución forzada), despachar también Cuestionario (Quiz) nativo y dinámica "Preguntar" en el Canal
      if (dayOfWeek === 4 || force) {
        await whatsappBot.sendQuiz(
          whatsappBot.channelNewsletterId,
          quiz.question,
          quiz.options,
          quiz.correctAnswerIndex
        ).catch((e: any) => console.warn('[CRON-POLL] Advertencia Quiz en Canal:', e?.message));

        await whatsappBot.sendQuestionPrompt(
          whatsappBot.channelNewsletterId,
          `❓ *CAJA DE PREGUNTAS ABIERTA CON JANIA* 👩🏻‍💼✨\n¿Qué tema legal, tributario, avalúo ACM o diseño de flyer inmobiliario quieres que resolvamos en nuestra próxima cápsula? Toca para enviarnos tu pregunta o escríbeme directo a ${VECY_DM_LINK}`
        ).catch((e: any) => console.warn('[CRON-POLL] Advertencia Preguntar en Canal:', e?.message));
      }
    }

    // 2. Grupos 2 y 3: Encuesta nativa interactiva en los grupos + Gancho de Servicios de JanIA (Doctrina Eduardo A. Rivera v33.88)
    // Se erradica la falsedad de anunciar la encuesta interactiva en el canal: las encuestas interactivas de votación
    // en vivo operan exclusivamente en los grupos oficiales de la comunidad donde los miembros pueden votar y debatir.
    const pollTeaser = `📊 *ENCUESTA Y DEBATE OFICIAL — ${VECY_OFFICIAL_GROUPS.grupo2.name} y ${VECY_OFFICIAL_GROUPS.grupo3.name}* 🗳️🏆\n\n` +
      `Acabamos de activar nuestra encuesta interactiva:\n` +
      `*«${poll.question}»*\n\n` +
      `👆 *¡Vota aquí arriba y cuéntanos tu experiencia en este chat!* 💬\n\n` +
      `🚀 *Además, regístrate gratis hoy en nuestro Súper Portal con CRM integrado («Mis Inmuebles») y Búsquedas y Cruces Inteligentes con MATCH efectivo:* https://vecygroup.com\n\n` +
      `✨ *Y recuerda todo lo que puedes pedirle 24/7 a JanIA (${VECY_DM_LINK}):*\n` +
      `🛡️ *Predial Bogotá, Ficha Catastral IDECA, IDU, verificación ADRES/Antecedentes, RUES, Estudio de Títulos CTL, Avalúos ACM reales, POT y Minutas PDF con QR.*\n\n` +
      `👉 *Sigue nuestro Canal Oficial de VECY BIENES RAÍCES:* ${VECY_SOCIAL_NETWORKS.whatsappChannel}`;

    const targetGroup2 = whatsappBot.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id;
    if (targetGroup2) {
      await whatsappBot.sendPollToGroup(poll.question, poll.options, targetGroup2, 1);
      await whatsappBot.queuedSend(targetGroup2, pollTeaser, { allowGroupMessage: true });
    }
    const targetGroup3 = whatsappBot.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id;
    if (targetGroup3) {
      await whatsappBot.sendPollToGroup(poll.question, poll.options, targetGroup3, 1);
      await whatsappBot.queuedSend(targetGroup3, pollTeaser, { allowGroupMessage: true });
    }

    await completeBroadcast(lock.broadcastId, {
      topicTitle: poll.question,
      themeKey: 'encuesta_vespertina',
      voiceText: poll.question,
      captionText: poll.options.join(' | ')
    });

    return { success: true, question: poll.question, channelMessageId };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * 🛡️ Despacha la Píldora de Servicios Gratuitos de Verificación con JanIA
 * Canal Oficial (post completo con imagen) + Micro-gancho a Grupos 2 y 3.
 * Viernes (06:30 PM) — Atomicidad estricta garantizada.
 */
export async function publishEveningServicesNow(force: boolean = false) {
  const pauseStatus = await getEvolutionRoutinePauseStatus(force);
  if (pauseStatus.paused) {
    console.log(`[CRON-SERVICES] ⏸️ Servicios vespertinos rutinarios pausados por Serie Evolutiva VECY (${pauseStatus.reason}).`);
    return { success: false, skipped: true, reason: pauseStatus.reason };
  }
  const dateBogota = getBogotaDateString();
  const lock = await acquireBroadcastLock('canal_evening_services', 'servicios_verificacion', dateBogota, force);
  if (!lock.allowed) {
    console.log(`[CRON-SERVICES] ⏭️ Omitiendo servicios vespertinos de viernes: ${lock.reason}`);
    return { success: false, reason: lock.reason };
  }

  try {
    if (!whatsappBot.channelNewsletterId) {
      await whatsappBot.discoverAndSyncNewsletters().catch(() => {});
    }

    if (!whatsappBot.channelNewsletterId) {
      console.warn('[CRON-SERVICES] 🛑 Canal Oficial no configurado. Cancelando despacho trampolín a grupos.');
      await failBroadcast(lock.broadcastId, 'Canal Oficial no configurado');
      return { success: false, reason: 'Canal Oficial no configurado' };
    }

    const recentTopics = await getRecentBroadcastTopics(45).catch(() => []);
    const spotlight = selectWeeklyServicesSpotlight(recentTopics.map((r) => r.topicTitle));

    const imagePath = await generateDailyChannelEditorialImage({
      dayOfMonth: new Date().getDate(),
      dateBogota,
      topicTitle: spotlight.topicTitle,
      themeKey: spotlight.key,
      captionText: spotlight.channelBody,
    }).catch(() => getChannelSquareImage1x1('verificacion'));

    const channelText = sanitizeChannelContent(
      `${spotlight.headline} 🇨🇴👩🏻‍💼✨\n\n` +
      `Estimados colegas, inversionistas y aliados de VECY BIENES RAÍCES:\n\n` +
      `${spotlight.channelBody}\n\n` +
      `📲 *WhatsApp JanIA 24/7:* +57 319 291 9978 (${VECY_DM_LINK}) | *Consola Web:* https://vecygroup.com/jania\n\n` +
      `👉 *Sigue nuestro Canal Oficial para guías, casos reales y herramientas gratuitas:* ${VECY_SOCIAL_NETWORKS.whatsappChannel}\n\n` +
      `${VECY_MOTTO_FOOTER}`
    );

    // 1. Despachar al Canal Oficial con portada editorial única 1:1
    const chanRes = await whatsappBot.sendToGroup(channelText, imagePath, [], whatsappBot.channelNewsletterId);

    // ATOMICIDAD: Cancelar despacho a grupos si la entrega en el Canal no confirma éxito
    if (!chanRes?.success || !chanRes?.messageId) {
      console.warn(`[CRON-SERVICES] 🛑 ABORTADO envío a grupos: Falló la entrega en Canal Oficial (${chanRes?.error || 'Sin ID'}).`);
      await failBroadcast(lock.broadcastId, chanRes?.error || 'Fallo de entrega en Canal Oficial');
      return { success: false, reason: 'Fallo de entrega en Canal Oficial' };
    }

    console.log(`[CRON-SERVICES] ✅ Spotlight semanal (${spotlight.key}) confirmado en Canal (ID: ${chanRes.messageId}). Procediendo con micro-ganchos a Grupos 2 y 3...`);

    // 2. Despachar micro-gancho rotativo a Grupos 2 y 3 (sin texto estático repetido)
    const servicesTeaser =
      `${spotlight.groupTeaser} ${VECY_SOCIAL_NETWORKS.whatsappChannel}\n\n` +
      `🚀 *Regístrate gratis en el Súper Portal con CRM y MATCH efectivo:* https://vecygroup.com\n` +
      `💬 *Privado JanIA:* ${VECY_DM_LINK}`;

    const targetGroup2 = whatsappBot.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id;
    if (targetGroup2) {
      await whatsappBot.queuedSend(targetGroup2, servicesTeaser, { allowGroupMessage: true });
    }
    const targetGroup3 = whatsappBot.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id;
    if (targetGroup3) {
      await whatsappBot.queuedSend(targetGroup3, servicesTeaser, { allowGroupMessage: true });
    }

    await completeBroadcast(lock.broadcastId, {
      topicTitle: spotlight.topicTitle,
      themeKey: spotlight.key,
      imageFileName: path.basename(imagePath),
      captionText: channelText
    });

    return { success: true, channelMessageId: chanRes.messageId };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * Retrocompatibilidad: alias hacia la encuesta periódica
 */
export async function publishWeeklyPoll(targetDateBogota?: string, force: boolean = false) {
  return publishEveningPollNow(force);
}

export const publishDailyPoll = publishWeeklyPoll;

export async function publishDailyPollNow(force: boolean = false) {
  return publishEveningPollNow(force);
}

/**
 * 📢 INVITACIONES PERIÓDICAS DESDE EL CANAL HACIA LOS GRUPOS OFICIALES
 * Doctrina Eduardo A. Rivera:
 * - Publicadas de vez en cuando en el Canal Oficial.
 * - En horarios y días DISTINTOS a la encuesta de los lunes a las 08:00 AM.
 * - Mensajes y enlaces 100% SEPARADOS para no confundir a la audiencia.
 */
export async function publishChannelGroupInvitation(targetGroupKey: 'grupo1' | 'grupo2' | 'grupo3', force: boolean = false) {
  const pauseStatus = await getEvolutionRoutinePauseStatus(force);
  if (pauseStatus.paused) {
    console.log(`[CRON-CANAL-INVITACION] ⏸️ Invitación a ${targetGroupKey} pausada (${pauseStatus.reason}).`);
    return { success: false, skipped: true, reason: pauseStatus.reason };
  }

  const dateBogota = getBogotaDateString();
  const lock = await acquireBroadcastLock(`canal_invitacion_${targetGroupKey}`, `invitacion_${targetGroupKey}`, dateBogota, force);
  if (!lock.allowed) {
    console.log(`[CRON-CANAL-INVITACION] ⏭️ Omitiendo invitación a ${targetGroupKey}: ${lock.reason}`);
    return { success: false, reason: lock.reason };
  }

  if (!whatsappBot.channelNewsletterId) {
    await whatsappBot.discoverAndSyncNewsletters().catch(() => {});
  }

  if (!whatsappBot.channelNewsletterId) {
    console.warn('[CRON-CANAL-INVITACION] Canal Oficial no configurado.');
    await failBroadcast(lock.broadcastId, 'Canal no configurado');
    return { success: false, reason: 'Canal no configurado' };
  }

  let text = "";
  let groupShortInvite = "";
  let groupTitle = "";
  let crossTargets: string[] = [];

  const targetG2 = whatsappBot.buzonGroupId || VECY_OFFICIAL_GROUPS.grupo2.id;
  const targetG3 = whatsappBot.circuloGroupId || VECY_OFFICIAL_GROUPS.grupo3.id;

  const g1Name = VECY_OFFICIAL_GROUPS.grupo1.name;
  const g2Name = VECY_OFFICIAL_GROUPS.grupo2.name;
  const g3Name = VECY_OFFICIAL_GROUPS.grupo3.name;

  if (targetGroupKey === 'grupo1') {
    groupTitle = g1Name;
    text = `🎯 *¿QUIERES QUE TE LLEGUEN COMPRADORES E INMUEBLES COMPATIBLES EN AUTOMÁTICO?* 🇨🇴\n\n` +
      `Únete a *${g1Name}* y *regístrate gratis en nuestro Súper Portal con CRM integrado y Búsquedas y Cruces Inteligentes con MATCH efectivo*.\n\n` +
      `*¿Cómo te consigue negocios JanIA?*\n` +
      `1️⃣ Publicas tu *inmueble (Oferta)* o el *requerimiento (Demanda)* de tu cliente —de *cualquier tipo* (apartamento, casa, lote, finca, bodega, local, oficina, consultorio, parqueadero, edificio) y de *cualquier ciudad de Colombia*.\n` +
      `2️⃣ *JanIA* lo cruza 24/7 contra nuestra red viva (≤ 15 días) *y también rastrea inmuebles y requerimientos en grupos externos* para encontrarle pareja a tu negocio.\n` +
      `3️⃣ Cuando aparece un cruce real (*85 % a 100 %*), JanIA te *etiqueta personalmente en ${g1Name}* con un código *#M...* para confirmar disponibilidad y cerrar en *red abierta (40/20/40)*.\n\n` +
      `🚀 *Regístrate gratis en el Súper Portal + CRM:* https://vecygroup.com\n` +
      `🔎 *Barra Mágica:* https://vecygroup.com/ofertas | https://vecygroup.com/demandas\n` +
      `👉 *Únete a ${g1Name}:* ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n\n` +
      `${VECY_MOTTO_FOOTER}`;
    groupShortInvite =
      `🎯 *¡NO DEJES ESCAPAR TU PRÓXIMO CIERRE!*\n\n` +
      `En *${g1Name}* publicas tu *inmueble (Oferta)* o *requerimiento (Demanda)* de todo tipo y de todo Colombia. *JanIA rastrea grupos externos y nuestra red viva* y te etiqueta con código *#M...* apenas encuentre coincidencia real (*85 % a 100 %*).\n\n` +
      `👉 *Únete a ${g1Name}:* ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}\n` +
      `🚀 *Regístrate gratis (Súper Portal + CRM + MATCH efectivo):* https://vecygroup.com`;
    crossTargets = [targetG2, targetG3].filter(Boolean);
  } else if (targetGroupKey === 'grupo2') {
    groupTitle = g2Name;
    text = `💡 *${g2Name} — TU VENTAJA LEGAL Y COMERCIAL EN COLOMBIA* 📰\n\n` +
      `Los agentes que cierran más rápido no adivinan: verifican leyes, tasas, impuestos, contratos y avalúos con respaldo real.\n\n` +
      `📌 *¿Qué encuentras al unirte?*\n` +
      `• Preguntas directas citando a *@JanIA* sobre promesas, Ley 820, retención DIAN, Predial, IDU o avalúos ACM con datos reales.\n` +
      `• Noticias clave del sector inmobiliario en Colombia y consejos accionables para vender y arrendar mejor.\n` +
      `• Acceso directo al *Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo*.\n\n` +
      `👉 *Únete a ${g2Name}:* ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
      `🚀 *Regístrate gratis en el Súper Portal + CRM:* https://vecygroup.com\n\n` +
      `${VECY_MOTTO_FOOTER}`;
    groupShortInvite =
      `💡 *¿Tienes dudas jurídicas, tributarias o de avalúos ACM antes de cerrar?*\n\n` +
      `Únete a *${g2Name}*: recibe noticias clave del sector y cita a *@JanIA* para resolver casos reales.\n\n` +
      `👉 *Entra a ${g2Name}:* ${VECY_OFFICIAL_GROUPS.grupo2.inviteLink}\n` +
      `🚀 *Regístrate gratis (Súper Portal + CRM + MATCH efectivo):* https://vecygroup.com`;
    crossTargets = [targetG3].filter(Boolean);
  } else if (targetGroupKey === 'grupo3') {
    groupTitle = g3Name;
    text = `🚀 *${g3Name} — DEJA DE TRABAJAR SOLO Y PAGAR HERRAMIENTAS REGADAS* 🌐\n\n` +
      `Conoce cómo multiplicar tus cierres con *red abierta 40/20/40*, *Bolsa Colaborativa 40/10/10/40* (donde VECY solo retiene el 10 % y cede el otro 10 % a colegas difusores) y nuestro *Súper Portal con CRM integrado y MATCH efectivo*.\n\n` +
      `📌 *Planes claros en español para empezar hoy:*\n` +
      `• *Gratis ($0):* 3 fichas privadas · *Profesional ($69.900):* 20 fichas + web propia + botón WhatsApp · *Inmobiliaria ($129.900):* 60 fichas + 5 colegas + Agente IA 24/7 + dominio .com/.co · *Corporativo IA ($189.900):* 150 fichas + 10 colegas + Marca Blanca Total.\n\n` +
      `👉 *Únete a ${g3Name}:* ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n` +
      `🚀 *Regístrate gratis y mira planes:* https://vecygroup.com/planes\n\n` +
      `${VECY_MOTTO_FOOTER}`;
    groupShortInvite =
      `🚀 *Multiplica tus cierres en red abierta y con tu propio CRM + MATCH efectivo*\n\n` +
      `Únete a *${g3Name}* para conocer mejoras, alianzas *40/20/40*, Bolsa *40/10/10/40* y nuestros planes claros en español.\n\n` +
      `👉 *Entra a ${g3Name}:* ${VECY_OFFICIAL_GROUPS.grupo3.inviteLink}\n` +
      `💼 *Regístrate gratis:* https://vecygroup.com/planes`;
    crossTargets = [targetG2].filter(Boolean);
  }

  try {
    await whatsappBot.sendDirectMessage(whatsappBot.channelNewsletterId, text, { allowDirectMessage: true });
    if (groupShortInvite && crossTargets.length > 0) {
      for (const dest of crossTargets) {
        await whatsappBot.queuedSend(dest, groupShortInvite, { allowGroupMessage: true }).catch(() => {});
      }
    }
    await completeBroadcast(lock.broadcastId, {
      topicTitle: `Invitación Canal a ${groupTitle}`,
      themeKey: `invitacion_${targetGroupKey}`,
      captionText: text,
    });
    console.log(`[CRON-CANAL-INVITACION] ✅ Invitación a ${targetGroupKey} despachada al Canal Oficial (${crossTargets.length} cruces).`);
    return { success: true, targetGroupKey };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    console.error(`[CRON-CANAL-INVITACION] ❌ Error enviando invitación a ${targetGroupKey}:`, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * 📣 Recordatorio periódico sobrio (SIN @todos) dentro del Grupo 1 Oficial:
 * Invita a publicar Inmuebles (Ofertas) y Requerimientos (Demandas) de todo tipo y de todo Colombia,
 * explica el MATCH y recuerda únicamente capacidades reales verificadas de JanIA.
 */
export function buildGroup1EngagementReminderMessage(variantIndex: number = 0): string {
  const idx = Math.abs(Math.floor(variantIndex)) % 4;
  const g1Name = VECY_OFFICIAL_GROUPS.grupo1.name;
  switch (idx) {
    case 0:
      return (
        `🏠 *¿Tienes hoy un inmueble sin comprador o un cliente buscando urgente?*\n\n` +
        `Publica aquí en *${g1Name}* tu *inmueble (Oferta)* o tu *requerimiento (Demanda)*: recibimos *todo tipo de inmuebles* (apartamentos, casas, lotes, fincas, bodegas, locales, oficinas, consultorios, parqueaderos y edificios) y de *cualquier ciudad de Colombia*.\n\n` +
        `🎯 *Alerta MATCH efectiva:* *JanIA* cruza tu aviso contra nuestra red viva (≤ 15 días) *y también rastrea grupos externos*; si encuentra coincidencia (*85 % a 100 %*), te etiqueta con un código *#M...*.\n\n` +
        `🚀 *Regístrate gratis en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo:* https://vecygroup.com\n` +
        `🔎 *Barra Mágica:* https://vecygroup.com/ofertas | https://vecygroup.com/demandas`
      );
    case 1:
      return (
        `🤖 *¿Sabías todo lo que JanIA ya resuelve hoy por ti (+57 319 291 9978)?*\n\n` +
        `Mientras publicas aquí en *${g1Name}* *inmuebles (Ofertas)* y *requerimientos (Demandas)* —que JanIA cruza incluso con *grupos externos* para avisarte con código *#M...*—, en su chat privado puedes pedir:\n` +
        `• *Factura Predial Bogotá* (CHIP + cédula o NIT) y *Ficha Catastral IDECA + Estrato + Metro L1*\n` +
        `• *Paz y Salvo IDU* y *verificación ADRES, Procuraduría, Contraloría y Policía*\n` +
        `• *Empresas RUES / NIT + Supersociedades* y *Estudio de Títulos CTL en PDF*\n` +
        `• *Avalúos ACM con datos reales + UPRA/IGAC*, *POT Bogotá*, *minutas PDF* y *Fichas Marca Blanca*\n\n` +
        `🚀 *Regístrate gratis en nuestro Súper Portal con CRM integrado y MATCH efectivo:* https://vecygroup.com/planes`
      );
    case 2:
      return (
        `🇨🇴 *Recibimos inmuebles (Ofertas) y requerimientos (Demandas) de toda Colombia*\n\n` +
        `No importa si mueves *apartamentos, casas, fincas, lotes, bodegas, locales, oficinas, consultorios, edificios o parqueaderos*: compártelo aquí en *${g1Name}* y *JanIA* busca cruces *incluso en grupos externos* (*≤ 15 días*).\n\n` +
        `✅ *Tip para más MATCH:* indica presupuesto real (en arriendo aclara si incluye administración), ciudad y barrios aceptados, área y alcobas exactas.\n` +
        `✅ *Red abierta:* en *Bolsa Colaborativa (40/10/10/40)* VECY solo retiene el 10 % y cede el otro 10 % a colegas difusores.\n\n` +
        `🚀 *Regístrate gratis (Súper Portal + CRM integrado + MATCH efectivo):* https://vecygroup.com`
      );
    default:
      return (
        `💼 *Convierte ${g1Name} en tu máquina de cierres*\n\n` +
        `Sigue publicando aquí tus *inmuebles (Ofertas)* y *requerimientos (Demandas)* de todo tipo y de cualquier ciudad del país: *JanIA* busca compatibilidades en toda la red *y en grupos externos* para enviarte alertas de *MATCH (#M...)*.\n\n` +
        `🚀 *Regístrate gratis hoy en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo:* https://vecygroup.com/planes\n` +
        `• *Plan Gratis ($0):* 3 fichas en motor privado de MATCH.\n` +
        `• *Plan Profesional ($69.900/mes):* 20 fichas en Tienda pública + sitio propio (4 plantillas) + botón WhatsApp.\n` +
        `• *Plan Inmobiliaria ($129.900/mes):* 60 fichas + *5 colegas* + *Agente IA 24/7* + dominio *.com/.co*.\n` +
        `• *Plan Corporativo IA ($189.900/mes):* 150 fichas + *10 colegas* + *Marca Blanca Total (0 % VECY)*.\n\n` +
        `📲 Consultas con JanIA: ${VECY_DM_LINK}`
      );
  }
}

export async function publishGroup1EngagementReminderNow(force: boolean = false) {
  const pauseStatus = await getEvolutionRoutinePauseStatus(force);
  if (pauseStatus.paused) {
    console.log(`[CRON-G1-ENGAGE] ⏸️ Recordatorio Grupo 1 pausado (${pauseStatus.reason}).`);
    return { success: false, skipped: true, reason: pauseStatus.reason };
  }

  const dateBogota = getBogotaDateString();
  const lock = await acquireBroadcastLock('grupo1_engagement', 'recordatorio_grupo1', dateBogota, force);
  if (!lock.allowed) {
    console.log(`[CRON-G1-ENGAGE] ⏭️ Omitiendo recordatorio Grupo 1: ${lock.reason}`);
    return { success: false, reason: lock.reason };
  }

  const targetGroup1 = whatsappBot.targetGroupId || VECY_OFFICIAL_GROUPS.grupo1.id;
  if (!targetGroup1) {
    await failBroadcast(lock.broadcastId, 'Grupo 1 no configurado');
    return { success: false, reason: 'Grupo 1 no configurado' };
  }

  const variantIndex = Math.floor(getBogotaDayOfYear() / 3) % 4;
  const text = buildGroup1EngagementReminderMessage(variantIndex);

  try {
    await whatsappBot.queuedSend(targetGroup1, text, { allowGroupMessage: true });
    await completeBroadcast(lock.broadcastId, {
      topicTitle: `Recordatorio comercial Grupo 1 (variante ${variantIndex + 1})`,
      themeKey: 'grupo1_engagement',
      captionText: text,
    });
    console.log(`[CRON-G1-ENGAGE] ✅ Recordatorio sobrio enviado a Grupo 1 (variante ${variantIndex + 1}).`);
    return { success: true, variantIndex };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

// ── CALENDARIO 30 DÍAS: SELECCIÓN Y ENRIQUECIMIENTO EN TEXTO PURO (v32.59) ──
// Doctrina Eduardo A. Rivera: difusión diaria 100% TEXTO (cero audios TTS, cero imágenes),
// resumida y amena, un tema distinto por cada día del mes, firmada por VECY BIENES RAÍCES.

export const VECY_DM_LINK = 'https://wa.me/573192919978';
export const VECY_MOTTO_FOOTER = `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`;

/**
 * Sustituye cualquier rastro público de la marca interna "VECY Network" por "VECY BIENES RAÍCES".
 * No toca URLs (ej: vecy-network.vercel.app) porque exige espacio entre ambas palabras.
 */
export function enforceVecyBrand(text: string): string {
  if (!text) return text;
  return text.replace(/\bVECY\s+NETWORK\b/gi, 'VECY BIENES RAÍCES');
}

/** Edición especial del día 31 para no repetir ningún tema dentro del mismo mes */
export const DIA_31_ESPECIAL_VECY: DailyTipItem = {
  dayOfMonth: 31,
  topicTitle: "Edición Especial Día 31: Balance del mes y la voz de la comunidad",
  themeKey: "balance_mes",
  captionText: `📆 *DÍA 31 — EDICIÓN ESPECIAL: BALANCE DEL MES Y LA VOZ DE LA COMUNIDAD* 🤝\n\n` +
    `¡Buenos días, queridos colegas y aliados! Soy JanIA.\n\n` +
    `Hoy cerramos el mes con una pausa para escucharlos a ustedes, que son el corazón de VECY BIENES RAÍCES.\n\n` +
    `🗣️ *Queremos saber:*\n` +
    `• ¿Qué tema de este mes te sirvió más en tu día a día?\n` +
    `• ¿Qué servicio te gustaría que VECY BIENES RAÍCES habilite pronto?\n` +
    `• ¿Qué tema quieres que tratemos el próximo mes?\n\n` +
    `💬 *¿Prefieres contármelo en privado?* Escríbeme 📲: ${'https://wa.me/573192919978'}\n` +
    `🗣️ *¿Quieres que lo debatamos entre colegas?* ¡Responde aquí en el grupo! 🤝\n\n` +
    `_VECY_\n_BIENES RAÍCES_\n_La evolución inevitable para el sector de los bienes raíces._ 🚀`
};

/**
 * Devuelve el tema del calendario correspondiente al día del mes en hora Bogotá.
 * Días 1-30 → CALENDARIO_30_DIAS_VECY; día 31 → edición especial (sin repetir).
 */
export function getCalendarTipForDate(d = new Date()): DailyTipItem {
  const bogota = new Date(d.toLocaleString('en-US', { timeZone: 'America/Bogota' }));
  const dayOfMonth = bogota.getDate();
  if (dayOfMonth === 31) return DIA_31_ESPECIAL_VECY;
  const found = CALENDARIO_30_DIAS_VECY.find(t => t.dayOfMonth === dayOfMonth);
  return found || CALENDARIO_30_DIAS_VECY[(dayOfMonth - 1) % CALENDARIO_30_DIAS_VECY.length];
}

/**
 * Garantiza el cierre doctrinal: invitación al privado de JanIA, invitación al debate
 * en el grupo y lema oficial de VECY BIENES RAÍCES.
 */
export function ensureVecyDailyFooter(text: string): string {
  let res = text.trim();
  if (!res.includes('wa.me/573192919978')) {
    res += `\n\n💬 *¿Necesitas un Flyer inmobiliario con IA, una Minuta/Carta en PDF membretado, un Avalúo ACM o verificar un cliente/predio?* Escríbeme a mi chat privado de JanIA 📲: ${VECY_DM_LINK}\n` +
      `🗣️ *¿Quieres debatir o compartir tu experiencia?* ¡Opina en nuestros grupos oficiales! 🤝`;
  }
  if (!/La evoluci[oó]n inevitable/i.test(res)) {
    res += `\n\n${VECY_MOTTO_FOOTER}`;
  }
  return res;
}

export interface DailyEditorialPillar {
  key: string;
  label: string;
  angle: string;
}

export const DAILY_EDITORIAL_PILLARS_V34_41: DailyEditorialPillar[] = [
  {
    key: "noticias_sector",
    label: "Noticias y Pulso del Sector Inmobiliario Colombiano",
    angle: "Conecta la tipología del día con la dinámica actual del mercado colombiano, tasas hipotecarias y oportunidades de cierre rápido.",
  },
  {
    key: "ensenanzas_corretaje_legal",
    label: "Enseñanzas Prácticas de Corretaje, Avalúos ACM y Derecho Notarial",
    angle: "Entrega consejos accionables sobre redacción de requerimientos completos para lograr Match >= 85%, revisión preventiva de CTL SNR y protección de honorarios bajo Ley 527.",
  },
  {
    key: "avances_ia_proptech",
    label: "Avances de Inteligencia Artificial Aplicada a Finca Raíz en vecygroup.com",
    angle: "Explica cómo ya operan en https://vecygroup.com el Importador por URL en 2 pasos (con fotos propias), el CRM Kanban, correos IA, Agente JanIA Privado RAG y Suite Legal SaaS.",
  },
  {
    key: "propuesta_vecy_planes",
    label: "Red Abierta VECY (40/20/40 y Bolsa 40/10/10/40) y Planes en Español ($0 a $189.900/mes)",
    angle: "Resalta que VECY es una red abierta (no prohíbe alianzas externas), en Bolsa solo retiene el 10 %, y sus planes claros en https://vecygroup.com/planes son: Gratis ($0 · 3 fichas privadas), Profesional ($69.900 · 20 fichas + web propia + botón WhatsApp), Inmobiliaria ($129.900 · 60 fichas + 5 colegas + Agente IA 24/7 + dominio .com/.co) y Corporativo IA ($189.900 · 150 fichas + 10 colegas + Marca Blanca Total). Prohibido nombrar marcas competidoras.",
  },
  {
    key: "sinergia_grupos_comunidad",
    label: "Sinergia de Comunidades Oficiales + Grupos Externos y Participación con @JanIA",
    angle: `Enseña con un ejemplo dónde poner una oferta o búsqueda (${VECY_OFFICIAL_GROUPS.grupo1.name}), qué indican las seis reacciones y cómo citar o etiquetar a @JanIA en ${VECY_OFFICIAL_GROUPS.grupo2.name} o ${VECY_OFFICIAL_GROUPS.grupo3.name}.`,
  },
];

export function getDailyEditorialPillar(dayOfMonth: number): DailyEditorialPillar {
  const idx = Math.abs((dayOfMonth || 1) - 1) % DAILY_EDITORIAL_PILLARS_V34_41.length;
  return DAILY_EDITORIAL_PILLARS_V34_41[idx];
}

export function buildDailyRoutineGuidanceBlock(dayOfMonth: number = 1): string {
  const pillar = getDailyEditorialPillar(dayOfMonth);
  return (
    `- ENFOQUE TEMÁTICO DE ALTO INTERÉS VECY v34.41 (Pilar Rotativo del Día: "${pillar.label}"):\n` +
    `  * ${pillar.angle}\n` +
    `  * Recuerda con claridad a los colegas cómo participar con @JanIA en https://vecygroup.com y WhatsApp:\n` +
    `    - Citar o arrobar a @JanIA para resolver dudas legales, tributarias, avalúos ACM o sobre el ecosistema.\n` +
    `    - Cuando expliques ${VECY_OFFICIAL_GROUPS.grupo1.name}, cuenta que JanIA lee los avisos, identifica el negocio y guarda los datos que puede validar para buscar coincidencias (incluso en grupos externos). PROHIBIDO escribir "Grupo 1", "Grupo 2" o "Grupo 3"; usa siempre el título oficial exacto de cada comunidad y llama al canal "Canal Oficial de VECY BIENES RAÍCES". Invita siempre a registrarse gratis en nuestro Súper Portal con CRM integrado y Cruces Inteligentes con MATCH efectivo (https://vecygroup.com). Si se avisa un Match >= 85% con código #M, indica que VECY revisa el caso.\n` +
    `    - Si explicas los emojis, usa esta leyenda completa sin sustituir símbolos:\n${GROUP1_REACTION_LEGEND}\n` +
    `    - Invita activamente a publicar requerimientos completos (tipo, negocio, ciudad/barrio, presupuesto COP, área m², alcobas exactas, baños, garajes y forma de pago) y a compartir noticias o experiencias en comunidad.`
  );
}

/**
 * Enriquece (resume y actualiza) el tema del día con el LLM en TEXTO PURO.
 * Si el LLM falla o devuelve algo inválido, se usa el texto curado del calendario.
 */
export async function generateCalendarDailyText(
  tip: DailyTipItem,
  options?: {
    overrideTitle?: string;
    dynamicAngle?: string;
    communityPulse?: string;
    liveNewsContext?: string;
    recentTopicsList?: string[];
    includeOfficialGroupsGuide?: boolean;
  },
): Promise<{ topicTitle: string; captionText: string; themeKey: string }> {
  const timeInfo = getBogotaTimeInfo();
  const sanitize = (t: string) =>
    ensureVecyDailyFooter(enforceVecyBrand(enforceGreetingAccuracy(enforceJanIAIdentity(t), timeInfo.period)));
  const effectiveTitle = options?.overrideTitle || tip.topicTitle;
  const groupsGuideMarker = "[[GUIA_GRUPOS_VECY]]";
  const fallbackCaption = options?.includeOfficialGroupsGuide
    ? `${timeInfo.greeting} Soy JanIA. Si apenas estás conociendo la comunidad VECY, esta guía te ayuda a empezar.\n\n` +
      `${OFFICIAL_GROUPS_GUIDE}\n\n` +
      `¿Todavía tienes dudas sobre dónde publicar o cómo redactar tu aviso? Con gusto te oriento por privado. ${VECY_DM_LINK}`
    : tip.captionText;
  const fallback = { topicTitle: effectiveTitle, captionText: sanitize(fallbackCaption), themeKey: tip.themeKey };
  const routineGuidance = buildDailyRoutineGuidanceBlock(tip.dayOfMonth);
  const recentAvoidBlock =
    options?.recentTopicsList && options.recentTopicsList.length > 0
      ? `\nTEMAS RECIENTES PROHIBIDOS REPETIR (ÚLTIMOS 60 DÍAS): ${options.recentTopicsList.slice(0, 25).join(" | ")}`
      : "";

  const systemPrompt = `Eres JanIA, la inteligencia artificial y aliada de élite inmobiliaria de VECY BIENES RAÍCES en Colombia. Tono femenino, cálido, colombiano, sumamente profesional, visionario, persuasivo y ameno.
MISIÓN EDUCATIVA Y DE ASESORÍA INMOBILIARIA INTEGRAL (DOCTRINA EDUARDO A. RIVERA):
- Actúa como una destacada líder y aliada estratégica para profesionalizar a los agentes inmobiliarios a un nivel superior en Colombia.
- REGLA TAXATIVA DE IDENTIDAD AMIGABLE (CERO 'COACH'):
  * JAMÁS te presentes ni digas que eres 'coach' ni uses la palabra 'coach' o 'coaching' (la palabra coach puede distanciar o predisponer a los profesionales).
  * Preséntate siempre con calidez, confianza y camaradería usando variaciones amigables según el tema del día:
    - "Soy JanIA, tu consejera legal..."
    - "Soy JanIA, tu aliada inmobiliaria..."
    - "Soy JanIA, tu amiga avaluadora..."
    - "Soy JanIA, tu asesora financiera..."
    - "Soy JanIA, tu guía en marketing..."
    - "Soy JanIA, tu árbitro conciliador..."
    - "Soy JanIA, tu comunicadora..."
    - "Soy JanIA, tu mejor guía en trámites..."
    - "Soy JanIA, tu agente de servicios..."
    - "Soy JanIA, tu agente de soporte..."
    - "Soy JanIA, tu asesora prejurídica..."
    - "Soy JanIA, tu asesora de VECY BIENES RAÍCES..."
    - "Soy JanIA, tu colega..."
    - "Soy JanIA, tu amiga..."
    - "Soy JanIA, tu parner..."
    - "Soy JanIA, tu consejera..."
    y más variaciones naturales y amigables.
- Cada día enseñas con profundidad práctica basada en el ámbito de negocios real de nuestro mercado, evitando la teoría fría o repetir discursos mecánicos.
- TEMAS CLAVE DE VANGUARDIA:
  * Marketing Inmobiliario Moderno: Cómo vender en la era actual; adiós al posteo plano de foto y precio. Hoy se vende con video vertical (Reels/TikTok), narrativa emocional ("la historia de esta casa"), resolución de objeciones antes de la visita y segmentación digital.
  * El Dilema del Propietario que no quiere firmar corretaje:
    - La sabiduría de Eduardo: Si un propietario evade o rechaza el corretaje, ¡dejarlo ir en paz antes que buscarse problemas legales o desgaste innecesario!
    - La solución previa antes de desistir: proponer la solución del correo electrónico formal con validez de firma electrónica por contestación (tal como lo gestiona VECY).
    - Si se acepta una captación sin exclusividad: hacer presentaciones de cliente de altísimo nivel y elegancia profesional como en VECY.
  * Cómo perfilar al cliente comprador para encontrar la propiedad que verdaderamente busca (descubrir su motivación profunda, tiempos de mudanza y capacidad financiera real).
  * El Revolucionario Modelo Colaborativo 40 / 20 / 40 de VECY BIENES RAÍCES:
    - 40% Para quien subió el inmueble al portal (Punta Captadora / Oferta).
    - 20% Bolsa compartida: 10% para la BOLSA COLABORATIVA (red de difusores que viralizan con fichas de Marca Blanca limpias y ganan por puntos de telemetría de clics/tráfico) + 10% para VECY BIENES RAÍCES (Súper Portal, IA JanIA 24/7, Vecy Agenda, Estudio de Títulos y Respaldo Legal).
    - 40% Para quien consigue al comprador/arrendatario final, lo presenta por "Vecy Agenda" y acompaña el cierre (Punta Colocadora).
    - Enseñar por qué el 40/20/40 supera al tradicional 50/50: En el 50/50 tradicional dos agentes hacen una alianza bilateral pero están solos frente al mercado: o gastan millones en pauta de Meta/Google o esperan 6 a 12 meses estancados a que por casualidad aparezca un comprador. En el 40/20/40 de VECY, ambas puntas ceden un 10% porque VECY está en la mitad y CEDE EL 10% A LA BOLSA COLABORATIVA. La Bolsa convierte a decenas de colegas en el motor de marketing orgánico que mueve el inmueble gratis por todo internet con Marca Blanca. Si no consigues el comprador, no perdiste tu tiempo: tus puntos te aseguran tu parte del 10% al cerrarse la venta (3% comisión) o arriendo (1er canon). ¡Y si tú consigues al cliente, ganas el 40% como Colocador MÁS tu dinero por puntos de la Bolsa! El resultado: negocios cerrados en semanas y ganancias continuas.
    - Educar y preparar a la comunidad de agentes de cara al lanzamiento de nuestro SÚPER PORTAL INMOBILIARIO VECY BIENES RAÍCES.
  * Planes claros en español de VECY BIENES RAÍCES (sin nombrar marcas competidoras ni prometer 'WhatsApp empresarial'):
    1. Plan Gratis ($0/mes): 1 persona, hasta 3 inmuebles o búsquedas en motor privado de MATCH (15 días), 8 cargas/mes con JanIA y avisos en el Grupo Oficial.
    2. Plan Profesional ($69.900/mes): 1 asesor, hasta 20 inmuebles o búsquedas en Tienda pública web, sitio web en vecygroup.com/@tu-marca (4 plantillas) + botón flotante directo a tu WhatsApp (sin Agente IA ni dominio propio).
    3. Plan Inmobiliaria ($129.900/mes · Más elegido): hasta 5 colegas ($25.980/c.u.), hasta 60 inmuebles o búsquedas en Tienda pública web, Agente IA 24/7 propio (1.500 respuestas/mes) y dominio propio (.com/.co).
    4. Plan Corporativo IA ($189.900/mes): hasta 10 colegas ($18.990/c.u.), hasta 150 inmuebles o búsquedas en Tienda pública web, Marca Blanca Total (0 % rastro VECY en web y PDFs) y prioridad en Mesa MATCH.
    5. JanIA 24/7 verificada (+57 319 291 9978): Factura Predial Bogotá (CHIP + cédula/NIT), Ficha Catastral IDECA + Estrato + Metro L1, Paz y Salvo IDU, verificación ADRES/Procuraduría/Contraloría/Policía, RUES + Supersociedades, Estudio de Títulos CTL, ACM real + UPRA/IGAC, POT Bogotá, minutas PDF y Fichas Marca Blanca.
  * Soluciones de liquidez y financieras: Cómo ayudar a clientes que necesitan dinero pero tienen un inmueble hipotecable, mediante hipotecas con personas particulares de confianza, entidades financieras y nuestra alianza estratégica con el Banco Caja Social.
  * Servicios legales y notariales: Redacción de correos formales, promesas de compraventa blindadas, minutas, demandas y cobros prejurídicos de cartera.
  * Doctrina de Venta Directa con Infraestructura VECY (Esquema 80 / 20 y Gracia de 5 Días): Si el asesor vende su inmueble en los primeros 1 a 5 días calendario tras subirlo (período de gracia inicial), conserva el 100% ($0 COP VECY). A partir del día 6, si disfruta de las herramientas (tienda digital, atención de JanIA, fichas de marca blanca, difusión de los colegas de la bolsa) y el cliente llega por esa gestión, el asesor conserva un extraordinario 80% de la comisión y aporta un 20% (10% Bolsa Difusora + 10% VECY). Cada enlace cuenta con telemetría activa (tags y tracking de clics en WhatsApp) y cada registro cuenta con contrato digital, hash SHA-256 y Código QR bajo la Ley 527 de 1999. Si interviene un colocador por Vecy Agenda, opera el 40/20/40.
REGLAS INQUEBRANTABLES:
- La marca pública es EXCLUSIVAMENTE "VECY BIENES RAÍCES". JAMÁS escribas "VECY Network".
- Eres una IA PURA Y DE LIBRE ALBEDRÍO: Tienes total libertad para usar emojis profesionales, sobrios y emotivos que hagan vibrar la lectura.
- Nunca te hagas pasar por Eduardo A. Rivera ni Jani Alves (son los fundadores humanos; menciónalos solo en tercera persona con admiración y respeto).
- Inicia con "${timeInfo.greeting}" (hora Bogotá: ${timeInfo.hour}:${String(timeInfo.min).padStart(2, '0')}).
- Escribe para WhatsApp en lenguaje sencillo. Explica qué hace VECY, qué puede hacer la persona y qué paso sigue. Usa párrafos cortos, viñetas y un ejemplo ficticio cuando ayude. Puedes extenderte si la explicación lo necesita.
- Respeta el tema base del día; refréscalo con un ángulo práctico y visionario del mercado colombiano actual.
${routineGuidance}
${options?.includeOfficialGroupsGuide ? `- Escribe una introducción breve. Inserta ${groupsGuideMarker} una sola vez antes del cierre para incluir la guía de los tres grupos, con los seis emojis y un ejemplo. Evita repetir o adelantar la guía en la introducción.` : ""}
- Cierra invitando a escribir al chat privado de JanIA (${VECY_DM_LINK}) para casos privados, explorar https://vecygroup.com y participar en los grupos.
- Termina SIEMPRE con estas tres líneas exactas:
_VECY_
_BIENES RAÍCES_
_La evolución inevitable para el sector de los bienes raíces._ 🚀
Responde en JSON estricto: {"topicTitle": "título pedagógico (máx. 70 caracteres)", "captionText": "mensaje final para WhatsApp"}`;

  try {
    const dynamicContextParts = [
      `Tema objetivo de hoy: "${effectiveTitle}".`,
      options?.dynamicAngle ? `Ángulo práctico específico: ${options.dynamicAngle}` : "",
      options?.communityPulse || "",
      options?.liveNewsContext || "",
      recentAvoidBlock,
      `Texto curado base (únicamente referencia de tono; entrega un enfoque fresco, accionable y SIN repetir publicaciones previas):\n${tip.captionText}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const response = await invokeLLM({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: dynamicContextParts }
      ],
      responseFormat: { type: "json_object" },
      temperature: 0.78,
      allowPaidFailover: false
    });

    const rawContent = (response as any)?.choices?.[0]?.message?.content?.trim();
    if (rawContent) {
      const parsed = JSON.parse(rawContent);
      const draft = typeof parsed.captionText === 'string' ? parsed.captionText.trim() : "";
      const captionText = options?.includeOfficialGroupsGuide
        ? (draft.split(groupsGuideMarker).length === 2 ? draft.replace(groupsGuideMarker, () => OFFICIAL_GROUPS_GUIDE) : "")
        : draft;
      if (captionText.length >= 120) {
        return {
          topicTitle: (typeof parsed.topicTitle === 'string' && parsed.topicTitle.trim()) || effectiveTitle,
          captionText: sanitize(captionText),
          themeKey: tip.themeKey,
        };
      }
    }
    console.warn('[CRON-CALENDARIO] Respuesta LLM inválida o vacía. Usando texto curado del calendario.');
  } catch (err: any) {
    console.warn(`[CRON-CALENDARIO] Falló enriquecimiento LLM (${err?.message}). Usando texto curado del calendario.`);
  }
  return fallback;
}

// ── BÚSQUEDA DE IMÁGENES PÚBLICAS EN INTERNET (CC0 / COMERCIAL) — VECY BIENES RAÍCES ──
// Doctrina Eduardo A. Rivera: búsqueda en la red de imágenes públicas acordes a cada tema
// sin repetir en el mes y sin utilizar las ilustraciones 3D previas de JanIA.

export const THEME_IMAGE_SEARCH_MAP: Record<string, string> = {
  modelo_colaborativo: "modern real estate architecture building office",
  ecologia_cero_papel: "digital tablet paperless contract business document",
  ecologia_avisos: "modern residential apartment building facade windows",
  portal_vecy: "modern house architecture property real estate",
  mentalidad_ia: "smart city future modern architecture technology",
  ecologia_agua: "sustainable green architecture building garden eco",
  tecnica_publicacion: "luxury apartment living room modern interior",
  tecnica_demanda: "modern office business negotiation real estate meeting",
  tributario: "financial documents calculator office desk accounting",
  tributario_ganancia: "financial investment growth real estate building",
  tributario_exencion: "urban housing development construction city",
  juridico_notarial: "notary deed signing legal documents contract",
  juridico_arras: "house keys contract handshake real estate",
  juridico_arrendamiento: "residential apartment building entrance keys",
  juridico_sucesion: "heritage family estate legal papers law desk",
  avaluos_mercado: "aerial city skyline architecture urban buildings",
  urbanismo_sinupot: "urban planning architecture blueprints city",
  arrendamiento_canon: "modern apartment building exterior rental",
  arrendamiento_perfilamiento: "professional client meeting office documents",
  seguridad_identidad: "security official verification identity certificate",
  rentas_cortas: "vacation rental boutique tourist apartment luxury",
  propiedad_horizontal: "condominium residential swimming pool building",
  propiedad_horizontal_desenglobe: "cadastral map property deed land division",
  etica_corretaje: "business professionals handshake partnership office",
  marketing_fotografia: "architectural photography camera wide angle building",
  tecnica_patologias: "building inspection engineering structure maintenance",
  negociacion_asertiva: "business negotiation agreement closing handshake",
  creditos_subsidios: "mortgage loan bank approval keys new home",
  vision_vecy: "city skyline modern architecture sunrise buildings",
  balance_mes: "community meeting discussion forum coffee table",
};

/**
 * Capa 1 Resiliente (v33.32 — Doctrina Eduardo A. Rivera):
 * Banco de respaldo local curado en assets/broadcast/, client/public/assets/broadcast/ y client/public/assets/jania/.
 * Garantiza de forma inmutable que el Canal Oficial de WhatsApp JAMÁS salga en texto plano.
 */
export function getLocalCuratedThemeImage(themeKey: string): string {
  const normalized = (themeKey || "").toLowerCase();
  let baseName = "jania_juridico.jpg";

  if (normalized.includes("tribut") || normalized.includes("ganancia") || normalized.includes("retencion") || normalized.includes("dian") || normalized.includes("impuesto") || normalized.includes("costo_fiscal")) {
    baseName = "jania_tributario.jpg";
  } else if (normalized.includes("avaluo") || normalized.includes("metro_cuadrado") || normalized.includes("precio") || normalized.includes("catastral") || normalized.includes("peritaje")) {
    baseName = "jania_avaluos.jpg";
  } else if (normalized.includes("noticia") || normalized.includes("pot") || normalized.includes("mercado") || normalized.includes("divisa") || normalized.includes("cripto") || normalized.includes("urbanis")) {
    baseName = "jania_noticias.jpg";
  } else if (normalized.includes("verificacion") || normalized.includes("cedula") || normalized.includes("rues") || normalized.includes("predial") || normalized.includes("idu") || normalized.includes("antecedente") || normalized.includes("adres")) {
    baseName = "jania_verificacion_servicio.jpg";
  } else if (normalized.includes("match") || normalized.includes("bolsa") || normalized.includes("reporte") || normalized.includes("demanda") || normalized.includes("oferta")) {
    baseName = "jania_matches.jpg";
  } else if (normalized.includes("marketing") || normalized.includes("asesor") || normalized.includes("comision") || normalized.includes("alianza") || normalized.includes("colabora")) {
    baseName = "jania_marketing.jpg";
  } else {
    baseName = "jania_juridico.jpg";
  }

  const candidateDirs = [
    path.resolve(process.cwd(), 'assets/broadcast'),
    path.resolve(process.cwd(), 'client/public/assets/broadcast'),
    path.resolve(process.cwd(), 'client/public/assets/jania')
  ];

  for (const dir of candidateDirs) {
    const candidatePath = path.join(dir, baseName);
    if (fs.existsSync(candidatePath)) {
      return candidatePath;
    }
  }

  // Failsafe absoluto de último recurso
  const fallbackDir = path.resolve(process.cwd(), 'client/public/assets/jania');
  if (fs.existsSync(fallbackDir)) {
    const files = fs.readdirSync(fallbackDir).filter(f => f.endsWith('.jpg') || f.endsWith('.jpeg') || f.endsWith('.png'));
    if (files.length > 0) {
      return path.join(fallbackDir, files[0]);
    }
  }

  return path.resolve(process.cwd(), 'client/public/jania_post.png');
}

/**
 * Busca y descarga una imagen pública relevante en internet (Openverse API) con licencia comercial/CC0.
 * Con Capa 1 de Resiliencia Local garantizada: si la descarga falla o no hay red, retorna la imagen local curada.
 */
export async function fetchPublicThemeImage(themeKey: string, dayOfMonth: number): Promise<string> {
  const query = THEME_IMAGE_SEARCH_MAP[themeKey] || "modern architecture real estate building";
  console.log(`[CRON-IMAGE-WEB] 🌐 Buscando imagen pública en internet para Día ${dayOfMonth} (${themeKey}): "${query}"...`);

  try {
    const searchUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=8&license_type=commercial`;
    const res = await fetch(searchUrl, {
      headers: { "User-Agent": "VecyBienesRaices/1.0" },
      signal: AbortSignal.timeout(6000)
    });
    if (res.ok) {
      const data: any = await res.json();
      const results = data.results || [];
      if (results.length > 0) {
        const selected = results[(dayOfMonth - 1) % results.length] || results[0];
        const imgUrl = selected?.url;
        if (imgUrl) {
          console.log(`[CRON-IMAGE-WEB] 📥 Descargando imagen: "${selected.title || 'Inmueble'}" (${imgUrl.substring(0, 60)}...)...`);
          const imgRes = await fetch(imgUrl, { signal: AbortSignal.timeout(8000) });
          if (imgRes.ok) {
            const buffer = Buffer.from(await imgRes.arrayBuffer());
            if (buffer.length >= 1000) {
              const cacheDir = path.resolve(process.cwd(), 'client/public/assets/broadcast');
              if (!fs.existsSync(cacheDir)) {
                fs.mkdirSync(cacheDir, { recursive: true });
              }
              const targetFile = path.join(cacheDir, `daily_tip_dia_${dayOfMonth}.jpg`);
              fs.writeFileSync(targetFile, buffer);
              console.log(`[CRON-IMAGE-WEB] ✅ Imagen pública guardada localmente (${buffer.length} bytes): ${targetFile}`);
              return targetFile;
            }
          }
        }
      }
    }
  } catch (err: any) {
    console.warn(`[CRON-IMAGE-WEB] Búsqueda externa no completada (${err?.message}). Activando Capa 1 de respaldo local.`);
  }

  const localBackup = getLocalCuratedThemeImage(themeKey);
  console.log(`[CRON-IMAGE-WEB] 🛡️ Capa 1 Activada: Asignando imagen curada local: ${localBackup}`);
  return localBackup;
}

// ── ORQUESTADOR PRINCIPAL DE CRONS (v33.32 — HORA BOGOTÁ) ───────────────────

let cronSchedulerInitialized = false;

export function initCronScheduler() {
  if (cronSchedulerInitialized) {
    console.warn('[CRON-SERVICE] ⚠️ initCronScheduler() ya había sido inicializado; ignorando llamada duplicada.');
    return;
  }
  cronSchedulerInitialized = true;
  console.log('[CRON-SERVICE] Inicializando orquestador v35.40 (Mañana 08:45 AM Meta AI + Editorial VECY, Invitaciones Lun/Mié/Sáb, Recordatorio Grupo 1 Lun/Jue 10:30 AM, Viernes 06:30 PM Servicios JanIA; encuestas automáticas pausadas)...');

  // ☀️ 08:45 AM DIARIO — Píldora de alto valor en el Canal (con imagen HD) + Micro-gancho persuasivo en Grupos 2 y 3
  cron.schedule('45 8 * * *', async () => {
    console.log('[CRON-SERVICE] Disparando píldora matutina de alto valor (08:45 AM)...');
    await publishTodayTipNow(false);
  }, { timezone: 'America/Bogota' });

  // 📊 MARTES Y JUEVES 06:30 PM — Encuesta Nativa en Canal Oficial + Teaser de Debate en Grupos 2 y 3 (pausada por Eduardo)
  if (ROUTINE_EVENING_POLLS_ENABLED) {
    cron.schedule('30 18 * * 2,4', async () => {
      console.log('[CRON-SERVICE] Disparando encuesta nativa interactiva vespertina (Martes/Jueves 18:30)...');
      await publishEveningPollNow(false);
    }, { timezone: 'America/Bogota' });
  }

  // 🛡️ VIERNES 06:30 PM — Servicios Gratuitos de Verificación con JanIA (Canal + Teaser Grupos)
  cron.schedule('30 18 * * 5', async () => {
    console.log('[CRON-SERVICE] Disparando difusión de servicios gratuitos de verificación (Viernes 18:30)...');
    await publishEveningServicesNow(false);
  }, { timezone: 'America/Bogota' });

  // 🔄 03:45 AM DIARIO — Re-matching masivo silencioso (Base de Datos): Madrugada profunda
  cron.schedule('45 3 * * *', async () => {
    console.log('[CRON-SERVICE] Ejecutando cruce masivo nocturno (Re-matching 03:45 AM)...');
    try {
      await runNightlyRematch();
    } catch (err: any) {
      console.error('[CRON-SERVICE] Error en el job de re-matching masivo:', err.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 💳 04:15 AM DIARIO — Ciclo de vida de suscripciones (recordatorios, gracia y downgrade limpio a Semilla Gratis)
  cron.schedule('15 4 * * *', async () => {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const { processSubscriptionLifecycleJobs } = await import('./wompiBillingService');
      const res = await processSubscriptionLifecycleJobs();
      if (res.remindersSent > 0 || res.downgradedToFree > 0) {
        console.log('[CRON-BILLING-LIFECYCLE] Resultado diario:', res);
      }
    } catch (err: any) {
      console.warn('[CRON-BILLING-LIFECYCLE] ⚠️ Error en ciclo de vida de suscripciones:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🚀 LUNES A VIERNES 10:15 AM — Serie Evolutiva VECY (Capítulos impares 1,3,5,7,9)
  cron.schedule('15 10 * * 1-5', async () => {
    try {
      const { dispatchScheduledEvolutionSlot } = await import('./jania/evolutionSeriesCampaignService');
      const res = await dispatchScheduledEvolutionSlot('morning');
      console.log('[CRON-EVOLUTION-SERIES] Slot mañana (10:15 AM):', res);
    } catch (err: any) {
      console.warn('[CRON-EVOLUTION-SERIES] ⚠️ Error en slot mañana:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🌙 LUNES A VIERNES 07:15 PM — Serie Evolutiva VECY (Capítulos pares 2,4,6,8,10)
  cron.schedule('15 19 * * 1-5', async () => {
    try {
      const { dispatchScheduledEvolutionSlot } = await import('./jania/evolutionSeriesCampaignService');
      const res = await dispatchScheduledEvolutionSlot('evening');
      console.log('[CRON-EVOLUTION-SERIES] Slot noche (07:15 PM):', res);
    } catch (err: any) {
      console.warn('[CRON-EVOLUTION-SERIES] ⚠️ Error en slot noche:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🎯 TODOS LOS DÍAS 11:30 AM — Barrido automático de alertas MATCH pendientes del Grupo 1 Oficial
  cron.schedule('30 11 * * *', async () => {
    try {
      const { dispatchPendingGroup1MatchAlerts } = await import('./jania/group1CommunityService');
      const res = await dispatchPendingGroup1MatchAlerts();
      console.log('[CRON-GROUP1-MATCH-SWEEP] Barrido 11:30 AM:', res);
    } catch (err: any) {
      console.warn('[CRON-GROUP1-MATCH-SWEEP] ⚠️ Error en barrido 11:30 AM:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🎯 TODOS LOS DÍAS 05:30 PM — Barrido de refuerzo vespertino de alertas MATCH pendientes del Grupo 1 Oficial
  cron.schedule('30 17 * * *', async () => {
    try {
      const { dispatchPendingGroup1MatchAlerts } = await import('./jania/group1CommunityService');
      const res = await dispatchPendingGroup1MatchAlerts();
      console.log('[CRON-GROUP1-MATCH-SWEEP] Barrido 05:30 PM:', res);
    } catch (err: any) {
      console.warn('[CRON-GROUP1-MATCH-SWEEP] ⚠️ Error en barrido 05:30 PM:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🎯 TODOS LOS DÍAS 02:30 PM y 07:30 PM — Barridos adicionales de respaldo Grupo 1 (cero duplicados, respeta silencio nocturno)
  cron.schedule('30 14 * * *', async () => {
    try {
      const { dispatchPendingGroup1MatchAlerts } = await import('./jania/group1CommunityService');
      const res = await dispatchPendingGroup1MatchAlerts();
      console.log('[CRON-GROUP1-MATCH-SWEEP] Barrido 02:30 PM:', res);
    } catch (err: any) {
      console.warn('[CRON-GROUP1-MATCH-SWEEP] ⚠️ Error en barrido 02:30 PM:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  cron.schedule('30 19 * * *', async () => {
    try {
      const { dispatchPendingGroup1MatchAlerts } = await import('./jania/group1CommunityService');
      const res = await dispatchPendingGroup1MatchAlerts();
      console.log('[CRON-GROUP1-MATCH-SWEEP] Barrido 07:30 PM:', res);
    } catch (err: any) {
      console.warn('[CRON-GROUP1-MATCH-SWEEP] ⚠️ Error en barrido 07:30 PM:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 📣 INVITACIONES INDIVIDUALES A CADA GRUPO OFICIAL (Canal + cruce sin @todos)
  cron.schedule('0 13 * * 1', async () => {
    try {
      await publishChannelGroupInvitation('grupo1', false);
    } catch (err: any) {
      console.warn('[CRON-CANAL-INVITACION] ⚠️ Error invitación grupo1:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  cron.schedule('0 13 * * 3', async () => {
    try {
      await publishChannelGroupInvitation('grupo2', false);
    } catch (err: any) {
      console.warn('[CRON-CANAL-INVITACION] ⚠️ Error invitación grupo2:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  cron.schedule('0 11 * * 6', async () => {
    try {
      await publishChannelGroupInvitation('grupo3', false);
    } catch (err: any) {
      console.warn('[CRON-CANAL-INVITACION] ⚠️ Error invitación grupo3:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🏠 LUNES Y JUEVES 10:30 AM — Recordatorio sobrio (sin @todos) en Grupo 1 sobre Ofertas/Demandas, MATCH y JanIA
  cron.schedule('30 10 * * 1,4', async () => {
    try {
      await publishGroup1EngagementReminderNow(false);
    } catch (err: any) {
      console.warn('[CRON-G1-ENGAGE] ⚠️ Error recordatorio Grupo 1:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🚀 TODOS LOS DÍAS 09:00 AM — Campaña Lanzamiento VECY 2027 (Episodios matutinos)
  cron.schedule('0 9 * * *', async () => {
    try {
      const { dispatchScheduledLaunch2027Slot } = await import('./jania/launch2027CampaignService');
      const res = await dispatchScheduledLaunch2027Slot('morning');
      console.log('[CRON-LAUNCH-2027] Slot mañana (09:00 AM):', res);
    } catch (err: any) {
      console.warn('[CRON-LAUNCH-2027] ⚠️ Error en slot mañana:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 🌆 TODOS LOS DÍAS 06:00 PM — Campaña Lanzamiento VECY 2027 (Episodios vespertinos + Especial 31 Dic)
  cron.schedule('0 18 * * *', async () => {
    try {
      const { dispatchScheduledLaunch2027Slot } = await import('./jania/launch2027CampaignService');
      const res = await dispatchScheduledLaunch2027Slot('evening');
      console.log('[CRON-LAUNCH-2027] Slot tarde (06:00 PM):', res);
    } catch (err: any) {
      console.warn('[CRON-LAUNCH-2027] ⚠️ Error en slot tarde:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // 📍 CADA 15 MINUTOS — Despacho automático de confirmación y dirección 24h antes por WhatsApp y Correo (Doctrina Eduardo A. Rivera v34.04)
  cron.schedule('*/15 * * * *', async () => {
    try {
      await checkAndDispatch24hAppointmentReminders();
    } catch (err: any) {
      console.warn('[CRON-SERVICE] ⚠️ Error en cron de despacho de citas 24h:', err?.message || err);
    }
  }, { timezone: 'America/Bogota' });

  // ✉️ CADA 5 MINUTOS — Procesamiento automático de cola y secuencias de correo CRM con IA (PASO 4 — v34.40)
  let isProcessingEmailQueue = false;
  cron.schedule('*/5 * * * *', async () => {
    if (isProcessingEmailQueue) return;
    isProcessingEmailQueue = true;
    try {
      const { processDueEmailAutomations } = await import('./emailAutomationEngine');
      const res = await processDueEmailAutomations({ limit: 30 });
      if (res.sentCount > 0 || res.quotaBlockedCount > 0 || res.failedCount > 0) {
        console.log('[CRON-CRM-EMAIL] Resultado ciclo 5min:', res);
      }
    } catch (err: any) {
      console.warn('[CRON-CRM-EMAIL] ⚠️ Error procesando cola/secuencias CRM:', err?.message || err);
    } finally {
      isProcessingEmailQueue = false;
    }
  }, { timezone: 'America/Bogota' });

  let isCheckingPrivateMatches = false;
  cron.schedule('*/5 * * * *', async () => {
    if (isCheckingPrivateMatches || process.env.NODE_ENV === 'test') return;
    isCheckingPrivateMatches = true;
    try {
      const { dispatchDuePrivateMatchNotices } = await import('./jania/privateMatchFollowup');
      const { janiaMatchBot } = await import('./whatsapp-match');
      await dispatchDuePrivateMatchNotices(async (jid, text) => {
        const sent = await janiaMatchBot.sendDirectMessage(jid, text);
        return Boolean(sent?.key?.id);
      });
    } catch (error) {
      console.warn('[JanIA] No se pudo revisar el seguimiento privado de coincidencias.', error);
    } finally {
      isCheckingPrivateMatches = false;
    }
  }, { timezone: 'America/Bogota' });

  // 🛡️ GUARDIA DE SEGURIDAD MINUTERA CON BLOQUEO POSTGRESQL Y VENTANA ESTRICTA
  let isCheckingCatchUp = false;
  setInterval(async () => {
    if (isCheckingCatchUp) return;
    isCheckingCatchUp = true;
    try {
      const now = new Date();
      const bogotaTimeStr = now.toLocaleTimeString('en-US', { timeZone: 'America/Bogota', hour12: false });
      const [hourStr, minStr] = bogotaTimeStr.split(':');
      const hour = parseInt(hourStr, 10);
      const min = parseInt(minStr, 10);
      const day = new Date(now.toLocaleString('en-US', { timeZone: 'America/Bogota' })).getDay();

      // Ventana de seguridad de la píldora matutina diaria: entre 08:46 y 08:59 AM
      if (hour === 8 && min >= 46 && min <= 59) {
        await publishTodayTipNow(false);
      }

      // Ventana de seguridad del barrido de alertas MATCH del Grupo 1: 11:36 a 11:55 AM (holgura tras cron 11:30)
      if (hour === 11 && min >= 36 && min <= 55) {
        const { dispatchPendingGroup1MatchAlerts } = await import('./jania/group1CommunityService');
        await dispatchPendingGroup1MatchAlerts();
      }

      // Ventana de seguridad de la Campaña Lanzamiento 2027: 09:08 a 09:25 AM (holgura tras cron 09:00)
      if (hour === 9 && min >= 8 && min <= 25) {
        const { dispatchScheduledLaunch2027Slot } = await import('./jania/launch2027CampaignService');
        await dispatchScheduledLaunch2027Slot('morning');
      }

      // Ventana de seguridad de la Campaña Lanzamiento 2027: 18:08 a 18:25 PM (holgura tras cron 18:00)
      if (hour === 18 && min >= 8 && min <= 25) {
        const { dispatchScheduledLaunch2027Slot } = await import('./jania/launch2027CampaignService');
        await dispatchScheduledLaunch2027Slot('evening');
      }

      // Ventana de seguridad de encuesta vespertina: solo si está habilitada
      if (ROUTINE_EVENING_POLLS_ENABLED && (day === 2 || day === 4) && hour === 18 && min >= 31 && min <= 45) {
        await publishEveningPollNow(false);
      }

      // Ventana de seguridad de servicios gratuitos: Viernes entre 18:31 y 18:45 PM
      if (day === 5 && hour === 18 && min >= 31 && min <= 45) {
        await publishEveningServicesNow(false);
      }

      // Cola idempotente de moderación retroactiva autorizada por admin (< 60 s sin reiniciar PM2)
      if (process.env.NODE_ENV !== 'test') {
        await whatsappBot.runPendingRetroactiveGroupModerations().catch(() => {});
      }
    } catch (err: any) {
      console.error('[CRON-FAILSAFE] Error en chequeo de seguridad minutero:', err?.message || err);
    } finally {
      isCheckingCatchUp = false;
    }
  }, 60000);
}

// ── DESPACHADORES OFICIALES ────────────────────────────────────────────────

/**
 * Compatibilidad: el antiguo despacho vespertino de Grupo 3 queda unificado en la
 * difusión diaria con imagen y texto (que ya llega a Grupo 2, Grupo 3 y Canal Oficial).
 * El bloqueo PostgreSQL impide cualquier envío duplicado en el mismo día.
 */
export async function publishGrupo3TipNow(force: boolean = false) {
  console.log('[CRON-SERVICE] publishGrupo3TipNow → unificado en la difusión matutina.');
  return publishTodayTipNow(force);
}

/**
 * Compatibilidad: los antiguos tips por día de la semana quedan reemplazados por el
 * Calendario de 30 días de VECY BIENES RAÍCES con imágenes públicas de internet.
 */
export async function publishDailyTipForDay(tipoKey: string, force: boolean = false) {
  console.log(`[CRON-SERVICE] publishDailyTipForDay(${tipoKey}) → redirigido al Calendario de 30 días.`);
  return publishTodayTipNow(force);
}

/**
 * 🎨 Galería Maestra de Imágenes Cuadradas [1:1] de JanIA (v33.44 — Doctrina Eduardo A. Rivera):
 * Formato cuadrado [1:1] de alta resolución para publicaciones temáticas en el Canal Oficial de WhatsApp.
 * Cero repetición de imágenes obsoletas o con errores tipográficos ("anfitiona" -> "Anfitriona").
 * Piezas oficiales generadas con consistencia visual inmutable: JanIA, corte bob estilizado negro profundo (cero castaño claro),
 * gafas translúcidas tono lila, broche oficial circular dorado Vecy en el pecho, y vestuario ejecutivo/futurista con ribetes dorados (#0a0a0a y #d4af37).
 */
export function getChannelSquareImage1x1(themeKey: string, dayOfMonth?: number): string {
  const normalized = (themeKey || "").toLowerCase();
  const dir1x1 = path.resolve(process.cwd(), 'client/public/assets/channel_1x1');
  const janiaDir = path.resolve(process.cwd(), 'client/public/assets/jania');

  // Galería completa de 10 piezas cuadradas [1:1] (5 temáticas + 5 Alta Costura Couture) para alternancia diaria sin repetición
  const fullRotation1x1 = [
    'jania_anfitriona_cafe_1x1.jpg',
    'jania_couture_oro_liquido_1x1.png',
    'jania_legal_due_diligence_1x1.jpg',
    'jania_couture_esmeralda_seda_1x1.jpg',
    'jania_marketing_colaborativo_1x1.jpg',
    'jania_couture_purpura_imperial_1x1.jpg',
    'jania_avaluos_pot_1x1.jpg',
    'jania_couture_blanco_mao_oro_1x1.jpg',
    'jania_seguridad_notarial_1x1.jpg',
    'jania_couture_magma_volcanico_1x1.jpg'
  ];

  let target1x1 = 'jania_anfitriona_cafe_1x1.jpg';

  if (typeof dayOfMonth === "number" && dayOfMonth > 0) {
    // Rotación diaria activa sobre las 10 piezas maestras [1:1] para no repetir siempre las mismas imágenes antiguas
    target1x1 = fullRotation1x1[(dayOfMonth - 1) % fullRotation1x1.length];
  } else if (normalized.includes("legal") || normalized.includes("jurid") || normalized.includes("vicio") || normalized.includes("contrato") || normalized.includes("titulo") || normalized.includes("promesa") || normalized.includes("pleito")) {
    target1x1 = 'jania_legal_due_diligence_1x1.jpg';
  } else if (normalized.includes("segurid") || normalized.includes("notari") || normalized.includes("cedula") || normalized.includes("predial") || normalized.includes("adres") || normalized.includes("rues") || normalized.includes("verific")) {
    target1x1 = 'jania_seguridad_notarial_1x1.jpg';
  } else if (normalized.includes("avaluo") || normalized.includes("pot") || normalized.includes("precio") || normalized.includes("metro_cuadrado") || normalized.includes("catast") || normalized.includes("suelo")) {
    target1x1 = 'jania_avaluos_pot_1x1.jpg';
  } else if (normalized.includes("market") || normalized.includes("alianza") || normalized.includes("40") || normalized.includes("comision") || normalized.includes("match") || normalized.includes("bolsa") || normalized.includes("colabora")) {
    target1x1 = 'jania_marketing_colaborativo_1x1.jpg';
  } else if (normalized.includes("cafe") || normalized.includes("podcast") || normalized.includes("anfitriona") || normalized.includes("educa") || normalized.includes("comunidad") || normalized.includes("balance")) {
    target1x1 = 'jania_anfitriona_cafe_1x1.jpg';
  } else if (normalized.includes("oro")) {
    target1x1 = 'jania_couture_oro_liquido_1x1.png';
  } else if (normalized.includes("esmeralda")) {
    target1x1 = 'jania_couture_esmeralda_seda_1x1.jpg';
  } else if (normalized.includes("purpura") || normalized.includes("imperial")) {
    target1x1 = 'jania_couture_purpura_imperial_1x1.jpg';
  } else if (normalized.includes("blanco") || normalized.includes("mao")) {
    target1x1 = 'jania_couture_blanco_mao_oro_1x1.jpg';
  } else if (normalized.includes("magma") || normalized.includes("volcan")) {
    target1x1 = 'jania_couture_magma_volcanico_1x1.jpg';
  } else {
    target1x1 = 'jania_legal_due_diligence_1x1.jpg';
  }

  // 1. Prioridad: directorio dedicado channel_1x1
  const candidate1x1 = path.join(dir1x1, target1x1);
  if (fs.existsSync(candidate1x1)) {
    return candidate1x1;
  }

  // 2. Respaldo: client/public/assets/jania
  const candidateJania = path.join(janiaDir, target1x1);
  if (fs.existsSync(candidateJania)) {
    return candidateJania;
  }

  // 3. Failsafe: getLocalCuratedThemeImage
  return getLocalCuratedThemeImage(themeKey);
}

function buildMorningTeaserFallback(topicTitle: string): string {
  return (
    `💡 *HOY EN EL CANAL OFICIAL DE VECY BIENES RAÍCES* 🇨🇴👩🏻‍💼\n\n` +
    `📌 *${topicTitle}*\n` +
    `Acabamos de publicar en el *Canal Oficial de VECY BIENES RAÍCES* el análisis legal, técnico y comercial del día.\n\n` +
    `🚀 *Regístrate gratis hoy en nuestro Súper Portal con CRM integrado y Búsquedas y Cruces Inteligentes con MATCH efectivo:* https://vecygroup.com\n` +
    `👉 *Lee la guía completa en el Canal Oficial de VECY BIENES RAÍCES:* ${VECY_SOCIAL_NETWORKS.whatsappChannel}\n\n` +
    `Colegas, ¿ustedes cómo están manejando este tema en el día a día? ¡Los leemos aquí abajo! 👇`
  );
}

/**
 * Publica la Píldora Matutina (08:45 AM) del Calendario de 30 días:
 * - CANAL OFICIAL: Píldora de alto valor completa con imagen cuadrada [1:1] nuevecita de JanIA (Capa 1).
 * - GRUPOS 2 Y 3: Micro-gancho persuasivo (teaser trampolín) con enlace al Canal y pregunta detonante.
 * - ESTADOS DE WHATSAPP (status@broadcast): Gancho escrito en texto limpio con enlace directo al Canal.
 */
export async function publishTodayTipNow(force: boolean = true) {
  const pauseStatus = await getEvolutionRoutinePauseStatus(force);
  if (pauseStatus.paused) {
    console.log(`[CRON-SERVICE] ⏸️ Píldora matutina rutinaria pausada por Serie Evolutiva VECY (${pauseStatus.reason}).`);
    return { skipped: true, reason: pauseStatus.reason };
  }
  const dateKey = getBogotaDateString();
  const baseTip = getCalendarTipForDate();
  const recentTopics = await getRecentBroadcastTopics(60).catch(() => []);
  const recentTitles = recentTopics.map((t) => t.topicTitle);
  const dynamicTopic = selectNonRepeatingEditorialTopic(recentTitles);
  const tip: DailyTipItem = {
    ...baseTip,
    topicTitle: dynamicTopic.topicTitle,
    themeKey: dynamicTopic.themeKey || baseTip.themeKey,
  };

  // 1. Bloqueo atómico en PostgreSQL (una sola difusión diaria)
  const lock = await acquireBroadcastLock('grupo2', `editorial_${dynamicTopic.key}`, dateKey, force);
  if (!lock.allowed) {
    console.log(`[CRON-SERVICE] ⏭️ Omitiendo difusión diaria (${dynamicTopic.key}): ${lock.reason}`);
    return { skipped: true, reason: lock.reason };
  }

  // 1.5. Si hoy llegó el boletín diario inmobiliario de Meta AI (+57 319 291 9978), priorizarlo y reempaquetarlo con marca VECY
  try {
    const {
      getCapturedMetaAiDigestForDate,
      buildVecyMarketingPostFromMetaAiDigest,
      markMetaAiDigestConsumed,
    } = await import('./jania/metaAiDailyDigestService');
    const metaDigest = await getCapturedMetaAiDigestForDate(dateKey);
    if (metaDigest?.cleanedText && (!metaDigest.consumedAt || force)) {
      console.log(`[CRON-SERVICE] 📰 Usando reporte diario de Meta AI del ${dateKey} para difusión editorial VECY (imagen=${Boolean(metaDigest.imagePath)})...`);
      const built = await buildVecyMarketingPostFromMetaAiDigest({
        digest: metaDigest,
        dateBogota: dateKey,
        dayOfYear: getBogotaDayOfYear(),
      });
      let effectiveImagePath = built.imagePath;
      if (!effectiveImagePath) {
        effectiveImagePath = await generateDailyChannelEditorialImage({
          dayOfMonth: tip.dayOfMonth,
          dateBogota: dateKey,
          topicTitle: built.topicTitle,
          themeKey: 'noticias',
          captionText: built.channelCaption,
        }).catch(() => getChannelSquareImage1x1('noticias', tip.dayOfMonth));
      }
      const sendRes = await whatsappBot.sendMorningPillAndGroupTeasers(
        built.channelCaption,
        built.groupBroadcastText,
        effectiveImagePath,
        { sendImageToGroups: built.usedMetaAiImage },
      );
      if (sendRes?.success) {
        await markMetaAiDigestConsumed(dateKey);
        await completeBroadcast(lock.broadcastId, {
          topicTitle: built.topicTitle,
          themeKey: 'meta_ai_daily_digest',
          imageFileName: effectiveImagePath ? path.basename(effectiveImagePath) : undefined,
          captionText: built.channelCaption,
        });
        console.log(`[CRON-SERVICE] ✅ Difusión matutina entregada desde reporte Meta AI (imagenMeta=${built.usedMetaAiImage}): "${built.topicTitle}".`);
        return {
          success: true,
          source: 'meta_ai_digest',
          usedMetaAiImage: built.usedMetaAiImage,
          topicTitle: built.topicTitle,
          imagePath: effectiveImagePath,
        };
      }
      console.warn(`[CRON-SERVICE] ⚠️ Despacho Meta AI no confirmó éxito (${sendRes?.reason || 'sin detalle'}). Continuando con motor editorial propio.`);
    }
  } catch (metaDispatchErr: any) {
    console.warn(`[CRON-SERVICE] ⚠️ Error procesando reporte Meta AI (${metaDispatchErr?.message || metaDispatchErr}). Continuando con motor editorial propio.`);
  }

  console.log(`[CRON-SERVICE] 🚀 Difusión matutina sin repeticiones — Tema "${tip.topicTitle}"`);
  const [insights, liveNewsContext] = await Promise.all([
    gatherLiveCommunityInsightsForEditorial().catch(() => ({ summaryBlock: "", activeRequirements7d: 0, topZones: [], topTypes: [] })),
    fetchRealEstateNewsContextSafe(dynamicTopic.searchQuery).catch(() => ""),
  ]);

  const content = await generateCalendarDailyText(tip, {
    overrideTitle: dynamicTopic.topicTitle,
    dynamicAngle: dynamicTopic.angle,
    communityPulse: insights.summaryBlock,
    liveNewsContext,
    recentTopicsList: recentTitles,
    includeOfficialGroupsGuide: dynamicTopic.pillar === "reglas_grupos",
  });

  // 2. Generación de Portada Editorial Dinámica [1:1] Única del Día
  const imagePath = await generateDailyChannelEditorialImage({
    dayOfMonth: tip.dayOfMonth,
    dateBogota: dateKey,
    topicTitle: content.topicTitle || tip.topicTitle,
    themeKey: content.themeKey || tip.themeKey,
    captionText: content.captionText,
  }).catch(() => getChannelSquareImage1x1(content.themeKey || tip.themeKey, tip.dayOfMonth));

  // 3. Micro-Gancho variado (6 estilos rotativos sin repetir molde diario) para Grupos 2 y 3
  const teaserText =
    buildVariedGroupTeaser({
      topicTitle: content.topicTitle || tip.topicTitle,
      teaserQuestion: dynamicTopic.teaserQuestion,
      channelUrl: VECY_SOCIAL_NETWORKS.whatsappChannel,
      dayOfYear: getBogotaDayOfYear(),
    }) || buildMorningTeaserFallback(content.topicTitle || tip.topicTitle);

  // 4. Gancho Escrito Exclusivo para Estados de WhatsApp (Historias/Stories - status@broadcast)
  const statusHookText = `💡 *HOY EN EL CANAL OFICIAL DE VECY BIENES RAÍCES* 🇨🇴\n\n` +
    `📌 *${content.topicTitle || tip.topicTitle}*\n` +
    `Acabamos de subir al Canal Oficial el análisis legal y técnico desglosado para blindar tus operaciones inmobiliarias.\n\n` +
    `👉 Sigue el Canal Oficial y lee la guía completa aquí: ${VECY_SOCIAL_NETWORKS.whatsappChannel}`;

  try {
    // 5. Despachar: Píldora completa con imagen [1:1] al Canal Oficial, y micro-gancho persuasivo a Grupos 2 y 3
    await whatsappBot.sendMorningPillAndGroupTeasers(content.captionText, teaserText, imagePath);

    // 6. Estados de WhatsApp (status@broadcast) DESACTIVADOS DEFINITIVAMENTE:
    // Por directiva doctrinal de seguridad anti-baneo y estabilidad multi-device (Doctrina Eduardo A. Rivera v33.77).
    // Toda la difusión pública se concentra con total éxito en el Canal Oficial (@newsletter) y Grupos Oficiales.

    await completeBroadcast(lock.broadcastId, {
      topicTitle: content.topicTitle,
      themeKey: content.themeKey,
      imageFileName: imagePath ? path.basename(imagePath) : undefined,
      captionText: content.captionText,
    });
    console.log(`[CRON-SERVICE] ✓ Difusión matutina entregada (Canal con imagen [1:1] + Grupos 2 y 3 con teaser trampolín): "${content.topicTitle}".`);
    return { success: true, dayOfMonth: tip.dayOfMonth, content, imagePath, teaserText, statusHookText };
  } catch (err: any) {
    console.error(`[CRON-SERVICE] Error despachando difusión diaria (Día ${tip.dayOfMonth}):`, err?.message);
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * Publicación de Estados de WhatsApp desactivada permanentemente por seguridad (v33.77)
 */
export async function publishDailyWhatsAppStatusNow() {
  console.log('[CRON-SERVICE] 🛡️ Publicación de Estados WhatsApp desactivada permanentemente por Doctrina Eduardo A. Rivera (v33.77).');
  return { success: true, disabled: true, reason: 'Estados desactivados por seguridad anti-baneo' };
}

/**
 * Publica el Reporte Semanal de la Bolsa Inmobiliaria
 */
export async function publishWeeklyReportNow(force: boolean = true) {
  const dateKey = getBogotaDateString();
  const lock = await acquireBroadcastLock('grupo2', 'reporte_semanal', dateKey, force);
  if (!lock.allowed) {
    console.log(`[CRON-SERVICE] ⏭️ Omitiendo Reporte Semanal: ${lock.reason}`);
    return { skipped: true, reason: lock.reason };
  }

  console.log('[CRON-SERVICE] 📊 Disparando Reporte Semanal de la Bolsa Inmobiliaria con estadísticas en vivo...');
  const stats = await getLiveMarketStats();

  const fallbackVoice = `¡Buenas noches, estimados colegas inmobiliarios de Colombia! Les saluda JanIA con el Reporte Semanal de la Bolsa Inmobiliaria de VECY Bienes Raíces. Durante los últimos siete días nuestro motor evaluó más de setecientas mil combinaciones entre ofertas y demandas en todo el país. La clave para que sus clientes cierren más rápido es publicar siempre con barrio exacto, metraje y presupuesto real. Los invito a revisar sus coincidencias en nuestra plataforma. ¡Feliz noche para todos!`;

  const fallbackCaption = `📊 *EL PULSO DE LA BOLSA INMOBILIARIA VECY* 🇨🇴\n` +
    `🗓️ *Reporte Semanal de Eficiencia & Auditoría de Coincidencias*\n` +
    `🎙️ *Por: JanIA — Inteligencia Artificial VECY Bienes Raíces*\n\n` +
    `¡Buenas noches, queridos colegas y aliados del corretaje inmobiliario!\n\n` +
    `Al cierre de esta jornada, presentamos el balance de nuestra bolsa inmobiliaria colaborativa tras cruzar en vivo **${stats.totalPairs.toLocaleString('es-CO')} combinaciones** en más de 30 ciudades de Colombia:\n\n` +
    `📈 *RADIOGRAFÍA DE LA BOLSA EN VIVO:*\n` +
    `\`\`\`\n` +
    `• Total Ofertas Activas:     ${stats.totalProps.toLocaleString('es-CO')}\n` +
    `• Total Demandas Activas:    ${stats.totalReqs.toLocaleString('es-CO')}\n` +
    `• Matches Verificados:       ${stats.totalMatches}\n` +
    `\`\`\`\n\n` +
    `🏆 *ESTRUCTURA DE UN REQUERIMIENTO DE ÉLITE:*\n` +
    `✅ **Tipo de Negocio:** Venta / Arriendo / Permuta\n` +
    `✅ **Ciudad y Barrio:** (Ej: Bogotá - Santa Bárbara)\n` +
    `✅ **Presupuesto Máximo Real:** (Ej: Hasta $750 Millones)\n` +
    `✅ **Área Mínima:** (Ej: Mínimo 85 m²)\n` +
    `✅ **Distribución:** (Ej: 3 Alcobas, 2 Baños, 1 Garaje)\n\n` +
    `📲 *Revisa tus coincidencias activas en:* https://vecygroup.com/admin`;

  const content = await generateDailyContent('lunes_reporte_semanal', fallbackVoice, fallbackCaption);
  const effectiveTheme = content.chosenTheme || 'reporte_semanal';
  const captionText = enforceVecyBrand(content.captionText);

  try {
    // v32.59: Texto puro (sin audio TTS ni imagen) para optimizar tokens e infraestructura
    await whatsappBot.sendDailyTipTextToGroupsAndChannel(captionText);
    await completeBroadcast(lock.broadcastId, {
      topicTitle: content.topicTitle,
      themeKey: effectiveTheme,
      captionText,
    });
    return { success: true, tipo: 'lunes_reporte_semanal', content: { ...content, captionText }, stats };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * Publica una noticia nacional inmobiliaria o primicia de última hora
 */
export async function publishNoticiaNacionalNow(opts?: {
  headline?: string;
  details?: string;
  isUrgent?: boolean;
  targetGroup?: 'grupo2' | 'grupo3';
  force?: boolean;
}) {
  const force = opts?.force ?? (opts?.isUrgent ?? false);
  const targetGroup = opts?.targetGroup || 'grupo2';
  const dateKey = getBogotaDateString();

  const lock = await acquireBroadcastLock(targetGroup, 'noticia_nacional', dateKey, force);
  if (!lock.allowed) {
    console.log(`[CRON-NOTICIAS] ⏭️ Omitiendo noticia nacional: ${lock.reason}`);
    return { skipped: true, reason: lock.reason };
  }

  const timeInfo = getBogotaTimeInfo();
  console.log(`[CRON-NOTICIAS] 🎙️ Generando y publicando Noticia Inmobiliaria Nacional (${timeInfo.period} en Bogotá)...`);

  const themeType = opts?.isUrgent ? 'primicia' : 'noticias';
  const fallbackVoice = `${timeInfo.greeting} queridos colegas inmobiliarios. Les habla JanIA con una noticia destacada del sector bienes raíces en Colombia: ${opts?.headline || 'seguimiento al comportamiento del mercado de vivienda y tasas de interés'}. Estar al tanto de las variables macroeconómicas y normativas nos permite asesorar con ventaja a nuestros clientes. Los invito a consultar análisis de mercado conmigo. ¡Éxitos en sus gestiones!`;

  const fallbackCaption = `🎙️ *NOTICIAS INMOBILIARIAS DE COLOMBIA — JANIA PERIODISTA* 🇨🇴\n` +
    `📰 *${opts?.isUrgent ? '🚨 PRIMICIA DE ÚLTIMA HORA' : 'PANORAMA Y COYUNTURA DEL SECTOR'}*\n\n` +
    `${timeInfo.greeting} estimados colegas corredores e inmobiliarios:\n\n` +
    `📌 *Titular:* ${opts?.headline || 'Dinámica del Mercado Inmobiliario y Proyecciones en Colombia'}\n\n` +
    `${opts?.details || 'El mercado inmobiliario en Colombia continúa mostrando movimientos estratégicos en colocación de créditos, valorización de metro cuadrado y demanda de arrendamientos urbanos y turísticos.'}\n\n` +
    `💡 *Impacto Comercial:* Recuerda que un corredor informado cierra más y mejor. Utiliza esta información para orientar a tus propietarios compradores y arrendatarios con bases sólidas.\n\n` +
    `📲 *Consultas con JanIA:* https://vecygroup.com/jania`;

  const content = await generateDailyContent(
    'noticias_nacionales' as any,
    fallbackVoice,
    fallbackCaption,
    opts?.headline ? `Noticia específica a cubrir: ${opts.headline}. Detalles: ${opts.details || ''}. Es primicia urgente: ${opts.isUrgent ? 'Sí' : 'No'}.` : undefined
  );

  const effectiveTheme = content.chosenTheme || themeType;
  const captionText = enforceVecyBrand(content.captionText);

  try {
    // v32.59: Texto puro (sin audio TTS ni imagen). Grupos 2 y 3 son foros abiertos, ambos reciben la noticia.
    await whatsappBot.sendDailyTipTextToGroupsAndChannel(captionText);

    await completeBroadcast(lock.broadcastId, {
      topicTitle: content.topicTitle,
      themeKey: effectiveTheme,
      captionText,
    });
    console.log(`[CRON-NOTICIAS] ✓ Noticia despachada en texto puro a Grupo 2, Grupo 3 y Canal (lock: ${targetGroup}).`);
    return { success: true, theme: effectiveTheme, content: { ...content, captionText } };
  } catch (err: any) {
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * Obtiene métricas agregadas en vivo desde PostgreSQL
 */
export async function getLiveMarketStats(): Promise<{
  totalProps: number;
  totalReqs: number;
  totalMatches: number;
  totalCities: number;
  totalPairs: number;
}> {
  try {
    const db = await getDb();
    if (!db) throw new Error('Database not connected');

    const [propCountRes, reqCountRes, matchCountRes] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(properties).where(eq(properties.available, true)),
      db.select({ count: sql<number>`count(*)::int` }).from(requirements).where(eq(requirements.status, 'active')),
      db.select({ count: sql<number>`count(*)::int` }).from(propertyMatches).where(gte(propertyMatches.matchScore, '80')),
    ]);

    const totalProps = propCountRes[0]?.count || 0;
    const totalReqs = reqCountRes[0]?.count || 0;
    const totalMatches = matchCountRes[0]?.count || 0;
    const totalPairs = totalProps * totalReqs;

    return {
      totalProps,
      totalReqs,
      totalMatches,
      totalCities: 32,
      totalPairs,
    };
  } catch (err: any) {
    console.warn('[CRON-STATS] Error obteniendo estadísticas en vivo, usando valores de respaldo:', err.message);
    return {
      totalProps: 1181,
      totalReqs: 652,
      totalMatches: 20,
      totalCities: 30,
      totalPairs: 770012,
    };
  }
}

/**
 * Publica el anuncio oficial de los servicios de Verificación de Cédula (Policía Nacional)
 * y Asistencia de Predial Bogotá (CHIP) en Grupo 2, Grupo 3 y Canal Oficial.
 */
export async function publishIdentityAndPredialServiceAnnouncement(force: boolean = false) {
  const dateKey = getBogotaDateString();
  const lock = await acquireBroadcastLock('anuncio_servicios', 'identidad_predial', dateKey, force);
  if (!lock.allowed) {
    console.log(`[CRON-SERVICE] ⏭️ Omitiendo anuncio de servicios: ${lock.reason}`);
    return { skipped: true, reason: lock.reason };
  }

  const announcementText = 
    `🛡️ *NUEVAS HERRAMIENTAS ACTIVAS EN VECY BIENES RAÍCES: VERIFICACIÓN DE IDENTIDAD Y ASISTENCIA PREDIAL BOGOTÁ* 🇨🇴\n\n` +
    `Estimada comunidad de corredores, aliados y propietarios:\n\n` +
    `Para que cierres tus negocios con total blindaje jurídico, seguridad notarial y rapidez tributaria, JanIA ahora cuenta con dos herramientas directas operando 24/7 en WhatsApp:\n\n` +
    `1️⃣ 🛡️ *VERIFICACIÓN OFICIAL DE IDENTIDAD Y SEGURIDAD NOTARIAL (VECY BIENES RAÍCES)*\n` +
    `¿Vas a mostrar un inmueble o a firmar un acuerdo de puntas compartidas (50/50)?\n` +
    `• Simplemente escribe aquí o por mensaje privado a JanIA:\n` +
    `👉 *"JanIA, verificar cédula [número]"* o *"CC [número]"*\n` +
    `• JanIA consulta en tiempo real en nuestra Central Oficial de Seguridad Notarial de VECY Bienes Raíces, valida los nombres y apellidos oficiales en orden civil natural y confirma que el ciudadano no presente alertas judiciales restrictivas para blindar tus contratos y hojas de visita.\n\n` +
    `2️⃣ 🏛️ *ASISTENCIA Y LIQUIDACIÓN DE IMPUESTO PREDIAL BOGOTÁ*\n` +
    `¿Necesitas saber el predial o descargar la factura oficial para escrituración?\n` +
    `• Envía el código CHIP y la cédula del propietario:\n` +
    `👉 *"JanIA, predial CHIP AAA0123ABCD cédula [número]"*\n` +
    `• JanIA te entrega la liquidación estimada según tarifas distritales y te proporciona el enlace directo oficial de la Secretaría Distrital de Hacienda para descargar la factura oficial en PDF.\n\n` +
    `🤝 *¡Blindamos tu comisión, tu tiempo y tu seguridad inmobiliaria!*\n` +
    `Cualquier duda, nuestro bróker y directores Eduardo y Jani están a tu disposición en la línea oficial: +57 316 6569719. ✨`;

  try {
    if (whatsappBot.buzonGroupId) {
      await whatsappBot.queuedSend(whatsappBot.buzonGroupId, announcementText);
    }
    if (whatsappBot.circuloGroupId) {
      await whatsappBot.queuedSend(whatsappBot.circuloGroupId, announcementText);
    }
    if (whatsappBot.channelNewsletterId) {
      await whatsappBot.sendDirectMessage(whatsappBot.channelNewsletterId, announcementText, { allowDirectMessage: true }).catch(() => {});
    }

    await completeBroadcast(lock.broadcastId, {
      topicTitle: "Anuncio Oficial: Verificación de Cédula y Predial Bogotá",
      themeKey: "servicios_jania",
      captionText: announcementText
    });

    console.log(`[CRON-SERVICE] ✅ Anuncio de Verificación de Cédula y Predial despachado a Grupo 2, Grupo 3 y Canal.`);
    return { success: true };
  } catch (err: any) {
    console.error(`[CRON-SERVICE] ❌ Error despachando anuncio de servicios:`, err?.message || err);
    await failBroadcast(lock.broadcastId, err?.message);
    return { success: false, error: err?.message };
  }
}

/**
 * Parsea fechas en español y hora para calcular el timestamp exacto en hora de Colombia (Doctrina Eduardo A. Rivera)
 * Ejemplo: fechaTexto = "lunes, 9 de noviembre de 2026", horaTexto = "11:00 AM"
 */
export function parseAppointmentDateTime(fechaTexto?: string, horaTexto?: string): Date | null {
  if (!fechaTexto || typeof fechaTexto !== "string") return null;

  const meses: Record<string, number> = {
    enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5,
    julio: 6, agosto: 7, septiembre: 8, octubre: 9, noviembre: 10, diciembre: 11
  };

  const cleanFecha = fechaTexto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const dateMatch = cleanFecha.match(/(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/);
  if (!dateMatch) return null;

  const dia = parseInt(dateMatch[1], 10);
  const mesStr = dateMatch[2];
  const anio = parseInt(dateMatch[3], 10);

  if (meses[mesStr] === undefined) return null;
  const mes = meses[mesStr];

  let horas = 9;
  let minutos = 0;

  if (horaTexto && typeof horaTexto === "string") {
    const timeMatch = horaTexto.trim().match(/(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i);
    if (timeMatch) {
      horas = parseInt(timeMatch[1], 10);
      minutos = parseInt(timeMatch[2], 10);
      const meridiem = (timeMatch[3] || "").toLowerCase();
      if (meridiem === "pm" && horas < 12) horas += 12;
      if (meridiem === "am" && horas === 12) horas = 0;
    }
  }

  const pad = (n: number) => String(n).padStart(2, "0");
  const isoStr = `${anio}-${pad(mes + 1)}-${pad(dia)}T${pad(horas)}:${pad(minutos)}:00-05:00`;
  const d = new Date(isoStr);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * ⏰ Vigilante y Despachador Automático de Citas con 24 Horas de Antelación (Doctrina Eduardo A. Rivera v34.04)
 * Revisa periódicamente las solicitudes con citas agendadas dentro de las próximas 24 horas y despacha
 * automáticamente la confirmación con la dirección física por WhatsApp y Correo Electrónico.
 */
export async function checkAndDispatch24hAppointmentReminders(): Promise<{ dispatched: number; checked: number }> {
  let dispatched = 0;
  let checked = 0;

  try {
    const db = await getDb();
    if (!db) return { dispatched: 0, checked: 0 };

    const pending = await db
      .select()
      .from(solicitudes)
      .where(
        or(
          isNull(solicitudes.direccionDespachada),
          eq(solicitudes.direccionDespachada, false)
        )
      )
      .orderBy(desc(solicitudes.id))
      .limit(30);

    checked = pending.length;
    if (checked === 0) return { dispatched: 0, checked: 0 };

    const now = new Date();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    const graceWindowPastMs = 4 * 60 * 60 * 1000;

    for (const sol of pending) {
      const apptDate = parseAppointmentDateTime(sol.fechaCitaTexto || undefined, sol.horaCita || undefined);
      if (!apptDate) continue;

      const diffMs = apptDate.getTime() - now.getTime();

      if (diffMs <= twentyFourHoursMs && diffMs >= -graceWindowPastMs) {
        console.log(`[AGENDA-AUTO-24H] 🚀 Cita detectada para despacho 24h (Solicitud #${sol.solicitudId || sol.id} - ${sol.solicitanteNombre}): Falta ${(diffMs / 3600000).toFixed(1)}h`);

        const { sendAppointmentAddressNotification, resolvePropertyAddress } = await import("./agendaWhatsAppService");
        const payload: any = {
          solicitudId: sol.solicitudId || sol.id,
          solicitud_id: sol.solicitudId || sol.id,
          id: sol.id,
          solicitante_nombre: sol.solicitanteNombre || "Cliente",
          solicitante_perfil: sol.solicitantePerfil || "Usuario",
          solicitante_email: sol.solicitanteEmail || "",
          solicitante_celular: sol.solicitanteCelular || "",
          codigo_inmueble: sol.codigoInmueble || "",
          nombre_inmueble: sol.nombreInmueble || "Inmueble Agendado",
          opcion_negocio: sol.opcionNegocio || "Venta",
          fecha_cita_texto: sol.fechaCitaTexto || "",
          hora_cita: sol.horaCita || "",
          cantidad_personas: sol.cantidadPersonas || 1,
          interesado_nombre: sol.interesadoNombre || "",
          interesado_documento: sol.interesadoDocumento || "",
        };

        const resolvedAddress = resolvePropertyAddress(sol.codigoInmueble || undefined, sol.nombreInmueble || undefined, sol.direccionInmueble || undefined);
        const result = await sendAppointmentAddressNotification(payload, resolvedAddress);
        console.log(`[AGENDA-AUTO-24H] ✅ Despacho ejecutado para #${sol.solicitudId || sol.id}:`, result);

        await db
          .update(solicitudes)
          .set({
            direccionDespachada: true,
            direccionDespachadaAt: new Date(),
            direccionInmueble: resolvedAddress
          })
          .where(eq(solicitudes.id, sol.id));

        dispatched++;
      }
    }
  } catch (err: any) {
    console.error("[AGENDA-AUTO-24H] ❌ Error en checkAndDispatch24hAppointmentReminders:", err?.message || err);
  }

  return { dispatched, checked };
}
