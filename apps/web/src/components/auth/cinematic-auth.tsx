'use client';

import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ChevronsDown } from 'lucide-react';
import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { MandapIllustration } from '../mandap-illustration';

const MandapScene = dynamic(() => import('./mandap-scene'), { ssr: false, loading: () => <IllustrationBackdrop /> });

function IllustrationBackdrop() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-wine to-[#2b0c18] p-10">
      <MandapIllustration className="max-h-[70vh] max-w-xl opacity-90" />
    </div>
  );
}

/** Any 3D failure falls back to the illustration; sign-in is never blocked. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn('3D scene disabled:', e);
  }
  render() {
    return this.state.failed ? <IllustrationBackdrop /> : this.props.children;
  }
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

interface Env {
  webgl: boolean;
  still: boolean;
  small: boolean;
  lowPower: boolean;
}

function Caption({ progress, range, hold, children }: { progress: MotionValue<number>; range: [number, number, number, number]; hold?: boolean; children: ReactNode }) {
  const opacity = useTransform(progress, range, hold ? [0, 1, 1, 1] : [0, 1, 1, 0]);
  const y = useTransform(progress, [range[0], range[1]], [24, 0]);
  return (
    <motion.p style={{ opacity, y }} className="absolute bottom-0 left-0 max-w-lg font-display text-3xl leading-tight text-ivory drop-shadow-lg md:text-5xl">
      {children}
    </motion.p>
  );
}

/**
 * Sign-in stage: a scroll-driven walk into a 3D mandap behind the sign-in card. Scrolling down moves
 * the camera along its path, scrolling up reverses it (GSAP ScrollTrigger scrub). Reduced motion, no
 * WebGL, small screens and lost GPU contexts each get a lighter or static presentation.
 */
export function CinematicAuth({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [env, setEnv] = useState<Env | null>(null);
  const [lost, setLost] = useState(false);
  const { scrollYProgress } = useScroll({ target: track, offset: ['start start', 'end end'] });
  const hintOpacity = useTransform(scrollYProgress, [0, 0.08], [1, 0]);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = window.matchMedia('(max-width: 767px)').matches;
    const cores = navigator.hardwareConcurrency ?? 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    setEnv({ webgl: hasWebGL(), still, small, lowPower: small || cores <= 4 || memory <= 2 });
  }, []);

  useEffect(() => {
    if (!env) return;
    if (env.still) {
      progress.current = 1;
      return;
    }
    progress.current = 0;
    gsap.registerPlugin(ScrollTrigger);
    const state = { p: 0 };
    let tween: gsap.core.Tween;
    if (env.small) {
      // No scroll track on phones: a short intro walk plays once.
      tween = gsap.to(state, { p: 1, duration: 4.5, ease: 'power2.inOut', delay: 0.4, onUpdate: () => (progress.current = state.p) });
    } else {
      tween = gsap.to(state, {
        p: 1,
        ease: 'none',
        onUpdate: () => (progress.current = state.p),
        scrollTrigger: { trigger: track.current, start: 'top top', end: 'bottom bottom', scrub: 1 },
      });
    }
    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
    };
  }, [env]);

  const showScene = env?.webgl && !lost;
  const scrollable = env && !env.still && !env.small;

  if (env?.small) {
    return (
      <div className="min-h-screen bg-ivory">
        <div className="relative h-[34vh] overflow-hidden" aria-hidden>
          {showScene ? (
            <SceneBoundary>
              <MandapScene progress={progress} quality="low" still={env.still} onContextLost={() => setLost(true)} />
            </SceneBoundary>
          ) : (
            <IllustrationBackdrop />
          )}
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-ivory to-transparent" />
        </div>
        <div className="relative -mt-8 px-4 pb-12">{children}</div>
      </div>
    );
  }

  return (
    <div ref={track} className={scrollable ? 'relative h-[260vh]' : 'relative'}>
      <div className="sticky top-0 h-screen overflow-hidden">
        <div className="absolute inset-0" aria-hidden>
          {!env ? <IllustrationBackdrop /> : showScene ? (
            <SceneBoundary>
              <MandapScene progress={progress} quality={env.lowPower ? 'low' : 'high'} still={env.still} shiftLeft={0.17} onContextLost={() => setLost(true)} />
            </SceneBoundary>
          ) : (
            <IllustrationBackdrop />
          )}
        </div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#2b0c18]/85 via-wine/30 to-transparent" aria-hidden />
        <div className="relative z-10 mx-auto flex h-full max-w-7xl items-center gap-10 px-6 pt-16">
          <div className="pointer-events-none relative hidden h-40 flex-1 self-end pb-16 md:block" aria-live="off">
            {scrollable ? (
              <>
                <Caption progress={scrollYProgress} range={[0, 0.02, 0.28, 0.38]}>{t.auth.sceneCaption1}</Caption>
                <Caption progress={scrollYProgress} range={[0.36, 0.44, 0.62, 0.7]}>{t.auth.sceneCaption2}</Caption>
                <Caption progress={scrollYProgress} range={[0.68, 0.78, 0.95, 1]} hold>{t.auth.sceneCaption3}</Caption>
              </>
            ) : (
              <p className="absolute bottom-0 left-0 max-w-lg font-display text-4xl leading-tight text-ivory">{t.auth.sceneCaption3}</p>
            )}
          </div>
          <div className="w-full max-w-md">{children}</div>
        </div>
        {scrollable && (
          <motion.div style={{ opacity: hintOpacity }} className="pointer-events-none absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center text-xs uppercase tracking-[0.25em] text-champagne/80">
            {t.auth.scrollHint}
            <ChevronsDown className="mt-2 h-5 w-5 animate-bounce" />
          </motion.div>
        )}
      </div>
    </div>
  );
}

/** Plain split layout for the longer auth forms (registration, password reset). */
export function AuthSplit({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-screen lg:grid-cols-[0.9fr_1.1fr]">
      <div className="relative hidden flex-col justify-end overflow-hidden bg-gradient-to-b from-wine to-[#2b0c18] p-12 pt-28 lg:flex">
        <MandapIllustration className="mx-auto max-h-[52vh] max-w-md opacity-95" />
        <div className="mt-10 text-ivory">
          {aside ?? <p className="font-display text-3xl leading-snug !text-ivory">{t.auth.sceneCaption1}</p>}
        </div>
      </div>
      <div className="flex items-start justify-center px-4 pb-16 pt-24 md:px-10">{children}</div>
    </div>
  );
}
