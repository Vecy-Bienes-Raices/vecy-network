import { eq } from "drizzle-orm";
import { pendingSessions } from "../../../drizzle/schema";
import { VECY_OFFICIAL_GROUPS } from "../../../shared/const";
import { getDb } from "../../db";

const CAMPAIGN_SESSION_KEY = "group1_vitrina_campaign_v1";
export const VECY_OFFICIAL_CHANNEL_LINK = "https://whatsapp.com/channel/0029Vb5iYUYCMY0A94zqti1b";
export const VECY_FALLBACK_NEWSLETTER_JID =
  (typeof process !== "undefined" && process.env?.WHATSAPP_CHANNEL_NEWSLETTER_ID) || "canal_oficial@newsletter";

export const GROUP1_VITRINA_ANNOUNCEMENT_TEXT = `🚀 *¡Subimos de nivel en VECY para que cierres más negocios!*

Desde ahora, los inmuebles limpios que publiques en este grupo podrán aparecer *gratis por 15 días* en nuestra vitrina *vecygroup.com* y cruzarse 24/7 con compradores e inversionistas reales mediante *JanIA (IA)* 🤖✨

🔒 *Tu negocio siempre protegido:*
• *JanIA* retira automáticamente teléfonos, correos y marcas antes de publicar en la web.
• Nadie se salta tu punta: cuando haya *MATCH (\`#M…\`)* o un interesado real, *VECY* coordina y protege tu comisión (*40/20/40*).
• ¿Quieres aún más? Regístrate gratis en 👉 https://vecygroup.com/planes

👇 *Vota en la encuesta de abajo* para confirmar si te gusta esta nueva modalidad.

🤝 ¿Te sirve esta red? *Comparte este enlace* con otros agentes serios para multiplicar los cierres del grupo:
${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}`;

export const GROUP1_VITRINA_POLL = {
  question:
    "¿Aceptas que JanIA publique tus ofertas del grupo en vecygroup.com (sin tus datos de contacto) para lograr más MATCH? 🚀",
  options: [
    "✅ Sí, acepto — ¡vamos por más cierres!",
    "🤝 Sí, y ya mismo invito a más colegas",
    "🤔 No lo entiendo, me explican por fa.",
    "🔒 No acepto, mejor excluyanme",
  ] as const,
  selectableCount: 1,
} as const;

export const GROUP2_PROMO_TEXT = `📣 *Novedad en nuestra red VECY: Vitrina Automática con JanIA* 🚀

Ahora las ofertas limpias de nuestro *Grupo 1 oficial* también aparecen *gratis por 15 días* en *vecygroup.com* (sin exponer teléfonos ni marcas) para multiplicar tus *MATCH (#M…)* con comisión protegida *40/20/40*.

👉 *Publica tus ofertas y demandas en el Grupo 1:*
${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}

👉 *Sigue el Canal Oficial VECY para alertas y tips diarios:*
${VECY_OFFICIAL_CHANNEL_LINK}

👉 *Regístrate gratis o elige tu plan en:*
https://vecygroup.com/planes

🤝 ¡Comparte esta comunidad con colegas serios!`;

export const GROUP3_PROMO_TEXT = `🚀 *Avance oficial Proyecto VECY: Portero IA JanIA + Vitrina Automática*

Ya activamos a *JanIA* como Portero Automático: revisa textos y fotos al instante, protege tus contactos y publica gratis por 15 días en *vecygroup.com* para generar más *MATCH (#M…)*.

• Súmate y publica en el Grupo 1: ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}
• Sigue nuestro Canal Oficial: ${VECY_OFFICIAL_CHANNEL_LINK}
• Regístrate gratis o activa tu plan aquí: https://vecygroup.com/planes

🤝 Invita a más agentes a construir la red inmobiliaria inteligente de Colombia.`;

