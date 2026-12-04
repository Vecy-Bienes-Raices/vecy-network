import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  INTERACTIVE_TUTORIALS_CATALOG,
  detectInteractiveTutorialRequest,
  formatInteractiveTutorialReply,
} from "../../shared/interactiveTutorialsCatalog";

describe("VECY v34.61 — Biblioteca de Tutoriales Interactivos Paso a Paso ($0 COP)", () => {
  it("1. INTERACTIVE_TUTORIALS_CATALOG contiene las 6 guías oficiales verificadas", () => {
    expect(INTERACTIVE_TUTORIALS_CATALOG.length).toBe(6);
    const allText = JSON.stringify(INTERACTIVE_TUTORIALS_CATALOG);
    expect(allText).toContain("autenticaciondigital.and.gov.co");
    expect(allText).toContain("certificados.supernotariado.gov.co");
    expect(allText).toContain("mapas.bogota.gov.co");
    expect(allText).toContain("oficinavirtual.shd.gov.co");
    expect(allText).toContain("vecygroup.com");
    expect(allText).toContain("316 656 9719");
  });

  it("2. detectInteractiveTutorialRequest identifica los 6 temas y el índice general", () => {
    expect(detectInteractiveTutorialRequest("¿Cómo firmo electrónicamente en Autenticación Digital?")).toBe("firma_electronica");
    expect(detectInteractiveTutorialRequest("Tutorial paso a paso de cómo descargar el CTL en SNR")).toBe("ctl_snr");
    expect(detectInteractiveTutorialRequest("Dónde consulto el CHIP catastral en IDECA Bogotá")).toBe("chip_ideca");
    expect(detectInteractiveTutorialRequest("Cómo sacar el Predial e IDU en Bogotá")).toBe("predial_idu");
    expect(detectInteractiveTutorialRequest("Guía paso a paso de fichas marca blanca y flyers con fotos reales")).toBe("marca_blanca_flyers");
    expect(detectInteractiveTutorialRequest("Explícame cómo publicar bien para activar el Match y códigos #M")).toBe("publicar_match");
    expect(detectInteractiveTutorialRequest("Ver tutoriales")).toBe("indice_tutoriales");
  });

  it("3. Guardas anti-secuestro NO interceptan trámites reales ni pedidos de flyers/contratos", () => {
    expect(detectInteractiveTutorialRequest("Consultar predial CHIP AAA0123ABCD cédula 1020304050")).toBeNull();
    expect(detectInteractiveTutorialRequest("Cómo va el trámite TRM-AB12CD")).toBeNull();
    expect(detectInteractiveTutorialRequest("Anotación #001 Folio de matrícula 50N-123456 CTL")).toBeNull();
    expect(detectInteractiveTutorialRequest("Hazme un flyer de apartamento en Cedritos de $450M")).toBeNull();
    expect(detectInteractiveTutorialRequest("Verifica la cédula 1020304050 en ADRES")).toBeNull();
  });

  it("4. formatInteractiveTutorialReply entrega pasos numerados, enlaces oficiales y personalización", () => {
    const ctlReply = formatInteractiveTutorialReply("ctl_snr", "Carlos");
    expect(ctlReply).toContain("1.");
    expect(ctlReply).toContain("https://certificados.supernotariado.gov.co/");
    expect(ctlReply).toContain("Carlos");
    expect(ctlReply).toContain("316 656 9719");

    const indexReply = formatInteractiveTutorialReply("indice_tutoriales", "Laura");
    expect(indexReply).toContain("Laura");
    expect(indexReply).toContain("Firma Electrónica AND");
    expect(indexReply).toContain("Publicar y MATCH #M...");
  });

  it("5. Auditoría estática de conexión en webChatService.ts, dmHandler.ts, consultingHandler.ts y JanIAConsole.tsx", () => {
    const webSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/webChatService.ts"),
      "utf-8",
    );
    expect(webSrc).toContain("detectInteractiveTutorialRequest");
    expect(webSrc).toContain("formatInteractiveTutorialReply");

    const dmSrc = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/dmHandler.ts"),
      "utf-8",
    );
    expect(dmSrc).toContain("detectInteractiveTutorialRequest");

    const group2Src = fs.readFileSync(
      path.resolve(process.cwd(), "server/_core/jania/handlers/consultingHandler.ts"),
      "utf-8",
    );
    expect(group2Src).toContain("detectInteractiveTutorialRequest");

    const consoleSrc = fs.readFileSync(
      path.resolve(process.cwd(), "client/src/pages/JanIAConsole.tsx"),
      "utf-8",
    );
    expect(consoleSrc).toContain("INTERACTIVE_TUTORIALS_CATALOG");
    expect(consoleSrc).toContain("Tutoriales");
  });
});
