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
  label?: string;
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

interface Building {
  x: number;
  w: number;
  h: number;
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

    const buildCity = (w: number, h: number): Building[] => {
      const specs = [
        { x: w * 0.02, w: 50, h: h * 0.2 },
        { x: w * 0.12, w: 70, h: h * 0.3 },
        { x: w * 0.22, w: 40, h: h * 0.18 },
        { x: w * 0.35, w: 60, h: h * 0.25 },
        { x: w * 0.62, w: 55, h: h * 0.22 },
        { x: w * 0.75, w: 80, h: h * 0.32 },
        { x: w * 0.85, w: 45, h: h * 0.19 },
        { x: w * 0.92, w: 65, h: h * 0.27 },
      ];
      return specs.map((b) => {
        const winCols = 3;
        const winRows = Math.floor(b.h / 18);
        const winW = (b.w - 10) / (winCols * 2 + 1);
        const winH = winW * 0.7;
        const windows: Building['windows'] = [];
        for (let r = 0; r < winRows; r++) {
          for (let c = 0; c < winCols; c++) {
            const ry = 12 + r * (winH + 6);
            if (ry >= b.h) break;
            windows.push({
              rx: 5 + c * (winW * 2 + 2),
              ry,
              rw: winW,
              rh: winH,
              lit: Math.random() > 0.28,
            });
          }
        }
        return { ...b, windows };
      });
    };

    let buildings = buildCity(W, H);

    const updateDimensions = () => {
      W = container.clientWidth || window.innerWidth;
      H = container.clientHeight || window.innerHeight;
      isMobile = W < 768 || isCoarsePointer;
      const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildings = buildCity(W, H);
    };

