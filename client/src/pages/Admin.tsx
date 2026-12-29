import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useAuth } from '@/_core/hooks/useAuth';
import { useLocation } from 'wouter';
import { getLoginUrl, VECY_VERSION } from '@/const';
import { ADMIN_EMAILS_LIST, isAdminUser } from '../../../shared/authRouting';
import AuthLoadingScreen from '@/components/AuthLoadingScreen';
import NetworkBackground from '@/components/NetworkBackground';
import {
  LogOut, Home, Building2, Menu, X, Shield, Sparkles, ClipboardList, Radio, PanelLeftClose, RefreshCw, CalendarCheck, Mail, Activity, MessageSquare
} from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { getColombiaCurrentDateString } from '@/lib/dateUtils';

// Lazy loading modular de cada pestaña del panel administrativo para máxima velocidad
const AdminProperties = lazy(() => import('@/components/admin/AdminProperties'));
const AdminRequirements = lazy(() => import('@/components/admin/AdminRequirements'));
const AdminMatches = lazy(() => import('@/components/admin/AdminMatches'));
const AdminWhatsAppInbox = lazy(() => import('@/components/admin/AdminWhatsAppInbox'));
const AdminAgenda = lazy(() => import('@/components/admin/AdminAgenda'));
const EmailAutomationPanel = lazy(() => import('@/components/crm/EmailAutomationPanel'));
const AdminTelemetry = lazy(() => import('@/components/admin/AdminTelemetry'));
const AdminBolsaPilot = lazy(() => import('@/components/admin/AdminBolsaPilot'));

function TabLoadingSkeleton() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[300px] w-full gap-3 py-12">
      <div className="w-8 h-8 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
      <p className="text-zinc-400 text-xs font-mono uppercase tracking-widest animate-pulse">Cargando módulo...</p>
    </div>
  );
}

const ADMIN_ONLY_TABS = new Set(['requirements', 'matches', 'whatsapp_inbox', 'telemetry', 'bolsa_pilot']);

const tabs = [
  { id: 'properties', label: 'Inmuebles', icon: Building2 },
  { id: 'requirements', label: 'Requerimientos', icon: ClipboardList },
  { id: 'matches', label: 'Coincidencias', icon: Sparkles },
  { id: 'bolsa_pilot', label: 'Portero IA y Bolsa', icon: Shield },
  { id: 'whatsapp_inbox', label: 'Bandeja JanIA', icon: MessageSquare },
  { id: 'agenda', label: 'Citas y Agenda', icon: CalendarCheck },
  { id: 'emails', label: 'Correos Certificados', icon: Mail },
  { id: 'telemetry', label: 'Telemetría API', icon: Activity },
];

