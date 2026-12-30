import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";
import { PageHeroHeader } from "@/components/PageHeroHeader";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import {
  Check,
  Crown,
  Building2,
  ShieldCheck,
  Zap,
  Globe,
  Loader2,
  ArrowRight,
  ExternalLink,
} from "lucide-react";

function formatCop(amount: number): string {
  if (amount <= 0) return "$0 COP";
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(amount);
}

const SPANISH_PLAN_COPY: Record<
  string,
  { name: string; description: string; features: string[] }
> = {
  free: {
    name: "Plan Gratis",
    description: "Para empezar sin costo con tu cuenta personal, cruzar negocios en privado y probar VECY.",
    features: [
      "Para 1 persona (tu cuenta personal)",
      "Hasta 5 inmuebles o búsquedas en el motor privado de MATCH (15 días)",
      "8 cargas automáticas al mes con JanIA (texto, foto o enlace)",
      "Bolsa Colaborativa: difunde hasta 5 inmuebles y gana",
      "Avisos de coincidencias (MATCH) en el Grupo Oficial",
      "Agenda básica de visitas",
    ],
  },
  agente_pro: {
    name: "Plan Profesional",
    description: "Para 1 asesor independiente con visibilidad en Tienda Pública, sitio web propio y botón directo a tu WhatsApp.",
    features: [
      "Para 1 asesor independiente",
      "Hasta 40 inmuebles o búsquedas en Tienda pública web (15 días)",
      "50 cargas automáticas al mes con JanIA",
      "Tu sitio web en vecygroup.com/@tu-marca (4 plantillas, tu logo y colores)",
      "Botón flotante directo a tu WhatsApp (tipo Wasi · sin Agente IA)",
      "25 verificaciones de identidad en Agenda al mes",
      "5 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa: sube 10 inmuebles propios y difunde 20",
      "Avisos privados de MATCH por WhatsApp, correo y Grupo Oficial",
    ],
  },
  inmobiliaria_growth: {
    name: "Plan Inmobiliaria",
    description: "El favorito: hasta 5 colegas, tu propio dominio .com/.co y Agente IA 24/7 (solo $25.980/colega).",
    features: [
      "Hasta 5 colegas humanos ($25.980/mes por asesor)",
      "Tu propio Agente IA 24/7 con nombre y avatar libres (1.500 respuestas/mes + 5 avatares IA)",
      "Sitio web corporativo con tu propio dominio (.com / .co)",
      "Hasta 150 inmuebles o búsquedas en Tienda pública web",
      "150 cargas automáticas al mes con JanIA",
      "60 verificaciones de identidad en Agenda al mes",
      "25 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa: sube 35 inmuebles propios y difunde 50",
      "Alertas de MATCH para todo tu equipo + 500 correos certificados/mes",
    ],
  },
  elite_ia: {
    name: "Plan Corporativo IA",
    description: "Marca blanca total (0 % rastro VECY) y máxima capacidad para equipos de hasta 10 colegas ($18.990/colega).",
    features: [
      "Marca blanca total (0 % rastro VECY en web y fichas PDF) + tu propio dominio (.com / .co)",
      "Hasta 10 colegas humanos ($18.990/mes por asesor)",
      "Agente IA de alta capacidad (2.500 respuestas/mes + 10 avatares IA)",
      "Hasta 350 inmuebles o búsquedas en Tienda pública web",
      "250 cargas automáticas al mes con JanIA",
      "100 verificaciones de identidad en Agenda al mes",
      "100 estudios jurídicos de documentos al mes (Tradición y Libertad, escrituras, gravámenes)",
      "Bolsa Colaborativa máxima: sube 100 propios y difunde 100",
      "Prioridad en Mesa de Coincidencias (MATCH) + 1.500 correos certificados/mes",
    ],
  },
};

const SPANISH_ADDON_COPY: Record<string, { name: string; description: string }> = {
  addon_ai_messages_1000: {
    name: "+1.000 respuestas para tu Agente IA",
    description: "Se suma al instante a las respuestas disponibles de tu asistente este mes.",
  },
  addon_agenda_verif_50: {
    name: "+50 verificaciones de identidad en Agenda",
    description: "Saldo adicional para validar identidad y antecedentes en tus citas.",
  },
  addon_extra_seat_1: {
    name: "+1 colega humano adicional en tu equipo",
    description: "Suma otro asesor humano activo a tu cuenta de inmobiliaria o corporativa.",
  },
};

