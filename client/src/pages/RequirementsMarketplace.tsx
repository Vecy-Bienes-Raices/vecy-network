import React, { useEffect, useState, useMemo } from 'react';
import { useLocation } from 'wouter';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import {
  Users,
  Search,
  MapPin,
  DollarSign,
  Bed,
  Bath,
  Zap,
  Filter,
  Loader2,
  Plus,
  PlusCircle,
  Briefcase,
  Maximize2,
  Car,
  ShieldCheck,
  Building2,
  X,
  Lock,
  CheckCircle2,
  FileSignature,
  MessageCircle,
} from 'lucide-react';
import NetworkBackground from '@/components/NetworkBackground';
import { ScrollReveal } from '@/components/ScrollReveal';
import { PageHeroHeader } from '@/components/PageHeroHeader';
import { SmartMatchSearchBar } from '@/components/SmartMatchSearchBar';
import { trpc } from '@/lib/trpc';
import { useAuth } from '@/_core/hooks/useAuth';
import UnifiedPublishModal from '@/components/publish/UnifiedPublishModal';
import { getParkingPropertyType, getPropertyCategoryGroup, LAND_CATALOG_FILTER, PARKING_PROPERTY_LABELS } from '@shared/colombiaCatalog';
import LandCatalogFilter, { type LandCatalogType } from '@/components/LandCatalogFilter';
import { consumeReopenRequirementModalFlag } from '../../../shared/requirementDraftStorage';
import { toast } from 'sonner';
import {
  buildDeterministicCriteriaFromText,
  extractFirstUrl,
  looksLikeUrl,
  normalizeAiParsedToCriteria,
  scoreDemandAgainstPropertyCriteria,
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

const DEMAND_TYPE_LABELS: Record<string, string> = {
  all: 'Todos',
  apartment: 'Apartamentos',
  house: 'Casas',
  office: 'Oficinas',
  consultorio: 'Consultorios',
  commercial: 'Locales',
  warehouse: 'Bodegas',
  land: 'Lotes / Terrenos',
  farm: 'Fincas',
  building: 'Edificios',
  hotel: 'Hoteles',
  loft: 'Lofts / Estudios',
  cabin: 'Cabañas',
};

const TX_TYPE_LABELS: Record<string, string> = {
  venta: 'Compra',
  arriendo: 'Arriendo',
  venta_o_arriendo: 'Compra / Arriendo',
  arriendo_con_opcion_de_compra: 'Arriendo con opción de compra',
  permuta: 'Permuta',
  venta_permuta: 'Venta / Permuta',
  aporte: 'Aporte',
  arriendo_temporal: 'Temporal',
};

export default function RequirementsMarketplace() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [filter, setFilter] = useState('');
  const [debouncedFilter, setDebouncedFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [landType, setLandType] = useState<LandCatalogType>(LAND_CATALOG_FILTER);
  const [txFilter, setTxFilter] = useState<string>('all');
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [publishDefaultTab, setPublishDefaultTab] = useState<'oferta' | 'demanda'>('demanda');
  const [publishPrefillText, setPublishPrefillText] = useState<string | undefined>(undefined);
  const [smartCriteria, setSmartCriteria] = useState<SmartMatchCriteria | null>(null);
  const [isSmartAnalyzing, setIsSmartAnalyzing] = useState(false);
  const [smartAnalyzingLabel, setSmartAnalyzingLabel] = useState<string>('Analizando...');

  const parsePropertyTextMutation = trpc.properties.parseText.useMutation();
  const extractFromLinkMutation = trpc.janIA.extractFromLink.useMutation();

  // Estado para Postulación de Inmueble con Acuerdo 40/20/40 (contacto blindado)
  const [proposeReq, setProposeReq] = useState<any | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  const [proposalMessage, setProposalMessage] = useState('');
  const [acceptedCollabTerms, setAcceptedCollabTerms] = useState(true);
  const [proposalResult, setProposalResult] = useState<any | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedFilter(filter.trim()), 250);
    return () => clearTimeout(t);
  }, [filter]);

  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    try {
      if (consumeReopenRequirementModalFlag(localStorage)) {
        setPublishDefaultTab('demanda');
        setIsPublishOpen(true);
      }
    } catch (_) {}
  }, [user]);

  const { data: requirementsData, isLoading: loading, refetch } = trpc.janIA.listActiveRequirements.useQuery({
    search: smartCriteria ? undefined : debouncedFilter || undefined,
    propertyType: typeFilter === 'land' ? landType : typeFilter === 'all' ? undefined : typeFilter,
    transactionType: txFilter === 'all' ? undefined : txFilter,
    limit: 300,
  });

  const requirements = requirementsData || [];

  const handleRunSmartMatch = async ({ text, file }: { text: string; file?: File | null }) => {
    const cleanText = text.trim();
    if (!cleanText && !file) return;

    setIsSmartAnalyzing(true);
    try {
      if (file) {
        const isPdf = file.type.includes('pdf') || /\.pdf$/i.test(file.name);
        setSmartAnalyzingLabel(isPdf ? 'Leyendo PDF...' : 'Leyendo flyer...');
        const base64 = await fileToBase64(file);
        const aiRes = await parsePropertyTextMutation.mutateAsync({
          text: cleanText,
          pdfBase64: base64,
          pdfMimeType: file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
          fileName: file.name,
        });
        const merged = normalizeAiParsedToCriteria(
          aiRes,
          'property',
          cleanText || file.name,
          isPdf ? 'PDF' : 'Captura / Flyer',
        );
        setSmartCriteria(merged);
        if (!cleanText && merged.title) setFilter(merged.title);
        toast.success('Archivo analizado por JanIA. Mostrando compradores compatibles.');
        return;
      }

      if (looksLikeUrl(cleanText)) {
        const targetUrl = extractFirstUrl(cleanText) || cleanText;
        setSmartAnalyzingLabel('Leyendo enlace...');
        try {
          const linkRes = await extractFromLinkMutation.mutateAsync({ url: targetUrl });
          setSmartCriteria(
            normalizeAiParsedToCriteria(linkRes, 'property', cleanText, 'Enlace web'),
          );
          toast.success('Enlace analizado por JanIA. Mostrando compradores compatibles.');
          return;
        } catch {
          const detFallback = buildDeterministicCriteriaFromText(cleanText, 'property', 'Enlace web');
          setSmartCriteria(detFallback);
          toast.info('No pudimos abrir ese enlace externo; puedes pegar el texto o subir el PDF del inmueble.');
          return;
        }
      }

      // Respuesta instantánea determinista (0 ms) + enriquecimiento IA silencioso
      setSmartAnalyzingLabel('Buscando compradores...');
      const det = buildDeterministicCriteriaFromText(cleanText, 'property', 'Texto');
      setSmartCriteria(det);
      try {
        const aiRes = await parsePropertyTextMutation.mutateAsync({ text: cleanText });
        if (aiRes) {
          setSmartCriteria(normalizeAiParsedToCriteria(aiRes, 'property', cleanText, 'Texto'));
        }
      } catch {
        // Mantiene la evaluación determinista instantánea sin errores
      }
      toast.success('JanIA comparó tu inmueble contra las demandas activas.');
    } catch (err: any) {
      toast.error(err?.message || 'No pudimos analizar el inmueble o archivo. Intenta de nuevo.');
    } finally {
      setIsSmartAnalyzing(false);
    }
  };

  const handlePublishPropertyFromCriteria = () => {
    const prefill = smartCriteria?.rawText || filter.trim();
    if (!user) {
      try {
        localStorage.setItem('vecy_login_return_url', '/demandas');
        if (prefill.trim()) {
          localStorage.setItem(
            'vecy_smart_match_pending_publish',
            JSON.stringify({ tab: 'oferta', text: prefill.trim(), createdAt: Date.now() }),
          );
        }
      } catch (_) {}
      toast.info('Inicia sesión gratis para publicar tu inmueble en la Tienda de Ofertas.');
      navigate('/login?redirect=/demandas');
      return;
    }
    setPublishPrefillText(prefill);
    setPublishDefaultTab('oferta');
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
      if (parsed.tab === 'oferta' && typeof parsed.text === 'string' && parsed.text.trim()) {
        localStorage.removeItem('vecy_smart_match_pending_publish');
        setPublishPrefillText(parsed.text.trim());
        setPublishDefaultTab('oferta');
        setIsPublishOpen(true);
        toast.success('¡Listo! Recuperamos los datos de tu inmueble para publicarlo en un clic.');
      }
    } catch (_) {
      try {
        localStorage.removeItem('vecy_smart_match_pending_publish');
      } catch (_) {}
    }
  }, [user]);

  // Red Privada VECY (≤ 15 días): devuelve compradores/arrendatarios compatibles 100 % blindados
  const excludeReqIds = useMemo(
    () => (requirements as any[]).map((r) => Number(r.id)).filter(Boolean),
    [requirements],
  );
  const { data: privateDemandMatches, isFetching: isLoadingPrivateDemands } = trpc.janIA.smartMatchNetwork.useQuery(
    {
      criteria: smartCriteria,
      excludeIds: excludeReqIds,
      limit: 18,
    },
    { enabled: Boolean(smartCriteria) },
  );

  const smartMatchRanked = useMemo(() => {
    if (!smartCriteria) return null;
    const scored: Array<{ req: any; match: SmartMatchResult }> = [];
    for (const req of requirements as any[]) {
      const match = scoreDemandAgainstPropertyCriteria(req, smartCriteria);
      if (match.tier === 'match' || match.tier === 'close') {
        scored.push({ req, match });
      }
    }
    scored.sort((a, b) => b.match.score - a.match.score);
    const exact = scored.filter((x) => x.match.tier === 'match');
    const close = scored.filter((x) => x.match.tier === 'close');
    return {
      items: exact.length > 0 ? [...exact, ...close] : close,
      exactCount: exact.length,
      closeCount: close.length,
      totalEvaluated: requirements.length,
    };
  }, [smartCriteria, requirements]);

  const combinedMatchStats = useMemo(() => {
    if (!smartMatchRanked) return null;
    return {
      exactCount: smartMatchRanked.exactCount + (privateDemandMatches?.exactCount ?? 0),
      closeCount: smartMatchRanked.closeCount + (privateDemandMatches?.closeCount ?? 0),
      totalEvaluated: smartMatchRanked.totalEvaluated + (privateDemandMatches?.totalEvaluated ?? 0),
    };
  }, [smartMatchRanked, privateDemandMatches]);

  const smartMatchMap = useMemo(() => {
    const map = new Map<number, SmartMatchResult>();
    if (smartMatchRanked) {
      for (const row of smartMatchRanked.items) map.set(Number(row.req.id), row.match);
    }
    return map;
  }, [smartMatchRanked]);

  const filteredRequirements = smartMatchRanked
    ? smartMatchRanked.items.map((x) => x.req)
    : requirements;

  // Paginación Doctrinal y Selector de Lotes por Página
  const [pageSize, setPageSize] = useState<number>(9);
  const [currentPage, setCurrentPage] = useState<number>(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedFilter, typeFilter, landType, txFilter, pageSize]);

  const totalItems = filteredRequirements.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;

  const paginatedRequirements = useMemo(() => {
    if (pageSize >= totalItems) return filteredRequirements;
    const startIndex = (currentPage - 1) * pageSize;
    return filteredRequirements.slice(startIndex, startIndex + pageSize);
  }, [filteredRequirements, currentPage, pageSize, totalItems]);

  const formatPrice = (price: number | string) => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(Number(price));
  };

  const { data: myProperties, isLoading: loadingMyProps, refetch: refetchMyProps } = trpc.properties.myList.useQuery(
    undefined,
    { enabled: Boolean(user && proposeReq) }
  );

  const { data: myProposals, refetch: refetchMyProposals } = trpc.matching.listMyProposals.useQuery(
    undefined,
    { enabled: Boolean(user) }
  );

  const proposedByReqId = useMemo(() => {
    const map = new Map<number, any>();
    for (const row of myProposals || []) {
      map.set(row.proposal.requirementId, row);
    }
    return map;
  }, [myProposals]);

  const proposeMutation = trpc.matching.proposePropertyToRequirement.useMutation({
    onSuccess: (res) => {
      setProposalResult(res);
      refetchMyProposals();
      refetch();
      if (res.agreementRequired) {
        toast.success(`Inmueble evaluado (${Math.round(res.matchScore)}% afinidad). Firma el acuerdo digital para liberar el contacto.`);
      } else {
        toast.success(`Postulación registrada con ${Math.round(res.matchScore)}% de afinidad.`);
      }
    },
    onError: (err) => {
      toast.error(err.message || 'No se pudo enviar la postulación.');
    },
  });

  const handleOpenProposeModal = (req: any) => {
    if (!user) {
      try {
        localStorage.setItem('vecy_login_return_url', '/demandas');
      } catch (_) {}
      toast.info('Inicia sesión como asesor para postular tu inmueble con protección antielusión 40/20/40.');
      navigate('/login?redirect=/demandas');
      return;
    }
    setProposeReq(req);
    setSelectedPropertyId(null);
    setProposalMessage('');
    setAcceptedCollabTerms(true);
    setProposalResult(null);
  };

  const handleSubmitProposal = () => {
    if (!proposeReq || !selectedPropertyId) {
      toast.error('Selecciona uno de tus inmuebles publicados para postular.');
      return;
    }
    if (!acceptedCollabTerms) {
      toast.error('Debes aceptar la trazabilidad y esquema colaborativo 40/20/40 para continuar.');
      return;
    }
    proposeMutation.mutate({
      requirementId: proposeReq.id,
      propertyId: selectedPropertyId,
      message: proposalMessage.trim() || undefined,
    });
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-transparent text-foreground selection:bg-primary/30 relative">
      <NetworkBackground />
      <Navbar />

      {/* HERO SECTION */}
      <PageHeroHeader
        eyebrow="Marketplace de Demandas Calificadas"
        titleTop="TIENDA DE"
        titleBottom="DEMANDAS"
        subtitle="Conecta con asesores que ya tienen el comprador verificado. Si tienes el inventario que coincide con el requerimiento, tienes el cierre asegurado."
        subline="Compradores Reales y Filtro de Seguridad"
        className="z-10"
      >
        {/* ── Contador de Demandas Calificadas y Acción Principal Contextual Única ── */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-4">
          <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-900/90 border border-white/10 shadow-lg backdrop-blur-md">
            <Briefcase className="w-4 h-4 text-primary" />
            <span className="text-xs font-black uppercase tracking-widest text-zinc-300">
              Demandas Activas:
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-xs bg-primary/20 text-primary font-black">
              {requirements.length}
            </span>
          </div>

          <button
            onClick={() => {
              setPublishDefaultTab('demanda');
              setIsPublishOpen(true);
            }}
            className="btn-gold px-8 py-3.5 text-xs tracking-widest uppercase font-black gap-2.5 inline-flex items-center shadow-[0_0_30px_rgba(212,175,55,0.4)] hover:scale-105 transition-all cursor-pointer"
            title="Publicar requerimiento o demanda de compra/arriendo con asistencia de JanIA"
          >
            <Plus className="w-4 h-4 text-black" />
            <span>PUBLICAR DEMANDA</span>
          </button>
        </div>
      </PageHeroHeader>

      {/* BARRA MÁGICA DE MATCH CON JANIA + FILTROS RÁPIDOS DISCRETOS */}
      <SmartMatchSearchBar
        mode="demands"
        value={filter}
        onChange={(nextVal) => {
          setFilter(nextVal);
          if (!nextVal.trim() && smartCriteria) setSmartCriteria(null);
        }}
        onRunSmartMatch={handleRunSmartMatch}
        onClearSmartMatch={() => setSmartCriteria(null)}
        isAnalyzing={isSmartAnalyzing}
        analyzingLabel={smartAnalyzingLabel}
        activeCriteria={smartCriteria}
        matchStats={combinedMatchStats}
        onPublishFromCriteria={handlePublishPropertyFromCriteria}
        quickFiltersSlot={
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full">
              <label className="flex min-h-10 flex-1 sm:flex-initial min-w-[175px] items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.03] px-3 focus-within:border-[#d4af37]">
                <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-[#f5d77f]">Tipo</span>
                <select
                  aria-label="Tipo de inmueble buscado"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  {Object.entries(DEMAND_TYPE_LABELS).map(([key, label]) => (
                    <option key={key} value={key} className="bg-zinc-950 text-white">
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex min-h-10 flex-1 sm:flex-initial min-w-[160px] items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-white/[0.03] px-3 focus-within:border-[#d4af37]">
                <span className="shrink-0 text-[10px] font-black uppercase tracking-widest text-[#f5d77f]">Negocio</span>
                <select
                  aria-label="Tipo de negocio"
                  value={txFilter}
                  onChange={(e) => setTxFilter(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  <option value="all" className="bg-zinc-950 text-white">Todo negocio</option>
                  <option value="venta" className="bg-zinc-950 text-white">Compra / Venta</option>
                  <option value="arriendo" className="bg-zinc-950 text-white">Arriendo</option>
                  <option value="venta_o_arriendo" className="bg-zinc-950 text-white">Venta o Arriendo</option>
                  <option value="venta_permuta" className="bg-zinc-950 text-white">Venta / Permuta</option>
                  <option value="permuta" className="bg-zinc-950 text-white">Permuta</option>
                  <option value="arriendo_con_opcion_de_compra" className="bg-zinc-950 text-white">Arriendo con opción de compra</option>
                </select>
              </label>
            </div>
            {typeFilter === 'land' && <LandCatalogFilter value={landType} onChange={setLandType} />}
          </div>
        }
      />

      {/* GRID DE REQUERIMIENTOS */}
      <section className="py-14 bg-transparent relative z-10" id="demandas-grid-anchor">
        <div className="container">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-4 border-b border-white/5">
            <div>
              <h2 className="vecy-title-section text-xl sm:text-2xl font-black uppercase tracking-tight flex items-center gap-3">
                <span>{totalItems} {totalItems === 1 ? 'Demanda Activa' : 'Demandas Activas'}</span>
                {filter && (
                  <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300 border border-white/10 font-bold">
                    "{filter}"
                  </span>
                )}
              </h2>
              <p className="text-xs text-zinc-500 mt-1 uppercase tracking-widest font-semibold">
                Requerimientos verificados con presupuesto y comprador real
                {totalItems > 0 && pageSize < totalItems && (
                  <span className="text-primary font-bold ml-2">
                    · Página {currentPage} de {totalPages} (Mostrando {(currentPage - 1) * pageSize + 1} - {Math.min(currentPage * pageSize, totalItems)})
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Selector desplegable de Demandas por Página */}
              <label className="flex items-center gap-2 rounded-xl border border-[#d4af37]/35 bg-white/[0.04] px-3 py-2">
                <span className="text-[10px] font-black text-[#f5d77f] uppercase tracking-widest">
                  Mostrar
                </span>
                <select
                  aria-label="Demandas por página"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-transparent text-xs font-bold text-white cursor-pointer focus:outline-none"
                >
                  {[6, 9, 12, 24, 150].map((size) => (
                    <option key={size} value={size} className="bg-zinc-950 text-white">
                      {size === 150 ? 'Todas' : `${size} por página`}
                    </option>
                  ))}
                </select>
              </label>

              {filter && (
                <button
                  onClick={() => setFilter('')}
                  className="text-xs font-bold uppercase tracking-wider text-primary hover:underline cursor-pointer"
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>
          </div>
          {loading || (Boolean(smartCriteria) && isLoadingPrivateDemands) ? (
            <div className="flex flex-col items-center justify-center py-40 gap-4">
              <Loader2 className="w-10 h-10 text-primary animate-spin" />
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-gray-500">Sincronizando Demandas...</p>
            </div>
          ) : filteredRequirements.length === 0 && (privateDemandMatches?.items?.length ?? 0) === 0 ? (
            <div className="text-center py-40 border-2 border-dashed border-white/5 rounded-[2rem]">
              <Users className="w-12 h-12 text-gray-700 mx-auto mb-6" />
              <p className="text-gray-500 uppercase tracking-widest font-bold">No se encontraron requerimientos activos.</p>
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
              {paginatedRequirements.map((req: any, idx: number) => {
                const catGroup = getPropertyCategoryGroup(req.tipoInmuebleDeseado);
                const parkingType = getParkingPropertyType(req.tipoInmuebleDeseado);
                const extras = typeof req.caracteristicasDeseadas === 'object' && req.caracteristicasDeseadas
                  ? req.caracteristicasDeseadas
                  : null;
                const otrasSpecs = extras?.otrasEspecificaciones || null;
                const cityLabel = req.addressCity || req.ciudadDeseada || 'Colombia';
                const localityLabel = req.addressLocality || '';
                const barrioLabel = req.addressNeighborhood || extras?.vereda || req.zonaDeseada || 'Cualquier sector';

                const matchInfo = smartMatchMap.get(Number(req.id));

                return (
                <ScrollReveal key={req.id} delay={0.08 * (idx % 3)} direction="up" className="h-full">
                  <div className="vecy-card-apple p-6 sm:p-7 flex flex-col justify-between h-full group hover:glow-gold transition-all duration-500 border-primary/20">
                    <div className="flex-1 flex flex-col">
                      {matchInfo && (
                        <div
                          className={`mb-4 rounded-xl px-3 py-2 border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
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
                      {/* Header: Tipo de Inmueble y Negocio */}
                      <div className="flex justify-between items-start gap-2 mb-5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="bg-primary/10 border border-primary/25 px-3 py-1 rounded-full">
                            <span className="text-[10px] font-black uppercase tracking-widest text-primary">
                              {parkingType ? PARKING_PROPERTY_LABELS[parkingType] : (extras?.tipoExacto || DEMAND_TYPE_LABELS[req.tipoInmuebleDeseado] || req.tipoInmuebleDeseado)}
                            </span>
                          </div>
                          <div className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-full">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                              {TX_TYPE_LABELS[req.tipoNegocioDeseado] || req.tipoNegocioDeseado}
                            </span>
                          </div>
                        </div>
                        <div className="text-[10px] font-bold text-gray-500 uppercase font-mono shrink-0">
                          {new Date(req.createdAt).toLocaleDateString('es-CO')}
                        </div>
                      </div>

                      {req.name && (
                        <h3 className="text-sm font-black text-white mb-4 line-clamp-2">{req.name}</h3>
                      )}

                      {/* Ubicación Nacional Completa */}
                      <div className="space-y-4 mb-6">
                        <div className="flex items-start gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center flex-shrink-0 group-hover:bg-primary/20 transition-colors border border-white/5">
                            <MapPin className="w-4 h-4 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[9px] text-gray-500 font-bold uppercase tracking-widest mb-0.5">Barrio / Vereda · Localidad</p>
                            <p className="text-white font-bold leading-snug text-sm break-words">
                              {barrioLabel}{localityLabel ? ` · ${localityLabel}` : ''}
                            </p>
                            <p className="text-gray-400 text-xs mt-0.5">
                              {cityLabel}{extras?.departamento ? `, ${extras.departamento}` : ''}
                            </p>
                          </div>
                        </div>

                        {/* Presupuesto */}
                        <div className="flex items-start gap-3.5 bg-black/40 border border-white/5 rounded-2xl p-3.5">
                          <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 border border-primary/20">
                            <DollarSign className="w-4 h-4 text-primary" />
                          </div>
                          <div>
                            <p className="text-[9px] text-gray-500 font-bold uppercase tracking-widest mb-0.5">Presupuesto Máximo</p>
                            <p className="text-primary text-lg sm:text-xl font-black font-mono">
                              {req.presupuestoMax ? formatPrice(req.presupuestoMax) : 'A convenir'}
                            </p>
                          </div>
                        </div>

                        {/* Distribución / Área adaptada a tipología */}
                        <div className="flex flex-wrap gap-4 pt-3 border-t border-white/5">
                          {req.areaMin && Number(req.areaMin) > 0 && (
                            <div className="flex items-center gap-1.5">
                              <Maximize2 className="w-3.5 h-3.5 text-primary" />
                              <span className="text-xs font-bold text-white">{Number(req.areaMin).toLocaleString('es-CO')} m²+</span>
                            </div>
                          )}
                          {catGroup === 'residential' && req.habitacionesMin != null && (
                            <div className="flex items-center gap-1.5">
                              <Bed className="w-4 h-4 text-gray-500" />
                              <span className="text-xs font-bold text-white">{req.habitacionesMin} Hab</span>
                            </div>
                          )}
                          {catGroup !== 'land' && req.banosMin != null && (
                            <div className="flex items-center gap-1.5">
                              <Bath className="w-4 h-4 text-gray-500" />
                              <span className="text-xs font-bold text-white">{req.banosMin}+ Baños</span>
                            </div>
                          )}
                          {catGroup !== 'land' && req.parqueaderosMin != null && req.parqueaderosMin > 0 && (
                            <div className="flex items-center gap-1.5">
                              <Car className="w-3.5 h-3.5 text-gray-500" />
                              <span className="text-xs font-bold text-white">{req.parqueaderosMin}+ Garajes</span>
                            </div>
                          )}
                        </div>

                        {otrasSpecs && (
                          <div className="text-[11px] text-zinc-300 bg-white/[0.03] border border-white/5 rounded-xl p-2.5 line-clamp-2">
                            <span className="text-primary font-bold">Especificaciones: </span>{otrasSpecs}
                          </div>
                        )}
                      </div>

                      {/* Perfil del Asesor con Contacto Blindado */}
                      <div className="bg-white/[0.02] rounded-2xl p-4 border border-white/5 mt-auto mb-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border border-primary/20 flex-shrink-0">
                              <ShieldCheck className="w-4 h-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[8px] text-gray-500 font-bold uppercase tracking-widest">Contacto Protegido · Antielusión</p>
                              <p className="text-white text-xs sm:text-sm font-bold truncate">{req.nombreUsuarioWhatsapp || 'Asesor Verificado VECY'}</p>
                            </div>
                          </div>
                          {Number(req.proposalsCount || 0) > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-primary/15 text-primary border border-primary/30 shrink-0">
                              {req.proposalsCount} {req.proposalsCount === 1 ? 'postulación' : 'postulaciones'}
                            </span>
                          )}
                        </div>
                        {proposedByReqId.get(req.id) && (
                          <div className="text-[10px] font-bold px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-center justify-between gap-2">
                            <span>
                              Postulado ({Math.round(Number(proposedByReqId.get(req.id).proposal.matchScore || 0))}%)
                            </span>
                            {proposedByReqId.get(req.id).proposal.status === 'pending_signature' && proposedByReqId.get(req.id).proposal.signatureToken ? (
                              <a
                                href={`/firma-match/${proposedByReqId.get(req.id).proposal.signatureToken}`}
                                className="underline text-[#fcf6ba] font-black"
                              >
                                Firmar Acuerdo →
                              </a>
                            ) : (
                              <span className="text-emerald-400">Acuerdo Firmado ✓</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Botón de Postulación Segura (Sin exponer WhatsApp directo) */}
                    <div className="mt-2 pt-3 border-t border-white/5">
                      <button
                        onClick={() => handleOpenProposeModal(req)}
                        className="btn-gold w-full min-h-[46px] py-3.5 px-4 rounded-xl text-[10px] tracking-[0.18em] font-black group-hover:glow-gold-sm active:scale-[0.98] touch-manipulation transition-all cursor-pointer shadow-md flex items-center justify-center gap-2"
                      >
                        <Zap className="w-3.5 h-3.5 inline-block shrink-0" />
                        <span>TENGO EL INMUEBLE MATCH</span>
                      </button>
                    </div>
                  </div>
                </ScrollReveal>
                );
              })}
            </div>

            {/* ── BARRA DE PAGINACIÓN FLUIDA & SELECTOR DE PÁGINAS ── */}
            {totalPages > 1 && (
              <div className="mt-12 flex flex-col sm:flex-row items-center justify-between gap-4 pt-8 border-t border-white/10">
                <div className="text-xs text-zinc-400 font-mono">
                  Mostrando <strong className="text-white">{(currentPage - 1) * pageSize + 1}</strong> - <strong className="text-white">{Math.min(currentPage * pageSize, totalItems)}</strong> de <strong className="text-primary">{totalItems}</strong> requerimientos
                </div>

                <div className="flex items-center gap-1.5 flex-wrap justify-center">
                  <button
                    onClick={() => {
                      setCurrentPage(prev => Math.max(prev - 1, 1));
                      const el = document.getElementById('demandas-grid-anchor');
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
                              const el = document.getElementById('demandas-grid-anchor');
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
                      const el = document.getElementById('demandas-grid-anchor');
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

          {smartCriteria && (privateDemandMatches?.items?.length ?? 0) > 0 && (
            <div className={`${filteredRequirements.length > 0 ? 'mt-14 pt-10 border-t border-white/10' : ''} space-y-6`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span>Compradores y arrendatarios compatibles en la Red Privada VECY (≤ 15 días)</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    Evaluamos {privateDemandMatches?.totalEvaluated ?? 0} requerimientos activos recientes. Los datos de contacto y el origen permanecen protegidos bajo acuerdo 40/20/40.
                  </p>
                </div>
              </div>

              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(privateDemandMatches?.items || []).map((item: any) => {
                  const waText = `Hola Eduardo / Jani, encontré este comprador/arrendatario en la Barra Mágica de VECY: ${item.code} (${item.score}% · Busca ${item.propertyTypeLabel} en ${item.transactionTypeLabel}, ${item.zone}, ${item.city}, ${item.budgetLabel}). Quiero conectar las puntas bajo 40/20/40.`;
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
                            Busca {item.propertyTypeLabel} · {item.transactionTypeLabel}
                          </p>
                          <p className="text-xs text-zinc-300 mt-0.5">
                            {item.zone}, {item.city} · Hace {item.daysAgo === 0 ? 'hoy' : `${item.daysAgo}d`}
                          </p>
                        </div>

                        <p className="text-base font-black text-[#f5d77f]">{item.budgetLabel}</p>

                        <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-200">
                          {item.areaMin && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">≥ {item.areaMin} m²</span>}
                          {item.bedroomsMin && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.bedroomsMin} hab</span>}
                          {item.bathroomsMin && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.bathroomsMin}+ baños</span>}
                          {item.garagesMin && <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10">{item.garagesMin}+ garajes</span>}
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
                          <span>Contacto protegido (40/20/40)</span>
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

      {/* CTA FINAL */}
      <section className="py-20 sm:py-32 bg-black/30 relative overflow-x-clip z-10">
        <div className="absolute top-0 left-0 w-full h-px separator-gold" />
        <div className="container relative z-10 text-center">
          <ScrollReveal>
            <h2 className="vecy-title-section uppercase tracking-tighter">¿TIENES UN <span className="text-primary">COMPRADOR</span>?</h2>
            <p className="vecy-subtitle max-w-2xl mx-auto mb-12 uppercase tracking-widest text-xs font-bold mt-4">
              Publica tu requerimiento y deja que la red encuentre el inmueble perfecto por ti.
            </p>
            <button 
              onClick={() => {
                setPublishDefaultTab('demanda');
                setIsPublishOpen(true);
              }}
              className="btn-gold w-full sm:w-auto px-7 sm:px-10 py-3.5 text-xs sm:text-sm tracking-wider uppercase cursor-pointer rounded-2xl inline-flex items-center justify-center gap-2.5"
            >
              <PlusCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              Publicar Requerimiento
            </button>
          </ScrollReveal>
        </div>
      </section>

      <Footer />

      {/* MODAL POSTULAR INMUEBLE A REQUERIMIENTO (CONTACTO BLINDADO + FIRMA LEY 527) */}
      {proposeReq && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-xl rounded-3xl bg-[#0a0a0f]/95 backdrop-blur-xl border border-[#d4af37]/35 shadow-2xl p-5 sm:p-6 space-y-5 text-white max-h-[92dvh] overflow-y-auto overscroll-contain">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-primary">
                  <Lock className="w-3.5 h-3.5" /> Postulación Segura 40/20/40
                </span>
                <h3 className="text-lg font-black mt-1">
                  Postular Inmueble al Requerimiento #R{proposeReq.id}
                </h3>
                <p className="text-xs text-zinc-400">
                  {proposeReq.name || `${DEMAND_TYPE_LABELS[proposeReq.tipoInmuebleDeseado] || proposeReq.tipoInmuebleDeseado} en ${proposeReq.addressNeighborhood || proposeReq.ciudadDeseada}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProposeReq(null)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {proposalResult ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Postulación Registrada
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full font-black text-[11px] ${proposalResult.qualifiesHighMatch ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                      {Math.round(proposalResult.matchScore)}% Afinidad
                    </span>
                  </div>
                  <p className="text-zinc-300 leading-relaxed">
                    {proposalResult.agreementRequired
                      ? 'Para proteger tu comisión colaborativa 40/20/40 y liberar el contacto oficial de la punta demandante, completa la firma digital Ley 527:'
                      : 'Tu postulación quedó registrada y vinculada al requerimiento.'}
                  </p>
                </div>

                {proposalResult.agreementRequired && proposalResult.signatureUrl && (
                  <a
                    href={proposalResult.signatureUrl}
                    className="btn-gold w-full py-3.5 px-5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2"
                  >
                    <FileSignature className="w-4 h-4" />
                    <span>Firmar Acuerdo Digital y Desbloquear Contacto</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setProposeReq(null)}
                  className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-zinc-200">1. Selecciona tu inmueble propio *</label>
                    <button
                      type="button"
                      onClick={() => {
                        setProposeReq(null);
                        setPublishDefaultTab('oferta');
                        setIsPublishOpen(true);
                      }}
                      className="text-[11px] text-primary hover:underline font-bold cursor-pointer"
                    >
                      + Subir inmueble nuevo
                    </button>
                  </div>

                  {loadingMyProps ? (
                    <div className="py-8 flex items-center justify-center text-zinc-400 text-xs gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span>Cargando tus inmuebles...</span>
                    </div>
                  ) : !myProperties || myProperties.length === 0 ? (
                    <div className="p-5 rounded-2xl border border-dashed border-white/15 text-center space-y-3">
                      <Building2 className="w-8 h-8 text-zinc-500 mx-auto" />
                      <p className="text-xs text-zinc-400">
                        Aún no tienes inmuebles cargados en tu inventario para postular a este requerimiento.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setProposeReq(null);
                          setPublishDefaultTab('oferta');
                          setIsPublishOpen(true);
                        }}
                        className="btn-gold px-5 py-2 rounded-xl text-xs font-black cursor-pointer"
                      >
                        Publicar / Importar Inmueble Ahora
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {myProperties.map((prop: any) => {
                        const isSelected = selectedPropertyId === prop.id;
                        return (
                          <button
                            key={prop.id}
                            type="button"
                            onClick={() => setSelectedPropertyId(prop.id)}
                            className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                              isSelected
                                ? 'bg-primary/15 border-primary text-white'
                                : 'bg-black/50 border-white/10 text-zinc-300 hover:border-white/25'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{prop.name}</p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {prop.addressNeighborhood || prop.zone}, {prop.addressCity || prop.city || 'Colombia'} · {prop.areaTotal || '-'} m²
                              </p>
                            </div>
                            <span className="text-xs font-black text-primary font-mono shrink-0">
                              {formatPrice(prop.price)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="proposal-note" className="text-xs font-bold text-zinc-200 block mb-1">
                    2. Nota técnica para el colega (sin teléfonos ni correos)
                  </label>
                  <textarea
                    id="proposal-note"
                    rows={2}
                    value={proposalMessage}
                    onChange={(e) => setProposalMessage(e.target.value)}
                    placeholder="Ej: Propiedad al día en tradición, entrega inmediata, disponibilidad para visita esta semana..."
                    className="w-full bg-black/60 border border-white/10 focus:border-primary rounded-xl p-3 text-xs text-white outline-none"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-primary/10 border border-primary/30 text-[11px] text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedCollabTerms}
                    onChange={(e) => setAcceptedCollabTerms(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#bf953f]"
                  />
                  <span>
                    Acepto respetar la trazabilidad colaborativa <strong>40/20/40</strong> y completar la firma digital del acuerdo antes de acceder al contacto directo.
                  </span>
                </label>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setProposeReq(null)}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!selectedPropertyId || proposeMutation.isPending}
                    onClick={handleSubmitProposal}
                    className="btn-gold px-5 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {proposeMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                    <span>Enviar Postulación</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE PUBLICACIÓN UNIFICADO */}
      <UnifiedPublishModal
        isOpen={isPublishOpen}
        onClose={() => {
          setIsPublishOpen(false);
          setPublishPrefillText(undefined);
        }}
        defaultTab={publishDefaultTab}
        initialPrefillText={publishPrefillText}
        onSuccess={() => {
          refetch();
          refetchMyProps();
        }}
      />
    </div>
  );
}
