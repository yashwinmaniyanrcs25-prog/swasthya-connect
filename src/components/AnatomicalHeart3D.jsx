import React, { useEffect, useRef } from "react";
import "./AnatomicalHeart3D.css";

// Anatomical heart stroke paths (420x460 coordinate space)
const HEART_PATHS = [
  // Superior Vena Cava
  { d: "M132 82 L132 164 C132 174 128 182 122 190", w: 2.2, tone: "#bdbdbd" },
  { d: "M164 82 L164 156", w: 2.2, tone: "#bdbdbd" },
  // Inferior Vena Cava
  { d: "M148 336 L146 376 C154 380 168 380 176 374 L176 344", w: 1.8, tone: "#8a8a8a" },
  // Ascending Aorta & Arch
  { d: "M180 182 C174 134 182 78 226 70 C268 64 290 96 286 146 L284 166", w: 2.5, tone: "#f5f5f5" },
  { d: "M206 178 C202 142 206 108 226 104 C248 100 258 122 256 154", w: 2.1, tone: "#d4d4d4" },
  // Supra-aortic branches
  { d: "M196 80 L192 48 M212 72 L210 48 M192 48 C198 45 206 45 210 48", w: 1.8, tone: "#bdbdbd" },
  { d: "M226 70 L228 40 M242 70 L242 40 M228 40 C233 38 238 38 242 40", w: 1.8, tone: "#bdbdbd" },
  { d: "M254 78 L266 50 M268 88 L278 56 M266 50 C271 49 276 52 278 56", w: 1.8, tone: "#bdbdbd" },
  // Pulmonary Trunk & Artery
  { d: "M214 218 C210 176 222 138 256 128 C280 122 308 128 324 138", w: 2.3, tone: "#f5f5f5" },
  { d: "M244 222 C240 194 244 172 260 164 C276 156 298 158 318 166", w: 2.0, tone: "#bdbdbd" },
  // Right Atrium & Auricle
  { d: "M122 190 C96 218 96 266 124 298", w: 2.5, tone: "#f5f5f5" },
  { d: "M132 194 C150 186 168 192 178 206", w: 1.8, tone: "#8a8a8a" },
  // Left Auricle
  { d: "M282 174 C306 182 320 206 310 230", w: 2.1, tone: "#d4d4d4" },
  // Primary Ventricular Silhouette
  { d: "M124 242 C108 294 128 364 186 400 C224 424 266 436 294 426 C330 392 342 316 322 260 C310 232 284 214 252 212", w: 2.8, tone: "#f5f5f5" },
  // Atrioventricular Contour
  { d: "M124 242 C142 220 176 212 214 218", w: 2.0, tone: "#bdbdbd" },
  // Interventricular Sulcus & Coronary Branches
  { d: "M216 222 C220 272 234 334 268 408", w: 2.1, tone: "#d4d4d4" },
  { d: "M224 266 C248 282 268 302 284 330", w: 1.7, tone: "#8a8a8a" },
  { d: "M234 314 C256 328 274 348 288 372", w: 1.6, tone: "#8a8a8a" },
  { d: "M220 292 C196 308 178 328 166 352", w: 1.7, tone: "#8a8a8a" },
  { d: "M226 228 C260 232 292 246 316 266", w: 1.7, tone: "#8a8a8a" },
  { d: "M158 228 C142 260 138 296 146 332", w: 1.6, tone: "#8a8a8a" },
];

const MONO_PALETTE = ["#f5f5f5", "#e2e2e2", "#bdbdbd", "#969696"];

function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

