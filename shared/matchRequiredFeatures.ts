import { parseOutdoorAreas } from "./colombianRealEstateParser";

type Features = Record<string, unknown>;
type Listing = {
  rawText?: string | null;
  description?: string | null;
  amenities?: Features | null;
  caracteristicasDeseadas?: Features | null;
  hasBalcony?: boolean;
  hasTerrace?: boolean;
  hasServiceRoom?: boolean;
  demandsCBSMandatory?: boolean;
  balconies?: number;
  terraces?: number;
};

export interface RequiredFeatureCheck {
  label: string;
  demanded: string;
  offered: string;
  matches: boolean;
  question: string;
}

const CLUB = /\bclub\s*house\b/;
const BALCONY = /\bbalcon(?:es)?\b/;
const TERRACE = /\bterrazas?\b/;
const PRIVATE_TERRACE = /\bterrazas?\s+(?:(?:de\s+)?(?:uso\s+)?(?:privad[ao]s?|exclusiv[ao]s?))\b|\bterrazas?[^.!?;\n]{0,36}\buso\s+(?:privado|exclusivo)\b/;
const COMMON_TERRACE = /\bterrazas?\s+(?:comun(?:es|al(?:es)?)?|social(?:es)?|compartid[ao]s?)\b/;
const EACH_BEDROOM_BALCONY = /\bbalcon(?:es)?\b[^.!?;\n]{0,65}\b(?:cada|todas?\s+las)\s+(?:alcobas?|habitacion(?:es)?|dormitorios?)\b|\b(?:cada|todas?\s+las)\s+(?:alcobas?|habitacion(?:es)?|dormitorios?)\s+(?:con|tienen?|cuenta[n]?\s+con)\s+(?:(?:su\s+propio|su|un)\s+)?balcon(?:es)?\b/;
const SOCIAL_BALCONY = /\bbalcon(?:es)?\s+(?:(?:en|para)\s+(?:la\s+)?|(?:en\s+)?cada\s+(?:alcoba|habitacion|dormitorio)\s+y\s+(?:en\s+)?(?:la\s+)?)(?:zona\s+social|area\s+social|salon\s+social|sala(?:\s*[-/]\s*comedor)?)\b|\b(?:zona\s+social|area\s+social|salon\s+social|sala(?:\s*[-/]\s*comedor)?)\s+con\s+(?:un\s+)?balcon\b/;
const SERVICE_ROOM = /\b(?:cuarto|alcoba|habitacion)\s+(?:(?:de|del|para\s+el)\s+)?servicio\b/;
const SERVICE_BATH = /\bbano\s+(?:(?:de|del)\s+)?servicio\b/;
const COMPLETE_SERVICE = /\bc\.?\s*b\.?\s*s\b|\b(?:cuarto|alcoba|habitacion)\s+y\s+bano\s+de\s+servicio\b|\b(?:cuarto|alcoba|habitacion)\s+(?:de\s+)?servicio\s+(?:con|y)\s+(?:(?:su|un)\s+)?bano\b(?!\s+(?:social|comun(?:al)?|compartido|separado)\b)(?:\s+(?:privado|propio|interno|en\s+suite))?|\b(?:cuarto|alcoba|habitacion)\s+con\s+bano\s+(?:para\s+el|de)\s+servicio\b/;
const NO_SERVICE_BATH = /\b(?:cuarto|alcoba|habitacion)\s+(?:de\s+)?servicio\s+sin\s+bano\b|\b(?:sin|no\s+tiene)\s+bano\s+(?:de\s+)?servicio\b|\b(?:cbs|cuarto\s+y\s+bano\s+de\s+servicio)\s*,?\s*\(?sin\s+bano\b/;
const COUNTS: Record<string, number> = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[*_~]/g, "");
}

