/**
 * Guardarraíl determinístico anti-URLs `.gov.co` alucinadas — VECY BIENES RAÍCES (v35.27.0)
 *
 * Previene que respuestas del LLM entreguen subdominios gubernamentales inexistentes
 * (ej. `https://catastrovirtual.catastrobogota.gov.co`, que no resuelve por DNS).
 * Valida y redirige cualquier hostname `.gov.co` fuera de la lista blanca verificada
 * hacia el portal oficial real correspondiente.
 */

export const CATASTRO_BOGOTA_EN_LINEA_URL = "https://catastroenlinea.catastrobogota.gov.co/cel";
export const CATASTRO_BOGOTA_PORTAL_URL = "https://www.catastrobogota.gov.co";
export const MAPAS_BOGOTA_IDECA_URL = "https://mapas.bogota.gov.co";
export const SINUPOT_BOGOTA_URL = "https://sinupot.sdp.gov.co/";
export const SDH_OFICINA_VIRTUAL_URL = "https://oficinavirtual.shd.gov.co/";
export const IGAC_PORTAL_URL = "https://www.igac.gov.co";
export const SNR_CERTIFICADOS_URL = "https://certificados.supernotariado.gov.co";
export const AND_FIRMA_DIGITAL_URL = "https://autenticaciondigital.and.gov.co/";
export const WEBIDU_URL = "https://webidu.idu.gov.co";
export const RENTAS_CUNDINAMARCA_URL = "https://rentas.cundinamarca.gov.co/";
export const RAMA_JUDICIAL_URL = "https://consultaprocesos.ramajudicial.gov.co";
export const GOV_CO_FALLBACK_URL = "https://www.gov.co";

export const ALLOWED_GOV_CO_HOSTS = new Set<string>([
  "gov.co",
  "www.gov.co",
  // Catastro Bogotá / IDECA
  "catastroenlinea.catastrobogota.gov.co",
  "www.catastrobogota.gov.co",
  "catastrobogota.gov.co",
  "serviciosgis.catastrobogota.gov.co",
  "mapas.bogota.gov.co",
  "ideca.gov.co",
  "www.ideca.gov.co",
  // Planeación Distrital / SINUPOT
  "sinupot.sdp.gov.co",
  "www.sdp.gov.co",
  "sdp.gov.co",
  // Secretaría Distrital de Hacienda (Bogotá)
  "oficinavirtual.shd.gov.co",
  "www.shd.gov.co",
  "shd.gov.co",
  "www.haciendabogota.gov.co",
  "haciendabogota.gov.co",
  // IGAC
  "www.igac.gov.co",
  "igac.gov.co",
  "tienda.igac.gov.co",
  "geoportal.igac.gov.co",
  // Superintendencia de Notariado y Registro (SNR)
  "certificados.supernotariado.gov.co",
  "www.supernotariado.gov.co",
  "supernotariado.gov.co",
  "servicios.supernotariado.gov.co",
  // Agencia Nacional Digital (Firma electrónica gratuita)
  "autenticaciondigital.and.gov.co",
  "www.and.gov.co",
  // IDU Bogotá
  "webidu.idu.gov.co",
  "www.idu.gov.co",
  "idu.gov.co",
  // Rentas Cundinamarca
  "rentas.cundinamarca.gov.co",
  "www.cundinamarca.gov.co",
  // Rama Judicial
  "consultaprocesos.ramajudicial.gov.co",
  "www.ramajudicial.gov.co",
  "ramajudicial.gov.co",
  // Policía, Procuraduría, Contraloría, ADRES
  "antecedentes.policia.gov.co",
  "www.policia.gov.co",
  "policia.gov.co",
  "www.procuraduria.gov.co",
  "procuraduria.gov.co",
  "apps.procuraduria.gov.co",
  "www.contraloria.gov.co",
  "contraloria.gov.co",
  "cfiscal.contraloria.gov.co",
  "www.adres.gov.co",
  "adres.gov.co",
  "aplicaciones.adres.gov.co",
  // Supersociedades, DIAN, MinVivienda, Metro de Bogotá, UPRA, Datos Abiertos
  "www.supersociedades.gov.co",
  "supersociedades.gov.co",
  "www.dian.gov.co",
  "dian.gov.co",
  "muisca.dian.gov.co",
  "www.minvivienda.gov.co",
  "minvivienda.gov.co",
  "www.metrodebogota.gov.co",
  "metrodebogota.gov.co",
  "www.upra.gov.co",
  "upra.gov.co",
  "www.datos.gov.co",
  "datos.gov.co",
  "datosabiertos.bogota.gov.co",
]);

function resolveVerifiedGovReplacement(hostname: string): string {
  const host = hostname.toLowerCase();
  if (host.endsWith(".catastrobogota.gov.co") || host.includes("catastro")) {
    return CATASTRO_BOGOTA_EN_LINEA_URL;
  }
  if (
    host.endsWith(".shd.gov.co") ||
    host.includes("haciendabogota") ||
    host.includes("predial")
  ) {
    return SDH_OFICINA_VIRTUAL_URL;
  }
  if (host.endsWith(".igac.gov.co") || host === "igac.gov.co") {
    return IGAC_PORTAL_URL;
  }
  if (host.endsWith(".supernotariado.gov.co") || host.includes("supernotariado")) {
    return SNR_CERTIFICADOS_URL;
  }
  if (host.endsWith(".idu.gov.co") || host === "idu.gov.co") {
    return WEBIDU_URL;
  }
  if (host.endsWith(".ramajudicial.gov.co") || host === "ramajudicial.gov.co") {
    return RAMA_JUDICIAL_URL;
  }
  if (host.endsWith(".sdp.gov.co") || host.includes("sinupot")) {
    return SINUPOT_BOGOTA_URL;
  }
  return GOV_CO_FALLBACK_URL;
}

/**
 * Valida y corrige de forma determinística cualquier URL `.gov.co` en un texto saliente.
 * - Si el host está en `ALLOWED_GOV_CO_HOSTS`, deja intacta la URL original.
 * - Si el host NO está en la lista blanca (ej. subdominios alucinados), la reemplaza
 *   por la URL oficial verificada correspondiente o `https://www.gov.co`.
 * - Preserva puntuación final y deja intactas URLs que no sean `.gov.co`.
 */
export function sanitizeOfficialGovUrls(text: string): string {
  if (!text || typeof text !== "string") return "";

  return text.replace(
    /https?:\/\/[^\s<>"'\)\]]+\.gov\.co[^\s<>"'\)\]]*/gi,
    (rawMatch) => {
      const trailingMatch = rawMatch.match(/([.,;:!?]+)$/);
      const trailingPunct = trailingMatch ? trailingMatch[1] : "";
      const candidateUrl = trailingPunct
        ? rawMatch.slice(0, -trailingPunct.length)
        : rawMatch;

      let parsed: URL;
      try {
        parsed = new URL(candidateUrl);
      } catch {
        return rawMatch;
      }

      const host = parsed.hostname.toLowerCase();
      if (!host.endsWith(".gov.co") && host !== "gov.co") {
        return rawMatch;
      }
      if (ALLOWED_GOV_CO_HOSTS.has(host)) {
        return rawMatch;
      }

      const replacement = resolveVerifiedGovReplacement(host);
      return `${replacement}${trailingPunct}`;
    },
  );
}
