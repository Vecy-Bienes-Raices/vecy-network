import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import {
  analyzeGroup1VideoListing,
  buildBlueMentionTag,
  buildGroup1QueryRedirectMessage,
  buildGroup2Or3ListingRedirectMessage,
  buildGroupAllMentions,
  buildGroupDeleteKey,
  buildNormalizedChatStateNode,
  detectExternalInvitationOrSocialPromo,
  detectGroupAddressingMode,
  detectServiceSelfPromotion,
  evaluateGroupMediaModerationDecision,
  evaluateGroupModerationPolicy,
  isBotGroupAdmin,
  isSenderGroupAdmin,
} from "../_core/jania/groupModerationService";
import { VECY_OFFICIAL_GROUPS } from "../../shared/const";

describe("Moderación Real de Grupos, Videos Publicitarios y Menciones @ Azul/@todos (v34.56)", () => {
  it("1. Caso real Finca en Subachoque (video IA en Grupo 1 con '@todos'): NO lo borra, NO dice consulta jurídica, cita con @ azul y pide los 5 requisitos", () => {
    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "@todos",
      hasVideo: true,
      hasImageOrDoc: false,
      senderHadRecentListing: true,
      participantJid: "573112194836@s.whatsapp.net",
      fallbackName: "MERCADO OFERTA PROMOCION",
    });

    expect(decision.action).toBe("GUIDE_VIDEO_KEEP");
    expect(decision.shouldDelete).toBe(false);
    expect(decision.reactionEmoji).toBe("🎬");
    expect(decision.warningMessage).toContain("@573112194836");
    expect(decision.warningMessage).toMatch(/SÍ aceptamos y NO eliminamos videos publicitarios/i);
    expect(decision.warningMessage).not.toMatch(/consulta jurídica, procedimental o de avalúo/i);
    expect(decision.warningMessage).toMatch(/título/i);
    expect(decision.warningMessage).toMatch(/características/i);
    expect(decision.warningMessage).toMatch(/descripción/i);
    expect(decision.warningMessage).toMatch(/contacto/i);
    expect(decision.warningMessage).toMatch(/tercerías.*50\/50/i);
  });

  it("2. Video publicitario de inmueble completo en Grupo 1 se acepta directamente sin amonestación", () => {
    const completeVideoCaption =
      "SE VENDE FINCA GANADERA Y ECOTURÍSTICA EN SUBACHOQUE CUNDINAMARCA. " +
      "Área total 176 hectáreas, 4 alcobas, 3 baños, casa principal, agua propia y potreros planos. " +
      "Valor $4.800 millones negociables. Excelente acceso pavimentado cerca al pueblo. " +
      "Contacto directo WhatsApp 3112194836. Condiciones de colegaje: acepto 50/50 directo, no tercerías.";

    const decision = analyzeGroup1VideoListing({
      text: completeVideoCaption,
      participantJid: "573112194836@s.whatsapp.net",
    });

    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
    expect(decision.reactionEmoji).toBe("👍");
    expect(decision.missingVideoFields).toEqual([]);
  });

  it("3. Autopromoción de servicios inmobiliarios, marketing, política y ventas ajenas se eliminan de ipso facto en Grupo 1, 2 y 3 con @ azul y explicación", () => {
    const promoMarketing = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Somos agencia de marketing inmobiliario, generamos leads calificados con pauta en Meta y Facebook Ads para tus inmuebles",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(promoMarketing.action).toBe("DELETE_AND_WARN");
    expect(promoMarketing.shouldDelete).toBe(true);
    expect(promoMarketing.reactionEmoji).toBe("🚫");
    expect(promoMarketing.warningMessage).toContain("@573001112233");
    expect(promoMarketing.warningMessage).toMatch(/Motivo:/i);
    expect(promoMarketing.warningMessage).toMatch(/¿De qué trata este grupo/i);
    expect(promoMarketing.warningMessage).toMatch(/¿Cómo funciona JanIA aquí\?/i);

    const promoServiceG2 = evaluateGroupModerationPolicy({
      groupKey: "grupo2",
      text: "Ofrezco mis servicios de remodelación y mudanzas en Bogotá, escríbeme ya",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573002223344@s.whatsapp.net",
    });
    expect(promoServiceG2.action).toBe("DELETE_AND_WARN");
    expect(promoServiceG2.shouldDelete).toBe(true);
    expect(promoServiceG2.warningMessage).toContain("@573002223344");
    expect(promoServiceG2.warningMessage).toMatch(/consultas jurídicas, tributarias/i);

    const politicsG3 = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: "Vota por el candidato presidencial este domingo, campaña política nacional",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573003334455@s.whatsapp.net",
    });
    expect(politicsG3.action).toBe("DELETE_AND_WARN");
    expect(politicsG3.shouldDelete).toBe(true);
    expect(politicsG3.warningMessage).toContain("@573003334455");
    expect(politicsG3.warningMessage).toMatch(/Proyecto VECY BIENES RAÍCES/i);
  });

  it("4. Ofertas y demandas legítimas de inmuebles NO disparan falso positivo de autopromoción ni borrado", () => {
    const oferta = "Vendo apartamento en Cedritos Bogotá, 92 m2, 3 alcobas, 2 baños, 2 garajes independientes, valor $460 millones, comparto 50/50. WhatsApp 3105556677";
    const finca = "Se vende finca en Subachoque Cundinamarca 176 hectáreas ideal ganadería o glamping, valor $4.500 millones";
    const demanda = "Busco bodega en arriendo en Zona Industrial Montevideo 600 m2 canon máximo $14 millones";

    expect(detectServiceSelfPromotion(oferta).isSelfPromotion).toBe(false);
    expect(detectServiceSelfPromotion(finca).isSelfPromotion).toBe(false);
    expect(detectServiceSelfPromotion(demanda).isSelfPromotion).toBe(false);

    const resOferta = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: oferta,
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573105556677@s.whatsapp.net",
    });
    expect(resOferta.action).toBe("ALLOW");
    expect(resOferta.shouldDelete).toBe(false);
  });

  it("5. Fundadores (Eduardo y Jani) nunca son borrados ni amonestados", () => {
    const decision = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Video institucional de campaña en Meta Ads para VECY",
      hasVideo: true,
      hasImageOrDoc: false,
      isFounder: true,
      participantJid: "573192919978@s.whatsapp.net",
    });
    expect(decision.action).toBe("ALLOW");
    expect(decision.shouldDelete).toBe(false);
  });

  it("6. isBotGroupAdmin detecta correctamente admin incluso cuando participants usa @lid", () => {
    const participants = [
      { id: "573101234567@s.whatsapp.net", admin: null },
      { id: "167108705018103@lid", admin: "admin" },
    ];
    expect(
      isBotGroupAdmin(participants, { id: "573192919978:15@s.whatsapp.net" }),
    ).toBe(true);
    expect(
      isBotGroupAdmin([{ id: "999999999@s.whatsapp.net", admin: "superadmin" }], { id: "573192919978@s.whatsapp.net" }),
    ).toBe(false);
  });

  it("7. Helpers buildBlueMentionTag, buildGroupAllMentions (@todos sin incluir al bot) y buildGroupDeleteKey", () => {
    const mention = buildBlueMentionTag("573112194836:2@s.whatsapp.net");
    expect(mention.mentionText).toBe("@573112194836");
    expect(mention.mentionJid).toBe("573112194836@s.whatsapp.net");

    const allMentions = buildGroupAllMentions(
      [
        { id: "573192919978@s.whatsapp.net" },
        { id: "167108705018103@lid" },
        { id: "573112194836@s.whatsapp.net" },
        { id: "573157778899@s.whatsapp.net" },
      ],
      ["573192919978:12@s.whatsapp.net"],
    );
    expect(allMentions).toEqual(["573112194836@s.whatsapp.net", "573157778899@s.whatsapp.net"]);

    const delKey = buildGroupDeleteKey("120363260108880069@g.us", { id: "MSG123" }, "573112194836:0@s.whatsapp.net");
    expect(delKey).toEqual({
      remoteJid: "120363260108880069@g.us",
      fromMe: false,
      id: "MSG123",
      participant: "573112194836@s.whatsapp.net",
    });
  });

  it("8. Redirecciones en Grupo 1 y Grupo 2/3 incluyen mención @ azul y enlaces oficiales", () => {
    const g1Redirect = buildGroup1QueryRedirectMessage("573123456789@s.whatsapp.net");
    expect(g1Redirect).toContain("@573123456789");
    expect(g1Redirect).toContain("https://chat.whatsapp.com/");

    const g2Redirect = buildGroup2Or3ListingRedirectMessage("grupo2", "INMUEBLE", "573123456789@lid");
    expect(g2Redirect).toContain("@573123456789");
    expect(g2Redirect).toContain("https://chat.whatsapp.com/FZpr8Ha78pWI7egrmrFhc6");
  });

  it("9. Cableado estático verificado en whatsapp-match.ts para moderación, delete admin LID y @todos", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "server/_core/whatsapp-match.ts"), "utf-8");
    expect(src).toContain("evaluateGroupModerationPolicy");
    expect(src).toContain("deleteGroupMessageAsAdmin");
    expect(src).toContain("isBotGroupAdmin");
    expect(src).toContain("isSenderGroupAdmin");
    expect(src).toContain("buildGroupAllMentions");
    expect(src).toContain("buildNormalizedChatStateNode");
    expect(src).toContain("detectGroupAddressingMode");
    expect(src).toContain("options.mentionAll === true");
  });

  it("10. Invitaciones a Zoom, Meet, transmisiones en vivo, otros grupos/canales y redes sociales externas se eliminan en Grupos 1, 2 y 3", () => {
    const zoomInvite = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Conéctate hoy a nuestro Zoom inmobiliario en https://us02web.zoom.us/j/123456789",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573004445566@s.whatsapp.net",
    });
    expect(zoomInvite.action).toBe("DELETE_AND_WARN");
    expect(zoomInvite.shouldDelete).toBe(true);

    const meetInvite = evaluateGroupModerationPolicy({
      groupKey: "grupo2",
      text: "Reunión abierta por Google Meet aquí: https://meet.google.com/abc-defg-hij",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573004445566@s.whatsapp.net",
    });
    expect(meetInvite.action).toBe("DELETE_AND_WARN");
    expect(meetInvite.shouldDelete).toBe(true);

    const externalGroup = evaluateGroupModerationPolicy({
      groupKey: "grupo3",
      text: "Únete a nuestro canal de Telegram inmobiliario https://t.me/inmobogota",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573004445566@s.whatsapp.net",
    });
    expect(externalGroup.action).toBe("DELETE_AND_WARN");
    expect(externalGroup.shouldDelete).toBe(true);

    const externalSocial = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Sígueme en Instagram https://instagram.com/brokerexterno y suscríbete a https://youtube.com/@agenteexterno",
      hasVideo: false,
      hasImageOrDoc: false,
      participantJid: "573004445566@s.whatsapp.net",
    });
    expect(externalSocial.action).toBe("DELETE_AND_WARN");
    expect(externalSocial.shouldDelete).toBe(true);

    // NO falsos positivos en redes oficiales de VECY ni enlaces del portal vecygroup.com ni ofertas con permuta/opción de compra
    expect(detectExternalInvitationOrSocialPromo("Síguenos en https://www.instagram.com/vecybienesraices/ y https://vecygroup.com").isExternalInvite).toBe(false);
    expect(
      detectExternalInvitationOrSocialPromo(
        "Se ofrece apartamento en arriendo con opción de compra o permuta en Chapinero, ver ficha en https://vecygroup.com/property/101",
      ).isExternalInvite,
    ).toBe(false);
  });

  it("11. Exención total de administradores: línea 3166569719 y cualquier participante admin/@lid en el grupo", () => {
    const participants = [
      { id: "573166569719@s.whatsapp.net", lid: "199888777666555@lid", admin: "superadmin" },
      { id: "573009998877@s.whatsapp.net", admin: "admin" },
      { id: "573001112233@s.whatsapp.net", admin: null },
    ];
    expect(isSenderGroupAdmin(participants, "573166569719@s.whatsapp.net")).toBe(true);
    expect(isSenderGroupAdmin(participants, "199888777666555@lid")).toBe(true);
    expect(isSenderGroupAdmin(participants, "573009998877@s.whatsapp.net")).toBe(true);
    expect(isSenderGroupAdmin(participants, "573001112233@s.whatsapp.net")).toBe(false);
  });

  it("12. buildNormalizedChatStateNode y detectGroupAddressingMode generan <chatstate> correcto para [...] y 🎙️ en DMs y Grupos LID/PN", () => {
    const botUser = { id: "573192919978:15@s.whatsapp.net", lid: "167108705018103:15@lid" };

    const dmLidComposing = buildNormalizedChatStateNode("composing", "225954035179724@lid", botUser, null);
    expect(dmLidComposing).toEqual({
      tag: "chatstate",
      attrs: { from: "167108705018103@lid", to: "225954035179724@lid" },
      content: [{ tag: "composing", attrs: {} }],
    });

    const dmPnRecording = buildNormalizedChatStateNode("recording", "573166569719@s.whatsapp.net", botUser, null);
    expect(dmPnRecording).toEqual({
      tag: "chatstate",
      attrs: { from: "573192919978@s.whatsapp.net", to: "573166569719@s.whatsapp.net" },
      content: [{ tag: "composing", attrs: { media: "audio" } }],
    });

    const lidGroupMeta = {
      addressingMode: "lid",
      participants: [{ id: "167108705018103@lid" }, { id: "225954035179724@lid" }],
    };
    expect(detectGroupAddressingMode(lidGroupMeta)).toBe("lid");

    const grpLidRecording = buildNormalizedChatStateNode("recording", "120363260108880069@g.us", botUser, "lid");
    expect(grpLidRecording).toEqual({
      tag: "chatstate",
      attrs: { from: "167108705018103@lid", to: "120363260108880069@g.us" },
      content: [{ tag: "composing", attrs: { media: "audio" } }],
    });

    const grpPnComposing = buildNormalizedChatStateNode("composing", "120363260108880069@g.us", botUser, "pn");
    expect(grpPnComposing.attrs.from).toBe("573192919978@s.whatsapp.net");
  });

  it("13. Caso real De La Pava Group Inmobiliario: elimina tarjetas '¡Feliz Año 2027!' / 'Sagrada Familia' y protege inmuebles con 'entrega 2027'", () => {
    const ocrExact =
      "Que en este Año 2027 la Sagrada Familia habite en sus hogares, les conceda salud, paz, prosperidad y la sabiduría para construir nuevos sueños en familia. ¡Feliz Año 2027!";

    const textDecision = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: ocrExact,
      hasVideo: false,
      hasImageOrDoc: true,
      participantJid: "105188731928753@lid",
      fallbackName: "De La Pava Group Inmobiliario",
    });
    expect(textDecision.action).toBe("DELETE_AND_WARN");
    expect(textDecision.shouldDelete).toBe(true);
    expect(textDecision.warningMessage).toContain("@105188731928753");
    expect(textDecision.warningMessage).toContain(VECY_OFFICIAL_GROUPS.grupo1.name);
    expect(textDecision.warningMessage).toContain(VECY_OFFICIAL_GROUPS.grupo2.name);
    expect(textDecision.warningMessage).not.toMatch(/\bGrupo\s*[12]\b/i);

    const mediaDecision = evaluateGroupMediaModerationDecision({
      groupKey: "grupo1",
      captionText: "",
      visionResult: {
        isFlyerOrBanner: false,
        classification: "CONSULTA_GENERAL",
        flyerVerbatimText: ocrExact,
      },
      participantJid: "105188731928753@lid",
      fallbackName: "De La Pava Group Inmobiliario",
    });
    expect(mediaDecision.action).toBe("DELETE_AND_WARN");
    expect(mediaDecision.shouldDelete).toBe(true);

    for (const sample of [
      "¡Feliz Año 2027!",
      "Felices fiestas y próspero 2027 para todos",
      "Dios les bendiga su hogar siempre",
    ]) {
      const res = evaluateGroupModerationPolicy({
        groupKey: "grupo1",
        text: sample,
        hasVideo: false,
        hasImageOrDoc: true,
        participantJid: "105188731928753@lid",
      });
      expect(res.action, sample).toBe("DELETE_AND_WARN");
      expect(res.shouldDelete, sample).toBe(true);
    }

    const legitimateOffer = evaluateGroupModerationPolicy({
      groupKey: "grupo1",
      text: "Vendo apartamento 3 alcobas en Cedritos 95 m2 $520 millones, entrega en 2027, ideal para familia",
      hasVideo: false,
      hasImageOrDoc: true,
      participantJid: "573001112233@s.whatsapp.net",
    });
    expect(legitimateOffer.action).toBe("ALLOW");
    expect(legitimateOffer.shouldDelete).toBe(false);
  });
});
