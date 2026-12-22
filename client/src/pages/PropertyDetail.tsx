import React, { useState, useMemo, useEffect } from 'react';
import { useRoute, useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import NetworkBackground from '@/components/NetworkBackground';
import PropertyGallery from '@/components/PropertyGallery';
import NeighborhoodMap from '@/components/NeighborhoodMap';
import AgentProToolsWidget from '@/components/AgentProToolsWidget';
import { 
  Loader2, 
  MapPin, 
  Share2, 
  CalendarCheck, 
  Download, 
  ShieldAlert,
  ArrowLeft,
  Search,
  Zap,
  Edit2,
  Building2,
  Home,
  Bed,
  Bath,
  Square,
  Car,
  CheckCircle2,
  Layers,
  Sparkles,
  Calendar,
  Warehouse,
  Briefcase,
  FileDown,
  Palette,
  EyeOff
} from 'lucide-react';
import ShareModal from '@/components/ShareModal';
import PropertyShareSheetModal from '@/components/PropertyShareSheetModal';
import BolsaJoinModal from '@/components/bolsa/BolsaJoinModal';
import UnbrandedFicha from '@/pages/UnbrandedFicha';
import UnifiedPublishModal from '@/components/publish/UnifiedPublishModal';
import { ScrollReveal } from '@/components/ScrollReveal';
import { useAuth } from '@/_core/hooks/useAuth';
import { toast } from 'sonner';
import { buildCategorySpecs, safeEncodeURIComponent } from '../../../shared/propertyFichaTemplates';
import {
  filterPublicSafePropertyImages,
  stripExternalBrokerContactsFromText,
} from '../../../shared/antiBypassSanitizer';

export default function PropertyDetail() {
  const [match, params] = useRoute('/property/:id');
  const [, navigate] = useLocation();
  const trpcContext = trpc.useUtils();
  const { user } = useAuth();
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [shareModalConfig, setShareModalConfig] = useState({ text: "", url: "", modalTitle: "" });
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isBolsaJoinOpen, setIsBolsaJoinOpen] = useState(false);

  const propertyId = params?.id ? parseInt(params.id) : null;
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const modeParam = (searchParams.get('mode') || '').toLowerCase();
  const isStealth = modeParam === 'stealth' || modeParam === 'neutral' || modeParam === 'unbranded';
  const refToken = searchParams.get('ref') || '';
  const isBolsaPromoRef = refToken.toUpperCase().startsWith('VP-');
  const agentIdParam = searchParams.get('agentId') ? Number(searchParams.get('agentId')) : undefined;

  const { data: property, isLoading, error } = trpc.properties.getById.useQuery(
    { id: propertyId || 0, refCode: refToken || undefined },
    { enabled: !!propertyId }
  );

  const { data: resolvedRef } = trpc.affiliates.resolveToken.useQuery(
    { token: refToken },
    { enabled: !!refToken }
  );

  const effectiveAgentId = agentIdParam || resolvedRef?.agent?.id || user?.id;
  const { data: brandingAgent } = trpc.agent.getProfile.useQuery(
    { id: effectiveAgentId },
    { enabled: !!effectiveAgentId && !isStealth }
  );

  const telemetryMutation = trpc.affiliates.trackTelemetryEvent.useMutation();
  const bolsaScoringMutation = trpc.bolsaPilot.trackBolsaScoringEvent.useMutation();

  useEffect(() => {
    if (!propertyId || isStealth) return;
    const ref = (document.referrer || '').toLowerCase();
    const utm = (searchParams.get('utm_source') || '').toLowerCase();
    const platform = utm || (ref.includes('whatsapp') ? 'whatsapp' : ref.includes('facebook') ? 'facebook' : ref.includes('instagram') ? 'instagram' : ref.includes('google') ? 'google_seo' : 'direct');
    const brandMode = effectiveAgentId ? 'branded' : 'vecy';

    if (isBolsaPromoRef) {
      let visitorSessionId = 'anon';
      try {
        const key = 'vecy_bolsa_visitor_sid';
        const existing = sessionStorage.getItem(key);
        if (existing) {
          visitorSessionId = existing;
        } else {
          visitorSessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          sessionStorage.setItem(key, visitorSessionId);
        }
      } catch (_) {}

      bolsaScoringMutation.mutate({
        refCode: refToken,
        eventType: 'valid_click',
        visitorSessionId,
      });

      const deepTimer = setTimeout(() => {
        bolsaScoringMutation.mutate({
          refCode: refToken,
          eventType: 'deep_interaction',
          visitorSessionId,
        });
      }, 15000);

      return () => clearTimeout(deepTimer);
    }

    telemetryMutation.mutate({
      token: refToken || undefined,
      agentId: effectiveAgentId,
      propertyId,
      eventType: 'view',
      platform,
      brandMode,
    });

    const timer = setTimeout(() => {
      telemetryMutation.mutate({
        token: refToken || undefined,
        agentId: effectiveAgentId,
        propertyId,
        eventType: 'engaged_read',
        platform,
        brandMode,
      });
    }, 15000);

    return () => clearTimeout(timer);
  }, [propertyId, refToken, isBolsaPromoRef, effectiveAgentId, isStealth]);

  // Cero rastro: enlaces legados ?mode=stealth|neutral|unbranded delegan a la ficha marca blanca pura sin Navbar ni Footer
  if (isStealth && propertyId) {
    return <UnbrandedFicha overridePropertyId={propertyId} overrideMode="neutral" />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <Loader2 className="animate-spin w-10 h-10 text-primary" />
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">Cargando ficha oficial del inmueble...</p>
      </div>
    );
  }

  if (error || !property) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center">
        <Search className="w-16 h-16 text-muted-foreground mb-6 opacity-20" />
        <h2 className="text-2xl font-bold text-white mb-4">Inmueble No Encontrado</h2>
        <p className="text-zinc-400 mb-8 max-w-sm">No pudimos encontrar la propiedad solicitada en la red de Vecy Bienes Raíces.</p>
        <button onClick={() => navigate('/ofertas')} className="btn-gold px-8 py-3 uppercase tracking-widest text-xs font-black">
          VOLVER A TIENDA OFERTAS
        </button>
      </div>
    );
  }

  const generateRefCode = (zone: string, rank: number) => {
    const zoneCode = zone.substring(0, 3).toUpperCase() || 'BOG';
    return `ID-BOG-${zoneCode}${rank.toString().padStart(2, '0')}`;
  };

  // 🛡️ Extracción de características y amenidades estructuradas
  const anyProp: any = property;
  const rawAmenities: any = anyProp.amenities;
  let externalFeaturesList: string[] = [];
  let internalFeaturesList: string[] = [];
  let enrichedAmenities: any = null;

  if (Array.isArray(rawAmenities)) {
    externalFeaturesList = rawAmenities.filter(Boolean);
  } else if (rawAmenities && typeof rawAmenities === 'object') {
    enrichedAmenities = rawAmenities;
    if (Array.isArray(rawAmenities.caracteristicasExternas)) {
      externalFeaturesList = rawAmenities.caracteristicasExternas.filter(Boolean);
    }
    if (Array.isArray(rawAmenities.caracteristicasInternas)) {
      internalFeaturesList = rawAmenities.caracteristicasInternas.filter(Boolean);
    }
  }

  if (Array.isArray(anyProp.internalFeatures) && anyProp.internalFeatures.length > 0) {
    internalFeaturesList = Array.from(new Set([...internalFeaturesList, ...anyProp.internalFeatures.filter(Boolean)]));
  }

  // Helper para tipo de negocio
  const getTransactionInfo = (type?: string | null) => {
    const t = (type || '').toLowerCase();
    if (t.includes('arriendo_con_opcion') || t.includes('opcion_de_compra')) {
      return { label: 'Arriendo con Opción', isPermuta: false, isArriendo: true, className: 'bg-gradient-to-r from-sky-600 to-blue-700 text-white' };
    }
    if (t.includes('arriendo_temporal') || t.includes('temporal')) {
      return { label: 'Arriendo Temporal', isPermuta: false, isArriendo: true, className: 'bg-gradient-to-r from-cyan-600 to-teal-700 text-white' };
    }
    if (t.includes('venta_o_arriendo') || (t.includes('venta') && t.includes('arriendo'))) {
      return { label: 'Venta | Arriendo', isPermuta: !!enrichedAmenities?.permutaDetalle, isArriendo: true, className: 'bg-gradient-to-r from-blue-600 to-indigo-700 text-white' };
    }
    if (t.includes('venta_permuta') || t.includes('permuta')) {
      return { label: 'Venta | Permuta', isPermuta: true, isArriendo: false, className: 'bg-gradient-to-r from-purple-600 to-indigo-700 text-white' };
    }
    if (t.includes('arriendo')) {
      return { label: 'Arriendo', isPermuta: false, isArriendo: true, className: 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white' };
    }
    return { label: 'Venta', isPermuta: !!enrichedAmenities?.permutaDetalle, isArriendo: false, className: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border border-amber-400/40 shadow-lg shadow-orange-950/40 font-black' };
  };

  const transactionInfo = getTransactionInfo(property.transactionType);
  const displayType = enrichedAmenities?.tipoExacto || property.propertyType || 'Inmueble';
  const age = property.yearBuilt ? new Date().getFullYear() - property.yearBuilt : null;
  const refCode = generateRefCode(property.zone || '', (property as any).zoneRank ?? 1);
  const rawPdfUrl = enrichedAmenities?.fichaTecnicaPdfUrl || 
    (anyProp.externalUrl && typeof anyProp.externalUrl === 'string' && anyProp.externalUrl.toLowerCase().includes('.pdf') ? anyProp.externalUrl : null);
  const pdfUrl =
    rawPdfUrl &&
    typeof rawPdfUrl === 'string' &&
    (rawPdfUrl.startsWith('/api/bolsa/ficha/') || rawPdfUrl.startsWith('/uploads/'))
      ? rawPdfUrl
      : null;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-background text-foreground selection:bg-primary/30 relative">
      <Navbar />

      {/* Indicador de Modo White-Label (Solo visible en Stealth) */}
      {isStealth && (
        <div className="fixed top-0 left-0 w-full z-50 bg-emerald-700/90 backdrop-blur-md py-2 px-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 shadow-2xl">
          <div className="flex items-center gap-2 text-white font-bold text-[10px] uppercase tracking-widest">
            <ShieldAlert className="w-4 h-4" />
            Vistazo Protegido — Sin Información de Contacto Vecy
          </div>
          <button 
            onClick={() => window.print()}
            className="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white px-3 py-1 rounded-xl text-[10px] font-bold transition-all uppercase cursor-pointer"
          >
            <Download className="w-3 h-3" /> Imprimir Ficha
          </button>
        </div>
      )}

      {/* Fondo de red interactiva dinámico */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <NetworkBackground />
      </div>

      <main id="main-content" tabIndex={-1} className={`container relative z-10 py-8 ${isStealth ? 'pt-16' : 'pt-28 sm:pt-32'}`}>
        
        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 1. CABECERA DOCTRINAL: TÍTULO, UBICACIÓN & BLOQUE DE PRECIO/NEGOCIO */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <ScrollReveal delay={0.1}>
          <div className="mb-8">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <button 
                onClick={() => navigate('/ofertas')}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-primary text-xs font-black uppercase tracking-widest transition-all cursor-pointer border border-white/10"
                title="Volver a la Tienda de Ofertas"
              >
                <ArrowLeft className="w-4 h-4 text-primary" />
                <span>Tienda Ofertas</span>
              </button>

              <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.2em] text-[#fcf6ba] bg-primary/10 px-3 py-1 rounded-full border border-primary/20">
                Oferta Auditada #{property.id}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 items-start bg-zinc-900/80 p-4 sm:p-8 rounded-2xl sm:rounded-3xl border border-white/10 shadow-2xl backdrop-blur-xl overflow-hidden">
              {/* Izquierda: Título y Ubicación */}
              <div className="min-w-0 lg:col-span-2 space-y-2.5 sm:space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary inline-block" />
                  <span className="text-xs font-black uppercase tracking-widest text-primary">
                    {displayType}
                  </span>
                  {enrichedAmenities?.subtipoComercial && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded bg-primary/20 text-primary uppercase border border-primary/30">
                      Uso Comercial
                    </span>
                  )}
                </div>

                <h1 className="text-lg sm:text-3xl md:text-4xl font-extrabold text-white uppercase tracking-tight font-display leading-snug break-words">
                  {stripExternalBrokerContactsFromText(property.name) || property.name}
                </h1>

                <div className="flex items-start gap-2 text-zinc-300 text-xs sm:text-sm font-semibold">
                  <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">
                    {property.addressNeighborhood ? `${property.addressNeighborhood}, ` : ''}
                    {property.addressLocality ? `${property.addressLocality}, ` : (property.zone ? `${property.zone}, ` : '')}
                    {property.addressCity || property.city || 'Bogotá D.C.'}
                  </span>
                </div>

                <div className="text-zinc-500 text-[11px] font-mono tracking-wider pt-1">
                  Código Oficial: <span className="text-zinc-300 font-bold">{refCode}</span>
                </div>
              </div>

              {/* Derecha: Negocio y Precio */}
              <div className="min-w-0 lg:col-span-1 bg-black/70 p-4 sm:p-5 rounded-2xl border border-white/10 space-y-3 text-left lg:text-right">
                <div className="flex items-center justify-between lg:justify-end gap-3">
                  <span className="text-[11px] font-black uppercase tracking-wider text-zinc-400">Modalidad:</span>
                  <span className={`px-3 py-1 rounded-md text-xs font-black uppercase tracking-wider shadow-lg ${transactionInfo.className}`}>
                    {transactionInfo.label}
                  </span>
                </div>

                <div>
                  <p className="text-2xl sm:text-3xl md:text-4xl font-black text-primary leading-none break-words">
                    ${Number(property.price).toLocaleString('es-CO')}
                  </p>
                  <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mt-1">COP</p>
                </div>

                {property.adminFee && (
                  <p className="text-xs text-zinc-300 font-semibold border-t border-white/10 pt-2">
                    Administración: <span className="text-white font-bold">${Number(property.adminFee).toLocaleString('es-CO')}</span>
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-[10px] font-bold uppercase tracking-wider pt-2 border-t border-white/10">
                  <div className="bg-white/5 p-2 rounded-lg text-center">
                    <span className="text-zinc-400 block text-[8px]">Permuta</span>
                    <span className={transactionInfo.isPermuta ? "text-emerald-400 font-black" : "text-zinc-500"}>
                      {transactionInfo.isPermuta ? "SÍ" : "NO"}
                    </span>
                  </div>
                  <div className="bg-white/5 p-2 rounded-lg text-center">
                    <span className="text-zinc-400 block text-[8px]">Arriendo</span>
                    <span className={transactionInfo.isArriendo ? "text-emerald-400 font-black" : "text-zinc-500"}>
                      {transactionInfo.isArriendo ? "SÍ" : "NO"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {isBolsaPromoRef && (anyProp.bolsaAttribution?.active || resolvedRef?.agent) && (
              <div
                data-testid="bolsa-protected-banner"
                className="mb-4 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-bold">
                  Enlace verificado de Bolsa Colaborativa · Atendido por{' '}
                  <strong className="text-white">
                    {anyProp.bolsaAttribution?.promoterName || resolvedRef?.agent?.name || 'Agente promotor VECY'}
                  </strong>{' '}
                  · Supervisado por VECY
                </span>
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                  Contacto del captador protegido
                </span>
              </div>
            )}

            {/* Botonera de Acción Rápida */}
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5 sm:gap-3 mt-5 sm:mt-6">
              <button
                onClick={() => {
                  navigate(`/agenda/${property.id}?nombre=${safeEncodeURIComponent(stripExternalBrokerContactsFromText(property.name) || property.name)}&codigo=${safeEncodeURIComponent(refCode)}${refToken ? `&ref=${safeEncodeURIComponent(refToken)}` : ''}`);
                }}
                className="btn-gold w-full sm:w-auto justify-center px-8 py-3.5 shadow-[0_0_25px_rgba(191,149,63,0.4)] hover:scale-105 transition-all font-black tracking-widest text-xs uppercase text-black inline-flex items-center gap-2 cursor-pointer"
                title="Agendar visita oficial con Vecy Agenda"
              >
                <CalendarCheck className="w-4 h-4 text-black animate-pulse" />
                <span>AGENDAR VISITA OFICIAL</span>
              </button>

              {(!isBolsaPromoRef || user?.role === 'admin') && (
                <button
                  onClick={() => setIsEditModalOpen(true)}
                  className="w-full sm:w-auto justify-center py-3.5 px-6 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xl transition-all inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase cursor-pointer"
                  title="Editar datos, fotos o precios del inmueble"
                >
                  <Edit2 className="w-4 h-4 text-primary" />
                  <span>EDITAR INMUEBLE</span>
                </button>
              )}

              {!isBolsaPromoRef && anyProp.bolsaStatus?.bolsaEnabled && !anyProp.bolsaStatus?.isOwner && (
                <button
                  type="button"
                  data-testid="detail-bolsa-join-btn"
                  disabled={anyProp.bolsaStatus.isFull && !anyProp.bolsaStatus.myEnrollment}
                  onClick={() => {
                    if (!user) {
                      toast.info('Inicia sesión o regístrate gratis para unirte a la Bolsa Colaborativa.');
                      navigate(`/login?redirect=/property/${property.id}`);
                      return;
                    }
                    setIsBolsaJoinOpen(true);
                  }}
                  className="w-full sm:w-auto justify-center py-3.5 px-6 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-300 rounded-xl transition-all inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>
                    {anyProp.bolsaStatus.myEnrollment
                      ? `Mi enlace Bolsa (${anyProp.bolsaStatus.myEnrollment.pointsTotal} pts)`
                      : anyProp.bolsaStatus.isFull
                        ? 'Bolsa llena (7/7)'
                        : `Unirme a la bolsa (${anyProp.bolsaStatus.slotsRemaining}/7 cupos)`}
                  </span>
                </button>
              )}

              <button
                onClick={() => setShareSheetOpen(true)}
                className="w-full sm:w-auto justify-center py-3.5 px-6 bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/35 hover:border-[#d4af37]/70 text-white rounded-xl transition-all inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase cursor-pointer"
                title="Compartir ficha Sin Marca o Con Mi Marca"
              >
                <Share2 className="w-4 h-4 text-[#d4af37]" />
                <span>COMPARTIR / FICHAS</span>
              </button>

              {pdfUrl && (
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ficha-pdf w-full sm:w-auto justify-center py-3.5 px-6 rounded-xl inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase"
                  title="Ver o descargar Ficha Técnica Oficial en PDF"
                >
                  <FileDown className="w-4 h-4 animate-pulse" />
                  <span>FICHA TÉCNICA PDF</span>
                </a>
              )}

              {!isStealth && (
                <>
                  <a
                    href={`/ficha/${property.id}?mode=branded${effectiveAgentId ? `&agentId=${effectiveAgentId}` : ''}${refToken ? `&ref=${refToken}` : ''}&studio=1`} 
                    target="_blank" rel="noreferrer"
                    className="w-full sm:w-auto justify-center py-3.5 px-5 bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/40 hover:border-[#d4af37] text-[#fcf6ba] hover:text-white rounded-xl transition-all inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase"
                    title="Abrir Brochure editable con Tu Marca, Logo y Colores"
                  >
                    <Palette className="w-4 h-4 text-[#d4af37]" />
                    <span>FICHA CON MARCA</span>
                  </a>

                  <a
                    href={`/ficha/${property.id}?mode=neutral${refToken ? `&ref=${refToken}` : ''}&studio=1`} 
                    target="_blank" rel="noreferrer"
                    className="w-full sm:w-auto justify-center py-3.5 px-5 bg-black border border-white/15 hover:border-primary/50 text-white rounded-xl transition-all inline-flex items-center gap-2 font-black tracking-widest text-xs uppercase"
                    title="Abrir Brochure Marca Blanca 100% Neutro (Sin contactos ni colores para enviar a terceros)"
                  >
                    <EyeOff className="w-4 h-4 text-zinc-300" />
                    <span>FICHA MARCA BLANCA (TERCEROS)</span>
                  </a>
                </>
              )}
            </div>
          </div>
        </ScrollReveal>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 2. GALERÍA FOTOGRÁFICA & TOUR VIRTUAL                            */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 mb-10 sm:mb-12 animate-fade-in">
          {property.videoUrl && (
            <ScrollReveal direction="left" delay={0.2} className="min-w-0 w-full lg:col-span-1">
              <div className="flex flex-col">
                <h3 className="text-xs font-black text-white mb-4 uppercase tracking-[0.25em] flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> Tour Virtual
                </h3>
                <div className="aspect-[9/16] w-full max-w-[320px] mx-auto rounded-3xl overflow-hidden shadow-2xl border-4 border-zinc-800 relative bg-black">
                  <iframe 
                    className="w-full h-full"
                    src={property.videoUrl} 
                    title="Tour Virtual"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
                    allowFullScreen
                  />
                </div>
              </div>
            </ScrollReveal>
          )}

          <div className={`min-w-0 w-full ${property.videoUrl ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
            <ScrollReveal delay={0.3}>
              <h3 className="text-xs font-black text-white mb-4 uppercase tracking-[0.25em] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-primary" /> Galería Fotográfica del Inmueble
              </h3>
              <PropertyGallery
                images={filterPublicSafePropertyImages(property.images)}
                propertyName={stripExternalBrokerContactsFromText(property.name) || property.name}
                propertyType={displayType}
                zone={property.addressNeighborhood || property.zone || property.city || 'Colombia'}
                price={Number(property.price || 0)}
                refCode={refCode}
                onRequestVisit={() => {
                  navigate(`/agenda/${property.id}?nombre=${safeEncodeURIComponent(stripExternalBrokerContactsFromText(property.name) || property.name)}&codigo=${safeEncodeURIComponent(refCode)}${effectiveAgentId ? `&agentId=${effectiveAgentId}` : ''}${refToken ? `&ref=${safeEncodeURIComponent(refToken)}` : ''}`);
                }}
              />
            </ScrollReveal>
          </div>
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 3. DETALLES DEL INMUEBLE ADAPTADOS A SU CATEGORÍA                 */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <ScrollReveal delay={0.2}>
          <div className="vecy-card-apple p-4 sm:p-8 mb-10 sm:mb-12">
            <h3 className="text-sm sm:text-lg font-black text-white uppercase tracking-wider mb-5 sm:mb-6 flex items-center gap-2 border-b border-white/10 pb-3">
              <span className="text-primary">🔎</span>
              <span className="min-w-0 break-words">Detalles del Inmueble ({displayType})</span>
            </h3>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4 text-xs">
              <div className="min-w-0 p-3 sm:p-3.5 bg-white/[0.02] rounded-xl border border-white/5 space-y-1">
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider block font-bold">Precio</span>
                <span className="font-extrabold text-xs sm:text-sm text-primary block break-words">
                  ${Number(property.price).toLocaleString('es-CO')}
                </span>
              </div>

              {buildCategorySpecs(property).map((spec) => (
                <div key={spec.key} className="min-w-0 p-3 sm:p-3.5 bg-white/[0.02] rounded-xl border border-white/5 space-y-1">
                  <span className="text-[10px] text-zinc-400 uppercase tracking-wider block font-bold">
                    {spec.icon} {spec.label}
                  </span>
                  <span className="text-white font-extrabold text-xs sm:text-sm break-words block" title={spec.value}>
                    {spec.value}
                  </span>
                </div>
              ))}

              <div className="min-w-0 p-3 sm:p-3.5 bg-white/[0.02] rounded-xl border border-white/5 space-y-1">
                <span className="text-[10px] text-zinc-400 uppercase tracking-wider block font-bold">Tipo de Inmueble</span>
                <span className="text-white font-extrabold text-xs sm:text-sm break-words block">
                  {displayType}
                </span>
              </div>
            </div>
          </div>
        </ScrollReveal>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 4. DOS COLUMNAS CLARAS: INTERNAS & EXTERNAS (ESTILO DOCTRINAL)    */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-8 mb-10 sm:mb-12">
          {/* Columna A: Características Internas */}
          <ScrollReveal direction="left" className="min-w-0">
            <div className="vecy-card-apple p-4 sm:p-8 h-full">
              <h4 className="text-sm sm:text-base font-black text-white uppercase tracking-wider mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <span className="flex items-center gap-2 min-w-0 break-words">
                  <span>🏠</span> Características Internas
                </span>
                <span className="text-[10px] text-primary font-black px-2 py-0.5 rounded bg-primary/10 shrink-0">
                  {internalFeaturesList.length} Registradas
                </span>
              </h4>

              {internalFeaturesList.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {internalFeaturesList.map((feat, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-zinc-300 text-xs py-1">
                      <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                      <span className="font-medium min-w-0 break-words">{feat}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 italic">No se han registrado características internas adicionales.</p>
              )}
            </div>
          </ScrollReveal>

          {/* Columna B: Características Externas */}
          <ScrollReveal direction="right" className="min-w-0">
            <div className="vecy-card-apple p-4 sm:p-8 h-full">
              <h4 className="text-sm sm:text-base font-black text-white uppercase tracking-wider mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <span className="flex items-center gap-2 min-w-0 break-words">
                  <span>🏢</span> Características Externas
                </span>
                <span className="text-[10px] text-primary font-black px-2 py-0.5 rounded bg-primary/10 shrink-0">
                  {externalFeaturesList.length} Registradas
                </span>
              </h4>

              {externalFeaturesList.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {externalFeaturesList.map((feat, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-zinc-300 text-xs py-1">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="font-medium min-w-0 break-words">{feat}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 italic">No se han registrado características externas adicionales.</p>
              )}
            </div>
          </ScrollReveal>
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 5. DESCRIPCIÓN COMPLETA DEL INMUEBLE                              */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <ScrollReveal delay={0.2}>
          <div className="vecy-card-apple p-4 sm:p-8 mb-10 sm:mb-12">
            <h3 className="text-sm sm:text-lg font-black text-white uppercase tracking-wider mb-4 border-b border-white/10 pb-3 flex items-center gap-2">
              <span className="text-primary">📝</span> Descripción del Inmueble
            </h3>
            <p className="text-zinc-300 leading-relaxed text-sm whitespace-pre-wrap break-words font-sans">
              {stripExternalBrokerContactsFromText(property.description) ||
                'Inmueble verificado en la red de Vecy Bienes Raíces. Solicita la ficha completa y agenda tu visita oficial con nuestro equipo.'}
            </p>
          </div>
        </ScrollReveal>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 5.5 HERRAMIENTAS PRO DEL SUSCRIPTOR (SIMULADOR ROI + AGENTE IA)   */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {!isStealth && brandingAgent && (
          <AgentProToolsWidget
            agent={brandingAgent as any}
            propertyContext={`${stripExternalBrokerContactsFromText(property.name) || property.name} en ${property.addressNeighborhood || property.zone} — Precio: $${Number(property.price).toLocaleString('es-CO')} COP, Área: ${property.areaTotal} m²`}
            propertyPrice={Number(property.price) || 450000000}
            propertyId={property.id}
            showRoiCalculatorInline={true}
            hideFloatingAiWidget={true}
          />
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 6. UBICACIÓN ESTRATÉGICA & VECY AGENDA FORM PROMINENTE            */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 mb-14 sm:mb-16">
          {/* Mapa */}
          <div className="min-w-0 lg:col-span-2">
            <ScrollReveal direction="left">
              <div className="vecy-card-apple p-4 sm:p-8 h-full">
                <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider mb-4 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-primary shrink-0" /> Ubicación del Inmueble
                </h3>
                <p className="text-xs text-zinc-400 mb-4">
                  Zona geográfica verificada por el captador oficial de Vecy Bienes Raíces.
                </p>
                <div className="h-64 sm:h-80 rounded-2xl overflow-hidden border border-white/10">
                  <NeighborhoodMap 
                    lat={Number(property.latitude) || 4.6980} 
                    lng={Number(property.longitude) || -74.0540} 
                    neighborhood={property.addressNeighborhood || property.zone || undefined}
                    locality={property.addressLocality || undefined}
                    city={property.addressCity || property.city || 'Bogotá D.C.'}
                    radius={500}
                    className="h-64 sm:h-80 w-full"
                  />
                </div>
              </div>
            </ScrollReveal>
          </div>

          {/* Tarjeta de Agendamiento Directo */}
          <div className="min-w-0 lg:col-span-1">
            <ScrollReveal direction="right">
              <div className="vecy-card-apple p-5 sm:p-8 bg-gradient-to-b from-primary/10 via-zinc-900 to-black border-primary/30 flex flex-col justify-between h-full space-y-6">
                <div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/20 text-primary text-[10px] font-black uppercase tracking-widest mb-3">
                    <CalendarCheck className="w-3.5 h-3.5 animate-pulse" /> Visita Oficial
                  </div>
                  <h3 className="text-xl font-black text-white uppercase tracking-tight font-display mb-2">
                    ¿Deseas conocer este inmueble?
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Agenda una visita guiada con nuestro sistema antifraude de verificación de identidad. Sin filas ni intermediarios no autorizados.
                  </p>
                </div>

                <div className="space-y-3 pt-4 border-t border-white/10">
                  <button
                    type="button"
                    data-testid="ficha-agendar-visita"
                    onClick={() => {
                      navigate(`/agenda/${property.id}?nombre=${safeEncodeURIComponent(stripExternalBrokerContactsFromText(property.name) || property.name)}&codigo=${safeEncodeURIComponent(refCode)}${effectiveAgentId ? `&agentId=${effectiveAgentId}` : ''}${refToken ? `&ref=${safeEncodeURIComponent(refToken)}` : ''}`);
                    }}
                    className="w-full btn-gold py-4 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-[0_0_25px_rgba(191,149,63,0.4)] cursor-pointer"
                  >
                    <CalendarCheck className="w-4 h-4 text-black" aria-hidden="true" />
                    <span>Agendar visita</span>
                  </button>

                  {pdfUrl && (
                    <a
                      href={pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-ficha-pdf w-full py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <FileDown className="w-4 h-4" />
                      <span>DESCARGAR FICHA PDF</span>
                    </a>
                  )}

                  <p className="text-[9px] text-zinc-500 text-center uppercase tracking-wider font-semibold">
                    Respaldo legal & peritaje inmobiliario certificado
                  </p>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </div>

      </main>

      <ShareModal 
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        text={shareModalConfig.text}
        url={shareModalConfig.url}
        modalTitle={shareModalConfig.modalTitle}
      />

      <PropertyShareSheetModal
        isOpen={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        property={property}
        agentId={effectiveAgentId}
        agencyName={(brandingAgent?.themeConfig as any)?.agencyName || brandingAgent?.name || undefined}
        contactPhone={(brandingAgent?.themeConfig as any)?.contactPhone || (brandingAgent as any)?.phone || undefined}
        refToken={refToken || undefined}
        initialMode="neutral"
      />

      {property && (
        <UnifiedPublishModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          defaultTab="oferta"
          editProperty={property}
          onSuccess={() => {
            trpcContext.properties.getById.invalidate({ id: propertyId || 0 });
            trpcContext.properties.list.invalidate();
          }}
        />
      )}

      {property && isBolsaJoinOpen && (
        <BolsaJoinModal
          isOpen={isBolsaJoinOpen}
          onClose={() => setIsBolsaJoinOpen(false)}
          propertyId={property.id}
          propertyTitle={stripExternalBrokerContactsFromText(property.name) || property.name}
          initialStatus={anyProp.bolsaStatus || null}
        />
      )}

      <Footer />
    </div>
  );
}
