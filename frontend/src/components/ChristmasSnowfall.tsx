'use client';

import { useEffect, useRef } from 'react';
import type { SnowIntensity } from '@/lib/seasonalPromoService';

interface ChristmasSnowfallProps {
  enabled: boolean;
  intensity?: SnowIntensity;
}

interface SnowflakeParticle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  opacity: number;
  tint: 'white' | 'cyan';
  layer: 0 | 1 | 2;
}

const DESKTOP_COUNTS: Record<SnowIntensity, number> = {
  light: 32,
  medium: 58,
  heavy: 90,
};

const MOBILE_COUNTS: Record<SnowIntensity, number> = {
  light: 16,
  medium: 28,
  heavy: 44,
};

export default function ChristmasSnowfall({
  enabled,
  intensity = 'medium',
}: ChristmasSnowfallProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    // Respect user reduced-motion accessibility preference
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const createParticle = (startRandomY: boolean): SnowflakeParticle => {
      const rand = Math.random();
      const layer: 0 | 1 | 2 = rand < 0.5 ? 0 : rand < 0.85 ? 1 : 2;
      const radius =
        layer === 0
          ? 0.9 + Math.random() * 0.9
          : layer === 1
            ? 1.7 + Math.random() * 1.2
            : 2.8 + Math.random() * 1.4;
      const speedY =
        layer === 0
          ? 0.35 + Math.random() * 0.35
          : layer === 1
            ? 0.65 + Math.random() * 0.55
            : 1.05 + Math.random() * 0.7;
      const opacity =
        layer === 0
          ? 0.22 + Math.random() * 0.2
          : layer === 1
            ? 0.38 + Math.random() * 0.24
            : 0.52 + Math.random() * 0.22;

      return {
        x: Math.random() * width,
        y: startRandomY ? Math.random() * height : -10 - Math.random() * 24,
        radius,
        speedY,
        speedX: (Math.random() - 0.5) * 0.25,
        swayAmp: 0.2 + Math.random() * 0.55,
        swayFreq: 0.008 + Math.random() * 0.012,
        phase: Math.random() * Math.PI * 2,
        opacity,
        tint: Math.random() < 0.28 ? 'cyan' : 'white',
        layer,
      };
    };

    let particles: SnowflakeParticle[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isMobile = width < 768;
      const targetCount = isMobile ? MOBILE_COUNTS[intensity] : DESKTOP_COUNTS[intensity];

      if (particles.length < targetCount) {
        while (particles.length < targetCount) {
          particles.push(createParticle(true));
        }
      } else if (particles.length > targetCount) {
        particles = particles.slice(0, targetCount);
      }
    };

    resize();

    let tick = 0;
    let isPaused = document.hidden;

    const handleVisibility = () => {
      isPaused = document.hidden;
      if (!isPaused && !animationFrameId) {
        animationFrameId = window.requestAnimationFrame(render);
      }
    };

    const render = () => {
      if (isPaused) {
        animationFrameId = 0;
        return;
      }

      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y += p.speedY;
        p.x += p.speedX + Math.sin(tick * p.swayFreq + p.phase) * p.swayAmp;

        if (p.y > height + 12) {
          particles[i] = createParticle(false);
          continue;
        }
        if (p.x > width + 12) p.x = -12;
        if (p.x < -12) p.x = width + 12;

        const color =
          p.tint === 'cyan'
            ? `rgba(165, 243, 252, ${p.opacity})`
            : `rgba(248, 250, 252, ${p.opacity})`;

        if (p.layer === 2) {
          // Soft frosted glow on foreground flakes only
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius * 2.1);
          grad.addColorStop(0, color);
          grad.addColorStop(1, 'rgba(165, 243, 252, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 2.1, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      animationFrameId = window.requestAnimationFrame(render);
    };

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    if (!isPaused) {
      animationFrameId = window.requestAnimationFrame(render);
    }

    return () => {
      if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, intensity]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-40 pointer-events-none select-none"
    />
  );
}