function BotStatusWidget({ onOpenInbox }: { onOpenInbox?: () => void }) {
  const { data: status, isLoading, isError, refetch } = trpc.janIA.getBotStatus.useQuery(undefined, {
    refetchInterval: 300000, // Refrescar suavemente cada 5 minutos
    staleTime: 120000,
    refetchOnWindowFocus: false,
    retry: 2,
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-zinc-500 text-xs bg-zinc-900/50 px-3 py-1.5 rounded-xl border border-white/5 w-full sm:w-auto">
        <Radio className="w-3.5 h-3.5 animate-pulse text-zinc-400 shrink-0" />
        <span className="truncate">Conectando con JanIA...</span>
      </div>
    );
  }

  if (isError || !status) {
    return (
      <button
        onClick={() => refetch()}
        className="flex items-center gap-2 text-amber-400 hover:text-amber-300 text-xs bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 rounded-xl border border-amber-500/30 transition-all cursor-pointer w-full sm:w-auto"
        title="Reintentar conexión con JanIA"
      >
        <RefreshCw className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-spin" style={{ animationDuration: '3s' }} />
        <span className="truncate font-semibold">Reconectar JanIA</span>
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {/* Indicador luminoso de conexión y versión oficial — clic abre Bandeja JanIA Live */}
      <button
        type="button"
        onClick={onOpenInbox}
        title="Abrir Bandeja JanIA (WhatsApp Live)"
        className="flex items-center gap-2 bg-[#0a0a0f]/80 border border-[#d4af37]/30 hover:border-emerald-400/50 px-3 py-1.5 rounded-xl text-xs backdrop-blur-md shadow-[0_0_10px_rgba(0,255,102,0.08)] shrink-0 transition-colors cursor-pointer"
      >
        <span className={`w-2.5 h-2.5 rounded-full ${status.isReady ? 'bg-[#00ff66] shadow-[0_0_12px_#00ff66] animate-pulse' : 'bg-red-500 shadow-[0_0_10px_#ef4444]'}`} />
        <span className={`font-bold ${status.isReady ? 'text-[#00ff66] drop-shadow-[0_0_6px_rgba(0,255,102,0.6)]' : 'text-red-400 drop-shadow-[0_0_6px_rgba(239,68,68,0.6)]'}`}>
          JanIA {status.isReady ? '' : '(Desconectada)'}
        </span>
        <span className="text-[10px] text-[#f5d77f] font-mono font-black border-l border-white/10 pl-2">
          {VECY_VERSION}
        </span>
      </button>
    </div>
  );
}

export default function Admin() {
  const { user, logout, loading, isRoleResolving } = useAuth();
  const [, navigate] = useLocation();
  const [sidebarExpanded, setSidebarExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = localStorage.getItem('vecy_admin_sidebar_expanded');
    if (saved !== null) {
      return saved === 'true';
    }
    return window.innerWidth >= 1024;
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window === 'undefined') return 'matches';
    const validTabs = ['properties', 'requirements', 'matches', 'bolsa_pilot', 'whatsapp_inbox', 'agenda', 'emails', 'telemetry'];
    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab && validTabs.includes(urlTab)) {
      return urlTab;
    }
    const saved = localStorage.getItem('vecy_admin_active_tab');
    if (saved && validTabs.includes(saved)) {
      return saved;
    }
    return 'matches';
  });

  // Supresión absoluta de scrollbar externo en ventana del navegador
  useEffect(() => {
    const origHtmlOverflow = document.documentElement.style.overflow;
    const origBodyOverflow = document.body.style.overflow;
    const origBodyHeight = document.body.style.height;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.height = '100%';
    return () => {
      document.documentElement.style.overflow = origHtmlOverflow;
      document.body.style.overflow = origBodyOverflow;
      document.body.style.height = origBodyHeight;
    };
  }, []);

  const isStrictAdmin = Boolean(user && user.role === 'admin');
  const bolsaAlertsQuery = trpc.bolsaPilot.adminListDesk.useQuery(undefined, {
    enabled: isStrictAdmin,
    staleTime: 60000,
    refetchOnWindowFocus: false,
  });
  const bolsaAlertsCount = Number((bolsaAlertsQuery.data as any)?.alertsSummary?.totalAlerts || 0);
  const visibleTabs = isStrictAdmin
    ? tabs
    : tabs.filter((t) => !ADMIN_ONLY_TABS.has(t.id));
  const effectiveActiveTab =
    !isStrictAdmin && ADMIN_ONLY_TABS.has(activeTab) ? 'properties' : activeTab;

  useEffect(() => {
    if (user && !isStrictAdmin && ADMIN_ONLY_TABS.has(activeTab)) {
      setActiveTab('properties');
      try {
        localStorage.setItem('vecy_admin_active_tab', 'properties');
      } catch (e) {}
    }
  }, [user, isStrictAdmin, activeTab]);

  const handleSelectTab = (tabId: string) => {
    if (!isStrictAdmin && ADMIN_ONLY_TABS.has(tabId)) {
      return;
    }
    setActiveTab(tabId);
    setMobileDrawerOpen(false);
    try {
      localStorage.setItem('vecy_admin_active_tab', tabId);
    } catch (e) {}
  };

  const toggleSidebar = () => {
    setSidebarExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vecy_admin_sidebar_expanded', String(next));
      } catch (e) {}
      return next;
    });
  };

  if (loading || (!user && isRoleResolving)) {
    return (
      <AuthLoadingScreen
        title="Verificando acceso..."
        subtitle="Validando sesión y permisos de administrador..."
      />
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center relative p-4 overflow-x-clip">
        <NetworkBackground />
        <div className="panel-card relative z-10 p-6 sm:p-10 text-center max-w-sm w-full">
          <div className="w-16 h-16 mx-auto mb-4 flex items-center justify-center">
            <img 
              src="/logo-vecy.png" 
              alt="Logo Vecy Bienes Raíces" 
              className="w-full h-full object-contain filter drop-shadow-[0_0_15px_rgba(191,149,63,0.3)]"
            />
          </div>
          <h1 className="font-['Audiowide'] text-xl font-bold text-foreground uppercase tracking-wider mb-2">Iniciar Sesión</h1>
          <p className="text-muted-foreground text-sm mb-6">Debes iniciar sesión con una cuenta autorizada para acceder al panel.</p>
          <button
            onClick={() => {
              try {
                localStorage.setItem('vecy_login_return_url', '/admin');
                sessionStorage.setItem('vecy_login_return_url', '/admin');
              } catch (_) {}
              navigate(getLoginUrl('/admin'));
            }}
            className="btn-gold w-full"
          >
            Iniciar Sesión
          </button>
        </div>
      </div>
    );
  }

  const ADMIN_EMAILS = ADMIN_EMAILS_LIST;

  const isAuthorized = Boolean(
    user && (isAdminUser(user) || ['admin', 'agent'].includes(user.role as string)),
  );

  if (user && !isAuthorized && isRoleResolving) {
    return (
      <AuthLoadingScreen
        title="Verificando permisos..."
        subtitle="Sincronizando tu rol con el servidor..."
      />
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center relative p-4 overflow-x-clip">
        <NetworkBackground />
        <div className="panel-card relative z-10 p-6 sm:p-10 text-center max-w-md w-full">
          <Shield className="w-12 h-12 text-destructive mx-auto mb-4 opacity-70" />
          <h1 className="text-xl font-bold text-foreground mb-2">Acceso Denegado</h1>
          <p className="text-muted-foreground text-sm mb-2">
            Tu cuenta (<span className="text-accent">{user.email}</span>) no tiene permisos de administrador o agente.
          </p>
          <p className="text-muted-foreground text-xs mb-6">
            Esta sección es exclusiva para el equipo directivo de VECY BIENES RAÍCES. Tu cuenta ya está activa para usar el Chat de JanIA Web y guardar tu historial.
          </p>
          <div className="flex flex-col gap-3">
            <button onClick={() => navigate('/jania')} className="btn-electric w-full">
              Ir al Chat de JanIA Web
            </button>
            <button onClick={() => logout()} className="w-full py-2.5 text-xs uppercase tracking-wider border border-white/10 rounded-lg text-zinc-300 hover:bg-white/5 transition-colors">
              Cerrar Sesión / Cambiar Cuenta
            </button>
            <button onClick={() => navigate('/')} className="text-sm text-muted-foreground hover:text-foreground transition-colors py-2">
              Volver al Inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  const renderContent = () => {
    let Component;
    switch (effectiveActiveTab) {
      case 'properties':     Component = <AdminProperties />; break;
      case 'requirements':   Component = isStrictAdmin ? <AdminRequirements /> : <AdminProperties />; break;
      case 'matches':        Component = isStrictAdmin ? <AdminMatches /> : <AdminProperties />; break;
      case 'bolsa_pilot':    Component = isStrictAdmin ? <AdminBolsaPilot /> : <AdminProperties />; break;
      case 'whatsapp_inbox': Component = isStrictAdmin ? <AdminWhatsAppInbox /> : <AdminProperties />; break;
      case 'agenda':         Component = <AdminAgenda />; break;
      case 'emails':         Component = <div className="pt-6"><EmailAutomationPanel /></div>; break;
      case 'telemetry':      Component = isStrictAdmin ? <AdminTelemetry /> : <AdminProperties />; break;
      default:               Component = <AdminProperties />; break;
    }

    return (
      <Suspense fallback={<TabLoadingSkeleton />}>
        {Component}
      </Suspense>
    );
  };

  return (
    <div id="admin-root" className="h-[100dvh] max-h-[100dvh] w-full bg-transparent flex flex-col md:flex-row text-foreground relative overflow-hidden font-sans">
      <NetworkBackground />

      {/* ===== MOBILE BACKDROP OVERLAY ===== */}
      {mobileDrawerOpen && (
        <div 
          onClick={() => setMobileDrawerOpen(false)} 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-40 md:hidden animate-fade-in transition-opacity" 
        />
      )}

      {/* ===== SIDEBAR (FIXED ON DESKTOP & COLLAPSIBLE) ===== */}
      <aside
        className={`
          fixed md:relative inset-y-0 left-0 z-50 bg-[#09090f]/82 backdrop-blur-xl border-r border-[#d4af37]/20 flex flex-col shrink-0 h-full
          transition-all duration-300 ease-in-out shadow-2xl md:shadow-none
          ${mobileDrawerOpen ? 'translate-x-0 w-64' : '-translate-x-full md:translate-x-0'}
          ${sidebarExpanded ? 'md:w-64' : 'md:w-20'}
        `}
      >
        {/* Logo & Header */}
        <div className="p-4 border-b border-white/5 flex items-center justify-between min-h-[72px] shrink-0">
          {/* Desktop View Header */}
          <div className="hidden md:flex items-center justify-between w-full">
            {sidebarExpanded ? (
              <>
                <div className="flex items-center gap-3.5 animate-fade-in overflow-hidden">
                  <img
                    src="/logo-vecy.png"
                    alt="Vecy Bienes Raíces"
                    className="h-11 w-11 object-contain filter drop-shadow-[0_0_10px_rgba(191,149,63,0.4)] shrink-0 transition-transform duration-300 hover:scale-105"
                  />
                  <div className="flex flex-col justify-center">
                    <span className="font-['Audiowide'] text-white tracking-[0.16em] text-[15px] uppercase leading-none">
                      VECY
                    </span>
                    <span className="font-['Audiowide'] text-gradient-gold tracking-[0.14em] text-[10px] uppercase leading-tight mt-1">
                      BIENES RAÍCES
                    </span>
                    <p className="text-muted-foreground text-[8.5px] uppercase tracking-[0.25em] whitespace-nowrap mt-1 font-semibold">
                      Panel Admin
                    </p>
                  </div>
                </div>
                <button
                  onClick={toggleSidebar}
                  className="text-zinc-400 hover:text-white transition-colors p-1.5 rounded-xl hover:bg-white/5 ml-2 shrink-0 border border-transparent hover:border-white/10"
                  title="Contraer menú"
                >
                  <PanelLeftClose className="w-4 h-4 text-primary/80 hover:text-primary" />
                </button>
              </>
            ) : (
              <div className="w-full flex items-center justify-center">
                <button
                  onClick={toggleSidebar}
                  className="p-1.5 rounded-xl hover:bg-white/5 transition-all text-zinc-400 hover:text-white group border border-transparent hover:border-white/10"
                  title="Expandir menú"
                >
                  <img
                    src="/logo-vecy.png"
                    alt="Vecy"
                    className="h-9 w-9 object-contain filter drop-shadow-[0_0_8px_rgba(191,149,63,0.45)] group-hover:scale-110 transition-transform"
                  />
                </button>
              </div>
            )}
          </div>

          {/* Mobile View Header */}
          <div className="flex md:hidden items-center justify-between w-full">
            <div className="flex items-center gap-3">
              <img
                src="/logo-vecy.png"
                alt="Vecy Bienes Raíces"
                className="h-10 w-10 object-contain filter drop-shadow-[0_0_8px_rgba(191,149,63,0.35)] shrink-0"
              />
              <div className="flex flex-col justify-center">
                <span className="font-['Audiowide'] text-white tracking-[0.16em] text-sm uppercase leading-none">
                  VECY
                </span>
                <span className="font-['Audiowide'] text-gradient-gold tracking-[0.14em] text-[9.5px] uppercase leading-tight mt-1">
                  BIENES RAÍCES
                </span>
                <p className="text-muted-foreground text-[8px] uppercase tracking-[0.25em] mt-1 font-semibold">
                  Panel Admin
                </p>
              </div>
            </div>
            <button
              onClick={() => setMobileDrawerOpen(false)}
              className="text-zinc-400 hover:text-white p-1.5 rounded-xl hover:bg-white/5"
              title="Cerrar menú"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className={`flex-1 overflow-y-auto scrollbar-hide space-y-2 ${sidebarExpanded ? 'p-3' : 'p-2 flex flex-col items-center'}`}>
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = effectiveActiveTab === tab.id;
            const badgeCount = tab.id === 'bolsa_pilot' ? bolsaAlertsCount : 0;
            return (
              <button
                key={tab.id}
                onClick={() => handleSelectTab(tab.id)}
                className={`
                  transition-all group relative flex items-center
                  ${sidebarExpanded 
                    ? 'w-full gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold' 
                    : 'w-11 h-11 justify-center rounded-xl p-0'
                  }
                  ${isActive 
                    ? 'bg-gradient-to-r from-[#bf953f]/25 via-[#bf953f]/15 to-[#bf953f]/5 text-[#fcf6ba] border border-[#bf953f]/40 shadow-[0_0_15px_rgba(191,149,63,0.15)]' 
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5 border border-transparent'}
                `}
                title={!sidebarExpanded ? tab.label : undefined}
              >
                <Icon className={`shrink-0 transition-transform group-hover:scale-110 ${sidebarExpanded ? 'w-4 h-4' : 'w-5 h-5'} ${isActive ? 'text-[#bf953f]' : 'text-zinc-400 group-hover:text-zinc-200'}`} />
                
                {sidebarExpanded && (
                  <>
                    <span className="truncate flex-1 text-left">
                      {tab.label}
                    </span>
                    {badgeCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-[#d4af37] text-black shrink-0">
                        {badgeCount}
                      </span>
                    )}
                    {isActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d4af37] shadow-[0_0_8px_#d4af37] shrink-0" />
                    )}
                  </>
                )}
                {!sidebarExpanded && badgeCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 text-[9px] font-black rounded-full bg-[#d4af37] text-black flex items-center justify-center">
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer Links */}
        <div className={`border-t border-white/5 space-y-1.5 shrink-0 bg-black/20 ${sidebarExpanded ? 'p-3' : 'p-2 flex flex-col items-center'}`}>
          <button
            onClick={() => navigate('/')}
            className={`
              transition-all group relative flex items-center
              ${sidebarExpanded 
                ? 'w-full gap-3 px-3 py-2.5 rounded-xl text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5' 
                : 'w-11 h-11 justify-center rounded-xl p-0 text-zinc-400 hover:text-white hover:bg-white/5'
              }
            `}
            title={!sidebarExpanded ? 'Sitio Público' : undefined}
          >
            <Home className={`shrink-0 ${sidebarExpanded ? 'w-4 h-4' : 'w-5 h-5'}`} />
            {sidebarExpanded && <span className="truncate flex-1 text-left">Sitio Público</span>}
          </button>
          <button
            onClick={logout}
            className={`
              transition-all group relative flex items-center
              ${sidebarExpanded 
                ? 'w-full gap-3 px-3 py-2.5 rounded-xl text-xs font-medium text-red-400/80 hover:text-red-400 hover:bg-red-500/10' 
                : 'w-11 h-11 justify-center rounded-xl p-0 text-red-400/80 hover:text-red-400 hover:bg-red-500/10'
              }
            `}
            title={!sidebarExpanded ? 'Cerrar Sesión' : undefined}
          >
            <LogOut className={`shrink-0 ${sidebarExpanded ? 'w-4 h-4' : 'w-5 h-5'}`} />
            {sidebarExpanded && <span className="truncate flex-1 text-left">Cerrar Sesión</span>}
          </button>
        </div>
      </aside>

      {/* ===== MAIN CONTENT ===== */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden w-full relative z-10">

        {/* Top bar */}
        <header className="bg-[#09090f]/82 backdrop-blur-xl border-b border-[#d4af37]/20 px-4 sm:px-8 py-3 sm:py-4 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between shrink-0 sticky top-0 z-30">
          <div className="flex items-center justify-between gap-3 w-full sm:w-auto">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileDrawerOpen(true)}
                className="md:hidden p-2 text-zinc-200 bg-black/50 border border-[#d4af37]/30 hover:border-[#d4af37]/60 rounded-xl shrink-0"
                title="Abrir menú"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-['Audiowide'] text-base sm:text-xl font-bold text-white uppercase tracking-wide flex items-center gap-2 truncate">
                  {visibleTabs.find(t => t.id === effectiveActiveTab)?.label ?? 'Panel'}
                </h1>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="w-2 h-2 rounded-full bg-[#d4af37] animate-pulse shrink-0" />
                  <p className="text-zinc-300 text-[10px] sm:text-xs uppercase tracking-widest font-semibold truncate">
                    {user?.name ?? 'Administrador'}
                    <span className="text-[#d4af37]/40 mx-1.5 sm:mx-2">|</span>
                    {(user?.role as string) === 'admin' ? (
                      <span className="text-[#f5d77f]">Superadmin</span>
                    ) : (
                      <span>Captador</span>
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-6 w-full sm:w-auto">
            {/* BOT STATUS INDICATOR */}
            <BotStatusWidget onOpenInbox={isStrictAdmin ? () => handleSelectTab('whatsapp_inbox') : undefined} />
            
            <div className="hidden lg:block text-right border-l border-[#d4af37]/20 pl-6">
              <p className="text-xs font-bold uppercase tracking-widest text-[#f5d77f]">Sistema Activo</p>
              <p className="text-zinc-400 text-[11px] mt-0.5">
                {getColombiaCurrentDateString()}
              </p>
            </div>
          </div>
        </header>

        {/* MOBILE SLIDING TABS BAR — Estilo Pill Deslizable 100% Responsivo */}
        <div className="flex md:hidden items-center gap-2 px-3 py-2 bg-[#09090f]/82 backdrop-blur-xl border-b border-[#d4af37]/20 overflow-x-auto scrollbar-none z-20 shrink-0 w-full">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = effectiveActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl text-[11px] font-bold transition-all whitespace-nowrap ${
                  isActive 
                    ? 'btn-gold px-3 py-1.5 min-h-[38px] text-[11px]' 
                    : 'bg-white/[0.04] text-zinc-200 border border-[#d4af37]/25 hover:border-[#d4af37]/60'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-black' : 'text-[#d4af37]'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <main className="flex-1 overflow-y-auto scrollbar-hide px-3 sm:px-6 lg:px-8 pb-8 pt-0 bg-transparent">
          {renderContent()}
        </main>
      </div>
    </div>
  );
}