export default function Planes() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [selectedAddon, setSelectedAddon] = useState<string | null>(null);
  const [lastCheckoutRef, setLastCheckoutRef] = useState<string | null>(null);
  const [paymentReturnBanner, setPaymentReturnBanner] = useState<{
    status: string;
    message: string;
    reference?: string;
  } | null>(null);
  const verifiedReturnOnceRef = useRef(false);

  const { data: plans = [], isLoading: loadingPlans } = trpc.billing.listPlans.useQuery();
  const { data: addons = [] } = trpc.billing.listAddons.useQuery();
  const { data: mySub, refetch: refetchMySub } = trpc.billing.mySubscription.useQuery(
    undefined,
    { enabled: Boolean(user) },
  );
  const startCheckoutMutation = trpc.billing.startCheckout.useMutation();
  const startAddonCheckoutMutation = trpc.billing.startAddonCheckout.useMutation();
  const verifyReturnMutation = trpc.billing.verifyReturnPayment.useMutation();

  useEffect(() => {
    if (!user || verifiedReturnOnceRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const paymentRef = params.get("payment_ref") || params.get("addon_ref") || "";
    const txId = params.get("id") || "";
    if (!paymentRef && !txId) return;

    verifiedReturnOnceRef.current = true;
    void (async () => {
      try {
        const res = await verifyReturnMutation.mutateAsync({
          reference: paymentRef || undefined,
          transactionId: txId || undefined,
        });
        setPaymentReturnBanner({
          status: res.status,
          message: res.message,
          reference: res.reference || paymentRef || undefined,
        });
        if (res.status === "APPROVED") {
          toast.success(res.message);
        } else if (res.status === "PENDING") {
          toast.info(res.message);
        } else {
          toast.error(res.message);
        }
        await refetchMySub();
      } catch (err: any) {
        setPaymentReturnBanner({
          status: "PENDING",
          message: err?.message || "Estamos confirmando el estado de tu pago.",
          reference: paymentRef || undefined,
        });
      } finally {
        window.history.replaceState({}, "", "/planes");
      }
    })();
  }, [user]);

  const currentPlanCode = mySub?.entitlements?.plan?.code || (user as any)?.planCode || "free";

  const handleSelectPlan = async (planCode: "free" | "agente_pro" | "inmobiliaria_growth" | "elite_ia") => {
    if (!user) {
      try {
        localStorage.setItem("vecy_login_return_url", "/planes");
      } catch (_) {}
      toast.info("Inicia sesión o crea tu cuenta gratis para activar un plan VECY.");
      navigate("/login?redirect=/planes");
      return;
    }

    setSelectedPlan(planCode);
    try {
      const res = await startCheckoutMutation.mutateAsync({
        planCode,
        billingCycle,
        redirectPath: "/planes",
      });

      setLastCheckoutRef(res.reference);

      if (res.activatedImmediately) {
        toast.success(`Plan ${res.plan.name} activado correctamente ($0 COP).`);
        await refetchMySub();
        return;
      }

      if (res.checkoutUrl) {
        toast.success("Redirigiendo al pago seguro...");
        window.location.href = res.checkoutUrl;
        return;
      }

      toast.info(
        `Orden registrada (${res.reference}). El pago en línea se habilitará muy pronto en producción.`,
      );
      await refetchMySub();
    } catch (err: any) {
      toast.error(err?.message || "No fue posible iniciar la suscripción");
    } finally {
      setSelectedPlan(null);
    }
  };

  const handleSelectAddon = async (addonCode: string) => {
    if (!user) {
      toast.info("Inicia sesión para adquirir una recarga para tu cuenta.");
      navigate("/login?redirect=/planes");
      return;
    }
    setSelectedAddon(addonCode);
    try {
      const res = await startAddonCheckoutMutation.mutateAsync({
        addonCode,
        redirectPath: "/planes",
      });
      setLastCheckoutRef(res.reference);
      if (res.checkoutUrl) {
        toast.success("Redirigiendo al pago seguro...");
        window.location.href = res.checkoutUrl;
        return;
      }
      toast.info(
        `Orden de recarga registrada (${res.reference}). El pago en línea se habilitará muy pronto en producción.`,
      );
      await refetchMySub();
    } catch (err: any) {
      toast.error(err?.message || "No fue posible iniciar la recarga");
    } finally {
      setSelectedAddon(null);
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-foreground relative flex flex-col">
      <NetworkBackground />
      <Navbar />

      <main id="main-content" className="flex-1 relative z-10">
        <PageHeroHeader
          eyebrow="Membresías & Herramientas Pro"
          titleTop="PLANES VECY"
          titleBottom="BIENES RAÍCES"
          subtitle="Empieza gratis hoy o activa tu propio sitio web personalizable, tu Agente IA y trabajo en equipo."
        >
          <div className="mt-4 inline-flex items-center p-1 rounded-xl bg-white/[0.04] border border-[#d4af37]/30">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                billingCycle === "monthly"
                  ? "btn-gold px-5 py-2"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              Mensual
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("annual")}
              className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
                billingCycle === "annual"
                  ? "btn-gold px-5 py-2"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              Anual
              <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${billingCycle === "annual" ? "bg-black/20 text-[#120e03]" : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"}`}>
                2 meses gratis
              </span>
            </button>
          </div>
        </PageHeroHeader>

        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-10 pb-20">

        {user && mySub?.entitlements && (
          <div className="mb-10 rounded-2xl bg-zinc-900/75 backdrop-blur-md border border-primary/30 p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 overflow-hidden">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary font-black">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                Tu Suscripción Actual
              </div>
              <p className="text-lg font-black text-white mt-1 break-words">
                {SPANISH_PLAN_COPY[currentPlanCode]?.name || mySub.entitlements.plan.name}{" "}
                <span className="text-xs font-mono text-zinc-400">
                  ({currentPlanCode})
                </span>
              </p>
              <p className="text-xs text-zinc-300 mt-1 break-words">
                Inmuebles activos: <strong className="text-white">{mySub.entitlements.usage.activeProperties}</strong> /{" "}
                {mySub.entitlements.plan.maxActiveProperties < 0 ? "Ilimitados" : mySub.entitlements.plan.maxActiveProperties} ·{" "}
                Requerimientos: <strong className="text-white">{mySub.entitlements.usage.activeRequirements}</strong> /{" "}
                {mySub.entitlements.plan.maxActiveRequirements < 0 ? "Ilimitados" : mySub.entitlements.plan.maxActiveRequirements} ·{" "}
                Importaciones URL ({mySub.entitlements.periodKey}): <strong className="text-white">{mySub.entitlements.usage.urlImportsUsed}</strong> /{" "}
                {mySub.entitlements.plan.maxUrlImportsPerMonth < 0 ? "Ilimitadas" : mySub.entitlements.plan.maxUrlImportsPerMonth}
              </p>
              {Array.isArray(mySub?.recentTransactions) && mySub.recentTransactions.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate("/agent-dashboard?tab=billing")}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 underline underline-offset-4 cursor-pointer"
                >
                  Ver mi historial de pagos en Mi Panel →
                </button>
              )}
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 sm:gap-3 shrink-0">
              {mySub.agency?.slug && (
                <a
                  href={`https://${mySub.agency.slug}.vecygroup.com`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full sm:w-auto justify-center px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 text-zinc-100 break-all"
                >
                  <Globe className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>{mySub.agency.slug}.vecygroup.com</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              )}
              <button
                type="button"
                onClick={() => navigate("/agent-dashboard")}
                className="btn-gold w-full sm:w-auto justify-center px-4 py-2 text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
              >
                Ir a Mi Panel Agente
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {paymentReturnBanner && (
          <div
            data-testid="payment-return-banner"
            className={`mb-8 rounded-2xl p-4 sm:p-5 border text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
              paymentReturnBanner.status === "APPROVED"
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-100"
                : paymentReturnBanner.status === "PENDING"
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-100"
                  : "bg-red-500/15 border-red-500/40 text-red-100"
            }`}
          >
            <div>
              <p className="font-bold">{paymentReturnBanner.message}</p>
              {paymentReturnBanner.reference && (
                <p className="text-xs opacity-80 font-mono mt-1">
                  Referencia: {paymentReturnBanner.reference}
                </p>
              )}
            </div>
            {paymentReturnBanner.status === "APPROVED" && (
              <button
                type="button"
                onClick={() => navigate("/agent-dashboard")}
                className="btn-gold px-4 py-2 text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                Ir a Mi Panel Agente
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {lastCheckoutRef && !paymentReturnBanner && (
          <div className="mb-8 rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200 flex items-center justify-between gap-4">
            <span>
              Referencia generada: <strong className="font-mono">{lastCheckoutRef}</strong>. Cuando se confirme tu pago, tu plan o recarga se activará automáticamente.
            </span>
          </div>
        )}

        {loadingPlans ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {plans.map((plan) => {
              const isCurrent = currentPlanCode === plan.code;
              const isFeatured = plan.code === "inmobiliaria_growth";
              const displayPrice =
                billingCycle === "annual" ? plan.annualPriceCop : plan.monthlyPriceCop;
              const isBusy = selectedPlan === plan.code && startCheckoutMutation.isPending;
              const copy = SPANISH_PLAN_COPY[plan.code];
              const planName = copy?.name || plan.name;
              const planDescription = copy?.description || plan.description;
              const planFeatures = copy?.features || plan.features;

              return (
                <div
                  key={plan.code}
                  className={`rounded-2xl p-6 flex flex-col justify-between transition-all relative overflow-hidden border backdrop-blur-md ${
                    isFeatured
                      ? "bg-gradient-to-b from-zinc-900/85 via-zinc-900/80 to-black/85 border-primary shadow-[0_0_35px_rgba(212,175,55,0.18)]"
                      : "bg-zinc-950/75 border-zinc-800 hover:border-zinc-700"
                  }`}
                >
                  {isFeatured && (
                    <div className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-primary text-black text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                      <Crown className="w-3 h-3" />
                      Más elegido · Mejor valor
                    </div>
                  )}

                  <div>
                    <h2 className={`text-lg font-black text-white uppercase tracking-tight ${isFeatured ? "pr-28" : ""}`}>
                      {planName}
                    </h2>
                    {plan.code === "agente_pro" && (
                      <p className="text-[11px] font-bold text-zinc-400 mt-1">
                        1 asesor · Sitio @tu-marca + WhatsApp directo
                      </p>
                    )}
                    {plan.code === "inmobiliaria_growth" && (
                      <p className="text-[11px] font-bold text-emerald-400 mt-1">
                        Solo $25.980/mes por colega · Incluye Agente IA 24/7 + Dominio .com/.co
                      </p>
                    )}
                    {plan.code === "elite_ia" && (
                      <p className="text-[11px] font-bold text-primary mt-1">
                        Marca Blanca 0 % VECY · $18.990/mes por colega
                      </p>
                    )}
                    <p className="text-xs text-zinc-300 mt-2 min-h-[40px] leading-relaxed">
                      {planDescription}
                    </p>

                    <div className="mt-5 pb-5 border-b border-zinc-800">
                      <div className="text-3xl font-black text-white">
                        {formatCop(displayPrice)}
                      </div>
                      <div className={`text-[11px] font-semibold mt-1 uppercase tracking-wider ${displayPrice === 0 ? "text-emerald-400" : "text-zinc-400"}`}>
                        {displayPrice === 0
                          ? "Gratis para siempre"
                          : billingCycle === "annual"
                            ? "COP / año · 2 meses gratis"
                            : "COP / mes"}
                      </div>
                    </div>

                    <ul className="mt-5 space-y-2.5 text-xs text-zinc-200">
                      {planFeatures.map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7 pt-4 border-t border-zinc-900">
                    <button
                      type="button"
                      disabled={isBusy || isCurrent}
                      onClick={() => handleSelectPlan(plan.code)}
                      className={`w-full py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all inline-flex items-center justify-center gap-2 cursor-pointer ${
                        isCurrent
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 cursor-default"
                          : isFeatured
                            ? "btn-gold"
                            : "btn-gold-outline"
                      }`}
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Procesando...
                        </>
                      ) : isCurrent ? (
                        <>
                          <Check className="w-4 h-4" />
                          Plan Activo
                        </>
                      ) : plan.monthlyPriceCop === 0 ? (
                        <>
                          <Zap className="w-4 h-4 text-primary" />
                          Empezar gratis
                        </>
                      ) : isFeatured ? (
                        <>
                          <Building2 className="w-4 h-4" />
                          Elegir este plan
                        </>
                      ) : (
                        <>
                          <Building2 className="w-4 h-4" />
                          {currentPlanCode === "free" ? "Activar plan" : "Mejorar mi plan"}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-zinc-400">
          Métodos aceptados: <strong className="text-zinc-200">PSE · Tarjetas débito y crédito · Nequi</strong> · Pago seguro cifrado. Puedes cambiar o cancelar cuando quieras sin perder tus datos.
        </p>

        <section className="mt-12 rounded-2xl border border-primary/25 bg-zinc-900/75 backdrop-blur-md p-5 sm:p-6">
          <div className="grid items-center gap-5 md:grid-cols-[1fr_auto]">
            <div>
              <h2 className="text-xl font-bold text-white">Revisa tu primera ficha con JanIA</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
                Pega un inmueble o un requerimiento. JanIA te ayuda a confirmar los datos que cambian la búsqueda, como el presupuesto total del arriendo o si un parqueadero está asignado.
              </p>
              <p className="mt-2 text-sm text-zinc-300">
                Si un cliente tiene un tope de $4.200.000 con administración, un canon de $3.800.000 más $450.000 excede el presupuesto en $50.000.
              </p>
            </div>
            <a href="/jania" className="btn-gold min-h-11 gap-2 px-5 py-2.5 text-xs">
              Revisar mi ficha <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          <div className="mt-4 pt-4 border-t border-white/10 grid gap-3 sm:grid-cols-3 text-xs text-zinc-300">
            <div>
              <strong className="text-white block mb-0.5">1. Plan Gratis</strong>
              Hasta 5 inmuebles o búsquedas en el motor privado de MATCH con JanIA, 8 cargas al mes y avisos en el Grupo Oficial.
            </div>
            <div>
              <strong className="text-white block mb-0.5">2. Vigencia de 15 días</strong>
              Cada ficha permanece activa 15 días para garantizar inventario real y se renueva fácil al volver a publicarla.
            </div>
            <div>
              <strong className="text-white block mb-0.5">3. Planes pagos</strong>
              Activan tu publicación en la Tienda pública web, tu sitio web propio, Agente IA personalizable, Agenda con verificación y avisos privados.
            </div>
          </div>
        </section>

        {addons.length > 0 && (
          <section className="mt-14">
            <div className="text-center max-w-2xl mx-auto mb-7">
              <h2 className="text-2xl font-black uppercase tracking-tight text-white">
                Paquetes de <span className="text-gradient-gold">recarga opcionales</span>
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 mt-2">
                Si alcanzas el 100 % de tu cuota mensual, suma saldo al instante sin frenar tu operación.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {addons.map((addon) => {
                const isAddonBusy = selectedAddon === addon.code && startAddonCheckoutMutation.isPending;
                const addonCopy = SPANISH_ADDON_COPY[addon.code];
                return (
                  <div
                    key={addon.code}
                    className="rounded-2xl bg-zinc-950/75 backdrop-blur-md border border-zinc-800 p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <h3 className="text-base font-black text-white">{addonCopy?.name || addon.name}</h3>
                      <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{addonCopy?.description || addon.description}</p>
                      <div className="mt-4 text-2xl font-black text-primary">
                        {formatCop(addon.priceCop)}
                        <span className="text-[11px] font-semibold text-zinc-400 ml-1.5">
                          {addon.billingType === "recurring" ? "/ mes" : "pago único"}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isAddonBusy}
                      onClick={() => handleSelectAddon(addon.code)}
                      className="btn-gold-outline w-full py-2.5 text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isAddonBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Continuar al pago
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

