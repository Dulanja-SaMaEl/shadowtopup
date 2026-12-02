'use client';

import { useEffect, useRef } from 'react';
import type { SnowIntensity } from '@/lib/seasonalPromoService';

interface ChristmasSnowfallProps {
  enabled: boolean;
  intensity?: SnowIntensity;
  /** When true, renders inside parent relative container instead of fixed full-screen overlay */
  contained?: boolean;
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
  rotation: number;
  rotationSpeed: number;
  opacity: number;
  tint: 'white' | 'cyan';
  layer: 0 | 1 | 2;
}

const DESKTOP_COUNTS: Record<SnowIntensity, number> = {
  light: 45,
  medium: 85,
  heavy: 135,
};

const MOBILE_COUNTS: Record<SnowIntensity, number> = {
  light: 24,
  medium: 45,
  heavy: 70,
};

const CONTAINED_COUNTS: Record<SnowIntensity, number> = {
  light: 22,
  medium: 40,
  heavy: 65,
};

function drawCrystalFlake(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, radius * 0.18);
  ctx.lineCap = 'round';

  for (let arm = 0; arm < 6; arm++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    // Tiny crystalline V-branch on each arm
    const branchStart = -radius * 0.58;
    const branchLen = radius * 0.28;
    ctx.moveTo(0, branchStart);
    ctx.lineTo(-branchLen * 0.7, branchStart - branchLen * 0.7);
    ctx.moveTo(0, branchStart);
    ctx.lineTo(branchLen * 0.7, branchStart - branchLen * 0.7);
    ctx.stroke();
  }

  ctx.restore();
}

export default function ChristmasSnowfall({
  enabled,
  intensity = 'medium',
  contained = false,
}: ChristmasSnowfallProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // If OS reduced-motion is active (common on Windows performance/battery modes),
    // slow down gently instead of killing snowfall completely; visitors can still mute via Snow toggle.
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const speedFactor = prefersReducedMotion ? 0.5 : 1;

    let animationFrameId = 0;
    let width = contained && canvas.parentElement ? canvas.parentElement.clientWidth : window.innerWidth;
    let height = contained && canvas.parentElement ? canvas.parentElement.clientHeight : window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const createParticle = (startRandomY: boolean): SnowflakeParticle => {
      const rand = Math.random();
      const layer: 0 | 1 | 2 = rand < 0.45 ? 0 : rand < 0.82 ? 1 : 2;
      const radius =
        layer === 0
          ? 1.5 + Math.random() * 1.1
          : layer === 1
            ? 2.6 + Math.random() * 1.6
            : 5.0 + Math.random() * 3.0;
      const speedY =
        (layer === 0
          ? 0.55 + Math.random() * 0.45
          : layer === 1
            ? 0.95 + Math.random() * 0.65
            : 1.3 + Math.random() * 0.8) * speedFactor;
      const opacity =
        layer === 0
          ? 0.42 + Math.random() * 0.22
          : layer === 1
            ? 0.62 + Math.random() * 0.25
            : 0.72 + Math.random() * 0.24;

      return {
        x: Math.random() * Math.max(width, 1),
        y: startRandomY ? Math.random() * Math.max(height, 1) : -14 - Math.random() * 28,
        radius,
        speedY,
        speedX: (Math.random() - 0.5) * 0.35 * speedFactor,
        swayAmp: (0.28 + Math.random() * 0.6) * speedFactor,
        swayFreq: 0.01 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.025 * speedFactor,
        opacity,
        tint: Math.random() < 0.32 ? 'cyan' : 'white',
        layer,
      };
    };

    let particles: SnowflakeParticle[] = [];

    const resize = () => {
      width = contained && canvas.parentElement ? canvas.parentElement.clientWidth : window.innerWidth;
      height = contained && canvas.parentElement ? canvas.parentElement.clientHeight : window.innerHeight;
      if (width <= 0 || height <= 0) return;

      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isMobile = window.innerWidth < 768;
      const baseCount = contained
        ? CONTAINED_COUNTS[intensity]
        : isMobile
          ? MOBILE_COUNTS[intensity]
          : DESKTOP_COUNTS[intensity];
      const targetCount = prefersReducedMotion ? Math.max(16, Math.round(baseCount * 0.65)) : baseCount;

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
        p.rotation += p.rotationSpeed;

        if (p.y > height + 16) {
          particles[i] = createParticle(false);
          continue;
        }
        if (p.x > width + 16) p.x = -16;
        if (p.x < -16) p.x = width + 16;

        const color =
          p.tint === 'cyan'
            ? `rgba(186, 245, 255, ${p.opacity})`
            : `rgba(255, 255, 255, ${p.opacity})`;

        if (p.layer === 2) {
          drawCrystalFlake(ctx, p.x, p.y, p.radius, p.rotation, color);
        } else if (p.layer === 1) {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius * 1.8);
          grad.addColorStop(0, color);
          grad.addColorStop(0.55, p.tint === 'cyan' ? `rgba(125, 211, 252, ${p.opacity * 0.45})` : `rgba(226, 232, 240, ${p.opacity * 0.45})`);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 1.8, 0, Math.PI * 2);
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

    let resizeObserver: ResizeObserver | null = null;
    if (contained && canvas.parentElement && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(canvas.parentElement);
    }

    if (!isPaused) {
      animationFrameId = window.requestAnimationFrame(render);
    }

    return () => {
      if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, [enabled, intensity, contained]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={
        contained
          ? 'absolute inset-0 z-20 pointer-events-none select-none'
          : 'fixed inset-0 z-[60] pointer-events-none select-none'
      }
    />
  );
}
