import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";
import { ScrollReveal } from "@/components/ScrollReveal";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import {
  Check,
  Crown,
  Sparkles,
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
    <div className="min-h-screen bg-background text-foreground relative flex flex-col">
      <NetworkBackground />
      <Navbar />

      <main className="flex-1 pt-28 pb-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full relative z-10">
        <ScrollReveal>
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary/15 border border-primary/30 text-primary text-xs font-black uppercase tracking-widest mb-4">
              <Sparkles className="w-3.5 h-3.5" />
              SaaS PropTech Colombia — Tope Máximo $200.000 COP/mes
            </span>
            <h1 className="text-3xl sm:text-5xl font-black uppercase tracking-tight mb-4">
              Planes <span className="text-gradient-gold">VECY Network</span>
            </h1>
            <p className="text-zinc-400 text-sm sm:text-base leading-relaxed">
              Empieza gratis publicando inmuebles y requerimientos en VECY TIENDA, o escala a tu portal marca blanca en{" "}
              <span className="text-primary font-semibold">vecygroup.com</span> con Importador URL, CRM IA y Agente JanIA privado.
            </p>

            <div className="mt-7 inline-flex items-center p-1 rounded-xl bg-zinc-900/90 border border-zinc-800">
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                  billingCycle === "monthly"
                    ? "bg-primary text-black shadow"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Mensual
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                className={`px-5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5 ${
                  billingCycle === "annual"
                    ? "bg-primary text-black shadow"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Anual
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                  2 meses gratis
                </span>
              </button>
            </div>
          </div>
        </ScrollReveal>

        <section className="mb-10 rounded-2xl border border-primary/25 bg-zinc-900/80 p-5 sm:p-6">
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
            <a href="/jania" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-black transition-colors hover:bg-primary/90">
              Revisar mi ficha <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          <div className="mt-4 pt-4 border-t border-white/10 grid gap-3 sm:grid-cols-3 text-xs text-zinc-300">
            <div>
              <strong className="text-primary block mb-0.5">1. Plan Vecy Semilla (Gratis)</strong>
              Hasta 5 fichas activas, 8 ingestas IA/mes y alertas en el Grupo Oficial sin costo.
            </div>
            <div>
              <strong className="text-primary block mb-0.5">2. Vigencia de 15 días en vitrina</strong>
              Cada oferta o demanda se mantiene vigente 15 días y se renueva al republicarse.
            </div>
            <div>
              <strong className="text-primary block mb-0.5">3. Planes pagos</strong>
              Activan tu sitio web propio, Agente IA personalizable, Agenda Pro verificada y alertas privadas.
            </div>
          </div>
        </section>

        {user && mySub?.entitlements && (
          <div className="mb-10 rounded-2xl bg-zinc-900/80 border border-primary/30 p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary font-black">
                <ShieldCheck className="w-4 h-4" />
                Tu Suscripción Actual
              </div>
              <p className="text-lg font-black text-white mt-1">
                {mySub.entitlements.plan.name}{" "}
                <span className="text-xs font-mono text-zinc-400">
                  ({currentPlanCode})
                </span>
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Inmuebles activos: <strong className="text-white">{mySub.entitlements.usage.activeProperties}</strong> /{" "}
                {mySub.entitlements.plan.maxActiveProperties < 0 ? "Ilimitados" : mySub.entitlements.plan.maxActiveProperties} ·{" "}
                Requerimientos: <strong className="text-white">{mySub.entitlements.usage.activeRequirements}</strong> /{" "}
                {mySub.entitlements.plan.maxActiveRequirements < 0 ? "Ilimitados" : mySub.entitlements.plan.maxActiveRequirements} ·{" "}
                Importaciones URL ({mySub.entitlements.periodKey}): <strong className="text-white">{mySub.entitlements.usage.urlImportsUsed}</strong> /{" "}
                {mySub.entitlements.plan.maxUrlImportsPerMonth < 0 ? "Ilimitadas" : mySub.entitlements.plan.maxUrlImportsPerMonth}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              {mySub.agency?.slug && (
                <a
                  href={`https://${mySub.agency.slug}.vecygroup.com`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 text-zinc-100"
                >
                  <Globe className="w-3.5 h-3.5 text-primary" />
                  {mySub.agency.slug}.vecygroup.com
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => navigate("/agent-dashboard")}
                className="btn-gold px-4 py-2 text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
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

              return (
                <div
                  key={plan.code}
                  className={`rounded-2xl p-6 flex flex-col justify-between transition-all relative overflow-hidden border ${
                    isFeatured
                      ? "bg-gradient-to-b from-zinc-900 via-zinc-900 to-black border-primary shadow-[0_0_35px_rgba(212,175,55,0.18)]"
                      : "bg-zinc-950/90 border-zinc-800 hover:border-zinc-700"
                  }`}
                >
                  {isFeatured && (
                    <div className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-primary text-black text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                      <Crown className="w-3 h-3" />
                      Recomendado
                    </div>
                  )}

                  <div>
                    <h2 className="text-lg font-black text-white uppercase tracking-tight pr-16">
                      {plan.name}
                    </h2>
                    <p className="text-xs text-zinc-400 mt-2 min-h-[48px] leading-relaxed">
                      {plan.description}
                    </p>

                    <div className="mt-5 pb-5 border-b border-zinc-800">
                      <div className="text-3xl font-black text-primary">
                        {formatCop(displayPrice)}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-semibold mt-1 uppercase tracking-wider">
                        {displayPrice === 0
                          ? "Gratis para siempre"
                          : billingCycle === "annual"
                            ? "COP / año · 2 meses gratis"
                            : "COP / mes · IVA incluido según normativa"}
                      </div>
                    </div>

                    <ul className="mt-5 space-y-2.5 text-xs text-zinc-300">
                      {plan.features.map((feat, idx) => (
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
                            : "bg-zinc-900 hover:bg-zinc-800 text-white border border-zinc-700"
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
                return (
                  <div
                    key={addon.code}
                    className="rounded-2xl bg-zinc-950/90 border border-zinc-800 p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <h3 className="text-base font-black text-white">{addon.name}</h3>
                      <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{addon.description}</p>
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
                      className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white border border-zinc-700 text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer"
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

        {user && Array.isArray(mySub?.recentTransactions) && mySub.recentTransactions.length > 0 && (
          <section className="mt-14 rounded-2xl bg-zinc-950/90 border border-zinc-800 p-5 sm:p-6">
            <h2 className="text-lg font-black uppercase tracking-tight text-white mb-4">
              Historial reciente de pagos
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 uppercase tracking-wider">
                    <th className="py-2 pr-3">Referencia</th>
                    <th className="py-2 pr-3">Plan / Concepto</th>
                    <th className="py-2 pr-3">Valor</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="py-2">Fecha</th>
                  </tr>
                </thead>
                <tbody>
                  {mySub.recentTransactions.map((tx: any) => {
                    const st = String(tx.status || "PENDING").toUpperCase();
                    const statusLabel =
                      st === "APPROVED"
                        ? "Aprobado"
                        : st === "PENDING"
                          ? "Pendiente"
                          : "Rechazado";
                    const statusClass =
                      st === "APPROVED"
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                        : st === "PENDING"
                          ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                          : "bg-red-500/20 text-red-300 border-red-500/30";
                    return (
                      <tr key={tx.id} className="border-b border-zinc-900 text-zinc-200">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-400">{tx.reference}</td>
                        <td className="py-2.5 pr-3 font-semibold uppercase">{tx.planCode}</td>
                        <td className="py-2.5 pr-3 font-bold text-primary">
                          {formatCop(Math.round(Number(tx.amountInCents || 0) / 100))}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${statusClass}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="py-2.5 text-zinc-400">
                          {tx.createdAt ? new Date(tx.createdAt).toLocaleDateString("es-CO") : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}

