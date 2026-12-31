import React, { useEffect, useRef, useState } from "react";
import {
  FileUp,
  ImagePlus,
  Link2,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  X,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import {
  formatCriteriaChips,
  looksLikeUrl,
  type SmartMatchCriteria,
} from "@shared/smartStoreMatch";

interface SmartMatchSearchBarProps {
  mode: "offers" | "demands";
  value: string;
  onChange: (value: string) => void;
  onRunSmartMatch: (payload: { text: string; file?: File | null }) => Promise<void>;
  onClearSmartMatch: () => void;
  isAnalyzing: boolean;
  analyzingLabel?: string;
  activeCriteria: SmartMatchCriteria | null;
  matchStats?: {
    exactCount: number;
    closeCount: number;
    totalEvaluated: number;
  } | null;
  onPublishFromCriteria?: () => void;
  quickFiltersSlot?: React.ReactNode;
}

const EXAMPLE_PROMPTS: Record<"offers" | "demands", string[]> = {
  offers: [
    "Apto en venta 3 hab en Colina o Cedritos hasta $600M, mín 85 m²",
    "Casa en arriendo 3 hab en Chía hasta $5M",
  ],
  demands: [
    "Vendo apto 95 m² en Cedritos, 3 hab, 2 baños, 2 garajes, $520 millones",
    "Arriendo local comercial 70 m² en Chapinero, $6 millones",
  ],
};

export function SmartMatchSearchBar({
  mode,
  value,
  onChange,
  onRunSmartMatch,
  onClearSmartMatch,
  isAnalyzing,
  analyzingLabel,
  activeCriteria,
  matchStats,
  onPublishFromCriteria,
  quickFiltersSlot,
}: SmartMatchSearchBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const isUrlDetected = mode === "demands" && looksLikeUrl(value);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [value]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void onRunSmartMatch({ text: value, file });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (value.trim()) {
        void onRunSmartMatch({ text: value });
      }
    }
  };

  const handleResetAll = () => {
    onChange("");
    onClearSmartMatch();
  };

  const placeholder =
    mode === "offers"
      ? "Cuéntanos qué inmueble buscas (requerimiento / Demanda), o pega esa misma publicación de tus grupos de WhatsApp..."
      : "Describe tu inmueble (Oferta) para encontrar comprador o arrendatario, o pega tu publicación de grupos, el enlace de tu inmueble en cualquier portal o CRM inmobiliario, o un PDF...";

  const primaryBtnLabel =
    mode === "offers" ? "Buscar MATCH" : "Encontrar Compradores";

  const attachLabel = mode === "offers" ? "Captura" : "PDF / Flyer";
  const attachAccept = mode === "offers" ? "image/*" : "application/pdf,image/*";

  const chips = activeCriteria ? formatCriteriaChips(activeCriteria) : [];

  return (
    <section className="py-4 sm:py-5 bg-[#0a0a0e]/82 border-b border-[#d4af37]/20 xl:sticky xl:top-20 z-30 shadow-2xl transition-all backdrop-blur-md">
      <div className="container space-y-3">
        {/* Barra Inteligente Protagonista */}
        <div className="rounded-2xl border border-[#d4af37]/35 bg-black/55 p-2 sm:p-2.5 shadow-[0_10px_35px_rgba(0,0,0,0.45)] focus-within:border-[#d4af37] focus-within:ring-1 focus-within:ring-[#d4af37]/35 transition-all">
          <div className="flex flex-col md:flex-row md:items-end gap-2">
            {/* Input principal expandible */}
            <div className="flex items-start gap-2.5 flex-1 min-w-0 px-2 pt-1.5 pb-1">
              <Sparkles
                aria-hidden="true"
                className="w-4 h-4 text-[#d4af37] shrink-0 mt-1"
              />
              <textarea
                ref={textareaRef}
                rows={1}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                aria-label={
                  mode === "offers"
                    ? "Buscar inmuebles o pegar requerimiento para encontrar MATCH"
                    : "Buscar demandas o pegar inmueble o enlace para encontrar compradores"
                }
                className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-white placeholder-zinc-400 resize-none focus:outline-none leading-relaxed max-h-28"
              />
              {(value || activeCriteria) && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  aria-label="Limpiar búsqueda y MATCH"
                  className="shrink-0 p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Acciones integradas */}
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 sm:flex-nowrap">
              <input
                ref={fileInputRef}
                type="file"
                accept={attachAccept}
                onChange={handleFileChange}
                className="hidden"
                aria-hidden="true"
              />
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => fileInputRef.current?.click()}
                className={`${quickFiltersSlot ? "col-span-1" : "col-span-2"} sm:col-span-1 min-h-11 sm:min-h-10 px-3 py-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.04] hover:border-[#d4af37] hover:bg-white/[0.08] text-zinc-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap`}
                title={
                  mode === "offers"
                    ? "Subir captura de pantalla o flyer de la búsqueda"
                    : "Subir PDF o flyer del inmueble para encontrar compradores o arrendatarios"
                }
              >
                {mode === "offers" ? (
                  <ImagePlus className="w-3.5 h-3.5 text-[#f5d77f]" />
                ) : (
                  <FileUp className="w-3.5 h-3.5 text-[#f5d77f]" />
                )}
                <span>{attachLabel}</span>
              </button>

              {quickFiltersSlot && (
                <button
                  type="button"
                  aria-expanded={showMobileFilters}
                  onClick={() => setShowMobileFilters((v) => !v)}
                  className="md:hidden col-span-1 min-h-11 px-3 py-2 rounded-xl border border-white/15 bg-white/[0.04] text-zinc-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#d4af37]" />
                  <span>Filtros</span>
                </button>
              )}

              <button
                type="button"
                disabled={isAnalyzing || (!value.trim() && !activeCriteria)}
                onClick={() => void onRunSmartMatch({ text: value })}
                className="btn-gold col-span-2 sm:col-span-1 w-full sm:w-auto min-h-11 sm:min-h-10 px-4 sm:px-5 py-2 text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{analyzingLabel || "Analizando..."}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{primaryBtnLabel}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Aviso instantáneo de URL detectada en Demandas */}
          {isUrlDetected && !isAnalyzing && (
            <div className="mt-2 mx-2 mb-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold">
              <Link2 className="w-3.5 h-3.5" />
              <span>Enlace de inmueble detectado · JanIA leerá la ficha para buscar compradores</span>
            </div>
          )}
        </div>

        {/* Guía discreta diferenciada + sugerencias rápidas cuando el campo está vacío */}
        {!activeCriteria && (
          <div className="space-y-1.5">
            <p className="text-[11px] text-zinc-400 leading-snug px-1">
              {mode === "offers"
                ? "¿Buscas inmueble? Describe tu requerimiento (Demanda) con todos los detalles · ¿Colega? Pega ese requerimiento de tus grupos de WhatsApp o sube una captura."
                : "¿Propietario vendiendo, arrendando o permutando? Describe tu inmueble (Oferta) · ¿Colega? Pega tu publicación de grupos, el enlace de tu inmueble en cualquier portal o CRM inmobiliario, o sube un PDF/flyer."}
            </p>
            {!value && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="text-zinc-500 font-bold uppercase tracking-wider text-[10px]">
                  Prueba:
                </span>
                {EXAMPLE_PROMPTS[mode].map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      onChange(example);
                      void onRunSmartMatch({ text: example });
                    }}
                    className="px-2.5 py-1 rounded-full bg-white/[0.03] hover:bg-[#d4af37]/15 border border-white/10 hover:border-[#d4af37]/40 text-zinc-300 hover:text-[#fcf6ba] transition-colors cursor-pointer text-left"
                  >
                    “{example}”
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Panel de comprensión de JanIA cuando hay MATCH activo */}
        {activeCriteria && (
          <div
            data-testid="smart-match-summary"
            className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-black uppercase tracking-wider text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {mode === "offers"
                    ? "JanIA analizó tu búsqueda"
                    : "JanIA analizó tu inmueble"}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200 text-[10px] font-bold uppercase">
                  {activeCriteria.sourceLabel}
                </span>
                {matchStats && (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                      matchStats.exactCount > 0
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        : matchStats.closeCount > 0
                          ? "bg-amber-500/20 text-amber-200 border border-amber-500/40"
                          : "bg-zinc-800 text-zinc-300 border border-white/10"
                    }`}
                  >
                    {matchStats.exactCount > 0
                      ? `${matchStats.exactCount} MATCH reales (80–100 %)`
                      : matchStats.closeCount > 0
                        ? `${matchStats.closeCount} opciones cercanas (60–79 %)`
                        : "Sin MATCH exactos hoy"}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleResetAll}
                className="text-[11px] font-bold text-zinc-300 hover:text-white underline underline-offset-4 self-start sm:self-auto cursor-pointer"
              >
                Ver todo el catálogo
              </button>
            </div>

            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {chips.map((chip) => (
                  <span
                    key={chip.label}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      chip.tone === "emerald"
                        ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-200"
                        : chip.tone === "gold"
                          ? "bg-[#d4af37]/15 border-[#d4af37]/40 text-[#fcf6ba]"
                          : "bg-white/[0.05] border-white/10 text-zinc-200"
                    }`}
                  >
                    {chip.label}
                  </span>
                ))}
              </div>
            )}

            {onPublishFromCriteria && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10">
                <p className="text-[11px] text-zinc-300">
                  {mode === "offers"
                    ? "¿Quieres que JanIA te avise cuando entre un inmueble nuevo con estos requisitos?"
                    : "¿Quieres publicar este inmueble en la Tienda de Ofertas sin volver a escribirlo?"}
                </p>
                <button
                  type="button"
                  onClick={onPublishFromCriteria}
                  className="btn-gold-outline min-h-9 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span>
                    {mode === "offers"
                      ? "Publicar esta búsqueda y recibir alertas"
                      : "Publicar este inmueble en Ofertas"}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Filtros discretos opcionales (visibles en md+, colapsables en móvil) */}
        {quickFiltersSlot && (
          <div className={`${showMobileFilters ? "block" : "hidden"} md:block`}>
            {quickFiltersSlot}
          </div>
        )}
      </div>
    </section>
  );
}
