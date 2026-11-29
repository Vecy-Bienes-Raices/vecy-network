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
    <nav
      className={`fixed top-0 w-full z-50 transition-all duration-300 ${
        isScrolled
          ? 'glass shadow-lg'
          : 'bg-background/50 backdrop-blur-sm'
      }`}
    >
      <div className="container flex items-center justify-between h-20">
        {/* Logo */}
        <div className="flex items-center gap-3 group cursor-pointer" onClick={() => navigate('/')}>
          <div className="w-12 h-12 flex items-center justify-center transition-all group-hover:scale-105">
            <img 
              src={logoUrl || "/logo-vecy.png"} 
              alt="Brand Logo" 
              className="w-full h-full object-contain"
            />
          </div>
          <div className="hidden sm:block">
            <h1 className="font-['Audiowide'] text-white tracking-[0.16em] text-2xl uppercase leading-none">
              VECY
            </h1>
            <p className="font-['Audiowide'] text-gradient-gold tracking-[0.2em] text-[11px] uppercase mt-1 leading-tight">
              BIENES RAÍCES
            </p>
          </div>
        </div>

        {/* Desktop Navigation */}
        <div className="hidden lg:flex items-center gap-6">
          {navItems.map((item) => (
            <button
              key={item.label}
              onClick={() => item.href.startsWith('/') ? navigate(item.href) : window.location.hash = item.href}
              className={`text-sm font-semibold uppercase tracking-wider transition-colors duration-300 relative group ${
                item.label === 'ADMINISTRACIÓN' || item.label === 'ACCEDER'
                  ? 'text-accent hover:text-white font-bold'
                  : 'text-foreground/80 hover:text-accent'
              }`}
            >
              {item.label}
              <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-accent group-hover:w-full transition-all duration-300"></span>
            </button>
          ))}
        </div>

        {/* CTA Buttons */}
        <div className="hidden lg:flex items-center gap-3">
          {loading && !user ? (
            <div className="w-[84px] h-[34px] rounded-lg bg-white/5 animate-pulse" aria-hidden="true" />
          ) : !user ? (
            <button onClick={() => navigate(getLoginUrl())} className="px-4 py-2 text-xs font-bold uppercase tracking-wider rounded-lg bg-white/10 text-white border border-white/20 hover:bg-white/20 transition-all">
              ACCEDER
            </button>
          ) : null}
          <button onClick={() => navigate('/jania')} className="btn-gold text-sm">CONSULTAR</button>
        </div>

        {/* Mobile Menu Button */}
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="lg:hidden text-foreground hover:text-accent transition-colors"
        >
          {isOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* Mobile Navigation (Optimizado para móviles, tablets y pantallas compactas) */}
      {isOpen && (
        <div className="lg:hidden glass border-t border-white/10 bg-black/95 backdrop-blur-2xl">
          <div className="container py-6 space-y-4">
            {navItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="block text-sm font-semibold uppercase tracking-wider text-foreground/80 hover:text-accent transition-colors py-2 border-b border-white/5"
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
                onClick={() => { navigate(getLoginUrl()); setIsOpen(false); }} 
                className="btn-gold-outline w-full text-xs font-bold uppercase tracking-wider py-3 mt-2"
              >
                ACCEDER AL PANEL
              </button>
            )}
            <button 
              onClick={() => { navigate('/jania'); setIsOpen(false); }} 
              className="btn-gold w-full text-sm mt-2"
            >
              CONSULTAR JANIA
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}
