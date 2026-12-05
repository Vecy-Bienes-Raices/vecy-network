import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useRoute } from 'wouter';
import { trpc } from '@/lib/trpc';
import { propertiesDatabase } from '@/lib/properties';
import NeighborhoodMap from '@/components/NeighborhoodMap';
import PropertyShareSheetModal from '@/components/PropertyShareSheetModal';
import PropertyBrochurePdf from '@/components/PropertyBrochurePdf';
import AgentProToolsWidget from '@/components/AgentProToolsWidget';
import { isAdminUser } from '../../../shared/authRouting';
import { VECY_CONTACT_EMAIL } from '../../../shared/const';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  FileText,
  Palette,
  Sparkles,
  Share2,
  Phone,
  Mail,
  Loader2,
  CheckCircle2,
  X,
  Copy,
  CheckCheck,
  MapPin,
  CalendarCheck,
  Printer,
  QrCode,
  Globe,
  Upload,
} from 'lucide-react';
import { FaWhatsapp, FaFacebook, FaLinkedin } from 'react-icons/fa';
import { FaXTwitter } from 'react-icons/fa6';
import {
  buildCardSummaryMetrics,
  buildCategorySpecs,
  buildFichaShareMessage,
  buildPropertyRefCode,
  buildPropertyShareUrl,
  formatTransactionLabel,
  getFichaCategoryConfig,
  resolveFichaCategory,
  safeEncodeURIComponent,
  sanitizeTextForWhiteLabel,
  type FichaBrandMode,
  type FichaTemplateStyle,
} from '../../../shared/propertyFichaTemplates';
import {
  filterPublicSafePropertyImages,
  stripExternalBrokerContactsFromText,
} from '../../../shared/antiBypassSanitizer';

interface UnbrandedFichaProps {
  overridePropertyId?: number;
  overrideMode?: FichaBrandMode;
}

function detectTrafficPlatform(): string {
  const params = new URLSearchParams(window.location.search);
  const utm = (params.get('utm_source') || params.get('source') || '').toLowerCase();
  if (utm) return utm;
  const ref = (document.referrer || '').toLowerCase();
  if (ref.includes('whatsapp') || ref.includes('wa.me')) return 'whatsapp';
  if (ref.includes('facebook') || ref.includes('fb.')) return 'facebook';
  if (ref.includes('instagram')) return 'instagram';
  if (ref.includes('tiktok')) return 'tiktok';
  if (ref.includes('linkedin')) return 'linkedin';
  if (ref.includes('google') || ref.includes('bing')) return 'google_seo';
  return 'direct';
}

function getVisitorFingerprint(): string {
  try {
    let fp = localStorage.getItem('vcy_visitor_fp');
    if (!fp) {
      fp = `fp_${Math.random().toString(36).substring(2, 11)}_${Date.now().toString(36)}`;
      localStorage.setItem('vcy_visitor_fp', fp);
    }
    return fp;
  } catch {
    return 'anon_browser';
  }
}

function normalizeMediaUrl(u: string | null | undefined): string {
  if (!u || typeof u !== 'string') return '';
  const trimmed = u.trim();
  if (!trimmed) return '';
  if (trimmed.includes('/uploads/')) {
    return trimmed.substring(trimmed.indexOf('/uploads/'));
  }
  return trimmed;
}

function resolveTemplateStyle(raw: string | null | undefined): FichaTemplateStyle {
  if (raw === 'wasi-classic') return 'wasi-classic';
  if (raw === 'luxury-editorial' || raw === 'netlify-glass') return 'netlify-glass';
  if (raw === 'modern-minimal') return 'modern-minimal';
  return 'dark-luxury';
}

function getBrandInitials(label: string): string {
  const words = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'IN';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

function useNativeDialogDismiss(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  isOpen: boolean,
  onClose: () => void,
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [dialogRef, isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (isOpen) onClose();
    };
    dialog.addEventListener('close', handleClose);

    let cleanupOutside: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dialog.close();
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (cleanupOutside) cleanupOutside();
    };
  }, [dialogRef, isOpen, onClose]);
}

