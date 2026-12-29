import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  pulse: number;
  pulseSpeed: number;
  color: string;
}

interface Spark {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  progress: number;
  speed: number;
  color: string;
  trail: { x: number; y: number }[];
}

interface SparkBurst {
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

interface MatchPulse {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

interface Building {
  x: number;
  w: number;
  h: number;
  kind: 'tower' | 'stepped' | 'house';
  roofX: number;
  roofY: number;
  windows: { rx: number; ry: number; rw: number; rh: number; lit: boolean }[];
}

export default function NetworkBackground() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number>(0);
  const mouseRef = useRef({ x: -1000, y: -1000 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isCoarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;

    let W = window.innerWidth;
    let H = window.innerHeight;
    let isMobile = W < 768 || isCoarsePointer;
    let isOffscreen = false;
    let isDocHidden = document.hidden;
    let isRunning = false;
    let lastFrameTime = 0;

    let cachedBgGrad: CanvasGradient | null = null;
    let cachedVignette: CanvasGradient | null = null;

    // Horizonte arquitectónico inmobiliario simétrico, bien encuadrado y alineado a izquierda y derecha
    // dejando el centro respirar para una lectura limpia del título.
    const buildCity = (w: number, h: number): Building[] => {
      const margin = Math.max(16, w * 0.025);
      const usableW = Math.max(240, w - margin * 2);
      const specs: Array<{ fx: number; fw: number; fh: number; kind: Building['kind'] }> = isMobile
        ? [
            { fx: 0.0, fw: 0.14, fh: 0.19, kind: 'tower' },
            { fx: 0.16, fw: 0.11, fh: 0.11, kind: 'house' },
            { fx: 0.73, fw: 0.11, fh: 0.11, kind: 'house' },
            { fx: 0.86, fw: 0.14, fh: 0.19, kind: 'tower' },
          ]
        : [
            { fx: 0.0, fw: 0.068, fh: 0.24, kind: 'stepped' },
            { fx: 0.076, fw: 0.082, fh: 0.31, kind: 'tower' },
            { fx: 0.168, fw: 0.056, fh: 0.16, kind: 'house' },
            { fx: 0.234, fw: 0.064, fh: 0.21, kind: 'tower' },
            { fx: 0.702, fw: 0.064, fh: 0.21, kind: 'tower' },
            { fx: 0.776, fw: 0.056, fh: 0.16, kind: 'house' },
            { fx: 0.842, fw: 0.082, fh: 0.31, kind: 'tower' },
            { fx: 0.932, fw: 0.068, fh: 0.24, kind: 'stepped' },
          ];

      return specs.map((spec, idx) => {
        const bx = Math.round(margin + usableW * spec.fx);
        const bw = Math.max(32, Math.round(usableW * spec.fw));
        const bh = Math.max(64, Math.round(h * spec.fh));
        const gableH = spec.kind === 'house' ? Math.round(bw * 0.34) : spec.kind === 'stepped' ? 14 : 0;
        const roofX = bx + bw * 0.5;
        const roofY = h - bh - gableH;

        const windows: Building['windows'] = [];
        const cols = spec.kind === 'house' ? 2 : 3;
        const padX = Math.max(7, Math.round(bw * 0.14));
        const gapX = Math.max(5, Math.round(bw * 0.1));
        const winW = Math.max(4, Math.floor((bw - padX * 2 - gapX * (cols - 1)) / cols));
        const winH = spec.kind === 'house' ? Math.max(6, Math.round(winW * 1.1)) : Math.max(4, Math.round(winW * 0.55));
        const rowStep = winH + Math.max(7, Math.round(winH * 1.15));
        const maxRows = Math.max(2, Math.floor((bh - 24) / rowStep));

        for (let r = 0; r < maxRows; r++) {
          const ry = 16 + r * rowStep;
          if (ry + winH > bh - 10) break;
          for (let c = 0; c < cols; c++) {
            const lit = ((idx * 7 + r * 5 + c * 3) % 5) !== 0;
            windows.push({
              rx: padX + c * (winW + gapX),
              ry,
              rw: winW,
              rh: winH,
              lit,
            });
          }
        }

        return { x: bx, w: bw, h: bh, kind: spec.kind, roofX, roofY, windows };
      });
    };

    const rebuildGradients = () => {
      const bgGrad = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H / 2, Math.max(W, H) * 0.85);
      bgGrad.addColorStop(0, '#0a0906');
      bgGrad.addColorStop(0.52, '#060607');
      bgGrad.addColorStop(1, '#020203');
      cachedBgGrad = bgGrad;

      const vignette = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.18, W / 2, H / 2, H * 0.88);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.62)');
      cachedVignette = vignette;
    };

    let buildings = buildCity(W, H);

