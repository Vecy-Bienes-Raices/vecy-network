import React, { useState } from "react";
import { useLocation, useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ShieldCheck, FileText, PhoneCall, Send, AlertCircle, CalendarCheck } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";
import BolsaOfferMedia from "@/components/bolsa/BolsaOfferMedia";
import { buildBolsaAgendaPath } from "../../../shared/bolsaAgendaReturn";

function formatMoney(val: string | null | undefined): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return "Consultar con VECY";
  return `$${Math.round(num).toLocaleString("es-CO")} COP`;
}

export default function BolsaCleanFichaView() {
  const [, params] = useRoute("/bolsa/ficha/:token");
  const [, navigate] = useLocation();
  const token = params?.token || "";

  const [prospectName, setProspectName] = useState("");
  const [prospectPhone, setProspectPhone] = useState("");
  const [prospectEmail, setProspectEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sentResult, setSentResult] = useState<string | null>(null);

  const linkQuery = trpc.bolsaPilot.resolveShareLink.useQuery(
    { token, recordView: true },
    { enabled: Boolean(token), retry: false },
  );

  const inquiryMutation = trpc.bolsaPilot.submitPublicInquiry.useMutation({
    onSuccess: (res) => {
      setSentResult(
        `Consulta ${res.inquiryId} recibida por ${res.contactChannel}. Te contactaremos pronto.`,
      );
      toast.success("Consulta enviada a la mesa de VECY");
    },
    onError: (err) => toast.error(err.message),
  });

  if (linkQuery.isLoading) {
    return (
      <div className="min-h-screen bg-transparent text-zinc-200 flex flex-col relative overflow-x-clip">
        <NetworkBackground />
        <Navbar />
        <main className="relative z-10 flex-1 flex items-center justify-center p-4 pt-28 text-sm">
          <div className="card-float px-6 py-5 text-zinc-200">Cargando ficha limpia de VECY...</div>
        </main>
        <Footer />
      </div>
    );
  }

  if (linkQuery.error || !linkQuery.data) {
    return (
      <div className="min-h-screen bg-transparent text-zinc-100 flex flex-col relative overflow-x-clip">
        <NetworkBackground />
        <Navbar />
        <main className="relative z-10 flex-1 flex items-center justify-center p-4 pt-28">
          <div className="card-float w-full max-w-md border-red-500/35 p-6 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
            <h1 className="font-['Audiowide'] text-base sm:text-lg font-bold uppercase text-white">Ficha no disponible</h1>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Esta publicación fue retirada o se encuentra en revisión. Comunícate con VECY BIENES
              RAÍCES al +57 316 656 9719.
            </p>
            <button
              type="button"
              onClick={() => navigate("/bolsa")}
              className="btn-gold w-full min-h-[44px] text-xs"
            >
              Volver a Bolsa
            </button>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const { offer, contactChannel } = linkQuery.data;
  const featureSections = [
    { title: "Características internas", items: offer.featureGroups?.internal || [] },
    { title: "Características externas", items: offer.featureGroups?.external || [] },
  ];
  const groupedFeatures = new Set(featureSections.flatMap(section => section.items));
  const otherFeatures = offer.features.filter(feature => !groupedFeatures.has(feature));

  return (
    <div className="min-h-screen bg-transparent text-zinc-100 flex flex-col relative overflow-x-clip">
      <NetworkBackground />
      <Navbar />
      <main id="main-content" tabIndex={-1} className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-3 sm:px-6 pt-24 sm:pt-28 pb-16 space-y-5">
        <header className="card-float p-4 sm:p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#f5d77f] font-bold">
              <ShieldCheck className="w-4 h-4 text-[#d4af37]" />
              VECY Bienes Raíces
            </span>
            <span className="font-mono text-[#f5d77f] bg-[#d4af37]/10 border border-[#d4af37]/30 px-2 py-0.5 rounded-md">{offer.publicRef}</span>
          </div>
          <h1 className="font-['Audiowide'] text-lg sm:text-2xl font-bold uppercase text-white break-words">{offer.title}</h1>
          <p className="text-base sm:text-lg font-extrabold text-[#f5d77f]">
            {formatMoney(offer.transactionType.includes("arriendo") && offer.rentPrice ? offer.rentPrice : offer.price)}
          </p>
          <p className="text-xs text-zinc-300">
            {offer.city} · {offer.generalZone}
          </p>
        </header>

        <BolsaOfferMedia
          title={offer.title}
          photos={offer.approvedPhotos}
          thumbnails={offer.approvedThumbnails}
          variant="gallery"
          testIdPrefix="ficha-bolsa"
        />

        <section className="card-float p-4 sm:p-6 space-y-3">
          <p className="text-sm text-zinc-200 leading-relaxed break-words">{offer.description}</p>
          <div className="flex flex-wrap gap-2 text-xs text-zinc-200">
            {offer.areaTotal && <span className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25">{offer.areaTotal} m²</span>}
            {offer.bedrooms != null && <span className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25">{offer.bedrooms} alcobas</span>}
            {offer.bathrooms != null && <span className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25">{offer.bathrooms} baños</span>}
            {offer.garages != null && <span className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25">{offer.garages} garajes</span>}
            {otherFeatures.map((f, i) => (
              <span key={i} className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25">{f}</span>
            ))}
          </div>
          {featureSections.filter(section => section.items.length > 0).map(section => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-xs font-bold text-[#f5d77f] uppercase tracking-wider">{section.title}</h2>
              <ul className="flex flex-wrap gap-2 text-xs text-zinc-200">
                {section.items.map(feature => (
                  <li key={feature} className="px-2.5 py-1 rounded-lg bg-black/50 border border-[#d4af37]/25 break-words">
                    {feature}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              data-testid="bolsa-ficha-agendar-visita"
              onClick={() => navigate(buildBolsaAgendaPath({ propertyId: offer.propertyId }))}
              className="btn-gold w-full min-h-[44px] text-xs gap-2"
            >
              <CalendarCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Agendar visita</span>
            </button>
            <a
              href={offer.pdfUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="ficha-download-pdf"
              className="btn-ficha-pdf w-full min-h-[44px] rounded-xl font-bold text-xs uppercase tracking-wider px-4 py-2 flex items-center justify-center gap-2"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Descargar PDF</span>
            </a>
          </div>
        </section>

        <section className="card-float p-4 sm:p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#f5d77f]">
            <PhoneCall className="w-4 h-4 shrink-0 text-[#d4af37]" />
            <span>Contacto directo: {contactChannel}</span>
          </div>

          {sentResult ? (
            <div
              data-testid="public-inquiry-confirmed"
              className="rounded-xl bg-emerald-500/12 border border-emerald-500/35 p-4 text-sm text-emerald-200"
            >
              {sentResult}
            </div>
          ) : (
            <div className="space-y-2.5">
              <input
                data-testid="inquiry-name"
                value={prospectName}
                onChange={(e) => setProspectName(e.target.value)}
                placeholder="Tu nombre completo"
                className="w-full min-h-[44px] rounded-xl bg-black/55 border border-[#d4af37]/25 focus:border-[#d4af37] px-3 text-sm text-white outline-none"
              />
              <input
                data-testid="inquiry-phone"
                value={prospectPhone}
                onChange={(e) => setProspectPhone(e.target.value)}
                placeholder="Tu teléfono / WhatsApp"
                className="w-full min-h-[44px] rounded-xl bg-black/55 border border-[#d4af37]/25 focus:border-[#d4af37] px-3 text-sm text-white outline-none"
              />
              <input
                data-testid="inquiry-email"
                value={prospectEmail}
                onChange={(e) => setProspectEmail(e.target.value)}
                placeholder="Tu correo electrónico (opcional)"
                className="w-full min-h-[44px] rounded-xl bg-black/55 border border-[#d4af37]/25 focus:border-[#d4af37] px-3 text-sm text-white outline-none"
              />
              <textarea
                data-testid="inquiry-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="¿Qué información o visita deseas coordinar con VECY?"
                rows={3}
                className="w-full rounded-xl bg-black/55 border border-[#d4af37]/25 focus:border-[#d4af37] p-3 text-sm text-white outline-none"
              />
              <button
                type="button"
                data-testid="submit-public-inquiry"
                onClick={() =>
                  inquiryMutation.mutate({
                    token,
                    prospectName,
                    prospectPhone,
                    prospectEmail: prospectEmail || undefined,
                    message,
                  })
                }
                disabled={inquiryMutation.isPending}
                className="btn-gold w-full min-h-[44px] text-xs gap-2"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Enviar consulta</span>
              </button>
            </div>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
