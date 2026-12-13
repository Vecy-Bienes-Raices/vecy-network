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
  Camera
} from 'lucide-react';
import { ScrollReveal } from '@/components/ScrollReveal';
import { useAuth } from '@/_core/hooks/useAuth';
import UnifiedPublishModal from '@/components/publish/UnifiedPublishModal';
import { toast } from 'sonner';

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
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [debouncedCity, setDebouncedCity] = useState('');
  const [onlyWithPhotos, setOnlyWithPhotos] = useState(false);
  const [transactionFilter, setTransactionFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'recommended' | 'recent' | 'price_asc' | 'price_desc' | 'area_desc'>('recommended');
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [publishTab, setPublishTab] = useState<'oferta' | 'demanda'>('oferta');
  const [publishAssistantTab, setPublishAssistantTab] = useState<'url' | 'text' | 'pdf'>('text');
  const { user } = useAuth();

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
    setPublishTab('oferta');
    setPublishAssistantTab(assistantTab);
    setIsPublishOpen(true);
  };

  // Debounce para búsqueda y ciudad en tiempo real
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setDebouncedCity(cityFilter.trim());
    }, 280);
    return () => clearTimeout(handler);
  }, [searchQuery, cityFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilter, transactionFilter, debouncedSearch, debouncedCity, onlyWithPhotos, sortBy, pageSize]);

  // Consulta paginada en PostgreSQL priorizando publicaciones completas con fotos propias
  const { data: catalogData, isLoading, isFetching, refetch } = trpc.properties.listCatalog.useQuery({
    type: activeFilter === 'all' ? undefined : activeFilter,
    transactionType: transactionFilter === 'all' ? undefined : transactionFilter,
    search: debouncedSearch || undefined,
    city: debouncedCity || undefined,
    onlyWithPhotos: onlyWithPhotos || undefined,
    sortBy,
    page: currentPage,
    pageSize,
  });

  const paginatedProperties = useMemo(() => catalogData?.items || [], [catalogData]);
  const totalItems = catalogData?.total ?? paginatedProperties.length;
  const totalPages = catalogData?.totalPages ?? 1;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-background text-foreground selection:bg-primary/30">
      <Navbar />

      <main id="main-content" tabIndex={-1}>
      {/* ── HERO SECTION GOLD LUXURY ── */}
      <section className="relative pt-28 sm:pt-36 pb-12 sm:pb-16 overflow-hidden border-b border-white/5 bg-gradient-to-b from-black via-zinc-950 to-background">
        <NetworkBackground />
        {/* Glow de fondo */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[650px] h-[320px] bg-primary/10 rounded-full blur-[120px] pointer-events-none" />

        <div className="container relative z-10 text-center max-w-4xl mx-auto px-4">
          <ScrollReveal delay={0.1}>
            <div className="flex items-center justify-center gap-3 mb-6">
              <span className="vecy-accent-tag">Red Colaborativa de Inmuebles Auditados</span>
              <div className="h-px w-12 bg-primary/40"></div>
            </div>

            <h1 className="flex flex-col items-center mb-6">
              <span className="font-['Audiowide'] text-white text-3xl sm:text-5xl md:text-7xl lg:text-8xl tracking-[0.1em] sm:tracking-[0.16em] uppercase leading-none drop-shadow-[0_4px_30px_rgba(255,255,255,0.2)]">
                TIENDA DE
              </span>
              <span className="font-['Audiowide'] text-gradient-gold text-2xl sm:text-3xl md:text-4xl lg:text-5xl tracking-[0.2em] sm:tracking-[0.25em] uppercase leading-tight mt-3">
                OFERTAS
              </span>
            </h1>

            <p className="vecy-subtitle max-w-2xl mx-auto mb-10 text-base sm:text-xl md:text-2xl leading-relaxed text-zinc-300">
              Explora inventario inmobiliario verificado en tiempo real. Contacta captadores oficiales, coordina visitas y cierra negocios con respaldo legal.
              <span className="text-white font-bold block mt-3 uppercase tracking-widest text-xs sm:text-sm">
                Inmuebles Auditados con Respaldo Jurídico
              </span>
            </p>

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
                <span>+ PUBLICAR OFERTA</span>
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
          </ScrollReveal>
        </div>
      </section>

      {/* ── BARRA DE FILTROS, BÚSQUEDA Y CONTROL ── */}
      <section className="py-4 sm:py-6 bg-zinc-950 border-b border-white/10 xl:sticky xl:top-20 z-30 shadow-2xl transition-all">
        <div className="container space-y-3 sm:space-y-4">
          <div role="group" aria-label="Tipo de inmueble" className="hidden xl:flex flex-wrap items-center gap-2 pb-2">
            {FILTER_CONFIG.map((f) => {
              const isSelected = activeFilter === f.id;
              return (
                <button
                  type="button"
                  key={f.id}
                  aria-pressed={isSelected}
                  onClick={() => setActiveFilter(f.id)}
                  className={`shrink-0 px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider whitespace-nowrap transition-all duration-300 cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#bf953f] to-[#aa771c] text-black shadow-[0_0_20px_rgba(191,149,63,0.35)]'
                      : 'bg-zinc-900/80 text-zinc-400 hover:text-white hover:bg-zinc-800 border border-white/5'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 sm:gap-4">
            <div className="grid w-full min-w-0 gap-2 sm:grid-cols-2 xl:block xl:w-96">
              <div className="relative min-w-0">
                <Search aria-hidden="true" className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Buscar inmuebles"
                  placeholder="Ciudad, zona o código"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-11 bg-zinc-900/90 border border-white/10 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/40 transition-all shadow-inner"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Borrar búsqueda"
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-zinc-400 hover:text-white transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <label className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/90 px-3 focus-within:border-primary/60 xl:hidden">
                <span className="shrink-0 text-xs font-bold text-zinc-400">Tipo de inmueble</span>
                <select
                  value={activeFilter}
                  onChange={(e) => setActiveFilter(e.target.value as FilterType)}
                  className="min-w-0 flex-1 bg-transparent py-2.5 text-sm font-bold text-zinc-200"
                >
                  {FILTER_CONFIG.map(({ id, label }) => (
                    <option key={id} value={id} className="bg-zinc-900 text-white">{label}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Controles de Ciudad, Fotos, Transacción y Ordenamiento Ergonómicos */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full xl:w-auto sm:justify-end">
              <input
                type="text"
                aria-label="Filtrar por ciudad"
                placeholder="Ciudad"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="w-36 sm:w-40 bg-zinc-900/90 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-primary/60"
              />

              <button
                type="button"
                aria-pressed={onlyWithPhotos}
                onClick={() => setOnlyWithPhotos((v) => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  onlyWithPhotos
                    ? 'bg-primary/20 text-primary border-primary/50'
                    : 'bg-zinc-900/90 text-zinc-300 border-white/10 hover:text-white'
                }`}
                title="Mostrar únicamente inmuebles con fotografías propias cargadas"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Con fotos</span>
              </button>

              {/* Filtro de Negocio */}
              <label className="basis-full sm:basis-auto sm:flex-initial flex min-w-0 items-center justify-between gap-2 bg-zinc-900/90 px-3 py-2 rounded-xl border border-white/10">
                <span className="shrink-0 text-[10px] text-zinc-400 uppercase tracking-widest font-black">Negocio</span>
                <select
                  value={transactionFilter}
                  onChange={(e) => setTransactionFilter(e.target.value)}
                  className="min-w-0 bg-transparent text-zinc-200 text-xs font-bold cursor-pointer"
                >
                  <option value="all" className="bg-zinc-900 text-white">Todos</option>
                  <option value="venta" className="bg-zinc-900 text-white">Venta</option>
                  <option value="arriendo" className="bg-zinc-900 text-white">Arriendo</option>
                  <option value="venta_o_arriendo" className="bg-zinc-900 text-white">Venta o Arriendo</option>
                  <option value="venta_permuta" className="bg-zinc-900 text-white">Venta / Permuta</option>
                  <option value="permuta" className="bg-zinc-900 text-white">Permuta</option>
                  <option value="arriendo_con_opcion_de_compra" className="bg-zinc-900 text-white">Opción Compra</option>
                </select>
              </label>

              {/* Ordenar */}
              <div className="flex-1 min-w-0 sm:flex-initial flex items-center justify-between sm:justify-start gap-2 bg-zinc-900/90 px-3 py-2 rounded-xl border border-white/10">
                <ArrowUpDown className="w-3.5 h-3.5 text-primary shrink-0" />
                <select
                  aria-label="Ordenar ofertas"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="min-w-0 bg-transparent text-zinc-200 text-xs font-bold cursor-pointer"
                >
                  <option value="recommended" className="bg-zinc-900 text-white">Destacados (Con Fotos)</option>
                  <option value="recent" className="bg-zinc-900 text-white">Más Recientes</option>
                  <option value="price_asc" className="bg-zinc-900 text-white">Menor Precio</option>
                  <option value="price_desc" className="bg-zinc-900 text-white">Mayor Precio</option>
                  <option value="area_desc" className="bg-zinc-900 text-white">Mayor Área (m²)</option>
                </select>
              </div>

              {/* Botón Refrescar */}
              <button
                onClick={() => refetch()}
                className={`p-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white hover:border-primary/40 active:scale-95 touch-manipulation transition-all cursor-pointer shrink-0 ${
                  isFetching ? 'animate-spin text-primary' : ''
                }`}
                title="Actualizar catálogo"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── LISTADO DE INMUEBLES AUDITADOS ── */}
      <section className="py-14 bg-background" id="ofertas-grid-anchor">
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
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                  Mostrar:
                </span>
                <div className="inline-flex rounded-xl bg-zinc-900/90 border border-white/10 p-1">
                  {[6, 9, 12, 24, 150].map((size) => (
                    <button
                      key={size}
                      onClick={() => setPageSize(size)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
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

              {(debouncedSearch || debouncedCity || onlyWithPhotos || activeFilter !== 'all' || transactionFilter !== 'all') && (
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setCityFilter('');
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

          {isLoading ? (
            <div className="flex flex-col justify-center items-center py-36 text-zinc-400 gap-4">
              <Loader2 className="animate-spin w-10 h-10 text-primary" />
              <p className="text-xs uppercase tracking-widest font-bold text-zinc-500 animate-pulse">
                Consultando inventario en PostgreSQL VPS...
              </p>
            </div>
          ) : paginatedProperties.length === 0 ? (
            <div className="text-center py-28 border-2 border-dashed border-white/10 rounded-3xl bg-zinc-950/40 p-8">
              <Building2 className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
              <h3 className="text-lg font-bold text-white mb-2 uppercase tracking-wide">
                No se encontraron ofertas con estos criterios
              </h3>
              <p className="text-zinc-400 text-xs max-w-md mx-auto mb-6">
                Intenta ajustando el micro-barrio o seleccionando "Todos" para explorar todo el inventario auditado.
              </p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setCityFilter('');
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

                  return (
                    <ScrollReveal key={prop.id} delay={(idx % 3) * 0.08} direction="up">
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
                      />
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
        </div>
      </section>

      {/* ── BANNER ASESORÍA Y CAPTACIÓN ── */}
      <section className="py-24 bg-gradient-to-t from-black via-zinc-950 to-background border-t border-white/5">
        <div className="container text-center max-w-3xl">
          <ScrollReveal>
            <h2 className="vecy-title-hero uppercase text-2xl sm:text-4xl mb-4">
              ¿Tienes un inmueble o buscas algo <span className="text-gradient-gold">exclusivo</span>?
            </h2>
            <p className="vecy-subtitle text-sm text-zinc-400 mb-8 leading-relaxed">
              Publica tu oferta en la red para multiplicar visitas con colegas auditados, o activa a JanIA para encontrar el inmueble exacto que tu cliente necesita.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button 
                onClick={() => handleOpenPublishOffer('text')}
                className="btn-gold px-8 py-4 text-xs font-black tracking-widest uppercase cursor-pointer"
              >
                + SUBIR MI INMUEBLE AHORA
              </button>
              <button 
                onClick={() => navigate('/demandas')}
                className="btn-gold-outline px-8 py-4 text-xs font-black tracking-widest uppercase cursor-pointer"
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
        onClose={() => setIsPublishOpen(false)}
        defaultTab={publishTab}
        initialAssistantTab={publishAssistantTab}
        onSuccess={() => refetch()}
      />
    </div>
  );
}
