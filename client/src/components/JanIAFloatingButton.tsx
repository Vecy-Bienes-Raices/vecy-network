// @ts-nocheck
'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLocation } from 'wouter';
import { X } from 'lucide-react';
import { JANIA_AVATAR_URL } from '@/const';
import { isWhiteLabelOrCleanRoute } from '../../../shared/whitelabel';

const HINT_MESSAGES = [
  '👋 Hola, soy JanIA, la IA de VECY ✨',
  '🤔⁉️ ¿Tienes preguntas? Dime y te ayudo 💡',
  '¿Te perdiste o tienes dudas? Pregúntame',
];
const SESSION_DISMISS_KEY = 'vecy_jania_hint_dismissed';

export default function JanIAFloatingButton() {
  const [location, navigate] = useLocation();
  const currentSearch = typeof window !== 'undefined' ? window.location.search : '';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const isSuppressedRoute =
    location === '/jania' || isWhiteLabelOrCleanRoute(location, currentSearch, currentHost);

  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(SESSION_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [isVisible, setIsVisible] = useState(false);
  const [cycleCount, setCycleCount] = useState(0);
  const [typedChars, setTypedChars] = useState(0);

  const currentMessage = HINT_MESSAGES[cycleCount % HINT_MESSAGES.length];
  const currentChars = Array.from(currentMessage);

  useEffect(() => {
    if (isSuppressedRoute || dismissed) {
      setIsVisible(false);
      return;
    }

    let cancelled = false;
    let typeInterval: number | undefined;
    let holdTimer: number | undefined;
    let nextCycleTimer: number | undefined;

    const initialDelay = cycleCount === 0 ? 800 : 0;
    const totalChars = Array.from(HINT_MESSAGES[cycleCount % HINT_MESSAGES.length]).length;

    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      setTypedChars(0);
      setIsVisible(true);

      let count = 0;
      typeInterval = window.setInterval(() => {
        if (cancelled) return;
        count += 1;
        setTypedChars(count);

        if (count >= totalChars) {
          if (typeInterval) window.clearInterval(typeInterval);
          holdTimer = window.setTimeout(() => {
            if (cancelled) return;
            setIsVisible(false);

            nextCycleTimer = window.setTimeout(() => {
              if (cancelled) return;
              setCycleCount((prev) => prev + 1);
            }, 1600);
          }, 4200);
        }
      }, 42);
    }, initialDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (typeInterval) window.clearInterval(typeInterval);
      if (holdTimer) window.clearTimeout(holdTimer);
      if (nextCycleTimer) window.clearTimeout(nextCycleTimer);
    };
  }, [isSuppressedRoute, dismissed, cycleCount]);

  // No mostrar el botón si estamos en la consola o en fichas/portales marca blanca o limpios
  if (isSuppressedRoute) {
    return null;
  }

  const visibleText = currentChars.slice(0, typedChars).join('');
  const isTypingDone = typedChars >= currentChars.length;

  const handleDismissHint = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissed(true);
    setIsVisible(false);
    try {
      window.sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
  };

  return (
    <div className="fixed bottom-6 right-6 md:bottom-8 md:right-8 z-40 flex items-center gap-2.5 sm:gap-3">
      <AnimatePresence>
        {isVisible && !dismissed && (
          <motion.div
            initial={{ opacity: 0, x: 14, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 10, scale: 0.96 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="relative inline-flex items-center gap-2 min-h-[36px] rounded-2xl bg-[#0a0a0a]/95 backdrop-blur-md border border-[#bf953f]/45 px-3 py-2 sm:px-3.5 sm:py-2 shadow-[0_8px_28px_rgba(0,0,0,0.75),0_0_20px_rgba(191,149,63,0.18)] max-w-[235px] sm:max-w-none"
          >
            <button
              type="button"
              onClick={() => navigate('/jania')}
              className="text-left text-[11px] sm:text-xs leading-snug text-zinc-100 hover:text-[#fcf6ba] transition-colors cursor-pointer sm:whitespace-nowrap"
            >
              <span>
                {visibleText}
                {!isTypingDone ? (
                  <span
                    aria-hidden="true"
                    className="jania-type-caret inline-block w-[1.5px] h-3.5 bg-[#d4af37] align-middle ml-0.5"
                  />
                ) : (
                  <>
                    {' '}
                    <span
                      aria-hidden="true"
                      className="jania-hand-pointer inline-block align-middle text-sm sm:text-base"
                    >
                      👉
                    </span>
                  </>
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDismissHint}
              aria-label="Ocultar aviso de JanIA"
              title="Ocultar aviso"
              className="w-5 h-5 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>

            {/* Punta del globo señalando al widget de JanIA */}
            <span
              aria-hidden="true"
              className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-[#0a0a0a] border-t border-r border-[#bf953f]/45"
            />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.92 }}
        onClick={() => navigate('/jania')}
        className="relative w-[60px] h-[60px] sm:w-[68px] sm:h-[68px] rounded-full p-0.5 flex items-center justify-center flex-shrink-0 glow-gold pulse-glow overflow-hidden shadow-2xl bg-gradient-to-b from-[#1c1c22] via-[#0a0a0f] to-black border-2 border-[#d4af37] group cursor-pointer"
        title="¿Te perdiste? Pregúntale a JanIA"
        aria-label="¿Te perdiste? Pregúntale a JanIA"
      >
        <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-black/40">
          <img
            src={JANIA_AVATAR_URL}
            alt="JanIA"
            className="w-full h-full object-cover object-top scale-[1.24] origin-[50%_6%] group-hover:scale-[1.3] transition-transform duration-300"
            loading="eager"
            decoding="async"
          />
        </div>
        {/* Tooltip de respaldo cuando la burbuja esté oculta */}
        {(!isVisible || dismissed) && (
          <div className="absolute -top-10 right-0 bg-black/90 backdrop-blur-md border border-[#bf953f]/40 px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow-xl">
            <span className="text-[10px] font-bold text-[#d4af37] uppercase tracking-widest whitespace-nowrap">
              ¿Dudas? JanIA te guía
            </span>
          </div>
        )}
      </motion.button>
    </div>
  );
}
