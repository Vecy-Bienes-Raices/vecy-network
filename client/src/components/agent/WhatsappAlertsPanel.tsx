import React, { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Bell, CheckCircle2, Loader2, Mail, MessageSquare, ShieldCheck, Smartphone } from "lucide-react";

export default function WhatsappAlertsPanel() {
  const { data, isLoading, refetch } = trpc.agent.getWhatsappAndAlertSettings.useQuery();
  const requestOtpMut = trpc.agent.requestWhatsappLinkOtp.useMutation();
  const verifyOtpMut = trpc.agent.verifyWhatsappLinkOtp.useMutation();
  const updatePrefsMut = trpc.agent.updateMatchAlertPrefs.useMutation();

  const [phoneInput, setPhoneInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [prefs, setPrefs] = useState({ group1: true, whatsappDm: true, email: true });

  useEffect(() => {
    if (data) {
      if (data.whatsappPhoneE164 && !phoneInput) setPhoneInput(data.whatsappPhoneE164);
      setPrefs(data.matchAlertPrefs);
    }
  }, [data]);

  const allowed = new Set(data?.allowedChannels || ["group1"]);
  const isVerified = Boolean(data?.whatsappVerifiedAt);

  const handleRequestOtp = async () => {
    if (!phoneInput.trim()) {
      toast.error("Escribe tu número de WhatsApp en formato +57…");
      return;
    }
    try {
      const res = await requestOtpMut.mutateAsync({ phone: phoneInput.trim() });
      setOtpSent(true);
      if (res.delivered) {
        toast.success(`JanIA te envió el código de 6 dígitos al ${res.phoneE164}.`);
      } else {
        toast.info("Código generado. Si no te llega en 30 segundos, verifica que tu WhatsApp pueda recibir mensajes de JanIA.");
      }
      await refetch();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo enviar el código de verificación.");
    }
  };

  const handleVerifyOtp = async () => {
    if (otpInput.replace(/\D/g, "").length !== 6) {
      toast.error("Ingresa el código de 6 dígitos.");
      return;
    }
    try {
      const res = await verifyOtpMut.mutateAsync({ code: otpInput.trim() });
      toast.success(`WhatsApp verificado correctamente (${res.phoneE164}).`);
      setOtpSent(false);
      setOtpInput("");
      await refetch();
    } catch (err: any) {
      toast.error(err?.message || "Código inválido o vencido.");
    }
  };

  const handleSavePrefs = async (next: { group1: boolean; whatsappDm: boolean; email: boolean }) => {
    setPrefs(next);
    try {
      await updatePrefsMut.mutateAsync(next);
      toast.success("Preferencias de alertas guardadas.");
      await refetch();
    } catch (err: any) {
      toast.error(err?.message || "No se pudieron guardar tus preferencias.");
    }
  };

  if (isLoading) return null;

  return (
    <div className="mb-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="rounded-2xl border border-primary/25 bg-zinc-950/90 p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              WhatsApp Vinculado
            </h3>
          </div>
          {isVerified ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" /> Verificado
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Pendiente de verificar
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-400 mb-3">
          Cuando publiques en el Grupo Oficial, JanIA reconocerá tu número, asociará la ficha a tu cuenta y te enviará el enlace para subir fotos y portada.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="+57 300 000 0000"
            className="flex-1 bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={requestOtpMut.isPending}
            onClick={handleRequestOtp}
            className="px-4 py-2.5 rounded-xl bg-primary text-black text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {requestOtpMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Enviar código
          </button>
        </div>
        {otpSent && (
          <div className="mt-3 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="Código de 6 dígitos"
              className="flex-1 bg-background border border-primary/40 rounded-xl px-3.5 py-2 text-xs text-foreground outline-none focus:border-primary font-mono tracking-widest"
            />
            <button
              type="button"
              disabled={verifyOtpMut.isPending}
              onClick={handleVerifyOtp}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              Confirmar código
            </button>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Alertas de Coincidencias (≥ 85 %)
            </h3>
          </div>
          <span className="text-[11px] font-bold text-primary">
            {data?.planName || "Vecy Semilla"}
          </span>
        </div>
        <p className="text-xs text-zinc-400 mb-3">
          Elige dónde recibir tus avisos sin exponer el origen ni los datos de la contraparte. Los cruces entre 80 % y 84,99 % solo se consultan en pantalla.
        </p>
        <div className="space-y-2 text-xs">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 px-3 py-2 cursor-pointer">
            <span className="flex items-center gap-2 text-zinc-200">
              <MessageSquare className="w-3.5 h-3.5 text-primary" />
              Grupo Oficial de WhatsApp
            </span>
            <input
              type="checkbox"
              checked={prefs.group1}
              onChange={(e) => handleSavePrefs({ ...prefs, group1: e.target.checked })}
            />
          </label>
          <label className={`flex items-center justify-between gap-3 rounded-lg border border-zinc-800 px-3 py-2 ${allowed.has("whatsapp_dm") ? "cursor-pointer" : "opacity-55"}`}>
            <span className="flex items-center gap-2 text-zinc-200">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              WhatsApp privado {!allowed.has("whatsapp_dm") && <em className="text-[10px] text-amber-300">(Desde Pro)</em>}
            </span>
            <input
              type="checkbox"
              disabled={!allowed.has("whatsapp_dm")}
              checked={allowed.has("whatsapp_dm") && prefs.whatsappDm}
              onChange={(e) => handleSavePrefs({ ...prefs, whatsappDm: e.target.checked })}
            />
          </label>
          <label className={`flex items-center justify-between gap-3 rounded-lg border border-zinc-800 px-3 py-2 ${allowed.has("email") ? "cursor-pointer" : "opacity-55"}`}>
            <span className="flex items-center gap-2 text-zinc-200">
              <Mail className="w-3.5 h-3.5 text-sky-400" />
              Correo electrónico {!allowed.has("email") && <em className="text-[10px] text-amber-300">(Desde Pro)</em>}
            </span>
            <input
              type="checkbox"
              disabled={!allowed.has("email")}
              checked={allowed.has("email") && prefs.email}
              onChange={(e) => handleSavePrefs({ ...prefs, email: e.target.checked })}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