function affirmed(text: string, pattern: RegExp, isDemand = false): boolean {
  const candidates = text.matchAll(new RegExp(pattern.source, "g"));
  for (const candidate of candidates) {
    const before = text.slice(0, candidate.index).split(/[.!?;,\n]/).at(-1) || "";
    const after = text.slice(candidate.index + candidate[0].length).split(/[.!?;,\n]/)[0] || "";
    if (/\b(?:sin|no|no\s+tiene|no\s+hay|no\s+(?:cuenta|dispone)\s+con|carece\s+de|cero|no\s+requiere)\s+(?:(?:un[ao]?|el|la|ningun[ao]?)\s+)?$/.test(before)) continue;
    if (/^\s*[:=]\s*(?:no\b|n\/a\b|n\/e\b|false\b)/.test(after)) continue;
    if (!isDemand && /\b(?:cerca\s+(?:de(?:l)?|a(?:l)?)|vecino\s+a|frente\s+a)\s*(?:(?:la|el|un)\s+)?$/.test(before)) continue;
    if (isDemand && (/\b(?:ojala|preferible(?:mente)?|deseable|opcional|ideal(?:mente)?|preferencia)\b[^:]{0,25}:?\s*$/.test(before) ||
      /^\s*\(?(?:deseable|opcional|no\s+(?:es\s+)?(?:indispensable|obligatori[oa]))\b/.test(after))) continue;
    return true;
  }
  return false;
}

function structuredYes(value: unknown): boolean {
  return value === true || (typeof value === "string" && /^(?:si|yes|true|obligatorio|indispensable)$/.test(normalize(value).trim()));
}

function recordedText(value: unknown): string {
  return typeof value === "string" ? normalize(value) : "";
}

export function readMatchStrata(text: string, recorded: unknown): number[] {
  const clean = normalize(text);
  const named = "(?:[1-6]|uno|dos|tres|cuatro|cinco|seis)";
  const explicit = clean.match(new RegExp(`\\b(?:estratos?|estr\\.)\\s*:?[ \\t]*(${named}(?:[ \\t]*(?:,|/|o|y)[ \\t]*${named})*)\\b`));
  const source = explicit?.[1] ?? (Array.isArray(recorded) ? recorded.join(",") : String(recorded ?? ""));
  if (/\b(?:cualquier\s+estrato|sin\s+(?:exigencia\s+de\s+)?estrato|estrato\s+flexible)\b/.test(clean)) return [];
  const matches = source.match(new RegExp(`\\b${named}\\b`, "g")) || [];
  return [...new Set(matches.map(value => COUNTS[value] ?? Number(value)))];
}

function unitCount(text: string, feature: "balcon" | "terraza"): number {
  const unit = feature === "balcon" ? "balcon(?:es)?" : "terrazas?";
  const count = text.match(new RegExp(`\\b(\\d+|un[ao]?|dos|tres|cuatro|cinco|seis)[ \\t]+${unit}\\b`))?.[1];
  if (count) return COUNTS[count] ?? Number(count);
  return new RegExp(`\\b${feature === "balcon" ? "balcones" : "terrazas"}\\b`).test(text) ? 2 : 1;
}

const OTHER_FEATURES = [
  { label: "Ascensor", key: "ascensor", pattern: /\bascensor(?:es)?\b/ },
  { label: "Piscina", key: "piscina", pattern: /\bpiscinas?\b/ },
  { label: "Gimnasio", key: "gimnasio", pattern: /\b(?:gimnasio|gym)\b/ },
  { label: "Chimenea", key: "chimenea", pattern: /\bchimeneas?\b/ },
  { label: "Estudio", key: "estudio", pattern: /\b(?:estudio|estar\s+de\s+tv|sala\s+de\s+tv)\b/ },
  { label: "Depósito", key: "deposito", pattern: /\b(?:deposito|cuarto\s+util)\b/ },
  { label: "Patio", key: "patio", pattern: /\bpatio\b/ },
  { label: "Jardín", key: "jardin", pattern: /\bjardin\b/ },
  { label: "Carga para vehículo eléctrico", key: "cargaVehiculoElectrico", pattern: /\b(?:carga(?:dor)?|punto\s+de\s+carga)\s+(?:(?:para|de)\s+)?(?:vehiculo|carro)\s+electrico\b/ },
];

function insistedOn(text: string, pattern: RegExp): boolean {
  const required = "(?:indispensables?|obligatori[oa]s?|imprescindibles?|innegociables?|excluyentes?|si\\s+o\\s+si)";
  const labeled = text.matchAll(/\b(?:indispensables?|obligatori[oa]s?|imprescindibles?|innegociables?)\s*:\s*([^.!?\n]+)/g);
  for (const block of labeled) {
    const criteria = block[1].split(/\b(?:deseables?|opcionales?|preferencias?)\s*:/)[0];
    if (affirmed(criteria, pattern, true)) return true;
  }
  return affirmed(text, new RegExp(`\\b(?:debe\\s+(?:tener|contar\\s+con)|exige|requiere|${required})\\s*:?[ \\t]*(?:un[ao]?\\s+)?${pattern.source}|${pattern.source}[ \\t]*${required}\\b`));
}

export function checkRequiredFeatures(requirement: Listing, property: Listing): RequiredFeatureCheck[] {
  const req = normalize(requirement.rawText || "");
  const prop = normalize(property.rawText || property.description || "");
  const want = requirement.caracteristicasDeseadas || {};
  const have = property.amenities || {};
  const checks: RequiredFeatureCheck[] = [];
  const add = (label: string, demanded: string, offered: string, matches: boolean, question: string) =>
    checks.push({ label, demanded, offered, matches, question });

  const reqClub = affirmed(req, CLUB, true) || structuredYes(want.clubHouse);
  const propClub = affirmed(prop, CLUB) || (!CLUB.test(prop) && structuredYes(have.clubHouse));
  if (reqClub) {
    add("Club House", "Conjunto o edificio con Club House", propClub ? "Club House confirmado" : "Club House por confirmar", propClub,
      "¿El conjunto o edificio cuenta con Club House?");
  }

  const reqService = `${req}\n${recordedText(want.cuartoBanoServicio)}`;
  const propService = `${prop}\n${recordedText(have.cuartoBanoServicio)}`;
  const reqCompleteService = affirmed(reqService, COMPLETE_SERVICE, true) || structuredYes(want.cbs) || requirement.demandsCBSMandatory === true;
  const reqRoom = affirmed(reqService, SERVICE_ROOM, true);
  const reqBath = affirmed(reqService, SERVICE_BATH, true);
  if (reqCompleteService || reqRoom || reqBath) {
    const explicitService = COMPLETE_SERVICE.test(prop) || SERVICE_ROOM.test(prop) || SERVICE_BATH.test(prop);
    const propCompleteService = !NO_SERVICE_BATH.test(propService) &&
      (affirmed(explicitService ? prop : propService, COMPLETE_SERVICE) || (!explicitService && structuredYes(have.cbs)));
    const propRoom = propCompleteService || affirmed(propService, SERVICE_ROOM) || (!explicitService && property.hasServiceRoom === true);
    const propBath = propCompleteService || affirmed(propService, SERVICE_BATH);
    const completeRequired = reqCompleteService || (reqRoom && reqBath);
    add("Cuarto de Servicio (CBS)", completeRequired ? "Cuarto y baño de servicio" : reqRoom ? "Cuarto de servicio" : "Baño de servicio",
      propCompleteService ? "Cuarto y baño de servicio confirmados" : propRoom && propBath ? "Cuarto y baño sin vínculo confirmado" : propRoom ? "Solo cuarto de servicio acreditado" :
        propBath ? "Solo baño de servicio acreditado" : "Servicio por confirmar",
      completeRequired ? propCompleteService : reqRoom ? propRoom : propBath,
      completeRequired ? "¿El cuarto de servicio cuenta con su propio baño?" : reqRoom ?
        "¿El inmueble cuenta con cuarto de servicio?" : "¿El inmueble cuenta con baño de servicio?");
  }

  const reqBalcony = affirmed(req, BALCONY, true) || requirement.hasBalcony === true || structuredYes(want.balcon);
  const reqTerrace = affirmed(req, TERRACE, true) || requirement.hasTerrace === true || structuredYes(want.terraza);
  if (reqBalcony || reqTerrace) {
    const reqExt = parseOutdoorAreas(req);
    const propExt = parseOutdoorAreas(prop);
    const terraceIsPrivate = affirmed(req, PRIVATE_TERRACE, true) || structuredYes(want.terrazaPrivada);
    const propPrivateTerrace = affirmed(prop, PRIVATE_TERRACE) ||
      (!TERRACE.test(prop) && structuredYes(have.terrazaPrivada));
    const propBalcony = affirmed(prop, BALCONY) || (!BALCONY.test(prop) && (property.hasBalcony === true || structuredYes(have.balcon)));
    const propTerrace = affirmed(prop, TERRACE) || (!TERRACE.test(prop) && (property.hasTerrace === true || structuredYes(have.terraza) || propPrivateTerrace));
    const everyBedroom = affirmed(req, EACH_BEDROOM_BALCONY, true);
    const socialArea = affirmed(req, SOCIAL_BALCONY, true);
    const offeredBedrooms = affirmed(prop, EACH_BEDROOM_BALCONY);
    const offeredSocial = affirmed(prop, SOCIAL_BALCONY);
    const minimumBalconies = unitCount(req, "balcon");
    const minimumTerraces = unitCount(req, "terraza");
    const statedBalconies = BALCONY.test(prop) ? unitCount(prop, "balcon") : Number(property.balconies) || 1;
    const offeredBalconies = propBalcony ? Math.max(statedBalconies, offeredBedrooms && offeredSocial ? 2 : 1) : 0;
    const offeredTerraces = propTerrace ? (TERRACE.test(prop) ? unitCount(prop, "terraza") : Number(property.terraces) || 1) : 0;
    const balconyMinArea = reqExt.balconyArea || Number(want.areaBalcon) || 0;
    const terraceMinArea = reqExt.terraceArea || Number(want.areaTerraza) || 0;
    const balconyArea = propExt.balconyArea || Number(have.areaBalcon) || 0;
    const terraceArea = propExt.terraceArea || Number(have.areaTerraza) || 0;
    const balconyMatches = offeredBalconies >= minimumBalconies && balconyArea >= balconyMinArea
      && (!everyBedroom || offeredBedrooms) && (!socialArea || offeredSocial);
    const propTerraceCommonOnly = affirmed(prop, COMMON_TERRACE) && !propPrivateTerrace;
    const reqAcceptsCommonTerrace = affirmed(req, COMMON_TERRACE, true);
    const terraceMatches = offeredTerraces >= minimumTerraces && terraceArea >= terraceMinArea
      && (!terraceIsPrivate || propPrivateTerrace)
      && (!propTerraceCommonOnly || reqAcceptsCommonTerrace);
    const either = /\b(?:balcon(?:es)?\s+o\s+terrazas?|terrazas?\s+(?:privadas?\s+)?o\s+balcon(?:es)?)\b/.test(req);

    const balconyDemand = `${minimumBalconies === 1 ? "Balcón" : `${minimumBalconies} balcones`}${everyBedroom ? " en cada habitación" : ""}${socialArea ? (everyBedroom ? " y en zona social" : " en zona social") : ""}${balconyMinArea ? ` de al menos ${balconyMinArea} m²` : ""}`;
    const terraceDemand = `${minimumTerraces === 1 ? "Terraza" : `${minimumTerraces} terrazas`}${terraceIsPrivate ? (minimumTerraces === 1 ? " privada" : " privadas") : ""}${terraceMinArea ? ` de al menos ${terraceMinArea} m²` : ""}`;
    const balconyOffer = offeredBalconies ? `${offeredBalconies === 1 ? "Balcón" : `${offeredBalconies} balcones`}${offeredBedrooms ? " en cada habitación" : ""}${offeredSocial ? (offeredBedrooms ? " y en zona social" : " en zona social") : ""}${balconyArea ? ` de ${balconyArea} m²` : ""}` : "Balcón sin acreditar";
    const terraceOffer = offeredTerraces ? `${offeredTerraces === 1 ? "Terraza" : `${offeredTerraces} terrazas`}${propPrivateTerrace ? " de uso privado" : affirmed(prop, COMMON_TERRACE) ? " de uso común" : ""}${terraceArea ? ` de ${terraceArea} m²` : ""}` : "Terraza sin acreditar";

    add("Espacio Exterior (Balcón / Terraza)",
      [reqBalcony ? balconyDemand : "", reqTerrace ? terraceDemand : ""].filter(Boolean).join(either ? " o " : " y "),
      [reqBalcony || offeredBalconies ? balconyOffer : "", reqTerrace || offeredTerraces ? terraceOffer : ""].filter(Boolean).join(" · "),
      either ? balconyMatches || terraceMatches : (!reqBalcony || balconyMatches) && (!reqTerrace || terraceMatches),
      either ? "¿Qué balcón o terraza tiene el inmueble y cuáles son sus características?" :
        reqBalcony && !balconyMatches ? `¿Me confirmas si el inmueble tiene ${balconyDemand.toLowerCase()}?` :
          `¿Me confirmas si el inmueble tiene ${terraceDemand.toLowerCase()}?`);
  }

  for (const feature of OTHER_FEATURES) {
    if (!insistedOn(req, feature.pattern) && want[feature.key] !== "obligatorio" && want[feature.key] !== "indispensable") continue;
    const found = affirmed(prop, feature.pattern) || (!feature.pattern.test(prop) && structuredYes(have[feature.key]));
    add(feature.label, `Exige ${feature.label}`, found ? "Confirmado en la oferta" : "Por confirmar", found,
      `¿El inmueble cuenta con ${feature.label.toLowerCase()}?`);
  }
  return checks;
}