export const CHANNEL_PROMO_TEXT = `🏠 *¡Tu inventario ahora trabaja 24/7 con JanIA en VECY!* 🤖✨

Publica tus inmuebles limpios en nuestro *Grupo 1 oficial* y aparece *gratis por 15 días* en *vecygroup.com* sin exponer tus datos de contacto. ¡Más visibilidad, más *MATCH (#M…)* y comisión protegida *40/20/40*!

👉 Únete y comparte el Grupo 1: ${VECY_OFFICIAL_GROUPS.grupo1.inviteLink}
👉 Regístrate gratis o elige tu plan: https://vecygroup.com/planes`;

export interface VitrinaCampaignRecord {
  sent: boolean;
  sentAt: string | null;
  results: Array<{ target: string; ok: boolean; detail?: string }>;
}

let inMemoryCampaignState: VitrinaCampaignRecord = {
  sent: false,
  sentAt: null,
  results: [],
};

export function resetVitrinaCampaignForTests(): void {
  inMemoryCampaignState = { sent: false, sentAt: null, results: [] };
}

export async function getVitrinaCampaignPreviewAndStatus(): Promise<{
  sent: boolean;
  sentAt: string | null;
  results: Array<{ target: string; ok: boolean; detail?: string }>;
  preview: {
    grupo1Text: string;
    grupo1Poll: typeof GROUP1_VITRINA_POLL;
    grupo2Text: string;
    grupo3Text: string;
    canalText: string;
  };
}> {
  if (process.env.NODE_ENV !== "test" && !inMemoryCampaignState.sent) {
    try {
      const db = await getDb();
      if (db) {
        const rows = await db
          .select()
          .from(pendingSessions)
          .where(eq(pendingSessions.jid, CAMPAIGN_SESSION_KEY))
          .limit(1);
        const parsed = rows[0]?.sessionData as any;
        if (parsed?.sent) {
          inMemoryCampaignState = {
            sent: Boolean(parsed.sent),
            sentAt: parsed.sentAt || null,
            results: Array.isArray(parsed.results) ? parsed.results : [],
          };
        }
      }
    } catch {
      // Continuar con estado en memoria
    }
  }

  return {
    ...inMemoryCampaignState,
    preview: {
      grupo1Text: GROUP1_VITRINA_ANNOUNCEMENT_TEXT,
      grupo1Poll: GROUP1_VITRINA_POLL,
      grupo2Text: GROUP2_PROMO_TEXT,
      grupo3Text: GROUP3_PROMO_TEXT,
      canalText: CHANNEL_PROMO_TEXT,
    },
  };
}

