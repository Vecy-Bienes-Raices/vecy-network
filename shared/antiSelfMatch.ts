const GENERIC_BROKER_TOKENS = new Set([
  "asesor",
  "asesora",
  "agente",
  "colega",
  "usuario",
  "broker",
  "propietario",
  "propietaria",
  "cliente",
  "desconocido",
  "desconocida",
  "administrador",
  "administradora",
  "admin",
  "vecy",
  "jania",
  "test",
  "ficticio",
  "ficticia",
  "comprador",
  "compradora",
  "captador",
  "captadora",
  "vendedor",
  "vendedora",
  "arrendador",
  "arrendatario",
  "inmobiliaria",
  "inmobiliario",
  "sin",
  "nombre",
  "anonimo",
  "anonima",
  "red",
  "portal",
]);

const IGNORED_MENTION_HANDLES = new Set([
  "jania",
  "todos",
  "all",
  "vecy",
  "gmail",
  "hotmail",
  "outlook",
  "yahoo",
  "icloud",
  "proton",
  "vecygroup",
]);

function stripAccentsLower(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeRealBrokerName(rawName: unknown): string | null {
  if (typeof rawName !== "string") return null;
  let cleaned = stripAccentsLower(rawName)
    .replace(/^[~@\s]+/, "")
    .replace(/^(?:asesor(?:a)?|agente|br[oó]ker|broker|inmobiliaria)\b[\s:.-]*/i, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned.length < 7) return null;
  if (/^\d+$/.test(cleaned.replace(/\s/g, ""))) return null;

  const words = cleaned.split(" ").filter((w) => w.length >= 2 && !/^\d+$/.test(w));
  if (words.length < 2) return null;

  const nonGenericWords = words.filter((w) => !GENERIC_BROKER_TOKENS.has(w));
  if (nonGenericWords.length < 2) return null;

  return nonGenericWords.join(" ");
}

function extractAgencyHandles(text: string): string[] {
  const handles: string[] = [];
  const raw = stripAccentsLower(text);
  const regex = /(?:^|[\s(*"'])@([a-z0-9_.]{5,})/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const rawHandle = (match[1] || "").replace(/[._]+$/g, "");
    const compact = rawHandle.replace(/[._]/g, "");
    if (compact.length < 5) continue;
    if (IGNORED_MENTION_HANDLES.has(compact) || IGNORED_MENTION_HANDLES.has(rawHandle)) continue;
    if (/^\d+$/.test(compact)) continue;
    if (!handles.includes(compact)) {
      handles.push(compact);
    }
  }
  return handles;
}

/**
 * Detecta si una Oferta y una Demanda pertenecen al mismo asesor o a la misma inmobiliaria
 * (por nombre real completo en ambas puntas o por @handle de inmobiliaria compartido),
 * incluso cuando el asesor publica desde líneas telefónicas distintas.
 */
export function detectSameBrokerOrAgencySelfMatch(
  req: any,
  prop: any,
): { isSelfMatch: boolean; reason?: string } {
  if (!req || !prop) return { isSelfMatch: false };

  // 1. Coincidencia de nombre real de asesor (nombre + apellido no genéricos)
  const reqBrokerCandidates = [req.nombreUsuarioWhatsapp, req.brokerName]
    .map(normalizeRealBrokerName)
    .filter(Boolean) as string[];
  const propBrokerCandidates = [prop.nombreUsuarioWhatsapp, prop.brokerName]
    .map(normalizeRealBrokerName)
    .filter(Boolean) as string[];

  for (const rName of reqBrokerCandidates) {
    for (const pName of propBrokerCandidates) {
      if (rName === pName) {
        return {
          isSelfMatch: true,
          reason: "Auto-match bloqueado: mismo asesor en Oferta y Demanda",
        };
      }
    }
  }

  // 2. Coincidencia de @handle / marca de inmobiliaria en texto o nombre
  const reqTextCombined = [req.rawText, req.description, req.name, req.nombreUsuarioWhatsapp, req.brokerName]
    .filter(Boolean)
    .join(" ");
  const propTextCombined = [prop.rawText, prop.description, prop.name, prop.nombreUsuarioWhatsapp, prop.brokerName]
    .filter(Boolean)
    .join(" ");

  const reqCompactAll = stripAccentsLower(reqTextCombined).replace(/[^a-z0-9]/g, "");
  const propCompactAll = stripAccentsLower(propTextCombined).replace(/[^a-z0-9]/g, "");

  const reqHandles = extractAgencyHandles(reqTextCombined);
  const propHandles = extractAgencyHandles(propTextCombined);

  for (const h of reqHandles) {
    if (propHandles.includes(h) || (propCompactAll && propCompactAll.includes(h))) {
      return {
        isSelfMatch: true,
        reason: "Auto-match bloqueado: misma inmobiliaria en Oferta y Demanda",
      };
    }
  }

  for (const h of propHandles) {
    if (reqCompactAll && reqCompactAll.includes(h)) {
      return {
        isSelfMatch: true,
        reason: "Auto-match bloqueado: misma inmobiliaria en Oferta y Demanda",
      };
    }
  }

  return { isSelfMatch: false };
}
