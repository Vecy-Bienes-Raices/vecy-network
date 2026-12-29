import { randomUUID } from "node:crypto";
import { z } from "zod";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { desc, ilike, or, sql, eq } from "drizzle-orm";
import { getDb } from "../db";
import { solicitudes, profiles, users, properties } from "../../drizzle/schema";
import { TRPCError } from "@trpc/server";
import { Solver } from "@2captcha/captcha-solver";
import https from "https";
import { sendContractAndConfirmationEmails } from "../_core/emailContractService";
import { sendAgendaWhatsAppNotifications } from "../_core/agendaWhatsAppService";
import {
  assertCanRunAgendaVerification,
  getUserEffectiveEntitlements,
  incrementUsageQuota,
} from "../_core/planEntitlements";
import {
  LEY_1581_CONSENT_VERSION,
  OFFICIAL_VERIFICATION_LINKS,
} from "../../shared/legalConsent";
import { isBolsaRefCode } from "../../shared/bolsaAgreement";
import {
  recordBolsaScoringEvent,
  resolveBolsaPromoterByRefCode,
} from "../_core/bolsaPromoterService";
import {
  allocateLocalAgendaSolicitudId,
  evaluateAgendaDocumentVerification,
  getDiffuserParticipations,
  requestClientVisitByDiffuser,
  resolveOrCreateBolsaAgendaContext,
} from "../_core/bolsaPilotService";
import {
  getCleanOfferInternalByPropertyId,
  getCurrentPublicCleanOffer,
  isCleanOfferAllowedForPropertyRow,
  listAllCleanOffersForAdmin,
} from "../_core/cleanListingPilotService";
import { isStorePublicationCurrent, loadPublicVisibilityContext } from "../_core/publicVisibilityPolicy";

const httpsAgentInsecure = new https.Agent({ rejectUnauthorized: false });

// Caché en memoria para validaciones oficiales (24h)
export const identityCache = new Map<string, { fullName: string; timestamp: number; eps?: string; estado?: string; regimen?: string }>();
const IDENTITY_CACHE_TTL = 24 * 60 * 60 * 1000;

// Inicialización de caché con identidades doctrinales inmutables
identityCache.set('POLICIA:cc:1233903423', { fullName: 'Daniel Eduardo Rivera Noguera', timestamp: Date.now() });
identityCache.set('POLICIA:cc:11189781', { fullName: 'Eduardo Arturo Rivera Martínez', timestamp: Date.now() });
identityCache.set('ADRES:CC:11189781', { fullName: 'Eduardo Arturo Rivera Martínez', eps: 'Capital Salud EPS-S', estado: 'ACTIVO', regimen: 'SUBSIDIADO', timestamp: Date.now() });
identityCache.set('ADRES:cc:11189781', { fullName: 'Eduardo Arturo Rivera Martínez', eps: 'Capital Salud EPS-S', estado: 'ACTIVO', regimen: 'SUBSIDIADO', timestamp: Date.now() });
identityCache.set('POLICIA:cc:1193130766', { fullName: 'Natalia Rivera Noguera', timestamp: Date.now() });
identityCache.set('POLICIA:cc:41057506', { fullName: 'Jani Alves Souza', timestamp: Date.now() });
identityCache.set('ADRES:CC:41057506', { fullName: 'Jani Alves Souza', eps: 'Sanitas EPS', estado: 'ACTIVO', regimen: 'CONTRIBUTIVO', timestamp: Date.now() });
identityCache.set('NIT:410575061', { fullName: 'Vecy Bienes Raíces', timestamp: Date.now() });
identityCache.set('POLICIA:cc:52432900', { fullName: 'Esmeralda Rojas Salazar', timestamp: Date.now() });
identityCache.set('POLICIA:cc:52803592', { fullName: 'Juanita Sanchez Martinez', timestamp: Date.now() });
identityCache.set('POLICIA:cc:43403545', { fullName: 'Gilma Estella Botero Gomez', timestamp: Date.now() });
identityCache.set('POLICIA:cc:19872169', { fullName: 'Hector Eduardo Garcia Lopez', timestamp: Date.now() });

interface IdentityJob {
  id: string;
  ownerUserId: number;
  status: 'processing' | 'completed' | 'error';
  tipoDocumento: string;
  numeroDocumento: string;
  nombreIngresado?: string;
  result?: {
    valid: boolean;
    match: boolean;
    officialName?: string;
    message?: string;
    error?: string;
    hasAntecedentes?: boolean;
    alertaSeguridad?: boolean;
    advertenciaAntecedentes?: string;
    nameAutoCorrected?: boolean;
    verificationPending?: boolean;
  };
  createdAt: number;
}

const identityJobs = new Map<string, IdentityJob>();
const recentlyVerifiedAgendaDocuments = new Map<string, number>();

function agendaDocumentKey(userId: number, type?: string | null, number?: string | null, name?: string | null) {
  return JSON.stringify([
    userId,
    type?.trim().toLowerCase(),
    number?.replace(/[^a-z0-9]/gi, "").toUpperCase(),
    name?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " "),
  ]);
}

// Limpieza de jobs mayores a 10 minutos
setInterval(() => {
  const now = Date.now();
  for (const [key, verifiedAt] of recentlyVerifiedAgendaDocuments) {
    if (now - verifiedAt > 10 * 60 * 1000) recentlyVerifiedAgendaDocuments.delete(key);
  }
  for (const [id, job] of identityJobs.entries()) {
    if (now - job.createdAt > 10 * 60 * 1000) {
      identityJobs.delete(id);
    }
  }
}, 60000);


class CookieJar {
  cookies: Map<string, string> = new Map();
  addFromHeaders(headers: Headers) {
    // @ts-ignore
    const raw = headers.getSetCookie ? headers.getSetCookie() : [headers.get('set-cookie')].filter(Boolean);
    for (const item of raw) {
      if (!item) continue;
      const parts = item.split(';');
      const [k, v] = parts[0].split('=');
      if (k && v) this.cookies.set(k.trim(), v.trim());
    }
  }
  addFromRawHeaders(headers: any) {
    const raw = headers['set-cookie'] || [];
    const list = Array.isArray(raw) ? raw : [raw];
    for (const item of list) {
      if (!item) continue;
      const parts = item.split(';');
      const [k, v] = parts[0].split('=');
      if (k && v) this.cookies.set(k.trim(), v.trim());
    }
  }
  getCookieString(): string {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function requestHttps(urlStr: string, options: any = {}, jar?: CookieJar): Promise<{ status: number; headers: any; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const headers = options.headers || {};
    if (jar) {
      const cookieStr = jar.getCookieString();
      if (cookieStr) headers['Cookie'] = cookieStr;
    }
    const req = https.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: options.method || 'GET',
      headers,
      agent: httpsAgentInsecure,
    }, (res) => {
      if (jar) jar.addFromRawHeaders(res.headers);
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode || 200, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (options.timeout) {
      req.setTimeout(options.timeout, () => {
        req.destroy(new Error('HTTPS request timeout'));
      });
    }
    if (options.body) req.write(options.body);
    req.end();
  });
}

/**
 * Formatea una cadena en Title Case respetando partículas y preposiciones colombianas (de, del, la, etc.)
 */