function easeOutQuart(t) {
  return 1 - Math.pow(1 - t, 4);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Deterministic pseudo-random generator so particle scatter & sizes
 * are organic yet consistent across mounts without per-frame allocations.
 */
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildHeartParticles() {
  const width = 420;
  const height = 460;
  const offscreen = document.createElement("canvas");
  offscreen.width = width;
  offscreen.height = height;
  const octx = offscreen.getContext("2d");
  if (!octx) return [];

  octx.clearRect(0, 0, width, height);
  octx.lineCap = "round";
  octx.lineJoin = "round";

  for (const seg of HEART_PATHS) {
    const p = new Path2D(seg.d);
    octx.strokeStyle = seg.tone;
    octx.lineWidth = seg.w;
    octx.stroke(p);
  }

  // Subtle vessel lumen ellipses
  octx.strokeStyle = "#8a8a8a";
  octx.lineWidth = 1.6;
  octx.beginPath();
  octx.ellipse(148, 82, 16, 4.5, 0, 0, Math.PI * 2);
  octx.stroke();

  octx.beginPath();
  octx.ellipse(321, 152, 5.5, 14, (14 * Math.PI) / 180, 0, Math.PI * 2);
  octx.stroke();

  const img = octx.getImageData(0, 0, width, height).data;
  const particles = [];
  const rand = seededRandom(20261214);
  const cx = 212;
  const cy = 240;
  const step = 3;

  for (let y = 24; y < height - 16; y += step) {
    for (let x = 64; x < width - 50; x += step) {
      const idx = (y * width + x) * 4;
      const alpha = img[idx + 3];
      if (alpha < 45) continue;

      const rVal = img[idx];
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const baseAngle = Math.atan2(dy, dx);
      const angle = baseAngle + (rand() - 0.5) * 1.15;
      const scatterDist = 26 + rand() * 72 + dist * 0.14;

      const sx = Math.max(18, Math.min(width - 18, x + Math.cos(angle) * scatterDist));
      const sy = Math.max(18, Math.min(height - 18, y + Math.sin(angle) * scatterDist));

      // Tone weighted by sampled stroke brightness
      const toneIndex =
        rVal > 225 ? 0 : rVal > 185 ? 1 : rVal > 145 ? 2 : 3;

      particles.push({
        tx: x,
        ty: y,
        sx,
        sy,
        size: rand() > 0.72 ? 2.2 : rand() > 0.3 ? 1.7 : 1.3,
        color: MONO_PALETTE[toneIndex],
        baseAlpha: 0.52 + (alpha / 255) * 0.44,
        delay: clamp01((y / height) * 0.18 + rand() * 0.14),
        driftPhase: rand() * Math.PI * 2,
        driftSpeed: 0.8 + rand() * 0.9,
      });
    }
  }

  return particles;
}

/**
 * Digital pixel disintegration & reconstruction anatomical heart.
 * Renders hundreds of tiny monochrome square pixels on HTML Canvas.
 */
export default function AnatomicalHeart3D() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const particles = buildHeartParticles();
    if (particles.length === 0) return undefined;

    const LOGICAL_W = 420;
    const LOGICAL_H = 460;
    const CX = 212;
    const CY = 240;
    const CYCLE_MS = 2300;

    let rafId = 0;
    let startTs = 0;
    let scaleX = 1;
    let scaleY = 1;

    const motionQuery =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(180, Math.round(rect.width || 320));
      const cssH = Math.round((cssW * LOGICAL_H) / LOGICAL_W);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      scaleX = (cssW * dpr) / LOGICAL_W;
      scaleY = (cssH * dpr) / LOGICAL_H;
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        ctx.globalAlpha = p.baseAlpha;
        ctx.fillStyle = p.color;
        const px = p.tx * scaleX;
        const py = p.ty * scaleY;
        const sz = Math.max(1, p.size * scaleX);
        ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = 1;
    };

    const renderFrame = (ts) => {
      if (!startTs) startTs = ts;
      const elapsed = (ts - startTs) % CYCLE_MS;
      const tSec = elapsed / 1000;

      // Cycle timings (2.3s total):
      // 0.0 - 0.5s : Formed heart + energetic digital heartbeat pulse
      // 0.5 - 1.0s : Fast staggered disintegration outward
      // 1.0 - 1.3s : Brief scattered particle cloud
      // 1.3 - 2.0s : Fast particle attraction & reconstruction to exact target
      // 2.0 - 2.3s : Brief assembled pause before repeat
      let pulseScale = 1;
      if (tSec < 0.5) {
        const p = tSec / 0.5;
        pulseScale = 1 + 0.032 * Math.sin(p * Math.PI * 2);
      } else if (tSec >= 2.0) {
        const p = (tSec - 2.0) / 0.3;
        pulseScale = 1 + 0.018 * Math.sin(p * Math.PI);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        let mix = 0; // 0 = assembled at target, 1 = dispersed at scatter
        let driftX = 0;
        let driftY = 0;
        let alphaFactor = 1;
        let sizeScale = 1;

        if (tSec >= 0.5 && tSec < 1.0) {
          // Fast disintegration (0.5s)
          const local = clamp01((tSec - 0.5 - p.delay * 0.22) / 0.28);
          mix = easeOutQuart(local);
          alphaFactor = 1 - mix * 0.24;
          sizeScale = 1 - mix * 0.1;
        } else if (tSec >= 1.0 && tSec < 1.3) {
          // Brief scattered state (0.3s)
          mix = 1;
          const floatT = (tSec - 1.0) * p.driftSpeed * 2.2 + p.driftPhase;
          driftX = Math.cos(floatT) * 5.0;
          driftY = Math.sin(floatT * 1.15) * 5.0;
          alphaFactor = 0.68 + 0.22 * Math.sin(floatT);
          sizeScale = 0.9;
        } else if (tSec >= 1.3 && tSec < 2.0) {
          // Fast reconstruction (0.7s)
          const local = clamp01((tSec - 1.3 - p.delay * 0.24) / 0.46);
          mix = 1 - easeInOutQuart(local);
          const floatT = 0.3 * p.driftSpeed * 2.2 + p.driftPhase;
          driftX = Math.cos(floatT) * 5.0 * mix;
          driftY = Math.sin(floatT * 1.15) * 5.0 * mix;
          alphaFactor = 0.76 + (1 - mix) * 0.24;
          sizeScale = 0.9 + (1 - mix) * 0.1;
        }

        const baseX = CX + (p.tx - CX) * pulseScale;
        const baseY = CY + (p.ty - CY) * pulseScale;
        const x = baseX + (p.sx - baseX) * mix + driftX;
        const y = baseY + (p.sy - baseY) * mix + driftY;

        ctx.globalAlpha = p.baseAlpha * alphaFactor;
        ctx.fillStyle = p.color;

        const px = x * scaleX;
        const py = y * scaleY;
        const sz = Math.max(1, p.size * sizeScale * scaleX);
        ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      }

      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const startOrStatic = () => {
      window.cancelAnimationFrame(rafId);
      syncSize();
      if (motionQuery && motionQuery.matches) {
        drawStatic();
      } else {
        startTs = 0;
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    startOrStatic();

    const handleResize = () => {
      syncSize();
      if (motionQuery && motionQuery.matches) {
        drawStatic();
      }
    };

    window.addEventListener("resize", handleResize);
    if (motionQuery && motionQuery.addEventListener) {
      motionQuery.addEventListener("change", startOrStatic);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      if (motionQuery && motionQuery.removeEventListener) {
        motionQuery.removeEventListener("change", startOrStatic);
      }
    };
  }, []);

  return (
    <div className="sc-heart-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="sc-heart-canvas" />
    </div>
  );
}
