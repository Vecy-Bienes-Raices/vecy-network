// @ts-nocheck
'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowUp } from 'lucide-react';
import { useLocation } from 'wouter';
import { isStrictNeutralFichaRoute } from '../../../shared/whitelabel';

export default function FloatingScrollToTop() {
  const [isVisible, setIsVisible] = useState(false);
  const [location] = useLocation();
  const currentSearch = typeof window !== 'undefined' ? window.location.search : '';
  const isNeutralFicha = isStrictNeutralFichaRoute(location, currentSearch);

  useEffect(() => {
    const handleScroll = () => {
      const mainEl = document.querySelector('main');
      const mainScroll = mainEl ? mainEl.scrollTop : 0;
      const windowScroll = window.scrollY || document.documentElement.scrollTop || 0;
      
      // Mostrar la flecha si el usuario ha bajado más de 250px
      setIsVisible(windowScroll > 250 || mainScroll > 250);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.addEventListener('scroll', handleScroll, { passive: true });
    }

    // Comprobación inicial
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (mainEl) {
        mainEl.removeEventListener('scroll', handleScroll);
      }
    };
  }, [location]);

  // Si estamos en la consola de chat completa o en ficha marca blanca neutra, ocultar botón dorado global
  if (location === '/jania' || isNeutralFicha) return null;

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.button
          initial={{ opacity: 0, scale: 0.5, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.5, y: 20 }}
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          onClick={scrollToTop}
          className="fixed bottom-6 left-6 md:bottom-8 md:left-8 w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center z-40 bg-[linear-gradient(135deg,#fcf6ba_0%,#ebd074_28%,#d4af37_64%,#b68923_100%)] hover:bg-[linear-gradient(135deg,#fff9d6_0%,#f5da7c_30%,#e0b842_68%,#c4962c_100%)] text-[#120e03] border border-[#fcf6ba]/65 shadow-[0_6px_20px_rgba(0,0,0,0.55),0_2px_10px_rgba(212,175,55,0.4),inset_0_1px_0_rgba(255,255,255,0.65)] hover:shadow-[0_8px_28px_rgba(212,175,55,0.65),inset_0_1px_0_rgba(255,255,255,0.85)] cursor-pointer group transition-all"
          title="Volver arriba"
        >
          <ArrowUp className="w-6 h-6 sm:w-6.5 sm:h-6.5 text-[#120e03] stroke-[3] group-hover:-translate-y-1 transition-transform" />
          
          {/* Tooltip elegante */}
          <div className="absolute -top-10 left-0 bg-black/85 backdrop-blur-md border border-primary/30 px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow-xl">
            <span className="text-[10px] font-bold text-primary uppercase tracking-widest whitespace-nowrap">Volver Arriba</span>
          </div>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