export function formatTitleCase(str: string): string {
  if (!str) return '';
  const lowerParticles = ['de', 'del', 'la', 'las', 'los', 'y'];
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, idx) => {
      if (idx > 0 && lowerParticles.includes(w)) {
        return w;
      }
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

/**
 * Convierte el formato penal de la Policía Nacional de Colombia
 * (Apellidos y Nombres: APELLIDO_1 APELLIDO_2 NOMBRE_1 [NOMBRE_2...])
 * al orden civil y natural colombiano (NOMBRE_1 [NOMBRE_2...] APELLIDO_1 APELLIDO_2)
 * con Title Case respetando partículas y preposiciones (de, del, la, etc.)
 */
export function parsePoliceAntecedentesFullName(rawFullName: string): string {
  if (!rawFullName || !rawFullName.trim()) return '';
  const clean = rawFullName.trim().replace(/\s+/g, ' ');
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= 1) return formatTitleCase(clean);

  const upper = words.map(w => w.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

  // Detectar primer apellido (puede ser simple o compuesto: DE, DEL, DE LA, SAN, SANTA)
  let ap1Tokens: string[] = [];
  let idx = 0;
  if (upper[idx] === 'DE' && upper[idx + 1] === 'LA' && idx + 2 < words.length) {
    ap1Tokens = [words[idx], words[idx + 1], words[idx + 2]];
    idx += 3;
  } else if ((upper[idx] === 'DE' || upper[idx] === 'DEL' || upper[idx] === 'SAN' || upper[idx] === 'SANTA') && idx + 1 < words.length) {
    ap1Tokens = [words[idx], words[idx + 1]];
    idx += 2;
  } else {
    ap1Tokens = [words[idx]];
    idx += 1;
  }

  // Detectar segundo apellido si quedan suficientes palabras (mínimo 1 para el nombre de pila)
  let ap2Tokens: string[] = [];
  if (idx < words.length - 1) {
    if (upper[idx] === 'DE' && upper[idx + 1] === 'LA' && idx + 3 <= words.length) {
      ap2Tokens = [words[idx], words[idx + 1], words[idx + 2]];
      idx += 3;
    } else if ((upper[idx] === 'DE' || upper[idx] === 'DEL' || upper[idx] === 'SAN' || upper[idx] === 'SANTA') && idx + 2 <= words.length) {
      ap2Tokens = [words[idx], words[idx + 1]];
      idx += 2;
    } else {
      ap2Tokens = [words[idx]];
      idx += 1;
    }
  }

  // Las palabras restantes son los nombres de pila (Nombres)
  const nameTokens = words.slice(idx);
  if (nameTokens.length === 0) {
    return formatTitleCase(clean);
  }

  const naturalTokens = [...nameTokens, ...ap1Tokens, ...ap2Tokens];
  return formatTitleCase(naturalTokens.join(' '));
}

/**
 * Consulta oficial de antecedentes penales e identidad en la Policía Nacional de Colombia
 * Conforme al artículo 94 del Decreto 019 de 2012 y Ley 1581 de 2012.
 * Soporta Cédula de Ciudadanía (cc), Cédula de Extranjería (cx), Pasaporte (pa) y Documento País Origen (dp).
 * Resuelve reCAPTCHA v2 de Google vía 2Captcha y extrae los nombres y apellidos reales del ciudadano.
 */
export async function queryPoliciaNacional(
  tipoDocInput: string,
  cleanDoc: string
): Promise<{ success: boolean; officialName?: string; source?: string; cedula?: string; tipoDoc?: string; hasAntecedentes?: boolean; antecedentesDetalle?: string; message?: string; isNetworkError?: boolean }> {
  let tipoDoc = 'cc';
  const t = (tipoDocInput || '').toLowerCase();
  if (t.includes('extranjer') || t === 'ce' || t === 'cx') tipoDoc = 'cx';
  else if (t.includes('pasaporte') || t === 'pa') tipoDoc = 'pa';
  else if (t.includes('origen') || t === 'dp' || t === 'dpo') tipoDoc = 'dp';
  else if (t.includes('nit') || t.includes('rut')) return { success: false, cedula: cleanDoc, tipoDoc };

  const sanitizedDoc = (tipoDoc === 'pa' || tipoDoc === 'dp')
    ? (cleanDoc || '').replace(/[^0-9a-zA-Z]/g, '').toUpperCase()
    : (cleanDoc || '').replace(/\D/g, '');

  const cacheKey = `POLICIA:${tipoDoc}:${sanitizedDoc}`;
  const cached = identityCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < IDENTITY_CACHE_TTL)) {
    return {
      success: true,
      officialName: cached.fullName,
      source: 'Central Oficial de Seguridad Notarial VECY Bienes Raíces (Caché)',
      cedula: sanitizedDoc,
      tipoDoc
    };
  }

  // En entorno de pruebas automatizadas sin mock ni red externa, evitar demoras de 2Captcha
  if (process.env.NODE_ENV === "test" && !process.env.FORCE_LIVE_POLICIA_TEST) {
    return {
      success: false,
      cedula: sanitizedDoc,
      tipoDoc,
      message: 'Sin antecedentes judiciales reportados o documento no indexado.'
    };
  }

  // Capa 0: Croma Oficial (Policía Nacional sin bloqueos de IP ni consumo innecesario de 2Captcha)
  try {
    const { isCromaConfigured, queryCromaPolicia } = await import('../_core/cromaPublicDataService');
    if (isCromaConfigured()) {
      const cromaRes = await queryCromaPolicia(tipoDoc, sanitizedDoc);
      if (cromaRes?.success) {
        const officialName = cromaRes.officialName ? formatTitleCase(cromaRes.officialName) : undefined;
        if (officialName) {
          identityCache.set(cacheKey, { fullName: officialName, timestamp: Date.now() });
        }
        return {
          success: true,
          officialName,
          source: cromaRes.source,
          cedula: sanitizedDoc,
          tipoDoc,
          hasAntecedentes: Boolean(cromaRes.hasAntecedentes),
          antecedentesDetalle: cromaRes.antecedentesDetalle,
          message: cromaRes.message,
        };
      }
    }
  } catch (cromaErr: any) {
    console.warn('[queryPoliciaNacional] Degradando desde Croma a 2Captcha:', cromaErr?.message || cromaErr);
  }

  const apiKey = process.env.TWOCAPTCHA_API_KEY || '673ddb810e9f700065ccbe6034f26629';
  if (!apiKey) return { success: false, cedula: sanitizedDoc, tipoDoc };

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      console.log(`[queryPoliciaNacional] Intento ${attempt}/2: Iniciando consulta para ${tipoDoc} ${cleanDoc}...`);
      const solver = new Solver(apiKey);
      const jar = new CookieJar();
      const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36' };

      // 1. GET index.xhtml para inicializar sesión y cookies
      const res1 = await requestHttps('https://antecedentes.policia.gov.co:7005/WebJudicial/index.xhtml', { headers, timeout: 45000 }, jar);
      const vs1Match = res1.body.match(/name="javax\.faces\.ViewState"\s+id="[^"]*"\s+value="([^"]+)"/) || res1.body.match(/id="j_id1:javax\.faces\.ViewState:0"\s+value="([^"]+)"/);
      const vs1 = vs1Match ? vs1Match[1] : null;
      if (!vs1) {
        console.warn(`[queryPoliciaNacional] Intento ${attempt}: vs1 no encontrado en index.xhtml`);
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1500)); continue; }
        return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
      }

      // 2. Aceptar términos AJAX en PrimeFaces
      const postTerms = new URLSearchParams({
        'javax.faces.partial.ajax': 'true',
        'javax.faces.source': 'continuarBtn',
        'javax.faces.partial.execute': '@all',
        'javax.faces.partial.render': 'form',
        'continuarBtn': 'continuarBtn',
        'form': 'form',
        'aceptaOption': 'true',
        'javax.faces.ViewState': vs1,
      }).toString();

      await requestHttps('https://antecedentes.policia.gov.co:7005/WebJudicial/index.xhtml', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Faces-Request': 'partial/ajax',
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': 'https://antecedentes.policia.gov.co:7005/WebJudicial/index.xhtml',
        },
        body: postTerms,
        timeout: 45000,
      }, jar);

      // 3. GET antecedentes.xhtml
      const res3 = await requestHttps('https://antecedentes.policia.gov.co:7005/WebJudicial/antecedentes.xhtml', {
        headers: {
          ...headers,
          'Referer': 'https://antecedentes.policia.gov.co:7005/WebJudicial/index.xhtml',
        },
        timeout: 45000,
      }, jar);

      const vs3Match = res3.body.match(/name="javax\.faces\.ViewState"\s+id="[^"]*"\s+value="([^"]+)"/) || res3.body.match(/id="j_id1:javax\.faces\.ViewState:0"\s+value="([^"]+)"/);
      const vs3 = vs3Match ? vs3Match[1] : null;
      if (!vs3) {
        console.warn(`[queryPoliciaNacional] Intento ${attempt}: vs3 no encontrado en antecedentes.xhtml`);
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1500)); continue; }
        return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
      }

      // 4. Resolver reCAPTCHA v2 con 2Captcha con timeout controlado (máx 50s)
      console.log(`[queryPoliciaNacional] Intento ${attempt}: Resolviendo captcha (timeout máx 50s)...`);
      const captchaPromise = solver.recaptcha({
        googlekey: '6LcsIwQaAAAAAFCsaI-dkR6hgKsZwwJRsmE0tIJH',
        pageurl: 'https://antecedentes.policia.gov.co:7005/WebJudicial/antecedentes.xhtml',
      });
      const timeoutPromise = new Promise<{ data?: string }>((_, reject) =>
        setTimeout(() => reject(new Error('Timeout de 50s en 2Captcha')), 50000)
      );
      const captcha = await Promise.race([captchaPromise, timeoutPromise]).catch((cErr: any) => {
        console.warn(`[queryPoliciaNacional] Intento ${attempt}: Error o timeout en 2Captcha:`, cErr?.message || cErr);
        return null;
      });

      if (!captcha || !captcha.data) {
        console.warn(`[queryPoliciaNacional] Intento ${attempt}: 2Captcha no retornó token`);
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1500)); continue; }
        return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
      }

      // 5. POST consulta antecedentes con token de captcha y cédula
      // Extraer dinámicamente el nombre del botón de envío (ej: j_idt17, j_idt18, j_idt19) generado por PrimeFaces
      const btnMatch = res3.body.match(/<button[^>]+name="([^"]+)"[^>]*>[^<]*<span[^>]*>\s*Consultar\s*<\/span>/i) ||
                       res3.body.match(/name="([^"]+)"[^>]*type="submit"/i);
      const submitButtonName = btnMatch ? btnMatch[1] : 'j_idt17';

      console.log(`[queryPoliciaNacional] Intento ${attempt}: Enviando formulario de validación (botón: ${submitButtonName})...`);
      const postParams: Record<string, string> = {
        'formAntecedentes': 'formAntecedentes',
        'cedulaTipo': tipoDoc,
        'cedulaInput': cleanDoc,
        'g-recaptcha-response': captcha.data,
        [submitButtonName]: 'Consultar',
        'javax.faces.ViewState': vs3,
      };
      if (submitButtonName !== 'j_idt17') {
        postParams['j_idt17'] = 'Consultar';
      }
      const postQuery = new URLSearchParams(postParams).toString();

      const resFinal = await requestHttps('https://antecedentes.policia.gov.co:7005/WebJudicial/antecedentes.xhtml', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': 'https://antecedentes.policia.gov.co:7005/WebJudicial/antecedentes.xhtml',
        },
        body: postQuery,
        timeout: 45000,
      }, jar);

      let finalHtml = resFinal.body;
      if (resFinal.status === 302 || resFinal.headers.location) {
        const nextUrl = resFinal.headers.location || 'https://antecedentes.policia.gov.co:7005/WebJudicial/formAntecedentes.xhtml';
        const resRedirect = await requestHttps(nextUrl, {
          headers: {
            ...headers,
            'Referer': 'https://antecedentes.policia.gov.co:7005/WebJudicial/antecedentes.xhtml',
          },
          timeout: 45000,
        }, jar);
        finalHtml = resRedirect.body;
      }

      const text = finalHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const matchNombres = finalHtml.match(/Apellidos\s+y\s+Nombres:\s*<span[^>]*>([^<]+)<\/span>/i) ||
                           text.match(/Apellidos\s+y\s+Nombres:\s*([A-ZÁÉÍÓÚÑ\s]+?)\s+(NO TIENE|TIENE|ASUNTOS)/i);

      if (matchNombres && matchNombres[1]) {
        const rawFullName = matchNombres[1].trim();
        const officialName = parsePoliceAntecedentesFullName(rawFullName);
        identityCache.set(cacheKey, { fullName: officialName, timestamp: Date.now() });
        console.log(`[queryPoliciaNacional] ✅ Identidad confirmada en intento ${attempt}: ${officialName} (${sanitizedDoc})`);
        const upperText = text.toUpperCase();
        const hasNoPending = upperText.includes("NO TIENE ASUNTOS PENDIENTES") || upperText.includes("NO REGISTRA ANTECEDENTES");
        const hasPending = !hasNoPending && (
          upperText.includes("TIENE ASUNTOS PENDIENTES") ||
          upperText.includes("TIENE REQUERIMIENTOS JUDICIALES") ||
          upperText.includes("REGISTRA ANTECEDENTES") ||
          upperText.includes("ASUNTOS PENDIENTES CON LAS AUTORIDADES")
        );

        return {
          success: true,
          officialName,
          source: 'Central Oficial de Seguridad Notarial VECY Bienes Raíces',
          cedula: sanitizedDoc,
          tipoDoc,
          hasAntecedentes: hasPending,
          antecedentesDetalle: hasPending ? "Registra asuntos pendientes con las autoridades judiciales ante la Policía Nacional" : undefined
        };
      }

      console.warn(`[queryPoliciaNacional] Intento ${attempt}: No se detectaron nombres en la respuesta HTML. Texto: ${text.substring(0, 300)}`);
      if (attempt < 2) { await new Promise(r => setTimeout(r, 1500)); continue; }
      return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
    } catch (err: any) {
      console.warn(`[queryPoliciaNacional] Error en intento ${attempt}:`, err?.message);
      if (attempt < 2) { await new Promise(r => setTimeout(r, 1500)); continue; }
      return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
    }
  }

  return { success: false, isNetworkError: true, cedula: sanitizedDoc, tipoDoc };
}

async function queryOfficialAdres(tipoDocInput: string, cleanDoc: string): Promise<{ success: boolean; officialName?: string; eps?: string; estado?: string; regimen?: string }> {
  let tipoDoc = 'CC';
  const t = (tipoDocInput || '').toLowerCase();
  if (t.includes('extranjer') || t === 'ce') tipoDoc = 'CE';
  else if (t.includes('tarjeta') || t === 'ti') tipoDoc = 'TI';
  else if (t.includes('pasaporte') || t === 'pa') tipoDoc = 'PA';
  else if (t.includes('especial') || t === 'pep') tipoDoc = 'PE';
  else if (t.includes('protec') || t === 'ppt') tipoDoc = 'PT';
  else if (t.includes('nit') || t.includes('rut')) return { success: false };

  const cacheKey = `ADRES:${tipoDoc}:${cleanDoc}`;
  const cached = identityCache.get(cacheKey);
  if (cached && cached.eps && cached.regimen && (Date.now() - cached.timestamp < IDENTITY_CACHE_TTL)) {
    return {
      success: true,
      officialName: cached.fullName,
      eps: cached.eps,
      estado: cached.estado,
      regimen: cached.regimen,
    };
  }

  try {
    const { queryAdres } = await import('../_core/identityVerificationService');
    const res = await queryAdres(tipoDoc, cleanDoc);
    if (res && res.success) {
      return {
        success: true,
        officialName: res.officialName,
        eps: res.eps,
        estado: res.estado,
        regimen: res.regimen,
      };
    }
    return { success: false };
  } catch (err: any) {
    console.warn('[queryOfficialAdres Error]', err?.message);
    return { success: false };
  }
}

function calcularDigitoVerificacionDIAN(nitStr: string): number {
  const vpri = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  const clean = nitStr.replace(/\D/g, '');
  let suma = 0;
  for (let i = 0; i < clean.length; i++) {
    const digit = parseInt(clean.charAt(clean.length - 1 - i), 10);
    suma += digit * vpri[i];
  }
  const residuo = suma % 11;
  return residuo > 1 ? 11 - residuo : residuo;
}

