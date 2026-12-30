import React, { useState, useMemo, useEffect } from 'react';
import { useRoute, useLocation, Link } from 'wouter';
import { trpc } from '@/lib/trpc';
import AgentProToolsWidget from '@/components/AgentProToolsWidget';
import AgentProptechSuite from '@/components/AgentProptechSuite';
import { isAdminUser } from '../../../shared/authRouting';
import { JANIA_AVATAR_URL } from '@/const';
import { VECY_CONTACT_EMAIL } from '../../../shared/const';
import {
  Building2, MapPin, Bed, Bath, Car, Ruler, Phone, Mail, MessageCircle,
  CalendarCheck, Download, EyeOff, Palette, Search, Sparkles,
  ShieldCheck, ExternalLink, Loader2, Share2, Globe, Send, CheckCircle2
} from 'lucide-react';
import ShareModal from '@/components/ShareModal';
import PropertyShareSheetModal from '@/components/PropertyShareSheetModal';
import { extractTenantSlugFromHost } from '../../../shared/whitelabel';
import { buildCardSummaryMetrics, normalizeTemplateStyle, safeEncodeURIComponent } from '../../../shared/propertyFichaTemplates';
import { filterPublicSafePropertyImages } from '../../../shared/antiBypassSanitizer';
import { PropertyTypeIcon } from '@/components/PropertyTypeIcon';
import { computeContrastRatio, pickReadableTextColor } from '../../../shared/brandContrast';
import { toast } from 'sonner';

interface AgentMicrositeProps {
  hostSlug?: string;
}

