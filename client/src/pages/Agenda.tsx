// @ts-nocheck
import { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";
import { Loader2, ShieldCheck, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import AgendaForm from "@/components/agenda-pro/AgendaForm";
import GraciasScreen from "@/components/agenda-pro/GraciasScreen";
import {
  buildBolsaAgendaPath,
  clearPendingBolsaAgendaContext,
  savePendingBolsaAgendaContext,
} from "../../../shared/bolsaAgendaReturn";

function AnimatedCheck() {
  return (
    <svg className="h-20 w-20 text-emerald-500 mx-auto" viewBox="0 0 52 52">
      <circle cx="26" cy="26" r="25" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
        style={{
          strokeDasharray: 48,
          strokeDashoffset: 48,
          animation: 'draw 0.4s ease-out 0.5s forwards',
        }}
        d="M14 27l5.917 5.917L38 18" />
      <style>{`
        @keyframes draw {
          to {
            stroke-dashoffset: 0;
          }
        }
      `}</style>
    </svg>
  );
}

/** Genera código de referencia: zona + posición consecutiva dentro de la zona */
function generateRefCode(zone: string, rank: number): string {
  const normalized = (zone || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const abbrevMap: Record<string, string> = {
    'santa barbara central': 'SBC', 'santa barbara occidental': 'SBOCC',
    'santa barbara oriental': 'SBORI', 'santa barbara': 'SB',
    'chapinero': 'CHP', 'chapinero alto': 'CHRA', 'chapinero central': 'CHRC',
    'usaquen': 'USQ', 'salitre': 'SAL', 'san patricio': 'SP',
    'zona rosa': 'ZR', 'teusaquillo': 'TEU', 'el lago': 'LAG',
    'la soledad': 'SOL', 'cedritos': 'CED', 'chico': 'CHC',
    'chico norte': 'CHCN', 'santa ana': 'SNA', 'country': 'COU',
    'rosales': 'ROS', 'nogal': 'NOG',
  };
  const abbrev = abbrevMap[normalized] ||
    (zone || 'XX').split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 5);
  return `ID-BOG-${abbrev}${String(rank).padStart(2, '0')}`;
}

export default function Agenda() {
  const [matchAgenda, paramsAgenda] = useRoute("/agenda/:propertyId");
  const propertyId = paramsAgenda?.propertyId;
  const search = new URLSearchParams(window.location.search);
  const rawRefParam = search.get('ref') || '';
  const bolsaRefCode = rawRefParam.toUpperCase().startsWith('VP-') ? rawRefParam : '';
  const agentIdFromUrl = bolsaRefCode ? '' : (search.get('ref') || search.get('agentId')); // Support both tracking and direct ref
  const isFromBolsa = search.get('from') === 'bolsa';
  const enrollmentIdFromUrl = search.get('enrollmentId') || '';

  const [, navigate] = useLocation();
  const { user, loading: authLoading } = useAuth();

  // Fetch Property Data (en modo Bolsa se resuelve autoritativamente por getBolsaAgendaContext)
  const { data: property, isLoading: isPropertyLoading } = trpc.properties.getById.useQuery(
    { id: Number(propertyId) },
    { enabled: !!propertyId && !isNaN(Number(propertyId)) && !isFromBolsa }
  );

  const bolsaContextQuery = trpc.agenda.getBolsaAgendaContext.useQuery(
    {
      propertyId: Number(propertyId),
      enrollmentId: enrollmentIdFromUrl || undefined,
    },
    {
      enabled: isFromBolsa && Boolean(user) && !!propertyId && !isNaN(Number(propertyId)),
      retry: false,
    },
  );

  const { data: resolvedBolsaRef } = trpc.affiliates.resolveToken.useQuery(
    { token: bolsaRefCode },
    { enabled: Boolean(bolsaRefCode) }
  );

  // Fetch Agent Branding (if applicable)
  const resolvedAgentProfileId = !isNaN(Number(agentIdFromUrl)) && Number(agentIdFromUrl) > 0
    ? Number(agentIdFromUrl)
    : resolvedBolsaRef?.agent?.id;
  const { data: agent } = trpc.agent.getProfile.useQuery(
    { id: Number(resolvedAgentProfileId) },
    { enabled: Boolean(resolvedAgentProfileId) }
  );

  useEffect(() => {
    if (isFromBolsa && !authLoading && !user && propertyId && !isNaN(Number(propertyId))) {
      savePendingBolsaAgendaContext({
        propertyId: Number(propertyId),
        enrollmentId: enrollmentIdFromUrl || undefined,
      });
    }
  }, [isFromBolsa, authLoading, user, propertyId, enrollmentIdFromUrl]);

  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedData, setSubmittedData] = useState(null);
  const [showContent, setShowContent] = useState(false);

  useEffect(() => {
    if (isSubmitted) {
      const timer = setTimeout(() => {
        setShowContent(true);
      }, 3000);
      return () => clearTimeout(timer);
    } else {
      setShowContent(false);
    }
  }, [isSubmitted]);

  // Dynamic Theme Styling
  const customStyles = agent?.themeConfig ? {
    '--primary': (agent.themeConfig as any).primaryColor || '#bf953f',
    '--accent': (agent.themeConfig as any).accentColor || '#bf953f',
  } as React.CSSProperties : {};

  const hasFallbackUrlData = !!search.get('nombre') || !!search.get('codigo');

  if (isFromBolsa && (authLoading || (Boolean(user) && bolsaContextQuery.isLoading))) {
    return (
      <div className="min-h-screen bg-transparent text-foreground flex flex-col relative overflow-x-clip" style={customStyles}>
        <NetworkBackground />
        <Navbar 
          logoUrl={agent?.customLogoUrl || undefined} 
          brandName={agent?.name?.split(' ')[0] || "VECY"}
          brandSubtitle="AGENDA PRO"
        />
        <div className="relative z-10 flex-1 flex justify-center items-center">
          <Loader2 className="animate-spin w-10 h-10 text-accent" />
        </div>
        <Footer />
      </div>
    );
  }

  if (isFromBolsa && !user) {
    const returnPath = buildBolsaAgendaPath({
      propertyId: Number(propertyId || 0),
      enrollmentId: enrollmentIdFromUrl || undefined,
    });
    return (
      <div className="min-h-screen bg-transparent text-zinc-100 flex flex-col overflow-x-clip relative" style={customStyles}>
        <NetworkBackground />
        <Navbar
          logoUrl={agent?.customLogoUrl || undefined}
          brandName="VECY"
          brandSubtitle="AGENDA BOLSA"
        />
        <main className="relative z-10 flex-1 flex items-center justify-center p-4 pt-28 pb-16">
          <div
            data-testid="bolsa-agenda-login-gate"
            className="card-float w-full max-w-md p-5 sm:p-6 space-y-4 text-center"
          >
            <div className="w-12 h-12 rounded-xl bg-[#d4af37]/15 border border-[#d4af37]/35 text-[#f5d77f] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="font-['Audiowide'] text-base sm:text-lg font-bold uppercase text-white">
              Inicia sesión para agendar
            </h1>
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
              Guardamos el inmueble #{propertyId} para continuar con tu papel de{" "}
              <strong className="text-[#f5d77f]">Difusor de la Bolsa</strong> al volver.
            </p>
            <div className="space-y-2 pt-1">
              <Button
                type="button"
                data-testid="bolsa-agenda-go-login"
                onClick={() => {
                  savePendingBolsaAgendaContext({
                    propertyId: Number(propertyId || 0),
                    enrollmentId: enrollmentIdFromUrl || undefined,
                  });
                  navigate(`/login?redirect=${encodeURIComponent(returnPath)}`);
                }}
                className="btn-gold w-full min-h-[44px] text-xs"
              >
                Iniciar sesión
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="bolsa-agenda-go-register"
                onClick={() => {
                  savePendingBolsaAgendaContext({
                    propertyId: Number(propertyId || 0),
                    enrollmentId: enrollmentIdFromUrl || undefined,
                  });
                  navigate(`/login?mode=register&redirect=${encodeURIComponent(returnPath)}`);
                }}
                className="btn-gold-outline w-full min-h-[44px] text-xs"
              >
                Crear cuenta
              </Button>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (isFromBolsa && (bolsaContextQuery.error || !bolsaContextQuery.data)) {
    return (
      <div className="min-h-screen bg-transparent text-zinc-100 flex flex-col relative overflow-x-clip" style={customStyles}>
        <NetworkBackground />
        <Navbar brandName="VECY" brandSubtitle="AGENDA BOLSA" />
        <div className="relative z-10 flex-1 flex flex-col justify-center items-center p-6 pt-28 text-center space-y-4">
          <div className="card-float max-w-md w-full p-6 space-y-4">
            <h2 className="font-['Audiowide'] text-lg font-bold uppercase text-white">No fue posible cargar la solicitud desde la Bolsa</h2>
            <p className="text-zinc-300 text-sm">
              {bolsaContextQuery.error?.message || "La ficha fue retirada o no pertenece a tu inscripción."}
            </p>
            <Button variant="outline" className="btn-gold-outline min-h-[44px] text-xs" onClick={() => navigate('/bolsa')}>
              Volver a Bolsa Colaborativa
            </Button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (!isFromBolsa && isPropertyLoading && !hasFallbackUrlData) {
    return (
      <div className="min-h-screen bg-transparent text-foreground flex flex-col relative overflow-x-clip" style={customStyles}>
        <NetworkBackground />
        <Navbar 
          logoUrl={agent?.customLogoUrl || undefined} 
          brandName={agent?.name?.split(' ')[0] || "VECY"}
          brandSubtitle="AGENDA PRO"
        />
        <div className="relative z-10 flex-1 flex justify-center items-center">
          <Loader2 className="animate-spin w-10 h-10 text-accent" />
        </div>
        <Footer />
      </div>
    );
  }

  // Si se pasó un ID numérico específico pero no existe en la BD y tampoco viene nombre por URL
  if (!isFromBolsa && propertyId && !property && !search.get('nombre')) {
    return (
      <div className="min-h-screen bg-transparent text-foreground flex flex-col relative overflow-x-clip" style={customStyles}>
        <NetworkBackground />
        <Navbar 
          logoUrl={agent?.customLogoUrl || undefined} 
          brandName={agent?.name?.split(' ')[0] || "VECY"}
          brandSubtitle="AGENDA PRO"
        />
        <div className="relative z-10 flex-1 flex flex-col justify-center items-center p-6 pt-28 text-center">
          <div className="card-float max-w-md w-full p-6 space-y-4">
            <h2 className="font-['Audiowide'] text-xl font-bold uppercase text-white">Inmueble no encontrado</h2>
            <p className="text-zinc-300 text-sm">El activo solicitado no se encuentra disponible o fue despublicado.</p>
            <Button variant="outline" className="btn-gold min-h-[44px] text-xs" onClick={() => navigate('/ofertas')}>
              Volver al Catálogo de Ofertas
            </Button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (isSubmitted) {
    if (isFromBolsa) {
      return (
        <div className="min-h-screen bg-transparent text-zinc-100 flex flex-col relative overflow-x-clip" style={customStyles}>
          <NetworkBackground />
          <Navbar brandName="VECY" brandSubtitle="AGENDA BOLSA" />
          <main className="relative z-10 flex-1 flex flex-col justify-center items-center text-center p-4 pt-28 pb-16">
            <div
              data-testid="bolsa-agenda-submitted-card"
              className="card-float w-full max-w-lg border-emerald-500/40 p-6 space-y-4"
            >
              <AnimatedCheck />
              <span
                data-testid="agenda-status-pending"
                className="inline-flex items-center px-3 py-1 rounded-full bg-[#d4af37]/15 border border-[#d4af37]/40 text-[#f5d77f] text-xs font-bold"
              >
                Recibida · Pendiente de confirmación
              </span>
              <h1 className="font-['Audiowide'] text-lg font-bold uppercase text-white">Solicitud recibida</h1>
              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                Tu cita quedó registrada como una sola solicitud vinculada a{" "}
                <strong className="text-[#f5d77f]">{bolsaContextQuery.data?.publicRef}</strong> (
                {bolsaContextQuery.data?.propertyTitle}). Jani y Eduardo validarán los documentos y confirmarán el
                horario desde Administración.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <Button
                  type="button"
                  data-testid="go-to-mis-participaciones"
                  onClick={() => navigate('/bolsa?tab=participaciones')}
                  className="btn-gold w-full min-h-[44px] text-xs"
                >
                  Mis participaciones
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate('/bolsa')}
                  className="btn-gold-outline w-full min-h-[44px] text-xs"
                >
                  Volver a Fichas
                </Button>
              </div>
            </div>
          </main>
          <Footer />
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-transparent text-foreground flex flex-col relative overflow-x-clip" style={customStyles}>
        <NetworkBackground />
        <Navbar 
          logoUrl={agent?.customLogoUrl || undefined} 
          brandName={agent?.name?.split(' ')[0] || "VECY"}
          brandSubtitle="AGENDA PRO"
        />
        <div className="relative z-10 flex-1 flex flex-col justify-center items-center text-center p-6 pt-28">
          <GraciasScreen 
            formData={submittedData} 
            propertyName={property?.name || search.get('nombre') || 'Inmueble Seleccionado'} 
            onBackToCatalog={() => navigate('/ofertas')} 
          />
        </div>
        <Footer />
      </div>
    );
  }

  const bolsaCtx = isFromBolsa ? bolsaContextQuery.data : null;
  const propName = bolsaCtx?.propertyTitle || property?.name || search.get('nombre') || '';
  const propCode = bolsaCtx?.publicRef || (property ? generateRefCode(property.zone || '', (property as any).zoneRank ?? 1) : search.get('codigo') || '');

  return (
    <div className="min-h-screen bg-transparent text-foreground overflow-x-clip relative flex flex-col" style={customStyles}>
      <NetworkBackground />
      <Navbar 
        logoUrl={agent?.customLogoUrl || undefined} 
        brandName={agent?.name?.split(' ')[0] || "VECY"}
        brandSubtitle={isFromBolsa ? "AGENDA BOLSA" : "AGENDA PRO"}
      />

      <main id="main-content" tabIndex={-1} className="relative z-10 flex-1 pt-28 pb-20">
        <div className="container max-w-4xl px-3 sm:px-6 space-y-6">
          {bolsaCtx && (
            <div
              data-testid="bolsa-agenda-server-banner"
              className="card-float p-4 sm:p-5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#f5d77f]">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#d4af37]" />
                  Papel asignado por el servidor: {bolsaCtx.assignedRole}
                </span>
                <span className="font-mono text-zinc-300">{bolsaCtx.publicRef}</span>
              </div>
              <p className="text-sm font-bold text-white">{bolsaCtx.propertyTitle}</p>
              <div className="flex flex-wrap gap-2 text-[11px] text-zinc-300">
                <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                  Negocio: {bolsaCtx.transactionType}
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                  Modalidad: {bolsaCtx.operationModality === "colaborativa" ? "Colaborativa (40/10/10/40)" : "Directa"}
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                  Origen: {bolsaCtx.inventoryOrigin === "propio_vecy" ? "Inventario propio VECY" : "Aliado"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                La dirección exacta, datos de la contraparte y confirmación final permanecen reservados para Administración.
              </p>
            </div>
          )}

          <AgendaForm 
            propertyName={propName} 
            propertyCode={propCode} 
            propertyAddress={isFromBolsa ? '' : (property?.address || search.get('direccion') || '')}
            isLocked={Boolean(bolsaCtx) || !!property || !!search.get('nombre')} 
            bolsaContext={bolsaCtx}
            bolsaRefCode={bolsaRefCode}
            agentId={agent?.id}
            customLogo={agent?.customLogoUrl}
            authUser={user}
            onSuccess={(data) => {
              if (isFromBolsa) {
                clearPendingBolsaAgendaContext();
              }
              setSubmittedData(data);
              setIsSubmitted(true);
            }}
          />
        </div>
      </main>
      <Footer />
    </div>
  );
}
