export type AgentAiPresetId =
  | "sofia"
  | "natalia"
  | "juan_pablo"
  | "daniel"
  | "maria"
  | "otro";

export type AgentAiPersonality =
  | "normal"
  | "audaz"
  | "profesional"
  | "extrovertida"
  | "seria"
  | "cordial";

export interface AgentAiPreset {
  id: Exclude<AgentAiPresetId, "otro">;
  name: string;
  gender: "female" | "male";
  genderLabel: "Femenina" | "Masculino";
  voiceLabel: string;
  defaultPersonality: AgentAiPersonality;
  desc: string;
}

export const AGENT_AI_PRESETS: AgentAiPreset[] = [
  {
    id: "sofia",
    name: "Sofía",
    gender: "female",
    genderLabel: "Femenina",
    voiceLabel: "Voz Femenina · Ejecutiva",
    defaultPersonality: "profesional",
    desc: "Consultora ejecutiva, técnica y orientada a cierres",
  },
  {
    id: "natalia",
    name: "Natalia",
    gender: "female",
    genderLabel: "Femenina",
    voiceLabel: "Voz Femenina · Cordial",
    defaultPersonality: "cordial",
    desc: "Cercana, empática y hospitalaria con cada cliente",
  },
  {
    id: "juan_pablo",
    name: "Juan Pablo",
    gender: "male",
    genderLabel: "Masculino",
    voiceLabel: "Voz Masculina · Comercial",
    defaultPersonality: "audaz",
    desc: "Persuasivo, dinámico y enfocado en agendamiento",
  },
  {
    id: "daniel",
    name: "Daniel",
    gender: "male",
    genderLabel: "Masculino",
    voiceLabel: "Voz Masculina · Analítica",
    defaultPersonality: "seria",
    desc: "Directo, preciso en cifras, avalúos y datos técnicos",
  },
  {
    id: "maria",
    name: "María",
    gender: "female",
    genderLabel: "Femenina",
    voiceLabel: "Voz Femenina · Carismática",
    defaultPersonality: "extrovertida",
    desc: "Entusiasta, ágil y cálida en atención 24/7",
  },
];

function normalizeAiName(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+ia$/i, "")
    .replace(/\s+/g, " ");
}

export function resolveAgentAiPresetId(rawName?: string | null): AgentAiPresetId {
  const norm = normalizeAiName(rawName);
  if (norm === "sofia") return "sofia";
  if (norm === "natalia") return "natalia";
  if (norm === "juan pablo") return "juan_pablo";
  if (norm === "daniel") return "daniel";
  if (norm === "maria") return "maria";
  return "otro";
}