export default function AgentMicrosite({ hostSlug }: AgentMicrositeProps = {}) {
  const [, navigate] = useLocation();
  const [, paramsS] = useRoute('/s/:slug');
  const [, paramsAgencia] = useRoute('/agencia/:slug');
  const [, paramsInmo] = useRoute('/inmobiliaria/:slug');
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const detectedHostSlug = extractTenantSlugFromHost(currentHost);
  const slug = hostSlug || paramsInmo?.slug || paramsS?.slug || paramsAgencia?.slug || detectedHostSlug || '';

  const [searchTerm, setSearchTerm] = useState('');
  const [txFilter, setTxFilter] = useState<string>('all');
  const [catalogScope, setCatalogScope] = useState<'all' | 'own' | 'network'>('all');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareConfig, setShareConfig] = useState({ url: '', text: '', title: '' });
  const [shareProperty, setShareProperty] = useState<any>(null);
  const [failedImageIds, setFailedImageIds] = useState<Record<number, boolean>>({});
  const [heroBannerFailed, setHeroBannerFailed] = useState(false);
  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadZone, setLeadZone] = useState('');
  const [leadMsg, setLeadMsg] = useState('');
  const [leadSent, setLeadSent] = useState(false);

  const captureLeadMutation = trpc.agent.captureMicrositeLead.useMutation({
    onSuccess: () => {
      setLeadSent(true);
      setLeadName('');
      setLeadEmail('');
      setLeadPhone('');
      setLeadZone('');
      setLeadMsg('');
      toast.success('¡Solicitud enviada!', {
        description: 'Tu asesor te responderá muy pronto al correo o WhatsApp.',
      });
    },
    onError: (err) => toast.error('No se pudo enviar tu solicitud', { description: err.message }),
  });

  const { data, isLoading, error } = trpc.agent.getStoreBySubdomain.useQuery(
    { slug: slug || undefined, host: currentHost || undefined },
    { enabled: Boolean(slug || currentHost) }
  );

  const agent = data?.agent;
  const properties = data?.properties || [];
  const showNetworkCatalog = data?.showNetworkCatalog ?? true;
  const ownCount = data?.ownCount ?? 0;
  const isFreeStandardSite = Boolean((data as any)?.isFreeStandardSite);

  const theme = (agent?.themeConfig as any) || {};
  const tools = (agent?.activeTools as any) || {};
  const templateStyle = normalizeTemplateStyle(theme.templateStyle);
  const primaryColor = theme.primaryColor || '#d4af37';
  const secondaryColor = theme.secondaryColor || '#0b0b0e';
  const accentColor = theme.accentColor || primaryColor;
  const agencyName = theme.agencyName || agent?.name || 'Inmobiliaria Asociada';
  const slogan = theme.slogan || 'Portafolio Inmobiliario Profesional • Asesoría Personalizada';
  const contactPhone = theme.contactPhone || agent?.phone || '';
  const rawContactEmail = theme.contactEmail || agent?.email || '';
  const contactEmail =
    isAdminUser(agent as any) &&
    (!theme.contactEmail || rawContactEmail.toLowerCase() === 'vecybienesraices@gmail.com')
      ? VECY_CONTACT_EMAIL
      : rawContactEmail;
  const isMinimalLight = templateStyle === 'vecy-minimal';
  const isEditorial = templateStyle === 'vecy-editorial';
  const isCrystal = templateStyle === 'vecy-crystal';
  const heroTitle = !isFreeStandardSite && typeof theme.heroTitle === 'string' ? theme.heroTitle.trim() : '';
  const heroBannerUrl = !isFreeStandardSite && typeof theme.heroBannerUrl === 'string' ? theme.heroBannerUrl.trim() : '';
  const trustHighlights: string[] = !isFreeStandardSite && Array.isArray(theme.trustHighlights)
    ? theme.trustHighlights.filter((item: any) => typeof item === 'string' && item.trim()).slice(0, 3)
    : [];
  const hasHeroBanner = Boolean(heroBannerUrl) && !heroBannerFailed;
  const heroUseDarkText = isMinimalLight && !hasHeroBanner;
  const textOnPrimary = pickReadableTextColor(primaryColor);
  const heroAccentColor =
    computeContrastRatio(primaryColor, heroUseDarkText ? '#fafafa' : '#09090b') >= 4.5
      ? primaryColor
      : (heroUseDarkText ? '#92400e' : '#f5d061');
  const aiWidgetEnabled = tools?.aiAgentWidget?.enabled !== false;
  const normalizedWhatsappDigits = (() => {
    const d = String(contactPhone || '').replace(/\D/g, '');
    if (!d) return '';
    return d.length === 10 && d.startsWith('3') ? `57${d}` : d;
  })();
  const whatsappFloatHref = normalizedWhatsappDigits
    ? `https://wa.me/${normalizedWhatsappDigits}?text=${encodeURIComponent(`Hola ${agencyName}, vi tu portafolio inmobiliario y quiero más información.`)}`
    : '';
  const resolvedMicrositeLogo = agent?.customLogoUrl || (isAdminUser(agent as any) ? '/logo-vecy.png' : '');

  useEffect(() => {
    setHeroBannerFailed(false);
  }, [heroBannerUrl]);

  useEffect(() => {
    if (agent && agencyName) {
      document.title = `${agencyName} | Portafolio Inmobiliario`;
    }
  }, [agent, agencyName]);

  const filteredProperties = useMemo(() => {
    return (properties || []).filter((p: any) => {
      if (catalogScope === 'own' && !p.isOwnProperty) return false;
      if (catalogScope === 'network' && p.isOwnProperty) return false;
      const matchesTx = txFilter === 'all' || (p.transactionType || '').toLowerCase().includes(txFilter);
      const q = searchTerm.toLowerCase().trim();
      const matchesQuery =
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.zone || '').toLowerCase().includes(q) ||
        (p.addressNeighborhood || '').toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q);
      return matchesTx && matchesQuery;
    });
  }, [properties, txFilter, searchTerm, catalogScope]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white gap-3">
        <Loader2 className="w-10 h-10 animate-spin text-amber-400" />
        <p className="text-xs uppercase tracking-widest text-zinc-400 font-bold">Cargando Portal Inmobiliario...</p>
      </div>
    );
  }

  if (error || !agent) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white p-6 text-center">
        <Building2 className="w-16 h-16 text-zinc-700 mb-4" />
        <h1 className="text-2xl font-black mb-2">Sitio Web de Agente No Encontrado</h1>
        <p className="text-zinc-400 text-sm mb-6 max-w-md">
          El subdominio o enlace solicitado aún no ha sido activado. Puedes crear tu propio sitio gratis desde tu Dashboard en Vecy Bienes Raíces.
        </p>
        <Link href="/agent-dashboard">
          <a className="btn-gold text-xs">
            Crear Mi Sitio en Vecy
          </a>
        </Link>
      </div>
    );
  }

  const customDomain = (data as any)?.agency?.customDomain;
  const canonicalSiteUrl = customDomain
    ? `https://${customDomain}/`
    : agent.subdomain
      ? `https://vecygroup.com/@${agent.subdomain}`
      : (typeof window !== 'undefined' ? window.location.href : 'https://vecygroup.com/');

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-hidden ${isMinimalLight ? 'bg-zinc-50 text-zinc-900' : 'bg-zinc-950 text-white'} ${isEditorial ? "font-['Plus_Jakarta_Sans',serif]" : "font-['Outfit',sans-serif]"}`}
      style={{
        ['--brand-primary' as any]: primaryColor,
        ['--brand-secondary' as any]: secondaryColor,
        ['--brand-accent' as any]: accentColor,
      }}
    >
      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CABECERA PERSONALIZADA DEL SUSCRIPTOR                              */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-xl ${isMinimalLight ? 'border-zinc-200/90' : 'border-white/10'}`}
        style={{ backgroundColor: isMinimalLight ? '#fffffff2' : `${secondaryColor}f2` }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-h-16 sm:h-20 py-2 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            {resolvedMicrositeLogo ? (
              <img
                src={resolvedMicrositeLogo}
                alt={agencyName}
                className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 object-contain rounded-xl"
              />
            ) : (
              <div
                className="w-9 h-9 sm:w-11 sm:h-11 shrink-0 rounded-xl flex items-center justify-center font-black text-sm sm:text-lg shadow-lg"
                style={{ backgroundColor: primaryColor, color: textOnPrimary }}
              >
                {agencyName.substring(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className={`text-sm sm:text-xl font-black tracking-tight leading-none truncate ${isMinimalLight ? 'text-zinc-900' : 'text-white'}`}>
                {agencyName}
              </h1>
              <p className={`text-[11px] mt-1 hidden sm:block truncate ${isMinimalLight ? 'text-zinc-600' : 'text-zinc-300'}`}>{slogan}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShareConfig({
                  title: `Compartir Portal de ${agencyName}`,
                  url: canonicalSiteUrl,
                  text: `Explora nuestro portafolio inmobiliario en ${agencyName}`,
                });
                setShareOpen(true);
              }}
              className={`px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-bold text-[11px] sm:text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer ${isMinimalLight ? 'bg-zinc-900/5 hover:bg-zinc-900/10 text-zinc-900' : 'bg-white/10 hover:bg-white/20 text-white'}`}
              title="Compartir enlace marca blanca"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Compartir</span>
            </button>

            <a
              href={`/agenda?agentId=${agent.id}`}
              className="px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-black text-[11px] sm:text-xs uppercase tracking-wider shadow-lg flex items-center gap-1.5 sm:gap-2 transition-transform hover:scale-105"
              style={{ backgroundColor: primaryColor, color: textOnPrimary }}
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Agenda Pro</span>
            </a>

            {normalizedWhatsappDigits && (
              <a
                href={`https://wa.me/${normalizedWhatsappDigits}`}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-[11px] sm:text-xs uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5" />
                <span className="hidden md:inline">WhatsApp Directo</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* HERO BANNER CON COLORES DE LA MARCA DEL SUSCRIPTOR                 */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section
        className={`py-12 sm:py-16 px-4 border-b relative overflow-hidden ${isMinimalLight ? 'border-zinc-200' : 'border-white/10'}`}
        style={{
          background: isMinimalLight
            ? `radial-gradient(circle at top right, ${primaryColor}22 0%, #fafafa 60%, #f4f4f5 100%)`
            : isCrystal
              ? `radial-gradient(circle at top left, ${primaryColor}35 0%, ${secondaryColor} 55%, #09090b 100%)`
              : `radial-gradient(circle at top right, ${primaryColor}33 0%, ${secondaryColor} 70%, #09090b 100%)`,
        }}
      >
        {hasHeroBanner && (
          <>
            <img
              src={heroBannerUrl}
              alt={`Portada de ${agencyName}`}
              fetchPriority="high"
              decoding="async"
              onError={() => setHeroBannerFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background: `linear-gradient(180deg, rgba(9,9,11,0.58) 0%, rgba(9,9,11,0.72) 65%, ${secondaryColor}eb 100%)`,
              }}
            />
          </>
        )}
        <div className="relative z-10 max-w-7xl mx-auto text-center space-y-5">
          <div className={`inline-flex items-center gap-2 px-3.5 py-1 rounded-full border text-xs font-bold ${heroUseDarkText ? 'bg-white border-zinc-200 text-zinc-800 shadow-sm' : 'bg-black/45 backdrop-blur-sm border-white/20 text-white'}`}>
            <ShieldCheck className="w-4 h-4" style={{ color: heroAccentColor }} />
            <span>Portafolio Inmobiliario Verificado</span>
          </div>

          <h2 className={`text-2xl sm:text-5xl font-black tracking-tight max-w-3xl mx-auto leading-tight break-words [text-wrap:balance] ${heroUseDarkText ? 'text-zinc-900' : 'text-white'}`}>
            {heroTitle ? (
              heroTitle
            ) : (
              <>
                Encuentra tu próximo inmueble con <span style={{ color: heroAccentColor }}>{agencyName}</span>
              </>
            )}
          </h2>
          <p className={`text-sm sm:text-base max-w-2xl mx-auto ${heroUseDarkText ? 'text-zinc-600' : 'text-zinc-200'}`}>
            {theme.biography || "Descarga fichas técnicas personalizadas, simula tu financiación y agenda visitas con validación de seguridad en línea."}
          </p>

          {trustHighlights.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              {trustHighlights.map((item, idx) => (
                <span
                  key={`${idx}-${item}`}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold ${
                    heroUseDarkText
                      ? 'bg-white/90 border-zinc-200 text-zinc-800 shadow-sm'
                      : 'bg-black/45 backdrop-blur-sm border-white/20 text-zinc-100'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: heroAccentColor }} />
                  <span>{item}</span>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <a href={`/agenda?agentId=${agent.id}&servicio=${safeEncodeURIComponent('Visitar inmueble')}`} className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider shadow" style={{ backgroundColor: primaryColor, color: textOnPrimary }}>
              Agendar visita
            </a>
            <a href={`/agenda?agentId=${agent.id}&servicio=${safeEncodeURIComponent('Solicitar información')}`} className={`px-4 py-2 rounded-xl text-xs font-bold border ${heroUseDarkText ? 'border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900' : 'border-white/25 bg-black/35 backdrop-blur-sm hover:bg-white/15 text-white'}`}>
              Solicitar información
            </a>
            <a href={`/agenda?agentId=${agent.id}&servicio=${safeEncodeURIComponent('Consultar servicios')}`} className={`px-4 py-2 rounded-xl text-xs font-bold border ${heroUseDarkText ? 'border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900' : 'border-white/25 bg-black/35 backdrop-blur-sm hover:bg-white/15 text-white'}`}>
              Consultar servicios
            </a>
            <a href="#contacto-agencia" className={`px-4 py-2 rounded-xl text-xs font-bold border ${heroUseDarkText ? 'border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-900' : 'border-white/25 bg-black/35 backdrop-blur-sm hover:bg-white/15 text-white'}`}>
              Contacto
            </a>
          </div>

          {/* Buscador y Filtros */}
          <div className="max-w-3xl mx-auto pt-4 flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 ${heroUseDarkText ? 'text-zinc-500' : 'text-zinc-300'}`} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por barrio, zona o tipo de inmueble..."
                className={`w-full pl-11 pr-4 py-3.5 rounded-2xl border text-sm outline-none ${heroUseDarkText ? 'bg-white border-zinc-300 text-zinc-900 placeholder-zinc-500 focus:border-zinc-500 shadow-sm' : 'bg-black/65 backdrop-blur-sm border-white/20 text-white placeholder-zinc-300 focus:border-white/45'}`}
              />
            </div>
            <select
              value={txFilter}
              onChange={(e) => setTxFilter(e.target.value)}
              className={`px-4 py-3.5 rounded-2xl border text-sm font-semibold outline-none ${heroUseDarkText ? 'bg-white border-zinc-300 text-zinc-900 focus:border-zinc-500 shadow-sm' : 'bg-black/65 backdrop-blur-sm border-white/20 text-white'}`}
            >
              <option value="all">Todos los Negocios</option>
              <option value="venta">En Venta</option>
              <option value="arriendo">En Arriendo</option>
              <option value="permuta">Permuta</option>
            </select>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CATÁLOGO DE INMUEBLES CON DESCARGA DE FICHAS CON MARCA Y NEUTRAS   */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12">
        {/* Suite Proptech IA VECY (Buscador Inteligente JanIA, Avalúos ACM, Estudio Visual y Contratos Ley 527) */}
        <AgentProptechSuite
          agentUserId={agent.id}
          agencyName={agencyName}
          customLogoUrl={agent.customLogoUrl}
          primaryColor={primaryColor}
          secondaryColor={secondaryColor}
          contactPhone={contactPhone}
          activeTools={tools}
        />

        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h3 className="text-xl font-black uppercase tracking-wider">
              Catálogo Disponible ({filteredProperties.length})
            </h3>
            <p className={`text-xs ${isMinimalLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
              Cada ficha cuenta con descarga en PDF con marca de {agencyName} o en Marca Blanca Neutra para aliados.
            </p>
          </div>

          {showNetworkCatalog && (
            <div className={`flex flex-wrap sm:inline-flex w-full sm:w-auto max-w-full p-1 rounded-xl border gap-1 ${isMinimalLight ? 'bg-zinc-200/80 border-zinc-300' : 'bg-zinc-900 border-white/10'}`}>
              {[
                { id: 'all', label: `Todo (${(properties || []).length})` },
                { id: 'own', label: `Portafolio Propio (${ownCount})` },
                { id: 'network', label: 'Red Colaborativa' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCatalogScope(tab.id as any)}
                  className={`flex-1 sm:flex-none text-center px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${catalogScope === tab.id
                    ? 'shadow'
                    : isMinimalLight
                      ? 'text-zinc-700 hover:text-zinc-950'
                      : 'text-zinc-400 hover:text-white'
                    }`}
                  style={catalogScope === tab.id ? { backgroundColor: primaryColor, color: textOnPrimary } : undefined}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredProperties.length === 0 ? (
          <div className={`text-center py-16 rounded-3xl border ${isMinimalLight ? 'bg-white border-zinc-200' : 'bg-zinc-900/50 border-white/10'}`}>
            <p className={isMinimalLight ? 'text-zinc-600 text-sm' : 'text-zinc-400 text-sm'}>
              No se encontraron inmuebles con ese filtro.
            </p>
          </div>
        ) : (
          <div className={`grid gap-7 ${isEditorial ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'}`}>
            {filteredProperties.map((prop: any) => {
              const safeImages = filterPublicSafePropertyImages(
                Array.isArray(prop.images) ? prop.images : [],
              ).filter(
                (u) =>
                  Boolean(u) &&
                  !u.includes('photo-1486406146926-c627a92ad1ab') &&
                  !u.includes('photo-1600596542815-ffad4c1539a9'),
              );
              const hasRealPhoto = safeImages.length > 0 && !failedImageIds[prop.id];
              const txLow = String(prop.transactionType || 'venta').toLowerCase();
              const salePriceNum = Number(prop.price || 0);
              const rentPriceNum = Number(prop.rentPrice || 0);
              const isRentOnly = txLow.includes('arriendo') && !txLow.includes('venta');
              const displayPriceLabel = isRentOnly
                ? rentPriceNum > 0
                  ? `$${rentPriceNum.toLocaleString('es-CO')} / mes`
                  : salePriceNum > 0
                    ? `$${salePriceNum.toLocaleString('es-CO')} / mes`
                    : 'Consultar canon'
                : salePriceNum > 0
                  ? `$${salePriceNum.toLocaleString('es-CO')} COP`
                  : rentPriceNum > 0
                    ? `$${rentPriceNum.toLocaleString('es-CO')} / mes`
                    : 'Consultar precio';
              const brandedFichaUrl = `/ficha/${prop.id}?mode=branded&agentId=${agent.id}`;
              const neutralFichaUrl = `/ficha/${prop.id}?mode=neutral`;
              const detailUrl = `/ficha/${prop.id}?mode=branded&agentId=${agent.id}`;
              const agendaUrl = `/agenda/${prop.id}?agentId=${agent.id}&nombre=${safeEncodeURIComponent(prop.name)}`;
              const kpiMetrics = buildCardSummaryMetrics(prop);

              return (
                <div
                  key={prop.id}
                  className={`rounded-3xl overflow-hidden border transition-all flex flex-col justify-between shadow-xl group ${isMinimalLight
                    ? 'bg-white border-zinc-200 hover:border-zinc-400 text-zinc-900'
                    : isCrystal
                      ? 'bg-white/[0.06] backdrop-blur-xl border-white/20 hover:border-white/40 text-white shadow-[0_8px_32px_rgba(0,0,0,0.45)]'
                      : isEditorial
                        ? 'bg-[#0d0d10] border-amber-500/20 hover:border-amber-400/50 text-white'
                        : 'bg-zinc-900/90 border-white/10 hover:border-white/25 text-white'
                    }`}
                >
                  <div>
                    <div className={`relative overflow-hidden ${isEditorial ? 'h-72' : 'h-56'}`}>
                      {hasRealPhoto ? (
                        <img
                          src={safeImages[0]}
                          alt={prop.name}
                          loading="lazy"
                          onError={() => setFailedImageIds((prev) => ({ ...prev, [prop.id]: true }))}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      ) : (
                        <div
                          className={`w-full h-full flex flex-col items-center justify-center text-center gap-2.5 px-6 border-b ${
                            isMinimalLight
                              ? 'bg-zinc-100 border-zinc-200 text-zinc-700'
                              : 'bg-[#0a0a0e]/85 border-white/10 text-zinc-300'
                          }`}
                        >
                          <div
                            className={`w-16 h-16 rounded-2xl flex items-center justify-center border ${
                              isMinimalLight
                                ? 'bg-white border-zinc-300 text-zinc-800 shadow-sm'
                                : 'bg-white/[0.04] border-[#d4af37]/40 text-[#f5d77f]'
                            }`}
                          >
                            <PropertyTypeIcon propertyType={prop.propertyType} title={prop.name} className="w-8 h-8" />
                          </div>
                          <span className={`text-xs font-black uppercase tracking-[0.16em] ${isMinimalLight ? 'text-zinc-800' : 'text-white'}`}>
                            Fotos pendientes
                          </span>
                        </div>
                      )}
                      <div
                        className="absolute top-3 left-3 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-lg"
                        style={{ backgroundColor: primaryColor, color: textOnPrimary }}
                      >
                        {(prop.transactionType || 'venta').replace(/_/g, ' ')}
                      </div>
                      <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider bg-black/75 text-white border border-white/15">
                        {prop.isOwnProperty ? 'Propio' : 'Red Aliada'}
                      </div>
                      <div className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/85 backdrop-blur-md text-white font-black text-sm sm:text-base max-w-[calc(100%-1.5rem)] truncate border border-white/15">
                        {displayPriceLabel}
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-3">
                      <div className={`flex items-center gap-1.5 text-xs font-semibold min-w-0 ${isMinimalLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
                        <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: heroAccentColor }} />
                        <span className="truncate">{prop.addressNeighborhood || prop.zone}, {prop.city || 'Bogotá'}</span>
                      </div>

                      <h4 className={`text-base font-extrabold line-clamp-2 leading-snug ${isMinimalLight ? 'text-zinc-900' : 'text-white'}`}>
                        {prop.name}
                      </h4>

                      <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-center text-xs ${isMinimalLight ? 'border-zinc-200' : 'border-white/10'}`}>
                        {kpiMetrics.map((metric, idx) => (
                          <div key={idx} className="min-w-0">
                            <span className={`text-[10px] block truncate ${isMinimalLight ? 'text-zinc-500' : 'text-zinc-400'}`}>{metric.label}</span>
                            <strong className={`block truncate ${isMinimalLight ? 'text-zinc-900' : 'text-white'}`}>{metric.value}</strong>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Botonera Dual de Ficha Con Marca / Marca Blanca Neutra / Agenda Pro */}
                  <div className="p-4 sm:p-5 pt-0 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={brandedFichaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="py-2 px-2 sm:px-3 text-center rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow"
                        style={{ backgroundColor: primaryColor, color: textOnPrimary }}
                        title="Abrir Ficha con Marca y Colores de esta Agencia"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>Ficha Con Marca</span>
                      </a>

                      <a
                        href={neutralFichaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`py-2 px-2 sm:px-3 text-center rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border ${isMinimalLight ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900 border-zinc-300' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-white/10'}`}
                        title="Abrir Ficha 100% Neutra Sin Contactos ni Colores para Terceros"
                      >
                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                        <span>Ficha Sin Marca</span>
                      </a>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      <a
                        href={detailUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`py-2 px-1.5 sm:px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 border ${isMinimalLight ? 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900 border-zinc-300' : 'bg-white/5 hover:bg-white/10 text-white border-white/10'}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Detalles</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => setShareProperty(prop)}
                        className={`py-2 px-1.5 sm:px-2 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 border cursor-pointer ${isMinimalLight ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300' : 'bg-white/5 hover:bg-white/10 text-amber-300 border-white/10'}`}
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Compartir</span>
                      </button>

                      <a
                        href={agendaUrl}
                        className={`py-2 px-1.5 sm:px-2 rounded-xl text-[10px] font-black uppercase tracking-wider border flex items-center justify-center gap-1 ${isMinimalLight ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-400/70' : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/30'}`}
                      >
                        <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>Agendar</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Formulario directo de captura al CRM del Agente */}
        <section
          id="contacto-agencia"
          className={`scroll-mt-24 rounded-3xl border p-6 sm:p-8 shadow-xl ${isMinimalLight
            ? 'bg-white border-zinc-200 text-zinc-900'
            : 'bg-zinc-900/85 border-white/15 text-white'
            }`}
        >
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="text-center space-y-1.5">
              <h3 className="text-xl sm:text-2xl font-black">
                ¿Buscas un inmueble específico o asesoría personalizada?
              </h3>
              <p className={`text-xs sm:text-sm ${isMinimalLight ? 'text-zinc-600' : 'text-zinc-400'}`}>
                Déjanos tus datos y {agencyName} te contactará por correo o WhatsApp con opciones seleccionadas.
              </p>
            </div>

            {leadSent ? (
              <div className="p-6 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                <p className="text-sm font-bold">¡Recibimos tu solicitud con éxito!</p>
                <p className="text-xs opacity-80">
                  Nuestro equipo ya registró tu requerimiento y te enviará información pronto.
                </p>
                <button
                  type="button"
                  onClick={() => setLeadSent(false)}
                  className="text-xs underline font-bold cursor-pointer"
                >
                  Enviar otra consulta
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  captureLeadMutation.mutate({
                    agentUserId: agent.id,
                    slug: slug || undefined,
                    name: leadName.trim(),
                    email: leadEmail.trim(),
                    phone: leadPhone.trim() || undefined,
                    preferredZone: leadZone.trim() || undefined,
                    message: leadMsg.trim() || undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <input
                  type="text"
                  required
                  minLength={2}
                  placeholder="Tu nombre completo *"
                  value={leadName}
                  onChange={(e) => setLeadName(e.target.value)}
                  className={`px-4 py-3 rounded-xl border text-xs outline-none ${isMinimalLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-black/60 border-white/15 text-white'
                    }`}
                />
                <input
                  type="email"
                  required
                  placeholder="Tu correo electrónico *"
                  value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  className={`px-4 py-3 rounded-xl border text-xs outline-none ${isMinimalLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-black/60 border-white/15 text-white'
                    }`}
                />
                <input
                  type="tel"
                  placeholder="Tu WhatsApp / celular"
                  value={leadPhone}
                  onChange={(e) => setLeadPhone(e.target.value)}
                  className={`px-4 py-3 rounded-xl border text-xs outline-none ${isMinimalLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-black/60 border-white/15 text-white'
                    }`}
                />
                <input
                  type="text"
                  placeholder="Zona o barrio de interés"
                  value={leadZone}
                  onChange={(e) => setLeadZone(e.target.value)}
                  className={`px-4 py-3 rounded-xl border text-xs outline-none ${isMinimalLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-black/60 border-white/15 text-white'
                    }`}
                />
                <textarea
                  rows={2}
                  placeholder="Cuéntanos qué inmueble buscas o en qué propiedad estás interesado..."
                  value={leadMsg}
                  onChange={(e) => setLeadMsg(e.target.value)}
                  className={`sm:col-span-2 px-4 py-3 rounded-xl border text-xs outline-none resize-none ${isMinimalLight
                    ? 'bg-zinc-50 border-zinc-300 text-zinc-900'
                    : 'bg-black/60 border-white/15 text-white'
                    }`}
                />
                <div className="sm:col-span-2 flex justify-center pt-1">
                  <button
                    type="submit"
                    disabled={captureLeadMutation.isPending}
                    className="px-6 py-3 rounded-xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center gap-2 cursor-pointer"
                    style={{ backgroundColor: primaryColor, color: textOnPrimary }}
                  >
                    {captureLeadMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    Solicitar Asesoría
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </main>

      {/* Footer del Micro-Sitio del Suscriptor */}
      <footer className="border-t border-white/10 py-10 px-4 text-center text-xs text-zinc-300" style={{ backgroundColor: secondaryColor }}>
        <div className="max-w-5xl mx-auto space-y-2">
          <p className="font-black text-white text-sm uppercase tracking-wider">{agencyName}</p>
          <p className="flex flex-wrap items-center justify-center gap-4">
            {contactPhone && <span>WhatsApp: {contactPhone}</span>}
            {contactEmail && <span>Correo: {contactEmail}</span>}
            {theme.nit && <span>NIT: {theme.nit}</span>}
            {theme.address && <span>{theme.address}</span>}
          </p>
          {(theme.websiteUrl || theme.instagramUrl || theme.facebookUrl || theme.linkedinUrl || theme.tiktokUrl) && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {theme.websiteUrl && (
                <a href={theme.websiteUrl} target="_blank" rel="noreferrer" className="underline hover:text-white inline-flex items-center gap-1">
                  <Globe className="w-3 h-3" /> Web Oficial
                </a>
              )}
              {theme.instagramUrl && (
                <a href={theme.instagramUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">Instagram</a>
              )}
              {theme.facebookUrl && (
                <a href={theme.facebookUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">Facebook</a>
              )}
              {theme.linkedinUrl && (
                <a href={theme.linkedinUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">LinkedIn</a>
              )}
              {theme.tiktokUrl && (
                <a href={theme.tiktokUrl} target="_blank" rel="noreferrer" className="underline hover:text-white">TikTok</a>
              )}
            </div>
          )}
          <p className="text-[11px] text-zinc-400 pt-2">
            Portal Inmobiliario Certificado • <strong>{agencyName}</strong>
          </p>
        </div>
      </footer>

      {/* Widget Flotante del Agente IA:
          - Administradores/Dueños VECY: siempre JanIA oficial
          - Agentes/Inmobiliarias suscriptores: su Agente IA personalizado (reemplaza a JanIA) */}
      {isAdminUser(agent as any) ? (
        <button
          type="button"
          onClick={() => navigate('/jania')}
          className="fixed bottom-6 right-6 md:bottom-8 md:right-8 w-14 h-14 sm:w-16 sm:h-16 rounded-full p-1 flex items-center justify-center z-40 glow-gold overflow-hidden shadow-2xl bg-gradient-to-b from-[#1c1c22] via-[#0a0a0f] to-black border-2 border-[#d4af37] group cursor-pointer hover:scale-105 transition-transform print:hidden"
          title="Abrir JanIA Console"
          aria-label="Abrir JanIA Console"
        >
          <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-black/40">
            <img
              src={JANIA_AVATAR_URL}
              alt="JanIA"
              className="w-full h-full object-cover object-center scale-95 group-hover:scale-105 transition-transform duration-300"
            />
          </div>
        </button>
      ) : aiWidgetEnabled ? (
        <AgentProToolsWidget
          agent={agent as any}
          propertyContext={`Sitio web oficial de ${agencyName} con ${filteredProperties.length} inmuebles activos.`}
        />
      ) : !isFreeStandardSite && whatsappFloatHref ? (
        <a
          href={whatsappFloatHref}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="microsite-whatsapp-float"
          aria-label={`Escribir por WhatsApp a ${agencyName}`}
          title={`Escribir por WhatsApp a ${agencyName}`}
          className="fixed bottom-6 right-6 md:bottom-8 md:right-8 z-40 print:hidden inline-flex items-center gap-2 rounded-full bg-[#25D366] hover:bg-[#1fb858] text-white font-black text-xs uppercase tracking-wider px-4 py-3.5 shadow-[0_8px_28px_rgba(37,211,102,0.45)] border border-white/25 transition-transform hover:scale-105"
        >
          <MessageCircle className="w-5 h-5 fill-white/15 shrink-0" />
          <span className="hidden sm:inline">WhatsApp</span>
        </a>
      ) : null}

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        modalTitle={shareConfig.title}
        url={shareConfig.url}
        text={shareConfig.text}
      />

      {shareProperty && (
        <PropertyShareSheetModal
          isOpen={Boolean(shareProperty)}
          onClose={() => setShareProperty(null)}
          property={shareProperty}
          agentId={agent.id}
          agencyName={agencyName}
          contactPhone={contactPhone || undefined}
          initialMode="neutral"
        />
      )}
    </div>
  );
}