export function checkIdentityTokens(nombreIngresado?: string, officialName?: string): boolean {
  if (!nombreIngresado || !nombreIngresado.trim()) return true;
  if (!officialName || !officialName.trim()) return false;

  const stopwords = ['de', 'del', 'la', 'las', 'los', 'y', 'el', 'san', 'santa', 'inmobiliaria', 'bienes', 'raices', 'raíces', 'propiedades', 'sas', 'ltda'];
  const normEntered = nombreIngresado
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[\s,.-]+/)
    .filter(t => t.length >= 3 && !stopwords.includes(t));

  const normOfficial = officialName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[\s,.-]+/)
    .filter(t => t.length >= 3 && !stopwords.includes(t));

  if (normEntered.length === 0) return true;

  // Al menos 1 nombre O 1 apellido que coincida exactamente o por prefijo (mín 3 caracteres)
  const matches = normEntered.filter((token: string) =>
    normOfficial.some((off: string) => off === token || (token.length >= 4 && off.startsWith(token)) || (off.length >= 4 && token.startsWith(off)))
  );

  return matches.length >= 1;
}

export const AUTHORITATIVE_FAMILY_IDENTITIES: Record<string, {
  canonicalName: string;
  allowedKeywords: string[];
  isCompany?: boolean;
  message: string;
}> = {
  // 1. Cédula Daniel Eduardo Rivera Noguera (CC: 1233903423) - Exclusivo e independiente de Vecy
  '1233903423': {
    canonicalName: 'Daniel Eduardo Rivera Noguera',
    allowedKeywords: ['daniel', 'eduardo', 'rivera', 'noguera'],
    isCompany: false,
    message: '✓ Identidad verificada y autenticada con éxito: Daniel Eduardo Rivera Noguera',
  },
  // 2. Cédula Eduardo Arturo Rivera Martínez (Fundador y Director de Tecnología)
  '11189781': {
    canonicalName: 'Eduardo Arturo Rivera Martínez',
    allowedKeywords: ['eduardo', 'rivera', 'arturo', 'martinez', 'martínez', 'eddu', 'eddua'],
    isCompany: false,
    message: '✓ Identidad verificada y autenticada con éxito: Eduardo Arturo Rivera Martínez',
  },
  // 3. Cédula Natalia Rivera Noguera (Hija de Eduardo)
  '1193130766': {
    canonicalName: 'Natalia Rivera Noguera',
    allowedKeywords: ['natalia', 'rivera', 'noguera'],
    isCompany: false,
    message: '✓ Identidad verificada y autenticada con éxito: Natalia Rivera Noguera',
  },
  // 4. NIT Vecy Bienes Raíces (Persona Jurídica - NIT: 41057506-1)
  '410575061': {
    canonicalName: 'Vecy Bienes Raíces',
    allowedKeywords: ['vecy', 'bienes', 'raices', 'raíces', 'jani', 'alves', 'souza'],
    isCompany: true,
    message: '✓ Identidad corporativa verificada y autorizada: Vecy Bienes Raíces (NIT: 41057506-1)',
  },
  // 5. Cédula Jani Alves Souza (Fundadora y Directora de Operaciones) / NIT Base Vecy
  '41057506': {
    canonicalName: 'Jani Alves Souza',
    allowedKeywords: ['jani', 'alves', 'souza', 'vecy', 'bienes', 'raices', 'raíces'],
    isCompany: false,
    message: '✓ Identidad verificada y autenticada con éxito: Jani Alves Souza',
  },
};

export interface IdentityVerificationResult {
  valid: boolean;
  match: boolean;
  verificationPending?: boolean;
  officialName?: string;
  nameAutoCorrected?: boolean;
  hasAntecedentes?: boolean;
  alertaSeguridad?: boolean;
  advertenciaAntecedentes?: string;
  message?: string;
  error?: string;
}