    updateDimensions();

    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        updateDimensions();
        renderFrame();
      }, 150);
    };
    window.addEventListener('resize', handleResize, { passive: true });

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };
    if (!isMobile && !prefersReducedMotion) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });
    }

    const NODE_COUNT = isMobile ? 14 : 24;
    const MAX_SPARKS = isMobile ? 8 : 16;
    const FRAME_INTERVAL = prefersReducedMotion ? 55 : isMobile ? 40 : 33; // ~25 fps móvil, ~30 fps escritorio, modo suave si prefers-reduced-motion
    const speedScale = prefersReducedMotion ? 0.45 : 1;
    const CONNECT_DIST = isMobile ? 140 : 175;
    const CONNECT_DIST_SQ = CONNECT_DIST * CONNECT_DIST;

    const colors = ['#f59e0b', '#d97706', '#b45309', '#fcd34d', '#fbbf24'];
    const labels = ['AGENTE', 'PROPIEDAD', 'CLIENTE', 'INVERSIÓN', 'CONTRATO', 'ARRIENDO', 'VENTA'];

    const nodes: Particle[] = [];
    for (let i = 0; i < NODE_COUNT; i++) {
      nodes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        radius: Math.random() * 2.8 + 1.4,
        alpha: Math.random() * 0.55 + 0.3,
        pulse: Math.random() * Math.PI * 2,
        pulseSpeed: 0.02 + Math.random() * 0.02,
        color: colors[Math.floor(Math.random() * colors.length)],
        label: !isMobile && Math.random() > 0.65 ? labels[Math.floor(Math.random() * labels.length)] : undefined,
      });
    }

    const sparks: Spark[] = [];
    const spawnSpark = (fromIdx: number, toIdx: number) => {
      if (sparks.length >= MAX_SPARKS) return;
      const from = nodes[fromIdx];
      const to = nodes[toIdx];
      sparks.push({
        x: from.x,
        y: from.y,
        targetX: to.x,
        targetY: to.y,
        progress: 0,
        speed: 0.008 + Math.random() * 0.007,
        color: Math.random() > 0.5 ? '#fcd34d' : '#f59e0b',
        trail: [],
      });
    };

    let sparkTimer = 0;

    const drawBuilding = (b: Building, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(b.x, H);
      ctx.lineTo(b.x, H - b.h);
      ctx.lineTo(b.x + b.w / 3, H - b.h - b.h * 0.15);
      ctx.lineTo(b.x + b.w * 0.67, H - b.h);
      ctx.lineTo(b.x + b.w, H - b.h);
      ctx.lineTo(b.x + b.w, H);
      ctx.stroke();

      ctx.fillStyle = '#fcd34d';
      for (let i = 0; i < b.windows.length; i++) {
        const win = b.windows[i];
        ctx.globalAlpha = alpha * (win.lit ? 0.68 : 0.12);
        ctx.fillRect(b.x + win.rx, H - win.ry, win.rw, win.rh);
      }
      ctx.restore();
    };

    const renderFrame = () => {
      // Fondo radial oscuro limpio
      const bgGrad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.8);
      bgGrad.addColorStop(0, '#0a0500');
      bgGrad.addColorStop(0.5, '#050300');
      bgGrad.addColorStop(1, '#000000');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Rejilla sutil
      ctx.globalAlpha = 0.04;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 0.5;
      const gridSize = isMobile ? 80 : 60;
      ctx.beginPath();
      for (let gx = 0; gx < W; gx += gridSize) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
      }
      for (let gy = 0; gy < H; gy += gridSize) {
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Siluetas de edificios (ventanas pre-calculadas sin Math.random por frame)
      for (let i = 0; i < buildings.length; i++) {
        drawBuilding(buildings[i], 0.4);
      }

      const mx = mouseRef.current.x;
      const my = mouseRef.current.y;
      if (!isMobile && mx > -200 && my > -200) {
        const mouseGlow = ctx.createRadialGradient(mx, my, 0, mx, my, 240);
        mouseGlow.addColorStop(0, 'rgba(245,158,11,0.12)');
        mouseGlow.addColorStop(0.5, 'rgba(180,83,9,0.05)');
        mouseGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mouseGlow;
        ctx.beginPath();
        ctx.arc(mx, my, 240, 0, Math.PI * 2);
        ctx.fill();
      }

      // Actualizar nodos (siempre vivos; velocidad suave si prefers-reduced-motion)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.x += n.vx * speedScale;
        n.y += n.vy * speedScale;
        if (n.x < 0 || n.x > W) n.vx *= -1;
        if (n.y < 0 || n.y > H) n.vy *= -1;
        n.pulse += n.pulseSpeed * speedScale;

        if (!isMobile && !prefersReducedMotion) {
          const dx = n.x - mx;
          const dy = n.y - my;
          const distSq = dx * dx + dy * dy;
          if (distSq > 0 && distSq < 14400) {
            const dist = Math.sqrt(distSq);
            n.vx += (dx / dist) * 0.06;
            n.vy += (dy / dist) * 0.06;
          }
        }
        const speedSq = n.vx * n.vx + n.vy * n.vy;
        if (speedSq > 2.25) {
          n.vx *= 0.94;
          n.vy *= 0.94;
        }
      }

      // Conexiones
      ctx.lineWidth = 0.8;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < CONNECT_DIST_SQ) {
            const lineAlpha = (1 - Math.sqrt(distSq) / CONNECT_DIST) * 0.5;
            ctx.globalAlpha = lineAlpha;
            ctx.strokeStyle = a.color;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;

      // Chispas ligeras (sin shadowBlur de software)
      if (!prefersReducedMotion) {
        sparkTimer++;
        if (sparkTimer % 45 === 0) {
          const i = Math.floor(Math.random() * nodes.length);
          const j = Math.floor(Math.random() * nodes.length);
          if (i !== j) spawnSpark(i, j);
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.progress += s.speed;
          const px = s.x + (s.targetX - s.x) * s.progress;
          const py = s.y + (s.targetY - s.y) * s.progress;
          s.trail.unshift({ x: px, y: py });
          if (s.trail.length > 10) s.trail.pop();

          ctx.fillStyle = s.color;
          for (let ti = 0; ti < s.trail.length; ti++) {
            const pt = s.trail[ti];
            ctx.globalAlpha = (1 - ti / s.trail.length) * 0.7;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, (1 - ti / s.trail.length) * 2.4, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(px, py, 2, 0, Math.PI * 2);
          ctx.fill();

          if (s.progress >= 1) {
            sparks.splice(i, 1);
          }
        }
      }

      // Nodos (halos suaves con alpha en vez de shadowBlur)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pulseFactor = 1 + Math.sin(n.pulse) * 0.25;
        const r = n.radius * pulseFactor;

        ctx.globalAlpha = n.alpha * 0.22;
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 3.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff8dc';
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (n.label && r > 2.4) {
          ctx.globalAlpha = n.alpha * 0.6;
          ctx.fillStyle = '#fcd34d';
          ctx.font = `bold ${Math.floor(r * 3)}px "Inter", monospace`;
          ctx.textAlign = 'center';
          ctx.fillText(n.label, n.x, n.y - r * 3 - 4);
        }
      }
      ctx.globalAlpha = 1;

      // Viñeta final
      const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.85);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.68)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, W, H);
    };

    const tick = (now: number) => {
      if (!isRunning) return;
      if (now - lastFrameTime >= FRAME_INTERVAL) {
        lastFrameTime = now;
        renderFrame();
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

    // Primer frame inmediato
    renderFrame();
    startLoop();

    const handleVisibilityChange = () => {
      isDocHidden = document.hidden;
      if (isDocHidden) stopLoop();
      else startLoop();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Pausa solo cuando el Hero sale de pantalla usando IntersectionObserver (evita congelar el canvas con content-visibility en Brave/Chromium)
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
      className="network-background-canvas absolute inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 0 }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
