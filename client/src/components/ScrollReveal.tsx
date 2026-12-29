import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface ScrollRevealProps {
  children: React.ReactNode;
  delay?: number;
  direction?: 'up' | 'down' | 'left' | 'right' | 'none';
  distance?: number;
  duration?: number;
  className?: string;
}

/**
 * SCROLL REVEAL COMPONENT
 * Mantiene animaciones suaves y elegantes incluso con prefers-reduced-motion activo,
 * y evita desplazamientos laterales en móvil/tablet (< 1024px) para 0px de overflow horizontal.
 */
export const ScrollReveal: React.FC<ScrollRevealProps> = ({ 
  children, 
  delay = 0, 
  direction = 'up', 
  distance = 28,
  duration = 0.65,
  className = "" 
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const isHorizontal = direction === 'left' || direction === 'right';
  const useReduced = Boolean(prefersReducedMotion);
  const safeDuration = useReduced ? Math.min(duration, 0.45) : duration;
  const safeDelay = useReduced ? Math.min(delay, 0.15) : delay;

  const initialX = !useReduced && isDesktop && isHorizontal
    ? (direction === 'left' ? -Math.min(distance, 18) : Math.min(distance, 18))
    : 0;

  const initialY = useReduced
    ? 14
    : isHorizontal
      ? (isDesktop ? 0 : 20)
      : direction === 'up'
        ? Math.min(distance, 28)
        : direction === 'down'
          ? -Math.min(distance, 24)
          : 0;

  const variants = {
    hidden: {
      opacity: 0,
      x: initialX,
      y: initialY,
    },
    visible: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: {
        duration: safeDuration,
        delay: safeDelay,
        ease: [0.21, 0.47, 0.32, 0.98] as const,
      },
    },
  };

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.08 }}
      variants={variants}
      className={className}
    >
      {children}
    </motion.div>
  );
};