export type CampaignSenderFn = (payload:
  | { kind: "text"; jid: string; text: string }
  | { kind: "poll"; jid: string; question: string; options: string[]; selectableCount: number }
) => Promise<{ ok: boolean; detail?: string }>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchVitrinaCampaignToOfficialChannels(options?: {
  force?: boolean;
  customSender?: CampaignSenderFn;
}): Promise<{
  skippedAlreadySent: boolean;
  sentAt: string;
  results: Array<{ target: string; ok: boolean; detail?: string }>;
}> {
  const current = await getVitrinaCampaignPreviewAndStatus();
  if (current.sent && !options?.force) {
    return {
      skippedAlreadySent: true,
      sentAt: current.sentAt || new Date().toISOString(),
      results: current.results,
    };
  }

  if (process.env.NODE_ENV === "test" && !options?.customSender) {
    throw new Error("En NODE_ENV=test debes proporcionar customSender para simular el envío.");
  }

  let sender: CampaignSenderFn | undefined = options?.customSender;
  let canalJid = VECY_FALLBACK_NEWSLETTER_JID;

  if (!sender) {
    const { janiaMatchBot } = await import("../whatsapp-match");
    if (!janiaMatchBot?.isReady || !janiaMatchBot?.sock) {
      throw new Error("El socket de WhatsApp (Baileys) no está conectado en este momento.");
    }
    canalJid = String((janiaMatchBot as any).channelNewsletterId || VECY_FALLBACK_NEWSLETTER_JID);
    const sock = janiaMatchBot.sock;
    const sentIds = (janiaMatchBot as any).botSentMessageIds as Set<string> | undefined;

    sender = async (payload) => {
      try {
        if (payload.kind === "text") {
          const res = await sock.sendMessage(payload.jid, { text: payload.text });
          if (res?.key?.id && sentIds) sentIds.add(res.key.id);
          return { ok: true, detail: res?.key?.id || "sent" };
        }
        const res = await sock.sendMessage(payload.jid, {
          poll: {
            name: payload.question,
            values: payload.options,
            selectableCount: payload.selectableCount,
          },
        });
        if (res?.key?.id && sentIds) sentIds.add(res.key.id);
        return { ok: true, detail: res?.key?.id || "poll_sent" };
      } catch (err: any) {
        return { ok: false, detail: err?.message || "send_error" };
      }
    };
  }

  const results: Array<{ target: string; ok: boolean; detail?: string }> = [];
  const pause = async () => {
    if (!options?.customSender) await sleep(2600);
  };

  // 1. Grupo 1: Comunicado + Encuesta nativa
  const g1Text = await sender({
    kind: "text",
    jid: VECY_OFFICIAL_GROUPS.grupo1.id,
    text: GROUP1_VITRINA_ANNOUNCEMENT_TEXT,
  });
  results.push({ target: "grupo1_comunicado", ...g1Text });
  await pause();

  const g1Poll = await sender({
    kind: "poll",
    jid: VECY_OFFICIAL_GROUPS.grupo1.id,
    question: GROUP1_VITRINA_POLL.question,
    options: [...GROUP1_VITRINA_POLL.options],
    selectableCount: GROUP1_VITRINA_POLL.selectableCount,
  });
  results.push({ target: "grupo1_encuesta", ...g1Poll });
  await pause();

  // 2. Grupo 2: Propaganda invitando al Grupo 1, Canal y vecygroup.com/planes
  const g2 = await sender({
    kind: "text",
    jid: VECY_OFFICIAL_GROUPS.grupo2.id,
    text: GROUP2_PROMO_TEXT,
  });
  results.push({ target: "grupo2_propaganda", ...g2 });
  await pause();

  // 3. Grupo 3: Propaganda Proyecto VECY
  const g3 = await sender({
    kind: "text",
    jid: VECY_OFFICIAL_GROUPS.grupo3.id,
    text: GROUP3_PROMO_TEXT,
  });
  results.push({ target: "grupo3_propaganda", ...g3 });
  await pause();

  // 4. Canal Oficial
  const ch = await sender({
    kind: "text",
    jid: canalJid,
    text: CHANNEL_PROMO_TEXT,
  });
  results.push({ target: "canal_oficial_propaganda", ...ch });

  const nowIso = new Date().toISOString();
  const anyOk = results.some((r) => r.ok);
  if (anyOk) {
    inMemoryCampaignState = { sent: true, sentAt: nowIso, results };
    if (process.env.NODE_ENV !== "test") {
      try {
        const db = await getDb();
        if (db) {
          const existing = await db
            .select({ jid: pendingSessions.jid })
            .from(pendingSessions)
            .where(eq(pendingSessions.jid, CAMPAIGN_SESSION_KEY))
            .limit(1);
          if (existing.length > 0) {
            await db
              .update(pendingSessions)
              .set({ sessionData: inMemoryCampaignState, updatedAt: new Date() })
              .where(eq(pendingSessions.jid, CAMPAIGN_SESSION_KEY));
          } else {
            await db.insert(pendingSessions).values({
              jid: CAMPAIGN_SESSION_KEY,
              sessionData: inMemoryCampaignState,
            });
          }
        }
      } catch {
        // No bloquear respuesta tras envío exitoso
      }
    }
  }

  return { skippedAlreadySent: false, sentAt: nowIso, results };
}
