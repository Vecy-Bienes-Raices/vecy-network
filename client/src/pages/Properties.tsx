/**
 * PROPERTIES PAGE (OFERTAS) - VECY TECH REAL ESTATE GOLD EDITION
 *
 * Catálogo inteligente de Ofertas Inmobiliarias Auditadas.
 * Arquitectura:
 * - Filtros del lado del servidor (tRPC + PostgreSQL) para evitar cortes de paginación.
 * - Switcher de Catálogo Doctrinal: OFERTAS (Inmuebles) ↔ DEMANDAS (Requerimientos).
 * - Botón de acción contextual único: "+ PUBLICAR OFERTA".
 * - Búsqueda por ubicación o código del inmueble.
 */

import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import NetworkBackground from '@/components/NetworkBackground';
import PropertyCard from '@/components/PropertyCard';
import React, { useMemo, useState, useEffect } from 'react';
import { useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { 
  Loader2, 
  PlusCircle, 
  Search, 
  X, 
  ArrowUpDown, 
  Building2, 
  Home, 
  RefreshCw,
  Link2,
  Lock,
  MessageCircle,
  ShieldCheck
} from 'lucide-react';
import { ScrollReveal } from '@/components/ScrollReveal';
import { PageHeroHeader } from '@/components/PageHeroHeader';
import { SmartMatchSearchBar } from '@/components/SmartMatchSearchBar';
import { useAuth } from '@/_core/hooks/useAuth';
import UnifiedPublishModal from '@/components/publish/UnifiedPublishModal';
import { toast } from 'sonner';
import LandCatalogFilter, { type LandCatalogType } from '@/components/LandCatalogFilter';
import {
  buildDeterministicCriteriaFromText,
  normalizeAiParsedToCriteria,
  scoreOfferAgainstDemandCriteria,
  type SmartMatchCriteria,
  type SmartMatchResult,
} from '@shared/smartStoreMatch';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}
import { LAND_CATALOG_FILTER } from '@shared/colombiaCatalog';

// ─── Tipos y Filtros Doctrinales ──────────────────────────────────────────────
type FilterType = 
  | 'all' 
  | 'house' 
  | 'apartment' 
  | 'loft'
  | 'office' 
  | 'consultorio'
  | 'commercial' 
  | 'land' 
  | 'building' 
  | 'farm' 
  | 'warehouse' 
  | 'hotel'
  | 'cabin';

const FILTER_CONFIG: { id: FilterType; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'house', label: 'Casas' },
  { id: 'apartment', label: 'Apartamentos' },
  { id: 'loft', label: 'Apartaestudios / Lofts' },
  { id: 'office', label: 'Oficinas' },
  { id: 'consultorio', label: 'Consultorios' },
  { id: 'commercial', label: 'Locales' },
  { id: 'land', label: 'Lotes / Terrenos' },
  { id: 'building', label: 'Edificios' },
  { id: 'farm', label: 'Fincas' },
  { id: 'warehouse', label: 'Bodegas' },
  { id: 'hotel', label: 'Hoteles' },
  { id: 'cabin', label: 'Cabañas' },
];