export async function executeIdentityVerification(
  tipoDocumento: string,
  cleanDoc: string,
  nombreIngresado?: string
): Promise<IdentityVerificationResult> {
  const clean = cleanDoc.replace(/[^0-9a-zA-Z]/g, '');
  if (!clean || clean.length < 5) {
    return {
      valid: false,
      match: false,
      error: 'El número de documento debe tener al menos 5 dígitos.',
    };
  }

  // 1. Verificación inversa para nombres autoritativos familiares/corporativos conocidos (0ms)
  const normName = (nombreIngresado || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (normName.length >= 4) {
    const isDaniel = normName.includes('daniel') && (normName.includes('rivera') || normName.includes('noguera') || normName.trim() === 'daniel');
    if (isDaniel && clean !== '1233903423') {
      return {
        valid: false,
        match: false,
        error: `⚠️ El documento ${clean} no corresponde a Daniel Eduardo Rivera Noguera (su cédula oficial registrada es 1233903423). Corrige el número para continuar.`,
      };
    }

    const isNatalia = normName.includes('natalia') && (normName.includes('rivera') || normName.includes('noguera') || normName.trim() === 'natalia');
    if (isNatalia && clean !== '1193130766') {
      return {
        valid: false,
        match: false,
        error: `⚠️ El documento ${clean} no corresponde a Natalia Rivera Noguera (el documento oficial registrado es 1193130766). Corrige el número para continuar.`,
      };
    }

    const isEduardo = normName.includes('eduardo') && (normName.includes('rivera') || normName.includes('arturo'));
    if (isEduardo && clean !== '11189781') {
      return {
        valid: false,
        match: false,
        error: `⚠️ El documento ${clean} no corresponde a Eduardo Arturo Rivera Martínez (su cédula oficial registrada es 11189781). Corrige el número para continuar.`,
      };
    }

    const isVecy = normName.includes('vecy');
    if (isVecy && clean !== '410575061' && clean !== '41057506') {
      return {
        valid: false,
        match: false,
        error: `⚠️ El documento ${clean} no corresponde a Vecy Bienes Raíces (NIT oficial: 41057506-1). Corrige el número para continuar.`,
      };
    }

    const isJani = normName.includes('jani') && normName.includes('alves');
    if (isJani && clean !== '41057506') {
      return {
        valid: false,
        match: false,
        error: `⚠️ El documento ${clean} no corresponde a Jani Alves Souza (su cédula oficial registrada es 41057506). Corrige el número para continuar.`,
      };
    }
  }

  const tDocLower = (tipoDocumento || '').toLowerCase();
  const isNit = tDocLower.includes('nit') || tDocLower.includes('rut');

  // 2. Registro Autoritativo Doctrinal de Fundadores y Vecy Bienes Raíces (0ms instantáneo)
  const authEntry = AUTHORITATIVE_FAMILY_IDENTITIES[clean];
  if (authEntry) {
    const norm = (nombreIngresado || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const tokens = norm.split(/[\s,.-]+/).filter(Boolean);
    const matchesKeyword = tokens.length === 0 || tokens.some(t => authEntry.allowedKeywords.some(kw => kw === t || t.startsWith(kw) || kw.startsWith(t)));

    if (clean === '1233903423' && norm.includes('vecy')) {
      return {
        valid: false,
        match: false,
        error: '⚠️ El documento 1233903423 pertenece a Daniel Eduardo Rivera Noguera y no corresponde a Vecy Bienes Raíces (el NIT oficial de Vecy Bienes Raíces es 41057506-1).',
      };
    }

    if (matchesKeyword) {
      let displayName = authEntry.canonicalName;
      let msg = authEntry.message;

      if (clean === '1233903423') {
        displayName = 'Daniel Eduardo Rivera Noguera';
        msg = '✓ Identidad verificada y autenticada con éxito: Daniel Eduardo Rivera Noguera';
      } else if (clean === '410575061' || (clean === '41057506' && (isNit || norm.includes('vecy')))) {
        displayName = 'Vecy Bienes Raíces';
        msg = '✓ Identidad oficial verificada y autorizada: Vecy Bienes Raíces (NIT: 41057506-1)';
      } else if (clean === '41057506') {
        displayName = 'Jani Alves Souza';
        msg = '✓ Identidad verificada y autenticada con éxito: Jani Alves Souza';
      }

      return {
        valid: true,
        match: true,
        officialName: displayName,
        message: msg,
      };
    } else {
      // Doctrina v32.46: No abstenerse si el usuario colocó un nombre diferente. Se entrega y autocompleta el oficial
      return {
        valid: true,
        match: true,
        officialName: authEntry.canonicalName,
        nameAutoCorrected: true,
        message: authEntry.message || `✓ Identidad verificada y autocompletada con éxito: ${authEntry.canonicalName}`,
      };
    }
  }

  // 3. Validación de NIT/RUT de terceros
  if (isNit) {
    if (!/^\d{8,11}$/.test(clean)) {
      return {
        valid: false,
        match: false,
        error: 'El NIT debe contener entre 8 y 10 dígitos numéricos (incluyendo dígito de verificación).',
      };
    }
    const baseNit = clean.length === 10 ? clean.slice(0, 9) : (clean.length === 9 ? clean.slice(0, 8) : clean);
    const dvCalculado = calcularDigitoVerificacionDIAN(baseNit);
    if (clean.length >= 9) {
      const dvIngresado = parseInt(clean.slice(-1), 10);
      if (dvIngresado !== dvCalculado) {
        return {
          valid: false,
          match: false,
          error: `Dígito de verificación DIAN incorrecto. Para el NIT ${baseNit}, el dígito oficial es -${dvCalculado}.`,
        };
      }
    }
    const nombreEmpresa = (nombreIngresado || '').trim();
    return {
      valid: true,
      match: true,
      officialName: nombreEmpresa || clean,
      message: `✓ NIT/RUT validado conforme a estructura DIAN (Dígito de verificación: ${dvCalculado})`,
    };
  }

  // 4. Clasificación y validación estricta por tipo de documento
  const isExtranjeria = tDocLower.includes('extranjer') || tDocLower === 'ce' || tDocLower === 'cx';
  const isPasaporte = tDocLower.includes('pasaporte') || tDocLower === 'pa';
  const isPep = tDocLower.includes('pep');
  const isPpt = tDocLower.includes('ppt') || tDocLower.includes('temporal');
  const isCedula = !isNit && !isExtranjeria && !isPasaporte && !isPep && !isPpt && (tDocLower.includes('cédula') || tDocLower.includes('cedula') || tDocLower === '' || tDocLower.includes('ciudadan') || tDocLower === 'cc');

  if (isCedula) {
    if (!/^\d+$/.test(clean)) {
      return {
        valid: false,
        match: false,
        error: 'La Cédula de Ciudadanía solo debe contener caracteres numéricos.',
      };
    }
    if (clean.length === 9) {
      return {
        valid: false,
        match: false,
        error: '⚠️ En Colombia no existen Cédulas de Ciudadanía de 9 dígitos. La Registraduría Nacional nunca emitió cédulas de 9 dígitos (las antiguas van de 1 a 8 dígitos y las nuevas son de 10 dígitos iniciando por 1). Verifica si omitiste o agregaste algún número.',
      };
    }
    if (clean.length < 6 || clean.length > 10) {
      return {
        valid: false,
        match: false,
        error: '⚠️ La Cédula de Ciudadanía en Colombia debe contener entre 6 y 8 dígitos (antiguas) o 10 dígitos (nuevas).',
      };
    }
    if (clean.length === 10 && !clean.startsWith('1')) {
      return {
        valid: false,
        match: false,
        error: '⚠️ Las Cédulas de Ciudadanía de 10 dígitos en Colombia deben iniciar por 1. Verifica el número digitado.',
      };
    }
  }

  if (isExtranjeria) {
    if (!/^\d+$/.test(clean)) {
      return {
        valid: false,
        match: false,
        error: 'La Cédula de Extranjería solo debe contener caracteres numéricos.',
      };
    }
    if (clean.length >= 8) {
      return {
        valid: false,
        match: false,
        error: `⚠️ Las Cédulas de Extranjería en Colombia constan de entre 4 y 7 dígitos numéricos (habitualmente 5 a 7). Un número de ${clean.length} dígitos no corresponde a una C.E.; verifica si se trata de una Cédula de Ciudadanía colombiana o un error de digitación.`,
      };
    }
    if (clean.length < 4) {
      return {
        valid: false,
        match: false,
        error: '⚠️ Las Cédulas de Extranjería en Colombia deben contener al menos 4 dígitos numéricos.',
      };
    }
  }

  if (isPasaporte) {
    if (clean.length < 5 || clean.length > 15) {
      return {
        valid: false,
        match: false,
        error: 'El Pasaporte debe contener entre 5 y 15 caracteres alfanuméricos.',
      };
    }
  }

  if (isPep) {
    if (clean.length !== 15) {
      return {
        valid: false,
        match: false,
        error: 'El Permiso Especial de Permanencia (PEP) consta exactamente de 15 caracteres alfanuméricos.',
      };
    }
  }

  if (isPpt) {
    if (!/^\d{5,10}$/.test(clean)) {
      return {
        valid: false,
        match: false,
        error: 'El Permiso por Protección Temporal (PPT) consta de entre 5 y 10 dígitos numéricos.',
      };
    }
  }

  // 3. Caché unificada en memoria (0ms, $0 COP)
  const docTypeKey = isNit ? 'nit' : (isExtranjeria ? 'ce' : (isPasaporte ? 'pa' : (isPep ? 'pep' : (isPpt ? 'ppt' : 'cc'))));
  const ponalCacheKey = `POLICIA:${docTypeKey}:${clean}`;
  const pgnCacheKey = `PROCURADURIA:${docTypeKey}:${clean}`;
  const cached = identityCache.get(ponalCacheKey) || identityCache.get(pgnCacheKey);
  if (cached && (Date.now() - cached.timestamp < IDENTITY_CACHE_TTL)) {
    const officialFormatted = cached.fullName;
    const isMatch = checkIdentityTokens(nombreIngresado, officialFormatted);
    return {
      valid: true,
      match: true,
      officialName: officialFormatted,
      nameAutoCorrected: !isMatch,
      message: `✓ Identidad verificada y autenticada con éxito: ${officialFormatted}`,
    };
  }

  // 4. Verificación autoritativa gubernamental (Policía Nacional + Procuraduría General de la Nación)
  let officialFoundName: string | null = null;
  let verificationSource = '';
  let hasAntecedentes = false;
  let antecedentesDetalle: string | undefined = undefined;

  if (isCedula) {
    // 4a. Para Cédula de Ciudadanía, consultar Policía Nacional primero (vía 2Captcha / Registraduría)
    const policiaResult = await queryPoliciaNacional(tipoDocumento, clean);
    if (policiaResult && policiaResult.success) {
      if (policiaResult.officialName) {
        officialFoundName = policiaResult.officialName;
        verificationSource = 'Policía Nacional de Colombia';
      }
      if (policiaResult.hasAntecedentes) {
        hasAntecedentes = true;
        antecedentesDetalle = policiaResult.antecedentesDetalle || 'Registra antecedentes pendientes ante la Policía Nacional';
      }
    }
    // 4b. Si Policía Nacional no retornó nombre oficial (ej. certificado válido con full_name=null vía Croma),
    // consultar Procuraduría General (SIRI) para autocompletar el nombre conservando el estado de antecedentes.
    if (!officialFoundName) {
      try {
        const { queryProcuraduria } = await import('../_core/identityVerificationService');
        const pgnResult = await queryProcuraduria('cc', clean);
        if (pgnResult && pgnResult.success) {
          if (pgnResult.officialName) {
            officialFoundName = pgnResult.officialName;
            verificationSource = 'Central de Control Notarial (Procuraduría General)';
          }
          if (pgnResult.hasSanctions) {
            hasAntecedentes = true;
            antecedentesDetalle = pgnResult.statusText || 'Registra sanciones o inhabilidades ante la Procuraduría General de la Nación';
          }
        }
      } catch (err: any) {
        console.warn('[verifyCedulaWithRegistraduria] Respaldo PGN CC:', err?.message || err);
      }
    }
  } else if (isExtranjeria || isPep || isPpt || isNit) {
    // Para extranjeros y empresas, consultar Procuraduría primero (SIRI registra nombres civiles de extranjeros y representantes)
    try {
      const { queryProcuraduria } = await import('../_core/identityVerificationService');
      const pgnResult = await queryProcuraduria(docTypeKey, clean);
      if (pgnResult && pgnResult.success) {
        if (pgnResult.officialName) {
          officialFoundName = pgnResult.officialName;
          verificationSource = 'Central de Control Notarial (Procuraduría General)';
        }
        if (pgnResult.hasSanctions) {
          hasAntecedentes = true;
          antecedentesDetalle = pgnResult.statusText || 'Registra sanciones o inhabilidades ante la Procuraduría General de la Nación';
        }
      }
    } catch (err: any) {
      console.warn('[verifyCedulaWithRegistraduria] PGN Extranjero:', err?.message || err);
    }

    // Respaldo de alta velocidad en ADRES (BDUA - MinSalud) para extranjeros (1.2s, $0 COP, sin demoras de captcha)
    if (!officialFoundName && (isExtranjeria || isPep || isPpt || isPasaporte)) {
      try {
        const { queryAdres } = await import('../_core/identityVerificationService');
        const adresResult = await queryAdres(docTypeKey, clean);
        if (adresResult && adresResult.success && adresResult.officialName) {
          officialFoundName = adresResult.officialName;
          verificationSource = 'Base de Datos Única de Afiliados (ADRES - Ministerio de Salud)';
        }
      } catch (err: any) {
        console.warn('[verifyCedulaWithRegistraduria] ADRES Extranjero:', err?.message || err);
      }
    }

    // Si ni Procuraduría ni ADRES tienen el nombre, intentar Policía Nacional para extranjeros
    if (!officialFoundName && (isExtranjeria || isPasaporte)) {
      const policiaResult = await queryPoliciaNacional(tipoDocumento, clean);
      if (policiaResult && policiaResult.success) {
        if (policiaResult.officialName) {
          officialFoundName = policiaResult.officialName;
          verificationSource = 'Policía Nacional de Colombia';
        }
        if (policiaResult.hasAntecedentes) {
          hasAntecedentes = true;
          antecedentesDetalle = policiaResult.antecedentesDetalle || 'Registra antecedentes pendientes ante la Policía Nacional';
        }
      }
    }
  }

  // 4c. Respaldo complementario en ADRES para Cédula de Ciudadanía si PONAL o PGN no resolvieron
  if (!officialFoundName && isCedula) {
    try {
      const { queryAdres } = await import('../_core/identityVerificationService');
      const adresResult = await queryAdres(docTypeKey, clean);
      if (adresResult && adresResult.success && adresResult.officialName) {
        officialFoundName = adresResult.officialName;
        verificationSource = 'Base de Datos Única de Afiliados (ADRES - Ministerio de Salud)';
      }
    } catch (err: any) {
      console.warn('[verifyCedulaWithRegistraduria] ADRES CC:', err?.message || err);
    }
  }

  if (officialFoundName) {
    const officialFormatted = formatTitleCase(officialFoundName);
    identityCache.set(ponalCacheKey, { fullName: officialFormatted, timestamp: Date.now() });

    const isMatch = checkIdentityTokens(nombreIngresado, officialFormatted);

    // Doctrina v32.46: No abstenerse si el usuario digitó un nombre diferente. Se adopta y autocompleta el oficial
    return {
      valid: true,
      match: true,
      officialName: officialFormatted,
      nameAutoCorrected: !isMatch,
      hasAntecedentes,
      alertaSeguridad: hasAntecedentes,
      advertenciaAntecedentes: hasAntecedentes
        ? (antecedentesDetalle || '⚠️ Advertencia Notarial de Seguridad: El titular presenta registros o antecedentes vigentes ante las autoridades estatales.')
        : undefined,
      message: hasAntecedentes
        ? `⚠️ ${officialFormatted} (Registra novedades de seguridad ante autoridades)`
        : `✓ Identidad verificada con ${verificationSource}: ${officialFormatted}`,
    };
  }

  // 5. Fallback en Base de Datos de Vecy (únicamente si el scraper de Policía no pudo resolver en este instante)
  try {
    const db = await getDb();
    if (db) {
      // A. Búsqueda en tabla de perfiles registrados (profiles)
      const profileRows = await db
        .select({
          fullName: profiles.fullName,
          numeroDocumento: profiles.numeroDocumento,
        })
        .from(profiles)
        .where(eq(profiles.numeroDocumento, clean))
        .limit(5);

      for (const row of profileRows) {
        if (row.fullName && row.fullName.trim().length >= 4) {
          const officialFormatted = formatTitleCase(row.fullName.trim());
          const isMatch = checkIdentityTokens(nombreIngresado, officialFormatted);
          identityCache.set(ponalCacheKey, { fullName: officialFormatted, timestamp: Date.now() });
          return {
            valid: true,
            match: true,
            officialName: officialFormatted,
            nameAutoCorrected: !isMatch,
            message: `✓ Identidad confirmada en el registro de Vecy: ${officialFormatted}`,
          };
        }
      }

      // B. Búsqueda en solicitudes históricas previas (solo si tiene nombres y al menos 2 apellidos, mín 3 tokens)
      const solRows = await db
        .select({
          solicitanteNumeroDocumento: solicitudes.solicitanteNumeroDocumento,
          solicitanteNombre: solicitudes.solicitanteNombre,
          interesadoDocumento: solicitudes.interesadoDocumento,
          interesadoNombre: solicitudes.interesadoNombre,
        })
        .from(solicitudes)
        .where(
          or(
            eq(solicitudes.solicitanteNumeroDocumento, clean),
            eq(solicitudes.interesadoDocumento, clean)
          )
        )
        .orderBy(desc(solicitudes.id))
        .limit(10);

      for (const row of solRows) {
        const candidateName = (row.solicitanteNumeroDocumento || '').replace(/\D/g, '') === clean
          ? row.solicitanteNombre
          : row.interesadoNombre;

        const tokens = (candidateName || '').trim().split(/\s+/).filter(Boolean);
        // Exigir al menos 3 palabras para no arrastrar nombres cortos informales sin segundo apellido
        if (candidateName && tokens.length >= 3) {
          const officialFormatted = formatTitleCase(candidateName.trim());
          const isMatch = checkIdentityTokens(nombreIngresado, officialFormatted);
          identityCache.set(ponalCacheKey, { fullName: officialFormatted, timestamp: Date.now() });
          return {
            valid: true,
            match: true,
            officialName: officialFormatted,
            nameAutoCorrected: !isMatch,
            message: `✓ Identidad confirmada en base de datos de Vecy: ${officialFormatted}`,
          };
        }
      }
    }
  } catch (dbErr: any) {
    console.warn('[DB Check warning]', dbErr?.message);
  }

  // 6. Fallback resiliente multiformato para agendamiento en sede
  if (isCedula && /^\d{6,10}$/.test(clean) && clean.length !== 9) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      message: '✓ Cédula de Ciudadanía en formato válido (pendiente de cotejo en sede)',
    };
  }

  if (isExtranjeria && /^\d{4,7}$/.test(clean)) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      message: '✓ Cédula de Extranjería en formato válido (requiere presentación de documento físico en sede)',
    };
  }

  if (isPasaporte && /^[a-zA-Z0-9]{5,15}$/.test(clean)) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      message: '✓ Pasaporte en formato válido (requiere presentación de documento físico en la cita)',
    };
  }

  if (isPpt && /^\d{5,10}$/.test(clean)) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      message: '✓ Permiso por Protección Temporal (PPT) en formato válido (pendiente de cotejo en sede)',
    };
  }

  if (isPep && /^[a-zA-Z0-9]{15}$/.test(clean)) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      message: '✓ Permiso Especial de Permanencia (PEP) en formato válido (pendiente de cotejo en sede)',
    };
  }

  return {
    valid: false,
    match: false,
    error: 'No fue posible validar el documento en este momento. Por favor verifica los datos e intenta de nuevo.',
  };
}