export default function UnbrandedFicha({
  overridePropertyId,
  overrideMode,
}: UnbrandedFichaProps = {}) {
  const [, navigate] = useLocation();
  const [, paramsFicha] = useRoute('/ficha/:id');
  const rawPropertyId = overridePropertyId ? String(overridePropertyId) : paramsFicha?.id || '';
  const numericPropertyId = !isNaN(Number(rawPropertyId)) ? Number(rawPropertyId) : 0;

  const searchParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const initialModeParam = (searchParams.get('mode') || searchParams.get('brand') || '').toLowerCase();
  const refToken = searchParams.get('ref') || '';
  const rawAgentParam = searchParams.get('agentId') || searchParams.get('agent');
  const agentIdParam = rawAgentParam && !isNaN(Number(rawAgentParam)) ? Number(rawAgentParam) : undefined;
  const isStudioMode = searchParams.get('studio') === '1' || searchParams.get('edit') === '1';

  const [brandMode, setBrandMode] = useState<FichaBrandMode>(() => {
    if (overrideMode) return overrideMode;
    if (initialModeParam === 'neutral' || initialModeParam === 'stealth' || initialModeParam === 'unbranded') return 'neutral';
    if (initialModeParam === 'vecy') return 'vecy';
    if (initialModeParam === 'branded' || initialModeParam === 'agent' || agentIdParam) return 'branded';
    return 'neutral';
  });

  const [templateStyle, setTemplateStyle] = useState<FichaTemplateStyle>(() => {
    const tpl = searchParams.get('tpl');
    if (tpl) return resolveTemplateStyle(tpl);
    return 'dark-luxury';
  });
  const [customPrimaryColor, setCustomPrimaryColor] = useState<string>('#d4af37');
  const [customSecondaryColor, setCustomSecondaryColor] = useState<string>('#0a0a0a');
  const [customAgencyName, setCustomAgencyName] = useState<string>('');
  const [customPhone, setCustomPhone] = useState<string>('');
  const [customEmail, setCustomEmail] = useState<string>('');
  const [customWebsite, setCustomWebsite] = useState<string>('');
  const [customLogo, setCustomLogo] = useState<string>('');
  const [uploadingLogo, setUploadingLogo] = useState<boolean>(false);
  const [showCustomizer, setShowCustomizer] = useState<boolean>(false);
  const [includeQrInPdf, setIncludeQrInPdf] = useState<boolean>(brandMode !== 'neutral');
  const [viewMode, setViewMode] = useState<'web' | 'brochure'>(() =>
    searchParams.get('view') === 'brochure' ? 'brochure' : 'web',
  );
  const [studioShareOpen, setStudioShareOpen] = useState<boolean>(false);
  const [visitorShareOpen, setVisitorShareOpen] = useState<boolean>(false);
  const [copiedCleanLink, setCopiedCleanLink] = useState<boolean>(false);
  const [copiedShareText, setCopiedShareText] = useState<boolean>(false);
  const [currentSlide, setCurrentSlide] = useState<number>(0);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);

  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);
  const lightboxDialogRef = useRef<HTMLDialogElement | null>(null);
  const visitorShareDialogRef = useRef<HTMLDialogElement | null>(null);
  const lightboxTitleId = useId();
  const visitorShareTitleId = useId();

  useNativeDialogDismiss(lightboxDialogRef, lightboxOpen, () => setLightboxOpen(false));
  useNativeDialogDismiss(visitorShareDialogRef, visitorShareOpen, () => setVisitorShareOpen(false));

  // 1. Consulta en tiempo real a PostgreSQL
  const { data: dbProperty, isLoading: loadingProp } = trpc.properties.getById.useQuery(
    { id: numericPropertyId },
    { enabled: numericPropertyId > 0 },
  );

  // 2. Resolver token de referido si viene ?ref=... (solo para telemetría / branded)
  const { data: resolvedRef } = trpc.affiliates.resolveToken.useQuery(
    { token: refToken },
    { enabled: !!refToken },
  );

  // 3. Resolver perfil del agente si viene ?agentId=... o modo branded
  const effectiveAgentId =
    brandMode === 'neutral' ? undefined : agentIdParam || resolvedRef?.agent?.id;
  const { data: publicAgentProfile } = trpc.agent.getProfile.useQuery(
    { id: effectiveAgentId },
    { enabled: !!effectiveAgentId && brandMode === 'branded' },
  );

  // 4. Si el usuario está en Studio y logueado, cargar su marca como fallback
  const { data: myBrandProfile } = trpc.agent.getMyBrandConfig.useQuery(undefined, {
    enabled: isStudioMode || brandMode === 'branded',
    retry: false,
  });

  const activeAgent = brandMode === 'branded' ? (publicAgentProfile || resolvedRef?.agent || myBrandProfile) : null;

  useEffect(() => {
    if (activeAgent && brandMode === 'branded') {
      const theme = (activeAgent.themeConfig as Record<string, any>) || {};
      if (theme.primaryColor) setCustomPrimaryColor(theme.primaryColor);
      if (theme.secondaryColor) setCustomSecondaryColor(theme.secondaryColor);
      if (!searchParams.get('tpl') && theme.templateStyle) {
        setTemplateStyle(resolveTemplateStyle(theme.templateStyle));
      }
      setCustomAgencyName(theme.agencyName || activeAgent.name || 'Portafolio Inmobiliario');
      setCustomPhone(theme.contactPhone || (activeAgent as any).phone || '');
      const rawAgentEmail = theme.contactEmail || (activeAgent as any).email || '';
      const resolvedEmail =
        isAdminUser(activeAgent as any) &&
        (!theme.contactEmail || rawAgentEmail.toLowerCase() === 'vecybienesraices@gmail.com')
          ? VECY_CONTACT_EMAIL
          : rawAgentEmail;
      setCustomEmail(resolvedEmail);
      setCustomWebsite(theme.websiteUrl || '');
      if (activeAgent.customLogoUrl) setCustomLogo(normalizeMediaUrl(activeAgent.customLogoUrl));
    }
  }, [activeAgent, brandMode, searchParams]);

  useEffect(() => {
    setIncludeQrInPdf(brandMode !== 'neutral');
  }, [brandMode]);

  const property: any = useMemo(() => {
    if (dbProperty) {
      const rawAm: any = dbProperty.amenities;
      let extList: string[] = [];
      let intList: string[] = [];
      if (Array.isArray(rawAm)) {
        extList = rawAm.filter(Boolean);
      } else if (rawAm && typeof rawAm === 'object') {
        if (Array.isArray(rawAm.caracteristicasExternas)) extList = rawAm.caracteristicasExternas.filter(Boolean);
        if (Array.isArray(rawAm.caracteristicasInternas)) intList = rawAm.caracteristicasInternas.filter(Boolean);
      }
      const rawImgs = filterPublicSafePropertyImages(dbProperty.images);
      const cleanImgs = rawImgs.map(normalizeMediaUrl).filter(Boolean);
      const safeName = stripExternalBrokerContactsFromText(dbProperty.name) || dbProperty.name;
      const safeDesc = stripExternalBrokerContactsFromText(dbProperty.description);
      return {
        ...dbProperty,
        id: String(dbProperty.id),
        numericId: dbProperty.id,
        name: safeName,
        propertyType: (rawAm && rawAm.tipoExacto) || dbProperty.propertyType || 'Inmueble',
        rawPropertyType: dbProperty.propertyType,
        tipoExacto: rawAm && rawAm.tipoExacto ? rawAm.tipoExacto : null,
        transactionType: dbProperty.transactionType || 'venta',
        price: Number(dbProperty.price || 0),
        rentPrice: dbProperty.rentPrice ? Number(dbProperty.rentPrice) : null,
        area: Number(dbProperty.areaTotal || dbProperty.areaPrivate || 0),
        areaTotal: dbProperty.areaTotal,
        areaPrivate: dbProperty.areaPrivate,
        bedrooms: dbProperty.bedrooms,
        bathrooms: dbProperty.bathrooms,
        garages: dbProperty.garages,
        stratum: dbProperty.stratum,
        yearBuilt: dbProperty.yearBuilt,
        adminFee: dbProperty.adminFee ? Number(dbProperty.adminFee) : null,
        city: dbProperty.addressCity || dbProperty.city || 'Bogotá, D.C.',
        zone: dbProperty.addressNeighborhood || dbProperty.zone || 'Sector Exclusivo',
        locality: dbProperty.addressLocality || '',
        latitude: dbProperty.latitude,
        longitude: dbProperty.longitude,
        videoUrl: dbProperty.videoUrl || null,
        description:
          safeDesc ||
          'Inmueble seleccionado con excelentes especificaciones técnicas y ubicación estratégica.',
        images:
          cleanImgs.length > 0
            ? cleanImgs
            : ['https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80'],
        amenities: rawAm,
        externalFeatures: extList,
        internalFeatures: intList,
      };
    }

    const staticProp = rawPropertyId ? propertiesDatabase[rawPropertyId] : null;
    if (!staticProp) return null;
    return {
      ...staticProp,
      numericId: Number(rawPropertyId) || 0,
      city: 'Bogotá, D.C.',
      zone: staticProp.location,
      externalFeatures: Array.isArray(staticProp.amenities) ? staticProp.amenities : [],
      internalFeatures: Array.isArray(staticProp.internalFeatures) ? staticProp.internalFeatures : [],
    };
  }, [dbProperty, rawPropertyId]);

  const telemetryMutation = trpc.affiliates.trackTelemetryEvent.useMutation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (!property?.numericId) return;
    const platform = detectTrafficPlatform();
    const fp = getVisitorFingerprint();
    const telemetryAgentId = agentIdParam || resolvedRef?.agent?.id;

    telemetryMutation.mutate({
      token: refToken || undefined,
      agentId: telemetryAgentId,
      propertyId: property.numericId,
      eventType: searchParams.get('utm_source') === 'pdf_qr' ? 'qr_scan' : 'view',
      platform,
      brandMode,
      visitorFingerprint: fp,
    });

    const dwellTimer = setTimeout(() => {
      telemetryMutation.mutate({
        token: refToken || undefined,
        agentId: telemetryAgentId,
        propertyId: property.numericId,
        eventType: 'engaged_read',
        platform,
        brandMode,
        visitorFingerprint: fp,
      });
    }, 15000);

    return () => clearTimeout(dwellTimer);
  }, [property?.numericId, refToken, agentIdParam, resolvedRef?.agent?.id, brandMode]);

  const category = useMemo(
    () => resolveFichaCategory(property?.rawPropertyType || property?.propertyType, property?.tipoExacto),
    [property?.rawPropertyType, property?.propertyType, property?.tipoExacto],
  );
  const categoryConfig = useMemo(() => getFichaCategoryConfig(category), [category]);

  const cleanTitle = useMemo(
    () =>
      sanitizeTextForWhiteLabel(property?.name || '', brandMode) ||
      `${property?.propertyType || 'Inmueble'} en ${property?.zone || ''}`,
    [property?.name, property?.propertyType, property?.zone, brandMode],
  );

  const cleanDescription = useMemo(() => {
    const cleaned = sanitizeTextForWhiteLabel(property?.description || '', brandMode);
    return cleaned || 'Inmueble con excelente distribución, iluminación natural y ubicación estratégica.';
  }, [property?.description, brandMode]);

  useEffect(() => {
    if (!property) return;
    if (brandMode === 'neutral') {
      document.title = `${cleanTitle} | Ficha Técnica`;
    } else if (brandMode === 'branded' && customAgencyName) {
      document.title = `${cleanTitle} | ${customAgencyName}`;
    } else {
      document.title = `${cleanTitle} | Vecy Bienes Raíces`;
    }
  }, [property, brandMode, cleanTitle, customAgencyName]);

  useEffect(() => {
    if (!lightboxOpen || !property?.images?.length) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        setCurrentSlide((prev) => (prev === 0 ? property.images.length - 1 : prev - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentSlide((prev) => (prev === property.images.length - 1 ? 0 : prev + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, property?.images?.length]);

  const isDarkSkin = templateStyle === 'dark-luxury' || templateStyle === 'netlify-glass';

  const palette = useMemo(() => {
    if (brandMode === 'neutral') {
      if (isDarkSkin) {
        return {
          primary: '#d4af37',
          secondary: '#0a0a0a',
          pageBg:
            templateStyle === 'netlify-glass'
              ? 'radial-gradient(ellipse at top, #1a1408 0%, #050505 65%, #000000 100%)'
              : 'linear-gradient(180deg, #050505 0%, #000000 100%)',
          cardClass: 'bg-[#0a0a0a]/95 border border-[#bf953f]/25 text-white shadow-2xl',
          subCardClass: 'bg-white/[0.03] border border-white/10 text-white',
          mutedText: 'text-zinc-400',
          bodyText: 'text-zinc-300',
          headerBrand: '',
        };
      }
      return {
        primary: '#0f766e',
        secondary: '#18181b',
        pageBg: 'linear-gradient(180deg, #f4f4f5 0%, #e4e4e7 100%)',
        cardClass: 'bg-white border border-zinc-200 text-zinc-900 shadow-lg',
        subCardClass: 'bg-zinc-50 border border-zinc-200 text-zinc-900',
        mutedText: 'text-zinc-500',
        bodyText: 'text-zinc-700',
        headerBrand: '',
      };
    }

    if (brandMode === 'branded') {
      const pColor = customPrimaryColor || '#d4af37';
      const sColor = customSecondaryColor || '#0a0a0a';
      if (isDarkSkin) {
        return {
          primary: pColor,
          secondary: sColor,
          pageBg: `radial-gradient(ellipse at top, ${pColor}1f 0%, ${sColor} 65%, #000000 100%)`,
          cardClass: 'bg-[#0a0a0a]/95 border border-[#bf953f]/25 text-white shadow-2xl',
          subCardClass: 'bg-white/[0.03] border border-white/10 text-white',
          mutedText: 'text-zinc-400',
          bodyText: 'text-zinc-300',
          headerBrand: customAgencyName || 'Portafolio Inmobiliario',
        };
      }
      return {
        primary: pColor,
        secondary: sColor,
        pageBg: `linear-gradient(180deg, ${sColor} 0%, #050505 100%)`,
        cardClass: 'bg-white border border-zinc-200 text-zinc-900 shadow-lg',
        subCardClass: 'bg-zinc-50 border border-zinc-200 text-zinc-900',
        mutedText: 'text-zinc-500',
        bodyText: 'text-zinc-700',
        headerBrand: customAgencyName || 'Portafolio Inmobiliario',
      };
    }

    return {
      primary: '#d4af37',
      secondary: '#0a0a0a',
      pageBg: 'radial-gradient(ellipse at top, #1a1408 0%, #050505 65%, #000000 100%)',
      cardClass: 'bg-[#0a0a0a]/95 border border-[#bf953f]/25 text-white shadow-2xl',
      subCardClass: 'bg-white/[0.03] border border-white/10 text-white',
      mutedText: 'text-zinc-400',
      bodyText: 'text-zinc-300',
      headerBrand: 'VECY BIENES RAÍCES',
    };
  }, [brandMode, templateStyle, isDarkSkin, customPrimaryColor, customSecondaryColor, customAgencyName]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vecygroup.com';
  const cleanTrackedUrl = useMemo(() => {
    if (!property) return origin;
    return buildPropertyShareUrl({
      origin,
      propertyId: property.numericId || property.id,
      mode: brandMode,
      agentId: brandMode === 'branded' ? (effectiveAgentId || myBrandProfile?.id) : undefined,
      refToken: refToken || undefined,
      templateStyle: brandMode === 'branded' ? templateStyle : undefined,
      studio: false,
    });
  }, [origin, property, brandMode, effectiveAgentId, myBrandProfile?.id, refToken, templateStyle]);

  const qrDestinationUrl = useMemo(() => {
    const u = new URL(cleanTrackedUrl);
    u.searchParams.set('utm_source', 'pdf_qr');
    return u.toString();
  }, [cleanTrackedUrl]);

  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&margin=4&data=${safeEncodeURIComponent(qrDestinationUrl)}`;

  const shareMessage = useMemo(() => {
    if (!property) return '';
    return buildFichaShareMessage({
      property,
      mode: brandMode,
      url: cleanTrackedUrl,
      agencyName: brandMode === 'branded' ? palette.headerBrand : undefined,
      contactPhone: brandMode === 'branded' ? customPhone : undefined,
    });
  }, [property, brandMode, cleanTrackedUrl, palette.headerBrand, customPhone]);

  if (loadingProp) {
    return (
      <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center text-white gap-3">
        <Loader2 className="w-10 h-10 animate-spin text-[#d4af37]" />
        <p className="text-xs uppercase tracking-widest text-zinc-400 font-bold">
          Cargando ficha técnica...
        </p>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-white p-6">
        <div className="text-center max-w-md space-y-4">
          <h1 className="text-2xl font-bold">Esta ficha técnica no se encuentra disponible</h1>
          <p className="text-zinc-400 text-sm">
            El inmueble solicitado ya no está activo o el enlace fue deshabilitado.
          </p>
          {brandMode !== 'neutral' && (
            <a
              href="/ofertas"
              className="inline-block px-6 py-3 bg-[#d4af37] text-black font-bold rounded-xl text-xs uppercase tracking-wider"
            >
              Ver Catálogo Disponible
            </a>
          )}
        </div>
      </div>
    );
  }

  const specs = buildCategorySpecs(property);
  const summaryMetrics = buildCardSummaryMetrics(property);
  const refCode = buildPropertyRefCode(property);
  const images: string[] = property.images || [];
  const activeImg = images[currentSlide] || images[0];
  const txLabel = formatTransactionLabel(property.transactionType);
  const videoUrlClean = normalizeMediaUrl(property.videoUrl);
  const hasVideo = Boolean(videoUrlClean);
  const isDirectVideoFile = /\.(mp4|webm|ogg)(\?.*)?$/i.test(videoUrlClean);

  const handlePrint = () => {
    if (property?.numericId) {
      telemetryMutation.mutate({
        token: refToken || undefined,
        agentId: agentIdParam || resolvedRef?.agent?.id,
        propertyId: property.numericId,
        eventType: 'pdf_download',
        platform: detectTrafficPlatform(),
        brandMode,
        visitorFingerprint: getVisitorFingerprint(),
      });
    }
    window.print();
  };

  const handleCopyCleanUrl = async () => {
    try {
      await navigator.clipboard.writeText(cleanTrackedUrl);
    } catch {
      const el = document.createElement('textarea');
      el.value = cleanTrackedUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedCleanLink(true);
    setTimeout(() => setCopiedCleanLink(false), 2200);
  };

  const nextSlide = () => setCurrentSlide((prev) => (prev === images.length - 1 ? 0 : prev + 1));
  const prevSlide = () => setCurrentSlide((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  const gallerySwipeHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      touchStartX.current = e.targetTouches[0].clientX;
    },
    onTouchMove: (e: React.TouchEvent) => {
      touchEndX.current = e.targetTouches[0].clientX;
    },
    onTouchEnd: () => {
      if (touchStartX.current === null || touchEndX.current === null) return;
      const diff = touchStartX.current - touchEndX.current;
      if (diff > 40) nextSlide();
      else if (diff < -40) prevSlide();
      touchStartX.current = null;
      touchEndX.current = null;
    },
  };

  const isVecyOwnerOrAdminBrand =
    brandMode === 'vecy' || (brandMode === 'branded' && isAdminUser(activeAgent as any));
  const resolvedBrandLogo =
    brandMode === 'neutral'
      ? ''
      : customLogo || (isVecyOwnerOrAdminBrand ? '/logo-vecy.png' : '');
  const hasBrandedContact = Boolean(
    customPhone ||
      customEmail ||
      customAgencyName ||
      (activeAgent as any)?.phone ||
      (activeAgent as any)?.email,
  );
  const showSubscriberAiWidget =
    brandMode === 'branded' && Boolean(activeAgent) && !isVecyOwnerOrAdminBrand && hasBrandedContact;
  const showOfficialJanIAWidget = isVecyOwnerOrAdminBrand;

  const handleLogoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 8 * 1024 * 1024) {
      return;
    }
    setUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/janIA/upload', { method: 'POST', body: formData });
      if (res.ok) {
        const data = await res.json();
        if (data?.fileUrl) {
          setCustomLogo(normalizeMediaUrl(data.fileUrl));
          setUploadingLogo(false);
          return;
        }
      }
      throw new Error('Upload fallback');
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setCustomLogo(reader.result);
        }
        setUploadingLogo(false);
      };
      reader.onerror = () => setUploadingLogo(false);
      reader.readAsDataURL(file);
    }
  };

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-hidden print:overflow-visible font-['Outfit',sans-serif] antialiased transition-colors duration-300 py-4 sm:py-10 px-2.5 sm:px-6 print:bg-white print:p-0"
      style={{ background: palette.pageBg }}
    >
      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* BARRA STUDIO DEL AGENTE (SOLO VISIBLE CON ?studio=1, OCULTA AL CLIENTE Y EN PDF) */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {isStudioMode && (
        <div className="max-w-6xl mx-auto mb-6 space-y-3 print:hidden">
          <div className="bg-zinc-900/95 backdrop-blur-xl border border-white/15 rounded-2xl p-4 shadow-2xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-black/60 p-1.5 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setBrandMode('branded')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  brandMode === 'branded'
                    ? 'bg-gradient-to-b from-[#f3d27a] via-[#d4af37] to-[#a87c1e] text-[#0a0a0a] shadow-lg'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Mi Marca Propia</span>
              </button>

              <button
                type="button"
                onClick={() => setBrandMode('neutral')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  brandMode === 'neutral'
                    ? 'bg-zinc-100 text-zinc-900 shadow-lg'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>Marca Blanca Neutra (Cero Rastro)</span>
              </button>

              <button
                type="button"
                onClick={() => setBrandMode('vecy')}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer ${
                  brandMode === 'vecy'
                    ? 'bg-amber-500 text-black shadow-lg'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Oficial Vecy</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={templateStyle}
                onChange={(e) => setTemplateStyle(e.target.value as FichaTemplateStyle)}
                className="bg-zinc-800 border border-white/15 rounded-xl px-3 py-2 text-xs font-bold text-white cursor-pointer"
                aria-label="Estilo visual de ficha"
              >
                <option value="dark-luxury">Dark Luxury Gold</option>
                <option value="wasi-classic">Ejecutivo Claro</option>
                <option value="netlify-glass">Editorial Glass</option>
                <option value="modern-minimal">Minimalista Claro</option>
              </select>

              {brandMode === 'branded' && (
                <button
                  type="button"
                  onClick={() => setShowCustomizer((v) => !v)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-[#0a0a0a] hover:bg-[#151515] text-[#d4af37] border border-[#bf953f]/35 rounded-xl font-bold text-xs uppercase cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Editar Marca</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIncludeQrInPdf((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs border cursor-pointer ${
                  includeQrInPdf
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-800 border-white/10 text-zinc-400'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{includeQrInPdf ? 'QR Activo' : 'Sin QR'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyCleanUrl}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs uppercase cursor-pointer"
              >
                {copiedCleanLink ? <CheckCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCleanLink ? '¡Link Limpio Copiado!' : 'Copiar Link Limpio'}</span>
              </button>

              <button
                type="button"
                onClick={() => setStudioShareOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-white border border-white/15 rounded-xl font-bold text-xs uppercase cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Compartir</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black rounded-xl font-black text-xs uppercase cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          {brandMode === 'branded' && showCustomizer && (
            <div className="bg-[#0a0a0a]/95 border border-[#bf953f]/35 rounded-2xl p-5 text-white shadow-2xl grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">Color Primario</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={customPrimaryColor}
                    onChange={(e) => setCustomPrimaryColor(e.target.value)}
                    className="w-9 h-9 rounded bg-transparent border border-white/20 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={customPrimaryColor}
                    onChange={(e) => setCustomPrimaryColor(e.target.value)}
                    className="flex-1 bg-black border border-white/15 rounded-lg px-2.5 py-2 text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">Color Secundario</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={customSecondaryColor}
                    onChange={(e) => setCustomSecondaryColor(e.target.value)}
                    className="w-9 h-9 rounded bg-transparent border border-white/20 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={customSecondaryColor}
                    onChange={(e) => setCustomSecondaryColor(e.target.value)}
                    className="flex-1 bg-black border border-white/15 rounded-lg px-2.5 py-2 text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">Nombre Agencia / Agente</label>
                <input
                  type="text"
                  value={customAgencyName}
                  onChange={(e) => setCustomAgencyName(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-lg px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">WhatsApp / Teléfono</label>
                <input
                  type="text"
                  value={customPhone}
                  onChange={(e) => setCustomPhone(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-lg px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">Correo Comercial</label>
                <input
                  type="email"
                  value={customEmail}
                  onChange={(e) => setCustomEmail(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-lg px-3 py-2 text-white"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-[10px] uppercase font-bold text-zinc-400 block mb-1">
                  Logo de Empresa o Foto del Agente (PNG/JPG/WebP)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {resolvedBrandLogo && (
                    <img
                      src={resolvedBrandLogo}
                      alt={palette.headerBrand || 'Logo'}
                      className="w-9 h-9 rounded-lg object-contain bg-black border border-[#bf953f]/30 p-0.5 shrink-0"
                    />
                  )}
                  <input
                    type="url"
                    value={customLogo}
                    onChange={(e) => setCustomLogo(e.target.value)}
                    placeholder="https://.../logo.png o sube tu imagen"
                    className="flex-1 min-w-[180px] bg-black border border-white/15 rounded-lg px-3 py-2 text-white"
                  />
                  <label className="px-3 py-2 rounded-lg bg-[#d4af37] hover:bg-[#e5c258] text-black font-black uppercase text-[11px] inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>{uploadingLogo ? 'Subiendo...' : 'Subir Logo / Foto'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="sr-only"
                      onChange={handleLogoFileUpload}
                      disabled={uploadingLogo}
                    />
                  </label>
                  {customLogo && (
                    <button
                      type="button"
                      onClick={() => setCustomLogo('')}
                      className="px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 font-bold text-[11px] cursor-pointer"
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* MODO BROCHURE TÉCNICO EJECUTIVO A4 (VISTA PREVIA E IMPRESIÓN PDF) */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      {viewMode === 'brochure' ? (
        <div className="w-full max-w-[210mm] mx-auto space-y-5 print:max-w-none print:space-y-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 print:hidden">
            <button
              type="button"
              onClick={() => {
                setViewMode('web');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/15 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver al Inmueble</span>
            </button>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5">
              <button
                type="button"
                onClick={() => setVisitorShareOpen(true)}
                className="justify-center px-4 py-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/15 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-lg cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-[#d4af37]" />
                <span>Compartir</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="justify-center px-6 py-2.5 rounded-full bg-gradient-to-b from-[#FFD700] via-[#FDB931] to-[#DAA520] text-[#3E2723] text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-lg hover:scale-[1.02] transition-transform cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar en PDF</span>
              </button>
            </div>
          </div>

          <PropertyBrochurePdf
            property={property}
            brandMode={brandMode}
            refCode={refCode}
            cleanTitle={cleanTitle}
            cleanDescription={cleanDescription}
            specs={specs}
            categoryConfig={categoryConfig}
            primaryColor={palette.primary}
            secondaryColor={palette.secondary}
            agencyName={palette.headerBrand}
            customLogo={resolvedBrandLogo || undefined}
            customPhone={customPhone || undefined}
            customEmail={customEmail || undefined}
            customWebsite={customWebsite || undefined}
            includeQr={includeQrInPdf}
            qrImageUrl={qrImageUrl}
          />
        </div>
      ) : (
        <>
          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* LIENZO PRINCIPAL LIMPIO (ESTÉTICA DARK LUXURY GOLD / WASI)        */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          <main id="export-container" className="w-full max-w-6xl min-w-0 mx-auto space-y-4 sm:space-y-6 print:hidden">
        {/* 1. ENCABEZADO DE MARCA (SOLO EN MODO CON MARCA O VECY — NUNCA EN NEUTRAL) */}
        {brandMode !== 'neutral' && (
          <header
            className="rounded-2xl p-4 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-4 shadow-xl border border-white/15"
            style={{ backgroundColor: palette.secondary, color: '#ffffff' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              {resolvedBrandLogo ? (
                <img
                  src={resolvedBrandLogo}
                  alt={palette.headerBrand}
                  className="w-11 h-11 sm:w-12 sm:h-12 object-contain rounded-xl shrink-0"
                />
              ) : (
                <div
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center font-black text-sm sm:text-base tracking-wider uppercase bg-[#0a0a0a] border shrink-0"
                  style={{ borderColor: `${palette.primary}80`, color: palette.primary }}
                  aria-hidden="true"
                >
                  {getBrandInitials(palette.headerBrand)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-black uppercase tracking-wider truncate">{palette.headerBrand}</p>
                <p className="text-[11px] text-zinc-300 truncate">{categoryConfig.label}</p>
              </div>
            </div>

            <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-2 print:hidden">
              {(customPhone || brandMode === 'vecy') && (
                <a
                  href={`https://wa.me/${(brandMode === 'vecy' ? '573166569719' : customPhone).replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="justify-center px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <FaWhatsapp className="w-3.5 h-3.5" />
                  <span>Contactar</span>
                </a>
              )}
              <a
                href={`/agenda/${property.numericId || property.id}${effectiveAgentId ? `?agentId=${effectiveAgentId}` : ''}`}
                className="justify-center px-3.5 py-2 rounded-xl text-black text-xs font-black flex items-center gap-1.5"
                style={{ backgroundColor: palette.primary }}
              >
                <CalendarCheck className="w-3.5 h-3.5" />
                <span>Agendar Visita</span>
              </a>
            </div>
          </header>
        )}

        {/* 2. CABECERA DEL INMUEBLE Y PRECIO (SIN BOTONES DE TIENDA NI CONTACTO EN NEUTRAL) */}
        <section className={`ficha-card rounded-2xl sm:rounded-3xl p-4 sm:p-8 grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 items-center overflow-hidden ${palette.cardClass}`}>
          <div className="min-w-0 lg:col-span-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-sm inline-block"
                style={{ backgroundColor: palette.primary }}
              />
              <span
                className="text-xs font-black uppercase tracking-widest"
                style={{ color: palette.primary }}
              >
                {property.tipoExacto || categoryConfig.badgeText}
              </span>
            </div>

            <h1 className="text-lg sm:text-3xl md:text-4xl font-black uppercase tracking-tight leading-snug break-words">
              {cleanTitle}
            </h1>

            <p className={`flex items-start gap-1.5 text-xs sm:text-sm font-semibold ${palette.bodyText}`}>
              <MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: palette.primary }} />
              <span className="min-w-0 break-words">
                {[property.zone, property.locality, property.city].filter(Boolean).join(', ')}
              </span>
            </p>

            <div className={`text-[11px] font-mono tracking-wider pt-0.5 ${palette.mutedText}`}>
              Código: <span className="font-bold">{refCode}</span>
            </div>
          </div>

          <div className={`min-w-0 lg:col-span-1 rounded-2xl p-4 sm:p-5 space-y-2.5 text-left lg:text-right ${palette.subCardClass}`}>
            <div className="flex items-center justify-between lg:justify-end gap-3">
              <span className={`text-[11px] font-black uppercase tracking-wider ${palette.mutedText}`}>
                Modalidad:
              </span>
              <span className="px-3 py-1 rounded-md text-xs font-black uppercase tracking-wider bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow">
                {txLabel}
              </span>
            </div>

            <div>
              <p className="text-2xl sm:text-3xl md:text-4xl font-black leading-none break-words" style={{ color: palette.primary }}>
                {property.price > 0
                  ? `$${Number(property.price).toLocaleString('es-CO')}`
                  : 'Consultar'}
              </p>
              <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${palette.mutedText}`}>
                COP
              </p>
              {property.rentPrice && (
                <p className="text-xs font-semibold mt-1 text-emerald-400">
                  Canon: ${Number(property.rentPrice).toLocaleString('es-CO')} COP
                </p>
              )}
            </div>

            {categoryConfig.showAdminFee && property.adminFee ? (
              <p className={`text-xs font-semibold border-t pt-2 ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
                Administración: <span className="font-bold">${Number(property.adminFee).toLocaleString('es-CO')}</span>
              </p>
            ) : null}
          </div>
        </section>

        {/* Cinta KPI rápida de categoría */}
        <section className={`ficha-card rounded-2xl p-2.5 sm:p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 overflow-hidden ${palette.cardClass}`}>
          {summaryMetrics.map((m, idx) => (
            <div key={idx} className={`rounded-xl p-2.5 sm:p-3 text-center min-w-0 ${palette.subCardClass}`}>
              <span className={`text-[10px] uppercase font-bold tracking-wider block ${palette.mutedText}`}>
                {m.label}
              </span>
              <strong className="text-xs sm:text-base font-black mt-0.5 block break-words">
                {m.value}
              </strong>
            </div>
          ))}
        </section>

        {/* 3. RECORRIDO VIRTUAL (SI EXISTE) + GALERÍA FOTOGRÁFICA LADO A LADO */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 items-start">
          {hasVideo && (
            <div className="min-w-0 w-full lg:col-span-1 print:hidden">
              <div className={`rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 space-y-3 overflow-hidden ${palette.cardClass}`}>
                <h2 className="text-xs font-black uppercase tracking-[0.2em] flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                  <span>Tour Virtual</span>
                </h2>
                <div className={`${isDirectVideoFile ? 'aspect-[9/16] max-w-[300px]' : 'aspect-video'} w-full mx-auto rounded-2xl overflow-hidden bg-black border border-white/10 shadow-xl`}>
                  {isDirectVideoFile ? (
                    <video
                      src={videoUrlClean}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    >
                      Tu navegador no soporta video HTML5.
                    </video>
                  ) : (
                    <iframe
                      src={videoUrlClean}
                      title="Tour Virtual"
                      className="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          <div className={`min-w-0 w-full ${hasVideo ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
            <div className={`ficha-card rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 space-y-3 min-w-0 w-full overflow-hidden ${palette.cardClass}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-black uppercase tracking-[0.2em] flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: palette.primary }} />
                  <span className="truncate">Galería Fotográfica</span>
                </h2>
                <span className={`text-xs font-mono font-bold shrink-0 print:hidden ${palette.mutedText}`}>
                  {currentSlide + 1} / {images.length}
                </span>
              </div>

              {/* Visor interactivo pantalla */}
              <div
                className="relative w-full aspect-[4/3] sm:aspect-[16/10] rounded-2xl overflow-hidden bg-black/40 select-none touch-pan-y print:hidden"
                {...gallerySwipeHandlers}
              >
                <img
                  src={activeImg}
                  alt={`${cleanTitle} - Vista ${currentSlide + 1}`}
                  fetchPriority="high"
                  onClick={() => setLightboxOpen(true)}
                  className="w-full h-full object-cover cursor-zoom-in"
                />

                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={prevSlide}
                      className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 text-white flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Foto anterior"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={nextSlide}
                      className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/60 hover:bg-black/85 text-white flex items-center justify-center transition-colors cursor-pointer"
                      aria-label="Siguiente foto"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Tira de miniaturas */}
              {images.length > 1 && (
                <div className="w-full max-w-full flex gap-2 overflow-x-auto pb-1.5 snap-x snap-mandatory scrollbar-none print:hidden">
                  {images.map((src, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCurrentSlide(idx)}
                      className={`shrink-0 snap-start w-14 h-14 sm:w-20 sm:h-20 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                        idx === currentSlide ? 'scale-[1.03]' : 'opacity-60 hover:opacity-100 border-transparent'
                      }`}
                      style={idx === currentSlide ? { borderColor: palette.primary } : undefined}
                    >
                      <img
                        src={src}
                        alt={`Miniatura ${idx + 1}`}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {/* Grilla de impresión PDF (2 columnas limpias) */}
              <div className="hidden print:grid print:grid-cols-2 print:gap-3">
                {images.slice(0, 8).map((src, idx) => (
                  <div key={idx} className="rounded-lg overflow-hidden border border-zinc-200 break-inside-avoid">
                    <img src={src} alt={`Vista ${idx + 1}`} className="w-full h-56 object-cover" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. DETALLES TÉCNICOS ADAPTADOS A LA CATEGORÍA */}
        {specs.length > 0 && (
          <section className={`ficha-card rounded-2xl sm:rounded-3xl p-4 sm:p-8 space-y-4 sm:space-y-5 overflow-hidden ${palette.cardClass}`}>
            <h2 className={`text-sm sm:text-lg font-black uppercase tracking-wider border-b pb-3 flex items-center gap-2 ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
              <span>🔎</span>
              <span className="min-w-0 break-words">{categoryConfig.specsTitle}</span>
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5 text-xs">
              {specs.map((spec) => (
                <div
                  key={spec.key}
                  className={`min-w-0 p-3 sm:p-3.5 rounded-xl space-y-1 break-inside-avoid ${palette.subCardClass}`}
                >
                  <span className={`text-[10px] uppercase tracking-wider block font-bold ${palette.mutedText}`}>
                    {spec.icon} {spec.label}
                  </span>
                  <span className="font-extrabold text-xs sm:text-sm block break-words">
                    {spec.value}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 5. CARACTERÍSTICAS INTERNAS Y EXTERNAS */}
        {(property.internalFeatures?.length > 0 || property.externalFeatures?.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {property.internalFeatures?.length > 0 && (
              <section className={`ficha-card min-w-0 rounded-2xl sm:rounded-3xl p-4 sm:p-7 space-y-4 overflow-hidden ${palette.cardClass}`}>
                <h2 className={`text-sm sm:text-base font-black uppercase tracking-wider border-b pb-3 flex items-center justify-between gap-2 ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
                  <span className="min-w-0 break-words">🏠 {categoryConfig.internalTitle}</span>
                  <span
                    className="text-[10px] font-black px-2 py-0.5 rounded shrink-0"
                    style={{ backgroundColor: `${palette.primary}20`, color: palette.primary }}
                  >
                    {property.internalFeatures.length}
                  </span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {property.internalFeatures.map((feat: string, idx: number) => (
                    <div key={idx} className={`flex items-start gap-2 text-xs py-1 ${palette.bodyText}`}>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: palette.primary }} />
                      <span className="min-w-0 break-words">{feat}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {property.externalFeatures?.length > 0 && (
              <section className={`ficha-card min-w-0 rounded-2xl sm:rounded-3xl p-4 sm:p-7 space-y-4 overflow-hidden ${palette.cardClass}`}>
                <h2 className={`text-sm sm:text-base font-black uppercase tracking-wider border-b pb-3 flex items-center justify-between gap-2 ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
                  <span className="min-w-0 break-words">🌟 {categoryConfig.externalTitle}</span>
                  <span
                    className="text-[10px] font-black px-2 py-0.5 rounded shrink-0"
                    style={{ backgroundColor: `${palette.primary}20`, color: palette.primary }}
                  >
                    {property.externalFeatures.length}
                  </span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {property.externalFeatures.map((feat: string, idx: number) => (
                    <div key={idx} className={`flex items-start gap-2 text-xs py-1 ${palette.bodyText}`}>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
                      <span className="min-w-0 break-words">{feat}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* 6. DESCRIPCIÓN EJECUTIVA SANITIZADA */}
        <section className={`ficha-card rounded-2xl sm:rounded-3xl p-4 sm:p-8 space-y-3 break-inside-avoid overflow-hidden ${palette.cardClass}`}>
          <h2 className={`text-sm sm:text-base font-black uppercase tracking-wider border-b pb-3 ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
            📝 {categoryConfig.descriptionTitle}
          </h2>
          <p className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line break-words ${palette.bodyText}`}>
            {cleanDescription}
          </p>
        </section>

        {/* 7. MAPA PERIMETRAL OPENSTREETMAP (SIN API KEY REQUIRED) */}
        <section className={`ficha-card rounded-2xl sm:rounded-3xl p-4 sm:p-7 space-y-3 overflow-hidden print:hidden ${palette.cardClass}`}>
          <h2 className="text-sm sm:text-base font-black uppercase tracking-wider flex items-center gap-2">
            <MapPin className="w-4 h-4 shrink-0" style={{ color: palette.primary }} />
            <span>Ubicación de Referencia</span>
          </h2>
          <NeighborhoodMap
            lat={Number(property.latitude) || 4.698}
            lng={Number(property.longitude) || -74.054}
            neighborhood={property.zone || undefined}
            locality={property.locality || undefined}
            city={property.city || 'Bogotá, D.C.'}
            radius={500}
            className="h-64 sm:h-80 w-full"
            neutralMode={brandMode === 'neutral'}
            darkTheme={isDarkSkin}
          />
        </section>

        {/* 8. ACCIONES DE BROCHURE, COMPARTIR E IMPRIMIR PDF (CERO LOGO / CERO FOOTER VECY) */}
        <section className={`rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-4 overflow-hidden print:hidden ${palette.cardClass}`}>
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center sm:justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setViewMode('brochure');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full sm:w-auto justify-center px-7 py-3.5 rounded-full bg-gradient-to-b from-[#FF8C00] via-[#FF6F00] to-[#E65100] text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-lg hover:scale-[1.02] transition-transform flex items-center gap-2 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>Ver Brochure Técnico Completo</span>
            </button>

            <button
              type="button"
              onClick={() => setVisitorShareOpen(true)}
              className="w-full sm:w-auto justify-center px-7 py-3.5 rounded-full bg-gradient-to-b from-[#FFD700] via-[#FDB931] to-[#DAA520] text-[#3E2723] font-black text-xs sm:text-sm uppercase tracking-wider shadow-lg hover:scale-[1.02] transition-transform flex items-center gap-2 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Compartir Ficha</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="w-full sm:w-auto justify-center px-6 py-3.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 font-black text-xs sm:text-sm uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir / PDF</span>
            </button>
          </div>

          <div className={`flex flex-wrap items-center justify-center gap-2 pt-3 border-t ${isDarkSkin ? 'border-white/10' : 'border-zinc-200'}`}>
            <span className={`text-xs font-bold uppercase tracking-wider mr-1 ${palette.mutedText}`}>
              Compartir rápido:
            </span>
            <a
              href={`https://api.whatsapp.com/send?text=${safeEncodeURIComponent(shareMessage)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-400 border border-emerald-500/30"
              aria-label="Compartir por WhatsApp"
              title="Compartir por WhatsApp"
            >
              <FaWhatsapp className="w-4 h-4" />
            </a>
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${safeEncodeURIComponent(cleanTrackedUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#1877F2]/20 hover:bg-[#1877F2]/35 text-[#4e95f5] border border-[#1877F2]/30"
              aria-label="Compartir en Facebook"
              title="Compartir en Facebook"
            >
              <FaFacebook className="w-4 h-4" />
            </a>
            <a
              href={`https://twitter.com/intent/tweet?url=${safeEncodeURIComponent(cleanTrackedUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 border border-white/15"
              aria-label="Compartir en X"
              title="Compartir en X"
            >
              <FaXTwitter className="w-4 h-4" />
            </a>
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${safeEncodeURIComponent(cleanTrackedUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#0A66C2]/20 hover:bg-[#0A66C2]/35 text-[#499ce8] border border-[#0A66C2]/30"
              aria-label="Compartir en LinkedIn"
              title="Compartir en LinkedIn"
            >
              <FaLinkedin className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={handleCopyCleanUrl}
              className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCleanLink ? <CheckCheck className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCleanLink ? '¡Enlace Copiado!' : 'Copiar Enlace'}</span>
            </button>
          </div>
        </section>

        {/* 9. PIE INFORMATIVO: EN NEUTRAL SOLO TEXTO DISCRETO SIN CONTACTO; EN BRANDED/VECY DATOS DE CONTACTO */}
        {brandMode === 'neutral' ? (
          <p className={`text-center text-xs py-2 ${palette.mutedText}`}>
            ¿Te interesa esta propiedad? Solicita más información directamente con el asesor que te compartió esta ficha.
          </p>
        ) : (
          <footer className={`ficha-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-4 break-inside-avoid ${palette.cardClass}`}>
            <div className="space-y-1.5 text-center sm:text-left">
              {brandMode === 'branded' ? (
                <>
                  <span className="text-[10px] font-black uppercase tracking-widest block" style={{ color: palette.primary }}>
                    Atención Comercial Directa
                  </span>
                  <h3 className="text-base font-black">
                    Agenda tu visita con {palette.headerBrand}
                  </h3>
                  <div className={`flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-1 text-xs font-bold ${palette.bodyText}`}>
                    {customPhone && (
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5" style={{ color: palette.primary }} />
                        {customPhone}
                      </span>
                    )}
                    {customEmail && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5" style={{ color: palette.primary }} />
                        {customEmail}
                      </span>
                    )}
                    {customWebsite && (
                      <span className="inline-flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" style={{ color: palette.primary }} />
                        {customWebsite}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#d4af37] block">
                    VECY BIENES RAÍCES — PORTAFOLIO AUDITADO
                  </span>
                  <h3 className="text-base font-black">
                    Agenda tu visita oficial con respaldo jurídico
                  </h3>
                  <div className={`flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-1 text-xs font-bold ${palette.bodyText}`}>
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#d4af37]" /> +57 316 656 9719
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[#d4af37]" /> {VECY_CONTACT_EMAIL}
                    </span>
                  </div>
                </>
              )}
            </div>

            {includeQrInPdf && (
              <div className="flex flex-col items-center bg-white p-2.5 rounded-xl border border-zinc-200 shrink-0">
                <img src={qrImageUrl} alt="QR Ficha Técnica" className="w-20 h-20 object-contain" />
                <span className="text-[8px] font-mono font-bold text-zinc-600 uppercase tracking-wider mt-1">
                  {refCode}
                </span>
              </div>
            )}
          </footer>
        )}
          </main>

          {/* Brochure A4 oculto en pantalla y activado al pulsar Imprimir / Ctrl+P */}
          <div className="hidden print:block">
            <PropertyBrochurePdf
              property={property}
              brandMode={brandMode}
              refCode={refCode}
              cleanTitle={cleanTitle}
              cleanDescription={cleanDescription}
              specs={specs}
              categoryConfig={categoryConfig}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
              agencyName={palette.headerBrand}
              customLogo={resolvedBrandLogo || undefined}
              customPhone={customPhone || undefined}
              customEmail={customEmail || undefined}
              customWebsite={customWebsite || undefined}
              includeQr={includeQrInPdf}
              qrImageUrl={qrImageUrl}
            />
          </div>
        </>
      )}

      {/* MODAL NATIVO COMPARTIR PROPIEDAD (WHATSAPP, FACEBOOK, X, LINKEDIN, COPIAR TEXTO/ENLACE) */}
      <dialog
        ref={visitorShareDialogRef}
        {...({ closedby: 'any' } as any)}
        aria-labelledby={visitorShareTitleId}
        className="vecy-native-modal m-auto w-[calc(100%-1.5rem)] max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 text-zinc-900 shadow-2xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 id={visitorShareTitleId} className="text-base font-black text-zinc-900">
              Compartir Propiedad
            </h2>
            <button
              type="button"
              onClick={() => visitorShareDialogRef.current?.close()}
              className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500 cursor-pointer"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <a
            href={`https://api.whatsapp.com/send?text=${safeEncodeURIComponent(shareMessage)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl bg-[#E6FFFA] hover:bg-[#CCFBF1] text-[#075E54] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors"
          >
            <FaWhatsapp className="w-4 h-4" />
            <span>WhatsApp</span>
          </a>

          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${safeEncodeURIComponent(cleanTrackedUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl bg-[#EBF8FF] hover:bg-[#DBEAFE] text-[#1877F2] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors"
          >
            <FaFacebook className="w-4 h-4" />
            <span>Facebook</span>
          </a>

          <a
            href={`https://twitter.com/intent/tweet?text=${safeEncodeURIComponent(cleanTitle)}&url=${safeEncodeURIComponent(cleanTrackedUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors"
          >
            <FaXTwitter className="w-4 h-4" />
            <span>X (Twitter)</span>
          </a>

          <a
            href={`https://www.linkedin.com/sharing/share-offsite/?url=${safeEncodeURIComponent(cleanTrackedUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl bg-[#E6F6FF] hover:bg-[#D1ECFF] text-[#0A66C2] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors"
          >
            <FaLinkedin className="w-4 h-4" />
            <span>LinkedIn</span>
          </a>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(shareMessage).catch(() => {});
              setCopiedShareText(true);
              setTimeout(() => setCopiedShareText(false), 2000);
            }}
            className="w-full py-3 px-4 rounded-xl bg-[#FFFAF0] hover:bg-[#FEF3C7] text-[#8F5E16] border border-dashed border-[#D4AF37] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
          >
            {copiedShareText ? <CheckCheck className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copiedShareText ? '¡Texto + Enlace Copiado!' : 'Copiar Texto + Enlace (Redes)'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyCleanUrl}
            className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copiedCleanLink ? <CheckCheck className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCleanLink ? '¡Solo Enlace Copiado!' : 'Copiar Solo Enlace'}</span>
          </button>
        </div>
      </dialog>

      {/* WIDGET IA SEGÚN MODO DE FICHA:
          - Sin Marca (neutral): NUNCA aparece ningún widget IA
          - Con Marca de Suscriptor: aparece su Agente IA personalizado (Sofía, Natalia, Juan Pablo, Daniel, María u Otro) y desaparece JanIA
          - Oficial VECY o Administradores/Dueños: aparece siempre JanIA oficial */}
      <div className="print:hidden">
        {showSubscriberAiWidget && activeAgent && (
          <AgentProToolsWidget
            agent={{
              ...(activeAgent as any),
              themeConfig: {
                ...(((activeAgent as any)?.themeConfig as Record<string, any>) || {}),
                agencyName:
                  customAgencyName ||
                  ((activeAgent as any)?.themeConfig as Record<string, any>)?.agencyName,
                primaryColor: customPrimaryColor,
                secondaryColor: customSecondaryColor,
                contactPhone:
                  customPhone ||
                  ((activeAgent as any)?.themeConfig as Record<string, any>)?.contactPhone,
                contactEmail:
                  customEmail ||
                  ((activeAgent as any)?.themeConfig as Record<string, any>)?.contactEmail,
              },
            }}
            propertyId={Number(property.numericId || property.id) || undefined}
            propertyPrice={Number(property.price || 0) || undefined}
            propertyContext={`Ficha técnica del inmueble ${cleanTitle} (${refCode}) en ${property.zone}, ${property.city}.`}
          />
        )}

        {showOfficialJanIAWidget && (
          <button
            type="button"
            onClick={() => navigate('/jania')}
            className="fixed bottom-6 right-6 md:bottom-8 md:right-8 w-14 h-14 sm:w-16 sm:h-16 rounded-full p-1 flex items-center justify-center z-40 glow-gold overflow-hidden shadow-2xl bg-gradient-to-b from-[#1c1c22] via-[#0a0a0f] to-black border-2 border-[#d4af37] group cursor-pointer hover:scale-105 transition-transform"
            title="Abrir JanIA Console"
            aria-label="Abrir JanIA Console"
          >
            <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-black/40">
              <img
                src="/jania_perfil.png"
                alt="JanIA"
                className="w-full h-full object-cover object-center scale-95 group-hover:scale-105 transition-transform duration-300"
              />
            </div>
          </button>
        )}
      </div>

      {/* MODAL STUDIO COMPARTIR (SOLO EN MODO STUDIO) */}
      {isStudioMode && (
        <PropertyShareSheetModal
          isOpen={studioShareOpen}
          onClose={() => setStudioShareOpen(false)}
          property={property}
          agentId={effectiveAgentId || myBrandProfile?.id}
          agencyName={customAgencyName || undefined}
          contactPhone={customPhone || undefined}
          refToken={refToken || undefined}
          initialMode={brandMode}
        />
      )}

      {/* LIGHTBOX NATIVO PARA GALERÍA */}
      <dialog
        ref={lightboxDialogRef}
        {...({ closedby: 'any' } as any)}
        aria-labelledby={lightboxTitleId}
        className="vecy-native-modal m-auto w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-5xl max-h-[92dvh] overflow-y-auto rounded-2xl bg-black/95 border border-white/15 p-3 sm:p-4 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <h2 id={lightboxTitleId} className="text-xs font-bold uppercase tracking-wider text-zinc-300 truncate pr-2 min-w-0">
            {cleanTitle} ({currentSlide + 1} / {images.length})
          </h2>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={activeImg}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
              aria-label="Descargar imagen"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Descargar</span>
            </a>
            <button
              type="button"
              onClick={() => lightboxDialogRef.current?.close()}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Cerrar galería"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          className="relative flex items-center justify-center min-h-[55vh] max-h-[80vh] select-none touch-pan-y"
          {...gallerySwipeHandlers}
        >
          <img
            src={activeImg}
            alt={`${cleanTitle} - Ampliada ${currentSlide + 1}`}
            className="max-w-full max-h-[75vh] object-contain rounded-lg"
          />
          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={prevSlide}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                aria-label="Imagen anterior"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={nextSlide}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer"
                aria-label="Imagen siguiente"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}
        </div>
      </dialog>

      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          body {
            background: #ffffff !important;
            color: #111827 !important;
            padding: 0 !important;
            margin: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print\\:hidden { display: none !important; }
          #brochure-export-container {
            width: 210mm !important;
            max-width: none !important;
            margin: 0 !important;
          }
          .brochure-a4-page {
            width: 210mm !important;
            height: 296mm !important;
            min-height: 296mm !important;
            margin: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: hidden !important;
            page-break-after: always !important;
            break-after: page !important;
          }
          .brochure-last-page {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}</style>
    </div>
  );
}