export default function Properties() {
  const [, navigate] = useLocation();
  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [landType, setLandType] = useState<LandCatalogType>(LAND_CATALOG_FILTER);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyWithPhotos, setOnlyWithPhotos] = useState(false);
  const [transactionFilter, setTransactionFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'recommended' | 'recent' | 'price_asc' | 'price_desc' | 'area_desc'>('recommended');
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [publishTab, setPublishTab] = useState<'oferta' | 'demanda'>('oferta');
  const [publishAssistantTab, setPublishAssistantTab] = useState<'url' | 'text' | 'pdf'>('text');
  const [publishPrefillText, setPublishPrefillText] = useState<string | undefined>(undefined);
  const [smartCriteria, setSmartCriteria] = useState<SmartMatchCriteria | null>(null);
  const [isSmartAnalyzing, setIsSmartAnalyzing] = useState(false);
  const [smartAnalyzingLabel, setSmartAnalyzingLabel] = useState<string>('Analizando...');
  const { user } = useAuth();

  const parseReqTextMutation = trpc.janIA.parseRequirementText.useMutation();
  const parseReqFlyerMutation = trpc.janIA.parseRequirementFlyer.useMutation();

  // Paginación Doctrinal y Selector de Lotes por Página (del lado del servidor)
  const [pageSize, setPageSize] = useState<number>(9);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const handleOpenPublishOffer = (assistantTab: 'url' | 'text' | 'pdf' = 'text') => {
    if (!user) {
      try {
        localStorage.setItem('vecy_login_return_url', '/ofertas');
      } catch (_) {}
      toast.info('Inicia sesión o regístrate gratis para publicar un inmueble en VECY TIENDA.');
      navigate('/login?redirect=/ofertas');
      return;
    }
    setPublishPrefillText(undefined);
    setPublishTab('oferta');
    setPublishAssistantTab(assistantTab);
    setIsPublishOpen(true);
  };

  const handlePublishFromSmartCriteria = () => {
    const prefill = smartCriteria?.rawText || searchQuery.trim();
    if (!user) {
      try {
        localStorage.setItem('vecy_login_return_url', '/ofertas');
        if (prefill.trim()) {
          localStorage.setItem(
            'vecy_smart_match_pending_publish',
            JSON.stringify({ tab: 'demanda', text: prefill.trim(), createdAt: Date.now() }),
          );
        }
      } catch (_) {}
      toast.info('Inicia sesión gratis para publicar tu búsqueda y recibir alertas de MATCH.');
      navigate('/login?redirect=/ofertas');
      return;
    }
    setPublishPrefillText(prefill);
    setPublishTab('demanda');
    setPublishAssistantTab('text');
    setIsPublishOpen(true);
  };

  useEffect(() => {
    if (!user) return;
    try {
      const raw = localStorage.getItem('vecy_smart_match_pending_publish');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const isFresh =
        parsed &&
        typeof parsed.createdAt === 'number' &&
        Date.now() - parsed.createdAt <= 30 * 60 * 1000;
      if (!isFresh) {
        localStorage.removeItem('vecy_smart_match_pending_publish');
        return;
      }
      if (parsed.tab === 'demanda' && typeof parsed.text === 'string' && parsed.text.trim()) {
        localStorage.removeItem('vecy_smart_match_pending_publish');
        setPublishPrefillText(parsed.text.trim());
        setPublishTab('demanda');
        setPublishAssistantTab('text');
        setIsPublishOpen(true);
        toast.success('¡Listo! Recuperamos tu búsqueda para publicarla en un clic.');
      }
    } catch (_) {
      try {
        localStorage.removeItem('vecy_smart_match_pending_publish');
      } catch (_) {}
    }
  }, [user]);

  const handleRunSmartMatch = async ({ text, file }: { text: string; file?: File | null }) => {
    const cleanText = text.trim();
    if (!cleanText && !file) return;

    setIsSmartAnalyzing(true);
    try {
      if (file) {
        setSmartAnalyzingLabel('Leyendo captura...');
        const base64 = await fileToBase64(file);
        const aiRes = await parseReqFlyerMutation.mutateAsync({
          imageBase64: base64,
          mimeType: file.type || 'image/jpeg',
        });
        const merged = normalizeAiParsedToCriteria(
          aiRes,
          'demand',
          aiRes.rawTranscription || cleanText,
          'Captura / Flyer',
        );
        setSmartCriteria(merged);
        if (!cleanText && aiRes.rawTranscription) {
          setSearchQuery(aiRes.rawTranscription.slice(0, 260));
        }
        toast.success('Captura analizada por JanIA. Mostrando coincidencias.');
        return;
      }

      // Respuesta instantánea determinista (0 ms) + enriquecimiento IA silencioso
      setSmartAnalyzingLabel('Calculando MATCH...');
      const det = buildDeterministicCriteriaFromText(cleanText, 'demand', 'Texto');
      setSmartCriteria(det);
      try {
        const aiRes = await parseReqTextMutation.mutateAsync({ text: cleanText });
        if (aiRes) {
          setSmartCriteria(normalizeAiParsedToCriteria(aiRes, 'demand', cleanText, 'Texto'));
        }
      } catch {
        // Mantiene el criterio determinista ya activo sin bloquear al usuario
      }
      toast.success('JanIA evaluó tu búsqueda contra las ofertas activas.');
    } catch (err: any) {
      toast.error(err?.message || 'No pudimos analizar la imagen o el texto. Intenta de nuevo.');
    } finally {
      setIsSmartAnalyzing(false);
    }
  };

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 280);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilter, landType, transactionFilter, debouncedSearch, onlyWithPhotos, sortBy, pageSize, smartCriteria]);

  // Consulta paginada en PostgreSQL priorizando publicaciones completas con fotos propias
  const { data: catalogData, isLoading, isFetching, refetch } = trpc.properties.listCatalog.useQuery({
    type: activeFilter === 'land' ? landType : activeFilter === 'all' ? undefined : activeFilter,
    transactionType: transactionFilter === 'all' ? undefined : transactionFilter,
    search: smartCriteria ? undefined : debouncedSearch || undefined,
    onlyWithPhotos: onlyWithPhotos || undefined,
    sortBy,
    page: currentPage,
    pageSize,
  });

  // Inventario ampliado cuando el modo MATCH con JanIA está activo
  const { data: allOffersForMatch = [], isLoading: isLoadingMatchPool } = trpc.properties.list.useQuery(
    { limit: 300 },
    { enabled: Boolean(smartCriteria || isSmartAnalyzing) },
  );

  // Red Privada VECY (≤ 15 días): devuelve tarjetas 100 % blindadas (sin contactos ni origen externo)
  const excludeOfferIds = useMemo(
    () => (allOffersForMatch as any[]).map((p) => Number(p.id)).filter(Boolean),
    [allOffersForMatch],
  );
  const { data: privateNetworkMatches, isFetching: isLoadingPrivateMatches } = trpc.properties.smartMatchNetwork.useQuery(
    {
      criteria: smartCriteria,
      excludeIds: excludeOfferIds,
      limit: 18,
    },
    { enabled: Boolean(smartCriteria) },
  );

  const smartMatchRanked = useMemo(() => {
    if (!smartCriteria) return null;
    const scored: Array<{ prop: any; match: SmartMatchResult }> = [];
    for (const prop of allOffersForMatch as any[]) {
      const match = scoreOfferAgainstDemandCriteria(prop, smartCriteria);
      if (match.tier === 'match' || match.tier === 'close') {
        scored.push({ prop, match });
      }
    }
    scored.sort((a, b) => b.match.score - a.match.score);
    const exact = scored.filter((x) => x.match.tier === 'match');
    const close = scored.filter((x) => x.match.tier === 'close');
    return {
      items: exact.length > 0 ? [...exact, ...close] : close,
      exactCount: exact.length,
      closeCount: close.length,
      totalEvaluated: allOffersForMatch.length,
    };
  }, [smartCriteria, allOffersForMatch]);

  const combinedMatchStats = useMemo(() => {
    if (!smartMatchRanked) return null;
    return {
      exactCount: smartMatchRanked.exactCount + (privateNetworkMatches?.exactCount ?? 0),
      closeCount: smartMatchRanked.closeCount + (privateNetworkMatches?.closeCount ?? 0),
      totalEvaluated: smartMatchRanked.totalEvaluated + (privateNetworkMatches?.totalEvaluated ?? 0),
    };
  }, [smartMatchRanked, privateNetworkMatches]);

  const paginatedProperties = useMemo(
    () => (smartMatchRanked ? smartMatchRanked.items.map((x) => x.prop) : catalogData?.items || []),
    [smartMatchRanked, catalogData],
  );
  const smartMatchMap = useMemo(() => {
    const map = new Map<number, SmartMatchResult>();
    if (smartMatchRanked) {
      for (const row of smartMatchRanked.items) map.set(Number(row.prop.id), row.match);
    }
    return map;
  }, [smartMatchRanked]);
  const totalItems = smartMatchRanked ? smartMatchRanked.items.length : (catalogData?.total ?? paginatedProperties.length);
  const totalPages = smartMatchRanked ? 1 : (catalogData?.totalPages ?? 1);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-transparent text-foreground selection:bg-primary/30 relative">
      <NetworkBackground />
      <Navbar />

      <main id="main-content" tabIndex={-1} className="relative z-10">
      {/* ── HERO SECTION GOLD LUXURY ── */}
      <PageHeroHeader
        eyebrow="Red Colaborativa de Inmuebles Auditados"
        titleTop="TIENDA DE"
        titleBottom="OFERTAS"
        subtitle="Explora inventario inmobiliario verificado en tiempo real. Contacta captadores oficiales, coordina visitas y cierra negocios con respaldo legal."
        subline="Inmuebles Auditados con Respaldo Jurídico"
      >
        {/* ── Contador de Ofertas Auditadas y Acción Principal Contextual Única ── */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
          <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-900/90 border border-white/10 shadow-lg backdrop-blur-md">
            <Home className="w-4 h-4 text-primary" />
            <span className="text-xs font-black uppercase tracking-widest text-zinc-300">
              Ofertas Activas:
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs bg-primary/20 text-primary font-black">
              {totalItems}
            </span>
          </div>

          <button
            onClick={() => handleOpenPublishOffer('text')}
            className="btn-gold w-full sm:w-auto justify-center px-7 py-3.5 text-xs tracking-widest uppercase font-black gap-2.5 inline-flex items-center shadow-[0_0_30px_rgba(212,175,55,0.4)] hover:scale-105 transition-all cursor-pointer"
            title="Publicar nuevo inmueble u oferta con asistencia instantánea de JanIA"
          >
            <PlusCircle className="w-4 h-4 text-black" />
            <span>PUBLICAR OFERTA</span>
          </button>

          <button
            onClick={() => handleOpenPublishOffer('url')}
            className="btn-gold-outline w-full sm:w-auto justify-center px-6 py-3.5 text-xs tracking-widest uppercase font-black gap-2 inline-flex items-center hover:scale-105 transition-all cursor-pointer"
            title="Importar ficha técnica desde enlaces públicos de portales o CRM externos"
          >
            <Link2 className="w-4 h-4 text-primary" />
            <span>IMPORTAR POR URL</span>
          </button>
        </div>
      </PageHeroHeader>

      {/* ── BARRA MÁGICA DE MATCH CON JANIA + FILTROS RÁPIDOS DISCRETOS ── */}
      <SmartMatchSearchBar
        mode="offers"
        value={searchQuery}
        onChange={(nextVal) => {
          setSearchQuery(nextVal);
          if (!nextVal.trim() && smartCriteria) setSmartCriteria(null);
        }}
        onRunSmartMatch={handleRunSmartMatch}
        onClearSmartMatch={() => setSmartCriteria(null)}
        isAnalyzing={isSmartAnalyzing}
        analyzingLabel={smartAnalyzingLabel}
        activeCriteria={smartCriteria}
        matchStats={combinedMatchStats}
        onPublishFromCriteria={handlePublishFromSmartCriteria}
        quickFiltersSlot={
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full">
              {/* Desplegable limpio de Tipo de inmueble */}
              <label className="flex min-h-10 flex-1 sm:flex-initial min-w-[175px] items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.03] px-3 focus-within:border-[#d4af37]">
                <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-[#f5d77f]">Tipo</span>
                <select
                  aria-label="Tipo de inmueble"
                  value={activeFilter}
                  onChange={(e) => setActiveFilter(e.target.value as FilterType)}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  {FILTER_CONFIG.map(({ id, label }) => (
                    <option key={id} value={id} className="bg-zinc-950 text-white">{label}</option>
                  ))}
                </select>
              </label>

              {/* Filtro de Negocio */}
              <label className="flex min-h-10 flex-1 sm:flex-initial min-w-[165px] items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.03] px-3 focus-within:border-[#d4af37]">
                <span className="shrink-0 text-[10px] text-[#f5d77f] uppercase tracking-widest font-black">Negocio</span>
                <select
                  value={transactionFilter}
                  onChange={(e) => setTransactionFilter(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  <option value="all" className="bg-zinc-950 text-white">Todos</option>
                  <option value="venta" className="bg-zinc-950 text-white">Venta</option>
                  <option value="arriendo" className="bg-zinc-950 text-white">Arriendo</option>
                  <option value="venta_o_arriendo" className="bg-zinc-950 text-white">Venta o Arriendo</option>
                  <option value="venta_permuta" className="bg-zinc-950 text-white">Venta / Permuta</option>
                  <option value="permuta" className="bg-zinc-950 text-white">Permuta</option>
                  <option value="arriendo_con_opcion_de_compra" className="bg-zinc-950 text-white">Arriendo con opción de compra</option>
                </select>
              </label>

              {/* Ordenar */}
              <label className="flex min-h-10 flex-1 sm:flex-initial min-w-[155px] items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.03] px-3 focus-within:border-[#d4af37]">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#d4af37] shrink-0" />
                <select
                  aria-label="Ordenar ofertas"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  <option value="recommended" className="bg-zinc-950 text-white">Destacados</option>
                  <option value="recent" className="bg-zinc-950 text-white">Más Recientes</option>
                  <option value="price_asc" className="bg-zinc-950 text-white">Menor Precio</option>
                  <option value="price_desc" className="bg-zinc-950 text-white">Mayor Precio</option>
                  <option value="area_desc" className="bg-zinc-950 text-white">Mayor Área (m²)</option>
                </select>
              </label>

              <button
                type="button"
                aria-pressed={onlyWithPhotos}
                onClick={() => setOnlyWithPhotos((v) => !v)}
                className={`min-h-10 px-3.5 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  onlyWithPhotos
                    ? 'btn-gold text-xs px-3.5 py-1.5'
                    : 'bg-white/[0.03] text-zinc-200 border-[#d4af37]/30 hover:border-[#d4af37] hover:text-white'
                }`}
                title="Mostrar solo inmuebles que ya tienen fotos"
              >
                Solo con fotos
              </button>

              <button
                type="button"
                onClick={() => refetch()}
                className={`min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl bg-white/[0.03] border border-[#d4af37]/30 text-[#f5d77f] hover:border-[#d4af37] hover:text-white active:scale-95 touch-manipulation transition-all cursor-pointer shrink-0 ${
                  isFetching ? 'animate-spin' : ''
                }`}
                title="Actualizar catálogo"
                aria-label="Actualizar catálogo"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            {activeFilter === 'land' && <LandCatalogFilter value={landType} onChange={setLandType} />}
          </div>
        }
      />

      {/* ── LISTADO DE INMUEBLES AUDITADOS ── */}
      <section className="py-14 bg-transparent relative z-10" id="ofertas-grid-anchor">
        <div className="container">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-4 border-b border-white/5">
            <div>
              <h2 className="vecy-title-section text-xl sm:text-2xl font-black uppercase tracking-tight flex flex-wrap items-center gap-3">
                <span>{totalItems} {totalItems === 1 ? 'Oferta Disponible' : 'Ofertas Disponibles'}</span>
                {activeFilter !== 'all' && (
                  <span className="text-xs px-2.5 py-1 rounded-full bg-primary/20 text-primary border border-primary/30 font-bold uppercase">
                    {FILTER_CONFIG.find(f => f.id === activeFilter)?.label}
                  </span>
                )}
                {debouncedSearch && (
                  <span className="max-w-full break-words text-xs px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300 border border-white/10 font-bold">
                    "{debouncedSearch}"
                  </span>
                )}
              </h2>
              <p className="text-xs text-zinc-500 mt-1 uppercase tracking-widest font-semibold">
                Inventario verificado con captadores directos y fotos de alta resolución
                {totalItems > 0 && pageSize < totalItems && (
                  <span className="text-primary font-bold ml-2">
                    · Página {currentPage} de {totalPages} (Mostrando {(currentPage - 1) * pageSize + 1} - {Math.min(currentPage * pageSize, totalItems)})
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Selector de Inmuebles por Página */}
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                  Mostrar:
                </span>
                <div className="inline-flex flex-wrap rounded-xl bg-zinc-900/90 border border-white/10 p-1 max-w-full">
                  {[6, 9, 12, 24, 150].map((size) => (
                    <button
                      key={size}
                      onClick={() => setPageSize(size)}
                      className={`px-2 sm:px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        pageSize === size 
                          ? 'bg-primary text-black font-black shadow-sm' 
                          : 'text-zinc-400 hover:text-white'
                      }`}
                      title={size === 150 ? 'Mostrar todo el inventario auditado' : `Mostrar ${size} inmuebles por página`}
                    >
                      {size === 150 ? 'Todos' : size}
                    </button>
                  ))}
                </div>
              </div>

              {(debouncedSearch || onlyWithPhotos || activeFilter !== 'all' || transactionFilter !== 'all') && (
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setOnlyWithPhotos(false);
                    setActiveFilter('all');
                    setTransactionFilter('all');
                  }}
                  className="text-xs font-bold uppercase tracking-wider text-primary hover:underline cursor-pointer"
                >
                  Restablecer filtros
                </button>
              )}
            </div>
          </div>

          {(isLoading || (Boolean(smartCriteria) && (isLoadingMatchPool || isLoadingPrivateMatches))) ? (
            <div className="flex flex-col justify-center items-center py-36 text-zinc-400 gap-4">
              <Loader2 className="animate-spin w-10 h-10 text-primary" />
              <p className="text-xs uppercase tracking-widest font-bold text-zinc-500 animate-pulse">
                Consultando inventario en PostgreSQL VPS...
              </p>
            </div>
          ) : paginatedProperties.length === 0 && (privateNetworkMatches?.items?.length ?? 0) === 0 ? (
            <div className="text-center py-28 border-2 border-dashed border-white/10 rounded-3xl bg-zinc-950/40 p-8">
              <Building2 className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
              <h3 className="text-lg font-bold text-white mb-2 uppercase tracking-wide">
                No se encontraron ofertas con estos criterios
              </h3>
              <p className="text-zinc-400 text-xs max-w-md mx-auto mb-6">
                Prueba con otra ciudad o zona, o restablece los filtros para ver todas las ofertas.
              </p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSmartCriteria(null);
                  setOnlyWithPhotos(false);
                  setActiveFilter('all');
                  setTransactionFilter('all');
                }}
                className="btn-gold-outline px-6 py-2.5 text-xs font-black uppercase tracking-widest cursor-pointer"
              >
                Ver Todas las Ofertas
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-8">
                {paginatedProperties.map((prop, idx) => {
                  const images = prop.images as string[] | null;
                  const area = prop.areaTotal ? Number(prop.areaTotal) : 0;
                  const piso = (prop as any).floorDetail || (prop.amenities as any)?.pisoEdificio || undefined;

                  const matchInfo = smartMatchMap.get(Number(prop.id));

                  return (
                    <ScrollReveal key={prop.id} delay={(idx % 3) * 0.08} direction="up">
                      <div className="space-y-2 h-full flex flex-col">
                        {matchInfo && (
                          <div
                            className={`rounded-xl px-3 py-2 border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                              matchInfo.tier === 'match'
                                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                                : 'bg-amber-950/40 border-amber-500/35 text-amber-200'
                            }`}
                          >
                            <span className="font-black uppercase tracking-wider shrink-0">
                              {matchInfo.tier === 'match'
                                ? `🔥 ${matchInfo.score}% MATCH`
                                : `✨ ${matchInfo.score}% Cercano`}
                            </span>
                            {matchInfo.reasons.length > 0 && (
                              <span className="text-[10px] text-zinc-200 truncate">
                                {matchInfo.reasons.slice(0, 4).join(' · ')}
                              </span>
                            )}
                          </div>
                        )}
                        <PropertyCard 
                        id={prop.id}
                        name={prop.name}
                        propertyType={prop.propertyType as any}
                        transactionType={prop.transactionType || undefined}
                        price={Number(prop.price)}
                        location={prop.location || ''}
                        zone={prop.zone}
                        neighborhood={prop.addressNeighborhood || undefined}
                        locality={prop.addressLocality || undefined}
                        city={prop.addressCity || prop.city || 'Bogotá'}
                        bedrooms={prop.bedrooms || 0}
                        bathrooms={prop.bathrooms || 0}
                        area={area}
                        parking={prop.garages || 0}
                        piso={piso}
                        yearBuilt={prop.yearBuilt || undefined}
                        image={images?.[0] || ''}
                        gallery={images || []}
                        featured={prop.featured || false}
                        amenities={prop.amenities}
                        stratum={prop.stratum}
                        description={prop.description || undefined}
                        agentId={prop.agentId || undefined}
                        currentUserId={user?.id}
                        agentName={user?.name || undefined}
                        bolsaStatus={(prop as any).bolsaStatus || null}
                      />
                      </div>
                    </ScrollReveal>
                  );
                })}
              </div>

              {/* ── BARRA DE PAGINACIÓN FLUIDA & SELECTOR DE PÁGINAS ── */}
              {totalPages > 1 && (
                <div className="mt-12 flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 border-t border-white/10">
                  <div className="text-xs text-zinc-400 font-mono">
                    Mostrando <strong className="text-white">{(currentPage - 1) * pageSize + 1}</strong> - <strong className="text-white">{Math.min(currentPage * pageSize, totalItems)}</strong> de <strong className="text-primary">{totalItems}</strong> ofertas auditadas
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap justify-center">
                    <button
                      onClick={() => {
                        setCurrentPage(prev => Math.max(prev - 1, 1));
                        const el = document.getElementById('ofertas-grid-anchor');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      disabled={currentPage === 1}
                      className="btn-gold-outline px-3 py-2 text-xs rounded-xl disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                      title="Página Anterior"
                    >
                      ← Anterior
                    </button>

                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                      .map((pageNum, i, arr) => {
                        const prev = arr[i - 1];
                        return (
                          <React.Fragment key={pageNum}>
                            {prev && pageNum - prev > 1 && (
                              <span className="px-1.5 text-zinc-500 font-mono">...</span>
                            )}
                            <button
                              onClick={() => {
                                setCurrentPage(pageNum);
                                const el = document.getElementById('ofertas-grid-anchor');
                                if (el) el.scrollIntoView({ behavior: 'smooth' });
                              }}
                              className={`min-w-[36px] h-9 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                currentPage === pageNum
                                  ? 'btn-gold shadow-md text-black font-black'
                                  : 'btn-gold-outline text-zinc-300 hover:text-white'
                              }`}
                            >
                              {pageNum}
                            </button>
                          </React.Fragment>
                        );
                      })}

                    <button
                      onClick={() => {
                        setCurrentPage(prev => Math.min(prev + 1, totalPages));
                        const el = document.getElementById('ofertas-grid-anchor');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      disabled={currentPage === totalPages}
                      className="btn-gold-outline px-3 py-2 text-xs rounded-xl disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                      title="Página Siguiente"
                    >
                      Siguiente →
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {smartCriteria && (privateNetworkMatches?.items?.length ?? 0) > 0 && (
            <div className={`${paginatedProperties.length > 0 ? 'mt-14 pt-10 border-t border-white/10' : ''} space-y-6`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span>Coincidencias verificadas en la Red Privada VECY (≤ 15 días)</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    Evaluamos {privateNetworkMatches?.totalEvaluated ?? 0} inmuebles recientes de la red colaborativa. Por seguridad antielusión (40/20/40), los contactos y el origen permanecen protegidos.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                {(privateNetworkMatches?.items || []).map((item: any) => {
                  const waText = `Hola Eduardo / Jani, encontré este MATCH en la Barra Mágica de VECY: ${item.code} (${item.score}% · ${item.propertyTypeLabel} en ${item.transactionTypeLabel}, ${item.zone}, ${item.city}, ${item.priceLabel}). Quiero conectar las puntas bajo 40/20/40.`;
                  return (
                    <div
                      key={item.code}
                      className="panel-card p-5 border border-[#d4af37]/30 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                              item.tier === 'match'
                                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                                : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                            }`}
                          >
                            {item.tier === 'match' ? `🔥 ${item.score}% MATCH` : `✨ ${item.score}% Cercano`}
                          </span>
                          <span className="font-mono text-xs font-black text-[#fcf6ba]">{item.code}</span>
                        </div>

                        <div>
                          <p className="text-sm font-black text-white">
                            {item.propertyTypeLabel} · {item.transactionTypeLabel}
                          </p>
                          <p className="text-xs text-zinc-300 mt-0.5">
                            {item.zone}, {item.city} · Hace {item.daysAgo === 0 ? 'hoy' : `${item.daysAgo}d`}
                          </p>
                        </div>

                        <p className="text-base font-black text-[#f5d77f]">{item.priceLabel}</p>

                        <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-200">
                          {item.area && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.area} m²</span>}
                          {item.bedrooms && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.bedrooms} hab</span>}
                          {item.bathrooms && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.bathrooms} baños</span>}
                          {item.garages && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.garages} garajes</span>}
                        </div>

                        {Array.isArray(item.reasons) && item.reasons.length > 0 && (
                          <p className="text-[11px] text-emerald-300/90 leading-snug">
                            Coincide en: {item.reasons.join(' · ')}
                          </p>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-3 border-t border-white/10">
                        <p className="text-[10px] font-bold text-zinc-400 flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-[#d4af37] shrink-0" />
                          <span>Contacto y origen protegidos (40/20/40)</span>
                        </p>
                        <a
                          href={`https://wa.me/573166569719?text=${encodeURIComponent(waText)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-gold w-full py-2.5 px-4 text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2"
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>Conectar este MATCH</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── BANNER ASESORÍA Y CAPTACIÓN ── */}
      <section className="py-24 bg-gradient-to-t from-[#050507] via-[#050507]/70 to-transparent border-t border-white/10 relative z-10">
        <div className="container text-center max-w-3xl">
          <ScrollReveal>
            <h2 className="vecy-title-hero uppercase text-2xl sm:text-4xl mb-4">
              ¿Tienes un inmueble o buscas algo <span className="text-gradient-gold">exclusivo</span>?
            </h2>
            <p className="vecy-subtitle text-sm text-zinc-400 mb-8 leading-relaxed">
              Publica tu oferta en la red para multiplicar visitas con colegas auditados, o activa a JanIA para encontrar el inmueble exacto que tu cliente necesita.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
              <button 
                onClick={() => handleOpenPublishOffer('text')}
                className="btn-gold px-6 py-3 min-h-[44px] text-xs font-black tracking-wider uppercase cursor-pointer"
              >
                + SUBIR MI INMUEBLE AHORA
              </button>
              <button 
                onClick={() => navigate('/demandas')}
                className="btn-gold-outline px-6 py-3 min-h-[44px] text-xs font-black tracking-wider uppercase cursor-pointer"
              >
                VER DEMANDAS ACTIVAS
              </button>
            </div>
          </ScrollReveal>
        </div>
      </section>
      </main>

      <Footer />

      {/* Modal Unificado de Publicación */}
      <UnifiedPublishModal
        isOpen={isPublishOpen}
        onClose={() => {
          setIsPublishOpen(false);
          setPublishPrefillText(undefined);
        }}
        defaultTab={publishTab}
        initialAssistantTab={publishAssistantTab}
        initialPrefillText={publishPrefillText}
        onSuccess={() => refetch()}
      />
    </div>
  );
}