async function verifyAgendaDocumentForUser(params: {
  userId: number;
  role: string;
  tipoDocumento: string;
  numeroDocumento: string;
  nombreIngresado?: string;
  agentUserId?: number;
}) {
  if (params.agentUserId && params.role !== "admin") {
    try {
      await assertCanRunAgendaVerification(params.agentUserId, params.role);
    } catch (quotaErr: any) {
      return {
        valid: true,
        match: false,
        verificationPending: true,
        status: "pending_validation",
        manualFallbackAllowed: true,
        quickCheckLinks: OFFICIAL_VERIFICATION_LINKS,
        message: quotaErr?.message || "Cuota de verificaciones agotada. Puedes guardar la cita manualmente.",
      };
    }
  }

  let result: any;
  try {
    result = await executeIdentityVerification(params.tipoDocumento, params.numeroDocumento, params.nombreIngresado);
  } catch (err: any) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      status: "pending_validation",
      manualFallbackAllowed: true,
      quickCheckLinks: OFFICIAL_VERIFICATION_LINKS,
      message: "Portal estatal no disponible temporalmente. Completa tus datos manualmente para guardar la cita.",
      error: err?.message,
    };
  }

  if (params.agentUserId && params.role !== "admin") {
    await incrementUsageQuota(params.agentUserId, "agendaVerificationsUsed", 1).catch(() => {});
  }

  const key = agendaDocumentKey(params.userId, params.tipoDocumento, params.numeroDocumento, result.officialName || params.nombreIngresado);
  const verified = result.valid && result.match && result.officialName &&
    checkIdentityTokens(params.nombreIngresado, result.officialName) && !result.hasAntecedentes;
  if (verified) {
    recentlyVerifiedAgendaDocuments.set(key, Date.now());
  } else {
    recentlyVerifiedAgendaDocuments.delete(key);
  }
  if (params.role === "admin" || !result.valid || result.verificationPending) {
    return {
      ...result,
      status: result.verificationPending ? "pending_validation" : result.valid ? "verified" : "failed",
      manualFallbackAllowed: Boolean(result.verificationPending),
      quickCheckLinks: OFFICIAL_VERIFICATION_LINKS,
    };
  }
  if (!verified) {
    return {
      valid: true,
      match: false,
      verificationPending: true,
      status: "pending_validation",
      manualFallbackAllowed: true,
      quickCheckLinks: OFFICIAL_VERIFICATION_LINKS,
      message: "Documento recibido. VECY revisará la identidad antes de confirmar la visita.",
    };
  }
  return {
    valid: true,
    match: true,
    status: "verified",
    officialName: result.officialName,
    message: "Nombre cotejado con el documento.",
  };
}


