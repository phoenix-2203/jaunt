"use client";

import { useEffect, useRef } from "react";

/*
 * The hero's signature visual: departure routes. Light leaves the left edge in ZEC amber and turns
 * paid green as it reaches the right. The SVG lines are the static picture (server-rendered, kept
 * under reduced motion); the canvas only adds the moving lights on top.
 */

const W = 1000;
const H = 600;

type Route = [number, number, number, number, number, number, number, number];

// Deterministic so the server and the browser draw the same lines.
function makeRoutes(): Route[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: Route[] = [];
  for (let i = 0; i < 16; i++) {
    const y0 = 40 + (i / 15) * 520 + (rnd() - 0.5) * 40;
    const y1 = 90 + rnd() * 420;
    out.push([-20, y0, 320 + rnd() * 120, y0 + (rnd() - 0.5) * 260, 620 + rnd() * 120, y1 + (rnd() - 0.5) * 260, W + 20, y1]);
  }
  return out;
}
const ROUTES = makeRoutes();

function at(r: Route, t: number): [number, number] {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * r[0] + b * r[2] + c * r[4] + d * r[6], a * r[1] + b * r[3] + c * r[5] + d * r[7]];
}

function hexToRgb(hex: string): [number, number, number] {
  const m = hex.trim().match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
}

export function RouteField() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    let from: [number, number, number] = [239, 168, 16];
    let to: [number, number, number] = [15, 186, 87];
    const readColours = () => {
      const cs = getComputedStyle(cv);
      from = hexToRgb(cs.getPropertyValue("--zec"));
      to = hexToRgb(cs.getPropertyValue("--paid"));
    };
    readColours();
    const themeWatch = new MutationObserver(readColours);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    const lights = ROUTES.map((_, i) => ({ route: i, t: Math.random(), speed: 0.0007 + Math.random() * 0.0009 }));
    let raf = 0;
    let visible = true;
    let last = performance.now();

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);

    const draw = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      const sx = cv.width / W, sy = cv.height / H;
      const lw = Math.max(1.5, cv.width / 700);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.lineCap = "round";
      for (const l of lights) {
        l.t += l.speed * (dt / 16);
        if (l.t > 1.15) {
          l.t = -0.15;
          l.speed = 0.0007 + Math.random() * 0.0009;
        }
        const r = ROUTES[l.route];
        const tail = 0.14;
        const steps = 14;
        for (let k = 0; k < steps; k++) {
          const t0 = l.t - tail + (tail * k) / steps;
          const t1 = l.t - tail + (tail * (k + 1)) / steps;
          if (t1 < 0 || t0 > 1) continue;
          const [x0, y0] = at(r, Math.max(0, t0));
          const [x1, y1] = at(r, Math.min(1, t1));
          const mix = Math.min(1, Math.max(0, t1));
          const c = from.map((v, j) => Math.round(v + (to[j] - v) * mix));
          ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${((k + 1) / steps) * 0.9})`;
          ctx.lineWidth = lw * (0.4 + (0.6 * (k + 1)) / steps);
          ctx.beginPath();
          ctx.moveTo(x0 * sx, y0 * sy);
          ctx.lineTo(x1 * sx, y1 * sy);
          ctx.stroke();
        }
        if (l.t > 0 && l.t < 1) {
          const [hx, hy] = at(r, l.t);
          const c = from.map((v, j) => Math.round(v + (to[j] - v) * l.t));
          const g = ctx.createRadialGradient(hx * sx, hy * sy, 0, hx * sx, hy * sy, lw * 6);
          g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},0.9)`);
          g.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(hx * sx, hy * sy, lw * 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (visible) raf = requestAnimationFrame(draw);
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && !document.hidden;
      cancelAnimationFrame(raf);
      if (visible) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    });
    io.observe(cv);
    const onVis = () => {
      visible = !document.hidden;
      cancelAnimationFrame(raf);
      if (visible) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    cv.classList.add("on");

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      themeWatch.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <div className="route-field" aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {ROUTES.map((r, i) => (
          <path key={i} d={`M${r[0]} ${r[1]} C${r[2]} ${r[3]} ${r[4]} ${r[5]} ${r[6]} ${r[7]}`} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <canvas ref={canvas} />
    </div>
  );
}
