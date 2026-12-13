import React, { useState } from "react";
import { useLocation, useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ShieldCheck, FileText, PhoneCall, Send, AlertCircle, CalendarCheck } from "lucide-react";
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
      <div className="min-h-screen bg-zinc-950 text-zinc-200 flex items-center justify-center p-4 text-sm">
        Cargando ficha limpia de VECY...
      </div>
    );
  }

  if (linkQuery.error || !linkQuery.data) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-zinc-900 p-6 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
          <h1 className="text-lg font-bold text-white">Ficha no disponible o enlace retirado</h1>
          <p className="text-xs text-zinc-400">
            Esta publicación fue retirada o se encuentra en revisión. Comunícate con VECY BIENES
            RAÍCES al +57 316 656 9719.
          </p>
        </div>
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
    <div className="min-h-screen bg-zinc-950 text-zinc-100 py-6 px-3 sm:px-6 overflow-x-hidden">
      <main id="main-content" tabIndex={-1} className="w-full max-w-2xl mx-auto space-y-5">
        <header className="rounded-2xl border border-amber-500/30 bg-zinc-900 p-4 sm:p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-amber-400 font-bold">
              <ShieldCheck className="w-4 h-4" />
              VECY Bienes Raíces
            </span>
            <span className="font-mono text-zinc-400">{offer.publicRef}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-white break-words">{offer.title}</h1>
          <p className="text-base font-extrabold text-amber-400">
            {formatMoney(offer.transactionType.includes("arriendo") && offer.rentPrice ? offer.rentPrice : offer.price)}
          </p>
          <p className="text-xs text-zinc-400">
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

        <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6 space-y-3">
          <p className="text-sm text-zinc-200 leading-relaxed break-words">{offer.description}</p>
          <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
            {offer.areaTotal && <span className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800">{offer.areaTotal} m²</span>}
            {offer.bedrooms != null && <span className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800">{offer.bedrooms} alcobas</span>}
            {offer.bathrooms != null && <span className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800">{offer.bathrooms} baños</span>}
            {offer.garages != null && <span className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800">{offer.garages} garajes</span>}
            {otherFeatures.map((f, i) => (
              <span key={i} className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800">{f}</span>
            ))}
          </div>
          {featureSections.filter(section => section.items.length > 0).map(section => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-xs font-bold text-zinc-200">{section.title}</h2>
              <ul className="flex flex-wrap gap-2 text-xs text-zinc-300">
                {section.items.map(feature => (
                  <li key={feature} className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 break-words">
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
              className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs px-4 py-2 flex items-center justify-center gap-2 cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4" aria-hidden="true" />
              <span>Agendar visita</span>
            </button>
            <a
              href={offer.pdfUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="ficha-download-pdf"
              className="btn-ficha-pdf w-full min-h-[44px] rounded-xl font-bold text-xs px-4 py-2 flex items-center justify-center gap-2"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Descargar PDF</span>
            </a>
          </div>
        </section>

        <section className="rounded-2xl border border-amber-500/30 bg-zinc-900 p-4 sm:p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-400">
            <PhoneCall className="w-4 h-4 shrink-0" />
            <span>Contacto directo: {contactChannel}</span>
          </div>

          {sentResult ? (
            <div
              data-testid="public-inquiry-confirmed"
              className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 text-sm text-emerald-300"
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
                className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
              />
              <input
                data-testid="inquiry-phone"
                value={prospectPhone}
                onChange={(e) => setProspectPhone(e.target.value)}
                placeholder="Tu teléfono / WhatsApp"
                className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
              />
              <input
                data-testid="inquiry-email"
                value={prospectEmail}
                onChange={(e) => setProspectEmail(e.target.value)}
                placeholder="Tu correo electrónico (opcional)"
                className="w-full min-h-[44px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-sm text-white"
              />
              <textarea
                data-testid="inquiry-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="¿Qué información o visita deseas coordinar con VECY?"
                rows={3}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 p-3 text-sm text-white"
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
                className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-sm px-4 py-2 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Enviar consulta</span>
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
