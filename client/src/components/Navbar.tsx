/**
 * NAVBAR - VECY GOLD EDITION
 * 
 * Design: Minimalismo Corporativo Oscuro
 * - Fondo oscuro con glassmorphism
 * - Logo y navegación en oro/crema
 * - Animación suave en scroll
 */

import { useState, useEffect, useId, useRef } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { useAuth } from '@/_core/hooks/useAuth';
import { getLoginUrl } from '@/const';
import { isAdminUser } from '../../../shared/authRouting';

interface NavbarProps {
  logoUrl?: string;
  brandName?: string;
  brandSubtitle?: string;
}

export default function Navbar({ logoUrl, brandName, brandSubtitle }: NavbarProps) {
  const [location, navigate] = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const { user, loading } = useAuth();
  const moreMenuId = useId();
  const moreContainerRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setIsMoreOpen(false);
    setIsOpen(false);
  }, [location]);

  useEffect(() => {
    if (!isOpen && !isMoreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsMoreOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isMoreOpen]);

  useEffect(() => {
    if (!isMoreOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (moreContainerRef.current && !moreContainerRef.current.contains(e.target as Node)) {
        setIsMoreOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isMoreOpen]);

  const primaryNavItems = [
    { label: 'OFERTAS', href: '/ofertas', matchPrefixes: ['/ofertas', '/properties', '/property/'] },
    { label: 'DEMANDAS', href: '/demandas', matchPrefixes: ['/demandas', '/requerimientos'] },
    { label: 'BOLSA', href: '/red-colaboracion', matchPrefixes: ['/red-colaboracion', '/bolsa'] },
    { label: 'PLANES', href: '/planes', matchPrefixes: ['/planes', '/pricing'] },
  ];

  const moreNavItems = [
    { label: 'AGENDA', href: '/agenda' },
    { label: 'TABLERO BOLSA (FICHAS)', href: '/bolsa' },
    { label: 'CONSOLA JANIA IA', href: '/jania' },
    { label: 'SERVICIOS', href: '/services' },
    { label: 'HISTORIA', href: '/historia' },
    { label: 'CONTACTO', href: '/contacto' },
  ];

  const isRouteActive = (href: string, prefixes?: string[]) => {
    if (location === href) return true;
    return Boolean(prefixes?.some((prefix) => location.startsWith(prefix)));
  };

  const isMoreRouteActive = moreNavItems.some((item) => location === item.href);

  const handleNavigate = (href: string) => {
    setIsMoreOpen(false);
    setIsOpen(false);
    if (href.startsWith('/')) {
      navigate(href);
    } else {
      window.location.hash = href;
    }
  };

  return (
    <>
      <a href="#main-content" className="vecy-skip-link">
        Saltar al contenido
      </a>
      <header
        className={`fixed top-0 w-full z-50 transition-all duration-300 ${
          isScrolled
            ? 'glass shadow-lg'
            : 'bg-background/60 backdrop-blur-sm'
        }`}
      >
        <nav aria-label="Navegación principal" className="container flex items-center justify-between h-16 sm:h-20 gap-2">
          {/* Logo navegable por teclado (sin <h1> duplicado en navbar) */}
          <button
            type="button"
            onClick={() => handleNavigate('/')}
            aria-label="VECY Bienes Raíces, ir al inicio"
            className="flex items-center gap-3 group cursor-pointer text-left shrink-0"
          >
            <div className="w-11 h-11 flex items-center justify-center transition-all group-hover:scale-105">
              <img
                src={logoUrl || "/logo-vecy.png"}
                alt=""
                className="w-full h-full object-contain"
              />
            </div>
            <div className="hidden sm:block">
              <span className="block font-['Audiowide'] text-white tracking-[0.16em] text-2xl uppercase leading-none">
                {brandName || "VECY"}
              </span>
              <span className="block font-['Audiowide'] text-gradient-gold tracking-[0.2em] text-[11px] uppercase mt-1 leading-tight">
                {brandSubtitle || "BIENES RAÍCES"}
              </span>
            </div>
          </button>

          {/* Desktop Navigation — 4 pilares + menú Más (revelación progresiva) */}
          <ul className="hidden lg:flex items-center gap-7 list-none m-0 p-0">
            {primaryNavItems.map((item) => {
              const active = isRouteActive(item.href, item.matchPrefixes);
              return (
                <li key={item.label}>
                  <a
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavigate(item.href);
                    }}
                    className={`inline-flex items-center py-1.5 text-sm font-semibold uppercase tracking-wider transition-colors duration-200 relative ${
                      active
                        ? 'text-accent border-b-2 border-accent'
                        : 'text-foreground/85 hover:text-accent border-b-2 border-transparent'
                    }`}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}

            <li
              ref={moreContainerRef}
              className="relative"
              onBlur={(e) => {
                if (
                  isMoreOpen &&
                  moreContainerRef.current &&
                  !moreContainerRef.current.contains(e.relatedTarget as Node | null)
                ) {
                  setIsMoreOpen(false);
                }
              }}
            >
              <button
                type="button"
                aria-expanded={isMoreOpen}
                aria-controls={moreMenuId}
                onClick={() => setIsMoreOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 py-1.5 text-sm font-semibold uppercase tracking-wider transition-colors duration-200 cursor-pointer ${
                  isMoreRouteActive || isMoreOpen
                    ? 'text-accent border-b-2 border-accent'
                    : 'text-foreground/85 hover:text-accent border-b-2 border-transparent'
                }`}
              >
                <span>MÁS</span>
                <ChevronDown
                  size={15}
                  aria-hidden="true"
                  className={`transition-transform duration-200 ${isMoreOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {isMoreOpen && (
                <ul
                  id={moreMenuId}
                  className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-[#d4af37]/30 bg-zinc-950/95 backdrop-blur-xl p-2 shadow-[0_20px_50px_rgba(0,0,0,0.85)] list-none space-y-1 z-[80]"
                >
                  {moreNavItems.map((item) => {
                    const active = location === item.href;
                    return (
                      <li key={item.label}>
                        <a
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          onClick={(e) => {
                            e.preventDefault();
                            handleNavigate(item.href);
                          }}
                          className={`block rounded-xl px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                            active
                              ? 'bg-primary/20 text-primary border-l-2 border-primary'
                              : 'text-zinc-200 hover:bg-white/10 hover:text-accent'
                          }`}
                        >
                          {item.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          </ul>

          {/* CTA Buttons — Sin duplicar el widget flotante de JanIA */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {loading && !user ? (
              <div className="w-[120px] h-[38px] rounded-xl bg-white/5 animate-pulse" aria-hidden="true" />
            ) : !user ? (
              <>
                <button
                  type="button"
                  onClick={() => handleNavigate(getLoginUrl())}
                  className="btn-gold-outline px-4 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  ACCEDER
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('/planes')}
                  className="btn-gold px-4 py-2 text-xs font-black uppercase tracking-wider cursor-pointer"
                >
                  EMPEZAR GRATIS
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleNavigate('/agent-dashboard')}
                  aria-current={location === '/agent-dashboard' ? 'page' : undefined}
                  className="btn-gold px-4 py-2 text-xs font-black uppercase tracking-wider cursor-pointer"
                >
                  MI PANEL
                </button>
                {isAdminUser(user) && (
                  <button
                    type="button"
                    onClick={() => handleNavigate('/admin')}
                    aria-current={location === '/admin' ? 'page' : undefined}
                    className={`px-3 py-2 text-xs font-black uppercase tracking-wider rounded-xl border transition-all cursor-pointer ${
                      location === '/admin'
                        ? 'bg-[#d4af37]/25 text-[#fcf6ba] border-[#d4af37]'
                        : 'bg-white/[0.04] text-[#f5d77f] border-[#d4af37]/45 hover:border-[#d4af37] hover:bg-[#d4af37]/15'
                    }`}
                  >
                    ADMIN
                  </button>
                )}
              </>
            )}
          </div>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={isOpen}
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-foreground hover:text-accent transition-colors cursor-pointer"
          >
            {isOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
          </button>
        </nav>

        {/* Mobile Navigation (Organizado por bloques claros) */}
        {isOpen && (
          <div className="lg:hidden glass border-t border-white/10 bg-black/95 backdrop-blur-2xl max-h-[calc(100dvh-5rem)] overflow-y-auto">
            <div className="container py-5 space-y-5">
              <div className="space-y-1">
                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-zinc-500 pb-1">
                  Explorar VECY
                </p>
                {primaryNavItems.map((item) => {
                  const active = isRouteActive(item.href, item.matchPrefixes);
                  return (
                    <a
                      key={item.label}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`block text-sm font-bold uppercase tracking-wider transition-colors py-2.5 px-3 rounded-xl ${
                        active
                          ? 'bg-primary/15 text-primary border-l-2 border-primary'
                          : 'text-foreground/90 hover:text-accent hover:bg-white/5'
                      }`}
                      onClick={(e) => {
                        e.preventDefault();
                        handleNavigate(item.href);
                      }}
                    >
                      {item.label}
                    </a>
                  );
                })}
              </div>

              <div className="space-y-1 border-t border-white/10 pt-4">
                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-zinc-500 pb-1">
                  Más secciones
                </p>
                {moreNavItems.map((item) => {
                  const active = location === item.href;
                  return (
                    <a
                      key={item.label}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`block text-xs font-semibold uppercase tracking-wider transition-colors py-2 px-3 rounded-xl ${
                        active
                          ? 'bg-primary/15 text-primary border-l-2 border-primary'
                          : 'text-zinc-300 hover:text-accent hover:bg-white/5'
                      }`}
                      onClick={(e) => {
                        e.preventDefault();
                        handleNavigate(item.href);
                      }}
                    >
                      {item.label}
                    </a>
                  );
                })}
              </div>

              <div className="space-y-2.5 border-t border-white/10 pt-4">
                {!loading && !user && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavigate(getLoginUrl())}
                      className="btn-gold-outline w-full text-xs font-bold uppercase tracking-wider py-3 cursor-pointer"
                    >
                      ACCEDER AL PANEL
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavigate('/planes')}
                      className="btn-gold w-full text-sm py-3 cursor-pointer"
                    >
                      EMPEZAR GRATIS
                    </button>
                  </>
                )}
                {user && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleNavigate('/agent-dashboard')}
                      className="btn-gold flex-1 text-xs font-black uppercase tracking-wider py-3 cursor-pointer"
                    >
                      MI PANEL
                    </button>
                    {isAdminUser(user) && (
                      <button
                        type="button"
                        onClick={() => handleNavigate('/admin')}
                        className="px-4 py-3 rounded-xl border border-[#d4af37]/50 bg-white/[0.04] text-[#fcf6ba] text-xs font-black uppercase tracking-wider cursor-pointer"
                      >
                        ADMIN
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
