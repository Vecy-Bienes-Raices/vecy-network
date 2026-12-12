/**
 * NAVBAR - VECY GOLD EDITION
 * 
 * Design: Minimalismo Corporativo Oscuro
 * - Fondo oscuro con glassmorphism
 * - Logo y navegación en oro/crema
 * - Animación suave en scroll
 */

import { useState, useEffect } from 'react';
import { Menu, X } from 'lucide-react';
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
  const [, navigate] = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const { user, loading } = useAuth();

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const navItems = [
    { label: 'INICIO', href: '/' },
    { label: 'HISTORIA', href: '/historia' },
    { label: 'OFERTAS', href: '/ofertas' },
    { label: 'DEMANDAS', href: '/demandas' },
    { label: 'BOLSA', href: '/red-colaboracion' },
    { label: 'SERVICIOS', href: '/services' },
    { label: 'AGENDA', href: '/agenda' },
    { label: 'PLANES', href: '/planes' },
    { label: 'AGENTES', href: '/agent-dashboard' },
  ];

  if (isAdminUser(user)) {
    navItems.push({ label: 'ADMINISTRACIÓN', href: '/admin' });
  }

  return (
    <>
      <a href="#main-content" className="vecy-skip-link">
        Saltar al contenido
      </a>
      <nav
        aria-label="Navegación principal"
        className={`fixed top-0 w-full z-50 border-b transition-colors duration-200 ${
          isScrolled
            ? 'glass border-[color:var(--vecy-border-gold)] shadow-lg'
            : 'bg-[var(--vecy-black)]/85 border-[color:var(--vecy-border-subtle)] backdrop-blur-sm'
        }`}
      >
        <div className="vecy-page-shell flex items-center justify-between h-20">
          {/* Logo navegable por teclado (sin <h1> duplicado en navbar) */}
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="VECY Bienes Raíces, ir al inicio"
            className="flex items-center gap-3 group text-left cursor-pointer rounded-xl px-1 py-1"
          >
            <div className="w-11 h-11 flex items-center justify-center">
              <img 
                src={logoUrl || "/logo-vecy.png"} 
                alt="" 
                className="w-full h-full object-contain"
              />
            </div>
            <div className="hidden sm:block">
              <span className="block font-['Audiowide'] text-[var(--vecy-ink)] tracking-[0.16em] text-2xl uppercase leading-none">
                {brandName || "VECY"}
              </span>
              <span className="block font-['Audiowide'] text-gradient-gold tracking-[0.2em] text-[11px] uppercase mt-1 leading-tight">
                {brandSubtitle || "BIENES RAÍCES"}
              </span>
            </div>
          </button>

          {/* Desktop Navigation */}
          <div className="hidden lg:flex items-center gap-6">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => item.href.startsWith('/') ? navigate(item.href) : window.location.hash = item.href}
                className={`text-sm font-semibold uppercase tracking-wider transition-colors duration-200 relative group ${
                  item.label === 'ADMINISTRACIÓN' || item.label === 'ACCEDER'
                    ? 'text-[var(--vecy-gold)] hover:text-white font-bold'
                    : 'text-foreground/85 hover:text-[var(--vecy-gold)]'
                }`}
              >
                {item.label}
                <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-[var(--vecy-gold)] group-hover:w-full transition-all duration-200" aria-hidden="true"></span>
              </button>
            ))}
          </div>

          {/* CTA Buttons */}
          <div className="hidden lg:flex items-center gap-3">
            {loading && !user ? (
              <div className="w-[84px] h-[34px] rounded-lg bg-white/5" aria-hidden="true" />
            ) : !user ? (
              <button type="button" onClick={() => navigate(getLoginUrl())} className="btn-gold-outline !px-4 !py-2 text-xs">
                ACCEDER
              </button>
            ) : null}
            <button type="button" onClick={() => navigate('/jania')} className="btn-gold !py-2.5 text-sm">CONSULTAR</button>
          </div>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={isOpen}
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-foreground hover:text-[var(--vecy-gold)] transition-colors"
          >
            {isOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
          </button>
        </div>

        {/* Mobile Navigation */}
        {isOpen && (
          <div className="lg:hidden border-t border-[color:var(--vecy-border-gold)] bg-[var(--vecy-black)]/95 backdrop-blur-2xl">
            <div className="vecy-page-shell py-6 space-y-3">
              {navItems.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="block text-sm font-semibold uppercase tracking-wider text-foreground/85 hover:text-[var(--vecy-gold)] transition-colors py-2 border-b border-white/5"
                  onClick={(e) => {
                    e.preventDefault();
                    if (item.href.startsWith('/')) {
                      navigate(item.href);
                    } else {
                      window.location.hash = item.href;
                    }
                    setIsOpen(false);
                  }}
                >
                  {item.label}
                </a>
              ))}
              {!loading && !user && (
                <button 
                  type="button"
                  onClick={() => { navigate(getLoginUrl()); setIsOpen(false); }} 
                  className="btn-gold-outline w-full text-xs font-bold uppercase tracking-wider py-3 mt-2"
                >
                  ACCEDER AL PANEL
                </button>
              )}
              <button 
                type="button"
                onClick={() => { navigate('/jania'); setIsOpen(false); }} 
                className="btn-gold w-full text-sm mt-2"
              >
                CONSULTAR JANIA
              </button>
            </div>
          </div>
        )}
      </nav>
    </>
  );
}