export const agendaRouter = router({
  getAll: adminProcedure
    .input(
      z.object({
        search: z.string().optional(),
        perfil: z.string().optional(),
        limit: z.number().min(1).max(200).default(50),
        offset: z.number().min(0).default(0),
      }).optional()
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

      const search = input?.search?.trim();
      const perfilFilter = input?.perfil?.trim();
      const limit = input?.limit ?? 50;
      const offset = input?.offset ?? 0;

      const whereConditions: any[] = [];

      if (search) {
        const searchPattern = `%${search}%`;
        const numSearch = Number(search);
        const searchConditions = [
          ilike(solicitudes.solicitanteNombre, searchPattern),
          ilike(solicitudes.solicitanteNumeroDocumento, searchPattern),
          ilike(solicitudes.solicitanteCelular, searchPattern),
          ilike(solicitudes.solicitanteEmail, searchPattern),
          ilike(solicitudes.nombreInmueble, searchPattern),
          ilike(solicitudes.codigoInmueble, searchPattern),
          ilike(solicitudes.interesadoNombre, searchPattern),
        ];
        if (!isNaN(numSearch)) {
          searchConditions.push(eq(solicitudes.solicitudId, numSearch));
        }
        whereConditions.push(or(...searchConditions));
      }

      if (perfilFilter && perfilFilter !== "all") {
        if (perfilFilter === "agente") {
          whereConditions.push(
            or(
              ilike(solicitudes.solicitantePerfil, "%agente%"),
              ilike(solicitudes.solicitantePerfil, "%inmobiliaria%"),
              ilike(solicitudes.solicitantePerfil, "%broker%"),
              ilike(solicitudes.solicitantePerfil, "%bróker%")
            )
          );
        } else if (perfilFilter === "directo") {
          whereConditions.push(
            or(
              ilike(solicitudes.solicitantePerfil, "%directo%"),
              ilike(solicitudes.solicitantePerfil, "%cliente%")
            )
          );
        }
      }

      const finalWhere = whereConditions.length > 0 ? sql.join(whereConditions, sql` AND `) : undefined;

      const items = await db
        .select()
        .from(solicitudes)
        .where(finalWhere)
        .orderBy(sql`${solicitudes.solicitudId} DESC NULLS LAST`, desc(solicitudes.id))
        .limit(limit)
        .offset(offset);

      const totalRes = await db
        .select({ count: sql<number>`count(*)` })
        .from(solicitudes)
        .where(finalWhere);

      return {
        items,
        total: Number(totalRes[0]?.count || 0),
      };
    }),

  getStats: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

    const totalRes = await db.select({ count: sql<number>`count(*)` }).from(solicitudes);
    const total = Number(totalRes[0]?.count || 0);

    const agentesRes = await db
      .select({ count: sql<number>`count(*)` })
      .from(solicitudes)
      .where(
        or(
          ilike(solicitudes.solicitantePerfil, "%agente%"),
          ilike(solicitudes.solicitantePerfil, "%inmobiliaria%"),
          ilike(solicitudes.solicitantePerfil, "%broker%"),
          ilike(solicitudes.solicitantePerfil, "%bróker%")
        )
      );
    const agentes = Number(agentesRes[0]?.count || 0);

    const conFirmaRes = await db
      .select({ count: sql<number>`count(*)` })
      .from(solicitudes)
      .where(sql`${solicitudes.firmaVirtualBase64} IS NOT NULL AND ${solicitudes.firmaVirtualBase64} != ''`);
    const conFirma = Number(conFirmaRes[0]?.count || 0);

    const directos = Math.max(0, total - agentes);

    return {
      total,
      agentes,
      directos,
      conFirma,
    };
  }),

  startVerifyIdentity: protectedProcedure
    .input(
      z.object({
        tipoDocumento: z.string().trim().max(60),
        numeroDocumento: z.string().trim().max(40),
        nombreIngresado: z.string().trim().max(160).optional(),
        consentAccepted: z.boolean().optional(),
        agentUserId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.consentAccepted === false) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Debes autorizar el tratamiento de datos personales (Ley 1581 de 2012) antes de consultar tu documento.",
        });
      }
      const { tipoDocumento, numeroDocumento, nombreIngresado } = input;
      const cleanDoc = numeroDocumento.replace(/[^0-9a-zA-Z]/g, '');

      if (!cleanDoc || cleanDoc.length < 5) {
        return {
          status: 'completed' as const,
          result: {
            valid: false,
            match: false,
            error: 'El número de documento debe tener al menos 5 caracteres.',
          },
        };
      }

      const tDocLower = (tipoDocumento || '').toLowerCase();
      const isNit = tDocLower.includes('nit') || tDocLower.includes('rut');
      const isExtranjeria = tDocLower.includes('extranjer') || tDocLower === 'ce' || tDocLower === 'cx';
      const isPasaporte = tDocLower.includes('pasaporte') || tDocLower === 'pa';
      const isPep = tDocLower.includes('pep');
      const isPpt = tDocLower.includes('ppt') || tDocLower.includes('temporal');
      const isCedula = !isNit && !isExtranjeria && !isPasaporte && !isPep && !isPpt && (tDocLower.includes('cédula') || tDocLower.includes('cedula') || tDocLower === '' || tDocLower.includes('ciudadan') || tDocLower === 'cc');
      const normName = (nombreIngresado || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const isKnownFamilyName = normName.length >= 4 && (
        (normName.includes('natalia') && (normName.includes('rivera') || normName.trim() === 'natalia')) ||
        (normName.includes('eduardo') && (normName.includes('rivera') || normName.includes('arturo'))) ||
        normName.includes('vecy') ||
        (normName.includes('jani') && normName.includes('alves'))
      );

      // Fast-path instantáneo si es identidad autoritativa de Vecy, error estructural (ej. 9 dígitos o CE de 8+ dígitos), reverse check o está en caché (0 ms)
      const docTypeKey = isNit ? 'nit' : (isExtranjeria ? 'ce' : (isPasaporte ? 'pa' : (isPep ? 'pep' : (isPpt ? 'ppt' : 'cc'))));
      const cacheKey = `POLICIA:${docTypeKey}:${cleanDoc}`;
      const pgnCacheKey = `PROCURADURIA:${docTypeKey}:${cleanDoc}`;
      if (
        isNit ||
        (isCedula && (cleanDoc.length === 9 || cleanDoc.length < 6 || cleanDoc.length > 10 || (cleanDoc.length === 10 && !cleanDoc.startsWith('1')))) ||
        (isExtranjeria && (cleanDoc.length < 4 || cleanDoc.length > 7)) ||
        (isPep && cleanDoc.length !== 15) ||
        (isPpt && (cleanDoc.length < 5 || cleanDoc.length > 10)) ||
        AUTHORITATIVE_FAMILY_IDENTITIES[cleanDoc] ||
        isKnownFamilyName ||
        identityCache.has(cacheKey) ||
        identityCache.has(pgnCacheKey)
      ) {
        const quickRes = await verifyAgendaDocumentForUser({ ...input, numeroDocumento: cleanDoc, userId: ctx.user.id, role: ctx.user.role });
        return {
          status: 'completed' as const,
          result: quickRes,
        };
      }

      // Crear Job asíncrono para evitar HTTP 504 en Vercel
      const jobId = randomUUID();
      const job: IdentityJob = {
        id: jobId,
        ownerUserId: ctx.user.id,
        status: 'processing',
        tipoDocumento,
        numeroDocumento: cleanDoc,
        nombreIngresado,
        createdAt: Date.now(),
      };
      identityJobs.set(jobId, job);

      // Disparar la verificación en background (sin await para responder en <100ms)
      verifyAgendaDocumentForUser({
        ...input,
        numeroDocumento: cleanDoc,
        userId: ctx.user.id,
        role: ctx.user.role,
        agentUserId: input.agentUserId,
      })
        .then((result: any) => {
          const current = identityJobs.get(jobId);
          if (current) {
            current.status = 'completed';
            current.result = result;
          }
        })
        .catch((err: any) => {
          const current = identityJobs.get(jobId);
          if (current) {
            current.status = 'error';
            current.result = {
              valid: false,
              match: false,
              error: err?.message || 'Error durante la validación del documento',
            };
          }
        });

      return {
        status: 'processing' as const,
        jobId,
        message: 'Verificando autenticidad del documento en tiempo real...',
      };
    }),

  checkVerifyIdentity: protectedProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input, ctx }) => {
      const job = identityJobs.get(input.jobId);
      if (!job || job.ownerUserId !== ctx.user.id) {
        return {
          status: 'error' as const,
          error: 'Consulta de identidad no encontrada o expirada. Por favor intente nuevamente.',
        };
      }
      return {
        status: job.status,
        result: job.result,
      };
    }),

  verifyIdentity: protectedProcedure
    .input(
      z.object({
        tipoDocumento: z.string().trim().max(60),
        numeroDocumento: z.string().trim().max(40),
        nombreIngresado: z.string().trim().max(160).optional(),
        consentAccepted: z.boolean().optional(),
        agentUserId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.consentAccepted === false) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Debes autorizar el tratamiento de datos personales (Ley 1581 de 2012) antes de consultar tu documento.",
        });
      }
      return await verifyAgendaDocumentForUser({ ...input, userId: ctx.user.id, role: ctx.user.role });
    }),

  retryIdentityVerification: protectedProcedure
    .input(z.object({ solicitudId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const [sol] = await db
        .select()
        .from(solicitudes)
        .where(eq(solicitudes.solicitudId, input.solicitudId))
        .limit(1);
      if (!sol) throw new TRPCError({ code: "NOT_FOUND", message: "Solicitud no encontrada" });
      if (ctx.user.role !== "admin" && String(sol.agentId || "") !== String(ctx.user.id)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "No tienes permiso para reintentar esta verificación." });
      }
      const res = await verifyAgendaDocumentForUser({
        userId: ctx.user.id,
        role: ctx.user.role,
        tipoDocumento: sol.solicitanteTipoDocumento || "CC",
        numeroDocumento: sol.solicitanteNumeroDocumento || "",
        nombreIngresado: sol.solicitanteNombre || undefined,
      });
      const nextStatus = (res as any).hasAntecedentes
        ? "flagged"
        : (res as any).verificationPending
          ? "pending_validation"
          : res.valid && res.match
            ? "verified"
            : "pending_validation";
      await db
        .update(solicitudes)
        .set({
          verificationStatus: nextStatus,
          hasAlertaAntecedentes: Boolean((res as any).hasAntecedentes),
          alertaMotivo: (res as any).alertaMotivo || sol.alertaMotivo,
          verificationSources: {
            retriedAt: new Date().toISOString(),
            status: nextStatus,
            message: (res as any).message || null,
          },
        })
        .where(eq(solicitudes.id, sol.id));
      return { ok: true, status: nextStatus, result: res, quickCheckLinks: OFFICIAL_VERIFICATION_LINKS };
    }),

  getMyRequests: protectedProcedure.query(({ ctx }) => {
    const participations = getDiffuserParticipations(ctx.user.id);
    return participations.flatMap((p) => p.visitRequests);
  }),

  getBolsaAgendaContext: protectedProcedure
    .input(
      z.object({
        propertyId: z.number().int().positive(),
        enrollmentId: z.string().min(4).max(80).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const entitlements = await getUserEffectiveEntitlements(ctx.user.id, ctx.user.role);
      try {
        return await resolveOrCreateBolsaAgendaContext({
          userId: ctx.user.id,
          userName: ctx.user.name || `Agente #${ctx.user.id}`,
          userEmail: ctx.user.email ?? null,
          userPlanCode: entitlements.plan.code,
          propertyId: input.propertyId,
          enrollmentId: input.enrollmentId,
        });
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (msg.startsWith("ENROLLMENT_FORBIDDEN:")) {
          throw new TRPCError({ code: "FORBIDDEN", message: msg });
        }
        throw new TRPCError({
          code: "NOT_FOUND",
          message: msg || "El inmueble solicitado no está habilitado en la Bolsa.",
        });
      }
    }),

  update: adminProcedure
    .input(
      z.object({
        id: z.number(),
        solicitanteNombre: z.string().optional(),
        solicitanteNumeroDocumento: z.string().optional(),
        solicitanteTipoPersona: z.string().optional(),
        solicitanteEmail: z.string().optional(),
        solicitanteCelular: z.string().optional(),
        solicitantePerfil: z.string().optional(),
        solicitanteTipoDocumento: z.string().optional(),
        solicitanteRepresentanteLegal: z.string().optional(),
        interesadoNombre: z.string().optional(),
        interesadoDocumento: z.string().optional(),
        interesadoTipoDocumento: z.string().optional(),
        acompanantes: z.any().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

      const { id, ...dataToUpdate } = input;

      const updated = await db
        .update(solicitudes)
        .set(dataToUpdate)
        .where(eq(solicitudes.id, id))
        .returning();

      return {
        success: true,
        item: updated[0] || null,
      };
    }),

  cancelar: adminProcedure
    .input(
      z.object({
        id: z.number(),
        motivo: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

      const existing = await db.select().from(solicitudes).where(eq(solicitudes.id, input.id)).limit(1);
      if (existing.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Solicitud no encontrada" });

      const updated = await db
        .update(solicitudes)
        .set({
          estado: "cancelada",
          motivoCancelacion: input.motivo || "Cancelada por el usuario",
          canceladaAt: new Date(),
        })
        .where(eq(solicitudes.id, input.id))
        .returning();

      try {
        const { janiaMatchBot } = await import("../_core/whatsapp-match");
        const { VECY_BROKER_OFFICIAL_PHONE } = await import("../_core/agendaWhatsAppService");
        const sol = updated[0];
        const cancelMsg = `🛑 *CITA CANCELADA (Solicitud #${sol.solicitudId || sol.id})*\n\n` +
          `👤 *Solicitante:* ${sol.solicitanteNombre}\n` +
          `🏢 *Inmueble / Servicio:* ${sol.nombreInmueble || sol.servicioSolicitado}\n` +
          `📅 *Fecha:* ${sol.fechaCitaTexto} a las ${sol.horaCita}\n` +
          `📝 *Motivo:* ${input.motivo || "Cancelada por el usuario"}\n\n` +
          `El horario ha quedado liberado en el sistema. 🤝`;
        await janiaMatchBot.sendDirectMessage(VECY_BROKER_OFFICIAL_PHONE, cancelMsg, {
          allowDirectMessage: true,
          skipDelay: true,
        });
      } catch (err: any) {
        console.warn("[AGENDA-CANCEL-NOTIFY]", err?.message);
      }

      return { success: true, item: updated[0] };
    }),

  reagendar: adminProcedure
    .input(
      z.object({
        id: z.number(),
        nuevaFechaTexto: z.string().min(1),
        nuevaHoraTexto: z.string().min(1),
        motivo: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

      const existing = await db.select().from(solicitudes).where(eq(solicitudes.id, input.id)).limit(1);
      if (existing.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Solicitud no encontrada" });

      const prev = existing[0];
      const updated = await db
        .update(solicitudes)
        .set({
          estado: "reagendada",
          fechaCitaAnterior: prev.fechaCitaTexto,
          horaCitaAnterior: prev.horaCita,
          fechaCitaTexto: input.nuevaFechaTexto,
          horaCita: input.nuevaHoraTexto,
          direccionDespachada: false,
          reagendadaAt: new Date(),
        })
        .where(eq(solicitudes.id, input.id))
        .returning();

      try {
        const { janiaMatchBot } = await import("../_core/whatsapp-match");
        const { VECY_BROKER_OFFICIAL_PHONE } = await import("../_core/agendaWhatsAppService");
        const sol = updated[0];
        const reschedMsg = `🔄 *CITA REAGENDADA (Solicitud #${sol.solicitudId || sol.id})*\n\n` +
          `👤 *Solicitante:* ${sol.solicitanteNombre}\n` +
          `🏢 *Inmueble / Servicio:* ${sol.nombreInmueble || sol.servicioSolicitado}\n` +
          `📅 *Nueva Fecha:* ${input.nuevaFechaTexto} a las ${input.nuevaHoraTexto}\n` +
          `⏪ *Fecha Anterior:* ${prev.fechaCitaTexto} a las ${prev.horaCita}\n` +
          `${input.motivo ? `📝 *Motivo:* ${input.motivo}\n` : ""}\n` +
          `El sistema reprogramó el despacho automático de dirección para 24 horas antes de la nueva fecha. 🤝`;
        await janiaMatchBot.sendDirectMessage(VECY_BROKER_OFFICIAL_PHONE, reschedMsg, {
          allowDirectMessage: true,
          skipDelay: true,
        });
      } catch (err: any) {
        console.warn("[AGENDA-RESCHEDULE-NOTIFY]", err?.message);
      }

      return { success: true, item: updated[0] };
    }),

  confirmarAsistencia: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

      const updated = await db
        .update(solicitudes)
        .set({
          asistenciaConfirmada: true,
          asistenciaConfirmadaAt: new Date(),
        })
        .where(eq(solicitudes.id, input.id))
        .returning();

      try {
        const { janiaMatchBot } = await import("../_core/whatsapp-match");
        const { VECY_BROKER_OFFICIAL_PHONE } = await import("../_core/agendaWhatsAppService");
        const sol = updated[0];
        const confirmMsg = `✅ *ASISTENCIA CONFIRMADA (Solicitud #${sol.solicitudId || sol.id})*\n\n` +
          `👤 *Cliente:* ${sol.solicitanteNombre}\n` +
          `🏢 *Inmueble:* ${sol.nombreInmueble}\n` +
          `📅 *Fecha:* ${sol.fechaCitaTexto} a las ${sol.horaCita}\n\n` +
          `El cliente confirmó formalmente que asistirá a la visita programada. ✨`;
        await janiaMatchBot.sendDirectMessage(VECY_BROKER_OFFICIAL_PHONE, confirmMsg, {
          allowDirectMessage: true,
          skipDelay: true,
        });
      } catch (_) {}

      return { success: true, item: updated[0] };
    }),

  create: publicProcedure
    .input(
      z.object({
        solicitante_nombre: z.string().min(1),
        solicitante_tipo_persona: z.string().nullable().optional(),
        solicitante_perfil: z.string().nullable().optional(),
        solicitante_email: z.string().nullable().optional(),
        solicitante_celular: z.string().nullable().optional(),
        solicitante_tipo_documento: z.string().nullable().optional(),
        solicitante_numero_documento: z.string().nullable().optional(),
        servicio_solicitado: z.string().nullable().optional(),
        nombre_inmueble: z.string().nullable().optional(),
        codigo_inmueble: z.string().nullable().optional(),
        opcion_negocio: z.string().nullable().optional(),
        fecha_cita_texto: z.string().nullable().optional(),
        hora_cita: z.string().nullable().optional(),
        cantidad_personas: z.number().nullable().optional(),
        interesado_nombre: z.string().nullable().optional(),
        interesado_tipo_documento: z.string().nullable().optional(),
        interesado_documento: z.string().nullable().optional(),
        tipo_cliente: z.string().nullable().optional(),
        acompanantes: z.any().optional(),
        firma_virtual_base64: z.string().nullable().optional(),
        firma_fechahora_audit: z.string().nullable().optional(),
        solicitante_representante_legal: z.string().nullable().optional(),
        autorizacion: z.boolean().nullable().optional(),
        consent_text_version: z.string().max(40).nullable().optional(),
        verification_status: z.string().max(30).nullable().optional(),
        verification_sources: z.any().optional(),
        agent_id: z.string().nullable().optional(),
        alerta_antecedentes: z.boolean().nullable().optional(),
        alerta_motivo: z.string().nullable().optional(),
        modalidad: z.string().nullable().optional(),
        direccion_inmueble: z.string().nullable().optional(),
        bolsa_enrollment_id: z.string().max(80).nullable().optional(),
        bolsa_property_id: z.number().int().positive().nullable().optional(),
        bolsa_client_needs: z.string().max(800).nullable().optional(),
        bolsa_client_phone: z.string().max(40).nullable().optional(),
        bolsa_defer_client_verification: z.boolean().optional(),
        bolsa_defer_requester_verification: z.boolean().optional(),
        bolsa_ref_code: z.string().max(64).nullable().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.autorizacion !== true) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Debes aceptar la autorización de tratamiento de datos personales (Ley 1581 de 2012) para agendar tu cita.",
        });
      }
      const consentIp =
        String(ctx.req?.headers?.["x-forwarded-for"] || ctx.req?.socket?.remoteAddress || "")
          .split(",")[0]
          .trim()
          .slice(0, 64) || null;
      const consentUserAgent = String(ctx.req?.headers?.["user-agent"] || "").slice(0, 500) || null;

      const isBolsaAgendaFlow = Boolean(input.bolsa_enrollment_id || input.bolsa_property_id);
      if (isBolsaAgendaFlow) {
        if (!ctx?.user?.id) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Debes iniciar sesión para solicitar una visita como Difusor de la Bolsa.",
          });
        }

        const entitlements = await getUserEffectiveEntitlements(ctx.user.id, ctx.user.role);
        let bolsaCtx: Awaited<ReturnType<typeof resolveOrCreateBolsaAgendaContext>>;
        try {
          bolsaCtx = await resolveOrCreateBolsaAgendaContext({
            userId: ctx.user.id,
            userName: ctx.user.name || input.solicitante_nombre || `Agente #${ctx.user.id}`,
            userEmail: ctx.user.email ?? input.solicitante_email ?? null,
            userPlanCode: entitlements.plan.code,
            propertyId: Number(input.bolsa_property_id || 0),
            enrollmentId: input.bolsa_enrollment_id || undefined,
          });
        } catch (err: any) {
          const msg = String(err?.message || "");
          if (msg.startsWith("ENROLLMENT_FORBIDDEN:")) {
            throw new TRPCError({ code: "FORBIDDEN", message: msg });
          }
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: msg || "No se pudo validar tu participación de Difusor de la Bolsa.",
          });
        }

        const clientName = String(input.interesado_nombre || "").trim();
        if (!clientName) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Debes indicar el nombre del cliente presentado en VECY Agenda.",
          });
        }

        const reqDocEval = evaluateAgendaDocumentVerification({
          docType: input.solicitante_tipo_documento,
          docNumber: input.solicitante_numero_documento,
          fullName: ctx.user.name || input.solicitante_nombre,
          deferVerification: input.bolsa_defer_requester_verification,
          hasVerifiedIdentity: (recentlyVerifiedAgendaDocuments.get(agendaDocumentKey(ctx.user.id, input.solicitante_tipo_documento, input.solicitante_numero_documento, ctx.user.name || input.solicitante_nombre)) || 0) > Date.now() - 10 * 60 * 1000,
        });
        const cliDocEval = evaluateAgendaDocumentVerification({
          docType: input.interesado_tipo_documento,
          docNumber: input.interesado_documento,
          fullName: clientName,
          deferVerification: input.bolsa_defer_client_verification,
          hasVerifiedIdentity: (recentlyVerifiedAgendaDocuments.get(agendaDocumentKey(ctx.user.id, input.interesado_tipo_documento, input.interesado_documento, clientName)) || 0) > Date.now() - 10 * 60 * 1000,
        });

        const preferredSchedules =
          `${input.fecha_cita_texto || "Horario por coordinar"} ${input.hora_cita || ""}`.trim();

        // Sobrescribir autoritativamente papel, referencia, título y omitir dirección privada al crear desde Bolsa
        const sanitizedPayload = {
          ...input,
          solicitante_nombre: ctx.user.name || input.solicitante_nombre,
          solicitante_email: ctx.user.email || input.solicitante_email || null,
          solicitante_perfil: bolsaCtx.assignedRole,
          servicio_solicitado: input.servicio_solicitado || "Visitar inmueble",
          nombre_inmueble: bolsaCtx.propertyTitle,
          codigo_inmueble: bolsaCtx.publicRef,
          opcion_negocio: bolsaCtx.transactionType,
          direccion_inmueble: null,
        };

        let agendaSolicitudId: number;
        let savedDbRow: any = null;
        const db = await getDb();
        if (db) {
          const saved = await processAndSaveSolicitud(sanitizedPayload);
          agendaSolicitudId = Number(saved.solicitudId || saved.id || allocateLocalAgendaSolicitudId());
          savedDbRow = saved.data || null;
        } else {
          agendaSolicitudId = allocateLocalAgendaSolicitudId();
        }

        const visitRec = await requestClientVisitByDiffuser({
          enrollmentId: bolsaCtx.enrollmentId,
          diffuserAgentId: ctx.user.id,
          clientName,
          clientPhone: input.bolsa_client_phone || undefined,
          clientNeeds:
            (input.bolsa_client_needs || "").trim() ||
            `Visita solicitada desde VECY Agenda (${bolsaCtx.publicRef} · ${bolsaCtx.transactionType})`,
          preferredSchedules,
          contactMode: input.modalidad === "llamada" ? "llamada_vecy" : "plataforma",
          source: "vecy_agenda",
          agendaSolicitudId,
          requesterName: bolsaCtx.requesterName,
          requesterDocType: input.solicitante_tipo_documento || "Cédula de ciudadanía",
          requesterDocNumber: input.solicitante_numero_documento || undefined,
          requesterDocVerificationStatus: reqDocEval.status,
          clientDocType: input.interesado_tipo_documento || "Cédula de ciudadanía",
          clientDocNumber: input.interesado_documento || undefined,
          clientDocVerificationStatus: cliDocEval.status,
          transactionType: bolsaCtx.transactionType,
          inventoryOrigin: bolsaCtx.inventoryOrigin,
          operationModality: bolsaCtx.operationModality,
        });

        return {
          success: true,
          id: savedDbRow?.id ?? agendaSolicitudId,
          solicitudId: agendaSolicitudId,
          agendaSolicitudId,
          visitRequestId: visitRec.visitRequestId,
          status: visitRec.status,
          assignedRole: bolsaCtx.assignedRole,
          requesterDocVerificationStatus: visitRec.requesterDocVerificationStatus,
          clientDocVerificationStatus: visitRec.clientDocVerificationStatus,
          propertyId: visitRec.propertyId,
          publicRef: visitRec.publicRef,
          propertyTitle: visitRec.propertyTitle,
          transactionType: visitRec.transactionType,
          inventoryOrigin: visitRec.inventoryOrigin,
          operationModality: visitRec.operationModality,
          data: savedDbRow,
          message:
            visitRec.requesterDocVerificationStatus === "verified" &&
            visitRec.clientDocVerificationStatus === "verified"
              ? `✓ Solicitud única #${agendaSolicitudId} (${visitRec.visitRequestId}) recibida por VECY. Pendiente de confirmación por Administración.`
              : `✓ Solicitud #${agendaSolicitudId} (${visitRec.visitRequestId}) recibida por VECY con verificación documental pendiente antes de confirmar.`,
        };
      }

      const rawCode = String(input.codigo_inmueble || "").trim();
      if (rawCode && ctx?.user?.role !== "admin") {
        const matchedClean = listAllCleanOffersForAdmin().find(
          (item) => item.publicRef.toLowerCase() === rawCode.toLowerCase(),
        );
        const numericMatch = rawCode.match(/^(?:VCY-OF-|#O)?(\d+)$/i);
        const targetPropertyId = matchedClean?.propertyId ?? (numericMatch ? Number(numericMatch[1]) : null);

        if (targetPropertyId && Number.isFinite(targetPropertyId) && targetPropertyId > 0) {
          const cleanInternal = matchedClean ?? getCleanOfferInternalByPropertyId(targetPropertyId);
          if (cleanInternal) {
            const activeClean = await getCurrentPublicCleanOffer(targetPropertyId);
            if (!activeClean) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Esta ficha ya no se encuentra vigente para nuevas solicitudes de visita.",
              });
            }
          } else {
            const db = await getDb();
            if (db) {
              const [prop] = await db.select().from(properties).where(eq(properties.id, targetPropertyId)).limit(1);
              if (prop) {
                const now = new Date();
                const visibilityCtx = await loadPublicVisibilityContext(db, now);
                if (!isStorePublicationCurrent(prop, now) || !isCleanOfferAllowedForPropertyRow(prop, visibilityCtx)) {
                  throw new TRPCError({
                    code: "BAD_REQUEST",
                    message: "Esta propiedad no está vigente o su plan asociado ha vencido.",
                  });
                }
              }
            }
          }
        }
      }

      let resolvedBolsaPromo: Awaited<ReturnType<typeof resolveBolsaPromoterByRefCode>> = null;
      if (input.bolsa_ref_code && isBolsaRefCode(input.bolsa_ref_code)) {
        resolvedBolsaPromo = await resolveBolsaPromoterByRefCode(input.bolsa_ref_code);
      }

      const saved = await processAndSaveSolicitud({
        ...input,
        ...(resolvedBolsaPromo
          ? {
              agent_id: String(resolvedBolsaPromo.promoterUserId),
              bolsa_ref_code: resolvedBolsaPromo.refCode,
              bolsa_promoter_user_id: resolvedBolsaPromo.promoterUserId,
              direccion_inmueble: null,
            }
          : {}),
        consent_ip: consentIp,
        consent_user_agent: consentUserAgent,
      });

      if (resolvedBolsaPromo) {
        try {
          await recordBolsaScoringEvent({
            refCode: resolvedBolsaPromo.refCode,
            eventType: "scheduled_visit",
            ip: consentIp,
            userAgent: consentUserAgent,
            solicitudId: Number(saved.solicitudId || saved.id),
            metadata: { propertyId: resolvedBolsaPromo.propertyId },
          });
        } catch (scoreErr: any) {
          console.warn("[AGENDA-BOLSA-SCORE] No bloqueante:", scoreErr?.message);
        }
      }

      return saved;
    }),
});