    const updateDimensions = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      isMobile = W < 768 || isCoarsePointer;
      const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildings = buildCity(W, H);
      rebuildGradients();
    };

    updateDimensions();

    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        updateDimensions();
        renderFrame(1);
      }, 150);
    };
    window.addEventListener('resize', handleResize, { passive: true });

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };
    if (!isMobile) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });
    }

    const NODE_COUNT = isMobile ? 12 : 20;
    const MAX_SPARKS = isMobile ? 8 : 16;
    const TRAIL_MAX = isMobile ? 8 : 14;
    const FRAME_INTERVAL = isMobile ? 24 : 0; // 60 fps nativos en escritorio, ~42 fps fluidos en móvil
    const speedScale = prefersReducedMotion ? 0.6 : 1;
    const CONNECT_DIST = isMobile ? 155 : 210;
    const CONNECT_DIST_SQ = CONNECT_DIST * CONNECT_DIST;

    // Paleta 100 % Oro Real / Champaña (cero tonos naranjas)
    const colors = ['#fcf6ba', '#f5d77f', '#d4af37', '#c9a227'];

    const nodes: Particle[] = [];
    for (let i = 0; i < NODE_COUNT; i++) {
      // Distribución equilibrada evitando aglomeración en el centro del texto
      const x = ((i + 0.5) / NODE_COUNT) * W + (Math.random() - 0.5) * (W * 0.08);
      const y = H * (0.14 + Math.random() * 0.56);
      nodes.push({
        x: Math.max(20, Math.min(W - 20, x)),
        y,
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.25,
        radius: Math.random() * 1.8 + 1.4,
        alpha: Math.random() * 0.42 + 0.35,
        pulse: Math.random() * Math.PI * 2,
        pulseSpeed: 0.02 + Math.random() * 0.015,
        color: colors[i % colors.length],
      });
    }

    const sparks: Spark[] = [];
    const bursts: SparkBurst[] = [];
    const matchPulses: MatchPulse[] = [];

    const spawnSpark = (fromX: number, fromY: number, toX: number, toY: number, initialProgress = 0) => {
      if (sparks.length >= MAX_SPARKS) return;
      sparks.push({
        x: fromX,
        y: fromY,
        targetX: toX,
        targetY: toY,
        progress: initialProgress,
        speed: 0.008 + Math.random() * 0.006,
        color: Math.random() > 0.4 ? '#fcf6ba' : '#d4af37',
        trail: [],
      });
    };

    const spawnMatchSpark = (initialProgress = 0) => {
      // Alterna entre chispas entre propiedades (edificios) y chispas entre nodos de la red
      if (buildings.length >= 2 && Math.random() > 0.45) {
        const a = buildings[Math.floor(Math.random() * buildings.length)];
        const b = buildings[Math.floor(Math.random() * buildings.length)];
        if (a !== b) {
          spawnSpark(a.roofX, a.roofY, b.roofX, b.roofY, initialProgress);
          return;
        }
      }
      if (nodes.length >= 2) {
        const i = Math.floor(Math.random() * nodes.length);
        const j = (i + 2 + Math.floor(Math.random() * Math.max(1, nodes.length - 3))) % nodes.length;
        if (i !== j) {
          spawnSpark(nodes[i].x, nodes[i].y, nodes[j].x, nodes[j].y, initialProgress);
        }
      }
    };

    [0.08, 0.42, 0.72].forEach((p) => spawnMatchSpark(p));

    let sparkAccumulator = 0;

    const drawBuilding = (b: Building) => {
      ctx.save();
      const topY = H - b.h;

      // Relleno arquitectónico sutil oscuro para dar volumen limpio
      ctx.fillStyle = 'rgba(14, 12, 8, 0.78)';
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.42)';
      ctx.lineWidth = 1.1;

      ctx.beginPath();
      if (b.kind === 'house') {
        const gableH = Math.round(b.w * 0.34);
        ctx.moveTo(b.x, H);
        ctx.lineTo(b.x, topY);
        ctx.lineTo(b.x + b.w * 0.5, topY - gableH);
        ctx.lineTo(b.x + b.w, topY);
        ctx.lineTo(b.x + b.w, H);
      } else if (b.kind === 'stepped') {
        const stepW = Math.round(b.w * 0.22);
        ctx.moveTo(b.x, H);
        ctx.lineTo(b.x, topY);
        ctx.lineTo(b.x + stepW, topY);
        ctx.lineTo(b.x + stepW, topY - 14);
        ctx.lineTo(b.x + b.w - stepW, topY - 14);
        ctx.lineTo(b.x + b.w - stepW, topY);
        ctx.lineTo(b.x + b.w, topY);
        ctx.lineTo(b.x + b.w, H);
      } else {
        ctx.moveTo(b.x, H);
        ctx.lineTo(b.x, topY);
        ctx.lineTo(b.x + b.w, topY);
        ctx.lineTo(b.x + b.w, H);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Ventanas cálidas en oro champaña
      for (let i = 0; i < b.windows.length; i++) {
        const win = b.windows[i];
        ctx.fillStyle = win.lit ? 'rgba(245, 215, 127, 0.32)' : 'rgba(212, 175, 55, 0.08)';
        ctx.fillRect(b.x + win.rx, H - b.h + win.ry, win.rw, win.rh);
      }

      // Nodo de conexión inmobiliaria en la cima del edificio/casa
      ctx.fillStyle = 'rgba(212, 175, 55, 0.26)';
      ctx.beginPath();
      ctx.arc(b.roofX, b.roofY, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fcf6ba';
      ctx.beginPath();
      ctx.arc(b.roofX, b.roofY, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const renderFrame = (dt: number) => {
      const step = dt * speedScale;

      if (cachedBgGrad) {
        ctx.fillStyle = cachedBgGrad;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = '#050507';
        ctx.fillRect(0, 0, W, H);
      }

      // Línea sutil de horizonte inmobiliario en la base
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, H - 1);
      ctx.lineTo(W, H - 1);
      ctx.stroke();

      const mx = mouseRef.current.x;
      const my = mouseRef.current.y;
      if (!isMobile && mx > -200 && my > -200) {
        const mouseGlow = ctx.createRadialGradient(mx, my, 0, mx, my, 210);
        mouseGlow.addColorStop(0, 'rgba(212, 175, 55, 0.11)');
        mouseGlow.addColorStop(0.55, 'rgba(212, 175, 55, 0.03)');
        mouseGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = mouseGlow;
        ctx.beginPath();
        ctx.arc(mx, my, 210, 0, Math.PI * 2);
        ctx.fill();
      }

      // Actualizar nodos de red
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.x += n.vx * step;
        n.y += n.vy * step;
        if (n.x < 16 || n.x > W - 16) n.vx *= -1;
        if (n.y < H * 0.08 || n.y > H * 0.76) n.vy *= -1;
        n.pulse += n.pulseSpeed * step;

        if (!isMobile) {
          const dx = n.x - mx;
          const dy = n.y - my;
          const distSq = dx * dx + dy * dy;
          if (distSq > 0 && distSq < 12000) {
            const dist = Math.sqrt(distSq);
            n.vx += (dx / dist) * 0.04 * step;
            n.vy += (dy / dist) * 0.04 * step;
          }
        }
        const speedSq = n.vx * n.vx + n.vy * n.vy;
        if (speedSq > 1.2) {
          n.vx *= 0.94;
          n.vy *= 0.94;
        }
      }

      // Conexiones suaves de red entre nodos
      ctx.lineWidth = 0.75;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < CONNECT_DIST_SQ) {
            const lineAlpha = (1 - Math.sqrt(distSq) / CONNECT_DIST) * 0.34;
            ctx.globalAlpha = lineAlpha;
            ctx.strokeStyle = '#d4af37';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Enlaces sutiles desde los techos de los edificios hacia los nodos cercanos (Red Inmobiliaria)
      const buildingReachSq = (isMobile ? 190 : 250) ** 2;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        for (let j = 0; j < nodes.length; j++) {
          const n = nodes[j];
          const dx = n.x - b.roofX;
          const dy = n.y - b.roofY;
          const distSq = dx * dx + dy * dy;
          if (distSq < buildingReachSq) {
            ctx.globalAlpha = (1 - Math.sqrt(distSq) / Math.sqrt(buildingReachSq)) * 0.28;
            ctx.strokeStyle = '#f5d77f';
            ctx.beginPath();
            ctx.moveTo(b.roofX, b.roofY);
            ctx.lineTo(n.x, n.y);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;

      // Siluetas arquitectónicas limpias y alineadas
      for (let i = 0; i < buildings.length; i++) {
        drawBuilding(buildings[i]);
      }

      // Chispas doradas fugaces (Matches viajando por la red)
      sparkAccumulator += step;
      if (sparkAccumulator >= 48) {
        sparkAccumulator = 0;
        spawnMatchSpark(0);
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.progress += s.speed * step;
        const clamped = Math.min(s.progress, 1);
        const px = s.x + (s.targetX - s.x) * clamped;
        const py = s.y + (s.targetY - s.y) * clamped;
        s.trail.unshift({ x: px, y: py });
        if (s.trail.length > TRAIL_MAX) s.trail.pop();

        ctx.fillStyle = s.color;
        for (let ti = 0; ti < s.trail.length; ti++) {
          const pt = s.trail[ti];
          const fade = 1 - ti / s.trail.length;
          ctx.globalAlpha = fade * 0.2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, fade * 4.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = fade * 0.78;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, fade * 2.1, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = 0.4;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 2, 0, Math.PI * 2);
        ctx.fill();

        if (s.progress >= 1) {
          bursts.push({
            x: s.targetX,
            y: s.targetY,
            color: s.color,
            life: 0,
            maxLife: 18,
          });
          if (matchPulses.length < 2) {
            matchPulses.push({
              x: Math.max(48, Math.min(W - 48, s.targetX)),
              y: Math.max(84, Math.min(H - 36, s.targetY)),
              life: 0,
              maxLife: 84,
            });
          }
          sparks.splice(i, 1);
        }
      }

      // Destellos radiales suaves al completarse una conexión/match
      for (let i = bursts.length - 1; i >= 0; i--) {
        const burst = bursts[i];
        burst.life += step;
        const p = Math.min(burst.life / burst.maxLife, 1);
        const alpha = (1 - p) * 0.6;
        const innerR = 3 + p * 7;
        const outerR = 9 + p * 15;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = burst.color;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let ray = 0; ray < 6; ray++) {
          const angle = (Math.PI * 2 * ray) / 6;
          ctx.moveTo(burst.x + Math.cos(angle) * innerR, burst.y + Math.sin(angle) * innerR);
          ctx.lineTo(burst.x + Math.cos(angle) * outerR, burst.y + Math.sin(angle) * outerR);
        }
        ctx.stroke();
        if (burst.life >= burst.maxLife) {
          bursts.splice(i, 1);
        }
      }
      ctx.globalAlpha = 1;

      // Micro-píldora sutil "MATCH" al completarse una conexión en la red
      for (let i = matchPulses.length - 1; i >= 0; i--) {
        const mp = matchPulses[i];
        mp.life += step;
        const p = Math.min(mp.life / mp.maxLife, 1);
        const fadeIn = Math.min(1, p / 0.18);
        const fadeOut = p > 0.62 ? Math.max(0, 1 - (p - 0.62) / 0.38) : 1;
        const alpha = fadeIn * fadeOut * 0.92;
        const floatY = mp.y - p * 14;
        const pillW = 54;
        const pillH = 20;
        const rx = mp.x - pillW / 2;
        const ry = floatY - pillH / 2 - 12;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(8, 8, 12, 0.78)';
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(rx, ry, pillW, pillH, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fcf6ba';
        ctx.font = '700 10px "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MATCH', mp.x, ry + pillH / 2 + 0.5);
        ctx.restore();

        if (mp.life >= mp.maxLife) {
          matchPulses.splice(i, 1);
        }
      }

      // Nodos dorados minimalistas (sin etiquetas flotantes que tapen el contenido)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pulseFactor = 1 + Math.sin(n.pulse) * 0.2;
        const r = n.radius * pulseFactor;

        ctx.globalAlpha = n.alpha * 0.2;
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.92;
        ctx.fillStyle = '#fcf6ba';
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Viñeta final cacheada para máximo contraste del texto
      if (cachedVignette) {
        ctx.fillStyle = cachedVignette;
        ctx.fillRect(0, 0, W, H);
      }
    };

    const tick = (now: number) => {
      if (!isRunning) return;
      if (FRAME_INTERVAL === 0 || now - lastFrameTime >= FRAME_INTERVAL) {
        const elapsed = now - lastFrameTime;
        const dt = lastFrameTime > 0 ? Math.min(Math.max(elapsed / 16.667, 0.5), 2.2) : 1;
        lastFrameTime = now;
        renderFrame(dt);
      }
      animFrameRef.current = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      isRunning = false;
      cancelAnimationFrame(animFrameRef.current);
    };

    const startLoop = () => {
      if (isOffscreen || isDocHidden || isRunning) return;
      isRunning = true;
      lastFrameTime = performance.now();
      animFrameRef.current = requestAnimationFrame(tick);
    };

    renderFrame(1);
    startLoop();

    const handleVisibilityChange = () => {
      isDocHidden = document.hidden;
      if (isDocHidden) stopLoop();
      else startLoop();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handleContentVisibility = (event: Event) => {
      const skipped = Boolean((event as any).skipped);
      isOffscreen = skipped;
      if (skipped) stopLoop();
      else startLoop();
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          isOffscreen = !visible;
          if (!visible) stopLoop();
          else startLoop();
        },
        { threshold: 0, rootMargin: '120px' },
      );
      observer.observe(container);
    }
    container.addEventListener('contentvisibilityautostatechange', handleContentVisibility);

    return () => {
      stopLoop();
      if (resizeTimer) window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      container.removeEventListener('contentvisibilityautostatechange', handleContentVisibility);
      observer?.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="network-background-canvas fixed inset-0 w-screen h-screen pointer-events-none"
      style={{ zIndex: 0 }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
