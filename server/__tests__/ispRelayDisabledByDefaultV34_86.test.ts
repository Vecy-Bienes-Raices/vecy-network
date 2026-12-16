import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  detectTigoMovistarOperatorMessage,
  isIspRelayActive,
  resetIspRelayStateForTests,
} from "../_core/jania/ispOperatorRelayService";
import { processPrivateDmConversationalMessage } from "../_core/jania/handlers/dmHandler";

describe("v34.86 — Relay ISP Tigo/Movistar apagado por defecto y blindaje contra falsos positivos", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetIspRelayStateForTests();
    delete process.env.ISP_RELAY_ENABLED;
    delete process.env.ISP_RELAY_UNTIL_ISO;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetIspRelayStateForTests();
    vi.restoreAllMocks();
  });

  it("1. Permanece apagado por defecto cuando ISP_RELAY_ENABLED no está habilitado explícitamente", () => {
    const now = new Date("2026-12-16T12:30:00-05:00");
    expect(isIspRelayActive(now).active).toBe(false);

    const officialLine = detectTigoMovistarOperatorMessage({
      senderId: "573003330000@s.whatsapp.net",
      rawPhone: "573003330000",
      verifiedBizName: "Tigo Colombia",
      body: "Hola, somos técnicos de instalación de fibra óptica Tigo.",
      now,
    });
    expect(officialLine.matched).toBe(false);
  });

  it("2. Incluso con ISP_RELAY_ENABLED=true, jamás confunde perfiles inmobiliarios o cartas PH (caso Luz González)", () => {
    process.env.ISP_RELAY_ENABLED = "true";
    const now = new Date("2026-12-16T12:30:00-05:00");

    const luzCase = detectTigoMovistarOperatorMessage({
      senderId: "573142021444@s.whatsapp.net",
      rawPhone: "573142021444",
      pushName: "Servicios inmobiliarios Luz Gonzalez",
      body:
        "Claro que sí, Luz. En la carta del consejo y propiedad horizontal el técnico recomendó revisión del servicio e instalación, ¿será que citamos la Ley 675 al propietario?",
      now,
    });
    expect(luzCase.matched).toBe(false);

    const luzGreeting = detectTigoMovistarOperatorMessage({
      senderId: "573142021444@s.whatsapp.net",
      rawPhone: "573142021444",
      pushName: "Servicios inmobiliarios Luz Gonzalez",
      body: "Jania hola 👋",
      now,
    });
    expect(luzGreeting.matched).toBe(false);

    const realTech = detectTigoMovistarOperatorMessage({
      senderId: "573118887766@s.whatsapp.net",
      rawPhone: "573118887766",
      pushName: "Jhonatan Cuadrilla",
      body: "Buenas tardes, somos los técnicos asignados a su orden de instalación, vamos en camino para verificar el servicio.",
      now,
    });
    expect(realTech.matched).toBe(true);
  });

  it("3. En processPrivateDmConversationalMessage no dispara relay ni silencia mensajes cuando ISP_RELAY_ENABLED no está activo", async () => {
    delete (global as any).__lastIspRelayToEduardo;
    const reply = await processPrivateDmConversationalMessage(
      "Hola JanIA, ¿cómo estás? Necesito validar si tienes cita de instalación técnica.",
      "573142021444@s.whatsapp.net",
      "Servicios inmobiliarios Luz Gonzalez",
    );
    expect((global as any).__lastIspRelayToEduardo).toBeUndefined();
    expect(typeof reply).toBe("string");
  });
});