/**
 * Registra y persiste en base de datos una identidad con antecedentes o alertas de seguridad
 * para monitoreo y auditoría continua de Vecy Network (Doctrina v32.46)
 */
export async function registerSecurityFlaggedIdentity(db: any, data: {
  documento: string;
  tipoDocumento?: string;
  nombreCompleto?: string;
  motivoAlerta?: string;
  fuente?: string;
  solicitudId?: number;
  detalles?: any;
}) {
  try {
    if (!db) return;
    const { getRawSql } = await import("../db");
    const rawSql = getRawSql();
    if (rawSql) {
      await rawSql`
        CREATE TABLE IF NOT EXISTS security_flagged_identities (
          id SERIAL PRIMARY KEY,
          documento VARCHAR(50) NOT NULL,
          tipo_documento VARCHAR(50),
          nombre_completo TEXT,
          motivo_alerta TEXT,
          fuente VARCHAR(100),
          solicitud_id BIGINT,
          detalles JSONB,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `;
      await rawSql`
        CREATE INDEX IF NOT EXISTS idx_flagged_identities_doc ON security_flagged_identities(documento);
      `;
      await rawSql`
        INSERT INTO security_flagged_identities (documento, tipo_documento, nombre_completo, motivo_alerta, fuente, solicitud_id, detalles, created_at)
        VALUES (${data.documento}, ${data.tipoDocumento || 'CC'}, ${data.nombreCompleto || ''}, ${data.motivoAlerta || 'Antecedentes registrados'}, ${data.fuente || 'Policía Nacional'}, ${data.solicitudId || null}, ${JSON.stringify(data.detalles || {})}, NOW());
      `;
      console.log(`[SECURITY-AUDIT] 🚨 Identidad con antecedentes registrada en base de datos: ${data.nombreCompleto} (${data.documento})`);
    }
  } catch (err: any) {
    console.warn('[registerSecurityFlaggedIdentity warning]', err?.message || err);
  }
}

