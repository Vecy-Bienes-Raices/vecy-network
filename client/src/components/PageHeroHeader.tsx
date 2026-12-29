import React from 'react';
import { ScrollReveal } from '@/components/ScrollReveal';

interface PageHeroHeaderProps {
  eyebrow: string;
  titleTop: string;
  titleBottom: string;
  subtitle: React.ReactNode;
  subline?: string;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Cabecera Hero unificada de VECY Bienes Raíces.
 * Garantiza simetría matemática exacta (proporción 2:1 entre título blanco y dorado,
 * doble rayita centrada y 2 líneas limpias) en todas las páginas y resoluciones.
 */
export function PageHeroHeader({
  eyebrow,
  titleTop,
  titleBottom,
  subtitle,
  subline,
  className = '',
  children,
}: PageHeroHeaderProps) {
  return (
    <section
      className={`relative pt-28 sm:pt-36 pb-12 sm:pb-16 border-b border-white/10 bg-gradient-to-b from-black/45 via-transparent to-black/25 overflow-x-clip ${className}`}
    >
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[min(650px,100vw)] h-[320px] bg-primary/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="container relative z-10 text-center max-w-6xl mx-auto px-4">
        <ScrollReveal delay={0.08}>
          <div className="flex items-center justify-center gap-3 mb-6">
            <div className="h-px w-8 sm:w-12 bg-primary/40 hidden sm:block shrink-0" />
            <span className="vecy-accent-tag">{eyebrow}</span>
            <div className="h-px w-8 sm:w-12 bg-primary/40 hidden sm:block shrink-0" />
          </div>

          <h1 className="flex flex-col items-center mb-6">
            <span
              data-hero-line="top"
              className="font-['Audiowide'] text-white text-[clamp(2rem,5.4vw,5.5rem)] tracking-[0.06em] sm:tracking-[0.14em] uppercase leading-none drop-shadow-[0_4px_30px_rgba(255,255,255,0.2)]"
            >
              {titleTop}
            </span>
            <span
              data-hero-line="bottom"
              className="font-['Audiowide'] text-gradient-gold text-[clamp(1.1rem,2.7vw,2.75rem)] tracking-[0.14em] sm:tracking-[0.22em] uppercase leading-tight mt-3"
            >
              {titleBottom}
            </span>
          </h1>

          <p className="vecy-subtitle max-w-2xl mx-auto mb-8 text-base sm:text-xl leading-relaxed text-zinc-300">
            {subtitle}
            {subline && (
              <span className="text-white font-bold block mt-3 uppercase tracking-widest text-xs sm:text-sm">
                {subline}
              </span>
            )}
          </p>

          {children}
        </ScrollReveal>
      </div>
    </section>
  );
}