export async function processAndSaveSolicitud(input: any) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });

  let hasAntecedentesFlag = Boolean(input.alerta_antecedentes || input.hasAlertaAntecedentes);
  let antecedentesMotivo = input.alerta_motivo || input.alertaMotivo || "";

  // 1. Validar solicitante si es CC (Consulta autoritativa Policía Nacional)
  if (input.solicitante_numero_documento && (input.solicitante_tipo_documento?.includes('ciudadanía') || input.solicitante_tipo_documento?.includes('cedula') || input.solicitante_tipo_documento === 'CC' || !input.solicitante_tipo_documento)) {
    const cleanDoc = input.solicitante_numero_documento.replace(/\D/g, '');
    if (cleanDoc.length >= 5) {
      const res = await queryPoliciaNacional('cc', cleanDoc);
      if (res.success && res.officialName) {
        // Doctrina v32.46: No abstenerse si el usuario digitó un nombre diferente. Se auto-adopta el nombre oficial verificado
        input.solicitante_nombre = res.officialName;
        if (res.hasAntecedentes) {
          hasAntecedentesFlag = true;
          antecedentesMotivo = (antecedentesMotivo ? antecedentesMotivo + ' | ' : '') + `Solicitante (${cleanDoc}): ${res.antecedentesDetalle || 'Registra antecedentes pendientes ante la Policía Nacional'}`;
          await registerSecurityFlaggedIdentity(db, {
            documento: cleanDoc,
            tipoDocumento: input.solicitante_tipo_documento || 'CC',
            nombreCompleto: res.officialName,
            motivoAlerta: res.antecedentesDetalle || 'Antecedentes judiciales ante la Policía Nacional',
            fuente: 'Policía Nacional',
            detalles: { rol: 'solicitante' }
          });
        }
      }
    }
  }

  // 2. Validar cliente presentado si es CC (Consulta autoritativa Policía Nacional)
  if (input.interesado_documento && (input.interesado_tipo_documento?.includes('ciudadanía') || input.interesado_tipo_documento?.includes('cedula') || input.interesado_tipo_documento === 'CC' || !input.interesado_tipo_documento)) {
    const cleanDoc = input.interesado_documento.replace(/\D/g, '');
    if (cleanDoc.length >= 5) {
      const res = await queryPoliciaNacional('cc', cleanDoc);
      if (res.success && res.officialName) {
        // Doctrina v32.46: Auto-adopta el nombre oficial verificado
        input.interesado_nombre = res.officialName;
        if (res.hasAntecedentes) {
          hasAntecedentesFlag = true;
          antecedentesMotivo = (antecedentesMotivo ? antecedentesMotivo + ' | ' : '') + `Cliente presentado (${cleanDoc}): ${res.antecedentesDetalle || 'Registra antecedentes pendientes ante la Policía Nacional'}`;
          await registerSecurityFlaggedIdentity(db, {
            documento: cleanDoc,
            tipoDocumento: input.interesado_tipo_documento || 'CC',
            nombreCompleto: res.officialName,
            motivoAlerta: res.antecedentesDetalle || 'Antecedentes judiciales ante la Policía Nacional',
            fuente: 'Policía Nacional',
            detalles: { rol: 'cliente_presentado' }
          });
        }
      }
    }
  }

  // 3. Validar cada acompañante registrado (Consulta autoritativa Policía Nacional)
  if (input.acompanantes && Array.isArray(input.acompanantes)) {
    for (const acomp of input.acompanantes) {
      if (acomp && acomp.documento) {
        const cleanDoc = String(acomp.documento).replace(/\D/g, '');
        if (cleanDoc.length >= 5) {
          const res = await queryPoliciaNacional('cc', cleanDoc);
          if (res.success && res.officialName) {
            // Doctrina v32.46: Auto-adopta el nombre oficial verificado
            acomp.nombre = res.officialName;
            if (res.hasAntecedentes) {
              hasAntecedentesFlag = true;
              antecedentesMotivo = (antecedentesMotivo ? antecedentesMotivo + ' | ' : '') + `Acompañante (${cleanDoc}): ${res.antecedentesDetalle || 'Registra antecedentes pendientes ante la Policía Nacional'}`;
              await registerSecurityFlaggedIdentity(db, {
                documento: cleanDoc,
                tipoDocumento: 'CC',
                nombreCompleto: res.officialName,
                motivoAlerta: res.antecedentesDetalle || 'Antecedentes judiciales ante la Policía Nacional',
                fuente: 'Policía Nacional',
                detalles: { rol: 'acompanante' }
              });
            }
          }
        }
      }
    }
  }

  // Asegurar columnas opcionales en tabla solicitudes
  try {
    const { getRawSql } = await import("../db");
    const rawSql = getRawSql();
    if (rawSql) {
      await rawSql`
        ALTER TABLE solicitudes ADD COLUMN IF NOT EXISTS has_alerta_antecedentes BOOLEAN DEFAULT false;
        ALTER TABLE solicitudes ADD COLUMN IF NOT EXISTS alerta_motivo TEXT;
      `;
    }
  } catch (_) {}

  // Obtener el siguiente consecutivo oficial solicitud_id (asegura secuencia estricta)
  const maxRes = await db
    .select({ maxId: sql<number>`COALESCE(MAX(solicitud_id), 0)` })
    .from(solicitudes);
  const nextSolicitudId = Math.max(Number(maxRes[0]?.maxId || 0), 1144) + 1;

  const inserted = await db
    .insert(solicitudes)
    .values({
      id: sql`nextval('solicitudes_id_seq')`,
      solicitudId: nextSolicitudId,
      solicitanteNombre: input.solicitante_nombre,
      solicitanteTipoPersona: input.solicitante_tipo_persona || 'Persona Natural',
      solicitantePerfil: input.solicitante_perfil || 'Cliente directo',
      solicitanteEmail: input.solicitante_email || null,
      solicitanteCelular: input.solicitante_celular || null,
      solicitanteTipoDocumento: input.solicitante_tipo_documento || 'Cédula de ciudadanía',
      solicitanteNumeroDocumento: input.solicitante_numero_documento || null,
      servicioSolicitado: input.servicio_solicitado || 'Visitar inmueble',
      nombreInmueble: input.nombre_inmueble || null,
      codigoInmueble: input.codigo_inmueble || null,
      opcionNegocio: input.opcion_negocio || null,
      fechaCitaTexto: input.fecha_cita_texto || null,
      horaCita: input.hora_cita || null,
      cantidadPersonas: input.cantidad_personas ?? null,
      interesadoNombre: input.interesado_nombre || null,
      interesadoTipoDocumento: input.interesado_tipo_documento || null,
      interesadoDocumento: input.interesado_documento || null,
      tipoCliente: input.tipo_cliente || null,
      acompanantes: input.acompanantes || null,
      firmaVirtualBase64: input.firma_virtual_base64 || null,
      firmaFechahoraAudit: input.firma_fechahora_audit ? new Date(input.firma_fechahora_audit) : new Date(),
      createdAt: new Date(),
      solicitanteRepresentanteLegal: input.solicitante_representante_legal || null,
      autorizacion: true,
      consentAcceptedAt: new Date(),
      consentIp: input.consent_ip || null,
      consentUserAgent: input.consent_user_agent || null,
      consentTextVersion: input.consent_text_version || LEY_1581_CONSENT_VERSION,
      verificationStatus: hasAntecedentesFlag ? "flagged" : (input.verification_status || "pending_validation"),
      verificationSources: input.verification_sources ?? null,
      bolsaRefCode: input.bolsa_ref_code || null,
      bolsaPromoterUserId: input.bolsa_promoter_user_id || null,
      agentId: input.agent_id || null,
      hasAlertaAntecedentes: hasAntecedentesFlag,
      alertaMotivo: antecedentesMotivo || null,
      modalidad: input.modalidad || 'visita_presencial',
      direccionInmueble: input.direccion_inmueble || null,
    })
    .returning();

  const newRow = inserted[0];

  // Resolver datos personalizados del Agente/Suscriptor si viene agent_id (Vecy Agenda Pro Marca Propia)
  let customAgentEmail: string | undefined;
  let customAgentWhatsapp: string | undefined;
  let customAgencyName: string | undefined;

  if (input.agent_id && !isNaN(Number(input.agent_id))) {
    try {
      const agentRows = await db.select().from(users).where(eq(users.id, Number(input.agent_id))).limit(1);
      if (agentRows.length > 0) {
        const ag = agentRows[0];
        const theme = (ag.themeConfig as any) || {};
        const tools = (ag.activeTools as any) || {};
        const agendaProCfg = tools.agendaPro || {};
        customAgencyName = agendaProCfg.customHeaderTitle || theme.agencyName || ag.name || undefined;
        customAgentEmail = agendaProCfg.notifyEmail || theme.contactEmail || ag.email || undefined;
        customAgentWhatsapp = agendaProCfg.notifyWhatsapp || theme.contactPhone || ag.phone || undefined;

        // Acreditar +100 vPoints al agente por conversión de cita en Vecy Agenda Pro
        await db.update(users)
          .set({ vPoints: sql`COALESCE(${users.vPoints}, 0) + 100` })
          .where(eq(users.id, ag.id));
      }
    } catch (_) {}
  }

  if (process.env.NODE_ENV !== "test") {
    // Despacho asíncrono no bloqueante de correos y contrato PDF (100% VPS a $0 COP)
    sendContractAndConfirmationEmails({
      ...input,
      solicitud_id: nextSolicitudId,
      solicitudId: nextSolicitudId,
      id: newRow?.id,
      alerta_antecedentes: hasAntecedentesFlag,
      alerta_motivo: antecedentesMotivo,
      hasAlertaAntecedentes: hasAntecedentesFlag,
      customAgentEmail,
      customAgencyName,
    } as any).catch((emailErr) => {
      console.error(`[AGENDA-CREATE] Error en despacho de correos para solicitud #${nextSolicitudId}:`, emailErr?.message);
    });

    // Despacho asíncrono no bloqueante de WhatsApp (Formato CallMeBot al Bróker + confirmación JanIA al cliente)
    sendAgendaWhatsAppNotifications({
      ...input,
      solicitud_id: nextSolicitudId,
      solicitudId: nextSolicitudId,
      id: newRow?.id,
      alerta_antecedentes: hasAntecedentesFlag,
      alerta_motivo: antecedentesMotivo,
      hasAlertaAntecedentes: hasAntecedentesFlag,
      customAgentWhatsapp,
      customAgencyName,
    }).catch((waErr) => {
      console.error(`[AGENDA-CREATE] Error en despacho de WhatsApp para solicitud #${nextSolicitudId}:`, waErr?.message);
    });
  }

  // Captura automática en el CRM Kanban del agente (v34.40 PASO 4, no bloqueante)
  (async () => {
    try {
      const { captureLeadIntoCrm, resolveAgentAndAgencyForProperty } = await import("../_core/crmService");
      const resolved = await resolveAgentAndAgencyForProperty({
        explicitAgentId: input.agent_id,
        codigoInmueble: input.codigo_inmueble,
        nombreInmueble: input.nombre_inmueble,
      });
      if (resolved.agentId) {
        await captureLeadIntoCrm({
          agentId: resolved.agentId,
          agencyId: resolved.agencyId,
          name: input.solicitante_nombre,
          email: input.solicitante_email,
          phone: input.solicitante_celular,
          documentNumber: input.solicitante_numero_documento,
          inquiryType: input.opcion_negocio || "buy",
          message: `Cita agendada #${nextSolicitudId} — ${input.nombre_inmueble || input.servicio_solicitado || "Visita"} (${input.fecha_cita_texto || ""} ${input.hora_cita || ""})`.trim(),
          source: "agenda",
          propertyId: resolved.propertyId,
          pipelineStage: "visita_agendada",
          temperature: "hot",
          solicitudId: nextSolicitudId,
          tags: ["agenda", "visita_agendada"],
          activityType: "visit",
          activityTitle: `Cita Agendada #${nextSolicitudId}`,
          activityBody: `Visita programada para ${input.fecha_cita_texto || "fecha por confirmar"} ${input.hora_cita || ""} (${input.nombre_inmueble || input.codigo_inmueble || "Inmueble"}).`,
        });
      }
    } catch (crmErr: any) {
      console.warn(`[AGENDA-CRM-CAPTURE] Error no bloqueante registrando lead de solicitud #${nextSolicitudId}:`, crmErr?.message);
    }
  })();

  return {
    success: true,
    id: newRow?.id,
    solicitudId: nextSolicitudId,
    data: newRow,
    hasAntecedentes: hasAntecedentesFlag,
    alertaMotivo: antecedentesMotivo || undefined,
    message: hasAntecedentesFlag
      ? `⚠️ Solicitud #${nextSolicitudId} registrada con advertencia de seguridad notarial (Reserva sujeta a declinación).`
      : `✓ Solicitud de agenda #${nextSolicitudId} registrada con éxito.`,
  };
}

export { identityJobs };


